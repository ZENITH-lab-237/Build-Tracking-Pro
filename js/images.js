/**
 * images.js — Réduction des images avant enregistrement.
 *
 * Une photo de téléphone pèse souvent 3 à 5 Mo. Réduite, elle pèse 100 à 200 Ko :
 * cela économise la mémoire du téléphone et le forfait internet lors de l'envoi.
 */

/**
 * Réduit une image et la renvoie sous forme de texte "data:image/...;base64,...".
 *   fichier    : le fichier choisi (input type="file")
 *   tailleMax  : longueur maximale du plus grand côté, en pixels
 *   type       : 'image/jpeg' (photos) ou 'image/png' (logos avec transparence)
 *   qualite    : 0 à 1 (JPEG seulement)
 */
export async function reduireImage(fichier, { tailleMax = 1280, type = 'image/jpeg', qualite = 0.72 } = {}) {
  if (!fichier.type.startsWith('image/')) throw new Error('Ce fichier n\'est pas une image.');
  const image = await createImageBitmap(fichier);
  const echelle = Math.min(1, tailleMax / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.width * echelle);
  canvas.height = Math.round(image.height * echelle);
  const ctx = canvas.getContext('2d');
  if (type === 'image/jpeg') {
    // Le JPEG n'a pas de transparence : on met un fond blanc
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return canvas.toDataURL(type, qualite);
}

/**
 * Sécurité : vérifie qu'un texte est bien une image encodée (et pas une adresse
 * web ou du code). À utiliser avant de mettre une image dans src="...".
 */
export function estImageSure(texte) {
  return typeof texte === 'string' && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(texte);
}

/** Taille approximative (en Ko) d'une image encodée en base64 */
export function tailleKo(dataUrl) {
  return Math.round(((dataUrl?.length || 0) * 3) / 4 / 1024);
}
