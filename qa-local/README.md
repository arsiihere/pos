# QA sheet: cash desk, local (QA Desi Restaurant)

> **DEMO DATA ONLY.** Every login, password and PIN below is a demo value for this local kit. None is a real secret.

Everything runs on this laptop: cloud, hub, the devices' web apps and two fake slip printers. The data is created only
through the product's own paths: the cloud **owner API** (what the owner app calls) for settings, menu, people and
QR images; the hub's `/setup`, pairing and admin commands; and the hub's **commands** for every order, payment and
request, each sent by the person who would do it, signed in with their PIN on their own device. No SQL inserts.

## Commands (run them from the repo root)

| Command | What it does |
|---|---|
| `qa-local/qa.sh setup` | Once, again if the laptop's LAN address changes, and **again after 05 v1.0.50** (card methods "Card · HBL" / "Card · Meezan" instead of card machines; service charge ON for every bill). Seeds the cloud, registers the hub, pairs every device, sets up the printers, then saves a baseline. Takes about 1–2 min. |
| `qa-local/qa.sh lowlimit` | The `rush` scenario with the drawer limit at Rs 20,000, so a few cash bills reach it (cash to safe tests). |
| `qa-local/qa.sh fresh` | Resets to the baseline and starts everything. The day is not started and no shift is open. |
| `qa-local/qa.sh ready` | `fresh` + Arsalan starts the day + Sana's shift is open on Counter 1 (its drawer) with a Rs 5,000 float. |
| `qa-local/qa.sh rush` | `ready` + about 30 bills of every kind (list below). |
| `qa-local/qa.sh dayclose` | `rush`, then the void and the discount approved (Imran), the wallet payments verified, every bill paid, the Counter 1 card machine settled and the Counter 2 machine left unsettled. Left for you: Sana counts and closes her shift, then a manager closes the day. |
| `qa-local/qa.sh reset` | Same as `fresh`. |
| `qa-local/qa.sh stop` | Stops the cloud, hub, forwarder and printers. Postgres keeps running. |
| `qa-local/qa.sh status` · `sheet` · `logs` | What's running · this sheet with live values (bill numbers and Rs amounts) · the last log lines. `sheet localhost` prints it on localhost URLs. |
| `qa-local/qa.sh smoke` | After `rush`: every PIN signs in on its own device, listed devices refuse others, To pay / Paid today / To verify (3) are filled, no unsent kitchen lines on bill-asked tables, no running-late alert on a paid bill, a reprint lands as a slip file, `dump-slips.sh` works. |
| `qa-local/dump-slips.sh` (or `qa.sh dump-slips`) | Writes every slip, oldest first, each under a `===== <file>` header, into `qa-local/slips-all.txt` and prints its path (paste that file to the QA agent), then a count per slip type (Receipt, Token slip, Kitchen ticket, Check bill, …) and how many went to the USB printer (printed / not printed); the counts are at the end of the file too. |
| `qa-local/qa.sh restart` | Restarts **everything the kit runs** (cloud, hub, device forwarder, slip printers, the sleep block) **without resetting anything** (same bills, shifts, pairings, slips). Re-checks the laptop's LAN address and, if it changed, re-registers it (the hub's address and the two fake printers). Ends with the health screen. **After a power cut, run this.** |
| `qa-local/qa.sh health` | One screen: cloud, hub, device forwarder, slip printers (up / DOWN), each printer (on / OFF / DOWN and what the hub last saw: printed, or its send failed, and how many jobs wait), the LAN address against the registered one, the hub's clock against the laptop's, and whether sleep is blocked. Ends `ALL OK` or `WARNING: …`. Changes nothing. |
| `qa-local/qa.sh printer off` · `printer on` | Simulates the printers **unplugged / back**, no reset: the USB thermal printer (if one was set up: unplugged in software through its USB `authorized` switch, sudo asks once) and the fake Counter and Kitchen printers (they stop answering: the hub's connect is refused). Add `usb`, `counter` or `kitchen` for one. Jobs wait and show "Not printed"; after `printer on` the hub prints them. A reset (`rush` etc.) turns every printer on again. |
| `qa-local/qa.sh hub-stop` · `hub-start` | Stops / starts **only the hub**, data kept (the "stop the hub mid-payment" attack). |
| `qa-local/qa.sh prompt` | Writes and prints `qa-local/QA-SHEET.md`: the QA SHEET only (how to use the kit + this sheet on localhost URLs), to paste under the owner's own round prompt. The old round prompt (`CHROME-QA-PROMPT.md`) is gone (owner 2026-12-04). |
| `qa-local/qa.sh drawerlimit 20000` | Changes **only** the drawer limit on the **running** data — no reset, every other setting kept — and waits until the hub has applied it (Rs 20,000 makes the cash-to-safe prompt easy to hit mid-round). `drawerlimit 100000` puts it back; `low` / `high` work too; `drawer-limit` is the same command. |
| `qa-local/qa.sh daygap 0` | **QA only.** Changes **only** `day_min_gap_hours` on the **running** data through the owner API (every kit: desk, dine-in, blank), then waits until the hub has applied it (`0` = a day can close right after it opens). With the blank hub not provisioned yet it just sets it (the hub gets it with its first config). `day-gap` is the same command. |
| `qa-local/qa.sh blank` | **A restaurant from zero** (section below): only `pos_qa` is dropped, the tenant + owner + one branch with a registration code are created, the hub is left in `setup` and supervised. Prints the BLANK SHEET. Run it again to wipe and start from zero (new code). |
| `qa-local/qa.sh prompt-blank` | Writes and prints `qa-local/BLANK-QA-SHEET.md`: the BLANK SHEET on localhost URLs (blank kit only). |
| `qa-local/qa.sh blank-save` · `blank-load` | Snapshot / restore the **blank-built** state (database `pos_qa_blank_saved` + `.state/blank/saved`: hub data, slips): split the round (set up today, run the day later) or retry the day. `blank-load` refuses if the laptop's LAN address changed since the save. |

Every scenario resets first, and the reset keeps device pairings: an open device tab just reconnects. A scenario
prints the live sheet at the end, with the LAN address and every bill.

## Two kits: A (the Chrome tester) and B (the headless audit) — owner 2026-12-14

Two testers never share a hub. Every command takes `--kit a|b` (default `a`, or `QA_KIT=b`):
`qa-local/qa.sh --kit b setup | fresh | restart | seed-rush | clock … | health | status | stop`.

| | Kit A (main, Chrome tester) | Kit B (audit, headless Playwright only) |
|---|---|---|
| Kit tab / control | `http://localhost:3399/kit` | `http://localhost:3499/kit` (+ `/kit/ux-audit` gallery, `/kit/ux-contract`) |
| Cloud · hub | :4300 · :3300 | :4400 · :3400 |
| Devices | 3301–3306, Pass 3311 (dine-in 3307–3310, 3312) | the same + 100: 3401–3406, Pass 3411; audit devices 3421 Pass (audit), 3422 Phone (audit), 3423 KDS (audit), 3424 Tablet (audit), 3425 Desk (audit) |
| Fake printers | 172.17.0.1:9301 / :9302 | 172.17.0.1:9401 / :9402 (no USB printer) |
| Data | `.state/`, `slips/`, `logs/`, Postgres `pos_qa*`, `inbox.md`, `kit-runs.log` | `.state-b/`, `slips-b/`, `logs-b/`, Postgres `pos_qa_b*`, `inbox-b.md`, `kit-runs-b.log` |
| People | the 9 below | the 9 below + audit-only **Tahir** (Pass, 1357), **Rehan** (Manager, 2468), **Junaid** (Order taker, 8642) |
| Kits | desk, dine-in, blank; the real tablet (`device`), `lan` | desk only (no dinein / device / lan) |

Nothing in kit B touches kit A's data, ports, printers or sessions. The UX audit (`tools/qa/seed-rush.sh` with `QA_KIT=b`,
`tools/qa/ux-shots.cjs` → `qa-local/ux-audit/`, the contract `docs/reviews/ux-contract-pass-manager.md`) runs ONLY on
kit B and never signs in on a kit A device. Both kits run the same client build (`apps/client/dist`).

