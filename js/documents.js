/**
 * documents.js — Gestionnaire de fichiers de l'entreprise (version 0.17).
 *
 * Dossiers et fichiers (contrats, plans, PV, archives...) rangés sur le SERVEUR, dans un stockage privé.
 * Chaque élément a un NIVEAU D'ACCÈS, appliqué par le serveur (migration 0013), pas seulement par l'écran :
 *   'tous' (tout le personnel), 'direction', 'finances' (DG, DAF, comptable), 'chantier' (équipe du chantier).
 * Réseau nécessaire (les documents ne sont pas copiés sur les téléphones : ils peuvent être volumineux
 * et confidentiels). Le contenu d'un fichier s'ouvre par un lien temporaire valable 5 minutes.
 */
import * as serveur from './serveur.js';
import * as auth from './auth.js';
import { codeCourant } from './plateforme.js';
import { verifierContenu } from './fichiers-surs.js';
import { messageServeur } from './utils.js';

export const NIVEAUX = {
  tous: { texte: 'Tout le personnel', icone: 'equipe' },
  direction: { texte: 'Direction', icone: 'entreprise' },
  finances: { texte: 'Finances (DG, DAF, comptable)', icone: 'cadenas' },
  chantier: { texte: 'Équipe d\'un chantier', icone: 'chantier' },
};
export const TAILLE_MAX = 25 * 1024 * 1024; // 25 Mo par fichier
/** Extensions acceptées (le serveur vérifie aussi le type de contenu) */
const EXTENSIONS = /\.(pdf|docx?|xlsx?|pptx?|odt|ods|txt|csv|jpe?g|png|webp|zip|dwg|dxf)$/i;

const sb = () => serveur.sb();
const verifierReseau = () => {
  if (!navigator.onLine || !serveur.estConnecte()) throw new Error('Les documents demandent une connexion au serveur.');
};
const erreurLisible = (error) => {
  const m = error?.message || '';
  if (/row-level security|permission|42501/i.test(m + error?.code)) return 'Action non autorisée pour votre rôle.';
  if (/Payload too large|exceeded the maximum/i.test(m)) return 'Fichier trop volumineux (25 Mo au plus).';
  if (/mime type/i.test(m)) return 'Type de fichier non accepté.';
  return messageServeur(error, 'Opération impossible pour le moment.');
};
const verifier = ({ error }) => { if (error) throw new Error(erreurLisible(error)); };

/** Droits côté écran (les mêmes sont vérifiés par le serveur) */
export const peutGerer = () => auth.peut('gererDocuments');
export const peutDeposerChantier = () => auth.peut('deposerDocumentsChantier');
export const peutSupprimer = () => auth.peut('supprimerDocuments');

/** Contenu d'un dossier (null = racine) ; archives = true pour la corbeille d'archives */
export async function lister(parentId = null, { archives = false } = {}) {
  verifierReseau();
  let q = sb().from('fichiers').select('*').eq('entreprise_code', codeCourant()).eq('archive', archives);
  q = parentId && !archives ? q.eq('parent_id', parentId) : (archives ? q : q.is('parent_id', null));
  const { data, error } = await q.order('est_dossier', { ascending: false }).order('nom');
  verifier({ error });
  return (data || []).filter((f) => f.est_dossier || f.pret);
}

