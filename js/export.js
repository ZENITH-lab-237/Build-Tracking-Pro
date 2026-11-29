/**
 * export.js — Import et export de fichiers compatibles Excel.
 *
 * Principe du projet : "pas de remplacement brutal". L'entreprise doit pouvoir
 * continuer à ouvrir ses chiffres dans Excel.
 *
 * Format utilisé : CSV (texte séparé par des points-virgules).
 *   - Excel en français l'ouvre directement (séparateur « ; »).
 *   - Le caractère spécial BOM (﻿) au début indique à Excel que le texte
 *     est en UTF-8, pour que les accents (é, è, œ) s'affichent bien.
 *   - Aucune bibliothèque externe : fonctionne hors ligne.
 * Évolution possible : la bibliothèque SheetJS pour lire/écrire de vrais .xlsx.
 */

/** Met une valeur entre guillemets si elle contient ; " ou un retour à la ligne */
function celluleCsv(valeur) {
  let texte = String(valeur ?? '');
  // Sécurité : une cellule commençant par = + - @ pourrait être interprétée
  // comme une formule par Excel ("injection de formule"). On la neutralise.
  if (/^[=+\-@]/.test(texte) && isNaN(Number(texte))) texte = "'" + texte;
  return /[;"\n\r]/.test(texte) ? `"${texte.replace(/"/g, '""')}"` : texte;
}

/**
 * Télécharge un fichier CSV.
 *   nomFichier : ex. "budget_chantier.csv"
 *   colonnes   : [{ titre: 'Montant', valeur: (ligne) => ligne.montant }, ...]
 *   lignes     : tableau d'objets
 */
export function exporterCsv(nomFichier, colonnes, lignes) {
  const entete = colonnes.map((c) => celluleCsv(c.titre)).join(';');
  const corps = lignes.map((l) => colonnes.map((c) => celluleCsv(c.valeur(l))).join(';'));
  const contenu = '﻿' + [entete, ...corps].join('\r\n');

  const blob = new Blob([contenu], { type: 'text/csv;charset=utf-8' });
  const lien = document.createElement('a');
  lien.href = URL.createObjectURL(blob);
  lien.download = nomFichier;
  document.body.appendChild(lien);
  lien.click();
  lien.remove();
  setTimeout(() => URL.revokeObjectURL(lien.href), 1000);
}

/**
 * Lit un fichier CSV choisi par l'utilisateur et renvoie un tableau de lignes,
 * chaque ligne étant un tableau de cellules (texte).
 * Gère les guillemets et le séparateur « ; » ou « , ».
 */
export async function lireCsv(fichier) {
  let texte = await fichier.text();
  texte = texte.replace(/^﻿/, ''); // retire le BOM éventuel
  const separateur = (texte.split('\n')[0].match(/;/g) || []).length ? ';' : ',';

  const lignes = [];
  let ligne = [];
  let cellule = '';
  let entreGuillemets = false;

  // Lecture caractère par caractère (simple et robuste)
  for (let i = 0; i < texte.length; i++) {
    const c = texte[i];
    if (entreGuillemets) {
      if (c === '"' && texte[i + 1] === '"') { cellule += '"'; i++; }
      else if (c === '"') entreGuillemets = false;
      else cellule += c;
    } else if (c === '"') entreGuillemets = true;
    else if (c === separateur) { ligne.push(cellule); cellule = ''; }
    else if (c === '\n') { ligne.push(cellule); lignes.push(ligne); ligne = []; cellule = ''; }
    else if (c !== '\r') cellule += c;
  }
  if (cellule || ligne.length) { ligne.push(cellule); lignes.push(ligne); }

  return lignes.filter((l) => l.some((x) => x.trim() !== ''));
}

/** Convertit un montant écrit "à la française" en nombre : "1 250 000,50" -> 1250000.5 */
export function lireMontant(texte) {
  const propre = String(texte).replace(/[\s  ]|FCFA/gi, '').replace(',', '.');
  const n = Number(propre);
  return Number.isFinite(n) ? n : NaN;
}
