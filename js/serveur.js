/**
 * serveur.js — Connexion au serveur Supabase (base de données + comptes + fichiers + temps réel).
 *
 * Rôle dans l'application (version 0.7) :
 *   - la MESSAGERIE passe par le serveur : les messages arrivent sur le téléphone du destinataire ;
 *   - le CODE ENTREPRISE et les COMPTES sont vérifiés par le serveur, ce qui permet de se connecter
 *     depuis n'importe quel téléphone ;
 *   - les autres modules (chantiers, budget, achats...) restent pour l'instant sur l'appareil.
 *
 *   - les comptes CONCEPTEURS exigent la DOUBLE AUTHENTIFICATION (mot de passe + code à 6 chiffres
 *     d'une application d'authentification : Google Authenticator, Microsoft Authenticator...).
 *
 * Fonctionnement hors ligne : si le serveur est injoignable, l'application continue avec les
 * données de l'appareil ; les messages écrits sans réseau partent dès le retour de la connexion.
 *
 * SÉCURITÉ : la clé ci-dessous est la clé PUBLIQUE ("publishable") du projet. Elle est faite pour
 * être dans l'application : sans compte connecté, elle ne donne accès à rien (règles RLS du serveur).
 * La clé de service (secrète) n'est JAMAIS dans l'application : elle ne sert que dans la fonction
 * serveur "gerer-comptes" (supabase/functions/gerer-comptes).
 */

import { jetonAntiRobot } from './antirobot.js';
import { codeCourant } from './plateforme.js';

/**
 * DEUX serveurs séparés (audit A5 : ne jamais mélanger essais et vraies données) :
 *   - PRODUCTION : les entreprises clientes et l'espace concepteurs (vraies données) ;
 *   - DÉMONSTRATION : l'entreprise fictive DEMO (comptes du PDF de démonstration, essais, formations).
 * Le choix se fait par le code entreprise. Chaque serveur a sa propre session sur le téléphone.
 */
export const PROJETS = {
  // antirobot : la connexion et l'écran du code entreprise demandent un jeton Cloudflare Turnstile
  // (vérifié par le serveur quand la clé secrète y est configurée). Pas sur le serveur de démonstration.
  production: { url: 'https://trecjiqogwlsbirccqan.supabase.co', cle: 'sb_publishable_jxiOIeES6Ax6ruuebIgYZw_7eixK-Oi', session: 'btp-serveur-session', antirobot: true },
  // codeSecours : « Mot de passe oublié ? » sur l'écran de connexion. PROVISOIRE, démonstration seulement :
  // à retirer au lancement (voir supabase/README.md). Ne jamais l'activer sur la production.
  demonstration: { url: 'https://jpuzsctvpphqaghncjvc.supabase.co', cle: 'sb_publishable_9OM1mCo52vseUnXPQvVQbQ_M1cvYTEK', session: 'btp-serveur-session-demo', antirobot: false, codeSecours: true },
};
/** Serveur d'une entreprise (DEMO -> démonstration, toutes les autres -> production) */
export const projetPour = (code) => (code === 'DEMO' ? PROJETS.demonstration : PROJETS.production);
/** Adresse du serveur de l'entreprise ouverte */
export const urlServeur = () => projetPour(codeCourant()).url;

const clients = new Map(); // un client Supabase par serveur
let connecte = false;      // vrai quand une session serveur valide est ouverte
let profil = null;         // profil serveur de la personne connectée
let niveauAuth = 'aal1';   // "aal1" = mot de passe seul ; "aal2" = mot de passe + code à 6 chiffres
let niveauSuivant = 'aal1'; // "aal2" si le compte a activé la double authentification

/** Comptes techniques : double authentification OBLIGATOIRE (concepteurs, maintenance) */
export const ROLES_DOUBLE_AUTH_OBLIGATOIRE = ['concepteur', 'developpeur'];

/**
 * Prévient l'application qu'une session serveur COMPLÈTE est ouverte (messagerie, temps réel...).
 * Si le compte a activé la double authentification (ou est un compte technique) et que le code
 * n'a pas encore été saisi, on prévient plutôt l'application qu'il faut le demander.
 */
