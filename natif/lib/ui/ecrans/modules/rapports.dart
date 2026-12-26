/// Rapports journaliers (js/views/rapports.js et rapport.js) : liste par chantier avec rappel des chantiers
/// sans rapport du jour, consultation (impression PDF, photos en grand), saisie terrain
/// (météo, effectif, travaux, sécurité QHSE, jusqu'à 6 photos réduites et sans EXIF, position GPS).
library;

import 'dart:async';
import 'dart:typed_data';

import 'package:geolocator/geolocator.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;

import '../../../donnees/depot.dart';
import '../../../donnees/metier.dart';
import '../../../outils/format.dart';
import '../../../outils/images.dart';
import '../../../outils/pdf.dart';
import '../../../services/session.dart';
import '../../composants/animations.dart';
import '../../composants/elements.dart';
import '../../composants/page.dart';
import '../../theme.dart';
import 'chantier.dart' show iconeMeteo;

const maxPhotos = 6;

String _auteur(Map<String, dynamic> r) {
  final u = Session.instance.compte(r['auteurId'] as String? ?? r['creePar'] as String?);
  final nom = '${r['auteurNom'] ?? u?['nom'] ?? '—'}';
  final poste = '${r['auteurPoste'] ?? ''}'.isNotEmpty ? '${r['auteurPoste']}' : Session.posteDe(u);
  return poste.isEmpty ? nom : '$nom · $poste';
}

/* ================================ Liste ================================ */

class EcranRapports extends StatefulWidget {
  const EcranRapports({super.key, this.chantier});
  final String? chantier;
  @override
  State<EcranRapports> createState() => _EcranRapportsState();
}

class _EcranRapportsState extends State<EcranRapports> {
  late String _filtre = widget.chantier ?? '';

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: Depot.instance,
      builder: (context, _) {
        final s = Session.instance;
        final chantiers = s.chantiersVisibles(Depot.instance.lister('chantiers'));
        final ids = chantiers.map((c) => c['id']).toSet();
        final filtre = ids.contains(_filtre) ? _filtre : '';
        final rapports = Depot.instance.lister('rapports', (r) => ids.contains(r['chantierId']) && (filtre.isEmpty || r['chantierId'] == filtre))
          ..sort((a, b) => '${b['date']}${b['creeLe'] ?? ''}'.compareTo('${a['date']}${a['creeLe'] ?? ''}'));
        final sansRapport = s.peut('rapportJournalier')
            ? chantiers.where((c) => c['statut'] == 'en_cours' && (filtre.isEmpty || c['id'] == filtre) && !rapports.any((r) => r['chantierId'] == c['id'] && r['date'] == aujourdhui())).toList()
            : const <Map<String, dynamic>>[];
        String nomChantier(Object? id) => '${chantiers.where((c) => c['id'] == id).firstOrNull?['nom'] ?? '—'}';
        return PageBtp(
          titre: 'Rapports journaliers',
          boutonFlottant: s.peut('rapportJournalier') && chantiers.isNotEmpty
              ? FloatingActionButton.extended(onPressed: () => context.go(Uri(path: '/rapports/nouveau', queryParameters: {if (filtre.isNotEmpty) 'chantier': filtre}).toString()),
                  icon: const Icon(Icons.edit_note_rounded), label: const Text('Rapport du jour'))
              : null,
          enfants: [
            SizedBox(width: 360, child: DropdownButtonFormField<String>(
              initialValue: filtre, isExpanded: true, decoration: const InputDecoration(labelText: 'Chantier', isDense: true),
              items: [const DropdownMenuItem(value: '', child: Text('Tous les chantiers')), for (final c in chantiers) DropdownMenuItem(value: c['id'] as String, child: Text('${c['nom']}', overflow: TextOverflow.ellipsis))],
              onChanged: (v) => setState(() => _filtre = v ?? ''),
            )),
            const SizedBox(height: 14),
            if (sansRapport.isNotEmpty)
              Apparition(child: Carte(couleur: context.c.infoFond, child: Row(children: [
                Icon(Icons.event_available_outlined, color: context.c.info),
                const SizedBox(width: 12),
                Expanded(child: Wrap(spacing: 6, runSpacing: 4, crossAxisAlignment: WrapCrossAlignment.center, children: [
                  Text('Pas encore de rapport aujourd\'hui pour :', style: context.t.bodyMedium),
                  for (final c in sansRapport)
                    ActionChip(label: Text('${c['nom']}'), onPressed: () => context.go('/rapports/nouveau?chantier=${c['id']}'), visualDensity: VisualDensity.compact),
                ])),
              ]))),
            const SizedBox(height: 14),
            if (rapports.isEmpty) const EtatVide(icone: Icons.assignment_outlined, titre: 'Aucun rapport', texte: 'Les rapports journaliers apparaîtront ici.'),
            Grille(largeurMin: 360, enfants: [
              for (final (i, r) in rapports.indexed) Apparition(index: i, child: _CarteRapport(r, nomChantier(r['chantierId']))),
            ]),
          ],
        );
      },
    );
  }
}

