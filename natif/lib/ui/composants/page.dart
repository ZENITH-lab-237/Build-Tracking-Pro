/// Gabarit d'un écran : grand titre qui se replie au défilement, actions, bouton flottant,
/// largeur de lecture limitée sur grand écran, tirer pour synchroniser.
library;

import 'package:material_ui/material_ui.dart';

import '../../donnees/depot.dart';
import '../../services/session.dart';
import '../theme.dart';

class PageBtp extends StatelessWidget {
  const PageBtp({
    super.key,
    required this.titre,
    this.sousTitre,
    this.actions = const [],
    this.enfants,
    this.corps,
    this.boutonFlottant,
    this.retour = false,
    this.largeurMax = 1180,
    this.bas,
  });

  final String titre;
  final String? sousTitre;
  final List<Widget> actions;
  /// Contenu défilant (cartes, sections)
  final List<Widget>? enfants;
  /// Ou un corps entier (liste personnalisée, onglets)
  final Widget? corps;
  final Widget? boutonFlottant;
  final bool retour;
  final double largeurMax;
  final PreferredSizeWidget? bas;

  @override
  Widget build(BuildContext context) {
    final grand = context.large;
    final c = context.c;
    Widget contenu;
    if (corps != null) {
      contenu = corps!;
    } else {
      contenu = RefreshIndicator(
        onRefresh: Depot.instance.synchroniser,
        child: CustomScrollView(
          physics: const AlwaysScrollableScrollPhysics(),
          slivers: [
            SliverPadding(
              padding: EdgeInsets.fromLTRB(grand ? 28 : 16, 8, grand ? 28 : 16, 96),
              sliver: SliverToBoxAdapter(
                child: Center(
                  child: ConstrainedBox(
                    constraints: BoxConstraints(maxWidth: largeurMax),
                    child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: enfants ?? const []),
                  ),
                ),
              ),
            ),
          ],
        ),
      );
    }
    return Listener(
      onPointerDown: (_) => Session.instance.activite(),
      child: Scaffold(
        backgroundColor: c.fond,
        appBar: AppBar(
          automaticallyImplyLeading: retour,
          toolbarHeight: sousTitre == null ? 64 : 72,
          titleSpacing: grand ? 28 : (retour ? 0 : 16),
          title: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(titre, maxLines: 1, overflow: TextOverflow.ellipsis, style: context.t.titleLarge?.copyWith(fontWeight: FontWeight.w800)),
            if (sousTitre != null) Text(sousTitre!, maxLines: 1, overflow: TextOverflow.ellipsis, style: context.t.bodySmall),
          ]),
          actions: [
            if (!grand) const IndicateurSynchroCompact(),
            ...actions,
            SizedBox(width: grand ? 20 : 8),
          ],
          bottom: bas,
        ),
        floatingActionButton: boutonFlottant,
        body: contenu,
      ),
    );
  }
}

/// Petite icône d'état de synchronisation (téléphone)
class IndicateurSynchroCompact extends StatelessWidget {
  const IndicateurSynchroCompact({super.key});

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: Depot.instance,
      builder: (context, _) {
        final d = Depot.instance;
        final c = context.c;
        final (icone, couleur, info) = switch (d.etat) {
          EtatSynchro.ok => (Icons.cloud_done_outlined, c.ok, 'À jour avec le serveur'),
          EtatSynchro.envoi => (Icons.cloud_sync_outlined, c.info, 'Synchronisation en cours'),
          EtatSynchro.attente => (Icons.cloud_upload_outlined, c.attention, '${d.enAttente} modification(s) en attente d\'envoi'),
          EtatSynchro.horsLigne => (Icons.cloud_off_outlined, c.attention, 'Hors ligne : vos saisies sont gardées sur l\'appareil'),
          EtatSynchro.local => (Icons.smartphone_outlined, c.texteDoux, 'Données de cet appareil'),
        };
        return IconButton(
          tooltip: info,
          onPressed: d.synchroniser,
          icon: Badge(
            isLabelVisible: d.enAttente > 0,
            label: Text('${d.enAttente}'),
            child: AnimatedSwitcher(duration: Mouvement.normal, child: Icon(icone, key: ValueKey(icone), color: couleur)),
          ),
        );
      },
    );
  }
}

/// Grille adaptative : 1 colonne sur téléphone, 2 à 4 sur grand écran
class Grille extends StatelessWidget {
  const Grille({super.key, required this.enfants, this.largeurMin = 260, this.espace = 12});
  final List<Widget> enfants;
  final double largeurMin;
  final double espace;

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(builder: (context, c) {
      // Peu d'éléments (3 tuiles) : ils occupent toute la largeur plutôt que de laisser un trou
      final colonnes = (c.maxWidth / largeurMin).floor().clamp(1, enfants.length.clamp(2, 4));
      final largeur = (c.maxWidth - espace * (colonnes - 1)) / colonnes;
      return Wrap(spacing: espace, runSpacing: espace, children: [for (final e in enfants) SizedBox(width: largeur, child: e)]);
    });
  }
}
