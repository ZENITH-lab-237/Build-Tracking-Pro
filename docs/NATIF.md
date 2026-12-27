# Applications natives Windows et Android

Build Tracking Pro existe en trois versions qui partagent **les mêmes serveurs, les mêmes comptes et les mêmes données** :

| Version | Technologie | Où la trouver |
|---|---|---|
| Web (PWA) | JavaScript (modules ES), HTML, CSS | Cloudflare Pages / GitHub Pages |
| **Windows** (`.exe`) | Flutter (Dart) + cœur de sécurité en **C** | GitHub Actions → « Applications natives » → artefact `BuildTrackingPro-Installation-Windows` |
| **Android** (`.apk`) | Flutter (Dart) + cœur de sécurité en **C** | GitHub Actions → « Applications natives » → artefact `BuildTrackingPro-Android` |

Une personne peut utiliser le téléphone le matin et l'ordinateur du bureau l'après-midi : elle retrouve les mêmes
chantiers, les mêmes conversations chiffrées et les mêmes droits.

---

## 1. Les langages et leur rôle

| Langage | Rôle | Lignes (environ) |
|---|---|---|
| **Dart** (Flutter) | Écrans, animations, navigation, synchronisation, messagerie, appels | 17 600 |
| **C** | Cœur de sécurité `btp_noyau` : hasard, SHA-256, PBKDF2, HKDF, AES-256-GCM, P-256 (ECDH), contrôle du contenu réel des fichiers, solidité des mots de passe et des PIN. Il s'appuie sur **Mbed TLS** (bibliothèque C de référence, Linux Foundation / Arm) | 700 (+ Mbed TLS) |
| **Python** | Outils : génération et vérification des droits identiques au web (`generer_droits.py`), vérification du cœur C (`verifier_noyau.py`) | 140 |
| JavaScript (Node) | Tests de compatibilité : le vrai code web est exécuté pour comparer ses résultats à ceux du natif (chiffrement de bout en bout, règles de la messagerie, calculs des ventes) | 150 |
| Kotlin / C++ | Quelques lignes pour Android (`FLAG_SECURE`) et Windows (fenêtre exclue des captures) | 60 |

**Pourquoi Dart pour les écrans ?** Écrire des écrans animés directement en C ou en Python serait possible mais
bien moins sûr et bien plus long. Flutter fournit des interfaces fluides à 60/120 images par seconde sur Windows comme
sur Android, avec un seul code. **Tout ce qui touche à la sécurité est en revanche calculé en C**, par le cœur
`btp_noyau`, appelé directement depuis Dart (FFI) : aucune bibliothèque de chiffrement Dart n'est utilisée.

---

## 2. Organisation du dossier `natif/`

```
natif/
├── lib/
│   ├── main.dart                 démarrage, journal des erreurs techniques
│   ├── app.dart                  thème, couleur de l'entreprise, aiguillage selon l'état de la session
│   ├── config.dart               adresses des serveurs et clés PUBLIQUES (aucune clé secrète)
│   ├── securite/
│   │   ├── coffre.dart           coffre local chiffré (AES-256-GCM, clés dans Android Keystore / Windows DPAPI)
│   │   ├── deverrouillage.dart   PIN, empreinte / visage / Windows Hello, code à 6 chiffres
│   │   ├── antirobot.dart        Cloudflare Turnstile (fenêtre verrouillée sur Android, navigateur sur Windows)
│   │   └── e2e.dart              chiffrement de bout en bout, identique à js/e2e.js
│   ├── services/                 serveur (Supabase), session (connexion, verrouillage, inactivité)
│   ├── donnees/                  dépôt hors ligne + synchronisation, métier, ventes, documents,
│   │                             messagerie, appels, assistant IA, droits (généré depuis js/auth.js)
│   ├── outils/                   formats, photos, PDF, exports, journal des erreurs
│   └── ui/                       thème, composants animés, coquille (menus), écrans
├── paquets/btp_noyau/            cœur de sécurité en C (+ Mbed TLS, tests C et vecteurs Web Crypto)
├── outils/                       scripts Python et Node (droits, références, captures)
├── test/                         tests automatiques (compatibilité avec le web, sauvegarde, anti-robot…)
├── android/  windows/  linux/    projets de chaque système (Linux sert seulement aux captures et aux tests)
```