function annoncerConnexion() {
  if (niveauAuth !== 'aal2' && (ROLES_DOUBLE_AUTH_OBLIGATOIRE.includes(profil?.role) || niveauSuivant === 'aal2')) {
    window.dispatchEvent(new CustomEvent('btp:code-requis'));
    return;
  }
  window.dispatchEvent(new CustomEvent('btp:serveur-connecte'));
}

/** Lit le niveau d'authentification de la session (dans le jeton, sans appel réseau) */
async function lireNiveau() {
  try {
    const { data } = await sb().auth.mfa.getAuthenticatorAssuranceLevel();
    niveauAuth = data?.currentLevel || 'aal1';
    niveauSuivant = data?.nextLevel || 'aal1';
  } catch { niveauAuth = 'aal1'; niveauSuivant = 'aal1'; }
  return niveauAuth;
}

/**
 * Le client Supabase du serveur de l'entreprise (bibliothèque chargée par index.html : js/vendor/supabase.js).
 *   code : entreprise concernée (par défaut : celle qui est ouverte)
 */
export function sb(code = codeCourant()) {
  const p = projetPour(code);
  if (!clients.has(p.url) && window.supabase?.createClient) {
    clients.set(p.url, window.supabase.createClient(p.url, p.cle, {
      auth: { persistSession: true, autoRefreshToken: true, storageKey: p.session },
    }));
  }
  return clients.get(p.url) || null;
}

/** Adresse e-mail technique d'un compte (les employés ne la voient jamais) */
export function emailPour(identifiant, code) {
  return `${identifiant}@${String(code).toLowerCase()}.btp.example.com`;
}

/** Limite le temps d'attente d'un appel au serveur (réseau lent sur les chantiers) */
function avecDelai(promesse, ms = 8000) {
  return Promise.race([promesse, new Promise((_, rej) => setTimeout(() => rej(new Error('Serveur injoignable')), ms))]);
}

export const estConnecte = () => connecte && navigator.onLine;
/** Session serveur ouverte (même si le réseau est momentanément coupé) */
export const sessionOuverte = () => connecte;
export const monProfil = () => profil;

/** Charge le profil serveur de la personne connectée (rôle, entreprise, chantiers) */
async function chargerProfil(code) {
  const { data: { user } } = await sb().auth.getUser();
  if (!user) return null;
  const { data, error } = await sb().from('profils').select('*').eq('user_id', user.id).single();
  if (error || !data || data.entreprise_code !== code) return null;
  return data;
}

/**
 * Ouvre la session serveur. Renvoie le profil serveur, ou null si le serveur est injoignable
 * ou si l'identifiant / le mot de passe y sont inconnus (l'application continue alors en local).
 */
export async function connecter(identifiant, motDePasse, code) {
  if (!sb() || !navigator.onLine) return null;
  try {
    // Jeton anti-robot (Cloudflare Turnstile), exigé par le serveur de production quand la
    // « Captcha protection » de Supabase Auth est activée. Un jeton neuf à chaque essai.
    const captchaToken = projetPour(code).antirobot ? await jetonAntiRobot('connexion') : '';
    const { error } = await avecDelai(sb().auth.signInWithPassword({
      email: emailPour(identifiant, code), password: motDePasse, ...(captchaToken ? { options: { captchaToken } } : {}),
    }), 30000);
    // Refus de l'anti-robot : on le dit (sinon la personne croirait son mot de passe faux)
    if (error && (error.code === 'captcha_failed' || /captcha/i.test(error.message || ''))) { connecte = false; return { antirobot: true }; }
    // Compte DÉSACTIVÉ par la direction : on le signale (les données locales seront effacées)
    if (error?.code === 'user_banned' || /banned/i.test(error?.message || '')) { connecte = false; return { desactive: true }; }
    if (error) { connecte = false; return null; }
    profil = await avecDelai(chargerProfil(code));
    if (profil && profil.actif === false) { profil = null; connecte = false; return { desactive: true }; }
    connecte = Boolean(profil);
    if (connecte) noterContact(code);
    await lireNiveau();
    if (connecte) annoncerConnexion();
    return profil;
  } catch {
    connecte = false;
    return null;
  }
}

