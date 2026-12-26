/// Tableau de bord de la direction (même contenu que js/views/tableau-bord.js) :
/// la « une » interprète fidèlement les chiffres, puis les chiffres clés, budget contre avancement,
/// et les alertes (les plus graves en premier). Les marges ne sont lues que si le rôle y a droit.
library;

import 'package:fl_chart/fl_chart.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../donnees/depot.dart';
import '../../../donnees/metier.dart';
import '../../../outils/export.dart';
import '../../../outils/format.dart';
import '../../../services/session.dart';
import '../../composants/animations.dart';
import '../../composants/elements.dart';
import '../../composants/metier_ui.dart';
import '../../composants/page.dart';
import '../../theme.dart';

class _LigneTableau {
  _LigneTableau(this.chantier, this.budget, this.marge);
  final Map<String, dynamic> chantier;
  final ResumeBudget budget;
  final Map<String, dynamic>? marge;
  int get avancement => num0(chantier['avancement']).round();
  int get ecart => budget.pct - avancement;
  bool get derape => ecart > ecartDerapage;
}

String _pl(int n, String mot, [String? pluriel]) => '$n ${n > 1 ? (pluriel ?? '${mot}s') : mot}';

/// Interprétation des chiffres pour la « une » : uniquement des faits, aucune recommandation
({String titre, List<String> constats, Ton ton}) interpreter(List<_LigneTableau> lignes, List<Alerte> alertes,
    List<Map<String, dynamic>> demandes, double montantAttente, List<Map<String, dynamic>> signalements) {
  final derapages = lignes.where((l) => l.derape).toList()..sort((a, b) => b.ecart.compareTo(a.ecart));
  final enCours = lignes.where((l) => l.chantier['statut'] == 'en_cours' || l.chantier['statut'] == 'preparation').toList();
  final critiques = alertes.where((a) => a.niveau == NiveauAlerte.critique).toList();
  final retards = alertes.where((a) => a.type == 'etape_retard').toList();
  final urgents = signalements.where((s) => s['urgence'] == 'urgent').length;
  final totalPrevu = lignes.fold<double>(0, (t, l) => t + l.budget.prevu);
  final totalReel = lignes.fold<double>(0, (t, l) => t + l.budget.reel);
  final poids = enCours.fold<double>(0, (t, l) => t + l.budget.prevu);
  final avMoyen = poids > 0 ? (enCours.fold<double>(0, (t, l) => t + l.avancement * l.budget.prevu) / poids).round() : null;
  final pct = totalPrevu > 0 ? (totalReel / totalPrevu * 100).round() : 0;

  var ton = Ton.ok;
  String titre;
  if (lignes.isEmpty) {
    titre = 'Aucun chantier pour l\'instant';
  } else if (critiques.isNotEmpty) {
    ton = Ton.critique;
    titre = '${_pl(critiques.length, 'alerte critique', 'alertes critiques')}${derapages.isNotEmpty ? ' · ${_pl(derapages.length, 'chantier en dérapage', 'chantiers en dérapage')}' : ''}';
  } else if (derapages.isNotEmpty) {
    ton = Ton.attention;
    final p = derapages.length > 1;
    titre = '${derapages.length} chantier${p ? 's' : ''} sur ${lignes.length} dépense${p ? 'nt' : ''} plus vite qu\'il${p ? 's' : ''} n\'avance${p ? 'nt' : ''}';
  } else if (retards.isNotEmpty) {
    ton = Ton.attention;
    titre = _pl(retards.length, 'étape de construction en retard', 'étapes de construction en retard');
  } else {
    titre = 'Les chantiers avancent au rythme de leurs dépenses';
  }
  final constats = <String>[
    if (critiques.isNotEmpty) critiques.first.texte,
    if (totalPrevu > 0) 'Dépensé : ${fcfaCourt(totalReel)} sur ${fcfaCourt(totalPrevu)} ($pct %)${avMoyen != null ? ' · avancement moyen des chantiers en cours : $avMoyen %' : ''}',
    if (derapages.isNotEmpty) 'Le plus fort écart : ${derapages.first.chantier['nom']} (+${derapages.first.ecart} pts)',
    if (retards.isNotEmpty && (critiques.isNotEmpty || derapages.isNotEmpty)) _pl(retards.length, 'étape en retard', 'étapes en retard'),
    if (demandes.isNotEmpty) '${_pl(demandes.length, 'achat à valider', 'achats à valider')} (${fcfaCourt(montantAttente)})',
    if (signalements.isNotEmpty) '${_pl(signalements.length, 'signalement ouvert', 'signalements ouverts')}${urgents > 0 ? ', dont $urgents urgent${urgents > 1 ? 's' : ''}' : ''}',
  ];
  return (titre: titre, constats: constats.take(5).toList(), ton: ton);
}

