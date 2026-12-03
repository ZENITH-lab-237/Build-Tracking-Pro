/**
 * etapes.js — Étapes de construction d'un chantier (version 0.15).
 *
 * Chaque étape (fondations, élévation, toiture...) a un POIDS (sa part du chantier, en %), des dates
 * prévues et un avancement (0 à 100 %). L'avancement du chantier est CALCULÉ : moyenne des
 * avancements pondérée par les poids. Il est recopié dans le chantier (tableau de bord, alertes,
 * assistant IA) à chaque modification d'une étape.
 *
 * Droits (mêmes règles sur le serveur, migration 0012) :
 *   - planifier (créer, renommer, pondérer, dater, supprimer) : DG, directeur technique, directeur des travaux, conducteur ;
 *   - faire avancer une étape : aussi le chef de chantier.
 */
import * as store from './store.js';
import { aujourdhui } from './utils.js';

/** Étapes types d'un bâtiment (poids en % du chantier), proposées à la création d'un chantier */
export const ETAPES_TYPES = [
  ['Installation de chantier', 5],
  ['Terrassement', 10],
  ['Fondations', 15],
  ['Gros œuvre (élévation, poteaux, dalles)', 30],
  ['Charpente et toiture', 10],
  ['Second œuvre (menuiserie, plomberie, électricité)', 20],
  ['Finitions et réception', 10],
];

export const STATUTS_ETAPE = {
  a_faire: { texte: 'À faire', classe: 'neutre', icone: 'calendrier' },
  en_cours: { texte: 'En cours', classe: 'info', icone: 'activite' },
  terminee: { texte: 'Terminée', classe: 'ok', icone: 'ok' },
};

export const statutEtape = (e) => (Number(e.avancement) >= 100 ? 'terminee' : Number(e.avancement) > 0 ? 'en_cours' : 'a_faire');

/** Étape en retard : date de fin prévue dépassée et pas terminée */
export const enRetard = (e) => Boolean(e.dateFinPrevue) && e.dateFinPrevue < aujourdhui() && Number(e.avancement) < 100;

/** Étapes d'un chantier, dans l'ordre */
export async function etapesDu(chantierId) {
  return (await store.lister('etapes', (e) => e.chantierId === chantierId)).sort((a, b) => (a.ordre || 0) - (b.ordre || 0));
}

/** Avancement pondéré (0 à 100), ou null s'il n'y a pas d'étape pondérée */
export function avancementPondere(etapes) {
  const total = etapes.reduce((s, e) => s + (Number(e.poids) || 0), 0);
  if (!total) return null;
  return Math.round(etapes.reduce((s, e) => s + (Number(e.poids) || 0) * Math.min(Math.max(Number(e.avancement) || 0, 0), 100), 0) / total);
}

/** Recopie l'avancement calculé dans le chantier (si les étapes le changent) */
export async function recalculerAvancement(chantier) {
  const av = avancementPondere(await etapesDu(chantier.id));
  if (av === null || av === Number(chantier.avancement)) return chantier;
  const statut = av >= 100 ? chantier.statut : (chantier.statut === 'preparation' && av > 0 ? 'en_cours' : chantier.statut);
  return store.enregistrer('chantiers', { ...chantier, avancement: av, statut },
    `Avancement de « ${chantier.nom} » calculé à partir des étapes : ${chantier.avancement || 0} % → ${av} %`);
}

/**
 * Crée les étapes types d'un chantier, avec des dates réparties entre le début et la fin prévue
 * (au prorata du poids de chaque étape). Modifiables ensuite.
 */
export async function creerEtapesTypes(chantier) {
  const debut = new Date(chantier.dateDebut || aujourdhui());
  const fin = new Date(chantier.dateFinPrevue || chantier.dateDebut || aujourdhui());
  const duree = Math.max(fin - debut, 0);
  const total = ETAPES_TYPES.reduce((s, [, p]) => s + p, 0);
  let cumul = 0;
  for (const [i, [nom, poids]] of ETAPES_TYPES.entries()) {
    const d1 = new Date(debut.getTime() + duree * (cumul / total));
    cumul += poids;
    const d2 = new Date(debut.getTime() + duree * (cumul / total));
    await store.enregistrer('etapes', {
      chantierId: chantier.id, nom, ordre: i + 1, poids, avancement: 0,
      dateDebutPrevue: d1.toISOString().slice(0, 10), dateFinPrevue: d2.toISOString().slice(0, 10),
    }, `Étape « ${nom} » ajoutée à ${chantier.nom}`, { tracer: false });
  }
}
