/// « Mon compte » (js/views/parametres.js) : profil, mot de passe, connexion rapide sur CET appareil
/// (PIN, empreinte / visage / Windows Hello, code de l'application), double authentification,
/// synchronisation, thème, déconnexion (simple = verrouillage si méthode rapide, complète = données retirées).
library;

import 'package:flutter_svg/flutter_svg.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../../config.dart';
import '../../../donnees/depot.dart';
import '../../../donnees/droits.g.dart';
import '../../../outils/format.dart';
import '../../../securite/coffre.dart';
import '../../../securite/deverrouillage.dart';
import '../../../services/serveur.dart';
import '../../../services/session.dart';
import '../../../app.dart' show Apparence;
import '../../composants/animations.dart';
import '../../composants/elements.dart';
import '../../composants/saisie.dart';
import '../../composants/page.dart';
import '../../coquille/menu.dart';
import '../../theme.dart';

class EcranParametres extends StatefulWidget {
  const EcranParametres({super.key});
  @override
  State<EcranParametres> createState() => _EcranParametresState();
}

class _EcranParametresState extends State<EcranParametres> {
  MethodeRapide _active = MethodeRapide.mdp;
  MethodeRapide _choix = MethodeRapide.mdp;
  bool _biometrie = false;

  Session get _s => Session.instance;
  Deverrouillage get _dv => _s.deverrouillage;

  @override
  void initState() {
    super.initState();
    _charger();
  }

