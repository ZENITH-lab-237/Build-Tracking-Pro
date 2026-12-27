/// Session de la personne connectée : connexion, verrouillage, inactivité, 72 h sans serveur, droits.
///
/// Mêmes règles que l'application web (js/auth.js), avec des renforcements propres au natif :
///   - les comptes connus de l'appareil (empreinte PBKDF2 600 000 itérations, jamais le mot de passe)
///     sont rangés dans le COFFRE chiffré, pas dans une base lisible ;
///   - l'application se verrouille aussi après 5 minutes en arrière-plan (si une méthode rapide existe),
///     et le contenu de l'écran est masqué dans la liste des applications récentes ;
///   - la session « jeton » ne vit qu'en mémoire : tuer l'application = se reconnecter (ou déverrouiller).
library;

import 'dart:async';
import 'dart:convert';

import 'package:btp_noyau/btp_noyau.dart';
import 'package:flutter/foundation.dart';

import '../config.dart';
import '../donnees/appels.dart';
import '../donnees/assistant.dart';
import '../donnees/depot.dart';
import '../donnees/droits.g.dart';
import '../donnees/messagerie.dart';
import '../outils/format.dart';
import '../securite/antirobot.dart';
import '../securite/coffre.dart';
import '../securite/deverrouillage.dart';
import 'serveur.dart';

const messageGenerique = 'Identifiant ou mot de passe incorrect, ou trop d\'essais (accès bloqué 5 minutes après 5 erreurs).';
const message72h = 'Plus de 72 heures sans connexion au serveur : connectez-vous une fois avec du réseau pour continuer.';
const messageAntiRobot = 'La vérification anti-robot de Cloudflare n\'a pas abouti. Vérifiez le réseau puis réessayez.';
const messageConcepteurHorsLigne = 'Ce compte se connecte uniquement en ligne (double authentification obligatoire). Vérifiez le réseau.';
const messageDesactive = 'Ce compte a été désactivé par la direction. Les données de l\'entreprise ont été effacées de cet appareil.';

class ErreurSession implements Exception {
  ErreurSession(this.message);
  final String message;
  @override
  String toString() => message;
}

/// Entreprise ouverte sur l'appareil
class Entreprise {
  const Entreprise({required this.code, required this.sigle, this.type = 'client'});
  final String code, sigle, type;
  Map<String, dynamic> toJson() => {'code': code, 'sigle': sigle, 'type': type};
  static Entreprise? depuis(Object? o) => o is Map && o['code'] is String
      ? Entreprise(code: o['code'] as String, sigle: '${o['sigle'] ?? o['code']}', type: '${o['type'] ?? 'client'}')
      : null;
}

enum EtatSession { demarrage, choixEntreprise, connexion, verrouille, doubleAuth, changementMdp, ouverte }

class Session extends ChangeNotifier {
  Session._();
  static final Session instance = Session._();

  final _n = Noyau.instance;
  final _srv = ServeurBtp.instance;
  EtatSession etat = EtatSession.demarrage;
  Entreprise? entreprise;
  Map<String, dynamic>? utilisateur;
  /// Compte dont la session est verrouillée (PIN, empreinte, code)
  Map<String, dynamic>? verrouille;
  Map<String, Map<String, dynamic>> _comptes = {};
  DateTime _derniereActivite = DateTime.now();
  DateTime? _connexionMdp;
  DateTime? _misEnArrierePlan;
  Timer? _surveillance;
  /// Dernière raison d'un retour à l'écran de connexion (expiration, verrouillage...)
  String? avis;

  Deverrouillage get deverrouillage => Deverrouillage(entreprise!.code);
  List<Entreprise> get entreprisesConnues => [
        for (final e in (Reglages.instance.lire<List>('entreprises') ?? const [])) ?Entreprise.depuis(e),
      ];

  /* ================================ Droits ================================ */

  bool peut(String action, [Map<String, dynamic>? u]) {
    final x = u ?? utilisateur;
    if (x == null) return false;
    final r = droits[action];
    assert(r != null, 'Droit inconnu : $action');
    return r?.contains(x['role']) ?? false;
  }

