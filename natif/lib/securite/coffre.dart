/// Coffre local : TOUT ce que l'application garde sur l'appareil est chiffré par le cœur C (AES-256-GCM).
///
/// - Une clé de 32 octets par « espace » (une par entreprise, plus une pour les réglages de l'appareil),
///   tirée au hasard par le cœur C et gardée dans le coffre du SYSTÈME : Android Keystore (puce de sécurité
///   quand le téléphone en a une) ou Windows DPAPI (lié au compte Windows de la personne).
/// - Chaque fichier est scellé avec son nom comme « donnée associée » : on ne peut pas échanger deux
///   fichiers chiffrés entre eux sans que l'ouverture échoue.
/// - EFFACER UNE ENTREPRISE détruit d'abord sa clé : ses fichiers deviennent illisibles pour toujours,
///   puis ils sont supprimés (déconnexion complète, compte désactivé, 72 h sans serveur).
/// - Écriture « atomique » (fichier temporaire puis renommage) : une coupure de courant ne laisse jamais un
///   fichier à moitié écrit.
library;

import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:btp_noyau/btp_noyau.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// Où sont rangées les clés (le coffre du système en vrai, la mémoire dans les tests)
abstract class GardeCles {
  Future<String?> lire(String cle);
  Future<void> ecrire(String cle, String valeur);
  Future<void> effacer(String cle);
}

class GardeClesSysteme implements GardeCles {
  // Android : clé RSA générée DANS le Keystore (non extractible) qui protège la clé du stockage, données en
  // AES-GCM. Ne pas choisir AES_GCM_NoPadding comme clé du Keystore : ce composant la lie alors à
  // l'empreinte ou au code du téléphone (demande à chaque ouverture, clé perdue si on ajoute une empreinte)
  // et elle est inutilisable sur un téléphone sans code. Le verrouillage de l'application est géré à part.
  // resetOnError: false : une erreur passagère du Keystore ne doit JAMAIS effacer les clés (et donc les
  // saisies pas encore envoyées) ; l'erreur est affichée et on peut réessayer.
  static const _s = FlutterSecureStorage(
    aOptions: AndroidOptions(
      resetOnError: false,
      keyCipherAlgorithm: KeyCipherAlgorithm.RSA_ECB_OAEPwithSHA_256andMGF1Padding,
      storageCipherAlgorithm: StorageCipherAlgorithm.AES_GCM_NoPadding,
    ),
    wOptions: WindowsOptions(),
  );

  @override
  Future<String?> lire(String cle) => _s.read(key: cle);
  @override
  Future<void> ecrire(String cle, String valeur) => _s.write(key: cle, value: valeur);
  @override
  Future<void> effacer(String cle) => _s.delete(key: cle);
}

class GardeClesMemoire implements GardeCles {
  final Map<String, String> valeurs = {};
  @override
  Future<String?> lire(String cle) async => valeurs[cle];
  @override
  Future<void> ecrire(String cle, String valeur) async => valeurs[cle] = valeur;
  @override
  Future<void> effacer(String cle) async => valeurs.remove(cle);
}

class Coffre {
  Coffre({required this.cles, required this.dossier});
  final GardeCles cles;
  final Directory dossier;

  static late Coffre instance;
  final _n = Noyau.instance;
  final Map<String, Uint8List> _clesEnMemoire = {};
  final Map<String, Future<Uint8List>> _clesEnCours = {};
  final Map<String, Future<void>> _ecritures = {};

  static final _nomValide = RegExp(r'^[A-Za-z0-9_-]{1,80}$');

  String _verifier(String nom) {
    if (!_nomValide.hasMatch(nom)) throw ArgumentError('Nom de coffre invalide : $nom');
    return nom;
  }

  File _fichier(String espace, String nom) => File('${dossier.path}${Platform.pathSeparator}${_verifier(espace)}${Platform.pathSeparator}${_verifier(nom)}.btp');
  List<int> _aad(String espace, String nom) => utf8.encode('btp|$espace|$nom');

  /// Clé de l'espace. Les demandes simultanées attendent la MÊME ouverture : sinon chacune créerait sa clé
  /// et les fichiers scellés avec une clé remplacée seraient perdus.
  Future<Uint8List> _cle(String espace) async =>
      _clesEnMemoire[espace] ?? await (_clesEnCours[espace] ??= _ouvrirCle(espace).whenComplete(() { _clesEnCours.remove(espace); }));

