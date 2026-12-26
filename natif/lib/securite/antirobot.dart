/// Vérification anti-robot Cloudflare Turnstile pour les applications natives.
///
/// La page `antirobot-natif.html` (publiée avec l'application web) fait vérifier la personne par Cloudflare ;
/// le jeton (usage unique, 5 minutes) revient à l'application, qui le joint à sa demande. C'est le SERVEUR
/// (Supabase Auth ou la fonction code-entreprise) qui le fait vérifier par Cloudflare.
///
///   - Android : fenêtre intégrée OFFICIELLE (webview_flutter, entretenue par l'équipe Flutter), verrouillée :
///     seules la page et Cloudflare peuvent s'y ouvrir, aucun accès aux fichiers, tout est effacé après usage.
///   - Windows : la page s'ouvre dans le NAVIGATEUR de l'ordinateur (celui que Cloudflare connaît le mieux ;
///     aucun moteur web embarqué à installer ni à tenir à jour). Le jeton revient par un mini-serveur local :
///       · il n'écoute que 127.0.0.1 (inaccessible depuis le réseau), sur un port tiré au hasard ;
///       · il n'accepte le jeton qu'avec le code « etat » à usage unique (16 octets du cœur C, comparaison en
///         temps constant) : un autre programme de l'ordinateur ne peut pas glisser un faux jeton ;
///       · il se ferme dès le jeton reçu, à l'annulation, ou au bout de 5 minutes.
library;

import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:btp_noyau/btp_noyau.dart';
import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:webview_flutter/webview_flutter.dart';
import 'package:webview_flutter_android/webview_flutter_android.dart';

import '../config.dart';
import '../ui/theme.dart';

final cleNavigateur = GlobalKey<NavigatorState>();

/// Hôtes autorisés dans la fenêtre intégrée (Android)
const _hotesAutorises = {'build-tracking-pro.pages.dev', 'challenges.cloudflare.com'};

bool get _bureau => Platform.isWindows || Platform.isLinux || Platform.isMacOS;
bool get antiRobotDisponible => Platform.isAndroid || Platform.isIOS || _bureau;

/// Ouvre la vérification et renvoie le jeton, ou null si la personne a annulé
Future<String?> demanderJetonAntiRobot({String action = 'connexion'}) async {
  final nav = cleNavigateur.currentState;
  if (nav == null || !antiRobotDisponible) return null;
  if (_bureau) return _parNavigateur(nav, action);
  return nav.push<String>(PageRouteBuilder(
    opaque: false,
    barrierDismissible: true,
    barrierColor: Colors.black54,
    pageBuilder: (_, _, _) => _FenetreAntiRobot(action: action),
    transitionsBuilder: _transition,
  ));
}

Widget _transition(BuildContext _, Animation<double> a, Animation<double> _, Widget enfant) => FadeTransition(
    opacity: a, child: ScaleTransition(scale: Tween(begin: .96, end: 1.0).animate(CurvedAnimation(parent: a, curve: Mouvement.entree)), child: enfant));

/// Lit le message de la page : le jeton, ou la raison de l'échec
({String? jeton, String? probleme}) lireMessageAntiRobot(String brut) {
  try {
    final m = jsonDecode(brut) as Map<String, dynamic>;
    final j = m['jeton'];
    if (m['type'] == 'jeton' && j is String && j.length >= 10 && j.length < 4096) return (jeton: j, probleme: null);
    if (m['type'] == 'injoignable') return (jeton: null, probleme: 'Cloudflare est injoignable : vérifiez la connexion.');
  } catch (_) {}
  return (jeton: null, probleme: 'Vérification impossible. Réessayez.');
}

/* ================================ Android : fenêtre intégrée ================================ */

class _FenetreAntiRobot extends StatefulWidget {
  const _FenetreAntiRobot({required this.action});
  final String action;

  @override
  State<_FenetreAntiRobot> createState() => _FenetreAntiRobotState();
}

class _FenetreAntiRobotState extends State<_FenetreAntiRobot> {
  late final WebViewController _web;
  String? _probleme;
  bool _rendu = false;

