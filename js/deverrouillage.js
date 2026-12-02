/**
 * deverrouillage.js — Méthodes de connexion rapide sur CET appareil (version 0.12).
 *
 * Après une connexion avec le mot de passe, chacun peut choisir (écran « Mon compte ») comment
 * ROUVRIR l'application sur son téléphone, sans retaper le mot de passe :
 *   - « pin »       : code PIN de 4 à 6 chiffres (fonctionne sans réseau) ;
 *   - « biometrie » : empreinte digitale ou visage, par le capteur du téléphone (clé d'accès WebAuthn,
 *                     fonctionne sans réseau) ;
 *   - « code »      : code à 6 chiffres de l'application d'authentification (Google Authenticator…),
 *                     vérifié par le SERVEUR (réseau nécessaire ; double authentification activée).
 * Le mot de passe reste toujours possible.
 *
 * Fonctionnement : après 30 minutes sans activité (ou à la réouverture), l'application se
 * VERROUILLE au lieu de déconnecter : les données et la session serveur restent sur l'appareil,
 * mais rien n'est affiché tant que la personne ne s'est pas identifiée avec sa méthode.
 * Limites de sécurité :
 *   - 5 erreurs de PIN (ou 3 refus d'empreinte) : la méthode est effacée, mot de passe obligatoire ;
 *   - au plus 7 jours après la dernière connexion avec le mot de passe ;
 *   - « Se déconnecter » demande toujours le mot de passe à la prochaine connexion ;
 *   - comptes techniques (concepteurs, maintenance) : pas de connexion rapide (mot de passe + code).
 *
 * Tout est rangé SUR L'APPAREIL (jamais envoyé au serveur) : le PIN sous forme d'empreinte PBKDF2
 * (600 000 itérations, comme les mots de passe), et pour l'empreinte digitale seulement la clé
 * PUBLIQUE du capteur (l'empreinte elle-même ne quitte jamais le capteur du téléphone).
 */
import { codeCourant } from './plateforme.js';

export const METHODES = {
  mdp: 'Mot de passe seulement',
  pin: 'Code PIN',
  biometrie: 'Empreinte digitale ou visage',
  code: 'Code de l\'application d\'authentification',
};
export const ROLES_EXCLUS = ['concepteur', 'developpeur']; // mot de passe + code obligatoires
export const VALIDITE_MS = 7 * 24 * 3600 * 1000;           // 7 jours après la dernière connexion par mot de passe
const MAX_ESSAIS_PIN = 5;
const MAX_ESSAIS_BIOMETRIE = 3;
const ITERATIONS_PIN = 600_000;

const cle = (userId) => `btp_deverrouillage_${codeCourant()}_${userId}`;
const enBase64 = (o) => btoa(String.fromCharCode(...new Uint8Array(o)));
const deBase64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
const enBase64Url = (o) => enBase64(o).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** Réglage de l'appareil pour ce compte : { methode, pin?, cle?, essais } ou null */
export function reglage(userId) {
  try { return JSON.parse(localStorage.getItem(cle(userId)) || 'null'); } catch { return null; }
}
const enregistrer = (userId, r) => localStorage.setItem(cle(userId), JSON.stringify(r));
/** Revient au mot de passe seul (méthode effacée de l'appareil) */
export function effacer(userId) { localStorage.removeItem(cle(userId)); }

/** La connexion rapide est-elle permise pour ce compte ? */
export const permise = (u) => Boolean(u) && !ROLES_EXCLUS.includes(u.role);
/** Méthode rapide active sur cet appareil ('pin', 'biometrie', 'code') ou '' */
export function methodeActive(u) {
  if (!permise(u)) return '';
  const r = reglage(u.id);
  return r && r.methode !== 'mdp' ? r.methode : '';
}

/* ---------------------------------------- Code PIN ---------------------------------------- */

/** Refuse les PIN trop faciles à deviner. Renvoie '' si le PIN convient, sinon le problème. */
export function verifierPinChoisi(pin) {
  if (!/^\d{4,6}$/.test(pin)) return 'Le code PIN doit faire 4 à 6 chiffres.';
  if (/^(\d)\1+$/.test(pin)) return 'Évitez un PIN fait d\'un seul chiffre répété.';
  const suite = '0123456789012345';
  if (suite.includes(pin) || [...suite].reverse().join('').includes(pin)) return 'Évitez une suite de chiffres (1234, 9876…).';
  if (/^(19|20)\d{2}$/.test(pin)) return 'Évitez une année (date de naissance…).';
  return '';
}

async function empreintePin(pin, sel) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: deBase64(sel), iterations: ITERATIONS_PIN }, k, 256);
  return enBase64(bits);
}

/** Active le PIN pour ce compte sur cet appareil */
export async function activerPin(userId, pin) {
  const probleme = verifierPinChoisi(pin);
  if (probleme) throw new Error(probleme);
  const sel = enBase64(crypto.getRandomValues(new Uint8Array(16)));
  enregistrer(userId, { methode: 'pin', pin: { sel, hash: await empreintePin(pin, sel) }, essais: 0 });
}

/**
 * Vérifie le PIN. Renvoie true, ou lance une erreur (avec le nombre d'essais restants).
 * Au 5e échec, le PIN est effacé : le mot de passe devient obligatoire.
 */
