/// Comptes utilisateurs (js/views/comptes.js) — Directeur général, maintenance, concepteurs.
///
/// Sécurité (renforcée dans l'application native) :
///   - pas d'inscription libre : seule la direction crée les accès, et TOUJOURS sur le serveur
///     (fonction gerer-comptes : le serveur revérifie les droits, journalise et peut refuser) ;
///   - mot de passe temporaire tiré par le cœur C (hasard cryptographique, sans biais de modulo),
///     affiché UNE fois, jamais copié dans le presse-papiers, à changer à la première connexion ;
///   - après réinitialisation, l'ancienne empreinte est effacée de cet appareil : l'ancien mot de passe
///     ne fonctionne plus, même hors ligne ;
///   - un compte est DÉSACTIVÉ (jamais supprimé) : l'historique « qui a fait quoi » est conservé ;
///   - le compte de maintenance n'est visible et géré que par la maintenance.
library;

import 'package:btp_noyau/btp_noyau.dart';
import 'package:material_ui/material_ui.dart';

import '../../../donnees/depot.dart';
import '../../../donnees/droits.g.dart';
import '../../../outils/format.dart';
import '../../../services/serveur.dart';
import '../../../services/session.dart';
import '../../composants/animations.dart';
import '../../composants/elements.dart';
import '../../composants/formulaire.dart';
import '../../composants/page.dart';
import '../../theme.dart';

const _alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789@#%+=!?';

/// Mot de passe temporaire de 12 caractères : octets du cœur C, tirage par rejet (aucun caractère favorisé)
String motDePasseTemporaire([int longueur = 12]) {
  final limite = 256 - 256 % _alphabet.length;
  while (true) {
    final b = StringBuffer();
    while (b.length < longueur) {
      for (final o in Noyau.instance.aleatoire(longueur * 2)) {
        if (o < limite && b.length < longueur) b.write(_alphabet[o % _alphabet.length]);
      }
    }
    final mdp = b.toString();
    if (Noyau.instance.soliditeMotDePasse(mdp).isEmpty) return mdp;
  }
}

/// Montre UNE SEULE FOIS un mot de passe temporaire (à transmettre en main propre ; jamais gardé)
Future<void> montrerMotDePasse(BuildContext context, String nom, String identifiant, String mdp, {String? code, String? titre}) => showDialog<void>(
      context: context,
      barrierDismissible: false,
      builder: (ctx) => AlertDialog(
        icon: Icon(Icons.key_rounded, color: ctx.c.info),
        title: Text(titre ?? 'Mot de passe temporaire'),
        content: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 420), child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text('Transmettez ces informations à $nom en main propre (pas par WhatsApp). Le mot de passe ne sera plus affiché ensuite ; il devra être changé à la première connexion.'),
          const SizedBox(height: 16),
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(color: ctx.c.surface2, borderRadius: BorderRadius.circular(Mesures.rayonPetit)),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              if (code != null) ...[
                Text('Code entreprise', style: ctx.t.bodySmall),
                Text(code, style: const TextStyle(fontFamily: 'monospace', fontSize: 16, fontWeight: FontWeight.w700)),
                const SizedBox(height: 10),
              ],
              Text('Identifiant', style: ctx.t.bodySmall),
              Text(identifiant, style: const TextStyle(fontFamily: 'monospace', fontSize: 16, fontWeight: FontWeight.w700)),
              const SizedBox(height: 10),
              Text('Mot de passe', style: ctx.t.bodySmall),
              SelectableText(mdp, style: const TextStyle(fontFamily: 'monospace', fontSize: 20, fontWeight: FontWeight.w800, letterSpacing: 1.5)),
            ]),
          ),
        ])),
        actions: [FilledButton(onPressed: () => Navigator.pop(ctx), child: const Text('C\'est transmis'))],
      ),
    );

class EcranComptes extends StatefulWidget {
  const EcranComptes({super.key});
  @override
  State<EcranComptes> createState() => _EcranComptesState();
}

