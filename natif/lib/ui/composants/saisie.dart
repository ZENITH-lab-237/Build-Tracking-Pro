/// Saisies spéciales : mot de passe avec jauge de solidité, code à 6 chiffres, clavier de PIN,
/// effet « secousse » en cas d'erreur.
library;

import 'dart:math' as math;

import 'package:btp_noyau/btp_noyau.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';

import '../theme.dart';

/// Secoue son contenu quand [declencheur] change (code faux, PIN faux)
class Secousse extends StatefulWidget {
  const Secousse({super.key, required this.declencheur, required this.child});
  final int declencheur;
  final Widget child;

  @override
  State<Secousse> createState() => _SecousseState();
}

class _SecousseState extends State<Secousse> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 480));

  @override
  void didUpdateWidget(Secousse ancien) {
    super.didUpdateWidget(ancien);
    if (ancien.declencheur != widget.declencheur) {
      HapticFeedback.mediumImpact();
      _c.forward(from: 0);
    }
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: _c,
      child: widget.child,
      builder: (_, e) => Transform.translate(offset: Offset(math.sin(_c.value * math.pi * 6) * 10 * (1 - _c.value), 0), child: e),
    );
  }
}

/// Champ mot de passe (œil pour afficher, pas de suggestions ni de correction automatique)
class ChampMotDePasse extends StatefulWidget {
  const ChampMotDePasse({super.key, required this.controleur, this.libelle = 'Mot de passe', this.onSubmitted, this.jauge = false, this.autofocus = false, this.nouveau = false});
  final TextEditingController controleur;
  final String libelle;
  final ValueChanged<String>? onSubmitted;
  /// Affiche la jauge de solidité (choix d'un nouveau mot de passe)
  final bool jauge;
  final bool autofocus;
  final bool nouveau;

  @override
  State<ChampMotDePasse> createState() => _ChampMotDePasseState();
}

class _ChampMotDePasseState extends State<ChampMotDePasse> {
  bool _visible = false;

  @override
  Widget build(BuildContext context) {
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      TextField(
        controller: widget.controleur,
        obscureText: !_visible,
        autofocus: widget.autofocus,
        enableSuggestions: false,
        autocorrect: false,
        enableIMEPersonalizedLearning: false,
        keyboardType: TextInputType.visiblePassword,
        autofillHints: [widget.nouveau ? AutofillHints.newPassword : AutofillHints.password],
        textInputAction: TextInputAction.done,
        onSubmitted: widget.onSubmitted,
        onChanged: widget.jauge ? (_) => setState(() {}) : null,
        decoration: InputDecoration(
          labelText: widget.libelle,
          prefixIcon: const Icon(Icons.lock_outline_rounded),
          suffixIcon: IconButton(
            tooltip: _visible ? 'Masquer' : 'Afficher',
            icon: AnimatedSwitcher(duration: Mouvement.rapide, child: Icon(_visible ? Icons.visibility_off_outlined : Icons.visibility_outlined, key: ValueKey(_visible))),
            onPressed: () => setState(() => _visible = !_visible),
          ),
        ),
      ),
      if (widget.jauge) _JaugeSolidite(widget.controleur.text),
    ]);
  }
}

class _JaugeSolidite extends StatelessWidget {
  const _JaugeSolidite(this.mdp);
  final String mdp;

  @override
  Widget build(BuildContext context) {
    final c = context.c;
    final probleme = mdp.isEmpty ? '' : Noyau.instance.soliditeMotDePasse(mdp);
    var points = 0;
    if (mdp.length >= 10) points++;
    if (RegExp(r'[a-z]').hasMatch(mdp) && RegExp(r'[A-Z]').hasMatch(mdp)) points++;
    if (RegExp(r'\d').hasMatch(mdp)) points++;
    if (RegExp(r'[^A-Za-z0-9]').hasMatch(mdp)) points++;
    if (mdp.length >= 14 && probleme.isEmpty) points++;
    final couleurs = [c.critique, c.critique, c.attention, c.attention, c.ok, c.ok];
    final mots = ['Trop faible', 'Trop faible', 'Faible', 'Moyen', 'Solide', 'Très solide'];
    return AnimatedSize(
      duration: Mouvement.normal,
      child: mdp.isEmpty
          ? const SizedBox(width: double.infinity)
          : Padding(
              padding: const EdgeInsets.only(top: 10),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  for (var i = 0; i < 5; i++)
                    Expanded(child: AnimatedContainer(
                      duration: Mouvement.normal,
                      height: 5,
                      margin: EdgeInsets.only(right: i < 4 ? 4 : 0),
                      decoration: BoxDecoration(color: i < points ? couleurs[points] : c.piste, borderRadius: BorderRadius.circular(3)),
                    )),
                ]),
                const SizedBox(height: 6),
                Text(probleme.isEmpty ? mots[points] : probleme, style: context.t.bodySmall?.copyWith(color: probleme.isEmpty ? couleurs[points] : c.texteDoux)),
              ]),
            ),
    );
  }
}

/// Code à 6 chiffres en cases séparées (double authentification)
class CodeSixChiffres extends StatefulWidget {
  const CodeSixChiffres({super.key, required this.onComplet, this.autofocus = true});
  final ValueChanged<String> onComplet;
  final bool autofocus;

