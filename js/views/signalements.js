/**
 * views/signalements.js — Signalements remontés par les équipes de chantier.
 *
 * Un ouvrier, un chef d'équipe ou un magasinier signale en quelques secondes :
 *   - un problème de matériel (panne, casse),
 *   - un besoin (matériaux, outillage),
 *   - un risque de sécurité,
 *   - ou autre chose.
 * Le chef de chantier, le conducteur ou le QHSE le prend en charge et note sa réponse.
 * Cela remplace les messages WhatsApp perdus dans les conversations.
 */

import * as store from '../store.js';
import * as auth from '../auth.js';
import { icone } from '../icones.js';
import { formulaire, information, ouvrirPhotos } from '../ui.js';
import { reduireImage, estImageSure } from '../images.js';
import { esc, dateHeureFr, toast, options, pastille, $$ } from '../utils.js';
import { rafraichir, allerA, etatVide } from '../app.js';

export const TYPES = {
  materiel: { texte: 'Matériel / panne', icone: 'maintenance' },
  besoin: { texte: 'Besoin de matériaux', icone: 'stock' },
  securite: { texte: 'Sécurité', icone: 'bouclier' },
  autre: { texte: 'Autre', icone: 'info' },
};

export async function afficher(conteneur, { query }) {
  const chantiers = auth.filtrerChantiersVisibles(await store.lister('chantiers'));
  const ids = chantiers.map((c) => c.id);
  const utilisateurs = await store.lister('utilisateurs');
  const tous = (await store.lister('signalements', (s) => ids.includes(s.chantierId)))
    .sort((a, b) => (a.statut === b.statut ? b.creeLe.localeCompare(a.creeLe) : a.statut === 'ouvert' ? -1 : 1));
  const filtre = ['ouvert', 'traite'].includes(query.statut) ? query.statut : '';
  const liste = tous.filter((s) => !filtre || s.statut === filtre);
  const nomChantier = (id) => chantiers.find((c) => c.id === id)?.nom || '—';
  const nomUtil = (id) => utilisateurs.find((u) => u.id === id)?.nom || '—';
  const peutTraiter = auth.peut('traiterSignalement');

  conteneur.innerHTML = `
    <div class="barre-outils">
      <nav class="filtres" aria-label="Filtrer">
        <a href="#/signalements" class="${!filtre ? 'actif' : ''}">Tous <span>${tous.length}</span></a>
        <a href="#/signalements?statut=ouvert" class="${filtre === 'ouvert' ? 'actif' : ''}">Ouverts <span>${tous.filter((s) => s.statut === 'ouvert').length}</span></a>
        <a href="#/signalements?statut=traite" class="${filtre === 'traite' ? 'actif' : ''}">Traités <span>${tous.filter((s) => s.statut === 'traite').length}</span></a>
      </nav>
      ${auth.peut('creerSignalement') && chantiers.length ? `<button class="btn btn-primaire" id="btn-signaler" type="button">${icone('plus', 18)}Signaler</button>` : ''}
    </div>

    <div class="grille-cartes grille-large">
      ${liste.map((s) => {
        const t = TYPES[s.type] || TYPES.autre;
        const photos = (s.photos || []).filter(estImageSure);
        return `
        <article class="carte signalement" data-id="${esc(s.id)}">
          <div class="ligne-titre">
            <div class="avec-icone"><span class="element-icone">${icone(t.icone, 18)}</span>
              <div><span class="surtitre">${esc(t.texte)}${s.urgence === 'urgent' ? ' · <span class="texte-critique">Urgent</span>' : ''}</span><strong>${esc(s.titre)}</strong></div></div>
            ${s.statut === 'ouvert' ? pastille('attention', 'cloche', 'Ouvert') : pastille('ok', 'valider', 'Traité')}
          </div>
          ${s.description ? `<p class="extrait">${esc(s.description)}</p>` : ''}
          ${photos.length ? `<div class="galerie galerie-mini">${photos.map((p, i) => `<button type="button" class="vignette-btn" data-photo="${i}"><img src="${p}" alt="Photo ${i + 1}"></button>`).join('')}</div>` : ''}
          <p class="meta">${icone('chantier', 14)}${esc(nomChantier(s.chantierId))} · ${(() => { const a = auth.auteurDe(s, utilisateurs); return `<strong>${esc(a.nom)}</strong>${a.poste ? ` <small class="poste">${esc(a.poste)}</small>` : ''}`; })()} · ${dateHeureFr(s.creeLe)}</p>
          ${s.reponse ? `<p class="citation citation-ok">${esc(s.traiteParNom || nomUtil(s.traitePar))}${(s.traiteParPoste || auth.auteurDe(s, utilisateurs, 'traitePar').poste) ? ` (${esc(s.traiteParPoste || auth.auteurDe(s, utilisateurs, 'traitePar').poste)})` : ''} : ${esc(s.reponse)}</p>` : ''}
          ${s.statut === 'ouvert' && peutTraiter && auth.estMembre(s.chantierId) ? `
            <div class="actions-carte"><button class="btn btn-succes btn-petit" data-traiter type="button">${icone('valider', 16)}Marquer traité</button></div>` : ''}
        </article>`;
      }).join('') || etatVide('cloche', 'Aucun signalement', 'Les problèmes et besoins remontés par les équipes apparaîtront ici.')}
    </div>
  `;

  /* Nouveau signalement */
  const signaler = async () => {
    const photos = [];
    const v = await formulaire({
      titre: 'Signaler un problème ou un besoin',
      ok: 'Envoyer',
      html: `
        <label class="champ"><span>Chantier</span><select name="chantierId" required>${options(chantiers, chantiers.length === 1 ? chantiers[0].id : null)}</select></label>
        <span class="champ-titre">Type</span>
        <div class="choix-tuiles choix-tuiles-4" role="radiogroup" aria-label="Type de signalement">
          ${Object.entries(TYPES).map(([cle, t], i) => `<label><input type="radio" name="type" value="${cle}" ${i === 0 ? 'checked' : ''}><span>${icone(t.icone, 22)}${esc(t.texte)}</span></label>`).join('')}
        </div>
        <label class="champ"><span>En quelques mots</span><input name="titre" required maxlength="100" placeholder="Ex. Bétonnière en panne"></label>
        <label class="champ"><span>Détails (facultatif)</span><textarea name="description" rows="3" maxlength="1000"></textarea></label>
        <label class="interrupteur interrupteur-danger"><input type="checkbox" name="urgent"><span>C'est urgent</span></label>
        <label class="btn btn-secondaire">${icone('photo', 18)}Ajouter une photo<input type="file" id="dlg-photo" accept="image/*" capture="environment" hidden></label>
        <div class="galerie galerie-mini" id="dlg-apercu"></div>`,
      apresOuverture: (dlg) => {
        dlg.querySelector('#dlg-photo').addEventListener('change', async (e) => {
          const f = e.target.files[0];
          if (!f || photos.length >= 3) return;
          try {
            photos.push(await reduireImage(f));
            dlg.querySelector('#dlg-apercu').innerHTML = photos.map((p) => `<img src="${p}" alt="Aperçu">`).join('');
          } catch { toast('Impossible de lire la photo', 'erreur'); }
        });
      },
    });
    if (!v) return;
    await store.enregistrer('signalements', {
      chantierId: v.chantierId, type: v.type, titre: v.titre.trim(), description: v.description.trim(),
      urgence: v.urgent ? 'urgent' : 'normal', statut: 'ouvert', photos, ...auth.signature(),
    }, `Signalement : ${v.titre}`);
    toast('Signalement envoyé au chef de chantier');
    allerA('#/signalements?statut=ouvert');
  };
  conteneur.querySelector('#btn-signaler')?.addEventListener('click', signaler);
  if (query.nouveau && auth.peut('creerSignalement') && chantiers.length) {
    history.replaceState(null, '', '#/signalements');
    signaler();
  }

  /* Traitement */
  $$('[data-traiter]', conteneur).forEach((b) => b.addEventListener('click', async () => {
    const s = tous.find((x) => x.id === b.closest('[data-id]').dataset.id);
    const v = await formulaire({
      titre: `Traiter : ${s.titre}`, ok: 'Marquer comme traité',
      html: '<label class="champ"><span>Réponse ou action réalisée</span><textarea name="reponse" rows="3" required maxlength="500" placeholder="Ex. Mécanicien passé, bétonnière réparée"></textarea></label>',
    });
    if (!v) return;
    await store.enregistrer('signalements', { ...s, statut: 'traite', reponse: v.reponse.trim(), traitePar: auth.utilisateurCourant().id,
      traiteParNom: auth.utilisateurCourant().nom, traiteParPoste: auth.posteDe(auth.utilisateurCourant()), dateTraitement: new Date().toISOString() },
      `Signalement traité : ${s.titre}`);
    toast('Signalement traité');
    rafraichir();
  }));

  /* Photo en grand */
  $$('[data-photo]', conteneur).forEach((b) => b.addEventListener('click', () => {
    const s = tous.find((x) => x.id === b.closest('[data-id]').dataset.id);
    const p = (s.photos || []).filter(estImageSure)[Number(b.dataset.photo)];
    if (p) ouvrirPhotos((s.photos || []).filter(estImageSure), Number(b.dataset.photo), s.titre);
  }));
}