---

## 3. Modules disponibles

Tous les modules de la version web sont présents, avec les mêmes droits par rôle :

- Connexion : code entreprise, anti-robot, mot de passe, double authentification, changement du mot de passe temporaire,
  connexion rapide (PIN, empreinte / visage / Windows Hello, code à 6 chiffres), verrouillage après inactivité.
- Tableau de bord, accueil, chantiers et étapes, budget et dépenses (avec justificatifs), achats, stock, rapports
  journaliers, signalements, documents, historique, comptes et accès support, mon compte.
- Ventes : produits, tarifs, clients, ventes, livraisons, encaissements, factures et bons en PDF.
- **Messagerie façon WhatsApp** : conversations directes et de chantier, chiffrement de bout en bout compatible avec le
  web, ✓ / ✓✓ / ✓✓ bleus, « écrit… », présence, réponses citées, réactions, épinglés, modification (15 min),
  suppression pour tous (48 h), transfert, recherche, photos, documents, **messages vocaux**, code de sécurité.
- **Appels vocaux** (WebRTC) entre le web et le natif, écran d'appel animé, relais TURN temporaire.
- Profil de l'entreprise (logo, couleur, coordonnées), console de maintenance, espace concepteurs.
- **Assistant IA gratuit** (Cloudflare Workers AI) avec sa boule de particules animée.

---

## 4. Sécurité : ce que le natif ajoute par rapport au web

| Mesure | Web | Natif |
|---|---|---|
| Données sur l'appareil | IndexedDB chiffrée | Coffre **AES-256-GCM par le cœur C**, clé dans **Android Keystore** (puce de sécurité) ou **Windows DPAPI** ; chaque fichier lié à son nom |
| Captures d'écran | possibles | **Bloquées** : `FLAG_SECURE` (Android), `WDA_EXCLUDEFROMCAPTURE` (Windows) |
| Code de l'application | lisible dans le navigateur | **Compilé et obscurci** (`--obfuscate`), symboles de débogage gardés à part |
| Pièces jointes | type déclaré | **Contenu réel vérifié par le cœur C** à l'envoi ET à la réception (un programme renommé en `.jpg` est refusé) |
| Photos | réduites | Réduites, ré-encodées, **métadonnées EXIF retirées** (position GPS, modèle du téléphone) |
| Messages vocaux | — | Fichier temporaire **effacé du disque** dès qu'il est lu ; lecture depuis la mémoire |
| Sauvegarde (maintenance) | JSON en clair | **Toujours chiffrée par phrase secrète** (PBKDF2-SHA-256 310 000 tours + AES-256-GCM), sans empreintes de mots de passe |
| PIN de connexion rapide | PBKDF2 (navigateur) | PBKDF2 600 000 tours par le cœur C, effacé après 5 erreurs |
| Assistant IA | mémoire | Mémoire seulement, **oublié au verrouillage, à la déconnexion et au changement de compte** |
| Journal des erreurs | localStorage | Coffre chiffré, jamais envoyé automatiquement |
| Secrets temporaires | ramasse-miettes | **Remis à zéro** juste après usage (clés de message, clés dérivées) |

Ce qui ne change pas : aucune clé secrète dans l'application (seulement les clés **publiques** Supabase), aucun mot de
passe en clair envoyé ailleurs qu'à Supabase Auth (TLS), le serveur vérifie lui-même chaque droit (règles RLS,
fonctions serveur) : modifier l'application ne donne accès à rien de plus.

