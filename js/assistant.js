/**
 * assistant.js — Assistant IA de Build Tracking Pro (version 0.13).
 *
 * L'assistant s'ouvre depuis une petite BOULE DE PARTICULES flottante (en bas à droite) faite de trois
 * matières qui ne se mélangent pas : briques (haut), eau (milieu) et sable (bas). Chaque bande tourne à
 * sa propre vitesse, sans jamais se mélanger aux autres. Un toucher fait apparaître ses options autour
 * d'elle ; une fenêtre de discussion s'ouvre ensuite.
 *
 * Les réponses viennent de la fonction serveur « assistant-ia » (IA gratuite Cloudflare Workers AI,
 * ou Claude si un budget est configuré) :
 *   - « donnees » : l'assistant reçoit un résumé chiffré de ce que la personne a le droit de voir ;
 *   - « support » : questions sur l'utilisation de l'application (moins cher).
 * La conversation reste en mémoire sur l'appareil (jamais enregistrée) et s'efface à la déconnexion.
 * Réseau nécessaire. L'assistant ne modifie jamais rien.
 */
import * as auth from './auth.js';
import * as serveur from './serveur.js';
import { icone } from './icones.js';
import { esc } from './utils.js';

/* ============================================================================================
 * 1. La boule de particules (dessin sur <canvas>)
 * ============================================================================================ */

// Les trois matières : couleurs et forme de chaque grain
const MATIERES = {
  brique: { couleurs: ['#b5452b', '#c4553a', '#9c3a24', '#d0643f'], vitesse: 0.55 },
  eau:    { couleurs: ['#2f86c9', '#5fb3e6', '#1f6fae', '#8fd0f2'], vitesse: -0.8 },
  sable:  { couleurs: ['#d8b98a', '#c9a56f', '#e6cf9f', '#b8945e'], vitesse: 0.35 },
};

/** Grains répartis régulièrement sur une sphère (spirale de Fibonacci), rangés par bande */
function creerGrains(nombre = 170) {
  const grains = [];
  const orOr = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < nombre; i++) {
    const y = 1 - (i / (nombre - 1)) * 2;          // de +1 (haut) à -1 (bas)
    const r = Math.sqrt(1 - y * y);
    const angle = i * orOr;
    // Bandes nettes : briques en haut, eau au milieu, sable en bas (avec un petit vide entre elles)
    if (Math.abs(y - 0.34) < 0.05 || Math.abs(y + 0.34) < 0.05) continue;
    const matiere = y > 0.34 ? 'brique' : y < -0.34 ? 'sable' : 'eau';
    const couleurs = MATIERES[matiere].couleurs;
    grains.push({ y, r, angle, matiere, couleur: couleurs[i % couleurs.length], phase: Math.random() * Math.PI * 2 });
  }
  return grains;
}

