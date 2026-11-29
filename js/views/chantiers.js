/**
 * views/chantiers.js — Liste des chantiers visibles par l'utilisateur
 * (+ création d'un chantier pour la direction).
 */

import * as store from '../store.js';
import * as auth from '../auth.js';
import { resumeBudget } from '../metier.js';
import { esc, dateFr, niveauBudget, lireFormulaire, toast, aujourdhui } from '../utils.js';
import { rafraichir } from '../app.js';

const STATUTS = { preparation: 'En préparation', en_cours: 'En cours', suspendu: 'Suspendu', termine: 'Terminé' };

export async function afficher(conteneur) {
  const chantiers = auth.filtrerChantiersVisibles(await store.lister('chantiers'))
    .sort((a, b) => a.nom.localeCompare(b.nom));

  const cartes = [];
  for (const c of chantiers) {
    const budget = await resumeBudget(c.id);
    const niveau = niveauBudget(budget.pct);
    cartes.push(`
      <a class="carte carte-lien" href="#/chantier/${esc(c.id)}">
        <div class="ligne-titre">
          <strong>🏗️ ${esc(c.nom)}</strong>
          <span class="statut statut-${niveau.classe}">${niveau.icone} ${budget.pct} % budget</span>
        </div>
        <div class="mini-stats">
          <span>📍 ${esc(c.ville)}</span>
          <span>${esc(STATUTS[c.statut] || c.statut)}</span>
          <span>Fin prévue : ${dateFr(c.dateFinPrevue)}</span>
          <span>Avancement : ${c.avancement || 0} %</span>
        </div>
      </a>`);
  }

  conteneur.innerHTML = `
    <div class="ligne-titre">
      <h1>🏗️ Chantiers</h1>
      ${auth.peut('creerChantier') ? '<button class="btn" id="btn-nouveau" type="button">➕ Nouveau</button>' : ''}
    </div>

    <form id="form-chantier" class="carte formulaire" hidden>
      <h2>Nouveau chantier</h2>
      <label>Nom du chantier<input name="nom" required maxlength="120" placeholder="Ex. Villa R+1 — Kribi"></label>
      <label>Client<input name="client" required maxlength="120"></label>
      <label>Ville<input name="ville" required maxlength="60"></label>
      <div class="deux-colonnes">
        <label>Début<input type="date" name="dateDebut" value="${aujourdhui()}" required></label>
        <label>Fin prévue<input type="date" name="dateFinPrevue" required></label>
      </div>
      <label>🔒 Montant du marché (FCFA)<input type="number" name="montantMarche" min="0" step="1000" inputmode="numeric"></label>
      <label>🔒 Marge prévue (%)<input type="number" name="margePrevuePct" min="0" max="100" step="0.5" inputmode="decimal"></label>
      <p class="aide">Les champs 🔒 sont enregistrés à part et ne sont visibles que par la direction et le comptable.</p>
      <div class="boutons">
        <button class="btn" type="submit">Enregistrer</button>
        <button class="btn btn-secondaire" type="button" id="btn-annuler">Annuler</button>
      </div>
    </form>

    ${cartes.join('') || '<div class="carte vide">Aucun chantier visible.</div>'}
  `;

  const form = conteneur.querySelector('#form-chantier');
  conteneur.querySelector('#btn-nouveau')?.addEventListener('click', () => { form.hidden = false; form.nom.focus(); });
  conteneur.querySelector('#btn-annuler')?.addEventListener('click', () => { form.hidden = true; });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = lireFormulaire(form);
    const u = auth.utilisateurCourant();

    // 1. Le chantier lui-même (visible par l'équipe)
    const chantier = await store.enregistrer('chantiers', {
      nom: v.nom.trim(), client: v.client.trim(), ville: v.ville.trim(),
      dateDebut: v.dateDebut, dateFinPrevue: v.dateFinPrevue,
      statut: 'preparation', avancement: 0,
    }, `Chantier créé : ${v.nom}`);

    // 2. Les données sensibles, dans une collection séparée (même id que le chantier)
    if (v.montantMarche || v.margePrevuePct) {
      await store.enregistrer('marges', {
        id: chantier.id, chantierId: chantier.id,
        montantMarche: Number(v.montantMarche || 0), margePrevuePct: Number(v.margePrevuePct || 0),
      }, `Marge enregistrée pour ${v.nom}`);
    }

    toast(`Chantier « ${chantier.nom} » créé par ${u.nom}`);
    rafraichir();
  });
}
