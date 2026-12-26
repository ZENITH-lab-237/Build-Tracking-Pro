/// Cœur de sécurité de Build Tracking Pro (C + Mbed TLS), vu depuis Dart.
///
/// Toutes les fonctions prennent et rendent des [Uint8List]. Les copies faites en mémoire native pour
/// parler au C sont EFFACÉES (btp_effacer) avant d'être libérées : aucun secret ne traîne dans le tas natif.
/// Les erreurs du C deviennent des [ErreurNoyau] lisibles.
library;

import 'dart:convert';
import 'dart:ffi';
import 'dart:typed_data';

import 'package:ffi/ffi.dart';

import 'src/liaisons.dart';

/// Erreur renvoyée par le cœur C
class ErreurNoyau implements Exception {
  ErreurNoyau(this.code, this.operation);
  final int code;
  final String operation;

  /// Données altérées ou mauvaise clé (AES-GCM)
  bool get authentification => code == -4;

  /// Clé publique ou privée invalide
  bool get cleInvalide => code == -5;

  @override
  String toString() => 'ErreurNoyau($operation, code $code)';
}

/// Résultat du contrôle du vrai type d'un fichier
enum VerdictFichier {
  ok, vide, programmeWindows, programmeLinux, programmeMac, script, texteBinaire, pageWeb, typeRefuse, nonConforme;

  bool get accepte => this == VerdictFichier.ok;

  /// Phrase à afficher (mêmes messages que l'application web, js/fichiers-surs.js)
  String message(String nom) {
    final ext = nom.contains('.') ? nom.split('.').last.toLowerCase() : '';
    return switch (this) {
      VerdictFichier.ok => '',
      VerdictFichier.vide => '« $nom » est vide.',
      VerdictFichier.programmeWindows => '« $nom » est en réalité un programme Windows : envoi refusé.',
      VerdictFichier.programmeLinux => '« $nom » est en réalité un programme Linux : envoi refusé.',
      VerdictFichier.programmeMac => '« $nom » est en réalité un programme Mac : envoi refusé.',
      VerdictFichier.script => '« $nom » est en réalité un script : envoi refusé.',
      VerdictFichier.texteBinaire => '« $nom » n\'est pas un vrai fichier texte (contenu binaire) : envoi refusé.',
      VerdictFichier.pageWeb => '« $nom » contient une page web ou un script : envoi refusé.',
      VerdictFichier.typeRefuse => '« $nom » : type de fichier non accepté.',
      VerdictFichier.nonConforme => '« $nom » ne correspond pas à un vrai fichier .$ext (fichier renommé ou abîmé) : envoi refusé.',
    };
  }
}

/// Paire de clés P-256 (clé privée brute 32 octets, clé publique non compressée 65 octets)
class PaireP256 {
  PaireP256(this.prive, this.publique);
  final Uint8List prive;
  final Uint8List publique;
}

/// Accès au cœur. Une seule instance : [Noyau.instance].
class Noyau {
  Noyau._();
  static final Noyau instance = Noyau._();

  static const tailleCle = 32, tailleIv = 12, tailleTag = 16, surcoutScelle = 29;

  bool _verifie = false;

  /// Version du cœur, ex. « 1.0.0 (Mbed TLS 3.6.5) »
  String get version => btpVersion().cast<Utf8>().toDartString();

  /// Auto-test (vecteurs officiels). À appeler au démarrage : lève une erreur si le cœur est défaillant.
  void verifier() {
    if (_verifie) return;
    final r = btpAutoTest();
    if (r != 0) throw ErreurNoyau(r, 'auto_test');
    _verifie = true;
  }

  /// [n] octets de hasard cryptographique
  Uint8List aleatoire(int n) => _avec([], n, (p, s) => btpAleatoire(s, n), 'aleatoire');

  /// SHA-256
  Uint8List sha256(List<int> donnees) =>
      _avec([donnees], 32, (p, s) => btpSha256(p[0], donnees.length, s), 'sha256');

