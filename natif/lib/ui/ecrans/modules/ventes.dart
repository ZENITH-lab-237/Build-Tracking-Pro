/// Module Ventes (js/views/ventes.js) : chaque personne ne voit que les onglets de son métier.
///   Ventes (DG, DAF, comptable, commercial) · Livraisons SANS prix (+ magasin, production) ·
///   Stock produits (+ magasin, production) · Clients · Encaissements · Réglages (DG).
library;

import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../donnees/depot.dart';
import '../../../donnees/ventes.dart';
import '../../../outils/export.dart';
import '../../../outils/format.dart';
import '../../../services/session.dart';
import '../../composants/animations.dart';
import '../../composants/elements.dart';
import '../../composants/formulaire.dart';
import '../../composants/metier_ui.dart';
import '../../composants/page.dart';
import '../../theme.dart';

const _onglets = [
  ('ventes', 'Ventes', Icons.request_quote_outlined, 'voirVentes'),
  ('livraisons', 'Livraisons', Icons.local_shipping_outlined, 'voirStockProduits'),
  ('stock', 'Stock produits', Icons.inventory_2_outlined, 'voirStockProduits'),
  ('clients', 'Clients', Icons.groups_outlined, 'voirVentes'),
  ('encaissements', 'Encaissements', Icons.payments_outlined, 'voirVentes'),
  ('reglages', 'Réglages', Icons.tune_rounded, 'reglerVentes'),
];

/// Exécute une action de vente et affiche l'erreur lisible (refus du serveur, réseau...)
Future<T?> agir<T>(BuildContext context, Future<T> Function() fn, [String? succes]) async {
  try {
    final r = await fn();
    if (succes != null && context.mounted) message(context, succes, succes: true);
    return r;
  } catch (e) {
    if (context.mounted) message(context, e is ErreurVente ? e.message : '$e', erreur: true);
    return null;
  }
}

class EcranVentes extends StatelessWidget {
  const EcranVentes({super.key, this.onglet, this.filtre});
  final String? onglet, filtre;

  @override
  Widget build(BuildContext context) {
    final s = Session.instance;
    final onglets = _onglets.where((o) => s.peut(o.$4)).toList();
    if (onglets.isEmpty) {
      return const PageBtp(titre: 'Ventes', enfants: [EtatVide(icone: Icons.lock_outline_rounded, titre: 'Accès réservé', texte: 'Les ventes sont réservées aux personnes compétentes.')]);
    }
    final index = onglets.indexWhere((o) => o.$1 == onglet).clamp(0, onglets.length - 1);
    return DefaultTabController(
      length: onglets.length,
      initialIndex: index,
      child: ListenableBuilder(
        listenable: Depot.instance,
        builder: (context, _) => PageBtp(
          titre: 'Ventes',
          bas: TabBar(isScrollable: true, tabAlignment: TabAlignment.start, tabs: [
            for (final o in onglets) Tab(height: 46, child: Row(mainAxisSize: MainAxisSize.min, children: [Icon(o.$3, size: 18), const SizedBox(width: 8), Text(o.$2)])),
          ]),
          corps: TabBarView(children: [
            for (final o in onglets)
              switch (o.$1) {
                'ventes' => _OngletVentes(filtre: filtre),
                'livraisons' => _OngletLivraisons(filtre: filtre),
                'stock' => const _OngletStock(),
                'clients' => const _OngletClients(),
                'encaissements' => const _OngletEncaissements(),
                _ => const _OngletReglages(),
              },
          ]),
        ),
      ),
    );
  }
}

/// Zone défilante d'un onglet
Widget zoneOnglet(BuildContext context, List<Widget> enfants) => RefreshIndicator(
      onRefresh: Depot.instance.synchroniser,
      child: ListView(
        padding: EdgeInsets.fromLTRB(context.large ? 28 : 16, 16, context.large ? 28 : 16, 96),
        children: [Center(child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 1180), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: enfants)))],
      ),
    );

/// Pastille de paiement d'une vente
Widget pastillePaiement(Map<String, dynamic> v, Situation p) {
  final retard = '${v['dateEcheance'] ?? ''}'.compareTo(aujourdhui()) < 0;
  return switch (p.etat) {
    'soldee' => const Pastille('Soldée', ton: Ton.ok, icone: Icons.check_rounded, petite: true),
    'partielle' => Pastille('Reste ${fcfaCourt(p.reste)}', ton: Ton.attention, icone: Icons.timelapse_rounded, petite: true),
    'impayee' => Pastille(retard ? 'En retard' : 'À encaisser', ton: retard ? Ton.critique : Ton.attention, icone: Icons.warning_amber_rounded, petite: true),
    _ => const SizedBox.shrink(),
  };
}

/* ================================ Ventes ================================ */

class _OngletVentes extends StatefulWidget {
  const _OngletVentes({this.filtre});
  final String? filtre;
  @override
  State<_OngletVentes> createState() => _OngletVentesState();
}

class _OngletVentesState extends State<_OngletVentes> {
  late String _filtre = statutsVente.containsKey(widget.filtre) ? widget.filtre! : 'toutes';

