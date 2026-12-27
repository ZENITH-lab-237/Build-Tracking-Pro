/**
 * auth.js — Connexion par identifiant et mot de passe, rôles et droits d'accès.
 *
 * Fonctionnement du prototype :
 *   - Les mots de passe ne sont JAMAIS enregistrés en clair. On garde seulement leur
 *     "empreinte" : PBKDF2-SHA256 (100 000 itérations) avec un sel aléatoire par compte.
 *     À la connexion, on recalcule l'empreinte du mot de passe saisi et on compare.
 *   - Après 5 échecs, le compte est bloqué 5 minutes (contre les essais au hasard).
 *   - La session est déconnectée après 30 minutes sans activité (10 minutes pour les concepteurs).
 *   - Comptes CONCEPTEURS (v0.7) : connexion EN LIGNE obligatoire + double authentification
 *     (code à 6 chiffres d'une application d'authentification), voir serveur.js.
 *
 * ⚠️ Ces contrôles dans le navigateur ne suffisent pas seuls : une personne qui maîtrise les outils
 * de développement peut les contourner sur SON propre appareil. La vraie protection est sur le
 * SERVEUR Supabase : comptes, règles d'accès RLS et fonctions (voir le dossier supabase/).
 * Règle d'or : un écran caché n'est PAS une protection.
 */

import * as db from './db.js';
import { nouvelId } from './utils.js';
import { codeCourant } from './plateforme.js';
import * as serveur from './serveur.js';
import * as deverrouillage from './deverrouillage.js';

/* ------------------------------------------------------------------ */
/* Rôles                                                               */
/* ------------------------------------------------------------------ */

/** Toutes les fonctions de l'entreprise (voir docs "Organisation interne d'une entreprise de BTP") */
export const ROLES = {
  dg:                   { libelle: 'Directeur général', pole: 'Direction' },
  daf:                  { libelle: 'Directeur administratif et financier', pole: 'Direction' },
  comptable:            { libelle: 'Comptable', pole: 'Direction' },
  secretaire:           { libelle: 'Secrétaire de direction', pole: 'Direction' },
  directeur_technique:  { libelle: 'Directeur technique', pole: 'Production' },
  directeur_travaux:    { libelle: 'Directeur des travaux', pole: 'Production' },
  conducteur:           { libelle: 'Conducteur de travaux', pole: 'Production' },
  chef_chantier:        { libelle: 'Chef de chantier', pole: 'Production' },
  qhse:                 { libelle: 'Responsable QHSE', pole: 'Production' },
  responsable_achats:   { libelle: 'Responsable des achats', pole: 'Logistique' },
  magasinier:           { libelle: 'Magasinier', pole: 'Logistique' },
  responsable_materiel: { libelle: 'Responsable du matériel', pole: 'Logistique' },
  commercial:           { libelle: 'Commercial', pole: 'Ventes' },
  responsable_production: { libelle: 'Responsable de production', pole: 'Ventes' },
  equipe:               { libelle: 'Équipe de chantier', pole: 'Production' },
  developpeur:          { libelle: 'Maintenance (développeurs)', pole: 'Technique' },
  concepteur:           { libelle: 'Concepteur de l\'application', pole: 'Concepteurs' },
};

/**
 * Tableau des droits : pour chaque action, la liste des rôles autorisés.
 * C'est le SEUL endroit à modifier pour changer qui peut faire quoi (côté écran).
 * Les mêmes règles sont vérifiées par le serveur (règles RLS et fonctions, dossier supabase/).
 * Hypothèses à valider chez SCCP : "qui saisit, qui contrôle, qui décide".
 */
