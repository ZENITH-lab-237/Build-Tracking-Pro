/**
 * Fonction serveur "gerer-comptes" (Supabase Edge Function, Deno) — version 0.7.
 *
 * Elle seule utilise la clé SECRÈTE du projet (SUPABASE_SERVICE_ROLE_KEY, fournie par Supabase,
 * jamais dans l'application).
 *
 * Dans une entreprise CLIENTE (Directeur général ou maintenance de l'entreprise) :
 *   - creer_compte, maj_compte, reinit_mdp : comptes de SA propre entreprise
 *
 * Dans l'espace CONCEPTEURS (type "plateforme", rôle "concepteur") — et nulle part ailleurs :
 *   - creer_entreprise    : nouvelle entreprise cliente (+ son DG + un accès "maintenance" pour les concepteurs)
 *   - lier_filiale        : relier une entreprise à sa maison mère (ou retirer le lien)
 *   - activer_entreprise  : suspendre / réactiver une entreprise cliente
 *   - reinit_dg           : nouveau mot de passe temporaire pour le DG d'une entreprise cliente
 *   - creer_compte        : nouveaux comptes concepteurs
 *   - reinit_mfa          : réinitialiser la double authentification d'un autre concepteur (téléphone perdu)
 * Une entreprise cliente (y compris DEMO) ne peut PAS créer d'autres entreprises.
 *
 * Sécurité (v0.7) : les actions de concepteur exigent la DOUBLE AUTHENTIFICATION (jeton "aal2")
 * et chacune est inscrite dans le journal de sécurité (table journal_securite).
 */
import { createClient } from 'npm:@supabase/supabase-js@2.119.2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const ROLES_CLIENT = ['dg', 'daf', 'comptable', 'secretaire', 'directeur_technique', 'directeur_travaux', 'conducteur',
  'chef_chantier', 'qhse', 'responsable_achats', 'magasinier', 'responsable_materiel', 'equipe', 'developpeur'];

const reponse = (corps: unknown, statut = 200) =>
  new Response(JSON.stringify(corps), { status: statut, headers: { ...CORS, 'Content-Type': 'application/json' } });
const erreur = (message: string, statut = 400) => reponse({ erreur: message }, statut);
const email = (identifiant: string, code: string) => `${identifiant}@${code.toLowerCase()}.btp.example.com`;
const mdpValide = (m: unknown) => typeof m === 'string' && m.length >= 10 && m.length <= 72;
const codeValide = (c: unknown) => typeof c === 'string' && /^[A-Z0-9-]{3,20}$/.test(c);

