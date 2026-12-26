/// Fiche d'une vente (js/views/vente.js) : la pièce (devis, bon de commande ou facture), imprimable en PDF,
/// et les actions possibles selon son statut et le rôle :
///   devis → Modifier · Confirmer la commande · Annuler
///   commande → Modifier · Préparer une livraison · Émettre la facture · Annuler
///   facturée → Préparer une livraison (reste à livrer) · Encaisser · (figée)
library;

import 'package:material_ui/material_ui.dart';
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;

import '../../../donnees/depot.dart';
import '../../../donnees/ventes.dart';
import '../../../outils/format.dart';
import '../../../outils/pdf.dart';
import '../../../services/session.dart';
import '../../composants/animations.dart';
import '../../composants/elements.dart';
import '../../composants/formulaire.dart';
import '../../composants/metier_ui.dart';
import '../../composants/page.dart';
import '../../theme.dart';
import 'ventes.dart';

const _titres = {'devis': 'Devis', 'commande': 'Bon de commande', 'facturee': 'Facture', 'annulee': 'Vente annulée'};

class EcranVente extends StatelessWidget {
  const EcranVente({super.key, required this.id});
  final String id;

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: Depot.instance,
      builder: (context, _) {
        final s = Session.instance;
        final d = Depot.instance;
        final v = d.obtenir('ventes', id);
        if (!s.peut('voirVentes') || v == null) {
          return PageBtp(titre: 'Vente', retour: true, enfants: [
            EtatVide(icone: v == null ? Icons.description_outlined : Icons.lock_outline_rounded, titre: v == null ? 'Vente introuvable' : 'Accès réservé'),
          ]);
        }
        final client = d.obtenir('clients', v['clientId'] as String?) ?? {'nom': v['clientNom']};
        final livraisons = d.lister('livraisons');
        final pay = situationPaiement(v, d.lister('encaissements'));
        final reste = resteALivrer(v, livraisons);
        final bons = livraisons.where((l) => l['venteId'] == id).toList()..sort((a, b) => '${a['creeLe'] ?? ''}'.compareTo('${b['creeLe'] ?? ''}'));
        final gerer = s.peut('gererVentes');
        final statut = '${v['statut']}';
        final ouverte = statut == 'devis' || statut == 'commande';
        final actions = <Widget>[
          if (gerer && ouverte) OutlinedButton.icon(onPressed: () => editerVente(context, v), icon: const Icon(Icons.edit_outlined), label: const Text('Modifier')),
          if (gerer && statut == 'devis') FilledButton.icon(onPressed: () => _commande(context, v), icon: const Icon(Icons.check_rounded), label: const Text('Confirmer la commande')),
          if (gerer && (statut == 'commande' || statut == 'facturee') && reste.isNotEmpty)
            FilledButton.tonalIcon(onPressed: () => _livraison(context, v, reste, client), icon: const Icon(Icons.local_shipping_outlined), label: const Text('Préparer une livraison')),
          if (gerer && statut == 'commande') FilledButton.icon(onPressed: () => _facturer(context, v), icon: const Icon(Icons.receipt_long_rounded), label: const Text('Émettre la facture')),
          if (s.peut('encaisser') && statut == 'facturee' && pay.reste > 0)
            FilledButton.icon(style: FilledButton.styleFrom(backgroundColor: context.c.ok), onPressed: () => saisirEncaissement(context, v), icon: const Icon(Icons.payments_outlined), label: const Text('Encaisser')),
          if (gerer && ouverte) TextButton.icon(onPressed: () => _annuler(context, v, bons), icon: const Icon(Icons.close_rounded), label: const Text('Annuler')),
        ];
        return PageBtp(
          titre: '${_titres[statut]} ${numeroVente(v)}',
          sousTitre: '${v['clientNom']}',
          retour: true,
          actions: [IconButton(tooltip: 'Imprimer / PDF', icon: const Icon(Icons.print_outlined), onPressed: () => _imprimer(v, client, pay))],
          enfants: [
            if (actions.isNotEmpty) ...[Wrap(spacing: 8, runSpacing: 8, children: actions), const SizedBox(height: 14)],
            if (statut == 'facturee')
              Padding(padding: const EdgeInsets.only(bottom: 12), child: Align(alignment: Alignment.centerLeft, child: pay.etat == 'soldee'
                  ? const Pastille('Facture soldée', ton: Ton.ok, icone: Icons.verified_outlined)
                  : Pastille('Reste à payer ${fcfa(pay.reste)} · échéance ${dateFr(v['dateEcheance'])}',
                      ton: '${v['dateEcheance'] ?? ''}'.compareTo(aujourdhui()) < 0 ? Ton.critique : Ton.attention, icone: Icons.warning_amber_rounded))),
            Apparition(child: _Piece(vente: v, client: client, pay: pay)),
            const SizedBox(height: 18),
            TitreSection('Livraisons', sousTitre: '${bons.length}'),
            if (reste.isNotEmpty && statut != 'devis' && statut != 'annulee')
              Padding(padding: const EdgeInsets.only(bottom: 8), child: Text('Reste à livrer : ${reste.map((l) => '${nombre(num0(l['quantite']), decimales: 2)} ${l['unite'] ?? ''} ${l['designation']}').join(', ')}', style: context.t.bodySmall)),
            if (bons.isEmpty) Text('Aucun bon de livraison.', style: context.t.bodySmall),
            for (final b in bons)
              ListTile(contentPadding: EdgeInsets.zero, leading: const Icon(Icons.local_shipping_outlined),
                title: Text('${b['numero']}'),
                subtitle: Text('${((b['lignes'] as List?) ?? const []).map((l) => '${nombre(num0(l['quantite']), decimales: 2)} ${l['designation']}').join(', ')}${b['dateLivraison'] != null ? ' · le ${dateFr(b['dateLivraison'])}' : ''}'),
                trailing: pastilleStatut(statutsLivraison, b['statut'] as String?)),
            if (statut == 'facturee') ...[
              const SizedBox(height: 14),
              TitreSection('Paiements', sousTitre: '${pay.recus.length}'),
              if (pay.recus.isEmpty) Text('Aucun paiement reçu.', style: context.t.bodySmall),
              for (final p in pay.recus)
                ListTile(contentPadding: EdgeInsets.zero, leading: Icon(Icons.payments_outlined, color: context.c.ok),
                  title: Text(fcfa(p['montant'] as num?), style: const TextStyle(fontWeight: FontWeight.w700)),
                  subtitle: Text('${dateFr(p['date'])} · ${modesPaiement[p['mode']] ?? p['mode']}${'${p['reference'] ?? ''}'.isNotEmpty ? ' (${p['reference']})' : ''} — ${p['auteurNom'] ?? ''}')),
            ],
          ],
        );
      },
    );
  }

  Future<void> _commande(BuildContext context, Map<String, dynamic> v) async {
    if (!await confirmer(context, 'Confirmer la commande ?', 'Le client confirme le devis ${v['numeroDevis']} (${fcfa(v['totalTTC'] as num?)} TTC) ? Il devient une commande.', oui: 'Confirmer la commande') || !context.mounted) return;
    await agir(context, () => enregistrerVente(v, statut: 'commande'), 'Commande confirmée');
  }

  Future<void> _facturer(BuildContext context, Map<String, dynamic> v) async {
    if (!await confirmer(context, 'Émettre la facture ?', 'Facture de ${fcfa(v['totalTTC'] as num?)} TTC pour ${v['clientNom']}. Une facture émise ne se modifie plus.', oui: 'Émettre la facture') || !context.mounted) return;
    await agir(context, () => facturer(v), 'Facture émise');
  }

  Future<void> _annuler(BuildContext context, Map<String, dynamic> v, List<Map<String, dynamic>> bons) async {
    if (bons.any((b) => b['statut'] == 'livree')) { message(context, 'Des produits ont déjà été livrés : annulation impossible.', erreur: true); return; }
    if (!await confirmer(context, 'Annuler ${numeroVente(v)} ?', 'Cette action est définitive.', oui: 'Annuler la vente', danger: true) || !context.mounted) return;
    await agir(context, () => Depot.instance.enregistrer('ventes', {...v, 'statut': 'annulee'}, 'Vente ${numeroVente(v)} annulée'), 'Vente annulée');
  }

  Future<void> _livraison(BuildContext context, Map<String, dynamic> v, List<Map<String, dynamic>> reste, Map<String, dynamic> client) async {
    final r = await demanderFormulaire(context, titre: 'Préparer un bon de livraison', ok: 'Créer le bon', icone: Icons.local_shipping_outlined, champs: [
      const ChampInfo('Le bon ne porte aucun prix : le magasin le voit et confirme la livraison.'),
      for (final (i, l) in reste.indexed)
        ChampNombre('q_$i', '${l['designation']} (reste ${nombre(num0(l['quantite']), decimales: 2)} ${l['unite'] ?? ''})', requis: false, decimal: true, max: num0(l['quantite']), initial: num0(l['quantite'])),
      ChampTexte('adresse', 'Adresse de livraison', max: 150, requis: false, initial: '${v['adresseLivraison'] ?? client['adresse'] ?? ''}'),
    ], valider: (x) => [for (var i = 0; i < reste.length; i++) num0(x['q_$i'])].any((q) => q > 0) ? '' : 'Indiquez au moins une quantité.');
    if (r == null || !context.mounted) return;
    final liv = await agir(context, () => preparerLivraison(v, [for (final (i, l) in reste.indexed) {...l, 'quantite': num0(r['q_$i'])}], adresse: '${r['adresse'] ?? ''}'));
    if (liv != null && context.mounted) message(context, 'Bon ${liv['numero']} transmis au magasin', succes: true);
  }

  Future<void> _imprimer(Map<String, dynamic> v, Map<String, dynamic> client, Situation pay) async {
    final statut = '${v['statut']}';
    final lignes = (v['lignes'] as List?) ?? const [];
    final t = totauxVente(lignes, num0(v['remise']), num0(v['tauxTVA']));
    final date = statut == 'facturee' ? v['dateFacture'] : statut == 'commande' ? v['dateCommande'] : v['dateDevis'];
    const gris = PdfColors.grey700;
    pw.Widget cellule(String x, {bool droite = false, bool gras = false}) => pw.Padding(padding: const pw.EdgeInsets.symmetric(vertical: 5, horizontal: 6),
        child: pw.Text(x, textAlign: droite ? pw.TextAlign.right : pw.TextAlign.left, style: pw.TextStyle(fontSize: 9.5, fontWeight: gras ? pw.FontWeight.bold : null)));
    final octets = await documentPdf(titre: _titres[statut]!, reference: '${numeroVente(v)} du ${dateFr(date)}', contenu: [
      pw.Container(
        padding: const pw.EdgeInsets.all(10),
        decoration: pw.BoxDecoration(border: pw.Border.all(color: PdfColors.grey300), borderRadius: pw.BorderRadius.circular(4)),
        child: pw.Column(crossAxisAlignment: pw.CrossAxisAlignment.start, children: [
          pw.Text('CLIENT', style: const pw.TextStyle(fontSize: 8, color: gris)),
          pw.Text('${client['nom']}', style: pw.TextStyle(fontSize: 11, fontWeight: pw.FontWeight.bold)),
          if ('${client['adresse'] ?? ''}'.isNotEmpty) pw.Text('${client['adresse']}', style: const pw.TextStyle(fontSize: 9)),
          if ('${client['telephone'] ?? ''}'.isNotEmpty) pw.Text('${client['telephone']}', style: const pw.TextStyle(fontSize: 9)),
          if ('${client['niu'] ?? ''}${client['rccm'] ?? ''}'.isNotEmpty)
            pw.Text(['${client['niu'] ?? ''}'.isNotEmpty ? 'NIU : ${client['niu']}' : '', '${client['rccm'] ?? ''}'.isNotEmpty ? 'RCCM : ${client['rccm']}' : ''].where((x) => x.isNotEmpty).join(' · '), style: const pw.TextStyle(fontSize: 9)),
        ]),
      ),
      if (statut != 'devis' && v['numeroDevis'] != null)
        pw.Padding(padding: const pw.EdgeInsets.only(top: 6), child: pw.Text('Devis ${v['numeroDevis']}${v['numeroCommande'] != null && statut == 'facturee' ? ' · Commande ${v['numeroCommande']}' : ''}', style: const pw.TextStyle(fontSize: 8.5, color: gris))),
      if ('${v['objet'] ?? ''}'.isNotEmpty) pw.Padding(padding: const pw.EdgeInsets.only(top: 8), child: pw.Text('Objet : ${v['objet']}', style: const pw.TextStyle(fontSize: 10))),
      pw.SizedBox(height: 12),
      pw.Table(
        border: pw.TableBorder(horizontalInside: const pw.BorderSide(color: PdfColors.grey300, width: .5), bottom: const pw.BorderSide(color: PdfColors.grey400)),
        columnWidths: const {0: pw.FlexColumnWidth(4), 1: pw.FlexColumnWidth(1.6), 2: pw.FlexColumnWidth(2), 3: pw.FlexColumnWidth(2.2)},
        children: [
          pw.TableRow(decoration: pw.BoxDecoration(color: PdfColor.fromHex('#0f1b2d')), children: [
            for (final (x, d) in [('Désignation', false), ('Quantité', true), ('Prix unitaire HT', true), ('Montant HT', true)])
              pw.Padding(padding: const pw.EdgeInsets.symmetric(vertical: 6, horizontal: 6),
                  child: pw.Text(x, textAlign: d ? pw.TextAlign.right : pw.TextAlign.left, style: pw.TextStyle(color: PdfColors.white, fontSize: 9, fontWeight: pw.FontWeight.bold))),
          ]),
          for (final l in lignes)
            pw.TableRow(children: [
              cellule('${l['designation']}'),
              cellule('${nombre(num0(l['quantite']), decimales: 2)} ${l['unite'] ?? ''}', droite: true),
              cellule(fcfa(num0(l['prixHT'])), droite: true),
              cellule(fcfa(num0(l['quantite']) * num0(l['prixHT'])), droite: true),
            ]),
        ],
      ),
      pw.SizedBox(height: 10),
      pw.Align(alignment: pw.Alignment.centerRight, child: pw.SizedBox(width: 240, child: pw.Table(children: [
        if (num0(v['remise']) > 0) ...[
          pw.TableRow(children: [cellule('Total brut HT'), cellule(fcfa(t.brut), droite: true)]),
          pw.TableRow(children: [cellule('Remise ${'${v['remise']}'.replaceAll('.', ',')} %'), cellule('− ${fcfa(t.brut - num0(v['totalHT']))}', droite: true)]),
        ],
        pw.TableRow(children: [cellule('Total HT'), cellule(fcfa(v['totalHT'] as num?), droite: true)]),
        pw.TableRow(children: [cellule('TVA ${'${v['tauxTVA']}'.replaceAll('.', ',')} %'), cellule(fcfa(v['montantTVA'] as num?), droite: true)]),
        pw.TableRow(decoration: pw.BoxDecoration(color: couleurEntreprise()), children: [
          pw.Padding(padding: const pw.EdgeInsets.all(6), child: pw.Text('Total TTC', style: pw.TextStyle(color: PdfColors.white, fontWeight: pw.FontWeight.bold, fontSize: 10.5))),
          pw.Padding(padding: const pw.EdgeInsets.all(6), child: pw.Text(fcfa(v['totalTTC'] as num?), textAlign: pw.TextAlign.right, style: pw.TextStyle(color: PdfColors.white, fontWeight: pw.FontWeight.bold, fontSize: 10.5))),
        ]),
        if (statut == 'facturee' && pay.encaisse > 0) ...[
          pw.TableRow(children: [cellule('Déjà payé'), cellule(fcfa(pay.encaisse), droite: true)]),
          pw.TableRow(children: [cellule('Reste à payer', gras: true), cellule(fcfa(pay.reste), droite: true, gras: true)]),
        ],
      ]))),
      pw.SizedBox(height: 14),
      pw.Text('Arrêté${statut == 'facturee' ? 'e la présente facture' : statut == 'devis' ? ' le présent devis' : ' le présent bon de commande'} à la somme de '
          '${enLettres(num0(v['totalTTC']))} francs CFA toutes taxes comprises.', style: pw.TextStyle(fontSize: 10, fontStyle: pw.FontStyle.italic)),
      if (statut == 'devis') pw.Text('Devis valable ${v['validiteJours'] ?? 30} jours.', style: const pw.TextStyle(fontSize: 9, color: gris)),
      if (statut == 'facturee') pw.Text('Échéance de paiement : ${dateFr(v['dateEcheance'])}.', style: const pw.TextStyle(fontSize: 9, color: gris)),
      if ('${v['mentions'] ?? ''}'.isNotEmpty) pw.Text('${v['mentions']}', style: const pw.TextStyle(fontSize: 9, color: gris)),
      pw.SizedBox(height: 30),
      pw.Row(children: [
        pw.Text('Établi par ${v['auteurNom'] ?? ''}${'${v['auteurPoste'] ?? ''}'.isNotEmpty ? ' — ${v['auteurPoste']}' : ''}', style: const pw.TextStyle(fontSize: 9)),
        pw.Spacer(),
        pw.Text('Signature et cachet', style: const pw.TextStyle(fontSize: 9, color: gris)),
      ]),
    ]);
    await imprimerPdf(octets, '${numeroVente(v)}.pdf');
  }
}

