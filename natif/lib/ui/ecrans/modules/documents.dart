/// Documents de l'entreprise (js/views/documents.js) : dossiers, envoi de plusieurs fichiers, ouverture
/// DANS l'application (PDF, images), enregistrement, renommer, déplacer, niveau d'accès, archives,
/// suppression définitive (DG), recherche. Adresse : /documents?dossier=<id> · ?archives=1 · ?q=<texte>
library;

import 'dart:typed_data';

import 'package:file_picker/file_picker.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:printing/printing.dart';

import '../../../donnees/depot.dart';
import '../../../donnees/documents.dart';
import '../../../outils/format.dart';
import '../../../services/serveur.dart';
import '../../../services/session.dart';
import '../../composants/animations.dart';
import '../../composants/elements.dart';
import '../../composants/formulaire.dart';
import '../../composants/page.dart';
import '../../theme.dart';

/// Icône et teinte selon le type (dossier, PDF, image, tableur, texte, plan...)
(IconData, Color) apparenceFichier(Map f) {
  if (f['est_dossier'] == true) return (Icons.folder_rounded, const Color(0xFFE8A13C));
  return switch (extensionDe('${f['nom']}')) {
    'pdf' => (Icons.picture_as_pdf_rounded, const Color(0xFFD9480F)),
    'jpg' || 'jpeg' || 'png' || 'webp' => (Icons.image_rounded, const Color(0xFF7048E8)),
    'xls' || 'xlsx' || 'ods' || 'csv' => (Icons.table_chart_rounded, const Color(0xFF2B8A3E)),
    'doc' || 'docx' || 'odt' || 'txt' => (Icons.description_rounded, const Color(0xFF1C7ED6)),
    'ppt' || 'pptx' => (Icons.slideshow_rounded, const Color(0xFFE8590C)),
    'dwg' || 'dxf' => (Icons.architecture_rounded, const Color(0xFF0B7285)),
    'zip' => (Icons.folder_zip_rounded, const Color(0xFF5C677D)),
    _ => (Icons.insert_drive_file_rounded, const Color(0xFF5C677D)),
  };
}

class EcranDocuments extends StatefulWidget {
  const EcranDocuments({super.key, this.dossier, this.archives = false, this.recherche});
  final String? dossier, recherche;
  final bool archives;
  @override
  State<EcranDocuments> createState() => _EcranDocumentsState();
}

class _EcranDocumentsState extends State<EcranDocuments> {
  late final _champ = TextEditingController(text: widget.recherche ?? '');
  List<Map<String, dynamic>>? _elements;
  List<Map<String, dynamic>> _parcours = const [];
  String? _erreur;
  String? _envoi; // « Envoi 2 / 5 : plan.pdf »
  double? _progression;

  String? get _dossierId => widget.archives ? null : widget.dossier;
  Map<String, dynamic>? get _dossierCourant => _parcours.isEmpty ? null : _parcours.last;
  String get _q => (widget.recherche ?? '').trim();

  @override
  void initState() {
    super.initState();
    _charger();
  }

  Future<void> _charger() async {
    if (!ServeurBtp.instance.estConnecte) {
      setState(() { _erreur = 'horsligne'; _elements = const []; });
      return;
    }
    try {
      final el = _q.isNotEmpty ? await rechercherDocuments(_q) : await listerDocuments(_dossierId, archives: widget.archives);
      final p = _dossierId != null ? await cheminDossier(_dossierId) : <Map<String, dynamic>>[];
      if (mounted) setState(() { _elements = el; _parcours = p; _erreur = null; });
    } catch (e) {
      if (mounted) setState(() { _erreur = '$e'; _elements = const []; });
    }
  }

  void _aller({String? dossier, bool archives = false, String? q}) {
    final p = {if (dossier != null) 'dossier': dossier, if (archives) 'archives': '1', if (q != null && q.isNotEmpty) 'q': q};
    context.go(Uri(path: '/documents', queryParameters: p.isEmpty ? null : p).toString());
  }

  bool get _depotIci {
    if (widget.archives || _q.isNotEmpty) return false;
    final d = _dossierCourant;
    return peutGererDocuments() || (peutDeposerChantier() && d?['acces'] == 'chantier' && Session.instance.estMembre(d?['chantier_id'] as String?));
  }

  Map<String, String> get _chantiers => {for (final c in Session.instance.chantiersVisibles(Depot.instance.lister('chantiers'))) c['id'] as String: '${c['nom']}'};
  String _nomChantier(Object? id) => _chantiers[id] ?? 'chantier';

