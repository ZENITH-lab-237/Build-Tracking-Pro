/**
 * sync.js — Mode hors ligne et SYNCHRONISATION avec le serveur (version 0.9, audit A2).
 *
 * Principe (le plus important pour le terrain au Cameroun) :
 *   - TOUTE saisie est d'abord enregistrée sur le téléphone (base locale chiffrée).
 *     L'utilisateur n'attend jamais le réseau.
 *   - Chaque saisie ajoute une ligne dans la file "fileSync".
 *   - Dès que le réseau revient (et que la session serveur est ouverte), on ENVOIE la file au
 *     serveur, dans l'ordre, puis on REÇOIT les modifications faites par les autres.
 *
 * Le serveur fait foi :
 *   - il vérifie les droits et les règles métier (seuils de validation, circuit des achats...).
 *     Une modification refusée est annulée sur le téléphone (on reprend la version du serveur)
 *     et la personne est prévenue avec la raison ;
 *   - le téléphone ne reçoit que ce que le rôle a le droit de voir (règles RLS) ;
 *   - CONFLIT (deux téléphones ont modifié la même chose hors ligne) : la dernière modification
 *     reçue par le serveur est gardée, l'ancienne reste dans le journal d'audit, la personne est prévenue.
 *
 * Première synchronisation d'une entreprise : si le serveur est vide, le téléphone du DG y copie
 * les données déjà saisies (migration des données des téléphones vers le serveur).
 */

import * as db from './db.js';
import { icone } from './icones.js';
import { toast, messageServeur } from './utils.js';
import { codeCourant } from './plateforme.js';
import * as serveur from './serveur.js';
import * as auth from './auth.js';

const CLE_SIMULATION = 'btp_simuler_hors_ligne';
/** Collections gardées sur le serveur (la messagerie a son propre circuit, le journal reste local) */
export const COLLECTIONS_SERVEUR = ['parametres', 'chantiers', 'marges', 'lignesBudget', 'depenses', 'articles',
  'mouvementsStock', 'demandesAchat', 'rapports', 'signalements', 'etapes',
  'produits', 'tarifs', 'clients', 'ventes', 'livraisons', 'mouvementsProduits', 'encaissements'];
const LOT = 200; // documents reçus par requête
let envoiEnCours = false;
let relance = false;
let canal = null;

const cleCurseur = () => `btp_curseur_sync_${codeCourant()}`;
const cleImport = () => `btp_import_fait_${codeCourant()}`;

/**
 * Vrai si l'application peut joindre le serveur.
 * navigator.onLine dit si le téléphone a un réseau ; on ajoute une option
 * "simuler hors ligne" (Paramètres) pour les démonstrations et les tests.
 */
export function estEnLigne() {
  return navigator.onLine && localStorage.getItem(CLE_SIMULATION) !== '1';
}

/** Active / désactive la simulation du mode hors ligne */
export function simulerHorsLigne(actif) {
  localStorage.setItem(CLE_SIMULATION, actif ? '1' : '0');
  majBadge();
  if (!actif) synchroniser();
}

export function simulationActive() {
  return localStorage.getItem(CLE_SIMULATION) === '1';
}

/** Nombre d'opérations pas encore envoyées au serveur */
export async function nombreEnAttente() {
  if (!db.baseChoisie()) return 0; // aucune entreprise ouverte (écran du code entreprise)
  const file = await db.toutLire('fileSync');
  return file.filter((op) => !op.envoye).length;
}

/** La synchronisation avec le serveur est-elle possible maintenant ? */
const serveurPret = () => estEnLigne() && serveur.estConnecte() && !serveur.codeDemande();

/**
 * Synchronise : envoie la file d'attente, puis reçoit les modifications des autres.
 * Sans réseau ou sans session serveur, les saisies restent dans la file (rien n'est perdu).
 */
export async function synchroniser() {
  if (!db.baseChoisie()) return;
  if (envoiEnCours) { relance = true; return; }
  if (!serveurPret()) { majBadge(); return; }
  envoiEnCours = true;
  majBadge('envoi');
  try {
    await premiereCopieSiBesoin();
    await envoyerFile();
    await verifierMesDroits();
    await actualiserComptes();
    await recevoir();
    localStorage.setItem('btp_derniere_synchro', new Date().toISOString());
  } catch (err) {
    console.warn('Synchronisation interrompue (on réessaiera)', err);
  } finally {
    envoiEnCours = false;
    majBadge();
    if (relance) { relance = false; setTimeout(synchroniser, 300); }
  }
}

/* ------------------------------------------------------------------ */
/* Envoi                                                               */
/* ------------------------------------------------------------------ */