/// La pièce telle qu'elle sera imprimée
class _Piece extends StatelessWidget {
  const _Piece({required this.vente, required this.client, required this.pay});
  final Map<String, dynamic> vente, client;
  final Situation pay;

  @override
  Widget build(BuildContext context) {
    final v = vente;
    final statut = '${v['statut']}';
    final lignes = (v['lignes'] as List?) ?? const [];
    final t = totauxVente(lignes, num0(v['remise']), num0(v['tauxTVA']));
    final date = statut == 'facturee' ? v['dateFacture'] : statut == 'commande' ? v['dateCommande'] : v['dateDevis'];
    return Carte(padding: const EdgeInsets.all(22), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('CLIENT', style: context.t.bodySmall?.copyWith(letterSpacing: 1, fontWeight: FontWeight.w700)),
          Text('${client['nom']}', style: context.t.titleMedium?.copyWith(fontWeight: FontWeight.w800)),
          for (final k in ['adresse', 'telephone']) if ('${client[k] ?? ''}'.isNotEmpty) Text('${client[k]}', style: context.t.bodySmall),
          if ('${client['niu'] ?? ''}'.isNotEmpty) Text('NIU : ${client['niu']}', style: context.t.bodySmall),
        ])),
        Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
          Text((_titres[statut] ?? '').toUpperCase(), style: context.t.labelMedium?.copyWith(color: Theme.of(context).colorScheme.primary, letterSpacing: 1.2, fontWeight: FontWeight.w800)),
          Text(numeroVente(v), style: context.t.titleMedium?.copyWith(fontWeight: FontWeight.w800)),
          Text('du ${dateFr(date)}', style: context.t.bodySmall),
          pastilleStatut(statutsVente, statut),
        ]),
      ]),
      if ('${v['objet'] ?? ''}'.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 12), child: Text('Objet : ${v['objet']}')),
      const SizedBox(height: 16),
      for (final l in lignes)
        Container(
          padding: const EdgeInsets.symmetric(vertical: 10),
          decoration: BoxDecoration(border: Border(bottom: BorderSide(color: context.c.filet))),
          child: Row(children: [
            Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('${l['designation']}', style: const TextStyle(fontWeight: FontWeight.w600)),
              Text('${nombre(num0(l['quantite']), decimales: 2)} ${l['unite'] ?? ''} × ${fcfa(num0(l['prixHT']))} HT', style: context.t.bodySmall),
            ])),
            Text(fcfa(num0(l['quantite']) * num0(l['prixHT'])), style: const TextStyle(fontWeight: FontWeight.w700, fontFeatures: [FontFeature.tabularFigures()])),
          ]),
        ),
      const SizedBox(height: 12),
      Align(alignment: Alignment.centerRight, child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 340), child: Column(children: [
        if (num0(v['remise']) > 0) ...[
          _Total('Total brut HT', fcfa(t.brut)),
          _Total('Remise ${'${v['remise']}'.replaceAll('.', ',')} %', '− ${fcfa(t.brut - num0(v['totalHT']))}'),
        ],
        _Total('Total HT', fcfa(v['totalHT'] as num?)),
        _Total('TVA ${'${v['tauxTVA']}'.replaceAll('.', ',')} %', fcfa(v['montantTVA'] as num?)),
        Container(
          margin: const EdgeInsets.only(top: 6),
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
          decoration: BoxDecoration(color: Theme.of(context).colorScheme.primary, borderRadius: BorderRadius.circular(Mesures.rayonPetit)),
          child: Row(children: [
            const Text('Total TTC', style: TextStyle(color: Colors.white, fontWeight: FontWeight.w800)),
            const Spacer(),
            CompteurAnime(valeur: num0(v['totalTTC']).toDouble(), format: fcfa, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 16)),
          ]),
        ),
        if (statut == 'facturee' && pay.encaisse > 0) ...[
          _Total('Déjà payé', fcfa(pay.encaisse)),
          _Total('Reste à payer', fcfa(pay.reste), fort: true),
        ],
      ]))),
      const SizedBox(height: 14),
      Text('Arrêté${statut == 'facturee' ? 'e la présente facture' : statut == 'devis' ? ' le présent devis' : ' le présent bon de commande'} à la somme de '
          '${enLettres(num0(v['totalTTC']))} francs CFA toutes taxes comprises.', style: context.t.bodySmall?.copyWith(fontStyle: FontStyle.italic)),
      if (statut == 'devis') Text('Devis valable ${v['validiteJours'] ?? 30} jours.', style: context.t.bodySmall),
      if (statut == 'facturee') Text('Échéance de paiement : ${dateFr(v['dateEcheance'])}.', style: context.t.bodySmall),
      if ('${v['mentions'] ?? ''}'.isNotEmpty) Text('${v['mentions']}', style: context.t.bodySmall),
      const SizedBox(height: 10),
      Text('Établi par ${v['auteurNom'] ?? ''}${'${v['auteurPoste'] ?? ''}'.isNotEmpty ? ' — ${v['auteurPoste']}' : ''}', style: context.t.bodySmall),
    ]));
  }
}

class _Total extends StatelessWidget {
  const _Total(this.libelle, this.valeur, {this.fort = false});
  final String libelle, valeur;
  final bool fort;
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 3, horizontal: 12),
        child: Row(children: [
          Text(libelle, style: fort ? const TextStyle(fontWeight: FontWeight.w800) : null),
          const Spacer(),
          Text(valeur, style: TextStyle(fontWeight: fort ? FontWeight.w800 : FontWeight.w600, fontFeatures: const [FontFeature.tabularFigures()])),
        ]),
      );
}
