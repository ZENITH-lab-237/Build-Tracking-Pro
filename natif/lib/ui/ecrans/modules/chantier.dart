/// Fiche d'un chantier en onglets (même organisation que js/views/chantier.js) :
///   Budget (prévu par lot contre dépenses réelles, import du DQE), Dépenses (saisie + justificatif photo),
///   Étapes (avancement pondéré), Rapports, Infos et équipe. Les équipes ne voient ni budget ni dépenses.
library;

import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../donnees/depot.dart';
import '../../../donnees/droits.g.dart';
import '../../../donnees/metier.dart';
import '../../../outils/export.dart';
import '../../../outils/format.dart';
import '../../../outils/images.dart';
import '../../../services/serveur.dart';
import '../../../services/session.dart';
import '../../composants/animations.dart';
import '../../composants/elements.dart';
import '../../composants/formulaire.dart';
import '../../composants/metier_ui.dart';
import '../../composants/page.dart';
import '../../theme.dart';

class EcranChantier extends StatelessWidget {
  const EcranChantier({super.key, required this.id, this.onglet});
  final String id;
  final String? onglet;

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: Listenable.merge([Depot.instance, Session.instance]),
      builder: (context, _) {
        final s = Session.instance;
        final c = Depot.instance.obtenir('chantiers', id);
        if (c == null || !s.estMembre(id)) {
          return const PageBtp(titre: 'Chantier', retour: true, enfants: [
            EtatVide(icone: Icons.lock_outline_rounded, titre: 'Chantier non accessible', texte: 'Ce chantier n\'existe pas ou vous n\'en faites pas partie.'),
          ]);
        }
        final voirBudget = s.peut('voirBudget');
        final onglets = <(String, String, IconData)>[
          if (voirBudget) ('budget', 'Budget', Icons.account_balance_wallet_outlined),
          if (voirBudget) ('depenses', 'Dépenses', Icons.receipt_long_outlined),
          ('etapes', 'Étapes', Icons.event_note_outlined),
          ('rapports', 'Rapports', Icons.assignment_outlined),
          ('infos', 'Infos et équipe', Icons.groups_outlined),
        ];
        final index = onglets.indexWhere((o) => o.$1 == onglet).clamp(0, onglets.length - 1);
        final budget = voirBudget ? resumeBudget(id) : null;
        return DefaultTabController(
          key: ValueKey('$id-${onglets.length}'),
          length: onglets.length,
          initialIndex: index,
          child: PageBtp(
            titre: '${c['nom']}',
            sousTitre: '${c['ville'] ?? ''} · ${c['client'] ?? ''}',
            retour: true,
            actions: [Padding(padding: const EdgeInsets.only(right: 4), child: pastilleStatut(statutsChantier, c['statut'] as String?, petite: false))],
            bas: TabBar(isScrollable: true, tabAlignment: TabAlignment.start, tabs: [
              for (final o in onglets) Tab(height: 46, child: Row(mainAxisSize: MainAxisSize.min, children: [Icon(o.$3, size: 18), const SizedBox(width: 8), Text(o.$2)])),
            ]),
            corps: TabBarView(children: [
              for (final o in onglets)
                switch (o.$1) {
                  'budget' => _OngletBudget(chantier: c, budget: budget!),
                  'depenses' => _OngletDepenses(chantier: c, budget: budget!),
                  'etapes' => _OngletEtapes(chantier: c),
                  'rapports' => _OngletRapports(chantier: c),
                  _ => _OngletInfos(chantier: c, budget: budget),
                },
            ]),
          ),
        );
      },
    );
  }
}

/// Contenu défilant d'un onglet, largeur limitée
class _Zone extends StatelessWidget {
  const _Zone({required this.enfants});
  final List<Widget> enfants;

  @override
  Widget build(BuildContext context) {
    return RefreshIndicator(
      onRefresh: Depot.instance.synchroniser,
      child: ListView(
        padding: EdgeInsets.fromLTRB(context.large ? 28 : 16, 16, context.large ? 28 : 16, 96),
        children: [Center(child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 1180), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: enfants)))],
      ),
    );
  }
}

/* ================================ Budget ================================ */

class _OngletBudget extends StatelessWidget {
  const _OngletBudget({required this.chantier, required this.budget});
  final Map<String, dynamic> chantier;
  final ResumeBudget budget;

