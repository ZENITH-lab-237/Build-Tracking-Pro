/// Messagerie (js/views/messagerie.js) : liste des conversations façon WhatsApp — recherche, filtres
/// (toutes, non lues, groupes, directes), aperçu du dernier message, ✓✓, « écrit… », présence, badges animés.
/// Grand écran (Windows) : liste à gauche + conversation à droite. Téléphone : liste, puis /messagerie/<id>.
/// « Nouveau » : seulement les personnes autorisées par les règles de communication (les autres, grisées,
/// avec la raison) — le serveur vérifie les mêmes règles.
library;

import 'dart:async';

import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../donnees/messagerie.dart';
import '../../../outils/format.dart';
import '../../../services/session.dart';
import '../../composants/animations.dart';
import '../../composants/elements.dart';
import '../../theme.dart';
import 'conversation.dart';

class EcranMessagerie extends StatefulWidget {
  const EcranMessagerie({super.key, this.id, this.nouveau = false});
  final String? id;
  final bool nouveau;

  @override
  State<EcranMessagerie> createState() => _EcranMessagerieState();
}

class _EcranMessagerieState extends State<EcranMessagerie> {
  final _m = Messagerie.instance;
  // Dernière liste connue : affichée tout de suite quand on passe d'une conversation à l'autre (pas de clignement)
  static List<Conversation>? _derniere;
  List<Conversation>? _liste = _derniere;
  String? _erreur;
  String _filtre = 'toutes', _q = '';
  Timer? _regroupe;
  final _dejaVus = <String, DateTime?>{};

  @override
  void initState() {
    super.initState();
    _m.addListener(_surChangement);
    _demarrer();
  }

  @override
  void dispose() {
    _m.removeListener(_surChangement);
    _regroupe?.cancel();
    super.dispose();
  }

  Future<void> _demarrer() async {
    await _m.demarrer();
    await _charger();
    if (widget.nouveau && mounted) unawaited(_nouveau());
  }

  void _surChangement() {
    _regroupe?.cancel();
    _regroupe = Timer(const Duration(milliseconds: 300), _charger);
  }

  Future<void> _charger() async {
    if (!_m.disponible) {
      if (mounted) setState(() => _erreur = 'hors_ligne');
      return;
    }
    try {
      final l = await _m.conversations();
      _derniere = l;
      if (mounted) setState(() { _liste = l; _erreur = null; });
    } on ErreurMessagerie catch (e) {
      if (mounted) setState(() => _erreur = e.message);
    } catch (_) {
      if (mounted) setState(() => _erreur = _liste == null ? 'Messagerie indisponible (réseau ?)' : null);
    }
  }

  List<Conversation> get _filtrees {
    final q = _q.trim().toLowerCase();
    return [
      for (final c in _liste ?? const <Conversation>[])
        if ((c.groupe || c.dernier != null || c.id == widget.id) &&
            (switch (_filtre) { 'non_lues' => c.nonLus > 0, 'groupes' => c.groupe, 'directes' => !c.groupe, _ => true }) &&
            (q.isEmpty || titreConversation(c).toLowerCase().contains(q) || (c.dernier?.apercu.toLowerCase().contains(q) ?? false)))
          c,
    ];
  }

  void _ouvrir(Conversation c) => context.go('/messagerie/${Uri.encodeComponent(c.id)}');

