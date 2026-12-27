/// Écrans avant l'entrée dans l'application : code entreprise, connexion, verrouillage (PIN, empreinte,
/// code), double authentification (avec première configuration), mot de passe temporaire à changer.
library;

import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';
import 'package:flutter_svg/flutter_svg.dart';

import '../../../config.dart';
import '../../../outils/diagnostic.dart';
import '../../../securite/deverrouillage.dart';
import '../../../services/serveur.dart';
import '../../../services/session.dart';
import '../../composants/animations.dart';
import '../../composants/elements.dart';
import '../../composants/logo.dart';
import '../../composants/saisie.dart';
import '../../theme.dart';
import 'fond.dart';

/// Bandeau d'erreur animé sous un formulaire
class _Erreur extends StatelessWidget {
  const _Erreur(this.texte);
  final String? texte;

  @override
  Widget build(BuildContext context) {
    return AnimatedSize(
      duration: Mouvement.normal,
      curve: Mouvement.entree,
      child: texte == null
          ? const SizedBox(width: double.infinity)
          : Container(
              width: double.infinity,
              margin: const EdgeInsets.only(bottom: 14),
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(color: context.c.critiqueFond, borderRadius: BorderRadius.circular(12)),
              child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Icon(Icons.error_outline_rounded, color: context.c.critique, size: 20),
                const SizedBox(width: 10),
                Expanded(child: Text(texte!, style: TextStyle(color: context.c.critique, fontWeight: FontWeight.w600))),
              ]),
            ),
    );
  }
}

class _Info extends StatelessWidget {
  const _Info(this.texte);
  final String? texte;

  @override
  Widget build(BuildContext context) {
    if (texte == null) return const SizedBox.shrink();
    return Container(
      margin: const EdgeInsets.only(bottom: 14),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(color: context.c.infoFond, borderRadius: BorderRadius.circular(12)),
      child: Row(children: [
        Icon(Icons.info_outline_rounded, color: context.c.info, size: 20),
        const SizedBox(width: 10),
        Expanded(child: Text(texte!, style: TextStyle(color: context.c.info))),
      ]),
    );
  }
}

/* ================================ Démarrage ================================ */

class EcranDemarrage extends StatelessWidget {
  const EcranDemarrage({super.key, this.erreur});
  final String? erreur;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Marque.encre,
      body: Center(
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          const LogoBtp(taille: 120),
          const SizedBox(height: 26),
          Apparition(index: 6, child: Text('Build Tracking Pro', style: context.t.headlineSmall?.copyWith(color: Colors.white, fontWeight: FontWeight.w800))),
          const SizedBox(height: 8),
          if (erreur == null)
            const Apparition(index: 8, child: Text('Vérification du cœur de sécurité…', style: TextStyle(color: Colors.white60)))
          else
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 32),
              child: Text(erreur!, textAlign: TextAlign.center, style: const TextStyle(color: Color(0xFFFFA8A8))),
            ),
        ]),
      ),
    );
  }
}

/* ================================ Code entreprise ================================ */

class EcranEntreprise extends StatefulWidget {
  const EcranEntreprise({super.key});

  @override
  State<EcranEntreprise> createState() => _EcranEntrepriseState();
}

class _EcranEntrepriseState extends State<EcranEntreprise> {
  final _code = TextEditingController();
  String? _erreur;
  int _secousse = 0;

  Future<void> _valider([String? code]) async {
    setState(() => _erreur = null);
    try {
      await Session.instance.choisirEntreprise(code ?? _code.text);
    } on ErreurSession catch (e) {
      setState(() { _erreur = e.message; _secousse++; });
    } catch (e) {
      // Aucune erreur ne doit rester muette (serveur, coffre de l'appareil...)
      Diagnostic.noter('entreprise', e);
      if (!mounted) return;
      setState(() { _erreur = messageErreur(e, 'Ouverture impossible sur cet appareil. Réessayez.'); _secousse++; });
    }
  }

