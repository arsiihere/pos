> **30 Nov record — DELTA.md / GAPS.md / CHANGES.md win where they differ.**

# 02a-DINE · Dine-in · Phase 1 audit (what exists)

Read only. Nothing in code, specs or tests was changed.

**Code read on two trees:**
- `main` @ `5c8e03cc`: tables, ordering, shell, takeaway merged.
- `pr/05-desk-fix3` @ `89e1c629`: the cash desk, newest, not merged. Its only change under `staff/tables` and `staff/orders` is the customer-display `pay-qr` test.

**Specs read:** 02a v1.1.11 (+ v1.1.12 BR-1), 02b v1.0.35 (+ v1.0.37 SH / DO rows), 03a v1.2.12, 03b v1.0.22, 05 v1.0.40 → **v1.0.46**, 05a v1.0.8 → v1.0.11, 01d v1.3.12, 04 v1.0.9, 01b default roles in code.

**Designs read:** `handoff/02a` (61 frames), `handoff/02b`, `handoff/02b-tk`, `handoff/05-desk` (branch `lane-05-desk/design`), desk QA `docs/reviews/05-desk-qa1.md`.

Paths are relative to `apps/client/src/features/` unless they start with `apps/`, `packages/` or `docs/`. Line numbers are on `main`. **L** = tablet landscape 1280×800, **P** = tablet portrait 800×1280.

## a) Feature inventory

