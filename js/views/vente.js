/**
 * views/vente.js — Fiche d'une vente (version 0.18) : la pièce (devis, bon de commande ou facture),
 * imprimable telle quelle, et les actions possibles selon son statut et le rôle.
 *
 *   devis     → Modifier · Confirmer la commande · Annuler
 *   commande  → Modifier · Préparer une livraison · Émettre la facture · Annuler
 *   facturee  → Préparer une livraison (reste à livrer) · Encaisser · (figée : ni modification ni annulation)
 */
import * as store from '../store.js';
import * as auth from '../auth.js';
import * as V from '../ventes.js';
import { entreprise, logoHtml } from '../entreprise.js';
import { icone } from '../icones.js';
import { formulaire, confirmer } from '../ui.js';
import { esc, fcfa, nombre, dateFr, toast, pastille, $$ } from '../utils.js';
import { rafraichir, etatVide } from '../app.js';
import { editerVente, saisirEncaissement } from './ventes.js';

const TITRES = { devis: 'Devis', commande: 'Bon de commande', facturee: 'Facture', annulee: 'Vente annulée' };

export async function afficher(conteneur, { id }) {
  if (!auth.peut('voirVentes')) { conteneur.innerHTML = etatVide('cadenas', 'Accès réservé'); return; }
  const vente = await store.obtenir('ventes', id);
  if (!vente) { conteneur.innerHTML = etatVide('document', 'Vente introuvable'); return; }
  const [clients, livraisons, encaissements] = await Promise.all([store.lister('clients'), store.lister('livraisons'), store.lister('encaissements')]);
  const client = clients.find((c) => c.id === vente.clientId) || { nom: vente.clientNom };
  const e = entreprise();
  const pay = V.situationPaiement(vente, encaissements);
  const reste = V.resteALivrer(vente, livraisons);
  const bons = livraisons.filter((l) => l.venteId === vente.id).sort((a, b) => (a.creeLe || '').localeCompare(b.creeLe || ''));
  const gerer = auth.peut('gererVentes');
  const numero = vente.statut === 'facturee' ? vente.numeroFacture : vente.statut === 'commande' ? vente.numeroCommande : vente.numeroDevis;
  const date = vente.statut === 'facturee' ? vente.dateFacture : vente.statut === 'commande' ? vente.dateCommande : vente.dateDevis;
  const t = V.totaux(vente.lignes, vente.remise, vente.tauxTVA);

  const boutons = [];
  if (gerer && ['devis', 'commande'].includes(vente.statut)) boutons.push(`<button class="btn btn-fantome" data-action="modifier" type="button">${icone('modifier', 18)}Modifier</button>`);
  if (gerer && vente.statut === 'devis') boutons.push(`<button class="btn btn-primaire" data-action="commande" type="button">${icone('valider', 18)}Confirmer la commande</button>`);
  if (gerer && ['commande', 'facturee'].includes(vente.statut) && reste.length) boutons.push(`<button class="btn btn-secondaire" data-action="livraison" type="button">${icone('camion', 18)}Préparer une livraison</button>`);
  if (gerer && vente.statut === 'commande') boutons.push(`<button class="btn btn-primaire" data-action="facturer" type="button">${icone('document', 18)}Émettre la facture</button>`);
  if (auth.peut('encaisser') && vente.statut === 'facturee' && pay.reste > 0) boutons.push(`<button class="btn btn-succes" data-action="encaisser" type="button">${icone('reception', 18)}Encaisser</button>`);
  if (gerer && ['devis', 'commande'].includes(vente.statut)) boutons.push(`<button class="btn btn-fantome" data-action="annuler" type="button">${icone('fermer', 18)}Annuler</button>`);
  boutons.push(`<button class="btn btn-fantome" data-action="imprimer" type="button">${icone('imprimer', 18)}Imprimer / PDF</button>`);

  conteneur.innerHTML = `
    <div class="barre-outils non-imprimable">
      <a class="btn btn-fantome" href="#/ventes?onglet=ventes">${icone('gauche', 18)}Ventes</a>
      <div class="barre-outils-fin">${boutons.join('')}</div>
    </div>
    ${vente.statut === 'facturee' ? `<p class="aide non-imprimable">${pay.etat === 'soldee' ? pastille('ok', 'ok', 'Facture soldée')
      : pastille(vente.dateEcheance < new Date().toISOString().slice(0, 10) ? 'critique' : 'attention', 'alerte', `Reste à payer ${fcfa(pay.reste)} · échéance ${dateFr(vente.dateEcheance)}`)}</p>` : ''}

    <article class="carte piece-vente piece-imprimable">
      <header class="piece-entete">
        <div class="piece-emetteur">
          ${logoHtml(48)}
          <div><strong>${esc(e.raisonSociale)}</strong><br>${esc(e.adresse || '')} ${esc(e.ville || '')}<br>${esc(e.telephone || '')} ${esc(e.email || '')}
          ${e.niu ? `<br>NIU : ${esc(e.niu)}` : ''}${e.rccm ? ` · RCCM : ${esc(e.rccm)}` : ''}</div>
        </div>
        <div class="piece-titre">
          <h2>${esc(TITRES[vente.statut])}</h2>
          <p><strong>${esc(numero || '')}</strong><br>du ${dateFr(date)}</p>
          ${vente.statut !== 'devis' && vente.numeroDevis ? `<p class="meta">Devis ${esc(vente.numeroDevis)}${vente.numeroCommande && vente.statut === 'facturee' ? ` · Commande ${esc(vente.numeroCommande)}` : ''}</p>` : ''}
        </div>
      </header>
      <section class="piece-client">
        <span class="meta">Client</span><br><strong>${esc(client.nom)}</strong>
        ${client.adresse ? `<br>${esc(client.adresse)}` : ''}${client.telephone ? `<br>${esc(client.telephone)}` : ''}
        ${client.niu ? `<br>NIU : ${esc(client.niu)}` : ''}${client.rccm ? ` · RCCM : ${esc(client.rccm)}` : ''}
      </section>
      ${vente.objet ? `<p><strong>Objet :</strong> ${esc(vente.objet)}</p>` : ''}
      <div class="defilement">
        <table class="tableau piece-lignes">
          <thead><tr><th>Désignation</th><th class="num">Quantité</th><th class="num">Prix unitaire HT</th><th class="num">Montant HT</th></tr></thead>
          <tbody>${vente.lignes.map((l) => `<tr><td>${esc(l.designation)}</td><td class="num">${nombre(l.quantite)} ${esc(l.unite || '')}</td>
            <td class="num">${fcfa(l.prixHT)}</td><td class="num">${fcfa(l.quantite * l.prixHT)}</td></tr>`).join('')}</tbody>
        </table>
      </div>
      <table class="piece-totaux">
        ${vente.remise ? `<tr><td>Total brut HT</td><td class="num">${fcfa(t.brut)}</td></tr><tr><td>Remise ${String(vente.remise).replace('.', ',')} %</td><td class="num">− ${fcfa(t.brut - vente.totalHT)}</td></tr>` : ''}
        <tr><td>Total HT</td><td class="num">${fcfa(vente.totalHT)}</td></tr>
        <tr><td>TVA ${String(vente.tauxTVA).replace('.', ',')} %</td><td class="num">${fcfa(vente.montantTVA)}</td></tr>
        <tr class="piece-ttc"><td>Total TTC</td><td class="num">${fcfa(vente.totalTTC)}</td></tr>
        ${vente.statut === 'facturee' && pay.encaisse ? `<tr><td>Déjà payé</td><td class="num">${fcfa(pay.encaisse)}</td></tr><tr><td><strong>Reste à payer</strong></td><td class="num"><strong>${fcfa(pay.reste)}</strong></td></tr>` : ''}
      </table>
      <p class="piece-lettres">Arrêté${vente.statut === 'facturee' ? 'e la présente facture' : vente.statut === 'devis' ? ' le présent devis' : ' le présent bon de commande'} à la somme de
        <strong>${esc(V.enLettres(vente.totalTTC))} francs CFA</strong> toutes taxes comprises.</p>
      ${vente.statut === 'devis' ? `<p class="meta">Devis valable ${nombre(vente.validiteJours || 30)} jours.</p>` : ''}
      ${vente.statut === 'facturee' ? `<p class="meta">Échéance de paiement : ${dateFr(vente.dateEcheance)}.</p>` : ''}
      ${vente.mentions ? `<p class="meta">${esc(vente.mentions)}</p>` : ''}
      <footer class="piece-pied"><span>Établi par ${esc(vente.auteurNom || '')}${vente.auteurPoste ? ` — ${esc(vente.auteurPoste)}` : ''}</span><span>Signature et cachet</span></footer>
    </article>

    <section class="non-imprimable">
      <h3 class="section-titre">Livraisons <span class="compteur-titre">${bons.length}</span></h3>
      ${reste.length && vente.statut !== 'devis' && vente.statut !== 'annulee' ? `<p class="aide">Reste à livrer : ${reste.map((l) => `${nombre(l.quantite)} ${esc(l.unite || '')} ${esc(l.designation)}`).join(', ')}</p>` : ''}
      <ul class="liste-simple carte">${bons.map((b) => `<li><strong>${esc(b.numero)}</strong> · ${b.lignes.map((l) => `${nombre(l.quantite)} ${esc(l.designation)}`).join(', ')}
        ${pastille(V.STATUTS_LIVRAISON[b.statut].classe, 'camion', V.STATUTS_LIVRAISON[b.statut].texte)}${b.dateLivraison ? ` <span class="meta">le ${dateFr(b.dateLivraison)}</span>` : ''}</li>`).join('') || '<li class="meta">Aucun bon de livraison.</li>'}</ul>
      ${vente.statut === 'facturee' ? `
        <h3 class="section-titre">Paiements <span class="compteur-titre">${pay.recus.length}</span></h3>
        <ul class="liste-simple carte">${pay.recus.map((p) => `<li>${dateFr(p.date)} · <strong>${fcfa(p.montant)}</strong> · ${esc(V.MODES_PAIEMENT[p.mode] || p.mode)}${p.reference ? ` (${esc(p.reference)})` : ''}
          <span class="meta">— ${esc(p.auteurNom || '')}</span></li>`).join('') || '<li class="meta">Aucun paiement reçu.</li>'}</ul>` : ''}
    </section>`;

  $$('[data-action]', conteneur).forEach((b) => b.addEventListener('click', async () => {
    const a = b.dataset.action;
    try {
      if (a === 'imprimer') return window.print();
      if (a === 'modifier') { if (await editerVente(vente)) rafraichir(); return; }
      if (a === 'encaisser') { if (await saisirEncaissement(vente, encaissements)) rafraichir(); return; }
      if (a === 'commande') {
        if (!await confirmer(`Le client confirme le devis ${vente.numeroDevis} (${fcfa(vente.totalTTC)} TTC) ? Il devient une commande.`, { ok: 'Confirmer la commande' })) return;
        await V.enregistrerVente(vente, { statut: 'commande' });
        toast('Commande confirmée');
      } else if (a === 'facturer') {
        if (!await confirmer(`Émettre la facture de ${fcfa(vente.totalTTC)} TTC pour ${vente.clientNom} ? Une facture émise ne se modifie plus.`, { ok: 'Émettre la facture' })) return;
        await V.facturer(vente);
        toast('Facture émise');
      } else if (a === 'annuler') {
        if (!await confirmer(`Annuler ${numero} ? Cette action est définitive.`, { ok: 'Annuler la vente', danger: true })) return;
        if (bons.some((x) => x.statut === 'livree')) throw new Error('Des produits ont déjà été livrés : annulation impossible.');
        await store.enregistrer('ventes', { ...vente, statut: 'annulee' }, `Vente ${numero} annulée`);
        toast('Vente annulée');
      } else if (a === 'livraison') {
        const v = await formulaire({ titre: 'Préparer un bon de livraison', ok: 'Créer le bon',
          html: `<p class="aide">Le bon ne porte aucun prix : le magasin le voit et confirme la livraison.</p>
            ${reste.map((l, i) => `<label class="champ"><span>${esc(l.designation)} (reste ${nombre(l.quantite)} ${esc(l.unite || '')})</span>
              <input type="number" name="q_${i}" min="0" max="${l.quantite}" step="any" value="${l.quantite}"></label>`).join('')}
            <label class="champ"><span>Adresse de livraison</span><input name="adresse" maxlength="150" value="${esc(vente.adresseLivraison || client.adresse || '')}"></label>`,
          valider: (val) => (reste.some((l, i) => Number(val[`q_${i}`]) > 0) ? '' : 'Indiquez au moins une quantité.') });
        if (!v) return;
        const liv = await V.preparerLivraison(vente, reste.map((l, i) => ({ ...l, quantite: Number(v[`q_${i}`]) || 0 })), { adresse: v.adresse.trim() });
        toast(`Bon ${liv.numero} transmis au magasin`);
      }
      rafraichir();
    } catch (err) { toast(err.message, 'erreur'); }
  }));
}
