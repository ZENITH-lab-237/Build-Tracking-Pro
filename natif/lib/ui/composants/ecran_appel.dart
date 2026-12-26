/// Écran d'appel vocal, par-dessus l'application (comme WhatsApp) : avatar avec ondes animées, état,
/// chrono, boutons Décrocher / Refuser / Micro / Haut-parleur / Raccrocher. Sur ordinateur : carte centrée.
library;

import 'dart:math' as math;

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../../donnees/appels.dart';
import '../theme.dart';
import 'elements.dart';

class CoucheAppel extends StatelessWidget {
  const CoucheAppel({super.key, required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: Appels.instance,
      builder: (context, _) {
        final a = Appels.instance.appel;
        return Stack(children: [
          child,
          Positioned.fill(
            child: IgnorePointer(
              ignoring: a == null,
              child: AnimatedSwitcher(
                duration: Mouvement.normal,
                transitionBuilder: (e, anim) => FadeTransition(
                  opacity: anim,
                  child: ScaleTransition(scale: Tween(begin: .96, end: 1.0).animate(CurvedAnimation(parent: anim, curve: Mouvement.entree)), child: e),
                ),
                child: a == null ? const SizedBox.shrink() : _EcranAppel(key: ValueKey(a.id), appel: a),
              ),
            ),
          ),
        ]);
      },
    );
  }
}

class _EcranAppel extends StatefulWidget {
  const _EcranAppel({super.key, required this.appel});
  final Appel appel;

  @override
  State<_EcranAppel> createState() => _EcranAppelState();
}

class _EcranAppelState extends State<_EcranAppel> with SingleTickerProviderStateMixin {
  late final _ondes = AnimationController(vsync: this, duration: const Duration(milliseconds: 2400))..repeat();

  @override
  void dispose() {
    _ondes.dispose();
    super.dispose();
  }

  String get _etat {
    final a = widget.appel;
    return switch (a.etat) {
      EtatAppel.sortant => 'Appel en cours…',
      EtatAppel.entrant => 'Appel vocal entrant',
      EtatAppel.connexion => 'Connexion…',
      EtatAppel.reconnexion => 'Réseau faible, reconnexion…',
      EtatAppel.enLigne => formatDuree(a.duree),
      EtatAppel.fin => a.messageFin,
    };
  }

