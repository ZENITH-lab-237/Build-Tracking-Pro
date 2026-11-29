/**
 * views/accueil.js — Accueil des équipes de terrain
 * (chef de chantier, conducteur de travaux, magasinier).
 *
 * Objectif : être PLUS RAPIDE QU'UN CAHIER.
 * Les actions du quotidien sont accessibles en un seul toucher, avec de gros boutons.
 */

import * as store from '../store.js';
import * as auth from '../auth.js';
import { resumeBudget, calculerAlertes } from '../metier.js';
import { esc, niveauBudget } from '../utils.js';

export async function afficher(conteneur) {
  const u = auth.utilisateurCourant();
  const chantiers = auth.filtrerChantiersVisibles(await store.lister('chantiers'));
  const alertes = await calculerAlertes(chantiers);

  // Boutons d'action rapide : on n'affiche que ceux autorisés pour le rôle
  const actions = [
    { droit: 'rapportJournalier', lien: '#/rapport/nouveau', icone: '📝', texte: 'Rapport du jour' },
    { droit: 'creerDemandeAchat', lien: '#/achats?nouveau=1', icone: '🛒', texte: 'Demande d\'achat' },
    { droit: 'mouvementStock', lien: '#/stocks?sortie=1', icone: '📤', texte: 'Sortie de stock' },
    { droit: 'receptionner', lien: '#/achats?filtre=commandee', icone: '📥', texte: 'Réception livraison' },
    { droit: 'saisirDepense', lien: chantiers.length === 1 ? `#/chantier/${chantiers[0].id}?onglet=depenses` : '#/chantiers', icone: '💸', texte: 'Saisir une dépense' },
  ].filter((a) => auth.peut(a.droit));

  // Résumé de chaque chantier de l'utilisateur
  const cartes = [];
  for (const c of chantiers) {
    const budget = await resumeBudget(c.id);
    const niveau = niveauBudget(budget.pct);
    cartes.push(`
      <a class="carte carte-lien" href="#/chantier/${esc(c.id)}">
        <div class="ligne-titre">
          <strong>🏗️ ${esc(c.nom)}</strong>
          <span class="statut statut-${niveau.classe}">${niveau.icone} ${niveau.texte}</span>
        </div>
        <div class="mini-stats">
          <span>Avancement : <strong>${c.avancement || 0} %</strong></span>
          <span>Budget consommé : <strong>${budget.pct} %</strong></span>
        </div>
        <div class="jauge" role="img" aria-label="Avancement ${c.avancement || 0} %">
          <div class="jauge-remplie ok" style="width:${Math.min(c.avancement || 0, 100)}%"></div>
        </div>
      </a>`);
  }

  conteneur.innerHTML = `
    <h1>Bonjour ${esc(u.nom.split(',')[0])} 👋</h1>
    <p class="sous-titre">${esc(auth.ROLES[u.role].libelle)} · ${chantiers.length} chantier(s)</p>

    <div class="grille-actions">
      ${actions.map((a) => `
        <a class="action" href="${a.lien}">
          <span class="action-icone" aria-hidden="true">${a.icone}</span>
          <span>${esc(a.texte)}</span>
        </a>`).join('')}
    </div>

    ${alertes.length ? `
      <h2>À surveiller</h2>
      <ul class="liste-alertes">
        ${alertes.slice(0, 6).map((a) => `<li class="alerte alerte-${a.niveau}"><a href="${a.lien}">${a.icone} ${esc(a.texte)}</a></li>`).join('')}
      </ul>` : ''}

    <h2>Mes chantiers</h2>
    ${cartes.join('') || '<div class="carte vide">Aucun chantier ne vous est attribué.</div>'}
  `;
}

