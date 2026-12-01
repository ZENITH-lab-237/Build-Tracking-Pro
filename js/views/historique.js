/**
 * views/historique.js — Historique des modifications ("journal").
 *
 * Répond à la question : qui a changé quoi, et quand ?
 * C'est ce qui permet d'avoir confiance dans les chiffres.
 * Le journal est en lecture seule : personne ne peut le modifier ni l'effacer.
 * Il contient aussi les connexions (réussies et échouées), utiles pour la sécurité.
 */

import * as store from '../store.js';
import { icone } from '../icones.js';
import { esc, dateHeureFr, options } from '../utils.js';
import { exporterCsv } from '../export.js';
import { etatVide } from '../app.js';
import * as auth from '../auth.js';
import { estConnecte } from '../serveur.js';
import { journalAudit, LIBELLES_AUDIT } from '../support.js';

const ACTIONS = {
  creation: { texte: 'Création', icone: 'plus', classe: 'ok' },
  modification: { texte: 'Modification', icone: 'modifier', classe: 'info' },
  suppression: { texte: 'Suppression', icone: 'supprimer', classe: 'critique' },
  connexion: { texte: 'Connexion', icone: 'cle', classe: 'neutre' },
  echec_connexion: { texte: 'Échec de connexion', icone: 'cadenas', classe: 'attention' },
};
const NOMS = {
  chantiers: 'Chantier', marges: 'Marge', lignesBudget: 'Budget', depenses: 'Dépense', articles: 'Article', parametres: 'Entreprise',
  mouvementsStock: 'Stock', demandesAchat: 'Achat', rapports: 'Rapport', conversations: 'Conversation', messages: 'Message', utilisateurs: 'Compte', signalements: 'Signalement',
};

export async function afficher(conteneur, { query }) {
  const chantiers = await store.lister('chantiers');
  const utilisateurs = await store.lister('utilisateurs');
  const f = { chantier: query.chantier || '', utilisateur: query.utilisateur || '', type: query.type || '' };

  const lignes = (await store.lister('journal'))
    .filter((j) => (!f.chantier || j.chantierId === f.chantier) && (!f.utilisateur || j.utilisateurId === f.utilisateur)
      && (!f.type || (f.type === 'connexions' ? j.action.includes('connexion') : !j.action.includes('connexion'))))
    .sort((a, b) => b.date.localeCompare(a.date));
  const affichees = lignes.slice(0, 200); // limite pour rester rapide sur un petit téléphone
  const nomChantier = (id) => chantiers.find((c) => c.id === id)?.nom || '';

  // Journal du SERVEUR (comptes, accès support, purges) : DG et DAF de l'entreprise, concepteurs
  const voitServeur = ['dg', 'daf', 'concepteur'].includes(auth.utilisateurCourant()?.role) && estConnecte();
  const audit = voitServeur ? await journalAudit(60).catch(() => []) : [];

  conteneur.innerHTML = `
    ${voitServeur ? `
      <section class="carte">
        <h3>${icone('bouclier', 18)} Journal du serveur</h3>
        <p class="aide">Actions sur les comptes, accès support des concepteurs, suppressions de messages. Enregistré par le serveur :
          personne ne peut le modifier ni l'effacer.</p>
        <ul class="journal-securite">
          ${audit.map((j) => `<li>
            <span class="js-date">${dateHeureFr(j.date)}</span>
            <span><strong>${esc(j.identifiant || 'serveur')}</strong> · ${esc(LIBELLES_AUDIT[j.action] || j.action)}${j.cible ? ` — ${esc(j.cible)}` : ''}</span>
          </li>`).join('') || '<li class="aide">Aucune action enregistrée pour l\'instant.</li>'}
        </ul>
      </section>
      <h3 class="section-titre">Historique de cet appareil</h3>` : ''}
    <form class="barre-outils filtres-formulaire" id="filtres">
      <label class="champ champ-en-ligne"><span>Type</span><select name="type">
        <option value="">Tout</option><option value="saisies" ${f.type === 'saisies' ? 'selected' : ''}>Saisies et modifications</option>
        <option value="connexions" ${f.type === 'connexions' ? 'selected' : ''}>Connexions</option></select></label>
      <label class="champ champ-en-ligne"><span>Chantier</span><select name="chantier"><option value="">Tous</option>${options(chantiers, f.chantier)}</select></label>
      <label class="champ champ-en-ligne"><span>Personne</span><select name="utilisateur"><option value="">Toutes</option>${options(utilisateurs, f.utilisateur)}</select></label>
      <button class="btn btn-fantome" id="btn-export" type="button">${icone('telecharger', 18)}Exporter</button>
    </form>

    <ol class="chronologie carte">
      ${affichees.map((j) => {
        const a = ACTIONS[j.action] || ACTIONS.modification;
        return `
        <li>
          <span class="chrono-point chrono-${a.classe}">${icone(a.icone, 15)}</span>
          <div class="element-texte">
            <strong>${esc(j.description || a.texte)}</strong>
            <span class="meta">${esc(a.texte)} · ${esc(NOMS[j.collection] || j.collection)} · ${esc(j.utilisateurNom)}${j.chantierId ? ` · ${esc(nomChantier(j.chantierId))}` : ''}</span>
          </div>
          <time class="meta" datetime="${esc(j.date)}">${dateHeureFr(j.date)}</time>
        </li>`;
      }).join('') || `<li>${etatVide('historique', 'Historique vide', 'Chaque saisie ou modification apparaîtra ici automatiquement.')}</li>`}
    </ol>
    ${lignes.length > affichees.length ? `<p class="aide">${lignes.length - affichees.length} ligne(s) plus anciennes : utilisez l'export.</p>` : ''}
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
      { titre: 'Action', valeur: (j) => (ACTIONS[j.action] || {}).texte || j.action },
      { titre: 'Type', valeur: (j) => NOMS[j.collection] || j.collection },
      { titre: 'Chantier', valeur: (j) => nomChantier(j.chantierId) },
      { titre: 'Description', valeur: (j) => j.description },
    ], lignes);
  });
}
