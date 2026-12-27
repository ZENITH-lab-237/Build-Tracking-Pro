# Tests automatiques de Build Tracking Pro

Tests « de bout en bout » : un vrai navigateur (Chromium, via Playwright) ouvre l'application,
se connecte avec différents comptes et vérifie que **chaque rôle ne voit et ne fait que ce qu'il a le droit**
(règles RLS du serveur, règles métier, double authentification...).

| Fichier | Serveur | Ce qui est vérifié |
|---|---|---|
| `local-fonctionnel.test.js` | aucun (hors ligne) | Les 19 comptes de démonstration, droits par écran, budget, achats, stock, rapports, mot de passe temporaire, blocage après 5 échecs, maintenance refusée hors ligne |
| `local-messagerie.test.js` | aucun (hors ligne) | Messagerie locale : hiérarchie (un ouvrier n'écrit pas au DG), vocaux, documents, photos |
| `serveur-messagerie-concepteurs.test.js` | démonstration + production | Messagerie temps réel entre deux téléphones, file hors ligne, espace concepteurs (double authentification), maison mère et filiale, « Direction du groupe » |
| `serveur-appels.test.js` | démonstration | Appels vocaux entre deux téléphones : accepté, refusé, manqué, appel hors règles refusé par le serveur |
| `serveur-securite.test.js` | démonstration + production | Corrections de l'audit (lot 1) : accès support accordé par le DG, journal d'audit, pièces jointes contrôlées, mot de passe temporaire, présence privée, double authentification au choix **Depuis la v0.20, ne tourne plus tel quel** : la production refuse les adresses de test (`btp.test`, CORS) ; à lancer avec la vraie adresse de l'application ou à adapter au serveur de démonstration |
| `mise-a-jour.test.js` | démonstration | Téléphone utilisé avec une ancienne version, puis mis à jour : l'application doit démarrer (voir l'en-tête du fichier) |
| `local-assistant-droits.test.js` | aucun (hors ligne) | Assistant IA : droits identiques à l'application (js/auth.js = droits.ts), options de la boule selon le rôle |
| `serveur-documents.test.js` | démonstration | Gestionnaire de fichiers (v0.17) : dossiers par niveau d'accès (tous, finances, chantier), envoi et lecture d'un PDF, refus du serveur hors droits, archives, suppression par le DG (remise en état) |
| `local-ventes.test.js` | aucun (hors ligne) | Ventes (v0.18) : commercial (devis → commande → bon de livraison → facture, totaux, montant en lettres), magasinier et production sans aucun prix (livraison, stock, production, ajustement), comptable (encaissement), refus hors ventes, réglages du DG |
| `serveur-ventes.test.js` | démonstration (`NODE_USE_ENV_PROXY=1`) | Ventes (v0.18) : 39 règles du SERVEUR par appels directs à l'API (numéros sans trou, totaux vérifiés, facture figée, bon de livraison sans prix et pas plus que commandé, sorties conformes au bon, encaissements plafonnés, lecture des prix interdite au magasin). Effacer ensuite les documents `tst_…` et leurs numéros |
| `local-messagerie-whatsapp.test.js` | aucun (hors ligne) | Messagerie (v0.19) « comme WhatsApp » en mode local : menu d'un message, réactions, répondre (citation), modifier (15 min), supprimer pour moi / pour tous (48 h), épingler, important, recherche, transfert, coches et infos, refus hors délai, chiffrement des fichiers (AES-GCM, altération détectée) |
| `serveur-messagerie-whatsapp.test.js` | démonstration (deux puis trois téléphones) | Messagerie (v0.19) sur le serveur : CHIFFREMENT DE BOUT EN BOUT (texte et fichiers illisibles sur le serveur, nom et type cachés), ✓✓ bleu, réaction / réponse / modification / épinglage / suppression pour tous en temps réel, code de sécurité identique, 10 refus du serveur, second appareil (ancien historique illisible, nouveaux messages lisibles). Effacer ensuite les messages de test (marque affichée) |
| `local-demenagement.test.js` | aucun (hors ligne) | v0.21 : bandeau « l'application change d'adresse » sur l'ancienne adresse seulement ; page anti-robot des applications natives (jeton remis, message si Cloudflare est injoignable) |
| `local-hors-ligne-cloudflare.test.js` | aucun (serveur local qui imite Cloudflare) | v0.21.2 : l'application s'ouvre SANS RÉSEAU depuis la nouvelle adresse, y compris par l'icône de l'écran d'accueil (Cloudflare redirige `index.html`) |
| `local-fichiers-surs.test.js` | aucun (hors ligne) | Audit 0.20 : le CONTENU d'un fichier doit correspondre à son extension (PDF, images, Office, plans, texte acceptés ; programme, page web, script ou SVG déguisés refusés) |
| `serveur-audit-securite.test.js` | démonstration (+ contrôles sans risque sur la production) | Audit 0.20 : inscription libre refusée, création de compte par la direction toujours possible, CORS (autre adresse refusée, plus de localhost en production), anti-robot exigé en production, compte de test désactivé à la fin (identifiant affiché, à effacer) |
| `serveur-session-expiree.test.js` | démonstration | Audit 0.20 : session fermée par le serveur → l'application redemande le mot de passe, puis tout refonctionne |
| `serveur-mot-de-passe-oublie.test.js` | démonstration | v0.21.6 (provisoire) : « Mot de passe oublié ? » avec le code de secours : mauvais code refusé, blocage après 5 erreurs levé, ancien mot de passe refusé, absent pour les entreprises clientes (mot de passe du PDF remis à la fin) |
| `local-v015.test.js` | aucun (hors ligne) | v0.15 : photo de rapport ouverte en grand, poste de l'auteur, magasinier sans montants, étapes qui calculent l'avancement, nouveau chantier avec étapes types, « Se déconnecter » → verrouillage (PIN) |
| `serveur-affectation.test.js` | démonstration | Affectation à un chantier en temps réel : le chantier et ses données apparaissent chez l'employé sans recharger, puis disparaissent au retrait (remise en état) |
| `local-deverrouillage.test.js` | aucun (hors ligne) | Connexion rapide (v0.12) : code PIN (PIN faciles refusés, 5 erreurs = PIN effacé), empreinte avec un capteur virtuel (signature vérifiée, signature falsifiée refusée), verrouillage après 30 min, retour au mot de passe |
| `serveur-deverrouillage-code.test.js` | démonstration | Connexion rapide par le code de l'application d'authentification, vérifié par le serveur (remise en état à la fin) |
| `serveur-modules-metier.test.js` | démonstration | Modules métier sur le serveur : chaque rôle ne reçoit que ses chantiers, marges invisibles, seuils de validation, refus annulé sur le téléphone, temps réel, conflits, effacement à la déconnexion |

