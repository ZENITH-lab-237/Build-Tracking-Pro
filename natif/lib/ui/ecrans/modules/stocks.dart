/// Stock des chantiers (même contenu que js/views/stocks.js) : état calculé à partir des mouvements,
/// entrées / sorties (on ne sort jamais plus que le stock), catalogue des articles.
/// Sans accès au budget (magasinier) : aucun prix affiché.
library;

import 'package:material_ui/material_ui.dart';

import '../../../donnees/depot.dart';
import '../../../donnees/metier.dart';
import '../../../outils/export.dart';
import '../../../outils/format.dart';
import '../../../services/session.dart';
import '../../composants/animations.dart';
import '../../composants/elements.dart';
import '../../composants/formulaire.dart';
import '../../composants/page.dart';
import '../../theme.dart';

class EcranStocks extends StatefulWidget {
  const EcranStocks({super.key, this.chantier, this.sortie = false, this.catalogue = false});
  final String? chantier;
  final bool sortie, catalogue;

  @override
  State<EcranStocks> createState() => _EcranStocksState();
}

class _EcranStocksState extends State<EcranStocks> {
  String? _chantier;

  @override
  void initState() {
    super.initState();
    _chantier = widget.chantier;
    if (widget.sortie) WidgetsBinding.instance.addPostFrameCallback((_) { if (mounted) _mouvement('sortie'); });
  }

  List<Map<String, dynamic>> get _chantiers => Session.instance.chantiersVisibles(Depot.instance.lister('chantiers'));

  String? get _choisi {
    final ch = _chantiers;
    if (ch.isEmpty) return null;
    return ch.any((c) => c['id'] == _chantier) ? _chantier : ch.first['id'] as String;
  }

  @override
  Widget build(BuildContext context) {
    return DefaultTabController(
      length: 2,
      initialIndex: widget.catalogue ? 1 : 0,
      child: ListenableBuilder(
        listenable: Depot.instance,
        builder: (context, _) => PageBtp(
          titre: 'Stock',
          bas: const TabBar(isScrollable: true, tabAlignment: TabAlignment.start, tabs: [
            Tab(height: 46, child: Row(mainAxisSize: MainAxisSize.min, children: [Icon(Icons.inventory_2_outlined, size: 18), SizedBox(width: 8), Text('État du stock')])),
            Tab(height: 46, child: Row(mainAxisSize: MainAxisSize.min, children: [Icon(Icons.category_outlined, size: 18), SizedBox(width: 8), Text('Catalogue des articles')])),
          ]),
          corps: TabBarView(children: [_etat(context), _catalogue(context)]),
        ),
      ),
    );
  }

