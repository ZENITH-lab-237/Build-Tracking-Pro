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

import { ETAPES_TYPES } from './etapes.js';
import * as db from './db.js';
import { aujourdhui, decalerJours } from './utils.js';
import { COMPTES_DEMO } from './comptes-demo.js';

/**
 * Version des données de démo. À augmenter quand leur structure change :
 * les téléphones qui ont d'anciennes données de démo les rechargent alors automatiquement.
 */
const VERSION_DEMO = 4; // v4 : ventes des produits (v0.18)

/** Profil de l'entreprise (modifiable par le compte de maintenance : nom, logo, couleur) */
export const ENTREPRISE_DEFAUT = {
  id: 'entreprise',
  raisonSociale: 'Entreprise BTP Démo',
  sigle: 'BTP Démo',
  slogan: 'Construire avec rigueur',
  adresse: 'B.P. 0000',
  ville: 'Douala, Cameroun',
  telephone: '+237 6XX XX XX XX',
  email: 'contact@exemple.cm',
  niu: '',
  rccm: '',
  couleur: '#e8590c',
  logo: '', // image en data URL (vide = logo par défaut)
};

const J = (n) => decalerJours(aujourdhui(), n); // J(-3) = il y a 3 jours

/** Chantiers. NB : la marge et le montant du marché sont dans "marges" (données sensibles). */
const chantiers = [
  { id: 'ch_1', nom: 'Immeuble R+3 — Douala', client: 'Client privé A (fictif)', ville: 'Douala', dateDebut: J(-120), dateFinPrevue: J(150), statut: 'en_cours', avancement: 35 },
  { id: 'ch_2', nom: 'École 6 salles — Yaoundé', client: 'Maître d\'ouvrage public B (fictif)', ville: 'Yaoundé', dateDebut: J(-60), dateFinPrevue: J(90), statut: 'en_cours', avancement: 20 },
  { id: 'ch_3', nom: 'Forage et château d\'eau — Mbalmayo', client: 'Client C (fictif)', ville: 'Mbalmayo', dateDebut: J(-20), dateFinPrevue: J(70), statut: 'en_cours', avancement: 10 },
  { id: 'ch_4', nom: 'Réhabilitation centre de santé — Edéa', client: 'Commune D (fictive)', ville: 'Edéa', dateDebut: J(-210), dateFinPrevue: J(-30), statut: 'termine', avancement: 100 },
];

const marges = [
  { id: 'ch_1', chantierId: 'ch_1', montantMarche: 185_000_000, margePrevuePct: 12 },
  { id: 'ch_2', chantierId: 'ch_2', montantMarche: 96_000_000, margePrevuePct: 10 },
  { id: 'ch_3', chantierId: 'ch_3', montantMarche: 42_000_000, margePrevuePct: 15 },
  { id: 'ch_4', chantierId: 'ch_4', montantMarche: 58_000_000, margePrevuePct: 11 },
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
  ...lots('ch_4', [2_500_000, 1_500_000, 18_000_000, 17_000_000, 9_500_000, 3_000_000]),
];