class _CarteRapport extends StatelessWidget {
  const _CarteRapport(this.r, this.chantier);
  final Map<String, dynamic> r;
  final String chantier;

  @override
  Widget build(BuildContext context) {
    final sec = r['securite'] is Map ? r['securite'] as Map : null;
    final photos = ((r['photos'] as List?) ?? const []).where(estImageSure).toList();
    final travaux = '${r['travaux'] ?? ''}';
    return Carte(
      onTap: () => context.go('/rapports/${r['id']}'),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(children: [
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(dateFr(r['date']).toUpperCase(), style: context.t.bodySmall?.copyWith(fontWeight: FontWeight.w700, letterSpacing: .6)),
            Text(chantier, style: context.t.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
          ])),
          Tooltip(message: meteos[r['meteo']] ?? '', child: Icon(iconeMeteo(r['meteo']), size: 26, color: Theme.of(context).colorScheme.primary)),
        ]),
        const SizedBox(height: 8),
        Text(travaux.length > 160 ? '${travaux.substring(0, 160)}…' : travaux, style: context.t.bodyMedium, maxLines: 3, overflow: TextOverflow.ellipsis),
        if (photos.isNotEmpty) ...[
          const SizedBox(height: 10),
          SizedBox(height: 54, child: Row(children: [
            for (final p in photos.take(4)) Padding(padding: const EdgeInsets.only(right: 6), child: ImageDonnees(p, largeur: 54, hauteur: 54)),
            if (photos.length > 4) Text('+${photos.length - 4}', style: context.t.labelLarge),
          ])),
        ],
        const SizedBox(height: 10),
        Wrap(spacing: 12, runSpacing: 6, crossAxisAlignment: WrapCrossAlignment.center, children: [
          _Meta(Icons.groups_outlined, '${num0(r['effectif']).round()} pers.'),
          if (r['position'] is Map) const _Meta(Icons.place_outlined, 'Localisé'),
          _Meta(Icons.person_outline_rounded, _auteur(r)),
          if (sec?['accident'] == true) const Pastille('Accident déclaré', ton: Ton.critique, icone: Icons.health_and_safety_outlined, petite: true)
          else if (sec != null && (sec['epi'] == false || sec['balisage'] == false)) const Pastille('Point sécurité', ton: Ton.attention, icone: Icons.health_and_safety_outlined, petite: true)
          else if ('${r['incidents'] ?? ''}'.isNotEmpty) const Pastille('Incident signalé', ton: Ton.attention, icone: Icons.warning_amber_rounded, petite: true),
        ]),
      ]),
    );
  }
}

class _Meta extends StatelessWidget {
  const _Meta(this.icone, this.texte);
  final IconData icone;
  final String texte;
  @override
  Widget build(BuildContext context) => Row(mainAxisSize: MainAxisSize.min, children: [
        Icon(icone, size: 15, color: context.c.texteDoux),
        const SizedBox(width: 4),
        Flexible(child: Text(texte, style: context.t.bodySmall, overflow: TextOverflow.ellipsis)),
      ]);
}

/* ================================ Consultation ================================ */

