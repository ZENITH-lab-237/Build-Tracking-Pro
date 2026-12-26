/// Messagerie de l'entreprise (js/messagerie-serveur.js + js/messagerie-regles.js), version native.
///
/// - Conversations directes et groupes (chantiers, direction) lus et écrits sur le SERVEUR ; le serveur vérifie
///   lui-même les règles hiérarchiques (RLS + fonction ouvrir_conversation).
/// - Chiffrement de BOUT EN BOUT (lib/securite/e2e.dart, compatible avec le web) dès que tous les participants
///   ont un appareil équipé ; sinon en clair, et l'écran le montre (pas de cadenas).
/// - Pièces jointes : stockage privé « messagerie », chiffrées sur l'appareil avant l'envoi ; à la réception,
///   déchiffrées en mémoire puis leur VRAI type est contrôlé par le cœur C avant tout affichage.
/// - Temps réel (nouveaux messages, accusés ✓✓, réactions), présence et « en train d'écrire » (canal privé).
/// - Hors ligne : derniers messages gardés dans le coffre chiffré ; un texte écrit sans réseau part au retour.
library;

import 'dart:async';
import 'dart:convert';

import 'package:btp_noyau/btp_noyau.dart';
import 'package:flutter/foundation.dart';
import 'package:supabase/supabase.dart' hide Session;

import '../outils/format.dart';
import '../securite/coffre.dart';
import '../securite/e2e.dart';
import '../services/serveur.dart';
import '../services/session.dart';
import 'droits.g.dart';

/* ================================ Règles (js/messagerie-regles.js) ================================ */

const delaiModification = Duration(minutes: 15);
const delaiSuppression = Duration(hours: 48);
const maxEpingles = 3;
const emojis = ['👍', '❤️', '😂', '😮', '😢', '🙏', '👏', '✅'];
const tailleMaxPiece = 10 * 1024 * 1024;
const dureeMaxVocal = Duration(minutes: 3);

/// Types de fichiers acceptés (liste fermée : pas de page web, pas de SVG, pas de programme)
const typesPieces = {
  'pdf': 'application/pdf', 'doc': 'application/msword', 'docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'xls': 'application/vnd.ms-excel', 'xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'ppt': 'application/vnd.ms-powerpoint', 'pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'txt': 'text/plain', 'csv': 'text/csv', 'jpg': 'image/jpeg', 'jpeg': 'image/jpeg', 'png': 'image/png', 'webp': 'image/webp',
};

/// Niveau hiérarchique (0 = support technique, hors hiérarchie)
const niveauxMessagerie = {
  'dg': 1, 'daf': 2, 'directeur_technique': 2, 'secretaire': 2,
  'directeur_travaux': 3, 'comptable': 3, 'responsable_achats': 3, 'qhse': 3, 'responsable_materiel': 3, 'commercial': 3, 'responsable_production': 3,
  'conducteur': 4, 'chef_chantier': 5, 'magasinier': 5, 'equipe': 6, 'developpeur': 0, 'concepteur': 0,
};

/// « a » peut-il ouvrir une conversation avec « b » ? null = oui, sinon la raison à afficher
String? refusEcrire(Map a, Map b) {
  if (a['user_id'] == b['user_id']) return '';
  if (b['actif'] == false) return 'Ce compte est désactivé.';
  const support = {'developpeur', 'concepteur'};
  if (support.contains(a['role']) || support.contains(b['role'])) return null;
  final na = niveauxMessagerie[a['role']] ?? 6, nb = niveauxMessagerie[b['role']] ?? 6;
  if (b['role'] == 'secretaire') return na <= 5 ? null : 'Passez par votre chef de chantier pour joindre le secrétariat.';
  if (nb < na - 2) {
    return b['role'] == 'dg'
        ? 'Le Directeur général se joint par le secrétariat de direction ou par votre hiérarchie.'
        : 'Pour joindre un(e) ${roles[b['role']]?.libelle ?? 'responsable'}, passez par votre responsable direct.';
  }
  final ca = ((a['chantiers'] as List?) ?? const []).toSet(), cb = ((b['chantiers'] as List?) ?? const []).toSet();
  if (na >= 4 && nb >= 4 && ca.intersection(cb).isEmpty) return 'Cette personne ne travaille pas sur vos chantiers.';
  return null;
}

/* ================================ Modèles ================================ */

class PieceJointe {
  PieceJointe(this.brut, {this.nom, this.type, this.iv, this.cle});
  final Map<String, dynamic> brut;
  final String? nom, type, iv;
  final Uint8List? cle;

  String get genre => '${brut['genre'] ?? 'document'}';
  String get nomAffiche => nom ?? '${brut['nom'] ?? 'Fichier'}';
  String get typeReel => type ?? '${brut['type'] ?? 'application/octet-stream'}';
  bool get chiffree => cle != null && iv != null;
  String? get chemin => brut['chemin'] as String?;
  num? get taille => brut['taille'] as num?;
  num? get duree => brut['duree'] as num?;
}

class Message {
  Message({
    required this.id, required this.conversationId, required this.auteur, required this.texte, required this.pieces, required this.envoyeLe,
    this.lectures = const {}, this.recus = const {}, this.reactions = const {}, this.repondA, this.modifieLe, this.supprimePourTous = false,
    this.transfere = false, this.chiffre = false, this.illisible, this.cle, this.epingleLe, this.enAttente = false,
  });
  final String id, conversationId, auteur, texte;
  final List<PieceJointe> pieces;
  final DateTime envoyeLe;
  final Map<String, String> lectures; // uuid -> date de lecture
  final Set<String> recus;
  final Map<String, String> reactions; // uuid -> émoji
  final String? repondA, modifieLe, epingleLe, illisible;
  final bool supprimePourTous, transfere, chiffre, enAttente;
  final Uint8List? cle;

