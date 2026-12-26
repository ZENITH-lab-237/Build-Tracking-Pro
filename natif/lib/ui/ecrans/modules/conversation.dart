/// Conversation ouverte, façon WhatsApp (js/views/messagerie.js) : bulles groupées, séparateurs de date,
/// accusés ✓ / ✓✓ gris / ✓✓ bleus, réponses citées (glisser vers la droite), réactions, messages épinglés,
/// modification (15 min), suppression pour moi / pour tous (48 h), transfert (5 conversations), recherche,
/// photos, documents, MESSAGES VOCAUX (3 min), « écrit… », code de sécurité, appel vocal.
///
/// Sécurité : tout est chiffré de bout en bout quand tous les participants ont un appareil équipé (cadenas) ;
/// une pièce reçue est déchiffrée EN MÉMOIRE, son vrai type est contrôlé par le cœur C avant tout affichage,
/// et un fichier envoyé est contrôlé de la même façon (un programme renommé en .pdf est refusé).
/// Les liens ne sont pas cliquables (hameçonnage) ; les photos anciennes ne se chargent qu'au toucher.
library;

import 'dart:async';
import 'dart:io';
import 'dart:math' as math;

import 'package:audioplayers/audioplayers.dart';
import 'package:btp_noyau/btp_noyau.dart';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';
import 'package:path_provider/path_provider.dart';
import 'package:printing/printing.dart';
import 'package:record/record.dart';

import '../../../donnees/appels.dart';
import '../../../donnees/messagerie.dart';
import '../../../outils/format.dart';
import '../../composants/animations.dart';
import '../../composants/elements.dart';
import '../../theme.dart';

const _bleuLu = Color(0xFF34B7F1);
const _teintesNoms = [Color(0xFF1C7ED6), Color(0xFFD9480F), Color(0xFF2B8A3E), Color(0xFF7048E8), Color(0xFFC2255C), Color(0xFF0B7285), Color(0xFF8A5300)];
Color teinteNom(String nom) => _teintesNoms[nom.codeUnits.fold<int>(0, (a, b) => a + b) % _teintesNoms.length];

/// Titre d'une conversation (nom du groupe, ou de l'autre personne)
String titreConversation(Conversation c) {
  final m = Messagerie.instance;
  if (c.groupe) return '${c.brut['nom'] ?? 'Groupe'}';
  return m.nomDe(c.participants.where((p) => p != m.monUuid).firstOrNull);
}

String? autreDe(Conversation c) => c.groupe ? null : c.participants.where((p) => p != Messagerie.instance.monUuid).firstOrNull;

IconData iconeGroupe(Conversation c) => c.id.startsWith('grp_groupe_') ? Icons.groups_rounded : c.chantierId != null ? Icons.construction_rounded : Icons.business_rounded;

class FilConversation extends StatefulWidget {
  const FilConversation({super.key, required this.id, this.retour = true});
  final String id;
  final bool retour;

  @override
  State<FilConversation> createState() => _FilConversationState();
}

class _FilConversationState extends State<FilConversation> {
  final _m = Messagerie.instance;
  final _saisie = TextEditingController();
  final _focus = FocusNode();
  final _defil = ScrollController();
  final _cles = <String, GlobalKey>{};
  final _vus = <String>{};
  final _contenus = <String, Future<Uint8List>>{};
  Conversation? _conv;
  List<Message> _messages = const [];
  bool _plusAnciens = false, _charge = false, _envoi = false;
  int _limite = 60, _nouveauxEnBas = 0, _rangEpingle = 0;
  String? _erreur, _surligne;
  Set<String> _masques = {}, _importants = {};
  Message? _reponse;
  bool _recherche = false;
  String _q = '';
  int _rangRecherche = 0;
  Timer? _regroupe;

  // Message vocal en cours d'enregistrement
  AudioRecorder? _micro;
  DateTime? _debutVocal;
  Timer? _chronoVocal;
  double _niveau = 0;
  StreamSubscription<Amplitude>? _amplitude;

  @override
  void initState() {
    super.initState();
    _m.addListener(_surChangement);
    _defil.addListener(() {
      if (_nouveauxEnBas > 0 && _defil.hasClients && _defil.offset < 80) setState(() => _nouveauxEnBas = 0);
    });
    _charger(premier: true);
  }

  @override
  void didUpdateWidget(FilConversation ancien) {
    super.didUpdateWidget(ancien);
    if (ancien.id != widget.id) {
      _messages = const [];
      _conv = null;
      _charge = false;
      _reponse = null;
      _vus.clear();
      _limite = 60;
      _charger(premier: true);
    }
  }

  @override
  void dispose() {
    _m.removeListener(_surChangement);
    _regroupe?.cancel();
    _annulerVocal();
    _saisie.dispose();
    _focus.dispose();
    _defil.dispose();
    super.dispose();
  }

  void _surChangement() {
    final t = _m.derniereConversationTouchee;
    if (t != null && t != widget.id) {
      if (mounted) setState(() {}); // présence, « écrit… »
      return;
    }
    _regroupe?.cancel();
    _regroupe = Timer(const Duration(milliseconds: 250), _charger);
  }

  bool get _enBas => !_defil.hasClients || _defil.offset < 120;

  Future<void> _charger({bool premier = false}) async {
    try {
      if (premier || _conv == null) {
        final toutes = await _m.conversations();
        _conv = toutes.where((c) => c.id == widget.id).firstOrNull;
        _masques = await _m.masques();
        _importants = await _m.importants();
      }
      final r = await _m.messages(widget.id, limite: _limite);
      if (!mounted) return;
      final avant = _messages.length;
      final etaitEnBas = _enBas;
      final nouveaux = r.messages.where((x) => !_vus.contains(x.id) && x.auteur != _m.monUuid).length;
      setState(() {
        _messages = r.messages;
        _plusAnciens = r.plusAnciens;
        _charge = true;
        _erreur = _conv == null ? 'Conversation non accessible' : null;
        if (!premier && !etaitEnBas && nouveaux > 0 && r.messages.length > avant) _nouveauxEnBas += nouveaux;
      });
      if (premier) {
        _vus.addAll(r.messages.map((x) => x.id));
      } else {
        // Les nouvelles bulles apparaissent avec une animation ; les anciennes non
        Future<void>.delayed(const Duration(milliseconds: 600), () => _vus.addAll(r.messages.map((x) => x.id)));
      }
      if (r.messages.any((x) => x.auteur != _m.monUuid && !x.lectures.containsKey(_m.monUuid))) unawaited(_m.marquerLus(widget.id));
    } on ErreurMessagerie catch (e) {
      if (mounted) setState(() { _erreur = e.message; _charge = true; });
    } catch (_) {
      if (mounted) setState(() { _erreur ??= 'Messages indisponibles (réseau ?)'; _charge = true; });
    }
  }

  void _allerEnBas() {
    if (_defil.hasClients) _defil.animateTo(0, duration: Mouvement.normal, curve: Mouvement.entree);
    setState(() => _nouveauxEnBas = 0);
  }

  Future<void> _allerAuMessage(String id) async {
    final cle = _cles[id];
    if (cle?.currentContext == null) {
      message(context, 'Message trop ancien : chargez les messages précédents.');
      return;
    }
    setState(() => _surligne = id);
    await Scrollable.ensureVisible(cle!.currentContext!, duration: Mouvement.lent, curve: Mouvement.entree, alignment: .4);
    Future<void>.delayed(const Duration(milliseconds: 1600), () { if (mounted && _surligne == id) setState(() => _surligne = null); });
  }

  List<Message> get _visibles => _messages.where((x) => !_masques.contains(x.id)).toList();
  Message? _parId(String? id) => id == null ? null : _messages.where((x) => x.id == id).firstOrNull;
  bool get _peutEcrire => _conv != null && _m.peutEnvoyer(_conv!);

  /* ================================ Envoi ================================ */

  Future<void> _envoyerTexte() async {
    final t = _saisie.text.trim();
    if (t.isEmpty || _envoi) return;
    final reponse = _reponse;
    setState(() { _envoi = true; _reponse = null; });
    _saisie.clear();
    try {
      await _m.envoyer(widget.id, texte: t, repondA: reponse?.id);
      HapticFeedback.lightImpact();
      _allerEnBas();
    } on ErreurMessagerie catch (e) {
      _saisie.text = t;
      if (mounted) message(context, e.message, erreur: true);
    } finally {
      if (mounted) setState(() => _envoi = false);
    }
  }

  /// Fichier choisi : extension autorisée, 10 Mo au plus, et CONTENU conforme (cœur C)
  PieceAEnvoyer? _preparerPiece(String nom, Uint8List octets) {
    final ext = nom.contains('.') ? nom.split('.').last.toLowerCase() : '';
    final type = typesPieces[ext];
    if (type == null) throw ErreurMessagerie('« $nom » : type non accepté (PDF, Word, Excel, PowerPoint, texte ou image).');
    if (octets.length > tailleMaxPiece) throw ErreurMessagerie('« $nom » dépasse 10 Mo.');
    final v = Noyau.instance.verifierFichier(nom, octets.length > 8192 ? Uint8List.sublistView(octets, 0, 8192) : octets);
    if (!v.accepte) throw ErreurMessagerie(v.message(nom));
    return PieceAEnvoyer(nom: nom, type: type, genre: type.startsWith('image/') ? 'image' : 'document', octets: octets);
  }