/** Catalogue de départ (aussi donné aux nouvelles entreprises clientes) */
export const articles = [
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
  // Chantier 1 : le reste du trimestre
  dep('ch_1', 'gros_oeuvre', J(-75), 'Agglos et mortier sous-sol', 4_800_000, 'Briqueterie fictive'),
  dep('ch_1', 'main_oeuvre', J(-60), 'Journaliers (cumul du mois)', 8_700_000),
  dep('ch_1', 'second_oeuvre', J(-21), 'Gaines et boîtiers électriques (incorporés)', 1_950_000, 'Électricité fictive'),
  dep('ch_1', 'gros_oeuvre', J(-14), 'Fer HA 12 (200 barres)', 1_380_000, 'Aciérie fictive'),
  dep('ch_1', 'materiel', J(-40), 'Location étais métalliques', 950_000, 'Loueur fictif'),
  // Chantier 2
  dep('ch_2', 'main_oeuvre', J(-35), 'Journaliers', 5_600_000),
  dep('ch_2', 'gros_oeuvre', J(-12), 'Parpaings (2 000 unités)', 800_000, 'Briqueterie fictive'),
  dep('ch_2', 'materiel', J(-9), 'Carburant camion benne', 420_000),
  // Chantier 3
  dep('ch_3', 'terrassement', J(-12), 'Débroussaillage et piste d\'accès', 1_150_000),
  dep('ch_3', 'main_oeuvre', J(-3), 'Équipe de forage (semaine)', 1_300_000),
  // Chantier 4 (terminé, dans son budget)
  dep('ch_4', 'installation', J(-205), 'Installation et protection des locaux occupés', 2_300_000),
  dep('ch_4', 'terrassement', J(-190), 'Démolitions et évacuation', 1_400_000),
  dep('ch_4', 'gros_oeuvre', J(-150), 'Reprise des fissures et dallage', 16_900_000),
  dep('ch_4', 'second_oeuvre', J(-90), 'Menuiseries, plomberie, électricité', 15_800_000),
  dep('ch_4', 'main_oeuvre', J(-60), 'Journaliers (cumul)', 9_100_000),
  dep('ch_4', 'materiel', J(-40), 'Peinture et matériel de finition', 2_700_000),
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
  mvt('ch_1', 'art_gravier', 'entree', 25, J(-15), 'Livraison'),
  mvt('ch_1', 'art_gravier', 'sortie', 9, J(-2), 'Béton dalle R+1'),
  mvt('ch_1', 'art_planche', 'entree', 120, J(-25), 'Livraison'),
  mvt('ch_1', 'art_planche', 'sortie', 85, J(-6), 'Coffrage dalle'),
  mvt('ch_2', 'art_sable', 'entree', 20, J(-18), 'Livraison'),
  mvt('ch_2', 'art_sable', 'sortie', 11, J(-3), 'Mortier'),
  mvt('ch_3', 'art_ciment', 'entree', 60, J(-8), 'Réception commande DA-0005'),
  mvt('ch_3', 'art_ciment', 'sortie', 22, J(-2), 'Dalle de propreté'),
];

