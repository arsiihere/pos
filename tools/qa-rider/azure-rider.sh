#!/usr/bin/env bash
# Creates the RIDER app's QA server on the owner's Azure FREE account, from Azure Cloud Shell (Bash). Guide: docs/runbooks/qa-rider-server.md
#   bash azure-rider.sh            look for a size and region that fit, show the cost, create the server, set the cost mails
#   bash azure-rider.sh status     how far the setup on the server is, then whether all is well
#   bash azure-rider.sh open       a terminal on the server (from this Cloud Shell; it makes the key it needs)
#   bash azure-rider.sh desktop    the server's desktop, through this Cloud Shell
#   bash azure-rider.sh restart    restart the server
#   bash azure-rider.sh pause      switch it off: only the disk and the address cost then; everything on it stays
#   bash azure-rider.sh resume     switch it on again
#   bash azure-rider.sh move       delete it and make it again in another region (never the one it is in now)
#   bash azure-rider.sh delete     delete everything this file made
# A machine of its own, beside the one of 08e: other group, other names; it never reads or changes the group qa-server-rg. It creates nothing if
# nothing fits. Safe to run again: a server that is there is never touched. This file is public: no address, key or password in it.
# Made from tools/qa-server/azure.sh.
set -euo pipefail

RG=qa-rider-rg; VM=qa-rider; BUDGET=qa-rider-budget; KEY=~/.ssh/qa_rider
LANE=${POS_RIDER_LANE:-lane-05/rider-app}
SETUP=https://raw.githubusercontent.com/arsiihere/pos/$LANE/tools/qa-rider/setup-rider.sh
IMAGE=Canonical:ubuntu-24_04-lts:server:latest       # Ubuntu 24.04 LTS, x86
DISK_GB=64
LIMIT=200                                            # USD a month: anything dearer is left out
IP_MONTH=3.65                                        # a static address, 0.005 USD an hour
DISK_FALLBACK=12                                     # used only if the disk's price cannot be read
END=${POS_RIDER_END:-2027-01-20}                     # the day both servers move away from the free account (docs/runbooks/qa-server.md, section 6)
# The Android emulator needs a virtual machine inside this one ("nested virtualization"). Only sizes whose page at Microsoft says it is supported
# (read 2026-12-30). Dasv4 looks the same and does NOT have it; B sizes and ARM neither.
SIZES='^Standard_D4(as_v5|ads_v5|s_v5|ds_v5|s_v4|ds_v4|s_v3)$'
# Only countries where Claude is offered (anthropic.com/supported-countries, read 2026-12-30). Hong Kong (eastasia) is NOT: no Claude Code there.
REGIONS=${POS_RIDER_REGIONS:-centralindia southindia uaenorth southeastasia southafricanorth italynorth germanywestcentral swedencentral polandcentral francecentral northeurope westeurope uksouth eastus2 eastus centralus northcentralus westus2 westus3 canadacentral}
TMP=$(mktemp -d); trap 'rm -r "$TMP"' EXIT

say() { printf '\n\033[1m== %s\033[0m\n' "$*"; }
stop() { printf '\n\033[1;31mSTOP: %s\033[0m\n' "$*" >&2; exit 1; }
on_server() { az vm run-command invoke -g $RG -n $VM --command-id RunShellScript --query 'value[0].message' -o tsv --scripts "$1"; }

free_account() { # only an account with a spending limit: then Azure cannot charge the card
  local id p
  for id in $(az account list --query "[?state=='Enabled'].id" -o tsv); do
    p=$(az rest --method get --url "https://management.azure.com/subscriptions/$id?api-version=2022-12-01" --query 'subscriptionPolicies.[quotaId,spendingLimit]' -o tsv | tr '\n' ' ')
    case "$p" in FreeTrial*On*) az account set --subscription "$id"; SUB=$id; echo "  free account found, its spending limit is ON"; return ;; esac
  done
  stop "no free account with its spending limit ON is signed in here. Nothing was created."
}

