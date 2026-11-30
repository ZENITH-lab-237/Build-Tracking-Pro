/**
 * chiffrement.js — Chiffrement des données gardées sur le téléphone (audit de sécurité, v0.8).
 *
 * Chaque document de la base locale (IndexedDB) est chiffré avec AES-GCM 256 bits avant d'être
 * écrit, et déchiffré à la lecture. js/db.js le fait automatiquement : les écrans ne voient rien.
 *
 * La clé :
 *   - est créée au hasard sur le téléphone, une par entreprise (une par base) ;
 *   - est « non exportable » : le navigateur s'en sert mais ne la donne jamais, même au code
 *     de l'application. Copier les fichiers de la base (sauvegarde du téléphone, autre
 *     application, ordinateur branché) ne donne que des données illisibles ;
 *   - est gardée dans une base séparée ("btp-cles").
 * EFFACER LA CLÉ rend toutes les données de l'entreprise illisibles pour toujours, sur-le-champ :
 * c'est ainsi que l'on « vide » le téléphone (déconnexion, compte désactivé, 72 h sans serveur).
 *
 * Limite honnête : quelqu'un qui utilise le téléphone DÉVERROUILLÉ avec l'application ouverte
 * voit ce que l'application montre. D'où le code de verrouillage du téléphone (charte de sécurité)
 * et la déconnexion automatique après inactivité.
 *
 * Les photos et vocaux (objets Blob) sont chiffrés à part, octet par octet.
 */

const BASE_CLES = 'btp-cles';
// nom de base -> PROMESSE de la clé. On garde la promesse (et pas la clé) : si plusieurs parties de
// l'application demandent la clé EN MÊME TEMPS au démarrage, elles attendent toutes la même, au lieu
// d'en créer chacune une différente (erreur corrigée en 0.9.2 : données illisibles au redémarrage).
const cles = new Map();

/** Ouvre la petite base qui contient les clés */
function ouvrirBaseCles() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(BASE_CLES, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('cles', { keyPath: 'base' });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function requeteCles(mode, action) {
  return ouvrirBaseCles().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction('cles', mode);
    const req = action(tx.objectStore('cles'));
    tx.oncomplete = () => { db.close(); resolve(req?.result); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  }));
}

/** Clé de chiffrement d'une base (créée à la première utilisation) */
export function cleDe(nomBase) {
  if (!cles.has(nomBase)) {
    const promesse = (async () => {
      let enreg = await requeteCles('readonly', (t) => t.get(nomBase));
      if (!enreg) {
        // extractable = false : la clé ne pourra jamais être lue, seulement utilisée
        const cle = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
        enreg = { base: nomBase, cle, creeLe: new Date().toISOString() };
        // add (et non put) : si un autre onglet a créé la clé entre-temps, on garde la SIENNE
        try { await requeteCles('readwrite', (t) => t.add(enreg)); } catch { enreg = await requeteCles('readonly', (t) => t.get(nomBase)); }
      }
      return enreg.cle;
    })();
    cles.set(nomBase, promesse);
    promesse.catch(() => cles.delete(nomBase)); // en cas d'échec, on réessaiera à la prochaine demande
  }
  return cles.get(nomBase);
}

/** Efface la clé d'une base : ses données deviennent illisibles pour toujours */
export async function effacerCle(nomBase) {
  cles.delete(nomBase);
  await requeteCles('readwrite', (t) => t.delete(nomBase));
}

/** Vrai si un enregistrement de la base est chiffré (format de la version 0.8) */
export const estChiffre = (enreg) => Boolean(enreg && enreg._c && enreg._iv);

/**
 * Chiffre un document. Les objets Blob (photos, vocaux) sont retirés du texte et chiffrés à part.
 * Renvoie l'enregistrement à écrire : { id, _c, _iv, _blobs }
 */
export async function chiffrer(cle, doc) {
  const blobs = [];
  const texte = JSON.stringify(doc, (_k, v) => {
    if (v instanceof Blob) { blobs.push(v); return { __blob: blobs.length - 1 }; }
    return v;
  });
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const _c = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cle, new TextEncoder().encode(texte));
  const _blobs = [];
  for (const b of blobs) {
    const ivb = crypto.getRandomValues(new Uint8Array(12));
    _blobs.push({ type: b.type, iv: ivb, c: await crypto.subtle.encrypt({ name: 'AES-GCM', iv: ivb }, cle, await b.arrayBuffer()) });
  }
  return { id: doc.id, _c, _iv: iv, _blobs };
}

/** Déchiffre un enregistrement (un document ancien, non chiffré, est rendu tel quel) */
export async function dechiffrer(cle, enreg) {
  if (!estChiffre(enreg)) return enreg;
  const clair = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: enreg._iv }, cle, enreg._c);
  const blobs = [];
  for (const b of enreg._blobs || []) {
    blobs.push(new Blob([await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.iv }, cle, b.c)], { type: b.type }));
  }
  return JSON.parse(new TextDecoder().decode(clair), (_k, v) => (v && typeof v === 'object' && Number.isInteger(v.__blob) ? blobs[v.__blob] : v));
}
