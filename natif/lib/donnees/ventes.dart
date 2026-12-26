/// Règles métier du module Ventes (même calcul que js/ventes.js et que le serveur, migration 0014) :
///   devis → commande → bon de livraison (le magasin livre SANS voir les prix) → facture → encaissements.
/// Le stock d'un produit et le reste à payer d'une facture sont CALCULÉS, jamais tapés.
/// Numéros (DEV-2026-0001, CMD-, BL-, FAC-) : donnés par le serveur, chronologiques et sans trou.
library;

import '../outils/format.dart';
import '../services/serveur.dart';
import '../services/session.dart';
import 'depot.dart';
import 'metier.dart' show Statut;

/// TVA au Cameroun : 19,25 % (17,5 % + 10 % de centimes additionnels communaux). Modifiable par le DG.
const tvaDefaut = 19.25;

const Map<String, Statut> statutsVente = {
  'devis': (texte: 'Devis', ton: 'info'),
  'commande': (texte: 'Commande', ton: 'attention'),
  'facturee': (texte: 'Facturée', ton: 'ok'),
  'annulee': (texte: 'Annulée', ton: 'neutre'),
};
const Map<String, Statut> statutsLivraison = {
  'a_livrer': (texte: 'À livrer', ton: 'attention'),
  'livree': (texte: 'Livrée', ton: 'ok'),
  'annulee': (texte: 'Annulée', ton: 'neutre'),
};
const modesPaiement = {
  'especes': 'Espèces',
  'virement': 'Virement bancaire',
  'mobile_money': 'Mobile Money (MTN / Orange)',
  'cheque': 'Chèque',
};
const typesMouvementProduit = {
  'production': 'Production',
  'sortie': 'Livraison',
  'ajustement_plus': 'Ajustement (+)',
  'ajustement_moins': 'Ajustement (−)',
};

class ErreurVente implements Exception {
  ErreurVente(this.message);
  final String message;
  @override
  String toString() => message;
}

Depot get _d => Depot.instance;

/// Réglages des ventes (taux de TVA, délai de paiement, validité des devis, mentions)
Map<String, dynamic> reglagesVentes() => {
      'tauxTVA': tvaDefaut, 'delaiPaiementJours': 30, 'validiteDevisJours': 30, 'mentions': '',
      ...?_d.obtenir('tarifs', 'reglages'),
    };

String idTarif(String produitId) => 'tar_$produitId';
double? prixProduit(String produitId) => (_d.obtenir('tarifs', idTarif(produitId))?['prixHT'] as num?)?.toDouble();

typedef Totaux = ({double brut, double totalHT, double montantTVA, double totalTTC});

/// HT après remise (%), TVA, TTC — arrondis au franc (le serveur refuse une vente mal calculée)
Totaux totauxVente(List lignes, [num remise = 0, num tauxTVA = tvaDefaut]) {
  final brut = lignes.fold<double>(0, (t, l) => t + num0((l as Map)['quantite']) * num0(l['prixHT']));
  final totalHT = _arrondi(brut * (1 - remise / 100));
  final tva = _arrondi(totalHT * tauxTVA / 100);
  return (brut: brut, totalHT: totalHT, montantTVA: tva, totalTTC: totalHT + tva);
}

/// Arrondi comme Math.round de JavaScript (0,5 vers le haut), pour des totaux identiques au web et au serveur
double _arrondi(double x) => (x + 0.5).floorToDouble();

class LigneStockProduit {
  LigneStockProduit(this.produit, this.entrees, this.sorties);
  final Map<String, dynamic> produit;
  final double entrees, sorties;
  double get quantite => entrees - sorties;
  bool get bas => produit['seuilAlerte'] != null && quantite <= num0(produit['seuilAlerte']);
}

/// Stock de chaque produit : production + ajustements(+) − livraisons − ajustements(−)
List<LigneStockProduit> stockProduits() {
  final mouvements = _d.lister('mouvementsProduits');
  return [
    for (final p in _d.lister('produits'))
      () {
        final m = mouvements.where((x) => x['produitId'] == p['id']);
        double somme(List<String> types) => m.where((x) => types.contains(x['type'])).fold(0, (t, x) => t + num0(x['quantite']));
        return LigneStockProduit(p, somme(['production', 'ajustement_plus']), somme(['sortie', 'ajustement_moins']));
      }(),
  ];
}

typedef Situation = ({double encaisse, double reste, String? etat, List<Map<String, dynamic>> recus});