| # | Feature | Built? (code) | In spec? | In 02a / 02b design? | How it behaves today | P | L |
|---|---|---|---|---|---|---|---|
| 1 | Dine in tab = floor map | ✅ `staff/tables/map/TableMap.tsx`, route `/tables` | 02a §8 | `TableMap*` (kiosk, portrait, phone, Urdu, waiter, empty, loading, offline) | Floors → zone sections → tiles. All / Mine filter, Needs you + legend in a side column (L) or above the tiles (P), dock "Open orders · Held · New order". | ✅ one column, dock at bottom | ✅ map + side column |
| 2 | Floor picker | ✅ `tables/FloorControl.tsx` (top bar), phone chips | 02a §8 (`?floor=` in the hash) | `TableMapKiosk` | Segmented control, one button per floor, **no "All floors" button**. The choice lives only in `#/tables?floor=`. | ✅ full row | ✅ |
| 3 | Zone sections | ✅ `map/Zone.tsx`, `map/filters.ts sectionsOf` | 02a §6.17 | `TableMap` | Heading = zone name, else **"No zone"**. The **floor name is never a heading**. A zone assignee shows only when every tile has the same one (Q-25). | ✅ | ✅ |
| 4 | Table tile (Puck) | ✅ `map/Tile.tsx` | 02a §3.1, §8 | `Tiles`, `TilesUrdu` | Icon + word + colour per state; "F4 + F5"; holder **initial** (one letter); hollow assignee avatar; ring fills over **60 min open** (`Tile.tsx:178`); minutes open; padlock + name; seats on a free tile; marks Reopened / check printed (T-4); "late" only from my own slip warnings. **No ETA / promise, no "food ready", no guest count drawn when null.** | ✅ | ✅ |
| 5 | Legend | ✅ `map/Legend.tsx` | 02a §8 | in Needs you card | Six states with counts, small, not tappable. | ✅ | ✅ |
| 6 | Needs you | ✅ `map/NeedsYou.tsx`, `filters.ts needsYou` (:181) | 02a §8 (CHANGES Q16, Q-17) | `TableMap` | Taker: **my** Bill asked, my late, my To clean, "Bilal is ordering" on my zone. Waiter: calls + To clean. Kiosk = cashier rule (every bill + clean). **No empty state** (the card stays with a heading only). **No "seated N min, nothing ordered"**, no "food ready", no "waiting to send". | ✅ | ✅ |
| 7 | Open a free table | ✅ `sheet/TableSheet.tsx openHere` (:283) → `OpenTable` | 02a §3.2, §6.1 | `TableSheet` (free) | **Take order = `OpenTable` at once**: the table turns SEATED before anything is ordered (ghost tables). `party_size` exists on the wire but the client never sends it (`:284`). | ✅ | ✅ |
| 8 | Release a table with no order | ⚠️ only as **Clean** (`CleanTable` `left_without_order`) | 02a §3.13 | `TableSheetClean` | There is no "Release table" / "Guests left". The wording is "Mark clean", the same as after a paid bill. Under More for my table (`actions.ts:115`). | ✅ | ✅ |
| 9 | Table sheet | ✅ `sheet/TableSheet.tsx` (670 lines) + `actions.ts sheetModel` | 02a §8 | `TableSheet*` (12) | Title by owner, primary Take order / Add items / Take over, an action grid of ≤ 4 **whose order depends on who you are** (mine: Bill · Call · Hand over · More; manager: Release / Call · Force move · Bill · More; others: Bill · Call · Clean). More expands **inline**. Off buttons explain only on tap. Orders part below. | ✅ bottom sheet | ✅ side sheet |
| 10 | Orders by round on the sheet | ✅ `orders/table-view/OrdersPart.tsx`, `Round.tsx` | 02b §8 Table view | `TableView*` (02b) | "Orders · n · Rs total", rounds = one order each: "Round {n}", time, person, "Food at 8:29 PM", lines with stage chips; all-served rounds fold. Queued rounds dashed. | ✅ | ✅ |
| 11 | Late cards | ✅ `orders/late/LateCard.tsx`, `ReleaseSheet.tsx` | 02b §8 (O18, Q-10), 03a slip warning | `TableViewLate` | "F4 + F5 — about 6 min late", lines, **Wait / Send what's ready** (= `ReleaseItems`, hold-and-fire release). On the sheet only. | ✅ | ✅ |
| 12 | Dine-in order screen | ✅ `orders/order-screen/OrderScreen.tsx` (1,658 lines) `#/order/dine_in/<seating_id>` | 02b §8 | `Order`, `OrderPortrait`, `OrderKiosk` | Menu + cart. Takes / touches / releases the table lock (`useTableLock`). L: tablet "strip" rail. P: Menu / Cart tabs **at the top**, sticky Send bar at the bottom. | ✅ | ✅ |
| 13 | Identity on the order screen | ❌ | 02b-TK TK-SH01 (context slot) | `Order` shows a header | **No context slot for dine-in** (`OrderScreen.tsx:730`: takeaway only). No table / guests / waiter in the bar. "F4 + F5 · Round 2" appears only in the Send dialog title. | — | — |
| 14 | Back from the order screen | ❌ visible button | 02b-TK TK-SH01 (Back off home) | — | `goBack` runs only after Hold / Throw away / Sent (`:1063`, `:1089`, `:1545`). No Back button. Leaving = tapping a tab. | — | — |
| 15 | Leave guard | ⚠️ takeaway only | 02b-TK C1-5 | `LeaveGuard` (02b-tk) | `useLeaveGuard(…, order_type === 'takeaway' && …)` (`:485`). A dine-in cart is autosaved as a device draft per seating (`:445` `drafts.put`) but nothing tells the order taker. The audit's "cart deleted" could not be reproduced from the code → repro on a device. | — | — |
| 16 | Live ETA in the dine-in cart | ✅ `order-screen/preview.ts` → `eta-preview` | 02b §6.14, 03a | `Order` | Ring + clock time "8:29 PM" in the cart. The same preview as takeaway (refresh on load events, 30 s). **Not on the tile, not in Needs you.** | ✅ | ✅ |
| 17 | Serve timing choice | ⚠️ `ServeSwitch.tsx` (dine-in), per-line override in `OptionsSheet` | 02b v1.0.21 STAB-5 | — | "Serve: Together / As ready" switch next to Send, plus the line's own override in its edit sheet = **asked twice**, jargon. Takeaway got the plain `ServeChoice` question instead. | ✅ | ✅ |
| 18 | Send | ✅ `send/send.ts`, `send/SendDialog.tsx` | 02b §6.1, §8 | `Sending`, `Sent`, `SentQueued`, `SentZoneEmpty` | Blocking dialog "Sending to the kitchen…" → "Sent" with times → Done. Offline "Not sent yet" (queued). Takeaway moved to a background send with a toast. | ✅ | ✅ |
| 19 | Add a round | ✅ sheet primary "Add items" → order screen → `SubmitOrder` with `seating_id` | 02a/02b | `TableView` | A new order per round. Clears `bill_requested_at` (02a §3.1), so a new round un-asks the bill. | ✅ | ✅ |
| 20 | Mark served | ✅ `actions/MarkServedSheet.tsx` → `MarkServed` (queueable) | 02b §3.7, §6.4 | `MarkServed` | Pick lines, ready lines pre-ticked. FOOD_ON_TABLE when every live food order has a served line. | ✅ | ✅ |
| 21 | Ready to serve (pass → floor) | ✅ 03b Pass `MarkReadyToServe` → 01d `ready_to_serve` alert to the waiter team ∪ holder (02a §3.5) | 03b §6.21, 01d | 03b frames | Alert card / inbox / Android lock-screen (05b app). **Pager route = 01e, not built.** The tile shows nothing. | ✅ | ✅ |
| 22 | Send back | ✅ `actions/SendBackSheet.tsx` → `ReturnToKitchen` | 02b §3.8, §6.7 | `SendBack`, `SendBackClosed` | Fix / Remake, one tap. After 30 min: "Send it as a new item" + "Comp it?". | ✅ | ✅ |
| 23 | Comp | ✅ `actions/CompSheet.tsx`, `CompWaiting.tsx` → `CompLine` | 02b, 04 | `Comp*` | Order taker `apply-comp` = approval → waiting card. | ✅ | ✅ |
| 24 | Void / Remove / Cancel table | ✅ `actions/RemoveSheet.tsx`, 04 `VoidItems`; Cancel table under More | 04 v1.0.5 §8 | 04 frames | Void needs a manager (`void-item` approval). A waiting void keeps the line's price (05 DB-41). | ✅ | ✅ |
| 25 | Ask for bill | ✅ `dialogs/AskBill.tsx` → `RequestBill` (queueable) | 02a §3.13, §6.12; 05 DB-13 | `AskBill` | Confirm → BILL_REQUESTED, check bill prints at the zone / floor printer. Off with 0 orders (reason only on tap). On the desk branch this is the queue's `asked_at`. | ✅ | ✅ |
| 26 | Check bill (print) without asking | ⚠️ 05 `PrintCheckBill` exists; not on the table sheet | 05 §6.3 | — | From the cash desk only. | — | — |
| 27 | Pay at the table | ⚠️ desk branch only: `desk/DeskScreen.tsx` tablet mode (`atTable`, `:131`), `desk/PayCol.tsx` | 05 DU-26 | 05-desk `TabletDesk`, `TabletPayAtTable` (**1280×800 only**) | Through the **Cash desk tab**, not from the table. Rail + bill; "Take payment" → full pay column. Needs the taker's own shift (DG-6). On `main`: the old OpenBills / BillScreen. | ❌ not drawn | ✅ (desk branch) |
| 28 | Split the bill | ✅ main `billing/SplitEditor.tsx`; desk `SplitSheet` / person cards | 05 §3.8, DU-15 | 05-desk `Split*` | From the desk only. | ❌ | ✅ desk |
| 29 | Service charge one tap | ✅ desk branch `SetServiceCharge` (DB-6) | 05 DB-6 | `DeskServiceCharge` | Desk bill column row. Not on any dine-in screen. QA F15 / F16 open. | — | ✅ desk |
| 30 | Call waiter | ✅ `dialogs/CallWaiter.tsx` → `CallWaiter` | 02a §3.13, §6.14 | `CallWaiter*` | Chips, "Call sent" kept in device memory only, "Nobody else is working" at 0 recipients. Not queued offline. | ✅ | ✅ |
| 31 | Move party | ✅ `dialogs/Move.tsx` → `MoveTable` | 02a §3.10 | `Move`, `MoveOtherOwner` | Free tables **grouped by floor**, reason chips, Move. Merged party → "split first". Other owner → "Hand it over to Sara". | ✅ | ✅ |
| 32 | Join a table | ✅ `dialogs/Join.tsx` → `MergeTables` | 02a §3.11 | `Join` | **One flat list of every floor** (`Join.tsx:18`); cross-floor joins allowed. | ✅ | ✅ |
| 33 | Split the party | ✅ `dialogs/Split.tsx` → `SplitSeating` | 02a §3.12 | `Split` | Flat list (`Split.tsx:42`). **Offered with 0 orders** (`actions.ts:112`); the hub refuses `SPLIT_INVALID empty`. | ✅ | ✅ |
| 34 | Hand over / accept | ✅ `dialogs/HandOver.tsx`, `cards/HandoverLayer.tsx`, `WaitingCard.tsx` | 02a §3.8 | `HandOver*`, `Handover*` | Candidates (working first), waiting card with Withdraw, accept on the receiver's device. | ✅ | ✅ |
| 35 | Take over (assignee) | ✅ `dialogs/TakeOver.tsx` → `TakeOverTable` | 02a §3.7 | `TakeOver` | Assignee only. | ✅ | ✅ |
| 36 | "Force move" (manager gives the table to someone) | ✅ `dialogs/ForceMove.tsx` → `ForceMoveTable` | 02a §6.8 | `ForceMove`, `ForceMovedToMe` | Title `forcemove.title` = "Give {table} to {name} now?" with `name = '…'` before a pick (`ForceMove.tsx:69`) → "Give G1 to … now?". It's really a holder change, not a move. | ✅ | ✅ |
| 37 | Table lock | ✅ `lock/useTableLock.ts`, `LockBanner.tsx`, `dialogs/TableBusy.tsx`, `ForceRelease.tsx` | 02a §3.3–3.4, §8 | `Lock*`, `TableBusy*` | "Ali is taking an order here", Opened on another device, holder changed → Keep as draft. | ✅ | ✅ |
| 38 | Offline | ✅ `offline/OfflineBar.tsx`, `needs-hub.ts`; 02b queue | 02a §8, 02b §3.12 | `TableMapOffline`, `TableSheetOffline` | Hub-only actions off "Needs the hub". Ask for bill / Clean / Mark served / Send queue. | ✅ | ✅ |
| 39 | New order (main CTA) on Dine in | ⚠️ `orders/new-order/NewOrderSheet.tsx` | 02b §8 Types | `NewOrder` | **Takeaway or Parking only**. The sheet says "dine-in starts from a table". The floor's biggest button can't make a dine-in order. | ✅ | ✅ |
| 40 | Open orders (from Dine in) | ⚠️ `orders/lists/OpenOrders.tsx` | 02b §8 | `OpenOrders*` | Counts and lists **exclude dine-in** (`:169`, `:180`). Dine-in rows only route to a table. | ✅ | ✅ |
| 41 | Held drafts | ✅ `order-screen/Held.tsx` `/held` | 02b §8, 02b-TK G-6 | `Held` | Device-local. Dine-in drafts are keyed by seating. | ✅ | ✅ |
| 42 | Zone stock / pre-cooked | ✅ `orders/zones/*`, tiles "6 here" | 02b zone stock, 03a | `ZoneStock*` | Dine-in can serve from zone stock. No "sell these first" (yesterday's leftovers): not specced. | ✅ | ✅ |
| 43 | Table QR ordering by the guest | ❌ | ❌ (stories only: `docs/stories/screens-parking-qr-refined.md`) | ❌ | — | — | — |
| 44 | Guests count | ⚠️ wire only (`OpenTable.party_size`, tile `party_size`) | 02a §6.1 | tile shows it when set | Never asked, so always null. | — | — |
| 45 | Floor manager per floor (voids of that floor) | ⚠️ scope `my_floors` exists (01b) | 01b, 04 | — | Approvals route by grant + scope. No floor-manager view of the floor. | — | — |
| 46 | Kiosk floor view | ✅ same `TableMap` on `cashier_kiosk` (role "cashier" for Needs you) | 02a §8 | `TableMapKiosk` | Every Bill asked + To clean. No late-table view, no turn time. | — | — |
| 47 | Phone (waiter / floor manager) | ✅ `TableMap` phone branch, `PhoneTabs.tsx` | 02a §8 | `TableMapPhone`, `TableSheetPhone`, `TableViewPhone` | Floor chips + Mine + list. Waiter: calls + clean. | — | — |
| 48 | Customer display for dine-in | ⚠️ `orders/customer-display/*` (cart mirror, `pay_qr` on desk branch) | 05a CD-1 – CD-3 | — | Kiosk second screen. No table-side screen. | — | — |
| 49 | Portable Bluetooth printer per taker | ❌ | ❌ (03c routes: zone / floor / station printers) | ❌ | Check bill prints at the zone / floor printer. | — | — |
| 50 | Urdu | ⚠️ `i18n/ur.ts` | §8 | `TableMapUrdu`, `TableSheetUrdu`, `TilesUrdu`, `OrderUrdu` | RTL works. Coverage of new keys not checked here. | — | — |

## c) The 6 journeys as built (tap counts)

Counted from code (not on a device). **Ali** is the order taker on a tablet with the default "Order taker" role (`take-order`, `take-payment own_tables`, `manage-own-shift`, `mark-served`, `clean-table`). The Dine in tab is open and his shift is open unless noted. A tap is a touch; typing is counted apart. Menu taps assume one tile tap = +1 unit, since dine-in has no ×2–×8 chips (`qchips` is takeaway only); "typed" = open the line and type the quantity.

| # | Journey | L taps (1280×800) | P taps (800×1280) | Screens | What breaks |
|---|---|---|---|---|---|
| 1 | **Seat a family of 6 and take the first order** (1 Full mutton karahi, 6 roghni naan, 2 raita, 6 drinks) | **21** — tile 1 · Take order 1 (table SEATED now) · karahi 1 · Full 1 · Add 1 · naan ×6 6 · raita ×2 2 · drink ×6 6 · Send 1 · Done 1. Typed quantities: **≈15 + 2 digits**. +1 if the serve switch shows "mixed" | **21** (same). +2 to check the cart (Cart tab, back to Menu) | map → sheet → order → Sent dialog → sheet (4 changes) | Guests (6) never asked. The table is "seated" from the first tap, even if they walk out. Menu / Cart tabs at the top in P. |
| 2 | **Second round: 4 more naan + 2 drinks** | **10** — tile 1 · Add items 1 · naan ×4 4 · drink ×2 2 · Send 1 · Done 1 | **10** (+2 to check the cart) | 4 changes | "Round 2" unexplained. A bill already asked is silently un-asked (02a §3.1). |
| 3 | **Food ready → waiter alerted → served** | Pass: Ready to serve **1**. Waiter: alert Open 1 · Mark served 1 · confirm 1 = **3**. Or the taker from the floor: tile 1 · Mark served 1 · confirm 1 = **3** | **3** | alert → order view | The tile and Needs you never say "food ready". The pager watch doesn't exist (01e). "Who's serving" isn't shown. |
| 4 | **Table asks for the bill → paid at the table by card with reference** | Ask: tile 1 · Ask for bill 1 · confirm 1 = **3**. Pay on `main`: Cash desk tab 1 · row 1 · Card 1 · ref field 1 · Add payment 1 · Close bill 1 · Next 1 · Dine in tab 1 = **8 + ref** → **11 + ref**. On the desk branch: Cash desk tab 1 · row 1 · Take payment 1 · Card 1 · Paid 1 · Dine in tab 1 = **6 + 6-char code** → **9 + code** | Same counts, **no portrait layout** for the desk (only 1280×800 drawn) | 3 tab / page changes | Paying means leaving the floor for another tab. No shift → refused (DG-6) → + My shift · amount · Open ≈ 3 + digits. The card machine has to come to the table. |
| 5 | **Bill split 3 ways, cash + card + cash** | `main`: ≈ **20 + 2× digits + ref** (desk TAPS row 3 ≈ 18 + two tab hops). Desk branch: tab 1 · row 1 · Take payment 1 · Split 1 · 3 1 · Split into 3 1 · [Cash · note · Paid] 3 · [Card · Paid] 2 + code · [Cash · note · Paid] 3 · Dine in tab 1 = **15 + code** | Not drawn in P | 3+ | Desk QA: mixed payment impossible (F34), split-3 test blocked by the card bug (F1). |
| 6a | **Move the party to a bigger table** | tile 1 · More 1 · Move party 1 · pick 1 · Move 1 = **5** | **5** (More expands inline and pushes Orders down) | sheet → dialog | Target list by floor, no seats / capacity filter. |
| 6b | **Join two tables** (family of 9 at F4 + F5, before ordering) | tile F4 1 · Take order 1 (F4 seated, order screen opens) · Dine in tab 1 · tile F4 1 · More 1 · Join a table 1 · F5 1 · Join 1 · Add items 1 = **9** before the first item | **9** | 5 changes | No join before seating. The flat list allows Ground + Rooftop joins. |

## d) Data available vs missing

| Need | Today |
|---|---|
| Table state, holder, assignee, lock, opened_at, bill_requested_at, live_order_count, party_size, joined names, marks | ✅ `GET /queries/table-map` (+ catch-up `tables`) |
| Orders / rounds / lines / stages / promise per round of a seating | ✅ `GET /queries/seating-orders`, `order-view` |
| Live cart promise ("food together at") before Send | ✅ `GET /queries/eta-preview` (dine-in draft) |
| **Promise / next ready time per table on the map** ("food in 4 min") | ❌ `MapTile` has no `promise_ms`, `next_ready_ms` or `ready_lines` → 02a §6.17 + 02b / 03a read (GAPS) |
| **Food ready to serve per table** (Pass said Ready) | ⚠️ the 01d `ready_to_serve` alert rows reach the waiter team. Not on `MapTile` |
| **Late per table for everyone** (manager, kiosk, other takers) | ⚠️ only the holder's own `slip_warning` rows (Q-17). No floor-wide read |
| Waiting since (seated, nothing ordered) | ⚠️ derivable: `opened_at` + `live_order_count = 0` (client rule, no hub change) |
| Bill asked age, check printed, reopened | ✅ tile `bill_requested_at`, `check_printed_at`, `reopened` |
| Bill total / due per table on the map | ❌ not on `MapTile` (privacy: "no totals" in table events, 02a §6.19). Bill view per seating ✅ `GET /queries/bill?seating_id=` |
| Who serves (waiter serving someone else's table) | ⚠️ `ItemServed` / `MarkServed` actor exists in events. Not on any read |
| Guests count | ⚠️ field exists, never set |
| Seats per table (capacity) | ✅ `seats` on the tile (for Move / Join filters) |
| Turn time / table re-use prediction | ❌ no read (needs seating history: `opened_at` → `TableCleaned`) |
| Hot-bread waves ("naan when the karahi is 3 min from ready") | ❌ 03a has sync groups (one landing time) and `immediate`. No "after group X" relation between groups of one order |
| "Sell these first" (yesterday's leftovers) | ❌ not specced. Zone stock exists (counts, not age) |
| Table QR guest ordering | ❌ no spec |
| Pay at the table (bill, totals by method, split, service charge) | ✅ desk branch: `bill`, `totals_by_mode`, `dues_by_mode`, `SetServiceCharge`, `SetSplits`, `AddPayment`, `CloseSplit` |
| The taker's own shift / cash on hand | ✅ `GET /queries/shift` (blind count). How a taker's cash reaches the drawer mid-shift: ❌ not specced |
| Card machine at the table, shared by several tablets | ❌ client-local lane per desk. Hub lane = 05 G-8 (Later) |
| Pager watch route | ❌ 01e (own spec, not built) |
| Portable printer per taker | ❌ printers are zone / floor / station routes (03c) |

## e) Pain points

From the owner's Gulberg kiosk audit, each checked against the code:

| # | Pain | Confirmed? | Cause in code / spec |
|---|---|---|---|
| 1 | Every section says **"No zone"** though zones exist; Move party groups fine | ✅ rendering | `Zone.tsx:12`: a section with `zone_id === null` is titled `zones.none`, and **the floor name is never drawn**. The hub (`apps/hub/src/tables/queries.ts:171–185`) puts a table in the no-zone group when its floor has no `zones` in the config snapshot (older than V4), or when its `zone_id` is unknown / archived. Move groups **by floor** (`Move.tsx:18`), which is why it looks right there. Most likely Gulberg's "zones" are floors (Ground / Family Hall / Rooftop) with no zones inside, or the snapshot predates V4. Either way the fix is the same: the heading shows the floor (and the zone when there is one). Check the Gulberg config to tell which. |
| 2 | Zone filter can't be cleared; resets when a drawer opens / closes | ✅ | `FloorControl.tsx` has no "All" button. The choice lives only in `#/tables?floor=`, and the sheet's `close()` navigates to bare `/tables` (`TableSheet.tsx:179`), which drops `?floor=` (`TableMap.tsx` `lastFloor` resets to null). |
| 3 | Free tables dashed grey, look disabled | ✅ (design) | 02a frame `Tiles` / `pulse-02.css`. |
| 4 | One-letter avatar ("A" for Ali and Arif) | ✅ | `Tile.tsx:213` `initial(name)`. |
| 5 | Progress ring + blue bar, no legend | ✅ | `Tile.tsx:178`: the ring fills over 60 min open. Nothing explains it. |
| 6 | Legend tiny, not tappable | ✅ | `Legend.tsx`: spans, not buttons. |
| 7 | Cards too big (10 tables fill the screen) | ✅ (design) | No density setting. |
| 8 | Needs you blank, no empty state; G1 seated 28 min with no order missing | ✅ | `NeedsYou.tsx` has no empty branch. `needsYou()` (`filters.ts:181`) has no rule for "seated, nothing ordered". On the kiosk the role is `cashier`, which only shows bills and clean. |
| 9 | Take order on a free table seats it (ghost tables); no Release | ✅ | `openHere` → `OpenTable` at once (`TableSheet.tsx:283`). The only way back is Clean ("left without order"), worded as Mark clean. |
| 10 | Drawer: "Free" title + chip duplicated, ~80 % empty | ✅ (design) | `SheetTitle { kind: 'free' }` + state chip; a free table has only Take order. |
| 11 | "Force move" vs "Move party" unclear; title "Give G1 to ... now?" | ✅ | `forcemove.title` filled with `name: '…'` before a pick (`ForceMove.tsx:69`). It changes the holder (`ForceMoveTable`), not the table. |
| 12 | Ask for bill disabled with no reason | ✅ | Off with `TABLE_NO_ORDERS`; the reason shows only as a toast on tap (`actions.ts:108`). |
| 13 | Mark clean offered on a seated table | ✅ | Non-owner path shows Clean (off) next to Bill / Call (`actions.ts:127`). Mine: Clean under More when there are no orders. |
| 14 | More expands inline, pushes Orders off-screen | ✅ | `TableSheet.tsx:541`. |
| 15 | Quick actions reorder by owner (muscle memory) | ✅ | `actions.ts:114–127`: three different grids. |
| 16 | Split offered with 0 orders | ✅ | `actions.ts:112`: `party` always includes split. |
| 17 | After Mark clean, an error-looking toast "This table changed — refreshed" for my own action | ✅ | The T18 check (`TableSheet.tsx:185–191`) fires when the tile's seating becomes null after my own clean. It should skip changes made by this device's own command. |
| 18 | Dine in "New order" opens Takeaway / Parking only | ✅ | `NewOrderSheet.tsx`: dine-in "starts from a table". |
| 19 | "Open orders" on Dine in never lists dine-in | ✅ | `OpenOrders.tsx:169`, `:180` exclude `dine_in`. |
| 20 | Order screen: no table / guests / waiter; no Back | ✅ | Context slot takeaway-only (`OrderScreen.tsx:730`); no Back button (`goBack` only after Hold / Sent). |
| 21 | Leaving by a tab silently deleted the cart | ⚠️ partly | No leave guard on dine-in (`:485`). The draft is saved per seating (`:445`), so it should come back on re-entry. The deletion needs a device repro (e.g. an empty-cart `drafts.remove` at `:445`, or a held / blank race). |
| 22 | "Round 1" unexplained | ✅ | `order.round: 'Round {n}'`. |
| 23 | Serve timing asked twice, jargon | ✅ | `ServeSwitch` ("Together / As ready") + line override in `OptionsSheet` (`serve_mode`). |
| 24 | Join / Split pickers flat, cross-floor joins | ✅ | `Join.tsx:18`, `Split.tsx:42` flatten every floor. The hub allows cross-floor merges (02a §3.11 has no floor rule). |

Found while reading:

25. **Paying is on another tab.** The order taker leaves the floor (Cash desk tab) to take money, and the desk's tablet mode is drawn only in landscape. Two pay UIs exist on `main` (BillScreen vs the takeaway panel). The desk branch unifies them, but it isn't merged.
26. **No shift = no money** (DG-6) hits order takers: one who never opened a shift is refused at the table in the middle of a rush. Nothing on Dine in says so.
27. **A new round un-asks the bill** (`bill_requested_at` cleared by `OrderPlaced` / `OrderLinesAdded`, 02a §3.1): the table drops out of the desk's "Waiting to pay" when they add one chai.
28. **The tile shows no time that matters**: no promise, no "food in 4 min", no "ready", no wait for an empty seated table. Only minutes open and a ring.
29. **Late is personal**: a manager or the kiosk never sees a late table that isn't theirs (Q-17).
30. **The Send dialog blocks** (Sending… → Sent → Done) on dine-in, while takeaway sends in the background.
31. **Quantity**: no ×2–×8 chips on dine-in. "8 naan" = 8 taps or open the line and type.
32. **Desk QA findings that will hit dine-in pay at the table**: F1 card blocked with > 1 machine, F2 card total rounded, F13 card state lost on reload, F15 service charge removed after the check bill without approval, F21 table sheet vs desk total with a void (fixed by DB-41), F26 / F27 wallet reference reuse / Not received, F34 mixed payment.

## Hub API dine-in uses (exact names)

**Queries.**
- Floor: `GET /queries/table-map?floor_id=` (+ catch-up part `tables`), `GET /queries/handover-candidates?table_id=`.
- Orders: `GET /queries/seating-orders`, `GET /queries/order-view`, `GET /queries/open-orders`, `GET /queries/eta-preview`, `GET /queries/stations-live`, `GET /queries/zone-stock`.
- Bill: `GET /queries/bill?bill_id=|seating_id=|order_id=`, `GET /queries/bill-printers`, `GET /queries/shift`.
- Requests: `GET /queries/my-requests`, `GET /queries/requests-to-answer`, `GET /queries/alerts-inbox`, `GET /queries/session`, `GET /queries/branch-config`.
- Desk branch only: `GET /queries/open-bills`, `GET /queries/bills-today`, `GET /queries/bill-by-code`, `GET /queries/payment-modes`, `GET /queries/pending-voids`.

**Commands, 02a** (13): `OpenTable` · `TouchTableLock` · `ReleaseTableLock` · `ForceReleaseTableLock` · `TakeOverTable` · `RequestTableHandover` · `ForceMoveTable` · `MoveTable` · `MergeTables` · `SplitSeating` · `RequestBill` · `CleanTable` · `CallWaiter`. Kinds `table_handover`, `call_waiter`; tick `table_locks`.

**Commands, 02b:** `SubmitOrder` (dine-in `seating_id`; `adds_to_order_id`) · `MarkServed` · `ReturnToKitchen` · `CompLine` · `RemoveItems` · `SetLineWeight` · `ReleaseItems` (Send what's ready) · `BoostOrder` · `AddZoneStock` · `SetZoneStock`.

**Commands, 04 and 03b:** `VoidItems` (04, approval) · `MarkReadyToServe` / `UndoReadyToServe` / `Handover` (03b Pass).

**Commands, 05:** `PrintCheckBill` · `PrintCartCheckBill` · `SetSplits` · `AddPayment` · `CloseSplit` · `RemovePayment` · `ApplyDiscount` · `RemoveDiscount` · `ReopenBill` · `PrintBillDocument` · `OpenShift`. Desk branch only: `SetServiceCharge` (aliases `ApplyServiceCharge` / `RemoveServiceCharge`), `ReturnFromInvoice`, `VerifyPayment`.

**Commands, 01d:** `AnswerRequest` · `WithdrawRequest` · `MarkAlertsSeen`.

**Events the floor listens to:**
- 02a: `TableOpened`, `TableLocked`, `TableLockReleased`, `TableHolderChanged`, `TableMoved`, `TablesMerged`, `SeatingSplit`, `BillRequested`, `TableCleaned`, `SeatingReopened`, `TableMarksChanged`.
- 05: `BillClosed`, `BillClosedEmpty`.
- 02b order frames, except `ItemStarted` / `ItemDone` / `ItemDoneUndone` / `FireDispatched` / `SlipWarned` (02a §8 Q-35).
