#!/usr/bin/env bash
# The real rider app on an Android phone inside this computer (Ubuntu 24.04 with /dev/kvm), beside the rider kit. Demo data only.
#   emulator.sh install                  Google's tools and one phone (Android 14, 2 cores, 3 GB). It shows Google's licence: the OWNER answers
#   emulator.sh start [--fresh] | stop | status      --fresh = a phone out of the box
#   emulator.sh apk [file.apk]           the newest APK of apk/rider on GitHub, or this file; installs over the old one, the app's data stays
#   emulator.sh open | kill | force-stop open the app; kill = as when Android needs the memory; force-stop = as in the phone's settings
#   emulator.sh reboot | lock | wake | back
#   emulator.sh wifi on|off, data on|off, airplane on|off, location on|off
#   emulator.sh road [minutes] [--mock] [road.gpx]   he rides: a point every 15 s in real time (10 minutes; out, a stop of 4 minutes, back)
#   emulator.sh see | tap <words> | type <words> | shot [name]    what stands on the screen, touch it, write, a picture in ~/pos-qa-rider/shots
#   emulator.sh point <x> <y>            touch a place, in pixels of the picture of shot (when see gives a wrong place)
#   emulator.sh scroll down|up; allow|deny notifications|location|battery (Android's permissions of the app)
#   emulator.sh turn on|off, letters <1.0-2.0>, log  on its side, larger letters, the app's own log
# The address in the app: 10.0.2.2:3319 (the emulator's name for this computer; the kit's front hands it to the hub).
#
# UNTESTED: written on a machine without /dev/kvm. Tried there against a stand-in for adb: see, tap, type, road, the switches, the refusals.
# Marked [U]: never run at all. Remove a mark when it has worked.
#
# WHAT AN EMULATOR CANNOT SHOW (12r-loop.md §6, the owner's phones): real Wi-Fi reach and a captive or guest network, Wi-Fi without internet beside
# mobile data (M2), a brand's battery cleaner, real Doze over hours, GPS quality, battery use, the sound in a pocket.
# WHY WI-FI SHOULD WORK [U]: the app sends only over a network of the kind Wi-Fi and to one address with a port (Rider.kt, HubHttp, HubUrl). The emulator's
# "AndroidWifi" is of that kind, and 10.0.2.2 leads from it to this computer's 127.0.0.1. `adb reverse` is no way: the app's connections are bound to the Wi-Fi,
# and the phone's own 127.0.0.1 is not on it. `status` proves or disproves it.
set -euo pipefail
export ANDROID_HOME=$HOME/android ANDROID_SDK_ROOT=$HOME/android ANDROID_AVD_HOME=$HOME/.android/avd DISPLAY=${DISPLAY:-:1}
KIT=${POS_RIDER_QA_HOME:-$HOME/pos-qa-rider}
APP=pk.arifchatkhara.rider; AVD=pos-rider; PORT=5560; SERIAL=emulator-$PORT; HUB=10.0.2.2:3319
IMAGE='system-images;android-34;google_apis;x86_64'
TOOLS=$ANDROID_HOME/cmdline-tools/latest/bin
ADB=$ANDROID_HOME/platform-tools/adb
die() { echo "STOP: $*" >&2; exit 1; }
adb() { "$ADB" -s "$SERIAL" "$@"; }
sh_() { adb shell "$@"; }
kvm() { [ -e /dev/kvm ] || die "/dev/kvm is missing on this machine: no Android emulator here. Everything else of the kit works. Tell the lead."; [ -w /dev/kvm ] || die "/dev/kvm is closed for you: 'sudo usermod -aG kvm $USER', then sign in again"; }
installed() { [ -x "$ANDROID_HOME/emulator/emulator" ] && [ -d "$ANDROID_AVD_HOME/$AVD.avd" ] || die "not installed yet: pos-rider emulator install (the owner answers Google's licence)"; }
runs() { [ -x "$ADB" ] && [ "$(adb get-state 2>/dev/null)" = device ]; }
on() { runs || die "the phone is not on: pos-rider emulator start"; }
onoff() { case "${1:-}" in on|off) ;; *) die "on or off" ;; esac; }