  @override
  Widget build(BuildContext context) {
    final s = Session.instance;
    final modifiable = s.peut('modifierBudget') && s.estMembre(chantier['id'] as String);
    final n = niveauBudget(budget.pct);
    return _Zone(enfants: [
      Grille(largeurMin: 220, enfants: [
        Apparition(child: TuileKpi(libelle: 'Budget prévu', icone: Icons.account_balance_wallet_outlined, valeur: budget.prevu, format: fcfa)),
        Apparition(index: 1, child: TuileKpi(libelle: 'Dépensé', icone: Icons.payments_outlined, ton: n.ton, valeur: budget.reel, format: fcfa, detail: '${budget.pct} % · ${n.texte}')),
        Apparition(index: 2, child: TuileKpi(libelle: 'Reste disponible', icone: Icons.savings_outlined, ton: budget.reste < 0 ? Ton.critique : Ton.ok, valeur: budget.reste, format: fcfa)),
      ]),
      const SizedBox(height: 14),
      Wrap(spacing: 8, runSpacing: 8, children: [
        if (s.peut('exporter'))
          OutlinedButton.icon(onPressed: () => _exporter(context), icon: const Icon(Icons.download_rounded), label: const Text('Exporter')),
        if (modifiable) ...[
          OutlinedButton.icon(onPressed: () => _importer(context), icon: const Icon(Icons.upload_file_rounded), label: const Text('Importer un DQE')),
          TextButton.icon(onPressed: () => exporterCsv<List<Object>>('modele_import_budget.csv', [Colonne('Libellé', (l) => l[0]), Colonne('Montant prévu', (l) => l[1])],
              [['Installation de chantier', 5000000], ['Gros œuvre', 40000000]]), icon: const Icon(Icons.description_outlined), label: const Text('Modèle d\'import')),
          FilledButton.icon(onPressed: () => _editer(context, null), icon: const Icon(Icons.add_rounded), label: const Text('Ligne de budget')),
        ],
      ]),
      const SizedBox(height: 14),
      if (budget.lignes.isEmpty)
        const EtatVide(icone: Icons.receipt_long_outlined, titre: 'Aucune ligne de budget', texte: 'Ajoutez une ligne ou importez votre DQE (fichier Excel enregistré en CSV).'),
      for (final (i, l) in budget.lignes.indexed)
        Apparition(
          index: i,
          child: Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: Carte(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Row(children: [
                Expanded(child: Text(l.libelle, style: context.t.titleSmall?.copyWith(fontWeight: FontWeight.w700))),
                Pastille('${l.pct} %', ton: niveauBudget(l.pct).ton, icone: niveauBudget(l.pct).icone, petite: true),
                if (modifiable) IconButton(tooltip: 'Modifier', icon: const Icon(Icons.edit_outlined, size: 20), onPressed: () => _editer(context, l)),
                if (s.peut('supprimerBudget')) IconButton(tooltip: 'Supprimer', icon: const Icon(Icons.delete_outline_rounded, size: 20), onPressed: () => _supprimer(context, l)),
              ]),
              const SizedBox(height: 8),
              JaugeAnimee(pourcent: l.pct.toDouble()),
              const SizedBox(height: 10),
              Row(children: [
                Expanded(child: _Chiffre('Prévu', fcfa(l.prevu))),
                Expanded(child: _Chiffre('Réel', fcfa(l.reel))),
                Expanded(child: _Chiffre('Reste', fcfa(l.reste), couleur: l.reste < 0 ? context.c.critique : null)),
              ]),
            ])),
          ),
        ),
    ]);
  }

  Future<void> _exporter(BuildContext context) => exporterCsv<LigneBudgetCalculee>('budget_${chantier['nom']}.csv', [
        Colonne('Lot', (l) => l.libelle),
        Colonne('Prévu (FCFA)', (l) => l.prevu.round()),
        Colonne('Réel (FCFA)', (l) => l.reel.round()),
        Colonne('Reste (FCFA)', (l) => l.reste.round()),
        Colonne('% consommé', (l) => l.pct),
      ], budget.lignes);

  Future<void> _importer(BuildContext context) async {
    String? texte;
    try {
      texte = await choisirCsv();
    } on FormatException catch (e) {
      if (context.mounted) message(context, e.message, erreur: true);
      return;
    }
    if (texte == null || !context.mounted) return;
    final donnees = lireCsv(texte).where((l) => l.length >= 2 && l[0].trim().isNotEmpty && lireMontant(l[1]) != null).toList();
    if (donnees.isEmpty) {
      message(context, 'Aucune ligne valide (colonnes attendues : Libellé ; Montant)', erreur: true);
      return;
    }
    final total = donnees.fold<double>(0, (t, l) => t + lireMontant(l[1])!);
    if (!await confirmer(context, 'Import du DQE', 'Importer ${donnees.length} ligne(s) pour un total de ${fcfa(total)} dans « ${chantier['nom']} » ?', oui: 'Importer')) return;
    for (final (i, l) in donnees.indexed) {
      final libelle = l[0].trim();
      await Depot.instance.enregistrer('lignesBudget', {
        'chantierId': chantier['id'], 'libelle': libelle.length > 120 ? libelle.substring(0, 120) : libelle, 'montantPrevu': lireMontant(l[1]), 'ordre': budget.lignes.length + i,
      }, 'Ligne de budget importée : $libelle');
    }
    if (context.mounted) message(context, '${donnees.length} ligne(s) importée(s)', succes: true);
  }

  Future<void> _editer(BuildContext context, LigneBudgetCalculee? l) async {
    final v = await demanderFormulaire(context, titre: l == null ? 'Nouvelle ligne de budget' : 'Modifier la ligne de budget', champs: [
      ChampTexte('libelle', 'Libellé (lot)', max: 120, initial: l?.libelle, indice: 'Ex. Étanchéité toiture'),
      ChampNombre('montantPrevu', 'Montant prévu', initial: l?.prevu, suffixe: 'FCFA'),
      if (l != null) ChampInfo('Déjà dépensé sur cette ligne : ${fcfa(l.reel)}.'),
    ]);
    if (v == null) return;
    final montant = v['montantPrevu'] as double;
    if (l != null) {
      await Depot.instance.enregistrer('lignesBudget', {...l.ligne, 'libelle': v['libelle'], 'montantPrevu': montant},
          'Budget « ${v['libelle']} » : ${fcfa(l.prevu)} → ${fcfa(montant)}');
    } else {
      await Depot.instance.enregistrer('lignesBudget', {'chantierId': chantier['id'], 'libelle': v['libelle'], 'montantPrevu': montant, 'ordre': budget.lignes.length},
          'Ligne de budget ajoutée : ${v['libelle']}');
    }
    if (context.mounted) message(context, 'Budget enregistré', succes: true);
  }

  Future<void> _supprimer(BuildContext context, LigneBudgetCalculee l) async {
    if (l.reel > 0) {
      await showDialog<void>(context: context, builder: (c) => AlertDialog(
        title: const Text('Suppression impossible'),
        content: Text('Des dépenses (${fcfa(l.reel)}) sont rattachées à « ${l.libelle} ». Mettez plutôt son montant prévu à jour.'),
        actions: [FilledButton(onPressed: () => Navigator.pop(c), child: const Text('Compris'))],
      ));
      return;
    }
    if (!await confirmer(context, 'Supprimer la ligne ?', 'La ligne « ${l.libelle} » sera supprimée.', oui: 'Supprimer', danger: true)) return;
    await Depot.instance.supprimer('lignesBudget', l.ligne['id'] as String, 'Ligne de budget supprimée : ${l.libelle}');
    if (context.mounted) message(context, 'Ligne supprimée');
  }
}

