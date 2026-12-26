/**
 * demenagement.js — Changement d'adresse de l'application (version 0.21).
 *
 * L'application quitte GitHub Pages (le code source devient PRIVÉ sur GitHub, et GitHub Pages gratuit
 * ne publie pas un dépôt privé) pour Cloudflare Pages : https://build-tracking-pro.pages.dev
 *
 * Sur l'ANCIENNE adresse, un bandeau prévient la personne. Les données gardées sur le téléphone sont
 * propres à chaque adresse (règle des navigateurs) : il faut donc ENVOYER ses saisies au serveur
 * AVANT d'ouvrir la nouvelle adresse. Le bouton reste désactivé tant que des saisies attendent.
 * Sur la nouvelle adresse, on se connecte comme d'habitude : tout revient depuis le serveur.
 */
import { nombreEnAttente } from './sync.js';

export const NOUVELLE_ADRESSE = 'https://build-tracking-pro.pages.dev/';
const ANCIENS_HOTES = ['zenith-lab-237.github.io'];

/** Vrai si l'application est ouverte depuis l'ancienne adresse */
export const surAncienneAdresse = () => ANCIENS_HOTES.includes(location.hostname);

/** Affiche le bandeau de déménagement (ancienne adresse seulement) et le tient à jour */
export function afficherDemenagement() {
  if (!surAncienneAdresse() || document.getElementById('bandeau-demenagement')) return;
  const b = document.createElement('div');
  b.id = 'bandeau-demenagement';
  b.className = 'bandeau-maj bandeau-demenagement';
  b.setAttribute('role', 'status');
  const texte = document.createElement('span');
  const bouton = document.createElement('a');
  bouton.className = 'btn btn-petit btn-primaire';
  bouton.href = NOUVELLE_ADRESSE;
  bouton.rel = 'noopener';
  bouton.textContent = 'Ouvrir la nouvelle adresse';
  b.append(texte, bouton);
  const zone = document.getElementById('bandeau-maj');
  (zone?.parentNode || document.body).insertBefore(b, zone || document.body.firstChild);

  const maj = async () => {
    const attente = await nombreEnAttente().catch(() => 0);
    if (attente > 0) {
      texte.textContent = `L'application change d'adresse. ${attente} saisie(s) pas encore envoyée(s) : connectez-vous au réseau et attendez le badge vert, puis ouvrez la nouvelle adresse.`;
      bouton.setAttribute('aria-disabled', 'true');
      bouton.classList.add('desactive');
    } else {
      texte.textContent = 'L\'application change d\'adresse : ouvrez la nouvelle adresse, connectez-vous et installez-la sur l\'écran d\'accueil. Tout revient depuis le serveur.';
      bouton.removeAttribute('aria-disabled');
      bouton.classList.remove('desactive');
    }
  };
  bouton.addEventListener('click', (e) => { if (bouton.getAttribute('aria-disabled') === 'true') e.preventDefault(); });
  maj();
  setInterval(maj, 15000);
}
