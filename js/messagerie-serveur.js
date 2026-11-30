/**
 * messagerie-serveur.js — La messagerie quand le serveur Supabase est connecté.
 *
 * Mêmes fonctions que la messagerie locale (js/messagerie.js les appelle), mais :
 *   - les conversations et messages sont lus et écrits sur le SERVEUR ;
 *   - les pièces jointes (vocaux, documents, photos) vont dans le stockage privé "messagerie" ;
 *   - les nouveaux messages arrivent en TEMPS RÉEL (Supabase Realtime) ;
 *   - le serveur vérifie lui-même les règles hiérarchiques (RLS + fonction ouvrir_conversation).
 *
 * Correspondance des identifiants : le serveur utilise des identifiants techniques (uuid),
 * l'application ses identifiants internes ("u_chf1"...). La table "profils" fait le lien.
 *
 * Hors ligne : un message écrit sans réseau est gardé sur l'appareil (collection "messages",
 * marqué enAttenteServeur) et envoyé automatiquement au retour du réseau.
 */

import { sb, estConnecte } from './serveur.js';
import { codeCourant } from './plateforme.js';
import * as store from './store.js';
import { nouvelId } from './utils.js';

/* ------------------------------------------------------------------ */
/* Profils : correspondance uuid <-> identifiant interne                */
/* ------------------------------------------------------------------ */
let profils = [];
let chargesLe = 0;

async function chargerProfils(force = false) {
  if (!profils.length) profils = lireCache('profils', []);
  if (!navigator.onLine) return profils;
  if (!force && profils.length && Date.now() - chargesLe < 60_000) return profils;
  const { data, error } = await sb().from('profils').select('user_id, entreprise_code, local_id, identifiant, nom, fonction, role, chantiers, actif');
  if (!error && data) { profils = data; chargesLe = Date.now(); ecrireCache('profils', data); }
  return profils;
}
/**
 * Identifiant interne d'un profil. Pour une personne d'une AUTRE entreprise du groupe
 * (discussion « Direction du groupe »), on préfixe par le code entreprise : "MERE:u_dg",
 * pour ne pas la confondre avec le "u_dg" de sa propre entreprise.
 */
const idLocal = (p) => (!p.entreprise_code || p.entreprise_code === codeCourant() ? p.local_id : `${p.entreprise_code}:${p.local_id}`);
const versLocal = (uuid) => { const p = profils.find((x) => x.user_id === uuid); return p ? idLocal(p) : uuid; };
const versUuid = (localId) => profils.find((p) => idLocal(p) === localId)?.user_id;

/** Profil serveur d'une personne à partir de son uuid (nom de l'appelant d'un appel vocal) */
export async function profilParUuid(uuid) {
  let p = profils.find((x) => x.user_id === uuid);
  if (!p) { await chargerProfils(true).catch(() => {}); p = profils.find((x) => x.user_id === uuid); }
  return p || null;
}

/** Personnes de l'entreprise, au format de l'application (pour la liste des destinataires) */
export async function utilisateurs() {
  if (!estConnecte() && !profils.length) profils = lireCache('profils', []);
  await chargerProfils().then((p) => ecrireCache('profils', p)).catch(() => {});
  return profils.map((p) => {
    const autre = p.entreprise_code && p.entreprise_code !== codeCourant();
    return {
      id: idLocal(p), identifiant: p.identifiant, nom: p.nom, role: p.role, chantiers: p.chantiers || [], actif: p.actif,
      fonction: autre ? `${p.fonction} · ${p.entreprise_code}` : p.fonction,
      autreEntreprise: autre, // pas de message direct entre entreprises (seulement dans « Direction du groupe »)
    };
  });
}

/** Conversation du serveur -> format de l'application */
const convertirConversation = (c) => ({
  id: c.id, type: c.type, entrepriseCode: c.entreprise_code, nom: c.nom, sousTitre: c.sous_titre, chantierId: c.chantier_id,
  participants: (c.participants || []).map(versLocal), ouvertePar: c.ouverte_par ? versLocal(c.ouverte_par) : null,
  dernierMessageLe: c.dernier_message_le,
  serveur: true, // conversation du serveur (l'envoi passe toujours par le serveur)
});

/* ------------------------------------------------------------------ */
/* Pièces jointes                                                      */
/* ------------------------------------------------------------------ */
const cacheLiens = new Map(); // chemin -> { url, expire } (liens signés valables 1 heure)
const DUREE_LIEN_S = 3600;

/**
 * Lien SÉCURISÉ et TEMPORAIRE vers un fichier : seul un participant de la conversation
 * peut l'obtenir (règles du stockage). Le fichier n'est téléchargé que s'il est ouvert.
 * Pour les documents, le lien force le téléchargement avec le nom d'origine.
 * Sécurité : le stockage n'accepte que des types sûrs (PDF, Office, images, audio), jamais de page web.
 */
