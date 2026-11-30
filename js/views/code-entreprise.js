/**
 * views/code-entreprise.js — Premier écran : saisie du code de l'entreprise.
 *
 * Le code identifie l'entreprise cliente dont on ouvre les données.
 * Il est donné par l'entreprise (ou par le vendeur) et n'est demandé qu'UNE fois :
 * il est ensuite mémorisé automatiquement sur l'appareil.
 */

import * as plateforme from '../plateforme.js';
import { icone } from '../icones.js';
import { entrepriseExiste } from '../serveur.js';
import { initialiserBase } from '../db.js';
import { ENTREPRISE_DEFAUT } from '../seed.js';

export function afficher(conteneur, _params, surCodeValide) {
  conteneur.innerHTML = `
    <section class="connexion">
      <div class="connexion-marque">
        <div class="connexion-logo"><img src="icons/icon.svg" alt="" width="48" height="48"><div><strong>Build Tracking Pro</strong><span>Gestion de chantiers BTP</span></div></div>
        <div class="connexion-accroche">
          <h1>Bienvenue</h1>
          <p>Budget, achats, stocks et rapports de chantier, sur le terrain comme au bureau. Fonctionne même sans réseau.</p>
        </div>
      </div>

      <div class="connexion-panneau">
        <form class="connexion-form" id="form-code" novalidate>
          <div class="icone-ronde">${icone('entreprise', 26)}</div>
          <h2>Code entreprise</h2>
          <p class="aide">Saisissez le code de votre entreprise. Il vous est communiqué par votre direction.
            Il ne sera demandé qu'une seule fois sur cet appareil.</p>

          <label class="champ">
            <span>Code entreprise</span>
            <span class="champ-icone">${icone('cle', 18)}
              <input name="code" required maxlength="20" autocomplete="organization" autocapitalize="characters"
                     spellcheck="false" placeholder="ex. DEMO" class="saisie-code">
            </span>
          </label>

          <p class="message-erreur" id="erreur-code" role="alert" hidden></p>
          <button class="btn btn-primaire btn-bloc" type="submit">Continuer</button>

          <div class="connexion-note">
            ${icone('info', 16)}
            <span>Pour la démonstration, utilisez le code <strong>DEMO</strong>.</span>
          </div>
        </form>
      </div>
    </section>`;

  const form = conteneur.querySelector('#form-code');
  const erreur = conteneur.querySelector('#erreur-code');
  form.code.focus();
  // Le code s'affiche toujours en majuscules pendant la saisie
  form.code.addEventListener('input', () => { form.code.value = form.code.value.toUpperCase(); });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    erreur.hidden = true;
    const code = plateforme.normaliserCode(form.code.value);
    const bouton = form.querySelector('[type=submit]');
    let entreprise = plateforme.codeValide(code) ? await plateforme.trouverEntreprise(code) : null;

    // Code inconnu sur cet appareil : on interroge le serveur (entreprise créée depuis un autre appareil)
    if (!entreprise && plateforme.codeValide(code)) {
      bouton.disabled = true;
      bouton.innerHTML = '<span class="roue"></span>Vérification…';
      const distante = await entrepriseExiste(code);
      bouton.disabled = false;
      bouton.textContent = 'Continuer';
      if (distante?.erreur) {
        erreur.textContent = distante.erreur;
        erreur.hidden = false;
        return;
      }
      if (distante === null && !navigator.onLine) {
        erreur.textContent = 'Pas de réseau : la première utilisation d\'un nouveau code demande une connexion internet.';
        erreur.hidden = false;
        return;
      }
      if (distante) {
        // L'entreprise est recopiée sur l'appareil (nom, sigle) ; les comptes viendront à la connexion
        // type "plateforme" = espace des concepteurs (code spécial), sinon entreprise cliente
        const concepteurs = distante.type === 'plateforme';
        entreprise = { code, raisonSociale: distante.sigle, sigle: distante.sigle, type: distante.type || 'client', actif: true, demo: false, creeLe: new Date().toISOString() };
        await plateforme.enregistrerEntreprise(entreprise);
        await initialiserBase(code, { parametres: [{
          ...ENTREPRISE_DEFAUT, raisonSociale: distante.sigle, sigle: distante.sigle, logo: '',
          slogan: concepteurs ? 'Espace des concepteurs' : '', couleur: concepteurs ? '#5f3dc4' : ENTREPRISE_DEFAUT.couleur,
        }] });
      }
    }

    if (!entreprise) {
      erreur.textContent = 'Code entreprise inconnu. Vérifiez-le auprès de votre direction.';
      erreur.hidden = false;
      form.code.select();
      return;
    }
    plateforme.memoriserCode(code); // sauvegarde automatique : plus besoin de le retaper
    surCodeValide(code);
  });
}
