// Version 0.15 : corrections demandées après essai sur le terrain (mode LOCAL DEMO, aucun serveur).
//  - photos des rapports ouvertes en grand (visionneuse) ;
//  - poste de l'auteur affiché (rapports, signalements) ;
//  - magasinier : plus de budget, de dépenses ni de montants (gestion du stock seulement) ;
//  - étapes de construction : avancement calculé, création d'un chantier avec étapes types ;
//  - « Se déconnecter » avec une connexion rapide : l'application se VERROUILLE (PIN à la reconnexion).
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

  /* ---------- 1. Chef de chantier : rapport avec photo, visionneuse, poste de l'auteur ---------- */
  await connecter('chef.nkoulou');
  await aller('#/rapport/nouveau');
  await page.waitForSelector('#form-rapport');
  const il12j = new Date(Date.now() - 12 * 86400000).toISOString().slice(0, 10);
  await page.fill('#form-rapport input[name=date]', il12j);
  await page.fill('#form-rapport input[name=effectif]', '9');
  await page.fill('#form-rapport textarea[name=travaux]', 'Coffrage des poteaux (test v0.15).');
  await page.setInputFiles('#champ-photos', { name: 'chantier.png', mimeType: 'image/png', buffer: PNG });
  await page.waitForSelector('#apercu-photos img');
  await page.click('#form-rapport button[type=submit]');
  await page.waitForTimeout(1200);
  const idRapport = await page.evaluate(async () => (await (await import('./js/store.js')).lister('rapports', (r) => (r.photos || []).length && r.travaux.includes('v0.15')))[0]?.id);
  verif(Boolean(idRapport), 'rapport avec photo enregistré');
  await aller(`#/rapport/${idRapport}`);
  await page.waitForSelector('.vignette-btn');
  verif((await txt()).includes('Chef de chantier'), 'rapport : poste de l\'auteur affiché');
  await page.click('.vignette-btn');
  await page.waitForSelector('.visionneuse img');
  verif(await page.locator('.visionneuse img').evaluate((i) => i.naturalWidth > 0), 'photo du rapport ouverte en grand');
  await page.screenshot({ path: 'v015-visionneuse.png' });
  await page.keyboard.press('Escape');
  verif(await page.locator('.visionneuse').count() === 0, 'visionneuse fermée avec Échap');

  /* ---------- 2. Étapes : le chef de chantier fait avancer une étape, l'avancement est recalculé ---------- */
  await aller('#/chantier/ch_1?onglet=etapes');
  await page.waitForSelector('.liste-etapes');
  verif(await page.locator('.etape').count() === 7, 'chantier : 7 étapes de construction');
  verif(await page.locator('#btn-etape').count() === 0, 'chef de chantier : pas de planification (ajout d\'étape)');
  const avant = await page.evaluate(async () => (await (await import('./js/store.js')).obtenir('chantiers', 'ch_1')).avancement);
  await page.locator('.etape').nth(3).locator('[data-action=avancer]').click();
  await page.locator('dialog[open] input[name=avancement]').evaluate((r) => { r.value = '60'; r.dispatchEvent(new Event('input')); });
  await page.click('dialog[open] button[type=submit]');
  await page.waitForTimeout(1200);
  const apres = await page.evaluate(async () => (await (await import('./js/store.js')).obtenir('chantiers', 'ch_1')).avancement);
  verif(apres !== avant && apres === 48, `avancement du chantier recalculé à partir des étapes (${avant} % → ${apres} %)`);
  await page.screenshot({ path: 'v015-etapes.png', fullPage: true });

  /* ---------- 3. Signalement : poste de l'auteur ---------- */
  await aller('#/signalements');
  await page.waitForSelector('#app');
  const btnSig = page.locator('#btn-signaler, #btn-nouveau').first();
  if (await btnSig.count()) {
    await btnSig.click();
    await page.fill('dialog[open] input[name=titre]', 'Fuite d\'eau au R+1 (test)');
    await page.click('dialog[open] button[type=submit]');
    await page.waitForTimeout(800);
    verif((await txt()).includes('Fuite d\'eau au R+1') && (await txt()).includes('Chef de chantier'), 'signalement : poste de l\'auteur affiché');
  } else verif(false, 'bouton de signalement introuvable');

  /* ---------- 4. Magasinier : gestion du stock, sans montants ---------- */
  await connecter('magasin');
  await aller('#/achats');
  await page.waitForSelector('.demande, .etat-vide');
  verif(!(await txt()).includes('Montant estimé'), 'magasinier : pas de montant dans les achats');
  // (les commentaires écrits par les personnes peuvent citer des montants : on vérifie les chiffres de l'application)
  { const t = (await page.locator('.mini-chiffres').allInnerTexts()).join(' '); verif(!/FCFA/.test(t), 'magasinier : aucun montant calculé (FCFA) dans les achats'); }
  await aller('#/chantier/ch_1');
  await page.waitForSelector('.onglets');
  const onglets = await page.locator('.onglets a').allInnerTexts();
  verif(!onglets.some((o) => /Budget|Dépenses/.test(o)), `magasinier : pas d'onglet budget ni dépenses (${onglets.join(', ')})`);
  await aller('#/stocks?onglet=articles');
  await page.waitForTimeout(500);
  verif(!(await txt()).includes('Prix de référence'), 'magasinier : pas de prix dans le catalogue des articles');

  /* ---------- 5. DG : nouveau chantier avec étapes types ---------- */
  await connecter('dg');
  await aller('#/chantiers');
  await page.click('#btn-nouveau');
  await page.fill('dialog[open] input[name=nom]', 'Villa R+1 — Kribi (test)');
  await page.fill('dialog[open] input[name=client]', 'Client test');
  await page.fill('dialog[open] input[name=ville]', 'Kribi');
  await page.fill('dialog[open] input[name=dateFinPrevue]', new Date(Date.now() + 200 * 86400000).toISOString().slice(0, 10));
  await page.click('dialog[open] button[type=submit]');
  await page.waitForSelector('.liste-etapes', { timeout: 15000 });
  verif(await page.locator('.etape').count() === 7, 'nouveau chantier : 7 étapes types créées');
  verif(await page.locator('#btn-etape').count() === 1, 'DG : peut ajouter une étape');

  /* ---------- 6. « Se déconnecter » avec PIN : verrouillage, PIN à la reconnexion ---------- */
  await aller('#/parametres'); await page.waitForSelector('#carte-rapide');
  await page.check('input[name=methode-rapide][value=pin]'); await page.click('#btn-methode-rapide');
  await page.fill('dialog[open] input[name=mdp]', mdp('dg')); await page.fill('dialog[open] input[name=pin]', '2580'); await page.fill('dialog[open] input[name=pin2]', '2580');
  await page.click('dialog[open] button[type=submit]');
  await page.waitForSelector('#btn-deconnexion-complete', { timeout: 20000 });
  await page.click('#btn-deconnexion');
  await page.waitForSelector('#form-deverrouillage');
  verif(true, 'Se déconnecter (PIN choisi) : écran « Application verrouillée »');
  await page.fill('#form-deverrouillage input[name=valeur]', '2580'); await page.click('#btn-deverrouiller');
  await page.waitForSelector('#entete:not([hidden])', { timeout: 20000 });
  verif(true, 'reconnexion avec le PIN (sans mot de passe)');

  console.log(`\nRÉSULTAT : ${ok} réussies, ${ko} échec(s)`);
  console.log('ERREURS NAVIGATEUR :', erreurs.length ? erreurs : 'aucune');
  await b.close();
  process.exit(ko ? 1 : 0);
})().catch((e) => { console.log('INTERROMPU', e.message); process.exit(1); });
