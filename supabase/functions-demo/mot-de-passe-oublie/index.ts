/**
 * Fonction serveur "mot-de-passe-oublie" (Supabase Edge Function, Deno) — web et natif 0.21.6.
 *
 * PROVISOIRE, serveur de DÉMONSTRATION seulement (entreprise fictive DEMO) : elle refuse de marcher
 * ailleurs. À supprimer au lancement (voir supabase/README.md, « Mot de passe oublié »).
 *
 * Choisir un nouveau mot de passe SANS connaître l'ancien, avec le CODE DE SECOURS (8 chiffres) que
 * seul le responsable de la démonstration possède. Sans ce code, n'importe quel visiteur du site
 * pourrait prendre le compte du directeur général.
 *
 *   - le code n'est écrit nulle part sur le serveur : seulement son empreinte (PBKDF2 + sel) ;
 *   - 5 erreurs par adresse en 15 minutes, 30 par heure pour tout le monde (base.sql) ;
 *   - les anciennes sessions du compte sont fermées et le changement est inscrit au journal d'audit ;
 *   - la double authentification d'un compte reste exigée : elle n'est pas contournée.
 *
 * Appelable sans être connecté (verify_jwt = false), seulement depuis les adresses de l'application.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.121.0';

const DEMONSTRATION = 'jpuzsctvpphqaghncjvc';
const ORIGINES = ['https://build-tracking-pro.pages.dev', 'https://zenith-lab-237.github.io',
  'http://localhost:8080', 'http://127.0.0.1:8080', 'https://btp.test'];

const octets = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

/** Le code saisi correspond-il à l'empreinte ? (comparaison en temps constant) */
async function codeJuste(code: string, sel: string, empreinte: string, iterations: number): Promise<boolean> {
  const cle = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveBits']);
  const calcule = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: octets(sel), iterations }, cle, 256));
  const attendu = octets(empreinte);
  let diff = calcule.length ^ attendu.length;
  for (let i = 0; i < calcule.length; i++) diff |= calcule[i] ^ (attendu[i] ?? 0);
  return diff === 0;
}

/** Mêmes règles que js/auth.js (verifierSolidite) : le serveur ne fait pas confiance à l'application */
function solidite(m: unknown): string {
  if (typeof m !== 'string' || m.length < 10) return 'Mot de passe : au moins 10 caractères.';
  if (new TextEncoder().encode(m).length > 72) return 'Mot de passe trop long.';
  if (!/[a-z]/.test(m) || !/[A-Z]/.test(m)) return 'Mot de passe : mélangez minuscules et majuscules.';
  if (!/[0-9]/.test(m)) return 'Mot de passe : ajoutez au moins un chiffre.';
  if (!/[^A-Za-z0-9]/.test(m)) return 'Mot de passe : ajoutez au moins un symbole (@, #, !, ...).';
  return '';
}

Deno.serve(async (req) => {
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
  // Garde-fou : cette fonction ne marche QUE sur le serveur de démonstration
  if (!(Deno.env.get('SUPABASE_URL') || '').includes(DEMONSTRATION)) return erreur('Indisponible', 404);

  let corps: Record<string, unknown> = {};
  try { corps = await req.json(); } catch { return erreur('Requête illisible'); }
  const identifiant = typeof corps.identifiant === 'string' ? corps.identifiant.trim().toLowerCase() : '';
  const code = typeof corps.codeSecours === 'string' ? corps.codeSecours.replace(/\D/g, '') : '';
  if (!/^[a-z0-9._-]{2,40}$/.test(identifiant)) return erreur('Identifiant invalide.');
  if (code.length !== 8) return erreur('Le code de secours contient 8 chiffres.');
  const probleme = solidite(corps.motDePasse);
  if (probleme) return erreur(probleme);

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const ip = (req.headers.get('cf-connecting-ip') || req.headers.get('x-forwarded-for') || 'inconnue').split(',')[0].trim();

  // 1. Limite d'essais, puis vérification du code
  const { data: essais, error: refus } = await admin.rpc('secours_essai', { p_ip: ip });
  if (refus?.code === 'P0001') return erreur(refus.message, 429);
  const essai = essais?.[0];
  if (refus || !essai) return erreur('Serveur indisponible, réessayez.', 500);
  if (!await codeJuste(code, essai.sel, essai.empreinte, essai.iterations)) return erreur('Code de secours incorrect.', 403);
  await admin.rpc('secours_code_juste', { p_essai: essai.essai });

  // 2. Le compte (la personne a prouvé qu'elle a le code : on peut lui dire que l'identifiant n'existe pas)
  const { data: p } = await admin.from('profils').select('user_id').eq('entreprise_code', 'DEMO').eq('identifiant', identifiant).eq('actif', true).maybeSingle();
  if (!p) return erreur('Aucun compte actif avec cet identifiant.', 404);

  // 3. Nouveau mot de passe, puis fermeture des anciennes sessions et trace au journal
  const { error } = await admin.auth.admin.updateUserById(p.user_id, { password: corps.motDePasse as string });
  if (error) return erreur(error.code === 'weak_password' ? 'Mot de passe trop courant : choisissez-en un autre.' : 'Changement impossible, réessayez.', 422);
  const { error: e2 } = await admin.rpc('secours_termine', { p_user: p.user_id });
  if (e2) console.error('secours_termine', e2.code); // le mot de passe est changé : la personne peut se connecter
  return reponse({ ok: true });
});
