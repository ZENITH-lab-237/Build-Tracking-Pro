#!/usr/bin/env bash
# Recompile la version de développement Linux et installe le « bundle » (dossier de l'application).
# Usage : outils/reconstruire_linux.sh [point d'entrée, ex. lib/main_capture.dart]
set -euo pipefail
cd "$(dirname "$0")/.."
flutter build linux --debug -t "${1:-lib/main.dart}" >/dev/null
D=build/linux/x64/debug
grep -q "CMAKE_INSTALL_PREFIX:PATH=$PWD/$D/bundle" $D/CMakeCache.txt || cmake -DCMAKE_INSTALL_PREFIX="$PWD/$D/bundle" $D >/dev/null
ninja -C $D install >/dev/null
echo "prêt : $D/bundle/build_tracking_pro (${1:-lib/main.dart})"
