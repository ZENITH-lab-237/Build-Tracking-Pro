const { chromium } = require('playwright');
// Les captures d'écran vont dans tests/captures/ (ignoré par git)
require('fs').mkdirSync(require('path').join(__dirname, 'captures'), { recursive: true });
process.chdir(require('path').join(__dirname, 'captures'));
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const RACINE = require('path').resolve(__dirname, '..'); // racine du dépôt
const IDS = JSON.parse(fs.readFileSync(RACINE + '/prive/identifiants-demo.json', 'utf8')).comptes;
const mdp = (id) => IDS.find((c) => c.identifiant === id).motDePasse;
const TYPES = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.webmanifest':'application/manifest+json', '.svg':'image/svg+xml', '.png':'image/png', '.woff2':'font/woff2' };
const URL0 = 'https://btp.test/';
let ok = 0, ko = 0;
const verif = (c, m) => { if (c) ok++; else { ko++; console.log('ÉCHEC :', m); } };
/*
 * Messagerie v0.19 « comme WhatsApp » sur le serveur de DÉMONSTRATION, avec deux téléphones :
 *   A = chef.nkoulou, B = conducteur.fotso, A2 = second appareil du chef.
 * Vérifie le chiffrement de bout en bout (le serveur ne stocke que de l'illisible), le temps réel
 * des réactions / modifications / suppressions, les coches et les refus du serveur.
 */
