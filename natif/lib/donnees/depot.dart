/// Dépôt des données de l'entreprise sur l'appareil + SYNCHRONISATION avec le serveur.
///
/// Même principe que l'application web (js/store.js et js/sync.js), pour le terrain au Cameroun :
///   - toute saisie est d'abord enregistrée sur l'appareil (coffre chiffré par le cœur C) : on n'attend
///     jamais le réseau ; chaque saisie ajoute une ligne dans la file d'envoi ;
///   - dès que le serveur est joignable, la file part dans l'ordre (fonction `enregistrer_document`), puis
///     l'appareil reçoit les modifications des autres (et en temps réel quand la connexion est ouverte) ;
///   - le serveur fait foi : une modification refusée (droits, seuils, circuit des achats) est annulée sur
///     l'appareil avec la raison ; un conflit est signalé (la dernière version reçue est gardée, l'ancienne
///     reste dans le journal du serveur) ; l'appareil ne reçoit que ce que le rôle a le droit de voir.
library;

import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:supabase/supabase.dart';

import '../outils/format.dart';
import '../securite/coffre.dart';
import '../services/serveur.dart';

/// Collections gardées sur le serveur (identiques à COLLECTIONS_SERVEUR du web)
const collectionsServeur = ['parametres', 'chantiers', 'marges', 'lignesBudget', 'depenses', 'articles',
  'mouvementsStock', 'demandesAchat', 'rapports', 'signalements', 'etapes',
  'produits', 'tarifs', 'clients', 'ventes', 'livraisons', 'mouvementsProduits', 'encaissements'];

/// Codes d'erreur du serveur qui veulent dire « refusé » (et non « pas de réseau »)
const _codesRefus = ['42501', '22023', '23514', 'P0001'];

enum EtatSynchro { ok, envoi, attente, horsLigne, local }

/// Événement à montrer à la personne (refus, conflit, changement de droits)
class AvisSynchro {
  AvisSynchro(this.texte, {this.erreur = false});
  final String texte;
  final bool erreur;
}

class Depot extends ChangeNotifier {
  Depot._();
  static final Depot instance = Depot._();

  String? _code;
  Map<String, dynamic>? utilisateur;
  final Map<String, Map<String, Map<String, dynamic>>> _cols = {};
  List<Map<String, dynamic>> _file = [];
  List<Map<String, dynamic>> _journal = [];
  String? _curseur;
  String? _signatureDroits;
  final Map<String, Timer> _sauvegardes = {};
  Timer? _periodique, _regroupement;
  RealtimeChannel? _canal;
  bool _envoiEnCours = false, _relance = false;
  EtatSynchro etat = EtatSynchro.local;
  DateTime? derniereSynchro;
  final _avis = StreamController<AvisSynchro>.broadcast();

  /// Messages à afficher (refus, conflits) : l'interface les écoute
  Stream<AvisSynchro> get avis => _avis.stream;
  bool get ouvert => _code != null;
  String? get code => _code;
  int get enAttente => _file.where((o) => o['envoye'] != true).length;

  /// Rôle qui gère les comptes (il reçoit la liste à jour des profils), rappel fourni par la session
  bool Function()? gereLesComptes;
  /// Profil relu sur le serveur : la session met à jour le compte local (rôle, chantiers)
  Future<bool> Function(Map<String, dynamic> profil)? appliquerProfil;
  /// Liste des comptes de l'entreprise relue sur le serveur (pour la direction)
  Future<void> Function(List<Map<String, dynamic>> profils)? actualiserComptes;

  /* ================================ Ouverture ================================ */

  Future<void> ouvrir(String code, Map<String, dynamic> u) async {
    if (_code == code) { utilisateur = u; return; }
    await fermer();
    _code = code;
    utilisateur = u;
    for (final nom in collectionsServeur) {
      final lu = await Coffre.instance.lire(code, 'col_$nom');
      _cols[nom] = {
        if (lu is Map) for (final e in lu.entries) if (e.value is Map) e.key as String: Map<String, dynamic>.from(e.value as Map),
      };
    }
    final f = await Coffre.instance.lire(code, 'file_sync');
    _file = [if (f is List) for (final o in f) if (o is Map) Map<String, dynamic>.from(o)];
    final j = await Coffre.instance.lire(code, 'journal');
    _journal = [if (j is List) for (final o in j) if (o is Map) Map<String, dynamic>.from(o)];
    final m = await Coffre.instance.lire(code, 'synchro');
    if (m is Map) {
      _curseur = m['curseur'] as String?;
      _signatureDroits = m['droits'] as String?;
      derniereSynchro = DateTime.tryParse('${m['derniere'] ?? ''}');
    }
    _etat();
    _periodique = Timer.periodic(const Duration(seconds: 60), (_) => synchroniser());
    notifyListeners();
  }

