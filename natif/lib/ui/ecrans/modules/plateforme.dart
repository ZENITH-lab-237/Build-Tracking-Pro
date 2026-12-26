/// Espace CONCEPTEURS (js/views/plateforme.js) — entreprises clientes, en ligne uniquement (droit gererPlateforme).
/// Toutes les entreprises regroupées par GROUPE (maison mère + filiales) avec leurs compteurs, et :
///   - créer une entreprise (éventuellement filiale) : seul le compte du DG est créé, mot de passe montré une fois ;
///   - relier / délier une maison mère, suspendre / réactiver, nouvel accès pour le DG ;
///   - ACCÈS SUPPORT : demande motivée et limitée dans le temps, que le DG accorde ; pendant l'accès, liste des
///     comptes et mot de passe temporaire pour un employé (journalisé chez l'entreprise) ;
///   - sécurité : concepteurs (réinitialiser la double authentification d'un COLLÈGUE), journal de sécurité.
/// Le SERVEUR vérifie lui-même chaque action (fonction gerer-comptes, règles RLS) : un bouton caché ne suffirait pas.
library;

import 'package:material_ui/material_ui.dart';

import '../../../outils/format.dart';
import '../../../services/serveur.dart';
import '../../../services/session.dart';
import '../../composants/animations.dart';
import '../../composants/elements.dart';
import '../../composants/formulaire.dart';
import '../../composants/page.dart';
import '../../theme.dart';
import 'comptes.dart' show montrerMotDePasse, motDePasseTemporaire;

const _libellesJournal = {
  'connexion': 'connexion (double authentification)', 'nouvel_appareil': '⚠ connexion depuis un NOUVEL appareil',
  'creer_entreprise': 'création d\'entreprise', 'lier_filiale': 'lien de filiale', 'suspendre_entreprise': 'entreprise suspendue',
  'reactiver_entreprise': 'entreprise réactivée', 'reinit_dg': 'nouvel accès DG', 'reinit_mfa': 'double authentification réinitialisée',
  'creer_compte': 'nouveau compte concepteur', 'entreprise.creation': 'création d\'entreprise', 'entreprise.lien_filiale': 'lien de filiale',
  'entreprise.suspension': 'entreprise suspendue', 'entreprise.reactivation': 'entreprise réactivée', 'entreprise.reinit_dg': 'nouvel accès DG',
  'compte.creation': 'nouveau compte concepteur', 'compte.reinit_mdp': 'mot de passe réinitialisé', 'support.reinit_mdp': 'mot de passe réinitialisé (accès support)',
};

String normaliserCode(String c) => c.trim().toUpperCase().replaceAll(RegExp(r'\s+'), '');
bool codeValide(String c) => RegExp(r'^[A-Z0-9-]{3,20}$').hasMatch(c);

/// Résumé de l'appareil (système, navigateur ou application, adresse IP) à partir de sa description technique
String resumerAppareil(String t) {
  final systeme = RegExp('Android', caseSensitive: false).hasMatch(t) ? 'Android'
      : RegExp('iPhone|iPad', caseSensitive: false).hasMatch(t) ? 'iPhone'
      : RegExp('Windows', caseSensitive: false).hasMatch(t) ? 'Windows'
      : RegExp('Mac OS', caseSensitive: false).hasMatch(t) ? 'Mac'
      : RegExp('Linux', caseSensitive: false).hasMatch(t) ? 'Linux' : 'appareil inconnu';
  final nav = t.contains('Edg/') ? 'Edge' : t.contains('Chrome/') ? 'Chrome' : t.contains('Firefox/') ? 'Firefox' : t.contains('Safari/') ? 'Safari'
      : t.contains('Dart/') ? 'application native' : '';
  final ip = RegExp(r'^(\d{1,3}(?:\.\d{1,3}){3}|[0-9a-f]*:[0-9a-f:]+)', caseSensitive: false).firstMatch(t)?.group(1);
  return [nav, systeme, if (ip != null) 'IP $ip'].where((x) => x.isNotEmpty).join(' · ');
}