  @override
  Widget build(BuildContext context) {
    final s = Session.instance;
    final d = Depot.instance;
    final ventes = d.lister('ventes');
    final enc = d.lister('encaissements');
    final ch = chiffresVentes();
    final liste = ventes.where((v) => _filtre == 'toutes' || v['statut'] == _filtre).toList()
      ..sort((a, b) => '${b['modifieLe'] ?? ''}'.compareTo('${a['modifieLe'] ?? ''}'));
    return zoneOnglet(context, [
      Grille(largeurMin: 230, enfants: [
        Apparition(child: TuileKpi(libelle: 'Facturé ce mois (HT)', icone: Icons.receipt_long_outlined, valeur: ch.caMois, format: fcfaCourt, detail: '${ch.nbFacturesMois} facture(s)')),
        Apparition(index: 1, child: TuileKpi(libelle: 'Encaissé ce mois', icone: Icons.payments_outlined, ton: Ton.ok, valeur: ch.encaisseMois, format: fcfaCourt)),
        Apparition(index: 2, child: TuileKpi(libelle: 'Reste à encaisser', icone: Icons.hourglass_bottom_rounded, ton: ch.enRetard.isNotEmpty ? Ton.attention : Ton.neutre,
            valeur: ch.resteTotal, format: fcfaCourt, detail: '${ch.enRetard.length} facture(s) en retard')),
        Apparition(index: 3, child: TuileKpi(libelle: 'Commandes en cours', icone: Icons.shopping_bag_outlined, ton: Ton.info, valeur: ch.commandesOuvertes.toDouble(), format: (v) => nombre(v.round()))),
      ]),
      const SizedBox(height: 16),
      Row(children: [
        Expanded(child: Filtres(actif: _filtre, onChoix: (k) => setState(() => _filtre = k), options: {
          'toutes': ('Toutes', ventes.length),
          for (final e in statutsVente.entries) e.key: (e.value.texte, ventes.where((v) => v['statut'] == e.key).length),
        })),
        IconButton(tooltip: 'Exporter (Excel)', icon: const Icon(Icons.download_rounded), onPressed: () => exporterCsv<Map<String, dynamic>>('ventes-${aujourdhui()}.csv', [
              Colonne('N° devis', (v) => v['numeroDevis'] ?? ''), Colonne('N° commande', (v) => v['numeroCommande'] ?? ''), Colonne('N° facture', (v) => v['numeroFacture'] ?? ''),
              Colonne('Client', (v) => v['clientNom']), Colonne('Statut', (v) => statutsVente[v['statut']]?.texte ?? ''), Colonne('Date facture', (v) => v['dateFacture'] ?? ''),
              Colonne('Total HT', (v) => v['totalHT']), Colonne('TVA', (v) => v['montantTVA']), Colonne('Total TTC', (v) => v['totalTTC']),
              Colonne('Encaissé', (v) => situationPaiement(v, enc).encaisse), Colonne('Reste', (v) => situationPaiement(v, enc).reste),
            ], liste)),
        if (s.peut('gererVentes'))
          FilledButton.icon(onPressed: () async {
            final v = await editerVente(context, null);
            if (v != null && context.mounted) context.go('/ventes/${v['id']}');
          }, icon: const Icon(Icons.add_rounded), label: const Text('Nouveau devis')),
      ]),
      const SizedBox(height: 12),
      if (liste.isEmpty) EtatVide(icone: Icons.request_quote_outlined, titre: 'Aucune vente', texte: _filtre != 'toutes' ? 'Aucune vente avec ce statut.' : null),
      for (final (i, v) in liste.indexed)
        Apparition(index: i, child: Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: Carte(
            onTap: () => context.go('/ventes/${v['id']}'),
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
            child: Row(children: [
              Container(width: 42, height: 42, decoration: BoxDecoration(color: context.c.accentDoux, borderRadius: BorderRadius.circular(12)),
                  child: Icon(v['statut'] == 'facturee' ? Icons.receipt_long_rounded : Icons.request_quote_outlined, color: Theme.of(context).colorScheme.primary)),
              const SizedBox(width: 12),
              Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(numeroVente(v), style: context.t.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
                Text('${v['clientNom']} · ${dateFr(v['dateFacture'] ?? v['dateCommande'] ?? v['dateDevis'])}', style: context.t.bodySmall, maxLines: 1, overflow: TextOverflow.ellipsis),
              ])),
              Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
                Text(fcfa(v['totalTTC'] as num?), style: context.t.titleSmall?.copyWith(fontWeight: FontWeight.w800)),
                const SizedBox(height: 4),
                Wrap(spacing: 6, children: [pastilleStatut(statutsVente, v['statut'] as String?), pastillePaiement(v, situationPaiement(v, enc))]),
              ]),
            ]),
          ),
        )),
    ]);
  }
}

/// Saisie d'un devis / d'une commande : client, lignes (produit, quantité, prix HT), remise ; totaux en direct
Future<Map<String, dynamic>?> editerVente(BuildContext context, Map<String, dynamic>? vente) async {
  final d = Depot.instance;
  final clients = d.lister('clients')..sort((a, b) => '${a['nom']}'.compareTo('${b['nom']}'));
  final produits = d.lister('produits', (p) => p['actif'] != false)..sort((a, b) => '${a['nom']}'.compareTo('${b['nom']}'));
  if (clients.isEmpty) { message(context, 'Ajoutez d\'abord un client (onglet Clients).', erreur: true); return null; }
  if (produits.isEmpty) { message(context, 'Ajoutez d\'abord un produit (onglet Stock produits).', erreur: true); return null; }
  return showModalBottomSheet<Map<String, dynamic>>(
    context: context, isScrollControlled: true, useSafeArea: true, constraints: const BoxConstraints(maxWidth: 760),
    builder: (_) => _FormulaireVente(vente: vente, clients: clients, produits: produits),
  );
}

class _LigneSaisie {
  _LigneSaisie({this.produitId, String quantite = '', String prix = ''}) : quantite = TextEditingController(text: quantite), prix = TextEditingController(text: prix);
  String? produitId;
  final TextEditingController quantite, prix;
}

class _FormulaireVente extends StatefulWidget {
  const _FormulaireVente({this.vente, required this.clients, required this.produits});
  final Map<String, dynamic>? vente;
  final List<Map<String, dynamic>> clients, produits;
  @override
  State<_FormulaireVente> createState() => _FormulaireVenteState();
}

