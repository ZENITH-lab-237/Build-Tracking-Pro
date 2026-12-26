/// Appels VOCAUX de la messagerie (js/appels.js), version native — compatibles avec l'application web.
///
/// - L'audio passe DIRECTEMENT d'un appareil à l'autre (WebRTC : chiffré DTLS-SRTP de bout en bout) ;
///   le serveur ne sert qu'à faire sonner et à échanger la « signalisation » sur un canal PRIVÉ
///   « appel:<id> » que seuls les deux interlocuteurs peuvent rejoindre (règle vérifiée par le serveur).
/// - Mêmes règles que les messages : c'est le SERVEUR qui autorise l'appel (fonction lancer_appel).
/// - Réseaux difficiles : relais TURN fourni par la fonction « serveurs-appel » (clés du relais gardées
///   côté serveur, identifiants temporaires), sinon STUN seul.
/// - Trace dans la conversation : « Appel vocal · 2:14 », « Appel manqué », « Appel refusé ».
/// - Diagnostic réseau envoyé à la fin (aucune donnée personnelle).
library;

import 'dart:async';
import 'dart:io';
import 'dart:math' as math;

import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_webrtc/flutter_webrtc.dart';
import 'package:supabase/supabase.dart' hide Session;

import '../services/serveur.dart';
import 'messagerie.dart';

