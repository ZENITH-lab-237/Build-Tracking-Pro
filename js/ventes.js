/**
 * ventes.js — Règles métier du module Ventes (version 0.18).
 *
 * L'entreprise vend ses produits (poteaux en béton, buses, pavés, parpaings...) :
 *   devis → commande → bon de livraison (le magasin livre, SANS voir les prix) → facture → encaissements.
 *
 * Données (mêmes règles d'accès sur le serveur : migration 0014) :
 *   produits            catalogue des produits finis, SANS prix (le magasin et la production le lisent)
 *   tarifs              prix de vente HT par produit (id 'tar_<produit>') + réglages (id 'reglages')
 *   clients             fichier clients
 *   ventes              devis / commandes / factures
 *   livraisons          bons de livraison, SANS prix
 *   mouvementsProduits  production, sorties sur livraison, ajustements d'inventaire
 *   encaissements       paiements reçus
 *
 * Calculs : le stock d'un produit et le reste à payer d'une facture sont CALCULÉS, jamais tapés.
 * Numéros (DEV-2026-0001, CMD-, BL-, FAC-) : donnés par le serveur, chronologiques et sans trou.
 */
import * as store from './store.js';
import * as serveur from './serveur.js';
import * as auth from './auth.js';
import { aujourdhui, nouvelId, messageServeur } from './utils.js';

/** Taux de TVA au Cameroun (19,25 % = 17,5 % + 10 % de centimes additionnels communaux). Modifiable par le DG. */
export const TVA_DEFAUT = 19.25;

export const STATUTS_VENTE = {
  devis: { texte: 'Devis', classe: 'info' },
  commande: { texte: 'Commande', classe: 'attention' },
  facturee: { texte: 'Facturée', classe: 'ok' },
  annulee: { texte: 'Annulée', classe: 'neutre' },
};
export const STATUTS_LIVRAISON = {
  a_livrer: { texte: 'À livrer', classe: 'attention' },
  livree: { texte: 'Livrée', classe: 'ok' },
  annulee: { texte: 'Annulée', classe: 'neutre' },
};
export const MODES_PAIEMENT = {
  especes: 'Espèces',
  virement: 'Virement bancaire',
  mobile_money: 'Mobile Money (MTN / Orange)',
  cheque: 'Chèque',
};
export const TYPES_MOUVEMENT = {
  production: 'Production',
  sortie: 'Livraison',
  ajustement_plus: 'Ajustement (+)',
  ajustement_moins: 'Ajustement (−)',
};

/** Réglages des ventes (taux de TVA, mentions de facture, délai de paiement) */
export async function reglages() {
  const r = await store.obtenir('tarifs', 'reglages');
  return { tauxTVA: TVA_DEFAUT, delaiPaiementJours: 30, validiteDevisJours: 30, mentions: '', ...(r || {}) };
}

/** Prix HT d'un produit (null si pas de tarif) */
export const idTarif = (produitId) => `tar_${produitId}`;

/**
 * Totaux d'une vente : HT après remise (%), TVA, TTC — arrondis au franc.
 * Même calcul que le serveur (private.refus_vente) : sinon la vente est refusée.
 */
export function totaux(lignes, remise = 0, tauxTVA = TVA_DEFAUT) {
  const brut = (lignes || []).reduce((t, l) => t + (Number(l.quantite) || 0) * (Number(l.prixHT) || 0), 0);
  const totalHT = Math.round(brut * (1 - (Number(remise) || 0) / 100));
  const montantTVA = Math.round(totalHT * (Number(tauxTVA) || 0) / 100);
  return { brut, totalHT, montantTVA, totalTTC: totalHT + montantTVA };
}

/** Stock de chaque produit : production + ajustements(+) − livraisons − ajustements(−) */
export async function stockProduits() {
  const produits = await store.lister('produits');
  const mouvements = await store.lister('mouvementsProduits');
  return produits.map((p) => {
    const m = mouvements.filter((x) => x.produitId === p.id);
    const somme = (types) => m.filter((x) => types.includes(x.type)).reduce((t, x) => t + (Number(x.quantite) || 0), 0);
    const entrees = somme(['production', 'ajustement_plus']);
    const sorties = somme(['sortie', 'ajustement_moins']);
    const quantite = entrees - sorties;
    return { produit: p, entrees, sorties, quantite, bas: p.seuilAlerte != null && quantite <= Number(p.seuilAlerte) };
  });
}

