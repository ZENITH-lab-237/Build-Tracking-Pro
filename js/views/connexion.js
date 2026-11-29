/**
 * views/connexion.js — Écran de connexion (version prototype).
 *
 * Pour les tests chez SCCP, on choisit simplement un profil de démonstration.
 * Dans la vraie version : e-mail/téléphone + mot de passe via Firebase Authentication,
 * comptes créés uniquement par l'administrateur.
 */

import * as store from '../store.js';
import * as auth from '../auth.js';
import { esc, toast, $$ } from '../utils.js';

export async function afficher(conteneur, _params, surConnexion) {
  const utilisateurs = await store.lister('utilisateurs');

  conteneur.innerHTML = `
    <section class="connexion">
      <div class="connexion-logo" aria-hidden="true">⛑️</div>
      <h1>Build Tracking Pro</h1>
      <p class="sous-titre">Gestion de chantiers — budget, achats, stocks, rapports</p>

      <div class="carte avertissement">
        <strong>Prototype de démonstration.</strong> Toutes les données sont fictives.
        Choisissez un profil pour voir l'application avec les droits de ce rôle.
      </div>

      <div class="liste-profils">
        ${utilisateurs.map((u) => `
          <button class="profil" data-id="${esc(u.id)}" type="button">
            <span class="profil-icone" aria-hidden="true">${auth.ROLES[u.role]?.icone || '👤'}</span>
            <span class="profil-texte">
              <strong>${esc(u.nom)}</strong>
              <small>${esc(auth.ROLES[u.role]?.libelle || u.role)}</small>
            </span>
          </button>`).join('')}
      </div>
    </section>`;

  // Un toucher sur un profil = connexion
  $$('.profil', conteneur).forEach((bouton) => {
    bouton.addEventListener('click', async () => {
      try {
        const u = await auth.connecter(bouton.dataset.id);
        toast(`Bienvenue, ${u.nom}`);
        surConnexion(u);
      } catch (err) {
        toast(err.message, 'erreur');
      }
    });
  });
}
