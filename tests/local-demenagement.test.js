// Test (v0.21) : sur l'ANCIENNE adresse (github.io), le bandeau « l'application change d'adresse » s'affiche ;
// sur la nouvelle adresse (pages.dev), il n'apparaît pas. La page anti-robot des applications natives se charge.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const RACINE = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
let ok = 0, ko = 0;
const verif = (c, m) => { if (c) { ok++; console.log('ok   ', m); } else { ko++; console.log('ÉCHEC', m); } };

(async () => {
  const b = await chromium.launch();
  let bloquerCloudflare = false;
  const erreurs = [];
  const ouvrir = async (base, prefixe) => {
    const ctx = await b.newContext({ serviceWorkers: 'block' });
    await ctx.route(/supabase\.co/, (r) => r.abort());
    await ctx.route(/challenges\.cloudflare\.com/, (r) => (bloquerCloudflare ? r.abort() : r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(path.join(__dirname, 'faux-turnstile.js')) })));
    // Pont factice de l'application native (comme flutter_inappwebview)
    await ctx.addInitScript(() => { window.flutter_inappwebview = { callHandler: (nom, m) => { window.__recu = { nom, m }; } }; });
    await ctx.route(base + '**', (route) => {
      let p = new URL(route.request().url()).pathname.replace(prefixe, '/'); if (p === '/') p = '/index.html';
      const f = path.join(RACINE, p);
      if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: 'nf' });
      route.fulfill({ status: 200, contentType: TYPES[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
    });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => erreurs.push(e.message));
    return page;
  };
  const ancienne = await ouvrir('https://zenith-lab-237.github.io/Build-Tracking-Pro/', '/Build-Tracking-Pro/');
  await ancienne.goto('https://zenith-lab-237.github.io/Build-Tracking-Pro/');
  await ancienne.waitForSelector('#bandeau-demenagement', { timeout: 15000 }).catch(() => {});
  const lien = ancienne.locator('#bandeau-demenagement a');
  verif(await lien.count() === 1, 'ancienne adresse : bandeau de déménagement affiché');
  verif((await lien.getAttribute('href')) === 'https://build-tracking-pro.pages.dev/', 'lien vers https://build-tracking-pro.pages.dev/');

  const nouvelle = await ouvrir('https://build-tracking-pro.pages.dev/', '/');
  await nouvelle.goto('https://build-tracking-pro.pages.dev/');
  await nouvelle.waitForTimeout(2500);
  verif(await nouvelle.locator('#bandeau-demenagement').count() === 0, 'nouvelle adresse : pas de bandeau');

  await nouvelle.goto('https://build-tracking-pro.pages.dev/antirobot-natif.html?action=connexion');
  await nouvelle.waitForTimeout(1500);
  const recu = await nouvelle.evaluate('window.__recu');
  verif(recu?.nom === 'antirobot' && JSON.parse(recu.m).jeton === 'JETON-DE-TEST', 'page anti-robot native : jeton remis à l\'application');
  bloquerCloudflare = true;
  const p2 = await ouvrir('https://build-tracking-pro.pages.dev/', '/');
  await p2.goto('https://build-tracking-pro.pages.dev/antirobot-natif.html');
  await p2.waitForTimeout(1500);
  verif((await p2.locator('#etat').innerText()).includes('Cloudflare injoignable'), 'page anti-robot native : message clair si Cloudflare est injoignable');
  verif(erreurs.length === 0, `aucune erreur JavaScript ${erreurs.join(' | ')}`);
  await b.close();
  console.log(`\nRÉSULTAT : ${ok} réussies, ${ko} échec(s)`);
  process.exit(ko ? 1 : 0);
})();
