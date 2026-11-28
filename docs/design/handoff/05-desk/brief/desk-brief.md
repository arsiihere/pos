# Cash desk — brief (Phases 2–3, 28 Nov 2026)

Phase 1 is `../FEATURES-AUDIT.md`. This file maps the real work at the desk (Phase 2) and proposes features (Phase 3). Nothing here is designed yet; the owner picks the feature set first.

## Phase 2 — the jobs

Arif Chatkhara, Lake City: 1,500–2,000 orders a day, one card machine, staff fast but light on English. The worst minute is ~22:00: the dinner tables all want the bill at the same moment.

| # | Job (what really happens) | Who | What the cashier needs right then | What goes wrong today |
|---|---|---|---|---|
| J1 | **Bill-time queue**: 6–10 tables ask at once; order takers come with "T4 ka bill", "T9 ka bill" | Cashier | One list, oldest-waiting first, the amount and the type on each row, next bill one tap away | List sorted newest check bill first; back to the list after every bill; no "asked at" time |
| J2 | **Order taker brings cash from the table** (bill folder + notes) | Order taker → cashier | Find the table fast, enter what was handed over, **change shown big**, so the runner takes back the right change | Change shows only after Add; no record of who carried the cash |
| J3 | **Customer at the counter: "table 7 ka bill"** | Cashier | Type 7 → there | Eyes on a list |
| J4 | **Friends split**: equal ("teen hisse"), or "main karahi ka dunga", one pays cash, one card | Cashier | Equal split in one tap, then each person in turn: cash or card, paid, next | ≈19 taps; the middle split's change in a toast |
| J5 | **"Thora discount kar do"** — mostly rounding down (3,640 → 3,600), sometimes a regular | Cashier, manager | A quick, honest round-off; a real discount goes to the manager without stopping the queue | Every discount is a manager request; the bill is stuck while waiting |
| J6 | **A regular wants credit / to pay next time** | Cashier, owner | A clear "no, ask the manager" path, or a recorded credit | Khata is out of scope (05 §1.3); only staff advances exist |
| J7 | **Change counting**: Rs 3,640 paid with a 5,000 note; the drawer is short of 100s | Cashier | Change in notes ("1×1000, 1×500, 1×100… "), and "ask for 40 more → give 1,400" | Change only as a number, only after Add |
| J8 | **Card machine busy**: one machine, the waiter walks it to a table | Cashier | Know which bill the machine is on, keep taking cash for others, finish the card bill when the slip comes back | No state; the card bill sits half-done on screen |
| J9 | **Wrong card reference typed** | Cashier | See the reference before closing; fix it in one step | Remove payment (+reason, maybe a manager) then add again |
| J10 | **Bill reopened after payment** (wrong item, customer back) | Cashier + manager | Find the paid bill, see what was paid, take more or give back | Paid bills can't be found once you leave them |
| J11 | **Item returned on a closed bill** | Cashier + manager | One "return item" flow: pick the line, reason, refund amount, done | Reopen → void (approval) → pay out → close, across 3 screens, 2 approvals |
| J12 | **Parking runner collects cash from a car** | Runner → cashier | Find by plate, take cash, change back to the car | Same as J2; plate search missing |
| J13 | **Delivery rider back with cash for 6 orders** | Rider → cashier | All his open orders in one list, one cash total, settle all at once, short/over shown | Delivery doesn't exist (no order type, no spec) |
| J14 | **Shift handover mid-rush** | Two cashiers | Hand over in under a minute; the queue keeps moving | Handover count buried in My shift |
| J15 | **Petty cash for ice / safe drop** | Cashier | Open drawer, record "ice Rs 400", back to bills; take excess cash to the safe | No no-sale button; petty only inside My shift; no "safe drop" kind |
| J16 | **Day close at midnight**, 3 tables still eating, one shift open | Manager | Everything that blocks, at once, each with its fix | Blockers shown one at a time; Close day sits under Reports |
| J17 | **Owner, next morning: who discounted what?** | Owner | Every discount / comp / void / reopen / removed payment / cash difference: bill, amount, reason, asked by, approved by, device, time | Staff-id totals on the Z only; audit log on listed devices only |
| J18 | **Start of day**: open day, open shift, count float | Cashier, manager | One prompt on the desk itself | Banners only on Takeaway; the desk lets you start with no shift |
| J19 | **Receipt paper** (~Rs 50k / month / branch) | Owner | Print only when the customer wants it; bill on screen otherwise | Every close prints |
| J20 | **Hub offline at bill time** | Cashier | Know at once that payments can't be taken; what to do with the customer | Money is never queued (B12) — correct — but the desk must say so loudly |

## Phase 3 — features

Taps and seconds are for the kiosk at 1920 × 1080. "UI-only" = the client alone, on what the hub gives today.

