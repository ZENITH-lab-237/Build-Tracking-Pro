/// Chiffrement de BOUT EN BOUT de la messagerie — compatible octet pour octet avec l'application web (js/e2e.js).
///
/// Même principe que WhatsApp : le serveur transporte les messages mais NE PEUT PAS LES LIRE.
///   1. Chaque appareil a sa paire de clés P-256, tirée par le cœur C. La clé PRIVÉE ne quitte jamais l'appareil :
///      elle est rangée dans le coffre chiffré (clé dans Android Keystore / Windows DPAPI). La clé PUBLIQUE est
///      publiée sur le serveur (table cles_appareils).
///   2. Chaque message a sa clé AES-256-GCM tirée au hasard ; elle est « emballée » pour chaque appareil de chaque
///      participant : ECDH entre une clé ÉPHÉMÈRE (jetée après l'envoi) et la clé publique de l'appareil,
///      HKDF-SHA-256 (sel « uuid/appareil », info « btp-e2e-v1 »), puis AES-GCM.
///   3. Le serveur ne reçoit que le texte chiffré, l'enveloppe { v, alg, eph, iv, cles } et des fichiers chiffrés
///      (nom et type réels voyagent DANS la partie chiffrée).
///
/// Toute la cryptographie est faite par le cœur C (Mbed TLS) ; les clés temporaires sont effacées après usage.
/// Compatibilité vérifiée dans les DEUX sens contre le vrai js/e2e.js (test/e2e_test.dart + outils/reference_e2e.mjs).
library;

import 'dart:convert';
import 'dart:typed_data';

import 'package:btp_noyau/btp_noyau.dart';

const versionE2e = 1;
const algorithmeE2e = 'P256-HKDF-AESGCM';
final _infoHkdf = utf8.encode('btp-e2e-v1');

/// Clé d'un appareil : la mienne (avec la clé privée) ou celle d'un collègue (publique seulement)
class CleAppareil {
  const CleAppareil({required this.userId, required this.appareilId, required this.publique, this.prive});
  final String userId;
  final String appareilId;

  /// Clé publique au format JWK { kty, crv, x, y } (comme Web Crypto)
  final Map<String, dynamic> publique;
  final Uint8List? prive;

  String get adresse => '$userId/$appareilId';
}

/// Résultat d'un déchiffrement
class Dechiffre {
  const Dechiffre({this.contenu, this.cle, this.erreur});
  final Map<String, dynamic>? contenu;

  /// Clé du message (fichiers joints, modification du message)
  final Uint8List? cle;

  /// 'autre_appareil' : message chiffré avant que cet appareil ait sa clé ; 'illisible' : contenu altéré
  final String? erreur;
}

class E2e {
  E2e._();
  static Noyau get _n => Noyau.instance;

  static String b64(List<int> o) => base64.encode(o);
  static Uint8List deB64(String s) => base64.decode(s);
  static String b64url(List<int> o) => base64Url.encode(o).replaceAll('=', '');
  static Uint8List deB64url(String s) => base64Url.decode(base64Url.normalize(s));

  /// Clé publique brute (65 octets, 0x04 || x || y) -> JWK
  static Map<String, dynamic> jwk(Uint8List publique) =>
      {'kty': 'EC', 'crv': 'P-256', 'x': b64url(publique.sublist(1, 33)), 'y': b64url(publique.sublist(33, 65))};

  /// JWK -> clé publique brute ; lève FormatException si elle est mal formée
  static Uint8List publiqueBrute(Map jwk) {
    final x = deB64url('${jwk['x']}'), y = deB64url('${jwk['y']}');
    if (x.length != 32 || y.length != 32) throw const FormatException('Clé publique invalide');
    return Uint8List.fromList([4, ...x, ...y]);
  }

  /// Nouvelle clé de message (32 octets de hasard)
  static Uint8List nouvelleCle() => _n.aleatoire(32);

  static Uint8List _emballage(Uint8List secret, String adresse) => _n.hkdf(secret, utf8.encode(adresse), _infoHkdf);