  /// Seuil de validation d'achat (null = sans limite, 0 = ne valide pas)
  double seuil([Map<String, dynamic>? u]) {
    final x = u ?? utilisateur;
    if (x == null || !seuilsValidation.containsKey(x['role'])) return 0;
    return seuilsValidation[x['role']]?.toDouble() ?? double.infinity;
  }

  bool estMembre(String? chantierId, [Map<String, dynamic>? u]) {
    final x = u ?? utilisateur;
    if (x == null) return false;
    if (peut('voirTousChantiers', x)) return true;
    return ((x['chantiers'] as List?) ?? const []).contains(chantierId);
  }

  bool peutValiderMontant(num montant, String? chantierId) => peut('validerAchat') && montant <= seuil() && estMembre(chantierId);
  List<Map<String, dynamic>> chantiersVisibles(List<Map<String, dynamic>> chantiers) => chantiers.where((c) => estMembre(c['id'] as String?)).toList();

  static String posteDe(Map<String, dynamic>? u) => u == null ? '' : ('${u['fonction'] ?? ''}'.isNotEmpty ? '${u['fonction']}' : roles[u['role']]?.libelle ?? '');
  Map<String, dynamic> signature() => {'auteurId': utilisateur?['id'], 'auteurNom': utilisateur?['nom'] ?? '', 'auteurPoste': posteDe(utilisateur)};

  List<Map<String, dynamic>> get comptes => _comptes.values.toList();
  Map<String, dynamic>? compte(String? id) => id == null ? null : _comptes[id];

  bool get doubleAuthObligatoire => Regles.rolesDoubleAuthObligatoire.contains(utilisateur?['role']);
  Duration get _delaiInactivite => utilisateur?['role'] == 'concepteur' ? Regles.inactiviteConcepteur : Regles.inactivite;

  /* ================================ Démarrage ================================ */

  Future<void> demarrer() async {
    final derniere = Entreprise.depuis(Reglages.instance.lire<Map>('entreprise_courante'));
    if (derniere == null) {
      _aller(EtatSession.choixEntreprise);
      return;
    }
    await _ouvrirEntreprise(derniere);
    _aller(EtatSession.connexion);
  }

  void _aller(EtatSession e) {
    etat = e;
    notifyListeners();
  }

  Future<void> _ouvrirEntreprise(Entreprise e) async {
    entreprise = e;
    _srv.choisirEntreprise(e.code);
    final lu = await Coffre.instance.lire(e.code, 'comptes');
    _comptes = {
      if (lu is Map) for (final x in lu.entries) if (x.value is Map) x.key as String: Map<String, dynamic>.from(x.value as Map),
    };
    // Une session verrouillée encore valable sur cet appareil ? (méthode rapide + mot de passe < 7 jours)
    final v = await Coffre.instance.lire(e.code, 'verrou');
    verrouille = null;
    if (v is Map && _comptes[v['id']] != null) {
      final depuis = DateTime.fromMillisecondsSinceEpoch((v['connexionMdp'] as num?)?.toInt() ?? 0);
      final u = _comptes[v['id']]!;
      if (DateTime.now().difference(depuis) < Regles.validiteConnexionRapide &&
          await deverrouillage.methodeActive(u) != MethodeRapide.mdp) {
        verrouille = u;
        _connexionMdp = depuis;
      } else {
        await Coffre.instance.supprimer(e.code, 'verrou');
      }
    }
  }

  Future<void> _enregistrerComptes() => Coffre.instance.ecrire(entreprise!.code, 'comptes', _comptes);

  /* ================================ Choix de l'entreprise ================================ */

