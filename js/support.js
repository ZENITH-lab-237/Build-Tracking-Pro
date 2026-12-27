/**
 * support.js — Accès support des concepteurs, journal d'audit du serveur, conservation des messages.
 * (Corrections de l'audit de sécurité, version 0.8.)
 *
 * ACCÈS SUPPORT (remplace les anciens comptes « maintenance » qui partageaient le mot de passe
 * des concepteurs, faille A1 de l'audit) :
 *   1. un concepteur DEMANDE l'accès à une entreprise, avec un motif et une durée (1 à 72 h) ;
 *   2. le Directeur général de l'entreprise l'ACCORDE ou le refuse (écran « Comptes ») ;
 *   3. pendant la durée accordée, le concepteur voit les comptes de l'entreprise et peut
 *      redonner un mot de passe temporaire à un employé ;
 *   4. le DG peut retirer l'accès à tout moment. Tout est inscrit au journal d'audit.
 * Les contrôles sont faits par le SERVEUR (fonctions SQL et fonction "gerer-comptes").
 */

import { sb, estConnecte, gererComptes } from './serveur.js';
import { motDePasseTemporaire } from './auth.js';

const exigerServeur = () => { if (!estConnecte()) throw new Error('Connexion au serveur nécessaire.'); };
/** Message lisible à partir d'une erreur du serveur */
const lisible = (error, defaut) => new Error(error?.code === 'P0001' || error?.code === '42501' ? error.message : defaut);

/* ---------------- Accès support ---------------- */

/** Demandes et accès (le concepteur voit les siens, le DG ceux de son entreprise) */
export async function listerAcces({ entreprise } = {}) {
  exigerServeur();
  let requete = sb().from('acces_support').select('*').order('demande_le', { ascending: false }).limit(50);
  if (entreprise) requete = requete.eq('entreprise_code', entreprise);
  const { data, error } = await requete;
  if (error) throw new Error('Lecture des accès support impossible.');
  return (data || []).map((a) => ({ ...a, actif: a.statut === 'accorde' && new Date(a.expire_le) > new Date() }));
}

/** Concepteur : demander l'accès support à une entreprise cliente */
export async function demanderAcces(code, motif, heures) {
  exigerServeur();
  const { error } = await sb().rpc('demander_acces_support', { p_code: code, p_motif: motif, p_heures: heures });
  if (error) throw lisible(error, 'Demande impossible.');
}

/** DG : accorder (true) ou refuser (false) une demande */
export async function deciderAcces(id, accorde) {
  exigerServeur();
  const { error } = await sb().rpc('decider_acces_support', { p_id: id, p_accorde: accorde });
  if (error) throw lisible(error, 'Décision impossible.');
}

/** DG ou concepteur : mettre fin à un accès (ou annuler une demande) */
export async function retirerAcces(id) {
  exigerServeur();
  const { error } = await sb().rpc('retirer_acces_support', { p_id: id });
  if (error) throw lisible(error, 'Retrait impossible.');
}

/** Concepteur avec accès en cours : les comptes de l'entreprise (lecture seule) */
export async function comptesEntreprise(code) {
  exigerServeur();
  const { data, error } = await sb().from('profils').select('local_id, identifiant, nom, fonction, role, actif, doit_changer_mdp')
    .eq('entreprise_code', code).order('nom');
  if (error) throw new Error('Lecture des comptes impossible.');
  return data || [];
}

/** Concepteur avec accès en cours : mot de passe temporaire pour un employé (renvoie le mot de passe) */
export async function reinitialiserParSupport(code, localId) {
  const motDePasse = motDePasseTemporaire();
  await gererComptes('support_reinit_mdp', { code, local_id: localId, motDePasse });
  return motDePasse;
}

/* ---------------- Journal d'audit du serveur ---------------- */

/** Dernières actions enregistrées par le serveur (DG et DAF : leur entreprise ; concepteurs : tout) */
export async function journalAudit(limite = 100) {
  exigerServeur();
  const { data, error } = await sb().from('journal_audit').select('*').order('date', { ascending: false }).limit(limite);
  if (error) throw new Error('Journal du serveur illisible.');
  return data || [];
}

/** Libellés lisibles des actions du journal d'audit */
export const LIBELLES_AUDIT = {
  'compte.creation': 'Compte créé',
  'compte.modification': 'Compte modifié',
  'compte.reinit_mdp': 'Mot de passe réinitialisé',
  'compte.mdp_oublie': 'Mot de passe changé avec le code de secours',
  'support.reinit_mdp': 'Mot de passe réinitialisé par le support',
  'acces_support.demande': 'Accès support demandé',
  'acces_support.accorde': 'Accès support accordé',
  'acces_support.refuse': 'Accès support refusé',
  'acces_support.retire': 'Accès support retiré',
  'messagerie.purge': 'Anciens messages supprimés',
  'entreprise.creation': 'Entreprise créée',
  'entreprise.lien_filiale': 'Lien de filiale modifié',
  'entreprise.suspension': 'Entreprise suspendue',
  'entreprise.reactivation': 'Entreprise réactivée',
  'entreprise.reinit_dg': 'Nouvel accès du DG',
  'profils.update': 'Profil modifié',
  'profils.insert': 'Profil créé',
  'entreprises.update': 'Entreprise modifiée',
};

/* ---------------- Conservation des messages ---------------- */

/** DG : supprime les messages (et leurs fichiers) plus anciens que N mois. Renvoie les nombres supprimés */
export async function purgerMessagerie(mois) {
  return gererComptes('purger_messagerie', { mois });
}