class _FormulaireVenteState extends State<_FormulaireVente> {
  final _cle = GlobalKey<FormState>();
  late String? _client = widget.vente?['clientId'] as String?;
  late final _objet = TextEditingController(text: '${widget.vente?['objet'] ?? ''}');
  late final _remise = TextEditingController(text: '${widget.vente?['remise'] ?? 0}');
  late final _adresse = TextEditingController(text: '${widget.vente?['adresseLivraison'] ?? ''}');
  late final num _taux = (widget.vente?['tauxTVA'] as num?) ?? num0(reglagesVentes()['tauxTVA']);
  late final List<_LigneSaisie> _lignes = [
    for (final l in (widget.vente?['lignes'] as List?) ?? const []) _LigneSaisie(produitId: l['produitId'] as String?, quantite: '${l['quantite']}', prix: '${num0(l['prixHT']).round()}'),
    if (((widget.vente?['lignes'] as List?) ?? const []).isEmpty) _LigneSaisie(),
  ];

  List<Map<String, dynamic>> get _lues => [
        for (final l in _lignes)
          if (l.produitId != null)
            () {
              final p = widget.produits.firstWhere((x) => x['id'] == l.produitId, orElse: () => {'nom': '?', 'unite': ''});
              return {'produitId': l.produitId, 'designation': p['nom'], 'unite': p['unite'], 'quantite': num0(l.quantite.text), 'prixHT': num0(l.prix.text)};
            }(),
      ];

  Future<void> _enregistrer() async {
    if (!(_cle.currentState?.validate() ?? false)) return;
    if (_lues.isEmpty) { message(context, 'Ajoutez au moins un produit.', erreur: true); return; }
    final c = widget.clients.firstWhere((x) => x['id'] == _client);
    final v = await agir(context, () => enregistrerVente({
      ...?widget.vente, 'clientId': c['id'], 'clientNom': c['nom'], 'objet': _objet.text.trim(), 'lignes': _lues,
      'remise': num0(_remise.text), 'adresseLivraison': _adresse.text.trim(), 'tauxTVA': _taux,
    }, statut: (widget.vente?['statut'] as String?) ?? 'devis'), widget.vente != null ? 'Vente mise à jour' : 'Devis enregistré');
    if (v != null && mounted) Navigator.pop(context, v);
  }

  @override
  Widget build(BuildContext context) {
    final t = totauxVente(_lues, num0(_remise.text), _taux);
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 24),
        child: Form(
          key: _cle,
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text(widget.vente != null ? 'Modifier ${numeroVente(widget.vente!)}' : 'Nouveau devis', style: context.t.titleLarge),
            const SizedBox(height: 16),
            DropdownButtonFormField<String>(
              initialValue: _client, isExpanded: true, decoration: const InputDecoration(labelText: 'Client'),
              items: [for (final c in widget.clients) DropdownMenuItem(value: c['id'] as String, child: Text('${c['nom']}', overflow: TextOverflow.ellipsis))],
              onChanged: (v) => setState(() => _client = v), validator: (v) => v == null ? 'Obligatoire' : null,
            ),
            const SizedBox(height: 12),
            TextFormField(controller: _objet, maxLength: 150, decoration: const InputDecoration(labelText: 'Objet', hintText: 'Ex. Poteaux pour extension du réseau BT', counterText: '')),
            const SizedBox(height: 16),
            Text('Produits', style: context.t.titleSmall),
            const SizedBox(height: 8),
            for (final (i, l) in _lignes.indexed)
              Padding(
                key: ObjectKey(l),
                padding: const EdgeInsets.only(bottom: 10),
                child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Expanded(flex: 5, child: DropdownButtonFormField<String>(
                    initialValue: l.produitId, isExpanded: true, decoration: const InputDecoration(labelText: 'Produit', isDense: true),
                    items: [for (final p in widget.produits) DropdownMenuItem(value: p['id'] as String, child: Text('${p['nom']} (${p['unite']})', overflow: TextOverflow.ellipsis))],
                    onChanged: (v) => setState(() {
                      l.produitId = v;
                      if (l.prix.text.isEmpty && v != null) l.prix.text = prixProduit(v)?.round().toString() ?? '';
                    }),
                    validator: (v) => v == null && i == 0 ? 'Obligatoire' : null,
                  )),
                  const SizedBox(width: 8),
                  Expanded(flex: 2, child: TextFormField(controller: l.quantite, keyboardType: const TextInputType.numberWithOptions(decimal: true),
                      decoration: const InputDecoration(labelText: 'Qté', isDense: true), onChanged: (_) => setState(() {}),
                      validator: (v) => l.produitId != null && num0(v) <= 0 ? 'Invalide' : null)),
                  const SizedBox(width: 8),
                  Expanded(flex: 3, child: TextFormField(controller: l.prix, keyboardType: TextInputType.number,
                      decoration: const InputDecoration(labelText: 'Prix HT', isDense: true, suffixText: 'F'), onChanged: (_) => setState(() {}),
                      validator: (v) => l.produitId != null && (v ?? '').trim().isEmpty ? 'Obligatoire' : null)),
                  IconButton(tooltip: 'Retirer la ligne', onPressed: _lignes.length > 1 ? () => setState(() => _lignes.removeAt(i)) : null, icon: const Icon(Icons.remove_circle_outline_rounded)),
                ]),
              ),
            Align(alignment: Alignment.centerLeft, child: TextButton.icon(onPressed: () => setState(() => _lignes.add(_LigneSaisie())), icon: const Icon(Icons.add_rounded), label: const Text('Ajouter un produit'))),
            const SizedBox(height: 8),
            Row(children: [
              Expanded(child: TextFormField(controller: _remise, keyboardType: const TextInputType.numberWithOptions(decimal: true), decoration: const InputDecoration(labelText: 'Remise', suffixText: '%'),
                  onChanged: (_) => setState(() {}), validator: (v) => num0(v) < 0 || num0(v) > 100 ? 'Entre 0 et 100' : null)),
              const SizedBox(width: 12),
              Expanded(flex: 2, child: TextFormField(controller: _adresse, maxLength: 150, decoration: const InputDecoration(labelText: 'Adresse de livraison', counterText: ''))),
            ]),
            const SizedBox(height: 14),
            AnimatedContainer(
              duration: Mouvement.normal,
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(color: context.c.surface2, borderRadius: BorderRadius.circular(Mesures.rayonPetit)),
              child: Column(children: [
                _LigneTotal('Total HT', fcfa(t.totalHT)),
                _LigneTotal('TVA ${'$_taux'.replaceAll('.', ',')} %', fcfa(t.montantTVA)),
                const Divider(height: 14),
                _LigneTotal('Total TTC', fcfa(t.totalTTC), fort: true),
              ]),
            ),
            const SizedBox(height: 16),
            BoutonAction(texte: 'Enregistrer', icone: Icons.check_rounded, onPressed: _enregistrer),
          ]),
        ),
      ),
    );
  }
}