  Future<void> _joindre(String source) async {
    final pieces = <PieceAEnvoyer>[];
    try {
      if (source == 'camera') {
        final x = await ImagePicker().pickImage(source: ImageSource.camera, imageQuality: 82, maxWidth: 2048);
        if (x == null) return;
        pieces.add(_preparerPiece('photo-${DateTime.now().millisecondsSinceEpoch}.jpg', await x.readAsBytes())!);
      } else {
        final fichiers = await FilePicker.pickFiles(
          dialogTitle: source == 'photo' ? 'Choisir des photos' : 'Choisir des documents',
          type: FileType.custom,
          allowedExtensions: source == 'photo' ? const ['jpg', 'jpeg', 'png', 'webp'] : typesPieces.keys.toList(),
        );
        for (final f in fichiers.take(10)) {
          if ((await f.length() ?? 0) > tailleMaxPiece) throw ErreurMessagerie('« ${f.name} » dépasse 10 Mo.');
          pieces.add(_preparerPiece(f.name, await f.xFile.readAsBytes())!);
        }
      }
    } on ErreurMessagerie catch (e) {
      if (mounted) message(context, e.message, erreur: true);
      return;
    } catch (_) {
      if (mounted) message(context, 'Fichier illisible.', erreur: true);
      return;
    }
    if (pieces.isEmpty || !mounted) return;
    final legende = TextEditingController(text: _saisie.text);
    final ok = await feuille<bool>(context, titre: pieces.length > 1 ? 'Envoyer ${pieces.length} fichiers' : 'Envoyer le fichier', contenu: (c) => Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        for (final p in pieces)
          ListTile(
            contentPadding: EdgeInsets.zero,
            leading: p.genre == 'image'
                ? ClipRRect(borderRadius: BorderRadius.circular(8), child: Image.memory(p.octets, width: 48, height: 48, fit: BoxFit.cover))
                : Icon(Icons.description_rounded, color: c.c.info),
            title: Text(p.nom, maxLines: 1, overflow: TextOverflow.ellipsis),
            subtitle: Text(_taille(p.octets.length)),
          ),
        const SizedBox(height: 8),
        TextField(controller: legende, maxLines: 3, minLines: 1, decoration: const InputDecoration(hintText: 'Ajouter une légende…')),
        const SizedBox(height: 16),
        FilledButton.icon(onPressed: () => Navigator.pop(c, true), icon: const Icon(Icons.send_rounded), label: const Text('Envoyer')),
      ],
    ));
    if (ok != true) return;
    _saisie.clear();
    await _envoyerPieces(pieces, texte: legende.text);
  }

  Future<void> _envoyerPieces(List<PieceAEnvoyer> pieces, {String texte = ''}) async {
    setState(() => _envoi = true);
    final reponse = _reponse;
    try {
      await _m.envoyer(widget.id, texte: texte, pieces: pieces, repondA: reponse?.id);
      _reponse = null;
      _allerEnBas();
    } on ErreurMessagerie catch (e) {
      if (mounted) message(context, e.message, erreur: true);
    } finally {
      if (mounted) setState(() => _envoi = false);
    }
  }

  /* ---------------- Message vocal ---------------- */

  Future<void> _demarrerVocal() async {
    final r = AudioRecorder();
    try {
      if (!await r.hasPermission()) {
        await r.dispose();
        if (mounted) message(context, 'Micro refusé : autorisez le micro pour Build Tracking Pro dans les réglages.', erreur: true);
        return;
      }
      final dossier = await getTemporaryDirectory();
      final nom = 'vocal_${Noyau.instance.aleatoire(8).map((b) => b.toRadixString(16).padLeft(2, '0')).join()}.m4a';
      await r.start(const RecordConfig(encoder: AudioEncoder.aacLc, bitRate: 32000, sampleRate: 16000, numChannels: 1), path: '${dossier.path}${Platform.pathSeparator}$nom');
    } catch (_) {
      await r.dispose();
      if (mounted) message(context, 'Enregistrement impossible sur cet appareil.', erreur: true);
      return;
    }
    HapticFeedback.mediumImpact();
    setState(() { _micro = r; _debutVocal = DateTime.now(); });
    _amplitude = r.onAmplitudeChanged(const Duration(milliseconds: 120)).listen((a) {
      if (mounted) setState(() => _niveau = ((a.current + 50) / 50).clamp(0, 1).toDouble());
    });
    _chronoVocal = Timer.periodic(const Duration(seconds: 1), (_) {
      if (!mounted) return;
      if (DateTime.now().difference(_debutVocal!) >= dureeMaxVocal) {
        _envoyerVocal();
      } else {
        setState(() {});
      }
    });
  }

  void _annulerVocal() {
    _chronoVocal?.cancel();
    _amplitude?.cancel();
    final r = _micro;
    _micro = null;
    _debutVocal = null;
    if (r != null) unawaited(r.cancel().whenComplete(r.dispose));
  }

  Future<void> _envoyerVocal() async {
    final r = _micro, debut = _debutVocal;
    if (r == null || debut == null) return;
    _chronoVocal?.cancel();
    _amplitude?.cancel();
    setState(() { _micro = null; _debutVocal = null; });
    final duree = DateTime.now().difference(debut);
    try {
      final chemin = await r.stop();
      await r.dispose();
      if (chemin == null) return;
      final f = File(chemin);
      final octets = await f.readAsBytes();
      await f.delete(); // le vocal en clair ne reste pas sur l'appareil
      if (duree < const Duration(milliseconds: 900)) {
        if (mounted) message(context, 'Maintenez l\'enregistrement un peu plus longtemps.');
        return;
      }
      await _envoyerPieces([
        PieceAEnvoyer(nom: 'vocal-${aujourdhui()}.m4a', type: 'audio/mp4', genre: 'audio', octets: octets, duree: duree.inSeconds.clamp(1, 180)),
      ]);
    } catch (_) {
      if (mounted) message(context, 'Message vocal perdu.', erreur: true);
    }
  }

  /* ================================ Actions sur un message ================================ */

  Future<void> _agir(Future<void> Function() f, [String? succes]) async {
    try {
      await f();
      if (succes != null && mounted) message(context, succes, succes: true);
    } on ErreurMessagerie catch (e) {
      if (mounted) message(context, e.message, erreur: true);
    } catch (_) {
      if (mounted) message(context, 'Action impossible (réseau ?)', erreur: true);
    }
  }

  Future<void> _menu(Message x) async {
    if (x.enAttente) return;
    HapticFeedback.selectionClick();
    final mien = x.auteur == _m.monUuid;
    final lisible = !x.supprimePourTous && x.illisible == null;
    final appel = x.pieces.any((p) => p.genre == 'appel');
    final maReaction = x.reactions[_m.monUuid];
    final peut = _peutEcrire;
    final choix = await showModalBottomSheet<String>(
      context: context,
      showDragHandle: true,
      constraints: const BoxConstraints(maxWidth: 520),
      builder: (c) => SafeArea(
        child: SingleChildScrollView(
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            if (peut && lisible)
              Padding(
                padding: const EdgeInsets.fromLTRB(12, 0, 12, 8),
                child: Row(mainAxisAlignment: MainAxisAlignment.spaceEvenly, children: [
                  for (final (i, e) in emojis.indexed)
                    TweenAnimationBuilder<double>(
                      tween: Tween(begin: 0, end: 1),
                      duration: Duration(milliseconds: 220 + i * 35),
                      curve: Mouvement.ressort,
                      builder: (_, v, enfant) => Transform.scale(scale: v, child: enfant),
                      child: InkWell(
                        customBorder: const CircleBorder(),
                        onTap: () => Navigator.pop(c, 'emoji:$e'),
                        child: Container(
                          padding: const EdgeInsets.all(8),
                          decoration: BoxDecoration(shape: BoxShape.circle, color: e == maReaction ? c.c.accentDoux : null),
                          child: Text(e, style: const TextStyle(fontSize: 26)),
                        ),
                      ),
                    ),
                ]),
              ),
            if (peut && lisible) _action(c, 'repondre', Icons.reply_rounded, 'Répondre'),
            if (lisible && x.texte.isNotEmpty) _action(c, 'copier', Icons.copy_rounded, 'Copier'),
            if (lisible && !appel) _action(c, 'transferer', Icons.shortcut_rounded, 'Transférer'),
            if (!x.supprimePourTous) _action(c, 'important', _importants.contains(x.id) ? Icons.star_rounded : Icons.star_outline_rounded, _importants.contains(x.id) ? 'Retirer des importants' : 'Important'),
            if (peut && !x.supprimePourTous) _action(c, 'epingler', Icons.push_pin_outlined, x.epingleLe != null ? 'Désépingler' : 'Épingler'),
            if (mien && lisible && x.texte.isNotEmpty && x.modifiable) _action(c, 'modifier', Icons.edit_rounded, 'Modifier'),
            if (mien) _action(c, 'infos', Icons.info_outline_rounded, 'Infos'),
            _action(c, 'masquer', Icons.delete_outline_rounded, 'Supprimer pour moi', danger: true),
            if (mien && x.supprimable) _action(c, 'tous', Icons.delete_forever_rounded, 'Supprimer pour tous', danger: true),
          ]),
        ),
      ),
    );
    if (choix == null || !mounted) return;
    if (choix.startsWith('emoji:')) {
      final e = choix.substring(6);
      await _agir(() => _m.reagir(x, e == maReaction ? null : e));
      return;
    }
    switch (choix) {
      case 'repondre':
        _repondre(x);
      case 'copier':
        await Clipboard.setData(ClipboardData(text: x.texte));
        if (mounted) message(context, 'Message copié');
      case 'transferer':
        await _transferer(x);
      case 'important':
        final oui = await _m.basculerImportant(x.id);
        setState(() {});
        if (mounted) message(context, oui ? 'Marqué important' : 'Retiré des importants');
      case 'epingler':
        await _agir(() => _m.epingler(x, x.epingleLe == null), x.epingleLe != null ? 'Message désépinglé' : 'Message épinglé');
      case 'modifier':
        await _modifier(x);
      case 'infos':
        _infos(x);
      case 'masquer':
        if (await confirmer(context, 'Supprimer pour moi', 'Ce message disparaîtra de cet appareil seulement. Les autres participants le gardent.', oui: 'Supprimer', danger: true)) {
          await _m.masquerPourMoi([x.id]);
          setState(() => _masques.add(x.id));
        }
      case 'tous':
        if (!mounted) return;
        if (await confirmer(context, 'Supprimer pour tous',
            'Le message et ses fichiers seront effacés pour tous les participants, y compris sur le serveur. « Ce message a été supprimé » restera visible.',
            oui: 'Supprimer pour tous', danger: true)) {
          await _agir(() => _m.supprimerPourTous(x), 'Message supprimé pour tous');
        }
    }
  }

  Widget _action(BuildContext c, String cle, IconData icone, String libelle, {bool danger = false}) => ListTile(
        leading: Icon(icone, color: danger ? c.c.critique : null),
        title: Text(libelle, style: danger ? TextStyle(color: c.c.critique, fontWeight: FontWeight.w600) : null),
        onTap: () => Navigator.pop(c, cle),
      );

  void _repondre(Message x) {
    HapticFeedback.lightImpact();
    setState(() => _reponse = x);
    _focus.requestFocus();
  }

  Future<void> _modifier(Message x) async {
    final champ = TextEditingController(text: x.texte);
    final t = await showDialog<String>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Modifier le message'),
        content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          TextField(controller: champ, autofocus: true, minLines: 2, maxLines: 6, maxLength: 4000),
          Text('Modifiable 15 minutes après l\'envoi. La mention « modifié » apparaît chez tout le monde.', style: c.t.bodySmall),
        ]),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c), child: const Text('Annuler')),
          FilledButton(onPressed: () => Navigator.pop(c, champ.text), child: const Text('Enregistrer')),
        ],
      ),
    );
    if (t != null && t.trim().isNotEmpty && t.trim() != x.texte) await _agir(() => _m.modifier(x, t), 'Message modifié');
  }

  Future<void> _transferer(Message x) async {
    final toutes = (await _m.conversations()).where((c) => c.id != widget.id && _m.peutEnvoyer(c)).toList();
    if (!mounted) return;
    if (toutes.isEmpty) {
      message(context, 'Aucune autre conversation disponible');
      return;
    }
    final choisies = <String>{};
    final ok = await feuille<bool>(context, titre: 'Transférer à…', contenu: (c) => StatefulBuilder(builder: (c, maj) => Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text('5 conversations au plus. Le message portera la mention « Transféré ».', style: c.t.bodySmall),
        const SizedBox(height: 8),
        for (final conv in toutes)
          CheckboxListTile(
            contentPadding: EdgeInsets.zero,
            value: choisies.contains(conv.id),
            onChanged: (v) => maj(() => v == true && choisies.length < 5 ? choisies.add(conv.id) : choisies.remove(conv.id)),
            title: Text(titreConversation(conv)),
            secondary: conv.groupe ? Icon(iconeGroupe(conv)) : Avatar(titreConversation(conv), taille: 34),
          ),
        const SizedBox(height: 12),
        FilledButton.icon(
          onPressed: choisies.isEmpty ? null : () => Navigator.pop(c, true),
          icon: const Icon(Icons.shortcut_rounded),
          label: Text(choisies.isEmpty ? 'Transférer' : 'Transférer (${choisies.length})'),
        ),
      ],
    )));
    if (ok != true) return;
    await _agir(() async {
      // Les fichiers sont récupérés et déchiffrés sur l'appareil, puis renvoyés (re-chiffrés) comme nouveaux
      final pieces = <PieceAEnvoyer>[
        for (final p in x.pieces)
          PieceAEnvoyer(nom: p.nomAffiche, type: p.typeReel, genre: p.genre, octets: await _m.contenuPiece(p), duree: p.duree?.toInt()),
      ];
      for (final id in choisies) {
        await _m.envoyer(id, texte: x.texte, pieces: pieces, transfere: true);
      }
    }, 'Transféré à ${choisies.length} conversation${choisies.length > 1 ? 's' : ''}');
  }

  void _infos(Message x) {
    final autres = (_conv?.participants ?? const []).where((u) => u != _m.monUuid).toList();
    final lus = autres.where(x.lectures.containsKey).toList();
    final recus = autres.where((u) => !lus.contains(u) && x.recus.contains(u)).toList();
    final attente = autres.where((u) => !lus.contains(u) && !recus.contains(u)).toList();
    Widget groupe(String titre, Widget coche, List<String> l, {bool heureLecture = false}) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          const SizedBox(height: 14),
          Row(children: [coche, const SizedBox(width: 8), Text('$titre (${l.length})', style: context.t.titleSmall)]),
          for (final u in l)
            ListTile(
              dense: true,
              contentPadding: EdgeInsets.zero,
              leading: Avatar(_m.nomDe(u), taille: 30),
              title: Text(_m.nomDe(u)),
              subtitle: heureLecture && x.lectures[u] != null ? Text('${dateFr(x.lectures[u])} à ${heure(x.lectures[u])}') : null,
            ),
          if (l.isEmpty) Text('—', style: context.t.bodySmall),
        ]);
    feuille<void>(context, titre: 'Infos du message', contenu: (c) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text('Envoyé le ${dateFr(x.envoyeLe.toIso8601String())} à ${heure(x.envoyeLe.toIso8601String())}${x.modifieLe != null ? ' · modifié' : ''}'),
      const SizedBox(height: 8),
      Row(children: [
        Icon(x.chiffre ? Icons.lock_rounded : Icons.lock_open_rounded, size: 16, color: x.chiffre ? c.c.ok : c.c.attention),
        const SizedBox(width: 6),
        Expanded(child: Text(x.chiffre ? 'Chiffré de bout en bout' : 'Non chiffré : un participant n\'avait pas encore d\'appareil équipé', style: c.t.bodySmall)),
      ]),
      groupe('Lu par', const _Coches(etat: 3), lus, heureLecture: true),
      groupe('Distribué à', const _Coches(etat: 2), recus),
      if (attente.isNotEmpty) groupe('Pas encore reçu', const _Coches(etat: 1), attente),
    ]));
  }

  /* ---------------- Code de sécurité, membres, importants ---------------- */

  Future<void> _codeSecurite() async {
    final autre = autreDe(_conv!);
    if (autre == null) return;
    try {
      final r = await _m.codeSecurite(autre);
      if (!mounted) return;
      final groupes = r.code.split(' ');
      await feuille<void>(context, titre: 'Code de sécurité', contenu: (c) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Center(child: Container(
          padding: const EdgeInsets.all(18),
          decoration: BoxDecoration(color: c.c.surface2, borderRadius: BorderRadius.circular(18)),
          child: Column(children: [
            for (var l = 0; l < 3; l++)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 6),
                child: Row(mainAxisSize: MainAxisSize.min, children: [
                  for (var g = 0; g < 4; g++)
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 9),
                      child: Text(groupes[l * 4 + g], style: const TextStyle(fontFamily: 'monospace', fontSize: 20, fontWeight: FontWeight.w600, letterSpacing: 2)),
                    ),
                ]),
              ),
          ]),
        )),
        const SizedBox(height: 16),
        Text('Comparez ce code avec celui affiché sur l\'appareil de ${_m.nomDe(autre)} (en personne ou par téléphone). '
            'S\'ils sont identiques, personne — pas même le serveur — ne s\'est glissé dans votre conversation.', style: c.t.bodyMedium),
        const SizedBox(height: 8),
        Text('${r.appareils} appareil${r.appareils > 1 ? 's' : ''} équipé${r.appareils > 1 ? 's' : ''} au total. Le code change si l\'un de vous ajoute un appareil.',
            style: c.t.bodySmall),
      ]));
    } on ErreurMessagerie catch (e) {
      if (mounted) message(context, e.message, erreur: true);
    } catch (_) {
      if (mounted) message(context, 'Code indisponible (réseau ?)', erreur: true);
    }
  }

  void _membres() {
    final c = _conv!;
    feuille<void>(context, titre: '${titreConversation(c)} · ${c.participants.length} membres', contenu: (ctx) => Column(children: [
      for (final u in [...c.participants]..sort((a, b) => _m.nomDe(a).compareTo(_m.nomDe(b))))
        ListTile(
          contentPadding: EdgeInsets.zero,
          leading: Avatar(_m.nomDe(u), taille: 38, enLigne: _m.estEnLigne(u)),
          title: Text(u == _m.monUuid ? '${_m.nomDe(u)} (vous)' : _m.nomDe(u)),
          subtitle: Text(_m.posteDe(u)),
        ),
    ]));
  }

  void _voirImportants() {
    final l = _visibles.where((x) => _importants.contains(x.id)).toList().reversed.toList();
    feuille<void>(context, titre: 'Messages importants', contenu: (c) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      if (l.isEmpty) const EtatVide(icone: Icons.star_outline_rounded, titre: 'Aucun message important', texte: 'Maintenez un message puis « Important ».'),
      for (final x in l)
        ListTile(
          contentPadding: EdgeInsets.zero,
          leading: const Icon(Icons.star_rounded, color: Color(0xFFF59F00)),
          title: Text(x.apercu, maxLines: 2, overflow: TextOverflow.ellipsis),
          subtitle: Text('${_m.nomDe(x.auteur)} · ${dateFr(x.envoyeLe.toIso8601String())}'),
          onTap: () { Navigator.pop(c); _allerAuMessage(x.id); },
        ),
    ]));
  }

  Future<void> _appeler() async {
    final autre = autreDe(_conv!);
    if (autre == null) return;
    final erreur = await Appels.instance.lancer(widget.id, autre);
    if (erreur != null && mounted) message(context, erreur, erreur: true);
  }

  /* ================================ Pièces reçues ================================ */

  Future<Uint8List> _contenu(PieceJointe p) => _contenus[p.chemin ?? ''] ??= _m.contenuPiece(p)..catchError((Object _) {
        _contenus.remove(p.chemin ?? '');
        return Uint8List(0);
      });

  Future<void> _ouvrirPiece(PieceJointe p) async {
    try {
      final o = await _contenu(p);
      if (o.isEmpty) throw ErreurMessagerie('Fichier indisponible.');
      if (!mounted) return;
      if (p.genre == 'image') {
        await Navigator.of(context).push(PageRouteBuilder<void>(
          opaque: false,
          barrierColor: Colors.black,
          pageBuilder: (c, a, _) => FadeTransition(opacity: a, child: _VisionneuseImage(octets: o, titre: p.nomAffiche, cle: p.chemin ?? '')),
        ));
      } else if (p.typeReel == 'application/pdf') {
        await Navigator.of(context).push(MaterialPageRoute<void>(builder: (c) => Scaffold(
          appBar: AppBar(title: Text(p.nomAffiche)),
          body: PdfPreview(build: (_) async => o, allowSharing: false, canChangePageFormat: false, canChangeOrientation: false, canDebug: false, pdfFileName: p.nomAffiche),
        )));
      } else {
        final r = await FilePicker.saveFile(dialogTitle: 'Enregistrer « ${p.nomAffiche} »', fileName: p.nomAffiche, bytes: o);
        if (r != null && mounted) message(context, 'Fichier enregistré', succes: true);
      }
    } on ErreurMessagerie catch (e) {
      if (mounted) message(context, e.message, erreur: true);
    } catch (_) {
      if (mounted) message(context, 'Ouverture impossible.', erreur: true);
    }
  }

  /* ================================ Affichage ================================ */

  @override
  Widget build(BuildContext context) {
    final c = _conv;
    if (!_charge) return const Scaffold(body: Center(child: CircularProgressIndicator()));
    if (c == null) {
      return Scaffold(
        appBar: widget.retour ? AppBar() : null,
        body: EtatVide(icone: Icons.lock_outline_rounded, titre: _erreur ?? 'Conversation non accessible'),
      );
    }
    return CallbackShortcuts(
      bindings: {const SingleActivator(LogicalKeyboardKey.escape): () { if (_recherche) setState(() { _recherche = false; _q = ''; }); }},
      child: Scaffold(
        backgroundColor: context.c.fond,
        appBar: _recherche ? _barreRecherche() : _entete(c),
        body: Stack(children: [
          Positioned.fill(child: CustomPaint(painter: _FondPlan(context.c.filet.withValues(alpha: Theme.of(context).brightness == Brightness.dark ? .35 : .55)))),
          Column(children: [
            _bandeauEpingles(),
            Expanded(child: _fil(c)),
            _compositeur(c),
          ]),
          Positioned(
            right: 16,
            bottom: 96,
            child: AnimatedScale(
              scale: _nouveauxEnBas > 0 ? 1 : 0,
              duration: Mouvement.normal,
              curve: Mouvement.ressort,
              child: Badge(
                isLabelVisible: _nouveauxEnBas > 0,
                label: Text('$_nouveauxEnBas'),
                child: FloatingActionButton.small(heroTag: null, onPressed: _allerEnBas, child: const Icon(Icons.keyboard_double_arrow_down_rounded)),
              ),
            ),
          ),
        ]),
      ),
    );
  }

  PreferredSizeWidget _entete(Conversation c) {
    final autre = autreDe(c);
    final ecrivent = _m.enTrainDEcrire(c.id);
    final sousTitre = ecrivent.isNotEmpty
        ? (c.groupe ? '${_m.nomDe(ecrivent.first).split(' ').first} écrit…' : 'écrit…')
        : c.groupe
            ? '${c.brut['sous_titre'] ?? 'Groupe'} · ${c.participants.length} membres'
            : _m.estEnLigne(autre ?? '')
                ? 'en ligne'
                : _m.posteDe(autre);
    final peutAppeler = !c.groupe && _peutEcrire && Appels.instance.disponible;
    return AppBar(
      automaticallyImplyLeading: widget.retour,
      titleSpacing: widget.retour ? 0 : 16,
      title: InkWell(
        borderRadius: BorderRadius.circular(12),
        onTap: c.groupe ? _membres : _codeSecurite,
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 4),
          child: Row(children: [
            Hero(
              tag: 'avatar-${c.id}',
              child: c.groupe
                  ? CircleAvatar(radius: 19, backgroundColor: context.c.accentDoux, child: Icon(iconeGroupe(c), color: Marque.accent, size: 20))
                  : Avatar(titreConversation(c), taille: 38, enLigne: _m.estEnLigne(autre ?? '')),
            ),
            const SizedBox(width: 12),
            Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
              Text(titreConversation(c), maxLines: 1, overflow: TextOverflow.ellipsis, style: context.t.titleMedium?.copyWith(fontWeight: FontWeight.w700)),
              AnimatedSwitcher(
                duration: Mouvement.rapide,
                child: Text(sousTitre, key: ValueKey(sousTitre), maxLines: 1, overflow: TextOverflow.ellipsis,
                    style: context.t.bodySmall?.copyWith(color: ecrivent.isNotEmpty || sousTitre == 'en ligne' ? context.c.ok : context.c.texteDoux,
                        fontWeight: ecrivent.isNotEmpty ? FontWeight.w600 : null)),
              ),
            ])),
          ]),
        ),
      ),
      actions: [
        if (peutAppeler) IconButton(tooltip: 'Appel vocal', onPressed: _appeler, icon: const Icon(Icons.call_rounded)),
        IconButton(tooltip: 'Rechercher', onPressed: () => setState(() { _recherche = true; _q = ''; }), icon: const Icon(Icons.search_rounded)),
        PopupMenuButton<String>(
          onSelected: (v) => switch (v) { 'code' => _codeSecurite(), 'membres' => _membres(), 'importants' => _voirImportants(), _ => null },
          itemBuilder: (_) => [
            if (!c.groupe) const PopupMenuItem(value: 'code', child: ListTile(leading: Icon(Icons.verified_user_outlined), title: Text('Code de sécurité'))),
            if (c.groupe) const PopupMenuItem(value: 'membres', child: ListTile(leading: Icon(Icons.groups_outlined), title: Text('Membres'))),
            const PopupMenuItem(value: 'importants', child: ListTile(leading: Icon(Icons.star_outline_rounded), title: Text('Messages importants'))),
          ],
        ),
      ],
    );
  }

  List<String> get _resultats {
    final q = _q.trim().toLowerCase();
    if (q.isEmpty) return const [];
    return [
      for (final x in _visibles.reversed)
        if (!x.supprimePourTous && '${x.texte} ${x.pieces.map((p) => p.nomAffiche).join(' ')}'.toLowerCase().contains(q)) x.id,
    ];
  }

  PreferredSizeWidget _barreRecherche() {
    final r = _resultats;
    return AppBar(
      leading: IconButton(icon: const Icon(Icons.close_rounded), onPressed: () => setState(() { _recherche = false; _q = ''; })),
      title: TextField(
        autofocus: true,
        decoration: const InputDecoration(hintText: 'Rechercher dans la conversation', border: InputBorder.none, filled: false),
        onChanged: (v) {
          setState(() { _q = v; _rangRecherche = 0; });
          final l = _resultats;
          if (l.isNotEmpty) _allerAuMessage(l.first);
        },
        onSubmitted: (_) => _suivant(1),
      ),
      actions: [
        if (_q.trim().isNotEmpty) Center(child: Text(r.isEmpty ? '0' : '${_rangRecherche + 1}/${r.length}', style: context.t.labelLarge)),
        IconButton(onPressed: r.isEmpty ? null : () => _suivant(1), icon: const Icon(Icons.keyboard_arrow_up_rounded), tooltip: 'Plus ancien'),
        IconButton(onPressed: r.isEmpty ? null : () => _suivant(-1), icon: const Icon(Icons.keyboard_arrow_down_rounded), tooltip: 'Plus récent'),
      ],
    );
  }

  void _suivant(int sens) {
    final r = _resultats;
    if (r.isEmpty) return;
    setState(() => _rangRecherche = (_rangRecherche + sens) % r.length);
    _allerAuMessage(r[_rangRecherche]);
  }

  Widget _bandeauEpingles() {
    final ep = _visibles.where((x) => x.epingleLe != null && !x.supprimePourTous).toList()..sort((a, b) => b.epingleLe!.compareTo(a.epingleLe!));
    final liste = ep.take(maxEpingles).toList();
    return AnimatedSize(
      duration: Mouvement.normal,
      curve: Mouvement.entree,
      child: liste.isEmpty
          ? const SizedBox(width: double.infinity)
          : Material(
              color: context.c.surface,
              elevation: 1,
              child: InkWell(
                onTap: () {
                  final x = liste[_rangEpingle % liste.length];
                  setState(() => _rangEpingle++);
                  _allerAuMessage(x.id);
                },
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(16, 8, 12, 8),
                  child: Row(children: [
                    // Une petite barre par message épinglé (comme WhatsApp)
                    Column(children: [
                      for (var i = 0; i < liste.length; i++)
                        Container(width: 3, height: 26 / liste.length, margin: const EdgeInsets.symmetric(vertical: 1),
                            color: i == _rangEpingle % liste.length ? Marque.accent : context.c.filetFort),
                    ]),
                    const SizedBox(width: 10),
                    const Icon(Icons.push_pin_rounded, size: 18, color: Marque.accent),
                    const SizedBox(width: 8),
                    Expanded(child: Text(liste[_rangEpingle % liste.length].apercu, maxLines: 1, overflow: TextOverflow.ellipsis)),
                  ]),
                ),
              ),
            ),
    );
  }

  Widget _fil(Conversation c) {
    final visibles = _visibles;
    final elements = <Widget>[];
    String? jour;
    Message? precedent;
    final resultats = _resultats.toSet();
    final autres = c.participants.where((u) => u != _m.monUuid).toList();
    // Les 20 derniers messages chargent leurs photos tout de suite ; les plus anciens au toucher
    final recents = visibles.reversed.take(20).map((x) => x.id).toSet();
    elements.add(_BanniereChiffrement(chiffre: visibles.any((x) => x.chiffre) || visibles.isEmpty));
    if (_plusAnciens) {
      elements.add(Center(child: TextButton.icon(
        onPressed: () { _limite += 60; _charger(); },
        icon: const Icon(Icons.history_rounded),
        label: const Text('Messages précédents'),
      )));
    }
    for (final x in visibles) {
      final j = aujourdhui(x.envoyeLe);
      if (j != jour) {
        jour = j;
        precedent = null;
        elements.add(_SeparateurDate(jour: j));
      }
      final suite = precedent != null && precedent.auteur == x.auteur && x.envoyeLe.difference(precedent.envoyeLe) < const Duration(minutes: 5);
      final cle = _cles.putIfAbsent(x.id, GlobalKey.new);
      final bulle = _Bulle(
        key: cle,
        message: x,
        mien: x.auteur == _m.monUuid,
        groupe: c.groupe,
        suite: suite,
        cite: _parId(x.repondA),
        important: _importants.contains(x.id),
        surligne: _surligne == x.id || resultats.contains(x.id),
        autres: autres,
        chargerImages: recents.contains(x.id),
        contenu: _contenu,
        onMenu: () => _menu(x),
        onRepondre: _peutEcrire && x.illisible == null && !x.supprimePourTous && !x.enAttente ? () => _repondre(x) : null,
        onCitation: (id) => _allerAuMessage(id),
        onPiece: _ouvrirPiece,
      );
      elements.add(_vus.contains(x.id) ? bulle : Apparition(key: ValueKey('a-${x.id}'), decalage: 14, duree: Mouvement.normal, child: bulle));
      precedent = x;
    }
    final ecrivent = _m.enTrainDEcrire(c.id);
    elements.add(AnimatedSwitcher(
      duration: Mouvement.normal,
      child: ecrivent.isEmpty ? const SizedBox(height: 4) : _BulleSaisie(nom: c.groupe ? _m.nomDe(ecrivent.first).split(' ').first : null),
    ));
    if (visibles.isEmpty) {
      elements.add(const Padding(
        padding: EdgeInsets.only(top: 40),
        child: EtatVide(icone: Icons.waving_hand_outlined, titre: 'Aucun message', texte: 'Écrivez le premier message de cette conversation.'),
      ));
    }
    return SingleChildScrollView(
      controller: _defil,
      reverse: true,
      padding: const EdgeInsets.fromLTRB(10, 8, 10, 8),
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 900),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: elements),
        ),
      ),
    );
  }

  Widget _compositeur(Conversation c) {
    if (!_peutEcrire) {
      return Container(
        width: double.infinity,
        padding: const EdgeInsets.all(16),
        color: context.c.surface,
        child: SafeArea(top: false, child: Text(
          'Vous ne pouvez pas écrire dans cette conversation (règles de communication de l\'entreprise).',
          textAlign: TextAlign.center,
          style: context.t.bodySmall,
        )),
      );
    }
    final enregistre = _micro != null;
    final aTexte = _saisie.text.trim().isNotEmpty;
    final bureau = !(Platform.isAndroid || Platform.isIOS);
    return Material(
      color: context.c.surface,
      elevation: 6,
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(8, 6, 8, 8),
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 900),
              child: Column(mainAxisSize: MainAxisSize.min, children: [
                AnimatedSize(
                  duration: Mouvement.normal,
                  curve: Mouvement.entree,
                  child: _reponse == null
                      ? const SizedBox(width: double.infinity)
                      : Container(
                          margin: const EdgeInsets.only(bottom: 6),
                          padding: const EdgeInsets.fromLTRB(12, 8, 4, 8),
                          decoration: BoxDecoration(
                            color: context.c.surface2,
                            borderRadius: BorderRadius.circular(12),
                            border: const Border(left: BorderSide(color: Marque.accent, width: 4)),
                          ),
                          child: Row(children: [
                            Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                              Text(_reponse!.auteur == _m.monUuid ? 'Vous' : _m.nomDe(_reponse!.auteur),
                                  style: context.t.labelLarge?.copyWith(color: Marque.accent, fontWeight: FontWeight.w700)),
                              Text(_reponse!.apercu, maxLines: 2, overflow: TextOverflow.ellipsis, style: context.t.bodySmall),
                            ])),
                            IconButton(onPressed: () => setState(() => _reponse = null), icon: const Icon(Icons.close_rounded, size: 18), tooltip: 'Annuler la réponse'),
                          ]),
                        ),
                ),
                Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
                  if (!enregistre)
                    PopupMenuButton<String>(
                      tooltip: 'Joindre',
                      icon: const Icon(Icons.attach_file_rounded),
                      onSelected: _joindre,
                      itemBuilder: (_) => [
                        const PopupMenuItem(value: 'document', child: ListTile(leading: Icon(Icons.description_outlined, color: Color(0xFF7048E8)), title: Text('Document'))),
                        const PopupMenuItem(value: 'photo', child: ListTile(leading: Icon(Icons.photo_outlined, color: Color(0xFFC2255C)), title: Text('Photo'))),
                        if (!bureau) const PopupMenuItem(value: 'camera', child: ListTile(leading: Icon(Icons.photo_camera_outlined, color: Color(0xFFE8590C)), title: Text('Appareil photo'))),
                      ],
                    ),
                  Expanded(
                    child: AnimatedSwitcher(
                      duration: Mouvement.rapide,
                      child: enregistre
                          ? _BarreVocal(key: const ValueKey('vocal'), debut: _debutVocal!, niveau: _niveau, onAnnuler: () => setState(_annulerVocal))
                          : CallbackShortcuts(
                              key: const ValueKey('texte'),
                              // Sur ordinateur : Entrée envoie, Maj + Entrée passe à la ligne
                              bindings: bureau ? {const SingleActivator(LogicalKeyboardKey.enter): _envoyerTexte} : const {},
                              child: TextField(
                                controller: _saisie,
                                focusNode: _focus,
                                minLines: 1,
                                maxLines: 6,
                                maxLength: 4000,
                                buildCounter: (_, {required currentLength, required isFocused, maxLength}) => null,
                                textCapitalization: TextCapitalization.sentences,
                                keyboardType: TextInputType.multiline,
                                onChanged: (_) {
                                  _m.signalerSaisie(widget.id);
                                  setState(() {});
                                },
                                decoration: InputDecoration(
                                  hintText: 'Message',
                                  isDense: true,
                                  contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                                  border: OutlineInputBorder(borderRadius: BorderRadius.circular(24), borderSide: BorderSide.none),
                                  filled: true,
                                  fillColor: context.c.surface2,
                                ),
                              ),
                            ),
                    ),
                  ),
                  const SizedBox(width: 6),
                  AnimatedSwitcher(
                    duration: Mouvement.rapide,
                    transitionBuilder: (enfant, a) => ScaleTransition(scale: a, child: RotationTransition(turns: Tween(begin: .75, end: 1.0).animate(a), child: enfant)),
                    child: FloatingActionButton.small(
                      key: ValueKey(aTexte || enregistre ? 'envoyer' : 'micro'),
                      heroTag: null,
                      elevation: 0,
                      backgroundColor: Marque.accent,
                      foregroundColor: Colors.white,
                      tooltip: aTexte || enregistre ? 'Envoyer' : 'Message vocal',
                      onPressed: _envoi ? null : enregistre ? _envoyerVocal : aTexte ? _envoyerTexte : _demarrerVocal,
                      child: _envoi
                          ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                          : Icon(aTexte || enregistre ? Icons.send_rounded : Icons.mic_rounded),
                    ),
                  ),
                ]),
              ]),
            ),
          ),
        ),
      ),
    );
  }
}

