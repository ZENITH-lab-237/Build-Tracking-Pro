/**
 * entreprises-clientes.js — Création d'une nouvelle entreprise cliente (réservé au vendeur).
 *
 * Quand Build Tracking Pro est vendu à une nouvelle entreprise, le compte de maintenance :
 *   1. choisit un CODE entreprise (ex. "SCCP") et saisit son nom ;
 *   2. l'application crée une base vide pour cette entreprise, avec :
 *        - son profil (nom, sigle) — logo et couleur se règlent ensuite dans « Entreprise » ;
 *        - un compte Directeur général (identifiant "dg") avec un mot de passe TEMPORAIRE ;
 *        - une copie du compte de maintenance (même identifiant et mot de passe), pour le support ;
 *        - le catalogue d'articles de départ ;
 *   3. le Directeur général se connecte, change son mot de passe et crée les comptes de son équipe.
 */

import * as db from './db.js';
import * as plateforme from './plateforme.js';
import { preparerMotDePasse, motDePasseTemporaire, utilisateurCourant, empreinte } from './auth.js';
import * as serveur from './serveur.js';
import { ENTREPRISE_DEFAUT, articles } from './seed.js';

/**
 * Crée l'entreprise. Renvoie { code, identifiant, motDePasse } du Directeur général,
 * à transmettre en main propre (le mot de passe n'est affiché qu'une fois).
 */
export async function creerEntrepriseCliente({ code, raisonSociale, sigle, ville, motDePasseMaintenance }) {
  const c = plateforme.normaliserCode(code);
  if (!plateforme.codeValide(c)) throw new Error('Code : 3 à 20 caractères (lettres, chiffres, tirets).');
  if ((await plateforme.listerEntreprises()).some((e) => e.code === c)) throw new Error(`Le code « ${c} » existe déjà.`);
  // Le mot de passe de maintenance est redemandé : il sert à créer le même accès dans la nouvelle entreprise
  const dev = utilisateurCourant();
  if (dev?.mdp && (await empreinte(motDePasseMaintenance || '', dev.mdp.sel, dev.mdp.iterations)) !== dev.mdp.hash) {
    throw new Error('Mot de passe de maintenance incorrect.');
  }

  const maintenant = new Date().toISOString();
  const createur = utilisateurCourant();
  const commun = { creeLe: maintenant, creePar: createur?.id || 'systeme', modifieLe: maintenant, modifiePar: createur?.id || 'systeme' };
  const mdpDg = motDePasseTemporaire();

  const comptes = [{
    id: 'u_dg', identifiant: 'dg', nom: 'Directeur général', fonction: 'Directeur général', role: 'dg',
    chantiers: [], actif: true, doitChangerMdp: true, mdp: await preparerMotDePasse(mdpDg), ...commun,
  }];
  // Copie du compte de maintenance du vendeur (sans sa session en cours)
  if (createur?.role === 'developpeur') {
    const { jetonSession, derniereConnexion, tentativesEchouees, bloqueJusqua, ...dev } = createur;
    comptes.push({ ...dev, ...commun });
  }

  // Sur le serveur : l'entreprise, le compte du DG et l'accès de maintenance (le code marchera sur tous les téléphones)
  let surServeur = false;
  let avertissement = '';
  if (serveur.estConnecte()) {
    try {
      await serveur.gererComptes('creer_entreprise', { entreprise: { code: c, raisonSociale, sigle }, motDePasseDg: mdpDg, motDePasseMaintenance });
      surServeur = true;
    } catch (err) {
      if (/existe déjà/.test(err.message)) throw err;
      avertissement = err.message;
    }
  } else {
    avertissement = 'Serveur injoignable : l\'entreprise n\'existe que sur cet appareil.';
  }

  await db.initialiserBase(c, {
    parametres: [{ ...ENTREPRISE_DEFAUT, raisonSociale, sigle, ville: ville || ENTREPRISE_DEFAUT.ville, slogan: '', adresse: '', telephone: '', email: '', logo: '', ...commun }],
    utilisateurs: comptes,
    articles: articles.map((a) => ({ ...a, ...commun })),
    journal: [{ id: `jou_creation_${Date.now()}`, date: maintenant, utilisateurId: createur?.id || 'systeme', utilisateurNom: createur?.nom || 'Système',
      action: 'creation', collection: 'parametres', docId: 'entreprise', chantierId: null, description: `Entreprise cliente créée : ${raisonSociale} (${c})` }],
  });
  await plateforme.enregistrerEntreprise({ code: c, raisonSociale, sigle, actif: true, demo: false, creeLe: maintenant });
  return { code: c, identifiant: 'dg', motDePasse: mdpDg, surServeur, avertissement };
}
