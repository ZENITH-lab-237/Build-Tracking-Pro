/**
 * antirobot.js — Vérification « vraie personne » Cloudflare Turnstile (versions 0.10 à 0.11).
 *
 * 1. PAGE DE VÉRIFICATION (v0.11) : à l'ouverture de l'application, une page « Vérification de
 *    sécurité » s'affiche AVANT l'application. Cloudflare vérifie que c'est une personne (le plus
 *    souvent sans clic ; s'il a un doute, il demande de cocher « Je suis humain »). L'application
 *    ne se charge qu'après. Elle est redemandée quand on est resté DÉCONNECTÉ de son compte plus
 *    de 30 minutes et qu'on revient pour se reconnecter. Tant qu'une personne est connectée,
 *    la page ne s'affiche pas.
 *
 * 2. JETONS POUR LE SERVEUR (v0.10) : les deux portes d'entrée du serveur exigent un jeton
 *    Cloudflare à usage unique :
 *      - connexion : vérifié par Supabase Auth lui-même (« Captcha protection » de Supabase) ;
 *      - code entreprise : vérifié par la fonction serveur « code-entreprise ».
 *    Le jeton obtenu sur la page de vérification est gardé 4 minutes et sert à la première de ces
 *    demandes (pas de deuxième vérification juste après). Ensuite, un cadre Cloudflare s'affiche
 *    en bas de l'écran pendant la demande.
 *
 * La page de vérification est un confort et un frein ; la vraie protection est le contrôle du
 * jeton par le SERVEUR (un programme qui sauterait la page serait refusé par le serveur).
 *
 * Sans réseau, pas de page de vérification : l'application doit rester utilisable sur les
 * chantiers sans réseau (aucune donnée du serveur n'est accessible hors ligne de toute façon).
 *
 * La « clé du site » ci-dessous est PUBLIQUE (faite pour être dans l'application). La clé SECRÈTE
 * correspondante est seulement dans Supabase (jamais dans le code).
 */
import { icone } from './icones.js';

/** Clé publique du widget « Build Tracking Pro » (Cloudflare → Turnstile) */
export const CLE_SITE_TURNSTILE = '0x4AAAAAAGbDhaW3t8TCOJHs';

const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
const DELAI_MS = 25000;            // sans réponse de Cloudflare au-delà : abandon (réseau très lent)
const DELAI_HUMAIN_MS = 180000;    // case à cocher affichée : temps laissé à la personne
const ABSENCE_MAX_MS = 30 * 60 * 1000; // plus de 30 min déconnecté : nouvelle vérification
const DUREE_JETON_MS = 4 * 60 * 1000;  // un jeton Cloudflare vaut 5 min : on le garde 4 min au plus
// Dernier moment où l'on était « en règle » (date en ms) : vérification réussie, ou personne
// connectée à son compte (mis à jour tant qu'elle l'est). Au-delà de 30 min : nouvelle vérification.
const CLE_ACTIVITE = 'btp_antirobot_activite';

let chargement = null;    // promesse de chargement du script Cloudflare (une seule fois)
let reserve = null;       // { jeton, date } : jeton de la page de vérification, pas encore utilisé
let porteOuverte = null;  // promesse de la page de vérification affichée (une seule à la fois)

/** Charge le script Cloudflare à la première utilisation */
function chargerScript() {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (!chargement) {
    chargement = new Promise((resoudre, rejeter) => {
      const s = document.createElement('script');
      s.src = SCRIPT;
      s.async = true;
      s.onload = () => (window.turnstile ? resoudre(window.turnstile) : rejeter(new Error('Turnstile absent')));
      s.onerror = () => { chargement = null; s.remove(); rejeter(new Error('Turnstile injoignable')); };
      document.head.appendChild(s);
    });
  }
  return chargement;
}

/**
 * Affiche le cadre Cloudflare dans `cadre` et attend le verdict.
 * Renvoie { jeton, raison } : raison = 'ok', 'hors_ligne', 'injoignable' (Cloudflare non joint),
 * 'refuse' (Cloudflare n'a pas validé) ou 'delai' (pas de réponse à temps).
 */