class _Chiffre extends StatelessWidget {
  const _Chiffre(this.libelle, this.valeur, {this.couleur});
  final String libelle, valeur;
  final Color? couleur;

  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(libelle, style: context.t.bodySmall),
        Text(valeur, style: context.t.labelLarge?.copyWith(color: couleur, fontWeight: FontWeight.w700, fontFeatures: const [FontFeature.tabularFigures()])),
      ]);
}

/* ================================ Dépenses ================================ */

class _OngletDepenses extends StatelessWidget {
  const _OngletDepenses({required this.chantier, required this.budget});
  final Map<String, dynamic> chantier;
  final ResumeBudget budget;

  String _ligne(Object? id) => budget.lignes.where((l) => l.ligne['id'] == id).firstOrNull?.libelle ?? '—';

  @override
  Widget build(BuildContext context) {
    final s = Session.instance;
    final peutSaisir = s.peut('saisirDepense') && s.estMembre(chantier['id'] as String);
    final depenses = [...budget.depenses]..sort((a, b) => '${b['date']}${b['creeLe']}'.compareTo('${a['date']}${a['creeLe']}'));
    String nom(Object? id) => '${s.compte(id as String?)?['nom'] ?? '—'}';
    return _Zone(enfants: [
      Row(children: [
        Expanded(child: TitreSection('Dépenses', sousTitre: '${depenses.length} · ${fcfa(budget.reel)}')),
        if (s.peut('exporter'))
          TextButton.icon(onPressed: () => exporterCsv<Map<String, dynamic>>('depenses_${chantier['nom']}.csv', [
                Colonne('Date', (d) => d['date']),
                Colonne('Poste', (d) => _ligne(d['ligneBudgetId'])),
                Colonne('Description', (d) => d['libelle']),
                Colonne('Fournisseur', (d) => d['fournisseur'] ?? ''),
                Colonne('Montant (FCFA)', (d) => num0(d['montant']).round()),
                Colonne('Justificatif', (d) => estImageSure(d['justificatif']) ? 'oui' : 'non'),
                Colonne('Saisi par', (d) => nom(d['creePar'])),
              ], depenses), icon: const Icon(Icons.download_rounded, size: 18), label: const Text('Exporter')),
      ]),
      if (peutSaisir) ...[
        Carte(
          onTap: () => _nouvelle(context),
          couleur: context.c.accentDoux,
          child: Row(children: [
            Icon(Icons.add_card_rounded, color: Theme.of(context).colorScheme.primary),
            const SizedBox(width: 12),
            Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('Nouvelle dépense', style: context.t.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
              Text('Fonctionne sans réseau : envoi automatique au retour de la connexion.', style: context.t.bodySmall),
            ])),
            const Icon(Icons.chevron_right_rounded),
          ]),
        ),
        const SizedBox(height: 12),
      ],
      if (depenses.isEmpty) const EtatVide(icone: Icons.receipt_long_outlined, titre: 'Aucune dépense'),
      for (final (i, d) in depenses.indexed)
        Apparition(
          index: i,
          child: Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Carte(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
              onTap: estImageSure(d['justificatif']) ? () => ouvrirImage(context, d['justificatif'], titre: 'Justificatif') : null,
              child: Row(children: [
                Container(
                  width: 40, height: 40,
                  decoration: BoxDecoration(color: context.c.surface2, borderRadius: BorderRadius.circular(12)),
                  child: estImageSure(d['justificatif']) ? ImageDonnees(d['justificatif'], largeur: 40, hauteur: 40) : Icon(Icons.receipt_outlined, color: context.c.texteDoux),
                ),
                const SizedBox(width: 12),
                Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text('${d['libelle']}', maxLines: 1, overflow: TextOverflow.ellipsis, style: context.t.bodyMedium?.copyWith(fontWeight: FontWeight.w600)),
                  Text('${dateFr(d['date'])} · ${_ligne(d['ligneBudgetId'])}${'${d['fournisseur'] ?? ''}'.isNotEmpty ? ' · ${d['fournisseur']}' : ''} · ${nom(d['creePar'])}',
                      maxLines: 2, overflow: TextOverflow.ellipsis, style: context.t.bodySmall),
                ])),
                const SizedBox(width: 8),
                Text(fcfa(d['montant'] as num?), style: context.t.labelLarge?.copyWith(fontWeight: FontWeight.w800, fontFeatures: const [FontFeature.tabularFigures()])),
              ]),
            ),
          ),
        ),
    ]);
  }

  Future<void> _nouvelle(BuildContext context) async {
    if (budget.lignes.isEmpty) {
      message(context, 'Ajoutez d\'abord une ligne de budget.', erreur: true);
      return;
    }
    final r = await showModalBottomSheet<bool>(
      context: context, isScrollControlled: true, useSafeArea: true, constraints: const BoxConstraints(maxWidth: 620),
      builder: (_) => _FormulaireDepense(chantier: chantier, budget: budget),
    );
    if (r == true && context.mounted) message(context, 'Dépense enregistrée', succes: true);
  }
}

