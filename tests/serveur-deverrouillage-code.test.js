// Connexion rapide par code de l'application d'authentification (v0.12), serveur de DÉMONSTRATION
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
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const URL0 = 'https://btp.test/';
const CODE_TEST = 'TEST-' + Date.now().toString(36).toUpperCase().slice(-6);
let ok = 0, ko = 0;
const verif = (c, m) => { if (c) { ok++; console.log('ok   ', m); } else { ko++; console.log('ÉCHEC', m); } };

function totp(secret) {
  const alph = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = '';
  for (const c of secret.replace(/[\s=]/g, '').toUpperCase()) bits += alph.indexOf(c).toString(2).padStart(5, '0');
  const cle = Buffer.from(bits.match(/.{8}/g).map((x) => parseInt(x, 2)));
  const ctr = Buffer.alloc(8); ctr.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const h = crypto.createHmac('sha1', cle).update(ctr).digest(); const o = h[19] & 15;
  return ((h.readUInt32BE(o) & 0x7fffffff) % 1e6).toString().padStart(6, '0');
}

(async () => {
  // Connexion rapide « code de l'application d'authentification » (v0.12), sur le serveur de DÉMONSTRATION.
  // Le compte DEMO « comptable » active la double authentification, choisit cette méthode, verrouille,
  // déverrouille avec le code, puis tout est remis comme avant (facteur supprimé).
  const b = await chromium.launch({ proxy: { server: process.env.HTTPS_PROXY } });
  const erreurs = [];
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await ctx.route(/challenges\.cloudflare\.com/, (r) => r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(path.join(__dirname, 'faux-turnstile.js')) }));
  await ctx.route('https://btp.test/**', (route) => {
    let p = new URL(route.request().url()).pathname; if (p === '/') p = '/index.html';
    const f = path.join(RACINE, p);
    if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: 'nf' });
    route.fulfill({ status: 200, contentType: TYPES[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
  });
  const P = await ctx.newPage();
  P.on('pageerror', (e) => erreurs.push(e.message));
  P.on('dialog', (d) => d.accept());
  const saisir = async (selecteur, secret, attente, erreurSel) => {
    for (let i = 0; i < 8; i++) {
      await P.fill(selecteur, totp(secret)); await P.press(selecteur, 'Enter');
      const r = await Promise.race([P.waitForSelector(attente, { timeout: 25000 }).then(() => 'ok'),
        P.waitForFunction((s) => document.querySelector(s + ':not([hidden])'), erreurSel, { timeout: 25000 }).then(() => 'err')]).catch(() => 'ko');
      if (r !== 'err') return;
      await P.evaluate((s) => { document.querySelector(s).hidden = true; }, erreurSel);
      await P.waitForTimeout(1500);
    }
  };
  await P.goto(URL0); await P.waitForSelector('#form-code');
  await P.fill('#form-code input[name=code]', 'DEMO'); await P.click('#form-code button[type=submit]');
  await P.waitForSelector('#form-connexion');
  await P.fill('input[name=identifiant]', 'comptable'); await P.fill('input[name=motDePasse]', mdp('comptable')); await P.click('#btn-connexion');
  await P.waitForSelector('#entete:not([hidden])', { timeout: 30000 });
  // Session serveur ouverte (en arrière-plan après la connexion locale)
  for (let i = 0; i < 60 && !await P.evaluate(async () => (await import('./js/serveur.js')).estConnecte()); i++) await P.waitForTimeout(500);
  await P.waitForTimeout(800);
  await P.goto(URL0 + '#/parametres'); await P.waitForSelector('#btn-mfa-on', { timeout: 20000 }).catch(async (e) => { console.log('DEBUG', (await P.locator('#app').innerText()).slice(0, 900), erreurs); throw e; });
  verif(await P.locator('input[name=methode-rapide][value=code]').isDisabled(), 'méthode « code » indisponible sans double authentification');
  await P.click('#btn-mfa-on'); await P.waitForSelector('.double-auth');
  const secret = (await P.locator('#secret-mfa').textContent()).replace(/\s/g, '');
  await saisir('input[name=code]', secret, '#btn-mfa-off', '#erreur-code');
  verif(true, 'double authentification activée');
  await P.check('input[name=methode-rapide][value=code]'); await P.click('#btn-methode-rapide');
  await P.fill('dialog[open] input[name=mdp]', mdp('comptable')); await P.click('dialog[open] button[type=submit]');
  await P.waitForSelector('#btn-verrouiller', { timeout: 20000 });
  verif(true, 'méthode « code de l\'application » choisie');
  await P.click('#btn-verrouiller'); await P.waitForSelector('#form-deverrouillage');
  verif((await P.locator('#app').innerText()).includes('application d\'authentification'), 'écran verrouillé : code demandé');
  await P.fill('#form-deverrouillage input[name=valeur]', '000000'); await P.click('#btn-deverrouiller');
  await P.waitForSelector('#erreur-deverrouillage:not([hidden])', { timeout: 25000 });
  verif((await P.locator('#erreur-deverrouillage').innerText()).length > 0, 'code faux refusé par le serveur');
  await saisir('#form-deverrouillage input[name=valeur]', secret, '#entete:not([hidden])', '#erreur-deverrouillage');
  verif(await P.locator('#entete:not([hidden])').count() === 1, 'code correct (vérifié par le serveur) : application rouverte');
  const niveau = await P.evaluate(async () => (await import('./js/serveur.js')).doubleAuthFaite());
  verif(niveau, 'session serveur au niveau « double authentification » après le code');
  // Remise en état : méthode mot de passe, double authentification désactivée
  await P.waitForTimeout(800); await P.goto(URL0 + '#/parametres'); await P.waitForSelector('#btn-mfa-off');
  await P.check('input[name=methode-rapide][value=mdp]'); await P.click('#btn-methode-rapide'); await P.waitForTimeout(500);
  await P.click('#btn-mfa-off'); await P.waitForSelector('dialog[open] button[type=submit]'); await P.click('dialog[open] button[type=submit]');
  await P.waitForSelector('#btn-mfa-on', { timeout: 20000 });
  verif(true, 'remise en état (double authentification désactivée)');
  console.log(`\nRÉSULTAT : ${ok} réussies, ${ko} échec(s)`);
  console.log('ERREURS :', erreurs.length ? erreurs : 'aucune');
  await b.close();
  process.exit(ko ? 1 : 0);
})().catch((e) => { console.log('INTERROMPU', e.message); process.exit(1); });