function dessinerBoule(ctx, taille, grains, t) {
  const c = taille / 2;
  const rayon = taille * 0.4 * (1 + Math.sin(t * 1.6) * 0.015); // léger « souffle »
  ctx.clearRect(0, 0, taille, taille);
  // Halo doux derrière la boule
  const halo = ctx.createRadialGradient(c, c, rayon * 0.2, c, c, rayon * 1.25);
  halo.addColorStop(0, 'rgba(255,255,255,0.10)');
  halo.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, taille, taille);

  const inclinaison = 0.32; // la boule est un peu penchée vers la personne
  const points = grains.map((g) => {
    const a = g.angle + t * MATIERES[g.matiere].vitesse; // chaque bande tourne à sa vitesse
    const x = Math.cos(a) * g.r;
    const z0 = Math.sin(a) * g.r;
    const y = g.y * Math.cos(inclinaison) - z0 * Math.sin(inclinaison);
    const z = g.y * Math.sin(inclinaison) + z0 * Math.cos(inclinaison);
    return { g, x: c + x * rayon, y: c - y * rayon, z };
  }).sort((p, q) => p.z - q.z); // du fond vers l'avant

  for (const { g, x, y, z } of points) {
    const prof = (z + 1) / 2;                 // 0 = derrière, 1 = devant
    const echelle = (0.55 + prof * 0.75) * (taille / 64);
    ctx.globalAlpha = 0.28 + prof * 0.72;
    ctx.fillStyle = g.couleur;
    if (g.matiere === 'brique') {
      // Petite brique (rectangle) avec un joint clair
      const l = 3.4 * echelle, h = 2 * echelle;
      ctx.fillRect(x - l / 2, y - h / 2, l, h);
      ctx.fillStyle = 'rgba(255,235,220,0.35)';
      ctx.fillRect(x - l / 2, y - h / 2, l, 0.45 * echelle);
    } else if (g.matiere === 'eau') {
      // Goutte qui scintille
      ctx.globalAlpha *= 0.75 + Math.sin(t * 3 + g.phase) * 0.25;
      ctx.beginPath(); ctx.arc(x, y, 1.6 * echelle, 0, Math.PI * 2); ctx.fill();
    } else {
      // Grain de sable, avec un tout petit tremblement
      const j = Math.sin(t * 5 + g.phase) * 0.25 * echelle;
      ctx.beginPath(); ctx.arc(x + j, y, 1.05 * echelle, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

/* ============================================================================================
 * 2. Options autour de la boule et fenêtre de discussion
 * ============================================================================================ */

// Options adaptées au compte (v0.14) : chacune n'apparaît que si le rôle a accès à ce qu'elle explique
// (mêmes droits que les écrans : auth.peut). Le serveur applique de toute façon les mêmes règles.
const technique = (u) => ['developpeur', 'concepteur'].includes(u.role);
const direction = (u) => auth.peut('voirTableauBord', u);
const OPTIONS = [
  { id: 'ecran', icone: 'info', texte: () => 'Expliquer cet écran', mode: () => 'donnees', visible: (u) => !technique(u),
    question: (u, ecran) => `Explique-moi simplement ce que montre l'écran « ${ecran || 'accueil'} » et ce qui mérite mon attention aujourd'hui.` },
  { id: 'resume', icone: 'chantier', mode: () => 'donnees', visible: (u) => !technique(u),
    texte: (u) => (auth.peut('voirTousChantiers', u) ? 'Résumé des chantiers' : 'Résumé de mes chantiers'),
    question: (u) => (direction(u)
      ? 'Fais-moi une synthèse des chantiers : dérapages, étapes en retard et points en attente de décision.'
      : 'Résume la situation de mon chantier : avancement des étapes, retards et points signalés.') },
  { id: 'achats', icone: 'achats', texte: () => 'Achats et stock', mode: () => 'donnees', visible: (u) => auth.peut('voirAchatsStocks', u),
    question: (u) => (auth.peut('validerAchat', u)
      ? 'Quelles demandes d\'achat attendent ma validation (selon mon seuil), et quels articles sont sous leur seuil d\'alerte ?'
      : 'Où en sont les demandes d\'achat de mes chantiers, et quels articles sont sous leur seuil d\'alerte ?') },
  { id: 'aide', icone: 'aide', texte: () => 'Aide : comment faire ?', mode: () => 'support', visible: () => true, question: null },
  { id: 'question', icone: 'message', texte: () => 'Poser une question', mode: (u) => (technique(u) ? 'support' : 'donnees'), visible: () => true, question: null },
];

let historique = [];       // { role: 'user' | 'assistant', texte } — en mémoire seulement
let modeCourant = 'donnees';
let enCours = false;
let racine = null;
let compteAffiche = null; // compte pour lequel les options sont dessinées

const ecranCourant = () => location.hash.replace(/^#\/?/, '').split('?')[0].split('/')[0] || 'accueil';

/** Mise en forme très simple et SÛRE de la réponse (texte échappé, gras, listes, paragraphes) */
function miseEnForme(texte) {
  return esc(texte)
    .replace(/^#{1,6}\s*(.+)$/gm, '**$1**') // titres Markdown : simple texte en gras
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .split(/\n{2,}/).map((bloc) => {
      const lignes = bloc.split('\n');
      if (lignes.every((l) => /^\s*([-•*]|\d+[.)])\s+/.test(l))) {
        return `<ul>${lignes.map((l) => `<li>${l.replace(/^\s*([-•*]|\d+[.)])\s+/, '')}</li>`).join('')}</ul>`;
      }
      return `<p>${lignes.join('<br>')}</p>`;
    }).join('');
}

function construire() {
  racine = document.createElement('div');
  racine.className = 'assistant';
  racine.id = 'assistant-ia';
  racine.hidden = true;
  racine.innerHTML = `
    <div class="assistant-options" id="assistant-options" role="menu" aria-label="Options de l'assistant" hidden></div>
    <button type="button" class="assistant-boule" id="assistant-boule" aria-label="Assistant IA" aria-expanded="false" aria-controls="assistant-options">
      <canvas width="64" height="64" aria-hidden="true"></canvas>
    </button>
    <section class="assistant-fenetre" id="assistant-fenetre" role="dialog" aria-label="Assistant IA" hidden>
      <header>
        <strong>Assistant IA</strong>
        <span class="assistant-mode" id="assistant-mode"></span>
        <button type="button" class="btn-icone" id="assistant-fermer" aria-label="Fermer l'assistant">${icone('fermer', 18)}</button>
      </header>
      <div class="assistant-fil" id="assistant-fil" aria-live="polite"></div>
      <form class="assistant-saisie" id="assistant-form">
        <textarea name="question" rows="1" maxlength="1000" placeholder="Votre question…" aria-label="Votre question"></textarea>
        <button type="submit" class="btn btn-primaire" aria-label="Envoyer">${icone('envoyer', 18)}</button>
      </form>
      <p class="assistant-note" id="assistant-note">Réponses de l'IA : à vérifier. L'assistant ne modifie jamais rien.</p>
    </section>`;
  document.body.appendChild(racine);

  // Animation de la boule (arrêtée quand l'application est en arrière-plan ou si la personne
  // a demandé « moins d'animations » dans son téléphone)
  const canvas = racine.querySelector('canvas');
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const taille = 64 * ratio;
  canvas.width = taille; canvas.height = taille;
  const ctx = canvas.getContext('2d');
  const grains = creerGrains();
  const calme = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const debut = performance.now();
  const image = () => {
    if (!racine.hidden && document.visibilityState === 'visible') dessinerBoule(ctx, taille, grains, (performance.now() - debut) / 1000);
    if (!calme) requestAnimationFrame(image);
  };
  if (calme) dessinerBoule(ctx, taille, grains, 0); else requestAnimationFrame(image);

  const boule = racine.querySelector('#assistant-boule');
  const options = racine.querySelector('#assistant-options');
  const fenetre = racine.querySelector('#assistant-fenetre');
  const basculerOptions = (ouvrir = options.hidden) => {
    options.hidden = !ouvrir;
    boule.setAttribute('aria-expanded', String(ouvrir));
    racine.classList.toggle('ouvert', ouvrir);
    if (ouvrir) options.querySelector('button')?.focus();
  };
  boule.addEventListener('click', () => {
    if (!fenetre.hidden) { fenetre.hidden = true; return basculerOptions(true); }
    basculerOptions();
  });
  options.addEventListener('click', (e) => {
    const b = e.target.closest('[data-option]');
    if (!b) return;
    const o = OPTIONS.find((x) => x.id === b.dataset.option);
    const u = auth.utilisateurCourant();
    basculerOptions(false);
    ouvrirFenetre(o.mode(u));
    if (o.question) envoyer(o.question(u, ecranCourant()), o.mode(u));
    else racine.querySelector('textarea').focus();
  });
  racine.querySelector('#assistant-fermer').addEventListener('click', () => { fenetre.hidden = true; boule.focus(); });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || racine.hidden) return;
    if (!options.hidden) basculerOptions(false);
    else if (!fenetre.hidden) fenetre.hidden = true;
  });
  // Toucher ailleurs referme les options
  document.addEventListener('pointerdown', (e) => { if (!options.hidden && !racine.contains(e.target)) basculerOptions(false); });

  const form = racine.querySelector('#assistant-form');
  const zone = form.question;
  zone.addEventListener('input', () => { zone.style.height = 'auto'; zone.style.height = `${Math.min(zone.scrollHeight, 120)}px`; });
  zone.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const q = zone.value.trim();
    if (!q) return;
    zone.value = ''; zone.style.height = 'auto';
    envoyer(q, modeCourant);
  });
}

