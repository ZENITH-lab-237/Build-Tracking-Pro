/**
 * scripts/exporter-logo-png.js — Exporte le logo en images PNG (avec Playwright / Chromium).
 *
 * Utilisation (après scripts/generer-logo.py) :
 *     node scripts/exporter-logo-png.js
 *
 * Produit :
 *   logo/png/...                 : PNG à fond transparent pour documents, réseaux, impression
 *   icons/icon-192.png, 512.png  : icônes de l'application installée
 *   icons/icon-maskable-512.png  : icône Android (découpée en rond par le téléphone)
 *   logo/planche-logo.png        : planche de présentation de toutes les versions
 */

const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const RACINE = path.join(__dirname, '..');
const lire = (f) => fs.readFileSync(path.join(RACINE, 'logo', f), 'utf8');
fs.mkdirSync(path.join(RACINE, 'logo', 'png'), { recursive: true });

/** Liste des exports : fichier SVG, largeur en pixels, fichier PNG */
const EXPORTS = [
  ['logo-symbole.svg', 1024, 'logo/png/logo-symbole-1024.png'],
  ['logo-symbole.svg', 512, 'logo/png/logo-symbole-512.png'],
  ['logo-symbole-mono.svg', 1024, 'logo/png/logo-symbole-mono-1024.png'],
  ['logo-horizontal.svg', 1600, 'logo/png/logo-horizontal-1600.png'],
  ['logo-horizontal-sombre.svg', 1600, 'logo/png/logo-horizontal-sombre-1600.png'],
  ['logo-vertical.svg', 1000, 'logo/png/logo-vertical-1000.png'],
  ['logo-vertical-sombre.svg', 1000, 'logo/png/logo-vertical-sombre-1000.png'],
  ['logo-symbole.svg', 192, 'icons/icon-192.png'],
  ['logo-symbole.svg', 512, 'icons/icon-512.png'],
  ['logo-icone-maskable.svg', 512, 'icons/icon-maskable-512.png'],
];

(async () => {
  const navigateur = await chromium.launch();
  const page = await navigateur.newPage();

  for (const [svg, largeur, sortie] of EXPORTS) {
    const code = lire(svg);
    const [, l, h] = code.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/).map(Number);
    const hauteur = Math.round((largeur * h) / l);
    await page.setViewportSize({ width: largeur, height: hauteur });
    await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${largeur}px;height:${hauteur}px}</style>${code}`);
    await page.screenshot({ path: path.join(RACINE, sortie), omitBackground: true });
    console.log('écrit', sortie);
  }

  // Planche de présentation : toutes les versions sur fond clair et sombre, plus des mises en situation
  const img = (f) => `data:image/svg+xml;base64,${Buffer.from(lire(f)).toString('base64')}`;
  await page.setViewportSize({ width: 1400, height: 690 });
  await page.setContent(`
    <style>
      body{margin:0;font:15px/1.4 Inter,system-ui,sans-serif;color:#0f1b2d;background:#f3f4f6}
      .grille{display:grid;grid-template-columns:1fr 1fr;gap:20px;padding:28px}
      .case{border-radius:18px;padding:28px;display:grid;place-items:center;min-height:250px;position:relative}
      .clair{background:#fff;border:1px solid #e3e6eb}.sombre{background:#0f1b2d}.orange{background:#e8590c}
      .case small{position:absolute;left:18px;bottom:12px;color:#5b6574;font-size:12px}.sombre small,.orange small{color:#c3ccda}
      .ecran{display:flex;gap:34px;align-items:flex-end}
      .ecran figure{margin:0;text-align:center;font-size:12px;color:#c3ccda}
      .ecran img{display:block;margin:0 auto 8px}
      .rond{border-radius:50%;overflow:hidden;width:96px;height:96px}
    </style>
    <div class="grille">
      <div class="case clair"><img src="${img('logo-horizontal.svg')}" width="560"><small>Horizontal · fond clair</small></div>
      <div class="case sombre"><img src="${img('logo-horizontal-sombre.svg')}" width="560"><small>Horizontal · fond sombre</small></div>
      <div class="case clair" style="grid-template-columns:1fr 1fr;gap:20px">
        <img src="${img('logo-vertical.svg')}" width="230"><img src="${img('logo-symbole-mono.svg')}" width="170">
        <small>Vertical · monochrome (tampon, impression une couleur)</small></div>
      <div class="case sombre"><div class="ecran">
        <figure><img src="${img('logo-symbole.svg')}" width="120">Icône</figure>
        <figure><img class="rond" src="${img('logo-icone-maskable.svg')}">Android (rond)</figure>
        <figure><img src="${img('logo-symbole.svg')}" width="48">48 px</figure>
        <figure><img src="${img('logo-symbole.svg')}" width="24">24 px</figure>
      </div><small>Icône de l'application · petites tailles</small></div>
    </div>`);
  await page.screenshot({ path: path.join(RACINE, 'logo/planche-logo.png'), fullPage: true });
  console.log('écrit logo/planche-logo.png');
  await navigateur.close();
})();
