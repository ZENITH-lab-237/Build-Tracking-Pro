/**
 * views/etapes.js — Onglet « Étapes » d'un chantier (version 0.15).
 *
 * Liste des étapes de construction : poids, dates prévues, avancement, retard.
 * L'avancement du chantier est calculé à partir des étapes (js/etapes.js).
 *   - Planifier (ajouter, modifier, supprimer, étapes types) : DG, directeur technique, directeur des travaux, conducteur.
 *   - Faire avancer une étape : aussi le chef de chantier.
 */
import * as store from '../store.js';
import * as auth from '../auth.js';
import { icone } from '../icones.js';
import { formulaire, confirmer } from '../ui.js';
import { esc, dateFr, toast, pastille, $$ } from '../utils.js';
import { rafraichir, etatVide } from '../app.js';
import { etapesDu, avancementPondere, recalculerAvancement, creerEtapesTypes, statutEtape, enRetard, STATUTS_ETAPE } from '../etapes.js';

export async function ongletEtapes(zone, chantier) {
  const etapes = await etapesDu(chantier.id);
  const membre = auth.estMembre(chantier.id);
  const planifier = auth.peut('planifierEtapes') && membre;
  const avancer = auth.peut('modifierAvancement') && membre;
  const totalPoids = etapes.reduce((s, e) => s + (Number(e.poids) || 0), 0);
  const calcule = avancementPondere(etapes);

  zone.innerHTML = `
    <div class="carte">
      <div class="ligne-titre">
        <h3>${icone('calendrier', 18)} Étapes de construction</h3>
        ${planifier ? `<div class="actions-ligne">
          ${!etapes.length ? `<button class="btn btn-secondaire btn-petit" id="btn-etapes-types" type="button">${icone('catalogue', 16)}Étapes types</button>` : ''}
          <button class="btn btn-primaire btn-petit" id="btn-etape" type="button">${icone('plus', 16)}Ajouter une étape</button></div>` : ''}
      </div>
      ${etapes.length ? `
        <p class="aide">Avancement du chantier calculé à partir des étapes : <strong>${calcule ?? 0} %</strong>
          (chaque étape compte selon son poids${totalPoids !== 100 ? ` ; total des poids : ${totalPoids} %, idéalement 100 %` : ''}).</p>`
        : `<p class="aide">Aucune étape pour l'instant.${planifier ? ' Ajoutez les étapes du chantier, ou partez des étapes types d\'un bâtiment.' : ''}
            L'avancement du chantier est alors calculé automatiquement.</p>`}
      <ol class="liste-etapes">
        ${etapes.map((e) => {
          const st = STATUTS_ETAPE[statutEtape(e)];
          return `
          <li class="etape" data-etape="${esc(e.id)}">
            <div class="etape-tete">
              <strong>${esc(e.nom)}</strong>
              ${enRetard(e) ? pastille('critique', 'alerte', 'En retard') : pastille(st.classe, st.icone, st.texte)}
            </div>
            <p class="meta">${e.dateDebutPrevue ? `${dateFr(e.dateDebutPrevue)} → ${dateFr(e.dateFinPrevue)}` : 'Dates non fixées'} · poids ${Number(e.poids) || 0} %</p>
            <div class="etape-avancement">
              <div class="jauge"><div class="jauge-remplie ${enRetard(e) ? 'critique' : 'neutre'}" style="width:${Math.min(Number(e.avancement) || 0, 100)}%"></div></div>
              <span class="etape-pct">${Number(e.avancement) || 0} %</span>
            </div>
            ${avancer || planifier ? `<div class="actions-carte">
              ${avancer ? `<button class="btn btn-secondaire btn-petit" data-action="avancer" type="button">${icone('activite', 16)}Avancement</button>` : ''}
              ${planifier ? `<button class="btn btn-fantome btn-petit" data-action="modifier" type="button">${icone('modifier', 16)}Modifier</button>
                <button class="btn btn-fantome btn-petit" data-action="supprimer" type="button" aria-label="Supprimer l'étape ${esc(e.nom)}">${icone('supprimer', 16)}</button>` : ''}
            </div>` : ''}
          </li>`;
        }).join('')}
      </ol>
      ${!etapes.length && !planifier ? etatVide('calendrier', 'Pas encore d\'étapes', 'Le conducteur de travaux ou la direction les ajoute.') : ''}
    </div>`;

  const apres = async (message) => {
    await recalculerAvancement(await store.obtenir('chantiers', chantier.id));
    toast(message);
    rafraichir();
  };

  /** Fenêtre d'ajout / modification d'une étape (planification) */
  const editer = async (e) => {
    const v = await formulaire({
      titre: e ? 'Modifier l\'étape' : 'Nouvelle étape',
      ok: 'Enregistrer',
      html: `
        <label class="champ"><span>Nom de l'étape</span><input name="nom" required maxlength="100" value="${esc(e?.nom || '')}" placeholder="Ex. Coulage de la dalle R+1"></label>
        <div class="grille-2">
          <label class="champ"><span>Poids dans le chantier (%)</span><input type="number" name="poids" required min="0" max="100" step="1" value="${e?.poids ?? ''}" inputmode="numeric"></label>
          <label class="champ"><span>Ordre</span><input type="number" name="ordre" min="1" step="1" value="${e?.ordre ?? etapes.length + 1}" inputmode="numeric"></label>
        </div>
        <div class="grille-2">
          <label class="champ"><span>Début prévu</span><input type="date" name="dateDebutPrevue" value="${esc(e?.dateDebutPrevue || chantier.dateDebut || '')}"></label>
          <label class="champ"><span>Fin prévue</span><input type="date" name="dateFinPrevue" value="${esc(e?.dateFinPrevue || chantier.dateFinPrevue || '')}"></label>
        </div>
        <p class="aide">Le poids indique la part de l'étape dans le chantier : l'ensemble des étapes fait idéalement 100 %.</p>`,
      valider: (val) => (val.dateFinPrevue && val.dateDebutPrevue && val.dateFinPrevue < val.dateDebutPrevue ? 'La fin prévue doit être après le début.' : ''),
    });
    if (!v) return;
    await store.enregistrer('etapes', {
      ...(e || { avancement: 0 }), chantierId: chantier.id, nom: v.nom.trim(), poids: Number(v.poids),
      ordre: Number(v.ordre) || etapes.length + 1, dateDebutPrevue: v.dateDebutPrevue, dateFinPrevue: v.dateFinPrevue,
    }, `Étape « ${v.nom.trim()} » ${e ? 'modifiée' : 'ajoutée'} (${chantier.nom})`);
    await apres(e ? 'Étape modifiée' : 'Étape ajoutée');
  };

  zone.querySelector('#btn-etape')?.addEventListener('click', () => editer(null));
  zone.querySelector('#btn-etapes-types')?.addEventListener('click', async () => {
    if (!await confirmer('Créer les 7 étapes types d\'un bâtiment (installation, terrassement, fondations, gros œuvre, toiture, second œuvre, finitions) ? Vous pourrez les modifier.', { ok: 'Créer les étapes' })) return;
    await creerEtapesTypes(chantier);
    await apres('Étapes types créées');
  });

  $$('[data-etape] [data-action]', zone).forEach((b) => b.addEventListener('click', async () => {
    const e = etapes.find((x) => x.id === b.closest('[data-etape]').dataset.etape);
    const action = b.dataset.action;
    if (action === 'modifier') return editer(e);
    if (action === 'supprimer') {
      if (!await confirmer(`Supprimer l'étape « ${e.nom} » ? L'avancement du chantier sera recalculé.`, { ok: 'Supprimer', danger: true })) return;
      await store.supprimer('etapes', e.id, `Étape « ${e.nom} » supprimée (${chantier.nom})`);
      return apres('Étape supprimée');
    }
    if (action === 'avancer') {
      const v = await formulaire({
        titre: e.nom, ok: 'Enregistrer',
        html: `<label class="champ"><span>Avancement de l'étape : <output id="val-etape">${Number(e.avancement) || 0}</output> %</span>
                 <input type="range" name="avancement" min="0" max="100" step="5" value="${Number(e.avancement) || 0}"></label>`,
        apresOuverture: (dlg) => {
          const r = dlg.querySelector('input[name=avancement]');
          r.addEventListener('input', () => { dlg.querySelector('#val-etape').textContent = r.value; });
        },
      });
      if (!v) return;
      await store.enregistrer('etapes', { ...e, avancement: Number(v.avancement) },
        `Étape « ${e.nom} » : ${Number(e.avancement) || 0} % → ${v.avancement} % (${chantier.nom})`);
      return apres('Avancement de l\'étape enregistré');
    }
  }));
}
