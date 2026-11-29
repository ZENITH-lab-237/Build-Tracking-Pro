/**
 * app.js — Chef d'orchestre de l'application.
 *
 * Il fait 4 choses :
 *   1. Démarrer : ouvrir la base locale, charger la démo au 1er lancement,
 *      reprendre la session, lancer la synchronisation et le mode hors ligne.
 *   2. Le "routeur" : lire l'adresse après le # (ex. #/chantier/ch_1)
 *      et afficher l'écran (la "vue") correspondant.
 *   3. Construire la barre de navigation du bas selon le rôle.
 *   4. Protéger l'accès aux écrans selon les droits (côté affichage uniquement).
 */

import { ouvrirBase } from './db.js';
import { chargerSiPremierLancement } from './seed.js';
import * as auth from './auth.js';
import { demarrerSynchronisation, majBadge } from './sync.js';
import { esc, toast } from './utils.js';

// Chaque écran est dans son propre fichier (js/views/...)
import * as vueConnexion from './views/connexion.js';
import * as vueAccueil from './views/accueil.js';
import * as vueTableauBord from './views/tableau-bord.js';
import * as vueChantiers from './views/chantiers.js';
import * as vueChantier from './views/chantier.js';
import * as vueAchats from './views/achats.js';
import * as vueStocks from './views/stocks.js';
import * as vueRapports from './views/rapports.js';
import * as vueRapport from './views/rapport.js';
import * as vueHistorique from './views/historique.js';
import * as vueParametres from './views/parametres.js';

/**
 * Table des routes.
 *   motif : forme de l'adresse ; ":id" est une partie variable
 *   vue   : le module qui affiche l'écran
 *   droit : (optionnel) droit nécessaire, vérifié avec auth.peut()
 */
const ROUTES = [
  { motif: 'accueil', vue: vueAccueil },
  { motif: 'tableau-de-bord', vue: vueTableauBord, droit: 'voirTableauBord' },
  { motif: 'chantiers', vue: vueChantiers },
  { motif: 'chantier/:id', vue: vueChantier },
  { motif: 'achats', vue: vueAchats },
  { motif: 'stocks', vue: vueStocks },
  { motif: 'rapports', vue: vueRapports },
  { motif: 'rapport/:id', vue: vueRapport },   // ":id" = "nouveau" pour créer un rapport
  { motif: 'historique', vue: vueHistorique, droit: 'voirHistorique' },
  { motif: 'parametres', vue: vueParametres },
];

/** Menu du bas, adapté à chaque rôle (5 boutons maximum pour rester lisible) */
const MENUS = {
  direction:     [['tableau-de-bord', '📊', 'Tableau'], ['chantiers', '🏗️', 'Chantiers'], ['achats', '🛒', 'Achats'], ['rapports', '📝', 'Rapports'], ['parametres', '☰', 'Plus']],
  comptable:     [['tableau-de-bord', '📊', 'Tableau'], ['chantiers', '🏗️', 'Chantiers'], ['achats', '🛒', 'Achats'], ['historique', '🕘', 'Historique'], ['parametres', '☰', 'Plus']],
  conducteur:    [['accueil', '🏠', 'Accueil'], ['chantiers', '🏗️', 'Chantiers'], ['achats', '🛒', 'Achats'], ['rapports', '📝', 'Rapports'], ['parametres', '☰', 'Plus']],
  chef_chantier: [['accueil', '🏠', 'Accueil'], ['rapports', '📝', 'Rapports'], ['achats', '🛒', 'Achats'], ['stocks', '📦', 'Stock'], ['parametres', '☰', 'Plus']],
  magasinier:    [['accueil', '🏠', 'Accueil'], ['stocks', '📦', 'Stock'], ['achats', '🛒', 'Achats'], ['chantiers', '🏗️', 'Chantiers'], ['parametres', '☰', 'Plus']],
};

/** Page d'arrivée après connexion, selon le rôle */
export function pageAccueil(u = auth.utilisateurCourant()) {
  return auth.peut('voirTableauBord', u) ? '#/tableau-de-bord' : '#/accueil';
}

