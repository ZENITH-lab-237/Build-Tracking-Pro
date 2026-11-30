/**
 * appels.js — Appels VOCAUX dans la messagerie (version 0.7).
 *
 * Principe :
 *   - l'audio passe DIRECTEMENT d'un téléphone à l'autre (technologie WebRTC, chiffrée de bout
 *     en bout par le navigateur : le serveur n'entend jamais la conversation) ;
 *   - le serveur Supabase sert seulement à « faire sonner » et à échanger les informations
 *     techniques de connexion (la "signalisation") ;
 *   - les règles sont celles des messages : on ne peut appeler que quelqu'un à qui l'on peut
 *     écrire (ex. un ouvrier ne peut pas appeler le DG). C'est le SERVEUR qui le vérifie
 *     (fonction lancer_appel), pas seulement l'écran ;
 *   - chaque appel laisse une trace dans la conversation : « Appel vocal · 2:14 »,
 *     « Appel manqué », « Appel refusé ».
 *
 * Déroulement d'un appel (A appelle B) :
 *   1. A : rpc lancer_appel  -> une ligne "appels" (statut "sonne") est créée ;
 *   2. B : la reçoit en temps réel -> écran d'appel entrant + sonnerie + vibration ;
 *   3. B accepte : rpc repondre_appel -> rejoint le canal privé "appel:<id>" et envoie « pret » ;
 *   4. A envoie son « offre » WebRTC, B répond ; les « candidats ICE » (chemins réseau) s'échangent ;
 *   5. l'audio circule ; celui qui raccroche envoie « fin » et appelle rpc terminer_appel.
 *   Sans réponse au bout de 35 secondes, l'appel est noté « manqué ».
 *
 * Réseaux difficiles (version 0.7.1) : quand la connexion DIRECTE est impossible (Wi-Fi qui isole
 * les appareils, réseau mobile partagé derrière une seule adresse), l'audio passe par un RELAIS
 * (serveur TURN). La liste des serveurs est donnée par la fonction serveur "serveurs-appel", qui
 * garde les clés du relais secrètes. Chaque appel envoie aussi un DIAGNOSTIC technique au serveur
 * (types de chemins réseau, état de la connexion, son reçu) pour comprendre un appel sans son.
 */

import { sb, estConnecte } from './serveur.js';
import { profilParUuid } from './messagerie-serveur.js';
import { icone } from './icones.js';
import { esc, toast, initiales } from './utils.js';

/** Serveurs de secours si la fonction "serveurs-appel" ne répond pas (STUN seulement, sans relais) */
const SERVEURS_ICE_SECOURS = [
  { urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] },
];
const DUREE_SONNERIE_MS = 35_000;   // au-delà : appel manqué
const DELAI_COUPURE_MS = 12_000;    // connexion perdue depuis 12 s : on raccroche
const DELAI_CONNEXION_MS = 20_000;  // décroché mais toujours pas de son au bout de 20 s : échec

/* Liste des serveurs STUN/TURN, gardée 30 minutes (les identifiants du relais sont temporaires) */
let serveursIce = null;
async function obtenirServeursIce(appelId) {
  if (serveursIce && serveursIce.relais !== 'refuse' && serveursIce.expire > Date.now()) return serveursIce;
  try {
    // Le serveur ne donne le relais que pour un appel en cours (identifiant de l'appel obligatoire)
    const { data, error } = await sb().functions.invoke('serveurs-appel', { body: { appel: appelId } });
    if (error || !Array.isArray(data?.iceServers)) throw new Error('réponse invalide');
    serveursIce = { liste: data.iceServers, relais: data.relais || 'aucun', expire: Date.now() + 30 * 60_000 };
  } catch {
    serveursIce = { liste: SERVEURS_ICE_SECOURS, relais: 'aucun', expire: Date.now() + 60_000 };
  }
  return serveursIce;
}

/** Type d'un chemin réseau : "host" (même réseau), "srflx" (adresse publique), "relay" (relais TURN) */
const typeCandidat = (texte) => / typ (\w+)/.exec(texte || '')?.[1] || 'inconnu';

