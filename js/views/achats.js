/**
 * views/achats.js — Circuit des achats.
 *
 * Étapes d'une demande d'achat (chaque étape est tracée dans l'historique) :
 *   1. en_attente : le chantier, le magasin ou les achats font une demande
 *   2. validee    : validée par la personne dont le SEUIL couvre le montant
 *                   (conducteur ≤ 500 000, dir. travaux ≤ 2 M, dir. technique ≤ 5 M, DAF/DG : tout)
 *      refusee    : ... ou refusée, avec un motif
 *   3. commandee  : le service achats passe la commande au fournisseur
 *   4. livree     : réception sur le chantier avec la quantité RÉELLEMENT reçue
 *                   -> crée automatiquement l'entrée de stock ET la dépense (voir metier.js)
 *
 * But : supprimer les écarts entre "commandé", "livré" et "payé".
 */

import * as store from '../store.js';
import * as auth from '../auth.js';
import { receptionnerDemande } from '../metier.js';
import { icone } from '../icones.js';
import { formulaire } from '../ui.js';
import { esc, fcfa, nombre, dateFr, toast, options, pastille, $$ } from '../utils.js';
import { exporterCsv } from '../export.js';
import { rafraichir, allerA, etatVide } from '../app.js';

export const STATUTS = {
  en_attente: { texte: 'À valider', icone: 'historique', classe: 'attention' },
  validee: { texte: 'Validée', icone: 'valider', classe: 'ok' },
  refusee: { texte: 'Refusée', icone: 'fermer', classe: 'critique' },
  commandee: { texte: 'Commandée', icone: 'camion', classe: 'info' },
  livree: { texte: 'Livrée', icone: 'reception', classe: 'neutre' },
};