  /// Ferme l'entreprise : plus rien en mémoire (verrouillage, déconnexion)
  Future<void> fermer() async {
    await enregistrerTout();
    _periodique?.cancel();
    _regroupement?.cancel();
    await _arreterTempsReel();
    _cols.clear();
    _file = [];
    _journal = [];
    _curseur = null;
    _signatureDroits = null;
    _code = null;
    utilisateur = null;
    etat = EtatSynchro.local;
  }

  /* ================================ Lecture ================================ */

  List<Map<String, dynamic>> lister(String collection, [bool Function(Map<String, dynamic>)? filtre]) {
    final docs = _cols[collection]?.values ?? const Iterable<Map<String, dynamic>>.empty();
    return filtre == null ? docs.toList() : docs.where(filtre).toList();
  }

  Map<String, dynamic>? obtenir(String collection, String? id) => id == null ? null : _cols[collection]?[id];

  List<Map<String, dynamic>> get journal => List.unmodifiable(_journal.reversed);
  List<Map<String, dynamic>> get fileSync => List.unmodifiable(_file);

  /* ================================ Écriture ================================ */

  /// Crée ou met à jour un document (dates et auteur remplis, historique, file d'envoi)
  Future<Map<String, dynamic>> enregistrer(String collection, Map<String, dynamic> doc, [String description = '']) async {
    final u = utilisateur;
    final maintenant = DateTime.now().toUtc().toIso8601String();
    final id = (doc['id'] as String?) ?? nouvelId(collection.substring(0, 3));
    final nouveau = obtenir(collection, id) == null;
    final a = <String, dynamic>{
      ...doc,
      'id': id,
      'creeLe': doc['creeLe'] ?? maintenant,
      'creePar': doc['creePar'] ?? u?['id'] ?? 'systeme',
      'modifieLe': maintenant,
      'modifiePar': u?['id'] ?? 'systeme',
    };
    (_cols[collection] ??= {})[id] = a;
    _sauver(collection);
    _tracer(nouveau ? 'creation' : 'modification', collection, id, description, a['chantierId'] as String?);
    _ajouterFile(collection, id, 'ecriture');
    notifyListeners();
    _demanderSynchro();
    return a;
  }

  Future<void> supprimer(String collection, String id, [String description = '']) async {
    final ancien = _cols[collection]?.remove(id);
    _sauver(collection);
    _tracer('suppression', collection, id, description, ancien?['chantierId'] as String?);
    _ajouterFile(collection, id, 'suppression');
    notifyListeners();
    _demanderSynchro();
  }

  /// Note une action dans l'historique de l'appareil sans créer de document (ex. gestion des comptes :
  /// le serveur tient en plus son propre journal d'audit, infalsifiable depuis l'application)
  Future<void> journaliser(String collection, String docId, String description, {String action = 'modification'}) async {
    _tracer(action, collection, docId, description, null);
    notifyListeners();
  }

  void _tracer(String action, String collection, String docId, String description, String? chantierId) {
    final u = utilisateur;
    _journal.add({
      'id': nouvelId('jou'), 'date': DateTime.now().toUtc().toIso8601String(), 'utilisateurId': u?['id'] ?? 'systeme',
      'utilisateurNom': u?['nom'] ?? 'Système', 'action': action, 'collection': collection, 'docId': docId,
      'chantierId': chantierId, 'description': description,
    });
    if (_journal.length > 3000) _journal = _journal.sublist(_journal.length - 3000);
    _sauver('journal');
  }

  void _ajouterFile(String collection, String id, String operation) {
    _file.add({'id': nouvelId('syn'), 'collection': collection, 'docId': id, 'operation': operation,
      'date': DateTime.now().toUtc().toIso8601String(), 'envoye': false});
    _sauver('file_sync');
    _etat();
  }

  /// Écriture différée (regroupe les saisies rapprochées), chiffrée par le coffre
  void _sauver(String nom) {
    _sauvegardes[nom]?.cancel();
    _sauvegardes[nom] = Timer(const Duration(milliseconds: 300), () => _ecrireMaintenant(nom));
  }

  Future<void> _ecrireMaintenant(String nom) async {
    final code = _code;
    if (code == null) return;
    _sauvegardes.remove(nom)?.cancel();
    final Object valeur = switch (nom) {
      'file_sync' => _file,
      'journal' => _journal,
      'synchro' => {'curseur': _curseur, 'droits': _signatureDroits, 'derniere': derniereSynchro?.toIso8601String()},
      _ => _cols[nom] ?? {},
    };
    await Coffre.instance.ecrire(code, nom == 'file_sync' || nom == 'journal' || nom == 'synchro' ? nom : 'col_$nom', valeur);
  }

  Future<void> enregistrerTout() async {
    for (final nom in [..._sauvegardes.keys]) {
      await _ecrireMaintenant(nom);
    }
  }

