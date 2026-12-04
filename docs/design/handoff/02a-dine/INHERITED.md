> **30 Nov record — DELTA.md / GAPS.md / CHANGES.md win where they differ.**

# 02a-DINE · Inherited rules (Phase 1 b)

What the takeaway (02b-TK) and cash-desk (05-DESK) work already decided, and what each forces on the dine-in design. Read only: no spec or code was changed.

**Versions read.** `main` @ `5c8e03cc` (02b-TK merged). The cash desk is **not on main**, so it was read from the branches:
- `lane-05-desk/design`: the hand-off.
- `pr/05-desk-fix3` @ `89e1c629`: the newest code and specs.
- `lane-05/desk-qa1-report` @ `ce3d0905`: QA round 1, 53 findings.

The branches carry **newer specs than the brief names**:

| Spec | Brief names | Newest (on `pr/05-desk-fix3`) |
|---|---|---|
| 05 | v1.0.40 | **v1.0.46** (DB-1 – DB-46, DU-1 – DU-44) |
| 02a | v1.1.11 | **v1.1.12** (BR-1) |
| 02b | v1.0.35 | **v1.0.37** (SH-1 – SH-4) |
| 05a | v1.0.8 | **v1.0.11** (CD-2, CD-3) |
| 01d | v1.3.12 | **v1.3.14** (DN-6, DN-7) |

This table follows the newest. Where a newer row replaces a hand-off ruling, the newer row is named.

