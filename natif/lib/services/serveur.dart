/// Connexion au serveur Supabase (comptes, base de données, fichiers, temps réel, fonctions serveur).
///
/// Même fonctionnement que js/serveur.js, avec deux renforcements propres aux applications natives :
///   - la session (jetons d'accès) est gardée dans le COFFRE chiffré par le cœur C, jamais en clair ;
///   - l'application n'envoie aucun en-tête « Origin » : les fonctions serveur l'acceptent comme application
///     installée, les règles d'accès (RLS) restent exactement les mêmes que pour le web.
library;

import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:supabase/supabase.dart';

import '../config.dart';
import '../securite/coffre.dart';

/// Résultat d'une connexion au serveur
class ResultatServeur {
  const ResultatServeur({this.profil, this.antirobot = false, this.desactive = false, this.horsLigne = false, this.expiree = false, this.refuse = false});
  final Map<String, dynamic>? profil;
  final bool antirobot, desactive, horsLigne, expiree, refuse;
  bool get ok => profil != null;
}

/// Erreur lisible venue du serveur
class ErreurServeur implements Exception {
  ErreurServeur(this.message, {this.code, this.reseau = false});
  final String message;
  final String? code;
  final bool reseau;
  @override
  String toString() => message;
}

bool estErreurReseau(Object e) =>
    e is SocketException || e is TimeoutException || e is HandshakeException || e is HttpException ||
    (e is AuthRetryableFetchException) || '$e'.contains('ClientException') || '$e'.contains('Failed host lookup');

class ServeurBtp extends ChangeNotifier {
  ServeurBtp._();
  static final ServeurBtp instance = ServeurBtp._();

  final Map<String, SupabaseClient> _clients = {};
  final Map<String, StreamSubscription<AuthState>> _ecoutes = {};
  String _code = '';
  bool _connecte = false;
  bool joignable = true;
  Map<String, dynamic>? profil;
  AuthenticatorAssuranceLevels _niveau = AuthenticatorAssuranceLevels.aal1;
  AuthenticatorAssuranceLevels _niveauSuivant = AuthenticatorAssuranceLevels.aal1;

  String get code => _code;
  Serveur get projet => serveurPour(_code);
  bool get connecte => _connecte;
  bool get estConnecte => _connecte && joignable;

  /// Client Supabase du serveur de l'entreprise (créé à la première utilisation)
  SupabaseClient client([String? code]) {
    final p = serveurPour(code ?? _code);
    return _clients.putIfAbsent(p.nom, () {
      final c = SupabaseClient(p.url, p.cle,
          authOptions: const AuthClientOptions(autoRefreshToken: true, authFlowType: AuthFlowType.implicit),
          headers: {'X-Client-Info': 'build-tracking-pro-natif/$versionApp'});
      // Session gardée dans le coffre chiffré à chaque changement (connexion, jeton renouvelé, code 2FA)
      _ecoutes[p.nom] = c.auth.onAuthStateChange.listen((etat) async {
        final s = etat.session;
        if (etat.event == AuthChangeEvent.signedOut || s == null) {
          await Coffre.instance.supprimer('appareil', 'session_${p.nom}');
        } else {
          await Coffre.instance.ecrire('appareil', 'session_${p.nom}', s.toJson());
        }
      }, onError: (_) {});
      return c;
    });
  }

  /// Ouvre l'entreprise : choisit le serveur (DEMO -> démonstration)
  void choisirEntreprise(String code) {
    if (_code != code) {
      _connecte = false;
      profil = null;
    }
    _code = code;
  }

  Future<T> _delai<T>(Future<T> f, [int secondes = 30]) => f.timeout(Duration(seconds: secondes));

  Future<Map<String, dynamic>?> _chargerProfil() async {
    final u = client().auth.currentUser;
    if (u == null) return null;
    final p = await _delai(client().from('profils').select().eq('user_id', u.id).maybeSingle());
    if (p == null || p['entreprise_code'] != _code) return null;
    return p;
  }

  Future<void> _lireNiveau() async {
    try {
      final r = client().auth.mfa.getAuthenticatorAssuranceLevel();
      _niveau = r.currentLevel ?? AuthenticatorAssuranceLevels.aal1;
      _niveauSuivant = r.nextLevel ?? AuthenticatorAssuranceLevels.aal1;
    } catch (_) {
      _niveau = _niveauSuivant = AuthenticatorAssuranceLevels.aal1;
    }
  }

