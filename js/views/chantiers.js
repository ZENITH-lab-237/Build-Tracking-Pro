/**
 * views/chantiers.js — Liste des chantiers visibles par l'utilisateur,
 * avec recherche, filtre par statut et création d'un chantier.
 */

import * as store from '../store.js';
import * as auth from '../auth.js';
import { creerEtapesTypes } from '../etapes.js';
import { resumeBudget } from '../metier.js';
import { icone } from '../icones.js';
import { formulaire } from '../ui.js';
import { esc, dateFr, niveauBudget, pastille, toast, aujourdhui, $$ } from '../utils.js';
import { allerA, etatVide } from '../app.js';

export const STATUTS_CHANTIER = {
  preparation: { texte: 'En préparation', classe: 'info', icone: 'calendrier' },
  en_cours: { texte: 'En cours', classe: 'ok', icone: 'chantier' },
  suspendu: { texte: 'Suspendu', classe: 'attention', icone: 'alerte' },
  termine: { texte: 'Terminé', classe: 'neutre', icone: 'valider' },
};

export async function afficher(conteneur, { query }) {
  const voirBudget = auth.peut('voirBudget');
  const tous = auth.filtrerChantiersVisibles(await store.lister('chantiers')).sort((a, b) => a.nom.localeCompare(b.nom));
  const filtre = STATUTS_CHANTIER[query.statut] ? query.statut : '';
  const chantiers = tous.filter((c) => !filtre || c.statut === filtre);

  const cartes = [];
  for (const c of chantiers) {
    const budget = voirBudget ? await resumeBudget(c.id) : null;
    const n = budget ? niveauBudget(budget.pct) : null;
    const s = STATUTS_CHANTIER[c.statut] || STATUTS_CHANTIER.en_cours;
    cartes.push(`
      <a class="carte carte-lien chantier-carte" href="#/chantier/${esc(c.id)}" data-recherche="${esc(`${c.nom} ${c.ville} ${c.client}`.toLowerCase())}">
        <div class="ligne-titre">
          <div><strong>${esc(c.nom)}</strong><div class="meta">${icone('position', 14)}${esc(c.ville)} · ${esc(c.client)}</div></div>
          ${pastille(s.classe, s.icone, s.texte)}
        </div>
        <div class="mini-chiffres">
          <div><small>Avancement</small><strong>${c.avancement || 0} %</strong></div>
          ${budget ? `<div><small>Budget consommé</small><strong class="texte-${n.classe}">${budget.pct} %</strong></div>` : ''}
          <div><small>Fin prévue</small><strong>${dateFr(c.dateFinPrevue)}</strong></div>
        </div>
        <div class="jauge"><div class="jauge-remplie neutre" style="width:${Math.min(c.avancement || 0, 100)}%"></div></div>
      </a>`);
  }

  conteneur.innerHTML = `
    <div class="barre-outils">
      <label class="recherche">${icone('recherche', 18)}<input type="search" id="recherche" placeholder="Rechercher un chantier, une ville, un client" aria-label="Rechercher"></label>
      ${auth.peut('creerChantier') ? `<button class="btn btn-primaire" id="btn-nouveau" type="button">${icone('plus', 18)}Nouveau chantier</button>` : ''}
    </div>

    <nav class="filtres" aria-label="Filtrer par statut">
      <a href="#/chantiers" class="${!filtre ? 'actif' : ''}">Tous <span>${tous.length}</span></a>
      ${Object.entries(STATUTS_CHANTIER).map(([cle, s]) => `
        <a href="#/chantiers?statut=${cle}" class="${filtre === cle ? 'actif' : ''}">${esc(s.texte)} <span>${tous.filter((c) => c.statut === cle).length}</span></a>`).join('')}
    </nav>

    <div class="grille-cartes" id="liste-chantiers">
      ${cartes.join('') || etatVide('chantier', 'Aucun chantier', filtre ? 'Aucun chantier avec ce statut.' : 'Aucun chantier visible pour votre compte.')}
    </div>
  `;

  // Recherche instantanée (sans recharger l'écran)
  conteneur.querySelector('#recherche').addEventListener('input', (e) => {
    const texte = e.target.value.trim().toLowerCase();
    $$('[data-recherche]', conteneur).forEach((carte) => { carte.hidden = texte && !carte.dataset.recherche.includes(texte); });
  });

  conteneur.querySelector('#btn-nouveau')?.addEventListener('click', creerChantier);
}

/** Fenêtre de création d'un chantier */
async function creerChantier() {
  const voirMarges = auth.peut('voirMarges');
  const v = await formulaire({
    titre: 'Nouveau chantier',
    ok: 'Créer le chantier',
    html: `
      <label class="champ"><span>Nom du chantier</span><input name="nom" required maxlength="120" placeholder="Ex. Villa R+1 — Kribi"></label>
      <div class="grille-2">
        <label class="champ"><span>Client</span><input name="client" required maxlength="120"></label>
        <label class="champ"><span>Ville</span><input name="ville" required maxlength="60"></label>
      </div>
      <div class="grille-2">
        <label class="champ"><span>Début</span><input type="date" name="dateDebut" value="${aujourdhui()}" required></label>
        <label class="champ"><span>Fin prévue</span><input type="date" name="dateFinPrevue" required></label>
      </div>
      ${voirMarges ? `
        <fieldset class="encadre-sensible">
          <legend>${icone('cadenas', 15)} Données confidentielles</legend>
          <div class="grille-2">
            <label class="champ"><span>Montant du marché (FCFA)</span><input type="number" name="montantMarche" min="0" step="1000" inputmode="numeric"></label>
            <label class="champ"><span>Marge prévue (%)</span><input type="number" name="margePrevuePct" min="0" max="100" step="0.5" inputmode="decimal"></label>
          </div>
          <p class="aide">Enregistrées à part : visibles uniquement par la direction générale, la DAF et la comptabilité.</p>
        </fieldset>` : ''}
      <label class="case"><input type="checkbox" name="etapesTypes" checked>
        <span>Créer les étapes types de construction (installation, terrassement, fondations, gros œuvre, toiture,
          second œuvre, finitions), modifiables ensuite. L'avancement sera calculé à partir des étapes.</span></label>`,
    valider: (val) => (val.dateFinPrevue < val.dateDebut ? 'La date de fin doit être après la date de début.' : ''),
  });
  if (!v) return;

  // 1. Le chantier lui-même (visible par l'équipe)
  const chantier = await store.enregistrer('chantiers', {
    nom: v.nom.trim(), client: v.client.trim(), ville: v.ville.trim(),
    dateDebut: v.dateDebut, dateFinPrevue: v.dateFinPrevue, statut: 'preparation', avancement: 0,
  }, `Chantier créé : ${v.nom}`);

  // 2. Les données sensibles, dans une collection séparée (même id que le chantier)
  if (voirMarges && (v.montantMarche || v.margePrevuePct)) {
    await store.enregistrer('marges', {
      id: chantier.id, chantierId: chantier.id,
      montantMarche: Number(v.montantMarche || 0), margePrevuePct: Number(v.margePrevuePct || 0),
    }, `Marge enregistrée pour ${v.nom}`);
  }
  // 3. Les étapes de construction (proposées par défaut)
  if (v.etapesTypes) await creerEtapesTypes(chantier);
  toast(`Chantier « ${chantier.nom} » créé`);
  allerA(`#/chantier/${chantier.id}?onglet=${v.etapesTypes ? 'etapes' : 'infos'}`);
}
