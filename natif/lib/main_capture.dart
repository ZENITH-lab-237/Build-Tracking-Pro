// ignore_for_file: invalid_use_of_visible_for_testing_member
/// Point d'entrée des CAPTURES D'ÉCRAN (Linux, mode debug) : ouvre l'application sur les données
/// FICTIVES de démonstration, sans serveur. Jamais utilisé par les versions Windows et Android.
///   node outils/exporter_demo.mjs /chemin/demo.json
///   BTP_DEMO=/chemin/demo.json BTP_COMPTE=u_dg BTP_ECRAN=/chantiers/ch_1 flutter run -d linux -t lib/main_capture.dart
library;

import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:image/image.dart' as img;
import 'package:material_ui/material_ui.dart';

import 'app.dart';
import 'donnees/appels.dart';
import 'donnees/messagerie.dart';
import 'outils/format.dart';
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
  if ((env['BTP_ECRAN'] ?? '').startsWith('/messagerie')) {
    _demoMessagerie(comptes, u['id'] as String, demo['chantiers'] as List, saisie: env['BTP_SAISIE'] == '1');
  }
  final routeur = creerRouteur();
  runApp(AppBtp(routeur: routeur));
  await Session.instance.ouvrirPourEssai(const Entreprise(code: code, sigle: 'BTP Démo'), u, comptes);
  final ecran = env['BTP_ECRAN'];
  if (ecran != null) {
    await Future<void>.delayed(const Duration(milliseconds: 400));
    routeur.go(ecran);
  }
  // Écran d'appel de démonstration : BTP_APPEL=entrant | en_ligne
  final etatAppel = env['BTP_APPEL'];
  if (etatAppel != null) {
    await Future<void>.delayed(const Duration(milliseconds: 600));
    final autre = Messagerie.instance.profils.firstWhere((p) => p['role'] == 'chef_chantier');
    Appels.instance.appel = Appel('demo', etatAppel != 'entrant', '${autre['user_id']}', '${autre['nom']}', 'Chef de chantier')
      ..etat = etatAppel == 'entrant' ? EtatAppel.entrant : EtatAppel.enLigne
      ..debut = etatAppel == 'entrant' ? null : DateTime.now().subtract(const Duration(minutes: 2, seconds: 14));
    // ignore: invalid_use_of_protected_member
    Appels.instance.notifyListeners();
  }
}

