/**
 * fichiers-surs.js — Contrôle du VRAI type d'un fichier avant son envoi (audit 0.20, point « type de fichier vérifié »).
 *
 * L'extension (.pdf, .jpg...) ne suffit pas : n'importe qui peut renommer « virus.exe » en « devis.pdf ».
 * On lit donc les premiers octets du fichier (sa « signature ») et on vérifie qu'ils correspondent bien
 * au type annoncé par l'extension. Un programme, une page web ou un script déguisés sont refusés.
 *
 * Ce contrôle a lieu sur le téléphone, AVANT l'envoi. Côté serveur, le stockage n'accepte de toute façon
 * que les types de la liste (et 10 Mo / 25 Mo au plus) ; et l'application n'exécute jamais un fichier reçu.
 * Limite connue : le serveur ne relit pas le contenu (pas d'antivirus) ; les fichiers chiffrés de bout en
 * bout de la messagerie ne peuvent de toute façon pas être lus par le serveur.
 */

/** Signatures attendues selon l'extension. octets : tableau d'octets ; decalage : position dans le fichier. */
const SIGNATURES = {
  pdf: [{ texte: '%PDF-', chercherDans: 1024 }],
  // Anciens formats Office (Word 97, Excel 97, PowerPoint 97) : conteneur « OLE »
  doc: [{ octets: [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1] }],
  xls: [{ octets: [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1] }],
  ppt: [{ octets: [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1] }],
  // Formats Office récents et OpenDocument : ce sont des archives ZIP
  docx: [{ octets: [0x50, 0x4b, 0x03, 0x04] }],
  xlsx: [{ octets: [0x50, 0x4b, 0x03, 0x04] }],
  pptx: [{ octets: [0x50, 0x4b, 0x03, 0x04] }],
  odt: [{ octets: [0x50, 0x4b, 0x03, 0x04] }],
  ods: [{ octets: [0x50, 0x4b, 0x03, 0x04] }],
  zip: [{ octets: [0x50, 0x4b, 0x03, 0x04] }, { octets: [0x50, 0x4b, 0x05, 0x06] }],
  jpg: [{ octets: [0xff, 0xd8, 0xff] }],
  jpeg: [{ octets: [0xff, 0xd8, 0xff] }],
  png: [{ octets: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] }],
  webp: [{ octets: [0x52, 0x49, 0x46, 0x46], et: { decalage: 8, texte: 'WEBP' } }],
  dwg: [{ texte: 'AC1' }],
};
/** Formats texte : pas de signature, mais ni octet nul, ni page web, ni script */
const TEXTE = ['txt', 'csv', 'dxf'];

/** Débuts de fichiers TOUJOURS refusés : programmes Windows / Linux / Mac, scripts */
const INTERDITS = [
  { octets: [0x4d, 0x5a], nom: 'programme Windows' },               // MZ (.exe, .dll)
  { octets: [0x7f, 0x45, 0x4c, 0x46], nom: 'programme Linux' },     // ELF
  { octets: [0xcf, 0xfa, 0xed, 0xfe], nom: 'programme Mac' },       // Mach-O
  { octets: [0x23, 0x21], nom: 'script' },                          // #!
];
const DEBUT_WEB = /^\s*(<!doctype|<html|<script|<svg|<\?xml|<iframe|<body|<head|<object|<embed)/i;

const commencePar = (o, sig, decalage = 0) => sig.every((b, i) => o[decalage + i] === b);
const texteA = (o, texte, decalage = 0) => commencePar(o, [...texte].map((c) => c.charCodeAt(0)), decalage);
const contientTexte = (o, texte, jusqua) => {
  const s = [...texte].map((c) => c.charCodeAt(0));
  for (let i = 0; i + s.length <= Math.min(o.length, jusqua); i++) if (commencePar(o, s, i)) return true;
  return false;
};

/**
 * Vérifie le contenu réel d'un fichier par rapport à son extension.
 * Renvoie '' si tout va bien, sinon une phrase d'erreur à afficher.
 */
export async function verifierContenu(fichier) {
  const nom = fichier.name || 'fichier';
  const ext = (nom.split('.').pop() || '').toLowerCase();
  const octets = new Uint8Array(await fichier.slice(0, 8192).arrayBuffer());
  if (!octets.length) return `« ${nom} » est vide.`;

  const interdit = INTERDITS.find((x) => commencePar(octets, x.octets));
  if (interdit) return `« ${nom} » est en réalité un ${interdit.nom} : envoi refusé.`;

  if (TEXTE.includes(ext)) {
    if (octets.includes(0)) return `« ${nom} » n'est pas un vrai fichier texte (contenu binaire) : envoi refusé.`;
    const debut = new TextDecoder('utf-8', { fatal: false }).decode(octets.slice(0, 512)).replace(/^\uFEFF/, '');
    if (DEBUT_WEB.test(debut)) return `« ${nom} » contient une page web ou un script : envoi refusé.`;
    return '';
  }

  const attendues = SIGNATURES[ext];
  if (!attendues) return `« ${nom} » : type de fichier non accepté.`;
  const conforme = attendues.some((s) => {
    let bon = s.octets ? commencePar(octets, s.octets)
      : s.chercherDans ? contientTexte(octets, s.texte, s.chercherDans) : texteA(octets, s.texte);
    if (bon && s.et) bon = texteA(octets, s.et.texte, s.et.decalage);
    return bon;
  });
  return conforme ? '' : `« ${nom} » ne correspond pas à un vrai fichier .${ext} (fichier renommé ou abîmé) : envoi refusé.`;
}
