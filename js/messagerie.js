/**
 * messagerie.js — Données de la messagerie interne (conversations, messages, pièces jointes).
 *
 * Deux sortes de conversations :
 *   - "directe" : entre deux personnes (son ouverture respecte messagerie-regles.js) ;
 *   - "groupe"  : créé automatiquement :
 *        · un groupe par CHANTIER (équipe du chantier + directeur des travaux,
 *          directeur technique et QHSE) — la direction générale n'y est pas ;
 *        · un groupe DIRECTION (DG, DAF, directeur technique, directeur des travaux,
 *          comptable, secrétariat).
 *
 * Un message peut contenir : du texte, un message vocal, des images et des documents
 * (PDF, Word, Excel, PowerPoint, texte). Les fichiers sont rangés dans la base du téléphone
 * (format "Blob"), comme les photos des rapports.
 *
 * ⚠️ PROTOTYPE : les messages restent sur l'appareil (comme le reste des données).
 * Pour qu'ils arrivent sur le téléphone du destinataire, il faut un serveur :
 * Firestore (messages) + Cloud Storage (fichiers), ou Supabase (base + stockage + temps réel).
 */

import * as store from './store.js';
import { nouvelId } from './utils.js';
import { sessionOuverte } from './serveur.js';
import * as distant from './messagerie-serveur.js';

/**
 * Deux modes, choisis automatiquement :
 *   - SERVEUR (connecté à Supabase) : les messages circulent entre les téléphones ;
 *   - LOCAL (pas de serveur joignable à la connexion) : messages gardés sur cet appareil.
 * Les écrans n'ont pas à s'en soucier : ils appellent les mêmes fonctions.
 */
export const modeServeur = () => sessionOuverte();

/** Taille maximale d'une pièce jointe et durée maximale d'un message vocal */
export const TAILLE_MAX_OCTETS = 10 * 1024 * 1024; // 10 Mo
export const DUREE_MAX_VOCAL_S = 180;               // 3 minutes

/**
 * Types de fichiers acceptés. Liste fermée, pour la sécurité : pas de page web (.html),
 * pas d'image SVG, pas de programme — ils pourraient exécuter du code dans l'application.
 */
export const TYPES_AUTORISES = {
  'application/pdf': { ext: ['pdf'], libelle: 'PDF', icone: 'document' },
  'application/msword': { ext: ['doc'], libelle: 'Word', icone: 'document' },
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': { ext: ['docx'], libelle: 'Word', icone: 'document' },
  'application/vnd.ms-excel': { ext: ['xls'], libelle: 'Excel', icone: 'tableau' },
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': { ext: ['xlsx'], libelle: 'Excel', icone: 'tableau' },
  'application/vnd.ms-powerpoint': { ext: ['ppt'], libelle: 'PowerPoint', icone: 'document' },
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': { ext: ['pptx'], libelle: 'PowerPoint', icone: 'document' },
  'text/plain': { ext: ['txt'], libelle: 'Texte', icone: 'document' },
  'text/csv': { ext: ['csv'], libelle: 'CSV', icone: 'tableau' },
  'image/jpeg': { ext: ['jpg', 'jpeg'], libelle: 'Image', icone: 'image' },
  'image/png': { ext: ['png'], libelle: 'Image', icone: 'image' },
  'image/webp': { ext: ['webp'], libelle: 'Image', icone: 'image' },
};

/** Pour le champ <input type="file" accept="..."> */
export const ACCEPT = Object.values(TYPES_AUTORISES).flatMap((t) => t.ext.map((e) => `.${e}`)).join(',');

/**
 * Vérifie un fichier choisi par l'utilisateur.
 * Le type est déduit de l'EXTENSION (et non de ce que déclare le fichier), puis imposé :
 * un fichier ne peut donc pas se faire passer pour un autre type.
 * Renvoie { type, genre: 'image' | 'document' } ou lance une erreur lisible.
 */
export function verifierFichier(fichier) {
  const ext = (fichier.name.split('.').pop() || '').toLowerCase();
  const type = Object.keys(TYPES_AUTORISES).find((t) => TYPES_AUTORISES[t].ext.includes(ext));
  if (!type) throw new Error(`« ${fichier.name} » : type de fichier non accepté (PDF, Word, Excel, PowerPoint, texte ou image).`);
  if (fichier.size > TAILLE_MAX_OCTETS) throw new Error(`« ${fichier.name} » dépasse 10 Mo.`);
  return { type, genre: type.startsWith('image/') ? 'image' : 'document' };
}

/** Prévient les autres onglets ouverts sur cet appareil qu'un message est arrivé */
const canal = 'BroadcastChannel' in window ? new BroadcastChannel('btp-messagerie') : null;
let rappels = { ecran: null, menu: null }; // un seul rappel par usage (pas d'accumulation)
canal?.addEventListener('message', (e) => { rappels.ecran?.(e); rappels.menu?.(e); });
export function surNouveauMessage(rappel, usage = 'ecran') {
  rappels[usage] = rappel;
}