/// Messagerie de démonstration (données FICTIVES) : groupe de chantier animé, conversations directes,
/// photo, vocal, document, réponse citée, réactions, message épinglé, appel manqué, message supprimé.
void _demoMessagerie(List<Map<String, dynamic>> comptes, String moiLocal, List chantiers, {bool saisie = false}) {
  String uuid(String id) => 'uuid-$id';
  final moi = uuid(moiLocal);
  final profils = [
    for (final c in comptes)
      {'user_id': uuid('${c['id']}'), 'local_id': c['id'], 'nom': c['nom'], 'fonction': c['fonction'], 'role': c['role'], 'chantiers': c['chantiers'] ?? [], 'actif': true},
  ];
  String qui(String role, [int rang = 0]) {
    final l = comptes.where((c) => c['role'] == role && c['id'] != moiLocal).toList();
    return uuid('${(l.isEmpty ? comptes.firstWhere((c) => c['id'] != moiLocal) : l[rang % l.length])['id']}');
  }
  final tous = [for (final p in profils) '${p['user_id']}'];
  final maintenant = DateTime.now();
  DateTime il(int minutes) => maintenant.subtract(Duration(minutes: minutes));
  Map<String, String> lusPar(Iterable<String> l, int minutes) => {for (final u in l) u: il(minutes).toUtc().toIso8601String()};

  final ch = chantiers.first as Map;
  final g = 'grp_chantier_${ch['id']}';
  final chef = qui('chef_chantier'), mag = qui('magasinier'), cdt = qui('conducteur'), qhse = qui('qhse');
  final m1 = Message(id: 'm1', conversationId: g, auteur: chef, texte: 'Coulage de la dalle haute du R+1 terminé. Béton dosé à 350 kg, vibré, cure lancée ✅',
      pieces: [PieceJointe({'genre': 'image', 'nom': 'dalle.jpg', 'taille': 412000, 'chemin': 'demo/dalle.jpg'}, nom: 'dalle.jpg', type: 'image/jpeg')],
      envoyeLe: il(60 * 15), chiffre: true, lectures: lusPar(tous, 60 * 14), recus: tous.toSet(),
      reactions: {cdt: '👏', moi: '👍', qhse: '👏'});
  final m2 = Message(id: 'm2', conversationId: g, auteur: mag, texte: 'Livraison ciment CPJ 42,5 : 120 sacs reçus, bon de livraison signé et rangé au magasin.',
      pieces: const [], envoyeLe: il(140), chiffre: true, lectures: lusPar(tous, 120), recus: tous.toSet());
  final m3 = Message(id: 'm3', conversationId: g, auteur: cdt, texte: 'Merci Thierry. Stockez-les sous bâche sur palettes : pluie annoncée cet après-midi.',
      pieces: const [], envoyeLe: il(128), repondA: 'm2', chiffre: true, lectures: lusPar(tous, 110), recus: tous.toSet(), reactions: {mag: '🙏'});
  final m4 = Message(id: 'm4', conversationId: g, auteur: moi, texte: 'Réunion de chantier à 10 h avec le bureau de contrôle. Présence des chefs d\'équipe obligatoire.',
      pieces: const [], envoyeLe: il(95), chiffre: true, lectures: lusPar(tous.where((u) => u != moi), 80), recus: tous.toSet(), epingleLe: il(94).toIso8601String());
  final m5 = Message(id: 'm5', conversationId: g, auteur: qhse, texte: '',
      pieces: [PieceJointe({'genre': 'audio', 'nom': 'vocal.m4a', 'taille': 168000, 'chemin': 'demo/vocal.m4a', 'duree': 42}, nom: 'vocal.m4a', type: 'audio/mp4')],
      envoyeLe: il(52), chiffre: true, lectures: lusPar(tous, 40), recus: tous.toSet());
  final m6 = Message(id: 'm6', conversationId: g, auteur: chef, texte: 'PV de réception du ferraillage des poteaux, signé par le bureau de contrôle.',
      pieces: [PieceJointe({'genre': 'document', 'nom': 'pv.pdf', 'taille': 286000, 'chemin': 'demo/pv.pdf'}, nom: 'PV-reception-ferraillage-R+2.pdf', type: 'application/pdf')],
      envoyeLe: il(18), chiffre: true, lectures: lusPar([moi], 10), recus: tous.toSet());
  final m7 = Message(id: 'm7', conversationId: g, auteur: moi, texte: 'Parfait, merci Paul. On attaque le coffrage du R+2 lundi ?',
      pieces: const [], envoyeLe: il(6), repondA: 'm6', chiffre: true, lectures: lusPar([chef, cdt], 4), recus: tous.toSet());

  final d1 = 'dir_sec', sec = qui('secretaire');
  final d2 = 'grp_direction', daf = qui('daf');
  final d3 = 'dir_cpt', cpt = qui('comptable');
  final d4 = 'dir_mat', mat = qui('responsable_materiel');
  final d5 = 'dir_chf2', chf2 = qui('chef_chantier', 1);
  Message simple(String id, String conv, String auteur, String texte, int minutes, {List<String> lu = const [], List<PieceJointe> pieces = const [], bool supprime = false}) =>
      Message(id: id, conversationId: conv, auteur: auteur, texte: texte, pieces: pieces, envoyeLe: il(minutes), chiffre: true,
          lectures: lusPar(lu, minutes - 1), recus: {...tous}, supprimePourTous: supprime);
  final fils = <String, List<Message>>{
    g: [m1, m2, m3, m4, m5, m6, m7],
    d1: [simple('s1', d1, moi, 'Bonjour Brigitte, pouvez-vous caler le rendez-vous avec le maître d\'ouvrage ?', 200, lu: [sec]),
         simple('s2', d1, sec, 'Bonjour. C\'est fait : jeudi à 9 h 30, dans nos bureaux.', 31),
         simple('s3', d1, sec, 'Le courrier de relance pour la situation n° 4 est prêt à signer.', 12)],
    d2: [simple('t1', d2, daf, 'Situation de trésorerie au ${aujourdhui()} en pièce jointe.', 44,
        pieces: [PieceJointe({'genre': 'document', 'nom': 'x', 'taille': 98000, 'chemin': 'demo/treso.xlsx'}, nom: 'Tresorerie-decembre.xlsx', type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')])],
    d3: [simple('c1', d3, cpt, 'Les factures fournisseurs de novembre sont toutes rapprochées.', 60 * 26, lu: [moi]),
         Message(id: 'c2', conversationId: d3, auteur: moi, texte: 'Merci, c\'est noté.', pieces: const [], envoyeLe: il(60 * 25), chiffre: true, recus: {cpt})],
    d4: [Message(id: 'a1', conversationId: d4, auteur: mat, texte: '', pieces: [PieceJointe({'genre': 'appel', 'statut': 'manque'})], envoyeLe: il(60 * 30), recus: {moi})],
    d5: [simple('x1', d5, chf2, '', 60 * 50, supprime: true, lu: [moi])],
  };
  Conversation conv(String id, String type, List<String> participants, {String? nom, String? sousTitre, String? chantier, int nonLus = 0}) =>
      Conversation({'id': id, 'type': type, 'nom': nom, 'sous_titre': sousTitre, 'chantier_id': chantier, 'participants': participants},
          dernier: fils[id]?.last, nonLus: nonLus);
  final conversations = [
    conv(g, 'groupe', tous, nom: '${ch['nom']}', sousTitre: 'Chantier', chantier: '${ch['id']}'),
    conv(d1, 'directe', [moi, sec], nonLus: 2),
    conv(d2, 'groupe', [moi, daf, cpt, sec, qui('directeur_technique')], nom: 'Direction', sousTitre: 'Direction générale', nonLus: 1),
    conv(d3, 'directe', [moi, cpt]),
    conv(d4, 'directe', [moi, mat]),
    conv(d5, 'directe', [moi, chf2]),
  ];
  // Photo fictive du chantier (dessinée ici : ciel, immeuble en béton, grue)
  final photo = img.Image(width: 520, height: 400);
  for (var y = 0; y < 400; y++) {
    for (var x = 0; x < 520; x++) {
      final ciel = y < 250;
      photo.setPixelRgb(x, y, ciel ? 120 + y ~/ 4 : 150, ciel ? 170 + y ~/ 6 : 130, ciel ? 225 : 100);
    }
  }
  img.fillRect(photo, x1: 120, y1: 110, x2: 400, y2: 330, color: img.ColorRgb8(180, 180, 175));
  for (var e = 0; e < 3; e++) {
    img.fillRect(photo, x1: 110, y1: 160 + e * 60, x2: 410, y2: 168 + e * 60, color: img.ColorRgb8(120, 120, 118));
    for (var f = 0; f < 5; f++) {
      img.fillRect(photo, x1: 140 + f * 52, y1: 178 + e * 60, x2: 170 + f * 52, y2: 205 + e * 60, color: img.ColorRgb8(70, 90, 110));
    }
  }
  img.fillRect(photo, x1: 440, y1: 40, x2: 452, y2: 330, color: img.ColorRgb8(240, 170, 30));
  img.fillRect(photo, x1: 300, y1: 40, x2: 500, y2: 50, color: img.ColorRgb8(240, 170, 30));
  img.drawLine(photo, x1: 330, y1: 50, x2: 330, y2: 110, color: img.ColorRgb8(40, 40, 40));
  final fichiers = {'demo/dalle.jpg': Uint8List.fromList(img.encodeJpg(photo, quality: 85))};
  Messagerie.instance.activerDemo(
    moi: moi, profils: profils, conversations: conversations, fils: fils, fichiers: fichiers,
    enLigne: {chef, sec, cdt},
    saisies: saisie ? {g: [chef], d1: [sec]} : const {},
  );
}
