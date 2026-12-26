/// Profil de l'entreprise (js/views/entreprise.js) — réservé au compte de maintenance (droit gererEntreprise) :
/// raison sociale, sigle, slogan, coordonnées, NIU, RCCM (en tête des documents), logo (contrôlé par le cœur C,
/// réduit à 512 px, transparence gardée), couleur principale. Aperçu en direct avant d'enregistrer.
library;

import 'package:file_picker/file_picker.dart';
import 'package:material_ui/material_ui.dart';

import '../../../app.dart' show Apparence;
import '../../../donnees/depot.dart';
import '../../../outils/images.dart';
import '../../../outils/pdf.dart';
import '../../../services/session.dart';
import '../../composants/animations.dart';
import '../../composants/elements.dart';
import '../../composants/page.dart';
import '../../theme.dart';

/// Valeurs d'origine (ENTREPRISE_DEFAUT du web)
const entrepriseDefaut = {
  'id': 'entreprise', 'raisonSociale': 'Entreprise BTP Démo', 'sigle': 'BTP Démo', 'slogan': 'Construire avec rigueur', 'adresse': 'B.P. 0000',
  'ville': 'Douala, Cameroun', 'telephone': '+237 6XX XX XX XX', 'email': 'contact@exemple.cm', 'niu': '', 'rccm': '', 'couleur': '#e8590c', 'logo': '',
};

/// Couleurs proposées (toutes lisibles avec un texte blanc)
const couleursEntreprise = ['#e8590c', '#c92a2a', '#a61e4d', '#5f3dc4', '#1864ab', '#0b7285', '#2b8a3e', '#5c940d', '#343a40'];

Color couleurDe(String hex) => Color(0xFF000000 | (int.tryParse(hex.replaceAll('#', ''), radix: 16) ?? 0xe8590c));

class EcranProfilEntreprise extends StatefulWidget {
  const EcranProfilEntreprise({super.key});
  @override
  State<EcranProfilEntreprise> createState() => _EcranEntrepriseState();
}

class _EcranEntrepriseState extends State<EcranProfilEntreprise> {
  final _cle = GlobalKey<FormState>();
  late final Map<String, dynamic> _e = {...entrepriseDefaut, ...profilEntreprise()};
  late final _champs = {
    for (final k in ['raisonSociale', 'sigle', 'slogan', 'adresse', 'ville', 'telephone', 'email', 'niu', 'rccm']) k: TextEditingController(text: '${_e[k] ?? ''}'),
  };
  late String _couleur = '${_e['couleur']}';
  late String _logo = estImageSure(_e['logo']) ? '${_e['logo']}' : '';
  bool _modifie = false;