  Future<Uint8List> _ouvrirCle(String espace) async {
    final nomCle = 'btp_cle_${_verifier(espace)}';
    final texte = await cles.lire(nomCle);
    Uint8List cle;
    if (texte == null) {
      cle = _n.aleatoire(32);
      await cles.ecrire(nomCle, base64.encode(cle));
    } else {
      cle = base64.decode(texte);
      if (cle.length != 32) throw StateError('Clé du coffre abîmée');
    }
    return _clesEnMemoire[espace] = cle;
  }

  /// L'espace a-t-il déjà une clé ? (entreprise déjà ouverte sur cet appareil)
  Future<bool> existe(String espace) async => _clesEnMemoire.containsKey(espace) || await cles.lire('btp_cle_${_verifier(espace)}') != null;

  Future<Uint8List?> lireOctets(String espace, String nom) async {
    final f = _fichier(espace, nom);
    if (!await f.exists()) return null;
    final scelle = await f.readAsBytes();
    try {
      return _n.desceller(await _cle(espace), scelle, aad: _aad(espace, nom));
    } on ErreurNoyau {
      // Fichier altéré ou clé détruite : il est ignoré (jamais de données douteuses à l'écran)
      return null;
    }
  }

  Future<void> ecrireOctets(String espace, String nom, List<int> clair) {
    final cleFichier = '$espace/$nom';
    final precedente = _ecritures[cleFichier] ?? Future.value();
    final suivante = precedente.then((_) async {
      final f = _fichier(espace, nom);
      await f.parent.create(recursive: true);
      final scelle = _n.sceller(await _cle(espace), clair, aad: _aad(espace, nom));
      final tmp = File('${f.path}.tmp');
      await tmp.writeAsBytes(scelle, flush: true);
      await tmp.rename(f.path);
    });
    _ecritures[cleFichier] = suivante.catchError((_) {});
    return suivante;
  }

  Future<Object?> lire(String espace, String nom) async {
    final o = await lireOctets(espace, nom);
    if (o == null) return null;
    try {
      return jsonDecode(utf8.decode(o));
    } catch (_) {
      return null;
    } finally {
      o.fillRange(0, o.length, 0);
    }
  }

  Future<void> ecrire(String espace, String nom, Object? valeur) => ecrireOctets(espace, nom, utf8.encode(jsonEncode(valeur)));

  Future<void> supprimer(String espace, String nom) async {
    await (_ecritures['$espace/$nom'] ?? Future.value());
    final f = _fichier(espace, nom);
    if (await f.exists()) await f.delete();
  }

  /// Rend l'espace illisible pour toujours (clé détruite), puis efface ses fichiers
  Future<void> effacerEspace(String espace) async {
    final cle = _clesEnMemoire.remove(espace);
    cle?.fillRange(0, cle.length, 0);
    await cles.effacer('btp_cle_${_verifier(espace)}');
    final d = Directory('${dossier.path}${Platform.pathSeparator}$espace');
    if (await d.exists()) await d.delete(recursive: true);
  }

  /// Oublie les clés gardées en mémoire (verrouillage) ; elles seront relues dans le coffre du système
  void oublierClesEnMemoire() {
    for (final c in _clesEnMemoire.values) {
      c.fillRange(0, c.length, 0);
    }
    _clesEnMemoire.clear();
  }
}

/// Petits réglages de l'appareil (thème, dernière entreprise, identifiant d'appareil...), chiffrés eux aussi
class Reglages {
  Reglages(this._coffre);
  final Coffre _coffre;
  static late Reglages instance;
  Map<String, dynamic> _v = {};
  Timer? _minuterie;

  Future<void> charger() async {
    final lu = await _coffre.lire('appareil', 'reglages');
    _v = lu is Map<String, dynamic> ? lu : {};
  }

  T? lire<T>(String cle) {
    final v = _v[cle];
    return v is T ? v : null;
  }

  void ecrire(String cle, Object? valeur) {
    if (valeur == null) {
      _v.remove(cle);
    } else {
      _v[cle] = valeur;
    }
    _minuterie?.cancel();
    _minuterie = Timer(const Duration(milliseconds: 250), enregistrer);
  }

  Future<void> enregistrer() {
    _minuterie?.cancel();
    return _coffre.ecrire('appareil', 'reglages', _v);
  }
}