/** Vérifie les champs d'un compte envoyés par l'application */
function verifierCompte(c: Record<string, unknown>, rolesPermis: string[]): string {
  if (typeof c.identifiant !== 'string' || !/^[a-z0-9._-]{3,40}$/.test(c.identifiant)) return 'Identifiant invalide.';
  if (typeof c.local_id !== 'string' || !/^[A-Za-z0-9_-]{2,60}$/.test(c.local_id)) return 'Identifiant interne invalide.';
  if (typeof c.nom !== 'string' || !c.nom.trim() || c.nom.length > 80) return 'Nom invalide.';
  if (typeof c.role !== 'string' || !rolesPermis.includes(c.role)) return 'Rôle non autorisé ici.';
  if (c.chantiers !== undefined && (!Array.isArray(c.chantiers) || c.chantiers.some((x) => typeof x !== 'string'))) return 'Chantiers invalides.';
  return '';
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return erreur('Méthode non autorisée', 405);

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

  // 1. Qui appelle ? (compte actif, entreprise active)
  const jeton = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const { data: { user } } = await admin.auth.getUser(jeton);
  if (!user) return erreur('Non connecté', 401);
  const { data: moi } = await admin.from('profils').select('*, entreprises!inner(type, actif)').eq('user_id', user.id).eq('actif', true).maybeSingle();
  if (!moi || !moi.entreprises?.actif) return erreur('Compte ou entreprise inactif', 403);
  // Niveau d'authentification du jeton (déjà vérifié par Supabase) : "aal2" = double authentification faite
  let aal = '';
  try { aal = JSON.parse(atob(jeton.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).aal || ''; } catch { /* jeton illisible */ }
  const estCompteConcepteur = moi.role === 'concepteur' && moi.entreprises.type === 'plateforme';
  if (estCompteConcepteur && aal !== 'aal2') return erreur('Double authentification requise', 403);
  const concepteur = estCompteConcepteur && aal === 'aal2';
  if (!concepteur && !['dg', 'developpeur'].includes(moi.role)) return erreur('Action réservée à la direction générale et à la maintenance', 403);

  // Journal de sécurité : chaque action d'un concepteur est inscrite (adresse et appareil compris)
  const appareil = `${req.headers.get('x-forwarded-for') || ''} ${req.headers.get('user-agent') || ''}`.trim().slice(0, 200);
  const journaliser = (evenement: string, detail: string) => (concepteur
    ? admin.from('journal_securite').insert({ user_id: moi.user_id, identifiant: moi.identifiant, evenement, detail: detail.slice(0, 300), appareil })
    : Promise.resolve());

  let corps: Record<string, unknown>;
  try { corps = await req.json(); } catch { return erreur('Requête illisible'); }
  const code = moi.entreprise_code as string;
  // Rôles qu'on peut attribuer : les concepteurs créent des concepteurs ; les clients, des rôles d'entreprise
  const rolesPermis = concepteur ? ['concepteur'] : ROLES_CLIENT.filter((r) => r !== 'developpeur' || moi.role === 'developpeur');

  const trouver = async (localId: unknown, ent = code) => {
    const { data } = await admin.from('profils').select('*').eq('entreprise_code', ent).eq('local_id', String(localId)).maybeSingle();
    return data;
  };
  const entrepriseCliente = async (c: unknown) => {
    if (!codeValide(c)) return null;
    const { data } = await admin.from('entreprises').select('*').eq('code', c as string).eq('type', 'client').maybeSingle();
    return data;
  };
  const reserveConcepteurs = () => erreur('Action réservée aux concepteurs de l\'application', 403);

  switch (corps.action) {
    /* ---------------- Comptes de SA propre entreprise ---------------- */
    case 'creer_compte': {
      const c = corps.compte as Record<string, unknown>;
      const probleme = verifierCompte(c || {}, rolesPermis);
      if (probleme) return erreur(probleme);
      if (!mdpValide(corps.motDePasse)) return erreur('Mot de passe trop court');
      const { data: cree, error } = await admin.auth.admin.createUser({ email: email(c.identifiant as string, code), password: corps.motDePasse as string, email_confirm: true });
      if (error || !cree.user) return erreur(error?.message?.includes('already') ? 'Cet identifiant existe déjà sur le serveur.' : 'Création impossible');
      const { error: e2 } = await admin.from('profils').insert({
        user_id: cree.user.id, entreprise_code: code, local_id: c.local_id, identifiant: c.identifiant,
        nom: c.nom, fonction: c.fonction || '', role: c.role, chantiers: c.chantiers || [], doit_changer_mdp: true,
      });
      if (e2) { await admin.auth.admin.deleteUser(cree.user.id); return erreur('Création du profil impossible'); }
      await journaliser('creer_compte', `${c.identifiant} (${c.role})`);
      return reponse({ ok: true });
    }

    case 'maj_compte': {
      const c = corps.compte as Record<string, unknown>;
      const p = await trouver(c?.local_id);
      if (!p) return erreur('Compte introuvable sur le serveur', 404);
      if ((p.role === 'developpeur' || c.role === 'developpeur') && moi.role !== 'developpeur') return erreur('Compte de maintenance : action réservée à la maintenance', 403);
      const probleme = verifierCompte({ ...c, identifiant: p.identifiant }, [...rolesPermis, p.role]);
      if (probleme) return erreur(probleme);
      if (p.user_id === moi.user_id && c.role !== moi.role) return erreur('Vous ne pouvez pas changer votre propre rôle', 403);
      const actif = c.actif !== false;
      await admin.from('profils').update({ nom: c.nom, fonction: c.fonction || '', role: c.role, chantiers: c.chantiers || [], actif }).eq('user_id', p.user_id);
      await admin.auth.admin.updateUserById(p.user_id, { ban_duration: actif ? 'none' : '876000h' }); // compte désactivé = plus de connexion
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

    /* ---------------- Espace concepteurs uniquement ---------------- */
    case 'creer_entreprise': {
      if (!concepteur) return reserveConcepteurs();
      const e = corps.entreprise as Record<string, string>;
      if (!e || !codeValide(e.code) || !e.raisonSociale?.trim() || !e.sigle?.trim()) return erreur('Entreprise invalide');
      if (!mdpValide(corps.motDePasseDg) || !mdpValide(corps.motDePasseMaintenance)) return erreur('Mot de passe trop court');
      // Maison mère facultative : une entreprise cliente qui n'est pas elle-même une filiale
      if (e.parentCode) {
        const mere = await entrepriseCliente(e.parentCode);
        if (!mere || mere.parent_code) return erreur('Maison mère invalide (elle ne doit pas être elle-même une filiale).');
      }
      const { error: e1 } = await admin.from('entreprises').insert({
        code: e.code, raison_sociale: e.raisonSociale.trim().slice(0, 100), sigle: e.sigle.trim().slice(0, 24), type: 'client', parent_code: e.parentCode || null,
      });
      if (e1) return erreur(e1.code === '23505' ? 'Ce code entreprise existe déjà.' : 'Création impossible');
      const comptes = [
        { identifiant: 'dg', local_id: 'u_dg', nom: 'Directeur général', fonction: 'Directeur général', role: 'dg', mdp: corps.motDePasseDg as string, temporaire: true },
        // Accès des concepteurs dans cette entreprise (réglage du logo, support) : même mot de passe que le concepteur
        { identifiant: 'maintenance', local_id: 'u_maint', nom: 'Maintenance (concepteurs)', fonction: 'Support Build Tracking Pro', role: 'developpeur', mdp: corps.motDePasseMaintenance as string, temporaire: false },
      ];
      for (const c of comptes) {
        const { data: cree, error } = await admin.auth.admin.createUser({ email: email(c.identifiant, e.code), password: c.mdp, email_confirm: true });
        if (error || !cree.user) return erreur('Création des comptes impossible');
        await admin.from('profils').insert({ user_id: cree.user.id, entreprise_code: e.code, local_id: c.local_id, identifiant: c.identifiant, nom: c.nom, fonction: c.fonction, role: c.role, doit_changer_mdp: c.temporaire });
      }
      await journaliser('creer_entreprise', `${e.code} — ${e.raisonSociale}${e.parentCode ? ` (filiale de ${e.parentCode})` : ''}`);
      return reponse({ ok: true });
    }

    case 'lier_filiale': {
      if (!concepteur) return reserveConcepteurs();
      const filiale = await entrepriseCliente(corps.code);
      if (!filiale) return erreur('Entreprise introuvable', 404);
      if (corps.parentCode) {
        const mere = await entrepriseCliente(corps.parentCode);
        if (!mere || mere.parent_code || mere.code === filiale.code) return erreur('Maison mère invalide (elle ne doit pas être elle-même une filiale).');
        const { count } = await admin.from('entreprises').select('code', { count: 'exact', head: true }).eq('parent_code', filiale.code);
        if (count) return erreur('Cette entreprise a déjà des filiales : elle ne peut pas devenir une filiale.');
      }
      await admin.from('entreprises').update({ parent_code: corps.parentCode || null }).eq('code', filiale.code);
      await journaliser('lier_filiale', corps.parentCode ? `${filiale.code} → filiale de ${corps.parentCode}` : `${filiale.code} retirée de son groupe`);
      return reponse({ ok: true });
    }

    case 'activer_entreprise': {
      if (!concepteur) return reserveConcepteurs();
      const ent = await entrepriseCliente(corps.code);
      if (!ent) return erreur('Entreprise introuvable', 404);
      await admin.from('entreprises').update({ actif: corps.actif !== false }).eq('code', ent.code);
      await journaliser(corps.actif !== false ? 'reactiver_entreprise' : 'suspendre_entreprise', ent.code);
      return reponse({ ok: true });
    }

    case 'reinit_dg': {
      if (!concepteur) return reserveConcepteurs();
      const ent = await entrepriseCliente(corps.code);
      if (!ent) return erreur('Entreprise introuvable', 404);
      if (!mdpValide(corps.motDePasse)) return erreur('Mot de passe trop court');
      const dg = await trouver('u_dg', ent.code);
      if (!dg) return erreur('Directeur général introuvable', 404);
      await admin.auth.admin.updateUserById(dg.user_id, { password: corps.motDePasse as string, ban_duration: 'none' });
      await admin.from('profils').update({ doit_changer_mdp: true, actif: true }).eq('user_id', dg.user_id);
      await journaliser('reinit_dg', ent.code);
      return reponse({ ok: true });
    }

    case 'reinit_mfa': {
      // Téléphone perdu : un AUTRE concepteur supprime la double authentification de son collègue,
      // qui devra la reconfigurer à sa prochaine connexion.
      if (!concepteur) return reserveConcepteurs();
      const cible = await trouver(corps.local_id);
      if (!cible || cible.role !== 'concepteur') return erreur('Concepteur introuvable', 404);
      if (cible.user_id === moi.user_id) return erreur('Demandez à un autre concepteur de le faire', 403);
      const { data: facteurs } = await admin.auth.admin.mfa.listFactors({ userId: cible.user_id });
      for (const f of facteurs?.factors || []) await admin.auth.admin.mfa.deleteFactor({ userId: cible.user_id, id: f.id });
      await journaliser('reinit_mfa', `Double authentification réinitialisée pour ${cible.identifiant}`);
      return reponse({ ok: true });
    }

    default:
      return erreur('Action inconnue');
  }
});
