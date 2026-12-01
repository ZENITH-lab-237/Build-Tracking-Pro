/**
 * views/double-auth.js — Double authentification (code à 6 chiffres).
 *
 * OBLIGATOIRE pour les comptes techniques (concepteurs, maintenance) ; AU CHOIX pour les autres
 * comptes, qui l'activent dans « Mon compte » (adresse #/parametres/double-auth).
 * Affiché juste après le mot de passe (et à chaque reprise de session) tant que la session
 * serveur n'a pas le niveau "aal2". Deux cas :
 *   1. PREMIÈRE FOIS : le concepteur scanne le QR code avec une application d'authentification
 *      (Google Authenticator, Microsoft Authenticator, 2FAS...) puis saisit le premier code ;
 *   2. ENSUITE : il saisit simplement le code à 6 chiffres affiché par l'application.
 *
 * Après 5 codes faux, on déconnecte (il faut ressaisir le mot de passe).
 * Téléphone perdu : un AUTRE concepteur réinitialise la double authentification depuis
 * l'espace concepteurs (section « Sécurité »).
 */

import * as auth from '../auth.js';
import * as serveur from '../serveur.js';
import { icone } from '../icones.js';
import { esc, toast } from '../utils.js';
import { allerA } from '../app.js';

const MAX_ESSAIS = 5;