  @override
  void initState() {
    super.initState();
    final adresse = Uri.parse(adresseAntiRobot).replace(queryParameters: {'action': widget.action});
    _web = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setBackgroundColor(Colors.transparent)
      ..addJavaScriptChannel('BTPNatif', onMessageReceived: (m) {
        if (!mounted) return;
        final r = lireMessageAntiRobot(m.message);
        if (r.jeton != null) {
          Navigator.of(context).pop(r.jeton);
        } else {
          setState(() => _probleme = r.probleme);
        }
      })
      ..setNavigationDelegate(NavigationDelegate(
        // Seules la page de vérification et Cloudflare (en HTTPS) peuvent s'ouvrir
        onNavigationRequest: (r) {
          final u = Uri.tryParse(r.url);
          return u != null && u.scheme == 'https' && _hotesAutorises.contains(u.host) ? NavigationDecision.navigate : NavigationDecision.prevent;
        },
        onPageFinished: (_) { if (mounted) setState(() => _rendu = true); },
        onWebResourceError: (e) {
          if (e.isForMainFrame == true && mounted) setState(() => _probleme = 'Page de vérification injoignable : vérifiez la connexion.');
        },
      ));
    final p = _web.platform;
    if (p is AndroidWebViewController) {
      unawaited(p.setAllowFileAccess(false));
      unawaited(p.setAllowContentAccess(false));
      unawaited(p.setMediaPlaybackRequiresUserGesture(true));
    }
    unawaited(_web.loadRequest(adresse));
  }