  List<Champ> _champsAcces({String? acces, String? chantier}) {
    final gerer = peutGererDocuments();
    final niveaux = {for (final e in niveauxAcces.entries) if (gerer || e.key == 'chantier') e.key: e.value};
    return [
      ChampChoix('acces', 'Qui peut voir ?', niveaux, initial: niveaux.containsKey(acces) ? acces : niveaux.keys.first),
      if (_chantiers.isNotEmpty) ChampChoix('chantierId', 'Chantier (pour « Équipe d\'un chantier »)', _chantiers, requis: false,
          initial: _chantiers.containsKey(chantier) ? chantier : _chantiers.keys.first),
    ];
  }

  @override
  Widget build(BuildContext context) {
    final el = _elements;
    final d = _dossierCourant;
    return PageBtp(
      titre: widget.archives ? 'Archives' : d != null ? '${d['nom']}' : 'Documents',
      sousTitre: d != null ? 'Accès : ${niveauxAcces[d['acces']]}${d['acces'] == 'chantier' ? ' (${_nomChantier(d['chantier_id'])})' : ''}' : 'Fichiers de l\'entreprise, rangés sur le serveur',
      actions: [
        IconButton(tooltip: widget.archives ? 'Retour aux documents' : 'Archives', icon: Icon(widget.archives ? Icons.folder_open_rounded : Icons.inventory_2_outlined),
            onPressed: () => _aller(archives: !widget.archives)),
        if (_depotIci && peutGererDocuments()) IconButton(tooltip: 'Nouveau dossier', icon: const Icon(Icons.create_new_folder_outlined), onPressed: _nouveauDossier),
      ],
      boutonFlottant: _depotIci && _envoi == null
          ? FloatingActionButton.extended(onPressed: _envoyer, icon: const Icon(Icons.upload_file_rounded), label: const Text('Envoyer des fichiers'))
          : null,
      enfants: [
        // Fil d'Ariane
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: Row(children: [
            ActionChip(avatar: const Icon(Icons.home_work_outlined, size: 18), label: const Text('Documents'), onPressed: () => _aller()),
            if (widget.archives) ...[const _Chevron(), const Chip(label: Text('Archives'))],
            if (_q.isNotEmpty) ...[const _Chevron(), Chip(label: Text('Recherche « $_q »'))],
            for (final (i, p) in _parcours.indexed) ...[
              const _Chevron(),
              i == _parcours.length - 1 ? Chip(label: Text('${p['nom']}')) : ActionChip(label: Text('${p['nom']}'), onPressed: () => _aller(dossier: p['id'] as String)),
            ],
          ]),
        ),
        const SizedBox(height: 12),
        TextField(
          controller: _champ, textInputAction: TextInputAction.search,
          decoration: InputDecoration(prefixIcon: const Icon(Icons.search_rounded), hintText: 'Rechercher un document par son nom…',
              suffixIcon: _q.isEmpty ? null : IconButton(tooltip: 'Effacer', icon: const Icon(Icons.close_rounded), onPressed: () { _champ.clear(); _aller(); })),
          onSubmitted: (t) => _aller(q: t.trim()),
        ),
        const SizedBox(height: 12),
        AnimatedSwitcher(
          duration: Mouvement.normal,
          child: _envoi == null ? const SizedBox.shrink() : Carte(key: const ValueKey('envoi'), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text(_envoi!, style: context.t.bodyMedium),
            const SizedBox(height: 8),
            ClipRRect(borderRadius: BorderRadius.circular(4), child: LinearProgressIndicator(value: _progression, minHeight: 6)),
          ])),
        ),
        if (el == null) const ChargementListe(lignes: 6)
        else if (_erreur == 'horsligne') const EtatVide(icone: Icons.cloud_off_rounded, titre: 'Documents indisponibles hors ligne', texte: 'Les documents de l\'entreprise sont sur le serveur : reconnectez-vous au réseau.')
        else if (_erreur != null) EtatVide(icone: Icons.error_outline_rounded, titre: 'Documents indisponibles', texte: _erreur)
        else if (el.isEmpty) EtatVide(icone: widget.archives ? Icons.inventory_2_outlined : Icons.folder_open_rounded,
            titre: widget.archives ? 'Aucune archive' : _q.isNotEmpty ? 'Aucun document trouvé' : 'Dossier vide', texte: _depotIci ? 'Envoyez des fichiers ou créez un dossier.' : null)
        else Carte(padding: EdgeInsets.zero, child: Column(children: [
          for (final (i, f) in el.indexed) Apparition(index: i, child: _LigneDocument(
            f: f, nomChantier: _nomChantier,
            modifiable: peutGererDocuments() || (peutDeposerChantier() && f['acces'] == 'chantier'),
            onOuvrir: f['est_dossier'] == true ? (widget.archives ? null : () => _aller(dossier: f['id'] as String)) : () => _ouvrir(f),
            onEnregistrer: () => _enregistrer(f),
            onMenu: () => _menu(f),
          )),
        ])),
      ],
    );
  }

  Future<void> _nouveauDossier() async {
    final d = _dossierCourant;
    final v = await demanderFormulaire(context, titre: 'Nouveau dossier', ok: 'Créer', icone: Icons.create_new_folder_outlined, champs: [
      const ChampTexte('nom', 'Nom du dossier', max: 120, indice: 'Ex. Contrats 2026'),
      ..._champsAcces(acces: d?['acces'] as String? ?? 'tous', chantier: d?['chantier_id'] as String?),
    ]);
    if (v == null || !mounted) return;
    try {
      await creerDossier('${v['nom']}', _dossierId, '${v['acces']}', v['chantierId'] as String?);
      if (mounted) message(context, 'Dossier créé', succes: true);
      await _charger();
    } catch (e) {
      if (mounted) message(context, '$e', erreur: true);
    }
  }

  Future<void> _envoyer() async {
    final fichiers = await FilePicker.pickFiles(dialogTitle: 'Envoyer des fichiers', type: FileType.custom,
        allowedExtensions: const ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'txt', 'csv', 'jpg', 'jpeg', 'png', 'webp', 'zip', 'dwg', 'dxf']);
    if (fichiers.isEmpty || !mounted) return;
    final d = _dossierCourant;
    var acces = (d?['acces'] as String?) ?? 'tous';
    var chantier = d?['chantier_id'] as String?;
    if (d == null) {
      final v = await demanderFormulaire(context, titre: 'Envoyer ${fichiers.length} fichier(s)', ok: 'Envoyer', icone: Icons.upload_file_rounded, champs: _champsAcces(acces: 'tous'));
      if (v == null || !mounted) return;
      acces = '${v['acces']}';
      chantier = v['chantierId'] as String?;
    }
    var reussis = 0;
    for (final (i, f) in fichiers.indexed) {
      setState(() { _envoi = 'Envoi ${i + 1} / ${fichiers.length} : ${f.name}'; _progression = i / fichiers.length; });
      try {
        final taille = await f.length() ?? 0;
        if (taille > tailleMaxDocument) throw ErreurDocument('« ${f.name} » dépasse 25 Mo.');
        await envoyerDocument(f.name, await f.xFile.readAsBytes(), _dossierId, acces, chantier);
        reussis++;
      } catch (e) {
        if (mounted) message(context, '$e', erreur: true);
      }
    }
    if (!mounted) return;
    setState(() { _envoi = null; _progression = null; });
    message(context, '$reussis fichier(s) envoyé(s)', succes: reussis > 0, erreur: reussis == 0);
    await _charger();
  }

  Future<Uint8List?> _contenu(Map<String, dynamic> f) async {
    showDialog<void>(context: context, barrierDismissible: false, builder: (_) => const Center(child: CircularProgressIndicator()));
    try {
      return await contenuDocument(f);
    } catch (e) {
      if (mounted) message(context, '$e', erreur: true);
      return null;
    } finally {
      if (mounted) Navigator.of(context, rootNavigator: true).pop();
    }
  }

  /// PDF et images : ouverts DANS l'application. Autres types : enregistrés là où la personne choisit.
  Future<void> _ouvrir(Map<String, dynamic> f) async {
    if (!estPdf(f) && !estImage(f)) return _enregistrer(f);
    final o = await _contenu(f);
    if (o == null || !mounted) return;
    await Navigator.of(context).push(MaterialPageRoute<void>(builder: (c) => Scaffold(
      appBar: AppBar(title: Text('${f['nom']}'), actions: [
        IconButton(tooltip: 'Enregistrer sur l\'appareil', icon: const Icon(Icons.download_rounded), onPressed: () => _sauver(f, o)),
      ]),
      body: estPdf(f)
          ? PdfPreview(build: (_) async => o, allowSharing: false, canChangePageFormat: false, canChangeOrientation: false, canDebug: false, pdfFileName: '${f['nom']}')
          : Center(child: InteractiveViewer(maxScale: 8, child: Image.memory(o))),
    )));
  }

  Future<void> _enregistrer(Map<String, dynamic> f) async {
    final o = await _contenu(f);
    if (o != null && mounted) await _sauver(f, o);
  }

  Future<void> _sauver(Map<String, dynamic> f, Uint8List o) async {
    final r = await FilePicker.saveFile(fileName: '${f['nom']}', bytes: o, dialogTitle: 'Enregistrer le document');
    if (r != null && mounted) message(context, 'Document enregistré', succes: true);
  }

  Future<void> _menu(Map<String, dynamic> f) async {
    final gerer = peutGererDocuments();
    final dossiers = gerer ? (await tousLesDossiers().catch_()).where((d) => d['id'] != f['id']).toList() : <Map<String, dynamic>>[];
    if (!mounted) return;
    final v = await demanderFormulaire(context, titre: '${f['nom']}', ok: 'Appliquer', icone: apparenceFichier(f).$1, champs: [
      ChampTexte('nom', 'Nom', max: 120, initial: '${f['nom']}'),
      if (gerer) ChampChoix('parent', 'Dossier', {'': 'Racine des documents', for (final d in dossiers) d['id'] as String: '${d['nom']}'}, requis: false, initial: (f['parent_id'] as String?) ?? ''),
      ..._champsAcces(acces: f['acces'] as String?, chantier: f['chantier_id'] as String?),
      ChampCase('archive', 'Archivé', initial: f['archive'] == true, detail: 'Rangé dans « Archives », retirable à tout moment'),
      if (peutSupprimerDocuments()) ChampCase('supprimer', 'Supprimer définitivement${f['est_dossier'] == true ? ' (avec tout son contenu)' : ''}'),
    ]);
    if (v == null || !mounted) return;
    try {
      if (v['supprimer'] == true) {
        if (!await confirmer(context, 'Supprimer définitivement ?', '« ${f['nom']} »${f['est_dossier'] == true ? ' et tout son contenu' : ''} seront effacés. Cette action est irréversible.', oui: 'Supprimer', danger: true)) return;
        await supprimerDocument(f);
        if (mounted) message(context, 'Supprimé définitivement', succes: true);
      } else {
        await modifierDocument(f, {
          'nom': '${v['nom']}'.trim(), 'acces': v['acces'], 'chantier_id': v['chantierId'], 'archive': v['archive'] == true,
          if (gerer) 'parent_id': '${v['parent'] ?? ''}'.isEmpty ? null : v['parent'],
        });
        if (mounted) message(context, 'Modifications enregistrées', succes: true);
      }
      await _charger();
    } catch (e) {
      if (mounted) message(context, '$e', erreur: true);
    }
  }
}