class EcranTableauBord extends StatelessWidget {
  const EcranTableauBord({super.key});

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: Depot.instance,
      builder: (context, _) {
        final s = Session.instance;
        final d = Depot.instance;
        final chantiers = s.chantiersVisibles(d.lister('chantiers'));
        final voirMarges = s.peut('voirMarges');
        final marges = voirMarges ? d.lister('marges') : const <Map<String, dynamic>>[];
        final lignes = [
          for (final c in chantiers) _LigneTableau(c, resumeBudget(c['id'] as String), marges.where((m) => m['chantierId'] == c['id']).firstOrNull),
        ];
        final alertes = calculerAlertes(chantiers);
        final demandes = d.lister('demandesAchat', (x) => x['statut'] == 'en_attente' && s.estMembre(x['chantierId'] as String?));
        final montantAttente = demandes.fold<double>(0, (t, x) => t + num0(x['quantite']) * num0(x['prixUnitaireEstime']));
        final signalements = d.lister('signalements', (x) => x['statut'] == 'ouvert' && s.estMembre(x['chantierId'] as String?));
        final totalPrevu = lignes.fold<double>(0, (t, l) => t + l.budget.prevu);
        final totalReel = lignes.fold<double>(0, (t, l) => t + l.budget.reel);
        final totalMarche = marges.fold<double>(0, (t, m) => t + num0(m['montantMarche']));
        final une = interpreter(lignes, alertes, demandes, montantAttente, signalements);
        final pctTotal = pourcent(totalReel, totalPrevu);

        return PageBtp(
          titre: 'Tableau de bord',
          sousTitre: 'Situation au ${dateFr(aujourdhui())} · ${_pl(chantiers.length, 'chantier')}',
          actions: [
            if (s.peut('exporter'))
              IconButton(tooltip: 'Exporter (Excel)', icon: const Icon(Icons.download_rounded), onPressed: () => _exporter(context, lignes, voirMarges)),
          ],
          enfants: [
            Apparition(child: _Une(titre: une.titre, constats: une.constats, ton: une.ton)),
            const SizedBox(height: 16),
            Grille(largeurMin: 230, enfants: [
              Apparition(index: 1, child: TuileKpi(libelle: 'Budget engagé', icone: Icons.account_balance_wallet_outlined, valeur: totalPrevu, format: fcfaCourt,
                  detail: '${_pl(chantiers.length, 'chantier')}${voirMarges && totalMarche > 0 ? ' · marchés ${fcfaCourt(totalMarche)}' : ''}')),
              Apparition(index: 2, child: Carte(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  Container(padding: const EdgeInsets.all(7), decoration: BoxDecoration(color: Ton.accent.fond(context), borderRadius: BorderRadius.circular(10)),
                      child: Icon(Icons.payments_outlined, size: 18, color: Ton.accent.texte(context))),
                  const SizedBox(width: 10),
                  Text('Dépensé à ce jour', style: context.t.bodySmall?.copyWith(fontWeight: FontWeight.w600)),
                ]),
                const SizedBox(height: 12),
                CompteurAnime(valeur: totalReel, format: fcfaCourt, style: context.t.headlineSmall?.copyWith(fontWeight: FontWeight.w800)),
                const SizedBox(height: 8),
                JaugeAnimee(pourcent: pctTotal.toDouble(), hauteur: 6),
                const SizedBox(height: 4),
                Text('$pctTotal % du budget', style: context.t.bodySmall),
              ]))),
              Apparition(index: 3, child: TuileKpi(libelle: 'Achats à valider', icone: Icons.shopping_cart_checkout_rounded, ton: Ton.attention,
                  valeur: demandes.length.toDouble(), format: (v) => nombre(v.round()), detail: '${fcfaCourt(montantAttente)} en attente',
                  onTap: () => context.go('/achats?filtre=en_attente'))),
              Apparition(index: 4, child: TuileKpi(libelle: 'Signalements ouverts', icone: Icons.campaign_outlined, ton: Ton.info,
                  valeur: signalements.length.toDouble(), format: (v) => nombre(v.round()),
                  detail: '${signalements.where((x) => x['urgence'] == 'urgent').length} urgent(s)', onTap: () => context.go('/signalements'))),
            ]),
            const SizedBox(height: 22),
            LayoutBuilder(builder: (context, c) {
              final budget = _SectionBudget(lignes: lignes);
              final listeAlertes = _SectionAlertes(alertes: alertes);
              if (c.maxWidth < 960) return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [budget, const SizedBox(height: 18), listeAlertes]);
              return Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Expanded(flex: 3, child: budget),
                const SizedBox(width: 20),
                Expanded(flex: 2, child: listeAlertes),
              ]);
            }),
          ],
        );
      },
    );
  }

  Future<void> _exporter(BuildContext context, List<_LigneTableau> lignes, bool voirMarges) async {
    final ok = await exporterCsv<_LigneTableau>('tableau_de_bord.csv', [
      Colonne('Chantier', (l) => l.chantier['nom']),
      Colonne('Ville', (l) => l.chantier['ville']),
      Colonne('Budget prévu (FCFA)', (l) => l.budget.prevu.round()),
      Colonne('Dépensé (FCFA)', (l) => l.budget.reel.round()),
      Colonne('% budget', (l) => l.budget.pct),
      Colonne('% avancement', (l) => l.avancement),
      if (voirMarges) Colonne('Montant du marché (FCFA)', (l) => l.marge?['montantMarche'] ?? ''),
      if (voirMarges) Colonne('Marge prévue %', (l) => l.marge?['margePrevuePct'] ?? ''),
    ], lignes);
    if (ok && context.mounted) message(context, 'Export enregistré.', succes: true);
  }
}

