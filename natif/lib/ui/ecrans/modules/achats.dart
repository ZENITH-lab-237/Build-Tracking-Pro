/// Circuit des achats (même fonctionnement que js/views/achats.js) :
///   demande → validation selon le SEUIL du rôle (le serveur le revérifie) → commande → réception
///   (la réception crée l'entrée de stock ET la dépense). Sans accès au budget : aucun montant affiché.
library;

import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../donnees/depot.dart';
import '../../../donnees/metier.dart';
import '../../../outils/export.dart';
import '../../../outils/format.dart';
import '../../../services/session.dart';
import '../../composants/animations.dart';
import '../../composants/elements.dart';
import '../../composants/formulaire.dart';
import '../../composants/metier_ui.dart';
import '../../composants/page.dart';
import '../../theme.dart';

class EcranAchats extends StatefulWidget {
  const EcranAchats({super.key, this.filtre, this.nouveau = false});
  final String? filtre;
  final bool nouveau;

  @override
  State<EcranAchats> createState() => _EcranAchatsState();
}

class _EcranAchatsState extends State<EcranAchats> {
  late String _filtre = statutsDemande.containsKey(widget.filtre) ? widget.filtre! : 'toutes';

  @override
  void initState() {
    super.initState();
    if (widget.nouveau) WidgetsBinding.instance.addPostFrameCallback((_) { if (mounted) _nouvelle(); });
  }

  double _montant(Map<String, dynamic> d) => num0(d['quantite']) * num0(d['prixUnitaireEstime']);

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: Depot.instance,
      builder: (context, _) {
        final s = Session.instance;
        final d = Depot.instance;
        final chantiers = s.chantiersVisibles(d.lister('chantiers'));
        final ids = chantiers.map((c) => c['id']).toSet();
        final toutes = d.lister('demandesAchat', (x) => ids.contains(x['chantierId']));
        final demandes = toutes.where((x) => _filtre == 'toutes' || x['statut'] == _filtre).toList()
          ..sort((a, b) => '${b['creeLe'] ?? ''}'.compareTo('${a['creeLe'] ?? ''}'));
        return PageBtp(
          titre: 'Achats',
          sousTitre: '${toutes.where((x) => x['statut'] == 'en_attente').length} à valider',
          actions: [
            if (s.peut('exporter')) IconButton(tooltip: 'Exporter (Excel)', icon: const Icon(Icons.download_rounded), onPressed: () => _exporter(demandes)),
          ],
          boutonFlottant: s.peut('creerDemandeAchat') && chantiers.isNotEmpty
              ? FloatingActionButton.extended(onPressed: _nouvelle, icon: const Icon(Icons.add_shopping_cart_rounded), label: const Text('Demande d\'achat'))
              : null,
          enfants: [
            Filtres(actif: _filtre, onChoix: (k) => setState(() => _filtre = k), options: {
              'toutes': ('Toutes', toutes.length),
              for (final e in statutsDemande.entries) e.key: (e.value.texte, toutes.where((x) => x['statut'] == e.key).length),
            }),
            const SizedBox(height: 16),
            if (demandes.isEmpty)
              EtatVide(icone: Icons.shopping_cart_outlined, titre: 'Aucune demande',
                  texte: _filtre == 'toutes' ? 'Aucune demande d\'achat pour vos chantiers.' : 'Aucune demande avec ce statut.')
            else
              Grille(largeurMin: 380, enfants: [for (final (i, x) in demandes.indexed) Apparition(index: i, child: _CarteDemande(demande: x, montant: _montant(x)))]),
          ],
        );
      },
    );
  }

  Future<void> _nouvelle() async {
    final r = await showModalBottomSheet<String>(
      context: context, isScrollControlled: true, useSafeArea: true, constraints: const BoxConstraints(maxWidth: 640),
      builder: (_) => const _FormulaireDemande(),
    );
    if (r != null && mounted) {
      message(context, 'Demande $r envoyée pour validation', succes: true);
      setState(() => _filtre = 'en_attente');
    }
  }

  Future<void> _exporter(List<Map<String, dynamic>> demandes) {
    final d = Depot.instance;
    final s = Session.instance;
    return exporterCsv<Map<String, dynamic>>('demandes_achat.csv', [
      Colonne('Numéro', (x) => x['numero']),
      Colonne('Chantier', (x) => d.obtenir('chantiers', x['chantierId'] as String?)?['nom'] ?? '—'),
      Colonne('Article', (x) => d.obtenir('articles', x['articleId'] as String?)?['nom'] ?? ''),
      Colonne('Qté commandée', (x) => x['quantite']),
      Colonne('Qté reçue', (x) => x['quantiteRecue'] ?? ''),
      Colonne('Prix estimé', (x) => x['prixUnitaireEstime']),
      Colonne('Prix réel', (x) => x['prixUnitaireReel'] ?? ''),
      Colonne('Fournisseur', (x) => x['fournisseur'] ?? ''),
      Colonne('Statut', (x) => statutsDemande[x['statut']]?.texte ?? ''),
      Colonne('Demandé par', (x) => s.compte(x['creePar'] as String?)?['nom'] ?? '—'),
      Colonne('Date', (x) => '${x['creeLe'] ?? ''}'.padRight(10).substring(0, 10).trim()),
    ], demandes);
  }
}

