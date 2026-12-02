/**
 * secours.js — Écran de secours si l'application ne démarre pas (chargé AVANT l'application).
 * Script classique (pas un module) pour fonctionner même si les modules ne se chargent pas.
 * Il était écrit directement dans index.html ; il est dans un fichier à part depuis la v0.8 pour que
 * la politique de sécurité du contenu (CSP) puisse interdire tout script écrit dans la page.
 */
(function () {
  var secours = document.getElementById('secours');
  function montrer(titre, texte) {
    if (window.__btpDemarre) return;
    document.getElementById('secours-titre').textContent = titre;
    document.getElementById('secours-texte').textContent = texte;
    secours.hidden = false;
    secours.style.display = 'grid';
  }
  // 1. Rien après 12 secondes : on propose de réparer
  var bloque = false;
  setTimeout(function attendre() {
    if (bloque) return; // le message plus précis "Mise à jour en attente" est déjà affiché
    // Page de vérification anti-robot affichée (v0.11) : la personne est en train de la passer ;
    // on recompte 12 secondes après la fin de la vérification
    if (window.__btpPorte) { setTimeout(attendre, 12000); return; }
    montrer("L'application ne démarre pas", 'Le chargement prend trop de temps. Vérifiez la connexion, puis touchez « Réparer ».');
  }, 12000);
  // 2. Mise à jour bloquée par une ancienne version encore ouverte
  window.addEventListener('btp:base-bloquee', function () {
    bloque = true;
    montrer('Mise à jour en attente', "Une ancienne version de Build Tracking Pro est encore ouverte (autre onglet ou application installée). Fermez-la complètement : le chargement reprendra tout seul. Sinon, redémarrez le téléphone.");
  });
  // 3. Erreur JavaScript pendant le démarrage : on la note pour l'équipe technique
  window.addEventListener('error', function (e) {
    if (!window.__btpDemarre) document.getElementById('secours-detail').textContent = 'Détail technique : ' + (e.message || 'fichier non chargé');
  }, true);
  // Réparer : supprime le cache de l'application (pas les données) et recharge
  document.getElementById('secours-reparer').addEventListener('click', function () {
    var etapes = [];
    if (window.caches) etapes.push(caches.keys().then(function (cles) { return Promise.all(cles.map(function (c) { return caches.delete(c); })); }));
    if (navigator.serviceWorker) etapes.push(navigator.serviceWorker.getRegistrations().then(function (regs) { return Promise.all(regs.map(function (r) { return r.unregister(); })); }));
    Promise.all(etapes).catch(function () {}).then(function () { location.reload(); });
  });
})();
