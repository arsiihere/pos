#!/usr/bin/env bash
# Creates the server of 02q (table QR ordering) on an Azure FREE account, from Azure Cloud Shell (Bash). Guide:
# docs/runbooks/qr-server.md. Made from tools/qa-server/azure.sh (08e); it never touches the server of 08e.
#   bash azure.sh            look for a size and region that fit, show the cost, create the server
#   bash azure.sh status     how far the setup on the server is
#   bash azure.sh line-b     a second fixer and QA on the SAME server (costs nothing more); stops by itself if there is no room
#   bash azure.sh status-b   how far the setup of line B is
#   bash azure.sh restart    restart the server
#   bash azure.sh night      Azure switches the server off every night at 3:00 (Karachi) by itself; off costs only the disk and the address
#   bash azure.sh stop       switch it off now       bash azure.sh start   switch it on again (same address, nothing is lost)
#   bash azure.sh delete     delete everything this file made
# It creates nothing if nothing fits. Safe to run again: a server that is there is never touched. This file is public:
# no address, key or password in it.
set -euo pipefail

RG=qr-server-rg; VM=qr-server
LANE=${POS_QA_LANE:-qr/02q-table-ordering}
SETUP=https://raw.githubusercontent.com/arsiihere/pos/$LANE/tools/qr-server/setup.sh
IMAGE=Canonical:ubuntu-24_04-lts:server:latest       # Ubuntu 24.04 LTS, x86
DISK_GB=64
LIMIT=200                                            # USD a month: anything dearer is left out
IP_MONTH=3.65                                        # a static address, 0.005 USD an hour
DISK_FALLBACK=12                                     # used only if the disk's price cannot be read
REGIONS=${POS_QA_REGIONS:-centralindia southindia uaenorth southeastasia eastasia southafricanorth italynorth germanywestcentral swedencentral polandcentral francecentral northeurope westeurope uksouth eastus2 eastus centralus northcentralus westus2 westus3 canadacentral}
TMP=$(mktemp -d); trap 'rm -r "$TMP"' EXIT

say() { printf '\n\033[1m== %s\033[0m\n' "$*"; }
stop() { printf '\n\033[1;31mSTOP: %s\033[0m\n' "$*" >&2; exit 1; }
on_server() { az vm run-command invoke -g $RG -n $VM --command-id RunShellScript --query 'value[0].message' -o tsv --scripts "$1"; }

free_account() { # only an account with a spending limit: then Azure cannot charge the card
  local id p
  for id in $(az account list --query "[?state=='Enabled'].id" -o tsv); do
    p=$(az rest --method get --url "https://management.azure.com/subscriptions/$id?api-version=2022-12-01" --query 'subscriptionPolicies.[quotaId,spendingLimit]' -o tsv | tr '\n' ' ')
    case "$p" in FreeTrial*On*) az account set --subscription "$id"; echo "  free account found, its spending limit is ON"; return ;; esac
  done
  stop "no free account with its spending limit ON is signed in here. Nothing was created."
}