class _CarteDemande extends StatelessWidget {
  const _CarteDemande({required this.demande, required this.montant});
  final Map<String, dynamic> demande;
  final double montant;

  @override
  Widget build(BuildContext context) {
    final s = Session.instance;
    final d = demande;
    final dep = Depot.instance;
    final a = dep.obtenir('articles', d['articleId'] as String?);
    final unite = '${a?['unite'] ?? ''}';
    final voirMontants = s.peut('voirBudget');
    final nom = (Object? id) => '${s.compte(id as String?)?['nom'] ?? '—'}';
    final ecart = d['statut'] == 'livree' ? num0(d['quantiteRecue']) - num0(d['quantite']) : 0;
    final chantierId = d['chantierId'] as String?;
    final actions = <Widget>[];
    if (d['statut'] == 'en_attente') {
      if (s.peutValiderMontant(montant, chantierId)) {
        actions.add(FilledButton.icon(style: FilledButton.styleFrom(backgroundColor: context.c.ok), onPressed: () => _valider(context),
            icon: const Icon(Icons.check_rounded, size: 18), label: const Text('Valider')));
        actions.add(TextButton.icon(onPressed: () => _refuser(context), icon: const Icon(Icons.close_rounded, size: 18), label: const Text('Refuser')));
      } else if (s.peut('validerAchat') && s.estMembre(chantierId)) {
        actions.add(Text('Au-delà de votre seuil (${fcfa(s.seuil())}) : validation par un niveau supérieur.', style: context.t.bodySmall));
      }
    }
    if (d['statut'] == 'validee' && s.peut('passerCommande')) {
      actions.add(FilledButton.icon(onPressed: () => _commander(context), icon: const Icon(Icons.local_shipping_outlined, size: 18), label: const Text('Marquer commandée')));
    }
    if (d['statut'] == 'commandee' && s.peut('receptionner') && s.estMembre(chantierId)) {
      actions.add(FilledButton.icon(onPressed: () => _receptionner(context, a), icon: const Icon(Icons.move_to_inbox_outlined, size: 18), label: const Text('Réceptionner')));
    }
    return Carte(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            Text('${d['numero'] ?? ''}', style: context.t.bodySmall?.copyWith(fontWeight: FontWeight.w700, letterSpacing: .5)),
            if (d['urgence'] == 'urgent') ...[const SizedBox(width: 8), const Pastille('Urgent', ton: Ton.critique, icone: Icons.priority_high_rounded, petite: true)],
          ]),
          const SizedBox(height: 2),
          Text('${a?['nom'] ?? 'Article inconnu'}', style: context.t.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
        ])),
        pastilleStatut(statutsDemande, d['statut'] as String?),
      ]),
      const SizedBox(height: 10),
      Row(children: [
        Expanded(child: _Info('Quantité', '${nombre(num0(d['quantite']), decimales: 2)} $unite')),
        if (voirMontants) Expanded(child: _Info('Montant estimé', fcfa(montant))),
      ]),
      const SizedBox(height: 8),
      Text('${dep.obtenir('chantiers', chantierId)?['nom'] ?? '—'}', style: context.t.bodySmall?.copyWith(fontWeight: FontWeight.w600)),
      Text('Demandée par ${nom(d['creePar'])} le ${dateFr(d['creeLe'])}${d['validePar'] != null ? ' · ${d['statut'] == 'refusee' ? 'refusée' : 'validée'} par ${nom(d['validePar'])}' : ''}',
          style: context.t.bodySmall),
      if ('${d['commentaire'] ?? ''}'.isNotEmpty) _Citation('${d['commentaire']}'),
      if ('${d['motifRefus'] ?? ''}'.isNotEmpty) _Citation('Motif du refus : ${d['motifRefus']}', ton: Ton.critique),
      if (d['statut'] == 'livree')
        _Citation('Reçu ${nombre(num0(d['quantiteRecue']), decimales: 2)} $unite${voirMontants ? ' à ${fcfa(d['prixUnitaireReel'] as num?)} l\'unité' : ''}'
            '${ecart != 0 ? ' — écart de ${ecart > 0 ? '+' : ''}${nombre(ecart, decimales: 2)} par rapport à la commande' : ' — conforme à la commande'}'
            '${'${d['numeroBL'] ?? ''}'.isNotEmpty ? ' · BL ${d['numeroBL']}' : ''}', ton: ecart != 0 ? Ton.critique : Ton.ok),
      if (actions.isNotEmpty) ...[const SizedBox(height: 10), Wrap(spacing: 8, runSpacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: actions)],
    ]));
  }

  Future<void> _valider(BuildContext context) async {
    final u = Session.instance.utilisateur!;
    await Depot.instance.enregistrer('demandesAchat', {...demande, 'statut': 'validee', 'validePar': u['id'], 'dateValidation': DateTime.now().toUtc().toIso8601String()},
        'Demande ${demande['numero']} validée');
    if (context.mounted) message(context, '${demande['numero']} validée', succes: true);
  }

  Future<void> _refuser(BuildContext context) async {
    final v = await demanderFormulaire(context, titre: 'Refuser ${demande['numero']}', ok: 'Refuser la demande', icone: Icons.close_rounded, champs: [
      const ChampTexte('motif', 'Motif du refus', max: 300, lignes: 3, indice: 'Ex. Stock suffisant au dépôt'),
    ]);
    if (v == null) return;
    final u = Session.instance.utilisateur!;
    await Depot.instance.enregistrer('demandesAchat', {...demande, 'statut': 'refusee', 'validePar': u['id'], 'motifRefus': v['motif'],
      'dateValidation': DateTime.now().toUtc().toIso8601String()}, 'Demande ${demande['numero']} refusée : ${v['motif']}');
    if (context.mounted) message(context, '${demande['numero']} refusée');
  }

  Future<void> _commander(BuildContext context) async {
    final v = await demanderFormulaire(context, titre: 'Commander ${demande['numero']}', ok: 'Confirmer la commande', icone: Icons.local_shipping_outlined, champs: [
      ChampTexte('fournisseur', 'Fournisseur retenu', max: 100, initial: demande['fournisseur'] as String?),
      const ChampTexte('numeroBC', 'N° de bon de commande (facultatif)', max: 50, requis: false),
    ]);
    if (v == null) return;
    await Depot.instance.enregistrer('demandesAchat', {...demande, 'statut': 'commandee', 'fournisseur': v['fournisseur'], 'numeroBC': v['numeroBC'],
      'dateCommande': DateTime.now().toUtc().toIso8601String()}, 'Demande ${demande['numero']} commandée chez ${v['fournisseur']}');
    if (context.mounted) message(context, '${demande['numero']} commandée', succes: true);
  }

  Future<void> _receptionner(BuildContext context, Map<String, dynamic>? a) async {
    final voirMontants = Session.instance.peut('voirBudget');
    final v = await demanderFormulaire(context, titre: 'Réception ${demande['numero']}', ok: 'Enregistrer la réception', icone: Icons.move_to_inbox_outlined, champs: [
      ChampInfo('Commandé : ${nombre(num0(demande['quantite']), decimales: 2)} ${a?['unite'] ?? ''} de ${a?['nom'] ?? ''}. Comptez ce qui est réellement livré.'),
      ChampNombre('quantite', 'Quantité reçue', min: 0.01, decimal: true, initial: num0(demande['quantite'])),
      if (voirMontants) ChampNombre('prix', 'Prix unitaire facturé', initial: num0(demande['prixUnitaireEstime']), suffixe: 'FCFA'),
      const ChampTexte('bl', 'N° du bon de livraison', max: 50, requis: false),
    ]);
    if (v == null) return;
    await receptionnerDemande(demande, v['quantite'] as double, voirMontants ? v['prix'] as double : num0(demande['prixUnitaireEstime']), '${v['bl']}');
    if (context.mounted) message(context, '${demande['numero']} réceptionnée : stock et dépense mis à jour', succes: true);
  }
}