String _taille(num o) => o > 1024 * 1024 ? '${nombre(o / 1024 / 1024, decimales: 1)} Mo' : '${math.max(1, (o / 1024).round())} Ko';

/* ================================ Bulles ================================ */

class _Bulle extends StatefulWidget {
  const _Bulle({
    super.key, required this.message, required this.mien, required this.groupe, required this.suite, required this.cite,
    required this.important, required this.surligne, required this.autres, required this.chargerImages, required this.contenu,
    required this.onMenu, required this.onRepondre, required this.onCitation, required this.onPiece,
  });
  final Message message;
  final bool mien, groupe, suite, important, surligne, chargerImages;
  final Message? cite;
  final List<String> autres;
  final Future<Uint8List> Function(PieceJointe) contenu;
  final VoidCallback onMenu;
  final VoidCallback? onRepondre;
  final ValueChanged<String> onCitation;
  final ValueChanged<PieceJointe> onPiece;

  @override
  State<_Bulle> createState() => _BulleState();
}

class _BulleState extends State<_Bulle> with SingleTickerProviderStateMixin {
  late final _retour = AnimationController(vsync: this, duration: Mouvement.normal);
  double _glisse = 0;
  bool _vibre = false;

  @override
  void dispose() {
    _retour.dispose();
    super.dispose();
  }

