/**
 * Fonction serveur "gerer-comptes" (Supabase Edge Function, Deno) — version 0.20.
 * Même code que supabase/functions/gerer-comptes/index.ts (projet de TEST : entreprise DEMO),
 * sans l'espace concepteurs. v0.20 : comptes marqués cree_par = 'btp' (inscription libre refusée).
 */
import { createClient } from 'npm:@supabase/supabase-js@2.121.0';

/** Adresses autorisées à appeler la fonction (l'application publiée, et les tests locaux) */
const ORIGINES = (Deno.env.get('ORIGINES_AUTORISEES') ||
  // Audit 0.20 (CORS) : en PRODUCTION, seule l'adresse publique de l'application est acceptée ;
  // les adresses de test (localhost...) ne sont permises que sur le serveur de DÉMONSTRATION.
  ((Deno.env.get('SUPABASE_URL') || '').includes('jpuzsctvpphqaghncjvc')
    ? 'https://build-tracking-pro.pages.dev,https://zenith-lab-237.github.io,http://localhost:8080,http://127.0.0.1:8080,https://btp.test'
    : 'https://build-tracking-pro.pages.dev,https://zenith-lab-237.github.io')).split(',').map((o) => o.trim());

const ROLES_CLIENT = ['dg', 'daf', 'comptable', 'secretaire', 'directeur_technique', 'directeur_travaux', 'conducteur',
  'chef_chantier', 'qhse', 'responsable_achats', 'magasinier', 'responsable_materiel', 'commercial', 'responsable_production', 'equipe', 'developpeur'];
const ROLES_TECHNIQUES = ['concepteur', 'developpeur']; // double authentification obligatoire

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
  // CORS : on ne répond « autorisé » qu'aux adresses de l'application
  const origine = req.headers.get('origin') || '';
  const CORS = {
    'Access-Control-Allow-Origin': ORIGINES.includes(origine) ? origine : ORIGINES[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
  const reponse = (corps: unknown, statut = 200) =>
    new Response(JSON.stringify(corps), { status: statut, headers: { ...CORS, 'Content-Type': 'application/json' } });
  const erreur = (message: string, statut = 400) => reponse({ erreur: message }, statut);

  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return erreur('Méthode non autorisée', 405);
  if (origine && !ORIGINES.includes(origine)) return erreur('Origine non autorisée', 403);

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
  if (ROLES_TECHNIQUES.includes(moi.role) && aal !== 'aal2') return erreur('Double authentification requise', 403);
  const concepteur = moi.role === 'concepteur' && moi.entreprises.type === 'plateforme';
  if (!concepteur && !['dg', 'developpeur'].includes(moi.role)) return erreur('Action réservée à la direction générale et à la maintenance', 403);

  // Journal d'audit (toutes les actions) + journal de sécurité des concepteurs
  const appareil = `${req.headers.get('x-forwarded-for') || ''} ${req.headers.get('user-agent') || ''}`.trim().slice(0, 200);
  const journaliser = async (action: string, entreprise: string, cible: string, details: Record<string, unknown> = {}) => {
    await admin.from('journal_audit').insert({ entreprise_code: entreprise, user_id: moi.user_id, identifiant: moi.identifiant, action, cible, apres: details });
    if (concepteur) {
      await admin.from('journal_securite').insert({ user_id: moi.user_id, identifiant: moi.identifiant, evenement: action, detail: `${entreprise} ${cible}`.slice(0, 300), appareil });
    }
  };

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
      const { data: cree, error } = await admin.auth.admin.createUser({ email: email(c.identifiant as string, code), password: corps.motDePasse as string, email_confirm: true, app_metadata: { cree_par: 'btp' } });
      if (error || !cree.user) return erreur(error?.message?.includes('already') ? 'Cet identifiant existe déjà sur le serveur.' : 'Création impossible');
      const { error: e2 } = await admin.from('profils').insert({
        user_id: cree.user.id, entreprise_code: code, local_id: c.local_id, identifiant: c.identifiant,
        nom: c.nom, fonction: c.fonction || '', role: c.role, chantiers: c.chantiers || [], doit_changer_mdp: true,
      });
      if (e2) { await admin.auth.admin.deleteUser(cree.user.id); return erreur('Création du profil impossible'); }
      await journaliser('compte.creation', code, String(c.identifiant), { role: c.role, nom: c.nom });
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
      const apres = { nom: c.nom, fonction: c.fonction || '', role: c.role, chantiers: c.chantiers || [], actif };
      await admin.from('profils').update(apres).eq('user_id', p.user_id);
      await admin.auth.admin.updateUserById(p.user_id, { ban_duration: actif ? 'none' : '876000h' }); // compte désactivé = plus de connexion
      await admin.from('journal_audit').insert({
        entreprise_code: code, user_id: moi.user_id, identifiant: moi.identifiant, action: 'compte.modification', cible: p.identifiant,
        avant: { nom: p.nom, fonction: p.fonction, role: p.role, chantiers: p.chantiers, actif: p.actif }, apres,
      });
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
      await journaliser('compte.reinit_mdp', code, p.identifiant);
      return reponse({ ok: true });
    }

    case 'purger_messagerie': {
      // Durée de conservation (loi sur les données personnelles) : le DG supprime les anciens messages
      if (moi.role !== 'dg') return erreur('Réservé au Directeur général', 403);
      const mois = Number(corps.mois);
      if (!Number.isInteger(mois) || mois < 6 || mois > 120) return erreur('Durée invalide (6 à 120 mois)');
      const limite = new Date(); limite.setMonth(limite.getMonth() - mois);
      let supprimes = 0; let fichiers = 0;
      for (;;) {
        const { data: lot } = await admin.from('messages').select('id, pieces').eq('entreprise_code', code).lt('envoye_le', limite.toISOString()).limit(200);
        if (!lot?.length) break;
        const chemins = lot.flatMap((m) => (m.pieces || []).map((p: { chemin?: string }) => p.chemin).filter(Boolean)) as string[];
        if (chemins.length) { await admin.storage.from('messagerie').remove(chemins); fichiers += chemins.length; }
        await admin.from('messages').delete().in('id', lot.map((m) => m.id));
        supprimes += lot.length;
      }
      await journaliser('messagerie.purge', code, `avant ${limite.toISOString().slice(0, 10)}`, { messages: supprimes, fichiers });
      return reponse({ ok: true, messages: supprimes, fichiers });
    }

    default:
      // Projet de TEST : pas d'espace concepteurs (création d'entreprises, support) ici
      return erreur('Action indisponible sur le serveur de démonstration');
  }
});