  /// Vérifie le code auprès du serveur puis ouvre l'entreprise (première fois : réseau nécessaire)
  Future<void> choisirEntreprise(String saisie) async {
    final code = saisie.trim().toUpperCase();
    if (!RegExp(r'^[A-Z0-9][A-Z0-9-]{1,23}$').hasMatch(code)) throw ErreurSession('Code entreprise invalide.');
    final connue = entreprisesConnues.where((e) => e.code == code).firstOrNull;
    Entreprise e;
    if (connue != null) {
      e = connue;
    } else {
      String? jeton;
      if (serveurPour(code).antirobot) {
        jeton = await demanderJetonAntiRobot(action: 'code');
        if (jeton == null) throw ErreurSession(messageAntiRobot);
      }
      final r = await _srv.entrepriseExiste(code, jeton: jeton);
      if (r == null) throw ErreurSession('Code entreprise inconnu. Vérifiez auprès de votre direction.');
      e = Entreprise(code: '${r['code']}', sigle: '${r['sigle'] ?? r['code']}', type: '${r['type'] ?? 'client'}');
      Reglages.instance.ecrire('entreprises', [...entreprisesConnues.where((x) => x.code != e.code).map((x) => x.toJson()), e.toJson()]);
    }
    Reglages.instance.ecrire('entreprise_courante', e.toJson());
    await Reglages.instance.enregistrer();
    await _ouvrirEntreprise(e);
    _aller(EtatSession.connexion);
  }

  Future<void> changerEntreprise() async {
    await _fermer();
    Reglages.instance.ecrire('entreprise_courante', null);
    entreprise = null;
    verrouille = null;
    _aller(EtatSession.choixEntreprise);
  }

  /// Retire l'entreprise de cet appareil (clé détruite : données illisibles pour toujours)
  Future<void> oublierEntreprise(String code) async {
    if (entreprise?.code == code) await _fermer();
    try { await _srv.deconnecter(); } catch (_) {}
    await Coffre.instance.effacerEspace(code);
    Reglages.instance.ecrire('entreprises', entreprisesConnues.where((x) => x.code != code).map((x) => x.toJson()).toList());
    if (Reglages.instance.lire<Map>('entreprise_courante')?['code'] == code) Reglages.instance.ecrire('entreprise_courante', null);
    await Reglages.instance.enregistrer();
    if (entreprise?.code == code) {
      entreprise = null;
      _aller(EtatSession.choixEntreprise);
    }
  }

  /* ================================ Connexion ================================ */

  Map<String, String> _empreinte(String mdp) {
    final sel = _n.aleatoire(16);
    return {'sel': base64.encode(sel), 'hash': base64.encode(_n.pbkdf2(utf8.encode(mdp), sel, Regles.iterationsPbkdf2)), 'iterations': '${Regles.iterationsPbkdf2}'};
  }

  bool _motDePasseJuste(Map<String, dynamic> u, String mdp) {
    final m = u['mdp'];
    if (m is! Map) return false;
    final iter = int.tryParse('${m['iterations'] ?? Regles.iterationsPbkdf2}') ?? Regles.iterationsPbkdf2;
    final calcule = _n.pbkdf2(utf8.encode(mdp), base64.decode('${m['sel']}'), iter);
    return _n.egal(calcule, base64.decode('${m['hash']}'));
  }

  Future<ResultatServeur> _serveur(String id, String mdp) async {
    String? jeton;
    if (_srv.projet.antirobot) {
      jeton = await demanderJetonAntiRobot();
      if (jeton == null) return const ResultatServeur(antirobot: true);
    }
    return _srv.connecter(id, mdp, jetonAntiRobot: jeton);
  }

  Map<String, dynamic> _copierCompte(Map<String, dynamic> p, String mdp, [Map<String, dynamic>? existant]) => {
        ...?existant,
        'id': p['local_id'], 'identifiant': p['identifiant'], 'nom': p['nom'], 'fonction': p['fonction'] ?? '',
        'role': p['role'], 'chantiers': p['chantiers'] ?? [], 'actif': p['actif'] != false,
        'doitChangerMdp': p['doit_changer_mdp'] == true, 'mdp': _empreinte(mdp),
      };

  /// Connexions réussies et échouées notées sur cet appareil (écran Historique)
  Future<List<Map<String, dynamic>>> connexions() async {
    final code = entreprise?.code;
    if (code == null) return const [];
    final lu = await Coffre.instance.lire(code, 'connexions');
    return [if (lu is List) for (final o in lu) if (o is Map) Map<String, dynamic>.from(o)];
  }