  @override
  Widget build(BuildContext context) {
    final a = widget.appel;
    final ap = Appels.instance;
    final large = context.large;
    final sonne = a.etat == EtatAppel.entrant || a.etat == EtatAppel.sortant;
    final carte = Container(
      width: large ? 400 : double.infinity,
      height: large ? 560 : double.infinity,
      decoration: BoxDecoration(
        borderRadius: large ? BorderRadius.circular(28) : null,
        gradient: const LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [Marque.encreClaire, Marque.encre]),
        boxShadow: large ? [BoxShadow(color: Colors.black.withValues(alpha: .4), blurRadius: 40)] : null,
      ),
      child: SafeArea(
        child: Column(children: [
          const SizedBox(height: 28),
          Row(mainAxisAlignment: MainAxisAlignment.center, children: [
            const Icon(Icons.lock_rounded, size: 12, color: Colors.white54),
            const SizedBox(width: 6),
            Text('Chiffré de bout en bout', style: TextStyle(color: Colors.white.withValues(alpha: .55), fontSize: 12)),
          ]),
          const Spacer(),
          SizedBox(
            width: 220,
            height: 220,
            child: Stack(alignment: Alignment.center, children: [
              // Ondes qui s'éloignent pendant que ça sonne
              if (sonne || a.etat == EtatAppel.connexion)
                for (var i = 0; i < 3; i++)
                  AnimatedBuilder(
                    animation: _ondes,
                    builder: (_, _) {
                      final t = (_ondes.value + i / 3) % 1;
                      return Container(
                        width: 120 + 100 * t,
                        height: 120 + 100 * t,
                        decoration: BoxDecoration(shape: BoxShape.circle, border: Border.all(color: Marque.accent.withValues(alpha: (1 - t) * .55), width: 2)),
                      );
                    },
                  ),
              Avatar(a.autreNom, taille: 116),
            ]),
          ),
          const SizedBox(height: 18),
          Text(a.autreNom, textAlign: TextAlign.center, style: const TextStyle(color: Colors.white, fontSize: 26, fontWeight: FontWeight.w800)),
          if (a.autrePoste.isNotEmpty) ...[
            const SizedBox(height: 4),
            Text(a.autrePoste, textAlign: TextAlign.center, style: const TextStyle(color: Colors.white60)),
          ],
          const SizedBox(height: 14),
          AnimatedSwitcher(
            duration: Mouvement.rapide,
            child: Text(_etat, key: ValueKey(_etat == formatDuree(a.duree) ? 'chrono' : _etat),
                style: TextStyle(color: Colors.white.withValues(alpha: .85), fontSize: 16, fontFeatures: const [FontFeature.tabularFigures()])),
          ),
          const Spacer(),
          Padding(
            padding: const EdgeInsets.fromLTRB(28, 0, 28, 44),
            child: AnimatedSwitcher(
              duration: Mouvement.normal,
              child: switch (a.etat) {
                EtatAppel.fin => const SizedBox(height: 76),
                EtatAppel.entrant => Row(key: const ValueKey('entrant'), mainAxisAlignment: MainAxisAlignment.spaceEvenly, children: [
                    _Bouton(icone: Icons.call_end_rounded, couleur: const Color(0xFFE03131), libelle: 'Refuser', onTap: ap.refuser),
                    _BoutonDecrocher(onTap: () { HapticFeedback.mediumImpact(); ap.accepter(); }),
                  ]),
                _ => Row(key: const ValueKey('en_cours'), mainAxisAlignment: MainAxisAlignment.spaceEvenly, children: [
                    if (a.etat != EtatAppel.sortant)
                      _Bouton(icone: a.muet ? Icons.mic_off_rounded : Icons.mic_rounded, couleur: a.muet ? Colors.white : Colors.white24,
                          teinteIcone: a.muet ? Marque.encre : Colors.white, libelle: a.muet ? 'Micro coupé' : 'Micro', onTap: ap.basculerMuet),
                    _Bouton(icone: Icons.call_end_rounded, couleur: const Color(0xFFE03131), libelle: 'Raccrocher', onTap: ap.raccrocher),
                    if (a.etat != EtatAppel.sortant && Theme.of(context).platform == TargetPlatform.android)
                      _Bouton(icone: Icons.volume_up_rounded, couleur: a.hautParleur ? Colors.white : Colors.white24,
                          teinteIcone: a.hautParleur ? Marque.encre : Colors.white, libelle: 'Haut-parleur', onTap: ap.basculerHautParleur),
                  ]),
              },
            ),
          ),
        ]),
      ),
    );
    return Material(
      color: large ? Colors.black.withValues(alpha: .55) : Marque.encre,
      child: large ? Center(child: carte) : carte,
    );
  }
}

class _Bouton extends StatelessWidget {
  const _Bouton({required this.icone, required this.couleur, required this.libelle, required this.onTap, this.teinteIcone = Colors.white});
  final IconData icone;
  final Color couleur, teinteIcone;
  final String libelle;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Column(mainAxisSize: MainAxisSize.min, children: [
      Material(
        color: couleur,
        shape: const CircleBorder(),
        child: InkWell(
          customBorder: const CircleBorder(),
          onTap: onTap,
          child: SizedBox(width: 66, height: 66, child: Icon(icone, color: teinteIcone, size: 30)),
        ),
      ),
      const SizedBox(height: 8),
      Text(libelle, style: const TextStyle(color: Colors.white70, fontSize: 12)),
    ]);
  }
}

/// Bouton vert qui « respire » pour décrocher
class _BoutonDecrocher extends StatefulWidget {
  const _BoutonDecrocher({required this.onTap});
  final VoidCallback onTap;

  @override
  State<_BoutonDecrocher> createState() => _BoutonDecrocherState();
}

class _BoutonDecrocherState extends State<_BoutonDecrocher> with SingleTickerProviderStateMixin {
  late final _a = AnimationController(vsync: this, duration: const Duration(milliseconds: 900))..repeat(reverse: true);

  @override
  void dispose() {
    _a.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: _a,
      builder: (_, enfant) => Transform.translate(
        offset: Offset(0, -6 * Curves.easeInOut.transform(_a.value)),
        child: Transform.rotate(angle: math.sin(_a.value * math.pi * 2) * .12, child: enfant),
      ),
      child: _Bouton(icone: Icons.call_rounded, couleur: const Color(0xFF2F9E44), libelle: 'Décrocher', onTap: widget.onTap),
    );
  }
}
