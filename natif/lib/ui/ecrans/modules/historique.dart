/// Historique (js/views/historique.js) : chaque saisie, modification, suppression et connexion de cet
/// appareil, filtrable et exportable. DG, DAF et concepteurs voient aussi le journal du SERVEUR
/// (comptes, accès support, purges), que personne ne peut modifier.
library;

import 'package:material_ui/material_ui.dart';

import '../../../donnees/depot.dart';
import '../../../outils/export.dart';
import '../../../outils/format.dart';
import '../../../services/serveur.dart';
import '../../../services/session.dart';
import '../../composants/animations.dart';
import '../../composants/elements.dart';
import '../../composants/page.dart';
import '../../theme.dart';

const _actions = {
  'creation': ('Création', Icons.add_rounded, Ton.ok),
  'modification': ('Modification', Icons.edit_outlined, Ton.info),
  'suppression': ('Suppression', Icons.delete_outline_rounded, Ton.critique),
  'connexion': ('Connexion', Icons.key_rounded, Ton.neutre),
  'echec_connexion': ('Échec de connexion', Icons.lock_outline_rounded, Ton.attention),
};
const _noms = {
  'chantiers': 'Chantier', 'marges': 'Marge', 'lignesBudget': 'Budget', 'depenses': 'Dépense', 'articles': 'Article', 'parametres': 'Entreprise',
  'mouvementsStock': 'Stock', 'demandesAchat': 'Achat', 'rapports': 'Rapport', 'conversations': 'Conversation', 'messages': 'Message',
  'utilisateurs': 'Compte', 'signalements': 'Signalement', 'etapes': 'Étape', 'ventes': 'Vente', 'clients': 'Client', 'produits': 'Produit',
};
const libellesAudit = {
  'compte.creation': 'Compte créé', 'compte.modification': 'Compte modifié', 'compte.reinit_mdp': 'Mot de passe réinitialisé',
  'compte.mdp_oublie': 'Mot de passe changé avec le code de secours',
  'support.reinit_mdp': 'Mot de passe réinitialisé par le support', 'acces_support.demande': 'Accès support demandé',
  'acces_support.accorde': 'Accès support accordé', 'acces_support.refuse': 'Accès support refusé', 'acces_support.retire': 'Accès support retiré',
  'messagerie.purge': 'Anciens messages supprimés', 'entreprise.creation': 'Entreprise créée', 'entreprise.lien_filiale': 'Lien de filiale modifié',
  'entreprise.suspension': 'Entreprise suspendue', 'entreprise.reactivation': 'Entreprise réactivée', 'entreprise.reinit_dg': 'Nouvel accès du DG',
  'profils.update': 'Profil modifié', 'profils.insert': 'Profil créé', 'entreprises.update': 'Entreprise modifiée',
};

class EcranHistorique extends StatefulWidget {
  const EcranHistorique({super.key});
  @override
  State<EcranHistorique> createState() => _EcranHistoriqueState();
}

class _EcranHistoriqueState extends State<EcranHistorique> {
  String _type = '', _chantier = '', _personne = '';
  List<Map<String, dynamic>> _connexions = const [];
  Future<List<Map<String, dynamic>>>? _audit;

  bool get _voitServeur => const ['dg', 'daf', 'concepteur'].contains(Session.instance.utilisateur?['role']) && ServeurBtp.instance.estConnecte;

