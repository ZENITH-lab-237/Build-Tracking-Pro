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
 *
 * Version 0.19 (« comme WhatsApp ») : chiffrement de bout en bout (js/e2e.js), réponses citées,
 * réactions, modification (15 min), suppression pour tous (48 h), transfert, épinglage,
 * accusés « distribué » (✓✓ gris) et « lu » (✓✓ bleu).
 */

import { sb, estConnecte, monProfil } from './serveur.js';
import * as e2e from './e2e.js';
import { codeCourant } from './plateforme.js';
import * as store from './store.js';
import { nouvelId, messageServeur } from './utils.js';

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

/**
 * Envoie les fichiers dans le stockage privé : {entreprise}/{conversation}/{nom unique}
 * Avec une clé de message (chiffrement de bout en bout) : le fichier est chiffré AVANT l'envoi,
 * son nom de stockage est aléatoire et son vrai nom / type partent dans la partie chiffrée (metas).
 */
async function deposerPieces(conversationId, pieces, cle = null) {
  const deposees = [];
  const metas = [];
  for (const p of pieces) {
    const type = (p.type || 'application/octet-stream').split(';')[0];
    if (cle) {
      const { blob, iv } = await e2e.chiffrerFichier(p.blob, cle);
      const chemin = `${codeCourant()}/${conversationId}/${crypto.randomUUID()}.bin`;
      const { error } = await sb().storage.from('messagerie').upload(chemin, blob, { contentType: 'application/octet-stream', upsert: false });
      if (error) throw new Error(`Envoi de « ${p.nom} » impossible : ${messageServeur(error, 'fichier refusé par le serveur')}`);
      deposees.push({ nom: 'Fichier chiffré', type: 'application/octet-stream', taille: p.taille, genre: p.genre, duree: p.duree || null, chemin });
      metas.push({ nom: p.nom, type, iv });
      continue;
    }
    const nomSur = p.nom.normalize('NFD').replace(/[^\w.-]+/g, '_').slice(-80);
    const chemin = `${codeCourant()}/${conversationId}/${crypto.randomUUID()}-${nomSur}`;
    const { error } = await sb().storage.from('messagerie').upload(chemin, p.blob, { contentType: type, upsert: false });
    if (error) throw new Error(`Envoi de « ${p.nom} » impossible : ${messageServeur(error, 'fichier refusé par le serveur')}`);
    deposees.push({ nom: p.nom, type, taille: p.taille, genre: p.genre, duree: p.duree || null, chemin });
    metas.push({ nom: p.nom, type });
  }
  return { deposees, metas };
}

/* ------------------------------------------------------------------ */
/* Chiffrement de bout en bout : déchiffrement des messages reçus       */
/* ------------------------------------------------------------------ */
const monUuid = () => monProfil()?.user_id || null;
const dechiffres = new Map(); // "id|fin du texte chiffré" -> { texte, metas, cle, illisible } (évite de refaire le calcul)

/** Déchiffre un message du serveur (format application) ; sans effet sur un message en clair */
async function dechiffrerMessage(m) {
  if (!m.chiffre || m.supprimePourTous) return { ...m, chiffre: false };
  const cleMemo = `${m.id}|${String(m.texte || '').slice(-32)}`; // le texte chiffré change à chaque modification
  let r = dechiffres.get(cleMemo);
  if (!r) {
    const d = await e2e.dechiffrer(m.texte, m.chiffre, monUuid());
    r = d.erreur ? { texte: '', metas: [], cle: null, illisible: d.erreur } : { texte: String(d.contenu?.t || ''), metas: d.contenu?.p || [], cle: d.cle, illisible: null };
    dechiffres.set(cleMemo, r);
  }
  return {
    ...m, texte: r.texte, chiffre: true, illisible: r.illisible, cleMessage: r.cle,
    pieces: (m.pieces || []).map((p, i) => (r.metas[i] ? { ...p, nom: r.metas[i].nom, type: r.metas[i].type, iv: r.metas[i].iv, chiffree: true, cle: r.cle } : p)),
  };
}
const dechiffrerListe = (liste) => Promise.all(liste.map(dechiffrerMessage));

