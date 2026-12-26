/// Accueil des équipes terrain (js/views/accueil.js) : salutation, actions rapides selon le rôle,
/// points à surveiller, mes chantiers. Les rôles sans budget ne voient aucun montant.
library;

import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../donnees/depot.dart';
import '../../../donnees/droits.g.dart';
import '../../../donnees/metier.dart';
import '../../../outils/format.dart';
import '../../../services/session.dart';
import '../../composants/animations.dart';
import '../../composants/elements.dart';
import '../../composants/metier_ui.dart';
import '../../composants/page.dart';
import '../../theme.dart';

class EcranAccueil extends StatelessWidget {
  const EcranAccueil({super.key});

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: Depot.instance,
      builder: (context, _) {
        final s = Session.instance;
        final u = s.utilisateur!;
        final chantiers = s.chantiersVisibles(Depot.instance.lister('chantiers'));
        final voirBudget = s.peut('voirBudget');
        final alertes = voirBudget ? calculerAlertes(chantiers) : const <Alerte>[];
        final ouverts = Depot.instance.lister('signalements', (x) => x['statut'] == 'ouvert' && s.estMembre(x['chantierId'] as String?)).length;
        final unSeul = chantiers.length == 1 ? chantiers.first['id'] : null;
        final actions = <(String?, String, IconData, String, String)>[
          ('rapportJournalier', '/rapports/nouveau', Icons.edit_note_rounded, 'Rapport du jour', 'Météo, effectif, photos'),
          (null, '/messagerie?nouveau=1', Icons.chat_bubble_outline_rounded, 'Message', 'Écrire à un collègue'),
          ('creerSignalement', '/signalements?nouveau=1', Icons.campaign_outlined, 'Signaler', 'Problème, besoin, sécurité'),
          ('creerDemandeAchat', '/achats?nouveau=1', Icons.add_shopping_cart_rounded, 'Demande d\'achat', 'Matériaux, outillage'),
          ('mouvementStock', '/stocks?sortie=1', Icons.logout_rounded, 'Sortie de stock', 'Remise aux équipes'),
          ('receptionner', '/achats?filtre=commandee', Icons.move_to_inbox_outlined, 'Réception', 'Livraison fournisseur'),
          ('saisirDepense', unSeul != null ? '/chantiers/$unSeul?onglet=depenses' : '/chantiers', Icons.receipt_long_outlined, 'Dépense', 'Facture, achat sur place'),
        ].where((a) => a.$1 == null || s.peut(a.$1!)).take(6).toList();
        final h = DateTime.now().hour;
        final salut = h < 12 ? 'Bonjour' : h < 18 ? 'Bon après-midi' : 'Bonsoir';
        final prenom = '${u['nom'] ?? ''}'.split(' ').first;
        return PageBtp(
          titre: 'Accueil',
          enfants: [
            Apparition(child: _Bienvenue(salut: salut, prenom: prenom, poste: '${u['fonction'] ?? ''}'.isNotEmpty ? '${u['fonction']}' : roles[u['role']]?.libelle ?? '',
                chantiers: chantiers.length, ouverts: ouverts)),
            const SizedBox(height: 18),
            if (actions.isNotEmpty)
              Grille(largeurMin: 250, enfants: [
                for (final (i, a) in actions.indexed) Apparition(index: i + 1, child: _ActionRapide(icone: a.$3, texte: a.$4, detail: a.$5, onTap: () => context.go(a.$2))),
              ]),
            if (alertes.isNotEmpty) ...[
              const SizedBox(height: 22),
              const TitreSection('À surveiller'),
              for (final (i, a) in alertes.take(6).indexed) LigneAlerte(a, index: i),
            ],
            const SizedBox(height: 22),
            const TitreSection('Mes chantiers'),
            if (chantiers.isEmpty) const EtatVide(icone: Icons.apartment_rounded, titre: 'Aucun chantier', texte: 'Aucun chantier ne vous est encore attribué.'),
            Grille(largeurMin: 300, enfants: [
              for (final (i, c) in chantiers.indexed)
                Apparition(index: i, child: _MonChantier(chantier: c, budget: voirBudget ? resumeBudget(c['id'] as String) : null)),
            ]),
          ],
        );
      },
    );
  }
}

