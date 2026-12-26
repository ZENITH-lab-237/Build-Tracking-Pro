# Sécurité de Build Tracking Pro (état de la version 0.20)

Ce document résume ce qui protège l'application et les données, après les corrections de l'audit
de sécurité du 30 novembre 2026. Il dit aussi clairement **ce qui reste à faire** et par qui.

## 0. Audit « 20 points » du 26 décembre 2026 (version 0.20)

Contrôle des 20 mesures de base d'une application en ligne. Détail et preuves : `docs/Audit_securite_20_points.pdf`
(généré par `scripts/generer-pdf-audit.py`).

| # | Mesure | État | Ce qui protège (ou ce qui a été corrigé) |
|---|---|---|---|
| 1 | Clés API dans .env | ✅ | Aucune clé secrète dans l'application : elles sont dans les secrets des fonctions Supabase et de GitHub |
| 2 | .env dans .gitignore | ✅ | `.env`, `.env.*` et `prive/` ignorés ; **contrôle automatique ajouté** (aucun .env suivi par Git) |
| 3 | Limite d'essais à la connexion | ✅ | Anti-robot exigé par le serveur (production), limites par adresse IP de Supabase, 20 essais / 10 min sur le code entreprise, blocage 5 min après 5 erreurs sur l'appareil |
| 4 | RLS activée | ✅ | Toutes les tables (vérifié : aucune sans RLS) |
| 5 | Mots de passe hachés | ✅ | bcrypt (Supabase), PBKDF2 100 000 tours sur l'appareil, PIN haché |
| 6 | Droits vérifiés côté serveur | ✅ | Règles RLS + fonctions qui refusent (testé par les tests « serveur ») |
| 7 | Clé publique côté client | ✅ | Seules les clés « publishable » sont dans l'application |
| 8 | HTTPS partout | ✅ | GitHub Pages et Supabase redirigent vers HTTPS ; CSP `upgrade-insecure-requests` ; HSTS prêt (`_headers`) |
| 9 | Sessions qui expirent | 🔧 corrigé | **Avant : les sessions du serveur n'expiraient jamais** (18 sessions d'un mois encore valables). Maintenant : fermées après 7 jours ou 72 h sans usage (tâche pg_cron toutes les 15 min) ; l'application redemande le mot de passe |
| 10 | Saisies validées | ✅ | Fonctions serveur (formats, longueurs), textes échappés, CSP |
| 11 | Taille maximale des envois | ✅ | 10 Mo (messagerie), 25 Mo (documents) imposés par le stockage ; photos réduites |
| 12 | Type de fichier vérifié | 🔧 corrigé | **Avant : seulement l'extension.** Maintenant : la signature du contenu est contrôlée (programme renommé en .pdf refusé) |
| 13 | CORS configuré | 🔧 corrigé | « serveurs-appel » acceptait toutes les adresses (`*`) ; la production acceptait localhost. Corrigé (sauf `assistant-ia` : localhost encore accepté en production, risque faible car session obligatoire ; à corriger à son prochain déploiement) |
| 14 | Erreurs détaillées coupées | 🔧 corrigé | Les messages techniques de la base ne sont plus affichés (`messageServeur`) |
| 15 | console.log propres | ✅ | Aucun console.log ; **contrôle automatique ajouté** |
| 16 | Message d'erreur unique | 🔧 corrigé | Même phrase pour identifiant inconnu, mot de passe faux ou compte bloqué |
| 17 | Webhooks signés | — | Sans objet : aucun webhook entrant (jetons anti-robot vérifiés par le serveur) |
| 18 | Dépendances à jour | 🔧 corrigé | supabase-js 2.119.2 → 2.121.0 (application et fonctions) ; Dependabot pour GitHub Actions |
| 19 | E-mail confirmé | 🔧 corrigé | Pas d'e-mail réel (comptes créés par la direction). **Trouvé : l'inscription libre était ouverte** sur les deux serveurs. La base refuse maintenant tout compte qui ne vient pas de la fonction `gerer-comptes` (testé) |
| 20 | Sauvegarde automatique | ✅ | Sauvegarde chiffrée chaque nuit (Cloudflare R2), toutes réussies |

**À faire par les concepteurs (2 minutes)** : dans Supabase (production ET démonstration), Authentication →
Sign In / Providers → désactiver « Allow new users to sign up » (double protection) ; sur la démonstration,
supprimer la fonction d'essai `essai-inscription` (Edge Functions). Prochain déploiement de `assistant-ia` :
mêmes corrections CORS et bibliothèques à jour (le code du dépôt sera alors mis à jour).

