/**
 * views/chantier.js — Fiche d'un chantier, organisée en onglets :
 *   💰 Budget   : budget prévu par lot comparé aux dépenses réelles (module prioritaire de la V1)
 *   💸 Dépenses : saisie et liste des coûts réels
 *   📝 Rapports : rapports journaliers du chantier
 *   ℹ️ Infos    : avancement, statut, équipe, marge (si autorisé)
 *
 * L'onglet affiché est choisi par l'adresse : #/chantier/ch_1?onglet=depenses
 */

import * as store from '../store.js';
import * as auth from '../auth.js';
import { resumeBudget } from '../metier.js';
import { esc, fcfa, dateFr, aujourdhui, niveauBudget, lireFormulaire, toast, options, $$ } from '../utils.js';
import { exporterCsv, lireCsv, lireMontant } from '../export.js';
import { rafraichir } from '../app.js';

const ONGLETS = [
  ['budget', '💰 Budget'],
  ['depenses', '💸 Dépenses'],
  ['rapports', '📝 Rapports'],
  ['infos', 'ℹ️ Infos'],
];

export async function afficher(conteneur, { id, query }) {
  const chantier = await store.obtenir('chantiers', id);

  // Contrôle d'accès (côté écran) : seulement les membres du chantier
  if (!chantier || !auth.estMembre(id)) {
    conteneur.innerHTML = '<div class="carte vide">🔒 Chantier introuvable ou non accessible.</div>';
    return;
  }

  const onglet = ONGLETS.some(([cle]) => cle === query.onglet) ? query.onglet : 'budget';
  const budget = await resumeBudget(id);

  conteneur.innerHTML = `
    <a class="retour" href="#/chantiers">← Chantiers</a>
    <h1>🏗️ ${esc(chantier.nom)}</h1>
    <p class="sous-titre">📍 ${esc(chantier.ville)} · ${esc(chantier.client)} · Avancement ${chantier.avancement || 0} %</p>

    <nav class="onglets" aria-label="Sections du chantier">
      ${ONGLETS.map(([cle, texte]) => `<a href="#/chantier/${esc(id)}?onglet=${cle}" class="${cle === onglet ? 'actif' : ''}">${texte}</a>`).join('')}
    </nav>

    <div id="contenu-onglet"></div>
  `;

  const zone = conteneur.querySelector('#contenu-onglet');
  if (onglet === 'budget') await ongletBudget(zone, chantier, budget);
  if (onglet === 'depenses') await ongletDepenses(zone, chantier, budget);
  if (onglet === 'rapports') await ongletRapports(zone, chantier);
  if (onglet === 'infos') await ongletInfos(zone, chantier);
}

