// Module Ventes (v0.18), serveur de DÉMONSTRATION : les règles sont appliquées PAR LE SERVEUR
// (un téléphone modifié ou un appel direct à l'API ne peut pas les contourner).
// Lancer avec : NODE_USE_ENV_PROXY=1 node tests/serveur-ventes.test.js
// Les documents créés portent l'identifiant « tst_… » : à effacer ensuite (voir tests/README.md).
const fs = require('fs'), path = require('path');
const RACINE = path.resolve(__dirname, '..');
const IDS = JSON.parse(fs.readFileSync(RACINE + '/prive/identifiants-demo.json', 'utf8')).comptes;
const mdp = (id) => IDS.find((c) => c.identifiant === id).motDePasse;
const URL = 'https://jpuzsctvpphqaghncjvc.supabase.co';
const CLE = 'sb_publishable_9OM1mCo52vseUnXPQvVQbQ_M1cvYTEK';
const S = Date.now().toString(36);
let ok = 0, ko = 0;
const verif = (c, m) => { if (c) { ok++; console.log('ok   ', m); } else { ko++; console.log('ÉCHEC', m); } };

async function jeton(identifiant) {
  const r = await fetch(`${URL}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: CLE, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: `${identifiant}@demo.btp.example.com`, password: mdp(identifiant) }) });
  const j = await r.json();
  if (!j.access_token) throw new Error(`Connexion impossible : ${identifiant} (${j.msg || j.error_description || r.status})`);
  return j.access_token;
}
const appel = (t) => async (fn, corps) => {
  const r = await fetch(`${URL}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: CLE, Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' }, body: JSON.stringify(corps) });
  const texte = await r.text();
  let data; try { data = JSON.parse(texte); } catch { data = texte; }
  return { ok: r.ok, data, message: data?.message || '' };
};
const lire = (t) => async (collection) => {
  const r = await fetch(`${URL}/rest/v1/documents?select=id,donnees&entreprise_code=eq.DEMO&collection=eq.${collection}&id=like.tst_*`, { headers: { apikey: CLE, Authorization: `Bearer ${t}` } });
  return r.json();
};
const doc = (rpc) => (collection, id, donnees, supprime = false) => rpc('enregistrer_document', { p_collection: collection, p_id: id, p_donnees: donnees, p_supprime: supprime });
const totaux = (lignes, remise = 0, taux = 19.25) => {
  const totalHT = Math.round(lignes.reduce((t, l) => t + l.quantite * l.prixHT, 0) * (1 - remise / 100));
  const montantTVA = Math.round(totalHT * taux / 100);
  return { totalHT, montantTVA, totalTTC: totalHT + montantTVA, remise, tauxTVA: taux };
};

(async () => {
  const [tCom, tMag, tCpt, tProd, tChef] = await Promise.all(['commercial', 'magasin', 'comptable', 'production', 'chef.nkoulou'].map(jeton));
  const com = appel(tCom), mag = appel(tMag), cpt = appel(tCpt), prod = appel(tProd), chef = appel(tChef);

  /* ---------- Produits, tarifs, production ---------- */
  const P = `tst_prd_${S}`;
  verif((await doc(com)('produits', P, { nom: 'Poteau test', unite: 'unité' })).ok, 'commercial : crée un produit');
  verif(!(await doc(com)('produits', `${P}x`, { nom: 'Prix caché', unite: 'u', prixHT: 1 })).ok, 'produit : refus d\'un prix dans la fiche (le magasin la lit)');
  verif((await doc(com)('tarifs', `tst_tar_${S}`, { produitId: P, prixHT: 100000 })).ok, 'commercial : fixe le tarif');
  let r = await doc(mag)('tarifs', `tst_tar_${S}`, { produitId: P, prixHT: 1 });
  verif(!r.ok && /Tarifs réservés/.test(r.message), 'magasinier : ne peut pas modifier un tarif');
  verif((await doc(prod)('mouvementsProduits', `tst_mvp_${S}_1`, { produitId: P, type: 'production', quantite: 50 })).ok, 'production : saisit 50 unités produites');
  r = await doc(chef)('mouvementsProduits', `tst_mvp_${S}_2`, { produitId: P, type: 'production', quantite: 5 });
  verif(!r.ok, 'chef de chantier : production refusée');
  r = await doc(prod)('mouvementsProduits', `tst_mvp_${S}_3`, { produitId: P, type: 'ajustement_moins', quantite: 1 });
  verif(!r.ok && /justifié/.test(r.message), 'ajustement sans justification : refusé');
  r = await doc(prod)('mouvementsProduits', `tst_mvp_${S}_1`, { produitId: P, type: 'production', quantite: 500 });
  verif(!r.ok && /ne se modifie pas/.test(r.message), 'mouvement de produits : ne se modifie pas après coup');

  /* ---------- Lecture : prix invisibles pour le magasin, ventes invisibles pour le chantier ---------- */
  verif((await lire(tMag)('tarifs')).length === 0 && (await lire(tMag)('produits')).length >= 1, 'magasinier : lit les produits, PAS les tarifs');
  verif((await lire(tChef)('produits')).length === 0, 'chef de chantier : ne lit pas les produits des ventes');

  /* ---------- Devis : numéro du serveur, totaux vérifiés ---------- */
  const V = `tst_ven_${S}`;
  const lignes = [{ produitId: P, designation: 'Poteau test', unite: 'unité', quantite: 10, prixHT: 100000 }];
  r = await doc(com)('ventes', V, { statut: 'devis', clientNom: 'Client test', numeroDevis: 'DEV-2099-9999', lignes, ...totaux(lignes) });
  verif(!r.ok && /non attribué/.test(r.message), 'devis : numéro inventé refusé');
  const nDev = (await com('numeroter_vente', { p_type: 'devis', p_piece: V })).data;
  verif(/^DEV-\d{4}-\d{4}$/.test(nDev), `numéro de devis attribué par le serveur (${nDev})`);
  verif((await com('numeroter_vente', { p_type: 'devis', p_piece: V })).data === nDev, 'numéro redonné à l\'identique (pas de trou)');
  verif(!(await mag('numeroter_vente', { p_type: 'facture', p_piece: V })).ok, 'magasinier : ne peut pas tirer de numéro');
  r = await doc(com)('ventes', V, { statut: 'devis', clientNom: 'Client test', numeroDevis: nDev, lignes, ...totaux(lignes), totalTTC: 1 });
  verif(!r.ok && /incohérents/.test(r.message), 'devis : totaux falsifiés refusés');
  verif((await doc(com)('ventes', V, { statut: 'devis', clientNom: 'Client test', numeroDevis: nDev, lignes, ...totaux(lignes) })).ok, 'commercial : devis enregistré');
  r = await doc(cpt)('ventes', V, { statut: 'devis', clientNom: 'Client test', numeroDevis: nDev, lignes, ...totaux(lignes) });
  verif(!r.ok, 'comptable : ne modifie pas un devis');
  r = await doc(com)('ventes', V, { statut: 'facturee', clientNom: 'Client test', numeroDevis: nDev, lignes, ...totaux(lignes) });
  verif(!r.ok && /impossible/.test(r.message), 'devis → facture directement : refusé (passer par la commande)');

  /* ---------- Commande, bon de livraison sans prix ---------- */
  const nCmd = (await com('numeroter_vente', { p_type: 'commande', p_piece: V })).data;
  const vCmd = { statut: 'commande', clientNom: 'Client test', numeroDevis: nDev, numeroCommande: nCmd, lignes, ...totaux(lignes) };
  verif((await doc(com)('ventes', V, vCmd)).ok, 'devis → commande');
  const L = `tst_liv_${S}`;
  const nBl = (await com('numeroter_vente', { p_type: 'livraison', p_piece: L })).data;
  r = await doc(com)('livraisons', L, { venteId: V, numero: nBl, statut: 'a_livrer', lignes: [{ produitId: P, designation: 'Poteau test', quantite: 12 }] });
  verif(!r.ok && /supérieure/.test(r.message), 'bon de livraison : pas plus que commandé (12 > 10)');
  r = await doc(com)('livraisons', L, { venteId: V, numero: nBl, statut: 'a_livrer', lignes: [{ produitId: P, designation: 'Poteau test', quantite: 6, prixHT: 100000 }] });
  verif(!r.ok && /aucun prix/.test(r.message), 'bon de livraison : aucun prix accepté');
  const bon = { venteId: V, numero: nBl, statut: 'a_livrer', clientNom: 'Client test', lignes: [{ produitId: P, designation: 'Poteau test', unite: 'unité', quantite: 6 }] };
  verif((await doc(com)('livraisons', L, bon)).ok, 'commercial : bon de livraison de 6 poteaux');
  r = await doc(mag)('mouvementsProduits', `tst_mvp_${S}_4`, { produitId: P, type: 'sortie', quantite: 6, livraisonId: L });
  verif(!r.ok && /livré/.test(r.message), 'sortie avant confirmation de la livraison : refusée');
  r = await doc(com)('livraisons', L, { ...bon, statut: 'livree' });
  verif(!r.ok && /magasin/.test(r.message), 'commercial : ne confirme pas lui-même la livraison');
  verif((await doc(mag)('livraisons', L, { ...bon, statut: 'livree', receptionnaire: 'Test' })).ok, 'magasinier : confirme la livraison');
  r = await doc(mag)('mouvementsProduits', `tst_mvp_${S}_5`, { produitId: P, type: 'sortie', quantite: 7, livraisonId: L });
  verif(!r.ok && /différente/.test(r.message), 'sortie différente du bon (7 au lieu de 6) : refusée');
  verif((await doc(mag)('mouvementsProduits', `tst_mvp_${S}_6`, { produitId: P, type: 'sortie', quantite: 6, livraisonId: L })).ok, 'magasinier : sortie de 6 poteaux');
  r = await doc(mag)('mouvementsProduits', `tst_mvp_${S}_7`, { produitId: P, type: 'sortie', quantite: 1, livraisonId: L });
  verif(!r.ok, 'deuxième sortie sur le même bon : refusée');

  /* ---------- Facture figée, encaissements ---------- */
  r = await doc(cpt)('encaissements', `tst_enc_${S}_1`, { venteId: V, montant: 1000, mode: 'especes' });
  verif(!r.ok && /facture émise/.test(r.message), 'encaissement avant facture : refusé');
  const nFac = (await com('numeroter_vente', { p_type: 'facture', p_piece: V })).data;
  const vFac = { ...vCmd, statut: 'facturee', numeroFacture: nFac, dateFacture: '2026-12-03' };
  verif((await doc(com)('ventes', V, vFac)).ok, `facture émise (${nFac})`);
  r = await doc(com)('ventes', V, { ...vFac, lignes: [{ ...lignes[0], prixHT: 1 }], ...totaux([{ ...lignes[0], prixHT: 1 }]) });
  verif(!r.ok && /ne se modifie plus/.test(r.message), 'facture émise : montants figés');
  r = await doc(com)('ventes', V, { ...vFac, statut: 'annulee' });
  verif(!r.ok, 'facture émise : ne s\'annule pas (avoir)');
  r = await doc(com)('encaissements', `tst_enc_${S}_2`, { venteId: V, montant: 1000, mode: 'especes' });
  verif(!r.ok && /Encaissements réservés/.test(r.message), 'commercial : n\'encaisse pas');
  r = await doc(cpt)('encaissements', `tst_enc_${S}_3`, { venteId: V, montant: vFac.totalTTC + 10, mode: 'virement' });
  verif(!r.ok && /reste à payer/.test(r.message), 'encaissement supérieur au reste à payer : refusé');
  verif((await doc(cpt)('encaissements', `tst_enc_${S}_4`, { venteId: V, montant: 500000, mode: 'mobile_money', reference: 'MM-TEST' })).ok, 'comptable : encaisse 500 000 FCFA');
  r = await doc(cpt)('encaissements', `tst_enc_${S}_4`, { venteId: V, montant: 5, mode: 'mobile_money', reference: 'MM-TEST' });
  verif(!r.ok, 'encaissement : montant non modifiable');
  r = await doc(cpt)('encaissements', `tst_enc_${S}_4`, { venteId: V, montant: 500000, mode: 'mobile_money', reference: 'MM-TEST' }, true);
  verif(!r.ok, 'encaissement : ne se supprime pas');
  verif((await lire(tMag)('encaissements')).length === 0 && (await lire(tMag)('ventes')).length === 0, 'magasinier : ne lit ni les ventes ni les encaissements');
  verif((await lire(tMag)('livraisons')).length === 1, 'magasinier : lit le bon de livraison');

  console.log(`\nDocuments de test : identifiants « tst_…${S}… »`);
  console.log(`${ok} réussis, ${ko} échec(s)`);
  process.exit(ko ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