async function envoyerFile() {
  const file = (await db.toutLire('fileSync')).filter((op) => !op.envoye).sort((a, b) => a.date.localeCompare(b.date));
  const refus = [];
  let conflits = 0;
  for (const op of file) {
    if (!serveurPret()) break; // réseau coupé pendant l'envoi : on reprendra plus tard
    // Messagerie locale et autres collections non partagées : rien à envoyer
    if (!COLLECTIONS_SERVEUR.includes(op.collection)) { await marquerEnvoye(op); continue; }
    const doc = await db.lire(op.collection, op.docId);
    const supprime = op.operation === 'suppression' || !doc;
    const { data, error } = await serveur.sb().rpc('enregistrer_document', {
      p_collection: op.collection, p_id: op.docId, p_donnees: supprime ? {} : doc,
      p_version_base: doc?._version || 0, p_supprime: supprime,
    });
    if (error) {
      // Refus du serveur (droits, règles métier, document invalide) : on annule sur le téléphone
      if (['42501', '22023', '23514', 'P0001'].includes(error.code)) {
        refus.push(messageServeur(error));
        await marquerEnvoye(op, messageServeur(error));
        await restaurerDepuisServeur(op.collection, op.docId);
        continue;
      }
      throw error; // problème de réseau : on s'arrête, la suite partira plus tard
    }
    if (doc && !supprime) await db.ecrire(op.collection, { ...doc, _version: data.version });
    if (data.conflit) conflits += 1;
    await marquerEnvoye(op);
  }
  if (refus.length) {
    toast(`${refus.length} modification(s) refusée(s) par le serveur : ${refus[0]}`, 'erreur');
    window.dispatchEvent(new CustomEvent('btp:donnees-serveur'));
  }
  if (conflits) toast(`${conflits} document(s) modifié(s) aussi par quelqu'un d'autre : votre version a été gardée, l'ancienne est dans le journal.`, 'info');
}

const marquerEnvoye = (op, refus = '') =>
  db.ecrire('fileSync', { ...op, envoye: true, envoyeLe: new Date().toISOString(), ...(refus ? { refus } : {}) });

/** Remet sur le téléphone la version du serveur (après un refus) */
async function restaurerDepuisServeur(collection, id) {
  const { data } = await serveur.sb().from('documents').select('donnees, version, supprime')
    .eq('entreprise_code', codeCourant()).eq('collection', collection).eq('id', id).maybeSingle();
  if (data && !data.supprime) await db.ecrire(collection, { ...data.donnees, id, _version: data.version });
  else await db.supprimer(collection, id);
}

/* ------------------------------------------------------------------ */
/* Réception                                                           */
/* ------------------------------------------------------------------ */

async function recevoir() {
  const curseurInitial = localStorage.getItem(cleCurseur());
  const premiere = !curseurInitial;
  let curseur = curseurInitial || '1970-01-01T00:00:00Z';
  const enAttente = new Set((await db.toutLire('fileSync')).filter((op) => !op.envoye).map((op) => `${op.collection}/${op.docId}`));
  const vus = new Set();
  let changements = 0;

  for (;;) {
    const { data, error } = await serveur.sb().from('documents').select('collection, id, donnees, version, supprime, modifie_le')
      .eq('entreprise_code', codeCourant()).gt('modifie_le', curseur).order('modifie_le', { ascending: true }).limit(LOT);
    if (error) throw error;
    for (const d of data) {
      const cle = `${d.collection}/${d.id}`;
      vus.add(cle);
      if (enAttente.has(cle)) continue; // modification locale pas encore envoyée : elle partira ensuite
      if (d.supprime) await db.supprimer(d.collection, d.id);
      else await db.ecrire(d.collection, { ...d.donnees, id: d.id, _version: d.version });
      changements += 1;
    }
    if (data.length) curseur = data[data.length - 1].modifie_le;
    if (data.length < LOT) break;
  }

  // Première synchronisation : le serveur fait foi. Les documents du téléphone absents du serveur
  // (ou que ce rôle n'a pas le droit de voir) sont retirés, sauf ceux qui attendent d'être envoyés.
  if (premiere && vus.size) {
    for (const nom of COLLECTIONS_SERVEUR) {
      for (const doc of await db.toutLire(nom)) {
        const cle = `${nom}/${doc.id}`;
        if (!vus.has(cle) && !enAttente.has(cle)) { await db.supprimer(nom, doc.id); changements += 1; }
      }
    }
  }
  if (vus.size || !premiere) localStorage.setItem(cleCurseur(), curseur);
  if (changements) window.dispatchEvent(new CustomEvent('btp:donnees-serveur', { detail: { changements } }));
}

/**
 * Droits du compte changés par la direction (v0.15) : affectation à un chantier, changement de rôle...
 * Le compte local est mis à jour et la réception repart de zéro : les documents devenus visibles
 * (même anciens) arrivent, ceux qui ne le sont plus sont retirés du téléphone.
 */
