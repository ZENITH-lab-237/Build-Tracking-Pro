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
const verif = (c, m) => { if (c) ok++; else { ko++; console.log('ÉCHEC :', m); } };
(async () => {
  const b = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', permissions: ['microphone'], acceptDownloads: true });
  await ctx.route(/challenges\.cloudflare\.com/, (r) => r.fulfill({ contentType: 'application/javascript', body: require('fs').readFileSync(require('path').join(__dirname, 'faux-turnstile.js')) })); // anti-robot factice
  await ctx.route(/supabase\.co/, (route) => route.abort()); // test du MODE LOCAL : pas de serveur
  await ctx.route('https://btp.test/**', (route) => {
    let p = new URL(route.request().url()).pathname; if (p === '/') p = '/index.html';
    const f = path.join(RACINE, p);
    if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: 'nf' });
    route.fulfill({ status: 200, contentType: TYPES[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
  });
  const page = await ctx.newPage();
  const erreurs = [];
  page.on('pageerror', (e) => erreurs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('Service Worker')) erreurs.push(m.text()); });
  const txt = () => page.locator('#app').innerText();
  const connecter = async (id) => {
    await page.goto(URL0); await page.waitForSelector('#form-code, #form-connexion');
    if (await page.locator('#form-code').count()) { await page.fill('#form-code input[name=code]', 'DEMO'); await page.click('#form-code button[type=submit]'); }
    await page.waitForSelector('#form-connexion');
    await page.fill('input[name=identifiant]', id); await page.fill('input[name=motDePasse]', mdp(id)); await page.click('#btn-connexion');
    await page.waitForSelector('#entete:not([hidden])'); await page.waitForFunction(() => !document.querySelector('#app .chargement'));
  };
  const deconnecter = async () => { await page.goto(URL0 + '#/parametres'); await page.click('#btn-deconnexion'); await page.waitForSelector('#form-connexion'); };
  const destinataires = async () => {
    await page.goto(URL0 + '#/messagerie?nouveau=1'); await page.waitForSelector('dialog[open] .liste-destinataires');
    const noms = await page.locator('dialog[open] .destinataire strong').allInnerTexts();
    const refus = await page.locator('dialog[open] .non-joignables').textContent().catch(() => '');
    return { noms, refus };
  };
  const ecrireA = async (nom) => {
    await page.locator('dialog[open] .destinataire', { hasText: nom }).click();
    await page.waitForSelector('#compositeur');
  };
  const envoyerTexte = async (t) => { await page.fill('#compositeur textarea', t); await page.click('#btn-envoyer'); await page.waitForTimeout(400); };

  // 1. Chef de chantier : ne peut pas écrire au DG
  await connecter('chef.nkoulou');
  let d = await destinataires();
  verif(!d.noms.includes('Jean-Marc Ekotto'), 'chef ne voit pas le DG');
  verif(!d.noms.includes('Solange Mbida'), 'chef ne voit pas la DAF');
  verif(d.noms.includes('Brigitte Essomba'), 'chef peut écrire au secrétariat (relais)');
  verif(d.noms.includes('Samuel Tchoua'), 'chef peut écrire au directeur des travaux');
  verif(d.noms.includes('Arnaud Fotso'), 'chef peut écrire à son conducteur');
  verif(!d.noms.includes('Clarisse Abena'), 'chef ne voit pas la conductrice d\'un autre chantier');
  verif(d.refus.includes('Directeur général'), 'explication pour le DG affichée');
  await page.screenshot({ path: 'chat-01-destinataires.png' });
  await ecrireA('Arnaud Fotso');
  await envoyerTexte('Bonjour, la dalle R+2 est prête pour le coulage.');
  // Document PDF + photo
  await page.setInputFiles('#champ-fichiers', [
    { name: 'Devis ciment.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF') },
    { name: 'plan.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('docx factice')]) }, // vraie signature ZIP (v0.20)
  ]);
  await page.waitForSelector('#fil-pieces:not([hidden])');
  const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 1200; c.height = 900; const g = c.getContext('2d'); g.fillStyle = '#5c940d'; g.fillRect(0, 0, 1200, 900); return c.toDataURL('image/png').split(',')[1]; });
  await page.setInputFiles('#champ-fichiers', { name: 'photo-dalle.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await page.waitForTimeout(400);
  await page.fill('#compositeur textarea', 'Devis, plan et photo ci-joints');
  await page.click('#btn-envoyer'); await page.waitForTimeout(600);
  verif(await page.locator('.piece-doc').count() === 2, 'deux documents affichés');
  verif(await page.locator('.piece-image img').count() === 1, 'photo affichée');
  // Fichier interdit
  await page.setInputFiles('#champ-fichiers', { name: 'virus.html', mimeType: 'text/html', buffer: Buffer.from('<script>alert(1)</script>') });
  await page.waitForTimeout(300);
  verif((await page.locator('#toasts').innerText()).includes('non accepté'), 'fichier .html refusé');
  // v0.20 : un programme renommé en .pdf est refusé (contenu vérifié, pas seulement l'extension)
  await page.setInputFiles('#champ-fichiers', { name: 'facture.pdf', mimeType: 'application/pdf', buffer: Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03]) });
  await page.waitForTimeout(400);
  verif((await page.locator('#toasts').innerText()).includes('programme Windows') && await page.locator('.piece-doc').count() === 2, 'programme déguisé en .pdf refusé');
  // Message vocal (faux micro)
  await page.click('#btn-micro'); await page.waitForSelector('#enregistrement:not([hidden])');
  await page.waitForTimeout(2200);
  await page.click('#vocal-envoyer'); await page.waitForSelector('.piece-audio audio', { timeout: 8000 });
  verif(true, 'message vocal envoyé');
  // Téléchargement du PDF
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('.piece-doc', { hasText: 'Devis ciment.pdf' }).click()]);
  verif(dl.suggestedFilename() === 'Devis ciment.pdf', 'PDF téléchargeable');
  await page.screenshot({ path: 'chat-02-conversation.png' });
  // Groupe du chantier
  await page.goto(URL0 + '#/messagerie'); await page.waitForSelector('.conv');
  const convs = await page.locator('.conv strong').allInnerTexts();
  verif(convs.includes('Immeuble R+3 — Douala'), 'groupe du chantier visible');
  verif(!convs.includes('Direction'), 'chef hors du groupe Direction');
  await page.locator('.conv', { hasText: 'Immeuble R+3' }).click(); await page.waitForSelector('#compositeur');
  await envoyerTexte('Réunion de chantier demain 7 h.');
  await deconnecter();

  // 2. Ouvrier : limité à son chantier
  await connecter('equipe.mvondo');
  d = await destinataires();
  verif(d.noms.includes('Paul Nkoulou') && d.noms.includes('Arnaud Fotso'), 'ouvrier peut écrire à son chef et son conducteur');
  verif(!d.noms.includes('Brigitte Essomba') && !d.noms.includes('Jean-Marc Ekotto') && !d.noms.includes('Samuel Tchoua'), 'ouvrier ne remonte pas au-delà du conducteur');
  verif(!d.noms.includes('Aminatou Bello'), 'ouvrier ne voit pas la cheffe d\'un autre chantier');
  await page.click('dialog[open] [data-fermer]');
  await page.goto(URL0 + '#/messagerie'); await page.waitForSelector('.conv');
  verif((await txt()).includes('Réunion de chantier'), 'ouvrier reçoit le message du groupe');
  await deconnecter();

  // 3. Conducteur : non-lus puis lecture
  await connecter('conducteur.fotso');
  await page.waitForTimeout(500);
  const pastille = await page.locator('.nav-bas a[href="#/messagerie"] .pastille-menu').innerText().catch(() => '');
  verif(Number(pastille) >= 3, `pastille non lus (${pastille})`);
  await page.goto(URL0 + '#/messagerie'); await page.locator('.conv', { hasText: 'Paul Nkoulou' }).click();
  await page.waitForSelector('.piece-audio'); await page.waitForTimeout(500);
  await envoyerTexte('Bien reçu, je passe à 10 h.');
  await deconnecter();

  // 4. DG écrit à un ouvrier, l'ouvrier peut répondre
  await connecter('dg');
  d = await destinataires();
  verif(d.noms.includes('Luc Mvondo'), 'DG peut écrire à tous');
  await ecrireA('Luc Mvondo'); await envoyerTexte('Bravo à votre équipe pour la dalle.');
  await page.goto(URL0 + '#/messagerie'); await page.waitForSelector('.conv');
  const convsDg = await page.locator('.conv strong').allInnerTexts();
  verif(convsDg.includes('Direction') && !convsDg.includes('Immeuble R+3 — Douala'), 'DG : groupe Direction, pas de groupe chantier');
  await deconnecter();
  await connecter('equipe.mvondo');
  await page.goto(URL0 + '#/messagerie'); await page.locator('.conv', { hasText: 'Jean-Marc Ekotto' }).click();
  await page.waitForSelector('.bulle-texte');
  verif(await page.locator('#compositeur').count() === 1, 'ouvrier peut répondre au DG (conversation ouverte par lui)');
  await envoyerTexte('Merci Monsieur le Directeur.');
  await page.screenshot({ path: 'chat-03-reponse.png' });
  // Le chef voit Lu
  await deconnecter();
  await connecter('chef.nkoulou');
  await page.goto(URL0 + '#/messagerie'); await page.locator('.conv', { hasText: 'Arnaud Fotso' }).click();
  await page.waitForSelector('.bulle'); await page.waitForTimeout(300);
  verif((await txt()).includes('Lu'), 'accusé de lecture');
  const fond = await page.locator('#fil').evaluate((e) => getComputedStyle(e).backgroundImage);
  verif(fond.includes('svg') , 'fond au nom de l\'entreprise');

  // Vue ordinateur
  const p2 = await ctx.newPage(); await p2.setViewportSize({ width: 1440, height: 900 });
  await p2.goto(URL0 + '#/messagerie'); await p2.waitForSelector('.conv'); await p2.locator('.conv', { hasText: 'Arnaud Fotso' }).click();
  await p2.waitForSelector('.bulle'); await p2.waitForTimeout(400);
  await p2.screenshot({ path: 'chat-04-ordinateur.png' });

  console.log(`\nRÉSULTAT : ${ok} réussies, ${ko} échec(s)`);
  console.log('ERREURS :', erreurs.length ? erreurs : 'aucune');
  await b.close();
})().catch((e) => { console.error('INTERROMPU', e); process.exit(1); });
