/**
 * seed.js — Données de démonstration (100 % FICTIVES).
 *
 * Règle du projet : aucune vraie donnée de SCCP dans le prototype,
 * tant que la sécurité n'a pas été relue par une personne qualifiée.
 * Les noms, montants et chantiers ci-dessous sont inventés.
 *
 * Ces données sont chargées automatiquement au premier lancement,
 * et peuvent être rechargées depuis l'écran Paramètres.
 */

import * as db from './db.js';
import { aujourdhui, decalerJours } from './utils.js';

const J = (n) => decalerJours(aujourdhui(), n); // J(-3) = il y a 3 jours

/** Profils de démonstration (un par rôle, + un 2e chef de chantier) */
const utilisateurs = [
  { id: 'u_dir', nom: 'M. Ekotto (démo)', role: 'direction', chantiers: [] },
  { id: 'u_cpt', nom: 'Mme Ngo Bassa (démo)', role: 'comptable', chantiers: [] },
  { id: 'u_cdt', nom: 'Ing. Fotso (démo)', role: 'conducteur', chantiers: ['ch_1', 'ch_2'] },
  { id: 'u_chf1', nom: 'Paul, chef de chantier (démo)', role: 'chef_chantier', chantiers: ['ch_1'] },
  { id: 'u_chf2', nom: 'Aminatou, cheffe de chantier (démo)', role: 'chef_chantier', chantiers: ['ch_2', 'ch_3'] },
  { id: 'u_mag', nom: 'Thierry, magasinier (démo)', role: 'magasinier', chantiers: ['ch_1', 'ch_2', 'ch_3'] },
];

/** Chantiers. NB : la marge et le montant du marché sont dans "marges" (données sensibles). */
const chantiers = [
  { id: 'ch_1', nom: 'Immeuble R+3 — Douala', client: 'Client privé A (fictif)', ville: 'Douala', dateDebut: J(-120), dateFinPrevue: J(150), statut: 'en_cours', avancement: 35 },
  { id: 'ch_2', nom: 'École 6 salles — Yaoundé', client: 'Maître d\'ouvrage public B (fictif)', ville: 'Yaoundé', dateDebut: J(-60), dateFinPrevue: J(90), statut: 'en_cours', avancement: 20 },
  { id: 'ch_3', nom: 'Forage et château d\'eau — Mbalmayo', client: 'Client C (fictif)', ville: 'Mbalmayo', dateDebut: J(-20), dateFinPrevue: J(70), statut: 'en_cours', avancement: 10 },
];

const marges = [
  { id: 'ch_1', chantierId: 'ch_1', montantMarche: 185_000_000, margePrevuePct: 12 },
  { id: 'ch_2', chantierId: 'ch_2', montantMarche: 96_000_000, margePrevuePct: 10 },
  { id: 'ch_3', chantierId: 'ch_3', montantMarche: 42_000_000, margePrevuePct: 15 },
];

/** Lots de budget typiques (issus d'un DQE simplifié) */
function lots(chantierId, montants) {
  const libelles = [
    ['Installation de chantier', 'installation'],
    ['Terrassements', 'terrassement'],
    ['Gros œuvre (béton, maçonnerie)', 'gros_oeuvre'],
    ['Second œuvre (menuiserie, plomberie, électricité)', 'second_oeuvre'],
    ['Main-d\'œuvre', 'main_oeuvre'],
    ['Matériel et carburant', 'materiel'],
  ];
  return libelles.map(([libelle, code], i) => ({
    id: `lb_${chantierId}_${code}`, chantierId, lot: code, libelle, montantPrevu: montants[i], ordre: i,
  }));
}

const lignesBudget = [
  ...lots('ch_1', [6_000_000, 9_000_000, 72_000_000, 38_000_000, 28_000_000, 10_000_000]),
  ...lots('ch_2', [3_000_000, 4_000_000, 38_000_000, 18_000_000, 16_000_000, 7_000_000]),
  ...lots('ch_3', [2_000_000, 3_000_000, 14_000_000, 9_000_000, 6_000_000, 2_000_000]),
];

