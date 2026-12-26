/// Console de maintenance (js/views/maintenance.js) — compte développeurs uniquement (droit maintenance) :
/// diagnostiquer un problème signalé sur le terrain SANS montrer de chiffres sensibles (seulement des compteurs).
///   1. Santé (version, réseau, stockage chiffré de l'appareil, utilisateurs actifs)
///   2. Utilisation par module et par personne (30 jours), volume des données
///   3. Sécurité (connexions, échecs, comptes bloqués, mots de passe temporaires)
///   4. Synchronisation, erreurs techniques
///   5. Sauvegarde CHIFFRÉE (phrase secrète → PBKDF2 310 000 tours + AES-256-GCM, par le cœur C) ;
///      l'outil « Déchiffrer » rend le fichier au format du web pour une restauration par la console web.
library;

import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:btp_noyau/btp_noyau.dart';
import 'package:file_picker/file_picker.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../config.dart';
import '../../../donnees/depot.dart';
import '../../../outils/diagnostic.dart';
import '../../../outils/format.dart';
import '../../../securite/coffre.dart';
import '../../../services/serveur.dart';
import '../../../services/session.dart';
import '../../composants/animations.dart';
import '../../composants/elements.dart';
import '../../composants/page.dart';
import '../../theme.dart';

const _noms = {
  'parametres': 'Paramètres', 'chantiers': 'Chantiers', 'marges': 'Marges', 'lignesBudget': 'Lignes de budget', 'depenses': 'Dépenses',
  'articles': 'Articles', 'mouvementsStock': 'Mouvements de stock', 'demandesAchat': 'Demandes d\'achat', 'rapports': 'Rapports',
  'signalements': 'Signalements', 'etapes': 'Étapes', 'produits': 'Produits', 'tarifs': 'Tarifs', 'clients': 'Clients', 'ventes': 'Ventes',
  'livraisons': 'Livraisons', 'mouvementsProduits': 'Mouvements produits', 'encaissements': 'Encaissements', 'utilisateurs': 'Comptes',
};

const formatSauvegardeChiffree = 'btp-sauvegarde-chiffree-v1';
const _iterations = 310000;

String _taille(num o) => o > 1024 * 1024 * 1024
    ? '${nombre(o / 1073741824, decimales: 1)} Go'
    : o > 1024 * 1024
        ? '${nombre(o / 1048576, decimales: 1)} Mo'
        : '${(o / 1024).ceil().clamp(1, 1 << 30)} Ko';

/// Chiffre une sauvegarde avec une phrase secrète (le fichier ne s'ouvre qu'avec elle)
Map<String, dynamic> chiffrerSauvegarde(String contenu, String phrase) {
  final n = Noyau.instance;
  final sel = n.aleatoire(16), iv = n.aleatoire(12);
  final cle = n.pbkdf2(utf8.encode(phrase), sel, _iterations);
  try {
    return {
      'application': 'Build Tracking Pro', 'format': formatSauvegardeChiffree, 'kdf': 'PBKDF2-SHA256', 'iterations': _iterations,
      'sel': base64.encode(sel), 'iv': base64.encode(iv), 'donnees': base64.encode(n.chiffrer(cle, iv, utf8.encode(contenu))),
    };
  } finally {
    cle.fillRange(0, cle.length, 0);
  }
}

/// Déchiffre une sauvegarde ; lève une exception si la phrase est fausse ou le fichier modifié
String dechiffrerSauvegarde(Map<String, dynamic> f, String phrase) {
  if (f['format'] != formatSauvegardeChiffree) throw const FormatException('Ce fichier n\'est pas une sauvegarde chiffrée.');
  final iter = (f['iterations'] as num?)?.toInt() ?? 0;
  if (iter < 100000 || iter > 5000000) throw const FormatException('Sauvegarde invalide.');
  final n = Noyau.instance;
  final cle = n.pbkdf2(utf8.encode(phrase), base64.decode('${f['sel']}'), iter);
  try {
    return utf8.decode(n.dechiffrer(cle, base64.decode('${f['iv']}'), base64.decode('${f['donnees']}')));
  } finally {
    cle.fillRange(0, cle.length, 0);
  }
}

