const { chromium } = require('playwright');
// Les captures d'écran vont dans tests/captures/ (ignoré par git)
require('fs').mkdirSync(require('path').join(__dirname, 'captures'), { recursive: true });
process.chdir(require('path').join(__dirname, 'captures'));
const fs = require('fs'), path = require('path');
const RACINE = require('path').resolve(__dirname, '..'); // racine du dépôt
const IDS = JSON.parse(fs.readFileSync(RACINE + '/prive/identifiants-demo.json', 'utf8')).comptes;
const mdp = (id) => IDS.find((c) => c.identifiant === id).motDePasse;
const TYPES = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.webmanifest':'application/manifest+json', '.svg':'image/svg+xml', '.png':'image/png', '.woff2':'font/woff2' };
const URL0 = 'https://btp.test/';
let ok = 0, ko = 0;
const verif = (cond, msg) => { if (cond) { ok++; } else { ko++; console.log('ÉCHEC :', msg); } };

(async () => {
  // Vérifie que la liste du service worker contient bien tous les fichiers
  const sw = fs.readFileSync(RACINE + '/sw.js', 'utf8');
  const tous = [...fs.readdirSync(RACINE + '/js').filter((f) => f.endsWith('.js')).map((f) => 'js/' + f), ...fs.readdirSync(RACINE + '/js/views').map((f) => 'js/views/' + f)];
  for (const f of tous) verif(sw.includes(`'./${f}'`), `sw.js ne liste pas ${f}`);
  for (const m of sw.matchAll(/'\.\/([^']+)'/g)) verif(fs.existsSync(path.join(RACINE, m[1])), `sw.js liste un fichier absent : ${m[1]}`);

  const b = await chromium.launch();
  const nouveauContexte = async (vp) => {
    const ctx = await b.newContext({ viewport: vp, serviceWorkers: 'block' });
    await ctx.route(/challenges\.cloudflare\.com/, (r) => r.fulfill({ contentType: 'application/javascript', body: require('fs').readFileSync(require('path').join(__dirname, 'faux-turnstile.js')) })); // anti-robot factice
    await ctx.route(/supabase\.co/, (route) => route.abort()); // test du MODE LOCAL : pas de serveur
  await ctx.route('https://btp.test/**', (route) => {
      let p = new URL(route.request().url()).pathname; if (p === '/') p = '/index.html';
      const f = path.join(RACINE, p);
      if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: 'nf' });
      route.fulfill({ status: 200, contentType: TYPES[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
    });
    return ctx;
  };
  const erreurs = [];
  const preparer = (page) => {
    page.on('pageerror', (e) => erreurs.push('PAGEERROR ' + e.message));
    page.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !m.text().includes('Service Worker registration blocked')) erreurs.push('CONSOLE ' + m.text()); });
  };
  const ctx = await nouveauContexte({ width: 390, height: 844 });
  const page = await ctx.newPage(); preparer(page);
  const shot = (n, full = true) => page.screenshot({ path: n + '.png', fullPage: full });
  const txt = () => page.locator('#app').innerText();
  const saisirCode = async (p, code = 'DEMO') => {
    await p.waitForSelector('#form-code, #form-connexion');
    if (await p.locator('#form-code').count()) { await p.fill('#form-code input[name=code]', code); await p.click('#form-code button[type=submit]'); }
    await p.waitForSelector('#form-connexion');
  };
  const connecter = async (id, motDePasse = mdp(id)) => {
    await page.goto(URL0); await saisirCode(page);
    await page.fill('input[name=identifiant]', id); await page.fill('input[name=motDePasse]', motDePasse);
    await page.click('#btn-connexion');
  };
  const deconnecter = async () => { await page.waitForTimeout(800); await page.goto(URL0 + '#/parametres'); await page.click('#btn-deconnexion'); await page.waitForSelector('#form-connexion'); };
  const dlgOk = () => page.click('dialog[open] button[type=submit]');

  // v0.11 : page « Vérification de sécurité » AVANT l'application (anti-robot factice dans les tests)
  await page.goto(URL0); await page.waitForSelector('#porte-antirobot');
  verif(await page.locator('#porte-antirobot h1').innerText() === 'Vérification de sécurité', 'page anti-robot avant l\'application');
  await page.waitForSelector('#porte-antirobot', { state: 'detached' });
  await page.waitForSelector('#form-code');
  await shot('00-code-entreprise');
  await page.fill('#form-code input[name=code]', 'INCONNU'); await page.click('#form-code button[type=submit]');
  await page.waitForSelector('#erreur-code:not([hidden])');
  verif(true, 'code inconnu refusé');
  await saisirCode(page);
  await shot('01-connexion-mobile');
  await page.reload(); await page.waitForSelector('#form-connexion');
  verif(true, 'code entreprise mémorisé après rechargement');

  // Mauvais mot de passe
  await connecter('dg', 'faux-mot-de-passe');
  await page.waitForSelector('#erreur-connexion:not([hidden])');
  verif((await page.locator('#erreur-connexion').innerText()).includes('incorrect'), 'message erreur mdp');

  // Les 20 comptes se connectent
  for (const c of IDS.filter((x) => x.identifiant !== 'dev.maintenance')) { // maintenance : en ligne seulement (v0.8)
    await connecter(c.identifiant);
    await page.waitForSelector('#entete:not([hidden])', { timeout: 15000 });
    await page.waitForFunction(() => !document.querySelector('#app .chargement'));
    const t = await txt();
    verif(!t.includes('erreur est survenue'), `${c.identifiant} : erreur sur page d'accueil`);
    if (c.role === 'equipe') verif(!t.includes('FCFA') && !t.includes('budget'), `${c.identifiant} voit des montants`);
    await deconnecter();
  }

  // Direction générale : tableau de bord + validation DA-0001 (1,56 M)
  await connecter('dg'); await page.waitForSelector('.tuiles');
  await shot('02-dg-tableau-mobile');
  await page.goto(URL0 + '#/achats?filtre=en_attente'); await page.waitForSelector('[data-action="valider"]');
  await page.locator('[data-action="valider"]').first().click(); await page.waitForTimeout(400);
  await page.goto(URL0 + '#/chantier/ch_1?onglet=infos'); await page.waitForSelector('.carte-sensible');
  verif(true, 'dg voit marge');
  await page.goto(URL0 + '#/chantier/ch_1?onglet=budget'); await page.waitForSelector('[data-modifier]');
  await page.locator('[data-modifier]').first().click(); await page.waitForSelector('dialog[open]');
  await page.fill('dialog[open] input[name=montantPrevu]', '7000000'); await dlgOk(); await page.waitForTimeout(400);
  verif((await txt()).replace(/\s/g, '').includes('7000000'), 'budget modifié');
  await deconnecter();

  // Conducteur : DA-0004 (1,2 M) au-dessus de son seuil
  await connecter('conducteur.fotso'); await page.waitForSelector('.actions-rapides');
  await page.goto(URL0 + '#/achats?filtre=en_attente'); await page.waitForTimeout(400);
  verif((await txt()).includes('Au-delà de votre seuil'), 'seuil conducteur');
  await deconnecter();

  // Chef de chantier : dépense, rapport avec photo, traitement signalement
  await connecter('chef.nkoulou'); await page.waitForSelector('.actions-rapides');
  await shot('03-chef-accueil');
  await page.goto(URL0 + '#/chantier/ch_2'); await page.waitForTimeout(300);
  verif((await txt()).includes('non accessible'), 'chef bloqué sur ch_2');
  await page.goto(URL0 + '#/chantier/ch_1?onglet=infos'); await page.waitForTimeout(400);
  verif(await page.locator('.carte-sensible').count() === 0, 'chef ne voit pas marge');
  await page.goto(URL0 + '#/chantier/ch_1?onglet=depenses'); await page.waitForSelector('#form-depense');
  await page.selectOption('select[name=ligneBudgetId]', 'lb_ch_1_installation');
  await page.fill('input[name=libelle]', 'Cadenas <img src=x onerror=alert(1)>');
  await page.fill('input[name=montant]', '15000');
  await page.click('#form-depense button[type=submit]'); await page.waitForTimeout(500);
  verif((await txt()).includes('Cadenas <img'), 'texte échappé affiché tel quel');
  await page.evaluate(() => localStorage.setItem('btp_simuler_hors_ligne', '1'));
  await page.goto(URL0 + '#/rapport/nouveau'); await page.waitForSelector('#form-rapport');
  await page.click('[data-pas="1"]'); await page.click('[data-pas="1"]');
  await page.fill('textarea[name=travaux]', 'Coffrage dalle R+2');
  await page.locator('label:has(input[name=epi])').click();
  const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 2000; c.height = 1500; const g = c.getContext('2d'); g.fillStyle = '#c84'; g.fillRect(0,0,2000,1500); return c.toDataURL('image/png').split(',')[1]; });
  await page.setInputFiles('#champ-photos', { name: 'p.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await page.waitForSelector('#apercu-photos img');
  await shot('04-rapport-form');
  await page.click('#form-rapport button[type=submit]'); await page.waitForSelector('.document-imprimable');
  verif(await page.locator('.galerie img').count() === 1, 'photo rapport');
  verif((await page.locator('#badge-sync').innerText()).includes('Hors ligne'), 'badge hors ligne');
  await shot('05-rapport');
  await page.evaluate(() => localStorage.setItem('btp_simuler_hors_ligne', '0'));
  await page.goto(URL0 + '#/signalements?statut=ouvert'); await page.waitForSelector('[data-traiter]');
  await page.click('[data-traiter]'); await page.fill('dialog[open] textarea', 'Mécanicien passé'); await dlgOk(); await page.waitForTimeout(400);
  await page.goto(URL0 + '#/signalements?statut=traite'); await page.waitForTimeout(400);
  verif((await txt()).includes('Mécanicien passé'), 'signalement traité');
  await deconnecter();

  // Équipe : création d'un signalement
  await connecter('equipe.mvondo'); await page.waitForSelector('.actions-rapides');
  await shot('06-equipe-accueil');
  await page.goto(URL0 + '#/signalements?nouveau=1'); await page.waitForSelector('dialog[open]');
  await page.fill('dialog[open] input[name=titre]', 'Manque de planches'); await dlgOk(); await page.waitForTimeout(500);
  verif((await txt()).includes('Manque de planches'), 'signalement créé');
  await page.goto(URL0 + '#/achats'); await page.waitForTimeout(300);
  verif((await txt()).includes('Accès réservé'), 'équipe bloquée sur achats');
  await deconnecter();

  // Magasinier : réception avec écart
  await connecter('magasin'); await page.waitForSelector('.actions-rapides');
  await page.goto(URL0 + '#/achats?filtre=commandee'); await page.waitForSelector('[data-action="receptionner"]');
  await page.click('[data-action="receptionner"]'); await page.fill('dialog[open] input[name=quantite]', '75'); await dlgOk(); await page.waitForTimeout(800);
  await page.goto(URL0 + '#/achats?filtre=livree'); await page.waitForTimeout(400);
  verif((await txt()).includes('écart de'), 'écart réception');
  await page.goto(URL0 + '#/stocks?sortie=1'); await page.waitForSelector('dialog[open]');
  await page.selectOption('dialog[open] select[name=articleId]', 'art_ciment');
  await page.fill('dialog[open] input[name=quantite]', '99999'); await page.fill('dialog[open] input[name=motif]', 'Test'); await dlgOk();
  await page.waitForSelector('dialog[open] .dialogue-erreur:not([hidden])');
  verif(true, 'contrôle stock insuffisant');
  await page.click('dialog[open] [data-fermer]');
  await deconnecter();

  // v0.8 : le compte de maintenance exige la double authentification, donc le réseau : refusé hors ligne
  await connecter('dev.maintenance'); await page.waitForSelector('#erreur-connexion:not([hidden])');
  verif((await txt()).includes('uniquement en ligne'), 'maintenance : connexion hors ligne refusée (double authentification)');
  // Création de compte par le Directeur général
  await connecter('dg'); await page.waitForSelector('#entete:not([hidden])');
  await page.waitForTimeout(800); // l'accueil s'affiche d'abord (sinon il remplacerait l'écran demandé)
  await page.goto(URL0 + '#/comptes'); await page.waitForSelector('#btn-nouveau');
  await page.click('#btn-nouveau'); await page.waitForSelector('dialog[open]');
  await page.fill('dialog[open] input[name=nom]', 'Nouvel Ouvrier'); await page.fill('dialog[open] input[name=fonction]', 'Coffreur');
  await page.fill('dialog[open] input[name=identifiant]', 'equipe.nouveau'); await page.selectOption('dialog[open] select[name=role]', 'equipe');
  await page.locator('dialog[open] input[name=c_ch_1]').check(); await dlgOk();
  await page.waitForSelector('dialog[open] code.mdp');
  const temp = await page.locator('dialog[open] code.mdp').innerText();
  await dlgOk(); await page.waitForTimeout(400);
  await deconnecter();
  await connecter('equipe.nouveau', temp); await page.waitForSelector('#form-mdp');
  await shot('09-mdp-force');
  await page.fill('input[name=nouveau]', 'Chantier#2026ok'); await page.fill('input[name=confirmation]', 'Chantier#2026ok');
  await page.click('#form-mdp button[type=submit]'); await page.waitForSelector('.actions-rapides');
  verif(true, 'changement mdp forcé');
  await deconnecter();
  await connecter('equipe.nouveau', 'Chantier#2026ok'); await page.waitForSelector('.actions-rapides');
  verif(true, 'connexion nouveau mdp');
  await deconnecter();

  // v0.6 : une entreprise cliente (DEMO) n'accède jamais à l'espace concepteurs
  await connecter('dg'); await page.waitForSelector('#entete:not([hidden])');
  // (on attend que l'écran d'accueil soit affiché, sinon il remplace l'écran demandé juste après)
  await page.waitForTimeout(800); await page.goto(URL0 + '#/plateforme');
  const refuse = await page.waitForFunction(() => document.querySelector('#app')?.innerText.includes('Accès réservé'), null, { timeout: 5000 }).then(() => true, () => false);
  verif(refuse, 'DEMO : espace concepteurs refusé');
  await deconnecter();

  // Blocage après 5 échecs
  for (let i = 0; i < 5; i++) { await connecter('secretariat', 'Mauvais' + i); await page.waitForSelector('#erreur-connexion:not([hidden])'); }
  verif((await page.locator('#erreur-connexion').innerText()).includes('bloqué'), 'blocage après 5 échecs');

  // Vue ordinateur
  const ctx2 = await nouveauContexte({ width: 1440, height: 900 });
  const p2 = await ctx2.newPage(); preparer(p2);
  await p2.goto(URL0); await saisirCode(p2);
  await p2.screenshot({ path: '10-connexion-ordi.png' });
  await p2.fill('input[name=identifiant]', 'daf'); await p2.fill('input[name=motDePasse]', mdp('daf')); await p2.click('#btn-connexion');
  await p2.waitForSelector('.tuiles'); await p2.waitForTimeout(300);
  await p2.screenshot({ path: '11-daf-tableau-ordi.png', fullPage: true });
  await p2.goto(URL0 + '#/chantier/ch_1?onglet=budget'); await p2.waitForSelector('.ligne-budget');
  await p2.screenshot({ path: '12-budget-ordi.png', fullPage: true });
  await p2.goto(URL0 + '#/achats'); await p2.waitForSelector('.demande');
  await p2.screenshot({ path: '13-achats-ordi.png', fullPage: true });
  await p2.emulateMedia({ colorScheme: 'dark' });
  await p2.goto(URL0 + '#/tableau-de-bord'); await p2.waitForSelector('.tuiles'); await p2.waitForTimeout(300);
  await p2.screenshot({ path: '14-sombre-ordi.png' });

  // v0.11 : la vérification revient après plus de 30 minutes DÉCONNECTÉ, pas quand on est connecté
  const vieillir = (pg) => pg.evaluate(() => localStorage.setItem('btp_antirobot_activite', String(Date.now() - 31 * 60 * 1000)));
  const retour = (pg) => pg.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await vieillir(p2); await retour(p2); await p2.waitForTimeout(300);
  verif(await p2.locator('#porte-antirobot').count() === 0, 'connecté : pas de page anti-robot même après 30 min');
  await connecter('dg'); await page.waitForSelector('#entete:not([hidden])');
  await deconnecter();
  await page.waitForTimeout(300);
  verif(await page.locator('#porte-antirobot').count() === 0, 'déconnecté depuis moins de 30 min : pas de page anti-robot');
  await vieillir(page); await page.click('input[name=identifiant]').catch(() => {});
  const revenue = await page.waitForSelector('#porte-antirobot', { timeout: 3000 }).then(() => true, () => false);
  verif(revenue, 'déconnecté depuis plus de 30 min : la page anti-robot revient pour se reconnecter');
  await page.waitForSelector('#porte-antirobot', { state: 'detached' });
  await vieillir(page); await page.reload();
  verif(await page.waitForSelector('#porte-antirobot', { timeout: 3000 }).then(() => true, () => false), 'réouverture après 30 min déconnecté : page anti-robot avant l\'application');

  console.log(`\nRÉSULTAT : ${ok} vérifications réussies, ${ko} échec(s)`);
  console.log('ERREURS NAVIGATEUR :', erreurs.length ? erreurs : 'aucune');
  await b.close();
})().catch((e) => { console.error('TEST INTERROMPU', e); process.exit(1); });