const DROITS = {
  // Pilotage
  voirTableauBord:    ['dg', 'daf', 'comptable', 'directeur_technique', 'directeur_travaux'],
  voirTousChantiers:  ['dg', 'daf', 'comptable', 'secretaire', 'directeur_technique', 'directeur_travaux', 'responsable_achats', 'qhse'],
  voirMarges:         ['dg', 'daf', 'comptable'],             // marges et montant du marché : sensibles
  voirBudget:         ['dg', 'daf', 'comptable', 'secretaire', 'directeur_technique', 'directeur_travaux', 'conducteur', 'chef_chantier', 'responsable_achats', 'responsable_materiel'],
  voirHistorique:     ['dg', 'daf', 'comptable', 'developpeur', 'concepteur'],
  exporter:           ['dg', 'daf', 'comptable', 'secretaire', 'directeur_technique', 'directeur_travaux', 'conducteur', 'responsable_achats'],
  // Chantiers et budget
  creerChantier:      ['dg', 'directeur_technique'],
  gererEquipes:       ['dg', 'directeur_technique', 'directeur_travaux'],
  modifierBudget:     ['dg', 'directeur_technique', 'directeur_travaux', 'conducteur'],
  supprimerBudget:    ['dg'],
  modifierAvancement: ['dg', 'directeur_technique', 'directeur_travaux', 'conducteur', 'chef_chantier'],
  planifierEtapes:    ['dg', 'directeur_technique', 'directeur_travaux', 'conducteur'],
  saisirDepense:      ['dg', 'daf', 'comptable', 'secretaire', 'directeur_travaux', 'conducteur', 'chef_chantier', 'responsable_materiel'],
  // Achats et stocks
  voirAchatsStocks:   ['dg', 'daf', 'comptable', 'secretaire', 'directeur_technique', 'directeur_travaux', 'conducteur', 'chef_chantier', 'responsable_achats', 'magasinier', 'responsable_materiel', 'qhse'],
  creerDemandeAchat:  ['conducteur', 'chef_chantier', 'magasinier', 'responsable_achats', 'responsable_materiel', 'directeur_travaux', 'directeur_technique'],
  validerAchat:       ['dg', 'daf', 'directeur_technique', 'directeur_travaux', 'conducteur'], // chacun jusqu'à son seuil
  passerCommande:     ['responsable_achats', 'magasinier', 'dg'],
  receptionner:       ['magasinier', 'chef_chantier', 'responsable_achats'],
  mouvementStock:     ['magasinier', 'chef_chantier', 'responsable_materiel'],
  gererArticles:      ['responsable_achats', 'magasinier', 'dg'],
  // Terrain
  rapportJournalier:  ['chef_chantier', 'conducteur', 'directeur_travaux', 'qhse'],
  creerSignalement:   ['equipe', 'chef_chantier', 'conducteur', 'magasinier', 'responsable_materiel', 'qhse', 'directeur_travaux'],
  traiterSignalement: ['dg', 'directeur_technique', 'directeur_travaux', 'conducteur', 'chef_chantier', 'qhse'],
  // Administration et maintenance
  voirDocuments:      ['dg', 'daf', 'comptable', 'secretaire', 'directeur_technique', 'directeur_travaux', 'conducteur', 'chef_chantier', 'qhse', 'responsable_achats', 'magasinier', 'responsable_materiel', 'equipe', 'commercial', 'responsable_production'],
  gererDocuments:     ['dg', 'daf', 'comptable', 'secretaire', 'directeur_technique', 'directeur_travaux'],
  deposerDocumentsChantier: ['conducteur', 'chef_chantier', 'qhse'],
  supprimerDocuments: ['dg'],
  // Ventes des produits de l'entreprise (v0.18) : mêmes identifiants, accès réservé aux personnes compétentes
  voirVentes:         ['dg', 'daf', 'comptable', 'commercial'],                      // devis, commandes, factures, clients, chiffre d'affaires
  gererVentes:        ['dg', 'commercial'],                                           // devis, commandes, factures, clients, tarifs, bons de livraison
  encaisser:          ['dg', 'daf', 'comptable'],                                     // paiements reçus sur une facture
  reglerVentes:       ['dg'],                                                         // taux de TVA et mentions des factures
  voirStockProduits:  ['dg', 'daf', 'comptable', 'commercial', 'magasinier', 'responsable_production'], // sans aucun prix
  gererProduits:      ['dg', 'commercial', 'responsable_production'],                 // catalogue des produits finis
  saisirProduction:   ['dg', 'magasinier', 'responsable_production'],                 // entrées de produits fabriqués
  livrer:             ['dg', 'magasinier', 'responsable_production'],                 // confirmer une livraison (sortie du stock)
  ajusterStockProduits: ['dg', 'responsable_production'],                             // ajustement d'inventaire justifié
  gererComptes:       ['dg', 'developpeur', 'concepteur'],
  gererEntreprise:    ['developpeur'],                          // nom, logo, couleurs de l'entreprise
  maintenance:        ['developpeur', 'concepteur'],            // console technique
  gererPlateforme:    ['concepteur'],                           // créer et relier les entreprises clientes (concepteurs SEULEMENT)
};

/**
 * Montant maximum (FCFA) qu'un rôle peut valider seul pour une demande d'achat.
 * Au-dessus, la décision remonte au niveau supérieur. Valeurs d'exemple, à fixer avec SCCP.
 */
