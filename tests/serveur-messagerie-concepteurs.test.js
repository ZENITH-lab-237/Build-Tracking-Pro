const { chromium } = require('playwright');
// Les captures d'écran vont dans tests/captures/ (ignoré par git)
require('fs').mkdirSync(require('path').join(__dirname, 'captures'), { recursive: true });
process.chdir(require('path').join(__dirname, 'captures'));
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const RACINE = require('path').resolve(__dirname, '..'); // racine du dépôt
const IDS = JSON.parse(fs.readFileSync(RACINE + '/prive/identifiants-demo.json', 'utf8')).comptes;
const mdp = (id) => IDS.find((c) => c.identifiant === id).motDePasse;
const CONC = JSON.parse(fs.readFileSync(RACINE + '/prive/acces-concepteurs.json', 'utf8'));
const mdpC = (id) => CONC.comptes.find((c) => c.identifiant === id).motDePasse;
const TYPES = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.webmanifest':'application/manifest+json', '.svg':'image/svg+xml', '.png':'image/png', '.woff2':'font/woff2' };
const URL0 = 'https://btp.test/';
const CODE_TEST = 'TEST-' + Date.now().toString(36).toUpperCase().slice(-6);
const CODE_MERE = 'TESTM-' + Date.now().toString(36).toUpperCase().slice(-5);
let ok = 0, ko = 0;
const verif = (c, m) => { if (c) ok++; else { ko++; console.log('ÉCHEC :', m); } };
function totp(secret) {
  const alph = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = '';
  for (const c of secret.replace(/[\s=]/g, '').toUpperCase()) bits += alph.indexOf(c).toString(2).padStart(5, '0');
  const cle = Buffer.from(bits.match(/.{8}/g).map((x) => parseInt(x, 2)));
  const ctr = Buffer.alloc(8); ctr.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const h = crypto.createHmac('sha1', cle).update(ctr).digest(); const o = h[19] & 15;
  return ((h.readUInt32BE(o) & 0x7fffffff) % 1e6).toString().padStart(6, '0');
}
(async () => {
  const b = await chromium.launch({ proxy: { server: process.env.HTTPS_PROXY }, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const erreurs = [];
  const telephone = async (nom) => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', permissions: ['microphone'] });
    await ctx.route(/challenges\.cloudflare\.com/, (r) => r.fulfill({ contentType: 'application/javascript', body: require('fs').readFileSync(require('path').join(__dirname, 'faux-turnstile.js')) })); // anti-robot factice
    await ctx.route('https://btp.test/**', (route) => {
      let p = new URL(route.request().url()).pathname; if (p === '/') p = '/index.html';
      const f = path.join(RACINE, p);
      if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: 'nf' });
      route.fulfill({ status: 200, contentType: TYPES[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
    });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => erreurs.push(`${nom} PAGEERROR ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('Service Worker')) erreurs.push(`${nom} ${m.text()}`); });
    return page;
  };
  const connecter = async (page, id, code = 'DEMO', motDePasse = mdp(id)) => {
    await page.goto(URL0); await page.waitForSelector('#form-code, #form-connexion');
    if (await page.locator('#form-code').count()) { await page.fill('#form-code input[name=code]', code); await page.click('#form-code button[type=submit]'); }
    await page.waitForSelector('#form-connexion', { timeout: 15000 });
    await page.fill('input[name=identifiant]', id); await page.fill('input[name=motDePasse]', motDePasse); await page.click('#btn-connexion');
    await page.waitForSelector('#entete:not([hidden]), #form-mdp', { timeout: 20000 });
  };
  const attendreServeur = (page) => page.waitForFunction(() => document.querySelector('.mode-messagerie.en-ligne'), null, { timeout: 20000 });

  // Téléphone A : chef de chantier ; téléphone B : conducteur
  const A = await telephone('A'), B = await telephone('B');
  await connecter(A, 'chef.nkoulou'); await connecter(B, 'conducteur.fotso');
  await A.waitForTimeout(2500); await B.waitForTimeout(2500);
  await A.goto(URL0 + '#/messagerie'); await attendreServeur(A);
  verif(true, 'A : messagerie en ligne (serveur)');
  await B.goto(URL0 + '#/messagerie'); await attendreServeur(B);
  // A écrit à B
  await A.goto(URL0 + '#/messagerie?nouveau=1'); await A.waitForSelector('dialog[open] .destinataire');
  const noms = await A.locator('dialog[open] .destinataire strong').allInnerTexts();
  verif(!noms.includes('Jean-Marc Ekotto'), 'A ne peut pas choisir le DG');
  await A.locator('dialog[open] .destinataire', { hasText: 'Arnaud Fotso' }).click();
  await A.waitForSelector('#compositeur', { timeout: 15000 });
  const texte = 'Test serveur ' + new Date().toISOString().slice(11, 19);
  await A.fill('#compositeur textarea', texte); await A.click('#btn-envoyer');
  await A.waitForSelector(`.bulle-texte:has-text("${texte}")`, { timeout: 15000 });
  await A.setInputFiles('#champ-fichiers', { name: 'Bon de commande.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') });
  await A.waitForSelector('#fil-pieces:not([hidden])'); await A.click('#btn-envoyer');
  await A.waitForSelector('.piece-doc', { timeout: 20000 });
  await A.click('#btn-micro'); await A.waitForSelector('#enregistrement:not([hidden])'); await A.waitForTimeout(2000); await A.click('#vocal-envoyer');
  await A.waitForSelector('.piece-audio audio', { timeout: 20000 });
  verif(true, 'A : texte, PDF et vocal envoyés au serveur');
  // B reçoit en temps réel (sans recharger)
  // Le dernier envoi de A est le vocal : l'aperçu de B doit passer à « Message vocal » sans recharger
  await B.waitForFunction(() => [...document.querySelectorAll('.conv')].some((c) => c.innerText.includes('Paul Nkoulou') && c.innerText.includes('Message vocal')), null, { timeout: 20000 })
    .then(() => verif(true, 'B : message reçu en temps réel')).catch(() => verif(false, 'B : temps réel'));
  await B.locator('.conv', { hasText: 'Paul Nkoulou' }).click();
  await B.waitForSelector('.piece-doc', { timeout: 20000 });
  // Présence et « en train d'écrire » : A tape sans envoyer, B voit l'indicateur animé
  await A.waitForFunction(() => document.querySelector('#fil-sous-titre')?.innerText.includes('En ligne'), null, { timeout: 15000 })
    .then(() => verif(true, 'A voit B « En ligne »')).catch(() => verif(false, 'présence'));
  await A.type('#compositeur textarea', 'Je tape', { delay: 60 });
  await B.waitForSelector('#saisie:not([hidden])', { timeout: 10000 }).then(() => verif(true, 'B voit « écrit… »')).catch(() => verif(false, 'indicateur de saisie'));
  await B.screenshot({ path: 'srv-saisie.png' });
  await A.fill('#compositeur textarea', '');
  verif(await B.locator('.piece-audio audio').count() >= 1, 'B : vocal reçu');
  const [dl] = await Promise.all([B.waitForEvent('download'), B.locator('.piece-doc', { hasText: 'Bon de commande.pdf' }).last().click()]);
  verif((await fs.promises.readFile(await dl.path(), 'utf8')).startsWith('%PDF'), 'B : PDF téléchargé depuis le serveur');
  await B.fill('#compositeur textarea', 'Reçu ' + texte); await B.click('#btn-envoyer');
  await A.waitForFunction((t) => document.body.innerText.includes('Reçu ' + t), texte, { timeout: 20000 }).then(() => verif(true, 'A : réponse reçue en temps réel')).catch(() => verif(false, 'A : réponse temps réel'));
  await A.reload(); await A.waitForSelector('.bulle'); await A.waitForTimeout(1500);
  verif((await A.locator('#app').innerText()).includes('Lu'), 'A : accusé de lecture');
  await A.screenshot({ path: 'srv-A.png' }); await B.screenshot({ path: 'srv-B.png' });

  // Hors ligne : A écrit sans réseau, le message part au retour du réseau
  await A.context().setOffline(true);
  await A.evaluate(() => window.dispatchEvent(new Event('offline')));
  const texteHL = 'Hors ligne ' + Date.now();
  await A.fill('#compositeur textarea', texteHL); await A.click('#btn-envoyer'); await A.waitForTimeout(800);
  verif((await A.locator('#app').innerText()).includes('En attente'), 'A : message hors ligne en attente');
  await A.context().setOffline(false); await A.evaluate(() => window.dispatchEvent(new Event('online')));
  await B.waitForFunction((t) => document.body.innerText.includes(t), texteHL, { timeout: 25000 }).then(() => verif(true, 'B : message hors ligne reçu après retour du réseau')).catch(() => verif(false, 'B : file hors ligne'));

  // Espace concepteurs : code spécial + compte concepteur
  const D = await telephone('D');
  await D.goto(URL0); await D.waitForSelector('#form-code');
  await D.fill('#form-code input[name=code]', CONC.code); await D.click('#form-code button[type=submit]');
  await D.waitForSelector('#form-connexion'); await D.fill('input[name=identifiant]', 'knh'); await D.fill('input[name=motDePasse]', mdpC('knh'));
  await D.click('#btn-connexion'); await D.waitForSelector('.double-auth', { timeout: 20000 });
  const secret = (await D.locator('#secret-mfa').textContent()).replace(/\s/g, '');
  for (let i = 0; i < 8; i++) {
    await D.fill('input[name=code]', totp(secret));
    const r = await Promise.race([D.waitForSelector('.liste-groupes', { timeout: 25000 }).then(() => 'ok'),
      D.waitForFunction(() => document.querySelector('#erreur-code:not([hidden])'), null, { timeout: 25000 }).then(() => 'err')]).catch(() => 'ko');
    if (r !== 'err') break;
    await D.evaluate(() => { document.querySelector('#erreur-code').hidden = true; });
  }
  await D.waitForSelector('.liste-groupes', { timeout: 20000 });
  verif((await D.locator('#entete-titre').innerText()).includes('concepteurs'), 'concepteur : arrive sur l\'espace concepteurs');
  await D.screenshot({ path: 'srv-concepteurs.png', fullPage: true });
  await D.click('#btn-nouvelle');
  await D.fill('dialog[open] input[name=code]', CODE_MERE); await D.fill('dialog[open] input[name=raisonSociale]', 'Maison Mère Test');
  await D.fill('dialog[open] input[name=sigle]', 'MMT');
  await D.click('dialog[open] button[type=submit]'); await D.waitForSelector('dialog[open] code.mdp', { timeout: 30000 });
  const mdpDgMere = await D.locator('dialog[open] code.mdp').innerText();
  await D.click('dialog[open] button[type=submit]'); await D.waitForTimeout(1500);
  await D.click('#btn-nouvelle');
  await D.fill('dialog[open] input[name=code]', CODE_TEST); await D.fill('dialog[open] input[name=raisonSociale]', 'Filiale Test Serveur');
  await D.fill('dialog[open] input[name=sigle]', 'FTS'); await D.selectOption('dialog[open] select[name=parentCode]', CODE_MERE);
  await D.click('dialog[open] button[type=submit]'); await D.waitForSelector('dialog[open] code.mdp', { timeout: 30000 });
  const mdpDg = await D.locator('dialog[open] code.mdp').innerText();
  verif((await D.locator('dialog[open]').innerText()).includes('Direction du groupe'), 'filiale créée et reliée à sa maison mère');
  await D.click('dialog[open] button[type=submit]'); await D.waitForSelector('.ent-filiale');
  verif(await D.locator('.ent-filiale').count() >= 1, 'filiale affichée sous sa maison mère');
  await D.screenshot({ path: 'srv-groupes.png', fullPage: true });

  // Téléphone vierge : DG de la filiale
  const E = await telephone('E');
  await connecter(E, 'dg', CODE_TEST, mdpDg);
  await E.waitForSelector('#form-mdp', { timeout: 15000 });
  await E.fill('input[name=nouveau]', 'Filiale#Test2026'); await E.fill('input[name=confirmation]', 'Filiale#Test2026');
  await E.click('#form-mdp button[type=submit]'); await E.waitForSelector('#entete:not([hidden])');
  verif(true, 'DG de la filiale connecté depuis un téléphone vierge');
  await E.waitForTimeout(2500);
  await E.goto(URL0 + '#/messagerie'); await attendreServeur(E);
  await E.locator('.conv', { hasText: 'Direction du groupe' }).click({ timeout: 15000 });
  await E.waitForSelector('#compositeur');
  const texteGroupe = 'Bonjour à la maison mère ' + Date.now();
  await E.fill('#compositeur textarea', texteGroupe); await E.click('#btn-envoyer');
  await E.waitForSelector(`.bulle-texte:has-text("${texteGroupe}")`, { timeout: 15000 });
  // DG de DEMO (maison mère) reçoit dans « Direction du groupe »
  const F = await telephone('F');
  await connecter(F, 'dg', CODE_MERE, mdpDgMere); await F.waitForSelector('#form-mdp', { timeout: 15000 });
  await F.fill('input[name=nouveau]', 'Mere#Test2026x'); await F.fill('input[name=confirmation]', 'Mere#Test2026x');
  await F.click('#form-mdp button[type=submit]'); await F.waitForSelector('#entete:not([hidden])'); await F.waitForTimeout(2500);
  await F.goto(URL0 + '#/messagerie'); await attendreServeur(F);
  await F.locator('.conv', { hasText: 'Direction du groupe' }).click({ timeout: 15000 });
  await F.waitForSelector(`.bulle-texte:has-text("${texteGroupe}")`, { timeout: 20000 })
    .then(() => verif(true, 'DG maison mère reçoit le message de la filiale')).catch(() => verif(false, 'direction du groupe'));
  verif((await F.locator('.bulle-auteur').last().innerText()).includes(CODE_TEST), 'auteur affiché avec le code de sa filiale');
  await F.screenshot({ path: 'srv-groupe-discussion.png' });

  console.log(`\nRÉSULTAT : ${ok} réussies, ${ko} échec(s)`);
  console.log('ERREURS :', erreurs.length ? erreurs.slice(0, 10) : 'aucune');
  console.log('CODE_TEST', CODE_TEST, CODE_MERE);
  await b.close();
})().catch(async (e) => { console.error('INTERROMPU', e.message.slice(0,200)); process.exit(1); });