  bool get modifiable => !supprimePourTous && !enAttente && DateTime.now().difference(envoyeLe) < delaiModification;
  bool get supprimable => !supprimePourTous && !enAttente && !pieces.any((p) => p.genre == 'appel') && DateTime.now().difference(envoyeLe) < delaiSuppression;

  /// Résumé pour la liste des conversations
  String get apercu {
    if (supprimePourTous) return 'Ce message a été supprimé';
    if (illisible != null) return 'Message chiffré (illisible sur cet appareil)';
    if (texte.isNotEmpty) return texte;
    final p = pieces.firstOrNull;
    if (p == null) return '';
    return switch (p.genre) {
      'appel' => p.brut['statut'] == 'termine' ? 'Appel vocal' : p.brut['statut'] == 'refuse' ? 'Appel refusé' : 'Appel manqué',
      'audio' => 'Message vocal',
      'image' => 'Photo',
      _ => 'Document : ${p.nomAffiche}',
    };
  }
}

class Conversation {
  Conversation(this.brut, {this.dernier, this.nonLus = 0});
  final Map<String, dynamic> brut;
  final Message? dernier;
  final int nonLus;

  String get id => '${brut['id']}';
  String get type => '${brut['type'] ?? 'directe'}';
  bool get groupe => type == 'groupe';
  List<String> get participants => [for (final p in (brut['participants'] as List?) ?? const []) '$p'];
  String? get ouvertePar => brut['ouverte_par'] as String?;
  String? get chantierId => brut['chantier_id'] as String?;
}

/// Pièce prête à partir (fichier choisi, photo, vocal)
class PieceAEnvoyer {
  const PieceAEnvoyer({required this.nom, required this.type, required this.genre, required this.octets, this.duree});
  final String nom, type, genre;
  final Uint8List octets;
  final int? duree;
}

class ErreurMessagerie implements Exception {
  ErreurMessagerie(this.message);
  final String message;
  @override
  String toString() => message;
}

/* ================================ Service ================================ */

class Messagerie extends ChangeNotifier {
  Messagerie._();
  static final Messagerie instance = Messagerie._();

  final _profils = <String, Map<String, dynamic>>{}; // uuid -> profil
  final _clesPubliques = <String, ({List<CleAppareil> cles, DateTime le})>{};
  final _participants = <String, List<String>>{};
  final _dechiffres = <String, Message>{};
  final _enLigne = <String>{}; // identifiants internes (comme le web)
  final _saisies = <String, Map<String, DateTime>>{};
  CleAppareil? _moi;
  RealtimeChannel? _canal, _presence;
  bool _demarre = false;
  int nonLusTotal = 0;
  DateTime _derniereSaisie = DateTime(2000);

  /// Dernier évènement temps réel (l'écran ouvert se met à jour)
  String? derniereConversationTouchee;

  SupabaseClient get _sb {
    if (!ServeurBtp.instance.estConnecte) throw ErreurMessagerie('La messagerie demande une connexion au serveur.');
    return ServeurBtp.instance.client();
  }

  String get _code => Session.instance.entreprise!.code;
  String? get monUuid => _demo?.moi ?? ServeurBtp.instance.profil?['user_id'] as String?;
  Map<String, dynamic>? profil(String? uuid) => uuid == null ? null : _profils[uuid];
  List<Map<String, dynamic>> get profils => _profils.values.toList();
  String nomDe(String? uuid) => '${_profils[uuid]?['nom'] ?? 'Ancien membre'}';
  String posteDe(String? uuid) => Session.posteDe(_profils[uuid]);
  bool get disponible => _demo != null || ServeurBtp.instance.estConnecte;

  /* ---------------- Démonstration (captures d'écran Linux uniquement : lib/main_capture.dart) ---------------- */
  _Demo? _demo;

  @visibleForTesting
  void activerDemo({required String moi, required List<Map<String, dynamic>> profils, required List<Conversation> conversations,
      required Map<String, List<Message>> fils, Set<String> enLigne = const {}, Map<String, List<String>> saisies = const {},
      Map<String, Uint8List> fichiers = const {}}) {
    _demo = _Demo(moi, conversations, fils, enLigne, saisies, fichiers);
    preparerPourEssai(profils);
  }

  /* ---------------- Démarrage / arrêt ---------------- */

  Future<void> demarrer() async {
    if (_demo != null) return;
    if (_demarre || !ServeurBtp.instance.estConnecte || monUuid == null) return;
    _demarre = true;
    try {
      await _chargerProfils(force: true);
      await _publierCle();
      unawaited(_preparerGroupes());
      _ecouter();
      _rejoindrePresence();
      unawaited(viderFileAttente());
      unawaited(actualiserNonLus());
    } catch (_) {
      _demarre = false;
    }
  }

  Future<void> arreter() async {
    _demarre = false;
    for (final c in [_canal, _presence]) {
      if (c != null) {
        try { await ServeurBtp.instance.client().removeChannel(c); } catch (_) {}
      }
    }
    _canal = _presence = null;
    _profils.clear();
    _clesPubliques.clear();
    _participants.clear();
    _dechiffres.clear();
    _enLigne.clear();
    _saisies.clear();
    _moi = null;
    _masques = _importants = null;
    nonLusTotal = 0;
  }

