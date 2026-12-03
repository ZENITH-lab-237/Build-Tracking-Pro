/**
 * views/ventes.js — Module Ventes (version 0.18).
 *
 * Même application, mêmes identifiants : chaque personne ne voit que les onglets de son métier.
 *   Ventes        (DG, DAF, comptable, commercial)   devis, commandes, factures, chiffre d'affaires
 *   Livraisons    (+ magasinier, resp. production)   bons de livraison SANS prix ; le magasin confirme
 *   Stock produits(+ magasinier, resp. production)   stock calculé, production, ajustements, catalogue
 *   Clients       (DG, DAF, comptable, commercial)
 *   Encaissements (DG, DAF, comptable, commercial)   reste à payer ; DG / DAF / comptable encaissent
 *   Réglages      (DG)                               taux de TVA, délai de paiement, mentions
 * Fiche d'une vente : #/vente/<id> (pièce imprimable : devis, commande ou facture).
 * Adresses : #/ventes?onglet=ventes|livraisons|stock|clients|encaissements|reglages[&filtre=...]
 */
import * as store from '../store.js';
import * as auth from '../auth.js';
import * as V from '../ventes.js';
import { icone } from '../icones.js';
import { formulaire, confirmer } from '../ui.js';
import { esc, fcfa, fcfaCourt, nombre, dateFr, aujourdhui, toast, pastille, $$ } from '../utils.js';
import { exporterCsv } from '../export.js';
import { allerA, rafraichir, etatVide } from '../app.js';

/** Onglets visibles selon les droits */
const ONGLETS = [
  { cle: 'ventes', texte: 'Ventes', icone: 'depense', droit: 'voirVentes' },
  { cle: 'livraisons', texte: 'Livraisons', icone: 'camion', droit: 'voirStockProduits' },
  { cle: 'stock', texte: 'Stock produits', icone: 'stock', droit: 'voirStockProduits' },
  { cle: 'clients', texte: 'Clients', icone: 'utilisateurs', droit: 'voirVentes' },
  { cle: 'encaissements', texte: 'Encaissements', icone: 'reception', droit: 'voirVentes' },
  { cle: 'reglages', texte: 'Réglages', icone: 'reglages', droit: 'reglerVentes' },
];

export async function afficher(conteneur, { query }) {
  const onglets = ONGLETS.filter((o) => auth.peut(o.droit));
  if (!onglets.length) { conteneur.innerHTML = etatVide('cadenas', 'Accès réservé', 'Les ventes sont réservées aux personnes compétentes.'); return; }
  const onglet = onglets.find((o) => o.cle === query.onglet) || onglets[0];
  const entete = `
    <nav class="onglets" aria-label="Sections des ventes">
      ${onglets.map((o) => `<a href="#/ventes?onglet=${o.cle}" class="${o.cle === onglet.cle ? 'actif' : ''}">${icone(o.icone, 17)}${esc(o.texte)}</a>`).join('')}
    </nav>`;
  const vues = { ventes: ongletVentes, livraisons: ongletLivraisons, stock: ongletStock, clients: ongletClients, encaissements: ongletEncaissements, reglages: ongletReglages };
  await vues[onglet.cle](conteneur, entete, query);
}

/** Action protégée : message d'erreur lisible (refus du serveur, réseau...) */
async function agir(fn, message) {
  try { const r = await fn(); if (message) toast(message); return r; } catch (err) { toast(err.message, 'erreur'); return null; }
}