  /// Ouvre la session serveur avec l'identifiant et le mot de passe (jeton anti-robot pour la production)
  Future<ResultatServeur> connecter(String identifiant, String motDePasse, {String? jetonAntiRobot}) async {
    try {
      await _delai(client().auth.signInWithPassword(
          email: emailPour(identifiant, _code), password: motDePasse, captchaToken: jetonAntiRobot));
      joignable = true;
    } on AuthException catch (e) {
      _connecte = false;
      if (estErreurReseau(e)) { joignable = false; return const ResultatServeur(horsLigne: true); }
      joignable = true;
      if (e.code == 'captcha_failed' || e.message.toLowerCase().contains('captcha')) return const ResultatServeur(antirobot: true);
      if (e.code == 'user_banned' || e.message.toLowerCase().contains('banned')) return const ResultatServeur(desactive: true);
      return const ResultatServeur(refuse: true);
    } catch (e) {
      _connecte = false;
      if (estErreurReseau(e)) { joignable = false; return const ResultatServeur(horsLigne: true); }
      return const ResultatServeur(refuse: true);
    }
    return _apresSession();
  }

  Future<ResultatServeur> _apresSession() async {
    try {
      profil = await _chargerProfil();
    } catch (e) {
      if (estErreurReseau(e)) { joignable = false; return const ResultatServeur(horsLigne: true); }
      profil = null;
    }
    if (profil != null && profil!['actif'] == false) {
      profil = null;
      _connecte = false;
      return const ResultatServeur(desactive: true);
    }
    _connecte = profil != null;
    if (_connecte) noterContact();
    await _lireNiveau();
    notifyListeners();
    return profil == null ? const ResultatServeur(refuse: true) : ResultatServeur(profil: profil);
  }

  /// Reprend la session gardée dans le coffre (au démarrage, au déverrouillage)
  Future<ResultatServeur> restaurer() async {
    final p = projet;
    final gardee = await Coffre.instance.lire('appareil', 'session_${p.nom}');
    if (gardee == null) return const ResultatServeur();
    try {
      await _delai(client().auth.recoverSession(jsonEncode(gardee)), 20);
      joignable = true;
    } on AuthException catch (e) {
      if (estErreurReseau(e)) {
        // Sans réseau : on garde la session pour plus tard, l'application continue avec les données de l'appareil
        joignable = false;
        try { await client().auth.setInitialSession(jsonEncode(gardee)); } catch (_) {}
        await _lireNiveau();
        return const ResultatServeur(horsLigne: true);
      }
      // v0.20 : session fermée par le serveur (7 jours, 72 h sans usage, « déconnecter partout ») -> mot de passe
      await Coffre.instance.supprimer('appareil', 'session_${p.nom}');
      _connecte = false;
      return const ResultatServeur(expiree: true);
    } catch (e) {
      if (estErreurReseau(e)) { joignable = false; return const ResultatServeur(horsLigne: true); }
      return const ResultatServeur();
    }
    return _apresSession();
  }

  /// Relit son profil (rôle, chantiers) pendant l'utilisation : la direction peut l'avoir changé
  Future<Map<String, dynamic>?> rechargerProfil() async {
    if (!estConnecte) return null;
    try {
      final p = await _chargerProfil();
      if (p != null) profil = p;
      return p;
    } catch (e) {
      if (estErreurReseau(e)) joignable = false;
      return null;
    }
  }

  /// Verrouillage : la session reste dans le coffre mais n'est plus utilisée
  void suspendre() {
    _connecte = false;
    profil = null;
    notifyListeners();
  }

  Future<void> deconnecter() async {
    _connecte = false;
    profil = null;
    _niveau = AuthenticatorAssuranceLevels.aal1;
    notifyListeners();
    try {
      await client().auth.signOut(scope: SignOutScope.local);
    } catch (_) {}
    await Coffre.instance.supprimer('appareil', 'session_${projet.nom}');
  }

  /* ------------------------------ 72 heures sans serveur ------------------------------ */

  void noterContact() => Reglages.instance.ecrire('dernier_contact_$_code', DateTime.now().millisecondsSinceEpoch);
  DateTime? dernierContact([String? code]) {
    final ms = Reglages.instance.lire<int>('dernier_contact_${code ?? _code}');
    return ms == null ? null : DateTime.fromMillisecondsSinceEpoch(ms);
  }

  /* ------------------------------ Mot de passe ------------------------------ */