  Future<void> _nouveau() async {
    final d = _m.destinataires();
    final choisi = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      showDragHandle: true,
      constraints: const BoxConstraints(maxWidth: 640),
      builder: (c) => _ChoixDestinataire(permis: d.permis, refuses: d.refuses),
    );
    if (choisi == null || !mounted) return;
    try {
      final id = await _m.ouvrirDirecte(choisi);
      await _charger();
      if (mounted) context.go('/messagerie/${Uri.encodeComponent(id)}');
    } on ErreurMessagerie catch (e) {
      if (mounted) message(context, e.message, erreur: true);
    } catch (_) {
      if (mounted) message(context, 'Ouverture impossible (réseau ?)', erreur: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final large = context.large;
    final liste = _panneauListe(large);
    if (!large) return widget.id == null ? liste : FilConversation(key: ValueKey(widget.id), id: widget.id!);
    return Scaffold(
      body: Row(children: [
        SizedBox(width: 400, child: liste),
        VerticalDivider(width: 1, color: context.c.filet),
        Expanded(
          child: AnimatedSwitcher(
            duration: Mouvement.normal,
            switchInCurve: Mouvement.entree,
            child: widget.id == null
                ? const _Accueil(key: ValueKey('accueil'))
                : FilConversation(key: ValueKey(widget.id), id: widget.id!, retour: false),
          ),
        ),
      ]),
    );
  }

  Widget _panneauListe(bool large) {
    final l = _filtrees;
    final nonLues = (_liste ?? const []).where((c) => c.nonLus > 0).length;
    return Scaffold(
      appBar: AppBar(
        automaticallyImplyLeading: false,
        title: const Text('Messagerie'),
        actions: [
          if (large) IconButton(onPressed: _m.disponible ? _nouveau : null, tooltip: 'Nouveau message', icon: const Icon(Icons.edit_square)),
        ],
      ),
      floatingActionButton: large || !_m.disponible
          ? null
          : FloatingActionButton(onPressed: _nouveau, tooltip: 'Nouveau message', child: const Icon(Icons.add_comment_rounded)),
      body: Column(children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 4, 12, 6),
          child: TextField(
            onChanged: (v) => setState(() => _q = v),
            decoration: InputDecoration(
              hintText: 'Rechercher',
              prefixIcon: const Icon(Icons.search_rounded),
              isDense: true,
              filled: true,
              fillColor: context.c.surface2,
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(24), borderSide: BorderSide.none),
            ),
          ),
        ),
        SizedBox(
          height: 40,
          child: ListView(scrollDirection: Axis.horizontal, padding: const EdgeInsets.symmetric(horizontal: 12), children: [
            for (final (cle, libelle) in [('toutes', 'Toutes'), ('non_lues', nonLues > 0 ? 'Non lues  $nonLues' : 'Non lues'), ('groupes', 'Groupes'), ('directes', 'Directes')])
              Padding(
                padding: const EdgeInsets.only(right: 8),
                child: ChoiceChip(selected: _filtre == cle, onSelected: (_) => setState(() => _filtre = cle), label: Text(libelle), showCheckmark: false),
              ),
          ]),
        ),
        _ligneEtat(),
        Expanded(child: _corpsListe(l)),
      ]),
    );
  }

  Widget _ligneEtat() {
    final en = _m.disponible;
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 4, 16, 4),
      child: Row(children: [
        Icon(en ? Icons.lock_rounded : Icons.cloud_off_rounded, size: 13, color: en ? context.c.ok : context.c.attention),
        const SizedBox(width: 6),
        Expanded(child: Text(
          en ? 'Chiffré de bout en bout · temps réel' : 'Hors ligne : la messagerie demande le serveur',
          style: context.t.bodySmall?.copyWith(color: context.c.texteDoux),
        )),
      ]),
    );
  }

  Widget _corpsListe(List<Conversation> l) {
    if (_erreur == 'hors_ligne') {
      return const EtatVide(icone: Icons.cloud_off_rounded, titre: 'Serveur non connecté',
          texte: 'La messagerie chiffrée passe par le serveur de l\'entreprise. Connectez-vous à Internet puis rouvrez cet écran.');
    }
    if (_liste == null && _erreur == null) return const ChargementListe(lignes: 7);
    if (_erreur != null && _liste == null) return EtatVide(icone: Icons.error_outline_rounded, titre: _erreur!);
    if (l.isEmpty) {
      return EtatVide(
        icone: Icons.forum_outlined,
        titre: _q.isNotEmpty || _filtre != 'toutes' ? 'Aucun résultat' : 'Aucune conversation',
        texte: _q.isNotEmpty || _filtre != 'toutes' ? null : 'Touchez « Nouveau » pour écrire à un collègue.',
      );
    }
    return RefreshIndicator(
      onRefresh: _charger,
      child: ListView.builder(
        padding: const EdgeInsets.only(bottom: 90),
        itemCount: l.length,
        itemBuilder: (_, i) {
          final c = l[i];
          final date = c.dernier?.envoyeLe;
          final change = _dejaVus.containsKey(c.id) && _dejaVus[c.id] != date;
          _dejaVus[c.id] = date;
          return Apparition(
            key: ValueKey('${c.id}-${change ? date : ''}'),
            index: change ? 0 : i.clamp(0, 12),
            decalage: change ? 0 : 14,
            child: _TuileConversation(conversation: c, active: c.id == widget.id, onTap: () => _ouvrir(c), maj: change),
          );
        },
      ),
    );
  }
}

