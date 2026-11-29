/**
 * views/rapport.js — Créer ou consulter un rapport journalier de chantier.
 *
 * #/rapport/nouveau          -> formulaire de saisie
 * #/rapport/<id>             -> consultation (+ impression / PDF)
 *
 * Saisie pensée pour le terrain :
 *   - météo en un toucher (gros boutons) ;
 *   - photos prises directement avec l'appareil du téléphone ;
 *   - photos RÉDUITES avant enregistrement (≈ 100 à 200 Ko) pour économiser
 *     la mémoire du téléphone et le forfait internet ;
 *   - position GPS ajoutée automatiquement si l'utilisateur l'accepte.
 */

import * as store from '../store.js';
import * as auth from '../auth.js';
import { esc, dateFr, dateHeureFr, aujourdhui, lireFormulaire, toast, options, $$ } from '../utils.js';
import { allerA } from '../app.js';

export const METEOS = {
  soleil: { icone: '☀️', texte: 'Soleil' },
  nuageux: { icone: '⛅', texte: 'Nuageux' },
  pluie: { icone: '🌧️', texte: 'Pluie' },
  orage: { icone: '⛈️', texte: 'Orage (arrêt)' },
};

const MAX_PHOTOS = 6;
const TAILLE_MAX_PIXELS = 1280; // côté le plus long après réduction
const QUALITE_JPEG = 0.7;

export async function afficher(conteneur, { id, query }) {
  if (id === 'nouveau') return formulaire(conteneur, query);
  return consultation(conteneur, id);
}

/* ------------------------------------------------------------------ */
/* Consultation d'un rapport                                           */
/* ------------------------------------------------------------------ */
async function consultation(conteneur, id) {
  const r = await store.obtenir('rapports', id);
  if (!r || !auth.estMembre(r.chantierId)) {
    conteneur.innerHTML = '<div class="carte vide">🔒 Rapport introuvable ou non accessible.</div>';
    return;
  }
  const chantier = await store.obtenir('chantiers', r.chantierId);
  const auteur = await store.obtenir('utilisateurs', r.auteurId);
  // Sécurité : on n'affiche que de vraies images JPEG/PNG encodées (jamais une adresse quelconque)
  const photos = (r.photos || []).filter((p) => /^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(p));

  conteneur.innerHTML = `
    <a class="retour non-imprime" href="#/rapports">← Rapports</a>
    <article class="carte rapport-imprimable">
      <h1>Rapport journalier de chantier</h1>
      <dl class="infos">
        <dt>Chantier</dt><dd>${esc(chantier?.nom || '—')}</dd>
        <dt>Date</dt><dd>${dateFr(r.date)}</dd>
        <dt>Météo</dt><dd>${METEOS[r.meteo]?.icone || ''} ${esc(METEOS[r.meteo]?.texte || '—')}</dd>
        <dt>Effectif présent</dt><dd>${Number(r.effectif) || 0} personne(s)</dd>
        <dt>Rédigé par</dt><dd>${esc(auteur?.nom || '—')} — ${dateHeureFr(r.creeLe)}</dd>
        <dt>Position</dt><dd>${r.position
          ? `${r.position.lat.toFixed(5)}, ${r.position.lng.toFixed(5)} (± ${Math.round(r.position.precision)} m)`
          : 'Non disponible'}</dd>
      </dl>
      <h2>Travaux réalisés</h2>
      <p class="texte-long">${esc(r.travaux)}</p>
      <h2>Incidents / problèmes / besoins</h2>
      <p class="texte-long">${esc(r.incidents || 'Aucun')}</p>
      ${photos.length ? `
        <h2>Photos (${photos.length})</h2>
        <div class="galerie">${photos.map((p, i) => `<img src="${p}" alt="Photo ${i + 1} du rapport">`).join('')}</div>` : ''}
    </article>
    <div class="boutons non-imprime">
      <button class="btn" id="btn-imprimer" type="button">🖨️ Imprimer / PDF</button>
    </div>
  `;
  // L'impression du navigateur permet aussi d'« Enregistrer en PDF »
  conteneur.querySelector('#btn-imprimer').addEventListener('click', () => window.print());
}