  Future<bool> changerMotDePasse(String nouveau) async {
    if (!estConnecte) return false;
    try {
      await _delai(client().auth.updateUser(UserAttributes(password: nouveau)));
      await _delai(client().rpc('mot_de_passe_choisi'));
      return true;
    } catch (_) {
      return false;
    }
  }

  /// Nouveau mot de passe SANS l'ancien, avec le code de secours vérifié par le serveur (démonstration
  /// seulement, fonction « mot-de-passe-oublie ») ; lève [ErreurServeur]
  Future<void> motDePasseOublie(String identifiant, String codeSecours, String motDePasse) async {
    if (!projet.codeSecours) throw ErreurServeur('Demandez une réinitialisation à la direction ou au support technique.');
    await fonction('mot-de-passe-oublie', {'identifiant': identifiant, 'codeSecours': codeSecours, 'motDePasse': motDePasse});
  }

  /* ------------------------------ Code entreprise ------------------------------ */

  /// Le code existe-t-il ? Renvoie {code, sigle, type}, null si inconnu ; lève [ErreurServeur] sinon
  Future<Map<String, dynamic>?> entrepriseExiste(String code, {String? jeton}) async {
    try {
      final r = await _delai(client(code).functions.invoke('code-entreprise', body: {'code': code, 'jeton': jeton ?? ''}));
      joignable = true;
      final e = (r.data as Map?)?['entreprise'];
      return e is Map<String, dynamic> ? e : null;
    } on FunctionException catch (e) {
      joignable = true;
      final d = e.details;
      throw ErreurServeur(d is Map && d['erreur'] is String ? d['erreur'] as String : 'Serveur indisponible, réessayez.');
    } catch (e) {
      if (estErreurReseau(e)) {
        joignable = false;
        throw ErreurServeur('Pas de réseau : la première ouverture d\'une entreprise demande une connexion.', reseau: true);
      }
      throw ErreurServeur('Serveur indisponible, réessayez.');
    }
  }

  /// Appelle une fonction serveur (gerer-comptes, assistant-ia, serveurs-appel) ; lève [ErreurServeur]
  Future<dynamic> fonction(String nom, Map<String, dynamic> corps, {int secondes = 40}) async {
    try {
      final r = await _delai(client().functions.invoke(nom, body: corps), secondes);
      joignable = true;
      return r.data;
    } on FunctionException catch (e) {
      final d = e.details;
      throw ErreurServeur(d is Map && d['erreur'] is String ? d['erreur'] as String : 'Action refusée par le serveur.', code: '${e.status}');
    } catch (e) {
      if (estErreurReseau(e)) { joignable = false; throw ErreurServeur('Pas de réseau : réessayez plus tard.', reseau: true); }
      throw ErreurServeur('Serveur indisponible, réessayez.');
    }
  }

  /// Appelle une procédure du serveur (RPC) ; lève [ErreurServeur] (message du serveur si refus)
  Future<dynamic> rpc(String nom, [Map<String, dynamic>? params]) async {
    if (!estConnecte) throw ErreurServeur('Connexion au serveur nécessaire.', reseau: true);
    try {
      final r = await _delai(client().rpc(nom, params: params));
      joignable = true;
      return r;
    } on PostgrestException catch (e) {
      throw ErreurServeur(e.message.isNotEmpty && e.code == 'P0001' ? e.message : 'Action refusée par le serveur.', code: e.code);
    } catch (e) {
      if (estErreurReseau(e)) { joignable = false; throw ErreurServeur('Pas de réseau : réessayez plus tard.', reseau: true); }
      rethrow;
    }
  }

  /// Lit une table protégée par les règles du serveur (journal d'audit, entreprises, demandes de support...)
  Future<List<Map<String, dynamic>>> lireTable(String table, {String ordre = 'date', int limite = 100, Map<String, Object>? egal}) async {
    if (!estConnecte) throw ErreurServeur('Connexion au serveur nécessaire.', reseau: true);
    try {
      PostgrestFilterBuilder<List<Map<String, dynamic>>> q = client().from(table).select();
      egal?.forEach((k, v) => q = q.eq(k, v));
      final r = await _delai(q.order(ordre, ascending: false).limit(limite));
      joignable = true;
      return r;
    } on PostgrestException {
      throw ErreurServeur('Lecture refusée par le serveur.');
    } catch (e) {
      if (estErreurReseau(e)) { joignable = false; throw ErreurServeur('Pas de réseau : réessayez plus tard.', reseau: true); }
      rethrow;
    }
  }

  /* ------------------------------ Double authentification ------------------------------ */

