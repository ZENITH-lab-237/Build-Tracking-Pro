// Test (v0.21.2) : l'application s'ouvre SANS RÉSEAU sur Cloudflare Pages.
// Un petit serveur local imite Cloudflare : index.html est redirigé (308) vers « / », et une adresse inconnue
// reçoit la page d'accueil. Le navigateur refuse, hors ligne, une page gardée après une redirection : le
// service worker doit donc en garder une copie propre (sinon l'icône de l'écran d'accueil n'ouvre plus rien).
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const RACINE = path.resolve(process.env.BTP_RACINE || path.join(__dirname, '..'));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
let ok = 0, ko = 0;
const verif = (c, m) => { if (c) { ok++; console.log('ok   ', m); } else { ko++; console.log('ÉCHEC', m); } };

const serveur = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://localhost');
  if (/\.html$/.test(u.pathname)) { // comme Cloudflare Pages : adresses sans « .html »
    const vers = u.pathname === '/index.html' ? '/' : u.pathname.replace(/\.html$/, '');
    res.writeHead(308, { location: vers + u.search }); return res.end();
  }
  let f = path.join(RACINE, u.pathname === '/' ? 'index.html' : path.normalize(u.pathname));
  if (!f.startsWith(RACINE) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(RACINE, 'index.html');
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); res.end(fs.readFileSync(f));
});

serveur.listen(0, '127.0.0.1', async () => {
  const U = `http://localhost:${serveur.address().port}/`;
  const b = await chromium.launch();
  try {
    const ctx = await b.newContext();
    await ctx.route(/supabase\.co|challenges\.cloudflare\.com/, (r) => r.abort());
    const page = await ctx.newPage();
    await page.goto(U);
    const etat = await page.evaluate(async () => {
      await navigator.serviceWorker.register('./sw.js');
      for (let i = 0; i < 100; i++) {
        if ((await navigator.serviceWorker.getRegistration())?.active?.state === 'activated') break;
        await new Promise((r) => setTimeout(r, 100));
      }
      const noms = await caches.keys(); const cache = await caches.open(noms[0]);
      const cles = await cache.keys(); const redirigees = [];
      for (const q of cles) if ((await cache.match(q)).redirected) redirigees.push(new URL(q.url).pathname);
      return { actif: (await navigator.serviceWorker.getRegistration())?.active?.state, noms, n: cles.length, redirigees };
    });
    const attendus = (fs.readFileSync(path.join(RACINE, 'sw.js'), 'utf8').match(/^ {2}'\.\/[^']*',$/gm) || []).length;
    verif(etat.actif === 'activated' && etat.noms.length === 1, `service worker actif (${etat.noms})`);
    verif(etat.n === attendus && attendus > 60, `tous les fichiers gardés sur l'appareil (${etat.n} / ${attendus})`);
    verif(etat.redirigees.length === 0, `aucune réponse marquée « redirigée » ${etat.redirigees}`);

    const depart = JSON.parse(fs.readFileSync(path.join(RACINE, 'manifest.webmanifest'), 'utf8')).start_url;
    await ctx.setOffline(true);
    await new Promise((r) => { serveur.close(r); serveur.closeAllConnections(); }); // vraie coupure : plus de serveur
    for (const [nom, adresse] of [['accueil', ''], [`icône de l'écran d'accueil (${depart})`, depart], ['adresse avec paramètre', '?x=1'], ['adresse inconnue', 'nimporte']]) {
      const p = await ctx.newPage();
      const erreur = await p.goto(new URL(adresse, U).href, { timeout: 8000 }).then(() => '', (e) => e.message.split('\n')[0]);
      const titre = erreur ? '' : await p.title();
      verif(!erreur && /Build Tracking Pro/.test(titre), `sans réseau : ${nom} ${erreur}`);
      await p.close();
    }
  } catch (e) { verif(false, `erreur inattendue : ${e.message}`); }
  await b.close();
  console.log(`\nRÉSULTAT : ${ok} réussies, ${ko} échec(s)`);
  process.exit(ko ? 1 : 0);
});
