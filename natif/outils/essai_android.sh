#!/bin/bash
# Essai RÉEL de l'APK sur un téléphone Android virtuel (GitHub Actions, machine Linux avec KVM).
#
#   outils/essai_android.sh chemin/BuildTrackingPro-x.y.z.apk [sans-code|avec-code]
#
# « avec-code » : téléphone protégé par un code PIN (le cas courant). Le coffre d'Android (Keystore) ne se
# comporte pas pareil dans les deux cas : les deux sont essayés.
#
# Étapes : installer, démarrer, ouvrir l'entreprise DEMO sur le serveur, taper au clavier un compte qui
# n'existe pas (le serveur doit le refuser), relancer, désinstaller. Le texte de l'écran est lu par le
# service d'accessibilité d'Android : les captures d'écran sont interdites par l'application (FLAG_SECURE).
set -u
APK=$1; VERROU=${2:-sans-code}; GPU=${GPU:-swiftshader_indirect}; EMULATEUR=0; PAQUET=cm.buildtrackingpro.app; IMAGE=${IMAGE:-'system-images;android-34;google_apis;x86_64'}
SDK=${ANDROID_HOME:-/usr/local/lib/android/sdk}
export PATH="$SDK/platform-tools:$SDK/emulator:$SDK/cmdline-tools/latest/bin:$PATH" ANDROID_AVD_HOME="$HOME/.android/avd"
mkdir -p "$ANDROID_AVD_HOME"; ECRAN=$(mktemp); ECHEC=0
ok() { echo "ok     $1"; }
ko() { echo "ÉCHEC  $1"; ECHEC=1; }

# L'émulateur tourne-t-il encore ? S'il s'arrête tout seul, c'est une panne de l'essai, pas de l'application.
vivant() { kill -0 "$EMULATEUR" 2>/dev/null; }
adb() { vivant && timeout 120 adb "$@"; }

# Lit l'écran affiché. En cas d'échec, l'ancien contenu est effacé (sinon on croirait lire un écran périmé).
LECTURE=
lire() {
  adb shell rm -f /sdcard/ecran.xml; : > "$ECRAN"
  LECTURE=$(adb shell uiautomator dump /sdcard/ecran.xml 2>&1 | tr -d '\r')
  adb exec-out cat /sdcard/ecran.xml 2>/dev/null | grep -a '<hierarchy' > "$ECRAN"
}
textes() { python3 - "$ECRAN" <<'PY'
import re, sys, html
t = open(sys.argv[1], encoding='utf-8', errors='replace').read()
print(' | '.join(dict.fromkeys(html.unescape(x).replace('\n', ' ') for x in re.findall(r'(?:text|content-desc|hint)="([^"]+)"', t)))[:900])
PY
}
# attendre <texte> <secondes> : le texte est-il affiché ?
attendre() { local fin=$((SECONDS + $2)); while [ $SECONDS -lt $fin ] && vivant; do
    lire && grep -qi -- "$1" "$ECRAN" && return 0
    # Alerte « le lanceur d'Android ne répond pas » (machine lente) : la fermer, comme une vraie personne
    grep -q "Launcher isn&apos;t responding\|Launcher isn't responding" "$ECRAN" && toucher 'Wait'
    sleep 1
  done; return 1; }