class _LigneTotal extends StatelessWidget {
  const _LigneTotal(this.libelle, this.valeur, {this.fort = false});
  final String libelle, valeur;
  final bool fort;
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 2),
        child: Row(children: [
          Text(libelle, style: fort ? context.t.titleMedium?.copyWith(fontWeight: FontWeight.w800) : context.t.bodyMedium),
          const Spacer(),
          Text(valeur, style: (fort ? context.t.titleMedium : context.t.bodyMedium)?.copyWith(fontWeight: fort ? FontWeight.w800 : FontWeight.w600, fontFeatures: const [FontFeature.tabularFigures()])),
        ]),
      );
}

/* ================================ Livraisons (sans prix) ================================ */

class _OngletLivraisons extends StatefulWidget {
  const _OngletLivraisons({this.filtre});
  final String? filtre;
  @override
  State<_OngletLivraisons> createState() => _OngletLivraisonsState();
}

class _OngletLivraisonsState extends State<_OngletLivraisons> {
  late String _filtre = statutsLivraison.containsKey(widget.filtre) ? widget.filtre! : 'a_livrer';

  @override
  Widget build(BuildContext context) {
    final s = Session.instance;
    final livraisons = Depot.instance.lister('livraisons')..sort((a, b) => '${b['creeLe'] ?? ''}'.compareTo('${a['creeLe'] ?? ''}'));
    final stock = stockProduits();
    double dispo(Object? id) => stock.where((x) => x.produit['id'] == id).firstOrNull?.quantite ?? 0;
    final liste = livraisons.where((l) => l['statut'] == _filtre).toList();
    return zoneOnglet(context, [
      Filtres(actif: _filtre, onChoix: (k) => setState(() => _filtre = k), options: {
        for (final e in statutsLivraison.entries) e.key: (e.value.texte, e.key == 'a_livrer' ? livraisons.where((l) => l['statut'] == 'a_livrer').length : null),
      }),
      const SizedBox(height: 14),
      if (liste.isEmpty) EtatVide(icone: Icons.local_shipping_outlined, titre: _filtre == 'a_livrer' ? 'Aucune livraison à faire' : 'Aucun bon dans cette liste'),
      Grille(largeurMin: 380, enfants: [
        for (final (i, l) in liste.indexed)
          Apparition(index: i, child: () {
            final lignes = (l['lignes'] as List?) ?? const [];
            final manque = lignes.where((x) => num0(x['quantite']) > dispo(x['produitId'])).toList();
            return Carte(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Row(children: [
                Expanded(child: Text('${l['numero']} · ${l['clientNom']}', style: context.t.titleSmall?.copyWith(fontWeight: FontWeight.w700))),
                pastilleStatut(statutsLivraison, l['statut'] as String?),
              ]),
              const SizedBox(height: 8),
              for (final x in lignes)
                Padding(padding: const EdgeInsets.symmetric(vertical: 3), child: Row(children: [
                  Expanded(child: Text('${x['designation']}')),
                  Text('${nombre(num0(x['quantite']), decimales: 2)} ${x['unite'] ?? ''}', style: const TextStyle(fontWeight: FontWeight.w700)),
                  if (l['statut'] == 'a_livrer') ...[const SizedBox(width: 10), Text('stock ${nombre(dispo(x['produitId']), decimales: 2)}', style: context.t.bodySmall)],
                ])),
              const SizedBox(height: 6),
              Text([
                if ('${l['adresse'] ?? ''}'.isNotEmpty) '${l['adresse']}',
                'Commande ${l['venteNumero'] ?? ''}',
                if (l['statut'] == 'livree') 'livrée le ${dateFr(l['dateLivraison'])} par ${l['livreParNom'] ?? ''}${'${l['livreParPoste'] ?? ''}'.isNotEmpty ? ' — ${l['livreParPoste']}' : ''}',
                if ('${l['receptionnaire'] ?? ''}'.isNotEmpty) 'reçue par ${l['receptionnaire']}',
              ].join(' · '), style: context.t.bodySmall),
              if (l['statut'] == 'a_livrer') ...[
                const SizedBox(height: 10),
                if (manque.isNotEmpty && s.peut('livrer'))
                  Padding(padding: const EdgeInsets.only(bottom: 8), child: Text('Stock insuffisant : ${manque.map((x) => x['designation']).join(', ')}', style: TextStyle(color: context.c.attention, fontWeight: FontWeight.w600))),
                Wrap(spacing: 8, children: [
                  if (s.peut('livrer'))
                    FilledButton.icon(style: FilledButton.styleFrom(backgroundColor: context.c.ok), onPressed: manque.isNotEmpty ? null : () => _livrer(l),
                        icon: const Icon(Icons.check_rounded, size: 18), label: const Text('Confirmer la livraison')),
                  if (s.peut('gererVentes')) TextButton.icon(onPressed: () => _annuler(l), icon: const Icon(Icons.close_rounded, size: 18), label: const Text('Annuler le bon')),
                ]),
              ],
            ]));
          }()),
      ]),
    ]);
  }

  Future<void> _livrer(Map<String, dynamic> l) async {
    final lignes = (l['lignes'] as List?) ?? const [];
    final v = await demanderFormulaire(context, titre: 'Livrer ${l['numero']}', ok: 'Confirmer la livraison', icone: Icons.local_shipping_outlined, champs: [
      ChampInfo('${l['clientNom']} : ${lignes.map((x) => '${nombre(num0(x['quantite']), decimales: 2)} ${x['unite'] ?? ''} ${x['designation']}').join(', ')}. Les quantités sortent du stock des produits finis.'),
      const ChampTexte('receptionnaire', 'Reçu par (nom du réceptionnaire chez le client)', max: 80),
    ]);
    if (v == null || !mounted) return;
    await agir(context, () => confirmerLivraison(l, receptionnaire: '${v['receptionnaire']}'), 'Livraison confirmée');
  }

  Future<void> _annuler(Map<String, dynamic> l) async {
    if (!await confirmer(context, 'Annuler le bon ${l['numero']} ?', 'Les quantités redeviennent « à livrer » sur la commande.', oui: 'Annuler le bon', danger: true) || !mounted) return;
    await agir(context, () => Depot.instance.enregistrer('livraisons', {...l, 'statut': 'annulee'}, 'Bon de livraison ${l['numero']} annulé'), 'Bon annulé');
  }
}

