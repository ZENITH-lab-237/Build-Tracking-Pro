/// Entrées du menu (mêmes règles que MENU de js/app.js) : chaque rôle ne voit que ce qu'il peut utiliser.
library;

import 'package:material_ui/material_ui.dart';

import '../../services/session.dart';

class EntreeMenu {
  const EntreeMenu(this.chemin, this.icone, this.iconeActive, this.texte, this.court, this.visible);
  final String chemin;
  final IconData icone, iconeActive;
  final String texte, court;
  final bool Function(Session s, Map<String, dynamic> u) visible;
}

bool _technique(Map<String, dynamic> u) => ['developpeur', 'concepteur'].contains(u['role']);
bool _horsChantier(Map<String, dynamic> u) => _technique(u) || ['commercial', 'responsable_production'].contains(u['role']);

final menu = <EntreeMenu>[
  EntreeMenu('plateforme', Icons.domain_outlined, Icons.domain_rounded, 'Entreprises clientes', 'Clients', (s, u) => s.peut('gererPlateforme', u)),
  EntreeMenu('tableau-de-bord', Icons.space_dashboard_outlined, Icons.space_dashboard_rounded, 'Tableau de bord', 'Tableau', (s, u) => s.peut('voirTableauBord', u)),
  EntreeMenu('accueil', Icons.home_outlined, Icons.home_rounded, 'Accueil', 'Accueil', (s, u) => !s.peut('voirTableauBord', u) && !_horsChantier(u)),
  EntreeMenu('chantiers', Icons.apartment_outlined, Icons.apartment_rounded, 'Chantiers', 'Chantiers', (s, u) => !_horsChantier(u) && u['role'] != 'equipe'),
  EntreeMenu('achats', Icons.shopping_cart_outlined, Icons.shopping_cart_rounded, 'Achats', 'Achats', (s, u) => s.peut('voirAchatsStocks', u)),
  EntreeMenu('stocks', Icons.inventory_2_outlined, Icons.inventory_2_rounded, 'Stock', 'Stock', (s, u) => s.peut('voirAchatsStocks', u)),
  EntreeMenu('ventes', Icons.point_of_sale_outlined, Icons.point_of_sale_rounded, 'Ventes', 'Ventes', (s, u) => s.peut('voirVentes', u) || s.peut('voirStockProduits', u)),
  EntreeMenu('rapports', Icons.assignment_outlined, Icons.assignment_rounded, 'Rapports journaliers', 'Rapports', (s, u) => !_horsChantier(u)),
  EntreeMenu('messagerie', Icons.chat_bubble_outline_rounded, Icons.chat_bubble_rounded, 'Messagerie', 'Messages', (s, u) => true),
  EntreeMenu('signalements', Icons.campaign_outlined, Icons.campaign_rounded, 'Signalements', 'Signaler', (s, u) => !_horsChantier(u)),
  EntreeMenu('documents', Icons.folder_outlined, Icons.folder_rounded, 'Documents', 'Documents', (s, u) => s.peut('voirDocuments', u)),
  EntreeMenu('historique', Icons.history_rounded, Icons.history_rounded, 'Historique', 'Historique', (s, u) => s.peut('voirHistorique', u)),
  EntreeMenu('comptes', Icons.group_outlined, Icons.group_rounded, 'Comptes utilisateurs', 'Comptes', (s, u) => s.peut('gererComptes', u)),
  EntreeMenu('profil-entreprise', Icons.business_outlined, Icons.business_rounded, 'Entreprise', 'Entreprise', (s, u) => s.peut('gererEntreprise', u)),
  EntreeMenu('maintenance', Icons.build_outlined, Icons.build_rounded, 'Maintenance', 'Maintenance', (s, u) => s.peut('maintenance', u)),
];

const _priorites = {
  'terrain': ['accueil', 'rapports', 'messagerie', 'stocks'],
  'logistique': ['accueil', 'stocks', 'achats', 'messagerie'],
  'direction': ['tableau-de-bord', 'chantiers', 'achats', 'messagerie'],
  'secretariat': ['accueil', 'chantiers', 'messagerie', 'rapports'],
  'equipe': ['accueil', 'messagerie', 'signalements', 'rapports'],
  'ventes': ['ventes', 'messagerie', 'documents'],
  'technique': ['maintenance', 'messagerie', 'comptes', 'profil-entreprise'],
  'concepteurs': ['plateforme', 'messagerie', 'comptes', 'maintenance'],
};
const _groupes = {
  'dg': 'direction', 'daf': 'direction', 'comptable': 'direction', 'directeur_technique': 'direction', 'directeur_travaux': 'direction',
  'secretaire': 'secretariat', 'conducteur': 'terrain', 'chef_chantier': 'terrain', 'qhse': 'terrain',
  'responsable_achats': 'logistique', 'magasinier': 'logistique', 'responsable_materiel': 'logistique',
  'equipe': 'equipe', 'commercial': 'ventes', 'responsable_production': 'ventes', 'developpeur': 'technique', 'concepteur': 'concepteurs',
};

List<EntreeMenu> entreesVisibles(Session s) {
  final u = s.utilisateur;
  return u == null ? const [] : menu.where((m) => m.visible(s, u)).toList();
}

/// Les 4 entrées de la barre du bas (téléphone), selon le rôle
List<EntreeMenu> entreesMobiles(Session s) {
  final visibles = entreesVisibles(s);
  final p = _priorites[_groupes[s.utilisateur?['role']]] ?? const [];
  return [for (final c in p) ...visibles.where((m) => m.chemin == c)].take(4).toList();
}

/// Page d'arrivée après connexion
String pageAccueil(Session s) {
  final u = s.utilisateur;
  if (s.peut('gererPlateforme', u)) return '/plateforme';
  if (s.peut('maintenance', u)) return '/maintenance';
  if (['commercial', 'responsable_production'].contains(u?['role'])) return '/ventes';
  return s.peut('voirTableauBord', u) ? '/tableau-de-bord' : '/accueil';
}

/// Entrée allumée pour une adresse (« /chantiers/ch_1 » allume « Chantiers »)
String entreeActive(String chemin) {
  final racine = chemin.split('/').where((x) => x.isNotEmpty).firstOrNull ?? '';
  return racine;
}
