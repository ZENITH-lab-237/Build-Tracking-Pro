/// Écran de l'assistant IA (js/assistant.js) : la BOULE DE PARTICULES (briques en haut, eau au milieu, sable en
/// bas ; chaque bande tourne à sa vitesse sans se mélanger), les options adaptées au rôle, et la discussion.
/// Les réponses sont mises en forme de façon SÛRE (texte simple : gras, listes, paragraphes ; aucun lien actif,
/// aucune image distante). L'IA ne fait que lire : elle ne modifie jamais rien.
library;

import 'dart:math' as math;

import 'package:flutter/scheduler.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../../../donnees/assistant.dart';
import '../../../donnees/droits.g.dart';
import '../../../services/session.dart';
import '../../composants/animations.dart';
import '../../composants/elements.dart';
import '../../composants/page.dart';
import '../../theme.dart';

/* ------------------------------------------------------------------------------------------------ */
/* La boule de particules                                                                            */
/* ------------------------------------------------------------------------------------------------ */

enum _Matiere { brique, eau, sable }

const _couleurs = {
  _Matiere.brique: [Color(0xFFB5452B), Color(0xFFC4553A), Color(0xFF9C3A24), Color(0xFFD0643F)],
  _Matiere.eau: [Color(0xFF2F86C9), Color(0xFF5FB3E6), Color(0xFF1F6FAE), Color(0xFF8FD0F2)],
  _Matiere.sable: [Color(0xFFD8B98A), Color(0xFFC9A56F), Color(0xFFE6CF9F), Color(0xFFB8945E)],
};
const _vitesses = {_Matiere.brique: .55, _Matiere.eau: -.8, _Matiere.sable: .35};

class _Grain {
  _Grain(this.y, this.r, this.angle, this.matiere, this.couleur, this.phase);
  final double y, r, angle, phase;
  final _Matiere matiere;
  final Color couleur;
}

/// Grains répartis régulièrement sur une sphère (spirale de Fibonacci), rangés par bande
List<_Grain> _creerGrains([int n = 170]) {
  final hasard = math.Random(7);
  final orOr = math.pi * (3 - math.sqrt(5));
  return [
    for (var i = 0; i < n; i++)
      if (((1 - i / (n - 1) * 2) - .34).abs() >= .05 && ((1 - i / (n - 1) * 2) + .34).abs() >= .05)
        () {
          final y = 1 - i / (n - 1) * 2;
          final m = y > .34 ? _Matiere.brique : y < -.34 ? _Matiere.sable : _Matiere.eau;
          return _Grain(y, math.sqrt(1 - y * y), i * orOr, m, _couleurs[m]![i % 4], hasard.nextDouble() * math.pi * 2);
        }(),
  ];
}

final _grains = _creerGrains();

class _PeintreBoule extends CustomPainter {
  _PeintreBoule(this.t) : super();
  final double t;

  @override
  void paint(Canvas canvas, Size size) {
    final taille = size.shortestSide;
    final c = Offset(size.width / 2, size.height / 2);
    final rayon = taille * .4 * (1 + math.sin(t * 1.6) * .015); // léger « souffle »
    // Fond : sphère marine (comme le bouton de la version web)
    canvas.drawCircle(c, taille / 2, Paint()
      ..shader = RadialGradient(center: const Alignment(-.3, -.4), colors: const [Color(0xFF22324D), Marque.encre], stops: const [0, .7])
          .createShader(Rect.fromCircle(center: c, radius: taille / 2)));
    canvas.drawCircle(c, rayon * 1.25, Paint()
      ..shader = RadialGradient(colors: [Colors.white.withValues(alpha: .10), Colors.white.withValues(alpha: 0)], stops: const [.16, 1])
          .createShader(Rect.fromCircle(center: c, radius: rayon * 1.25)));
    const inclinaison = .32; // la boule est un peu penchée vers la personne
    final points = [
      for (final g in _grains)
        () {
          final a = g.angle + t * _vitesses[g.matiere]!;
          final x = math.cos(a) * g.r, z0 = math.sin(a) * g.r;
          final y = g.y * math.cos(inclinaison) - z0 * math.sin(inclinaison);
          final z = g.y * math.sin(inclinaison) + z0 * math.cos(inclinaison);
          return (g, c.dx + x * rayon, c.dy - y * rayon, z);
        }(),
    ]..sort((p, q) => p.$4.compareTo(q.$4)); // du fond vers l'avant
    final pinceau = Paint()..isAntiAlias = true;
    for (final (g, x, y, z) in points) {
      final prof = (z + 1) / 2; // 0 = derrière, 1 = devant
      final e = (.55 + prof * .75) * (taille / 64);
      var alpha = .28 + prof * .72;
      switch (g.matiere) {
        case _Matiere.brique: // petite brique avec un joint clair
          final l = 3.4 * e, h = 2 * e;
          canvas.drawRect(Rect.fromLTWH(x - l / 2, y - h / 2, l, h), pinceau..color = g.couleur.withValues(alpha: alpha));
          canvas.drawRect(Rect.fromLTWH(x - l / 2, y - h / 2, l, .45 * e), pinceau..color = const Color(0xFFFFEBDC).withValues(alpha: .35 * alpha));
        case _Matiere.eau: // goutte qui scintille
          alpha *= .75 + math.sin(t * 3 + g.phase) * .25;
          canvas.drawCircle(Offset(x, y), 1.6 * e, pinceau..color = g.couleur.withValues(alpha: alpha.clamp(0, 1)));
        case _Matiere.sable: // grain avec un tout petit tremblement
          canvas.drawCircle(Offset(x + math.sin(t * 5 + g.phase) * .25 * e, y), 1.05 * e, pinceau..color = g.couleur.withValues(alpha: alpha));
      }
    }
  }

