# Registre des traitements de données personnelles (modèle)

> ⚠️ **Modèle à faire valider par un juriste camerounais** (loi n° 2024/017 du 23 décembre 2024 sur la
> protection des données à caractère personnel). Les durées et bases légales ci-dessous sont des
> propositions, pas un avis juridique.

**Responsable du traitement** : l'entreprise cliente (ex. SCCP), pour les données de ses employés et chantiers.
**Sous-traitant** : l'équipe Build Tracking Pro (concepteurs), qui héberge et maintient l'application.
**Sous-traitants ultérieurs** : Supabase (base de données, Paris, UE) ; Cloudflare (relais des appels, sans
accès au contenu) ; GitHub (code de l'application, sans données de clients).

| Traitement | Personnes | Données | Finalité | Durée de conservation proposée | Accès |
|---|---|---|---|---|---|
| Comptes | Employés | Nom, fonction, identifiant, rôle, chantiers, empreinte du mot de passe | Accès à l'application, droits | Durée du contrat de travail + 1 an (compte désactivé, pas supprimé, pour l'historique) | DG, maintenance |
| Messagerie | Employés | Messages, vocaux, documents, photos | Communication interne | Réglable par le DG (« Conservation des messages »), proposé 24 mois | Participants de la conversation |
| Appels vocaux | Employés | Date, durée, interlocuteurs, diagnostic réseau (pas la voix) | Communication, dépannage | 12 mois | Les deux interlocuteurs ; concepteurs (diagnostic) |
| Rapports journaliers | Employés | Effectifs, travaux, photos de chantier (peuvent montrer des personnes) | Suivi de chantier | Durée du chantier + garanties (10 ans proposés pour la décennale) | Équipe du chantier, direction |
| Journal d'audit | Employés | Qui a fait quoi, quand | Sécurité, preuve | 1 an minimum (proposé 5 ans) | DG, DAF, concepteurs |
| Journal de sécurité | Concepteurs | Connexions, adresse IP, appareil | Sécurité | 1 an | Concepteurs |
| Assistant IA (v0.13) | Employés | Question posée, rôle, résumé CHIFFRÉ des chantiers visibles par la personne (sans noms ni téléphones) ; comptage des jetons et du coût (sans le texte) | Aide à l'utilisation, explication des chiffres | Questions : non conservées par l'application (mémoire du téléphone) ; chez le sous-traitant d'IA (Cloudflare Workers AI ; Anthropic si Claude est activé), selon ses conditions ; comptage : 24 mois | La personne ; concepteurs (comptage seulement) |

**Droits des personnes** (accès, rectification, suppression) : demande au DG de l'entreprise, qui peut
exporter ou corriger les données ; les concepteurs l'aident par un accès support.

**Transferts hors du Cameroun** : hébergement en France (Union européenne). Sous-traitants : Supabase (base, Paris),
Cloudflare (anti-robot, relais d'appel, sauvegardes R2 en UE, assistant IA), Anthropic (assistant IA, si
activé plus tard, États-Unis). **À valider** : autorisation
ou déclaration préalable éventuelle auprès de l'autorité de protection des données.

**Mesures de sécurité** : voir `docs/SECURITE.md`.
