# Build Tracking Pro — Prototype V1

*(anciennement **AGENTA BTP**)*

Application de gestion pour les entreprises de BTP au Cameroun. Premier partenaire pilote : SCCP.
Elle fonctionne sur téléphone, **même sans réseau**, et vise à remplacer les fichiers Excel, les cahiers et les messages WhatsApp.

> ⚠️ **Prototype de démonstration.** Les données sont **fictives** et restent sur l'appareil.
> Il sert à tester les écrans et les parcours avec les équipes de SCCP **avant** de brancher Firebase.
> Ne saisissez aucune vraie donnée tant que la sécurité n'a pas été relue (voir `firebase/firestore.rules`).

## Ce que contient la V1

| Module | Ce qu'il fait | Écran |
|---|---|---|
| Saisie hors ligne | Tout est enregistré sur le téléphone, puis envoyé quand le réseau revient (badge en haut à droite) | partout |
| 💰 Budget et coûts | Budget prévu par lot comparé aux dépenses réelles, alertes à 80 % et 100 %, import du DQE en CSV | Chantier → Budget / Dépenses |
| 🛒 Achats | Demande → validation (seuil par rôle) → commande → réception avec quantité réelle | Achats |
| 📦 Stocks | Stock calculé (entrées − sorties), sorties par ouvrage, alerte de stock bas | Stock |
| 📝 Rapport journalier | Météo, effectif, travaux, incidents, photos réduites, position GPS, impression PDF | Rapports |
| 📊 Tableau de bord | Budget consommé comparé à l'avancement, chantiers qui dérapent, alertes | Tableau |
| 🕘 Historique | Qui a changé quoi, et quand | Historique |
| ⬇️ Export Excel | Budget, dépenses, stock, achats, tableau de bord, historique | boutons « Excel » |

### Rôles de démonstration

| Profil | Voit | Peut |
|---|---|---|
| 👔 Direction | tout, marges comprises | valider tous les achats, créer des chantiers, gérer les équipes |
| 🧮 Comptable | tout, marges comprises | saisir et exporter les dépenses, consulter l'historique |
| 📐 Conducteur de travaux | ses chantiers | modifier le budget, valider les achats ≤ 500 000 FCFA |
| 👷 Chef de chantier | ses chantiers | rapport du jour, dépenses, demandes d'achat, sorties de stock, réceptions |
| 📦 Magasinier | ses chantiers | demandes, commandes, réceptions, mouvements de stock |

Les droits sont définis à **un seul endroit** : le tableau `DROITS` dans `js/auth.js`.

## Lancer le prototype

Il faut un petit serveur web local : les modules JavaScript et le mode hors ligne ne fonctionnent pas quand on ouvre simplement le fichier `index.html` par double-clic.

```bash
# Au choix :
npm start                      # (Node.js installé) -> http://localhost:8000
python3 -m http.server 8000    # (Python installé) -> http://localhost:8000
```

Puis ouvrir `http://localhost:8000` et choisir un profil.

**Sur un téléphone :** le mode hors ligne et l'installation exigent le **HTTPS**. Le plus simple est de publier le dossier sur Firebase Hosting (projet de **test**) avec `firebase deploy --only hosting`, puis d'ouvrir l'adresse sur le téléphone et de faire « Ajouter à l'écran d'accueil ».

**Tester le hors-ligne :** menu « Plus » → « Simuler l'absence de réseau », ou mode avion sur le téléphone, ou Chrome DevTools → Network → Offline.

## Organisation du code

```
index.html              Point d'entrée (squelette de la page)
manifest.webmanifest    Rend l'application installable
sw.js                   Service worker : fonctionnement sans réseau
css/styles.css          Apparence (mobile d'abord, gros boutons)
js/
  app.js                Démarrage, routeur (#/...), menu du bas par rôle
  auth.js               Connexion (démo), rôles et droits
  db.js                 Base locale IndexedDB (bas niveau)
  store.js              Accès aux données + historique + file de synchro
  sync.js               Détection du réseau, envoi de la file d'attente
  metier.js             Calculs BTP : budget, stock, réception, alertes
  export.js             Import / export CSV compatible Excel
  seed.js               Données de démonstration fictives
  utils.js              Formatage FCFA, dates, sécurité de l'affichage
  views/                Un fichier par écran
firebase/               Brouillon des règles de sécurité (Firestore, Storage)
docs/                   Architecture, modèle de données, guide de test terrain
```

Aucune bibliothèque externe, aucune étape de compilation : chaque fichier se lit tel quel. Le code est commenté en français pour qu'un autre développeur puisse le relire.

## Documentation

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) : comment les morceaux s'articulent, et le plan de passage à Firebase
- [`docs/MODELE_DONNEES.md`](docs/MODELE_DONNEES.md) : les collections et leurs champs
- [`docs/GUIDE_TEST_TERRAIN.md`](docs/GUIDE_TEST_TERRAIN.md) : scénarios à faire jouer aux équipes de SCCP

## Ce qui n'est pas encore fait (volontairement)

- Vraie connexion (Firebase Authentication) et vrai serveur (Firestore). La synchronisation est **simulée**.
- Paie et pointage, CNPS, Mobile Money, engins, sous-traitants, situations de travaux : prévus pour la **V2 et la V3**.
- Notifications SMS / WhatsApp.
