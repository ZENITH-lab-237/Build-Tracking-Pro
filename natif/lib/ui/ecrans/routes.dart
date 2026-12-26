/// Adresses des écrans de l'application (après connexion). Les paramètres d'adresse (?filtre=, ?chantier=...)
/// sont ceux de la version web, pour que les liens des alertes et des notifications mènent au même endroit.
library;

import 'package:material_ui/material_ui.dart';
import 'package:go_router/go_router.dart';

import '../composants/elements.dart';
import '../composants/page.dart';
import 'modules/accueil.dart';
import 'modules/achats.dart';
import 'modules/chantier.dart';
import 'modules/comptes.dart';
import 'modules/documents.dart';
import 'modules/messagerie.dart';
import 'modules/chantiers.dart';
import 'modules/historique.dart';
import 'modules/parametres.dart';
import 'modules/rapports.dart';
import 'modules/signalements.dart';
import 'modules/stocks.dart';
import 'modules/tableau_bord.dart';
import 'modules/vente.dart';
import 'modules/ventes.dart';

GoRoute _r(String chemin, Widget Function(GoRouterState e) ecran, {List<RouteBase> routes = const []}) => GoRoute(
      path: chemin,
      pageBuilder: (_, e) => CustomTransitionPage(
        key: e.pageKey,
        // Paramètres d'adresse changés sur le même écran (?filtre=...) : l'écran repart de ces paramètres
        child: KeyedSubtree(key: ValueKey(e.matchedLocation == e.uri.path ? e.uri.query : ''), child: ecran(e)),
        transitionDuration: const Duration(milliseconds: 320),
        transitionsBuilder: (_, a, _, w) => FadeTransition(
          opacity: CurvedAnimation(parent: a, curve: Curves.easeOutCubic),
          child: SlideTransition(position: Tween(begin: const Offset(0, .015), end: Offset.zero).animate(CurvedAnimation(parent: a, curve: Curves.easeOutCubic)), child: w),
        ),
      ),
      routes: routes,
    );

extension on GoRouterState {
  String? q(String nom) => uri.queryParameters[nom];
  bool drapeau(String nom) => uri.queryParameters[nom] == '1';
}

/// Écran pas encore porté dans l'application native (temporaire)
Widget _bientot(String titre) => PageBtp(titre: titre, enfants: const [
      EtatVide(icone: Icons.construction_rounded, titre: 'Bientôt disponible', texte: 'Cet écran arrive dans la prochaine version de l\'application.'),
    ]);

final routesApplication = <RouteBase>[
  _r('/tableau-de-bord', (_) => const EcranTableauBord()),
  _r('/accueil', (_) => const EcranAccueil()),
  _r('/chantiers', (e) => EcranChantiers(statut: e.q('statut')), routes: [
    _r(':id', (e) => EcranChantier(id: e.pathParameters['id']!, onglet: e.q('onglet'))),
  ]),
  _r('/achats', (e) => EcranAchats(filtre: e.q('filtre'), nouveau: e.drapeau('nouveau'))),
  _r('/stocks', (e) => EcranStocks(chantier: e.q('chantier'), sortie: e.drapeau('sortie'), catalogue: e.q('onglet') == 'catalogue')),
  _r('/rapports', (e) => EcranRapports(chantier: e.q('chantier')), routes: [
    _r('nouveau', (e) => EcranNouveauRapport(chantier: e.q('chantier'))),
    _r(':id', (e) => EcranRapport(id: e.pathParameters['id']!)),
  ]),
  _r('/signalements', (e) => EcranSignalements(statut: e.q('statut'), nouveau: e.drapeau('nouveau'))),
  _r('/ventes', (e) => EcranVentes(onglet: e.q('onglet'), filtre: e.q('filtre')), routes: [
    _r(':id', (e) => EcranVente(id: e.pathParameters['id']!)),
  ]),
  _r('/historique', (_) => const EcranHistorique()),
  _r('/comptes', (_) => const EcranComptes()),
  _r('/documents', (e) => EcranDocuments(dossier: e.q('dossier'), archives: e.q('archives') == '1', recherche: e.q('q'))),
  _r('/parametres', (_) => const EcranParametres()),
  _r('/messagerie', (e) => EcranMessagerie(nouveau: e.drapeau('nouveau')), routes: [
    _r(':id', (e) => EcranMessagerie(id: e.pathParameters['id']!)),
  ]),
  for (final (c, t) in const [
    ('entreprise', 'Entreprise'), ('maintenance', 'Maintenance'), ('plateforme', 'Entreprises clientes'), ('assistant', 'Assistant IA')])
    _r('/$c', (_) => _bientot(t)),
];