const articles = [
  { id: 'art_ciment', nom: 'Ciment CPJ 42,5 (sac 50 kg)', unite: 'sac', seuilAlerte: 50, prixRef: 5_200 },
  { id: 'art_ha10', nom: 'Fer HA 10 (barre 12 m)', unite: 'barre', seuilAlerte: 40, prixRef: 4_800 },
  { id: 'art_ha12', nom: 'Fer HA 12 (barre 12 m)', unite: 'barre', seuilAlerte: 30, prixRef: 6_900 },
  { id: 'art_sable', nom: 'Sable', unite: 'm³', seuilAlerte: 5, prixRef: 12_000 },
  { id: 'art_gravier', nom: 'Gravier 5/15', unite: 'm³', seuilAlerte: 5, prixRef: 22_000 },
  { id: 'art_parpaing', nom: 'Parpaing de 15', unite: 'unité', seuilAlerte: 300, prixRef: 400 },
  { id: 'art_planche', nom: 'Planche de coffrage', unite: 'unité', seuilAlerte: 40, prixRef: 2_500 },
  { id: 'art_gasoil', nom: 'Gasoil', unite: 'litre', seuilAlerte: 100, prixRef: 828 },
];

/** Petite fonction pour créer une dépense de démo */
let n = 0;
const dep = (chantierId, lot, date, libelle, montant, fournisseur = '') => ({
  id: `dep_demo_${++n}`, chantierId, ligneBudgetId: `lb_${chantierId}_${lot}`, date, libelle, montant, fournisseur,
  creePar: 'u_cpt', creeLe: date + 'T10:00:00.000Z', modifieLe: date + 'T10:00:00.000Z', modifiePar: 'u_cpt',
});

const depenses = [
  // Chantier 1 : gros œuvre bien entamé, installation dépassée (pour montrer l'alerte)
  dep('ch_1', 'installation', J(-118), 'Clôture, baraque de chantier, branchement eau', 6_450_000, 'Quincaillerie fictive 1'),
  dep('ch_1', 'terrassement', J(-110), 'Location pelle + évacuation des terres', 7_800_000, 'Loueur fictif'),
  dep('ch_1', 'gros_oeuvre', J(-90), 'Béton fondations', 18_500_000),
  dep('ch_1', 'gros_oeuvre', J(-45), 'Poteaux et dalle RDC', 16_200_000),
  dep('ch_1', 'main_oeuvre', J(-30), 'Journaliers (cumul du mois)', 9_300_000),
  dep('ch_1', 'materiel', J(-10), 'Gasoil groupe électrogène et bétonnière', 2_100_000),
  // Chantier 2 : dépenses supérieures à l'avancement (pour montrer le "dérapage")
  dep('ch_2', 'installation', J(-58), 'Installation de chantier', 2_700_000),
  dep('ch_2', 'terrassement', J(-50), 'Fouilles en rigole', 3_500_000),
  dep('ch_2', 'gros_oeuvre', J(-25), 'Fondations et soubassement', 15_400_000),
  dep('ch_2', 'main_oeuvre', J(-7), 'Journaliers', 5_900_000),
  // Chantier 3 : démarrage
  dep('ch_3', 'installation', J(-18), 'Installation et accès', 1_200_000),
  dep('ch_3', 'materiel', J(-5), 'Location foreuse (acompte)', 1_700_000),
];

let m = 0;
const mvt = (chantierId, articleId, type, quantite, date, motif) => ({
  id: `mvt_demo_${++m}`, chantierId, articleId, type, quantite, date, motif,
  creePar: 'u_mag', creeLe: date + 'T08:00:00.000Z', modifieLe: date + 'T08:00:00.000Z', modifiePar: 'u_mag',
});

const mouvementsStock = [
  mvt('ch_1', 'art_ciment', 'entree', 400, J(-40), 'Livraison initiale'),
  mvt('ch_1', 'art_ciment', 'sortie', 365, J(-3), 'Dalle R+1'),           // reste 35 -> stock bas
  mvt('ch_1', 'art_ha12', 'entree', 200, J(-40), 'Livraison initiale'),
  mvt('ch_1', 'art_ha12', 'sortie', 120, J(-20), 'Poteaux R+1'),
  mvt('ch_1', 'art_sable', 'entree', 30, J(-35), 'Livraison'),
  mvt('ch_1', 'art_sable', 'sortie', 12, J(-4), 'Maçonnerie'),
  mvt('ch_2', 'art_ciment', 'entree', 250, J(-30), 'Livraison'),
  mvt('ch_2', 'art_ciment', 'sortie', 110, J(-6), 'Soubassement'),
  mvt('ch_2', 'art_parpaing', 'entree', 2000, J(-28), 'Livraison'),
  mvt('ch_2', 'art_parpaing', 'sortie', 1820, J(-2), 'Élévation murs'),  // reste 180 -> stock bas
  mvt('ch_3', 'art_gasoil', 'entree', 600, J(-10), 'Livraison citerne'),
  mvt('ch_3', 'art_gasoil', 'sortie', 280, J(-1), 'Foreuse'),
];

