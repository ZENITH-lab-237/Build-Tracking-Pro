/**
 * views/rapport.js — Créer ou consulter un rapport journalier de chantier.
 *
 * #/rapport/nouveau          -> formulaire de saisie
 * #/rapport/<id>             -> consultation (+ impression / PDF, avec l'en-tête de l'entreprise)
 *
 * Saisie pensée pour le terrain :
 *   - météo en un toucher ;
 *   - effectif avec boutons + / − ;
 *   - photos prises directement avec l'appareil, RÉDUITES avant enregistrement ;
 *   - position GPS ajoutée automatiquement si l'utilisateur l'accepte ;
 *   - volet sécurité (QHSE) : équipements de protection, balisage, accident.
 */

import * as store from '../store.js';
import * as auth from '../auth.js';
import { icone } from '../icones.js';
import { reduireImage, estImageSure } from '../images.js';
import { entreprise, logoHtml } from '../entreprise.js';
import { esc, dateFr, dateHeureFr, aujourdhui, toast, options, $$ } from '../utils.js';
import { allerA, etatVide } from '../app.js';
import { ouvrirPhotos } from '../ui.js';

export const METEOS = {
  soleil: { icone: 'soleil', texte: 'Soleil' },
  nuageux: { icone: 'nuageux', texte: 'Nuageux' },
  pluie: { icone: 'pluie', texte: 'Pluie' },
  orage: { icone: 'orage', texte: 'Orage (arrêt)' },
};

const MAX_PHOTOS = 6;

export async function afficher(conteneur, { id, query }) {
  if (id === 'nouveau') return formulaireRapport(conteneur, query);
  return consultation(conteneur, id);
}

/* ------------------------------------------------------------------ */
/* Consultation d'un rapport                                           */
/* ------------------------------------------------------------------ */
async function consultation(conteneur, id) {
  const r = await store.obtenir('rapports', id);
  if (!r || !auth.estMembre(r.chantierId)) {
    conteneur.innerHTML = etatVide('cadenas', 'Rapport non accessible');
    return;
  }
  const chantier = await store.obtenir('chantiers', r.chantierId);
  const auteur = await store.obtenir('utilisateurs', r.auteurId);
  const photos = (r.photos || []).filter(estImageSure); // sécurité : uniquement de vraies images encodées
  const ent = entreprise();
  const s = r.securite;
  const ouiNon = (v, bon) => (v === bon ? `<span class="texte-ok">${icone('ok', 15)} Oui</span>` : `<span class="texte-critique">${icone('alerte', 15)} Non</span>`);

  conteneur.innerHTML = `
    <div class="barre-outils non-imprime">
      <a class="retour" href="#/rapports?chantier=${esc(r.chantierId)}">${icone('gauche', 18)}Rapports</a>
      <button class="btn btn-secondaire" id="btn-imprimer" type="button">${icone('imprimer', 18)}Imprimer / PDF</button>
    </div>

    <article class="carte document-imprimable">
      <header class="document-entete">
        ${logoHtml(44)}
        <div><strong>${esc(ent.raisonSociale)}</strong><span>${esc([ent.adresse, ent.ville, ent.telephone].filter(Boolean).join(' · '))}</span></div>
        <div class="document-ref"><span>Rapport journalier</span><strong>${dateFr(r.date)}</strong></div>
      </header>

      <dl class="infos infos-2col">
        <dt>Chantier</dt><dd>${esc(chantier?.nom || '—')}</dd>
        <dt>Météo</dt><dd>${icone(METEOS[r.meteo]?.icone || 'soleil', 16)} ${esc(METEOS[r.meteo]?.texte || '—')}</dd>
        <dt>Effectif présent</dt><dd>${Number(r.effectif) || 0} personne(s)</dd>
        <dt>Rédigé par</dt><dd>${(() => { const a = auth.auteurDe(r, auteur ? [auteur] : []); return `<strong>${esc(a.nom)}</strong>${a.poste ? ` — ${esc(a.poste)}` : ''}`; })()} · ${dateHeureFr(r.creeLe)}</dd>
        <dt>Position GPS</dt><dd>${r.position ? `${Number(r.position.lat).toFixed(5)}, ${Number(r.position.lng).toFixed(5)} (± ${Math.round(r.position.precision)} m)` : 'Non disponible'}</dd>
      </dl>

      <h3>Travaux réalisés</h3>
      <p class="texte-long">${esc(r.travaux)}</p>
      <h3>Incidents, problèmes, besoins</h3>
      <p class="texte-long">${esc(r.incidents || 'Aucun')}</p>

      ${s ? `
        <h3>${icone('bouclier', 18)} Sécurité (QHSE)</h3>
        <dl class="infos infos-2col">
          <dt>Équipements de protection portés</dt><dd>${ouiNon(s.epi, true)}</dd>
          <dt>Zone balisée</dt><dd>${ouiNon(s.balisage, true)}</dd>
          <dt>Accident</dt><dd>${s.accident ? `<span class="texte-critique">${icone('critique', 15)} Oui</span>` : `<span class="texte-ok">${icone('ok', 15)} Aucun</span>`}</dd>
        </dl>
        ${s.observations ? `<p class="texte-long">${esc(s.observations)}</p>` : ''}` : ''}

      ${photos.length ? `
        <h3>Photos (${photos.length})</h3>
        <div class="galerie">${photos.map((p, i) => `<button type="button" class="vignette-btn" data-photo="${i}" aria-label="Agrandir la photo ${i + 1}"><img src="${p}" alt="Photo ${i + 1} du rapport"></button>`).join('')}</div>` : ''}

      <footer class="document-pied">Document généré par Build Tracking Pro · ${dateHeureFr(new Date().toISOString())}</footer>
    </article>
  `;
  // L'impression du navigateur permet aussi d'« Enregistrer en PDF »
  conteneur.querySelector('#btn-imprimer').addEventListener('click', () => window.print());
  // Photo touchée : ouverture en grand (visionneuse plein écran, v0.15)
  $$('[data-photo]', conteneur).forEach((b) => b.addEventListener('click', () =>
    ouvrirPhotos(photos, Number(b.dataset.photo), `Rapport du ${dateFr(r.date)}`)));
}

