# 02a-DINE · Dine in — design changes note

Look only: nothing here changes a spec or code. Where the design needs something the hub or a spec doesn't give, it is in `GAPS.md`.

**Delta of 3 Dec 2026** (`DELTA.md`): asking for the bill never prints (R7-4); collect and carry and the Bluetooth printer are **post-pilot**; naan after the karahi reuses held rounds (02b S6b). The rows below carry "⚠️ Changed 3 Dec" where that changed them.

## 0. Owner decisions (30 Nov 2026)

| # | Decision | Where it shows |
|---|---|---|
| O-1 | **Order-taker tablet = Dine in only.** No Takeaway / Parking tab, sheet, word, token or plate anywhere on it. | Top bar with one screen (the tab bar is hidden; the context slot names the screen); "Seat a table" replaces New order; Held / Waiting to send replace Open orders. |
| O-2 | **Collect and carry** (A1). The guest hands cash or card at the table; the order taker takes it to the counter; the cashier records it. The tablet books no money. Real pay-at-the-table (05 D-17) stays a branch setting. ⚠️ Changed 3 Dec: **POST-PILOT.** For the pilot the guest pays at the counter; the Bill sheet shows the cash / card totals and "Pay at the counter". | Pilot: SheetBill. Post-pilot (frames kept): CollectCash / CollectCard / CollectSplit → DeskCarry → ChangeBack |
| O-3 | **Bluetooth printer per order taker** (A2), counter / floor printer as fallback. ⚠️ Changed 3 Dec: **POST-PILOT** (GAPS DN-G9). Asking for the bill never prints (R7-4); paper is a separate "Print check bill" tap that prints at the counter / floor bill printer. | SheetBill ("Print check bill · at the counter printer"), Bill slot ("ask · no print"). |
| O-4 | **QR table ordering: on hold.** Not drawn. | — |
| O-5 | **Generic, not Arif-only** (A4): food ready from the pass (default) or station Done; alert channel per restaurant. | Settings table §6. |
| O-6 | **Card machines: 2, at the counter** (A5). | CollectCard: "take the card to a counter machine". |
| O-7 | **Pilot set = Phase 3 ranks 1–10.** The other small items are **Suggestions** (§7), not drawn as features. Two of them are kept only as **bug fixes** from the Chrome QA: an unsent cart is never lost on a hand-over (QA D3), and Clean warns about unserved food (QA D1). | OrderRefused, GiveTable (note), CleanWarn |

## 1. Information architecture — the Dine in tab

- **Home = the floor.** The only screen on the order-taker tablet. It always shows:
  - the floor chips (All floors · Ground · Family Hall · Rooftop, with counts and alert badges);
  - Mine / Everyone;
  - the density toggle;
  - **Needs you**;
  - the legend, which doubles as a filter by state;
  - Live / Rush / Hub offline.
- **One primary action:** **Seat a table**. It picks a free table by size; tapping a free tile does the same.
- **Flow:** floor → table sheet → (order screen | quick add | serve | bill → guest is paying) → back to the floor. The order screen is the only full screen. Everything else is a sheet over the floor, so the floor's filter and scroll survive.
- **The table sheet has 4 fixed slots:** Add · Serve · Bill · More. They keep the same order on every table, whoever owns it (fixes QA D19). An action that can't run keeps its slot, greyed, with its reason printed under it. More opens its own sheet (Move, Join, Split, Give the table to…, Call a helper, Guests left — free the table, Cancel); it never expands inline.
- **Breakpoint rule** (layout follows the viewport, not the device type; rotation re-lays out and never re-mounts):

| Viewport | Layout |
|---|---|
| **< 600 px wide** (phone 390×844) | One column, phone header, waiter / floor views only. |
| **600–1023 px wide, portrait** (tablet 800×1280) | One pane: floor + Needs you strip (2 cards + "+n") + **bottom bar** (Mine / Everyone · Held · Seat a table). The table sheet is a **bottom sheet** (60–80 % height, its actions at the bottom). The order screen is the menu full width with a **bottom summary bar** (total · Food together · Cart · Send to G5); the cart opens as a bottom sheet. Floor chips on top; no tab bar, no clock; nothing important in the top corners. |
| **≥ 1024 px wide** (tablet landscape 1280×800, kiosk from 1366) | Two panes: map + side column (Needs you 400 px, kiosk 480). The table sheet replaces the side column (560 px, kiosk 640). The order screen is menu + cart (440 px). |

