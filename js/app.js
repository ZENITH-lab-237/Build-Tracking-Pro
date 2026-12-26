/**
 * app.js — Chef d'orchestre de l'application.
 *
 * Il fait 4 choses :
 *   1. Démarrer : ouvrir la base locale, charger la démo au 1er lancement,
 *      reprendre la session, lancer la synchronisation et le mode hors ligne.
 *   2. Le "routeur" : lire l'adresse après le # (ex. #/chantier/ch_1)
 *      et afficher l'écran (la "vue") correspondant.
 *   3. Construire les menus (barre latérale + barre du bas) selon le rôle.
 *   4. Protéger l'accès aux écrans selon les droits (côté affichage uniquement).
 */

import { ouvrirBase, choisirBase } from './db.js';
import * as plateforme from './plateforme.js';
import { chargerSiPremierLancement } from './seed.js';
import * as auth from './auth.js';
import { demarrerSynchronisation, majBadge } from './sync.js';
import { chargerEntreprise, entreprise, logoHtml } from './entreprise.js';
import { demarrerDiagnostic } from './diagnostic.js';
import { icone } from './icones.js';
import { esc, toast, initiales } from './utils.js';
import { VERSION_APP } from './version.js';
import { verifierAuDemarrage, surveillerAbsence } from './antirobot.js';
import { majAssistant } from './assistant.js';
import { afficherDemenagement } from './demenagement.js';

// Chaque écran est dans son propre fichier (js/views/...)
import * as vueCodeEntreprise from './views/code-entreprise.js';
import * as vueConnexion from './views/connexion.js';
import * as vueDeverrouillage from './views/deverrouillage.js';
import * as vueMotDePasse from './views/mot-de-passe.js';
import * as vueDoubleAuth from './views/double-auth.js';
import * as vueAccueil from './views/accueil.js';
import * as vueTableauBord from './views/tableau-bord.js';
import * as vueChantiers from './views/chantiers.js';
import * as vueChantier from './views/chantier.js';
import * as vueAchats from './views/achats.js';
import * as vueStocks from './views/stocks.js';
import * as vueRapports from './views/rapports.js';
import * as vueRapport from './views/rapport.js';
import * as vueSignalements from './views/signalements.js';
import * as vueMessagerie from './views/messagerie.js';
import { nombreNonLus, surNouveauMessage, demarrerMessagerieServeur, arreterMessagerieServeur } from './messagerie.js';
import { demarrerAppels } from './appels.js';
import * as vueHistorique from './views/historique.js';
import * as vueComptes from './views/comptes.js';
import * as vueEntreprise from './views/entreprise.js';
import * as vueMaintenance from './views/maintenance.js';
import * as vuePlateforme from './views/plateforme.js';
import * as vueParametres from './views/parametres.js';
import * as vueDocuments from './views/documents.js';
import * as vueVentes from './views/ventes.js';
import * as vueVente from './views/vente.js';

/**
 * Table des routes.
 *   motif : forme de l'adresse ; ":id" est une partie variable
 *   vue   : le module qui affiche l'écran
 *   titre : affiché dans la barre du haut
 *   droit : (optionnel) droit nécessaire, vérifié avec auth.peut()
 */