/* ------------------------------------------------------------------ */
/* Formulaire de nouveau rapport                                       */
/* ------------------------------------------------------------------ */
async function formulaire(conteneur, query) {
  if (!auth.peut('rapportJournalier')) {
    conteneur.innerHTML = '<div class="carte vide">🔒 Votre rôle ne permet pas de rédiger un rapport.</div>';
    return;
  }
  const chantiers = auth.filtrerChantiersVisibles(await store.lister('chantiers'));
  const choisi = chantiers.some((c) => c.id === query.chantier) ? query.chantier : chantiers[0]?.id;
  const photos = [];      // photos réduites (texte "data:image/jpeg;base64,...")
  let position = null;    // { lat, lng, precision }

  conteneur.innerHTML = `
    <a class="retour" href="#/rapports">← Rapports</a>
    <h1>📝 Rapport du jour</h1>
    <form id="form-rapport" class="carte formulaire">
      <label>Chantier<select name="chantierId" required>${options(chantiers, choisi)}</select></label>
      <label>Date<input type="date" name="date" value="${aujourdhui()}" max="${aujourdhui()}" required></label>

      <fieldset class="choix-boutons grands">
        <legend>Météo</legend>
        ${Object.entries(METEOS).map(([cle, m], i) => `
          <label><input type="radio" name="meteo" value="${cle}" ${i === 0 ? 'checked' : ''}> <span class="gros">${m.icone}</span> ${m.texte}</label>`).join('')}
      </fieldset>

      <label>👷 Effectif présent
        <div class="compteur">
          <button type="button" class="btn btn-secondaire" data-pas="-1" aria-label="Moins">−</button>
          <input type="number" name="effectif" value="0" min="0" max="999" inputmode="numeric" required>
          <button type="button" class="btn btn-secondaire" data-pas="1" aria-label="Plus">+</button>
        </div>
      </label>

      <label>Travaux réalisés aujourd'hui
        <textarea name="travaux" rows="4" required maxlength="2000" placeholder="Ex. Coulage dalle R+2 axe A à C"></textarea>
      </label>
      <label>Incidents, problèmes, besoins (facultatif)
        <textarea name="incidents" rows="3" maxlength="2000" placeholder="Ex. Retard livraison ciment, panne bétonnière"></textarea>
      </label>

      <div>
        <!-- capture="environment" ouvre directement l'appareil photo arrière sur téléphone -->
        <label class="btn btn-secondaire btn-large btn-fichier">📷 Ajouter des photos
          <input type="file" id="champ-photos" accept="image/*" capture="environment" multiple hidden>
        </label>
        <p class="aide">Jusqu'à ${MAX_PHOTOS} photos. Elles sont réduites automatiquement.</p>
        <div class="galerie" id="apercu-photos"></div>
      </div>

      <p class="aide" id="etat-gps">📍 Recherche de la position…</p>

      <button class="btn btn-large" type="submit">💾 Enregistrer le rapport</button>
      <p class="aide">Fonctionne sans réseau : le rapport sera envoyé automatiquement plus tard.</p>
    </form>
  `;

  const form = conteneur.querySelector('#form-rapport');

  // --- Boutons + / − pour l'effectif (plus rapide que le clavier) ---
  $$('[data-pas]', form).forEach((b) => b.addEventListener('click', () => {
    form.effectif.value = Math.max(0, Number(form.effectif.value || 0) + Number(b.dataset.pas));
  }));

  // --- Géolocalisation (avec l'accord de l'utilisateur) ---
  const etatGps = form.querySelector('#etat-gps');
  if ('geolocation' in navigator) {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        position = { lat: pos.coords.latitude, lng: pos.coords.longitude, precision: pos.coords.accuracy };
        etatGps.textContent = `📍 Position enregistrée (± ${Math.round(position.precision)} m)`;
      },
      () => { etatGps.textContent = '📍 Position non disponible (autorisation refusée ou GPS désactivé)'; },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 }
    );
  } else {
    etatGps.textContent = '📍 Géolocalisation non prise en charge par ce téléphone';
  }

  // --- Photos : réduction puis aperçu ---
  const apercu = form.querySelector('#apercu-photos');
  const dessinerApercu = () => {
    apercu.innerHTML = photos.map((p, i) => `
      <figure><img src="${p}" alt="Photo ${i + 1}"><button type="button" class="btn-suppr" data-i="${i}" aria-label="Retirer la photo">✕</button></figure>`).join('');
    $$('.btn-suppr', apercu).forEach((b) => b.addEventListener('click', () => { photos.splice(Number(b.dataset.i), 1); dessinerApercu(); }));
  };
  form.querySelector('#champ-photos').addEventListener('change', async (e) => {
    for (const fichier of [...e.target.files]) {
      if (photos.length >= MAX_PHOTOS) { toast(`Maximum ${MAX_PHOTOS} photos`, 'info'); break; }
      try {
        photos.push(await reduirePhoto(fichier));
      } catch {
        toast('Impossible de lire une photo', 'erreur');
      }
    }
    e.target.value = ''; // permet de reprendre la même photo si besoin
    dessinerApercu();
  });

  // --- Enregistrement ---
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = lireFormulaire(form);
    const u = auth.utilisateurCourant();
    const rapport = await store.enregistrer('rapports', {
      chantierId: v.chantierId, date: v.date, meteo: v.meteo,
      effectif: Number(v.effectif), travaux: v.travaux.trim(), incidents: v.incidents.trim(),
      photos, position, auteurId: u.id,
    }, `Rapport journalier du ${dateFr(v.date)}${photos.length ? ` (${photos.length} photo(s))` : ''}`);
    toast('Rapport enregistré');
    allerA(`#/rapport/${rapport.id}`);
  });
}

/**
 * Réduit une photo : redimensionne l'image (côté max TAILLE_MAX_PIXELS)
 * et la compresse en JPEG. Une photo de 4 Mo devient environ 150 Ko.
 * Renvoie l'image sous forme de texte "data:image/jpeg;base64,...".
 */
async function reduirePhoto(fichier) {
  const image = await createImageBitmap(fichier);
  const echelle = Math.min(1, TAILLE_MAX_PIXELS / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.width * echelle);
  canvas.height = Math.round(image.height * echelle);
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return canvas.toDataURL('image/jpeg', QUALITE_JPEG);
}
