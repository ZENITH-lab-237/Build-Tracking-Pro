/// Gestionnaire de fichiers de l'entreprise (js/documents.js) : dossiers et fichiers rangés sur le SERVEUR,
/// dans un stockage privé. Chaque élément a un NIVEAU D'ACCÈS appliqué par le serveur (migration 0013) :
///   'tous' (tout le personnel), 'direction', 'finances' (DG, DAF, comptable), 'chantier' (équipe du chantier).
///
/// Sécurité renforcée dans l'application native :
///   - le VRAI type de chaque fichier est contrôlé par le cœur C avant l'envoi (un programme renommé en .pdf
///     est refusé) ET après le téléchargement, avant toute ouverture (au cas où un fichier piégé aurait été
///     déposé par un autre moyen) ;
///   - les PDF et les images s'ouvrent DANS l'application, sans navigateur ni lien partageable ;
///   - les autres fichiers ne sont écrits que là où la personne le choisit.
library;

import 'dart:async';
import 'dart:typed_data';

import 'package:btp_noyau/btp_noyau.dart';
import 'package:supabase/supabase.dart' hide Session;

import '../services/serveur.dart';
import '../services/session.dart';

const niveauxAcces = {
  'tous': 'Tout le personnel',
  'direction': 'Direction',
  'finances': 'Finances (DG, DAF, comptable)',
  'chantier': 'Équipe d\'un chantier',
};

/// 25 Mo par fichier (même limite que le serveur)
const tailleMaxDocument = 25 * 1024 * 1024;
final _extensions = RegExp(r'\.(pdf|docx?|xlsx?|pptx?|odt|ods|txt|csv|jpe?g|png|webp|zip|dwg|dxf)$', caseSensitive: false);
const _types = {
  'pdf': 'application/pdf', 'doc': 'application/msword', 'docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'xls': 'application/vnd.ms-excel', 'xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'ppt': 'application/vnd.ms-powerpoint', 'pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'odt': 'application/vnd.oasis.opendocument.text', 'ods': 'application/vnd.oasis.opendocument.spreadsheet', 'txt': 'text/plain', 'csv': 'text/csv',
  'jpg': 'image/jpeg', 'jpeg': 'image/jpeg', 'png': 'image/png', 'webp': 'image/webp', 'zip': 'application/zip',
  'dwg': 'application/acad', 'dxf': 'application/dxf',
};

class ErreurDocument implements Exception {
  ErreurDocument(this.message);
  final String message;
  @override
  String toString() => message;
}

String extensionDe(String nom) => nom.contains('.') ? nom.split('.').last.toLowerCase() : '';
bool estImage(Map f) => '${f['type_mime'] ?? ''}'.startsWith('image/') || const {'jpg', 'jpeg', 'png', 'webp'}.contains(extensionDe('${f['nom']}'));
bool estPdf(Map f) => extensionDe('${f['nom']}') == 'pdf';

/// Droits côté écran (les mêmes sont vérifiés par le serveur)
bool peutGererDocuments() => Session.instance.peut('gererDocuments');
bool peutDeposerChantier() => Session.instance.peut('deposerDocumentsChantier');
bool peutSupprimerDocuments() => Session.instance.peut('supprimerDocuments');

SupabaseClient _sb() {
  if (!ServeurBtp.instance.estConnecte) throw ErreurDocument('Les documents demandent une connexion au serveur.');
  return ServeurBtp.instance.client();
}

String get _code => Session.instance.entreprise!.code;

String _lisible(Object e) {
  final m = e is PostgrestException ? '${e.message} ${e.code}' : e is StorageException ? '${e.message} ${e.statusCode}' : '$e';
  if (RegExp('row-level security|permission|42501|403', caseSensitive: false).hasMatch(m)) return 'Action non autorisée pour votre rôle.';
  if (RegExp('Payload too large|exceeded the maximum|413', caseSensitive: false).hasMatch(m)) return 'Fichier trop volumineux (25 Mo au plus).';
  if (RegExp('mime type', caseSensitive: false).hasMatch(m)) return 'Type de fichier non accepté.';
  if (e is TimeoutException) return 'Le serveur ne répond pas. Réessayez.';
  return 'Opération impossible pour le moment.';
}

Future<T> _appel<T>(Future<T> Function() f) async {
  try {
    return await f().timeout(const Duration(seconds: 60));
  } on ErreurDocument {
    rethrow;
  } catch (e) {
    throw ErreurDocument(_lisible(e));
  }
}

List<Map<String, dynamic>> _prets(List data) => [for (final f in data) if (f['est_dossier'] == true || f['pret'] == true) Map<String, dynamic>.from(f as Map)];

/// Contenu d'un dossier (null = racine) ; archives = true pour les archives
Future<List<Map<String, dynamic>>> listerDocuments(String? parentId, {bool archives = false}) => _appel(() async {
      var q = _sb().from('fichiers').select().eq('entreprise_code', _code).eq('archive', archives);
      if (!archives) q = parentId != null ? q.eq('parent_id', parentId) : q.isFilter('parent_id', null);
      return _prets(await q.order('est_dossier', ascending: false).order('nom', ascending: true));
    });

/// Recherche par nom dans tous les documents visibles (non archivés)
Future<List<Map<String, dynamic>>> rechercherDocuments(String texte) => _appel(() async {
      final motif = '%${texte.replaceAllMapped(RegExp(r'[%_\\]'), (m) => '\\${m[0]}')}%';
      return _prets(await _sb().from('fichiers').select().eq('entreprise_code', _code).eq('archive', false).ilike('nom', motif).order('nom', ascending: true).limit(100));
    });

