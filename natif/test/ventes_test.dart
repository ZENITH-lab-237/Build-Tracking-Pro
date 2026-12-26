// Le calcul des ventes de l'application native doit donner EXACTEMENT les mêmes résultats que la
// version web (et que le serveur, qui refuse une vente mal calculée). Référence produite par js/ventes.js :
//   node outils/reference_ventes.mjs > test/ventes_reference.json
import 'dart:convert';
import 'dart:io';

import 'package:build_tracking_pro/donnees/ventes.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  final ref = jsonDecode(File('test/ventes_reference.json').readAsStringSync()) as Map<String, dynamic>;

  test('montant en toutes lettres identique au web', () {
    for (final e in (ref['lettres'] as Map).entries) {
      expect(enLettres(int.parse(e.key as String)), e.value, reason: 'nombre ${e.key}');
    }
  });

  test('totaux HT / TVA / TTC identiques au web (arrondis au franc)', () {
    final cas = ref['cas'] as List, tot = ref['tot'] as List;
    for (var i = 0; i < cas.length; i++) {
      final c = cas[i] as List;
      final t = totauxVente(c[0] as List, c[1] as num, c[2] as num);
      final attendu = tot[i] as Map;
      expect(t.totalHT, attendu['totalHT']);
      expect(t.montantTVA, attendu['montantTVA']);
      expect(t.totalTTC, attendu['totalTTC']);
    }
  });
}