install_() { # [U]
  kvm
  [ -t 0 ] || die "Google's licence needs a person: run this in a terminal, by the owner"
  mkdir -p "$ANDROID_HOME/cmdline-tools"
  if [ ! -x "$TOOLS/sdkmanager" ]; then
    local d name sha
    d=$(mktemp -d)
    curl -fsS -o "$d/list.xml" https://dl.google.com/android/repository/repository2-3.xml     # Google's own list: the newest file and its checksum
    read -r name sha < <(python3 -I - "$d/list.xml" <<'PY'
import sys, xml.etree.ElementTree as E
p = next(x for x in E.parse(sys.argv[1]).getroot().iter('remotePackage') if x.get('path') == 'cmdline-tools;latest')
a = next(x for x in p.iter('archive') if x.findtext('host-os') == 'linux')
print(a.findtext('complete/url'), a.findtext('complete/checksum'))
PY
) || die "Google's list of tools looks different than expected; tell the fixer"
    [[ $name =~ ^commandlinetools-linux-[0-9]+_latest\.zip$ && $sha =~ ^[0-9a-f]{40}$ ]] || die "Google's list names no tools for Linux; tell the fixer"
    curl -fS --progress-bar -o "$d/tools.zip" "https://dl.google.com/android/repository/$name"
    echo "$sha  $d/tools.zip" | sha1sum -c - >/dev/null || die "the file is not what Google's list says; nothing was installed"
    unzip -q "$d/tools.zip" -d "$d/out"; mv "$d/out/cmdline-tools" "$ANDROID_HOME/cmdline-tools/latest"; rm -rf "$d"
  fi
  echo "Now Google shows its licence. Read it; y accepts it, anything else stops."
  "$TOOLS/sdkmanager" --sdk_root="$ANDROID_HOME" --install platform-tools emulator "$IMAGE"
  [ -x "$ANDROID_HOME/emulator/emulator" ] || die "not installed (was the licence accepted?)"
  if [ ! -d "$ANDROID_AVD_HOME/$AVD.avd" ]; then
    echo no | "$TOOLS/avdmanager" create avd -n "$AVD" -k "$IMAGE" -d pixel_5
    printf '%s\n' hw.cpu.ncore=2 hw.ramSize=3072 hw.keyboard=yes disk.dataPartition.size=6G hw.gpu.enabled=yes hw.gpu.mode=swiftshader_indirect >>"$ANDROID_AVD_HOME/$AVD.avd/config.ini"
  fi
  echo "installed. Next: pos-rider emulator start, pos-rider emulator apk"
}

