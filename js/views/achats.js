/**
 * views/achats.js — Circuit des achats.
 *
 * Étapes d'une demande d'achat (chaque étape est tracée dans l'historique) :
 *   1. ⏳ en_attente : le chantier (ou le magasinier) fait une demande
 *   2. ✅ validee    : la direction (ou le conducteur sous le seuil) valide
 *      ❌ refusee    : ... ou refuse, avec un motif
 *   3. 🚚 commandee  : le magasinier / acheteur passe la commande au fournisseur
 *   4. 📥 livree     : réception sur le chantier, avec la quantité RÉELLEMENT reçue.
 *      -> crée automatiquement l'entrée de stock ET la dépense (voir metier.js)
 *
 * But : supprimer les écarts entre "commandé", "livré" et "payé".
 */

import * as store from '../store.js';
import * as auth from '../auth.js';
import { receptionnerDemande } from '../metier.js';
import { esc, fcfa, nombre, dateFr, lireFormulaire, toast, options, $$ } from '../utils.js';
import { exporterCsv } from '../export.js';
import { rafraichir, allerA } from '../app.js';

export const STATUTS = {
  en_attente: { texte: 'À valider', icone: '⏳', classe: 'attention' },
  validee:    { texte: 'Validée', icone: '✅', classe: 'ok' },
  refusee:    { texte: 'Refusée', icone: '❌', classe: 'critique' },
  commandee:  { texte: 'Commandée', icone: '🚚', classe: 'info' },
  livree:     { texte: 'Livrée', icone: '📥', classe: 'neutre' },
};

