/**
 * e2e.js — Chiffrement de BOUT EN BOUT de la messagerie (version 0.19).
 *
 * Même principe que WhatsApp : le serveur transporte les messages mais NE PEUT PAS LES LIRE.
 *
 *   1. Chaque appareil fabrique sa paire de clés (ECDH, courbe P-256). La clé PRIVÉE est créée
 *      « non exportable » : elle reste dans le téléphone (base IndexedDB « btp-e2e »), même le code
 *      de l'application ne peut pas la recopier. La clé PUBLIQUE est publiée sur le serveur
 *      (table cles_appareils) pour que les collègues puissent chiffrer POUR cet appareil.
 *   2. Pour chaque message : une clé AES-256-GCM tirée au hasard chiffre le texte et les fichiers.
 *      Cette clé de message est ensuite « emballée » pour chaque appareil de chaque participant
 *      (y compris mes autres appareils) : secret ECDH entre une clé ÉPHÉMÈRE (jetée après l'envoi)
 *      et la clé publique de l'appareil, passé dans HKDF-SHA-256, puis AES-GCM.
 *   3. Le serveur ne reçoit que : le texte chiffré, l'enveloppe { v, eph, iv, cles } et des
 *      fichiers chiffrés (type « application/octet-stream »). Le nom et le type réels des fichiers
 *      voyagent DANS la partie chiffrée.
 *
 * Limites honnêtes (à comparer avec WhatsApp, qui utilise le protocole Signal) :
 *   - pas de « cliquet » (double ratchet) : si la clé privée d'un appareil était volée, les messages
 *     qui lui étaient destinés pourraient être lus (WhatsApp change de clé à chaque message) ;
 *   - un nouvel appareil ne lit pas l'historique chiffré avant sa première connexion (comme WhatsApp) ;
 *   - si un participant n'a encore aucune clé (application pas mise à jour), le message part en clair
 *     et l'écran l'indique (pas de cadenas). Le « code de sécurité » permet de vérifier les clés.
 */

import { sb } from './serveur.js';
import { codeCourant } from './plateforme.js';

const VERSION = 1;
const INFO_HKDF = new TextEncoder().encode('btp-e2e-v1');
const disponible = () => Boolean(globalThis.crypto?.subtle && globalThis.indexedDB);

/* ------------------------------------------------------------------ */
/* Outils : base64 <-> octets                                          */
/* ------------------------------------------------------------------ */
const versB64 = (octets) => {
  const u = new Uint8Array(octets);
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};
const depuisB64 = (texte) => Uint8Array.from(atob(texte), (c) => c.charCodeAt(0));
const aleatoire = (n) => crypto.getRandomValues(new Uint8Array(n));

