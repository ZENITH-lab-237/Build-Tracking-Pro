# Serveur Supabase de Build Tracking Pro

Projet : `build-tracking-pro` (référence `trecjiqogwlsbirccqan`, région Paris `eu-west-3`, offre gratuite).
Adresse : https://trecjiqogwlsbirccqan.supabase.co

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

- `migrations/0001_structure.sql` : l'état actuel de la base (tables, fonctions, règles RLS, stockage, temps réel).
- `functions/gerer-comptes/index.ts` : la fonction serveur de gestion des comptes.

Les comptes de démonstration (entreprise `DEMO`) ont été créés avec les mots de passe du PDF privé
(empreintes bcrypt calculées localement, aucun mot de passe en clair envoyé au serveur).

## Points à surveiller

- Offre gratuite : le projet se met en pause après une période sans activité (à vérifier sur supabase.com). Il se relance depuis le tableau de bord.
- La protection contre les mots de passe divulgués (HaveIBeenPwned) n'est pas activée ; elle dépend de l'offre Supabase.
- Hébergement en Europe (Paris) : à faire valider par un juriste camerounais.
- Les autres modules (chantiers, budget, achats, stocks, rapports) sont encore sur les appareils : prochaine étape.
