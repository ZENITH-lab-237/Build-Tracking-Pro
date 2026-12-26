# Déménagement de l'application et dépôt privé (version 0.21)

**Pourquoi.** Le code source doit devenir **privé** sur GitHub. Or GitHub Pages gratuit ne publie pas un
dépôt privé : l'application en ligne s'arrêterait. Elle déménage donc sur **Cloudflare Pages** (gratuit),
sans coupure, AVANT le passage en privé.

| | Avant | Après |
|---|---|---|
| Adresse de l'application | https://zenith-lab-237.github.io/Build-Tracking-Pro/ | **https://build-tracking-pro.pages.dev** |
| Hébergement | GitHub Pages | Cloudflare Pages (en-têtes de sécurité `_headers` appliqués : CSP, HSTS, X-Frame-Options…) |
| Code source | public | **privé** |

## Déjà fait (par Claude, le 26 décembre 2026)

- Projet Cloudflare Pages « build-tracking-pro » créé.
- Anti-robot Turnstile : la nouvelle adresse est autorisée.
- Fonctions serveur (gerer-comptes, code-entreprise, serveurs-appel, assistant-ia) redéployées sur les deux
  serveurs : elles acceptent la nouvelle adresse (et l'ancienne pendant la transition). L'assistant IA
  n'accepte plus localhost en production (dernier point CORS de l'audit 0.20).
- Publication automatique : `.github/workflows/deploiement-cloudflare.yml` (à chaque modification de
  l'application sur `main` ; seuls les fichiers publics partent, jamais `supabase/`, `tests/`, `docs/`…).
- Ancienne adresse : un **bandeau** prévient chaque personne et lui donne le lien. Il bloque le bouton tant
  que des saisies du téléphone ne sont pas envoyées (les données locales sont propres à chaque adresse).
- Page `antirobot-natif.html` : vérification Cloudflare pour les futures applications Windows et Android.

## À faire par toi (dans cet ordre, environ 10 minutes)

1. **Fusionner** la demande de modification (pull request) dans `main`.
2. **Jeton Cloudflare** : Cloudflare → *My Profile* → *API Tokens* → *Create Token* → *Create Custom Token* :
   - nom : `GitHub - publication Pages` ;
   - permission : **Account → Cloudflare Pages → Edit** (rien d'autre) ;
   - compte : le tien. Copier le jeton (il ne s'affiche qu'une fois).
3. **Secrets GitHub** : dépôt → *Settings* → *Secrets and variables* → *Actions* → *New repository secret* :
   - `CLOUDFLARE_API_TOKEN` = le jeton de l'étape 2 ;
   - `CLOUDFLARE_ACCOUNT_ID` = `adf0c38bbc7fa0fcde10092b5151c7b7` (identifiant du compte, non secret).
4. **Publier** : onglet *Actions* → « Publication Cloudflare Pages » → *Run workflow*. Ouvrir
   https://build-tracking-pro.pages.dev : l'écran du code entreprise doit s'afficher.
5. **Prévenir les équipes** (SCCP) : ouvrir l'ancienne adresse une dernière fois (le bandeau guide), puis
   la nouvelle, se connecter et l'installer sur l'écran d'accueil. Laisser quelques jours.
6. **Passer le dépôt en privé** : dépôt → *Settings* → *General* → tout en bas *Danger Zone* →
   *Change repository visibility* → *Make private*. L'ancienne adresse cesse alors d'exister.
7. Me prévenir : je retirerai l'ancienne adresse des adresses autorisées (serveur et anti-robot).

## Ce qui change avec un dépôt privé

- Le code n'est plus visible de tous. (Le code de l'application WEB reste lisible dans le navigateur de
  chaque utilisateur, comme pour tout site : la sécurité repose sur le serveur, pas sur le secret du code.)
- GitHub Actions reste gratuit (2 000 minutes par mois pour un dépôt privé ; la sauvegarde de nuit en utilise
  environ 60, la publication environ 1 par mise en ligne, les applications natives environ 25 par version).
- Les secrets GitHub (sauvegarde, Cloudflare) ne changent pas.