  @override
  Widget build(BuildContext context) {
    final connues = Session.instance.entreprisesConnues;
    return FondConnexion(
      titre: 'Bienvenue',
      sousTitre: 'Saisissez le code de votre entreprise (donné par votre direction).',
      child: Secousse(
        declencheur: _secousse,
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          _Erreur(_erreur),
          TextField(
            controller: _code,
            autofocus: connues.isEmpty,
            textCapitalization: TextCapitalization.characters,
            autocorrect: false,
            enableSuggestions: false,
            inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'[A-Za-z0-9-]')), LengthLimitingTextInputFormatter(24),
              TextInputFormatter.withFunction((a, n) => n.copyWith(text: n.text.toUpperCase()))],
            style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700, letterSpacing: 3),
            decoration: const InputDecoration(labelText: 'Code entreprise', prefixIcon: Icon(Icons.business_rounded), hintText: 'EX. SCCP'),
            onSubmitted: (_) => _valider(),
          ),
          const SizedBox(height: 16),
          BoutonAction(texte: 'Continuer', icone: Icons.arrow_forward_rounded, onPressed: _valider),
          if (connues.isNotEmpty) ...[
            const SizedBox(height: 22),
            Text('Sur cet appareil', style: context.t.labelLarge?.copyWith(color: context.c.texteDoux)),
            const SizedBox(height: 8),
            for (final (i, e) in connues.indexed)
              Apparition(
                index: i,
                child: Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Carte(
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                    onTap: () => _valider(e.code),
                    child: Row(children: [
                      Avatar(e.sigle, taille: 36),
                      const SizedBox(width: 12),
                      Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text(e.sigle, style: context.t.titleSmall),
                        Text(e.code == 'DEMO' ? 'Démonstration (données fictives)' : 'Code ${e.code}', style: context.t.bodySmall),
                      ])),
                      IconButton(
                        tooltip: 'Retirer de cet appareil',
                        icon: const Icon(Icons.delete_outline_rounded),
                        onPressed: () async {
                          if (await confirmer(context, 'Retirer ${e.sigle} ?',
                              'Les données de cette entreprise seront effacées de cet appareil (elles restent sur le serveur). Les saisies pas encore envoyées seront perdues.',
                              oui: 'Retirer', danger: true)) {
                            await Session.instance.oublierEntreprise(e.code);
                            setState(() {});
                          }
                        },
                      ),
                    ]),
                  ),
                ),
              ),
          ],
          const SizedBox(height: 10),
          TextButton.icon(
            onPressed: () => _valider('DEMO'),
            icon: const Icon(Icons.play_circle_outline_rounded),
            label: const Text('Essayer la démonstration'),
          ),
        ]),
      ),
    );
  }
}

/* ================================ Connexion ================================ */

class EcranConnexion extends StatefulWidget {
  const EcranConnexion({super.key});

  @override
  State<EcranConnexion> createState() => _EcranConnexionState();
}

class _EcranConnexionState extends State<EcranConnexion> {
  final _id = TextEditingController();
  final _mdp = TextEditingController();
  String? _erreur;
  int _secousse = 0;
  /// « Mot de passe oublié ? » ouvert à la place du formulaire (démonstration seulement)
  bool _oubli = false;

  @override
  void initState() {
    super.initState();
    _id.text = '';
  }

  Future<void> _connecter() async {
    setState(() => _erreur = null);
    FocusScope.of(context).unfocus();
    try {
      await Session.instance.connecter(_id.text, _mdp.text);
      Session.instance.avis = null;
    } on ErreurSession catch (e) {
      setState(() { _erreur = e.message; _secousse++; });
    } catch (e) {
      setState(() { _erreur = messageErreur(e, 'Connexion impossible pour le moment. Réessayez.'); _secousse++; });
    } finally {
      _mdp.clear();
    }
  }

