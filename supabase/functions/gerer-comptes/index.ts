/**
 * Fonction serveur "gerer-comptes" (Supabase Edge Function, Deno).
 *
 * Elle seule utilise la clé SECRÈTE du projet (variable SUPABASE_SERVICE_ROLE_KEY, fournie
 * automatiquement par Supabase, jamais dans l'application). Elle permet :
 *   - creer_compte      : créer un compte dans SON entreprise (DG ou maintenance)
 *   - maj_compte        : modifier nom, fonction, rôle, chantiers, activer / désactiver
 *   - reinit_mdp        : donner un nouveau mot de passe temporaire
 *   - creer_entreprise  : créer une entreprise cliente + son DG + le compte de maintenance (maintenance seulement)
 *
 * Contrôles : la personne qui appelle doit être connectée, active, et avoir le rôle "dg" ou "developpeur".
 * Le DG ne peut ni créer ni modifier un compte de maintenance.
 */
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const ROLES = ['dg', 'daf', 'comptable', 'secretaire', 'directeur_technique', 'directeur_travaux', 'conducteur',
  'chef_chantier', 'qhse', 'responsable_achats', 'magasinier', 'responsable_materiel', 'equipe', 'developpeur'];

const reponse = (corps: unknown, statut = 200) =>
  new Response(JSON.stringify(corps), { status: statut, headers: { ...CORS, 'Content-Type': 'application/json' } });
const erreur = (message: string, statut = 400) => reponse({ erreur: message }, statut);
const email = (identifiant: string, code: string) => `${identifiant}@${code.toLowerCase()}.btp.example.com`;

