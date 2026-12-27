// Coffre local chiffré (AES-256-GCM par le cœur C) : rien en clair sur le disque, fichier altéré ignoré,
// fichiers échangés refusés (nom lié au chiffrement), espace effacé = illisible pour toujours, noms piégés refusés.
import 'dart:io';

import 'package:build_tracking_pro/securite/coffre.dart';
import 'package:flutter_test/flutter_test.dart';

/// Coffre du système lent (le Keystore d'Android met parfois plus d'une seconde)
class GardeClesLente extends GardeClesMemoire {
  int ecritures = 0;
  @override
  Future<String?> lire(String cle) => Future.delayed(const Duration(milliseconds: 20), () => super.lire(cle));
  @override
  Future<void> ecrire(String cle, String valeur) {
    ecritures++;
    return Future.delayed(const Duration(milliseconds: 20), () => super.ecrire(cle, valeur));
  }
}

void main() {
  late Directory dossier;
  late GardeClesMemoire cles;
  late Coffre coffre;

  setUp(() {
    dossier = Directory.systemTemp.createTempSync('btp_coffre_');
    cles = GardeClesMemoire();
    coffre = Coffre(cles: cles, dossier: dossier);
  });
  tearDown(() => dossier.deleteSync(recursive: true));

  File fichier(String espace, String nom) => File('${dossier.path}/$espace/$nom.btp');

  test('aller-retour et aucune donnée en clair sur le disque', () async {
    await coffre.ecrire('DEMO', 'chantiers', [{'id': 'ch_1', 'nom': 'Immeuble fictif Akwa'}]);
    expect(await coffre.lire('DEMO', 'chantiers'), [{'id': 'ch_1', 'nom': 'Immeuble fictif Akwa'}]);
    final brut = String.fromCharCodes(fichier('DEMO', 'chantiers').readAsBytesSync());
    expect(brut.contains('Akwa'), isFalse);
    expect(cles.valeurs.keys, contains('btp_cle_DEMO'));
  });

  test('premières écritures simultanées : une seule clé, tout reste lisible au démarrage suivant', () async {
    final lentes = GardeClesLente();
    final c = Coffre(cles: lentes, dossier: dossier);
    await Future.wait([for (var i = 0; i < 6; i++) c.ecrire('DEMO', 'fichier$i', 'contenu $i')]);
    expect(lentes.ecritures, 1);
    final apres = Coffre(cles: lentes, dossier: dossier); // application relancée
    for (var i = 0; i < 6; i++) {
      expect(await apres.lire('DEMO', 'fichier$i'), 'contenu $i');
    }
  });

  test('fichier altéré : ignoré (jamais de données douteuses)', () async {
    await coffre.ecrire('DEMO', 'depenses', {'montant': 150000});
    final f = fichier('DEMO', 'depenses');
    final octets = f.readAsBytesSync();
    octets[octets.length ~/ 2] ^= 0x01;
    f.writeAsBytesSync(octets);
    expect(await coffre.lire('DEMO', 'depenses'), isNull);
  });

  test('deux fichiers échangés : refusés (le nom est lié au chiffrement)', () async {
    await coffre.ecrire('DEMO', 'a', 'contenu A');
    await coffre.ecrire('DEMO', 'b', 'contenu B');
    final a = fichier('DEMO', 'a').readAsBytesSync();
    fichier('DEMO', 'a').writeAsBytesSync(fichier('DEMO', 'b').readAsBytesSync());
    fichier('DEMO', 'b').writeAsBytesSync(a);
    expect(await coffre.lire('DEMO', 'a'), isNull);
    expect(await coffre.lire('DEMO', 'b'), isNull);
  });

  test('copie d\'une entreprise à l\'autre : refusée (clé et espace différents)', () async {
    await coffre.ecrire('SCCP', 'chantiers', 'secret SCCP');
    await coffre.ecrire('DEMO', 'chantiers', 'démo');
    fichier('DEMO', 'chantiers').writeAsBytesSync(fichier('SCCP', 'chantiers').readAsBytesSync());
    expect(await coffre.lire('DEMO', 'chantiers'), isNull);
  });

  test('effacer un espace : clé détruite, fichiers supprimés, une copie gardée reste illisible', () async {
    await coffre.ecrire('DEMO', 'rapports', 'rapport fictif');
    final copie = fichier('DEMO', 'rapports').readAsBytesSync();
    await coffre.effacerEspace('DEMO');
    expect(cles.valeurs.containsKey('btp_cle_DEMO'), isFalse);
    expect(Directory('${dossier.path}/DEMO').existsSync(), isFalse);
    // Quelqu'un avait copié le fichier : le remettre ne sert à rien, la nouvelle clé est différente
    fichier('DEMO', 'rapports')..parent.createSync(recursive: true)..writeAsBytesSync(copie);
    expect(await coffre.lire('DEMO', 'rapports'), isNull);
  });

  test('après verrouillage (clés oubliées en mémoire), les données se relisent avec la clé du système', () async {
    await coffre.ecrire('DEMO', 'reglages', {'theme': 'sombre'});
    coffre.oublierClesEnMemoire();
    expect(await coffre.lire('DEMO', 'reglages'), {'theme': 'sombre'});
  });

  test('noms piégés refusés (sortie du dossier, séparateurs)', () async {
    for (final nom in ['../evil', 'a/b', r'a\b', '', 'x' * 81, 'é']) {
      expect(() => coffre.ecrire('DEMO', nom, 1), throwsArgumentError, reason: nom);
      expect(() => coffre.lire(nom, 'x'), throwsArgumentError, reason: nom);
    }
  });

  test('écritures rapprochées : la dernière gagne, fichier jamais à moitié écrit', () async {
    await Future.wait([for (var i = 0; i < 20; i++) coffre.ecrire('DEMO', 'compteur', i)]);
    expect(await coffre.lire('DEMO', 'compteur'), 19);
    expect(File('${fichier('DEMO', 'compteur').path}.tmp').existsSync(), isFalse);
  });
}