export async function verifierPin(userId, pin) {
  const r = reglage(userId);
  if (r?.methode !== 'pin' || !r.pin) throw new Error('Aucun PIN sur cet appareil. Utilisez le mot de passe.');
  const calcule = await empreintePin(String(pin), r.pin.sel);
  let diff = calcule.length ^ r.pin.hash.length;
  for (let i = 0; i < Math.min(calcule.length, r.pin.hash.length); i++) diff |= calcule.charCodeAt(i) ^ r.pin.hash.charCodeAt(i);
  if (diff === 0) { enregistrer(userId, { ...r, essais: 0 }); return true; }
  const essais = (r.essais || 0) + 1;
  if (essais >= MAX_ESSAIS_PIN) {
    effacer(userId);
    throw Object.assign(new Error('Trop d\'erreurs : le PIN est désactivé. Connectez-vous avec votre mot de passe.'), { epuise: true });
  }
  enregistrer(userId, { ...r, essais });
  throw new Error(`Code PIN incorrect (${MAX_ESSAIS_PIN - essais} essai(s) restant(s)).`);
}

/* ------------------------------- Empreinte digitale / visage ------------------------------- */

/** Le téléphone a-t-il un capteur utilisable par l'application ? */
export async function biometrieDisponible() {
  try {
    return Boolean(window.PublicKeyCredential && window.isSecureContext
      && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
  } catch { return false; }
}

/** Crée la clé du capteur pour ce compte (le téléphone demande l'empreinte ou le visage) */
export async function activerBiometrie(u) {
  if (!await biometrieDisponible()) throw new Error('Ce téléphone ou ce navigateur ne propose pas l\'empreinte ou le visage.');
  let cred;
  try {
    cred = await navigator.credentials.create({ publicKey: {
      rp: { name: 'Build Tracking Pro', id: location.hostname },
      user: { id: crypto.getRandomValues(new Uint8Array(16)), name: `${u.identifiant}@${codeCourant()}`, displayName: u.nom || u.identifiant },
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }], // ECDSA P-256 (pris en charge partout)
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
      attestation: 'none',
      timeout: 60000,
    } });
  } catch (e) {
    throw new Error(e?.name === 'NotAllowedError' ? 'Opération annulée.' : 'Le capteur n\'a pas pu être configuré.');
  }
  const pk = cred?.response?.getPublicKey?.();
  if (!pk || cred.response.getPublicKeyAlgorithm?.() !== -7) throw new Error('Ce téléphone ne permet pas cette méthode. Choisissez le code PIN.');
  enregistrer(u.id, { methode: 'biometrie', cle: { id: enBase64(cred.rawId), pk: enBase64(pk) }, essais: 0 });
}

/** Signature DER (renvoyée par le capteur) -> format brut r||s attendu par le navigateur */
function derVersBrut(der) {
  const d = new Uint8Array(der);
  let i = 2; // 0x30 longueur
  const lire = () => {
    i++; // 0x02
    const n = d[i++];
    let v = d.slice(i, i + n); i += n;
    while (v.length > 32 && v[0] === 0) v = v.slice(1);
    const sortie = new Uint8Array(32); sortie.set(v, 32 - v.length);
    return sortie;
  };
  const r = lire(); const s = lire();
  const brut = new Uint8Array(64); brut.set(r); brut.set(s, 32);
  return brut;
}

/**
 * Demande l'empreinte ou le visage, puis VÉRIFIE la signature du capteur avec la clé publique
 * enregistrée (défi aléatoire, adresse de l'application, « personne vérifiée » par le capteur).
 */
export async function verifierBiometrie(userId) {
  const r = reglage(userId);
  if (r?.methode !== 'biometrie' || !r.cle) throw new Error('Empreinte non configurée sur cet appareil.');
  const defi = crypto.getRandomValues(new Uint8Array(32));
  let rep;
  try {
    rep = await navigator.credentials.get({ publicKey: {
      challenge: defi, rpId: location.hostname, userVerification: 'required', timeout: 60000,
      allowCredentials: [{ type: 'public-key', id: deBase64(r.cle.id), transports: ['internal'] }],
    } });
  } catch (e) {
    throw new Error(e?.name === 'NotAllowedError' ? 'Empreinte annulée ou non reconnue. Réessayez ou utilisez le mot de passe.' : 'Le capteur ne répond pas.');
  }
  const a = rep.response;
  let valide = false;
  try {
    const client = JSON.parse(new TextDecoder().decode(a.clientDataJSON));
    const donnees = new Uint8Array(a.authenticatorData);
    const personneVerifiee = (donnees[32] & 0x04) !== 0;
    if (client.type === 'webauthn.get' && client.challenge === enBase64Url(defi) && client.origin === location.origin && personneVerifiee) {
      const hashClient = new Uint8Array(await crypto.subtle.digest('SHA-256', a.clientDataJSON));
      const signe = new Uint8Array(donnees.length + 32); signe.set(donnees); signe.set(hashClient, donnees.length);
      const clePub = await crypto.subtle.importKey('spki', deBase64(r.cle.pk), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
      valide = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, clePub, derVersBrut(a.signature), signe);
    }
  } catch { valide = false; }
  if (valide) { enregistrer(userId, { ...r, essais: 0 }); return true; }
  const essais = (r.essais || 0) + 1;
  if (essais >= MAX_ESSAIS_BIOMETRIE) { effacer(userId); throw Object.assign(new Error('Vérification refusée plusieurs fois : connectez-vous avec le mot de passe.'), { epuise: true }); }
  enregistrer(userId, { ...r, essais });
  throw new Error('Vérification refusée. Réessayez.');
}

/* -------------------------- Code de l'application d'authentification -------------------------- */

/** Active la méthode « code » (la vérification elle-même est faite par le serveur, voir auth.js) */
export function activerCode(userId) { enregistrer(userId, { methode: 'code', essais: 0 }); }