let monUuid = null;
let ecoute = null;     // canal temps réel qui surveille les appels qui me concernent
let appel = null;      // l'appel en cours (un seul à la fois), voir creerEtat()

/* ------------------------------------------------------------------ */
/* Démarrage : écoute des appels entrants                              */
/* ------------------------------------------------------------------ */

/** À appeler une fois au démarrage de l'application */
export function demarrerAppels() {
  window.addEventListener('btp:serveur-connecte', brancher);
  window.addEventListener('btp:serveur-deconnecte', debrancher);
  // Fermeture de la page pendant un appel : on prévient l'autre personne
  window.addEventListener('pagehide', () => { if (appel) raccrocher({ silencieux: true }); });
  brancher();
}

async function brancher() {
  if (!estConnecte()) return;
  const { data } = await sb().auth.getSession();
  const uid = data.session?.user?.id;
  if (!uid || (ecoute && uid === monUuid)) return;
  debrancher();
  monUuid = uid;
  // Changements sur les appels où je suis appelé OU appelant (les règles du serveur filtrent aussi)
  ecoute = sb().channel(`appels-${uid}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'appels', filter: `appele=eq.${uid}` }, (e) => surChangement(e.new))
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'appels', filter: `appelant=eq.${uid}` }, (e) => surChangement(e.new))
    .subscribe();
  // Appels que J'AI lancés ou décrochés et restés ouverts (application fermée en plein appel) :
  // ils ne peuvent plus être actifs, on les termine pour ne pas rester « déjà en ligne »
  const { data: ouverts } = await sb().from('appels').select('id, appele, statut')
    .or(`appelant.eq.${uid},and(appele.eq.${uid},statut.eq.en_cours)`).in('statut', ['sonne', 'en_cours']);
  for (const o of ouverts || []) if (!appel) await sb().rpc('terminer_appel', { p_appel: o.id });
  // Un appel sonnait déjà à l'ouverture de l'application ?
  const { data: enCours } = await sb().from('appels').select('*').eq('appele', uid).eq('statut', 'sonne')
    .gt('cree_le', new Date(Date.now() - DUREE_SONNERIE_MS).toISOString()).limit(1);
  if (enCours?.[0]) surChangement(enCours[0]);
}

function debrancher() {
  if (appel) raccrocher({ silencieux: true });
  if (ecoute) sb()?.removeChannel(ecoute);
  ecoute = null;
  monUuid = null;
}

/** Les appels sont possibles : serveur connecté et navigateur compatible */
export const appelsDisponibles = () => estConnecte() && Boolean(window.RTCPeerConnection && navigator.mediaDevices?.getUserMedia);

/** Un appel est-il en cours ? (pour griser le bouton d'appel) */
export const appelEnCours = () => Boolean(appel);

/** Réagit à un changement d'état d'un appel (reçu en temps réel) */
async function surChangement(a) {
  if (!a?.id) return;
  // Nouvel appel entrant
  if (a.appele === monUuid && a.statut === 'sonne' && !appel) {
    if (Date.now() - new Date(a.cree_le).getTime() > DUREE_SONNERIE_MS) return; // trop ancien
    const p = await profilParUuid(a.appelant);
    appel = creerEtat(a.id, 'appele', { nom: p?.nom || 'Appel entrant', fonction: p?.fonction || '' });
    appel.ice = obtenirServeursIce(appel.id); // préparé pendant la sonnerie
    afficherEcran('entrant');
    demarrerSonnerie('entrant');
    appel.minuteries.push(setTimeout(() => { if (appel?.etat === 'entrant') finir('Appel manqué'); }, DUREE_SONNERIE_MS));
    return;
  }
  if (!appel || a.id !== appel.id) return;
  // L'autre personne a refusé, ou l'appel a été arrêté ailleurs
  if (a.statut === 'refuse') finir('Appel refusé');
  else if (a.statut === 'manque') finir(appel.role === 'appelant' ? 'Sans réponse' : 'Appel manqué');
  else if (a.statut === 'termine') finir('Appel terminé');
  else if (a.statut === 'en_cours' && appel.role === 'appelant' && appel.etat === 'sortant') {
    arreterSonnerie();
    majEtat('connexion');
  }
}

/* ------------------------------------------------------------------ */
/* Lancer / accepter / refuser / raccrocher                            */
/* ------------------------------------------------------------------ */

/** État d'un appel */
function creerEtat(id, role, autre) {
  return {
    id, role, autre, etat: '', pc: null, canal: null, flux: null, debut: 0, muet: false, minuteries: [], candidatsEnAttente: [], ice: null,
    // Diagnostic envoyé au serveur à la fin (aucune donnée personnelle : seulement des informations réseau)
    diag: { navigateur: navigator.userAgent.slice(0, 160), reseau: navigator.connection?.effectiveType || '', relais: '', locaux: {}, distants: {}, etats: [], paire: '', octetsRecus: 0, signaux: {} },
  };
}

/**
 * Appelle l'autre personne d'une conversation DIRECTE.
 *   conversationId : identifiant de la conversation (serveur)
 *   autre          : { nom, fonction } pour l'affichage
 */
export async function lancerAppel(conversationId, autre) {
  if (appel) return toast('Un appel est déjà en cours', 'info');
  if (!appelsDisponibles()) return toast('Appel impossible : connexion au serveur nécessaire', 'erreur');
  const flux = await ouvrirMicro();
  if (!flux) return;
  const { data: id, error } = await sb().rpc('lancer_appel', { p_conversation: conversationId });
  if (error || !id) {
    flux.getTracks().forEach((t) => t.stop());
    return toast(error?.code === 'P0001' ? error.message : 'Appel non autorisé ou serveur injoignable', 'erreur');
  }
  appel = creerEtat(id, 'appelant', autre);
  appel.flux = flux;
  appel.ice = obtenirServeursIce(appel.id); // préparé pendant la sonnerie
  afficherEcran('sortant');
  demarrerSonnerie('sortant');
  rejoindreCanal();
  // Personne ne répond : appel manqué
  appel.minuteries.push(setTimeout(() => { if (appel?.etat === 'sortant') raccrocher(); }, DUREE_SONNERIE_MS));
}

/** L'appelé décroche */
async function accepter() {
  if (!appel || appel.etat !== 'entrant') return;
  arreterSonnerie();
  majEtat('connexion');
  appel.flux = await ouvrirMicro();
  if (!appel) return;
  if (!appel.flux) { await sb().rpc('repondre_appel', { p_appel: appel.id, p_accepte: false }); finir('Micro indisponible'); return; }
  const { error } = await sb().rpc('repondre_appel', { p_appel: appel.id, p_accepte: true });
  if (error) { finir('Appel terminé'); return; }
  // Une fois dans le canal, on prévient l'appelant qu'on est prêt à recevoir son offre
  rejoindreCanal(() => envoyerSignal('pret', {}));
}

/** L'appelé refuse */
async function refuser() {
  if (!appel) return;
  const id = appel.id;
  finir('Appel refusé');
  await sb().rpc('repondre_appel', { p_appel: id, p_accepte: false });
}

/** Raccrocher (ou annuler un appel qui sonne). "silencieux" : sans écran de fin */
export async function raccrocher({ silencieux = false } = {}) {
  if (!appel) return;
  const id = appel.id;
  envoyerSignal('fin', {});
  const duree = appel.debut ? Math.round((Date.now() - appel.debut) / 1000) : 0;
  finir(appel.etat === 'sortant' ? 'Appel annulé' : `Appel terminé${duree ? ` · ${formatDuree(duree)}` : ''}`, { silencieux });
  await sb().rpc('terminer_appel', { p_appel: id }); // trace dans la conversation
}

/** Fin de l'appel côté appareil : on libère le micro, la connexion et l'écran */
function finir(message, { silencieux = false } = {}) {
  if (!appel) return;
  const a = appel;
  appel = null;
  envoyerDiagnostic(a);
  arreterSonnerie();
  a.minuteries.forEach(clearTimeout);
  clearInterval(a.chrono);
  a.flux?.getTracks().forEach((t) => t.stop());
  try { a.pc?.close(); } catch { /* déjà fermée */ }
  if (a.canal) sb().removeChannel(a.canal);
  document.getElementById('audio-appel')?.remove();
  navigator.vibrate?.(0);
  const ecran = document.getElementById('appel-ecran');
  if (!ecran) return;
  if (silencieux) { ecran.remove(); return; }
  ecran.dataset.etat = 'fin';
  ecran.querySelector('#appel-etat').textContent = message;
  ecran.querySelector('.appel-actions').innerHTML = '';
  setTimeout(() => { ecran.classList.add('appel-sortie'); setTimeout(() => ecran.remove(), 280); }, 1400);
}

/** Demande l'accès au micro (avec réduction d'écho et de bruit : utile sur les chantiers) */
async function ouvrirMicro() {
  try {
    // Anti-écho : on EXIGE l'annulation d'écho ("exact") quand le téléphone la propose ; sinon on la demande
    // simplement. Mono et 48 kHz : le format que l'annulation d'écho de Chrome traite le mieux.
    const voix = { noiseSuppression: true, autoGainControl: true, channelCount: 1, sampleRate: 48000 };
    try {
      return await navigator.mediaDevices.getUserMedia({ audio: { ...voix, echoCancellation: { exact: true } } });
    } catch {
      return await navigator.mediaDevices.getUserMedia({ audio: { ...voix, echoCancellation: true } });
    }
  } catch {
    toast('Micro refusé : autorisez le micro pour cette application dans le navigateur.', 'erreur');
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Signalisation : canal privé "appel:<id>" (seuls les 2 interlocuteurs */
/* y ont accès, règle vérifiée par le serveur)                         */
/* ------------------------------------------------------------------ */

function rejoindreCanal(quandPret) {
  const a = appel;
  a.canal = sb().channel(`appel:${a.id}`, { config: { private: true, broadcast: { self: false } } })
    .on('broadcast', { event: 'signal' }, ({ payload }) => surSignal(a, payload))
    .subscribe((statut) => {
      if (statut === 'SUBSCRIBED') quandPret?.();
      if ((statut === 'CHANNEL_ERROR' || statut === 'TIMED_OUT') && appel === a) {
        toast('Connexion de l\'appel impossible', 'erreur');
        raccrocher();
      }
    });
}

function envoyerSignal(type, donnees) {
  appel?.canal?.send({ type: 'broadcast', event: 'signal', payload: { type, ...donnees } });
}

async function surSignal(a, s) {
  if (appel !== a) return; // message d'un ancien appel
  a.diag.signaux[s.type] = (a.diag.signaux[s.type] || 0) + 1;
  if (s.type === 'ice' && s.candidat) { const t = typeCandidat(s.candidat.candidate); a.diag.distants[t] = (a.diag.distants[t] || 0) + 1; }
  try {
    if (s.type === 'pret' && a.role === 'appelant') {
      // L'appelé a décroché et nous écoute : on lui envoie notre « offre »
      const pc = await creerConnexion(a);
      await pc.setLocalDescription(await pc.createOffer());
      envoyerSignal('offre', { sdp: pc.localDescription.toJSON() });
    } else if (s.type === 'offre' && a.role === 'appele') {
      const pc = await creerConnexion(a);
      await pc.setRemoteDescription(s.sdp);
      await ajouterCandidatsEnAttente(a);
      await pc.setLocalDescription(await pc.createAnswer());
      envoyerSignal('reponse', { sdp: pc.localDescription.toJSON() });
    } else if (s.type === 'reponse' && a.pc) {
      await a.pc.setRemoteDescription(s.sdp);
      await ajouterCandidatsEnAttente(a);
    } else if (s.type === 'ice' && s.candidat) {
      // Un chemin réseau peut arriver avant l'offre : on le garde de côté
      if (a.pc?.remoteDescription) await a.pc.addIceCandidate(s.candidat);
      else a.candidatsEnAttente.push(s.candidat);
    } else if (s.type === 'fin') {
      const duree = a.debut ? Math.round((Date.now() - a.debut) / 1000) : 0;
      finir(`Appel terminé${duree ? ` · ${formatDuree(duree)}` : ''}`);
    }
  } catch (err) {
    console.warn('Signal d\'appel non traité', err);
    a.diag.erreur = String(err?.message || err).slice(0, 200);
  }
}

async function ajouterCandidatsEnAttente(a) {
  for (const c of a.candidatsEnAttente.splice(0)) await a.pc.addIceCandidate(c).catch(() => {});
}

/** Connexion audio entre les deux appareils (directe si possible, sinon par le relais TURN) */
async function creerConnexion(a) {
  if (a.pc) return a.pc; // une seule connexion par appel
  const ice = await (a.ice || obtenirServeursIce(a.id));
  a.diag.relais = ice.relais;
  const pc = new RTCPeerConnection({ iceServers: ice.liste, iceCandidatePoolSize: 2 });
  a.pc = pc;
  a.flux.getTracks().forEach((t) => pc.addTrack(t, a.flux));
  // Diagnostic : l'annulation d'écho est-elle VRAIMENT active sur ce téléphone ?
  const reglages = a.flux.getAudioTracks()[0]?.getSettings?.() || {};
  a.diag.micro = { antiEcho: reglages.echoCancellation, bruit: reglages.noiseSuppression, gain: reglages.autoGainControl, canaux: reglages.channelCount };
  pc.onicecandidate = (e) => {
    if (!e.candidate) return;
    const t = e.candidate.type || typeCandidat(e.candidate.candidate);
    a.diag.locaux[t] = (a.diag.locaux[t] || 0) + 1;
    envoyerSignal('ice', { candidat: e.candidate.toJSON() });
  };
  pc.oniceconnectionstatechange = () => {
    a.diag.etats.push(`ice:${pc.iceConnectionState}`);
    if (pc.iceConnectionState === 'failed' && appel === a) echecConnexion(a);
  };
  // Son de l'autre personne
  pc.ontrack = (e) => {
    let audio = document.getElementById('audio-appel');
    if (!audio) {
      audio = Object.assign(document.createElement('audio'), { id: 'audio-appel', autoplay: true });
      audio.setAttribute('playsinline', '');
      document.body.append(audio);
    }
    audio.srcObject = e.streams[0] || new MediaStream([e.track]);
    audio.volume = 0.85; // un peu moins fort : moins de son renvoyé vers le micro (écho)
    audio.play().catch(() => {
      // Lecture bloquée par le navigateur : elle démarre au premier toucher de l'écran
      a.diag.lectureBloquee = true;
      toast('Touchez l\'écran pour entendre votre correspondant', 'info');
      document.addEventListener('pointerdown', () => audio.play().catch(() => {}), { once: true });
    });
  };
  let coupure = null;
  pc.onconnectionstatechange = () => {
    a.diag.etats.push(pc.connectionState);
    if (appel !== a) return;
    if (pc.connectionState === 'connected') {
      clearTimeout(coupure);
      if (!a.debut) { demarrerChrono(a); verifierSon(a); }
      majEtat('en_ligne');
    } else if (pc.connectionState === 'disconnected') {
      majEtat('reconnexion');
      coupure = setTimeout(() => { if (appel === a) raccrocher(); }, DELAI_COUPURE_MS);
    } else if (pc.connectionState === 'failed') {
      echecConnexion(a);
    }
  };
  return pc;
}

/** La connexion audio n'a pas pu s'établir : message clair, puis on raccroche */
function echecConnexion(a) {
  if (appel !== a) return;
  a.diag.echec = true;
  toast(a.diag.relais && a.diag.relais !== 'aucun'
    ? 'Connexion audio impossible : réseau trop faible ou bloqué. Réessayez.'
    : 'Connexion audio impossible : vos réseaux empêchent l\'appel direct (relais d\'appel non configuré).', 'erreur');
  raccrocher();
}

/** Quelques secondes après la connexion : le son arrive-t-il vraiment ? (chemin utilisé, octets reçus) */
function verifierSon(a) {
  a.minuteries.push(setTimeout(async () => {
    if (appel !== a || !a.pc) return;
    await lireStatistiques(a);
    if (!a.diag.octetsRecus) toast('Aucun son reçu de votre correspondant. Vérifiez son micro.', 'info');
  }, 5000));
}

/** Lit le chemin réseau choisi et le volume de son reçu (pour le diagnostic) */
async function lireStatistiques(a) {
  try {
    const stats = await a.pc.getStats();
    let paire = null;
    stats.forEach((r) => {
      if (r.type === 'inbound-rtp' && (r.kind === 'audio' || r.mediaType === 'audio')) a.diag.octetsRecus = r.bytesReceived || 0;
      if (r.type === 'transport' && r.selectedCandidatePairId) paire = stats.get(r.selectedCandidatePairId);
      if (!paire && r.type === 'candidate-pair' && r.nominated && r.state === 'succeeded') paire = r;
    });
    if (paire) a.diag.paire = `${stats.get(paire.localCandidateId)?.candidateType || '?'}/${stats.get(paire.remoteCandidateId)?.candidateType || '?'}`;
  } catch { /* statistiques indisponibles */ }
}

/** Envoie le diagnostic de l'appel au serveur (visible par les développeurs dans la table "appels") */
async function envoyerDiagnostic(a) {
  try {
    a.diag.duree = a.debut ? Math.round((Date.now() - a.debut) / 1000) : 0;
    a.diag.etatFinal = a.etat;
    await sb().rpc('noter_diagnostic_appel', { p_appel: a.id, p_infos: a.diag });
  } catch { /* diagnostic perdu : sans gravité */ }
}

/* ------------------------------------------------------------------ */
/* Écran d'appel (par-dessus l'application)                            */
/* ------------------------------------------------------------------ */

const TEXTES_ETAT = {
  sortant: 'Appel en cours…',
  entrant: 'Appel vocal entrant',
  connexion: 'Connexion…',
  reconnexion: 'Réseau faible, reconnexion…',
  en_ligne: '0:00',
};

function afficherEcran(etat) {
  document.getElementById('appel-ecran')?.remove();
  const a = appel;
  document.body.insertAdjacentHTML('beforeend', `
    <div class="appel-ecran" id="appel-ecran" role="dialog" aria-modal="true" aria-label="Appel vocal avec ${esc(a.autre.nom)}">
      <div class="appel-carte">
        <div class="appel-avatar">
          <span class="appel-onde"></span><span class="appel-onde"></span><span class="appel-onde"></span>
          <span class="avatar avatar-appel">${esc(initiales(a.autre.nom))}</span>
        </div>
        <strong class="appel-nom">${esc(a.autre.nom)}</strong>
        <span class="appel-fonction">${esc(a.autre.fonction || '')}</span>
        <span class="appel-etat" id="appel-etat" aria-live="polite"></span>
        <div class="appel-actions"></div>
        <p class="appel-note">${icone('cadenas', 12)} Audio chiffré, de téléphone à téléphone</p>
      </div>
    </div>`);
  majEtat(etat);
}

/** Change l'état affiché et les boutons disponibles */
function majEtat(etat) {
  if (!appel) return;
  // Décroché : la connexion audio doit s'établir en moins de DELAI_CONNEXION_MS
  if (etat === 'connexion' && appel.etat !== 'connexion') {
    const a = appel;
    a.minuteries.push(setTimeout(() => { if (appel === a && !a.debut) echecConnexion(a); }, DELAI_CONNEXION_MS));
  }
  appel.etat = etat;
  const ecran = document.getElementById('appel-ecran');
  if (!ecran) return;
  ecran.dataset.etat = etat;
  if (etat !== 'en_ligne') ecran.querySelector('#appel-etat').textContent = TEXTES_ETAT[etat];
  const boutonRaccrocher = `<button type="button" class="appel-btn appel-raccrocher" data-action="raccrocher" aria-label="Raccrocher">${icone('raccrocher', 28)}</button>`;
  const boutonMuet = `<button type="button" class="appel-btn appel-muet ${appel.muet ? 'actif' : ''}" data-action="muet" aria-pressed="${appel.muet}" aria-label="Couper le micro">${icone(appel.muet ? 'microCoupe' : 'micro', 24)}</button>`;
  const actions = ecran.querySelector('.appel-actions');
  actions.innerHTML = etat === 'entrant'
    ? `<button type="button" class="appel-btn appel-raccrocher" data-action="refuser" aria-label="Refuser">${icone('raccrocher', 28)}</button>
       <button type="button" class="appel-btn appel-decrocher" data-action="accepter" aria-label="Accepter">${icone('telephone', 28)}</button>`
    : etat === 'sortant' ? boutonRaccrocher : boutonMuet + boutonRaccrocher;
  actions.querySelectorAll('[data-action]').forEach((b) => b.addEventListener('click', () => {
    const action = b.dataset.action;
    if (action === 'accepter') accepter();
    else if (action === 'refuser') refuser();
    else if (action === 'raccrocher') raccrocher();
    else if (action === 'muet') basculerMuet();
  }));
}

function basculerMuet() {
  if (!appel?.flux) return;
  appel.muet = !appel.muet;
  appel.flux.getAudioTracks().forEach((t) => { t.enabled = !appel.muet; });
  majEtat(appel.etat);
  toast(appel.muet ? 'Micro coupé' : 'Micro activé', 'info');
}

function demarrerChrono(a) {
  a.debut = Date.now();
  const maj = () => {
    const secondes = Math.round((Date.now() - a.debut) / 1000);
    const el = document.querySelector('#appel-ecran[data-etat="en_ligne"] #appel-etat');
    if (el) el.textContent = formatDuree(secondes);
    if (secondes % 4 === 3) lireStatistiques(a); // diagnostic tenu à jour pendant l'appel
  };
  maj();
  a.chrono = setInterval(maj, 1000);
}

const formatDuree = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/* ------------------------------------------------------------------ */
/* Sonnerie (générée par le navigateur : aucun fichier son à télécharger) */
/* ------------------------------------------------------------------ */
let sonnerie = null;

function demarrerSonnerie(type) {
  arreterSonnerie();
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const volume = ctx.createGain();
    volume.gain.value = 0;
    volume.connect(ctx.destination);
    // Deux notes mélangées : sonnerie « ding-dong » (entrant) ou tonalité d'attente (sortant)
    const notes = (type === 'entrant' ? [784, 988] : [440, 480]).map((f) => {
      const o = ctx.createOscillator();
      o.frequency.value = f;
      o.connect(volume);
      o.start();
      return o;
    });
    const fort = type === 'entrant' ? 0.16 : 0.06;
    const cycle = () => {
      const t = ctx.currentTime;
      volume.gain.setValueAtTime(fort, t);
      volume.gain.setValueAtTime(0, t + (type === 'entrant' ? 0.4 : 1.2));
      if (type === 'entrant') { volume.gain.setValueAtTime(fort, t + 0.6); volume.gain.setValueAtTime(0, t + 1); }
      if (type === 'entrant') navigator.vibrate?.([400, 200, 400]);
    };
    cycle();
    sonnerie = { ctx, notes, minuterie: setInterval(cycle, type === 'entrant' ? 2500 : 4000) };
  } catch {
    // Son bloqué par le navigateur (aucune interaction récente) : la vibration et l'écran suffisent
    if (type === 'entrant') navigator.vibrate?.([400, 200, 400, 200, 400]);
  }
}

function arreterSonnerie() {
  if (!sonnerie) return;
  clearInterval(sonnerie.minuterie);
  sonnerie.notes.forEach((o) => { try { o.stop(); } catch { /* déjà arrêtée */ } });
  sonnerie.ctx.close().catch(() => {});
  sonnerie = null;
  navigator.vibrate?.(0);
}