/* ================================ Stock des produits finis ================================ */

class _OngletStock extends StatelessWidget {
  const _OngletStock();

  @override
  Widget build(BuildContext context) {
    final s = Session.instance;
    final stock = stockProduits()..sort((a, b) => '${a.produit['nom']}'.compareTo('${b.produit['nom']}'));
    final voirPrix = s.peut('voirVentes');
    final modifiable = s.peut('gererProduits') || s.peut('gererVentes');
    final mouvements = (Depot.instance.lister('mouvementsProduits')..sort((a, b) => '${b['creeLe'] ?? ''}'.compareTo('${a['creeLe'] ?? ''}'))).take(25).toList();
    String nomProduit(Object? id) => '${stock.where((x) => x.produit['id'] == id).firstOrNull?.produit['nom'] ?? '—'}';
    return zoneOnglet(context, [
      Row(children: [
        Expanded(child: Text('Stock calculé : production + ajustements − livraisons.${voirPrix ? '' : ' Aucun prix n\'est affiché ici.'}', style: context.t.bodySmall)),
        if (s.peut('gererProduits')) TextButton.icon(onPressed: () => _editer(context, null), icon: const Icon(Icons.add_rounded), label: const Text('Produit')),
        if (s.peut('ajusterStockProduits')) OutlinedButton.icon(onPressed: () => _ajustement(context, stock), icon: const Icon(Icons.tune_rounded), label: const Text('Ajustement')),
        const SizedBox(width: 8),
        if (s.peut('saisirProduction')) FilledButton.icon(onPressed: () => _production(context, stock), icon: const Icon(Icons.precision_manufacturing_outlined), label: const Text('Production')),
      ]),
      const SizedBox(height: 14),
      if (stock.isEmpty) const EtatVide(icone: Icons.inventory_2_outlined, titre: 'Aucun produit au catalogue'),
      Grille(largeurMin: 330, enfants: [
        for (final (i, x) in stock.indexed)
          Apparition(index: i, child: Carte(
            onTap: modifiable ? () => _editer(context, x.produit) : null,
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Row(children: [
                Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text('${x.produit['nom']}', style: context.t.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
                  if ('${x.produit['description'] ?? ''}'.isNotEmpty) Text('${x.produit['description']}', style: context.t.bodySmall),
                ])),
                x.produit['actif'] == false ? const Pastille('Retiré', petite: true)
                    : x.bas ? Pastille('Bas · seuil ${nombre(num0(x.produit['seuilAlerte']))}', ton: Ton.attention, icone: Icons.warning_amber_rounded, petite: true)
                    : const Pastille('Suffisant', ton: Ton.ok, icone: Icons.check_circle_outline_rounded, petite: true),
              ]),
              const SizedBox(height: 10),
              Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
                Text('${nombre(x.quantite, decimales: 2)} ${x.produit['unite']}', style: context.t.headlineSmall?.copyWith(fontWeight: FontWeight.w800)),
                const Spacer(),
                if (voirPrix && prixProduit(x.produit['id'] as String) != null) Text('${fcfa(prixProduit(x.produit['id'] as String))} HT', style: context.t.labelLarge),
              ]),
              Text('Produit ${nombre(x.entrees, decimales: 2)} · livré ${nombre(x.sorties, decimales: 2)}', style: context.t.bodySmall),
            ]),
          )),
      ]),
      const SizedBox(height: 18),
      const TitreSection('Derniers mouvements'),
      if (mouvements.isEmpty) const EtatVide(icone: Icons.swap_vert_rounded, titre: 'Aucun mouvement'),
      for (final m in mouvements)
        ListTile(
          contentPadding: EdgeInsets.zero,
          leading: Icon(const ['sortie', 'ajustement_moins'].contains(m['type']) ? Icons.north_east_rounded : Icons.south_west_rounded,
              color: const ['sortie', 'ajustement_moins'].contains(m['type']) ? context.c.critique : context.c.ok),
          title: Text('${nomProduit(m['produitId'])} · ${typesMouvementProduit[m['type']] ?? m['type']}'),
          subtitle: Text([dateFr(m['date']), if ('${m['lot'] ?? ''}'.isNotEmpty) 'Lot ${m['lot']}', '${m['commentaire'] ?? ''}', '${m['auteurNom'] ?? ''}'].where((x) => x.isNotEmpty).join(' · ')),
          trailing: Text('${const ['sortie', 'ajustement_moins'].contains(m['type']) ? '−' : '+'}${nombre(num0(m['quantite']), decimales: 2)}', style: const TextStyle(fontWeight: FontWeight.w800)),
        ),
    ]);
  }

  Map<String, String> _choix(List<LigneStockProduit> stock) => {
        for (final x in stock.where((x) => x.produit['actif'] != false)) x.produit['id'] as String: '${x.produit['nom']} — en stock : ${nombre(x.quantite, decimales: 2)} ${x.produit['unite']}',
      };

  Future<void> _production(BuildContext context, List<LigneStockProduit> stock) async {
    final v = await demanderFormulaire(context, titre: 'Production (entrée en stock)', icone: Icons.precision_manufacturing_outlined, champs: [
      ChampChoix('produitId', 'Produit', _choix(stock)),
      const ChampDouble(ChampNombre('quantite', 'Quantité produite', min: 1, decimal: true), ChampTexte('lot', 'N° de lot (facultatif)', max: 40, requis: false)),
      const ChampTexte('commentaire', 'Commentaire', max: 150, requis: false, indice: 'Ex. Coulage du 12, décoffrage OK'),
    ]);
    if (v == null || !context.mounted) return;
    await agir(context, () => mouvementProduit(stock.firstWhere((x) => x.produit['id'] == v['produitId']).produit, 'production', v['quantite'] as num,
        commentaire: '${v['commentaire'] ?? ''}', lot: '${v['lot'] ?? ''}'), 'Production enregistrée');
  }

  Future<void> _ajustement(BuildContext context, List<LigneStockProduit> stock) async {
    final v = await demanderFormulaire(context, titre: 'Ajustement après inventaire', icone: Icons.tune_rounded, champs: [
      ChampChoix('produitId', 'Produit', _choix(stock)),
      const ChampDouble(ChampChoix('type', 'Sens', {'ajustement_moins': 'Retirer (casse, perte…)', 'ajustement_plus': 'Ajouter (oubli de saisie…)'}, initial: 'ajustement_moins'),
          ChampNombre('quantite', 'Quantité', min: 1, decimal: true)),
      const ChampTexte('commentaire', 'Justification (obligatoire)', max: 150, indice: 'Ex. 3 poteaux fissurés au décoffrage'),
    ], valider: (v) {
      final x = stock.where((s) => s.produit['id'] == v['produitId']).firstOrNull;
      return v['type'] == 'ajustement_moins' && x != null && (v['quantite'] as num) > x.quantite ? 'Seulement ${nombre(x.quantite, decimales: 2)} en stock.' : '';
    });
    if (v == null || !context.mounted) return;
    await agir(context, () => mouvementProduit(stock.firstWhere((x) => x.produit['id'] == v['produitId']).produit, '${v['type']}', v['quantite'] as num,
        commentaire: '${v['commentaire']}'), 'Ajustement enregistré');
  }

  Future<void> _editer(BuildContext context, Map<String, dynamic>? p) async {
    final s = Session.instance;
    final fiche = s.peut('gererProduits'), avecPrix = s.peut('gererVentes');
    final prix = p == null ? null : prixProduit(p['id'] as String);
    final v = await demanderFormulaire(context, titre: p == null ? 'Nouveau produit' : '${p['nom']}', champs: [
      if (fiche) ...[
        ChampTexte('nom', 'Désignation', max: 100, initial: p?['nom'] as String?, indice: 'Ex. Poteau béton armé 12 m'),
        ChampTexte('description', 'Description', max: 150, requis: false, initial: p?['description'] as String?, indice: 'Ex. Effort en tête 400 daN'),
        ChampDouble(ChampTexte('unite', 'Unité', max: 20, initial: (p?['unite'] as String?) ?? 'unité'),
            ChampNombre('seuilAlerte', 'Seuil d\'alerte', requis: false, decimal: true, initial: p?['seuilAlerte'] as num?)),
        if (p != null) ChampCase('retire', 'Retirer du catalogue', initial: p['actif'] == false),
      ],
      if (avecPrix) ChampNombre('prixHT', 'Prix de vente HT', requis: false, initial: prix, suffixe: 'FCFA'),
    ]);
    if (v == null || !context.mounted) return;
    await agir(context, () async {
      var produit = p;
      if (fiche) {
        produit = await Depot.instance.enregistrer('produits', {...?p, 'nom': v['nom'], 'description': v['description'] ?? '', 'unite': v['unite'],
          'seuilAlerte': v['seuilAlerte'], 'actif': v['retire'] != true}, 'Produit ${p == null ? 'ajouté' : 'modifié'} : ${v['nom']}');
      }
      if (avecPrix && produit != null && v['prixHT'] != null && v['prixHT'] != prix) {
        await Depot.instance.enregistrer('tarifs', {'id': idTarif(produit['id'] as String), 'produitId': produit['id'], 'prixHT': v['prixHT']},
            'Tarif : ${produit['nom']} à ${(v['prixHT'] as num).round()} FCFA HT');
      }
    }, 'Produit enregistré');
  }
}