async function verifier(cadre, action) {
  if (!navigator.onLine) return { jeton: '', raison: 'hors_ligne' };
  let ts;
  try { ts = await chargerScript(); } catch { return { jeton: '', raison: 'injoignable' }; }
  let id = null;
  try {
    return await new Promise((resoudre) => {
      let minuterie = null;
      const fin = (jeton, raison) => { clearTimeout(minuterie); resoudre({ jeton: jeton || '', raison }); };
      minuterie = setTimeout(() => fin('', 'delai'), DELAI_MS);
      id = ts.render(cadre, {
        sitekey: CLE_SITE_TURNSTILE,
        action,
        appearance: 'always',
        language: 'fr',
        'refresh-expired': 'never',
        // Jeton obtenu : on laisse « Réussi » affiché un instant avant de continuer
        callback: (jeton) => { clearTimeout(minuterie); setTimeout(() => fin(jeton, 'ok'), 700); },
        // Cloudflare affiche la case « Je suis humain » : on laisse le temps à la personne
        'before-interactive-callback': () => { clearTimeout(minuterie); minuterie = setTimeout(() => fin('', 'delai'), DELAI_HUMAIN_MS); },
        'error-callback': () => { fin('', 'refuse'); return true; },
        'timeout-callback': () => fin('', 'delai'),
        'unsupported-callback': () => fin('', 'refuse'),
      });
    });
  } catch {
    return { jeton: '', raison: 'injoignable' };
  } finally {
    try { if (id !== null) ts.remove(id); } catch { /* déjà retiré */ }
  }
}

/* ----------------------------------------------------------------------------------------------
 * 1. Page de vérification
 * -------------------------------------------------------------------------------------------- */

/** Note « en règle maintenant » */
function noterActivite() { localStorage.setItem(CLE_ACTIVITE, String(Date.now())); }
/** Plus de 30 minutes depuis la dernière vérification / la déconnexion (ou jamais vérifié) ? */
const absenceDepassee = () => Date.now() - Number(localStorage.getItem(CLE_ACTIVITE) || 0) > ABSENCE_MAX_MS;

const MESSAGES = {
  injoignable: 'Impossible de joindre Cloudflare. Vérifiez la connexion internet puis touchez « Réessayer ».',
  delai: 'La vérification n\'a pas abouti à temps. Touchez « Réessayer ».',
  refuse: 'Cloudflare n\'a pas pu confirmer que vous êtes une personne. Touchez « Réessayer » ; si cela se répète, rechargez la page.',
};

/**
 * Affiche la page de vérification par-dessus tout et ne rend la main qu'une fois la
 * vérification réussie (ou si le téléphone n'a pas de réseau).
 */
export function porteAntiRobot() {
  if (porteOuverte) return porteOuverte;
  porteOuverte = (async () => {
    window.__btpPorte = true; // l'écran de secours (secours.js) attend la fin de la vérification
    const page = document.createElement('section');
    page.id = 'porte-antirobot';
    page.className = 'porte-antirobot';
    page.setAttribute('role', 'dialog');
    page.setAttribute('aria-modal', 'true');
    page.setAttribute('aria-labelledby', 'porte-titre');
    page.innerHTML = `
      <div class="porte-carte">
        <div class="porte-marque"><img src="icons/icon.svg" alt="" width="40" height="40"><strong>Build Tracking Pro</strong></div>
        <div class="porte-icone">${icone('bouclier', 28)}</div>
        <h1 id="porte-titre">Vérification de sécurité</h1>
        <p class="porte-texte">Cloudflare vérifie que vous êtes une personne et non un programme automatique.
          Cela prend quelques secondes. Si une case s'affiche, cochez-la.</p>
        <div class="porte-cadre" id="porte-cadre"></div>
        <p class="porte-etat" id="porte-etat" role="status">Vérification en cours…</p>
        <button type="button" class="btn btn-primaire btn-bloc" id="porte-reessayer" hidden>Réessayer</button>
        <p class="porte-note">Protection anti-robot par Cloudflare Turnstile. Redemandée après 30 minutes déconnecté de votre compte.</p>
      </div>`;
    document.body.appendChild(page);
    // Le reste de la page ne doit pas recevoir le clavier pendant la vérification
    const app = document.getElementById('app');
    app?.setAttribute('inert', '');
    const etat = page.querySelector('#porte-etat');
    const bouton = page.querySelector('#porte-reessayer');
    try {
      for (;;) {
        bouton.hidden = true;
        etat.textContent = 'Vérification en cours…';
        etat.classList.remove('porte-erreur');
        const cadre = document.createElement('div');
        page.querySelector('#porte-cadre').replaceChildren(cadre);
        const { jeton, raison } = await verifier(cadre, 'ouverture');
        if (jeton || raison === 'hors_ligne') {
          if (jeton) reserve = { jeton, date: Date.now() };
          etat.textContent = raison === 'hors_ligne' ? 'Pas de réseau : ouverture en mode hors ligne.' : 'Vérification réussie.';
          noterActivite();
          return;
        }
        // Échec : la personne réessaie (le cadre Cloudflare est recréé)
        etat.textContent = MESSAGES[raison] || MESSAGES.refuse;
        etat.classList.add('porte-erreur');
        bouton.hidden = false;
        bouton.focus();
        await new Promise((r) => bouton.addEventListener('click', r, { once: true }));
      }
    } finally {
      app?.removeAttribute('inert');
      page.classList.add('porte-sortie');
      setTimeout(() => page.remove(), 250);
      window.__btpPorte = false;
      porteOuverte = null;
    }
  })();
  return porteOuverte;
}

