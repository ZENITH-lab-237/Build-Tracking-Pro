/**
 * views/rapports.js — Liste des rapports journaliers de chantier.
 * Un rapport daté, avec photos et position GPS, sert de preuve en cas de litige.
 */

import * as store from '../store.js';
import * as auth from '../auth.js';
import { esc, dateFr, options, aujourdhui } from '../utils.js';
import { METEOS } from './rapport.js';

export async function afficher(conteneur, { query }) {
  const chantiers = auth.filtrerChantiersVisibles(await store.lister('chantiers'));
  const ids = chantiers.map((c) => c.id);
  const filtre = ids.includes(query.chantier) ? query.chantier : '';
  const rapports = (await store.lister('rapports', (r) => ids.includes(r.chantierId) && (!filtre || r.chantierId === filtre)))
    .sort((a, b) => b.date.localeCompare(a.date) || b.creeLe.localeCompare(a.creeLe));
  const nomChantier = (id) => chantiers.find((c) => c.id === id)?.nom || '—';

  // Chantiers de l'utilisateur sans rapport aujourd'hui (rappel utile au chef de chantier)
  const sansRapport = auth.peut('rapportJournalier')
    ? chantiers.filter((c) => c.statut === 'en_cours' && !rapports.some((r) => r.chantierId === c.id && r.date === aujourdhui()))
    : [];

  conteneur.innerHTML = `
    <div class="ligne-titre">
      <h1>📝 Rapports journaliers</h1>
      ${auth.peut('rapportJournalier') ? '<a class="btn" href="#/rapport/nouveau">➕ Nouveau</a>' : ''}
    </div>

    ${sansRapport.length ? `
      <div class="carte avertissement">
        📅 Pas encore de rapport aujourd'hui pour : ${sansRapport.map((c) => `<a href="#/rapport/nouveau?chantier=${esc(c.id)}">${esc(c.nom)}</a>`).join(', ')}
      </div>` : ''}

    <label class="choix-chantier">Chantier
      <select id="filtre-chantier"><option value="">Tous les chantiers</option>${options(chantiers, filtre)}</select>
    </label>

    <ul class="liste">
      ${rapports.map((r) => `
        <li><a class="carte carte-lien element-liste" href="#/rapport/${esc(r.id)}">
          <div class="ligne-titre">
            <strong>📅 ${dateFr(r.date)} · ${esc(nomChantier(r.chantierId))}</strong>
            <span>${METEOS[r.meteo]?.icone || ''}</span>
          </div>
          <p class="extrait">${esc((r.travaux || '').slice(0, 140))}</p>
          <div class="mini-stats">
            <span>👷 ${Number(r.effectif) || 0} pers.</span>
            ${r.photos?.length ? `<span>📷 ${r.photos.length}</span>` : ''}
            ${r.position ? '<span>📍 localisé</span>' : ''}
            ${r.incidents ? '<span class="texte-critique">⚠️ incident signalé</span>' : ''}
          </div>
        </a></li>`).join('') || '<li class="carte vide">Aucun rapport.</li>'}
    </ul>
  `;

  conteneur.querySelector('#filtre-chantier').addEventListener('change', (e) => {
    location.hash = e.target.value ? `#/rapports?chantier=${encodeURIComponent(e.target.value)}` : '#/rapports';
  });
}