/* ------------------------------------------------------------------ */
/* Clés de l'appareil (IndexedDB à part, indépendante des données)      */
/* ------------------------------------------------------------------ */
function base() {
  return new Promise((ok, ko) => {
    const r = indexedDB.open('btp-e2e', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('cles');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ko(r.error);
  });
}
async function lire(cle) {
  const db = await base();
  return new Promise((ok, ko) => {
    const r = db.transaction('cles').objectStore('cles').get(cle);
    r.onsuccess = () => ok(r.result || null);
    r.onerror = () => ko(r.error);
  });
}
async function ecrire(cle, valeur) {
  const db = await base();
  return new Promise((ok, ko) => {
    const t = db.transaction('cles', 'readwrite');
    t.objectStore('cles').put(valeur, cle);
    t.oncomplete = () => ok();
    t.onerror = () => ko(t.error);
  });
}

/** Identifiant aléatoire de cet appareil (ne révèle rien sur le téléphone) */
function identifiantAppareil() {
  let id = localStorage.getItem('btp_appareil_id');
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(id || '')) {
    id = versB64(aleatoire(16)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    localStorage.setItem('btp_appareil_id', id);
  }
  return id;
}

const memoire = new Map(); // uuid -> { appareilId, prive, publique (JWK) }

/** Paire de clés de cet appareil pour ce compte (créée à la première utilisation) */
async function mesCles(uuid) {
  if (memoire.has(uuid)) return memoire.get(uuid);
  let c = await lire(`${codeCourant()}:${uuid}`);
  if (!c) {
    const paire = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
    const jwk = await crypto.subtle.exportKey('jwk', paire.publicKey);
    c = { appareilId: identifiantAppareil(), prive: paire.privateKey, publique: { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y }, creeLe: new Date().toISOString() };
    await ecrire(`${codeCourant()}:${uuid}`, c);
  }
  memoire.set(uuid, c);
  return c;
}

/**
 * Publie la clé publique de cet appareil (au démarrage de la messagerie).
 * Renvoie false si le chiffrement n'est pas possible sur ce navigateur.
 */
export async function publierCle(uuid) {
  if (!disponible() || !uuid) return false;
  try {
    const c = await mesCles(uuid);
    const { error } = await sb().from('cles_appareils').upsert({
      user_id: uuid, appareil_id: c.appareilId, entreprise_code: codeCourant(), cle_publique: c.publique, vu_le: new Date().toISOString(),
    }, { onConflict: 'user_id,appareil_id' });
    cacheCles.delete(uuid);
    return !error;
  } catch { return false; }
}

/* ------------------------------------------------------------------ */
/* Clés publiques des participants                                     */
/* ------------------------------------------------------------------ */
const cacheCles = new Map(); // uuid -> { cles: [{appareil_id, cle_publique}], le }

export async function clesDe(uuids) {
  const manquants = uuids.filter((u) => !(cacheCles.get(u)?.le > Date.now() - 60_000));
  if (manquants.length) {
    const { data, error } = await sb().from('cles_appareils').select('user_id, appareil_id, cle_publique').in('user_id', manquants);
    if (error) throw error;
    for (const u of manquants) cacheCles.set(u, { cles: (data || []).filter((d) => d.user_id === u), le: Date.now() });
  }
  return uuids.flatMap((u) => cacheCles.get(u).cles.map((c) => ({ ...c, user_id: u })));
}

/** Tous les participants ont-ils au moins un appareil équipé ? (sinon : envoi en clair) */
export async function chiffrementPossible(uuids) {
  if (!disponible() || !uuids.length) return false;
  try {
    const cles = await clesDe(uuids);
    return uuids.every((u) => cles.some((c) => c.user_id === u));
  } catch { return false; }
}

/* ------------------------------------------------------------------ */
/* Chiffrer / déchiffrer                                               */
/* ------------------------------------------------------------------ */
async function cleEmballage(secret, sel) {
  const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: sel, info: INFO_HKDF },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
const importerPublique = (jwk) => crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y, ext: true }, { name: 'ECDH', namedCurve: 'P-256' }, false, []);

/**
 * Chiffre un contenu pour tous les appareils des participants.
 *   contenu  : objet JSON (ex. { t: texte, p: [{ nom, type, iv }] })
 *   uuids    : participants (moi compris)
 *   cleMessage : clé existante (modification d'un message : ses fichiers restent lisibles)
 * Renvoie { texte (base64), chiffre (enveloppe), cle (clé AES du message, pour les fichiers) }
 */
export const nouvelleCle = () => crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);

export async function chiffrer(contenu, uuids, cleMessage = null) {
  const appareils = await clesDe(uuids);
  if (!appareils.length) throw new Error('Aucune clé de chiffrement');
  cleMessage ||= await nouvelleCle();
  const brute = new Uint8Array(await crypto.subtle.exportKey('raw', cleMessage));
  const iv = aleatoire(12);
  const texte = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cleMessage, new TextEncoder().encode(JSON.stringify(contenu)));
  // Clé éphémère : sert à cet envoi seulement, puis disparaît
  const eph = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const ephJwk = await crypto.subtle.exportKey('jwk', eph.publicKey);
  const cles = {};
  for (const a of appareils) {
    try {
      const secret = await crypto.subtle.deriveBits({ name: 'ECDH', public: await importerPublique(a.cle_publique) }, eph.privateKey, 256);
      const sel = new TextEncoder().encode(`${a.user_id}/${a.appareil_id}`);
      const k = await cleEmballage(secret, sel);
      const ivk = aleatoire(12);
      const emballee = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: ivk }, k, brute);
      cles[`${a.user_id}/${a.appareil_id}`] = `${versB64(ivk)}.${versB64(emballee)}`;
    } catch { /* clé publique invalide : cet appareil est ignoré */ }
  }
  brute.fill(0);
  return {
    texte: versB64(texte),
    chiffre: { v: VERSION, alg: 'P256-HKDF-AESGCM', eph: { kty: 'EC', crv: 'P-256', x: ephJwk.x, y: ephJwk.y }, iv: versB64(iv), cles },
    cle: cleMessage,
  };
}

