/// Réglages fixes de l'application native (mêmes serveurs que l'application web, js/serveur.js).
///
/// SÉCURITÉ : les clés ci-dessous sont les clés PUBLIQUES (« publishable ») des projets Supabase. Elles sont
/// faites pour être dans une application : sans compte connecté, elles ne donnent accès à rien (règles RLS).
/// Aucune clé secrète n'est jamais dans l'application.
library;

const versionApp = '0.21.6';

/// Un serveur Supabase (production ou démonstration)
class Serveur {
  const Serveur({required this.nom, required this.url, required this.cle, required this.antirobot, this.codeSecours = false});
  final String nom;
  final String url;
  final String cle;
  /// Connexion et code entreprise protégés par Cloudflare Turnstile
  final bool antirobot;
  /// « Mot de passe oublié ? » avec le code de secours : PROVISOIRE, démonstration seulement.
  /// À retirer au lancement (voir supabase/README.md). Ne jamais l'activer sur la production.
  final bool codeSecours;
}

/// PRODUCTION : entreprises clientes et espace concepteurs (vraies données)
const production = Serveur(
  nom: 'production',
  url: 'https://trecjiqogwlsbirccqan.supabase.co',
  cle: 'sb_publishable_jxiOIeES6Ax6ruuebIgYZw_7eixK-Oi',
  antirobot: true,
);

/// DÉMONSTRATION : entreprise fictive DEMO (essais, formations)
const demonstration = Serveur(
  nom: 'demonstration',
  url: 'https://jpuzsctvpphqaghncjvc.supabase.co',
  cle: 'sb_publishable_9OM1mCo52vseUnXPQvVQbQ_M1cvYTEK',
  antirobot: false,
  codeSecours: true,
);

/// Serveur d'une entreprise (DEMO -> démonstration, toutes les autres -> production)
Serveur serveurPour(String code) => code.toUpperCase() == 'DEMO' ? demonstration : production;

/// Page de vérification Cloudflare Turnstile pour les applications natives (hébergée avec l'application web)
const adresseAntiRobot = 'https://build-tracking-pro.pages.dev/antirobot-natif.html';

/// Adresse e-mail technique d'un compte (jamais montrée aux employés)
String emailPour(String identifiant, String code) => '$identifiant@${code.toLowerCase()}.btp.example.com';

/// Règles de sécurité (identiques au web, voir js/auth.js et js/deverrouillage.js)
abstract final class Regles {
  static const iterationsPbkdf2 = 600000;
  static const maxEchecs = 5;
  static const dureeBlocage = Duration(minutes: 5);
  static const inactivite = Duration(minutes: 30);
  static const inactiviteConcepteur = Duration(minutes: 10);
  /// Nouveauté native : en arrière-plan plus de 5 minutes, l'application se verrouille (PIN / empreinte)
  static const arrierePlan = Duration(minutes: 5);
  static const maxSansServeur = Duration(hours: 72);
  static const validiteConnexionRapide = Duration(days: 7);
  static const maxEssaisPin = 5;
  static const maxEssaisBiometrie = 3;
  static const rolesDoubleAuthObligatoire = ['concepteur', 'developpeur'];
}
