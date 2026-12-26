/// Calculs et règles métier du BTP (traduction fidèle de js/metier.js et js/etapes.js) :
/// budget consommé, stock calculé, réception d'une commande, alertes, avancement pondéré des étapes.
/// Rien n'est dessiné ici : les écrans appellent ces fonctions.
library;

import '../outils/format.dart';
import 'depot.dart';

const seuilAlerteBudget = 80;
const ecartDerapage = 10;
const joursSansRapport = 2;

Depot get _d => Depot.instance;

/* ================================ Budget ================================ */

class LigneBudgetCalculee {
  LigneBudgetCalculee(this.ligne, this.reel);
  final Map<String, dynamic> ligne;
  final double reel;
  double get prevu => num0(ligne['montantPrevu']);
  double get reste => prevu - reel;
  int get pct => pourcent(reel, prevu);
  String get libelle => '${ligne['libelle'] ?? ''}';
}

class ResumeBudget {
  ResumeBudget(this.lignes, this.depenses, this.prevu, this.reel);
  final List<LigneBudgetCalculee> lignes;
  final List<Map<String, dynamic>> depenses;
  final double prevu, reel;
  double get reste => prevu - reel;
  int get pct => pourcent(reel, prevu);
}

ResumeBudget resumeBudget(String chantierId) {
  final lignes = _d.lister('lignesBudget', (l) => l['chantierId'] == chantierId);
  final depenses = _d.lister('depenses', (x) => x['chantierId'] == chantierId);
  final calculees = [
    for (final l in lignes)
      LigneBudgetCalculee(l, depenses.where((x) => x['ligneBudgetId'] == l['id']).fold<double>(0, (t, x) => t + num0(x['montant']))),
  ]..sort((a, b) => num0(a.ligne['ordre']).compareTo(num0(b.ligne['ordre'])));
  return ResumeBudget(
    calculees,
    depenses,
    calculees.fold<double>(0, (t, l) => t + l.prevu),
    depenses.fold<double>(0, (t, x) => t + num0(x['montant'])),
  );
}

/* ================================ Stock ================================ */

class LigneStock {
  LigneStock(this.article, this.entrees, this.sorties);
  final Map<String, dynamic> article;
  final double entrees, sorties;
  double get quantite => entrees - sorties;
  bool get bas => quantite <= num0(article['seuilAlerte']);
}

/// Stock d'un chantier : jamais saisi, toujours calculé à partir des entrées et sorties
List<LigneStock> stockChantier(String chantierId) {
  final articles = _d.lister('articles');
  final mvts = _d.lister('mouvementsStock', (m) => m['chantierId'] == chantierId);
  return [
    for (final a in articles)
      LigneStock(
        a,
        mvts.where((m) => m['articleId'] == a['id'] && m['type'] == 'entree').fold<double>(0, (t, m) => t + num0(m['quantite'])),
        mvts.where((m) => m['articleId'] == a['id'] && m['type'] == 'sortie').fold<double>(0, (t, m) => t + num0(m['quantite'])),
      ),
  ].where((l) => l.entrees > 0 || l.sorties > 0).toList();
}

/// Réception : entrée de stock + dépense sur la ligne de budget + demande « livrée », en une seule action
Future<void> receptionnerDemande(Map<String, dynamic> demande, double quantiteRecue, double prixUnitaireReel, String numeroBL) async {
  final article = _d.obtenir('articles', demande['articleId'] as String?);
  final montant = quantiteRecue * prixUnitaireReel;
  final nom = '${article?['nom'] ?? 'Article'}', unite = '${article?['unite'] ?? ''}';
  await _d.enregistrer('mouvementsStock', {
    'chantierId': demande['chantierId'], 'articleId': demande['articleId'], 'type': 'entree', 'quantite': quantiteRecue,
    'date': aujourdhui(), 'motif': 'Réception commande ${demande['numero']}${numeroBL.isNotEmpty ? ' — BL $numeroBL' : ''}',
    'demandeAchatId': demande['id'],
  }, 'Entrée stock : ${nombre(quantiteRecue)} $unite $nom');
  await _d.enregistrer('depenses', {
    'chantierId': demande['chantierId'], 'ligneBudgetId': demande['ligneBudgetId'], 'date': aujourdhui(),
    'libelle': '$nom — ${nombre(quantiteRecue)} $unite', 'fournisseur': demande['fournisseur'] ?? '', 'montant': montant,
    'categorie': 'materiaux', 'demandeAchatId': demande['id'],
  }, 'Dépense automatique (réception ${demande['numero']})');
  await _d.enregistrer('demandesAchat', {
    ...demande, 'statut': 'livree', 'quantiteRecue': quantiteRecue, 'prixUnitaireReel': prixUnitaireReel,
    'numeroBL': numeroBL, 'dateReception': aujourdhui(),
  }, 'Commande ${demande['numero']} réceptionnée');
}