/// Encaissé et reste à payer d'une facture
Situation situationPaiement(Map<String, dynamic> vente, List<Map<String, dynamic>> encaissements) {
  final recus = encaissements.where((e) => e['venteId'] == vente['id'] && e['annule'] != true).toList();
  final encaisse = recus.fold<double>(0, (t, e) => t + num0(e['montant']));
  final reste = (num0(vente['totalTTC']) - encaisse).clamp(0, double.infinity).toDouble();
  final etat = vente['statut'] != 'facturee' ? null : reste <= 0 ? 'soldee' : encaisse > 0 ? 'partielle' : 'impayee';
  return (encaisse: encaisse, reste: reste, etat: etat, recus: recus);
}

/// Quantités déjà livrées (ou en cours de livraison) d'une vente, par produit
Map<String, double> quantitesLivrees(Map<String, dynamic> vente, List<Map<String, dynamic>> livraisons, {bool seulementLivrees = false}) {
  final res = <String, double>{};
  for (final l in livraisons.where((x) => x['venteId'] == vente['id'] && x['statut'] != 'annulee' && (!seulementLivrees || x['statut'] == 'livree'))) {
    for (final ligne in (l['lignes'] as List?) ?? const []) {
      final id = '${ligne['produitId']}';
      res[id] = (res[id] ?? 0) + num0(ligne['quantite']);
    }
  }
  return res;
}

/// Reste à livrer d'une vente : [{produitId, designation, unite, quantite}]
List<Map<String, dynamic>> resteALivrer(Map<String, dynamic> vente, List<Map<String, dynamic>> livraisons) {
  final deja = quantitesLivrees(vente, livraisons);
  final parProduit = <String, Map<String, dynamic>>{};
  for (final l in (vente['lignes'] as List?) ?? const []) {
    final p = parProduit.putIfAbsent('${l['produitId']}', () => {'produitId': l['produitId'], 'designation': l['designation'], 'unite': l['unite'], 'quantite': 0.0});
    p['quantite'] = (p['quantite'] as double) + num0(l['quantite']);
  }
  return [
    for (final l in parProduit.values)
      if ((l['quantite'] as double) - (deja[l['produitId']] ?? 0) > 0) {...l, 'quantite': (l['quantite'] as double) - (deja[l['produitId']] ?? 0)},
  ];
}

/// Numéro d'une pièce. Session serveur ouverte : fonction numeroter_vente (réseau nécessaire, sans trou).
/// Sans serveur (démonstration hors ligne) : numéro local suivant.
Future<String> numeroter(String type, String pieceId) async {
  const prefixes = {'devis': 'DEV', 'commande': 'CMD', 'livraison': 'BL', 'facture': 'FAC'};
  final prefixe = prefixes[type]!;
  final srv = ServeurBtp.instance;
  if (srv.connecte) {
    if (!srv.estConnecte) throw ErreurVente('Connexion au serveur nécessaire pour numéroter la pièce (numéros sans trou).');
    try {
      return '${await srv.rpc('numeroter_vente', {'p_type': type, 'p_piece': pieceId})}';
    } on ErreurServeur catch (e) {
      throw ErreurVente(e.code == 'P0001' ? e.message : 'Numérotation impossible pour le moment.');
    }
  }
  final annee = DateTime.now().year;
  const champs = {'devis': 'numeroDevis', 'commande': 'numeroCommande', 'facture': 'numeroFacture', 'livraison': 'numero'};
  final existants = _d.lister(type == 'livraison' ? 'livraisons' : 'ventes').map((x) => '${x[champs[type]] ?? ''}').where((n) => n.startsWith('$prefixe-$annee-'));
  final rang = existants.fold<int>(0, (m, n) => [m, int.tryParse(n.split('-').last) ?? 0].reduce((a, b) => a > b ? a : b)) + 1;
  return '$prefixe-$annee-${rang.toString().padLeft(4, '0')}';
}

({String nom, String poste}) _signature() {
  final s = Session.instance.signature();
  return (nom: '${s['auteurNom']}', poste: '${s['auteurPoste']}');
}

String numeroVente(Map<String, dynamic> v) => '${v['numeroFacture'] ?? v['numeroCommande'] ?? v['numeroDevis'] ?? '—'}';

