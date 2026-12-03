/**
 * db.js — Accès "bas niveau" à la base de données locale du téléphone.
 *
 * On utilise IndexedDB, une base de données intégrée à tous les navigateurs.
 * Avantages pour le terrain :
 *   - les données restent sur le téléphone, même sans réseau ;
 *   - elle peut stocker des photos (contrairement à localStorage, limité à ~5 Mo).
 *
 * Organisation : une "table" (object store) par type de document.
 * Chaque document possède un champ "id" unique.
 *
 * IMPORTANT : les autres fichiers ne doivent PAS appeler ce fichier directement,
 * sauf js/store.js (et auth.js pour les comptes).
 *
 * CHIFFREMENT (v0.8, audit de sécurité) : chaque document est chiffré (AES-GCM) avant d'être
 * écrit et déchiffré à la lecture, avec une clé propre à l'entreprise (voir js/chiffrement.js).
 * Les documents écrits par les anciennes versions (non chiffrés) restent lisibles et sont
 * chiffrés automatiquement à l'ouverture de la base.
 */
import { cleDe, chiffrer, dechiffrer, estChiffre, effacerCle } from './chiffrement.js';

/**
 * UNE BASE PAR ENTREPRISE CLIENTE : les données de deux entreprises ne se mélangent jamais.
 * L'entreprise DEMO garde le nom de base des versions précédentes (ses données sont conservées).
 */
const BASE_HERITEE = 'build-tracking-pro';
export function nomBasePour(code) {
  return code === 'DEMO' ? BASE_HERITEE : `btp-entreprise-${code}`;
}
let nomBase = null; // base de l'entreprise ouverte (choisie avec choisirBase)

// À augmenter si l'on ajoute une nouvelle collection (déclenche "onupgradeneeded")
const VERSION_BASE = 5; // v2 : "parametres" et "signalements" · v3 : messagerie · v4 : étapes de construction · v5 : ventes

/**
 * Liste des collections. Elles reprennent le futur modèle Firestore
 * (voir docs/MODELE_DONNEES.md).
 */
export const COLLECTIONS = [
  'parametres',     // réglages : profil de l'entreprise (nom, logo, couleur)
  'utilisateurs',   // comptes, rôles et empreintes des mots de passe
  'chantiers',      // informations générales de chaque chantier
  'marges',         // montant du marché et marge : SÉPARÉ du chantier (données sensibles)
  'lignesBudget',   // budget prévu par lot (DQE)
  'depenses',       // coûts réels
  'articles',       // catalogue des matériaux (ciment, fer, sable...)
  'mouvementsStock',// entrées et sorties de stock par chantier
  'demandesAchat',  // demandes d'achat -> validation -> commande -> réception
  'rapports',       // rapports journaliers (avec photos)
  'signalements',   // problèmes / besoins remontés par les équipes de chantier
  'etapes',         // étapes de construction d'un chantier (v0.15) : elles calculent l'avancement
  'produits',      // ventes (v0.18) : catalogue des produits finis (sans prix)
  'tarifs',        // ventes : prix de vente HT par produit, et réglages (id 'reglages' : taux de TVA...)
  'clients',       // ventes : fichier clients
  'ventes',        // ventes : devis, commandes, factures
  'livraisons',    // ventes : bons de livraison (sans prix)
  'mouvementsProduits', // ventes : production, sorties sur livraison, ajustements
  'encaissements', // ventes : paiements reçus
  'conversations',  // messagerie : conversations directes et groupes
  'messages',       // messagerie : messages (texte, vocal, pièces jointes)
  'journal',        // historique des modifications (qui a fait quoi, quand)
  'fileSync',       // file d'attente des envois vers le serveur (mode hors ligne)
];

let connexion = null; // On garde la connexion ouverte pour ne pas la rouvrir à chaque fois

/** Choisit l'entreprise dont on va lire et écrire les données (ferme la base précédente) */
export function choisirBase(code) {
  if (connexion) { connexion.close(); connexion = null; }
  nomBase = code ? nomBasePour(code) : null;
}