const demandesAchat = [
  { id: 'da_demo_1', numero: 'DA-0001', chantierId: 'ch_1', articleId: 'art_ciment', ligneBudgetId: 'lb_ch_1_gros_oeuvre', quantite: 300, prixUnitaireEstime: 5_200, fournisseur: 'Cimenterie fictive', urgence: 'urgent', commentaire: 'Dalle R+2 prévue la semaine prochaine', statut: 'en_attente', creePar: 'u_chf1', creeLe: J(-1) + 'T09:00:00.000Z', modifieLe: J(-1) + 'T09:00:00.000Z', modifiePar: 'u_chf1' },
  { id: 'da_demo_2', numero: 'DA-0002', chantierId: 'ch_2', articleId: 'art_parpaing', ligneBudgetId: 'lb_ch_2_gros_oeuvre', quantite: 1500, prixUnitaireEstime: 400, fournisseur: 'Briqueterie fictive', urgence: 'normal', commentaire: '', statut: 'validee', validePar: 'u_dg', dateValidation: J(-1), creePar: 'u_chf2', creeLe: J(-3) + 'T09:00:00.000Z', modifieLe: J(-1) + 'T09:00:00.000Z', modifiePar: 'u_dg' },
  { id: 'da_demo_3', numero: 'DA-0003', chantierId: 'ch_3', articleId: 'art_ciment', ligneBudgetId: 'lb_ch_3_gros_oeuvre', quantite: 80, prixUnitaireEstime: 5_300, fournisseur: '', urgence: 'normal', commentaire: 'Socle du château d\'eau', statut: 'commandee', validePar: 'u_cdt2', dateValidation: J(-4), dateCommande: J(-3), creePar: 'u_chf3', creeLe: J(-5) + 'T09:00:00.000Z', modifieLe: J(-3) + 'T09:00:00.000Z', modifiePar: 'u_ach' },
  { id: 'da_demo_5', numero: 'DA-0005', chantierId: 'ch_3', articleId: 'art_ciment', ligneBudgetId: 'lb_ch_3_gros_oeuvre', quantite: 60, prixUnitaireEstime: 5_250, fournisseur: 'Cimenterie fictive', urgence: 'normal', commentaire: '', statut: 'livree', validePar: 'u_cdt2', dateValidation: J(-11), numeroBC: 'BC-0412', dateCommande: J(-10), quantiteRecue: 60, prixUnitaireReel: 5_200, numeroBL: 'BL-7781', dateReception: J(-8), creePar: 'u_chf3', creeLe: J(-12) + 'T08:00:00.000Z', modifieLe: J(-8) + 'T11:00:00.000Z', modifiePar: 'u_mag' },
  { id: 'da_demo_6', numero: 'DA-0006', chantierId: 'ch_1', articleId: 'art_planche', ligneBudgetId: 'lb_ch_1_gros_oeuvre', quantite: 120, prixUnitaireEstime: 2_500, fournisseur: 'Scierie fictive', urgence: 'normal', commentaire: 'Coffrage dalle R+1', statut: 'livree', validePar: 'u_cdt1', dateValidation: J(-28), numeroBC: 'BC-0398', dateCommande: J(-27), quantiteRecue: 118, prixUnitaireReel: 2_550, numeroBL: 'BL-7702', dateReception: J(-25), creePar: 'u_chf1', creeLe: J(-29) + 'T08:00:00.000Z', modifieLe: J(-25) + 'T10:00:00.000Z', modifiePar: 'u_mag' },
  { id: 'da_demo_7', numero: 'DA-0007', chantierId: 'ch_2', articleId: 'art_gravier', ligneBudgetId: 'lb_ch_2_gros_oeuvre', quantite: 40, prixUnitaireEstime: 23_000, fournisseur: 'Carrière fictive', urgence: 'normal', commentaire: 'Stock suffisant pour 2 semaines', statut: 'refusee', validePar: 'u_dt', motifRefus: 'Commande à regrouper avec celle du chantier de Douala pour un meilleur prix.', dateValidation: J(-4), creePar: 'u_chf2', creeLe: J(-6) + 'T09:00:00.000Z', modifieLe: J(-4) + 'T09:00:00.000Z', modifiePar: 'u_dt' },
  { id: 'da_demo_8', numero: 'DA-0008', chantierId: 'ch_1', articleId: 'art_ha10', ligneBudgetId: 'lb_ch_1_gros_oeuvre', quantite: 600, prixUnitaireEstime: 4_800, fournisseur: 'Aciérie fictive', urgence: 'urgent', commentaire: 'Ferraillage dalle R+2 : 2,9 M FCFA, au-dessus du seuil du conducteur', statut: 'en_attente', creePar: 'u_chf1', creeLe: J(0) + 'T08:40:00.000Z', modifieLe: J(0) + 'T08:40:00.000Z', modifiePar: 'u_chf1' },
  { id: 'da_demo_9', numero: 'DA-0009', chantierId: 'ch_1', articleId: 'art_gasoil', ligneBudgetId: 'lb_ch_1_materiel', quantite: 400, prixUnitaireEstime: 828, fournisseur: 'Station fictive', urgence: 'normal', commentaire: '', statut: 'commandee', validePar: 'u_cdt1', dateValidation: J(-2), numeroBC: 'BC-0431', dateCommande: J(-1), creePar: 'u_mat', creeLe: J(-3) + 'T07:00:00.000Z', modifieLe: J(-1) + 'T12:00:00.000Z', modifiePar: 'u_ach' },
  { id: 'da_demo_4', numero: 'DA-0004', chantierId: 'ch_2', articleId: 'art_ha10', ligneBudgetId: 'lb_ch_2_gros_oeuvre', quantite: 250, prixUnitaireEstime: 4_800, fournisseur: 'Aciérie fictive', urgence: 'normal', commentaire: 'Chaînages hauts', statut: 'en_attente', creePar: 'u_chf2', creeLe: J(0) + 'T07:30:00.000Z', modifieLe: J(0) + 'T07:30:00.000Z', modifiePar: 'u_chf2' },
];

