/**
 * views/chantier.js — Fiche d'un chantier, organisée en onglets :
 *   Budget   : budget prévu par lot comparé aux dépenses réelles (module prioritaire de la V1)
 *   Dépenses : saisie (avec photo du justificatif) et liste des coûts réels
 *   Rapports : rapports journaliers du chantier
 *   Infos    : avancement, statut, équipe, marge (si autorisé)
 *
 * L'onglet affiché est choisi par l'adresse : #/chantier/ch_1?onglet=depenses
 * Les équipes de chantier (rôle "equipe") ne voient ni le budget ni les dépenses.
 */

import * as store from '../store.js';
import * as auth from '../auth.js';
import { resumeBudget } from '../metier.js';
import { icone } from '../icones.js';
import { formulaire, confirmer, information } from '../ui.js';
import { reduireImage, estImageSure } from '../images.js';
import { esc, fcfa, dateFr, aujourdhui, niveauBudget, pastille, toast, options, initiales, $$ } from '../utils.js';
import { exporterCsv, lireCsv, lireMontant } from '../export.js';
import { rafraichir, etatVide } from '../app.js';
import { STATUTS_CHANTIER } from './chantiers.js';
import * as serveur from '../serveur.js';
import { METEOS } from './rapport.js';
import { ongletEtapes } from './etapes.js';
import { etapesDu } from '../etapes.js';

export async function afficher(conteneur, { id, query }) {
  const chantier = await store.obtenir('chantiers', id);

  // Contrôle d'accès (côté écran) : seulement les membres du chantier
  if (!chantier || !auth.estMembre(id)) {
    conteneur.innerHTML = etatVide('cadenas', 'Chantier non accessible', 'Ce chantier n\'existe pas ou vous n\'en faites pas partie.');
    return;
  }

  const voirBudget = auth.peut('voirBudget');
  const onglets = [
    ...(voirBudget ? [['budget', 'Budget', 'depense'], ['depenses', 'Dépenses', 'document']] : []),
    ['etapes', 'Étapes', 'calendrier'],
    ['rapports', 'Rapports', 'rapport'],
    ['infos', 'Infos et équipe', 'info'],
  ];
  const onglet = onglets.some(([cle]) => cle === query.onglet) ? query.onglet : onglets[0][0];
  const budget = voirBudget ? await resumeBudget(id) : null;
  const statut = STATUTS_CHANTIER[chantier.statut] || STATUTS_CHANTIER.en_cours;

  conteneur.innerHTML = `
    <a class="retour" href="#/chantiers">${icone('gauche', 18)}Chantiers</a>
    <section class="fiche-entete">
      <div>
        <h2>${esc(chantier.nom)}</h2>
        <p class="meta">${icone('position', 14)}${esc(chantier.ville)} · ${esc(chantier.client)}</p>
      </div>
      ${pastille(statut.classe, statut.icone, statut.texte)}
      <div class="fiche-chiffres">
        <div><small>Avancement</small><strong>${chantier.avancement || 0} %</strong></div>
        ${budget ? `<div><small>Budget consommé</small><strong class="texte-${niveauBudget(budget.pct).classe}">${budget.pct} %</strong></div>` : ''}
        <div><small>Fin prévue</small><strong>${dateFr(chantier.dateFinPrevue)}</strong></div>
      </div>
    </section>

    <nav class="onglets" aria-label="Sections du chantier">
      ${onglets.map(([cle, texte, ic]) => `<a href="#/chantier/${esc(id)}?onglet=${cle}" class="${cle === onglet ? 'actif' : ''}">${icone(ic, 17)}${texte}</a>`).join('')}
    </nav>

    <div id="contenu-onglet"></div>
  `;

  const zone = conteneur.querySelector('#contenu-onglet');
  if (onglet === 'budget') await ongletBudget(zone, chantier, budget);
  if (onglet === 'depenses') await ongletDepenses(zone, chantier, budget);
  if (onglet === 'etapes') await ongletEtapes(zone, chantier);
  if (onglet === 'rapports') await ongletRapports(zone, chantier);
  if (onglet === 'infos') await ongletInfos(zone, chantier);
}

