/**
 * entreprises-clientes.js — Gestion des entreprises clientes (ESPACE CONCEPTEURS uniquement).
 *
 * Les concepteurs de Build Tracking Pro fonctionnent indépendamment de leurs clients :
 * eux seuls créent les entreprises, les relient à leur maison mère (filiales),
 * les suspendent ou les réactivent. Une entreprise cliente (y compris DEMO) ne peut pas le faire.
 *
 * Tout passe par le SERVEUR (fonction "gerer-comptes"), qui vérifie lui-même que la
 * personne est un concepteur : un bouton caché dans l'application ne suffirait pas.
 */

import { sb, gererComptes, estConnecte } from './serveur.js';
import { motDePasseTemporaire, utilisateurCourant, empreinte } from './auth.js';
import { normaliserCode, codeValide } from './plateforme.js';

const exigerServeur = () => {
  if (!estConnecte()) throw new Error('Connexion au serveur nécessaire pour gérer les entreprises clientes.');
};

/** Toutes les entreprises avec leurs chiffres (comptes, messages, dernière activité) */
export async function listerEntreprises() {
  exigerServeur();
  const { data, error } = await sb().rpc('stats_entreprises');
  if (error) throw new Error('Lecture des entreprises impossible.');
  return data || [];
}

/**
 * Crée une entreprise cliente. Renvoie { code, identifiant, motDePasse } du Directeur général :
 * à transmettre en main propre (affiché une seule fois, à changer à la première connexion).
 *   parentCode : code de la maison mère si c'est une filiale (facultatif)
 *   motDePasseConcepteur : redemandé pour créer l'accès "maintenance" des concepteurs dans l'entreprise
 */
export async function creerEntrepriseCliente({ code, raisonSociale, sigle, parentCode, motDePasseConcepteur }) {
  exigerServeur();
  const c = normaliserCode(code);
  if (!codeValide(c)) throw new Error('Code : 3 à 20 caractères (lettres, chiffres, tirets).');
  const moi = utilisateurCourant();
  if (moi?.mdp && (await empreinte(motDePasseConcepteur || '', moi.mdp.sel, moi.mdp.iterations)) !== moi.mdp.hash) {
    throw new Error('Votre mot de passe de concepteur est incorrect.');
  }
  const mdpDg = motDePasseTemporaire();
  await gererComptes('creer_entreprise', {
    entreprise: { code: c, raisonSociale: raisonSociale.trim(), sigle: sigle.trim(), parentCode: parentCode || null },
    motDePasseDg: mdpDg,
    motDePasseMaintenance: motDePasseConcepteur,
  });
  return { code: c, identifiant: 'dg', motDePasse: mdpDg };
}

/** Relie une entreprise à sa maison mère (parentCode vide = retirer le lien) */
export async function lierFiliale(code, parentCode) {
  exigerServeur();
  await gererComptes('lier_filiale', { code, parentCode: parentCode || null });
}

/** Suspend (actif = false) ou réactive une entreprise cliente */
export async function activerEntreprise(code, actif) {
  exigerServeur();
  await gererComptes('activer_entreprise', { code, actif });
}

/** Nouveau mot de passe temporaire pour le Directeur général d'une entreprise (support) */
export async function reinitialiserDg(code) {
  exigerServeur();
  const motDePasse = motDePasseTemporaire();
  await gererComptes('reinit_dg', { code, motDePasse });
  return motDePasse;
}

/* ------------------------------------------------------------------ */
/* Sécurité de l'espace concepteurs (v0.7)                             */
/* ------------------------------------------------------------------ */

/** Les comptes concepteurs (pour la réinitialisation de la double authentification) */
export async function listerConcepteurs() {
  exigerServeur();
  const { data, error } = await sb().from('profils').select('local_id, identifiant, nom, actif').eq('role', 'concepteur').order('identifiant');
  if (error) throw new Error('Lecture des concepteurs impossible.');
  return data || [];
}

/**
 * Téléphone perdu ou changé : supprime la double authentification d'un AUTRE concepteur.
 * À sa prochaine connexion, il scannera un nouveau QR code. L'action est inscrite au journal.
 */
export async function reinitialiserDoubleAuth(localId) {
  exigerServeur();
  await gererComptes('reinit_mfa', { local_id: localId });
}