  Future<void> _chargerProfils({bool force = false}) async {
    if (_profils.isNotEmpty && !force) return;
    final data = await _sb.from('profils').select('user_id, entreprise_code, local_id, identifiant, nom, fonction, role, chantiers, actif');
    _profils
      ..clear()
      ..addEntries([for (final p in data) MapEntry('${p['user_id']}', Map<String, dynamic>.from(p))]);
  }

  Future<void> _preparerGroupes() async {
    final ch = [for (final c in Session.instance.chantiersVisibles(_chantiers())) if (c['statut'] != 'termine') {'id': c['id'], 'nom': c['nom']}];
    try { await _sb.rpc('assurer_groupes', params: {'p_chantiers': ch}); } catch (_) {}
  }

  List<Map<String, dynamic>> Function() _chantiers = () => const [];

  /// Branché par l'application (liste des chantiers du dépôt local)
  set sourceChantiers(List<Map<String, dynamic>> Function() f) => _chantiers = f;

  /* ---------------- Clés de l'appareil (chiffrement de bout en bout) ---------------- */

  Future<CleAppareil> _mesCles() async {
    final uuid = monUuid!;
    if (_moi?.userId == uuid) return _moi!;
    final c = Coffre.instance;
    final lu = await c.lire(_code, 'e2e_cles');
    final toutes = lu is Map ? Map<String, dynamic>.from(lu) : <String, dynamic>{};
    var appareil = Reglages.instance.lire<String>('appareil_id');
    if (appareil == null || !RegExp(r'^[A-Za-z0-9_-]{8,64}$').hasMatch(appareil)) {
      appareil = E2e.b64url(Noyau.instance.aleatoire(16));
      Reglages.instance.ecrire('appareil_id', appareil);
    }
    final m = toutes[uuid];
    if (m is Map && m['prive'] is String && m['appareilId'] == appareil) {
      _moi = CleAppareil(userId: uuid, appareilId: appareil, publique: Map<String, dynamic>.from(m['publique'] as Map), prive: E2e.deB64('${m['prive']}'));
    } else {
      final p = Noyau.instance.genererP256();
      _moi = CleAppareil(userId: uuid, appareilId: appareil, publique: E2e.jwk(p.publique), prive: p.prive);
      toutes[uuid] = {'appareilId': appareil, 'prive': E2e.b64(p.prive), 'publique': _moi!.publique, 'creeLe': DateTime.now().toUtc().toIso8601String()};
      await c.ecrire(_code, 'e2e_cles', toutes);
    }
    return _moi!;
  }

  Future<void> _publierCle() async {
    final m = await _mesCles();
    await _sb.from('cles_appareils').upsert({
      'user_id': m.userId, 'appareil_id': m.appareilId, 'entreprise_code': _code, 'cle_publique': m.publique, 'vu_le': DateTime.now().toUtc().toIso8601String(),
    }, onConflict: 'user_id,appareil_id');
    _clesPubliques.remove(m.userId);
  }

  Future<List<CleAppareil>> _clesDe(List<String> uuids) async {
    final manquants = [for (final u in uuids) if (DateTime.now().difference(_clesPubliques[u]?.le ?? DateTime(2000)) > const Duration(minutes: 1)) u];
    if (manquants.isNotEmpty) {
      final data = await _sb.from('cles_appareils').select('user_id, appareil_id, cle_publique').inFilter('user_id', manquants);
      for (final u in manquants) {
        _clesPubliques[u] = (
          cles: [for (final d in data) if (d['user_id'] == u) CleAppareil(userId: u, appareilId: '${d['appareil_id']}', publique: Map<String, dynamic>.from(d['cle_publique'] as Map))],
          le: DateTime.now(),
        );
      }
    }
    return [for (final u in uuids) ...?_clesPubliques[u]?.cles];
  }

  /// Code de sécurité d'une conversation directe (à comparer de visu entre les deux appareils)
  Future<({String code, int appareils})> codeSecurite(String autre) async {
    _clesPubliques.remove(autre);
    _clesPubliques.remove(monUuid);
    final cles = await _clesDe([monUuid!, autre]);
    return (code: E2e.codeSecurite(cles), appareils: cles.length);
  }

  Future<List<String>> _participantsDe(String conversationId) async {
    final c = _participants[conversationId];
    if (c != null) return c;
    final d = await _sb.from('conversations').select('participants').eq('id', conversationId).maybeSingle();
    final l = [for (final p in (d?['participants'] as List?) ?? const []) '$p'];
    _participants[conversationId] = l;
    Timer(const Duration(minutes: 1), () => _participants.remove(conversationId));
    return l;
  }

  /* ---------------- Lecture ---------------- */