/* ================================ Étapes ================================ */

const etapesTypes = [
  ('Installation de chantier', 5),
  ('Terrassement', 10),
  ('Fondations', 15),
  ('Gros œuvre (élévation, poteaux, dalles)', 30),
  ('Charpente et toiture', 10),
  ('Second œuvre (menuiserie, plomberie, électricité)', 20),
  ('Finitions et réception', 10),
];

String statutEtape(Map<String, dynamic> e) => num0(e['avancement']) >= 100 ? 'terminee' : num0(e['avancement']) > 0 ? 'en_cours' : 'a_faire';
bool etapeEnRetard(Map<String, dynamic> e) =>
    '${e['dateFinPrevue'] ?? ''}'.isNotEmpty && '${e['dateFinPrevue']}'.compareTo(aujourdhui()) < 0 && num0(e['avancement']) < 100;

List<Map<String, dynamic>> etapesDu(String chantierId) =>
    _d.lister('etapes', (e) => e['chantierId'] == chantierId)..sort((a, b) => num0(a['ordre']).compareTo(num0(b['ordre'])));

int? avancementPondere(List<Map<String, dynamic>> etapes) {
  final total = etapes.fold<double>(0, (s, e) => s + num0(e['poids']));
  if (total == 0) return null;
  return (etapes.fold<double>(0, (s, e) => s + num0(e['poids']) * num0(e['avancement']).clamp(0, 100)) / total).round();
}

Future<Map<String, dynamic>> recalculerAvancement(Map<String, dynamic> chantier) async {
  final av = avancementPondere(etapesDu(chantier['id'] as String));
  if (av == null || av == num0(chantier['avancement']).round()) return chantier;
  final statut = av >= 100 ? chantier['statut'] : (chantier['statut'] == 'preparation' && av > 0 ? 'en_cours' : chantier['statut']);
  return _d.enregistrer('chantiers', {...chantier, 'avancement': av, 'statut': statut},
      'Avancement de « ${chantier['nom']} » calculé à partir des étapes : ${num0(chantier['avancement']).round()} % → $av %');
}

Future<void> creerEtapesTypes(Map<String, dynamic> chantier) async {
  final debut = lireDate(chantier['dateDebut']) ?? DateTime.now();
  final fin = lireDate(chantier['dateFinPrevue']) ?? debut;
  final duree = fin.difference(debut).inMilliseconds.clamp(0, 1 << 52);
  final total = etapesTypes.fold<int>(0, (s, e) => s + e.$2);
  var cumul = 0;
  for (final (i, (nom, poids)) in etapesTypes.indexed) {
    final d1 = debut.add(Duration(milliseconds: (duree * cumul / total).round()));
    cumul += poids;
    final d2 = debut.add(Duration(milliseconds: (duree * cumul / total).round()));
    await _d.enregistrer('etapes', {
      'chantierId': chantier['id'], 'nom': nom, 'ordre': i + 1, 'poids': poids, 'avancement': 0,
      'dateDebutPrevue': aujourdhui(d1), 'dateFinPrevue': aujourdhui(d2),
    }, 'Étape « $nom » ajoutée à ${chantier['nom']}');
  }
}

/* ================================ Alertes ================================ */

enum NiveauAlerte { critique, attention, info }

class Alerte {
  Alerte(this.niveau, this.icone, this.texte, this.lien, {this.type});
  final NiveauAlerte niveau;
  final String icone, texte, lien;
  final String? type;
}