  @override
  bool shouldRepaint(_PeintreBoule ancien) => ancien.t != t;
}

/// La boule animée ; [active] = l'IA réfléchit (rotation plus rapide). Immobile si « moins d'animations ».
class BouleIa extends StatefulWidget {
  const BouleIa({super.key, this.taille = 64, this.active = false});
  final double taille;
  final bool active;
  @override
  State<BouleIa> createState() => _BouleIaState();
}

class _BouleIaState extends State<BouleIa> with SingleTickerProviderStateMixin {
  late final Ticker _ticker;
  double _t = 0;
  Duration _avant = Duration.zero;

  @override
  void initState() {
    super.initState();
    _ticker = createTicker((ecoule) {
      final dt = (ecoule - _avant).inMicroseconds / 1e6;
      _avant = ecoule;
      setState(() => _t += dt * (widget.active ? 2.6 : 1));
    });
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (context.animationsReduites) {
      _ticker.stop();
    } else if (!_ticker.isActive) {
      _avant = Duration.zero;
      _ticker.start();
    }
  }

  @override
  void dispose() {
    _ticker.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => RepaintBoundary(
        child: Container(
          width: widget.taille,
          height: widget.taille,
          decoration: BoxDecoration(shape: BoxShape.circle, boxShadow: [
            BoxShadow(color: Marque.encre.withValues(alpha: .35), blurRadius: widget.taille * .35, offset: Offset(0, widget.taille * .12)),
          ]),
          child: CustomPaint(painter: _PeintreBoule(_t)),
        ),
      );
}

/* ------------------------------------------------------------------------------------------------ */
/* Mise en forme SÛRE des réponses                                                                   */
/* ------------------------------------------------------------------------------------------------ */

final _reListe = RegExp(r'^\s*([-•*]|\d+[.)])\s+');

List<InlineSpan> _gras(String t, TextStyle base) {
  final morceaux = <InlineSpan>[];
  var i = 0;
  for (final m in RegExp(r'\*\*([^*]+)\*\*').allMatches(t)) {
    if (m.start > i) morceaux.add(TextSpan(text: t.substring(i, m.start)));
    morceaux.add(TextSpan(text: m.group(1), style: const TextStyle(fontWeight: FontWeight.w700)));
    i = m.end;
  }
  if (i < t.length) morceaux.add(TextSpan(text: t.substring(i)));
  return morceaux;
}

class TexteIa extends StatelessWidget {
  const TexteIa(this.texte, {super.key, this.style});
  final String texte;
  final TextStyle? style;