extension _SansErreur on Future<List<Map<String, dynamic>>> {
  Future<List<Map<String, dynamic>>> catch_() => catchError((_) => <Map<String, dynamic>>[]);
}

class _Chevron extends StatelessWidget {
  const _Chevron();
  @override
  Widget build(BuildContext context) => Padding(padding: const EdgeInsets.symmetric(horizontal: 4), child: Icon(Icons.chevron_right_rounded, size: 18, color: context.c.texteDoux));
}

class _LigneDocument extends StatelessWidget {
  const _LigneDocument({required this.f, required this.nomChantier, required this.modifiable, required this.onOuvrir, required this.onEnregistrer, required this.onMenu});
  final Map<String, dynamic> f;
  final String Function(Object?) nomChantier;
  final bool modifiable;
  final VoidCallback? onOuvrir;
  final VoidCallback onEnregistrer, onMenu;

  @override
  Widget build(BuildContext context) {
    final (icone, teinte) = apparenceFichier(f);
    final dossier = f['est_dossier'] == true;
    final acces = '${f['acces']}';
    return InkWell(
      onTap: onOuvrir,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        child: Row(children: [
          Container(width: 44, height: 44, decoration: BoxDecoration(color: teinte.withValues(alpha: .12), borderRadius: BorderRadius.circular(12)), child: Icon(icone, color: teinte)),
          const SizedBox(width: 12),
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('${f['nom']}', style: context.t.titleSmall?.copyWith(fontWeight: FontWeight.w600), maxLines: 1, overflow: TextOverflow.ellipsis),
            Text([dossier ? 'Dossier' : tailleLisible(f['taille'] as num?), '${dateFr(f['modifie_le'])} ${heure(f['modifie_le'])}', if ('${f['cree_par_nom'] ?? ''}'.isNotEmpty) '${f['cree_par_nom']}']
                .where((x) => x.trim().isNotEmpty).join(' · '), style: context.t.bodySmall, maxLines: 1, overflow: TextOverflow.ellipsis),
          ])),
          if (context.large) ...[
            const SizedBox(width: 8),
            Pastille(acces == 'chantier' ? nomChantier(f['chantier_id']) : niveauxAcces[acces] ?? acces, petite: true,
                ton: acces == 'tous' ? Ton.neutre : acces == 'chantier' ? Ton.info : Ton.attention,
                icone: acces == 'tous' ? Icons.groups_outlined : acces == 'chantier' ? Icons.apartment_rounded : Icons.lock_outline_rounded),
          ],
          if (!dossier) IconButton(tooltip: 'Enregistrer sur l\'appareil', icon: const Icon(Icons.download_rounded), onPressed: onEnregistrer),
          if (modifiable) IconButton(tooltip: 'Actions', icon: const Icon(Icons.more_vert_rounded), onPressed: onMenu),
        ]),
      ),
    );
  }
}