**Dépendances** : une fois par mois, comparer `js/vendor/supabase.js` et les `npm:@supabase/supabase-js@…` des
fonctions avec la dernière version (`npm view @supabase/supabase-js version`), mettre à jour, relancer les tests.

## 1. Où sont les données

| Données | Où | Protection |
|---|---|---|
| Comptes, messagerie, appels, chantiers, budget, achats, stocks, rapports, signalements, profil de l'entreprise | Serveur Supabase **production** (Paris) | Règles d'accès RLS par entreprise, chantier et rôle ; écriture seulement par des fonctions qui vérifient les droits et les règles métier |
| Entreprise fictive DEMO (démonstrations, formations, essais) | Serveur Supabase **démonstration** (séparé, Paris) | Mêmes règles ; aucune vraie donnée |
| Copie de travail hors ligne | Téléphone (IndexedDB) | **Chiffrée** (AES-GCM 256, clé non exportable par entreprise) ; effacée à la déconnexion, si le compte est désactivé ; inutilisable après 72 h sans serveur |
| Pièces jointes de la messagerie | Stockage privé Supabase | Liens temporaires (1 h), types de fichiers limités, 10 Mo maximum |
| Voix des appels | Nulle part | Chiffrée de téléphone à téléphone (WebRTC) ; le relais Cloudflare ne peut pas l'écouter |

## 2. Comptes et connexion

- Pas d'inscription libre. Mots de passe : 10 caractères minimum, majuscules, chiffres, symbole.
- Mot de passe temporaire obligatoirement changé (vérifié par le serveur).
- Double authentification (code à 6 chiffres) :
  - **obligatoire** pour les concepteurs et les comptes de maintenance (en ligne uniquement) ;
  - **au choix** pour tous les autres comptes, dans « Mon compte » ; une fois activée, le serveur l'exige.
- Concepteurs : déconnexion après 10 minutes d'inactivité, journal de sécurité, alerte « nouvel appareil ».
- Les concepteurs n'ont **aucun accès** aux entreprises clientes, sauf un **accès support** demandé avec un
  motif, accordé par le DG de l'entreprise, limité dans le temps (1 à 72 h), retirable, journalisé.
- Compte désactivé : plus de connexion, données effacées du téléphone à la reconnexion suivante.