  /* ================================ Synchronisation ================================ */

  void _etat([EtatSynchro? force]) {
    final s = ServeurBtp.instance;
    etat = force ?? (!s.joignable ? EtatSynchro.horsLigne : enAttente > 0 ? EtatSynchro.attente : s.estConnecte ? EtatSynchro.ok : EtatSynchro.local);
    notifyListeners();
  }

  void _demanderSynchro() {
    _regroupement?.cancel();
    _regroupement = Timer(const Duration(milliseconds: 500), synchroniser);
  }

  bool get _serveurPret => ServeurBtp.instance.estConnecte && !ServeurBtp.instance.codeDemande && _code != null;

  /// Envoie la file puis reçoit les modifications des autres. Sans réseau : rien n'est perdu.
  Future<void> synchroniser() async {
    if (_envoiEnCours) { _relance = true; return; }
    if (!ServeurBtp.instance.connecte || _code == null) { _etat(); return; }
    if (!ServeurBtp.instance.joignable) ServeurBtp.instance.joignable = true; // nouvel essai
    _envoiEnCours = true;
    _etat(EtatSynchro.envoi);
    try {
      await _envoyerFile();
      await _verifierMesDroits();
      await _actualiserComptes();
      await _recevoir();
      derniereSynchro = DateTime.now();
      _sauver('synchro');
      if (_canal == null) _ecouterServeur();
    } catch (e) {
      if (estErreurReseau(e)) ServeurBtp.instance.joignable = false;
    } finally {
      _envoiEnCours = false;
      _etat();
      if (_relance) { _relance = false; Timer(const Duration(milliseconds: 300), synchroniser); }
    }
  }

  SupabaseClient get _sb => ServeurBtp.instance.client();

  Future<void> _envoyerFile() async {
    final file = _file.where((o) => o['envoye'] != true).toList()..sort((a, b) => '${a['date']}'.compareTo('${b['date']}'));
    final refus = <String>[];
    var conflits = 0;
    for (final op in file) {
      if (!_serveurPret) break;
      final col = op['collection'] as String, id = op['docId'] as String;
      if (!collectionsServeur.contains(col)) { _marquer(op); continue; }
      final doc = obtenir(col, id);
      final supprime = op['operation'] == 'suppression' || doc == null;
      try {
        final r = await _sb.rpc('enregistrer_document', params: {
          'p_collection': col, 'p_id': id, 'p_donnees': supprime ? <String, dynamic>{} : doc,
          'p_version_base': (doc?['_version'] as num?)?.toInt() ?? 0, 'p_supprime': supprime,
        }).timeout(const Duration(seconds: 30));
        final data = r is Map ? r : const {};
        if (doc != null && !supprime) _cols[col]![id] = {...doc, '_version': data['version']};
        if (data['conflit'] == true) conflits++;
        _marquer(op);
        _sauver(col);
      } on PostgrestException catch (e) {
        if (_codesRefus.contains(e.code)) {
          final m = messageErreur(e);
          refus.add(m);
          _marquer(op, refus: m);
          await _restaurerDepuisServeur(col, id);
          continue;
        }
        rethrow;
      }
    }
    if (refus.isNotEmpty) _avis.add(AvisSynchro('${refus.length} modification(s) refusée(s) par le serveur : ${refus.first}', erreur: true));
    if (conflits > 0) _avis.add(AvisSynchro('$conflits document(s) modifié(s) aussi par quelqu\'un d\'autre : votre version a été gardée, l\'ancienne est dans le journal.'));
    // Opérations envoyées depuis plus de 7 jours : retirées de la file
    final limite = DateTime.now().subtract(const Duration(days: 7)).toUtc().toIso8601String();
    _file.removeWhere((o) => o['envoye'] == true && '${o['envoyeLe'] ?? ''}'.compareTo(limite) < 0);
    _sauver('file_sync');
  }

  void _marquer(Map<String, dynamic> op, {String? refus}) {
    op['envoye'] = true;
    op['envoyeLe'] = DateTime.now().toUtc().toIso8601String();
    if (refus != null) op['refus'] = refus;
    _sauver('file_sync');
  }

  Future<void> _restaurerDepuisServeur(String col, String id) async {
    final d = await _sb.from('documents').select('donnees, version, supprime')
        .eq('entreprise_code', _code!).eq('collection', col).eq('id', id).maybeSingle();
    if (d != null && d['supprime'] != true) {
      (_cols[col] ??= {})[id] = {...Map<String, dynamic>.from(d['donnees'] as Map), 'id': id, '_version': d['version']};
    } else {
      _cols[col]?.remove(id);
    }
    _sauver(col);
    notifyListeners();
  }