const ROUTES = [
  { motif: 'accueil', vue: vueAccueil, titre: 'Accueil' },
  { motif: 'tableau-de-bord', vue: vueTableauBord, titre: 'Tableau de bord', droit: 'voirTableauBord' },
  { motif: 'chantiers', vue: vueChantiers, titre: 'Chantiers' },
  { motif: 'chantier/:id', vue: vueChantier, titre: 'Chantier' },
  { motif: 'achats', vue: vueAchats, titre: 'Achats', droit: 'voirAchatsStocks' },
  { motif: 'stocks', vue: vueStocks, titre: 'Stock', droit: 'voirAchatsStocks' },
  { motif: 'rapports', vue: vueRapports, titre: 'Rapports journaliers' },
  { motif: 'rapport/:id', vue: vueRapport, titre: 'Rapport journalier' }, // ":id" = "nouveau" pour créer
  { motif: 'signalements', vue: vueSignalements, titre: 'Signalements' },
  { motif: 'messagerie', vue: vueMessagerie, titre: 'Messagerie' },
  { motif: 'messagerie/:id', vue: vueMessagerie, titre: 'Messagerie' },
  { motif: 'historique', vue: vueHistorique, titre: 'Historique', droit: 'voirHistorique' },
  { motif: 'comptes', vue: vueComptes, titre: 'Comptes utilisateurs', droit: 'gererComptes' },
  { motif: 'entreprise', vue: vueEntreprise, titre: 'Profil de l\'entreprise', droit: 'gererEntreprise' },
  { motif: 'maintenance', vue: vueMaintenance, titre: 'Maintenance', droit: 'maintenance' },
  { motif: 'plateforme', vue: vuePlateforme, titre: 'Espace concepteurs', droit: 'gererPlateforme' },
  { motif: 'ventes', vue: vueVentes, titre: 'Ventes', droit: ['voirVentes', 'voirStockProduits'] },
  { motif: 'vente/:id', vue: vueVente, titre: 'Vente', droit: 'voirVentes' },
  { motif: 'documents', vue: vueDocuments, titre: 'Documents', droit: 'voirDocuments' },
  { motif: 'parametres', vue: vueParametres, titre: 'Mon compte' },
  { motif: 'parametres/double-auth', vue: vueDoubleAuth, titre: 'Double authentification' },
];

/**
 * Entrées de menu. "visible" décide, pour un utilisateur, si l'entrée apparaît.
 * Le menu ne montre que ce que le rôle peut utiliser.
 */
/** Comptes "techniques" (maintenance, concepteurs) : ils ne travaillent pas sur les chantiers */
const technique = (u) => ['developpeur', 'concepteur'].includes(u.role);
/** Comptes des ventes (v0.18) : ils ne travaillent pas sur les chantiers */
const horsChantier = (u) => technique(u) || ['commercial', 'responsable_production'].includes(u.role);

const MENU = [
  { chemin: 'plateforme', icone: 'entreprise', texte: 'Entreprises clientes', court: 'Clients', visible: (u) => auth.peut('gererPlateforme', u) },
  { chemin: 'tableau-de-bord', icone: 'tableau', texte: 'Tableau de bord', court: 'Tableau', visible: (u) => auth.peut('voirTableauBord', u) },
  { chemin: 'accueil', icone: 'accueil', texte: 'Accueil', court: 'Accueil', visible: (u) => !auth.peut('voirTableauBord', u) && !horsChantier(u) },
  { chemin: 'chantiers', icone: 'chantier', texte: 'Chantiers', court: 'Chantiers', visible: (u) => !horsChantier(u) && u.role !== 'equipe' },
  { chemin: 'achats', icone: 'achats', texte: 'Achats', court: 'Achats', visible: (u) => auth.peut('voirAchatsStocks', u) },
  { chemin: 'stocks', icone: 'stock', texte: 'Stock', court: 'Stock', visible: (u) => auth.peut('voirAchatsStocks', u) },
  { chemin: 'ventes', icone: 'depense', texte: 'Ventes', court: 'Ventes', visible: (u) => auth.peut('voirVentes', u) || auth.peut('voirStockProduits', u) },
  { chemin: 'rapports', icone: 'rapport', texte: 'Rapports journaliers', court: 'Rapports', visible: (u) => !horsChantier(u) },
  { chemin: 'messagerie', icone: 'message', texte: 'Messagerie', court: 'Messages', visible: () => true },
  { chemin: 'signalements', icone: 'cloche', texte: 'Signalements', court: 'Signaler', visible: (u) => !horsChantier(u) },
  { chemin: 'documents', icone: 'document', texte: 'Documents', court: 'Documents', visible: (u) => auth.peut('voirDocuments', u) },
  { chemin: 'historique', icone: 'historique', texte: 'Historique', court: 'Historique', visible: (u) => auth.peut('voirHistorique', u) },
  { chemin: 'comptes', icone: 'utilisateurs', texte: 'Comptes utilisateurs', court: 'Comptes', visible: (u) => auth.peut('gererComptes', u) },
  { chemin: 'entreprise', icone: 'entreprise', texte: 'Entreprise', court: 'Entreprise', visible: (u) => auth.peut('gererEntreprise', u) },
  { chemin: 'maintenance', icone: 'maintenance', texte: 'Maintenance', court: 'Maintenance', visible: (u) => auth.peut('maintenance', u) },
];