- Connexion rapide au choix (v0.12, « Mon compte ») : code PIN, empreinte / visage (clé d'accès WebAuthn, signature
  vérifiée par l'application) ou code de l'application d'authentification (vérifié par le serveur). Ce n'est qu'un
  DÉVERROUILLAGE sur l'appareil après une connexion par mot de passe : verrouillage après 30 min d'inactivité,
  mot de passe redemandé au moins tous les 7 jours et après « Se déconnecter », 5 erreurs de PIN = PIN effacé.
  PIN rangé sous forme d'empreinte PBKDF2 sur l'appareil (jamais envoyé). Interdit aux comptes concepteurs.

- Assistant IA (v0.13.1, gratuit : Cloudflare Workers AI / Mistral ; Claude possible plus tard) : appelé par une
  fonction serveur qui détient seule la clé ; les
  données sont lues avec la session de la personne (mêmes règles RLS : rien de plus que ce qu'elle voit),
  résumées en chiffres (sans noms ni téléphones) ; l'IA n'a aucun outil (elle ne modifie rien) ; budget
  quotidien gratuit (Cloudflare refuse au-delà, sans facturer) + quota par personne.
  v0.14 : l'assistant suit la politique du compte et de l'entreprise : identité lue avec la session de la
  personne (refus si compte / entreprise désactivé ou double authentification non faite), fiche des droits
  du rôle donnée à l'IA (copie vérifiée par test de js/auth.js), résumé limité aux rubriques visibles par
  le rôle, options de la boule selon le rôle, conversation effacée au changement de compte.

- v0.15 : le magasinier ne voit plus le budget, les dépenses ni les montants des achats (règle du serveur et
  écrans) ; les droits changés par la direction (affectation à un chantier, rôle) arrivent en temps réel sur le
  téléphone de la personne, qui recharge alors exactement ce qu'elle a le droit de voir (et retire le reste).

- v0.19 : messagerie chiffrée **de bout en bout** (comme WhatsApp) : chaque appareil a sa paire de clés ECDH P-256
  (clé privée non exportable, jamais envoyée) ; chaque message a sa propre clé AES-256-GCM, emballée pour chaque
  appareil des participants (HKDF-SHA256) ; les pièces jointes sont chiffrées avec la même clé. Le serveur ne voit
  que du chiffré. Code de sécurité de 60 chiffres pour vérifier son interlocuteur. Modification 15 min, suppression
  pour tous 48 h, 3 épingles, 5 appareils par compte : imposés par le serveur. Limites : pas de double ratchet,
  un nouvel appareil ne lit pas l'ancien historique chiffré, message en clair (signalé) si un participant n'a pas de clé.
  Comparaison avec WhatsApp, Signal, Teams et les logiciels BTP : `docs/Dossier_technique_Build_Tracking_Pro.pdf`
  (généré par `scripts/generer-pdf-dossier.py`).

## 3. Traçabilité

- **Journal d'audit du serveur** (non modifiable) : comptes, accès support, chaque création / modification /
  suppression de document avec l'ancienne et la nouvelle valeur. Lisible par le DG et la DAF (écran
  « Historique ») et par les concepteurs.
- **Journal de sécurité des concepteurs** : connexions, appareils, actions sensibles.
- **Diagnostic des appels** (technique, sans contenu).

## 4. Application web

- Politique de sécurité du contenu (CSP) : aucun script écrit dans la page, seuls l'application et les
  serveurs Supabase sont autorisés. Textes saisis par les utilisateurs toujours « échappés » avant affichage.
- Page « Vérification de sécurité » (Cloudflare Turnstile) avant l'application, redemandée après 30 minutes
  déconnecté de son compte (v0.11) ; c'est le serveur qui contrôle le jeton (la page seule ne suffirait pas).
- Anti-robot Cloudflare Turnstile sur l'écran « code entreprise » et la connexion (v0.10), en plus de la
  limite de 20 essais par adresse IP et du blocage après 5 échecs.
- Sauvegarde chiffrée CHAQUE NUIT dans Cloudflare R2 (Europe), copies non effaçables pendant 30 jours (v0.10).
- Fichier `_headers` prêt pour un hébergement avec en-têtes (anti-clickjacking, HSTS...).
- Contrôles automatiques sur GitHub (`.github/workflows/securite.yml`) et tests de bout en bout (`tests/`).

## 5. Ce qui reste à faire (hors code)

| Action | Qui | Coût |
|---|---|---|
| Passer le dépôt GitHub en **privé** et héberger l'application sur **Cloudflare Pages** (avec `_headers`) | Concepteurs | Gratuit (GitHub Pages ne fonctionne pas avec un dépôt privé gratuit) |
| Offre **Supabase Pro** avant les vraies données (sauvegardes quotidiennes, protection des mots de passe divulgués, durée de session limitée, pas de mise en pause) | Concepteurs | ≈ 25 $/mois |
| Créer les 5 secrets GitHub de la sauvegarde de nuit (voir `supabase/README.md`) + essai de restauration chaque trimestre | Concepteurs | Gratuit (R2 ≤ 10 Go) |
| Turnstile : mettre la clé secrète dans Supabase (fonction + Authentication → Attack Protection) | Concepteurs | Gratuit |
| Double authentification sur GitHub, Supabase, Cloudflare et les e-mails des concepteurs | Chaque concepteur | Gratuit |
| Faire configurer la double authentification par NGEB et KNH | NGEB, KNH | Gratuit |
| Relais d'appel pour la démonstration : ajouter `CLOUDFLARE_TURN_KEY_ID` et `CLOUDFLARE_TURN_API_TOKEN` dans les secrets du projet `build-tracking-pro-test` | Concepteurs | Gratuit |
| Juriste (loi n° 2024/017, contrats, hébergement en France) et test d'intrusion | Concepteurs | Voir l'audit |
| Signer la charte (`docs/CHARTE_SECURITE.md`), connaître le plan d'incident (`docs/PLAN_INCIDENT.md`) | Toute l'équipe | Gratuit |

## 6. Limites connues

- Quelqu'un qui utilise un téléphone **déverrouillé**, application ouverte, voit ce que le compte voit :
  d'où le verrouillage du téléphone (charte) et la déconnexion automatique.
- Sans l'offre Pro, une session volée (par exemple par un logiciel espion sur le téléphone) reste valable
  tant qu'elle n'est pas déconnectée : la durée maximale de session n'est réglable qu'avec l'offre Pro.
- Le contrôle du VRAI type des fichiers reçus et l'antivirus ne sont pas encore en place (envoi direct au
  stockage) : les types sont limités à des formats sûrs, et aucun fichier n'est exécuté par l'application.
