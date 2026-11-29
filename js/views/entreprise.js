/**
 * views/entreprise.js — Profil de l'entreprise (réservé au compte de maintenance).
 *
 * On y modifie :
 *   - la raison sociale, le sigle, le slogan et les coordonnées (affichés sur les documents) ;
 *   - le logo (réduit automatiquement à 512 px, transparence conservée) ;
 *   - la couleur principale de l'interface.
 * Un aperçu montre le résultat avant d'enregistrer.
 */

import { entreprise, enregistrerEntreprise, appliquerCouleur, logoHtml } from '../entreprise.js';
import { ENTREPRISE_DEFAUT } from '../seed.js';
import { reduireImage, estImageSure, tailleKo } from '../images.js';
import { icone } from '../icones.js';
import { confirmer } from '../ui.js';
import { esc, toast } from '../utils.js';
import { rafraichir } from '../app.js';

/** Couleurs proposées (toutes lisibles avec un texte blanc) */
const COULEURS = ['#e8590c', '#c92a2a', '#a61e4d', '#5f3dc4', '#1864ab', '#0b7285', '#2b8a3e', '#5c940d', '#343a40'];

export function afficher(conteneur) {
  const e = entreprise();
  let logo = e.logo || '';

  conteneur.innerHTML = `
    <div class="grille-formulaire">
      <form class="carte formulaire" id="form-entreprise" novalidate>
        <h3>${icone('entreprise', 18)} Identité de l'entreprise</h3>
        <label class="champ"><span>Raison sociale</span><input name="raisonSociale" required maxlength="100" value="${esc(e.raisonSociale)}"></label>
        <div class="grille-2">
          <label class="champ"><span>Sigle (nom court)</span><input name="sigle" required maxlength="24" value="${esc(e.sigle)}"></label>
          <label class="champ"><span>Slogan</span><input name="slogan" maxlength="80" value="${esc(e.slogan)}"></label>
        </div>
        <div class="grille-2">
          <label class="champ"><span>Adresse / B.P.</span><input name="adresse" maxlength="100" value="${esc(e.adresse)}"></label>
          <label class="champ"><span>Ville, pays</span><input name="ville" maxlength="60" value="${esc(e.ville)}"></label>
        </div>
        <div class="grille-2">
          <label class="champ"><span>Téléphone</span><input name="telephone" maxlength="30" value="${esc(e.telephone)}" inputmode="tel"></label>
          <label class="champ"><span>E-mail</span><input name="email" type="email" maxlength="80" value="${esc(e.email)}"></label>
        </div>
        <div class="grille-2">
          <label class="champ"><span>N° contribuable (NIU)</span><input name="niu" maxlength="30" value="${esc(e.niu)}"></label>
          <label class="champ"><span>RCCM</span><input name="rccm" maxlength="40" value="${esc(e.rccm)}"></label>
        </div>

        <h3>${icone('image', 18)} Logo</h3>
        <div class="logo-zone">
          <div class="logo-apercu" id="logo-apercu">${logoHtml(72)}</div>
          <div>
            <label class="btn btn-secondaire">${icone('importer', 18)}Choisir un logo
              <input type="file" id="fichier-logo" accept="image/png,image/jpeg,image/webp" hidden></label>
            <button class="btn btn-fantome" type="button" id="btn-sans-logo">${icone('supprimer', 18)}Retirer</button>
            <p class="aide" id="info-logo">PNG avec fond transparent conseillé, carré de préférence. ${estImageSure(logo) ? `Actuel : ${tailleKo(logo)} Ko.` : 'Aucun logo : les initiales du sigle sont affichées.'}</p>
          </div>
        </div>

        <h3>${icone('palette', 18)} Couleur principale</h3>
        <div class="nuancier" role="radiogroup" aria-label="Couleur principale">
          ${COULEURS.map((c) => `<label style="--c:${c}"><input type="radio" name="couleurPreset" value="${c}" ${c === e.couleur ? 'checked' : ''}><span class="sr">${c}</span></label>`).join('')}
          <label class="nuancier-libre">Autre <input type="color" name="couleur" value="${esc(e.couleur)}"></label>
        </div>

        <div class="pied-formulaire">
          <button class="btn btn-primaire" type="submit">Enregistrer le profil</button>
          <button class="btn btn-fantome" type="button" id="btn-defaut">Revenir aux valeurs d'origine</button>
        </div>
      </form>

      <section>
        <h3 class="section-titre">Aperçu</h3>
        <div class="carte apercu-marque" id="apercu">
          <div class="apercu-barre"><span id="apercu-logo">${logoHtml(34)}</span><strong id="apercu-sigle">${esc(e.sigle)}</strong></div>
          <div class="apercu-corps">
            <p class="surtitre">Rapport journalier</p>
            <strong id="apercu-raison">${esc(e.raisonSociale)}</strong>
            <p class="meta" id="apercu-coord">${esc([e.adresse, e.ville, e.telephone].filter(Boolean).join(' · '))}</p>
            <button class="btn btn-primaire btn-petit" type="button" tabindex="-1">Bouton principal</button>
          </div>
        </div>
        <p class="aide">Le logo et la couleur apparaissent dans le menu, sur l'écran de connexion et en tête des rapports imprimés.</p>
      </section>
    </div>
  `;

  const form = conteneur.querySelector('#form-entreprise');
  const choixCouleur = form.couleur;

  // Aperçu en direct pendant la saisie
  const majApercu = () => {
    conteneur.querySelector('#apercu-sigle').textContent = form.sigle.value;
    conteneur.querySelector('#apercu-raison').textContent = form.raisonSociale.value;
    conteneur.querySelector('#apercu-coord').textContent = [form.adresse.value, form.ville.value, form.telephone.value].filter(Boolean).join(' · ');
    conteneur.querySelector('#apercu').style.setProperty('--accent', choixCouleur.value);
    const img = estImageSure(logo) ? `<img class="logo-img" src="${logo}" alt="" width="34" height="34">` : logoHtml(34);
    conteneur.querySelector('#apercu-logo').innerHTML = img;
    conteneur.querySelector('#logo-apercu').innerHTML = estImageSure(logo) ? `<img class="logo-img" src="${logo}" alt="Logo" width="72" height="72">` : logoHtml(72);
  };
  form.addEventListener('input', majApercu);
  form.querySelectorAll('[name="couleurPreset"]').forEach((r) => r.addEventListener('change', () => { choixCouleur.value = r.value; majApercu(); }));
  choixCouleur.addEventListener('input', () => form.querySelectorAll('[name="couleurPreset"]').forEach((r) => { r.checked = r.value === choixCouleur.value; }));

  form.querySelector('#fichier-logo').addEventListener('change', async (ev) => {
    const f = ev.target.files[0];
    if (!f) return;
    try {
      logo = await reduireImage(f, { tailleMax: 512, type: 'image/png' });
      conteneur.querySelector('#info-logo').textContent = `Nouveau logo : ${tailleKo(logo)} Ko (pas encore enregistré).`;
      majApercu();
    } catch (err) { toast(err.message, 'erreur'); }
  });
  form.querySelector('#btn-sans-logo').addEventListener('click', () => { logo = ''; majApercu(); });

  form.querySelector('#btn-defaut').addEventListener('click', async () => {
    if (!await confirmer('Remettre le nom, le logo et la couleur d\'origine ?', { ok: 'Rétablir' })) return;
    await enregistrerEntreprise({ ...ENTREPRISE_DEFAUT });
    toast('Profil d\'origine rétabli');
    rafraichir();
  });

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (!form.reportValidity()) return;
    const v = Object.fromEntries(new FormData(form).entries());
    delete v.couleurPreset;
    await enregistrerEntreprise({ ...v, logo });
    appliquerCouleur(v.couleur);
    toast('Profil de l\'entreprise enregistré');
    rafraichir();
  });
}