async function verifierMesDroits() {
  const p = await serveur.rechargerProfil();
  if (!p) return;
  const cle = `btp_droits_sync_${codeCourant()}`;
  const signature = JSON.stringify([p.role, [...(p.chantiers || [])].sort()]);
  const avant = localStorage.getItem(cle);
  const compteChange = await auth.appliquerProfilServeur(p);
  if (avant !== signature) {
    // (avant = null : première vérification sur ce téléphone, on recharge tout une fois par prudence)
    localStorage.removeItem(cleCurseur());
    localStorage.setItem(cle, signature);
  }
  if (compteChange) {
    toast('Vos chantiers ou votre rôle ont été mis à jour par la direction.', 'info');
    window.dispatchEvent(new CustomEvent('btp:donnees-serveur', { detail: { droits: true } }));
  }
}

/** Le compte connecté gère-t-il les comptes ou les équipes ? (il a alors besoin de la liste à jour) */
const gereLesComptes = () => auth.peut('gererComptes') || auth.peut('gererEquipes');

/**
 * Liste des comptes de l'entreprise relue sur le serveur (v0.15), pour la direction (DG, directeurs) :
 * chaque téléphone gardait sa propre copie, et une affectation faite ailleurs (ou un retrait) pouvait
 * être écrasée en renvoyant une liste périmée. Rôle, fonction, chantiers et état actif viennent du
 * serveur ; l'empreinte du mot de passe gardée sur le téléphone n'est jamais touchée.
 */
async function actualiserComptes() {
  if (!gereLesComptes()) return;
  const { data, error } = await serveur.sb().from('profils')
    .select('local_id, identifiant, nom, fonction, role, chantiers, actif').eq('entreprise_code', codeCourant());
  if (error || !data) return;
  let changes = 0;
  for (const p of data) {
    if (!p.local_id) continue;
    const local = await db.lire('utilisateurs', p.local_id);
    const apres = { ...(local || { id: p.local_id }), identifiant: p.identifiant, nom: p.nom, fonction: p.fonction || '',
      role: p.role, chantiers: p.chantiers || [], actif: p.actif !== false };
    const signature = (u) => JSON.stringify([u.identifiant, u.nom, u.fonction || '', u.role, [...(u.chantiers || [])].sort(), u.actif !== false]);
    if (local && signature(local) === signature(apres)) continue;
    await db.ecrire('utilisateurs', apres);
    changes += 1;
  }
  if (changes) window.dispatchEvent(new CustomEvent('btp:donnees-serveur', { detail: { comptes: changes } }));
}

/**
 * Première synchronisation de l'entreprise : si le serveur ne contient encore AUCUN document,
 * le téléphone du Directeur général y copie les données déjà saisies (une seule fois).
 */
async function premiereCopieSiBesoin() {
  if (localStorage.getItem(cleImport())) return;
  // Données de l'appareil incomplètes (documents illisibles retirés) : surtout pas de copie vers le serveur
  if (localStorage.getItem(`btp_donnees_illisibles_${codeCourant()}`)) return;
  // Copie commencée par CE téléphone puis interrompue (application fermée, réseau coupé) : on la reprend
  const enCours = localStorage.getItem(`btp_import_en_cours_${codeCourant()}`);
  const { data: nombre, error } = await serveur.sb().rpc('nombre_documents');
  if (error) throw error;
  if (Number(nombre) > 0 && !enCours) { localStorage.setItem(cleImport(), 'serveur'); return; }
  if (serveur.monProfil()?.role !== 'dg') return; // un autre rôle attend que le DG fasse la copie
  localStorage.setItem(`btp_import_en_cours_${codeCourant()}`, new Date().toISOString());
  // Documents déjà copiés lors d'un essai précédent : on ne les renvoie pas
  const { data: dejaLa } = await serveur.sb().from('documents').select('collection, id').eq('entreprise_code', codeCourant());
  const deja = new Set((dejaLa || []).map((d) => `${d.collection}/${d.id}`));
  let copies = 0;
  for (const nom of COLLECTIONS_SERVEUR) {
    for (const doc of await db.toutLire(nom)) {
      if (deja.has(`${nom}/${doc.id}`)) continue;
      const { data, error: e } = await serveur.sb().rpc('enregistrer_document', {
        p_collection: nom, p_id: doc.id, p_donnees: doc, p_version_base: 0, p_supprime: false, p_import: true,
      });
      if (e) {
        if (!['42501', '22023', '23514', 'P0001'].includes(e.code)) throw e; // réseau coupé : on reprendra plus tard
        console.warn('Copie refusée', nom, doc.id, e.message);
        continue;
      }
      await db.ecrire(nom, { ...doc, _version: data.version });
      copies += 1;
    }
  }
  localStorage.setItem(cleImport(), new Date().toISOString());
  localStorage.removeItem(`btp_import_en_cours_${codeCourant()}`);
  if (copies) toast(`${copies} document(s) de cet appareil copiés sur le serveur`, 'info');
}