  Future<Message> _versMessage(Map<String, dynamic> m, {List lectures = const [], List receptions = const [], List reactions = const []}) async {
    final id = '${m['id']}';
    final brutes = [for (final p in (m['pieces'] as List?) ?? const []) Map<String, dynamic>.from(p as Map)];
    var texte = '${m['texte'] ?? ''}';
    String? illisible;
    Uint8List? cle;
    var pieces = [for (final p in brutes) PieceJointe(p)];
    final chiffre = m['chiffre'] is Map && m['supprime_pour_tous'] != true;
    if (chiffre) {
      final memo = '$id|${texte.length > 32 ? texte.substring(texte.length - 32) : texte}';
      final deja = _dechiffres[memo];
      if (deja != null) {
        texte = deja.texte;
        illisible = deja.illisible;
        cle = deja.cle;
        pieces = deja.pieces;
      } else {
        final d = E2e.dechiffrer(texte, m['chiffre'] as Map, await _mesCles());
        if (d.erreur != null) {
          texte = '';
          illisible = d.erreur;
        } else {
          texte = '${d.contenu?['t'] ?? ''}';
          cle = d.cle;
          final metas = (d.contenu?['p'] as List?) ?? const [];
          pieces = [
            for (final (i, p) in brutes.indexed)
              i < metas.length && metas[i] is Map
                  ? PieceJointe(p, nom: '${metas[i]['nom']}', type: '${metas[i]['type']}', iv: metas[i]['iv'] as String?, cle: metas[i]['iv'] != null ? d.cle : null)
                  : PieceJointe(p),
          ];
        }
        _dechiffres[memo] = Message(id: id, conversationId: '', auteur: '', texte: texte, pieces: pieces, envoyeLe: DateTime.now(), illisible: illisible, cle: cle);
      }
    }
    final lus = {for (final l in lectures) if (l['message_id'] == id) '${l['user_id']}': '${l['lu_le']}'};
    return Message(
      id: id, conversationId: '${m['conversation_id']}', auteur: '${m['auteur_id']}', texte: texte, pieces: pieces,
      envoyeLe: DateTime.tryParse('${m['envoye_le']}')?.toLocal() ?? DateTime.now(),
      lectures: lus,
      recus: {for (final r in receptions) if (r['message_id'] == id) '${r['user_id']}', ...lus.keys},
      reactions: {for (final r in reactions) if (r['message_id'] == id) '${r['user_id']}': '${r['emoji']}'},
      repondA: m['repond_a'] as String?, modifieLe: m['modifie_le'] as String?, supprimePourTous: m['supprime_pour_tous'] == true,
      transfere: m['transfere'] == true, chiffre: chiffre, illisible: illisible, cle: cle, epingleLe: m['epingle_le'] as String?,
    );
  }

  /// Mes conversations (dernier message déchiffré, non-lus), les plus récentes d'abord
  Future<List<Conversation>> conversations() async {
    if (_demo != null) {
      final total = _demo!.conversations.fold(0, (t, c) => t + c.nonLus);
      if (total != nonLusTotal) {
        nonLusTotal = total;
        Future.microtask(notifyListeners);
      }
      return [..._demo!.conversations]..sort((a, b) => (b.dernier?.envoyeLe ?? DateTime(2000)).compareTo(a.dernier?.envoyeLe ?? DateTime(2000)));
    }
    List brut;
    try {
      await _chargerProfils();
      brut = await _sb.rpc('mes_conversations') as List;
      unawaited(Coffre.instance.ecrire(_code, 'msg_conversations', brut));
    } catch (_) {
      final lu = await Coffre.instance.lire(_code, 'msg_conversations');
      if (lu is! List) rethrow;
      brut = lu;
    }
    final attente = await _fileAttente();
    final liste = <Conversation>[];
    for (final c in brut) {
      final m = Map<String, dynamic>.from(c as Map);
      Message? dernier;
      final enAttente = attente.where((a) => a['conversationId'] == m['id']).lastOrNull;
      if (enAttente != null) {
        dernier = _messageEnAttente(enAttente);
      } else if (m['dernier_le'] != null) {
        dernier = await _versMessage({
          'id': m['dernier_id'], 'conversation_id': m['id'], 'auteur_id': m['dernier_auteur'], 'texte': m['dernier_texte'], 'pieces': m['dernieres_pieces'],
          'envoye_le': m['dernier_le'], 'chiffre': m['dernier_chiffre'], 'supprime_pour_tous': m['dernier_supprime'],
        });
      }
      liste.add(Conversation(m, dernier: dernier, nonLus: int.tryParse('${m['non_lus'] ?? 0}') ?? 0));
    }
    liste.sort((a, b) {
      final d = (b.dernier?.envoyeLe ?? DateTime(2000)).compareTo(a.dernier?.envoyeLe ?? DateTime(2000));
      return d != 0 ? d : '${a.brut['nom'] ?? ''}'.compareTo('${b.brut['nom'] ?? ''}');
    });
    final total = liste.fold(0, (t, c) => t + c.nonLus);
    if (total != nonLusTotal) {
      nonLusTotal = total;
      notifyListeners();
    }
    return liste;
  }

  Future<void> actualiserNonLus() async {
    try {
      final d = await _sb.rpc('mes_conversations') as List;
      final n = d.fold<int>(0, (t, c) => t + (int.tryParse('${c['non_lus'] ?? 0}') ?? 0));
      if (n != nonLusTotal) {
        nonLusTotal = n;
        notifyListeners();
      }
    } catch (_) {}
  }