/** Vrai si une entreprise a été choisie (sinon, il faut d'abord saisir le code entreprise) */
export function baseChoisie() {
  return Boolean(nomBase);
}

/** Crée les collections manquantes (première ouverture ou nouvelle version) */
function creerCollections(db) {
  for (const nom of COLLECTIONS) {
    if (!db.objectStoreNames.contains(nom)) db.createObjectStore(nom, { keyPath: 'id' });
  }
}

/**
 * Remplit la base d'une AUTRE entreprise (création d'une entreprise cliente),
 * sans toucher à la base actuellement ouverte.
 *   donnees : { collection: [documents...] }
 */
export async function initialiserBase(code, donnees) {
  // Documents chiffrés AVANT la transaction (une transaction IndexedDB ne peut pas attendre)
  const cle = await cleDe(nomBasePour(code));
  const chiffres = {};
  for (const nom of Object.keys(donnees)) chiffres[nom] = await Promise.all(donnees[nom].map((d) => chiffrer(cle, d)));
  donnees = chiffres;
  return new Promise((resolve, reject) => {
    const requete = indexedDB.open(nomBasePour(code), VERSION_BASE);
    requete.onupgradeneeded = () => creerCollections(requete.result);
    requete.onerror = () => reject(requete.error);
    requete.onsuccess = () => {
      const db = requete.result;
      const noms = Object.keys(donnees);
      const tx = db.transaction(noms, 'readwrite');
      for (const nom of noms) for (const doc of donnees[nom]) tx.objectStore(nom).put(doc);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    };
  });
}

/** Ouvre (ou crée) la base de l'entreprise choisie. Renvoie une promesse avec la connexion. */
export function ouvrirBase() {
  if (connexion) return Promise.resolve(connexion);
  if (!nomBase) return Promise.reject(new Error('Aucune entreprise choisie : saisissez le code entreprise.'));

  return new Promise((resolve, reject) => {
    const requete = indexedDB.open(nomBase, VERSION_BASE);

    // Appelé seulement à la première ouverture ou quand VERSION_BASE augmente
    requete.onupgradeneeded = () => creerCollections(requete.result);

    // Mise à jour BLOQUÉE : une ancienne version de l'application est encore ouverte
    // (autre onglet, ou application installée restée en arrière-plan) et garde la base.
    // On prévient l'utilisateur ; dès que l'ancienne version est fermée, l'ouverture
    // reprend toute seule (onsuccess est alors appelé).
    requete.onblocked = () => {
      window.dispatchEvent(new CustomEvent('btp:base-bloquee'));
    };

    requete.onsuccess = () => {
      connexion = requete.result;
      // Si une nouvelle version de l'application ouvre la base dans un autre onglet,
      // on ferme celle-ci pour ne pas bloquer la mise à jour.
      connexion.onversionchange = () => { connexion.close(); connexion = null; };
      resolve(connexion);
      chiffrerAnciensDocuments(nomBase).catch((err) => console.warn('Chiffrement des anciens documents', err));
    };
    requete.onerror = () => reject(requete.error);
  });
}

/**
 * Fonction interne : exécute une opération dans une "transaction".
 * mode = 'readonly' (lecture) ou 'readwrite' (écriture).
 */