(async () => {
  const b = await chromium.launch({ proxy: { server: process.env.HTTPS_PROXY } });
  const erreurs = [];
  const telephone = async (nom) => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', acceptDownloads: true });
    await ctx.route(/challenges\.cloudflare\.com/, (r) => r.fulfill({ contentType: 'application/javascript', body: fs.readFileSync(path.join(__dirname, 'faux-turnstile.js')) }));
    await ctx.route('https://btp.test/**', (route) => {
      let p = new URL(route.request().url()).pathname; if (p === '/') p = '/index.html';
      const f = path.join(RACINE, p);
      if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: 'nf' });
      route.fulfill({ status: 200, contentType: TYPES[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
    });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => erreurs.push(`${nom} PAGEERROR ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error' && !/Service Worker|ERR_FAILED|status of 4\d\d/.test(m.text())) erreurs.push(`${nom} ${m.text()}`); });
    return page;
  };
  const connecter = async (page, id) => {
    await page.goto(URL0); await page.waitForSelector('#form-code, #form-connexion');
    if (await page.locator('#form-code').count()) { await page.fill('#form-code input[name=code]', 'DEMO'); await page.click('#form-code button[type=submit]'); }
    await page.waitForSelector('#form-connexion', { timeout: 15000 });
    await page.fill('input[name=identifiant]', id); await page.fill('input[name=motDePasse]', mdp(id)); await page.click('#btn-connexion');
    await page.waitForSelector('#entete:not([hidden])', { timeout: 20000 });
    await page.goto(URL0 + '#/messagerie');
    await page.waitForFunction(() => document.querySelector('.mode-messagerie.en-ligne'), null, { timeout: 20000 });
  };
  const ouvrir = async (page, nom) => { await page.locator('.conv', { hasText: nom }).first().click(); await page.waitForSelector('#compositeur', { timeout: 15000 }); await page.waitForTimeout(800); };
  const bulle = (page, t) => page.locator('.bulle-ligne:not(.temporaire)').filter({ has: page.locator('.bulle-texte', { hasText: t }) }).last();
  const envoyer = async (page, t) => { await page.fill('#compositeur textarea', t); await page.click('#btn-envoyer'); await bulle(page, t).waitFor({ timeout: 20000 }); };
  const menu = async (page, t) => { await bulle(page, t).locator('.bulle').hover(); await bulle(page, t).locator('[data-options]').click(); await page.waitForSelector('dialog[open] .menu-message'); };
  const choisir = async (page, libelle) => { await page.locator('dialog[open] .menu-action', { hasText: libelle }).first().click(); await page.waitForTimeout(300); };
  const attendre = (page, fn, arg, nom, delai = 20000) => page.waitForFunction(fn, arg, { timeout: delai }).then(() => verif(true, nom)).catch(() => verif(false, nom));
  // Client Supabase de la page (la politique CSP de l'application interdit new Function : on passe par l'outil de test)
  const sbEval = async (page, fn, arg = null) => {
    await page.evaluate(async () => { window.__sb = (await import('./js/serveur.js')).sb(); });
    return page.evaluate(`(${fn.toString()})(window.__sb, ${JSON.stringify(arg)})`);
  };

  const A = await telephone('A'), B = await telephone('B');
  await connecter(A, 'chef.nkoulou'); await connecter(B, 'conducteur.fotso');
  await A.waitForTimeout(2500); // clés publiques publiées par les deux appareils
  const cles = await sbEval(A, async (sb) => (await sb.from('cles_appareils').select('user_id, appareil_id, cle_publique')).data);
  verif(cles.length >= 2, `clés publiques publiées (${cles.length})`);
  verif(cles.every((c) => !('d' in c.cle_publique)), 'aucune clé privée sur le serveur');

  // A ouvre la conversation avec B
  await A.goto(URL0 + '#/messagerie?nouveau=1'); await A.waitForSelector('dialog[open] .destinataire');
  await A.locator('dialog[open] .destinataire', { hasText: 'Arnaud Fotso' }).click(); await A.waitForSelector('#compositeur', { timeout: 15000 });
  const conv = decodeURIComponent(A.url().split('#/messagerie/')[1]);
  const marque = Date.now().toString(36);
  const T1 = `Secret chantier ${marque}`;
  await envoyer(A, T1);
  await A.waitForTimeout(1200);
  verif(await bulle(A, T1).locator('.bulle-cadenas').count() === 1, 'A : message marqué chiffré (cadenas)');
  const brut = await sbEval(A, async (sb, a) => (await sb.from('messages').select('id, texte, chiffre').eq('conversation_id', a.conv).order('envoye_le', { ascending: false }).limit(1)).data[0], { conv });
  verif(brut && !brut.texte.includes(marque) && brut.chiffre?.v === 1, 'serveur : texte stocké CHIFFRÉ (illisible)');
  verif(brut && Object.keys(brut.chiffre.cles).length >= 2, `serveur : clé du message emballée pour chaque appareil (${Object.keys(brut?.chiffre?.cles || {}).length})`);

  // B reçoit et déchiffre
  await ouvrir(B, 'Paul Nkoulou');
  await bulle(B, T1).waitFor({ timeout: 20000 }).then(() => verif(true, 'B : message déchiffré')).catch(() => verif(false, 'B : déchiffrement'));
  // ✓✓ bleu chez A (lu)
  await attendre(A, (t) => [...document.querySelectorAll('.bulle-ligne')].some((l) => l.innerText.includes(t) && l.querySelector('.coches.lu')), T1, 'A : ✓✓ bleu (lu) en temps réel');

  // Fichier chiffré : B télécharge le vrai PDF ; le stockage n'a que des octets opaques
  await A.setInputFiles('#champ-fichiers', { name: `Plan ${marque}.pdf`, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\nplan confidentiel\n%%EOF') });
  await A.waitForSelector('#fil-pieces:not([hidden])'); await A.click('#btn-envoyer');
  await A.waitForSelector(`.bulle-ligne:not(.temporaire) .piece-doc:has-text("Plan ${marque}.pdf")`, { timeout: 25000 }).then(() => verif(true, 'A : PDF chiffré envoyé et relu')).catch(() => verif(false, 'A : PDF chiffré'));
  const stockage = await sbEval(A, async (sb, a) => {
    const m = (await sb.from('messages').select('pieces').eq('conversation_id', a.conv).order('envoye_le', { ascending: false }).limit(1)).data[0];
    const p = m.pieces[0];
    const { data } = await sb.storage.from('messagerie').download(p.chemin);
    const t = new Uint8Array(await data.arrayBuffer());
    return { nom: p.nom, type: p.type, chemin: p.chemin, debut: String.fromCharCode(...t.slice(0, 5)), contient: new TextDecoder().decode(t).includes('confidentiel') };
  }, { conv });
  verif(stockage.nom === 'Fichier chiffré' && stockage.type === 'application/octet-stream' && !stockage.chemin.includes(marque), 'serveur : nom et type du fichier cachés');
  verif(stockage.debut !== '%PDF-' && !stockage.contient, 'stockage : contenu du fichier chiffré');
  await B.waitForSelector(`.piece-doc:has-text("Plan ${marque}.pdf")`, { timeout: 25000 });
  const [dl] = await Promise.all([B.waitForEvent('download'), B.locator('.piece-doc', { hasText: `Plan ${marque}.pdf` }).click()]);
  const contenuPdf = await fs.promises.readFile(await dl.path(), 'utf8');
  verif(contenuPdf.includes('plan confidentiel'), `B : PDF déchiffré et téléchargé (${dl.suggestedFilename()} : ${JSON.stringify(contenuPdf.slice(0, 40))})`);

  // Réaction de B -> visible chez A en temps réel
  await menu(B, T1); await B.locator('dialog[open] .reaction-choix', { hasText: '👍' }).click();
  await attendre(A, (t) => [...document.querySelectorAll('.bulle-ligne')].some((l) => l.innerText.includes(t) && l.querySelector('.reaction')?.innerText.includes('👍')), T1, 'A : réaction de B en temps réel');

  // Réponse de B (citation)
  await menu(B, T1); await choisir(B, 'Répondre');
  const T2 = `Réponse ${marque}`;
  await envoyer(B, T2);
  await attendre(A, (t) => [...document.querySelectorAll('.bulle-ligne')].some((l) => l.innerText.includes(t) && l.querySelector('.bulle-citation')), T2, 'A : réponse citée reçue');

  // Modification par A -> « modifié » chez B
  const T3 = `A corriger ${marque}`, T3b = `Corrigé ${marque}`;
  await envoyer(A, T3);
  await bulle(B, T3).waitFor({ timeout: 20000 });
  await menu(A, T3); await choisir(A, 'Modifier');
  await A.fill('dialog[open] textarea[name=texte]', T3b); await A.click('dialog[open] [type=submit]');
  await attendre(B, (t) => [...document.querySelectorAll('.bulle-ligne')].some((l) => l.innerText.includes(t) && l.querySelector('.bulle-modifie')), T3b, 'B : modification reçue (« modifié »)');
  const brut3 = await sbEval(A, async (sb, a) => (await sb.from('messages').select('texte, chiffre, modifie_le').eq('conversation_id', a.conv).not('modifie_le', 'is', null).eq('supprime_pour_tous', false).limit(5)).data, { conv });
  verif(brut3.length && brut3.every((m) => !m.texte.includes(marque) && m.chiffre), 'serveur : message modifié toujours chiffré');

  // Épinglage
  await menu(A, T1); await choisir(A, 'Épingler');
  await attendre(B, () => !document.querySelector('#fil-epingles')?.hidden, null, 'B : barre « Épinglé » en temps réel');

  // Suppression pour tous
  const T4 = `A supprimer ${marque}`;
  await envoyer(A, T4);
  await bulle(B, T4).waitFor({ timeout: 20000 });
  await menu(A, T4); await choisir(A, 'Supprimer pour tous'); await A.click('dialog[open] [type=submit]');
  await attendre(B, (t) => !document.body.innerText.includes(t) && document.querySelector('.bulle-supprime'), T4, 'B : « Ce message a été supprimé » en temps réel');

  // Code de sécurité identique sur les deux téléphones
  await A.click('#btn-securite'); const codeA = await A.locator('dialog[open] .code-securite').innerText(); await A.click('dialog[open] [type=submit]');
  await B.click('#btn-securite'); const codeB = await B.locator('dialog[open] .code-securite').innerText(); await B.click('dialog[open] [type=submit]');
  verif(/^(\d{5} ){11}\d{5}$/.test(codeA) && codeA === codeB, 'code de sécurité identique (60 chiffres)');
  await A.screenshot({ path: 'srv-wa-A.png' }); await B.screenshot({ path: 'srv-wa-B.png' });

  // ---------- Refus du serveur (B tente des actions interdites) ----------
  const ids = await sbEval(A, async (sb, a) => (await sb.from('messages').select('id, auteur_id').eq('conversation_id', a.conv).order('envoye_le', { ascending: false }).limit(10)).data, { conv });
  const idA = ids.find((m) => m.auteur_id !== null)?.id;
  const refus = await sbEval(B, async (sb, a) => {
    const r = {};
    r.modifAutre = (await sb.rpc('modifier_message', { p_id: a.idA, p_texte: 'pirate' })).error?.code || 'accepté';
    r.supprAutre = (await sb.rpc('supprimer_message_pour_tous', { p_id: a.idA })).error?.code || 'accepté';
    const u = await sb.from('messages').update({ texte: 'pirate' }).eq('id', a.idA).select();
    r.updateDirect = u.error?.code || (u.data?.length ? 'accepté' : 'aucune ligne');
    r.champReserve = (await sb.from('messages').insert({ conversation_id: a.conv, entreprise_code: 'DEMO', texte: 'x', modifie_le: new Date().toISOString() })).error?.code || 'accepté';
    r.enveloppe = (await sb.from('messages').insert({ conversation_id: a.conv, entreprise_code: 'DEMO', texte: 'x', chiffre: { v: 9 } })).error?.code || 'accepté';
    const moi = (await sb.auth.getUser()).data.user.id;
    const autre = (await sb.from('profils').select('user_id').eq('identifiant', 'chef.nkoulou').single()).data.user_id;
    r.reactionPourAutre = (await sb.from('reactions').insert({ message_id: a.idA, user_id: autre, emoji: '👍' })).error?.code || 'accepté';
    r.emojiInconnu = (await sb.from('reactions').upsert({ message_id: a.idA, user_id: moi, emoji: '💣' })).error?.code || 'accepté';
    r.clePrivee = (await sb.from('cles_appareils').insert({ user_id: moi, appareil_id: 'pirate-appareil-1', entreprise_code: 'DEMO', cle_publique: { kty: 'EC', crv: 'P-256', x: 'a', y: 'b', d: 'secret' } })).error?.code || 'accepté';
    r.clePourAutre = (await sb.from('cles_appareils').insert({ user_id: autre, appareil_id: 'pirate-appareil-2', entreprise_code: 'DEMO', cle_publique: { kty: 'EC', crv: 'P-256', x: 'a', y: 'b' } })).error?.code || 'accepté';
    const del = await sb.from('cles_appareils').delete().eq('user_id', autre).select();
    r.supprCleAutre = del.error?.code || (del.data?.length ? 'accepté' : 'aucune ligne');
    return r;
  }, { idA, conv });
  verif(refus.modifAutre === '42501', `modifier le message d'un autre : refusé (${refus.modifAutre})`);
  verif(refus.supprAutre === '42501', `supprimer pour tous le message d'un autre : refusé (${refus.supprAutre})`);
  verif(refus.updateDirect !== 'accepté', `modification directe d'un message : refusée (${refus.updateDirect})`);
  verif(refus.champReserve !== 'accepté', `champ réservé au serveur : refusé (${refus.champReserve})`);
  verif(refus.enveloppe !== 'accepté', `enveloppe de chiffrement invalide : refusée (${refus.enveloppe})`);
  verif(refus.reactionPourAutre !== 'accepté', `réagir au nom d'un autre : refusé (${refus.reactionPourAutre})`);
  verif(refus.emojiInconnu !== 'accepté', `émoji hors liste : refusé (${refus.emojiInconnu})`);
  verif(refus.clePrivee !== 'accepté', `publier une clé PRIVÉE : refusé (${refus.clePrivee})`);
  verif(refus.clePourAutre !== 'accepté', `publier une clé au nom d'un autre : refusé (${refus.clePourAutre})`);
  verif(refus.supprCleAutre !== 'accepté', `retirer la clé d'un autre : refusé (${refus.supprCleAutre})`);

  // ---------- Second appareil du chef : l'historique chiffré avant lui reste illisible, la suite est lisible ----------
  const A2 = await telephone('A2');
  await connecter(A2, 'chef.nkoulou'); await A2.waitForTimeout(2500);
  await ouvrir(A2, 'Arnaud Fotso');
  await A2.waitForSelector('.bulle-illisible', { timeout: 20000 }).catch(() => {});
  verif(await A2.locator('.bulle-illisible').count() >= 1, 'nouvel appareil : anciens messages chiffrés illisibles (comme WhatsApp)');
  await B.waitForTimeout(61000); // cache des clés (60 s) : B découvre le nouvel appareil du chef
  const T5 = `Pour tous tes appareils ${marque}`;
  await envoyer(B, T5);
  await bulle(A2, T5).waitFor({ timeout: 25000 }).then(() => verif(true, 'nouvel appareil : nouveaux messages lisibles')).catch(() => verif(false, 'nouvel appareil : lecture'));
  await bulle(A, T5).waitFor({ timeout: 25000 }).then(() => verif(true, 'premier appareil : toujours lisible')).catch(() => verif(false, 'premier appareil'));
  await A2.screenshot({ path: 'srv-wa-A2.png' });

  console.log(`\nCONVERSATION : ${conv}  MARQUE : ${marque}`);
  console.log(`RÉSULTAT : ${ok} réussies, ${ko} échec(s)`);
  console.log('ERREURS NAVIGATEUR :', erreurs.length ? erreurs : 'aucune');
  await b.close();
  process.exit(ko ? 1 : 0);
})();
