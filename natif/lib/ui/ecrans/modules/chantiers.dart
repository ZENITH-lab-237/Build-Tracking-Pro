/// Liste des chantiers (recherche instantanée, filtres par statut) et création d'un chantier
/// (données confidentielles à part, étapes types proposées). Même contenu que js/views/chantiers.js.
library;

import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../donnees/depot.dart';
import '../../../donnees/metier.dart';
import '../../../outils/format.dart';
import '../../../services/session.dart';
import '../../composants/animations.dart';
import '../../composants/elements.dart';
import '../../composants/formulaire.dart';
import '../../composants/metier_ui.dart';
import '../../composants/page.dart';
import '../../theme.dart';

class EcranChantiers extends StatefulWidget {
  const EcranChantiers({super.key, this.statut});
  final String? statut;

  @override
  State<EcranChantiers> createState() => _EcranChantiersState();
}

class _EcranChantiersState extends State<EcranChantiers> {
  late String _filtre = statutsChantier.containsKey(widget.statut) ? widget.statut! : '';
  String _recherche = '';

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: Depot.instance,
      builder: (context, _) {
        final s = Session.instance;
        final voirBudget = s.peut('voirBudget');
        final tous = s.chantiersVisibles(Depot.instance.lister('chantiers'))..sort((a, b) => '${a['nom']}'.compareTo('${b['nom']}'));
        final liste = tous.where((c) => (_filtre.isEmpty || c['statut'] == _filtre) &&
            (_recherche.isEmpty || '${c['nom']} ${c['ville']} ${c['client']}'.toLowerCase().contains(_recherche))).toList();
        return PageBtp(
          titre: 'Chantiers',
          sousTitre: '${tous.length} chantier(s)',
          boutonFlottant: s.peut('creerChantier')
              ? FloatingActionButton.extended(onPressed: () => creerChantier(context), icon: const Icon(Icons.add_rounded), label: const Text('Nouveau chantier'))
              : null,
          enfants: [
            BarreRecherche(indice: 'Rechercher un chantier, une ville, un client', onChanged: (t) => setState(() => _recherche = t.trim().toLowerCase())),
            const SizedBox(height: 12),
            Filtres(
              actif: _filtre,
              onChoix: (k) => setState(() => _filtre = k),
              options: {
                '': ('Tous', tous.length),
                for (final e in statutsChantier.entries) e.key: (e.value.texte, tous.where((c) => c['statut'] == e.key).length),
              },
            ),
            const SizedBox(height: 16),
            if (liste.isEmpty)
              EtatVide(icone: Icons.apartment_rounded, titre: 'Aucun chantier',
                  texte: _filtre.isNotEmpty || _recherche.isNotEmpty ? 'Aucun chantier ne correspond.' : 'Aucun chantier visible pour votre compte.')
            else
              Grille(largeurMin: 340, enfants: [
                for (final (i, c) in liste.indexed) Apparition(index: i, child: CarteChantier(chantier: c, voirBudget: voirBudget)),
              ]),
          ],
        );
      },
    );
  }
}

/// Carte d'un chantier : statut, avancement en anneau, budget consommé, fin prévue
class CarteChantier extends StatelessWidget {
  const CarteChantier({super.key, required this.chantier, required this.voirBudget, this.lien});
  final Map<String, dynamic> chantier;
  final bool voirBudget;
  final String? lien;