  void _fin() {
    if (_glisse > 56) widget.onRepondre?.call();
    final depart = _glisse;
    _retour
      ..reset()
      ..addListener(() => setState(() => _glisse = depart * (1 - Curves.easeOut.transform(_retour.value))))
      ..forward();
    _vibre = false;
  }

  int get _etatCoches {
    final x = widget.message;
    if (x.enAttente) return 0;
    if (widget.autres.isNotEmpty && widget.autres.every(x.lectures.containsKey)) return 3;
    if (widget.autres.isNotEmpty && widget.autres.every(x.recus.contains)) return 2;
    return 1;
  }

  @override
  Widget build(BuildContext context) {
    final x = widget.message;
    final c = context.c;
    final sombre = Theme.of(context).brightness == Brightness.dark;
    final fondMien = sombre ? Color.alphaBlend(Marque.accent.withValues(alpha: .30), c.surface) : const Color(0xFFFFE9DB);
    final fond = widget.mien ? fondMien : c.surface;
    final rayon = Radius.circular(18);
    final coin = widget.suite ? rayon : const Radius.circular(4);
    final largeur = math.min(560.0, MediaQuery.sizeOf(context).width * .8);
    final nom = Messagerie.instance.nomDe(x.auteur);

    final contenu = Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
      if (widget.groupe && !widget.mien && !widget.suite)
        Padding(
          padding: const EdgeInsets.only(bottom: 2),
          child: Text.rich(TextSpan(children: [
            TextSpan(text: nom, style: TextStyle(color: teinteNom(nom), fontWeight: FontWeight.w700, fontSize: 13)),
            if (Messagerie.instance.posteDe(x.auteur).isNotEmpty)
              TextSpan(text: '  ${Messagerie.instance.posteDe(x.auteur)}', style: TextStyle(color: c.texteDoux, fontSize: 11)),
          ]), maxLines: 1, overflow: TextOverflow.ellipsis),
        ),
      if (x.transfere)
        Row(mainAxisSize: MainAxisSize.min, children: [
          Icon(Icons.shortcut_rounded, size: 14, color: c.texteDoux),
          const SizedBox(width: 4),
          Text('Transféré', style: TextStyle(fontStyle: FontStyle.italic, fontSize: 12, color: c.texteDoux)),
        ]),
      if (widget.cite != null) _Citation(message: widget.cite!, mien: widget.mien, onTap: () => widget.onCitation(widget.cite!.id)),
      if (x.supprimePourTous)
        _ligneGrise(Icons.block_rounded, widget.mien ? 'Vous avez supprimé ce message' : 'Ce message a été supprimé')
      else if (x.illisible != null)
        _ligneGrise(Icons.lock_clock_outlined, x.illisible == 'autre_appareil' ? 'Message chiffré pour un autre appareil (envoyé avant l\'équipement de celui-ci)' : 'Message illisible (contenu altéré)')
      else ...[
        for (final p in x.pieces) _Piece(piece: p, mien: widget.mien, charger: widget.chargerImages, contenu: widget.contenu, onOuvrir: () => widget.onPiece(p)),
        if (x.texte.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 2),
            // Espace réservé à droite pour l'heure (comme WhatsApp)
            child: Text.rich(TextSpan(children: [
              TextSpan(text: x.texte),
              WidgetSpan(child: SizedBox(width: widget.mien ? 78 : 52, height: 10)),
            ]), style: context.t.bodyLarge?.copyWith(height: 1.32)),
          ),
      ],
    ]);

    final pied = Row(mainAxisSize: MainAxisSize.min, children: [
      if (widget.important) const Padding(padding: EdgeInsets.only(right: 3), child: Icon(Icons.star_rounded, size: 12, color: Color(0xFFF59F00))),
      if (x.epingleLe != null) Padding(padding: const EdgeInsets.only(right: 3), child: Icon(Icons.push_pin_rounded, size: 11, color: c.texteDoux)),
      if (x.modifieLe != null && !x.supprimePourTous) Text('modifié · ', style: TextStyle(fontSize: 11, color: c.texteDoux, fontStyle: FontStyle.italic)),
      Text(heure(x.envoyeLe.toIso8601String()), style: TextStyle(fontSize: 11, color: c.texteDoux)),
      if (x.chiffre) Padding(padding: const EdgeInsets.only(left: 3), child: Icon(Icons.lock_rounded, size: 10, color: c.texteDoux)),
      if (widget.mien && !x.supprimePourTous) Padding(padding: const EdgeInsets.only(left: 3), child: _Coches(etat: _etatCoches)),
    ]);

    final bulle = AnimatedContainer(
      duration: Mouvement.normal,
      constraints: BoxConstraints(maxWidth: largeur, minWidth: 90),
      margin: EdgeInsets.only(top: widget.suite ? 2 : 8, bottom: x.reactions.isNotEmpty ? 14 : 0),
      padding: EdgeInsets.fromLTRB(x.pieces.any((p) => p.genre == 'image') ? 4 : 10, 6, x.pieces.any((p) => p.genre == 'image') ? 4 : 10, 6),
      decoration: BoxDecoration(
        color: widget.surligne ? Color.alphaBlend(const Color(0xFFFFD43B).withValues(alpha: .35), fond) : fond,
        borderRadius: BorderRadius.only(
          topLeft: widget.mien ? rayon : coin,
          topRight: widget.mien ? coin : rayon,
          bottomLeft: rayon,
          bottomRight: rayon,
        ),
        boxShadow: [BoxShadow(color: Colors.black.withValues(alpha: sombre ? .25 : .06), blurRadius: 3, offset: const Offset(0, 1))],
      ),
      child: Stack(children: [
        Padding(padding: const EdgeInsets.only(bottom: 2), child: contenu),
        Positioned(right: 0, bottom: 0, child: pied),
      ]),
    );

    final avecReactions = Stack(clipBehavior: Clip.none, children: [
      bulle,
      if (x.reactions.isNotEmpty)
        Positioned(
          bottom: -2,
          right: widget.mien ? 10 : null,
          left: widget.mien ? null : 10,
          child: _Reactions(reactions: x.reactions),
        ),
    ]);

    return Padding(
      padding: EdgeInsets.only(left: widget.mien ? 48 : 0, right: widget.mien ? 0 : 48),
      child: GestureDetector(
        behavior: HitTestBehavior.translucent,
        onLongPress: widget.onMenu,
        onSecondaryTap: widget.onMenu,
        onHorizontalDragUpdate: widget.onRepondre == null ? null : (d) {
          setState(() => _glisse = (_glisse + d.delta.dx).clamp(0, 80));
          if (_glisse > 56 && !_vibre) {
            _vibre = true;
            HapticFeedback.selectionClick();
          }
        },
        onHorizontalDragEnd: widget.onRepondre == null ? null : (_) => _fin(),
        child: Stack(alignment: Alignment.centerLeft, children: [
          // Icône « répondre » qui apparaît en glissant
          Opacity(
            opacity: (_glisse / 56).clamp(0, 1),
            child: Padding(
              padding: const EdgeInsets.only(left: 8),
              child: CircleAvatar(radius: 15, backgroundColor: c.surface, child: Icon(Icons.reply_rounded, size: 18, color: c.texteDoux)),
            ),
          ),
          Transform.translate(
            offset: Offset(_glisse, 0),
            child: Align(alignment: widget.mien ? Alignment.centerRight : Alignment.centerLeft, child: avecReactions),
          ),
        ]),
      ),
    );
  }

  Widget _ligneGrise(IconData icone, String texte) => Padding(
        padding: const EdgeInsets.only(right: 56, top: 2, bottom: 2),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          Icon(icone, size: 16, color: context.c.texteDoux),
          const SizedBox(width: 6),
          Flexible(child: Text(texte, style: TextStyle(fontStyle: FontStyle.italic, color: context.c.texteDoux))),
        ]),
      );
}

