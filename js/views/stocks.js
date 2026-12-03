/**
 * views/stocks.js — Stock du magasin de chantier et catalogue des articles.
 *
 * Le stock affiché est CALCULÉ (entrées − sorties), jamais tapé à la main.
 * Les entrées viennent surtout des réceptions de commandes (écran Achats).
 * Ici, on enregistre :
 *   - les sorties (matériaux remis aux équipes : pour quel ouvrage ?) ;
 *   - les entrées hors commande (transfert depuis le dépôt, retour...).
 * Chaque sac de ciment manquant devient visible : un levier contre les pertes et les vols.
 *
 * Onglet "Catalogue" : liste des articles (nom, unité, seuil d'alerte, prix de référence).
 */

import * as store from '../store.js';
import * as auth from '../auth.js';
import { stockChantier } from '../metier.js';
import { icone } from '../icones.js';
import { formulaire } from '../ui.js';
import { esc, nombre, fcfa, dateFr, aujourdhui, toast, options, pastille, $$ } from '../utils.js';
import { exporterCsv } from '../export.js';
import { allerA, rafraichir, etatVide } from '../app.js';

export async function afficher(conteneur, { query }) {
  const chantiers = auth.filtrerChantiersVisibles(await store.lister('chantiers'));
  const onglet = query.onglet === 'catalogue' ? 'catalogue' : 'stock';
  const articles = (await store.lister('articles')).sort((a, b) => a.nom.localeCompare(b.nom));

  const entete = (chantierId) => `
    <nav class="onglets" aria-label="Sections du stock">
      <a href="#/stocks${chantierId ? `?chantier=${esc(chantierId)}` : ''}" class="${onglet === 'stock' ? 'actif' : ''}">${icone('stock', 17)}État du stock</a>
      <a href="#/stocks?onglet=catalogue" class="${onglet === 'catalogue' ? 'actif' : ''}">${icone('catalogue', 17)}Catalogue des articles</a>
    </nav>`;

  if (onglet === 'catalogue') return catalogue(conteneur, articles, entete(''));
  if (!chantiers.length) { conteneur.innerHTML = entete('') + etatVide('chantier', 'Aucun chantier accessible'); return; }

  // Chantier choisi (dans l'adresse, sinon le premier)
  const chantierId = chantiers.some((c) => c.id === query.chantier) ? query.chantier : chantiers[0].id;
  const chantier = chantiers.find((c) => c.id === chantierId);
  const stock = await stockChantier(chantierId);
  const mouvements = (await store.lister('mouvementsStock', (m) => m.chantierId === chantierId))
    .sort((a, b) => (b.date + (b.creeLe || '')).localeCompare(a.date + (a.creeLe || ''))).slice(0, 30);
  const peutMouvement = auth.peut('mouvementStock') && auth.estMembre(chantierId);
  const article = (id) => articles.find((a) => a.id === id);
  const bas = stock.filter((s) => s.bas).length;

  conteneur.innerHTML = `
    ${entete(chantierId)}
    <div class="barre-outils">
      <label class="champ champ-en-ligne"><span>Chantier</span><select id="choix-chantier">${options(chantiers, chantierId)}</select></label>
      <div class="barre-outils-fin">
        ${auth.peut('exporter') ? `<button class="btn btn-fantome" id="btn-export" type="button">${icone('telecharger', 18)}Exporter</button>` : ''}
        ${peutMouvement ? `
          <button class="btn btn-secondaire" data-mouvement="entree" type="button">${icone('entree', 18)}Entrée</button>
          <button class="btn btn-primaire" data-mouvement="sortie" type="button">${icone('sortieStock', 18)}Sortie</button>` : ''}
      </div>
    </div>

    <div class="tuiles tuiles-3">
      <div class="tuile"><span class="tuile-label">Articles suivis</span><span class="tuile-valeur">${stock.length}</span></div>
      <div class="tuile"><span class="tuile-label">Stocks bas</span><span class="tuile-valeur ${bas ? 'texte-attention' : ''}">${bas}</span></div>
      <div class="tuile"><span class="tuile-label">Mouvements (30 derniers)</span><span class="tuile-valeur">${mouvements.length}</span></div>
    </div>

    <div class="grille-formulaire">
      <section class="carte">
        <h3>État du stock — ${esc(chantier.nom)}</h3>
        <div class="defilement">
          <table class="tableau">
            <thead><tr><th>Article</th><th class="num">Entrées</th><th class="num">Sorties</th><th class="num">En stock</th><th>État</th></tr></thead>
            <tbody>
              ${stock.map((s) => `
                <tr>
                  <td>${esc(s.article.nom)}</td>
                  <td class="num">${nombre(s.entrees)}</td>
                  <td class="num">${nombre(s.sorties)}</td>
                  <td class="num"><strong>${nombre(s.quantite)}</strong> ${esc(s.article.unite)}</td>
                  <td>${s.bas ? pastille('attention', 'alerte', `Bas · seuil ${nombre(s.article.seuilAlerte)}`) : pastille('ok', 'ok', 'Suffisant')}</td>
                </tr>`).join('') || '<tr><td colspan="5">Aucun mouvement sur ce chantier.</td></tr>'}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h3 class="section-titre">Derniers mouvements</h3>
        <ul class="liste carte">
          ${mouvements.map((m) => {
            const a = article(m.articleId);
            return `
            <li class="element">
              <span class="element-icone ${m.type === 'entree' ? 'icone-ok' : 'icone-sortie'}">${icone(m.type === 'entree' ? 'entree' : 'sortieStock', 18)}</span>
              <div class="element-texte"><strong>${esc(a?.nom || '?')}</strong><span class="meta">${dateFr(m.date)} · ${esc(m.motif || '')}</span></div>
              <strong class="num ${m.type === 'sortie' ? 'texte-critique' : 'texte-ok'}">${m.type === 'entree' ? '+' : '−'}${nombre(m.quantite)} ${esc(a?.unite || '')}</strong>
            </li>`;
          }).join('') || `<li>${etatVide('stock', 'Aucun mouvement')}</li>`}
        </ul>
      </section>
    </div>
  `;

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

  /** Une seule fenêtre pour les deux types de mouvement */
  const saisirMouvement = async (type) => {
    const v = await formulaire({
      titre: type === 'sortie' ? 'Sortie de stock' : 'Entrée de stock (hors commande)',
      ok: 'Enregistrer',
      html: `
        <label class="champ"><span>Article</span>
          <select name="articleId" required><option value="">Choisir…</option>
            ${articles.filter((a) => a.actif !== false).map((a) => {
              const s = stock.find((x) => x.article.id === a.id);
              return `<option value="${esc(a.id)}">${esc(a.nom)} — en stock : ${nombre(s?.quantite || 0)} ${esc(a.unite)}</option>`;
            }).join('')}
          </select></label>
        <div class="grille-2">
          <label class="champ"><span>Quantité</span><input type="number" name="quantite" required min="0.01" step="any" inputmode="decimal"></label>
          <label class="champ"><span>Date</span><input type="date" name="date" value="${aujourdhui()}" max="${aujourdhui()}" required></label>
        </div>
        <label class="champ"><span>${type === 'sortie' ? 'Pour quel ouvrage ?' : 'Origine (transfert, retour…)'}</span>
          <input name="motif" required maxlength="150" placeholder="${type === 'sortie' ? 'Ex. Dalle R+2, poteaux axe B' : 'Ex. Transfert depuis le dépôt central'}"></label>`,
      // Contrôle : on ne peut pas sortir plus que ce qu'il y a en stock
      valider: (val) => {
        if (type !== 'sortie') return '';
        const dispo = stock.find((s) => s.article.id === val.articleId)?.quantite || 0;
        return Number(val.quantite) > dispo ? `Stock insuffisant : seulement ${nombre(dispo)} disponible(s).` : '';
      },
    });
    if (!v) return;
    const a = article(v.articleId);
    await store.enregistrer('mouvementsStock', {
      chantierId, articleId: v.articleId, type, quantite: Number(v.quantite), date: v.date, motif: v.motif.trim(),
    }, `${type === 'sortie' ? 'Sortie' : 'Entrée'} : ${nombre(v.quantite)} ${a.unite} ${a.nom}`);
    toast('Mouvement enregistré');
    allerA(`#/stocks?chantier=${encodeURIComponent(chantierId)}`);
  };
  $$('[data-mouvement]', conteneur).forEach((b) => b.addEventListener('click', () => saisirMouvement(b.dataset.mouvement)));
  // Arrivée depuis un raccourci de l'accueil (#/stocks?sortie=1)
  if (query.sortie) { history.replaceState(null, '', `#/stocks?chantier=${encodeURIComponent(chantierId)}`); saisirMouvement('sortie'); }
}