List<Alerte> calculerAlertes(List<Map<String, dynamic>> chantiers) {
  final alertes = <Alerte>[];
  final toutesDemandes = _d.lister('demandesAchat');
  final rapports = _d.lister('rapports');
  final demandes = toutesDemandes.where((x) => x['statut'] == 'en_attente').toList();
  final ilYa7 = decalerJours(aujourdhui(), -7), ilYa3 = decalerJours(aujourdhui(), -3);
  for (final c in chantiers) {
    final id = c['id'] as String, nom = '${c['nom']}';
    final budget = resumeBudget(id);
    final lien = '/chantiers/$id';
    for (final l in budget.lignes) {
      if (l.pct >= 100) {
        alertes.add(Alerte(NiveauAlerte.critique, 'critique', '$nom : « ${l.libelle} » dépassé (${l.pct} %)', lien));
      } else if (l.pct >= seuilAlerteBudget) {
        alertes.add(Alerte(NiveauAlerte.attention, 'alerte', '$nom : « ${l.libelle} » à ${l.pct} % du budget', lien));
      }
    }
    final av = num0(c['avancement']).round();
    if (c['statut'] == 'en_cours' && budget.pct > av + ecartDerapage) {
      alertes.add(Alerte(NiveauAlerte.attention, 'derapage', '$nom : ${budget.pct} % du budget dépensé pour $av % d\'avancement', lien));
    }
    for (final s in stockChantier(id).where((x) => x.bas)) {
      alertes.add(Alerte(NiveauAlerte.attention, 'stock', '$nom : stock bas — ${s.article['nom']} (${nombre(s.quantite)} ${s.article['unite'] ?? ''})', '/stocks?chantier=$id'));
    }
    if (c['statut'] == 'en_cours') {
      final limite = decalerJours(aujourdhui(), -joursSansRapport);
      if (!rapports.any((r) => r['chantierId'] == id && '${r['date']}'.compareTo(limite) >= 0)) {
        alertes.add(Alerte(NiveauAlerte.info, 'rapport', '$nom : aucun rapport journalier depuis plus de $joursSansRapport jours', '/rapports'));
      }
    }
    final enAttente = demandes.where((x) => x['chantierId'] == id).length;
    if (enAttente > 0) alertes.add(Alerte(NiveauAlerte.info, 'achats', '$nom : $enAttente demande(s) d\'achat à valider', '/achats?filtre=en_attente'));
    final nonCommandees = toutesDemandes.where((x) => x['chantierId'] == id && x['statut'] == 'validee' &&
        '${x['dateValidation'] ?? ''}'.padRight(10).substring(0, 10).compareTo(ilYa3) <= 0).length;
    if (nonCommandees > 0) {
      alertes.add(Alerte(NiveauAlerte.attention, 'camion', '$nom : $nonCommandees achat(s) validé(s) non commandé(s) depuis plus de 3 jours', '/achats?filtre=validee'));
    }
    final securite = rapports.where((r) => r['chantierId'] == id && '${r['date']}'.compareTo(ilYa7) >= 0 && r['securite'] is Map &&
        ((r['securite'] as Map)['accident'] == true || (r['securite'] as Map)['epi'] == false)).toList();
    if (securite.any((r) => (r['securite'] as Map)['accident'] == true)) {
      alertes.add(Alerte(NiveauAlerte.critique, 'bouclier', '$nom : accident déclaré cette semaine', '/rapports?chantier=$id'));
    } else if (securite.isNotEmpty) {
      alertes.add(Alerte(NiveauAlerte.attention, 'bouclier', '$nom : équipements de protection non portés (${securite.length} rapport(s))', '/rapports?chantier=$id'));
    }
  }
  for (final c in chantiers.where((c) => c['statut'] != 'termine')) {
    for (final e in etapesDu(c['id'] as String).where(etapeEnRetard)) {
      alertes.add(Alerte(NiveauAlerte.attention, 'calendrier',
          '${c['nom']} : étape « ${e['nom']} » en retard (fin prévue le ${dateFr(e['dateFinPrevue'])}, ${num0(e['avancement']).round()} %)',
          '/chantiers/${c['id']}?onglet=etapes', type: 'etape_retard'));
    }
  }
  alertes.sort((a, b) => a.niveau.index.compareTo(b.niveau.index));
  return alertes;
}

/* ================================ Libellés ================================ */

/// Statut affiché : texte + tonalité (ok, attention, critique, info, neutre)
typedef Statut = ({String texte, String ton});

const Map<String, Statut> statutsChantier = {
  'preparation': (texte: 'En préparation', ton: 'info'),
  'en_cours': (texte: 'En cours', ton: 'ok'),
  'suspendu': (texte: 'Suspendu', ton: 'attention'),
  'termine': (texte: 'Terminé', ton: 'neutre'),
};

const Map<String, Statut> statutsDemande = {
  'en_attente': (texte: 'À valider', ton: 'attention'),
  'validee': (texte: 'Validée', ton: 'ok'),
  'refusee': (texte: 'Refusée', ton: 'critique'),
  'commandee': (texte: 'Commandée', ton: 'info'),
  'livree': (texte: 'Livrée', ton: 'neutre'),
};

const Map<String, Statut> statutsEtape = {
  'a_faire': (texte: 'À faire', ton: 'neutre'),
  'en_cours': (texte: 'En cours', ton: 'info'),
  'terminee': (texte: 'Terminée', ton: 'ok'),
};

const typesSignalement = {
  'materiel': 'Matériel / panne',
  'besoin': 'Besoin de matériaux',
  'securite': 'Sécurité',
  'autre': 'Autre',
};

const meteos = {
  'soleil': 'Soleil',
  'nuageux': 'Nuageux',
  'pluie': 'Pluie',
  'orage': 'Orage (arrêt)',
};