/* ------------------------------------------------------------------ */
/* Ventes : devis, commandes, factures                                 */
/* ------------------------------------------------------------------ */
async function ongletVentes(conteneur, entete, query) {
  const [ventes, encaissements, chiffres] = await Promise.all([store.lister('ventes'), store.lister('encaissements'), V.chiffresCles()]);
  const filtre = V.STATUTS_VENTE[query.filtre] ? query.filtre : 'toutes';
  const liste = ventes.filter((v) => filtre === 'toutes' || v.statut === filtre)
    .sort((a, b) => (b.modifieLe || '').localeCompare(a.modifieLe || ''));
  const numero = (v) => v.numeroFacture || v.numeroCommande || v.numeroDevis || '—';

  conteneur.innerHTML = `
    ${entete}
    <div class="tuiles">
      <div class="tuile"><span class="tuile-label">Facturé ce mois (HT)</span><span class="tuile-valeur">${fcfaCourt(chiffres.caMois)}</span><span class="tuile-detail">${chiffres.nbFacturesMois} facture(s)</span></div>
      <div class="tuile"><span class="tuile-label">Encaissé ce mois</span><span class="tuile-valeur">${fcfaCourt(chiffres.encaisseMois)}</span></div>
      <div class="tuile"><span class="tuile-label">Reste à encaisser</span><span class="tuile-valeur ${chiffres.enRetard.length ? 'texte-attention' : ''}">${fcfaCourt(chiffres.resteTotal)}</span>
        <span class="tuile-detail">${chiffres.enRetard.length} facture(s) en retard</span></div>
      <div class="tuile"><span class="tuile-label">Commandes en cours</span><span class="tuile-valeur">${chiffres.commandesOuvertes}</span></div>
    </div>
    <div class="barre-outils">
      <nav class="filtres" aria-label="Filtrer les ventes">
        ${[['toutes', 'Toutes'], ...Object.entries(V.STATUTS_VENTE).map(([k, s]) => [k, s.texte])].map(([k, t]) =>
          `<a class="filtre ${k === filtre ? 'actif' : ''}" href="#/ventes?onglet=ventes${k === 'toutes' ? '' : `&filtre=${k}`}">${esc(t)}</a>`).join('')}
      </nav>
      <div class="barre-outils-fin">
        ${auth.peut('exporter') || auth.peut('voirVentes') ? `<button class="btn btn-fantome" id="btn-export" type="button">${icone('telecharger', 18)}Exporter</button>` : ''}
        ${auth.peut('gererVentes') ? `<button class="btn btn-primaire" id="btn-devis" type="button">${icone('plus', 18)}Nouveau devis</button>` : ''}
      </div>
    </div>
    <div class="carte defilement">
      <table class="tableau">
        <thead><tr><th>N°</th><th>Client</th><th>Date</th><th class="num">Total TTC</th><th>Statut</th><th>Paiement</th></tr></thead>
        <tbody>
          ${liste.map((v) => {
            const p = V.situationPaiement(v, encaissements);
            return `<tr class="ligne-cliquable" data-vente="${esc(v.id)}" tabindex="0">
              <td><a href="#/vente/${esc(v.id)}"><strong>${esc(numero(v))}</strong></a></td>
              <td>${esc(v.clientNom)}</td>
              <td>${dateFr(v.dateFacture || v.dateCommande || v.dateDevis)}</td>
              <td class="num">${fcfa(v.totalTTC)}</td>
              <td>${pastille(V.STATUTS_VENTE[v.statut].classe, 'document', V.STATUTS_VENTE[v.statut].texte)}</td>
              <td>${p.etat === 'soldee' ? pastille('ok', 'ok', 'Soldée') : p.etat === 'partielle' ? pastille('attention', 'historique', `Reste ${fcfaCourt(p.reste)}`)
                : p.etat === 'impayee' ? pastille(v.dateEcheance < aujourdhui() ? 'critique' : 'attention', 'alerte', v.dateEcheance < aujourdhui() ? 'En retard' : 'À encaisser') : '—'}</td>
            </tr>`;
          }).join('') || `<tr><td colspan="6">Aucune vente${filtre !== 'toutes' ? ' avec ce statut' : ''}.</td></tr>`}
        </tbody>
      </table>
    </div>`;

  $$('[data-vente]', conteneur).forEach((tr) => tr.addEventListener('click', (e) => {
    if (e.target.closest('a')) return;
    allerA(`#/vente/${tr.dataset.vente}`);
  }));
  conteneur.querySelector('#btn-devis')?.addEventListener('click', async () => {
    const v = await editerVente(null);
    if (v) allerA(`#/vente/${v.id}`);
  });
  conteneur.querySelector('#btn-export')?.addEventListener('click', () => exporterCsv(`ventes-${aujourdhui()}.csv`,
    ['N° devis', 'N° commande', 'N° facture', 'Client', 'Statut', 'Date facture', 'Total HT', 'TVA', 'Total TTC', 'Encaissé', 'Reste'],
    liste.map((v) => { const p = V.situationPaiement(v, encaissements); return [v.numeroDevis, v.numeroCommande, v.numeroFacture, v.clientNom,
      V.STATUTS_VENTE[v.statut].texte, v.dateFacture || '', v.totalHT, v.montantTVA, v.totalTTC, p.encaisse, p.reste]; })));
}

/**
 * Fenêtre de saisie d'un devis / d'une commande : client, lignes (produit, quantité, prix HT), remise.
 * Les totaux se mettent à jour pendant la saisie. Renvoie la vente enregistrée, ou null.
 */
