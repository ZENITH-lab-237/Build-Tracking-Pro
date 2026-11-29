/**
 * views/messagerie.js — Messagerie interne de l'entreprise.
 *
 *   #/messagerie          -> liste des conversations
 *   #/messagerie/<id>     -> une conversation (sur ordinateur : liste à gauche, conversation à droite)
 *
 * Fonctions : messages texte, messages VOCAUX (micro du téléphone), photos et documents
 * (PDF, Word, Excel, PowerPoint, texte), groupes de chantier et de direction, accusés de lecture.
 * Le fond de la conversation porte le nom de l'entreprise.
 * Qui peut écrire à qui : voir js/messagerie-regles.js.
 */

import * as auth from '../auth.js';
import * as msg from '../messagerie.js';
import { peutEnvoyer, repartirDestinataires } from '../messagerie-regles.js';
import { entreprise } from '../entreprise.js';
import { reduireImage } from '../images.js';
import { icone } from '../icones.js';
import { formulaire, information } from '../ui.js';
import { esc, toast, initiales, dateFr, aujourdhui, $$ } from '../utils.js';
import { allerA, etatVide } from '../app.js';
import { SERVEUR } from '../serveur.js';

/* ------------------------------------------------------------------ */
/* Outils d'affichage                                                  */
/* ------------------------------------------------------------------ */

const heure = (iso) => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
const taille = (o) => (o > 1024 * 1024 ? `${(o / 1024 / 1024).toFixed(1)} Mo` : `${Math.max(1, Math.round(o / 1024))} Ko`);
const duree = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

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
 * Adresses temporaires ("blob:") des fichiers affichés. On les libère à chaque
 * nouvel affichage pour ne pas encombrer la mémoire du téléphone.
 */
