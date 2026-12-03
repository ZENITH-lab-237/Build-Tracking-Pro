// Test de MISE À JOUR : un téléphone utilisé avec une ANCIENNE version reçoit la version actuelle.
// (Ajouté en 0.9.2 : l'erreur « Démarrage impossible — OperationError » n'apparaissait qu'après une mise à jour.)
// Utilisation :  git archive <ancienne-version> | tar -x -C /tmp/ancienne
//                node mise-a-jour.test.js /tmp/ancienne .. DEMO dg '<mot de passe du PDF>'
// Le test doit afficher le tableau de bord à chaque étape, jamais « Démarrage impossible ».
const { chromium } = require('playwright'); const fs = require('fs'), path = require('path');
require('fs').mkdirSync(path.join(__dirname, 'captures'), { recursive: true }); process.chdir(path.join(__dirname, 'captures'));
const [ancienne, nouvelle, code, id, mdp, corrigee] = process.argv.slice(2);
const TYPES = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.webmanifest':'application/manifest+json', '.svg':'image/svg+xml', '.png':'image/png', '.woff2':'font/woff2' };
let racine = ancienne;
(async () => {
  const ctx = await chromium.launchPersistentContext(path.join(require('os').tmpdir(), 'btp-profil-maj-' + Date.now()), { proxy: { server: process.env.HTTPS_PROXY }, viewport: { width: 390, height: 844 } });
  await ctx.route(/challenges\.cloudflare\.com/, (r) => r.fulfill({ contentType: 'application/javascript', body: require('fs').readFileSync(require('path').join(__dirname, 'faux-turnstile.js')) })); // anti-robot factice
  await ctx.route('https://zenith-lab-237.github.io/**', (r) => {
    let p = new URL(r.request().url()).pathname.replace('/Build-Tracking-Pro', ''); if (p === '/' || p === '') p = '/index.html';
    const f = path.join(racine, p);
    r.fulfill(fs.existsSync(f) ? { status: 200, contentType: TYPES[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f), headers: { 'cache-control': 'no-cache' } } : { status: 404, body: '' });
  });
  const p = ctx.pages()[0] || await ctx.newPage(); const msgs = [];
  p.on('console', (m) => { if (m.type() === 'error') msgs.push(m.text().slice(0, 220)); });
  p.on('pageerror', (e) => msgs.push('PAGEERROR ' + e.message));
  const ecran = async (e) => console.log(e, '→', (await p.locator('body').innerText().catch(() => '?')).slice(0, 230).replace(/\n+/g, ' | '));
  await p.goto('https://zenith-lab-237.github.io/Build-Tracking-Pro/'); await p.waitForSelector('#form-code');
  await p.fill('#form-code input[name=code]', code); await p.click('#form-code button[type=submit]'); await p.waitForSelector('#form-connexion');
  await p.fill('input[name=identifiant]', id); await p.fill('input[name=motDePasse]', mdp); await p.click('#btn-connexion');
  await p.waitForTimeout(5000); await ecran('ANCIENNE connectée');
  racine = nouvelle; // la nouvelle version est publiée
  await p.reload(); await p.waitForTimeout(8000); await ecran('1re ouverture après mise à jour');
  await p.reload(); await p.waitForTimeout(12000); await ecran('2e ouverture');
  if (corrigee) {
    racine = corrigee; // la version corrigée est publiée
    await p.reload(); await p.waitForTimeout(8000); await ecran('CORRIGÉE 1re ouverture');
    await p.reload(); await p.waitForTimeout(8000); await ecran('CORRIGÉE 2e ouverture');
    if (await p.locator('#form-connexion').count()) {
      await p.fill('input[name=identifiant]', id); await p.fill('input[name=motDePasse]', mdp); await p.click('#btn-connexion');
      await p.waitForTimeout(8000); await ecran('CORRIGÉE après connexion');
    }
    await p.reload(); await p.waitForTimeout(8000); await ecran('CORRIGÉE réouverture');
  }
  console.log('ERREURS :', msgs.slice(0, 10));
  await p.screenshot({ path: 'maj.png' });
  await ctx.close();
})();