  @override
  Widget build(BuildContext context) {
    final c = chantier;
    final budget = voirBudget ? resumeBudget(c['id'] as String) : null;
    final n = budget == null ? null : niveauBudget(budget.pct);
    final av = num0(c['avancement']);
    return Carte(
      onTap: () => context.go(lien ?? '/chantiers/${c['id']}'),
      child: Row(children: [
        AnneauProgression(pourcent: av, taille: 68),
        const SizedBox(width: 16),
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            Expanded(child: Text('${c['nom']}', maxLines: 2, overflow: TextOverflow.ellipsis, style: context.t.titleSmall?.copyWith(fontWeight: FontWeight.w700))),
            const SizedBox(width: 6),
            pastilleStatut(statutsChantier, c['statut'] as String?),
          ]),
          const SizedBox(height: 4),
          Row(children: [
            Icon(Icons.place_outlined, size: 14, color: context.c.texteDoux),
            const SizedBox(width: 3),
            Expanded(child: Text('${c['ville'] ?? ''} · ${c['client'] ?? ''}', maxLines: 1, overflow: TextOverflow.ellipsis, style: context.t.bodySmall)),
          ]),
          const SizedBox(height: 10),
          Wrap(spacing: 14, runSpacing: 6, children: [
            if (budget != null) _Mini('Budget', '${budget.pct} %', n!.ton.texte(context)),
            _Mini('Fin prévue', dateFr(c['dateFinPrevue']), null),
          ]),
        ])),
      ]),
    );
  }
}

class _Mini extends StatelessWidget {
  const _Mini(this.libelle, this.valeur, this.couleur);
  final String libelle, valeur;
  final Color? couleur;

  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(libelle, style: context.t.bodySmall?.copyWith(fontSize: 11)),
        Text(valeur, style: context.t.labelLarge?.copyWith(color: couleur, fontWeight: FontWeight.w700)),
      ]);
}

Future<void> creerChantier(BuildContext context) async {
  final s = Session.instance;
  final voirMarges = s.peut('voirMarges');
  final v = await demanderFormulaire(context, titre: 'Nouveau chantier', ok: 'Créer le chantier', icone: Icons.add_business_outlined, champs: [
    const ChampTexte('nom', 'Nom du chantier', max: 120, indice: 'Ex. Villa R+1 — Kribi'),
    const ChampDouble(ChampTexte('client', 'Client', max: 120), ChampTexte('ville', 'Ville', max: 60)),
    ChampDouble(ChampDate('dateDebut', 'Début', initial: aujourdhui()), const ChampDate('dateFinPrevue', 'Fin prévue')),
    if (voirMarges) ...[
      const ChampInfo('Données confidentielles : enregistrées à part, visibles uniquement par la direction générale, la DAF et la comptabilité.', sensible: true),
      const ChampDouble(ChampNombre('montantMarche', 'Montant du marché', requis: false, suffixe: 'FCFA'),
          ChampNombre('margePrevuePct', 'Marge prévue', requis: false, max: 100, decimal: true, suffixe: '%')),
    ],
    const ChampCase('etapesTypes', 'Créer les étapes types de construction', initial: true,
        detail: 'Installation, terrassement, fondations, gros œuvre, toiture, second œuvre, finitions — modifiables ensuite. L\'avancement sera calculé à partir des étapes.'),
  ], valider: (v) => '${v['dateFinPrevue']}'.compareTo('${v['dateDebut']}') < 0 ? 'La date de fin doit être après la date de début.' : '');
  if (v == null) return;
  final d = Depot.instance;
  final chantier = await d.enregistrer('chantiers', {
    'nom': v['nom'], 'client': v['client'], 'ville': v['ville'], 'dateDebut': v['dateDebut'], 'dateFinPrevue': v['dateFinPrevue'],
    'statut': 'preparation', 'avancement': 0,
  }, 'Chantier créé : ${v['nom']}');
  if (voirMarges && (v['montantMarche'] != null || v['margePrevuePct'] != null)) {
    await d.enregistrer('marges', {'id': chantier['id'], 'chantierId': chantier['id'], 'montantMarche': v['montantMarche'] ?? 0, 'margePrevuePct': v['margePrevuePct'] ?? 0},
        'Marge enregistrée pour ${v['nom']}');
  }
  if (v['etapesTypes'] == true) await creerEtapesTypes(chantier);
  if (!context.mounted) return;
  message(context, 'Chantier « ${chantier['nom']} » créé', succes: true);
  context.go('/chantiers/${chantier['id']}?onglet=${v['etapesTypes'] == true ? 'etapes' : 'infos'}');
}