/// Crée ou met à jour un devis / une commande (totaux recalculés ici)
Future<Map<String, dynamic>> enregistrerVente(Map<String, dynamic> vente, {String? statut}) async {
  final r = reglagesVentes();
  final v = <String, dynamic>{...vente, 'id': vente['id'] ?? nouvelId('ven')};
  v['statut'] = statut ?? v['statut'] ?? 'devis';
  v['tauxTVA'] = v['tauxTVA'] ?? r['tauxTVA'];
  v['remise'] = num0(v['remise']);
  v['lignes'] = [
    for (final l in (v['lignes'] as List?) ?? const [])
      {'produitId': l['produitId'], 'designation': l['designation'], 'unite': l['unite'], 'quantite': num0(l['quantite']), 'prixHT': num0(l['prixHT'])},
  ];
  final t = totauxVente(v['lignes'] as List, v['remise'] as num, num0(v['tauxTVA']));
  v.addAll({'totalHT': t.totalHT, 'montantTVA': t.montantTVA, 'totalTTC': t.totalTTC});
  if (v['statut'] == 'devis' && v['numeroDevis'] == null) {
    v['numeroDevis'] = await numeroter('devis', v['id'] as String);
    v['dateDevis'] = aujourdhui();
    v['validiteJours'] = v['validiteJours'] ?? r['validiteDevisJours'];
  }
  if (v['statut'] == 'commande' && v['numeroCommande'] == null) {
    v['numeroCommande'] = await numeroter('commande', v['id'] as String);
    v['dateCommande'] = aujourdhui();
  }
  if (v['auteurNom'] == null) {
    final s = _signature();
    v.addAll({'auteurNom': s.nom, 'auteurPoste': s.poste});
  }
  return _d.enregistrer('ventes', v, '${statutsVente[v['statut']]?.texte} ${numeroVente(v)} : ${v['clientNom']}');
}

/// Facture une commande : numéro définitif, échéance ; ensuite plus aucune modification
Future<Map<String, dynamic>> facturer(Map<String, dynamic> vente) async {
  if (vente['statut'] != 'commande') throw ErreurVente('Seule une commande confirmée se facture.');
  final r = reglagesVentes();
  final numero = await numeroter('facture', vente['id'] as String);
  return _d.enregistrer('ventes', {
    ...vente, 'statut': 'facturee', 'numeroFacture': numero, 'dateFacture': aujourdhui(),
    'dateEcheance': aujourdhui(DateTime.now().add(Duration(days: num0(r['delaiPaiementJours']).round()))), 'mentions': r['mentions'] ?? '',
  }, 'Facture $numero : ${vente['clientNom']} (${num0(vente['totalTTC']).round()} FCFA TTC)');
}

/// Prépare un bon de livraison (sans prix) pour une commande
Future<Map<String, dynamic>> preparerLivraison(Map<String, dynamic> vente, List<Map<String, dynamic>> lignes, {String adresse = '', String commentaire = ''}) async {
  final id = nouvelId('liv');
  final numero = await numeroter('livraison', id);
  return _d.enregistrer('livraisons', {
    'id': id, 'numero': numero, 'venteId': vente['id'], 'venteNumero': vente['numeroCommande'] ?? vente['numeroDevis'], 'clientNom': vente['clientNom'],
    'adresse': adresse.isNotEmpty ? adresse : (vente['adresseLivraison'] ?? ''), 'commentaire': commentaire, 'statut': 'a_livrer', 'datePrevue': aujourdhui(),
    'lignes': [
      for (final l in lignes)
        if (num0(l['quantite']) > 0) {'produitId': l['produitId'], 'designation': l['designation'], 'unite': l['unite'], 'quantite': num0(l['quantite'])},
    ],
  }, 'Bon de livraison $numero préparé : ${vente['clientNom']}');
}

/// Le magasin confirme la livraison : bon « livré » puis sortie du stock de chaque produit
Future<void> confirmerLivraison(Map<String, dynamic> livraison, {String receptionnaire = ''}) async {
  final s = _signature();
  await _d.enregistrer('livraisons', {...livraison, 'statut': 'livree', 'dateLivraison': aujourdhui(), 'receptionnaire': receptionnaire,
    'livreParNom': s.nom, 'livreParPoste': s.poste}, 'Livraison ${livraison['numero']} effectuée : ${livraison['clientNom']}');
  for (final l in (livraison['lignes'] as List?) ?? const []) {
    await _d.enregistrer('mouvementsProduits', {'produitId': l['produitId'], 'type': 'sortie', 'quantite': num0(l['quantite']), 'livraisonId': livraison['id'],
      'date': aujourdhui(), 'commentaire': '${livraison['numero']} — ${livraison['clientNom']}', 'auteurNom': s.nom},
        'Sortie ${l['quantite']} ${l['unite'] ?? ''} ${l['designation']} (${livraison['numero']})');
  }
}