/**
 * Dernier contact réussi avec le serveur, par entreprise (audit A6) : au-delà de 72 h sans contact,
 * l'application exige une connexion en ligne avant de rouvrir les données de l'appareil.
 */
const cleContact = (code) => `btp_dernier_contact_${code}`;
function noterContact(code) { localStorage.setItem(cleContact(code), String(Date.now())); }
/** Date (ms) du dernier contact avec le serveur, ou 0 si jamais */
export const dernierContact = (code) => Number(localStorage.getItem(cleContact(code)) || 0);

/**
 * Relit SON profil sur le serveur (rôle, chantiers, fonction) pendant l'utilisation (v0.15) :
 * la direction peut l'avoir changé depuis un autre téléphone (affectation à un chantier...).
 */
export async function rechargerProfil() {
  if (!estConnecte()) return null;
  try {
    const p = await avecDelai(chargerProfil(codeCourant()));
    if (p) profil = p;
    return p;
  } catch {
    return null;
  }
}

/** Reprend la session serveur gardée sur l'appareil (au démarrage) */
export async function restaurer(code) {
  if (!sb()) return null;
  try {
    // v0.20 (audit « sessions qui expirent ») : le serveur ferme les sessions de plus de 7 jours ou
    // inutilisées depuis 72 h. Si une session était gardée sur l'appareil et que le serveur la REFUSE
    // (la bibliothèque l'efface alors), on le signale : le mot de passe doit être redemandé.
    // (Sans réseau, la bibliothèque garde la session : le mode hors ligne continue de fonctionner.)
    const cle = projetPour(code).session;
    const avaitSession = Boolean(localStorage.getItem(cle));
    const { data: { session } } = await sb().auth.getSession();
    if (!session) return (avaitSession && navigator.onLine && !localStorage.getItem(cle)) ? { expiree: true } : null;
    profil = navigator.onLine ? await avecDelai(chargerProfil(code)) : null;
    if (profil && profil.actif === false) { profil = null; connecte = false; return { desactive: true }; }
    connecte = Boolean(profil);
    if (connecte) noterContact(code);
    await lireNiveau();
    if (connecte) annoncerConnexion();
    return profil;
  } catch {
    return null;
  }
}

/**
 * Verrouillage de l'application (connexion rapide, v0.12) : la session serveur reste sur l'appareil
 * mais n'est plus utilisée (messagerie, appels, temps réel arrêtés) jusqu'au déverrouillage,
 * qui la reprend avec restaurer().
 */
export function suspendre() {
  connecte = false;
  profil = null;
  window.dispatchEvent(new CustomEvent('btp:serveur-deconnecte'));
}

export async function deconnecter() {
  connecte = false;
  profil = null;
  niveauAuth = 'aal1';
  window.dispatchEvent(new CustomEvent('btp:serveur-deconnecte')); // ex. : arrêt de l'écoute des appels
  try { await sb()?.auth.signOut({ scope: 'local' }); } catch { /* hors ligne : la session locale est effacée quand même */ }
}

/** Change le mot de passe sur le serveur (renvoie false si impossible pour l'instant) */
export async function changerMotDePasse(nouveau) {
  if (!estConnecte()) return false;
  const { error } = await sb().auth.updateUser({ password: nouveau });
  if (!error) await sb().rpc('mot_de_passe_choisi'); // plus de mot de passe temporaire, sur tous les téléphones
  return !error;
}

/** « Mot de passe oublié ? » est-il proposé pour l'entreprise ouverte ? (démonstration seulement) */
export const codeSecoursPermis = () => Boolean(projetPour(codeCourant()).codeSecours);

/**
 * Nouveau mot de passe SANS l'ancien, avec le code de secours (fonction serveur « mot-de-passe-oublie »,
 * démonstration seulement). C'est le serveur qui vérifie le code. Lance une erreur lisible en cas de refus.
 */