| Rank | Feature | Helps | Better by | UI-only / backend (spec) | Effort | When |
|---|---|---|---|---|---|---|
| 1 | **One pay panel on the desk** — the takeaway pay panel brought to every bill: "Cash or card?" first → that total huge → Exact + 3 smart notes → change **live while typing** (hub confirms on the receipt) → one **Paid · print** (AddPayment + CloseSplit) → next bill opens by itself | Cashier, J1–J3 | Dine-in cash **7 → 3 taps**, 3 → 0 screen changes, ≈20 s → ≈8 s | UI-only (reverses design Q-3 "change after Add"; TK already does it) | S–M | Pilot |
| 2 | **Bill queue always on screen** — left rail: every bill to pay (dine-in, takeaway, parking, later delivery), **sorted by longest waiting to pay**, type colour + icon, amount, age, badges (asked, partly paid, waiting for manager, on card machine); dense **rush layout** from 15 bills | Cashier, J1 | No list ↔ bill round trip; the next bill is always the top row | Mostly UI; needs `bill_requested_at` (or "asked at") on `OpenBillRow` + a sort key (05 §6.2) | S–M | Pilot |
| 3 | **Type to find** — one box, always focused: `7` → T7, token 57, plate `LEA…`; bill / invoice number on paid bills | Cashier, J3, J12 | 0 scanning; 1 key + Enter | UI-only for open bills; paid bills need #5 | S | Pilot |
| 4 | **Keyboard cash mode** — `7` Enter (bill) · `C`/`K` (cash / card) · type notes given · Enter = Paid + print · focus back to search | Cashier with keyboard | A bill in ≈4 keystrokes + the amount | UI-only | S | Pilot |
| 5 | **Paid today** — second tab of the rail: closed bills today, newest first, searchable; from a row: reprint, show, reopen, return item | Cashier, manager, J10, J11 | Reprint 1 tap (impossible today) | Backend: new `GET /queries/closed-bills?business_date&q&cursor` with invoice ids (05 §6, new) | M | Pilot |
| 6 | **Shift and day always visible** — top-bar chip on every route ("Shift since 12:45 · drawer"), and on the desk itself: no day / no shift → the desk becomes the opening card (float + open) instead of failing at Paid | Cashier, J18 | Start of day 1 screen; no `SHIFT_NOT_OPEN` surprises | UI-only | S | Pilot |
| 7 | **Approvals that don't stop the queue** — the request rides on the bill, the bill drops into a "Waiting for manager" group, the cashier takes the next customer; approval → the bill jumps back to the top with a sound. Manager card: bill, amount, reason, who asked, one Approve + PIN. Fix the inbox (action, badge) | Cashier, manager, J5 | 0 idle time per approval (today the bill and often the cashier wait) | UI-only (+ 01d inbox fixes) | S–M | Pilot |
| 8 | **Split in one tap** — chips 2 · 3 · 4 · 5 "equal", "by items"; then person cards in turn (Person 1 cash · Person 2 card · …) with a running "paid / left" | Cashier, J4 | 3-way mixed **≈19 → ≈9 taps** | UI-only | S | Pilot |
| 9 | **Change in notes** — "Give 1,360: 1×1000 · 3×100 · 1×50 · 1×10" + "Ask for Rs 40 → give 1,400" when the change is awkward | Cashier, J7 | Fewer counting mistakes at the window | UI-only | S | Pilot |
| 10 | **Guided shift close** — count by note (5000 · 1000 · 500 · 100 · 50 · 20 · 10 · coins), total adds up; blind until "Count done"; then the difference with a **required reason above the threshold**; same pad for handover | Cashier, manager, J14 | No adding on a calculator; the reason always there for the owner | UI-only (notes are summed into `counted_minor`; storing the notes = 05 `CountShift` field, later) | S | Pilot |
| 11 | **Money trail for the owner** — every discount, comp, void, reopen, removed payment, service charge removed, cash difference, petty cash: bill, amount, reason, asked by, approved by, from which device, time; filter by person / kind | Owner, J17 | From impossible to one screen | Backend: `GET /queries/money-trail` over the audit log + device id (04 / 05; listed devices only) | M | Pilot |
| 12 | **Day close checklist** — every blocker at once (pending voids, open shifts, cash differences waiting, unbilled orders with table and age), each with its fix button; Close day turns on only when all are green; separated from Reports, red zone | Manager, J16 | No guess-and-retry; one screen | Backend: a preflight query listing all guards (01a + 04 + 05) — the guard order stays for the real close | M | Pilot |
| 13 | **Takings strip** — always on the desk: card today, bills paid, due on open bills, my shift since. Cash total **hidden** (blind count, B23) | Cashier, manager | Glance answers "kitna card hua?" | UI-only (card + counts + due) | S | Pilot |
| 13b | **…with drawer expected** (cash in drawer right now) | Cashier | Catches mistakes early | **Owner rule change: B23 blind count** (05 §3.11) | S | Owner call |
| 14 | **Card machine lane** — picking Card puts the bill "On the card machine" (timer, one machine = one bill); a second card bill says "Machine with T5 · 1:20"; when the slip comes back, type the approval code → Paid | Cashier, J8 | Cash queue keeps moving while the machine walks | UI-only for one desk; a hub field if two desks share one machine (05) | S (UI) / M | Pilot |
| 15 | **Reference check** — the reference shown large on Paid ("Card · ref 482913"), a length/digits rule per mode, "Fix reference" before close = remove + re-add in one sheet | Cashier, J9 | Wrong ref fixed in 2 taps instead of 5 + reason | UI-only; a rule per mode = 01a payment-mode field; fixing after close = new 05 command (later) | S | Pilot |
| 16 | **Bill ready check** — when the check bill prints, the row shows "Ready" or what will block close (pending void, weight, buyer ID, fiscal down) before the customer arrives | Cashier | No surprises at Paid | Backend: block reasons on `OpenBillRow` (05 §6.2) | M | Pilot (if cheap) |
| 17 | **Desk tools** — Open drawer (no sale, reason), Petty cash out (ice, 2 taps), Handover; in a small dock, not in My shift | Cashier, J14, J15 | Ice: ≈8 → 3 taps | UI-only (`OpenCashDrawer` and petty exist) | S | Pilot |
| 17b | **Safe drop** (excess cash to the safe, not an expense) | Manager | Clean petty reports | Backend: new kind (05 §3.12) | S | Later |
| 18 | **Customer display at the desk** — total, cash given, change, "Thank you"; later the QR | Customer, cashier | Fewer "change ghalat hai" arguments | UI-only (02b-TK display exists) | S | Pilot |
| 19 | **Receipt only when asked** — Paid closes without paper; a big "Print receipt" stays on the next screen for 30 s and in Paid today; the check bill shown on the customer display instead of paper | Owner, J19 | Up to most of Rs 50k / month | Backend: setting `receipt_print: always / ask` (05 §3.16, 03c); **PRA must allow it** (fiscal invoice to the customer) | M | Owner call |
| 20 | **Round-off discount chip** — "3,640 → 3,600" one tap, applied at once up to the cashier's limit; above it → manager | Cashier, owner, J5 | Most "thora discount" in 1 tap, still on the money trail | Backend: per-role auto limit (01b grant + 05 discount) **and** a 05a exception (today any money action on the shared kiosk downgrades to "confirm on your phone") | M | Owner call |
| 21 | **Rider settlement** — delivery orders with a rider; rider's open orders listed, one cash total, settle all, short / over shown | Cashier, J13 | 6 orders: ≈40 taps → ≈3 | Backend **L**: delivery order type + address + rider (02b), delivery charge (05 B8 covers it), batch settle (client loops AddPayment + CloseSplit per bill) | L | Pilot only if delivery is truly in the pilot |
| 22 | **Return item wizard** on a paid bill — pick lines, reason, refund amount, done | Cashier, manager, J11 | 3 screens + 2 approvals → 1 flow, 1 approval | UI orchestration of Reopen + Void + pay out + Close; **one approval** needs a combined 01d request (05 + 04) | M | Later |
| 23 | "Collected by" — the runner who brought the cash, on the payment | Owner, J2, J12 | Shortages traceable to a person | Backend: payment field (05 §6.9) | S | Later |
| 24 | Table QR bill (customer sees the bill on their phone) | Customer, owner | Paper | Backend L (public route like R5 + fiscal QR) | L | Later |
| — | Hub offline state: the desk turns read-only with a loud banner ("Can't take money — hub is off. Note token + amount on paper") | Everyone, J20 | No half-taken payments | UI-only (state, not a feature) | S | Pilot (state) |