/** Entrées de menu visibles pour l'utilisateur connecté (utilisé par l'écran "Plus") */
export function entreesMenu(u = auth.utilisateurCourant()) {
  return u ? MENU.filter((m) => m.visible(u)) : [];
}

/** Thème d'affichage choisi par l'utilisateur : 'clair', 'sombre' ou 'auto' (suit le téléphone) */
export function appliquerTheme(theme = localStorage.getItem('btp_theme') || 'auto') {
  const racine = document.documentElement;
  if (theme === 'auto') racine.removeAttribute('data-theme');
  else racine.dataset.theme = theme === 'sombre' ? 'dark' : 'light';
}

/** Sur téléphone : les 4 entrées les plus utiles par rôle (+ "Plus" qui donne accès au reste) */
const PRIORITES_MOBILE = {
  terrain: ['accueil', 'rapports', 'messagerie', 'stocks'],
  logistique: ['accueil', 'stocks', 'achats', 'messagerie'],
  direction: ['tableau-de-bord', 'chantiers', 'achats', 'messagerie'],
  secretariat: ['accueil', 'chantiers', 'messagerie', 'rapports'],
  equipe: ['accueil', 'messagerie', 'signalements', 'rapports'],
  technique: ['maintenance', 'messagerie', 'comptes', 'entreprise'],
  concepteurs: ['plateforme', 'messagerie', 'comptes', 'maintenance'],
};
const GROUPE_MOBILE = {
  dg: 'direction', daf: 'direction', comptable: 'direction', directeur_technique: 'direction', directeur_travaux: 'direction',
  secretaire: 'secretariat', conducteur: 'terrain', chef_chantier: 'terrain', qhse: 'terrain',
  responsable_achats: 'logistique', magasinier: 'logistique', responsable_materiel: 'logistique',
  equipe: 'equipe', developpeur: 'technique', concepteur: 'concepteurs',
};

