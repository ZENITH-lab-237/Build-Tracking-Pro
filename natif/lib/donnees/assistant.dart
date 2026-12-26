/// Assistant IA (js/assistant.js) — les réponses viennent de la fonction serveur « assistant-ia »
/// (IA GRATUITE Cloudflare Workers AI) :
///   - « donnees » : l'IA reçoit un résumé de ce que la personne a le droit de voir (calculé par le SERVEUR) ;
///   - « support » : questions sur l'utilisation de l'application.
/// La conversation reste EN MÉMOIRE (jamais enregistrée), et s'efface au verrouillage, à la déconnexion
/// et au changement de compte. L'assistant ne modifie jamais rien. Réseau nécessaire.
library;

import 'package:material_ui/material_ui.dart';

import '../services/serveur.dart';
import '../services/session.dart';

class MessageIa {
  const MessageIa(this.deMoi, this.texte, {this.erreur = false});
  final bool deMoi;
  final String texte;
  final bool erreur;
}

/// Option proposée selon le rôle (mêmes règles que le web ; le serveur applique de toute façon les droits)
class OptionIa {
  const OptionIa(this.id, this.icone, this.texte, this.mode, this.question);
  final String id;
  final IconData icone;
  final String texte;
  final String mode;
  final String? question;
}

class Assistant extends ChangeNotifier {
  Assistant._();
  static final Assistant instance = Assistant._();

  final List<MessageIa> _fil = [];
  List<MessageIa> get fil => List.unmodifiable(_fil);
  bool enCours = false;
  String mode = 'donnees';
  int? resteAujourdhui;

  /// Dernier écran ouvert avant l'assistant (pour « Expliquer cet écran »)
  String ecranPrecedent = 'accueil';
  String libelleEcranPrecedent = 'Accueil';
  String? _compte;

  static bool technique(Map<String, dynamic> u) => const ['developpeur', 'concepteur'].contains(u['role']);

  /// Oublie la conversation si un autre compte (ou un autre rôle) est connecté sur l'appareil
  void verifierCompte() {
    final u = Session.instance.utilisateur;
    final cle = u == null ? null : '${u['id']}:${u['role']}';
    if (cle != _compte) {
      _compte = cle;
      _fil.clear();
      resteAujourdhui = null;
    }
  }

  void oublier() {
    _fil.clear();
    _compte = null;
    resteAujourdhui = null;
    enCours = false;
    notifyListeners();
  }

  List<OptionIa> options() {
    final s = Session.instance;
    final u = s.utilisateur;
    if (u == null) return const [];
    final tech = technique(u);
    final direction = s.peut('voirTableauBord');
    return [
      if (!tech)
        OptionIa('ecran', Icons.info_outline_rounded, 'Expliquer l\'écran « $libelleEcranPrecedent »', 'donnees',
            'Explique-moi simplement ce que montre l\'écran « $libelleEcranPrecedent » et ce qui mérite mon attention aujourd\'hui.'),
      if (!tech)
        OptionIa('resume', Icons.apartment_rounded, s.peut('voirTousChantiers') ? 'Résumé des chantiers' : 'Résumé de mes chantiers', 'donnees',
            direction
                ? 'Fais-moi une synthèse des chantiers : dérapages, étapes en retard et points en attente de décision.'
                : 'Résume la situation de mon chantier : avancement des étapes, retards et points signalés.'),
      if (s.peut('voirAchatsStocks'))
        OptionIa('achats', Icons.shopping_cart_outlined, 'Achats et stock', 'donnees',
            s.peut('validerAchat')
                ? 'Quelles demandes d\'achat attendent ma validation (selon mon seuil), et quels articles sont sous leur seuil d\'alerte ?'
                : 'Où en sont les demandes d\'achat de mes chantiers, et quels articles sont sous leur seuil d\'alerte ?'),
      const OptionIa('aide', Icons.help_outline_rounded, 'Aide : comment faire ?', 'support', null),
      OptionIa('question', Icons.chat_bubble_outline_rounded, 'Poser une question', tech ? 'support' : 'donnees', null),
    ];
  }

  /// Envoie une question au serveur et ajoute la réponse au fil
  Future<void> envoyer(String question, {String? modeChoisi}) async {
    verifierCompte();
    final q = question.trim();
    if (q.isEmpty || enCours) return;
    if (q.length > 1000) {
      _fil.add(const MessageIa(false, 'Question trop longue (1 000 caractères au plus).', erreur: true));
      notifyListeners();
      return;
    }
    if (modeChoisi != null) mode = modeChoisi;
    if (!ServeurBtp.instance.estConnecte) {
      _fil..add(MessageIa(true, q, erreur: true))..add(const MessageIa(false, 'Pas de connexion au serveur : l\'assistant a besoin d\'internet.', erreur: true));
      notifyListeners();
      return;
    }
    // Historique envoyé : seulement les vrais échanges (pas les messages d'erreur), 12 au plus
    final contexte = [
      for (final m in _fil.where((m) => !m.erreur).toList().reversed.take(12).toList().reversed) {'role': m.deMoi ? 'user' : 'assistant', 'texte': m.texte},
    ];
    _fil.add(MessageIa(true, q));
    enCours = true;
    notifyListeners();
    try {
      final r = await ServeurBtp.instance.fonction('assistant-ia', {'mode': mode, 'question': q, 'ecran': ecranPrecedent, 'historique': contexte}, secondes: 60);
      final m = r is Map ? r : const {};
      _fil.add(MessageIa(false, '${m['texte'] ?? ''}'.trim().isEmpty ? '(réponse vide)' : '${m['texte']}'));
      if (m['reste_aujourdhui'] is num) resteAujourdhui = (m['reste_aujourdhui'] as num).toInt();
    } on ErreurServeur catch (e) {
      _fil.add(MessageIa(false, e.reseau ? 'Assistant injoignable. Vérifiez le réseau puis réessayez.' : e.message, erreur: true));
    } catch (_) {
      _fil.add(const MessageIa(false, 'Assistant indisponible pour le moment.', erreur: true));
    } finally {
      enCours = false;
      notifyListeners();
    }
  }
}