class EcranRapport extends StatelessWidget {
  const EcranRapport({super.key, required this.id});
  final String id;

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: Depot.instance,
      builder: (context, _) {
        final r = Depot.instance.obtenir('rapports', id);
        if (r == null || !Session.instance.estMembre(r['chantierId'] as String?)) {
          return const PageBtp(titre: 'Rapport', retour: true, enfants: [EtatVide(icone: Icons.lock_outline_rounded, titre: 'Rapport non accessible')]);
        }
        final chantier = Depot.instance.obtenir('chantiers', r['chantierId'] as String?);
        final photos = ((r['photos'] as List?) ?? const []).where(estImageSure).toList();
        final sec = r['securite'] is Map ? r['securite'] as Map : null;
        final pos = r['position'] is Map ? r['position'] as Map : null;
        Widget ouiNon(Object? v, {bool bon = true}) => Pastille(v == bon ? 'Oui' : 'Non', ton: v == bon ? Ton.ok : Ton.critique,
            icone: v == bon ? Icons.check_rounded : Icons.warning_amber_rounded, petite: true);
        return PageBtp(
          titre: 'Rapport du ${dateFr(r['date'])}',
          sousTitre: '${chantier?['nom'] ?? '—'}',
          retour: true,
          actions: [IconButton(tooltip: 'Imprimer / PDF', icon: const Icon(Icons.print_outlined), onPressed: () => _imprimer(r, chantier))],
          enfants: [
            Apparition(child: Carte(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Row(children: [
                Container(width: 54, height: 54, decoration: BoxDecoration(color: context.c.accentDoux, borderRadius: BorderRadius.circular(16)),
                    child: Icon(iconeMeteo(r['meteo']), size: 30, color: Theme.of(context).colorScheme.primary)),
                const SizedBox(width: 14),
                Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(dateLongue(r['date']), style: context.t.titleMedium),
                  Text('${meteos[r['meteo']] ?? '—'} · ${num0(r['effectif']).round()} personne(s) présente(s)', style: context.t.bodySmall),
                ])),
              ]),
              const Divider(height: 26),
              LigneInfo('Rédigé par', _auteur(r), icone: Icons.person_outline_rounded),
              LigneInfo('Saisi le', '${dateFr(r['creeLe'])} à ${heure(r['creeLe'])}', icone: Icons.schedule_rounded),
              LigneInfo('Position GPS', pos == null ? 'Non disponible'
                  : '${num0(pos['lat']).toStringAsFixed(5)}, ${num0(pos['lng']).toStringAsFixed(5)} (± ${num0(pos['precision']).round()} m)', icone: Icons.place_outlined),
            ]))),
            const SizedBox(height: 12),
            Apparition(index: 1, child: Carte(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Text('Travaux réalisés', style: context.t.titleMedium),
              const SizedBox(height: 6),
              SelectableText('${r['travaux'] ?? ''}', style: context.t.bodyMedium),
              const SizedBox(height: 16),
              Text('Incidents, problèmes, besoins', style: context.t.titleMedium),
              const SizedBox(height: 6),
              SelectableText('${r['incidents'] ?? ''}'.isEmpty ? 'Aucun' : '${r['incidents']}', style: context.t.bodyMedium),
            ]))),
            if (sec != null) ...[
              const SizedBox(height: 12),
              Apparition(index: 2, child: Carte(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                Row(children: [Icon(Icons.health_and_safety_outlined, color: context.c.texteDoux), const SizedBox(width: 8), Text('Sécurité (QHSE)', style: context.t.titleMedium)]),
                const SizedBox(height: 8),
                _LigneSecu('Équipements de protection portés', ouiNon(sec['epi'])),
                _LigneSecu('Zone balisée', ouiNon(sec['balisage'])),
                _LigneSecu('Accident', sec['accident'] == true
                    ? const Pastille('Oui', ton: Ton.critique, icone: Icons.report_outlined, petite: true)
                    : const Pastille('Aucun', ton: Ton.ok, icone: Icons.check_rounded, petite: true)),
                if ('${sec['observations'] ?? ''}'.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 8), child: Text('${sec['observations']}')),
              ]))),
            ],
            if (photos.isNotEmpty) ...[
              const SizedBox(height: 12),
              TitreSection('Photos (${photos.length})'),
              Wrap(spacing: 10, runSpacing: 10, children: [
                for (final (i, p) in photos.indexed)
                  Apparition(index: i, child: Pression(
                    onTap: () => ouvrirImage(context, p, titre: 'Rapport du ${dateFr(r['date'])} — photo ${i + 1}'),
                    child: Hero(tag: 'photo-$id-$i', child: ImageDonnees(p, largeur: context.large ? 180 : 104, hauteur: context.large ? 180 : 104, rayon: 14)),
                  )),
              ]),
            ],
          ],
        );
      },
    );
  }

  Future<void> _imprimer(Map<String, dynamic> r, Map<String, dynamic>? chantier) async {
    final sec = r['securite'] is Map ? r['securite'] as Map : null;
    final pos = r['position'] is Map ? r['position'] as Map : null;
    final photos = ((r['photos'] as List?) ?? const []).where(estImageSure).map(octetsImage).whereType<List<int>>().toList();
    String oui(Object? v) => v == true ? 'Oui' : 'Non';
    final octets = await documentPdf(titre: 'Rapport journalier', reference: dateFr(r['date']), contenu: [
      infosPdf([
        ('Chantier', '${chantier?['nom'] ?? '—'}'),
        ('Météo', meteos[r['meteo']] ?? '—'),
        ('Effectif présent', '${num0(r['effectif']).round()} personne(s)'),
        ('Rédigé par', '${_auteur(r)} · ${dateFr(r['creeLe'])} ${heure(r['creeLe'])}'),
        ('Position GPS', pos == null ? 'Non disponible' : '${num0(pos['lat']).toStringAsFixed(5)}, ${num0(pos['lng']).toStringAsFixed(5)} (± ${num0(pos['precision']).round()} m)'),
      ]),
      titrePdf('Travaux réalisés'),
      pw.Text('${r['travaux'] ?? ''}', style: const pw.TextStyle(fontSize: 10, lineSpacing: 2)),
      titrePdf('Incidents, problèmes, besoins'),
      pw.Text('${r['incidents'] ?? ''}'.isEmpty ? 'Aucun' : '${r['incidents']}', style: const pw.TextStyle(fontSize: 10, lineSpacing: 2)),
      if (sec != null) ...[
        titrePdf('Sécurité (QHSE)'),
        infosPdf([
          ('Équipements de protection portés', oui(sec['epi'])),
          ('Zone balisée', oui(sec['balisage'])),
          ('Accident', sec['accident'] == true ? 'Oui' : 'Aucun'),
          if ('${sec['observations'] ?? ''}'.isNotEmpty) ('Observations', '${sec['observations']}'),
        ]),
      ],
      if (photos.isNotEmpty) ...[
        titrePdf('Photos (${photos.length})'),
        pw.Wrap(spacing: 8, runSpacing: 8, children: [
          for (final p in photos)
            pw.Container(width: 165, height: 124, decoration: pw.BoxDecoration(border: pw.Border.all(color: PdfColors.grey300)),
                child: pw.Image(pw.MemoryImage(Uint8List.fromList(p)), fit: pw.BoxFit.cover)),
        ]),
      ],
    ]);
    await imprimerPdf(octets, 'rapport_${r['date']}.pdf');
  }
}