/* ------------------------------------------------------------------ */
/* 💰 ONGLET BUDGET                                                    */
/* ------------------------------------------------------------------ */
async function ongletBudget(zone, chantier, budget) {
  const modifiable = auth.peut('modifierBudget') && auth.estMembre(chantier.id);
  const niveauTotal = niveauBudget(budget.pct);

  zone.innerHTML = `
    <div class="tuiles">
      <div class="tuile"><span class="tuile-label">Prévu</span><span class="tuile-valeur">${fcfa(budget.prevu)}</span></div>
      <div class="tuile"><span class="tuile-label">Dépensé</span><span class="tuile-valeur">${fcfa(budget.reel)}</span>
        <span class="tuile-detail statut statut-${niveauTotal.classe}">${niveauTotal.icone} ${budget.pct} %</span></div>
      <div class="tuile"><span class="tuile-label">Reste</span><span class="tuile-valeur">${fcfa(budget.reste)}</span></div>
    </div>

    <div class="boutons">
      ${auth.peut('exporter') ? '<button class="btn btn-secondaire" id="btn-export-budget" type="button">⬇️ Exporter (Excel)</button>' : ''}
      ${modifiable ? `
        <button class="btn btn-secondaire" id="btn-import" type="button">⬆️ Importer un DQE (Excel/CSV)</button>
        <button class="btn btn-secondaire" id="btn-modele" type="button">📄 Modèle d'import</button>
        <input type="file" id="fichier-import" accept=".csv,text/csv" hidden>` : ''}
    </div>

    <!-- Une carte par ligne de budget : lisible sur petit écran -->
    ${budget.lignes.map((l) => {
      const n = niveauBudget(l.pct);
      return `
      <div class="carte ligne-budget">
        <div class="ligne-titre">
          <strong>${esc(l.libelle)}</strong>
          <span class="statut statut-${n.classe}">${n.icone} ${l.pct} %</span>
        </div>
        <div class="jauge" role="img" aria-label="${esc(l.libelle)} : ${l.pct} % consommé">
          <div class="jauge-remplie ${n.classe}" style="width:${Math.min(l.pct, 100)}%"></div>
        </div>
        <div class="mini-stats">
          <span>Prévu : ${fcfa(l.montantPrevu)}</span>
          <span>Réel : ${fcfa(l.reel)}</span>
          <span>Reste : <strong class="${l.reste < 0 ? 'texte-critique' : ''}">${fcfa(l.reste)}</strong></span>
        </div>
        ${modifiable ? `<button class="btn-lien btn-modifier-ligne" data-id="${esc(l.id)}" type="button">✏️ Modifier le montant prévu</button>` : ''}
      </div>`;
    }).join('') || '<div class="carte vide">Aucune ligne de budget. Ajoutez-en une ou importez votre DQE.</div>'}

    ${modifiable ? `
      <form id="form-ligne" class="carte formulaire">
        <h2>➕ Ajouter une ligne de budget</h2>
        <label>Libellé (lot)<input name="libelle" required maxlength="120" placeholder="Ex. Étanchéité toiture"></label>
        <label>Montant prévu (FCFA)<input type="number" name="montantPrevu" required min="0" step="1000" inputmode="numeric"></label>
        <button class="btn" type="submit">Ajouter</button>
      </form>` : ''}
  `;

  // --- Export du budget ---
  zone.querySelector('#btn-export-budget')?.addEventListener('click', () => {
    exporterCsv(`budget_${chantier.nom}.csv`, [
      { titre: 'Lot', valeur: (l) => l.libelle },
      { titre: 'Prévu (FCFA)', valeur: (l) => l.montantPrevu },
      { titre: 'Réel (FCFA)', valeur: (l) => l.reel },
      { titre: 'Reste (FCFA)', valeur: (l) => l.reste },
      { titre: '% consommé', valeur: (l) => l.pct },
    ], budget.lignes);
  });

  if (!modifiable) return;

  // --- Modèle de fichier pour l'import ---
  zone.querySelector('#btn-modele').addEventListener('click', () => {
    exporterCsv('modele_import_budget.csv', [
      { titre: 'Libellé', valeur: (l) => l[0] },
      { titre: 'Montant prévu', valeur: (l) => l[1] },
    ], [['Installation de chantier', 5000000], ['Gros œuvre', 40000000]]);
  });

  // --- Import d'un fichier CSV (colonne 1 = libellé, colonne 2 = montant) ---
  const champFichier = zone.querySelector('#fichier-import');
  zone.querySelector('#btn-import').addEventListener('click', () => champFichier.click());
  champFichier.addEventListener('change', async () => {
    const fichier = champFichier.files[0];
    if (!fichier) return;
    const lignes = await lireCsv(fichier);
    // On ignore la ligne d'en-tête si la 2e cellule n'est pas un nombre
    const donnees = lignes.filter((l) => l.length >= 2 && !isNaN(lireMontant(l[1])));
    if (!donnees.length) { toast('Aucune ligne valide trouvée (colonnes : Libellé ; Montant)', 'erreur'); return; }
    if (!confirm(`Importer ${donnees.length} ligne(s) de budget dans « ${chantier.nom} » ?`)) return;

    const ordreDepart = budget.lignes.length;
    for (const [i, l] of donnees.entries()) {
      await store.enregistrer('lignesBudget', {
        chantierId: chantier.id, libelle: l[0].trim().slice(0, 120), montantPrevu: lireMontant(l[1]), ordre: ordreDepart + i,
      }, `Ligne de budget importée : ${l[0]}`);
    }
    toast(`${donnees.length} ligne(s) importée(s)`);
    rafraichir();
  });

  // --- Modification du montant prévu d'une ligne ---
  $$('.btn-modifier-ligne', zone).forEach((bouton) => {
    bouton.addEventListener('click', async () => {
      const ligne = budget.lignes.find((l) => l.id === bouton.dataset.id);
      const saisie = prompt(`Nouveau montant prévu pour « ${ligne.libelle} » (FCFA) :`, ligne.montantPrevu);
      if (saisie === null) return;
      const montant = lireMontant(saisie);
      if (isNaN(montant) || montant < 0) { toast('Montant invalide', 'erreur'); return; }
      // On enregistre seulement les champs de la ligne (pas reel/reste/pct qui sont calculés)
      const { reel, reste, pct, ...ligneBrute } = ligne;
      await store.enregistrer('lignesBudget', { ...ligneBrute, montantPrevu: montant },
        `Budget « ${ligne.libelle} » : ${fcfa(ligne.montantPrevu)} → ${fcfa(montant)}`);
      toast('Budget mis à jour');
      rafraichir();
    });
  });

  // --- Ajout d'une ligne ---
  zone.querySelector('#form-ligne').addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = lireFormulaire(e.target);
    await store.enregistrer('lignesBudget', {
      chantierId: chantier.id, libelle: v.libelle.trim(), montantPrevu: Number(v.montantPrevu), ordre: budget.lignes.length,
    }, `Ligne de budget ajoutée : ${v.libelle}`);
    toast('Ligne ajoutée');
    rafraichir();
  });
}

