/**
 * store.js — Couche d'accès aux données utilisée par tous les écrans.
 *
 * Rôle : chaque enregistrement passe par ici, ce qui garantit que :
 *   1. les dates et l'auteur de la modification sont toujours remplis ;
 *   2. une ligne est ajoutée à l'historique (collection "journal") ;
 *   3. une entrée est ajoutée à la file de synchronisation ("fileSync"),
 *      pour être envoyée au serveur dès que le réseau revient.
 *
 * Passage à Firebase (plus tard) :
 *   - lister/obtenir/enregistrer appelleront Firestore (getDocs, getDoc, setDoc)
 *     au lieu d'IndexedDB. Firestore gère lui-même le mode hors ligne.
 *   - Les écrans (js/views/*) n'auront presque rien à changer, car ils
 *     n'utilisent que les fonctions de ce fichier.
 */

import * as db from './db.js';
import { nouvelId } from './utils.js';
import { utilisateurCourant } from './auth.js';

/** Lit tous les documents d'une collection, avec un filtre optionnel. */
export async function lister(collection, filtre = null) {
  const docs = await db.toutLire(collection);
  return filtre ? docs.filter(filtre) : docs;
}

/** Lit un seul document par son id. */
export function obtenir(collection, id) {
  return db.lire(collection, id);
}

/**
 * Crée ou met à jour un document.
 *   collection  : nom de la collection (ex. 'depenses')
 *   doc         : l'objet à enregistrer (s'il n'a pas d'id, on en crée un)
 *   description : phrase lisible pour l'historique (ex. "Dépense ajoutée : ciment")
 *   options.tracer : false pour ne pas écrire dans l'historique (messages de la messagerie)
 * Renvoie le document enregistré.
 */
export async function enregistrer(collection, doc, description = '', { tracer: avecTrace = true } = {}) {
  const u = utilisateurCourant();
  const maintenant = new Date().toISOString();
  // Nouveau document s'il n'a pas d'id, ou si l'id fourni n'existe pas encore en base
  const estNouveau = !doc.id || !(await db.lire(collection, doc.id));

  const aEnregistrer = {
    ...doc,
    id: doc.id || nouvelId(collection.slice(0, 3)),
    creeLe: doc.creeLe || maintenant,
    creePar: doc.creePar || u?.id || 'systeme',
    modifieLe: maintenant,
    modifiePar: u?.id || 'systeme',
  };

  await db.ecrire(collection, aEnregistrer);
  // Les messages de la messagerie ne sont pas tracés un par un (l'historique resterait lisible)
  if (avecTrace) await tracer(estNouveau ? 'creation' : 'modification', collection, aEnregistrer.id, description, aEnregistrer.chantierId);
  await ajouterAFileSync(collection, aEnregistrer.id, 'ecriture');
  return aEnregistrer;
}

/** Supprime un document (avec trace dans l'historique). */
export async function supprimer(collection, id, description = '', { tracer: avecTrace = true } = {}) {
  const ancien = await db.lire(collection, id);
  await db.supprimer(collection, id);
  if (avecTrace) await tracer('suppression', collection, id, description, ancien?.chantierId);
  await ajouterAFileSync(collection, id, 'suppression');
}

/**
 * Ajoute une ligne à l'historique des modifications.
 * L'historique ne doit jamais être modifié ni effacé (voir règles Firestore).
 */
async function tracer(action, collection, docId, description, chantierId) {
  const u = utilisateurCourant();
  await db.ecrire('journal', {
    id: nouvelId('jou'),
    date: new Date().toISOString(),
    utilisateurId: u?.id || 'systeme',
    utilisateurNom: u?.nom || 'Système',
    action,
    collection,
    docId,
    chantierId: chantierId || null,
    description,
  });
}

/**
 * Ajoute une opération à la file d'attente de synchronisation.
 * On prévient ensuite js/sync.js via un événement (sans import direct,
 * pour éviter que les deux fichiers dépendent l'un de l'autre).
 */
async function ajouterAFileSync(collection, docId, operation) {
  await db.ecrire('fileSync', {
    id: nouvelId('syn'),
    date: new Date().toISOString(),
    collection,
    docId,
    operation,
    envoye: false,
  });
  window.dispatchEvent(new CustomEvent('btp:donnees-modifiees'));
}