/** Recherche par nom dans tous les documents visibles (non archivés) */
export async function rechercher(texte) {
  verifierReseau();
  const motif = `%${String(texte).replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
  const { data, error } = await sb().from('fichiers').select('*').eq('entreprise_code', codeCourant())
    .eq('archive', false).ilike('nom', motif).order('nom').limit(100);
  verifier({ error });
  return (data || []).filter((f) => f.est_dossier || f.pret);
}

/** Tous les dossiers visibles (pour « Déplacer vers ») */
export async function tousLesDossiers() {
  const { data, error } = await sb().from('fichiers').select('id, nom, parent_id, acces, chantier_id')
    .eq('entreprise_code', codeCourant()).eq('est_dossier', true).eq('archive', false).order('nom');
  verifier({ error });
  return data || [];
}

/** Chemin d'un dossier depuis la racine : [{ id, nom }, ...] */
export async function chemin(dossierId) {
  const parcours = [];
  let id = dossierId;
  for (let i = 0; id && i < 20; i++) {
    const { data } = await sb().from('fichiers').select('id, nom, parent_id, acces, chantier_id').eq('id', id).maybeSingle();
    if (!data) break;
    parcours.unshift(data);
    id = data.parent_id;
  }
  return parcours;
}

const signature = () => ({ cree_par_nom: `${auth.utilisateurCourant()?.nom || ''} — ${auth.posteDe(auth.utilisateurCourant())}` });

export async function creerDossier(nom, parentId, acces = 'tous', chantierId = null) {
  verifierReseau();
  const { data, error } = await sb().from('fichiers').insert({
    entreprise_code: codeCourant(), parent_id: parentId || null, est_dossier: true, nom: nom.trim(),
    acces, chantier_id: acces === 'chantier' ? chantierId : null, pret: true, ...signature(),
  }).select().single();
  verifier({ error });
  return data;
}

/**
 * Envoie un fichier : enregistrement d'abord (droits vérifiés par le serveur), puis contenu.
 * progression(texte) facultatif.
 */
export async function envoyer(fichier, parentId, acces = 'tous', chantierId = null) {
  verifierReseau();
  if (fichier.size > TAILLE_MAX) throw new Error(`« ${fichier.name} » dépasse 25 Mo.`);
  if (!EXTENSIONS.test(fichier.name)) throw new Error(`« ${fichier.name} » : type de fichier non accepté.`);
  // Audit 0.20 : le CONTENU doit correspondre à l'extension (un programme renommé en .pdf est refusé)
  const probleme = await verifierContenu(fichier);
  if (probleme) throw new Error(probleme);
  const { data: f, error } = await sb().from('fichiers').insert({
    entreprise_code: codeCourant(), parent_id: parentId || null, est_dossier: false, nom: fichier.name.slice(0, 120).replace(/[/\\]/g, '-'),
    acces, chantier_id: acces === 'chantier' ? chantierId : null, taille: fichier.size,
    type_mime: fichier.type || 'application/octet-stream', ...signature(),
  }).select().single();
  verifier({ error });
  const envoi = await sb().storage.from('documents').upload(`${f.entreprise_code}/${f.id}`, fichier, {
    contentType: fichier.type || 'application/octet-stream', upsert: false,
  });
  if (envoi.error) throw new Error(erreurLisible(envoi.error));
  verifier(await sb().from('fichiers').update({ pret: true }).eq('id', f.id));
  return { ...f, pret: true };
}

/** Lien temporaire (5 minutes) pour ouvrir ou télécharger un fichier */
export async function lien(f, { telecharger = false } = {}) {
  verifierReseau();
  const { data, error } = await sb().storage.from('documents').createSignedUrl(`${f.entreprise_code}/${f.id}`, 300,
    telecharger ? { download: f.nom } : undefined);
  verifier({ error });
  return data.signedUrl;
}

export async function modifier(f, champs) {
  verifierReseau();
  const autorises = ['nom', 'parent_id', 'acces', 'chantier_id', 'archive'];
  const maj = Object.fromEntries(Object.entries(champs).filter(([k]) => autorises.includes(k)));
  if (maj.acces && maj.acces !== 'chantier') maj.chantier_id = null;
  verifier(await sb().from('fichiers').update(maj).eq('id', f.id));
}

/** Suppression DÉFINITIVE (DG) : le dossier et tout son contenu, fichiers compris */
export async function supprimerDefinitivement(f) {
  verifierReseau();
  const aSupprimer = [];
  const parcourir = async (el) => {
    if (!el.est_dossier) { aSupprimer.push(`${el.entreprise_code}/${el.id}`); return; }
    const { data } = await sb().from('fichiers').select('*').eq('parent_id', el.id);
    for (const enfant of data || []) await parcourir(enfant);
  };
  await parcourir(f);
  if (aSupprimer.length) verifier(await sb().storage.from('documents').remove(aSupprimer));
  verifier(await sb().from('fichiers').delete().eq('id', f.id));
}

/** Taille lisible : 1,2 Mo */
export function taille(octets) {
  if (!octets) return '';
  if (octets < 1024) return `${octets} o`;
  if (octets < 1024 * 1024) return `${Math.round(octets / 1024)} Ko`;
  return `${(octets / 1024 / 1024).toFixed(1).replace('.', ',')} Mo`;
}
