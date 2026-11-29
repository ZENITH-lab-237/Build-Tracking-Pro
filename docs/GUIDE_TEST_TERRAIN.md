# Guide de test avec les équipes de SCCP

Objectif : vérifier que l'outil est **plus rapide qu'un cahier** et qu'il respecte les habitudes réelles. Notez le temps mis, les hésitations et les remarques mot pour mot.

Avant chaque séance, connectez-vous avec le compte de maintenance, ouvrez « Maintenance » et touchez « Réinitialiser les données de démo ».
Chaque testeur reçoit **sa ligne** du PDF des identifiants (dossier `prive/`, non publié).

## Scénarios par rôle

### 👷 Chef de chantier (compte `chef.nkoulou`)
1. Faire le **rapport du jour** : météo, effectif, travaux, 2 photos. *Temps visé : moins de 2 minutes.*
2. **Sortir 20 sacs de ciment** pour un ouvrage.
3. Faire une **demande d'achat** urgente de fer HA 12.
4. Refaire les étapes 1 et 2 **en mode avion**, puis réactiver le réseau : le badge doit passer à « ✅ Synchronisé ».

### 📦 Magasinier (compte `magasin`)
1. **Réceptionner** la commande DA-0003 avec une quantité **différente** de la commande (ex. 75 au lieu de 80).
2. Vérifier que l'écart s'affiche, que le stock a augmenté et que la dépense apparaît dans le chantier.

### 📐 Conducteur de travaux (compte `conducteur.fotso`)
1. Constater que les demandes de plus de 500 000 FCFA sont réservées à un niveau supérieur (directeur des travaux, directeur technique, DAF ou DG).
2. **Importer un budget** : bouton « Modèle d'import », remplir le fichier dans Excel, puis le réimporter.
3. Mettre à jour l'**avancement** d'un chantier.

### 👔 Direction (compte `dg`)
1. Lire le **tableau de bord** : quel chantier dérape ? Pourquoi ?
2. Valider ou refuser la demande DA-0001.
3. Exporter le tableau de bord vers Excel.

### 🧮 Comptable (compte `comptable`)
1. Exporter les dépenses d'un chantier et les ouvrir dans Excel (accents et montants corrects ?).
2. Consulter l'**historique** : retrouver qui a fait la dernière sortie de stock.

### 👷 Équipe de chantier (compte `equipe.mvondo`)
1. Envoyer un **signalement** « Bétonnière en panne » avec une photo. *Temps visé : moins de 30 secondes.*
2. Vérifier qu'aucun montant n'apparaît nulle part.

### 🛡️ QHSE (compte `qhse`)
1. Lire les rapports du jour et repérer ceux où les équipements de protection n'étaient pas portés.
2. Traiter un signalement de sécurité.

### 🔧 Maintenance (compte `dev.maintenance`)
1. Remplacer le logo et la couleur dans « Entreprise », puis vérifier le rendu sur l'écran de connexion et sur un rapport imprimé.
2. Créer un compte, noter le mot de passe temporaire, se connecter avec et changer le mot de passe.
3. Télécharger une sauvegarde complète.

## Vérifications de sécurité (affichage)
- 5 mauvais mots de passe bloquent le compte 5 minutes.
- Le chef de chantier **ne voit pas** les chantiers dont il n'est pas membre.
- Seuls le DG, la DAF et la comptable voient le bloc 🔒 « Données confidentielles » (marges).
- Les équipes de chantier ne voient aucun montant ; le compte de maintenance ne voit pas les chiffres de l'entreprise.
- Rappel : ces contrôles sont faits par l'écran. La vraie protection viendra des règles Firestore, à tester avec l'émulateur.

## Questions à poser après chaque test
- Qu'est-ce qui vous a ralenti ?
- Quel mot ou quel écran n'était pas clair ?
- Qu'est-ce qui manque pour que vous l'utilisiez demain à la place du cahier ou de WhatsApp ?
- **Quel problème vous coûte le plus aujourd'hui** : l'argent perdu sur les chantiers, les stocks, la paie ou les retards de facturation ?