  Future<void> _recevoir() async {
    final premiere = _curseur == null;
    var curseur = _curseur ?? '1970-01-01T00:00:00Z';
    final attente = {for (final o in _file.where((o) => o['envoye'] != true)) '${o['collection']}/${o['docId']}'};
    final vus = <String>{};
    var changements = 0;
    const lot = 200;
    for (;;) {
      final data = await _sb.from('documents').select('collection, id, donnees, version, supprime, modifie_le')
          .eq('entreprise_code', _code!).gt('modifie_le', curseur).order('modifie_le', ascending: true).limit(lot)
          .timeout(const Duration(seconds: 40));
      for (final d in data) {
        final col = d['collection'] as String, id = d['id'] as String;
        final cle = '$col/$id';
        vus.add(cle);
        if (attente.contains(cle) || !collectionsServeur.contains(col)) continue;
        if (d['supprime'] == true) {
          _cols[col]?.remove(id);
        } else {
          (_cols[col] ??= {})[id] = {...Map<String, dynamic>.from(d['donnees'] as Map), 'id': id, '_version': d['version']};
        }
        _sauver(col);
        changements++;
      }
      if (data.isNotEmpty) curseur = data.last['modifie_le'] as String;
      if (data.length < lot) break;
    }
    // Première réception : le serveur fait foi (ce que ce rôle ne voit plus est retiré de l'appareil)
    if (premiere && vus.isNotEmpty) {
      for (final nom in collectionsServeur) {
        final m = _cols[nom];
        if (m == null) continue;
        final retires = m.keys.where((id) => !vus.contains('$nom/$id') && !attente.contains('$nom/$id')).toList();
        for (final id in retires) { m.remove(id); changements++; }
        if (retires.isNotEmpty) _sauver(nom);
      }
    }
    if (vus.isNotEmpty || !premiere) _curseur = curseur;
    _sauver('synchro');
    if (changements > 0) notifyListeners();
  }

  /// Droits changés par la direction (affectation, rôle) : réception complète à nouveau
  Future<void> _verifierMesDroits() async {
    final p = await ServeurBtp.instance.rechargerProfil();
    if (p == null) return;
    final chantiers = [...((p['chantiers'] as List?) ?? const [])].map((e) => '$e').toList()..sort();
    final signature = '${p['role']}|${chantiers.join(',')}';
    final change = await appliquerProfil?.call(p) ?? false;
    if (_signatureDroits != signature) {
      _curseur = null;
      _signatureDroits = signature;
      _sauver('synchro');
    }
    if (change) _avis.add(AvisSynchro('Vos chantiers ou votre rôle ont été mis à jour par la direction.'));
  }

  Future<void> _actualiserComptes() async {
    if (gereLesComptes?.call() != true || actualiserComptes == null) return;
    final data = await _sb.from('profils').select('local_id, user_id, identifiant, nom, fonction, role, chantiers, actif').eq('entreprise_code', _code!);
    await actualiserComptes!(List<Map<String, dynamic>>.from(data));
  }

  /* ================================ Temps réel ================================ */

  void _ecouterServeur() {
    if (!ServeurBtp.instance.estConnecte || _code == null) return;
    final uid = ServeurBtp.instance.profil?['user_id'];
    void relancer(_) {
      _regroupement?.cancel();
      _regroupement = Timer(const Duration(milliseconds: 400), synchroniser);
    }
    _canal = _sb.channel('documents-$_code-natif')
      ..onPostgresChanges(event: PostgresChangeEvent.all, schema: 'public', table: 'documents',
          filter: PostgresChangeFilter(type: PostgresChangeFilterType.eq, column: 'entreprise_code', value: _code), callback: relancer)
      ..onPostgresChanges(event: PostgresChangeEvent.all, schema: 'public', table: 'profils',
          filter: gereLesComptes?.call() == true
              ? PostgresChangeFilter(type: PostgresChangeFilterType.eq, column: 'entreprise_code', value: _code)
              : PostgresChangeFilter(type: PostgresChangeFilterType.eq, column: 'user_id', value: uid),
          callback: relancer)
      ..subscribe();
  }

  Future<void> _arreterTempsReel() async {
    final c = _canal;
    _canal = null;
    if (c != null) {
      try { await _sb.removeChannel(c); } catch (_) {}
    }
  }

  /// Le serveur vient de se connecter (connexion, code 2FA saisi) : on écoute et on synchronise
  void serveurConnecte() {
    _arreterTempsReel().then((_) => synchroniser());
  }

  /// Le serveur est suspendu (verrouillage) : plus de temps réel
  Future<void> serveurSuspendu() async {
    await _arreterTempsReel();
    _etat();
  }

  /* ================================ Effacement ================================ */

  /// Oublie l'état de synchronisation (la prochaine réception repart de zéro)
  void oublierCurseur() {
    _curseur = null;
    _sauver('synchro');
  }
}