/* ------------------------------------------------------------------ */
/* BUDGET                                                              */
/* ------------------------------------------------------------------ */
async function ongletBudget(zone, chantier, budget) {
  const modifiable = auth.peut('modifierBudget') && auth.estMembre(chantier.id);
  const nTotal = niveauBudget(budget.pct);

  zone.innerHTML = `
    <div class="tuiles tuiles-3">
      <div class="tuile"><span class="tuile-label">Budget prévu</span><span class="tuile-valeur">${fcfa(budget.prevu)}</span></div>
      <div class="tuile"><span class="tuile-label">Dépensé</span><span class="tuile-valeur">${fcfa(budget.reel)}</span>
        <span class="tuile-detail">${pastille(nTotal.classe, nTotal.icone, `${budget.pct} %`)}</span></div>
      <div class="tuile"><span class="tuile-label">Reste disponible</span><span class="tuile-valeur ${budget.reste < 0 ? 'texte-critique' : ''}">${fcfa(budget.reste)}</span></div>
    </div>

    <div class="barre-outils">
      ${auth.peut('exporter') ? `<button class="btn btn-secondaire" id="btn-export-budget" type="button">${icone('telecharger', 18)}Exporter</button>` : ''}
      ${modifiable ? `
        <button class="btn btn-secondaire" id="btn-import" type="button">${icone('importer', 18)}Importer un DQE</button>
        <button class="btn btn-fantome" id="btn-modele" type="button">${icone('document', 18)}Modèle d'import</button>
        <input type="file" id="fichier-import" accept=".csv,text/csv" hidden>
        <button class="btn btn-primaire" id="btn-ajout-ligne" type="button">${icone('plus', 18)}Ligne de budget</button>` : ''}
    </div>

    <div class="carte liste-lignes">
      ${budget.lignes.map((l) => {
        const n = niveauBudget(l.pct);
        return `
        <div class="ligne-budget">
          <div class="ligne-titre">
            <strong>${esc(l.libelle)}</strong>
            <div class="ligne-actions">
              ${pastille(n.classe, n.icone, `${l.pct} %`)}
              ${modifiable ? `<button class="btn-icone" data-modifier="${esc(l.id)}" type="button" aria-label="Modifier ${esc(l.libelle)}">${icone('modifier', 18)}</button>` : ''}
              ${auth.peut('supprimerBudget') ? `<button class="btn-icone" data-supprimer="${esc(l.id)}" type="button" aria-label="Supprimer ${esc(l.libelle)}">${icone('supprimer', 18)}</button>` : ''}
            </div>
          </div>
          <div class="jauge"><div class="jauge-remplie ${n.classe}" style="width:${Math.min(l.pct, 100)}%"></div></div>
          <div class="mini-chiffres">
            <div><small>Prévu</small><strong>${fcfa(l.montantPrevu)}</strong></div>
            <div><small>Réel</small><strong>${fcfa(l.reel)}</strong></div>
            <div><small>Reste</small><strong class="${l.reste < 0 ? 'texte-critique' : ''}">${fcfa(l.reste)}</strong></div>
          </div>
        </div>`;
      }).join('') || etatVide('depense', 'Aucune ligne de budget', 'Ajoutez une ligne ou importez votre DQE (fichier Excel enregistré en CSV).')}
    </div>
  `;

  zone.querySelector('#btn-export-budget')?.addEventListener('click', () => {
    exporterCsv(`budget_${chantier.nom}.csv`, [
      { titre: 'Lot', valeur: (l) => l.libelle },
      { titre: 'Prévu (FCFA)', valeur: (l) => l.montantPrevu },
      { titre: 'Réel (FCFA)', valeur: (l) => l.reel },
      { titre: 'Reste (FCFA)', valeur: (l) => l.reste },
      { titre: '% consommé', valeur: (l) => l.pct },
    ], budget.lignes);
  });

  // Suppression d'une ligne : seulement si aucune dépense n'y est rattachée
  $$('[data-supprimer]', zone).forEach((b) => b.addEventListener('click', async () => {
    const ligne = budget.lignes.find((l) => l.id === b.dataset.supprimer);
    if (ligne.reel > 0) {
      await information({ titre: 'Suppression impossible', html: `<p>Des dépenses (${esc(fcfa(ligne.reel))}) sont rattachées à « ${esc(ligne.libelle)} ». Mettez plutôt son montant prévu à jour.</p>` });
      return;
    }
    if (!await confirmer(`Supprimer la ligne « ${ligne.libelle} » ?`, { ok: 'Supprimer', danger: true })) return;
    await store.supprimer('lignesBudget', ligne.id, `Ligne de budget supprimée : ${ligne.libelle}`);
    toast('Ligne supprimée');
    rafraichir();
  }));

  if (!modifiable) return;

  zone.querySelector('#btn-modele').addEventListener('click', () => {
    exporterCsv('modele_import_budget.csv', [
      { titre: 'Libellé', valeur: (l) => l[0] },
      { titre: 'Montant prévu', valeur: (l) => l[1] },
    ], [['Installation de chantier', 5000000], ['Gros œuvre', 40000000]]);
  });

  // Import d'un fichier CSV (colonne 1 = libellé, colonne 2 = montant)
  const champFichier = zone.querySelector('#fichier-import');
  zone.querySelector('#btn-import').addEventListener('click', () => champFichier.click());
  champFichier.addEventListener('change', async () => {
    const fichier = champFichier.files[0];
    champFichier.value = '';
    if (!fichier) return;
    const lignes = await lireCsv(fichier);
    // On ignore la ligne d'en-tête : la 2e cellule doit être un nombre
    const donnees = lignes.filter((l) => l.length >= 2 && l[0].trim() && !isNaN(lireMontant(l[1])));
    if (!donnees.length) { toast('Aucune ligne valide (colonnes attendues : Libellé ; Montant)', 'erreur'); return; }
    const total = donnees.reduce((t, l) => t + lireMontant(l[1]), 0);
    if (!await confirmer(`Importer ${donnees.length} ligne(s) pour un total de ${fcfa(total)} dans « ${chantier.nom} » ?`, { titre: 'Import du DQE', ok: 'Importer' })) return;

    for (const [i, l] of donnees.entries()) {
      await store.enregistrer('lignesBudget', {
        chantierId: chantier.id, libelle: l[0].trim().slice(0, 120), montantPrevu: lireMontant(l[1]), ordre: budget.lignes.length + i,
      }, `Ligne de budget importée : ${l[0]}`);
    }
    toast(`${donnees.length} ligne(s) importée(s)`);
    rafraichir();
  });

  // Ajout et modification d'une ligne : même fenêtre
  const editer = async (ligne) => {
    const v = await formulaire({
      titre: ligne ? 'Modifier la ligne de budget' : 'Nouvelle ligne de budget',
      ok: 'Enregistrer',
      html: `
        <label class="champ"><span>Libellé (lot)</span><input name="libelle" required maxlength="120" value="${esc(ligne?.libelle || '')}" placeholder="Ex. Étanchéité toiture"></label>
        <label class="champ"><span>Montant prévu (FCFA)</span><input type="number" name="montantPrevu" required min="0" step="1" inputmode="numeric" value="${ligne ? ligne.montantPrevu : ''}"></label>
        ${ligne ? `<p class="aide">Déjà dépensé sur cette ligne : ${esc(fcfa(ligne.reel))}.</p>` : ''}`,
    });
    if (!v) return;
    const montant = Number(v.montantPrevu);
    if (ligne) {
      const { reel, reste, pct, ...brute } = ligne; // on n'enregistre pas les valeurs calculées
      await store.enregistrer('lignesBudget', { ...brute, libelle: v.libelle.trim(), montantPrevu: montant },
        `Budget « ${v.libelle} » : ${fcfa(ligne.montantPrevu)} → ${fcfa(montant)}`);
    } else {
      await store.enregistrer('lignesBudget', { chantierId: chantier.id, libelle: v.libelle.trim(), montantPrevu: montant, ordre: budget.lignes.length },
        `Ligne de budget ajoutée : ${v.libelle}`);
    }
    toast('Budget enregistré');
    rafraichir();
  };
  zone.querySelector('#btn-ajout-ligne').addEventListener('click', () => editer(null));
  $$('[data-modifier]', zone).forEach((b) => b.addEventListener('click', () => editer(budget.lignes.find((l) => l.id === b.dataset.modifier))));
}

