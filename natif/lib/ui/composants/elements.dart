/// Éléments d'interface communs à tous les écrans : cartes, pastilles d'état, états vides,
/// tuiles de chiffres, messages, confirmations, avatars.
library;

import 'package:material_ui/material_ui.dart';

import '../../outils/format.dart';
import '../theme.dart';
import 'animations.dart';

/// Tonalité d'un état (toujours accompagnée d'une icône et d'un mot)
enum Ton { ok, attention, critique, info, neutre, accent }

extension CouleursTon on Ton {
  Color texte(BuildContext c) => switch (this) {
        Ton.ok => c.c.ok, Ton.attention => c.c.attention, Ton.critique => c.c.critique,
        Ton.info => c.c.info, Ton.neutre => c.c.texteDoux, Ton.accent => Theme.of(c).colorScheme.primary,
      };
  Color fond(BuildContext c) => switch (this) {
        Ton.ok => c.c.okFond, Ton.attention => c.c.attentionFond, Ton.critique => c.c.critiqueFond,
        Ton.info => c.c.infoFond, Ton.neutre => c.c.piste, Ton.accent => c.c.accentDoux,
      };
}

/// Carte de contenu : surface nette, filet fin, coins arrondis ; animée à l'appui si [onTap]
class Carte extends StatelessWidget {
  const Carte({super.key, required this.child, this.onTap, this.onLongPress, this.padding = const EdgeInsets.all(16), this.couleur, this.bordure});
  final Widget child;
  final VoidCallback? onTap;
  final VoidCallback? onLongPress;
  final EdgeInsetsGeometry padding;
  final Color? couleur;
  final Color? bordure;

  @override
  Widget build(BuildContext context) {
    final carte = Card(
      color: couleur,
      shape: bordure == null ? null : RoundedRectangleBorder(borderRadius: BorderRadius.circular(Mesures.rayon), side: BorderSide(color: bordure!)),
      child: InkWell(onTap: onTap, onLongPress: onLongPress, child: Padding(padding: padding, child: child)),
    );
    return Pression(actif: onTap != null || onLongPress != null, child: carte);
  }
}

/// Pastille d'état : icône + mot, sur fond doux de la même teinte
class Pastille extends StatelessWidget {
  const Pastille(this.texte, {super.key, this.ton = Ton.neutre, this.icone, this.petite = false});
  final String texte;
  final Ton ton;
  final IconData? icone;
  final bool petite;

  @override
  Widget build(BuildContext context) {
    final couleur = ton.texte(context);
    return Container(
      padding: EdgeInsets.symmetric(horizontal: petite ? 8 : 10, vertical: petite ? 3 : 5),
      decoration: BoxDecoration(color: ton.fond(context), borderRadius: BorderRadius.circular(999)),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        if (icone != null) ...[Icon(icone, size: petite ? 13 : 15, color: couleur), const SizedBox(width: 5)],
        Flexible(child: Text(texte, overflow: TextOverflow.ellipsis,
            style: TextStyle(color: couleur, fontWeight: FontWeight.w700, fontSize: petite ? 11.5 : 12.5, height: 1.1))),
      ]),
    );
  }
}

/// Écran ou liste vide : une icône, une phrase claire, éventuellement une action
class EtatVide extends StatelessWidget {
  const EtatVide({super.key, required this.icone, required this.titre, this.texte, this.action});
  final IconData icone;
  final String titre;
  final String? texte;
  final Widget? action;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 32, vertical: 48),
        child: Apparition(
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            Container(
              width: 84, height: 84,
              decoration: BoxDecoration(shape: BoxShape.circle, color: context.c.accentDoux),
              child: Icon(icone, size: 38, color: Theme.of(context).colorScheme.primary),
            ),
            const SizedBox(height: 18),
            Text(titre, textAlign: TextAlign.center, style: context.t.titleMedium),
            if (texte != null) ...[const SizedBox(height: 6), Text(texte!, textAlign: TextAlign.center, style: context.t.bodyMedium?.copyWith(color: context.c.texteDoux))],
            if (action != null) ...[const SizedBox(height: 18), action!],
          ]),
        ),
      ),
    );
  }
}

