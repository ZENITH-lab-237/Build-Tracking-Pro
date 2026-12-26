#!/usr/bin/env bash
# Capture d'écran de la version de développement Linux (sans écran : Xvfb).
# Usage : outils/capture_linux.sh sortie.png [largeur] [hauteur] [secondes] [actions xdotool...]
set -euo pipefail
SORTIE=${1:?fichier png}; L=${2:-1360}; H=${3:-860}; ATTENTE=${4:-7}
APP="$(cd "$(dirname "$0")/.." && pwd)/build/linux/x64/debug/bundle/build_tracking_pro"
ECRAN=:$((90 + RANDOM % 9))
Xvfb "$ECRAN" -screen 0 "${L}x${H}x24" -nolisten tcp >/dev/null 2>&1 &
XV=$!
trap 'kill $XV 2>/dev/null || true; kill ${AP:-0} 2>/dev/null || true' EXIT
sleep 1
BTP_TAILLE="${L}x${H}" DISPLAY=$ECRAN LIBGL_ALWAYS_SOFTWARE=1 GDK_BACKEND=x11 "$APP" >/tmp/btp_app.log 2>&1 &
AP=$!
sleep "$ATTENTE"
DISPLAY=$ECRAN import -window root "$SORTIE"
echo "capture : $SORTIE"