/** Clé du message pour CET appareil (null si le message n'a pas été chiffré pour lui) */
async function cleDuMessage(chiffre, uuid) {
  const c = await mesCles(uuid);
  const entree = chiffre?.cles?.[`${uuid}/${c.appareilId}`];
  if (!entree) return null;
  const [ivk, emballee] = entree.split('.');
  const secret = await crypto.subtle.deriveBits({ name: 'ECDH', public: await importerPublique(chiffre.eph) }, c.prive, 256);
  const k = await cleEmballage(secret, new TextEncoder().encode(`${uuid}/${c.appareilId}`));
  const brute = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: depuisB64(ivk) }, k, depuisB64(emballee));
  // Exportable seulement en mémoire : sert à ré-emballer la même clé si l'auteur modifie son message
  return crypto.subtle.importKey('raw', brute, 'AES-GCM', true, ['encrypt', 'decrypt']);
}

/**
 * Déchiffre un message reçu. Renvoie { contenu, cle } ou { erreur } :
 *   'autre_appareil' : le message a été chiffré avant que cet appareil ait sa clé ;
 *   'illisible'      : contenu altéré (l'authentification AES-GCM a échoué).
 */
export async function dechiffrer(texte, chiffre, uuid) {
  if (!disponible()) return { erreur: 'illisible' };
  try {
    const cle = await cleDuMessage(chiffre, uuid);
    if (!cle) return { erreur: 'autre_appareil' };
    const clair = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: depuisB64(chiffre.iv) }, cle, depuisB64(texte));
    return { contenu: JSON.parse(new TextDecoder().decode(clair)), cle };
  } catch {
    return { erreur: 'illisible' };
  }
}

/** Fichier joint : chiffré avec la clé du message (vecteur d'initialisation propre à chaque fichier) */
export async function chiffrerFichier(blob, cle) {
  const iv = aleatoire(12);
  const donnees = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cle, await blob.arrayBuffer());
  return { blob: new Blob([donnees], { type: 'application/octet-stream' }), iv: versB64(iv) };
}
export async function dechiffrerFichier(octets, cle, iv, type) {
  const clair = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: depuisB64(iv) }, cle, octets);
  return new Blob([clair], { type });
}

/* ------------------------------------------------------------------ */
/* Code de sécurité (vérifier qu'on parle bien au bon appareil)         */
/* ------------------------------------------------------------------ */
/**
 * 60 chiffres (12 groupes de 5) calculés à partir des clés publiques des deux personnes.
 * Les deux téléphones affichent le MÊME code : on le compare de visu (ou au téléphone).
 * Si quelqu'un (même le serveur) substituait une clé, les codes seraient différents.
 */
export async function codeSecurite(uuidA, uuidB) {
  const cles = await clesDe([uuidA, uuidB]);
  const morceaux = cles.map((c) => `${c.user_id}:${c.cle_publique.x}:${c.cle_publique.y}`).sort();
  const empreinte = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(morceaux.join('|'))));
  const groupes = [];
  for (let i = 0; i < 12; i++) {
    const n = ((empreinte[i * 2] << 16) | (empreinte[i * 2 + 1] << 8) | empreinte[(i + 12) % 32]) % 100000;
    groupes.push(String(n).padStart(5, '0'));
  }
  return { code: groupes.join(' '), appareils: cles.length };
}

export const chiffrementDisponible = disponible;
