/// Coquille de l'application : barre latérale bleu nuit sur grand écran (Windows, tablette),
/// barre du bas + feuille « Plus » sur téléphone. Indicateur de synchronisation toujours visible.
library;

import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:go_router/go_router.dart';

import '../../donnees/appels.dart';
import '../../donnees/assistant.dart';
import '../../donnees/depot.dart';
import '../../donnees/droits.g.dart';
import '../../donnees/messagerie.dart';
import '../../services/serveur.dart';
import '../../services/session.dart';
import '../composants/animations.dart';
import '../composants/ecran_appel.dart';
import '../composants/elements.dart';
import '../composants/logo.dart';
import '../theme.dart';
import 'menu.dart';

class Coquille extends StatefulWidget {
  const Coquille({super.key, required this.chemin, required this.child});
  final String chemin;
  final Widget child;

  @override
  State<Coquille> createState() => _CoquilleState();
}

class _CoquilleState extends State<Coquille> {
  StreamSubscription<AvisSynchro>? _avis;

  @override
  void initState() {
    super.initState();
    _avis = Depot.instance.avis.listen((a) { if (mounted) message(context, a.texte, erreur: a.erreur); });
    // Messagerie et appels : démarrés dès que le serveur est joignable (nouveaux messages, appels entrants)
    Messagerie.instance.sourceChantiers = () => Depot.instance.lister('chantiers');
    ServeurBtp.instance.addListener(_demarrerTempsReel);
    _demarrerTempsReel();
  }

  void _demarrerTempsReel() {
    if (!ServeurBtp.instance.estConnecte || Session.instance.utilisateur == null) return;
    Messagerie.instance.demarrer().then((_) => Appels.instance.demarrer()).catchError((Object _) {});
  }

  @override
  void dispose() {
    ServeurBtp.instance.removeListener(_demarrerTempsReel);
    _avis?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final s = Session.instance;
    final actif = entreeActive(widget.chemin);
    // L'assistant sait quel écran expliquer (« Expliquer cet écran ») : le dernier ouvert avant lui
    if (actif != 'assistant' && actif.isNotEmpty) {
      Assistant.instance
        ..ecranPrecedent = actif
        ..libelleEcranPrecedent = actif == 'parametres' ? 'Mon compte' : menu.where((m) => m.chemin == actif).firstOrNull?.texte ?? actif;
    }
    if (context.large) {
      return CoucheAppel(child: Scaffold(
        body: Row(children: [
          _BarreLaterale(actif: actif),
          Expanded(child: widget.child),
        ]),
      ));
    }
    final mobiles = entreesMobiles(s);
    final index = mobiles.indexWhere((m) => m.chemin == actif);
    // Dans une conversation (téléphone) : plein écran, sans barre du bas (comme WhatsApp)
    final pleinEcran = widget.chemin.startsWith('/messagerie/');
    return CoucheAppel(child: Scaffold(
      body: widget.child,
      bottomNavigationBar: pleinEcran ? null : NavigationBar(
        selectedIndex: index < 0 ? mobiles.length : index,
        onDestinationSelected: (i) {
          if (i == mobiles.length) {
            _feuillePlus(context);
          } else {
            context.go('/${mobiles[i].chemin}');
          }
        },
        destinations: [
          for (final m in mobiles)
            NavigationDestination(icon: _IconeMenu(m.chemin, Icon(m.icone)), selectedIcon: _IconeMenu(m.chemin, Icon(m.iconeActive)), label: m.court),
          const NavigationDestination(icon: Icon(Icons.grid_view_outlined), selectedIcon: Icon(Icons.grid_view_rounded), label: 'Plus'),
        ],
      ),
    ));
  }