  Widget _zone(List<Widget> enfants) => ListView(
        padding: EdgeInsets.fromLTRB(context.large ? 28 : 16, 16, context.large ? 28 : 16, 96),
        children: [Center(child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 1180), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: enfants)))],
      );

  Widget _etat(BuildContext context) {
    final s = Session.instance;
    final d = Depot.instance;
    final id = _choisi;
    if (id == null) return _zone(const [EtatVide(icone: Icons.apartment_rounded, titre: 'Aucun chantier accessible')]);
    final chantier = d.obtenir('chantiers', id)!;
    final stock = stockChantier(id)..sort((a, b) => '${a.article['nom']}'.compareTo('${b.article['nom']}'));
    final mouvements = (d.lister('mouvementsStock', (m) => m['chantierId'] == id)
          ..sort((a, b) => '${b['date']}${b['creeLe'] ?? ''}'.compareTo('${a['date']}${a['creeLe'] ?? ''}')))
        .take(30).toList();
    final peut = s.peut('mouvementStock') && s.estMembre(id);
    final bas = stock.where((x) => x.bas).length;
    return _zone([
      Wrap(spacing: 10, runSpacing: 10, crossAxisAlignment: WrapCrossAlignment.center, children: [
        SizedBox(width: 320, child: DropdownButtonFormField<String>(
          initialValue: id, isExpanded: true, decoration: const InputDecoration(labelText: 'Chantier', isDense: true),
          items: [for (final c in _chantiers) DropdownMenuItem(value: c['id'] as String, child: Text('${c['nom']}', overflow: TextOverflow.ellipsis))],
          onChanged: (v) => setState(() => _chantier = v),
        )),
        if (s.peut('exporter'))
          OutlinedButton.icon(onPressed: () => exporterCsv<LigneStock>('stock_${chantier['nom']}.csv', [
                Colonne('Article', (x) => x.article['nom']), Colonne('Unité', (x) => x.article['unite']), Colonne('Entrées', (x) => x.entrees),
                Colonne('Sorties', (x) => x.sorties), Colonne('En stock', (x) => x.quantite), Colonne('Seuil d\'alerte', (x) => x.article['seuilAlerte']),
              ], stock), icon: const Icon(Icons.download_rounded), label: const Text('Exporter')),
        if (peut) ...[
          OutlinedButton.icon(onPressed: () => _mouvement('entree'), icon: const Icon(Icons.login_rounded), label: const Text('Entrée')),
          FilledButton.icon(onPressed: () => _mouvement('sortie'), icon: const Icon(Icons.logout_rounded), label: const Text('Sortie')),
        ],
      ]),
      const SizedBox(height: 16),
      Grille(largeurMin: 220, enfants: [
        TuileKpi(libelle: 'Articles suivis', icone: Icons.category_outlined, valeur: stock.length.toDouble(), format: (v) => nombre(v.round())),
        TuileKpi(libelle: 'Stocks bas', icone: Icons.warning_amber_rounded, ton: bas > 0 ? Ton.attention : Ton.ok, valeur: bas.toDouble(), format: (v) => nombre(v.round())),
        TuileKpi(libelle: 'Mouvements (30 derniers)', icone: Icons.swap_vert_rounded, ton: Ton.info, valeur: mouvements.length.toDouble(), format: (v) => nombre(v.round())),
      ]),
      const SizedBox(height: 18),
      LayoutBuilder(builder: (_, k) {
        final etat = Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          TitreSection('État du stock — ${chantier['nom']}'),
          if (stock.isEmpty) const EtatVide(icone: Icons.inventory_2_outlined, titre: 'Aucun mouvement sur ce chantier'),
          for (final (i, x) in stock.indexed) Apparition(index: i, child: Padding(padding: const EdgeInsets.only(bottom: 8), child: _CarteStock(x))),
        ]);
        final mvts = Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          const TitreSection('Derniers mouvements'),
          if (mouvements.isEmpty) const EtatVide(icone: Icons.swap_vert_rounded, titre: 'Aucun mouvement'),
          for (final m in mouvements) _LigneMouvement(m),
        ]);
        return k.maxWidth < 900
            ? Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [etat, const SizedBox(height: 12), mvts])
            : Row(crossAxisAlignment: CrossAxisAlignment.start, children: [Expanded(flex: 3, child: etat), const SizedBox(width: 18), Expanded(flex: 2, child: mvts)]);
      }),
    ]);
  }

  Future<void> _mouvement(String type) async {
    final id = _choisi;
    if (id == null) return;
    final stock = stockChantier(id);
    final articles = Depot.instance.lister('articles', (a) => a['actif'] != false)..sort((a, b) => '${a['nom']}'.compareTo('${b['nom']}'));
    double dispo(Object? aid) => stock.where((x) => x.article['id'] == aid).firstOrNull?.quantite ?? 0;
    final v = await demanderFormulaire(context, titre: type == 'sortie' ? 'Sortie de stock' : 'Entrée de stock (hors commande)', icone: type == 'sortie' ? Icons.logout_rounded : Icons.login_rounded, champs: [
      ChampChoix('articleId', 'Article', {for (final a in articles) a['id'] as String: '${a['nom']} — en stock : ${nombre(dispo(a['id']), decimales: 2)} ${a['unite']}'}),
      ChampDouble(const ChampNombre('quantite', 'Quantité', min: 0.01, decimal: true), ChampDate('date', 'Date', initial: aujourdhui())),
      ChampTexte('motif', type == 'sortie' ? 'Pour quel ouvrage ?' : 'Origine (transfert, retour…)', max: 150,
          indice: type == 'sortie' ? 'Ex. Dalle R+2, poteaux axe B' : 'Ex. Transfert depuis le dépôt central'),
    ], valider: (v) {
      if (type != 'sortie') return '';
      final q = dispo(v['articleId']);
      return (v['quantite'] as double) > q ? 'Stock insuffisant : seulement ${nombre(q, decimales: 2)} disponible(s).' : '';
    });
    if (v == null) return;
    final a = Depot.instance.obtenir('articles', v['articleId'] as String)!;
    await Depot.instance.enregistrer('mouvementsStock', {
      'chantierId': id, 'articleId': v['articleId'], 'type': type, 'quantite': v['quantite'], 'date': v['date'], 'motif': v['motif'],
    }, '${type == 'sortie' ? 'Sortie' : 'Entrée'} : ${nombre(v['quantite'] as double, decimales: 2)} ${a['unite']} ${a['nom']}');
    if (mounted) message(context, 'Mouvement enregistré', succes: true);
  }

  Widget _catalogue(BuildContext context) {
    final s = Session.instance;
    final gerer = s.peut('gererArticles');
    final voirMontants = s.peut('voirBudget');
    final articles = Depot.instance.lister('articles')..sort((a, b) => '${a['nom']}'.compareTo('${b['nom']}'));
    return _zone([
      Row(children: [
        Expanded(child: Text('Le seuil d\'alerte déclenche l\'alerte « stock bas ». Le prix de référence est proposé dans les demandes d\'achat.', style: context.t.bodySmall)),
        if (gerer) FilledButton.icon(onPressed: () => _article(null), icon: const Icon(Icons.add_rounded), label: const Text('Nouvel article')),
      ]),
      const SizedBox(height: 12),
      if (articles.isEmpty) const EtatVide(icone: Icons.category_outlined, titre: 'Catalogue vide'),
      Grille(largeurMin: 300, enfants: [
        for (final (i, a) in articles.indexed)
          Apparition(index: i, child: Carte(
            onTap: gerer ? () => _article(a) : null,
            child: Row(children: [
              Container(width: 42, height: 42, decoration: BoxDecoration(color: context.c.accentDoux, borderRadius: BorderRadius.circular(12)),
                  child: Icon(Icons.inventory_outlined, color: Theme.of(context).colorScheme.primary)),
              const SizedBox(width: 12),
              Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('${a['nom']}', style: context.t.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
                Text('${a['unite']} · seuil ${nombre(num0(a['seuilAlerte']), decimales: 2)}${voirMontants ? ' · ${fcfa(a['prixRef'] as num?)}' : ''}', style: context.t.bodySmall),
              ])),
              a['actif'] == false ? const Pastille('Retiré', petite: true) : const Pastille('Actif', ton: Ton.ok, petite: true),
            ]),
          )),
      ]),
    ]);
  }

  Future<void> _article(Map<String, dynamic>? a) async {
    final voirMontants = Session.instance.peut('voirBudget');
    final v = await demanderFormulaire(context, titre: a == null ? 'Nouvel article' : 'Modifier l\'article', champs: [
      ChampTexte('nom', 'Désignation', max: 100, initial: a?['nom'] as String?, indice: 'Ex. Tôle bac alu 6/10'),
      ChampDouble(ChampTexte('unite', 'Unité', max: 20, initial: a?['unite'] as String?, indice: 'sac, m³, barre…'),
          ChampNombre('seuilAlerte', 'Seuil d\'alerte', decimal: true, initial: a?['seuilAlerte'] as num?)),
      if (voirMontants) ChampNombre('prixRef', 'Prix de référence', requis: false, initial: a?['prixRef'] as num?, suffixe: 'FCFA'),
      if (a != null) ChampCase('retire', 'Retirer du catalogue', initial: a['actif'] == false, detail: 'L\'historique est conservé.'),
    ]);
    if (v == null) return;
    await Depot.instance.enregistrer('articles', {
      ...?a, 'nom': v['nom'], 'unite': v['unite'], 'seuilAlerte': v['seuilAlerte'],
      'prixRef': voirMontants ? (v['prixRef'] ?? 0) : (a?['prixRef'] ?? 0), 'actif': v['retire'] != true,
    }, 'Article ${a == null ? 'ajouté' : 'modifié'} : ${v['nom']}');
    if (mounted) message(context, 'Article enregistré', succes: true);
  }
}