/** Vérifie les champs d'un compte envoyés par l'application */
function verifierCompte(c: Record<string, unknown>): string {
  if (typeof c.identifiant !== 'string' || !/^[a-z0-9._-]{3,40}$/.test(c.identifiant)) return 'Identifiant invalide.';
  if (typeof c.local_id !== 'string' || !/^[A-Za-z0-9_-]{2,60}$/.test(c.local_id)) return 'Identifiant interne invalide.';
  if (typeof c.nom !== 'string' || !c.nom.trim() || c.nom.length > 80) return 'Nom invalide.';
  if (typeof c.role !== 'string' || !ROLES.includes(c.role)) return 'Rôle invalide.';
  if (c.chantiers !== undefined && (!Array.isArray(c.chantiers) || c.chantiers.some((x) => typeof x !== 'string'))) return 'Chantiers invalides.';
  return '';
}
const mdpValide = (m: unknown) => typeof m === 'string' && m.length >= 10 && m.length <= 72;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return erreur('Méthode non autorisée', 405);

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

  // 1. Qui appelle ?
  const jeton = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const { data: { user } } = await admin.auth.getUser(jeton);
  if (!user) return erreur('Non connecté', 401);
  const { data: moi } = await admin.from('profils').select('*').eq('user_id', user.id).eq('actif', true).maybeSingle();
  if (!moi || !['dg', 'developpeur'].includes(moi.role)) return erreur('Action réservée à la direction générale et à la maintenance', 403);

  let corps: Record<string, unknown>;
  try { corps = await req.json(); } catch { return erreur('Requête illisible'); }
  const code = moi.entreprise_code as string;

  // Retrouve un compte de la même entreprise par son identifiant interne
  const trouver = async (localId: unknown) => {
    const { data } = await admin.from('profils').select('*').eq('entreprise_code', code).eq('local_id', String(localId)).maybeSingle();
    return data;
  };

  switch (corps.action) {
    case 'creer_compte': {
      const c = corps.compte as Record<string, unknown>;
      const probleme = verifierCompte(c || {});
      if (probleme) return erreur(probleme);
      if (c.role === 'developpeur' && moi.role !== 'developpeur') return erreur('Seule la maintenance crée un compte de maintenance', 403);
      if (!mdpValide(corps.motDePasse)) return erreur('Mot de passe trop court');
      const { data: cree, error } = await admin.auth.admin.createUser({
        email: email(c.identifiant as string, code), password: corps.motDePasse as string, email_confirm: true,
      });
      if (error || !cree.user) return erreur(error?.message?.includes('already') ? 'Cet identifiant existe déjà sur le serveur.' : 'Création impossible');
      const { error: e2 } = await admin.from('profils').insert({
        user_id: cree.user.id, entreprise_code: code, local_id: c.local_id, identifiant: c.identifiant,
        nom: c.nom, fonction: c.fonction || '', role: c.role, chantiers: c.chantiers || [], doit_changer_mdp: true,
      });
      if (e2) { await admin.auth.admin.deleteUser(cree.user.id); return erreur('Création du profil impossible'); }
      return reponse({ ok: true });
    }

    case 'maj_compte': {
      const c = corps.compte as Record<string, unknown>;
      const p = await trouver(c?.local_id);
      if (!p) return erreur('Compte introuvable sur le serveur', 404);
      if ((p.role === 'developpeur' || c.role === 'developpeur') && moi.role !== 'developpeur') return erreur('Compte de maintenance : action réservée à la maintenance', 403);
      const probleme = verifierCompte({ ...c, identifiant: p.identifiant });
      if (probleme) return erreur(probleme);
      if (p.user_id === moi.user_id && c.role !== moi.role) return erreur('Vous ne pouvez pas changer votre propre rôle', 403);
      const actif = c.actif !== false;
      await admin.from('profils').update({ nom: c.nom, fonction: c.fonction || '', role: c.role, chantiers: c.chantiers || [], actif }).eq('user_id', p.user_id);
      // Un compte désactivé ne peut plus se connecter au serveur
      await admin.auth.admin.updateUserById(p.user_id, { ban_duration: actif ? 'none' : '876000h' });
      return reponse({ ok: true });
    }

    case 'reinit_mdp': {
      const p = await trouver(corps.local_id);
      if (!p) return erreur('Compte introuvable sur le serveur', 404);
      if (p.role === 'developpeur' && moi.role !== 'developpeur') return erreur('Action réservée à la maintenance', 403);
      if (!mdpValide(corps.motDePasse)) return erreur('Mot de passe trop court');
      const { error } = await admin.auth.admin.updateUserById(p.user_id, { password: corps.motDePasse as string });
      if (error) return erreur('Changement impossible');
      await admin.from('profils').update({ doit_changer_mdp: true }).eq('user_id', p.user_id);
      return reponse({ ok: true });
    }

    case 'creer_entreprise': {
      if (moi.role !== 'developpeur') return erreur('Action réservée à la maintenance', 403);
      const e = corps.entreprise as Record<string, string>;
      if (!e || !/^[A-Z0-9-]{3,20}$/.test(e.code || '') || !e.raisonSociale || !e.sigle) return erreur('Entreprise invalide');
      if (!mdpValide(corps.motDePasseDg) || !mdpValide(corps.motDePasseMaintenance)) return erreur('Mot de passe trop court');
      const { error: e1 } = await admin.from('entreprises').insert({ code: e.code, raison_sociale: e.raisonSociale.slice(0, 100), sigle: e.sigle.slice(0, 24) });
      if (e1) return erreur(e1.code === '23505' ? 'Ce code entreprise existe déjà sur le serveur.' : 'Création impossible');
      const comptes = [
        { identifiant: 'dg', local_id: 'u_dg', nom: 'Directeur général', fonction: 'Directeur général', role: 'dg', mdp: corps.motDePasseDg as string, temporaire: true },
        { identifiant: moi.identifiant, local_id: moi.local_id, nom: moi.nom, fonction: moi.fonction, role: 'developpeur', mdp: corps.motDePasseMaintenance as string, temporaire: false },
      ];
      for (const c of comptes) {
        const { data: cree, error } = await admin.auth.admin.createUser({ email: email(c.identifiant, e.code), password: c.mdp, email_confirm: true });
        if (error || !cree.user) return erreur('Création des comptes impossible');
        await admin.from('profils').insert({ user_id: cree.user.id, entreprise_code: e.code, local_id: c.local_id, identifiant: c.identifiant, nom: c.nom, fonction: c.fonction, role: c.role, doit_changer_mdp: c.temporaire });
      }
      return reponse({ ok: true });
    }

    default:
      return erreur('Action inconnue');
  }
});
