# Serveurs Supabase de Build Tracking Pro

Deux projets séparés (audit A5 : ne jamais mélanger essais et vraies données), région Paris `eu-west-3`, offre gratuite :

| Projet | Référence | Contenu |
|---|---|---|
| `build-tracking-pro` (**production**) | `trecjiqogwlsbirccqan` | Espace concepteurs et entreprises clientes (vraies données) |
| `build-tracking-pro-test` (**démonstration**) | `jpuzsctvpphqaghncjvc` | Entreprise fictive DEMO (20 comptes du PDF de démonstration) |

L'application choisit le serveur selon le code entreprise (`js/serveur.js`, `projetPour`). Le projet de
démonstration a les mêmes migrations (0001 à 0016) ; sa fonction `gerer-comptes` n'a pas les actions des
concepteurs (pas d'espace concepteurs en démonstration).

## Assistant IA (versions 0.13 / 0.13.1) — À CONFIGURER

Fonction `assistant-ia`. Deux fournisseurs, choisis selon les secrets présents :

**Gratuit (choisi) : Cloudflare Workers AI, modèle Mistral Small 3.1.** Offre gratuite de Cloudflare :
10 000 « neurones » par jour (environ 50 à 60 questions pour tout le service), remis à zéro à 1 h (heure de
Douala). Sur l'offre gratuite, Cloudflare refuse au-delà du quota au lieu de facturer : coût nul.
1. Cloudflare → My Profile → API Tokens → Create Token → modèle **« Workers AI »** (ou jeton personnalisé :
   Account → Workers AI → **Read**), limité au compte de Build Tracking Pro. Copier le jeton.
2. Supabase (production) → Edge Functions → Secrets :
   `CLOUDFLARE_AI_TOKEN` = ce jeton, `CLOUDFLARE_ACCOUNT_ID` = `adf0c38bbc7fa0fcde10092b5151c7b7`.
   (Facultatif : `IA_NEURONES_PAR_JOUR`, 9 500 par défaut ; `IA_QUESTIONS_PAR_JOUR`, 20 par personne.)

**Payant (plus tard, si un budget existe) : Claude (Anthropic).** Ajouter `ANTHROPIC_API_KEY` (crédits
prépayés, recharge automatique désactivée) : la fonction passe alors sur Claude, avec un plafond mensuel
`IA_BUDGET_MENSUEL_USD` (20 $ par défaut).

Suivi : table `ia_usage` (jetons, neurones, coût, jamais le texte des questions) :
`select date_trunc('day', cree_le) jour, count(*), sum(neurones), sum(cout_usd) from public.ia_usage group by 1 order by 1 desc;`
Le guide donné à l'assistant est `functions/assistant-ia/guide.ts` : le mettre à jour quand un écran change.
Les droits par rôle de l'assistant sont dans `functions/assistant-ia/droits.ts` : COPIE de `js/auth.js`, à changer
en même temps (le test `local-assistant-droits` le vérifie), puis redéployer la fonction.
Le serveur de démonstration n'a aucune clé : l'assistant y répond « pas encore configuré ».

## « Mot de passe oublié ? » avec code de secours (version 0.21.6) — PROVISOIRE, À RETIRER AU LANCEMENT

Démonstration (DEMO) seulement : sur l'écran de connexion, un nouveau mot de passe peut être choisi sans l'ancien,
avec un **code de secours** de 8 chiffres gardé par le responsable (dernière page du PDF des identifiants).
Fonction `functions-demo/mot-de-passe-oublie/index.ts` (`verify_jwt = false`) et sa base `base.sql` ; la fonction refuse
de marcher ailleurs que sur le projet de démonstration. **Ne jamais l'installer en production** : un employé d'une vraie
entreprise passe par sa direction (« Comptes »), et le DG par l'espace concepteurs.

- Changer le code : `node scripts/generer-code-secours.mjs`, exécuter la commande SQL affichée, refaire le PDF.
- Limites : 5 erreurs par adresse en 15 minutes, 30 par heure en tout. Trace : `compte.mdp_oublie` au journal d'audit.

Pour le retirer :
1. `js/serveur.js` : enlever `codeSecours: true` ; `natif/lib/config.dart` : enlever `codeSecours: true` ; nouvelle version.
2. Supabase (démonstration) → Edge Functions : supprimer `mot-de-passe-oublie`.
3. Exécuter les deux lignes `drop` à la fin de `base.sql`.
4. Supprimer `tests/serveur-mot-de-passe-oublie.test.js` et l'étape correspondante de `natif/outils/essai_android.sh`.

## Cloudflare autour de Supabase (version 0.10) — À CONFIGURER

**Anti-robot Turnstile** (widget « Build Tracking Pro », clé publique dans `js/antirobot.js`,
domaines : `zenith-lab-237.github.io`, `localhost`) :
- écran « code entreprise » : fonction `code-entreprise` (sans connexion, `verify_jwt = false`). La fonction
  SQL `entreprise_existe` n'est plus appelable par le téléphone (migration 0008) ;
- connexion : vérifiée par Supabase Auth lui-même.

Réglages (production seulement ; la démonstration n'utilise pas l'anti-robot) :
1. Cloudflare → Turnstile → « Build Tracking Pro » → Settings : copier la **Secret key**.
2. Supabase (production) → Edge Functions → Secrets : `TURNSTILE_SECRET` = cette clé.
3. Supabase (production) → Authentication → Attack Protection → **Enable Captcha protection**,
   fournisseur **Turnstile**, même clé secrète.
Après l'étape 3, les tests `serveur-*` qui se connectent en production (comptes concepteurs) échouent
(un navigateur automatique est reconnu comme robot) : désactiver le captcha le temps des tests.

**Sauvegarde de nuit dans R2** (`.github/workflows/sauvegarde-nuit.yml`, chaque nuit à 3 h 17, Douala) :
compartiment `btp-sauvegardes` (juridiction UE), copies chiffrées protégées 30 jours puis effacées à 90 jours.
Secrets GitHub à créer : `BASE_URL_PRODUCTION`, `PHRASE_SAUVEGARDE`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`,
`R2_SECRET_ACCESS_KEY` (clé R2 « Object Read & Write » limitée au compartiment `btp-sauvegardes`).

## Modules métier sur le serveur (version 0.9)

- Table `documents` : un document de l'application par ligne (collection, id, chantier, contenu JSON, version).
- Lecture : `private.peut_lire_document` (entreprise, chantier, rôle) ; écriture : `enregistrer_document()`
  seulement, qui appelle `private.refus_ecriture` (droits + règles métier) et détecte les conflits.
- Journal d'audit automatique de chaque document (`private.auditer_document`, sans les photos).

## Corrections de l'audit (version 0.8)

- `acces_support` + `demander_acces_support`, `decider_acces_support`, `retirer_acces_support` (A1).
- `journal_audit` (A7) ; `private.verifier_pieces` (A13) ; `private.mdp_temporaires` (A14) ;
  `entreprise_existe` limité et sans raison sociale (A11) ; canal `presence-<code>` privé.
- `private.aal_suffisant()` : double authentification exigée par le serveur pour les comptes qui l'ont activée.

## Nettoyage après les tests automatiques (`tests/`)

```sql
-- PRODUCTION : entreprises de test
delete from public.messages where entreprise_code like 'TEST%';
delete from public.conversations where entreprise_code like 'TEST%';
delete from auth.users where id in (select user_id from public.profils where entreprise_code like 'TEST%');
delete from public.profils where entreprise_code like 'TEST%';
delete from public.documents where entreprise_code like 'TEST%';
update public.entreprises set parent_code = null where code like 'TEST%';
delete from public.entreprises where code like 'TEST%';
delete from public.journal_audit where entreprise_code like 'TEST%';
delete from auth.mfa_factors where user_id = (select user_id from public.profils where identifiant = 'knh');
-- DÉMONSTRATION : repartir de zéro (le DG recopiera les données de démonstration à sa connexion)
delete from public.appels; delete from public.messages; delete from public.conversations; delete from public.documents;
```

## Relais des appels vocaux (version 0.7.1) — À CONFIGURER

Sans relais, un appel ne marche que si les deux téléphones peuvent se joindre directement. Ce n'est souvent PAS le cas :
Wi-Fi qui isole les appareils, deux téléphones derrière la même box, réseaux mobiles partagés (fréquent au Cameroun).
Symptôme : l'appel sonne et décroche, mais on ne s'entend pas.

La fonction `serveurs-appel` donne aux téléphones les serveurs STUN et, si ses secrets sont réglés, un **relais TURN**.
L'audio reste chiffré de bout en bout (le relais ne peut pas l'écouter).

**Option recommandée : Cloudflare (gratuit jusqu'à 1 000 Go par mois, soit des dizaines de milliers d'heures d'appel)**
1. Créer un compte gratuit sur dash.cloudflare.com.
2. Menu « Realtime » (ou « Calls ») → « TURN Server » → « Create » : noter le **Turn Token ID** et l'**API Token** (affiché une seule fois).
3. Tableau de bord Supabase → Edge Functions → **Secrets** → ajouter :
   `CLOUDFLARE_TURN_KEY_ID` = le Turn Token ID, `CLOUDFLARE_TURN_API_TOKEN` = l'API Token.
4. C'est tout : les appels suivants utilisent le relais quand c'est nécessaire (aucune mise à jour de l'application).

Autre fournisseur TURN : secrets `TURN_URLS` (ex. `turn:relais.exemple.com:3478,turns:relais.exemple.com:5349`), `TURN_USERNAME`, `TURN_CREDENTIAL`.

**Diagnostic** : chaque appel enregistre dans `appels.diagnostic` ce que chaque téléphone a vu (chemins réseau trouvés
`host` / `srflx` / `relay`, chemin utilisé, états de connexion, octets de son reçus, relais disponible ou non).
Requête utile : `select cree_le, statut, diagnostic from appels order by cree_le desc limit 5;`

## Sécurité des concepteurs et appels vocaux (version 0.7)

- `private.est_concepteur()` exige un jeton **aal2** (double authentification TOTP faite) : sans le code à 6 chiffres,
  aucune donnée ni action de concepteur (règles RLS, `stats_entreprises`, fonction `gerer-comptes`).
- Table `journal_securite` (lecture : concepteurs ; écriture : serveur seulement) et `noter_connexion_concepteur()`.
- `gerer-comptes` : contrôle aal2, inscription au journal, action `reinit_mfa` (un concepteur réinitialise la double authentification d'un autre).
- Table `appels` + `lancer_appel()`, `repondre_appel()`, `terminer_appel()` : mêmes règles que les messages (`private.peut_envoyer`).
  Signalisation WebRTC sur le canal Realtime **privé** `appel:<id>`, réservé aux deux interlocuteurs (`private.membre_appel`).
- La double authentification TOTP doit rester activée dans Authentication → Multi-Factor (activée par défaut).
- Note : Supabase exige que la demande de code et sa vérification viennent de la même adresse IP ; l'application réessaie si elle change.

## Espace concepteurs (version 0.6)

- Entreprise de type `plateforme` (code spécial dans le PDF privé des concepteurs), comptes de rôle `concepteur`.
- Seuls les concepteurs créent, relient (`parent_code`), suspendent les entreprises clientes et réinitialisent un DG
  (fonction `gerer-comptes`, actions `creer_entreprise`, `lier_filiale`, `activer_entreprise`, `reinit_dg`).
- `stats_entreprises()` : console des concepteurs (refusée à tout autre compte).
- Filiales : discussion « Direction du groupe » (DG, DAF, directeurs techniques de la maison mère et des filiales).
- Messagerie : `mes_conversations()` (liste en une requête), présence et « en train d'écrire » par Realtime (rien n'est stocké).

## Ce qui est sur le serveur (version 0.5)

| Élément | Rôle |
|---|---|
| `entreprises` | Registre des entreprises clientes (code entreprise) |
| `profils` | Compte → entreprise, rôle, chantiers, indicateur « mot de passe temporaire » |
| `conversations`, `messages`, `lectures` | Messagerie (directe et groupes), accusés de lecture |
| Bucket privé `messagerie` | Pièces jointes : `{entreprise}/{conversation}/{fichier}`, 10 Mo max, types sûrs seulement |
| Schéma `private` | Fonctions de contrôle utilisées par les règles RLS (non exposées par l'API) |
| Fonctions publiques | `entreprise_existe` (écran du code), `ouvrir_conversation`, `assurer_groupes`, `mot_de_passe_choisi` |
| Fonction serveur `gerer-comptes` | Création / modification de comptes, mots de passe, nouvelles entreprises (seule à utiliser la clé secrète) |
| Temps réel | Diffusion des nouveaux messages et accusés de lecture (en respectant la RLS) |

## Sécurité

- **RLS sur toutes les tables** : une personne ne voit que son entreprise ; un message n'est visible que par les participants.
- **Règles hiérarchiques vérifiées par le serveur** (`private.peut_ecrire_a`), identiques à `js/messagerie-regles.js` :
  un chef de chantier ou un ouvrier ne peut ni ouvrir une conversation avec le DG, ni y écrire, même en contournant l'application.
- Les messages ne se modifient pas et ne se suppriment pas depuis l'application.
- Comptes : e-mail technique `identifiant@code.btp.example.com` (jamais montré aux employés), mot de passe haché par Supabase.
- La clé publique (`sb_publishable_...`) est dans `js/serveur.js` : elle est faite pour cela. La clé secrète n'est que dans la fonction serveur.

## Fichiers

- `migrations/0001_structure.sql` : la base de la version 0.5 (tables, fonctions, règles RLS, stockage, temps réel).
- `migrations/0002_concepteurs_filiales_messagerie.sql` : ajouts de la version 0.6.
- `migrations/0003_securite_concepteurs_et_appels.sql` : double authentification, journal de sécurité, appels vocaux (0.7).
- `migrations/0004_appels_diagnostic_et_relais.sql` : diagnostic des appels, appels restés ouverts (0.7.1).
- `migrations/0005_audit_securite_lot1.sql` : corrections de l'audit, lot 1 (0.8).
- `migrations/0006_double_auth_au_choix.sql` : double authentification au choix, exigée par le serveur (0.8).
- `migrations/0007_modules_metier_serveur.sql` : modules métier sur le serveur, alerte « nouvel appareil » (0.9).
- `functions/serveurs-appel/index.ts` : serveurs STUN/TURN pour les appels (clés du relais en secrets).
- `functions/code-entreprise/index.ts` : écran « code entreprise » avec anti-robot Turnstile (v0.10).
- `functions/assistant-ia/` : assistant IA (gratuit : Cloudflare Workers AI ; ou Claude), données lues avec les droits de la personne (v0.13).
- `functions/gerer-comptes/index.ts` : la fonction serveur de gestion des comptes.

Les comptes de démonstration (entreprise `DEMO`) ont été créés avec les mots de passe du PDF privé
(empreintes bcrypt calculées localement, aucun mot de passe en clair envoyé au serveur).

## Points à surveiller

- Offre gratuite : le projet se met en pause après une période sans activité (à vérifier sur supabase.com). Il se relance depuis le tableau de bord.
- La protection contre les mots de passe divulgués (HaveIBeenPwned) n'est pas activée ; elle dépend de l'offre Supabase.
- Hébergement en Europe (Paris) : à faire valider par un juriste camerounais.
- Les autres modules (chantiers, budget, achats, stocks, rapports) sont encore sur les appareils : prochaine étape.