async function lien(p) {
  if (!p.chemin) return ''; // pièce sans fichier (ex. trace d'un appel vocal)
  const memo = cacheLiens.get(p.chemin);
  if (memo && memo.expire > Date.now() + 60_000) return memo.url;
  const options = p.genre === 'document' ? { download: p.nom } : undefined;
  const { data, error } = await sb().storage.from('messagerie').createSignedUrl(p.chemin, DUREE_LIEN_S, options);
  if (error || !data?.signedUrl) return '';
  cacheLiens.set(p.chemin, { url: data.signedUrl, expire: Date.now() + DUREE_LIEN_S * 1000 });
  return data.signedUrl;
}

/** Envoie les fichiers dans le stockage privé : {entreprise}/{conversation}/{nom unique} */
async function deposerPieces(conversationId, pieces) {
  const deposees = [];
  for (const p of pieces) {
    const nomSur = p.nom.normalize('NFD').replace(/[^\w.-]+/g, '_').slice(-80);
    const chemin = `${codeCourant()}/${conversationId}/${crypto.randomUUID()}-${nomSur}`;
    const type = (p.type || 'application/octet-stream').split(';')[0];
    const { error } = await sb().storage.from('messagerie').upload(chemin, p.blob, { contentType: type, upsert: false });
    if (error) throw new Error(`Envoi de « ${p.nom} » impossible (${error.message})`);
    deposees.push({ nom: p.nom, type, taille: p.taille, genre: p.genre, duree: p.duree || null, chemin });
  }
  return deposees;
}

/* ------------------------------------------------------------------ */
/* Cache hors ligne : dernières conversations et derniers messages      */
/* (texte seulement ; les fichiers ne sont pas gardés)                  */
/* ------------------------------------------------------------------ */
const cleCache = (nom) => `btp_cache_messagerie_${codeCourant()}_${nom}`;
function ecrireCache(nom, valeur) {
  try {
    const leger = JSON.stringify(valeur, (k, v) => (k === 'blob' ? undefined : v));
    localStorage.setItem(cleCache(nom), leger);
  } catch { /* stockage plein : pas de cache */ }
}
function lireCache(nom, defaut) {
  try { return JSON.parse(localStorage.getItem(cleCache(nom)) || 'null') ?? defaut; } catch { return defaut; }
}

/* ------------------------------------------------------------------ */
/* Conversations                                                       */
/* ------------------------------------------------------------------ */

/** Groupes chantier + direction : le serveur calcule lui-même les membres */
export async function preparerGroupes() {
  if (!estConnecte()) return;
  const chantiers = (await store.lister('chantiers')).filter((c) => c.statut !== 'termine').map((c) => ({ id: c.id, nom: c.nom }));
  await sb().rpc('assurer_groupes', { p_chantiers: chantiers });
}

export async function conversationDirecte(_moi, autre) {
  await chargerProfils();
  const uuid = versUuid(autre.id);
  if (!uuid) throw new Error('Cette personne n\'a pas encore de compte sur le serveur.');
  const { data: id, error } = await sb().rpc('ouvrir_conversation', { p_destinataire: uuid });
  if (error) throw new Error(error.code === '42501' ? 'Destinataire non autorisé par les règles de communication.' : 'Ouverture impossible');
  return obtenirConversation(id);
}

export async function obtenirConversation(id) {
  if (!estConnecte()) return lireCache('conversations', []).find((c) => c.id === id) || null;
  await chargerProfils();
  const { data } = await sb().from('conversations').select('*').eq('id', id).maybeSingle();
  return data ? convertirConversation(data) : null;
}

/** Mes conversations, avec le dernier message et le nombre de non-lus */
export async function conversationsDe(u) {
  if (!estConnecte()) return [...lireCache('conversations', [])];
  try {
    const liste = await conversationsDeServeur();
    ecrireCache('conversations', liste);
    return liste;
  } catch {
    return lireCache('conversations', []);
  }
}

async function conversationsDeServeur() {
  await chargerProfils();
  // Une seule requête : conversations + dernier message + non-lus (fonction serveur mes_conversations)
  const { data, error } = await sb().rpc('mes_conversations');
  if (error) throw error;
  const enAttente = await messagesEnAttente();
  return (data || []).map((c) => {
    const attente = enAttente.filter((m) => m.conversationId === c.id).pop();
    const dernier = attente || (c.dernier_le ? { texte: c.dernier_texte, pieces: c.dernieres_pieces, envoyeLe: c.dernier_le, auteurId: versLocal(c.dernier_auteur) } : null);
    return { ...convertirConversation(c), dernier, nonLus: Number(c.non_lus) || 0 };
  }).sort((x, y) => (y.dernier?.envoyeLe || '').localeCompare(x.dernier?.envoyeLe || '') || (x.nom || '').localeCompare(y.nom || ''));
}