class _TuileConversation extends StatelessWidget {
  const _TuileConversation({required this.conversation, required this.active, required this.onTap, required this.maj});
  final Conversation conversation;
  final bool active, maj;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final m = Messagerie.instance;
    final c = conversation;
    final d = c.dernier;
    final autre = autreDe(c);
    final ecrivent = m.enTrainDEcrire(c.id);
    final mien = d != null && d.auteur == m.monUuid;
    final nonLu = c.nonLus > 0;
    final quand = d == null ? '' : aujourdhui(d.envoyeLe) == aujourdhui() ? heure(d.envoyeLe.toIso8601String()) : dateFr(d.envoyeLe.toIso8601String());
    final prefixe = d != null && c.groupe && !mien ? '${m.nomDe(d.auteur).split(' ').first} : ' : '';
    final autres = c.participants.where((u) => u != m.monUuid).toList();
    final coches = !mien || d.supprimePourTous
        ? null
        : d.enAttente
            ? Icons.schedule_rounded
            : autres.isNotEmpty && autres.every(d.lectures.containsKey)
                ? Icons.done_all_rounded
                : autres.isNotEmpty && autres.every(d.recus.contains)
                    ? Icons.done_all_rounded
                    : Icons.done_rounded;
    final lu = mien && autres.isNotEmpty && autres.every(d.lectures.containsKey);
    return Material(
      color: active ? context.c.accentDoux : Colors.transparent,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(14, 10, 14, 10),
          child: Row(children: [
            Hero(
              tag: 'avatar-${c.id}',
              child: c.groupe
                  ? CircleAvatar(radius: 25, backgroundColor: context.c.accentDoux, child: Icon(iconeGroupe(c), color: Marque.accent))
                  : Avatar(titreConversation(c), taille: 50, enLigne: m.estEnLigne(autre ?? '')),
            ),
            const SizedBox(width: 14),
            Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                Expanded(child: Text(titreConversation(c), maxLines: 1, overflow: TextOverflow.ellipsis,
                    style: context.t.titleSmall?.copyWith(fontWeight: nonLu ? FontWeight.w800 : FontWeight.w600))),
                const SizedBox(width: 8),
                Text(quand, style: context.t.bodySmall?.copyWith(color: nonLu ? context.c.ok : context.c.texteDoux, fontWeight: nonLu ? FontWeight.w700 : null)),
              ]),
              const SizedBox(height: 3),
              Row(children: [
                if (ecrivent.isEmpty && coches != null)
                  Padding(padding: const EdgeInsets.only(right: 4), child: Icon(coches, size: 16, color: lu ? const Color(0xFF34B7F1) : context.c.texteDoux)),
                if (ecrivent.isEmpty && d?.chiffre == true && d?.illisible == null)
                  Padding(padding: const EdgeInsets.only(right: 3), child: Icon(Icons.lock_rounded, size: 11, color: context.c.texteDoux)),
                Expanded(
                  child: AnimatedSwitcher(
                    duration: Mouvement.rapide,
                    layoutBuilder: (actuel, anciens) => Stack(alignment: Alignment.centerLeft, children: [...anciens, ?actuel]),
                    child: ecrivent.isNotEmpty
                        ? Text(c.groupe ? '${m.nomDe(ecrivent.first).split(' ').first} écrit…' : 'écrit…', key: const ValueKey('ecrit'),
                            style: context.t.bodyMedium?.copyWith(color: context.c.ok, fontWeight: FontWeight.w600))
                        : Text(d == null ? (c.groupe ? '${c.brut['sous_titre'] ?? 'Groupe'} · ${c.participants.length} membres' : 'Aucun message') : '$prefixe${d.apercu}',
                            key: ValueKey(d?.id ?? 'vide'),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: context.t.bodyMedium?.copyWith(
                              color: nonLu ? context.c.texte : context.c.texteDoux,
                              fontWeight: nonLu ? FontWeight.w600 : null,
                              fontStyle: d != null && (d.supprimePourTous || d.illisible != null) ? FontStyle.italic : null,
                            )),
                  ),
                ),
                AnimatedScale(
                  scale: nonLu ? 1 : 0,
                  duration: Mouvement.normal,
                  curve: Mouvement.ressort,
                  child: Container(
                    margin: const EdgeInsets.only(left: 8),
                    padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                    constraints: const BoxConstraints(minWidth: 22),
                    decoration: BoxDecoration(color: context.c.ok, borderRadius: BorderRadius.circular(11)),
                    child: Text('${c.nonLus}', textAlign: TextAlign.center, style: const TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.w700)),
                  ),
                ),
              ]),
            ])),
          ]),
        ),
      ),
    );
  }
}

