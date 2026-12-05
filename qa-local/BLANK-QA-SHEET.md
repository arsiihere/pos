# BLANK QA SHEET (qa-local/qa.sh blank)

> DEMO DATA ONLY: every login, PIN and code here is a demo value.

```
BLANK SHEET — QA Blank Restaurant (DEMO DATA, DEMO LOGIN AND PIN ONLY)   kit: blank
A restaurant from ZERO: set everything up yourself in the owner app and hub admin.
Only the tenant, its owner and ONE branch with a registration code were created, through the cloud CLI: the owner API
has no signup and no "create branch" (M56). Nothing else (no floors, stations, menu, tax, staff, billing, QR, printers).

START HERE
  Owner app        http://localhost:4300/owner/   — blank-owner@qa.test / qa-blank-demo-1
  Owner (person)   "Owner", PIN 1111 (hub sign-in, first-admin link)
  Hub setup        http://localhost:3300/setup   — hub now: setup (not provisioned yet)
  Registration code YQH3-R6F2-97C4   (one use; expires 2026-12-07 01:42, 24 h after qa.sh blank)
  LAN IP           192.168.0.108   (pick this in the setup page's address list; printers and phones use it)
  After "Provision" the hub restarts by itself (the kit supervises it like systemd): wait ~10 s, then open the
  first-admin link the setup page shows and sign in as Owner with PIN 1111.

DEVICE PORTS (each port = its own browser origin = its own device; pair each at /pair on its port, approve in hub admin)
  Device port 3301  http://localhost:3301/pair   — suggested: Counter 1
  Device port 3302  http://localhost:3302/pair   — suggested: Counter 2
  Device port 3303  http://localhost:3303/pair   — suggested: Tablet 1
  Device port 3304  http://localhost:3304/pair   — suggested: Tablet 2
  Device port 3305  http://localhost:3305/pair   — suggested: Manager phone
  Device port 3306  http://localhost:3306/pair   — suggested: kitchen screen
  Device port 3307  http://localhost:3307/pair   — suggested: kitchen screen
  Device port 3308  http://localhost:3308/pair   — suggested: kitchen screen
  Device port 3309  http://localhost:3309/pair   — suggested: kitchen screen
  Device port 3310  http://localhost:3310/pair   — suggested: spare
  Device port 3311  http://localhost:3311/pair   — suggested: Pass
  Customer display = a second window of the Counter origin at http://localhost:3301/staff/#/customer-display
  Control page     http://localhost:3399/   — cut / restore one port's network (offline tests)

PRINTERS (fake ESC/POS LAN printers on this laptop; NOT added to the hub: add them in hub admin → Printers)
  Counter printer  192.168.0.108:9301   (LAN, 80 mm)
  Kitchen printer  192.168.0.108:9302   (LAN, 80 mm)
  no USB thermal printer at /dev/usb/lp0
  Slips: /home/arslan/pos/qa-local/slips/ (one .txt per printed slip); all in one file: qa-local/dump-slips.sh

QR IMAGES (demo, for the owner app's payment-mode QR upload)
  /home/arslan/pos/qa-local/blank-assets/qa-easypaisa.png
  /home/arslan/pos/qa-local/blank-assets/qa-jazzcash.png
  /home/arslan/pos/qa-local/blank-assets/qa-raast.png

WHAT ALREADY EXISTS (queried from the owner API now)
  branches: 1 (Branch 1)
  roles: 7 (Cashier, Cook, Manager, Order taker, Owner, Pass, Waiter)
  staff: 1
    Owner: roles Owner
  branch/floors → floors: 0
  branch/stations → stations: 0
  branch/stations → points: 1 (Pass)
  /v1/admin/menu → tax_classes: 0
  /v1/admin/menu → categories: 0
  /v1/admin/menu → variant_groups: 0
  /v1/admin/menu → items: 0
  /v1/admin/modifier-groups → modifier_groups: 0
  /v1/admin/deals → deals: 0
  /v1/admin/stock-items → stock_items: 0
  branch settings (product defaults): tax_enabled=false · day_stale_after_hours=16 · day_min_gap_hours=4 · business_day_end_local_ms=14400000 · weight_dine_in_pct=100 · weight_takeaway_pct=200 · weight_delivery_pct=200 · weight_parking_pct=200 · weight_follow_up_pct=300 · promise_padding_dine_in_ms=180000 · promise_padding_takeaway_ms=180000 · promise_padding_delivery_ms=180000 · promise_padding_parking_ms=180000 · slip_threshold_ms=120000 · slip_escalate_ms=120000 · cascade_step_ms=60000 · min_gain_ms=60000 · table_lock_ttl_ms=600000 · returns_boost=true · order_abandon_ms=14400000 · queue_auto_send_max_ms=14400000 · zone_undo_ms=300000 · slow_item_threshold_ms=900000 · comp_reason_chips=["Late","Wrong item","Quality","Guest","Other"] · served_estimate_ms=null · ready_window_ms=60000 · kds_offline_ms=30000 · show_part_times_to_customers=true · takeaway_slip_on_send=true · max_delay_default_ms=300000
  billing (product defaults): payment_modes 1 (Cash) · jurisdiction_id="PK" · service_charge_bp=0 · service_charge_on=false · service_charge_tax_profile_id=null · max_discount_pct=100 · variance_threshold_minor=10000 · petty_cash_limit_minor=500000 · open_bill_flag_minutes=240

OWNER ACTIONS (ask the owner to run them; from the repo root)
  qa-local/qa.sh restart              restart everything the kit runs, same data (after a power cut)
  qa-local/qa.sh health               one screen: cloud, hub, forwarder, printers, LAN IP, clock, sleep
  qa-local/qa.sh hub-stop | hub-start stop / start only the hub (data kept)
  qa-local/qa.sh printer off | on [counter | kitchen]   the fake printers unplugged / back
  qa-local/qa.sh daygap 0             QA ONLY: day_min_gap_hours = 0 (a day can close right after it opens); only that field
  qa-local/dump-slips.sh              every slip in one file: qa-local/slips-all.txt
  qa-local/qa.sh blank-save           snapshot this blank-built state (blank-load returns to it: split or retry the round)
  qa-local/qa.sh blank                wipe and start from zero again (new registration code)
```