  @override
  void initState() {
    super.initState();
    Session.instance.connexions().then((c) { if (mounted) setState(() => _connexions = c); });
    if (_voitServeur) _audit = ServeurBtp.instance.lireTable('journal_audit', limite: 60);
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: Depot.instance,
      builder: (context, _) {
        final d = Depot.instance;
        final chantiers = d.lister('chantiers');
        final comptes = Session.instance.comptes;
        final lignes = [...d.journal, ..._connexions]
            .where((j) => (_chantier.isEmpty || j['chantierId'] == _chantier) && (_personne.isEmpty || j['utilisateurId'] == _personne)
                && (_type.isEmpty || (_type == 'connexions') == '${j['action']}'.contains('connexion')))
            .toList()
          ..sort((a, b) => '${b['date']}'.compareTo('${a['date']}'));
        final affichees = lignes.take(200).toList();
        String nomChantier(Object? id) => '${chantiers.where((c) => c['id'] == id).firstOrNull?['nom'] ?? ''}';
        return PageBtp(
          titre: 'Historique',
          actions: [IconButton(tooltip: 'Exporter (Excel)', icon: const Icon(Icons.download_rounded), onPressed: () => exporterCsv<Map<String, dynamic>>('historique_modifications.csv', [
                Colonne('Date', (j) => j['date']), Colonne('Personne', (j) => j['utilisateurNom']),
                Colonne('Action', (j) => _actions[j['action']]?.$1 ?? j['action']), Colonne('Type', (j) => _noms[j['collection']] ?? j['collection']),
                Colonne('Chantier', (j) => nomChantier(j['chantierId'])), Colonne('Description', (j) => j['description']),
              ], lignes))],
          enfants: [
            if (_audit != null) ...[
              Carte(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                Row(children: [Icon(Icons.shield_outlined, color: Theme.of(context).colorScheme.primary), const SizedBox(width: 8), Text('Journal du serveur', style: context.t.titleMedium)]),
                const SizedBox(height: 4),
                Text('Actions sur les comptes, accès support des concepteurs, suppressions de messages. Enregistré par le serveur : personne ne peut le modifier ni l\'effacer.', style: context.t.bodySmall),
                const SizedBox(height: 10),
                FutureBuilder(future: _audit, builder: (context, snap) {
                  if (snap.connectionState != ConnectionState.done) return const ChargementListe(lignes: 3);
                  final l = snap.data ?? const [];
                  if (snap.hasError) return Text('Journal du serveur illisible.', style: TextStyle(color: context.c.critique));
                  if (l.isEmpty) return Text('Aucune action enregistrée pour l\'instant.', style: context.t.bodySmall);
                  return Column(children: [
                    for (final j in l)
                      ListTile(dense: true, contentPadding: EdgeInsets.zero,
                        title: Text('${j['identifiant'] ?? 'serveur'} · ${libellesAudit[j['action']] ?? j['action']}${'${j['cible'] ?? ''}'.isNotEmpty ? ' — ${j['cible']}' : ''}'),
                        trailing: Text('${dateFr(j['date'])} ${heure(j['date'])}', style: context.t.bodySmall)),
                  ]);
                }),
              ])),
              const SizedBox(height: 16),
              const TitreSection('Historique de cet appareil'),
            ],
            Wrap(spacing: 10, runSpacing: 10, children: [
              _Choix('Type', _type, {'': 'Tout', 'saisies': 'Saisies et modifications', 'connexions': 'Connexions'}, (v) => setState(() => _type = v)),
              _Choix('Chantier', _chantier, {'': 'Tous', for (final c in chantiers) c['id'] as String: '${c['nom']}'}, (v) => setState(() => _chantier = v)),
              _Choix('Personne', _personne, {'': 'Toutes', for (final u in comptes) u['id'] as String: '${u['nom']}'}, (v) => setState(() => _personne = v)),
            ]),
            const SizedBox(height: 16),
            if (affichees.isEmpty) const EtatVide(icone: Icons.history_rounded, titre: 'Historique vide', texte: 'Chaque saisie ou modification apparaîtra ici automatiquement.'),
            for (final (i, j) in affichees.indexed) Apparition(index: i.clamp(0, 12), child: _LigneJournal(j, nomChantier(j['chantierId']), dernier: i == affichees.length - 1)),
            if (lignes.length > affichees.length)
              Padding(padding: const EdgeInsets.only(top: 8), child: Text('${lignes.length - affichees.length} ligne(s) plus anciennes : utilisez l\'export.', style: context.t.bodySmall)),
          ],
        );
      },
    );
  }
}

class _Choix extends StatelessWidget {
  const _Choix(this.libelle, this.valeur, this.options, this.onChanged);
  final String libelle, valeur;
  final Map<String, String> options;
  final ValueChanged<String> onChanged;
  @override
  Widget build(BuildContext context) => SizedBox(width: 250, child: DropdownButtonFormField<String>(
        initialValue: options.containsKey(valeur) ? valeur : '', isExpanded: true, decoration: InputDecoration(labelText: libelle, isDense: true),
        items: [for (final e in options.entries) DropdownMenuItem(value: e.key, child: Text(e.value, overflow: TextOverflow.ellipsis))],
        onChanged: (v) => onChanged(v ?? ''),
      ));
}

/// Ligne de chronologie : point coloré relié au suivant
class _LigneJournal extends StatelessWidget {
  const _LigneJournal(this.j, this.chantier, {required this.dernier});
  final Map<String, dynamic> j;
  final String chantier;
  final bool dernier;

  @override
  Widget build(BuildContext context) {
    final a = _actions[j['action']] ?? _actions['modification']!;
    return Stack(children: [
      if (!dernier) Positioned(left: 14, top: 32, bottom: 0, child: Container(width: 2, color: context.c.filet)),
      Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Container(width: 30, height: 30, decoration: BoxDecoration(color: a.$3.fond(context), shape: BoxShape.circle), child: Icon(a.$2, size: 16, color: a.$3.texte(context))),
        const SizedBox(width: 12),
        Expanded(child: Padding(
          padding: const EdgeInsets.only(bottom: 14, top: 4),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('${j['description'] ?? a.$1}', style: context.t.bodyMedium?.copyWith(fontWeight: FontWeight.w600)),
            Text('${a.$1} · ${_noms[j['collection']] ?? j['collection'] ?? ''} · ${j['utilisateurNom'] ?? ''}${chantier.isNotEmpty ? ' · $chantier' : ''}', style: context.t.bodySmall),
          ]),
        )),
        Padding(padding: const EdgeInsets.only(top: 6), child: Text(ilYa(j['date']), style: context.t.bodySmall)),
      ]),
    ]);
  }
}