/** Fichier chiffré : téléchargé puis déchiffré sur l'appareil (le serveur n'a que des octets illisibles) */
export async function ouvrirPieceChiffree(p) {
  const url = p.url || await lien(p);
  if (!url || !p.cle) throw new Error('Fichier indisponible');
  const r = await fetch(url);
  if (!r.ok) throw new Error('Téléchargement impossible');
  return e2e.dechiffrerFichier(await r.arrayBuffer(), p.cle, p.iv, p.type);
}

/** Participants (uuid) d'une conversation, lus sur le serveur (source sûre pour chiffrer) */
const participantsServeur = new Map();
async function participantsDe(conversationId) {
  if (participantsServeur.has(conversationId)) return participantsServeur.get(conversationId);
  const { data } = await sb().from('conversations').select('participants').eq('id', conversationId).maybeSingle();
  const liste = data?.participants || [];
  participantsServeur.set(conversationId, liste);
  setTimeout(() => participantsServeur.delete(conversationId), 60_000);
  return liste;
}

/** Publie la clé de cet appareil (au démarrage de la messagerie) */
export const publierCleAppareil = () => e2e.publierCle(monUuid());

/** Code de sécurité d'une conversation directe (à comparer entre les deux téléphones) */
export async function codeSecurite(autreLocalId) {
  await chargerProfils();
  const autre = versUuid(autreLocalId);
  if (!autre || !monUuid()) throw new Error('Personne inconnue');
  return e2e.codeSecurite(monUuid(), autre);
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
  // Le cache garde les aperçus CHIFFRÉS ; ils sont déchiffrés à l'affichage (clé de l'appareil)
  const dechiffrerApercus = (liste) => Promise.all(liste.map(async (c) => ({ ...c, dernier: c.dernier ? await dechiffrerMessage(c.dernier) : null })));
  if (!estConnecte()) return dechiffrerApercus(lireCache('conversations', []));
  try {
    const liste = await conversationsDeServeur();
    ecrireCache('conversations', liste);
    return dechiffrerApercus(liste);
  } catch {
    return dechiffrerApercus(lireCache('conversations', []));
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
    const dernier = attente || (c.dernier_le ? {
      id: c.dernier_id, texte: c.dernier_texte, pieces: c.dernieres_pieces, envoyeLe: c.dernier_le, auteurId: versLocal(c.dernier_auteur),
      chiffre: c.dernier_chiffre, supprimePourTous: c.dernier_supprime,
    } : null);
    return { ...convertirConversation(c), dernier, nonLus: Number(c.non_lus) || 0 };
  }).sort((x, y) => (y.dernier?.envoyeLe || '').localeCompare(x.dernier?.envoyeLe || '') || (x.nom || '').localeCompare(y.nom || ''));
}

/**
 * Derniers messages d'une conversation (les plus anciens en premier).
 *   limite : nombre de messages chargés (on en charge plus avec « Messages précédents »)
 */