class _EcranComptesState extends State<EcranComptes> {
  final _recherche = TextEditingController();
  List<Map<String, dynamic>> _acces = const [];

  @override
  void initState() {
    super.initState();
    _chargerAcces();
  }

  Future<void> _chargerAcces() async {
    final s = Session.instance;
    if (s.utilisateur?['role'] != 'dg' || !ServeurBtp.instance.estConnecte) return;
    try {
      final l = await ServeurBtp.instance.lireTable('acces_support', ordre: 'demande_le', limite: 50);
      if (mounted) setState(() => _acces = l);
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: Listenable.merge([Session.instance, _recherche]),
      builder: (context, _) {
        final s = Session.instance;
        final moi = s.utilisateur!;
        final estDev = moi['role'] == 'developpeur';
        final t = _recherche.text.trim().toLowerCase();
        final visibles = s.comptes.where((u) => estDev || u['role'] != 'developpeur').toList()..sort((a, b) => '${a['nom']}'.compareTo('${b['nom']}'));
        final filtres = visibles.where((u) => t.isEmpty || '${u['nom']} ${u['identifiant']} ${u['fonction']}'.toLowerCase().contains(t)).toList();
        final poles = {for (final r in roles.values) r.pole};
        final maintenant = DateTime.now();
        final enAttente = _acces.where((a) => a['statut'] == 'demande').toList();
        final actifs = _acces.where((a) => a['statut'] == 'accorde' && (DateTime.tryParse('${a['expire_le']}')?.isAfter(maintenant) ?? false)).toList();
        var i = 0;
        return PageBtp(
          titre: 'Comptes utilisateurs',
          sousTitre: 'Un compte par personne, jamais de mot de passe partagé',
          boutonFlottant: FloatingActionButton.extended(onPressed: () => _editer(context, null), icon: const Icon(Icons.person_add_alt_1_rounded), label: const Text('Nouveau compte')),
          enfants: [
            if (enAttente.isNotEmpty || actifs.isNotEmpty) ...[_CarteSupport(enAttente: enAttente, actifs: actifs, onChange: _chargerAcces), const SizedBox(height: 16)],
            Grille(largeurMin: 220, enfants: [
              Apparition(child: TuileKpi(libelle: 'Comptes actifs', icone: Icons.verified_user_outlined, ton: Ton.ok, valeur: visibles.where((u) => u['actif'] != false).length.toDouble(), format: (v) => nombre(v))),
              Apparition(index: 1, child: TuileKpi(libelle: 'Désactivés', icone: Icons.person_off_outlined, valeur: visibles.where((u) => u['actif'] == false).length.toDouble(), format: (v) => nombre(v))),
              Apparition(index: 2, child: TuileKpi(libelle: 'Mot de passe à changer', icone: Icons.key_rounded, ton: Ton.info, valeur: visibles.where((u) => u['doitChangerMdp'] == true).length.toDouble(), format: (v) => nombre(v))),
            ]),
            const SizedBox(height: 16),
            TextField(controller: _recherche, decoration: const InputDecoration(prefixIcon: Icon(Icons.search_rounded), hintText: 'Rechercher un nom, un identifiant, une fonction')),
            const SizedBox(height: 8),
            if (filtres.isEmpty) const EtatVide(icone: Icons.group_outlined, titre: 'Aucun compte', texte: 'Aucun compte ne correspond à la recherche.'),
            for (final pole in poles)
              if (filtres.any((u) => roles[u['role']]?.pole == pole)) ...[
                const SizedBox(height: 12),
                TitreSection(pole, sousTitre: '${filtres.where((u) => roles[u['role']]?.pole == pole).length} compte(s)'),
                Carte(padding: EdgeInsets.zero, child: Column(children: [
                  for (final u in filtres.where((u) => roles[u['role']]?.pole == pole))
                    Apparition(index: i++, child: _LigneCompte(u: u, onTap: () => _gerer(context, u))),
                ])),
              ],
            if (moi['role'] == 'dg') ...[const SizedBox(height: 20), _CarteConservation()],
          ],
        );
      },
    );
  }

