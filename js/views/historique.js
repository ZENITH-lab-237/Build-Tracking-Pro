/**
 * views/historique.js — Historique des modifications ("journal").
 *
 * Répond à la question : qui a changé quoi, et quand ?
 * C'est ce qui permet d'avoir confiance dans les chiffres.
 * Le journal est en lecture seule : personne ne peut le modifier ni l'effacer.
 */

import * as store from '../store.js';
import * as auth from '../auth.js';
import { esc, dateHeureFr, options } from '../utils.js';
import { exporterCsv } from '../export.js';

const ACTIONS = { creation: '➕ Création', modification: '✏️ Modification', suppression: '🗑️ Suppression' };
const NOMS_COLLECTIONS = {
  chantiers: 'Chantier', marges: 'Marge', lignesBudget: 'Budget', depenses: 'Dépense', articles: 'Article',
  mouvementsStock: 'Stock', demandesAchat: 'Achat', rapports: 'Rapport', utilisateurs: 'Utilisateur',
};

export async function afficher(conteneur, { query }) {
  const chantiers = auth.filtrerChantiersVisibles(await store.lister('chantiers'));
  const utilisateurs = await store.lister('utilisateurs');
  const filtreChantier = query.chantier || '';
  const filtreUtil = query.utilisateur || '';

  const lignes = (await store.lister('journal'))
    .filter((j) => (!filtreChantier || j.chantierId === filtreChantier) && (!filtreUtil || j.utilisateurId === filtreUtil))
    .sort((a, b) => b.date.localeCompare(a.date));
  const affichees = lignes.slice(0, 200); // on limite l'affichage pour rester rapide sur petit téléphone
  const nomChantier = (id) => chantiers.find((c) => c.id === id)?.nom || '';

  conteneur.innerHTML = `
    <div class="ligne-titre">
      <h1>🕘 Historique</h1>
      <button class="btn btn-secondaire" id="btn-export" type="button">⬇️ Excel</button>
    </div>
    <p class="aide">Chaque saisie ou modification est enregistrée ici automatiquement.</p>

    <form class="deux-colonnes" id="filtres">
      <label>Chantier<select name="chantier"><option value="">Tous</option>${options(chantiers, filtreChantier)}</select></label>
      <label>Personne<select name="utilisateur"><option value="">Toutes</option>${options(utilisateurs, filtreUtil)}</select></label>
    </form>

    <ul class="liste">
      ${affichees.map((j) => `
        <li class="carte element-liste">
          <div class="ligne-titre">
            <span>${ACTIONS[j.action] || esc(j.action)} · ${esc(NOMS_COLLECTIONS[j.collection] || j.collection)}</span>
            <small>${dateHeureFr(j.date)}</small>
          </div>
          <p class="extrait">${esc(j.description || '')}</p>
          <div class="mini-stats">
            <span>👤 ${esc(j.utilisateurNom)}</span>
            ${j.chantierId ? `<span>🏗️ ${esc(nomChantier(j.chantierId))}</span>` : ''}
          </div>
        </li>`).join('') || '<li class="carte vide">Aucune modification enregistrée pour l\'instant. Faites une saisie pour la voir apparaître ici.</li>'}
    </ul>
    ${lignes.length > affichees.length ? `<p class="aide">${lignes.length - affichees.length} ligne(s) plus anciennes : utilisez l'export Excel.</p>` : ''}
  `;

  // Les filtres modifient l'adresse, ce qui redessine l'écran
  conteneur.querySelector('#filtres').addEventListener('change', (e) => {
    const params = new URLSearchParams(new FormData(e.currentTarget));
    for (const [cle, valeur] of [...params]) if (!valeur) params.delete(cle);
    location.hash = '#/historique' + (params.toString() ? '?' + params : '');
  });

  conteneur.querySelector('#btn-export').addEventListener('click', () => {
    exporterCsv('historique_modifications.csv', [
      { titre: 'Date', valeur: (j) => j.date },
      { titre: 'Personne', valeur: (j) => j.utilisateurNom },
      { titre: 'Action', valeur: (j) => j.action },
      { titre: 'Type', valeur: (j) => NOMS_COLLECTIONS[j.collection] || j.collection },
      { titre: 'Chantier', valeur: (j) => nomChantier(j.chantierId) },
      { titre: 'Description', valeur: (j) => j.description },
    ], lignes);
  });
}