  @override
  State<CodeSixChiffres> createState() => CodeSixChiffresState();
}

class CodeSixChiffresState extends State<CodeSixChiffres> {
  final _ctrl = TextEditingController();
  final _focus = FocusNode();

  void vider() {
    _ctrl.clear();
    setState(() {});
    _focus.requestFocus();
  }

  @override
  void dispose() {
    _ctrl.dispose();
    _focus.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = context.c;
    final accent = Theme.of(context).colorScheme.primary;
    final texte = _ctrl.text;
    return Stack(alignment: Alignment.center, children: [
      Opacity(
        opacity: 0,
        child: TextField(
          controller: _ctrl,
          focusNode: _focus,
          autofocus: widget.autofocus,
          keyboardType: TextInputType.number,
          autofillHints: const [AutofillHints.oneTimeCode],
          inputFormatters: [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(6)],
          onChanged: (v) {
            setState(() {});
            if (v.length == 6) widget.onComplet(v);
          },
        ),
      ),
      GestureDetector(
        onTap: () => _focus.requestFocus(),
        child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [
          for (var i = 0; i < 6; i++) ...[
            if (i == 3) const SizedBox(width: 12),
            AnimatedContainer(
              duration: Mouvement.rapide,
              width: 46, height: 56,
              margin: const EdgeInsets.symmetric(horizontal: 3),
              alignment: Alignment.center,
              decoration: BoxDecoration(
                color: c.surface2,
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: i == texte.length && _focus.hasFocus ? accent : i < texte.length ? c.filetFort : c.filet, width: i == texte.length ? 2 : 1),
              ),
              child: AnimatedSwitcher(
                duration: Mouvement.rapide,
                transitionBuilder: (e, a) => ScaleTransition(scale: a, child: e),
                child: Text(i < texte.length ? texte[i] : '', key: ValueKey('$i${i < texte.length ? texte[i] : ''}'),
                    style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w700, fontFeatures: [FontFeature.tabularFigures()])),
              ),
            ),
          ],
        ]),
      ),
    ]);
  }
}

/// Clavier numérique du PIN (points animés + touches rondes) ; aucune saisie système, rien n'est retenu
class ClavierPin extends StatefulWidget {
  const ClavierPin({super.key, required this.onValider, this.longueurMin = 4, this.longueurMax = 6, this.surBiometrie});
  final ValueChanged<String> onValider;
  final int longueurMin, longueurMax;
  final VoidCallback? surBiometrie;

  @override
  State<ClavierPin> createState() => ClavierPinState();
}

class ClavierPinState extends State<ClavierPin> {
  String _pin = '';

  void vider() => setState(() => _pin = '');

  void _touche(String t) {
    HapticFeedback.selectionClick();
    setState(() {
      if (t == '<') {
        if (_pin.isNotEmpty) _pin = _pin.substring(0, _pin.length - 1);
      } else if (_pin.length < widget.longueurMax) {
        _pin += t;
      }
    });
    if (_pin.length == widget.longueurMax) widget.onValider(_pin);
  }

  @override
  Widget build(BuildContext context) {
    final c = context.c;
    final accent = Theme.of(context).colorScheme.primary;
    Widget touche(String t, {Widget? contenu, VoidCallback? action}) => Padding(
          padding: const EdgeInsets.all(7),
          child: Material(
            color: t.isEmpty ? Colors.transparent : c.surface2,
            shape: const CircleBorder(),
            child: InkWell(
              customBorder: const CircleBorder(),
              onTap: t.isEmpty && action == null ? null : (action ?? () => _touche(t)),
              child: SizedBox.square(dimension: 68, child: Center(child: contenu ?? Text(t, style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w600)))),
            ),
          ),
        );
    return Column(mainAxisSize: MainAxisSize.min, children: [
      Row(mainAxisAlignment: MainAxisAlignment.center, children: [
        for (var i = 0; i < widget.longueurMax; i++)
          AnimatedContainer(
            duration: Mouvement.rapide,
            curve: Curves.easeOutBack,
            margin: const EdgeInsets.symmetric(horizontal: 7),
            width: i < _pin.length ? 16 : 12, height: i < _pin.length ? 16 : 12,
            decoration: BoxDecoration(shape: BoxShape.circle, color: i < _pin.length ? accent : Colors.transparent,
                border: Border.all(color: i < _pin.length ? accent : c.filetFort, width: 2)),
          ),
      ]),
      const SizedBox(height: 22),
      for (final ligne in const [['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9']])
        Row(mainAxisSize: MainAxisSize.min, children: [for (final t in ligne) touche(t)]),
      Row(mainAxisSize: MainAxisSize.min, children: [
        _pin.length >= widget.longueurMin
            ? touche('ok', contenu: Icon(Icons.check_rounded, size: 30, color: accent), action: () => widget.onValider(_pin))
            : widget.surBiometrie != null
                ? touche('b', contenu: Icon(Icons.fingerprint_rounded, size: 30, color: accent), action: widget.surBiometrie)
                : touche(''),
        touche('0'),
        touche('<', contenu: const Icon(Icons.backspace_outlined)),
      ]),
    ]);
  }
}