**Seed rush (UX audit)** (Kit tab button on either kit = `qa.sh seed-rush` = reset + `tools/qa/seed-rush.sh --fresh`): 9 Pass
cards (pay-later token, counter-only token, a 15-line family table T6, a refunded line, a late "not collected" token
~60 s after the seed, T3 Ready, T1 handed over and still showing), 3 manager requests waiting (comp, discount, cash drop),
4 wallet payments To verify, a petty cash entry and a return. On kit A the seed's own Pass / approvals run as Kashif /
Imran and sign out at the end (it runs right after a reset); on kit B as Tahir / Rehan on the audit devices.

Kit B also has **Sadiq** (manager, 2580, Phone 2 (audit) :3426, answers the live refund so a request is never answered from the device that asked) and **Faraz** (cashier, 4567, opens his own shift on Desk (audit) :3425 for the pay-flow shots). The screenshots are committed as WebP in `docs/reviews/ux-audit/` (`index.md` lists them with captions); `tools/qa/ux-shots.cjs` phases: quiet, pass, kds, waiter, pass-live (`UX_SIZE`, `UX_LANGS`), phone, desk, desk-pay, waiter-order, rest. Reseed kit B before each changing phase.

## Devices (one origin per device, all in one Chrome profile)

`<LAN_IP>` = this laptop's Wi-Fi address (`qa.sh sheet` prints it). Open each URL **once**. It installs that device's
pre-paired token in that origin, then opens the app. After that, the plain `/staff/` (or `/kds/`) URL on the same port works.

