#!/usr/bin/env bash
# QA-only (QA25, owner 2026-12-12): drive the owner's real Android tablet over WIRELESS adb (same Wi-Fi, no USB).
# A FIXED allowlist of subcommands: every argument is checked (whole numbers, a small text alphabet, fixed names); no
# free-text shell command reaches the device. The Kit tab (qa-local/src/kit.ts) runs only shot / wifi-off 60 / sleep /
# wake through qa.sh device. DEMO DATA only.
#
#   tools/qa/device.sh status                 adb state, model, Android, screen, Wi-Fi, awake / asleep
#   tools/qa/device.sh connect [IP:PORT]      adb connect (the address is saved; no argument = the saved one). Never pairs.
#   tools/qa/device.sh shot                   screenshot -> qa-local/slips/device/<YYMMDD-HHMMSS>.png (prints the path)
#   tools/qa/device.sh tap X Y                a tap at device pixels X Y (portrait 1200 x 2000 on the TCL)
#   tools/qa/device.sh swipe X1 Y1 X2 Y2 [ms] a swipe (default 300 ms)
#   tools/qa/device.sh text "..."             types text: letters, digits, space and . , @ _ + - : / only
#   tools/qa/device.sh back | home | wake | sleep
#   tools/qa/device.sh wifi off N             Wi-Fi off, back on BY ITSELF after N s (5-600): the tablet runs the timer,
#                                             because Wi-Fi off drops this wireless adb link; then adb reconnects.
#                                             WARNING (QA25, TCL Android 11): Android turns Wireless debugging OFF
#                                             when Wi-Fi drops, so adb does NOT come back: the owner must switch it on
#                                             again and give the new IP:PORT (connect IP:PORT). Use it only with the owner at hand.
#   tools/qa/device.sh open chrome <device>   the kit device <device> (tablet1 | tablet2 | pass) in Chrome on the tablet
#   tools/qa/device.sh open app               starts the Capacitor app (pk.arifchatkhara.pos)
#   tools/qa/device.sh cdp chrome | app       adb forward: Chrome -> 127.0.0.1:9222, the app's WebView -> 127.0.0.1:9223
#                                             (Playwright chromium.connectOverCDP('http://127.0.0.1:9222'))
#   tools/qa/device.sh cdp off                removes those forwards
#   tools/qa/device.sh app-pair tablet1 | tablet2 | pass   the app (connected to <LAN_IP>:3300) becomes that kit device
#   tools/qa/device.sh inspect chrome | app [text]   via CDP: url, viewport (CSS px), dpr, console errors since attach,
#                                             and the screen position (device px) of visible elements whose text has [text]
set -euo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
QA=$ROOT/qa-local
STATE=$QA/.state
ADDR_FILE=$STATE/device-addr
SHOTS=$QA/slips/device
APP_ID=pk.arifchatkhara.pos
CDP_CHROME=9222
CDP_APP=9223

die() { echo "device: $*" >&2; exit 2; }
usage() { sed -n '2,/^set -euo/p' "$0" | sed -e '$d' -e 's/^# \{0,1\}//'; exit 2; }
int() { [[ "$1" =~ ^[0-9]{1,5}$ ]] || die "'$1' is not a whole number"; }

addr() {
  [ -f "$ADDR_FILE" ] || die "no device address saved yet: tools/qa/device.sh connect <IP:PORT>"
  cat "$ADDR_FILE"
}
online() { [ "$(adb -s "$(addr)" get-state 2>/dev/null || true)" = device ]; }
reconnect() { # quiet: one adb connect to the saved address, then the state
  adb connect "$(addr)" >/dev/null 2>&1 || true
  online
}
need() {
  online && return 0
  reconnect && return 0
  die "the tablet ($(addr)) is not connected. Wireless debugging may be off or its port changed (reboot / Wi-Fi toggle): open Settings > Developer options > Wireless debugging on the tablet and give the kit operator the new IP:PORT (tools/qa/device.sh connect IP:PORT). No re-pairing needed."
}
sh_() { adb -s "$(addr)" shell "$@"; }

lan_ip() { ip -4 route get 1.1.1.1 | awk '{for(i=1;i<=NF;i++) if($i=="src"){print $(i+1); exit}}'; }

