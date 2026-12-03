// Version 0.18 : module Ventes intégré (mode LOCAL DEMO, aucun serveur).
//  - mêmes identifiants, accès réservé : commercial, DG, DAF, comptable ; magasin et production sans prix ;
//  - circuit devis → commande → bon de livraison → facture → encaissement ; stock calculé ;
//  - pièce imprimable (montant en lettres), personnes hors ventes refusées.
const { chromium } = require('playwright');
require('fs').mkdirSync(require('path').join(__dirname, 'captures'), { recursive: true });
process.chdir(require('path').join(__dirname, 'captures'));
const fs = require('fs'), path = require('path');
const RACINE = path.resolve(__dirname, '..');
const IDS = JSON.parse(fs.readFileSync(RACINE + '/prive/identifiants-demo.json', 'utf8')).comptes;
const mdp = (id) => IDS.find((c) => c.identifiant === id).motDePasse;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const URL0 = 'https://btp.test/';
let ok = 0, ko = 0;
const verif = (cond, msg) => { if (cond) { ok++; console.log('ok   ', msg); } else { ko++; console.log('ÉCHEC :', msg); } };
// Petite image PNG valide (1 pixel), comme une photo prise sur le chantier
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await ctx.route(/challenges\.cloudflare\.com/, (r) => r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(path.join(__dirname, 'faux-turnstile.js')) }));
  await ctx.route(/supabase\.co/, (route) => route.abort());
  await ctx.route('https://btp.test/**', (route) => {
    let p = new URL(route.request().url()).pathname; if (p === '/') p = '/index.html';
    const f = path.join(RACINE, p);
    if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: 'nf' });
    route.fulfill({ status: 200, contentType: TYPES[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
  });
  const page = await ctx.newPage();
  const erreurs = [];
  page.on('pageerror', (e) => erreurs.push(e.message));
  const txt = () => page.locator('#app').innerText();
  const aller = async (hash) => { await page.waitForTimeout(700); await page.goto(URL0 + hash); await page.waitForTimeout(500); };
  const connecter = async (id) => {
    if (await page.locator('#entete:not([hidden])').count()) {
      await aller('#/parametres');
      if (await page.locator('#btn-deconnexion-complete').count()) await page.click('#btn-deconnexion-complete'); else await page.click('#btn-deconnexion');
    } else await page.goto(URL0);
    await page.waitForSelector('#form-code, #form-connexion');
    if (await page.locator('#form-code').count()) { await page.fill('#form-code input[name=code]', 'DEMO'); await page.click('#form-code button[type=submit]'); }
    await page.waitForSelector('#form-connexion');
    await page.fill('input[name=identifiant]', id); await page.fill('input[name=motDePasse]', mdp(id));
    await page.click('#btn-connexion'); await page.waitForSelector('#entete:not([hidden])');
  };
  const dlg = 'dialog[open]';
  const valider = async () => { await page.click(`${dlg} button[type=submit]`); await page.waitForTimeout(600); };

  /* ---------- 1. Commercial : arrivée sur les ventes, onglets de son métier, pas de chantiers ---------- */
  await connecter('commercial');
  await page.waitForTimeout(900);
  verif(page.url().includes('#/ventes'), 'commercial : arrive directement sur les ventes');
  let t = await txt();
  verif(/Ventes/.test(t) && /Livraisons/.test(t) && /Clients/.test(t) && /Encaissements/.test(t), 'commercial : onglets Ventes, Livraisons, Clients, Encaissements');
  verif(!/Réglages/.test(t), 'commercial : pas d\'onglet Réglages (DG)');
  const menu = await page.locator('nav').allInnerTexts();
  verif(!menu.join(' ').includes('Chantiers'), 'commercial : pas de chantiers dans le menu');
  verif(/FAC-\d{4}-0001/.test(t) && /Reste à encaisser/.test(t), 'commercial : liste des ventes et chiffres clés');

  // Nouveau client puis nouveau devis
  await aller('#/ventes?onglet=clients');
  await page.click('#btn-client');
  await page.fill(`${dlg} input[name=nom]`, 'Entreprise Test Delta (fictive)');
  await page.fill(`${dlg} input[name=niu]`, 'M1111111111D');
  await valider();
  verif((await txt()).includes('Entreprise Test Delta'), 'commercial : client ajouté');

  await aller('#/ventes?onglet=ventes');
  await page.click('#btn-devis');
  await page.selectOption(`${dlg} select[name=clientId]`, { label: 'Entreprise Test Delta (fictive)' });
  await page.selectOption(`${dlg} select[name=produit_0]`, 'prd_pot9');
  verif(await page.inputValue(`${dlg} input[name=prix_0]`) === '145000', 'devis : prix du tarif proposé');
  await page.fill(`${dlg} input[name=quantite_0]`, '10');
  await page.click('#ajout-ligne');
  await page.selectOption(`${dlg} select[name=produit_1]`, 'prd_buse');
  await page.fill(`${dlg} input[name=quantite_1]`, '4');
  await page.fill(`${dlg} input[name=remise]`, '10');
  await page.dispatchEvent(`${dlg} input[name=remise]`, 'input');
  // (10×145 000 + 4×48 000) × 0,9 = 1 477 800 HT ; TVA 19,25 % = 284 477 ; TTC 1 762 277
  const totaux = await page.locator('#totaux-vente').innerText();
  verif(/1\s477\s800/.test(totaux) && /1\s762\s277/.test(totaux), `devis : totaux calculés pendant la saisie (${totaux.replace(/\s+/g, ' ')})`);
  await valider();
  await page.waitForTimeout(600);
  t = await txt();
  verif(page.url().includes('#/vente/') && /DEV-\d{4}-0005/.test(t), 'devis : numéro suivant DEV-…-0005');
  verif(/un million sept cent soixante-deux mille deux cent soixante-dix-sept francs CFA/.test(t), 'devis : montant en toutes lettres');
  verif(/M1111111111D/.test(t), 'devis : NIU du client sur la pièce');

  // Devis → commande → bon de livraison partiel → facture
  await page.click('[data-action=commande]'); await valider();
  t = await txt();
  verif(/Bon de commande/i.test(t) && /CMD-\d{4}-0004/.test(t), 'commande : confirmée avec son numéro');
  await page.click('[data-action=livraison]');
  await page.fill(`${dlg} input[name=q_0]`, '6'); // 6 poteaux sur 10
  await page.fill(`${dlg} input[name=q_1]`, '4');
  await valider();
  t = await txt();
  verif(/BL-\d{4}-0004/.test(t) && /Reste à livrer : 4/.test(t), 'livraison partielle : bon créé, reste 4 poteaux à livrer');
  await page.click('[data-action=facturer]'); await valider();
  t = await txt();
  verif(/Facture/i.test(t) && /FAC-\d{4}-0003/.test(t), 'facture émise : FAC-…-0003');
  verif(!(await page.locator('[data-action=modifier]').count()) && !(await page.locator('[data-action=annuler]').count()), 'facture : plus de modification ni d\'annulation');
  verif(!(await page.locator('[data-action=encaisser]').count()), 'commercial : n\'encaisse pas');
  const idVente = page.url().split('#/vente/')[1];

  /* ---------- 2. Magasinier : livraisons et stock SANS aucun prix ---------- */
  await connecter('magasin');
  await aller('#/ventes');
  t = await txt();
  verif(/Livraisons/.test(t) && /Stock produits/.test(t) && !/Encaissements|Clients/.test(t), 'magasinier : seulement Livraisons et Stock produits');
  verif(!/FCFA/.test(t), 'magasinier : aucun montant affiché (livraisons)');
  verif(/BL-\d{4}-0004/.test(t) && /BL-\d{4}-0002/.test(t), 'magasinier : bons à livrer visibles');
  await aller('#/ventes?onglet=stock');
  t = await txt();
  verif(!/FCFA|Prix/.test(t), 'magasinier : aucun prix dans le stock des produits');
  verif(/Buse béton Ø 800/.test(t), 'magasinier : stock des produits finis');
  const stockBuse = async () => Number((await page.locator('tr', { hasText: 'Buse béton' }).first().locator('td').nth(3).innerText()).replace(/\D/g, ''));
  verif(await stockBuse() === 25, 'stock buses : 25 au départ');
  await aller('#/ventes?onglet=livraisons');
  await page.locator('[data-livraison]', { hasText: /BL-\d{4}-0004/ }).locator('[data-action=livrer]').click();
  await page.fill(`${dlg} input[name=receptionnaire]`, 'M. Test');
  await valider();
  await aller('#/ventes?onglet=stock');
  verif(await stockBuse() === 21, 'livraison confirmée : 4 buses sorties du stock (25 → 21)');
  verif(!(await page.locator('#btn-ajustement').count()) && await page.locator('#btn-production').count() === 1, 'magasinier : production oui, ajustement d\'inventaire non');
  await aller(`#/vente/${idVente}`);
  verif(/Accès réservé/.test(await txt()), 'magasinier : fiche de vente (prix) refusée');

  /* ---------- 3. Comptable : encaisse, ne crée pas de devis ---------- */
  await connecter('comptable');
  await aller('#/ventes');
  verif(!(await page.locator('#btn-devis').count()), 'comptable : pas de « Nouveau devis »');
  await aller(`#/vente/${idVente}`);
  await page.click('[data-action=encaisser]');
  await page.fill(`${dlg} input[name=montant]`, '999999999');
  await page.click(`${dlg} button[type=submit]`); await page.waitForTimeout(400);
  verif(await page.locator(dlg).count() === 1 && !(await page.locator(`${dlg} input[name=montant]`).evaluate((i) => i.checkValidity())), 'encaissement : refusé au-delà du reste à payer');
  await page.fill(`${dlg} input[name=montant]`, '762277');
  await page.selectOption(`${dlg} select[name=mode]`, 'mobile_money');
  await page.fill(`${dlg} input[name=reference]`, 'MM-TEST');
  await valider();
  t = await txt();
  verif(/Reste à payer 1\s000\s000/.test(t), 'encaissement : reste à payer 1 000 000 FCFA');

  /* ---------- 4. Responsable de production : production et ajustement, pas de prix ---------- */
  await connecter('production');
  await page.waitForTimeout(900);
  t = await txt();
  verif(page.url().includes('#/ventes') && !/Encaissements/.test(t) && !/FCFA/.test(t), 'production : stock et livraisons sans prix');
  await aller('#/ventes?onglet=stock');
  await page.click('#btn-production');
  await page.selectOption(`${dlg} select[name=produitId]`, 'prd_buse');
  await page.fill(`${dlg} input[name=quantite]`, '9');
  await valider();
  verif(await stockBuse() === 30, 'production : +9 buses (21 → 30)');
  await page.click('#btn-ajustement');
  await page.selectOption(`${dlg} select[name=produitId]`, 'prd_buse');
  await page.fill(`${dlg} input[name=quantite]`, '1');
  await page.fill(`${dlg} input[name=commentaire]`, 'Buse cassée au déchargement');
  await valider();
  verif(await stockBuse() === 29, 'ajustement justifié : −1 buse (30 → 29)');

  /* ---------- 5. Personnes hors ventes : refusées ---------- */
  await connecter('chef.nkoulou');
  await aller('#/ventes');
  verif(/Accès réservé/.test(await txt()), 'chef de chantier : ventes refusées');
  verif(!(await page.locator('nav').allInnerTexts()).join(' ').includes('Ventes'), 'chef de chantier : pas de « Ventes » dans le menu');

  /* ---------- 6. DG : réglages (TVA) ---------- */
  await connecter('dg');
  await aller('#/ventes?onglet=reglages');
  verif(await page.inputValue('input[name=tauxTVA]') === '19.25', 'DG : taux de TVA 19,25 % par défaut');
  await aller(`#/vente/${idVente}`);
  await page.screenshot({ path: 'ventes-facture.png', fullPage: true });

  verif(!erreurs.length, `aucune erreur JavaScript (${erreurs.join(' | ')})`);
  console.log(`\n${ok} réussis, ${ko} échec(s)`);
  await b.close();
  process.exit(ko ? 1 : 0);
})();