class _Info extends StatelessWidget {
  const _Info(this.libelle, this.valeur);
  final String libelle, valeur;
  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(libelle, style: context.t.bodySmall),
        Text(valeur, style: context.t.labelLarge?.copyWith(fontWeight: FontWeight.w700)),
      ]);
}

class _Citation extends StatelessWidget {
  const _Citation(this.texte, {this.ton = Ton.neutre});
  final String texte;
  final Ton ton;
  @override
  Widget build(BuildContext context) => Container(
        margin: const EdgeInsets.only(top: 8),
        padding: const EdgeInsets.all(10),
        decoration: BoxDecoration(color: ton.fond(context), borderRadius: BorderRadius.circular(8), border: Border(left: BorderSide(color: ton.texte(context), width: 3))),
        child: Text(texte, style: context.t.bodySmall?.copyWith(color: context.c.texte)),
      );
}

/// Nouvelle demande : les postes de budget suivent le chantier, le prix de référence suit l'article
class _FormulaireDemande extends StatefulWidget {
  const _FormulaireDemande();
  @override
  State<_FormulaireDemande> createState() => _FormulaireDemandeState();
}

class _FormulaireDemandeState extends State<_FormulaireDemande> {
  final _cle = GlobalKey<FormState>();
  final _qte = TextEditingController(), _prix = TextEditingController(), _fournisseur = TextEditingController(), _commentaire = TextEditingController();
  String? _chantier, _article, _ligne;
  String _urgence = 'normal';