  List<MapEntry<String, InfoRole>> _rolesAttribuables() {
    final r = Session.instance.utilisateur?['role'];
    return roles.entries.where((e) => r == 'concepteur' ? e.key == 'concepteur' : e.key != 'concepteur' && (r == 'developpeur' || e.key != 'developpeur')).toList();
  }

  Future<void> _editer(BuildContext context, Map<String, dynamic>? u) async {
    if (!ServeurBtp.instance.estConnecte) {
      message(context, 'Connexion au serveur nécessaire : les comptes sont créés et modifiés sur le serveur.', erreur: true);
      return;
    }
    final r = await showModalBottomSheet<Map<String, dynamic>>(
      context: context, isScrollControlled: true, useSafeArea: true, constraints: const BoxConstraints(maxWidth: 680),
      builder: (_) => _FormulaireCompte(u: u, roles: _rolesAttribuables(), chantiers: Depot.instance.lister('chantiers')),
    );
    if (r == null || !context.mounted) return;
    final s = Session.instance;
    if (u == null) {
      final mdp = motDePasseTemporaire();
      final id = nouvelId('usr');
      final ok = await _appeler(context, {'action': 'creer_compte', 'motDePasse': mdp,
        'compte': {'local_id': id, 'identifiant': r['identifiant'], 'nom': r['nom'], 'fonction': r['fonction'], 'role': r['role'], 'chantiers': r['chantiers']}});
      if (!ok || !context.mounted) return;
      await s.compteModifie({'id': id, 'identifiant': r['identifiant'], 'nom': r['nom'], 'fonction': r['fonction'], 'role': r['role'], 'chantiers': r['chantiers'],
        'actif': true, 'doitChangerMdp': true});
      await Depot.instance.journaliser('utilisateurs', id, 'Compte créé : ${r['nom']} (${roles[r['role']]?.libelle})');
      if (context.mounted) await _montrerMotDePasse(context, '${r['nom']}', '${r['identifiant']}', mdp);
    } else {
      if (u['id'] == s.utilisateur?['id'] && r['role'] != u['role']) { message(context, 'Vous ne pouvez pas changer votre propre rôle', erreur: true); return; }
      final apres = {...u, 'nom': r['nom'], 'fonction': r['fonction'], 'role': r['role'], 'chantiers': r['chantiers']};
      if (await _majServeur(context, apres) && context.mounted) {
        await s.compteModifie(apres);
        await Depot.instance.journaliser('utilisateurs', '${u['id']}', 'Compte modifié : ${r['nom']}');
        if (context.mounted) message(context, 'Compte enregistré', succes: true);
      }
    }
  }