class _FormulaireDepense extends StatefulWidget {
  const _FormulaireDepense({required this.chantier, required this.budget});
  final Map<String, dynamic> chantier;
  final ResumeBudget budget;

  @override
  State<_FormulaireDepense> createState() => _FormulaireDepenseState();
}

class _FormulaireDepenseState extends State<_FormulaireDepense> {
  final _cle = GlobalKey<FormState>();
  final _libelle = TextEditingController(), _montant = TextEditingController(), _fournisseur = TextEditingController();
  String? _ligne;
  String _date = aujourdhui();
  String _justificatif = '';

  Future<void> _photo(bool camera) async {
    try {
      final p = await choisirPhoto(camera: camera, tailleMax: 1400);
      if (p != null) setState(() => _justificatif = p);
    } on ErreurImage catch (e) {
      if (mounted) message(context, e.message, erreur: true);
    }
  }

  Future<void> _enregistrer() async {
    if (!(_cle.currentState?.validate() ?? false)) return;
    final montant = num0(_montant.text);
    final l = widget.budget.lignes.firstWhere((x) => x.ligne['id'] == _ligne);
    await Depot.instance.enregistrer('depenses', {
      'chantierId': widget.chantier['id'], 'ligneBudgetId': _ligne, 'libelle': _libelle.text.trim(), 'montant': montant, 'date': _date,
      'fournisseur': _fournisseur.text.trim(), 'justificatif': _justificatif,
    }, 'Dépense : ${_libelle.text.trim()} (${fcfa(montant)})');
    if (!mounted) return;
    if (l.reel + montant > l.prevu) message(context, 'Le poste « ${l.libelle} » dépasse son budget', erreur: true);
    Navigator.pop(context, true);
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 24),
        child: Form(
          key: _cle,
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text('Nouvelle dépense', style: context.t.titleLarge),
            const SizedBox(height: 16),
            DropdownButtonFormField<String>(
              initialValue: _ligne, isExpanded: true,
              decoration: const InputDecoration(labelText: 'Poste de budget'),
              items: [for (final l in widget.budget.lignes) DropdownMenuItem(value: l.ligne['id'] as String, child: Text(l.libelle, overflow: TextOverflow.ellipsis))],
              onChanged: (v) => setState(() => _ligne = v),
              validator: (v) => v == null ? 'Obligatoire' : null,
            ),
            const SizedBox(height: 12),
            TextFormField(controller: _libelle, maxLength: 150, decoration: const InputDecoration(labelText: 'Description', hintText: 'Ex. Location bétonnière 3 jours', counterText: ''),
                validator: (v) => (v ?? '').trim().isEmpty ? 'Obligatoire' : null),
            const SizedBox(height: 12),
            Row(children: [
              Expanded(child: TextFormField(controller: _montant, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Montant', suffixText: 'FCFA'),
                  validator: (v) => num0(v) < 1 ? 'Montant invalide' : null)),
              const SizedBox(width: 12),
              Expanded(child: InkWell(
                onTap: () async {
                  final d = await showDatePicker(context: context, initialDate: lireDate(_date)!, firstDate: DateTime(2015), lastDate: DateTime.now());
                  if (d != null) setState(() => _date = aujourdhui(d));
                },
                child: InputDecorator(decoration: const InputDecoration(labelText: 'Date', prefixIcon: Icon(Icons.event_outlined)), child: Text(dateFr(_date))),
              )),
            ]),
            const SizedBox(height: 12),
            TextFormField(controller: _fournisseur, maxLength: 100, decoration: const InputDecoration(labelText: 'Fournisseur (facultatif)', counterText: '')),
            const SizedBox(height: 12),
            Row(children: [
              OutlinedButton.icon(onPressed: () => _photo(true), icon: const Icon(Icons.photo_camera_outlined), label: const Text('Photo du justificatif')),
              const SizedBox(width: 8),
              IconButton(tooltip: 'Choisir une image', onPressed: () => _photo(false), icon: const Icon(Icons.photo_library_outlined)),
              const Spacer(),
              AnimatedSwitcher(duration: Mouvement.normal, child: _justificatif.isEmpty ? const SizedBox.shrink() : ImageDonnees(_justificatif, key: ValueKey(_justificatif.length), largeur: 56, hauteur: 56)),
            ]),
            const SizedBox(height: 18),
            BoutonAction(texte: 'Enregistrer la dépense', icone: Icons.check_rounded, onPressed: _enregistrer),
          ]),
        ),
      ),
    );
  }
}