  void _journal(Map<String, dynamic>? u, bool reussite, String identifiant) {
    final j = {
      'id': nouvelId('jou'), 'date': DateTime.now().toUtc().toIso8601String(), 'utilisateurId': u?['id'] ?? 'inconnu',
      'utilisateurNom': u?['nom'] ?? 'Identifiant « $identifiant »', 'action': reussite ? 'connexion' : 'echec_connexion',
      'collection': 'utilisateurs', 'docId': u?['id'], 'description': reussite ? 'Connexion réussie (application ${defaultTargetPlatform.name})' : 'Échec de connexion',
    };
    final code = entreprise?.code;
    if (code == null) return;
    unawaited(() async {
      final lu = await Coffre.instance.lire(code, 'connexions');
      final l = [if (lu is List) ...lu, j];
      await Coffre.instance.ecrire(code, 'connexions', l.length > 500 ? l.sublist(l.length - 500) : l);
    }());
  }

  /// Connexion par identifiant + mot de passe. Même message pour toutes les erreurs (rien n'est révélé).
  Future<void> connecter(String identifiant, String mdp) async {
    final id = identifiant.trim().toLowerCase();
    if (id.isEmpty || mdp.isEmpty) throw ErreurSession(messageGenerique);
    var u = _comptes.values.where((c) => c['identifiant'] == id).firstOrNull;

    // Compte inconnu de cet appareil : le serveur décide (puis le compte est gardé pour le hors-ligne)
    if (u == null || u['mdp'] == null) {
      final p = await _serveur(id, mdp);
      if (p.desactive) await _compteDesactive();
      if (p.antirobot) throw ErreurSession(messageAntiRobot);
      if (p.horsLigne) throw ErreurSession('Pas de réseau : la première connexion de ce compte sur cet appareil demande une connexion.');
      if (!p.ok) { _journal(null, false, id); throw ErreurSession(messageGenerique); }
      u = _copierCompte(p.profil!, mdp);
    }
    final bloque = (u['bloqueJusqua'] as num?)?.toInt();
    if (bloque != null && DateTime.now().millisecondsSinceEpoch < bloque) { _journal(u, false, id); throw ErreurSession(messageGenerique); }

    var juste = _motDePasseJuste(u, mdp);
    if (!juste) {
      // Mot de passe changé sur un autre appareil : le serveur connaît le nouveau
      final p = await _serveur(id, mdp);
      if (p.desactive) await _compteDesactive();
      if (p.ok) { u = _copierCompte(p.profil!, mdp, u); juste = true; }
    }
    if (!juste) {
      final echecs = ((u['tentativesEchouees'] as num?) ?? 0).toInt() + 1;
      final bloquer = echecs >= Regles.maxEchecs;
      _comptes[u['id'] as String] = {...u, 'tentativesEchouees': bloquer ? 0 : echecs,
        'bloqueJusqua': bloquer ? DateTime.now().add(Regles.dureeBlocage).millisecondsSinceEpoch : null};
      await _enregistrerComptes();
      _journal(u, false, id);
      throw ErreurSession(messageGenerique);
    }
    if (u['actif'] == false) throw ErreurSession('Ce compte est désactivé. Contactez la direction.');

    // Comptes techniques : serveur + double authentification obligatoires
    if (Regles.rolesDoubleAuthObligatoire.contains(u['role']) && !_srv.connecte) {
      final p = await _serveur(id, mdp);
      if (p.antirobot) throw ErreurSession(messageAntiRobot);
      if (!p.ok) { _journal(u, false, id); throw ErreurSession(messageConcepteurHorsLigne); }
    }
    // Plus de 72 h sans serveur : une connexion au serveur est exigée
    if (!_srv.connecte) {
      final dernier = _srv.dernierContact();
      if (dernier != null && DateTime.now().difference(dernier) > Regles.maxSansServeur) {
        final p = await _serveur(id, mdp);
        if (p.desactive) await _compteDesactive();
        if (p.antirobot) throw ErreurSession(messageAntiRobot);
        if (!p.ok) throw ErreurSession(message72h);
      }
    }
    if ((int.tryParse('${(u['mdp'] as Map)['iterations']}') ?? 0) < Regles.iterationsPbkdf2) u = {...u, 'mdp': _empreinte(mdp)};

    u = {...u, 'tentativesEchouees': 0, 'bloqueJusqua': null, 'derniereConnexion': DateTime.now().toUtc().toIso8601String()};
    _comptes[u['id'] as String] = u;
    await _enregistrerComptes();
    _connexionMdp = DateTime.now();
    _journal(u, true, id);
    // Session serveur gardée dans le coffre : reprise SEULEMENT si elle appartient à ce compte
    if (!_srv.connecte) {
      final r = await _srv.restaurer();
      if (r.desactive) await _compteDesactive();
    }
    if (_srv.connecte && _srv.profil?['local_id'] != u['id']) await _srv.deconnecter();
    utilisateur = u;
    await _ouvrirSession();
    // Sinon, session serveur ouverte en arrière-plan (réseau lent : on n'attend pas)
    if (!_srv.connecte) {
      unawaited(_serveurEnArrierePlan(id, mdp));
    } else {
      Depot.instance.serveurConnecte();
    }
  }