/* ------------------------------------------------------------------ */
/* Catalogue des articles                                              */
/* ------------------------------------------------------------------ */
function catalogue(conteneur, articles, entete) {
  const gerer = auth.peut('gererArticles');
  const voirMontants = auth.peut('voirBudget'); // v0.15 : pas de prix pour le magasinier (gestion du stock seulement)
  conteneur.innerHTML = `
    ${entete}
    <div class="barre-outils">
      <p class="aide">Le seuil d'alerte déclenche l'alerte « stock bas ». Le prix de référence est proposé dans les demandes d'achat.</p>
      ${gerer ? `<button class="btn btn-primaire" id="btn-article" type="button">${icone('plus', 18)}Nouvel article</button>` : ''}
    </div>
    <div class="carte defilement">
      <table class="tableau">
        <thead><tr><th>Article</th><th>Unité</th><th class="num">Seuil d'alerte</th>${voirMontants ? '<th class="num">Prix de référence</th>' : ''}<th>État</th>${gerer ? '<th></th>' : ''}</tr></thead>
        <tbody>
          ${articles.map((a) => `
            <tr>
              <td><strong>${esc(a.nom)}</strong></td>
              <td>${esc(a.unite)}</td>
              <td class="num">${nombre(a.seuilAlerte)}</td>
              ${voirMontants ? `<td class="num">${fcfa(a.prixRef)}</td>` : ''}
              <td>${a.actif === false ? pastille('neutre', 'fermer', 'Retiré') : pastille('ok', 'ok', 'Actif')}</td>
              ${gerer ? `<td><button class="btn-icone" data-article="${esc(a.id)}" type="button" aria-label="Modifier ${esc(a.nom)}">${icone('modifier', 18)}</button></td>` : ''}
            </tr>`).join('')}
        </tbody>
      </table>
    </div>`;

  if (!gerer) return;
  const editer = async (a) => {
    const v = await formulaire({
      titre: a ? 'Modifier l\'article' : 'Nouvel article',
      ok: 'Enregistrer',
      html: `
        <label class="champ"><span>Désignation</span><input name="nom" required maxlength="100" value="${esc(a?.nom || '')}" placeholder="Ex. Tôle bac alu 6/10"></label>
        <div class="grille-2">
          <label class="champ"><span>Unité</span><input name="unite" required maxlength="20" value="${esc(a?.unite || '')}" placeholder="sac, m³, barre…"></label>
          <label class="champ"><span>Seuil d'alerte</span><input type="number" name="seuilAlerte" required min="0" step="any" value="${a?.seuilAlerte ?? ''}"></label>
        </div>
        ${voirMontants ? `<label class="champ"><span>Prix de référence (FCFA)</span><input type="number" name="prixRef" min="0" step="1" value="${a?.prixRef ?? ''}"></label>`
          : `<input type="hidden" name="prixRef" value="${a?.prixRef ?? 0}">`}
        ${a ? `<label class="case"><input type="checkbox" name="retire" ${a.actif === false ? 'checked' : ''}><span>Retirer du catalogue (l'historique est conservé)</span></label>` : ''}`,
    });
    if (!v) return;
    await store.enregistrer('articles', {
      ...(a || {}), nom: v.nom.trim(), unite: v.unite.trim(), seuilAlerte: Number(v.seuilAlerte), prixRef: Number(v.prixRef || 0), actif: !v.retire,
    }, `Article ${a ? 'modifié' : 'ajouté'} : ${v.nom}`);
    toast('Article enregistré');
    rafraichir();
  };
  conteneur.querySelector('#btn-article').addEventListener('click', () => editer(null));
  $$('[data-article]', conteneur).forEach((b) => b.addEventListener('click', () => editer(articles.find((x) => x.id === b.dataset.article))));
}