| Device | URL | Who / what |
|---|---|---|
| Counter 1 kiosk | `http://<LAN_IP>:3301/qa/device` | shared (everyone); the scenarios' drawer (Sana) |
| Customer display | `http://<LAN_IP>:3301/staff/#/customer-display` | a **second window on the Counter 1 origin** (it follows Counter 1) |
| Counter 2 kiosk | `http://<LAN_IP>:3302/qa/device` | listed: Nadia (her manager answers), Ali, Zain, Sana (QA17-22), Arsalan |
| Tablet 1 | `http://<LAN_IP>:3303/qa/device` | listed: waiters Bilal, Owais + Zain (Senior cashier, own-PIN discount: the senior-role tablet test) |
| Tablet 2 | `http://<LAN_IP>:3304/qa/device` | listed: waiters Bilal, Owais only |
| Imran's phone (approver) | `http://<LAN_IP>:3305/qa/device` | listed: Imran. Open it on a real phone on the same Wi-Fi |
| Kitchen screen | `http://<LAN_IP>:3306/qa/device` | KDS of the Karahi station |
| Pass tablet | `http://<LAN_IP>:3311/qa/device` | the Pass: listed Kashif, Imran, Arsalan (since QA13 in every kit) |
| Owner app | `http://<LAN_IP>:4300/owner/` | `owner@qa-desi.test` / `qa-desi-demo-1` |
| Hub admin | `http://<LAN_IP>:3302/admin` | on Counter 2 (listed): Arsalan or Nadia |
| Control page | `http://localhost:3399/` (this laptop only, QA19) | cuts / restores one device's network (offline tests, no DevTools); its links use the address you opened it on |
| Kit tab | `http://localhost:3399/kit` | **Can:** run fixed kit buttons one at a time (health, slips n, dump-slips, rush, dinein, Counter / Kitchen printer unreachable / back, drawer limit low / high, restart, hub clock show / set to HH:MM / +30 min / +1 h; fresh / setup only after typing RESET), stream the output with exit code and time, read the slips (`/kit/slips`, text inline, jobs printed vs cancelled), ask the kit operator a question (`qa-local/inbox.md`; answered with `qa.sh answer <n> "<text>"`). **Can't:** run any other command or free text, change app code, push, or be reached from another machine or another site (127.0.0.1 only; Host / Origin must be `localhost:3399`). Every run is logged to `qa-local/kit-runs.log`. |
| Build (QA22) | Kit tab, Control page, QA sheet | The app commit the client was built from and the staff / KDS bundle names (`index-*.js`). `setup`, `fresh` and `restart` rebuild the client whenever the app code changed since the last build (`apps/client/dist/.qa-build`); `QA_BUILD=1` forces it. The hub runs from source: a restart is its rebuild. |
| Printers (QA22) | `172.17.0.1:9301` / `:9302` | The fake printers are saved at Docker's bridge address (docker0), fixed and private, so a Wi-Fi change can't drop them (QA21). `QA_PRINTER_HOST` overrides; no docker0 → the LAN address. "Unreachable" (`qa.sh printer off …`) stops a fake printer listening: the hub's jobs wait as Not printed; "back" prints them. |
| Hub clock (QA22) | `qa.sh clock HH:MM \| +<n>m \| +<n>h \| show` | Moves the HUB's clock forward only (next HH:MM, Pakistan time; at most 36 h a step), restarts the hub, data kept; screens follow the hub's time. For a day across midnight or two business days on one calendar date. The laptop's clock is never touched (`src/clock-shift.cjs` shifts `Date` in the hub process only). Every reset (fresh / setup / rush / dinein / ready) returns to real time. |

