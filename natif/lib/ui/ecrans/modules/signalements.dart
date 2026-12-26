/// Signalements des équipes (js/views/signalements.js) : panne, besoin, sécurité... avec photo,
/// suivi ouvert / traité et réponse signée. Remplace les messages perdus dans les groupes de discussion.
library;

import 'package:material_ui/material_ui.dart';

import '../../../donnees/depot.dart';
import '../../../donnees/metier.dart';
import '../../../outils/format.dart';
import '../../../outils/images.dart';
import '../../../services/session.dart';
import '../../composants/animations.dart';
import '../../composants/elements.dart';
import '../../composants/formulaire.dart';
import '../../composants/page.dart';
import '../../theme.dart';

const iconesSignalement = {
  'materiel': Icons.build_outlined,
  'besoin': Icons.inventory_2_outlined,
  'securite': Icons.health_and_safety_outlined,
  'autre': Icons.info_outline_rounded,
};

class EcranSignalements extends StatefulWidget {
  const EcranSignalements({super.key, this.statut, this.nouveau = false});
  final String? statut;
  final bool nouveau;
  @override
  State<EcranSignalements> createState() => _EcranSignalementsState();
}

class _EcranSignalementsState extends State<EcranSignalements> {
  late String _filtre = const ['ouvert', 'traite'].contains(widget.statut) ? widget.statut! : '';

  @override
  void initState() {
    super.initState();
    if (widget.nouveau) WidgetsBinding.instance.addPostFrameCallback((_) { if (mounted) _signaler(); });
  }

  List<Map<String, dynamic>> get _chantiers => Session.instance.chantiersVisibles(Depot.instance.lister('chantiers'));

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: Depot.instance,
      builder: (context, _) {
        final s = Session.instance;
        final chantiers = _chantiers;
        final ids = chantiers.map((c) => c['id']).toSet();
        final tous = Depot.instance.lister('signalements', (x) => ids.contains(x['chantierId']))
          ..sort((a, b) => a['statut'] == b['statut'] ? '${b['creeLe']}'.compareTo('${a['creeLe']}') : a['statut'] == 'ouvert' ? -1 : 1);
        final liste = tous.where((x) => _filtre.isEmpty || x['statut'] == _filtre).toList();
        return PageBtp(
          titre: 'Signalements',
          boutonFlottant: s.peut('creerSignalement') && chantiers.isNotEmpty
              ? FloatingActionButton.extended(onPressed: _signaler, icon: const Icon(Icons.campaign_outlined), label: const Text('Signaler'))
              : null,
          enfants: [
            Filtres(actif: _filtre, onChoix: (k) => setState(() => _filtre = k), options: {
              '': ('Tous', tous.length),
              'ouvert': ('Ouverts', tous.where((x) => x['statut'] == 'ouvert').length),
              'traite': ('Traités', tous.where((x) => x['statut'] == 'traite').length),
            }),
            const SizedBox(height: 16),
            if (liste.isEmpty) const EtatVide(icone: Icons.campaign_outlined, titre: 'Aucun signalement', texte: 'Les problèmes et besoins remontés par les équipes apparaîtront ici.'),
            Grille(largeurMin: 360, enfants: [
              for (final (i, x) in liste.indexed)
                Apparition(index: i, child: _CarteSignalement(x, '${chantiers.where((c) => c['id'] == x['chantierId']).firstOrNull?['nom'] ?? '—'}')),
            ]),
          ],
        );
      },
    );
  }

  Future<void> _signaler() async {
    final r = await showModalBottomSheet<bool>(
      context: context, isScrollControlled: true, useSafeArea: true, constraints: const BoxConstraints(maxWidth: 620),
      builder: (_) => _FormulaireSignalement(chantiers: _chantiers),
    );
    if (r == true && mounted) {
      message(context, 'Signalement envoyé au chef de chantier', succes: true);
      setState(() => _filtre = 'ouvert');
    }
  }
}

class _CarteSignalement extends StatelessWidget {
  const _CarteSignalement(this.x, this.chantier);
  final Map<String, dynamic> x;
  final String chantier;