  Future<void> _charger() async {
    final m = await _dv.methodeActive(_s.utilisateur);
    final b = await _dv.biometrieDisponible();
    if (mounted) setState(() { _active = m; _choix = m; _biometrie = b; });
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: Listenable.merge([_s, ServeurBtp.instance, Depot.instance, Apparence.instance]),
      builder: (context, _) {
        final u = _s.utilisateur;
        if (u == null) return const SizedBox.shrink();
        final large = context.large;
        final colonneD = Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Apparition(index: 1, child: _securite(context, u)),
          const SizedBox(height: 14),
          Apparition(index: 2, child: _rapide(context, u)),
          const SizedBox(height: 14),
          Apparition(index: 3, child: _synchro(context)),
          const SizedBox(height: 14),
          Apparition(index: 4, child: _affichage(context)),
          const SizedBox(height: 14),
          Apparition(index: 5, child: _aPropos(context)),
        ]);
        return PageBtp(
          titre: 'Mon compte',
          enfants: [
            Apparition(child: _profil(context, u)),
            const SizedBox(height: 16),
            if (large)
              Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Expanded(flex: 2, child: Apparition(index: 1, child: _ecrans(context))),
                const SizedBox(width: 16),
                Expanded(flex: 3, child: colonneD),
              ])
            else ...[colonneD, const SizedBox(height: 14), _ecrans(context)],
          ],
        );
      },
    );
  }

  /* ------------------------------ Profil ------------------------------ */

  Widget _profil(BuildContext context, Map<String, dynamic> u) {
    final poste = '${u['fonction'] ?? ''}'.isNotEmpty ? '${u['fonction']}' : roles[u['role']]?.libelle ?? '';
    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(Mesures.rayon + 4),
        gradient: const LinearGradient(colors: [Marque.encre, Marque.encreClaire], begin: Alignment.topLeft, end: Alignment.bottomRight),
      ),
      child: Wrap(spacing: 18, runSpacing: 16, crossAxisAlignment: WrapCrossAlignment.center, children: [
        Avatar(u['nom'] as String?, taille: 64),
        ConstrainedBox(constraints: const BoxConstraints(maxWidth: 520), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('${u['nom']}', style: context.t.headlineSmall?.copyWith(color: Colors.white, fontWeight: FontWeight.w800)),
          Text('$poste · ${_s.entreprise?.sigle ?? ''}', style: const TextStyle(color: Colors.white70)),
          const SizedBox(height: 4),
          Text('Code entreprise : ${_s.entreprise?.code ?? ''} · Identifiant : ${u['identifiant'] ?? ''}', style: const TextStyle(color: Colors.white60, fontSize: 12.5)),
          if (u['role'] == 'concepteur')
            const Padding(padding: EdgeInsets.only(top: 4), child: Text('Double authentification activée · déconnexion après 10 min d\'inactivité', style: TextStyle(color: Colors.white60, fontSize: 12.5))),
        ])),
        Wrap(spacing: 8, runSpacing: 8, children: [
          FilledButton.tonalIcon(onPressed: _changerMdp, icon: const Icon(Icons.key_rounded), label: const Text('Changer mon mot de passe')),
          FilledButton.icon(style: FilledButton.styleFrom(backgroundColor: Colors.white, foregroundColor: Marque.encre), onPressed: _deconnexion,
              icon: const Icon(Icons.logout_rounded), label: const Text('Se déconnecter')),
          if (_active != MethodeRapide.mdp)
            TextButton.icon(style: TextButton.styleFrom(foregroundColor: Colors.white), onPressed: _deconnexionComplete,
                icon: const Icon(Icons.lock_outline_rounded), label: const Text('Déconnexion complète')),
          TextButton.icon(style: TextButton.styleFrom(foregroundColor: Colors.white70), onPressed: _changerEntreprise,
              icon: const Icon(Icons.business_rounded), label: const Text('Changer d\'entreprise')),
        ]),
      ]),
    );
  }

  Widget _ecrans(BuildContext context) => Carte(
        padding: const EdgeInsets.fromLTRB(8, 14, 8, 8),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Padding(padding: const EdgeInsets.symmetric(horizontal: 10), child: Text('Écrans', style: context.t.titleMedium)),
          const SizedBox(height: 4),
          for (final m in entreesVisibles(_s).where((m) => m.chemin != 'parametres'))
            ListTile(
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(Mesures.rayonPetit)),
              leading: Icon(m.icone), title: Text(m.texte), trailing: const Icon(Icons.chevron_right_rounded),
              onTap: () => context.go('/${m.chemin}'),
            ),
        ]),
      );

  /* ------------------------------ Sécurité ------------------------------ */

  Widget _securite(BuildContext context, Map<String, dynamic> u) {
    final srv = ServeurBtp.instance;
    final obligatoire = Regles.rolesDoubleAuthObligatoire.contains(u['role']);
    final active = srv.doubleAuthActivee || obligatoire;
    return Carte(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      _Titre(Icons.shield_outlined, 'Sécurité du compte'),
      LigneInfo('Double authentification', '${active ? 'Activée' : 'Désactivée'}${obligatoire ? ' (obligatoire pour ce compte)' : ''}', icone: active ? Icons.verified_user_outlined : Icons.gpp_maybe_outlined),
      const SizedBox(height: 6),
      Text('En plus du mot de passe, un code à 6 chiffres affiché par une application de votre téléphone (Google Authenticator, Microsoft Authenticator…) est demandé à la connexion. Recommandé pour la direction et la comptabilité.',
          style: context.t.bodySmall),
      const SizedBox(height: 10),
      if (!obligatoire)
        !srv.estConnecte
            ? Text('Connexion au serveur nécessaire pour la modifier.', style: context.t.bodySmall?.copyWith(fontStyle: FontStyle.italic))
            : Align(alignment: Alignment.centerLeft, child: srv.doubleAuthActivee
                ? OutlinedButton.icon(onPressed: _desactiverMfa, icon: const Icon(Icons.lock_open_rounded), label: const Text('Désactiver'))
                : FilledButton.icon(onPressed: _activerMfa, icon: const Icon(Icons.shield_outlined), label: const Text('Activer la double authentification'))),
    ]));
  }

  Widget _rapide(BuildContext context, Map<String, dynamic> u) {
    if (!Deverrouillage.permise(u)) {
      return Carte(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        _Titre(Icons.key_rounded, 'Connexion rapide sur cet appareil'),
        Text('Compte technique : connexion uniquement avec le mot de passe et le code de double authentification.', style: context.t.bodySmall),
      ]));
    }
    final codeDispo = ServeurBtp.instance.doubleAuthActivee;
    return Carte(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      _Titre(Icons.key_rounded, 'Connexion rapide sur cet appareil'),
      Text('Après une connexion avec votre mot de passe, choisissez comment rouvrir l\'application sur CET appareil. Elle se verrouille après 30 minutes sans activité. '
          'Le mot de passe reste toujours possible et est redemandé au moins tous les 7 jours et après une déconnexion complète.', style: context.t.bodySmall),
      const SizedBox(height: 8),
      RadioGroup<MethodeRapide>(
        groupValue: _choix,
        onChanged: (v) => setState(() => _choix = v ?? _choix),
        child: Column(children: [
          for (final m in MethodeRapide.values)
            RadioListTile<MethodeRapide>(
              value: m,
              enabled: !(m == MethodeRapide.code && !codeDispo) && !(m == MethodeRapide.biometrie && !_biometrie),
              contentPadding: EdgeInsets.zero,
              secondary: Icon(switch (m) { MethodeRapide.mdp => Icons.password_rounded, MethodeRapide.pin => Icons.dialpad_rounded,
                MethodeRapide.biometrie => Icons.fingerprint_rounded, MethodeRapide.code => Icons.qr_code_2_rounded }),
              title: Text(libellesMethodes[m]!),
              subtitle: m == MethodeRapide.code && !codeDispo ? const Text('Activez d\'abord la double authentification')
                  : m == MethodeRapide.biometrie && !_biometrie ? const Text('Non disponible sur cet appareil')
                  : m == _active && m != MethodeRapide.mdp ? const Text('Active') : null,
            ),
        ]),
      ),
      const SizedBox(height: 6),
      Wrap(spacing: 8, runSpacing: 8, children: [
        BoutonAction(texte: 'Enregistrer mon choix', icone: Icons.check_rounded, onPressed: _enregistrerMethode),
        if (_active != MethodeRapide.mdp)
          OutlinedButton.icon(onPressed: () async { if (!await _s.verrouiller() && mounted) message(context, 'Verrouillage impossible : reconnectez-vous avec le mot de passe.'); },
              icon: const Icon(Icons.lock_outline_rounded), label: const Text('Verrouiller maintenant')),
      ]),
    ]));
  }

  Widget _synchro(BuildContext context) {
    final d = Depot.instance;
    final srv = ServeurBtp.instance;
    final dernier = srv.dernierContact(_s.entreprise?.code);
    return Carte(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      _Titre(Icons.sync_rounded, 'Synchronisation'),
      LigneInfo('Réseau', srv.estConnecte ? 'Connecté au serveur' : srv.joignable ? 'Serveur non connecté' : 'Hors ligne', icone: srv.estConnecte ? Icons.cloud_done_outlined : Icons.cloud_off_outlined),
      LigneInfo('Saisies en attente', '${d.enAttente}', icone: Icons.pending_actions_outlined),
      if (dernier != null) LigneInfo('Dernier contact', ilYa(dernier), icone: Icons.schedule_rounded),
      const SizedBox(height: 8),
      Align(alignment: Alignment.centerLeft, child: BoutonAction(texte: 'Synchroniser maintenant', icone: Icons.sync_rounded, secondaire: true, onPressed: () async {
        if (!srv.estConnecte) { message(context, 'Pas de connexion au serveur : envoi impossible pour le moment'); return; }
        await d.synchroniser();
        if (mounted) message(context, 'Synchronisation terminée', succes: true);
      })),
      const SizedBox(height: 6),
      Text('Toutes les saisies sont d\'abord gardées (chiffrées) sur cet appareil, puis envoyées dès que le réseau revient.', style: context.t.bodySmall),
    ]));
  }

  Widget _affichage(BuildContext context) {
    final theme = Reglages.instance.lire<String>('theme') ?? 'auto';
    return Carte(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      _Titre(Icons.palette_outlined, 'Affichage'),
      SegmentedButton<String>(
        segments: const [
          ButtonSegment(value: 'auto', label: Text('Automatique'), icon: Icon(Icons.brightness_auto_outlined)),
          ButtonSegment(value: 'clair', label: Text('Clair'), icon: Icon(Icons.light_mode_outlined)),
          ButtonSegment(value: 'sombre', label: Text('Sombre'), icon: Icon(Icons.dark_mode_outlined)),
        ],
        selected: {theme},
        onSelectionChanged: (x) {
          Reglages.instance.ecrire('theme', x.first);
          Apparence.instance.actualiser();
        },
      ),
      const SizedBox(height: 8),
      Text('Automatique : suit le réglage de l\'appareil. Le thème sombre économise la batterie.', style: context.t.bodySmall),
    ]));
  }

  Widget _aPropos(BuildContext context) => Carte(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        _Titre(Icons.info_outline_rounded, 'À propos'),
        Text('Build Tracking Pro · version $versionApp', style: context.t.bodyMedium),
        const SizedBox(height: 4),
        Text('Les données sont gardées sur le serveur et, chiffrées par le cœur de sécurité de l\'application (AES-256-GCM, clé protégée par le système), '
            'sur cet appareil pour le travail hors ligne. Les captures d\'écran sont bloquées.', style: context.t.bodySmall),
      ]));

  /* ------------------------------ Actions ------------------------------ */

  Future<String?> _demanderMdp(String titre) async {
    final ctrl = TextEditingController();
    String? erreur;
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => StatefulBuilder(builder: (c, maj) => AlertDialog(
        title: Text(titre),
        content: SizedBox(width: 380, child: Column(mainAxisSize: MainAxisSize.min, children: [
          ChampMotDePasse(controleur: ctrl, libelle: 'Votre mot de passe actuel', autofocus: true, onSubmitted: (_) {
            if (_s.verifierMotDePasse(ctrl.text)) { Navigator.pop(c, true); } else { maj(() => erreur = 'Mot de passe incorrect.'); }
          }),
          if (erreur != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text(erreur!, style: TextStyle(color: context.c.critique))),
        ])),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Annuler')),
          FilledButton(onPressed: () {
            if (_s.verifierMotDePasse(ctrl.text)) { Navigator.pop(c, true); } else { maj(() => erreur = 'Mot de passe incorrect.'); }
          }, child: const Text('Continuer')),
        ],
      )),
    );
    final v = ctrl.text;
    ctrl.clear();
    return ok == true ? v : null;
  }

  Future<void> _enregistrerMethode() async {
    final u = _s.utilisateur!;
    final id = u['id'] as String;
    if (_choix == _active && _choix != MethodeRapide.pin) { message(context, 'Aucun changement'); return; }
    if (_choix == MethodeRapide.mdp) {
      await _dv.revenirAuMotDePasse(id);
      if (mounted) message(context, 'Connexion rapide désactivée : le mot de passe sera demandé.');
      return _charger();
    }
    if (await _demanderMdp(_choix == MethodeRapide.pin ? 'Choisir un code PIN' : 'Confirmer votre identité') == null || !mounted) return;
    try {
      switch (_choix) {
        case MethodeRapide.pin:
          final pin = await _choisirPin();
          if (pin == null) return;
          await _dv.activerPin(id, pin);
          if (mounted) message(context, 'Code PIN activé sur cet appareil', succes: true);
        case MethodeRapide.biometrie:
          await _dv.activerBiometrie(id);
          if (mounted) message(context, 'Empreinte / visage / Windows Hello activé sur cet appareil', succes: true);
        case MethodeRapide.code:
          await _dv.activerCode(id);
          if (mounted) message(context, 'Code de l\'application d\'authentification activé pour rouvrir l\'application', succes: true);
        case MethodeRapide.mdp:
          break;
      }
    } on ErreurDeverrouillage catch (e) {
      if (mounted) message(context, e.message, erreur: true);
    }
    await _charger();
  }

  /// Saisie du PIN deux fois sur le pavé numérique animé
  Future<String?> _choisirPin() async {
    String? premier;
    String? erreur;
    return showDialog<String>(
      context: context,
      builder: (c) => StatefulBuilder(builder: (c, maj) => Dialog(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 380),
          child: Padding(
            padding: const EdgeInsets.all(22),
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              Text(premier == null ? 'Nouveau code PIN' : 'Confirmez le code PIN', style: context.t.titleLarge),
              const SizedBox(height: 6),
              Text(premier == null ? '4 à 6 chiffres. Évitez 0000, 1234, votre année de naissance…' : 'Saisissez-le une seconde fois.', textAlign: TextAlign.center, style: context.t.bodySmall),
              if (erreur != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text(erreur!, textAlign: TextAlign.center, style: TextStyle(color: context.c.critique))),
              const SizedBox(height: 14),
              ClavierPin(
                key: ValueKey(premier == null),
                onValider: (pin) async {
                  if (premier == null) {
                    final probleme = Session.instance.deverrouillage.problemePin(pin);
                    if (probleme.isNotEmpty) { maj(() => erreur = probleme); return; }
                    maj(() { premier = pin; erreur = null; });
                  } else if (pin != premier) {
                    maj(() { premier = null; erreur = 'Les deux codes PIN ne sont pas identiques. Recommencez.'; });
                  } else {
                    Navigator.pop(c, pin);
                  }
                },
              ),
              TextButton(onPressed: () => Navigator.pop(c), child: const Text('Annuler')),
            ]),
          ),
        ),
      )),
    );
  }

  Future<void> _changerMdp() async {
    final ancien = TextEditingController(), n1 = TextEditingController(), n2 = TextEditingController();
    String? erreur;
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => StatefulBuilder(builder: (c, maj) {
        Future<void> valider() async {
          if (n1.text != n2.text) { maj(() => erreur = 'Les deux nouveaux mots de passe ne sont pas identiques.'); return; }
          try {
            await _s.changerMotDePasse(ancien.text, n1.text);
            if (c.mounted) Navigator.pop(c, true);
          } catch (e) {
            maj(() => erreur = e is ErreurSession ? e.message : messageErreur(e));
          }
        }
        return AlertDialog(
          title: const Text('Changer mon mot de passe'),
          content: SizedBox(width: 420, child: Column(mainAxisSize: MainAxisSize.min, children: [
            ChampMotDePasse(controleur: ancien, libelle: 'Mot de passe actuel', autofocus: true),
            const SizedBox(height: 12),
            ChampMotDePasse(controleur: n1, libelle: 'Nouveau mot de passe', jauge: true, nouveau: true),
            const SizedBox(height: 12),
            ChampMotDePasse(controleur: n2, libelle: 'Confirmer le nouveau mot de passe', nouveau: true, onSubmitted: (_) => valider()),
            const SizedBox(height: 8),
            Text('Au moins 10 caractères, avec majuscules, minuscules, chiffres et un symbole.', style: context.t.bodySmall),
            if (erreur != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text(erreur!, style: TextStyle(color: context.c.critique))),
          ])),
          actions: [
            TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Annuler')),
            BoutonAction(texte: 'Enregistrer', onPressed: valider),
          ],
        );
      }),
    );
    for (final t in [ancien, n1, n2]) { t.clear(); }
    if (ok == true && mounted) message(context, 'Mot de passe modifié', succes: true);
  }

  Future<void> _activerMfa() async {
    ({String id, String qrSvg, String secret}) cfg;
    try {
      cfg = await ServeurBtp.instance.preparerDoubleAuth();
    } catch (e) {
      if (mounted) message(context, messageErreur(e), erreur: true);
      return;
    }
    if (!mounted) return;
    String? erreur;
    var secousse = 0;
    final cle = GlobalKey<CodeSixChiffresState>();
    final ok = await showDialog<bool>(
      context: context,
      barrierDismissible: false,
      builder: (c) => StatefulBuilder(builder: (c, maj) => AlertDialog(
        title: const Text('Activer la double authentification'),
        content: SizedBox(width: 400, child: SingleChildScrollView(child: Column(mainAxisSize: MainAxisSize.min, children: [
          Text('Scannez ce QR code avec Google Authenticator, Microsoft Authenticator ou une application équivalente, puis saisissez le code affiché.', style: context.t.bodySmall),
          const SizedBox(height: 12),
          Container(padding: const EdgeInsets.all(10), decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(14)),
              child: SvgPicture.string(cfg.qrSvg, width: 176, height: 176)),
          const SizedBox(height: 8),
          SelectableText(cfg.secret.replaceAllMapped(RegExp(r'.{4}'), (m) => '${m[0]} ').trim(),
              textAlign: TextAlign.center, style: const TextStyle(fontFamily: 'monospace', fontWeight: FontWeight.w700, letterSpacing: 1)),
          const SizedBox(height: 14),
          Secousse(declencheur: secousse, child: CodeSixChiffres(key: cle, onComplet: (code) async {
            try {
              await ServeurBtp.instance.verifierCode(cfg.id, code);
              if (c.mounted) Navigator.pop(c, true);
            } catch (e) {
              maj(() { erreur = messageErreur(e); secousse++; });
              cle.currentState?.vider();
            }
          })),
          if (erreur != null) Padding(padding: const EdgeInsets.only(top: 8), child: Text(erreur!, style: TextStyle(color: context.c.critique))),
        ]))),
        actions: [TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Annuler'))],
      )),
    );
    if (ok == true && mounted) message(context, 'Double authentification activée', succes: true);
    await _charger();
  }

  Future<void> _desactiverMfa() async {
    if (!await confirmer(context, 'Désactiver la double authentification ?', 'Votre mot de passe suffira de nouveau pour vous connecter.', oui: 'Désactiver', danger: true)) return;
    try {
      await ServeurBtp.instance.desactiverDoubleAuth();
      if (_active == MethodeRapide.code) await _dv.revenirAuMotDePasse(_s.utilisateur!['id'] as String);
      if (mounted) message(context, 'Double authentification désactivée');
    } catch (e) {
      if (mounted) message(context, messageErreur(e), erreur: true);
    }
    await _charger();
  }

  Future<void> _deconnexion() async {
    if (_active != MethodeRapide.mdp && await _s.verrouiller()) return;
    await _deconnexionComplete();
  }

  Future<void> _deconnexionComplete() async {
    final attente = Depot.instance.enAttente;
    if (attente > 0 && !await confirmer(context, 'Saisies non envoyées',
        '$attente saisie(s) ne sont pas encore envoyées au serveur. Elles resteront sur cet appareil (chiffrées) jusqu\'à la prochaine connexion. Se déconnecter quand même ?',
        oui: 'Se déconnecter')) {
      return;
    }
    final efface = await _s.deconnexionComplete();
    if (efface) _s.avis = 'Déconnecté. Les données ont été retirées de cet appareil (elles restent sur le serveur).';
  }

  Future<void> _changerEntreprise() async {
    if (!await confirmer(context, 'Changer d\'entreprise ?', 'Se déconnecter et saisir le code d\'une autre entreprise ? Les données de chaque entreprise restent séparées et chiffrées sur cet appareil.',
        oui: 'Changer d\'entreprise')) {
      return;
    }
    await _s.changerEntreprise();
  }
}

class _Titre extends StatelessWidget {
  const _Titre(this.icone, this.texte);
  final IconData icone;
  final String texte;
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: 10),
        child: Row(children: [Icon(icone, size: 20, color: Theme.of(context).colorScheme.primary), const SizedBox(width: 8), Text(texte, style: context.t.titleMedium)]),
      );
}
