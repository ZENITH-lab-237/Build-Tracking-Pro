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