start() { # [U]
  kvm; installed
  if runs; then echo "it is on already"; return; fi
  mkdir -p "$KIT/logs"; local more=()
  [ "${1:-}" != --fresh ] || more=(-wipe-data)
  # its window stands on the server's desktop (:1); no snapshot: every start is a phone that was switched on
  # -WiFiPacketStream: Wi-Fi inside the emulator itself, not through its helper netsimd, which stopped passing answers to the app (QA R-50)
  setsid nohup "$ANDROID_HOME/emulator/emulator" -feature -WiFiPacketStream -avd "$AVD" -port "$PORT" -cores 2 -memory 3072 -gpu swiftshader_indirect -no-snapshot -no-boot-anim \
    -no-audio -no-metrics -timezone Asia/Karachi "${more[@]}" >>"$KIT/logs/emulator.log" 2>&1 </dev/null &
  local p=$!
  booted "$p"
  adb emu geo fix 74.2486 31.3712 </dev/null >/dev/null || true # it stands at the kit's restaurant, not on another continent (QA R-61); longitude first
  echo "the phone is on"; status
}
booted() { # [U]
  for _ in $(seq 120); do
    [ -z "${1:-}" ] || kill -0 "$1" 2>/dev/null || die "the emulator ended; look at $KIT/logs/emulator.log"
    if [ "$(sh_ getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ]; then return; fi
    sleep 3
  done
  die "Android did not come up in 6 minutes; look at $KIT/logs/emulator.log"
}
status() {
  if [ ! -e /dev/kvm ]; then echo "  STOP: /dev/kvm is missing: no emulator on this machine"; return 1; fi
  installed
  if ! runs; then echo "  the phone is off (pos-rider emulator start)"; return; fi
  local v; v=$(sh_ dumpsys package "$APP" | tr -d '\r' | sed -n 's/^ *versionName=//p' | head -1)
  echo "  the phone is on; app: ${v:-not installed (pos-rider emulator apk)}; running: $(sh_ pidof "$APP" >/dev/null && echo yes || echo no)"
  local net; net=$(sh_ dumpsys connectivity | tr -d '\r')
  if grep -q 'Transports: WIFI' <<<"$net"; then echo "  Wi-Fi: Android calls its network Wi-Fi"; else echo "  Wi-Fi: NONE, so the app will not talk to the hub (switched off? pos-rider emulator wifi on)"; fi
  # The app talks over Wi-Fi only; a shell takes mobile data when there is both, and proved the wrong way (QA R-50). So the
  # shell's own road to the hub is put on Wi-Fi first (this address, this user only). nc of Android's own toybox; the sleep keeps
  # the line open: nc hangs up when its input ends, before the hub has answered
  sh_ "su 0 ip rule del pref 9000 2>/dev/null; su 0 ip rule add pref 9000 to ${HUB%:*} uidrange 2000-2000 lookup wlan0" >/dev/null 2>&1 || echo "  (the shell could not be put on Wi-Fi: the next line may speak of mobile data)"
  local said; said=$(sh_ "(printf 'GET /health HTTP/1.0\r\nHost: $HUB\r\n\r\n'; sleep 2) | toybox nc -w 5 ${HUB/:/ }" 2>/dev/null | head -1 | tr -d '\r') || true
  if [[ $said == *' 200'* ]]; then echo "  hub: answers at $HUB over Wi-Fi"; else echo "  hub: NO answer at $HUB over Wi-Fi (is the kit up? else: pos-rider emulator stop, start)"; fi
}

apk() { # [U] the download; the committed debug key signs every one, so it installs over the last
  on; local f=${1:-} d=''
  if [ -z "$f" ]; then
    local run sha; read -r run sha < <(gh run list -R arsiihere/pos --workflow rider.yml --branch apk/rider --status success -L 1 --json databaseId,headSha -q '.[0] | "\(.databaseId) \(.headSha)"') || true
    [ -n "${run:-}" ] || die "no finished build on apk/rider (the fixer: git push origin <commit>:apk/rider)"
    d=$(mktemp -d); gh run download "$run" -R arsiihere/pos -n pos-rider-apk -D "$d"
    f=$(find "$d" -name 'pos-rider-*.apk' | head -1); echo "the APK of commit ${sha:0:9}"
  fi
  [ -f "$f" ] || die "no such file"
  adb install -r "$f"; [ -z "$d" ] || rm -rf "$d"
}

# What stands on the screen: "x y words", one line each. The app's pages are web pages; Android lists their words too.
screen() {
  sh_ 'uiautomator dump /sdcard/see.xml >/dev/null 2>&1 && cat /sdcard/see.xml' | python3 -I -c '
import re, sys, xml.etree.ElementTree as E
raw = sys.stdin.read()
end = raw.find("</hierarchy>")
if end < 0: sys.exit("the screen cannot be read (a moving picture on it?); take a shot")
for n in E.fromstring(raw[raw.index("<hierarchy"):end + 12]).iter("node"):
    words = " ".join((n.get("text") or n.get("content-desc") or "").split())
    b = [int(x) for x in re.findall(r"-?\d+", n.get("bounds", ""))]
    if words and len(b) == 4 and b[2] > b[0] and b[3] > b[1]: print((b[0] + b[2]) // 2, (b[1] + b[3]) // 2, words)'
}
tap() {
  [ -n "${1:-}" ] || die "tap which words?"
  local all hit; all=$(screen)
  hit=$(WORDS="$*" awk '{ x = $1; y = $2; $1 = $2 = ""; t = substr($0, 3); w = ENVIRON["WORDS"]; if (t == w) { print x, y; found = 1; exit } if (part == "" && index(tolower(t), tolower(w))) part = x " " y } END { if (!found && part != "") print part }' <<<"$all")
  [ -n "$hit" ] || die "\"$*\" is not on the screen (pos-rider emulator see)"
  sh_ input tap "${hit% *}" "${hit#* }"; echo "tapped $* ($hit)"
}
type_() {
  local t="$*"; [[ $t =~ ^[A-Za-z0-9\ .,:/_@#+-]+$ ]] || die "only Latin letters, numbers and . , : / _ @ # + -"
  sh_ input text "'${t// /%s}'"
}
shot() {
  local n=${1:-$(date +%H%M%S)}; [[ $n =~ ^[A-Za-z0-9._-]+$ ]] || die "a plain name"
  mkdir -p "$KIT/shots"; adb exec-out screencap -p >"$KIT/shots/$n.png"; echo "$KIT/shots/$n.png"
}

road() {
  local minutes=10 mock='' gpx=''
  for a in "$@"; do case "$a" in --mock) mock=1 ;; *.gpx) gpx=$a ;; *) [[ $a =~ ^[0-9]{1,3}$ ]] || die "road [minutes] [--mock] [road.gpx]"; minutes=$a ;; esac; done
  local points; points=$(python3 -I - "$minutes" "$gpx" <<'PY'
import math, sys, xml.etree.ElementTree as E
steps = max(2, int(sys.argv[1]) * 4)
if sys.argv[2]:
    road = [(float(p.get('lat')), float(p.get('lon'))) for p in E.parse(sys.argv[2]).getroot().iter() if p.tag.endswith('trkpt')]
    if not road: sys.exit('no trkpt in that file')
else:
    lat, lng = 31.3712, 74.2486                       # the kit's restaurant (lib.mjs POINT)
    stop = min(16, steps // 3); half = max(1, (steps - stop) // 2)
    out = [(lat + 0.012 * i / half, lng + 0.009 * math.sin(math.pi * i / half / 2)) for i in range(half + 1)]
    road = out + [out[-1]] * stop + out[::-1]
for i in range(steps):
    print('%.6f %.6f' % road[min(len(road) - 1, i * len(road) // steps)])
PY
) || die "that road cannot be read"
  [ -n "${ROAD_DRY:-}" ] || on
  if [ -n "$mock" ]; then # [U] Android itself marks what a test provider says as "mock"
    sh_ appops set com.android.shell android:mock_location allow
    sh_ cmd location providers add-test-provider gps; sh_ cmd location providers set-test-provider-enabled gps true
    trap 'sh_ cmd location providers remove-test-provider gps || true' EXIT
  fi
  local lat lng n=0
  while read -r lat lng <&3; do
    if [ -n "${ROAD_DRY:-}" ]; then echo "$lat $lng"; continue; fi
    if [ -n "$mock" ]; then sh_ cmd location providers set-test-provider-location gps --location "$lat,$lng" --accuracy 8 </dev/null
    else adb emu geo fix "$lng" "$lat" </dev/null >/dev/null; fi      # longitude first
    n=$((n + 1)); sleep "${ROAD_PAUSE:-15}"
  done 3<<<"$points"
  [ -n "${ROAD_DRY:-}" ] || echo "$n points in $minutes minutes${mock:+, marked as mock}"
}

c=${1:-help}; [ $# = 0 ] || shift
case "$c" in
  install) install_ ;;
  start) start "$@" ;;
  status) status ;;
  apk) apk "$@" ;;
  road) road "$@" ;;
  stop) on; adb emu kill; echo "the phone is off; its data stays" ;;
  open) on; sh_ am start -n "$APP/pos.rider.MainActivity" ;;
  kill) on; p=$(sh_ pidof "$APP" | tr -d '\r') || die "the app does not run"; sh_ run-as "$APP" kill -9 "$p"; echo "killed; Android may start its service again by itself" ;;  # a debug APK allows it
  force-stop) on; sh_ am force-stop "$APP"; echo "stopped as in the settings: nothing of it runs until somebody opens it" ;;
  reboot) on; adb reboot; sleep 10; booted; echo "the phone is on again" ;;
  lock) on; sh_ input keyevent KEYCODE_SLEEP ;;
  wake) on; sh_ input keyevent KEYCODE_WAKEUP; sh_ wm dismiss-keyguard ;;
  back) on; sh_ input keyevent KEYCODE_BACK ;;
  wifi|data) onoff "${1:-}"; on; if [ "$1" = on ]; then sh_ svc "$c" enable; else sh_ svc "$c" disable; fi ;;
  airplane) onoff "${1:-}"; on; if [ "$1" = on ]; then sh_ cmd connectivity airplane-mode enable; else sh_ cmd connectivity airplane-mode disable; fi ;;
  location) onoff "${1:-}"; on; if [ "$1" = on ]; then sh_ cmd location set-location-enabled true; else sh_ cmd location set-location-enabled false; fi ;;
  see) on; screen ;;
  tap) on; tap "$@" ;;
  point) # when `see` gives a wrong place (large letters, after scrolling): the place as it is in the picture of `shot`
    [[ ${1:-} =~ ^[0-9]{1,4}$ && ${2:-} =~ ^[0-9]{1,4}$ ]] || die "point <x> <y>, in pixels of the picture that shot makes"
    on; sh_ input tap "$1" "$2"; echo "touched $1 $2" ;;
  type) on; type_ "$@" ;;
  scroll) case "${1:-}" in down) from=70 to=30 ;; up) from=30 to=70 ;; *) die "scroll down|up" ;; esac
    on; read -r w h < <(sh_ wm size | tr -d '\r' | sed -n 's/.*: \([0-9]*\)x\([0-9]*\)$/\1 \2/p' | tail -1)
    [ "$(sh_ settings get system user_rotation | tr -d '\r')" != 1 ] || read -r h w <<<"$w $h"
    sh_ input swipe $((w / 2)) $((h * from / 100)) $((w / 2)) $((h * to / 100)) 600 ;;
  allow|deny) on; case "${1:-}" in
      notifications) if [ "$c" = allow ]; then sh_ pm grant "$APP" android.permission.POST_NOTIFICATIONS; else sh_ pm revoke "$APP" android.permission.POST_NOTIFICATIONS; fi ;;
      location) for p in FINE COARSE; do if [ "$c" = allow ]; then sh_ pm grant "$APP" "android.permission.ACCESS_${p}_LOCATION"; else sh_ pm revoke "$APP" "android.permission.ACCESS_${p}_LOCATION"; fi; done ;;
      battery) if [ "$c" = allow ]; then sh_ dumpsys deviceidle whitelist "+$APP"; else sh_ dumpsys deviceidle whitelist "-$APP"; fi ;;
      *) die "$c notifications|location|battery (exact alarms: Android 14 always gives them to this app)" ;;
    esac; echo "$c $1; Android may end the app when a permission is taken away: open it again" ;;
  shot) on; shot "$@" ;;
  turn) onoff "${1:-}"; on; sh_ settings put system accelerometer_rotation 0; if [ "$1" = on ]; then sh_ settings put system user_rotation 1; else sh_ settings put system user_rotation 0; fi ;;
  letters) [[ ${1:-} =~ ^(1\.[0-9]|2\.0)$ ]] || die "1.0 to 2.0"; on; sh_ settings put system font_scale "$1" ;;
  log) on; p=$(sh_ pidof "$APP" | tr -d '\r') || die "the app does not run"; adb logcat -d -t 400 --pid="$p" ;;
  *) sed -n '2,/^# The address/p' "$0" ;;
esac
