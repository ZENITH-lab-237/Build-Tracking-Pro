# Modèle de données

Chaque collection correspond à une future collection Firestore. Tous les documents ont en plus :
`id`, `creeLe`, `creePar`, `modifieLe`, `modifiePar` (remplis automatiquement par `store.js`).

| Collection | Champs principaux | Qui lit | Remarque |
|---|---|---|---|
| `utilisateurs` | `nom`, `role`, `chantiers[]`, `actif` | soi-même, direction | `chantiers` = liste des chantiers dont la personne est membre |
| `chantiers` | `nom`, `client`, `ville`, `dateDebut`, `dateFinPrevue`, `statut`, `avancement` (%) | membres | statut : `preparation`, `en_cours`, `suspendu`, `termine` |
| `marges` 🔒 | `chantierId`, `montantMarche`, `margePrevuePct` | direction, comptable | **séparé** du chantier : les règles protègent un document entier |
| `lignesBudget` | `chantierId`, `libelle`, `lot`, `montantPrevu`, `ordre` | membres | une ligne par lot du DQE |
| `depenses` | `chantierId`, `ligneBudgetId`, `date`, `libelle`, `montant`, `fournisseur`, `demandeAchatId?` | membres | le coût « réel » = somme des dépenses |
| `articles` | `nom`, `unite`, `seuilAlerte`, `prixRef` | tous | catalogue commun |
| `mouvementsStock` | `chantierId`, `articleId`, `type` (`entree`/`sortie`), `quantite`, `date`, `motif` | membres | jamais modifié : on corrige par un mouvement inverse |
| `demandesAchat` | `numero`, `chantierId`, `articleId`, `ligneBudgetId`, `quantite`, `prixUnitaireEstime`, `statut`, `validePar`, `quantiteRecue`, `prixUnitaireReel`, `numeroBL` | membres | statut : `en_attente` → `validee`/`refusee` → `commandee` → `livree` |
| `rapports` | `chantierId`, `date`, `meteo`, `effectif`, `travaux`, `incidents`, `photos[]`, `position{lat,lng,precision}`, `auteurId` | membres | non modifiable une fois envoyé (valeur de preuve) |
| `journal` | `date`, `utilisateurId`, `utilisateurNom`, `action`, `collection`, `docId`, `chantierId`, `description` | direction, comptable | ajout seulement, jamais de modification |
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
| Validation d'achat par le conducteur | ≤ 500 000 FCFA | `auth.js` |
| Déconnexion automatique | 30 min d'inactivité | `auth.js` |