/* ================================ Étapes ================================ */

class _OngletEtapes extends StatelessWidget {
  const _OngletEtapes({required this.chantier});
  final Map<String, dynamic> chantier;

  @override
  Widget build(BuildContext context) {
    final s = Session.instance;
    final id = chantier['id'] as String;
    final etapes = etapesDu(id);
    final membre = s.estMembre(id);
    final planifier = s.peut('planifierEtapes') && membre;
    final avancer = s.peut('modifierAvancement') && membre;
    final totalPoids = etapes.fold<double>(0, (t, e) => t + num0(e['poids'])).round();
    final calcule = avancementPondere(etapes);
    return _Zone(enfants: [
      Carte(child: Row(children: [
        AnneauProgression(pourcent: (calcule ?? num0(chantier['avancement'])).toDouble(), taille: 76),
        const SizedBox(width: 16),
        Expanded(child: Text(
          etapes.isEmpty
              ? 'Aucune étape pour l\'instant.${planifier ? ' Ajoutez les étapes du chantier ou partez des étapes types d\'un bâtiment.' : ''} L\'avancement est alors calculé automatiquement.'
              : 'Avancement calculé à partir des étapes : chaque étape compte selon son poids${totalPoids != 100 ? ' (total des poids : $totalPoids %, idéalement 100 %)' : ''}.',
          style: context.t.bodyMedium)),
      ])),
      const SizedBox(height: 12),
      if (planifier)
        Wrap(spacing: 8, children: [
          if (etapes.isEmpty) OutlinedButton.icon(onPressed: () => _types(context), icon: const Icon(Icons.auto_awesome_motion_outlined), label: const Text('Étapes types')),
          FilledButton.icon(onPressed: () => _editer(context, null, etapes.length), icon: const Icon(Icons.add_rounded), label: const Text('Ajouter une étape')),
        ]),
      const SizedBox(height: 12),
      if (etapes.isEmpty && !planifier) const EtatVide(icone: Icons.event_note_outlined, titre: 'Pas encore d\'étapes', texte: 'Le conducteur de travaux ou la direction les ajoute.'),
      for (final (i, e) in etapes.indexed)
        Apparition(index: i, child: _CarteEtape(etape: e, numero: i + 1, dernier: i == etapes.length - 1, avancer: avancer, planifier: planifier,
            onAvancer: () => _avancer(context, e), onModifier: () => _editer(context, e, etapes.length), onSupprimer: () => _supprimer(context, e))),
    ]);
  }

  Future<void> _apres(BuildContext context, String texte) async {
    await recalculerAvancement(Depot.instance.obtenir('chantiers', chantier['id'] as String)!);
    if (context.mounted) message(context, texte, succes: true);
  }

  Future<void> _types(BuildContext context) async {
    if (!await confirmer(context, 'Étapes types', 'Créer les 7 étapes types d\'un bâtiment (installation, terrassement, fondations, gros œuvre, toiture, second œuvre, finitions) ? Vous pourrez les modifier.', oui: 'Créer les étapes')) return;
    await creerEtapesTypes(chantier);
    if (context.mounted) await _apres(context, 'Étapes types créées');
  }

  Future<void> _editer(BuildContext context, Map<String, dynamic>? e, int nombreEtapes) async {
    final v = await demanderFormulaire(context, titre: e == null ? 'Nouvelle étape' : 'Modifier l\'étape', champs: [
      ChampTexte('nom', 'Nom de l\'étape', max: 100, initial: e?['nom'] as String?, indice: 'Ex. Coulage de la dalle R+1'),
      ChampDouble(ChampNombre('poids', 'Poids dans le chantier', max: 100, initial: e?['poids'] as num?, suffixe: '%'),
          ChampNombre('ordre', 'Ordre', min: 1, requis: false, initial: (e?['ordre'] as num?) ?? nombreEtapes + 1)),
      ChampDouble(ChampDate('dateDebutPrevue', 'Début prévu', requis: false, initial: (e?['dateDebutPrevue'] ?? chantier['dateDebut']) as String?),
          ChampDate('dateFinPrevue', 'Fin prévue', requis: false, initial: (e?['dateFinPrevue'] ?? chantier['dateFinPrevue']) as String?)),
      const ChampInfo('Le poids indique la part de l\'étape dans le chantier : l\'ensemble des étapes fait idéalement 100 %.'),
    ], valider: (v) => v['dateFinPrevue'] != null && v['dateDebutPrevue'] != null && '${v['dateFinPrevue']}'.compareTo('${v['dateDebutPrevue']}') < 0
        ? 'La fin prévue doit être après le début.' : '');
    if (v == null) return;
    await Depot.instance.enregistrer('etapes', {
      ...(e ?? {'avancement': 0}), 'chantierId': chantier['id'], 'nom': v['nom'], 'poids': v['poids'],
      'ordre': (v['ordre'] as num?) ?? nombreEtapes + 1, 'dateDebutPrevue': v['dateDebutPrevue'], 'dateFinPrevue': v['dateFinPrevue'],
    }, 'Étape « ${v['nom']} » ${e == null ? 'ajoutée' : 'modifiée'} (${chantier['nom']})');
    if (context.mounted) await _apres(context, e == null ? 'Étape ajoutée' : 'Étape modifiée');
  }

  Future<void> _avancer(BuildContext context, Map<String, dynamic> e) async {
    final av = await demanderPourcent(context, titre: '${e['nom']}', valeur: num0(e['avancement']).round());
    if (av == null) return;
    await Depot.instance.enregistrer('etapes', {...e, 'avancement': av}, 'Étape « ${e['nom']} » : ${num0(e['avancement']).round()} % → $av % (${chantier['nom']})');
    if (context.mounted) await _apres(context, 'Avancement de l\'étape enregistré');
  }

  Future<void> _supprimer(BuildContext context, Map<String, dynamic> e) async {
    if (!await confirmer(context, 'Supprimer l\'étape ?', 'L\'étape « ${e['nom']} » sera supprimée et l\'avancement du chantier recalculé.', oui: 'Supprimer', danger: true)) return;
    await Depot.instance.supprimer('etapes', e['id'] as String, 'Étape « ${e['nom']} » supprimée (${chantier['nom']})');
    if (context.mounted) await _apres(context, 'Étape supprimée');
  }
}

