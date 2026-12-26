/// Export Excel (CSV ; séparateur point-virgule, accents corrects) — même format que js/export.js.
library;

import 'dart:convert';
import 'dart:typed_data';

import 'package:file_picker/file_picker.dart';

class Colonne<T> {
  const Colonne(this.titre, this.valeur);
  final String titre;
  final Object? Function(T) valeur;
}

/// Neutralise l'injection de formule (=, +, -, @) et protège ; " et retours à la ligne
String celluleCsv(Object? v) {
  var t = '${v ?? ''}';
  if (RegExp(r'^[=+\-@]').hasMatch(t) && num.tryParse(t) == null) t = "'$t";
  return RegExp(r'[;"\n\r]').hasMatch(t) ? '"${t.replaceAll('"', '""')}"' : t;
}

String versCsv<T>(List<Colonne<T>> colonnes, Iterable<T> lignes) {
  final entete = colonnes.map((c) => celluleCsv(c.titre)).join(';');
  final corps = lignes.map((l) => colonnes.map((c) => celluleCsv(c.valeur(l))).join(';'));
  return '\uFEFF${[entete, ...corps].join('\r\n')}';
}

/// Demande où enregistrer le fichier puis l'écrit ; renvoie false si la personne annule
Future<bool> exporterCsv<T>(String nomFichier, List<Colonne<T>> colonnes, Iterable<T> lignes) async {
  final octets = Uint8List.fromList(utf8.encode(versCsv(colonnes, lignes)));
  final r = await FilePicker.saveFile(fileName: nomFichier, bytes: octets, mimeType: 'text/csv', dialogTitle: 'Enregistrer l\'export');
  return r != null;
}

/// Lit un CSV (séparateur ; ou , détecté, guillemets gérés) — même lecture que lireCsv() du web
List<List<String>> lireCsv(String texte) {
  var t = texte.replaceFirst('\uFEFF', '');
  final premiere = t.split('\n').first;
  final sep = premiere.contains(';') ? ';' : ',';
  final lignes = <List<String>>[];
  var ligne = <String>[];
  final cellule = StringBuffer();
  var guillemets = false;
  for (var i = 0; i < t.length; i++) {
    final c = t[i];
    if (guillemets) {
      if (c == '"' && i + 1 < t.length && t[i + 1] == '"') {
        cellule.write('"');
        i++;
      } else if (c == '"') {
        guillemets = false;
      } else {
        cellule.write(c);
      }
    } else if (c == '"') {
      guillemets = true;
    } else if (c == sep) {
      ligne.add(cellule.toString());
      cellule.clear();
    } else if (c == '\n') {
      ligne.add(cellule.toString());
      lignes.add(ligne);
      ligne = [];
      cellule.clear();
    } else if (c != '\r') {
      cellule.write(c);
    }
  }
  if (cellule.isNotEmpty || ligne.isNotEmpty) {
    ligne.add(cellule.toString());
    lignes.add(ligne);
  }
  t = '';
  return lignes.where((l) => l.any((x) => x.trim().isNotEmpty)).toList();
}

/// « 1 250 000,50 FCFA » -> 1250000.5 (null si illisible)
double? lireMontant(String texte) => double.tryParse(texte.replaceAll(RegExp(r'[\s\u00A0\u202F]|FCFA', caseSensitive: false), '').replaceAll(',', '.'));

/// Choisit un fichier CSV et renvoie son contenu (null si annulé) ; 2 Mo au plus
Future<String?> choisirCsv() async {
  final f = await FilePicker.pickFile(type: FileType.custom, allowedExtensions: ['csv', 'txt'], dialogTitle: 'Choisir le fichier CSV');
  if (f == null) return null;
  if ((await f.length() ?? 0) > 2 * 1024 * 1024) throw const FormatException('Fichier trop gros (2 Mo au plus).');
  final o = await f.readAsBytes();
  try {
    return utf8.decode(o);
  } on FormatException {
    return latin1.decode(o); // Excel enregistre parfois en Windows-1252
  }
}