/// ✓ envoyé · ✓✓ gris distribué · ✓✓ bleu lu · horloge en attente de réseau
class _Coches extends StatelessWidget {
  const _Coches({required this.etat});
  final int etat; // 0 attente, 1 envoyé, 2 distribué, 3 lu

  @override
  Widget build(BuildContext context) {
    final doux = context.c.texteDoux;
    return AnimatedSwitcher(
      duration: Mouvement.normal,
      transitionBuilder: (e, a) => ScaleTransition(scale: a, child: e),
      child: switch (etat) {
        0 => Icon(Icons.schedule_rounded, key: const ValueKey(0), size: 13, color: doux),
        1 => Icon(Icons.done_rounded, key: const ValueKey(1), size: 15, color: doux),
        2 => Icon(Icons.done_all_rounded, key: const ValueKey(2), size: 15, color: doux),
        _ => const Icon(Icons.done_all_rounded, key: ValueKey(3), size: 15, color: _bleuLu),
      },
    );
  }
}

class _Citation extends StatelessWidget {
  const _Citation({required this.message, required this.mien, required this.onTap});
  final Message message;
  final bool mien;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final m = Messagerie.instance;
    final nom = message.auteur == m.monUuid ? 'Vous' : m.nomDe(message.auteur);
    final teinte = message.auteur == m.monUuid ? Marque.accent : teinteNom(nom);
    return GestureDetector(
      onTap: onTap,
      child: Container(
        margin: const EdgeInsets.only(bottom: 4, top: 2),
        padding: const EdgeInsets.fromLTRB(8, 5, 8, 5),
        decoration: BoxDecoration(
          color: Colors.black.withValues(alpha: .05),
          borderRadius: BorderRadius.circular(8),
          border: Border(left: BorderSide(color: teinte, width: 4)),
        ),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(nom, style: TextStyle(color: teinte, fontWeight: FontWeight.w700, fontSize: 12.5)),
          Text(message.apercu, maxLines: 2, overflow: TextOverflow.ellipsis, style: context.t.bodySmall),
        ]),
      ),
    );
  }
}