The hub itself is on `:3300` and the cloud on `:4300`. If the phone can't reach the laptop: `sudo ufw allow 3300:3399/tcp`
(a system change: do it yourself), or the Wi-Fi isolates its clients (use a phone hotspot, then `qa.sh setup`).

## People (demo PINs)

| Name | Role | PIN |
|---|---|---|
| Arsalan | Owner | 1111 |
| Imran | Manager (his phone = approver) | 2222 |
| Nadia | Manager (listed on Counter 2) | 3333 |
| Sana | Cashier | 4444 |
| Ali | Cashier | 5555 |
| Zain | Senior cashier (custom role: the Cashier grants + Give a discount: Allowed) | 6666 |
| Bilal | Order taker (waiter) | 7777 |
| Owais | Order taker (waiter) | 8888 |
| Kashif | Pass | 9999 |

These are the default roles. A cashier's void, discount, reopen, comp and service-charge removal wait for a manager.
While the day is open and no manager is signed in, the hub shows a "no approver" notice. That is product behaviour.
It clears when Imran or Nadia signs in.

## Slips

**Real printer:** if a USB thermal printer is at `/dev/usb/lp0` when `qa.sh setup` runs, it is saved as "USB thermal".
Every bill you print **during QA** (receipt, check bill, token slip, credit note, day / shift report) comes out on it,
and a text copy lands here (`…-USB.txt`). The scenario's own seeded history prints to text only, to save paper.
Kitchen tickets stay text. `QA_USB_PRINTER=off qa-local/qa.sh setup` turns it off; `QA_USB_PRINTER=/dev/usb/lp1` picks another.