# One line per size that is open to this account in this region and fits its vCPU limit: rank, region, price, size. rank 0 = D4as_v5, 1 = another.
look() { # region, its place in the list
  local r=$1 n=$2 left f
  az vm list-usage -l "$r" -o json >"$TMP/use.json" 2>"$TMP/err" || { echo "  $r: not open to this account"; return 0; }
  left=$(jq -r '[.[]|select((.name.value|ascii_downcase)=="cores")|(.limit|tonumber)-(.currentValue|tonumber)]|first // 0' "$TMP/use.json")
  if [ "$left" -lt 4 ]; then echo "  $r: vCPU limit leaves $left, 4 are needed"; return 0; fi     # the other server uses its own region's
  az vm list-skus -l "$r" --resource-type virtualMachines -o json >"$TMP/skus.json" 2>"$TMP/err" || { echo "  $r: sizes cannot be read"; return 0; }
  jq -r --arg sizes "$SIZES" --argjson left "$left" --slurpfile use "$TMP/use.json" '
    ($use[0]|map({key:(.name.value|ascii_downcase),value:((.limit|tonumber)-(.currentValue|tonumber))})|from_entries) as $free
    | .[] | . as $s | (.capabilities|map({key:.name,value:.value})|from_entries) as $c
    | select(.name|test($sizes))
    | select([.restrictions[]?|select(.type=="Location")]|length==0)
    | select(($c.CpuArchitectureType // "x64")=="x64" and $c.PremiumIO=="True" and (($c.HyperVGenerations // "")|contains("V2")) and $c.TrustedLaunchDisabled!="True")
    | ($c.vCPUs|tonumber) as $v | ($c.MemoryGB|tonumber) as $m
    | select($v<=$left and $v<=($free[.family|ascii_downcase] // 0) and $v==4 and $m>=16)
    | (if .name=="Standard_D4as_v5" then 0 else 1 end)
    | "\(.) \($s.name)"' "$TMP/skus.json" | sort -n | head -15 >"$TMP/fit"
  if [ ! -s "$TMP/fit" ]; then echo "  $r: vCPU limit leaves $left, but no fitting size is open"; return 0; fi
  f=$(awk '{printf "%sarmSkuName eq '\''%s'\''",(NR>1?" or ":""),$2}' "$TMP/fit")
  curl -fsS -G --retry 3 https://prices.azure.com/api/retail/prices --data-urlencode "\$filter=serviceName eq 'Virtual Machines' and priceType eq 'Consumption' and armRegionName eq '$r' and ($f)" >"$TMP/price.json" ||
    { echo "  $r: prices cannot be read, left out"; return 0; }
  curl -fsS -G --retry 3 https://prices.azure.com/api/retail/prices --data-urlencode "\$filter=serviceName eq 'Storage' and priceType eq 'Consumption' and armRegionName eq '$r' and meterName eq 'P6 LRS Disk'" >"$TMP/disk.json" || echo '{}' >"$TMP/disk.json"
  jq -r --rawfile fit "$TMP/fit" --slurpfile d "$TMP/disk.json" --arg r "$r" --argjson n "$n" --argjson ip $IP_MONTH --argjson fb $DISK_FALLBACK --argjson lim $LIMIT '
    ([$d[0].Items[]?|select(.skuName=="P6 LRS")|.retailPrice]|max // $fb) as $disk
    | ([.Items[]|select(((.productName+" "+.skuName+" "+.meterName)|test("Windows|Spot|Low Priority|CloudServices|Cloud Services")|not) and .retailPrice>0)]) as $p
    | $fit|split("\n")[]|select(.!="")|split(" ") as [$rank,$s]
    | ([$p[]|select(.armSkuName==$s)|.retailPrice]|max) as $h | select($h!=null)
    | ($h*730+$disk+$ip) as $m | select($m<$lim) | "\($rank) \($n) \($m*100|round/100) \($r) \($s)"' "$TMP/price.json" >"$TMP/new"
  sort -n -k1,1 -k3,3 "$TMP/new" | tee -a "$TMP/all" | awk -v r="$r" -v l="$left" 'NR==1{printf "  %s: vCPU limit leaves %s, open: %s, about %s USD a month\n",r,l,$5,$3} END{if(!NR) print "  " r ": what is open costs too much or has no price"}'
}

create() { # region size
  local r=$1 s=$2
  printf '#cloud-config\nruncmd:\n  - [bash, -c, "curl -fsSL --retry 20 --retry-delay 5 --retry-all-errors -o /root/setup.sh %s && bash /root/setup.sh install --no-wait"]\n' "$SETUP" >"$TMP/init.yml"
  az group create -n $RG -l "$r" -o none
  if az vm create -g $RG -n $VM -l "$r" --size "$s" --image $IMAGE --admin-username azureuser --generate-ssh-keys \
      --os-disk-size-gb $DISK_GB --storage-sku Premium_LRS --os-disk-delete-option Delete \
      --public-ip-sku Standard --public-ip-address-allocation static --nsg-rule SSH \
      --custom-data "$TMP/init.yml" -o none 2>"$TMP/err"; then return 0; fi
  echo "  Azure refused: $(grep -oE '"?(code|message)"?: ?"?[^"]{5,200}|\((\w+)\)[^"]{0,200}' "$TMP/err" | head -2 | tr '\n' ' ')"
  echo "  removing what was begun there"; az group delete -n $RG -y -o none
  return 1
}

# Asked on the new server itself, before anything is installed: does claude.ai give the installer there, or the page for countries without Claude?
claude_there() {
  local a _
  for _ in 1 2 3; do
    a=$(on_server 'x=$(curl -sSL -m 30 https://claude.ai/install.sh | head -c 2); echo "SEEN=[$x]"; curl -sS -m 20 https://claude.ai/cdn-cgi/trace | grep "^loc="' </dev/null 2>/dev/null || true)
    case "$a" in
      *'SEEN=[#!]'*) echo "  Claude works there"; return 0 ;;
      *'SEEN=[<'*) echo "  Claude does NOT work there (claude.ai sees the country as: $(grep -o 'loc=[A-Z]*' <<<"$a" | cut -d= -f2))"; return 1 ;;
    esac
    sleep "${POS_RIDER_ASK:-20}"
  done
  echo "  no clear answer; the setup looks again by itself"; return 0
}

budget() { # it counts this group only; the other server's budget is not touched
  local url="https://management.azure.com/subscriptions/$SUB/resourceGroups/$RG/providers/Microsoft.Consumption/budgets/$BUDGET?api-version=2023-05-01" mail
  if az rest --method get --url "$url" -o none 2>/dev/null; then echo "  the budget is there already"; return; fi
  mail=$(az account show --query user.name -o tsv | sed 's/.*#//'); [[ "$mail" =~ ^[^@\ ]+@[^@\ ]+\.[^@\ ]+$ ]] || mail=
  jq -n --arg s "$(date -u +%Y-%m-01T00:00:00Z)" --arg m "$mail" '
    def note($t): {enabled:true,operator:"GreaterThanOrEqualTo",threshold:$t,thresholdType:"Actual",contactRoles:["Owner"],contactEmails:(if $m=="" then [] else [$m] end)};
    {properties:{category:"Cost",amount:100,timeGrain:"Monthly",timePeriod:{startDate:$s,endDate:"2027-12-31T00:00:00Z"},notifications:{first:note(50),second:note(80)}}}' >"$TMP/budget.json"
  if az rest --method put --url "$url" --body "@$TMP/budget.json" -o none 2>"$TMP/err"; then echo "  a mail comes when THIS server has cost 50 and 80 USD in a month"; return; fi
  echo "  NOT SET YET: a new account often cannot have a budget in its first day or two. Run this same block again tomorrow; it only sets the budget then."
}

main() {
  say "1/5 the account"; free_account
  if [ "$(az group exists -n $RG)" = true ]; then
    if az vm show -g $RG -n $VM -o none 2>/dev/null; then
      echo "  the server is there already; it is not touched"; say "the budget"; budget; say "the server"; finish; return
    fi
    stop "the group $RG is there without a server (an earlier try was cut off). Run: bash azure-rider.sh delete, then this again."
  fi
  for p in Microsoft.Compute Microsoft.Network Microsoft.Storage Microsoft.Consumption; do az provider register -n $p --wait -o none; done
  say "2/5 which sizes and regions are open to you (up to a minute for each region)"
  local r n=0 rank m s left ok='' tries=0; : >"$TMP/all"
  for r in $REGIONS; do
    n=$((n + 1)); look "$r" "$n"
    if [ "$(awk '{print $4}' "$TMP/all" | sort -u | wc -l)" -ge 4 ]; then break; fi
  done
  [ -s "$TMP/all" ] || stop "no size with 4 vCPU, 16 GB and nested virtualization fits your free account in any region, under $LIMIT USD a month. NOTHING was created. Send this screen to the lead."
  sort -n -k1,1 -k2,2 -k3,3 "$TMP/all" | awk '!seen[$1" "$4]++' | head -5 >"$TMP/order"
  while read -r rank n m r s; do
    tries=$((tries + 1))
    say "3/5 chosen: $s in $r"
    [ "$rank" -le 0 ] || echo "  Standard_D4as_v5 is not open to you nearby; this is as good."
    left=$(( ($(date -u -d "$END" +%s) - $(date -u +%s)) / 86400 )); [ "$left" -gt 0 ] || left=30
    awk -v m="$m" -v d="$left" -v e="$END" 'BEGIN{printf "  cost: about %.0f USD a month (server, 64 GB disk, static address)\n  until %s (%d days): about %.0f USD. The same 200 USD also pay the other server.\n",m,e,d,m*d/30.4}'
    echo "  Creating it in 10 seconds. Ctrl+C stops it."; sleep "${POS_RIDER_WAIT:-10}"
    say "4/5 creating the server (2 to 4 minutes)"
    if create "$r" "$s" </dev/null; then
      echo "  created. Asking it whether Claude works in $r (about a minute)"
      if claude_there; then ok=1; break; fi
      echo "  deleting it; the next region follows (a few minutes)"; az group delete -n $RG -y -o none </dev/null
    fi
  done <"$TMP/order"
  [ -n "$ok" ] || stop "none of $tries places worked (refused by Azure, or no Claude there). NOTHING was left behind. Send this screen to the lead."
  say "5/5 the budget mails"; budget
  say "DONE"; finish
}
finish() {
  echo "  The server sets itself up now, 15 to 25 minutes. You can close this. Later: bash azure-rider.sh status"
}

# This Cloud Shell may be a new one with no key: it makes one and the server learns it (over Azure's own channel, not over SSH).
let_me_in() {
  mkdir -p ~/.ssh; [ -f "$KEY" ] || ssh-keygen -q -t ed25519 -f "$KEY" -N '' -C cloudshell
  on_server "/usr/local/bin/pos-rider add-key '$(cut -d' ' -f1,2 "$KEY.pub") cloudshell'" >/dev/null
  IP=$(az vm show -d -g $RG -n $VM --query publicIps -o tsv)
}
ssh_in() { ssh -i "$KEY" -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new "$@"; }

case "${1:-}" in
  '') main ;;
  status) free_account >/dev/null; on_server 'tail -n 12 /var/log/pos-rider-setup.log 2>/dev/null || echo "the setup has not begun yet; look again in 2 minutes"; ! grep -q "^SETUP DONE" /var/log/pos-rider-setup.log 2>/dev/null || /usr/local/bin/pos-rider check' ;;
  open) free_account >/dev/null; let_me_in; ssh_in -t "qa@$IP" ;;
  desktop) free_account >/dev/null; let_me_in
    echo "  the desktop's password: $(ssh_in "qa@$IP" pos-rider desktop-password)"
    echo "  Now: the sign 'Web preview' at the top of Cloud Shell, Configure, port 8080, Open and browse; then /vnc.html, Connect. Ctrl+C ends it."
    ssh_in -N -L 8080:127.0.0.1:6080 "qa@$IP" ;;
  restart) free_account >/dev/null; az vm restart -g $RG -n $VM -o none; echo "restarted" ;;
  pause) free_account >/dev/null; az vm deallocate -g $RG -n $VM -o none; echo "off. Only the disk and the address cost now, about 0.50 USD a day. On again: bash azure-rider.sh resume" ;;
  resume) free_account >/dev/null; az vm start -g $RG -n $VM -o none; echo "on. After about 5 minutes the kit and both sessions are back" ;;
  move) free_account
    now=$(az vm show -g $RG -n $VM --query location -o tsv 2>/dev/null || true); echo "  the server is in: ${now:-nowhere}"
    read -r -p "This deletes the RIDER server and makes a new one in another region. The 08e server is not touched. Type DELETE: " a; [ "$a" = DELETE ] || stop "nothing was deleted"
    if [ "$(az group exists -n $RG)" = true ]; then echo "  deleting (3 to 5 minutes)"; az group delete -n $RG -y -o none; fi
    keep=''; for r in $REGIONS; do [ "$r" = "$now" ] || keep="$keep $r"; done; REGIONS=$keep
    main ;;
  delete) free_account
    read -r -p "This deletes the RIDER server and everything on it. The findings are in docs/plans/12r-status.md? Type DELETE: " a; [ "$a" = DELETE ] || stop "nothing was deleted"
    az group delete -n $RG -y; echo "deleted (its budget with it)" ;;
  *) stop "bash azure-rider.sh, or with status, open, desktop, restart, pause, resume, move or delete" ;;
esac