class _Reactions extends StatelessWidget {
  const _Reactions({required this.reactions});
  final Map<String, String> reactions;

  @override
  Widget build(BuildContext context) {
    final compte = <String, int>{};
    for (final e in reactions.values) {
      compte[e] = (compte[e] ?? 0) + 1;
    }
    final mienne = reactions[Messagerie.instance.monUuid];
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: .4, end: 1),
      duration: Mouvement.normal,
      curve: Mouvement.ressort,
      builder: (_, v, e) => Transform.scale(scale: v, child: e),
      child: GestureDetector(
        onTap: () => feuille<void>(context, titre: 'Réactions', contenu: (c) => Column(children: [
          for (final e in reactions.entries)
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: Avatar(Messagerie.instance.nomDe(e.key), taille: 34),
              title: Text(e.key == Messagerie.instance.monUuid ? 'Vous' : Messagerie.instance.nomDe(e.key)),
              trailing: Text(e.value, style: const TextStyle(fontSize: 22)),
            ),
        ])),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
          decoration: BoxDecoration(
            color: context.c.surface,
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: mienne != null ? Marque.accent.withValues(alpha: .5) : context.c.filet),
            boxShadow: [BoxShadow(color: Colors.black.withValues(alpha: .08), blurRadius: 4)],
          ),
          child: Text(
            '${compte.keys.take(3).join()}${reactions.length > 1 ? ' ${reactions.length}' : ''}',
            style: const TextStyle(fontSize: 13),
          ),
        ),
      ),
    );
  }
}