class _LigneSecu extends StatelessWidget {
  const _LigneSecu(this.libelle, this.valeur);
  final String libelle;
  final Widget valeur;
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 4),
        child: Row(children: [Expanded(child: Text(libelle, style: context.t.bodyMedium)), valeur]),
      );
}

/* ================================ Saisie ================================ */

class EcranNouveauRapport extends StatefulWidget {
  const EcranNouveauRapport({super.key, this.chantier});
  final String? chantier;
  @override
  State<EcranNouveauRapport> createState() => _EcranNouveauRapportState();
}

class _EcranNouveauRapportState extends State<EcranNouveauRapport> {
  final _cle = GlobalKey<FormState>();
  final _travaux = TextEditingController(), _incidents = TextEditingController(), _observations = TextEditingController();
  String? _chantier;
  String _date = aujourdhui();
  String _meteo = 'soleil';
  int _effectif = 0;
  bool _epi = true, _balisage = true, _accident = false;
  final _photos = <String>[];
  Map<String, num>? _position;
  String _etatGps = 'Recherche de la position…';
  bool _photoEnCours = false;

  @override
  void initState() {
    super.initState();
    final ch = Session.instance.chantiersVisibles(Depot.instance.lister('chantiers'));
    _chantier = ch.any((c) => c['id'] == widget.chantier) ? widget.chantier : ch.firstOrNull?['id'] as String?;
    _localiser();
  }

