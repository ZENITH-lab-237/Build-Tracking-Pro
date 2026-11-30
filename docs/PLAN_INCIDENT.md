# Plan de réponse à un incident de sécurité (1 page)

À imprimer et garder par chaque concepteur. En cas de doute : **agir d'abord, enquêter ensuite**.

## Exemples d'incidents

Téléphone perdu ou volé · mot de passe donné par erreur · connexion inconnue dans le journal de sécurité
(« nouvel appareil ») · comportement anormal (données modifiées, messages inconnus) · clé secrète publiée
par erreur · fuite de données signalée par un client.

## 1. Dans l'heure : couper l'accès

| Situation | Action |
|---|---|
| Téléphone d'un employé perdu / employé parti | Le DG : « Comptes » → le compte → **Désactiver**. Les données seront effacées du téléphone à sa prochaine connexion. |
| Téléphone d'un concepteur perdu | Un autre concepteur : espace concepteurs → Sécurité → **Réinitialiser sa double authentification** ; changer son mot de passe. |
| Mot de passe d'un employé connu d'un tiers | Le DG : « Comptes » → **Nouveau mot de passe** (temporaire). |
| Accès support d'un concepteur inutile | Le DG : « Comptes » → **Retirer l'accès**. |
| Entreprise cliente compromise | Concepteurs : espace concepteurs → l'entreprise → **Suspendre**. |
| Clé secrète Supabase ou jeton Cloudflare publiés | Supabase → Project Settings → API → **régénérer** la clé ; Cloudflare → **révoquer** le jeton puis en créer un nouveau. |

## 2. Dans la journée : comprendre

- Lire le **journal d'audit** (DG : « Historique » ; concepteurs : table `journal_audit`) et le **journal de
  sécurité** des concepteurs : qui, quoi, quand, depuis quel appareil.
- Noter les faits (heure, comptes, données touchées) dans un document daté.

## 3. Réparer

- Restaurer les données touchées : version précédente dans le journal d'audit (colonne « avant »), ou
  sauvegarde chiffrée (`scripts/sauvegarder-base.sh`, sur un projet de test d'abord).
- Corriger la cause (droit trop large, mot de passe faible...) et relancer les tests (`tests/`).

## 4. Informer

- Le **client** (DG de l'entreprise concernée) : par écrit, ce qui s'est passé, les données touchées, ce qui
  a été fait. Sans attendre d'avoir tout compris.
- Si des **données personnelles** ont fuité : selon la loi n° 2024/017, l'autorité de protection des données
  et les personnes concernées peuvent devoir être prévenues dans un délai court. **À faire préciser par le juriste.**

## Contacts (à remplir)

| Rôle | Nom | Téléphone |
|---|---|---|
| Concepteur responsable sécurité | | |
| Concepteur suppléant | | |
| Juriste | | |
| Contact SCCP (DG) | | |
