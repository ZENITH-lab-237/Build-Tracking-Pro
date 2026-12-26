/// Petites animations réutilisables : apparition en cascade, compteur, jauge, squelette de chargement,
/// effet de pression. Toutes respectent le réglage « réduire les animations » du téléphone.
library;

import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import '../theme.dart';

/// Fait apparaître un élément (fondu + glissement vers le haut), avec un léger retard selon sa position
/// dans une liste : les cartes arrivent « en cascade ».
class Apparition extends StatefulWidget {
  const Apparition({super.key, required this.child, this.index = 0, this.decalage = 18, this.duree = Mouvement.lent});
  final Widget child;
  final int index;
  final double decalage;
  final Duration duree;

  @override
  State<Apparition> createState() => _ApparitionState();
}

class _ApparitionState extends State<Apparition> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(vsync: this, duration: widget.duree);
  late final Animation<double> _a = CurvedAnimation(parent: _c, curve: Mouvement.entree);

  @override
  void initState() {
    super.initState();
    final retard = Duration(milliseconds: math.min(widget.index, 12) * 45);
    Future.delayed(retard, () { if (mounted) _c.forward(); });
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (context.animationsReduites) return widget.child;
    return AnimatedBuilder(
      animation: _a,
      child: widget.child,
      builder: (_, enfant) => Opacity(
        opacity: _a.value,
        child: Transform.translate(offset: Offset(0, (1 - _a.value) * widget.decalage), child: enfant),
      ),
    );
  }
}

/// Nombre qui « compte » jusqu'à sa valeur (tableaux de bord)
class CompteurAnime extends StatelessWidget {
  const CompteurAnime({super.key, required this.valeur, required this.format, this.style, this.duree = const Duration(milliseconds: 900)});
  final double valeur;
  final String Function(double) format;
  final TextStyle? style;
  final Duration duree;

  @override
  Widget build(BuildContext context) {
    if (context.animationsReduites) return Text(format(valeur), style: style);
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: valeur),
      duration: duree,
      curve: Curves.easeOutQuart,
      builder: (_, v, _) => Text(format(v), style: style, maxLines: 1, overflow: TextOverflow.ellipsis),
    );
  }
}

/// Jauge horizontale animée. La couleur suit le niveau (orange puis rouge) sauf si [couleur] est donnée.
class JaugeAnimee extends StatelessWidget {
  const JaugeAnimee({super.key, required this.pourcent, this.couleur, this.hauteur = 8, this.repere});
  final double pourcent;
  final Color? couleur;
  final double hauteur;
  /// Repère vertical (ex. avancement physique, pour comparer au budget consommé)
  final double? repere;

  @override
  Widget build(BuildContext context) {
    final c = context.c;
    final teinte = couleur ?? (pourcent >= 100 ? c.critiqueJauge : pourcent >= 80 ? c.attentionJauge : c.neutreJauge);
    return LayoutBuilder(builder: (context, contraintes) {
      final l = contraintes.maxWidth;
      return SizedBox(
        height: hauteur + (repere != null ? 6 : 0),
        child: Stack(clipBehavior: Clip.none, alignment: Alignment.centerLeft, children: [
          Container(height: hauteur, decoration: BoxDecoration(color: c.piste, borderRadius: BorderRadius.circular(hauteur))),
          TweenAnimationBuilder<double>(
            tween: Tween(begin: 0, end: pourcent.clamp(0, 100) / 100),
            duration: context.animationsReduites ? Duration.zero : const Duration(milliseconds: 900),
            curve: Curves.easeOutCubic,
            builder: (_, v, _) => Container(
              width: l * v, height: hauteur,
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(hauteur),
                gradient: LinearGradient(colors: [teinte.withValues(alpha: .82), teinte]),
              ),
            ),
          ),
          if (repere != null)
            Positioned(
              left: (l * (repere!.clamp(0, 100) / 100) - 1).clamp(0, l - 2),
              child: Container(width: 2, height: hauteur + 6, decoration: BoxDecoration(color: c.texte, borderRadius: BorderRadius.circular(2))),
            ),
        ]),
      );
    });
  }
}

/// Anneau de progression animé (avancement d'un chantier)
class AnneauProgression extends StatelessWidget {
  const AnneauProgression({super.key, required this.pourcent, this.taille = 64, this.epaisseur = 7, this.couleur, this.centre});
  final double pourcent;
  final double taille, epaisseur;
  final Color? couleur;
  final Widget? centre;

  @override
  Widget build(BuildContext context) {
    final teinte = couleur ?? Theme.of(context).colorScheme.primary;
    return SizedBox.square(
      dimension: taille,
      child: TweenAnimationBuilder<double>(
        tween: Tween(begin: 0, end: pourcent.clamp(0, 100) / 100),
        duration: context.animationsReduites ? Duration.zero : const Duration(milliseconds: 1100),
        curve: Curves.easeOutCubic,
        builder: (_, v, _) => CustomPaint(
          painter: _Anneau(v, teinte, context.c.piste, epaisseur),
          child: Center(child: centre ?? Text('${(v * 100).round()} %', style: TextStyle(fontWeight: FontWeight.w800, fontSize: taille * .22))),
        ),
      ),
    );
  }
}