  /// Position avec l'accord de l'utilisateur (refus = rapport sans position, jamais bloquant)
  Future<void> _localiser() async {
    try {
      if (!await Geolocator.isLocationServiceEnabled()) throw 'off';
      var p = await Geolocator.checkPermission();
      if (p == LocationPermission.denied) p = await Geolocator.requestPermission();
      if (p == LocationPermission.denied || p == LocationPermission.deniedForever) throw 'refus';
      final pos = await Geolocator.getCurrentPosition(locationSettings: const LocationSettings(accuracy: LocationAccuracy.high, timeLimit: Duration(seconds: 15)));
      if (!mounted) return;
      setState(() {
        _position = {'lat': pos.latitude, 'lng': pos.longitude, 'precision': pos.accuracy};
        _etatGps = 'Position enregistrée (± ${pos.accuracy.round()} m)';
      });
    } catch (_) {
      if (mounted) setState(() => _etatGps = 'Position non disponible (autorisation refusée ou GPS désactivé)');
    }
  }

  Future<void> _ajouterPhoto(bool camera) async {
    if (_photos.length >= maxPhotos) {
      message(context, 'Maximum $maxPhotos photos');
      return;
    }
    setState(() => _photoEnCours = true);
    try {
      final p = await choisirPhoto(camera: camera);
      if (p != null && mounted) setState(() => _photos.add(p));
    } on ErreurImage catch (e) {
      if (mounted) message(context, e.message, erreur: true);
    } catch (_) {
      if (mounted) message(context, 'Impossible de lire la photo', erreur: true);
    } finally {
      if (mounted) setState(() => _photoEnCours = false);
    }
  }

  Future<void> _enregistrer() async {
    if (!(_cle.currentState?.validate() ?? false)) return;
    final r = await Depot.instance.enregistrer('rapports', {
      'chantierId': _chantier, 'date': _date, 'meteo': _meteo, 'effectif': _effectif, 'travaux': _travaux.text.trim(), 'incidents': _incidents.text.trim(),
      'securite': {'epi': _epi, 'balisage': _balisage, 'accident': _accident, 'observations': _observations.text.trim()},
      'photos': _photos, 'position': _position, ...Session.instance.signature(),
    }, 'Rapport journalier du ${dateFr(_date)}${_photos.isNotEmpty ? ' (${_photos.length} photo(s))' : ''}');
    if (!mounted) return;
    message(context, 'Rapport enregistré', succes: true);
    context.go('/rapports/${r['id']}');
  }

