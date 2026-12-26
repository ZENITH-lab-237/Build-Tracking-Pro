/// Application : thème, langue française, navigation (go_router) pilotée par l'état de la session,
/// masquage du contenu quand l'application passe en arrière-plan.
library;

import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:cupertino_ui/cupertino_ui.dart' show GlobalCupertinoLocalizations;
import 'package:flutter_localizations/flutter_localizations.dart' show GlobalWidgetsLocalizations;
import 'package:go_router/go_router.dart';

import 'donnees/depot.dart';
import 'securite/antirobot.dart';
import 'securite/coffre.dart';
import 'services/session.dart';
import 'ui/composants/logo.dart';
import 'ui/coquille/coquille.dart';
import 'ui/coquille/menu.dart';
import 'ui/ecrans/connexion/ecrans_connexion.dart';
import 'ui/ecrans/routes.dart';
import 'ui/theme.dart';

/// Thème choisi (auto / clair / sombre) et couleur de l'entreprise
class Apparence extends ChangeNotifier {
  Apparence._();
  static final Apparence instance = Apparence._();

  ThemeMode get mode => switch (Reglages.instance.lire<String>('theme')) {
        'clair' => ThemeMode.light,
        'sombre' => ThemeMode.dark,
        _ => ThemeMode.system,
      };
  set theme(String t) {
    Reglages.instance.ecrire('theme', t);
    notifyListeners();
  }

  Color get accent {
    final p = Depot.instance.obtenir('parametres', 'entreprise');
    final hex = '${p?['couleur'] ?? ''}'.replaceAll('#', '');
    final v = int.tryParse(hex, radix: 16);
    return hex.length == 6 && v != null ? Color(0xFF000000 | v) : Marque.accent;
  }

  void actualiser() => notifyListeners();
}

const _ecransAvant = {
  EtatSession.demarrage: '/demarrage',
  EtatSession.choixEntreprise: '/entreprise',
  EtatSession.connexion: '/connexion',
  EtatSession.verrouille: '/verrou',
  EtatSession.doubleAuth: '/double-auth',
  EtatSession.changementMdp: '/mot-de-passe',
};

GoRouter creerRouteur() {
  final s = Session.instance;
  return GoRouter(
    navigatorKey: cleNavigateur,
    initialLocation: '/demarrage',
    refreshListenable: s,
    redirect: (context, etat) {
      final ici = etat.uri.path;
      final avant = _ecransAvant[s.etat];
      if (avant != null) return ici == avant ? null : avant;
      // Session ouverte : les écrans de connexion renvoient vers l'accueil du rôle
      if (_ecransAvant.values.contains(ici) || ici == '/') return pageAccueil(s);
      // Droits : une adresse tapée ou un lien ancien ne donne pas accès à un écran que le rôle ne voit pas
      // (le serveur refuse de toute façon les données ; ici on évite même d'afficher l'écran)
      final racine = entreeActive(ici);
      if (!const ['parametres', 'assistant'].contains(racine) && !entreesVisibles(s).any((m) => m.chemin == racine)) return pageAccueil(s);
      return null;
    },
    routes: [
      GoRoute(path: '/demarrage', pageBuilder: (_, e) => _fondu(e, const EcranDemarrage())),
      GoRoute(path: '/entreprise', pageBuilder: (_, e) => _fondu(e, const EcranEntreprise())),
      GoRoute(path: '/connexion', pageBuilder: (_, e) => _fondu(e, const EcranConnexion())),
      GoRoute(path: '/verrou', pageBuilder: (_, e) => _fondu(e, const EcranVerrouillage())),
      GoRoute(path: '/double-auth', pageBuilder: (_, e) => _fondu(e, const EcranDoubleAuth())),
      GoRoute(path: '/mot-de-passe', pageBuilder: (_, e) => _fondu(e, const EcranChangementMdp())),
      ShellRoute(
        pageBuilder: (context, e, enfant) => _fondu(e, Coquille(chemin: e.uri.path, child: enfant), cle: 'coquille'),
        routes: routesApplication,
      ),
    ],
  );
}

CustomTransitionPage<void> _fondu(GoRouterState e, Widget enfant, {String? cle}) => CustomTransitionPage(
      key: ValueKey(cle ?? e.pageKey.value),
      child: enfant,
      transitionDuration: Mouvement.lent,
      transitionsBuilder: (_, a, _, w) => FadeTransition(
        opacity: CurvedAnimation(parent: a, curve: Mouvement.entree),
        child: ScaleTransition(scale: Tween(begin: 1.02, end: 1.0).animate(CurvedAnimation(parent: a, curve: Mouvement.entree)), child: w),
      ),
    );

class AppBtp extends StatefulWidget {
  const AppBtp({super.key, required this.routeur});
  final GoRouter routeur;

  @override
  State<AppBtp> createState() => _AppBtpState();
}

class _AppBtpState extends State<AppBtp> {
  late final AppLifecycleListener _cycle;
  bool _masque = false;

  @override
  void initState() {
    super.initState();
    _cycle = AppLifecycleListener(onStateChange: (etat) {
      // Contenu masqué dès que l'application n'est plus au premier plan (liste des applications récentes)
      final masquer = etat != AppLifecycleState.resumed;
      if (masquer != _masque) setState(() => _masque = masquer);
      if (etat == AppLifecycleState.hidden || etat == AppLifecycleState.paused) unawaited(Session.instance.arrierePlan(true));
      if (etat == AppLifecycleState.resumed) unawaited(Session.instance.arrierePlan(false));
    });
    Depot.instance.addListener(_couleur);
  }

  Color? _accent;
  void _couleur() {
    final a = Apparence.instance.accent;
    if (a != _accent) {
      _accent = a;
      Apparence.instance.actualiser();
    }
  }

  @override
  void dispose() {
    _cycle.dispose();
    Depot.instance.removeListener(_couleur);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: Apparence.instance,
      builder: (context, _) {
        final a = Apparence.instance;
        return MaterialApp.router(
          title: 'Build Tracking Pro',
          debugShowCheckedModeBanner: false,
          theme: construireTheme(Brightness.light, accent: a.accent),
          darkTheme: construireTheme(Brightness.dark, accent: a.accent),
          themeMode: a.mode,
          locale: const Locale('fr'),
          supportedLocales: const [Locale('fr'), Locale('fr', 'CM')],
          localizationsDelegates: const [GlobalMaterialLocalizations.delegate, GlobalWidgetsLocalizations.delegate, GlobalCupertinoLocalizations.delegate],
          routerConfig: widget.routeur,
          builder: (context, enfant) => Stack(children: [
            ?enfant,
            if (_masque && Session.instance.utilisateur != null)
              const Positioned.fill(child: ColoredBox(color: Marque.encre, child: Center(child: LogoBtp(taille: 96, anime: false)))),
          ]),
        );
      },
    );
  }
}