class EcranMaintenance extends StatefulWidget {
  const EcranMaintenance({super.key});
  @override
  State<EcranMaintenance> createState() => _EcranMaintenanceState();
}

class _EcranMaintenanceState extends State<EcranMaintenance> {
  List<Map<String, dynamic>> _connexions = const [], _erreurs = const [];
  int? _stockage;
  bool _synchro = false;

  @override
  void initState() {
    super.initState();
    _charger();
  }

  Future<void> _charger() async {
    final c = await Session.instance.connexions();
    final e = await Diagnostic.erreurs();
    var total = 0;
    try {
      await for (final f in Coffre.instance.dossier.list(recursive: true, followLinks: false)) {
        if (f is File) total += await f.length();
      }
    } catch (_) {}
    if (mounted) setState(() { _connexions = c; _erreurs = e; _stockage = total; });
  }

  Map<String, List<Map<String, dynamic>>> get _donnees => {for (final c in collectionsServeur) c: Depot.instance.lister(c)};

  Future<void> _synchroniser() async {
    if (!ServeurBtp.instance.estConnecte) {
      message(context, 'Pas de réseau');
      return;
    }
    setState(() => _synchro = true);
    await Depot.instance.synchroniser();
    if (mounted) {
      setState(() => _synchro = false);
      message(context, 'Synchronisation terminée', succes: true);
    }
  }

