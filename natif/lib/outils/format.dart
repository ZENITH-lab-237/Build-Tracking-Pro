/// Mise en forme des nombres, montants et dates (mêmes règles que js/utils.js : français, espaces fines).
library;

import 'dart:math';

const _mois = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const _moisLongs = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const _jours = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];

/// 12500000 -> « 12 500 000 » (espace insécable fine entre les milliers)
String nombre(num? n, {int decimales = 0}) {
  if (n == null || (n is double && (n.isNaN || n.isInfinite))) return '0';
  final negatif = n < 0;
  final fixe = n.abs().toStringAsFixed(decimales);
  final parties = fixe.split('.');
  final entier = parties[0];
  final b = StringBuffer();
  for (var i = 0; i < entier.length; i++) {
    if (i > 0 && (entier.length - i) % 3 == 0) b.write('\u202F');
    b.write(entier[i]);
  }
  var s = b.toString();
  if (parties.length > 1 && int.parse(parties[1]) != 0) s += ',${parties[1].replaceAll(RegExp(r'0+$'), '')}';
  return negatif ? '−$s' : s;
}

/// Montant en francs CFA : « 12 500 000 FCFA »
String fcfa(num? n) => '${nombre(n)} FCFA';

/// Montant court pour les tableaux de bord : « 12,5 M » / « 850 k »
String fcfaCourt(num? n) {
  final v = (n ?? 0).toDouble();
  if (v.abs() >= 1e9) return '${nombre(v / 1e9, decimales: 1)} Md';
  if (v.abs() >= 1e6) return '${nombre(v / 1e6, decimales: 1)} M';
  if (v.abs() >= 1e3) return '${nombre(v / 1e3, decimales: 0)} k';
  return nombre(v);
}

/// Pourcentage entier (0 si total nul), comme pourcent() du web
int pourcent(num partie, num total) => total == 0 ? 0 : (partie / total * 100).round();

/// Lit un nombre venu d'un document (texte, entier, décimal, vide)
double num0(Object? v) => v is num ? v.toDouble() : double.tryParse('${v ?? ''}'.replaceAll(',', '.').replaceAll(RegExp(r'\s'), '')) ?? 0;

/// Date du jour AAAA-MM-JJ (heure locale)
String aujourdhui([DateTime? d]) {
  final x = d ?? DateTime.now();
  return '${x.year.toString().padLeft(4, '0')}-${x.month.toString().padLeft(2, '0')}-${x.day.toString().padLeft(2, '0')}';
}

String decalerJours(String dateIso, int n) => aujourdhui(DateTime.parse('${dateIso.substring(0, 10)}T12:00:00').add(Duration(days: n)));

DateTime? lireDate(Object? v) {
  if (v == null) return null;
  final s = '$v';
  if (s.isEmpty) return null;
  return DateTime.tryParse(s.length == 10 ? '${s}T12:00:00' : s)?.toLocal();
}

/// « 3 déc. 2026 »
String dateFr(Object? v) {
  final d = lireDate(v);
  if (d == null) return '—';
  return '${d.day} ${_mois[d.month - 1]} ${d.year}';
}

/// « mercredi 3 décembre »
String dateLongue(Object? v) {
  final d = lireDate(v);
  if (d == null) return '—';
  return '${_jours[d.weekday - 1]} ${d.day} ${_moisLongs[d.month - 1]}';
}

/// « 14:05 »
String heure(Object? v) {
  final d = lireDate(v);
  if (d == null) return '';
  return '${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}';
}

/// « il y a 5 min », « hier », « 3 déc. »
String ilYa(Object? v) {
  final d = lireDate(v);
  if (d == null) return '';
  final ecart = DateTime.now().difference(d);
  if (ecart.inSeconds < 60) return 'à l\'instant';
  if (ecart.inMinutes < 60) return 'il y a ${ecart.inMinutes} min';
  if (ecart.inHours < 24 && d.day == DateTime.now().day) return 'aujourd\'hui à ${heure(d)}';
  if (ecart.inDays < 2) return 'hier à ${heure(d)}';
  if (ecart.inDays < 7) return '${_jours[d.weekday - 1]} à ${heure(d)}';
  return dateFr(d);
}

/// Initiales d'un nom (« Paul Nkoulou » -> « PN »)
String initiales(String? nom) {
  final mots = (nom ?? '').trim().split(RegExp(r'\s+')).where((m) => m.isNotEmpty).toList();
  if (mots.isEmpty) return '?';
  return (mots.first[0] + (mots.length > 1 ? mots.last[0] : '')).toUpperCase();
}

final _hasard = Random.secure();

/// Identifiant de document, même forme que le web (préfixe_horodatage+hasard)
String nouvelId(String prefixe) {
  const a = '0123456789abcdefghijklmnopqrstuvwxyz';
  final suffixe = List.generate(5, (_) => a[_hasard.nextInt(36)]).join();
  return '${prefixe}_${DateTime.now().millisecondsSinceEpoch.toRadixString(36)}$suffixe';
}