/// Monogramme d'une entreprise : initiales des 3 premiers mots du sigle
String _mono(Object? sigle) {
  final m = '${sigle ?? ''}'.split(RegExp(r'\s+')).where((x) => x.isNotEmpty).map((x) => x[0]).take(3).join().toUpperCase();
  return m.isEmpty ? '?' : m;
}

class EcranPlateforme extends StatefulWidget {
  const EcranPlateforme({super.key});
  @override
  State<EcranPlateforme> createState() => _EcranPlateformeState();
}

class _EcranPlateformeState extends State<EcranPlateforme> {
  Future<(List<Map<String, dynamic>>, List<Map<String, dynamic>>, List<Map<String, dynamic>>)>? _chargement;

  ServeurBtp get _srv => ServeurBtp.instance;

  @override
  void initState() {
    super.initState();
    _recharger();
  }

  void _recharger() => setState(() => _chargement = _lire());

  Future<(List<Map<String, dynamic>>, List<Map<String, dynamic>>, List<Map<String, dynamic>>)> _lire() async {
    final toutes = [for (final e in (await _srv.rpc('stats_entreprises') as List? ?? const [])) Map<String, dynamic>.from(e as Map)];
    final journal = await _srv.lireTable('journal_securite', limite: 25).catchError((Object _) => <Map<String, dynamic>>[]);
    List<Map<String, dynamic>> concepteurs = const [];
    try {
      concepteurs = [
        for (final c in await _srv.client().from('profils').select('local_id, identifiant, nom, actif').eq('role', 'concepteur').order('identifiant')) Map<String, dynamic>.from(c),
      ];
    } catch (_) {}
    return (toutes.where((e) => e['type'] == 'client').toList(), journal, concepteurs);
  }

  Future<dynamic> _gerer(String action, Map<String, dynamic> donnees) => _srv.fonction('gerer-comptes', {'action': action, ...donnees});

  void _erreur(Object e) {
    if (mounted) message(context, e is ErreurServeur ? e.message : 'Le serveur n\'a pas répondu.', erreur: true);
  }

  Future<void> _nouvelle(List<Map<String, dynamic>> meres) async {
    final v = await demanderFormulaire(context, titre: 'Nouvelle entreprise cliente', ok: 'Créer l\'entreprise', icone: Icons.add_business_rounded, champs: [
      const ChampTexte('code', 'Code entreprise', max: 20, indice: 'ex. SCCP — 3 à 20 lettres, chiffres ou tirets'),
      const ChampTexte('raisonSociale', 'Raison sociale', max: 100),
      const ChampTexte('sigle', 'Sigle', max: 24),
      ChampChoix('parentCode', 'Maison mère (facultatif)', {
        '': 'Aucune : indépendante ou maison mère',
        for (final m in meres.where((m) => m['actif'] == true)) '${m['code']}': '${m['raison_sociale']} (${m['code']})',
      }, requis: false, initial: ''),
      const ChampInfo('Seul le compte du Directeur général est créé. Pour intervenir ensuite dans l\'entreprise, demandez-lui un accès support '
          '(aucun accès permanent des concepteurs).'),
    ], valider: (v) => codeValide(normaliserCode('${v['code']}')) ? '' : 'Code : 3 à 20 caractères (lettres, chiffres, tirets).');
    if (v == null || !mounted) return;
    final code = normaliserCode('${v['code']}');
    final mdp = motDePasseTemporaire();
    try {
      await _gerer('creer_entreprise', {
        'entreprise': {'code': code, 'raisonSociale': '${v['raisonSociale']}'.trim(), 'sigle': '${v['sigle']}'.trim(), 'parentCode': '${v['parentCode'] ?? ''}'.isEmpty ? null : v['parentCode']},
        'motDePasseDg': mdp,
      });
    } catch (e) {
      return _erreur(e);
    }
    if (!mounted) return;
    await montrerMotDePasse(context, 'au Directeur général de ${v['raisonSociale']}', 'dg', mdp, code: code, titre: 'Entreprise créée');
    _recharger();
  }