/* ================================ Pièces ================================ */

class _Piece extends StatefulWidget {
  const _Piece({required this.piece, required this.mien, required this.charger, required this.contenu, required this.onOuvrir});
  final PieceJointe piece;
  final bool mien, charger;
  final Future<Uint8List> Function(PieceJointe) contenu;
  final VoidCallback onOuvrir;

  @override
  State<_Piece> createState() => _PieceState();
}

class _PieceState extends State<_Piece> {
  Future<Uint8List>? _image;

  @override
  void initState() {
    super.initState();
    if (widget.piece.genre == 'image' && widget.charger) _image = widget.contenu(widget.piece);
  }

  @override
  Widget build(BuildContext context) {
    final p = widget.piece;
    final c = context.c;
    switch (p.genre) {
      case 'appel':
        final statut = p.brut['statut'];
        final ok = statut == 'termine';
        final d = (p.duree ?? 0).toInt();
        return Padding(
          padding: const EdgeInsets.only(right: 60, top: 2, bottom: 4),
          child: Row(mainAxisSize: MainAxisSize.min, children: [
            CircleAvatar(radius: 16, backgroundColor: (ok ? c.ok : c.critique).withValues(alpha: .14),
                child: Icon(ok ? Icons.call_rounded : statut == 'refuse' ? Icons.call_end_rounded : Icons.phone_missed_rounded, size: 17, color: ok ? c.ok : c.critique)),
            const SizedBox(width: 10),
            Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(ok ? 'Appel vocal' : statut == 'refuse' ? 'Appel refusé' : 'Appel manqué', style: const TextStyle(fontWeight: FontWeight.w600)),
              if (ok && d > 0) Text(formatDuree(Duration(seconds: d)), style: context.t.bodySmall),
            ]),
          ]),
        );
      case 'audio':
        return _LecteurVocal(piece: p, mien: widget.mien, contenu: widget.contenu);
      case 'image':
        return Padding(
          padding: const EdgeInsets.only(bottom: 4),
          child: ClipRRect(
            borderRadius: BorderRadius.circular(14),
            child: GestureDetector(
              onTap: _image == null ? () => setState(() => _image = widget.contenu(p)) : widget.onOuvrir,
              child: SizedBox(
                width: 260,
                height: 200,
                child: _image == null
                    ? Container(color: c.surface2, child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
                        Icon(Icons.download_rounded, color: c.texteDoux),
                        const SizedBox(height: 4),
                        Text('Photo · toucher pour afficher', style: context.t.bodySmall),
                      ]))
                    : FutureBuilder<Uint8List>(
                        future: _image,
                        builder: (_, s) {
                          if (s.connectionState != ConnectionState.done) return const Squelette(hauteur: 200, largeur: 260, rayon: 0);
                          final o = s.data;
                          if (o == null || o.isEmpty) {
                            return Container(color: c.surface2, child: Center(child: Text('Photo indisponible', style: context.t.bodySmall)));
                          }
                          return Hero(tag: 'img-${p.chemin}', child: Image.memory(o, fit: BoxFit.cover, gaplessPlayback: true,
                              errorBuilder: (_, _, _) => Center(child: Icon(Icons.broken_image_outlined, color: c.texteDoux))));
                        },
                      ),
              ),
            ),
          ),
        );
      default:
        final ext = p.nomAffiche.contains('.') ? p.nomAffiche.split('.').last.toUpperCase() : 'FICHIER';
        final teinte = switch (ext) { 'PDF' => const Color(0xFFD9480F), 'XLS' || 'XLSX' || 'CSV' => const Color(0xFF2B8A3E), 'PPT' || 'PPTX' => const Color(0xFFE8590C), _ => const Color(0xFF1C7ED6) };
        return InkWell(
          onTap: widget.onOuvrir,
          borderRadius: BorderRadius.circular(12),
          child: Container(
            margin: const EdgeInsets.only(bottom: 4, top: 2),
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(color: Colors.black.withValues(alpha: .05), borderRadius: BorderRadius.circular(12)),
            child: Row(mainAxisSize: MainAxisSize.min, children: [
              Container(
                width: 40, height: 46,
                alignment: Alignment.center,
                decoration: BoxDecoration(color: teinte, borderRadius: BorderRadius.circular(6)),
                child: Text(ext.length > 4 ? ext.substring(0, 4) : ext, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 11)),
              ),
              const SizedBox(width: 10),
              Flexible(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(p.nomAffiche, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w600)),
                Text('${p.taille != null ? _taille(p.taille!) : ''}${p.chiffree ? ' · chiffré' : ''}', style: context.t.bodySmall),
              ])),
              const SizedBox(width: 8),
              Icon(p.typeReel == 'application/pdf' ? Icons.visibility_outlined : Icons.download_rounded, size: 20, color: c.texteDoux),
            ]),
          ),
        );
    }
  }
}

/// Lecteur de message vocal : lecture depuis la MÉMOIRE (le vocal déchiffré n'est jamais écrit sur le disque)
class _LecteurVocal extends StatefulWidget {
  const _LecteurVocal({required this.piece, required this.mien, required this.contenu});
  final PieceJointe piece;
  final bool mien;
  final Future<Uint8List> Function(PieceJointe) contenu;

  @override
  State<_LecteurVocal> createState() => _LecteurVocalState();
}

class _LecteurVocalState extends State<_LecteurVocal> {
  AudioPlayer? _lecteur;
  Duration _position = Duration.zero, _duree = Duration.zero;
  bool _lit = false, _charge = false;
  final _abonnements = <StreamSubscription<Object?>>[];

  @override
  void dispose() {
    for (final a in _abonnements) {
      a.cancel();
    }
    _lecteur?.dispose();
    super.dispose();
  }

  Future<void> _basculer() async {
    if (_lecteur == null) {
      setState(() => _charge = true);
      try {
        final o = await widget.contenu(widget.piece);
        if (o.isEmpty) throw StateError('vide');
        final l = AudioPlayer();
        _abonnements
          ..add(l.onPositionChanged.listen((p) { if (mounted) setState(() => _position = p); }))
          ..add(l.onDurationChanged.listen((d) { if (mounted) setState(() => _duree = d); }))
          ..add(l.onPlayerComplete.listen((_) { if (mounted) setState(() { _lit = false; _position = Duration.zero; }); }));
        _lecteur = l;
        await l.play(BytesSource(o, mimeType: widget.piece.typeReel));
        if (mounted) setState(() { _lit = true; _charge = false; });
      } catch (_) {
        if (mounted) {
          setState(() => _charge = false);
          message(context, 'Lecture impossible sur cet appareil.', erreur: true);
        }
      }
      return;
    }
    if (_lit) {
      await _lecteur!.pause();
    } else {
      await _lecteur!.resume();
    }
    if (mounted) setState(() => _lit = !_lit);
  }