const demandesAchat = [
  { id: 'da_demo_1', numero: 'DA-0001', chantierId: 'ch_1', articleId: 'art_ciment', ligneBudgetId: 'lb_ch_1_gros_oeuvre', quantite: 300, prixUnitaireEstime: 5_200, fournisseur: 'Cimenterie fictive', urgence: 'urgent', commentaire: 'Dalle R+2 prévue la semaine prochaine', statut: 'en_attente', creePar: 'u_chf1', creeLe: J(-1) + 'T09:00:00.000Z', modifieLe: J(-1) + 'T09:00:00.000Z', modifiePar: 'u_chf1' },
  { id: 'da_demo_2', numero: 'DA-0002', chantierId: 'ch_2', articleId: 'art_parpaing', ligneBudgetId: 'lb_ch_2_gros_oeuvre', quantite: 1500, prixUnitaireEstime: 400, fournisseur: 'Briqueterie fictive', urgence: 'normal', commentaire: '', statut: 'validee', validePar: 'u_dir', dateValidation: J(-1), creePar: 'u_chf2', creeLe: J(-3) + 'T09:00:00.000Z', modifieLe: J(-1) + 'T09:00:00.000Z', modifiePar: 'u_dir' },
  { id: 'da_demo_3', numero: 'DA-0003', chantierId: 'ch_3', articleId: 'art_ciment', ligneBudgetId: 'lb_ch_3_gros_oeuvre', quantite: 80, prixUnitaireEstime: 5_300, fournisseur: '', urgence: 'normal', commentaire: 'Socle du château d\'eau', statut: 'commandee', validePar: 'u_cdt', dateValidation: J(-4), dateCommande: J(-3), creePar: 'u_chf2', creeLe: J(-5) + 'T09:00:00.000Z', modifieLe: J(-3) + 'T09:00:00.000Z', modifiePar: 'u_mag' },
];

const rapports = [
  { id: 'rap_demo_1', chantierId: 'ch_1', date: J(-1), meteo: 'soleil', effectif: 24, travaux: 'Ferraillage des poteaux R+2.\nCoffrage de la dalle (50 %).', incidents: 'Coupure d\'électricité 2 h, groupe électrogène utilisé.', photos: [], position: null, auteurId: 'u_chf1', creePar: 'u_chf1', creeLe: J(-1) + 'T17:00:00.000Z', modifieLe: J(-1) + 'T17:00:00.000Z', modifiePar: 'u_chf1' },
  { id: 'rap_demo_2', chantierId: 'ch_3', date: J(-1), meteo: 'pluie', effectif: 8, travaux: 'Forage : 42 m atteints.', incidents: 'Arrêt 3 h à cause de la pluie.', photos: [], position: null, auteurId: 'u_chf2', creePar: 'u_chf2', creeLe: J(-1) + 'T16:30:00.000Z', modifieLe: J(-1) + 'T16:30:00.000Z', modifiePar: 'u_chf2' },
];

/** Charge toutes les données de démo (efface d'abord l'existant) */
export async function chargerDonneesDemo() {
  for (const nom of db.COLLECTIONS) await db.vider(nom);
  const tout = { utilisateurs, chantiers, marges, lignesBudget, articles, depenses, mouvementsStock, demandesAchat, rapports };
  for (const [collection, docs] of Object.entries(tout)) {
    for (const doc of docs) await db.ecrire(collection, doc);
  }
  localStorage.setItem('btp_demo_chargee', '1');
}

/** Au premier lancement uniquement */
export async function chargerSiPremierLancement() {
  const existants = await db.toutLire('utilisateurs');
  if (!existants.length) await chargerDonneesDemo();
}