class _CarteStock extends StatelessWidget {
  const _CarteStock(this.x);
  final LigneStock x;

  @override
  Widget build(BuildContext context) {
    final seuil = num0(x.article['seuilAlerte']);
    final ref = [x.entrees, seuil * 3, 1.0].reduce((a, b) => a > b ? a : b);
    return Carte(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Row(children: [
        Expanded(child: Text('${x.article['nom']}', style: context.t.titleSmall?.copyWith(fontWeight: FontWeight.w700))),
        x.bas
            ? Pastille('Bas · seuil ${nombre(seuil, decimales: 2)}', ton: Ton.attention, icone: Icons.warning_amber_rounded, petite: true)
            : const Pastille('Suffisant', ton: Ton.ok, icone: Icons.check_circle_outline_rounded, petite: true),
      ]),
      const SizedBox(height: 10),
      JaugeAnimee(pourcent: (x.quantite / ref * 100).clamp(0, 100).toDouble(), couleur: x.bas ? context.c.attentionJauge : context.c.ok, repere: seuil / ref * 100),
      const SizedBox(height: 8),
      Row(children: [
        Text('${nombre(x.quantite, decimales: 2)} ${x.article['unite']}', style: context.t.titleMedium?.copyWith(fontWeight: FontWeight.w800)),
        const Spacer(),
        Text('Entrées ${nombre(x.entrees, decimales: 2)} · Sorties ${nombre(x.sorties, decimales: 2)}', style: context.t.bodySmall),
      ]),
    ]));
  }
}

class _LigneMouvement extends StatelessWidget {
  const _LigneMouvement(this.m);
  final Map<String, dynamic> m;

  @override
  Widget build(BuildContext context) {
    final a = Depot.instance.obtenir('articles', m['articleId'] as String?);
    final entree = m['type'] == 'entree';
    final couleur = entree ? context.c.ok : context.c.critique;
    return ListTile(
      contentPadding: EdgeInsets.zero,
      leading: CircleAvatar(backgroundColor: (entree ? context.c.okFond : context.c.critiqueFond), child: Icon(entree ? Icons.south_west_rounded : Icons.north_east_rounded, color: couleur, size: 20)),
      title: Text('${a?['nom'] ?? '?'}', maxLines: 1, overflow: TextOverflow.ellipsis),
      subtitle: Text('${dateFr(m['date'])} · ${m['motif'] ?? ''}', maxLines: 2, overflow: TextOverflow.ellipsis),
      trailing: Text('${entree ? '+' : '−'}${nombre(num0(m['quantite']), decimales: 2)} ${a?['unite'] ?? ''}', style: TextStyle(color: couleur, fontWeight: FontWeight.w800)),
    );
  }
}