  @override
  void dispose() {
    _id.dispose();
    _mdp.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final s = Session.instance;
    final e = s.entreprise;
    final secours = serveurPour(e?.code ?? '').codeSecours;
    if (_oubli && secours) {
      return _MotDePasseOublie(identifiant: _id.text, retour: () => setState(() => _oubli = false), change: (id, mdp) async {
        _id.text = id;
        _mdp.text = mdp;
        setState(() => _oubli = false);
        await _connecter();
      });
    }
    return FondConnexion(
      titre: 'Connexion',
      sousTitre: e == null ? null : e.code == 'DEMO' ? 'Démonstration — données fictives' : e.sigle,
      child: Secousse(
        declencheur: _secousse,
        child: AutofillGroup(
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            _Info(s.avis),
            _Erreur(_erreur),
            TextField(
              controller: _id,
              autocorrect: false,
              enableSuggestions: false,
              autofillHints: const [AutofillHints.username],
              textInputAction: TextInputAction.next,
              decoration: const InputDecoration(labelText: 'Identifiant', prefixIcon: Icon(Icons.person_outline_rounded)),
            ),
            const SizedBox(height: 12),
            ChampMotDePasse(controleur: _mdp, onSubmitted: (_) => _connecter()),
            if (secours)
              Align(
                alignment: Alignment.centerRight,
                child: TextButton(
                  onPressed: () => setState(() { _erreur = null; _mdp.clear(); _oubli = true; }),
                  child: const Text('Mot de passe oublié ?'),
                ),
              ),
            SizedBox(height: secours ? 8 : 18),
            BoutonAction(texte: 'Se connecter', icone: Icons.login_rounded, onPressed: _connecter),
            const SizedBox(height: 14),
            Row(children: [
              Icon(Icons.shield_outlined, size: 16, color: context.c.texteDoux),
              const SizedBox(width: 6),
              Expanded(child: Text(
                serveurPour(e?.code ?? '').antirobot ? 'Protégé par Cloudflare Turnstile et le chiffrement de l\'appareil.' : 'Données chiffrées sur cet appareil.',
                style: context.t.bodySmall)),
            ]),
            const SizedBox(height: 6),
            TextButton.icon(
              onPressed: s.changerEntreprise,
              icon: const Icon(Icons.swap_horiz_rounded),
              label: const Text('Changer d\'entreprise'),
            ),
          ]),
        ),
      ),
    );
  }
}

/* ================================ Mot de passe oublié ================================ */

/// Nouveau mot de passe avec le code de secours (PROVISOIRE, démonstration seulement : à retirer au
/// lancement avec [Serveur.codeSecours]). Le code est vérifié par le serveur, jamais par l'application.
class _MotDePasseOublie extends StatefulWidget {
  const _MotDePasseOublie({required this.identifiant, required this.retour, required this.change});
  final String identifiant;
  final VoidCallback retour;
  /// Changement accepté par le serveur : connexion directe
  final Future<void> Function(String identifiant, String motDePasse) change;

  @override
  State<_MotDePasseOublie> createState() => _MotDePasseOublieState();
}

class _MotDePasseOublieState extends State<_MotDePasseOublie> {
  late final _id = TextEditingController(text: widget.identifiant.trim());
  final _code = TextEditingController(), _n1 = TextEditingController(), _n2 = TextEditingController();
  String? _erreur;
  int _secousse = 0;

  Future<void> _valider() async {
    FocusScope.of(context).unfocus();
    setState(() => _erreur = null);
    String? probleme;
    if (_n1.text != _n2.text) {
      probleme = 'Les deux mots de passe ne sont pas identiques.';
    } else {
      try {
        await Session.instance.reinitialiserAvecCodeSecours(_id.text, _code.text, _n1.text);
      } on ErreurSession catch (e) {
        probleme = e.message;
      } catch (e) {
        probleme = messageErreur(e, 'Changement impossible pour le moment. Réessayez.');
      }
    }
    if (!mounted) return;
    if (probleme != null) { setState(() { _erreur = probleme; _secousse++; }); return; }
    message(context, 'Nouveau mot de passe enregistré.', succes: true);
    await widget.change(_id.text.trim(), _n1.text);
  }

  @override
  void dispose() {
    for (final c in [_id, _code, _n1, _n2]) { c.dispose(); }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    // Bouton Retour d'Android : revenir à la connexion, sans quitter l'application
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (fait, _) { if (!fait) widget.retour(); },
      child: FondConnexion(
        titre: 'Mot de passe oublié',
        sousTitre: 'Le code de secours a 8 chiffres. Il est à la dernière page du document des identifiants.',
        child: Secousse(
          declencheur: _secousse,
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            _Erreur(_erreur),
            TextField(
              controller: _id,
              autocorrect: false,
              enableSuggestions: false,
              textInputAction: TextInputAction.next,
              decoration: const InputDecoration(labelText: 'Identifiant', prefixIcon: Icon(Icons.person_outline_rounded)),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _code,
              autocorrect: false,
              enableSuggestions: false,
              keyboardType: TextInputType.number,
              inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'[0-9 ]')), LengthLimitingTextInputFormatter(12)],
              textInputAction: TextInputAction.next,
              decoration: const InputDecoration(labelText: 'Code de secours', prefixIcon: Icon(Icons.vpn_key_outlined)),
            ),
            const SizedBox(height: 12),
            ChampMotDePasse(controleur: _n1, libelle: 'Nouveau mot de passe', jauge: true, nouveau: true),
            const SizedBox(height: 12),
            ChampMotDePasse(controleur: _n2, libelle: 'Confirmer', nouveau: true, onSubmitted: (_) => _valider()),
            const SizedBox(height: 10),
            Text('Au moins 10 caractères, avec une minuscule, une majuscule, un chiffre et un symbole.', style: context.t.bodySmall),
            const SizedBox(height: 18),
            BoutonAction(texte: 'Changer et me connecter', icone: Icons.check_rounded, onPressed: _valider),
            const SizedBox(height: 6),
            TextButton.icon(onPressed: widget.retour, icon: const Icon(Icons.arrow_back_rounded), label: const Text('Revenir à la connexion')),
          ]),
        ),
      ),
    );
  }
}