  Future<String?> _demanderPhrase({required bool nouvelle}) async {
    final a = TextEditingController(), b = TextEditingController();
    String? erreur;
    return showDialog<String>(
      context: context,
      builder: (c) => StatefulBuilder(builder: (c, maj) => AlertDialog(
        title: Text(nouvelle ? 'Phrase secrète de la sauvegarde' : 'Phrase secrète'),
        content: SizedBox(width: 420, child: Column(mainAxisSize: MainAxisSize.min, children: [
          if (nouvelle)
            Text('Sans cette phrase, la sauvegarde est illisible — même pour nous. Notez-la en lieu sûr (12 caractères au moins).',
                style: c.t.bodySmall),
          const SizedBox(height: 12),
          TextField(controller: a, obscureText: true, autofocus: true, decoration: const InputDecoration(labelText: 'Phrase secrète')),
          if (nouvelle) ...[
            const SizedBox(height: 10),
            TextField(controller: b, obscureText: true, decoration: const InputDecoration(labelText: 'Confirmer la phrase')),
          ],
          if (erreur != null) Padding(padding: const EdgeInsets.only(top: 10), child: Text(erreur!, style: TextStyle(color: c.c.critique))),
        ])),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c), child: const Text('Annuler')),
          FilledButton(
            onPressed: () {
              final p = a.text;
              if (nouvelle) {
                final faible = Noyau.instance.soliditeMotDePasse(p);
                if (p.length < 12) return maj(() => erreur = '12 caractères au moins.');
                if (faible.isNotEmpty) return maj(() => erreur = faible);
                if (p != b.text) return maj(() => erreur = 'Les deux phrases sont différentes.');
              }
              Navigator.pop(c, p);
            },
            child: const Text('Valider'),
          ),
        ],
      )),
    );
  }

  Future<void> _sauvegarder() async {
    final phrase = await _demanderPhrase(nouvelle: true);
    if (phrase == null || !mounted) return;
    final code = Session.instance.entreprise!.code;
    final comptes = [
      // Jamais d'empreinte de mot de passe dans une sauvegarde de l'application native
      for (final u in Session.instance.comptes) {...u}..removeWhere((k, _) => const {'mdp', 'tentativesEchouees', 'bloqueJusqua'}.contains(k)),
    ];
    final contenu = jsonEncode({
      'application': 'Build Tracking Pro', 'entreprise': code, 'version': versionApp, 'date': DateTime.now().toUtc().toIso8601String(),
      'donnees': {..._donnees, 'utilisateurs': comptes},
    });
    final fichier = utf8.encode(jsonEncode(chiffrerSauvegarde(contenu, phrase)));
    final r = await FilePicker.saveFile(dialogTitle: 'Enregistrer la sauvegarde chiffrée', fileName: 'sauvegarde_btp_${code}_${aujourdhui()}.btpchiffre', bytes: Uint8List.fromList(fichier));
    if (r != null && mounted) message(context, 'Sauvegarde chiffrée enregistrée', succes: true);
  }

  Future<void> _dechiffrer() async {
    final f = await FilePicker.pickFiles(dialogTitle: 'Choisir une sauvegarde chiffrée', type: FileType.any);
    if (f.isEmpty || !mounted) return;
    Map<String, dynamic> lu;
    try {
      if ((await f.first.length() ?? 0) > 200 * 1024 * 1024) throw const FormatException();
      lu = Map<String, dynamic>.from(jsonDecode(utf8.decode(await f.first.xFile.readAsBytes())) as Map);
      if (lu['format'] != formatSauvegardeChiffree) throw const FormatException();
    } catch (_) {
      if (mounted) message(context, 'Ce fichier n\'est pas une sauvegarde chiffrée de Build Tracking Pro.', erreur: true);
      return;
    }
    final phrase = await _demanderPhrase(nouvelle: false);
    if (phrase == null || !mounted) return;
    String clair;
    try {
      clair = dechiffrerSauvegarde(lu, phrase);
    } catch (_) {
      if (mounted) message(context, 'Phrase secrète incorrecte ou fichier modifié.', erreur: true);
      return;
    }
    if (!mounted) return;
    if (!await confirmer(context, 'Fichier en clair', 'Le fichier déchiffré contient toutes les données de l\'entreprise, lisibles par qui l\'ouvre. '
        'Utilisez-le seulement pour une restauration depuis la console web, puis supprimez-le.', oui: 'Enregistrer en clair', danger: true)) {
      return;
    }
    final r = await FilePicker.saveFile(dialogTitle: 'Enregistrer la sauvegarde déchiffrée', fileName: 'sauvegarde_btp_dechiffree_${aujourdhui()}.json',
        bytes: Uint8List.fromList(utf8.encode(clair)));
    if (r != null && mounted) message(context, 'Sauvegarde déchiffrée enregistrée', succes: true);
  }

  @override
  Widget build(BuildContext context) {
    if (!Session.instance.peut('maintenance')) {
      return const PageBtp(titre: 'Maintenance', enfants: [EtatVide(icone: Icons.lock_outline_rounded, titre: 'Réservé aux développeurs')]);
    }
    return ListenableBuilder(
      listenable: Depot.instance,
      builder: (context, _) {
        final d = Depot.instance;
        final donnees = _donnees;
        final tailles = {for (final e in donnees.entries) e.key: utf8.encode(jsonEncode(e.value)).length};
        final depuis30 = DateTime.now().subtract(const Duration(days: 30));
        final depuis7 = DateTime.now().subtract(const Duration(days: 7));
        DateTime? date(Map j) => DateTime.tryParse('${j['date'] ?? ''}');
        final journal = d.journal.where((j) => (date(j) ?? DateTime(2000)).isAfter(depuis30)).toList();
        final parModule = <String, int>{}, parPersonne = <String, int>{};
        for (final j in journal) {
          parModule['${j['collection']}'] = (parModule['${j['collection']}'] ?? 0) + 1;
          parPersonne['${j['utilisateurNom'] ?? '?'}'] = (parPersonne['${j['utilisateurNom'] ?? '?'}'] ?? 0) + 1;
        }
        final modules = parModule.entries.toList()..sort((a, b) => b.value.compareTo(a.value));
        final personnes = (parPersonne.entries.toList()..sort((a, b) => b.value.compareTo(a.value))).take(8).toList();
        final max = modules.isEmpty ? 1 : modules.first.value;
        final c7 = _connexions.where((j) => (date(j) ?? DateTime(2000)).isAfter(depuis7)).toList();
        final reussies = c7.where((j) => j['action'] == 'connexion').toList();
        final echecs = c7.where((j) => j['action'] == 'echec_connexion').length;
        final actifs = reussies.map((j) => j['utilisateurId']).toSet().length;
        final comptes = Session.instance.comptes;
        final bloques = comptes.where((u) => ((u['bloqueJusqua'] as num?) ?? 0) > DateTime.now().millisecondsSinceEpoch).toList();
        final temporaires = comptes.where((u) => u['doitChangerMdp'] == true).length;
        final code = Session.instance.entreprise?.code ?? '';
        final enLigne = ServeurBtp.instance.estConnecte;

        final gauche = [
          TitreSection('Utilisation par module', sousTitre: '30 derniers jours, sur cet appareil'),
          Carte(child: modules.isEmpty
              ? Text('Aucune saisie sur les 30 derniers jours.', style: context.t.bodySmall)
              : Column(children: [
                  for (final (i, m) in modules.indexed)
                    Apparition(index: i, child: Padding(
                      padding: const EdgeInsets.symmetric(vertical: 5),
                      child: Row(children: [
                        SizedBox(width: 150, child: Text(_noms[m.key] ?? m.key, overflow: TextOverflow.ellipsis)),
                        Expanded(child: JaugeAnimee(pourcent: m.value / max * 100, couleur: context.c.info)),
                        SizedBox(width: 44, child: Text(nombre(m.value), textAlign: TextAlign.right, style: const TextStyle(fontWeight: FontWeight.w700))),
                      ]),
                    )),
                ])),
          const SizedBox(height: 16),
          TitreSection('Personnes les plus actives', sousTitre: '30 derniers jours'),
          Carte(child: personnes.isEmpty
              ? Text('Aucune activité.', style: context.t.bodySmall)
              : Column(children: [for (final p in personnes) LigneInfo(p.key, '${nombre(p.value)} saisie(s)', icone: Icons.person_outline_rounded)])),
          const SizedBox(height: 16),
          TitreSection('Volume des données', sousTitre: 'Chiffrées dans le coffre de l\'appareil'),
          Carte(child: Column(children: [
            for (final e in donnees.entries)
              if (e.value.isNotEmpty) LigneInfo(_noms[e.key] ?? e.key, '${nombre(e.value.length)} · ${_taille(tailles[e.key]!)}'),
            const Divider(),
            LigneInfo('Total', _taille(tailles.values.fold(0, (a, b) => a + b))),
          ])),
        ];

        final droite = [
          TitreSection('Sécurité', sousTitre: '7 derniers jours, sur cet appareil'),
          Carte(child: Column(children: [
            LigneInfo('Connexions réussies', nombre(reussies.length), icone: Icons.login_rounded),
            LigneInfo('Échecs de connexion', nombre(echecs), icone: Icons.gpp_maybe_outlined),
            LigneInfo('Comptes bloqués', bloques.isEmpty ? 'Aucun' : bloques.map((u) => u['nom']).join(', '), icone: Icons.lock_clock_outlined),
            LigneInfo('Mots de passe temporaires', nombre(temporaires), icone: Icons.key_outlined),
            Align(alignment: Alignment.centerLeft, child: TextButton.icon(onPressed: () => context.go('/comptes'), icon: const Icon(Icons.manage_accounts_outlined), label: const Text('Gérer les comptes'))),
          ])),
          const SizedBox(height: 16),
          TitreSection('Synchronisation'),
          Carte(child: Column(children: [
            LigneInfo('En attente', nombre(d.enAttente), icone: Icons.cloud_upload_outlined),
            LigneInfo('Dernière synchronisation', d.derniereSynchro == null ? '—' : '${dateFr(d.derniereSynchro!.toIso8601String())} à ${heure(d.derniereSynchro!.toIso8601String())}', icone: Icons.history_rounded),
            Align(alignment: Alignment.centerLeft, child: BoutonAction(
              onPressed: _synchro ? null : _synchroniser,
              icone: Icons.sync_rounded,
              texte: 'Synchroniser',
              secondaire: true,
              largeurPleine: false,
            )),
          ])),
          const SizedBox(height: 16),
          TitreSection('Erreurs techniques', sousTitre: '${_erreurs.length} sur cet appareil'),
          Carte(child: _erreurs.isEmpty
              ? const Row(children: [Pastille('Rien à signaler', ton: Ton.ok, icone: Icons.check_circle_outline_rounded)])
              : Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  for (final e in _erreurs.take(15))
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 6),
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        SelectableText('${e['message']}', style: const TextStyle(fontFamily: 'monospace', fontSize: 12.5)),
                        Text('${dateFr(e['date'])} ${heure(e['date'])} · ${e['source']}', style: context.t.bodySmall),
                      ]),
                    ),
                  TextButton.icon(
                    onPressed: () async { await Diagnostic.effacer(); _charger(); },
                    icon: const Icon(Icons.delete_outline_rounded),
                    label: const Text('Effacer le journal'),
                  ),
                ])),
          const SizedBox(height: 16),
          TitreSection('Sauvegarde', sousTitre: 'Toujours chiffrée par une phrase secrète'),
          Carte(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            FilledButton.tonalIcon(onPressed: _sauvegarder, icon: const Icon(Icons.enhanced_encryption_outlined), label: const Text('Télécharger une sauvegarde chiffrée')),
            const SizedBox(height: 8),
            OutlinedButton.icon(onPressed: _dechiffrer, icon: const Icon(Icons.no_encryption_gmailerrorred_outlined), label: const Text('Déchiffrer une sauvegarde')),
            const SizedBox(height: 10),
            Text('PBKDF2-SHA-256 (310 000 tours) + AES-256-GCM, calculés par le cœur de sécurité. Aucune empreinte de mot de passe n\'y figure. '
                'Les données restent d\'abord sur le serveur de l\'entreprise : la sauvegarde est une copie de secours.', style: context.t.bodySmall),
          ])),
        ];

        return PageBtp(
          titre: 'Maintenance',
          sousTitre: 'Console technique · entreprise $code',
          actions: [IconButton(onPressed: () => context.go('/profil-entreprise'), tooltip: 'Profil de l\'entreprise', icon: const Icon(Icons.business_rounded))],
          enfants: [
            Apparition(child: Carte(
              bordure: _erreurs.isEmpty ? context.c.ok : context.c.attention,
              child: Row(children: [
                Icon(_erreurs.isEmpty ? Icons.verified_rounded : Icons.report_problem_outlined, color: _erreurs.isEmpty ? context.c.ok : context.c.attention, size: 30),
                const SizedBox(width: 14),
                Expanded(child: Text(
                  _erreurs.isEmpty ? 'Aucune erreur technique enregistrée sur cet appareil' : '${_erreurs.length} erreur(s) technique(s) à examiner',
                  style: context.t.titleMedium?.copyWith(fontWeight: FontWeight.w700),
                )),
              ]),
            )),
            const SizedBox(height: 16),
            Grille(largeurMin: 220, enfants: [
              TuileKpi(libelle: 'Version', valeur: 0, format: (_) => versionApp, detail: 'Application ${Platform.operatingSystem}', icone: Icons.info_outline_rounded, ton: Ton.info),
              TuileKpi(libelle: 'Réseau', valeur: 0, format: (_) => enLigne ? 'En ligne' : 'Hors ligne', detail: '${d.enAttente} opération(s) en attente',
                  icone: enLigne ? Icons.wifi_rounded : Icons.wifi_off_rounded, ton: enLigne ? Ton.ok : Ton.attention),
              TuileKpi(libelle: 'Stockage chiffré', valeur: (_stockage ?? 0).toDouble(), format: (v) => _stockage == null ? '…' : _taille(v), detail: 'Coffre de l\'appareil (AES-256-GCM)',
                  icone: Icons.lock_outline_rounded, ton: Ton.neutre),
              TuileKpi(libelle: 'Utilisateurs actifs (7 j)', valeur: actifs.toDouble(), format: (v) => nombre(v), detail: '${reussies.length} connexion(s) ici',
                  icone: Icons.people_outline_rounded, ton: Ton.accent),
            ]),
            const SizedBox(height: 8),
            if (context.large)
              Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: gauche)),
                const SizedBox(width: 20),
                Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: droite)),
              ])
            else ...[...gauche, const SizedBox(height: 16), ...droite],
          ],
        );
      },
    );
  }
}
