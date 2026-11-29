/**
 * auth.js — Connexion, rôles et droits d'accès.
 *
 * ⚠️ PROTOTYPE : la "connexion" consiste ici à choisir un profil de démonstration.
 * Dans la vraie version, elle sera remplacée par Firebase Authentication
 * (un compte par personne, créé uniquement par l'administrateur, pas d'inscription libre).
 *
 * ⚠️ SÉCURITÉ : les vérifications faites dans ce fichier servent seulement
 * à adapter l'écran (cacher un bouton, un menu...). Un écran caché n'est PAS
 * une protection. La vraie protection sera assurée par les règles de sécurité
 * Firestore (voir firebase/firestore.rules), exécutées sur le serveur.
 */

import * as db from './db.js';

/** Les rôles de l'application, avec leur nom affiché et leur icône. */
export const ROLES = {
  direction:     { libelle: 'Direction',            icone: '👔' },
  comptable:     { libelle: 'Comptable',            icone: '🧮' },
  conducteur:    { libelle: 'Conducteur de travaux', icone: '📐' },
  chef_chantier: { libelle: 'Chef de chantier',     icone: '👷' },
  magasinier:    { libelle: 'Magasinier / achats',  icone: '📦' },
};

/**
 * Tableau des droits : pour chaque action, la liste des rôles autorisés.
 * C'est le SEUL endroit à modifier pour changer qui peut faire quoi (côté écran).
 * Les mêmes règles doivent être reportées dans firebase/firestore.rules.
 * Hypothèses à valider chez SCCP : "qui saisit, qui contrôle, qui décide".
 */
const DROITS = {
  voirTableauBord:    ['direction', 'comptable'],
  voirTousChantiers:  ['direction', 'comptable'],        // les autres ne voient que leurs chantiers
  voirMarges:         ['direction', 'comptable'],        // marges et montant du marché : sensibles
  creerChantier:      ['direction'],
  modifierBudget:     ['direction', 'conducteur'],
  modifierAvancement: ['direction', 'conducteur', 'chef_chantier'],
  saisirDepense:      ['direction', 'comptable', 'conducteur', 'chef_chantier'],
  creerDemandeAchat:  ['conducteur', 'chef_chantier', 'magasinier'],
  validerAchat:       ['direction', 'conducteur'],       // conducteur : seulement sous le seuil (voir SEUIL_VALIDATION_CONDUCTEUR)
  passerCommande:     ['magasinier', 'conducteur', 'direction'],
  receptionner:       ['magasinier', 'chef_chantier'],
  mouvementStock:     ['magasinier', 'chef_chantier'],
  gererArticles:      ['magasinier', 'direction'],
  rapportJournalier:  ['chef_chantier', 'conducteur'],
  voirHistorique:     ['direction', 'comptable'],
  exporter:           ['direction', 'comptable', 'conducteur'],
};

/**
 * Au-dessus de ce montant, seule la direction peut valider un achat.
 * (Valeur d'exemple, à fixer avec la direction de SCCP.)
 */
export const SEUIL_VALIDATION_CONDUCTEUR = 500_000; // FCFA

/** Déconnexion automatique après une période sans activité (sécurité si le téléphone est perdu) */
const DELAI_INACTIVITE_MS = 30 * 60 * 1000; // 30 minutes

const CLE_SESSION = 'btp_session';
let utilisateur = null; // utilisateur connecté (gardé en mémoire)

/** Renvoie l'utilisateur connecté, ou null */
export function utilisateurCourant() {
  return utilisateur;
}

/**
 * Indique si l'utilisateur (par défaut : le connecté) a le droit de faire une action.
 * Exemple : if (peut('validerAchat')) { ...afficher le bouton... }
 */
export function peut(action, u = utilisateur) {
  if (!u) return false;
  const roles = DROITS[action];
  if (!roles) {
    console.warn(`Droit inconnu : "${action}". Vérifier l'orthographe dans auth.js.`);
    return false;
  }
  return roles.includes(u.role);
}

/**
 * Cas particulier : validation d'un achat selon son montant.
 * La direction valide tout ; le conducteur seulement les petits montants
 * de ses propres chantiers.
 */
export function peutValiderMontant(montant, chantierId, u = utilisateur) {
  if (!u) return false;
  if (u.role === 'direction') return true;
  if (u.role === 'conducteur') return montant <= SEUIL_VALIDATION_CONDUCTEUR && estMembre(chantierId, u);
  return false;
}

/** Vrai si l'utilisateur fait partie de l'équipe du chantier (ou voit tous les chantiers) */
export function estMembre(chantierId, u = utilisateur) {
  if (!u) return false;
  if (peut('voirTousChantiers', u)) return true;
  return (u.chantiers || []).includes(chantierId);
}

/** Filtre une liste de chantiers pour ne garder que ceux visibles par l'utilisateur */
export function filtrerChantiersVisibles(chantiers, u = utilisateur) {
  return chantiers.filter((c) => estMembre(c.id, u));
}

/** Connexion (prototype) : on mémorise l'id du profil choisi */
export async function connecter(idUtilisateur) {
  const u = await db.lire('utilisateurs', idUtilisateur);
  if (!u || u.actif === false) throw new Error('Compte introuvable ou désactivé');
  utilisateur = u;
  localStorage.setItem(CLE_SESSION, JSON.stringify({ id: u.id, derniereActivite: Date.now() }));
  return u;
}

/** Déconnexion : on oublie l'utilisateur */
export function deconnecter() {
  utilisateur = null;
  localStorage.removeItem(CLE_SESSION);
}

/**
 * Au démarrage : reprend la session précédente si elle n'a pas expiré.
 * (Permet de rouvrir l'application sans réseau sans se reconnecter.)
 */
export async function restaurerSession() {
  try {
    const session = JSON.parse(localStorage.getItem(CLE_SESSION) || 'null');
    if (!session) return null;
    if (Date.now() - session.derniereActivite > DELAI_INACTIVITE_MS) {
      deconnecter();
      return null;
    }
    return await connecter(session.id);
  } catch {
    deconnecter();
    return null;
  }
}

/**
 * Surveille l'activité (toucher, clavier). Sans activité pendant
 * DELAI_INACTIVITE_MS, on déconnecte et on appelle surExpiration().
 */
export function surveillerInactivite(surExpiration) {
  const noterActivite = () => {
    if (!utilisateur) return;
    localStorage.setItem(CLE_SESSION, JSON.stringify({ id: utilisateur.id, derniereActivite: Date.now() }));
  };
  ['click', 'keydown', 'touchstart'].forEach((evt) => document.addEventListener(evt, noterActivite, { passive: true }));

  // Vérification toutes les minutes
  setInterval(() => {
    const session = JSON.parse(localStorage.getItem(CLE_SESSION) || 'null');
    if (utilisateur && session && Date.now() - session.derniereActivite > DELAI_INACTIVITE_MS) {
      deconnecter();
      surExpiration();
    }
  }, 60 * 1000);
}
