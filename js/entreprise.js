/**
 * entreprise.js — Profil de l'entreprise : nom, coordonnées, logo et couleur.
 *
 * Ces informations sont modifiables par le compte de maintenance (écran "Entreprise").
 * Elles apparaissent dans l'en-tête, sur l'écran de connexion et sur les documents imprimés.
 */

import * as store from './store.js';
import { ENTREPRISE_DEFAUT } from './seed.js';
import { esc } from './utils.js';
import { estImageSure } from './images.js';

let profil = { ...ENTREPRISE_DEFAUT };

/** Renvoie le profil chargé en mémoire */
export function entreprise() {
  return profil;
}

/** Charge le profil depuis la base et l'applique à l'interface */
export async function chargerEntreprise() {
  const enregistre = await store.obtenir('parametres', 'entreprise');
  profil = { ...ENTREPRISE_DEFAUT, ...(enregistre || {}) };
  appliquerCouleur(profil.couleur);
  document.title = `${profil.sigle || 'Build Tracking Pro'} · Build Tracking Pro`;
  return profil;
}

/** Enregistre le profil (avec trace dans l'historique) puis l'applique */
export async function enregistrerEntreprise(modifs) {
  profil = await store.enregistrer('parametres', { ...profil, ...modifs, id: 'entreprise' }, 'Profil de l\'entreprise mis à jour');
  appliquerCouleur(profil.couleur);
  return profil;
}

/**
 * Applique la couleur de l'entreprise à toute l'interface.
 * On ne change qu'une variable CSS (--accent) : la feuille de style fait le reste.
 */
export function appliquerCouleur(couleur) {
  if (!/^#[0-9a-f]{6}$/i.test(couleur || '')) return;
  document.documentElement.style.setProperty('--accent', couleur);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#0f1b2d');
}

/**
 * Le logo à afficher : celui de l'entreprise s'il existe, sinon un monogramme
 * construit avec les initiales du sigle.
 */
export function logoHtml(taille = 36) {
  if (estImageSure(profil.logo)) {
    return `<img class="logo-img" src="${profil.logo}" alt="Logo ${esc(profil.sigle)}" width="${taille}" height="${taille}">`;
  }
  const lettres = String(profil.sigle || 'BT').replace(/[^A-Za-zÀ-ÿ0-9 ]/g, '').split(' ').filter(Boolean).slice(0, 2).map((m) => m[0]).join('').toUpperCase() || 'BT';
  return `<span class="logo-mono" style="width:${taille}px;height:${taille}px;font-size:${Math.round(taille * 0.4)}px" aria-hidden="true">${esc(lettres)}</span>`;
}