export async function motDePasseOublie(identifiant, codeSecours, motDePasse) {
  if (!codeSecoursPermis()) throw new Error('Demandez une réinitialisation à la direction ou au support technique.');
  if (!sb() || !navigator.onLine) throw new Error('Pas de réseau : le changement du mot de passe demande une connexion.');
  let reponse;
  try {
    reponse = await avecDelai(sb().functions.invoke('mot-de-passe-oublie', { body: { identifiant, codeSecours, motDePasse } }), 30000);
  } catch { throw new Error('Serveur injoignable, réessayez.'); }
  if (!reponse.error) return;
  let message = '';
  try { message = (await reponse.error.context.json()).erreur || ''; } catch { /* réponse non lisible */ }
  throw new Error(message || 'Serveur injoignable, réessayez.');
}

/**
 * Écran du code entreprise : le code existe-t-il sur le serveur ? (null si injoignable)
 * Passe par la fonction serveur « code-entreprise » (v0.10) qui vérifie d'abord le jeton anti-robot,
 * puis limite les essais (20 par adresse et par 10 minutes). Refus : { erreur }.
 */
export async function entrepriseExiste(code) {
  if (!sb(code) || !navigator.onLine) return null;
  try {
    const jeton = projetPour(code).antirobot ? await jetonAntiRobot('code') : '';
    const { data, error } = await avecDelai(sb(code).functions.invoke('code-entreprise', { body: { code, jeton } }), 30000);
    if (error) {
      let message = '';
      try { message = (await error.context.json()).erreur || ''; } catch { /* réponse non lisible */ }
      return message ? { erreur: message } : null;
    }
    return data?.entreprise || false;
  } catch {
    return null;
  }
}

/**
 * Appelle la fonction serveur de gestion des comptes (création, modification, mot de passe,
 * nouvelle entreprise). Elle seule détient la clé secrète. Lance une erreur lisible en cas d'échec.
 */
export async function gererComptes(action, donnees) {
  if (!estConnecte()) throw new Error('Serveur injoignable : la modification est faite sur cet appareil seulement.');
  const { data, error } = await avecDelai(sb().functions.invoke('gerer-comptes', { body: { action, ...donnees } }), 15000);
  if (error) {
    let message = error.message;
    try { message = (await error.context.json()).erreur || message; } catch { /* réponse non lisible */ }
    throw new Error(message);
  }
  return data;
}

/**
 * Recopie sur le serveur une modification de compte faite dans l'application
 * (nom, fonction, rôle, chantiers, actif). Renvoie '' si c'est fait, sinon un message à afficher.
 * Important : les chantiers d'un compte servent aux règles de la messagerie côté serveur.
 */
export async function synchroniserCompte(u) {
  try {
    await gererComptes('maj_compte', { compte: { local_id: u.id, nom: u.nom, fonction: u.fonction || '', role: u.role, chantiers: u.chantiers || [], actif: u.actif !== false } });
    return '';
  } catch (err) {
    return err.message;
  }
}

/* ------------------------------------------------------------------ */
/* Double authentification (comptes concepteurs)                       */
/* ------------------------------------------------------------------ */
/*
 * Principe (norme TOTP, la même que pour les banques en ligne) :
 *   1. à la première connexion, le concepteur scanne un QR code avec une application
 *      d'authentification sur SON téléphone ; le serveur et l'application partagent alors un secret ;
 *   2. ensuite, à chaque connexion, il saisit le code à 6 chiffres affiché par l'application
 *      (il change toutes les 30 secondes).
 * Sans ce code, le serveur refuse TOUTES les actions de concepteur (règle "aal2" dans la base
 * et dans la fonction "gerer-comptes") : un mot de passe volé ne suffit plus.
 */

/** Vrai si la session serveur a passé la double authentification */
export const doubleAuthFaite = () => connecte && niveauAuth === 'aal2';
/** Vrai si le compte a ACTIVÉ la double authentification (application d'authentification configurée) */
export const doubleAuthActivee = () => niveauSuivant === 'aal2';
/** Vrai si le serveur attend le code à 6 chiffres pour cette session */
export const codeDemande = () => connecte && niveauSuivant === 'aal2' && niveauAuth !== 'aal2';