export const SEUILS_VALIDATION = {
  conducteur: 500_000,
  directeur_travaux: 2_000_000,
  directeur_technique: 5_000_000,
  daf: Infinity,
  dg: Infinity,
};

/** Paramètres de sécurité */
// 600 000 itérations : recommandation OWASP 2023 pour PBKDF2-SHA256 (audit A6). Les empreintes plus
// anciennes (100 000) restent valables : elles sont recalculées à 600 000 à la connexion suivante.
export const ITERATIONS_PBKDF2 = 600_000;
const MAX_ECHECS = 5;                           // tentatives avant blocage
const DUREE_BLOCAGE_MS = 5 * 60 * 1000;         // 5 minutes
const DELAI_INACTIVITE_MS = 30 * 60 * 1000;     // déconnexion automatique après 30 min
const DELAI_INACTIVITE_CONCEPTEUR_MS = 10 * 60 * 1000; // 10 min pour les concepteurs (comptes les plus sensibles)
/** Délai d'inactivité avant déconnexion, selon le compte */
const delaiInactivite = (u) => (u?.role === 'concepteur' ? DELAI_INACTIVITE_CONCEPTEUR_MS : DELAI_INACTIVITE_MS);
const DUREE_MAX_SANS_SERVEUR_MS = 72 * 3600 * 1000; // audit A6 : 72 h hors ligne au maximum
const MESSAGE_72H = 'Plus de 72 heures sans connexion au serveur : connectez-vous une fois avec du réseau pour continuer.';
const MESSAGE_ANTIROBOT = 'La vérification anti-robot de Cloudflare n\'a pas abouti. Vérifiez le réseau, rechargez la page puis réessayez.';
const MESSAGE_CONCEPTEUR_HORS_LIGNE = 'Ce compte se connecte uniquement en ligne (double authentification obligatoire). Vérifiez le réseau.';
const LONGUEUR_MIN_MDP = 10;

// La session est propre à chaque entreprise (une connexion à DEMO n'ouvre pas SCCP)
const cleSession = () => `btp_session_${codeCourant()}`;
let utilisateur = null; // utilisateur connecté (gardé en mémoire)

/* ------------------------------------------------------------------ */
/* Droits                                                              */
/* ------------------------------------------------------------------ */

/**
 * Vrai si l'utilisateur connecté doit encore saisir son code de double authentification
 * (comptes concepteurs). Le routeur affiche alors l'écran du code avant tout autre écran.
 */
export function doubleAuthRequise(u = utilisateur) {
  if (!u) return false;
  // Comptes techniques (concepteurs, maintenance) : toujours, et uniquement en ligne
  if (serveur.ROLES_DOUBLE_AUTH_OBLIGATOIRE.includes(u.role)) return !serveur.doubleAuthFaite();
  // Autres comptes : seulement s'ils l'ont activée (choix personnel dans « Mon compte »)
  return serveur.codeDemande();
}
/** Compte qui ne peut se connecter qu'en ligne (double authentification obligatoire) */
const enLigneObligatoire = (u) => serveur.ROLES_DOUBLE_AUTH_OBLIGATOIRE.includes(u?.role);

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

/** Seuil de validation d'achat de l'utilisateur (0 s'il ne valide pas) */
export function seuilValidation(u = utilisateur) {
  return u ? SEUILS_VALIDATION[u.role] || 0 : 0;
}

/** L'utilisateur peut-il valider cette demande (montant + appartenance au chantier) ? */
export function peutValiderMontant(montant, chantierId, u = utilisateur) {
  return peut('validerAchat', u) && montant <= seuilValidation(u) && estMembre(chantierId, u);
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

/* ------------------------------------------------------------------ */
/* Mots de passe                                                       */
/* ------------------------------------------------------------------ */

/** Convertit des octets en texte base64 et inversement */
const versBase64 = (octets) => btoa(String.fromCharCode(...new Uint8Array(octets)));
const depuisBase64 = (texte) => Uint8Array.from(atob(texte), (c) => c.charCodeAt(0));

/**
 * Calcule l'empreinte d'un mot de passe avec la Web Crypto API du navigateur.
 * (Nécessite HTTPS ou localhost : c'est le cas sur Firebase Hosting / GitHub Pages.)
 */
export async function empreinte(motDePasse, selBase64, iterations = ITERATIONS_PBKDF2) {
  const cle = await crypto.subtle.importKey('raw', new TextEncoder().encode(motDePasse), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: depuisBase64(selBase64), iterations }, cle, 256);
  return versBase64(bits);
}

