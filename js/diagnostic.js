/**
 * diagnostic.js — Journal technique des erreurs (pour l'équipe de maintenance).
 *
 * Toute erreur JavaScript non prévue est enregistrée (50 dernières au maximum)
 * dans le stockage local du téléphone. L'écran "Maintenance" les affiche :
 * cela aide les développeurs à comprendre un problème signalé sur le terrain.
 * Aucune donnée métier (montants, noms...) n'est enregistrée ici.
 */

const CLE = 'btp_erreurs';
const MAX = 50;

/** Ajoute une erreur au journal technique */
export function noterErreur(message, source = '') {
  try {
    const liste = lireErreurs();
    liste.unshift({ date: new Date().toISOString(), message: String(message).slice(0, 500), source: String(source).slice(0, 200) });
    localStorage.setItem(CLE, JSON.stringify(liste.slice(0, MAX)));
  } catch {
    /* stockage plein ou indisponible : on ignore */
  }
}

export function lireErreurs() {
  try { return JSON.parse(localStorage.getItem(CLE) || '[]'); } catch { return []; }
}

export function effacerErreurs() {
  localStorage.removeItem(CLE);
}

/** À appeler une fois au démarrage : capture les erreurs non gérées */
export function demarrerDiagnostic() {
  window.addEventListener('error', (e) => noterErreur(e.message, `${e.filename || ''}:${e.lineno || ''}`));
  window.addEventListener('unhandledrejection', (e) => noterErreur(e.reason?.message || e.reason, 'promesse'));
}