/* ================================ Clients ================================ */

class _OngletClients extends StatelessWidget {
  const _OngletClients();

  @override
  Widget build(BuildContext context) {
    final d = Depot.instance;
    final clients = d.lister('clients')..sort((a, b) => '${a['nom']}'.compareTo('${b['nom']}'));
    final ventes = d.lister('ventes', (v) => v['statut'] == 'facturee');
    final enc = d.lister('encaissements');
    final gerer = Session.instance.peut('gererVentes');
    double du(Map c) => ventes.where((v) => v['clientId'] == c['id']).fold(0, (t, v) => t + situationPaiement(v, enc).reste);
    double ca(Map c) => ventes.where((v) => v['clientId'] == c['id']).fold(0, (t, v) => t + num0(v['totalHT']));
    return zoneOnglet(context, [
      Row(children: [
        Expanded(child: Text('${clients.length} client(s)', style: context.t.bodySmall)),
        if (gerer) FilledButton.icon(onPressed: () => _editer(context, null), icon: const Icon(Icons.person_add_alt_1_outlined), label: const Text('Nouveau client')),
      ]),
      const SizedBox(height: 14),
      if (clients.isEmpty) const EtatVide(icone: Icons.groups_outlined, titre: 'Aucun client'),
      Grille(largeurMin: 340, enfants: [
        for (final (i, c) in clients.indexed)
          Apparition(index: i, child: Carte(
            onTap: gerer ? () => _editer(context, c) : null,
            child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Avatar(c['nom'] as String?, taille: 42),
              const SizedBox(width: 12),
              Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('${c['nom']}', style: context.t.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
                Text([c['telephone'], c['email'], c['adresse']].where((x) => '${x ?? ''}'.isNotEmpty).join(' · '), style: context.t.bodySmall),
                if ('${c['niu'] ?? ''}'.isNotEmpty) Text('NIU ${c['niu']}', style: context.t.bodySmall),
                const SizedBox(height: 8),
                Row(children: [
                  Expanded(child: Text('Facturé HT\n${fcfa(ca(c))}', style: context.t.bodySmall)),
                  Expanded(child: Text('Reste dû\n${fcfa(du(c))}', style: context.t.bodySmall?.copyWith(color: du(c) > 0 ? context.c.attention : null, fontWeight: du(c) > 0 ? FontWeight.w700 : null))),
                ]),
              ])),
            ]),
          )),
      ]),
    ]);
  }

  Future<void> _editer(BuildContext context, Map<String, dynamic>? c) async {
    final v = await demanderFormulaire(context, titre: c == null ? 'Nouveau client' : '${c['nom']}', champs: [
      ChampTexte('nom', 'Nom ou raison sociale', max: 120, initial: c?['nom'] as String?),
      ChampDouble(ChampTexte('telephone', 'Téléphone', max: 30, requis: false, initial: c?['telephone'] as String?),
          ChampTexte('email', 'E-mail', max: 120, requis: false, initial: c?['email'] as String?)),
      ChampTexte('adresse', 'Adresse', max: 150, requis: false, initial: c?['adresse'] as String?),
      ChampDouble(ChampTexte('niu', 'N° contribuable (NIU)', max: 30, requis: false, initial: c?['niu'] as String?),
          ChampTexte('rccm', 'RCCM', max: 40, requis: false, initial: c?['rccm'] as String?)),
    ]);
    if (v == null || !context.mounted) return;
    await agir(context, () => Depot.instance.enregistrer('clients', {...?c, for (final e in v.entries) e.key: '${e.value ?? ''}'.trim()},
        'Client ${c == null ? 'ajouté' : 'modifié'} : ${v['nom']}'), 'Client enregistré');
  }
}

