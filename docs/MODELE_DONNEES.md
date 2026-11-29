# Modèle de données

Chaque collection correspond à une future collection Firestore. Tous les documents ont en plus :
`id`, `creeLe`, `creePar`, `modifieLe`, `modifiePar` (remplis automatiquement par `store.js`).

| Collection | Champs principaux | Qui lit | Remarque |
|---|---|---|---|
| `parametres` | doc `entreprise` : `raisonSociale`, `sigle`, `slogan`, `adresse`, `ville`, `telephone`, `email`, `niu`, `rccm`, `couleur`, `logo` (data URL) | tous | modifié par le compte de maintenance |
| `utilisateurs` | `identifiant`, `nom`, `fonction`, `role`, `chantiers[]`, `actif`, `mdp{algo, iterations, sel, hash}`, `doitChangerMdp`, `tentativesEchouees`, `bloqueJusqua`, `derniereConnexion`, `jetonSession` | soi-même, DG, maintenance | `chantiers` = chantiers dont la personne est membre. Avec Firebase Auth, `mdp` et `jetonSession` disparaîtront |
| `chantiers` | `nom`, `client`, `ville`, `dateDebut`, `dateFinPrevue`, `statut`, `avancement` (%) | membres | statut : `preparation`, `en_cours`, `suspendu`, `termine` |
| `marges` 🔒 | `chantierId`, `montantMarche`, `margePrevuePct` | direction, comptable | **séparé** du chantier : les règles protègent un document entier |
| `lignesBudget` | `chantierId`, `libelle`, `lot`, `montantPrevu`, `ordre` | membres | une ligne par lot du DQE |
| `depenses` | `chantierId`, `ligneBudgetId`, `date`, `libelle`, `montant`, `fournisseur`, `justificatif?` (photo), `demandeAchatId?` | membres | le coût « réel » = somme des dépenses |
| `articles` | `nom`, `unite`, `seuilAlerte`, `prixRef`, `actif` | tous sauf équipes | catalogue commun (un article retiré reste dans l'historique) |
| `mouvementsStock` | `chantierId`, `articleId`, `type` (`entree`/`sortie`), `quantite`, `date`, `motif` | membres | jamais modifié : on corrige par un mouvement inverse |
| `demandesAchat` | `numero`, `chantierId`, `articleId`, `ligneBudgetId`, `quantite`, `prixUnitaireEstime`, `statut`, `validePar`, `fournisseur`, `numeroBC`, `quantiteRecue`, `prixUnitaireReel`, `numeroBL` | membres | statut : `en_attente` → `validee`/`refusee` → `commandee` → `livree` |
| `rapports` | `chantierId`, `date`, `meteo`, `effectif`, `travaux`, `incidents`, `securite{epi, balisage, accident, observations}`, `photos[]`, `position{lat,lng,precision}`, `auteurId` | membres | non modifiable une fois envoyé (valeur de preuve) |
| `signalements` | `chantierId`, `type` (`materiel`/`besoin`/`securite`/`autre`), `urgence`, `titre`, `description`, `photos[]`, `statut` (`ouvert`/`traite`), `reponse`, `traitePar`, `auteurId` | membres | remontés par les équipes |
| `conversations` | `type` (`directe`/`groupe`), `participants[]`, `ouvertePar`, `nom`, `sousTitre`, `chantierId`, `dernierMessageLe` | participants | groupes `grp_<chantier>` et `grp_direction` créés automatiquement |
| `messages` | `conversationId`, `auteurId`, `texte`, `pieces[{nom, type, taille, genre (image/document/audio), blob, duree}]`, `envoyeLe`, `luPar[]` | participants | pas de trace dans l'historique (confidentialité, lisibilité) ; un message n'est jamais modifié, seul `luPar` change |
| `journal` | `date`, `utilisateurId`, `utilisateurNom`, `action` (`creation`, `modification`, `suppression`, `connexion`, `echec_connexion`), `collection`, `docId`, `chantierId`, `description` | DG, DAF, comptable, maintenance | ajout seulement, jamais de modification |
| `fileSync` | `collection`, `docId`, `operation`, `envoye`, `envoyeLe` | (local) | file d'attente du téléphone, pas une collection serveur |

## Calculs (dans `js/metier.js`)

- **Budget consommé (%)** = somme des dépenses ÷ budget prévu.
- **Dérapage** : le % de budget consommé dépasse l'avancement physique de plus de 10 points.
- **Stock** = somme des entrées − somme des sorties ; il est « bas » quand il est ≤ `seuilAlerte`.
- **Réception d'une commande** : elle crée en une seule fois une entrée de stock (quantité reçue) et une dépense (quantité × prix facturé). L'écart avec la quantité commandée est affiché.

## Seuils à valider avec SCCP

| Paramètre | Valeur du prototype | Fichier |
|---|---|---|
| Alerte budget | 80 % | `metier.js` |
| Écart de dérapage | 10 points | `metier.js` |
| Alerte « pas de rapport » | 2 jours | `metier.js` |
| Validation d'achat | conducteur ≤ 500 000 · dir. travaux ≤ 2 M · dir. technique ≤ 5 M · DAF et DG sans limite (FCFA) | `auth.js` |
| Blocage après échecs de connexion | 5 essais → 5 min | `auth.js` |
| Longueur minimale du mot de passe | 10 caractères (majuscule, minuscule, chiffre, symbole) | `auth.js` |
| Déconnexion automatique | 30 min d'inactivité | `auth.js` |

## Alertes calculées (`calculerAlertes`)

Lignes de budget ≥ 80 % ou ≥ 100 % · dérapage (budget > avancement + 10 pts) · stock bas · pas de rapport depuis 2 jours ·
achats à valider · achats validés non commandés depuis 3 jours · accident ou équipements de protection non portés sur 7 jours.

## Règles de la messagerie (`js/messagerie-regles.js`)

| Niveau | Rôles |
|---|---|
| 1 | Directeur général |
| 2 | DAF, Directeur technique, Secrétaire de direction |
| 3 | Directeur des travaux, Comptable, Achats, QHSE, Matériel |
| 4 | Conducteur de travaux |
| 5 | Chef de chantier, Magasinier |
| 6 | Équipes de chantier |
| — | Maintenance (support : joignable par tous) |

On écrit à son niveau et en dessous ; on remonte de 2 niveaux maximum ; le secrétariat est joignable par tous sauf les équipes ;
entre niveaux 4 à 6, seulement avec les collègues de ses chantiers ; on peut toujours répondre à une conversation ouverte par l'autre.