  Future<void> _reinitMfa(Map<String, dynamic> c) async {
    if (!await confirmer(context, 'Réinitialiser sa double authentification ?',
        'À sa prochaine connexion, ${c['nom']} devra scanner un nouveau QR code. À faire seulement si son téléphone est perdu ou changé, '
        'après avoir vérifié son identité par un autre moyen (appel, en personne).', oui: 'Réinitialiser', danger: true)) {
      return;
    }
    try {
      await _gerer('reinit_mfa', {'local_id': c['local_id']});
      if (mounted) message(context, 'Double authentification réinitialisée');
      _recharger();
    } catch (e) {
      _erreur(e);
    }
  }

  Future<void> _ouvrir(Map<String, dynamic> e, List<Map<String, dynamic>> clientes) async {
    final filiales = clientes.where((f) => f['parent_code'] == e['code']).toList();
    final meres = clientes.where((m) => m['parent_code'] == null && m['code'] != e['code'] && m['actif'] == true).toList();
    List<Map<String, dynamic>> acces = const [];
    try {
      final moi = _srv.profil?['user_id'];
      acces = [
        for (final a in await _srv.lireTable('acces_support', ordre: 'demande_le', limite: 50, egal: {'entreprise_code': '${e['code']}'}))
          if (a['concepteur'] == moi) {...a, 'actif': a['statut'] == 'accorde' && (DateTime.tryParse('${a['expire_le']}')?.isAfter(DateTime.now()) ?? false)},
      ];
    } catch (_) {}
    if (!mounted) return;
    final actif = acces.where((a) => a['actif'] == true).firstOrNull;
    final demande = acces.where((a) => a['statut'] == 'demande').firstOrNull;
    final choix = await feuille<String>(context, titre: '${e['raison_sociale']}', contenu: (c) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      LigneInfo('Code', '${e['code']}', icone: Icons.tag_rounded),
      LigneInfo('Créée le', '${dateFr(e['cree_le'])} à ${heure(e['cree_le'])}', icone: Icons.event_outlined),
      LigneInfo('Groupe', e['parent_code'] != null ? 'Filiale de ${e['parent_code']}' : filiales.isNotEmpty ? 'Maison mère de ${filiales.length} filiale(s)' : 'Entreprise indépendante',
          icone: Icons.account_tree_outlined),
      const SizedBox(height: 12),
      Wrap(spacing: 8, runSpacing: 8, children: [
        if (e['parent_code'] != null)
          OutlinedButton.icon(onPressed: () => Navigator.pop(c, 'delier'), icon: const Icon(Icons.link_off_rounded), label: const Text('Retirer de son groupe'))
        else if (filiales.isEmpty && meres.isNotEmpty)
          OutlinedButton.icon(onPressed: () => Navigator.pop(c, 'lier'), icon: const Icon(Icons.link_rounded), label: const Text('Relier à une maison mère')),
        OutlinedButton.icon(onPressed: () => Navigator.pop(c, 'dg'), icon: const Icon(Icons.key_rounded), label: const Text('Nouvel accès pour le DG')),
        e['actif'] == true
            ? OutlinedButton.icon(
                onPressed: () => Navigator.pop(c, 'activer'),
                style: OutlinedButton.styleFrom(foregroundColor: c.c.critique),
                icon: const Icon(Icons.pause_circle_outline_rounded),
                label: const Text('Suspendre'),
              )
            : FilledButton.tonalIcon(onPressed: () => Navigator.pop(c, 'activer'), icon: const Icon(Icons.play_circle_outline_rounded), label: const Text('Réactiver')),
      ]),
      const SizedBox(height: 20),
      Row(children: [Icon(Icons.shield_outlined, size: 20, color: c.c.info), const SizedBox(width: 8), Text('Accès support', style: c.t.titleMedium)]),
      const SizedBox(height: 6),
      if (actif != null) ...[
        Text('Accès accordé par le DG jusqu\'au ${dateFr(actif['expire_le'])} à ${heure(actif['expire_le'])}.', style: c.t.bodySmall),
        const SizedBox(height: 8),
        Wrap(spacing: 8, children: [
          FilledButton.icon(onPressed: () => Navigator.pop(c, 'support'), icon: const Icon(Icons.support_agent_rounded), label: const Text('Ouvrir le support')),
          TextButton(onPressed: () => Navigator.pop(c, 'fin:${actif['id']}'), child: const Text('J\'ai terminé')),
        ]),
      ] else if (demande != null) ...[
        Text('Demande envoyée le ${dateFr(demande['demande_le'])} à ${heure(demande['demande_le'])} : en attente de la décision du DG.', style: c.t.bodySmall),
        Align(alignment: Alignment.centerLeft, child: TextButton(onPressed: () => Navigator.pop(c, 'fin:${demande['id']}'), child: const Text('Annuler la demande'))),
      ] else ...[
        Text('Aucun accès. Le Directeur général de l\'entreprise doit accorder votre demande, pour une durée limitée.', style: c.t.bodySmall),
        const SizedBox(height: 8),
        Align(alignment: Alignment.centerLeft, child: OutlinedButton.icon(
          onPressed: () => Navigator.pop(c, 'demande'), icon: const Icon(Icons.vpn_key_outlined), label: const Text('Demander un accès support'))),
      ],
    ]));
    if (choix == null || !mounted) return;
    try {
      switch (choix) {
        case 'lier':
          final v = await demanderFormulaire(context, titre: 'Maison mère de ${e['raison_sociale']}', ok: 'Relier', champs: [
            ChampChoix('parentCode', 'Maison mère', {for (final m in meres) '${m['code']}': '${m['raison_sociale']} (${m['code']})'}),
            const ChampInfo('Les DG, DAF et directeurs techniques des deux entreprises partageront la discussion « Direction du groupe ».'),
          ]);
          if (v == null) return;
          await _gerer('lier_filiale', {'code': e['code'], 'parentCode': v['parentCode']});
          if (mounted) message(context, '${e['sigle']} est maintenant une filiale de ${v['parentCode']}', succes: true);
        case 'delier':
          if (!await confirmer(context, 'Retirer du groupe ?', 'Retirer ${e['raison_sociale']} du groupe de ${e['parent_code']} ?', oui: 'Retirer')) return;
          await _gerer('lier_filiale', {'code': e['code'], 'parentCode': null});
          if (mounted) message(context, 'Lien retiré');
        case 'activer':
          final suspendre = e['actif'] == true;
          if (suspendre && !await confirmer(context, 'Suspendre l\'entreprise ?',
              'Les employés de ${e['raison_sociale']} ne pourront plus utiliser le serveur (messagerie, connexion depuis un nouvel appareil).', oui: 'Suspendre', danger: true)) {
            return;
          }
          await _gerer('activer_entreprise', {'code': e['code'], 'actif': !suspendre});
          if (mounted) message(context, suspendre ? 'Entreprise suspendue' : 'Entreprise réactivée');
        case 'dg':
          if (!await confirmer(context, 'Nouvel accès du DG ?', 'Donner un nouveau mot de passe temporaire au Directeur général de ${e['raison_sociale']} ?', oui: 'Générer')) return;
          final mdp = motDePasseTemporaire();
          await _gerer('reinit_dg', {'code': e['code'], 'motDePasse': mdp});
          if (mounted) await montrerMotDePasse(context, 'au Directeur général', 'dg', mdp, code: '${e['code']}', titre: 'Nouvel accès du DG');
        case 'demande':
          final v = await demanderFormulaire(context, titre: 'Accès support : ${e['raison_sociale']}', ok: 'Envoyer la demande', champs: [
            const ChampTexte('motif', 'Motif (lu par le DG)', max: 300, indice: 'ex. Réinitialiser le mot de passe du chef de chantier'),
            const ChampChoix('heures', 'Durée souhaitée', {'2': '2 heures', '8': '8 heures', '24': '24 heures', '48': '48 heures', '72': '72 heures'}, initial: '24'),
          ], valider: (v) => '${v['motif']}'.trim().length < 5 ? 'Motif : 5 caractères au moins.' : '');
          if (v == null) return;
          await _srv.rpc('demander_acces_support', {'p_code': e['code'], 'p_motif': '${v['motif']}'.trim(), 'p_heures': int.parse('${v['heures']}')});
          if (mounted) message(context, 'Demande envoyée au Directeur général');
        case 'support':
          await _support(e);
          return;
        default:
          if (choix.startsWith('fin:')) {
            await _srv.rpc('retirer_acces_support', {'p_id': choix.substring(4)});
            if (mounted) message(context, 'Accès support terminé');
          }
      }
      _recharger();
    } catch (err) {
      _erreur(err);
    }
  }

  /// Fenêtre du support : comptes de l'entreprise (lecture seule) et mot de passe temporaire pour un employé
  Future<void> _support(Map<String, dynamic> e) async {
    List<Map<String, dynamic>> comptes;
    try {
      comptes = [
        for (final c in await _srv.client().from('profils').select('local_id, identifiant, nom, fonction, role, actif, doit_changer_mdp').eq('entreprise_code', '${e['code']}').order('nom'))
          Map<String, dynamic>.from(c),
      ];
    } catch (err) {
      return _erreur(err);
    }
    if (!mounted) return;
    final choisi = await feuille<Map<String, dynamic>>(context, titre: 'Support : ${e['raison_sociale']}', contenu: (c) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Text('Accès accordé par le Directeur général. Vos actions sont inscrites dans son journal.', style: c.t.bodySmall),
      const SizedBox(height: 8),
      for (final u in comptes)
        ListTile(
          contentPadding: EdgeInsets.zero,
          leading: Avatar('${u['nom']}', taille: 40),
          title: Text('${u['nom']}'),
          subtitle: Text('${u['identifiant']} · ${u['fonction'] ?? u['role']}${u['actif'] == false ? ' · désactivé' : ''}'),
          trailing: TextButton.icon(onPressed: () => Navigator.pop(c, u), icon: const Icon(Icons.key_rounded, size: 18), label: const Text('Mot de passe')),
        ),
    ]));
    if (choisi == null || !mounted) return;
    if (!await confirmer(context, 'Nouveau mot de passe ?', 'Donner un nouveau mot de passe temporaire à ${choisi['nom']} ?', oui: 'Générer')) return;
    final mdp = motDePasseTemporaire();
    try {
      await _gerer('support_reinit_mdp', {'code': e['code'], 'local_id': choisi['local_id'], 'motDePasse': mdp});
      if (mounted) await montrerMotDePasse(context, '${choisi['nom']}', '${choisi['identifiant']}', mdp, code: '${e['code']}');
    } catch (err) {
      _erreur(err);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (!Session.instance.peut('gererPlateforme')) {
      return const PageBtp(titre: 'Entreprises clientes', enfants: [EtatVide(icone: Icons.lock_outline_rounded, titre: 'Réservé aux concepteurs')]);
    }
    if (!_srv.estConnecte) {
      return const PageBtp(titre: 'Entreprises clientes', enfants: [
        EtatVide(icone: Icons.cloud_off_rounded, titre: 'Connexion au serveur nécessaire', texte: 'La gestion des entreprises clientes se fait en ligne.'),
      ]);
    }
    return FutureBuilder(
      future: _chargement,
      builder: (context, s) {
        if (s.hasError) {
          return PageBtp(titre: 'Entreprises clientes', enfants: [
            EtatVide(icone: Icons.error_outline_rounded, titre: 'Lecture impossible', texte: s.error is ErreurServeur ? (s.error as ErreurServeur).message : 'Réessayez.'),
            Center(child: TextButton.icon(onPressed: _recharger, icon: const Icon(Icons.refresh_rounded), label: const Text('Réessayer'))),
          ]);
        }
        if (!s.hasData) return const PageBtp(titre: 'Entreprises clientes', enfants: [ChargementListe()]);
        final (clientes, journal, concepteurs) = s.data!;
        final meres = clientes.where((e) => e['parent_code'] == null).toList();
        List<Map<String, dynamic>> filialesDe(Object? code) => clientes.where((e) => e['parent_code'] == code).toList();
        final nbFiliales = clientes.where((e) => e['parent_code'] != null).length;
        int somme(String k) => clientes.fold(0, (t, e) => t + ((e[k] as num?)?.toInt() ?? 0));
        final moi = Session.instance.utilisateur?['id'];

        return PageBtp(
          titre: 'Entreprises clientes',
          sousTitre: 'Espace concepteurs · indépendant des entreprises',
          actions: [IconButton(onPressed: _recharger, tooltip: 'Actualiser', icon: const Icon(Icons.refresh_rounded))],
          boutonFlottant: FloatingActionButton.extended(onPressed: () => _nouvelle(meres), icon: const Icon(Icons.add_business_rounded), label: const Text('Nouvelle entreprise')),
          enfants: [
            Grille(largeurMin: 200, enfants: [
              TuileKpi(libelle: 'Entreprises actives', valeur: clientes.where((e) => e['actif'] == true).length.toDouble(), format: (v) => nombre(v),
                  detail: '${clientes.where((e) => e['actif'] != true).length} suspendue(s)', icone: Icons.business_rounded, ton: Ton.ok),
              TuileKpi(libelle: 'Groupes', valeur: meres.where((m) => filialesDe(m['code']).isNotEmpty).length.toDouble(), format: (v) => nombre(v),
                  detail: '$nbFiliales filiale(s) reliée(s)', icone: Icons.account_tree_outlined, ton: Ton.info),
              TuileKpi(libelle: 'Comptes', valeur: somme('nb_comptes').toDouble(), format: (v) => nombre(v), detail: 'toutes entreprises', icone: Icons.people_outline_rounded),
              TuileKpi(libelle: 'Messages échangés', valeur: somme('nb_messages').toDouble(), format: (v) => nombre(v), detail: 'messagerie', icone: Icons.forum_outlined, ton: Ton.neutre),
            ]),
            const TitreSection('Entreprises et groupes'),
            if (meres.isEmpty)
              const EtatVide(icone: Icons.domain_add_rounded, titre: 'Aucune entreprise cliente', texte: 'Créez la première avec « Nouvelle entreprise ».')
            else
              for (final (i, m) in meres.indexed)
                Apparition(index: i, child: Padding(
                  padding: const EdgeInsets.only(bottom: 12),
                  child: Carte(padding: const EdgeInsets.symmetric(vertical: 6), child: Column(children: [
                    _LigneEntreprise(e: m, onTap: () => _ouvrir(m, clientes)),
                    for (final f in filialesDe(m['code'])) _LigneEntreprise(e: f, filiale: true, onTap: () => _ouvrir(f, clientes)),
                  ])),
                )),
            const SizedBox(height: 8),
            const TitreSection('Sécurité de l\'espace concepteurs'),
            Grille(largeurMin: 380, enfants: [
              Carte(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                Text('Concepteurs', style: context.t.titleMedium),
                const SizedBox(height: 4),
                Text('Connexion : mot de passe + code à 6 chiffres, en ligne uniquement. Déconnexion automatique après 10 minutes sans activité.',
                    style: context.t.bodySmall),
                const SizedBox(height: 8),
                for (final c in concepteurs)
                  ListTile(
                    contentPadding: EdgeInsets.zero,
                    leading: Avatar('${c['nom']}', taille: 38),
                    title: Text('${c['nom']}${c['local_id'] == moi ? ' (vous)' : ''}'),
                    subtitle: Text('${c['identifiant']}'),
                    trailing: c['local_id'] == moi
                        ? null
                        : IconButton(onPressed: () => _reinitMfa(c), tooltip: 'Réinitialiser sa double authentification', icon: const Icon(Icons.phonelink_erase_rounded)),
                  ),
              ])),
              Carte(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                Text('Journal de sécurité', style: context.t.titleMedium),
                const SizedBox(height: 8),
                if (journal.isEmpty) Text('Aucun événement pour l\'instant.', style: context.t.bodySmall),
                for (final j in journal)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 6),
                    child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Icon(j['evenement'] == 'nouvel_appareil' ? Icons.warning_amber_rounded : Icons.circle, size: j['evenement'] == 'nouvel_appareil' ? 18 : 8,
                          color: j['evenement'] == 'nouvel_appareil' ? context.c.attention : context.c.texteDoux),
                      const SizedBox(width: 10),
                      Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text.rich(TextSpan(children: [
                          TextSpan(text: '${j['identifiant']}', style: const TextStyle(fontWeight: FontWeight.w700)),
                          TextSpan(text: ' · ${_libellesJournal[j['evenement']] ?? j['evenement']}'),
                          if ('${j['detail'] ?? ''}'.isNotEmpty && j['evenement'] != 'connexion') TextSpan(text: ' — ${j['detail']}'),
                        ])),
                        Text([ '${dateFr(j['date'])} ${heure(j['date'])}', if ('${j['appareil'] ?? ''}'.isNotEmpty) resumerAppareil('${j['appareil']}')].join(' · '),
                            style: context.t.bodySmall),
                      ])),
                    ]),
                  ),
              ])),
            ]),
            const SizedBox(height: 12),
            Carte(
              couleur: context.c.accentDoux,
              child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Icon(Icons.info_outline_rounded, color: context.c.info),
                const SizedBox(width: 10),
                const Expanded(child: Text('Pour intervenir dans une entreprise (comptes, mots de passe) : touchez l\'entreprise → « Demander un accès support ». '
                    'Son Directeur général l\'accorde depuis son écran « Comptes », pour une durée limitée.')),
              ]),
            ),
            const SizedBox(height: 80),
          ],
        );
      },
    );
  }
}