  bool get doubleAuthFaite => _connecte && _niveau == AuthenticatorAssuranceLevels.aal2;
  bool get doubleAuthActivee => _niveauSuivant == AuthenticatorAssuranceLevels.aal2;
  bool get codeDemande => _connecte && _niveauSuivant == AuthenticatorAssuranceLevels.aal2 && _niveau != AuthenticatorAssuranceLevels.aal2;

  Future<Factor?> facteurConfigure() async {
    final r = await _delai(client().auth.mfa.listFactors());
    for (final f in r.totp) {
      if (f.status == FactorStatus.verified) return f;
    }
    return null;
  }

  /// Première configuration : renvoie l'identifiant du facteur, le QR code (SVG) et le secret à saisir à la main
  Future<({String id, String qrSvg, String secret})> preparerDoubleAuth() async {
    final liste = await _delai(client().auth.mfa.listFactors());
    for (final f in liste.all.where((f) => f.status != FactorStatus.verified)) {
      await client().auth.mfa.unenroll(f.id);
    }
    final now = DateTime.now().toIso8601String().substring(0, 16);
    final r = await _delai(client().auth.mfa.enroll(factorType: FactorType.totp, issuer: 'Build Tracking Pro', friendlyName: 'Build Tracking Pro $now'));
    final totp = r.totp;
    if (totp == null) throw ErreurServeur('Configuration impossible pour le moment. Réessayez.');
    var svg = totp.qrCode;
    final i = svg.indexOf('<svg');
    if (i > 0) svg = Uri.decodeComponent(svg.substring(i));
    return (id: r.id, qrSvg: svg, secret: totp.secret);
  }

  /// Vérifie un code à 6 chiffres (3 essais si le réseau change d'adresse en cours de route)
  Future<void> verifierCode(String factorId, String code) async {
    AuthException? derniere;
    for (var essai = 0; essai < 3; essai++) {
      try {
        await _delai(client().auth.mfa.challengeAndVerify(factorId: factorId, code: code.replaceAll(RegExp(r'\s'), '')));
        derniere = null;
        break;
      } on AuthException catch (e) {
        derniere = e;
        if (e.code != 'mfa_ip_address_mismatch') break;
      }
    }
    if (derniere != null) {
      if (derniere.code == 'mfa_ip_address_mismatch') throw ErreurServeur('Réseau instable (adresse changeante). Ressaisissez le code', reseau: true);
      if (derniere.statusCode == '429') throw ErreurServeur('Trop d\'essais : patientez une minute');
      throw ErreurServeur('Code incorrect ou expiré. Utilisez le code affiché en ce moment');
    }
    await _lireNiveau();
    if (_niveau != AuthenticatorAssuranceLevels.aal2) throw ErreurServeur('Vérification incomplète. Réessayez.');
    if (profil?['role'] == 'concepteur') {
      unawaited(client().rpc('noter_connexion_concepteur', params: {'p_appareil': 'Application ${Platform.operatingSystem} $versionApp'}).then((_) {}, onError: (_) {}));
    }
    notifyListeners();
  }

  Future<void> desactiverDoubleAuth() async {
    if (Regles.rolesDoubleAuthObligatoire.contains(profil?['role'])) throw ErreurServeur('Obligatoire pour ce compte.');
    final f = await facteurConfigure();
    if (f == null) return;
    try {
      await _delai(client().auth.mfa.unenroll(f.id));
    } catch (_) {
      throw ErreurServeur('Désactivation impossible : reconnectez-vous avec votre code puis réessayez.');
    }
    try { await client().auth.refreshSession(); } catch (_) {}
    await _lireNiveau();
    notifyListeners();
  }
}

/// Message clair pour une erreur PostgREST (mêmes règles que messageServeur() du web)
String messageErreur(Object e, [String parDefaut = 'Action impossible pour le moment. Réessayez.']) {
  if (e is ErreurServeur) return e.message;
  if (e is PostgrestException) {
    const lisibles = ['P0001', '42501', '22023', '23514', '23503'];
    final technique = RegExp(r'(relation|column|function|syntax|violates|constraint|null value|duplicate key|permission denied for)', caseSensitive: false);
    if (lisibles.contains(e.code) && e.message.length <= 300 && !technique.hasMatch(e.message)) return e.message;
    if (e.code == '42501') return 'Action non autorisée pour votre compte.';
    return parDefaut;
  }
  if (estErreurReseau(e)) return 'Pas de réseau : réessayez plus tard.';
  return parDefaut;
}
