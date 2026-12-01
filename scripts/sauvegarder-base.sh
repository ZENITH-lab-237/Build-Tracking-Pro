#!/usr/bin/env bash
# =====================================================================
# scripts/sauvegarder-base.sh — Copie de sauvegarde CHIFFRÉE de la base Supabase (audit, P0).
#
# L'offre gratuite de Supabase ne donne pas de sauvegarde que l'on peut restaurer soi-même.
# Ce script en fait une. Depuis la v0.10 il tourne CHAQUE NUIT tout seul (GitHub Actions,
# .github/workflows/sauvegarde-nuit.yml) et la copie part dans Cloudflare R2 (Europe).
# On peut aussi le lancer à la main sur l'ordinateur d'un concepteur.
#
# Prérequis : pg_dump (paquet postgresql-client 17) et gpg.
# Variable : BASE_URL = chaîne de connexion de la base (Supabase → Project Settings → Database →
#            Connection string, mode « Session »). NE JAMAIS la mettre dans le dépôt.
#
# Utilisation :
#   BASE_URL='postgresql://postgres.xxx:MOT_DE_PASSE@aws-0-eu-west-3.pooler.supabase.com:5432/postgres' \
#     ./scripts/sauvegarder-base.sh
# Le script demande une PHRASE DE PASSE : la garder dans le gestionnaire de mots de passe de l'équipe.
#
# Restaurer (sur un projet de test d'abord !) :
#   gpg -d sauvegarde-AAAA-MM-JJ.sql.gpg | psql "$BASE_URL_DU_PROJET_DE_TEST"
# Faire un essai de restauration chaque trimestre (sinon on ne sait pas si la sauvegarde marche).
# =====================================================================
set -euo pipefail

if [ -z "${BASE_URL:-}" ]; then
  echo "BASE_URL manquante (voir l'en-tête du script)." >&2
  exit 1
fi

fichier="sauvegarde-$(date +%Y-%m-%d).sql.gpg"
# Schémas de l'application + comptes (auth). Le stockage des fichiers (pièces jointes) se sauvegarde à part.
# Phrase de passe : demandée à l'écran, ou lue dans PHRASE_SAUVEGARDE (tâche automatique de nuit)
if [ -n "${PHRASE_SAUVEGARDE:-}" ]; then
  pg_dump "$BASE_URL" --no-owner --no-privileges --schema=public --schema=private --schema=auth \
    | gpg --batch --yes --pinentry-mode loopback --passphrase-fd 3 --symmetric --cipher-algo AES256 --output "$fichier" \
      3<<<"$PHRASE_SAUVEGARDE"
else
  pg_dump "$BASE_URL" --no-owner --no-privileges --schema=public --schema=private --schema=auth \
    | gpg --symmetric --cipher-algo AES256 --output "$fichier"
fi

echo "Sauvegarde chiffrée : $fichier ($(du -h "$fichier" | cut -f1))"
echo "À ranger hors de Supabase. Ne jamais la laisser dans le dossier du dépôt."
