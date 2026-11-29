/**
 * views/stocks.js — Stock du magasin de chantier.
 *
 * Le stock affiché est CALCULÉ (entrées − sorties), jamais tapé à la main.
 * Les entrées viennent surtout des réceptions de commandes (écran Achats).
 * Ici, on enregistre :
 *   📤 les sorties (matériaux remis aux équipes : pour quel ouvrage ?) ;
 *   📥 les entrées hors commande (transfert depuis le dépôt, retour...).
 * Ainsi, chaque sac de ciment manquant devient visible : c'est un levier contre les pertes et les vols.
 */

import * as store from '../store.js';
import * as auth from '../auth.js';
import { stockChantier } from '../metier.js';
import { esc, nombre, dateFr, aujourdhui, lireFormulaire, toast, options } from '../utils.js';
import { exporterCsv } from '../export.js';
import { allerA } from '../app.js';

export async function afficher(conteneur, { query }) {
  const chantiers = auth.filtrerChantiersVisibles(await store.lister('chantiers'));
  if (!chantiers.length) { conteneur.innerHTML = '<div class="carte vide">Aucun chantier accessible.</div>'; return; }

  // Chantier choisi (dans l'adresse, sinon le premier)
  const chantierId = chantiers.some((c) => c.id === query.chantier) ? query.chantier : chantiers[0].id;
  const chantier = chantiers.find((c) => c.id === chantierId);
  const stock = await stockChantier(chantierId);
  const articles = await store.lister('articles');
  const mouvements = (await store.lister('mouvementsStock', (m) => m.chantierId === chantierId))
    .sort((a, b) => (b.date + b.creeLe).localeCompare(a.date + a.creeLe))
    .slice(0, 30);
  const peutMouvement = auth.peut('mouvementStock') && auth.estMembre(chantierId);
  const nomArticle = (id) => articles.find((a) => a.id === id);

  conteneur.innerHTML = `
    <h1>📦 Stock</h1>
    <label class="choix-chantier">Chantier
      <select id="choix-chantier">${options(chantiers, chantierId)}</select>
    </label>

    ${peutMouvement ? `
      <div class="boutons">
        <button class="btn btn-large" id="btn-sortie" type="button">📤 Sortie</button>
        <button class="btn btn-large btn-secondaire" id="btn-entree" type="button">📥 Entrée</button>
      </div>

      <form id="form-mouvement" class="carte formulaire" ${query.sortie ? '' : 'hidden'}>
        <h2 id="titre-mouvement">📤 Sortie de stock</h2>
        <input type="hidden" name="type" value="sortie">
        <label>Article
          <select name="articleId" required>
            <option value="">— Choisir —</option>
            ${articles.map((a) => {
              const s = stock.find((x) => x.article.id === a.id);
              return `<option value="${esc(a.id)}">${esc(a.nom)} — en stock : ${nombre(s?.quantite || 0)} ${esc(a.unite)}</option>`;
            }).join('')}
          </select>
        </label>
        <div class="deux-colonnes">
          <label>Quantité<input type="number" name="quantite" required min="0.01" step="any" inputmode="decimal"></label>
          <label>Date<input type="date" name="date" value="${aujourdhui()}" max="${aujourdhui()}" required></label>
        </div>
        <label id="label-motif">Pour quel ouvrage ?<input name="motif" required maxlength="150" placeholder="Ex. Dalle R+2, poteaux axe B"></label>
        <button class="btn btn-large" type="submit">💾 Enregistrer</button>
      </form>` : ''}

    <div class="ligne-titre">
      <h2>État du stock — ${esc(chantier.nom)}</h2>
      ${auth.peut('exporter') ? '<button class="btn btn-secondaire" id="btn-export" type="button">⬇️ Excel</button>' : ''}
    </div>

    <div class="tableau-scroll carte">
      <table>
        <thead><tr><th>Article</th><th class="num">Entrées</th><th class="num">Sorties</th><th class="num">En stock</th><th>État</th></tr></thead>
        <tbody>
          ${stock.map((s) => `
            <tr>
              <td>${esc(s.article.nom)}</td>
              <td class="num">${nombre(s.entrees)}</td>
              <td class="num">${nombre(s.sorties)}</td>
              <td class="num"><strong>${nombre(s.quantite)}</strong> ${esc(s.article.unite)}</td>
              <td>${s.bas
                ? `<span class="statut statut-attention">⚠️ Bas (seuil ${nombre(s.article.seuilAlerte)})</span>`
                : '<span class="statut statut-ok">✅ OK</span>'}</td>
            </tr>`).join('') || '<tr><td colspan="5">Aucun mouvement sur ce chantier.</td></tr>'}
        </tbody>
      </table>
    </div>

    <h2>Derniers mouvements</h2>
    <ul class="liste">
      ${mouvements.map((m) => {
        const a = nomArticle(m.articleId);
        return `
        <li class="carte element-liste">
          <div class="ligne-titre">
            <span>${m.type === 'entree' ? '📥' : '📤'} ${esc(a?.nom || '?')}</span>
            <strong class="${m.type === 'sortie' ? 'texte-critique' : 'texte-ok'}">${m.type === 'entree' ? '+' : '−'}${nombre(m.quantite)} ${esc(a?.unite || '')}</strong>
          </div>
          <div class="mini-stats"><span>${dateFr(m.date)}</span><span>${esc(m.motif || '')}</span></div>
        </li>`;
      }).join('') || '<li class="carte vide">Aucun mouvement.</li>'}
    </ul>
  `;

  // Changement de chantier : on recharge l'écran avec le chantier choisi
  conteneur.querySelector('#choix-chantier').addEventListener('change', (e) => {
    location.hash = `#/stocks?chantier=${encodeURIComponent(e.target.value)}`;
  });

  conteneur.querySelector('#btn-export')?.addEventListener('click', () => {
    exporterCsv(`stock_${chantier.nom}.csv`, [
      { titre: 'Article', valeur: (s) => s.article.nom },
      { titre: 'Unité', valeur: (s) => s.article.unite },
      { titre: 'Entrées', valeur: (s) => s.entrees },
      { titre: 'Sorties', valeur: (s) => s.sorties },
      { titre: 'En stock', valeur: (s) => s.quantite },
      { titre: 'Seuil d\'alerte', valeur: (s) => s.article.seuilAlerte },
    ], stock);
  });

  if (!peutMouvement) return;

  // Un seul formulaire pour les deux types de mouvement : on change juste les textes
  const form = conteneur.querySelector('#form-mouvement');
  const ouvrir = (type) => {
    form.hidden = false;
    form.type.value = type;
    form.querySelector('#titre-mouvement').textContent = type === 'sortie' ? '📤 Sortie de stock' : '📥 Entrée de stock (hors commande)';
    form.querySelector('#label-motif').firstChild.textContent = type === 'sortie' ? 'Pour quel ouvrage ?' : 'Origine (transfert, retour...)';
    form.articleId.focus();
  };
  conteneur.querySelector('#btn-sortie').addEventListener('click', () => ouvrir('sortie'));
  conteneur.querySelector('#btn-entree').addEventListener('click', () => ouvrir('entree'));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = lireFormulaire(form);
    const quantite = Number(v.quantite);
    const article = nomArticle(v.articleId);

    // Contrôle : on ne peut pas sortir plus que ce qu'il y a en stock
    if (v.type === 'sortie') {
      const dispo = stock.find((s) => s.article.id === v.articleId)?.quantite || 0;
      if (quantite > dispo) {
        toast(`Stock insuffisant : seulement ${nombre(dispo)} ${article.unite} disponible(s)`, 'erreur');
        return;
      }
    }

    await store.enregistrer('mouvementsStock', {
      chantierId, articleId: v.articleId, type: v.type, quantite, date: v.date, motif: v.motif.trim(),
    }, `${v.type === 'sortie' ? 'Sortie' : 'Entrée'} : ${nombre(quantite)} ${article.unite} ${article.nom}`);

    toast('Mouvement enregistré');
    allerA(`#/stocks?chantier=${encodeURIComponent(chantierId)}`);
  });
}