/** Oublie l'état de synchronisation de l'entreprise (après effacement des données locales) */
export function oublierSynchro(code = codeCourant()) {
  localStorage.removeItem(`btp_curseur_sync_${code}`);
  localStorage.removeItem(`btp_import_fait_${code}`);
  localStorage.removeItem(`btp_import_en_cours_${code}`);
}

/* ------------------------------------------------------------------ */
/* Badge et démarrage                                                  */
/* ------------------------------------------------------------------ */

/**
 * Met à jour le badge en haut de l'écran.
 * Le texte dit toujours clairement la situation (pas seulement une couleur).
 */
export async function majBadge(etat) {
  const badge = document.getElementById('badge-sync');
  if (!badge) return;
  const attente = await nombreEnAttente();

  let classe, nomIcone, texte;
  if (etat === 'envoi') {
    [classe, nomIcone, texte] = ['envoi', 'synchro', 'Synchronisation…'];
  } else if (!estEnLigne()) {
    [classe, nomIcone, texte] = ['hors-ligne', 'horsLigne', attente ? `Hors ligne · ${attente}` : 'Hors ligne'];
  } else if (attente) {
    [classe, nomIcone, texte] = ['attente', 'synchro', `${attente} en attente`];
  } else {
    [classe, nomIcone, texte] = ['ok', 'nuage', serveur.estConnecte() ? 'Synchronisé' : 'Sur l\'appareil'];
  }
  badge.className = `badge-sync ${classe}`;
  badge.innerHTML = `${icone(nomIcone, 16)}<span>${texte}</span>`;
  badge.title = attente ? `${attente} saisie(s) pas encore envoyée(s) au serveur` : 'Toutes les saisies sont envoyées';
}

/** Date de la dernière synchronisation réussie (pour l'écran de maintenance) */
export function derniereSynchro() {
  return localStorage.getItem('btp_derniere_synchro');
}

/** Supprime de la file les opérations déjà envoyées (maintenance) */
export async function purgerFileEnvoyee() {
  const file = await db.toutLire('fileSync');
  const envoyees = file.filter((op) => op.envoye);
  for (const op of envoyees) await db.supprimer('fileSync', op.id);
  return envoyees.length;
}

/** Temps réel : un autre téléphone a modifié un document -> on reçoit tout de suite */
function ecouterServeur() {
  const sb = serveur.sb();
  if (!sb || !serveur.estConnecte()) return;
  if (canal) sb.removeChannel(canal);
  let minuterie = null;
  canal = sb.channel(`documents-${codeCourant()}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'documents', filter: `entreprise_code=eq.${codeCourant()}` }, () => {
      clearTimeout(minuterie);
      minuterie = setTimeout(synchroniser, 400); // plusieurs changements rapprochés = une seule réception
    })
    // Son propre profil modifié par la direction (chantiers, rôle) : on resynchronise tout de suite (v0.15) ;
    // la direction suit aussi les profils de toute l'entreprise (liste des comptes à jour)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'profils',
      filter: gereLesComptes() ? `entreprise_code=eq.${codeCourant()}` : `user_id=eq.${serveur.monProfil()?.user_id}` }, () => {
      clearTimeout(minuterie);
      minuterie = setTimeout(synchroniser, 400);
    })
    .subscribe();
}

/** À appeler une fois au démarrage de l'application */
export function demarrerSynchronisation() {
  // Le téléphone retrouve ou perd le réseau
  window.addEventListener('online', () => synchroniser());
  window.addEventListener('offline', () => majBadge());
  // Session serveur ouverte (connexion, code de double authentification saisi) : on synchronise
  window.addEventListener('btp:serveur-connecte', () => { ecouterServeur(); synchroniser(); });
  window.addEventListener('btp:serveur-deconnecte', () => { if (canal) serveur.sb()?.removeChannel(canal); canal = null; majBadge(); });

  // Une donnée vient d'être enregistrée (événement envoyé par js/store.js)
  window.addEventListener('btp:donnees-modifiees', () => {
    majBadge();
    // Petite attente pour regrouper plusieurs saisies rapprochées
    setTimeout(synchroniser, 500);
  });

  // Un toucher sur le badge relance la synchronisation manuellement
  document.getElementById('badge-sync')?.addEventListener('click', () => synchroniser());

  // Nouvelle tentative régulière (au cas où un événement serait manqué)
  setInterval(synchroniser, 60 * 1000);

  majBadge();
  if (serveur.estConnecte()) ecouterServeur();
  synchroniser();
}
