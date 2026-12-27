/**
 * views/connexion.js — Écran de connexion (identifiant + mot de passe).
 *
 * - Les comptes sont créés par la direction ou l'équipe de maintenance (pas d'inscription libre).
 * - L'identifiant peut être mémorisé sur le téléphone (jamais le mot de passe).
 * - La vérification du mot de passe est faite dans js/auth.js.
 * - « Mot de passe oublié ? » (démonstration seulement, provisoire) : nouveau mot de passe avec le code de secours.
 */

import * as auth from '../auth.js';
import { entreprise, logoHtml } from '../entreprise.js';
import { icone } from '../icones.js';
import { esc, toast } from '../utils.js';
import { codeCourant } from '../plateforme.js';
import { changerEntreprise } from '../app.js';
import { formulaire } from '../ui.js';
import { codeSecoursPermis } from '../serveur.js';

// Identifiant mémorisé : propre à chaque entreprise
const cleIdentifiant = () => `btp_dernier_identifiant_${codeCourant()}`;

/** Illustration : immeuble en construction et grue (dessin SVG, sans fichier externe) */
const ILLUSTRATION = `
  <svg class="connexion-dessin" viewBox="0 0 420 300" aria-hidden="true">
    <defs>
      <linearGradient id="ciel" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="rgba(255,255,255,.10)"/><stop offset="1" stop-color="rgba(255,255,255,0)"/></linearGradient>
    </defs>
    <rect x="0" y="0" width="420" height="300" fill="url(#ciel)"/>
    <!-- Grue -->
    <g stroke="currentColor" stroke-width="3" fill="none" opacity=".9">
      <path d="M96 270V48M110 270V48M96 70l14-14M96 100l14-14M96 130l14-14M96 160l14-14M96 190l14-14M96 220l14-14M96 250l14-14"/>
      <path d="M60 48h300M110 48l40-26M150 22v26M150 22l-90 26M150 22l210 26"/>
      <path d="M300 48v70"/>
    </g>
    <rect x="286" y="118" width="28" height="18" rx="2" fill="var(--accent)"/>
    <rect x="56" y="48" width="30" height="26" rx="2" fill="currentColor" opacity=".55"/>
    <!-- Immeuble -->
    <g fill="currentColor">
      <rect x="170" y="150" width="190" height="120" opacity=".18"/>
      <rect x="170" y="150" width="190" height="8" opacity=".7"/>
      <rect x="170" y="190" width="190" height="8" opacity=".7"/>
      <rect x="170" y="230" width="190" height="8" opacity=".7"/>
      <rect x="170" y="150" width="8" height="120" opacity=".7"/>
      <rect x="230" y="150" width="8" height="120" opacity=".7"/>
      <rect x="290" y="150" width="8" height="120" opacity=".7"/>
      <rect x="352" y="150" width="8" height="120" opacity=".7"/>
    </g>
    <g fill="var(--accent)">
      <rect x="186" y="204" width="34" height="20" rx="2"/>
      <rect x="246" y="244" width="34" height="20" rx="2" opacity=".8"/>
      <rect x="306" y="164" width="34" height="20" rx="2" opacity=".65"/>
    </g>
    <path d="M20 270h390" stroke="currentColor" stroke-width="3" opacity=".6"/>
  </svg>`;

/** Fenêtre « Mot de passe oublié ». Renvoie les valeurs saisies une fois le changement accepté, sinon null. */
function demanderNouveauMotDePasse(identifiant) {
  return formulaire({
    titre: 'Mot de passe oublié',
    ok: 'Enregistrer',
    html: `
      <p class="aide">Choisissez un nouveau mot de passe avec le <strong>code de secours</strong> de la démonstration
        (8 chiffres, à la dernière page du document des identifiants).</p>
      <label class="champ"><span>Identifiant</span>
        <input name="identifiant" autocomplete="username" autocapitalize="none" spellcheck="false" required value="${esc(identifiant)}" placeholder="ex. dg"></label>
      <label class="champ"><span>Code de secours</span>
        <input name="code" inputmode="numeric" autocomplete="off" maxlength="12" required placeholder="0000 0000"></label>
      <label class="champ"><span>Nouveau mot de passe</span><input type="password" name="nouveau" autocomplete="new-password" required></label>
      <label class="champ"><span>Confirmer le nouveau mot de passe</span><input type="password" name="confirmation" autocomplete="new-password" required></label>
      <label class="case"><input type="checkbox" name="montrer"><span>Afficher ce que j'écris</span></label>
      <p class="aide">Au moins 10 caractères, avec majuscules, minuscules, chiffres et un symbole.</p>`,
    valider: async (v) => {
      if (v.nouveau !== v.confirmation) return 'Les deux mots de passe ne sont pas identiques.';
      try { await auth.reinitialiserAvecCodeSecours(v.identifiant, v.code, v.nouveau); return ''; } catch (err) { return err.message; }
    },
    apresOuverture: (dlg) => {
      const f = dlg.querySelector('form');
      if (identifiant) f.code.focus();
      f.montrer.addEventListener('change', () => {
        for (const champ of [f.nouveau, f.confirmation]) champ.type = f.montrer.checked ? 'text' : 'password';
      });
    },
  });
}