  /// Comparaison en temps constant
  bool egal(List<int> a, List<int> b) {
    if (a.length != b.length) return false;
    if (a.isEmpty) return true;
    return _natif([a, b], (p) => btpEgal(p[0], p[1], a.length)) == 1;
  }

  /// PBKDF2-HMAC-SHA-256
  Uint8List pbkdf2(List<int> mdp, List<int> sel, int iterations, [int longueur = 32]) =>
      _avec([mdp, sel], longueur, (p, s) => btpPbkdf2Sha256(p[0], mdp.length, p[1], sel.length, iterations, s, longueur), 'pbkdf2');

  /// HKDF-SHA-256
  Uint8List hkdf(List<int> secret, List<int> sel, List<int> info, [int longueur = 32]) => _avec([secret, sel, info], longueur,
      (p, s) => btpHkdfSha256(p[0], secret.length, p[1], sel.length, p[2], info.length, s, longueur), 'hkdf');

  /// AES-256-GCM : renvoie chiffré || tag (comme Web Crypto)
  Uint8List chiffrer(List<int> cle, List<int> iv, List<int> clair, {List<int> aad = const []}) {
    _taille(cle, tailleCle, 'clé');
    _taille(iv, tailleIv, 'iv');
    return _avec([cle, iv, aad, clair], clair.length + tailleTag,
        (p, s) => btpAesGcmChiffrer(p[0], p[1], p[2], aad.length, p[3], clair.length, s), 'chiffrer');
  }

  /// AES-256-GCM : [entree] = chiffré || tag. Lève [ErreurNoyau] (authentification) si les données ont été modifiées.
  Uint8List dechiffrer(List<int> cle, List<int> iv, List<int> entree, {List<int> aad = const []}) {
    _taille(cle, tailleCle, 'clé');
    _taille(iv, tailleIv, 'iv');
    if (entree.length < tailleTag) throw ErreurNoyau(-1, 'dechiffrer');
    return _avec([cle, iv, aad, entree], entree.length - tailleTag,
        (p, s) => btpAesGcmDechiffrer(p[0], p[1], p[2], aad.length, p[3], entree.length, s), 'dechiffrer');
  }

  /// Chiffrement local : version || iv (hasard) || chiffré || tag
  Uint8List sceller(List<int> cle, List<int> clair, {List<int> aad = const []}) {
    _taille(cle, tailleCle, 'clé');
    return _avec([cle, aad, clair], clair.length + surcoutScelle,
        (p, s) => btpSceller(p[0], p[1], aad.length, p[2], clair.length, s), 'sceller');
  }

  Uint8List desceller(List<int> cle, List<int> scelle, {List<int> aad = const []}) {
    _taille(cle, tailleCle, 'clé');
    if (scelle.length < surcoutScelle) throw ErreurNoyau(-4, 'desceller');
    return _avec([cle, aad, scelle], scelle.length - surcoutScelle,
        (p, s) => btpDesceller(p[0], p[1], aad.length, p[2], scelle.length, s), 'desceller');
  }

  /// Nouvelle paire de clés P-256
  PaireP256 genererP256() {
    final prive = calloc<Uint8>(32), pub = calloc<Uint8>(65);
    try {
      final r = btpP256Generer(prive, pub);
      if (r != 0) throw ErreurNoyau(r, 'p256_generer');
      return PaireP256(Uint8List.fromList(prive.asTypedList(32)), Uint8List.fromList(pub.asTypedList(65)));
    } finally {
      btpEffacer(prive.cast(), 32);
      calloc.free(prive);
      calloc.free(pub);
    }
  }

  /// Clé publique d'une clé privée P-256
  Uint8List publiqueP256(List<int> prive) {
    _taille(prive, 32, 'clé privée');
    return _avec([prive], 65, (p, s) => btpP256Publique(p[0], s), 'p256_publique');
  }