  void _feuillePlus(BuildContext context) {
    final s = Session.instance;
    final u = s.utilisateur!;
    final autres = entreesVisibles(s);
    showModalBottomSheet<void>(
      context: context,
      useSafeArea: true,
      isScrollControlled: true,
      builder: (c) => DraggableScrollableSheet(
        expand: false,
        initialChildSize: .62,
        maxChildSize: .92,
        builder: (c, defilement) => ListView(controller: defilement, padding: const EdgeInsets.fromLTRB(16, 0, 16, 24), children: [
          Carte(
            onTap: () { Navigator.pop(c); context.go('/parametres'); },
            child: Row(children: [
              Avatar(u['nom'] as String?, taille: 48),
              const SizedBox(width: 14),
              Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('${u['nom']}', style: c.t.titleMedium),
                Text(Session.posteDe(u), style: c.t.bodySmall),
              ])),
              const Icon(Icons.settings_outlined),
            ]),
          ),
          const SizedBox(height: 16),
          GridView.count(
            crossAxisCount: 3, shrinkWrap: true, physics: const NeverScrollableScrollPhysics(),
            mainAxisSpacing: 10, crossAxisSpacing: 10, childAspectRatio: 1.05,
            children: [
              for (final (i, m) in autres.indexed)
                Apparition(index: i, child: _TuileMenu(entree: m, onTap: () { Navigator.pop(c); context.go('/${m.chemin}'); })),
              Apparition(index: autres.length, child: _TuileMenu(
                entree: EntreeMenu('assistant', Icons.auto_awesome_outlined, Icons.auto_awesome, 'Assistant IA', 'Assistant', (_, _) => true),
                onTap: () { Navigator.pop(c); context.go('/assistant'); })),
            ],
          ),
        ]),
      ),
    );
  }
}

class _TuileMenu extends StatelessWidget {
  const _TuileMenu({required this.entree, required this.onTap});
  final EntreeMenu entree;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Carte(
      onTap: onTap,
      padding: const EdgeInsets.all(10),
      child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
        Container(
          padding: const EdgeInsets.all(10),
          decoration: BoxDecoration(color: context.c.accentDoux, borderRadius: BorderRadius.circular(14)),
          child: Icon(entree.iconeActive, color: Theme.of(context).colorScheme.primary),
        ),
        const SizedBox(height: 8),
        Text(entree.court, textAlign: TextAlign.center, maxLines: 1, overflow: TextOverflow.ellipsis, style: context.t.labelLarge),
      ]),
    );
  }
}

/// Barre latérale bleu nuit (grand écran)
class _BarreLaterale extends StatelessWidget {
  const _BarreLaterale({required this.actif});
  final String actif;

  @override
  Widget build(BuildContext context) {
    final s = Session.instance;
    final u = s.utilisateur!;
    final entrees = entreesVisibles(s);
    return Container(
      width: 264,
      decoration: const BoxDecoration(
        gradient: LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [Marque.encreClaire, Marque.encre]),
      ),
      child: SafeArea(
        child: Column(children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(18, 18, 18, 8),
            child: Row(children: [
              const LogoBtp(taille: 40, anime: false),
              const SizedBox(width: 12),
              Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(s.entreprise?.sigle ?? '', maxLines: 1, overflow: TextOverflow.ellipsis,
                    style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 16)),
                const Text('Build Tracking Pro', style: TextStyle(color: Colors.white60, fontSize: 12)),
              ])),
            ]),
          ),
          const _IndicateurSynchro(clair: true),
          Expanded(
            child: ListView(padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6), children: [
              for (final m in entrees) _LienLateral(entree: m, actif: actif == m.chemin),
              _LienLateral(
                entree: EntreeMenu('assistant', Icons.auto_awesome_outlined, Icons.auto_awesome, 'Assistant IA', 'Assistant', (_, _) => true),
                actif: actif == 'assistant'),
            ]),
          ),
          Padding(
            padding: const EdgeInsets.all(10),
            child: Material(
              color: actif == 'parametres' ? Colors.white.withValues(alpha: .12) : Colors.transparent,
              borderRadius: BorderRadius.circular(14),
              child: InkWell(
                borderRadius: BorderRadius.circular(14),
                onTap: () => context.go('/parametres'),
                child: Padding(
                  padding: const EdgeInsets.all(10),
                  child: Row(children: [
                    Avatar(u['nom'] as String?, taille: 38),
                    const SizedBox(width: 10),
                    Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text('${u['nom']}', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700)),
                      Text(Session.posteDe(u).isEmpty ? roles[u['role']]?.libelle ?? '' : Session.posteDe(u),
                          maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Colors.white60, fontSize: 12)),
                    ])),
                    const Icon(Icons.settings_outlined, color: Colors.white70, size: 20),
                  ]),
                ),
              ),
            ),
          ),
        ]),
      ),
    );
  }
}

