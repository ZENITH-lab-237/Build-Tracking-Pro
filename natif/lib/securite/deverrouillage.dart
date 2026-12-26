/// Connexion rapide sur CET appareil (mêmes règles que js/deverrouillage.js) :
///   - « pin »       : code PIN de 4 à 6 chiffres (sans réseau) ; empreinte PBKDF2 600 000 itérations par le cœur C ;
///   - « biometrie » : empreinte digitale / visage (Android) ou Windows Hello ;
///   - « code »      : code à 6 chiffres de l'application d'authentification, vérifié par le SERVEUR.
/// Limites : 5 erreurs de PIN (ou 3 refus d'empreinte) -> méthode effacée ; au plus 7 jours après la dernière
/// connexion par mot de passe ; comptes techniques exclus. Tout est rangé dans le coffre chiffré de l'appareil.
library;

import 'dart:convert';

import 'package:btp_noyau/btp_noyau.dart';
import 'package:local_auth/local_auth.dart';

import '../config.dart';
import 'coffre.dart';

enum MethodeRapide { mdp, pin, biometrie, code }

const libellesMethodes = {
  MethodeRapide.mdp: 'Mot de passe seulement',
  MethodeRapide.pin: 'Code PIN',
  MethodeRapide.biometrie: 'Empreinte digitale, visage ou Windows Hello',
  MethodeRapide.code: 'Code de l\'application d\'authentification',
};

class ErreurDeverrouillage implements Exception {
  ErreurDeverrouillage(this.message, {this.epuise = false});
  final String message;
  /// Trop d'erreurs : la méthode est effacée, le mot de passe devient obligatoire
  final bool epuise;
  @override
  String toString() => message;
}

class Deverrouillage {
  Deverrouillage(this.code);
  final String code;
  final _n = Noyau.instance;
  final _auth = LocalAuthentication();

  String _nom(String userId) => 'deverrouillage_${userId.replaceAll(RegExp(r'[^A-Za-z0-9_-]'), '_')}';

  Future<Map<String, dynamic>?> reglage(String userId) async {
    final r = await Coffre.instance.lire(code, _nom(userId));
    return r is Map<String, dynamic> ? r : null;
  }

  Future<void> _enregistrer(String userId, Map<String, dynamic> r) => Coffre.instance.ecrire(code, _nom(userId), r);
  Future<void> effacer(String userId) => Coffre.instance.supprimer(code, _nom(userId));

  static bool permise(Map<String, dynamic>? u) => u != null && !Regles.rolesDoubleAuthObligatoire.contains(u['role']);

  Future<MethodeRapide> methodeActive(Map<String, dynamic>? u) async {
    if (!permise(u)) return MethodeRapide.mdp;
    final r = await reglage(u!['id'] as String);
    return MethodeRapide.values.firstWhere((m) => m.name == r?['methode'], orElse: () => MethodeRapide.mdp);
  }

  /* ------------------------------ PIN ------------------------------ */

  /// Problème éventuel d'un PIN choisi (« trop simple »...) ; vide s'il convient
  String problemePin(String pin) => _n.verifierPin(pin);

  Future<void> activerPin(String userId, String pin) async {
    final probleme = _n.verifierPin(pin);
    if (probleme.isNotEmpty) throw ErreurDeverrouillage(probleme);
    final sel = _n.aleatoire(16);
    final hash = _n.pbkdf2(utf8.encode(pin), sel, Regles.iterationsPbkdf2);
    await _enregistrer(userId, {'methode': 'pin', 'pin': {'sel': base64.encode(sel), 'hash': base64.encode(hash)}, 'essais': 0});
  }

  Future<void> verifierPin(String userId, String pin) async {
    final r = await reglage(userId);
    final p = r?['pin'];
    if (r == null || p is! Map) throw ErreurDeverrouillage('Aucun PIN sur cet appareil.', epuise: true);
    final calcule = _n.pbkdf2(utf8.encode(pin), base64.decode(p['sel'] as String), Regles.iterationsPbkdf2);
    if (_n.egal(calcule, base64.decode(p['hash'] as String))) {
      await _enregistrer(userId, {...r, 'essais': 0});
      return;
    }
    final essais = ((r['essais'] as num?) ?? 0).toInt() + 1;
    if (essais >= Regles.maxEssaisPin) {
      await effacer(userId);
      throw ErreurDeverrouillage('${Regles.maxEssaisPin} erreurs : le PIN est effacé. Connectez-vous avec le mot de passe.', epuise: true);
    }
    await _enregistrer(userId, {...r, 'essais': essais});
    throw ErreurDeverrouillage('PIN incorrect. Encore ${Regles.maxEssaisPin - essais} essai(s).');
  }

  /* ------------------------------ Empreinte / visage / Windows Hello ------------------------------ */

  Future<bool> biometrieDisponible() async {
    try {
      return await _auth.isDeviceSupported() && (await _auth.getAvailableBiometrics()).isNotEmpty;
    } catch (_) {
      return false;
    }
  }

  Future<bool> _demanderBiometrie(String raison) async {
    try {
      return await _auth.authenticate(localizedReason: raison, biometricOnly: true, persistAcrossBackgrounding: true);
    } catch (_) {
      return false;
    }
  }

  Future<void> activerBiometrie(String userId) async {
    if (!await biometrieDisponible()) throw ErreurDeverrouillage('Aucun capteur d\'empreinte ou de visage utilisable sur cet appareil.');
    if (!await _demanderBiometrie('Confirmez pour activer la connexion par empreinte')) throw ErreurDeverrouillage('Activation annulée.');
    await _enregistrer(userId, {'methode': 'biometrie', 'essais': 0});
  }

  Future<void> verifierBiometrie(String userId) async {
    final r = await reglage(userId);
    if (r == null) throw ErreurDeverrouillage('Empreinte non configurée.', epuise: true);
    if (await _demanderBiometrie('Déverrouiller Build Tracking Pro')) {
      await _enregistrer(userId, {...r, 'essais': 0});
      return;
    }
    final essais = ((r['essais'] as num?) ?? 0).toInt() + 1;
    if (essais >= Regles.maxEssaisBiometrie) {
      await effacer(userId);
      throw ErreurDeverrouillage('Empreinte refusée ${Regles.maxEssaisBiometrie} fois : connectez-vous avec le mot de passe.', epuise: true);
    }
    await _enregistrer(userId, {...r, 'essais': essais});
    throw ErreurDeverrouillage('Empreinte non reconnue. Réessayez.');
  }

  /* ------------------------------ Code de l'application d'authentification ------------------------------ */

  Future<void> activerCode(String userId) => _enregistrer(userId, {'methode': 'code', 'essais': 0});
  Future<void> revenirAuMotDePasse(String userId) => effacer(userId);
}