  Future<void> _gerer(BuildContext context, Map<String, dynamic> u) async {
    final s = Session.instance;
    final soiMeme = u['id'] == s.utilisateur?['id'];
    final bloque = ((u['bloqueJusqua'] as num?) ?? 0) > DateTime.now().millisecondsSinceEpoch;
    final choix = await showModalBottomSheet<String>(
      context: context, useSafeArea: true, constraints: const BoxConstraints(maxWidth: 560),
      builder: (ctx) => SafeArea(child: Padding(
        padding: const EdgeInsets.fromLTRB(8, 0, 8, 12),
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          ListTile(leading: Avatar(u['nom'] as String?, taille: 44), title: Text('${u['nom']}', style: ctx.t.titleMedium),
              subtitle: Text('${u['fonction'] ?? roles[u['role']]?.libelle} · ${u['identifiant']}')),
          const Divider(),
          ListTile(leading: const Icon(Icons.edit_outlined), title: const Text('Modifier (nom, fonction, rôle, chantiers)'), onTap: () => Navigator.pop(ctx, 'modifier')),
          ListTile(leading: const Icon(Icons.key_rounded), title: const Text('Réinitialiser le mot de passe'), onTap: () => Navigator.pop(ctx, 'reinit')),
          if (bloque) ListTile(leading: const Icon(Icons.lock_open_rounded), title: const Text('Débloquer sur cet appareil'), onTap: () => Navigator.pop(ctx, 'debloquer')),
          if (!soiMeme)
            ListTile(
              leading: Icon(u['actif'] == false ? Icons.check_circle_outline_rounded : Icons.person_off_outlined, color: u['actif'] == false ? ctx.c.ok : ctx.c.critique),
              title: Text(u['actif'] == false ? 'Réactiver le compte' : 'Désactiver le compte', style: TextStyle(color: u['actif'] == false ? ctx.c.ok : ctx.c.critique)),
              onTap: () => Navigator.pop(ctx, 'activer'),
            ),
        ]),
      )),
    );
    if (choix == null || !context.mounted) return;
    switch (choix) {
      case 'modifier':
        await _editer(context, u);
      case 'reinit':
        if (!ServeurBtp.instance.estConnecte) { message(context, 'Connexion au serveur nécessaire.', erreur: true); return; }
        if (!await confirmer(context, 'Réinitialiser le mot de passe ?', 'Un nouveau mot de passe temporaire est créé pour ${u['nom']}. L\'ancien ne fonctionnera plus.', oui: 'Réinitialiser') || !context.mounted) return;
        final mdp = motDePasseTemporaire();
        if (!await _appeler(context, {'action': 'reinit_mdp', 'local_id': u['id'], 'motDePasse': mdp}) || !context.mounted) return;
        await s.compteModifie({'id': u['id'], 'mdp': null, 'doitChangerMdp': true, 'tentativesEchouees': 0, 'bloqueJusqua': null});
        await Depot.instance.journaliser('utilisateurs', '${u['id']}', 'Mot de passe réinitialisé : ${u['nom']}');
        if (context.mounted) await _montrerMotDePasse(context, '${u['nom']}', '${u['identifiant']}', mdp);
      case 'debloquer':
        await s.compteModifie({'id': u['id'], 'tentativesEchouees': 0, 'bloqueJusqua': null});
        await Depot.instance.journaliser('utilisateurs', '${u['id']}', 'Compte débloqué : ${u['nom']}');
        if (context.mounted) message(context, 'Compte débloqué', succes: true);
      case 'activer':
        final activer = u['actif'] == false;
        if (!activer && !await confirmer(context, 'Désactiver le compte ?', '${u['nom']} ne pourra plus se connecter, sur aucun appareil. Son historique est conservé.', oui: 'Désactiver', danger: true)) return;
        if (!context.mounted) return;
        final apres = {...u, 'actif': activer};
        if (await _majServeur(context, apres)) {
          await s.compteModifie(apres);
          await Depot.instance.journaliser('utilisateurs', '${u['id']}', 'Compte ${activer ? 'réactivé' : 'désactivé'} : ${u['nom']}');
          if (context.mounted) message(context, activer ? 'Compte réactivé' : 'Compte désactivé', succes: true);
        }
    }
  }

  Future<bool> _majServeur(BuildContext context, Map<String, dynamic> u) {
    if (!ServeurBtp.instance.estConnecte) {
      message(context, 'Connexion au serveur nécessaire.', erreur: true);
      return Future.value(false);
    }
    return _appeler(context, {'action': 'maj_compte', 'compte': {'local_id': u['id'], 'nom': u['nom'], 'fonction': u['fonction'] ?? '', 'role': u['role'],
      'chantiers': u['chantiers'] ?? [], 'actif': u['actif'] != false}});
  }

  Future<bool> _appeler(BuildContext context, Map<String, dynamic> corps) async {
    try {
      await ServeurBtp.instance.fonction('gerer-comptes', corps);
      return true;
    } catch (e) {
      if (context.mounted) message(context, e is ErreurServeur ? e.message : 'Le serveur n\'a pas répondu.', erreur: true);
      return false;
    }
  }

  /// Affiche UNE SEULE FOIS le mot de passe temporaire (pas de copie : le presse-papiers est lisible par d'autres applications)
  Future<void> _montrerMotDePasse(BuildContext context, String nom, String identifiant, String mdp) => montrerMotDePasse(context, nom, identifiant, mdp);
}