/* ------------------------------------------------------------------ */
/* 💸 ONGLET DÉPENSES                                                  */
/* ------------------------------------------------------------------ */
async function ongletDepenses(zone, chantier, budget) {
  const peutSaisir = auth.peut('saisirDepense') && auth.estMembre(chantier.id);
  const utilisateurs = await store.lister('utilisateurs');
  const nomDe = (uid) => utilisateurs.find((u) => u.id === uid)?.nom || uid;
  const depenses = [...budget.depenses].sort((a, b) => b.date.localeCompare(a.date));
  const libelleLigne = (lid) => budget.lignes.find((l) => l.id === lid)?.libelle || '—';

  zone.innerHTML = `
    ${peutSaisir ? `
      <form id="form-depense" class="carte formulaire">
        <h2>➕ Nouvelle dépense</h2>
        <label>Poste de budget
          <select name="ligneBudgetId" required>
            <option value="">— Choisir —</option>
            ${options(budget.lignes, null, 'id', 'libelle')}
          </select>
        </label>
        <label>Description<input name="libelle" required maxlength="150" placeholder="Ex. Location bétonnière 3 jours"></label>
        <div class="deux-colonnes">
          <label>Montant (FCFA)<input type="number" name="montant" required min="1" step="1" inputmode="numeric"></label>
          <label>Date<input type="date" name="date" value="${aujourdhui()}" max="${aujourdhui()}" required></label>
        </div>
        <label>Fournisseur (facultatif)<input name="fournisseur" maxlength="100"></label>
        <button class="btn btn-large" type="submit">💾 Enregistrer la dépense</button>
        <p class="aide">Fonctionne sans réseau : la dépense sera envoyée automatiquement plus tard.</p>
      </form>` : ''}

    <div class="ligne-titre">
      <h2>Dépenses (${depenses.length})</h2>
      ${auth.peut('exporter') ? '<button class="btn btn-secondaire" id="btn-export-dep" type="button">⬇️ Excel</button>' : ''}
    </div>

    <ul class="liste">
      ${depenses.map((d) => `
        <li class="carte element-liste">
          <div class="ligne-titre"><strong>${esc(d.libelle)}</strong><strong>${fcfa(d.montant)}</strong></div>
          <div class="mini-stats">
            <span>${dateFr(d.date)}</span>
            <span>${esc(libelleLigne(d.ligneBudgetId))}</span>
            ${d.fournisseur ? `<span>${esc(d.fournisseur)}</span>` : ''}
            <span>Saisi par ${esc(nomDe(d.creePar))}</span>
          </div>
        </li>`).join('') || '<li class="carte vide">Aucune dépense.</li>'}
    </ul>
  `;

  zone.querySelector('#btn-export-dep')?.addEventListener('click', () => {
    exporterCsv(`depenses_${chantier.nom}.csv`, [
      { titre: 'Date', valeur: (d) => d.date },
      { titre: 'Poste', valeur: (d) => libelleLigne(d.ligneBudgetId) },
      { titre: 'Description', valeur: (d) => d.libelle },
      { titre: 'Fournisseur', valeur: (d) => d.fournisseur || '' },
      { titre: 'Montant (FCFA)', valeur: (d) => d.montant },
      { titre: 'Saisi par', valeur: (d) => nomDe(d.creePar) },
    ], depenses);
  });

  zone.querySelector('#form-depense')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = lireFormulaire(e.target);
    const montant = Number(v.montant);
    const ligne = budget.lignes.find((l) => l.id === v.ligneBudgetId);

    await store.enregistrer('depenses', {
      chantierId: chantier.id, ligneBudgetId: v.ligneBudgetId, libelle: v.libelle.trim(),
      montant, date: v.date, fournisseur: v.fournisseur.trim(),
    }, `Dépense : ${v.libelle} (${fcfa(montant)})`);

    // Alerte immédiate si cette dépense fait dépasser le budget de la ligne
    if (ligne && ligne.reel + montant > ligne.montantPrevu) {
      toast(`⛔ Attention : le poste « ${ligne.libelle} » dépasse son budget`, 'erreur');
    } else {
      toast('Dépense enregistrée');
    }
    rafraichir();
  });
}