/// La « une » : bandeau d'interprétation en dégradé, teinté selon la gravité
class _Une extends StatelessWidget {
  const _Une({required this.titre, required this.constats, required this.ton});
  final String titre;
  final List<String> constats;
  final Ton ton;

  @override
  Widget build(BuildContext context) {
    final teinte = switch (ton) { Ton.critique => const Color(0xFFE03131), Ton.attention => Marque.accent, _ => const Color(0xFF2F9E44) };
    final icone = switch (ton) { Ton.critique => Icons.error_rounded, Ton.attention => Icons.warning_rounded, _ => Icons.verified_rounded };
    return Container(
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(Mesures.rayon + 4),
        gradient: LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight,
            colors: [Marque.encreClaire, Color.lerp(Marque.encre, teinte, .28)!]),
        boxShadow: [BoxShadow(color: teinte.withValues(alpha: .18), blurRadius: 30, offset: const Offset(0, 12))],
      ),
      padding: const EdgeInsets.all(22),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Container(
          padding: const EdgeInsets.all(10),
          decoration: BoxDecoration(color: teinte.withValues(alpha: .22), borderRadius: BorderRadius.circular(14)),
          child: Icon(icone, color: Color.lerp(teinte, Colors.white, .35), size: 28),
        ),
        const SizedBox(width: 16),
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(titre, style: context.t.titleLarge?.copyWith(color: Colors.white, fontWeight: FontWeight.w800, height: 1.2)),
          if (constats.isNotEmpty) const SizedBox(height: 10),
          for (final (i, c) in constats.indexed)
            Apparition(
              index: i + 1,
              child: Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Padding(padding: const EdgeInsets.only(top: 7, right: 8), child: Container(width: 5, height: 5, decoration: BoxDecoration(color: teinte, shape: BoxShape.circle))),
                  Expanded(child: Text(c, style: const TextStyle(color: Colors.white70, height: 1.35))),
                ]),
              ),
            ),
        ])),
      ]),
    );
  }
}

