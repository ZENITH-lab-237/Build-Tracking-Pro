// Test de bout en bout : modules métier sur le serveur (audit A2), entreprise DEMO, VRAI serveur
const { chromium } = require('playwright');
// Les captures d'écran vont dans tests/captures/ (ignoré par git)
require('fs').mkdirSync(require('path').join(__dirname, 'captures'), { recursive: true });
process.chdir(require('path').join(__dirname, 'captures'));
const fs = require('fs'), path = require('path');
const RACINE = require('path').resolve(__dirname, '..'); // racine du dépôt
const IDS = JSON.parse(fs.readFileSync(RACINE + '/prive/identifiants-demo.json', 'utf8')).comptes;
const mdp = (id) => IDS.find((c) => c.identifiant === id).motDePasse;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const URL0 = 'https://btp.test/';
let ok = 0, ko = 0;
const verif = (c, m) => { if (c) { ok++; console.log('ok   ', m); } else { ko++; console.log('ÉCHEC', m); } };

(async () => {
  const b = await chromium.launch({ proxy: { server: process.env.HTTPS_PROXY } });
  const erreurs = [];
  const telephone = async (nom) => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    await ctx.route(/challenges\.cloudflare\.com/, (r) => r.fulfill({ contentType: 'application/javascript', body: require('fs').readFileSync(require('path').join(__dirname, 'faux-turnstile.js')) })); // anti-robot factice
    await ctx.route('https://btp.test/**', (route) => {
      let p = new URL(route.request().url()).pathname; if (p === '/') p = '/index.html';
      const f = path.join(RACINE, p);
      if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: 'nf' });
      route.fulfill({ status: 200, contentType: TYPES[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
    });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => erreurs.push(`${nom} PAGEERROR ${e.message}`));
    return page;
  };
  const connecter = async (page, id) => {
    await page.goto(URL0); await page.waitForSelector('#form-code, #form-connexion');
    if (await page.locator('#form-code input[name=code]').count()) { await page.fill('#form-code input[name=code]', 'DEMO'); await page.click('#form-code button[type=submit]'); }
    await page.waitForSelector('#form-connexion', { timeout: 15000 });
    await page.fill('input[name=identifiant]', id); await page.fill('input[name=motDePasse]', mdp(id)); await page.click('#btn-connexion');
    await page.waitForSelector('#entete:not([hidden])', { timeout: 25000 });
  };
  const attendreSynchro = (page) => page.waitForFunction(() => document.querySelector('#badge-sync')?.innerText.includes('Synchronisé'), null, { timeout: 40000 });
  const local = (page, collection) => page.evaluate(async (c) => (await import('./js/store.js')).lister(c), collection);
  const rpc = (page, nom, args) => page.evaluate(async ([n, a]) => {
    const { data, error } = await (await import('./js/serveur.js')).sb().rpc(n, a);
    return { data, erreur: error?.message || '' };
  }, [nom, args]);

  /* ---------- 1. DG : première copie des données de son téléphone vers le serveur ---------- */
  const A = await telephone('A');
  await connecter(A, 'dg');
  await attendreSynchro(A).catch(() => {});
  const nb = await rpc(A, 'nombre_documents', {});
  verif(Number(nb.data) > 20, `DG : données copiées sur le serveur (${nb.data} documents)`);

  /* ---------- 2. Chef de chantier (ch_1) sur un téléphone neuf : il reçoit SEULEMENT ce qu'il peut voir ---------- */
  const B = await telephone('B');
  await connecter(B, 'chef.nkoulou');
  await attendreSynchro(B).catch(() => {});
  const chantiersB = await local(B, 'chantiers');
  verif(chantiersB.length === 1 && chantiersB[0].id === 'ch_1', `chef : un seul chantier sur son téléphone (${chantiersB.map((c) => c.id)})`);
  verif((await local(B, 'marges')).length === 0, 'chef : aucune marge sur son téléphone');
  const margesServeur = await B.evaluate(async () => (await (await import('./js/serveur.js')).sb().from('documents').select('id').eq('collection', 'marges')).data?.length);
  verif(margesServeur === 0, 'serveur : marges invisibles pour le chef même en interrogeant le serveur');

  /* ---------- 3. Règles métier vérifiées par le SERVEUR ---------- */
  const demande = (await local(B, 'demandesAchat')).find((d) => d.statut === 'en_attente');
  if (demande) {
    const r = await rpc(B, 'enregistrer_document', { p_collection: 'demandesAchat', p_id: demande.id, p_donnees: { ...demande, statut: 'validee' }, p_version_base: demande._version });
    verif(r.erreur.includes('Validation réservée'), `serveur : un chef ne peut pas valider un achat (${r.erreur})`);
  } else verif(false, 'aucune demande en attente pour le test');
  const ligne = (await local(B, 'lignesBudget'))[0];
  const rb = await rpc(B, 'enregistrer_document', { p_collection: 'lignesBudget', p_id: ligne.id, p_donnees: { ...ligne, montantPrevu: 1 }, p_version_base: ligne._version });
  verif(rb.erreur.includes('budget non autorisée'), 'serveur : un chef ne peut pas modifier le budget');
  const rc = await rpc(B, 'enregistrer_document', { p_collection: 'rapports', p_id: 'rap_pirate', p_donnees: { id: 'rap_pirate', chantierId: 'ch_2', date: '2026-01-01' } });
  verif(rc.erreur.includes('Chantier non accessible'), 'serveur : rapport refusé sur un chantier dont il n\'est pas membre');

  /* ---------- 4. Modification refusée faite DANS l'application : annulée et signalée ---------- */
  await B.evaluate(async (l) => (await import('./js/store.js')).enregistrer('lignesBudget', { ...l, montantPrevu: 42 }, 'test'), ligne);
  await B.waitForFunction(() => document.body.innerText.includes('refusée'), null, { timeout: 20000 })
    .then(() => verif(true, 'refus signalé à la personne')).catch(() => verif(false, 'message de refus'));
  await B.waitForTimeout(1500);
  const restauree = (await local(B, 'lignesBudget')).find((x) => x.id === ligne.id);
  verif(restauree.montantPrevu === ligne.montantPrevu, 'modification refusée annulée sur le téléphone');

  /* ---------- 5. Le chef fait un rapport journalier : il arrive chez le DG en temps réel ---------- */
  const idRapport = await B.evaluate(async () => {
    const store = await import('./js/store.js');
    const r = await store.enregistrer('rapports', { chantierId: 'ch_1', date: new Date().toISOString().slice(0, 10), meteo: 'soleil', effectif: 12,
      travaux: 'Coulage dalle R+1 (test synchro)', problemes: '', photos: [] }, 'Rapport test');
    return r.id;
  });
  await attendreSynchro(B);
  await A.waitForFunction(async (id) => (await (await import('./js/store.js')).lister('rapports')).some((r) => r.id === id), idRapport, { timeout: 30000, polling: 1000 })
    .then(() => verif(true, 'DG : rapport du chef reçu automatiquement')).catch(() => verif(false, 'rapport reçu par le DG'));

  /* ---------- 6. Conflit : version de base dépassée -> signalé, gardée, ancienne dans le journal ---------- */
  const ch = (await local(A, 'chantiers')).find((c) => c.id === 'ch_1');
  const conflit = await rpc(A, 'enregistrer_document', { p_collection: 'chantiers', p_id: 'ch_1', p_donnees: { ...ch, avancement: (ch.avancement || 0) + 1 }, p_version_base: 0 });
  verif(conflit.data?.conflit === true, 'conflit détecté par le serveur');

  /* ---------- 7. Journal d'audit (DG) ---------- */
  await A.goto(URL0 + '#/historique'); await A.waitForSelector('.journal-securite', { timeout: 15000 });
  const j = await A.locator('.journal-securite').innerText();
  verif(j.includes('rapports.creation') || j.includes('rapport'), 'journal du serveur : création du rapport tracée');

  /* ---------- 8. Déconnexion : les données quittent le téléphone ---------- */
  await B.goto(URL0 + '#/parametres'); await B.waitForSelector('#btn-deconnexion'); await B.click('#btn-deconnexion');
  await B.waitForSelector('#form-connexion, #form-code', { timeout: 20000 });
  // (DEMO recharge ses données d'exemple à la réouverture : on vérifie que le rapport du test a disparu)
  await B.waitForTimeout(1500);
  const reste = await B.evaluate(async (id) => (await (await import('./js/store.js')).lister('rapports')).some((r) => r.id === id), idRapport);
  verif(!reste, 'déconnexion : le rapport saisi a quitté le téléphone du chef');
  const curseur = await B.evaluate(() => localStorage.getItem('btp_curseur_sync_DEMO'));
  verif(!curseur, 'déconnexion : état de synchronisation oublié');

  console.log(`\nRÉSULTAT : ${ok} réussies, ${ko} échec(s)`);
  console.log('ERREURS :', erreurs.length ? erreurs.slice(0, 10) : 'aucune');
  await b.close();
})().catch((e) => { console.error('INTERROMPU', e.message.slice(0, 400)); process.exit(1); });
