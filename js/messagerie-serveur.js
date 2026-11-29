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
  const { data, error } = await sb().from('profils').select('user_id, local_id, identifiant, nom, fonction, role, chantiers, actif');
  if (!error && data) { profils = data; chargesLe = Date.now(); ecrireCache('profils', data); }
  return profils;
}
const versLocal = (uuid) => profils.find((p) => p.user_id === uuid)?.local_id || uuid;
const versUuid = (localId) => profils.find((p) => p.local_id === localId)?.user_id;

/** Personnes de l'entreprise, au format de l'application (pour la liste des destinataires) */
export async function utilisateurs() {
  if (!estConnecte() && !profils.length) profils = lireCache('profils', []);
  await chargerProfils().then((p) => ecrireCache('profils', p)).catch(() => {});
  return profils.map((p) => ({ id: p.local_id, identifiant: p.identifiant, nom: p.nom, fonction: p.fonction, role: p.role, chantiers: p.chantiers || [], actif: p.actif }));
}

/** Conversation du serveur -> format de l'application */
const convertirConversation = (c) => ({
  id: c.id, type: c.type, nom: c.nom, sousTitre: c.sous_titre, chantierId: c.chantier_id,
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
    const liste = await conversationsDeServeur(u);
    ecrireCache('conversations', liste);
    return liste;
  } catch {
    return lireCache('conversations', []);
  }
}

async function conversationsDeServeur(u) {
  await chargerProfils();
  const moi = versUuid(u.id);
  const [{ data: convs }, { data: messages }, { data: lectures }] = await Promise.all([
    sb().from('conversations').select('*'),
    sb().from('messages').select('id, conversation_id, auteur_id, texte, pieces, envoye_le').order('envoye_le', { ascending: false }).limit(500),
    sb().from('lectures').select('message_id').eq('user_id', moi),
  ]);
  const lus = new Set((lectures || []).map((l) => l.message_id));
  const enAttente = await messagesEnAttente();
  return (convs || []).map((c) => {
    const siens = (messages || []).filter((m) => m.conversation_id === c.id);
    const d = siens[0];
    const attente = enAttente.filter((m) => m.conversationId === c.id).pop();
    const dernier = attente || (d ? { texte: d.texte, pieces: d.pieces, envoyeLe: d.envoye_le, auteurId: versLocal(d.auteur_id) } : null);
    return {
      ...convertirConversation(c),
      dernier,
      nonLus: siens.filter((m) => m.auteur_id !== moi && !lus.has(m.id)).length,
    };
  }).sort((a, b) => (b.dernier?.envoyeLe || '').localeCompare(a.dernier?.envoyeLe || '') || (a.nom || '').localeCompare(b.nom || ''));
}

/** Messages d'une conversation (les plus anciens en premier), pièces jointes téléchargées */
export async function messagesDe(conversationId) {
  const attente = async () => (await messagesEnAttente()).filter((m) => m.conversationId === conversationId);
  if (!estConnecte()) return [...lireCache(`fil_${conversationId}`, []), ...await attente()];
  try {
    const liste = await messagesDeServeur(conversationId);
    ecrireCache(`fil_${conversationId}`, liste.filter((m) => !m.enAttenteServeur).slice(-50));
    return liste;
  } catch {
    return [...lireCache(`fil_${conversationId}`, []), ...await attente()];
  }
}

async function messagesDeServeur(conversationId) {
  await chargerProfils();
  const { data: messages } = await sb().from('messages').select('*').eq('conversation_id', conversationId).order('envoye_le').limit(300);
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
  return [...resultat, ...attente];
}

/* ------------------------------------------------------------------ */
/* Envoi (avec file d'attente hors ligne)                              */
/* ------------------------------------------------------------------ */

async function messagesEnAttente() {
  return (await store.lister('messages', (m) => m.enAttenteServeur)).sort((a, b) => a.envoyeLe.localeCompare(b.envoyeLe));
}

async function envoyerAuServeur(conversationId, texte, pieces, clientId) {
  const deposees = await deposerPieces(conversationId, pieces);
  const { error } = await sb().from('messages').insert({
    conversation_id: conversationId, entreprise_code: codeCourant(), texte: texte.trim().slice(0, 4000), pieces: deposees, client_id: clientId,
  });
  // 23505 = déjà reçu (message renvoyé après une coupure) : rien à faire
  if (error && error.code !== '23505') throw new Error(error.code === '42501' ? 'Vous ne pouvez pas écrire dans cette conversation.' : `Envoi impossible (${error.message})`);
}

export async function envoyer(conversation, auteur, { texte = '', pieces = [] }) {
  const clientId = nouvelId('msg');
  if (estConnecte()) {
    try {
      await envoyerAuServeur(conversation.id, texte, pieces, clientId);
      return;
    } catch (err) {
      if (navigator.onLine) throw err; // vraie erreur (droits, fichier refusé) : on l'affiche
    }
  }
  // Pas de réseau : le message est gardé sur l'appareil et partira plus tard
  await store.enregistrer('messages', {
    id: clientId, conversationId: conversation.id, auteurId: auteur.id, texte: texte.trim(), pieces,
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
        await envoyerAuServeur(m.conversationId, m.texte, m.pieces || [], m.id);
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

export async function nombreNonLus(u) {
  if (!estConnecte()) return lireCache('conversations', []).reduce((t, c) => t + (c.nonLus || 0), 0);
  await chargerProfils();
  const moi = versUuid(u.id);
  if (!moi) return 0;
  const [{ data: messages }, { data: lectures }] = await Promise.all([
    sb().from('messages').select('id').neq('auteur_id', moi).limit(1000),
    sb().from('lectures').select('message_id').eq('user_id', moi).limit(5000),
  ]);
  const lus = new Set((lectures || []).map((l) => l.message_id));
  return (messages || []).filter((m) => !lus.has(m.id)).length;
}

/* ------------------------------------------------------------------ */
/* Temps réel                                                          */
/* ------------------------------------------------------------------ */
let canalTempsReel = null;

/** Écoute les nouveaux messages et accusés de lecture (le serveur ne transmet que ceux autorisés) */
export function ecouter(rappel) {
  if (canalTempsReel || !sb()) return;
  canalTempsReel = sb().channel(`messagerie-${codeCourant()}`)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (e) => rappel({ conversationId: e.new?.conversation_id }))
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'lectures' }, () => rappel({ lu: true }))
    .subscribe();
}

export function arreterEcoute() {
  if (canalTempsReel) { sb().removeChannel(canalTempsReel); canalTempsReel = null; }
  profils = [];
}