  @override
  Widget build(BuildContext context) {
    return Center(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 420, maxHeight: 420),
        child: Material(
          color: Marque.encre,
          borderRadius: BorderRadius.circular(24),
          clipBehavior: Clip.antiAlias,
          child: Stack(children: [
            WebViewWidget(controller: _web),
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
    // Rien n'est gardé : cache, stockage et cookies de la fenêtre effacés
    unawaited(_web.clearCache().catchError((_) {}));
    unawaited(_web.clearLocalStorage().catchError((_) {}));
    unawaited(WebViewCookieManager().clearCookies().then((_) {}, onError: (_) {}));
    super.dispose();
  }
}

/* ================================ Windows : navigateur + retour local ================================ */

/// Mini-serveur local qui attend le jeton (testable sans navigateur : voir test/antirobot_test.dart)
class RetourLocal {
  RetourLocal._(this._serveur, this.etat);

  final HttpServer _serveur;

  /// Code à usage unique (32 caractères hexadécimaux)
  final String etat;
  final _jeton = Completer<String?>();

  static Future<RetourLocal> ouvrir() async {
    final s = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    final etat = Noyau.instance.aleatoire(16).map((o) => o.toRadixString(16).padLeft(2, '0')).join();
    final r = RetourLocal._(s, etat);
    s.listen(r._requete, onError: (_) {});
    return r;
  }

  String get adresseRetour => 'http://127.0.0.1:${_serveur.port}/jeton';
  Future<String?> get jeton => _jeton.future;

  Future<void> _requete(HttpRequest req) async {
    final q = req.uri.queryParameters;
    final recu = q['etat'] ?? '';
    final j = q['jeton'] ?? '';
    final bon = req.method == 'GET' && req.uri.path == '/jeton' && !_jeton.isCompleted &&
        Noyau.instance.egal(utf8.encode(recu), utf8.encode(etat)) && j.length >= 10 && j.length < 4096;
    final rep = req.response;
    rep.statusCode = bon ? HttpStatus.ok : HttpStatus.badRequest;
    rep.headers
      ..contentType = ContentType.html
      ..set('Cache-Control', 'no-store')
      ..set('Referrer-Policy', 'no-referrer')
      ..set('X-Content-Type-Options', 'nosniff')
      ..set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
    rep.write(_pageRetour(bon));
    await rep.close();
    if (bon) _jeton.complete(j);
  }

  Future<void> fermer() async {
    if (!_jeton.isCompleted) _jeton.complete(null);
    await _serveur.close(force: true);
  }
}

String _pageRetour(bool ok) => '<!doctype html><html lang="fr"><meta charset="utf-8"><title>Build Tracking Pro</title>'
    '<body style="margin:0;height:100vh;display:grid;place-items:center;background:#0f1b2d;color:#fff;font:16px system-ui,Segoe UI,sans-serif">'
    '<main style="text-align:center;padding:28px;border-radius:22px;background:#16243a;max-width:360px">'
    '<h1 style="font-size:1.2rem;color:${ok ? '#69db7c' : '#ffa8a8'}">${ok ? 'Vérification réussie' : 'Lien invalide'}</h1>'
    '<p style="color:#c3ccda">${ok ? 'Vous pouvez fermer cet onglet et revenir dans Build Tracking Pro.' : 'Relancez la vérification depuis l\'application.'}</p>'
    '</main></body></html>';

Future<String?> _parNavigateur(NavigatorState nav, String action) async {
  final RetourLocal retour;
  try {
    retour = await RetourLocal.ouvrir();
  } catch (_) {
    return null;
  }
  final page = Uri.parse(adresseAntiRobot).replace(queryParameters: {'action': action, 'retour': retour.adresseRetour, 'etat': retour.etat});
  Future<bool> ouvrirPage() => launchUrl(page, mode: LaunchMode.externalApplication).catchError((_) => false);
  final minuterie = Timer(const Duration(minutes: 5), retour.fermer);
  try {
    final ouverte = await ouvrirPage();
    final r = await nav.push<String>(PageRouteBuilder(
      opaque: false,
      barrierDismissible: false,
      barrierColor: Colors.black54,
      pageBuilder: (_, _, _) => _AttenteNavigateur(jeton: retour.jeton, rouvrir: ouvrirPage, ouverte: ouverte),
      transitionsBuilder: _transition,
    ));
    return r;
  } finally {
    minuterie.cancel();
    await retour.fermer();
  }
}

class _AttenteNavigateur extends StatefulWidget {
  const _AttenteNavigateur({required this.jeton, required this.rouvrir, required this.ouverte});
  final Future<String?> jeton;
  final Future<bool> Function() rouvrir;
  final bool ouverte;

  @override
  State<_AttenteNavigateur> createState() => _AttenteNavigateurState();
}

class _AttenteNavigateurState extends State<_AttenteNavigateur> {
  @override
  void initState() {
    super.initState();
    widget.jeton.then((j) {
      if (mounted) Navigator.of(context).pop(j);
    });
  }

  @override
  Widget build(BuildContext context) => Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 420),
          child: Material(
            color: Marque.encre,
            borderRadius: BorderRadius.circular(24),
            child: Padding(
              padding: const EdgeInsets.fromLTRB(26, 28, 26, 18),
              child: Column(mainAxisSize: MainAxisSize.min, children: [
                Container(
                  width: 64, height: 64,
                  decoration: BoxDecoration(shape: BoxShape.circle, color: Marque.accent.withValues(alpha: .15)),
                  child: const Icon(Icons.verified_user_outlined, color: Marque.accent, size: 32),
                ),
                const SizedBox(height: 16),
                const Text('Vérification de sécurité', style: TextStyle(color: Colors.white, fontSize: 19, fontWeight: FontWeight.w700)),
                const SizedBox(height: 8),
                Text(
                  widget.ouverte
                      ? 'Une page Cloudflare s\'est ouverte dans votre navigateur. Cochez la case ; l\'application continue toute seule.'
                      : 'Le navigateur n\'a pas pu s\'ouvrir. Réessayez avec le bouton ci-dessous.',
                  textAlign: TextAlign.center, style: const TextStyle(color: Color(0xFFC3CCDA), height: 1.4),
                ),
                const SizedBox(height: 20),
                const SizedBox(width: 26, height: 26, child: CircularProgressIndicator(strokeWidth: 2.6, color: Colors.white)),
                const SizedBox(height: 18),
                Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                  TextButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Annuler', style: TextStyle(color: Colors.white70))),
                  const SizedBox(width: 8),
                  FilledButton.tonalIcon(onPressed: widget.rouvrir, icon: const Icon(Icons.open_in_new_rounded, size: 18), label: const Text('Rouvrir la page')),
                ]),
              ]),
            ),
          ),
        ),
      );
}
