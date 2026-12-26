/// Formulaires déclaratifs (même idée que formulaire() du web) : on décrit les champs, la feuille
/// s'affiche (en bas sur téléphone, en fenêtre sur grand écran), les valeurs reviennent vérifiées.
library;

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../../outils/format.dart';
import '../theme.dart';
import 'elements.dart';

sealed class Champ {
  const Champ(this.cle, this.libelle);
  final String cle;
  final String libelle;
}

class ChampTexte extends Champ {
  const ChampTexte(super.cle, super.libelle, {this.requis = true, this.max = 200, this.lignes = 1, this.indice, this.initial, this.icone});
  final bool requis;
  final int max, lignes;
  final String? indice, initial;
  final IconData? icone;
}

class ChampNombre extends Champ {
  const ChampNombre(super.cle, super.libelle, {this.requis = true, this.min = 0, this.max, this.decimal = false, this.initial, this.suffixe});
  final bool requis, decimal;
  final double min;
  final double? max;
  final num? initial;
  final String? suffixe;
}

class ChampDate extends Champ {
  const ChampDate(super.cle, super.libelle, {this.requis = true, this.initial});
  final bool requis;
  final String? initial;
}

class ChampChoix extends Champ {
  const ChampChoix(super.cle, super.libelle, this.options, {this.requis = true, this.initial});
  final Map<String, String> options;
  final bool requis;
  final String? initial;
}

class ChampCase extends Champ {
  const ChampCase(super.cle, super.libelle, {this.initial = false, this.detail});
  final bool initial;
  final String? detail;
}

/// Texte d'aide ou encadré (pas de valeur)
class ChampInfo extends Champ {
  const ChampInfo(String texte, {this.sensible = false}) : super('', texte);
  final bool sensible;
}

/// Deux champs côte à côte sur grand écran
class ChampDouble extends Champ {
  const ChampDouble(this.a, this.b) : super('', '');
  final Champ a, b;
}

Future<Map<String, dynamic>?> demanderFormulaire(
  BuildContext context, {
  required String titre,
  required List<Champ> champs,
  String ok = 'Enregistrer',
  String Function(Map<String, dynamic> v)? valider,
  IconData? icone,
}) {
  final contenu = _Formulaire(champs: champs, ok: ok, valider: valider, icone: icone);
  if (context.large) {
    return showDialog<Map<String, dynamic>>(
      context: context,
      builder: (c) => Dialog(
        insetPadding: const EdgeInsets.all(24),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 560, maxHeight: 760),
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
              Row(children: [
                Expanded(child: Text(titre, style: c.t.titleLarge?.copyWith(fontWeight: FontWeight.w800))),
                IconButton(onPressed: () => Navigator.pop(c), icon: const Icon(Icons.close_rounded), tooltip: 'Fermer'),
              ]),
              const SizedBox(height: 12),
              contenu,
            ]),
          ),
        ),
      ),
    );
  }
  return feuille<Map<String, dynamic>>(context, titre: titre, contenu: (_) => contenu);
}

class _Formulaire extends StatefulWidget {
  const _Formulaire({required this.champs, required this.ok, this.valider, this.icone});
  final List<Champ> champs;
  final String ok;
  final String Function(Map<String, dynamic>)? valider;
  final IconData? icone;

  @override
  State<_Formulaire> createState() => _FormulaireState();
}

class _FormulaireState extends State<_Formulaire> {
  final _cle = GlobalKey<FormState>();
  final Map<String, TextEditingController> _textes = {};
  final Map<String, dynamic> _valeurs = {};
  String? _erreur;

  Iterable<Champ> get _tous sync* {
    for (final c in widget.champs) {
      if (c is ChampDouble) {
        yield c.a;
        yield c.b;
      } else {
        yield c;
      }
    }
  }

  @override
  void initState() {
    super.initState();
    for (final c in _tous) {
      switch (c) {
        case ChampTexte(): _textes[c.cle] = TextEditingController(text: c.initial ?? '');
        case ChampNombre(): _textes[c.cle] = TextEditingController(text: c.initial == null ? '' : (c.decimal ? '${c.initial}' : '${c.initial!.round()}'));
        case ChampDate(): _valeurs[c.cle] = c.initial;
        case ChampChoix(): _valeurs[c.cle] = c.initial ?? (c.requis && c.options.length == 1 ? c.options.keys.first : null);
        case ChampCase(): _valeurs[c.cle] = c.initial;
        default:
      }
    }
  }

