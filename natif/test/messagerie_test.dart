// Messagerie : mêmes règles de communication que le web (js/messagerie-regles.js, toutes les paires de comptes
// de démonstration), sonnerie générée valide.
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:build_tracking_pro/donnees/appels.dart';
import 'package:build_tracking_pro/donnees/messagerie.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('règles « qui peut écrire à qui » identiques au web', () async {
    final dossier = Directory.systemTemp.createTempSync('btp_regles_');
    addTearDown(() => dossier.deleteSync(recursive: true));
    final demo = '${dossier.path}/demo.json';
    final e = await Process.run('node', ['outils/exporter_demo.mjs', demo]);
    expect(e.exitCode, 0, reason: '${e.stderr}');
    final r = await Process.run('node', ['outils/reference_regles.mjs', demo]);
    expect(r.exitCode, 0, reason: '${r.stderr}');
    final web = jsonDecode('${r.stdout}') as Map<String, dynamic>;
    final comptes = [for (final u in (jsonDecode(File(demo).readAsStringSync()) as Map)['utilisateurs'] as List) Map<String, dynamic>.from(u as Map)];
    // Côté natif, les profils du serveur portent user_id (ici l'identifiant interne suffit)
    Map<String, dynamic> profil(Map<String, dynamic> u) => {...u, 'user_id': u['id']};
    var paires = 0;
    for (final a in comptes) {
      for (final b in comptes) {
        final natif = refusEcrire(profil(a), profil(b)) == null;
        expect(natif, web['${a['id']}>${b['id']}'], reason: '${a['id']} -> ${b['id']}');
        paires++;
      }
    }
    expect(paires, greaterThan(400));
  });

  test('sonnerie : fichier WAV valide (en-tête RIFF, 16 kHz mono 16 bits)', () {
    final w = sonnerieWav(entrant: true);
    final d = ByteData.sublistView(w);
    expect(String.fromCharCodes(w.sublist(0, 4)), 'RIFF');
    expect(String.fromCharCodes(w.sublist(8, 12)), 'WAVE');
    expect(d.getUint32(24, Endian.little), 16000);
    expect(d.getUint16(22, Endian.little), 1);
    expect(d.getUint32(40, Endian.little), w.length - 44);
  });
}