export async function afficher(conteneur, { query }) {
  const chantiers = auth.filtrerChantiersVisibles(await store.lister('chantiers'));
  const ids = chantiers.map((c) => c.id);
  const [articles, lignesBudget, utilisateurs, toutes] = await Promise.all([
    store.lister('articles'),
    store.lister('lignesBudget', (l) => ids.includes(l.chantierId)),
    store.lister('utilisateurs'),
    store.lister('demandesAchat', (d) => ids.includes(d.chantierId)),
  ]);

  const filtre = STATUTS[query.filtre] ? query.filtre : 'toutes';
  const demandes = toutes.filter((d) => filtre === 'toutes' || d.statut === filtre)
    .sort((a, b) => (b.creeLe || '').localeCompare(a.creeLe || ''));

  const nomChantier = (id) => chantiers.find((c) => c.id === id)?.nom || '—';
  const article = (id) => articles.find((a) => a.id === id);
  const nomUtil = (id) => utilisateurs.find((u) => u.id === id)?.nom || '—';
  const montantEstime = (d) => d.quantite * d.prixUnitaireEstime;
  // v0.15 : sans accès au budget (magasinier...), aucun montant n'est affiché : gestion du stock seulement
  const voirMontants = auth.peut('voirBudget');

  /** Boutons disponibles selon le statut de la demande et le rôle */
  function boutonsActions(d) {
    const b = [];
    if (d.statut === 'en_attente') {
      if (auth.peutValiderMontant(montantEstime(d), d.chantierId)) {
        b.push(`<button class="btn btn-succes btn-petit" data-action="valider" type="button">${icone('valider', 16)}Valider</button>`);
        b.push(`<button class="btn btn-fantome btn-petit" data-action="refuser" type="button">${icone('fermer', 16)}Refuser</button>`);
      } else if (auth.peut('validerAchat') && auth.estMembre(d.chantierId)) {
        b.push(`<span class="aide">${icone('info', 14)} Au-delà de votre seuil (${fcfa(auth.seuilValidation())}) : validation par un niveau supérieur.</span>`);
      }
    }
    if (d.statut === 'validee' && auth.peut('passerCommande')) {
      b.push(`<button class="btn btn-primaire btn-petit" data-action="commander" type="button">${icone('camion', 16)}Marquer commandée</button>`);
    }
    if (d.statut === 'commandee' && auth.peut('receptionner') && auth.estMembre(d.chantierId)) {
      b.push(`<button class="btn btn-primaire btn-petit" data-action="receptionner" type="button">${icone('reception', 16)}Réceptionner</button>`);
    }
    return b.join('');
  }

  conteneur.innerHTML = `
    <div class="barre-outils">
      <nav class="filtres" aria-label="Filtrer par statut">
        <a href="#/achats" class="${filtre === 'toutes' ? 'actif' : ''}">Toutes <span>${toutes.length}</span></a>
        ${Object.entries(STATUTS).map(([cle, s]) => `
          <a href="#/achats?filtre=${cle}" class="${filtre === cle ? 'actif' : ''}">${esc(s.texte)} <span>${toutes.filter((d) => d.statut === cle).length}</span></a>`).join('')}
      </nav>
      <div class="barre-outils-fin">
        ${auth.peut('exporter') ? `<button class="btn btn-fantome" id="btn-export" type="button">${icone('telecharger', 18)}Exporter</button>` : ''}
        ${auth.peut('creerDemandeAchat') && chantiers.length ? `<button class="btn btn-primaire" id="btn-nouvelle" type="button">${icone('plus', 18)}Demande d'achat</button>` : ''}
      </div>
    </div>

    <div class="grille-cartes grille-large">
      ${demandes.map((d) => {
        const a = article(d.articleId);
        const s = STATUTS[d.statut];
        const ecart = d.statut === 'livree' ? d.quantiteRecue - d.quantite : 0;
        return `
        <article class="carte demande" data-id="${esc(d.id)}">
          <div class="ligne-titre">
            <div>
              <span class="surtitre">${esc(d.numero)}${d.urgence === 'urgent' ? ` · <span class="texte-critique">Urgent</span>` : ''}</span>
              <strong>${esc(a?.nom || 'Article inconnu')}</strong>
            </div>
            ${pastille(s.classe, s.icone, s.texte)}
          </div>
          <div class="mini-chiffres">
            <div><small>Quantité</small><strong>${nombre(d.quantite)} ${esc(a?.unite || '')}</strong></div>
            ${voirMontants ? `<div><small>Montant estimé</small><strong>${fcfa(montantEstime(d))}</strong></div>` : ''}
          </div>
          <p class="meta">${icone('chantier', 14)}${esc(nomChantier(d.chantierId))}</p>
          <p class="meta">Demandée par ${esc(nomUtil(d.creePar))} le ${dateFr(d.creeLe)}${d.validePar ? ` · ${d.statut === 'refusee' ? 'refusée' : 'validée'} par ${esc(nomUtil(d.validePar))}` : ''}</p>
          ${d.commentaire ? `<p class="citation">${esc(d.commentaire)}</p>` : ''}
          ${d.motifRefus ? `<p class="citation citation-critique">Motif du refus : ${esc(d.motifRefus)}</p>` : ''}
          ${d.statut === 'livree' ? `
            <p class="citation ${ecart !== 0 ? 'citation-critique' : 'citation-ok'}">
              Reçu ${nombre(d.quantiteRecue)} ${esc(a?.unite || '')}${voirMontants ? ` à ${fcfa(d.prixUnitaireReel)} l'unité` : ''}
              ${ecart !== 0 ? `— écart de ${ecart > 0 ? '+' : ''}${nombre(ecart)} par rapport à la commande` : '— conforme à la commande'}
              ${d.numeroBL ? ` · BL ${esc(d.numeroBL)}` : ''}
            </p>` : ''}
          <div class="actions-carte">${boutonsActions(d)}</div>
        </article>`;
      }).join('') || etatVide('achats', 'Aucune demande', filtre === 'toutes' ? 'Aucune demande d\'achat pour vos chantiers.' : 'Aucune demande avec ce statut.')}
    </div>
  `;

  /* --------- Nouvelle demande --------- */
  const nouvelleDemande = async () => {
    const v = await formulaire({
      titre: 'Nouvelle demande d\'achat',
      ok: 'Envoyer pour validation',
      html: `
        <label class="champ"><span>Chantier</span><select name="chantierId" id="dlg-chantier" required>${options(chantiers, chantiers.length === 1 ? chantiers[0].id : null)}</select></label>
        <label class="champ"><span>Article</span>
          <select name="articleId" id="dlg-article" required><option value="">Choisir…</option>
            ${articles.filter((a) => a.actif !== false).map((a) => `<option value="${esc(a.id)}" data-prix="${Number(a.prixRef) || 0}">${esc(a.nom)} (${esc(a.unite)})</option>`).join('')}
          </select></label>
        <div class="grille-2">
          <label class="champ"><span>Quantité</span><input type="number" name="quantite" id="dlg-qte" required min="0.01" step="any" inputmode="decimal"></label>
          ${voirMontants ? `<label class="champ"><span>Prix unitaire estimé</span><input type="number" name="prixUnitaireEstime" id="dlg-prix" required min="0" step="1" inputmode="numeric"></label>`
            // Sans accès aux montants : le prix de référence de l'article est repris (le valideur le voit)
            : '<input type="hidden" name="prixUnitaireEstime" id="dlg-prix" value="0">'}
        </div>
        ${voirMontants ? '<label class="champ"><span>Poste de budget</span><select name="ligneBudgetId" id="dlg-ligne" required></select></label>'
          : '<p class="aide">Le poste de budget et le prix seront vérifiés par la personne qui valide la demande.</p>'}
        <label class="champ"><span>Fournisseur proposé (facultatif)</span><input name="fournisseur" maxlength="100"></label>
        <div class="segmente" role="radiogroup" aria-label="Urgence">
          <label><input type="radio" name="urgence" value="normal" checked><span>Normal</span></label>
          <label><input type="radio" name="urgence" value="urgent"><span>Urgent</span></label>
        </div>
        <label class="champ"><span>Commentaire</span><textarea name="commentaire" rows="2" maxlength="500"></textarea></label>
        <p class="total-estime" id="dlg-total"></p>`,
      apresOuverture: (dlg) => {
        const chantier = dlg.querySelector('#dlg-chantier');
        const ligne = dlg.querySelector('#dlg-ligne');
        const art = dlg.querySelector('#dlg-article');
        const qte = dlg.querySelector('#dlg-qte');
        const prix = dlg.querySelector('#dlg-prix');
        // Les postes de budget proposés dépendent du chantier choisi
        const majLignes = () => {
          if (!ligne) return;
          const lignes = lignesBudget.filter((l) => l.chantierId === chantier.value);
          ligne.innerHTML = options(lignes, lignes.find((l) => l.lot === 'gros_oeuvre')?.id, 'id', 'libelle');
        };
        // Total estimé pendant la saisie
        const majTotal = () => {
          const total = Number(qte.value || 0) * Number(prix.value || 0);
          dlg.querySelector('#dlg-total').textContent = total && voirMontants ? `Total estimé : ${fcfa(total)}` : '';
        };
        chantier.addEventListener('change', majLignes);
        // Le prix de référence de l'article est proposé automatiquement
        art.addEventListener('change', () => { prix.value = art.selectedOptions[0]?.dataset.prix || ''; majTotal(); });
        qte.addEventListener('input', majTotal);
        prix.addEventListener('input', majTotal);
        majLignes();
      },
    });
    if (!v) return;
    const numero = 'DA-' + String((await store.lister('demandesAchat')).length + 1).padStart(4, '0');
    // NB : avec plusieurs téléphones hors ligne, deux demandes pourraient recevoir le même
    // numéro. Avec Firebase, le numéro définitif sera attribué par le serveur.
    await store.enregistrer('demandesAchat', {
      numero, chantierId: v.chantierId, articleId: v.articleId, ligneBudgetId: v.ligneBudgetId || '',
      quantite: Number(v.quantite), prixUnitaireEstime: Number(v.prixUnitaireEstime),
      fournisseur: v.fournisseur.trim(), urgence: v.urgence, commentaire: v.commentaire.trim(), statut: 'en_attente',
    }, `Demande d'achat ${numero} créée`);
    toast(`Demande ${numero} envoyée pour validation`);
    allerA('#/achats?filtre=en_attente');
  };
  conteneur.querySelector('#btn-nouvelle')?.addEventListener('click', nouvelleDemande);
  // Arrivée depuis un raccourci de l'accueil (#/achats?nouveau=1)
  if (query.nouveau && auth.peut('creerDemandeAchat') && chantiers.length) {
    history.replaceState(null, '', '#/achats');
    nouvelleDemande();
  }

  /* --------- Actions sur les demandes --------- */
  $$('[data-action]', conteneur).forEach((bouton) => {
    bouton.addEventListener('click', async () => {
      const d = toutes.find((x) => x.id === bouton.closest('[data-id]').dataset.id);
      const u = auth.utilisateurCourant();
      const a = article(d.articleId);
      const action = bouton.dataset.action;

      if (action === 'valider') {
        await store.enregistrer('demandesAchat', { ...d, statut: 'validee', validePar: u.id, dateValidation: new Date().toISOString() }, `Demande ${d.numero} validée`);
        toast(`${d.numero} validée`);
      }

      if (action === 'refuser') {
        const v = await formulaire({
          titre: `Refuser ${d.numero}`, ok: 'Refuser la demande', danger: true,
          html: '<label class="champ"><span>Motif du refus</span><textarea name="motif" rows="3" required maxlength="300" placeholder="Ex. Stock suffisant au dépôt"></textarea></label>',
        });
        if (!v) return;
        await store.enregistrer('demandesAchat', { ...d, statut: 'refusee', validePar: u.id, motifRefus: v.motif.trim(), dateValidation: new Date().toISOString() },
          `Demande ${d.numero} refusée : ${v.motif}`);
        toast(`${d.numero} refusée`, 'info');
      }

      if (action === 'commander') {
        const v = await formulaire({
          titre: `Commander ${d.numero}`, ok: 'Confirmer la commande',
          html: `<label class="champ"><span>Fournisseur retenu</span><input name="fournisseur" required maxlength="100" value="${esc(d.fournisseur || '')}"></label>
                 <label class="champ"><span>N° de bon de commande (facultatif)</span><input name="numeroBC" maxlength="50"></label>`,
        });
        if (!v) return;
        await store.enregistrer('demandesAchat', { ...d, statut: 'commandee', fournisseur: v.fournisseur.trim(), numeroBC: v.numeroBC.trim(), dateCommande: new Date().toISOString() },
          `Demande ${d.numero} commandée chez ${v.fournisseur}`);
        toast(`${d.numero} commandée`);
      }

      if (action === 'receptionner') {
        // Saisie de ce qui est RÉELLEMENT arrivé sur le chantier
        const v = await formulaire({
          titre: `Réception ${d.numero}`, ok: 'Enregistrer la réception',
          html: `
            <p class="aide">Commandé : <strong>${nombre(d.quantite)} ${esc(a?.unite || '')}</strong> de ${esc(a?.nom || '')}. Comptez ce qui est réellement livré.</p>
            <div class="grille-2">
              <label class="champ"><span>Quantité reçue</span><input type="number" name="quantite" required min="0.01" step="any" inputmode="decimal" value="${d.quantite}"></label>
              ${voirMontants ? `<label class="champ"><span>Prix unitaire facturé</span><input type="number" name="prix" required min="0" step="1" inputmode="numeric" value="${d.prixUnitaireEstime}"></label>`
                // Sans accès aux montants : prix estimé repris, corrigé si besoin par la comptabilité
                : `<input type="hidden" name="prix" value="${d.prixUnitaireEstime}">`}
            </div>
            <label class="champ"><span>N° du bon de livraison</span><input name="bl" maxlength="50"></label>`,
        });
        if (!v) return;
        await receptionnerDemande(d, Number(v.quantite), Number(v.prix), v.bl.trim());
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
      { titre: 'Fournisseur', valeur: (d) => d.fournisseur || '' },
      { titre: 'Statut', valeur: (d) => STATUTS[d.statut].texte },
      { titre: 'Demandé par', valeur: (d) => nomUtil(d.creePar) },
      { titre: 'Date', valeur: (d) => (d.creeLe || '').slice(0, 10) },
    ], demandes);
  });
}