  @override
  void dispose() {
    for (final t in _textes.values) {
      t.dispose();
    }
    super.dispose();
  }

  void _envoyer() {
    setState(() => _erreur = null);
    if (!(_cle.currentState?.validate() ?? false)) return;
    final v = <String, dynamic>{};
    for (final c in _tous) {
      switch (c) {
        case ChampTexte(): v[c.cle] = _textes[c.cle]!.text.trim();
        case ChampNombre():
          final t = _textes[c.cle]!.text.trim();
          v[c.cle] = t.isEmpty ? null : num0(t);
        case ChampDate():
          if (c.requis && _valeurs[c.cle] == null) { setState(() => _erreur = '« ${c.libelle} » : choisissez une date.'); return; }
          v[c.cle] = _valeurs[c.cle];
        case ChampChoix(): v[c.cle] = _valeurs[c.cle];
        case ChampCase(): v[c.cle] = _valeurs[c.cle] == true;
        default:
      }
    }
    final probleme = widget.valider?.call(v) ?? '';
    if (probleme.isNotEmpty) { setState(() => _erreur = probleme); return; }
    Navigator.pop(context, v);
  }

  Widget _champ(Champ c) {
    switch (c) {
      case ChampTexte():
        return TextFormField(
          controller: _textes[c.cle],
          maxLength: c.max,
          maxLines: c.lignes,
          minLines: 1,
          buildCounter: (_, {required currentLength, required isFocused, maxLength}) => null,
          decoration: InputDecoration(labelText: c.libelle, hintText: c.indice, prefixIcon: c.icone == null ? null : Icon(c.icone), alignLabelWithHint: c.lignes > 1),
          validator: (t) => c.requis && (t == null || t.trim().isEmpty) ? 'Obligatoire' : null,
        );
      case ChampNombre():
        return TextFormField(
          controller: _textes[c.cle],
          keyboardType: TextInputType.numberWithOptions(decimal: c.decimal),
          inputFormatters: [FilteringTextInputFormatter.allow(RegExp(c.decimal ? r'[0-9.,]' : r'[0-9]'))],
          decoration: InputDecoration(labelText: c.libelle, suffixText: c.suffixe),
          validator: (t) {
            final s = (t ?? '').trim();
            if (s.isEmpty) return c.requis ? 'Obligatoire' : null;
            final n = num0(s);
            if (n < c.min) return 'Au moins ${nombre(c.min)}';
            if (c.max != null && n > c.max!) return 'Au plus ${nombre(c.max)}';
            return null;
          },
        );
      case ChampDate():
        final v = _valeurs[c.cle] as String?;
        return InkWell(
          borderRadius: BorderRadius.circular(Mesures.rayonPetit),
          onTap: () async {
            final d = await showDatePicker(
              context: context,
              initialDate: lireDate(v) ?? DateTime.now(),
              firstDate: DateTime(2015),
              lastDate: DateTime(2045),
            );
            if (d != null) setState(() => _valeurs[c.cle] = aujourdhui(d));
          },
          child: InputDecorator(
            decoration: InputDecoration(labelText: c.libelle, prefixIcon: const Icon(Icons.event_outlined)),
            child: Text(v == null ? 'Choisir…' : dateFr(v), style: v == null ? TextStyle(color: context.c.texteDoux) : null),
          ),
        );
      case ChampChoix():
        return DropdownButtonFormField<String>(
          initialValue: _valeurs[c.cle] as String?,
          isExpanded: true,
          decoration: InputDecoration(labelText: c.libelle),
          items: [for (final e in c.options.entries) DropdownMenuItem(value: e.key, child: Text(e.value, overflow: TextOverflow.ellipsis))],
          onChanged: (x) => setState(() => _valeurs[c.cle] = x),
          validator: (x) => c.requis && x == null ? 'Obligatoire' : null,
        );
      case ChampCase():
        return CheckboxListTile(
          contentPadding: EdgeInsets.zero,
          controlAffinity: ListTileControlAffinity.leading,
          value: _valeurs[c.cle] == true,
          onChanged: (x) => setState(() => _valeurs[c.cle] = x),
          title: Text(c.libelle),
          subtitle: c.detail == null ? null : Text(c.detail!),
        );
      case ChampInfo():
        return Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(color: c.sensible ? context.c.attentionFond : context.c.infoFond, borderRadius: BorderRadius.circular(Mesures.rayonPetit)),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Icon(c.sensible ? Icons.lock_outline_rounded : Icons.info_outline_rounded, size: 18, color: c.sensible ? context.c.attention : context.c.info),
            const SizedBox(width: 8),
            Expanded(child: Text(c.libelle, style: context.t.bodySmall?.copyWith(color: context.c.texte))),
          ]),
        );
      case ChampDouble():
        return LayoutBuilder(builder: (_, k) => k.maxWidth < 380
            ? Column(children: [_champ(c.a), const SizedBox(height: 12), _champ(c.b)])
            : Row(crossAxisAlignment: CrossAxisAlignment.start, children: [Expanded(child: _champ(c.a)), const SizedBox(width: 12), Expanded(child: _champ(c.b))]));
    }
  }

  @override
  Widget build(BuildContext context) {
    return Form(
      key: _cle,
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
        for (final c in widget.champs) Padding(padding: const EdgeInsets.only(bottom: 12), child: _champ(c)),
        AnimatedSize(
          duration: Mouvement.normal,
          child: _erreur == null ? const SizedBox(width: double.infinity) : Padding(
            padding: const EdgeInsets.only(bottom: 12),
            child: Text(_erreur!, style: TextStyle(color: context.c.critique, fontWeight: FontWeight.w600)),
          ),
        ),
        BoutonAction(texte: widget.ok, icone: widget.icone ?? Icons.check_rounded, onPressed: () async => _envoyer()),
      ]),
    );
  }
}

