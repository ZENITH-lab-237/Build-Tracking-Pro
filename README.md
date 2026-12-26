# Build Tracking Pro — Prototype V1 (version 0.9)

*(anciennement **AGENTA BTP**)*

Application de gestion pour les entreprises de BTP au Cameroun. Premier partenaire pilote : SCCP.
Elle fonctionne sur téléphone, **même sans réseau**, et vise à remplacer les fichiers Excel, les cahiers et les messages WhatsApp.

> ⚠️ **Prototype.** L'entreprise DEMO est fictive (serveur de démonstration séparé). Avant les vraies données
> d'un client : faire les actions restantes de `docs/SECURITE.md` (offre Supabase Pro, dépôt privé, juriste, test d'intrusion).

**Application en ligne :** https://build-tracking-pro.pages.dev (depuis la v0.21 ; ancienne adresse GitHub Pages en cours d'abandon : voir `docs/DEMENAGEMENT.md`)

**Applications natives Windows (.exe) et Android (.apk)** : Flutter + cœur de sécurité en C (Mbed TLS), tous les
modules, mêmes serveurs et mêmes comptes que le web. Construites par GitHub Actions (« Applications natives »).
Voir `docs/NATIF.md`.

## Nouveautés des versions 0.8 et 0.9 : corrections de l'audit de sécurité

- **Tous les modules sur le serveur** (chantiers, budget, dépenses, achats, stocks, rapports, signalements) :
  chaque téléphone ne reçoit que ce que son rôle peut voir ; les droits et les règles métier (seuils de
  validation, circuit des achats) sont vérifiés par le serveur ; synchronisation en temps réel, file hors
  ligne, conflits détectés. Le DG copie les données de son téléphone à la première connexion.
- **Plus de compte « maintenance » au mot de passe partagé** : un concepteur n'entre dans une entreprise que
  par un **accès support** demandé avec un motif et **accordé par le DG** (durée limitée, journalisé).
- **Journal d'audit du serveur** non modifiable (« Historique » pour le DG et la DAF).
- **Double authentification au choix** dans « Mon compte » (exigée par le serveur une fois activée) ;
  obligatoire pour les concepteurs et la maintenance.
- **Téléphone** : données chiffrées (AES-GCM), effacées à la déconnexion ou si le compte est désactivé,
  inutilisables après 72 h sans serveur ; mots de passe locaux à 600 000 itérations.
- **Deux serveurs** : production (vraies entreprises, concepteurs) et démonstration (DEMO).
- Contrôles serveur : pièces jointes, mot de passe temporaire, essais du code entreprise, relais d'appel,
  canal de présence privé ; politique de sécurité du contenu (CSP) ; tests automatiques (`tests/`).
- Documents : `docs/SECURITE.md`, plan d'incident, charte, registre des traitements, modèle de politique
  de confidentialité.

## Nouveautés de la version 0.7 : sécurité des concepteurs et appels vocaux

- **Double authentification obligatoire pour les concepteurs** : mot de passe **+ code à 6 chiffres** d'une application
  d'authentification (Google Authenticator, Microsoft Authenticator, 2FAS). À la première connexion, un QR code s'affiche à scanner.
  C'est le **serveur** qui l'exige (jeton « aal2 ») : un mot de passe volé ne suffit plus.