let adresses = [];
function adresse(piece) {
  // Fichier sur le serveur : lien signé temporaire (uniquement vers notre serveur)
  if (typeof piece.url === 'string' && piece.url.startsWith(`${SERVEUR.url}/storage/v1/object/sign/`)) return piece.url;
  if (!(piece.blob instanceof Blob)) return '';
  // Sécurité : on impose un type sûr (jamais de page web exécutable)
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

/* ------------------------------------------------------------------ */
/* Écran                                                               */
/* ------------------------------------------------------------------ */

export async function afficher(conteneur, { id, query }) {
  const moi = auth.utilisateurCourant();
  await msg.preparerGroupes().catch(() => {});
  // Mode serveur : tous les comptes de l'entreprise (même créés sur un autre appareil)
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
            ? (navigator.onLine ? `${icone('nuage', 14)} En ligne : les messages arrivent sur le téléphone du destinataire`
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
  // Fond au nom de l'entreprise (posé par JavaScript : l'adresse de l'image contient des guillemets)
  fil.style.setProperty('--fond-entreprise', fondEntreprise());

  /* ---------- Liste des conversations ---------- */
  const titreConv = (c) => (c.type === 'groupe' ? c.nom : personne(c.participants.find((p) => p !== moi.id))?.nom || 'Conversation');
  const sousTitreConv = (c) => {
    if (c.type === 'groupe') return `${c.sousTitre} · ${c.participants.length} membres`;
    const autre = personne(c.participants.find((p) => p !== moi.id));
    return autre ? (autre.fonction || auth.ROLES[autre.role]?.libelle) : '';
  };
  const avatarConv = (c) => (c.type === 'groupe'
    ? `<span class="avatar avatar-groupe">${icone(c.chantierId ? 'chantier' : 'entreprise', 18)}</span>`
    : `<span class="avatar">${esc(initiales(titreConv(c)))}</span>`);

  async function dessinerListe() {
    const conversations = await msg.conversationsDe(moi);
    // Les conversations directes vides n'apparaissent pas (sauf celle ouverte)
    const visibles = conversations.filter((c) => c.type === 'groupe' || c.dernier || c.id === id);
    liste.innerHTML = visibles.map((c) => `
      <li><a class="conv ${c.id === id ? 'actif' : ''}" href="#/messagerie/${esc(encodeURIComponent(c.id))}" data-recherche="${esc(titreConv(c).toLowerCase())}">
        ${avatarConv(c)}
        <span class="conv-texte">
          <span class="conv-ligne"><strong>${esc(titreConv(c))}</strong><small>${c.dernier ? (c.dernier.envoyeLe.slice(0, 10) === aujourdhui() ? heure(c.dernier.envoyeLe) : dateFr(c.dernier.envoyeLe)) : ''}</small></span>
          <span class="conv-ligne"><span class="conv-apercu">${c.dernier && c.type === 'groupe' && c.dernier.auteurId !== moi.id ? `${esc(personne(c.dernier.auteurId)?.nom.split(' ')[0] || '')} : ` : ''}${esc(msg.apercu(c.dernier))}</span>
            ${c.nonLus ? `<span class="badge-nonlus" aria-label="${c.nonLus} non lu(s)">${c.nonLus}</span>` : ''}</span>
        </span>
      </a></li>`).join('') || `<li>${etatVide('message', 'Aucune conversation', 'Touchez « Nouveau » pour écrire à un collègue.')}</li>`;
    const t = conteneur.querySelector('#conv-recherche').value.trim().toLowerCase();
    if (t) $$('[data-recherche]', liste).forEach((a) => { a.parentElement.hidden = !a.dataset.recherche.includes(t); });
  }

  conteneur.querySelector('#conv-recherche').addEventListener('input', dessinerListe);
  conteneur.querySelector('#btn-nouveau-message').addEventListener('click', () => nouveauMessage(moi, utilisateurs));

  /* ---------- Conversation ouverte ---------- */
  let conversation = id ? await msg.obtenirConversation(id).catch(() => null) : null;
  if (id && (!conversation || !conversation.participants.includes(moi.id))) {
    fil.innerHTML = etatVide('cadenas', 'Conversation non accessible');
    conversation = null;
  } else if (!conversation) {
    fil.innerHTML = `<div class="fil-accueil">${icone('message', 40)}<strong>${esc(entreprise().raisonSociale)}</strong><p>Choisissez une conversation ou écrivez à un collègue.</p></div>`;
  }

  async function dessinerMessages() {
    const zone = fil.querySelector('#fil-messages');
    if (!zone) return;
    const enBas = zone.scrollHeight - zone.scrollTop - zone.clientHeight < 80;
    libererAdresses();
    const messages = await msg.messagesDe(conversation.id);
    let jour = '';
    zone.innerHTML = messages.map((m) => {
      const mien = m.auteurId === moi.id;
      const auteur = personne(m.auteurId);
      const separateur = m.envoyeLe.slice(0, 10) !== jour
        ? `<div class="fil-jour"><span>${m.envoyeLe.slice(0, 10) === aujourdhui() ? 'Aujourd\'hui' : dateFr(m.envoyeLe)}</span></div>` : '';
      jour = m.envoyeLe.slice(0, 10);
      const autresLecteurs = (m.luPar || []).filter((u) => u !== moi.id).length;
      const lu = conversation.type === 'groupe' ? (autresLecteurs ? `Lu par ${autresLecteurs}` : 'Envoyé') : (autresLecteurs ? 'Lu' : 'Envoyé');
      return `${separateur}
        <div class="bulle-ligne ${mien ? 'mien' : ''}">
          ${!mien && conversation.type === 'groupe' ? `<span class="avatar avatar-petit">${esc(initiales(auteur?.nom))}</span>` : ''}
          <div class="bulle">
            ${!mien && conversation.type === 'groupe' ? `<span class="bulle-auteur">${esc(auteur?.nom || '—')} · ${esc(auteur?.fonction || '')}</span>` : ''}
            ${(m.pieces || []).map((p, i) => pieceHtml(p, m.id, i)).join('')}
            ${m.texte ? `<p class="bulle-texte">${esc(m.texte)}</p>` : ''}
            <span class="bulle-meta">${heure(m.envoyeLe)}${mien ? ` · ${m.enAttenteServeur ? 'En attente d\'envoi' : lu}` : ''}</span>
          </div>
        </div>`;
    }).join('') || `<div class="fil-vide">${icone('message', 32)}<p>Aucun message. Écrivez le premier !</p></div>`;
    if (enBas || !zone.dataset.initialise) zone.scrollTop = zone.scrollHeight;
    zone.dataset.initialise = '1';

    // Ouvrir une photo en grand
    $$('[data-photo]', zone).forEach((b) => b.addEventListener('click', () => {
      information({ titre: 'Photo', html: `<img class="image-pleine" src="${b.querySelector('img').src}" alt="Photo envoyée">`, ok: 'Fermer' });
    }));
    await msg.marquerLus(conversation.id, moi).catch(() => {});
  }

  function pieceHtml(p) {
    const url = adresse(p);
    if (!url) return '<p class="piece-indisponible">Fichier non disponible sur cet appareil</p>';
    if (p.genre === 'image') return `<button type="button" class="piece-image" data-photo><img src="${url}" alt="${esc(p.nom)}"></button>`;
    if (p.genre === 'audio') return `<div class="piece-audio">${icone('micro', 18)}<audio controls preload="metadata" src="${url}"></audio><small>${p.duree ? duree(p.duree) : ''}</small></div>`;
    const t = msg.TYPES_AUTORISES[p.type] || { libelle: 'Fichier', icone: 'document' };
    return `<a class="piece-doc" href="${url}" download="${esc(p.nom)}">
        <span class="element-icone">${icone(t.icone, 20)}</span>
        <span class="element-texte"><strong>${esc(p.nom)}</strong><small>${esc(t.libelle)} · ${taille(p.taille)}</small></span>
        ${icone('telecharger', 18)}</a>`;
  }

  if (conversation) {
    const peut = peutEnvoyer(conversation, moi, utilisateurs);
    fil.innerHTML = `
      <header class="fil-entete">
        <a class="btn-icone fil-retour" href="#/messagerie" aria-label="Retour aux conversations">${icone('gauche', 20)}</a>
        ${avatarConv(conversation)}
        <div class="element-texte"><strong>${esc(titreConv(conversation))}</strong><small class="meta">${esc(sousTitreConv(conversation))}</small></div>
      </header>
      <div class="fil-messages" id="fil-messages" aria-live="polite"></div>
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
          <span class="point-rouge"></span><strong id="chrono">0:00</strong><span class="meta">Enregistrement…</span>
          <button type="button" class="btn btn-fantome btn-petit" id="vocal-annuler">Annuler</button>
          <button type="button" class="btn-rond btn-envoyer" id="vocal-envoyer" aria-label="Envoyer le message vocal">${icone('envoyer', 20)}</button>
        </div>` : `
        <p class="fil-interdit">${icone('cadenas', 16)} Vous ne pouvez pas écrire dans cette conversation.</p>`}
    `;
    // La saisie est utilisable tout de suite, sans attendre le chargement des messages (réseau lent)
    if (peut) brancherCompositeur();
    await dessinerMessages();
  }

  /* ---------- Saisie : texte, fichiers, vocal ---------- */
  function brancherCompositeur() {
    const form = fil.querySelector('#compositeur');
    const zoneTexte = form.texte;
    const btnEnvoyer = fil.querySelector('#btn-envoyer');
    const btnMicro = fil.querySelector('#btn-micro');
    const zonePieces = fil.querySelector('#fil-pieces');
    let pieces = []; // pièces jointes en attente d'envoi

    // Le bouton "envoyer" remplace le micro dès qu'il y a quelque chose à envoyer
    const majBoutons = () => {
      const plein = zoneTexte.value.trim() || pieces.length;
      btnEnvoyer.hidden = !plein;
      btnMicro.hidden = Boolean(plein);
    };
    const dessinerPieces = () => {
      zonePieces.hidden = !pieces.length;
      zonePieces.innerHTML = pieces.map((p, i) => `
        <span class="puce-piece">${icone(p.genre === 'image' ? 'image' : 'document', 16)}<span>${esc(p.nom)}</span><small>${taille(p.taille)}</small>
          <button type="button" class="btn-icone" data-retirer="${i}" aria-label="Retirer ${esc(p.nom)}">${icone('fermer', 14)}</button></span>`).join('');
      $$('[data-retirer]', zonePieces).forEach((b) => b.addEventListener('click', () => { pieces.splice(Number(b.dataset.retirer), 1); dessinerPieces(); majBoutons(); }));
    };

    // La zone de texte grandit avec le message (jusqu'à 6 lignes)
    zoneTexte.addEventListener('input', () => {
      zoneTexte.style.height = 'auto';
      zoneTexte.style.height = `${Math.min(zoneTexte.scrollHeight, 140)}px`;
      majBoutons();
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
            // Les photos sont réduites (forfait internet et mémoire du téléphone)
            const blob = await (await fetch(await reduireImage(f, { tailleMax: 1600 }))).blob();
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

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!zoneTexte.value.trim() && !pieces.length) return;
      try {
        await msg.envoyer(conversation, moi, { texte: zoneTexte.value, pieces });
      } catch (err) {
        toast(err.message, 'erreur');
        return;
      }
      zoneTexte.value = '';
      zoneTexte.style.height = 'auto';
      pieces = [];
      dessinerPieces();
      majBoutons();
      await dessinerMessages();
      await dessinerListe();
      zoneTexte.focus();
    });

    /* Message vocal (micro du téléphone) */
    const panneauVocal = fil.querySelector('#enregistrement');
    let enregistreur = null;
    let morceaux = [];
    let debut = 0;
    let minuterie = null;
    let envoyerApres = false;

    const arreter = (envoyer) => {
      envoyerApres = envoyer;
      if (enregistreur?.state === 'recording') enregistreur.stop();
    };

    btnMicro.addEventListener('click', async () => {
      if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
        toast('Cet appareil ne permet pas l\'enregistrement vocal', 'erreur');
        return;
      }
      let flux;
      try {
        flux = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch {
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
        flux.getTracks().forEach((t) => t.stop()); // on libère le micro
        panneauVocal.hidden = true;
        form.hidden = false;
        const secondes = (Date.now() - debut) / 1000;
        if (!envoyerApres || secondes < 1) return;
        const type = (enregistreur.mimeType || format || 'audio/webm').split(';')[0];
        const blob = new Blob(morceaux, { type });
        try {
          await msg.envoyer(conversation, moi, { pieces: [{ nom: `vocal-${Date.now()}.${type.includes('mp4') ? 'm4a' : 'webm'}`, type, taille: blob.size, genre: 'audio', blob, duree: Math.round(secondes) }] });
        } catch (err) { toast(err.message, 'erreur'); return; }
        await dessinerMessages();
        await dessinerListe();
      };
      enregistreur.start();
      debut = Date.now();
      form.hidden = true;
      panneauVocal.hidden = false;
      fil.querySelector('#chrono').textContent = '0:00';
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

  // Un message arrive dans un autre onglet de cet appareil : on met l'écran à jour
  msg.surNouveauMessage(async (e) => {
    if (!document.body.contains(racine)) return; // l'utilisateur a quitté la messagerie
    await dessinerListe();
    if (conversation && e.data?.conversationId === conversation.id) await dessinerMessages();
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
  // Une seule ligne d'explication par rôle non joignable
  const parRole = [...new Map(refuses.map((r) => [r.utilisateur.role, r])).values()];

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
            <button type="button" class="destinataire" data-id="${esc(u.id)}" data-recherche="${esc(`${u.nom} ${u.fonction}`.toLowerCase())}">
              <span class="avatar">${esc(initiales(u.nom))}</span>
              <span class="element-texte"><strong>${esc(u.nom)}</strong><small>${esc(u.fonction || auth.ROLES[u.role]?.libelle)}</small></span>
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
        dlg.querySelectorAll('.destinataire').forEach((b) => { b.hidden = t && !b.dataset.recherche.includes(t); });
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