class _SectionBudget extends StatelessWidget {
  const _SectionBudget({required this.lignes});
  final List<_LigneTableau> lignes;

  @override
  Widget build(BuildContext context) {
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      const TitreSection('Budget consommé et avancement', sousTitre: 'Un écart de plus de $ecartDerapage points signale un dérapage.'),
      if (lignes.isEmpty) const EtatVide(icone: Icons.apartment_rounded, titre: 'Aucun chantier'),
      if (lignes.length >= 2) Apparition(child: Carte(child: SizedBox(height: 220, child: _Graphique(lignes: lignes)))),
      if (lignes.length >= 2) const SizedBox(height: 12),
      for (final (i, l) in lignes.indexed) Apparition(index: i, child: Padding(padding: const EdgeInsets.only(bottom: 10), child: _CarteChantier(l))),
    ]);
  }
}

class _CarteChantier extends StatelessWidget {
  const _CarteChantier(this.l);
  final _LigneTableau l;

  @override
  Widget build(BuildContext context) {
    final n = niveauBudget(l.budget.pct);
    return Carte(
      onTap: () => context.go('/chantiers/${l.chantier['id']}'),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('${l.chantier['nom']}', style: context.t.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
            const SizedBox(height: 2),
            Text('${fcfaCourt(l.budget.reel)} sur ${fcfaCourt(l.budget.prevu)}${l.marge != null ? ' · marge prévue ${l.marge!['margePrevuePct']} %' : ''}',
                style: context.t.bodySmall),
          ])),
          const SizedBox(width: 8),
          l.derape
              ? Pastille('Écart +${l.ecart} pts', ton: Ton.attention, icone: Icons.trending_up_rounded, petite: true)
              : Pastille(n.texte, ton: n.ton, icone: n.icone, petite: true),
        ]),
        const SizedBox(height: 14),
        _Barre(libelle: 'Budget', pct: l.budget.pct.toDouble(), repere: l.avancement.toDouble()),
        const SizedBox(height: 8),
        _Barre(libelle: 'Travaux', pct: l.avancement.toDouble(), couleur: context.c.neutreJauge),
      ]),
    );
  }
}

class _Barre extends StatelessWidget {
  const _Barre({required this.libelle, required this.pct, this.couleur, this.repere});
  final String libelle;
  final double pct;
  final Color? couleur;
  final double? repere;

  @override
  Widget build(BuildContext context) {
    return Row(children: [
      SizedBox(width: 62, child: Text(libelle, style: context.t.bodySmall)),
      Expanded(child: JaugeAnimee(pourcent: pct, couleur: couleur, repere: repere)),
      SizedBox(width: 52, child: Text('${pct.round()} %', textAlign: TextAlign.right, style: context.t.labelLarge?.copyWith(fontFeatures: const [FontFeature.tabularFigures()]))),
    ]);
  }
}

/// Graphique en barres : budget consommé (couleur selon niveau) contre avancement des travaux (gris)
class _Graphique extends StatelessWidget {
  const _Graphique({required this.lignes});
  final List<_LigneTableau> lignes;

