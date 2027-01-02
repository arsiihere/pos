# 12 Delivery — Module Spec

## Changing an order: its type, a dish, pack (21 v0.5 §7) — v1.13

**v1.13 — READY (2027-01-02, with 21 v0.5 READY; "Order changes", step 2).** On v1.12. The rules and their reasons are in [21](21_Order_Type_Change_Spec_v0.5.md); where a row here and an older rule below differ, the row counts.

| Row | Change |
|---|---|
| CO-1 | **Delivery charge** (21 R-9): worked out again for every delivery that gets or loses dishes, by the rules of a new one; it never falls because dishes left; a price a manager typed and a charge given free stay. A dish order that stops being a delivery loses it (`ItemRemoved` with `cause: 'order_change'`). |
| CO-2 | A new delivery made by a change passes every check of a new one (area, blacklist, minimum). Its food is never held back for the money: the rider gets the bag after it. |
| CO-3 | A delivery left empty is `cancelled` with `moved_to_order_id`; its rider's assignment ends. An addition that moved away does not stop the dispatch of the rest. Nothing moves once the rider has it. |

> ⚠️ v1.6 (merge 2026-12-20, after #731): the cloud migrations of 13 / 12 are renumbered one up after lane-10's cloud `0033_owner_backup_age.sql` (07 v0.9.12 O-2), following the lead's hub ruling (lane-10 keeps its numbers, delivery moves up): `0034_customer_delivery_grants.sql`, `0035_rider_role.sql`, `0036_delivery_config.sql` (file contents unchanged). Earlier text that says cloud 0033 / 0034 / 0035 for these means 0034 / 0035 / 0036.

## Prices by order type (20 v0.4 §7) — v1.12

**v1.12 — READY (2027-01-02, with 20, approved by the owner the same day; "Order changes", step 1).** On v1.11. The rules and their reasons are in [20](20_Prices_By_Order_Type_Spec_v0.4.md); "⚠️ Changed by 20 v0.4" stands at each changed rule. With no type price set nothing of this is seen, sent or stored (20 P-1).

| Row | Change |
|---|---|
| TP-1 | **The delivery charge is not a menu price (CH-1, 20 P-10).** No percentage touches it. Its rules by amount ("free above …") look at the food total at **delivery** prices, which is what the customer sees. |


## v1.11 — The board's "to hand in" is the Cash desk's sum (12r v0.11 §4.3 row D-2)

**v1.11 — READY (2026-12-30, lead; QA finding R-02 of 12r).** On v1.10. One change: DR-2 `to_hand_in_minor` = Q2's `should_bring_minor` as the settle opens. Without door payments, "already paid" or extra cash, the sum is the same as in v1.10.

## v1.10 — Door payments at the settle (12r v0.9 §4.3 row D-1, the rest)

**v1.10 — READY (2026-12-29, with 12r, approved by the owner the same day; 12r phase 3).** On v1.9. The reasons are in [12r](12r_Rider_App_Spec_v0.9.md); markers "⚠️ Changed by 12r v0.9 (DP-n)" stand at each changed rule. With `door_card_enabled` off and no recorded door payment, nothing here changes what the counter sees or prints.

| Row | Change |
|---|---|
| DP-1, DP-2 | R-6, DB-1, S-12, Q2 `door_dues`: with the branch setting `door_card_enabled` (01a v2.25, default off) the active `card` modes are door modes too, under the same tests as wallets. Off → card is refused and never printed, as today. |
| DP-5, DP-9, DP-10, DP-11 | S-5, S-12, #8: the cashier ticks a **recorded** door payment, or types one by hand, which creates it; she enters the number and the amount she saw. New refusals `door_payment_changed`, `door_payment_low`; reasons `duplicate_reference`, `rider_said_cash`. |
| DP-7 | S-12: a mode or card setting switched off after the rider's tap does not stop the tick (05 v1.0.106 B-3). |
| DP-14 | **Check later:** an order whose payment is not in the account yet is left out of #8 and stays DELIVERED. Nothing new is stored. |
| DP-16 | S-3, S-4, S-9: extra cash may be named for an order, and counts once when that order is settled with him. |
| RC-7 | The settle shows what the rider said about the money; `RiderSettled` carries `said_order_ids`. |
| Events | `RiderSettled` gains the optional fields of 12r §6.3. Tables: 12r §5. |

#16 `RecordDoorPayment` and its picture are specified in 12r §3.7, §3.8, §6.2, §6.5; what happens to a payment afterwards (#17, #19, `VerifyPayment`) in 12r §3.7a, §6.4, and comes with 12r phase 4. Tests: 12r §10.1 R6 – R9, R8c, R8e, R10, R15, R17, R18.

## v1.9 — The rider marks his own deliveries; the bag is checked (12r v0.9 §4.3 row D-1, first part)

**v1.9 — READY (2026-12-29, with 12r, approved by the owner the same day; 12r phase 1).** On v1.8. The reasons are in [12r](12r_Rider_App_Spec_v0.9.md); markers "⚠️ Changed by 12r v0.9 (RC-n)" stand at each changed rule; everything else is v1.7 unchanged. **Not in this version: the door-payment part of row D-1** (R-6, DB-1, S-12, Q2 for DP-1, DP-2, DP-5; #8's new fields; S-3, S-4, S-9 with DP-16). It comes with 12r phase 3 (now v1.10 above), and until then S-12 holds as written.

| Row | Change |
|---|---|
| RC-1 | #3, #4: also the trip's own rider, with `deliver-orders`, on a `rider` device. `trip_id` is compared first, so a tap of an old trip gets D-2's `409`, not `403`. |
| RC-2 | #3, #4 are `queueable` with `queuedFloor: 'handler'` (00 v1.27 H-1): the time is the tap's, held to `[dispatched_at, now]`. |
| RC-3 | What the phone does with each answer (12r §3.6). No change on the hub. |
| RC-4 | #4 from a rider device: `blacklist` or `ask_blacklist` → `400`; the counter does that. |
| RC-5 | RiderSettle asks "Delivered or Came back?" for every OUT stop before the total. Came back → #4 from the desk, and the order is not in the settle. |
| RC-6 | `DeliveryDelivered`, `DeliveryCameBack` gain optional `by: 'rider' \| 'desk'`; audit 04 v1.0.15 U-1. |
| RC-7 | #3 gains optional `rider_said: 'cash' \| 'already_paid'`, from a rider device only; kept on the key until the next dispatch. Showing it at the settle, and its audit, come with 12r phase 3. |
| RC-8 | **The bag.** A Came back marked by a rider starts as "bag not checked"; #18 `ConfirmBag` answers it. Until then the rider's settle is refused (`bag_not_checked`) and the bill stays frozen, so the order cannot be cancelled. A re-send or RC-9 answers it by itself. A Came back from the desk is already checked. |
| RC-9 | **"It was delivered after all."** #3 from the desk with `after_came_back: true`: CAME_BACK → DELIVERED (paid → SETTLED) on the same trip. Narrows D-3; D-8 stands. |
| Q3 | `my-trips` is specified in 12r §6.6. |

Tables and columns: 12r §5. Tests: 12r §10.1 R1 – R4, R8d, R11, R15 (trips).

## A carried delivery keeps its date on the slip and at the rider's cash — v1.8.1

⚠️ Changed by v1.8.1 (31 Dec 2026, 08e's small round before the trial; bug fix, QA P9-57). On v1.8; v1.9 is the rider app's, on its own lane.

| Row | Change |
|---|---|
| SD-1 | A day closed and started again on the **same date** begins its D numbers again at D1 (02b v1.0.58, O12-QA22), so a carried D1 and a new D1 can be open together. The rider slip (at the dispatch and reprinted, #1 / #13) and `GET /queries/rider-cash` (Q2) now write the carried one's date too ("D1 2026-12-31"), by the rule the board has (R3-15) and the Pass (03b v1.0.54 TR-1): no date only for a delivery placed since the current day began. Was: compared by date alone, so both read "D1". No new field, no new statement. Tests: `manager-tools.int`, `rider-cash.int` |


## An amount in the read-back stays on one row — v1.8

⚠️ Changed by v1.8 (30 Dec 2026, branch `fix/small-after-02q`; bug fix, found by the QA of 02q, line B, as M-5). On v1.7.

| Row | Change |
|---|---|
| RB-1 | "Read it back" (v1.6 §8, R3-11 (3)): each amount and the door time, already a left-to-right piece of its own, never breaks over two rows. Was: in Urdu "Rs" could end one row and its number begin the next. Tests: client `DeliveryPanel.qa.test.tsx` |

## v1.7 — The delivery bill prints itself at dispatch (owner 2026-12-22)

**v1.7 — APPROVED (owner 2026-12-22, chat: "for delivery check bill it has to print the bill … lets start the work"; the delivery-bill design on the 05 Billing canvas, artboard SlipsNowKitchen slip 10).** On v1.6 (APPROVED). Everything below this section is v1.6 unchanged. Markers "⚠️ Changed by 12 v1.7 (row DB-1)". The image-mode look of that canvas is **not** in this version (text mode only; image mode, the logo and Urdu are later work, owner 2026-12-22).

| Row | Change |
|---|---|
| DB-1 | **The delivery bill (customer copy).** FB-D1 says the COD rider takes the check bill; until now the cashier had to print it by hand. Now `DispatchTrip` (#2) and `ReprintRiderSlip` (#13) print, for each **unpaid (COD)** key, right after its rider slip and on the same printer (R-6's bill printer of the calling device), a **Delivery bill**: 05's check bill of the key's bill (`checkBillOf` — the same lines, items, tax rows, rounding and totals as a check bill printed by hand) with a delivery block. The paper: the branch name block; the bar **`DELIVERY BILL - NOT A RECEIPT`** in place of `CHECK BILL - NOT A RECEIPT`; the type line `DELIVERY D12` with the time; then the customer's name and "by {promised time}", the address, `Landmark: …`, `Phone: …`, `Rider {first name} - bag {n} of {m}` (none before dispatch; a reprint before dispatch prints `NOT SENT YET`), and `NOTE: {order note}`; the lines; the totals; the method rows **only for the modes a rider may take at the door** (`doorModes`, R-6 / S-12: cash first and big, then each wallet with its tax — never card; ⚠️ Changed by 12r v0.9 (DP-1, DP-2): card too while `door_card_enabled` is on); `THEY GIVE Rs 2,000 - BRING CHANGE Rs 260` when DR-3's tender gives a change > 0; **no bill-code QR** (the code is for the counter); last line `Pay the rider. Receipt is made when you pay.` (FB-D1: the invoice is issued at settle). A reprint prints `** REPRINT **` on top. Free text prints its printable part, `NOTE IN URDU` once when one lost characters (03c PQ2-1, as the rider slip). A **paid** key gets no delivery bill (its receipt was printed at the desk). Job `kind_label` **`Delivery bill`**; no event, no `bill_print_jobs` row, no migration, no error code, no permission change. A key whose bill cannot be read as a check bill (`BILL_NOT_OPEN`) is skipped — printing never refuses the dispatch (R8, D3-M13). Statements: per unpaid key + the bill head (1–2) + `checkBillReads` (≤ 4) + the job (2), so ≤ 8 per COD key — measured 6 (a key bill with no split rows): test 32's pins become **#2 = 9 + 8n** (n = 1 / 3 / 10 → 17 / 33 / 89) and **#13 = 15**; a trip carries a handful of bags, so the per-key reads are accepted (R-6 already prints per key). Layout in `@pos/domain` `buildCheckBillDoc` with the additive input `delivery?: DocDeliveryBlock` (05 DB-17 unchanged when absent). Goldens `delivery-bill.80.txt`, `delivery-bill.58.txt`. Tests 82, 83. |

### v1.7 tests

| # | Test |
|---|---|
| 82 | (DB-1) delivery-bill golden 80 / 58: bar, D-token, name, by-time, address, landmark, phone, rider and bag, note, lines, tax, CASH big, wallet row, no card row, tender line, no QR, last line; passes the check-bill paper guard |
| 83 | (DB-1) DispatchTrip: one `Delivery bill` job per unpaid key after its rider slip on the same printer, with the address, phone, `NOT A RECEIPT`, the cash total and no card row; a paid key gets none; ReprintRiderSlip prints it again with `** REPRINT **` |

## v1.6 — Final with PRA / Final bill at settle (05 v1.0.101, owner 2026-12-20)

**v1.6 — APPROVED (owner 2026-12-20, with 05 v1.0.101: the five points "Final with PRA / Final bill").** On v1.5 (APPROVED). Everything below this section is v1.5 unchanged. Markers "⚠️ Changed by 12 v1.6 (row FB-D1)".

| Row | Change |
|---|---|
| FB-D1 | **COD:** the rider takes the **check bill** (03c), never an invoice; the invoice is issued at settle (S-4, owner Q3; this answers the practical half of 12-Q21: the till decides at settle). `SettleRider` (§6.1 #8) gains **`fiscalize?: boolean`**, passed to every key's inner close under 05 FB-1's rules (absent → each key's order-type default; `fiscalize: false` over a default of Final with PRA needs `close-bill-system-only`, else `403`; `fiscalize: true` where not available → `422 FISCAL_NOT_AVAILABLE`), checked in the pre-checks (S-5) before anything is written. One choice per settle. The RiderSettle screen (§8) shows the two buttons of 05 FB-8. The settlement slip lists, per key, "Sent to {AUTHORITY}" or "System only". Prepaid keys are closed at the desk with the desk's two buttons (unchanged path). Built with #8 (blocked on lane-10's `CloseSplit` change). Test 41b: #8 with `fiscalize: false` with and without the permission; the slip lines. |

| | |
|---|---|
| Module | 12 Delivery: own-rider delivery orders — intake on a Delivery screen, delivery areas and charge rules (the charge as a system line), kitchen as takeaway, trips with a rider and a change float, delivered / came back, rider cash settlement at the desk, rider-short ledger, blacklist; the separate offline rider app after the pilot |
| Version | **v1.5 APPROVED (owner 2026-12-20, design round answers 12-Q40 – Q44)** — design round (owner 2026-12-20, 12-Q40; delivery canvas `docs/design/handoff/12/`): rows DR-1 – DR-14 below (§4.3a), commands #12 – #14, Q1 widened, client contract rewritten from the canvas (§8), tests 61 – 78, tasks 11a / 11b; no rider app now (owner 2026-12-20: rider rows stay L, task 12, deferred); offline delivery flow dropped (12-Q40 (5)). Rows DR-15 (rider attendance, 12-Q43) and DR-16 (blacklist request from the came-back sheet, 12-Q41) added with the approval.** Was: **v1.4 APPROVED (owner ruling 12-Q35, 2026-12-19: no per-trip order limit — a rider takes as many deliveries as the dispatcher gives; the `max_orders_per_trip` setting is removed; a trip's `order_ids` keep the payload bound 30, the same as `SettleRider`, so one settle covers a trip; **owner ruling 12-Q37, 2026-12-19: every rider short (any amount > 0) is approved by a manager — no threshold; the `short_threshold_minor` setting is removed** (S-6, A-1, test 28)); **owner rulings 2026-12-20: 12-Q38 — the K-1 delivery routing warnings show only while the branch's delivery is enabled; 12-Q39 — #6 on a SETTLED or CANCELLED delivery → `DELIVERY_CHARGE_LOCKED`** (#6, K-1, tests 21, 48))** — on v1.3. v1.3: **v1.3 APPROVED (base sync, developer 2026-12-18)** — v1.2 (owner-approved 2026-12-08) carried to `module-02b-tk` @ `8836171` with the cash-desk lead's answers of 18 Dec (`docs/OPEN-QUESTIONS.md` "12/13 lanes — lead answers 2026-12-18") and the owner rulings of 10 / 17 Dec. **No behaviour change to an approved rule except** the kitchen Paid / Not paid marker (owner 10 Dec, new row P-2) and PRA after the pilot (12-Q35 restated). Fix maps §12.4 – §12.14 |
| Inherits | Shared Standards from **Foundation v1.18** §6 (as on `origin/module-02b-tk` @ `48e6769`, merged into this lane) |
| Depends on | **Foundation v1.20** (v1.19 / v1.20 change only a hub→cloud route, `PAYLOAD_TOO_LARGE` and cloud hosting — none of the §6 rules this spec uses, so the 12-Q30 condition holds); 00 HPA v1.22; 01a v2.20; 01b v1.19; 01d v1.3.42; 02b v1.0.67; 03a v1.2.24; 03b v1.0.48; 03c v1.0.37; 04 v1.0.11; **05 v1.0.96**; 05a v1.0.14; **13 Customers v1.0**. **Versions these rows take** (lead, 18 Dec; re-checked at merge): 05 v1.0.98 · 02b v1.0.68 · 01d v1.3.43 · 03b v1.0.49 · 03c v1.0.39 · 05a v1.0.15 · 01a v2.21 · 01b v1.20 · 04 v1.0.12 · 03a v1.2.26 · Foundation v1.22 (error codes; owner approval) |
| Stories | `docs/stories/12-delivery-g0.md` D0–D10; `docs/stories/12-g1-decisions.md` G1-1 – G1-20; owner answers runs 1–3 (§12.2) |
| Number | `12` proposed; lead to confirm. Other specs' numbers = next free at merge |
| **Build gate** | Every 05 money row (BL-1 – BL-6) waits until **the cash-desk lead declares 05 stable (desk QA closed) at a named 05 version**. The earlier condition "`lane-05/desk-qa3-fix` merged" is void: that branch (`5f83758`, 30 Nov) was never merged, its fixes landed in `859246ea` and desk QA has run to round 12 since (`50c91fd`, 05 v1.0.70). ~~Lead, 18 Dec 2026: 05 is not yet declared stable (05 v1.0.96 on `main`); the gate stays OFF.~~ **⚠️ v1.4, owner 2026-12-19 (12-Q20 answered): billing is complete — 05 is declared stable at v1.0.96 (as on `main`); the gate is ON: tasks 9–10 (BL-1 – BL-6) follow task 8.** No billing QA round is running, but 10 Hub Appliance lanes touch billing (`lane-10/invoice-floors`, 05 v1.0.97, hub `0046`): invoice-numbering files are hands-off, and any billing file is checked against `git log origin/lane-10/*` before it is touched. **hard cut-off 31 Jan 2027 — after it, the pilot starts with delivery off** (12-Q11, 12-Q20; `docs/OPEN-QUESTIONS.md`). Until then the hub refuses every delivery submit `409 DELIVERY_DISABLED` through the injected `deps.deliveryBillingReady` (default `false` until §11 task 10; tests override). Reads and type arms are pre-gate (BL-0) |
| Rigor | T2. Races §3.12; one hub writer; every command re-checks inside `BEGIN IMMEDIATE` |

### Changelog

| Version | Date | Change |
|---|---|---|
| v1.5 | 2026-12-20 | **APPROVED (owner 2026-12-20, 12-Q40 – Q44).** 12-Q41 → DR-16, 12-Q43 → DR-15, 12-Q44 → DR-9 prints the order note, 12-Q42 → Insight deferred, required later. **Owner ruling 12-Q45, 2026-12-20** (developer's call): a rider must be marked in to be dispatched (R-1, `RIDER_NOT_IN`); a rider with an open trip cannot be marked out (DR-15, `RIDER_ON_TRIP`); tests 79b, 79c. **Design round** (12-Q40, owner answers 1 – 22 of 20 Dec, second pass on 5, 12, 15; gap files `docs/design/handoff/12/GAPS-call.md`, `GAPS-board.md`, `GAPS-cash.md`): §4.3a rows DR-1 – DR-14 (board query widened with name, phone, address, items, came-back time, ready estimate, placer, tender and riders of the day; tender at intake; area aliases; area pause; slip reprint; prepaid → COD; Paid / Not paid / Cash at the door; rider slip additions; printable address; 13 lookup with order count and open deliveries; 02b `customer-orders` built; slow-kitchen and delivery-rush settings; Insight → 07 (open 12-Q42)); new #12 – #14, codes `DELIVERY_AREA_PAUSED`, `DELIVERY_PAY_PLAN_INVALID`; §8 screens from the canvas; tests 61 – 78; §11 tasks 11a (hub) and 11b (client); §12.15 the gap → row map. Rider app rows deferred (owner 2026-12-20). |
| v0.1 – v0.4 | 2026-12-01 | See v0.4. |
| v1.3 | 2026-12-18 | **Base sync** to `8836171` (05 v1.0.96, Foundation v1.20 — 12-Q30 holds), lead answers of 18 Dec: gate still off; next free versions and migrations (hub `0047`, cloud `0034`); orders rebuild through `0045`; annex anchors; owner 10 Dec — kitchen Paid / Not paid marker that never blocks (P-2), write-off from any device (already #10), address English only, 4–6 riders, the counter cashier dispatches; owner 17 Dec — PRA after the pilot (12-Q35), refunds cash also for card bills (unchanged rule), LAN printers only, delivery bags on the Pass like takeaway; tax rates not touched; design handoff not yet in the repo, the 94 PROPOSED frames are not built. |
| v1.2 | 2026-12-08 | v1.1 re-check minors: door prices only for modes that pass S-12's rules (R5-m1); one settle bound ≤ 13 + 25n + d (R5-m2); the 02b comp guard refuses only while OUT, the grant decides on DELIVERED (R5-m3); nits. |
| v1.1 | 2026-12-08 | **v1.0 check fixed** (§12.12): 12-Q36 withdrawn — additions only to an unpaid WAITING key, which removes the mixed paid-root / unpaid-addition key (T5-M1, T5-m3, T5-m4 moot); 12-Q37 — rider slip and Q2 show the door price per accepted method, merged when equal, and a door payment records exactly that (T5-M2); `comp_pending` and `door_payment_invalid` pre-checks; shift-paper sign; 02b `CompLine` freeze row; test fixes; nits. |
| v1.0 | 2026-12-08 | **Hostile run 4 fixed** (§12.11), owner 12-Q31 – Q36: every delivery return refunds in **cash** (05 v1.0.50 S8; Q31, closes 12-Q3); delivery **never** carries service charge whatever the branch scope (new BL-7; Q32); "paid at door" by wallet on RiderSettle in P (Q33); comp of refused lines on a DELIVERED key (Q34); delivery fiscalization switched on at the pilot branch before go-live (Q35); additions to a paid WAITING delivery (Q36). Plus `delivery_bills` map, staged #8 script, full return by units, charge line off the Pass card, Q2 count, 13 exports listed, came-back → blacklist mapping, rider rows on the shift paper, `TripDispatched.shift_id`, wider `cancel_pending`, `closeBlockers` buyer input, rider-short answer card, `DeliveryDetailsSet` payload, 03a v1.2.19 counter stations; nits. |
| v0.9 | 2026-12-08 | v0.8 re-check minors: annex row for `waive-buyer-id.ts`, `ensureBill` drafts ordered first (D7-m1); `ensureBill` may also draft rule `ChargeApplied` (D7-n1); only `point_id` gains the type (D7-n2). Ready for owner approval. |
| v0.8 | 2026-12-08 | **Re-check of v0.7 fixed** (§12.9): the RiderSettle waiver opens the bill by `order_id` when none exists (D6-M1); delivery bag keys carry the order type so takeaway #12 and D12 never merge (D6-M2); charge line matched by `item_id`; stale day-close text in §1, §8, Z; `note_now` as a same-statement column for answerers only; manager-request append in task 1d; pointers outside the annex; 13's erase wiring; eight nits. |
| v0.7 | 2026-12-08 | **Targeted check of v0.6 fixed** (§12.8) and **owner 12-Q28 – Q30, 13-Q10**: both request kinds join 05's manager-request list and block the day close until answered or withdrawn, 12's own return guard dropped (D5-M1 / Q28); `WaiveBuyerId` never frozen, Q2 carries `bill_id` (D5-M2 / Q29); bag-ready's token join, card identifier and the charge line handled (D5-M3); statement counts, event payloads, "money held" condition, #8 inner-call contract, approver note field, archive-erase export, permission-test wording, task placement, annex re-grepped with paths; approval conditional on Foundation v1.18 (Q30). |
| v0.6 | 2026-12-08 | **Targeted check fixed** (§12.7) and **owner 12-Q24 – Q27**, re-based on `48e6769`: buyer ID typed on RiderSettle and passed to the invoice (D4-M1 / Q24); Ready alert via a `delivery` counter screen on the existing `ready_to_serve` kind (D4-M2); 01d kinds as 05's request kinds, details from `AlertDetailsBase` (D4-M3); `settled_via` set by `RiderSettled` after the close, reopened desk keys exempt (D4-M4); COD bill one split until settled (D4-M5 / Q25); part-paid cancel voids first, money held tracked (D4-M6); Owner keeps every permission, picker = deliverers who cannot dispatch (D4-M7 / Q26); cash refunds owed until the cash leaves the drawer (Q27); every MINOR and NIT; annex A line numbers refreshed; hub migrations now after `0041`. |
| v0.5 | 2026-12-01 | **Run 3 fixed** (§12.6) and **owner 12-Q13 – Q23**: rider-short **ledger owned by 12** with repay (any shift, partial) and manager write-off; 05's petty cash untouched (D3-B1 / Q13); **no buyer ID at intake** — captured or waived at the desk before settle (D3-B2 / Q14); delivery fold reads `OrderPlaced`, and a paid cancel is detected by **every live sale invoice of the key fully credited by returns** (works across splits; D3-M1, D3-M4); freeze covers reopen / payment / comp removal and desk payments while OUT; rider-settled keys stay SETTLED after a reopen (D3-M2); should-bring and COLLECT use the **cash due** (D3-M3); one return per live invoice; a branch whose fiscal adapter cannot credit takes **COD-at-door only** (Q15); cancel of a key with additions + `partly_cancelled` (D3-M5); manager's owed / loss via `AnswerRequest.decision_values` (D3-M6); 01d kinds in the registry shape, Ready alert via the existing `screen_devices` step (D3-M7); pre-gate reads (D3-M8); charge item category (D3-M9); rider = `deliver-orders` holder, owner / manager excluded by the seed, idle 4 h (D3-M10 / Q23); 04 dispositions (D3-M11); annex A completed (D3-M12); printer resolved before the job, recount from 05's numbers (D3-M13); 13 wiring (D3-M14); placer audience by lookup (D3-M15); rider money to the shift audience only (D3-M16); `AlertRaised` v10 frozen incl. 12's keys, landed by 13 (D3-M17); threshold per rider per business day (D3-M18 / Q16); payloads #3 – #7 + permit events (D3-M19); design round for the Delivery screens (D3-M20 / Q19); door payments (L) safe against cancels (D3-M21); cloud DDL (D3-M22); every MINOR and NIT. |

---

## §1. Header

### In scope (**P** = 28 Feb 2027 pilot, **L** = right after the pilot)

- **P** Delivery on / off per branch, behind the build gate.
- **P** Intake on a **Delivery** screen type: phone → customer (13), saved address or a new one, area, landmark, note, **COD (pre-selected, owner 12-Q22)** or prepaid, deliver-later door time.
- **P** Delivery **areas** and an ordered **charge rule** list; the charge is the root's **charge line** (system item).
- **P** **No service charge on delivery, ever** (whatever the branch's service-charge scope; owner G1-13, 12-Q32); tax by line classes; fiscal per the branch's delivery flag, switched on at the pilot branch before go-live (12-Q35).
- **P** Promised time = engine promise + area travel; late shown.
- **P** Kitchen as takeaway; every line of the key served when the rider leaves.
- **P** **Trips** with a rider (`deliver-orders` holder) and an optional float from a drawer shift.
- **P** Delivered / came back by the dispatcher (and, after the app, still as an audited fallback, owner 12-Q18); came back → address change, re-send, or cancel (refund in cash, 12-Q31) + optional blacklist.
- **P** Blacklisted customer → prepaid only; a manager's one-use COD permit.
- **P** **Rider settlement** at the desk; every short with a reason and a manager's permit (⚠️ v1.4 12-Q37: no threshold) in which the manager chooses loss or owed; the rider keeps the cash until approval (owner 12-Q17).
- **P** **Rider-short ledger**: owed amounts repaid on any shift in parts, the rest written off by a manager; on the Z.
- **P** Day close: unbilled deliveries block (force = 05 `CarryOverOrders`); open delivery returns, open `rider_short` and open `blacklisted_cod` requests **block** through 05's `requests_open` until answered or withdrawn; refunds still owed, paid OUT deliveries, cancelled deliveries with money held and open floats warn (D6-m2).
- **L** The **rider app** (separate APK) with offline queue and door payments recorded by the rider. (In P the cashier marks "paid at door by wallet" on RiderSettle, S-12.)

### Out of scope

Aggregators, partner fleets, customer self-ordering; maps, geocoding, distance pricing; live tracking; delivery menu prices; time / day / tag charge rules; SMS / WhatsApp; a delivery status page.

---

## §2. Existing architecture that must not change

- `order_type: 'delivery'` exists in `OrderPlaced` v1, the engine, 01a points and 05's `parts.ts`. The hub `orders` table refuses it (`0013_orders.sql:5`) and 02b's fold drops it (`orders/projection.ts:239`): row Q-1 rebuilds the table.
- The engine is untouched: `pickup_at_ms` = rider pickup (03a D3); the order's promise = `max(plan.groups[].promise_ms)` (incl. `promise_padding_delivery_ms`).
- One bill per **bill key** `'delivery:' + root order_id`; a root and its additions share it **and share the root's `table_key`** — a departure from takeaway, whose additions get their own `'takeaway:' + order_id` (`build-submit.ts:65-66`); the engine groups slips by `table_key` (`engine/slip.ts:413-414`), so a delivery's addition prints in the root's slip group, which is wanted (one bag). The engine code is untouched (D4-m18).
- The charge is an order line on a **system charge item**; 05's `ChargeApplied` stays `'service'` only.
- **Hub state vs projections:** `delivery_texts` is hub state (never reset, synced or logged; 05 `bill_texts` pattern). Every other 12 table is a projection rebuilt **from events only**; projections never read other projections; no FKs.
- 04 `VoidItems` refuses a billed order and takes one `order_id` (`void-items.ts:28-31, 63-65`); 02b emits `OrderCancelled` only when no live line is left (`orders/line-change.ts:150-151`); 05 returns credit one invoice per `ReturnFromInvoice` (`return-items.ts:71-75`), refund **in cash** from the recording cashier's drawer (05 v1.0.50 S8, `return-items.ts:18`, `returns.ts:355-356`), and refuse when the branch adapter cannot credit (`requireCreditable`, `:217-235`); `ReopenBill` credits without `return_id`; `CloseSplit` appends its own drafts mid-handler (`close-split.ts:490`) and emits `OrdersBilled` (`:461`); `moneyShiftOf` = the caller's own open shift; `CloseBusinessDay` has no force — 05 `CarryOverOrders` is the force.
- `ItemServed.source` stays `tap | estimated | zone`. 04's dispositions stay `moved | wastage | staff_meal | other` (`packages/domain/src/voids.ts:5`) + `none` for the charge line (row V-1).
- `printDocument` writes the job **inside** the caller's transaction (2 statements) and throws `PRINTER_NOT_FOUND` for an unknown or archived printer (`print/api.ts:8-21`).
- **New on the base (re-check, 2026-12-08):** hub migrations run to `0041` (`0038_orders_held`, `0039_orders_ready_at`, `0040_config_applied`, `0041_order_lines_served_by`); dine-in rounds can be **held** (`hold`) and dine-in can bill onto another order (`bill_order_id`) — both stay refused for delivery; 05's dues are per mode (`dues_by_mode`, with `cash_due_minor` / `card_due_minor` per split); a request kind can show facts read at answer time without storing them (05 v1.0.57 `RequestMoneyNow`); `AlertRaised` is still v9 (13's v10 stands). **Service charge** is one rate with a scope `every_bill` \| `dine_in`, absent = `every_bill` (05 v1.0.50 S7, v1.0.67 SM-1; `packages/events/src/admin/billing.ts:157-185`); a bill opens with a rule service charge whenever `serviceChargeRateFor(…, order_type) > 0` (`ensure-bill.ts:335-338, 397-401`) — so BL-7. **03a v1.2.18 – v1.2.19:** `is_counter` stations are done at fire ("Ready now"). **Since 05 v1.0.59 (QA7-1) day close closes no request:** any open request whose kind is on `MANAGER_REQUEST_KINDS` (`packages/domain/src/alert-constants.ts:39`) **refuses** the close (`requests_open`, `billing/lanes/day-close.ts:76-86`), and `expires_at_day_close` has no effect on a request kind; 12's two kinds join that list (row D-1, D5-M1).
- **New on `8836171` (lead 18 Dec):** 05 v1.0.96 — one credit note per return, printed at give-back; un-served units of a return are cancelled in the kitchen whatever the split (QA22-1); refunds in cash also for card bills (owner 17 Dec); `whole_bill` alone counts as a full refund (QA23-7); comp reasons from the owner app list (cloud `0032`), comp allowed on takeaway / parking (QA28); day close is a **checklist** ("Kitchen still working", held rounds, wallets to verify, "opened too recently", counter lines; QA17 – QA28) — 12's day-close rows join that checklist pattern; `MANAGER_REQUEST_KINDS` unchanged (13 kinds); `AlertRaised` still v9; `SCREEN_KEYS` now also has `inventory`; hub migrations to `0045` (`0042` sale cost, `0043` inventory, `0044` served refunded, `0045` owner view), `0046` taken by 10's lane.
- **Statement convention:** handler statements (reads + hub-state writes), the 02b / 05 convention, with 05's published per-command numbers (§6.12 `CloseSplit` ≤ 18, `AddPayment` ≤ 7); pinned by wrapping the handler.

---

## §3. Domain rules

### 3.1 Words

**Root** = the order with `DeliveryDetailsSet`. **Addition** = a later order with `adds_to_order_id` = the root. **The delivery** = the root + its additions, one bill key, one D-token, one row on the board. **Paid** = every non-cancelled order of the key billed (02b `OrdersBilled`, not later `OrdersUnbilled`). **Cash due** = Σ over the key's **open** splits of `splits[].cash_due_minor` (`packages/domain/src/billing/compute.ts:251`) (05 compute; per-class rates and cash rounding; not the balance). A COD key has one split (12-Q25), so it is that split's `cash_due_minor` (D4-m7). The cash `AddPayment` inside #8 is checked by 05 against `dues_by_mode[cash].due_minor` (`compute.ts:1103-1107`), the same number for a one-split key (D5-n4). **Trip** = one dispatch of ≥ 1 deliveries with one rider. **Float** = change money from a drawer shift. **Short ledger** = 12's record of what a rider owes.

### 3.2 Delivery state (per key; folded from events only)

```
                 DispatchTrip                Delivered (dispatcher / app / inside a settle)        settle (or desk close)
 WAITING ─────────────────────▶ OUT ─────────────────────────────────────────▶ DELIVERED ─────────────────────────────▶ SETTLED
   │  ▲  │ address change         │ came back                       (paid when Delivered → SETTLED)
   │  │  ▼                        ▼
   │  └──────── re-send ─────── CAME_BACK
   │                                │
   ├── unpaid ──┬── 02b stage-1 / 04 voids of every live line of every order incl. the charge → OrderCancelled for each ──┐
   │            └── (from CAME_BACK too)                                                                                  ├──▶ CANCELLED
   └── paid ────── 05 ReturnFromInvoice per live sale invoice (all lines) → every live invoice fully credited by returns ─┘
```

| From | Event(s) folded | To |
|---|---|---|
| — | `DeliveryDetailsSet` (after the root's `OrderPlaced`) | WAITING |
| WAITING, CAME_BACK | `TripDispatched` | OUT |
| OUT | `DeliveryDelivered` | DELIVERED if not paid; SETTLED (`via 'prepaid'`) if paid |
| OUT | `DeliveryCameBack` | CAME_BACK |
| CAME_BACK | ⚠️ Changed by 12r v0.9 (RC-9): `DeliveryDelivered` with `after_came_back`, same trip | DELIVERED if not paid; SETTLED (`via 'prepaid'`) if paid |
| DELIVERED, or SETTLED `via 'desk'` with `settlement_id` null | `RiderSettled` listing the key | SETTLED `via 'rider'` (overrides the `via 'desk'` set a moment earlier by the settle's own `CloseSplit` → `OrdersBilled`; projections fold one event at a time, `projections/registry.ts:46-49`, so the order is close first, then `RiderSettled`; D4-M4) |
| DELIVERED | `OrdersBilled` making the key paid | SETTLED `via 'desk'` (provisional; a `RiderSettled` in the same transaction turns it into `via 'rider'`) |
| SETTLED `via 'desk'` | `OrdersUnbilled` | stays SETTLED: a SETTLED key is outside the freeze and Q2 already, so it is corrected and collected at the desk like any reopened bill (D4-M4; v0.6's `reopened` column dropped, D5-n3) |
| SETTLED `via 'rider'` / `'prepaid'` | `OrdersUnbilled` | stays SETTLED; the money correction runs through 05 (the rider is never asked twice; D3-M2 b) |
| WAITING, CAME_BACK | 02b `OrderCancelled` for every order of the key | CANCELLED |
| WAITING, CAME_BACK | the key paid and **every live sale invoice of the key** has every unit returned (Σ `ItemsReturned.lines` units = `InvoiceIssued.lines` units; money is not compared, because a return's credit is rounded to the nearest step while the invoice may round up — H4-m3) | CANCELLED |

**What the fold reads (D3-M1):** 02b `OrderPlaced` (orders whose `table_key` starts `delivery:` → `delivery_orders`, with `bill_key` and `is_root`), `OrderCancelled`, `OrdersBilled`, `OrdersUnbilled`; 05 `BillOpened` (`bill_key` starting `delivery:` → a `delivery_bills` row), `InvoiceIssued` (carries `bill_id` only → `bill_key` through `delivery_bills`; `invoice_id`, total, units of its lines; H4-m1), `InvoiceCredited` (**without** `return_id` = a reopen → that invoice is **dead**, never counted; with `return_id` = ignored, `ItemsReturned` carries the credit), `ItemsReturned` (`invoice_id`, `credit_minor`, units of its lines); 12's own events. (v0.5's "apply `RiderSettled` first" was impossible; the override row above replaces it.) Board columns: Cooking · Ready · Out · Delivered (to collect) · Came back.

### 3.3 Intake (02b row Q-1), mapped onto 02b §3.2 by name (D3-m1)

| 02b step (name) | 12 adds | Refusal (precedence = this order) |
|---|---|---|
| business day + gate | `deps.deliveryBillingReady` + branch `delivery.enabled` | `409 DELIVERY_DISABLED` |
| payload | Zod §6.1 #1 (COD pre-selected on the client; `address_id` xor `address_text`) | `400 VALIDATION_FAILED` |
| identity | area active in the snapshot (0 statements) | `422 DELIVERY_AREA_INVALID` |
| pay plan | branch adapter cannot credit notes (`requireCreditable` false) and `pay_plan: 'prepaid'` → refused (owner 12-Q15) | `409 DELIVERY_PREPAID_UNAVAILABLE` |
| pickup | `deliver_at_ms` → `pickup_at_ms = deliver_at_ms − area.travel_ms` (area validated above), then 02b R4 | `422 PICKUP_TIME_INVALID` |
| customer (new) | **1 read:** 13 `customerOfPhone` → `known` (passed to `linkCustomerAtSubmit`, which then does not read again; 13 v0.7) | — |
| blacklist (new) | known → `blacklistState` (1); blacklisted + COD → permit check (1 when sent) | `409 DELIVERY_PREPAID_ONLY`; `409 DELIVERY_PERMIT_INVALID` |
| saved address (new) | `address_id` → 13 `savedAddress` (1) | `404 CUSTOMER_ADDRESS_NOT_FOUND` |
| build + plan | charge line (CH-1) appended; charge from `deliveryCharge` over the other lines | 02b's own |
| events | batch: 02b's events (incl. `OrderPlaced`, `ItemAdded`, `OrderContactSet`) → 13 `linkCustomerAtSubmit` drafts → 13 `addressDrafts` (when `save_address`; `address_id` minted by the hub; visibility computed inside `addressDrafts` (12 does not call `contactVisible` itself); at the limit for a masked caller the save is **skipped**, the order goes through, result `address_saved: false`, 13-Q7) → `DeliveryDetailsSet` → `BlacklistedCodUsed` | — |
| token | per-type sequence (row Q-1 b) | — |
| append | hub-state texts: 12's `delivery_texts` (address_text, landmark, note; ≤ 3) **and** 13's `texts` from `addressDrafts` through `writeCustomerTexts` (≤ 2) (D3-M14) | — |

Promise = `max(plan.groups[].promise_ms)` from the submit's plan; `promised_at = promise + area.travel_ms`.

**Additions:** allowed only while the delivery is **WAITING and not paid** (no order of the key billed, no live payment), else `409 DELIVERY_NOT_EDITABLE`. A customer who wants more after paying places a **new delivery** (its own D-token; the dispatcher may send both on one trip) — owner withdrew 12-Q36, so a key never mixes a closed bill with an unbilled order (T5-M1). Payload = 02b's addition shape with `order_type: 'delivery'`, no `delivery` object, no contact, no charge line. Dispatch, Ready, served-at-dispatch, COLLECT, settle and cancel act on every order of the key (one batched read). Gates in 02b that read `takeaway` for additions, pickup and tokens are listed in annex A.

### 3.4 Charge rules and the charge line

| Rule | Detail |
|---|---|
| CR-1 | Per branch, ordered rules: `area_id` (null = any), `min_amount_minor` (inclusive), `max_amount_minor` (exclusive), `charge_minor` (≥ 0). |
| CR-2 | First match; none → `delivery.default_charge_minor` (0). |
| CR-3 | **Amount** = Σ `lineTotalMinor` of the **root's** live lines (after comps, before discount, service charge, tax), charge line excluded (owner OQ-1). At submit: the root's lines. On a re-run (CR-4): the root's current live lines **only** (additions never count; D3-m12). |
| CR-4 | Fixed at submit. Re-run on an address change (#5) when the delivery is not paid and not OUT. A manager may set an amount (#6) under the same lock. |
| CR-5 | Example: `{ area A, 150 }`, `{ any, max 1 500, 100 }`, `{ any, min 1 500, 0 }`: A 2 000 → 150; B 1 200 → 100; B 1 500 → 0. |
| CR-6 | Pure `deliveryCharge(rules, default_minor, area_id, amount_minor)` in `@pos/domain`. |
| CH-1 | **Charge item:** the snapshot's `delivery.charge_item: { item_id, name, tax_class_id, category_id }` (01a row A-1), **per tenant**, outside `items[]`; `category_id` = a per-tenant system category `delivery_charge`, hidden from menus and from item-sales reports (`ItemAdded.category_id` stays required; D3-M9). Enabling delivery without a tax class → `422 DELIVERY_CHARGE_TAX_CLASS_REQUIRED`. 02b builds one charge line per root: `line_kind 'item'`, quantity 1, price = the charge (≥ 0), `station_id` null, not an engine line, not on a ticket, the Pass card (K-1) or the bag-ready card; 0 omitted from the printed receipt. ⚠️ Changed by 20 v0.4 (TP-1): no type percentage touches the charge; its rules by amount look at the food total at delivery prices. |
| CH-2 | **Re-price** = 02b event `LinePriceSet { order_item_id, price_minor, reason: 'delivery_area' \| 'manager', note_id: string \| null }` on a charge line only. **Lock order (D3-m23):** OUT / DELIVERED → `409 DELIVERY_BILL_FROZEN`; else billed or a live payment (`deliveryChargeLocked(tx, bill_key)`, 1 statement, pre-gate read BL-0) → `409 DELIVERY_CHARGE_LOCKED`; a **comped** charge line → `409 DELIVERY_CHARGE_LOCKED` (re-pricing below its comp breaks `0013_orders.sql:49`; D3-m22). 02b also refuses `LinePriceSet` on a billed order. ⚠️ v1.6 (QA 2026-12-20, bug 12): the charge line never leaves **alone** — `RemoveItems` or `VoidItems` (direct, at raise, at apply) taking the charge line while a food line of the order stays live → `409 DELIVERY_CHARGE_LOCKED { order_id }` (food held by another open void request counts as leaving: a D-5 cancel's sibling requests); the Cancel sheet lists the food only. |
| CH-3 | A whole-bill discount and the service-charge base exclude the charge line (`ComputeLine.discountable: false`, every builder; row BL-1). A comp of it is allowed (waives it). |
| CH-4 | The charge line voids (disposition `none`, row V-1), returns and refunds with the delivery. |
| CH-5 | **Freeze (owner 12-Q8):** while the delivery is OUT or DELIVERED-unpaid, the key's bill refuses discounts, comps, comp removal, voids, returns, charge changes, `ReopenBill`, `RemovePayment`, **desk `AddPayment`, `CloseSplit` with a non-zero due, `SetSplits`** (D4-M4). **`WaiveBuyerId` is never frozen** — it moves no money (owner 12-Q29, D5-M2). On a **DELIVERED** key (rider back at the desk) a manager-approved **02b comp (`CompLine`) of named lines** is allowed, for items the customer refused at the door; Q2 reads the cash due fresh at settle, so the rider is not short (owner 12-Q34, H4-m13; row Q-1 n); `SettleRider`'s own inner `AddPayment` / `CloseSplit` are exempt (they run inside #8's handler, not as desk commands) → `409 DELIVERY_BILL_FROZEN { order_id, state }` (D3-M2 a). CAME_BACK lifts it (⚠️ Changed by 12r v0.9 (RC-8): **not while the bag is not checked**; the path that removes uncooked lines refuses then too); SETTLED ends it. A request approved while the freeze holds is **refused at apply**: the answer gets `409 DELIVERY_BILL_FROZEN`, the request stays open, and the **requester withdraws it** (01d `WithdrawRequest`); 01d has no "failed" close (D4-m2). R-2 and S-6 count it as open until then. At a branch whose adapter cannot credit (BL-0 `branchCanCredit`), desk payments on a delivery are refused **before** dispatch too (COD-at-door only, owner 12-Q15). **COD key = one split** until SETTLED: `SetSplits` refused `DELIVERY_BILL_FROZEN` for an unpaid COD key in any state; a prepaid key may split at the desk before dispatch (owner 12-Q25, D4-M5). ⚠️ **v1.11 second round (12r QA R-55, blocker): while the bag is not checked, every command that can change what the bill costs is refused with `DELIVERY_BILL_FROZEN { state: 'came_back' }`, at the ask and at the approval: comp and its removal, delivery charge, an address change that would change the charge, discount, dishes added or taken off, void, payment, split.** An address change inside the same area never touches the charge, so a charge set by a manager stays |

### 3.5 Promised time

`promised_at = max(plan.groups[].promise_ms) + area.travel_ms`; re-stored by `DeliveryAddressSet` when the area changes. Late = now > `promised_at` and state ∈ WAITING, OUT.

### 3.6 Trips and dispatch

| Rule | Detail |
|---|---|
| R-1 | `DispatchTrip { trip_id, rider_staff_id, order_ids (roots, 1..30; ⚠️ v1.4 12-Q35: no owner limit, 30 = `SettleRider`'s bound), float_minor? }`. **A rider = a staff member holding `deliver-orders` (allowed) and not holding `dispatch-delivery`** (owner 12-Q26, D4-M7). "Owner holds every permission" stays (pinned by `default-roles.test.ts` `[05 #90]`); Owner, Manager and Cashier all hold `dispatch-delivery`, so they never appear as riders. Manager's seed excludes `deliver-orders` (`MANAGER_EXCLUDED`, added in 13's task 1d with the key). **⚠️ v1.5 owner ruling 12-Q45 (2026-12-20):** the rider must also be **marked in** for the open business day (DR-15: a `rider_attendance` row with `out_at` null), else `409 RIDER_NOT_IN { rider_staff_id }`; checked after the rider check, before the order reasons (R-2). The board's Send buttons list only marked-in free riders. |
| R-2 | Every delivery: WAITING or CAME_BACK; not cancelled; **no order of the key cancelled while another is live** (`partly_cancelled`, D3-M5); no open request of any `MANAGER_REQUEST_KINDS` kind except `close_without_buyer_id` on the key's bill or orders (`cancel_pending`; H4-m11); every point of every order Ready (03b `allPointsReady`; lines with no point = ready); `prepaid` → paid. A came-back that was blacklisted since (`blacklistState`) and is COD unpaid → `cod_blacklisted`. A paid key with a delivery return approved for part of its invoices → `partly_returned` (D4-m5). Any failing → `409 DELIVERY_NOT_DISPATCHABLE { order_id, reason }`.. ⚠️ **v1.11 second round (12r QA R-52): `partly_cancelled` means the ROOT order is cancelled (its dish and the charge are gone) while an addition is still live (D3-M5). An addition that was cancelled does not stop the send:** the live orders go, all of them ready. The same reading in 12r RC-9 ("no order of the key cancelled" = the root) A bag that was sent stays in its place on the board, greyed, until the hub said yes |
| R-3 | A trip is **open** while any of its deliveries is OUT or its float is not returned. |
| R-4 | `float_minor` (0 .. `float_max_major × 10^exponent`, default 2 000) from the **caller's own open shift with a drawer**, else `409 FLOAT_NEEDS_DRAWER_SHIFT`. 05 shifts fold: −float on `TripDispatched.shift_id` (12's column `float_shift_id`; T5-n1). |
| R-5 | Served at dispatch: 02b's existing **`servedDrafts(state, lines, serves, envelope, 'tap')`** (`orders/commands/mark-served.ts:338`), fed by one `orderLines` read of the keys' orders (D4-m10), for every live unserved line of every order of every key (charge line included). |
| R-6 | **Rider slip** per delivery (03c P-1): D-token, area, address, landmark, phone, items, **COLLECT** with the door price of each accepted method — cash and each active **wallet-class** mode of the branch that **passes S-12's mode rules** (`payment_class ≠ 'cash'`, kind ≠ `card`, tax rate set, authority code when the bill is fiscalized — a wallet S-12 would refuse is never printed; R5-m1; ⚠️ Changed by 12r v0.9 (DP-1, DP-2): `card` modes too while `door_card_enabled` is on), from `dues_by_mode` — methods with the same price merged into one line, e.g. "Cash Rs 1,740 · JazzCash / Easypaisa Rs 1,580", or one line "Rs 1,740" when every rate is equal (owner 12-Q37, T5-M2) — or **PAID**. Printer = the dispatching device's **bill printer** (03c `billPrinterFor(db, { device_id })`, `print/bill-routes.ts:20`; D4-n1); resolved **before** `printDocument`; none or archived → no job, `printed: false` in the result, never a refusal (D3-M13). The job is written inside the transaction (03c). Retention: 03c's 7 days for printed jobs; unprinted rider-slip jobs are purged at day close (D3-m34). Reprint needs `dispatch-delivery`. |
| R-7 | Re-send of a CAME_BACK delivery = a new `DispatchTrip`. |
| R-8 | **Handler statements:** reads 9 (trip id reuse; keys + states + orders of the keys; open requests; readiness; `keyCashDue` batch; `blacklistState` batch for came-back COD keys; `orderLines` for served drafts; shift; printer) + per slip 2 (job) + texts batch 1 → **10 + 2n**; pinned for n = 1, 3, 10 (D4-m10). |

### 3.7 Delivered and came back

| Rule | Detail |
|---|---|
| D-1 | The dispatcher records #3 / #4 (pilot); after the app, the rider records them and **the dispatcher keeps an audited fallback** (owner 12-Q18; audit `delivery_marked_by_desk`). ⚠️ Changed by 12r v0.9 (RC-1, RC-6): the rider's arm is in force: his own trip, a `rider` device, `deliver-orders`; the events say who marked it (`by`). |
| D-2 | Both carry `trip_id`; not the current trip → `409 DELIVERY_STATE_CHANGED`. Times = `X-Queued-At` clamped to ≥ `dispatched_at` (L), else hub time. ⚠️ Changed by 12r v0.9 (RC-1, RC-2): in force, held to `[dispatched_at, now]`; `trip_id` is compared before the rider. |
| D-3 | Same state on the same trip → `{ changed: false }`; the other final state on the same trip → `409 DELIVERY_STATE_CHANGED { state }`; SETTLED or CANCELLED → `409 DELIVERY_STATE_CHANGED { state }` (D3-m4); otherwise not OUT → `409 DELIVERY_NOT_OUT`. ⚠️ Changed by 12r v0.9 (RC-9): except #3 from the desk with `after_came_back: true` on a CAME_BACK key of this trip, with no order of it cancelled and no open request on it: → DELIVERED (paid → SETTLED), `delivered_at` = the came-back time; no new dispatch, slip, bill or notification. Otherwise `409 DELIVERY_STATE_CHANGED`. |
| D-4 | Came-back reasons `customer_not_found`, `refused`, `wrong_address`, `customer_cancelled`, `other`; note required for `other`. `blacklist: true` (needs `blacklist-customer` on a listed device) → 13 `blacklistDrafts` with the mapped reason (owner 13-Q11: `customer_not_found` → `not_found`, `refused` → `refused`, `wrong_address` → `wrong_address`, `customer_cancelled` → `refused`, `other` → `other`, note required as for the came-back) and **`entry_id` minted by the hub**. A cashier without `blacklist-customer` sees "Ask a manager to blacklist this number"; the manager does it from Manager tools → Customers, where the entry's `order_id` is null (owner 13-Q12; T5-n5). ⚠️ Changed by 12r v0.9 (RC-4): a rider device sends neither `blacklist` nor `ask_blacklist` → `400`. The note is stored **twice** (owner 13-Q8): `delivery_texts (came_back_id, came_back_note)` and 13's `customer_texts (entry_id, entry_note)` via `writeCustomerTexts`. |
| D-5 | **Unpaid cancel** (WAITING or CAME_BACK): per order of the key, one cancel step — nothing cooked → 02b stage-1 remove of every line; cooked → 04 `VoidItems` of every live line, **charge line included** (disposition `none`) — with one void request per order, **raised together from one Cancel tap** and answerable together; `OrderCancelled` per order → CANCELLED when every order of the key is cancelled. A **part payment** on the open bill: the voids come **first** (an `out` is capped at the refund due, which is 0 while the balance is > 0; `compute.ts:984`), the balance turns negative, then the desk records the `out` per mode. Between the last `OrderCancelled` and that `out` the key is CANCELLED **with money held** — every order of the key cancelled and the bill's **net paid ≠ 0** (05 compute `paid`; D5-m11) —: a day-close warning and a Z "Delivery open" row "cancelled delivery with money held" until the `out` is recorded (D4-M6). **A part-closed key** (one split closed, one open, possible only for prepaid): `ReopenBill` first (credits the closed split), then this path (D4-M5). ⚠️ v1.6 (QA 2026-12-20, bug 13): the **last food line** of an order leaving (`RemoveItems`, direct `VoidItems`, an approved void's apply) takes the order's charge line with it in the same command (removed, or voided with the charge line's disposition) unless another open void request holds it, so the order is cancelled — never an open delivery with 0 items collecting the charge. 0 statements on remove / direct; +1 (the order's open void requests) at a delivery void's apply. |
| D-6 | ⚠️ **Built (task 9, 2026-12-20; 05 v1.0.99 BL-3, 04 V-1 return-voids; tests 19, 19b, 43 return / reopen parts, 54 return part).** A not-started returned unit takes no disposition and a `moved` one that is not movable becomes `wastage` (04's own planner rules, the return-void path `return`); the client's one Cancel for a paid key (raising one return per live sale invoice) is lane-side UI, not here. **Paid cancel** (CAME_BACK or WAITING paid): **one `ReturnFromInvoice { invoice_id, lines: 'all', reason_code: 'delivery_came_back' \| 'delivery_cancelled', disposition }` per live sale invoice of the key** (a split bill has several), raised together, one approval each (D3-M4); disposition from 04's set (default `wastage`; `moved` = back to stock; D3-M11). **Every return refunds in cash** from the recording cashier's drawer, whatever mode paid (05 v1.0.50 S8; lead ruling; owner 12-Q31, H4-M1). **A cash refund stays owed** until the customer comes to the counter or the next rider carries it; the cashier records `RecordReturnRefund` only when the cash leaves the drawer (owner 12-Q27). Until then: 05's open-refund state, day-close warning, Z "Refunds owed". For units not yet served, the return's apply appends 04 **return-voids** (refund 0) so the kitchen and Pass drop them; a return-void on a billed order **does not** emit `OrderCancelled` (the order stays billed; the delivery's CANCELLED comes from the invoice rule, D3-m7). |
| D-7 | Wrong address: #5 in WAITING and CAME_BACK; charge re-run only when not paid; `promised_at` re-stored; `delivery_texts` rows **replaced, and deleted when cleared** (D3-m21); audited `delivery_address_changed` (D3-m36). |
| D-8 | A DELIVERED delivery cannot come back. |
| D-9 | ⚠️ Changed by 12r v0.9 (RC-8). **The bag is checked.** A Came back with `by: 'rider'` has `bag = 'waiting'`, any other `'here'`. #18 answers it: **Here** (`dispatch-delivery`) or **Not here** (`close-shift-for-others`, note required). While it waits: no settle of that rider (S-2) and no cancel (CH-5). `TripDispatched` and RC-9 clear it. |

### 3.8 Rider settlement (05 row BL-4; after the gate)

| Rule | Detail |
|---|---|
| S-1 | `SettleRider` (§6.1 #8) under `settle-rider-cash`, the caller's own open drawer shift; **caller ≠ rider** → `403 PERMISSION_DENIED { reason: 'own_request' }`. |
| S-2 | `order_ids` = the rider's deliveries OUT or DELIVERED: unpaid ones collected; paid OUT ones accepted with due 0 and marked Delivered. Came back, another rider's, cancelled → `409 DELIVERY_NOT_SETTLEABLE`. ⚠️ Changed by 12r v0.9 (RC-5, RC-8): the screen asks "Delivered or Came back?" for every OUT stop first; a came-back order of this rider whose bag waits → `409 DELIVERY_NOT_SETTLEABLE { order_id, state, blocker: 'bag_not_checked' }`. An unpaid key with **cash due 0** (fully comped) is closed without a payment line (05 zero-due close; D3-m14). `trip_ids` = his trips with a float not returned. |
| S-3 | Should = Σ **cash due** of the unpaid keys **not marked paid at door** (S-12) (`keyCashDue`, batched, pre-gate read BL-0) + Σ float. Short = max(0, should − given); extra = max(0, given − should). ⚠️ Changed by 12r v0.9 (DP-16): should = Σ cash due + Σ float − **extra used**: the free named extra of the orders settled here as cash, of this rider, at most each order's cash due (12r §6.4). |
| S-4 | **Money identity** (written as staged appends, H4-m2 — see #8's script): per unpaid key **not marked paid at door** (S-12) with cash due > 0: 05 cash `AddPayment` of its **cash due** in **`mode_id` = the cash mode `keyCashDue` read** (another mode → `422 PAYMENT_MODE_INVALID`; D4-m3) (`collected_by_staff_id` = rider, BL-2) + `CloseSplit { print_receipt: false }` (invoice at settle, owner Q3); the shifts fold adds Σ cash due. `RiderSettled { shift_id, float_minor, drawer_delta_minor = Σ float − short + extra, … }`; the shifts fold adds exactly `drawer_delta_minor` to `shift_id`. Expected cash moves by **given**. ⚠️ Changed by 12r v0.9 (DP-16): `drawer_delta_minor` = Σ float − short + extra − extra used, so expected cash still moves by exactly what he gives. One settlement slip prints (bill printer; none → skipped). |
| S-5 | **Pre-checks** before writing: every unpaid key against 05's close refusals (`BUYER_ID_REQUIRED`, `DISCOUNT_PENDING`, void pending, `weight_pending`, `tax_unresolved`, `PAYMENT_MODE_NOT_FISCAL`, `BILL_SPLIT_INVALID`, **`held_elsewhere`** — another desk holds the bill, D5-m12; plus 12's own **`comp_pending`** — an open `comp` / `remove_comp` request on any order of the key, computed by 12, not by `closeBlockers` — the one blocker `CloseSplit` does not raise (it would close it obsolete at `close-split.ts:470-482`; T5-m5) — and **`door_payment_invalid { reason }`** for a `door_paid` row failing 05's mode rules (S-12; T5-m6; ⚠️ Changed by 12r v0.9 (DP-5, DP-10): + reasons `duplicate_reference`, `rider_said_cash`), also computed by 12; the `closeBlockers` parity test leaves both out (R5-n1)) via 05 export `closeBlockers(tx, bill_keys, { device_id, now, buyer_keys })` (pre-gate read BL-0; keys in `buyers[]` are validated first and not reported `BUYER_ID_REQUIRED`, H4-m14) → `409 DELIVERY_NOT_SETTLEABLE { order_id, state, blocker }`, nothing written. **Buyer ID (owner 12-Q14, 12-Q24, D4-M1):** never taken at intake. On the RiderSettle screen the cashier types it per delivery: #8 `buyers?: [{ order_id, name, tax_id }]` (`hashOmit: ['buyers']`) is passed per key into the settle's own `CloseSplit.buyer` → 05's `invoice_buyers`; 12 never stores it. Waiving: RiderSettle calls the normal 05 `WaiveBuyerId` with Q2's `bill_id`, or **with the root `order_id` when Q2's `bill_id` is null** (a COD key nobody opened at the desk has no bill until #8 runs; BL-0 adds `order_id` to the payload, D6-M1); a Cashier's waiver is a `close_without_buyer_id` request a manager approves, as at the desk today; the key settles once it is approved (owner 12-Q29, D5-M2). **Schema:** `buyers: z.array({ order_id, name: 1–60, tax_id: { type ≤ 20, value ≤ 40 } }).max(30)` = `CloseSplit.buyer`'s shape; validated with 05's buyer rules **before any write** → `409 DELIVERY_NOT_SETTLEABLE { order_id, blocker: 'buyer_invalid' }` (D5-m12 a). **Inner calls:** the caller needs `take-payment` too (Cashier and Manager hold it); the inner `AddPayment` / `CloseSplit` run with a `settle` flag that skips taking a desk hold (they still refuse when another desk holds the bill, caught first by `held_elsewhere`; D5-m12 b). The pre-check mirrors **every** refusal `CloseSplit` can raise (incl. `tax_unresolved` `close-split.ts:325` and the hold `:365`); a parity test pins `closeBlockers(tx, bill_keys, { device_id, now, buyer_keys })` against `CloseSplit` (D4-m17). |
| S-6 | **Every short asks a manager (⚠️ v1.4, owner 12-Q37, 2026-12-19; was a per-rider-per-day threshold, 12-Q16, D3-M18):** short > 0 needs `short_reason_code` and, without a permit, settles nothing, raises `rider_short`, returns `{ pending }`. The rider keeps the cash until approval (owner 12-Q17). The cashier may withdraw and re-count. **Any** open `rider_short` for the rider → `409 DELIVERY_SETTLE_PENDING` (dedupe `rider_short:<rider>`; D4-m13). The request never outlives the day: it blocks the day close until answered or withdrawn (D-1, D5-M1). |
| S-7 | **The manager decides** in the answer: `AnswerRequest.decision_values: { book_as_owed: boolean }` (row D-1 b; D3-M6). `RiderShortApproved { alert_id, rider_staff_id, requester_id, shift_id, order_ids, trip_ids, given_minor, should_minor, short_minor, book_as_owed, business_date }`. Re-send with `short_approval_alert_id` must match rider, requester, sets and given; recomputed should / short equal; unused; same business day → else `DELIVERY_PERMIT_INVALID` / `RIDER_SHORT_APPROVAL_STALE`. |
| S-8 | **Short ledger (owner 12-Q13, D3-B1)** — 12's own, no 05 petty change: `book_as_owed` → `RiderShortBooked { receivable_id (hub-minted), settlement_id, rider_staff_id, shift_id, amount_minor, alert_id, business_date }` (`shift_id` = the settling shift) → `rider_receivables` (open amount). **`RepayRiderShort`** (§6.1 #9; `settle-rider-cash`, caller ≠ rider, caller's drawer shift, cash, any amount ≤ open, any shift and day) → `RiderShortRepaid { receivable_id, repayment_id, rider_staff_id, amount_minor, mode_id, shift_id, business_date }`, which the 05 shifts fold adds **+amount** to `shift_id` (row BL-4). **`WriteOffRiderShort`** (§6.1 #10; `close-shift-for-others`, allowed, caller ≠ rider; reason code + note) → `RiderShortWrittenOff { receivable_id, write_off_id, rider_staff_id, amount_minor, reason_code, has_note, business_date }`; every move also lands in `rider_receivable_moves` for the per-day Z (D4-m6), no cash. Not owed → a recorded loss (`RiderSettled.short_minor`); drawer variance 0 by design. |
| S-9 | Extra → recorded, in the drawer. ⚠️ Changed by 12r v0.9 (DP-16): RiderSettle asks which order it is for (his came-back orders and the ticked ones of this settle; "I don't know" is allowed). Named, it counts once: 12r DP-16. |
| S-12 | **Paid at door (P, owner 12-Q33, H4-m12):** on RiderSettle the cashier marks an unpaid COD key "Paid at door — {wallet mode}" with the transaction number: #8 `door_paid?: [{ order_id, mode_id, reference: 1–40 }]` (`hashOmit: ['door_paid']`). **Validated in step (1)** with 05's mode rules — active, `payment_class ≠ 'cash'`, kind ≠ `card`, tax rate set, authority code when the bill is fiscalized, reference required, pattern, not a duplicate — else `409 DELIVERY_NOT_SETTLEABLE { order_id, blocker: 'door_payment_invalid', reason }`, nothing written (T5-m6). Inside #8 that key gets a 05 `AddPayment` `in` of that mode for exactly its `dues_by_mode[mode].due_minor` — **the price printed for that method on the rider slip**, or Q2's fresh `door_dues` when a refused-item comp has changed it since (12-Q37, R5-n4) — with the reference (05 `payment_references`), then its close; its cash due counts 0 in should. A part paid at door is not supported: the cashier settles the rest through a desk payment after a came-back. ⚠️ Changed by 12r v0.9 (DP-1, DP-5, DP-7, DP-9 – DP-11, DP-14): `card` is accepted while `door_card_enabled` is on. The row names the door payment (`door_payment_id`) and what the cashier saw (`seen_minor`); seen below the due → `blocker: 'door_payment_low'`. One typed by hand creates the door payment, and is refused beside an open recorded one. An open door payment of these orders that the cashier was not shown → `blocker: 'door_payment_changed'`. A number counts once in 30 days (was: not a duplicate by 05's one-day rule). A mode switched off after the tap can still be ticked. |
| S-10 | A DELIVERED unpaid key cannot be closed at the desk while frozen (CH-5); it is settled through #8 with the rider, or after a came-back. A **reopened** desk-settled key stays SETTLED and is handled at the desk (D4-M4). |
| S-11 | **Bounds:** ≤ 30 keys, ≤ 30 trips. Handler statements: reads 9 (id reuse, rider, keys + states, `keyCashDue`, `closeBlockers`, trips, permit, open requests, day's Σ short) + per unpaid key `AddPayment` ≤ 7 + `CloseSplit` ≤ 18 + slip 2 + texts 1 → **≤ 13 + 25n + d** (+1 = the duplicate-reference read in step (1) when any `door_paid` row is sent; d = door-paid keys, a non-cash `in` with a reference is ≤ 8; T5-m6, R5-m2; ⚠️ Changed by 12r v0.9 (§6.4): +1 the open door payments, +1 free extra and bags, +1 the 30 days' numbers when any is ticked); pinned for n = 1 and 3; `test:perf` at n = 30 on the pilot box (D3-M13). |

### 3.9 Day close (owner Q4, 12-Q2, 12-Q15) — rows join 05's day-close checklist (QA17 – QA28 pattern)

- Unbilled deliveries block via 05's `unbilled_orders`; force = `CarryOverOrders`; carried rows keep their date; the Z marks them carried.
- **No 12 guard** (D5-M1): an open delivery return is a `return_items` request and an open `rider_short` / `blacklisted_cod` is on `MANAGER_REQUEST_KINDS`, so 05's `requests_open` already **refuses** the close (`DAY_CLOSE_BLOCKED { reason: 'requests_open' }`) until the manager answers or the requester withdraws; no force (owner 12-Q15, 12-Q28). Once a return is approved, a refund still owed only **warns** and shows on the Z (D3-m27).
- Warn with age: paid OUT deliveries, open floats, open rider receivables, **cancelled deliveries with money held** (D4-M6), cash refunds owed. An open `rider_short` blocks (above); the cashier may withdraw it and re-settle next day (12-Q28).

### 3.10 Tax and fiscal

Tax follows each line's class (items and the charge item's). **Service charge on delivery is always 0** (BL-7), whatever the branch's scope; the old `service_charge_bp.delivery` field is not read by any code and is not used (H4-M2). `fiscalize_by_order_type.delivery` default true for new docs; **existing branch documents keep `false`**, so the owner switches delivery fiscalization on at the pilot branch's Billing page after the 12-Q21 answer and before go-live (owner 12-Q35, H4-m10; G1-13 supersedes 05 Q17 for own riders; BL-5). COD invoices at settle. ⚠️ **Owner action now (12-Q21):** ask the branch's tax authority (PRA in the pilot) whether invoice-at-settle is acceptable, **before the gate date**; tracked in `docs/OPEN-QUESTIONS.md`. If refused → OQ-11 fallback: the COD key is closed at dispatch against a non-fiscal "Rider to collect" mode, and `SettleRider` swaps it for cash (05 row, specified only if needed).

### 3.11 Contact and money audiences

- `OrderContactSet` of a delivery goes **only to the placer's sockets**: 02b's audience function, for an `OrderContactSet`, looks up `orders.order_type` and **`orders.placed_by`** (the staff member; 1 read per frame, as 05's `BILL_SCOPE_OF`, `billing/index.ts:314`) and sends it only to sockets signed in as that staff member — cashier kiosks no longer get a delivery's contact unless the placer is signed in there (D4-m12) and catch-up filters the same way (row Q-1 h; D3-M15).
- **Rider money** (`TripDispatched` — its `shift_id` is the float's shift, omitted with no float —, `RiderSettled`, `RiderShortBooked` — `shift_id` = the settling shift —, `RiderShortRepaid`) goes to **05's shift audience** only (H4-m9) (the shift's owner and `close-shift-for-others` holders; `shiftAudience`, `billing/index.ts:334-336, 366-380`, reads `payload.shift_id`); `RiderShortWrittenOff` has no shift and goes to `close-shift-for-others` holders only (D5-m2, D6-n1). Delivery-screen devices get a contentless **`delivery_board_changed { bill_keys }`** frame and refetch Q1 (D3-M16).
- Q1 / Q2 carry no address or phone. `eta-preview` refuses a draft with contact fields **before** logging the draft (the draft parameter is redacted with `phone` / `q`, 13 row H-1 extended to `draft`; D3-m33).

### 3.12 Races

| Race | Resolution |
|---|---|
| Two dispatchers send one delivery | `already_out` |
| Re-send while a request is open / a key half-cancelled | `cancel_pending` / `partly_cancelled` |
| A refused-item comp still open when Settle is tapped | `NOT_SETTLEABLE { blocker: 'comp_pending' }` — the manager answers first (T5-m5) |
| A request approved while OUT | 409 at apply; stays open until withdrawn (blocks the day close, D5-M1) |
| Came back during a settle | settle re-checks → `NOT_SETTLEABLE` |
| Reopen after a rider settle | stays SETTLED (§3.2) |
| Late rider tap after a re-send | D-2 |
| Pending `rider_short`, then a change | S-7 |
| Queued delivery submit refused on replay | §8 Not sent |
| (L) door payment queued, then a cancel | §6.5 owed back |

---

## §4. Contracts

### 4.1 Consumes

| From | What |
|---|---|
| 02b | `SubmitOrder` (Q-1); `servedDrafts`; `LinePriceSet`; stage-1 remove; folded: `OrderPlaced`, `OrderCancelled`, `OrdersBilled`, `OrdersUnbilled` |
| 03a | the plan's group promises |
| 03b | `allPointsReady`; `screen_devices` step for the Ready alert |
| 03c | `printDocument`; 03c's `billPrinterFor` |
| 04 | `VoidItems` (`none` for the charge line), return-voids (V-1) |
| 05 | pre-gate reads `keyCashDue`, `deliveryChargeLocked`, `closeBlockers`, `ensureBill` delivery arm (BL-0); `AddPayment`, `CloseSplit { print_receipt: false }`, `ReturnFromInvoice`, `RecordReturnRefund`, `CarryOverOrders`, shifts fold (BL-1 – BL-5); folded: `BillOpened`, `InvoiceIssued`, `InvoiceCredited`, `ItemsReturned` |
| 13 | `customerOfPhone`, `linkCustomerAtSubmit({ known })`, `savedAddress`, `addressDrafts`, `writeCustomerTexts`, `blacklistState`, `blacklistDrafts`, `addressUsedDrafts` (13 v0.9 §4.2; 12 never calls `contactVisible`, H4-m6) |
| 01a | `delivery` snapshot key (A-1) |
| 01d | kinds `blacklisted_cod`, `rider_short`; `AnswerRequest.decision_values` (D-1 b); `AlertRaised` v10 (13 D-1) |

### 4.2 Exposes

`deliveryCharge` (`@pos/domain`); `deliveryStateOf(tx, order_ids)` (1 read; 05 desk, 02b open-orders, Z); events `packages/events/src/events/delivery/*.v1.ts`; queries Q1–Q3; **`eraseCustomerDeliveryTexts(tx, customer_id)`** (deletes `delivery_texts` address / landmark rows of that customer's delivery roots, 1 statement; built in task 6; called by 13 L-5; D5-m6).

### 4.3 Changes to other specs (numbers = next free at merge; each row names its target §; D3-m40)

| Row | Spec (§) | Change |
|---|---|---|
| **F-1** | Foundation §4.1, §6.2 | `stream_type` `'delivery'` (stream ids: root `order_id` for `DeliveryDetailsSet` / `DeliveryAddressSet` / `DeliveryDelivered` / `DeliveryCameBack` / `DoorPaymentRecorded`, `DoorPaymentOwedBack` (L); `trip_id`; `settlement_id`; `receivable_id` for `RiderShortBooked` / `RiderShortRepaid` / `RiderShortWrittenOff`; `alert_id` for the permit events; ⚠️ v1.5: `area:<area_id>` for `DeliveryAreaPauseSet`, `rider:<staff_id>` for `RiderMarkedIn` / `RiderMarkedOut`, root `order_id` also for `RiderSlipReprinted`, `DeliveryPayPlanSet` — no new `stream_type`). §6.2 gains §9's codes (no bump needed). |
| **A-1** | 01a (delivery config, new §) | Cloud DDL (D3-M22): `delivery_settings (branch_id PK, tenant_id, enabled, default_charge_minor, float_max_minor, updated_at)` — **stored in minor units**, the owner app enters major units × 10^exponent; `delivery_areas (area_id PK, tenant_id, branch_id, name, travel_ms CHECK 0–7 200 000, min_order_minor NULL, is_active, sort)`; `delivery_charge_rules (rule_id PK, tenant_id, branch_id, position, area_id NULL, min_amount_minor NULL, max_amount_minor NULL, charge_minor ≥ 0, CHECK (min < max when both))`; **`delivery_charge_item (tenant_id PK, item_id, name, tax_class_id NOT NULL, category_id)`** — per tenant; the category is a per-tenant system category `delivery_charge`. Routes `/v1/admin/delivery/charge-item` (tenant) and `/v1/admin/branches/:id/delivery-{settings,areas,charge-rules}`; `config_audit` entities; snapshot key `delivery` (branch settings + areas + rules + the tenant's charge item). Errors `422 DELIVERY_CHARGE_TAX_CLASS_REQUIRED`; rule bounds → `400 VALIDATION_FAILED` (path). Owner confirms the defaults on first enable. |
| **B-1** | 01b (catalogue, defaults) | `dispatch-delivery` (orders, `branch`, allowed-only); `deliver-orders` (orders, `branch`, allowed-only); `settle-rider-cash` (bills, `branch`, allowed-only, not money) — the three keys land in **13's task 1d** (frozen v10 list). **Owner keeps every permission** (`PERMISSIONS.map(allowed)`, test `[05 #90]` stays green; its hard-coded Manager exclusion list (`apps/cloud/test/default-roles.test.ts:147`) gains `deliver-orders` (D5-m7)); **`MANAGER_EXCLUDED` gains `deliver-orders`** in the same commit (`default-roles.ts:31`); the rider picker excludes anyone holding `dispatch-delivery` (R-1). **Rider role:** `roles_default_key_check` widened with `rider` (cloud, `0022` pattern), `DefaultRole.name` + seed "Rider" (`deliver-orders` only; idle TTL 4 h = the cloud CHECK cap); backfill + `directory_version`. Defaults: owner (all), manager and cashier `dispatch-delivery`, `settle-rider-cash` (owner 12-Q26, D4-M7). |
| **D-1** | 01d (kind registry, `AnswerRequest`) | ⚠️ v1.5 DR-16: + kind `blacklist_request` (not a manager-request kind, never blocks the day close). (a) Both kinds in **05's request-kind shape** (`billing/kinds/index.ts` `requestKind`; D4-M3): family `urgent`, `closes_on: 'owner'` (closed by the answer or the requester's withdraw; **both kinds are appended to `MANAGER_REQUEST_KINDS`**, so an open one shows on the manager strip, bell and X "waiting" list and **blocks the day close** through 05's `requests_open` — owner 12-Q28, D5-M1), labels `{ card: 'alert.<kind>.card', lock: 'alert.<kind>.lock' }`, `right: { mode: 'holders', permission }`, `answer_elsewhere: true`, `needs_pin` as 05's. **`blacklisted_cod`** — subject stream `customer` / `customer_id`; right holders of `blacklist-customer`; values `{ customer_id, requester_id }`; details `AlertDetailsBase.pick({ identifier, quantity, reason })` = masked name, open entries, newest reason code (no phone, no full name). **`rider_short`** — subject stream `shift` / `shift_id` (the settling cashier's drawer shift, as 05's `petty_cash`; D5-n5). A shift close leaves an open `rider_short` open (05's shift close obsoletes only petty kinds, `shift-close.ts:228-231`; the rider still holds the cash); the re-send settles on the caller's current shift; `RiderShortApproved.shift_id` is the raising shift (D6-n8); right holders of `close-shift-for-others`; `beneficiary_staff_id` = rider; values `{ rider_staff_id, requester_id, shift_id, attempt_id, order_ids, trip_ids, given_minor, should_minor, short_minor, short_reason_code }`; details `AlertDetailsBase.pick({ identifier, amount, counted_minor, expected_minor, reason })` = rider name, short, given, should, reason code; the cashier's note is shown to the approver through a new additive field **`RequestToAnswerRow.note_now?: string ≤ 200`** (01d, `alerts/queries/requests-to-answer.ts`), filled for `rider_short` only as a `CASE a.kind WHEN 'rider_short'` column joining `delivery_texts (attempt_id, short_reason)` in the query's own `OPEN_SQL` (**+0 statements**, as 05's `MONEY_NOW_COLUMN`), emitted only on rows where `can_answer` is true — never to the requester or an informed / read-only row — and never stored on the alert (D5-m8, D6-m3); built in task 10. No new detail fields, so `AlertRaised` stays as 13's v10. Validity: a `blacklisted_cod` approval is usable only on its business day (checked at use); an open request never survives a day close, because it blocks it. (b) **`AnswerRequest.decision_values?: { book_as_owed: boolean }`** (R29 additive on the command and its answered event), allowed only for `rider_short`, required when approving it; `AnswerFacts` passes it to the kind's apply. (c) `AlertRaised` v10 = 13 D-1. |
| **Q-1** | 02b (§3.1, §3.2, §3.11, §6.x) |  (a) **Hub migration rebuilding `orders`** (columns as `0013_orders.sql` + every later ALTER **through `0045`** — incl. `0038` held, `0039` `ready_at_ms`, `0041` served-by, `0044` served-refunded —, CHECK `order_type IN ('dine_in','takeaway','parking','delivery')`, every index recreated, plus `orders_token_delivery (business_date, token) WHERE order_type = 'delivery'` and `orders_token_other (business_date, token) WHERE order_type <> 'delivery'` for `nextToken`; the `orders` checkpoint deleted) (D3-m16, D3-m40); (b) `nextToken` with `AND order_type = 'delivery'` / `<> 'delivery'` (two statements of the same shape, one chosen); (c) §3.1 row `delivery` (`table_key` / `bill_key` `'delivery:' + root`; **additions take the root's `table_key`**, unlike takeaway — §2, D4-m18); `hold` and `bill_order_id` refused for delivery; `billKey()`, `additionTarget` accept delivery; the fold keeps delivery (`projection.ts:239`) and the tests pinning "delivery refused" are replaced; (d) payload §6.1 #1; `OrderContactSet` from `delivery.phone` / `customer_name`; `hashOmit` `delivery.customer_name`, `delivery.address_text`, `delivery.landmark`, `delivery.note`; (e) charge line (CH-1); (f) `LinePriceSet` + its consumers mirroring `LineWeightSet` (`orders/projection.ts:41, 125`, `orders/audiences.ts:28`, `orders/open-order-bill.ts:20,40,42`, `tables/projection.ts:441`, `ws/point-catch-up.ts:42`, `ws/kds-catch-up.ts:80`, client refetch lists; `print/tickets-projection.ts` also consumes `LineWeightSet` — `LinePriceSet` is **not** mirrored there, the charge line has no ticket; T5-n2); (g) `servedDrafts` export in `orders/exports.ts`; (h) contact audience lookup + catch-up (§3.11); (i) `eta-preview` draft without contact, refused before logging; (j) annex A; (k) estimated-served tick skips delivery; (l) queued delivery submit refused on replay → Not sent; (m) `LineDetailSchema.order_type` on the wire (`ws.ts:119`) accepts delivery (D3-m39). (n) **`CompLine` and its `apply`** (`orders/comp-kind.ts`, line guard before the grant split at `comp-line.ts:190`) refuse `409 DELIVERY_BILL_FROZEN` on a delivery key **while OUT only**; on a DELIVERED key the grant decides as everywhere — a manager comps directly, a cashier's tap raises the comp request a manager approves (the refused-item path, CH-5). This row owns the comp freeze; task 9 (T5-m11, R5-m3). |
| **K-1** | 03b, 05a | `allPointsReady(tx, order_ids)` (1 statement); point routing for delivery; `ROUTING_WARN_ORDER_TYPES` + delivery (⚠️ v1.4 12-Q38, owner 2026-12-20: the delivery rows of `routing_gaps` only while `delivery.enabled`); identifier `DELIVERY D12`. **Ready alert (D4-M2):** reuse `ready_to_serve` — `ReadyToServeValues.counter_screen` widened to `z.enum(['takeaway','parking','delivery'])` (kind-owned values; an added enum member keeps every stored value valid, so no event version), `SCREEN_KEYS` + `'delivery'` (row S-1), `CounterScreen` + `'delivery'` and `counterScreenOfOrder` returns it for delivery (`kds/order-screens.ts:9, 40`), `bag-ready.ts:143` `counterScreen` accepts delivery, `readyExcludesStaff` lets `dispatch-delivery` holders through (not only `take-order`). **Bag-ready (D5-M3):** `FACTS_SQL` (`bag-ready.ts:34-44`) joins a bag's orders by token for `delivery` as for `takeaway` (same type only), and **the bag key carries the order type for delivery** (`bag-ready.ts:221` builds `token:delivery:${business_date}:${token}` from the `'m'` rows' `point_id`, which alone gains the `delivery:` part — the key template is not changed as well, so it never reads `token:delivery:delivery:…`; D7-n2), because tokens are counted per type and takeaway #12 and D12 share a number (D6-M2); so a root and its additions are one bag and raise **one** alert when all are ready; `counterInput` (`:368-377`) uses ID-1's `{ kind: 'delivery', token, date }` and `table_code` `D12` instead of the takeaway / parking branch; the line JSON of `ORDERS_SQL` (`bag-ready.ts:59-64`) gains `'item', l.item_id`, and lines whose `item_id` = the snapshot's `delivery.charge_item.item_id` (memory, 0 statements; D6-m1) are left out of `stationLess` (`:250`) and of the card lines (`:358`), so the charge line never shows on the card or holds the bag behind the pickup gate. **Pass card (H4-m4):** `NO_STATION_SQL` (`ws/point-catch-up.ts:89-94`) and its live-frame path skip the charge line by `item_id` as above. The kind's shared 2× walk-to escalation **is accepted** for delivery (the dispatcher walks to the Pass, which is what the escalation means). Closed by the served-at-dispatch drafts. |
| **P-2** | 03c, 03b | **Kitchen Paid / Not paid (owner 10 Dec):** the delivery kitchen ticket and the delivery bag on the Pass card show **PAID** or **NOT PAID** (from the key's paid state at print / at frame time; 0 extra statements — the Pass already reads the order's bill state for takeaway). **Display only: it never blocks cooking, Ready, the Pass hand-over or dispatch** (R-2 alone decides dispatch). 03c v1.0.39, 03b v1.0.49; tests 48, 13. |
| **P-1** | 03c | `kitchen-delivery` golden: `DELIVERY D12`, area line, no rider line, **the customer's name is not printed** on the kitchen ticket (D3-m37); rider slip and settlement slip docs + goldens; `print/render/jobs.ts:272-276` delivery identifier, `:434` who-line; unprinted rider-slip jobs purged at day close. |
| **S-1** | 05a | `SCREEN_KEYS` + `'delivery'` (`packages/domain/src/screens.ts:4`), offered on `cashier_kiosk` and `tablet` (`screensOffered`); desk rail Riders when enabled; (L) `device_type 'rider'` in the hub `devices` CHECK (table rebuild). |
| **C-1** | 13 | Rider slip and `my-trips` show full address and phone for the rider's own deliveries; **13 v0.8 L-5** erases the `address_text` / `landmark` rows of that customer's delivery roots in `delivery_texts` on `ArchiveCustomer` (12 export `eraseCustomerDeliveryTexts(tx, customer_id)`; D4-m16); `customerOfPhone` returns `{ customer_id, name }` (D4-m11). |
| **V-1** | 04 | Disposition `none` only for a charge line; return-voids export (refund 0, 04's dispositions) for 05's return apply; `VoidItems`, `RemoveComp` refuse with `DELIVERY_BILL_FROZEN` during the freeze; identifier arm (`voids/identifier.ts:32-37`). |
| **AU-1** | 04 | ⚠️ v1.5 (04 v1.0.13): + `delivery_area_paused`, `delivery_area_resumed`, `rider_slip_reprinted`, `delivery_pay_plan_changed`, `rider_marked_in`, `rider_marked_out`, request pair `blacklist_requested` / `blacklist_request_approved` / `blacklist_request_rejected`. Actions + maps: `delivery_came_back`, `delivery_address_changed`, `delivery_marked_by_desk` (L fallback), `rider_settled`, `rider_short_booked`, `rider_short_repaid`, `rider_short_written_off`, `delivery_charge_set`; request pairs for both kinds. |
| **H-1** | 00 HPA | `HANDLER_CHECKED_COMMANDS` gains `MarkDeliveryDelivered`, `MarkDeliveryCameBack`, `RecordDoorPayment` (L) (`registry.ts:36`; D3-m3); the URL redaction (13 H-1) also covers `draft`. |
| **BL-0** | 05 (pre-gate: reads and a type arm, no money; D3-M8) | `BillOrderType` + `'delivery'` and the `ensure-bill.ts:27, 225` arm; exports `keyCashDue(tx, bill_keys)` → per key `{ bill_id \| null, cash_due_minor, dues_by_mode }` (Σ open `splits[].cash_due_minor`, 1 statement), `deliveryChargeLocked(tx, bill_key)` (billed or live payment, 1), `closeBlockers(tx, bill_keys, { device_id, now, buyer_keys })` (the hold check needs the caller's device and time; the directory is in memory; D6-n3) (every `CloseSplit` refusal as a code incl. `held_elsewhere`, 1; parity-tested), **`branchCanCredit(tx)`** (the branch fiscal adapter can issue credit notes, from the outbox doc's `canCredit`, 1; D4-m8). **`WaiveBuyerId.order_id`** (additive, xor `bill_id`, `.strict()` kept): resolved through `ensureBill({ order_id })`, which drafts `BillOpened` (and any rule `ChargeApplied` it applies on open) in the same transaction, **before** `BuyerIdWaived` or the request, and takes no hold; no payment moves (D6-M1, D7-m1, D7-n1). |
| **BL-1** | 05 | `ComputeLine.discountable` everywhere (CH-3); the freeze in discount, comp removal, return, reopen, payment removal, desk payment and charge paths (the comp itself is 02b's, row Q-1 n). |
| **BL-2** | 05 | `PaymentAdded` additive `collected_by_staff_id?` — the rider on every #8 payment, door-paid wallet payments included (T5-m7). |
| **BL-3** | 05 | `RETURN_REASONS` + `delivery_came_back`, `delivery_cancelled`; request-level `disposition` from 04's set (default `wastage`); the return apply appends 04 return-voids for unserved units of a delivery. |
| **BL-4** | 05 | `SettleRider`, `RepayRiderShort` (cash in; `moneyShiftOf` with a drawer); `CloseSplit` option `print_receipt: false`; zero-due close without a payment line; `SHIFTS_EVENT_TYPES` + `TripDispatched` (−float), `RiderSettled` (+`drawer_delta_minor`), `RiderShortRepaid` (+amount); Z sections (below); **the shift paper and the X gain rider rows** "Rider floats out", "Rider cash back (floats − short + extra) = Σ `drawer_delta_minor`" (T5-m8), "Rider short repaid", so takings and expected cash add up (H4-m8); the shift audience for rider money (§3.11). |
| **BL-5** | 05 | `fiscalize_by_order_type.delivery` default true for new docs; existing docs keep theirs — the pilot switch is a go-live checklist item (12-Q35); a branch whose adapter cannot credit → delivery is COD-at-door only (CH-5, §3.3). |
| **BL-6** | 05 | Billing order-type inventory, annex A. |
| **BL-7** | 05 | `serviceChargeRateFor(sc, 'delivery')` returns **0** for every scope (`every_bill`, `dine_in`, absent) — no delivery bill opens with a rule service charge (owner 12-Q32, H4-M2); the owner Billing page's "Every bill" option gains the hint "(never on delivery)" (`BillingView.tsx:292-294`, task 11; T5-n4). |
| **G-1** | — | (removed in v0.7: 05's `requests_open` covers open delivery returns; D5-M1) |
| **ID-1** | domain / events | `Identifier` + `{ kind: 'delivery', token, date }` (`kds.ts:5-8,16`, `ws.ts:108-112`) + renderers. |

⚠️ v1.6 (task 10, developer 2026-12-20): the fields these lines and §3.9's warnings come from are **05 v1.0.102 rows DZ-1 – DZ-6** (`ReportDocInput.delivery`, `XReportLiveView.delivery_open`, `ShiftView.rider`); paid at door by mode waits for the door payments (task 12). **Z report (BL-4):** **Riders** — per shift and day: floats out (by `float_shift_id`), floats returned (by `shift_id`, "from {date}" when earlier), COD collected (Σ cash due settled), **paid at door — {mode}** (Σ #8 wallet payments; T5-m7), short as loss, short booked as owed, **owed repaid** (by `shift_id`, from `rider_receivable_moves`), **owed written off** (by `business_date`), extra; trips, delivered, came back, average order → delivered minutes. **Delivery open** — paid OUT, **refunds owed**, **cancelled deliveries with money held** (net paid ≠ 0), open floats with age, **open rider receivables** (open returns and open `rider_short` cannot exist at a Z — they block the close — and show on the X instead; D6-m2) with age (D3-m13).

> ⚠️ v1.6 (QA 2026-12-21, R3-13): the screens read the same rider money as the paper. (1) The close screen passes the shift's `rider` to `shiftCashLines` and shows "Rider change money out" (−), "Rider cash back", "Rider short repaid" (non-zero only) — 05 DZ-5 as written; it had left `rider` out, so a written-off short showed as "Advances returned −120". (2) The Reports screen shows the Z / X's **Riders** and **Delivery open** cards (05 DZ-4's lines, as QA18-9 put the paper's wallets on screen; "change money", never "float", R5-49). (5) A credit with return reason `delivery_cancelled` / `delivery_came_back` reads its label, never the code.

> ⚠️ v1.6 (QA 2026-12-21, R3-01): the Pass card of a delivery bag says **Delivery** (K-1's identifier `DELIVERY D12`), never "Takeaway"; the Pass filter chips are unchanged (a delivery still counts under Takeaway) until the owner rules on a Delivery chip.

> ⚠️ v1.6 (QA 2026-12-21, R3-03): DR-3's float hint as built: the load check shows "Customers need Rs N change" (Σ `change_minor` of the picked keys, up to Rs 500) and its change money **starts there**, capped at `float_max_minor`; over the cap it warns "Customers need Rs N change — the most change money is Rs M. Send fewer bags, or tell the rider." The cashier can still step it (R-4: the float stays the cashier's number; the hub's cap check unchanged).

> ⚠️ v1.6 (QA 2026-12-21, R3-15): Q1's `token_label` follows 02b QR2-3 (owner): a key carried from an earlier session keeps its date — `D3 2026-12-21` — **also when the day was started again on the same date** (its root placed before the open day's `opened_at`); D-tokens restart per session as takeaway tokens do (02b O12-QA22), so the new session's D3 and the carried D3 read apart (the board shows "D3 · 21 Dec").

> ⚠️ v1.6 (QA 2026-12-21, R3-17): the drawer's additions (§8, 02b `adds_to_order_id`) are the key's orders from 02b open-orders **and** from the key's bill lines (05 bill view `lines[].order_id`): once the key is paid its orders are billed and leave open-orders, and the drawer must still list every line the bill charges (no extra query; the bill is already read).

> ⚠️ v1.6 (QA, owner 2026-12-21, D-5 → R3-01): the Pass gets its **Delivery** chip (All / Dine-in / Takeaway / Delivery / Parking): a delivery bag counts under Delivery, no longer under Takeaway (was 12 v1.4 / 02b Q-1 (m)). Client only; the bag keeps the takeaway bag steps (P-2, DR-8) and its counter steps read it as takeaway as before.

> ⚠️ v1.6 (QA, owner 2026-12-21, D-3 → R3-10): the device's queued orders (takeaway / dine-in; a delivery is never queued) are also sent **as soon as the hub's reads answer again** after failing while the socket stayed up — besides the next Send, a reconnect, a catch-up and a sign-in (02b §8 Queue). Client only; no gap or rate limit on this drain (the screens' re-read keeps 00 CR-6's).

> ⚠️ v1.6 (QA, owner 2026-12-21, D-2 → R3-02): the owner view's order-type split gains a **Delivery** row: 07 `sums.money.order_type.delivery?` (sales − credits, bills; optional — a doc built before it reads Rs 0), so Dine in + Takeaway + Parking + Delivery = Sales. `OwnerDaySchemaV1` and its pinned shape change in place under 07's pre-release clause, as FB-O1 did: **deploy the cloud before hubs that write it**. Home and Sales show the row (hidden at Rs 0, Q07-73). This replaces R3-02's "in no order-type row".

> ⚠️ v1.6 (QA, owner ruling R-5 → R3-12 (3)): throwing a held order away (the Held drawer's trash, the Held list's Discard) asks first — "Throw away this held order?" with its items; Cancel keeps it. Client only (02b §8 Held).

> ⚠️ v1.6 (QA, owner 2026-12-21, D-4 → R3-13 (4)): owner ruling R-2 — the day / shift reports show the **delivery charges** as their own line, not inside item sales: 05 row **DZ-7** — the X / Z gain `sales.delivery_charge_minor` (Σ the delivery-charge lines, after discount), printed and shown as "Delivery charges" under "Net sales (items)", which (with Gross) then excludes them; optional on the Z (no event version), +0 statements (read with the invoice rows already loaded). The shift paper prints the shift's delivery charges on their own line after the count (a memo; never in the cash sums).

> ⚠️ v1.6 (QA, owner ruling R-3 → R3-11 (1)): switching language keeps the open order on screen — the shell's remount for the new language is no leaving, so nothing is held (02b §8 Held). Also QA 2026-12-21: a blacklisted caller's order shows no "Send · pay later" and F9 does nothing (R-2 `cod_blacklisted`, R3-07 (3)); the pay-first panel shows the stored ready time (R3-07 (4)); delivery request cards read their reason in words (R3-06, R3-09 (3)); a picked chip looks picked (R3-09 (1)).

> ⚠️ v1.6 (QA, owner 2026-12-21, D-10 → R3-08): owner ruling R-1 is **replaced** — a paid delivery's cancel (D-6) or return is refunded by **any active payment mode** the cashier / manager picks at the desk give-back, not only cash from the drawer: 05 row **D-10** (05 v1.0.103) — `RecordReturnRefund { return_id, mode_id?, reference? }` (additive optional fields, no event version); a card refund asks for the card machine's code like a card payment; the books follow the chosen mode (a cash refund reduces the drawer, a card refund the card total, and the reports show it under that mode). The give-back screen shows how the bill was paid ("Paid by Card · Rs 1,040") and picks no mode by default. The D-6 sheet no longer says the money goes back "in cash from your drawer". Credit notes keep the existing numbering; tax unchanged.

> ⚠️ v1.6 (QA, owner 2026-12-21, D-6 → R3-04): the rider note (#1 `delivery.note`) shows on the Delivery screen too — in the drawer ("Rider note: …") and on the order screen's read-back — besides the rider slip, which keeps printing it unchanged. Q1 gains `rider_note?` on Delivery-screen devices only (DR-1's full fields), read inside statement 1 (+0 statements).

> ⚠️ v1.6 (QA, owner 2026-12-21, D-9 → ruling R-4, R3-12 (2)): 05 open-bills rows of a delivery key gain `delivery_pay?: 'desk' | 'door'` — `door` = cash at the door while the key is WAITING or OUT (with the kitchen or the rider), else `desk` (pay first, or the rider is back) — read inside statement 2 (+0 statements). The Cash desk tab badge counts the To pay rows that are not `door`; the rail's To pay list is unchanged.

> ⚠️ v1.6 (QA 2026-12-21, R3-19 (3)): Manager tools › Today so far shows the X's **Riders** card too (05 DZ-4's per-rider lines, zero lines left out, trips) — the same list as the Reports screen (`riderMoneyLines`); no new read.

> ⚠️ v1.6 (QA 2026-12-21, R3-19 (4)): the load check's words say the customers' **exact** change need ("Customers need Rs 8,480 change", Rs 90), and the over-the-cap warning compares that need; only the change-money stepper starts on the Rs 500 step above it (R3-03).

> ⚠️ v1.6 (QA, owner 2026-12-21, D-12 → R3-16): 05 FB-8's "one button **Final bill** (today's Close label renamed)" with no tax adapter applies to **every** close button: the takeaway pay panel ("Final bill" + small "print receipt"), the desk's Paid (cash / card "print receipt", a wallet "to verify · print receipt", a split "Final bill · Person n") and the rider settle ("Final bill" + small "Settle · n orders"). With an adapter the Final with {AUTHORITY} / Final bill choice and the buttons' own words stay as built (FB-12). Labels only; no payload change.

> ⚠️ v1.6 (QA 2026-12-21, R3-07 (2)): the delivery order screen's key hints say what the keys do (§8 F8 / F9 row unchanged): cash at the door "F9 Send" (F8 Send & pay is pay-first only, canPay); a pay-first that must pay (R-2 `cod_blacklisted`) "F8 Send & pay" only; a chosen pay-first both.

> ⚠️ v1.6 (QA 2026-12-21, R3-07 reopened): a caller who must pay first (R-2 `cod_blacklisted`, no permit) is submitted with `pay_plan: 'prepaid'` (#1) and pays through the pay-first sheet; the client had sent `cod`, which the hub refuses without a permit (409 `DELIVERY_PREPAID_ONLY`, unchanged), so a blacklisted caller could not order at all.

> ⚠️ v1.6 (QA 2026-12-21, R3-20): the R-5 "Throw away this held order?" ask is the staff screen's own dialog (scrim, box, Cancel / Throw away buttons), not the owner pages' unstyled confirm.

> ⚠️ v1.6 (QA 2026-12-21, R3-09 (4)): Write off and Repay name the typed amount on their button, greyed while it is refused ("That is more than he owes") — never "Write off Rs 0".

> ⚠️ v1.6 (QA 2026-12-21, R3-11 (3)): in the §8 read-back each amount and the door time is a left-to-right island (Unicode LRI … PDI), so an Urdu line reads "ڈیلیوری Rs 150. Rs 870 نقد" in order; the words are unchanged.

> ⚠️ v1.6 (QA 2026-12-21, R3-11 (2), round-2 #42): in Urdu the person menu's two-line items and the drawer's two-line offer buttons get a Nastaliq line height (1.8) and room, so their lines never overlap.

> ⚠️ v1.6 (QA 2026-12-21, R3-12 (1)): §3.11's `delivery_board_changed` frame also goes after `DeliveryAreaPauseSet` (pause or Open again), with `bill_keys: []` (it touches no key) — the board and the order screen's area picker refetch Q1 `paused_areas` at once (were stale until the next phone lookup). Memory only, 0 statements.

> ⚠️ v1.6 (QA, owner 2026-12-21, D-13 → R3-19 (1)(2)): owner ruling D-13 option A — the shift paper and the close screen show the rider money as **separate lines**, not DZ-5's net "Rider cash back": in the sum "Change money out" (−), "Change money back", "Rider short" (−), "Rider extra", "Rider short repaid"; as memo lines (never in Expected) "Riders handed in" (gross, all the cash the riders gave at settles into the shift), "For bills, in Cash taken" (the COD cash already inside Cash taken) and "Rider short written off" (the shift's settles' shorts approved as a loss or later written off). Riders handed in = For bills + Change money back − Rider short + Rider extra; **Expected cash unchanged** (05 v1.0.103 row **DZ-8**: optional `rider` fields, +0 statements, no event / migration / error code). Owner D-16: the close screen also shows DZ-7's "Delivery charges" as a memo line.

> ⚠️ v1.6 (QA, owner 2026-12-21, D-16 → R3-13 (4)): "Delivery charges" (05 DZ-7, D-4) shows as its own line on these screens: Manager tools › **Today so far** (under Net, from the X's `sales.delivery_charge_minor`), **Closed days** (the day report body, for a day closed on a build with DZ-7 — a day closed earlier has no field), and the **shift close** screen (from the counted shift's `delivery_charge_minor`); the printed shift paper and Z/X as DZ-7.

> ⚠️ v1.6 (QA, owner 2026-12-21, D-14 → R3-08): following D-10, the give-back of a **reopened** bill whose new total is lower than what was paid also goes back by **any active payment mode** the cashier picks (no default), not only the mode that paid: 05 row **D-14** (05 v1.0.103). The give-back screen shows how the bill was paid, a card asks for the card machine's code, the drawer moves only for cash and the reports show the refund under the chosen mode. Compute: each mode's refund due is the bill's whole over-paid amount (no longer capped at what that mode paid); nothing else in compute changes. No new error code, event or API change.

> ⚠️ v1.6 (QA, owner 2026-12-21, D-15 → R3-07 (5)): owner ruling D-15 option A — a separate **"Delivery charge"** row under "Items" on the cash desk's bill column, the staff bill screen and the printed receipt (QA: paid bill S000001 showed "Items Rs 1,520" with the Rs 150 charge inside). **Built on the client from the existing charge line; the hub bill summary (05 §6.1 `summary` / `summary_by_mode`, `rows[].kind 'items'` = Σ the parts' `subtotal_minor`) is unchanged, no new field.** The charge line (CH-1) is the bill view `lines[]` entry of a `delivery` bill whose name is the snapshot's `delivery.charge_item.name` and that has no parent line (a view line carries no `item_id`; the line keeps the name it was built with). **Desk** (`BillCol`): the summary's `items` row is shown as two rows — "Delivery charge" = Σ those lines' `base_minor`, in whole currency units, "Free" when 0 (a comped or free charge), and "Items" = the hub's `items` row − it — so the rows above the total still add up to the hub's total; nothing else moves (CH-3: the discount and service rows never held the charge; a split bill reads the whole bill's summary; a paid / closed bill reads the invoiced base; a returned bill's credit notes stay below the total). **Staff bill screen** (`BillScreen`, per split): "Subtotal" = the split's `subtotal_minor` − the split's charge, then "Delivery charge", when the split's charge is known exactly — the bill's only split, an item split whose plan holds the charge line (its units' share of the base), or the remainder beside item splits only; an amount / equal split keeps one "Subtotal" (its share of the charge is the hub's pro-rata). **Receipt** (and its reprint): 05 row **D-15** (the invoice lines carry `item_id`). A charge item renamed in the owner app after the order leaves that bill's line unmatched on the screens: one "Items" row, as before.

> ⚠️ v1.6 (QA 2026-12-21, R3-14 (1)): on the delivery order screen a caller's open deliveries (up to 3 "already open" banners) sit in their own box of capped height that scrolls, so the cart's lines stay in view.

> ⚠️ v1.6 (QA 2026-12-21, CH-3; found with D-15): the desk discount sheet's percent preview takes the percent of the bill's subtotal LESS the delivery charge line (the same base the hub discounts); the new total stays the hub's preview.

> ⚠️ v1.6 (QA, owner 2026-12-21, R3-08 leftovers): 05 v1.0.103 row **D-10b** — (a) the refund mode chips show the picked one (the desk's selected look); (b) after a give-back the desk's paid panel shows **"Refunded · Card · Rs 650"** under the credit note (the approval code small, on staff screens only) and the printed credit note "Refunded - Card  Rs 650", never the approval code (owner correction 2026-12-21); (c) checked, no change: Today so far's **"Voids · 1 · Rs 0"** after a paid delivery cancel is the return's **return-void** (D-6, 04 V-1: each returned unit not served yet, the delivery charge line included (disposition `none`), as an `ItemVoided` with `refund_minor: 0`), which 05 R-83 (4) counts like every `ItemVoided`, in units; a discarded held draft is device-only (no event) and counts nowhere. Whether return-voids should leave the Voids row is an owner question.

> ⚠️ v1.6 (QA 2026-12-21, R3-21 MAJOR): the board drawer's **Add items** draft (`{ lines: [], adds_to }`) is a cart to keep: the order screen restores it ("Adding to D3", items go onto D3's bill) and never removes it as blank; one left with nothing added is removed at the page's start, never held as an empty order (02b DN-B83).

> ⚠️ v1.6 (QA, owner 2026-12-21, D-17 → R3-09 (2)): owner ruling D-17 option A — Q2 `rider-cash` gains, per rider, the **optional** field `short_today_outcome?: 'owed' | 'written_off' | 'loss'`, what became of today's short: `loss` = the manager approved it as a loss (`booked_as_owed = 0`); `owed` = booked as owed and its receivable still open; `written_off` = booked as owed and closed with a write-off (#10) in it. Present only when `short_today_minor > 0` and every one of the rider's settles with a short today has the same outcome; absent when they differ or the short was fully repaid (#9). Read by Q2's 5th statement (open receivables ∪ today's Σ short; today's settles LEFT JOIN `rider_receivables` on `settlement_id`): **statements stay 5**; no event, migration, error code or other API change. The desk rider sheet reads **"Short today Rs 120 · owed"** (or "· written off" / "· loss"), so the same money beside "Asad owes Rs 120 from 21 Dec" is not read as two debts; without the field the line stays "Short today Rs 120".

> ⚠️ v1.6 (QA, owner 2026-12-21, D-19 → R3-08 (c)): owner ruling D-19 option B — a delivery return's **return-voids** (the `ItemVoided` its approval writes for the units not served yet, the charge line included, `refund_minor: 0`; told apart by their `alert_id` being a `bill_returns` row's) are **left out of the Voids line** on the X, the Z, Reports / Closed days and Today so far (after a paid delivery cancel Today so far no longer reads "Voids · 1 · Rs 0"); the return shows instead on a separate **Returns** line — count, amount refunded and the approving manager — on Today so far, the shift report (paper and close screen) and the day report (X / Z paper, Reports, Closed days). 05 v1.0.103 row **D-19**; this supersedes the "no change" of R3-08 leftovers (c) above.

> ⚠️ v1.6 (QA, owner 2026-12-21, D-18 → R3-22 MAJOR): **a page on an old build reloads onto the new one**. This amends foundation v1.21 §6.3 "Base" ("KDS and kiosk clients are served by the hub from the same build, so they cannot drift from it": a tab left open across a hub restart onto a new build does drift) and 05b M-13 ("tablets only"; "Kiosks, phones and `/kds/` do not reload"), pending the owner's next foundation bump. No new route, code on the wire, event or migration: the comparison is 05b H-1's `staff_build` (sha256 of the `/staff/` `index.html` the hub loaded at start), in non-guest `/health` and as the `/staff/` page meta `pos-staff-build`. (a) **Every `/staff/` page** (kiosk, desk, tablet, phone, Pass) compares its meta with `/health`'s `staff_build` at load, on each socket (re)connect, after each sign-in and every 10 min; the **KDS** (`/kds/` has no build meta, H-1 unchanged) takes the first `staff_build` it reads after load as its own and compares the later reads with it. Missing or empty on either side → nothing. (b) Differ → the page is **stale**. It reloads itself at the first **safe moment** — `/staff/`: no open sheet / dialog (`role="dialog"`, `alertdialog`, `aria-modal`, an open `<dialog>`) and an empty cart on the order screen; KDS: no open dialog and no station command waiting for its answer — checked every 2 s while stale. The kiosk's service worker serves navigations network first (SW-1), so the reload gets the new build. (c) Not safe → the banner **"New version — send this order, then reload"** with **Reload** (KDS: "New version — finish this, then reload"); the order screen's cart is its device draft (IndexedDB, 02b §3.12), so it survives the reload. A sign-out while stale reloads after the logout (M-13 as before). (d) While stale, every command from the page is refused **on the device**, never sent: the staff api and the KDS station api answer a local refusal `CLIENT_RELOAD_REQUIRED` (status 0, `details.local: true`, as `CLIENT_SESSION_WITHOUT_ACTOR`; never on the wire, not a §6.2 code) shown as **"Reload first — a new version is on the hub"** (the Send toast, the pay panel's refusal, the KDS row line), never a silent no-op; a queued entry replayed while stale stays queued for the new page. Sign-in and sign-out still work.

> ⚠️ v1.6 (QA 2026-12-21, D-19 follow-up; CI golden day 37 on ca09c715d): the paper guard's "Σ credit reasons = Credits" reads the reason rows only up to "Full refunds" / "Returns"; D-19's Returns line and its "approved by" rows are a view of the day's returns, never credit reasons.

> ⚠️ v1.6 (QA, owner 2026-12-21 09:31 answer 1, D-18): `CLIENT_RELOAD_REQUIRED` (426, client-only, `details.local: true`) is defined here and appended to foundation §6.2 and `@pos/domain` `errors.ts`; the hub never returns it.

> ⚠️ v1.6 (QA, owner 2026-12-21 09:31, R3-22 (2) no silent failures): **any failed command or request the user started shows a clear message on screen — no error is swallowed silently anywhere in the client.** A refusal, no answer, a thrown error, or a Send the screen will not act on each says why (a toast, the panel's own line, or the dialog); "nothing happened" is never an outcome. Silence stays only for background work the user did not start (draft store writes, the queue's drain, prefetch reads, polls, sound, storage), which never stands in for a command's answer. Guard: `apps/client/src/features/no-silent-failures.test.ts` refuses a `command(…)` / `enqueue(…)` whose failure is thrown away (`.catch(() => undefined | {})`, or `void` with no `.then`). No new error code, event, migration or API. **Root cause of the 07:19 silent Send & pay: not reproduced.** Ruled out: (a) the old client's 409 DELIVERY_PREPAID_ONLY (a blacklisted caller sent as `cod`, fixed by 8e1fd9059) — the 69f86d78b Send & pay path, run in a component test with the hub's 409, shows "This customer is blacklisted. Take the money first, or ask a manager." on every tap, and `errors.DELIVERY_PREPAID_ONLY` was in that build; (b) a different hub answer after the restart — the hub's submit path is the same in 69f86d78b and b0894e186 (that range changed only billing return-items, open-bills and the delivery board read); (c) a missing code chunk on the old page — the client has no lazily loaded chunks; (d) a stale "sending" from before the sign-out — signing out unmounts the order screen. Silent paths found on that screen and fixed: F9 for a must-pay-first caller returned with no word (and the old build's key hint still read "F9 Send · pay later" for that caller) → it says the blacklisted line; F8 where Send & pay is not offered (cash at the door; offline) → "Send & pay is for pay-first orders — press F9 to send" / "Payment needs the hub…"; a key Send the screen's guards refuse (the order not complete, a line problem, the day not open — the buttons are off, the keys were not) → "Not sent — the order is not complete. Fix what it shows, then send." Elsewhere: the delivery permit's Take back (WithdrawRequest) refused or unanswered → "Could not take the request back. Try again."; Send on a held round (SendHeldOrder) refused / needing the hub → the reason; a refused round's "Start a new bill" refused / needing the hub / failed → the reason, and the round stays in the queue log (it was discarded with the answer dropped).

> ⚠️ v1.6 (QA, owner 2026-12-21, D-18 attempt 2 → R3-22): **what QA's 10:37 restart test saw, from the QA hub's own `staff_sessions` / events (read only).** (1) **The hub restart ends no staff session.** Hamza's Pass session (1 h TTL, started 09:55:06) has no `SessionEnded` and is still open after the 10:36:17 `HubStarted`; the same at the 07:18 restart. The page came back on "Who is signing in?" because **the D-18 self-reload dropped the session token, which lives in page memory on every device but a phone** — as the specs say: 05b §2 "Session token in page memory only (00 §8.1); a reload signs the person out", 00 HPA §8.1 "`session_token` in memory only (app restart = log in again)", 05 QA6-32 (lead ruling 2026-12-02) "a shared kiosk tab keeps no sign-in over a page load"; only a phone keeps it (05 QD-8 R3-35, `sessionStorage`). **Usman's cashier session was not ended by the restart or the reload:** it ended `idle_timeout` at 10:10:02 (15 min TTL, last activity 09:55:00), 26 min before the restart (and at 07:08:09, 10 min before the 07:18 restart: the 07:19 "You were signed out"). (2) **So the cart was no longer open when the new build came:** the hub's idle end closed the session socket (4401) → the page signed out (sign-in screen, "You were signed out") → the order screen left and its busy mark with it, the cart kept as Usman's device draft. At the restart the reconnect's build check found a safe moment (sign-in screen, no sheet, no cart on screen) and reloaded, as D-18 (1) says; at page start 02b DN-B83 held the left draft ("Held 2 · held 10:3x by Usman"), so the cart survived (D-18 (2)) — it now waits in Held instead of reopening at Usman's next sign-in (DN-74). **Nothing in D-18's cart rule failed; no code change.** Pinned: a cart with lines across a hub restart (socket 1012, reconnect, new build) → the banner, no reload until the cart is empty (`StaffApp.native.test.tsx`); a tapped line or a draft that comes back marks the page busy, leaving the screen clears it (`OrderScreen.test.tsx`); a hub restart down longer than the TTL lets the session socket back in with the same token (`idle-pause.int.test.ts`). **Owner decision (not built):** QA's "a self-reload must keep the staff member signed in" contradicts the three rules above for kiosks and tablets; options: (A) keep the sign-in over a D-18 self-reload only (a one-reload hand-over in `sessionStorage`, checked with the hub's session read as R3-35), (B) no self-reload while someone is signed in on a kiosk / tablet (the banner, the reload at the sign-out — 05b M-13 as before D-18), (C) as built (the reload asks for the PIN).

> ⚠️ v1.6 (QA, owner 2026-12-21 18:47, D-21 → R3-22): owner ruling D-21 option A — **only the D-18 reload keeps the sign-in.** This is an exception to 05b §2 ("Session token in page memory only (00 §8.1); a reload signs the person out"), 00 HPA §8.1 ("`session_token` in memory only") and 05 QA6-32 ("a shared kiosk tab keeps no sign-in over a page load") for that one reload, pending the owner's next bump of those specs (they are not edited here). (a) Right before a D-18 reload — the self-reload at a safe moment **and** the banner's **Reload** (the person pressed it for the update, so it is a D-18 reload too) — a kiosk, desk, tablet or Pass page with someone signed in writes a **one-time hand-over** to `sessionStorage` (this tab only), key `pos-staff-reload-handover`: the sign-in (`/auth/pin` answer: session token, staff id, name, session id, roles, idle TTL), this `device_id` and `expires_at` = the hub clock (S47) + **60 s**. Never written elsewhere, never at any other reload (the reload after a sign-out while stale has no one signed in), never on a phone (it keeps its sign-in by 05 QD-8 R3-35 as before). (b) **At the page's start** the hand-over is removed at once, before any hub call (one load only), and used only when it is not expired (its `expires_at` is past the new page's hub clock), its `device_id` is this device's, and the hub's session read (`GET /queries/session` with the handed-over token, as R3-35) answers the session live **and** naming the same `staff.staff_id`; then the sign-in runs as after the PIN. Any miss — expired, another device, another staff member, a refusal (any `SESSION_*`), no answer — → the normal sign-in screen, nothing kept. (c) **Any other reload** (no hand-over: F5, a crash, a kill, the address bar) signs the person out as before; the hub's session expiry and the 15-minute cashier idle sign-out are unchanged (D-21 side 2). (d) **D-21 side 1 (DN-74):** a cart the page's start holds (02b DN-B83 "unsent orders are held first": every draft the last load left, neither held nor a first Send in flight) **reopens at that person's next sign-in on this page only when the load was a D-18 reload — the page start accepted that person's hand-over (b), which is the proof** (D-21: "a draft held by a reload"; CI golden service 40 on bf4aba550: a kill, a plain reload or a restart has no hand-over and keeps the cart held, as QA25T-2 / 02b DN-B83 say: the floor's "1 held"); the hand-over's sign-in reopens it by DN-74's rule: no tap, key or navigation since the sign-in finished → the newest one is taken out of Held and its order screen opens (dine-in by its table, as Held's Resume); the person acted first → it stays in Held (the floor's "{n} held", Held, Open orders show it). A restored unsent order with a Send in flight (DN-74 itself) goes first; one reopen per page start (the page start's first sign-in takes or drops its held list). No new route, error code, event, migration, permission or API change: the session read's `staff` block is the one the hub sends today.

> ⚠️ v1.6 (QA, owner 2026-12-21 05:31 ruling R-8, R3-15): **a new business day's D-number skips every D-number still open from an earlier day** — owner: "a new day's D-number SKIPS any D-number still open from an earlier day (e.g. if D1 and D5 are carried over, today's orders are D2, D3, D4, D6, …). One number = one open delivery on every screen and slip; no date label needed." Hub: 02b §3.2 step 9's delivery count (`nextToken`, D12) stays 1 + MAX(token) over the delivery roots placed since the day opened (O12-QA22), then steps past each number held by an open key (`delivery_keys.state` not `settled` / `cancelled`) whose root was placed before the day opened; a carried key closed (settled or cancelled) frees its number for later days. The same one statement (a recursive CTE), inside the write: **+0 statements**, no migration, no contract change. The carried key's date label (Q1 `token_label`, the earlier R3-15 note) stays where it already works (owner: keep or drop); no raw `2026-12-21` may show anywhere (client, separate).

> ⚠️ v1.6 (QA 2026-12-21, R3-24): **a delivery whose food is all returned is CANCELLED, as a whole-bill refund is.** §3.2's invoice rule counts the **food** units only: `delivery_invoices.units_total` / `units_returned` leave out the key's charge line (`delivery_keys.charge_line_id`; `InvoiceIssued.lines` / `ItemsReturned.lines` with that `order_item_id` are not counted), so "every unit returned" = every food unit returned. QA's D4 (Chicken tikka 650 + charge 250, the tikka returned) stayed WAITING with 0 items (board "In the kitchen", Late forever, the customer card's "already open · Add to D4"); now it is CANCELLED and leaves the board and Q1's open deliveries the way D5 (whole bill returned) does. ~~The charge is not touched~~ (superseded by owner D-22). **The charge comes back with the last food line (owner D-22, 2026-12-21 20:03, verbatim: "D-22: A — when the last food line of a paid delivery is returned, the delivery charge is refunded in the same give-back (by the mode the cashier picks, per D-10) and the order closes.")**: 05's one return computation (`quoteReturn`: the preview, `ReturnFromInvoice`'s ask and its approval's apply) adds the invoice's charge line (its units left) to a return on a delivery bill (`bill_key` `delivery:`) when, with this return, every food line of the invoice is returned and no other live sale invoice of the bill has a food unit left — so the same credit note, the same request amount and the same give-back (`RecordReturnRefund`, the mode the cashier picks, D-10) carry the charge, and the charge line gets its return-void (disposition none) with the food; the key is CANCELLED and its net paid reaches 0 once the give-back is recorded (no "money held"). A partial food return leaves the charge alone; Whole bill already had it. Read as one more column of `INVOICE_FOR_RETURN` (**+0 statements**); `return-preview` gains the optional `delivery_charge_minor?` (the charge's own part of the return, absent when the charge is not added; R29 additive), and the desk's return sheet shows it under Money back ("incl. Delivery charge Rs 250") before the ask. No event, no migration, no error code. Same fold, +0 statements, no event, no migration (the two columns' meaning narrows to food units; a key invoiced on an older build and returned after the upgrade keeps the old count until the projection is replayed). A return of the charge line alone no longer counts as "partly returned" for re-send (dispatch-trip's check).

> ⚠️ v1.6 (QA 2026-12-21, owner D-16 → R3-13 "Delivery charges" net): Today so far's "Delivery charges" sits next to "Sales after returns" (`net_after_credits_minor`) and follows the same rule: **sale-invoice charges − credit-note charges** of the X. A reopened bill's charge counts once (its reopen's credit note carries the charge line, the new close carries it again: +250 − 250 + 250), a returned / refunded charge is subtracted (a whole-bill refund's credit note carries it; the X counts a return's credit once its refund is recorded, R2-Q2, as Sales after returns). The X's report gains `credits.delivery_charge_minor?` (Σ the delivery-charge lines of the X's counted credit notes, from statement 1's existing column; absent when 0; R29 additive; **+0 statements**); Today so far shows `sales.delivery_charge_minor − (credits.delivery_charge_minor ?? 0)` when ≠ 0. `sales.delivery_charge_minor` itself is unchanged (the X / Z paper's sales section is over sale invoices, R-83 (1): Net + Delivery charges + service charge + tax + rounding = Total). **Not in the Z**: `ZReportIssued` is not changed, so a closed day's Today so far (read from its stored Z) still shows the sales-side figure — netting it there needs `credits.delivery_charge_minor?` on `ZReportIssued.report` (additive, as DZ-7 / D-19a): an owner decision. The shift's DZ-7 figure already counts a reopened bill once (live sale invoices only, `credited_by IS NULL`) and stays a memo of the takings paid into the shift (gross; a refund is its own "Cash back (returns)" / Returns line).

> ⚠️ v1.6 (QA, owner D-23 2026-12-21 20:03, R3-07 part D — client only): owner ruling "for a blacklisted number, money FIRST, then the kitchen"; D-23: "D now + A next". **D:** the pay panel of a delivery that must pay first (R-2 `cod_blacklisted`, no permit; a root, not an addition) has **no "Pay later"**; its close (X) asks **"Cancel this order?"** — **No, keep paying** stays on the panel; **Yes, cancel order** runs the unpaid cancel (D-5: nothing cooked → 02b `RemoveItems` of every line of the order with `reason { other, note }`; the hub takes the charge line with the last line and cancels the order, so the kitchen ticket goes at once), then the cart comes back as a draft (every line, option child and deal part with a new id; the cancelled order's D-number stays used). A refusal (a line already started: `ITEM_WRONG_STAGE`, no answer) keeps the panel with "Could not cancel the order: <reason>" (R3-22 (2)). While money is in flight or taken but not closed (`busy`, `not_closed`) the close is the old one. A chosen pay-first (not blacklisted) keeps "Pay later" (DR-7 can still turn it to COD). No new command, error code, event or API field.

> ⚠️ v1.6 (QA, owner D-23 2026-12-21 20:03, R3-07 part A — "send as held, kitchen only after payment"): a must-pay-first delivery reaches the kitchen only once it is paid. **Changes, for a NEW pay-first delivery only:** **§6.1 #1** — `SubmitOrder.hold: true` is accepted on a delivery **root** with `delivery.pay_plan: 'prepaid'` (still `400 VALIDATION_FAILED path hold` on a COD root or an addition; amends 02b Q-1 (c) "hold … refused for delivery" for this case — 02b v1.0.69 is an APPROVED version, so the amendment lives in this note only). The order is placed with its D-number, its bill opens with it, and it is **held** (`OrderHeld` before its `ItemAdded`, 02b S6b; the engine never plans it: no KDS card, no ticket, never on the Pass). The open-bill rule of a held round (S6b-1) does not apply: the delivery's bill opens with the order. **Payment releases it:** the `AddPayment` that leaves the split's balance at 0 (and a `CloseSplit` that closes it, whichever comes first) appends `HeldOrderSent` for each held order of the key, planned at that moment as `SendHeldOrder` plans it (03a §3.3 `planHeldSend` + the accept rule; 0 statements) — the engine then fires it on its normal plan and the ticket prints **PAID** (DR-8 reads the paid flag at print). This amends 05 S6's "a paid-first bill (takeaway, delivery) is unchanged" for a held delivery only; dine-in / parking keep their paid fire. **P-2 / DR-8** — "never blocks cooking" stays true for every delivery that is sent; a held pay-first one is not sent until paid. **R-2** — unchanged: an unpaid prepaid key is not dispatchable (it is also not ready). **Q1** — a key whose root is held carries `held: true` (additive, read in statement 1 from `orders.held`, +0 statements); the board lists it apart, at the top of the kitchen column under its own heading "Waiting for payment · not in the kitchen yet", not counted in "In the kitchen", never pickable for a trip. **Client** — Send & pay for a must-pay-first caller (R-2 `cod_blacklisted`) sends `hold: true` (a chosen pay-first is not held: it may still turn to COD, DR-7); "D8 sent" shows once the payment closes the bill, not at submit; closing the panel runs part D's cancel (nothing cooked: `RemoveItems` of every line; the D-number stays used). No new command, event, event version, error code, migration or permission.

> ⚠️ v1.6 (QA 2026-12-21 21:02, R3-24 follow-up: the old D4 ghost still on the board): the food-only count applies to **existing** rows too, self-healing at every hub start. The `delivery` projection's after-catch-up step (it runs once per start, in the catch-up transaction, after every projection is current) recounts the live (not dead) `delivery_invoices` rows of the open keys (WAITING, CAME_BACK) from 05's own rows — the invoice's `doc_json` lines and its returns' `bill_return_lines`, the key's charge line left out on both — and then applies §3.2's invoice rule to those keys (paid, at least one live invoice, every one with its food units all returned → CANCELLED). It gives the same tables a reset + replay gives (the fold already counts food only), so it is a no-op on a hub built from this code on. 2 statements at start, none in any command or append (whole-append pins unchanged); no migration, no event. QA's D4 (S000015 food returned then reopened, live S000017 holding only the Rs 250 charge) → CANCELLED at the next start: it leaves the board, Q1's open deliveries and the customer card; its **money is untouched** (D-22 refunds the charge only at a new last-food return): the bill's net paid stays Rs 250, so the day close shows the warning row "Cancelled with money held · 1 · Rs 250" (DZ-3, a warning — it does not block) and the Z's Delivery open "Money held, cancelled (1)" until a manager gives the charge back (a return of S000017's charge line).

> ⚠️ v1.6 (QA 2026-12-21, owner D-13 → R3-19 (1)(2) reopened): the D-13 / D-16 lines show on **every** shift close screen, not only the redrawn My shift (ShiftClose): the older shift page (`ShiftScreen`) — a manager counting **another person's** shift from Shifts (`#/shift/<id>`), a phone or a portrait tablet — shows them under the count's Expected / Counted / Difference and on a closed shift read later: in the sum "Change money out" (−), "Change money back", "Rider short" (−), "Rider extra", "Rider short repaid" (an older hub: DZ-5's "Rider cash back"); as memo lines "Riders handed in", "For bills, in Cash taken", "Rider short written off", "Delivery charges". The figures are the hub's shift view after the count (B23, unchanged); client only, no new read. Owner minor R3-25 (labels only): a card / online row whose payments are all refunds reads "{n} refunds" ("Card · 2 refunds · −Rs 1,300"), never "payments" (a row with both keeps "{n} payments": the view counts in and out together); the rider settle button with no tax adapter reads action first, "**Settle · Final bill**" with the count small ("{n} orders"), replacing D-12's "Final bill" + small "Settle · n orders".

> ⚠️ v1.6 (QA 2026-12-21, R3-19 (3) reopened): Today so far's Riders card names the riders and shows **this business day** only. (a) Names: the X's `staff_names` (and a stored Z's names) also cover the delivery part's rider ids (`delivery.riders`, open floats, open receivables) — the same one names statement, +0; so Close the day's "Riders owe" row (owner ruling 2026-12-21 21:20) names the rider too. (b) Today only: with several business days on one date (a close and a new Start day), DZ-1's reads (1) settlements, (3) receivable moves and (4) the keys take the day's session as 05 R-85 does for shifts — `business_date = @day` **and** since the day opened (`rider_settlements.at`, a repayment's shift `opened_at`, a write-off's `RiderShortWrittenOff` event time, the root order's `placed_at`); (2) trips already read `[opened_at, issued_at]`. Same four statements, no migration / event / error code. 05 row DZ-1's "of `business_date`" gets this qualifier at its next bump.

> ⚠️ v1.6 (QA R3-24, owner D-26 2026-12-21 21:21, verbatim: "D-26: B." — B: "the return sheet on receipt 2 says 'Delivery charge is on receipt 1 - return it there' and the manager does it"): a split delivery bill whose charge line sits on **another** live receipt. When a return takes the last food unit of the bill (D-22's test: this receipt's food all back with it, no other live receipt with food left) but this receipt carries no charge left, D-22 cannot carry the charge (one credit note per receipt), so nothing is added and **no new money path**: `return-preview` gains the optional `delivery_charge_elsewhere?: { invoice_ref }` — the live receipt that still carries the charge line with units left (R29 additive) — and the desk's return sheet shows "Delivery charge is on receipt {ref} — return it there" before the ask; the cashier / manager then returns the charge line from that receipt (D-22 adds nothing there: no food left on it; an item return of the charge line, as any line). Read as one more column of `INVOICE_FOR_RETURN` (**+0 statements**); money unchanged; no event, migration or error code.

> ⚠️ v1.6 (QA 2026-12-21 21:12, R3-27 — a kitchen screen on an address the hub does not accept showed raw JSON): applies 00 v1.21 **HP-4** ("Deep links never answer raw JSON") to the Host guard (00 **M45**): a browser `GET` outside the API paths of HP-4 (`Accept` includes `text/html`) refused with `HOST_NOT_ALLOWED` answers **403 with an HTML page** ("The hub does not accept this address" · "This screen is using an address the hub does not accept. The hub's address may have changed." · "Ask a manager for the hub's address and open this screen with it.", en + ur, `data-code="HOST_NOT_ALLOWED"` on `<body>`). The page **never names the hub's address** (00 open question Q13 not built: "needs a security look first"). API paths, non-browser requests and WS (close `4403`) are unchanged; no new error code, no `details` change. Hub only (`admin/deep-links.ts` `hostRefusedPage`, `server.ts` error handler); test `apps/hub/test/admin/deep-links.int.test.ts`. Pilot setup (spec 10 U6, A25, BR-19): DHCP reservation for the hub; after an address change an admin picks the new address in Admin → Change settings — the allow-list does not follow an IP change by itself. 00 HPA row needed (HP-4 text names only `ROUTE_NOT_FOUND`).

> ⚠️ v1.6 (QA, owner 2026-12-21 21:20 ruling, R3-28 [MAJOR]: the day close was blocked by a negative card total): owner, verbatim: "R3-28 (MAJOR, day close blocked by a negative card total): owner's preferred fix — the day close asks for "Card sales (slip)" and "Card refunds (slip)" as two positive amounts, like the card machine's settlement slip, and matches each separately; the shift close the same if it asks for card. Minimum fallback: allow a negative slip total." QA's DR-0003: two card refunds (D-10, Rs 650 + Rs 650) and no card sales gave "Card · POS total −Rs 1,300"; the slip total refused "−1300" (whole rupees, F53) and "1300" read "Extra Rs 2,600", so the card row could only be cleared with a false difference. **Preferred fix, built.** Amends 05's card check rows **DB-5 / DB-28 / S1** (one typed total per card method, difference = typed − POS) and **QA19-31** (which methods are asked), all additive (R29): **(1) POS side** — a card method's POS total splits into **sales** (Σ `bill_payments` `direction 'in'`) and **refunds** (Σ `direction 'out'`: D-10 return refunds and D-14 give-backs by card), both ≥ 0; POS total = sales − refunds as before, in the same one statement. **(2) `RecordCardSettlement`** gains the optional **`typed_refunds_minor`** (whole rupees, ≥ 0): with it, `typed_total_minor` is the slip's **card sales** line and the slip's net is sales − refunds; without it (an older client) the command is as before (one slip total, refunds 0). A reason is needed when either line differs from the POS line. `CardMethodSettlementRecorded` v1 gains the same optional `typed_refunds_minor` (R29 additive, no version bump; written only when the client sends it): its rule becomes difference = typed − (refunds ?? 0) − POS (an event without it is checked exactly as before). The fold keeps the 0035 columns as they are (**no migration**): `typed_total_minor` holds the slip's sales line (≥ 0, the CHECK holds), `difference_minor` the net difference; the refunds line is read back as `typed_total_minor − pos_total_minor − difference_minor` (0 for every row written before). **(3) Reads** — `GET /queries/card-settlement` rows gain the optional `pos_sales_minor`, `pos_refunds_minor`, `typed_sales_minor`, `typed_refunds_minor`; `typed_total_minor` there and in the X / Z `card_methods` stays the slip's **net** total (= POS at record + difference; may be negative, the Z's `Minor` allows it), unchanged for every earlier row; `flagged` stays difference ≠ 0 (the net: the line differences are shown per line on the screen and carry the reason). `RecordCardSettlement`'s reply `typed_total_minor` is that same net. **(4) Day close screen** — a card method whose POS has refunds today (or a refunds line already typed) shows two lines, **"Card sales (slip)"** with the POS sales and **"Card refunds (slip)"** with the POS refunds, each a positive whole-rupee amount with its own Short / Extra, the row green when both match; a method with no card refunds keeps its one slip total as before. QA's case: Sales POS Rs 0 (starts at 0), Refunds POS Rs 1,300, typing 1300 turns the row green, Save records it with no reason, the day closes. **Shift close:** it asks for no card slip (it shows the shift's card total only), so it is unchanged.

> ⚠️ v1.6 (QA, owner 2026-12-21 21:15, D-24 → R3-26): **a delivery the kitchen dropped leaves "In the kitchen" for "Needs a look".** Owner, verbatim: "D-24: B + A's text — such a delivery leaves "In the kitchen" and goes to a separate "Needs a look" group at the bottom of the board; its card says "Dropped by the kitchen — no tap for 4 h"; from there it can be resent to the kitchen, dispatched or cancelled. Also (new, for the fixer to propose as a spec row, not build blindly): when a DELIVERY is dropped by the kitchen's abandon rule, raise an alert to the manager — never drop it silently. Don't just raise the 4 h setting." Cause: 03a v1.0.1 §3.3's abandon exit (AD-13; branch setting `order_abandon_ms`, "Drop an untouched order after") takes an untapped order out of the engine, so the Pass / KDS stop showing it, while Q1 put every WAITING key in "In the kitchen" from `delivery_keys.state` alone. **Q1 (§6.3):** each `deliveries[]` row of a WAITING key that is not held gains `kitchen_dropped?: { no_tap_ms }` (additive, absent otherwise; `no_tap_ms` = the branch's `order_abandon_ms` from the engine config) when one of the key's live (not cancelled) orders is **abandoned** — 03a §4.3 To 02 #1 as 02b §6.16's `abandoned` reads it: `isOrderInEngine(state, order_id, now)` false (the §3.3 predicate, never the presence of the row) while the order has a food line (`order_lines.is_food`) and a live unserved line (deal headers left out). The food / unserved facts come inside Q1's statement 1 (`orders_json`), the predicate from engine memory: **+0 statements**. **Board (§8):** such a key is not in "In the kitchen" (nor Later today, nor its count) and not in Ready to go; it sits in a **"Needs a look"** group at the bottom of the board (its own count), its card reading **"Dropped by the kitchen — no tap for {n} h"** ({n} = `no_tap_ms` in hours). **Its actions:** **Dispatch** — the card picks it for a trip (the existing pick + rider Send, #2 `DispatchTrip`); R-2's `not_ready` does not count an order that is out of the engine by the predicate (its points are the kitchen's no more; after the order's physical removal they were already 0), the other R-2 reasons unchanged. **Cancel** — opens the delivery on its existing Cancel (D-5, a paid key D-6 PaidCancel); money rules unchanged. **Resend to the kitchen — not built (stopped, owner decision):** 03a §3.3 has no path that brings an abandoned order back — `ReturnToKitchen` is refused `409 ORDER_NOT_IN_ENGINE`, 03b's Start / Done refuse `ITEM_WRONG_STAGE { stage: 'out_of_engine' }`, Ready refuses `ORDER_NOT_IN_ENGINE`, `SendHeldOrder` is for a held round only, and an addition is written as a new follow-up order (new lines, new money). Resend needs a new command or an 03a rule (an owner decision). **The manager alert — proposed, not built** (a new alert kind is owner-gated; the proposed row is in the fixer's report). No new command, error code, event, permission or migration. **Owner D-27 (2026-12-21 23:36), verbatim: "D-27: B — tonight only Dispatch and Cancel from "Needs a look". "Resend to kitchen" comes later together with the manager alert, as one spec row for my approval."** So Needs a look = **Dispatch + Cancel** (built); **Resend to the kitchen + the dropped-delivery manager alert = one proposed row for the owner's approval, not built** (not in this spec until approved).

> ⚠️ v1.6 (QA 2026-12-21 23:44, two minors on build 695a1f9cc, under owner rulings R3-28 and R3-25): **(1) R3-28 — one header per split card method.** With the split lines showing (card refunds today), the method's first line is a **header only** — its name and the **net** POS total ("Card · Net POS total −Rs 1,300"), with no input and no Save of its own; the two slip lines follow ("Card sales (slip)", "Card refunds (slip)", each with its POS line, input and Short / Extra) and the method's **one Save** (with its Matches / whole-rupees state) sits on the last slip line. No other single-total line shows for that method. A method without card refunds keeps its one "Slip total" line exactly as before (same markup). Client only. **(2) R3-25 — a mixed row names both counts.** A shift takings row (cash, card or online) with money in **and** refunds out reads "**{a} payment(s) · {b} refund(s)**" ("Cash · 1 payment · 1 refund · Rs 0"); in only stays "{n} payments", out only "{n} refunds" (unchanged). This replaces the R3-25 note's "a row with both keeps '{n} payments'". The shift view's `takings[]` rows gain the optional read field **`out_count`** (live payments `direction 'out'` of that shift × mode), sent only when it is > 0 **and** the row's amounts are shown (a digital row, or a cash row after the count — B23 / R-51 unchanged: before the count a cash row still shows only `payments_count`); payments in = `payments_count − out_count`. It is one more column of the existing takings statement (**+0 statements**), no migration, no event, no error code, no permission change; an older hub (no field) reads as before. 05 §6.16's Result gains the optional `takings[].out_count` (05 spec row to add by the lead).

> ⚠️ v1.6 (QA, owner 2026-12-22 00:12 ruling D-28, R3-15): **a carried delivery's tag says "Carried".** Owner, verbatim: "D-28: A + always "Carried" — every order carried from an earlier business day shows "Carried" on its tag (e.g. "D1 · Carried · 21 Dec"), whatever the date; text-only change." Client only: a `token_label` with an earlier-day date (`D1 2026-12-21`, Q1 / rider cash / customer "already open", the R3-15 note above) shows "D1 · Carried · 21 Dec" (Urdu "D1 · پچھلے دن سے · 21 دسمبر", Urdu to confirm) on the board (cards, bags, lanes, trips, the load / send toasts), the delivery drawer and its sheets, the rider cash sheets (desk and settle), the intake's "already open" line and the desk rail's delivery badge; a label without a date shows as it is ("D1"). One helper (`carriedTag`, `i18n/token-label.ts`). No hub, contract, `token_label`, event or slip change; takeaway / dine-in labels unchanged.

> ⚠️ v1.6 (QA R3-26 minors, 2026-12-22; owner D-28 for the carried text): **the delivery cancel sheets.** (1) The paid-cancel sheet's title and the drawer head name the delivery in the board's short form, never the raw `D8 2026-12-21`: a carried delivery reads "Cancel D8 · Carried · 21 Dec — it is paid" (the D-28 note above). (2) The button that only closes the paid-cancel sheet and the unpaid Cancel sheet (the shared Remove dialog, opened from the delivery drawer) reads "Keep order" (Urdu "آرڈر رہنے دیں", Urdu to confirm), never "Cancel" next to the cancel action; takeaway's Remove dialog keeps "Keep". Text only.

> ⚠️ v1.6 (QA, owner 2026-12-21 D-17 → R3-09 (2), pre-pilot item 1, owner 2026-12-22 01:03): **"Short today" is this business day's only.** Q2 `rider-cash`'s `short_today_minor` (and its `short_today_outcome`) sum the rider's settles with a short of `business_date = today` **and** `rider_settlements.at >=` the open day's `opened_at` — the day's session, as 05 R-85 and the R3-19 (3) note above read it — so with several business days on one date (a close and a new Start day) an earlier day's shorts (owed, written off or a loss) are not "today's": an earlier day's owed short shows only as its receivable ("Asad owes Rs 410 from 21 Dec"). With no short this business day `short_today_minor` is 0 and the desk rider sheet shows no "Short today" line. Same 5th statement (statements stay 5), no event, migration, error code or API change.

> ⚠️ v1.6 (QA, owner 2026-12-22 01:03 pre-pilot item 2, R3-18): **"Type amount" takes the typing.** On the desk's rider settle sheet (§8, #8), tapping "Type amount" shows the Amount field **and puts the cursor in it**, so the digits typed next land there (QA build f149d0d17: "900" went into the desk's search behind the sheet, "0 FOUND", the Amount stayed empty). The desk's type-to-search (and every desk hotkey) never takes a key while a sheet or dialog is open over it (any `aria-modal` sheet in the page, e.g. the rider sheet or the settle sheet): the sheet owns the keys. Client only; no contract change.

> ⚠️ v1.6 (QA, owner 2026-12-22 01:03 pre-pilot item 4, "note-count sheet cut off"): **the settle sheet fits its note count.** On the desk's rider settle sheet (§8, #8) the Count notes grid (the shift close's shared note pad: Rs 5,000 … Rs 10, then Coins) fits the sheet at every counter size the app runs at (kiosk 1568×711 and up, the 1280×800 tablet layout, the portrait / phone bottom sheet): no sideways scroll, every note row's − / + whole inside the sheet and at least 48 px (QA build f149d0d17, 1568×711: the sheet scrolled sideways and the right column, Rs 1,000 / 100 / 20 and Coins, was cut). The centred settle sheet is wider than the default dialog (at most 880 px, never wider than the screen); the count's two columns shrink and become one when a narrow sheet cannot hold two. The settle sheet's own rule; the shift close's count is unchanged. Client only (layout); no contract, event or query change.

> ⚠️ v1.6 (QA R3-26 re-check REOPENED, kiosk 1568 × 711, owner 2026-12-22 01:03, pre-pilot item 3; ruling D-28): **the carried tag's layout.** A carried tag keeps its text "D1 · Carried · 21 Dec"; on screen "D1" stays in the big number font and "Carried · 21 Dec" is a **small (13 px) line under it** on every card kind (kitchen card, Needs a look, ready / came-back bag, Find result) and the drawer head: it wraps inside its number column ("Carried ·" / "21 Dec"), never runs over the card's other text, never clips. On the 1568 px kiosk the board's ready column (308 px) stacks its bag groups one per row (three 82 px group columns put 178 px bags over each other and cut "Back for n min"); the 1920 kiosk's three-column ready groups and the tablet layouts are unchanged. Client CSS only; no text, contract or hub change.

### 4.3a Design-round rows (⚠️ v1.5, owner 2026-12-20, 12-Q40) — build tasks 11a (hub) and 11b (client)

| Row | Spec (§) | Change |
|---|---|---|
| **DR-1** | 12 §6.3 Q1, §3.11; 13 V-1 | **The Delivery screen shows the customer** (owner 12-Q40 (7): callers ask by name, D-number or area). Q1 `deliveries[]` gains `customer_name` (the key's customer name, full), `phone` (the order's phone, full), `address_text`, `landmark` (`delivery_texts`), `items_count` (Σ live `quantity` of the key's non-charge lines), `placed_by_name`, `placed_at`, `came_back_at` (G-B2), `ready_eta_ms` (latest engine promise of the key's live not-ready lines, null when ready; G-B3, G-C29), `pays_with_minor` / `change_minor` (DR-3). These fields are sent only to a caller whose **device profile shows the `delivery` screen** (05a S-1) — **13 V-1 masking does not apply on that screen** (owner ruling; supersedes §3.11's "no address, phone" for Q1). No per-read `contact_viewed` audit for Q1 (a work screen that refetches; the canvas text "Opening this is logged" is dropped). Find by phone / name / area / D-number is **client-side** over Q1 (G-B7: no Q4 query). |
| **DR-2** | 12 §6.3 Q1, R-1 | **Riders of the day** (owner 12-Q40 (8), (9)). Q1 `riders[]` = every rider (R-1), from **DR-15's attendance**: `{ staff_id, name, state: 'free' \| 'out' \| 'not_in', in_since? (DR-15 mark-in time; ⚠️ 12-Q43 owner: not the first dispatch), out_at? (marked out today), out_deliveries, out_since?, trip?: { trip_id, dispatched_at, stops: [{ order_id, token_label, area_name, promised_at, state }] (dispatch order), back_by }, to_hand_in_minor }`. **`back_by` = `dispatched_at` + 2 × the largest `travel_ms` of the trip's areas + 5 min** (developer's call, 12-Q40 (8)); the client draws "Should be back n min ago" past it. **`to_hand_in_minor`** = Σ `cash_due_minor` of the rider's OUT / DELIVERED unsettled keys + Σ open floats (the figure Q2's `should_bring_minor` gives before door payments are ticked) ⚠️ **v1.11, Changed by 12r v0.11 §4.3 (row D-2):** now Q2's `should_bring_minor` as the settle opens: an order whose door payment must be answered first, or that he called "already paid", is not in it, and free extra cash is taken off; without door payments the same sum as before — shown on the Delivery screen to whoever uses it (owner (9); supersedes §3.11's "no float or short" for this one sum). Q1 statements **4 → 6** (+ roster, + floats; stops from the open-trips statement). |
| **DR-3** | 12 §6.1 #1, #14, R-4, R-6, §5 | **Tender at intake** (owner (2)): #1 `delivery.pays_with_minor?` (int, COD only; ≥ the key's cash due at submit, else `400 VALIDATION_FAILED path delivery.pays_with_minor message 'below_due'`; on a prepaid submit → `400 … 'cod_only'`). Carried on `DeliveryDetailsSet { pays_with_minor? }` (additive), folded into **hub migration `0050`** column `delivery_keys.pays_with_minor INTEGER NULL`. Rider slip (DR-9): "THEY GIVE Rs 2,000 · BRING CHANGE Rs 260" (change = `pays_with` − the cash line printed; omitted when ≤ 0). Q1 `change_minor` per key; the client's float hint on Send = Σ `change_minor` of the picked keys rounded up to 500 (client-only; R-4's float stays the cashier's number). An addition (#1 with `adds_to_order_id`) or an address re-price does not change `pays_with`; the slip recomputes the change. |
| **DR-4** | 01 v2.22 (A-1 areas), cloud `0035` (lane-local, unmerged), snapshot | **Area aliases** (owner (3)): `delivery_areas.aliases text[] NOT NULL DEFAULT '{}'` (≤ 5, each 1 – 40 chars, trimmed, unique per area case-insensitive) in cloud `0035`; the owner Areas page gains "Also called"; snapshot `delivery.areas[].aliases`. The client area search matches the name or any alias (prefix and word match). No hub change beyond the schema. |
| **DR-5** | 12 §3.3, §6.1 #12, §9; 01b v1.21 | **Area pause** (owner (10)): `SetDeliveryAreaPause { area_id, until_ms: int \| null }` (#12). Permission **`pause-delivery-area`** (new, orders, `branch`, allowed-only; default Owner, Manager — 01b row). `until_ms` > now and ≤ the business day's end, else `422 PICKUP_TIME_INVALID`; `null` lifts it. Event `DeliveryAreaPauseSet { area_id, until_ms }` on stream `delivery` / `area:<area_id>` (F-1 stream id list gains `area:<area_id>`; no new `stream_type`). Hub migration `0050` table `delivery_area_pauses (area_id PK, until_ms, set_by, set_at)`. #1 and #5 refuse a paused area: `409 DELIVERY_AREA_PAUSED { area_id, until_ms }`; Q1 gains `paused_areas: [{ area_id, until_ms }]`; a pause ends by time (no event). Audit `delivery_area_paused` / `delivery_area_resumed` (04 AU row). Same value again → `{ changed: false }`. |
| **DR-6** | 12 §6.1 #13, R-6; 03c v1.0.40; 04 AU | **Rider slip reprint** (owner (11)): `ReprintRiderSlip { order_id, reprint_id: ulid }` (#13), `take-order` or `dispatch-delivery`, no other permission; any state but CANCELLED. Before dispatch the slip prints without rider, float and bag count, with the line "NOT SENT YET". The job is the device's bill printer (`billPrinterFor`), `is_reprint: true` ("REPRINT" line). Event `RiderSlipReprinted { order_id, reprint_id }` (root stream); audit `rider_slip_reprinted` (04). Retransmit of `reprint_id` → `{ changed: false }`, no second job. Statements 3. |
| **DR-7** | 12 §6.1 #14, §3.3, D-1 | **Prepaid → COD** (owner (12)): `SetDeliveryPayPlan { order_id, pay_plan: 'cod', pays_with_minor?, permit_alert_id? }` (#14), `take-order`. Only a root whose key is **WAITING or CAME_BACK**, `pay_plan = 'prepaid'`, **not billed-closed and with no live payment** (else `409 DELIVERY_PAY_PLAN_INVALID { order_id, reason: 'not_prepaid' \| 'paid' \| 'state' }`). A blacklisted customer needs the `blacklisted_cod` permit exactly as #1 (§3.3; `DELIVERY_PERMIT_INVALID` reasons; `BlacklistedCodUsed`). A branch that cannot credit keeps COD as today (BL-0). Event `DeliveryPayPlanSet { pay_plan, pays_with_minor? }` (root stream); the fold sets `delivery_keys.pay_plan` and `pays_with_minor`; audit `delivery_pay_plan_changed`. The kitchen mark (DR-8) follows on the next frame. COD → prepaid is not offered. |
| **DR-8** | 12 P-2; 03c v1.0.40; 03b v1.0.50 | **Three kitchen states** (owner (13)): the delivery kitchen ticket and the Pass bag show **PAID** (paid), **NOT PAID** (unpaid prepaid) or **CASH AT DOOR** (unpaid COD), from `pay_plan` and the paid flag already read (0 extra statements). Never blocks cooking (P-2 stays). |
| **DR-9** | 12 R-6; 03c v1.0.40 | **Rider slip additions** (owner (18), (2)): the customer's **name**, the **promised time** ("by 1:45 PM") beside the dispatch time, the **delivery charge line** among the items, **"Rider Asad · bag 1 of 3"** (position in the trip's dispatch order), DR-3's "THEY GIVE / BRING CHANGE" and the **order note** ("NOTE: …", owner 12-Q44). The kitchen ticket still prints **no** customer name (P-1). New goldens. |
| **DR-10** | 12 §6.1 #1, #5; 03c | **Printable texts only** (owner (6)): `address_text`, `landmark` and a new customer's `customer_name` on #1 and #5 must be in 03c's printable set (printable ASCII: letters, digits, space and `.,-/#&()'":;`), else `400 VALIDATION_FAILED path delivery.<field> message 'not_printable'`; the client checks first ("Write this in English letters. Paper can't print Urdu yet."). |
| **DR-11** | 13 v1.2 Q1, Q3 | 13 `customer-by-phone` card gains `orders_count` (G-C2) and **`open_deliveries: [{ order_id, token_label, state, rider_name?, dispatched_at?, promised_at }]`** (≤ 3, open keys of that customer; owner (1): the cashier sees the rider and the door time; "Add to D12" only while WAITING — #1 `adds_to_order_id`; otherwise a new order). 13 `customer-search` items gain `orders_count` (G-M17). Q1 statements +1 (open deliveries); Q3 unchanged (joined). |
| **DR-12** | 02b §6.18b, 12 Q-3 | **Build** 02b `customer-orders` (spec'd in 02b v1.0.25 §6.18b + 12 Q-3, not built): the last 3 orders of the customer with lines and totals, menu-gone lines flagged, for the order screen's "Ordered before · Repeat" (G-C3, G-M16). No spec change; task 11a. **Built (task 11a, test 72):** `apps/hub/src/orders/queries/customer-orders.ts` as 02b §6.18b + 02b row Q-3, and the delivery charge line (CH-1) is never a repeat line. As 02b §6.18b, the result has **no prices or totals**; an amount on the "Ordered before" card (G-M16) is open question 12-Q47. ⚠️ owner 12-Q47 (2026-12-20): the past-order card shows no amount — items only. |
| **DR-13** | 12 #7 | The `blacklisted_cod` request card carries the **newest 2** open entries `[{ reason, at }]` (was the newest 1; G-M23, frame ApproveCash). ⚠️ The list is a new alert details field: **01d v1.3.45 row DR-13, `AlertRaised` v11** (F D46). |
| **DR-14** | 01 v2.22 (delivery settings), snapshot | Delivery settings gain **`slow_kitchen_ms`** (default 25 min; the order screen says "Longer than usual. Tell them before you send." when the kitchen part of the promise is over it **or** rush is on; owner (4)) and **`rush_open_orders`** (default **10** open delivery keys; owner (15)). Cloud `0035` columns (lane-local, unmerged), owner Delivery page, snapshot. |
| **DR-15** | 12 §6.1 #15, §6.3 Q1, §5; 04 AU | **Rider attendance** (owner 12-Q43, 2026-12-20): `SetRiderAttendance { attendance_id: ulid, rider_staff_id, present: boolean }` (#15), `dispatch-delivery`, at the counter / board ("Mark in" / "Mark out" on the Riders list). The staff member must be a rider (R-1) else `422 RIDER_INVALID`; an open business day is required (`BUSINESS_DAY_NOT_OPEN`). Events `RiderMarkedIn { rider_staff_id, business_date }` / `RiderMarkedOut { rider_staff_id, business_date }` on stream `delivery` / `rider:<staff_id>` (F-1 stream id list gains `rider:<staff_id>`; no new `stream_type`). Hub migration `0050` table `rider_attendance (business_date, staff_id, in_since, out_at NULL, PRIMARY KEY (business_date, staff_id))`; a new business day starts with nobody in (no carry-over). Marking in an in rider, or out an out rider → `{ changed: false }`; marking in again after out sets a new `in_since`. Q1 riders read it (DR-2, same statement count). **DispatchTrip R-1 is unchanged**: whether a rider must be marked in to be dispatched, and whether a rider on an open trip may be marked out, were open (12-Q45) — **⚠️ owner ruling 12-Q45 (2026-12-20):** (a) DispatchTrip refuses a rider not marked in (R-1, `RIDER_NOT_IN`); (b) **marking out a rider with an open trip** — a key of his in OUT or DELIVERED, or an open float of his (`float_minor > 0`, no settlement) — → `409 RIDER_ON_TRIP { rider_staff_id, open_keys }`. A CAME_BACK key does not count: the bag is back at the counter and the settle leaves CAME_BACK keys as they are (§3.2). Audit `rider_marked_in` / `rider_marked_out` (04). Statements 3 (+1 open-trip read on mark out). |
| **DR-16** | 12 §6.1 #4, D-1, D-4; 01d; 13 #9 | **Blacklist request from the came-back sheet** (12-Q41, developer's call): #4 gains `ask_blacklist?: boolean` for a caller **without** `blacklist-customer` (with it, #4's `blacklist: true` stays). It raises 01d request kind **`blacklist_request`** in 05's request-kind shape (family `action`, `closes_on: 'owner'`, **not** in `MANAGER_REQUEST_KINDS`, so it never blocks the day close), answerers = holders of `blacklist-customer` (allowed), facts `{ customer_id, masked_name, order_id, token_label, came_back_reason (mapped, D-4), note?, open_entries }`, one open request per (customer, order) else `{ changed: false }` with the open `alert_id`. **Approve** → 13 #9 `BlacklistCustomer` drafts in the answer's transaction (reason = the D-4 mapping of the came-back reason, note = the came-back note, `entry_id` hub-minted, actor = the approver); a customer already blacklisted with an open entry of that reason → the approval records no new entry. **Reject** → nothing. The requester may withdraw (01d). Audit pair `blacklist_requested` / `blacklist_request_answered` (04; the decision is the answered row's). ⚠️ Built (task 11a, test 80): #4 result `blacklist_request: { alert_id, changed }`; `ask_blacklist` with `blacklist: true` → 400; `quantity` absent when no entry is open (AlertDetails `quantity` ≥ 1); the applied `CustomerBlacklisted` carries the request's `alert_id` (13 v1.2 DR-16, R29 additive); the D-label goes in the display's `table_code`; `entry_id` = the request's `alert_id` (hub-minted; `apply` also runs in 01d's preRead, where no id can be minted); **the came-back note is not copied to the entry** (01d §3.5 read-only apply; `has_note: false`, the note stays on the delivery) — open question 12-Q48. |

**Insight** (owner (20)): lives in the **owner view (07)**, late = delivered more than **10 min** after `promised_at`, counted only for keys with a tapped Delivered (#3); a key marked delivered by the settle has no time and is shown as "no time". **Deferred — owner: required, later (12-Q42)**: how 07 gets delivery facts (07 is cloud-side) is designed then; no 07 row in v1.5.

> ⚠️ v1.6 (QA 2026-12-21, R3-02): until 12-Q42 designs the delivery facts, 07's day fold takes a settled delivery bill like any other bill — it counts in Sales, Bills and its clock hour (07 T1: Σ hours = Sales) and in **no** `order_type` row (the doc keeps its three keys; no contract change); its evidence label is the D-token (`D12`, 12 K-1). Before this the fold read `order_type.delivery` (absent) and every day build failed from the first rider settle (`owner_view.build_failed`).

**Bank transfer at the door** (owner (17)): any branch mode that passes S-12 (non-cash, not card, tax rate set, authority code when fiscalized) is accepted, so a bank-transfer mode needs no rule change — note only.

**Design fixes, no spec change** (README of the hand-off): SettleShort en / ur threshold text (12-Q37); BlacklistAdd gains "Wrong address" (13 has it); DebtRepay gains Write off (#10, manager); OrderOffline dropped (owner (5)).


---

## §5. Data model and migrations

> **⚠️ v1.6 (lead ruling 2026-12-20, migration numbers):** hub `0046` is lane-10's `0046_invoice_number_floors` (05 v1.0.97 B-1; already applied on an installed hub, its name and checksum are fixed). This lane's four hub migrations are one up: `0047_customers.sql` (13), `0048_orders_delivery.sql` (Q-1 a), `0049_delivery.sql` (§5 tables), `0050_delivery_design.sql` (v1.5); file contents unchanged, total 50 (the runner allows no gap). The branch carries lane-10's floor chain (`AdvanceInvoiceNumbers` v1, `invoice_number_floors`, `nextInvoiceNumber` at close / return / reopen; cherry-picked d4b38dab, a7c4424e, f56eedae). **Floor tests per new path (lead condition):** every invoice number a path of this module takes — the #8 settle close, the zero-due close, `print_receipt: false`, a delivery return / paid cancel credit, and 05 v1.0.101's Final bill / FiscalizeLater — goes through `nextInvoiceNumber` (no new MAX+1 site), and each such path has a test that its number is never below the stored floor.

> **⚠️ v1.5:** hub migration **`0050_delivery_design.sql`**: `ALTER TABLE delivery_keys ADD COLUMN pays_with_minor INTEGER NULL` (DR-3); `CREATE TABLE delivery_area_pauses (area_id TEXT PRIMARY KEY, until_ms INTEGER NOT NULL, set_by TEXT NOT NULL, set_at INTEGER NOT NULL)` (DR-5; a lift deletes the row; the projection rebuilds from `DeliveryAreaPauseSet`); `CREATE TABLE rider_attendance (business_date TEXT NOT NULL, staff_id TEXT NOT NULL, in_since INTEGER NOT NULL, out_at INTEGER NULL, PRIMARY KEY (business_date, staff_id))` (DR-15); `ALTER TABLE delivery_keys ADD COLUMN came_back_at INTEGER NULL` (DR-1's `came_back_at`, folded from `DeliveryCameBack.came_back_at`, cleared on the next dispatch; task 11a). Cloud `0035` (lane-local, unmerged) gains `delivery_areas.aliases` (DR-4) and `delivery_settings.slow_kitchen_ms`, `rush_open_orders` (DR-14). Whole-append statement pins: the two new projections add 2 (CLAUDE.md).

Hub migrations (numbers at merge; the first free number is **`0047`** on `8836171` — `0046` is 10's — which 13 takes; cloud: first free `0034`; D3-m15): **(1)** 02b `orders` rebuild (Q-1 a); **(2)** 12's tables below; **(L)** the `devices` rebuild (S-1). No FKs. Projection **`delivery`** registered after `orders`, `billing` and `customers`, with its own event list.

```sql
-- projections (rebuildable from events only)
CREATE TABLE delivery_orders (                 -- every order of a delivery key (from OrderPlaced; D3-M1)
  order_id   TEXT PRIMARY KEY,
  bill_key   TEXT NOT NULL,
  is_root    INTEGER NOT NULL CHECK (is_root IN (0,1)),
  cancelled  INTEGER NOT NULL DEFAULT 0 CHECK (cancelled IN (0,1)),
  billed     INTEGER NOT NULL DEFAULT 0 CHECK (billed IN (0,1))
);
CREATE INDEX delivery_orders_key ON delivery_orders (bill_key);

CREATE TABLE delivery_keys (
  bill_key          TEXT PRIMARY KEY,
  root_order_id     TEXT NOT NULL UNIQUE,
  customer_id       TEXT NOT NULL,
  address_id        TEXT,
  area_id           TEXT NOT NULL,
  area_name         TEXT NOT NULL,
  pay_plan          TEXT NOT NULL CHECK (pay_plan IN ('cod','prepaid')),
  charge_line_id    TEXT NOT NULL,
  promised_at       INTEGER NOT NULL,
  state             TEXT NOT NULL CHECK (state IN ('waiting','out','delivered','came_back','settled','cancelled')),
  settled_via       TEXT CHECK (settled_via IN ('rider','prepaid','desk')),
  trip_id           TEXT,
  rider_staff_id    TEXT,
  dispatched_at     INTEGER,
  delivered_at      INTEGER,                    -- board "out since", Z average minutes
  came_back_reason  TEXT CHECK (came_back_reason IN ('customer_not_found','refused','wrong_address','customer_cancelled','other')),
  came_back_id      TEXT,
  settlement_id     TEXT,
  business_date     TEXT NOT NULL
);
CREATE INDEX delivery_keys_open  ON delivery_keys (state, promised_at) WHERE state NOT IN ('settled','cancelled');
CREATE INDEX delivery_keys_rider ON delivery_keys (rider_staff_id, state) WHERE rider_staff_id IS NOT NULL;

CREATE TABLE delivery_bills (                  -- bill_id → key, folded from BillOpened with a delivery: key (H4-m1)
  bill_id   TEXT PRIMARY KEY,
  bill_key  TEXT NOT NULL
);
CREATE INDEX delivery_bills_key ON delivery_bills (bill_key);   -- Q2 bill_id

CREATE TABLE delivery_invoices (               -- sale invoices of a key and their returns (paid-cancel rule)
  invoice_id      TEXT PRIMARY KEY,
  bill_key        TEXT NOT NULL,
  total_minor     INTEGER NOT NULL,
  returned_minor  INTEGER NOT NULL DEFAULT 0,   -- Z only
  units_total     INTEGER NOT NULL,             -- the full-return rule (H4-m3)
  units_returned  INTEGER NOT NULL DEFAULT 0,
  dead            INTEGER NOT NULL DEFAULT 0 CHECK (dead IN (0,1))   -- credited by a reopen
);
CREATE INDEX delivery_invoices_key ON delivery_invoices (bill_key);

CREATE TABLE delivery_trips (
  trip_id             TEXT PRIMARY KEY,
  rider_staff_id      TEXT NOT NULL,
  dispatched_at       INTEGER NOT NULL,
  float_minor         INTEGER NOT NULL DEFAULT 0 CHECK (float_minor >= 0),
  float_shift_id      TEXT,
  float_settlement_id TEXT
);
CREATE INDEX delivery_trips_float_open ON delivery_trips (rider_staff_id) WHERE float_minor > 0 AND float_settlement_id IS NULL;
CREATE INDEX delivery_trips_float_shift ON delivery_trips (float_shift_id) WHERE float_minor > 0;   -- Z (D3-m18)

CREATE TABLE rider_settlements (
  settlement_id      TEXT PRIMARY KEY,
  rider_staff_id     TEXT NOT NULL,
  shift_id           TEXT NOT NULL,
  at                 INTEGER NOT NULL,
  business_date      TEXT NOT NULL,
  should_minor       INTEGER NOT NULL,
  given_minor        INTEGER NOT NULL,
  float_minor        INTEGER NOT NULL,
  drawer_delta_minor INTEGER NOT NULL,
  short_minor        INTEGER NOT NULL DEFAULT 0 CHECK (short_minor >= 0),
  extra_minor        INTEGER NOT NULL DEFAULT 0 CHECK (extra_minor >= 0),
  short_reason_code  TEXT CHECK (short_reason_code IN ('counted_wrong','change_given','lost','other')),
  approval_alert_id  TEXT UNIQUE,
  booked_as_owed     INTEGER NOT NULL DEFAULT 0 CHECK (booked_as_owed IN (0,1))
);
CREATE INDEX rider_settlements_shift ON rider_settlements (shift_id);                        -- Z
CREATE INDEX rider_settlements_day   ON rider_settlements (rider_staff_id, business_date);   -- S-6 day's Σ short

CREATE TABLE rider_receivables (               -- 12's short ledger (S-8)
  receivable_id   TEXT PRIMARY KEY,
  rider_staff_id  TEXT NOT NULL,
  settlement_id   TEXT NOT NULL,
  amount_minor    INTEGER NOT NULL CHECK (amount_minor > 0),
  repaid_minor    INTEGER NOT NULL DEFAULT 0,
  written_off_minor INTEGER NOT NULL DEFAULT 0,
  business_date   TEXT NOT NULL,
  CHECK (repaid_minor + written_off_minor <= amount_minor)
);
CREATE INDEX rider_receivables_open ON rider_receivables (rider_staff_id) WHERE repaid_minor + written_off_minor < amount_minor;

CREATE TABLE rider_receivable_moves (          -- per-day / per-shift Z lines (D4-m6)
  move_id        TEXT PRIMARY KEY,              -- repayment_id or write_off_id
  receivable_id  TEXT NOT NULL,
  kind           TEXT NOT NULL CHECK (kind IN ('repaid','written_off')),
  amount_minor   INTEGER NOT NULL CHECK (amount_minor > 0),
  mode_id        TEXT,                          -- repaid only (cash mode)
  shift_id       TEXT,                          -- repaid only
  business_date  TEXT NOT NULL
);
CREATE INDEX rider_receivable_moves_shift ON rider_receivable_moves (shift_id) WHERE shift_id IS NOT NULL;
CREATE INDEX rider_receivable_moves_day   ON rider_receivable_moves (business_date);

CREATE TABLE delivery_permits (
  alert_id      TEXT PRIMARY KEY,
  kind          TEXT NOT NULL CHECK (kind IN ('blacklisted_cod','rider_short')),
  subject_id    TEXT NOT NULL,
  requester_id  TEXT NOT NULL,
  business_date TEXT NOT NULL,
  values_json   TEXT NOT NULL,
  used_by       TEXT
);

-- hub state (never reset, synced or logged; erased with the order's retention or a 13 archive of the customer — D3-m20;
-- rows keyed by attempt_id / note_id / write_off_id follow the business_date of their settlement or receivable, H4-n6)
CREATE TABLE delivery_texts (
  subject_id TEXT NOT NULL,                    -- root order_id | came_back_id | settlement attempt id | note_id | repayment / write-off id
  field      TEXT NOT NULL CHECK (field IN ('address_text','landmark','note','came_back_note','short_reason','charge_reason','write_off_note')),
  text       TEXT NOT NULL,
  PRIMARY KEY (subject_id, field)
);
```

v0.4's unused columns (`has_landmark`, `has_note`, `came_back_at`, `dispatched_by`, `order_count`, `settled_by`) and `delivery_lines` are dropped; `delivered_at` stays for the board and Z (D3-m17). **Retention:** `delivery_texts` rows of a key are erased with the order's retention (05's document retention; no shorter rule now), and a 13 `ArchiveCustomer` also erases the `address_text` / `landmark` rows of that customer's delivery roots. A restored or replacement hub keeps `delivery_texts` through the nightly USB backup like every hub-state table.

---

## §6. Commands, events, queries

### 6.1 Commands

Common: staff session, `sessionKind: 'device'`, `countsAsActivity: true`; F §6.3 rule 4; retransmit → identical (D32), also with different free text. Client ids reused under a new `command_id`: same subject → `{ changed: false }`, another → `…_ALREADY_EXISTS`.

**#1 `SubmitOrder` (delivery)** — 02b's takeaway payload with `order_type: 'delivery'` and (D3-B2: **no `buyer_id`**):

```ts
delivery: z.object({
  phone: Phone,
  customer_name: z.string().trim().min(1).max(40).optional(),
  pay_plan: z.enum(['cod', 'prepaid']),
  area_id: z.string(),
  address_id: z.string().optional(),
  address_text: z.string().trim().min(1).max(200).optional(),
  landmark: z.string().trim().max(100).optional(),
  label: z.enum(['home', 'office', 'other']).optional(),
  save_address: z.boolean().optional(),
  note: z.string().trim().max(200).optional(),
  deliver_at_ms: z.number().int().optional(),
  cod_override_alert_id: z.string().optional(),
}).strict().superRefine(xor('address_id', 'address_text'))
```

Event **`DeliveryDetailsSet { order_id, customer_id, address_id \| null, area_id, area_name, pay_plan, charge_line_id, charge_minor, promised_at, has_landmark, has_note, cod_override_alert_id \| null, business_date }`** (stream `delivery`, id = root order_id) — no free text and no phone (H4-m16). Result: 02b's + `{ delivery: { token_label, charge_minor, promised_at, address_saved } }`. Handler statements: takeaway's + 1 customer + 0–1 `branchCanCredit` (prepaid; H4-n7) + 0–1 blacklist + 0–1 permit + 0–1 saved address + 0–3 `addressDrafts` (incl. its visibility read) + ≤ 3 `delivery_texts` + ≤ 2 `customer_texts` (pinned: new customer with typed address + save; known customer with saved address; D3-m32).

**#2 `DispatchTrip`** (`dispatch-delivery`): `{ trip_id: ulid, rider_staff_id, order_ids: string[1..30] (⚠️ v1.4 12-Q35), float_minor?: int ≥ 0 }`. Errors: `RIDER_INVALID` 422, `DELIVERY_NOT_DISPATCHABLE`, `FLOAT_NEEDS_DRAWER_SHIFT`, `TRIP_ALREADY_EXISTS`, 400 (count / max). Events `TripDispatched { trip_id, rider_staff_id, order_ids, float_minor, shift_id? }` (`shift_id` = the float's shift, omitted with no float; folded into `delivery_trips.float_shift_id`; H4-m9) + 02b served drafts + 13 `CustomerAddressUsed`. Result `{ trip_id, printed: number }`. Statements 10 + 2n (R-8).

**#3 `MarkDeliveryDelivered`** (`checked-in-handler`: `dispatch-delivery`, or (L) the trip's rider on his listed rider device): `{ order_id, trip_id }`. Event `DeliveryDelivered { order_id, trip_id, delivered_at }` (+ audit `delivery_marked_by_desk` when the desk marks after the app ships). Result `{ changed, state }`. Statements 2. Queueable (L). ⚠️ Changed by 12r v0.9 (RC-1, RC-2, RC-6, RC-7, RC-9): + `rider_said?` (rider device only), `after_came_back?: true` (desk only), both on the event, with `by`; `queueable`, `queuedFloor: 'handler'`; +1 statement for `after_came_back`. Script: 12r §6.1.

**#4 `MarkDeliveryCameBack`** (as #3): `{ order_id, trip_id, came_back_id: ulid, reason, note?: ≤ 200, blacklist?: boolean }`, `hashOmit: ['note']`. Event `DeliveryCameBack { order_id, trip_id, came_back_id, reason, has_note, came_back_at }` (+ 13 `blacklistDrafts` with a hub-minted `entry_id`). Texts: `delivery_texts (came_back_id, came_back_note)` + 13's. Statements 2 (+2 blacklist) + ≤ 2 texts. Audit. ⚠️ Changed by 12r v0.9 (RC-1, RC-2, RC-4, RC-6): `queueable`, `queuedFloor: 'handler'`; `by` on the event; no blacklist fields from a rider device.

**#5 `SetDeliveryAddress`** (`take-order`): `{ order_id, area_id, address_id?: string, address_text?: 1–200, landmark?: ≤ 100 \| null }` xor as #1, `hashOmit: ['address_text', 'landmark']`. Errors `DELIVERY_NOT_EDITABLE`, `DELIVERY_AREA_INVALID`, `CUSTOMER_ADDRESS_NOT_FOUND`. Event `DeliveryAddressSet { order_id, area_id, area_name, address_id, promised_at }` (+ `LinePriceSet { reason: 'delivery_area' }`). Texts replaced / deleted. Result `{ changed, charge_minor }`. Statements 4 + ≤ 2 texts. Audit `delivery_address_changed`.

**#6 `SetDeliveryCharge`** (`remove-service-charge`, `allowed` only — a `requires_approval` grant → 403): `{ order_id, note_id: ulid, amount_minor: int ≥ 0, reason: string(1–100) }`, `hashOmit: ['reason']`. Errors `ORDER_NOT_DELIVERY` 422, `DELIVERY_BILL_FROZEN`, `DELIVERY_CHARGE_LOCKED`. ⚠️ v1.4 12-Q39 (owner 2026-12-20): a SETTLED or CANCELLED delivery → `DELIVERY_CHARGE_LOCKED`. Event 02b `LinePriceSet { order_item_id, price_minor, reason: 'manager', note_id }`; text `(note_id, charge_reason)`. Result `{ changed }`. Statements 3 + 1. Audit.

**#7 `RequestBlacklistedCod`** (`take-order`): `{ customer_id }`. ⚠️ v1.6 (QA, owner 12-Q51, 2026-12-20 23:48): optional **`order_id`** (an existing delivery, the root: the manager sees what is asked about) and optional **`amount`** (int ≥ 0, minor: the cart total the counter shows, for a new order not yet placed). With `order_id`: unknown or not a delivery → `404 ORDER_NOT_DELIVERY`; the card's `identifier` is `"D12 · <masked name>"` (ID-1 text, "D12 10 Nov" on an earlier day) and `amount` is the hub's own **cash due** of the key (05 `keyCashDue`, BL-0 (b)), any payload `amount` ignored; without it the card's `amount` is the payload's (informational: the permit is not bound to it, §3.3). Details pick gains `amount` (01d D-1 marker; `amount` is in `AlertDetailsBase` since V1, so `AlertRaised` stays v11). Statements: + the key 1 and `keyCashDue` 1 when `order_id` is given. The answer card labels `quantity` "Open entries" and `amount` "Order total" for this kind. Test 24b. Not blacklisted → `{ needed: false }`; an open request for this pair → `409 DELIVERY_PERMIT_PENDING`. 01d `AlertRaised` (`blacklisted_cod`). Result `{ pending: { alert_id, sent_to } }`. Statements 3 + 01d raise.

**#8 `SettleRider`** (`settle-rider-cash` + `take-payment`, else `403 PERMISSION_DENIED`; BL-4): `{ settlement_id: ulid, attempt_id: ulid, rider_staff_id, order_ids: string[0..30], trip_ids: string[0..30], given_minor: int ≥ 0, mode_id, short_reason_code?, short_reason_note?: ≤ 200, short_approval_alert_id?, buyers?: [{ order_id, name: 1–60, tax_id: { type, value } }] (≤ 30), door_paid?: [{ order_id, mode_id, reference }] (≤ 30, S-12) }`, `hashOmit: ['short_reason_note', 'buyers', 'door_paid']` (buyers passed into the inner `CloseSplit.buyer`, never stored by 12; D4-M1) (note in `delivery_texts (attempt_id, short_reason)`, readable by the approver; D3-m35). ⚠️ Changed by 12r v0.9 (DP-5, DP-9, DP-11, DP-16): `door_paid[]` + `door_payment_id`, `seen_minor?`; + `door_payments_seen?: string[]` (≤ 60), `extra_for?: [{ order_id, amount_minor }]` (≤ 30); the rules and the event's new optional fields: 12r §6.4, §6.3. Errors per §3.8 (incl. `SHIFT_NOT_OPEN`, `FLOAT_NEEDS_DRAWER_SHIFT`, `SETTLEMENT_ALREADY_EXISTS`). **Script (staged appends, H4-m2):** (1) reads and pre-checks (S-5, S-6), nothing written on a refusal; (2) **append** `DeliveryDelivered` for every OUT key, so each key folds DELIVERED before its close; (3) per unpaid key: inner `AddPayment` (cash due in the cash mode, or the door-paid wallet mode, S-12) with `expected_due_minor` = the read due → **append** its drafts → inner `CloseSplit` with `expected_total_minor` from the same compute (it appends its own drafts and re-reads the payments) — so `OrdersBilled` folds the key SETTLED `via 'desk'` provisionally; (4) return `RiderSettled` (+ `RiderShortBooked`), which folds it `via 'rider'`. Events: `RiderSettled { settlement_id, rider_staff_id, shift_id, order_ids, trip_ids, should_minor, given_minor, float_minor, drawer_delta_minor, short_minor, extra_minor, short_reason_code, has_note, approval_alert_id, business_date }` (+ `RiderShortBooked`). Result `{ settlement_id, short_minor, extra_minor, receivable_id? }` or `{ pending }`. Statements ≤ 13 + 25n + d (S-11).

> ⚠️ v1.6 **#8 as built (task 10, lead + owner ruling 2026-12-20: the delivery lane makes the `close-split.ts` changes; developer notes for owner review):**
> - **Invoice numbers:** no new site. Every settle invoice is numbered at the inner close's one site (`close-split.ts` step 5), 05 v1.0.97 B-1 `nextInvoiceNumber` (max(MAX, floor) + 1), the same call every desk close, zero-due close and `print_receipt: false` close makes. Tests: a settle close and a zero-due settle close after a restore floor are numbered floor + 1 (`settle.int.test.ts`), and a `print_receipt: false` close too (`close-split.int.test.ts`).
> - **05 changes (BL-4):** `CloseSplit.print_receipt?: boolean`; the close and `AddPayment` are exported as in-transaction functions (`closeSplitInTx`, `addPaymentInTx`) with an inner `{ settle: true }` option: no delivery freeze (CH-5) and no desk hold taken (another device's live hold still refuses, pre-checked as `held_elsewhere`); `AddPayment`'s inner `collected_by_staff_id` = the rider (BL-2). A desk `CloseSplit` on an OUT / DELIVERED key → `DELIVERY_BILL_FROZEN` (test 43). The zero-due close (a key with nothing to pay closes with no payment line) already worked in 05 (§6.12 step 7); #8 uses it.
> - **`keyCashDue`** gains `total_minor` (Σ open splits' as-paid total = the inner close's `expected_total_minor`) and `open` (the key has an unbilled part; false = already billed — a paid key is only marked Delivered). 0 extra statements.
> - **Measured handler statements:** 9 + 15n (n = 1: 24, n = 3: 54; test 32; + B-1's floor read per close), under ≤ 13 + 25n; the slip adds billPrinterFor + paper + device name + printDocument when a printer is routed.
> - **The settlement slip** (03c P-1, goldens `settlement-slip-short` / `-exact`): RIDER CASH, rider and time, one row per delivery (its cash, or "(paid)"), Change money, SHOULD BRING, RIDER GAVE, EXACT / EXTRA - IN THE DRAWER / SHORT - LOSS / SHORT - RIDER OWES, Counted by {cashier}, {device}, Approved by {manager}. Kind label `Settlement slip`.
> - **Not yet as the spec says (open, listed for a follow-up):** a bad `buyers[]` tax ID is refused by the inner close's `VALIDATION_FAILED` (the transaction rolls back, nothing written) instead of `DELIVERY_NOT_SETTLEABLE { blocker: 'buyer_invalid' }`; `door_paid` pre-checks the mode (active, not cash, not card, tax rate set → `door_payment_invalid { reason }`) but the reference pattern, the authority code and the duplicate are refused by the inner `AddPayment`'s own codes (`PAYMENT_REFERENCE_*`, `PAYMENT_MODE_NOT_FISCAL`), also rolled back. D-1 (a) `note_now` is built (`requests-to-answer` `NOTE_NOW_COLUMN`, +0 statements, answerers only; test 29 part). Day-close delivery warnings (test 33), the Z / X / shift-paper rider rows (BL-4, tests 25 paper, 45) and the gate flip are not built in this step: §1 P / §8 name the warnings but not their wire field on 05's day-close read (`XReportLiveView`), so that needs a spec row first.

**#9 `RepayRiderShort`** (`settle-rider-cash`; BL-4): `{ repayment_id: ulid, receivable_id, amount_minor: int > 0, mode_id (cash) }` — `mode_id` carried on the event for 05's cash-by-mode lines. Caller ≠ rider (403 `own_request`); caller's drawer shift; amount ≤ open → else `409 RIDER_RECEIVABLE_EXCEEDED { open_minor }`; closed → `409 RIDER_RECEIVABLE_CLOSED`. Event `RiderShortRepaid { receivable_id, repayment_id, rider_staff_id, amount_minor, mode_id, shift_id, business_date }` (= S-8). Statements 3. Audit.

**#10 `WriteOffRiderShort`** (`close-shift-for-others`, allowed; caller ≠ rider): `{ write_off_id: ulid, receivable_id, amount_minor: int > 0, reason_code: 'unrecoverable' \| 'left_job' \| 'other', note?: ≤ 200 }` (`other` needs the note), `hashOmit: ['note']`. Same amount errors. Event `RiderShortWrittenOff { receivable_id, write_off_id, rider_staff_id, amount_minor, reason_code, has_note, business_date }` (= S-8). Statements 2 + 1 text. Audit.

**Permit events:** `BlacklistedCodApproved { alert_id, customer_id, requester_id, business_date }`; `BlacklistedCodUsed { alert_id, order_id }`; `RiderShortApproved` (S-7).

**⚠️ v1.5 #12 `SetDeliveryAreaPause`** (`pause-delivery-area`): DR-5. Statements 2 + 1 append. Audit.

**⚠️ v1.6 (QA, owner 12-Q49, 2026-12-20 23:48): #13 `ReprintRiderSlip` is for whoever has the Delivery screen** — the person holds **`take-order` or `dispatch-delivery`** (`allowed`, after the session mask), the Q1 / S-1 check, run by the handler (00 v1.25 H-B2, `HANDLER_CHECKED_COMMANDS`); anyone else → `403 PERMISSION_DENIED { permission: 'dispatch-delivery', grant }`. Replaces the 12-Q46 text below (00 v1.25 H-B1 withdraws `'any-staff'`). A waiter or rider without the Delivery screen asks the cashier. Every reprint stays audited (DR-6). Test 66b.

~~**⚠️ v1.5 #13 `ReprintRiderSlip`** (⚠️ owner ruling 12-Q46, 2026-12-20: **`permission: 'any-staff'`** — anyone signed in on the device may reprint, no grant (00 v1.24 row H-A1); every reprint is still audited, DR-6; was `take-order` or `dispatch-delivery`): DR-6. Result `{ changed, printed }`.~~

**⚠️ v1.5 #14 `SetDeliveryPayPlan`** (`take-order`): DR-7. Result `{ changed }`. Statements 3 + permit read.

**⚠️ v1.5 #15 `SetRiderAttendance`** (`dispatch-delivery`): DR-15. Result `{ changed }`.

**⚠️ Changed by 12r v0.9 (RC-8) #18 `ConfirmBag`** (`checked-in-handler`): `{ order_id, trip_id, here, note? }`; D-9. Event `DeliveryBagChecked { order_id, trip_id, here, has_note }`. Script, errors and statements: 12r §6.1. (#16 and #17 are 12r's door payments.) Audit.

**⚠️ v1.5 #4 addition:** `ask_blacklist?` (DR-16).

**⚠️ v1.5 #1 additions:** `delivery.pays_with_minor?` (DR-3); refusal `DELIVERY_AREA_PAUSED` (DR-5); printable texts (DR-10). **#5:** `DELIVERY_AREA_PAUSED`, printable texts.

### 6.2 Approvals

| Kind | Raised by | Answerers | Approve | Reject / expiry |
|---|---|---|---|---|
| `blacklisted_cod` | #7 | `blacklist-customer` holders on listed devices | `BlacklistedCodApproved` | prepaid only; usable on its business day; an open one blocks the day close |
| `rider_short` | #8 over the day threshold | `close-shift-for-others`; never the rider or the requester | with `decision_values.book_as_owed` → `RiderShortApproved` | nothing settled; withdraw allowed |

Permit misuse → `409 DELIVERY_PERMIT_INVALID { alert_id, reason: 'used' | 'other_requester' | 'expired' | 'not_approved' }`.

### 6.3 Queries

| # | Query | Permission | Statements | Response `data` |
|---|---|---|---|---|
| Q1 | `delivery-board` | `take-order` or `dispatch-delivery` | **4**: open keys (≤ 300, `meta.truncated` when more) ⨝ tokens; readiness batch; `keyCashDue` batch; open trips | `{ deliveries: [{ order_id, bill_key, token_label, state, area_name, pay_plan, paid, cash_due_minor, promised_at, late, ready: { points_ready, points }, rider?, trip_id?, came_back_reason? }], riders: [{ staff_id, name, out_deliveries, out_since }] }` — no address, phone, float or short. **⚠️ v1.5 DR-1, DR-2, DR-5:** + per delivery `customer_name`, `phone`, `address_text`, `landmark`, `items_count`, `placed_by_name`, `placed_at`, `came_back_at`, `ready_eta_ms`, `pays_with_minor`, `change_minor` (callers on a `delivery`-screen device only); `riders[]` as DR-2; `paused_areas[]`. Statements **6**. Live: `delivery_board_changed` also to devices whose profile shows `delivery` while on the Takeaway screen (the strip, G-C28). |
| Q2 | `rider-cash` | `settle-rider-cash` | **5** (H4-m5): the rider's OUT / DELIVERED keys (≤ 60) + `area_name`; `keyCashDue` + `closeBlockers` batch; open floats; open receivables + day's Σ short | `{ riders: [{ staff_id, name, out_since, out_now, deliveries: [{ order_id, bill_id (null before a bill exists), token_label, state, door_dues: [{ mode_ids, due_minor }] (the slip's door prices, same mode filter as R-6, 12-Q37), area_name, paid, cash_due_minor, delivered_at, blocker? }], came_back: [{ order_id, token_label, area_name, reason }], floats: [{ trip_id, float_minor, dispatched_at }], should_bring_minor, short_today_minor, short_today_outcome? (⚠️ v1.6 D-17: 'owed' \| 'written_off' \| 'loss'), receivables: [{ receivable_id, open_minor, business_date }] }] }`. ⚠️ Changed by 12r v0.9 (RC-5, RC-7, RC-8): + `phone_has_trip` per rider, `rider_said` and `bag` per delivery (12r §6.7). ⚠️ Changed by 12r v0.9 (DP-1, DP-2, DP-5, DP-16): `door_dues` includes card while `door_card_enabled` is on; + per delivery `extra_minor`, `door_payments[]`, per rider `owed[]`; statements **6** |
| Q3 | `my-trips` (L) | the trip's rider | **2** ⚠️ Changed by 12r v0.9 (§6.6): ≤ 6 | §6.4; ⚠️ Changed by 12r v0.9 (§6.6): 12r §6.6 |


> ⚠️ v1.6 (QA 2026-12-20, owner QA round 2 bug 35, D-4): Q1 `deliveries[]` gains **`came_back_note`** (string | null) — the note typed with Came back ("Other" needs one), `delivery_texts` field `came_back_note` by the key's `came_back_id`; on a Delivery-screen device only (DR-1, as the address); read in the same KEYS statement (statement count unchanged). The drawer shows it with the reason.
### 6.4 Rider app (L)

> ⚠️ Changed by 12r v0.9 (row D-1): replaced by [12r](12r_Rider_App_Spec_v0.9.md); the text below is history. (Among others: a phone is listed to 1 – 20 riders, not one.)

`apps/rider` (Capacitor, own package id, `app_releases`); pairing `device_type 'rider'` listed to one rider; the rider's PIN; #3 / #4 queueable and `checked-in-handler` (H-1); `X-Queued-At` ≥ `dispatched_at`; `my-trips` stored on the phone and wiped when the trip ends or on sign-out; conflicts → "The desk marked this order {state}". The dispatcher keeps the fallback (D-1).

### 6.5 Door payments (L; D3-M21) — the P half is S-12

> ⚠️ Changed by 12r v0.9 (row D-1): replaced by 12r §3.7, §3.7a, §6.2 – §6.5; it came with 12r phase 3 (v1.10). The text below is history.

`RecordDoorPayment { door_payment_id, order_id, trip_id, kind: 'card' \| 'qr', mode_id, reference }` (rider or dispatcher; queueable; `checked-in-handler`; `hashOmit: ['reference']`). Event `DoorPaymentRecorded { door_payment_id, order_id, trip_id, kind, mode_id }` (stream `delivery`), reference in 05 `payment_references` at settle. A door payment is **not a 05 payment until the settle**: on RiderSettle the cashier ticks each door payment as checked (card slip / QR receipt seen); only ticked ones count 0 in should-bring and become 05 payments (with the reference) inside #8; unticked ones count as cash due (D4-m14). A door payment whose key is **not OUT on that trip** when it reaches the hub (came back / cancelled meanwhile) is **recorded as owed back** (`DoorPaymentOwedBack { door_payment_id, order_id, amount_minor, mode_id }`), shown on Q2 and the day-close checklist; the desk refunds it with 05's existing card / wallet refund path outside any bill (or on the cancelled key's bill when it still has one) and records it — never refused. Wiring: a §6.1 row (#11) and BL-4 at L build time. Errors: `PAYMENT_MODE_INVALID`. Tests L1–L5.

---

## §7. Cross-cutting

| Item | Rule | Prevents |
|---|---|---|
| Hub-only texts | `delivery_texts`, 13 `customer_texts`; events carry ids | addresses / notes in the replicated log |
| Audiences | §3.11 | contact and rider money on every socket |
| `hashOmit` | §6.1 | free text and IDs in hashes |
| Build gate | `deps.deliveryBillingReady`; BL-0 pre-gate | money without the charge in interim builds |
| Freeze | CH-5 | COLLECT going stale; reopen double-collect |
| Bounds | R-8, S-11, Q1 ≤ 300, Q2 ≤ 60 | N+1, unbounded settle |
| Printing | printer resolved first; job in the transaction | a dead printer blocking work |
| Not built (YAGNI) | maps, tracking, auto-assign, SMS | — |

---

## §8. Client contract

> **⚠️ v1.6 (QA, owner 2026-12-20): delivery = the takeaway screen.** Owner after the manual QA: "the delivery screen uses dine-in, not takeaway — that's wrong" (screenshot: category rail, menu card grid, the whole intake crammed in the narrow cart, which could not scroll — QA bug 3). The delivery order screen is the **takeaway order screen** with the delivery block fitted in (frames OrderNew, OrderRegular, OrderReadBack): on the kiosk the address part (Deliver to, area finder, house, landmark, Ordered before) is a column of its own in the queue rail's place once a phone is typed; the cart keeps the caller, the pay plan, the read-back and the lines, and its foot (Items · Delivery · Total, Hold, Send) stays in view at every size. Per gate of the order screen (`OrderScreen.tsx`, `order_type === 'takeaway'`):
>
> | Gate | Delivery | Why |
> |---|---|---|
> | Layout (`osc--tk`, no category rail, section chip row, tk tiles with Half / Full, tk sheets, eta delta on a line) | takeaway | owner ruling |
> | Keyboard search (`4n`, word starts, `/`, arrows, Ctrl+A) | takeaway | owner ruling |
> | F4 Hold, F8 Send & pay, F9 Send | takeaway (QA bugs 9, 24) | v1.5 §8 Hold row; Send & pay only for a pay-first delivery (canPay) |
> | F2 new order | **none** — F3 opens the Delivery board | a new delivery starts from the board (phone first) |
> | Token book / queue rail | **no** — the address column takes its place | D-tokens live on the board |
> | Pay resume after reload, customer-display mirror | **no** | takeaway-only (02b-TK); the customer display shows no delivery |
> | Rush (takeaway count), background send, token slip at Send | **no** | delivery rush is its own setting (DR-14); the rider slip prints at dispatch, not at Send |
> | Pickup / ready-later row | the deliver-at row (v1.4) | as before |
> | Adding to an open delivery | the takeaway addition banner, naming D-number, caller and door time; primary "Add to D12" (QA bug 23) | |
>
> Also from the QA round (owner 2026-12-20): the read-back names every line with its quantity, the charge (or "free") and the change to bring (bug 6); a known caller's last-used saved address is picked with its area, its landmark shown (bug 7); a held delivery reads "Delivery · caller · area" with items + charge and the board shows "Held · n" (bug 8); the area finder lists its matches as buttons and says "No area found" (bug 10); a paused area (Q1 `paused_areas`) says until when and cannot be picked — the hub still refuses (bug 19); at the card's cap of 3 open deliveries the panel says the board has them all (bug 23); **the hub names a repeat caller:** a delivery root with no typed name takes the known customer's saved name into `OrderContactSet` (0 statements — the customer is already read; bug 14).

> **⚠️ v1.5 (owner 2026-12-20):** the design is the owner's canvas "Delivery and Customers" (77 frames, 8 pages), mapped in `docs/design/handoff/12/` (README + three gap files with a Reuse column). That replaces the `12-delivery/` hand-off named below. **Reuse first** (owner 2026-12-20): the order screen's delivery arm, the queue rail, rush, masking, slips, pay panel, held drafts and the 5 s undo are the takeaway ones with a `delivery` arm (a prop or an `order_type` case, never a copy); the rider cash parts are the desk's (note pad extracted as a shared `NoteCount`). Screens and their data (task 11b):
>
> | Screen (canvas page) | Data | Notes |
> |---|---|---|
> | Order screen, delivery arm ("Taking a call", "Tablets") | 13 Q1 (DR-11), snapshot areas + aliases (DR-4), eta-preview, #1 (DR-3, DR-10), #7, 02b `customer-orders` (DR-12) | phone first; open-delivery banner (rider, door time; Add only while WAITING); address picker (masked arm); new address with area search; COD pre-selected; tender keypad; deliver-at +30 / +1 hour; "Longer than usual" (DR-14); read-back line; Send waits for phone + area + address; F2 new, F3 board, F4 hold, F9 send; delivery rail (Ready by area, Came back, Riders); held drafts keep the delivery block |
> | Delivery board ("The board") | Q1 (DR-1, DR-2), #2 | bags by area, rider lanes with stops and back-by; multi-pick → every free rider is a Send button; load check (late bag still here, two areas on one trip); Send with 5 s Undo (unsent on Undo, flushed on page hide; `trip_id` minted at the tap); find by phone / name / area / D-number; Later today; Rush (DR-14); empty board; Areas sheet with pause (DR-5, managers); tablet landscape and portrait tabs |
> | One delivery (drawer) | Q1 row, #3, #4, #5, #6, #13 (DR-6), #14 (DR-7), cancel paths (D-5, D-6) | address / phone / landmark shown (DR-1); what cannot be done says why; came back with reasons and "Ask a manager to blacklist" (12-Q41); change address with the new charge and time shown first; cancel as one request; manager charge with presets from the rules |
> | Takeaway strip (G-C28) | Q1 | counts, riders in, Send bags without leaving the takeaway cart |
> | Kitchen / Pass | P-2 + DR-8 | PAID / NOT PAID / CASH AT DOOR |
> | Answer cards (manager phone) | 01d | `rider_short` (Faisal owes it / Approve as a loss / Reject), `blacklisted_cod` (newest 2 entries, DR-13), PIN step |
> | Manager tools → Customers | 13 Q2, Q3 (DR-11), #3 – #10 | search with order count and Pay-first tag; sheet; blacklist / lift; backfill page as built |
> | Desk Riders / RiderSettle ("Rider cash") | Q2, #8 – #10 (task 10) | one-screen return, note counting (device only), short to a manager always (12-Q37), Repay / Write off |
> | Rider phone ("Phones and paper") | — | deferred (owner 2026-12-20, task 12) |
>
> **⚠️ v1.5 permit answer at once (owner 2026-12-20, "likh do"; delivery e2e 12-delivery-a a3):** a requester's permit wait (#7 `blacklisted_cod`, on the order screen and in the drawer's Collect-at-the-door) reads my-requests **on the 01d `alert_closed` frame of its own pending request** — the hub already sends it to the requester's staff sockets (01d §6.2 step (10)), so the cash-once answer shows at once; the 15 s my-requests poll and the reconnect read stay as the fallback. No hub, frame or 01d change: the client routes the frame (ids only) from StaffApp's alert socket to the permit hook. Test: the hook re-reads on its alert's close and not on another alert's; e2e a3 sees the approval without waiting for the poll.

> **Design (lead 18 Dec):** the owner's handoff (195 frames, MAPPING / CHANGES / GAPS / TAPS / SIGNOFF) is not yet in the repo; task 11 waits for it to be committed under `docs/design/handoff/12-delivery/`. Its 94 **PROPOSED** frames ("Fix first" A1 – A7, delivery strip on Takeaway / Cash desk, Repeat last order, one-screen rider return, read-back line, Hold, "bring change", note-by-note counting, caller ID, rider app) are **not** built until a spec row carries them. ⚠️ v1.5 (owner design round 2026-12-20, 12-Q40 – Q45): the owner gave the canvas "Delivery and Customers" (77 frames); its gaps are `docs/design/handoff/12/GAPS-*.md` and the rows DR-1 – DR-16 carry the delivery strip, Repeat an old order, the read-back step, Hold (device draft only; no hub `hold` on a delivery, §4), "bring change" (tender), so those frames are built; still not built: note-by-note counting and the one-screen rider return (wait for #8), caller ID, the rider app (task 12, owner: not now). Client work **reuses the generic order screen** (`apps/client/src/features/staff/orders/order-screen/*`, `orders/send/*`, Pass `features/pass/*`) and turns takeaway-only branches (`order_type === 'takeaway'`) into generic ones — never a copy.

**Design round first (owner 12-Q19; D3-M20):** the 05-desk designer draws the **Delivery New-order**, **Delivery Board** and the revised **RiderSettle** frames under `docs/design/handoff/12-delivery/`, from §6.3's data; the owner signs off before §11 task 11. RiderSettle changes: drop the house number; float rows; short-reason chips; "will be marked delivered"; blocker per row; needs-a-manager / pending / withdraw; the manager's owed-or-loss result; extra; done; header counts only OUT / DELIVERED (not came-back); the receivables strip with Repay / Write off; drop the "LATER / not in the pilot" notes (CHANGES R2-13, GAPS G-14).

| Screen | Build | Behaviour |
|---|---|---|
| Delivery — New order | P | Phone → 13 chip; saved-address picker (masked below `branch`) or New + "Save for next time" ("Address not saved — 5 already, ask a manager" when skipped); area; landmark; note; **COD pre-selected**; deliver at; charge preview; min-order warning. Send → D12. Prepaid → desk pay panel (not offered at a non-crediting branch). Not sent card on replay refusal. |
| Delivery — Board | P | Columns Cooking · Ready · Out · Delivered (to collect) · Came back; late red; riders strip; Send with rider; Delivered / Came back ("Ask a manager to blacklist this number" when the caller cannot blacklist, 13-Q12); Change address, Send again, Cancel (one tap raises the per-order requests or returns); refetch on `delivery_board_changed`. ⚠️ v1.6 (QA 2026-12-21, R3-05): a `CustomerBlacklisted` / `CustomerBlacklistLifted` commit sends `delivery_board_changed` too (every delivery key in engine memory; 0 statements), so a came-back COD bag greys ("Blacklisted · pay first", R-2 `cod_blacklisted`) the moment the manager approves — before, the card stayed pickable until some other delivery event refetched Q1. `DispatchTrip` already refuses it (test 10). |
| Desk rail Riders | P (after gate) | the redesigned RiderSettle; Repay / Write off on receivables. |
| 01d answer card `rider_short` | P (task 11) | Two buttons **Approve as loss** / **Approve as owed** (sends `decision_values.book_as_owed`), `note_now` shown, Reject (H4-m15). |
| RiderSettle extras | P (task 11) | per delivery: Buyer ID, Waive, **Paid at door — {wallet} + number** (S-12), **Refused items** (raises the comp request, CH-5) |
| Day close | P | 05's unbilled list + Carry over; 05's waiting-requests list (incl. 12's two kinds and returns); warnings with age. |
| Rider app | L | §6.4, §6.5 |

Client order-type switches (annex A, client rows) land with task 11. Strings `delivery.*`, `rider.*`, `errors.*` in every tenant language.

---

## §9. Error catalogue additions

> **⚠️ Developer notes for owner review (task 10, lane SETTLE, 2026-12-20; recorded by task 11a):**
> 1. `PAYMENT_MODE_INVALID` (422) — this spec and Foundation v1.22 call it "reused", but no earlier spec had added it; it is now appended to `@pos/domain/src/errors.ts` and its pin (§6.2 append, no bump).
> 2. #9 `RepayRiderShort` / #10 `WriteOffRiderShort` on an unknown `receivable_id` → `400 VALIDATION_FAILED` (path `receivable_id`); this spec names no code for it.
> 3. #9 takes the cash into the **caller's own open drawer shift** and refuses when another person holds that drawer (billing's `moneyShiftOf` rule), the reading of BL-4's "cash in; `moneyShiftOf` with a drawer".
> 12-Q46 closed by the owner 2026-12-20: #13 is `any-staff` (00 v1.24 H-A1).
> ⚠️ 12-Q49 (owner 2026-12-20 23:48) replaces it: #13 needs the Delivery screen's permissions (`take-order` or `dispatch-delivery`), 00 v1.25 H-B1 / H-B2.

| Code | Status | Details |
|---|---|---|
| `DELIVERY_DISABLED` | 409 | `{}` |
| `DELIVERY_AREA_INVALID` | 422 | `{ area_id }` |
| `DELIVERY_PREPAID_ONLY` | 409 | `{ open_entries, last_at }` |
| `DELIVERY_PREPAID_UNAVAILABLE` | 409 | `{}` |
| `DELIVERY_CHARGE_TAX_CLASS_REQUIRED` | 422 | `{}` |
| `DELIVERY_NOT_DISPATCHABLE` | 409 | `{ order_id, reason }` |
| `RIDER_INVALID` | 422 | `{ rider_staff_id }` |
| `DELIVERY_NOT_OUT` | 409 | `{ order_id, state }` |
| `DELIVERY_STATE_CHANGED` | 409 | `{ order_id, state, trip_id }` |
| `DELIVERY_NOT_EDITABLE` | 409 | `{ order_id, state }` |
| `ORDER_NOT_DELIVERY` | 422 | `{ order_id }` |
| `DELIVERY_CHARGE_LOCKED` | 409 | `{ order_id }` |
| `DELIVERY_BILL_FROZEN` | 409 | `{ order_id, state }` |
| `DELIVERY_PERMIT_PENDING` | 409 | `{ alert_id }` |
| `DELIVERY_PERMIT_INVALID` | 409 | `{ alert_id, reason }` |
| `DELIVERY_NOT_SETTLEABLE` | 409 | `{ order_id, state, blocker? }`; ⚠️ Changed by 12r v0.9 (RC-8): + `blocker: 'bag_not_checked'`; ⚠️ Changed by 12r v0.9 (DP-5, DP-11): + `'door_payment_changed'`, `'door_payment_low'` |
| `TRIP_FLOAT_NOT_OPEN` | 409 | `{ trip_id }` |
| `FLOAT_NEEDS_DRAWER_SHIFT` | 409 | `{}` |
| `DELIVERY_SETTLE_PENDING` | 409 | `{ alert_id }` |
| `RIDER_SHORT_APPROVAL_STALE` | 409 | `{ should_minor, short_minor }` |
| `RIDER_RECEIVABLE_EXCEEDED` | 409 | `{ open_minor }` |
| `RIDER_RECEIVABLE_CLOSED` | 409 | `{ receivable_id }` |
| `TRIP_ALREADY_EXISTS` | 409 | `{ trip_id }` |
| `SETTLEMENT_ALREADY_EXISTS` | 409 | `{ settlement_id }` |
| ⚠️ v1.5 `DELIVERY_AREA_PAUSED` | 409 | `{ area_id, until_ms }` |
| ⚠️ v1.5 `DELIVERY_PAY_PLAN_INVALID` | 409 | `{ order_id, reason }` |
| ⚠️ v1.5 `RIDER_NOT_IN` (12-Q45) | 409 | `{ rider_staff_id }` |
| ⚠️ v1.5 `RIDER_ON_TRIP` (12-Q45) | 409 | `{ rider_staff_id, open_keys }` |

Reused: `SHIFT_NOT_OPEN`, `PICKUP_TIME_INVALID`, `CUSTOMER_ADDRESS_NOT_FOUND`, `VALIDATION_FAILED`, `PERMISSION_DENIED`, `DAY_CLOSE_BLOCKED`, `PAYMENT_MODE_INVALID`.

---

## §10. Tests

`apps/hub/test/delivery/*.int.test.ts`; the gate overridden through deps. Test 40 = retransmit over #1–#10 (incl. different free text).

| # | Test |
|---|---|
| 1 | Gate off → `DELIVERY_DISABLED` even with the setting on; setting off → `DELIVERY_DISABLED`; both on → placed (rebuilt CHECK), D1, D2; takeaway tokens continue their own sequence |
| 2 | CR-5; the charge line at price 0 too; null station; not on ticket / Pass / engine; its category hidden from item reports (that part = test 2b, task 9); enable without a tax class → `DELIVERY_CHARGE_TAX_CLASS_REQUIRED` |
| 3 | Addition WAITING unpaid: same key / token, no charge line; dispatch requires its readiness and serves it; COLLECT includes it; a CR-4 re-run ignores it; addition when paid (WAITING), OUT, DELIVERED or CAME_BACK → `NOT_EDITABLE` (T5-m1) |
| 4 | Saved address copied to `delivery_texts`; a later 13 edit leaves it; a masked picker copies the full text; a typed address with "Save" writes 13's `customer_texts` and the **next order's picker returns the text** (D3-M14) |
| 4b | Masked caller, customer with 5 addresses, "Save" ticked → order placed, `address_saved: false`, nothing evicted (13-Q7) |
| 5 | Area invalid → 422; address both / neither → 400; another customer's `address_id` → 404 |
| 6 | Blacklisted + COD → `PREPAID_ONLY`; prepaid → placed; prepaid at a non-crediting branch → `PREPAID_UNAVAILABLE` |
| 7 | Promise + travel; door → pickup; too early → `PICKUP_TIME_INVALID` |
| 8 | Two-point order with one point Ready → `not_ready`; no-point lines don't block; a drink on an `is_counter` station is Ready at fire and does not hold dispatch (03a v1.2.19, H4-m17) |
| 9 | Prepaid unpaid → `not_paid` |
| 9b | COD paid at the desk while WAITING → travels PAID; Delivered → SETTLED `via 'prepaid'` |
| 10 | Double dispatch → `already_out`; open void request → `cancel_pending`; root cancelled with a live addition → `partly_cancelled`; blacklisted since came-back + COD unpaid → `cod_blacklisted`; an open `remove_payment` / `reopen_bill` request → `cancel_pending` (an open `remove_service_charge` is seeded by appending its `AlertRaised` directly, as BL-7 leaves no service charge to remove; T5-m10); an open `close_without_buyer_id` does not block (H4-m11) |
| 11 | Float without a drawer shift → `FLOAT_NEEDS_DRAWER_SHIFT` |
| 12 | Owner, Manager, Cashier (hold `dispatch-delivery`) never in the picker → `RIDER_INVALID` if sent; a Rider-role holder is pickable; Owner still holds every permission (`[05 #90]` green); Manager's seed has no `deliver-orders`; Rider TTL 4 h passes the CHECK |
| 13 | Dispatch serves every live line incl. the charge line (`servedDrafts`); Pass cleared. Ready alert: root ready + addition still cooking → no alert; both ready → **one** alert for the key, card `D12`, no charge line on the card, not held by the pickup gate; `counter_screen: 'delivery'` reaches Delivery-screen devices and `dispatch-delivery` holders, escalates as for takeaway, closes at dispatch; the kind registers at boot with the widened enum; takeaway #12 and D12 complete in one deadline tick → **two** alerts, each card with its own lines (D6-M2); the Pass card (catch-up and live) never lists the charge line (H4-m4, moved here from test 2, T5-m9); the Pass bag shows PAID / NOT PAID and a NOT PAID bag is still Ready, handed over and dispatchable when R-2 allows (P-2) |
| 14 | D-3 outcomes for #3 / #4 incl. SETTLED / CANCELLED → `STATE_CHANGED` |
| 15 | (L, task 12) late tap with an old `trip_id` → `STATE_CHANGED`; queued time clamped |
| 16 | Came-back blacklist rules; the note in both `delivery_texts` and `customer_texts`; `entry_id` hub-minted |
| 17 | Wrong address → change (texts replaced; cleared landmark deleted; audited) → re-send prints the new address |
| 18 | Unpaid cancel with an addition: one tap raises one request per order; all approved → both `OrderCancelled`, charge line voided `none`, due 0, CANCELLED |
| 18b | Part-paid unpaid cancel: voids first → balance < 0 → `out` per mode; a part-closed prepaid key: `ReopenBill` first, then voids (task 8). Between the voids and the `out`: day-close warning (task 9) and Z row "money held" (task 10), both cleared once net paid = 0 |
| 19 | Paid cancel, split bill: s1 cash, s2 JazzCash → two returns; **both refund in cash** (`ItemsReturned.refunds` one cash row each), owed until the cashier records them (12-Q27, 12-Q31); CANCELLED only after every unit of both invoices is returned; with branch rounding `up` a full return still cancels (H4-m3); a one-line return never cancels; one approved + one rejected → `partly_returned` blocks re-send |
| 19b | Paid WAITING cancel: returns + return-voids of unserved units; Pass / KDS drop them; no `OrderCancelled` emitted |
| 19c | Reopen of a paid WAITING key (`InvoiceCredited` without `return_id`) → state unchanged, that invoice dead; the test appends the 05 / 02b events directly (delivery submit lands in 7b; H4-n8) |
| 20 | #5 in OUT → `NOT_EDITABLE`; WAITING unpaid → re-priced; live payment → kept |
| 21 | #6: OUT → `BILL_FROZEN`; billed / live payment / comped charge → `CHARGE_LOCKED`; `requires_approval` → 403; discount leaves the charge line undiscounted |
| 22 | Rider slip fields + golden; no bill printer → `printed: 0`, dispatch commits; reprint needs `dispatch-delivery`; unprinted slip jobs purged at day close |
| 23 | Reset + replay → identical projections; `delivery_texts` untouched; `eraseCustomerDeliveryTexts` deletes only that customer's root address / landmark rows, 1 statement (D6-n7) |
| 24 | `blacklisted_cod`: approve → COD + `Used`; each `PERMIT_INVALID` reason; `PERMIT_PENDING`; details carry no phone |
| 25 | Settle exact: 3 keys + 1 float; Δ = given; float −/+ on their shifts; settlement slip; the shift paper and X add up with the rider rows (H4-m8) |
| 26 | Settle short 60 with reason → loss, Δ = given, variance 0 |
| 27 | Extra 50 → Δ = given |
| 28 | Rider's day: short 60 → pending (⚠️ v1.4 12-Q37: any short, no threshold); rider keeps the cash; manager approves as owed → re-send settles, `RiderShortBooked`, **no drawer movement**; next day `RepayRiderShort` 20 on another shift (+20 there, `mode_id` on the event); write-off 40; `rider_receivable_moves` rows; Z day 1 and day 2 lines |
| 29 | Permit stale / reused; withdraw + re-count; `DELIVERY_SETTLE_PENDING` for an overlapping attempt; `note_now` shown to the approver, not to the requester or an informed row; the requests query's statement count unchanged (D6-m3) |
| 30 | Settle with an OUT unpaid key and a paid OUT key; staged order pinned: the OUT key folds DELIVERED → SETTLED `via 'desk'` → `via 'rider'`, never `prepaid` (H4-m2) |
| 31 | Desk `AddPayment` on a DELIVERED unpaid key → `BILL_FROZEN`; a rider-settled key reopened → stays SETTLED; float back → `TRIP_FLOAT_NOT_OPEN` |
| 32 | Statements pinned: #2 = 12 / 16 / 30 for n = 1 / 3 / 10 (10 + 2n); #8 n = 1, 3, and n = 2 with one paid-at-door key (≤ 13 + 25n + d); 31 keys → 400 |
| 33 | Day close: unbilled → 05 refusal; `CarryOverOrders` passes, date kept; paid CAME_BACK pending return → `requests_open` (05's guard); after approval → warning, Z "Refunds owed"; paid OUT, open float, open receivable → warnings |
| 34 | Board: 4 statements at 150; `truncated` past 300; no address / phone / money; Delivered column; `late`; `delivery_board_changed` triggers refetch |
| 35 | `rider-cash`: should = Σ cash due + Σ float; blockers; receivables; `short_today_minor`; statements = 5 (H4-m5) |
| 36 | No delivery frame carries an address, phone or note; `OrderContactSet` of a delivery reaches only sockets of `orders.placed_by` (live and catch-up), not other cashier kiosks; `eta-preview` with a phone → 400, URL redacted; rider money only on shift-audience sockets; `RiderShortWrittenOff` reaches only `close-shift-for-others` holders (D6-n1) |
| 37 | Reused client ids |
| 38 | WAITING unpaid cancel: nothing cooked → stage-1 incl. charge; cooked → voids incl. charge |
| 39 | (task 11) queued delivery submit refused on replay → Not sent |

> ⚠️ v1.6 (QA, owner 2026-12-21, R3-10): **no offline delivery, refused at Send.** "Hub live" for a delivery Send is the pill's Live — the socket up **and** the hub answering reads (the socket alone stayed up while every request failed, so Send went on and the order sat in the queue saying "It will send when the hub is back"). A delivery Send never enters the device queue: it goes to the hub directly, kept in flight as a FREE table's first Send (02b DN-2): no answer → asked once more by the same command id; still none → toast "Not sent — the hub did not answer. A delivery is never sent later: send it again when the hub is back.", the cart stays, and its next Send (cart unchanged) resends the same command id and payload (a committed first send answers its stored 2xx: never a second D-number). Q-1 (l) stays as the hub's defence. Test 39 + client tests in `order-screen-delivery.test.tsx`.

| 40 | Retransmit #1–#10 incl. different free text |
| 41 | Settle pre-check: a key with `BUYER_ID_REQUIRED` → `NOT_SETTLEABLE { blocker }`; with `buyers[]` on #8 → settles and `invoice_buyers` holds it, the event log and `processed_commands` do not; a bad `tax_id` → `buyer_invalid`, nothing written; a cashier's waiver from RiderSettle → request → approved → settles; another desk holds the bill → `held_elsewhere`; `closeBlockers` parity with every `CloseSplit` refusal; a COD key with **no bill** → waiver by `order_id` opens it → request → approved → settles (D6-M1) |
| 42 | Own settle / repay / write-off → `403 own_request` |
| 43 | Freeze: discount, comp, comp removal, void, return, reopen, payment removal, desk payment, `CloseSplit`, `SetSplits` on an OUT key → `BILL_FROZEN`; `WaiveBuyerId` is **not** frozen; an approval during the freeze → 409 at apply, the request stays open until withdrawn; after CAME_BACK allowed |
| 44 | Service charge 0 on delivery with scope `every_bill`, absent and `dine_in` (BL-7); tax by line classes; fiscal flag honoured at settle; an **existing** billing document keeps `delivery: false` until the owner switches it (12-Q35) |
| 45 | Z Riders and Delivery open rows (§4.3) incl. repaid, written off, refunds owed, floats from an earlier day |
| 46 | `ORDER_NOT_DELIVERY`; #7 `{ needed: false }`; #2 over 30 → 400; #8 without a drawer shift; `SHIFT_NOT_OPEN` on #8; #8 without `take-payment` → 403 (D6-n4) |
| 47 | Thresholds stored in minor units scale by 10^exponent (3-decimal tenant) |
| 48 | P-1 goldens (no customer name on the kitchen ticket); K-1 routing warning; the delivery kitchen ticket shows PAID / NOT PAID (P-2) |
| 49 | Cash due vs balance: wallet rate 5 % ≠ cash rate 16 %, a part JazzCash payment → should-bring = Σ `cash_due_minor` (60 800 vs balance 55 000); settle closes with variance 0; `mode_id` ≠ the read cash mode → `PAYMENT_MODE_INVALID` |
| 50 | Zero-due (fully comped) unpaid key → settled without a payment line |
| 51 | `AnswerRequest.decision_values` refused on other kinds, required for `rider_short` approve |
| 52 | `settled_via`: settle → `via 'rider'` after the inner close; reopen of a rider-settled key → stays SETTLED, not on Q2; desk-settled key reopened → stays SETTLED, not frozen, not on Q2 |
| 53 | COD key: `SetSplits` → `DELIVERY_BILL_FROZEN` in WAITING and OUT; prepaid key splits before dispatch |
| 54 | Day close: an open `rider_short` → `DAY_CLOSE_BLOCKED { reason: 'requests_open' }` and it shows on the X "waiting" list; the cashier withdraws → the close passes; same for an open `blacklisted_cod`; an open delivery return blocks through 05's own guard |
| 55 | `RiderSettled` over a key SETTLED `via 'desk'` in the same batch flips it to `via 'rider'`; replay gives the same result |
| 56 | (L, task 12, with 13's L4) 13 `ArchiveCustomer` erases that customer's delivery address / landmark texts (`eraseCustomerDeliveryTexts`) |
| 57 | Paid at door: rider slip prints "Cash Rs 1,740 · JazzCash / Easypaisa Rs 1,580" (wallet 5 %, cash 16 %), and one line when the rates are equal; Q2 `door_dues` matches; a COD key marked JazzCash + number → 05 JazzCash `in` of exactly the printed wallet price with the reference, invoice at the wallet rate, should-bring drops its cash due; a cash or card mode, a mode with no authority code on a fiscalized bill, a missing / duplicate reference → `door_payment_invalid`, nothing written (12-Q33, 12-Q37); a wallet with no authority code at a fiscalized branch is not printed and not in `door_dues` (R5-m1) |
| 58 | Refused item: DELIVERED key, manager-approved `CompLine` of one line → Q2 cash due lower, settle with no short; the comp request still open at Settle → `comp_pending`; the same comp on an OUT key → `BILL_FROZEN` (12-Q34) |
| 59 | Addition to a paid WAITING key → `NOT_EDITABLE`; a new delivery for the same phone is accepted and can share the trip (12-Q36 withdrawn) |
| 60 | Came-back + blacklist: each 12 reason maps to its 13 reason (13-Q11); `customer_cancelled` without a note → accepted |
| 61 | (v1.5 DR-1) Q1 on a `delivery`-screen device: name, phone, address, landmark, items count, placer, came-back time, ready estimate; the same query from a device without the `delivery` screen → those fields absent; 6 statements; no `contact_viewed` rows |
| 62 | (DR-2) riders: free after a trip (`in_since` = first dispatch), out with stops in dispatch order and `back_by` = dispatched + 2 × max travel + 5 min, `not_out_today`; `to_hand_in_minor` = cash due + open floats |
| 63 | (DR-3) `pays_with_minor` below due → 400 `below_due`; on prepaid → 400 `cod_only`; stored on the key; rider slip "THEY GIVE / BRING CHANGE"; an addition keeps `pays_with`, the slip's change follows the new due |
| 64 | (DR-4) snapshot carries aliases; owner page validation (≤ 5, 1 – 40, unique) |
| 65 | (DR-5) pause → #1 and #5 refuse `DELIVERY_AREA_PAUSED`; after `until_ms` they pass with no event; lift (`null`) passes; without `pause-delivery-area` → 403; same value → `changed: false`; audit rows |
| 66 | (DR-6) reprint before dispatch prints "NOT SENT YET" and no rider; after dispatch prints rider and bag; CANCELLED → 409 `DELIVERY_NOT_EDITABLE`; retransmit → one job; audit row |
| 67 | (DR-7) prepaid WAITING unpaid → COD; paid / billed → `PAY_PLAN_INVALID paid`; OUT → `state`; already COD → `not_prepaid`; blacklisted without permit → `DELIVERY_PERMIT_INVALID`; with permit → `BlacklistedCodUsed`; kitchen mark follows |
| 68 | (DR-8) goldens: PAID / NOT PAID / CASH AT DOOR on the kitchen ticket; the Pass bag the same; 0 extra statements |
| 69 | (DR-9) rider slip goldens: name, by-time, charge line, "bag n of m"; kitchen ticket still without name |
| 70 | (DR-10) Urdu `address_text` / `landmark` / new `customer_name` on #1 and #5 → 400 `not_printable` |
| 71 | (DR-11) 13 Q1 `orders_count`, `open_deliveries` (≤ 3, rider and door time when OUT); Q3 `orders_count`; statement pins |
| 72 | (DR-12) 02b `customer-orders`: last 3 with lines, menu-gone flagged (02b's own tests apply) |
| 73 | (DR-13) the `blacklisted_cod` card carries the newest 2 entries |
| 74 | (DR-14) settings `slow_kitchen_ms`, `rush_open_orders` in the snapshot with defaults 25 min / 10 |
| 79 | (DR-15) mark in → Q1 `free` with `in_since`; out → `not_in` with `out_at`; in again → new `in_since`; a non-rider → `RIDER_INVALID`; without `dispatch-delivery` → 403; no open day → `BUSINESS_DAY_NOT_OPEN`; next business day starts empty; retransmit → `changed: false`; audit rows; (12-Q45 ruled: see 79b, 79c) |
| 79b | (12-Q45) DispatchTrip of a rider not marked in today → `RIDER_NOT_IN`; marked in → passes; marked out → `RIDER_NOT_IN`; the R-1 rider check comes first (a non-rider → `RIDER_INVALID`) |
| 79c | (12-Q45) mark out with an OUT or DELIVERED key or an open float → `RIDER_ON_TRIP` with the open keys; after Came back (CAME_BACK only) → passes |
| 80 | (DR-16) #4 `ask_blacklist` by a caller without `blacklist-customer` → `blacklist_request` raised to `blacklist-customer` holders with mapped reason and note; approve → `CustomerBlacklisted` (entry by the approver); reject → none; second ask on the same order → the open alert; withdraw; never in `requests_open` at day close |
| 81 | (DR-9, 12-Q44) rider slip golden prints the order note |
| 75 | (task 11b) client unit: board find by phone / name / area / D-number; send with 5 s undo (unsent on Undo, flushed on page hide); load-check warnings; charge presets = distinct rule amounts + default + Free |
| 76 | (task 11b) client unit: order screen delivery arm — phone first, address picker (masked arm), new address with alias search, pay plan, tender, read-back, open-delivery banner, Send waits for phone + area + address |
| 77 | (task 11b) Takeaway strip: counts, Send bags without leaving the takeaway cart |
| 78 | (task 11b) e2e `12-delivery` grows: call → board → send → delivered / came back → change address → cancel (kiosk, en + ur) |
| E1 | e2e `12-delivery` (kiosk, en + ur) |
| L1–L5 | (L) app taps queued / clamped; `checked-in-handler` lets the trip's rider and the dispatcher (fallback, audited); door payment counted only when ticked on RiderSettle; door payment after a cancel → `DoorPaymentOwedBack`; QR / card references |

**Acceptance:** G1-1 (8–17); G1-2 (5); G1-3 (6, 9, 25, L3); G1-4 – G1-6 (L1, L2); G1-7 (8–12); G1-8 (25, 30, 35); G1-9 (26, 28, 29); G1-10 (16–19c, 38); G1-11 (6, 24); G1-12 (E1); G1-13 / G1-14 (2, 20, 21, 44); G1-15 (7, 20); G1-16 (33); G1-19 (11, 25); G1-20 (1); D0 (1); D1 (2–7); D2 (6, 9); D3 (8, 13, 48); D4 (10–13, 22); D5 (14–19c); D6 (25–31); D7 (44); D8 (33); D9 (38); D10 (45); runs 1–3 owner answers (§12.2 rows → 12, 28, 25, 33, 2, 20, 19, 30, 28, 33, 19, 47, 12/42, L1, 17, 43, 36, 44, 21, 28, 41, 33, 28, 28, L2, §8, 1, §3.10, §8, 12) (D3-m31).

---

## §11. Build order (13's tasks 1–9 first; tasks 9–10 after the gate; D4-m1 re-sorted every test to the task that can pass it)

1a. Codes §9 + `errors.*`. 1b. Rider role seed; Cashier `dispatch-delivery`, `settle-rider-cash`; TTL (test 12) (the keys and `MANAGER_EXCLUDED` land in 13's task 1d; D6-n5). 1c. F-1 stream; ID-1. 1d. D-1 kinds (`apps/hub/src/delivery/kinds.ts`) + **both appended to `MANAGER_REQUEST_KINDS`** (D6-m4) + `AnswerRequest.decision_values` (test 51); AU-1 + `apps/hub/src/delivery/audit-map.ts`; H-1.
2a. 01a A-1 cloud DDL + `modules/delivery-settings` + snapshot (test 47). 2b. Owner pages (plain kit forms).
3. `deliveryCharge` + unit tests.
4. P event schemas + fixtures (L events in task 12); 02b `LinePriceSet`.
5. 02b Q-1 (a), (b): `orders` rebuild (through `0041`) + tokens.
6. Hub migration + `delivery` projection + `eraseCustomerDeliveryTexts` export (test 23).
7a. 05 BL-0 (pre-gate reads + `BillOrderType` arm + `branchCanCredit`) (test 19c).
7b. 02b Q-1 (c)–(m): delivery submit behind the gate (tests 1, 2 (not 2b), 4, 4b, 5, 6, 7, 36 minus the shift-audience part).
8. Commands #2–#7, permits, texts, Q1 `delivery-board` (D6-n6), D-4 reason mapping (test 60), additions gate (test 59), 03b / 05a K-1 + S-1, 03c P-1, 04 V-1 (tests 3, 8–14, 16–18, 18b (voids / `out` part), 20, 22, 24, 34, 37, 38, 46 (excl. #8), 48, 54 (`blacklisted_cod` part)).
9. **After the gate:** 05 BL-1, BL-2, BL-3, BL-5, BL-6, 02b Q-1 (n) `CompLine` freeze, the `delivery_charge` category hidden from item-sales reports (BL-6 row); (tests 2b, 18b (warning), 19, 19b, 21, 43, 58 (OUT refusal),  53, 54 (return part)).
10. **After the gate:** 05 BL-4, BL-7: #8 – #10 (incl. S-12 paid at door), shifts fold, shift paper / X rider rows, Z, Q2, shift audience, D-1 `note_now`; **flip the gate default** (tests 25–33, 35, 36 (shift audience), 41, 42, 18b (Z row), 44, 45, 46 (#8), 49, 50, 52, 54 (`rider_short` part), 55, 57, 58).
   > ⚠️ v1.6 task 10 status (developer 2026-12-20): built — #8 – #10, shifts fold, shift paper / X / Z rider rows and DELIVERY OPEN (05 v1.0.102 DZ-1 – DZ-6), day-close warnings, Q2, D-1 `note_now`, the settlement slip; **the gate default is flipped**: `HubDeps.deliveryBillingReady` absent = **on**, so a branch takes delivery orders once its owner switches `delivery.enabled` on (the per-branch setting stays the only switch; a hub may still pass `() => false`). Tests 25 – 33, 41, 45, 46, 50, 52, 55, 58, 18b built. Not built: test 57 and S-12 paid at door (door payments need the rider app — owner 2026-12-20: not now); test 49 (a per-mode tax rate fixture) and test 44's fiscal-at-settle part (lands with 05 v1.0.101 FB-7, the Final bill choice at settle) — listed for a follow-up.
11. Design round signed off, then client: 05a S-1 screen, Delivery tab, desk Riders (E1, 39).
11a. **⚠️ v1.5 hub, after the owner approves v1.5:** DR-1, DR-2 (Q1), DR-3 + DR-5 (hub `0050`), DR-6, DR-7, DR-8, DR-9 (03c goldens), DR-10, DR-11 (13 v1.2), DR-12 (02b `customer-orders`), DR-13, DR-4 + DR-14 (cloud `0035`, owner page, snapshot) DR-15, DR-16 (tests 61 – 74, 79 – 81).
11b. **⚠️ v1.5 client** (from the canvas, reuse plan in the gap files): the order screen's delivery arm, the Delivery board, one delivery (drawer, came back, change address, cancel, charge), the Takeaway strip, the kitchen / Pass marks, the 01d `rider_short` and `blacklisted_cod` answer cards, Manager tools → Customers; desk Riders / RiderSettle after task 10 (tests 75 – 78, E1). Screens whose data already exists (§12.15 "exists" and "client-only" rows) may start before 11a.
12. **L:** rider app, L events, `my-trips`, door payments (#11), S-1 `device_type`; 13's `ArchiveCustomer` wired to the erase export (15, 56, L1–L5).
Test 40 (retransmit) grows with each task's commands; test 23's rebuild time is measured in `test:perf` with a target of **≤ 2 s for 30 days of a pilot branch (~200 deliveries/day)** (D4-n3, D5-n7).

---

## §12. Done, decisions, deferred, fix maps

### 12.1 Definition of Done

Every §10 test passes once with its number (gate + `lane-e2e`); handler counts pinned; fixtures and goldens; §4.3 rows applied with "⚠️ Changed by 12"; strings; the tax-authority answer and the lead's gate date recorded in `docs/OPEN-QUESTIONS.md`; **when PRA is switched on (after the pilot, owner 17 Dec):** delivery fiscalization switched on at the branch (12-Q35); the design round signed off; owner dry run: 10 phone orders, 3 trips, an addition, an unpaid cancel, a paid split-bill came-back refunded in cash, a COD paid at door by JazzCash, a refused item comped at settle, a wrong-address re-send, a day's shorts crossing the threshold booked as owed, repaid in part next day and the rest written off, carry-over at day close.

### 12.1a Endpoint checklist

| Endpoint | Kind | Permission | Tests |
|---|---|---|---|
| `submit-order` (delivery) | command (02b) | `take-order` | 1–7, 4b, 24, 36, 39, 40, 41 |
| `dispatch-trip` | command | `dispatch-delivery` | 8–13, 22, 32, 37, 46 |
| `mark-delivery-delivered` | command | handler-checked | 14, 15, L2 |
| `mark-delivery-came-back` | command | handler-checked | 14–17 |
| `set-delivery-address` | command | `take-order` | 17, 20 |
| `set-delivery-charge` | command | `remove-service-charge` (allowed) | 21, 46 |
| `request-blacklisted-cod` | command | `take-order` | 24, 46 |
| `settle-rider` | command (05) | `settle-rider-cash` + `take-payment` | 25–32, 41, 42, 46, 49–51 |
| `repay-rider-short` | command (05) | `settle-rider-cash` | 28, 42 |
| `write-off-rider-short` | command | `close-shift-for-others` | 28, 42 |
| `delivery-board` | query | `take-order` / `dispatch-delivery` | 34, 36 |
| `rider-cash` | query | `settle-rider-cash` | 35 |
| L: `my-trips`, `record-door-payment` | | rider / handler-checked | L1–L5 |

### 12.2 Decisions (owner)

| # | Decision |
|---|---|
| OQ-1 | charge amount = the root's live lines after comps, before discount / SC / tax, excl. the charge line |
| OQ-2 | re-run only on an address change while unpaid and not OUT |
| OQ-3 | every point of the key Ready |
| OQ-4 | ≤ 10 per trip |
| OQ-5 | ~~short threshold 100 major (per rider per day, 12-Q16)~~ — superseded by 12-Q37 (v1.4): every short asks a manager |
| OQ-6 | riders hold a PIN, unused in the pilot |
| OQ-7 | float from the caller's drawer shift |
| OQ-8 | COD paid at the desk before dispatch travels as paid |
| OQ-9 | `rider_short` answerers `close-shift-for-others` |
| OQ-10 | carried rows keep their date |
| OQ-11 | invoice-at-settle refused by the authority → "Rider to collect" close at dispatch |
| OQ-12 | `SetDeliveryCharge` managers only |
| OQ-13 | one charge line per root, price ≥ 0 |
| Run 1 Q1–Q8 | PIN; receivable no drawer movement; invoice at settle; `CarryOverOrders`; charge as a system line; re-run on area change while unpaid; paid came-back refunds the charge; settle may include OUT |
| Run 2 12-Q1 – Q12 | manager decides owed / loss; day close (now 12-Q15); refund by mode (superseded by 12-Q31); float 2 000; Rider-role picker, no self-settle; L slice; address change before re-send; freeze once OUT; contact to the placer; tax = fiscal flag + charge class; gate date; OQ-11 / 12 / 13 |
| **12-Q13** | rider short = **12's own ledger**; repay on any shift in parts; manager writes off the rest; on the Z |
| **12-Q14** | buyer ID at the desk at settle (or waived there), never at intake |
| **12-Q15** | paid came-back blocks day close until the return is approved; then refund owed only warns; a non-crediting branch → delivery COD-at-door only |
| **12-Q16** | short threshold per rider per business day |
| **12-Q17** | the cash stays with the rider until approval |
| **12-Q18** | dispatcher fallback stays after the rider app, audited |
| **12-Q19** | the 05-desk designer draws the delivery screens; owner sign-off before task 11 |
| **12-Q20** | the cash-desk lead declares 05 stable at a named version (+ date); was due 8 Dec 2026; hard cut-off 31 Jan 2027 (open) |
| **12-Q28** | `rider_short` and `blacklisted_cod` are manager requests: on the manager's list, they block the day close until answered or withdrawn; 12's own return guard dropped |
| **12-Q29** | the buyer-ID waiver is never locked (no money moves); a cashier's waiver still needs a manager |
| **12-Q31** | every delivery return refunds in cash, owed until it leaves the drawer |
| **12-Q32** | never service charge on delivery, whatever the branch scope |
| **12-Q33** | cashier marks "paid at door" by wallet + transaction number on RiderSettle (P) |
| **12-Q34** | a manager approves a comp of refused items on a DELIVERED key before the settle |
| **12-Q35** | ~~switch delivery fiscalization on before go-live~~ → **owner 17 Dec: PRA after the pilot.** The branch's `fiscalize_by_order_type.delivery` stays off in the pilot; BL-5's default for new docs and test 44 stand; the go-live checklist item moves to "when PRA is switched on" |
| ~~12-Q36~~ | **withdrawn** (2026-12-08): no additions to a paid delivery; the customer places a new delivery |
| **12-Q37** | the rider slip prints the price for each accepted door payment method (cash and the branch's active wallet modes, not card), merged into one line when equal; a door payment records exactly that price |
| **Owner 10 Dec** | generic, not one restaurant; kitchen Paid / Not paid shown, never blocks cooking or hand-over (P-2); rider debt write-off from any device, logged (#10 is allowed-only, audited — unchanged); address English only for now; cashier and phone taker both take orders; the counter cashier dispatches; 4–6 riders |
| **Owner 17 Dec** | refunds cash only, card bills too (D-6 unchanged); PRA after the pilot (12-Q35); Pass shows every line of its stations + counter Ready tap, delivery bags the same way (K-1 unchanged); LAN printers only in the pilot |
| **Tax** | rates are branch config; the cash / wallet rates in tests 49 and 57 are fixtures, not rulings; no tax rule is changed by 12 (owner to confirm the real rates, lead 18 Dec) |
| **12-Q30** | 12 / 13 approved on condition that Foundation v1.18 does not change the §6 rules they use; if it does, a one-pass re-check |
| **12-Q21** | ask the tax authority now, before the gate date |
| **12-Q22** | COD pre-selected on New order |
| **12-Q23** | Rider idle TTL 4 h |
| **12-Q24** | buyer ID typed on RiderSettle per delivery, passed straight to the invoice, never stored by delivery; waive there too |
| **12-Q25** | a COD delivery bill keeps one split until settled; a prepaid one may split at the desk before dispatch; a half-paid split that comes back is reopened first, then cancelled |
| **12-Q26** | "Owner holds every permission" stays; the rider list shows only people who can deliver but cannot dispatch |
| **12-Q27** | a cash refund stays owed until the customer comes to the counter or the next rider carries it; recorded only when the cash leaves the drawer |
| 12-Q3 (closed by 12-Q31) | cash |

### 12.3 Deferred until needed

**⚠️ v1.5:** **Insight** (07) — **owner: required, later** (12-Q42); the rider phone frames (RiderStop, RiderWhy, RiderList, RiderEnd; G-M26 – G-M29) wait for task 12 (owner 2026-12-20: no rider app now); settling on a tablet (G-M30; owner 12-Q40 (19), later); the offline delivery flow (owner (5)); note-by-note counts on paper (G-M6). Live tracking, maps, distance pricing (06); aggregators, partner fleets, online ordering; time / day / tag rules; delivery menu prices; status page / SMS; per-rider performance reports (07).

### 12.4 / 12.5 Fix maps — runs 1, 2

In v0.4 §12.4, §12.5 (`docs/specs/12_Delivery_Spec_v0.4.md`). Run 1's HPA row H-1 of v0.3 is carried as this version's H-1 (D3-m2).

### 12.6 Fix map — run 3 (`docs/reviews/12_v0.4_hostile_run3.md`)

| Finding | Fixed in |
|---|---|
| D3-B1 receivable | S-8 12's ledger, #9, #10, `rider_receivables`, BL-4, Z, test 28 (12-Q13) |
| D3-B2 buyer ID | §6.1 #1 (removed), S-5, test 41 (12-Q14) |
| D3-M1 fold ties | §3.2 "what the fold reads", `delivery_orders`, `delivery_invoices` |
| D3-M2 reopen | CH-5, §3.2 `settled_via`, tests 31, 43 |
| D3-M3 cash due | §3.1, S-3, S-4, R-6, BL-0 `keyCashDue`, test 49 |
| D3-M4 split / non-crediting | D-6, §3.2 invoice rule, CH-5, §3.3, test 19, 6 (12-Q15) |
| D3-M5 additions cancel | D-5, R-2 `partly_cancelled`, test 18, 10 |
| D3-M6 owed carrier | S-7, row D-1 (b), test 51 |
| D3-M7 kind shape, Ready target | row D-1 (a), K-1 `screen_devices`, test 13 |
| D3-M8 pre-gate | BL-0, §11 task 7a, header |
| D3-M9 category | CH-1, A-1, test 2 |
| D3-M10 rider role | R-1, B-1, test 12 (12-Q23) |
| D3-M11 dispositions | §2, D-6, BL-3 |
| D3-M12 inventory | annex A (rows added / corrected) |
| D3-M13 print, counts | R-6, R-8, S-11, test 22, 32 |
| D3-M14 13 wiring | §3.3, D-4, tests 4, 4b, 16 (13-Q7, Q8) |
| D3-M15 placer mechanism | §3.11, Q-1 (h), test 36 |
| D3-M16 rider money audience | §3.11, BL-4, test 36 |
| D3-M17 v10 | 13 v0.5 D-1 (frozen incl. 12's keys), B-1 |
| D3-M18 split settles | S-6, `rider_settlements_day`, test 28 (12-Q16) |
| D3-M19 payloads | §6.1 #3 – #10, permit events |
| D3-M20 design | §8 design round, §11 task 11 (12-Q19) |
| D3-M21 door payments | §6.5, tests L4, L5 |
| D3-M22 cloud | A-1 DDL, scope, codes |
| D3-m1 step names | §3.3 |
| D3-m2 H-1 dropped | row H-1, §12.4 note |
| D3-m3 door command rows, handler-checked | §6.5, row H-1, F-1 |
| D3-m4 terminal taps | D-3 |
| D3-m5 SETTLE_PENDING | S-6 dedupe on the rider |
| D3-m6 billed excludes cancelled | §3.1 "paid" |
| D3-m7 return-void no cancel | D-6 |
| D3-m8 refused approvals | CH-5 |
| D3-m9 mixed / part-paid cancel | D-5, test 18b |
| D3-m10 re-send COD blacklisted | R-2, test 10 |
| D3-m11 refunds owed | D-6, §3.9, Z, test 33 |
| D3-m12 CR-3 vs CR-4 | CR-3 |
| D3-m13 Z receivables | Z rows, test 45 |
| D3-m14 zero due | S-2, test 50 |
| D3-m15 migrations | §5 |
| D3-m16 token index | Q-1 (a), (b) |
| D3-m17 unused columns | §5 |
| D3-m18 caps / Z index | Q1 `truncated`, Q2 ≤ 60, `delivery_trips_float_shift` |
| D3-m19 counts | #7, Q2, Q3 |
| D3-m20 texts retention | §5 |
| D3-m21 cleared texts | D-7 |
| D3-m22 comped charge | CH-2, test 21 |
| D3-m23 lock order | CH-2 |
| D3-m24 dispatcher fallback | D-1, test L2 (12-Q18) |
| D3-m25 tracking | `docs/OPEN-QUESTIONS.md` |
| D3-m26 test 15 | task 12 |
| D3-m27 no-force | §3.9 (12-Q15) |
| D3-m28 custody | S-6 (12-Q17) |
| D3-m29 L schemas | §11 task 4 / 12 |
| D3-m30 OQ-11 / PRA | §3.10 (12-Q21) |
| D3-m31 acceptance | §10 acceptance |
| D3-m32 untested | tests 46, #1 count |
| D3-m33 eta log | §3.11 |
| D3-m34 unprinted retention | R-6, test 22 |
| D3-m35 approver reads the note | #8 `attempt_id`, D-1 `note_ref` |
| D3-m36 #5 audit | D-7 |
| D3-m37 kitchen name | P-1 |
| D3-m38 cod details | D-1 (a) |
| D3-m39 wire order_type | Q-1 (m) |
| D3-m40 rows name targets | §4.3 column |
| D3-m41 served shape | R-5 |
| D3-n1 diagram | §3.2 redrawn |
| D3-n2 desk-money path | annex A full path |
| D3-n3 bag-ready | annex A "already excluded; verify" |
| D3-n4 maskCard | 13 v0.5 §4.2 |
| D3-n5 hashOmit | §6.1 |
| D3-n6 rebuild cost | test 23 timing in `test:perf` |
| D3-n7 batch fold order | §3.2 |
| D3-n8 `served_by` | A-1 |
| D3-n9 `door_payments` in P | Q2 (removed in P) |

### Annex A — order-type inventory decisions (re-grepped at `48e6769`; paths under `apps/hub/src/` unless given; lines move with each bump — the symbol named in each row is the anchor)

| Site | Decision for `delivery` |
|---|---|
| `orders/projection.ts:253` (`applyPlaced` returns for delivery), `:284-286` (`billKey`, takeaway only) | keep delivery; `billKey()` `'delivery:' + root` |
| `orders/contracts.ts:10` (`OrderType`) | + `'delivery'` |
| `packages/domain/src/kds.ts:88` (`ROUTING_WARN_ORDER_TYPES`) | + `'delivery'` (K-1) |
| `packages/domain/src/screens.ts:6` (`SCREEN_KEYS`, now incl. `inventory`) | + `'delivery'` (S-1) |
| `orders/commands/submit-order.ts:62` (payload `order_type` enum) | + `'delivery'` |
| `orders/commands/submit-order.ts:97` (addition gate: takeaway only) | accept a delivery root (§3.3 additions) |
| `orders/commands/submit-order.ts:101, 103` (`hold`, `bill_order_id`) | refused for delivery |
| `orders/commands/submit-order.ts:116-130` `checkOrderFields` | the `delivery` object only on delivery |
| `orders/commands/submit-order.ts` pickup check, token, contact source, print-slip (lines move with each 02b bump; locate by `pickup_at_ms`, `nextToken`, `OrderContactSet`, `print_slip`) | pickup for delivery from `deliver_at_ms`; per-type token; contact from `delivery.*`; no token slip for delivery |
| `orders/build-submit.ts:30` (`ORDER_TYPES`), `:60` (pickup only for takeaway), `:65-68` (per-type identity) | + delivery; pickup for delivery; `table_key` = the root's for additions; the null-station charge line |
| `orders/exports.ts:362` `priceCartDraft` | include |
| `orders/queries/eta-preview.ts:104, 212` | delivery pickup bounds |
| `orders/queries/open-orders.ts:78-79` (billed takeaway), `:224`, `:233` (`'all'` = takeaway + parking), `:341` (filter enum) | `'all'` includes delivery; a `delivery` filter value added |
| `orders/open-order-bill.ts:33, 40, 42` | include delivery (desk sees re-prices via `LinePriceSet`) |
| `orders/commands/request-unpaid-handover.ts` | exclude (delivery never hands over unpaid at a counter) |
| `db/migrations/0029_orders_takeaway.sql:24` | not used for delivery |
| `billing/commands/ensure-bill.ts:27` (`BillOrderType`), `:225` (key label) | BL-0 arm; keyLabel `DELIVERY D12` |
| `billing/commands/waive-buyer-id.ts:4-6` (comment), `:39` (payload), `:129` (`readOpen`) | BL-0: `order_id` xor `bill_id`; `readOpen` → `ensureBill`; its drafts before `BuyerIdWaived` / the request (D7-m1) |
| `billing/lanes/open-order-bill.ts:75, 93`, `kds/kinds.ts:22` | include delivery; `counter_screen` + `'delivery'` (K-1) |
| `billing/print/ready-times.ts:53, 62-63, 74-75` | exclude |
| `billing/commands/close-split.ts:265, 641, 658`, `billing/commands/print-docs.ts:170`, `billing/commands/print-cart-check-bill.ts:32-33, 50, 135, 150`, `billing/commands/print-check-bill.ts:224, 231` | identifier `DELIVERY D12`; check bill allowed |
| `billing/queries/desk-money.ts:242`, `billing/queries/reports.ts:335`, `billing/queries/open-bills.ts:112, 283, 289, 721`, `billing/queries/bill.ts:445, 787, 979`, `billing/queries/money-flags.ts:179` | label `DELIVERY D12`; include |
| `billing/unsent.ts:10, 19` | delivery paid-first |
| `packages/domain/src/kds.ts:5-8,16`, `packages/events/src/ws.ts:108-112, 119` | ID-1; wire `order_type` |
| `kds/details.ts:157-158`, `kds/commands/ready.ts:71, 113-114, 137-141, 233`, `kds/commands/handover.ts:77-82, 208` | identifier; Ready via `screen_devices`; no counter hand-over |
| `kds/order-screens.ts:9, 40`, `kds/exports.ts:13-14, 19`, `ws/kds-audiences.ts:16, 48-53`, `ws/point-catch-up.ts:89-94` (`NO_STATION_SQL`), `:522-523` | include on Pass / point screens; the charge line skipped on the Pass card (K-1) |
| `kds/bag-ready.ts:34-44` (FACTS_SQL token join), `:59-64` (line JSON + `item_id`), `:80` (order type), `:221` (bag key), `:143` (`counterScreen`), `:250` (`stationLess`), `:358` (card lines), `:368-377` (`counterInput`) | per K-1 (D5-M3): token join for delivery; `D12` identifier; charge line out of `stationLess` and the card |
| `print/render/jobs.ts:124, 137, 173, 253, 272-276, 434, 488` | identifier; who-line without the customer's name |
| `voids/identifier.ts:32-37`, `voids/lanes/handover-close.ts:4, 13, 19` | identifier; no hand-over close |
| `auth/device-upgrade.ts:30-32`, `auth/approve-pairing-request.ts` (locate by `screensOffered`) | no default screens for delivery |
| client (~140 hits / ~50 files) | task 11, after the design round; listed there (no client rows in this annex; D4-m9) |

### 12.7 Fix map — targeted check of v0.5 (`docs/reviews/12_v0.5_targeted_check.md`) + re-base on `48e6769`

| Finding | Fixed in |
|---|---|
| D4-M1 buyer capture | S-5, #8 `buyers`, test 41 (12-Q24) |
| D4-M2 Ready alert shape | row K-1, S-1, test 13 |
| D4-M3 kind shape, details | row D-1 (a), test 24, 51 |
| D4-M4 `settled_via`, reopened desk key | §3.2 rows, CH-5 list, S-10, `reopened`, tests 52, 55 |
| D4-M5 split COD bills | CH-5 one split, D-5 part-closed path, tests 53, 18b (12-Q25) |
| D4-M6 part-paid cancel order | D-5, §3.9, Z, test 18b |
| D4-M7 Owner invariant | R-1, row B-1, test 12 (12-Q26) |
| D4-m1 task order | §11 re-sorted |
| D4-m2 no failed close | CH-5 (withdraw), test 43 |
| D4-m3 cash mode | S-4, test 49 |
| D4-m4 mixed-mode refunds | D-6 (12-Q27), test 19 |
| D4-m5 partly returned | R-2, test 19 |
| D4-m6 Z moves | S-8 events, `rider_receivable_moves`, Z, test 28 |
| D4-m7 cash due shape | §3.1, test 49 |
| D4-m8 branch credit check | BL-0 `branchCanCredit` |
| D4-m9 annex lines | annex A refreshed on `48e6769` |
| D4-m10 served helper, R-8 | R-5, R-8 (10 + 2n) |
| D4-m11 13 contract | row C-1; 13 v0.6 |
| D4-m12 placer | §3.11, test 36 |
| D4-m13 dedupe | S-6 |
| D4-m14 door payments (L) | §6.5, F-1 |
| D4-m15 guard open returns | §3.9, test 54 |
| D4-m16 archive erase | row C-1, 13 v0.6 L-5, test 56 |
| D4-m17 blocker parity | S-5, test 41 |
| D4-m18 `table_key` departure | §2, Q-1 (c) |
| D4-n1 printer owner | R-6 |
| D4-n2 arrow | left as is: the re-send arrow is drawn to WAITING's column; the transition table (re-send: CAME_BACK → OUT) is the rule (D5-n1) |
| D4-n3 rebuild timing | §11 note |
| D4-n4 tenant_id, receivable_id | A-1 DDL, S-8 |
| Re-base | header, §2 "new on the base", Q-1 (a) through `0041`, migration `0042`, dependency versions |

### 12.8 Fix map — targeted check of v0.6 (`docs/reviews/12_v0.6_targeted_check.md`)

| Finding | Fixed in |
|---|---|
| D5-M1 day close / request kinds | §2, D-1 (a), S-6, §3.9 (no 12 guard), §3.12, §6.2, G-1 removed, tests 33, 54 (12-Q28) |
| D5-M2 buyer-ID waiver | CH-5 (`WaiveBuyerId` not frozen), S-5, Q2 `bill_id`, tests 41, 43 (12-Q29) |
| D5-M3 bag-ready | K-1 bag-ready part, annex A, test 13 |
| D5-m1 #2 statements | §6.1 #2, test 32 |
| D5-m2 short events, audience | §6.1 #9, #10 = S-8; §3.11 |
| D5-m3 race row | §3.12 |
| D5-m4 annex / pointers | annex A re-grepped with paths; §2, BL-0, S-5 |
| D5-m5 task placement | §11 (53 → 9, 18b split, 56 → 12, 54 split, 2 / 2b) |
| D5-m6 archive erase | §4.2 export, task 6; 13 v0.7 L-5 |
| D5-m7 permission wording | B-1; 13 v0.7 B-1 |
| D5-m8 approver note | D-1 (a) `note_now` |
| D5-m9 gate wording | header (round 12, BL-1 – BL-6), §12.2 12-Q20, README, OPEN-QUESTIONS |
| D5-m10 13 tests | 13 v0.7 test 21 |
| D5-m11 money held | D-5, Z (net paid ≠ 0), test 18b |
| D5-m12 #8 inner calls | S-5 schema, `buyer_invalid`, `held_elsewhere`, `take-payment`, no desk hold; #8; test 41 |
| D5-n1 arrow | left as is (§12.7 row reworded) |
| D5-n2 stale text | §3.3, §4.1; 13 header / changelog |
| D5-n3 `reopened` | column dropped; §3.2, S-10 |
| D5-n4 cash-due field | §3.1, BL-0 |
| D5-n5 subject stream | D-1 `rider_short` subject `shift` |
| D5-n6 Foundation draft | 12-Q30 (conditional approval) |
| D5-n7 rebuild target | §11 (≤ 2 s) |

### 12.9 Fix map — re-check of v0.7 (`docs/reviews/12_v0.7_recheck.md`)

| Finding | Fixed in |
|---|---|
| D6-M1 waiver with no bill | BL-0 `WaiveBuyerId.order_id`, S-5, test 41 |
| D6-M2 bag key collision | K-1 (bag key carries the type), annex A `:221`, test 13 |
| D6-m1 no `category_id` on lines | K-1 (match by `item_id`) |
| D6-m2 stale day-close text | §1, §8, Z |
| D6-m3 `note_now` | D-1 (a) (same-statement column, answerers only), task 10, test 29 |
| D6-m4 append timing | §11 task 1d, test 54 split |
| D6-m5 pointers | Q-1 (c), P-1, §3.11, §2 |
| D6-m6 13 erase wiring | 13 v0.8 task 14, L4, §4.1 |
| D6-n1 audience text | §3.11, test 36 |
| D6-n2 13 version refs | header, C-1 |
| D6-n3 `closeBlockers` args | BL-0, S-5 |
| D6-n4 `take-payment` | #8, §12.1a, test 46 |
| D6-n5 task 1b | §11 1b |
| D6-n6 Q1 task | §11 task 8 |
| D6-n7 erase test | test 23 |
| D6-n8 shift close | D-1 (a) |

### 12.10 Fix map — re-check of v0.8 (`docs/reviews/12_v0.8_recheck.md`)

| Finding | Fixed in |
|---|---|
| D7-m1 annex row, draft order | annex A `waive-buyer-id.ts`, BL-0 |
| D7-n1 `ChargeApplied` | BL-0 |
| D7-n2 `point_id` only | K-1 |

### 12.11 Fix map — full hostile run 4 (`docs/reviews/12_13_v0.9_hostile_run4.md`)

| Finding | Fixed in |
|---|---|
| H4-M1 refund mode | §2, D-6, test 19, DoD, 12-Q3 closed (12-Q31) |
| H4-M2 service charge | §1, §2, §3.10, BL-7, test 44 (12-Q32) |
| H4-m1 bill → key map | §3.2 fold, `delivery_bills` |
| H4-m2 settle write order | #8 staged script, S-4, test 30 |
| H4-m3 full return by units | §3.2, `delivery_invoices.units_*`, test 19 |
| H4-m4 charge line on the Pass card | CH-1, K-1, annex, test 2 |
| H4-m5 Q2 count | Q2 = 5, BL-0 `keyCashDue` returns `bill_id`, test 35 |
| H4-m6 13 exports | §4.1 row 13 |
| H4-m7 reason mapping | D-4, test 60 (13-Q11) |
| H4-m8 shift paper | BL-4, test 25 |
| H4-m9 audience field | §3.11, #2 `TripDispatched.shift_id`, S-8 `RiderShortBooked.shift_id` |
| H4-m10 fiscal flag on existing docs | §3.10, BL-5, DoD, test 44 (12-Q35) |
| H4-m11 cancel_pending | R-2, test 10 |
| H4-m12 paid at door | S-12, #8, §8, test 57 (12-Q33) |
| H4-m13 refused items | CH-5, §8, test 58 (12-Q34) |
| H4-m14 buyer vs blockers | S-5, BL-0 `buyer_keys` |
| H4-m15 answer card | §8 |
| H4-m16 `DeliveryDetailsSet` | §6.1 #1 |
| H4-m17 03a version | header, §2, test 8 |
| H4-n1 / n2 / n3 pointers | §2, Q-1 (f) |
| H4-n4 YAGNI columns | A-1 (`served_by`, `float_chips_json` dropped) |
| H4-n5 open bill at dispatch | **not taken**: the D6-M1 path is verified (run 4 found no fault in it) and opening at dispatch adds a write per key to R-8 |
| H4-n6 texts retention | §5 comment |
| H4-n7 #1 count | §6.1 #1 |
| H4-n8 test 19c | test 19c |
| 12-Q36 additions | §3.3, test 59 |
| 13-Q12 blacklist at the counter | D-4, §8 Board row |

### 12.12 Fix map — targeted check of v1.0 (`docs/reviews/12_v1.0_targeted_check.md`)

| Finding | Fixed in |
|---|---|
| T5-M1 cancel of a mixed key | **moot**: owner withdrew 12-Q36; §3.3 additions only to an unpaid WAITING key, test 3, test 59 |
| T5-M2 door price | R-6 slip prints each accepted method's price (merged when equal), Q2 `door_dues`, S-12 records exactly it, test 57 (12-Q37) |
| T5-m1 test 3 | test 3 |
| T5-m2 §1 refund text | §1, §12.2 run-2 row |
| T5-m3 charge re-run on a part-billed key | moot (12-Q36 withdrawn) |
| T5-m4 bill ref with two bills | moot (12-Q36 withdrawn): a key has one bill until settled |
| T5-m5 comp open at settle | S-5 `comp_pending`, §3.12, test 58 |
| T5-m6 door payment pre-check, count | S-5, S-12, S-11 (+ d), test 57 |
| T5-m7 door payments on S-4 / BL-2 / Z | S-4, BL-2, Z |
| T5-m8 shift-paper sign | BL-4 |
| T5-m9 Pass-card test task | moved to test 13 (task 8) |
| T5-m10 test 10 setup | test 10 |
| T5-m11 comp is 02b's | CH-5 sentence split, Q-1 (n), §11 task 9 |
| T5-n1 field name | R-4 |
| T5-n2 tickets projection | Q-1 (f) |
| T5-n3 task lists | §11 |
| T5-n4 BL order, Billing hint | BL-5 before BL-7, hint string |
| T5-n5 order_id from Customers | D-4; 13's B-1 already allows a null `order_id` |
| T5-n6 superseded line | §12.2 run-2 row |

### 12.13 Fix map — re-check of v1.1 (`docs/reviews/12_v1.1_recheck.md`)

| Finding | Fixed in |
|---|---|
| R5-m1 unpayable wallet on the slip | R-6, Q2 `door_dues` (same mode filter as S-12), test 57 |
| R5-m2 settle bound | S-11, #8, test 32 (≤ 13 + 25n + d) |
| R5-m3 comp guard vs grant | Q-1 (n) (OUT only; the grant decides on DELIVERED), BL-1 |
| R5-n1 who computes the 12 blockers | S-5 |
| R5-n2 task 8 text | §11 task 8 |
| R5-n3 typo, BL order | BL-5, BL-6, BL-7 |
| R5-n4 price after a comp | S-12 |


### 12.15 ⚠️ v1.5 Gap → row map (design round, `docs/design/handoff/12/`)

| Gap rows | Disposition |
|---|---|
| G-C1, G-C5 – G-C7, G-C9 – G-C14, G-C22, G-C31; G-B (exists rows); G-M4, G-M7 – G-M10, G-M13, G-M18 – G-M22 | exists — build in 11b |
| G-C16, G-C18, G-C20, G-C21, G-C30, G-C32, G-C33; G-B16 – G-B27; G-M2, G-M6, G-M11, G-M12, G-M14 (rider name from Q1) | client-only — §8 note, 11b |
| G-B1, G-B7, G-B8, G-B9, G-C24, G-C25 | DR-1 (G-B7 / G-B8 as client-side over Q1; no Q4 / Q5) |
| G-B2, G-B3, G-C26, G-C29 | DR-1 |
| G-B4, G-B5, G-B6, G-C27, G-M1 (board part) | DR-2 + DR-15 (G-M1's Q2 `expected_back_at` = DR-2's `back_by`, task 10) |
| G-B10, G-C17, G-M24 (e) | DR-3 |
| G-C8 | DR-4 |
| G-B13 | DR-5 |
| G-B11 | DR-6 |
| G-B12 | DR-7 |
| G-B14 | DR-8 |
| G-M24 (a) – (d) | DR-9 |
| G-C19 | DR-10 |
| G-C2, G-C4, G-M17 | DR-11 |
| G-C3, G-M16 | DR-12 |
| G-M23 | DR-13 |
| G-C15, G-B20 | DR-14 |
| G-B24 | client-only: presets = distinct `charge_minor` of the active rules + `default_charge_minor` + Free (owner (14)) |
| G-C28 | DR-1 live audience note + 11b |
| G-B15 | DR-16 (12-Q41) |
| G-M15 | deferred, owner: required, later (12-Q42) |
| G-C23 | dropped (owner (5)) |
| G-M3 | note (owner (17)) |
| G-M5, G-M25 | spec'd, task 10 (design adds Write off) |
| G-M26 – G-M29 | deferred, task 12 (owner 2026-12-20) |
| G-M30 | deferred (owner (19)) |

### 12.14 Base sync — `8836171` (2026-12-18)

| Item | Change |
|---|---|
| Base, deps | header (Foundation v1.20 — 12-Q30 holds; 05 v1.0.96) and the versions the rows take |
| Gate | still off (lead 18 Dec); lane-10 billing files hands-off |
| Migrations | hub first free `0047` (13), cloud `0034`; orders rebuild through `0045` |
| Annex | `projection.ts:253, 284-286`, `contracts.ts:10`, `kds.ts:88`, `screens.ts:6` |
| Owner 10 / 17 Dec | P-2 kitchen Paid / Not paid; 12-Q35 PRA after the pilot; decisions rows |
| Design | §8 note; PROPOSED frames out until specced |

