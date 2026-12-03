// Assistant IA (v0.14) : il suit les droits de chaque compte.
//  1. La copie des droits utilisée par la fonction serveur (supabase/functions/assistant-ia/droits.ts)
//     est IDENTIQUE à celle de l'application (js/auth.js).
//  2. Les options de la boule dépendent du rôle (mode local DEMO, aucun serveur).
const { chromium } = require('playwright');
require('fs').mkdirSync(require('path').join(__dirname, 'captures'), { recursive: true });
process.chdir(require('path').join(__dirname, 'captures'));
const fs = require('fs'), path = require('path');
const RACINE = path.resolve(__dirname, '..');
const IDS = JSON.parse(fs.readFileSync(RACINE + '/prive/identifiants-demo.json', 'utf8')).comptes;
const mdp = (id) => IDS.find((c) => c.identifiant === id).motDePasse;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const URL0 = 'https://btp.test/';
let ok = 0, ko = 0;
const verif = (cond, msg) => { if (cond) { ok++; console.log('ok   ', msg); } else { ko++; console.log('ÉCHEC :', msg); } };

/** Extrait un objet littéral « const NOM = { ... }; » d'un fichier et l'évalue */
function objet(fichier, nom) {
  const texte = fs.readFileSync(fichier, 'utf8');
  const debut = texte.search(new RegExp(`(export )?const ${nom}(: [^=]+)? = \\{`));
  if (debut < 0) throw new Error(`${nom} absent de ${fichier}`);
  const ouverture = texte.indexOf('{', debut);
  let niveau = 0, i = ouverture;
  for (; i < texte.length; i++) { if (texte[i] === '{') niveau++; if (texte[i] === '}' && --niveau === 0) break; }
  return Function(`return (${texte.slice(ouverture, i + 1).replace(/\b(\d+)_(\d+)/g, '$1$2').replace(/Infinity/g, 'null')});`)();
}

(async () => {
  /* ---------- 1. Mêmes droits côté application et côté assistant ---------- */
  const fn = RACINE + '/supabase/functions/assistant-ia/droits.ts';
  verif(JSON.stringify(objet(RACINE + '/js/auth.js', 'DROITS')) === JSON.stringify(objet(fn, 'DROITS')), 'droits identiques (js/auth.js = assistant-ia/droits.ts)');
  verif(JSON.stringify(objet(RACINE + '/js/auth.js', 'SEUILS_VALIDATION')) === JSON.stringify(objet(fn, 'SEUILS_VALIDATION')), 'seuils de validation identiques');

  /* ---------- 2. Options de la boule selon le rôle ---------- */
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
  const options = async (id) => {
    if (await page.locator('#assistant-boule').isVisible().catch(() => false)) {
      await page.goto(URL0 + '#/parametres'); await page.click('#btn-deconnexion');
      await page.waitForSelector('#form-connexion', { timeout: 20000 });
    } else {
      await page.goto(URL0); await page.waitForSelector('#form-code, #form-connexion');
    }
    if (await page.locator('#form-code').count()) { await page.fill('#form-code input[name=code]', 'DEMO'); await page.click('#form-code button[type=submit]'); }
    await page.waitForSelector('#form-connexion');
    await page.fill('input[name=identifiant]', id); await page.fill('input[name=motDePasse]', mdp(id)); await page.click('#btn-connexion');
    await page.waitForSelector('#assistant-boule', { state: 'visible', timeout: 20000 });
    await page.waitForTimeout(800);
    await page.click('#assistant-boule');
    const liste = await page.locator('.assistant-option').evaluateAll((els) => els.map((e) => e.dataset.option + ':' + e.textContent.trim()));
    await page.keyboard.press('Escape');
    return liste;
  };
  const dg = await options('dg');
  verif(dg.length === 5 && dg.some((o) => o.startsWith('resume:Résumé des chantiers')), `DG : 5 options, synthèse de tous les chantiers (${dg.join(' | ')})`);
  const chef = await options('chef.nkoulou');
  verif(chef.length === 5 && chef.some((o) => o.startsWith('resume:Résumé de mes chantiers')), `chef de chantier : résumé de SES chantiers (${chef.join(' | ')})`);
  const equipe = await options('equipe.mvondo');
  verif(!equipe.some((o) => o.startsWith('achats')), `équipe : pas d'option « Achats et stock » (${equipe.join(' | ')})`);
  // Accueil de la fenêtre : rôle affiché
  await page.click('#assistant-boule'); await page.click('[data-option=aide]');
  verif((await page.locator('.assistant-accueil').innerText()).includes('Équipe de chantier'), 'fenêtre : réponse annoncée selon le rôle');
  await page.click('#assistant-fermer');
  // Compte de maintenance (connexion en ligne obligatoire : vérifié seulement s'il se connecte hors ligne)
  const dev = await options('dev.maintenance').catch(() => null);
  if (dev) verif(!dev.some((o) => /^(ecran|resume|achats)/.test(o)), `maintenance : aucune option sur les données des chantiers (${dev.join(' | ')})`);

  console.log(`\nRÉSULTAT : ${ok} réussies, ${ko} échec(s)`);
  console.log('ERREURS NAVIGATEUR :', erreurs.length ? erreurs : 'aucune');
  await b.close();
  process.exit(ko ? 1 : 0);
})().catch((e) => { console.log('INTERROMPU', e.message); process.exit(1); });