/* ------------------------------------------------------------------ */
/* Formulaire de nouveau rapport                                       */
/* ------------------------------------------------------------------ */
async function formulaireRapport(conteneur, query) {
  if (!auth.peut('rapportJournalier')) {
    conteneur.innerHTML = etatVide('cadenas', 'Accès réservé', 'Votre rôle ne permet pas de rédiger un rapport.');
    return;
  }
  const chantiers = auth.filtrerChantiersVisibles(await store.lister('chantiers'));
  if (!chantiers.length) { conteneur.innerHTML = etatVide('chantier', 'Aucun chantier attribué'); return; }
  const choisi = chantiers.some((c) => c.id === query.chantier) ? query.chantier : chantiers[0].id;
  const photos = [];   // photos réduites (texte "data:image/jpeg;base64,...")
  let position = null; // { lat, lng, precision }

  conteneur.innerHTML = `
    <a class="retour" href="#/rapports">${icone('gauche', 18)}Rapports</a>
    <form id="form-rapport" class="formulaire formulaire-large" novalidate>
      <section class="carte">
        <h3>${icone('calendrier', 18)} Chantier et journée</h3>
        <div class="grille-2">
          <label class="champ"><span>Chantier</span><select name="chantierId" required>${options(chantiers, choisi)}</select></label>
          <label class="champ"><span>Date</span><input type="date" name="date" value="${aujourdhui()}" max="${aujourdhui()}" required></label>
        </div>
        <span class="champ-titre">Météo</span>
        <div class="choix-tuiles" role="radiogroup" aria-label="Météo">
          ${Object.entries(METEOS).map(([cle, m], i) => `
            <label><input type="radio" name="meteo" value="${cle}" ${i === 0 ? 'checked' : ''}><span>${icone(m.icone, 26)}${esc(m.texte)}</span></label>`).join('')}
        </div>
        <span class="champ-titre">Effectif présent</span>
        <div class="compteur">
          <button type="button" class="btn btn-secondaire" data-pas="-1" aria-label="Moins">−</button>
          <input type="number" name="effectif" value="0" min="0" max="999" inputmode="numeric" required aria-label="Effectif">
          <button type="button" class="btn btn-secondaire" data-pas="1" aria-label="Plus">+</button>
        </div>
      </section>

      <section class="carte">
        <h3>${icone('rapport', 18)} Travaux et incidents</h3>
        <label class="champ"><span>Travaux réalisés aujourd'hui</span>
          <textarea name="travaux" rows="4" required maxlength="2000" placeholder="Ex. Coulage dalle R+2, axes A à C"></textarea></label>
        <label class="champ"><span>Incidents, problèmes, besoins (facultatif)</span>
          <textarea name="incidents" rows="3" maxlength="2000" placeholder="Ex. Retard de livraison du ciment"></textarea></label>
      </section>

      <section class="carte">
        <h3>${icone('bouclier', 18)} Sécurité (QHSE)</h3>
        <label class="interrupteur"><input type="checkbox" name="epi" checked><span>Équipements de protection portés par tous (casque, chaussures, gilet)</span></label>
        <label class="interrupteur"><input type="checkbox" name="balisage" checked><span>Zones dangereuses balisées</span></label>
        <label class="interrupteur interrupteur-danger"><input type="checkbox" name="accident"><span>Un accident ou un presque-accident s'est produit</span></label>
        <label class="champ"><span>Observations sécurité (facultatif)</span><textarea name="observationsSecurite" rows="2" maxlength="1000"></textarea></label>
      </section>

      <section class="carte">
        <h3>${icone('photo', 18)} Photos et position</h3>
        <label class="btn btn-secondaire">${icone('photo', 18)}Ajouter des photos
          <!-- capture="environment" ouvre directement l'appareil photo arrière sur téléphone -->
          <input type="file" id="champ-photos" accept="image/*" capture="environment" multiple hidden>
        </label>
        <p class="aide">Jusqu'à ${MAX_PHOTOS} photos, réduites automatiquement pour économiser le forfait.</p>
        <div class="galerie" id="apercu-photos"></div>
        <p class="aide" id="etat-gps">${icone('position', 14)} Recherche de la position…</p>
      </section>

      <p class="message-erreur" id="erreur-rapport" role="alert" hidden></p>
      <div class="pied-formulaire">
        <button class="btn btn-primaire btn-bloc" type="submit">Enregistrer le rapport</button>
        <p class="aide">${icone('horsLigne', 14)} Fonctionne sans réseau : envoi automatique au retour de la connexion.</p>
      </div>
    </form>
  `;

  const form = conteneur.querySelector('#form-rapport');

  // Boutons + / − pour l'effectif (plus rapide que le clavier)
  $$('[data-pas]', form).forEach((b) => b.addEventListener('click', () => {
    form.effectif.value = Math.max(0, Number(form.effectif.value || 0) + Number(b.dataset.pas));
  }));

  // Géolocalisation (avec l'accord de l'utilisateur)
  const etatGps = form.querySelector('#etat-gps');
  if ('geolocation' in navigator) {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        position = { lat: pos.coords.latitude, lng: pos.coords.longitude, precision: pos.coords.accuracy };
        etatGps.innerHTML = `${icone('position', 14)} Position enregistrée (± ${Math.round(position.precision)} m)`;
      },
      () => { etatGps.innerHTML = `${icone('position', 14)} Position non disponible (autorisation refusée ou GPS désactivé)`; },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
  } else {
    etatGps.textContent = 'Géolocalisation non prise en charge par cet appareil';
  }

  // Photos : réduction puis aperçu
  const apercu = form.querySelector('#apercu-photos');
  const dessinerApercu = () => {
    apercu.innerHTML = photos.map((p, i) => `
      <figure><img src="${p}" alt="Photo ${i + 1}"><button type="button" class="btn-suppr" data-i="${i}" aria-label="Retirer la photo ${i + 1}">${icone('fermer', 16)}</button></figure>`).join('');
    $$('.btn-suppr', apercu).forEach((b) => b.addEventListener('click', () => { photos.splice(Number(b.dataset.i), 1); dessinerApercu(); }));
  };
  form.querySelector('#champ-photos').addEventListener('change', async (e) => {
    for (const fichier of [...e.target.files]) {
      if (photos.length >= MAX_PHOTOS) { toast(`Maximum ${MAX_PHOTOS} photos`, 'info'); break; }
      try { photos.push(await reduireImage(fichier)); } catch { toast('Impossible de lire une photo', 'erreur'); }
    }
    e.target.value = ''; // permet de reprendre la même photo si besoin
    dessinerApercu();
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const erreur = conteneur.querySelector('#erreur-rapport');
    if (!form.reportValidity()) return;
    erreur.hidden = true;
    const v = Object.fromEntries(new FormData(form).entries());
    const rapport = await store.enregistrer('rapports', {
      chantierId: v.chantierId, date: v.date, meteo: v.meteo,
      effectif: Number(v.effectif), travaux: v.travaux.trim(), incidents: v.incidents.trim(),
      securite: { epi: Boolean(v.epi), balisage: Boolean(v.balisage), accident: Boolean(v.accident), observations: v.observationsSecurite.trim() },
      photos, position, ...auth.signature(),
    }, `Rapport journalier du ${dateFr(v.date)}${photos.length ? ` (${photos.length} photo(s))` : ''}`);
    toast('Rapport enregistré');
    allerA(`#/rapport/${rapport.id}`);
  });
}