export async function messagesDe(conversationId, { limite = 60 } = {}) {
  const attente = async () => (await messagesEnAttente()).filter((m) => m.conversationId === conversationId);
  const finir = async (liste, plusAnciens = false) => {
    const resultat = await dechiffrerListe(liste);
    resultat.plusAnciens = plusAnciens;
    return resultat;
  };
  if (!estConnecte()) return finir([...lireCache(`fil_${conversationId}`, []), ...await attente()]);
  try {
    const liste = await messagesDeServeur(conversationId, limite);
    // Cache hors ligne : messages tels que reçus (chiffrés), sans les liens temporaires
    ecrireCache(`fil_${conversationId}`, liste.filter((m) => !m.enAttenteServeur).slice(-50)
      .map((m) => ({ ...m, pieces: (m.pieces || []).map(({ url, ...p }) => p) })));
    return finir(liste, liste.plusAnciens);
  } catch {
    return finir([...lireCache(`fil_${conversationId}`, []), ...await attente()]);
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
  const vide = { data: [] };
  const [{ data: lectures }, { data: receptions }, { data: reactions }] = ids.length ? await Promise.all([
    sb().from('lectures').select('message_id, user_id, lu_le').in('message_id', ids),
    sb().from('receptions').select('message_id, user_id, recu_le').in('message_id', ids),
    sb().from('reactions').select('message_id, user_id, emoji').in('message_id', ids),
  ]) : [vide, vide, vide];
  // Accusé « distribué » : les messages des autres arrivés sur cet appareil
  const moi = monUuid();
  const aAccuser = (messages || []).filter((m) => m.auteur_id !== moi
    && !(receptions || []).some((r) => r.message_id === m.id && r.user_id === moi)).map((m) => ({ message_id: m.id, user_id: moi }));
  if (moi && aAccuser.length) sb().from('receptions').upsert(aAccuser, { onConflict: 'message_id,user_id', ignoreDuplicates: true }).then(() => {}, () => {});
  // Tous les liens des pièces jointes sont demandés en même temps (et non un par un)
  const liens = await Promise.all((messages || []).map((m) => Promise.all((m.pieces || []).map(lien))));
  const resultat = [];
  for (const [i, m] of (messages || []).entries()) {
    const pieces = (m.pieces || []).map((p, j) => ({ ...p, url: liens[i][j] }));
    const lus = (lectures || []).filter((l) => l.message_id === m.id);
    resultat.push({
      id: m.id, conversationId: m.conversation_id, auteurId: versLocal(m.auteur_id), texte: m.texte, pieces, envoyeLe: m.envoye_le,
      luPar: [versLocal(m.auteur_id), ...lus.map((l) => versLocal(l.user_id))],
      lectures: lus.map((l) => ({ id: versLocal(l.user_id), le: l.lu_le })),
      recuPar: [...new Set([...(receptions || []).filter((r) => r.message_id === m.id).map((r) => versLocal(r.user_id)), ...lus.map((l) => versLocal(l.user_id))])],
      reactions: (reactions || []).filter((r) => r.message_id === m.id).map((r) => ({ id: versLocal(r.user_id), emoji: r.emoji })),
      repondA: m.repond_a, modifieLe: m.modifie_le, supprimePourTous: m.supprime_pour_tous, transfere: m.transfere,
      chiffre: m.chiffre, epingleLe: m.epingle_le,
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

/**
 * Envoi au serveur. Chiffré de bout en bout quand TOUS les participants ont un appareil équipé
 * (sinon en clair, comme avant la version 0.19 ; l'écran montre la différence par un cadenas).
 */
async function envoyerAuServeur(conversationId, { texte = '', pieces = [], repondA = null, transfere = false }, clientId, entrepriseCode) {
  const participants = await participantsDe(conversationId);
  const chiffrer = await e2e.chiffrementPossible(participants);
  const cle = chiffrer ? await e2e.nouvelleCle() : null;
  const { deposees, metas } = await deposerPieces(conversationId, pieces, cle);
  let contenu = { texte: texte.trim().slice(0, 4000), chiffre: null };
  if (chiffrer) {
    const c = await e2e.chiffrer({ t: contenu.texte, p: metas }, participants, cle);
    contenu = { texte: c.texte, chiffre: c.chiffre };
  }
  const { error } = await sb().from('messages').insert({
    conversation_id: conversationId, entreprise_code: entrepriseCode || codeCourant(), texte: contenu.texte, chiffre: contenu.chiffre,
    pieces: deposees, client_id: clientId, repond_a: repondA && !String(repondA).startsWith('msg_') ? repondA : null, transfere: Boolean(transfere),
  });
  // 23505 = déjà reçu (message renvoyé après une coupure) : rien à faire
  if (error && error.code !== '23505') throw new Error(error.code === '42501' ? 'Vous ne pouvez pas écrire dans cette conversation.' : `Envoi impossible : ${messageServeur(error)}`);
}

export async function envoyer(conversation, auteur, { texte = '', pieces = [], repondA = null, transfere = false }) {
  const clientId = nouvelId('msg');
  if (estConnecte()) {
    try {
      await envoyerAuServeur(conversation.id, { texte, pieces, repondA, transfere }, clientId, conversation.entrepriseCode);
      return;
    } catch (err) {
      if (navigator.onLine) throw err; // vraie erreur (droits, fichier refusé) : on l'affiche
    }
  }
  // Pas de réseau : le message est gardé sur l'appareil et partira plus tard
  await store.enregistrer('messages', {
    id: clientId, conversationId: conversation.id, entrepriseCode: conversation.entrepriseCode, auteurId: auteur.id, texte: texte.trim(), pieces,
    repondA, transfere, envoyeLe: new Date().toISOString(), luPar: [auteur.id], enAttenteServeur: true,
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
        await envoyerAuServeur(m.conversationId, { texte: m.texte, pieces: m.pieces || [], repondA: m.repondA, transfere: m.transfere }, m.id, m.entrepriseCode);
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
/* Réagir, modifier, supprimer pour tous, épingler                      */
/* (le serveur vérifie l'auteur, les délais et la participation)        */
/* ------------------------------------------------------------------ */
const messageErreur = (error, defaut) => (error?.code === '42501' ? 'Action non autorisée' : error?.message || defaut);

/** Réaction (une par personne et par message) ; emoji null = retirer sa réaction */
export async function reagir(message, emoji) {
  const moi = monUuid();
  const r = emoji
    ? await sb().from('reactions').upsert({ message_id: message.id, user_id: moi, emoji }, { onConflict: 'message_id,user_id' })
    : await sb().from('reactions').delete().eq('message_id', message.id).eq('user_id', moi);
  if (r.error) throw new Error(messageErreur(r.error, 'Réaction impossible'));
}

/** Modifier son message (15 minutes) : un message chiffré est re-chiffré avec la même clé */
export async function modifier(message, texte) {
  let p = { p_id: message.id, p_texte: texte.trim().slice(0, 4000), p_chiffre: null };
  if (message.chiffre) {
    if (!message.cleMessage) throw new Error('Message illisible sur cet appareil');
    const metas = (message.pieces || []).map((x) => ({ nom: x.nom, type: x.type, iv: x.iv }));
    const c = await e2e.chiffrer({ t: p.p_texte, p: metas }, await participantsDe(message.conversationId), message.cleMessage);
    p = { ...p, p_texte: c.texte, p_chiffre: c.chiffre };
  }
  const { error } = await sb().rpc('modifier_message', p);
  if (error) throw new Error(messageErreur(error, 'Modification impossible'));
}

/** Supprimer pour tout le monde (48 heures) : contenu effacé du serveur, fichiers retirés du stockage */
export async function supprimerPourTous(message) {
  const { data: chemins, error } = await sb().rpc('supprimer_message_pour_tous', { p_id: message.id });
  if (error) throw new Error(messageErreur(error, 'Suppression impossible'));
  if (chemins?.length) await sb().storage.from('messagerie').remove(chemins).catch(() => {});
}

export async function epingler(message, epingle) {
  const { error } = await sb().rpc('epingler_message', { p_id: message.id, p_epingle: Boolean(epingle) });
  if (error) throw new Error(messageErreur(error, 'Épinglage impossible'));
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
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (e) => {
      // Accusé « distribué » dès l'arrivée sur l'appareil (✓✓ gris chez l'expéditeur)
      const moi = monUuid();
      if (moi && e.new?.id && e.new.auteur_id !== moi) {
        sb().from('receptions').upsert({ message_id: e.new.id, user_id: moi }, { onConflict: 'message_id,user_id', ignoreDuplicates: true }).then(() => {}, () => {});
      }
      rappel({ conversationId: e.new?.conversation_id });
    })
    // Modification, suppression pour tous, épinglage
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages' }, (e) => rappel({ conversationId: e.new?.conversation_id, change: true }))
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'lectures' }, () => rappel({ lu: true }))
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'receptions' }, () => rappel({ lu: true }))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'reactions' }, () => rappel({ lu: true }))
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
  dechiffres.clear();
  participantsServeur.clear();
  profils = [];
}
