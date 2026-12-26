/// Vérification anti-robot Cloudflare Turnstile pour les applications natives.
///
/// La page `antirobot-natif.html` (publiée avec l'application web sur Cloudflare Pages) est ouverte dans une
/// fenêtre intégrée. Cloudflare vérifie la personne ; le jeton (usage unique, 5 minutes) revient à l'application
/// par un « pont » JavaScript. C'est le SERVEUR (Supabase Auth ou la fonction code-entreprise) qui le fait vérifier.
///
/// La fenêtre intégrée est verrouillée : seules les adresses de la page et de Cloudflare peuvent s'y ouvrir,
/// pas d'accès aux fichiers, rien n'est gardé (cache et cookies effacés après usage).
library;

import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:material_ui/material_ui.dart';
import 'package:flutter_inappwebview/flutter_inappwebview.dart';

import '../config.dart';
import '../ui/theme.dart';

final cleNavigateur = GlobalKey<NavigatorState>();

/// Hôtes autorisés dans la fenêtre intégrée
const _hotesAutorises = {'build-tracking-pro.pages.dev', 'challenges.cloudflare.com'};

bool get antiRobotDisponible => Platform.isAndroid || Platform.isWindows || Platform.isIOS || Platform.isMacOS;

/// Ouvre la vérification et renvoie le jeton, ou null si la personne a fermé la fenêtre
Future<String?> demanderJetonAntiRobot({String action = 'connexion'}) async {
  final nav = cleNavigateur.currentState;
  if (nav == null || !antiRobotDisponible) return null;
  return nav.push<String>(PageRouteBuilder(
    opaque: false,
    barrierDismissible: true,
    barrierColor: Colors.black54,
    pageBuilder: (_, _, _) => _FenetreAntiRobot(action: action),
    transitionsBuilder: (_, a, _, enfant) => FadeTransition(opacity: a, child: ScaleTransition(scale: Tween(begin: .96, end: 1.0).animate(CurvedAnimation(parent: a, curve: Mouvement.entree)), child: enfant)),
  ));
}

class _FenetreAntiRobot extends StatefulWidget {
  const _FenetreAntiRobot({required this.action});
  final String action;

  @override
  State<_FenetreAntiRobot> createState() => _FenetreAntiRobotState();
}

class _FenetreAntiRobotState extends State<_FenetreAntiRobot> {
  String? _probleme;
  bool _rendu = false;

  void _recu(List<dynamic> arguments) {
    if (arguments.isEmpty || !mounted) return;
    try {
      final m = jsonDecode('${arguments.first}') as Map<String, dynamic>;
      if (m['type'] == 'jeton' && m['jeton'] is String && (m['jeton'] as String).length < 4096) {
        Navigator.of(context).pop(m['jeton'] as String);
      } else if (m['type'] == 'injoignable') {
        setState(() => _probleme = 'Cloudflare est injoignable : vérifiez la connexion.');
      } else {
        setState(() => _probleme = 'Vérification impossible. Réessayez.');
      }
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) {
    final adresse = Uri.parse(adresseAntiRobot).replace(queryParameters: {'action': widget.action});
    return Center(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 420, maxHeight: 420),
        child: Material(
          color: Marque.encre,
          borderRadius: BorderRadius.circular(24),
          clipBehavior: Clip.antiAlias,
          child: Stack(children: [
            InAppWebView(
              initialUrlRequest: URLRequest(url: WebUri.uri(adresse)),
              initialSettings: InAppWebViewSettings(
                javaScriptEnabled: true,
                incognito: true,
                cacheEnabled: false,
                clearCache: true,
                allowFileAccess: false,
                allowContentAccess: false,
                allowFileAccessFromFileURLs: false,
                allowUniversalAccessFromFileURLs: false,
                mediaPlaybackRequiresUserGesture: true,
                supportMultipleWindows: false,
                transparentBackground: true,
                useShouldOverrideUrlLoading: true,
              ),
              onWebViewCreated: (c) => c.addJavaScriptHandler(handlerName: 'antirobot', callback: _recu),
              shouldOverrideUrlLoading: (_, action) async {
                final u = action.request.url;
                final ok = u != null && u.scheme == 'https' && _hotesAutorises.contains(u.host);
                return ok ? NavigationActionPolicy.ALLOW : NavigationActionPolicy.CANCEL;
              },
              onLoadStop: (_, _) { if (mounted) setState(() => _rendu = true); },
              onReceivedError: (_, requete, _) {
                if (requete.isForMainFrame == true && mounted) setState(() => _probleme = 'Page de vérification injoignable : vérifiez la connexion.');
              },
            ),
            if (!_rendu) const Center(child: CircularProgressIndicator(color: Colors.white)),
            if (_probleme != null)
              Positioned(left: 16, right: 16, bottom: 16, child: Text(_probleme!, textAlign: TextAlign.center, style: const TextStyle(color: Color(0xFFFFA8A8)))),
            Positioned(right: 4, top: 4, child: IconButton(
              tooltip: 'Fermer',
              icon: const Icon(Icons.close_rounded, color: Colors.white70),
              onPressed: () => Navigator.of(context).pop(),
            )),
          ]),
        ),
      ),
    );
  }

  @override
  void dispose() {
    unawaited(InAppWebViewController.clearAllCache().catchError((_) {}));
    unawaited(CookieManager.instance().deleteAllCookies().then((_) {}, onError: (_) {}));
    super.dispose();
  }
}