/// Étape sous forme de frise verticale (pastille numérotée, trait jusqu'à la suivante)
class _CarteEtape extends StatelessWidget {
  const _CarteEtape({required this.etape, required this.numero, required this.dernier, required this.avancer, required this.planifier,
      required this.onAvancer, required this.onModifier, required this.onSupprimer});
  final Map<String, dynamic> etape;
  final int numero;
  final bool dernier, avancer, planifier;
  final VoidCallback onAvancer, onModifier, onSupprimer;

  @override
  Widget build(BuildContext context) {
    final e = etape;
    final st = statutEtape(e);
    final retard = etapeEnRetard(e);
    final c = context.c;
    final couleur = retard ? c.critique : st == 'terminee' ? c.ok : st == 'en_cours' ? Theme.of(context).colorScheme.primary : c.texteDoux;
    // Frise : le trait vers l'étape suivante est dessiné derrière (Stack), sans mesure intrinsèque
    return Stack(children: [
      if (!dernier) Positioned(left: 19, top: 36, bottom: 4, child: Container(width: 2, color: c.filet)),
      Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        SizedBox(
          width: 40,
          child: Container(
            width: 32, height: 32, alignment: Alignment.center,
            margin: const EdgeInsets.symmetric(horizontal: 4),
            decoration: BoxDecoration(shape: BoxShape.circle, color: st == 'terminee' ? couleur : Color.alphaBlend(couleur.withValues(alpha: .14), c.fond), border: Border.all(color: couleur, width: 2)),
            child: st == 'terminee'
                ? const Icon(Icons.check_rounded, size: 18, color: Colors.white)
                : Text('$numero', style: TextStyle(color: couleur, fontWeight: FontWeight.w800, fontSize: 13)),
          ),
        ),
        const SizedBox(width: 10),
        Expanded(
          child: Padding(
            padding: const EdgeInsets.only(bottom: 12),
            child: Carte(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Row(children: [
                Expanded(child: Text('${e['nom']}', style: context.t.titleSmall?.copyWith(fontWeight: FontWeight.w700))),
                retard ? const Pastille('En retard', ton: Ton.critique, icone: Icons.event_busy_outlined, petite: true) : pastilleStatut(statutsEtape, st),
              ]),
              const SizedBox(height: 4),
              Text('${'${e['dateDebutPrevue'] ?? ''}'.isNotEmpty ? '${dateFr(e['dateDebutPrevue'])} → ${dateFr(e['dateFinPrevue'])}' : 'Dates non fixées'} · poids ${num0(e['poids']).round()} %',
                  style: context.t.bodySmall),
              const SizedBox(height: 10),
              Row(children: [
                Expanded(child: JaugeAnimee(pourcent: num0(e['avancement']), couleur: retard ? c.critiqueJauge : couleur)),
                const SizedBox(width: 10),
                Text('${num0(e['avancement']).round()} %', style: context.t.labelLarge?.copyWith(fontWeight: FontWeight.w800)),
              ]),
              if (avancer || planifier) ...[
                const SizedBox(height: 8),
                Wrap(spacing: 4, children: [
                  if (avancer) TextButton.icon(onPressed: onAvancer, icon: const Icon(Icons.trending_up_rounded, size: 18), label: const Text('Avancement')),
                  if (planifier) TextButton.icon(onPressed: onModifier, icon: const Icon(Icons.edit_outlined, size: 18), label: const Text('Modifier')),
                  if (planifier) IconButton(tooltip: 'Supprimer l\'étape', onPressed: onSupprimer, icon: const Icon(Icons.delete_outline_rounded, size: 20)),
                ]),
              ],
            ])),
          ),
        ),
      ]),
    ]);
  }
}