/** Page d'arrivée après connexion, selon le rôle */
export function pageAccueil(u = auth.utilisateurCourant()) {
  if (auth.peut('gererPlateforme', u)) return '#/plateforme';
  if (auth.peut('maintenance', u)) return '#/maintenance';
  if (['commercial', 'responsable_production'].includes(u?.role)) return '#/ventes';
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

/** Quelle entrée de menu est "active" pour une adresse donnée ? */
function entreeActive(chemin) {
  const racine = chemin.split('/')[0];
  // Les fiches détaillées allument l'entrée de leur liste
  const alias = { chantier: 'chantiers', rapport: 'rapports', vente: 'ventes' };
  return alias[racine] || racine;
}

/**
 * Dessine la barre latérale (ordinateur) et la barre du bas (téléphone).
 * chemin = null : menus masqués (écrans obligatoires avant d'entrer : code, mot de passe).
 */
function dessinerNavigation(chemin) {
  const u = auth.utilisateurCourant();
  const laterale = document.getElementById('laterale');
  const nav = document.getElementById('nav-bas');
  const marque = document.getElementById('entete-marque');
  if (!u || chemin === null) { laterale.hidden = true; nav.hidden = true; return; }

  const actif = entreeActive(chemin);
  const entrees = MENU.filter((m) => m.visible(u));
  const ent = entreprise();

  // --- Barre latérale ---
  laterale.hidden = false;
  laterale.innerHTML = `
    <div class="laterale-marque">
      ${logoHtml(38)}
      <div><strong>${esc(ent.sigle)}</strong><small>Build Tracking Pro</small></div>
    </div>
    <nav class="laterale-nav">
      ${entrees.map((m) => `
        <a href="#/${m.chemin}" class="${actif === m.chemin ? 'actif' : ''}" ${actif === m.chemin ? 'aria-current="page"' : ''}>
          ${icone(m.icone)}<span>${esc(m.texte)}</span>
        </a>`).join('')}
    </nav>
    <a class="laterale-profil ${actif === 'parametres' ? 'actif' : ''}" href="#/parametres">
      <span class="avatar">${esc(initiales(u.nom))}</span>
      <span class="laterale-profil-texte"><strong>${esc(u.nom)}</strong><small>${esc(u.fonction || auth.ROLES[u.role]?.libelle)}</small></span>
      ${icone('reglages', 18)}
    </a>`;

  // --- Barre du bas : 4 entrées prioritaires + "Plus" ---
  const priorites = PRIORITES_MOBILE[GROUPE_MOBILE[u.role]] || [];
  const mobiles = priorites.map((c) => entrees.find((m) => m.chemin === c)).filter(Boolean).slice(0, 4);
  nav.hidden = false;
  nav.innerHTML = [...mobiles, { chemin: 'parametres', icone: 'menu', court: 'Plus' }].map((m) => `
    <a href="#/${m.chemin}" class="${actif === m.chemin ? 'actif' : ''}" ${actif === m.chemin ? 'aria-current="page"' : ''}>
      ${icone(m.icone, 22)}<span>${esc(m.court)}</span>
    </a>`).join('');

  // --- Logo dans la barre du haut (téléphone) ---
  marque.innerHTML = logoHtml(30);
  majPastilleMessagerie();
}

/** Pastille du nombre de messages non lus sur l'entrée "Messagerie" des menus */
export async function majPastilleMessagerie() {
  const n = await nombreNonLus(auth.utilisateurCourant()).catch(() => 0);
  document.querySelectorAll('a[href="#/messagerie"]').forEach((a) => {
    a.querySelector('.pastille-menu')?.remove();
    if (n) a.insertAdjacentHTML('beforeend', `<span class="pastille-menu" aria-label="${n} message(s) non lu(s)">${n > 99 ? '99+' : n}</span>`);
  });
}

/**
 * Le routeur : appelé au démarrage et à chaque changement d'adresse.
 */
async function router() {
  const conteneur = document.getElementById('app');
  const [chemin, requete = ''] = location.hash.replace(/^#\/?/, '').split('?');
  const query = Object.fromEntries(new URLSearchParams(requete));
  const u = auth.utilisateurCourant();
  const entete = document.getElementById('entete');
  document.body.classList.toggle('connecte', Boolean(u));
  majAssistant(); // boule de l'assistant IA : visible seulement pour une personne connectée (v0.13)

  // Aucune entreprise choisie : on demande d'abord le code entreprise
  if (!plateforme.codeCourant()) {
    entete.hidden = true;
    document.body.classList.remove('connecte');
    dessinerNavigation('');
    return vueCodeEntreprise.afficher(conteneur, {}, async (code) => {
      await ouvrirEntreprise(code);
      allerA('#/');
    });
  }

  // Session verrouillée (connexion rapide choisie) : PIN, empreinte ou code (v0.12)
  if (!u && auth.compteVerrouille()) {
    entete.hidden = true;
    dessinerNavigation('');
    return vueDeverrouillage.afficher(conteneur, {}, (userConnecte) => (userConnecte ? allerA(pageAccueil(userConnecte)) : router()));
  }

  // Pas connecté : écran de connexion obligatoire
  if (!u) {
    entete.hidden = true;
    dessinerNavigation('');
    return vueConnexion.afficher(conteneur, {}, (userConnecte) => allerA(pageAccueil(userConnecte)));
  }

  // Compte concepteur : code de double authentification obligatoire avant TOUT autre écran
  // (y compris le changement de mot de passe, que le serveur refuse sans ce code)
  if (auth.doubleAuthRequise(u)) {
    entete.hidden = true;
    dessinerNavigation(null); // aucun menu tant que le code n'est pas vérifié
    document.body.classList.remove('connecte');
    return vueDoubleAuth.afficher(conteneur, {}, () => allerA(pageAccueil()));
  }

  // Mot de passe temporaire : changement obligatoire avant d'aller plus loin
  if (u.doitChangerMdp) {
    entete.hidden = true;
    dessinerNavigation(null);
    document.body.classList.remove('connecte');
    return vueMotDePasse.afficher(conteneur, { force: true }, () => allerA(pageAccueil()));
  }

  entete.hidden = false;

  // Adresse vide : page d'accueil du rôle
  if (!chemin) { location.replace(pageAccueil()); return; }

  for (const route of ROUTES) {
    const params = correspond(chemin, route.motif);
    if (!params) continue;

    dessinerNavigation(chemin);
    document.getElementById('entete-titre').textContent = route.titre;

    // droit : un nom, ou une liste (il suffit d'en avoir un)
    if (route.droit && ![].concat(route.droit).some((d) => auth.peut(d))) {
      conteneur.innerHTML = etatVide('cadenas', 'Accès réservé', 'Cet écran n\'est pas accessible avec votre rôle.');
      return;
    }

    conteneur.innerHTML = '<p class="chargement"><span class="roue"></span>Chargement…</p>';
    try {
      await route.vue.afficher(conteneur, { ...params, query });
    } catch (err) {
      console.error(err);
      conteneur.innerHTML = etatVide('critique', 'Une erreur est survenue', esc(err.message)); // message échappé (audit A9)
    }
    window.scrollTo(0, 0);
    return;
  }

  dessinerNavigation(chemin);
  conteneur.innerHTML = etatVide('recherche', 'Page introuvable', `<a href="${pageAccueil()}">Retour à l'accueil</a>`);
}

/** Bloc "état vide" réutilisable (aucune donnée, accès refusé...). ⚠️ "texte" est du HTML : y passer esc(...) pour tout texte venant des données. */
export function etatVide(nomIcone, titre, texte = '') {
  return `<div class="vide">${icone(nomIcone, 32)}<strong>${esc(titre)}</strong>${texte ? `<p>${texte}</p>` : ''}</div>`;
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

/**
 * Service worker : permet d'ouvrir l'application sans réseau.
 * Quand une nouvelle version est publiée, un bandeau propose de recharger.
 */
function enregistrerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  // Noté AVANT l'enregistrement : à la toute première visite il n'y a pas encore de version
  // installée (le nouveau service worker prend la main tout de suite, sans être une « mise à jour »)
  const dejaInstallee = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    if (!reg) return;
    reg.addEventListener('updatefound', () => {
      const nouveau = reg.installing;
      nouveau?.addEventListener('statechange', () => {
        // "controller" existe : une ancienne version tournait déjà, c'est donc une mise à jour
        if (nouveau.state === 'activated' && dejaInstallee) {
          document.getElementById('bandeau-maj').hidden = false;
        }
      });
    });
  }).catch((err) => console.warn('Service worker non enregistré', err));

  document.getElementById('btn-maj').addEventListener('click', () => location.reload());
}

