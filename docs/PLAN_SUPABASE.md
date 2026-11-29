# Plan : brancher Build Tracking Pro sur Supabase (messagerie en premier)

> **État (version 0.5)** : étapes 1 à 7 réalisées pour la messagerie, le code entreprise et les comptes
> (voir `supabase/README.md`). Reste l'étape 8 : passer les autres modules sur le serveur.

Objectif : que les messages (texte, vocaux, documents) arrivent réellement sur le téléphone du destinataire.
Supabase (offre gratuite) fournit : base PostgreSQL, comptes (Auth), stockage de fichiers (Storage) et temps réel (Realtime).

## Prérequis (à faire par le propriétaire du compte)

1. Relier le connecteur **Supabase** à Claude : https://claude.ai/customize/connectors, puis ouvrir une nouvelle session.
2. Garder le PDF des identifiants : le dossier `prive/` n'est pas dans Git et disparaît avec la session.

## Étapes prévues (via le connecteur Supabase)

1. **Projet** : créer `build-tracking-pro` (offre gratuite, région Europe la plus proche du Cameroun, par exemple Paris ou Francfort).
   Attention : un projet gratuit se met en pause après environ une semaine sans activité (à vérifier sur supabase.com).
2. **Comptes (Auth)** : connexion par e-mail technique dérivé de l'identifiant et du code entreprise
   (ex. `chef.nkoulou@demo.btp-app.example`). Pas d'inscription libre. Les comptes sont créés par une *Edge Function*
   `creer-compte`, qui utilise la clé de service côté serveur et qui n'est appelable que par le DG ou la maintenance.
3. **Tables** (migrations SQL) :
   - `entreprises(code, raison_sociale, sigle, ...)` : le registre (le code entreprise marchera sur tous les téléphones) ;
   - `profils(user_id, entreprise_code, identifiant, nom, fonction, role, niveau, chantiers[])` ;
   - `conversations(id, entreprise_code, type, nom, chantier_id, ouverte_par, dernier_message_le)` et `participants(conversation_id, user_id)` ;
   - `messages(id, conversation_id, auteur_id, texte, pieces jsonb, envoye_le)` et `lectures(message_id, user_id, lu_le)`.
4. **Sécurité (RLS)** : chaque table est réservée à l'entreprise de l'utilisateur. Les messages ne sont visibles que par les participants.
   La création d'une conversation directe respecte les règles de `js/messagerie-regles.js`, réécrites en SQL
   (fonction `peut_ecrire_a(a, b)` : niveaux, remontée de 2 niveaux maximum, secrétariat relais, chantiers communs).
5. **Fichiers (Storage)** : un bucket privé `messagerie/{entreprise}/{conversation}/...`, avec les mêmes types autorisés et la même limite de 10 Mo.
   Les fichiers sont lus par des liens signés et temporaires.
6. **Temps réel** : abonnement Realtime aux nouveaux messages des conversations de l'utilisateur.
7. **Application** : livrer `@supabase/supabase-js` dans `js/vendor/`, pour qu'il fonctionne hors ligne et sans CDN. Ensuite :
   - remplacer les fonctions de `js/messagerie.js` par des appels Supabase, sans changer l'écran ;
   - garder la file d'envoi hors ligne de `sync.js` pour les messages écrits sans réseau.
   La clé « anon/publishable » peut figurer dans le code (elle est faite pour cela) ; la clé de service, **jamais**.
8. **Ensuite** : migrer progressivement les autres modules (chantiers, budget, achats...) de la même façon.

## À valider avec l'équipe

- Le plan technique d'origine prévoyait Firebase. Avec Supabase, les règles `firebase/*.rules` deviennent des politiques RLS en SQL.
- La région d'hébergement et les règles camerounaises sur les données hébergées à l'étranger (à faire vérifier par un juriste).