  Future<void> _serveurEnArrierePlan(String id, String mdp) async {
    final p = await _serveur(id, mdp);
    if (utilisateur?['identifiant'] != id) return;
    if (p.desactive) {
      try { await _compteDesactive(); } catch (e) { avis = '$e'; }
      return;
    }
    if (p.ok) {
      Depot.instance.serveurConnecte();
      _apresServeur();
    }
  }

  /// Captures d'écran et tests uniquement (lib/main_capture.dart, test/) : ouvre une session sur des données
  /// fictives déjà placées dans le coffre, sans serveur. Jamais appelé par l'application.
  @visibleForTesting
  Future<void> ouvrirPourEssai(Entreprise e, Map<String, dynamic> u, List<Map<String, dynamic>> comptes) async {
    entreprise = e;
    _srv.choisirEntreprise(e.code);
    _comptes = {for (final c in comptes) c['id'] as String: c};
    utilisateur = u;
    _connexionMdp = DateTime.now();
    await _ouvrirSession();
    // Pas de serveur dans ce mode : l'écran du code à 6 chiffres n'a pas lieu d'être (comptes techniques)
    if (etat == EtatSession.doubleAuth) _aller(EtatSession.ouverte);
  }

  /// Ouvre l'entreprise pour l'utilisateur (données, synchronisation, surveillance d'inactivité)
  Future<void> _ouvrirSession() async {
    final u = utilisateur!;
    final d = Depot.instance;
    d.gereLesComptes = () => peut('gererComptes') || peut('gererEquipes');
    d.appliquerProfil = appliquerProfilServeur;
    d.actualiserComptes = _actualiserComptes;
    await d.ouvrir(entreprise!.code, u);
    _derniereActivite = DateTime.now();
    _surveiller();
    _apresServeur();
  }

  /// Écran suivant selon l'état : code 2FA, mot de passe temporaire à changer, ou application
  void _apresServeur() {
    final u = utilisateur;
    if (u == null) return;
    if ((doubleAuthObligatoire && !_srv.doubleAuthFaite) || _srv.codeDemande) {
      _aller(EtatSession.doubleAuth);
    } else if (u['doitChangerMdp'] == true) {
      _aller(EtatSession.changementMdp);
    } else {
      _aller(EtatSession.ouverte);
    }
  }

  /// Code de l'application d'authentification saisi (écran de double authentification)
  Future<void> codeSaisi(String code) async {
    final f = await _srv.facteurConfigure();
    if (f == null) throw ErreurSession('Aucune double authentification configurée.');
    await _srv.verifierCode(f.id, code);
    Depot.instance.serveurConnecte();
    _apresServeur();
  }

  /// Première configuration de la double authentification (comptes techniques)
  Future<void> doubleAuthConfiguree() async {
    Depot.instance.serveurConnecte();
    _apresServeur();
  }