  /// Chiffre [contenu] (ex. { t: texte, p: [{ nom, type, iv }] }) pour tous les [appareils]
  static ({String texte, Map<String, dynamic> chiffre, Uint8List cle}) chiffrer(Map<String, dynamic> contenu, List<CleAppareil> appareils, [Uint8List? cle]) {
    if (appareils.isEmpty) throw StateError('Aucune clé de chiffrement');
    final k = cle ?? nouvelleCle();
    final iv = _n.aleatoire(12);
    final texte = _n.chiffrer(k, iv, utf8.encode(jsonEncode(contenu)));
    // Clé éphémère : sert à cet envoi seulement, puis elle est effacée
    final eph = _n.genererP256();
    final cles = <String, String>{};
    try {
      for (final a in appareils) {
        try {
          final secret = _n.secretP256(eph.prive, publiqueBrute(a.publique));
          final kEmb = _emballage(secret, a.adresse);
          secret.fillRange(0, secret.length, 0);
          final ivk = _n.aleatoire(12);
          cles[a.adresse] = '${b64(ivk)}.${b64(_n.chiffrer(kEmb, ivk, k))}';
          kEmb.fillRange(0, kEmb.length, 0);
        } catch (_) {
          // Clé publique invalide : cet appareil est ignoré (comme le web)
        }
      }
      return (
        texte: b64(texte),
        chiffre: {'v': versionE2e, 'alg': algorithmeE2e, 'eph': jwk(eph.publique), 'iv': b64(iv), 'cles': cles},
        cle: k,
      );
    } finally {
      eph.prive.fillRange(0, 32, 0);
    }
  }

  /// Clé du message pour CET appareil (null si le message n'a pas été chiffré pour lui)
  static Uint8List? cleDuMessage(Map chiffre, CleAppareil moi) {
    final entree = (chiffre['cles'] as Map?)?[moi.adresse];
    if (entree is! String || moi.prive == null) return null;
    final morceaux = entree.split('.');
    if (morceaux.length != 2) throw const FormatException('Enveloppe invalide');
    final secret = _n.secretP256(moi.prive!, publiqueBrute(chiffre['eph'] as Map));
    final k = _emballage(secret, moi.adresse);
    secret.fillRange(0, secret.length, 0);
    try {
      return _n.dechiffrer(k, deB64(morceaux[0]), deB64(morceaux[1]));
    } finally {
      k.fillRange(0, k.length, 0);
    }
  }

  /// Déchiffre un message reçu
  static Dechiffre dechiffrer(String texte, Map? chiffre, CleAppareil moi) {
    if (chiffre == null) return const Dechiffre(erreur: 'illisible');
    try {
      final cle = cleDuMessage(chiffre, moi);
      if (cle == null) return const Dechiffre(erreur: 'autre_appareil');
      final clair = _n.dechiffrer(cle, deB64('${chiffre['iv']}'), deB64(texte));
      return Dechiffre(contenu: Map<String, dynamic>.from(jsonDecode(utf8.decode(clair)) as Map), cle: cle);
    } catch (_) {
      return const Dechiffre(erreur: 'illisible');
    }
  }

  /// Fichier joint : chiffré avec la clé du message (vecteur d'initialisation propre à chaque fichier)
  static ({Uint8List octets, String iv}) chiffrerFichier(List<int> clair, Uint8List cle) {
    final iv = _n.aleatoire(12);
    return (octets: _n.chiffrer(cle, iv, clair), iv: b64(iv));
  }

  static Uint8List dechiffrerFichier(List<int> chiffre, Uint8List cle, String iv) => _n.dechiffrer(cle, deB64(iv), chiffre);

  /// Code de sécurité : 60 chiffres (12 groupes de 5) calculés à partir des clés publiques des deux personnes.
  /// Les deux appareils affichent le MÊME code ; si quelqu'un (même le serveur) substituait une clé, ils différeraient.
  static String codeSecurite(List<CleAppareil> cles) {
    final morceaux = [for (final c in cles) '${c.userId}:${c.publique['x']}:${c.publique['y']}']..sort();
    final e = _n.sha256(utf8.encode(morceaux.join('|')));
    return [
      for (var i = 0; i < 12; i++) ((((e[i * 2] << 16) | (e[i * 2 + 1] << 8) | e[(i + 12) % 32]) % 100000)).toString().padLeft(5, '0'),
    ].join(' ');
  }
}
