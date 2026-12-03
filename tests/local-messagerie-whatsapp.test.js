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
  const envoyerTexte = async (t) => { await page.fill('#compositeur textarea', t); await page.click('#btn-envoyer'); await page.waitForTimeout(400); };
  // La bulle dont le TEXTE contient t (pas une réponse qui le cite)
  const bulle = (t) => page.locator('.bulle-ligne').filter({ has: page.locator('.bulle-texte', { hasText: t }) }).last();
  const menu = async (t) => { await bulle(t).locator('.bulle').hover(); await bulle(t).locator('[data-options]').click(); await page.waitForSelector('dialog[open] .menu-message'); };
  const choisir = async (libelle) => { await page.locator('dialog[open] .menu-action', { hasText: libelle }).first().click(); await page.waitForTimeout(350); };
  const actions = async () => page.locator('dialog[open] .menu-action').allInnerTexts();

  // ---------- 1. Chef de chantier écrit à son conducteur ----------
  await connecter('chef.nkoulou');
  await page.goto(URL0 + '#/messagerie?nouveau=1'); await page.waitForSelector('dialog[open] .liste-destinataires');
  await page.locator('dialog[open] .destinataire', { hasText: 'Arnaud Fotso' }).click(); await page.waitForSelector('#compositeur');
  await envoyerTexte('Livraison du ciment prévue à 9 h.');
  await envoyerTexte('Message à corriger : 12 sacs');
  await envoyerTexte('Message à effacer pour tous');
  await envoyerTexte('Message à masquer chez moi');
  verif(await page.locator('.bulle-etat .coches').count() >= 4, 'coches affichées sur mes messages');

  // Menu : actions d'un message récent à moi
  await menu('Message à corriger');
  const a1 = await actions();
  ['Répondre', 'Copier', 'Transférer', 'Important', 'Épingler', 'Modifier', 'Infos', 'Supprimer pour moi', 'Supprimer pour tous']
    .forEach((x) => verif(a1.some((y) => y.includes(x)), `menu : « ${x} »`));
  verif(await page.locator('dialog[open] .reaction-choix').count() === 8, 'menu : 8 réactions');
  await page.screenshot({ path: 'wa-01-menu.png' });
  // Modifier
  await choisir('Modifier');
  await page.waitForSelector('dialog[open] textarea[name=texte]');
  await page.fill('dialog[open] textarea[name=texte]', 'Message corrigé : 15 sacs');
  await page.click('dialog[open] [type=submit]'); await page.waitForTimeout(500);
  verif(await bulle('Message corrigé : 15 sacs').locator('.bulle-modifie').count() === 1, 'modifié : mention « modifié »');
  verif(await page.locator('.bulle-texte', { hasText: '12 sacs' }).count() === 0, 'modifié : ancien texte remplacé');

  // Réagir
  await menu('Livraison du ciment');
  await page.locator('dialog[open] .reaction-choix', { hasText: '👍' }).click(); await page.waitForTimeout(400);
  verif(await bulle('Livraison du ciment').locator('.reaction.mienne', { hasText: '👍' }).count() === 1, 'réaction 👍 affichée');
  await bulle('Livraison du ciment').locator('.reaction', { hasText: '👍' }).click(); await page.waitForTimeout(400);
  verif(await bulle('Livraison du ciment').locator('.reaction').count() === 0, 'toucher sa réaction la retire');
  await menu('Livraison du ciment');
  await page.locator('dialog[open] .reaction-choix', { hasText: '🙏' }).click(); await page.waitForTimeout(300);

  // Répondre (citation)
  await menu('Livraison du ciment');
  await choisir('Répondre');
  verif(await page.locator('#fil-reponse:not([hidden])').count() === 1, 'barre de réponse affichée');
  await envoyerTexte('Précision : camion de 20 t.');
  verif(await bulle('Précision : camion de 20 t.').locator('.bulle-citation', { hasText: 'Livraison du ciment' }).count() === 1, 'réponse : message cité');
  verif(await page.locator('#fil-reponse[hidden]').count() === 1, 'barre de réponse refermée après envoi');

  // Épingler + important
  await menu('Livraison du ciment'); await choisir('Épingler');
  verif(await page.locator('#fil-epingles:not([hidden])', { hasText: 'Livraison du ciment' }).count() === 1, 'barre « Épinglé »');
  await menu('Précision : camion'); await choisir('Important');
  verif(await bulle('Précision : camion').locator('.bulle-important').count() === 1, 'étoile « important »');

  // Supprimer pour tous
  await menu('Message à effacer pour tous'); await choisir('Supprimer pour tous');
  await page.click('dialog[open] [type=submit]'); await page.waitForTimeout(500);
  verif(await page.locator('.bulle-supprime', { hasText: 'Vous avez supprimé ce message' }).count() === 1, 'supprimé pour tous : mention');
  verif(await page.locator('.bulle-texte', { hasText: 'Message à effacer pour tous' }).count() === 0, 'supprimé pour tous : texte effacé');

  // Supprimer pour moi
  await menu('Message à masquer chez moi'); await choisir('Supprimer pour moi');
  await page.click('dialog[open] [type=submit]'); await page.waitForTimeout(400);
  verif(await page.locator('.bulle-texte', { hasText: 'Message à masquer chez moi' }).count() === 0, 'supprimé pour moi : disparu');
  await page.reload(); await page.waitForSelector('#compositeur'); await page.waitForTimeout(400);
  verif(await page.locator('.bulle-texte', { hasText: 'Message à masquer chez moi' }).count() === 0, 'supprimé pour moi : reste masqué après rechargement');
  verif(await page.locator('.bulle-important').count() === 1, 'important : gardé après rechargement');

  // Recherche dans la conversation
  await page.click('#btn-chercher-fil');
  await page.fill('#champ-chercher-fil', 'camion'); await page.waitForTimeout(300);
  verif((await page.locator('#resultats-fil').innerText()).includes('1 résultat'), 'recherche : 1 résultat');
  verif(await page.locator('.bulle-trouvee').count() === 1, 'recherche : message surligné');
  await page.click('#btn-chercher-fil');

  // Transférer vers le groupe du chantier
  await menu('Précision : camion'); await choisir('Transférer');
  await page.waitForSelector('dialog[open] .liste-transfert');
  await page.locator('dialog[open] .case', { hasText: 'Immeuble R+3' }).locator('input').check();
  await page.click('dialog[open] [type=submit]'); await page.waitForTimeout(700);
  await page.goto(URL0 + '#/messagerie'); await page.locator('.conv', { hasText: 'Immeuble R+3' }).click(); await page.waitForSelector('#compositeur');
  verif(await bulle('Précision : camion').locator('.bulle-transfere').count() === 1, 'transféré : mention « Transféré »');
  await page.screenshot({ path: 'wa-02-transfert.png' });
  await deconnecter();

  // ---------- 2. Le conducteur voit tout cela ----------
  await connecter('conducteur.fotso');
  await page.goto(URL0 + '#/messagerie'); await page.locator('.conv', { hasText: 'Paul Nkoulou' }).click(); await page.waitForSelector('#compositeur'); await page.waitForTimeout(400);
  verif(await page.locator('.bulle-supprime', { hasText: 'Ce message a été supprimé' }).count() === 1, 'destinataire : « Ce message a été supprimé »');
  verif(await page.locator('.bulle-texte', { hasText: 'Message à masquer chez moi' }).count() === 1, 'destinataire : « supprimé pour moi » ne le touche pas');
  verif(await bulle('Message corrigé').locator('.bulle-modifie').count() === 1, 'destinataire : texte modifié');
  verif(await page.locator('#fil-epingles:not([hidden])').count() === 1, 'destinataire : épinglé visible');
  verif(await bulle('Livraison du ciment').locator('.reaction', { hasText: '🙏' }).count() === 1, 'destinataire : voit la réaction');
  // Pas de Modifier / Supprimer pour tous sur le message d'un autre
  await menu('Livraison du ciment');
  const a2 = await actions();
  verif(!a2.some((y) => y.includes('Modifier')) && !a2.some((y) => y.includes('Supprimer pour tous')), 'message d\'un autre : ni modifier ni supprimer pour tous');
  verif(!a2.some((y) => y.includes('Infos')), 'message d\'un autre : pas d\'infos de lecture');
  await page.click('dialog[open] [data-fermer]');
  // Clic sur la citation : va au message cité
  await bulle('Précision').locator('.bulle-citation').click(); await page.waitForTimeout(300);
  verif(await page.locator('.bulle-eclair').count() === 1, 'citation : remonte au message cité');
  await envoyerTexte('Ok, merci.');
  await deconnecter();

  // ---------- 3. Le chef voit « Lu » (✓✓ bleu) et les infos ----------
  await connecter('chef.nkoulou');
  await page.goto(URL0 + '#/messagerie'); await page.locator('.conv', { hasText: 'Arnaud Fotso' }).click(); await page.waitForSelector('#compositeur'); await page.waitForTimeout(300);
  verif(await bulle('Livraison du ciment').locator('.coches.lu').count() === 1, '✓✓ bleu : lu');
  await menu('Livraison du ciment'); await choisir('Infos');
  verif((await page.locator('dialog[open]').innerText()).includes('Arnaud Fotso'), 'infos : lu par Arnaud Fotso');
  await page.screenshot({ path: 'wa-03-infos.png' });
  await page.click('dialog[open] [type=submit]');
  // Délai de modification dépassé : le menu ne propose plus « Modifier »
  await page.evaluate(async () => {
    const store = await import('./js/store.js');
    const m = (await store.lister('messages', (x) => x.texte === 'Message corrigé : 15 sacs'))[0];
    await store.enregistrer('messages', { ...m, envoyeLe: new Date(Date.now() - 3 * 86400e3).toISOString() }, '', { tracer: false });
  });
  await page.reload(); await page.waitForSelector('#compositeur'); await page.waitForTimeout(300);
  await menu('Message corrigé');
  const a3 = await actions();
  verif(!a3.some((y) => y.includes('Modifier')) && !a3.some((y) => y.includes('Supprimer pour tous')), 'après 48 h : ni modifier ni supprimer pour tous');
  await page.click('dialog[open] [data-fermer]');
  // Contrôle par la couche données aussi (pas seulement le menu)
  const refus = await page.evaluate(async () => {
    const msg = await import('./js/messagerie.js'); const auth = await import('./js/auth.js'); const store = await import('./js/store.js');
    const m = (await store.lister('messages', (x) => x.texte === 'Message corrigé : 15 sacs'))[0];
    try { await msg.modifier(m, 'tentative', auth.utilisateurCourant()); return 'accepté'; } catch (e) { return e.message; }
  });
  verif(refus.includes('15 minutes'), `modification hors délai refusée (${refus})`);

  // ---------- 4. Chiffrement : fichiers (AES-GCM) — altération détectée ----------
  const crypto1 = await page.evaluate(async () => {
    const e2e = await import('./js/e2e.js');
    const cle = await e2e.nouvelleCle();
    const { blob, iv } = await e2e.chiffrerFichier(new Blob(['Plan confidentiel R+3']), cle);
    const clair = await (await e2e.dechiffrerFichier(await blob.arrayBuffer(), cle, iv, 'text/plain')).text();
    const octets = new Uint8Array(await blob.arrayBuffer()); octets[3] ^= 1;
    let altere = 'non détecté';
    try { await e2e.dechiffrerFichier(octets.buffer, cle, iv, 'text/plain'); } catch { altere = 'détecté'; }
    const autre = await e2e.nouvelleCle();
    let mauvaiseCle = 'lu';
    try { await e2e.dechiffrerFichier(await blob.arrayBuffer(), autre, iv, 'text/plain'); } catch { mauvaiseCle = 'refusé'; }
    const brut = await blob.text();
    return { clair, altere, mauvaiseCle, contientClair: brut.includes('confidentiel'), type: blob.type };
  });
  verif(crypto1.clair === 'Plan confidentiel R+3', 'fichier chiffré puis déchiffré');
  verif(!crypto1.contientClair && crypto1.type === 'application/octet-stream', 'fichier chiffré : contenu illisible, type opaque');
  verif(crypto1.altere === 'détecté', 'fichier altéré : détecté');
  verif(crypto1.mauvaiseCle === 'refusé', 'mauvaise clé : refusé');
  await deconnecter();

  console.log(`\nRÉSULTAT : ${ok} réussies, ${ko} échec(s)`);
  const vraies = erreurs.filter((e) => !e.includes('ERR_FAILED'));
  console.log('ERREURS NAVIGATEUR :', vraies.length ? vraies : 'aucune');
  await b.close();
  process.exit(ko || vraies.length ? 1 : 0);
})();
