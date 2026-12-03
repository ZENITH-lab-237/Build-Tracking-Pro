// Test de bout en bout des corrections de l'audit (lot 1 + double authentification au choix), sur le VRAI serveur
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
    page.on('dialog', (d) => d.accept());
    return page;
  };
  const connecter = async (page, id, code, motDePasse, attente = '#entete:not([hidden]), #form-mdp, .double-auth') => {
    await page.goto(URL0); await page.waitForSelector('#form-code, #form-connexion');
    if (await page.locator('#form-code input[name=code]').count()) { await page.fill('#form-code input[name=code]', code); await page.click('#form-code button[type=submit]'); }
    await page.waitForSelector('#form-connexion', { timeout: 15000 });
    await page.fill('input[name=identifiant]', id); await page.fill('input[name=motDePasse]', motDePasse); await page.click('#btn-connexion');
    await page.waitForSelector(attente, { timeout: 25000 });
  };
  /** Saisit le code TOTP (le proxy du bac à sable change parfois d'adresse IP : on ressaisit) */
  const saisirCode = async (page, secret, attente) => {
    for (let i = 0; i < 8; i++) {
      await page.fill('input[name=code]', totp(secret));
      const r = await Promise.race([page.waitForSelector(attente, { timeout: 25000 }).then(() => 'ok'),
        page.waitForFunction(() => document.querySelector('#erreur-code:not([hidden])'), null, { timeout: 25000 }).then(() => 'err')]).catch(() => 'ko');
      if (r !== 'err') break;
      await page.evaluate(() => { document.querySelector('#erreur-code').hidden = true; });
      await page.waitForTimeout(1500);
    }
    await page.waitForSelector(attente, { timeout: 10000 });
  };
  const rpc = (page, nom, args) => page.evaluate(async ([n, a]) => {
    const { sb } = await import('./js/serveur.js');
    const { data, error } = await sb().rpc(n, a);
    return { data, erreur: error?.message || '' };
  }, [nom, args]);

  /* ---------- A11 : l'écran du code ne donne plus la raison sociale ---------- */
  const X = await telephone('X');
  await X.goto(URL0); await X.waitForSelector('#form-code');
  const ex = await X.evaluate(async () => {
    const s = await import('./js/serveur.js');
    const direct = await s.sb('DEMO').rpc('entreprise_existe', { p_code: 'DEMO' });
    return { e: await s.entrepriseExiste('DEMO'), directRefuse: Boolean(direct.error) };
  });
  verif(ex.e?.sigle && !('raison_sociale' in (ex.e || {})), 'A11 : code entreprise sans raison sociale (fonction « code-entreprise »)');
  verif(ex.directRefuse, 'v0.10 : la fonction SQL entreprise_existe n\'est plus appelable directement (anti-robot)');

  /* ---------- Présence privée : refusée sans connexion ---------- */
  const presence = await X.evaluate(async () => {
    const { sb } = await import('./js/serveur.js');
    return new Promise((res) => {
      const c = sb().channel('presence-DEMO', { config: { private: true } });
      const t = setTimeout(() => res('délai'), 10000);
      c.subscribe((etat) => { if (etat !== 'SUBSCRIBED' && etat !== 'CHANNEL_ERROR') return; clearTimeout(t); res(etat); });
    });
  });
  verif(presence !== 'SUBSCRIBED', `présence : canal refusé sans connexion (${presence})`);

  /* ---------- Concepteur KNH : double authentification, création sans mot de passe partagé ---------- */
  const D = await telephone('D');
  await connecter(D, 'knh', CONC.code, mdpC('knh'), '.double-auth');
  const secretKnh = (await D.locator('#secret-mfa').textContent()).replace(/\s/g, '');
  await saisirCode(D, secretKnh, '.liste-groupes');
  verif(true, 'concepteur KNH connecté avec double authentification');
  await D.click('#btn-nouvelle');
  verif(await D.locator('dialog[open] input[name=motDePasseConcepteur]').count() === 0, 'A1 : plus de mot de passe de concepteur demandé');
  await D.fill('dialog[open] input[name=code]', CODE_TEST); await D.fill('dialog[open] input[name=raisonSociale]', 'Test Audit');
  await D.fill('dialog[open] input[name=sigle]', 'TA');
  await D.click('dialog[open] button[type=submit]'); await D.waitForSelector('dialog[open] code.mdp', { timeout: 30000 });
  const mdpDg = await D.locator('dialog[open] code.mdp').innerText();
  await D.click('dialog[open] button[type=submit]');
  const comptesTest = await D.evaluate(async (code) => (await (await import('./js/serveur.js')).sb().from('profils').select('identifiant').eq('entreprise_code', code)).data, CODE_TEST);
  verif(Array.isArray(comptesTest) && comptesTest.length === 0, 'A1 : sans accès support, le concepteur ne voit AUCUN compte de l\'entreprise');
  // Demande d'accès support
  await D.waitForSelector(`[data-code="${CODE_TEST}"] [data-gerer]`);
  await D.click(`[data-code="${CODE_TEST}"] [data-gerer]`);
  await D.click('dialog[open] [data-act="demande-support"]');
  await D.fill('dialog[open] input[name=motif]', 'Test de l\'audit : vérifier les comptes');
  await D.click('dialog[open] button[type=submit]');
  await D.waitForTimeout(2000);

  /* ---------- DG de l'entreprise : premier mot de passe, contrôle serveur A14, accord du support ---------- */
  const E = await telephone('E');
  await connecter(E, 'dg', CODE_TEST, mdpDg);
  await E.waitForSelector('#form-mdp', { timeout: 15000 });
  const a14 = await rpc(E, 'mot_de_passe_choisi', {});
  verif(a14.erreur.includes('pas été changé'), 'A14 : le serveur refuse si le mot de passe temporaire n\'a pas changé');
  await E.fill('input[name=nouveau]', 'Audit#Test2026x'); await E.fill('input[name=confirmation]', 'Audit#Test2026x');
  await E.click('#form-mdp button[type=submit]'); await E.waitForSelector('#entete:not([hidden])');
  await E.waitForTimeout(2500);
  await E.goto(URL0 + '#/comptes'); await E.waitForSelector('[data-decision="oui"]', { timeout: 20000 })
    .then(() => verif(true, 'DG : voit la demande d\'accès support')).catch(() => verif(false, 'demande visible chez le DG'));
  await E.screenshot({ path: 'v08-dg-support.png', fullPage: true });
  await E.click('[data-decision="oui"]');
  await E.waitForSelector('[data-retirer]', { timeout: 15000 });
  verif(true, 'DG : accès accordé');

  /* ---------- Concepteur : ouvre le support et réinitialise un mot de passe ---------- */
  await D.reload(); await D.waitForSelector(`[data-code="${CODE_TEST}"] [data-gerer]`, { timeout: 20000 });
  await D.click(`[data-code="${CODE_TEST}"] [data-gerer]`);
  await D.click('dialog[open] [data-act="support"]');
  await D.waitForSelector('dialog[open] [data-reinit]', { timeout: 15000 });
  verif((await D.locator('dialog[open]').innerText()).includes('dg'), 'support : comptes de l\'entreprise visibles pendant l\'accès');
  await D.screenshot({ path: 'v08-support.png' });
  await D.click('dialog[open] [data-reinit]');
  await D.click('dialog[open] button[type=submit]'); // confirmer
  await D.waitForSelector('dialog[open] code.mdp', { timeout: 20000 })
    .then(() => verif(true, 'support : mot de passe temporaire généré')).catch(() => verif(false, 'reinit par support'));
  const nouveauMdpDg = await D.locator('dialog[open] code.mdp').innerText().catch(() => '');
  await D.click('dialog[open] button[type=submit]').catch(() => {});

  /* ---------- Journal d'audit côté DG ---------- */
  await E.goto(URL0 + '#/historique'); await E.waitForSelector('.journal-securite', { timeout: 15000 });
  const journal = await E.locator('.journal-securite').innerText();
  verif(journal.includes('Accès support accordé') && journal.includes('par le support'), 'A7 : journal du serveur (accès accordé + réinitialisation)');
  await E.screenshot({ path: 'v08-journal.png', fullPage: true });

  /* ---------- Double authentification AU CHOIX : le DG l'active dans « Mon compte » ---------- */
  // Le DG doit d'abord se reconnecter avec le nouveau mot de passe temporaire donné par le support
  const F = await telephone('F');
  await connecter(F, 'dg', CODE_TEST, nouveauMdpDg);
  await F.waitForSelector('#form-mdp'); await F.fill('input[name=nouveau]', 'Audit#Test2027y'); await F.fill('input[name=confirmation]', 'Audit#Test2027y');
  await F.click('#form-mdp button[type=submit]'); await F.waitForSelector('#entete:not([hidden])'); await F.waitForTimeout(2500);
  /* ---------- A13 : fausse pièce « appel » refusée ---------- */
  await F.goto(URL0 + '#/messagerie'); await F.waitForSelector('.conv', { timeout: 20000 }); // crée les groupes
  const faux = await F.evaluate(async (code) => {
    const { sb } = await import('./js/serveur.js');
    const { data: convs } = await sb().rpc('mes_conversations');
    const conv = convs?.[0];
    if (!conv) return 'pas de conversation';
    const { data: { user } } = await sb().auth.getUser();
    const { error } = await sb().from('messages').insert({ conversation_id: conv.id, entreprise_code: code, auteur_id: user.id, texte: '', pieces: [{ genre: 'appel', statut: 'manque', nom: 'Faux' }] });
    return error?.message || 'accepté';
  }, CODE_TEST);
  verif(faux.includes('invalide'), `A13 : fausse pièce « appel » refusée (${faux})`);

  await F.goto(URL0 + '#/parametres'); await F.waitForSelector('#btn-mfa-on', { timeout: 15000 });
  await F.click('#btn-mfa-on'); await F.waitForSelector('.double-auth');
  const secretDg = (await F.locator('#secret-mfa').textContent()).replace(/\s/g, '');
  await saisirCode(F, secretDg, '#btn-mfa-off');
  verif(true, 'DG : double authentification activée volontairement');
  await F.screenshot({ path: 'v08-mon-compte.png', fullPage: true });
  // Nouvelle connexion sur un autre téléphone : le code est demandé, et le serveur ne donne rien sans lui
  const G = await telephone('G');
  await connecter(G, 'dg', CODE_TEST, 'Audit#Test2027y', '.double-auth');
  verif(true, 'DG : code demandé à la connexion suivante');
  const sansCode = await rpc(G, 'mes_conversations', {});
  verif(Array.isArray(sansCode.data) && sansCode.data.length === 0, 'serveur : aucune conversation sans le code (aal1)');
  await saisirCode(G, secretDg, '#entete:not([hidden])');
  await G.waitForTimeout(1500);
  const avecCode = await rpc(G, 'mes_conversations', {});
  verif((avecCode.data || []).length > 0, 'serveur : conversations visibles après le code');

  /* ---------- Compte de maintenance DEMO : double authentification obligatoire ---------- */
  const M = await telephone('M');
  await connecter(M, 'dev.maintenance', 'DEMO', mdp('dev.maintenance'), '.double-auth, #entete:not([hidden])');
  verif(await M.locator('.double-auth').count() === 1, 'maintenance : double authentification obligatoire');

  console.log(`\nRÉSULTAT : ${ok} réussies, ${ko} échec(s)`);
  console.log('ERREURS :', erreurs.length ? erreurs.slice(0, 10) : 'aucune');
  console.log('CODE_TEST', CODE_TEST);
  await b.close();
})().catch((e) => { console.error('INTERROMPU', e.message.slice(0, 300)); console.log('CODE_TEST', CODE_TEST); process.exit(1); });