function ouvrirFenetre(mode) {
  modeCourant = mode;
  const fenetre = racine.querySelector('#assistant-fenetre');
  fenetre.hidden = false;
  racine.querySelector('#assistant-mode').textContent = mode === 'support' ? 'Aide à l\'utilisation' : 'Vos données';
  dessinerFil();
}

function dessinerFil(attente = false) {
  const fil = racine.querySelector('#assistant-fil');
  const u = auth.utilisateurCourant();
  fil.innerHTML = (historique.length ? '' : `<p class="assistant-accueil">Bonjour ${esc(u?.nom?.split(' ')[0] || '')} ! Posez votre question
      sur l'application${u && !technique(u) ? ' ou sur vos chantiers' : ''}. Je réponds selon votre rôle
      (<strong>${esc(auth.ROLES[u?.role]?.libelle || '')}</strong>) et je n'ai accès qu'à ce que votre compte peut voir.</p>`)
    + historique.map((m) => `<div class="assistant-bulle ${m.role === 'user' ? 'de-moi' : m.erreur ? 'erreur' : 'de-ia'}">
        ${m.role === 'user' ? esc(m.texte) : miseEnForme(m.texte)}</div>`).join('')
    + (attente ? '<div class="assistant-bulle de-ia attente"><span class="roue"></span> L\'assistant réfléchit…</div>' : '');
  fil.scrollTop = fil.scrollHeight;
}