  /// Derniers messages d'une conversation (les plus anciens en premier)
  Future<({List<Message> messages, bool plusAnciens})> messages(String conversationId, {int limite = 60}) async {
    if (_demo != null) return (messages: [...?_demo!.fils[conversationId]], plusAnciens: false);
    List<Map<String, dynamic>> bruts;
    List lectures = const [], receptions = const [], reactions = const [];
    var plusAnciens = false;
    final nomCache = 'msg_fil_${conversationId.replaceAll(RegExp(r'[^A-Za-z0-9_-]'), '')}';
    try {
      final recents = await _sb.from('messages').select().eq('conversation_id', conversationId).order('envoye_le', ascending: false).limit(limite + 1);
      plusAnciens = recents.length > limite;
      bruts = [for (final m in recents.take(limite).toList().reversed) Map<String, dynamic>.from(m)];
      final ids = [for (final m in bruts) m['id']];
      if (ids.isNotEmpty) {
        final r = await Future.wait([
          _sb.from('lectures').select('message_id, user_id, lu_le').inFilter('message_id', ids),
          _sb.from('receptions').select('message_id, user_id, recu_le').inFilter('message_id', ids),
          _sb.from('reactions').select('message_id, user_id, emoji').inFilter('message_id', ids),
        ]);
        (lectures, receptions, reactions) = (r[0], r[1], r[2]);
        // Accusé « distribué » pour les messages des autres arrivés sur cet appareil
        final moi = monUuid;
        final aAccuser = [
          for (final m in bruts)
            if (m['auteur_id'] != moi && !receptions.any((x) => x['message_id'] == m['id'] && x['user_id'] == moi)) {'message_id': m['id'], 'user_id': moi},
        ];
        if (aAccuser.isNotEmpty) unawaited(_sb.from('receptions').upsert(aAccuser, onConflict: 'message_id,user_id', ignoreDuplicates: true).then((_) {}, onError: (_) {}));
      }
      // Cache hors ligne : messages tels que reçus (chiffrés)
      unawaited(Coffre.instance.ecrire(_code, nomCache, bruts.length > 50 ? bruts.sublist(bruts.length - 50) : bruts));
    } catch (_) {
      final lu = await Coffre.instance.lire(_code, nomCache);
      if (lu is! List) rethrow;
      bruts = [for (final m in lu) Map<String, dynamic>.from(m as Map)];
    }
    final liste = [for (final m in bruts) await _versMessage(m, lectures: lectures, receptions: receptions, reactions: reactions)];
    for (final a in await _fileAttente()) {
      if (a['conversationId'] == conversationId) liste.add(_messageEnAttente(a));
    }
    return (messages: liste, plusAnciens: plusAnciens);
  }

  /// Ouvre (ou retrouve) la conversation directe avec une personne ; le serveur applique les règles
  Future<String> ouvrirDirecte(String uuid) async {
    try {
      return '${await _sb.rpc('ouvrir_conversation', params: {'p_destinataire': uuid})}';
    } on PostgrestException catch (e) {
      throw ErreurMessagerie(e.code == '42501' ? 'Destinataire non autorisé par les règles de communication.' : 'Ouverture impossible.');
    }
  }

  /// Personnes que je peux contacter, et les autres avec la raison
  ({List<Map<String, dynamic>> permis, List<(Map<String, dynamic>, String)> refuses}) destinataires() {
    final moi = _profils[monUuid];
    final permis = <Map<String, dynamic>>[];
    final refuses = <(Map<String, dynamic>, String)>[];
    if (moi == null) return (permis: permis, refuses: refuses);
    for (final b in _profils.values) {
      if (b['user_id'] == moi['user_id'] || b['actif'] == false || (b['entreprise_code'] != null && b['entreprise_code'] != _code)) continue;
      final r = refusEcrire(moi, b);
      r == null ? permis.add(b) : refuses.add((b, r));
    }
    int tri(Map a, Map b) => '${a['nom']}'.compareTo('${b['nom']}');
    permis.sort(tri);
    refuses.sort((a, b) => tri(a.$1, b.$1));
    return (permis: permis, refuses: refuses);
  }

  /// Puis-je écrire dans cette conversation ?
  bool peutEnvoyer(Conversation c) {
    final moi = _profils[monUuid];
    if (moi == null || !c.participants.contains(monUuid)) return false;
    if (c.groupe) return true;
    final autre = c.participants.where((p) => p != monUuid).map((p) => _profils[p]).firstOrNull;
    if (autre == null) return false;
    return refusEcrire(moi, autre) == null || c.ouvertePar == autre['user_id'];
  }

  /* ---------------- Envoi ---------------- */

  Future<void> envoyer(String conversationId, {String texte = '', List<PieceAEnvoyer> pieces = const [], String? repondA, bool transfere = false}) async {
    final clientId = nouvelId('msg');
    final t = texte.trim().length > 4000 ? texte.trim().substring(0, 4000) : texte.trim();
    if (_demo != null) {
      (_demo!.fils[conversationId] ??= []).add(Message(id: clientId, conversationId: conversationId, auteur: monUuid!, texte: t, pieces: const [],
          envoyeLe: DateTime.now(), repondA: repondA, chiffre: true));
      notifyListeners();
      return;
    }
    try {
      await _envoyerAuServeur(conversationId, t, pieces, repondA, transfere, clientId);
    } on ErreurMessagerie {
      rethrow;
    } catch (e) {
      // Pas de réseau : un TEXTE est gardé (chiffré dans le coffre) et partira au retour ; les fichiers non
      if (pieces.isNotEmpty || ServeurBtp.instance.joignable) throw ErreurMessagerie(e is PostgrestException ? 'Envoi impossible.' : 'Pas de réseau : réessayez.');
      final f = await _fileAttente();
      f.add({'id': clientId, 'conversationId': conversationId, 'texte': t, 'repondA': repondA, 'transfere': transfere, 'envoyeLe': DateTime.now().toUtc().toIso8601String()});
      await Coffre.instance.ecrire(_code, 'msg_attente', f);
    }
    derniereConversationTouchee = conversationId;
    notifyListeners();
  }