/** Encaissé et reste à payer d'une facture */
export function situationPaiement(vente, encaissements) {
  const recus = encaissements.filter((e) => e.venteId === vente.id && !e.annule);
  const encaisse = recus.reduce((t, e) => t + (Number(e.montant) || 0), 0);
  const reste = Math.max((Number(vente.totalTTC) || 0) - encaisse, 0);
  const etat = vente.statut !== 'facturee' ? null : reste <= 0 ? 'soldee' : encaisse > 0 ? 'partielle' : 'impayee';
  return { encaisse, reste, etat, recus };
}

/** Quantités déjà livrées (ou en cours de livraison) d'une vente, par produit */
export function quantitesLivrees(vente, livraisons, { seulementLivrees = false } = {}) {
  const res = {};
  for (const l of livraisons.filter((x) => x.venteId === vente.id && x.statut !== 'annulee' && (!seulementLivrees || x.statut === 'livree'))) {
    for (const ligne of l.lignes || []) res[ligne.produitId] = (res[ligne.produitId] || 0) + Number(ligne.quantite || 0);
  }
  return res;
}

/** Reste à livrer d'une vente : [{ produitId, designation, unite, quantite }] */
export function resteALivrer(vente, livraisons) {
  const deja = quantitesLivrees(vente, livraisons);
  const parProduit = {};
  for (const l of vente.lignes || []) {
    parProduit[l.produitId] ||= { produitId: l.produitId, designation: l.designation, unite: l.unite, quantite: 0 };
    parProduit[l.produitId].quantite += Number(l.quantite) || 0;
  }
  return Object.values(parProduit).map((l) => ({ ...l, quantite: l.quantite - (deja[l.produitId] || 0) })).filter((l) => l.quantite > 0);
}

/**
 * Numéro d'une pièce (devis, commande, livraison, facture).
 * Sur le serveur : attribué par la fonction numeroter_vente (chronologique, sans trou) — réseau nécessaire.
 * Sans serveur (démonstration hors ligne) : numéro local suivant.
 */
export async function numeroter(type, pieceId) {
  const prefixe = { devis: 'DEV', commande: 'CMD', livraison: 'BL', facture: 'FAC' }[type];
  if (serveur.sessionOuverte()) {
    if (!serveur.estConnecte()) throw new Error('Connexion au serveur nécessaire pour numéroter la pièce (numéros sans trou).');
    const { data, error } = await serveur.sb().rpc('numeroter_vente', { p_type: type, p_piece: pieceId });
    if (error) throw new Error(messageServeur(error, 'Numérotation impossible pour le moment.'));
    return data;
  }
  const annee = new Date().getFullYear();
  const champ = { devis: 'numeroDevis', commande: 'numeroCommande', facture: 'numeroFacture', livraison: 'numero' }[type];
  const collection = type === 'livraison' ? 'livraisons' : 'ventes';
  const existants = (await store.lister(collection)).map((d) => d[champ]).filter((n) => n && n.startsWith(`${prefixe}-${annee}-`));
  const rang = existants.reduce((m, n) => Math.max(m, Number(n.split('-')[2]) || 0), 0) + 1;
  return `${prefixe}-${annee}-${String(rang).padStart(4, '0')}`;
}

/** Signature lisible de l'auteur (nom — poste) */
const signature = () => { const s = auth.signature(); return { nom: s.auteurNom, poste: s.auteurPoste }; };

