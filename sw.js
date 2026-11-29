/**
 * sw.js — Service worker : il permet d'ouvrir l'application SANS RÉSEAU.
 *
 * Comment ça marche :
 *   - À l'installation, il télécharge et garde en cache tous les fichiers
 *     de l'application (HTML, CSS, JavaScript, icônes).
 *   - Ensuite, quand le téléphone demande un fichier, il répond depuis le cache.
 *     S'il y a du réseau, il met aussi le cache à jour en arrière-plan.
 *
 * ⚠️ IMPORTANT : à chaque nouvelle version publiée, augmenter VERSION
 * pour que les téléphones récupèrent les nouveaux fichiers.
 * (Plus tard, l'outil Workbox pourra automatiser cette partie.)
 */

const VERSION = 'btp-v1.0.0';

// Liste de tous les fichiers nécessaires pour fonctionner hors ligne
const FICHIERS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/styles.css',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './js/app.js',
  './js/auth.js',
  './js/db.js',
  './js/export.js',
  './js/metier.js',
  './js/seed.js',
  './js/store.js',
  './js/sync.js',
  './js/utils.js',
  './js/views/accueil.js',
  './js/views/achats.js',
  './js/views/chantier.js',
  './js/views/chantiers.js',
  './js/views/connexion.js',
  './js/views/historique.js',
  './js/views/parametres.js',
  './js/views/rapport.js',
  './js/views/rapports.js',
  './js/views/stocks.js',
  './js/views/tableau-bord.js',
];

// 1. Installation : on remplit le cache
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(FICHIERS)));
  self.skipWaiting(); // la nouvelle version prend la main tout de suite
});

// 2. Activation : on supprime les caches des anciennes versions
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((noms) => Promise.all(noms.filter((n) => n !== VERSION).map((n) => caches.delete(n))))
  );
  self.clients.claim();
});

// 3. Chaque requête : réponse depuis le cache, mise à jour en arrière-plan si possible
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return; // on ne met en cache que les lectures

  event.respondWith(
    caches.open(VERSION).then(async (cache) => {
      const enCache = await cache.match(event.request, { ignoreSearch: true });
      const depuisReseau = fetch(event.request)
        .then((reponse) => {
          if (reponse.ok && new URL(event.request.url).origin === self.location.origin) {
            cache.put(event.request, reponse.clone());
          }
          return reponse;
        })
        .catch(() => enCache); // pas de réseau : on se contente du cache
      return enCache || depuisReseau;
    })
  );
});