  @override
  Widget build(BuildContext context) {
    final total = _duree > Duration.zero ? _duree : Duration(seconds: (widget.piece.duree ?? 0).toInt());
    final ratio = total.inMilliseconds == 0 ? 0.0 : (_position.inMilliseconds / total.inMilliseconds).clamp(0.0, 1.0);
    final graine = (widget.piece.chemin ?? '').codeUnits.fold<int>(7, (a, b) => (a * 31 + b) & 0xffff);
    return Padding(
      padding: const EdgeInsets.only(right: 52, bottom: 4),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        IconButton.filled(
          style: IconButton.styleFrom(backgroundColor: Marque.accent, foregroundColor: Colors.white),
          onPressed: _charge ? null : _basculer,
          icon: _charge
              ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
              : AnimatedSwitcher(duration: Mouvement.rapide, child: Icon(_lit ? Icons.pause_rounded : Icons.play_arrow_rounded, key: ValueKey(_lit))),
        ),
        const SizedBox(width: 8),
        Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          // Onde stylisée : les barres se colorent au fil de la lecture
          SizedBox(
            width: 150,
            height: 28,
            child: CustomPaint(painter: _Onde(graine: graine, ratio: ratio, actif: Marque.accent, inactif: context.c.filetFort)),
          ),
          Text(formatDuree(_lit || _position > Duration.zero ? _position : total), style: context.t.bodySmall),
        ]),
      ]),
    );
  }
}

class _Onde extends CustomPainter {
  _Onde({required this.graine, required this.ratio, required this.actif, required this.inactif});
  final int graine;
  final double ratio;
  final Color actif, inactif;

  @override
  void paint(Canvas canvas, Size size) {
    const n = 30;
    final pas = size.width / n;
    final r = math.Random(graine);
    for (var i = 0; i < n; i++) {
      final h = size.height * (.25 + r.nextDouble() * .75);
      final p = Paint()
        ..color = i / n <= ratio ? actif : inactif
        ..strokeWidth = pas * .55
        ..strokeCap = StrokeCap.round;
      final x = i * pas + pas / 2;
      canvas.drawLine(Offset(x, (size.height - h) / 2), Offset(x, (size.height + h) / 2), p);
    }
  }

  @override
  bool shouldRepaint(_Onde old) => old.ratio != ratio || old.actif != actif;
}

/// Barre d'enregistrement d'un message vocal : point rouge qui pulse, chrono, niveau du micro
class _BarreVocal extends StatefulWidget {
  const _BarreVocal({super.key, required this.debut, required this.niveau, required this.onAnnuler});
  final DateTime debut;
  final double niveau;
  final VoidCallback onAnnuler;

  @override
  State<_BarreVocal> createState() => _BarreVocalState();
}

class _BarreVocalState extends State<_BarreVocal> with SingleTickerProviderStateMixin {
  late final _pulse = AnimationController(vsync: this, duration: const Duration(milliseconds: 900))..repeat(reverse: true);

  @override
  void dispose() {
    _pulse.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final d = DateTime.now().difference(widget.debut);
    final reste = dureeMaxVocal - d;
    return Container(
      height: 46,
      padding: const EdgeInsets.symmetric(horizontal: 8),
      decoration: BoxDecoration(color: context.c.surface2, borderRadius: BorderRadius.circular(24)),
      child: Row(children: [
        IconButton(onPressed: widget.onAnnuler, icon: Icon(Icons.delete_outline_rounded, color: context.c.critique), tooltip: 'Annuler'),
        FadeTransition(opacity: Tween(begin: .3, end: 1.0).animate(_pulse), child: Icon(Icons.fiber_manual_record_rounded, color: context.c.critique, size: 14)),
        const SizedBox(width: 6),
        Text(formatDuree(d), style: const TextStyle(fontFeatures: [FontFeature.tabularFigures()], fontWeight: FontWeight.w600)),
        const SizedBox(width: 12),
        Expanded(
          child: ClipRRect(
            borderRadius: BorderRadius.circular(4),
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 120),
              alignment: Alignment.centerLeft,
              child: LinearProgressIndicator(value: widget.niveau, minHeight: 6, color: Marque.accent, backgroundColor: context.c.filet),
            ),
          ),
        ),
        const SizedBox(width: 8),
        if (reste < const Duration(seconds: 30)) Text('${reste.inSeconds} s', style: TextStyle(color: context.c.critique, fontSize: 12)),
      ]),
    );
  }
}

/* ================================ Petits éléments ================================ */

class _BanniereChiffrement extends StatelessWidget {
  const _BanniereChiffrement({required this.chiffre});
  final bool chiffre;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Container(
        constraints: const BoxConstraints(maxWidth: 460),
        margin: const EdgeInsets.symmetric(vertical: 10, horizontal: 16),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
        decoration: BoxDecoration(
          color: Theme.of(context).brightness == Brightness.dark ? const Color(0xFF3B3216) : const Color(0xFFFFF5CC),
          borderRadius: BorderRadius.circular(10),
        ),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          Icon(chiffre ? Icons.lock_rounded : Icons.lock_open_rounded, size: 14, color: const Color(0xFF8A6D00)),
          const SizedBox(width: 8),
          Flexible(child: Text(
            chiffre
                ? 'Les messages et les appels sont chiffrés de bout en bout. Personne en dehors de cette conversation, pas même le serveur, ne peut les lire ou les écouter.'
                : 'Un participant n\'a pas encore d\'appareil équipé : ses messages ne sont pas chiffrés de bout en bout.',
            textAlign: TextAlign.center,
            style: const TextStyle(fontSize: 12, color: Color(0xFF6B5500)),
          )),
        ]),
      ),
    );
  }
}

class _SeparateurDate extends StatelessWidget {
  const _SeparateurDate({required this.jour});
  final String jour;

  @override
  Widget build(BuildContext context) {
    final auj = aujourdhui();
    final hier = aujourdhui(DateTime.now().subtract(const Duration(days: 1)));
    final texte = jour == auj ? 'Aujourd\'hui' : jour == hier ? 'Hier' : dateLongue(jour);
    return Center(
      child: Container(
        margin: const EdgeInsets.symmetric(vertical: 10),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 5),
        decoration: BoxDecoration(
          color: context.c.surface,
          borderRadius: BorderRadius.circular(10),
          boxShadow: [BoxShadow(color: Colors.black.withValues(alpha: .05), blurRadius: 2)],
        ),
        child: Text(texte, style: context.t.labelMedium?.copyWith(color: context.c.texteDoux, fontWeight: FontWeight.w600)),
      ),
    );
  }
}

/// « … » animé : quelqu'un écrit
class _BulleSaisie extends StatefulWidget {
  const _BulleSaisie({this.nom});
  final String? nom;

  @override
  State<_BulleSaisie> createState() => _BulleSaisieState();
}

class _BulleSaisieState extends State<_BulleSaisie> with SingleTickerProviderStateMixin {
  late final _a = AnimationController(vsync: this, duration: const Duration(milliseconds: 1100))..repeat();

  @override
  void dispose() {
    _a.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Align(
      alignment: Alignment.centerLeft,
      child: Container(
        margin: const EdgeInsets.only(top: 8),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        decoration: BoxDecoration(color: context.c.surface, borderRadius: const BorderRadius.only(
          topLeft: Radius.circular(4), topRight: Radius.circular(18), bottomLeft: Radius.circular(18), bottomRight: Radius.circular(18))),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          if (widget.nom != null) Padding(padding: const EdgeInsets.only(right: 8), child: Text(widget.nom!, style: context.t.labelMedium)),
          AnimatedBuilder(
            animation: _a,
            builder: (_, _) => Row(children: [
              for (var i = 0; i < 3; i++)
                Transform.translate(
                  offset: Offset(0, -4 * math.max(0, math.sin((_a.value * 2 * math.pi) - i * .9))),
                  child: Container(
                    width: 7, height: 7,
                    margin: const EdgeInsets.symmetric(horizontal: 2),
                    decoration: BoxDecoration(color: context.c.texteDoux, shape: BoxShape.circle),
                  ),
                ),
            ]),
          ),
        ]),
      ),
    );
  }
}

/// Fond « plan d'architecte » : quadrillage fin, plus marqué toutes les 5 cases
class _FondPlan extends CustomPainter {
  _FondPlan(this.couleur);
  final Color couleur;

  @override
  void paint(Canvas canvas, Size size) {
    const pas = 24.0;
    final fin = Paint()..color = couleur.withValues(alpha: couleur.a * .45)..strokeWidth = .5;
    final fort = Paint()..color = couleur.withValues(alpha: couleur.a * .9)..strokeWidth = .8;
    for (var x = 0.0, i = 0; x < size.width; x += pas, i++) {
      canvas.drawLine(Offset(x, 0), Offset(x, size.height), i % 5 == 0 ? fort : fin);
    }
    for (var y = 0.0, i = 0; y < size.height; y += pas, i++) {
      canvas.drawLine(Offset(0, y), Offset(size.width, y), i % 5 == 0 ? fort : fin);
    }
  }

  @override
  bool shouldRepaint(_FondPlan old) => old.couleur != couleur;
}

/// Photo en plein écran : zoom, glisser, fond noir
class _VisionneuseImage extends StatelessWidget {
  const _VisionneuseImage({required this.octets, required this.titre, required this.cle});
  final Uint8List octets;
  final String titre, cle;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.black,
      appBar: AppBar(backgroundColor: Colors.black, foregroundColor: Colors.white, title: Text(titre, style: const TextStyle(color: Colors.white, fontSize: 16))),
      body: InteractiveViewer(
        maxScale: 6,
        child: Center(child: Hero(tag: 'img-$cle', child: Image.memory(octets, fit: BoxFit.contain))),
      ),
    );
  }
}

/// Pour les essais : aucun
@visibleForTesting
const conversationVersion = 1;