/* ================================ Verrouillage ================================ */

class EcranVerrouillage extends StatefulWidget {
  const EcranVerrouillage({super.key});

  @override
  State<EcranVerrouillage> createState() => _EcranVerrouillageState();
}

class _EcranVerrouillageState extends State<EcranVerrouillage> {
  MethodeRapide? _methode;
  String? _erreur;
  int _secousse = 0;
  bool _occupe = false;
  final _clavier = GlobalKey<ClavierPinState>();
  final _code = GlobalKey<CodeSixChiffresState>();

  @override
  void initState() {
    super.initState();
    final s = Session.instance;
    s.deverrouillage.methodeActive(s.verrouille).then((m) {
      if (!mounted) return;
      setState(() => _methode = m);
      if (m == MethodeRapide.biometrie) _essayer();
    });
  }

  Future<void> _essayer([String valeur = '']) async {
    if (_occupe) return;
    setState(() { _occupe = true; _erreur = null; });
    try {
      await Session.instance.deverrouiller(valeur);
    } catch (e) {
      if (!mounted) return;
      setState(() { _erreur = e is ErreurDeverrouillage ? e.message : '$e'; _secousse++; });
      _clavier.currentState?.vider();
      _code.currentState?.vider();
    } finally {
      if (mounted) setState(() => _occupe = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = Session.instance;
    final u = s.verrouille;
    return FondConnexion(
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Center(child: Avatar(u?['nom'] as String?, taille: 72)),
        const SizedBox(height: 12),
        Text('${u?['nom'] ?? ''}', textAlign: TextAlign.center, style: context.t.titleLarge),
        Text(s.avis ?? 'Application verrouillée', textAlign: TextAlign.center, style: context.t.bodySmall),
        const SizedBox(height: 18),
        _Erreur(_erreur),
        Secousse(
          declencheur: _secousse,
          child: switch (_methode) {
            null => const Center(child: CircularProgressIndicator()),
            MethodeRapide.pin => Center(child: ClavierPin(key: _clavier, onValider: _essayer)),
            MethodeRapide.code => Column(children: [
                Text('Code de l\'application d\'authentification', style: context.t.bodyMedium),
                const SizedBox(height: 12),
                CodeSixChiffres(key: _code, onComplet: _essayer),
              ]),
            MethodeRapide.biometrie => Column(children: [
                Pression(
                  onTap: () => _essayer(),
                  child: Container(
                    width: 96, height: 96,
                    decoration: BoxDecoration(shape: BoxShape.circle, color: context.c.accentDoux),
                    child: Icon(Icons.fingerprint_rounded, size: 56, color: Theme.of(context).colorScheme.primary),
                  ),
                ),
                const SizedBox(height: 12),
                Text('Touchez pour utiliser l\'empreinte ou le visage', style: context.t.bodySmall),
              ]),
            MethodeRapide.mdp => const SizedBox.shrink(),
          },
        ),
        const SizedBox(height: 18),
        TextButton(onPressed: s.abandonnerVerrou, child: const Text('Utiliser le mot de passe')),
      ]),
    );
  }
}

/* ================================ Double authentification ================================ */

class EcranDoubleAuth extends StatefulWidget {
  const EcranDoubleAuth({super.key});

  @override
  State<EcranDoubleAuth> createState() => _EcranDoubleAuthState();
}

class _EcranDoubleAuthState extends State<EcranDoubleAuth> {
  bool _charge = false;
  ({String id, String qrSvg, String secret})? _config;
  String? _erreur;
  int _secousse = 0;
  final _code = GlobalKey<CodeSixChiffresState>();