class _LigneCompte extends StatelessWidget {
  const _LigneCompte({required this.u, required this.onTap});
  final Map<String, dynamic> u;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final bloque = ((u['bloqueJusqua'] as num?) ?? 0) > DateTime.now().millisecondsSinceEpoch;
    final inactif = u['actif'] == false;
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
        child: Row(children: [
          Opacity(opacity: inactif ? .4 : 1, child: Avatar(u['nom'] as String?, taille: 42)),
          const SizedBox(width: 12),
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('${u['nom']}', style: context.t.titleSmall?.copyWith(fontWeight: FontWeight.w700, color: inactif ? context.c.texteDoux : null)),
            Text('${'${u['fonction'] ?? ''}'.isNotEmpty ? u['fonction'] : roles[u['role']]?.libelle} · ${u['identifiant']}', style: context.t.bodySmall, maxLines: 1, overflow: TextOverflow.ellipsis),
            Text(u['derniereConnexion'] != null ? 'Dernière connexion ${ilYa(u['derniereConnexion'])}' : 'Jamais connecté sur cet appareil', style: context.t.bodySmall),
          ])),
          inactif ? const Pastille('Désactivé', icone: Icons.block_rounded, petite: true)
              : bloque ? const Pastille('Bloqué', ton: Ton.critique, icone: Icons.lock_outline_rounded, petite: true)
              : u['doitChangerMdp'] == true ? const Pastille('Mdp temporaire', ton: Ton.info, icone: Icons.key_rounded, petite: true)
              : const Pastille('Actif', ton: Ton.ok, icone: Icons.check_rounded, petite: true),
          const SizedBox(width: 4),
          Icon(Icons.chevron_right_rounded, color: context.c.texteDoux),
        ]),
      ),
    );
  }
}

class _FormulaireCompte extends StatefulWidget {
  const _FormulaireCompte({this.u, required this.roles, required this.chantiers});
  final Map<String, dynamic>? u;
  final List<MapEntry<String, InfoRole>> roles;
  final List<Map<String, dynamic>> chantiers;
  @override
  State<_FormulaireCompte> createState() => _FormulaireCompteState();
}

class _FormulaireCompteState extends State<_FormulaireCompte> {
  final _cle = GlobalKey<FormState>();
  late final _nom = TextEditingController(text: '${widget.u?['nom'] ?? ''}');
  late final _fonction = TextEditingController(text: '${widget.u?['fonction'] ?? ''}');
  late final _identifiant = TextEditingController(text: '${widget.u?['identifiant'] ?? ''}');
  late String? _role = widget.roles.any((e) => e.key == widget.u?['role']) ? widget.u!['role'] as String : null;
  late final Set<String> _chantiers = {...((widget.u?['chantiers'] as List?) ?? const []).map((e) => '$e')};