  Future<void> _compteDesactive() async {
    final code = entreprise?.code;
    utilisateur = null;
    verrouille = null;
    await _srv.deconnecter();
    await _arreterTempsReel();
    await Depot.instance.fermer();
    if (code != null) {
      await Coffre.instance.effacerEspace(code);
      _comptes = {};
    }
    avis = messageDesactive;
    _aller(EtatSession.connexion);
    throw ErreurSession(messageDesactive);
  }

  /* ================================ Mot de passe ================================ */

  Future<void> changerMotDePasse(String ancien, String nouveau, {bool force = false}) async {
    final u = utilisateur!;
    if (!force || u['doitChangerMdp'] != true) {
      if (!_motDePasseJuste(u, ancien)) throw ErreurSession('Mot de passe actuel incorrect.');
    }
    final probleme = _n.soliditeMotDePasse(nouveau);
    if (probleme.isNotEmpty) throw ErreurSession(probleme);
    if (_srv.estConnecte) {
      if (!await _srv.changerMotDePasse(nouveau)) throw ErreurSession('Le serveur n\'a pas accepté le changement. Réessayez avec du réseau.');
    } else if (force) {
      throw ErreurSession('Le premier changement de mot de passe demande du réseau.');
    }
    utilisateur = {...u, 'mdp': _empreinte(nouveau), 'doitChangerMdp': false, 'mdpModifieLe': DateTime.now().toUtc().toIso8601String()};
    _comptes[u['id'] as String] = utilisateur!;
    await _enregistrerComptes();
    _connexionMdp = DateTime.now();
    if (etat == EtatSession.changementMdp) _aller(EtatSession.ouverte);
    notifyListeners();
  }

  /// « Mot de passe oublié ? » (démonstration seulement) : nouveau mot de passe avec le CODE DE SECOURS.
  /// Le serveur vérifie le code et change le mot de passe ; ensuite seulement, le compte gardé sur cet
  /// appareil est mis à jour (l'ancien mot de passe n'y marche plus, le blocage après 5 erreurs est levé).
  Future<void> reinitialiserAvecCodeSecours(String identifiant, String codeSecours, String nouveau) async {
    final id = identifiant.trim().toLowerCase();
    final code = codeSecours.replaceAll(RegExp(r'\D'), '');
    if (id.isEmpty) throw ErreurSession('Saisissez votre identifiant.');
    if (code.length != 8) throw ErreurSession('Le code de secours contient 8 chiffres.');
    final probleme = _n.soliditeMotDePasse(nouveau);
    if (probleme.isNotEmpty) throw ErreurSession(probleme);
    try {
      await _srv.motDePasseOublie(id, code, nouveau);
    } on ErreurServeur catch (e) {
      throw ErreurSession(e.message);
    }
    final u = _comptes.values.where((c) => c['identifiant'] == id).firstOrNull;
    if (u == null) return;
    _comptes[u['id'] as String] = {...u, 'mdp': _empreinte(nouveau), 'doitChangerMdp': false, 'tentativesEchouees': 0,
      'bloqueJusqua': null, 'mdpModifieLe': DateTime.now().toUtc().toIso8601String()};
    await _enregistrerComptes();
  }

  bool verifierMotDePasse(String mdp) => utilisateur != null && _motDePasseJuste(_comptes[utilisateur!['id']] ?? utilisateur!, mdp);

  /* ================================ Profil et comptes venus du serveur ================================ */

  Future<bool> appliquerProfilServeur(Map<String, dynamic> p) async {
    final u = utilisateur;
    if (u == null || p['local_id'] != u['id']) return false;
    if (p['actif'] == false) {
      try { await _compteDesactive(); } catch (_) {}
      return true;
    }
    List<String> trie(Object? l) => [...((l as List?) ?? const [])].map((e) => '$e').toList()..sort();
    final change = p['role'] != u['role'] || '${p['fonction'] ?? ''}' != '${u['fonction'] ?? ''}' || p['nom'] != u['nom'] ||
        trie(p['chantiers']).join(',') != trie(u['chantiers']).join(',');
    if (!change) return false;
    utilisateur = {...u, 'role': p['role'], 'fonction': p['fonction'] ?? '', 'nom': p['nom'], 'chantiers': p['chantiers'] ?? []};
    _comptes[u['id'] as String] = utilisateur!;
    Depot.instance.utilisateur = utilisateur;
    await _enregistrerComptes();
    notifyListeners();
    return true;
  }