class _LienLateral extends StatefulWidget {
  const _LienLateral({required this.entree, required this.actif});
  final EntreeMenu entree;
  final bool actif;

  @override
  State<_LienLateral> createState() => _LienLateralState();
}

class _LienLateralState extends State<_LienLateral> {
  bool _survol = false;

  @override
  Widget build(BuildContext context) {
    final accent = Theme.of(context).colorScheme.primary;
    final a = widget.actif;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 2),
      child: MouseRegion(
        onEnter: (_) => setState(() => _survol = true),
        onExit: (_) => setState(() => _survol = false),
        child: GestureDetector(
          onTap: () => context.go('/${widget.entree.chemin}'),
          child: AnimatedContainer(
            duration: Mouvement.rapide,
            curve: Curves.easeOut,
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
            decoration: BoxDecoration(
              color: a ? accent.withValues(alpha: .22) : _survol ? Colors.white.withValues(alpha: .07) : Colors.transparent,
              borderRadius: BorderRadius.circular(12),
            ),
            child: Row(children: [
              AnimatedContainer(
                duration: Mouvement.normal,
                width: 3, height: a ? 20 : 0,
                margin: const EdgeInsets.only(right: 10),
                decoration: BoxDecoration(color: accent, borderRadius: BorderRadius.circular(2)),
              ),
              _IconeMenu(widget.entree.chemin, Icon(a ? widget.entree.iconeActive : widget.entree.icone, size: 21, color: a ? Colors.white : Colors.white70)),
              const SizedBox(width: 12),
              Expanded(child: Text(widget.entree.texte, maxLines: 1, overflow: TextOverflow.ellipsis,
                  style: TextStyle(color: a ? Colors.white : Colors.white.withValues(alpha: .78), fontWeight: a ? FontWeight.w700 : FontWeight.w500))),
            ]),
          ),
        ),
      ),
    );
  }
}

/// Pastille d'état de la synchronisation (en ligne, envoi, en attente, hors ligne)
class _IndicateurSynchro extends StatelessWidget {
  const _IndicateurSynchro({this.clair = false});
  final bool clair;

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: Depot.instance,
      builder: (context, _) {
        final d = Depot.instance;
        final (texte, icone, ton) = switch (d.etat) {
          EtatSynchro.ok => ('À jour', Icons.cloud_done_outlined, Ton.ok),
          EtatSynchro.envoi => ('Synchronisation…', Icons.cloud_sync_outlined, Ton.info),
          EtatSynchro.attente => ('${d.enAttente} en attente d\'envoi', Icons.cloud_upload_outlined, Ton.attention),
          EtatSynchro.horsLigne => ('Hors ligne : tout est gardé', Icons.cloud_off_outlined, Ton.attention),
          EtatSynchro.local => ('Sur cet appareil', Icons.smartphone_outlined, Ton.neutre),
        };
        return Padding(
          padding: const EdgeInsets.fromLTRB(16, 6, 16, 6),
          child: GestureDetector(
            onTap: d.synchroniser,
            child: AnimatedSwitcher(
              duration: Mouvement.normal,
              child: Align(key: ValueKey(texte), alignment: Alignment.centerLeft, child: Pastille(texte, ton: ton, icone: icone, petite: true)),
            ),
          ),
        );
      },
    );
  }
}

/// Indicateur de synchronisation pour les en-têtes d'écran (téléphone)
class IndicateurSynchro extends StatelessWidget {
  const IndicateurSynchro({super.key});
  @override
  Widget build(BuildContext context) => const _IndicateurSynchro();
}

/// Icône du menu, avec le nombre de messages non lus sur « Messagerie » (mis à jour en temps réel)
class _IconeMenu extends StatelessWidget {
  const _IconeMenu(this.chemin, this.icone);
  final String chemin;
  final Widget icone;

  @override
  Widget build(BuildContext context) {
    if (chemin != 'messagerie') return icone;
    return ListenableBuilder(
      listenable: Messagerie.instance,
      builder: (_, _) {
        final n = Messagerie.instance.nonLusTotal;
        return Badge(isLabelVisible: n > 0, label: Text(n > 99 ? '99+' : '$n'), backgroundColor: const Color(0xFF2F9E44), child: icone);
      },
    );
  }
}