  @override
  Widget build(BuildContext context) {
    final s = Session.instance;
    final photos = ((x['photos'] as List?) ?? const []).where(estImageSure).toList();
    final auteur = s.compte(x['auteurId'] as String? ?? x['creePar'] as String?);
    final nomAuteur = '${x['auteurNom'] ?? auteur?['nom'] ?? '—'}';
    final poste = '${x['auteurPoste'] ?? ''}'.isNotEmpty ? '${x['auteurPoste']}' : Session.posteDe(auteur);
    final traitant = s.compte(x['traitePar'] as String?);
    final ouvert = x['statut'] == 'ouvert';
    return Carte(
      bordure: x['urgence'] == 'urgent' && ouvert ? context.c.critique : null,
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Container(width: 40, height: 40, decoration: BoxDecoration(color: context.c.surface2, borderRadius: BorderRadius.circular(12)),
              child: Icon(iconesSignalement[x['type']] ?? Icons.info_outline_rounded, size: 20, color: context.c.texteDoux)),
          const SizedBox(width: 12),
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text.rich(TextSpan(children: [
              TextSpan(text: typesSignalement[x['type']] ?? 'Autre'),
              if (x['urgence'] == 'urgent') TextSpan(text: ' · Urgent', style: TextStyle(color: context.c.critique, fontWeight: FontWeight.w800)),
            ]), style: context.t.bodySmall?.copyWith(fontWeight: FontWeight.w600)),
            Text('${x['titre']}', style: context.t.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
          ])),
          ouvert ? const Pastille('Ouvert', ton: Ton.attention, icone: Icons.campaign_outlined, petite: true)
              : const Pastille('Traité', ton: Ton.ok, icone: Icons.check_rounded, petite: true),
        ]),
        if ('${x['description'] ?? ''}'.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 10), child: Text('${x['description']}')),
        if (photos.isNotEmpty) ...[
          const SizedBox(height: 10),
          Wrap(spacing: 6, children: [
            for (final (i, p) in photos.indexed) Pression(onTap: () => ouvrirImage(context, p, titre: '${x['titre']} — photo ${i + 1}'), child: ImageDonnees(p, largeur: 64, hauteur: 64)),
          ]),
        ],
        const SizedBox(height: 10),
        Text('$chantier · $nomAuteur${poste.isNotEmpty ? ' ($poste)' : ''} · ${dateFr(x['creeLe'])} ${heure(x['creeLe'])}', style: context.t.bodySmall),
        if ('${x['reponse'] ?? ''}'.isNotEmpty)
          Container(
            margin: const EdgeInsets.only(top: 10), padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(color: context.c.okFond, borderRadius: BorderRadius.circular(8), border: Border(left: BorderSide(color: context.c.ok, width: 3))),
            child: Text('${x['traiteParNom'] ?? traitant?['nom'] ?? '—'}${'${x['traiteParPoste'] ?? ''}'.isNotEmpty ? ' (${x['traiteParPoste']})' : ''} : ${x['reponse']}', style: context.t.bodySmall?.copyWith(color: context.c.texte)),
          ),
        if (ouvert && s.peut('traiterSignalement') && s.estMembre(x['chantierId'] as String?)) ...[
          const SizedBox(height: 10),
          Align(alignment: Alignment.centerLeft, child: FilledButton.icon(
            style: FilledButton.styleFrom(backgroundColor: context.c.ok), onPressed: () => _traiter(context),
            icon: const Icon(Icons.check_rounded, size: 18), label: const Text('Marquer traité'))),
        ],
      ]),
    );
  }

  Future<void> _traiter(BuildContext context) async {
    final v = await demanderFormulaire(context, titre: 'Traiter : ${x['titre']}', ok: 'Marquer comme traité', icone: Icons.check_rounded, champs: [
      const ChampTexte('reponse', 'Réponse ou action réalisée', max: 500, lignes: 3, indice: 'Ex. Mécanicien passé, bétonnière réparée'),
    ]);
    if (v == null) return;
    final u = Session.instance.utilisateur!;
    await Depot.instance.enregistrer('signalements', {...x, 'statut': 'traite', 'reponse': v['reponse'], 'traitePar': u['id'], 'traiteParNom': u['nom'],
      'traiteParPoste': Session.posteDe(u), 'dateTraitement': DateTime.now().toUtc().toIso8601String()}, 'Signalement traité : ${x['titre']}');
    if (context.mounted) message(context, 'Signalement traité', succes: true);
  }
}