async function operation(collection, mode, action) {
  const db = await ouvrirBase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(collection, mode);
    const table = tx.objectStore(collection);
    const requete = action(table);
    tx.oncomplete = () => resolve(requete?.result);
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Déchiffre un enregistrement. S'il est ILLISIBLE (chiffré avec une clé perdue, par exemple par
 * l'erreur de la version 0.8/0.9.1), il est retiré de l'appareil au lieu de bloquer l'application :
 * les données de l'entreprise reviennent du serveur à la synchronisation suivante.
 */
async function dechiffrerOuRetirer(collection, cle, enreg) {
  try {
    return await dechiffrer(cle, enreg);
  } catch {
    console.warn(`Document illisible retiré de l'appareil : ${collection}/${enreg?.id}`);
    // Les données de l'appareil sont INCOMPLÈTES : on les recevra toutes à nouveau du serveur, et on
    // n'enverra jamais cette copie incomplète comme « première copie » (voir sync.js et seed.js).
    localStorage.removeItem(`btp_curseur_sync_${codeDeLaBase()}`);
    localStorage.setItem(`btp_donnees_illisibles_${codeDeLaBase()}`, new Date().toISOString());
    await operation(collection, 'readwrite', (t) => t.delete(enreg.id)).catch(() => {});
    return undefined;
  }
}
/** Code entreprise de la base ouverte (inverse de nomBasePour) */
const codeDeLaBase = () => (nomBase === BASE_HERITEE ? 'DEMO' : String(nomBase || '').replace('btp-entreprise-', ''));

/** Renvoie tous les documents d'une collection (tableau), déchiffrés */
export async function toutLire(collection) {
  const enregs = await operation(collection, 'readonly', (t) => t.getAll());
  const cle = await cleDe(nomBase);
  return (await Promise.all((enregs || []).map((e) => dechiffrerOuRetirer(collection, cle, e)))).filter((d) => d !== undefined);
}

/** Renvoie un document par son id (ou undefined s'il n'existe pas), déchiffré */
export async function lire(collection, id) {
  const enreg = await operation(collection, 'readonly', (t) => t.get(id));
  return enreg === undefined ? undefined : dechiffrerOuRetirer(collection, await cleDe(nomBase), enreg);
}

/** Crée ou remplace un document (il doit avoir un champ id). Il est chiffré avant l'écriture. */
export async function ecrire(collection, document) {
  const enreg = await chiffrer(await cleDe(nomBase), document);
  return operation(collection, 'readwrite', (t) => t.put(enreg));
}

/** Chiffre les documents écrits en clair par les versions précédentes (une seule fois par base) */
const chiffrementsEnCours = new Set();
async function chiffrerAnciensDocuments(base) {
  const repere = `btp_chiffre_${base}`;
  if (localStorage.getItem(repere) || chiffrementsEnCours.has(base)) return;
  chiffrementsEnCours.add(base);
  try { await chiffrerAnciensDocumentsUneFois(base, repere); } finally { chiffrementsEnCours.delete(base); }
}
async function chiffrerAnciensDocumentsUneFois(base, repere) {
  const db = await ouvrirBase();
  const cle = await cleDe(base);
  for (const nom of COLLECTIONS) {
    const enregs = await new Promise((resolve, reject) => {
      const r = db.transaction(nom, 'readonly').objectStore(nom).getAll();
      r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error);
    });
    const clairs = enregs.filter((e) => !estChiffre(e));
    if (!clairs.length) continue;
    const chiffres = await Promise.all(clairs.map((d) => chiffrer(cle, d)));
    await new Promise((resolve, reject) => {
      const tx = db.transaction(nom, 'readwrite');
      chiffres.forEach((c) => tx.objectStore(nom).put(c));
      tx.oncomplete = resolve; tx.onerror = () => reject(tx.error);
    });
  }
  localStorage.setItem(repere, new Date().toISOString());
}

/**
 * EFFACE toutes les données de l'entreprise sur ce téléphone (audit A6) : la clé est détruite
 * (les données deviennent illisibles immédiatement), puis la base elle-même est supprimée.
 * Utilisé quand le compte est désactivé, ou après 72 h sans contact avec le serveur.
 */
export async function effacerDonneesLocales(code) {
  const base = nomBasePour(code);
  if (connexion && nomBase === base) { connexion.close(); connexion = null; }
  await effacerCle(base);
  localStorage.removeItem(`btp_chiffre_${base}`);
  await new Promise((resolve) => {
    const r = indexedDB.deleteDatabase(base);
    r.onsuccess = r.onerror = r.onblocked = () => resolve();
  });
}

/** Supprime un document par son id */
export function supprimer(collection, id) {
  return operation(collection, 'readwrite', (t) => t.delete(id));
}

/** Vide une collection entière (utilisé pour réinitialiser la démo) */
export function vider(collection) {
  return operation(collection, 'readwrite', (t) => t.clear());
}