/** Une semaine de rapports journaliers (générés), en plus des deux rapports détaillés ci-dessous */
const TRAVAUX = {
  ch_1: ['Coulage des poteaux R+2.', 'Coffrage et ferraillage des poutres.', 'Maçonnerie des cloisons R+1.', 'Décoffrage dalle R+1, curage.', 'Pose des gaines électriques R+1.', 'Réception des aciers, rangement.'],
  ch_2: ['Élévation des murs, salles 1 à 3.', 'Chaînages des salles 1 et 2.', 'Élévation des murs, salles 4 à 6.', 'Réservations des portes et fenêtres.', 'Enduits intérieurs salle 1.', 'Nettoyage et balisage.'],
  ch_3: ['Forage : 18 m atteints.', 'Forage : 26 m atteints.', 'Forage : 34 m atteints.', 'Pose du tubage provisoire.', 'Fouilles du socle du château d\'eau.', 'Dalle de propreté du socle.'],
};
const AUTEURS = { ch_1: 'u_chf1', ch_2: 'u_chf2', ch_3: 'u_chf3' };
const METEOS = ['soleil', 'nuageux', 'soleil', 'pluie', 'soleil', 'orage'];
const rapportsSemaine = Object.entries(TRAVAUX).flatMap(([chantierId, liste]) => liste.map((travaux, i) => {
  const jour = J(-(i + 2));
  const auteur = AUTEURS[chantierId];
  return {
    id: `rap_demo_${chantierId}_${i + 2}`, chantierId, date: jour, meteo: METEOS[i], effectif: { ch_1: 22, ch_2: 14, ch_3: 7 }[chantierId] + (i % 3),
    travaux, incidents: METEOS[i] === 'orage' ? 'Arrêt de 2 h à cause de l\'orage.' : '', securite: { epi: true, balisage: true, accident: false, observations: '' },
    photos: [], position: null, auteurId: auteur, creePar: auteur, creeLe: jour + 'T17:00:00.000Z', modifieLe: jour + 'T17:00:00.000Z', modifiePar: auteur,
  };
}));

const rapports = [
  ...rapportsSemaine,
  { id: 'rap_demo_1', chantierId: 'ch_1', date: J(-1), meteo: 'soleil', effectif: 24, travaux: 'Ferraillage des poteaux R+2.\nCoffrage de la dalle (50 %).', incidents: 'Coupure d\'électricité 2 h, groupe électrogène utilisé.', securite: { epi: true, balisage: true, accident: false, observations: '' }, photos: [], position: null, auteurId: 'u_chf1', creePar: 'u_chf1', creeLe: J(-1) + 'T17:00:00.000Z', modifieLe: J(-1) + 'T17:00:00.000Z', modifiePar: 'u_chf1' },
  { id: 'rap_demo_2', chantierId: 'ch_3', date: J(-1), meteo: 'pluie', effectif: 8, travaux: 'Forage : 42 m atteints.', incidents: 'Arrêt 3 h à cause de la pluie.', securite: { epi: false, balisage: true, accident: false, observations: '2 ouvriers sans casque, rappel fait.' }, photos: [], position: null, auteurId: 'u_chf3', creePar: 'u_chf3', creeLe: J(-1) + 'T16:30:00.000Z', modifieLe: J(-1) + 'T16:30:00.000Z', modifiePar: 'u_chf2' },
];

