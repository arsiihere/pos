# 12 Delivery — G0 (ownership, carried rows, conflicts, refined stories, owner questions)

| | |
|---|---|
| Status | **G0 drafted (developer, 2026-12-01). Answered 2026-12-01 → `docs/stories/12-g1-decisions.md` (G1 complete; product-level, any restaurant; where they differ, the decisions win over §4–§6 below).** No spec yet. Was next: owner answers §6 → `docs/stories/12-g1-decisions.md` → module spec `12_Delivery_Spec_v0.1.md` (backend-spec-writer) → hostile run in a fresh session → owner approval → plan. |
| Module number | **12 (proposed).** 09 Gas, 10 Vendor payments and 11 Smart Store are taken in the roadmap; 12 is free. Lead to confirm. |
| Scope | **Pilot "simple delivery"** (owner 2026-11-28, now in the 28 Feb 2027 pilot): phone orders, address, rider assigned, rider cash settled. Order of work stays takeaway → cash desk → dine-in → **delivery**. This file plans delivery; it does not move it ahead of dine-in. |
| Base | `origin/module-02b-tk` @ `2eb9e677` (not `main`). Lane name when work starts: `lane-05/delivery-spec` (push CI runs on `lane-05/**`). |
| Inputs | `CLAUDE.md`; `docs/specs/README.md`; Foundation v1.18 (:323 order types, :1484 "delivery has no table"); 02b v1.0.37 §1.3 / §12.4 (delivery deferred), §3.1 (identity table), §6.18b `customer-orders`; 05 v1.0.49 B8 (sticky charges), §1.3 (delivery charge + rider cash P2), Q17 (fiscalize flag per order type), DB-21 (rider settlement LATER); 05-g1 G1-14, M-3, A5; 01a v2.13 `service_charge_bp` per order type; 03a `pickup.ts:19` (a delivery's `pickup_at_ms` = rider pickup, D3); 03b `POINT_ORDER_TYPES` (`packages/domain/src/kds.ts:76-78`); `docs/stories/stories-refined.md` "[P2] Delivery orders"; desk hand-off on `origin/lane-05-desk/design`: `docs/design/handoff/05-desk/` (RiderSettle frame, GAPS G-14, CHANGES D-18 / R2-13, brief J13 / #21, `strings-table.md` `rider.*`, slips `kitchen-delivery.{58,80}`). |
| Code read | `packages/engine/src/{state,plan,pickup}.ts` (`OrderType` already has `delivery`); `packages/events/src/events/order/OrderPlaced.v1.ts:45` (enum has `delivery`); `packages/events/src/events/bill/parts.ts:17`; `apps/hub/src/orders/projection.ts:214-217` (**`applyPlaced` drops `delivery` orders: no `orders` row today**); 02b `SubmitOrder` refuses `order_type: delivery` (`400`, 05-desk FEATURES-AUDIT #36). |
| Constraints from the cash-desk lead (2026-12-01) | No billing code (payments, returns, service charge, Not received, card methods) until `lane-05/desk-qa3-fix` merges — **spec and design only** until then. Spec numbers taken: **05 v1.0.50** (desk QA3, in flight), **01d v1.3.17** (maybe). Any 05 / billing number comes from the cash-desk lead. |

Words: **delivery order** = an order of type `delivery`, cooked like takeaway, handed to a **rider** instead of the customer; **dispatch** = the rider leaves with one or more orders (a **trip**); **COD** = cash on delivery, the rider collects it; **prepaid** = paid before dispatch (wallet / bank / Raast reference, or cash at the counter for a phone-ahead order); **came back** = the rider returns without delivering; **settle** = the rider hands over the cash for some or all of his delivered COD orders at the cash desk; **short / extra** = rider gave less / more than he should.

---

## 1. Ownership: 12 vs other modules

| Piece | Owner | 12's part / note | Source |
|---|---|---|---|
| Order type `delivery` in events and engine | **03a / events** (already there) | nothing new: `OrderPlaced` enum, engine `OrderType`, `pickup_at_ms` = rider pickup floor (D3) | `OrderPlaced.v1.ts:45`, `pickup.ts:19` |
| Accepting a delivery order (`SubmitOrder`), identity, `table_key`, contact + address fields, `orders` row | **02b** | 12 defines the rules; **02b bump** carries them (§3.1 row, step 2b-like checks, `applyPlaced` stops dropping `delivery`, migration for address columns) | 02b §3.1, projection.ts:217 |
| Repeat by phone / customer lookup | **02b** (`customer-orders`, R1 phone key) | 12 extends it to return the last addresses | 02b §6.18b |
| Delivery settings: areas, charge per area, travel minutes, minimum order, fiscalize flag, delivery on/off | **01a** (cloud config + snapshot) | 12 defines the shapes; **01a bump** | 01a S34 pattern; 05 Q17 |
| Rider as a person; permissions (`take-delivery-order`, `dispatch-delivery`, `settle-rider-cash`); default grants | **01b** | 12 adds permissions and a `rider` `default_key` (no-PIN staff allowed: riders may never sign in, pilot) | 01b; README R24 (teams incl. delivery staff) |
| Kitchen routing, Pass point "only delivery" | **03b** | `POINT_ORDER_TYPES` already lists `delivery` ("joins when delivery orders ship"); 12 turns it on; Ready → "ready for rider" | `kds.ts:76-78`; owner 2026-11-24 Pass config |
| Kitchen ticket, rider slip (address, phone, amount to collect) | **03c** | `kitchen-delivery` golden slips already drawn; 12 adds the **rider slip** doc | 05-desk slips README P13 |
| Bill per delivery order, delivery charge, service charge, tax / fiscal, payments, settle, short / extra | **05** | delivery charge = a **sticky charge** (`ChargeApplied { source: 'rule' }`, B8 / G1-14 already cover it); fiscalize flag per type (Q17); **rider settlement** = new 05 command + events (number from the cash-desk lead) | 05 B8, Q17, DB-21; GAPS G-14 |
| Rider short as staff money owed | **05** petty cash advances (manager approval, DB-1, R-Q5) | Q13 decides whether a short becomes an advance | 05 v1.0.40 DG-2 / DG-3 |
| Came back: food, refund, stock | **04** (dispositions: waste / moved to stock) + **02b** `OrderCancelled` | 12 defines the came-back flow on top; no new void rule | 04 F-1 |
| Screen tab "Delivery" on the kiosk; Riders segment on the desk rail | **05a** screen types + **05 desk** | new screen type `delivery`; desk rail segment `Riders` (drawn, "only when delivery is on") | 05a C-1; 05-desk CHANGES :40 |
| Alerts (order ready for rider, order out too long) | **01d** kinds, registered by 12 | number 01d v1.3.17 may be taken | 01d |
| Day close guard (orders out / cash unsettled) | **01a** guard registry, 12 registers | `registerDayCloseGuard` pattern (04 A-1) | 01a v2.5 |
| Customer status page for delivery | **00 HPA** (exists for takeaway) | Q15 | 02b-TK R5 |
| Rider app, GPS, maps / geocoding, online ordering, customer app, partner fleets (pandago, inDrive / Yango), Foodpanda orders in | **later** (post-pilot, owner 2026-11-02 / 11-04 / 11-26) | out | memory of rulings; roadmap |
| Cloud reports per rider, owner view | **06 / 07** | out of the pilot | F §3.6 |

## 2. Carried rows "To delivery" and where 12 lands them

| Row | Requirement (short) | 12 lands it in |
|---|---|---|
| stories-refined "[P2] Delivery orders" AC1 | name, phone, address, zone, delivery charge, rider | D1, D4; Q3, Q4 |
| … AC2 | rider cash tracked and settled at shift end | D6; Q11 (any time, any subset — desk brief #21) |
| … AC3 | delivery joins the same station queue (D4) | D3 (engine already does; no priority by type, stories :583) |
| stories-refined :152 | price lists by order type (delivery prices differ) | Q16 (Rec: not in pilot) |
| stories-refined :453 | order types at opening incl. delivery (address + rider) | D1 |
| 02b §1.3 / §12.4 | delivery order type deferred (P2) | un-deferred by the 02b bump |
| 02b projection.ts:217 | `applyPlaced` drops `delivery` | 02b bump: delivery gets an `orders` row |
| 05 §1.3, B8, G1-14, M-3 | delivery charge is a sticky charge; staff never re-remove it | D1, D7 (charge written once at bill creation) |
| 05 Q17 / A5 | fiscalize flag per order type; platform orders off | Q6 |
| 05 DB-21, desk R2-13, GAPS G-14, CHANGES D-18 | RiderSettle LATER until a delivery spec exists | D6 |
| desk brief J13 / #21, TAPS #8 | rider back with cash for 6 orders: ≈40 taps → 2 + amount | D6 acceptance |
| desk CHANGES :137 | Delivery setting **off** until its spec exists | 01a setting `delivery_enabled` (D0) |
| desk slips P13 | kitchen ticket bar `DELIVERY D12` | D3, Q20 (D-numbered tokens) |
| `kds.ts:78` | `'delivery'` joins point routing when delivery ships | D3 |
| README R24 | teams incl. delivery staff | 01b rider `default_key` |
| owner 2026-11-04 | rider app free, inside the subscription | out of pilot; noted for the later rider app |
| owner 2026-11-03 / 11-04 / 11-26 | hybrid fleet (own riders in-area, partners out-of-zone) | out of pilot; data model must not block it (area has `served_by: own` now) |
| cash-desk lead 2026-12-01 | card = a payment method, not a machine | D7: no card on delivery in the pilot (Q7) |
| cash-desk lead 2026-12-01 | returns refund in cash | D5 came-back refund of a prepaid order = cash out at desk (Q10) |
| cash-desk lead 2026-12-01 | service charge ON = every bill | **Q5** (Rec: delivery excluded) |

## 3. Conflicts and risks found

| # | Finding | Proposed handling |
|---|---|---|
| K-1 | Service charge ON means "every bill"; a delivery customer never sat down | Q5. Rec: `service_charge_bp.delivery` = 0 by default, so "ON" leaves delivery at 0 unless the owner sets a rate (no new rule, 01a field exists) |
| K-2 | 05 Q17 says delivery is not fiscalized by default — written for **platform** orders (Foodpanda). Own riders' sales are the restaurant's own sales | Q6. Rec: own delivery **fiscalized ON**; the flag stays data |
| K-3 | Billing code frozen until `desk-qa3-fix` merges | Spec + design now; the 05 rows of the plan are a separate lane started only after that merge |
| K-4 | Engine treats `pickup_at_ms` as a land floor; for delivery "ready by" ≠ "at the door" | Promise to customer = kitchen ETA + area `travel_ms` (data). Engine untouched |
| K-5 | Takeaway's open-order rule ("open until handed over") would keep a delivered COD order open until settled | Delivery has its own open rule: open until **settled or came back**, not until handed to the rider |
| K-6 | Day close: orders still out / cash unsettled at close | Q13. Rec: guard blocks close, manager can force with reason |
| K-7 | Riders without a device can't tap anything | Pilot: the **dispatcher** (cashier / delivery screen) records every rider step. Rider app later |
| K-8 | Spec numbers move fast across lanes (05 v1.0.50, 01d v1.3.17 taken) | Bump rows in the 12 spec say "next free number at merge", lead assigns |

## 4. Proposed shape (for the spec, not binding)

**Identity (02b §3.1 new row):** `delivery` | token `D` + day sequence | `'delivery:' + order_id` | no lock | `phone` (**required**), `customer_name?`, `address_text` (required, ≤ 200), `landmark?`, `area_id` (required, from 01a), `delivery_note?`, `pickup_at_ms?` (deliver later).

**States (delivery side, beside the kitchen's):**

```
PLACED ─▶ READY_FOR_RIDER ─▶ OUT (rider, trip) ─▶ DELIVERED ─▶ SETTLED (COD) / CLOSED (prepaid)
   │            │                 │
   └─ CANCELLED └─ CANCELLED      └─▶ CAME_BACK ─▶ (re-dispatch) OUT | CANCELLED (04 disposition)
```

**Commands (proposed):** `AssignRider { order_ids[], rider_staff_id }` (re-assign before OUT allowed) · `DispatchTrip { order_ids[], rider_staff_id, float_minor? }` · `MarkDelivered { order_id }` · `MarkCameBack { order_id, reason }` · `SettleRider { rider_staff_id, order_ids[], given_minor, reason? }` (05; one Paid for N bills, TAPS #8).
**Events (proposed):** `RiderAssigned`, `TripDispatched`, `DeliveryDelivered`, `DeliveryCameBack`, `RiderSettled` (with per-bill `PaymentAdded` + close inside the same transaction), `RiderShortRecorded` / `RiderExtraRecorded`.
**Queries:** `delivery-board` (orders by state, rider, age), `rider-cash` (per rider: out, should bring, settled today) — RiderSettle frame's data.

## 5. Refined stories — pilot slice

| # | Story | Acceptance (short) |
|---|---|---|
| D0 | **Delivery on/off per branch** | 01a `delivery_enabled` (default off); off → no Delivery tab, no Riders segment, `SubmitOrder` refuses `delivery` as today |
| D1 | **Take a phone delivery order** (kiosk "Delivery" tab) | phone first → known customer pre-fills name + last 3 addresses (02b `customer-orders`); area from list (required), address text, landmark, note; delivery charge of the area shown and written once as a sticky charge; minimum order per area warned (Q17); promised time = kitchen ETA + area travel time; optional deliver-later time; Send ≤ the takeaway tap count |
| D2 | **Prepaid or COD** chosen at order | COD default; prepaid = payment taken at the desk before dispatch with the usual reference rule (05); no card on delivery in pilot (Q7) |
| D3 | **Kitchen and Pass** | lines join the same station queue (no type priority); ticket bar `DELIVERY D12` + area; Pass point can be set to "only delivery"; Ready = "ready for rider" on the Delivery tab |
| D4 | **Assign and dispatch** | pick ready orders → pick rider → Dispatch (one trip, many orders); rider slip prints per order: token, address, landmark, phone, items, **amount to collect** (or PAID); optional change float out; reassign before dispatch only |
| D5 | **Delivered / came back** | dispatcher marks each order Delivered or Came back (reason: customer not found / refused / wrong address / other); came back → re-dispatch or cancel through 04 (food waste or to stock); a prepaid came-back is refunded in cash (lead ruling) |
| D6 | **Rider cash settle** (desk rail **Riders**, RiderSettle frame) | per rider: orders out, delivered COD, should bring; any subset settled; "Rider gave" amount → **Short / Extra** shown; short above a threshold needs a reason (and manager, Q12); one Paid closes all chosen bills; 6 orders in 2 taps + amount |
| D7 | **Bill and tax** | one bill per delivery order; delivery charge sticky (removal = reason + permission, never re-applied); service charge per Q5; fiscalized per Q6 at close, i.e. at settle for COD |
| D8 | **Day close** | blocked while orders are OUT or COD cash is unsettled (list shown, deep-link to the rider); manager force with reason (Q13) |
| D9 | **Cancel before dispatch** | same as takeaway stage-1 remove / cancel; after dispatch only via came back |
| D10 | **Light numbers** | per rider today: trips, orders, delivered, came back, cash settled, short / extra; average order → delivered minutes (Z report section, Q19) |

**Not in the pilot:** rider app / rider phone sign-in, GPS / live map, geocoded addresses, distance pricing, partner fleets, Foodpanda / platform orders in, online ordering + customer app, SMS / WhatsApp to the customer, delivery price lists.

## 6. Owner questions (each with a recommendation)

| Q | Question | Rec |
|---|---|---|
| Q1 | Who takes delivery orders at Arif Chatkhara — the cashier at the kiosk, or a separate person / screen? | A **Delivery** screen tab (05a screen type) any device can carry; pilot on the cashier kiosk |
| Q2 | Today: how many riders per branch (Lake City), own bikes, how many delivery orders a day? Phone only, or also WhatsApp? | needed for sizing; no Rec |
| Q3 | Address: free text + **area list** (owner sets areas: "Lake City Sector M-1", "DHA Ph 5"), or map pin? | free text + landmark + area list; map later |
| Q4 | Delivery charge: flat per area? free above an order amount? | flat per area (data), optional "free above Rs X" per area; sticky (B8) |
| Q5 | Service charge on delivery bills when service charge is ON? | **No** — `service_charge_bp.delivery` = 0 by default; owner can set a rate |
| Q6 | Fiscalize own-rider delivery sales (PRA)? | **Yes** (own sale); platform orders stay off (Q17) |
| Q7 | How do delivery customers pay: COD cash, prepaid wallet / bank before dispatch, card on delivery? | COD cash + prepaid (reference rule); no card on delivery in pilot |
| Q8 | Do riders sign in to the POS in the pilot? | No — riders are staff with a `rider` role, no PIN needed; dispatcher records every step |
| Q9 | One trip with several orders? | Yes |
| Q10 | Came back: who decides cancel vs re-send, and does it need a manager? | dispatcher re-sends freely; cancel after dispatch needs `void` approval (04) with disposition |
| Q11 | When do riders settle — after each trip, at shift end, any time? | any time, any subset (desk brief #21) |
| Q12 | Rider short: just recorded, or becomes money he owes (petty-cash advance, manager approval)? | recorded always; above the branch threshold → manager approval, optional "make it an advance" |
| Q13 | Day close with orders out or cash unsettled? | block; manager force with reason, audited |
| Q14 | Change float given to riders at dispatch (e.g. Rs 1,000 change)? | optional float on Dispatch, returned at settle |
| Q15 | Customer status page / QR for delivery orders (exists for takeaway)? | not in pilot (no SMS); the rider slip shows the token only |
| Q16 | Different menu prices for delivery? | not in pilot |
| Q17 | Minimum order amount per area? | optional per area, warn not block |
| Q18 | "Deliver later" (scheduled delivery time)? | yes, same as takeaway pickup later (02b-TK R4) |
| Q19 | Rider numbers on the Z report, or only on the desk? | Z report section (count, settled, short / extra) |
| Q20 | Delivery token numbering: own `D` sequence (slips show `D12`)? | yes, own sequence per business day |

## 7. Plan to spec (steps, not a build plan)

| Step | Output | Blocked by |
|---|---|---|
| 1 | Owner answers Q1–Q20 → `docs/stories/12-g1-decisions.md` | owner |
| 2 | `docs/specs/12_Delivery_Spec_v0.1.md` (backend-spec-writer, T2): §4.5 bump rows for 02b, 01a, 01b, 03b, 03c, 05, 05a, 01d (numbers from the lead) | step 1 |
| 3 | Hostile run 1 in a fresh session → `docs/reviews/12_v0.1_hostile_run1.md`, fix → v1.0 | step 2 |
| 4 | Design hand-off: Delivery tab (order entry, board, dispatch), rider slip; RiderSettle already drawn (`05-desk`) | step 1 (can run beside 2–3) |
| 5 | Owner approval of the 12 package | 3, 4 |
| 6 | `docs/plans/12-plan.md`: lanes H (02b / 01a / 01b / 03b / 03c bumps + 12 hub), **B (05 rows — starts only after `lane-05/desk-qa3-fix` merges)**, C (client) | 5; desk-qa3-fix for lane B |
| 7 | Build after dine-in (owner order: takeaway → cash desk → dine-in → delivery) | dine-in |
