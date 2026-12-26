// Connexion rapide sur l'appareil (PIN) : PIN trop simples refusés, jamais gardé en clair, 5 erreurs = PIN effacé,
// comptes techniques exclus (mot de passe + double authentification obligatoires).
import 'dart:io';

import 'package:build_tracking_pro/securite/coffre.dart';
import 'package:build_tracking_pro/securite/deverrouillage.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  late Directory dossier;
  setUp(() {
    dossier = Directory.systemTemp.createTempSync('btp_pin_');
    Coffre.instance = Coffre(cles: GardeClesMemoire(), dossier: dossier);
  });
  tearDown(() => dossier.deleteSync(recursive: true));

  test('PIN trop simples refusés', () async {
    final d = Deverrouillage('DEMO');
    for (final pin in ['1234', '0000', '123456', '12', 'abcd']) {
      expect(d.problemePin(pin), isNotEmpty, reason: pin);
      await expectLater(d.activerPin('u_cdt1', pin), throwsA(isA<ErreurDeverrouillage>()), reason: pin);
    }
    expect(d.problemePin('8152'), isEmpty);
  });

  test('PIN juste accepté, jamais gardé en clair ; 5 erreurs effacent le PIN', () async {
    final d = Deverrouillage('DEMO');
    await d.activerPin('u_cdt1', '815293');
    expect(await d.methodeActive({'id': 'u_cdt1', 'role': 'conducteur'}), MethodeRapide.pin);
    final brut = dossier.listSync(recursive: true).whereType<File>().map((f) => String.fromCharCodes(f.readAsBytesSync())).join();
    expect(brut.contains('815293'), isFalse);
    await d.verifierPin('u_cdt1', '815293');
    for (var i = 1; i < 5; i++) {
      await expectLater(d.verifierPin('u_cdt1', '000111'), throwsA(isA<ErreurDeverrouillage>().having((e) => e.epuise, 'epuise', false)));
    }
    await expectLater(d.verifierPin('u_cdt1', '000111'), throwsA(isA<ErreurDeverrouillage>().having((e) => e.epuise, 'epuise', true)));
    // Même le bon PIN ne marche plus : retour obligatoire au mot de passe
    await expectLater(d.verifierPin('u_cdt1', '815293'), throwsA(isA<ErreurDeverrouillage>()));
    expect(await d.methodeActive({'id': 'u_cdt1', 'role': 'conducteur'}), MethodeRapide.mdp);
  });

  test('une bonne saisie remet le compteur d\'erreurs à zéro', () async {
    final d = Deverrouillage('DEMO');
    await d.activerPin('u_sec', '815293');
    for (var i = 0; i < 4; i++) {
      await expectLater(d.verifierPin('u_sec', '000111'), throwsA(isA<ErreurDeverrouillage>()));
    }
    await d.verifierPin('u_sec', '815293');
    expect((await d.reglage('u_sec'))?['essais'], 0);
  });

  test('comptes techniques : pas de connexion rapide', () async {
    expect(Deverrouillage.permise({'id': 'u_dev', 'role': 'developpeur'}), isFalse);
    expect(Deverrouillage.permise({'id': 'c1', 'role': 'concepteur'}), isFalse);
    expect(Deverrouillage.permise({'id': 'u_cdt1', 'role': 'conducteur'}), isTrue);
    final d = Deverrouillage('DEMO');
    await d.activerPin('u_dev', '815293');
    expect(await d.methodeActive({'id': 'u_dev', 'role': 'developpeur'}), MethodeRapide.mdp);
  });
}