let estConnecte = () => false; // fourni par l'application : une personne est-elle connectée ?

/** Faut-il la page de vérification maintenant ? (personne de connecté depuis plus de 30 min) */
const verificationDue = () => !porteOuverte && !estConnecte() && absenceDepassee() && navigator.onLine;

/**
 * Au démarrage, AVANT d'afficher l'application : page de vérification si personne n'est connecté
 * et que la dernière vérification ou déconnexion date de plus de 30 minutes (ou n'a jamais eu lieu).
 * @param {() => boolean} connecte  vrai si une personne est connectée à son compte
 */
export async function verifierAuDemarrage(connecte) {
  estConnecte = connecte;
  if (verificationDue()) await porteAntiRobot();
  else if (estConnecte()) noterActivite();
}

/**
 * Pendant l'utilisation :
 *  - tant qu'une personne est connectée, on note régulièrement « en règle » (sa déconnexion,
 *    manuelle ou automatique, fixe donc le départ des 30 minutes) ;
 *  - déconnecté depuis plus de 30 minutes : au retour sur l'application ou au premier geste
 *    (pour se reconnecter), la page de vérification revient par-dessus l'écran de connexion.
 */
export function surveillerAbsence() {
  const noterSiConnecte = () => { if (estConnecte() && !porteOuverte) noterActivite(); };
  setInterval(() => { if (document.visibilityState === 'visible') noterSiConnecte(); }, 60000);
  let dernierEnregistrement = 0;
  const geste = (e) => {
    if (verificationDue()) {
      // Le geste qui « réveille » l'application ne doit pas agir sur l'écran caché derrière
      e.preventDefault?.(); e.stopPropagation?.();
      porteAntiRobot();
      return;
    }
    if (Date.now() - dernierEnregistrement > 20000) { dernierEnregistrement = Date.now(); noterSiConnecte(); }
  };
  for (const type of ['pointerdown', 'keydown']) window.addEventListener(type, geste, { capture: true });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { noterSiConnecte(); return; }
    if (verificationDue()) porteAntiRobot();
  });
  // Déconnexion (bouton ou inactivité) : point de départ des 30 minutes
  window.addEventListener('btp:serveur-deconnecte', () => noterActivite());
}

/* ----------------------------------------------------------------------------------------------
 * 2. Jetons pour le serveur
 * -------------------------------------------------------------------------------------------- */

/** Zone en bas de l'écran où s'affiche le cadre Cloudflare pendant une demande au serveur */
function zone() {
  let z = document.getElementById('zone-antirobot');
  if (!z) {
    z = document.createElement('div');
    z.id = 'zone-antirobot';
    z.className = 'zone-antirobot';
    z.setAttribute('aria-live', 'polite');
    z.setAttribute('aria-label', 'Vérification anti-robot Cloudflare');
    document.body.appendChild(z);
  }
  return z;
}

/**
 * Demande un jeton anti-robot pour le serveur (chaque jeton ne sert qu'une fois).
 * Utilise d'abord le jeton de la page de vérification s'il est récent.
 * Renvoie '' si c'est impossible (hors ligne, Cloudflare injoignable, délai dépassé).
 * @param {string} action  nom de l'action ("connexion", "code") — visible dans les statistiques Cloudflare
 */
export async function jetonAntiRobot(action = 'connexion') {
  if (reserve) {
    const { jeton, date } = reserve;
    reserve = null; // usage unique
    if (Date.now() - date < DUREE_JETON_MS) return jeton;
  }
  const cadre = document.createElement('div');
  zone().appendChild(cadre);
  try {
    return (await verifier(cadre, action)).jeton;
  } finally {
    cadre.remove();
  }
}