/** Signalements remontés par les équipes (problème, besoin, sécurité) */
const signalements = [
  { id: 'sig_demo_1', chantierId: 'ch_1', type: 'materiel', urgence: 'urgent', titre: 'Bétonnière en panne', description: 'La bétonnière n°2 ne démarre plus depuis ce matin.', statut: 'ouvert', photos: [], auteurId: 'u_eq1', creePar: 'u_eq1', creeLe: J(0) + 'T08:15:00.000Z', modifieLe: J(0) + 'T08:15:00.000Z', modifiePar: 'u_eq1' },
  { id: 'sig_demo_3', chantierId: 'ch_3', type: 'besoin', urgence: 'normal', titre: 'Besoin de 2 brouettes', description: 'Deux brouettes cassées, l\'équipe en partage une seule.', statut: 'ouvert', photos: [], auteurId: 'u_eq4', creePar: 'u_eq4', creeLe: J(-1) + 'T11:20:00.000Z', modifieLe: J(-1) + 'T11:20:00.000Z', modifiePar: 'u_eq4' },
  { id: 'sig_demo_4', chantierId: 'ch_1', type: 'securite', urgence: 'urgent', titre: 'Échafaudage instable côté rue', description: 'Un pied d\'échafaudage a glissé après la pluie.', statut: 'traite', reponse: 'Échafaudage recalé et contreventé, vérifié par le QHSE.', traitePar: 'u_qhse', dateTraitement: J(-3) + 'T14:00:00.000Z', photos: [], auteurId: 'u_eq2', creePar: 'u_eq2', creeLe: J(-3) + 'T09:30:00.000Z', modifieLe: J(-3) + 'T14:00:00.000Z', modifiePar: 'u_qhse' },
  { id: 'sig_demo_5', chantierId: 'ch_2', type: 'materiel', urgence: 'normal', titre: 'Niveau laser à recalibrer', description: 'Écart de 1 cm constaté sur 10 m.', statut: 'ouvert', photos: [], auteurId: 'u_eq3', creePar: 'u_eq3', creeLe: J(0) + 'T07:50:00.000Z', modifieLe: J(0) + 'T07:50:00.000Z', modifiePar: 'u_eq3' },
  { id: 'sig_demo_2', chantierId: 'ch_2', type: 'securite', urgence: 'normal', titre: 'Garde-corps manquant au R+1', description: 'Côté façade est, le garde-corps provisoire a été retiré.', statut: 'traite', reponse: 'Garde-corps reposé le jour même.', traitePar: 'u_chf2', dateTraitement: J(-1) + 'T15:00:00.000Z', photos: [], auteurId: 'u_eq3', creePar: 'u_eq3', creeLe: J(-2) + 'T10:00:00.000Z', modifieLe: J(-1) + 'T15:00:00.000Z', modifiePar: 'u_chf2' },
];

/**
 * Étapes de construction des chantiers de démonstration (v0.15) : étapes types, dates réparties sur
 * la durée du chantier, avancements remplis dans l'ordre pour retrouver l'avancement de chaque chantier.
 */
export function etapesDemo(listeChantiers = chantiers) {
  const etapes = [];
  for (const c of listeChantiers) {
    const debut = new Date(c.dateDebut).getTime();
    const duree = Math.max(new Date(c.dateFinPrevue).getTime() - debut, 0);
    let reste = Number(c.avancement) || 0;
    let cumul = 0;
    ETAPES_TYPES.forEach(([nom, poids], i) => {
      const d1 = new Date(debut + duree * (cumul / 100)).toISOString().slice(0, 10);
      cumul += poids;
      const d2 = new Date(debut + duree * (cumul / 100)).toISOString().slice(0, 10);
      const avancement = reste >= poids ? 100 : Math.round((reste / poids) * 20) * 5;
      reste = Math.max(reste - poids, 0);
      etapes.push({ id: `etp_${c.id}_${i + 1}`, chantierId: c.id, nom, ordre: i + 1, poids, avancement,
        dateDebutPrevue: d1, dateFinPrevue: d2, creePar: 'u_dtech', creeLe: c.dateDebut + 'T08:00:00.000Z', modifieLe: c.dateDebut + 'T08:00:00.000Z', modifiePar: 'u_dtech' });
    });
  }
  return etapes;
}