/* ------------------------------------------------------------------ */
/* DÉPENSES                                                            */
/* ------------------------------------------------------------------ */
async function ongletDepenses(zone, chantier, budget) {
  const peutSaisir = auth.peut('saisirDepense') && auth.estMembre(chantier.id);
  const utilisateurs = await store.lister('utilisateurs');
  const nomDe = (uid) => utilisateurs.find((u) => u.id === uid)?.nom || '—';
  const depenses = [...budget.depenses].sort((a, b) => b.date.localeCompare(a.date) || (b.creeLe || '').localeCompare(a.creeLe || ''));
  const libelleLigne = (lid) => budget.lignes.find((l) => l.id === lid)?.libelle || '—';
  let justificatif = '';

  zone.innerHTML = `
    <div class="grille-formulaire">
      ${peutSaisir ? `
        <form id="form-depense" class="carte formulaire">
          <h3>Nouvelle dépense</h3>
          <label class="champ"><span>Poste de budget</span>
            <select name="ligneBudgetId" required><option value="">Choisir…</option>${options(budget.lignes, null, 'id', 'libelle')}</select>
          </label>
          <label class="champ"><span>Description</span><input name="libelle" required maxlength="150" placeholder="Ex. Location bétonnière 3 jours"></label>
          <div class="grille-2">
            <label class="champ"><span>Montant (FCFA)</span><input type="number" name="montant" required min="1" step="1" inputmode="numeric"></label>
            <label class="champ"><span>Date</span><input type="date" name="date" value="${aujourdhui()}" max="${aujourdhui()}" required></label>
          </div>
          <label class="champ"><span>Fournisseur (facultatif)</span><input name="fournisseur" maxlength="100"></label>
          <div class="champ-photo">
            <label class="btn btn-secondaire">${icone('photo', 18)}Photo du justificatif
              <input type="file" id="photo-justif" accept="image/*" capture="environment" hidden>
            </label>
            <div id="apercu-justif"></div>
          </div>
          <button class="btn btn-primaire btn-bloc" type="submit">Enregistrer la dépense</button>
          <p class="aide">${icone('horsLigne', 14)} Fonctionne sans réseau : envoi automatique au retour de la connexion.</p>
        </form>` : ''}

      <section>
        <div class="ligne-titre">
          <h3 class="section-titre">Dépenses <span class="compteur-titre">${depenses.length}</span></h3>
          ${auth.peut('exporter') ? `<button class="btn btn-fantome btn-petit" id="btn-export-dep" type="button">${icone('telecharger', 16)}Exporter</button>` : ''}
        </div>
        <ul class="liste carte">
          ${depenses.map((d) => `
            <li class="element">
              <span class="element-icone">${icone('depense', 18)}</span>
              <div class="element-texte">
                <strong>${esc(d.libelle)}</strong>
                <span class="meta">${dateFr(d.date)} · ${esc(libelleLigne(d.ligneBudgetId))}${d.fournisseur ? ` · ${esc(d.fournisseur)}` : ''} · ${esc(nomDe(d.creePar))}</span>
              </div>
              <div class="element-fin">
                <strong class="num">${fcfa(d.montant)}</strong>
                ${estImageSure(d.justificatif) ? `<button class="btn-icone" data-justif="${esc(d.id)}" type="button" aria-label="Voir le justificatif">${icone('image', 18)}</button>` : ''}
              </div>
            </li>`).join('') || `<li>${etatVide('document', 'Aucune dépense')}</li>`}
        </ul>
      </section>
    </div>
  `;

  zone.querySelector('#btn-export-dep')?.addEventListener('click', () => {
    exporterCsv(`depenses_${chantier.nom}.csv`, [
      { titre: 'Date', valeur: (d) => d.date },
      { titre: 'Poste', valeur: (d) => libelleLigne(d.ligneBudgetId) },
      { titre: 'Description', valeur: (d) => d.libelle },
      { titre: 'Fournisseur', valeur: (d) => d.fournisseur || '' },
      { titre: 'Montant (FCFA)', valeur: (d) => d.montant },
      { titre: 'Justificatif', valeur: (d) => (d.justificatif ? 'oui' : 'non') },
      { titre: 'Saisi par', valeur: (d) => nomDe(d.creePar) },
    ], depenses);
  });

  // Voir un justificatif en grand
  $$('[data-justif]', zone).forEach((b) => b.addEventListener('click', () => {
    const d = depenses.find((x) => x.id === b.dataset.justif);
    information({ titre: 'Justificatif', html: `<img class="image-pleine" src="${d.justificatif}" alt="Justificatif de la dépense">`, ok: 'Fermer' });
  }));

  const form = zone.querySelector('#form-depense');
  if (!form) return;

  form.querySelector('#photo-justif').addEventListener('change', async (e) => {
    const fichier = e.target.files[0];
    if (!fichier) return;
    try {
      justificatif = await reduireImage(fichier, { tailleMax: 1400 });
      form.querySelector('#apercu-justif').innerHTML = `<img class="vignette" src="${justificatif}" alt="Aperçu du justificatif">`;
    } catch { toast('Impossible de lire la photo', 'erreur'); }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(form).entries());
    const montant = Number(v.montant);
    const ligne = budget.lignes.find((l) => l.id === v.ligneBudgetId);

    await store.enregistrer('depenses', {
      chantierId: chantier.id, ligneBudgetId: v.ligneBudgetId, libelle: v.libelle.trim(),
      montant, date: v.date, fournisseur: v.fournisseur.trim(), justificatif,
    }, `Dépense : ${v.libelle} (${fcfa(montant)})`);

    // Alerte immédiate si cette dépense fait dépasser le budget de la ligne
    if (ligne && ligne.reel + montant > ligne.montantPrevu) toast(`Le poste « ${ligne.libelle} » dépasse son budget`, 'erreur');
    else toast('Dépense enregistrée');
    rafraichir();
  });
}