class _LigneEntreprise extends StatelessWidget {
  const _LigneEntreprise({required this.e, required this.onTap, this.filiale = false});
  final Map<String, dynamic> e;
  final VoidCallback onTap;
  final bool filiale;

  @override
  Widget build(BuildContext context) {
    final actif = e['actif'] == true;
    final activite = e['derniere_activite'] != null ? 'active le ${dateFr(e['derniere_activite'])}' : 'créée le ${dateFr(e['cree_le'])}';
    return Opacity(
      opacity: actif ? 1 : .6,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: EdgeInsets.fromLTRB(filiale ? 40 : 14, 10, 8, 10),
          child: Row(children: [
            if (filiale) Padding(padding: const EdgeInsets.only(right: 8), child: Icon(Icons.subdirectory_arrow_right_rounded, color: context.c.texteDoux, size: 20)),
            Container(
              width: 42, height: 42,
              alignment: Alignment.center,
              decoration: BoxDecoration(color: filiale ? context.c.surface2 : Marque.encre, borderRadius: BorderRadius.circular(12)),
              child: Text(_mono(e['sigle']), style: TextStyle(color: filiale ? context.c.texte : Colors.white, fontWeight: FontWeight.w800, fontSize: 13)),
            ),
            const SizedBox(width: 12),
            Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('${e['raison_sociale']}', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w700)),
              Text('Code ${e['code']} · ${nombre(e['nb_comptes'] ?? 0)} compte(s) · ${nombre(e['nb_messages'] ?? 0)} message(s) · $activite',
                  maxLines: 2, overflow: TextOverflow.ellipsis, style: context.t.bodySmall),
            ])),
            const SizedBox(width: 8),
            actif
                ? Pastille(filiale ? 'Filiale' : 'Active', ton: filiale ? Ton.info : Ton.ok, petite: true)
                : const Pastille('Suspendue', ton: Ton.neutre, icone: Icons.lock_outline_rounded, petite: true),
            Icon(Icons.chevron_right_rounded, color: context.c.texteDoux),
          ]),
        ),
      ),
    );
  }
}