  Future<void> _envoyerAuServeur(String conversationId, String texte, List<PieceAEnvoyer> pieces, String? repondA, bool transfere, String clientId) async {
    final sb = _sb;
    final participants = await _participantsDe(conversationId);
    final cles = await _clesDe(participants);
    final chiffrer = participants.isNotEmpty && participants.every((u) => cles.any((c) => c.userId == u));
    final cle = chiffrer ? E2e.nouvelleCle() : null;
    final deposees = <Map<String, dynamic>>[];
    final metas = <Map<String, dynamic>>[];
    for (final p in pieces) {
      if (p.octets.length > tailleMaxPiece) throw ErreurMessagerie('« ${p.nom} » dépasse 10 Mo.');
      final uuidFichier = _uuid();
      if (cle != null) {
        final f = E2e.chiffrerFichier(p.octets, cle);
        final chemin = '$_code/$conversationId/$uuidFichier.bin';
        await _deposer(sb, chemin, f.octets, 'application/octet-stream', p.nom);
        deposees.add({'nom': 'Fichier chiffré', 'type': 'application/octet-stream', 'taille': p.octets.length, 'genre': p.genre, 'duree': p.duree, 'chemin': chemin});
        metas.add({'nom': p.nom, 'type': p.type, 'iv': f.iv});
      } else {
        final sur = p.nom.replaceAll(RegExp(r'[^\w.-]+'), '_');
        final chemin = '$_code/$conversationId/$uuidFichier-${sur.length > 80 ? sur.substring(sur.length - 80) : sur}';
        await _deposer(sb, chemin, p.octets, p.type, p.nom);
        deposees.add({'nom': p.nom, 'type': p.type, 'taille': p.octets.length, 'genre': p.genre, 'duree': p.duree, 'chemin': chemin});
        metas.add({'nom': p.nom, 'type': p.type});
      }
    }
    var contenu = texte;
    Map<String, dynamic>? enveloppe;
    if (cle != null) {
      final c = E2e.chiffrer({'t': texte, 'p': metas}, cles, cle);
      contenu = c.texte;
      enveloppe = c.chiffre;
    }
    try {
      await sb.from('messages').insert({
        'conversation_id': conversationId, 'entreprise_code': _code, 'texte': contenu, 'chiffre': enveloppe, 'pieces': deposees, 'client_id': clientId,
        'repond_a': repondA != null && !repondA.startsWith('msg_') ? repondA : null, 'transfere': transfere,
      });
    } on PostgrestException catch (e) {
      if (e.code == '23505') return; // déjà reçu (renvoi après une coupure)
      throw ErreurMessagerie(e.code == '42501' ? 'Vous ne pouvez pas écrire dans cette conversation.' : 'Envoi impossible.');
    }
  }

  Future<void> _deposer(SupabaseClient sb, String chemin, Uint8List octets, String type, String nom) async {
    try {
      await sb.storage.from('messagerie').uploadBinary(chemin, octets, fileOptions: FileOptions(contentType: type, upsert: false));
    } on StorageException {
      throw ErreurMessagerie('Envoi de « $nom » impossible : fichier refusé par le serveur.');
    }
  }

  String _uuid() {
    final o = Noyau.instance.aleatoire(16);
    o[6] = (o[6] & 0x0f) | 0x40;
    o[8] = (o[8] & 0x3f) | 0x80;
    final h = o.map((b) => b.toRadixString(16).padLeft(2, '0')).join();
    return '${h.substring(0, 8)}-${h.substring(8, 12)}-${h.substring(12, 16)}-${h.substring(16, 20)}-${h.substring(20)}';
  }

  Future<List<Map<String, dynamic>>> _fileAttente() async {
    try {
      final lu = await Coffre.instance.lire(_code, 'msg_attente');
      return [if (lu is List) for (final m in lu) Map<String, dynamic>.from(m as Map)];
    } catch (_) {
      return [];
    }
  }

  Message _messageEnAttente(Map a) => Message(
        id: '${a['id']}', conversationId: '${a['conversationId']}', auteur: monUuid ?? '', texte: '${a['texte']}', pieces: const [],
        envoyeLe: DateTime.tryParse('${a['envoyeLe']}')?.toLocal() ?? DateTime.now(), repondA: a['repondA'] as String?, enAttente: true,
      );

  bool _envoiEnCours = false;

  /// Envoie les textes écrits hors ligne (au retour du réseau), dans l'ordre
  Future<int> viderFileAttente() async {
    if (_envoiEnCours || !ServeurBtp.instance.estConnecte) return 0;
    _envoiEnCours = true;
    var n = 0;
    try {
      final f = await _fileAttente();
      while (f.isNotEmpty) {
        final m = f.first;
        try {
          await _envoyerAuServeur('${m['conversationId']}', '${m['texte']}', const [], m['repondA'] as String?, m['transfere'] == true, '${m['id']}');
        } catch (_) {
          break;
        }
        f.removeAt(0);
        await Coffre.instance.ecrire(_code, 'msg_attente', f);
        n++;
      }
    } finally {
      _envoiEnCours = false;
    }
    if (n > 0) notifyListeners();
    return n;
  }

  /* ---------------- Pièces reçues ---------------- */