/** Démarrage de l'application */
/**
 * Ouvre les données d'une entreprise cliente (après saisie ou lecture du code entreprise) :
 * sa base, son profil (nom, logo, couleur) et, si elle est encore valide, la session.
 */
export async function ouvrirEntreprise(code) {
  plateforme.definirCodeCourant(code);
  choisirBase(code);
  await ouvrirBase();
  await chargerSiPremierLancement(code);
  await chargerEntreprise();
  await auth.restaurerSession();
  majBadge();
}

/** Revient à l'écran du code entreprise (changer d'entreprise sur cet appareil) */
export async function changerEntreprise() {
  arreterMessagerieServeur();
  await auth.deconnecter();
  plateforme.oublierCode();
  plateforme.definirCodeCourant(null);
  choisirBase(null);
  allerA('#/');
}

async function demarrer() {
  demarrerDiagnostic();
  appliquerTheme();
  await plateforme.preparerRegistre();

  // Code entreprise mémorisé lors d'un lancement précédent : on ouvre directement cette entreprise
  const code = plateforme.codeMemorise();
  if (code && await plateforme.trouverEntreprise(code)) await ouvrirEntreprise(code);
  else plateforme.oublierCode();

  // Page « Vérification de sécurité » (Cloudflare) AVANT d'afficher l'application, si personne
  // n'est connecté depuis plus de 30 minutes ; puis surveillance des déconnexions (v0.11)
  // (une session verrouillée compte comme « connecté » : PIN / empreinte suffisent)
  await verifierAuDemarrage(() => Boolean(auth.utilisateurCourant() || auth.compteVerrouille()));
  surveillerAbsence();

  demarrerSynchronisation();
  // v0.21 : ancienne adresse (GitHub Pages) → bandeau « l'application change d'adresse »
  afficherDemenagement();
  auth.surveillerInactivite((verrouillee) => {
    toast(verrouillee ? 'Application verrouillée après une période d\'inactivité' : 'Déconnecté après une période d\'inactivité', 'info');
    router();
  });

  window.addEventListener('hashchange', router);
  // Messages lus ou reçus : la pastille du menu se met à jour
  surNouveauMessage(() => majPastilleMessagerie(), 'menu');
  // Serveur connecté : temps réel de la messagerie et envoi des messages écrits hors ligne
  demarrerMessagerieServeur();
  // Appels vocaux : écoute des appels entrants dès que le serveur est connecté
  demarrerAppels();
  window.addEventListener('btp:serveur-connecte', () => {
    majPastilleMessagerie();
    // La messagerie ouverte en mode local passe en mode serveur : on la recharge
    // (seulement la liste : on n'interrompt jamais une conversation en cours d'écriture)
    if (location.hash === '#/messagerie') router();
  });
  window.addEventListener('btp:donnees-modifiees', () => majPastilleMessagerie());
  // Le serveur demande le code de double authentification (compte qui l'a activée) : écran du code
  window.addEventListener('btp:code-requis', () => router());
  // Données reçues du serveur (modifiées par un autre téléphone) : l'écran est redessiné,
  // sauf si la personne est en train de saisir (fenêtre ouverte, champ actif, rapport, messagerie)
  window.addEventListener('btp:donnees-serveur', () => {
    const saisie = document.querySelector('dialog[open]') || document.activeElement?.matches?.('input, textarea, select')
      || /^#\/(rapport\/|messagerie|parametres)/.test(location.hash);
    if (!saisie && auth.utilisateurCourant()) router();
    majBadge();
  });
  await router();
  // Démarrage réussi : on retire l'écran de secours (voir index.html)
  window.__btpDemarre = true;
  document.getElementById('secours')?.remove();
  majBadge();
  enregistrerServiceWorker();
}

