/**
 * views/documents.js — Écran « Documents » : gestionnaire de fichiers de l'entreprise (version 0.17).
 *
 * Dossiers, envoi de fichiers (plusieurs à la fois), ouverture, téléchargement, renommer, déplacer,
 * niveau d'accès, archiver / restaurer, suppression définitive (DG), recherche.
 * Adresse : #/documents ; #/documents?dossier=<id> ; #/documents?archives=1 ; #/documents?q=<texte>
 */
import * as auth from '../auth.js';
import * as store from '../store.js';
import * as docs from '../documents.js';
import { icone } from '../icones.js';
import { formulaire, confirmer } from '../ui.js';
import { esc, dateHeureFr, toast, pastille, options, $$ } from '../utils.js';
import { allerA, rafraichir, etatVide } from '../app.js';

const iconeFichier = (f) => (f.est_dossier ? 'catalogue' : /^image\//.test(f.type_mime || '') ? 'image' : 'document');

export async function afficher(conteneur, { query }) {
  const archives = query.archives === '1';
  const dossierId = archives ? null : (query.dossier || null);
  const recherche = (query.q || '').trim();
  const chantiers = auth.filtrerChantiersVisibles(await store.lister('chantiers'));
  const gerer = docs.peutGerer();
  const deposerChantier = docs.peutDeposerChantier();

  if (!navigator.onLine) {
    conteneur.innerHTML = etatVide('horsLigne', 'Documents indisponibles hors ligne', 'Les documents de l\'entreprise sont sur le serveur : reconnectez-vous au réseau.');
    return;
  }
  conteneur.innerHTML = `<p class="aide"><span class="roue"></span> Chargement des documents…</p>`;

  let elements = []; let parcours = []; let dossierCourant = null;
  try {
    elements = recherche ? await docs.rechercher(recherche) : await docs.lister(dossierId, { archives });
    parcours = dossierId ? await docs.chemin(dossierId) : [];
    dossierCourant = parcours[parcours.length - 1] || null;
  } catch (err) {
    conteneur.innerHTML = etatVide('alerte', 'Documents indisponibles', esc(err.message));
    return;
  }

  // Dépôt possible ici ? Les gestionnaires partout ; le terrain seulement dans un dossier de SON chantier
  const depotIci = !archives && !recherche && (gerer
    || (deposerChantier && dossierCourant?.acces === 'chantier' && auth.estMembre(dossierCourant.chantier_id)));
  const nomChantier = (id) => chantiers.find((c) => c.id === id)?.nom || 'chantier';

  conteneur.innerHTML = `
    <div class="barre-outils">
      <nav class="fil-ariane" aria-label="Emplacement">
        <a href="#/documents">${icone('entreprise', 16)}Documents</a>
        ${archives ? `<span>›</span><strong>Archives</strong>` : ''}
        ${recherche ? `<span>›</span><strong>Recherche « ${esc(recherche)} »</strong>` : ''}
        ${parcours.map((d, i) => `<span>›</span>${i === parcours.length - 1 ? `<strong>${esc(d.nom)}</strong>` : `<a href="#/documents?dossier=${esc(d.id)}">${esc(d.nom)}</a>`}`).join('')}
      </nav>
      <div class="barre-outils-fin">
        <a class="btn btn-fantome" href="${archives ? '#/documents' : '#/documents?archives=1'}">${icone(archives ? 'gauche' : 'sauvegarde', 18)}${archives ? 'Retour' : 'Archives'}</a>
        ${depotIci && gerer ? `<button class="btn btn-secondaire" id="btn-dossier" type="button">${icone('plus', 18)}Dossier</button>` : ''}
        ${depotIci ? `<label class="btn btn-primaire">${icone('importer', 18)}Envoyer des fichiers
          <input type="file" id="champ-fichiers" multiple hidden></label>` : ''}
      </div>
    </div>
    <form class="recherche-docs" id="form-recherche" role="search">
      <input type="search" name="q" value="${esc(recherche)}" placeholder="Rechercher un document par son nom…" aria-label="Rechercher un document">
      <button class="btn btn-secondaire" type="submit">${icone('recherche', 18)}<span class="sr-only">Rechercher</span></button>
    </form>
    ${dossierCourant ? `<p class="aide">${icone(docs.NIVEAUX[dossierCourant.acces].icone, 14)} Accès au dossier : ${esc(docs.NIVEAUX[dossierCourant.acces].texte)}${dossierCourant.acces === 'chantier' ? ` (${esc(nomChantier(dossierCourant.chantier_id))})` : ''}</p>` : ''}
    <p class="aide" id="etat-envoi" hidden></p>
    <ul class="liste-docs carte">
      ${elements.map((f) => `
        <li class="doc" data-doc="${esc(f.id)}">
          ${f.est_dossier && !archives
            ? `<a class="doc-nom" href="#/documents?dossier=${esc(f.id)}">${icone(iconeFichier(f), 22)}<strong>${esc(f.nom)}</strong></a>`
            : `<button class="doc-nom" type="button" data-action="${f.est_dossier ? 'rien' : 'ouvrir'}">${icone(iconeFichier(f), 22)}<strong>${esc(f.nom)}</strong></button>`}
          <span class="meta">${f.est_dossier ? 'Dossier' : docs.taille(f.taille)} · ${dateHeureFr(f.modifie_le)}${f.cree_par_nom ? ` · ${esc(f.cree_par_nom)}` : ''}</span>
          <span class="doc-acces">${pastille(f.acces === 'tous' ? 'neutre' : f.acces === 'chantier' ? 'info' : 'attention', docs.NIVEAUX[f.acces].icone,
            f.acces === 'chantier' ? nomChantier(f.chantier_id) : docs.NIVEAUX[f.acces].texte)}</span>
          <span class="doc-actions">
            ${!f.est_dossier ? `<button class="btn-icone" data-action="telecharger" type="button" aria-label="Télécharger ${esc(f.nom)}">${icone('telecharger', 18)}</button>` : ''}
            ${gerer || (deposerChantier && f.acces === 'chantier') ? `<button class="btn-icone" data-action="menu" type="button" aria-label="Actions sur ${esc(f.nom)}">${icone('modifier', 18)}</button>` : ''}
          </span>
        </li>`).join('') || `<li>${etatVide(archives ? 'sauvegarde' : 'document', archives ? 'Aucune archive' : recherche ? 'Aucun document trouvé' : 'Dossier vide',
          depotIci ? 'Envoyez des fichiers ou créez un dossier.' : '')}</li>`}
    </ul>`;

  /** Choix du niveau d'accès (et du chantier) dans une fenêtre */
  const champsAcces = (acces = dossierCourant?.acces || 'tous', chantierId = dossierCourant?.chantier_id) => `
    <label class="champ"><span>Qui peut voir ?</span>
      <select name="acces" id="dlg-acces">${Object.entries(docs.NIVEAUX)
        .filter(([cle]) => gerer || cle === 'chantier')
        .map(([cle, n]) => `<option value="${cle}" ${cle === acces ? 'selected' : ''}>${esc(n.texte)}</option>`).join('')}</select></label>
    <label class="champ" id="dlg-chantier-champ"><span>Chantier</span><select name="chantierId">${options(chantiers, chantierId || chantiers[0]?.id)}</select></label>`;
  const brancherAcces = (dlg) => {
    const maj = () => { dlg.querySelector('#dlg-chantier-champ').hidden = dlg.querySelector('#dlg-acces').value !== 'chantier'; };
    dlg.querySelector('#dlg-acces').addEventListener('change', maj); maj();
  };
  const action = async (fn, message) => {
    try { await fn(); if (message) toast(message); rafraichir(); } catch (err) { toast(err.message, 'erreur'); }
  };

  conteneur.querySelector('#form-recherche').addEventListener('submit', (e) => {
    e.preventDefault();
    const q = e.target.q.value.trim();
    allerA(q ? `#/documents?q=${encodeURIComponent(q)}` : '#/documents');
  });

  conteneur.querySelector('#btn-dossier')?.addEventListener('click', async () => {
    const v = await formulaire({
      titre: 'Nouveau dossier', ok: 'Créer',
      html: `<label class="champ"><span>Nom du dossier</span><input name="nom" required maxlength="120" placeholder="Ex. Contrats 2026"></label>${champsAcces()}`,
      apresOuverture: brancherAcces,
    });
    if (v) await action(() => docs.creerDossier(v.nom, dossierId, v.acces, v.chantierId), 'Dossier créé');
  });

  conteneur.querySelector('#champ-fichiers')?.addEventListener('change', async (e) => {
    const fichiers = [...e.target.files];
    e.target.value = '';
    if (!fichiers.length) return;
    // Niveau d'accès : celui du dossier par défaut ; demandé à la racine
    let acces = dossierCourant?.acces || 'tous'; let chantierId = dossierCourant?.chantier_id || null;
    if (!dossierCourant) {
      const v = await formulaire({ titre: `Envoyer ${fichiers.length} fichier(s)`, ok: 'Envoyer', html: champsAcces('tous'), apresOuverture: brancherAcces });
      if (!v) return;
      acces = v.acces; chantierId = v.chantierId;
    }
    const etat = conteneur.querySelector('#etat-envoi');
    etat.hidden = false;
    let reussis = 0;
    for (const [i, f] of fichiers.entries()) {
      etat.innerHTML = `<span class="roue"></span> Envoi ${i + 1} / ${fichiers.length} : ${esc(f.name)}`;
      try { await docs.envoyer(f, dossierId, acces, chantierId); reussis += 1; } catch (err) { toast(err.message, 'erreur'); }
    }
    toast(`${reussis} fichier(s) envoyé(s)`);
    rafraichir();
  });

  $$('[data-doc] [data-action]', conteneur).forEach((b) => b.addEventListener('click', async () => {
    const f = elements.find((x) => x.id === b.closest('[data-doc]').dataset.doc);
    const quoi = b.dataset.action;
    if (quoi === 'ouvrir' || quoi === 'telecharger') {
      try {
        const url = await docs.lien(f, { telecharger: quoi === 'telecharger' });
        window.open(url, '_blank', 'noopener');
      } catch (err) { toast(err.message, 'erreur'); }
      return;
    }
    if (quoi !== 'menu') return;
    const dossiers = gerer ? (await docs.tousLesDossiers()).filter((d) => d.id !== f.id) : [];
    const v = await formulaire({
      titre: f.nom, ok: 'Appliquer',
      html: `
        <label class="champ"><span>Nom</span><input name="nom" required maxlength="120" value="${esc(f.nom)}"></label>
        ${gerer ? `<label class="champ"><span>Dossier</span><select name="parent">
          <option value="">Racine des documents</option>
          ${dossiers.map((d) => `<option value="${esc(d.id)}" ${d.id === f.parent_id ? 'selected' : ''}>${esc(d.nom)}</option>`).join('')}</select></label>` : ''}
        ${champsAcces(f.acces, f.chantier_id)}
        <label class="case"><input type="checkbox" name="archive" ${f.archive ? 'checked' : ''}><span>Archivé (rangé dans « Archives », retirable à tout moment)</span></label>
        ${docs.peutSupprimer() ? `<label class="case case-danger"><input type="checkbox" name="supprimer"><span>Supprimer définitivement${f.est_dossier ? ' (avec tout son contenu)' : ''}</span></label>` : ''}`,
      apresOuverture: brancherAcces,
    });
    if (!v) return;
    if (v.supprimer) {
      if (!await confirmer(`Supprimer définitivement « ${f.nom} »${f.est_dossier ? ' et tout son contenu' : ''} ? Cette action est irréversible.`, { ok: 'Supprimer', danger: true })) return;
      return action(() => docs.supprimerDefinitivement(f), 'Supprimé définitivement');
    }
    await action(() => docs.modifier(f, {
      nom: v.nom.trim(), acces: v.acces, chantier_id: v.chantierId, archive: Boolean(v.archive),
      ...(gerer ? { parent_id: v.parent || null } : {}),
    }), 'Modifications enregistrées');
  }));
}