/* ------------------------------------------------------------------ */
/* 📝 ONGLET RAPPORTS                                                  */
/* ------------------------------------------------------------------ */
async function ongletRapports(zone, chantier) {
  const rapports = (await store.lister('rapports', (r) => r.chantierId === chantier.id))
    .sort((a, b) => b.date.localeCompare(a.date));

  zone.innerHTML = `
    ${auth.peut('rapportJournalier') ? `<a class="btn btn-large" href="#/rapport/nouveau?chantier=${esc(chantier.id)}">📝 Nouveau rapport du jour</a>` : ''}
    <ul class="liste">
      ${rapports.map((r) => `
        <li><a class="carte carte-lien element-liste" href="#/rapport/${esc(r.id)}">
          <div class="ligne-titre"><strong>📅 ${dateFr(r.date)}</strong><span>👷 ${Number(r.effectif) || 0} pers.</span></div>
          <p class="extrait">${esc((r.travaux || '').slice(0, 120))}</p>
          ${r.photos?.length ? `<span class="mini-stats">📷 ${r.photos.length} photo(s)</span>` : ''}
        </a></li>`).join('') || '<li class="carte vide">Aucun rapport pour ce chantier.</li>'}
    </ul>`;
}

/* ------------------------------------------------------------------ */
/* ℹ️ ONGLET INFOS : avancement, statut, équipe, marge                 */
/* ------------------------------------------------------------------ */
async function ongletInfos(zone, chantier) {
  const peutAvancement = auth.peut('modifierAvancement') && auth.estMembre(chantier.id);
  const estDirection = auth.peut('creerChantier');
  const marge = auth.peut('voirMarges') ? await store.obtenir('marges', chantier.id) : null;
  const utilisateurs = await store.lister('utilisateurs');
  const equipe = utilisateurs.filter((u) => (u.chantiers || []).includes(chantier.id));
  const terrain = utilisateurs.filter((u) => !auth.peut('voirTousChantiers', u));

  zone.innerHTML = `
    <div class="carte">
      <h2>Informations</h2>
      <dl class="infos">
        <dt>Client</dt><dd>${esc(chantier.client)}</dd>
        <dt>Ville</dt><dd>${esc(chantier.ville)}</dd>
        <dt>Début</dt><dd>${dateFr(chantier.dateDebut)}</dd>
        <dt>Fin prévue</dt><dd>${dateFr(chantier.dateFinPrevue)}</dd>
      </dl>
    </div>

    ${marge ? `
      <div class="carte carte-sensible">
        <h2>🔒 Données confidentielles</h2>
        <dl class="infos">
          <dt>Montant du marché</dt><dd>${fcfa(marge.montantMarche)}</dd>
          <dt>Marge prévue</dt><dd>${marge.margePrevuePct} % (${fcfa(marge.montantMarche * marge.margePrevuePct / 100)})</dd>
        </dl>
        <p class="aide">Visible uniquement par la direction et le comptable.</p>
      </div>` : ''}

    ${peutAvancement ? `
      <form id="form-avancement" class="carte formulaire">
        <h2>🧱 Avancement physique des travaux</h2>
        <label>Avancement : <output id="val-avancement">${chantier.avancement || 0}</output> %
          <input type="range" name="avancement" min="0" max="100" step="5" value="${chantier.avancement || 0}">
        </label>
        <label>Statut
          <select name="statut">
            ${options([
              { id: 'preparation', nom: 'En préparation' }, { id: 'en_cours', nom: 'En cours' },
              { id: 'suspendu', nom: 'Suspendu' }, { id: 'termine', nom: 'Terminé' },
            ], chantier.statut)}
          </select>
        </label>
        <button class="btn" type="submit">Mettre à jour</button>
      </form>` : ''}

    <div class="carte">
      <h2>👥 Équipe du chantier</h2>
      <p class="aide">Seuls les membres de l'équipe voient ce chantier (la direction et le comptable voient tout).</p>
      ${estDirection ? `
        <form id="form-equipe" class="formulaire">
          ${terrain.map((u) => `
            <label class="case">
              <input type="checkbox" name="membre" value="${esc(u.id)}" ${(u.chantiers || []).includes(chantier.id) ? 'checked' : ''}>
              ${esc(u.nom)} — ${esc(auth.ROLES[u.role].libelle)}
            </label>`).join('')}
          <button class="btn" type="submit">Enregistrer l'équipe</button>
        </form>` : `
        <ul>${equipe.map((u) => `<li>${esc(u.nom)} — ${esc(auth.ROLES[u.role].libelle)}</li>`).join('') || '<li>Aucun membre</li>'}</ul>`}
    </div>
  `;

  // Le curseur affiche sa valeur en direct
  const curseur = zone.querySelector('input[name="avancement"]');
  curseur?.addEventListener('input', () => { zone.querySelector('#val-avancement').textContent = curseur.value; });

  zone.querySelector('#form-avancement')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = lireFormulaire(e.target);
    await store.enregistrer('chantiers', { ...chantier, avancement: Number(v.avancement), statut: v.statut },
      `Avancement ${chantier.avancement || 0} % → ${v.avancement} % (${chantier.nom})`);
    toast('Avancement mis à jour');
    rafraichir();
  });

  zone.querySelector('#form-equipe')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const coches = new FormData(e.target).getAll('membre');
    // On met à jour la liste des chantiers de chaque personne concernée
    for (const u of terrain) {
      const avait = (u.chantiers || []).includes(chantier.id);
      const aura = coches.includes(u.id);
      if (avait === aura) continue;
      const liste = aura ? [...(u.chantiers || []), chantier.id] : (u.chantiers || []).filter((c) => c !== chantier.id);
      await store.enregistrer('utilisateurs', { ...u, chantiers: liste },
        `${u.nom} ${aura ? 'ajouté(e) à' : 'retiré(e) de'} l'équipe « ${chantier.nom} »`);
    }
    toast('Équipe enregistrée');
    rafraichir();
  });
}