/* ------------------------------------------------------------------ */
/* Groupes automatiques                                                */
/* ------------------------------------------------------------------ */

const ROLES_GROUPE_CHANTIER = ['directeur_travaux', 'directeur_technique', 'qhse'];
const ROLES_GROUPE_DIRECTION = ['dg', 'daf', 'directeur_technique', 'directeur_travaux', 'comptable', 'secretaire'];

/** Crée (ou met à jour la liste des membres) des groupes chantier et direction */
async function preparerGroupesLocal() {
  const [chantiers, utilisateurs, existantes] = await Promise.all([
    store.lister('chantiers'),
    store.lister('utilisateurs', (u) => u.actif !== false),
    store.lister('conversations', (c) => c.type === 'groupe'),
  ]);

  const voulus = [
    ...chantiers.filter((c) => c.statut !== 'termine').map((c) => ({
      id: `grp_${c.id}`, nom: c.nom, sousTitre: 'Groupe du chantier', chantierId: c.id,
      participants: utilisateurs.filter((u) => (u.chantiers || []).includes(c.id) || ROLES_GROUPE_CHANTIER.includes(u.role)).map((u) => u.id),
    })),
    {
      id: 'grp_direction', nom: 'Direction', sousTitre: 'Comité de direction', chantierId: null,
      participants: utilisateurs.filter((u) => ROLES_GROUPE_DIRECTION.includes(u.role)).map((u) => u.id),
    },
  ];

  for (const g of voulus) {
    const ancien = existantes.find((c) => c.id === g.id);
    const memes = ancien && ancien.nom === g.nom && [...ancien.participants].sort().join() === [...g.participants].sort().join();
    if (memes) continue;
    await store.enregistrer('conversations', { ...(ancien || {}), ...g, type: 'groupe', dernierMessageLe: ancien?.dernierMessageLe || null },
      `Groupe de discussion « ${g.nom} » mis à jour`, { tracer: !ancien });
  }
}

/* ------------------------------------------------------------------ */
/* Conversations et messages                                           */
/* ------------------------------------------------------------------ */

/** Identifiant stable d'une conversation directe entre deux personnes */
const idDirecte = (a, b) => `dm_${[a, b].sort().join('__')}`;

/** Ouvre la conversation directe avec "autre" (la crée si besoin) */
async function conversationDirecteLocal(moi, autre) {
  const id = idDirecte(moi.id, autre.id);
  const existante = await store.obtenir('conversations', id);
  if (existante) return existante;
  return store.enregistrer('conversations', {
    id, type: 'directe', participants: [moi.id, autre.id], ouvertePar: moi.id, dernierMessageLe: null,
  }, 'Conversation ouverte', { tracer: false });
}

/** Conversations de l'utilisateur, avec le dernier message et le nombre de non-lus */
async function conversationsDeLocal(u) {
  const [conversations, messages] = await Promise.all([
    store.lister('conversations', (c) => c.participants.includes(u.id)),
    store.lister('messages'),
  ]);
  return conversations.map((c) => {
    const siens = messages.filter((m) => m.conversationId === c.id).sort((a, b) => a.envoyeLe.localeCompare(b.envoyeLe));
    return {
      ...c,
      dernier: siens[siens.length - 1] || null,
      nonLus: siens.filter((m) => m.auteurId !== u.id && !(m.luPar || []).includes(u.id)).length,
    };
  }).sort((a, b) => (b.dernier?.envoyeLe || '').localeCompare(a.dernier?.envoyeLe || '') || a.nom?.localeCompare?.(b.nom || '') || 0);
}

/** Messages d'une conversation, du plus ancien au plus récent */
async function messagesDeLocal(conversationId) {
  return (await store.lister('messages', (m) => m.conversationId === conversationId))
    .sort((a, b) => a.envoyeLe.localeCompare(b.envoyeLe));
}

/**
 * Envoie un message.
 *   texte  : texte (facultatif si pièces jointes)
 *   pieces : [{ nom, type, taille, genre: 'image'|'document'|'audio', blob, duree? }]
 */
async function envoyerLocal(conversation, auteur, { texte = '', pieces = [] }) {
  const maintenant = new Date().toISOString();
  const message = await store.enregistrer('messages', {
    id: nouvelId('msg'),
    conversationId: conversation.id,
    chantierId: conversation.chantierId || null,
    auteurId: auteur.id,
    texte: texte.trim().slice(0, 4000),
    pieces,
    envoyeLe: maintenant,
    luPar: [auteur.id],
  }, '', { tracer: false });
  await store.enregistrer('conversations', { ...conversation, dernierMessageLe: maintenant }, '', { tracer: false });
  canal?.postMessage({ conversationId: conversation.id });
  return message;
}

