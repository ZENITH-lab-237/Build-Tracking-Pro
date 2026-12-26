// Sauvegarde chiffrée de la console de maintenance : aller-retour, mauvaise phrase et fichier modifié refusés.
import 'dart:convert';

import 'package:build_tracking_pro/ui/ecrans/modules/maintenance.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('sauvegarde chiffrée : aller-retour, mauvaise phrase, fichier modifié', () {
    const contenu = '{"application":"Build Tracking Pro","donnees":{"chantiers":[{"id":"ch_1","nom":"Immeuble fictif"}]}}';
    const phrase = 'Une phrase longue et fictive 2026 !';
    final f = chiffrerSauvegarde(contenu, phrase);
    expect(f['format'], formatSauvegardeChiffree);
    expect(jsonEncode(f).contains('Immeuble'), isFalse, reason: 'le contenu ne doit pas apparaître en clair');
    expect(dechiffrerSauvegarde(Map<String, dynamic>.from(jsonDecode(jsonEncode(f)) as Map), phrase), contenu);
    expect(() => dechiffrerSauvegarde(f, 'mauvaise phrase'), throwsA(anything));
    final octets = base64.decode('${f['donnees']}');
    octets[3] ^= 1;
    expect(() => dechiffrerSauvegarde({...f, 'donnees': base64.encode(octets)}, phrase), throwsA(anything));
    expect(() => dechiffrerSauvegarde({...f, 'iterations': 10}, phrase), throwsA(isA<FormatException>()));
  });
}
