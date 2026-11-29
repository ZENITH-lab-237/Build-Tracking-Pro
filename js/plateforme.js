/**
 * plateforme.js — Gestion des entreprises clientes et du "code entreprise".
 *
 * Build Tracking Pro est vendu à plusieurs entreprises. Chacune reçoit un CODE
 * (ex. "DEMO", "SCCP"). Au premier lancement, l'utilisateur saisit ce code :
 *   - il est mémorisé AUTOMATIQUEMENT sur l'appareil (plus besoin de le retaper) ;
 *   - il désigne la base de données de l'entreprise : chaque entreprise a ses propres
 *     comptes, chantiers, logo... et rien n'est partagé avec les autres.
 *
 * Le registre des entreprises est rangé dans une petite base séparée ("btp-plateforme").
 *
 * ⚠️ PROTOTYPE : le registre est sur l'appareil. Une entreprise créée sur un téléphone
 * n'existe donc que sur ce téléphone (sauf DEMO, présente partout). Avec Firebase, le registre
 * sera sur le serveur (collection "entreprises") et le code fonctionnera sur tous les appareils.
 */

const NOM_REGISTRE = 'btp-plateforme';
const CLE_CODE = 'btp_code_entreprise';

/** Entreprises présentes d'office sur tous les appareils */
const ENTREPRISES_INITIALES = [
  { code: 'DEMO', raisonSociale: 'Entreprise BTP Démo', sigle: 'BTP Démo', demo: true, actif: true, creeLe: '2026-11-29T00:00:00.000Z' },
];

let codeActuel = null; // entreprise ouverte en ce moment

/* ------------------------------------------------------------------ */
/* Petite base "registre" (même principe que db.js, en plus simple)     */
/* ------------------------------------------------------------------ */
let registre = null;
function ouvrirRegistre() {
  if (registre) return Promise.resolve(registre);
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(NOM_REGISTRE, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('entreprises', { keyPath: 'code' });
    r.onsuccess = async () => {
      registre = r.result;
      registre.onversionchange = () => { registre.close(); registre = null; };
      resolve(registre);
    };
    r.onerror = () => reject(r.error);
  });
}
async function operation(mode, action) {
  const base = await ouvrirRegistre();
  return new Promise((resolve, reject) => {
    const tx = base.transaction('entreprises', mode);
    const req = action(tx.objectStore('entreprises'));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
  });
}

/** Ajoute les entreprises initiales si elles manquent (à chaque démarrage, sans rien écraser) */
export async function preparerRegistre() {
  for (const e of ENTREPRISES_INITIALES) {
    const existe = await operation('readonly', (t) => t.get(e.code));
    if (!existe) await operation('readwrite', (t) => t.put(e));
  }
}

/* ------------------------------------------------------------------ */
/* Codes                                                               */
/* ------------------------------------------------------------------ */

/** Met un code au format attendu : "sccp " -> "SCCP" */
export function normaliserCode(code) {
  return String(code || '').trim().toUpperCase().replace(/\s+/g, '');
}

/** Un code valide : 3 à 20 caractères, lettres, chiffres et tirets */
export function codeValide(code) {
  return /^[A-Z0-9-]{3,20}$/.test(code);
}

/** Cherche une entreprise active par son code (renvoie undefined si inconnue) */
export async function trouverEntreprise(code) {
  const e = await operation('readonly', (t) => t.get(normaliserCode(code)));
  return e && e.actif !== false ? e : undefined;
}

export function listerEntreprises() {
  return operation('readonly', (t) => t.getAll());
}

/** Enregistre une nouvelle entreprise dans le registre */
export async function enregistrerEntreprise(e) {
  await operation('readwrite', (t) => t.put(e));
}

/* ------------------------------------------------------------------ */
/* Code mémorisé sur l'appareil                                        */
/* ------------------------------------------------------------------ */

/** Code saisi lors d'un lancement précédent (sauvegarde automatique) */
export function codeMemorise() {
  return localStorage.getItem(CLE_CODE);
}

export function memoriserCode(code) {
  localStorage.setItem(CLE_CODE, normaliserCode(code));
}

export function oublierCode() {
  localStorage.removeItem(CLE_CODE);
}

/** Entreprise ouverte en ce moment (null avant la saisie du code) */
export function codeCourant() {
  return codeActuel;
}

export function definirCodeCourant(code) {
  codeActuel = code ? normaliserCode(code) : null;
}
