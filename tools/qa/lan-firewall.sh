#!/usr/bin/env bash
# QA-only (QA25, owner 2026-12-12): LAN access to the QA kit, as ufw rules. Runs as ROOT, so it takes ONE fixed word
# (on | off | status) and nothing else; the subnet comes from the laptop's own route, never from an argument.
#
# Install once (the owner, on the laptop):
#   sudo install -o root -g root -m 0755 tools/qa/lan-firewall.sh /usr/local/sbin/qa-kit-lan
#   echo "$USER ALL=(root) NOPASSWD: /usr/local/sbin/qa-kit-lan on, /usr/local/sbin/qa-kit-lan off, /usr/local/sbin/qa-kit-lan status" \
#     | sudo tee /etc/sudoers.d/qa-kit-lan && sudo chmod 0440 /etc/sudoers.d/qa-kit-lan && sudo visudo -cf /etc/sudoers.d/qa-kit-lan
# Then `qa-local/qa.sh lan on | off | status` and the Kit tab's LAN buttons run `sudo -n /usr/local/sbin/qa-kit-lan <word>`.
# Re-run the install line after this file changes (the root copy is what runs).
#
#   on      the hub (3300) and the device ports (3301-3312) from the LOCAL SUBNET only; the cloud (4300) and the fake
#           printers (9301 / 9302) never from the network (the hub reaches them on this laptop)
#   off     3300-3312, 4300, 9301-9302 refused from the network; this laptop itself (localhost, its own LAN address,
#           172.17.0.1) is unaffected: ufw accepts loopback before these rules
#   status  the kit's rules
# The Kit tab / control page (3399) listens on 127.0.0.1 only and is never opened. Every rule carries the comment
# qa-kit / qa-kit-lan, so on / off only ever touch the kit's own rules.
set -euo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin

[ "$(id -u)" = 0 ] || { echo "qa-kit-lan: run as root (sudo -n /usr/local/sbin/qa-kit-lan on|off|status)" >&2; exit 1; }
command -v ufw >/dev/null || { echo "qa-kit-lan: ufw is not installed" >&2; exit 1; }

DEVICE_PORTS=3300:3312
SHUT_PORTS=(3300:3312 4300 9301:9302)

subnet() {
  local dev net
  dev=$(ip -4 route get 1.1.1.1 | awk '{for(i=1;i<=NF;i++) if($i=="dev"){print $(i+1); exit}}')
  net=$(ip -4 route show dev "$dev" proto kernel scope link | awk 'NR==1{print $1}')
  case "$net" in
    10.* | 192.168.* | 172.1[6-9].* | 172.2[0-9].* | 172.3[01].*) ;;
    *) echo "qa-kit-lan: the laptop's network '$net' is not a private LAN: refusing" >&2; exit 1 ;;
  esac
  [[ "$net" =~ ^[0-9.]+/(1[6-9]|2[0-9]|3[0-2])$ ]] || { echo "qa-kit-lan: subnet '$net' is wider than /16: refusing" >&2; exit 1; }
  echo "$net"
}

drop_kit_rules() { # delete every rule commented qa-kit*, highest number first
  local nums
  nums=$(ufw status numbered | sed -n 's/^\[ *\([0-9]\+\)\].*# qa-kit.*/\1/p' | sort -rn)
  for n in $nums; do ufw --force delete "$n" >/dev/null; done
}

deny_all() { # prepend: the denies end up below the allow added after them
  local p
  for p in "${SHUT_PORTS[@]}"; do ufw prepend deny proto tcp to any port "$p" comment 'qa-kit' >/dev/null; done
}

case "${1:-}" in
  on)
    net=$(subnet)
    drop_kit_rules
    deny_all
    ufw prepend allow proto tcp from "$net" to any port "$DEVICE_PORTS" comment 'qa-kit-lan' >/dev/null
    echo "LAN access ON: hub 3300 + device ports 3301-3312 from $net only; 4300 / 9301-9302 refused from the network"
    ;;
  off)
    drop_kit_rules
    deny_all
    echo "LAN access OFF: 3300-3312, 4300, 9301-9302 refused from the network (this laptop still reaches them)"
    ;;
  status)
    ufw status | grep -q '^Status: active' || echo "WARNING: ufw is INACTIVE: these rules do nothing"
    rules=$(ufw status | grep 'qa-kit' || true)
    if [ -z "$rules" ]; then echo "LAN access: no kit rules (ufw's own rules decide)";
    elif grep -q 'qa-kit-lan' <<<"$rules"; then echo "LAN access ON"; else echo "LAN access OFF"; fi
    [ -n "$rules" ] && echo "$rules"
    ;;
  *) echo "usage: qa-kit-lan on | off | status" >&2; exit 2 ;;
esac