- **Rotation keeps:**
  - the route (`#/tables/<id>?seating=…`, `#/order/dine_in/<seating_id>`);
  - the draft (02b device draft per seating);
  - the sheet's local state (method, notes, split plan);
  - the floor filter;
  - the scroll position.

  Proof frames: RotateCart, RotateSheet, RotatePay.

## 2. Rules (same as 02b-TK / 05-DESK)

- **Shared styles.**
  - One selected style `.is-sel`, one empty style `.tk-empty`, one badge style `.tk-chip`.
  - Shell = the 02b-TK top bar with the context slot ("G5 · Table G5 · Ground · 6 guests · Bilal"), Live pill, inbox and person chip.
  - The Back button appears only off the floor.
- **Sizes.**
  - ≥ 14 px for anything staff read (QA D29: 13 px tile text fixed).
  - Touch 56–72 px: slots 72, steppers 48–56, bottom-bar buttons 56–72.
- **Numbers.** Money, table codes, times and guest counts render LTR, isolated. "Rs 10,000" never wraps.
- **Tile colours.** Table-state colours come from the tokens (`--st-*`); the tile carries **icon + word + colour + one number**. Dense mode drops the word and keeps the icon, the stripe and the number. The legend with words stays on screen, and it filters.
- **Plain words.**

  | Before | Now |
  |---|---|
  | Round 1 | 1st order / 2nd order |
  | Force move | Give the table to… |
  | Together / As ready | "Drinks first? Drinks now, food 8:27 PM / All together 8:27 PM" |
  | Fire | Send naan |
  | Mark clean on a table that never ordered | Guests left — free the table |
  | Hold | Keep it for G5 |
  | Running late | Late 6 min |

- **CSS.** New CSS only in `design/pulse-dine.css` (`dn-` prefix, no new tokens). `pulse-tk.css`, `pulse-desk.css` and `ds/` are byte-identical copies.
- **Alerts and banners.** Alert cards and toasts never sit over the primary action. Banners sit in a **reserved row** under the top bar, so they never push the menu or the map (QA D16).

## 3. Decisions per screen

