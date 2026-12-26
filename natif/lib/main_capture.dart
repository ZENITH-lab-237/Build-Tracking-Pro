// ignore_for_file: invalid_use_of_visible_for_testing_member
/// Point d'entrée des CAPTURES D'ÉCRAN (Linux, mode debug) : ouvre l'application sur les données
/// FICTIVES de démonstration, sans serveur. Jamais utilisé par les versions Windows et Android.
///   node outils/exporter_demo.mjs /chemin/demo.json
///   BTP_DEMO=/chemin/demo.json BTP_COMPTE=u_dg BTP_ECRAN=/chantiers/ch_1 flutter run -d linux -t lib/main_capture.dart
library;

import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:material_ui/material_ui.dart';

import 'app.dart';
import 'main.dart' show demarrerServices;
import 'securite/coffre.dart';
import 'services/session.dart';

Future<void> main() async {
  if (kReleaseMode || !Platform.isLinux) throw StateError('Captures : Linux en mode debug uniquement');
  WidgetsFlutterBinding.ensureInitialized();
  final env = Platform.environment;
  // Erreurs d'affichage écrites tout de suite dans un fichier (la sortie standard est perdue à la capture)
  final journal = File(env['BTP_ERREURS'] ?? '${Directory.systemTemp.path}/btp_erreurs.log');
  FlutterError.onError = (d) {
    journal.writeAsStringSync('${d.toString().split('\n').take(25).join('\n')}\n\n', mode: FileMode.append, flush: true);
    FlutterError.presentError(d);
  };
  final dossier = await Directory.systemTemp.createTemp('btp_capture_');
  await demarrerServices(cles: GardeClesMemoire(), dossier: dossier);
  if (env['BTP_THEME'] != null) Reglages.instance.ecrire('theme', env['BTP_THEME']);

  final demo = jsonDecode(await File(env['BTP_DEMO'] ?? 'demo.json').readAsString()) as Map<String, dynamic>;
  const code = 'DEMO';
  for (final e in demo.entries) {
    if (e.key == 'utilisateurs') continue;
    await Coffre.instance.ecrire(code, 'col_${e.key}', {for (final d in e.value as List) (d as Map)['id']: d});
  }
  final comptes = [for (final u in demo['utilisateurs'] as List) Map<String, dynamic>.from(u as Map)];
  final u = comptes.firstWhere((c) => c['id'] == (env['BTP_COMPTE'] ?? 'u_dg'));
  final routeur = creerRouteur();
  runApp(AppBtp(routeur: routeur));
  await Session.instance.ouvrirPourEssai(const Entreprise(code: code, sigle: 'BTP Démo'), u, comptes);
  final ecran = env['BTP_ECRAN'];
  if (ecran != null) {
    await Future<void>.delayed(const Duration(milliseconds: 400));
    routeur.go(ecran);
  }
}