/* ================================ Rapports ================================ */

IconData iconeMeteo(Object? m) => switch (m) {
      'soleil' => Icons.wb_sunny_outlined,
      'nuageux' => Icons.cloud_outlined,
      'pluie' => Icons.water_drop_outlined,
      'orage' => Icons.thunderstorm_outlined,
      _ => Icons.assignment_outlined,
    };

class _OngletRapports extends StatelessWidget {
  const _OngletRapports({required this.chantier});
  final Map<String, dynamic> chantier;

  @override
  Widget build(BuildContext context) {
    final rapports = Depot.instance.lister('rapports', (r) => r['chantierId'] == chantier['id'])..sort((a, b) => '${b['date']}'.compareTo('${a['date']}'));
    return _Zone(enfants: [
      if (Session.instance.peut('rapportJournalier'))
        Align(alignment: Alignment.centerLeft, child: FilledButton.icon(
          onPressed: () => context.go('/rapports/nouveau?chantier=${chantier['id']}'), icon: const Icon(Icons.add_rounded), label: const Text('Rapport du jour'))),
      const SizedBox(height: 12),
      if (rapports.isEmpty) const EtatVide(icone: Icons.assignment_outlined, titre: 'Aucun rapport', texte: 'Aucun rapport journalier pour ce chantier.'),
      for (final (i, r) in rapports.indexed)
        Apparition(index: i, child: Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: Carte(
            onTap: () => context.go('/rapports/${r['id']}'),
            child: Row(children: [
              Icon(iconeMeteo(r['meteo']), color: Theme.of(context).colorScheme.primary),
              const SizedBox(width: 12),
              Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(dateLongue(r['date']), style: context.t.titleSmall),
                Text('${r['travaux'] ?? ''}', maxLines: 2, overflow: TextOverflow.ellipsis, style: context.t.bodySmall),
              ])),
              Text('${num0(r['effectif']).round()} pers.', style: context.t.bodySmall),
              const Icon(Icons.chevron_right_rounded),
            ]),
          ),
        )),
    ]);
  }
}

/* ================================ Infos et équipe ================================ */

class _OngletInfos extends StatelessWidget {
  const _OngletInfos({required this.chantier, required this.budget});
  final Map<String, dynamic> chantier;
  final ResumeBudget? budget;

