# Architecture du prototype

## Vue d'ensemble

```
 Écrans (js/views/*.js)
        │   appellent seulement ↓
 store.js  ──►  historique (journal)  +  file de synchro (fileSync)
        │                                        │
 db.js (IndexedDB, sur le téléphone)        sync.js ──► serveur (simulé ; Firebase plus tard)
        ▲
 metier.js (calculs : budget, stock, alertes, réception)
 auth.js   (qui est connecté, qui a le droit de faire quoi)
```

### Règles à respecter quand on modifie le code

1. **Les écrans ne parlent jamais à `db.js` directement** : ils passent par `store.js`. Ainsi, chaque enregistrement est daté, signé, tracé dans l'historique et mis en file de synchronisation.
2. **Tout texte saisi par un utilisateur est affiché avec `esc()`** (`js/utils.js`). Sinon, une saisie piégée pourrait exécuter du code (faille XSS).
3. **Les droits se changent à un seul endroit** : `DROITS` dans `js/auth.js`, puis on reporte la même règle dans `firebase/firestore.rules`.
4. **Cacher un bouton ne protège rien.** La protection réelle, ce sont les règles Firestore côté serveur.
5. **Le stock n'est jamais saisi directement** : il est calculé à partir des mouvements, pour que tout reste traçable.
6. **À chaque mise en ligne, augmenter `VERSION` dans `sw.js`**, sinon les téléphones gardent l'ancienne version.

## Le cycle d'un écran

1. L'utilisateur touche un lien `#/achats`, et l'adresse change.
2. `app.js` (fonction `router`) trouve la route, vérifie le droit éventuel, puis appelle `afficher(conteneur, params)` de la vue.
3. La vue lit les données (`store.lister`), construit le HTML, puis branche les boutons.
4. Après un enregistrement, la vue appelle `rafraichir()` ou `allerA(adresse)` pour se redessiner.
5. Les saisies passent par les fenêtres de `ui.js` (`formulaire`, `confirmer`, `information`) et jamais par `prompt`/`confirm` du navigateur.

## Plusieurs entreprises clientes (code entreprise)

- `plateforme.js` tient le **registre** des entreprises (petite base `btp-plateforme`) et le code mémorisé (`localStorage`).
- Chaque entreprise a **sa propre base** IndexedDB : `build-tracking-pro` pour `DEMO` (base des versions précédentes) et `btp-entreprise-<CODE>` pour les autres. `db.choisirBase(code)` change de base.
- Au démarrage, `app.js` lit le code mémorisé et ouvre directement l'entreprise. Sans code, il affiche `views/code-entreprise.js`.
- Sessions et identifiants mémorisés sont propres à chaque entreprise (`btp_session_<CODE>`).
- **Avec Firebase**, tout sera rangé sous `entreprises/{code}/…` (une sous-collection par module). Le rôle et le code de l'entreprise iront dans les *custom claims* du compte, vérifiés par les règles (voir l'en-tête de `firebase/firestore.rules`). Le registre `entreprises` sera lu sur le serveur, donc le code fonctionnera sur tous les appareils.

## La connexion (prototype)

- Les comptes sont dans la collection `utilisateurs`, avec l'empreinte PBKDF2-SHA256 du mot de passe (100 000 itérations, sel aléatoire). Il n'y a jamais de mot de passe en clair.
- `auth.connecter()` recalcule l'empreinte (Web Crypto) et la compare en temps constant. Après 5 échecs, le compte est bloqué 5 minutes. Chaque tentative est tracée dans le journal.
- En cas de succès, un jeton aléatoire est enregistré à la fois dans le compte et dans `localStorage` : la session ne peut pas être reprise en tapant simplement un identifiant.
- Les comptes de démo sont générés par `scripts/generer-comptes-demo.mjs`. Les mots de passe en clair ne sortent que dans `prive/`, jamais dans Git.

## Le mode hors ligne

- **Ouvrir l'application sans réseau** : `sw.js` garde une copie de tous les fichiers.
- **Saisir sans réseau** : les données vont dans IndexedDB, puis une ligne est ajoutée à `fileSync`.
- **Envoyer au retour du réseau** : `sync.js` écoute l'événement `online`, relance aussi toutes les 30 s, et vide la file dans l'ordre.

## Plan de passage à Firebase (étape suivante)

| Étape | Fichier | Changement |
|---|---|---|
| 1 | — | Créer **deux** projets Firebase (test et production), alertes de budget, deux propriétaires |
| 2 | `auth.js` | Remplacer la vérification PBKDF2 locale par `signInWithEmailAndPassword` (identifiant → e-mail technique, ex. `chef.nkoulou@btp.local`) ; lire le rôle dans `utilisateurs/{uid}` ; supprimer `mdp` et `jetonSession` des documents ; la création des comptes passe par l'Admin SDK (Cloud Function) |
| 3 | `store.js` | Remplacer les appels `db.*` par `getDocs` / `setDoc` de Firestore, avec la persistance hors ligne activée (`persistentLocalCache`) |
| 4 | `store.js` | Écrire le journal avec `writeBatch` dans la même opération que le document |
| 5 | `sync.js` | Garder la file **uniquement pour les photos** (envoi vers Cloud Storage) ; Firestore synchronise le reste |
| 6 | `rapport.js` | Stocker les photos dans Cloud Storage (`rapports/{chantierId}/{rapportId}/…`) et ne garder que leurs adresses dans le rapport |
| 7 | `firebase/*.rules` | Tester chaque rôle avec l'émulateur, puis **relecture externe** |
| 8 | `achats.js` | Faire attribuer le numéro de demande (DA-xxxx) par le serveur, pour éviter les doublons entre téléphones |

Lors de ces changements, les écrans de `js/views/` ne devraient presque pas bouger.

## Choix techniques et pourquoi

- **JavaScript simple, sans framework** : c'est plus facile à comprendre pour une équipe qui apprend. On pourra passer à Vite et React si les écrans se multiplient.
- **IndexedDB plutôt que localStorage** : elle peut stocker les photos, alors que localStorage est limité à environ 5 Mo.
- **CSV plutôt que .xlsx** : aucune bibliothèque nécessaire et Excel l'ouvre directement. SheetJS pourra être ajouté plus tard.
- **Impression du navigateur pour les PDF** : elle suffit pour le rapport journalier. jsPDF pourra servir pour des modèles aux couleurs de l'entreprise.
