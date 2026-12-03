/**
 * metier.js — Calculs et règles "métier" du BTP.
 *
 * Ici on transforme les données brutes (dépenses, mouvements de stock...)
 * en informations utiles : budget consommé, stock actuel, alertes.
 * Ces fonctions ne dessinent rien à l'écran : les vues les appellent.
 */

import * as store from './store.js';
import { pourcent, aujourdhui, decalerJours, nombre, dateFr } from './utils.js';

/** Seuils d'alerte (hypothèses à valider avec SCCP) */
export const SEUIL_ALERTE_BUDGET = 80;        // % consommé à partir duquel on prévient
export const ECART_DERAPAGE = 10;              // points d'écart entre coût consommé et avancement physique
export const JOURS_SANS_RAPPORT = 2;           // alerte si aucun rapport journalier depuis X jours

/**
 * Résumé du budget d'un chantier.
 * Pour chaque ligne de budget : prévu, réel (somme des dépenses), reste, % consommé.
 */
export async function resumeBudget(chantierId) {
  const [lignes, depenses] = await Promise.all([
    store.lister('lignesBudget', (l) => l.chantierId === chantierId),
    store.lister('depenses', (d) => d.chantierId === chantierId),
  ]);

  const lignesCalculees = lignes
    .map((ligne) => {
      const reel = depenses
        .filter((d) => d.ligneBudgetId === ligne.id)
        .reduce((total, d) => total + Number(d.montant || 0), 0);
      return { ...ligne, reel, reste: ligne.montantPrevu - reel, pct: pourcent(reel, ligne.montantPrevu) };
    })
    .sort((a, b) => (a.ordre ?? 0) - (b.ordre ?? 0));

  const prevu = lignesCalculees.reduce((t, l) => t + Number(l.montantPrevu || 0), 0);
  const reel = depenses.reduce((t, d) => t + Number(d.montant || 0), 0);

  return { lignes: lignesCalculees, depenses, prevu, reel, reste: prevu - reel, pct: pourcent(reel, prevu) };
}

/**
 * Stock actuel d'un chantier, article par article.
 * Le stock n'est jamais saisi directement : il est CALCULÉ à partir
 * des entrées et sorties. Ainsi chaque sac de ciment est traçable.
 */
export async function stockChantier(chantierId) {
  const [articles, mouvements] = await Promise.all([
    store.lister('articles'),
    store.lister('mouvementsStock', (m) => m.chantierId === chantierId),
  ]);

  return articles
    .map((article) => {
      const mvts = mouvements.filter((m) => m.articleId === article.id);
      const entrees = mvts.filter((m) => m.type === 'entree').reduce((t, m) => t + Number(m.quantite), 0);
      const sorties = mvts.filter((m) => m.type === 'sortie').reduce((t, m) => t + Number(m.quantite), 0);
      const quantite = entrees - sorties;
      return { article, entrees, sorties, quantite, bas: quantite <= Number(article.seuilAlerte || 0) };
    })
    // On n'affiche que les articles déjà utilisés sur ce chantier
    .filter((ligne) => ligne.entrees > 0 || ligne.sorties > 0);
}

/**
 * Réception d'une commande au magasin du chantier.
 * Une seule action crée automatiquement :
 *   - une ENTRÉE de stock (quantité réellement reçue) ;
 *   - une DÉPENSE sur la ligne de budget choisie (montant réel).
 * Cela évite les écarts entre "commandé", "livré" et "payé".
 */
export async function receptionnerDemande(demande, quantiteRecue, prixUnitaireReel, numeroBL) {
  const article = await store.obtenir('articles', demande.articleId);
  const montant = quantiteRecue * prixUnitaireReel;

  await store.enregistrer('mouvementsStock', {
    chantierId: demande.chantierId,
    articleId: demande.articleId,
    type: 'entree',
    quantite: quantiteRecue,
    date: aujourdhui(),
    motif: `Réception commande ${demande.numero}${numeroBL ? ' — BL ' + numeroBL : ''}`,
    demandeAchatId: demande.id,
  }, `Entrée stock : ${nombre(quantiteRecue)} ${article?.unite || ''} ${article?.nom || ''}`);

  await store.enregistrer('depenses', {
    chantierId: demande.chantierId,
    ligneBudgetId: demande.ligneBudgetId,
    date: aujourdhui(),
    libelle: `${article?.nom || 'Article'} — ${nombre(quantiteRecue)} ${article?.unite || ''}`,
    fournisseur: demande.fournisseur || '',
    montant,
    categorie: 'materiaux',
    demandeAchatId: demande.id,
  }, `Dépense automatique (réception ${demande.numero})`);

  return store.enregistrer('demandesAchat', {
    ...demande,
    statut: 'livree',
    quantiteRecue,
    prixUnitaireReel,
    numeroBL: numeroBL || '',
    dateReception: aujourdhui(),
  }, `Commande ${demande.numero} réceptionnée`);
}

/**
 * Liste des alertes pour les chantiers donnés.
 * Chaque alerte : { niveau: 'critique'|'attention'|'info', icone (nom dans icones.js), texte, lien }
 */