/* ================================ Encaissements ================================ */

class _OngletEncaissements extends StatelessWidget {
  const _OngletEncaissements();

  @override
  Widget build(BuildContext context) {
    final s = Session.instance;
    final d = Depot.instance;
    final enc = d.lister('encaissements');
    final ouvertes = [
      for (final v in d.lister('ventes', (v) => v['statut'] == 'facturee'))
        if (situationPaiement(v, enc).reste > 0) v,
    ]..sort((a, b) => '${a['dateEcheance'] ?? ''}'.compareTo('${b['dateEcheance'] ?? ''}'));
    final recents = ([...enc]..sort((a, b) => '${b['date']}${b['creeLe'] ?? ''}'.compareTo('${a['date']}${a['creeLe'] ?? ''}'))).take(30).toList();
    final peutAnnuler = s.peut('reglerVentes') || s.utilisateur?['role'] == 'daf';
    return zoneOnglet(context, [
      TitreSection('Factures à encaisser', sousTitre: '${ouvertes.length}'),
      if (ouvertes.isEmpty) const EtatVide(icone: Icons.verified_outlined, titre: 'Toutes les factures sont soldées'),
      for (final (i, v) in ouvertes.indexed)
        Apparition(index: i, child: Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: Carte(
            onTap: () => context.go('/ventes/${v['id']}'),
            child: Row(children: [
              Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('${v['numeroFacture']} · ${v['clientNom']}', style: context.t.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
                Text('Échéance ${dateFr(v['dateEcheance'])} · TTC ${fcfa(v['totalTTC'] as num?)}', style: context.t.bodySmall?.copyWith(
                    color: '${v['dateEcheance'] ?? ''}'.compareTo(aujourdhui()) < 0 ? context.c.critique : null)),
              ])),
              Text(fcfa(situationPaiement(v, enc).reste), style: context.t.titleSmall?.copyWith(fontWeight: FontWeight.w800)),
              if (s.peut('encaisser')) ...[
                const SizedBox(width: 10),
                FilledButton.tonalIcon(onPressed: () => saisirEncaissement(context, v), icon: const Icon(Icons.payments_outlined, size: 18), label: const Text('Encaisser')),
              ],
            ]),
          ),
        )),
      const SizedBox(height: 18),
      const TitreSection('Derniers encaissements'),
      if (recents.isEmpty) const EtatVide(icone: Icons.payments_outlined, titre: 'Aucun encaissement'),
      for (final e in recents)
        ListTile(
          contentPadding: EdgeInsets.zero,
          leading: CircleAvatar(backgroundColor: e['annule'] == true ? context.c.surface2 : context.c.okFond,
              child: Icon(e['annule'] == true ? Icons.block_rounded : Icons.south_west_rounded, color: e['annule'] == true ? context.c.texteDoux : context.c.ok, size: 20)),
          title: Text('${e['factureNumero'] ?? ''} · ${e['clientNom'] ?? ''}'),
          subtitle: Text([dateFr(e['date']), modesPaiement[e['mode']] ?? '${e['mode']}', if ('${e['reference'] ?? ''}'.isNotEmpty) '${e['reference']}',
            '${e['auteurNom'] ?? ''}${'${e['auteurPoste'] ?? ''}'.isNotEmpty ? ' (${e['auteurPoste']})' : ''}',
            if (e['annule'] == true) 'annulé : ${e['motifAnnulation'] ?? ''}'].join(' · ')),
          trailing: Row(mainAxisSize: MainAxisSize.min, children: [
            Text(fcfa(e['montant'] as num?), style: TextStyle(fontWeight: FontWeight.w800, decoration: e['annule'] == true ? TextDecoration.lineThrough : null)),
            if (peutAnnuler && e['annule'] != true) IconButton(tooltip: 'Annuler l\'encaissement', icon: const Icon(Icons.close_rounded, size: 18), onPressed: () => _annuler(context, e)),
          ]),
        ),
    ]);
  }

  Future<void> _annuler(BuildContext context, Map<String, dynamic> e) async {
    final v = await demanderFormulaire(context, titre: 'Annuler un encaissement', ok: 'Annuler l\'encaissement', champs: [
      ChampInfo('${fcfa(e['montant'] as num?)} sur ${e['factureNumero']} (${e['clientNom']}).'),
      const ChampTexte('motif', 'Motif', max: 150),
    ]);
    if (v == null || !context.mounted) return;
    await agir(context, () => Depot.instance.enregistrer('encaissements', {...e, 'annule': true, 'motifAnnulation': v['motif']}, 'Encaissement annulé : ${e['factureNumero']}'),
        'Encaissement annulé');
  }
}