export async function editerVente(vente) {
  const [clients, produits, tarifs, regl] = await Promise.all([store.lister('clients'), store.lister('produits', (p) => p.actif !== false),
    store.lister('tarifs'), V.reglages()]);
  if (!clients.length) { toast('Ajoutez d\'abord un client (onglet Clients).', 'erreur'); return null; }
  if (!produits.length) { toast('Ajoutez d\'abord un produit (onglet Stock produits).', 'erreur'); return null; }
  produits.sort((a, b) => a.nom.localeCompare(b.nom));
  const prix = (id) => tarifs.find((t) => t.id === V.idTarif(id))?.prixHT ?? '';
  const taux = vente?.tauxTVA ?? regl.tauxTVA;
  const ligneHtml = (l = {}, i = 0) => `
    <div class="ligne-vente" data-ligne="${i}">
      <label class="champ"><span>Produit</span><select name="produit_${i}" required>
        <option value="">Choisir…</option>${produits.map((p) => `<option value="${esc(p.id)}" ${p.id === l.produitId ? 'selected' : ''}>${esc(p.nom)} (${esc(p.unite)})</option>`).join('')}</select></label>
      <label class="champ"><span>Quantité</span><input type="number" name="quantite_${i}" required min="1" step="any" inputmode="decimal" value="${l.quantite ?? ''}"></label>
      <label class="champ"><span>Prix unitaire HT</span><input type="number" name="prix_${i}" required min="0" step="1" inputmode="numeric" value="${l.prixHT ?? ''}"></label>
      <button class="btn-icone" type="button" data-retirer aria-label="Retirer la ligne">${icone('supprimer', 18)}</button>
    </div>`;
  const lignes = vente?.lignes?.length ? vente.lignes : [{}];

  const lireLignes = (val) => Object.keys(val).filter((k) => k.startsWith('produit_')).map((k) => k.slice(8))
    .map((i) => ({ produitId: val[`produit_${i}`], quantite: Number(val[`quantite_${i}`]), prixHT: Number(val[`prix_${i}`]) }))
    .filter((l) => l.produitId)
    .map((l) => { const p = produits.find((x) => x.id === l.produitId); return { ...l, designation: p.nom, unite: p.unite }; });

  const v = await formulaire({
    titre: vente ? `Modifier ${vente.numeroCommande || vente.numeroDevis}` : 'Nouveau devis',
    ok: 'Enregistrer',
    html: `
      <label class="champ"><span>Client</span><select name="clientId" required>
        <option value="">Choisir…</option>${clients.sort((a, b) => a.nom.localeCompare(b.nom)).map((c) => `<option value="${esc(c.id)}" ${c.id === vente?.clientId ? 'selected' : ''}>${esc(c.nom)}</option>`).join('')}</select></label>
      <label class="champ"><span>Objet</span><input name="objet" maxlength="150" value="${esc(vente?.objet || '')}" placeholder="Ex. Poteaux pour extension du réseau BT"></label>
      <div id="lignes-vente">${lignes.map(ligneHtml).join('')}</div>
      <button class="btn btn-fantome btn-petit" type="button" id="ajout-ligne">${icone('plus', 16)}Ajouter un produit</button>
      <div class="grille-2">
        <label class="champ"><span>Remise (%)</span><input type="number" name="remise" min="0" max="100" step="0.01" value="${vente?.remise ?? 0}"></label>
        <label class="champ"><span>Adresse de livraison</span><input name="adresseLivraison" maxlength="150" value="${esc(vente?.adresseLivraison || '')}"></label>
      </div>
      <p class="totaux-vente" id="totaux-vente" aria-live="polite"></p>`,
    apresOuverture: (dlg) => {
      const zone = dlg.querySelector('#lignes-vente');
      let n = lignes.length;
      const maj = () => {
        const val = Object.fromEntries(new FormData(dlg.querySelector('form')).entries());
        const t = V.totaux(lireLignes(val), val.remise, taux);
        dlg.querySelector('#totaux-vente').innerHTML = `Total HT <strong>${fcfa(t.totalHT)}</strong> · TVA ${String(taux).replace('.', ',')} % ${fcfa(t.montantTVA)} · <strong>TTC ${fcfa(t.totalTTC)}</strong>`;
      };
      dlg.querySelector('#ajout-ligne').addEventListener('click', () => { zone.insertAdjacentHTML('beforeend', ligneHtml({}, n++)); maj(); });
      zone.addEventListener('click', (e) => {
        if (!e.target.closest('[data-retirer]')) return;
        if (zone.querySelectorAll('.ligne-vente').length > 1) e.target.closest('.ligne-vente').remove();
        maj();
      });
      // Le prix du tarif est proposé dès qu'on choisit le produit
      zone.addEventListener('change', (e) => {
        if (e.target.name?.startsWith('produit_')) {
          const champPrix = e.target.closest('.ligne-vente').querySelector('[name^="prix_"]');
          if (!champPrix.value) champPrix.value = prix(e.target.value);
        }
        maj();
      });
      dlg.addEventListener('input', maj);
      maj();
    },
    valider: (val) => (lireLignes(val).length ? '' : 'Ajoutez au moins un produit.'),
  });
  if (!v) return null;
  const client = clients.find((c) => c.id === v.clientId);
  return agir(() => V.enregistrerVente({
    ...(vente || {}), clientId: client.id, clientNom: client.nom, objet: v.objet.trim(), lignes: lireLignes(v),
    remise: Number(v.remise) || 0, adresseLivraison: v.adresseLivraison.trim(), tauxTVA: taux,
  }, { statut: vente?.statut || 'devis' }), vente ? 'Vente mise à jour' : 'Devis enregistré');
}

