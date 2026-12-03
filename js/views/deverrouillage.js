/**
 * views/deverrouillage.js — Écran « Application verrouillée » (connexion rapide, v0.12).
 *
 * S'affiche à la place de l'écran de connexion quand la personne a choisi une méthode rapide
 * (PIN, empreinte / visage, code de l'application d'authentification) et que sa session est
 * verrouillée (30 minutes sans activité, ou réouverture de l'application).
 * « Utiliser mon mot de passe » abandonne la session verrouillée et revient à la connexion normale.
 */
import * as auth from '../auth.js';
import { methodeActive, METHODES } from '../deverrouillage.js';
import { entreprise, logoHtml } from '../entreprise.js';
import { icone } from '../icones.js';
import { esc, initiales } from '../utils.js';
import { codeCourant } from '../plateforme.js';

export function afficher(conteneur, _params, surDeverrouillage) {
  const u = auth.compteVerrouille();
  const ent = entreprise();
  const methode = methodeActive(u);
  const champ = methode === 'pin'
    ? `<label class="champ"><span>Code PIN</span>
         <input name="valeur" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="off"
                class="champ-pin" required aria-describedby="aide-deverrouillage"></label>`
    : methode === 'code'
      ? `<label class="champ"><span>Code à 6 chiffres de votre application d'authentification</span>
           <input name="valeur" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="one-time-code"
                  class="champ-pin" required aria-describedby="aide-deverrouillage"></label>`
      : '';

  conteneur.innerHTML = `
    <section class="connexion">
      <div class="connexion-marque">
        <div class="connexion-logo">${logoHtml(48)}<div><strong>${esc(ent.raisonSociale)}</strong><span>${esc(ent.slogan || '')}</span></div></div>
        <div class="connexion-accroche">
          <img class="connexion-symbole" src="icons/icon.svg" alt="" width="56" height="56">
          <h1>Build Tracking Pro</h1>
          <p>Application verrouillée : vos données restent protégées sur cet appareil.</p>
        </div>
      </div>
      <div class="connexion-panneau">
        <form class="connexion-form" id="form-deverrouillage" novalidate>
          <div class="deverrouillage-personne">
            <span class="avatar">${esc(initiales(u.nom || u.identifiant))}</span>
            <div><h2>Bonjour, ${esc(u.nom || u.identifiant)}</h2>
              <p class="aide">${icone('cadenas', 14)} Application verrouillée · ${esc(METHODES[methode] || '')}</p></div>
          </div>
          <p class="aide" id="aide-deverrouillage">${methode === 'pin' ? 'Saisissez votre code PIN.'
            : methode === 'biometrie' ? 'Touchez le bouton puis posez votre doigt sur le capteur (ou regardez l\'écran).'
              : 'Ouvrez votre application d\'authentification et saisissez le code affiché.'}</p>
          ${champ}
          <p class="message-erreur" id="erreur-deverrouillage" role="alert" hidden></p>
          <button class="btn btn-primaire btn-bloc" type="submit" id="btn-deverrouiller">
            ${methode === 'biometrie' ? `${icone('bouclier', 18)}Utiliser mon empreinte ou mon visage` : 'Déverrouiller'}</button>
          <div class="deverrouillage-liens">
            <button type="button" class="btn-lien" id="btn-mot-de-passe">Utiliser mon mot de passe</button>
            <button type="button" class="btn-lien" id="btn-autre-compte">Changer de compte</button>
          </div>
          <p class="aide">Entreprise ${esc(ent.sigle)} · code ${esc(codeCourant())}</p>
        </form>
      </div>
    </section>`;

  const form = conteneur.querySelector('#form-deverrouillage');
  const erreur = conteneur.querySelector('#erreur-deverrouillage');
  const bouton = conteneur.querySelector('#btn-deverrouiller');
  const texteBouton = bouton.innerHTML;
  form.valeur?.focus();

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    erreur.hidden = true;
    const valeur = form.valeur?.value.trim() || '';
    if (form.valeur && !/^\d{4,6}$/.test(valeur)) {
      erreur.textContent = methode === 'pin' ? 'Saisissez votre code PIN (4 à 6 chiffres).' : 'Saisissez le code à 6 chiffres.';
      erreur.hidden = false;
      return;
    }
    bouton.disabled = true;
    bouton.innerHTML = '<span class="roue"></span>Vérification…';
    try {
      surDeverrouillage(await auth.deverrouiller(valeur));
    } catch (err) {
      erreur.textContent = err.message;
      erreur.hidden = false;
      if (form.valeur) { form.valeur.value = ''; form.valeur.focus(); }
      // Méthode épuisée (trop d'erreurs) : retour à la connexion par mot de passe
      if (!auth.compteVerrouille()) setTimeout(() => surDeverrouillage(null), 2500);
    } finally {
      bouton.disabled = false;
      bouton.innerHTML = texteBouton;
    }
  });

  // Mot de passe : la session verrouillée est abandonnée, l'identifiant est proposé à l'écran de connexion
  const abandonner = async (proposerIdentifiant) => {
    if (proposerIdentifiant) sessionStorage.setItem('btp_identifiant_propose', u.identifiant);
    await auth.deconnecter();
    surDeverrouillage(null);
  };
  conteneur.querySelector('#btn-mot-de-passe').addEventListener('click', () => abandonner(true));
  conteneur.querySelector('#btn-autre-compte').addEventListener('click', () => abandonner(false));
}