/// Titre de section avec action facultative à droite
class TitreSection extends StatelessWidget {
  const TitreSection(this.titre, {super.key, this.action, this.sousTitre});
  final String titre;
  final String? sousTitre;
  final Widget? action;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(top: 8, bottom: 10),
      child: Row(children: [
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(titre, style: context.t.titleMedium?.copyWith(fontWeight: FontWeight.w800)),
            if (sousTitre != null) Text(sousTitre!, style: context.t.bodySmall),
          ]),
        ),
        ?action,
      ]),
    );
  }
}

/// Tuile de chiffre clé (tableau de bord) : libellé, valeur animée, détail
class TuileKpi extends StatelessWidget {
  const TuileKpi({super.key, required this.libelle, required this.valeur, required this.format, this.detail, this.icone, this.ton = Ton.accent, this.onTap});
  final String libelle;
  final double valeur;
  final String Function(double) format;
  final String? detail;
  final IconData? icone;
  final Ton ton;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    return Carte(
      onTap: onTap,
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          if (icone != null)
            Container(
              padding: const EdgeInsets.all(7),
              decoration: BoxDecoration(color: ton.fond(context), borderRadius: BorderRadius.circular(10)),
              child: Icon(icone, size: 18, color: ton.texte(context)),
            ),
          if (icone != null) const SizedBox(width: 10),
          Expanded(child: Text(libelle, style: context.t.bodySmall?.copyWith(fontWeight: FontWeight.w600), maxLines: 2, overflow: TextOverflow.ellipsis)),
        ]),
        const SizedBox(height: 12),
        CompteurAnime(valeur: valeur, format: format, style: context.t.headlineSmall?.copyWith(fontWeight: FontWeight.w800, fontFeatures: const [FontFeature.tabularFigures()])),
        if (detail != null) ...[const SizedBox(height: 4), Text(detail!, style: context.t.bodySmall, maxLines: 2, overflow: TextOverflow.ellipsis)],
      ]),
    );
  }
}

/// Avatar à initiales (couleur stable selon le nom)
class Avatar extends StatelessWidget {
  const Avatar(this.nom, {super.key, this.taille = 40, this.enLigne = false});
  final String? nom;
  final double taille;
  final bool enLigne;

  static const _teintes = [Color(0xFF3D5A80), Color(0xFFE8590C), Color(0xFF2B8A3E), Color(0xFF7048E8), Color(0xFFC2255C), Color(0xFF0B7285), Color(0xFF8A5300)];

  @override
  Widget build(BuildContext context) {
    final teinte = _teintes[(nom ?? '').codeUnits.fold<int>(0, (a, b) => a + b) % _teintes.length];
    return Stack(clipBehavior: Clip.none, children: [
      Container(
        width: taille, height: taille,
        alignment: Alignment.center,
        decoration: BoxDecoration(shape: BoxShape.circle, gradient: LinearGradient(colors: [teinte.withValues(alpha: .85), teinte], begin: Alignment.topLeft, end: Alignment.bottomRight)),
        child: Text(initiales(nom), style: TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: taille * .38)),
      ),
      if (enLigne)
        Positioned(right: -1, bottom: -1, child: Container(
          width: taille * .3, height: taille * .3,
          decoration: BoxDecoration(color: context.c.ok, shape: BoxShape.circle, border: Border.all(color: context.c.surface, width: 2)),
        )),
    ]);
  }
}

/// Bouton principal qui montre un indicateur pendant l'action (et empêche le double appui)
class BoutonAction extends StatefulWidget {
  const BoutonAction({super.key, required this.texte, required this.onPressed, this.icone, this.secondaire = false, this.largeurPleine = true});
  final String texte;
  final Future<void> Function()? onPressed;
  final IconData? icone;
  final bool secondaire;
  final bool largeurPleine;

  @override
  State<BoutonAction> createState() => _BoutonActionState();
}

class _BoutonActionState extends State<BoutonAction> {
  bool _occupe = false;

