/// Photos (justificatifs, rapports, signalements) : prise ou choix, vérification du contenu réel par le
/// cœur C (un programme renommé en .jpg est refusé), réduction et ré-encodage JPEG (les métadonnées
/// EXIF — position GPS, modèle du téléphone — disparaissent), même format « data URL » que le web.
library;

import 'dart:convert';

import 'package:btp_noyau/btp_noyau.dart';
import 'package:image/image.dart' as img;
import 'package:image_picker/image_picker.dart';
import 'package:flutter/foundation.dart';
import 'package:material_ui/material_ui.dart';

final _reImage = RegExp(r'^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$');

bool estImageSure(Object? texte) => texte is String && texte.length < 12 * 1024 * 1024 && _reImage.hasMatch(texte);

Uint8List? octetsImage(Object? dataUrl) {
  if (!estImageSure(dataUrl)) return null;
  try {
    return base64.decode((dataUrl as String).substring(dataUrl.indexOf(',') + 1));
  } catch (_) {
    return null;
  }
}

class ErreurImage implements Exception {
  ErreurImage(this.message);
  final String message;
  @override
  String toString() => message;
}

/// Réduit et ré-encode une image (dans un isolat pour ne pas figer l'écran)
Future<String> reduireImage(Uint8List octets, String nom, {int tailleMax = 1280, int qualite = 72}) async {
  final verdict = Noyau.instance.verifierFichier(nom.contains('.') ? nom : '$nom.jpg', octets.length > 4096 ? octets.sublist(0, 4096) : octets);
  if (!verdict.accepte) throw ErreurImage(verdict.message(nom));
  final jpeg = await compute(_reduire, (octets, tailleMax, qualite));
  if (jpeg == null) throw ErreurImage('Ce fichier n\'est pas une image lisible.');
  return 'data:image/jpeg;base64,${base64.encode(jpeg)}';
}

Uint8List? _reduire((Uint8List, int, int) a) {
  final (octets, tailleMax, qualite) = a;
  final image = img.decodeImage(octets);
  if (image == null) return null;
  final orientee = img.bakeOrientation(image);
  final grand = orientee.width > orientee.height ? orientee.width : orientee.height;
  final r = grand > tailleMax
      ? img.copyResize(orientee, width: orientee.width >= orientee.height ? tailleMax : null, height: orientee.height > orientee.width ? tailleMax : null, interpolation: img.Interpolation.average)
      : orientee;
  r.exif = img.ExifData();
  return img.encodeJpg(r, quality: qualite);
}

/// Logo de l'entreprise : contrôlé par le cœur C, réduit à 512 px, ré-encodé en PNG (transparence gardée,
/// métadonnées retirées) — même format que le web
Future<String> reduireLogo(Uint8List octets, String nom) async {
  final verdict = Noyau.instance.verifierFichier(nom, octets.length > 4096 ? octets.sublist(0, 4096) : octets);
  if (!verdict.accepte) throw ErreurImage(verdict.message(nom));
  final png = await compute(_reduirePng, octets);
  if (png == null) throw ErreurImage('Ce fichier n\'est pas une image lisible.');
  return 'data:image/png;base64,${base64.encode(png)}';
}

Uint8List? _reduirePng(Uint8List octets) {
  final image = img.decodeImage(octets);
  if (image == null) return null;
  final o = img.bakeOrientation(image);
  final r = o.width > 512 || o.height > 512
      ? img.copyResize(o, width: o.width >= o.height ? 512 : null, height: o.height > o.width ? 512 : null, interpolation: img.Interpolation.average)
      : o;
  r.exif = img.ExifData();
  return img.encodePng(r, level: 9);
}

/// Prend une photo (appareil photo) ou en choisit une ; renvoie la data URL ou null si annulé
Future<String?> choisirPhoto({bool camera = false, int tailleMax = 1280}) async {
  final f = await ImagePicker().pickImage(source: camera ? ImageSource.camera : ImageSource.gallery, maxWidth: tailleMax * 2.0, requestFullMetadata: false);
  if (f == null) return null;
  return reduireImage(await f.readAsBytes(), f.name, tailleMax: tailleMax);
}

/// Affiche une image enregistrée (data URL) ; rien si elle n'est pas sûre
class ImageDonnees extends StatelessWidget {
  const ImageDonnees(this.dataUrl, {super.key, this.fit = BoxFit.cover, this.largeur, this.hauteur, this.rayon = 10});
  final Object? dataUrl;
  final BoxFit fit;
  final double? largeur, hauteur;
  final double rayon;

  @override
  Widget build(BuildContext context) {
    final o = octetsImage(dataUrl);
    if (o == null) return SizedBox(width: largeur, height: hauteur);
    return ClipRRect(
      borderRadius: BorderRadius.circular(rayon),
      child: Image.memory(o, fit: fit, width: largeur, height: hauteur, gaplessPlayback: true,
          errorBuilder: (_, _, _) => SizedBox(width: largeur, height: hauteur, child: const Icon(Icons.broken_image_outlined))),
    );
  }
}

/// Ouvre une image en plein écran (zoom au doigt / à la molette)
void ouvrirImage(BuildContext context, Object? dataUrl, {String titre = 'Photo'}) {
  final o = octetsImage(dataUrl);
  if (o == null) return;
  Navigator.of(context).push(PageRouteBuilder(
    opaque: false,
    barrierColor: Colors.black87,
    pageBuilder: (c, _, _) => Scaffold(
      backgroundColor: Colors.transparent,
      appBar: AppBar(backgroundColor: Colors.transparent, foregroundColor: Colors.white, title: Text(titre)),
      body: Center(child: InteractiveViewer(maxScale: 6, child: Hero(tag: dataUrl.hashCode, child: Image.memory(o)))),
    ),
    transitionsBuilder: (_, a, _, w) => FadeTransition(opacity: a, child: w),
  ));
}