const dureeSonnerie = Duration(seconds: 35);
const _delaiCoupure = Duration(seconds: 12);
const _delaiConnexion = Duration(seconds: 20);
const _iceSecours = [
  {'urls': ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302']},
];

/// sortant (ça sonne chez l'autre) · entrant · connexion · en_ligne · reconnexion · fin
enum EtatAppel { sortant, entrant, connexion, enLigne, reconnexion, fin }

class Appel {
  Appel(this.id, this.appelant, this.autreUuid, this.autreNom, this.autrePoste);
  final String id;
  final bool appelant;
  final String autreUuid, autreNom, autrePoste;
  EtatAppel etat = EtatAppel.sortant;
  String messageFin = '';
  DateTime? debut;
  bool muet = false, hautParleur = false;
  RTCPeerConnection? pc;
  MediaStream? flux;
  RealtimeChannel? canal;
  final _candidatsEnAttente = <RTCIceCandidate>[];
  final _minuteries = <Timer>[];
  Future<({List<Map<String, dynamic>> liste, String relais})>? ice;
  final diag = <String, dynamic>{
    'navigateur': _appareil(),
    'relais': '', 'locaux': <String, int>{}, 'distants': <String, int>{}, 'etats': <String>[], 'paire': '', 'octetsRecus': 0, 'signaux': <String, int>{},
  };

  Duration get duree => debut == null ? Duration.zero : DateTime.now().difference(debut!);
}

String _appareil() {
  final t = 'natif ${Platform.operatingSystem} ${Platform.operatingSystemVersion}';
  return t.length > 160 ? t.substring(0, 160) : t;
}

String formatDuree(Duration d) => '${d.inMinutes}:${(d.inSeconds % 60).toString().padLeft(2, '0')}';

class Appels extends ChangeNotifier {
  Appels._();
  static final Appels instance = Appels._();

  Appel? appel;
  RealtimeChannel? _ecoute;
  String? _moi;
  ({List<Map<String, dynamic>> liste, String relais, DateTime expire})? _ice;
  // Lecteur de sonnerie créé au premier appel seulement (rien n'est chargé au démarrage de l'application)
  AudioPlayer? _lecteurSonnerie;
  AudioPlayer get _sonnerie => _lecteurSonnerie ??= AudioPlayer();
  Future<void> _arreterSonnerie() async {
    try { await _lecteurSonnerie?.stop(); } catch (_) {}
  }

  SupabaseClient get _sb => ServeurBtp.instance.client();
  bool get disponible => ServeurBtp.instance.estConnecte && (Platform.isAndroid || Platform.isWindows || Platform.isIOS || Platform.isMacOS);

  /* ---------------- Écoute des appels entrants ---------------- */

  Future<void> demarrer() async {
    final uid = Messagerie.instance.monUuid;
    if (!disponible || uid == null || (_ecoute != null && _moi == uid)) return;
    await arreter();
    _moi = uid;
    _ecoute = _sb.channel('appels-$uid-natif')
      ..onPostgresChanges(event: PostgresChangeEvent.all, schema: 'public', table: 'appels',
          filter: PostgresChangeFilter(type: PostgresChangeFilterType.eq, column: 'appele', value: uid), callback: (p) => _surChangement(p.newRecord))
      ..onPostgresChanges(event: PostgresChangeEvent.update, schema: 'public', table: 'appels',
          filter: PostgresChangeFilter(type: PostgresChangeFilterType.eq, column: 'appelant', value: uid), callback: (p) => _surChangement(p.newRecord))
      ..subscribe();
    try {
      // Appels restés ouverts (application fermée en plein appel) : ils ne peuvent plus être actifs
      final ouverts = await _sb.from('appels').select('id').or('appelant.eq.$uid,and(appele.eq.$uid,statut.eq.en_cours)').inFilter('statut', ['sonne', 'en_cours']);
      for (final o in ouverts) {
        if (appel == null) await _sb.rpc('terminer_appel', params: {'p_appel': o['id']});
      }
      // Un appel sonnait déjà à l'ouverture ?
      final depuis = DateTime.now().toUtc().subtract(dureeSonnerie).toIso8601String();
      final enCours = await _sb.from('appels').select().eq('appele', uid).eq('statut', 'sonne').gt('cree_le', depuis).limit(1);
      if (enCours.isNotEmpty) await _surChangement(enCours.first);
    } catch (_) {}
  }

  Future<void> arreter() async {
    if (appel != null) await raccrocher(silencieux: true);
    if (_ecoute != null) {
      try { await _sb.removeChannel(_ecoute!); } catch (_) {}
    }
    _ecoute = null;
    _moi = null;
  }

  Future<void> _surChangement(Map<String, dynamic> a) async {
    final id = a['id'] as String?;
    if (id == null) return;
    if (a['appele'] == _moi && a['statut'] == 'sonne' && appel == null) {
      final cree = DateTime.tryParse('${a['cree_le']}');
      if (cree != null && DateTime.now().difference(cree.toLocal()) > dureeSonnerie) return;
      final autre = '${a['appelant']}';
      final m = Messagerie.instance;
      final x = Appel(id, false, autre, m.nomDe(autre), m.posteDe(autre))..etat = EtatAppel.entrant;
      appel = x;
      x.ice = _serveursIce(id);
      unawaited(_sonner(entrant: true));
      x._minuteries.add(Timer(dureeSonnerie, () { if (appel == x && x.etat == EtatAppel.entrant) _finir(x, 'Appel manqué'); }));
      notifyListeners();
      return;
    }
    final x = appel;
    if (x == null || x.id != id) return;
    switch (a['statut']) {
      case 'refuse':
        _finir(x, 'Appel refusé');
      case 'manque':
        _finir(x, x.appelant ? 'Sans réponse' : 'Appel manqué');
      case 'termine':
        _finir(x, 'Appel terminé');
      case 'en_cours' when x.appelant && x.etat == EtatAppel.sortant:
        unawaited(_arreterSonnerie());
        _majEtat(x, EtatAppel.connexion);
    }
  }

  /* ---------------- Lancer, accepter, refuser, raccrocher ---------------- */

  /// Appelle l'autre personne d'une conversation directe ; renvoie un message d'erreur ou null
  Future<String?> lancer(String conversationId, String autreUuid) async {
    if (appel != null) return 'Un appel est déjà en cours.';
    if (!disponible) return 'Appel impossible : connexion au serveur nécessaire.';
    final flux = await _ouvrirMicro();
    if (flux == null) return 'Micro refusé : autorisez le micro pour Build Tracking Pro dans les réglages.';
    String id;
    try {
      id = '${await _sb.rpc('lancer_appel', params: {'p_conversation': conversationId})}';
    } on PostgrestException catch (e) {
      await _fermerFlux(flux);
      return e.code == 'P0001' ? e.message : 'Appel non autorisé ou serveur injoignable.';
    } catch (_) {
      await _fermerFlux(flux);
      return 'Serveur injoignable.';
    }
    final m = Messagerie.instance;
    final x = Appel(id, true, autreUuid, m.nomDe(autreUuid), m.posteDe(autreUuid))..flux = flux;
    appel = x;
    x.ice = _serveursIce(id);
    unawaited(_sonner(entrant: false));
    _rejoindreCanal(x);
    x._minuteries.add(Timer(dureeSonnerie, () { if (appel == x && x.etat == EtatAppel.sortant) raccrocher(); }));
    notifyListeners();
    return null;
  }

  Future<void> accepter() async {
    final x = appel;
    if (x == null || x.etat != EtatAppel.entrant) return;
    await _arreterSonnerie();
    _majEtat(x, EtatAppel.connexion);
    x.flux = await _ouvrirMicro();
    if (appel != x) return;
    if (x.flux == null) {
      try { await _sb.rpc('repondre_appel', params: {'p_appel': x.id, 'p_accepte': false}); } catch (_) {}
      _finir(x, 'Micro indisponible');
      return;
    }
    try {
      await _sb.rpc('repondre_appel', params: {'p_appel': x.id, 'p_accepte': true});
    } catch (_) {
      _finir(x, 'Appel terminé');
      return;
    }
    // Une fois dans le canal, on prévient l'appelant qu'on est prêt à recevoir son offre
    _rejoindreCanal(x, quandPret: () => _signal(x, 'pret', {}));
  }

  Future<void> refuser() async {
    final x = appel;
    if (x == null) return;
    _finir(x, 'Appel refusé');
    try { await _sb.rpc('repondre_appel', params: {'p_appel': x.id, 'p_accepte': false}); } catch (_) {}
  }

  Future<void> raccrocher({bool silencieux = false}) async {
    final x = appel;
    if (x == null) return;
    _signal(x, 'fin', {});
    final d = x.duree;
    _finir(x, x.etat == EtatAppel.sortant ? 'Appel annulé' : 'Appel terminé${d.inSeconds > 0 ? ' · ${formatDuree(d)}' : ''}', silencieux: silencieux);
    try { await _sb.rpc('terminer_appel', params: {'p_appel': x.id}); } catch (_) {}
  }

  void basculerMuet() {
    final x = appel;
    if (x?.flux == null) return;
    x!.muet = !x.muet;
    for (final t in x.flux!.getAudioTracks()) {
      t.enabled = !x.muet;
    }
    notifyListeners();
  }

  Future<void> basculerHautParleur() async {
    final x = appel;
    if (x == null || !Platform.isAndroid) return;
    x.hautParleur = !x.hautParleur;
    try { await Helper.setSpeakerphoneOn(x.hautParleur); } catch (_) {}
    notifyListeners();
  }

  void _finir(Appel x, String message, {bool silencieux = false}) {
    if (appel != x) return;
    unawaited(_envoyerDiagnostic(x));
    unawaited(_arreterSonnerie());
    for (final t in x._minuteries) {
      t.cancel();
    }
    if (x.flux != null) unawaited(_fermerFlux(x.flux!));
    unawaited(x.pc?.close().catchError((_) {}));
    if (x.canal != null) unawaited(_sb.removeChannel(x.canal!).then((_) {}, onError: (_) {}));
    x
      ..etat = EtatAppel.fin
      ..messageFin = message;
    notifyListeners();
    // L'écran de fin reste 1,4 s, puis disparaît
    Timer(silencieux ? Duration.zero : const Duration(milliseconds: 1400), () {
      if (appel == x) {
        appel = null;
        notifyListeners();
      }
    });
  }

  Future<void> _fermerFlux(MediaStream f) async {
    for (final t in f.getTracks()) {
      try { await t.stop(); } catch (_) {}
    }
    try { await f.dispose(); } catch (_) {}
  }

  /// Micro avec annulation d'écho, réduction de bruit et gain automatique (utile sur les chantiers)
  Future<MediaStream?> _ouvrirMicro() async {
    try {
      return await navigator.mediaDevices.getUserMedia({
        'audio': {'echoCancellation': true, 'noiseSuppression': true, 'autoGainControl': true, 'channelCount': 1},
        'video': false,
      });
    } catch (_) {
      return null;
    }
  }

  void _majEtat(Appel x, EtatAppel e) {
    if (e == EtatAppel.connexion && x.etat != EtatAppel.connexion) {
      x._minuteries.add(Timer(_delaiConnexion, () { if (appel == x && x.debut == null) _echec(x); }));
    }
    x.etat = e;
    notifyListeners();
  }

  /* ---------------- Signalisation (canal privé, même format que le web) ---------------- */

  void _rejoindreCanal(Appel x, {VoidCallback? quandPret}) {
    final c = _sb.channel('appel:${x.id}', opts: const RealtimeChannelConfig(private: true, self: false));
    x.canal = c
      ..onBroadcast(event: 'signal', callback: (p) {
        final s = p['payload'];
        if (s is Map) unawaited(_surSignal(x, Map<String, dynamic>.from(s)));
      })
      ..subscribe((statut, _) {
        if (statut == RealtimeSubscribeStatus.subscribed) quandPret?.call();
        if ((statut == RealtimeSubscribeStatus.channelError || statut == RealtimeSubscribeStatus.timedOut) && appel == x) {
          x.messageFin = 'Connexion de l\'appel impossible';
          raccrocher();
        }
      });
  }

  void _signal(Appel x, String type, Map<String, dynamic> donnees) {
    final c = x.canal;
    if (c == null) return;
    unawaited(c.sendBroadcastMessage(event: 'signal', payload: {'payload': {'type': type, ...donnees}}).then((_) {}, onError: (_) {}));
  }

  static String _typeCandidat(String? texte) => RegExp(r' typ (\w+)').firstMatch(texte ?? '')?.group(1) ?? 'inconnu';

  void _compter(Map m, String cle) => m[cle] = ((m[cle] as int?) ?? 0) + 1;

  Future<void> _surSignal(Appel x, Map<String, dynamic> s) async {
    if (appel != x) return;
    final type = '${s['type']}';
    _compter(x.diag['signaux'] as Map, type);
    try {
      if (type == 'pret' && x.appelant) {
        final pc = await _connexion(x);
        final offre = await pc.createOffer({'offerToReceiveAudio': true, 'offerToReceiveVideo': false});
        await pc.setLocalDescription(offre);
        _signal(x, 'offre', {'sdp': offre.toMap()});
      } else if (type == 'offre' && !x.appelant) {
        final pc = await _connexion(x);
        final d = s['sdp'] as Map;
        await pc.setRemoteDescription(RTCSessionDescription('${d['sdp']}', '${d['type']}'));
        await _ajouterCandidats(x);
        final reponse = await pc.createAnswer({'offerToReceiveAudio': true, 'offerToReceiveVideo': false});
        await pc.setLocalDescription(reponse);
        _signal(x, 'reponse', {'sdp': reponse.toMap()});
      } else if (type == 'reponse' && x.pc != null) {
        final d = s['sdp'] as Map;
        await x.pc!.setRemoteDescription(RTCSessionDescription('${d['sdp']}', '${d['type']}'));
        await _ajouterCandidats(x);
      } else if (type == 'ice' && s['candidat'] is Map) {
        final c = s['candidat'] as Map;
        _compter(x.diag['distants'] as Map, _typeCandidat('${c['candidate']}'));
        final cand = RTCIceCandidate('${c['candidate']}', c['sdpMid'] as String?, (c['sdpMLineIndex'] as num?)?.toInt());
        // Un chemin réseau peut arriver avant l'offre : on le garde de côté
        if (x.pc != null && await x.pc!.getRemoteDescription() != null) {
          await x.pc!.addCandidate(cand);
        } else {
          x._candidatsEnAttente.add(cand);
        }
      } else if (type == 'fin') {
        final d = x.duree;
        _finir(x, 'Appel terminé${d.inSeconds > 0 ? ' · ${formatDuree(d)}' : ''}');
      }
    } catch (e) {
      x.diag['erreur'] = '$e'.substring(0, math.min(200, '$e'.length));
    }
  }

  Future<void> _ajouterCandidats(Appel x) async {
    final l = [...x._candidatsEnAttente];
    x._candidatsEnAttente.clear();
    for (final c in l) {
      try { await x.pc!.addCandidate(c); } catch (_) {}
    }
  }

  Future<RTCPeerConnection> _connexion(Appel x) async {
    if (x.pc != null) return x.pc!;
    final ice = await (x.ice ?? _serveursIce(x.id));
    x.diag['relais'] = ice.relais;
    final pc = await createPeerConnection({'iceServers': ice.liste, 'iceCandidatePoolSize': 2, 'sdpSemantics': 'unified-plan'});
    x.pc = pc;
    for (final t in x.flux!.getAudioTracks()) {
      await pc.addTrack(t, x.flux!);
    }
    pc.onIceCandidate = (c) {
      if (c.candidate == null) return;
      _compter(x.diag['locaux'] as Map, _typeCandidat(c.candidate));
      _signal(x, 'ice', {'candidat': c.toMap()});
    };
    pc.onIceConnectionState = (e) {
      (x.diag['etats'] as List).add('ice:${e.name.replaceFirst('RTCIceConnectionState', '').toLowerCase()}');
      if (e == RTCIceConnectionState.RTCIceConnectionStateFailed && appel == x) _echec(x);
    };
    Timer? coupure;
    pc.onConnectionState = (e) {
      (x.diag['etats'] as List).add(e.name.replaceFirst('RTCPeerConnectionState', '').toLowerCase());
      if (appel != x) return;
      switch (e) {
        case RTCPeerConnectionState.RTCPeerConnectionStateConnected:
          coupure?.cancel();
          if (x.debut == null) {
            x.debut = DateTime.now();
            x._minuteries.add(Timer.periodic(const Duration(seconds: 1), (_) => notifyListeners()));
            x._minuteries.add(Timer(const Duration(seconds: 5), () => _lireStatistiques(x)));
            if (Platform.isAndroid) unawaited(Helper.setSpeakerphoneOn(false).catchError((_) {}));
          }
          _majEtat(x, EtatAppel.enLigne);
        case RTCPeerConnectionState.RTCPeerConnectionStateDisconnected:
          _majEtat(x, EtatAppel.reconnexion);
          coupure = Timer(_delaiCoupure, () { if (appel == x) raccrocher(); });
        case RTCPeerConnectionState.RTCPeerConnectionStateFailed:
          _echec(x);
        default:
          break;
      }
    };
    return pc;
  }

  void _echec(Appel x) {
    if (appel != x) return;
    x.diag['echec'] = true;
    final d = x.diag['relais'];
    x.messageFin = d != null && d != '' && d != 'aucun'
        ? 'Connexion audio impossible : réseau trop faible ou bloqué.'
        : 'Connexion audio impossible : vos réseaux empêchent l\'appel direct.';
    final message = x.messageFin;
    _signal(x, 'fin', {});
    _finir(x, message);
    unawaited(_sb.rpc('terminer_appel', params: {'p_appel': x.id}).then((_) {}, onError: (_) {}));
  }

  Future<void> _lireStatistiques(Appel x) async {
    try {
      final stats = await x.pc!.getStats();
      for (final r in stats) {
        if (r.type == 'inbound-rtp' && (r.values['kind'] == 'audio' || r.values['mediaType'] == 'audio')) x.diag['octetsRecus'] = r.values['bytesReceived'] ?? 0;
      }
    } catch (_) {}
  }

  Future<void> _envoyerDiagnostic(Appel x) async {
    try {
      x.diag['duree'] = x.duree.inSeconds;
      x.diag['etatFinal'] = x.etat.name;
      await _sb.rpc('noter_diagnostic_appel', params: {'p_appel': x.id, 'p_infos': x.diag});
    } catch (_) {}
  }

  /// Serveurs STUN/TURN : le relais n'est donné QUE pour un appel en cours (identifiants temporaires, 30 min)
  Future<({List<Map<String, dynamic>> liste, String relais})> _serveursIce(String appelId) async {
    final c = _ice;
    if (c != null && c.relais != 'refuse' && c.expire.isAfter(DateTime.now())) return (liste: c.liste, relais: c.relais);
    try {
      final r = await _sb.functions.invoke('serveurs-appel', body: {'appel': appelId});
      final d = r.data;
      if (d is! Map || d['iceServers'] is! List) throw const FormatException();
      final liste = [for (final s in d['iceServers'] as List) Map<String, dynamic>.from(s as Map)];
      _ice = (liste: liste, relais: '${d['relais'] ?? 'aucun'}', expire: DateTime.now().add(const Duration(minutes: 30)));
    } catch (_) {
      _ice = (liste: [for (final s in _iceSecours) Map<String, dynamic>.from(s)], relais: 'aucun', expire: DateTime.now().add(const Duration(minutes: 1)));
    }
    return (liste: _ice!.liste, relais: _ice!.relais);
  }

  /* ---------------- Sonnerie (générée : aucun fichier son) ---------------- */

  Future<void> _sonner({required bool entrant}) async {
    try {
      await _sonnerie.setReleaseMode(ReleaseMode.loop);
      await _sonnerie.play(BytesSource(sonnerieWav(entrant: entrant), mimeType: 'audio/wav'), volume: entrant ? .9 : .45);
      if (entrant && Platform.isAndroid) {
        for (var i = 0; i < 3; i++) {
          await HapticFeedback.vibrate();
          await Future<void>.delayed(const Duration(milliseconds: 400));
        }
      }
    } catch (_) {}
  }
}

/// Sonnerie au format WAV (16 bits, 16 kHz) : deux tons pour un appel entrant, une tonalité d'attente sinon
@visibleForTesting
Uint8List sonnerieWav({required bool entrant}) {
  const frequence = 16000;
  final duree = entrant ? 3.0 : 4.0;
  final n = (frequence * duree).round();
  final donnees = ByteData(n * 2);
  for (var i = 0; i < n; i++) {
    final t = i / frequence;
    double v = 0;
    if (entrant) {
      // « dring-dring » : 2 salves de 0,4 s, puis silence
      final dansSalve = (t < .4) || (t > .6 && t < 1.0);
      if (dansSalve) v = .5 * math.sin(2 * math.pi * 440 * t) + .3 * math.sin(2 * math.pi * 480 * t);
    } else if (t < 1.0) {
      v = .5 * math.sin(2 * math.pi * 425 * t); // tonalité d'attente européenne : 1 s / 3 s
    }
    final enveloppe = math.min(1.0, math.min(t * 50, (duree - t) * 50));
    donnees.setInt16(i * 2, (v * enveloppe * 32767 * .6).round().clamp(-32768, 32767), Endian.little);
  }
  final entete = ByteData(44);
  void ecrire(int pos, String s) => [for (var i = 0; i < 4; i++) entete.setUint8(pos + i, s.codeUnitAt(i))];
  ecrire(0, 'RIFF');
  entete.setUint32(4, 36 + n * 2, Endian.little);
  ecrire(8, 'WAVE');
  ecrire(12, 'fmt ');
  entete
    ..setUint32(16, 16, Endian.little)
    ..setUint16(20, 1, Endian.little)
    ..setUint16(22, 1, Endian.little)
    ..setUint32(24, frequence, Endian.little)
    ..setUint32(28, frequence * 2, Endian.little)
    ..setUint16(32, 2, Endian.little)
    ..setUint16(34, 16, Endian.little);
  ecrire(36, 'data');
  entete.setUint32(40, n * 2, Endian.little);
  return Uint8List.fromList([...entete.buffer.asUint8List(), ...donnees.buffer.asUint8List()]);
}