Legend for "Touches dine-in?": **Yes** = changes a dine-in screen · **Shell** = shared chrome · **Pay** = the moment of payment at the table · **No** = takeaway / desk only (listed so it isn't reinvented).

## 1. Shell, navigation, look

| # | Ruling | Source | Touches dine-in? | What it forces in the dine-in design |
|---|---|---|---|---|
| S-1 | One shell: top bar · context slot (icon + one line + one sub-line) · screen tabs from the device profile · Live / Rush / Hub offline pill · clock · Requests + Inbox · person chip **menu** (Switch user, Lock, My shift, Sign out; never one-tap sign-out) | 02b-tk CHANGES §3 TK-SH01–03; 05-desk CHANGES §1 | Shell | Dine in reuses the same bar. The **context slot** carries the table identity on the order screen ("F4 + F5 · Family hall · 9 guests · Ali") and the sheet. Today dine-in fills nothing (`OrderScreen.tsx:730` sets the slot for takeaway only). |
| S-2 | **Cash desk tab shows the count of bills waiting** (Waiting to pay + Waiting for a manager), visible from other tabs, never on the desk itself | 02b v1.0.37 SH-1; 05-desk §1 | Shell | The Dine in tab sits next to it. Don't add a second "bills" badge on Dine in. Dine-in bill signals live on the tiles and in Needs you. |
| S-3 | **Day / shift banners on every tab** (Takeaway, Parking, Dine in, Cash desk, Manager tools, Pass) | 02b v1.0.37 SH-2 | Shell | The floor shows "Day not started" / "No shift open — cash can't be taken" under the bar. An order taker who takes payment at tables needs the shift banner on Dine in. |
| S-4 | Tab label is **"Dine in"** (as built), not "Tables" | 05-desk CHANGES §7 (overrides 02b-tk `shell.tab.dine_in`) | Shell | Keep "Dine in" / Urdu from `strings-table.md`. |
| S-5 | One selected style `.is-sel`, one empty style `.tk-empty` (ring icon, bold line, one sentence), one badge `.tk-chip` (tones), counts only `.tk-count` | 02b-tk CHANGES §2; 05-desk §2 | Yes | Tiles, filters, Needs you, round rows and the sheet use these and nothing else. The current map's own `.seg` / `.chip` / dashed free tile / `.cnt` need to move onto them. |
| S-6 | ≥ 14 px for anything staff read; touch 56 / 64 / 72; steppers 48–56; keypad keys 60 | same | Yes | Tile text and the legend (today tiny) go up. Portrait primary actions are 64–72 at the bottom. |
| S-7 | Money, tokens, times, phones, **table codes** LTR in `.num` / `dir="ltr"` with `unicode-bidi: isolate`; "Rs 1,190" never wraps | same | Yes | "F4 + F5", "8:27 PM" and "Rs 6,624" stay LTR in Urdu. The tile grid is already LTR (`pulse-02.css .tiles`). |
| S-8 | **Plain words**: no "fire", "round", "as the menu says", "Together / As ready", "force"; X / Z / tender / variance / float renamed | 02b-tk §2; 05-desk §1; 05 DU-28 | Yes | "Round 1" must be explained or replaced (e.g. "1st order · 8:05 PM"). "Force move" gets a new name. The serve switch "Together / As ready" goes. |
| S-9 | State never by colour alone (icon + word + colour) | 02b-tk §2; 02a §3.1 | Yes | Every tile state and the late pulse carry a word. |
| S-10 | New CSS only in its own prefixed file; `pulse-tk.css` and `ds/` byte-identical copies; no new tokens | 05-desk §2 | Yes | Dine-in CSS goes in a new `pulse-dine.css` (`dn-` prefix). Puck+ table style reuses tokens. |
| S-11 | Spec notes on frames are yellow stickies, not UI | 05-desk D-20 | Yes | Same in 02a-dine frames. |
| S-12 | Kiosk works from **1366 px** (and the 1280 tablet); nothing clipped 1280–1920 | 02b QK-2, QR3-3 | Yes | Floor on kiosk at 1366 and 1920; landscape tablet = 1280. |
| S-13 | Urdu: RTL layout, top-bar tabs follow the language, language switch per device in the person menu; item names stay English until the menu has Urdu names; **no Urdu on paper** (PC437) | 02b QK-3, QR4-3; 02b-tk R6; 05-desk §7 | Yes | Every dine-in frame in `ur` too. Check bill / KOT print English. |
| S-14 | Alert cards never cover the primary action (desk: over the rail foot, never the pay column); toasts in the page flow, never over Close shift / row actions | 05 DU-33; 01d v1.3.10 / v1.3.11 | Yes | On the order screen and the pay-at-table panel, cards and toasts never cover Send / Paid. In portrait they sit above the bottom bar. |
| S-15 | Any user input counts as activity for idle; idle lock / sign-out **holds** the cart | 02b-tk Q8; CHANGES §3 Leave guard | Yes | A dine-in cart survives idle lock and sign-out as a held draft for that table. |

## 2. Ordering patterns to reuse

| # | Ruling | Source | Touches dine-in? | What it forces |
|---|---|---|---|---|
| O-1 | **Leave guard**: any exit with an unsent cart → *Hold it* (primary) / Throw away / Stay here | 02b-tk CHANGES §3; frame LeaveGuard | Yes | Today it is **takeaway only** (`OrderScreen.tsx:485`). Dine in needs it, worded per table ("F4's order isn't sent"). Tab switch, Back, the map and idle all go through it. |
| O-2 | **Never lose a cart**: a queued order is never dropped; refused for a closed day → waits visibly; survives reload; auto-sends after sign-in | 02b v1.0.28 R2-2, R3-1 | Yes | A dine-in send offline shows "Waiting to send" on the round and the tile (exists as a dashed round). It never vanishes. |
| O-3 | **Held per counter/device**, with who held it and when | 02b-tk G-6 | Yes | Held dine-in drafts list the table and who held them. A table with a held draft shows a mark on its tile. |
| O-4 | **Ready by / promise is the customer time** (kitchen + padding); one clock in the cart; preview refreshes on kitchen-load events and every 30 s | 02b-tk Q2–Q4 (03a PK-2, 02b §8) | Yes | The dine-in cart shows "Food together at 8:27 PM" from the same `eta-preview`, same refresh rule. After Send the round and tile show the stored promise. |
| O-5 | Reason line when one item moves the time ("2nd karahi adds 18 min — the karahi station is full") | 02b-tk §3 Cart, frame CartTimeDelta | Yes | The same delta line in the dine-in cart. |
| O-6 | Tile wait chip ("Now" green, "22 min" amber ≥ 20); pre-cooked shows reheat time, not "Now"; **zone stock never serves takeaway** | 02b-tk §3 Menu; rulings "Audit corrections" | Yes | Dine-in tiles **can** be served from zone stock (opposite of takeaway): "6 here" counts matter. "Sell these first" (leftovers) would sit here too. |
| O-7 | Half / Full on the tile; quantity chips ×2–×8; typed quantity 1–99 ("Max 99"); `4n` Enter adds 4 naan; `/` focuses search | 02b-tk §3; QR4-2; QK-5 | Yes | Today quantity chips are takeaway-only (`qchips: order_type === 'takeaway'`). Dine-in families order "8 naan", so they should get them. |
| O-8 | Companion hint "Half karahi usually: 4 naan" | 02b-tk G-5 (menu `companions`, 01c) | Yes | Same data feeds the dine-in suggestion (Phase 3). |
| O-9 | Off tiles: reason chip, price **never struck**, tap = toast with the reason | 02b-tk §3 Menu | Yes | Today dine-in tiles still strike the price (`MenuTiles.tsx:10`). Unify. |
| O-10 | Plain serve question instead of the switch ("Paye is ready now. Give it now?") | 02b-tk A2 item 5b | Yes | Dine-in still shows the jargon `ServeSwitch` (`Cart.tsx:199`). Replace with one plain question, asked once. |
| O-11 | Send with no dialog: cart clears, toast with the id + "ready 1:42 PM", Print again | 02b-tk §3 Send | Yes | Dine-in keeps a blocking Send dialog (`SendDialog`). Use the toast pattern ("F4 · sent · food together 8:27 PM", no Undo: a sent order can't be taken back) and stay on the table. |
| O-12 | Contact never shown masked to someone who may see it; phone search last-4 / 03xx / +92 | 02b QK-1, DO-1 | No (mostly) | A dine-in guest's phone is optional; no new field. |
| O-13 | Rush mode: UI only, dense layout + `top-items` ("most ordered this hour") | 02b-tk R9 | Yes | Dine-in rush = floor density toggle + "most ordered now" tiles. No kitchen change. |
| O-14 | Readiness is **whole-order**, held lines included; a bag is never "Ready" while a drink is still to make | 02b-tk run-3 D1, D8 | Yes | "Ready to serve" per round/group stays whole: the tile never says "food ready" while a line of that group is still cooking. |
| O-15 | Check bill any time until paid (cart → "NOT SENT YET — CHECK BILL"; sent → PrintCheckBill; paid → Print receipt again) | 02b-tk OR-5, run-3 D9 | Pay | The table sheet's "Check bill" works before Ask for bill. |

## 3. Money (cash desk → pay at the table)

| # | Ruling | Source | Touches dine-in? | What it forces |
|---|---|---|---|---|
| M-1 | **Queue sorted by longest waiting to pay**; for dine-in `asked_at` = the seating's `bill_requested_at` (first ask kept); amber at 6 min, red at 10 | 05-desk D-1; 05 v1.0.41 DB-13; 02a v1.1.12 BR-1 | Yes | "Ask for bill" on the tablet **is** the queue entry: same timer on the tile and in Needs you ("Bill asked 6 min"), same amber / red thresholds. A second ask keeps the first time. A new round clears it (02a §3.1). |
| M-2 | **"Still eating" bills** listed but quiet, still payable | 05-desk D-3; DU-2 | Pay | A table can pay before it asks. The pay-at-table panel opens on an Eating table too. |
| M-3 | **Service charge = one-tap row** on every open dine-in bill ("＋ Add service charge 5 %" / "Service charge 5 % · × Remove · Rs n"), **no manager**, logged; only before any split is closed; default per branch (`service_charge_default`, absent = off) | 05-desk R2-2 / D-28; 05 v1.0.41 DB-6 (`SetServiceCharge`) | Pay | The same row in the pay-at-table bill and the check-bill preview. ⚠️ QA **F15 (BLOCKER)**: removing it after the check bill printed needs no approval (Rs 586 per table leak). The owner ruling says no manager. **Open item for the owner**: lock the row once the check bill printed? |
| M-4 | **Cash or card first**: no big amount until a method is picked; each method button carries its own total (cash 16 % vs card 5 % in PK-PB; wallet rate = setting) | 05-desk D-4; DU-8; DB-2 (`totals_by_mode`) | Pay | The order taker must never say a total at the table before asking "cash or card?". The pay-at-table panel = 3 method buttons with their totals. ⚠️ QA **F2**: card / wallet totals must show paisa. |
| M-5 | **One pay panel** = the takeaway panel: Exact + ≤ 3 smart notes, change live in notes, "Round the change" helper (never a tip), one **Paid · print receipt** (AddPayment + CloseSplit, same command ids on retry), change > Rs 5,000 asks "Is that right?" | 05-desk D-5, D-33; DU-9; DG-8; R2-6 | Pay | Pay at table reuses `PayCol` (DeskScreen tablet mode), not a new panel. |
| M-6 | **Paid screen**: change huge (hub's `change_minor`), no auto-advance while change is due; keys ignored 600 ms after a bill opens | 05-desk D-6; DU-12 | Pay | At the table: change huge, then "Back to the floor", never jumping to the next table by itself. |
| M-7 | **Card**: 6-character approval code A–Z 0–9 (pad with an A–Z key); "Did the slip say APPROVED?" before Declined; one machine per desk = a lane ("Machine with T9 · 1:20") | 05-desk D-7; R2-10; DB-3; DU-10 | Pay | Card at the table means the **machine walks with the order taker**. One machine for several tablets is the G-8 hub lane (Later) → owner question. ⚠️ QA **F1 BLOCKER** (`card_machine_id` never sent with > 1 machine), **F13** (reload loses "On the card machine"). |
| M-8 | **QR / wallet**: pick the app (Easypaisa · JazzCash · Bank / Raast), the customer display shows **that** static QR + exact amount, reference **required**, payment goes to **To verify** | 05-desk OA-1, R2-1, D-21, D-22; DB-1, DB-4; DU-11 | Pay | At a table there is no customer display. Show the QR **on the tablet itself**, turned to the guest. Reference typed from the guest's phone. ⚠️ QA F26 (same reference on two bills accepted), F27 BLOCKER (Not received leaves it paid). |
| M-9 | **Split in one tap**: Equal 2–6 · By items (unpaid units only) · By amount → **person cards** in turn, own method each, "N people left · Rs X"; amounts from the hub, last person takes the remainder | 05-desk D-8; DU-15, DU-34; DG-10; Q1 | Pay | Split at the table = the same sheet + person cards. In portrait one card at a time. |
| M-10 | **Every discount needs a manager** (cashier limit 0), round-off is a preset that also asks; the bill steps aside while waiting; one open / approved request per bill | 05-desk OA-7, D-9, D-2; DB-7; DG-11 | Pay | "Thora discount" at the table = round-off preset → waits for the manager's phone; the order taker carries on with other tables and the bill comes back "Approved". |
| M-11 | **Approvals on the approver's own phone** (05a listed devices); a shared kiosk / tablet says "approve on your own phone"; card shows bill, before → after, %, reason, who asked from which device, their discounts today | 05-desk D-16; 05a §3.3a, §3.9; DU-25, DU-44; DB-43 | Yes | Void, comp, discount, reopen, move someone else's table: the tablet raises the request and shows a waiting card. It never shows a PIN pad for a manager. |
| M-12 | **Tablet pay at table**: order takers with `take-payment` scope `own_tables`; tablet desk = rail + bill, full pay column only when paying at the table, keypad hidden (tablet keyboard) | 05-desk D-17; DU-26; default role "Order taker" (`default-roles.ts`) | Pay | Pay at table opens **from the table sheet**. Today it is only reachable via the Cash desk tab, and only landscape 1280×800 is drawn. Portrait has to be designed. `own_tables` = tables they hold. |
| M-13 | **No shift = no money**: a payment goes only into the taker's **own** open shift; no shift → refused everywhere (tablet too); cash on a device whose drawer is someone else's → refused; handover records who takes over | 05 DG-6, DG-7; 02b DO-2 | Pay | An order taker taking cash at tables needs their **own open (non-drawer) shift** (`OpenShift { as_drawer: false }`). The pay-at-table panel shows "Open your shift to take money" and its button. **Gap**: how the taker's cash reaches the drawer mid-rush isn't specced. |
| M-14 | **Remove payment needs a manager**, except own cash < 2 min on a never-closed bill (Undo countdown) | 05 DG-5; R2-4; DB-19 | Pay | "Undo · 1:22 left" on the paid-at-table screen. Anything else → manager phone. |
| M-15 | **Scan-to-open**: check bill / token slip print `POSB:` QR; a scanner opens the bill anywhere | 05-desk D-23; DB-14 (`bill-by-code`) | Pay | The dine-in check bill carries `POSB:S…` (seating). A guest who walks to the counter with it is opened by scan. The tablet camera could do the same (Phase 3). |
| M-16 | **Customer screen instead of a paper check bill** (D-19); but **every bill prints in the pilot** (OA-8) | 05-desk D-19, OA-8; G-18 | Pay | Pilot dine-in: "Ask for bill" still prints the check bill at the zone / floor printer (02a §6.12) and the receipt prints at Paid. "Show on screen" is extra, not a replacement, for the pilot. |
| M-17 | **Reopen / return keep payments**: Reopen = "the bill was wrong" (reason + manager); Return an item from a paid bill = one approval → credit note, give back in the original method | 05-desk D-11, D-29; R2-3; DB-12, DB-25, DB-42, DB-45 | Yes | "Dish sent back after paying" is a Return, not a void. A reopened table shows "Reopened" (tile mark exists, 02a T-4). |
| M-18 | **Merged table id "T4 + T5"** everywhere (badge "T4 + T5", title "Table 4 + 5"; paper "TABLE 4 + 5") from one hub function | 05 DB-40; DU-36 | Yes | Use the hub identifier as given on tiles, sheet, context slot and bill. Don't build our own. |
| M-19 | **A waiting void doesn't lower the total**; the line shows "Void waiting" | 05 DB-41; DU-37 (fixes QA F21 dine-in vs desk mismatch) | Yes | Round lines on the table sheet show "Void waiting" with the price kept, so the table sheet and the desk show the same number. |
| M-20 | Offline: money actions off, nothing queued (05 B12); lists "as of" | 05-desk §4; DU-27 | Pay | Pay at table offline = off with "Payment needs the hub". Ask for bill / Clean / Mark served still queue (02a §8). |
| M-21 | No tips | OA-6; DB-8 | Pay | No tip field at the table. |

## 4. Tables and floor rulings already in specs

| # | Ruling | Source | Touches dine-in? | What it forces |
|---|---|---|---|---|
| T-1 | Approvals for void / comp / discount / reopen / **move someone else's table** go to whoever holds the permission on their own listed device | 05a §3.3, §3.3a; brief | Yes | "Move to Sara's table" without `force-release-table-lock` → today "Hand it over to Sara" (02a §8). If a manager-approval path is wanted for moves, that's a 02a change (§3.15 says no approval flow in the pilot). |
| T-2 | `TableMarksChanged` → tile marks Reopened and check-printed | 02a v1.1.9 T-4 | Yes | Keep both marks on the new tile. |
| T-3 | Map refreshes from live frames, no timer | 02a v1.1.6 Q-5 | Yes | "Waiting 12 min" ages from the local clock only. No polling. |
| T-4 | Late flag only from the holder's own `slip_warning` rows | 02a v1.1.6 Q-17 | Yes | A floor-wide "late tables" view (manager, other takers) needs a hub read → GAPS. |

## 5. Not for dine-in (listed so they aren't copied)

Takeaway pickup board, voice call-out, customer status page, pickup later; token slip (no customer phone, R2-9); rider cash (LATER, R2-13); petty cash, advances, cash drop, card settlement, To verify approval, day close (desk / Manager tools only); boost "customer is here" (takeaway; dine-in uses "Hurry kitchen" if anything).