  @override
  Widget build(BuildContext context) {
    final nouveau = widget.u == null;
    final voitTout = _role != null && (droits['voirTousChantiers'] ?? const []).contains(_role);
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 24),
        child: Form(
          key: _cle,
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text(nouveau ? 'Nouveau compte' : '${widget.u!['nom']}', style: context.t.titleLarge),
            const SizedBox(height: 16),
            TextFormField(controller: _nom, maxLength: 80, decoration: const InputDecoration(labelText: 'Nom complet', counterText: ''),
                validator: (v) => (v ?? '').trim().length < 2 ? 'Obligatoire' : null),
            const SizedBox(height: 12),
            TextFormField(controller: _fonction, maxLength: 80, decoration: const InputDecoration(labelText: 'Fonction affichée', hintText: 'Ex. Chef d\'équipe coffreurs', counterText: ''),
                validator: (v) => (v ?? '').trim().isEmpty ? 'Obligatoire' : null),
            const SizedBox(height: 12),
            TextFormField(
              controller: _identifiant, readOnly: !nouveau, maxLength: 40, autocorrect: false,
              decoration: InputDecoration(labelText: 'Identifiant de connexion', hintText: 'ex. chef.mballa', counterText: '', suffixIcon: nouveau ? null : const Icon(Icons.lock_outline_rounded, size: 18)),
              validator: (v) {
                if (!nouveau) return null;
                final id = (v ?? '').trim().toLowerCase();
                if (!RegExp(r'^[a-z0-9._-]{3,40}$').hasMatch(id)) return '3 à 40 caractères : minuscules, chiffres, point, tiret';
                if (Session.instance.comptes.any((u) => u['identifiant'] == id)) return 'Cet identifiant est déjà utilisé';
                return null;
              },
            ),
            const SizedBox(height: 12),
            DropdownButtonFormField<String>(
              initialValue: _role, isExpanded: true, decoration: const InputDecoration(labelText: 'Rôle (droits)'),
              items: [for (final e in widget.roles) DropdownMenuItem(value: e.key, child: Text('${e.value.libelle} — ${e.value.pole}', overflow: TextOverflow.ellipsis))],
              onChanged: (v) => setState(() => _role = v), validator: (v) => v == null ? 'Obligatoire' : null,
            ),
            const SizedBox(height: 16),
            Text('Chantiers', style: context.t.titleSmall),
            Text(voitTout ? 'Ce rôle voit déjà tous les chantiers.' : 'La personne ne verra que les chantiers cochés.', style: context.t.bodySmall),
            const SizedBox(height: 8),
            AnimatedOpacity(
              duration: Mouvement.normal, opacity: voitTout ? .45 : 1,
              child: Wrap(spacing: 8, runSpacing: 8, children: [
                for (final c in widget.chantiers)
                  FilterChip(
                    label: Text('${c['nom']}'), selected: _chantiers.contains(c['id']),
                    onSelected: (o) => setState(() => o ? _chantiers.add(c['id'] as String) : _chantiers.remove(c['id'])),
                  ),
              ]),
            ),
            const SizedBox(height: 20),
            BoutonAction(texte: nouveau ? 'Créer le compte' : 'Enregistrer', icone: Icons.check_rounded, onPressed: () async {
              if (!(_cle.currentState?.validate() ?? false)) return;
              Navigator.pop(context, {
                'nom': _nom.text.trim(), 'fonction': _fonction.text.trim(), 'identifiant': _identifiant.text.trim().toLowerCase(), 'role': _role,
                'chantiers': [for (final c in widget.chantiers) if (_chantiers.contains(c['id'])) c['id']],
              });
            }),
          ]),
        ),
      ),
    );
  }
}

/// DG : demandes d'accès support des concepteurs (aucun accès sans son accord, tout est journalisé)
class _CarteSupport extends StatelessWidget {
  const _CarteSupport({required this.enAttente, required this.actifs, required this.onChange});
  final List<Map<String, dynamic>> enAttente, actifs;
  final Future<void> Function() onChange;

  Future<void> _rpc(BuildContext context, String nom, Map<String, dynamic> p, String ok) async {
    try {
      await ServeurBtp.instance.rpc(nom, p);
      if (context.mounted) message(context, ok, succes: true);
      await onChange();
    } catch (e) {
      if (context.mounted) message(context, e is ErreurServeur ? e.message : '$e', erreur: true);
    }
  }