/** Prépare l'objet "mdp" à enregistrer pour un nouveau mot de passe */
export async function preparerMotDePasse(motDePasse) {
  const sel = versBase64(crypto.getRandomValues(new Uint8Array(16)));
  return { algo: 'PBKDF2-SHA256', iterations: ITERATIONS_PBKDF2, sel, hash: await empreinte(motDePasse, sel) };
}

/** Comparaison en temps constant (évite de deviner l'empreinte caractère par caractère) */
function egal(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Vérifie qu'un nouveau mot de passe est assez solide.
 * Renvoie un message d'erreur, ou '' si tout va bien.
 */
export function verifierSolidite(mdp) {
  if (mdp.length < LONGUEUR_MIN_MDP) return `Au moins ${LONGUEUR_MIN_MDP} caractères.`;
  if (!/[a-z]/.test(mdp) || !/[A-Z]/.test(mdp)) return 'Mélangez minuscules et majuscules.';
  if (!/[0-9]/.test(mdp)) return 'Ajoutez au moins un chiffre.';
  if (!/[^A-Za-z0-9]/.test(mdp)) return 'Ajoutez au moins un symbole (@, #, !, ...).';
  return '';
}

/** Génère un mot de passe temporaire fort (création de compte, réinitialisation) */
export function motDePasseTemporaire(longueur = 12) {
  const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789@#%+=!?';
  const hasard = crypto.getRandomValues(new Uint32Array(longueur));
  let mdp = '';
  for (const n of hasard) mdp += alphabet[n % alphabet.length];
  // On s'assure que les règles de solidité sont respectées
  return verifierSolidite(mdp) ? motDePasseTemporaire(longueur) : mdp;
}

/* ------------------------------------------------------------------ */
/* Connexion / déconnexion                                             */
/* ------------------------------------------------------------------ */

/** Trace une tentative de connexion dans l'historique (utile pour la sécurité) */
async function tracerConnexion(u, reussite, identifiant) {
  await db.ecrire('journal', {
    id: nouvelId('jou'),
    date: new Date().toISOString(),
    utilisateurId: u?.id || 'inconnu',
    utilisateurNom: u?.nom || `Identifiant « ${identifiant} »`,
    action: reussite ? 'connexion' : 'echec_connexion',
    collection: 'utilisateurs',
    docId: u?.id || null,
    chantierId: null,
    description: reussite ? 'Connexion réussie' : 'Échec de connexion',
  });
}

/**
 * Connexion avec identifiant + mot de passe.
 * Renvoie l'utilisateur, ou lance une erreur avec un message clair.
 * NB : on ne dit pas si c'est l'identifiant OU le mot de passe qui est faux
 * (pour ne pas aider quelqu'un qui essaie de deviner).
 */
export async function connecter(identifiant, motDePasse) {
  const id = String(identifiant || '').trim().toLowerCase();
  const comptes = await db.toutLire('utilisateurs');
  let u = comptes.find((c) => c.identifiant === id);
  // Audit 0.20 (« message d'erreur unique ») : la MÊME phrase pour un identifiant inconnu, un mot de passe
  // faux ou un compte bloqué : un curieux ne peut pas savoir si un identifiant existe sur ce téléphone.
  const messageGenerique = `Identifiant ou mot de passe incorrect, ou trop d'essais (accès bloqué ${DUREE_BLOCAGE_MS / 60000} minutes après ${MAX_ECHECS} erreurs).`;

  // Compte inconnu sur CET appareil (nouveau téléphone, compte créé ailleurs) : on demande au serveur.
  // S'il accepte, le compte est recopié sur l'appareil pour fonctionner ensuite sans réseau.
  if (!u || !u.mdp) {
    const p = await serveur.connecter(id, motDePasse, codeCourant());
    if (p?.desactive) await compteDesactive();
    if (p?.antirobot) throw new Error(MESSAGE_ANTIROBOT);
    if (p && p.actif) {
      u = await copierCompteServeur(p, motDePasse);
    } else {
      await tracerConnexion(null, false, id);
      throw new Error(messageGenerique);
    }
  }
  if (u.bloqueJusqua && Date.now() < u.bloqueJusqua) {
    await tracerConnexion(u, false, id);
    throw new Error(messageGenerique);
  }

  let calcule = await empreinte(motDePasse, u.mdp.sel, u.mdp.iterations);
  // Mot de passe changé sur un AUTRE appareil : le serveur connaît le nouveau.
  if (!egal(calcule, u.mdp.hash)) {
    const p = await serveur.connecter(id, motDePasse, codeCourant());
    if (p?.desactive) await compteDesactive();
    if (p && p.actif) { u = await copierCompteServeur(p, motDePasse, u); calcule = u.mdp.hash; }
  }
  if (!egal(calcule, u.mdp.hash)) {
    const echecs = (u.tentativesEchouees || 0) + 1;
    const bloque = echecs >= MAX_ECHECS;
    await db.ecrire('utilisateurs', {
      ...u,
      tentativesEchouees: bloque ? 0 : echecs,
      bloqueJusqua: bloque ? Date.now() + DUREE_BLOCAGE_MS : null,
    });
    await tracerConnexion(u, false, id);
    throw new Error(messageGenerique);
  }
  // Compte désactivé : on ne le dit qu'à la personne qui connaît le bon mot de passe
  if (u.actif === false) throw new Error('Ce compte est désactivé. Contactez la direction.');

  // Concepteur : la connexion au serveur est OBLIGATOIRE (pas d'accès hors ligne à l'espace
  // concepteurs). Le code de double authentification est demandé à l'écran suivant.
  if (enLigneObligatoire(u) && !serveur.sessionOuverte()) {
    const p = await serveur.connecter(id, motDePasse, codeCourant());
    if (p?.antirobot) throw new Error(MESSAGE_ANTIROBOT);
    if (!p || !p.actif) { await tracerConnexion(u, false, id); throw new Error(MESSAGE_CONCEPTEUR_HORS_LIGNE); }
  }

  // Hors ligne depuis plus de 72 h : une connexion au serveur est exigée (audit A6).
  // (Seulement pour les comptes déjà connus du serveur : l'entreprise de démonstration reste utilisable hors ligne.)
  if (!serveur.sessionOuverte()) {
    const dernier = serveur.dernierContact(codeCourant());
    if (dernier && Date.now() - dernier > DUREE_MAX_SANS_SERVEUR_MS) {
      const p = await serveur.connecter(id, motDePasse, codeCourant());
      if (p?.desactive) await compteDesactive();
      if (p?.antirobot) throw new Error(MESSAGE_ANTIROBOT);
      if (!p) throw new Error(MESSAGE_72H);
    }
  }

  // Empreinte ancienne (100 000 itérations) : recalculée au niveau actuel, le mot de passe étant connu ici
  if ((u.mdp.iterations || 0) < ITERATIONS_PBKDF2) u = { ...u, mdp: await preparerMotDePasse(motDePasse) };

  // Succès : jeton de session aléatoire (empêche de "se connecter" en tapant juste un id)
  const jeton = versBase64(crypto.getRandomValues(new Uint8Array(24)));
  utilisateur = { ...u, tentativesEchouees: 0, bloqueJusqua: null, derniereConnexion: new Date().toISOString(), jetonSession: jeton };
  await db.ecrire('utilisateurs', utilisateur);
  // connexionMdp : départ des 7 jours pendant lesquels la connexion rapide (PIN, empreinte…) est permise
  localStorage.setItem(cleSession(), JSON.stringify({ id: u.id, jeton, derniereActivite: Date.now(), connexionMdp: Date.now() }));
  await tracerConnexion(u, true, id);
  // Session serveur (messagerie, comptes partagés), ouverte en arrière-plan pour ne pas
  // ralentir la connexion sur un réseau lent. Sans réseau, on continue sur l'appareil.
  // Si le serveur répond que le compte a été désactivé entre-temps : déconnexion et effacement.
  if (!serveur.estConnecte()) {
    serveur.connecter(id, motDePasse, codeCourant()).then(async (p) => {
      if (p?.desactive) { await compteDesactive().catch(() => {}); location.reload(); }
    });
  }
  return utilisateur;
}

/**
 * Recopie (ou met à jour) sur l'appareil un compte connu du serveur :
 * rôle, fonction, chantiers, et l'empreinte du mot de passe (calculée ici, jamais envoyée).
 */
async function copierCompteServeur(p, motDePasse, existant = null) {
  const u = {
    ...(existant || {}),
    id: p.local_id, identifiant: p.identifiant, nom: p.nom, fonction: p.fonction, role: p.role,
    chantiers: p.chantiers || [], actif: p.actif, doitChangerMdp: Boolean(p.doit_changer_mdp),
    mdp: await preparerMotDePasse(motDePasse),
  };
  await db.ecrire('utilisateurs', u);
  return u;
}

/**
 * Compte désactivé par la direction (audit A6) : les données de l'entreprise sont EFFACÉES de ce
 * téléphone (clé de chiffrement détruite puis base supprimée). Elles restent sur le serveur.
 */
async function compteDesactive() {
  utilisateur = null;
  localStorage.removeItem(cleSession());
  await serveur.deconnecter();
  await db.effacerDonneesLocales(codeCourant());
  throw new Error('Ce compte a été désactivé par la direction. Les données de l\'entreprise ont été effacées de cet appareil.');
}

/** Déconnexion : on oublie l'utilisateur et on invalide le jeton */
export async function deconnecter() {
  if (!utilisateur && verrouille) utilisateur = verrouille; // abandon d'une session verrouillée
  verrouille = null;
  if (utilisateur) {
    const u = await db.lire('utilisateurs', utilisateur.id);
    if (u) await db.ecrire('utilisateurs', { ...u, jetonSession: null });
  }
  utilisateur = null;
  localStorage.removeItem(cleSession());
  await serveur.deconnecter();
}

/**
 * Au démarrage : reprend la session précédente si elle est valide et récente.
 * (Permet de rouvrir l'application sans réseau sans se reconnecter.)
 */
export async function restaurerSession() {
  try {
    const session = JSON.parse(localStorage.getItem(cleSession()) || 'null');
    if (!session) return null;
    const u = await db.lire('utilisateurs', session.id);
    const authentique = u && u.actif !== false && u.jetonSession && egal(u.jetonSession, session.jeton || '');
    // Connexion rapide (v0.12) : au lieu de déconnecter, l'application reste VERROUILLÉE
    // (PIN, empreinte ou code demandés) si la méthode est active et le mot de passe récent
    if (authentique && verrouillagePossible(u, session)
        && (session.verrouille || Date.now() - session.derniereActivite >= delaiInactivite(u))) {
      localStorage.setItem(cleSession(), JSON.stringify({ ...session, verrouille: true }));
      verrouille = u;
      return null;
    }
    const valide = authentique && !session.verrouille && Date.now() - session.derniereActivite < delaiInactivite(u);
    if (!valide) { localStorage.removeItem(cleSession()); if (authentique) await serveur.deconnecter(); return null; }
    const p = await serveur.restaurer(codeCourant()); // session serveur gardée sur l'appareil (si réseau)
    if (p?.desactive) { await compteDesactive().catch(() => {}); return null; }
    // Session fermée par le serveur (expirée, déconnexion « partout ») : mot de passe obligatoire (v0.20)
    if (p?.expiree) { localStorage.removeItem(cleSession()); await serveur.deconnecter(); return null; }
    const dernier = serveur.dernierContact(codeCourant());
    if (!p && dernier && Date.now() - dernier > DUREE_MAX_SANS_SERVEUR_MS) { localStorage.removeItem(cleSession()); return null; }
    // Concepteur : sans session serveur valide, pas de reprise (nouvelle connexion en ligne obligatoire)
    if (enLigneObligatoire(u) && !p) { localStorage.removeItem(cleSession()); await serveur.deconnecter(); return null; }
    utilisateur = u;
    return u;
  } catch {
    localStorage.removeItem(cleSession());
    return null;
  }
}

/** Recharge l'utilisateur connecté depuis la base (après modification de son profil) */
export async function rechargerUtilisateur() {
  if (utilisateur) utilisateur = await db.lire('utilisateurs', utilisateur.id);
  return utilisateur;
}

/**
 * Change le mot de passe de l'utilisateur connecté.
 * Exige l'ancien mot de passe (sauf changement forcé juste après une connexion).
 */
export async function changerMotDePasse(ancien, nouveau, { force = false } = {}) {
  const u = await db.lire('utilisateurs', utilisateur.id);
  // Le changement "forcé" (sans l'ancien mot de passe) n'est permis QUE si le
  // mot de passe actuel est temporaire (doitChangerMdp)
  if (!force || !u.doitChangerMdp) {
    const calcule = await empreinte(ancien, u.mdp.sel, u.mdp.iterations);
    if (!egal(calcule, u.mdp.hash)) throw new Error('Mot de passe actuel incorrect.');
  }
  const probleme = verifierSolidite(nouveau);
  if (probleme) throw new Error(probleme);
  utilisateur = { ...u, mdp: await preparerMotDePasse(nouveau), doitChangerMdp: false, mdpModifieLe: new Date().toISOString() };
  await db.ecrire('utilisateurs', utilisateur);
  // Le nouveau mot de passe est aussi enregistré sur le serveur (s'il est joignable)
  return serveur.changerMotDePasse(nouveau);
}

/**
 * « Mot de passe oublié ? » (démonstration seulement) : nouveau mot de passe avec le CODE DE SECOURS.
 * Le serveur vérifie le code et change le mot de passe ; ensuite seulement, le compte gardé sur cet
 * appareil est mis à jour (l'ancien mot de passe n'y marche plus, le blocage après 5 erreurs est levé).
 */
export async function reinitialiserAvecCodeSecours(identifiant, codeSecours, nouveau) {
  const id = String(identifiant || '').trim().toLowerCase();
  const code = String(codeSecours || '').replace(/\D/g, '');
  if (!id) throw new Error('Saisissez votre identifiant.');
  if (code.length !== 8) throw new Error('Le code de secours contient 8 chiffres.');
  const probleme = verifierSolidite(nouveau);
  if (probleme) throw new Error(probleme);
  await serveur.motDePasseOublie(id, code, nouveau);
  const u = (await db.toutLire('utilisateurs')).find((c) => c.identifiant === id);
  if (u) {
    await db.ecrire('utilisateurs', {
      ...u, mdp: await preparerMotDePasse(nouveau), doitChangerMdp: false, jetonSession: null,
      tentativesEchouees: 0, bloqueJusqua: null, mdpModifieLe: new Date().toISOString(),
    });
  }
}

/**
 * Surveille l'activité (toucher, clavier). Sans activité pendant
 * DELAI_INACTIVITE_MS, on déconnecte et on appelle surExpiration().
 */
export function surveillerInactivite(surExpiration) {
  const noterActivite = () => {
    if (!utilisateur) return;
    const session = JSON.parse(localStorage.getItem(cleSession()) || 'null');
    if (session) localStorage.setItem(cleSession(), JSON.stringify({ ...session, derniereActivite: Date.now() }));
  };
  ['click', 'keydown', 'touchstart'].forEach((evt) => document.addEventListener(evt, noterActivite, { passive: true }));

  // Vérification toutes les minutes
  setInterval(async () => {
    const session = JSON.parse(localStorage.getItem(cleSession()) || 'null');
    if (utilisateur && session && Date.now() - session.derniereActivite > delaiInactivite(utilisateur)) {
      // Méthode rapide choisie : verrouillage (PIN, empreinte…) ; sinon déconnexion complète
      const verrouillee = verrouiller();
      if (!verrouillee) await deconnecter();
      surExpiration(verrouillee);
    }
  }, 30 * 1000);
}

/* ============================================================================================
 * Connexion rapide : verrouillage et déverrouillage (v0.12, voir deverrouillage.js)
 * ============================================================================================ */

let verrouille = null; // compte dont la session est verrouillée (en attente du PIN, de l'empreinte…)

/** Verrouillage permis : méthode rapide active et dernière connexion par mot de passe de moins de 7 jours */
function verrouillagePossible(u, session) {
  return Boolean(deverrouillage.methodeActive(u)) && session?.connexionMdp
    && Date.now() - session.connexionMdp < deverrouillage.VALIDITE_MS;
}

/** Compte verrouillé sur cet appareil (affiché sur l'écran de déverrouillage), ou null */
export const compteVerrouille = () => verrouille;

/**
 * Verrouille l'application (inactivité, ou bouton « Verrouiller maintenant ») si la personne a
 * choisi une méthode rapide. Renvoie false si ce n'est pas possible (il faut alors déconnecter).
 * Les données et la session serveur restent sur l'appareil ; plus rien n'est affiché.
 */
export function verrouiller() {
  const session = JSON.parse(localStorage.getItem(cleSession()) || 'null');
  if (!utilisateur || !session || !verrouillagePossible(utilisateur, session)) return false;
  localStorage.setItem(cleSession(), JSON.stringify({ ...session, verrouille: true }));
  verrouille = utilisateur;
  utilisateur = null;
  serveur.suspendre(); // messagerie, appels et temps réel arrêtés jusqu'au déverrouillage
  return true;
}

/**
 * Déverrouille avec la méthode choisie. valeur = le PIN ou le code à 6 chiffres (rien pour l'empreinte).
 * Renvoie l'utilisateur, ou lance une erreur lisible. Si la méthode est épuisée (trop d'erreurs),
 * la session est abandonnée : le mot de passe devient obligatoire.
 */
export async function deverrouiller(valeur = '') {
  const u = verrouille;
  if (!u) throw new Error('Aucune session à déverrouiller.');
  const methode = deverrouillage.methodeActive(u);
  let p;
  try {
    if (methode === 'pin') await deverrouillage.verifierPin(u.id, valeur);
    else if (methode === 'biometrie') await deverrouillage.verifierBiometrie(u.id);
    else if (methode === 'code') {
      // Code de l'application d'authentification : vérifié par le SERVEUR (réseau nécessaire)
      if (!navigator.onLine) throw new Error('Sans réseau, le code ne peut pas être vérifié : utilisez le mot de passe.');
      p = await serveur.restaurer(codeCourant());
      if (!p || p.desactive || p.expiree) throw new Error('Session expirée sur le serveur : connectez-vous avec le mot de passe.');
      const facteur = await serveur.facteurConfigure();
      if (!facteur) throw new Error('Double authentification désactivée : connectez-vous avec le mot de passe.');
      await serveur.verifierCode(facteur.id, valeur);
    } else throw new Error('Aucune méthode rapide : connectez-vous avec le mot de passe.');
  } catch (err) {
    await tracerConnexion(u, false, u.identifiant);
    if (err.epuise) await deconnecter();
    throw err;
  }
  // Même règles qu'à la reprise d'une session : compte désactivé, 72 h sans serveur
  if (p === undefined) p = await serveur.restaurer(codeCourant());
  if (p?.desactive) { await compteDesactive().catch(() => {}); throw new Error('Ce compte est désactivé. Contactez la direction.'); }
  if (p?.expiree) { await deconnecter(); throw new Error('Session expirée sur le serveur : connectez-vous avec le mot de passe.'); }
  const dernier = serveur.dernierContact(codeCourant());
  if (!p && dernier && Date.now() - dernier > DUREE_MAX_SANS_SERVEUR_MS) { await deconnecter(); throw new Error(MESSAGE_72H); }
  const session = JSON.parse(localStorage.getItem(cleSession()) || 'null');
  localStorage.setItem(cleSession(), JSON.stringify({ ...session, verrouille: false, derniereActivite: Date.now() }));
  utilisateur = await db.lire('utilisateurs', u.id) || u;
  verrouille = null;
  await tracerConnexion(utilisateur, true, u.identifiant);
  return utilisateur;
}

/** Vérifie le mot de passe de la personne connectée (avant d'activer une méthode rapide) */
export async function verifierMotDePasse(motDePasse) {
  const u = utilisateur && await db.lire('utilisateurs', utilisateur.id);
  if (!u?.mdp) return false;
  return egal(await empreinte(motDePasse, u.mdp.sel, u.mdp.iterations), u.mdp.hash);
}

/**
 * Profil relu sur le serveur (v0.15) : le compte local prend le rôle, la fonction et les chantiers
 * décidés par la direction (ce sont eux qui décident de ce que les écrans montrent).
 * Renvoie true si quelque chose a changé.
 */
export async function appliquerProfilServeur(p) {
  if (!utilisateur || !p || p.local_id !== utilisateur.id) return false;
  const chantiers = [...(p.chantiers || [])].sort();
  const change = p.role !== utilisateur.role || (p.fonction || '') !== (utilisateur.fonction || '')
    || p.nom !== utilisateur.nom || JSON.stringify(chantiers) !== JSON.stringify([...(utilisateur.chantiers || [])].sort());
  if (!change) return false;
  const u = await db.lire('utilisateurs', utilisateur.id) || utilisateur;
  utilisateur = { ...u, role: p.role, fonction: p.fonction, nom: p.nom, chantiers: p.chantiers || [] };
  await db.ecrire('utilisateurs', utilisateur);
  return true;
}

/** Poste affiché d'une personne : sa fonction, sinon le libellé de son rôle (v0.15) */
export const posteDe = (u) => (u ? (u.fonction || ROLES[u.role]?.libelle || '') : '');

/**
 * Auteur enregistré DANS le document (rapport, signalement...) au moment de la saisie (v0.15) :
 * son nom et son poste restent lisibles sur tous les téléphones, même ceux qui n'ont pas la
 * liste des comptes, et même si la personne change de poste plus tard.
 */
export function signature(u = utilisateur) {
  return { auteurId: u?.id, auteurNom: u?.nom || '', auteurPoste: posteDe(u) };
}

/** « Nom — Poste » de l'auteur d'un document (anciens documents : retrouvé dans les comptes) */
export function auteurDe(doc, utilisateurs = [], champ = 'auteurId') {
  const u = utilisateurs.find((x) => x.id === doc?.[champ]);
  if (champ !== 'auteurId') return { nom: u?.nom || '—', poste: posteDe(u) };
  return { nom: doc?.auteurNom || u?.nom || '—', poste: doc?.auteurPoste || posteDe(u) };
}
