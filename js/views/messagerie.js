/**
 * views/messagerie.js — Messagerie interne de l'entreprise (version 0.6).
 *
 *   #/messagerie          -> liste des conversations
 *   #/messagerie/<id>     -> une conversation (sur ordinateur : liste à gauche, conversation à droite)
 *
 * Fonctions : texte, messages VOCAUX, photos et documents, groupes (chantier, direction,
 * direction du groupe), accusés de lecture, présence (qui est en ligne), « en train d'écrire ».
 * Qui peut écrire à qui : js/messagerie-regles.js (et le serveur le vérifie aussi).
 *
 * Optimisations (v0.6) :
 *   - affichage INCRÉMENTAL : un nouveau message est ajouté à l'écran sans tout redessiner ;
 *   - seuls les 60 derniers messages sont chargés (bouton « Messages précédents ») ;
 *   - envoi « optimiste » : la bulle apparaît tout de suite, puis se confirme ;
 *   - liste des conversations rafraîchie au plus 4 fois par seconde (regroupement des événements).
 * Animations : arrivée des bulles, liste qui se réordonne, points « en train d'écrire »,
 * onde sonore pendant l'enregistrement, bouton « nouveaux messages ». Elles sont coupées si
 * le téléphone demande moins d'animations (réglage d'accessibilité).
 */

import * as auth from '../auth.js';
import * as msg from '../messagerie.js';
import { peutEnvoyer, repartirDestinataires } from '../messagerie-regles.js';
import * as appels from '../appels.js';
import { entreprise } from '../entreprise.js';
import { reduireImage } from '../images.js';
import { icone } from '../icones.js';
import { formulaire, information } from '../ui.js';
import { esc, toast, initiales, dateFr, aujourdhui, $$ } from '../utils.js';
import { allerA, etatVide } from '../app.js';
import { urlServeur } from '../serveur.js';

/* ------------------------------------------------------------------ */
/* Outils d'affichage                                                  */
/* ------------------------------------------------------------------ */

const heure = (iso) => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
const taille = (o) => (o > 1024 * 1024 ? `${(o / 1024 / 1024).toFixed(1)} Mo` : `${Math.max(1, Math.round(o / 1024))} Ko`);
const duree = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const PAGE = 60;               // messages chargés à la fois
const GROUPEMENT_MS = 3 * 60e3; // deux messages du même auteur à moins de 3 min sont regroupés