## Lancer les tests

Prérequis : Node.js 18+, `npm install playwright` (ou Playwright déjà installé), et les fichiers PRIVÉS
`prive/identifiants-demo.json` et `prive/acces-concepteurs.json` (jamais dans le dépôt).

```bash
cd tests
node local-fonctionnel.test.js          # quelques minutes, sans réseau
node serveur-modules-metier.test.js     # demande le réseau
```

Chaque test affiche `RÉSULTAT : N réussies, 0 échec(s)`. Les captures d'écran vont dans `tests/captures/`.

## À savoir

- Anti-robot (v0.10–0.11) : les tests remplacent le script Cloudflare Turnstile par `faux-turnstile.js`
  (un navigateur automatique est reconnu comme robot par le vrai). Le serveur de PRODUCTION refuse ce faux
  jeton dès que `TURNSTILE_SECRET` / le captcha Supabase sont activés : les parties « production » des tests
  `serveur-*` (code CONCEPT-…, comptes concepteurs) ne passent alors plus. Les désactiver le temps des tests.

- Les tests « serveur » écrivent sur les VRAIS serveurs : une entreprise `TEST-…` est créée en production
  (espace concepteurs). Il faut la supprimer ensuite (requêtes de nettoyage dans `supabase/README.md`).
- Les tests de concepteurs utilisent le compte `knh` : ils configurent sa double authentification (le code
  à 6 chiffres est calculé par le test). Après les tests, effacer ce facteur pour que la personne configure
  SON téléphone. Ne jamais utiliser un compte dont la double authentification est déjà configurée.
- À lancer après **chaque** modification des règles du serveur (dossier `supabase/`) ou des droits (`js/auth.js`).