**USB copies: printed only when the printer says so (QA9).** Each bill for the USB printer gets a text copy:
`…-USB.txt` only once the printer **acknowledged** the job (the hub's `acked_at`, never when sending starts);
`…-USB-not-printed.txt` when the hub cancelled it or it is still unacknowledged **10 s after the hub created it**,
counted on the **hub's** clock. With no printer connected every bill ends `-USB-not-printed`. If the printer then comes
back (`qa.sh printer on`, or plugged in) and prints it, that copy is renamed `…-USB-printed-late.txt`. `dump-slips.sh`
counts all three.

**Sleep.** While the kit runs it blocks sleep / suspend (and the lid switch where the system allows it) with
`systemd-inhibit`: the hub's clock stops while the laptop sleeps. If it can't, every start prints a red WARNING; then keep
the laptop plugged in with the lid open and automatic suspend off. `qa.sh health` shows it.


Each printed slip lands as text in `qa-local/slips/`, one file per slip, named `<HHMMSS>-<n>-<type>-<bill>.txt`.
Types: `Receipt`, `Check-bill`, `Token-slip`, `kitchen-ticket-<station>`, `Credit-note`, day / shift reports. Example:
`223654-001-Receipt-TABLE-1-QAS000001.txt`. Two fake LAN printers do this: Counter printer `:9301` (bills, receipts,
token slips, reports) and Kitchen printer `:9302` (Karahi prints *and* shows on the kitchen screen; BBQ, Tandoor, Handi
and Counter print). They decode the printer's ESC/POS bytes, so the file holds exactly the paper's text. A QR shows as
`[QR: …]` and a drawer kick as `[cash drawer kick]`.

## Settings (owner app → Billing)

- Tax by payment mode: **Cash 16%**, **Card / Easypaisa / JazzCash / Bank-Raast 5%**. Prices exclude tax (PK).
- Rounding: **cash to the nearest Rs 1** (the setting). Since desk QA round 1 (F2) card and wallet totals are whole rupees too.
- Wallets are static QR with an uploaded image each: "QA EASYPAISA" (green), "QA JAZZCASH" (red), "QA RAAST" (blue).
- Card machines: **Counter 1 machine**, **Counter 2 machine**.
- Service charge **5% on every bill** (`service_charge_scope: every_bill`: since 05 v1.0.67 a new restaurant defaults to
  Dine-in only, and the QA scenarios assume every bill, takeaway and parking too); a manager removes it per bill.
- Petty cash limit **Rs 5,000**. Staff advance cap **Rs 5,000 per person per day**. Drawer limit **Rs 100,000** (preset Rs 20,000).
- Receipt: QA Desi Restaurant, 12 Food Street, Gulberg III, Lahore · 042-3575-0000 · NTN 1234567-8 (the NTN is a header
  line because the PK jurisdiction has no tax-registration field) · invoice prefix `QA`.
- QA only: `day_min_gap_hours = 0`, so a day can close right after it opens.

## Menu, floor

31 desi items in 8 categories, at stations Karahi, BBQ, Tandoor, Handi and Counter. Some examples: Paye 650 · Chicken
Karahi Half 1,450 / Full 2,700 · Mutton Karahi Half 2,400 / Full 4,600 · Seekh Kabab ×6 1,100 · Chicken Tikka 650 ·
Daal Mash 450 · Naan 40 · Roghni Naan 80 · Raita 120 · Salad 150 · Lassi 250 · Soft drink 150 · Chai 110 · Kheer 250.

Rounding checks:
- **Soft drink Rs 150** by card or wallet is 157.50 before rounding (5% lands on **.50**): the screen must show **158**.
- **Chai Rs 110** in cash is 127.60, which rounds to **128**.
- A 16% total can never end in .50 with whole-rupee prices.

Floor: Main Hall T1–T7 · Upper Hall T8–T14 · Family Hall Family 1, Family 2. Takeaway gets tokens. Parking orders are
keyed by **car plate**: the product has no parking-spot entity.

## Demo bills after `rush` (bill numbers and Rs amounts are in the live sheet)

| Bill | State |
|---|---|
| T1, T3, T6, T8, T10, T13, Token 1–3, LEC 2210 | **10 paid today**: cash; card (both machines); Easypaisa and JazzCash (verified by Nadia). T13's receipt was **reprinted** |
| Token 4, 5, 6 | paid by Easypaisa / JazzCash / Raast. **To verify** |
| T2, T7, T9 | bill asked. T7's check bill printed. T9 has Chai (cash rounding) |
| T4 + T5 | **merged** tables, bill asked |
| T11 | **part paid**: split by items, split 1 paid in cash |
| T12 | bill asked, **void waiting** for a manager (1 Seekh Kabab) |
| Family 2 | bill asked, **discount waiting** for a manager (Rs 500, regular customer) |
| T14, Family 1 | eating, no bill asked yet; T14 also has a **held round** from Owais (2 × Paye) on its open bill — on the bill, not sent to the kitchen (S6b) |
| Token 7, 8, 9 | takeaway pay later, ready at the counter |
| Token 10 | takeaway pay later, still cooking |
| LEA 4471, LEB 118 | parking, ready at the counter |
| LED 909 | parking, still cooking |

Sana's shift is open on Counter 1. Cash she took is in her drawer.

## Real tablet over wireless adb (QA25, owner 2026-12-12)

The owner's TCL tablet (9198S, Android 11, 1200 x 2000 px at 320 dpi = 600 x 1000 CSS px, dpr 2) on the same Wi-Fi,
no USB. `tools/qa/device.sh` drives it with fixed subcommands only (`status`, `connect [IP:PORT]`, `shot`, `tap X Y`,
`swipe`, `text`, `back`, `home`, `wake`, `sleep`, `wifi off N`, `open chrome tablet1`, `open app`, `cdp chrome|app`,
`app-pair tablet1`, `inspect chrome|app [text]`); run it with no argument for the list. Screenshots go to
`qa-local/slips/device/` and stay across resets; the Kit tab lists the newest and has buttons for screenshot, Wi-Fi off
60 s, sleep, wake, status and Tablet: connect.

- Connect (QA26): wireless debugging was paired once; the port changes after a reboot or a Wireless debugging toggle.
  `tools/qa/device.sh connect` finds it alone (192.168.18.187): the tablet if adb already lists it, the last good port
  (`qa-local/device-port`, gitignored), mDNS `_adb-tls-connect._tcp`, then a scan of ports 30000-49999 (nmap if
  installed, else a parallel bash `/dev/tcp` loop, ~15 s) with `adb connect` on each open port. Every other command
  runs it first when the tablet is not listed. Nothing found = "Tablet not reachable: check Wireless debugging is ON
  and the tablet is on the same Wi-Fi". `connect IP:PORT` still forces one address.
- `wifi off N`: the tablet itself turns Wi-Fi off and back on after N s (adb drops meanwhile), then the script tries to
  reconnect. On the TCL (Android 11) it does NOT come back (QA25): Android switches Wireless debugging off when Wi-Fi
  drops, so the owner must switch it on again (then `connect` finds the new port). Run it only when the owner is at the tablet.
- Chrome: `open chrome tablet1` = http://<LAN_IP>:3303/qa/device (pre-paired as Tablet 1).
- The app (debug APK, WebView debugging on): connect it to `<LAN_IP>:3300` on its first page, then
  `tools/qa/device.sh app-pair tablet1` writes Tablet 1's keys into its WebView (as /qa/device does) and opens /staff/.
- `inspect chrome|app "Bilal"`: viewport, dpr, console errors, and the `tap X Y` point of each visible match.
- LAN access: `qa.sh lan on | off | status` (Kit tab buttons too) = ufw rules: the hub and device ports
  3300-3312 from the local subnet only; 4300 / 9301-9302 never from the network; the Kit tab (3399) is 127.0.0.1 only.
  Needs the one-time root helper: see `tools/qa/lan-firewall.sh`.

## Where things live

`qa-local/.state/` holds runtime state: hub data, setup ids and device tokens, the baseline. `qa-local/logs/` holds the logs.
Postgres is the existing `pos-pg-test` container (port 5433), databases `pos_qa` and `pos_qa_base` only. The kit never
stops that container.

## Dine-in scenario (`qa.sh dinein`, owner 2026-12-03)

`qa-local/qa.sh dinein` resets to its **own baseline** and seeds a dinner service in progress. The baseline is built
once from the desk baseline: `qa.sh setup` deletes it, and `QA_DINE_REBUILD=1` rebuilds it. `fresh` / `ready` /
`rush` / `lowlimit` / `dayclose` are unchanged and still reset to the desk baseline. The dine-in baseline adds these
through the owner API and hub admin:

- the floors renamed for dine-in round 2: Main Hall → **Ground**, Upper Hall → **Rooftop** (Family Hall stays); the desk
  baseline keeps its names
- a zone per floor (Ground, Rooftop, Family) and T15, archived
- two waiter teams through reports-to: Bilal → Imran (Ground + Family zones), Owais → Nadia (Rooftop zone)
- Tablet 1 / Tablet 2 on the **"Order taker tablet"** preset (05a v1.0.12 OT-1: everyone, Dine in only, no tab bar)
- **Bilal's phone** `:3312` (a phone, listed: Bilal, Dine in): the waiter phone for Food ready / I served
- a Drinks station, Fresh Lime, Mint Margarita, Fish (per kg, weighed in g) and Chicken Wings ×6 (1-min cook)
- the modifier groups Spice level, BBQ extras and Naan
- the table lock timeout at 30 min
- a KDS per station: BBQ `:3307`, Tandoor `:3308`, Handi `:3309`, Drinks `:3310` (Karahi stays `:3306`)
- every kitchen station on screen + kitchen printer

`qa.sh prompt-dinein` writes and prints `qa-local/DINEIN-QA-SHEET.md`: devices, people, floor with live table state,
menu and settings. `qa.sh sheet` prints the same sheet on LAN URLs while the dine-in data runs.

## Blank scenario (`qa.sh blank`, owner 2026-12-06)

`qa-local/qa.sh blank` gives a Chrome tester a restaurant **from zero**, to set up everything through the owner app and
hub admin. It does **not** change `setup`, `fresh`, `ready`, `rush`, `dayclose`, `lowlimit` or `dinein`: it drops and
recreates only `pos_qa` and never touches `pos_qa_base`, `pos_qa_dine_base`, `.state/base-hub` or `.state/dine`
(its own state is under `.state/blank/`; the next `rush` / `dinein` resets from their own baselines as always).

**Why the tenant and the branch come from the CLI.** The owner API has **no signup** and **no "create branch"** (M56):
a tenant and its branches are born outside it. So the kit creates exactly this through the same cloud CLI functions
`setup.ts` uses (`seedTenant` + `issueRegistrationCode`) and nothing else:

- tenant **QA Blank Restaurant**, currency PKR, one branch **Branch 1**
- owner `blank-owner@qa.test` / `qa-blank-demo-1`, person "Owner", PIN **1111**
- one registration code (24 h)

What the product creates by itself stays (the default roles, the branch's default point, the default settings and the
Cash payment mode): the sheet **lists what exists, queried from the owner API**. No floors, tables, stations, menu, tax,
staff, billing, QR images or settings change; `day_min_gap_hours` keeps its product default (`qa.sh daygap 0` if the
round needs a quick day close).

**Hub.** A fresh empty hub (the same `config.json` as `setup` writes), left in `setup`: the tester provisions it at
`http://localhost:3300/setup` with the code and the LAN address. The hub exits after provisioning (systemd restarts it
in production), so **in the blank kit only** the kit supervises it: it starts again ~1 s after it exits, with one line
per restart in `logs/hub.log`. `hub-stop` stops it for real (no respawn); `hub-start` starts it supervised again.

**Devices.** Ports 3301–3311 forward to the hub, each its own origin; no device is pre-paired. `/qa/device` on a port
only says "Blank kit: no pre-paired device. Open /pair on this port." Suggested use: 3301 Counter 1, 3302 Counter 2,
3303 Tablet 1, 3304 Tablet 2, 3305 Manager phone, 3306–3309 kitchen screens, 3310 spare, 3311 Pass. Customer display =
a second window of the Counter origin at `/staff/#/customer-display`. The control page (`:3399`) lists the ports and
its offline switch works as always.

**Printers.** The two fake printers run (`<LAN_IP>:9301` Counter, `<LAN_IP>:9302` Kitchen) but nothing is added to the
hub: the tester adds them in hub admin. Slip files are named as always (a station's name is read from the hub's
config, else `station`). The USB printer is never added; if `/dev/usb/lp0` exists the sheet prints its path, and if the
tester adds it in hub admin its bills get the usual `-USB` text copies.

**QR images.** The three demo QR PNGs (Easypaisa / JazzCash / Raast) are written to `qa-local/blank-assets/`
(gitignored); the sheet prints their absolute paths for the owner app's upload.

**Commands in blank mode.** `restart`, `health` (shows "hub: setup (not provisioned yet)" and "not registered in the
hub" without failing), `status`, `printer off|on`, `dump-slips`, `hub-stop` / `hub-start`, `sheet`, `daygap`,
`blank-save` / `blank-load` work. `smoke` and `prompt` refuse (they check / describe the seeded desk data). If the LAN
address changed, `restart` fixes the hub's own address but cannot fix printers the tester added: it says so.