/// Choix d'un pourcentage au curseur (avancement d'une étape, d'un chantier)
Future<int?> demanderPourcent(BuildContext context, {required String titre, required int valeur, int pas = 5}) {
  var v = valeur.toDouble();
  return showDialog<int>(
    context: context,
    builder: (c) => StatefulBuilder(
      builder: (c, maj) => AlertDialog(
        title: Text(titre),
        content: Column(mainAxisSize: MainAxisSize.min, children: [
          Text('${v.round()} %', style: c.t.displaySmall?.copyWith(fontWeight: FontWeight.w800, color: Theme.of(c).colorScheme.primary)),
          const SizedBox(height: 8),
          Slider(value: v, min: 0, max: 100, divisions: 100 ~/ pas, label: '${v.round()} %', onChanged: (x) => maj(() => v = x)),
        ]),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c), child: const Text('Annuler')),
          FilledButton(onPressed: () => Navigator.pop(c, v.round()), child: const Text('Enregistrer')),
        ],
      ),
    ),
  );
}

/// Barre de recherche + puces de filtre (listes)
class BarreRecherche extends StatelessWidget {
  const BarreRecherche({super.key, required this.indice, required this.onChanged});
  final String indice;
  final ValueChanged<String> onChanged;

  @override
  Widget build(BuildContext context) {
    return TextField(
      onChanged: onChanged,
      decoration: InputDecoration(hintText: indice, prefixIcon: const Icon(Icons.search_rounded), isDense: true),
    );
  }
}

class Filtres extends StatelessWidget {
  const Filtres({super.key, required this.options, required this.actif, required this.onChoix});
  /// clé -> (libellé, nombre)
  final Map<String, (String, int?)> options;
  final String actif;
  final ValueChanged<String> onChoix;

  @override
  Widget build(BuildContext context) {
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: Row(children: [
        for (final e in options.entries)
          Padding(
            padding: const EdgeInsets.only(right: 8),
            child: ChoiceChip(
              selected: e.key == actif,
              onSelected: (_) => onChoix(e.key),
              label: Text(e.value.$2 == null ? e.value.$1 : '${e.value.$1}  ${e.value.$2}'),
            ),
          ),
      ]),
    );
  }
}
