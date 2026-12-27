// Connexion rapide (v0.12) : code PIN, empreinte / visage (capteur virtuel), verrouillage, limites.
// Mode LOCAL (aucun serveur) avec l'entreprise de démonstration DEMO.
const { chromium } = require('playwright');
require('fs').mkdirSync(require('path').join(__dirname, 'captures'), { recursive: true });
process.chdir(require('path').join(__dirname, 'captures'));
const fs = require('fs'), path = require('path');
const RACINE = path.resolve(__dirname, '..');
const IDS = JSON.parse(fs.readFileSync(RACINE + '/prive/identifiants-demo.json', 'utf8')).comptes;
const mdp = (id) => IDS.find((c) => c.identifiant === id).motDePasse;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const URL0 = 'https://btp.test/';
let ok = 0, ko = 0;
const verif = (cond, msg) => { if (cond) { ok++; console.log('ok   ', msg); } else { ko++; console.log('ÉCHEC :', msg); } };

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

  // Capteur d'empreinte VIRTUEL (Chromium) : « personne vérifiée » à chaque demande
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: {
    protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true,
  } });

  const connecter = async (id = 'dg') => {
    await page.goto(URL0);
    await page.waitForSelector('#form-code, #form-connexion');
    if (await page.locator('#form-code').count()) { await page.fill('#form-code input[name=code]', 'DEMO'); await page.click('#form-code button[type=submit]'); }
    await page.waitForSelector('#form-connexion');
    await page.fill('input[name=identifiant]', id); await page.fill('input[name=motDePasse]', mdp(id));
    await page.click('#btn-connexion'); await page.waitForSelector('#entete:not([hidden])');
    await page.waitForTimeout(800); // l'écran d'accueil s'affiche (sinon il remplacerait l'écran demandé juste après)
  };
  const choisir = async (methode) => {
    await page.waitForTimeout(800); await page.goto(URL0 + '#/parametres'); await page.waitForSelector('#carte-rapide');
    await page.check(`input[name=methode-rapide][value=${methode}]`);
    await page.click('#btn-methode-rapide');
  };
  const vieillir = () => page.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => x.startsWith('btp_session_'));
    const s = JSON.parse(localStorage.getItem(k)); s.derniereActivite = Date.now() - 31 * 60 * 1000; localStorage.setItem(k, JSON.stringify(s));
  });

  /* ---------- 1. Code PIN ---------- */
  await connecter('dg');
  verif(await page.locator('#assistant-boule').isVisible(), 'assistant IA : boule visible une fois connecté');
  await page.click('#assistant-boule'); verif(await page.locator('.assistant-option').count() === 5, 'assistant IA : 5 options autour de la boule');
  await page.keyboard.press('Escape');
  await choisir('pin');
  await page.fill('dialog[open] input[name=mdp]', 'mauvais'); await page.fill('dialog[open] input[name=pin]', '2580'); await page.fill('dialog[open] input[name=pin2]', '2580');
  await page.click('dialog[open] button[type=submit]');
  const erreurDialogue = (mot) => page.waitForFunction((m) => document.querySelector('dialog[open] .dialogue-erreur')?.textContent.includes(m), mot, { timeout: 20000 }).then(() => true, () => false);
  verif(await erreurDialogue('incorrect'), 'PIN : mot de passe actuel exigé');
  await page.fill('dialog[open] input[name=mdp]', mdp('dg')); await page.fill('dialog[open] input[name=pin]', '1234'); await page.fill('dialog[open] input[name=pin2]', '1234');
  await page.click('dialog[open] button[type=submit]');
  verif(await erreurDialogue('suite'), 'PIN trop facile refusé (1234)');
  await page.fill('dialog[open] input[name=pin]', '2580'); await page.fill('dialog[open] input[name=pin2]', '2580');
  await page.click('dialog[open] button[type=submit]');
  await page.waitForSelector('#btn-verrouiller', { timeout: 20000 });
  verif(true, 'PIN activé (bouton « Verrouiller maintenant »)');
  const stockage = await page.evaluate(() => JSON.stringify(Object.entries(localStorage).filter(([k]) => k.startsWith('btp_deverrouillage_'))));
  verif(!stockage.includes('2580') && stockage.includes('hash'), 'PIN gardé seulement sous forme d\'empreinte');

  await page.click('#btn-verrouiller');
  await page.waitForSelector('#form-deverrouillage');
  verif((await txt()).includes('Bonjour'), 'verrouillage : écran « Application verrouillée »');
  verif(!await page.locator('#assistant-boule').isVisible(), 'assistant IA : boule cachée quand l\'application est verrouillée');
  await page.screenshot({ path: 'deverrouillage-pin.png' });
  await page.fill('#form-deverrouillage input[name=valeur]', '1111'); await page.click('#btn-deverrouiller');
  await page.waitForSelector('#erreur-deverrouillage:not([hidden])', { timeout: 20000 });
  verif((await page.locator('#erreur-deverrouillage').innerText()).includes('4 essai'), 'PIN faux : 4 essais restants');
  await page.fill('#form-deverrouillage input[name=valeur]', '2580'); await page.click('#btn-deverrouiller');
  await page.waitForSelector('#entete:not([hidden])', { timeout: 20000 });
  verif(true, 'PIN correct : application rouverte');

  // Réouverture après 30 min sans activité : écran verrouillé (et non plus la connexion par mot de passe)
  await vieillir(); await page.reload();
  await page.waitForSelector('#form-deverrouillage, #form-connexion');
  verif(await page.locator('#form-deverrouillage').count() === 1, 'réouverture après 30 min : PIN demandé (pas le mot de passe)');
  verif(await page.locator('#porte-antirobot').count() === 0, 'session verrouillée : pas de page anti-robot');

  // « Utiliser mon mot de passe » : retour à la connexion avec l'identifiant proposé
  await page.click('#btn-mot-de-passe'); await page.waitForSelector('#form-connexion');
  verif(await page.inputValue('input[name=identifiant]') === 'dg', 'mot de passe : identifiant proposé');
  await page.fill('input[name=motDePasse]', mdp('dg')); await page.click('#btn-connexion'); await page.waitForSelector('#entete:not([hidden])');

  // 5 erreurs : PIN désactivé, mot de passe obligatoire
  await page.waitForTimeout(800); await page.goto(URL0 + '#/parametres'); await page.waitForSelector('#btn-verrouiller'); await page.click('#btn-verrouiller');
  await page.waitForSelector('#form-deverrouillage');
  for (let i = 0; i < 5; i++) {
    if (!await page.locator('#form-deverrouillage').count()) break;
    await page.fill('#form-deverrouillage input[name=valeur]', '9999'); await page.click('#btn-deverrouiller');
    // Le message de l'essai précédent est encore affiché : on attend la fin de CETTE vérification (bouton réactivé)
    await page.waitForFunction(() => !document.querySelector('#btn-deverrouiller')?.disabled, null, { timeout: 20000 });
    await page.waitForSelector('#erreur-deverrouillage:not([hidden])', { timeout: 20000 });
  }
  verif((await page.locator('#erreur-deverrouillage').innerText()).includes('désactivé'), '5 erreurs : PIN désactivé');
  await page.waitForSelector('#form-connexion', { timeout: 6000 });
  verif(true, '5 erreurs : retour à la connexion par mot de passe');
  const reste = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('btp_deverrouillage_')).length);
  verif(reste === 0, '5 erreurs : PIN effacé de l\'appareil');

  /* ---------- 2. Empreinte / visage (capteur virtuel) ---------- */
  await page.fill('input[name=identifiant]', 'dg'); await page.fill('input[name=motDePasse]', mdp('dg')); await page.click('#btn-connexion');
  await page.waitForSelector('#entete:not([hidden])');
  await choisir('biometrie');
  await page.fill('dialog[open] input[name=mdp]', mdp('dg')); await page.click('dialog[open] button[type=submit]');
  await page.waitForSelector('dialog[open] button[type=submit]'); await page.click('dialog[open] button[type=submit]'); // « Configurer »
  await page.waitForSelector('#btn-verrouiller', { timeout: 20000 });
  verif(true, 'empreinte activée (capteur virtuel)');
  await page.click('#btn-verrouiller'); await page.waitForSelector('#form-deverrouillage');
  verif((await txt()).includes('empreinte'), 'écran verrouillé : bouton empreinte');
  await page.screenshot({ path: 'deverrouillage-empreinte.png' });
  await page.click('#btn-deverrouiller');
  await page.waitForSelector('#entete:not([hidden])', { timeout: 20000 });
  verif(true, 'empreinte vérifiée (signature du capteur contrôlée) : application rouverte');

  // Signature falsifiée : la clé publique enregistrée ne correspond plus -> refus
  await page.evaluate(() => {
    const k = Object.keys(localStorage).find((x) => x.startsWith('btp_deverrouillage_'));
    const r = JSON.parse(localStorage.getItem(k));
    return crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']).then(async (paire) => {
      const spki = new Uint8Array(await crypto.subtle.exportKey('spki', paire.publicKey));
      r.cle.pk = btoa(String.fromCharCode(...spki)); localStorage.setItem(k, JSON.stringify(r));
    });
  });
  await page.waitForTimeout(800); await page.goto(URL0 + '#/parametres');
  await page.waitForSelector('#btn-verrouiller'); await page.click('#btn-verrouiller');
  await page.waitForSelector('#form-deverrouillage'); await page.click('#btn-deverrouiller');
  await page.waitForSelector('#erreur-deverrouillage:not([hidden])', { timeout: 20000 });
  verif((await page.locator('#erreur-deverrouillage').innerText()).includes('refusée'), 'empreinte : signature non conforme refusée');

  /* ---------- 3. « Se déconnecter » : mot de passe obligatoire ---------- */
  await page.click('#btn-mot-de-passe'); await page.waitForSelector('#form-connexion');
  await page.fill('input[name=motDePasse]', mdp('dg')); await page.click('#btn-connexion'); await page.waitForSelector('#entete:not([hidden])');
  await choisir('mdp'); await page.waitForTimeout(300);
  verif(await page.locator('#btn-verrouiller').count() === 0, 'retour au mot de passe seul');
  await vieillir(); await page.reload(); await page.waitForSelector('#form-connexion, #form-deverrouillage');
  verif(await page.locator('#form-connexion').count() === 1, 'sans méthode rapide : mot de passe après 30 min (comme avant)');

  console.log(`\nRÉSULTAT : ${ok} réussies, ${ko} échec(s)`);
  console.log('ERREURS NAVIGATEUR :', erreurs.length ? erreurs : 'aucune');
  await b.close();
  process.exit(ko ? 1 : 0);
})().catch((e) => { console.log('INTERROMPU', e.message); process.exit(1); });
