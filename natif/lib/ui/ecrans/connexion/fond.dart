/// Décor des écrans de connexion : bleu nuit, quadrillage de plan d'architecte qui dérive lentement,
/// halo orange ; la carte du formulaire flotte au centre (ou à droite sur grand écran).
library;

import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

import '../../composants/animations.dart';
import '../../composants/logo.dart';
import '../../theme.dart';

class FondConnexion extends StatefulWidget {
  const FondConnexion({super.key, required this.child, this.titre, this.sousTitre});
  final Widget child;
  final String? titre;
  final String? sousTitre;

  @override
  State<FondConnexion> createState() => _FondConnexionState();
}

class _FondConnexionState extends State<FondConnexion> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(vsync: this, duration: const Duration(seconds: 40))..repeat();

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final grand = MediaQuery.sizeOf(context).width >= 980;
    final carte = Apparition(
      decalage: 28,
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 440),
        child: DecoratedBox(
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(28),
            boxShadow: [BoxShadow(color: Colors.black.withValues(alpha: .35), blurRadius: 60, offset: const Offset(0, 24))],
          ),
          child: Material(
            color: context.c.surface,
            borderRadius: BorderRadius.circular(28),
            clipBehavior: Clip.antiAlias,
            child: Padding(
            padding: const EdgeInsets.fromLTRB(28, 30, 28, 26),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
              if (!grand) ...[const Center(child: LogoBtp(taille: 64)), const SizedBox(height: 18)],
              if (widget.titre != null) Text(widget.titre!, textAlign: grand ? TextAlign.start : TextAlign.center, style: context.t.headlineSmall?.copyWith(fontWeight: FontWeight.w800)),
              if (widget.sousTitre != null) ...[
                const SizedBox(height: 6),
                Text(widget.sousTitre!, textAlign: grand ? TextAlign.start : TextAlign.center, style: context.t.bodyMedium?.copyWith(color: context.c.texteDoux)),
              ],
              const SizedBox(height: 22),
              widget.child,
            ]),
            ),
          ),
        ),
      ),
    );
    return Scaffold(
      backgroundColor: Marque.encre,
      body: Stack(children: [
        Positioned.fill(child: AnimatedBuilder(
          animation: _c,
          builder: (_, _) => CustomPaint(painter: _Plan(context.animationsReduites ? 0 : _c.value)),
        )),
        SafeArea(
          child: Center(
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(20),
              child: grand
                  ? ConstrainedBox(
                      constraints: const BoxConstraints(maxWidth: 1080),
                      child: Row(children: [
                        const Expanded(child: _Presentation()),
                        const SizedBox(width: 48),
                        Flexible(child: carte),
                      ]),
                    )
                  : carte,
            ),
          ),
        ),
      ]),
    );
  }
}

class _Presentation extends StatelessWidget {
  const _Presentation();

  @override
  Widget build(BuildContext context) {
    const blanc = TextStyle(color: Colors.white);
    return Apparition(
      decalage: 24,
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        const LogoBtp(taille: 96),
        const SizedBox(height: 28),
        Text('Vos chantiers,\nsous contrôle.', style: blanc.copyWith(fontSize: 44, fontWeight: FontWeight.w800, height: 1.08, letterSpacing: -1)),
        const SizedBox(height: 16),
        Text('Budgets, achats, stock, rapports et équipes au même endroit — même sans réseau.',
            style: blanc.copyWith(fontSize: 17, color: Colors.white70, height: 1.45)),
        const SizedBox(height: 28),
        for (final (i, (icone, texte)) in const [
          (Icons.lock_outline_rounded, 'Données chiffrées sur l\'appareil (AES-256)'),
          (Icons.wifi_off_rounded, 'Fonctionne hors ligne, synchronise dès que possible'),
          (Icons.verified_user_outlined, 'Chacun ne voit que ce que son poste permet'),
        ].indexed)
          Apparition(
            index: i + 2,
            child: Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: Row(children: [
                Container(
                  padding: const EdgeInsets.all(8),
                  decoration: BoxDecoration(color: Colors.white.withValues(alpha: .08), borderRadius: BorderRadius.circular(10)),
                  child: Icon(icone, color: Marque.accentVif, size: 20),
                ),
                const SizedBox(width: 12),
                Expanded(child: Text(texte, style: const TextStyle(color: Colors.white, fontSize: 15))),
              ]),
            ),
          ),
      ]),
    );
  }
}

class _Plan extends CustomPainter {
  _Plan(this.t);
  final double t;

  @override
  void paint(Canvas canvas, Size s) {
    final fond = Rect.fromLTWH(0, 0, s.width, s.height);
    canvas.drawRect(fond, Paint()..shader = const LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight,
        colors: [Color(0xFF13243B), Marque.encre, Color(0xFF0A1322)]).createShader(fond));
    // Halo orange qui respire
    final r = math.max(s.width, s.height) * .55;
    final centre = Offset(s.width * (.82 + .04 * math.sin(t * math.pi * 2)), s.height * (.12 + .05 * math.cos(t * math.pi * 2)));
    canvas.drawCircle(centre, r, Paint()..shader = RadialGradient(colors: [Marque.accent.withValues(alpha: .20), Marque.accent.withValues(alpha: 0)])
        .createShader(Rect.fromCircle(center: centre, radius: r)));
    final c2 = Offset(s.width * .1, s.height * .95);
    canvas.drawCircle(c2, r * .7, Paint()..shader = RadialGradient(colors: [const Color(0xFF3D5A80).withValues(alpha: .25), Colors.transparent])
        .createShader(Rect.fromCircle(center: c2, radius: r * .7)));
    // Quadrillage de plan (deux niveaux) qui dérive en diagonale
    const pas = 44.0;
    final dx = (t * pas * 4) % pas;
    final fin = Paint()..color = Colors.white.withValues(alpha: .035)..strokeWidth = 1;
    final fort = Paint()..color = Colors.white.withValues(alpha: .06)..strokeWidth = 1;
    var i = 0;
    for (double x = -pas + dx; x < s.width + pas; x += pas, i++) {
      canvas.drawLine(Offset(x, 0), Offset(x, s.height), i % 4 == 0 ? fort : fin);
    }
    i = 0;
    for (double y = -pas + dx; y < s.height + pas; y += pas, i++) {
      canvas.drawLine(Offset(0, y), Offset(s.width, y), i % 4 == 0 ? fort : fin);
    }
  }

  @override
  bool shouldRepaint(_Plan a) => a.t != t;
}