  Future<void> _lancer() async {
    if (_occupe || widget.onPressed == null) return;
    setState(() => _occupe = true);
    try {
      await widget.onPressed!();
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final contenu = AnimatedSwitcher(
      duration: Mouvement.rapide,
      child: _occupe
          ? const SizedBox(key: ValueKey('o'), width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.6, color: Colors.white))
          : Row(key: const ValueKey('t'), mainAxisSize: MainAxisSize.min, children: [
              if (widget.icone != null) ...[Icon(widget.icone, size: 20), const SizedBox(width: 8)],
              Flexible(child: Text(widget.texte, overflow: TextOverflow.ellipsis)),
            ]),
    );
    final bouton = widget.secondaire
        ? OutlinedButton(onPressed: widget.onPressed == null ? null : _lancer, child: contenu)
        : FilledButton(onPressed: widget.onPressed == null ? null : _lancer, child: contenu);
    return widget.largeurPleine ? SizedBox(width: double.infinity, child: bouton) : bouton;
  }
}

/// Message en bas de l'écran
void message(BuildContext context, String texte, {bool erreur = false, bool succes = false}) {
  final m = ScaffoldMessenger.maybeOf(context);
  if (m == null) return;
  m.hideCurrentSnackBar();
  m.showSnackBar(SnackBar(
    content: Row(children: [
      Icon(erreur ? Icons.error_outline_rounded : succes ? Icons.check_circle_outline_rounded : Icons.info_outline_rounded,
          color: erreur ? const Color(0xFFFF8A80) : succes ? const Color(0xFF69DB7C) : null, size: 20),
      const SizedBox(width: 10),
      Expanded(child: Text(texte)),
    ]),
    duration: Duration(milliseconds: erreur ? 5000 : 3200),
  ));
}

/// Demande de confirmation (action importante ou irréversible)
Future<bool> confirmer(BuildContext context, String titre, String texte, {String oui = 'Confirmer', bool danger = false}) async {
  final r = await showDialog<bool>(
    context: context,
    builder: (c) => AlertDialog(
      title: Text(titre),
      content: Text(texte),
      actions: [
        TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Annuler')),
        FilledButton(
          style: danger ? FilledButton.styleFrom(backgroundColor: c.c.critique) : null,
          onPressed: () => Navigator.pop(c, true),
          child: Text(oui),
        ),
      ],
    ),
  );
  return r ?? false;
}

/// Feuille du bas pour un formulaire (hauteur adaptée au clavier)
Future<T?> feuille<T>(BuildContext context, {required String titre, required Widget Function(BuildContext) contenu}) {
  return showModalBottomSheet<T>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    constraints: const BoxConstraints(maxWidth: 640),
    builder: (c) => Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(c).bottom),
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 24),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
          Text(titre, style: c.t.titleLarge),
          const SizedBox(height: 16),
          contenu(c),
        ]),
      ),
    ),
  );
}

/// Liste factice affichée pendant un chargement
class ChargementListe extends StatelessWidget {
  const ChargementListe({super.key, this.lignes = 5});
  final int lignes;

  @override
  Widget build(BuildContext context) {
    return ListView.separated(
      padding: const EdgeInsets.all(16),
      itemCount: lignes,
      separatorBuilder: (_, _) => const SizedBox(height: 12),
      itemBuilder: (_, i) => Carte(
        child: Row(children: [
          const Squelette(hauteur: 44, largeur: 44, rayon: 22),
          const SizedBox(width: 14),
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Squelette(hauteur: 14, largeur: 120.0 + (i % 3) * 40),
            const SizedBox(height: 8),
            const Squelette(hauteur: 12),
          ])),
        ]),
      ),
    );
  }
}

/// Ligne « libellé : valeur » des fiches de détail
class LigneInfo extends StatelessWidget {
  const LigneInfo(this.libelle, this.valeur, {super.key, this.icone});
  final String libelle;
  final String valeur;
  final IconData? icone;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        if (icone != null) ...[Icon(icone, size: 18, color: context.c.texteDoux), const SizedBox(width: 10)],
        SizedBox(width: 130, child: Text(libelle, style: context.t.bodySmall?.copyWith(fontWeight: FontWeight.w600))),
        Expanded(child: Text(valeur.isEmpty ? '—' : valeur, style: context.t.bodyMedium)),
      ]),
    );
  }
}