demarrer().catch((err) => {
  console.error('Démarrage impossible', err);
  // Même en cas d'échec, on vérifie s'il existe une version plus récente (elle corrige peut-être
  // le problème) : sinon le téléphone resterait bloqué sur la version en panne.
  navigator.serviceWorker?.getRegistration().then((reg) => reg?.update()).catch(() => {});
  document.getElementById('app').innerHTML = etatVide('critique', 'Démarrage impossible',
    `${esc(err.message || err)} (version ${esc(VERSION_APP)}).<br>Touchez « Réparer » : l'application est retéléchargée.
     Les données déjà envoyées au serveur ne sont pas perdues.<br><br>
     <button type="button" class="btn btn-primaire" id="btn-reparer-demarrage">Réparer</button>`);
  // Réparer : nouvelle version de l'application ET base locale de l'entreprise remise à zéro
  // (elle revient du serveur) — la cause la plus probable d'un échec au démarrage.
  document.getElementById('btn-reparer-demarrage')?.addEventListener('click', async () => {
    try {
      const code = plateforme.codeMemorise();
      if (code) { const { effacerDonneesLocales } = await import('./db.js'); await effacerDonneesLocales(code); }
      for (const cle of Object.keys(localStorage)) if (/^btp_(curseur_sync|import_|donnees_illisibles|chiffre_)/.test(cle)) localStorage.removeItem(cle);
      if (window.caches) for (const c of await caches.keys()) await caches.delete(c);
      for (const r of (await navigator.serviceWorker?.getRegistrations()) || []) await r.unregister();
    } catch (e) { console.warn('Réparation incomplète', e); }
    location.reload();
  });
});
