/**
 * views/rapports.js — Liste des rapports journaliers de chantier.
 * Un rapport daté, avec photos et position GPS, sert de preuve en cas de litige.
 */

import * as store from '../store.js';
import * as auth from '../auth.js';
import { icone } from '../icones.js';
import { esc, dateFr, options, aujourdhui, pastille } from '../utils.js';
import { etatVide } from '../app.js';
import { METEOS } from './rapport.js';

export async function afficher(conteneur, { query }) {
  const chantiers = auth.filtrerChantiersVisibles(await store.lister('chantiers'));
  const ids = chantiers.map((c) => c.id);
  const filtre = ids.includes(query.chantier) ? query.chantier : '';
  const utilisateurs = await store.lister('utilisateurs');
  const rapports = (await store.lister('rapports', (r) => ids.includes(r.chantierId) && (!filtre || r.chantierId === filtre)))
    .sort((a, b) => b.date.localeCompare(a.date) || (b.creeLe || '').localeCompare(a.creeLe || ''));
  const nomChantier = (id) => chantiers.find((c) => c.id === id)?.nom || '—';
  const nomUtil = (id) => utilisateurs.find((u) => u.id === id)?.nom || '—';

  // Chantiers sans rapport aujourd'hui (rappel utile au chef de chantier)
  const sansRapport = auth.peut('rapportJournalier')
    ? chantiers.filter((c) => c.statut === 'en_cours' && (!filtre || c.id === filtre)
      && !rapports.some((r) => r.chantierId === c.id && r.date === aujourdhui()))
    : [];

  conteneur.innerHTML = `
    <div class="barre-outils">
      <label class="champ champ-en-ligne"><span>Chantier</span>
        <select id="filtre-chantier"><option value="">Tous les chantiers</option>${options(chantiers, filtre)}</select></label>
      ${auth.peut('rapportJournalier') ? `<a class="btn btn-primaire" href="#/rapport/nouveau${filtre ? `?chantier=${esc(filtre)}` : ''}">${icone('plus', 18)}Rapport du jour</a>` : ''}
    </div>

    ${sansRapport.length ? `
      <div class="bandeau-info">
        ${icone('calendrier', 18)}
        <span>Pas encore de rapport aujourd'hui pour : ${sansRapport.map((c) => `<a href="#/rapport/nouveau?chantier=${esc(c.id)}">${esc(c.nom)}</a>`).join(', ')}</span>
      </div>` : ''}

    <div class="grille-cartes grille-large">
      ${rapports.map((r) => {
        const securiteKo = r.securite && (r.securite.accident || r.securite.epi === false);
        return `
        <a class="carte carte-lien rapport-carte" href="#/rapport/${esc(r.id)}">
          <div class="ligne-titre">
            <div><span class="surtitre">${dateFr(r.date)}</span><strong>${esc(nomChantier(r.chantierId))}</strong></div>
            <span class="meteo" title="${esc(METEOS[r.meteo]?.texte || '')}">${icone(METEOS[r.meteo]?.icone || 'soleil', 22)}</span>
          </div>
          <p class="extrait">${esc((r.travaux || '').slice(0, 160))}</p>
          <div class="meta-ligne">
            <span>${icone('equipe', 14)}${Number(r.effectif) || 0} pers.</span>
            ${r.photos?.length ? `<span>${icone('photo', 14)}${r.photos.length}</span>` : ''}
            ${r.position ? `<span>${icone('position', 14)}Localisé</span>` : ''}
            <span>${icone('utilisateur', 14)}${(() => { const a = auth.auteurDe(r, utilisateurs); return `${esc(a.nom)}${a.poste ? ` <small class="poste">${esc(a.poste)}</small>` : ''}`; })()}</span>
          </div>
          ${r.securite?.accident ? pastille('critique', 'bouclier', 'Accident déclaré') : securiteKo ? pastille('attention', 'bouclier', 'Point sécurité') : r.incidents ? pastille('attention', 'alerte', 'Incident signalé') : ''}
        </a>`;
      }).join('') || etatVide('rapport', 'Aucun rapport', 'Les rapports journaliers apparaîtront ici.')}
    </div>
  `;

  conteneur.querySelector('#filtre-chantier').addEventListener('change', (e) => {
    location.hash = e.target.value ? `#/rapports?chantier=${encodeURIComponent(e.target.value)}` : '#/rapports';
  });
}