/* ------------------------------------------------------------------ */
/* RAPPORTS                                                            */
/* ------------------------------------------------------------------ */
async function ongletRapports(zone, chantier) {
  const rapports = (await store.lister('rapports', (r) => r.chantierId === chantier.id))
    .sort((a, b) => b.date.localeCompare(a.date));

  zone.innerHTML = `
    ${auth.peut('rapportJournalier') ? `<a class="btn btn-primaire" href="#/rapport/nouveau?chantier=${esc(chantier.id)}">${icone('plus', 18)}Rapport du jour</a>` : ''}
    <ul class="liste carte">
      ${rapports.map((r) => `
        <li><a class="element element-lien" href="#/rapport/${esc(r.id)}">
          <span class="element-icone">${icone(METEOS[r.meteo]?.icone || 'rapport', 18)}</span>
          <div class="element-texte">
            <strong>${dateFr(r.date)}</strong>
            <span class="meta">${esc((r.travaux || '').slice(0, 110))}</span>
          </div>
          <div class="element-fin"><span class="meta">${Number(r.effectif) || 0} pers.</span>${icone('droite', 18)}</div>
        </a></li>`).join('') || `<li>${etatVide('rapport', 'Aucun rapport', 'Aucun rapport journalier pour ce chantier.')}</li>`}
    </ul>`;
}

