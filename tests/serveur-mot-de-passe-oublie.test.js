// « Mot de passe oublié ? » avec le code de secours (v0.21.6, PROVISOIRE), serveur de DÉMONSTRATION.
// Compte equipe.ndongo : mot de passe changé depuis l'écran de connexion, puis remis à celui du PDF.
// À supprimer en même temps que la fonction (voir supabase/README.md).
const { chromium } = require('playwright');
require('fs').mkdirSync(require('path').join(__dirname, 'captures'), { recursive: true });
process.chdir(require('path').join(__dirname, 'captures'));
const fs = require('fs'), path = require('path');
const RACINE = path.resolve(__dirname, '..');
const PRIVE = JSON.parse(fs.readFileSync(RACINE + '/prive/identifiants-demo.json', 'utf8'));
const ID = 'equipe.ndongo', PDF = PRIVE.comptes.find((c) => c.identifiant === ID).motDePasse, CODE = PRIVE.codeSecours;
const NOUVEAU = 'Essai-secours-2026';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
let ok = 0, ko = 0;
const verif = (c, m) => { if (c) { ok++; console.log('ok   ', m); } else { ko++; console.log('ÉCHEC', m); } };

(async () => {
  const b = await chromium.launch({ proxy: { server: process.env.HTTPS_PROXY } });
  const erreurs = [];
  const telephone = async () => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block' });
    await ctx.route(/challenges\.cloudflare\.com/, (r) => r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(path.join(__dirname, 'faux-turnstile.js')) }));
    await ctx.route('https://btp.test/**', (route) => {
      let p = new URL(route.request().url()).pathname; if (p === '/') p = '/index.html';
      const f = path.join(RACINE, p);
      if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: 'nf' });
      route.fulfill({ status: 200, contentType: TYPES[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
    });
    const P = await ctx.newPage();
    P.on('pageerror', (e) => erreurs.push(e.message));
    await P.goto('https://btp.test/'); await P.waitForSelector('#form-code');
    await P.fill('#form-code input[name=code]', 'DEMO'); await P.click('#form-code button[type=submit]');
    await P.waitForSelector('#form-connexion');
    return P;
  };
  const connecter = async (P, mdp) => { await P.fill('#form-connexion input[name=identifiant]', ID); await P.fill('#form-connexion input[name=motDePasse]', mdp); await P.click('#btn-connexion'); };
  const ouvert = (P) => P.waitForSelector('#entete:not([hidden])', { timeout: 40000 }).then(() => true, () => false);
  const refuse = (P) => P.waitForSelector('#erreur-connexion:not([hidden])', { timeout: 30000 }).then(() => true, () => false);
  const remplir = async (P, v) => { for (const [k, x] of Object.entries(v)) await P.fill(`dialog input[name=${k}]`, x); await P.click('dialog button[type=submit]'); };
  const message = async (P, attendu) => { const z = P.locator('dialog .dialogue-erreur'); for (let i = 0; i < 60; i++) { if (await z.isVisible() && attendu.test(await z.innerText())) return true; await P.waitForTimeout(300); } console.log('      message :', await z.innerText().catch(() => '')); return false; };

  // 1. Téléphone A : compte BLOQUÉ après 5 mots de passe faux
  const A = await telephone();
  verif(await A.isVisible('#btn-mdp-oublie'), 'DEMO : « Mot de passe oublié ? » proposé');
  for (let i = 0; i < 5; i++) { await connecter(A, 'Faux-mot-22'); await A.waitForFunction(() => !document.querySelector('#btn-connexion').disabled); }
  await connecter(A, PDF);
  verif(await refuse(A), 'après 5 erreurs : même le bon mot de passe est refusé (blocage)');
  await A.screenshot({ path: 'oubli-1-connexion.png' });

  // 2. Fenêtre : contrôles, puis changement
  await A.click('#btn-mdp-oublie'); await A.waitForSelector('dialog[open]');
  verif(await A.inputValue('dialog input[name=identifiant]') === ID, 'identifiant déjà saisi repris');
  await remplir(A, { code: CODE, nouveau: NOUVEAU, confirmation: NOUVEAU + 'x' });
  verif(await message(A, /pas identiques/), 'deux mots de passe différents : refusé');
  await remplir(A, { nouveau: 'court', confirmation: 'court' });
  verif(await message(A, /10 caractères/), 'mot de passe trop faible : refusé');
  await remplir(A, { code: '1234', nouveau: NOUVEAU, confirmation: NOUVEAU });
  verif(await message(A, /8 chiffres/), 'code incomplet : refusé');
  const faux = String((Number(CODE.replace(/\D/g, '')) + 1) % 1e8).padStart(8, '0');
  await remplir(A, { code: faux });
  verif(await message(A, /secours incorrect/), 'mauvais code : refusé par le serveur');
  await A.check('dialog input[name=montrer]');
  verif(await A.getAttribute('dialog input[name=nouveau]', 'type') === 'text', '« Afficher ce que j\'écris » montre le mot de passe');
  await A.fill('dialog input[name=code]', '0000 0000'); await A.screenshot({ path: 'oubli-2-fenetre.png' });
  await remplir(A, { code: CODE });
  verif(await ouvert(A), 'bon code : mot de passe changé, blocage levé et connexion directe');
  await A.screenshot({ path: 'oubli-3-connecte.png' });

  // 3. Téléphone B : l'ancien compte embarqué est mis à jour par le serveur avec le nouveau mot de passe
  const B = await telephone(); await connecter(B, NOUVEAU);
  verif(await ouvert(B), 'autre téléphone : connexion avec le nouveau mot de passe');

  // 4. Téléphone A : l'ancien mot de passe ne marche plus sur cet appareil
  await A.evaluate(async () => { await (await import('./js/auth.js')).deconnecter(); location.hash = '#/'; location.reload(); });
  await A.waitForSelector('#form-connexion'); await connecter(A, PDF);
  verif(await refuse(A), 'ancien mot de passe refusé sur ce téléphone');

  // 5. Remise en état : mot de passe du PDF, par le même chemin
  await A.click('#btn-mdp-oublie'); await A.waitForSelector('dialog[open]');
  await remplir(A, { identifiant: ID, code: CODE, nouveau: PDF, confirmation: PDF });
  verif(await ouvert(A), 'mot de passe du PDF remis');

  // 6. Entreprise cliente (production) : jamais proposé, et refusé par le code de l'application
  const prod = await A.evaluate(async () => {
    const s = await import('./js/serveur.js');
    return { demo: Boolean(s.projetPour('DEMO').codeSecours), client: Boolean(s.projetPour('NGK26').codeSecours), concept: Boolean(s.projetPour('CONCEPT-X').codeSecours) };
  });
  verif(prod.demo && !prod.client && !prod.concept, 'réservé à DEMO : absent pour les entreprises clientes et les concepteurs');
  verif(!erreurs.length, `aucune erreur JavaScript ${erreurs.join(' | ')}`);
  console.log(`RÉSULTAT : ${ok} réussies, ${ko} échec(s)`);
  await b.close(); process.exit(ko ? 1 : 0);
})();