  @override
  void initState() {
    super.initState();
    final ch = Session.instance.chantiersVisibles(Depot.instance.lister('chantiers'));
    if (ch.length == 1) _choisirChantier(ch.first['id'] as String);
  }

  void _choisirChantier(String? id) {
    _chantier = id;
    final lignes = Depot.instance.lister('lignesBudget', (l) => l['chantierId'] == id);
    _ligne = (lignes.where((l) => l['lot'] == 'gros_oeuvre').firstOrNull ?? lignes.firstOrNull)?['id'] as String?;
  }

  Future<void> _envoyer() async {
    if (!(_cle.currentState?.validate() ?? false)) return;
    final d = Depot.instance;
    final numero = 'DA-${(d.lister('demandesAchat').length + 1).toString().padLeft(4, '0')}';
    final voirMontants = Session.instance.peut('voirBudget');
    await d.enregistrer('demandesAchat', {
      'numero': numero, 'chantierId': _chantier, 'articleId': _article, 'ligneBudgetId': voirMontants ? (_ligne ?? '') : '',
      'quantite': num0(_qte.text), 'prixUnitaireEstime': voirMontants ? num0(_prix.text) : num0(d.obtenir('articles', _article)?['prixRef']),
      'fournisseur': _fournisseur.text.trim(), 'urgence': _urgence, 'commentaire': _commentaire.text.trim(), 'statut': 'en_attente',
    }, 'Demande d\'achat $numero créée');
    if (mounted) Navigator.pop(context, numero);
  }

