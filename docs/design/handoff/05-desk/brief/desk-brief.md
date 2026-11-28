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
| 21 | **Rider settlement** — delivery orders with a rider; rider's open orders listed, one cash total, settle all, short / over shown | Cashier, J13 | 6 orders: ≈40 taps → ≈3 | Backend **L**: delivery order type + address + rider (02b), delivery charge (05 B8 covers it), batch settle (client loops AddPayment + CloseSplit per bill) | L | **LATER** (owner 29 Nov: delivery not specced; out of the pilot) |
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

## Phase 3b — owner's ideas (29 Nov 2026), merged and re-ranked

Each owner idea (O1–O21) against the Phase 3 list (ranks 1–24). "Same as" = already in the design; the owner's version adds the detail noted. Seconds are kiosk estimates for one bill; rupees are estimates, not measured. Specs are the latest on `module-02b-tk` (05 v1.0.39, 05a v1.0.8, 01d v1.3.10, 03c).

| # | Idea | Helps | Gain | Risk | UI-only / backend (spec) | Effort | When |
|---|---|---|---|---|---|---|---|
| O1 | **Scan-to-open**: bill QR on token slip and check bill; USB scanner types into the always-focused search → bill opens | Cashier | lookup 3–5 s → under 1 s; 0 taps | scanner "typing" into the wrong field → the client treats a fast prefixed burst (`~B…⏎`) as a scan wherever focus is; 2D scanner needed (1D can't read QR); slip +10 mm | client + 03c (bill QR block on check bill / token slip, payload = bill id) + 05 §6.3 doc fields | S–M | **Pilot** |
| O2 | **Bill-request queue**: waiter taps Bill → top of the desk queue with a timer, totals pre-checked, check bill pre-printed | Cashier, waiter | the queue is ordered by who waits; no surprises at Paid | none new | same as ranks 2 + 16: `RequestBill` exists and already prints the check bill (B17); needs `asked_at` + block reasons on the row (GAPS G-1, G-2, 05 §6.2) | S–M | **Pilot** |
| O3 | **Change in notes** + "check the 5,000 note" hint on big notes | Cashier | fewer wrong-change and fake-note losses | none | same as rank 9 + the hint when a 5,000 is given | S | **Pilot** |
| O4 | **Numpad-only cash mode** | Cashier | a bill in ~4 keys, no mouse | must still pick cash or card first (cash and card totals differ): numpad `/` = cash, `*` = card, digits = given, `Enter` = Paid | same as rank 4, numpad keys added | S | **Pilot** |
| O5 | **Done opens the next waiting bill** | Cashier | −1 tap and no re-scan per bill | must not open while change is due | same as D-6 (Enter when change is due, 3 s otherwise) | — | **Pilot** (in design) |
| O6 | **Customer display: big static QR + exact amount**, "Scan karein · Rs 2,760", then "Shukriya ✓" | Customer, cashier | no card-machine queue for wallet payers | cashier confirms money that never arrived → only safe with O7; the static-QR ruling is **not recorded in the repo yet** (05c / OR-3 parks Raast) | backend: payment mode kind `digital_manual` with the owner's QR image (01a settings), display hint for a bill (05a §6.13, GAPS G-18), 05 §3.7 | M | **Pilot only with O7** and a written ruling |
| O7 | **Digital payments to verify**: every wallet / bank payment in a "to verify" list (reference + amount); manager ticks them at shift end; SMS auto-match later | Manager, owner | catches unpaid "paid" bills the same day | unverified items must carry over, never vanish | backend: `PaymentVerified` event + list query (05), shown on shift close and day-close checklist; SMS matching L, later | M | **Pilot with O6**; SMS later |
| O8 | **Card machine settlement check** | Manager, owner | catches wrong codes and card bills keyed as cash | a machine batch spans shifts → check it **once per day per machine at day close**, not per shift | backend: `card_settled_minor` per machine on day close (05 §3.13) + a checklist row | S–M | **Pilot** (day close) |
| O9 | **Table QR bill** on the customer's phone (read-only, no app) + static QRs | Customer, owner | paper; faster bill-asking | the hub is on the restaurant LAN — a public page needs a cloud relay, privacy and abuse limits | backend L: cloud read model + public route (00, 05, 05a) | L | Later |
| O10 | **"Receipt chahiye?"** default for small paid takeaway + printed-vs-saved counter | Owner | up to most of the receipt paper on small bills | PRA must accept a fiscal invoice not printed (QR on the display) | same as rank 19 / GAPS G-10 + counters from print jobs (03c) | M | **Owner + PRA call**; counter pilot |
| O11 | **Footer QR → Google review / WhatsApp** | Owner (marketing) | free reach on every bill | a second QR next to the PRA QR gets scanned by mistake; +12–15 mm on every receipt ≈ +8–10 % receipt paper | 03c footer QR block | S | Later — better on the check bill or token slip, not the fiscal receipt |
| O12 | **Blind count at shift close** | Owner | standard anti-theft | none | already spec (B23) and D-13 (note count) | — | **Pilot** (in design) |
| O13 | **Drawer limit → "Cash drop karein"** | Owner, cashier | less cash at risk; drop logged | must not reveal the expected amount (blind count) — the prompt says "drop now", not how much is in it | backend: limit setting + `over_drop_limit` flag on `GET /queries/shift` (05 §3.11) + safe-drop kind (GAPS G-12, 05 §3.12) | S–M | **Pilot** |
| O14 | **Discount presets by role** (cashier N % / Rs N alone), reason presets with daily caps, staff meals as a comp category with a per-person daily limit | Owner, cashier | most small discounts with no manager; caps stop drift | the 05a kiosk money downgrade must allow it | role limit = rank 20 / GAPS G-9 (01b, 05 §3.14, 05a §3.3a); reason caps + staff-meal comps = 02b comps + 01b | M (limit) / L (caps, meals) | Limit **pilot (owner rule)**; caps + meals later |
| O15 | **Suspicious-activity flags**: void / discount / reopen after the bill was printed, many reopens by one cashier, removed payments, large "cash given" | Owner | theft patterns visible without reading every row | false alarms; keep thresholds as settings | flags on the money trail (GAPS G-4: "after print" = event time > `check_printed_at`); push alerts = 01d info alerts | S (flags) / M (alerts) | Flags **pilot**; alerts later |
| O16 | **Owner live view on the phone** (cloud): takings by method, drawer expected per counter, money trail, open bills, cash differences | Owner | owner sees the day from anywhere | the hub is LAN-only; needs a cloud read model and sync | backend L (00 architecture, cloud, 05) | L | Later (pilot: Manager tools on a listed phone at the branch) |
| O17 | **Day-close summary to the owner** (in-app, WhatsApp later) | Owner | the day in one message | same cloud reach as O16 when the owner is off-site | 01d alert + cloud push | M | Later (pilot: the day report prints and shows in Closed days) |
| O18 | **Reprints marked "DUPLICATE #n"** with who and when | Owner | duplicate receipts can't be passed off as new sales | none | 03c reprint count per document + name on the slip; audit exists | S | **Pilot** |
| O19 | **Tips**: "Change rakh lo" → one tap records the tip, split by waiter / shift | Waiter, owner | drawer stops showing "extra"; tips fair | not revenue, not on the PRA invoice; payout must be recorded; a cashier tipping themselves | backend: `TipRecorded` (not a sale) + payout as petty cash out + report by person (05 §3.7, §3.11, §3.12) | M | **Owner call** (pilot if wanted) |
| O20 | **Regular customer by phone**: last visits and usual order | Cashier, owner | faster takeaway orders, warmer service | phone numbers are personal data; no loyalty yet | backend: phone index + query (02b) | M | Later |
| O21 | **Split by seat**: waiter tags items to seats on the tablet → one-tap split at the desk | Waiter, cashier | "mera kitna?" in one tap | changes how waiters take orders (training) | backend: seat on order lines (02b) + split by seat (05 §3.8) | M–L | Later |

### Merged ranking — what a single cashier at 2 PM with 8 bills waiting feels first

1. **One pay panel** with live change, notes breakdown and big-note hint (rank 1 + O3).
2. **Numpad / keyboard cash mode** and **done → next waiting bill** (rank 4 + O4 + O5).
3. **Bill-request queue** with timers and pre-check (rank 2 + 16 + O2).
4. **Scan-to-open** (O1) and **type-to-find** (rank 3).
5. **Approvals that don't stop the queue** (rank 7).
6. **Card machine lane + code check** (ranks 14, 15).
7. **One-tap split** (rank 8).
8. **Shift and day always visible** (rank 6).
9. **Paid today + reprint marked DUPLICATE #n** (rank 5 + O18).
10. **Redesigned slips** (owner scope, 29 Nov) — shorter paper, readable at a glance.

Owner-control items in the same pilot (felt by the owner, not slowing the cashier): blind note-count close (rank 10 = O12), money trail with suspicious-activity flags (rank 11 + O15), day-close checklist with the card settlement check (rank 12 + O8), drawer limit → cash drop (O13).

Pilot only with an owner ruling: static QR on the customer display **with** the to-verify list (O6 + O7, as a pair), cashier discount limit (O14 / rank 20), tips (O19), receipt-on-ask (O10 / rank 19, also needs PRA).

Later: table QR bill (O9), owner live view and day-close push from the cloud (O16, O17), footer marketing QR (O11), regular customer (O20), split by seat (O21), discount caps and staff meals (rest of O14), SMS auto-match (rest of O7), delivery (rank 21) until its spec exists.

## Owner answers — 29 Nov 2026 (binding for this design)

| # | Ruling | Effect on the design |
|---|---|---|
| OA-1 | **Static QR: YES for the pilot, only together with the to-verify list (O7).** Every Easypaisa / JazzCash / bank / Raast payment taken on a static QR lands in **To verify** with reference + amount; a manager ticks it off at shift end. Replaces the "Raast parked" rule (02b-TK OR-3, 05c §13) **for manual static-QR payments only**; Paymob SoftPOS and integrated Raast stay parked. | Third pay method **QR / wallet** on the desk; the customer display shows the owner's static QR + exact amount; Paid puts the payment in To verify; shift close and day close show what is still unverified. GAPS G-20 – G-23. |
| OA-2 | **Card settlement check: once a day per machine, at day close.** | A day-close checklist row: "Card machine settlement" — type the machine's total, the difference is shown and logged. GAPS G-24. |
| OA-3 | **Numpad mode asks cash or card first** (`/` = cash, `*` = card). | Keys on the desk; legend updated. |
| OA-4 | **No marketing QR on the fiscal receipt**; later on the check bill or token slip. | Slips: the receipt's only QR is PRA's. Later item. |
| OA-5 | **Owner live view / day-close summary to the phone: later (cloud).** Pilot = Manager tools on the owner's listed phone + the printed day report. | No new frame; O16 / O17 stay later. |
| OA-6 | **Tips: NO** — not wanted at all. | O19 dropped. |
| OA-7 | **Cashier discount limit: ZERO** — every discount needs a manager. Reason presets stay; no cashier allowance. | Round-off stays as a one-tap preset, but it goes to a manager like any discount. GAPS G-9 closed as "not needed". |
| OA-8 | **"Receipt chahiye?": NO for now** — every bill prints in the pilot; paperless later once PRA's rule is confirmed. | Receipt prints on every Paid. O10 / rank 19 later. |
| OA-9 | **Pilot set approved**: merged ranks 1–10 + owner control (blind note-count close, money trail with suspicious-activity flags, day-close checklist with card settlement, cash-drop prompt). | Phase 4 continues with these. |
