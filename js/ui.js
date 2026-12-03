/**
 * ui.js — Fenêtres de dialogue intégrées à l'application.
 *
 * Elles remplacent les fenêtres du navigateur (alert / confirm / prompt), qui sont
 * peu lisibles sur téléphone, ne peuvent pas être mises en forme et sont parfois bloquées.
 *
 * Trois fonctions :
 *   confirmer('Supprimer ?')                    -> true / false
 *   formulaire({ titre, html, ... })             -> objet des valeurs saisies, ou null si annulé
 *   information({ titre, html })                 -> attend que l'utilisateur ferme
 *
 * Toutes renvoient une promesse : on les utilise avec "await".
 */

import { esc } from './utils.js';
import { icone } from './icones.js';

/**
 * Ouvre une fenêtre contenant un formulaire.
 *   titre    : texte du titre
 *   html     : champs du formulaire (HTML ; échapper les valeurs avec esc())
 *   ok       : texte du bouton principal
 *   annuler  : texte du bouton secondaire (false pour ne pas l'afficher)
 *   danger   : bouton principal rouge (actions irréversibles)
 *   valider  : fonction(valeurs) facultative ; si elle renvoie un texte, il est affiché
 *              comme erreur et la fenêtre reste ouverte. Elle peut être asynchrone.
 *   apresOuverture : fonction(dialogue) facultative, pour brancher des événements
 */
export function formulaire({ titre, html, ok = 'Valider', annuler = 'Annuler', danger = false, valider, apresOuverture }) {
  return new Promise((resolve) => {
    const dlg = document.createElement('dialog');
    dlg.className = 'dialogue';
    dlg.innerHTML = `
      <form class="dialogue-boite" novalidate>
        <header class="dialogue-entete">
          <h2>${esc(titre)}</h2>
          <button type="button" class="btn-icone" data-fermer aria-label="Fermer">${icone('fermer')}</button>
        </header>
        <div class="dialogue-corps">${html}</div>
        <p class="dialogue-erreur" role="alert" hidden></p>
        <footer class="dialogue-pied">
          ${annuler === false ? '' : `<button type="button" class="btn btn-fantome" data-fermer>${esc(annuler)}</button>`}
          <button type="submit" class="btn ${danger ? 'btn-danger' : 'btn-primaire'}">${esc(ok)}</button>
        </footer>
      </form>`;
    document.body.appendChild(dlg);

    const form = dlg.querySelector('form');
    const zoneErreur = dlg.querySelector('.dialogue-erreur');
    let resultat = null;

    const fermer = () => dlg.close();
    dlg.querySelectorAll('[data-fermer]').forEach((b) => b.addEventListener('click', fermer));
    // Toucher le fond sombre ferme aussi la fenêtre
    dlg.addEventListener('click', (e) => { if (e.target === dlg) fermer(); });
    dlg.addEventListener('close', () => { dlg.remove(); resolve(resultat); });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      // Contrôle des champs obligatoires du navigateur (required, min, max...)
      if (!form.reportValidity()) return;
      const valeurs = Object.fromEntries(new FormData(form).entries());
      const bouton = form.querySelector('[type="submit"]');
      bouton.disabled = true;
      try {
        const erreur = valider ? await valider(valeurs, form) : '';
        if (erreur) {
          zoneErreur.textContent = erreur;
          zoneErreur.hidden = false;
          return;
        }
        resultat = valeurs;
        fermer();
      } finally {
        bouton.disabled = false;
      }
    });

    dlg.showModal();
    // Place le curseur dans le premier champ
    form.querySelector('.dialogue-corps input:not([type=hidden]), .dialogue-corps select, .dialogue-corps textarea')?.focus();
    apresOuverture?.(dlg);
  });
}

/** Demande une confirmation. Renvoie true si l'utilisateur accepte. */
export async function confirmer(message, { titre = 'Confirmation', ok = 'Confirmer', danger = false } = {}) {
  const r = await formulaire({ titre, html: `<p>${esc(message)}</p>`, ok, danger });
  return r !== null;
}

/** Affiche une information (avec un seul bouton). */
export async function information({ titre, html, ok = 'Compris' }) {
  await formulaire({ titre, html, ok, annuler: false });
}

/**
 * Visionneuse de photos plein écran (v0.15) : rapports journaliers, signalements.
 *   ouvrirPhotos(['data:image/jpeg;base64,...', ...], 0, 'Rapport du 03/12/2026')
 * Photo suivante / précédente : flèches, clavier ou glisser le doigt. Zoom : deux doigts (zoom du téléphone).
 * Fermer : bouton, touche Échap ou toucher le fond. Les images doivent déjà être vérifiées (estImageSure).
 */
export function ouvrirPhotos(photos, depart = 0, titre = '') {
  if (!photos?.length) return;
  let i = Math.min(Math.max(depart, 0), photos.length - 1);
  const retour = document.activeElement;
  const v = document.createElement('div');
  v.className = 'visionneuse';
  v.setAttribute('role', 'dialog');
  v.setAttribute('aria-modal', 'true');
  v.setAttribute('aria-label', titre ? `Photos : ${titre}` : 'Photos');
  v.innerHTML = `
    <div class="visionneuse-haut">
      <span class="visionneuse-titre">${esc(titre)}</span>
      <span class="visionneuse-compteur" aria-live="polite"></span>
      <button type="button" class="visionneuse-bouton" data-action="fermer" aria-label="Fermer">${icone('fermer', 22)}</button>
    </div>
    <div class="visionneuse-cadre"><img alt=""></div>
    ${photos.length > 1 ? `
      <button type="button" class="visionneuse-bouton visionneuse-prec" data-action="prec" aria-label="Photo précédente">${icone('gauche', 26)}</button>
      <button type="button" class="visionneuse-bouton visionneuse-suiv" data-action="suiv" aria-label="Photo suivante">${icone('droite', 26)}</button>` : ''}`;
  const img = v.querySelector('img');
  const compteur = v.querySelector('.visionneuse-compteur');
  const afficher = () => {
    img.src = photos[i];
    img.alt = `Photo ${i + 1} sur ${photos.length}`;
    compteur.textContent = photos.length > 1 ? `${i + 1} / ${photos.length}` : '';
  };
  const aller = (pas) => { i = (i + pas + photos.length) % photos.length; afficher(); };
  const fermer = () => { document.removeEventListener('keydown', clavier); v.remove(); retour?.focus?.(); };
  const clavier = (e) => {
    if (e.key === 'Escape') fermer();
    else if (e.key === 'ArrowLeft') aller(-1);
    else if (e.key === 'ArrowRight') aller(1);
  };
  v.addEventListener('click', (e) => {
    const action = e.target.closest('[data-action]')?.dataset.action;
    if (action === 'fermer' || e.target.classList.contains('visionneuse-cadre')) fermer();
    else if (action === 'prec') aller(-1);
    else if (action === 'suiv') aller(1);
  });
  // Glisser le doigt (un seul doigt) : photo suivante / précédente
  let depX = null;
  v.addEventListener('touchstart', (e) => { depX = e.touches.length === 1 ? e.touches[0].clientX : null; }, { passive: true });
  v.addEventListener('touchend', (e) => {
    if (depX === null || photos.length < 2) return;
    const dx = e.changedTouches[0].clientX - depX;
    if (Math.abs(dx) > 50) aller(dx < 0 ? 1 : -1);
    depX = null;
  });
  document.addEventListener('keydown', clavier);
  document.body.appendChild(v);
  afficher();
  v.querySelector('[data-action=fermer]').focus();
}