  @override
  Widget build(BuildContext context) {
    final s = Session.instance;
    final d = Depot.instance;
    final voirMontants = s.peut('voirBudget');
    final chantiers = s.chantiersVisibles(d.lister('chantiers'));
    final articles = d.lister('articles', (a) => a['actif'] != false)..sort((a, b) => '${a['nom']}'.compareTo('${b['nom']}'));
    final lignes = d.lister('lignesBudget', (l) => l['chantierId'] == _chantier);
    final total = num0(_qte.text) * num0(_prix.text);
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 24),
        child: Form(
          key: _cle,
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text('Nouvelle demande d\'achat', style: context.t.titleLarge),
            const SizedBox(height: 16),
            DropdownButtonFormField<String>(
              initialValue: _chantier, isExpanded: true, decoration: const InputDecoration(labelText: 'Chantier'),
              items: [for (final c in chantiers) DropdownMenuItem(value: c['id'] as String, child: Text('${c['nom']}', overflow: TextOverflow.ellipsis))],
              onChanged: (v) => setState(() => _choisirChantier(v)), validator: (v) => v == null ? 'Obligatoire' : null,
            ),
            const SizedBox(height: 12),
            DropdownButtonFormField<String>(
              initialValue: _article, isExpanded: true, decoration: const InputDecoration(labelText: 'Article'),
              items: [for (final a in articles) DropdownMenuItem(value: a['id'] as String, child: Text('${a['nom']} (${a['unite']})', overflow: TextOverflow.ellipsis))],
              onChanged: (v) => setState(() {
                _article = v;
                final p = num0(d.obtenir('articles', v)?['prixRef']);
                _prix.text = p > 0 ? '${p.round()}' : '';
              }),
              validator: (v) => v == null ? 'Obligatoire' : null,
            ),
            const SizedBox(height: 12),
            Row(children: [
              Expanded(child: TextFormField(controller: _qte, keyboardType: const TextInputType.numberWithOptions(decimal: true), decoration: const InputDecoration(labelText: 'Quantité'),
                  onChanged: (_) => setState(() {}), validator: (v) => num0(v) <= 0 ? 'Quantité invalide' : null)),
              if (voirMontants) ...[
                const SizedBox(width: 12),
                Expanded(child: TextFormField(controller: _prix, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Prix unitaire estimé', suffixText: 'FCFA'),
                    onChanged: (_) => setState(() {}), validator: (v) => (v ?? '').trim().isEmpty ? 'Obligatoire' : null)),
              ],
            ]),
            const SizedBox(height: 12),
            if (voirMontants)
              DropdownButtonFormField<String>(
                key: ValueKey(_chantier), initialValue: _ligne, isExpanded: true, decoration: const InputDecoration(labelText: 'Poste de budget'),
                items: [for (final l in lignes) DropdownMenuItem(value: l['id'] as String, child: Text('${l['libelle']}', overflow: TextOverflow.ellipsis))],
                onChanged: (v) => setState(() => _ligne = v), validator: (v) => v == null ? 'Obligatoire' : null,
              )
            else
              Text('Le poste de budget et le prix seront vérifiés par la personne qui valide la demande.', style: context.t.bodySmall),
            const SizedBox(height: 12),
            TextFormField(controller: _fournisseur, maxLength: 100, decoration: const InputDecoration(labelText: 'Fournisseur proposé (facultatif)', counterText: '')),
            const SizedBox(height: 12),
            SegmentedButton<String>(
              segments: const [ButtonSegment(value: 'normal', label: Text('Normal')), ButtonSegment(value: 'urgent', label: Text('Urgent'), icon: Icon(Icons.priority_high_rounded))],
              selected: {_urgence}, onSelectionChanged: (x) => setState(() => _urgence = x.first),
            ),
            const SizedBox(height: 12),
            TextFormField(controller: _commentaire, maxLength: 500, maxLines: 2, decoration: const InputDecoration(labelText: 'Commentaire', counterText: '')),
            AnimatedSize(duration: Mouvement.normal, child: total > 0 && voirMontants
                ? Padding(padding: const EdgeInsets.only(top: 12), child: Text('Total estimé : ${fcfa(total)}', style: context.t.titleMedium?.copyWith(fontWeight: FontWeight.w800)))
                : const SizedBox(width: double.infinity)),
            const SizedBox(height: 16),
            BoutonAction(texte: 'Envoyer pour validation', icone: Icons.send_rounded, onPressed: _envoyer),
          ]),
        ),
      ),
    );
  }
}

/// Raccourci utilisé par l'accueil
void allerAchats(BuildContext context, {String? filtre, bool nouveau = false}) =>
    context.go(Uri(path: '/achats', queryParameters: {'filtre': ?filtre, if (nouveau) 'nouveau': '1'}).toString());