/// Choix du destinataire d'un nouveau message (règles de communication appliquées)
class _ChoixDestinataire extends StatefulWidget {
  const _ChoixDestinataire({required this.permis, required this.refuses});
  final List<Map<String, dynamic>> permis;
  final List<(Map<String, dynamic>, String)> refuses;

  @override
  State<_ChoixDestinataire> createState() => _ChoixDestinataireState();
}

class _ChoixDestinataireState extends State<_ChoixDestinataire> {
  String _q = '';

  bool _garde(Map p) {
    final q = _q.trim().toLowerCase();
    return q.isEmpty || '${p['nom']} ${p['fonction'] ?? ''}'.toLowerCase().contains(q);
  }

  @override
  Widget build(BuildContext context) {
    final permis = widget.permis.where(_garde).toList();
    final refuses = widget.refuses.where((r) => _garde(r.$1)).toList();
    final m = Messagerie.instance;
    return DraggableScrollableSheet(
      expand: false,
      initialChildSize: .85,
      maxChildSize: .95,
      builder: (c, defil) => Column(children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 8),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('Nouveau message', style: c.t.titleLarge),
            const SizedBox(height: 10),
            TextField(autofocus: false, onChanged: (v) => setState(() => _q = v),
                decoration: const InputDecoration(hintText: 'Rechercher un collègue', prefixIcon: Icon(Icons.search_rounded), isDense: true)),
          ]),
        ),
        Expanded(
          child: ListView(controller: defil, children: [
            for (final (i, p) in permis.indexed)
              Apparition(
                index: i.clamp(0, 10),
                decalage: 10,
                child: ListTile(
                  leading: Avatar('${p['nom']}', taille: 42, enLigne: m.estEnLigne('${p['user_id']}')),
                  title: Text('${p['nom']}'),
                  subtitle: Text(Session.posteDe(p)),
                  onTap: () => Navigator.pop(c, '${p['user_id']}'),
                ),
              ),
            if (refuses.isNotEmpty) ...[
              Padding(
                padding: const EdgeInsets.fromLTRB(20, 16, 20, 4),
                child: Text('Hors de vos règles de communication', style: c.t.labelLarge?.copyWith(color: c.c.texteDoux)),
              ),
              for (final (p, raison) in refuses)
                Opacity(
                  opacity: .55,
                  child: ListTile(
                    leading: Avatar('${p['nom']}', taille: 42),
                    title: Text('${p['nom']}'),
                    subtitle: Text(raison.isEmpty ? Session.posteDe(p) : raison),
                    trailing: const Icon(Icons.lock_outline_rounded, size: 18),
                  ),
                ),
            ],
            if (permis.isEmpty && refuses.isEmpty) const EtatVide(icone: Icons.person_search_outlined, titre: 'Personne trouvée'),
          ]),
        ),
      ]),
    );
  }
}

class _Accueil extends StatelessWidget {
  const _Accueil({super.key});

  @override
  Widget build(BuildContext context) {
    return ColoredBox(
      color: context.c.fond,
      child: Center(
        child: Apparition(
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            Container(
              width: 96, height: 96,
              decoration: BoxDecoration(shape: BoxShape.circle, color: context.c.accentDoux),
              child: const Icon(Icons.forum_rounded, size: 46, color: Marque.accent),
            ),
            const SizedBox(height: 18),
            Text(Session.instance.entreprise?.sigle ?? 'Messagerie', style: context.t.headlineSmall?.copyWith(fontWeight: FontWeight.w800)),
            const SizedBox(height: 6),
            Text('Choisissez une conversation ou écrivez à un collègue.', style: context.t.bodyMedium?.copyWith(color: context.c.texteDoux)),
            const SizedBox(height: 18),
            Row(mainAxisSize: MainAxisSize.min, children: [
              Icon(Icons.lock_rounded, size: 14, color: context.c.texteDoux),
              const SizedBox(width: 6),
              Text('Messages et appels chiffrés de bout en bout', style: context.t.bodySmall),
            ]),
          ]),
        ),
      ),
    );
  }
}