  @override
  Widget build(BuildContext context) {
    final base = style ?? DefaultTextStyle.of(context).style;
    final propre = texte.replaceAllMapped(RegExp(r'^#{1,6}\s*(.+)$', multiLine: true), (m) => '**${m[1]}**');
    final blocs = propre.split(RegExp(r'\n{2,}')).where((b) => b.trim().isNotEmpty).toList();
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      for (final (i, b) in blocs.indexed)
        Padding(
          padding: EdgeInsets.only(top: i == 0 ? 0 : 8),
          child: () {
            final lignes = b.split('\n');
            if (lignes.every(_reListe.hasMatch)) {
              return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                for (final l in lignes)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 3),
                    child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Padding(padding: const EdgeInsets.only(top: 7, right: 8), child: Container(width: 5, height: 5, decoration: BoxDecoration(color: base.color, shape: BoxShape.circle))),
                      Expanded(child: Text.rich(TextSpan(style: base, children: _gras(l.replaceFirst(_reListe, ''), base)))),
                    ]),
                  ),
              ]);
            }
            return Text.rich(TextSpan(style: base, children: _gras(lignes.join('\n'), base)));
          }(),
        ),
    ]);
  }
}

/* ------------------------------------------------------------------------------------------------ */
/* L'écran                                                                                           */
/* ------------------------------------------------------------------------------------------------ */

class EcranAssistant extends StatefulWidget {
  const EcranAssistant({super.key});
  @override
  State<EcranAssistant> createState() => _EcranAssistantState();
}

class _EcranAssistantState extends State<EcranAssistant> {
  final _saisie = TextEditingController();
  final _focus = FocusNode();
  final _defil = ScrollController();
  Assistant get _ia => Assistant.instance;

  @override
  void initState() {
    super.initState();
    _ia.verifierCompte();
    _ia.addListener(_versLeBas);
    final u = Session.instance.utilisateur;
    if (u != null && Assistant.technique(u)) _ia.mode = 'support';
  }

  @override
  void dispose() {
    _ia.removeListener(_versLeBas);
    _saisie.dispose();
    _focus.dispose();
    _defil.dispose();
    super.dispose();
  }

  void _versLeBas() => WidgetsBinding.instance.addPostFrameCallback((_) {
        if (_defil.hasClients) _defil.animateTo(_defil.position.maxScrollExtent, duration: Mouvement.normal, curve: Mouvement.entree);
      });

  void _envoyer() {
    final q = _saisie.text;
    if (q.trim().isEmpty || _ia.enCours) return;
    _saisie.clear();
    _ia.envoyer(q);
  }

  void _option(OptionIa o) {
    _ia.mode = o.mode;
    if (o.question != null) {
      _ia.envoyer(o.question!, modeChoisi: o.mode);
    } else {
      setState(() {});
      _focus.requestFocus();
    }
  }

  @override
  Widget build(BuildContext context) {
    final u = Session.instance.utilisateur ?? const {};
    final tech = Assistant.technique(u);
    return ListenableBuilder(
      listenable: _ia,
      builder: (context, _) {
        final fil = _ia.fil;
        return PageBtp(
          titre: 'Assistant IA',
          sousTitre: _ia.mode == 'support' ? 'Aide à l\'utilisation' : 'Vos données · selon votre rôle',
          actions: [
            if (fil.isNotEmpty)
              IconButton(onPressed: _ia.oublier, tooltip: 'Nouvelle conversation', icon: const Icon(Icons.restart_alt_rounded)),
          ],
          corps: Column(children: [
            Expanded(
              child: AnimatedSwitcher(
                duration: Mouvement.lent,
                switchInCurve: Mouvement.entree,
                child: fil.isEmpty
                    ? _Accueil(key: const ValueKey('accueil'), nom: '${u['nom'] ?? ''}'.split(' ').first, role: roles[u['role']]?.libelle ?? '', technique: tech,
                        options: _ia.options(), choisir: _option)
                    : ListView.builder(
                        key: const ValueKey('fil'),
                        controller: _defil,
                        padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
                        itemCount: fil.length + (_ia.enCours ? 1 : 0),
                        itemBuilder: (c, i) => Center(
                          child: ConstrainedBox(
                            constraints: const BoxConstraints(maxWidth: 820),
                            child: i == fil.length ? const _Reflexion() : Apparition(child: _Bulle(m: fil[i])),
                          ),
                        ),
                      ),
              ),
            ),
            if (fil.isNotEmpty && !_ia.enCours)
              SizedBox(
                height: 46,
                child: ListView(scrollDirection: Axis.horizontal, padding: const EdgeInsets.symmetric(horizontal: 16), children: [
                  for (final o in _ia.options().where((o) => o.question != null))
                    Padding(padding: const EdgeInsets.only(right: 8), child: ActionChip(avatar: Icon(o.icone, size: 18), label: Text(o.texte), onPressed: () => _option(o))),
                ]),
              ),
            _Saisie(
              controleur: _saisie,
              focus: _focus,
              enCours: _ia.enCours,
              envoyer: _envoyer,
              mode: tech ? null : _ia.mode,
              changerMode: (m) => setState(() => _ia.mode = m),
              note: 'Réponses de l\'IA : à vérifier. L\'assistant ne modifie jamais rien.'
                  '${_ia.resteAujourdhui != null ? ' ${_ia.resteAujourdhui} question(s) restante(s) aujourd\'hui.' : ''}',
            ),
          ]),
        );
      },
    );
  }
}

