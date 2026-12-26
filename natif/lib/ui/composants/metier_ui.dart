/// Éléments d'écran propres au métier : niveau de budget, alertes, icônes des alertes, statuts.
library;

import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../donnees/metier.dart';
import '../theme.dart';
import 'animations.dart';
import 'elements.dart';

Ton tonDe(String t) => switch (t) { 'ok' => Ton.ok, 'attention' => Ton.attention, 'critique' => Ton.critique, 'info' => Ton.info, _ => Ton.neutre };

/// Niveau du budget consommé (couleur + icône + mot)
({Ton ton, IconData icone, String texte}) niveauBudget(int pct) {
  if (pct >= 100) return (ton: Ton.critique, icone: Icons.error_outline_rounded, texte: 'Dépassé');
  if (pct >= 80) return (ton: Ton.attention, icone: Icons.warning_amber_rounded, texte: 'Attention');
  return (ton: Ton.ok, icone: Icons.check_circle_outline_rounded, texte: 'Normal');
}

IconData iconeAlerte(String nom) => switch (nom) {
      'critique' => Icons.error_outline_rounded,
      'alerte' => Icons.warning_amber_rounded,
      'derapage' => Icons.trending_up_rounded,
      'stock' => Icons.inventory_2_outlined,
      'rapport' => Icons.assignment_late_outlined,
      'achats' => Icons.shopping_cart_outlined,
      'camion' => Icons.local_shipping_outlined,
      'bouclier' => Icons.health_and_safety_outlined,
      'calendrier' => Icons.event_busy_outlined,
      _ => Icons.info_outline_rounded,
    };

Ton tonAlerte(NiveauAlerte n) => switch (n) { NiveauAlerte.critique => Ton.critique, NiveauAlerte.attention => Ton.attention, NiveauAlerte.info => Ton.info };

/// Ligne d'alerte cliquable (bord coloré, icône, texte)
class LigneAlerte extends StatelessWidget {
  const LigneAlerte(this.alerte, {super.key, this.index = 0});
  final Alerte alerte;
  final int index;

  @override
  Widget build(BuildContext context) {
    final ton = tonAlerte(alerte.niveau);
    return Apparition(
      index: index,
      child: Padding(
        padding: const EdgeInsets.only(bottom: 8),
        child: Material(
          color: ton.fond(context),
          borderRadius: BorderRadius.circular(Mesures.rayonPetit),
          clipBehavior: Clip.antiAlias,
          child: InkWell(
            onTap: () => context.go(alerte.lien),
            child: Container(
              decoration: BoxDecoration(border: Border(left: BorderSide(color: ton.texte(context), width: 4))),
              padding: const EdgeInsets.fromLTRB(12, 11, 10, 11),
              child: Row(children: [
                Icon(iconeAlerte(alerte.icone), color: ton.texte(context), size: 20),
                const SizedBox(width: 10),
                Expanded(child: Text(alerte.texte, style: context.t.bodyMedium?.copyWith(color: context.c.texte, height: 1.3))),
                Icon(Icons.chevron_right_rounded, color: context.c.texteDoux, size: 20),
              ]),
            ),
          ),
        ),
      ),
    );
  }
}

/// Pastille de statut à partir d'une table de statuts (chantier, demande, étape...)
Widget pastilleStatut(Map<String, Statut> table, String? cle, {bool petite = true, IconData? icone}) {
  final s = table[cle] ?? (texte: cle ?? '—', ton: 'neutre');
  return Pastille(s.texte, ton: tonDe(s.ton), petite: petite, icone: icone);
}
