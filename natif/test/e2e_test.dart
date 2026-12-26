// Chiffrement de bout en bout : l'application native et l'application web (le VRAI js/e2e.js, lancé dans Node)
// se comprennent dans les deux sens, et affichent le même code de sécurité.
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:btp_noyau/btp_noyau.dart';
import 'package:build_tracking_pro/securite/e2e.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  final n = Noyau.instance;
  final dossier = Directory.systemTemp.createTempSync('btp_e2e_');
  tearDownAll(() => dossier.deleteSync(recursive: true));

  // Appareil natif de l'essai (clé privée fixe, uniquement pour ce test)
  final priveNatif = Uint8List.fromList(List.generate(32, (i) => (i * 7 + 3) & 0xff));
  final jwkNatif = E2e.jwk(n.publiqueP256(priveNatif));
  const uuidNatif = '22222222-2222-4222-8222-222222222222';
  final moi = CleAppareil(userId: uuidNatif, appareilId: 'appareil-natif-1', publique: jwkNatif, prive: priveNatif);

  test('aller-retour natif : texte, fichier, appareil oublié, message altéré', () {
    final autre = n.genererP256();
    final lui = CleAppareil(userId: 'u2', appareilId: 'a2', publique: E2e.jwk(autre.publique), prive: autre.prive);
    final c = E2e.chiffrer({'t': 'Livraison ciment 14 h', 'p': <Object>[]}, [moi, lui]);
    expect(c.chiffre['v'], 1);
    expect((c.chiffre['cles'] as Map).keys, containsAll(['$uuidNatif/appareil-natif-1', 'u2/a2']));
    expect(E2e.dechiffrer(c.texte, c.chiffre, lui).contenu?['t'], 'Livraison ciment 14 h');
    final f = E2e.chiffrerFichier(utf8.encode('photo'), c.cle);
    expect(utf8.decode(E2e.dechiffrerFichier(f.octets, c.cle, f.iv)), 'photo');

    final etranger = n.genererP256();
    expect(E2e.dechiffrer(c.texte, c.chiffre, CleAppareil(userId: 'u3', appareilId: 'a3', publique: E2e.jwk(etranger.publique), prive: etranger.prive)).erreur, 'autre_appareil');
    final altere = base64.decode(c.texte)..[0] ^= 1;
    expect(E2e.dechiffrer(base64.encode(altere), c.chiffre, moi).erreur, 'illisible');
  });

  test('web -> natif, natif -> web, même code de sécurité (vrai js/e2e.js)', () async {
    final sortie = '${dossier.path}/web.json';
    final g = await Process.run('node', ['outils/reference_e2e.mjs', 'generer', '${jwkNatif['x']}', '${jwkNatif['y']}', sortie]);
    expect(g.exitCode, 0, reason: '${g.stderr}');
    final web = jsonDecode(File(sortie).readAsStringSync()) as Map<String, dynamic>;

    // 1. Message chiffré par le web, lu par l'application native
    final d = E2e.dechiffrer(web['texte'] as String, web['chiffre'] as Map, moi);
    expect(d.erreur, isNull);
    expect(d.contenu?['t'], 'Bonjour 🚧 coulage demain 7 h');
    final piece = (d.contenu?['p'] as List).first as Map;
    expect(piece['nom'], 'plan.pdf');
    expect(utf8.decode(E2e.dechiffrerFichier(base64.decode(web['fichier'] as String), d.cle!, piece['iv'] as String)), '%PDF-1.4 plan de ferraillage R+2');

    // 2. Même code de sécurité des deux côtés
    final cleWeb = CleAppareil(userId: web['uuidWeb'] as String, appareilId: web['appareilWeb'] as String, publique: Map<String, dynamic>.from(web['publiqueWeb'] as Map));
    expect(E2e.codeSecurite([moi, cleWeb]), web['code']);
    expect(E2e.codeSecurite([cleWeb, moi]), web['code'], reason: "l'ordre des clés ne compte pas");

    // 3. Message + fichier chiffrés par l'application native, lus par le vrai code web
    final c = E2e.chiffrer({'t': 'Réponse du natif ✅ béton OK', 'p': <Object>[]}, [cleWeb, moi]);
    final f = E2e.chiffrerFichier(utf8.encode('PV de réception signé'), c.cle);
    final contenu = {'t': 'Réponse du natif ✅ béton OK', 'p': [{'nom': 'pv.pdf', 'type': 'application/pdf', 'iv': f.iv}]};
    final c2 = E2e.chiffrer(contenu, [cleWeb, moi], c.cle);
    final entree = '${dossier.path}/natif.json';
    File(entree).writeAsStringSync(jsonEncode({...web, 'texte': c2.texte, 'chiffre': c2.chiffre, 'fichier': base64.encode(f.octets)}));
    final v = await Process.run('node', ['outils/reference_e2e.mjs', 'verifier', entree]);
    expect(v.exitCode, 0, reason: '${v.stdout} ${v.stderr}');
    final lu = jsonDecode('${v.stdout}'.trim()) as Map<String, dynamic>;
    expect(lu['contenu']['t'], 'Réponse du natif ✅ béton OK');
    expect(lu['fichier'], 'PV de réception signé');
  });
}