/* ------------------------------------------------------------------ */
/* Livraisons (sans prix)                                              */
/* ------------------------------------------------------------------ */
async function ongletLivraisons(conteneur, entete, query) {
  const livraisons = (await store.lister('livraisons')).sort((a, b) => (b.creeLe || '').localeCompare(a.creeLe || ''));
  const stock = await V.stockProduits();
  const filtre = V.STATUTS_LIVRAISON[query.filtre] ? query.filtre : 'a_livrer';
  const liste = livraisons.filter((l) => l.statut === filtre);
  const peutLivrer = auth.peut('livrer');
  const dispo = (id) => stock.find((s) => s.produit.id === id)?.quantite || 0;

  conteneur.innerHTML = `
    ${entete}
    <div class="barre-outils">
      <nav class="filtres" aria-label="Filtrer les livraisons">
        ${Object.entries(V.STATUTS_LIVRAISON).map(([k, s]) => `<a class="filtre ${k === filtre ? 'actif' : ''}" href="#/ventes?onglet=livraisons&filtre=${k}">${esc(s.texte)}
          ${k === 'a_livrer' ? `<span class="compteur-titre">${livraisons.filter((l) => l.statut === 'a_livrer').length}</span>` : ''}</a>`).join('')}
      </nav>
    </div>
    <ul class="liste-cartes">
      ${liste.map((l) => {
        const manque = l.lignes.filter((x) => x.quantite > dispo(x.produitId));
        return `<li class="carte carte-livraison" data-livraison="${esc(l.id)}">
          <div class="carte-livraison-tete">
            <strong>${esc(l.numero)}</strong> · ${esc(l.clientNom)}
            ${pastille(V.STATUTS_LIVRAISON[l.statut].classe, 'camion', V.STATUTS_LIVRAISON[l.statut].texte)}
          </div>
          <ul class="lignes-livraison">${l.lignes.map((x) => `<li><span>${esc(x.designation)}</span><strong>${nombre(x.quantite)} ${esc(x.unite || '')}</strong>
            ${l.statut === 'a_livrer' ? `<span class="meta">en stock : ${nombre(dispo(x.produitId))}</span>` : ''}</li>`).join('')}</ul>
          <p class="meta">${l.adresse ? `${icone('position', 14)} ${esc(l.adresse)} · ` : ''}Commande ${esc(l.venteNumero || '')}
            ${l.statut === 'livree' ? ` · livrée le ${dateFr(l.dateLivraison)} par ${esc(l.livreParNom || '')}${l.livreParPoste ? ` — ${esc(l.livreParPoste)}` : ''}${l.receptionnaire ? ` · reçue par ${esc(l.receptionnaire)}` : ''}` : ''}</p>
          ${l.statut === 'a_livrer' && peutLivrer ? `<div class="actions-carte">
            ${manque.length ? `<p class="aide texte-attention">${icone('alerte', 14)} Stock insuffisant : ${manque.map((x) => esc(x.designation)).join(', ')}</p>` : ''}
            <button class="btn btn-succes" data-action="livrer" type="button" ${manque.length ? 'disabled' : ''}>${icone('valider', 18)}Confirmer la livraison</button></div>` : ''}
          ${l.statut === 'a_livrer' && auth.peut('gererVentes') ? `<button class="btn btn-fantome btn-petit" data-action="annuler" type="button">${icone('fermer', 16)}Annuler le bon</button>` : ''}
        </li>`;
      }).join('') || `<li>${etatVide('camion', filtre === 'a_livrer' ? 'Aucune livraison à faire' : 'Aucun bon dans cette liste')}</li>`}
    </ul>`;

  $$('[data-livraison] [data-action]', conteneur).forEach((b) => b.addEventListener('click', async () => {
    const l = livraisons.find((x) => x.id === b.closest('[data-livraison]').dataset.livraison);
    if (b.dataset.action === 'annuler') {
      if (!await confirmer(`Annuler le bon ${l.numero} ? Les quantités redeviennent « à livrer » sur la commande.`, { ok: 'Annuler le bon', danger: true })) return;
      await agir(() => store.enregistrer('livraisons', { ...l, statut: 'annulee' }, `Bon de livraison ${l.numero} annulé`), 'Bon annulé');
      return rafraichir();
    }
    const v = await formulaire({
      titre: `Livrer ${l.numero}`, ok: 'Confirmer la livraison',
      html: `<p>${esc(l.clientNom)} : ${l.lignes.map((x) => `${nombre(x.quantite)} ${esc(x.unite || '')} ${esc(x.designation)}`).join(', ')}.</p>
        <p class="aide">Les quantités sortent du stock des produits finis.</p>
        <label class="champ"><span>Reçu par (nom du réceptionnaire chez le client)</span><input name="receptionnaire" maxlength="80" required></label>`,
    });
    if (!v) return;
    await agir(() => V.confirmerLivraison(l, { receptionnaire: v.receptionnaire.trim() }), 'Livraison confirmée');
    rafraichir();
  }));
}

