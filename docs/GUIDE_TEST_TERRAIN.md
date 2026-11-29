# Guide de test avec les équipes de SCCP

Objectif : vérifier que l'outil est **plus rapide qu'un cahier** et qu'il respecte les habitudes réelles. Notez le temps mis, les hésitations et les remarques mot pour mot.

Avant chaque séance : menu « Plus », puis « Réinitialiser les données de démo ».

## Scénarios par rôle

### 👷 Chef de chantier (profil « Paul »)
1. Faire le **rapport du jour** : météo, effectif, travaux, 2 photos. *Temps visé : moins de 2 minutes.*
2. **Sortir 20 sacs de ciment** pour un ouvrage.
3. Faire une **demande d'achat** urgente de fer HA 12.
4. Refaire les étapes 1 et 2 **en mode avion**, puis réactiver le réseau : le badge doit passer à « ✅ Synchronisé ».

### 📦 Magasinier (profil « Thierry »)
1. **Réceptionner** la commande DA-0003 avec une quantité **différente** de la commande (ex. 75 au lieu de 80).
2. Vérifier que l'écart s'affiche, que le stock a augmenté et que la dépense apparaît dans le chantier.

### 📐 Conducteur de travaux (profil « Ing. Fotso »)
1. **Valider** une petite demande d'achat, puis constater qu'une grosse demande (plus de 500 000 FCFA) reste réservée à la direction.
2. **Importer un budget** : bouton « Modèle d'import », remplir le fichier dans Excel, puis le réimporter.
3. Mettre à jour l'**avancement** d'un chantier.

### 👔 Direction (profil « M. Ekotto »)
1. Lire le **tableau de bord** : quel chantier dérape ? Pourquoi ?
2. Valider ou refuser la demande DA-0001.
3. Exporter le tableau de bord vers Excel.

### 🧮 Comptable (profil « Mme Ngo Bassa »)
1. Exporter les dépenses d'un chantier et les ouvrir dans Excel (accents et montants corrects ?).
2. Consulter l'**historique** : retrouver qui a fait la dernière sortie de stock.

## Vérifications de sécurité (affichage)
- Le chef de chantier **ne voit pas** les chantiers dont il n'est pas membre.
- Seuls la direction et le comptable voient le bloc 🔒 « Données confidentielles » (marges).
- Rappel : ces contrôles sont faits par l'écran. La vraie protection viendra des règles Firestore, à tester avec l'émulateur.

## Questions à poser après chaque test
- Qu'est-ce qui vous a ralenti ?
- Quel mot ou quel écran n'était pas clair ?
- Qu'est-ce qui manque pour que vous l'utilisiez demain à la place du cahier ou de WhatsApp ?
- **Quel problème vous coûte le plus aujourd'hui** : l'argent perdu sur les chantiers, les stocks, la paie ou les retards de facturation ?