  /// Secret ECDH (32 octets) ; la clé publique reçue est vérifiée par le C
  Uint8List secretP256(List<int> prive, List<int> publiqueAutre) {
    _taille(prive, 32, 'clé privée');
    _taille(publiqueAutre, 65, 'clé publique');
    return _avec([prive, publiqueAutre], 32, (p, s) => btpP256Secret(p[0], p[1], s), 'p256_secret');
  }

  /// Vrai type d'un fichier : [debut] = ses premiers octets (8 Ko conseillés)
  VerdictFichier verifierFichier(String nom, List<int> debut) {
    final ext = nom.contains('.') ? nom.split('.').last : '';
    final e = ext.toNativeUtf8();
    try {
      final r = debut.isEmpty ? btpVerifierFichier(e.cast(), nullptr, 0) : _natif([debut], (p) => btpVerifierFichier(e.cast(), p[0], debut.length));
      return VerdictFichier.values[r.clamp(0, VerdictFichier.values.length - 1)];
    } finally {
      calloc.free(e);
    }
  }

  /// Solidité d'un mot de passe : '' si correct, sinon la règle à respecter (mêmes phrases que le web)
  String soliditeMotDePasse(String mdp) {
    final r = _texte(mdp, (p) => btpSoliditeMdp(p));
    return switch (r) {
      0 => '',
      1 => 'Au moins 10 caractères.',
      2 => 'Mélangez minuscules et majuscules.',
      3 => 'Ajoutez au moins un chiffre.',
      _ => 'Ajoutez au moins un symbole (@, #, !, ...).',
    };
  }

  /// PIN choisi : '' si correct, sinon le problème (mêmes phrases que le web)
  String verifierPin(String pin) {
    final r = _texte(pin, (p) => btpVerifierPin(p));
    return switch (r) {
      0 => '',
      1 => 'Le code PIN doit faire 4 à 6 chiffres.',
      2 => 'Évitez un PIN fait d\'un seul chiffre répété.',
      3 => 'Évitez une suite de chiffres (1234, 9876…).',
      _ => 'Évitez une année (date de naissance…).',
    };
  }

  /* ------------------------------ mécanique mémoire ------------------------------ */

  static void _taille(List<int> v, int attendu, String quoi) {
    if (v.length != attendu) throw ArgumentError('$quoi : $attendu octets attendus, ${v.length} reçus');
  }

  /// Copie les entrées en mémoire native, appelle [f], efface tout avant de libérer
  static int _natif(List<List<int>> entrees, int Function(List<Pointer<Uint8>>) f) {
    final ptrs = <Pointer<Uint8>>[];
    try {
      for (final e in entrees) {
        final p = calloc<Uint8>(e.isEmpty ? 1 : e.length);
        if (e.isNotEmpty) p.asTypedList(e.length).setAll(0, e);
        ptrs.add(p);
      }
      return f(ptrs);
    } finally {
      for (var i = 0; i < ptrs.length; i++) {
        btpEffacer(ptrs[i].cast(), entrees[i].isEmpty ? 1 : entrees[i].length);
        calloc.free(ptrs[i]);
      }
    }
  }

  /// Comme [_natif] avec un tampon de sortie de [n] octets
  static Uint8List _avec(List<List<int>> entrees, int n, int Function(List<Pointer<Uint8>>, Pointer<Uint8>) f, String op) {
    final s = calloc<Uint8>(n == 0 ? 1 : n);
    try {
      final r = _natif(entrees, (p) => f(p, s));
      if (r != 0) throw ErreurNoyau(r, op);
      return Uint8List.fromList(s.asTypedList(n));
    } finally {
      btpEffacer(s.cast(), n == 0 ? 1 : n);
      calloc.free(s);
    }
  }

  static int _texte(String t, int Function(Pointer<Char>) f) {
    final octets = utf8.encode(t);
    final p = calloc<Uint8>(octets.length + 1);
    try {
      p.asTypedList(octets.length).setAll(0, octets);
      p[octets.length] = 0;
      return f(p.cast());
    } finally {
      btpEffacer(p.cast(), octets.length + 1);
      calloc.free(p);
    }
  }
}