export async function afficher(conteneur, { query }) {
  const chantiers = auth.filtrerChantiersVisibles(await store.lister('chantiers'));
  const idsVisibles = chantiers.map((c) => c.id);
  const [articles, lignesBudget, utilisateurs] = await Promise.all([
    store.lister('articles'),
    store.lister('lignesBudget', (l) => idsVisibles.includes(l.chantierId)),
    store.lister('utilisateurs'),
  ]);
  const toutes = await store.lister('demandesAchat', (d) => idsVisibles.includes(d.chantierId));

  const filtre = STATUTS[query.filtre] ? query.filtre : 'toutes';
  const demandes = toutes
    .filter((d) => filtre === 'toutes' || d.statut === filtre)
    .sort((a, b) => b.creeLe.localeCompare(a.creeLe));

  const nomChantier = (id) => chantiers.find((c) => c.id === id)?.nom || '—';
  const article = (id) => articles.find((a) => a.id === id);
  const nomUtil = (id) => utilisateurs.find((u) => u.id === id)?.nom || '—';
  const montantEstime = (d) => d.quantite * d.prixUnitaireEstime;

  conteneur.innerHTML = `
    <div class="ligne-titre">
      <h1>🛒 Achats</h1>
      ${auth.peut('creerDemandeAchat') ? '<button class="btn" id="btn-nouvelle" type="button">➕ Demande</button>' : ''}
    </div>

    <!-- Formulaire de demande d'achat -->
    <form id="form-demande" class="carte formulaire" ${query.nouveau && auth.peut('creerDemandeAchat') ? '' : 'hidden'}>
      <h2>Nouvelle demande d'achat</h2>
      <label>Chantier
        <select name="chantierId" id="choix-chantier" required>${options(chantiers, chantiers.length === 1 ? chantiers[0].id : null)}</select>
      </label>
      <label>Article
        <select name="articleId" id="choix-article" required>
          <option value="">— Choisir —</option>
          ${articles.map((a) => `<option value="${esc(a.id)}" data-prix="${Number(a.prixRef) || 0}">${esc(a.nom)} (${esc(a.unite)})</option>`).join('')}
        </select>
      </label>
      <div class="deux-colonnes">
        <label>Quantité<input type="number" name="quantite" required min="0.01" step="any" inputmode="decimal"></label>
        <label>Prix unitaire estimé<input type="number" name="prixUnitaireEstime" id="prix" required min="0" step="1" inputmode="numeric"></label>
      </div>
      <label>Poste de budget<select name="ligneBudgetId" id="choix-ligne" required></select></label>
      <label>Fournisseur proposé (facultatif)<input name="fournisseur" maxlength="100"></label>
      <fieldset class="choix-boutons">
        <legend>Urgence</legend>
        <label><input type="radio" name="urgence" value="normal" checked> 🙂 Normal</label>
        <label><input type="radio" name="urgence" value="urgent"> 🔥 Urgent</label>
      </fieldset>
      <label>Commentaire<textarea name="commentaire" rows="2" maxlength="500"></textarea></label>
      <p class="aide" id="total-estime"></p>
      <div class="boutons">
        <button class="btn btn-large" type="submit">📤 Envoyer la demande</button>
        <button class="btn btn-secondaire" type="button" id="btn-annuler">Annuler</button>
      </div>
    </form>

    <!-- Filtres par statut -->
    <nav class="filtres" aria-label="Filtrer par statut">
      <a href="#/achats" class="${filtre === 'toutes' ? 'actif' : ''}">Toutes (${toutes.length})</a>
      ${Object.entries(STATUTS).map(([cle, s]) => `
        <a href="#/achats?filtre=${cle}" class="${filtre === cle ? 'actif' : ''}">${s.icone} ${s.texte} (${toutes.filter((d) => d.statut === cle).length})</a>`).join('')}
    </nav>

    ${auth.peut('exporter') ? '<button class="btn btn-secondaire" id="btn-export" type="button">⬇️ Exporter (Excel)</button>' : ''}

    <!-- Liste des demandes -->
    <ul class="liste">
      ${demandes.map((d) => {
        const a = article(d.articleId);
        const s = STATUTS[d.statut];
        const ecart = d.statut === 'livree' ? d.quantiteRecue - d.quantite : 0;
        return `
        <li class="carte element-liste" data-id="${esc(d.id)}">
          <div class="ligne-titre">
            <strong>${esc(d.numero)} · ${esc(a?.nom || '?')}</strong>
            <span class="statut statut-${s.classe}">${s.icone} ${s.texte}</span>
          </div>
          <div class="mini-stats">
            <span>🏗️ ${esc(nomChantier(d.chantierId))}</span>
            <span>Qté : <strong>${nombre(d.quantite)} ${esc(a?.unite || '')}</strong></span>
            <span>Estimé : ${fcfa(montantEstime(d))}</span>
            ${d.urgence === 'urgent' ? '<span class="texte-critique">🔥 Urgent</span>' : ''}
          </div>
          <div class="mini-stats">
            <span>Demandé par ${esc(nomUtil(d.creePar))} le ${dateFr(d.creeLe)}</span>
            ${d.validePar ? `<span>${d.statut === 'refusee' ? 'Refusé' : 'Validé'} par ${esc(nomUtil(d.validePar))}</span>` : ''}
          </div>
          ${d.commentaire ? `<p class="extrait">💬 ${esc(d.commentaire)}</p>` : ''}
          ${d.motifRefus ? `<p class="extrait texte-critique">Motif du refus : ${esc(d.motifRefus)}</p>` : ''}
          ${d.statut === 'livree' ? `
            <p class="extrait ${ecart !== 0 ? 'texte-critique' : ''}">
              Reçu : ${nombre(d.quantiteRecue)} ${esc(a?.unite || '')} à ${fcfa(d.prixUnitaireReel)} / u
              ${ecart !== 0 ? ` — ⚠️ écart de ${ecart > 0 ? '+' : ''}${nombre(ecart)} par rapport à la commande` : ' — ✅ conforme'}
              ${d.numeroBL ? ` · BL ${esc(d.numeroBL)}` : ''}
            </p>` : ''}
          <div class="boutons">${boutonsActions(d)}</div>
        </li>`;
      }).join('') || '<li class="carte vide">Aucune demande.</li>'}
    </ul>
  `;

  /** Boutons disponibles selon le statut de la demande et le rôle */
  function boutonsActions(d) {
    const b = [];
    if (d.statut === 'en_attente' && auth.peutValiderMontant(montantEstime(d), d.chantierId)) {
      b.push(`<button class="btn btn-ok" data-action="valider" type="button">✅ Valider</button>`);
      b.push(`<button class="btn btn-danger" data-action="refuser" type="button">❌ Refuser</button>`);
    } else if (d.statut === 'en_attente' && auth.peut('validerAchat')) {
      b.push(`<span class="aide">Montant supérieur à ${fcfa(auth.SEUIL_VALIDATION_CONDUCTEUR)} : validation par la direction.</span>`);
    }
    if (d.statut === 'validee' && auth.peut('passerCommande')) {
      b.push(`<button class="btn" data-action="commander" type="button">🚚 Marquer commandée</button>`);
    }
    if (d.statut === 'commandee' && auth.peut('receptionner') && auth.estMembre(d.chantierId)) {
      b.push(`<button class="btn" data-action="receptionner" type="button">📥 Réceptionner</button>`);
    }
    return b.join('');
  }

  /* --------- Formulaire de demande --------- */
  const form = conteneur.querySelector('#form-demande');
  const choixChantier = form.querySelector('#choix-chantier');
  const choixLigne = form.querySelector('#choix-ligne');
  const choixArticle = form.querySelector('#choix-article');

  // Les postes de budget proposés dépendent du chantier choisi
  const majLignes = () => {
    const lignes = lignesBudget.filter((l) => l.chantierId === choixChantier.value);
    choixLigne.innerHTML = options(lignes, lignes.find((l) => l.lot === 'gros_oeuvre')?.id, 'id', 'libelle');
  };
  // Calcul du total estimé pendant la saisie
  const majTotal = () => {
    const total = Number(form.quantite.value || 0) * Number(form.prixUnitaireEstime.value || 0);
    form.querySelector('#total-estime').textContent = total ? `Total estimé : ${fcfa(total)}` : '';
  };
  choixChantier.addEventListener('change', majLignes);
  // Le prix de référence de l'article est proposé automatiquement
  choixArticle.addEventListener('change', () => {
    const prix = choixArticle.selectedOptions[0]?.dataset.prix;
    if (prix && !form.prixUnitaireEstime.value) form.prixUnitaireEstime.value = prix;
    majTotal();
  });
  form.quantite.addEventListener('input', majTotal);
  form.prixUnitaireEstime.addEventListener('input', majTotal);
  majLignes();

  conteneur.querySelector('#btn-nouvelle')?.addEventListener('click', () => { form.hidden = false; form.scrollIntoView(); });
  form.querySelector('#btn-annuler').addEventListener('click', () => { form.hidden = true; });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!auth.peut('creerDemandeAchat')) return; // double contrôle côté écran
    const v = lireFormulaire(form);
    const toutesDemandes = await store.lister('demandesAchat');
    const numero = 'DA-' + String(toutesDemandes.length + 1).padStart(4, '0');
    // NB : avec plusieurs téléphones hors ligne, deux demandes pourraient recevoir le
    // même numéro. Avec Firebase, le numéro définitif sera attribué par le serveur.
    await store.enregistrer('demandesAchat', {
      numero, chantierId: v.chantierId, articleId: v.articleId, ligneBudgetId: v.ligneBudgetId,
      quantite: Number(v.quantite), prixUnitaireEstime: Number(v.prixUnitaireEstime),
      fournisseur: v.fournisseur.trim(), urgence: v.urgence, commentaire: v.commentaire.trim(),
      statut: 'en_attente',
    }, `Demande d'achat ${numero} créée`);
    toast(`Demande ${numero} envoyée pour validation`);
    allerA('#/achats');
  });

  /* --------- Actions sur les demandes --------- */
  $$('[data-action]', conteneur).forEach((bouton) => {
    bouton.addEventListener('click', async () => {
      const d = toutes.find((x) => x.id === bouton.closest('[data-id]').dataset.id);
      const u = auth.utilisateurCourant();
      const action = bouton.dataset.action;

      if (action === 'valider') {
        await store.enregistrer('demandesAchat', { ...d, statut: 'validee', validePar: u.id, dateValidation: new Date().toISOString() },
          `Demande ${d.numero} validée`);
        toast(`${d.numero} validée`);
      }

      if (action === 'refuser') {
        const motif = prompt('Motif du refus :');
        if (!motif) return;
        await store.enregistrer('demandesAchat', { ...d, statut: 'refusee', validePar: u.id, motifRefus: motif.slice(0, 300), dateValidation: new Date().toISOString() },
          `Demande ${d.numero} refusée : ${motif}`);
        toast(`${d.numero} refusée`, 'info');
      }

      if (action === 'commander') {
        await store.enregistrer('demandesAchat', { ...d, statut: 'commandee', dateCommande: new Date().toISOString() },
          `Demande ${d.numero} commandée`);
        toast(`${d.numero} marquée commandée`);
      }

      if (action === 'receptionner') {
        // Saisie de ce qui est RÉELLEMENT arrivé sur le chantier
        const qte = Number(String(prompt(`Quantité réellement reçue (commandé : ${d.quantite}) :`, d.quantite) ?? '').replace(',', '.'));
        if (!qte || qte < 0) return;
        const prix = Number(String(prompt('Prix unitaire facturé (FCFA) :', d.prixUnitaireEstime) ?? '').replace(',', '.'));
        if (isNaN(prix) || prix < 0) return;
        const bl = prompt('Numéro du bon de livraison (facultatif) :') || '';
        await receptionnerDemande(d, qte, prix, bl.slice(0, 50));
        toast(`${d.numero} réceptionnée : stock et dépense mis à jour`);
      }

      rafraichir();
    });
  });

  /* --------- Export --------- */
  conteneur.querySelector('#btn-export')?.addEventListener('click', () => {
    exporterCsv('demandes_achat.csv', [
      { titre: 'Numéro', valeur: (d) => d.numero },
      { titre: 'Chantier', valeur: (d) => nomChantier(d.chantierId) },
      { titre: 'Article', valeur: (d) => article(d.articleId)?.nom || '' },
      { titre: 'Qté commandée', valeur: (d) => d.quantite },
      { titre: 'Qté reçue', valeur: (d) => d.quantiteRecue ?? '' },
      { titre: 'Prix estimé', valeur: (d) => d.prixUnitaireEstime },
      { titre: 'Prix réel', valeur: (d) => d.prixUnitaireReel ?? '' },
      { titre: 'Statut', valeur: (d) => STATUTS[d.statut].texte },
      { titre: 'Demandé par', valeur: (d) => nomUtil(d.creePar) },
      { titre: 'Date', valeur: (d) => d.creeLe.slice(0, 10) },
    ], demandes);
  });
}