  @override
  Widget build(BuildContext context) => Carte(
        bordure: context.c.info,
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(children: [Icon(Icons.shield_outlined, color: context.c.info), const SizedBox(width: 8), Text('Accès support des concepteurs', style: context.t.titleMedium)]),
          const SizedBox(height: 6),
          Text('Les concepteurs n\'ont AUCUN accès à votre entreprise sans votre accord. Pendant un accès accordé, ils voient la liste des comptes '
              'et peuvent redonner un mot de passe temporaire. Tout est journalisé.', style: context.t.bodySmall),
          for (final a in enAttente)
            ListTile(
              contentPadding: EdgeInsets.zero, leading: const Icon(Icons.key_rounded),
              title: Text('${a['concepteur_nom']} demande un accès de ${a['duree_heures']} h'),
              subtitle: Text('Motif : ${a['motif']} · ${dateFr(a['demande_le'])} ${heure(a['demande_le'])}'),
              trailing: Wrap(spacing: 6, children: [
                OutlinedButton(onPressed: () => _rpc(context, 'decider_acces_support', {'p_id': a['id'], 'p_accorde': false}, 'Demande refusée'), child: const Text('Refuser')),
                FilledButton(onPressed: () => _rpc(context, 'decider_acces_support', {'p_id': a['id'], 'p_accorde': true}, 'Accès accordé'), child: const Text('Accorder')),
              ]),
            ),
          for (final a in actifs)
            ListTile(
              contentPadding: EdgeInsets.zero, leading: Icon(Icons.check_circle_outline_rounded, color: context.c.ok),
              title: Text('Accès en cours : ${a['concepteur_nom']}'),
              subtitle: Text('Jusqu\'au ${dateFr(a['expire_le'])} ${heure(a['expire_le'])} · ${a['motif']}'),
              trailing: TextButton(
                onPressed: () async {
                  if (await confirmer(context, 'Retirer l\'accès support ?', 'Le concepteur perd l\'accès immédiatement.', oui: 'Retirer', danger: true) && context.mounted) {
                    await _rpc(context, 'retirer_acces_support', {'p_id': a['id']}, 'Accès retiré');
                  }
                },
                child: Text('Retirer', style: TextStyle(color: context.c.critique)),
              ),
            ),
        ]),
      );
}

/// DG : durée de conservation des messages (loi camerounaise sur les données personnelles)
class _CarteConservation extends StatelessWidget {
  @override
  Widget build(BuildContext context) => Carte(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(children: [const Icon(Icons.forum_outlined), const SizedBox(width: 8), Text('Conservation des messages', style: context.t.titleMedium)]),
        const SizedBox(height: 6),
        Text('Ne gardez pas les données plus longtemps que nécessaire : effacez les messages, vocaux et documents de la messagerie plus anciens '
            'que la durée choisie (définitif, inscrit au journal).', style: context.t.bodySmall),
        const SizedBox(height: 10),
        Align(alignment: Alignment.centerLeft, child: OutlinedButton.icon(
          icon: const Icon(Icons.delete_sweep_outlined), label: const Text('Effacer les anciens messages…'),
          onPressed: () async {
            final v = await demanderFormulaire(context, titre: 'Effacer les anciens messages', ok: 'Effacer définitivement', icone: Icons.delete_sweep_outlined, champs: [
              const ChampChoix('mois', 'Effacer les messages de plus de', {'6': '6 mois', '12': '12 mois', '24': '24 mois', '36': '36 mois', '60': '60 mois'}, initial: '24'),
              const ChampInfo('Les messages, vocaux et fichiers plus anciens sont effacés pour tout le monde. Cette action est définitive.', sensible: true),
            ]);
            if (v == null || !context.mounted) return;
            try {
              final r = await ServeurBtp.instance.fonction('gerer-comptes', {'action': 'purger_messagerie', 'mois': int.parse('${v['mois']}')});
              if (context.mounted) message(context, '${(r as Map?)?['messages'] ?? 0} message(s) et ${r?['fichiers'] ?? 0} fichier(s) effacés', succes: true);
            } catch (e) {
              if (context.mounted) message(context, e is ErreurServeur ? e.message : 'Le serveur n\'a pas répondu.', erreur: true);
            }
          },
        )),
      ]));
}
