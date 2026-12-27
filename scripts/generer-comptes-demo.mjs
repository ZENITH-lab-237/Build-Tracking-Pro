/**
 * scripts/generer-comptes-demo.mjs — Génère les comptes de démonstration.
 *
 * Utilisation (Node.js 18 ou plus) :
 *     node scripts/generer-comptes-demo.mjs
 *
 * Ce script :
 *   1. tire au sort un mot de passe FORT pour chaque compte ;
 *   2. calcule son "empreinte" (hachage PBKDF2-SHA256, 600 000 itérations, sel aléatoire) ;
 *   3. écrit js/comptes-demo.js  -> contient SEULEMENT les empreintes (peut être publié) ;
 *   4. écrit prive/identifiants-demo.json -> contient les mots de passe EN CLAIR.
 *      Le dossier prive/ est exclu de Git (.gitignore) : ne jamais le publier.
 *
 * Relancer ce script change TOUS les mots de passe (les anciens ne marchent plus
 * après réinitialisation des données de démo dans l'application).
 *
 * Option --ajouter : garde les comptes et mots de passe existants et crée SEULEMENT les comptes
 * nouveaux de la liste (ex. commercial et responsable de production, version 0.18).
 */

import { randomBytes, randomInt, pbkdf2Sync } from 'node:crypto';
import { writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';

// Même niveau que js/auth.js (ITERATIONS_PBKDF2) : ces empreintes sont publiées avec l'application
const ITERATIONS = 600_000;

/**
 * Comptes de toutes les fonctions de l'entreprise (personnes FICTIVES).
 * chantiers : liste des chantiers dont la personne est membre
 * (les rôles "qui voient tout" ont une liste vide).
 */
const COMPTES = [
  { id: 'u_dg',    identifiant: 'dg',               nom: 'Jean-Marc Ekotto',  fonction: 'Directeur général',                   role: 'dg',                 chantiers: [] },
  { id: 'u_daf',   identifiant: 'daf',              nom: 'Solange Mbida',     fonction: 'Directrice administrative et financière', role: 'daf',             chantiers: [] },
  { id: 'u_cpt',   identifiant: 'comptable',        nom: 'Mireille Ngo Bassa', fonction: 'Comptable',                          role: 'comptable',          chantiers: [] },
  { id: 'u_sec',   identifiant: 'secretariat',      nom: 'Brigitte Essomba',  fonction: 'Secrétaire de direction',             role: 'secretaire',         chantiers: [] },
  { id: 'u_dtech', identifiant: 'dtechnique',       nom: 'Ing. Bertrand Nana', fonction: 'Directeur technique',                role: 'directeur_technique', chantiers: [] },
  { id: 'u_dt',    identifiant: 'dtravaux',         nom: 'Samuel Tchoua',     fonction: 'Directeur des travaux',               role: 'directeur_travaux',  chantiers: [] },
  { id: 'u_cdt1',  identifiant: 'conducteur.fotso', nom: 'Arnaud Fotso',      fonction: 'Conducteur de travaux',               role: 'conducteur',         chantiers: ['ch_1', 'ch_2'] },
  { id: 'u_cdt2',  identifiant: 'conducteur.abena', nom: 'Clarisse Abena',    fonction: 'Conductrice de travaux',              role: 'conducteur',         chantiers: ['ch_3'] },
  { id: 'u_chf1',  identifiant: 'chef.nkoulou',     nom: 'Paul Nkoulou',      fonction: 'Chef de chantier',                    role: 'chef_chantier',      chantiers: ['ch_1'] },
  { id: 'u_chf2',  identifiant: 'chef.bello',       nom: 'Aminatou Bello',    fonction: 'Cheffe de chantier',                  role: 'chef_chantier',      chantiers: ['ch_2'] },
  { id: 'u_chf3',  identifiant: 'chef.manga',       nom: 'Hervé Manga',       fonction: 'Chef de chantier',                    role: 'chef_chantier',      chantiers: ['ch_3'] },
  { id: 'u_ach',   identifiant: 'achats',           nom: 'Rodrigue Kamga',    fonction: 'Responsable des achats',              role: 'responsable_achats', chantiers: [] },
  { id: 'u_mag',   identifiant: 'magasin',          nom: 'Thierry Owona',     fonction: 'Magasinier',                          role: 'magasinier',         chantiers: ['ch_1', 'ch_2', 'ch_3'] },
  { id: 'u_mat',   identifiant: 'materiel',         nom: 'Ibrahim Moussa',    fonction: 'Responsable du matériel',             role: 'responsable_materiel', chantiers: ['ch_1', 'ch_2', 'ch_3'] },
  // Ventes des produits de l'entreprise (v0.18)
  { id: 'u_com',   identifiant: 'commercial',       nom: 'Nadège Fouda',      fonction: 'Commerciale',                         role: 'commercial',         chantiers: [] },
  { id: 'u_prod',  identifiant: 'production',       nom: 'Didier Eyenga',     fonction: 'Responsable de production (préfabrication)', role: 'responsable_production', chantiers: [] },
  { id: 'u_qhse',  identifiant: 'qhse',             nom: 'Estelle Njoya',     fonction: 'Responsable QHSE',                    role: 'qhse',               chantiers: [] },
  // Équipes de chantier : accès très limité (leur chantier, rapports, signalements ; aucun montant)
  { id: 'u_eq1',   identifiant: 'equipe.mvondo',    nom: 'Luc Mvondo',        fonction: 'Chef d\'équipe maçons',               role: 'equipe',             chantiers: ['ch_1'] },
  { id: 'u_eq2',   identifiant: 'equipe.atangana',  nom: 'Serge Atangana',    fonction: 'Ferrailleur',                         role: 'equipe',             chantiers: ['ch_1'] },
  { id: 'u_eq3',   identifiant: 'equipe.tabi',      nom: 'Odile Tabi',        fonction: 'Électricienne',                       role: 'equipe',             chantiers: ['ch_2'] },
  { id: 'u_eq4',   identifiant: 'equipe.ndongo',    nom: 'Martin Ndongo',     fonction: 'Ouvrier journalier',                  role: 'equipe',             chantiers: ['ch_3'] },
  // Compte privé de maintenance : réservé aux développeurs (pas d'accès aux chiffres sensibles)
  { id: 'u_dev',   identifiant: 'dev.maintenance',  nom: 'Équipe technique',  fonction: 'Maintenance et développement',        role: 'developpeur',        chantiers: [], groupes: 3 },
];

/**
 * Mot de passe FACILE À TAPER et pourtant fort, ex. « Kobadu-timevo-47 » : des syllabes tirées au sort,
 * une seule majuscule (au début), des tirets et deux chiffres. Pas de caractère ambigu (0/O, 1/l/I) ni
 * de symbole difficile à trouver sur un téléphone. Avec 2 groupes : 60^6 x 64, soit plus de 41 bits,
 * et l'empreinte publiée demande 600 000 calculs par essai.
 */
const SYLLABES = [...'bdfgkmnprstv'].flatMap((c) => [...'aeiou'].map((v) => c + v));
const A_EVITER = /kaka|pipi|popo|kuku|bite|pute|puta|nike|nega|nego|nigo|sida|gode|pede|fuku|kona|kone/;
function motDePasse(groupes = 2) {
  const groupe = () => Array.from({ length: 3 }, () => SYLLABES[randomInt(SYLLABES.length)]).join('');
  const mots = Array.from({ length: groupes }, groupe);
  if (A_EVITER.test(mots.join('')) || new Set(mots).size !== groupes) return motDePasse(groupes);
  const texte = mots.join('-');
  return `${texte[0].toUpperCase()}${texte.slice(1)}-${randomInt(2, 10)}${randomInt(2, 10)}`;
}

const ajouter = process.argv.includes('--ajouter');
let publics = [];
let prives = [];
if (ajouter && existsSync('prive/identifiants-demo.json')) {
  const texte = readFileSync('js/comptes-demo.js', 'utf8');
  publics = JSON.parse(texte.slice(texte.indexOf('['), texte.lastIndexOf(']') + 1));
  prives = JSON.parse(readFileSync('prive/identifiants-demo.json', 'utf8')).comptes;
}
const existants = new Set(publics.map((c) => c.id));
for (const { groupes, ...compte } of COMPTES) {
  if (existants.has(compte.id)) continue;
  const mdp = motDePasse(groupes || 2);
  const sel = randomBytes(16);
  const hash = pbkdf2Sync(mdp, sel, ITERATIONS, 32, 'sha256');
  publics.push({
    ...compte, actif: true, doitChangerMdp: false,
    mdp: { algo: 'PBKDF2-SHA256', iterations: ITERATIONS, sel: sel.toString('base64'), hash: hash.toString('base64') },
  });
  prives.push({ identifiant: compte.identifiant, motDePasse: mdp, nom: compte.nom, fonction: compte.fonction, role: compte.role });
}

const entete = `/**
 * comptes-demo.js — FICHIER GÉNÉRÉ par scripts/generer-comptes-demo.mjs (ne pas modifier à la main).
 *
 * Comptes de démonstration (personnes FICTIVES). Ce fichier ne contient PAS les mots de passe :
 * seulement leur empreinte (hachage PBKDF2 + sel). Les mots de passe en clair sont dans
 * prive/identifiants-demo.json, qui n'est jamais publié.
 */
`;
writeFileSync('js/comptes-demo.js', `${entete}\nexport const COMPTES_DEMO = ${JSON.stringify(publics, null, 2)};\n`);
mkdirSync('prive', { recursive: true });
// Le code de secours (scripts/generer-code-secours.mjs) est gardé : il ne dépend pas des mots de passe
const avant = existsSync('prive/identifiants-demo.json') ? JSON.parse(readFileSync('prive/identifiants-demo.json', 'utf8')) : {};
writeFileSync('prive/identifiants-demo.json', JSON.stringify({ ...avant, genereLe: new Date().toISOString(), comptes: prives }, null, 2));
console.log(`${publics.length} comptes générés.`);