/**
 * Compare l'adresse actuelle avec un motif de route.
 * Exemple : chemin "chantier/ch_1" et motif "chantier/:id" -> { id: "ch_1" }
 * Renvoie null si cela ne correspond pas.
 */
function correspond(chemin, motif) {
  const a = chemin.split('/');
  const b = motif.split('/');
  if (a.length !== b.length) return null;
  const params = {};
  for (let i = 0; i < b.length; i++) {
    if (b[i].startsWith(':')) params[b[i].slice(1)] = decodeURIComponent(a[i]);
    else if (a[i] !== b[i]) return null;
  }
  return params;
}

/** Affiche la barre du bas et met en évidence l'onglet actif */
function dessinerNavigation(cheminActif) {
  const nav = document.getElementById('nav-bas');
  const u = auth.utilisateurCourant();
  if (!u) { nav.hidden = true; return; }

  nav.hidden = false;
  nav.innerHTML = (MENUS[u.role] || []).map(([chemin, icone, texte]) => `
    <a href="#/${chemin}" class="${cheminActif.startsWith(chemin.split('/')[0]) ? 'actif' : ''}">
      <span class="nav-icone" aria-hidden="true">${icone}</span>
      <span>${esc(texte)}</span>
    </a>`).join('');
}

/**
 * Le routeur : appelé au démarrage et à chaque changement d'adresse.
 */
async function router() {
  const conteneur = document.getElementById('app');
  const [chemin, requete = ''] = location.hash.replace(/^#\/?/, '').split('?');
  const query = Object.fromEntries(new URLSearchParams(requete));
  const u = auth.utilisateurCourant();

  // Pas connecté : écran de connexion obligatoire
  if (!u) {
    document.getElementById('entete').hidden = true;
    dessinerNavigation('');
    return vueConnexion.afficher(conteneur, {}, async (userConnecte) => {
      location.hash = pageAccueil(userConnecte);
    });
  }

  document.getElementById('entete').hidden = false;

  // Adresse vide : page d'accueil du rôle
  if (!chemin) { location.replace(pageAccueil()); return; }

  // Recherche de la route correspondante
  for (const route of ROUTES) {
    const params = correspond(chemin, route.motif);
    if (!params) continue;

    if (route.droit && !auth.peut(route.droit)) {
      conteneur.innerHTML = `<div class="carte vide">🔒 Cet écran n'est pas accessible avec votre rôle.</div>`;
      dessinerNavigation(chemin);
      return;
    }

    dessinerNavigation(chemin);
    conteneur.innerHTML = '<p class="chargement">Chargement…</p>';
    try {
      await route.vue.afficher(conteneur, { ...params, query });
    } catch (err) {
      console.error(err);
      conteneur.innerHTML = `<div class="carte vide">❌ Une erreur est survenue : ${esc(err.message)}</div>`;
    }
    window.scrollTo(0, 0);
    return;
  }

  conteneur.innerHTML = `<div class="carte vide">Page introuvable. <a href="${pageAccueil()}">Retour à l'accueil</a></div>`;
}

/** Permet à un écran de se redessiner après une modification */
export function rafraichir() {
  router();
}

/**
 * Va vers une adresse. Si l'on y est déjà, l'écran est simplement redessiné
 * (le navigateur ne signale pas de changement quand l'adresse est identique).
 */
export function allerA(hash) {
  if (location.hash === hash) router();
  else location.hash = hash;
}

/** Démarrage de l'application */
async function demarrer() {
  await ouvrirBase();
  await chargerSiPremierLancement();
  await auth.restaurerSession();

  demarrerSynchronisation();
  auth.surveillerInactivite(() => {
    toast('Déconnecté après une période d\'inactivité', 'info');
    router();
  });

  window.addEventListener('hashchange', router);
  await router();
  majBadge();

  // Enregistrement du service worker : c'est lui qui permet d'ouvrir l'application sans réseau
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('Service worker non enregistré', err));
  }
}

demarrer();