  @override
  Widget build(BuildContext context) {
    final s = Session.instance;
    final id = chantier['id'] as String;
    final peutAvancement = s.peut('modifierAvancement') && s.estMembre(id);
    final avecEtapes = etapesDu(id).isNotEmpty;
    final marge = s.peut('voirMarges') ? Depot.instance.obtenir('marges', id) : null;
    final comptes = s.comptes.where((u) => u['actif'] != false).toList();
    final equipe = comptes.where((u) => ((u['chantiers'] as List?) ?? const []).contains(id)).toList();
    final infos = Carte(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Text('Informations', style: context.t.titleMedium),
      const SizedBox(height: 6),
      LigneInfo('Client', '${chantier['client'] ?? ''}', icone: Icons.handshake_outlined),
      LigneInfo('Ville', '${chantier['ville'] ?? ''}', icone: Icons.place_outlined),
      LigneInfo('Début', dateFr(chantier['dateDebut']), icone: Icons.event_outlined),
      LigneInfo('Fin prévue', dateFr(chantier['dateFinPrevue']), icone: Icons.flag_outlined),
      LigneInfo('Avancement', '${num0(chantier['avancement']).round()} %${avecEtapes ? ' (calculé à partir des étapes)' : ''}', icone: Icons.trending_up_rounded),
      if (budget != null) LigneInfo('Budget consommé', '${budget!.pct} %', icone: Icons.account_balance_wallet_outlined),
    ]));
    final colonneG = Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      infos,
      if (marge != null) ...[
        const SizedBox(height: 12),
        Carte(couleur: context.c.attentionFond, child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(children: [Icon(Icons.lock_outline_rounded, size: 18, color: context.c.attention), const SizedBox(width: 8), Text('Données confidentielles', style: context.t.titleMedium)]),
          const SizedBox(height: 6),
          LigneInfo('Montant du marché', fcfa(marge['montantMarche'] as num?)),
          LigneInfo('Marge prévue', '${marge['margePrevuePct']} % · ${fcfa(num0(marge['montantMarche']) * num0(marge['margePrevuePct']) / 100)}'),
          Text('Visible uniquement par la direction générale, la DAF et la comptabilité.', style: context.t.bodySmall),
        ])),
      ],
      if (peutAvancement) ...[
        const SizedBox(height: 12),
        Carte(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text('Avancement et statut', style: context.t.titleMedium),
          const SizedBox(height: 10),
          if (!avecEtapes)
            OutlinedButton.icon(onPressed: () => _avancement(context), icon: const Icon(Icons.trending_up_rounded), label: Text('Avancement : ${num0(chantier['avancement']).round()} %')),
          const SizedBox(height: 10),
          SegmentedButton<String>(
            showSelectedIcon: false,
            segments: [for (final e in statutsChantier.entries) ButtonSegment(value: e.key, label: Text(e.value.texte, overflow: TextOverflow.ellipsis))],
            selected: {'${chantier['statut'] ?? 'en_cours'}'},
            onSelectionChanged: (x) => _statut(context, x.first),
          ),
        ])),
      ],
    ]);
    final colonneD = Carte(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Row(children: [
        Expanded(child: Text('Équipe du chantier', style: context.t.titleMedium)),
        if (s.peut('gererEquipes')) TextButton.icon(onPressed: () => _equipe(context), icon: const Icon(Icons.group_add_outlined, size: 18), label: const Text('Gérer')),
      ]),
      Text('Seuls les membres voient ce chantier. La direction, la DAF, la comptabilité, le secrétariat, le directeur technique, le directeur des travaux, les achats et le QHSE voient tous les chantiers.',
          style: context.t.bodySmall),
      const SizedBox(height: 10),
      if (equipe.isEmpty) const EtatVide(icone: Icons.groups_outlined, titre: 'Aucun membre'),
      for (final u in equipe)
        ListTile(contentPadding: EdgeInsets.zero, leading: Avatar(u['nom'] as String?), title: Text('${u['nom']}'), subtitle: Text(Session.posteDe(u))),
    ]));
    return _Zone(enfants: [
      LayoutBuilder(builder: (_, k) => k.maxWidth < 860
          ? Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [colonneG, const SizedBox(height: 12), colonneD])
          : Row(crossAxisAlignment: CrossAxisAlignment.start, children: [Expanded(child: colonneG), const SizedBox(width: 16), Expanded(child: colonneD)])),
    ]);
  }

  Future<void> _avancement(BuildContext context) async {
    final av = await demanderPourcent(context, titre: 'Avancement physique', valeur: num0(chantier['avancement']).round());
    if (av == null) return;
    await Depot.instance.enregistrer('chantiers', {...chantier, 'avancement': av}, 'Avancement ${num0(chantier['avancement']).round()} % → $av % (${chantier['nom']})');
    if (context.mounted) message(context, 'Avancement mis à jour', succes: true);
  }

  Future<void> _statut(BuildContext context, String statut) async {
    await Depot.instance.enregistrer('chantiers', {...chantier, 'statut': statut}, 'Statut de « ${chantier['nom']} » : ${statutsChantier[statut]?.texte}');
    if (context.mounted) message(context, 'Statut mis à jour', succes: true);
  }

  /// Affectation des personnes au chantier (copie sur le serveur : les chantiers comptent pour la messagerie)
  Future<void> _equipe(BuildContext context) async {
    final s = Session.instance;
    final id = chantier['id'] as String;
    final affectables = s.comptes.where((u) => u['actif'] != false && !s.peut('voirTousChantiers', u) && u['role'] != 'developpeur' && u['role'] != 'concepteur').toList()
      ..sort((a, b) => '${a['nom']}'.compareTo('${b['nom']}'));
    final choisis = {for (final u in affectables) if (((u['chantiers'] as List?) ?? const []).contains(id)) u['id'] as String};
    final r = await showDialog<Set<String>>(
      context: context,
      builder: (c) => StatefulBuilder(builder: (c, maj) => AlertDialog(
        title: Text('Équipe — ${chantier['nom']}'),
        content: SizedBox(width: 420, child: ListView(shrinkWrap: true, children: [
          for (final u in affectables)
            CheckboxListTile(
              value: choisis.contains(u['id']),
              onChanged: (v) => maj(() => v == true ? choisis.add(u['id'] as String) : choisis.remove(u['id'])),
              title: Text('${u['nom']}'),
              subtitle: Text(Session.posteDe(u).isEmpty ? roles[u['role']]?.libelle ?? '' : Session.posteDe(u)),
              secondary: Avatar(u['nom'] as String?, taille: 34),
            ),
          if (affectables.isEmpty) const Padding(padding: EdgeInsets.all(12), child: Text('Aucun compte à affecter sur cet appareil.')),
        ])),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c), child: const Text('Annuler')),
          FilledButton(onPressed: () => Navigator.pop(c, choisis), child: const Text('Enregistrer l\'équipe')),
        ],
      )),
    );
    if (r == null) return;
    String? probleme;
    for (final u in affectables) {
      final liste = [...((u['chantiers'] as List?) ?? const [])].map((e) => '$e').toList();
      final avait = liste.contains(id), aura = r.contains(u['id']);
      if (avait == aura) continue;
      final nouvelle = aura ? [...liste, id] : liste.where((x) => x != id).toList();
      try {
        await ServeurBtp.instance.fonction('gerer-comptes', {'action': 'maj_compte', 'compte': {
          'local_id': u['id'], 'nom': u['nom'], 'fonction': u['fonction'] ?? '', 'role': u['role'], 'chantiers': nouvelle, 'actif': u['actif'] != false}});
        await s.compteModifie({...u, 'chantiers': nouvelle});
      } on ErreurServeur catch (e) {
        probleme = e.message;
      }
    }
    if (context.mounted) message(context, probleme == null ? 'Équipe enregistrée' : 'Serveur : $probleme', erreur: probleme != null, succes: probleme == null);
  }
}