  @override
  Widget build(BuildContext context) {
    final c = context.c;
    final accent = Theme.of(context).colorScheme.primary;
    final maxY = [100, ...lignes.map((l) => l.budget.pct), ...lignes.map((l) => l.avancement)].reduce((a, b) => a > b ? a : b).toDouble();
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Row(children: [
        _Legende(couleur: accent, texte: 'Budget consommé'),
        const SizedBox(width: 16),
        _Legende(couleur: c.neutreJauge, texte: 'Avancement des travaux'),
      ]),
      const SizedBox(height: 12),
      Expanded(
        child: BarChart(
          BarChartData(
            maxY: (maxY / 20).ceil() * 20.0,
            alignment: BarChartAlignment.spaceAround,
            barTouchData: BarTouchData(
              touchTooltipData: BarTouchTooltipData(
                getTooltipColor: (_) => Marque.encre,
                getTooltipItem: (g, _, r, i) => BarTooltipItem('${lignes[g.x].chantier['nom']}\n${i == 0 ? 'Budget' : 'Travaux'} : ${r.toY.round()} %',
                    const TextStyle(color: Colors.white, fontWeight: FontWeight.w600, fontSize: 12)),
              ),
            ),
            gridData: FlGridData(drawVerticalLine: false, horizontalInterval: 25, getDrawingHorizontalLine: (_) => FlLine(color: c.filet, strokeWidth: 1)),
            borderData: FlBorderData(show: false),
            titlesData: FlTitlesData(
              topTitles: const AxisTitles(),
              rightTitles: const AxisTitles(),
              leftTitles: AxisTitles(sideTitles: SideTitles(showTitles: true, reservedSize: 36, interval: 25,
                  getTitlesWidget: (v, _) => Text('${v.round()} %', style: context.t.bodySmall?.copyWith(fontSize: 10)))),
              bottomTitles: AxisTitles(sideTitles: SideTitles(showTitles: true, reservedSize: 26, getTitlesWidget: (v, _) {
                final nom = '${lignes[v.toInt()].chantier['nom']}';
                return Padding(padding: const EdgeInsets.only(top: 6), child: Text(nom.length > 14 ? '${nom.substring(0, 13)}…' : nom, style: context.t.bodySmall?.copyWith(fontSize: 10.5)));
              })),
            ),
            barGroups: [
              for (final (i, l) in lignes.indexed)
                BarChartGroupData(x: i, barsSpace: 4, barRods: [
                  BarChartRodData(toY: l.budget.pct.toDouble(), width: 14, borderRadius: const BorderRadius.vertical(top: Radius.circular(5)),
                      color: l.budget.pct >= 100 ? c.critiqueJauge : l.derape || l.budget.pct >= 80 ? c.attentionJauge : accent),
                  BarChartRodData(toY: l.avancement.toDouble(), width: 14, borderRadius: const BorderRadius.vertical(top: Radius.circular(5)), color: c.neutreJauge),
                ]),
            ],
          ),
          duration: const Duration(milliseconds: 700),
          curve: Curves.easeOutCubic,
        ),
      ),
    ]);
  }
}

class _Legende extends StatelessWidget {
  const _Legende({required this.couleur, required this.texte});
  final Color couleur;
  final String texte;

  @override
  Widget build(BuildContext context) => Row(mainAxisSize: MainAxisSize.min, children: [
        Container(width: 10, height: 10, decoration: BoxDecoration(color: couleur, borderRadius: BorderRadius.circular(3))),
        const SizedBox(width: 6),
        Text(texte, style: context.t.bodySmall),
      ]);
}

class _SectionAlertes extends StatelessWidget {
  const _SectionAlertes({required this.alertes});
  final List<Alerte> alertes;

  @override
  Widget build(BuildContext context) {
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      TitreSection('Alertes', action: Pastille('${alertes.length}', ton: alertes.isEmpty ? Ton.ok : Ton.attention, petite: true)),
      if (alertes.isEmpty)
        const Carte(child: EtatVide(icone: Icons.verified_outlined, titre: 'Aucune alerte', texte: 'Tous les indicateurs sont au vert.'))
      else
        ConstrainedBox(
          constraints: const BoxConstraints(maxHeight: 560),
          child: ListView.builder(
            shrinkWrap: true,
            itemCount: alertes.length,
            itemBuilder: (_, i) => LigneAlerte(alertes[i], index: i),
          ),
        ),
    ]);
  }
}
