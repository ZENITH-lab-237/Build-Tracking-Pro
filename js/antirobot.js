/**
 * antirobot.js — Vérification « vraie personne » Cloudflare Turnstile (version 0.10).
 *
 * Protège les deux portes d'entrée du serveur contre les programmes qui essaient des milliers
 * de codes ou de mots de passe : l'écran « code entreprise » et la connexion.
 *
 * Fonctionnement : un petit cadre Cloudflare (invisible le plus souvent) observe le navigateur et
 * délivre un JETON à usage unique. Le serveur le fait vérifier par Cloudflare avant de répondre :
 *   - connexion : vérifié par Supabase Auth lui-même (« Captcha protection » activée dans Supabase) ;
 *   - code entreprise : vérifié par la fonction serveur « code-entreprise ».
 * Depuis la v0.10.1 le cadre Cloudflare est TOUJOURS affiché pendant la vérification (en bas de
 * l'écran) : « Vérification… » puis « Réussi » ; si Cloudflare a un doute, il demande de cocher
 * la case « Je suis humain ». C'est Cloudflare qui décide s'il faut cocher, pas l'application.
 *
 * Hors ligne, ou si Cloudflare ne répond pas, on renvoie un jeton vide : l'application continue
 * (la connexion locale sur le téléphone n'a pas besoin du serveur) ; c'est le serveur qui refusera
 * s'il exige le jeton.
 *
 * La « clé du site » ci-dessous est PUBLIQUE (faite pour être dans l'application). La clé SECRÈTE
 * correspondante est seulement dans Supabase (jamais dans le code).
 */

/** Clé publique du widget « Build Tracking Pro » (Cloudflare → Turnstile) */
export const CLE_SITE_TURNSTILE = '0x4AAAAAAGbDhaW3t8TCOJHs';

const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
const DELAI_MS = 20000;        // vérification invisible : au-delà, on abandonne (réseau très lent) -> jeton vide
const DELAI_HUMAIN_MS = 120000; // case à cocher affichée : temps laissé à la personne

let chargement = null; // promesse de chargement du script Cloudflare (une seule fois)

/** Charge le script Cloudflare à la première utilisation (pas au démarrage : économie de données) */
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

/** Zone en bas de l'écran où Cloudflare affiche sa case, seulement quand il en a besoin */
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
 * Demande un jeton anti-robot neuf (chaque jeton ne sert qu'une fois).
 * Renvoie '' si c'est impossible (hors ligne, Cloudflare injoignable, délai dépassé).
 * @param {string} action  nom de l'action ("connexion", "code") — visible dans les statistiques Cloudflare
 */
export async function jetonAntiRobot(action = 'connexion') {
  if (!navigator.onLine || !CLE_SITE_TURNSTILE) return '';
  let ts;
  try { ts = await chargerScript(); } catch { return ''; }
  const conteneur = zone();
  const cadre = document.createElement('div');
  conteneur.appendChild(cadre);
  let id = null;
  try {
    return await new Promise((resoudre) => {
      // Jeton obtenu : on laisse « Réussi » affiché un instant avant de continuer
      const fin = (jeton) => { clearTimeout(minuterie); setTimeout(() => resoudre(jeton || ''), jeton ? 900 : 0); };
      let minuterie = setTimeout(() => fin(''), DELAI_MS);
      id = ts.render(cadre, {
        sitekey: CLE_SITE_TURNSTILE,
        action,
        appearance: 'always', // cadre visible : la personne voit la vérification anti-robot
        language: 'fr',
        'refresh-expired': 'never',
        callback: (jeton) => fin(jeton),
        // Cloudflare affiche la case « Je suis humain » : on laisse 2 minutes à la personne pour la cocher
        'before-interactive-callback': () => { clearTimeout(minuterie); minuterie = setTimeout(() => fin(''), DELAI_HUMAIN_MS); },
        'error-callback': () => { fin(''); return true; },
        'timeout-callback': () => fin(''),
        'unsupported-callback': () => fin(''),
      });
    });
  } catch {
    return '';
  } finally {
    try { if (id !== null) ts.remove(id); } catch { /* déjà retiré */ }
    cadre.remove();
  }
}
