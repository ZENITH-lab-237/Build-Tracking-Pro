# Logo Build Tracking Pro

**Idée :** trois bâtiments de plus en plus hauts (un chantier qui avance, et aussi les barres d'un graphique),
reliés par une courbe de suivi orange avec ses jalons. Le dernier jalon est une cible : l'objectif atteint.

| Fichier | Usage |
|---|---|
| `logo-horizontal.svg` / `png/logo-horizontal-1600.png` | En-têtes de documents, site web, présentations (fond clair) |
| `logo-horizontal-sombre.svg` / `png/logo-horizontal-sombre-1600.png` | Même chose sur fond sombre |
| `logo-vertical.svg` / `-sombre.svg` | Affiches, écran de démarrage, réseaux sociaux |
| `logo-symbole.svg` / `png/logo-symbole-1024.png` | Icône d'application, photo de profil, favicon |
| `logo-symbole-mono.svg` | Tampon, gravure, impression une seule couleur |
| `logo-icone-maskable.svg` | Icône Android (le téléphone la découpe en rond) |
| `planche-logo.png` | Planche de présentation de toutes les versions |

**Couleurs :** bleu nuit `#0f1b2d` · orange chantier `#e8590c` · blanc `#ffffff`.
**Police du nom :** Inter ExtraBold (licence libre OFL), convertie en tracés dans les SVG.

**Règles d'usage :** garder une marge vide autour du logo au moins égale à la moitié de la hauteur du symbole ;
ne pas déformer, ne pas changer les couleurs (sauf version monochrome), ne pas poser la version claire sur un fond chargé.

**Modifier le logo :** éditer `scripts/generer-logo.py`, puis lancer
`python3 scripts/generer-logo.py` et `node scripts/exporter-logo-png.js` (met aussi à jour les icônes de l'application).

NB : ce logo est celui de l'**application**. Le logo de chaque **entreprise cliente** (ex. SCCP) se règle
dans l'application, écran « Entreprise » du compte de maintenance.