/**
 * Derniers messages d'une conversation (les plus anciens en premier).
 *   limite : nombre de messages chargés (on en charge plus avec « Messages précédents »)
 */
export async function messagesDe(conversationId, { limite = 60 } = {}) {
  const attente = async () => (await messagesEnAttente()).filter((m) => m.conversationId === conversationId);
  if (!estConnecte()) return [...lireCache(`fil_${conversationId}`, []), ...await attente()];
  try {
    const liste = await messagesDeServeur(conversationId, limite);
    ecrireCache(`fil_${conversationId}`, liste.filter((m) => !m.enAttenteServeur).slice(-50));
    return liste;
  } catch {
    return [...lireCache(`fil_${conversationId}`, []), ...await attente()];
  }
}

async function messagesDeServeur(conversationId, limite) {
  await chargerProfils();
  // Les plus récents d'abord (pour la limite), puis remis dans l'ordre chronologique
  const { data: recents } = await sb().from('messages').select('*').eq('conversation_id', conversationId)
    .order('envoye_le', { ascending: false }).limit(limite + 1);
  const plusAnciens = (recents || []).length > limite; // il reste des messages plus anciens à charger
  const messages = (recents || []).slice(0, limite).reverse();
  const ids = (messages || []).map((m) => m.id);
  const { data: lectures } = ids.length ? await sb().from('lectures').select('message_id, user_id').in('message_id', ids) : { data: [] };
  // Tous les liens des pièces jointes sont demandés en même temps (et non un par un)
  const liens = await Promise.all((messages || []).map((m) => Promise.all((m.pieces || []).map(lien))));
  const resultat = [];
  for (const [i, m] of (messages || []).entries()) {
    const pieces = (m.pieces || []).map((p, j) => ({ ...p, url: liens[i][j] }));
    resultat.push({
      id: m.id, conversationId: m.conversation_id, auteurId: versLocal(m.auteur_id), texte: m.texte, pieces, envoyeLe: m.envoye_le,
      luPar: [versLocal(m.auteur_id), ...(lectures || []).filter((l) => l.message_id === m.id).map((l) => versLocal(l.user_id))],
    });
  }
  // Messages écrits hors ligne, pas encore partis
  const attente = (await messagesEnAttente()).filter((m) => m.conversationId === conversationId);
  const liste = [...resultat, ...attente];
  liste.plusAnciens = plusAnciens;
  return liste;
}

/* ------------------------------------------------------------------ */
/* Envoi (avec file d'attente hors ligne)                              */
/* ------------------------------------------------------------------ */

async function messagesEnAttente() {
  return (await store.lister('messages', (m) => m.enAttenteServeur)).sort((a, b) => a.envoyeLe.localeCompare(b.envoyeLe));
}

async function envoyerAuServeur(conversationId, texte, pieces, clientId, entrepriseCode) {
  const deposees = await deposerPieces(conversationId, pieces);
  const { error } = await sb().from('messages').insert({
    conversation_id: conversationId, entreprise_code: entrepriseCode || codeCourant(), texte: texte.trim().slice(0, 4000), pieces: deposees, client_id: clientId,
  });
  // 23505 = déjà reçu (message renvoyé après une coupure) : rien à faire
  if (error && error.code !== '23505') throw new Error(error.code === '42501' ? 'Vous ne pouvez pas écrire dans cette conversation.' : `Envoi impossible (${error.message})`);
}

export async function envoyer(conversation, auteur, { texte = '', pieces = [] }) {
  const clientId = nouvelId('msg');
  if (estConnecte()) {
    try {
      await envoyerAuServeur(conversation.id, texte, pieces, clientId, conversation.entrepriseCode);
      return;
    } catch (err) {
      if (navigator.onLine) throw err; // vraie erreur (droits, fichier refusé) : on l'affiche
    }
  }
  // Pas de réseau : le message est gardé sur l'appareil et partira plus tard
  await store.enregistrer('messages', {
    id: clientId, conversationId: conversation.id, entrepriseCode: conversation.entrepriseCode, auteurId: auteur.id, texte: texte.trim(), pieces,
    envoyeLe: new Date().toISOString(), luPar: [auteur.id], enAttenteServeur: true,
  }, '', { tracer: false });
}

