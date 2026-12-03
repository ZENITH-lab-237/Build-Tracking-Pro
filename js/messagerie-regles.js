/**
 * messagerie-regles.js — Qui peut écrire à qui (le "système d'information" de la messagerie).
 *
 * Principe : la messagerie respecte la hiérarchie de l'entreprise, comme sur un vrai chantier.
 * Chaque rôle a un NIVEAU (1 = Directeur général ... 6 = équipes de chantier).
 *
 *   Règle 1 — On peut toujours écrire à son niveau et aux niveaux en dessous.
 *   Règle 2 — On peut remonter de 2 niveaux au maximum.
 *             Exemple : un chef de chantier (5) peut écrire jusqu'au niveau 3
 *             (directeur des travaux, comptable, achats, QHSE, matériel), mais PAS au
 *             Directeur général (1) ni à la direction (2).
 *             Un ouvrier (6) peut écrire jusqu'au conducteur de travaux (4).
 *   Règle 3 — Sur le terrain (niveaux 4 à 6), on n'écrit qu'aux collègues de SES chantiers.
 *   Règle 4 — Le secrétariat de direction est le RELAIS vers la direction générale :
 *             tout le monde peut lui écrire, sauf les équipes (qui passent par leur chef).
 *   Règle 5 — Le support technique (maintenance) peut écrire à tous et tous peuvent lui écrire.
 *   Règle 6 — Si un supérieur ouvre une conversation, la personne peut toujours lui RÉPONDRE.
 *
 * Ces règles sont des hypothèses à valider avec la direction de chaque entreprise.
 * Elles devront aussi être vérifiées côté serveur (règles Firestore), pas seulement à l'écran.
 */

import { ROLES } from './auth.js';

/** Niveau hiérarchique de chaque rôle (0 = support technique, hors hiérarchie) */
export const NIVEAUX = {
  dg: 1,
  daf: 2, directeur_technique: 2, secretaire: 2,
  directeur_travaux: 3, comptable: 3, responsable_achats: 3, qhse: 3, responsable_materiel: 3,
  commercial: 3, responsable_production: 3,
  conducteur: 4,
  chef_chantier: 5, magasinier: 5,
  equipe: 6,
  developpeur: 0, concepteur: 0,
};

const REMONTEE_MAX = 2; // nombre de niveaux qu'on peut "remonter" directement

const niveau = (u) => NIVEAUX[u.role] ?? 6;
const partageUnChantier = (a, b) => (a.chantiers || []).some((c) => (b.chantiers || []).includes(c));

/**
 * L'utilisateur "a" peut-il ouvrir une conversation avec "b" ?
 * Renvoie { permis: true } ou { permis: false, raison: "phrase à afficher" }.
 */
export function peutEcrireA(a, b) {
  if (!a || !b || a.id === b.id) return { permis: false, raison: '' };
  if (b.actif === false) return { permis: false, raison: 'Ce compte est désactivé.' };

  // Règle 5 : support technique
  if (['developpeur', 'concepteur'].includes(a.role) || ['developpeur', 'concepteur'].includes(b.role)) return { permis: true };

  const na = niveau(a);
  const nb = niveau(b);

  // Règle 4 : le secrétariat, relais vers la direction générale
  if (b.role === 'secretaire') {
    return na <= 5 ? { permis: true } : { permis: false, raison: 'Passez par votre chef de chantier pour joindre le secrétariat.' };
  }

  // Règle 2 : pas plus de 2 niveaux au-dessus
  if (nb < na - REMONTEE_MAX) {
    return {
      permis: false,
      raison: b.role === 'dg'
        ? 'Le Directeur général se joint par le secrétariat de direction ou par votre hiérarchie.'
        : `Pour joindre un(e) ${ROLES[b.role]?.libelle || 'responsable'}, passez par votre responsable direct.`,
    };
  }

  // Règle 3 : sur le terrain, seulement les collègues de ses chantiers
  if (na >= 4 && nb >= 4 && !partageUnChantier(a, b)) {
    return { permis: false, raison: 'Cette personne ne travaille pas sur vos chantiers.' };
  }

  return { permis: true };
}

/**
 * L'utilisateur peut-il envoyer un message dans cette conversation ?
 *   - groupe : il doit en être membre (les groupes sont composés en respectant la hiérarchie) ;
 *   - conversation directe : règles ci-dessus, OU réponse à une conversation ouverte par l'autre (règle 6).
 */
export function peutEnvoyer(conversation, u, utilisateurs) {
  if (!conversation.participants.includes(u.id)) return false;
  if (conversation.type === 'groupe') return true;
  const autre = utilisateurs.find((x) => x.id !== u.id && conversation.participants.includes(x.id));
  if (!autre) return false;
  return peutEcrireA(u, autre).permis || conversation.ouvertePar === autre.id;
}

/** Liste des personnes que l'utilisateur peut contacter, et de celles qu'il ne peut pas (avec la raison) */
export function repartirDestinataires(u, utilisateurs) {
  const permis = [];
  const refuses = [];
  for (const b of utilisateurs) {
    // Messages directs : seulement dans sa propre entreprise (les autres entreprises du groupe passent par « Direction du groupe »)
    if (b.id === u.id || b.actif === false || b.autreEntreprise) continue;
    const r = peutEcrireA(u, b);
    (r.permis ? permis : refuses).push({ utilisateur: b, raison: r.raison });
  }
  return { permis, refuses };
}
