#!/usr/bin/env bash
# Recompile la version de développement Linux et installe le « bundle » (dossier de l'application).
set -euo pipefail
cd "$(dirname "$0")/.."
flutter build linux --debug >/dev/null
D=build/linux/x64/debug
grep -q "CMAKE_INSTALL_PREFIX:PATH=$PWD/$D/bundle" $D/CMakeCache.txt || cmake -DCMAKE_INSTALL_PREFIX="$PWD/$D/bundle" $D >/dev/null
ninja -C $D install >/dev/null
echo "prêt : $D/bundle/build_tracking_pro"