/// Fenêtre « Encaisser » (montant proposé : le reste à payer)
Future<void> saisirEncaissement(BuildContext context, Map<String, dynamic> vente) async {
  final reste = situationPaiement(vente, Depot.instance.lister('encaissements')).reste;
  final v = await demanderFormulaire(context, titre: 'Encaisser ${vente['numeroFacture']}', ok: 'Enregistrer le paiement', icone: Icons.payments_outlined, champs: [
    ChampInfo('${vente['clientNom']} · reste à payer : ${fcfa(reste)}'),
    ChampDouble(ChampNombre('montant', 'Montant', min: 1, max: reste, initial: reste, suffixe: 'FCFA'), ChampDate('date', 'Date', initial: aujourdhui())),
    ChampChoix('mode', 'Mode de paiement', modesPaiement, initial: 'especes'),
    const ChampTexte('reference', 'Référence (n° de transaction, de chèque, de bordereau)', max: 60, requis: false),
  ], valider: (x) => (x['montant'] as num) > reste ? 'Le reste à payer est de ${fcfa(reste)}.' : '');
  if (v == null || !context.mounted) return;
  await agir(context, () => encaisser(vente, montant: v['montant'] as num, mode: '${v['mode']}', reference: '${v['reference'] ?? ''}', date: v['date'] as String?),
      'Paiement enregistré');
}

/* ================================ Réglages (DG) ================================ */

class _OngletReglages extends StatelessWidget {
  const _OngletReglages();

  @override
  Widget build(BuildContext context) {
    final r = reglagesVentes();
    return zoneOnglet(context, [
      Carte(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Text('Réglages des ventes', style: context.t.titleMedium),
        const SizedBox(height: 8),
        LigneInfo('Taux de TVA', '${'${r['tauxTVA']}'.replaceAll('.', ',')} %', icone: Icons.percent_rounded),
        LigneInfo('Délai de paiement', '${r['delaiPaiementJours']} jours', icone: Icons.event_outlined),
        LigneInfo('Validité des devis', '${r['validiteDevisJours']} jours', icone: Icons.hourglass_empty_rounded),
        LigneInfo('Mentions des factures', '${r['mentions'] ?? ''}'.isEmpty ? '—' : '${r['mentions']}', icone: Icons.notes_rounded),
        const SizedBox(height: 8),
        Text('Le nouveau taux s\'applique aux nouveaux devis ; une facture émise garde le sien. NIU et RCCM de l\'entreprise : profil de l\'entreprise.', style: context.t.bodySmall),
        const SizedBox(height: 12),
        Align(alignment: Alignment.centerLeft, child: FilledButton.icon(onPressed: () => _modifier(context, r), icon: const Icon(Icons.edit_outlined), label: const Text('Modifier'))),
      ])),
    ]);
  }

  Future<void> _modifier(BuildContext context, Map<String, dynamic> r) async {
    final v = await demanderFormulaire(context, titre: 'Réglages des ventes', champs: [
      ChampNombre('tauxTVA', 'Taux de TVA', max: 50, decimal: true, initial: r['tauxTVA'] as num?, suffixe: '%'),
      ChampDouble(ChampNombre('delaiPaiementJours', 'Délai de paiement', max: 365, initial: r['delaiPaiementJours'] as num?, suffixe: 'jours'),
          ChampNombre('validiteDevisJours', 'Validité des devis', min: 1, max: 365, initial: r['validiteDevisJours'] as num?, suffixe: 'jours')),
      ChampTexte('mentions', 'Mentions en bas des factures', max: 500, lignes: 3, requis: false, initial: r['mentions'] as String?, indice: 'Ex. Paiement par virement : banque, n° de compte…'),
    ]);
    if (v == null || !context.mounted) return;
    await agir(context, () => Depot.instance.enregistrer('tarifs', {...r, 'id': 'reglages', 'tauxTVA': v['tauxTVA'], 'delaiPaiementJours': v['delaiPaiementJours'],
      'validiteDevisJours': v['validiteDevisJours'], 'mentions': v['mentions'] ?? ''}, 'Réglages des ventes modifiés'), 'Réglages enregistrés');
  }
}