/* ------------------------------------------------------------------ */
/* Stock des produits finis, production, catalogue                     */
/* ------------------------------------------------------------------ */
async function ongletStock(conteneur, entete) {
  const stock = (await V.stockProduits()).sort((a, b) => a.produit.nom.localeCompare(b.produit.nom));
  const voirPrix = auth.peut('voirVentes');
  const tarifs = voirPrix ? await store.lister('tarifs') : [];
  const prix = (id) => tarifs.find((t) => t.id === V.idTarif(id))?.prixHT;
  const mouvements = (await store.lister('mouvementsProduits')).sort((a, b) => (b.creeLe || '').localeCompare(a.creeLe || '')).slice(0, 25);
  const nomProduit = (id) => stock.find((s) => s.produit.id === id)?.produit.nom || '—';
  const actifs = stock.filter((s) => s.produit.actif !== false);

  conteneur.innerHTML = `
    ${entete}
    <div class="barre-outils">
      <p class="aide">Stock calculé : production + ajustements − livraisons.${voirPrix ? '' : ' Aucun prix n\'est affiché ici.'}</p>
      <div class="barre-outils-fin">
        ${auth.peut('gererProduits') ? `<button class="btn btn-fantome" id="btn-produit" type="button">${icone('plus', 18)}Produit</button>` : ''}
        ${auth.peut('ajusterStockProduits') ? `<button class="btn btn-secondaire" id="btn-ajustement" type="button">${icone('reglages', 18)}Ajustement</button>` : ''}
        ${auth.peut('saisirProduction') ? `<button class="btn btn-primaire" id="btn-production" type="button">${icone('entree', 18)}Production</button>` : ''}
      </div>
    </div>
    <div class="carte defilement">
      <table class="tableau">
        <thead><tr><th>Produit</th><th class="num">Produit / entré</th><th class="num">Livré / sorti</th><th class="num">En stock</th>${voirPrix ? '<th class="num">Prix HT</th>' : ''}<th>État</th>${auth.peut('gererProduits') || auth.peut('gererVentes') ? '<th></th>' : ''}</tr></thead>
        <tbody>
          ${stock.map((s) => `<tr>
            <td><strong>${esc(s.produit.nom)}</strong>${s.produit.description ? `<br><span class="meta">${esc(s.produit.description)}</span>` : ''}</td>
            <td class="num">${nombre(s.entrees)}</td><td class="num">${nombre(s.sorties)}</td>
            <td class="num"><strong>${nombre(s.quantite)}</strong> ${esc(s.produit.unite)}</td>
            ${voirPrix ? `<td class="num">${prix(s.produit.id) != null ? fcfa(prix(s.produit.id)) : '—'}</td>` : ''}
            <td>${s.produit.actif === false ? pastille('neutre', 'fermer', 'Retiré') : s.bas ? pastille('attention', 'alerte', `Bas · seuil ${nombre(s.produit.seuilAlerte)}`) : pastille('ok', 'ok', 'Suffisant')}</td>
            ${auth.peut('gererProduits') || auth.peut('gererVentes') ? `<td><button class="btn-icone" data-produit="${esc(s.produit.id)}" type="button" aria-label="Modifier ${esc(s.produit.nom)}">${icone('modifier', 18)}</button></td>` : ''}
          </tr>`).join('') || '<tr><td colspan="7">Aucun produit au catalogue.</td></tr>'}
        </tbody>
      </table>
    </div>
    <h3 class="section-titre">Derniers mouvements</h3>
    <div class="carte defilement">
      <table class="tableau">
        <thead><tr><th>Date</th><th>Produit</th><th>Type</th><th class="num">Quantité</th><th>Détail</th></tr></thead>
        <tbody>${mouvements.map((m) => `<tr><td>${dateFr(m.date)}</td><td>${esc(nomProduit(m.produitId))}</td><td>${esc(V.TYPES_MOUVEMENT[m.type] || m.type)}</td>
          <td class="num">${['sortie', 'ajustement_moins'].includes(m.type) ? '−' : '+'}${nombre(m.quantite)}</td>
          <td>${esc([m.lot ? `Lot ${m.lot}` : '', m.commentaire, m.auteurNom].filter(Boolean).join(' · '))}</td></tr>`).join('') || '<tr><td colspan="5">Aucun mouvement.</td></tr>'}</tbody>
      </table>
    </div>`;

  const choixProduit = `<label class="champ"><span>Produit</span><select name="produitId" required><option value="">Choisir…</option>
    ${actifs.map((s) => `<option value="${esc(s.produit.id)}">${esc(s.produit.nom)} — en stock : ${nombre(s.quantite)} ${esc(s.produit.unite)}</option>`).join('')}</select></label>`;
  conteneur.querySelector('#btn-production')?.addEventListener('click', async () => {
    const v = await formulaire({ titre: 'Production (entrée en stock)', ok: 'Enregistrer',
      html: `${choixProduit}<div class="grille-2"><label class="champ"><span>Quantité produite</span><input type="number" name="quantite" required min="1" step="any"></label>
        <label class="champ"><span>N° de lot (facultatif)</span><input name="lot" maxlength="40"></label></div>
        <label class="champ"><span>Commentaire</span><input name="commentaire" maxlength="150" placeholder="Ex. Coulage du 12, décoffrage OK"></label>` });
    if (!v) return;
    await agir(() => V.mouvement(stock.find((s) => s.produit.id === v.produitId).produit, 'production', v.quantite, v.commentaire.trim(), v.lot.trim()), 'Production enregistrée');
    rafraichir();
  });
  conteneur.querySelector('#btn-ajustement')?.addEventListener('click', async () => {
    const v = await formulaire({ titre: 'Ajustement après inventaire', ok: 'Enregistrer',
      html: `${choixProduit}<div class="grille-2"><label class="champ"><span>Sens</span><select name="type"><option value="ajustement_moins">Retirer (casse, perte…)</option><option value="ajustement_plus">Ajouter (oubli de saisie…)</option></select></label>
        <label class="champ"><span>Quantité</span><input type="number" name="quantite" required min="1" step="any"></label></div>
        <label class="champ"><span>Justification (obligatoire)</span><input name="commentaire" required maxlength="150" placeholder="Ex. 3 poteaux fissurés au décoffrage"></label>`,
      valider: (val) => {
        const s = stock.find((x) => x.produit.id === val.produitId);
        return val.type === 'ajustement_moins' && s && Number(val.quantite) > s.quantite ? `Seulement ${nombre(s.quantite)} en stock.` : '';
      } });
    if (!v) return;
    await agir(() => V.mouvement(stock.find((s) => s.produit.id === v.produitId).produit, v.type, v.quantite, v.commentaire.trim()), 'Ajustement enregistré');
    rafraichir();
  });

  const editer = async (p) => {
    const avecFiche = auth.peut('gererProduits');
    const avecPrix = auth.peut('gererVentes');
    const v = await formulaire({ titre: p ? p.nom : 'Nouveau produit', ok: 'Enregistrer',
      html: `${avecFiche ? `
        <label class="champ"><span>Désignation</span><input name="nom" required maxlength="100" value="${esc(p?.nom || '')}" placeholder="Ex. Poteau béton armé 12 m"></label>
        <label class="champ"><span>Description</span><input name="description" maxlength="150" value="${esc(p?.description || '')}" placeholder="Ex. Effort en tête 400 daN"></label>
        <div class="grille-2"><label class="champ"><span>Unité</span><input name="unite" required maxlength="20" value="${esc(p?.unite || 'unité')}"></label>
        <label class="champ"><span>Seuil d'alerte</span><input type="number" name="seuilAlerte" min="0" step="any" value="${p?.seuilAlerte ?? ''}"></label></div>
        ${p ? `<label class="case"><input type="checkbox" name="retire" ${p.actif === false ? 'checked' : ''}><span>Retirer du catalogue</span></label>` : ''}` : ''}
        ${avecPrix ? `<label class="champ"><span>Prix de vente HT (FCFA)</span><input type="number" name="prixHT" min="0" step="1" value="${p ? (prix(p.id) ?? '') : ''}"></label>` : ''}` });
    if (!v) return;
    await agir(async () => {
      let produit = p;
      if (avecFiche) {
        produit = await store.enregistrer('produits', { ...(p || {}), nom: v.nom.trim(), description: v.description.trim(), unite: v.unite.trim(),
          seuilAlerte: v.seuilAlerte === '' ? null : Number(v.seuilAlerte), actif: !v.retire }, `Produit ${p ? 'modifié' : 'ajouté'} : ${v.nom}`);
      }
      if (avecPrix && v.prixHT !== '' && Number(v.prixHT) !== prix(produit.id)) {
        await store.enregistrer('tarifs', { id: V.idTarif(produit.id), produitId: produit.id, prixHT: Number(v.prixHT) }, `Tarif : ${produit.nom} à ${v.prixHT} FCFA HT`);
      }
    }, 'Produit enregistré');
    rafraichir();
  };
  conteneur.querySelector('#btn-produit')?.addEventListener('click', () => editer(null));
  $$('[data-produit]', conteneur).forEach((b) => b.addEventListener('click', () => editer(stock.find((s) => s.produit.id === b.dataset.produit).produit)));
}

