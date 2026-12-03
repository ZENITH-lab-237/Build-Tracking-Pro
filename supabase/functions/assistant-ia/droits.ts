/**
 * Droits par rôle pour l'assistant IA (versions 0.14 et 0.15).
 *
 * COPIE de DROITS et SEUILS_VALIDATION de js/auth.js (mêmes règles que les écrans et que le serveur,
 * migration 0007) : à modifier EN MÊME TEMPS que js/auth.js. Le test tests/local-assistant-droits.test.js
 * vérifie que les deux copies sont identiques.
 *
 * Sert à deux choses :
 *   1. dire à l'IA ce que la personne PEUT et NE PEUT PAS faire, et à qui s'adresser sinon ;
 *   2. ne mettre dans le résumé chiffré que ce que son rôle voit à l'écran (en plus des règles RLS).
 */
export const DROITS: Record<string, string[]> = {
  voirTableauBord:    ['dg', 'daf', 'comptable', 'directeur_technique', 'directeur_travaux'],
  voirTousChantiers:  ['dg', 'daf', 'comptable', 'secretaire', 'directeur_technique', 'directeur_travaux', 'responsable_achats', 'qhse'],
  voirMarges:         ['dg', 'daf', 'comptable'],
  voirBudget:         ['dg', 'daf', 'comptable', 'secretaire', 'directeur_technique', 'directeur_travaux', 'conducteur', 'chef_chantier', 'responsable_achats', 'responsable_materiel'],
  voirHistorique:     ['dg', 'daf', 'comptable', 'developpeur', 'concepteur'],
  exporter:           ['dg', 'daf', 'comptable', 'secretaire', 'directeur_technique', 'directeur_travaux', 'conducteur', 'responsable_achats'],
  creerChantier:      ['dg', 'directeur_technique'],
  gererEquipes:       ['dg', 'directeur_technique', 'directeur_travaux'],
  modifierBudget:     ['dg', 'directeur_technique', 'directeur_travaux', 'conducteur'],
  supprimerBudget:    ['dg'],
  modifierAvancement: ['dg', 'directeur_technique', 'directeur_travaux', 'conducteur', 'chef_chantier'],
  planifierEtapes:    ['dg', 'directeur_technique', 'directeur_travaux', 'conducteur'],
  saisirDepense:      ['dg', 'daf', 'comptable', 'secretaire', 'directeur_travaux', 'conducteur', 'chef_chantier', 'responsable_materiel'],
  voirAchatsStocks:   ['dg', 'daf', 'comptable', 'secretaire', 'directeur_technique', 'directeur_travaux', 'conducteur', 'chef_chantier', 'responsable_achats', 'magasinier', 'responsable_materiel', 'qhse'],
  creerDemandeAchat:  ['conducteur', 'chef_chantier', 'magasinier', 'responsable_achats', 'responsable_materiel', 'directeur_travaux', 'directeur_technique'],
  validerAchat:       ['dg', 'daf', 'directeur_technique', 'directeur_travaux', 'conducteur'],
  passerCommande:     ['responsable_achats', 'magasinier', 'dg'],
  receptionner:       ['magasinier', 'chef_chantier', 'responsable_achats'],
  mouvementStock:     ['magasinier', 'chef_chantier', 'responsable_materiel'],
  gererArticles:      ['responsable_achats', 'magasinier', 'dg'],
  rapportJournalier:  ['chef_chantier', 'conducteur', 'directeur_travaux', 'qhse'],
  creerSignalement:   ['equipe', 'chef_chantier', 'conducteur', 'magasinier', 'responsable_materiel', 'qhse', 'directeur_travaux'],
  traiterSignalement: ['dg', 'directeur_technique', 'directeur_travaux', 'conducteur', 'chef_chantier', 'qhse'],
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
  gererEntreprise:    ['developpeur'],
  maintenance:        ['developpeur', 'concepteur'],
  gererPlateforme:    ['concepteur'],
};

/** Montant maximum (FCFA) qu'un rôle valide seul pour une demande d'achat (null = sans limite) */
export const SEUILS_VALIDATION: Record<string, number | null> = {
  conducteur: 500_000, directeur_travaux: 2_000_000, directeur_technique: 5_000_000, daf: null, dg: null,
};

export const LIBELLES_ROLES: Record<string, string> = {
  dg: 'Directeur général', daf: 'Directeur administratif et financier', comptable: 'Comptable',
  secretaire: 'Secrétaire de direction', directeur_technique: 'Directeur technique', directeur_travaux: 'Directeur des travaux',
  conducteur: 'Conducteur de travaux', chef_chantier: 'Chef de chantier', qhse: 'Responsable QHSE',
  responsable_achats: 'Responsable des achats', magasinier: 'Magasinier', responsable_materiel: 'Responsable du matériel',
  commercial: 'Commercial', responsable_production: 'Responsable de production',
  equipe: 'Équipe de chantier', developpeur: 'Maintenance', concepteur: 'Concepteur de l\'application',
};

