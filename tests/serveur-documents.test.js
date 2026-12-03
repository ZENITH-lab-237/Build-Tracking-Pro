// Gestionnaire de fichiers de l'entreprise (v0.17), serveur de DÉMONSTRATION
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

  const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
  const dg = await telephone('dg'); await connecter(dg, 'dg');
  const chef = await telephone('chef'); await connecter(chef, 'chef.nkoulou');
  const mag = await telephone('mag'); await connecter(mag, 'magasin');
  const api = (P, code) => P.evaluate(code);
  // Appelle une fonction de js/documents.js dans la page (par son nom : la politique de sécurité de
  // l'application interdit d'exécuter du code fabriqué à la volée, et c'est très bien)
  const essai = (P, nom, ...args) => P.evaluate(async ({ nom, args }) => {
    const d = await import('./js/documents.js');
    try { return { ok: await d[nom](...args) }; } catch (e) { return { erreur: e.message }; }
  }, { nom, args });

  // 1. Le DG crée trois dossiers : tout le personnel, finances, chantier ch_1
  const tous = (await essai(dg, 'creerDossier', 'Test v0.17 — Procédures', null, 'tous')).ok;
  const fin = (await essai(dg, 'creerDossier', 'Test v0.17 — Contrats', null, 'finances')).ok;
  const ch1 = (await essai(dg, 'creerDossier', 'Test v0.17 — Plans ch_1', null, 'chantier', 'ch_1')).ok;
  verif(tous && fin && ch1, 'DG : 3 dossiers créés (tous, finances, chantier)');
  // 2. Envoi d'un PDF dans « Contrats » par l'écran (vrai fichier)
  await dg.goto(URL0 + `#/documents?dossier=${fin.id}`); await dg.waitForSelector('#champ-fichiers', { state: 'attached', timeout: 20000 });
  await dg.setInputFiles('#champ-fichiers', { name: 'contrat-test.pdf', mimeType: 'application/pdf', buffer: PDF });
  await dg.waitForSelector('.doc', { timeout: 30000 });
  verif((await dg.locator('.liste-docs').innerText()).includes('contrat-test.pdf'), 'DG : PDF envoyé et listé');
  const pdf = (await essai(dg, 'lister', fin.id)).ok?.[0];
  const lienDg = await essai(dg, 'lien', pdf);
  verif(Boolean(lienDg.ok), 'DG : lien temporaire d\'ouverture obtenu');
  const contenu = lienDg.ok ? await (await fetch(lienDg.ok)).text().catch(() => '') : '';
  verif(contenu.startsWith('%PDF'), 'contenu du PDF lu par le lien temporaire');

  // 3. Chef de chantier : voit « Procédures » et « Plans ch_1 », PAS « Contrats » ; n'ouvre pas le PDF
  const racineChef = (await essai(chef, 'lister', null)).ok || [];
  const noms = racineChef.map((f) => f.nom);
  verif(noms.includes('Test v0.17 — Procédures') && noms.includes('Test v0.17 — Plans ch_1') && !noms.includes('Test v0.17 — Contrats'),
    `chef : voit tous + son chantier, pas les finances (${noms.filter((n) => n.startsWith('Test')).join(', ')})`);
  const lienChef = await essai(chef, 'lien', pdf);
  verif(Boolean(lienChef.erreur), 'chef : PDF des finances refusé par le serveur');
  // dépôt dans le dossier de SON chantier : autorisé ; dans « Procédures » : refusé
  await chef.goto(URL0 + `#/documents?dossier=${ch1.id}`); await chef.waitForSelector('#champ-fichiers', { state: 'attached', timeout: 20000 });
  await chef.setInputFiles('#champ-fichiers', { name: 'plan-coffrage.pdf', mimeType: 'application/pdf', buffer: PDF });
  await chef.waitForSelector('.doc', { timeout: 30000 });
  verif((await chef.locator('.liste-docs').innerText()).includes('plan-coffrage.pdf'), 'chef : dépôt dans le dossier de son chantier');
  const horsChantier = await essai(chef, 'creerDossier', 'Intrus', tous.id, 'tous');
  verif(Boolean(horsChantier.erreur), `chef : création dans « tout le personnel » refusée (${horsChantier.erreur})`);
  const renommer = await essai(chef, 'modifier', tous, { nom: 'pirate' });
  const apres = (await essai(dg, 'lister', null)).ok.find((f) => f.id === tous.id);
  verif(apres?.nom === 'Test v0.17 — Procédures', 'chef : renommer un dossier de la direction sans effet (règle du serveur)');

  // 4. Magasinier (pas affecté à ch_1) : ne voit que « tout le personnel »
  const racineMag = ((await essai(mag, 'lister', null)).ok || []).map((f) => f.nom).filter((n) => n.startsWith('Test'));
  verif(racineMag.length === 1 && racineMag[0] === 'Test v0.17 — Procédures', `magasinier : seulement « tout le personnel » (${racineMag.join(', ')})`);

  // 5. Archives puis suppression définitive (DG) ; le chef ne peut pas supprimer
  const supChef = await essai(chef, 'supprimerDefinitivement', ch1);
  const encore = ((await essai(dg, 'lister', null)).ok || []).some((f) => f.id === ch1.id);
  verif(encore, 'chef : suppression définitive sans effet (réservée au DG)');
  await essai(dg, 'modifier', tous, { archive: true });
  const arch = ((await essai(dg, 'lister', null, { archives: true })).ok || []).map((f) => f.id);
  verif(arch.includes(tous.id), 'DG : dossier archivé (visible dans Archives)');
  await dg.goto(URL0 + '#/documents'); await dg.waitForTimeout(1500);
  await dg.screenshot({ path: 'v017-documents.png' });
  for (const f of [tous, fin, ch1]) await essai(dg, 'supprimerDefinitivement', f);
  const reste = ((await essai(dg, 'lister', null)).ok || []).concat((await essai(dg, 'lister', null, { archives: true })).ok || [])
    .filter((f) => f.nom.startsWith('Test v0.17'));
  verif(reste.length === 0, 'DG : suppression définitive (dossiers et fichiers) — remise en état');

  console.log(`\nRÉSULTAT : ${ok} réussies, ${ko} échec(s)`);
  console.log('ERREURS :', erreurs.length ? erreurs : 'aucune');
  await b.close();
  process.exit(ko ? 1 : 0);
})().catch((e) => { console.log('INTERROMPU', e.message); process.exit(1); });
