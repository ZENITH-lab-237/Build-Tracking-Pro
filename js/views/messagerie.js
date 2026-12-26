/**
 * views/messagerie.js — Messagerie interne de l'entreprise (version 0.6).
 *
 *   #/messagerie          -> liste des conversations
 *   #/messagerie/<id>     -> une conversation (sur ordinateur : liste à gauche, conversation à droite)
 *
 * Fonctions : texte, messages VOCAUX, photos et documents, groupes (chantier, direction,
 * direction du groupe), accusés de lecture, présence (qui est en ligne), « en train d'écrire ».
 *
 * Version 0.19 « comme WhatsApp » : menu d'un message (appui long, clic droit ou bouton ⌄) avec
 * réactions, Répondre (citation), Copier, Transférer, Important, Épingler, Modifier (15 min),
 * Infos (lu / distribué), Supprimer pour moi, Supprimer pour tous (48 h) ; coches ✓ / ✓✓ / ✓✓ bleues ;
 * barre des messages épinglés ; recherche dans la conversation ; CHIFFREMENT DE BOUT EN BOUT
 * (cadenas sur les messages chiffrés) et code de sécurité à comparer entre les deux téléphones.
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
import { verifierContenu } from '../fichiers-surs.js';
import { icone } from '../icones.js';
import { formulaire, information, confirmer } from '../ui.js';
import { esc, toast, initiales, dateFr, dateHeureFr, aujourdhui, $$ } from '../utils.js';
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
  // Fichier chiffré : seulement sa version DÉCHIFFRÉE sur l'appareil (jamais le lien vers les octets chiffrés)
  if (piece.chiffree) {
    if (!(piece.blob instanceof Blob)) return '';
    piece = { ...piece, url: '' };
  }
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
  const signatures = new Map(); // id du message -> état affiché (pour ne redessiner que ce qui change)
  const masques = msg.masques(moi);       // « supprimés pour moi » (sur cet appareil)
  const importants = msg.importants(moi); // messages marqués importants (étoile)
  let reponseA = null;                    // message auquel on répond (citation)
  const signature = (m) => JSON.stringify([m.texte, m.modifieLe, m.supprimePourTous, m.epingleLe, m.reactions, m.illisible, (m.pieces || []).length, importants.has(m.id)]);

  /** Fichiers chiffrés : téléchargés et déchiffrés sur l'appareil, puis affichés normalement */
  const fichiersDechiffres = new Map(); // chemin -> Blob
  function dechiffrerPieces() {
    const z = zone();
    if (!z) return;
    z.querySelectorAll('[data-dechiffrer]:not([data-encours])').forEach(async (el) => {
      el.dataset.encours = '1';
      const m = affiches.get(el.dataset.dechiffrer);
      const p = m?.pieces?.[Number(el.dataset.index)];
      if (!p) return;
      try {
        const blob = fichiersDechiffres.get(p.chemin) || await msg.ouvrirPieceChiffree(p);
        fichiersDechiffres.set(p.chemin, blob);
        if (el.isConnected) el.outerHTML = pieceHtml({ ...p, blob }, m.auteurId === moi.id, m.id, Number(el.dataset.index));
      } catch {
        if (el.isConnected) el.innerHTML = `${icone('horsLigne', 14)} Fichier chiffré disponible avec le réseau`;
      }
    });
  }

  /** Barre des messages épinglés (en haut de la conversation) : touchez pour y aller */
  let rangEpingle = 0;
  function majEpingles() {
    const barre = fil.querySelector('#fil-epingles');
    if (!barre) return;
    const epingles = [...affiches.values()].filter((m) => m.epingleLe && !m.supprimePourTous).sort((a, b) => b.epingleLe.localeCompare(a.epingleLe));
    barre.hidden = !epingles.length;
    if (!epingles.length) return;
    const m = epingles[rangEpingle % epingles.length];
    barre.dataset.aller = m.id;
    barre.innerHTML = `${icone('epingle', 16)}<span class="element-texte"><strong>Épinglé${epingles.length > 1 ? ` (${(rangEpingle % epingles.length) + 1}/${epingles.length})` : ''}</strong>
      <small>${esc(msg.apercu(m).slice(0, 120))}</small></span>`;
  }

  /** Remonte jusqu'à un message et le fait clignoter */
  function allerAuMessage(idMessage) {
    const el = zone()?.querySelector(`[data-msg="${CSS.escape(idMessage)}"]`);
    if (!el) { toast('Message plus ancien : touchez « Messages précédents »', 'info'); return; }
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.remove('bulle-eclair');
    void el.offsetWidth;
    el.classList.add('bulle-eclair');
  }
  let dernierAffiche = null;    // dernier message affiché (pour regrouper les bulles)
  let nouveauxEnBas = 0;        // messages arrivés pendant que l'utilisateur lit plus haut

  /** HTML d'un message. "prec" = message précédent (séparateur de jour, regroupement) */
  function htmlMessage(m, prec, { animer = false } = {}) {
    const jour = m.envoyeLe.slice(0, 10);
    const nouveauJour = !prec || prec.envoyeLe.slice(0, 10) !== jour;
    const suite = !nouveauJour && prec.auteurId === m.auteurId && new Date(m.envoyeLe) - new Date(prec.envoyeLe) < GROUPEMENT_MS;
    return `${nouveauJour ? `<div class="fil-jour"><span>${jour === aujourdhui() ? 'Aujourd\'hui' : dateFr(m.envoyeLe)}</span></div>` : ''}
      ${htmlBulle(m, { suite, animer })}`;
  }

  /** Une bulle seule (sert aussi à la redessiner après une modification, une réaction...) */
  function htmlBulle(m, { suite = false, animer = false } = {}) {
    const mien = m.auteurId === moi.id;
    const auteur = personne(m.auteurId);
    const groupe = conversation.type === 'groupe';
    const actions = !m.temporaire && !m.enAttenteServeur;
    let corps;
    if (m.supprimePourTous) {
      corps = `<p class="bulle-supprime">${icone('fermer', 14)} ${mien ? 'Vous avez supprimé ce message' : 'Ce message a été supprimé'}</p>`;
    } else if (m.illisible) {
      corps = `<p class="bulle-illisible">${icone('cadenas', 14)} ${m.illisible === 'autre_appareil'
        ? 'Message chiffré pour un autre appareil : il ne peut pas être lu sur celui-ci.' : 'Message chiffré illisible (contenu altéré).'}</p>`;
    } else {
      corps = `${m.transfere ? `<span class="bulle-transfere">${icone('transferer', 12)} Transféré</span>` : ''}
          ${citationHtml(m)}
          ${(m.pieces || []).map((p, i) => pieceHtml(p, mien, m.id, i)).join('')}
          ${m.texte ? `<p class="bulle-texte">${esc(m.texte)}</p>` : ''}`;
    }
    return `<div class="bulle-ligne ${mien ? 'mien' : ''} ${suite ? 'suite' : ''} ${animer ? 'bulle-entree' : ''} ${m.temporaire ? 'temporaire' : ''}" data-msg="${esc(m.id)}">
        ${!mien && groupe ? `<span class="avatar avatar-petit">${suite ? '' : esc(initiales(auteur?.nom))}</span>` : ''}
        <div class="bulle ${m.epingleLe ? 'epinglee' : ''}">
          ${actions ? `<button type="button" class="bulle-options" data-options aria-label="Options du message">${icone('options', 16)}</button>` : ''}
          ${!mien && groupe && !suite ? `<span class="bulle-auteur">${esc(etiquette(auteur))}</span>` : ''}
          ${corps}
          <span class="bulle-meta">${m.chiffre ? `<span class="bulle-cadenas" title="Chiffré de bout en bout">${icone('cadenas', 11)}<span class="sr">Chiffré</span></span>` : ''}${
            m.epingleLe ? `<span title="Épinglé">${icone('epingle', 11)}</span>` : ''}${
            importants.has(m.id) ? `<span class="bulle-important" title="Important">${icone('etoile', 11)}</span>` : ''}${
            m.modifieLe && !m.supprimePourTous ? '<em class="bulle-modifie">modifié</em> ' : ''}${heure(m.envoyeLe)}${
            mien && !m.supprimePourTous ? ` · <span class="bulle-etat">${etatMessage(m)}</span>` : ''}</span>
          ${reactionsHtml(m)}
        </div>
      </div>`;
  }

  /** Message cité (réponse) : touchez pour remonter jusqu'à lui */
  function citationHtml(m) {
    if (!m.repondA) return '';
    const c = affiches.get(m.repondA);
    const qui = c ? (c.auteurId === moi.id ? 'Vous' : personne(c.auteurId)?.nom || '') : '';
    return `<button type="button" class="bulle-citation" data-aller="${esc(m.repondA)}">
        <strong>${esc(qui)}</strong><span>${esc(c ? msg.apercu(c).slice(0, 140) : 'Message plus ancien')}</span></button>`;
  }

  /** Réactions sous la bulle (une par personne) ; toucher la sienne la retire */
  function reactionsHtml(m) {
    if (!m.reactions?.length || m.supprimePourTous) return '';
    const parEmoji = new Map();
    m.reactions.forEach((r) => parEmoji.set(r.emoji, [...(parEmoji.get(r.emoji) || []), r.id]));
    return `<div class="bulle-reactions">${[...parEmoji].map(([e, ids]) => `
      <button type="button" class="reaction ${ids.includes(moi.id) ? 'mienne' : ''}" data-reaction="${esc(e)}"
        title="${esc(ids.map((u) => (u === moi.id ? 'Vous' : personne(u)?.nom || '')).join(', '))}">${esc(e)}${ids.length > 1 ? `<small>${ids.length}</small>` : ''}</button>`).join('')}</div>`;
  }

  /** "Nom · fonction" sans répétition (ex. le compte "Directeur général" d'une filiale) */
  function etiquette(a) {
    if (!a) return '—';
    const f = a.fonction || '';
    return f.startsWith(a.nom) ? f : [a.nom, f].filter(Boolean).join(' · ');
  }

  /**
   * Coches comme WhatsApp : ✓ envoyé au serveur, ✓✓ gris distribué à tous, ✓✓ bleu lu par tous.
   * Dans un groupe lu en partie : « Lu par 2 ». Le texte reste lisible par les lecteurs d'écran.
   */
  function etatMessage(m) {
    if (m.temporaire) return '<span class="mini-roue"></span>Envoi…';
    if (m.enAttenteServeur) return 'En attente d\'envoi';
    const autres = Math.max(1, conversation.participants.filter((u) => u !== moi.id).length);
    const lus = (m.luPar || []).filter((u) => u !== moi.id).length;
    const recus = msg.modeServeur() ? new Set([...(m.recuPar || []), ...(m.luPar || [])].filter((u) => u !== moi.id)).size : autres;
    if (lus >= autres) return `<span class="coches lu" aria-hidden="true">✓✓</span>${conversation.type === 'groupe' ? '<span class="sr">Lu par tous</span>' : 'Lu'}`;
    if (lus) return `<span class="coches ${recus >= autres ? '' : 'simple'}" aria-hidden="true">${recus >= autres ? '✓✓' : '✓'}</span>Lu par ${lus}`;
    if (recus >= autres) return '<span class="coches" aria-hidden="true">✓✓</span><span class="sr">Distribué</span>';
    return '<span class="coches simple" aria-hidden="true">✓</span><span class="sr">Envoyé</span>';
  }

  function pieceHtml(p, mien = false, messageId = '', index = 0) {
    // Trace d'un appel vocal (écrite par le serveur ; l'auteur du message est toujours l'appelant)
    if (p.genre === 'appel') {
      const libelle = p.statut === 'termine' ? 'Appel vocal' : p.statut === 'refuse' ? 'Appel refusé' : mien ? 'Sans réponse' : 'Appel manqué';
      return `<div class="piece-appel appel-${esc(p.statut || 'manque')}">
          <span class="piece-appel-icone">${icone(p.statut === 'termine' ? 'telephone' : 'appelManque', 18)}</span>
          <span class="element-texte"><strong>${libelle}</strong>${p.statut === 'termine' ? `<small>${duree(p.duree || 0)}</small>` : ''}</span></div>`;
    }
    // Fichier chiffré de bout en bout : téléchargé puis déchiffré sur l'appareil (voir dechiffrerPieces)
    if (p.chiffree && !p.blob) {
      return `<div class="piece-chiffree" data-dechiffrer="${esc(messageId)}" data-index="${index}">${icone('cadenas', 16)}<span>${esc(p.nom)} · déchiffrement…</span></div>`;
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
    const messages = (await msg.messagesDe(conversation.id, { limite })).filter((m) => !masques.has(m.id));
    affiches.clear();
    messages.forEach((m) => affiches.set(m.id, m)); // d'abord tous connus (citations vers un message plus haut)
    let prec = null;
    const html = messages.map((m) => { const h = htmlMessage(m, prec); prec = m; affiches.set(m.id, m); return h; }).join('');
    dernierAffiche = prec;
    z.innerHTML = (messages.plusAnciens ? `<button type="button" class="btn btn-fantome btn-petit fil-precedents" id="btn-precedents">${icone('historique', 16)}Messages précédents</button>` : '')
      + (conversation.serveur ? `<p class="fil-chiffrement">${icone('cadenas', 13)} Les messages marqués d'un cadenas sont chiffrés de bout en bout : personne en dehors de cette conversation, pas même le serveur, ne peut les lire.</p>` : '')
      + (html || `<div class="fil-vide">${icone('message', 32)}<p>Aucun message. Écrivez le premier !</p></div>`);
    messages.forEach((m) => signatures.set(m.id, signature(m)));
    dechiffrerPieces();
    majEpingles();
    if (garderPosition) z.scrollTop = z.scrollHeight - hauteurAvant; // on reste au même endroit
    else allerEnBas();
    z.querySelector('#btn-precedents')?.addEventListener('click', () => { limite += PAGE; chargerMessages({ garderPosition: true }); });
    await msg.marquerLus(conversation.id, moi).catch(() => {});
  }

  /**
   * Mise à jour INCRÉMENTALE : on ajoute seulement les nouveaux messages (avec animation)
   * et on met à jour l'état « Lu » des messages déjà affichés. Rien n'est redessiné.
   */
  async function majMessages({ apresEnvoi = false } = {}) {
    const z = zone();
    if (!z || !toujoursAffiche()) return;
    const enBas = presqueEnBas();
    const recus = await msg.messagesDe(conversation.id, { limite: Math.max(limite, PAGE) }).catch(() => null);
    if (!recus) return;
    const messages = recus.filter((m) => !masques.has(m.id));
    // Bulles « Envoi… » remplacées par les vraies, seulement une fois l'envoi terminé
    // (un autre événement temps réel peut arriver pendant le chiffrement et l'envoi)
    if (apresEnvoi) z.querySelectorAll('.temporaire').forEach((el) => el.remove());
    z.querySelector('.fil-vide')?.remove();
    let arrives = 0;
    for (const m of messages) {
      const ancien = affiches.get(m.id);
      if (ancien) {
        affiches.set(m.id, m);
        const el = z.querySelector(`[data-msg="${CSS.escape(m.id)}"]`);
        if (el && signatures.get(m.id) !== signature(m)) {
          // Modifié, supprimé pour tous, épinglé, réaction : seule cette bulle est redessinée
          el.outerHTML = htmlBulle(m, { suite: el.classList.contains('suite') });
          signatures.set(m.id, signature(m));
          continue;
        }
        // Accusé de lecture mis à jour sur place
        const etat = el?.querySelector('.bulle-etat');
        if (etat && m.auteurId === moi.id) etat.innerHTML = etatMessage(m);
        continue;
      }
      affiches.set(m.id, m);
      signatures.set(m.id, signature(m));
      z.insertAdjacentHTML('beforeend', htmlMessage(m, dernierAffiche, { animer: true }));
      dernierAffiche = m;
      if (m.auteurId !== moi.id) arrives++;
    }
    dechiffrerPieces();
    majEpingles();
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

  /* ================================================================ */
  /* Actions sur un message (comme WhatsApp)                          */
  /* ================================================================ */

  /** Toucher : options, réaction, citation. Appui long (téléphone) ou clic droit : menu. */
  function brancherActions(z, peut) {
    z.addEventListener('click', async (e) => {
      const ligne = e.target.closest('[data-msg]');
      const m = ligne && affiches.get(ligne.dataset.msg);
      if (e.target.closest('[data-aller]')) { allerAuMessage(e.target.closest('[data-aller]').dataset.aller); return; }
      if (!m) return;
      if (e.target.closest('[data-options]')) { ouvrirMenu(m, peut); return; }
      const r = e.target.closest('[data-reaction]');
      if (r) {
        const mienne = (m.reactions || []).find((x) => x.id === moi.id)?.emoji === r.dataset.reaction;
        await action(() => msg.reagir(m, mienne ? null : r.dataset.reaction, moi));
      }
    });
    z.addEventListener('contextmenu', (e) => {
      const ligne = e.target.closest('[data-msg]');
      const m = ligne && affiches.get(ligne.dataset.msg);
      if (!m || e.target.closest('a, audio')) return;
      e.preventDefault();
      ouvrirMenu(m, peut);
    });
    let minuterie = null;
    z.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch') return;
      const ligne = e.target.closest('[data-msg]');
      const m = ligne && affiches.get(ligne.dataset.msg);
      if (!m) return;
      minuterie = setTimeout(() => { navigator.vibrate?.(15); ouvrirMenu(m, peut); }, 550);
    });
    ['pointerup', 'pointercancel', 'pointermove'].forEach((t) => z.addEventListener(t, () => clearTimeout(minuterie), { passive: true }));
  }

  /** Exécute une action puis met l'écran à jour ; une erreur est affichée clairement */
  async function action(fonction, messageOk = '') {
    try {
      await fonction();
      if (messageOk) toast(messageOk);
      await majMessages();
      dessinerListePlusTard();
    } catch (err) {
      toast(err.message, 'erreur');
    }
  }

  /** Menu d'un message : réactions en haut, puis les actions permises */
  async function ouvrirMenu(m, peut) {
    if (m.temporaire || m.enAttenteServeur) return;
    const mien = m.auteurId === moi.id;
    const lisible = !m.supprimePourTous && !m.illisible;
    const appel = (m.pieces || []).some((p) => p.genre === 'appel');
    const choix = [
      peut && lisible && ['repondre', 'repondre', 'Répondre'],
      lisible && m.texte && ['copier', 'copier', 'Copier'],
      lisible && !appel && ['transferer', 'transferer', 'Transférer'],
      !m.supprimePourTous && ['important', 'etoile', importants.has(m.id) ? 'Retirer des importants' : 'Important'],
      peut && !m.supprimePourTous && ['epingler', 'epingle', m.epingleLe ? 'Désépingler' : 'Épingler'],
      mien && lisible && m.texte && msg.modifiable(m) && ['modifier', 'modifier', 'Modifier'],
      mien && ['infos', 'info', 'Infos'],
      ['masquer', 'supprimer', 'Supprimer pour moi'],
      mien && msg.supprimablePourTous(m) && ['supprimer_tous', 'supprimer', 'Supprimer pour tous'],
    ].filter(Boolean);
    const maReaction = (m.reactions || []).find((x) => x.id === moi.id)?.emoji;
    let choisi = null;
    await formulaire({
      titre: 'Message',
      ok: 'Fermer',
      annuler: false,
      html: `
        ${peut && lisible ? `<div class="menu-reactions" role="group" aria-label="Réagir">
          ${msg.EMOJIS.map((e) => `<button type="button" class="reaction-choix ${e === maReaction ? 'mienne' : ''}" data-choix="emoji:${esc(e)}" aria-label="Réagir ${esc(e)}">${esc(e)}</button>`).join('')}</div>` : ''}
        <div class="menu-message">
          ${choix.map(([cle, ic, libelle]) => `<button type="button" class="menu-action ${cle === 'supprimer_tous' || cle === 'masquer' ? 'danger' : ''}" data-choix="${cle}">${icone(ic, 18)}<span>${esc(libelle)}</span></button>`).join('')}
        </div>`,
      apresOuverture: (dlg) => {
        dlg.querySelector('[type=submit]').hidden = true;
        dlg.querySelectorAll('[data-choix]').forEach((b) => b.addEventListener('click', () => { choisi = b.dataset.choix; dlg.close(); }));
      },
    });
    if (!choisi) return;
    if (choisi.startsWith('emoji:')) {
      const e = choisi.slice(6);
      await action(() => msg.reagir(m, e === maReaction ? null : e, moi));
      return;
    }
    switch (choisi) {
      case 'repondre': repondre(m); break;
      case 'copier':
        try { await navigator.clipboard.writeText(m.texte); toast('Message copié'); } catch { toast('Copie impossible sur cet appareil', 'erreur'); }
        break;
      case 'transferer': await transferer(m); break;
      case 'important': {
        const oui = msg.basculerImportant(m.id, moi);
        if (oui) importants.add(m.id); else importants.delete(m.id);
        await majMessages();
        toast(oui ? 'Marqué important' : 'Retiré des importants');
        break;
      }
      case 'epingler': await action(() => msg.epingler(m, !m.epingleLe), m.epingleLe ? 'Message désépinglé' : 'Message épinglé'); break;
      case 'modifier': {
        const v = await formulaire({
          titre: 'Modifier le message', ok: 'Enregistrer',
          html: `<label class="champ"><span>Message</span><textarea name="texte" rows="4" maxlength="4000" required>${esc(m.texte)}</textarea></label>
            <p class="aide">Modifiable pendant ${msg.DELAI_MODIFICATION_MIN} minutes après l'envoi. La mention « modifié » apparaît chez tout le monde.</p>`,
        });
        if (v?.texte?.trim() && v.texte.trim() !== m.texte) await action(() => msg.modifier(m, v.texte, moi), 'Message modifié');
        break;
      }
      case 'infos': infosMessage(m); break;
      case 'masquer':
        if (!await confirmer('Ce message disparaîtra de cet appareil seulement. Les autres participants le gardent.', { titre: 'Supprimer pour moi', ok: 'Supprimer', danger: true })) return;
        msg.masquerPourMoi(m.id, moi);
        masques.add(m.id);
        affiches.delete(m.id);
        zone()?.querySelector(`[data-msg="${CSS.escape(m.id)}"]`)?.remove();
        majEpingles();
        break;
      case 'supprimer_tous':
        if (!await confirmer('Le message (et ses fichiers) sera effacé pour tous les participants, y compris sur le serveur. « Ce message a été supprimé » restera visible.', { titre: 'Supprimer pour tous', ok: 'Supprimer pour tous', danger: true })) return;
        await action(() => msg.supprimerPourTous(m, moi), 'Message supprimé pour tous');
        break;
      default: break;
    }
  }

  /** Répondre : citation au-dessus de la zone de saisie */
  function repondre(m) {
    const barre = fil.querySelector('#fil-reponse');
    if (!barre) return;
    reponseA = m;
    barre.hidden = false;
    barre.innerHTML = `<span class="element-texte"><strong>${icone('repondre', 14)} ${esc(m.auteurId === moi.id ? 'Vous' : personne(m.auteurId)?.nom || '')}</strong>
        <small>${esc(msg.apercu(m).slice(0, 140))}</small></span>
      <button type="button" class="btn-icone" data-annuler-reponse aria-label="Annuler la réponse">${icone('fermer', 16)}</button>`;
    fil.querySelector('#compositeur textarea')?.focus();
  }
  function annulerReponse() {
    reponseA = null;
    const barre = fil.querySelector('#fil-reponse');
    if (barre) { barre.hidden = true; barre.innerHTML = ''; }
  }

  /** Transférer vers 5 conversations au plus (les règles de communication s'appliquent toujours) */
  async function transferer(m) {
    const conversations = (await msg.conversationsDe(moi).catch(() => []))
      .filter((c) => c.id !== conversation.id && peutEnvoyer(c, moi, utilisateurs));
    if (!conversations.length) { toast('Aucune autre conversation disponible', 'info'); return; }
    const v = await formulaire({
      titre: 'Transférer à…', ok: 'Transférer',
      html: `<p class="aide">5 conversations au plus. Le message portera la mention « Transféré ».</p>
        <div class="liste-transfert">${conversations.map((c) => `
          <label class="case"><input type="checkbox" name="c_${esc(c.id)}" value="1"> <span>${esc(titreConv(c))}</span></label>`).join('')}</div>`,
      valider: (val) => {
        const n = Object.keys(val).filter((k) => k.startsWith('c_')).length;
        return !n ? 'Choisissez au moins une conversation.' : n > 5 ? 'Pas plus de 5 conversations à la fois.' : '';
      },
    });
    if (!v) return;
    const cibles = conversations.filter((c) => v[`c_${c.id}`]);
    try {
      // Les fichiers sont récupérés (et déchiffrés) sur l'appareil, puis renvoyés comme nouveaux fichiers
      const pieces = [];
      for (const p of m.pieces || []) {
        let blob = p.blob || fichiersDechiffres.get(p.chemin);
        if (!blob && p.chiffree) blob = await msg.ouvrirPieceChiffree(p);
        if (!blob && p.url) blob = await (await fetch(p.url)).blob();
        if (!blob) throw new Error('Fichier indisponible (réseau ?)');
        pieces.push({ nom: p.nom, type: p.type, taille: blob.size, genre: p.genre, duree: p.duree || null, blob });
      }
      for (const c of cibles) await msg.envoyer(c, moi, { texte: m.texte || '', pieces, transfere: true });
      toast(`Transféré à ${cibles.length} conversation${cibles.length > 1 ? 's' : ''}`);
      dessinerListePlusTard();
    } catch (err) {
      toast(err.message, 'erreur');
    }
  }

  /** Infos : envoyé, distribué à, lu par (avec l'heure de lecture quand le serveur la connaît) */
  function infosMessage(m) {
    const autres = conversation.participants.filter((u) => u !== moi.id);
    const lecture = (u) => (m.lectures || []).find((l) => l.id === u)?.le;
    const lus = autres.filter((u) => (m.luPar || []).includes(u));
    const recus = autres.filter((u) => !lus.includes(u) && (!msg.modeServeur() || (m.recuPar || []).includes(u)));
    const attente = autres.filter((u) => !lus.includes(u) && !recus.includes(u));
    const ligne = (u, quand) => `<li><strong>${esc(personne(u)?.nom || u)}</strong>${quand ? ` <small>${esc(dateHeureFr(quand))}</small>` : ''}</li>`;
    information({
      titre: 'Infos du message',
      ok: 'Fermer',
      html: `<p>Envoyé le ${esc(dateHeureFr(m.envoyeLe))}${m.modifieLe ? ` · modifié le ${esc(dateHeureFr(m.modifieLe))}` : ''}</p>
        <p>${m.chiffre ? `${icone('cadenas', 14)} Chiffré de bout en bout` : conversation.serveur ? `${icone('info', 14)} Non chiffré : un participant n'avait pas encore d'appareil équipé (version 0.19)` : `${icone('info', 14)} Mode local : le message n'a pas quitté cet appareil`}</p>
        <p class="champ-titre"><span class="coches lu">✓✓</span> Lu par (${lus.length})</p><ul class="liste-infos">${lus.map((u) => ligne(u, lecture(u))).join('') || '<li>—</li>'}</ul>
        <p class="champ-titre"><span class="coches">✓✓</span> Distribué à (${recus.length})</p><ul class="liste-infos">${recus.map((u) => ligne(u)).join('') || '<li>—</li>'}</ul>
        ${attente.length ? `<p class="champ-titre"><span class="coches simple">✓</span> Pas encore reçu (${attente.length})</p><ul class="liste-infos">${attente.map((u) => ligne(u)).join('')}</ul>` : ''}`,
    });
  }

  /** Recherche dans la conversation (messages chargés) : surligne et va au plus récent */
  function brancherRecherche() {
    const bandeau = fil.querySelector('#fil-recherche');
    const champ = fil.querySelector('#champ-chercher-fil');
    const compte = fil.querySelector('#resultats-fil');
    let trouves = [];
    let rang = 0;
    fil.querySelector('#btn-chercher-fil').addEventListener('click', () => {
      bandeau.hidden = !bandeau.hidden;
      if (!bandeau.hidden) champ.focus();
      else { champ.value = ''; champ.dispatchEvent(new Event('input')); }
    });
    champ.addEventListener('input', () => {
      const t = champ.value.trim().toLowerCase();
      $$('.bulle-trouvee', zone()).forEach((el) => el.classList.remove('bulle-trouvee'));
      trouves = !t ? [] : [...affiches.values()].filter((m) => !m.supprimePourTous && `${m.texte} ${(m.pieces || []).map((p) => p.nom).join(' ')}`.toLowerCase().includes(t)).map((m) => m.id).reverse();
      trouves.forEach((i) => zone()?.querySelector(`[data-msg="${CSS.escape(i)}"]`)?.classList.add('bulle-trouvee'));
      compte.textContent = t ? `${trouves.length} résultat${trouves.length > 1 ? 's' : ''}` : '';
      rang = 0;
      if (trouves.length) allerAuMessage(trouves[0]);
    });
    champ.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || !trouves.length) return;
      e.preventDefault();
      rang = (rang + 1) % trouves.length;
      allerAuMessage(trouves[rang]);
    });
  }

  /** Code de sécurité : identique sur les deux téléphones si personne n'a substitué de clé */
  async function codeSecurite() {
    try {
      const { code, appareils } = await msg.codeSecurite(autreDe(conversation));
      information({
        titre: 'Chiffrement de bout en bout', ok: 'Fermer',
        html: `<p>Les messages et fichiers de cette conversation sont chiffrés sur votre téléphone et ne peuvent être lus que par vous et ${esc(titreConv(conversation))}. Le serveur ne voit que des données illisibles.</p>
          <p class="code-securite">${esc(code)}</p>
          <p class="aide">Comparez ce code avec celui affiché sur le téléphone de votre collègue (en personne ou par appel). S'il est identique, personne n'a pu s'interposer. Il change quand l'un de vous utilise un nouvel appareil (${appareils} appareil(s) en tout).</p>`,
      });
    } catch {
      toast('Code indisponible : réseau nécessaire', 'erreur');
    }
  }

  if (conversation) {
    const peut = peutEnvoyer(conversation, moi, utilisateurs);
    fil.innerHTML = `
      <header class="fil-entete">
        <a class="btn-icone fil-retour" href="#/messagerie" aria-label="Retour aux conversations">${icone('gauche', 20)}</a>
        ${avatarConv(conversation)}
        <div class="element-texte"><strong>${esc(titreConv(conversation))}</strong><small class="meta" id="fil-sous-titre">${esc(sousTitreConv(conversation))}</small></div>
        <button type="button" class="btn-icone" id="btn-chercher-fil" aria-label="Rechercher dans la conversation" title="Rechercher">${icone('recherche', 20)}</button>
        ${conversation.serveur && conversation.type === 'directe'
          ? `<button type="button" class="btn-icone" id="btn-securite" aria-label="Code de sécurité" title="Chiffrement : code de sécurité">${icone('bouclier', 20)}</button>` : ''}
        ${peut && conversation.serveur && conversation.type === 'directe' && appels.appelsDisponibles()
          ? `<button type="button" class="btn-icone btn-appel" id="btn-appel" aria-label="Appel vocal" title="Appel vocal">${icone('telephone', 20)}</button>` : ''}
      </header>
      <div class="fil-recherche" id="fil-recherche" hidden>
        <input type="search" id="champ-chercher-fil" placeholder="Rechercher dans la conversation" aria-label="Rechercher dans la conversation">
        <small id="resultats-fil"></small>
      </div>
      <button type="button" class="fil-epingles" id="fil-epingles" hidden></button>
      <div class="fil-messages" id="fil-messages" aria-live="polite"></div>
      <div class="saisie-indicateur" id="saisie" hidden><span class="points"><i></i><i></i><i></i></span><span></span></div>
      <button type="button" class="btn-bas" id="btn-bas" hidden aria-label="Aller aux derniers messages">${icone('gauche', 18)}<span></span></button>
      ${peut ? `
        <div class="fil-pieces" id="fil-pieces" hidden></div>
        <div class="fil-reponse" id="fil-reponse" hidden></div>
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
    brancherActions(zone(), peut);
    brancherRecherche();
    fil.querySelector('#fil-epingles').addEventListener('click', (e) => {
      allerAuMessage(e.currentTarget.dataset.aller);
      rangEpingle++;
      majEpingles();
    });
    fil.querySelector('#btn-securite')?.addEventListener('click', () => codeSecurite());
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
    fil.querySelector('#fil-reponse').addEventListener('click', (e) => { if (e.target.closest('[data-annuler-reponse]')) annulerReponse(); });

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
          // Audit 0.20 : le CONTENU doit correspondre à l'extension (un programme renommé est refusé)
          const probleme = await verifierContenu(f);
          if (probleme) throw new Error(probleme);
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
      const temporaire = { id: `tmp_${Date.now()}`, auteurId: moi.id, texte: contenu.texte || '', pieces: contenu.pieces || [], repondA: contenu.repondA || null, envoyeLe: new Date().toISOString(), temporaire: true };
      zone().querySelector('.fil-vide')?.remove();
      zone().insertAdjacentHTML('beforeend', htmlMessage(temporaire, dernierAffiche, { animer: true }));
      allerEnBas(true);
      try {
        await msg.envoyer(conversation, moi, contenu);
        await majMessages({ apresEnvoi: true });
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
      const contenu = { texte: zoneTexte.value, pieces, repondA: reponseA?.id || null };
      annulerReponse();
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
