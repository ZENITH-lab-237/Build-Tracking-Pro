/**
 * views/parametres.js — Menu "Plus" : profil, synchronisation, outils de démonstration.
 */

import * as auth from '../auth.js';
import { nombreEnAttente, synchroniser, simulerHorsLigne, simulationActive, estEnLigne } from '../sync.js';
import { chargerDonneesDemo } from '../seed.js';
import { esc, toast } from '../utils.js';
import { rafraichir, allerA } from '../app.js';

const VERSION_APP = '0.1.0 (prototype)';

export async function afficher(conteneur) {
  const u = auth.utilisateurCourant();
  const attente = await nombreEnAttente();

  conteneur.innerHTML = `
    <h1>☰ Plus</h1>

    <div class="carte">
      <h2>${auth.ROLES[u.role].icone} ${esc(u.nom)}</h2>
      <p>${esc(auth.ROLES[u.role].libelle)}</p>
      <button class="btn btn-danger" id="btn-deconnexion" type="button">🚪 Se déconnecter</button>
    </div>

    <nav class="carte liens-menu" aria-label="Autres écrans">
      <a href="#/chantiers">🏗️ Chantiers</a>
      <a href="#/stocks">📦 Stock</a>
      <a href="#/rapports">📝 Rapports journaliers</a>
      ${auth.peut('voirHistorique') ? '<a href="#/historique">🕘 Historique des modifications</a>' : ''}
    </nav>

    <div class="carte">
      <h2>🔄 Synchronisation</h2>
      <p>Réseau : <strong>${estEnLigne() ? '✅ connecté' : '📴 hors ligne'}</strong></p>
      <p>Saisies en attente d'envoi : <strong>${attente}</strong></p>
      <button class="btn btn-secondaire" id="btn-sync" type="button">Synchroniser maintenant</button>
      <label class="case">
        <input type="checkbox" id="simul-hors-ligne" ${simulationActive() ? 'checked' : ''}>
        Simuler l'absence de réseau (pour les démonstrations et tests)
      </label>
      <p class="aide">Toutes les saisies sont d'abord gardées sur ce téléphone, puis envoyées dès que le réseau revient.</p>
    </div>

    <div class="carte">
      <h2>🧪 Démonstration</h2>
      <p class="aide">Remet les données fictives de départ. Toutes les saisies faites sur ce téléphone seront effacées.</p>
      <button class="btn btn-danger" id="btn-reset" type="button">♻️ Réinitialiser les données de démo</button>
    </div>

    <div class="carte">
      <h2>ℹ️ À propos</h2>
      <p>Build Tracking Pro (anciennement AGENTA BTP) — version ${VERSION_APP}</p>
      <p class="aide">Prototype : données stockées uniquement sur cet appareil, aucune donnée réelle.
        Pour l'installer : menu du navigateur → « Ajouter à l'écran d'accueil ».</p>
    </div>
  `;

  conteneur.querySelector('#btn-deconnexion').addEventListener('click', () => {
    auth.deconnecter();
    allerA('#/');
  });

  conteneur.querySelector('#btn-sync').addEventListener('click', async () => {
    if (!estEnLigne()) { toast('Pas de réseau : envoi impossible pour le moment', 'info'); return; }
    await synchroniser();
    toast('Synchronisation terminée');
    rafraichir();
  });

  conteneur.querySelector('#simul-hors-ligne').addEventListener('change', (e) => {
    simulerHorsLigne(e.target.checked);
    toast(e.target.checked ? 'Mode hors ligne simulé' : 'Réseau rétabli', 'info');
    setTimeout(rafraichir, 300);
  });

  conteneur.querySelector('#btn-reset').addEventListener('click', async () => {
    if (!confirm('Effacer toutes les saisies et recharger les données de démonstration ?')) return;
    await chargerDonneesDemo();
    auth.deconnecter();
    toast('Données de démonstration rechargées');
    allerA('#/');
  });
}
