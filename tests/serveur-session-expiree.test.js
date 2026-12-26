// Session EXPIRÉE ou fermée par le serveur (v0.20, audit « sessions qui expirent »), serveur de DÉMONSTRATION.
// Le serveur ferme les sessions de plus de 7 jours ou inutilisées depuis 72 h (tâche pg_cron, migration 0016).
// On simule ce cas : chef.bello est connecté sur un téléphone ; ses sessions sont fermées (déconnexion
// « partout ») et son jeton d'accès est périmé. Au rechargement, l'application doit redemander le mot de
// passe sans erreur, et les données du serveur ne doivent plus être lisibles avec l'ancienne session.
const { chromium } = require('playwright');
require('fs').mkdirSync(require('path').join(__dirname, 'captures'), { recursive: true });
process.chdir(require('path').join(__dirname, 'captures'));
const fs = require('fs'), path = require('path');
const RACINE = path.resolve(__dirname, '..');
const IDS = JSON.parse(fs.readFileSync(RACINE + '/prive/identifiants-demo.json', 'utf8')).comptes;
const mdp = (id) => IDS.find((c) => c.identifiant === id).motDePasse;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const URL0 = 'https://btp.test/';
const SB = 'https://jpuzsctvpphqaghncjvc.supabase.co', CLE = 'sb_publishable_9OM1mCo52vseUnXPQvVQbQ_M1cvYTEK';
let ok = 0, ko = 0;
const verif = (c, m) => { if (c) { ok++; console.log('ok   ', m); } else { ko++; console.log('ÉCHEC', m); } };

(async () => {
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

  // 1. Connexion normale
  await P.goto(URL0); await P.waitForSelector('#form-code');
  await P.fill('#form-code input[name=code]', 'DEMO'); await P.click('#form-code button[type=submit]');
  await P.waitForSelector('#form-connexion');
  await P.fill('input[name=identifiant]', 'chef.bello'); await P.fill('input[name=motDePasse]', mdp('chef.bello')); await P.click('#btn-connexion');
  await P.waitForSelector('#entete:not([hidden])', { timeout: 30000 });
  for (let i = 0; i < 60 && !await P.evaluate(async () => (await import('./js/serveur.js')).estConnecte()); i++) await P.waitForTimeout(500);
  verif(await P.evaluate(async () => (await import('./js/serveur.js')).estConnecte()), 'chef.bello connecté au serveur');
  await P.waitForTimeout(3000);

  // 2. Le serveur ferme TOUTES ses sessions (comme la tâche d'expiration)
  const r = await fetch(`${SB}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: CLE, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'chef.bello@demo.btp.example.com', password: mdp('chef.bello') }) });
  const autre = await r.json();
  const lo = await fetch(`${SB}/auth/v1/logout?scope=global`, { method: 'POST', headers: { apikey: CLE, Authorization: `Bearer ${autre.access_token}` } });
  verif(lo.status === 204, `sessions fermées par le serveur (${lo.status})`);

  // 3. Le jeton d'accès du téléphone arrive à expiration (on avance son heure d'expiration)
  const cles = await P.evaluate(() => {
    const k = Object.keys(localStorage).filter((x) => /btp-serveur-session/.test(x));
    for (const x of k) { try { const s = JSON.parse(localStorage.getItem(x)); if (s && s.expires_at) { s.expires_at = Math.floor(Date.now() / 1000) - 60; localStorage.setItem(x, JSON.stringify(s)); } } catch { /* rien */ } }
    return k;
  });
  verif(cles.length > 0, `session du téléphone trouvée (${cles.join(', ')})`);
  await P.reload();
  await P.waitForTimeout(8000);
  const etat = await P.evaluate(async () => ({
    connecte: (await import('./js/serveur.js')).estConnecte(),
    formulaire: Boolean(document.querySelector('#form-connexion')),
    texte: document.body.innerText.slice(0, 300),
  }));
  verif(!etat.connecte, 'après expiration : plus connecté au serveur');
  verif(etat.formulaire, 'après expiration : le mot de passe est redemandé');
  if (!etat.formulaire) console.log('      écran :', etat.texte.replace(/\s+/g, ' '));
  await P.screenshot({ path: 'session-expiree.png' });

  // 4. Reconnexion avec le mot de passe : tout refonctionne
  if (etat.formulaire) {
    const champId = await P.$('input[name=identifiant]');
    if (champId && !(await champId.inputValue())) await P.fill('input[name=identifiant]', 'chef.bello');
    await P.fill('input[name=motDePasse]', mdp('chef.bello')); await P.click('#btn-connexion');
    await P.waitForSelector('#entete:not([hidden])', { timeout: 30000 });
    for (let i = 0; i < 60 && !await P.evaluate(async () => (await import('./js/serveur.js')).estConnecte()); i++) await P.waitForTimeout(500);
    verif(await P.evaluate(async () => (await import('./js/serveur.js')).estConnecte()), 'reconnexion par mot de passe réussie');
  }

  verif(erreurs.length === 0, `aucune erreur JavaScript (${erreurs.join(' | ')})`);
  console.log(`RÉSULTAT : ${ok} réussies, ${ko} échec(s)`);
  await b.close();
  process.exit(ko ? 1 : 0);
})().catch((e) => { console.error('ERREUR', e); process.exit(1); });