### Not design, but blocks the pilot
- **PRA eIMS adapter** is not built (only `none` is registered). The fiscal number and QR can't print on 28 Feb without it.
- **Delivery** has no spec at all.

### Product defaults (the desk is designed for any restaurant, not one)

Where restaurants differ, the design handles every case and a setting picks the behaviour. Nothing is tuned to one site.

| Varies by restaurant | Design covers | Setting / default |
|---|---|---|
| Who brings the money for dine-in | Customer at the counter, runner carrying cash to the desk, and paying at the table on a tablet (role holds `take-payment` with `own_tables`) | No setting; all three paths are drawn (kiosk + tablet frames) |
| Number of desks and card machines | 1…N desks; each card machine is a named lane | One desk: client-only. Several desks sharing machines: hub field (GAP) |
| Discount a cashier may give alone | Round-off chip always shown; applied at once within the role's limit, otherwise a manager request | Per-role limit, **default 0** (as today: every discount asks); needs the 05a exception (GAP) |
| Delivery | Delivery bills in the same queue + rider settlement (any subset of a rider's orders, per trip or end of shift) | Off until the delivery spec exists (GAP, L) |
| Receipt paper | Print on Paid, or "Print receipt" offered after Paid | Branch setting `always` / `ask`, **default `always`** (today's rule); `ask` only where the tax authority allows |
| Drawer expected on screen | Hidden (blind count) or shown | Branch setting, **default hidden** (B23); showing it is an owner rule change |

### Recommended pilot set
Ranks **1–10, 13, 14, 15, 17, 18** (all UI-only or a tiny `OpenBillRow` field) plus **5, 11, 12** (one new query each). Behind settings with today's defaults: **13b, 19, 20**. Delivery (**21**) designed now, built when its spec lands.