class _FormulaireSignalement extends StatefulWidget {
  const _FormulaireSignalement({required this.chantiers});
  final List<Map<String, dynamic>> chantiers;
  @override
  State<_FormulaireSignalement> createState() => _FormulaireSignalementState();
}

class _FormulaireSignalementState extends State<_FormulaireSignalement> {
  final _cle = GlobalKey<FormState>();
  final _titre = TextEditingController(), _description = TextEditingController();
  late String? _chantier = widget.chantiers.length == 1 ? widget.chantiers.first['id'] as String : null;
  String _type = 'materiel';
  bool _urgent = false;
  final _photos = <String>[];

  Future<void> _photo() async {
    if (_photos.length >= 3) return;
    try {
      final p = await choisirPhoto(camera: true);
      if (p != null) setState(() => _photos.add(p));
    } catch (_) {
      if (mounted) message(context, 'Impossible de lire la photo', erreur: true);
    }
  }

  Future<void> _envoyer() async {
    if (!(_cle.currentState?.validate() ?? false)) return;
    await Depot.instance.enregistrer('signalements', {
      'chantierId': _chantier, 'type': _type, 'titre': _titre.text.trim(), 'description': _description.text.trim(),
      'urgence': _urgent ? 'urgent' : 'normal', 'statut': 'ouvert', 'photos': _photos, ...Session.instance.signature(),
    }, 'Signalement : ${_titre.text.trim()}');
    if (mounted) Navigator.pop(context, true);
  }

  @override
  Widget build(BuildContext context) {
    final p = Theme.of(context).colorScheme.primary;
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 24),
        child: Form(
          key: _cle,
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text('Signaler un problème ou un besoin', style: context.t.titleLarge),
            const SizedBox(height: 16),
            DropdownButtonFormField<String>(
              initialValue: _chantier, isExpanded: true, decoration: const InputDecoration(labelText: 'Chantier'),
              items: [for (final c in widget.chantiers) DropdownMenuItem(value: c['id'] as String, child: Text('${c['nom']}', overflow: TextOverflow.ellipsis))],
              onChanged: (v) => setState(() => _chantier = v), validator: (v) => v == null ? 'Obligatoire' : null,
            ),
            const SizedBox(height: 14),
            Row(children: [
              for (final e in typesSignalement.entries)
                Expanded(child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 3),
                  child: Pression(
                    onTap: () => setState(() => _type = e.key),
                    child: AnimatedContainer(
                      duration: Mouvement.normal,
                      padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 4),
                      decoration: BoxDecoration(color: _type == e.key ? context.c.accentDoux : context.c.surface2, borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: _type == e.key ? p : Colors.transparent, width: 2)),
                      child: Column(children: [
                        Icon(iconesSignalement[e.key], color: _type == e.key ? p : context.c.texteDoux),
                        const SizedBox(height: 4),
                        Text(e.value, textAlign: TextAlign.center, maxLines: 2, style: context.t.bodySmall?.copyWith(fontSize: 11)),
                      ]),
                    ),
                  ),
                )),
            ]),
            const SizedBox(height: 14),
            TextFormField(controller: _titre, maxLength: 100, decoration: const InputDecoration(labelText: 'En quelques mots', hintText: 'Ex. Bétonnière en panne', counterText: ''),
                validator: (v) => (v ?? '').trim().isEmpty ? 'Obligatoire' : null),
            const SizedBox(height: 12),
            TextFormField(controller: _description, maxLength: 1000, maxLines: 3, decoration: const InputDecoration(labelText: 'Détails (facultatif)', counterText: '')),
            SwitchListTile(contentPadding: EdgeInsets.zero, value: _urgent, onChanged: (v) => setState(() => _urgent = v), activeThumbColor: context.c.critique, title: const Text('C\'est urgent')),
            Row(children: [
              OutlinedButton.icon(onPressed: _photos.length >= 3 ? null : _photo, icon: const Icon(Icons.photo_camera_outlined), label: const Text('Ajouter une photo')),
              const SizedBox(width: 10),
              for (final ph in _photos) Padding(padding: const EdgeInsets.only(right: 6), child: ImageDonnees(ph, largeur: 44, hauteur: 44)),
            ]),
            const SizedBox(height: 16),
            BoutonAction(texte: 'Envoyer', icone: Icons.send_rounded, onPressed: _envoyer),
          ]),
        ),
      ),
    );
  }
}