  @override
  void initState() {
    super.initState();
    _preparer();
  }

  Future<void> _preparer() async {
    final srv = ServeurBtp.instance;
    try {
      final f = await srv.facteurConfigure();
      if (f == null) _config = await srv.preparerDoubleAuth();
    } catch (e) {
      _erreur = messageErreur(e);
    }
    if (mounted) setState(() => _charge = true);
  }

  Future<void> _valider(String code) async {
    setState(() => _erreur = null);
    try {
      if (_config != null) {
        await ServeurBtp.instance.verifierCode(_config!.id, code);
        await Session.instance.doubleAuthConfiguree();
      } else {
        await Session.instance.codeSaisi(code);
      }
    } catch (e) {
      if (!mounted) return;
      setState(() { _erreur = e is ErreurServeur ? e.message : '$e'; _secousse++; });
      _code.currentState?.vider();
    }
  }

  @override
  Widget build(BuildContext context) {
    final cfg = _config;
    return FondConnexion(
      titre: cfg == null ? 'Code de vérification' : 'Activer la double authentification',
      sousTitre: cfg == null
          ? 'Ouvrez votre application d\'authentification et saisissez le code à 6 chiffres.'
          : 'Scannez ce QR code avec Google Authenticator, Microsoft Authenticator ou une application équivalente.',
      child: !_charge
          ? const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator()))
          : Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              _Erreur(_erreur),
              if (cfg != null) ...[
                Center(
                  child: Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(16)),
                    child: SvgPicture.string(cfg.qrSvg, width: 188, height: 188),
                  ),
                ),
                const SizedBox(height: 12),
                Text('Ou saisissez cette clé à la main :', style: context.t.bodySmall, textAlign: TextAlign.center),
                const SizedBox(height: 4),
                SelectableText(cfg.secret.replaceAllMapped(RegExp(r'.{4}'), (m) => '${m[0]} ').trim(),
                    textAlign: TextAlign.center, style: const TextStyle(fontFamily: 'monospace', fontWeight: FontWeight.w700, letterSpacing: 1)),
                const SizedBox(height: 18),
              ],
              Secousse(declencheur: _secousse, child: CodeSixChiffres(key: _code, onComplet: _valider)),
              const SizedBox(height: 18),
              TextButton(onPressed: Session.instance.deconnecter, child: const Text('Annuler et se déconnecter')),
            ]),
    );
  }
}

/* ================================ Mot de passe temporaire ================================ */

class EcranChangementMdp extends StatefulWidget {
  const EcranChangementMdp({super.key});

  @override
  State<EcranChangementMdp> createState() => _EcranChangementMdpState();
}

class _EcranChangementMdpState extends State<EcranChangementMdp> {
  final _n1 = TextEditingController();
  final _n2 = TextEditingController();
  String? _erreur;

  Future<void> _valider() async {
    setState(() => _erreur = null);
    if (_n1.text != _n2.text) { setState(() => _erreur = 'Les deux mots de passe ne sont pas identiques.'); return; }
    try {
      await Session.instance.changerMotDePasse('', _n1.text, force: true);
      if (mounted) message(context, 'Mot de passe enregistré.', succes: true);
    } on ErreurSession catch (e) {
      setState(() => _erreur = e.message);
    } catch (e) {
      if (mounted) setState(() => _erreur = messageErreur(e, 'Changement impossible pour le moment. Réessayez.'));
    }
  }

  @override
  Widget build(BuildContext context) {
    return FondConnexion(
      titre: 'Choisissez votre mot de passe',
      sousTitre: 'Le mot de passe reçu est temporaire. Choisissez-en un que vous seul connaissez.',
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        _Erreur(_erreur),
        ChampMotDePasse(controleur: _n1, libelle: 'Nouveau mot de passe', jauge: true, nouveau: true, autofocus: true),
        const SizedBox(height: 12),
        ChampMotDePasse(controleur: _n2, libelle: 'Confirmer', nouveau: true, onSubmitted: (_) => _valider()),
        const SizedBox(height: 10),
        Text('Au moins 10 caractères, avec une minuscule, une majuscule, un chiffre et un symbole.', style: context.t.bodySmall),
        const SizedBox(height: 18),
        BoutonAction(texte: 'Enregistrer', icone: Icons.check_rounded, onPressed: _valider),
        TextButton(onPressed: Session.instance.deconnecter, child: const Text('Se déconnecter')),
      ]),
    );
  }
}