- **Pas d'accès hors ligne** à l'espace concepteurs, **déconnexion après 10 minutes** sans activité, 5 codes faux = déconnexion.
- **Journal de sécurité** (espace concepteurs) : chaque connexion (appareil, adresse IP) et chaque action sensible
  (création d'entreprise, suspension, accès DG, réinitialisation).
- **Téléphone perdu** : un *autre* concepteur réinitialise la double authentification ; la personne scanne un nouveau QR code.
- **Appels vocaux** dans les conversations directes (bouton téléphone en haut de la conversation) : sonnerie et vibration,
  décrocher / refuser, couper le micro, durée. Mêmes règles hiérarchiques que les messages (vérifiées par le serveur).
  L'audio va directement d'un téléphone à l'autre, chiffré. Les appels laissent une trace : « Appel vocal · 2:14 », « Appel manqué », « Appel refusé ».
  **0.7.1** : relais d'appel (TURN) pour les réseaux qui empêchent la connexion directe — **à activer** une fois
  (compte Cloudflare gratuit, voir `supabase/README.md`), message clair si la connexion échoue, diagnostic de chaque appel.

## Nouveautés de la version 0.6 : espace concepteurs, filiales, messagerie animée

- **Espace concepteurs** (code spécial + comptes concepteurs, voir le PDF privé `prive/Acces_concepteurs_...pdf`) :
  vous seuls créez les entreprises clientes, les reliez à leur maison mère, les suspendez, redonnez l'accès d'un DG.
  Vous fonctionnez indépendamment des clients ; **aucune entreprise cliente, pas même DEMO, ne peut créer d'entreprise** (vérifié par le serveur).
- **Maisons mères et filiales** : relier des entreprises ouvre la discussion « **Direction du groupe** » (DG, DAF, directeurs techniques).
- **Messagerie optimisée** : liste des conversations en une seule requête, 60 derniers messages puis « Messages précédents »,
  ajout des nouveaux messages sans tout redessiner, envoi immédiat à l'écran (« Envoi… » puis confirmé).
- **Messagerie vivante** : présence (point vert, « En ligne »), « en train d'écrire… » avec points animés, arrivée des bulles en douceur,
  bulles regroupées, conversations qui s'illuminent à l'arrivée d'un message, bouton « nouveaux messages », onde sonore pendant l'enregistrement
  vocal, ouverture glissée sur téléphone. Animations coupées si le téléphone demande moins d'animations.

## Nouveautés de la version 0.5 : serveur Supabase (messagerie entre téléphones)

- **Messagerie réelle** : les messages, vocaux et documents arrivent sur le téléphone du destinataire, **en temps réel**.
- **Règles hiérarchiques vérifiées par le serveur** : même en contournant l'application, un chef de chantier ne peut pas écrire au DG.
- **Code entreprise et comptes partagés** : une entreprise ou un compte créé sur un téléphone fonctionne sur tous les autres ;
  un mot de passe changé sur un téléphone est valable partout ; le mot de passe temporaire doit être changé quel que soit l'appareil.
- **Hors ligne** : les messages écrits sans réseau partent au retour de la connexion ; les dernières conversations restent lisibles.
- Gestion des comptes et création d'entreprises clientes recopiées sur le serveur (fonction serveur `gerer-comptes`).
- Détails : `supabase/README.md`. Les autres modules restent pour l'instant sur l'appareil.

## Nouveautés de la version 0.4 : messagerie interne

- **Conversations directes** et **groupes automatiques** (un groupe par chantier, un groupe Direction).
- **Messages vocaux** (micro du téléphone, 3 min max), **photos** et **documents** : PDF, Word, Excel, PowerPoint, texte, CSV (10 Mo max). Liste fermée de types pour la sécurité (pas de .html, .svg, programmes).
- **Fond de conversation au nom de l'entreprise** (sigle en filigrane, couleur de l'entreprise).
- Accusés de lecture, pastille des messages non lus, recherche.
- **Règles hiérarchiques** (`js/messagerie-regles.js`) : on écrit à son niveau et en dessous, on remonte de 2 niveaux au maximum. Les ouvriers et chefs de chantier **ne peuvent pas écrire au Directeur général** ; le **secrétariat de direction** sert de relais ; sur le terrain, on n'écrit qu'aux collègues de ses chantiers ; on peut toujours répondre à un supérieur qui a ouvert la conversation.
- Depuis la version 0.5, les messages passent par le serveur Supabase (mode local de secours si le serveur est injoignable).

## Nouveautés de la version 0.3 : plusieurs entreprises clientes

- **Code entreprise** demandé au premier lancement, puis **mémorisé automatiquement** sur l'appareil.
- **Une base de données par entreprise** : comptes, chantiers, logo et réglages ne se mélangent jamais.
- **Création d'une entreprise cliente** depuis la console de maintenance : code, raison sociale, sigle. L'application prépare le compte du Directeur général (mot de passe temporaire), une copie du compte de maintenance et le catalogue de départ.
- « Changer d'entreprise » sur l'écran de connexion et dans « Mon compte ».
- Code de l'entreprise de démonstration : **`DEMO`** (ses données des versions précédentes sont conservées).
- Nouveau logo de l'application (dossier `logo/`).