/// Tous les dossiers visibles (pour « Déplacer vers »)
Future<List<Map<String, dynamic>>> tousLesDossiers() => _appel(() async => List<Map<String, dynamic>>.from(
    await _sb().from('fichiers').select('id, nom, parent_id, acces, chantier_id').eq('entreprise_code', _code).eq('est_dossier', true).eq('archive', false).order('nom', ascending: true)));

/// Chemin d'un dossier depuis la racine
Future<List<Map<String, dynamic>>> cheminDossier(String? id) => _appel(() async {
      final parcours = <Map<String, dynamic>>[];
      var courant = id;
      for (var i = 0; courant != null && i < 20; i++) {
        final d = await _sb().from('fichiers').select('id, nom, parent_id, acces, chantier_id').eq('id', courant).maybeSingle();
        if (d == null) break;
        parcours.insert(0, d);
        courant = d['parent_id'] as String?;
      }
      return parcours;
    });

String get _signature => '${Session.instance.utilisateur?['nom'] ?? ''} — ${Session.posteDe(Session.instance.utilisateur)}';

Future<Map<String, dynamic>> creerDossier(String nom, String? parentId, String acces, String? chantierId) => _appel(() async => await _sb().from('fichiers').insert({
      'entreprise_code': _code, 'parent_id': parentId, 'est_dossier': true, 'nom': nom.trim(),
      'acces': acces, 'chantier_id': acces == 'chantier' ? chantierId : null, 'pret': true, 'cree_par_nom': _signature,
    }).select().single());

/// Contrôle d'un fichier avant envoi : taille, extension, VRAI contenu (cœur C). '' si accepté.
String problemeFichier(String nom, int taille, Uint8List debut) {
  if (taille > tailleMaxDocument) return '« $nom » dépasse 25 Mo.';
  if (!_extensions.hasMatch(nom)) return '« $nom » : type de fichier non accepté.';
  final v = Noyau.instance.verifierFichier(nom, debut.length > 8192 ? Uint8List.sublistView(debut, 0, 8192) : debut);
  return v.accepte ? '' : v.message(nom);
}

/// Envoie un fichier : enregistrement d'abord (droits vérifiés par le serveur), puis contenu, puis « prêt »
Future<Map<String, dynamic>> envoyerDocument(String nom, Uint8List octets, String? parentId, String acces, String? chantierId) async {
  final probleme = problemeFichier(nom, octets.length, octets);
  if (probleme.isNotEmpty) throw ErreurDocument(probleme);
  final type = _types[extensionDe(nom)] ?? 'application/octet-stream';
  return _appel(() async {
    final sb = _sb();
    final f = await sb.from('fichiers').insert({
      'entreprise_code': _code, 'parent_id': parentId, 'est_dossier': false, 'nom': (nom.length > 120 ? nom.substring(0, 120) : nom).replaceAll(RegExp(r'[/\\]'), '-'),
      'acces': acces, 'chantier_id': acces == 'chantier' ? chantierId : null, 'taille': octets.length, 'type_mime': type, 'cree_par_nom': _signature,
    }).select().single();
    try {
      await sb.storage.from('documents').uploadBinary('${f['entreprise_code']}/${f['id']}', octets, fileOptions: FileOptions(contentType: type, upsert: false));
    } catch (e) {
      // Contenu refusé : l'enregistrement vide est retiré (pas de fichier fantôme)
      try { await sb.from('fichiers').delete().eq('id', f['id']); } catch (_) {}
      rethrow;
    }
    await sb.from('fichiers').update({'pret': true}).eq('id', f['id']);
    return {...f, 'pret': true};
  });
}

/// Télécharge le contenu (en mémoire) et le CONTRÔLE avant de le rendre
Future<Uint8List> contenuDocument(Map<String, dynamic> f) async {
  final o = await _appel(() => _sb().storage.from('documents').download('${f['entreprise_code']}/${f['id']}'));
  final v = Noyau.instance.verifierFichier('${f['nom']}', o.length > 8192 ? Uint8List.sublistView(o, 0, 8192) : o);
  if (!v.accepte) throw ErreurDocument('${v.message('${f['nom']}')} Ouverture bloquée par sécurité.');
  return o;
}

Future<void> modifierDocument(Map<String, dynamic> f, Map<String, dynamic> champs) => _appel(() async {
      const autorises = {'nom', 'parent_id', 'acces', 'chantier_id', 'archive'};
      final maj = {for (final e in champs.entries) if (autorises.contains(e.key)) e.key: e.value};
      if (maj['acces'] != null && maj['acces'] != 'chantier') maj['chantier_id'] = null;
      await _sb().from('fichiers').update(maj).eq('id', f['id']);
    });

/// Suppression DÉFINITIVE (DG) : le dossier et tout son contenu, fichiers compris
Future<void> supprimerDocument(Map<String, dynamic> f) => _appel(() async {
      final sb = _sb();
      final chemins = <String>[];
      Future<void> parcourir(Map el) async {
        if (el['est_dossier'] != true) { chemins.add('${el['entreprise_code']}/${el['id']}'); return; }
        for (final enfant in await sb.from('fichiers').select().eq('parent_id', el['id'])) {
          await parcourir(enfant);
        }
      }
      await parcourir(f);
      if (chemins.isNotEmpty) await sb.storage.from('documents').remove(chemins);
      await sb.from('fichiers').delete().eq('id', f['id']);
    });

/// Taille lisible : 1,2 Mo
String tailleLisible(num? octets) {
  if (octets == null || octets == 0) return '';
  if (octets < 1024) return '$octets o';
  if (octets < 1024 * 1024) return '${(octets / 1024).round()} Ko';
  return '${(octets / 1024 / 1024).toStringAsFixed(1).replaceAll('.', ',')} Mo';
}