/** Fond de conversation : le sigle de l'entreprise répété en filigrane (image SVG générée) */
function fondEntreprise() {
  const e = entreprise();
  const couleur = /^#[0-9a-f]{6}$/i.test(e.couleur) ? e.couleur : '#e8590c';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="280" height="170">`
    + `<text x="140" y="92" text-anchor="middle" transform="rotate(-22 140 85)" font-family="Inter,Arial,sans-serif" `
    + `font-size="24" font-weight="800" fill="${couleur}" fill-opacity="0.09">${esc(e.sigle || 'BTP')}</text></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

/**
 * Adresse d'un fichier joint :
 *   - sur le serveur : lien signé temporaire (seulement vers NOTRE serveur) ;
 *   - sur l'appareil : adresse "blob:" avec un type imposé sûr (jamais de page web exécutable).
 */
let adresses = [];
function adresse(piece) {
  if (typeof piece.url === 'string' && piece.url.startsWith(`${urlServeur()}/storage/v1/object/sign/`)) return piece.url;
  if (!(piece.blob instanceof Blob)) return '';
  const type = piece.genre === 'audio' ? (piece.type || 'audio/webm').split(';')[0]
    : (msg.TYPES_AUTORISES[piece.type] ? piece.type : 'application/octet-stream');
  if (piece.genre === 'audio' && !type.startsWith('audio/')) return '';
  const url = URL.createObjectURL(new Blob([piece.blob], { type }));
  adresses.push(url);
  return url;
}
function libererAdresses() {
  adresses.forEach((u) => URL.revokeObjectURL(u));
  adresses = [];
}

/** Regroupe plusieurs appels rapprochés en un seul (évite de redessiner 10 fois de suite) */
function regrouper(fonction, delai = 250) {
  let minuterie = null;
  return () => { clearTimeout(minuterie); minuterie = setTimeout(fonction, delai); };
}

/* ------------------------------------------------------------------ */
/* Écran                                                               */
/* ------------------------------------------------------------------ */

export async function afficher(conteneur, { id, query }) {
  const moi = auth.utilisateurCourant();
  await msg.preparerGroupes().catch(() => {});
  // Mode serveur : tous les comptes de l'entreprise (et la direction des entreprises du groupe)
  const utilisateurs = await msg.utilisateursMessagerie();
  const personne = (uid) => utilisateurs.find((u) => u.id === uid);
  libererAdresses();

  conteneur.innerHTML = `
    <section class="messagerie ${id ? 'avec-fil' : ''}">
      <aside class="conv-panneau">
        <div class="conv-outils">
          <label class="recherche">${icone('recherche', 18)}<input type="search" id="conv-recherche" placeholder="Rechercher" aria-label="Rechercher une conversation"></label>
          <button class="btn btn-primaire btn-icone-texte" id="btn-nouveau-message" type="button" aria-label="Nouveau message">${icone('plus', 18)}<span>Nouveau</span></button>
        </div>
        <p class="mode-messagerie ${msg.modeServeur() ? (navigator.onLine ? 'en-ligne' : 'hors-ligne') : 'local'}">
          ${msg.modeServeur()
            ? (navigator.onLine ? `<span class="point-vert"></span> En ligne : les messages arrivent en temps réel`
              : `${icone('horsLigne', 14)} Hors ligne : vos messages partiront au retour du réseau`)
            : `${icone('info', 14)} Serveur non connecté : messages gardés sur cet appareil`}
        </p>
        <ul class="conv-liste" id="conv-liste"></ul>
      </aside>
      <div class="fil" id="fil"></div>
    </section>`;

  const racine = conteneur.querySelector('.messagerie');
  const liste = conteneur.querySelector('#conv-liste');
  const fil = conteneur.querySelector('#fil');
  const toujoursAffiche = () => document.body.contains(racine);
  fil.style.setProperty('--fond-entreprise', fondEntreprise());

  /* ================================================================ */
  /* Liste des conversations                                          */
  /* ================================================================ */
  const titreConv = (c) => (c.type === 'groupe' ? c.nom : personne(c.participants.find((p) => p !== moi.id))?.nom || 'Conversation');
  const autreDe = (c) => (c.type === 'directe' ? c.participants.find((p) => p !== moi.id) : null);
  const sousTitreConv = (c) => {
    if (c.type === 'groupe') return `${c.sousTitre} · ${c.participants.length} membres`;
    const autre = personne(autreDe(c));
    return autre ? (autre.fonction || auth.ROLES[autre.role]?.libelle) : '';
  };
  const avatarConv = (c) => {
    if (c.type === 'groupe') {
      const ic = c.id.startsWith('grp_groupe_') ? 'equipe' : c.chantierId ? 'chantier' : 'entreprise';
      return `<span class="avatar avatar-groupe">${icone(ic, 18)}</span>`;
    }
    const autre = autreDe(c);
    return `<span class="avatar avatar-presence" data-presence="${esc(autre)}">${esc(initiales(titreConv(c)))}<i class="point-presence ${msg.estEnLigne(autre) ? 'actif' : ''}"></i></span>`;
  };

  const dejaVus = new Map(); // conversationId -> date du dernier message affiché (pour animer les changements)
  let premierAffichage = true;

  async function dessinerListe() {
    if (!toujoursAffiche()) return;
    const conversations = await msg.conversationsDe(moi).catch(() => []);
    const visibles = conversations.filter((c) => c.type === 'groupe' || c.dernier || c.id === id);
    liste.innerHTML = visibles.map((c, i) => {
      const date = c.dernier?.envoyeLe || '';
      const change = !premierAffichage && date && dejaVus.get(c.id) !== date; // nouveau message : on anime
      dejaVus.set(c.id, date);
      return `
      <li style="--i:${i}" class="${change ? 'conv-maj' : ''} ${premierAffichage ? 'conv-entree' : ''}">
        <a class="conv ${c.id === id ? 'actif' : ''} ${c.nonLus ? 'non-lu' : ''}" href="#/messagerie/${esc(encodeURIComponent(c.id))}" data-recherche="${esc(titreConv(c).toLowerCase())}">
          ${avatarConv(c)}
          <span class="conv-texte">
            <span class="conv-ligne"><strong>${esc(titreConv(c))}</strong><small>${date ? (date.slice(0, 10) === aujourdhui() ? heure(date) : dateFr(date)) : ''}</small></span>
            <span class="conv-ligne"><span class="conv-apercu" data-apercu="${esc(c.id)}">${c.dernier && c.type === 'groupe' && c.dernier.auteurId !== moi.id ? `${esc(personne(c.dernier.auteurId)?.nom.split(' ')[0] || '')} : ` : ''}${esc(msg.apercu(c.dernier))}</span>
              ${c.nonLus ? `<span class="badge-nonlus" aria-label="${c.nonLus} non lu(s)">${c.nonLus}</span>` : ''}</span>
          </span>
        </a>
      </li>`;
    }).join('') || `<li>${etatVide('message', 'Aucune conversation', 'Touchez « Nouveau » pour écrire à un collègue.')}</li>`;
    premierAffichage = false;
    filtrerListe();
    majSaisiesListe();
  }
  const dessinerListePlusTard = regrouper(dessinerListe, 250);

  function filtrerListe() {
    const t = conteneur.querySelector('#conv-recherche').value.trim().toLowerCase();
    $$('[data-recherche]', liste).forEach((a) => { a.parentElement.hidden = Boolean(t) && !a.dataset.recherche.includes(t); });
  }
  conteneur.querySelector('#conv-recherche').addEventListener('input', filtrerListe);
  conteneur.querySelector('#btn-nouveau-message').addEventListener('click', () => nouveauMessage(moi, utilisateurs));

  /** Dans la liste : « écrit… » à la place de l'aperçu quand quelqu'un est en train d'écrire */
  function majSaisiesListe() {
    $$('[data-apercu]', liste).forEach((el) => {
      const ecrit = msg.enTrainDEcrire(el.dataset.apercu).length > 0;
      el.classList.toggle('apercu-saisie', ecrit);
      if (ecrit) el.dataset.texte ??= el.textContent;
      el.textContent = ecrit ? 'écrit…' : (el.dataset.texte ?? el.textContent);
      if (!ecrit) delete el.dataset.texte;
    });
  }

  /* ================================================================ */
  /* Conversation ouverte                                             */
  /* ================================================================ */
  let conversation = id ? await msg.obtenirConversation(id).catch(() => null) : null;
  if (id && (!conversation || !conversation.participants.includes(moi.id))) {
    fil.innerHTML = etatVide('cadenas', 'Conversation non accessible');
    conversation = null;
  } else if (!conversation) {
    fil.innerHTML = `<div class="fil-accueil">${icone('message', 40)}<strong>${esc(entreprise().raisonSociale)}</strong><p>Choisissez une conversation ou écrivez à un collègue.</p></div>`;
  }

  let limite = PAGE;
  const affiches = new Map();   // id du message -> message affiché
  let dernierAffiche = null;    // dernier message affiché (pour regrouper les bulles)
  let nouveauxEnBas = 0;        // messages arrivés pendant que l'utilisateur lit plus haut

  /** HTML d'une bulle. "prec" = message précédent (séparateur de jour, regroupement) */
  function htmlMessage(m, prec, { animer = false } = {}) {
    const mien = m.auteurId === moi.id;
    const auteur = personne(m.auteurId);
    const jour = m.envoyeLe.slice(0, 10);
    const nouveauJour = !prec || prec.envoyeLe.slice(0, 10) !== jour;
    const suite = !nouveauJour && prec.auteurId === m.auteurId && new Date(m.envoyeLe) - new Date(prec.envoyeLe) < GROUPEMENT_MS;
    const groupe = conversation.type === 'groupe';
    return `${nouveauJour ? `<div class="fil-jour"><span>${jour === aujourdhui() ? 'Aujourd\'hui' : dateFr(m.envoyeLe)}</span></div>` : ''}
      <div class="bulle-ligne ${mien ? 'mien' : ''} ${suite ? 'suite' : ''} ${animer ? 'bulle-entree' : ''} ${m.temporaire ? 'temporaire' : ''}" data-msg="${esc(m.id)}">
        ${!mien && groupe ? `<span class="avatar avatar-petit">${suite ? '' : esc(initiales(auteur?.nom))}</span>` : ''}
        <div class="bulle">
          ${!mien && groupe && !suite ? `<span class="bulle-auteur">${esc(etiquette(auteur))}</span>` : ''}
          ${(m.pieces || []).map((p) => pieceHtml(p, mien)).join('')}
          ${m.texte ? `<p class="bulle-texte">${esc(m.texte)}</p>` : ''}
          <span class="bulle-meta">${heure(m.envoyeLe)}${mien ? ` · <span class="bulle-etat">${etatMessage(m)}</span>` : ''}</span>
        </div>
      </div>`;
  }

  /** "Nom · fonction" sans répétition (ex. le compte "Directeur général" d'une filiale) */
  function etiquette(a) {
    if (!a) return '—';
    const f = a.fonction || '';
    return f.startsWith(a.nom) ? f : [a.nom, f].filter(Boolean).join(' · ');
  }

  /** "Envoi…", "En attente d'envoi", "Envoyé", "Lu", "Lu par 3" */
  function etatMessage(m) {
    if (m.temporaire) return '<span class="mini-roue"></span>Envoi…';
    if (m.enAttenteServeur) return 'En attente d\'envoi';
    const autres = (m.luPar || []).filter((u) => u !== moi.id).length;
    if (!autres) return 'Envoyé';
    return conversation.type === 'groupe' ? `Lu par ${autres}` : `${icone('valider', 12)}Lu`;
  }

  function pieceHtml(p, mien = false) {
    // Trace d'un appel vocal (écrite par le serveur ; l'auteur du message est toujours l'appelant)
    if (p.genre === 'appel') {
      const libelle = p.statut === 'termine' ? 'Appel vocal' : p.statut === 'refuse' ? 'Appel refusé' : mien ? 'Sans réponse' : 'Appel manqué';
      return `<div class="piece-appel appel-${esc(p.statut || 'manque')}">
          <span class="piece-appel-icone">${icone(p.statut === 'termine' ? 'telephone' : 'appelManque', 18)}</span>
          <span class="element-texte"><strong>${libelle}</strong>${p.statut === 'termine' ? `<small>${duree(p.duree || 0)}</small>` : ''}</span></div>`;
    }
    const url = adresse(p);
    if (!url) return `<p class="piece-indisponible">${icone('horsLigne', 14)} ${p.genre === 'audio' ? 'Vocal' : 'Fichier'} disponible avec le réseau</p>`;
    if (p.genre === 'image') return `<button type="button" class="piece-image" data-photo><img src="${url}" alt="${esc(p.nom)}" loading="lazy" decoding="async"></button>`;
    if (p.genre === 'audio') return `<div class="piece-audio">${icone('micro', 18)}<audio controls preload="metadata" src="${url}"></audio><small>${p.duree ? duree(p.duree) : ''}</small></div>`;
    const t = msg.TYPES_AUTORISES[p.type] || { libelle: 'Fichier', icone: 'document' };
    return `<a class="piece-doc" href="${url}" download="${esc(p.nom)}">
        <span class="element-icone">${icone(t.icone, 20)}</span>
        <span class="element-texte"><strong>${esc(p.nom)}</strong><small>${esc(t.libelle)} · ${taille(p.taille)}</small></span>
        ${icone('telecharger', 18)}</a>`;
  }

  /** Ouvre une photo en grand (une seule écoute pour toute la zone : délégation d'événement) */
  function brancherPhotos(zone) {
    zone.addEventListener('click', (e) => {
      const b = e.target.closest('[data-photo]');
      if (b) information({ titre: 'Photo', html: `<img class="image-pleine" src="${b.querySelector('img').src}" alt="Photo envoyée">`, ok: 'Fermer' });
    });
  }

  const zone = () => fil.querySelector('#fil-messages');
  const presqueEnBas = () => { const z = zone(); return !z || z.scrollHeight - z.scrollTop - z.clientHeight < 120; };
  const allerEnBas = (doux = false) => { const z = zone(); if (z) z.scrollTo({ top: z.scrollHeight, behavior: doux ? 'smooth' : 'auto' }); };

  /** Premier affichage (ou chargement des messages précédents) : tout est dessiné d'un coup */
  async function chargerMessages({ garderPosition = false } = {}) {
    const z = zone();
    if (!z) return;
    const hauteurAvant = z.scrollHeight;
    libererAdresses();
    const messages = await msg.messagesDe(conversation.id, { limite });
    affiches.clear();
    let prec = null;
    const html = messages.map((m) => { const h = htmlMessage(m, prec); prec = m; affiches.set(m.id, m); return h; }).join('');
    dernierAffiche = prec;
    z.innerHTML = (messages.plusAnciens ? `<button type="button" class="btn btn-fantome btn-petit fil-precedents" id="btn-precedents">${icone('historique', 16)}Messages précédents</button>` : '')
      + (html || `<div class="fil-vide">${icone('message', 32)}<p>Aucun message. Écrivez le premier !</p></div>`);
    if (garderPosition) z.scrollTop = z.scrollHeight - hauteurAvant; // on reste au même endroit
    else allerEnBas();
    z.querySelector('#btn-precedents')?.addEventListener('click', () => { limite += PAGE; chargerMessages({ garderPosition: true }); });
    await msg.marquerLus(conversation.id, moi).catch(() => {});
  }

  /**
   * Mise à jour INCRÉMENTALE : on ajoute seulement les nouveaux messages (avec animation)
   * et on met à jour l'état « Lu » des messages déjà affichés. Rien n'est redessiné.
   */
  async function majMessages() {
    const z = zone();
    if (!z || !toujoursAffiche()) return;
    const enBas = presqueEnBas();
    const messages = await msg.messagesDe(conversation.id, { limite: Math.max(limite, PAGE) }).catch(() => null);
    if (!messages) return;
    z.querySelectorAll('.temporaire').forEach((el) => el.remove()); // bulles "Envoi…" remplacées par les vraies
    z.querySelector('.fil-vide')?.remove();
    let arrives = 0;
    for (const m of messages) {
      const ancien = affiches.get(m.id);
      if (ancien) {
        // Accusé de lecture mis à jour sur place
        const etat = z.querySelector(`[data-msg="${CSS.escape(m.id)}"] .bulle-etat`);
        if (etat && m.auteurId === moi.id) etat.innerHTML = etatMessage(m);
        affiches.set(m.id, m);
        continue;
      }
      z.insertAdjacentHTML('beforeend', htmlMessage(m, dernierAffiche, { animer: true }));
      affiches.set(m.id, m);
      dernierAffiche = m;
      if (m.auteurId !== moi.id) arrives++;
    }
    if (enBas) allerEnBas(true);
    else if (arrives) { nouveauxEnBas += arrives; majBoutonBas(); }
    if (arrives) await msg.marquerLus(conversation.id, moi).catch(() => {});
  }
  const majMessagesPlusTard = regrouper(majMessages, 150);

  /** Bouton flottant « ↓ n nouveaux messages » */
  function majBoutonBas() {
    const b = fil.querySelector('#btn-bas');
    if (!b) return;
    const visible = !presqueEnBas();
    b.hidden = !visible;
    b.querySelector('span').textContent = nouveauxEnBas ? `${nouveauxEnBas} nouveau${nouveauxEnBas > 1 ? 'x' : ''}` : '';
    if (!visible) nouveauxEnBas = 0;
  }

  /** En-tête : « En ligne » / « en train d'écrire… » ; indicateur animé en bas de la conversation */
  function majPresence() {
    if (!conversation || !toujoursAffiche()) return;
    const ecrivent = msg.enTrainDEcrire(conversation.id).filter((u) => u !== moi.id);
    const indicateur = fil.querySelector('#saisie');
    const sous = fil.querySelector('#fil-sous-titre');
    if (indicateur) {
      indicateur.hidden = !ecrivent.length;
      indicateur.querySelector('span').textContent = ecrivent.length
        ? `${ecrivent.map((u) => personne(u)?.nom.split(' ')[0] || 'Quelqu\'un').join(', ')} ${ecrivent.length > 1 ? 'écrivent' : 'écrit'}…` : '';
    }
    if (sous && conversation.type === 'directe') {
      const autre = autreDe(conversation);
      sous.innerHTML = ecrivent.length ? '<em class="texte-accent">en train d\'écrire…</em>'
        : msg.estEnLigne(autre) ? '<span class="point-vert"></span>En ligne' : esc(sousTitreConv(conversation));
    }
    $$('[data-presence]', racine).forEach((el) => el.querySelector('.point-presence')?.classList.toggle('actif', msg.estEnLigne(el.dataset.presence)));
    majSaisiesListe();
  }

  if (conversation) {
    const peut = peutEnvoyer(conversation, moi, utilisateurs);
    fil.innerHTML = `
      <header class="fil-entete">
        <a class="btn-icone fil-retour" href="#/messagerie" aria-label="Retour aux conversations">${icone('gauche', 20)}</a>
        ${avatarConv(conversation)}
        <div class="element-texte"><strong>${esc(titreConv(conversation))}</strong><small class="meta" id="fil-sous-titre">${esc(sousTitreConv(conversation))}</small></div>
        ${peut && conversation.serveur && conversation.type === 'directe' && appels.appelsDisponibles()
          ? `<button type="button" class="btn-icone btn-appel" id="btn-appel" aria-label="Appel vocal" title="Appel vocal">${icone('telephone', 20)}</button>` : ''}
      </header>
      <div class="fil-messages" id="fil-messages" aria-live="polite"></div>
      <div class="saisie-indicateur" id="saisie" hidden><span class="points"><i></i><i></i><i></i></span><span></span></div>
      <button type="button" class="btn-bas" id="btn-bas" hidden aria-label="Aller aux derniers messages">${icone('gauche', 18)}<span></span></button>
      ${peut ? `
        <div class="fil-pieces" id="fil-pieces" hidden></div>
        <form class="compositeur" id="compositeur">
          <label class="btn-icone" title="Joindre un fichier">${icone('trombone', 20)}
            <input type="file" id="champ-fichiers" accept="${msg.ACCEPT}" multiple hidden></label>
          <textarea name="texte" rows="1" maxlength="4000" placeholder="Écrire un message…" aria-label="Message"></textarea>
          <button type="button" class="btn-rond btn-micro" id="btn-micro" aria-label="Enregistrer un message vocal">${icone('micro', 20)}</button>
          <button type="submit" class="btn-rond btn-envoyer" id="btn-envoyer" aria-label="Envoyer" hidden>${icone('envoyer', 20)}</button>
        </form>
        <div class="enregistrement" id="enregistrement" hidden>
          <span class="point-rouge"></span><strong id="chrono">0:00</strong>
          <canvas class="onde" id="onde" width="240" height="36" aria-hidden="true"></canvas>
          <button type="button" class="btn btn-fantome btn-petit" id="vocal-annuler">Annuler</button>
          <button type="button" class="btn-rond btn-envoyer" id="vocal-envoyer" aria-label="Envoyer le message vocal">${icone('envoyer', 20)}</button>
        </div>` : `
        <p class="fil-interdit">${icone('cadenas', 16)} Vous ne pouvez pas écrire dans cette conversation.</p>`}
    `;
    // La saisie est utilisable tout de suite, sans attendre le chargement des messages (réseau lent)
    if (peut) brancherCompositeur();
    // Appel vocal : mêmes règles que les messages (vérifiées aussi par le serveur)
    fil.querySelector('#btn-appel')?.addEventListener('click', () => {
      const autre = personne(autreDe(conversation));
      appels.lancerAppel(conversation.id, { nom: autre?.nom || titreConv(conversation), fonction: autre?.fonction || '' });
    });
    brancherPhotos(zone());
    zone().addEventListener('scroll', majBoutonBas, { passive: true });
    fil.querySelector('#btn-bas').addEventListener('click', () => { nouveauxEnBas = 0; allerEnBas(true); });
    await chargerMessages();
    majPresence();
  }

  /* ================================================================ */
  /* Saisie : texte, fichiers, vocal                                  */
  /* ================================================================ */
  function brancherCompositeur() {
    const form = fil.querySelector('#compositeur');
    const zoneTexte = form.texte;
    const btnEnvoyer = fil.querySelector('#btn-envoyer');
    const btnMicro = fil.querySelector('#btn-micro');
    const zonePieces = fil.querySelector('#fil-pieces');
    let pieces = []; // pièces jointes en attente d'envoi

    // Le bouton "envoyer" remplace le micro dès qu'il y a quelque chose à envoyer
    const majBoutons = () => {
      const plein = Boolean(zoneTexte.value.trim() || pieces.length);
      btnEnvoyer.hidden = !plein;
      btnMicro.hidden = plein;
    };
    const dessinerPieces = () => {
      zonePieces.hidden = !pieces.length;
      zonePieces.innerHTML = pieces.map((p, i) => `
        <span class="puce-piece">${icone(p.genre === 'image' ? 'image' : 'document', 16)}<span>${esc(p.nom)}</span><small>${taille(p.taille)}</small>
          <button type="button" class="btn-icone" data-retirer="${i}" aria-label="Retirer ${esc(p.nom)}">${icone('fermer', 14)}</button></span>`).join('');
      $$('[data-retirer]', zonePieces).forEach((b) => b.addEventListener('click', () => { pieces.splice(Number(b.dataset.retirer), 1); dessinerPieces(); majBoutons(); }));
    };

    zoneTexte.addEventListener('input', () => {
      zoneTexte.style.height = 'auto';
      zoneTexte.style.height = `${Math.min(zoneTexte.scrollHeight, 140)}px`;
      majBoutons();
      if (zoneTexte.value.trim()) msg.signalerSaisie(conversation.id, moi); // « en train d'écrire » chez les autres
    });
    // Entrée = envoyer (sur ordinateur) ; Maj + Entrée = nouvelle ligne
    zoneTexte.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && window.matchMedia('(pointer: fine)').matches) { e.preventDefault(); form.requestSubmit(); }
    });

    fil.querySelector('#champ-fichiers').addEventListener('change', async (e) => {
      for (const f of [...e.target.files]) {
        try {
          const { type, genre } = msg.verifierFichier(f);
          if (genre === 'image') {
            const blob = await (await fetch(await reduireImage(f, { tailleMax: 1600 }))).blob(); // photos réduites
            pieces.push({ nom: f.name, type: 'image/jpeg', taille: blob.size, genre, blob });
          } else {
            pieces.push({ nom: f.name.slice(0, 120), type, taille: f.size, genre, blob: new Blob([f], { type }) });
          }
        } catch (err) { toast(err.message, 'erreur'); }
      }
      e.target.value = '';
      dessinerPieces();
      majBoutons();
    });

    /**
     * Envoi OPTIMISTE : la bulle apparaît immédiatement (« Envoi… »), le champ est vidé,
     * puis la vraie bulle la remplace dès que le serveur confirme.
     */
    async function envoyerContenu(contenu) {
      const temporaire = { id: `tmp_${Date.now()}`, auteurId: moi.id, texte: contenu.texte || '', pieces: contenu.pieces || [], envoyeLe: new Date().toISOString(), temporaire: true };
      zone().querySelector('.fil-vide')?.remove();
      zone().insertAdjacentHTML('beforeend', htmlMessage(temporaire, dernierAffiche, { animer: true }));
      allerEnBas(true);
      try {
        await msg.envoyer(conversation, moi, contenu);
        await majMessages();
        dessinerListePlusTard();
        return true;
      } catch (err) {
        zone().querySelector(`[data-msg="${temporaire.id}"]`)?.remove();
        toast(err.message, 'erreur');
        return false;
      }
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!zoneTexte.value.trim() && !pieces.length) return;
      const contenu = { texte: zoneTexte.value, pieces };
      zoneTexte.value = '';
      zoneTexte.style.height = 'auto';
      pieces = [];
      dessinerPieces();
      majBoutons();
      zoneTexte.focus();
      if (!await envoyerContenu(contenu)) { zoneTexte.value = contenu.texte; pieces = contenu.pieces; dessinerPieces(); majBoutons(); }
    });

    /* ---------- Message vocal (micro du téléphone) + onde sonore animée ---------- */
    const panneauVocal = fil.querySelector('#enregistrement');
    const toile = fil.querySelector('#onde');
    let enregistreur = null;
    let morceaux = [];
    let debut = 0;
    let minuterie = null;
    let envoyerApres = false;
    let audio = null;     // contexte audio pour l'onde
    let animation = null;

    const arreter = (envoyer) => {
      envoyerApres = envoyer;
      if (enregistreur?.state === 'recording') enregistreur.stop();
    };

    /** Onde sonore : des barres qui suivent le volume de la voix (Web Audio API) */
    function dessinerOnde(flux) {
      try {
        audio = new (window.AudioContext || window.webkitAudioContext)();
        const analyse = audio.createAnalyser();
        analyse.fftSize = 64;
        audio.createMediaStreamSource(flux).connect(analyse);
        const valeurs = new Uint8Array(analyse.frequencyBinCount);
        const ctx = toile.getContext('2d');
        const couleur = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#e8590c';
        const boucle = () => {
          analyse.getByteFrequencyData(valeurs);
          ctx.clearRect(0, 0, toile.width, toile.height);
          const n = 24;
          const l = toile.width / n;
          ctx.fillStyle = couleur;
          for (let i = 0; i < n; i++) {
            const v = valeurs[Math.floor((i / n) * valeurs.length)] / 255;
            const h = Math.max(3, v * toile.height);
            ctx.beginPath();
            if (ctx.roundRect) ctx.roundRect(i * l + 2, (toile.height - h) / 2, l - 4, h, 2);
            else ctx.rect(i * l + 2, (toile.height - h) / 2, l - 4, h);
            ctx.fill();
          }
          animation = requestAnimationFrame(boucle);
        };
        boucle();
      } catch { /* pas d'onde : l'enregistrement fonctionne quand même */ }
    }

    btnMicro.addEventListener('click', async () => {
      if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) { toast('Cet appareil ne permet pas l\'enregistrement vocal', 'erreur'); return; }
      let flux;
      try { flux = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch {
        toast('Micro refusé : autorisez le micro dans les réglages du navigateur', 'erreur');
        return;
      }
      // Format accepté par le téléphone (webm/opus sur Android, mp4 sur iPhone)
      const format = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find((t) => MediaRecorder.isTypeSupported(t)) || '';
      enregistreur = new MediaRecorder(flux, format ? { mimeType: format, audioBitsPerSecond: 32000 } : undefined);
      morceaux = [];
      enregistreur.ondataavailable = (ev) => { if (ev.data.size) morceaux.push(ev.data); };
      enregistreur.onstop = async () => {
        clearInterval(minuterie);
        cancelAnimationFrame(animation);
        audio?.close?.();
        flux.getTracks().forEach((t) => t.stop()); // on libère le micro
        panneauVocal.hidden = true;
        form.hidden = false;
        const secondes = (Date.now() - debut) / 1000;
        if (!envoyerApres || secondes < 1) return;
        const type = (enregistreur.mimeType || format || 'audio/webm').split(';')[0];
        const blob = new Blob(morceaux, { type });
        await envoyerContenu({ pieces: [{ nom: `vocal-${Date.now()}.${type.includes('mp4') ? 'm4a' : 'webm'}`, type, taille: blob.size, genre: 'audio', blob, duree: Math.round(secondes) }] });
      };
      enregistreur.start();
      debut = Date.now();
      form.hidden = true;
      panneauVocal.hidden = false;
      fil.querySelector('#chrono').textContent = '0:00';
      dessinerOnde(flux);
      minuterie = setInterval(() => {
        const s = (Date.now() - debut) / 1000;
        fil.querySelector('#chrono').textContent = duree(s);
        if (s >= msg.DUREE_MAX_VOCAL_S) arreter(true); // durée maximale atteinte : envoi automatique
      }, 250);
    });
    fil.querySelector('#vocal-annuler').addEventListener('click', () => arreter(false));
    fil.querySelector('#vocal-envoyer').addEventListener('click', () => arreter(true));
  }

  await dessinerListe();

  /* ================================================================ */
  /* Temps réel                                                       */
  /* ================================================================ */
  // Nouveau message (serveur ou autre onglet) : liste et conversation mises à jour sans tout redessiner
  msg.surNouveauMessage((e) => {
    if (!toujoursAffiche()) return;
    dessinerListePlusTard();
    if (conversation && (!e.data?.conversationId || e.data.conversationId === conversation.id || e.data.lu)) majMessagesPlusTard();
  });
  // Présence et « en train d'écrire »
  msg.rejoindrePresence(moi, (e) => {
    if (!toujoursAffiche()) return;
    majPresence();
    if (e.saisie) setTimeout(majPresence, 4200); // l'indicateur disparaît tout seul après 4 s sans frappe
  });

  // Arrivée depuis un raccourci (#/messagerie?nouveau=1)
  if (query.nouveau) { history.replaceState(null, '', '#/messagerie'); nouveauMessage(moi, utilisateurs); }
}

/* ------------------------------------------------------------------ */
/* Nouveau message : choix du destinataire selon la hiérarchie          */
/* ------------------------------------------------------------------ */
async function nouveauMessage(moi, utilisateurs) {
  const { permis, refuses } = repartirDestinataires(moi, utilisateurs);
  const poles = [...new Set(permis.map((p) => auth.ROLES[p.utilisateur.role]?.pole || 'Autres'))];
  const parRole = [...new Map(refuses.map((r) => [r.utilisateur.role, r])).values()]; // une ligne par rôle non joignable
  let rang = 0;

  const v = await formulaire({
    titre: 'Nouveau message',
    ok: 'Écrire',
    html: `
      <label class="recherche">${icone('recherche', 18)}<input type="search" id="dlg-recherche" placeholder="Nom ou fonction" aria-label="Rechercher une personne"></label>
      <input type="hidden" name="destinataire" required>
      <div class="liste-destinataires">
        ${poles.map((pole) => `
          <p class="champ-titre">${esc(pole)}</p>
          ${permis.filter((p) => (auth.ROLES[p.utilisateur.role]?.pole || 'Autres') === pole).map(({ utilisateur: u }) => `
            <button type="button" class="destinataire" style="--i:${rang++}" data-id="${esc(u.id)}" data-recherche="${esc(`${u.nom} ${u.fonction}`.toLowerCase())}">
              <span class="avatar avatar-presence">${esc(initiales(u.nom))}<i class="point-presence ${msg.estEnLigne(u.id) ? 'actif' : ''}"></i></span>
              <span class="element-texte"><strong>${esc(u.nom)}</strong><small>${esc(u.fonction || auth.ROLES[u.role]?.libelle)}${msg.estEnLigne(u.id) ? ' · en ligne' : ''}</small></span>
            </button>`).join('')}`).join('') || '<p class="aide">Aucun destinataire disponible.</p>'}
      </div>
      ${parRole.length ? `
        <details class="non-joignables">
          <summary>${icone('cadenas', 15)} Non joignables directement (${refuses.length})</summary>
          <ul>${parRole.map((r) => `<li><strong>${esc(auth.ROLES[r.utilisateur.role]?.libelle)}</strong> — ${esc(r.raison)}</li>`).join('')}</ul>
        </details>` : ''}`,
    apresOuverture: (dlg) => {
      dlg.querySelector('[type=submit]').hidden = true; // on choisit en touchant une personne
      dlg.querySelector('#dlg-recherche').addEventListener('input', (e) => {
        const t = e.target.value.trim().toLowerCase();
        dlg.querySelectorAll('.destinataire').forEach((b) => { b.hidden = Boolean(t) && !b.dataset.recherche.includes(t); });
      });
      dlg.querySelectorAll('.destinataire').forEach((b) => b.addEventListener('click', () => {
        dlg.querySelector('[name=destinataire]').value = b.dataset.id;
        dlg.querySelector('form').requestSubmit();
      }));
    },
  });
  if (!v?.destinataire) return;
  const autre = utilisateurs.find((u) => u.id === v.destinataire);
  // Double contrôle : le destinataire doit faire partie des personnes autorisées
  if (!permis.some((p) => p.utilisateur.id === autre?.id)) { toast('Destinataire non autorisé', 'erreur'); return; }
  try {
    const c = await msg.conversationDirecte(moi, autre);
    allerA(`#/messagerie/${encodeURIComponent(c.id)}`);
  } catch (err) {
    toast(err.message, 'erreur');
  }
}