## Nouveautés de la version 0.2

- **Nouvelle interface** : barre latérale sur ordinateur, barre du bas sur téléphone, icônes vectorielles, police Inter intégrée (fonctionne hors ligne), **thème sombre**, fenêtres de dialogue intégrées (plus de fenêtres du navigateur).
- **Vraie connexion** par identifiant et mot de passe : empreintes PBKDF2 (aucun mot de passe en clair), blocage après 5 échecs, déconnexion après 30 min, mot de passe temporaire à changer à la première connexion.
- **20 comptes** couvrant toutes les fonctions de l'entreprise, y compris les équipes de chantier et un **compte privé de maintenance** pour les développeurs.
- **Gestion des comptes** (DG et maintenance) : création, rôles, chantiers, désactivation, déblocage, réinitialisation du mot de passe.
- **Profil de l'entreprise** (maintenance) : raison sociale, coordonnées, NIU, RCCM, **logo** et **couleur** de l'interface.
- **Console de maintenance** : santé de l'application, volume des données, synchronisation, erreurs techniques, analyse d'utilisation, sécurité des connexions, sauvegarde et restauration complètes.
- **Signalements** : les équipes remontent un problème, un besoin ou un risque de sécurité, avec photo ; le chef de chantier le traite.
- **Volet sécurité (QHSE)** dans le rapport journalier, avec des alertes en cas d'accident ou d'équipements de protection non portés.
- **Seuils de validation des achats par niveau**, choix du fournisseur et numéro de bon de commande, **catalogue des articles**, **photo du justificatif** des dépenses, recherche et filtres, rapports imprimés à l'en-tête de l'entreprise.
- Corrections : bandeau de mise à jour de l'application, téléchargement de fichiers neufs par le service worker, migration automatique des anciennes données de démo.

## Modules

| Module | Ce qu'il fait |
|---|---|
| Saisie hors ligne | Tout est enregistré sur le téléphone, puis envoyé quand le réseau revient (badge en haut à droite) |
| Budget et coûts | Budget prévu par lot comparé aux dépenses réelles, alertes à 80 % et 100 %, import du DQE en CSV |
| Achats | Demande → validation selon le seuil → commande → réception avec la quantité réelle (stock et dépense créés automatiquement) |
| Stocks | Stock calculé (entrées − sorties), sorties par ouvrage, alerte de stock bas, catalogue |
| Rapport journalier | Météo, effectif, travaux, incidents, sécurité, photos, GPS, impression PDF |
| Signalements | Problèmes et besoins remontés par les équipes, suivis jusqu'à leur traitement |
| Messagerie | Discussions directes et de groupe, vocaux, photos et documents, selon la hiérarchie |
| Tableau de bord | Budget consommé comparé à l'avancement, achats à valider, alertes |
| Historique | Qui a changé quoi, et quand, connexions comprises |
| Administration | Comptes, profil de l'entreprise, console de maintenance |

## Comptes de démonstration

Code entreprise : **`DEMO`**. Les identifiants et mots de passe sont dans un **PDF privé**, qui n'est jamais publié dans le dépôt :
`prive/Identifiants_comptes_demo_Build_Tracking_Pro.pdf` (dossier exclu par `.gitignore`).

| Pôle | Comptes |
|---|---|
| Direction et administration | Directeur général, DAF, Comptable, Secrétaire de direction |
| Production | Directeur technique, Directeur des travaux, 2 conducteurs de travaux, 3 chefs de chantier, Responsable QHSE |
| Logistique | Responsable des achats, Magasinier, Responsable du matériel |
| Équipes de chantier | Chef d'équipe maçons, Ferrailleur, Électricienne, Ouvrier journalier (aucun montant visible) |
| Technique | Compte privé de maintenance (développeurs) |

Pour changer tous les mots de passe :

```bash
node scripts/generer-comptes-demo.mjs        # nouveaux mots de passe + js/comptes-demo.js (empreintes seules)
python3 scripts/generer-pdf-identifiants.py  # nouveau PDF dans prive/
```