/* ------------------------------------------------------------------ */
/* Clients                                                             */
/* ------------------------------------------------------------------ */
async function ongletClients(conteneur, entete) {
  const [clients, ventes, encaissements] = await Promise.all([store.lister('clients'), store.lister('ventes'), store.lister('encaissements')]);
  clients.sort((a, b) => a.nom.localeCompare(b.nom));
  const gerer = auth.peut('gererVentes');
  const du = (c) => ventes.filter((v) => v.clientId === c.id && v.statut === 'facturee').reduce((t, v) => t + V.situationPaiement(v, encaissements).reste, 0);
  const ca = (c) => ventes.filter((v) => v.clientId === c.id && v.statut === 'facturee').reduce((t, v) => t + (v.totalHT || 0), 0);

  conteneur.innerHTML = `
    ${entete}
    <div class="barre-outils"><p class="aide">${clients.length} client(s)</p>
      ${gerer ? `<button class="btn btn-primaire" id="btn-client" type="button">${icone('plus', 18)}Nouveau client</button>` : ''}</div>
    <div class="carte defilement">
      <table class="tableau">
        <thead><tr><th>Client</th><th>Contact</th><th>NIU</th><th class="num">Facturé HT</th><th class="num">Reste dû</th>${gerer ? '<th></th>' : ''}</tr></thead>
        <tbody>${clients.map((c) => `<tr>
          <td><strong>${esc(c.nom)}</strong><br><span class="meta">${esc(c.adresse || '')}</span></td>
          <td>${esc(c.telephone || '')}${c.email ? `<br><span class="meta">${esc(c.email)}</span>` : ''}</td>
          <td>${esc(c.niu || '—')}</td>
          <td class="num">${fcfa(ca(c))}</td>
          <td class="num ${du(c) > 0 ? 'texte-attention' : ''}">${fcfa(du(c))}</td>
          ${gerer ? `<td><button class="btn-icone" data-client="${esc(c.id)}" type="button" aria-label="Modifier ${esc(c.nom)}">${icone('modifier', 18)}</button></td>` : ''}
        </tr>`).join('') || '<tr><td colspan="6">Aucun client.</td></tr>'}</tbody>
      </table>
    </div>`;
  if (!gerer) return;
  const editer = async (c) => {
    const v = await formulaire({ titre: c ? c.nom : 'Nouveau client', ok: 'Enregistrer',
      html: `<label class="champ"><span>Nom ou raison sociale</span><input name="nom" required maxlength="120" value="${esc(c?.nom || '')}"></label>
        <div class="grille-2"><label class="champ"><span>Téléphone</span><input name="telephone" type="tel" maxlength="30" value="${esc(c?.telephone || '')}"></label>
        <label class="champ"><span>E-mail</span><input name="email" type="email" maxlength="120" value="${esc(c?.email || '')}"></label></div>
        <label class="champ"><span>Adresse</span><input name="adresse" maxlength="150" value="${esc(c?.adresse || '')}"></label>
        <div class="grille-2"><label class="champ"><span>N° contribuable (NIU)</span><input name="niu" maxlength="30" value="${esc(c?.niu || '')}"></label>
        <label class="champ"><span>RCCM</span><input name="rccm" maxlength="40" value="${esc(c?.rccm || '')}"></label></div>` });
    if (!v) return;
    await agir(() => store.enregistrer('clients', { ...(c || {}), ...Object.fromEntries(Object.entries(v).map(([k, x]) => [k, String(x).trim()])) },
      `Client ${c ? 'modifié' : 'ajouté'} : ${v.nom}`), 'Client enregistré');
    rafraichir();
  };
  conteneur.querySelector('#btn-client').addEventListener('click', () => editer(null));
  $$('[data-client]', conteneur).forEach((b) => b.addEventListener('click', () => editer(clients.find((c) => c.id === b.dataset.client))));
}

