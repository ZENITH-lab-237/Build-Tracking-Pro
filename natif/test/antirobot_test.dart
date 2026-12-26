// Retour local de la vérification anti-robot (Windows) : seul le bon code à usage unique est accepté.
import 'dart:io';

import 'package:build_tracking_pro/securite/antirobot.dart';
import 'package:flutter_test/flutter_test.dart';

Future<int> _get(Uri u) async {
  final c = HttpClient();
  try {
    final r = await (await c.getUrl(u)).close();
    await r.drain<void>();
    return r.statusCode;
  } finally {
    c.close(force: true);
  }
}

void main() {
  test('message de la page : jeton accepté, contenus douteux refusés', () {
    expect(lireMessageAntiRobot('{"type":"jeton","jeton":"0.abcdefghijklmnop"}').jeton, '0.abcdefghijklmnop');
    expect(lireMessageAntiRobot('{"type":"jeton","jeton":"court"}').jeton, isNull);
    expect(lireMessageAntiRobot('{"type":"jeton","jeton":"${'x' * 5000}"}').jeton, isNull);
    expect(lireMessageAntiRobot('{"type":"injoignable"}').probleme, contains('injoignable'));
    expect(lireMessageAntiRobot('pas du json').jeton, isNull);
  });

  test('retour local : 127.0.0.1 seulement, bon code exigé, usage unique', () async {
    final r = await RetourLocal.ouvrir();
    expect(r.etat, matches(RegExp(r'^[a-f0-9]{32}$')));
    final base = Uri.parse(r.adresseRetour);
    expect(base.host, '127.0.0.1');
    expect(base.path, '/jeton');

    // Mauvais code, mauvais chemin, jeton trop court : refusés
    expect(await _get(base.replace(queryParameters: {'etat': '0' * 32, 'jeton': 'jeton-valide-123'})), 400);
    expect(await _get(base.replace(path: '/autre', queryParameters: {'etat': r.etat, 'jeton': 'jeton-valide-123'})), 400);
    expect(await _get(base.replace(queryParameters: {'etat': r.etat, 'jeton': 'court'})), 400);

    // Bon code : jeton remis à l'application
    expect(await _get(base.replace(queryParameters: {'etat': r.etat, 'jeton': 'jeton-valide-123'})), 200);
    expect(await r.jeton, 'jeton-valide-123');

    // Deuxième tentative avec le même code : refusée
    expect(await _get(base.replace(queryParameters: {'etat': r.etat, 'jeton': 'autre-jeton-456'})), 400);
    await r.fermer();
  });

  test('retour local : annulation = pas de jeton, serveur fermé', () async {
    final r = await RetourLocal.ouvrir();
    final adresse = Uri.parse(r.adresseRetour);
    await r.fermer();
    expect(await r.jeton, isNull);
    await expectLater(_get(adresse), throwsA(isA<SocketException>()));
  });
}
