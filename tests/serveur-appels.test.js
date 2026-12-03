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
let ok = 0, ko = 0, nbReseau = 0;
const verif = (c, m) => { if (c) { ok++; console.log('ok   ', m); } else { ko++; console.log('ÉCHEC', m); } };

/** Code TOTP (RFC 6238) calculé comme le ferait Google Authenticator */
function totp(secret, decalage = 0) {
  const alph = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const c of secret.replace(/[\s=]/g, '').toUpperCase()) bits += alph.indexOf(c).toString(2).padStart(5, '0');
  const cle = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const ctr = Buffer.alloc(8); ctr.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000) + decalage));
  const h = crypto.createHmac('sha1', cle).update(ctr).digest();
  const o = h[19] & 15;
  return ((h.readUInt32BE(o) & 0x7fffffff) % 1e6).toString().padStart(6, '0');
}

(async () => {
  const b = await chromium.launch({ proxy: { server: process.env.HTTPS_PROXY },
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--disable-features=WebRtcHideLocalIpsWithMdns', '--autoplay-policy=no-user-gesture-required'] });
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
    page.on('response', async (r) => { if (r.status() >= 400 && r.url().includes('/auth/v1/')) erreurs.push(`${nom} ${r.status()} ${r.url().split('/auth/v1/')[1]} ${(await r.text().catch(() => '')).slice(0, 200)}`); });
    page.on('pageerror', (e) => erreurs.push(`${nom} PAGEERROR ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('Service Worker')) erreurs.push(`${nom} ${m.text()}`); });
    return page;
  };
  const connecter = async (page, id, code = 'DEMO', motDePasse = mdp(id), attente = '#entete:not([hidden]), #form-mdp, #form-code') => {
    await page.goto(URL0); await page.waitForSelector('#form-code, #form-connexion');
    if (await page.locator('#form-code input[name=code]').count()) { await page.fill('#form-code input[name=code]', code); await page.click('#form-code button[type=submit]'); }
    await page.waitForSelector('#form-connexion', { timeout: 15000 });
    await page.fill('input[name=identifiant]', id); await page.fill('input[name=motDePasse]', motDePasse); await page.click('#btn-connexion');
    await page.waitForSelector(attente, { timeout: 25000 });
  };

  /** Saisit le code TOTP et attend l'espace concepteurs (affiche l'écran en cas d'échec) */
  const saisirCode = async (page, secret, nom) => {
    // Le proxy du bac à sable change d'adresse IP : on ressaisit le code tant que le réseau est « instable »
    for (let i = 0; i < 8; i++) {
      await page.fill('input[name=code]', totp(secret));
      const r = await Promise.race([
        page.waitForSelector('.liste-groupes', { timeout: 25000 }).then(() => 'ok'),
        page.waitForFunction(() => document.querySelector('#erreur-code:not([hidden])')?.innerText.includes('instable'), null, { timeout: 25000 }).then(() => 'reseau'),
      ]).catch(() => 'ko');
      if (r !== 'reseau') break;
      nbReseau++;
      await page.evaluate(() => { document.querySelector('#erreur-code').hidden = true; });
    }
    await page.waitForSelector('.liste-groupes', { timeout: 5000 }).catch(async () => {
      await page.screenshot({ path: `dbg-mfa-${nom}.png` });
      console.log('ÉCRAN', nom, (await page.locator('#app').innerText()).slice(0, 500), erreurs);
      process.exit(1);
    });
  };

  /* ================= 2. Appels vocaux ================= */
  const A = await telephone('A'), B = await telephone('B');
  await connecter(A, 'chef.nkoulou'); await connecter(B, 'conducteur.fotso');
  await A.waitForTimeout(2500); await B.waitForTimeout(2500);
  verif(await A.locator('.double-auth').count() === 0, 'chef de chantier : pas de double authentification');
  await B.goto(URL0 + '#/messagerie');
  await A.goto(URL0 + '#/messagerie?nouveau=1'); await A.waitForSelector('dialog[open] .destinataire');
  await A.locator('dialog[open] .destinataire', { hasText: 'Arnaud Fotso' }).click();
  await A.waitForSelector('#btn-appel', { timeout: 15000 });
  verif(true, 'bouton d\'appel dans la conversation directe');
  await B.waitForTimeout(1500);

  // Appel accepté
  await A.click('#btn-appel');
  await A.waitForSelector('#appel-ecran[data-etat="sortant"]', { timeout: 10000 });
  await B.waitForSelector('#appel-ecran[data-etat="entrant"]', { timeout: 15000 })
    .then(() => verif(true, 'B : appel entrant reçu en temps réel')).catch(() => verif(false, 'appel entrant'));
  await A.screenshot({ path: 'v07-appel-sortant.png' }); await B.screenshot({ path: 'v07-appel-entrant.png' });
  await B.click('[data-action="accepter"]', { force: true });
  await Promise.all([
    A.waitForSelector('#appel-ecran[data-etat="en_ligne"]', { timeout: 25000 }),
    B.waitForSelector('#appel-ecran[data-etat="en_ligne"]', { timeout: 25000 }),
  ]).then(() => verif(true, 'audio connecté des deux côtés')).catch(() => verif(false, 'connexion WebRTC'));
  await A.waitForTimeout(3500);
  const sonRecu = await B.evaluate(() => { const a = document.getElementById('audio-appel'); return Boolean(a?.srcObject?.getAudioTracks().length); });
  verif(sonRecu, 'B reçoit la piste audio de A');
  await B.click('[data-action="muet"]');
  verif(await B.locator('.appel-muet.actif').count() === 1, 'B : micro coupé');
  await B.screenshot({ path: 'v07-appel-en-ligne.png' });
  await A.click('[data-action="raccrocher"]');
  await B.waitForSelector('#appel-ecran[data-etat="fin"]', { timeout: 10000 }).then(() => verif(true, 'B : fin d\'appel reçue')).catch(() => verif(false, 'fin chez B'));
  await A.waitForSelector('.piece-appel.appel-termine', { timeout: 20000 })
    .then(() => verif(true, 'trace « Appel vocal » dans la conversation')).catch(() => verif(false, 'trace appel'));
  verif(/0:0[2-9]|0:1/.test(await A.locator('.piece-appel.appel-termine small').last().innerText()), 'durée de l\'appel notée');

  // Appel refusé
  await A.waitForTimeout(2000);
  await A.click('#btn-appel');
  await B.waitForSelector('#appel-ecran[data-etat="entrant"]', { timeout: 15000 });
  await B.click('[data-action="refuser"]');
  await A.waitForFunction(() => document.querySelector('#appel-etat')?.innerText.includes('refusé'), null, { timeout: 15000 })
    .then(() => verif(true, 'A : « Appel refusé »')).catch(() => verif(false, 'refus'));
  await A.waitForSelector('.piece-appel.appel-refuse', { timeout: 20000 }).then(() => verif(true, 'trace « Appel refusé »')).catch(() => verif(false, 'trace refus'));

  // Appel annulé avant réponse -> manqué chez B
  await A.waitForTimeout(2000);
  await A.click('#btn-appel');
  await B.waitForSelector('#appel-ecran[data-etat="entrant"]', { timeout: 15000 });
  await A.click('[data-action="raccrocher"]');
  await B.waitForFunction(() => !document.querySelector('#appel-ecran') || document.querySelector('#appel-ecran').dataset.etat === 'fin', null, { timeout: 15000 })
    .then(() => verif(true, 'B : sonnerie arrêtée quand A annule')).catch(() => verif(false, 'annulation'));
  await B.goto(URL0 + '#/messagerie'); await B.locator('.conv', { hasText: 'Paul Nkoulou' }).click();
  await B.waitForSelector('.piece-appel.appel-manque', { timeout: 20000 }).then(() => verif(true, 'B : « Appel manqué » dans la conversation')).catch(() => verif(false, 'manqué'));
  await B.screenshot({ path: 'v07-traces.png' });

  // Règles : le serveur refuse un appel hors règles (conversation inconnue / interdite)
  const refusAppel = await A.evaluate(async () => (await (await import('./js/serveur.js')).sb().rpc('lancer_appel', { p_conversation: 'dir_inexistante' })).error?.message || '');
  verif(refusAppel.includes('non autorisé'), 'serveur : appel hors règles refusé');

  console.log('Ressaisies dues au proxy :', nbReseau);
  console.log(`\nRÉSULTAT : ${ok} réussies, ${ko} échec(s)`);
  console.log('ERREURS :', erreurs.length ? erreurs.slice(0, 12) : 'aucune');
  await b.close();
})().catch(async (e) => { console.error('INTERROMPU', e.message.slice(0, 400)); process.exit(1); });