/** Envoie les messages écrits hors ligne (appelé au retour du réseau) */
let envoiEnCours = false;
export async function viderFileAttente() {
  if (!estConnecte() || envoiEnCours) return 0; // un seul envoi à la fois (évite les doublons)
  envoiEnCours = true;
  let n = 0;
  try {
    for (const m of await messagesEnAttente()) {
      try {
        await envoyerAuServeur(m.conversationId, m.texte, m.pieces || [], m.id, m.entrepriseCode);
        await store.supprimer('messages', m.id, '', { tracer: false });
        n++;
      } catch { break; } // on réessaiera plus tard, dans l'ordre
    }
  } finally {
    envoiEnCours = false;
  }
  return n;
}

/* ------------------------------------------------------------------ */
/* Lecture et non-lus                                                  */
/* ------------------------------------------------------------------ */

export async function marquerLus(conversationId, u) {
  if (!estConnecte()) return;
  await chargerProfils();
  const moi = versUuid(u.id);
  const { data: messages } = await sb().from('messages').select('id, auteur_id').eq('conversation_id', conversationId).neq('auteur_id', moi);
  if (!messages?.length) return;
  const { data: dejaLus } = await sb().from('lectures').select('message_id').eq('user_id', moi).in('message_id', messages.map((m) => m.id));
  const lus = new Set((dejaLus || []).map((l) => l.message_id));
  const nouveaux = messages.filter((m) => !lus.has(m.id)).map((m) => ({ message_id: m.id, user_id: moi }));
  if (nouveaux.length) await sb().from('lectures').upsert(nouveaux, { onConflict: 'message_id,user_id', ignoreDuplicates: true });
}

export async function nombreNonLus() {
  if (!estConnecte()) return lireCache('conversations', []).reduce((t, c) => t + (c.nonLus || 0), 0);
  const { data } = await sb().rpc('mes_conversations');
  return (data || []).reduce((t, c) => t + Number(c.non_lus || 0), 0);
}

/* ------------------------------------------------------------------ */
/* Temps réel                                                          */
/* ------------------------------------------------------------------ */
let canalTempsReel = null;
let canalPresence = null;
const enLigne = new Set();           // identifiants internes des personnes connectées
const saisies = new Map();           // conversationId -> Map(idLocal -> horodatage)
let rappelPresence = null;

/** Écoute les nouveaux messages et accusés de lecture (le serveur ne transmet que ceux autorisés) */
export function ecouter(rappel) {
  if (canalTempsReel || !sb()) return;
  canalTempsReel = sb().channel(`messagerie-${codeCourant()}`)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (e) => rappel({ conversationId: e.new?.conversation_id }))
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'lectures' }, () => rappel({ lu: true }))
    .subscribe();
}

/**
 * Présence et « en train d'écrire » : un canal temps réel par entreprise (rien n'est enregistré
 * en base). Chacun annonce sa présence ; la saisie est signalée au plus une fois toutes les 2 s.
 */
export function rejoindrePresence(moi, rappel) {
  rappelPresence = rappel;
  if (canalPresence || !sb()) return;
  // Canal PRIVÉ : le serveur n'y admet que les membres de l'entreprise (avant : ouvert à tous, audit v0.8)
  canalPresence = sb().channel(`presence-${codeCourant()}`, { config: { private: true, presence: { key: moi.id } } });
  canalPresence
    .on('presence', { event: 'sync' }, () => {
      enLigne.clear();
      Object.keys(canalPresence.presenceState()).forEach((id) => enLigne.add(id));
      rappelPresence?.({ presence: true });
    })
    .on('broadcast', { event: 'saisie' }, ({ payload }) => {
      if (!payload?.conversationId || payload.auteurId === moi.id) return;
      if (!saisies.has(payload.conversationId)) saisies.set(payload.conversationId, new Map());
      saisies.get(payload.conversationId).set(payload.auteurId, Date.now());
      rappelPresence?.({ saisie: payload.conversationId });
    })
    .subscribe((etat) => { if (etat === 'SUBSCRIBED') canalPresence.track({ depuis: new Date().toISOString() }); });
}

export const estEnLigne = (idLocal) => enLigne.has(idLocal);

/** Personnes en train d'écrire dans une conversation (signal de moins de 4 s) */
export function enTrainDEcrire(conversationId) {
  const m = saisies.get(conversationId);
  if (!m) return [];
  return [...m.entries()].filter(([, t]) => Date.now() - t < 4000).map(([id]) => id);
}

let derniereSaisie = 0;
export function signalerSaisie(conversationId, moi) {
  if (!canalPresence || Date.now() - derniereSaisie < 2000) return;
  derniereSaisie = Date.now();
  canalPresence.send({ type: 'broadcast', event: 'saisie', payload: { conversationId, auteurId: moi.id } });
}

export function arreterEcoute() {
  if (canalTempsReel) { sb().removeChannel(canalTempsReel); canalTempsReel = null; }
  if (canalPresence) { sb().removeChannel(canalPresence); canalPresence = null; }
  enLigne.clear();
  saisies.clear();
  profils = [];
}