class _Bienvenue extends StatelessWidget {
  const _Bienvenue({required this.salut, required this.prenom, required this.poste, required this.chantiers, required this.ouverts});
  final String salut, prenom, poste;
  final int chantiers, ouverts;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(22),
      clipBehavior: Clip.antiAlias,
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(Mesures.rayon + 4),
        gradient: const LinearGradient(colors: [Marque.encre, Marque.encreClaire], begin: Alignment.topLeft, end: Alignment.bottomRight),
        boxShadow: [BoxShadow(color: Marque.encre.withValues(alpha: .25), blurRadius: 24, offset: const Offset(0, 10))],
      ),
      child: Stack(children: [
        Positioned(right: -30, top: -40, child: Container(width: 160, height: 160,
            decoration: BoxDecoration(shape: BoxShape.circle, gradient: RadialGradient(colors: [Marque.accent.withValues(alpha: .45), Marque.accent.withValues(alpha: 0)])))),
        Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(dateLongue(aujourdhui()).toUpperCase(), style: const TextStyle(color: Colors.white60, fontSize: 12, fontWeight: FontWeight.w700, letterSpacing: 1)),
          const SizedBox(height: 6),
          Text('$salut, $prenom', style: context.t.headlineSmall?.copyWith(color: Colors.white, fontWeight: FontWeight.w800)),
          const SizedBox(height: 4),
          Text('$poste · $chantiers chantier(s)', style: const TextStyle(color: Colors.white70)),
          if (ouverts > 0) ...[
            const SizedBox(height: 14),
            Pression(
              onTap: () => context.go('/signalements?statut=ouvert'),
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
                decoration: BoxDecoration(color: Colors.white.withValues(alpha: .12), borderRadius: BorderRadius.circular(99), border: Border.all(color: Colors.white24)),
                child: Row(mainAxisSize: MainAxisSize.min, children: [
                  const Icon(Icons.campaign_outlined, color: Colors.white, size: 16),
                  const SizedBox(width: 6),
                  Text('$ouverts signalement(s) ouvert(s)', style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w600, fontSize: 13)),
                ]),
              ),
            ),
          ],
        ]),
      ]),
    );
  }
}

class _ActionRapide extends StatelessWidget {
  const _ActionRapide({required this.icone, required this.texte, required this.detail, required this.onTap});
  final IconData icone;
  final String texte, detail;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final p = Theme.of(context).colorScheme.primary;
    return Carte(
      onTap: onTap,
      child: Row(children: [
        Container(width: 48, height: 48, decoration: BoxDecoration(color: context.c.accentDoux, borderRadius: BorderRadius.circular(14)), child: Icon(icone, color: p, size: 26)),
        const SizedBox(width: 14),
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(texte, style: context.t.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
          Text(detail, style: context.t.bodySmall),
        ])),
        Icon(Icons.chevron_right_rounded, color: context.c.texteDoux),
      ]),
    );
  }
}

class _MonChantier extends StatelessWidget {
  const _MonChantier({required this.chantier, this.budget});
  final Map<String, dynamic> chantier;
  final ResumeBudget? budget;

  @override
  Widget build(BuildContext context) {
    final c = chantier;
    final n = budget == null ? null : niveauBudget(budget!.pct);
    return Carte(
      onTap: () => context.go(budget != null ? '/chantiers/${c['id']}' : '/rapports?chantier=${c['id']}'),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(children: [
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('${c['nom']}', style: context.t.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
            Row(children: [Icon(Icons.place_outlined, size: 14, color: context.c.texteDoux), const SizedBox(width: 3), Text('${c['ville'] ?? ''}', style: context.t.bodySmall)]),
          ])),
          if (n != null) Pastille('${budget!.pct} % budget', ton: n.ton, icone: n.icone, petite: true),
        ]),
        const SizedBox(height: 12),
        Row(children: [Text('Avancement', style: context.t.bodySmall), const Spacer(), Text('${num0(c['avancement']).round()} %', style: context.t.labelLarge?.copyWith(fontWeight: FontWeight.w800))]),
        const SizedBox(height: 6),
        JaugeAnimee(pourcent: num0(c['avancement']), couleur: context.c.neutreJauge),
      ]),
    );
  }
}