  @override
  void dispose() {
    for (final c in _champs.values) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _choisirLogo() async {
    final f = await FilePicker.pickFiles(dialogTitle: 'Choisir un logo', type: FileType.custom, allowedExtensions: const ['png', 'jpg', 'jpeg', 'webp']);
    if (f.isEmpty) return;
    try {
      final l = await reduireLogo(await f.first.xFile.readAsBytes(), f.first.name);
      setState(() { _logo = l; _modifie = true; });
    } catch (e) {
      if (mounted) message(context, '$e', erreur: true);
    }
  }

  Future<void> _enregistrer() async {
    if (!_cle.currentState!.validate()) return;
    final email = _champs['email']!.text.trim();
    await Depot.instance.enregistrer('parametres', {
      ...?Depot.instance.obtenir('parametres', 'entreprise'),
      'id': 'entreprise',
      for (final e in _champs.entries) e.key: e.value.text.trim(),
      'email': email,
      'couleur': _couleur,
      'logo': _logo,
    }, 'Profil de l\'entreprise mis à jour');
    Apparence.instance.actualiser();
    setState(() => _modifie = false);
    if (mounted) message(context, 'Profil de l\'entreprise enregistré', succes: true);
  }

  Future<void> _retablir() async {
    if (!await confirmer(context, 'Valeurs d\'origine', 'Remettre le nom, le logo et la couleur d\'origine ?', oui: 'Rétablir')) return;
    await Depot.instance.enregistrer('parametres', {...entrepriseDefaut}, 'Profil d\'origine rétabli');
    Apparence.instance.actualiser();
    setState(() {
      for (final e in _champs.entries) {
        e.value.text = '${entrepriseDefaut[e.key] ?? ''}';
      }
      _couleur = '${entrepriseDefaut['couleur']}';
      _logo = '';
      _modifie = false;
    });
    if (mounted) message(context, 'Profil d\'origine rétabli', succes: true);
  }

  Widget _champ(String cle, String libelle, {bool requis = false, int max = 100, TextInputType? clavier, String? Function(String)? valider}) => TextFormField(
        controller: _champs[cle],
        maxLength: max,
        keyboardType: clavier,
        decoration: InputDecoration(labelText: libelle, counterText: ''),
        onChanged: (_) => setState(() => _modifie = true),
        validator: (v) {
          final t = (v ?? '').trim();
          if (requis && t.isEmpty) return 'Obligatoire';
          return valider?.call(t);
        },
      );

  Widget _paire(Widget a, Widget b) => context.large
      ? Row(crossAxisAlignment: CrossAxisAlignment.start, children: [Expanded(child: a), const SizedBox(width: 14), Expanded(child: b)])
      : Column(children: [a, const SizedBox(height: 12), b]);

  @override
  Widget build(BuildContext context) {
    if (!Session.instance.peut('gererEntreprise')) {
      return const PageBtp(titre: 'Entreprise', enfants: [EtatVide(icone: Icons.lock_outline_rounded, titre: 'Réservé au compte de maintenance')]);
    }
    final formulaire = Form(
      key: _cle,
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Apparition(child: Carte(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          const TitreSection('Identité de l\'entreprise', sousTitre: 'Affichée dans le menu, à la connexion et en tête des documents'),
          const SizedBox(height: 12),
          _champ('raisonSociale', 'Raison sociale', requis: true),
          const SizedBox(height: 12),
          _paire(_champ('sigle', 'Sigle (nom court)', requis: true, max: 24), _champ('slogan', 'Slogan', max: 80)),
          const SizedBox(height: 12),
          _paire(_champ('adresse', 'Adresse / B.P.'), _champ('ville', 'Ville, pays', max: 60)),
          const SizedBox(height: 12),
          _paire(
            _champ('telephone', 'Téléphone', max: 30, clavier: TextInputType.phone),
            _champ('email', 'E-mail', max: 80, clavier: TextInputType.emailAddress,
                valider: (t) => t.isEmpty || RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$').hasMatch(t) ? null : 'Adresse e-mail invalide'),
          ),
          const SizedBox(height: 12),
          _paire(_champ('niu', 'N° contribuable (NIU)', max: 30), _champ('rccm', 'RCCM', max: 40)),
        ]))),
        const SizedBox(height: 16),
        Apparition(index: 1, child: Carte(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          const TitreSection('Logo', sousTitre: 'PNG à fond transparent conseillé, carré de préférence'),
          const SizedBox(height: 12),
          Row(children: [
            AnimatedSwitcher(duration: Mouvement.normal, child: _Logo(key: ValueKey(_logo.length), logo: _logo, sigle: _champs['sigle']!.text, couleur: couleurDe(_couleur), taille: 72)),
            const SizedBox(width: 16),
            Expanded(child: Wrap(spacing: 8, runSpacing: 8, children: [
              OutlinedButton.icon(onPressed: _choisirLogo, icon: const Icon(Icons.upload_rounded), label: const Text('Choisir un logo')),
              if (_logo.isNotEmpty)
                TextButton.icon(onPressed: () => setState(() { _logo = ''; _modifie = true; }), icon: const Icon(Icons.delete_outline_rounded), label: const Text('Retirer')),
            ])),
          ]),
        ]))),
        const SizedBox(height: 16),
        Apparition(index: 2, child: Carte(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          const TitreSection('Couleur principale', sousTitre: 'Boutons, onglets actifs et en-têtes des documents'),
          const SizedBox(height: 14),
          Wrap(spacing: 12, runSpacing: 12, children: [
            for (final c in couleursEntreprise)
              Pression(
                onTap: () => setState(() { _couleur = c; _modifie = true; }),
                child: AnimatedContainer(
                  duration: Mouvement.normal,
                  curve: Mouvement.ressort,
                  width: 44, height: 44,
                  decoration: BoxDecoration(
                    color: couleurDe(c),
                    shape: BoxShape.circle,
                    border: Border.all(color: c == _couleur ? context.c.texte : Colors.transparent, width: 3),
                    boxShadow: [if (c == _couleur) BoxShadow(color: couleurDe(c).withValues(alpha: .5), blurRadius: 10)],
                  ),
                  child: AnimatedScale(scale: c == _couleur ? 1 : 0, duration: Mouvement.rapide, child: const Icon(Icons.check_rounded, color: Colors.white)),
                ),
              ),
          ]),
        ]))),
        const SizedBox(height: 20),
        Wrap(spacing: 12, runSpacing: 8, children: [
          FilledButton.icon(onPressed: _modifie ? _enregistrer : null, icon: const Icon(Icons.save_rounded), label: const Text('Enregistrer le profil')),
          TextButton(onPressed: _retablir, child: const Text('Revenir aux valeurs d\'origine')),
        ]),
      ]),
    );
    final apercu = _Apercu(
      sigle: _champs['sigle']!.text,
      raison: _champs['raisonSociale']!.text,
      coordonnees: [_champs['adresse']!.text, _champs['ville']!.text, _champs['telephone']!.text].where((t) => t.trim().isNotEmpty).join(' · '),
      couleur: couleurDe(_couleur),
      logo: _logo,
    );
    return PageBtp(
      titre: 'Entreprise',
      sousTitre: 'Profil affiché sur l\'application et les documents',
      corps: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 1180),
            child: context.large
                ? Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Expanded(flex: 3, child: formulaire),
                    const SizedBox(width: 20),
                    Expanded(flex: 2, child: apercu),
                  ])
                : Column(children: [apercu, const SizedBox(height: 16), formulaire]),
          ),
        ),
      ),
    );
  }
}

