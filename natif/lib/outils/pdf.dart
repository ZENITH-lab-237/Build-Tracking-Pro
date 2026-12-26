/// Documents PDF (rapport journalier, facture, devis...) : en-tête de l'entreprise, police Inter
/// embarquée (accents, espaces fines), pied de page horodaté. Impression ou enregistrement
/// par la boîte de dialogue du système (Windows : « Microsoft Print to PDF » ; Android : « Enregistrer en PDF »).
library;


import 'package:flutter/services.dart';
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;
import 'package:printing/printing.dart';

import '../donnees/depot.dart';
import 'format.dart';
import 'images.dart';

/// Profil de l'entreprise (même valeurs par défaut que ENTREPRISE_DEFAUT du web)
Map<String, dynamic> profilEntreprise() => {
      'raisonSociale': 'Entreprise BTP Démo', 'sigle': 'BTP Démo', 'adresse': '', 'ville': '', 'telephone': '', 'email': '', 'niu': '', 'rccm': '',
      'couleur': '#e8590c', 'logo': '',
      ...?Depot.instance.obtenir('parametres', 'entreprise'),
    };

PdfColor couleurEntreprise() {
  final c = '${profilEntreprise()['couleur']}';
  return RegExp(r'^#[0-9a-fA-F]{6}$').hasMatch(c) ? PdfColor.fromHex(c) : PdfColor.fromHex('#e8590c');
}

pw.ThemeData? _theme;

Future<pw.ThemeData> themePdf() async {
  if (_theme != null) return _theme!;
  Future<pw.Font> p(String n) async => pw.Font.ttf(await rootBundle.load('assets/polices/Inter-$n.ttf'));
  return _theme = pw.ThemeData.withFont(base: await p('Regular'), bold: await p('Bold'), italic: await p('Regular'), boldItalic: await p('Bold'));
}

/// Construit un document : [titre] et [reference] en haut à droite, [contenu] page après page
Future<Uint8List> documentPdf({required String titre, required String reference, required List<pw.Widget> contenu}) async {
  final e = profilEntreprise();
  final accent = couleurEntreprise();
  final logo = octetsImage(e['logo']);
  final doc = pw.Document(title: '$titre $reference', author: '${e['raisonSociale']}', creator: 'Build Tracking Pro');
  final genereLe = '${dateFr(aujourdhui())} à ${heure(DateTime.now())}';
  doc.addPage(pw.MultiPage(
    theme: await themePdf(),
    pageFormat: PdfPageFormat.a4,
    margin: const pw.EdgeInsets.fromLTRB(36, 32, 36, 36),
    header: (ctx) => ctx.pageNumber > 1
        ? pw.SizedBox()
        : pw.Container(
            margin: const pw.EdgeInsets.only(bottom: 18),
            padding: const pw.EdgeInsets.only(bottom: 12),
            decoration: pw.BoxDecoration(border: pw.Border(bottom: pw.BorderSide(color: accent, width: 2))),
            child: pw.Row(crossAxisAlignment: pw.CrossAxisAlignment.center, children: [
              if (logo != null) pw.Container(width: 44, height: 44, margin: const pw.EdgeInsets.only(right: 10), child: pw.Image(pw.MemoryImage(logo), fit: pw.BoxFit.contain))
              else pw.Container(width: 44, height: 44, margin: const pw.EdgeInsets.only(right: 10), alignment: pw.Alignment.center,
                  decoration: pw.BoxDecoration(color: PdfColor.fromHex('#0f1b2d'), borderRadius: pw.BorderRadius.circular(8)),
                  child: pw.Text(initiales('${e['sigle']}'), style: pw.TextStyle(color: PdfColors.white, fontWeight: pw.FontWeight.bold, fontSize: 14))),
              pw.Expanded(child: pw.Column(crossAxisAlignment: pw.CrossAxisAlignment.start, children: [
                pw.Text('${e['raisonSociale']}', style: pw.TextStyle(fontSize: 13, fontWeight: pw.FontWeight.bold)),
                pw.Text([e['adresse'], e['ville'], e['telephone']].where((x) => '${x ?? ''}'.isNotEmpty).join(' · '), style: const pw.TextStyle(fontSize: 8.5, color: PdfColors.grey700)),
                if ('${e['niu']}${e['rccm']}'.isNotEmpty)
                  pw.Text(['${e['niu']}'.isNotEmpty ? 'NIU ${e['niu']}' : '', '${e['rccm']}'.isNotEmpty ? 'RCCM ${e['rccm']}' : ''].where((x) => x.isNotEmpty).join(' · '),
                      style: const pw.TextStyle(fontSize: 8.5, color: PdfColors.grey700)),
              ])),
              pw.Column(crossAxisAlignment: pw.CrossAxisAlignment.end, children: [
                pw.Text(titre.toUpperCase(), style: pw.TextStyle(fontSize: 9, color: accent, fontWeight: pw.FontWeight.bold, letterSpacing: 1)),
                pw.Text(reference, style: pw.TextStyle(fontSize: 13, fontWeight: pw.FontWeight.bold)),
              ]),
            ]),
          ),
    footer: (ctx) => pw.Row(children: [
      pw.Text('Document généré par Build Tracking Pro · $genereLe', style: const pw.TextStyle(fontSize: 7.5, color: PdfColors.grey600)),
      pw.Spacer(),
      pw.Text('${ctx.pageNumber} / ${ctx.pagesCount}', style: const pw.TextStyle(fontSize: 7.5, color: PdfColors.grey600)),
    ]),
    build: (_) => contenu,
  ));
  return doc.save();
}

/// Titre de section dans un PDF
pw.Widget titrePdf(String texte) => pw.Padding(
      padding: const pw.EdgeInsets.only(top: 14, bottom: 6),
      child: pw.Text(texte, style: pw.TextStyle(fontSize: 11.5, fontWeight: pw.FontWeight.bold, color: PdfColor.fromHex('#0f1b2d'))),
    );

/// Tableau libellé / valeur sur deux colonnes
pw.Widget infosPdf(List<(String, String)> lignes) => pw.Table(
      columnWidths: const {0: pw.FlexColumnWidth(1), 1: pw.FlexColumnWidth(2.2)},
      children: [
        for (final (l, v) in lignes)
          pw.TableRow(children: [
            pw.Padding(padding: const pw.EdgeInsets.symmetric(vertical: 3), child: pw.Text(l, style: const pw.TextStyle(fontSize: 9, color: PdfColors.grey700))),
            pw.Padding(padding: const pw.EdgeInsets.symmetric(vertical: 3), child: pw.Text(v, style: const pw.TextStyle(fontSize: 9.5))),
          ]),
      ],
    );

/// Ouvre la boîte d'impression du système (on peut y choisir « Enregistrer en PDF »)
Future<void> imprimerPdf(Uint8List octets, String nom) => Printing.layoutPdf(onLayout: (_) async => octets, name: nom);