/** Crée ou met à jour un devis / une commande (les totaux sont recalculés ici) */
export async function enregistrerVente(vente, { statut } = {}) {
  const r = await reglages();
  const v = { ...vente, id: vente.id || nouvelId('ven') };
  v.statut = statut || v.statut || 'devis';
  v.tauxTVA = v.tauxTVA ?? r.tauxTVA;
  v.remise = Number(v.remise) || 0;
  v.lignes = (v.lignes || []).map((l) => ({ produitId: l.produitId, designation: l.designation, unite: l.unite,
    quantite: Number(l.quantite), prixHT: Number(l.prixHT) }));
  Object.assign(v, (({ totalHT, montantTVA, totalTTC }) => ({ totalHT, montantTVA, totalTTC }))(totaux(v.lignes, v.remise, v.tauxTVA)));
  if (v.statut === 'devis' && !v.numeroDevis) {
    v.numeroDevis = await numeroter('devis', v.id);
    v.dateDevis = aujourdhui();
    v.validiteJours = v.validiteJours || r.validiteDevisJours;
  }
  if (v.statut === 'commande' && !v.numeroCommande) {
    v.numeroCommande = await numeroter('commande', v.id);
    v.dateCommande = aujourdhui();
  }
  if (!v.auteurNom) Object.assign(v, { auteurNom: signature().nom, auteurPoste: signature().poste });
  return store.enregistrer('ventes', v, `${STATUTS_VENTE[v.statut].texte} ${v.numeroFacture || v.numeroCommande || v.numeroDevis} : ${v.clientNom}`);
}

/** Émet la facture d'une commande : numéro définitif, échéance ; ensuite plus aucune modification */
export async function facturer(vente) {
  if (vente.statut !== 'commande') throw new Error('Seule une commande confirmée se facture.');
  const r = await reglages();
  const numeroFacture = await numeroter('facture', vente.id);
  const date = aujourdhui();
  const echeance = new Date(Date.now() + (Number(r.delaiPaiementJours) || 0) * 86400000).toISOString().slice(0, 10);
  return store.enregistrer('ventes', { ...vente, statut: 'facturee', numeroFacture, dateFacture: date, dateEcheance: echeance,
    mentions: r.mentions || '' }, `Facture ${numeroFacture} : ${vente.clientNom} (${vente.totalTTC} FCFA TTC)`);
}

/** Prépare un bon de livraison (sans prix) pour une commande */
export async function preparerLivraison(vente, lignes, { adresse = '', commentaire = '' } = {}) {
  const id = nouvelId('liv');
  const numero = await numeroter('livraison', id);
  return store.enregistrer('livraisons', {
    id, numero, venteId: vente.id, venteNumero: vente.numeroCommande || vente.numeroDevis, clientNom: vente.clientNom,
    adresse: adresse || vente.adresseLivraison || '', commentaire, statut: 'a_livrer', datePrevue: aujourdhui(),
    lignes: lignes.filter((l) => Number(l.quantite) > 0).map((l) => ({ produitId: l.produitId, designation: l.designation, unite: l.unite, quantite: Number(l.quantite) })),
  }, `Bon de livraison ${numero} préparé : ${vente.clientNom}`);
}

/** Le magasin confirme la livraison : bon « livré » puis sortie du stock de chaque produit */
export async function confirmerLivraison(livraison, { receptionnaire = '' } = {}) {
  const sig = signature();
  const l = await store.enregistrer('livraisons', { ...livraison, statut: 'livree', dateLivraison: aujourdhui(), receptionnaire,
    livreParNom: sig.nom, livreParPoste: sig.poste }, `Livraison ${livraison.numero} effectuée : ${livraison.clientNom}`);
  for (const ligne of livraison.lignes) {
    await store.enregistrer('mouvementsProduits', { produitId: ligne.produitId, type: 'sortie', quantite: Number(ligne.quantite),
      livraisonId: livraison.id, date: aujourdhui(), commentaire: `${livraison.numero} — ${livraison.clientNom}`, auteurNom: sig.nom },
    `Sortie ${ligne.quantite} ${ligne.unite || ''} ${ligne.designation} (${livraison.numero})`);
  }
  return l;
}