  /// Contenu d'une pièce : téléchargé, déchiffré en mémoire, VRAI type contrôlé par le cœur C
  Future<Uint8List> contenuPiece(PieceJointe p) async {
    final demo = _demo?.fichiers[p.chemin];
    if (demo != null) return demo;
    if (p.chemin == null) throw ErreurMessagerie('Fichier indisponible.');
    Uint8List o;
    try {
      o = await _sb.storage.from('messagerie').download(p.chemin!);
    } catch (_) {
      throw ErreurMessagerie('Téléchargement impossible.');
    }
    if (p.chiffree) {
      try {
        o = E2e.dechiffrerFichier(o, p.cle!, p.iv!);
      } catch (_) {
        throw ErreurMessagerie('Fichier altéré : ouverture bloquée.');
      }
    }
    final debut = o.length > 8192 ? Uint8List.sublistView(o, 0, 8192) : o;
    final v = Noyau.instance.verifierFichier(p.genre == 'audio' ? 'audio' : p.nomAffiche, debut);
    // Vocal : pas de signature à contrôler, mais jamais un programme ou un script
    final accepte = p.genre == 'audio' ? (v == VerdictFichier.ok || v == VerdictFichier.typeRefuse) : v.accepte;
    if (!accepte) throw ErreurMessagerie('${v.message(p.nomAffiche)} Ouverture bloquée par sécurité.');
    return o;
  }

  /* ---------------- Réagir, modifier, supprimer, épingler, lire ---------------- */

  String _erreur(PostgrestException e, String defaut) => e.code == '42501' ? 'Action non autorisée' : defaut;

  Future<void> reagir(Message m, String? emoji) async {
    try {
      if (emoji != null) {
        await _sb.from('reactions').upsert({'message_id': m.id, 'user_id': monUuid, 'emoji': emoji}, onConflict: 'message_id,user_id');
      } else {
        await _sb.from('reactions').delete().eq('message_id', m.id).eq('user_id', monUuid!);
      }
    } on PostgrestException catch (e) {
      throw ErreurMessagerie(_erreur(e, 'Réaction impossible'));
    }
  }

  /// Modifier son message (15 minutes) : un message chiffré est re-chiffré avec la même clé
  Future<void> modifier(Message m, String texte) async {
    final t = texte.trim().length > 4000 ? texte.trim().substring(0, 4000) : texte.trim();
    Object contenu = t;
    Map<String, dynamic>? enveloppe;
    if (m.chiffre) {
      if (m.cle == null) throw ErreurMessagerie('Message illisible sur cet appareil');
      final metas = [for (final p in m.pieces) {'nom': p.nomAffiche, 'type': p.typeReel, 'iv': p.iv}];
      final c = E2e.chiffrer({'t': t, 'p': metas}, await _clesDe(await _participantsDe(m.conversationId)), m.cle);
      contenu = c.texte;
      enveloppe = c.chiffre;
    }
    try {
      await _sb.rpc('modifier_message', params: {'p_id': m.id, 'p_texte': contenu, 'p_chiffre': enveloppe});
    } on PostgrestException catch (e) {
      throw ErreurMessagerie(_erreur(e, 'Modification impossible (15 minutes au plus).'));
    }
  }

  /// Supprimer pour tout le monde (48 heures) : contenu effacé du serveur, fichiers retirés du stockage
  Future<void> supprimerPourTous(Message m) async {
    try {
      final chemins = await _sb.rpc('supprimer_message_pour_tous', params: {'p_id': m.id});
      if (chemins is List && chemins.isNotEmpty) {
        try { await _sb.storage.from('messagerie').remove([for (final c in chemins) '$c']); } catch (_) {}
      }
    } on PostgrestException catch (e) {
      throw ErreurMessagerie(_erreur(e, 'Suppression impossible (48 heures au plus).'));
    }
  }

  Future<void> epingler(Message m, bool epingle) async {
    try {
      await _sb.rpc('epingler_message', params: {'p_id': m.id, 'p_epingle': epingle});
    } on PostgrestException catch (e) {
      throw ErreurMessagerie(_erreur(e, 'Épinglage impossible'));
    }
  }

  Future<void> marquerLus(String conversationId) async {
    if (_demo != null) return;
    final moi = monUuid;
    if (moi == null || !ServeurBtp.instance.estConnecte) return;
    try {
      final msgs = await _sb.from('messages').select('id').eq('conversation_id', conversationId).neq('auteur_id', moi);
      if (msgs.isEmpty) return;
      final ids = [for (final m in msgs) m['id']];
      final deja = await _sb.from('lectures').select('message_id').eq('user_id', moi).inFilter('message_id', ids);
      final lus = {for (final l in deja) l['message_id']};
      final nouveaux = [for (final id in ids) if (!lus.contains(id)) {'message_id': id, 'user_id': moi}];
      if (nouveaux.isNotEmpty) await _sb.from('lectures').upsert(nouveaux, onConflict: 'message_id,user_id', ignoreDuplicates: true);
      unawaited(actualiserNonLus());
    } catch (_) {}
  }

  /* ---------------- « Supprimer pour moi » et importants (propres à cet appareil, chiffrés) ---------------- */

  Set<String>? _masques, _importants;

  Future<Set<String>> masques() async => _masques ??= _demo != null ? <String>{} : {...await _liste('msg_masques')};
  Future<Set<String>> importants() async => _importants ??= _demo != null ? <String>{} : {...await _liste('msg_importants')};

  Future<List<String>> _liste(String nom) async {
    final lu = await Coffre.instance.lire(_code, nom);
    return [if (lu is List) for (final x in lu) '$x'];
  }