class _Accueil extends StatelessWidget {
  const _Accueil({super.key, required this.nom, required this.role, required this.technique, required this.options, required this.choisir});
  final String nom, role;
  final bool technique;
  final List<OptionIa> options;
  final void Function(OptionIa) choisir;

  @override
  Widget build(BuildContext context) {
    return SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(20, 28, 20, 20),
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 640),
          child: Column(children: [
            const Apparition(child: BouleIa(taille: 132)),
            const SizedBox(height: 22),
            Apparition(index: 1, child: Text('Bonjour${nom.isEmpty ? '' : ' $nom'} !', style: context.t.headlineSmall?.copyWith(fontWeight: FontWeight.w800))),
            const SizedBox(height: 8),
            Apparition(index: 2, child: Text.rich(
              TextSpan(children: [
                TextSpan(text: 'Posez votre question sur l\'application${technique ? '' : ' ou sur vos chantiers'}. Je réponds selon votre rôle ('),
                TextSpan(text: role, style: const TextStyle(fontWeight: FontWeight.w700)),
                const TextSpan(text: ') et je n\'ai accès qu\'à ce que votre compte peut voir.'),
              ]),
              textAlign: TextAlign.center,
              style: context.t.bodyMedium?.copyWith(color: context.c.texteDoux),
            )),
            const SizedBox(height: 24),
            for (final (i, o) in options.indexed)
              Apparition(
                index: 3 + i,
                child: Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: Carte(
                    onTap: () => choisir(o),
                    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
                    child: Row(children: [
                      Container(
                        width: 40, height: 40,
                        decoration: BoxDecoration(color: context.c.accentDoux, borderRadius: BorderRadius.circular(12)),
                        child: Icon(o.icone, color: Theme.of(context).colorScheme.primary),
                      ),
                      const SizedBox(width: 14),
                      Expanded(child: Text(o.texte, style: const TextStyle(fontWeight: FontWeight.w600))),
                      Icon(o.question == null ? Icons.edit_outlined : Icons.arrow_forward_rounded, color: context.c.texteDoux, size: 20),
                    ]),
                  ),
                ),
              ),
          ]),
        ),
      ),
    );
  }
}

class _Bulle extends StatelessWidget {
  const _Bulle({required this.m});
  final MessageIa m;

  @override
  Widget build(BuildContext context) {
    final c = context.c;
    final fond = m.deMoi ? Theme.of(context).colorScheme.primary : m.erreur ? c.critique.withValues(alpha: .12) : c.surface;
    final texte = m.deMoi ? Colors.white : m.erreur ? c.critique : c.texte;
    final bulle = GestureDetector(
      onLongPress: () {
        Clipboard.setData(ClipboardData(text: m.texte));
        HapticFeedback.selectionClick();
        message(context, 'Texte copié');
      },
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        decoration: BoxDecoration(
          color: fond,
          border: m.deMoi ? null : Border.all(color: m.erreur ? c.critique.withValues(alpha: .3) : c.filet),
          borderRadius: BorderRadius.only(
            topLeft: const Radius.circular(18), topRight: const Radius.circular(18),
            bottomLeft: Radius.circular(m.deMoi ? 18 : 4), bottomRight: Radius.circular(m.deMoi ? 4 : 18),
          ),
        ),
        child: m.deMoi ? Text(m.texte, style: TextStyle(color: texte, height: 1.4)) : TexteIa(m.texte, style: TextStyle(color: texte, height: 1.45, fontSize: 14.5)),
      ),
    );
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Row(mainAxisAlignment: m.deMoi ? MainAxisAlignment.end : MainAxisAlignment.start, crossAxisAlignment: CrossAxisAlignment.end, children: [
        if (!m.deMoi) ...[const BouleIa(taille: 30), const SizedBox(width: 8)],
        Flexible(child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 640), child: bulle)),
        if (m.deMoi) const SizedBox(width: 6),
      ]),
    );
  }
}