/* ------------------------------------------------------------------ */
/* Ventes des produits de l'entreprise (v0.18) — clients et montants FICTIFS                         */
/* ------------------------------------------------------------------ */
const T = (n) => J(n) + 'T09:00:00.000Z';
const produits = [
  { id: 'prd_pot9', nom: 'Poteau béton armé 9 m', description: 'Effort en tête 250 daN', unite: 'unité', seuilAlerte: 20, actif: true },
  { id: 'prd_pot10', nom: 'Poteau béton armé 10 m', description: 'Effort en tête 300 daN', unite: 'unité', seuilAlerte: 20, actif: true },
  { id: 'prd_pot12', nom: 'Poteau béton armé 12 m', description: 'Effort en tête 400 daN', unite: 'unité', seuilAlerte: 10, actif: true },
  { id: 'prd_buse', nom: 'Buse béton Ø 800', description: 'Longueur 1 m', unite: 'unité', seuilAlerte: 15, actif: true },
  { id: 'prd_pave', nom: 'Pavé autobloquant 8 cm', description: '', unite: 'm²', seuilAlerte: 100, actif: true },
];
const tarifs = [
  { id: 'reglages', tauxTVA: 19.25, delaiPaiementJours: 30, validiteDevisJours: 30, mentions: 'Paiement par virement ou Mobile Money. Coordonnées bancaires fictives.' },
  { id: 'tar_prd_pot9', produitId: 'prd_pot9', prixHT: 145_000 },
  { id: 'tar_prd_pot10', produitId: 'prd_pot10', prixHT: 175_000 },
  { id: 'tar_prd_pot12', produitId: 'prd_pot12', prixHT: 260_000 },
  { id: 'tar_prd_buse', produitId: 'prd_buse', prixHT: 48_000 },
  { id: 'tar_prd_pave', produitId: 'prd_pave', prixHT: 7_500 },
];
const clientsVente = [
  { id: 'cli_1', nom: 'Société Électrique Alpha (fictive)', telephone: '+237 6XX XX XX 01', adresse: 'Zone industrielle, Douala', niu: 'M0000000000A', rccm: 'RC/DLA/0000/A/000' },
  { id: 'cli_2', nom: 'Commune de Beta (fictive)', telephone: '+237 6XX XX XX 02', adresse: 'Hôtel de ville, Beta', niu: '', rccm: '' },
  { id: 'cli_3', nom: 'M. Gamma, particulier (fictif)', telephone: '+237 6XX XX XX 03', adresse: 'Bonamoussadi, Douala', niu: '', rccm: '' },
];
/** Vente avec ses totaux (même calcul que js/ventes.js et que le serveur) */
const vente = (v) => {
  const brut = v.lignes.reduce((t, l) => t + l.quantite * l.prixHT, 0);
  const totalHT = Math.round(brut * (1 - (v.remise || 0) / 100));
  const montantTVA = Math.round(totalHT * 19.25 / 100);
  return { remise: 0, tauxTVA: 19.25, auteurNom: 'Nadège Fouda', auteurPoste: 'Commerciale', creePar: 'u_com', modifiePar: 'u_com', ...v, totalHT, montantTVA, totalTTC: totalHT + montantTVA };
};
const an = new Date().getFullYear();
const ventes = [
  vente({ id: 'ven_demo_1', clientId: 'cli_1', clientNom: clientsVente[0].nom, objet: 'Extension réseau basse tension (fictif)', statut: 'facturee',
    lignes: [{ produitId: 'prd_pot10', designation: 'Poteau béton armé 10 m', unite: 'unité', quantite: 20, prixHT: 175_000 }, { produitId: 'prd_pot12', designation: 'Poteau béton armé 12 m', unite: 'unité', quantite: 5, prixHT: 260_000 }],
    remise: 5, numeroDevis: `DEV-${an}-0001`, dateDevis: J(-40), validiteJours: 30, numeroCommande: `CMD-${an}-0001`, dateCommande: J(-35),
    numeroFacture: `FAC-${an}-0001`, dateFacture: J(-20), dateEcheance: J(10), creeLe: T(-40), modifieLe: T(-20) }),
  vente({ id: 'ven_demo_2', clientId: 'cli_2', clientNom: clientsVente[1].nom, objet: 'Assainissement voirie (fictif)', statut: 'commande',
    lignes: [{ produitId: 'prd_buse', designation: 'Buse béton Ø 800', unite: 'unité', quantite: 30, prixHT: 48_000 }],
    numeroDevis: `DEV-${an}-0002`, dateDevis: J(-12), validiteJours: 30, numeroCommande: `CMD-${an}-0002`, dateCommande: J(-6), adresseLivraison: 'Quartier administratif, Beta', creeLe: T(-12), modifieLe: T(-6) }),
  vente({ id: 'ven_demo_3', clientId: 'cli_3', clientNom: clientsVente[2].nom, objet: 'Cour pavée', statut: 'devis',
    lignes: [{ produitId: 'prd_pave', designation: 'Pavé autobloquant 8 cm', unite: 'm²', quantite: 120, prixHT: 7_500 }],
    numeroDevis: `DEV-${an}-0003`, dateDevis: J(-2), validiteJours: 30, creeLe: T(-2), modifieLe: T(-2) }),
  vente({ id: 'ven_demo_4', clientId: 'cli_1', clientNom: clientsVente[0].nom, objet: 'Remplacement de poteaux (fictif)', statut: 'facturee',
    lignes: [{ produitId: 'prd_pot9', designation: 'Poteau béton armé 9 m', unite: 'unité', quantite: 8, prixHT: 145_000 }],
    numeroDevis: `DEV-${an}-0004`, dateDevis: J(-70), validiteJours: 30, numeroCommande: `CMD-${an}-0003`, dateCommande: J(-68),
    numeroFacture: `FAC-${an}-0002`, dateFacture: J(-60), dateEcheance: J(-30), creeLe: T(-70), modifieLe: T(-60) }),
];
const livraisons = [
  { id: 'liv_demo_1', numero: `BL-${an}-0001`, venteId: 'ven_demo_1', venteNumero: `CMD-${an}-0001`, clientNom: clientsVente[0].nom, adresse: 'Zone industrielle, Douala', statut: 'livree',
    lignes: [{ produitId: 'prd_pot10', designation: 'Poteau béton armé 10 m', unite: 'unité', quantite: 20 }, { produitId: 'prd_pot12', designation: 'Poteau béton armé 12 m', unite: 'unité', quantite: 5 }],
    datePrevue: J(-22), dateLivraison: J(-21), receptionnaire: 'Chef de poste (fictif)', livreParNom: 'Thierry Owona', livreParPoste: 'Magasinier', creePar: 'u_com', creeLe: T(-23), modifieLe: T(-21), modifiePar: 'u_mag' },
  { id: 'liv_demo_2', numero: `BL-${an}-0002`, venteId: 'ven_demo_2', venteNumero: `CMD-${an}-0002`, clientNom: clientsVente[1].nom, adresse: 'Quartier administratif, Beta', statut: 'a_livrer',
    lignes: [{ produitId: 'prd_buse', designation: 'Buse béton Ø 800', unite: 'unité', quantite: 15 }], datePrevue: J(0), creePar: 'u_com', creeLe: T(-1), modifieLe: T(-1), modifiePar: 'u_com' },
  { id: 'liv_demo_3', numero: `BL-${an}-0003`, venteId: 'ven_demo_4', venteNumero: `CMD-${an}-0003`, clientNom: clientsVente[0].nom, adresse: '', statut: 'livree',
    lignes: [{ produitId: 'prd_pot9', designation: 'Poteau béton armé 9 m', unite: 'unité', quantite: 8 }], datePrevue: J(-62), dateLivraison: J(-62), receptionnaire: 'Magasin client (fictif)', livreParNom: 'Thierry Owona', livreParPoste: 'Magasinier', creePar: 'u_com', creeLe: T(-63), modifieLe: T(-62), modifiePar: 'u_mag' },
];
const mvp = (id, produitId, type, quantite, jour, extra = {}) => ({ id, produitId, type, quantite, date: J(jour), creePar: 'u_prod', creeLe: T(jour), modifieLe: T(jour), modifiePar: 'u_prod', auteurNom: 'Didier Eyenga', ...extra });
const mouvementsProduits = [
  mvp('mvp_1', 'prd_pot9', 'production', 40, -90, { lot: 'L-01' }), mvp('mvp_2', 'prd_pot10', 'production', 60, -80, { lot: 'L-02' }),
  mvp('mvp_3', 'prd_pot12', 'production', 18, -75, { lot: 'L-03' }), mvp('mvp_4', 'prd_buse', 'production', 25, -30, { lot: 'L-04' }),
  mvp('mvp_5', 'prd_pave', 'production', 400, -15, { lot: 'L-05' }),
  mvp('mvp_6', 'prd_pot9', 'sortie', 8, -62, { livraisonId: 'liv_demo_3', commentaire: `BL-${an}-0003`, auteurNom: 'Thierry Owona', creePar: 'u_mag' }),
  mvp('mvp_7', 'prd_pot10', 'sortie', 20, -21, { livraisonId: 'liv_demo_1', commentaire: `BL-${an}-0001`, auteurNom: 'Thierry Owona', creePar: 'u_mag' }),
  mvp('mvp_8', 'prd_pot12', 'sortie', 5, -21, { livraisonId: 'liv_demo_1', commentaire: `BL-${an}-0001`, auteurNom: 'Thierry Owona', creePar: 'u_mag' }),
  mvp('mvp_9', 'prd_pot12', 'ajustement_moins', 2, -10, { commentaire: 'Deux poteaux fissurés au décoffrage' }),
];
const encaissements = [
  { id: 'enc_1', venteId: 'ven_demo_1', factureNumero: `FAC-${an}-0001`, clientNom: clientsVente[0].nom, montant: 2_000_000, mode: 'virement', reference: 'VIR-0001 (fictif)', date: J(-10),
    auteurNom: 'Mireille Ngo Bassa', auteurPoste: 'Comptable', creePar: 'u_cpt', creeLe: T(-10), modifieLe: T(-10), modifiePar: 'u_cpt' },
  { id: 'enc_2', venteId: 'ven_demo_4', factureNumero: `FAC-${an}-0002`, clientNom: clientsVente[0].nom, montant: 500_000, mode: 'mobile_money', reference: 'MM-0002 (fictif)', date: J(-45),
    auteurNom: 'Mireille Ngo Bassa', auteurPoste: 'Comptable', creePar: 'u_cpt', creeLe: T(-45), modifieLe: T(-45), modifiePar: 'u_cpt' },
];

