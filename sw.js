/**
 * sw.js — Service worker : il permet d'ouvrir l'application SANS RÉSEAU.
 *
 * Comment ça marche :
 *   - À l'installation, il télécharge et garde en cache tous les fichiers
 *     de l'application (HTML, CSS, JavaScript, icônes).
 *   - Ensuite, quand le téléphone demande un fichier, il répond depuis le cache.
 *   - Quand une nouvelle version est publiée (VERSION change), le navigateur installe
 *     le nouveau service worker, qui télécharge un ensemble COMPLET et cohérent de fichiers.
 *
 * ⚠️ IMPORTANT : à chaque nouvelle version publiée, augmenter VERSION (et js/version.js)
 * pour que les téléphones récupèrent les nouveaux fichiers. Tout nouveau fichier
 * doit aussi être ajouté à la liste FICHIERS (le test automatique le vérifie).
 * (Plus tard, l'outil Workbox pourra automatiser cette partie.)
 */

const VERSION = 'btp-v0.21.2'; // garder identique à js/version.js

// Liste de tous les fichiers nécessaires pour fonctionner hors ligne
const FICHIERS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/styles.css',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './fonts/inter-latin-wght-normal.woff2',
  './fonts/inter-latin-ext-wght-normal.woff2',
  './js/vendor/supabase.js',
  './js/app.js',
  './js/appels.js',
  './js/auth.js',
  './js/chiffrement.js',
  './js/comptes-demo.js',
  './js/db.js',
  './js/diagnostic.js',
  './js/entreprise.js',
  './js/entreprises-clientes.js',
  './js/export.js',
  './js/icones.js',
  './js/images.js',
  './js/e2e.js',
  './js/fichiers-surs.js',
  './js/messagerie-regles.js',
  './js/messagerie-serveur.js',
  './js/messagerie.js',
  './js/metier.js',
  './js/plateforme.js',
  './js/secours.js',
  './js/antirobot.js',
  './js/deverrouillage.js',
  './js/assistant.js',
  './js/etapes.js',
  './js/documents.js',
  './js/ventes.js',
  './js/views/ventes.js',
  './js/views/vente.js',
  './js/views/documents.js',
  './js/views/etapes.js',
  './js/views/deverrouillage.js',
  './js/seed.js',
  './js/serveur.js',
  './js/store.js',
  './js/support.js',
  './js/sync.js',
  './js/demenagement.js',
  './js/antirobot-natif.js',
  './js/ui.js',
  './js/utils.js',
  './js/version.js',
  './js/views/accueil.js',
  './js/views/achats.js',
  './js/views/chantier.js',
  './js/views/chantiers.js',
  './js/views/code-entreprise.js',
  './js/views/comptes.js',
  './js/views/connexion.js',
  './js/views/double-auth.js',
  './js/views/entreprise.js',
  './js/views/historique.js',
  './js/views/maintenance.js',
  './js/views/messagerie.js',
  './js/views/mot-de-passe.js',
  './js/views/parametres.js',
  './js/views/plateforme.js',
  './js/views/rapport.js',
  './js/views/rapports.js',
  './js/views/signalements.js',
  './js/views/stocks.js',
  './js/views/tableau-bord.js',
];

/**
 * Copie « propre » d'une réponse arrivée après une redirection (v0.21.2).
 * Cloudflare Pages redirige index.html vers « / » : la réponse gardée porte alors la marque « redirigée »,
 * et le navigateur REFUSE de l'utiliser pour ouvrir une page. L'application installée sur l'écran d'accueil
 * (start_url : index.html) ne s'ouvrait donc plus sans réseau.
 */
async function sansRedirection(reponse) {
  if (!reponse.redirected) return reponse;
  return new Response(await reponse.blob(), { status: reponse.status, statusText: reponse.statusText, headers: reponse.headers });
}

// 1. Installation : on remplit le cache (tout ou rien : un seul fichier manquant et l'ancienne version reste en place)
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    // cache: 'reload' : on télécharge des fichiers neufs (et non une copie gardée par le navigateur)
    const reponses = await Promise.all(FICHIERS.map(async (f) => {
      const reponse = await fetch(new Request(f, { cache: 'reload' }));
      if (!reponse.ok) throw new Error(`Fichier introuvable : ${f} (${reponse.status})`);
      return sansRedirection(reponse);
    }));
    const cache = await caches.open(VERSION);
    await Promise.all(FICHIERS.map((f, i) => cache.put(f, reponses[i])));
  })());
  self.skipWaiting(); // la nouvelle version prend la main tout de suite
});

// 2. Activation : on supprime les caches des anciennes versions
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((noms) => Promise.all(noms.filter((n) => n !== VERSION).map((n) => caches.delete(n))))
  );
  self.clients.claim();
});

// 3. Chaque requête : réponse depuis le cache de CETTE version (rapide, et fonctionne sans réseau).
//    On ne met PAS à jour les fichiers un par un : cela pourrait mélanger des fichiers
//    de deux versions différentes et empêcher l'application de démarrer.
//    Les mises à jour arrivent uniquement par une nouvelle VERSION (ensemble cohérent).
self.addEventListener('fetch', (event) => {
  const requete = event.request;
  if (requete.method !== 'GET' || new URL(requete.url).origin !== self.location.origin) return;

  event.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const enCache = await cache.match(requete, { ignoreSearch: true });
    if (enCache) return enCache;
    try {
      // Fichier absent du cache (ex. nouvelle icône) : on le demande au réseau, en revalidant
      return await fetch(requete, { cache: 'no-cache' });
    } catch {
      // Pas de réseau : pour une page, on renvoie l'application elle-même
      if (requete.mode === 'navigate') return (await cache.match('./index.html')) || Response.error();
      return Response.error();
    }
  })());
});