/// Production ou ajustement d'inventaire
Future<void> mouvementProduit(Map<String, dynamic> produit, String type, num quantite, {String commentaire = '', String lot = ''}) =>
    _d.enregistrer('mouvementsProduits', {'produitId': produit['id'], 'type': type, 'quantite': quantite, 'date': aujourdhui(), 'commentaire': commentaire,
      'lot': lot, 'auteurNom': _signature().nom}, '${typesMouvementProduit[type]} : $quantite ${produit['unite']} ${produit['nom']}');

/// Paiement reçu sur une facture
Future<void> encaisser(Map<String, dynamic> vente, {required num montant, required String mode, String reference = '', String? date, String commentaire = ''}) {
  final s = _signature();
  return _d.enregistrer('encaissements', {'venteId': vente['id'], 'factureNumero': vente['numeroFacture'], 'clientNom': vente['clientNom'],
    'montant': montant, 'mode': mode, 'reference': reference, 'date': date ?? aujourdhui(), 'commentaire': commentaire,
    'auteurNom': s.nom, 'auteurPoste': s.poste}, 'Encaissement ${montant.round()} FCFA (${modesPaiement[mode]}) sur ${vente['numeroFacture']}');
}

typedef ChiffresVentes = ({double caMois, double encaisseMois, double resteTotal, List<Map<String, dynamic>> enRetard, int commandesOuvertes, int nbFacturesMois});

/// Chiffres clés : facturé HT du mois, encaissé du mois, reste à encaisser, factures en retard
ChiffresVentes chiffresVentes([String? mois]) {
  final m = mois ?? aujourdhui().substring(0, 7);
  final ventes = _d.lister('ventes');
  final enc = _d.lister('encaissements');
  final factures = ventes.where((v) => v['statut'] == 'facturee').toList();
  final duMois = factures.where((v) => '${v['dateFacture'] ?? ''}'.startsWith(m)).toList();
  return (
    caMois: duMois.fold(0, (t, v) => t + num0(v['totalHT'])),
    encaisseMois: enc.where((e) => e['annule'] != true && '${e['date'] ?? ''}'.startsWith(m)).fold(0, (t, e) => t + num0(e['montant'])),
    resteTotal: factures.fold(0, (t, v) => t + situationPaiement(v, enc).reste),
    enRetard: factures.where((v) => v['dateEcheance'] != null && '${v['dateEcheance']}'.compareTo(aujourdhui()) < 0 && situationPaiement(v, enc).reste > 0).toList(),
    commandesOuvertes: ventes.where((v) => v['statut'] == 'commande').length,
    nbFacturesMois: duMois.length,
  );
}

/// Montant en toutes lettres (« Arrêtée la présente facture à la somme de... »)
String enLettres(num valeur) {
  var n = valeur.abs().round();
  if (n == 0) return 'zéro';
  const u = ['', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize'];
  const d = ['', 'dix', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante'];
  String moinsDeCent(int x) {
    if (x <= 16) return u[x];
    if (x < 20) return 'dix-${u[x - 10]}';
    if (x < 70) { final dz = x ~/ 10, r = x % 10; return d[dz] + (r == 0 ? '' : r == 1 ? ' et un' : '-${u[r]}'); }
    if (x < 80) return x == 71 ? 'soixante et onze' : 'soixante-${moinsDeCent(x - 60)}';
    if (x == 80) return 'quatre-vingts';
    return 'quatre-vingt-${moinsDeCent(x - 80)}';
  }
  String moinsDeMille(int x, [bool fin = true]) {
    final c = x ~/ 100, r = x % 100;
    final cents = c == 0 ? '' : c == 1 ? 'cent' : '${u[c]} cent${r == 0 && fin ? 's' : ''}';
    final reste = r == 80 && !fin ? 'quatre-vingt' : moinsDeCent(r);
    return [cents, reste].where((s) => s.isNotEmpty).join(' ');
  }
  final parties = <String>[];
  final milliards = n ~/ 1000000000, millions = (n % 1000000000) ~/ 1000000, milliers = (n % 1000000) ~/ 1000, unites = n % 1000;
  if (milliards > 0) parties.add('${moinsDeMille(milliards)} milliard${milliards > 1 ? 's' : ''}');
  if (millions > 0) parties.add('${moinsDeMille(millions)} million${millions > 1 ? 's' : ''}');
  if (milliers > 0) parties.add(milliers == 1 ? 'mille' : '${moinsDeMille(milliers, false)} mille');
  if (unites > 0) parties.add(moinsDeMille(unites));
  n = 0;
  return parties.join(' ');
}