class _Anneau extends CustomPainter {
  _Anneau(this.v, this.couleur, this.piste, this.epaisseur);
  final double v, epaisseur;
  final Color couleur, piste;

  @override
  void paint(Canvas canvas, Size s) {
    final r = Rect.fromLTWH(epaisseur / 2, epaisseur / 2, s.width - epaisseur, s.height - epaisseur);
    final p = Paint()..style = PaintingStyle.stroke..strokeWidth = epaisseur..strokeCap = StrokeCap.round;
    canvas.drawArc(r, 0, math.pi * 2, false, p..color = piste);
    if (v > 0) {
      p.shader = SweepGradient(
        startAngle: -math.pi / 2, endAngle: math.pi * 1.5,
        colors: [couleur.withValues(alpha: .6), couleur],
        transform: const GradientRotation(-math.pi / 2),
      ).createShader(r);
      canvas.drawArc(r, -math.pi / 2, math.pi * 2 * v, false, p);
    }
  }

  @override
  bool shouldRepaint(_Anneau a) => a.v != v || a.couleur != couleur;
}

/// Bloc gris animé (reflet qui passe) affiché pendant un chargement
class Squelette extends StatefulWidget {
  const Squelette({super.key, this.hauteur = 16, this.largeur, this.rayon = 8});
  final double hauteur;
  final double? largeur;
  final double rayon;

  @override
  State<Squelette> createState() => _SqueletteState();
}

class _SqueletteState extends State<Squelette> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 1300))..repeat();

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = context.c;
    return AnimatedBuilder(
      animation: _c,
      builder: (_, _) => Container(
        height: widget.hauteur,
        width: widget.largeur,
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(widget.rayon),
          gradient: LinearGradient(
            begin: Alignment(-1.5 + _c.value * 3, 0), end: Alignment(-.5 + _c.value * 3, 0),
            colors: [c.piste, c.surface2, c.piste],
          ),
        ),
      ),
    );
  }
}

/// Réduit légèrement un élément quand on appuie dessus (retour tactile visuel).
/// Le geste est observé sans être « pris » (Listener) : un InkWell à l'intérieur reçoit toujours l'appui.
class Pression extends StatefulWidget {
  const Pression({super.key, required this.child, this.onTap, this.onLongPress, this.echelle = .97, this.actif = true});
  final Widget child;
  final VoidCallback? onTap;
  final VoidCallback? onLongPress;
  final double echelle;
  final bool actif;

  @override
  State<Pression> createState() => _PressionState();
}

class _PressionState extends State<Pression> {
  bool _appui = false;

  void _etat(bool v) {
    if (widget.actif && _appui != v && mounted) setState(() => _appui = v);
  }

  @override
  Widget build(BuildContext context) {
    Widget enfant = AnimatedScale(scale: _appui ? widget.echelle : 1, duration: Mouvement.rapide, curve: Curves.easeOut, child: widget.child);
    if (widget.onTap != null || widget.onLongPress != null) {
      enfant = GestureDetector(behavior: HitTestBehavior.opaque, onTap: widget.onTap, onLongPress: widget.onLongPress, child: enfant);
    }
    return Listener(
      onPointerDown: (_) => _etat(true),
      onPointerUp: (_) => _etat(false),
      onPointerCancel: (_) => _etat(false),
      child: enfant,
    );
  }
}

/// Coche animée (succès d'un enregistrement)
class CocheAnimee extends StatelessWidget {
  const CocheAnimee({super.key, this.taille = 72, this.couleur});
  final double taille;
  final Color? couleur;

  @override
  Widget build(BuildContext context) {
    final teinte = couleur ?? context.c.ok;
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: 1),
      duration: const Duration(milliseconds: 700),
      curve: Curves.easeOutCubic,
      builder: (_, v, _) => Transform.scale(
        scale: .6 + .4 * Curves.easeOutBack.transform(v.clamp(0, 1)),
        child: CustomPaint(size: Size.square(taille), painter: _Coche(v, teinte)),
      ),
    );
  }
}

class _Coche extends CustomPainter {
  _Coche(this.v, this.couleur);
  final double v;
  final Color couleur;

  @override
  void paint(Canvas canvas, Size s) {
    canvas.drawCircle(s.center(Offset.zero), s.width / 2, Paint()..color = couleur.withValues(alpha: .14 * v.clamp(0, 1)));
    final chemin = Path()
      ..moveTo(s.width * .28, s.height * .52)
      ..lineTo(s.width * .44, s.height * .67)
      ..lineTo(s.width * .73, s.height * .36);
    final m = chemin.computeMetrics().first;
    canvas.drawPath(m.extractPath(0, m.length * v),
        Paint()..color = couleur..style = PaintingStyle.stroke..strokeWidth = s.width * .085..strokeCap = StrokeCap.round..strokeJoin = StrokeJoin.round);
  }

  @override
  bool shouldRepaint(_Coche a) => a.v != v;
}
