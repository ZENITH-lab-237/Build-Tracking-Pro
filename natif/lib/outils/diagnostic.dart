/// Journal des erreurs techniques de CET appareil (js/diagnostic.js), pour la console de maintenance.
/// Gardé dans le coffre chiffré (50 dernières erreurs, message raccourci), jamais envoyé automatiquement.
library;

import 'dart:async';

import '../securite/coffre.dart';

abstract final class Diagnostic {
  static const _max = 50;
  static List<Map<String, dynamic>> _erreurs = [];
  static bool _charge = false;
  static Timer? _ecriture;

  static Future<List<Map<String, dynamic>>> erreurs() async {
    await _charger();
    return List.unmodifiable(_erreurs.reversed);
  }

  static Future<void> _charger() async {
    if (_charge) return;
    _charge = true;
    try {
      final lu = await Coffre.instance.lire('appareil', 'erreurs');
      _erreurs = [if (lu is List) for (final e in lu) if (e is Map) Map<String, dynamic>.from(e)];
    } catch (_) {}
  }

  /// Note une erreur (source : « affichage », « asynchrone »…) ; jamais d'exception levée ici
  static void noter(String source, Object erreur) {
    var m = '$erreur'.split('\n').first;
    if (m.length > 300) m = '${m.substring(0, 300)}…';
    _charger().then((_) {
      _erreurs.add({'date': DateTime.now().toUtc().toIso8601String(), 'source': source, 'message': m});
      if (_erreurs.length > _max) _erreurs = _erreurs.sublist(_erreurs.length - _max);
      _ecriture?.cancel();
      _ecriture = Timer(const Duration(seconds: 1), () => Coffre.instance.ecrire('appareil', 'erreurs', _erreurs).catchError((Object _) {}));
    }).catchError((Object _) {});
  }

  static Future<void> effacer() async {
    _erreurs = [];
    await Coffre.instance.supprimer('appareil', 'erreurs');
  }
}