/// « L'assistant réfléchit… » : petite boule qui tourne vite et trois points qui ondulent
class _Reflexion extends StatefulWidget {
  const _Reflexion();
  @override
  State<_Reflexion> createState() => _ReflexionState();
}

class _ReflexionState extends State<_Reflexion> with SingleTickerProviderStateMixin {
  late final _a = AnimationController(vsync: this, duration: const Duration(milliseconds: 1100))..repeat();

  @override
  void dispose() {
    _a.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Row(children: [
        const BouleIa(taille: 30, active: true),
        const SizedBox(width: 8),
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
          decoration: BoxDecoration(color: context.c.surface, border: Border.all(color: context.c.filet), borderRadius: BorderRadius.circular(18)),
          child: Row(mainAxisSize: MainAxisSize.min, children: [
            Text('L\'assistant réfléchit', style: TextStyle(color: context.c.texteDoux)),
            const SizedBox(width: 6),
            AnimatedBuilder(
              animation: _a,
              builder: (_, _) => Row(children: [
                for (var i = 0; i < 3; i++)
                  Transform.translate(
                    offset: Offset(0, context.animationsReduites ? 0 : -3 * math.max(0, math.sin((_a.value - i * .16) * 2 * math.pi))),
                    child: Container(width: 5, height: 5, margin: const EdgeInsets.symmetric(horizontal: 1.5),
                        decoration: BoxDecoration(color: context.c.texteDoux, shape: BoxShape.circle)),
                  ),
              ]),
            ),
          ]),
        ),
      ]),
    );
  }
}

class _Saisie extends StatelessWidget {
  const _Saisie({required this.controleur, required this.focus, required this.enCours, required this.envoyer, required this.mode, required this.changerMode, required this.note});
  final TextEditingController controleur;
  final FocusNode focus;
  final bool enCours;
  final VoidCallback envoyer;
  final String? mode;
  final void Function(String) changerMode;
  final String note;

  @override
  Widget build(BuildContext context) {
    final bureau = !const [TargetPlatform.android, TargetPlatform.iOS].contains(Theme.of(context).platform);
    return Container(
      decoration: BoxDecoration(color: context.c.surface, border: Border(top: BorderSide(color: context.c.filet))),
      padding: const EdgeInsets.fromLTRB(12, 10, 12, 8),
      child: SafeArea(
        top: false,
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 820),
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              if (mode != null)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: SegmentedButton<String>(
                    showSelectedIcon: false,
                    segments: const [
                      ButtonSegment(value: 'donnees', icon: Icon(Icons.insights_rounded, size: 18), label: Text('Vos données')),
                      ButtonSegment(value: 'support', icon: Icon(Icons.help_outline_rounded, size: 18), label: Text('Aide')),
                    ],
                    selected: {mode!},
                    onSelectionChanged: (s) => changerMode(s.first),
                  ),
                ),
              Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
                Expanded(
                  child: CallbackShortcuts(
                    bindings: {if (bureau) const SingleActivator(LogicalKeyboardKey.enter): envoyer},
                    child: TextField(
                      controller: controleur,
                      focusNode: focus,
                      minLines: 1,
                      maxLines: 5,
                      maxLength: 1000,
                      textInputAction: bureau ? TextInputAction.newline : TextInputAction.send,
                      onSubmitted: (_) => envoyer(),
                      decoration: const InputDecoration(hintText: 'Votre question…', counterText: ''),
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                ListenableBuilder(
                  listenable: controleur,
                  builder: (_, _) => AnimatedScale(
                    scale: controleur.text.trim().isEmpty ? .85 : 1,
                    duration: Mouvement.rapide,
                    curve: Mouvement.ressort,
                    child: IconButton.filled(
                      onPressed: enCours || controleur.text.trim().isEmpty ? null : envoyer,
                      tooltip: 'Envoyer',
                      icon: const Icon(Icons.send_rounded),
                    ),
                  ),
                ),
              ]),
              const SizedBox(height: 6),
              Text(note, textAlign: TextAlign.center, style: context.t.bodySmall),
            ]),
          ),
        ),
      ),
    );
  }
}