  Future<void> _actualiserComptes(List<Map<String, dynamic>> profils) async {
    var changes = 0;
    for (final p in profils) {
      final id = p['local_id'] as String?;
      if (id == null) continue;
      final local = _comptes[id];
      final apres = {...?local, 'id': id, 'userId': p['user_id'], 'identifiant': p['identifiant'], 'nom': p['nom'], 'fonction': p['fonction'] ?? '',
        'role': p['role'], 'chantiers': p['chantiers'] ?? [], 'actif': p['actif'] != false};
      if (jsonEncode({...?local}..remove('mdp')) == jsonEncode({...apres}..remove('mdp'))) continue;
      _comptes[id] = apres;
      changes++;
    }
    if (changes > 0) {
      await _enregistrerComptes();
      notifyListeners();
    }
  }

  /// Compte créé ou modifié par la direction (gerer-comptes a déjà répondu) : copie locale à jour
  Future<void> compteModifie(Map<String, dynamic> c) async {
    final id = c['id'] as String;
    _comptes[id] = {...?_comptes[id], ...c};
    await _enregistrerComptes();
    notifyListeners();
  }

  /* ================================ Inactivité et verrouillage ================================ */

  void activite() => _derniereActivite = DateTime.now();

  void _surveiller() {
    _surveillance?.cancel();
    _surveillance = Timer.periodic(const Duration(seconds: 20), (_) async {
      if (utilisateur == null) return;
      if (DateTime.now().difference(_derniereActivite) > _delaiInactivite) {
        avis = 'Session fermée après ${_delaiInactivite.inMinutes} minutes sans activité.';
        if (!await verrouiller()) await deconnecter();
      }
    });
  }

  /// L'application passe en arrière-plan / revient
  Future<void> arrierePlan(bool cache) async {
    if (utilisateur == null) return;
    if (cache) {
      _misEnArrierePlan = DateTime.now();
      await Depot.instance.enregistrerTout();
      return;
    }
    final depuis = _misEnArrierePlan;
    _misEnArrierePlan = null;
    if (depuis == null) return;
    final absent = DateTime.now().difference(depuis);
    if (absent > _delaiInactivite) {
      avis = 'Session fermée après ${_delaiInactivite.inMinutes} minutes sans activité.';
      if (!await verrouiller()) await deconnecter();
    } else if (absent > Regles.arrierePlan) {
      if (await verrouiller()) avis = 'Application verrouillée après ${absent.inMinutes} minutes en arrière-plan.';
    }
  }

  bool get _connexionRapideValide =>
      _connexionMdp != null && DateTime.now().difference(_connexionMdp!) < Regles.validiteConnexionRapide;

  /// Verrouille (méthode rapide choisie et mot de passe de moins de 7 jours) ; sinon renvoie false
  Future<bool> verrouiller() async {
    final u = utilisateur;
    if (u == null || !_connexionRapideValide || await deverrouillage.methodeActive(u) == MethodeRapide.mdp) return false;
    await Coffre.instance.ecrire(entreprise!.code, 'verrou', {'id': u['id'], 'connexionMdp': _connexionMdp!.millisecondsSinceEpoch});
    verrouille = u;
    utilisateur = null;
    _surveillance?.cancel();
    _srv.suspendre();
    await Depot.instance.serveurSuspendu();
    await _arreterTempsReel();
    await Depot.instance.fermer();
    _aller(EtatSession.verrouille);
    return true;
  }