# One line per size that is open to this account in this region and fits its vCPU limit: rank, region, price, size.
# rank 0 = D4as_v5; 1 = another 4 vCPU, 16 GB or more; 2 = the same, burstable (B); 3 = 4 vCPU, 8 GB; 4 = 2 vCPU, 8 GB or more
look() { # region, its place in the list
  local r=$1 n=$2 left f
  az vm list-usage -l "$r" -o json >"$TMP/use.json" 2>"$TMP/err" || { echo "  $r: not open to this account"; return 0; }
  left=$(jq -r '[.[]|select((.name.value|ascii_downcase)=="cores")|(.limit|tonumber)-(.currentValue|tonumber)]|first // 0' "$TMP/use.json")
  if [ "$left" -lt 2 ]; then echo "  $r: vCPU limit leaves $left, too few"; return 0; fi
  az vm list-skus -l "$r" --resource-type virtualMachines -o json >"$TMP/skus.json" 2>"$TMP/err" || { echo "  $r: sizes cannot be read"; return 0; }
  jq -r --argjson left "$left" --slurpfile use "$TMP/use.json" '
    ($use[0]|map({key:(.name.value|ascii_downcase),value:((.limit|tonumber)-(.currentValue|tonumber))})|from_entries) as $free
    | .[] | . as $s | (.capabilities|map({key:.name,value:.value})|from_entries) as $c
    | select(.name|test("^Standard_([DEFB][0-9]+[a-z]*s[a-z]*_v[2-9]|B[24]ms)$"))
    | select([.restrictions[]?|select(.type=="Location")]|length==0)
    | select(($c.CpuArchitectureType // "x64")=="x64" and $c.PremiumIO=="True" and (($c.HyperVGenerations // "")|contains("V2")) and $c.TrustedLaunchDisabled!="True")
    | ($c.vCPUs|tonumber) as $v | ($c.MemoryGB|tonumber) as $m
    | select($v<=$left and $v<=($free[.family|ascii_downcase] // 0) and $m>=8 and $m<=32)
    | (if .name=="Standard_D4as_v5" then 0 elif $v==4 and $m>=16 then (if .name|test("_B") then 2 else 1 end) elif $v==4 then 3 elif $v==2 then 4 else empty end)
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

days_left() { local d=$(( ($(date -u -d 2027-01-20 +%s) - $(date -u +%s)) / 86400 )); if [ $d -gt 0 ]; then echo $d; else echo 0; fi; }

main() {
  say "1/4 the account"; free_account
  if [ "$(az group exists -n $RG)" = true ]; then
    if az vm show -g $RG -n $VM -o none 2>/dev/null; then
      echo "  the server is there already; it is not touched"; say "the server"; finish; return
    fi
    stop "the group $RG is there without a server (an earlier try was cut off). Run: bash $(basename "$0") delete, then this again."
  fi
  for p in Microsoft.Compute Microsoft.Network Microsoft.Storage; do az provider register -n $p --wait -o none; done
  say "2/4 which sizes and regions are open to you (up to a minute for each region)"
  local r n=0 rank m s ok='' tries=0; : >"$TMP/all"
  for r in $REGIONS; do
    n=$((n + 1)); look "$r" "$n"
    if [ "$(awk '$1<=1{print $4}' "$TMP/all" | sort -u | wc -l)" -ge 2 ]; then break; fi
  done
  [ -s "$TMP/all" ] || stop "no x86 size with 8 GB or more fits your free account in any region, under $LIMIT USD a month. NOTHING was created. Send this screen to the lead."
  sort -n -k1,1 -k2,2 -k3,3 "$TMP/all" | awk '!seen[$1" "$4]++' | head -5 >"$TMP/order"
  while read -r rank n m r s; do
    tries=$((tries + 1))
    say "3/4 chosen: $s in $r"
    [ "$rank" -le 0 ] || echo "  Standard_D4as_v5 is not open to you nearby; this is the next best."
    [ "$rank" -lt 3 ] || echo "  This one is SMALLER than planned. It works, but slower: one check at a time."
    awk -v m="$m" -v d="$(days_left)" 'BEGIN{printf "  cost: about %.0f USD a month (server, 64 GB disk, static address)\n  until 20 January (%d days): about %.0f USD, on top of what the server of 08e uses of the same 200 USD\n",m,d,m*d/30.4}'
    echo "  Creating it in 10 seconds. Ctrl+C stops it."; sleep "${POS_QA_WAIT:-10}"
    say "4/4 creating the server (2 to 4 minutes)"
    if create "$r" "$s" </dev/null; then ok=1; break; fi
  done <"$TMP/order"
  [ -n "$ok" ] || stop "Azure refused $tries sizes. NOTHING was left behind. Send this screen to the lead."
  say "DONE"; finish
}
finish() {
  echo "  address: $(az vm show -d -g $RG -n $VM --query publicIps -o tsv)   (keep it; the laptop needs it. Do not put it in GitHub.)"
  echo "  The server sets itself up now, 10 to 20 minutes. You can close this. Later: bash $(basename "$0") status"
}

case "${1:-}" in
  '') main ;;
  status) free_account >/dev/null; on_server 'tail -n 25 /var/log/pos-qa-setup.log 2>/dev/null || echo "the setup has not begun yet; look again in 2 minutes"' ;;
  line-b) free_account >/dev/null
    on_server "curl -fsSL --retry 5 -o /root/line-b.sh ${SETUP/$LANE/${POS_QA_LANE:-qr/02q-line-b}} && POS_QA_LINE=b bash /root/line-b.sh install --no-wait && echo 'Line B sets itself up now, about 10 minutes. Look with: bash qr.sh status-b'" ;;
  status-b) free_account >/dev/null; on_server 'tail -n 25 /var/log/pos-qb-setup.log 2>/dev/null || echo "line B is not begun"; echo; echo "least free memory so far: $(cat /srv/pos-heavy/lowest 2>/dev/null)"; free -m | head -2; df -h / | tail -1; cat /srv/pos-heavy/line-b-stopped 2>/dev/null || true' ;;
  restart) free_account >/dev/null; az vm restart -g $RG -n $VM -o none; echo "restarted" ;;
  night) free_account >/dev/null; az provider register -n Microsoft.DevTestLab --wait -o none
    az vm auto-shutdown -g $RG -n $VM --time 2200 -o none; echo "set: the server goes off every night at 3:00. In the morning: bash $(basename "$0") start" ;;
  stop) free_account >/dev/null; az vm deallocate -g $RG -n $VM -o none; echo "off" ;;
  start) free_account >/dev/null; az vm start -g $RG -n $VM -o none; echo "on; everything is back in about 5 minutes" ;;
  delete) free_account
    read -r -p "This deletes the server of 02q (table QR) and everything on it. Is the backup done? Type DELETE: " a; [ "$a" = DELETE ] || stop "nothing was deleted"
    az group delete -n $RG -y
    echo "deleted" ;;
  *) stop "bash $(basename "$0"), or with status, line-b, status-b, restart, night, stop, start or delete" ;;
esac