/** Le compte a-t-il déjà une application d'authentification configurée ? Renvoie son facteur ou null */
export async function facteurConfigure() {
  const { data, error } = await avecDelai(sb().auth.mfa.listFactors());
  if (error) throw new Error('Serveur injoignable');
  return (data?.totp || []).find((f) => f.status === 'verified') || null;
}

/**
 * Première configuration : crée un nouveau secret et renvoie de quoi l'afficher
 * { id, qr (image SVG à scanner), secret (à saisir à la main si le scan est impossible) }.
 * Les essais de configuration non terminés sont d'abord effacés.
 */
export async function preparerDoubleAuth() {
  const { data: liste } = await sb().auth.mfa.listFactors();
  for (const f of (liste?.all || []).filter((x) => x.status !== 'verified')) await sb().auth.mfa.unenroll({ factorId: f.id });
  const { data, error } = await avecDelai(sb().auth.mfa.enroll({
    factorType: 'totp', friendlyName: `Build Tracking Pro ${new Date().toISOString().slice(0, 16)}`, issuer: 'Build Tracking Pro',
  }));
  if (error) throw new Error('Configuration impossible pour le moment. Réessayez.');
  return { id: data.id, qr: data.totp.qr_code, secret: data.totp.secret };
}

/**
 * Vérifie un code à 6 chiffres. En cas de succès, la session passe au niveau "aal2",
 * la connexion est inscrite au journal de sécurité, et la messagerie peut démarrer.
 */
export async function verifierCode(factorId, code) {
  // Le serveur exige que la demande et la vérification viennent de la MÊME adresse IP.
  // Un téléphone qui passe du Wi-Fi à la 4G change d'adresse : on réessaie alors (3 fois au plus).
  let error = null;
  for (let essai = 0; essai < 3; essai++) {
    ({ error } = await avecDelai(sb().auth.mfa.challengeAndVerify({ factorId, code: String(code).replace(/\s/g, '') })));
    if (!error || error.code !== 'mfa_ip_address_mismatch') break;
  }
  if (error?.code === 'mfa_ip_address_mismatch') {
    throw Object.assign(new Error('Réseau instable (adresse changeante). Ressaisissez le code'), { reseau: true });
  }
  if (error?.status === 429) throw new Error('Trop d\'essais : patientez une minute');
  if (error) throw new Error('Code incorrect ou expiré. Utilisez le code affiché en ce moment');
  await lireNiveau();
  if (niveauAuth !== 'aal2') throw new Error('Vérification incomplète. Réessayez.');
  if (profil?.role === 'concepteur') sb().rpc('noter_connexion_concepteur', { p_appareil: navigator.userAgent.slice(0, 200) }).then(() => {}, () => {});
  annoncerConnexion();
  return true;
}

/**
 * Désactive la double authentification du compte (choix personnel, écran « Mon compte »).
 * Le serveur l'exige : la session doit avoir passé le code (aal2). Interdit aux comptes techniques.
 */
export async function desactiverDoubleAuth() {
  if (ROLES_DOUBLE_AUTH_OBLIGATOIRE.includes(profil?.role)) throw new Error('Obligatoire pour ce compte.');
  const f = await facteurConfigure();
  if (!f) return;
  const { error } = await avecDelai(sb().auth.mfa.unenroll({ factorId: f.id }));
  if (error) throw new Error('Désactivation impossible : reconnectez-vous avec votre code puis réessayez.');
  await sb().auth.refreshSession().catch(() => {});
  await lireNiveau();
}

/** Journal de sécurité des concepteurs (connexions, créations d'entreprises, réinitialisations) */
export async function journalSecurite(limite = 40) {
  const { data, error } = await avecDelai(sb().from('journal_securite').select('*').order('date', { ascending: false }).limit(limite));
  if (error) throw new Error('Journal illisible');
  return data || [];
}