/** Charge toutes les données de démo (efface d'abord l'existant) */
export async function chargerDonneesDemo() {
  for (const nom of db.COLLECTIONS) await db.vider(nom);
  const utilisateurs = COMPTES_DEMO.map((c) => ({ ...c, chantiers: [...c.chantiers], mdp: { ...c.mdp } }));
  const parametres = [{ ...ENTREPRISE_DEFAUT }];
  const tout = { parametres, utilisateurs, chantiers, marges, lignesBudget, articles, depenses, mouvementsStock, demandesAchat, rapports, signalements, etapes: etapesDemo(),
    produits, tarifs, clients: clientsVente, ventes, livraisons, mouvementsProduits, encaissements };
  for (const [collection, docs] of Object.entries(tout)) {
    for (const doc of docs) await db.ecrire(collection, doc);
  }
  localStorage.setItem('btp_version_demo', String(VERSION_DEMO));
}

/**
 * Au premier lancement, ou si les données de démo sont d'une ancienne version
 * (ex. comptes sans mot de passe de la version 1), on recharge la démo.
 */
export async function chargerSiPremierLancement(code) {
  // Seule l'entreprise de démonstration reçoit des données fictives.
  // Les entreprises clientes sont préparées à leur création (js/entreprises-clientes.js).
  if (code !== 'DEMO') return;
  const existants = await db.toutLire('utilisateurs');
  const versionLocale = Number(localStorage.getItem('btp_version_demo') || 0);
  // Documents illisibles retirés (erreur de chiffrement des versions 0.8 à 0.9.1) : la démonstration
  // est rechargée en entier, pour ne jamais travailler (ni copier sur le serveur) des données incomplètes
  const incompletes = localStorage.getItem('btp_donnees_illisibles_DEMO');
  if (!existants.length || versionLocale < VERSION_DEMO || incompletes) {
    await chargerDonneesDemo();
    localStorage.removeItem('btp_donnees_illisibles_DEMO');
  }
}
