/**
 * sync.js — Mode hors ligne et synchronisation.
 *
 * Principe (le plus important pour le terrain au Cameroun) :
 *   - TOUTE saisie est d'abord enregistrée sur le téléphone (IndexedDB).
 *     L'utilisateur n'attend jamais le réseau.
 *   - Chaque saisie ajoute une ligne dans la file "fileSync".
 *   - Dès que le réseau revient, on envoie la file au serveur, dans l'ordre.
 *
 * ⚠️ PROTOTYPE : il n'y a pas encore de serveur. L'envoi est SIMULÉ
 * (on attend un court instant puis on marque la ligne comme envoyée).
 * Avec Firebase :
 *   - Firestore gère lui-même la file pour les données (persistance hors ligne) ;
 *   - cette file restera utile pour les PHOTOS (Cloud Storage), qui ne sont
 *     pas mises en file automatiquement.
 */

import * as db from './db.js';
import { icone } from './icones.js';

const CLE_SIMULATION = 'btp_simuler_hors_ligne';
let envoiEnCours = false;

/**
 * Vrai si l'application peut joindre le serveur.
 * navigator.onLine dit si le téléphone a un réseau ; on ajoute une option
 * "simuler hors ligne" (Paramètres) pour les démonstrations et les tests.
 */
export function estEnLigne() {
  return navigator.onLine && localStorage.getItem(CLE_SIMULATION) !== '1';
}

/** Active / désactive la simulation du mode hors ligne */
export function simulerHorsLigne(actif) {
  localStorage.setItem(CLE_SIMULATION, actif ? '1' : '0');
  majBadge();
  if (!actif) synchroniser();
}

export function simulationActive() {
  return localStorage.getItem(CLE_SIMULATION) === '1';
}

/** Nombre d'opérations pas encore envoyées au serveur */
export async function nombreEnAttente() {
  if (!db.baseChoisie()) return 0; // aucune entreprise ouverte (écran du code entreprise)
  const file = await db.toutLire('fileSync');
  return file.filter((op) => !op.envoye).length;
}

/**
 * Envoie la file d'attente au serveur (simulé).
 * On envoie dans l'ordre chronologique, une opération à la fois.
 */
export async function synchroniser() {
  if (envoiEnCours || !estEnLigne() || !db.baseChoisie()) return;
  envoiEnCours = true;
  majBadge('envoi');

  try {
    const file = (await db.toutLire('fileSync'))
      .filter((op) => !op.envoye)
      .sort((a, b) => a.date.localeCompare(b.date));

    for (const op of file) {
      if (!estEnLigne()) break; // le réseau a coupé pendant l'envoi : on reprendra plus tard
      // --- SIMULATION de l'envoi. Avec Firebase, l'appel réel se fera ici. ---
      await new Promise((r) => setTimeout(r, 80));
      await db.ecrire('fileSync', { ...op, envoye: true, envoyeLe: new Date().toISOString() });
    }
    if (estEnLigne()) localStorage.setItem('btp_derniere_synchro', new Date().toISOString());
  } catch (err) {
    console.error('Erreur de synchronisation', err);
  } finally {
    envoiEnCours = false;
    majBadge();
  }
}

/**
 * Met à jour le badge en haut de l'écran.
 * Le texte dit toujours clairement la situation (pas seulement une couleur).
 */
export async function majBadge(etat) {
  const badge = document.getElementById('badge-sync');
  if (!badge) return;
  const attente = await nombreEnAttente();

  let classe, nomIcone, texte;
  if (etat === 'envoi') {
    [classe, nomIcone, texte] = ['envoi', 'synchro', 'Envoi…'];
  } else if (!estEnLigne()) {
    [classe, nomIcone, texte] = ['hors-ligne', 'horsLigne', attente ? `Hors ligne · ${attente}` : 'Hors ligne'];
  } else if (attente) {
    [classe, nomIcone, texte] = ['attente', 'synchro', `${attente} en attente`];
  } else {
    [classe, nomIcone, texte] = ['ok', 'nuage', 'Synchronisé'];
  }
  badge.className = `badge-sync ${classe}`;
  badge.innerHTML = `${icone(nomIcone, 16)}<span>${texte}</span>`;
  badge.title = attente ? `${attente} saisie(s) pas encore envoyée(s) au serveur` : 'Toutes les saisies sont envoyées';
}

/** Date de la dernière synchronisation réussie (pour l'écran de maintenance) */
export function derniereSynchro() {
  return localStorage.getItem('btp_derniere_synchro');
}

/** Supprime de la file les opérations déjà envoyées (maintenance) */
export async function purgerFileEnvoyee() {
  const file = await db.toutLire('fileSync');
  const envoyees = file.filter((op) => op.envoye);
  for (const op of envoyees) await db.supprimer('fileSync', op.id);
  return envoyees.length;
}

/** À appeler une fois au démarrage de l'application */
export function demarrerSynchronisation() {
  // Le téléphone retrouve ou perd le réseau
  window.addEventListener('online', () => synchroniser());
  window.addEventListener('offline', () => majBadge());

  // Une donnée vient d'être enregistrée (événement envoyé par js/store.js)
  window.addEventListener('btp:donnees-modifiees', () => {
    majBadge();
    // Petite attente pour regrouper plusieurs saisies rapprochées
    setTimeout(synchroniser, 500);
  });

  // Un toucher sur le badge relance la synchronisation manuellement
  document.getElementById('badge-sync')?.addEventListener('click', () => synchroniser());

  // Nouvelle tentative régulière (au cas où l'événement "online" serait manqué)
  setInterval(synchroniser, 30 * 1000);

  majBadge();
  synchroniser();
}