| # | Screen / frames | Decision | Why |
|---|---|---|---|
| DN-1 | Floor (Floor, FloorRush, FloorEmpty, FloorOffline, FloorKiosk) | Section heading = **floor name**, then zone when there is one; never "No zone". Floor chips include **All floors** and are kept in the route across the sheet. | QA D17, D37 |
| DN-2 | Tile | Code (big, LTR) · guests · state word · **one number that matters** with its label (Food 9:12 PM · Ready · 3 · Late 6 min · Bill 6 min · No order 4 min · → Rs 10,000) · the holder's name ("You" / "Owais"). Free = solid white tile with a strong border and "4 seats" (not dashed). Merged party = **one wide tile** "F1 + F2". | QA D20, D29; heat view (Phase 3 #3) |
| DN-3 | Tile states | Late = red ring + "Late 6 min" (pulses in the app, static in frames). Ready = green fill. Paying = dashed blue + "→ Rs 10,000". Naan waiting = amber flag. Locked = padlock + "Owais ordering". A free table never carries a late chip. | QA D10 |
| DN-4 | Needs you | One list sorted by urgency: food ready → late → naan waiting → payment at the counter / change to take back → bill asked (age amber 6, red 10, as the desk) → void / comp waiting → to clean. One row per seating (merged once). Rows carry the action (Serve, Send naan). Empty state "All your tables are fine". Kiosk = "Floor now", every order taker, plus approvals for the manager. | QA D9, D20, D22, D23 |
| DN-5 | Density | Toggle; Rush mode turns it on. Rush frame: 40 tables, 12 seated, 5 late, 3 bills on one screen (landscape) / scrolls one floor (portrait). | Brief rush state |
| DN-6 | Seat (SeatParty) | Tap a free table → guests 1–12 → **Start order · 6 guests** / Seat now, order later / Use F5 instead (when the party is bigger than the seats). **Nothing is booked until the first Send or Seat now**; leaving keeps the table free. | QA D2 ghost tables |
| DN-7 | Order screen (OrderNew, OrderCart) | Table in the bar and the cart head; Back. "Type item — e.g. 4n" search; Half / Full on the karahi tile; wait chips; "Most ordered at dinner · Ground". Cart groups **Now · from the counter** / **Food together 8:27 PM** / **After karahi**; ×2 ×4 ×6 ×8 chips on the open line; companion "Full karahi usually: 6 naan"; **one** plain question "Drinks first?"; **Food together at 8:27 PM · tell the table** with the reason; **Send to G5**. | QA D7, D21, D31; Phase 3 #4, #7 |
| DN-8 | Naan in waves — manual (OrderNaanAfter, SheetNaan) | "After karahi" on a line moves it into **its own held round** (02b S6b `SubmitOrder { hold: true }`, sent after the karahi round; ⚠️ Changed 3 Dec); the sheet shows it as "2nd order" with the chip **"Held · after karahi"** and **Send naan** (= `SendHeldOrder`); a Paid bill fires it ("PAID"); Needs you says "Karahi lands 9:12 · send naan now?" when the karahi is ~3 min away. Auto-firing is later (03a). | Phase 3 #8 |
| DN-9 | Leave guard (LeaveGuard) | Any exit with an unsent cart: **Keep it for G5** (primary) / Stay here / Throw it away. "The table isn't booked until you send." The kept cart shows on the tile (amber dot) and in Held. | 02b-TK leave guard; QA D3 |
| DN-10 | Send refused (OrderRefused) | Table moved or given away while ordering → the hub refuses, the dialog names who and when, the cart is kept: **Keep as held**; "Send it to Owais" only with `take-order-anywhere` (⚠️ Changed 3 Dec, owner ruling). Never sent to a table you didn't see. | QA D3 (bug fix) |
| DN-11 | Table sheet (SheetCooking, SheetLate, SheetLocked, SheetApproval, SheetOffline) | Header: big code, "Table G1 · Ground", guests · holder · seated time. Promise card on top (Food together 9:12 PM · in 8 min / Late — was due 8:58, kitchen now says 9:10). Orders as "1st order 8:41 PM · Bilal" with a stage per line (Cooking · Ready · Served · by Owais · Void waiting · After karahi). "Bill so far" = the bill view's total (05 DB-41: a waiting void keeps its price) so the sheet and the desk always match. | QA D15, D21, D38 |
| DN-12 | Serve (SheetReady, WaiterReady) | Food ready → **Served all 3 to G2** (one tap, names the table) on the sheet, the Needs you row, or the waiter's phone; the line records who served it. | QA D8; Phase 3 #5 |
| DN-13 | Quick add (QuickAdd) | Add slot → this table's items (and what goes with them now) with ×1 ×2 ×4, Full menu, **Send to G1 · 2nd order**. | Phase 3 #6 |
| DN-14 | Bill (SheetBill) ⚠️ **approved D7** (desk lead 3 Dec; owner 5 Dec Option 1, 02a v1.1.15 DN-19c): one tap, held 5 s on the tablet with Undo, sent when the 5 s end (at once if the page hides, the sheet closes or the app navigates), nothing prints; frame redrawn with the Undo toast in U3 (GAPS DN-G20 done). | ⚠️ Changed 3 Dec (R7-4). Bill slot = one tap that **only asks**: nothing prints; the table enters the desk queue with its time ("the counter has it"). After the ask the slot reads **"asked · 6 min"** and sends nothing again. A separate **Print check bill** button prints at the counter / floor bill printer (05 `PrintCheckBill`). The sheet shows **cash and card totals side by side** and **Pay at the counter**. A new order after the ask keeps the table in the queue (GAPS DN-G5). | 05 D-1, D-4; R7-4; QA D14, D25, D1-6, D1-14, D1-40 |
| DN-15 | **POST-PILOT.** Guest is paying (CollectCash, CollectCard, CollectSplit) | Method first, each with its own total (cash Rs 6,624 / card Rs 5,996 / Split). Cash: Guest gave = Exact / 7,000 / 10,000 / Other → **Taking Rs 10,000 cash to the counter**. Card: "Say Rs 5,996 — card total. Take the card to a counter machine". Split: 2–6 or by items, a method per person, amounts from the hub. The tablet books **no money**. | O-2; 05 D-4, D-8 |
| DN-16 | **POST-PILOT.** Desk side (DeskCarry) | The desk row reads "Bilal bringing Rs 10,000 cash", the bill opens with Cash picked and Customer gave = 10,000; the cashier taps Paid. Nothing pays by itself. | O-2 |
| DN-17 | **POST-PILOT.** Change back (ChangeBack) | After Paid, the tablet shows **Take back Rs 3,376 to the table** in notes (from the hub's `change_minor`) and "Change given to G4". | 05 D-6 (change huge) |
| DN-18 | More (SheetMore), Move / Join (MovePick, JoinPick), Give (GiveTable) | Own sheet with plain names; off rows say why. Pickers **grouped by floor**, seats shown, too-small tables off; **Join same floor only**. "Force move" → **Give the table to…** (who's working, why, the cart is kept). Cancel = own table only, red, a manager approves. | QA D4, D24, D32 |
| DN-19 | Clean (CleanWarn) — **TO REDRAW in U3** | ⚠️ Changed 3 Dec (owner ruling, D1-2 / D1-8): "N items still in the kitchen" + a manager approves on their own device; the packed / cancel choices are dropped; redraw with the fix lane's wording. Was: Clean warns when the party has unserved food and asks what happened (packed / cancel with a manager); the kitchen ticket names the party. | QA D1 (bug fix) |
| DN-20 | Offline (FloorOffline, SheetOffline) | Floor and sheet say "as of 9:02". Send / Bill / Serve queue **pinned to that seating**; money, moves and cleaning are off. A queued order shows dashed "Waiting to send"; a dropped one is shown, never silent. | QA D5, D33 |
| DN-21 | Approvals (SheetApproval) | Void / comp / discount wait for the manager's **own phone**; the sheet shows "Waiting for Imran", Take back, and the taker keeps working; the table returns to Needs you on the answer. | 05 D-16; 05a §3.3a |
| DN-22 | Waiter phone (WaiterReady, WaiterEmpty) | "Food ready" for my floors: table, dishes, whose table; **I served G2 · 3 dishes**. | Phase 3 #5 |

## 4. States drawn

| Screen | empty | normal | rush | offline | error | locked | waiting | Urdu |
|---|---|---|---|---|---|---|---|---|
| Floor | FloorEmpty P/L | Floor P/L, FloorKiosk | FloorRush P/L | FloorOffline P/L | (CleanWarn) | (tile "Owais ordering" in FloorRush) | (Needs you rows) | Floor P/L |
| Seat | — | SeatParty P/L | — | — | (too-big party warning) | — | — | (strings) |
| Order | (empty cart = 02b-TK) | OrderNew P/L, OrderCart P, OrderNaanAfter P/L, LeaveGuard P/L | — | (SheetOffline queue) | OrderRefused L | (LockBanner as built) | — | OrderNew P |
| Table sheet | — | SheetCooking P/L, SheetLate P/L, SheetNaan P/L | (Needs you) | SheetOffline P/L | CleanWarn P/L | SheetLocked P/L | SheetApproval P/L | SheetCooking P/L |
| Serve | WaiterEmpty | SheetReady P/L, WaiterReady | — | (queued) | — | — | — | WaiterReady |
| Quick add | — | QuickAdd P/L | — | — | — | — | — | — |
| Bill / pay | — | SheetBill P/L · post-pilot: CollectCash P/L, CollectCard L, CollectSplit P, ChangeBack P/L, DeskCarry | — | (money off) | — | — | post-pilot: (going to the counter) | post-pilot: CollectCash P |
| Party | — | SheetMore P/L, MovePick P/L, JoinPick P/L, GiveTable P/L | — | (off offline) | (too small / other floor off) | — | — | — |
| Rotation | — | RotateCart, RotateSheet, RotatePay | — | — | — | — | — | — |

The states in brackets are shown inside another frame. The rest of the matrix reuses as-built behaviour, because these frames don't change it:
- the 02a lock banner, Take over and Hand over cards;
- the 02b empty cart and Send dialog.

## 5. Strings

274 keys, all with en + ur, in `strings-table.md` (generated from the frames). New namespaces:

`ctx.* st.* t.* z.* f.* ny.* seat.* m.* c.* l.* err.* sh.* p.* rd.* stg.* sl.* sv.* lt.* nn.* qa.* pm.* bl.* cl.* cl2.* sp.* cb.* dk.* lk.* ap.* mo.* mv.* jn.* gv.* of.* ph.* ban.*`

Reused `shell.*` keys keep the 02b-TK / 05-DESK text. Item and category names stay English on screen until the menu has Urdu names (owner data). Urdu I'm unsure of → `urdu-todo.md`.

## 6. Settings (product defaults; any restaurant)

| Setting | Default | Where |
|---|---|---|
| Dine-in payment | pilot: pay at the counter (no setting). Post-pilot: `collect_and_carry` · or `pay_at_table` (05 D-17) | branch, 05 (GAPS DN-G6, post-pilot) |
| Food ready comes from | pilot: always the Pass (`pass_ready`), no setting (owner ruling 3 Dec). Post-pilot: setting `pass_ready` · or `station_done` | 03b (DN-G4) |
| Ready alert reaches | the holder's tablet + the waiter team's staff app; pager when 01e exists | branch, 01d |
| Order-taker tablet profile | screens = Dine in only | 05a device profile default (DN-G1) |
| Bill printer for a tablet | pilot: the zone / floor bill printer (Print check bill only; an ask never prints). Post-pilot: its Bluetooth printer (DN-G9) | 03c routes; post-pilot 05b |
| Density | auto in Rush mode | client |
| Table QR ordering | **on hold** | — |

## 7. Suggestions (owner 30 Nov: designed later, not built now)

Each one stays in the brief with its Phase 3 numbers:
- Join tables before seating ("Seat together · 9 guests").
- Give all of a waiter's tables at shift end (bulk).
- A waiting-to-order alarm with amber / red thresholds and escalation to the floor manager (the tile shows the plain minutes only).
- The full clean flow (To clean by floor). The unserved-food warning is kept as a bug fix.
- Lock instead of sign-out on the order taker's own tablet (QA D18 stays open).
- Buttons in fixed places as a written app-wide rule. These frames already draw fixed slots; the rule itself is the suggestion.
- A short "sent" toast instead of the Send dialog. The as-built dialog stays and is not redrawn.
- Send back and note chips in 2 taps. The as-built Fix / Remake stays.
- A floor-manager phone view.
- Plus the later items: turn-time prediction, "sell these first", the paperless bill on the tablet, the automatic naan waves, QR ordering.

## 8. Open items

- **Bluetooth printers:** post-pilot (3 Dec). Model, pairing and paper; a one-day spike when it comes back (DN-G9).
- **Change and floats:** post-pilot with collect and carry; the change comes from the cashier's drawer, so takers carry no float.
- **Service charge on dine-in** stays the cashier's one-tap row (05 R2-2). The tablet shows the bill as the hub has it. QA F15 (removed after the check bill printed) still needs your ruling.
- **Desk QA blockers** must be fixed before collect and carry (post-pilot) is useful: F1 (card machine id), F2 (paisa), F34 (mixed payment).
- **Floor-wide late, ready count and promise per table** need the `table-map` read (DN-G3), after the fix lane's late rules (D1-5) and `food_pending` / `unserved_count`.
- **Open conflicts** with specs and rulings: `DELTA.md` §5 (CleanWarn vs D1-2, "Held" wording, two-round Send).
- **Portrait was not tested by the Chrome QA.** Rerun the QA prompt in portrait after the build (un-maximise the window, 67 % zoom).
- **Urdu frame nits to fix at build:** "×6" wraps in "Seekh kabab ×6", and "15 آئٹم" needs a bidi isolate (see `urdu-todo.md`).