cmd=${1:-}
[ -n "$cmd" ] || usage
shift || true
case "$cmd" in
  connect)
    if [ $# -ge 1 ]; then
      [[ "$1" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}:[0-9]{2,5}$ ]] || die "address must be IP:PORT"
      mkdir -p "$STATE"; echo "$1" >"$ADDR_FILE"
    fi
    adb connect "$(addr)"
    online && echo "connected: $(addr)" || die "adb connect $(addr) failed (wireless debugging off, or a new port)"
    ;;
  status)
    if ! online && ! reconnect; then echo "tablet $(addr): NOT connected"; exit 1; fi
    d=$(addr)
    echo "tablet $d: connected"
    echo "model: $(sh_ getprop ro.product.manufacturer | tr -d '\r') $(sh_ getprop ro.product.model | tr -d '\r') · Android $(sh_ getprop ro.build.version.release | tr -d '\r') (API $(sh_ getprop ro.build.version.sdk | tr -d '\r'))"
    echo "screen: $(sh_ wm size | tr -d '\r' | sed 's/.*: //') px · density $(sh_ wm density | tr -d '\r' | sed 's/.*: //') dpi"
    echo "wifi: $(sh_ cmd wifi status 2>/dev/null | tr -d '\r' | grep -m1 -i 'connected to\|disabled\|not connected' || echo '?')"
    pw=$(sh_ dumpsys power 2>/dev/null | tr -d '\r' || true); ap=$(sh_ dumpsys package "$APP_ID" 2>/dev/null | tr -d '\r' || true)
    echo "power: $(grep -m1 -o 'mWakefulness=[A-Za-z]*' <<<"$pw" || echo '?')"
    echo "app: $(grep -m1 -o 'versionName=[^ ]*' <<<"$ap" || echo 'not installed')"
    ;;
  shot)
    need
    mkdir -p "$SHOTS"
    f=$SHOTS/$(date '+%y%m%d-%H%M%S').png
    adb -s "$(addr)" exec-out screencap -p >"$f"
    [ -s "$f" ] || { rm -f "$f"; die "screencap returned nothing"; }
    echo "$f"
    ;;
  tap)
    [ $# -eq 2 ] || die "usage: tap X Y"
    int "$1"; int "$2"; need; sh_ input tap "$1" "$2"; echo "tap $1 $2"
    ;;
  swipe)
    [ $# -ge 4 ] && [ $# -le 5 ] || die "usage: swipe X1 Y1 X2 Y2 [ms]"
    for v in "$@"; do int "$v"; done
    need; sh_ input swipe "$1" "$2" "$3" "$4" "${5:-300}"; echo "swipe $*"
    ;;
  text)
    [ $# -eq 1 ] || die 'usage: text "..."'
    [[ "$1" =~ ^[A-Za-z0-9\ .,@_+:/-]{1,200}$ ]] || die "text: only letters, digits, space and . , @ _ + - : / (1-200 chars)"
    need; sh_ input text "'${1// /%s}'"; echo "typed ${#1} chars"
    ;;
  back) need; sh_ input keyevent KEYCODE_BACK; echo back ;;
  home) need; sh_ input keyevent KEYCODE_HOME; echo home ;;
  wake) need; sh_ input keyevent KEYCODE_WAKEUP; sleep 0.5; pw=$(sh_ dumpsys power | tr -d '\r' || true); echo "wake: $(grep -m1 -o 'mWakefulness=[A-Za-z]*' <<<"$pw")" ;;
  sleep) need; sh_ input keyevent KEYCODE_SLEEP; echo "sleep: screen off" ;;
  wifi | wifi-off)
    # "wifi off N" or "wifi-off N"
    if [ "$cmd" = wifi ]; then [ "${1:-}" = off ] || die "usage: wifi off N"; shift; fi
    [ $# -eq 1 ] || die "usage: wifi off N (seconds, 5-600)"
    int "$1"; n=$((10#$1)); [ "$n" -ge 5 ] && [ "$n" -le 600 ] || die "N must be 5-600 seconds"
    need
    # the tablet runs the whole off / wait / on itself (setsid + nohup: it outlives this adb session, which Wi-Fi off cuts)
    sh_ "setsid nohup sh -c 'sleep 1; svc wifi disable; sleep $n; svc wifi enable' </dev/null >/dev/null 2>&1 &"
    echo "$(date +%T) Wi-Fi OFF on the tablet for $n s (it turns itself back on at about $(date -d "+$((n + 1)) sec" +%T))"
    sleep $((n + 6))
    for _ in $(seq 1 12); do
      if reconnect; then echo "$(date +%T) Wi-Fi back, adb reconnected ($(addr))"; exit 0; fi
      sleep 5
    done
    echo "$(date +%T) Wi-Fi should be back, but adb did not reconnect to $(addr): wireless debugging may have turned itself off or changed port. On the tablet: Developer options > Wireless debugging, then give the kit operator the new IP:PORT." >&2
    exit 1
    ;;
  open)
    need
    case "${1:-}" in
      chrome)
        case "${2:-}" in tablet1) p=3303 ;; tablet2) p=3304 ;; pass) p=3311 ;; *) die "usage: open chrome tablet1 | tablet2 | pass" ;; esac
        url="http://$(lan_ip):$p/qa/device"
        sh_ am start -a android.intent.action.VIEW -d "$url" com.android.chrome >/dev/null
        echo "Chrome: $url"
        ;;
      app) sh_ monkey -p "$APP_ID" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1; echo "app started ($APP_ID)" ;;
      *) die "usage: open chrome <device> | open app" ;;
    esac
    ;;
  cdp)
    case "${1:-}" in
      chrome)
        need
        sh_ cat /proc/net/unix | grep -q '@chrome_devtools_remote' || die "Chrome's DevTools socket is not there: open Chrome on the tablet first"
        adb -s "$(addr)" forward tcp:$CDP_CHROME localabstract:chrome_devtools_remote >/dev/null
        echo "Chrome CDP: http://127.0.0.1:$CDP_CHROME (chromium.connectOverCDP)"
        ;;
      app)
        need
        pid=$(sh_ pidof "$APP_ID" | tr -d '\r' | awk '{print $1}')
        [ -n "$pid" ] || die "the app is not running: tools/qa/device.sh open app"
        sock=$(sh_ cat /proc/net/unix | tr -d '\r' | grep -o "@webview_devtools_remote_$pid" | head -1)
        [ -n "$sock" ] || die "no WebView DevTools socket for pid $pid (not a debug build?)"
        adb -s "$(addr)" forward tcp:$CDP_APP "localabstract:${sock#@}" >/dev/null
        echo "app WebView CDP: http://127.0.0.1:$CDP_APP (chromium.connectOverCDP)"
        ;;
      off) adb -s "$(addr)" forward --remove tcp:$CDP_CHROME 2>/dev/null || true; adb -s "$(addr)" forward --remove tcp:$CDP_APP 2>/dev/null || true; echo "CDP forwards removed" ;;
      *) die "usage: cdp chrome | app | off" ;;
    esac
    ;;
  app-pair)
    # the app as a kit tablet (its WebView must be on the hub: connect it to <LAN_IP>:3300 first)
    case "${1:-}" in tablet1 | tablet2) dev=$1 ;; pass) dev=passTablet ;; *) die "usage: app-pair tablet1 | tablet2 | pass" ;; esac
    "$0" cdp app >/dev/null
    (cd "$ROOT" && apps/hub/node_modules/.bin/tsx "$QA/src/app-pair.ts" "$dev")
    ;;
  inspect)
    case "${1:-}" in chrome) port=$CDP_CHROME ;; app) port=$CDP_APP ;; *) die "usage: inspect chrome | app [text]" ;; esac
    [ $# -le 2 ] || die "usage: inspect chrome | app [text]"
    if [ $# -eq 2 ]; then [[ "$2" =~ ^[A-Za-z0-9\ .,@_+:/-]{1,60}$ ]] || die "inspect text: letters, digits, space and . , @ _ + - : / only"; fi
    "$0" cdp "$1" >/dev/null
    need
    # where the page sits on the screen: the content view's bounds (uiautomator). The app: its WebView; Chrome: the
    # compositor view, whose bottom edge is the page's bottom (the toolbar is above the page inside it)
    sh_ uiautomator dump /sdcard/qa-ui.xml >/dev/null 2>&1 || true
    ui=$(sh_ cat /sdcard/qa-ui.xml 2>/dev/null | tr '>' '\n' || true)
    pat='compositor_view_holder'; [ "$1" = app ] && pat='class="android.webkit.WebView"'
    bounds=$(grep -m1 "$pat" <<<"$ui" | grep -o 'bounds="\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]"' | tr -c '0-9\n' ',' | sed 's/^,*//; s/,*$//; s/,,*/,/g' || true)
    (cd "$ROOT" && apps/hub/node_modules/.bin/tsx "$QA/src/cdp.ts" "$port" "${2:-}" "$bounds")
    ;;
  *) usage ;;
esac
