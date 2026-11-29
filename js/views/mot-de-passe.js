/**
 * views/mot-de-passe.js — Changement de mot de passe obligatoire.
 *
 * Affiché juste après la connexion quand le compte a un mot de passe TEMPORAIRE
 * (nouveau compte ou mot de passe réinitialisé). L'utilisateur choisit alors
 * un mot de passe personnel que personne d'autre ne connaît.
 */

import * as auth from '../auth.js';
import { icone } from '../icones.js';
import { esc, toast } from '../utils.js';

export function afficher(conteneur, _params, surFin) {
  const u = auth.utilisateurCourant();
  conteneur.innerHTML = `
    <section class="ecran-centre">
      <form class="carte carte-etroite formulaire" id="form-mdp" novalidate>
        <div class="icone-ronde">${icone('cle', 26)}</div>
        <h2>Choisissez votre mot de passe</h2>
        <p class="aide">Bonjour ${esc(u.nom)}. Votre mot de passe actuel est temporaire.
          Choisissez-en un personnel : au moins 10 caractères, avec majuscules, minuscules, chiffres et symbole.</p>
        <label class="champ"><span>Nouveau mot de passe</span><input type="password" name="nouveau" autocomplete="new-password" required></label>
        <label class="champ"><span>Confirmer le mot de passe</span><input type="password" name="confirmation" autocomplete="new-password" required></label>
        <p class="message-erreur" id="erreur-mdp" role="alert" hidden></p>
        <button class="btn btn-primaire btn-bloc" type="submit">Enregistrer et continuer</button>
        <button class="btn btn-fantome btn-bloc" type="button" id="btn-quitter">Se déconnecter</button>
      </form>
    </section>`;

  const form = conteneur.querySelector('#form-mdp');
  const erreur = conteneur.querySelector('#erreur-mdp');
  form.nouveau.focus();

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    erreur.hidden = true;
    if (form.nouveau.value !== form.confirmation.value) {
      erreur.textContent = 'Les deux mots de passe ne sont pas identiques.';
      erreur.hidden = false;
      return;
    }
    try {
      await auth.changerMotDePasse('', form.nouveau.value, { force: true });
      toast('Mot de passe enregistré');
      surFin();
    } catch (err) {
      erreur.textContent = err.message;
      erreur.hidden = false;
    }
  });

  conteneur.querySelector('#btn-quitter').addEventListener('click', async () => {
    await auth.deconnecter();
    location.hash = '#/';
    location.reload();
  });
}