/** Envoie une question à la fonction serveur et affiche la réponse */
async function envoyer(question, mode) {
  if (enCours) return;
  const refus = !navigator.onLine ? 'Pas de réseau : l\'assistant a besoin d\'une connexion internet.'
    : !serveur.estConnecte() ? 'Connexion au serveur en cours… Réessayez dans un instant.' : '';
  if (refus) {
    historique.push({ role: 'user', texte: question, erreur: true }, { role: 'assistant', texte: refus, erreur: true });
    return dessinerFil();
  }
  enCours = true;
  // Historique envoyé : seulement les vrais échanges (pas les messages d'erreur)
  const contexte = historique.filter((m) => !m.erreur).slice(-12).map(({ role, texte }) => ({ role, texte }));
  historique.push({ role: 'user', texte: question });
  dessinerFil(true);
  try {
    const { data, error } = await serveur.sb().functions.invoke('assistant-ia', { body: { mode, question, ecran: ecranCourant(), historique: contexte } });
    if (error) {
      let message = 'Assistant indisponible pour le moment.';
      try { message = (await error.context.json()).erreur || message; } catch { /* réponse illisible */ }
      historique.push({ role: 'assistant', texte: message, erreur: true });
    } else {
      historique.push({ role: 'assistant', texte: data.texte || '(réponse vide)' });
      if (typeof data.reste_aujourdhui === 'number') {
        racine.querySelector('#assistant-note').textContent = `Réponses de l'IA : à vérifier. ${data.reste_aujourdhui} question(s) restante(s) aujourd'hui.`;
      }
    }
  } catch {
    historique.push({ role: 'assistant', texte: 'Assistant injoignable. Vérifiez le réseau puis réessayez.', erreur: true });
  } finally {
    enCours = false;
    dessinerFil();
  }
}

/* ============================================================================================
 * 3. Affichage selon la connexion
 * ============================================================================================ */

/** Options du compte connecté, en arc au-dessus de la boule */
function dessinerOptions(u) {
  const liste = OPTIONS.filter((o) => o.visible(u));
  racine.querySelector('#assistant-options').innerHTML = liste.map((o, i) => `
    <button type="button" class="assistant-option" role="menuitem" data-option="${o.id}" style="--i:${i};--decal:${Math.round(Math.sin((i / Math.max(liste.length - 1, 1)) * Math.PI) * 34)}px">
      ${icone(o.icone, 16)}<span>${esc(o.texte(u))}</span></button>`).join('');
}

/** Affiche la boule quand une personne est connectée (appelé à chaque changement d'écran) */
export function majAssistant() {
  if (!racine) construire();
  const u = auth.utilisateurCourant();
  // Autre compte sur le même appareil : options de SON rôle, et conversation précédente oubliée
  const cle = u ? `${u.id}:${u.role}` : null; // le rôle peut aussi changer (décision du DG)
  if (cle !== compteAffiche) {
    compteAffiche = cle;
    historique = [];
    if (u) dessinerOptions(u);
  }
  // Pas dans la messagerie : la boule cacherait le bouton « Envoyer » (et l'assistant n'y sert pas)
  const visible = Boolean(auth.utilisateurCourant()) && !auth.doubleAuthRequise() && !auth.utilisateurCourant()?.doitChangerMdp
    && !/^#\/messagerie/.test(location.hash);
  racine.hidden = !visible;
  if (!visible) {
    racine.querySelector('#assistant-options').hidden = true;
    racine.querySelector('#assistant-fenetre').hidden = true;
    racine.classList.remove('ouvert');
  }
}

// Déconnexion ou verrouillage : la conversation est oubliée
window.addEventListener('btp:serveur-deconnecte', () => { historique = []; if (racine) dessinerFil(); });