/** Saisie de production ou d'ajustement d'inventaire */
export async function mouvement(produit, type, quantite, commentaire = '', lot = '') {
  return store.enregistrer('mouvementsProduits', { produitId: produit.id, type, quantite: Number(quantite), date: aujourdhui(),
    commentaire, lot, auteurNom: signature().nom }, `${TYPES_MOUVEMENT[type]} : ${quantite} ${produit.unite} ${produit.nom}`);
}

/** Paiement reçu sur une facture */
export async function encaisser(vente, { montant, mode, reference = '', date = aujourdhui(), commentaire = '' }) {
  const sig = signature();
  return store.enregistrer('encaissements', { venteId: vente.id, factureNumero: vente.numeroFacture, clientNom: vente.clientNom,
    montant: Number(montant), mode, reference, date, commentaire, auteurNom: sig.nom, auteurPoste: sig.poste },
  `Encaissement ${montant} FCFA (${MODES_PAIEMENT[mode]}) sur ${vente.numeroFacture}`);
}

/** Chiffres clés pour le DG : chiffre d'affaires facturé du mois, encaissé, reste à encaisser */
export async function chiffresCles(mois = aujourdhui().slice(0, 7)) {
  const ventes = await store.lister('ventes');
  const encaissements = await store.lister('encaissements');
  const factures = ventes.filter((v) => v.statut === 'facturee');
  const duMois = factures.filter((v) => (v.dateFacture || '').startsWith(mois));
  const caMois = duMois.reduce((t, v) => t + (Number(v.totalHT) || 0), 0);
  const encaisseMois = encaissements.filter((e) => !e.annule && (e.date || '').startsWith(mois)).reduce((t, e) => t + (Number(e.montant) || 0), 0);
  const resteTotal = factures.reduce((t, v) => t + situationPaiement(v, encaissements).reste, 0);
  const enRetard = factures.filter((v) => v.dateEcheance && v.dateEcheance < aujourdhui() && situationPaiement(v, encaissements).reste > 0);
  const commandesOuvertes = ventes.filter((v) => v.statut === 'commande').length;
  return { caMois, encaisseMois, resteTotal, enRetard, commandesOuvertes, nbFacturesMois: duMois.length };
}

/**
 * Montant en toutes lettres (usage des factures au Cameroun : « Arrêtée la présente facture à la somme de... »).
 * enLettres(1250000) -> « un million deux cent cinquante mille »
 */
export function enLettres(n) {
  n = Math.round(Math.abs(Number(n) || 0));
  if (n === 0) return 'zéro';
  const u = ['', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize'];
  const d = ['', 'dix', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante'];
  const moinsDeCent = (x) => {
    if (x <= 16) return u[x];
    if (x < 20) return `dix-${u[x - 10]}`;
    if (x < 70) { const dz = Math.floor(x / 10); const r = x % 10; return d[dz] + (r === 0 ? '' : r === 1 ? ' et un' : `-${u[r]}`); }
    if (x < 80) return x === 71 ? 'soixante et onze' : `soixante-${moinsDeCent(x - 60)}`;
    if (x === 80) return 'quatre-vingts';
    return `quatre-vingt-${moinsDeCent(x - 80)}`;
  };
  const moinsDeMille = (x, final = true) => {
    const c = Math.floor(x / 100); const r = x % 100;
    const cents = c === 0 ? '' : c === 1 ? 'cent' : `${u[c]} cent${r === 0 && final ? 's' : ''}`;
    const reste = r === 80 && !final ? 'quatre-vingt' : moinsDeCent(r);
    return [cents, reste].filter(Boolean).join(' ');
  };
  const parties = [];
  const milliards = Math.floor(n / 1e9); const millions = Math.floor((n % 1e9) / 1e6);
  const milliers = Math.floor((n % 1e6) / 1000); const unites = n % 1000;
  if (milliards) parties.push(`${moinsDeMille(milliards)} milliard${milliards > 1 ? 's' : ''}`);
  if (millions) parties.push(`${moinsDeMille(millions)} million${millions > 1 ? 's' : ''}`);
  if (milliers) parties.push(milliers === 1 ? 'mille' : `${moinsDeMille(milliers, false)} mille`);
  if (unites) parties.push(moinsDeMille(unites));
  return parties.join(' ');
}
