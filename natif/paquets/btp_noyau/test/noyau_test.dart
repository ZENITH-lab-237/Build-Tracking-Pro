// Tests du cœur C vu depuis Dart : vecteurs officiels, refus des données modifiées, et compatibilité
// EXACTE avec l'application web (vecteurs produits par Web Crypto : outils/vecteurs_webcrypto.mjs).
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:btp_noyau/btp_noyau.dart';
import 'package:test/test.dart';

Uint8List b64u(String s) => base64Url.decode(base64Url.normalize(s));
Uint8List hex(String h) => Uint8List.fromList([for (var i = 0; i < h.length; i += 2) int.parse(h.substring(i, i + 2), radix: 16)]);
final n = Noyau.instance;

void main() {
  final vecteurs = jsonDecode(File('test/vecteurs_webcrypto.json').readAsStringSync()) as Map<String, dynamic>;

  test('auto-test et version', () {
    n.verifier();
    expect(n.version, contains('Mbed TLS 3.6.5'));
  });

  test('hasard : longueur et variété', () {
    final a = n.aleatoire(32), b = n.aleatoire(32);
    expect(a.length, 32);
    expect(n.egal(a, b), isFalse);
    expect(n.aleatoire(5000).length, 5000);
  });

  test('SHA-256 (FIPS 180-2)', () {
    expect(n.sha256(utf8.encode('abc')), hex('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'));
    expect(n.sha256([]), hex('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'));
  });

  test('AES-GCM : aller-retour, données modifiées refusées, mauvaise clé refusée', () {
    final cle = n.aleatoire(32), iv = n.aleatoire(12);
    final clair = utf8.encode('Budget lot gros œuvre : 12 500 000 FCFA');
    final c = n.chiffrer(cle, iv, clair, aad: utf8.encode('contexte'));
    expect(n.dechiffrer(cle, iv, c, aad: utf8.encode('contexte')), clair);
    final altere = Uint8List.fromList(c)..[2] ^= 1;
    expect(() => n.dechiffrer(cle, iv, altere, aad: utf8.encode('contexte')), throwsA(isA<ErreurNoyau>().having((e) => e.authentification, 'authentification', true)));
    expect(() => n.dechiffrer(n.aleatoire(32), iv, c, aad: utf8.encode('contexte')), throwsA(isA<ErreurNoyau>()));
    expect(() => n.dechiffrer(cle, iv, c, aad: utf8.encode('autre')), throwsA(isA<ErreurNoyau>()));
    expect(n.dechiffrer(cle, iv, n.chiffrer(cle, iv, [])), isEmpty);
  });

  test('scellé local : iv neuf à chaque fois, version vérifiée', () {
    final cle = n.aleatoire(32);
    final a = n.sceller(cle, utf8.encode('x')), b = n.sceller(cle, utf8.encode('x'));
    expect(a.length, 1 + 29);
    expect(n.egal(a, b), isFalse);
    expect(utf8.decode(n.desceller(cle, a)), 'x');
    expect(() => n.desceller(cle, Uint8List.fromList(a)..[0] = 2), throwsA(isA<ErreurNoyau>()));
    expect(() => n.desceller(cle, a.sublist(0, 10)), throwsA(isA<ErreurNoyau>()));
  });

  test('ECDH P-256 : les deux côtés trouvent le même secret ; clé hors courbe refusée', () {
    final a = n.genererP256(), b = n.genererP256();
    expect(a.publique[0], 4);
    expect(n.publiqueP256(a.prive), a.publique);
    expect(n.secretP256(a.prive, b.publique), n.secretP256(b.prive, a.publique));
    final faux = Uint8List.fromList(b.publique)..[64] ^= 1;
    expect(() => n.secretP256(a.prive, faux), throwsA(isA<ErreurNoyau>().having((e) => e.cleInvalide, 'cleInvalide', true)));
    expect(() => n.publiqueP256(Uint8List(32)), throwsA(isA<ErreurNoyau>())); // clé privée nulle interdite
  });

  test('web -> natif : empreinte de mot de passe identique (PBKDF2, 600 000 itérations)', () {
    final m = vecteurs['mdp'] as Map<String, dynamic>;
    final h = n.pbkdf2(utf8.encode(m['motDePasse'] as String), base64.decode(m['sel'] as String), m['iterations'] as int);
    expect(base64.encode(h), m['hash']);
  });

  test('web -> natif : message chiffré de bout en bout lu par le cœur C', () {
    final e = vecteurs['e2e'] as Map<String, dynamic>;
    final dest = e['destinataire'] as Map<String, dynamic>;
    final chiffre = e['chiffre'] as Map<String, dynamic>;
    final prive = b64u(dest['d'] as String);
    final eph = chiffre['eph'] as Map<String, dynamic>;
    final ephPub = Uint8List.fromList([4, ...b64u(eph['x'] as String), ...b64u(eph['y'] as String)]);
    final secret = n.secretP256(prive, ephPub);
    final id = '${dest['uuid']}/${dest['appareil']}';
    final kw = n.hkdf(secret, utf8.encode(id), utf8.encode('btp-e2e-v1'));
    final parts = ((chiffre['cles'] as Map)[id] as String).split('.');
    final cleMessage = n.dechiffrer(kw, base64.decode(parts[0]), base64.decode(parts[1]));
    final clair = n.dechiffrer(cleMessage, base64.decode(chiffre['iv'] as String), base64.decode(e['texte'] as String));
    expect(jsonDecode(utf8.decode(clair)), e['contenu']);
    final f = e['fichier'] as Map<String, dynamic>;
    expect(utf8.decode(n.dechiffrer(cleMessage, base64.decode(f['iv'] as String), base64.decode(f['donnees'] as String))), f['clair']);
  });

  test('natif -> web : message produit par le cœur C (relu par Node dans outils/verifier_noyau.py)', () {
    final e = vecteurs['e2e'] as Map<String, dynamic>;
    final dest = e['destinataire'] as Map<String, dynamic>;
    final destPub = Uint8List.fromList([4, ...b64u(dest['x'] as String), ...b64u(dest['y'] as String)]);
    final id = '${dest['uuid']}/${dest['appareil']}';
    final cleMessage = n.aleatoire(32), iv = n.aleatoire(12), ivk = n.aleatoire(12);
    const texte = 'Réponse depuis l\'application Android : bien reçu ✅';
    final eph = n.genererP256();
    final kw = n.hkdf(n.secretP256(eph.prive, destPub), utf8.encode(id), utf8.encode('btp-e2e-v1'));
    String b64url(List<int> o) => base64Url.encode(o).replaceAll('=', '');
    final sortie = {
      'destinataire': dest,
      'texte': base64.encode(n.chiffrer(cleMessage, iv, utf8.encode(jsonEncode({'t': texte})))),
      'chiffre': {
        'v': 1, 'alg': 'P256-HKDF-AESGCM', 'iv': base64.encode(iv),
        'eph': {'kty': 'EC', 'crv': 'P-256', 'x': b64url(eph.publique.sublist(1, 33)), 'y': b64url(eph.publique.sublist(33))},
        'cles': {id: '${base64.encode(ivk)}.${base64.encode(n.chiffrer(kw, ivk, cleMessage))}'},
      },
      'attendu': texte,
    };
    final chemin = Platform.environment['BTP_SORTIE_NATIF'];
    if (chemin != null) File(chemin).writeAsStringSync(jsonEncode(sortie));
  });

  test('code de sécurité identique au web', () {
    final c = vecteurs['codeSecurite'] as Map<String, dynamic>;
    final morceaux = [for (final k in c['cles'] as List) '${k['user_id']}:${k['cle_publique']['x']}:${k['cle_publique']['y']}']..sort();
    final emp = n.sha256(utf8.encode(morceaux.join('|')));
    final groupes = [for (var i = 0; i < 12; i++) (((emp[i * 2] << 16) | (emp[i * 2 + 1] << 8) | emp[(i + 12) % 32]) % 100000).toString().padLeft(5, '0')];
    expect(groupes.join(' '), c['code']);
  });

  group('vrai type des fichiers (mêmes règles que js/fichiers-surs.js)', () {
    final zip = [0x50, 0x4b, 0x03, 0x04, 1, 2, 3];
    test('acceptés', () {
      expect(n.verifierFichier('devis.pdf', utf8.encode('%PDF-1.7\n...')), VerdictFichier.ok);
      expect(n.verifierFichier('plan.DOCX', zip), VerdictFichier.ok);
      expect(n.verifierFichier('photo.jpg', [0xff, 0xd8, 0xff, 0xe0]), VerdictFichier.ok);
      expect(n.verifierFichier('photo.png', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]), VerdictFichier.ok);
      expect(n.verifierFichier('img.webp', [...utf8.encode('RIFF'), 0, 0, 0, 0, ...utf8.encode('WEBPVP8 ')]), VerdictFichier.ok);
      expect(n.verifierFichier('notes.txt', utf8.encode('\uFEFFBonjour équipe')), VerdictFichier.ok);
      expect(n.verifierFichier('plan.dwg', utf8.encode('AC1032')), VerdictFichier.ok);
    });
    test('refusés', () {
      expect(n.verifierFichier('devis.pdf', [0x4d, 0x5a, 0x90, 0]), VerdictFichier.programmeWindows);
      expect(n.verifierFichier('devis.pdf', [0x7f, 0x45, 0x4c, 0x46]), VerdictFichier.programmeLinux);
      expect(n.verifierFichier('a.txt', utf8.encode('#!/bin/sh')), VerdictFichier.script);
      expect(n.verifierFichier('a.txt', utf8.encode('  <SCRIPT>alert(1)</script>')), VerdictFichier.pageWeb);
      expect(n.verifierFichier('a.csv', [0x41, 0, 0x42]), VerdictFichier.texteBinaire);
      expect(n.verifierFichier('devis.pdf', utf8.encode('<html>')), VerdictFichier.nonConforme);
      expect(n.verifierFichier('virus.exe', [1, 2]), VerdictFichier.typeRefuse);
      expect(n.verifierFichier('vide.pdf', []), VerdictFichier.vide);
      expect(VerdictFichier.nonConforme.message('devis.pdf'), contains('vrai fichier .pdf'));
    });
  });

  test('mots de passe et PIN : mêmes règles que le web', () {
    expect(n.soliditeMotDePasse('Court1!'), 'Au moins 10 caractères.');
    expect(n.soliditeMotDePasse('toutminuscule1!'), 'Mélangez minuscules et majuscules.');
    expect(n.soliditeMotDePasse('SansChiffre!!'), 'Ajoutez au moins un chiffre.');
    expect(n.soliditeMotDePasse('SansSymbole12'), contains('symbole'));
    expect(n.soliditeMotDePasse('Chantier@Douala2026'), '');
    expect(n.soliditeMotDePasse('Ééééé12Aaé'), ''); // accents = symboles, comme /[^A-Za-z0-9]/
    expect(n.verifierPin('12a4'), contains('4 à 6 chiffres'));
    expect(n.verifierPin('7777'), contains('répété'));
    expect(n.verifierPin('3456'), contains('suite'));
    expect(n.verifierPin('6543'), contains('suite'));
    expect(n.verifierPin('1987'), contains('année'));
    expect(n.verifierPin('2580'), '');
    expect(n.verifierPin('193746'), '');
  });

  test('comparaison en temps constant', () {
    expect(n.egal([1, 2, 3], [1, 2, 3]), isTrue);
    expect(n.egal([1, 2, 3], [1, 2, 4]), isFalse);
    expect(n.egal([1, 2], [1, 2, 3]), isFalse);
  });
}