/* ------------------------------------------------------------------ */
/* INFOS : avancement, statut, équipe, marge                           */
/* ------------------------------------------------------------------ */
async function ongletInfos(zone, chantier) {
  const peutAvancement = auth.peut('modifierAvancement') && auth.estMembre(chantier.id);
  // Avec des étapes, l'avancement est CALCULÉ (onglet Étapes) : seul le statut se modifie ici
  const avecEtapes = (await etapesDu(chantier.id)).length > 0;
  const peutEquipe = auth.peut('gererEquipes');
  const marge = auth.peut('voirMarges') ? await store.obtenir('marges', chantier.id) : null;
  const utilisateurs = await store.lister('utilisateurs', (u) => u.actif !== false);
  const equipe = utilisateurs.filter((u) => (u.chantiers || []).includes(chantier.id));
  // Personnes qu'on peut affecter : celles qui ne voient pas déjà tous les chantiers
  const affectables = utilisateurs.filter((u) => !auth.peut('voirTousChantiers', u) && u.role !== 'developpeur');

  zone.innerHTML = `
    <div class="grille-formulaire">
      <div>
        <div class="carte">
          <h3>Informations</h3>
          <dl class="infos">
            <dt>Client</dt><dd>${esc(chantier.client)}</dd>
            <dt>Ville</dt><dd>${esc(chantier.ville)}</dd>
            <dt>Début</dt><dd>${dateFr(chantier.dateDebut)}</dd>
            <dt>Fin prévue</dt><dd>${dateFr(chantier.dateFinPrevue)}</dd>
          </dl>
        </div>

        ${marge ? `
          <div class="carte carte-sensible">
            <h3>${icone('cadenas', 18)} Données confidentielles</h3>
            <dl class="infos">
              <dt>Montant du marché</dt><dd>${fcfa(marge.montantMarche)}</dd>
              <dt>Marge prévue</dt><dd>${marge.margePrevuePct} % · ${fcfa(marge.montantMarche * marge.margePrevuePct / 100)}</dd>
            </dl>
            <p class="aide">Visible uniquement par la direction générale, la DAF et la comptabilité.</p>
          </div>` : ''}

        ${peutAvancement ? `
          <form id="form-avancement" class="carte formulaire">
            <h3>Avancement physique</h3>
            ${avecEtapes ? `<p class="aide">Avancement : <strong>${chantier.avancement || 0} %</strong>, calculé à partir des
                <a href="#/chantier/${esc(chantier.id)}?onglet=etapes">étapes de construction</a>.</p>
                <input type="hidden" name="avancement" value="${chantier.avancement || 0}">`
              : `<label class="champ"><span>Avancement : <output id="val-avancement">${chantier.avancement || 0}</output> %</span>
              <input type="range" name="avancement" min="0" max="100" step="5" value="${chantier.avancement || 0}">
            </label>`}
            <label class="champ"><span>Statut</span>
              <select name="statut">${Object.entries(STATUTS_CHANTIER).map(([cle, s]) => `<option value="${cle}" ${cle === chantier.statut ? 'selected' : ''}>${esc(s.texte)}</option>`).join('')}</select>
            </label>
            <button class="btn btn-primaire" type="submit">Mettre à jour</button>
          </form>` : ''}
      </div>

      <div class="carte">
        <div class="ligne-titre">
          <h3>Équipe du chantier</h3>
          ${peutEquipe ? `<button class="btn btn-secondaire btn-petit" id="btn-equipe" type="button">${icone('equipe', 16)}Gérer</button>` : ''}
        </div>
        <p class="aide">Seuls les membres voient ce chantier. La direction, la DAF, la comptabilité, le secrétariat, le directeur technique, le directeur des travaux, les achats et le QHSE voient tous les chantiers.</p>
        <ul class="liste">
          ${equipe.map((u) => `
            <li class="element">
              <span class="avatar">${esc(initiales(u.nom))}</span>
              <div class="element-texte"><strong>${esc(u.nom)}</strong><span class="meta">${esc(u.fonction || auth.ROLES[u.role]?.libelle)}</span></div>
            </li>`).join('') || `<li>${etatVide('equipe', 'Aucun membre')}</li>`}
        </ul>
      </div>
    </div>
  `;

  const curseur = zone.querySelector('input[name="avancement"]');
  curseur?.addEventListener('input', () => { zone.querySelector('#val-avancement').textContent = curseur.value; });

  zone.querySelector('#form-avancement')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.target).entries());
    await store.enregistrer('chantiers', { ...chantier, avancement: Number(v.avancement), statut: v.statut },
      `Avancement ${chantier.avancement || 0} % → ${v.avancement} % (${chantier.nom})`);
    toast('Avancement mis à jour');
    rafraichir();
  });

  zone.querySelector('#btn-equipe')?.addEventListener('click', async () => {
    const v = await formulaire({
      titre: `Équipe — ${chantier.nom}`,
      ok: 'Enregistrer l\'équipe',
      html: `<div class="liste-cases">${affectables.map((u) => `
        <label class="case">
          <input type="checkbox" name="m_${esc(u.id)}" ${(u.chantiers || []).includes(chantier.id) ? 'checked' : ''}>
          <span><strong>${esc(u.nom)}</strong><small>${esc(u.fonction || auth.ROLES[u.role]?.libelle)}</small></span>
        </label>`).join('')}</div>`,
    });
    if (!v) return;
    // On met à jour la liste des chantiers de chaque personne concernée
    for (const u of affectables) {
      const avait = (u.chantiers || []).includes(chantier.id);
      const aura = Boolean(v[`m_${u.id}`]);
      if (avait === aura) continue;
      const liste = aura ? [...(u.chantiers || []), chantier.id] : (u.chantiers || []).filter((c) => c !== chantier.id);
      const modifie = await store.enregistrer('utilisateurs', { ...u, chantiers: liste },
        `${u.nom} ${aura ? 'ajouté(e) à' : 'retiré(e) de'} l'équipe « ${chantier.nom} »`);
      // Les chantiers comptent pour la messagerie (groupes, règles) : on les recopie sur le serveur
      const probleme = await serveur.synchroniserCompte(modifie);
      if (probleme) toast(`Serveur : ${probleme}`, 'info');
    }
    toast('Équipe enregistrée');
    rafraichir();
  });
}