---

## 5. Compatibilité avec le web : comment elle est garantie

Les tests ne se contentent pas de vérifier le natif seul : ils **exécutent le vrai code web** (Node) et comparent.

| Test | Ce qu'il prouve |
|---|---|
| `test/e2e_test.dart` + `outils/reference_e2e.mjs` | un message chiffré par le web se déchiffre sur le natif et inversement ; même code de sécurité |
| `test/messagerie_test.dart` + `outils/reference_regles.mjs` | « qui peut écrire à qui » identique au web sur les 484 paires de comptes de démonstration |
| `test/ventes_test.dart` + `outils/reference_ventes.mjs` | mêmes montants, remises et soldes que le web |
| `outils/generer_droits.py --verifier` | les droits par rôle sont exactement ceux de `js/auth.js` |
| `paquets/btp_noyau/test/` | cœur C compilé en mode strict avec AddressSanitizer, résultats identiques à Web Crypto |
| `test/sauvegarde_test.dart` | sauvegarde chiffrée : aller-retour, mauvaise phrase et fichier modifié refusés |

---

## 6. Construire et tester

Tout est construit par **GitHub Actions** (`.github/workflows/natif.yml`) à chaque envoi :

1. **Contrôles** : droits identiques au web, cœur C (AddressSanitizer), `flutter analyze`, `flutter test`, recherche de clés secrètes.
2. **Android** : `flutter build apk --release --obfuscate` (Java 21) → artefact `BuildTrackingPro-Android`.
3. **Windows** : `flutter build windows --release --obfuscate` → installateur
   `BuildTrackingPro-Installation-x.y.z.exe` (Inno Setup, `windows/installateur/`), essayé pour de vrai par
   `essayer.ps1` : installation, démarrage, contrôle de chaque étape, ouverture de DEMO sur le serveur, nouveau démarrage,
   désinstallation. La même application existe en `.zip`.

Sur un ordinateur de développement :

```bash
cd natif
flutter pub get
flutter analyze
flutter test
flutter run -d windows        # ou : flutter run (téléphone Android branché)
```

Captures d'écran (Linux, données fictives) : `outils/reconstruire_linux.sh lib/main_capture.dart` puis
`BTP_DEMO=demo.json BTP_COMPTE=u_dg BTP_ECRAN=/tableau-de-bord outils/capture_linux.sh sortie.png 1440 900 9`
(`demo.json` : `node outils/exporter_demo.mjs demo.json`).

---

## 7. Installer

- **Android** : télécharger l'artefact, ouvrir le `.apk` sur le téléphone, autoriser l'installation depuis cette source.
  Pour une version **signée** (mises à jour sans désinstaller), ajouter dans GitHub les secrets
  `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` ;
  sans eux, l'APK est signé avec une clé de test.
  L'APK est essayé sur quatre téléphones virtuels (Android 9, 11, 14 et 15, sans ou avec code PIN) à chaque construction (`outils/essai_android.sh`) : installation,
  démarrage, ouverture de DEMO sur le serveur, saisie au clavier, nouveau démarrage, désinstallation.
- **Windows** : lancer `BuildTrackingPro-Installation-x.y.z.exe` (Windows 10 ou 11, 64 bits). Pas besoin d'être
  administrateur ; les composants Microsoft Visual C++ sont inclus.
  Windows SmartScreen peut avertir tant que l'application n'est pas signée par un certificat de développeur.

---

## 8. Limites connues

- L'assistant IA et la gestion des comptes demandent internet (comme sur le web) ; tout le reste fonctionne hors ligne.
- Sur Windows, la vérification anti-robot s'ouvre dans le navigateur de l'ordinateur, puis revient à l'application.
- Les appels sont vocaux (pas de vidéo), comme sur le web.
- La restauration d'une sauvegarde se fait depuis la console web (le natif sait déchiffrer le fichier pour cela).
