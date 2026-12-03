// Affectation à un chantier visible en temps réel (v0.15), serveur de DÉMONSTRATION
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
  // Affectation à un chantier en temps réel (v0.15), serveur de DÉMONSTRATION :
  // le DG affecte chef.bello au chantier ch_1 ; le chantier doit apparaître sur le téléphone de chef.bello
  // (déjà ouvert, sans le recharger). Remise en état à la fin.
  const b = await chromium.launch({ proxy: { server: process.env.HTTPS_PROXY } });
  const erreurs = [];
  const telephone = async (nom) => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    await ctx.route(/challenges\.cloudflare\.com/, (r) => r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(path.join(__dirname, 'faux-turnstile.js')) }));
    await ctx.route('https://btp.test/**', (route) => {
      let p = new URL(route.request().url()).pathname; if (p === '/') p = '/index.html';
      const f = path.join(RACINE, p);
      if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: 'nf' });
      route.fulfill({ status: 200, contentType: TYPES[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
    });
    const P = await ctx.newPage();
    P.on('pageerror', (e) => erreurs.push(`${nom} ${e.message}`));
    P.on('dialog', (d) => d.accept());
    return P;
  };
  const connecter = async (P, id) => {
    await P.goto(URL0); await P.waitForSelector('#form-code');
    await P.fill('#form-code input[name=code]', 'DEMO'); await P.click('#form-code button[type=submit]');
    await P.waitForSelector('#form-connexion');
    await P.fill('input[name=identifiant]', id); await P.fill('input[name=motDePasse]', mdp(id)); await P.click('#btn-connexion');
    await P.waitForSelector('#entete:not([hidden])', { timeout: 30000 });
    for (let i = 0; i < 60 && !await P.evaluate(async () => (await import('./js/serveur.js')).estConnecte()); i++) await P.waitForTimeout(500);
    await P.waitForTimeout(4000); // première synchronisation
  };
  const chantiersVisibles = (P) => P.evaluate(async () => {
    const auth = await import('./js/auth.js'); const store = await import('./js/store.js');
    return auth.filtrerChantiersVisibles(await store.lister('chantiers')).map((c) => c.id).sort();
  });

  const chef = await telephone('chef');
  await connecter(chef, 'chef.bello');
  const avant = await chantiersVisibles(chef);
  console.log('chef.bello voit avant :', avant);
  verif(!avant.includes('ch_1'), 'avant : chef.bello ne voit pas ch_1');

  const dg = await telephone('dg');
  await connecter(dg, 'dg');
  // Affectation par l'écran du chantier (Infos et équipe → Gérer)
  await dg.goto(URL0 + '#/chantier/ch_1?onglet=infos'); await dg.waitForSelector('#btn-equipe', { timeout: 20000 });
  await dg.click('#btn-equipe');
  await dg.check('dialog[open] input[name=m_u_chf2]');
  await dg.click('dialog[open] button[type=submit]');
  await dg.waitForTimeout(3000);

  // Sur le téléphone de chef.bello (sans rechargement) : le chantier doit apparaître
  let apres = [];
  for (let i = 0; i < 40; i++) { apres = await chantiersVisibles(chef); if (apres.includes('ch_1')) break; await chef.waitForTimeout(1000); }
  console.log('chef.bello voit après :', apres);
  verif(apres.includes('ch_1'), 'après affectation : ch_1 apparaît chez chef.bello sans recharger');
  const docs = await chef.evaluate(async () => (await (await import('./js/store.js')).lister('rapports', (r) => r.chantierId === 'ch_1')).length);
  verif(docs > 0, `données du chantier reçues (rapports de ch_1 : ${docs})`);
  await chef.goto(URL0 + '#/chantiers'); await chef.waitForTimeout(1500);
  verif((await chef.locator('#app').innerText()).includes('Immeuble R+3'), 'liste des chantiers de chef.bello : Immeuble R+3 affiché');
  await chef.screenshot({ path: 'v015-affectation.png' });

  // Remise en état : retrait de ch_1
  await dg.goto(URL0 + '#/chantier/ch_1?onglet=infos'); await dg.waitForSelector('#btn-equipe');
  await dg.click('#btn-equipe'); await dg.uncheck('dialog[open] input[name=m_u_chf2]'); await dg.click('dialog[open] button[type=submit]');
  await dg.waitForTimeout(3000);
  let fin = [];
  for (let i = 0; i < 40; i++) { fin = await chantiersVisibles(chef); if (!fin.includes('ch_1')) break; await chef.waitForTimeout(1000); }
  verif(!fin.includes('ch_1'), 'retrait : ch_1 disparaît chez chef.bello');

  console.log(`\nRÉSULTAT : ${ok} réussies, ${ko} échec(s)`);
  console.log('ERREURS :', erreurs.length ? erreurs : 'aucune');
  await b.close();
  process.exit(ko ? 1 : 0);
})().catch((e) => { console.log('INTERROMPU', e.message); process.exit(1); });