/* ------------------------------------------------------------------ */
/* Encaissements                                                       */
/* ------------------------------------------------------------------ */
async function ongletEncaissements(conteneur, entete) {
  const [ventes, encaissements] = await Promise.all([store.lister('ventes', (v) => v.statut === 'facturee'), store.lister('encaissements')]);
  const ouvertes = ventes.map((v) => ({ v, p: V.situationPaiement(v, encaissements) })).filter((x) => x.p.reste > 0)
    .sort((a, b) => (a.v.dateEcheance || '').localeCompare(b.v.dateEcheance || ''));
  const recents = encaissements.sort((a, b) => (b.date + (b.creeLe || '')).localeCompare(a.date + (a.creeLe || ''))).slice(0, 30);
  const peutEncaisser = auth.peut('encaisser');

  conteneur.innerHTML = `
    ${entete}
    <h3 class="section-titre">Factures à encaisser <span class="compteur-titre">${ouvertes.length}</span></h3>
    <div class="carte defilement">
      <table class="tableau">
        <thead><tr><th>Facture</th><th>Client</th><th>Échéance</th><th class="num">TTC</th><th class="num">Reste</th>${peutEncaisser ? '<th></th>' : ''}</tr></thead>
        <tbody>${ouvertes.map(({ v, p }) => `<tr data-vente="${esc(v.id)}">
          <td><a href="#/vente/${esc(v.id)}">${esc(v.numeroFacture)}</a></td><td>${esc(v.clientNom)}</td>
          <td class="${v.dateEcheance < aujourdhui() ? 'texte-critique' : ''}">${dateFr(v.dateEcheance)}</td>
          <td class="num">${fcfa(v.totalTTC)}</td><td class="num"><strong>${fcfa(p.reste)}</strong></td>
          ${peutEncaisser ? `<td><button class="btn btn-secondaire btn-petit" data-encaisser type="button">${icone('reception', 16)}Encaisser</button></td>` : ''}
        </tr>`).join('') || '<tr><td colspan="6">Toutes les factures sont soldées.</td></tr>'}</tbody>
      </table>
    </div>
    <h3 class="section-titre">Derniers encaissements</h3>
    <div class="carte defilement">
      <table class="tableau">
        <thead><tr><th>Date</th><th>Facture</th><th>Client</th><th>Mode</th><th class="num">Montant</th><th>Saisi par</th>${auth.peut('reglerVentes') || auth.utilisateurCourant()?.role === 'daf' ? '<th></th>' : ''}</tr></thead>
        <tbody>${recents.map((e) => `<tr class="${e.annule ? 'ligne-annulee' : ''}" data-encaissement="${esc(e.id)}">
          <td>${dateFr(e.date)}</td><td>${esc(e.factureNumero || '')}</td><td>${esc(e.clientNom || '')}</td>
          <td>${esc(V.MODES_PAIEMENT[e.mode] || e.mode)}${e.reference ? `<br><span class="meta">${esc(e.reference)}</span>` : ''}</td>
          <td class="num">${e.annule ? `<s>${fcfa(e.montant)}</s> annulé` : fcfa(e.montant)}</td>
          <td>${esc(e.auteurNom || '')}${e.auteurPoste ? `<br><span class="meta">${esc(e.auteurPoste)}</span>` : ''}</td>
          ${auth.peut('reglerVentes') || auth.utilisateurCourant()?.role === 'daf' ? `<td>${e.annule ? '' : `<button class="btn-icone" data-annuler type="button" aria-label="Annuler l'encaissement">${icone('fermer', 18)}</button>`}</td>` : ''}
        </tr>`).join('') || '<tr><td colspan="7">Aucun encaissement.</td></tr>'}</tbody>
      </table>
    </div>`;

  $$('[data-encaisser]', conteneur).forEach((b) => b.addEventListener('click', async () => {
    const v = ventes.find((x) => x.id === b.closest('[data-vente]').dataset.vente);
    if (await saisirEncaissement(v, encaissements)) rafraichir();
  }));
  $$('[data-annuler]', conteneur).forEach((b) => b.addEventListener('click', async () => {
    const e = encaissements.find((x) => x.id === b.closest('[data-encaissement]').dataset.encaissement);
    const v = await formulaire({ titre: 'Annuler un encaissement', ok: 'Annuler l\'encaissement', danger: true,
      html: `<p>${fcfa(e.montant)} sur ${esc(e.factureNumero)} (${esc(e.clientNom)}).</p><label class="champ"><span>Motif</span><input name="motif" required maxlength="150"></label>` });
    if (!v) return;
    await agir(() => store.enregistrer('encaissements', { ...e, annule: true, motifAnnulation: v.motif.trim() }, `Encaissement annulé : ${e.factureNumero}`), 'Encaissement annulé');
    rafraichir();
  }));
}