  @override
  Widget build(BuildContext context) {
    final s = Session.instance;
    if (!s.peut('rapportJournalier')) {
      return const PageBtp(titre: 'Nouveau rapport', retour: true, enfants: [EtatVide(icone: Icons.lock_outline_rounded, titre: 'Accès réservé', texte: 'Votre rôle ne permet pas de rédiger un rapport.')]);
    }
    final chantiers = s.chantiersVisibles(Depot.instance.lister('chantiers'));
    if (chantiers.isEmpty) return const PageBtp(titre: 'Nouveau rapport', retour: true, enfants: [EtatVide(icone: Icons.apartment_rounded, titre: 'Aucun chantier attribué')]);
    final primaire = Theme.of(context).colorScheme.primary;
    return PageBtp(
      titre: 'Rapport du jour',
      retour: true,
      largeurMax: 820,
      enfants: [
        Form(
          key: _cle,
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            _Section(index: 0, icone: Icons.event_outlined, titre: 'Chantier et journée', enfants: [
              DropdownButtonFormField<String>(
                initialValue: _chantier, isExpanded: true, decoration: const InputDecoration(labelText: 'Chantier'),
                items: [for (final c in chantiers) DropdownMenuItem(value: c['id'] as String, child: Text('${c['nom']}', overflow: TextOverflow.ellipsis))],
                onChanged: (v) => setState(() => _chantier = v), validator: (v) => v == null ? 'Obligatoire' : null,
              ),
              const SizedBox(height: 12),
              InkWell(
                borderRadius: BorderRadius.circular(Mesures.rayonPetit),
                onTap: () async {
                  final d = await showDatePicker(context: context, initialDate: lireDate(_date)!, firstDate: DateTime.now().subtract(const Duration(days: 60)), lastDate: DateTime.now());
                  if (d != null) setState(() => _date = aujourdhui(d));
                },
                child: InputDecorator(decoration: const InputDecoration(labelText: 'Date', prefixIcon: Icon(Icons.event_outlined)), child: Text(dateLongue(_date))),
              ),
              const SizedBox(height: 16),
              Text('Météo', style: context.t.labelLarge),
              const SizedBox(height: 8),
              Row(children: [
                for (final e in meteos.entries)
                  Expanded(child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 3),
                    child: Pression(
                      onTap: () => setState(() => _meteo = e.key),
                      child: AnimatedContainer(
                        duration: Mouvement.normal, curve: Mouvement.entree,
                        padding: const EdgeInsets.symmetric(vertical: 12),
                        decoration: BoxDecoration(
                          color: _meteo == e.key ? context.c.accentDoux : context.c.surface2,
                          borderRadius: BorderRadius.circular(14),
                          border: Border.all(color: _meteo == e.key ? primaire : Colors.transparent, width: 2),
                        ),
                        child: Column(children: [
                          AnimatedScale(scale: _meteo == e.key ? 1.15 : 1, duration: Mouvement.normal, child: Icon(iconeMeteo(e.key), size: 28, color: _meteo == e.key ? primaire : context.c.texteDoux)),
                          const SizedBox(height: 6),
                          Text(e.value, textAlign: TextAlign.center, style: context.t.bodySmall?.copyWith(fontWeight: _meteo == e.key ? FontWeight.w700 : null)),
                        ]),
                      ),
                    ),
                  )),
              ]),
              const SizedBox(height: 16),
              Text('Effectif présent', style: context.t.labelLarge),
              const SizedBox(height: 8),
              Row(children: [
                IconButton.filledTonal(onPressed: _effectif > 0 ? () => setState(() => _effectif--) : null, icon: const Icon(Icons.remove_rounded)),
                Expanded(child: Center(child: AnimatedSwitcher(
                  duration: Mouvement.rapide,
                  transitionBuilder: (c, a) => ScaleTransition(scale: a, child: c),
                  child: Text('$_effectif', key: ValueKey(_effectif), style: context.t.headlineMedium?.copyWith(fontWeight: FontWeight.w800)),
                ))),
                IconButton.filledTonal(onPressed: _effectif < 999 ? () => setState(() => _effectif++) : null, icon: const Icon(Icons.add_rounded)),
              ]),
            ]),
            _Section(index: 1, icone: Icons.construction_rounded, titre: 'Travaux et incidents', enfants: [
              TextFormField(controller: _travaux, maxLength: 2000, minLines: 3, maxLines: 8,
                  decoration: const InputDecoration(labelText: 'Travaux réalisés aujourd\'hui', hintText: 'Ex. Coulage dalle R+2, axes A à C', alignLabelWithHint: true),
                  validator: (v) => (v ?? '').trim().isEmpty ? 'Obligatoire' : null),
              const SizedBox(height: 8),
              TextFormField(controller: _incidents, maxLength: 2000, minLines: 2, maxLines: 6,
                  decoration: const InputDecoration(labelText: 'Incidents, problèmes, besoins (facultatif)', hintText: 'Ex. Retard de livraison du ciment', alignLabelWithHint: true)),
            ]),
            _Section(index: 2, icone: Icons.health_and_safety_outlined, titre: 'Sécurité (QHSE)', enfants: [
              SwitchListTile(contentPadding: EdgeInsets.zero, value: _epi, onChanged: (v) => setState(() => _epi = v),
                  title: const Text('Équipements de protection portés par tous'), subtitle: const Text('Casque, chaussures, gilet')),
              SwitchListTile(contentPadding: EdgeInsets.zero, value: _balisage, onChanged: (v) => setState(() => _balisage = v), title: const Text('Zones dangereuses balisées')),
              SwitchListTile(contentPadding: EdgeInsets.zero, value: _accident, onChanged: (v) => setState(() => _accident = v),
                  activeThumbColor: context.c.critique, title: Text('Un accident ou un presque-accident s\'est produit', style: TextStyle(color: _accident ? context.c.critique : null))),
              TextFormField(controller: _observations, maxLength: 1000, maxLines: 3, decoration: const InputDecoration(labelText: 'Observations sécurité (facultatif)')),
            ]),
            _Section(index: 3, icone: Icons.photo_camera_outlined, titre: 'Photos et position', enfants: [
              Wrap(spacing: 8, runSpacing: 8, children: [
                FilledButton.tonalIcon(onPressed: _photoEnCours ? null : () => _ajouterPhoto(true), icon: const Icon(Icons.photo_camera_outlined), label: const Text('Prendre une photo')),
                OutlinedButton.icon(onPressed: _photoEnCours ? null : () => _ajouterPhoto(false), icon: const Icon(Icons.photo_library_outlined), label: const Text('Galerie')),
              ]),
              const SizedBox(height: 6),
              Text('Jusqu\'à $maxPhotos photos, réduites automatiquement (et sans données de localisation cachées) pour économiser le forfait.', style: context.t.bodySmall),
              const SizedBox(height: 10),
              Wrap(spacing: 8, runSpacing: 8, children: [
                for (final (i, p) in _photos.indexed)
                  Stack(clipBehavior: Clip.none, children: [
                    ImageDonnees(p, largeur: 92, hauteur: 92, rayon: 12),
                    Positioned(top: -8, right: -8, child: IconButton.filled(
                      style: IconButton.styleFrom(backgroundColor: Marque.encre, minimumSize: const Size(28, 28), padding: EdgeInsets.zero),
                      tooltip: 'Retirer la photo ${i + 1}', iconSize: 16, onPressed: () => setState(() => _photos.removeAt(i)), icon: const Icon(Icons.close_rounded, color: Colors.white),
                    )),
                  ]),
                if (_photoEnCours) const SizedBox(width: 92, height: 92, child: Squelette(largeur: 92, hauteur: 92)),
              ]),
              const SizedBox(height: 12),
              Row(children: [
                Icon(_position == null ? Icons.location_searching_rounded : Icons.place_rounded, size: 18, color: _position == null ? context.c.texteDoux : context.c.ok),
                const SizedBox(width: 6),
                Expanded(child: Text(_etatGps, style: context.t.bodySmall)),
              ]),
            ]),
            const SizedBox(height: 8),
            BoutonAction(texte: 'Enregistrer le rapport', icone: Icons.check_rounded, onPressed: _enregistrer, largeurPleine: true),
            const SizedBox(height: 8),
            Row(mainAxisAlignment: MainAxisAlignment.center, children: [
              Icon(Icons.cloud_off_rounded, size: 15, color: context.c.texteDoux),
              const SizedBox(width: 6),
              Flexible(child: Text('Fonctionne sans réseau : envoi automatique au retour de la connexion.', style: context.t.bodySmall)),
            ]),
          ]),
        ),
      ],
    );
  }
}

class _Section extends StatelessWidget {
  const _Section({required this.index, required this.icone, required this.titre, required this.enfants});
  final int index;
  final IconData icone;
  final String titre;
  final List<Widget> enfants;

  @override
  Widget build(BuildContext context) => Apparition(
        index: index,
        child: Padding(
          padding: const EdgeInsets.only(bottom: 14),
          child: Carte(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Row(children: [Icon(icone, size: 20, color: Theme.of(context).colorScheme.primary), const SizedBox(width: 8), Text(titre, style: context.t.titleMedium)]),
            const SizedBox(height: 14),
            ...enfants,
          ])),
        ),
      );
}