# toucher <texte> : appuie au centre du plus petit élément qui porte ce texte.
# toucher champ:1 : appuie sur le 1er champ de saisie (Android ne donne pas le libellé des champs vides)
toucher() {
  local p; lire; p=$(python3 - "$ECRAN" "$1" <<'PY'
import re, sys, xml.etree.ElementTree as E
zones, champs = [], []
for n in E.parse(sys.argv[1]).iter('node'):
    if n.get('class') == 'android.widget.EditText':
        a, b, c, d = map(int, re.findall(r'\d+', n.get('bounds'))); champs.append((b, (a + c) // 2, (b + d) // 2))
    if any(sys.argv[2].lower() in (n.get(k) or '').lower() for k in ('text', 'content-desc', 'hint')):
        a, b, c, d = map(int, re.findall(r'\d+', n.get('bounds')))
        zones.append(((c - a) * (d - b), (a + c) // 2, (b + d) // 2))
if sys.argv[2].startswith('champ:'):
    i = int(sys.argv[2][6:]) - 1; champs.sort()
    if i < len(champs): print(*champs[i][1:])
elif zones: print(*min(zones)[1:])
PY
  ); [ -n "$p" ] && echo "       (appui sur « $1 » en $p)" && adb shell input tap $p
}
# champ <n°> : « actif » (curseur dedans) ou non, puis nombre de caractères affichés dans le n-ième champ
champ() {
  lire; python3 - "$ECRAN" "$1" <<'PY'
import re, sys, xml.etree.ElementTree as E
try: noeuds = [n for n in E.parse(sys.argv[1]).iter('node') if n.get('class') == 'android.widget.EditText']
except E.ParseError: noeuds = []
noeuds.sort(key=lambda n: int(re.findall(r'\d+', n.get('bounds'))[1]))
i = int(sys.argv[2]) - 1
print(*(('actif' if noeuds[i].get('focused') == 'true' else 'inactif', len(noeuds[i].get('text') or '')) if i < len(noeuds) else ('absent', 0)))
PY
}
# recreer : change l'épaisseur du texte (Android 12 et plus), ce qui oblige Android à RECRÉER l'écran de
# l'application, comme un changement de thème ou de fond d'écran. La saisie en cours doit être conservée.
recreer() {
  [ "$(adb shell getprop ro.build.version.sdk | tr -d '\r')" -ge 31 ] || return 0
  local avant n; avant=$(grep -ac 'finishDrawing of relaunch.*'"$PAQUET" telephone.log)
  adb shell settings put secure font_weight_adjustment 300
  for _ in $(seq 1 20); do [ "$(grep -ac 'finishDrawing of relaunch.*'"$PAQUET" telephone.log)" -gt "$avant" ] && break; sleep 1; done
  [ "$(grep -ac 'finishDrawing of relaunch.*'"$PAQUET" telephone.log)" -gt "$avant" ] || { echo "       écran non recréé : contrôle sans objet"; return 0; }
  sleep 4; for _ in $(seq 1 8); do read -r _ n < <(champ 1); [ "$n" = 13 ] && break; sleep 1; done
  [ "$n" = 13 ] && ok "écran recréé par Android : la saisie en cours est conservée" || { ko "écran recréé par Android : la saisie en cours est PERDUE"; return 1; }
}
# saisir <n° du champ> <texte> : appuie sur le champ, attend le curseur et le clavier, tape, vérifie que tout est
# affiché. Un 2e essai est permis (et signalé) : Android peut recréer l'écran pile pendant la frappe.
saisir() {
  saisir_une_fois "$1" "$2" && return 0
  echo "       2e essai de saisie dans le champ $1"
  local _e n; read -r _e n < <(champ "$1"); adb shell input keyevent 123
  while [ "${n:-0}" -gt 0 ]; do adb shell input keyevent 67; n=$((n - 1)); done
  saisir_une_fois "$1" "$2"
}
saisir_une_fois() {
  local e n; toucher "champ:$1"
  for _ in $(seq 1 12); do read -r e n < <(champ "$1"); [ "$e" = actif ] && break; sleep 1; done
  [ "$e" = actif ] || { echo "       champ $1 : $e après l'appui"; return 1; }
  for _ in $(seq 1 10); do adb shell dumpsys input_method | grep -q 'mInputShown=true' && break; sleep 1; done
  adb shell input text "$2"
  for _ in $(seq 1 12); do read -r e n < <(champ "$1"); [ "$n" = ${#2} ] && return 0; sleep 1; done
  echo "       champ $1 : $n caractère(s) affiché(s) sur ${#2}"; return 1
}
# Dernières lignes utiles du journal du téléphone (enregistré en continu : il survit à une panne de l'émulateur)
journal() {
  # Vie de l'application : démarrages, blocages (ANR), arrêts, passages au second plan, manque de mémoire
  echo "--- vie de l'application"
  grep -aE "(ActivityManager|ActivityTaskManager|WindowManager|InputDispatcher|lmkd|lowmemorykiller|Zygote|AppExitInfo|am_|wm_).*($PAQUET|nexuslauncher|ANR)|[Kk]illing .*$PAQUET" telephone.log | cut -c1-260 | tail -60
  local pids; pids=$(grep -aoE "Start proc [0-9]+:$PAQUET" telephone.log | grep -oE '[0-9]+' | sort -u | paste -sd'|')
  echo "--- messages de l'application (processus $pids)"
  [ -z "$pids" ] || awk -v p="^($pids)$" '$3 ~ p && $5 != "D" && $5 != "V"' telephone.log | cut -c1-220 | tail -45
  echo "--- journal du téléphone"
  grep -aE " (F|E) |$PAQUET|flutter|FlutterSecureStorage|AESCipher|crash_dump|tombstone|am_crash|libc  " telephone.log | grep -avE "PrefCtrlList|SettingsPref|SettingsSearch|AccessibilityNode|AiAiEcho|GoogleApi|GmsClient|Finsky|TelephonyManager" | cut -c1-230 | tail -"${LIGNES:-70}"
}
bilan() {
  if ! vivant; then
    echo "PANNE DE L'ESSAI : l'émulateur s'est arrêté tout seul (moteur d'affichage : $GPU). Résultat ni bon ni mauvais."
    c=$(ls -t /tmp/core.* 2>/dev/null | head -1)
    [ -z "$c" ] || { echo "--- plantage de l'émulateur"; gdb -batch -ex 'bt 14' "$SDK/emulator/qemu/linux-x86_64/qemu-system-x86_64-headless" "$c" 2>/dev/null | grep '^#' | cut -c1-200; }
    tail -4 emulateur.log; sudo dmesg 2>/dev/null | grep -i "segfault\|general protection\|oom" | tail -5; journal; exit 2
  fi
  echo "écran : $(textes) [lecture : $LECTURE]"
  if [ $ECHEC != 0 ]; then
    echo "clavier virtuel : $(adb shell dumpsys input_method | grep -oE 'mInputShown=[a-z]+' | head -1) ; fenêtre : $(adb shell dumpsys window | grep -E 'mCurrentFocus' | head -1)"
    python3 - "$ECRAN" <<'PY'
import re, sys
for n in re.findall(r'<node [^>]*>', open(sys.argv[1], errors='replace').read()):
    g = lambda k: (re.search(rf' {k}="([^"]*)"', n) or [0, ''])[1]
    print('  ', g('class').split('.')[-1], repr(g('text') or g('content-desc'))[:70], g('bounds'))
PY
  fi
  [ $ECHEC = 0 ] || journal
  adb emu kill >/dev/null 2>&1; exit $ECHEC
}

echo "Préparation du téléphone virtuel ($IMAGE, $VERROU, animations : ${ANIMATIONS:-oui})…"
yes 2>/dev/null | sdkmanager --install platform-tools emulator "$IMAGE" >/dev/null 2>&1
echo no | avdmanager create avd -n essai -k "$IMAGE" -d pixel_6 --force >/dev/null 2>&1 || { echo "ÉCHEC  création du téléphone virtuel"; exit 1; }
emulator -avd essai -no-window -no-audio -no-boot-anim -no-snapshot -gpu "$GPU" -memory 3072 > emulateur.log 2>&1 &
EMULATEUR=$!
timeout 240 adb wait-for-device
for _ in $(seq 1 120); do [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ] && break; sleep 2; done
[ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ] || { echo "ÉCHEC  le téléphone virtuel ne démarre pas"; tail -20 emulateur.log; exit 1; }
adb shell input keyevent 82; adb shell settings put secure show_ime_with_hard_keyboard 0; adb shell svc power stayon true
# Machine lente : les alertes « ... ne répond pas » du système (lanceur d'Android) masqueraient l'application.
# Un vrai plantage de l'application reste détecté dans le journal (dernière étape).
adb shell settings put global hide_error_dialogs 1; sleep 15
if [ "${ANIMATIONS:-oui}" = non ]; then
  for r in window_animation_scale transition_animation_scale animator_duration_scale; do adb shell settings put global $r 0; done
fi
[ -z "${TAILLE:-}" ] || { adb shell wm size "$TAILLE"; adb shell wm density "${DENSITE:-240}"; sleep 3; }
if [ "$VERROU" = avec-code ]; then
  adb shell locksettings set-pin 1234 | grep -qi 'pin set' && ok 'téléphone protégé par un code PIN' || ko 'code PIN non posé'
  # Éteindre, rallumer et déverrouiller, comme une vraie personne
  adb shell input keyevent 223; sleep 2; adb shell input keyevent 224; sleep 1; adb shell input keyevent 82; sleep 2
  adb shell input text 1234; adb shell input keyevent 66; sleep 3
fi

adb install -r "$APK" | grep -q Success && ok 'APK installé' || { ko 'installation refusée'; bilan; }
adb logcat -c; timeout 900 adb logcat > telephone.log 2>/dev/null &
adb shell am start -W -n "$PAQUET/.MainActivity" | grep -q 'Status: ok' && ok "l'application démarre" || ko 'démarrage impossible'
attendre 'code de votre entreprise' 60 && ok 'cœur de sécurité C et coffre chiffré ouverts, écran « Bienvenue » affiché' || { ko 'écran « Bienvenue » absent'; bilan; }

toucher 'Essayer la d'
attendre 'Se connecter' 60 && ok 'serveur joint et entreprise DEMO ouverte : écran de connexion affiché' || { ko "l'entreprise DEMO ne s'ouvre pas"; bilan; }

# L'application répond aussi « incorrect » quand un champ est vide, sans interroger le serveur : on ne valide
# donc que si les DEUX champs sont vraiment remplis.
if saisir 1 'essai.inconnu' && recreer && saisir 2 'Faux-essai-22'; then
  ok 'saisie au clavier dans les deux champs'
  adb shell input keyevent 66
  attendre 'incorrect' 40 && ok 'compte inconnu refusé par le serveur, message affiché' || ko 'pas de réponse à un mot de passe faux'
else ko "saisie au clavier impossible"; bilan; fi

# « Mot de passe oublié ? » (provisoire, DEMO) : l'écran s'ouvre, et Retour ramène à la connexion sans quitter
toucher 'Mot de passe oubli'
if attendre 'Revenir' 30; then
  adb shell input keyevent 4
  attendre 'Se connecter' 30 && ok '« Mot de passe oublié ? » s'"'"'ouvre, Retour ramène à la connexion' || ko '« Mot de passe oublié ? » : Retour ne ramène pas à la connexion'
else ko '« Mot de passe oublié ? » ne s'"'"'ouvre pas'; fi

# Quitter avec le bouton Retour (le 1er appui ferme le clavier), puis rouvrir
devant() { adb shell dumpsys window | grep -E 'mCurrentFocus' | grep -q "$PAQUET"; }
for _ in 1 2 3 4; do devant || break; adb shell input keyevent 4; sleep 3; done
devant && ko "le bouton Retour ne quitte pas l'application"
adb shell am start -W -n "$PAQUET/.MainActivity" >/dev/null
attendre 'Se connecter' 60 && ok 'quitter avec Retour puis rouvrir' || ko "l'application ne se rouvre pas après Retour"

adb shell am force-stop "$PAQUET"; sleep 1; adb shell am start -W -n "$PAQUET/.MainActivity" >/dev/null
attendre 'Se connecter' 60 && ok 'démarrage suivant : réglages chiffrés relus' || ko 'réglages perdus au redémarrage'

sleep 2; GRAVES="Process: $PAQUET|Fatal signal.*(buildtracking|$PAQUET)|ANR in $PAQUET|E flutter "
# « EGL Error: Success » : message sans gravité du moteur Flutter au démarrage (le code veut dire « réussi »)
grep -av 'EGL Error: Success' telephone.log > journal_utile.log
if grep -aqE "$GRAVES" journal_utile.log; then
  ko 'erreur grave dans le journal du téléphone :'; grep -aE -A14 "$GRAVES" journal_utile.log | cut -c1-240 | head -60
else ok 'aucun plantage dans le journal du téléphone'; fi
adb uninstall "$PAQUET" | grep -q Success && ok 'désinstallation propre' || ko 'désinstallation'
bilan
