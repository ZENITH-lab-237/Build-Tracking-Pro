// FICHIER GÉNÉRÉ par natif/outils/generer_droits.py à partir de js/auth.js : NE PAS MODIFIER À LA MAIN.
// Mêmes droits que l'application web et que le serveur (règles RLS, migration 0007).
// ignore_for_file: lines_longer_than_80_chars

/// Rôle : libellé affiché et pôle de l'entreprise
class InfoRole {
  const InfoRole(this.libelle, this.pole);
  final String libelle;
  final String pole;
}

const Map<String, InfoRole> roles = {
  'dg': InfoRole('Directeur général', 'Direction'),
  'daf': InfoRole('Directeur administratif et financier', 'Direction'),
  'comptable': InfoRole('Comptable', 'Direction'),
  'secretaire': InfoRole('Secrétaire de direction', 'Direction'),
  'directeur_technique': InfoRole('Directeur technique', 'Production'),
  'directeur_travaux': InfoRole('Directeur des travaux', 'Production'),
  'conducteur': InfoRole('Conducteur de travaux', 'Production'),
  'chef_chantier': InfoRole('Chef de chantier', 'Production'),
  'qhse': InfoRole('Responsable QHSE', 'Production'),
  'responsable_achats': InfoRole('Responsable des achats', 'Logistique'),
  'magasinier': InfoRole('Magasinier', 'Logistique'),
  'responsable_materiel': InfoRole('Responsable du matériel', 'Logistique'),
  'commercial': InfoRole('Commercial', 'Ventes'),
  'responsable_production': InfoRole('Responsable de production', 'Ventes'),
  'equipe': InfoRole('Équipe de chantier', 'Production'),
  'developpeur': InfoRole('Maintenance (développeurs)', 'Technique'),
  'concepteur': InfoRole('Concepteur de l\'application', 'Concepteurs'),
};

/// Action -> rôles autorisés
const Map<String, List<String>> droits = {
  'voirTableauBord': ['dg', 'daf', 'comptable', 'directeur_technique', 'directeur_travaux'],
  'voirTousChantiers': ['dg', 'daf', 'comptable', 'secretaire', 'directeur_technique', 'directeur_travaux', 'responsable_achats', 'qhse'],
  'voirMarges': ['dg', 'daf', 'comptable'],
  'voirBudget': ['dg', 'daf', 'comptable', 'secretaire', 'directeur_technique', 'directeur_travaux', 'conducteur', 'chef_chantier', 'responsable_achats', 'responsable_materiel'],
  'voirHistorique': ['dg', 'daf', 'comptable', 'developpeur', 'concepteur'],
  'exporter': ['dg', 'daf', 'comptable', 'secretaire', 'directeur_technique', 'directeur_travaux', 'conducteur', 'responsable_achats'],
  'creerChantier': ['dg', 'directeur_technique'],
  'gererEquipes': ['dg', 'directeur_technique', 'directeur_travaux'],
  'modifierBudget': ['dg', 'directeur_technique', 'directeur_travaux', 'conducteur'],
  'supprimerBudget': ['dg'],
  'modifierAvancement': ['dg', 'directeur_technique', 'directeur_travaux', 'conducteur', 'chef_chantier'],
  'planifierEtapes': ['dg', 'directeur_technique', 'directeur_travaux', 'conducteur'],
  'saisirDepense': ['dg', 'daf', 'comptable', 'secretaire', 'directeur_travaux', 'conducteur', 'chef_chantier', 'responsable_materiel'],
  'voirAchatsStocks': ['dg', 'daf', 'comptable', 'secretaire', 'directeur_technique', 'directeur_travaux', 'conducteur', 'chef_chantier', 'responsable_achats', 'magasinier', 'responsable_materiel', 'qhse'],
  'creerDemandeAchat': ['conducteur', 'chef_chantier', 'magasinier', 'responsable_achats', 'responsable_materiel', 'directeur_travaux', 'directeur_technique'],
  'validerAchat': ['dg', 'daf', 'directeur_technique', 'directeur_travaux', 'conducteur'],
  'passerCommande': ['responsable_achats', 'magasinier', 'dg'],
  'receptionner': ['magasinier', 'chef_chantier', 'responsable_achats'],
  'mouvementStock': ['magasinier', 'chef_chantier', 'responsable_materiel'],
  'gererArticles': ['responsable_achats', 'magasinier', 'dg'],
  'rapportJournalier': ['chef_chantier', 'conducteur', 'directeur_travaux', 'qhse'],
  'creerSignalement': ['equipe', 'chef_chantier', 'conducteur', 'magasinier', 'responsable_materiel', 'qhse', 'directeur_travaux'],
  'traiterSignalement': ['dg', 'directeur_technique', 'directeur_travaux', 'conducteur', 'chef_chantier', 'qhse'],
  'voirDocuments': ['dg', 'daf', 'comptable', 'secretaire', 'directeur_technique', 'directeur_travaux', 'conducteur', 'chef_chantier', 'qhse', 'responsable_achats', 'magasinier', 'responsable_materiel', 'equipe', 'commercial', 'responsable_production'],
  'gererDocuments': ['dg', 'daf', 'comptable', 'secretaire', 'directeur_technique', 'directeur_travaux'],
  'deposerDocumentsChantier': ['conducteur', 'chef_chantier', 'qhse'],
  'supprimerDocuments': ['dg'],
  'voirVentes': ['dg', 'daf', 'comptable', 'commercial'],
  'gererVentes': ['dg', 'commercial'],
  'encaisser': ['dg', 'daf', 'comptable'],
  'reglerVentes': ['dg'],
  'voirStockProduits': ['dg', 'daf', 'comptable', 'commercial', 'magasinier', 'responsable_production'],
  'gererProduits': ['dg', 'commercial', 'responsable_production'],
  'saisirProduction': ['dg', 'magasinier', 'responsable_production'],
  'livrer': ['dg', 'magasinier', 'responsable_production'],
  'ajusterStockProduits': ['dg', 'responsable_production'],
  'gererComptes': ['dg', 'developpeur', 'concepteur'],
  'gererEntreprise': ['developpeur'],
  'maintenance': ['developpeur', 'concepteur'],
  'gererPlateforme': ['concepteur'],
};

/// Montant maximum (FCFA) qu'un rôle valide seul pour une demande d'achat (null = sans limite)
const Map<String, int?> seuilsValidation = {
  'conducteur': 500_000,
  'directeur_travaux': 2_000_000,
  'directeur_technique': 5_000_000,
  'daf': null,
  'dg': null,
};
