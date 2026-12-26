// Audit 0.20 — « type de fichier vérifié » : le CONTENU d'un fichier doit correspondre à son extension
// (js/fichiers-surs.js). Mode LOCAL, aucun serveur. Lancer : node tests/local-fichiers-surs.test.js
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const RACINE = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png' };
let ok = 0, ko = 0;
const verif = (cond, msg) => { if (cond) { ok++; console.log('ok   ', msg); } else { ko++; console.log('ÉCHEC :', msg); } };

// Fichiers d'essai : [nom, contenu en base64, accepté ?]
const b64 = (x) => Buffer.from(x).toString('base64');
const octets = (...l) => Buffer.from(l).toString('base64');
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const CAS = [
  ['devis.pdf', b64('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n'), true],
  ['photo.png', PNG, true],
  ['photo.jpg', octets(0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46), true],
  ['image.webp', b64('RIFF\x24\x00\x00\x00WEBPVP8 '), true],
  ['rapport.docx', octets(0x50, 0x4b, 0x03, 0x04, 0x14, 0, 6, 0), true],
  ['budget.xls', octets(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0), true],
  ['plan.dwg', b64('AC1032\x00\x00\x00'), true],
  ['liste.csv', b64('\uFEFFarticle;quantite\nciment;20\n'), true],
  ['notes.txt', b64('Réunion de chantier lundi 8 h.'), true],
  // Déguisements refusés
  ['facture.pdf', octets(0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0), false],           // programme Windows renommé
  ['photo.jpg', b64('%PDF-1.4 pas une image'), false],                        // PDF renommé en .jpg
  ['photo.png', octets(0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0), false],         // programme Linux renommé
  ['notes.txt', b64('<!DOCTYPE html><script>alert(1)</script>'), false],     // page web renommée en .txt
  ['liste.csv', b64('<svg onload=alert(1)>'), false],                        // image SVG piégée
  ['script.txt', b64('#!/bin/sh\nrm -rf /'), false],                         // script
  ['rapport.docx', b64('ceci n\'est pas un document Word'), false],
  ['texte.txt', octets(0x41, 0, 0x42, 0), false],                            // binaire déguisé en texte
  ['vide.pdf', '', false],
  ['programme.exe', octets(0x4d, 0x5a), false],                              // extension inconnue
];

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ serviceWorkers: 'block' });
  await ctx.route(/supabase\.co|challenges\.cloudflare\.com/, (route) => route.abort());
  await ctx.route('https://btp.test/**', (route) => {
    let p = new URL(route.request().url()).pathname; if (p === '/') p = '/index.html';
    const f = path.join(RACINE, p);
    if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: 'nf' });
    route.fulfill({ status: 200, contentType: TYPES[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) });
  });
  const page = await ctx.newPage();
  const erreurs = [];
  page.on('pageerror', (e) => erreurs.push(e.message));
  await page.goto('https://btp.test/');
  await page.waitForTimeout(1500);
  const resultats = await page.evaluate(`(async () => {
    const { verifierContenu } = await import('./js/fichiers-surs.js');
    const cas = ${JSON.stringify(CAS)};
    const sortie = [];
    for (const [nom, contenu, attendu] of cas) {
      const bin = Uint8Array.from(atob(contenu), (c) => c.charCodeAt(0));
      const probleme = await verifierContenu(new File([bin], nom));
      sortie.push({ nom, attendu, accepte: !probleme, probleme });
    }
    return sortie;
  })()`);
  for (const r of resultats) verif(r.accepte === r.attendu, `${r.nom} : ${r.attendu ? 'accepté' : 'refusé'}${r.probleme ? ` — ${r.probleme}` : ''}`);
  verif(erreurs.length === 0, `aucune erreur JavaScript (${erreurs.join(' | ')})`);
  console.log(`RÉSULTAT : ${ok} réussies, ${ko} échec(s)`);
  await b.close();
  process.exit(ko ? 1 : 0);
})().catch((e) => { console.error('ERREUR', e); process.exit(1); });