export async function calculerAlertes(chantiers) {
  const alertes = [];
  const [toutesDemandes, rapports] = await Promise.all([
    store.lister('demandesAchat'),
    store.lister('rapports'),
  ]);
  const demandes = toutesDemandes.filter((d) => d.statut === 'en_attente');
  const ilYa7Jours = decalerJours(aujourdhui(), -7);
  const ilYa3Jours = decalerJours(aujourdhui(), -3);

  for (const chantier of chantiers) {
    const budget = await resumeBudget(chantier.id);
    const lien = `#/chantier/${chantier.id}`;

    // 1. Lignes de budget dépassées ou proches du dépassement
    for (const ligne of budget.lignes) {
      if (ligne.pct >= 100) {
        alertes.push({ niveau: 'critique', icone: 'critique', texte: `${chantier.nom} : « ${ligne.libelle} » dépassé (${ligne.pct} %)`, lien });
      } else if (ligne.pct >= SEUIL_ALERTE_BUDGET) {
        alertes.push({ niveau: 'attention', icone: 'alerte', texte: `${chantier.nom} : « ${ligne.libelle} » à ${ligne.pct} % du budget`, lien });
      }
    }

    // 2. Dérapage : on a dépensé beaucoup plus que l'avancement réel des travaux
    if (chantier.statut === 'en_cours' && budget.pct > (chantier.avancement || 0) + ECART_DERAPAGE) {
      alertes.push({
        niveau: 'attention', icone: 'derapage',
        texte: `${chantier.nom} : ${budget.pct} % du budget dépensé pour ${chantier.avancement || 0} % d'avancement`,
        lien,
      });
    }

    // 3. Stock bas
    const stock = await stockChantier(chantier.id);
    for (const s of stock.filter((x) => x.bas)) {
      alertes.push({ niveau: 'attention', icone: 'stock', texte: `${chantier.nom} : stock bas — ${s.article.nom} (${nombre(s.quantite)} ${s.article.unite})`, lien: `#/stocks?chantier=${chantier.id}` });
    }

    // 4. Pas de rapport journalier récent
    if (chantier.statut === 'en_cours') {
      const dateLimite = decalerJours(aujourdhui(), -JOURS_SANS_RAPPORT);
      const recent = rapports.some((r) => r.chantierId === chantier.id && r.date >= dateLimite);
      if (!recent) {
        alertes.push({ niveau: 'info', icone: 'rapport', texte: `${chantier.nom} : aucun rapport journalier depuis plus de ${JOURS_SANS_RAPPORT} jours`, lien: '#/rapports' });
      }
    }

    // 5. Demandes d'achat qui attendent une validation
    const enAttente = demandes.filter((d) => d.chantierId === chantier.id).length;
    if (enAttente) {
      alertes.push({ niveau: 'info', icone: 'achats', texte: `${chantier.nom} : ${enAttente} demande(s) d'achat à valider`, lien: '#/achats?filtre=en_attente' });
    }

    // 6. Achats validés mais pas encore commandés depuis plus de 3 jours
    const nonCommandees = toutesDemandes.filter((d) => d.chantierId === chantier.id && d.statut === 'validee'
      && (d.dateValidation || '').slice(0, 10) <= ilYa3Jours).length;
    if (nonCommandees) {
      alertes.push({ niveau: 'attention', icone: 'camion', texte: `${chantier.nom} : ${nonCommandees} achat(s) validé(s) non commandé(s) depuis plus de 3 jours`, lien: '#/achats?filtre=validee' });
    }

    // 7. Sécurité (QHSE) : accident ou équipements de protection non portés cette semaine
    const problemesSecurite = rapports.filter((r) => r.chantierId === chantier.id && r.date >= ilYa7Jours
      && r.securite && (r.securite.accident || r.securite.epi === false));
    if (problemesSecurite.some((r) => r.securite.accident)) {
      alertes.push({ niveau: 'critique', icone: 'bouclier', texte: `${chantier.nom} : accident déclaré cette semaine`, lien: `#/rapports?chantier=${chantier.id}` });
    } else if (problemesSecurite.length) {
      alertes.push({ niveau: 'attention', icone: 'bouclier', texte: `${chantier.nom} : équipements de protection non portés (${problemesSecurite.length} rapport(s))`, lien: `#/rapports?chantier=${chantier.id}` });
    }
  }

  // 8. Étapes de construction en retard (v0.16) : date de fin prévue passée, étape non terminée
  const etapes = await store.lister('etapes');
  for (const chantier of chantiers.filter((c) => c.statut !== 'termine')) {
    for (const e of etapes.filter((x) => x.chantierId === chantier.id && x.dateFinPrevue && x.dateFinPrevue < aujourdhui() && Number(x.avancement) < 100)) {
      alertes.push({ niveau: 'attention', icone: 'calendrier', type: 'etape_retard',
        texte: `${chantier.nom} : étape « ${e.nom} » en retard (fin prévue le ${dateFr(e.dateFinPrevue)}, ${Number(e.avancement) || 0} %)`,
        lien: `#/chantier/${chantier.id}?onglet=etapes` });
    }
  }

  // Les plus graves en premier
  const ordre = { critique: 0, attention: 1, info: 2 };
  return alertes.sort((a, b) => ordre[a.niveau] - ordre[b.niveau]);
}