const ACTIONS: Record<string, string> = {
  voirTableauBord: 'voir le tableau de bord', voirTousChantiers: 'voir tous les chantiers de l\'entreprise',
  voirMarges: 'voir les marges et le montant des marchés', voirBudget: 'voir les budgets et les dépenses',
  voirHistorique: 'voir l\'historique (qui a fait quoi)', exporter: 'exporter les données',
  creerChantier: 'créer un chantier', gererEquipes: 'affecter les équipes aux chantiers',
  modifierBudget: 'modifier le budget d\'un chantier', supprimerBudget: 'supprimer une ligne de budget',
  modifierAvancement: 'modifier l\'avancement d\'un chantier (et de ses étapes)',
  planifierEtapes: 'planifier les étapes de construction (ajouter, pondérer, dater)', saisirDepense: 'saisir une dépense',
  voirAchatsStocks: 'voir les achats et le stock', creerDemandeAchat: 'créer une demande d\'achat',
  validerAchat: 'valider une demande d\'achat', passerCommande: 'passer une commande (bon de commande)',
  receptionner: 'réceptionner une livraison', mouvementStock: 'saisir des entrées / sorties de stock',
  gererArticles: 'gérer la liste des articles', rapportJournalier: 'rédiger le rapport journalier',
  creerSignalement: 'faire un signalement', traiterSignalement: 'traiter un signalement',
  voirDocuments: 'consulter les documents de l\'entreprise (selon leur niveau d\'accès)',
  gererDocuments: 'gérer les documents (dossiers, envoi, renommer, déplacer, archiver)',
  deposerDocumentsChantier: 'déposer des documents dans les dossiers de ses chantiers',
  supprimerDocuments: 'supprimer définitivement un document',
  voirVentes: 'voir les ventes (devis, commandes, factures, clients, chiffre d\'affaires)',
  gererVentes: 'faire les devis, commandes, factures, bons de livraison, et gérer clients et tarifs',
  encaisser: 'enregistrer les paiements reçus sur les factures', reglerVentes: 'régler le taux de TVA et les mentions des factures',
  voirStockProduits: 'voir le stock des produits finis (sans prix)', gererProduits: 'gérer le catalogue des produits finis',
  saisirProduction: 'saisir la production (entrées de produits fabriqués)', livrer: 'confirmer une livraison aux clients (sortie du stock)',
  ajusterStockProduits: 'ajuster le stock des produits après inventaire',
  gererComptes: 'gérer les comptes utilisateurs', gererEntreprise: 'modifier le profil de l\'entreprise',
  maintenance: 'utiliser la console de maintenance', gererPlateforme: 'gérer les entreprises clientes',
};

export const peut = (role: string, action: string) => (DROITS[action] || []).includes(role);

const fcfa = (n: number) => `${n.toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ')} FCFA`;

/** Fiche du rôle donnée à l'IA : ce que la personne peut faire, ne peut pas faire, et qui le peut */
export function ficheRole(role: string, nbChantiersAffectes: number): string {
  const oui = Object.keys(ACTIONS).filter((a) => peut(role, a)).map((a) => ACTIONS[a]);
  const non = Object.keys(ACTIONS).filter((a) => !peut(role, a)
    && !['gererEntreprise', 'maintenance', 'gererPlateforme'].includes(a)) // actions techniques : inutile d'en parler
    .map((a) => `${ACTIONS[a]} (rôles autorisés : ${DROITS[a].filter((r) => !['developpeur', 'concepteur'].includes(r)).map((r) => LIBELLES_ROLES[r]).join(', ') || 'aucun'})`);
  const seuil = role in SEUILS_VALIDATION
    ? (SEUILS_VALIDATION[role] === null ? 'Valide les demandes d\'achat sans limite de montant.'
      : `Valide seul les demandes d'achat jusqu'à ${fcfa(SEUILS_VALIDATION[role] as number)} ; au-dessus, la demande remonte au niveau supérieur.`)
    : 'Ne valide pas les demandes d\'achat.';
  const perimetre = peut(role, 'voirTousChantiers') ? 'Voit tous les chantiers de l\'entreprise.'
    : `Voit seulement les chantiers où il / elle est affecté(e) (${nbChantiersAffectes}).`;
  return [
    `Rôle : ${LIBELLES_ROLES[role] || role}. ${perimetre} ${seuil}`,
    `Cette personne PEUT : ${oui.join(' ; ') || 'consulter seulement'}.`,
    `Cette personne NE PEUT PAS : ${non.join(' ; ')}.`,
  ].join('\n');
}

/** Ton à adopter selon le poste (v0.15 : interprète et guide, jamais donneur de leçons) */
export function ton(role: string): string {
  if (['dg', 'daf', 'comptable', 'directeur_technique', 'directeur_travaux'].includes(role)) {
    return 'Ton : interlocuteur de direction. Constats chiffrés et interprétation, neutres et concis ; aucune injonction ni leçon ; la décision lui appartient.';
  }
  if (['developpeur', 'concepteur'].includes(role)) return 'Ton : technique et précis (compte de maintenance de l\'application).';
  return 'Ton : très simple et concret, phrases courtes : ce que les données signalent sur le chantier et où le faire dans l\'application.';
}