  /// Déverrouille avec la méthode choisie (PIN ou code saisi ; rien pour l'empreinte)
  Future<void> deverrouiller([String valeur = '']) async {
    final u = verrouille;
    if (u == null) throw ErreurSession('Aucune session à déverrouiller.');
    final d = deverrouillage;
    final methode = await d.methodeActive(u);
    ResultatServeur? p;
    try {
      switch (methode) {
        case MethodeRapide.pin:
          await d.verifierPin(u['id'] as String, valeur);
        case MethodeRapide.biometrie:
          await d.verifierBiometrie(u['id'] as String);
        case MethodeRapide.code:
          p = await _srv.restaurer();
          if (p.horsLigne) throw ErreurSession('Sans réseau, le code ne peut pas être vérifié : utilisez le mot de passe.');
          if (!p.ok) throw ErreurDeverrouillage('Session expirée sur le serveur : connectez-vous avec le mot de passe.', epuise: true);
          final f = await _srv.facteurConfigure();
          if (f == null) throw ErreurDeverrouillage('Double authentification désactivée : connectez-vous avec le mot de passe.', epuise: true);
          await _srv.verifierCode(f.id, valeur);
        case MethodeRapide.mdp:
          throw ErreurDeverrouillage('Aucune méthode rapide : connectez-vous avec le mot de passe.', epuise: true);
      }
    } on ErreurDeverrouillage catch (e) {
      _journal(u, false, '${u['identifiant']}');
      if (e.epuise) await abandonnerVerrou();
      rethrow;
    }
    p ??= await _srv.restaurer();
    if (p.ok && _srv.profil?['local_id'] != u['id']) {
      await _srv.deconnecter();
      p = const ResultatServeur(refuse: true);
    }
    if (p.desactive) await _compteDesactive();
    if (p.expiree) {
      await abandonnerVerrou();
      throw ErreurSession('Session expirée sur le serveur : connectez-vous avec le mot de passe.');
    }
    final dernier = _srv.dernierContact();
    if (!p.ok && dernier != null && DateTime.now().difference(dernier) > Regles.maxSansServeur) {
      await abandonnerVerrou();
      throw ErreurSession(message72h);
    }
    await Coffre.instance.supprimer(entreprise!.code, 'verrou');
    utilisateur = _comptes[u['id']] ?? u;
    verrouille = null;
    _journal(utilisateur, true, '${u['identifiant']}');
    avis = null;
    await _ouvrirSession();
    if (p.ok) Depot.instance.serveurConnecte();
  }

  /// « Utiliser le mot de passe » sur l'écran de verrouillage
  Future<void> abandonnerVerrou() async {
    verrouille = null;
    await Coffre.instance.supprimer(entreprise!.code, 'verrou');
    await _srv.deconnecter();
    _aller(EtatSession.connexion);
  }

  /// Raccroche un appel en cours, ferme les canaux temps réel et oublie les clés de messagerie en mémoire
  Future<void> _arreterTempsReel() async {
    // La conversation avec l'assistant IA n'est jamais gardée : oubliée au verrouillage et à la déconnexion
    Assistant.instance.oublier();
    try {
      await Appels.instance.arreter();
      await Messagerie.instance.arreter();
    } catch (_) {}
  }

  Future<void> _fermer() async {
    _surveillance?.cancel();
    await _arreterTempsReel();
    await Depot.instance.fermer();
    utilisateur = null;
  }

  /// Déconnexion complète (audit A6) : mot de passe redemandé et, si TOUT a été envoyé au serveur,
  /// données de l'entreprise retirées de cet appareil (elles reviendront à la prochaine connexion).
  /// Renvoie vrai si les données ont été effacées.
  Future<bool> deconnexionComplete() async {
    final code = entreprise?.code;
    final efface = code != null && _srv.dernierContact(code) != null && Depot.instance.enAttente == 0;
    await deconnecter();
    if (efface) {
      await Coffre.instance.effacerEspace(code);
      _comptes = {};
      notifyListeners();
    }
    return efface;
  }

  Future<void> deconnecter() async {
    await _fermer();
    verrouille = null;
    if (entreprise != null) await Coffre.instance.supprimer(entreprise!.code, 'verrou');
    await _srv.deconnecter();
    Coffre.instance.oublierClesEnMemoire();
    _aller(entreprise == null ? EtatSession.choixEntreprise : EtatSession.connexion);
  }
}
