/**
 * views/tableau-bord.js — Tableau de bord de la direction (et du comptable).
 *
 * Répond en un coup d'œil aux questions de la direction :
 *   - Combien a-t-on dépensé par rapport au budget ?
 *   - Quels chantiers dérapent (dépenses > avancement) ?
 *   - Quelles alertes demandent une décision (achats à valider, stock bas...) ?
 *
 * Les marges ne sont lues QUE si le rôle y a droit (collection séparée "marges").
 */

import * as store from '../store.js';
import * as auth from '../auth.js';
import { resumeBudget, calculerAlertes, ECART_DERAPAGE } from '../metier.js';
import { esc, fcfa, fcfaCourt, pourcent, niveauBudget } from '../utils.js';
import { exporterCsv } from '../export.js';

export async function afficher(conteneur) {
  const chantiers = auth.filtrerChantiersVisibles(await store.lister('chantiers'));
  const voirMarges = auth.peut('voirMarges');
  // Données sensibles : chargées seulement si autorisé
  const marges = voirMarges ? await store.lister('marges') : [];

  // Calcul du résumé de chaque chantier
  const lignes = [];
  for (const c of chantiers) {
    const budget = await resumeBudget(c.id);
    const marge = marges.find((m) => m.chantierId === c.id);
    const ecart = budget.pct - (c.avancement || 0); // >0 : on dépense plus vite qu'on avance
    lignes.push({ chantier: c, budget, marge, ecart, derape: ecart > ECART_DERAPAGE });
  }

  const totalPrevu = lignes.reduce((t, l) => t + l.budget.prevu, 0);
  const totalReel = lignes.reduce((t, l) => t + l.budget.reel, 0);
  const nbDerapages = lignes.filter((l) => l.derape).length;
  const alertes = await calculerAlertes(chantiers);
  const demandesAttente = (await store.lister('demandesAchat', (d) => d.statut === 'en_attente')).length;

  conteneur.innerHTML = `
    <div class="ligne-titre">
      <h1>📊 Tableau de bord</h1>
      ${auth.peut('exporter') ? '<button class="btn btn-secondaire" id="btn-export" type="button">⬇️ Excel</button>' : ''}
    </div>

    <!-- Tuiles de chiffres clés -->
    <div class="tuiles">
      <div class="tuile">
        <span class="tuile-label">Budget total</span>
        <span class="tuile-valeur">${fcfaCourt(totalPrevu)}</span>
      </div>
      <div class="tuile">
        <span class="tuile-label">Dépensé</span>
        <span class="tuile-valeur">${fcfaCourt(totalReel)}</span>
        <span class="tuile-detail">${pourcent(totalReel, totalPrevu)} % du budget</span>
      </div>
      <div class="tuile">
        <span class="tuile-label">Chantiers en dérapage</span>
        <span class="tuile-valeur">${nbDerapages} / ${chantiers.length}</span>
      </div>
      <a class="tuile tuile-lien" href="#/achats?filtre=en_attente">
        <span class="tuile-label">Achats à valider</span>
        <span class="tuile-valeur">${demandesAttente}</span>
      </a>
    </div>

    <!-- Alertes -->
    <h2>Alertes (${alertes.length})</h2>
    ${alertes.length ? `
      <ul class="liste-alertes">
        ${alertes.map((a) => `<li class="alerte alerte-${a.niveau}"><a href="${esc(a.lien)}">${a.icone} ${esc(a.texte)}</a></li>`).join('')}
      </ul>` : '<div class="carte vide">✅ Aucune alerte.</div>'}

    <!-- Chantiers : coût consommé comparé à l'avancement physique -->
    <h2>Chantiers : budget consommé et avancement</h2>
    <p class="aide">Deux barres par chantier : 💰 part du budget déjà dépensée, 🧱 avancement réel des travaux.
      Si la première dépasse la seconde de plus de ${ECART_DERAPAGE} points, le chantier « dérape ».</p>

    ${lignes.map((l) => {
      const niveau = niveauBudget(l.budget.pct);
      return `
      <a class="carte carte-lien" href="#/chantier/${esc(l.chantier.id)}">
        <div class="ligne-titre">
          <strong>${esc(l.chantier.nom)}</strong>
          ${l.derape
            ? '<span class="statut statut-attention">📉 Dérapage</span>'
            : `<span class="statut statut-${niveau.classe}">${niveau.icone} ${niveau.texte}</span>`}
        </div>
        <div class="barre-double">
          <span class="barre-label">💰 Budget ${l.budget.pct} %</span>
          <div class="jauge"><div class="jauge-remplie ${niveau.classe}" style="width:${Math.min(l.budget.pct, 100)}%"></div></div>
          <span class="barre-label">🧱 Avancement ${l.chantier.avancement || 0} %</span>
          <div class="jauge"><div class="jauge-remplie neutre" style="width:${Math.min(l.chantier.avancement || 0, 100)}%"></div></div>
        </div>
        <div class="mini-stats">
          <span>Prévu : ${fcfaCourt(l.budget.prevu)}</span>
          <span>Dépensé : ${fcfaCourt(l.budget.reel)}</span>
          ${l.marge ? `<span>🔒 Marché : ${fcfaCourt(l.marge.montantMarche)} · marge prévue ${l.marge.margePrevuePct} %</span>` : ''}
        </div>
      </a>`;
    }).join('') || '<div class="carte vide">Aucun chantier.</div>'}

    <!-- Vue tableau : les mêmes chiffres, lisibles sans les couleurs -->
    <details class="carte">
      <summary>Voir sous forme de tableau</summary>
      <div class="tableau-scroll">
        <table>
          <thead><tr><th>Chantier</th><th>Prévu</th><th>Dépensé</th><th>% budget</th><th>% avancement</th><th>Écart</th></tr></thead>
          <tbody>
            ${lignes.map((l) => `<tr>
              <td>${esc(l.chantier.nom)}</td>
              <td class="num">${fcfa(l.budget.prevu)}</td>
              <td class="num">${fcfa(l.budget.reel)}</td>
              <td class="num">${l.budget.pct} %</td>
              <td class="num">${l.chantier.avancement || 0} %</td>
              <td class="num">${l.ecart > 0 ? '+' : ''}${l.ecart} pts</td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>
    </details>
  `;

  // Export Excel du tableau de bord
  conteneur.querySelector('#btn-export')?.addEventListener('click', () => {
    const colonnes = [
      { titre: 'Chantier', valeur: (l) => l.chantier.nom },
      { titre: 'Ville', valeur: (l) => l.chantier.ville },
      { titre: 'Budget prévu (FCFA)', valeur: (l) => l.budget.prevu },
      { titre: 'Dépensé (FCFA)', valeur: (l) => l.budget.reel },
      { titre: '% budget', valeur: (l) => l.budget.pct },
      { titre: '% avancement', valeur: (l) => l.chantier.avancement || 0 },
    ];
    if (voirMarges) {
      colonnes.push({ titre: 'Montant du marché (FCFA)', valeur: (l) => l.marge?.montantMarche ?? '' });
      colonnes.push({ titre: 'Marge prévue %', valeur: (l) => l.marge?.margePrevuePct ?? '' });
    }
    exporterCsv('tableau_de_bord.csv', colonnes, lignes);
  });
}