class _Logo extends StatelessWidget {
  const _Logo({super.key, required this.logo, required this.sigle, required this.couleur, required this.taille});
  final String logo, sigle;
  final Color couleur;
  final double taille;

  @override
  Widget build(BuildContext context) {
    if (logo.isNotEmpty) return ImageDonnees(logo, largeur: taille, hauteur: taille, fit: BoxFit.contain, rayon: taille * .2);
    final lettres = sigle.replaceAll(RegExp(r'[^A-Za-zÀ-ÿ0-9 ]'), '').split(' ').where((m) => m.isNotEmpty).take(2).map((m) => m[0]).join().toUpperCase();
    return Container(
      width: taille, height: taille,
      alignment: Alignment.center,
      decoration: BoxDecoration(color: couleur, borderRadius: BorderRadius.circular(taille * .22)),
      child: Text(lettres.isEmpty ? 'BT' : lettres, style: TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: taille * .4)),
    );
  }
}

/// Aperçu en direct : barre de l'application + en-tête d'un rapport
class _Apercu extends StatelessWidget {
  const _Apercu({required this.sigle, required this.raison, required this.coordonnees, required this.couleur, required this.logo});
  final String sigle, raison, coordonnees, logo;
  final Color couleur;

  @override
  Widget build(BuildContext context) {
    return Apparition(
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Text('Aperçu', style: context.t.titleMedium),
        const SizedBox(height: 10),
        ClipRRect(
          borderRadius: BorderRadius.circular(Mesures.rayon),
          child: Container(
            decoration: BoxDecoration(color: context.c.surface, border: Border.all(color: context.c.filet), borderRadius: BorderRadius.circular(Mesures.rayon)),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Container(
                padding: const EdgeInsets.all(14),
                decoration: const BoxDecoration(gradient: LinearGradient(colors: [Marque.encreClaire, Marque.encre])),
                child: Row(children: [
                  _Logo(logo: logo, sigle: sigle, couleur: couleur, taille: 36),
                  const SizedBox(width: 10),
                  Expanded(child: Text(sigle, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 16))),
                ]),
              ),
              AnimatedContainer(duration: Mouvement.normal, height: 4, color: couleur),
              Padding(
                padding: const EdgeInsets.all(16),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text('RAPPORT JOURNALIER', style: context.t.labelSmall?.copyWith(letterSpacing: 1.4, color: context.c.texteDoux)),
                  const SizedBox(height: 4),
                  Text(raison, style: context.t.titleLarge?.copyWith(fontWeight: FontWeight.w800)),
                  if (coordonnees.isNotEmpty) Text(coordonnees, style: context.t.bodySmall),
                  const SizedBox(height: 14),
                  AnimatedContainer(
                    duration: Mouvement.normal,
                    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                    decoration: BoxDecoration(color: couleur, borderRadius: BorderRadius.circular(12)),
                    child: const Text('Bouton principal', style: TextStyle(color: Colors.white, fontWeight: FontWeight.w700)),
                  ),
                ]),
              ),
            ]),
          ),
        ),
        const SizedBox(height: 8),
        Text('Le logo et la couleur apparaissent dans le menu, sur l\'écran de connexion et en tête des rapports, factures et bons imprimés.',
            style: context.t.bodySmall),
      ]),
    );
  }
}