export function afficher(conteneur, _params, surConnexion) {
  const ent = entreprise();
  const memorise = localStorage.getItem(cleIdentifiant()) || '';
  // Identifiant proposé après « Utiliser mon mot de passe » sur l'écran verrouillé (v0.12)
  const propose = sessionStorage.getItem('btp_identifiant_propose') || '';
  sessionStorage.removeItem('btp_identifiant_propose');
  const secours = codeSecoursPermis();

  conteneur.innerHTML = `
    <section class="connexion">
      <div class="connexion-marque">
        <div class="connexion-logo">${logoHtml(48)}<div><strong>${esc(ent.raisonSociale)}</strong><span>${esc(ent.slogan || '')}</span></div></div>
        ${ILLUSTRATION}
        <div class="connexion-accroche">
          <!-- Logo de l'application (logo/logo-symbole.svg), distinct du logo de l'entreprise ci-dessus -->
          <img class="connexion-symbole" src="icons/icon.svg" alt="" width="56" height="56">
          <h1>Build Tracking Pro</h1>
          <p>Budget, achats, stocks et rapports de chantier, sur le terrain comme au bureau. Fonctionne même sans réseau.</p>
        </div>
      </div>

      <div class="connexion-panneau">
        <form class="connexion-form" id="form-connexion" novalidate>
          <div class="code-actuel">
            ${icone('entreprise', 16)}<span>Entreprise <strong>${esc(ent.sigle)}</strong> · code <code>${esc(codeCourant())}</code></span>
            <button type="button" class="btn-lien" id="btn-changer-entreprise">Changer</button>
          </div>
          <h2>Connexion</h2>
          <p class="aide">Utilisez l'identifiant et le mot de passe qui vous ont été remis.</p>

          <label class="champ">
            <span>Identifiant</span>
            <span class="champ-icone">${icone('utilisateur', 18)}
              <input name="identifiant" autocomplete="username" autocapitalize="none" spellcheck="false"
                     required value="${esc(propose || memorise)}" placeholder="ex. chef.nkoulou">
            </span>
          </label>

          <label class="champ">
            <span>Mot de passe</span>
            <span class="champ-icone">${icone('cadenas', 18)}
              <input name="motDePasse" type="password" autocomplete="current-password" required>
              <button type="button" class="btn-icone" id="voir-mdp" aria-label="Afficher le mot de passe">${icone('oeil', 18)}</button>
            </span>
          </label>
          ${secours ? '<button type="button" class="btn-lien connexion-oubli" id="btn-mdp-oublie">Mot de passe oublié ?</button>' : ''}

          <label class="case">
            <input type="checkbox" name="memoriser" ${memorise ? 'checked' : ''}>
            <span>Mémoriser mon identifiant sur cet appareil</span>
          </label>

          <p class="message-erreur" id="erreur-connexion" role="alert" hidden></p>

          <button class="btn btn-primaire btn-bloc" type="submit" id="btn-connexion">Se connecter</button>

          <div class="connexion-note">
            ${icone('info', 16)}
            <span>${secours ? 'Démonstration : toutes les données sont fictives.'
              : 'Mot de passe oublié ? Demandez une réinitialisation à la direction ou au support technique.'}</span>
          </div>
        </form>
      </div>
    </section>`;

  // Changer d'entreprise : on oublie le code mémorisé et on revient à l'écran du code
  conteneur.querySelector('#btn-changer-entreprise').addEventListener('click', () => changerEntreprise());

  const form = conteneur.querySelector('#form-connexion');
  const champMdp = form.motDePasse;
  const zoneErreur = conteneur.querySelector('#erreur-connexion');
  const bouton = conteneur.querySelector('#btn-connexion');

  // Si l'identifiant est mémorisé, on place directement le curseur sur le mot de passe
  (memorise || propose ? champMdp : form.identifiant).focus();

  // Afficher / masquer le mot de passe
  const voir = conteneur.querySelector('#voir-mdp');
  voir.addEventListener('click', () => {
    const visible = champMdp.type === 'text';
    champMdp.type = visible ? 'password' : 'text';
    voir.innerHTML = icone(visible ? 'oeil' : 'oeilBarre', 18);
    voir.setAttribute('aria-label', visible ? 'Afficher le mot de passe' : 'Masquer le mot de passe');
  });

  // Mot de passe oublié : nouveau mot de passe avec le code de secours, puis connexion directe
  conteneur.querySelector('#btn-mdp-oublie')?.addEventListener('click', async () => {
    const v = await demanderNouveauMotDePasse(form.identifiant.value.trim());
    if (!v) return;
    toast('Nouveau mot de passe enregistré');
    form.identifiant.value = v.identifiant.trim();
    champMdp.value = v.nouveau;
    form.requestSubmit();
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    zoneErreur.hidden = true;
    const identifiant = form.identifiant.value.trim();
    if (!identifiant || !champMdp.value) {
      zoneErreur.textContent = 'Saisissez votre identifiant et votre mot de passe.';
      zoneErreur.hidden = false;
      return;
    }

    bouton.disabled = true;
    bouton.innerHTML = '<span class="roue"></span>Vérification…';
    try {
      const u = await auth.connecter(identifiant, champMdp.value);
      if (form.memoriser.checked) localStorage.setItem(cleIdentifiant(), identifiant.toLowerCase());
      else localStorage.removeItem(cleIdentifiant());
      surConnexion(u);
    } catch (err) {
      zoneErreur.textContent = err.message;
      zoneErreur.hidden = false;
      champMdp.value = '';
      champMdp.focus();
    } finally {
      bouton.disabled = false;
      bouton.textContent = 'Se connecter';
    }
  });
}