/** Fenêtre « Encaisser » (montant proposé : le reste à payer) */
export async function saisirEncaissement(vente, encaissements) {
  const { reste } = V.situationPaiement(vente, encaissements);
  const v = await formulaire({ titre: `Encaisser ${vente.numeroFacture}`, ok: 'Enregistrer le paiement',
    html: `<p>${esc(vente.clientNom)} · reste à payer : <strong>${fcfa(reste)}</strong></p>
      <div class="grille-2"><label class="champ"><span>Montant (FCFA)</span><input type="number" name="montant" required min="1" max="${reste}" step="1" value="${reste}"></label>
      <label class="champ"><span>Date</span><input type="date" name="date" required value="${aujourdhui()}" max="${aujourdhui()}"></label></div>
      <label class="champ"><span>Mode de paiement</span><select name="mode">${Object.entries(V.MODES_PAIEMENT).map(([k, t]) => `<option value="${k}">${esc(t)}</option>`).join('')}</select></label>
      <label class="champ"><span>Référence (n° de transaction, de chèque, de bordereau)</span><input name="reference" maxlength="60"></label>`,
    valider: (val) => (Number(val.montant) > reste ? `Le reste à payer est de ${fcfa(reste)}.` : '') });
  if (!v) return null;
  return agir(() => V.encaisser(vente, { montant: v.montant, mode: v.mode, reference: v.reference.trim(), date: v.date }), 'Paiement enregistré');
}

/* ------------------------------------------------------------------ */
/* Réglages (DG)                                                       */
/* ------------------------------------------------------------------ */
async function ongletReglages(conteneur, entete) {
  const r = await V.reglages();
  conteneur.innerHTML = `
    ${entete}
    <form class="carte formulaire-carte" id="form-reglages">
      <h3>Réglages des ventes</h3>
      <div class="grille-2">
        <label class="champ"><span>Taux de TVA (%)</span><input type="number" name="tauxTVA" required min="0" max="50" step="0.01" value="${r.tauxTVA}"></label>
        <label class="champ"><span>Délai de paiement (jours)</span><input type="number" name="delaiPaiementJours" required min="0" max="365" value="${r.delaiPaiementJours}"></label>
        <label class="champ"><span>Validité des devis (jours)</span><input type="number" name="validiteDevisJours" required min="1" max="365" value="${r.validiteDevisJours}"></label>
      </div>
      <label class="champ"><span>Mentions en bas des factures</span><textarea name="mentions" maxlength="500" rows="3" placeholder="Ex. Paiement par virement : banque, n° de compte…">${esc(r.mentions)}</textarea></label>
      <p class="aide">Le nouveau taux s'applique aux nouveaux devis ; une facture émise garde le sien. NIU et RCCM de l'entreprise : profil de l'entreprise.</p>
      <button class="btn btn-primaire" type="submit">${icone('valider', 18)}Enregistrer</button>
    </form>`;
  conteneur.querySelector('#form-reglages').addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.target).entries());
    await agir(() => store.enregistrer('tarifs', { ...r, id: 'reglages', tauxTVA: Number(v.tauxTVA), delaiPaiementJours: Number(v.delaiPaiementJours),
      validiteDevisJours: Number(v.validiteDevisJours), mentions: v.mentions.trim() }, 'Réglages des ventes modifiés'), 'Réglages enregistrés');
    rafraichir();
  });
}