Ensuite, augmenter `VERSION_DEMO` dans `js/seed.js` pour que les appareils rechargent les comptes.

Les droits de chaque rôle sont définis à **un seul endroit** : le tableau `DROITS` dans `js/auth.js`.

## Lancer le prototype

Il faut un petit serveur web local : la connexion sécurisée (Web Crypto) et le mode hors ligne ne marchent pas quand on ouvre `index.html` par double-clic.

```bash
npm start                      # (Node.js) -> http://localhost:8000
python3 -m http.server 8000    # (Python)  -> http://localhost:8000
```

**Sur un téléphone :** ouvrir l'adresse GitHub Pages dans Chrome, puis menu ⋮ → « Ajouter à l'écran d'accueil ».

## Organisation du code

```
index.html              Squelette de la page (barre latérale, barre du haut, zone principale, barre du bas)
sw.js                   Service worker : fonctionnement sans réseau (liste de fichiers à tenir à jour)
css/styles.css          Apparence (variables de couleurs en tête du fichier)
fonts/                  Police Inter (licence OFL)
js/
  app.js                Démarrage, code entreprise, routeur (#/...), menus selon le rôle, thème
  plateforme.js         Registre des entreprises clientes et code entreprise mémorisé
  entreprises-clientes.js  Entreprises clientes et filiales (espace concepteurs)
  messagerie.js         Conversations, messages, pièces jointes, vocaux
  messagerie-regles.js  Qui peut écrire à qui (hiérarchie)
  messagerie-serveur.js Messagerie via le serveur (temps réel, fichiers, file hors ligne)
  appels.js             Appels vocaux (WebRTC) : sonnerie, écran d'appel, signalisation
  serveur.js            Connexion aux serveurs Supabase (production / démonstration), double authentification
  sync.js               Synchronisation des modules avec le serveur (file hors ligne, temps réel, conflits)
  chiffrement.js        Chiffrement des données gardées sur le téléphone
  support.js            Accès support des concepteurs, journal d'audit, conservation des messages
  secours.js            Écran de secours si l'application ne démarre pas
  vendor/supabase.js    Bibliothèque Supabase (licence MIT), livrée avec l'application
  auth.js               Rôles, droits, connexion, mots de passe, session
  comptes-demo.js       Comptes de démo (généré ; empreintes seulement)
  db.js                 Base locale IndexedDB (bas niveau)
  store.js              Accès aux données + historique + file de synchronisation
  sync.js               Réseau et envoi de la file d'attente
  metier.js             Calculs BTP : budget, stock, réception, alertes
  entreprise.js         Profil de l'entreprise (nom, logo, couleur)
  ui.js                 Fenêtres de dialogue
  icones.js             Icônes SVG
  images.js             Réduction des photos
  export.js             Import / export CSV compatible Excel
  diagnostic.js         Journal technique des erreurs
  seed.js               Données de démonstration fictives
  utils.js, version.js  Outils communs, numéro de version
  views/                Un fichier par écran
scripts/                Génération des comptes et du PDF des identifiants
supabase/               Serveur : structure SQL, règles RLS, fonction serveur gerer-comptes
docs/                   Architecture, modèle de données, guide de test terrain
```

Aucune bibliothèque externe, aucune étape de compilation. Le code est commenté en français pour qu'un autre développeur puisse le relire.

## Publier une nouvelle version

1. Augmenter `VERSION_APP` dans `js/version.js` **et** `VERSION` dans `sw.js`.
2. Ajouter tout nouveau fichier à la liste `FICHIERS` de `sw.js`.
3. Pousser sur `main` : GitHub Pages publie en 1 à 2 minutes. Les téléphones affichent alors « Une nouvelle version est disponible ».

## Limites connues

- Voir `docs/SECURITE.md` (section « Limites connues ») et les actions restantes (offre Supabase Pro, dépôt privé...).
- Les photos des rapports sont stockées dans les documents du serveur (prochaine étape : stockage de fichiers dédié).
- Paie, pointage, CNPS, Mobile Money, engins, sous-traitants et situations de travaux sont prévus pour la **V2 et la V3**.