  Future<void> masquerPourMoi(Iterable<String> ids) async {
    final e = await masques()..addAll(ids);
    await Coffre.instance.ecrire(_code, 'msg_masques', e.toList().reversed.take(2000).toList());
    notifyListeners();
  }

  Future<bool> basculerImportant(String id) async {
    final e = await importants();
    if (!e.remove(id)) e.add(id);
    await Coffre.instance.ecrire(_code, 'msg_importants', e.toList());
    notifyListeners();
    return e.contains(id);
  }

  /* ---------------- Temps réel, présence, saisie ---------------- */

  void _ecouter() {
    void touche(String? conv) {
      derniereConversationTouchee = conv;
      unawaited(actualiserNonLus());
      notifyListeners();
    }
    _canal = _sb.channel('messagerie-$_code-natif')
      ..onPostgresChanges(event: PostgresChangeEvent.insert, schema: 'public', table: 'messages', callback: (p) {
        final moi = monUuid;
        final m = p.newRecord;
        if (moi != null && m['id'] != null && m['auteur_id'] != moi) {
          unawaited(_sb.from('receptions').upsert({'message_id': m['id'], 'user_id': moi}, onConflict: 'message_id,user_id', ignoreDuplicates: true).then((_) {}, onError: (_) {}));
        }
        touche(m['conversation_id'] as String?);
      })
      ..onPostgresChanges(event: PostgresChangeEvent.update, schema: 'public', table: 'messages', callback: (p) => touche(p.newRecord['conversation_id'] as String?))
      ..onPostgresChanges(event: PostgresChangeEvent.insert, schema: 'public', table: 'lectures', callback: (_) => touche(null))
      ..onPostgresChanges(event: PostgresChangeEvent.insert, schema: 'public', table: 'receptions', callback: (_) => touche(null))
      ..onPostgresChanges(event: PostgresChangeEvent.all, schema: 'public', table: 'reactions', callback: (_) => touche(null))
      ..subscribe();
  }

  String? get _monIdLocal => Session.instance.utilisateur?['id'] as String?;

  void _rejoindrePresence() {
    final moi = _monIdLocal;
    if (moi == null) return;
    final c = _sb.channel('presence-$_code', opts: RealtimeChannelConfig(private: true, key: moi));
    _presence = c
      ..onPresenceSync((_) {
        _enLigne
          ..clear()
          ..addAll([for (final s in c.presenceState()) s.key]);
        notifyListeners();
      })
      ..onBroadcast(event: 'saisie', callback: (p) {
        final conv = p['payload']?['conversationId'] ?? p['conversationId'];
        final auteur = p['payload']?['auteurId'] ?? p['auteurId'];
        if (conv == null || auteur == null || auteur == moi) return;
        (_saisies['$conv'] ??= {})['$auteur'] = DateTime.now();
        notifyListeners();
        Timer(const Duration(seconds: 4), notifyListeners);
      })
      ..subscribe((etat, _) {
        if (etat == RealtimeSubscribeStatus.subscribed) unawaited(c.track({'depuis': DateTime.now().toUtc().toIso8601String()}).then((_) {}, onError: (_) {}));
      });
  }

  String? _idLocal(String uuid) {
    final p = _profils[uuid];
    if (p == null) return null;
    return p['entreprise_code'] == null || p['entreprise_code'] == _code ? '${p['local_id']}' : '${p['entreprise_code']}:${p['local_id']}';
  }

  bool estEnLigne(String uuid) => _demo?.enLigne.contains(uuid) ?? _enLigne.contains(_idLocal(uuid));

  /// Personnes (uuid) en train d'écrire dans une conversation (signal de moins de 4 s)
  List<String> enTrainDEcrire(String conversationId) {
    if (_demo != null) return _demo!.saisies[conversationId] ?? const [];
    final m = _saisies[conversationId];
    if (m == null) return const [];
    final locaux = {for (final e in m.entries) if (DateTime.now().difference(e.value) < const Duration(seconds: 4)) e.key};
    return [for (final p in _profils.keys) if (locaux.contains(_idLocal(p))) p];
  }

  void signalerSaisie(String conversationId) {
    final c = _presence, moi = _monIdLocal;
    if (c == null || moi == null || DateTime.now().difference(_derniereSaisie) < const Duration(seconds: 2)) return;
    _derniereSaisie = DateTime.now();
    // Même format que le client web : les données voyagent sous « payload » (le client Dart ne les emballe pas lui-même)
    unawaited(c.sendBroadcastMessage(event: 'saisie', payload: {'payload': {'conversationId': conversationId, 'auteurId': moi}}).then((_) {}, onError: (_) {}));
  }

  /// Pour les essais : profils et clé sans serveur
  @visibleForTesting
  void preparerPourEssai(List<Map<String, dynamic>> profils) {
    _profils
      ..clear()
      ..addEntries([for (final p in profils) MapEntry('${p['user_id']}', p)]);
  }

  /// Contenu JSON compact (journal de débogage désactivé en production)
  @visibleForTesting
  String resume() => jsonEncode({'profils': _profils.length, 'cles': _clesPubliques.length});
}

class _Demo {
  _Demo(this.moi, this.conversations, this.fils, this.enLigne, this.saisies, this.fichiers);
  final Map<String, Uint8List> fichiers;
  final String moi;
  final List<Conversation> conversations;
  final Map<String, List<Message>> fils;
  final Set<String> enLigne;
  final Map<String, List<String>> saisies;
}
