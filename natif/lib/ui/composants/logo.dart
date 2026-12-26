/// Logo de Build Tracking Pro dessiné par l'application (aucune image) : trois bâtiments qui montent,
/// reliés par la courbe de suivi orange et ses jalons. Version ANIMÉE pour l'écran d'ouverture :
/// les bâtiments s'élèvent, puis la courbe se trace jusqu'à la cible.
library;


import 'package:material_ui/material_ui.dart';

import '../theme.dart';

class LogoBtp extends StatefulWidget {
  const LogoBtp({super.key, this.taille = 96, this.anime = true, this.boucle = false});
  final double taille;
  final bool anime;
  /// Rejoue l'animation en continu (attente d'une réponse du serveur)
  final bool boucle;

  @override
  State<LogoBtp> createState() => _LogoBtpState();
}

class _LogoBtpState extends State<LogoBtp> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 1600));

  @override
  void initState() {
    super.initState();
    if (!widget.anime) {
      _c.value = 1;
    } else if (widget.boucle) {
      _c.repeat(reverse: true);
    } else {
      _c.forward();
    }
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (context.animationsReduites) _c.value = 1;
    return AnimatedBuilder(
      animation: _c,
      builder: (_, _) => CustomPaint(size: Size.square(widget.taille), painter: _PeintreLogo(_c.value)),
    );
  }
}

class _PeintreLogo extends CustomPainter {
  _PeintreLogo(this.t);
  final double t;

  double _phase(double debut, double fin) => ((t - debut) / (fin - debut)).clamp(0.0, 1.0);

  @override
  void paint(Canvas canvas, Size s) {
    final k = s.width / 512;
    canvas.save();
    canvas.scale(k);
    // Fond arrondi en dégradé bleu nuit
    final fond = RRect.fromRectAndRadius(const Rect.fromLTWH(0, 0, 512, 512), const Radius.circular(116));
    canvas.drawRRect(fond, Paint()..shader = const LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight,
        colors: [Marque.encreClaire, Color(0xFF0B1424)]).createShader(const Rect.fromLTWH(0, 0, 512, 512)));
    canvas.drawRRect(fond.deflate(3), Paint()..style = PaintingStyle.stroke..strokeWidth = 6..color = Colors.white.withValues(alpha: .10));

    canvas.translate(256, 262);
    canvas.scale(1.1);
    canvas.translate(-256, -240);
    // Trois bâtiments qui montent l'un après l'autre
    void batiment(double x, double y, double h, double opacite, double debut) {
      final p = Curves.easeOutBack.transform(_phase(debut, debut + .32));
      final hh = h * p;
      canvas.drawRRect(RRect.fromRectAndRadius(Rect.fromLTWH(x, y + h - hh, 80, hh), const Radius.circular(10)),
          Paint()..color = Colors.white.withValues(alpha: opacite * _phase(debut, debut + .1)));
    }

    batiment(108, 272, 128, .42, 0);
    batiment(216, 206, 194, .68, .1);
    batiment(324, 136, 264, 1, .2);
    final fenetres = _phase(.45, .6);
    for (final y in [176.0, 226.0, 276.0, 326.0]) {
      canvas.drawRRect(RRect.fromRectAndRadius(Rect.fromLTWH(346, y, 36, 20), const Radius.circular(4)),
          Paint()..color = Marque.encre.withValues(alpha: .22 * fenetres));
    }
    canvas.drawRRect(RRect.fromRectAndRadius(Rect.fromLTWH(88, 392, 336 * _phase(0, .3), 18), const Radius.circular(9)),
        Paint()..color = Colors.white);

    // Courbe de suivi orange qui se trace, puis les jalons
    final courbe = Path()..moveTo(148, 222)..lineTo(256, 156)..lineTo(364, 84);
    final m = courbe.computeMetrics().first;
    final trace = _phase(.42, .85);
    canvas.drawPath(m.extractPath(0, m.length * trace), Paint()
      ..color = Marque.accent..style = PaintingStyle.stroke..strokeWidth = 24..strokeCap = StrokeCap.round..strokeJoin = StrokeJoin.round);
    void jalon(Offset o, double debut, {bool cible = false}) {
      final p = Curves.easeOutBack.transform(_phase(debut, debut + .15));
      if (p <= 0) return;
      canvas.drawCircle(o, 18 * p, Paint()..color = Marque.encre);
      canvas.drawCircle(o, 18 * p, Paint()..color = Marque.accent..style = PaintingStyle.stroke..strokeWidth = 12);
      if (cible) canvas.drawCircle(o, 7 * p, Paint()..color = Marque.accent);
    }

    jalon(const Offset(148, 222), .45);
    jalon(const Offset(256, 156), .62);
    jalon(const Offset(364, 84), .8, cible: true);
    // Halo de la cible atteinte
    final halo = _phase(.88, 1);
    if (halo > 0 && halo < 1) {
      canvas.drawCircle(const Offset(364, 84), 18 + 40 * halo, Paint()
        ..color = Marque.accent.withValues(alpha: .5 * (1 - halo))..style = PaintingStyle.stroke..strokeWidth = 6);
    }
    canvas.restore();
  }

  @override
  bool shouldRepaint(_PeintreLogo a) => a.t != t;
}

/// Nom de l'application à côté du symbole
class MarqueBtp extends StatelessWidget {
  const MarqueBtp({super.key, this.taille = 40, this.clair = false});
  final double taille;
  final bool clair;

  @override
  Widget build(BuildContext context) {
    final couleur = clair ? Colors.white : context.c.texte;
    return Row(mainAxisSize: MainAxisSize.min, children: [
      LogoBtp(taille: taille, anime: false),
      SizedBox(width: taille * .28),
      Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
        Text('Build Tracking', style: TextStyle(fontWeight: FontWeight.w800, fontSize: taille * .4, height: 1, color: couleur, letterSpacing: -.4)),
        Text('PRO', style: TextStyle(fontWeight: FontWeight.w800, fontSize: taille * .3, height: 1.15, color: Marque.accent, letterSpacing: 2.5)),
      ]),
    ]);
  }
}
