/// Point d'entrée de Build Tracking Pro (Windows et Android).
///
/// Ordre de démarrage :
///   1. le cœur de sécurité C s'auto-teste (vecteurs officiels SHA-256, HKDF, PBKDF2, AES-GCM, ECDH) :
///      s'il échoue, l'application REFUSE de démarrer (jamais de données traitées par une crypto douteuse) ;
///   2. ouverture du coffre (clé dans le Keystore Android / Windows DPAPI) et des réglages chiffrés ;
///   3. reprise de l'entreprise choisie et affichage de l'écran de connexion (ou de verrouillage).
library;

import 'dart:io';

import 'package:btp_noyau/btp_noyau.dart';
import 'package:flutter/foundation.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';
import 'package:path_provider/path_provider.dart';

import 'app.dart';
import 'securite/coffre.dart';
import 'outils/diagnostic.dart';
import 'outils/journal_essai.dart';
import 'services/session.dart';
import 'ui/ecrans/connexion/ecrans_connexion.dart';
import 'ui/theme.dart';

Future<void> main(List<String> arguments) async {
  WidgetsFlutterBinding.ensureInitialized();
  final essai = JournalEssai.depuis(arguments); // null, sauf pendant l'essai automatique
  // Aucun message technique dans la console en version publiée
  if (kReleaseMode) debugPrint = (String? message, {int? wrapWidth}) {};
  SystemChrome.setSystemUIOverlayStyle(SystemUiOverlayStyle.light.copyWith(statusBarColor: Colors.transparent));
  try {
    await demarrerServices();
    if (essai != null) {
      essai.noter('services');
      Session.instance.addListener(() => essai.noter(Session.instance.etat.name));
      HardwareKeyboard.instance.addHandler((_) {
        essai.noter('clavier');
        return false;
      });
    }
    // Erreurs techniques notées (chiffrées) pour la console de maintenance
    final avant = FlutterError.onError;
    FlutterError.onError = (d) {
      Diagnostic.noter('affichage', d.exception);
      avant?.call(d);
    };
    PlatformDispatcher.instance.onError = (e, _) {
      Diagnostic.noter('asynchrone', e);
      return true;
    };
    runApp(AppBtp(routeur: creerRouteur()));
    await Session.instance.demarrer();
    if (essai?.code case final code?) {
      try {
        await Session.instance.choisirEntreprise(code);
      } catch (e) {
        essai!.noter('erreur : $e');
      }
    }
  } catch (e) {
    essai?.noter('refuse : $e');
    runApp(MaterialApp(
      debugShowCheckedModeBanner: false,
      theme: construireTheme(Brightness.dark),
      home: EcranDemarrage(erreur: 'Démarrage refusé : $e\nRéinstallez l\'application ou contactez la maintenance.'),
    ));
  }
}

/// Ouvre le cœur C, le coffre et les réglages (aussi utilisé par les tests)
Future<void> demarrerServices({GardeCles? cles, Directory? dossier}) async {
  Noyau.instance.verifier();
  final base = dossier ?? Directory('${(await getApplicationSupportDirectory()).path}${Platform.pathSeparator}coffre');
  // Linux ne sert qu'au développement (captures d'écran) : clés en mémoire
  final garde = cles ?? (Platform.isLinux && !kReleaseMode ? GardeClesMemoire() : GardeClesSysteme());
  Coffre.instance = Coffre(cles: garde, dossier: base);
  Reglages.instance = Reglages(Coffre.instance);
  await Reglages.instance.charger();
}