export async function afficher(conteneur, _params, surFin) {
  const u = auth.utilisateurCourant();
  // Ouvert depuis « Mon compte » (activation volontaire) : retour à « Mon compte » à la fin
  const activationVolontaire = !surFin;
  if (activationVolontaire) surFin = () => allerA('#/parametres');
  conteneur.innerHTML = '<p class="chargement"><span class="roue"></span>Préparation de la vérification…</p>';

  // Quelle situation : application déjà configurée, ou première configuration ?
  let facteur = null;
  let nouveau = null;
  try {
    facteur = await serveur.facteurConfigure();
    if (!facteur) nouveau = await serveur.preparerDoubleAuth();
  } catch (err) {
    conteneur.innerHTML = `
      <section class="ecran-centre"><div class="carte carte-etroite formulaire">
        <div class="icone-ronde">${icone('horsLigne', 26)}</div>
        <h2>Connexion au serveur nécessaire</h2>
        <p class="aide">${esc(err.message)}. L'espace concepteurs n'est accessible qu'en ligne.</p>
        <button class="btn btn-primaire btn-bloc" type="button" id="btn-reessayer">Réessayer</button>
        <button class="btn btn-fantome btn-bloc" type="button" id="btn-quitter">Se déconnecter</button>
      </div></section>`;
    conteneur.querySelector('#btn-reessayer').addEventListener('click', () => afficher(conteneur, _params, surFin));
    conteneur.querySelector('#btn-quitter').addEventListener('click', quitter);
    return;
  }

  conteneur.innerHTML = `
    <section class="ecran-centre">
      <form class="carte carte-etroite formulaire double-auth" id="form-code" novalidate>
        <div class="icone-ronde">${icone('bouclier', 26)}</div>
        <h2>${nouveau ? 'Activez la double authentification' : 'Code de vérification'}</h2>
        ${nouveau ? `
          <p class="aide">Bonjour ${esc(u.nom)}. ${activationVolontaire ? 'Votre compte sera protégé' : 'Ce compte est protégé'} par un second code, en plus du mot de passe :
            même avec votre mot de passe, personne ne pourra se connecter sans votre téléphone.</p>
          <ol class="etapes-mfa">
            <li>Installez une application d'authentification sur votre téléphone
              (<strong>Google Authenticator</strong>, <strong>Microsoft Authenticator</strong> ou 2FAS).</li>
            <li>Dans l'application : « Ajouter » → « Scanner un QR code », puis visez ce code :</li>
          </ol>
          <div class="qr-mfa"><img src="${esc(nouveau.qr)}" alt="QR code de configuration" width="180" height="180"></div>
          <details class="secret-mfa">
            <summary>Impossible de scanner ? Saisir la clé à la main</summary>
            <code id="secret-mfa">${esc(nouveau.secret.replace(/(.{4})/g, '$1 ').trim())}</code>
            <button type="button" class="btn btn-fantome btn-petit" id="btn-copier">${icone('copier', 16)}Copier la clé</button>
          </details>
          <p class="aide">3. Saisissez le code à 6 chiffres affiché par l'application :</p>`
        : `<p class="aide">Ouvrez votre application d'authentification et saisissez le code à 6 chiffres de <strong>Build Tracking Pro</strong>.</p>`}

        <label class="champ"><span>Code à 6 chiffres</span>
          <input name="code" class="saisie-otp" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]*" maxlength="7" required placeholder="000000">
        </label>
        <p class="message-erreur" id="erreur-code" role="alert" hidden></p>
        <button class="btn btn-primaire btn-bloc" type="submit" id="btn-valider">${nouveau ? 'Activer et continuer' : 'Vérifier'}</button>
        <button class="btn btn-fantome btn-bloc" type="button" id="btn-quitter">${activationVolontaire ? 'Annuler' : 'Se déconnecter'}</button>
        <p class="aide aide-centre">${icone('info', 14)} Téléphone perdu ? ${u.role === 'concepteur' ? 'Un autre concepteur' : 'Le support Build Tracking Pro'} peut réinitialiser votre double authentification.</p>
      </form>
    </section>`;

  const form = conteneur.querySelector('#form-code');
  const erreur = conteneur.querySelector('#erreur-code');
  const bouton = conteneur.querySelector('#btn-valider');
  const champ = form.code;
  champ.focus();
  let essais = 0;

  // Copier la clé secrète (saisie manuelle dans l'application)
  conteneur.querySelector('#btn-copier')?.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(nouveau.secret); toast('Clé copiée'); } catch { toast('Copie impossible : recopiez la clé', 'info'); }
  });

  // Validation automatique dès que les 6 chiffres sont saisis
  champ.addEventListener('input', () => {
    champ.value = champ.value.replace(/[^0-9]/g, '').slice(0, 6);
    if (champ.value.length === 6) form.requestSubmit();
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (bouton.disabled) return;
    erreur.hidden = true;
    if (!/^\d{6}$/.test(champ.value)) {
      erreur.textContent = 'Le code contient 6 chiffres.';
      erreur.hidden = false;
      return;
    }
    bouton.disabled = true;
    bouton.innerHTML = '<span class="roue"></span>Vérification…';
    try {
      await serveur.verifierCode(facteur?.id || nouveau.id, champ.value);
      toast(nouveau ? 'Double authentification activée' : 'Identité vérifiée');
      surFin();
    } catch (err) {
      // Seuls les codes FAUX comptent (pas les problèmes de réseau)
      if (!err.reseau) essais += 1;
      if (essais >= MAX_ESSAIS) {
        toast('Trop de codes incorrects : reconnectez-vous.', 'erreur');
        await quitter();
        return;
      }
      erreur.textContent = `${err.message} (${MAX_ESSAIS - essais} essai(s) restant(s))`;
      erreur.hidden = false;
      form.classList.remove('secoue');
      void form.offsetWidth; // relance l'animation
      form.classList.add('secoue');
      champ.value = '';
      champ.focus();
      bouton.disabled = false;
      bouton.textContent = nouveau ? 'Activer et continuer' : 'Vérifier';
    }
  });

  conteneur.querySelector('#btn-quitter').addEventListener('click', () => (activationVolontaire ? allerA('#/parametres') : quitter()));
}

/** Déconnexion complète (appareil + serveur) et retour à l'écran de connexion */
async function quitter() {
  await auth.deconnecter();
  location.hash = '#/';
  location.reload();
}