/** Marque comme lus les messages reçus dans une conversation */
async function marquerLusLocal(conversationId, u) {
  const nonLus = (await messagesDe(conversationId)).filter((m) => m.auteurId !== u.id && !(m.luPar || []).includes(u.id));
  for (const m of nonLus) await store.enregistrer('messages', { ...m, luPar: [...(m.luPar || []), u.id] }, '', { tracer: false });
  if (nonLus.length) canal?.postMessage({ conversationId, lu: true });
}

/** Nombre total de messages non lus (pastille du menu) */
async function nombreNonLusLocal(u) {
  if (!u) return 0;
  const mesConversations = (await store.lister('conversations', (c) => c.participants.includes(u.id))).map((c) => c.id);
  return (await store.lister('messages', (m) => mesConversations.includes(m.conversationId)
    && m.auteurId !== u.id && !(m.luPar || []).includes(u.id))).length;
}

/** Résumé d'un message pour la liste des conversations */
export function apercu(m) {
  if (!m) return 'Aucun message';
  if (m.texte) return m.texte;
  const p = m.pieces?.[0];
  if (!p) return '';
  if (p.genre === 'appel') return p.statut === 'termine' ? 'Appel vocal' : p.statut === 'refuse' ? 'Appel refusé' : 'Appel manqué';
  if (p.genre === 'audio') return 'Message vocal';
  if (p.genre === 'image') return 'Photo';
  return `Document : ${p.nom}`;
}

/* ------------------------------------------------------------------ */
/* Fonctions utilisées par les écrans (choix automatique du mode)       */
/* ------------------------------------------------------------------ */
export const preparerGroupes = () => (modeServeur() ? distant.preparerGroupes() : preparerGroupesLocal());
export const conversationDirecte = (moi, autre) => (modeServeur() ? distant.conversationDirecte(moi, autre) : conversationDirecteLocal(moi, autre));
export const conversationsDe = (u) => (modeServeur() ? distant.conversationsDe(u) : conversationsDeLocal(u));
export async function messagesDe(id, options = {}) {
  if (modeServeur()) return distant.messagesDe(id, options);
  const tous = await messagesDeLocal(id);
  const limite = options.limite || 60;
  const liste = tous.slice(-limite);
  liste.plusAnciens = tous.length > limite;
  return liste;
}
export const marquerLus = (id, u) => (modeServeur() ? distant.marquerLus(id, u) : marquerLusLocal(id, u));
export const nombreNonLus = (u) => (modeServeur() ? distant.nombreNonLus(u) : nombreNonLusLocal(u));

export async function envoyer(conversation, auteur, contenu) {
  // Chaque conversation est envoyée par le mode d'où elle vient (serveur ou appareil)
  if (conversation.serveur) {
    await distant.envoyer(conversation, auteur, contenu);
    canal?.postMessage({ conversationId: conversation.id });
    return;
  }
  return envoyerLocal(conversation, auteur, contenu);
}

/** Une conversation par son identifiant */
export async function obtenirConversation(id) {
  if (modeServeur()) {
    return distant.obtenirConversation(id);
  }
  return store.obtenir('conversations', id);
}

/** Les personnes de l'entreprise (serveur : tous les comptes, même créés sur un autre appareil) */
export async function utilisateursMessagerie() {
  return modeServeur() ? distant.utilisateurs() : store.lister('utilisateurs');
}

/** Démarre le temps réel et l'envoi des messages en attente quand le serveur est connecté */
export function demarrerMessagerieServeur() {
  const brancher = () => {
    if (!modeServeur()) return;
    distant.ecouter((e) => { rappels.ecran?.({ data: e }); rappels.menu?.({ data: e }); });
    distant.viderFileAttente().then((n) => { if (n) { rappels.ecran?.({ data: {} }); rappels.menu?.({ data: {} }); } });
  };
  window.addEventListener('btp:serveur-connecte', brancher);
  window.addEventListener('online', () => setTimeout(brancher, 1500));
  brancher();
}

export const arreterMessagerieServeur = () => distant.arreterEcoute();

/* Présence (qui est en ligne) et « en train d'écrire » : seulement avec le serveur */
export const rejoindrePresence = (moi, rappel) => { if (modeServeur()) distant.rejoindrePresence(moi, rappel); };
export const estEnLigne = (id) => modeServeur() && distant.estEnLigne(id);
export const enTrainDEcrire = (conversationId) => (modeServeur() ? distant.enTrainDEcrire(conversationId) : []);
export const signalerSaisie = (conversationId, moi) => { if (modeServeur()) distant.signalerSaisie(conversationId, moi); };
