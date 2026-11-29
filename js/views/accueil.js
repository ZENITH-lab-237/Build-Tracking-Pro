/**
 * views/accueil.js — Accueil des équipes de terrain, de la logistique et du secrétariat.
 *
 * Objectif : être PLUS RAPIDE QU'UN CAHIER.
 * Les actions du quotidien sont accessibles en un seul toucher, avec de gros boutons.
 * Le contenu s'adapte au rôle : les équipes de chantier ne voient aucun montant.
 */

import * as store from '../store.js';
import * as auth from '../auth.js';
import { resumeBudget, calculerAlertes } from '../metier.js';
import { icone } from '../icones.js';
import { esc, niveauBudget, pastille, dateFr, aujourdhui } from '../utils.js';
import { etatVide } from '../app.js';

export async function afficher(conteneur) {
  const u = auth.utilisateurCourant();
  const chantiers = auth.filtrerChantiersVisibles(await store.lister('chantiers'));
  const voirBudget = auth.peut('voirBudget');
  const alertes = voirBudget ? await calculerAlertes(chantiers) : [];
  const signalementsOuverts = (await store.lister('signalements', (s) => s.statut === 'ouvert' && auth.estMembre(s.chantierId))).length;

  // Boutons d'action rapide : on n'affiche que ceux autorisés pour le rôle
  const unSeul = chantiers.length === 1 ? chantiers[0].id : null;
  const actions = [
    { droit: 'rapportJournalier', lien: '#/rapport/nouveau', icone: 'rapport', texte: 'Rapport du jour', detail: 'Météo, effectif, photos' },
    { droit: null, lien: '#/messagerie?nouveau=1', icone: 'message', texte: 'Message', detail: 'Écrire à un collègue' },
    { droit: 'creerSignalement', lien: '#/signalements?nouveau=1', icone: 'cloche', texte: 'Signaler', detail: 'Problème, besoin, sécurité' },
    { droit: 'creerDemandeAchat', lien: '#/achats?nouveau=1', icone: 'achats', texte: 'Demande d\'achat', detail: 'Matériaux, outillage' },
    { droit: 'mouvementStock', lien: '#/stocks?sortie=1', icone: 'sortieStock', texte: 'Sortie de stock', detail: 'Remise aux équipes' },
    { droit: 'receptionner', lien: '#/achats?filtre=commandee', icone: 'reception', texte: 'Réception', detail: 'Livraison fournisseur' },
    { droit: 'saisirDepense', lien: unSeul ? `#/chantier/${unSeul}?onglet=depenses` : '#/chantiers', icone: 'depense', texte: 'Dépense', detail: 'Facture, achat sur place' },
  ].filter((a) => !a.droit || auth.peut(a.droit)).slice(0, 6);

  // Résumé de chaque chantier de l'utilisateur
  const cartes = [];
  for (const c of chantiers) {
    const budget = voirBudget ? await resumeBudget(c.id) : null;
    const niveau = budget ? niveauBudget(budget.pct) : null;
    cartes.push(`
      <a class="carte carte-lien chantier-carte" href="${voirBudget ? `#/chantier/${esc(c.id)}` : `#/rapports?chantier=${esc(c.id)}`}">
        <div class="ligne-titre">
          <div><strong>${esc(c.nom)}</strong><div class="meta">${icone('position', 14)}${esc(c.ville)}</div></div>
          ${niveau ? pastille(niveau.classe, niveau.icone, `${budget.pct} % budget`) : ''}
        </div>
        <div class="jauge-legende"><span>Avancement</span><strong>${c.avancement || 0} %</strong></div>
        <div class="jauge"><div class="jauge-remplie neutre" style="width:${Math.min(c.avancement || 0, 100)}%"></div></div>
      </a>`);
  }

  const heure = new Date().getHours();
  const salut = heure < 12 ? 'Bonjour' : heure < 18 ? 'Bon après-midi' : 'Bonsoir';

  conteneur.innerHTML = `
    <section class="bienvenue">
      <div>
        <p class="surtitre">${dateFr(aujourdhui())}</p>
        <h2>${salut}, ${esc(u.nom.split(' ')[0])}</h2>
        <p>${esc(u.fonction || auth.ROLES[u.role].libelle)} · ${chantiers.length} chantier(s)</p>
      </div>
      ${signalementsOuverts ? `<a class="pastille-lien" href="#/signalements">${icone('cloche', 16)} ${signalementsOuverts} signalement(s) ouvert(s)</a>` : ''}
    </section>

    ${actions.length ? `
      <div class="actions-rapides">
        ${actions.map((a) => `
          <a class="action" href="${a.lien}">
            <span class="action-icone">${icone(a.icone, 24)}</span>
            <span class="action-texte"><strong>${esc(a.texte)}</strong><small>${esc(a.detail)}</small></span>
          </a>`).join('')}
      </div>` : ''}

    ${alertes.length ? `
      <h3 class="section-titre">À surveiller</h3>
      <ul class="liste-alertes">
        ${alertes.slice(0, 6).map((a) => `<li class="alerte alerte-${a.niveau}"><a href="${esc(a.lien)}">${icone(a.icone, 18)}<span>${esc(a.texte)}</span></a></li>`).join('')}
      </ul>` : ''}

    <h3 class="section-titre">Mes chantiers</h3>
    <div class="grille-cartes">
      ${cartes.join('') || etatVide('chantier', 'Aucun chantier', 'Aucun chantier ne vous est encore attribué.')}
    </div>
  `;
}
