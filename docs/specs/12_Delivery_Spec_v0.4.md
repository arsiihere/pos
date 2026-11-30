# 12 Delivery — Module Spec

| | |
|---|---|
| Module | 12 Delivery: own-rider delivery orders — intake on a Delivery screen, delivery areas and charge rules (the charge as a system line), kitchen as takeaway, trips with a rider and a change float, delivered / came back, rider cash settlement at the desk, blacklist; the separate offline rider app after the pilot |
| Version | **v0.4 DRAFT (developer, 2026-12-01)** — hostile run 2 (`docs/reviews/12_v0.3_hostile_run2.md`, board, REWORK: 5 B / 31 M / 30 m / 7 n) fixed; owner "all rec" on 12-Q1 – Q12 (01:39 PKT). Runs 1–2 fix maps §12.4, §12.5. Next: hostile run 3 in a fresh session |
| Inherits | Shared Standards from **Foundation v1.18** §6 (as on `origin/module-02b-tk` @ `2eb9e677`); not redefined |
| Depends on | Foundation v1.18; 00 HPA v1.15; 01a v2.13; 01b v1.17; 01d v1.3.16; **02b v1.0.37**; 03a v1.2.13; 03b v1.0.22; 03c v1.0.17; 04 v1.0.9; **05 v1.0.49**; 05a v1.0.11; **13 Customers v0.4** |
| Stories | `docs/stories/12-delivery-g0.md` D0–D10; `docs/stories/12-g1-decisions.md` G1-1 – G1-20; owner answers run 1 (Q1–Q10) and run 2 (12-Q1 – Q12), §12.2 |
| Number | `12` proposed; lead to confirm. Other specs' numbers = next free at merge |
| **Build gate** | Every 05 row (BL-*) waits until the cash-desk lead's QA3 fix lane (to be named `lane-05/desk-qa3-fix`; not on the remote at 2026-12-01) merges into `module-02b-tk`. **The lead names a merge date now; if it is after ~31 Jan 2027, the pilot starts with delivery off** (owner 12-Q11). Until the BL rows ship, the hub refuses every delivery submit `409 DELIVERY_DISABLED`: the gate is an **injected hub dependency** `deps.deliveryBillingReady` (default `false` in production builds until §11 task 10 flips the default; tests override it) (D2-M27) |
| Rigor | T2. Races in §3.12; one hub writer; every command re-checks inside `BEGIN IMMEDIATE` |

### Changelog

| Version | Date | Change |
|---|---|---|
| v0.1 | 2026-12-01 | First draft; batch 1. |
| v0.2 | 2026-12-01 | Owner "all rec" OQ-1 – OQ-8; batch 2, §7–§12. |
| v0.3 | 2026-12-01 | Run 1 fixed; owner Q1–Q10. |
| v0.4 | 2026-12-01 | **Run 2 fixed** (fix map §12.5) and **owner 12-Q1 – Q12**: 02b `orders` rebuilt to accept `delivery` + per-type token sequence (D2-B1, D2-M6); charge lock = billed or any live payment, and the bill **freezes** once OUT (D2-B2, D2-M20 / 12-Q8); rider-short **receivable** as a new 05 petty kind with no cash movement (D2-B3); `RiderSettled` names its shift and drawer delta, both events join the shifts fold (D2-B4); `delivery_texts` as hub state, events carry ids + `business_date`, permits carry their values (D2-B5); state folds read only events (`OrdersBilled` / `OrdersUnbilled`, `ItemsReturned` with `return_id`; a reopen never cancels) (D2-M1, D2-M2); every cancel path voids / returns the charge line too, and a paid WAITING cancel exists (D2-M3, D2-M4); a delivery is handled **per bill key** (root + additions) (D2-M5); every point Ready (D2-M7); exact payload + `hashOmit` paths (D2-M8); submit mapped onto 02b's steps (D2-M9); charge item outside `items[]` (D2-M10); `LinePriceSet` consumer list (D2-M11); `Identifier` delivery arm + inventory decided (D2-M12); `eta-preview` draft without contact (D2-M14); delivery contact to the placer only (D2-M15 / 12-Q9); refunds by original mode (D2-M19 / 12-Q3); settle pre-checks and no receipt (D2-M21); float only from a drawer shift (D2-M22); handler-only counts, batched dispatch (D2-M23); pending requests block dispatch (D2-M24); address change on a came-back (D2-M25 / 12-Q7); `DELIVERY_PERMIT_INVALID` (D2-M26); manager decides "as owed" (D2-M28 / 12-Q1); rider-app L slice specified (D2-M29 / 12-Q6); RiderSettle design round (D2-M30); D7 / D10 tests and the Z Riders rows (D2-M31); day close blocks only a paid came-back (12-Q2); float default 2 000 major (12-Q4); Rider-role-only picker, no self-settle (D2-M18 / 12-Q5); tax = fiscal flag + charge tax class (12-Q10); every MINOR and NIT. |

---

## §1. Header

### In scope (**P** = 28 Feb 2027 pilot, **L** = right after the pilot; G1-20 "spec everything now")

- **P** Delivery on / off per branch, behind the build gate.
- **P** Intake on a **Delivery** screen type: phone → customer (13), saved address (masked picker below `branch`, 13 V-1) or a new one, area, landmark, note, **COD** or **prepaid**, deliver-later door time.
- **P** Delivery **areas** and an ordered **charge rule** list; the charge is the order's **charge line** (a system line, not a bill charge).
- **P** Service charge 0 on delivery by default; tax by the charge line's tax class and the items' classes; fiscal per the branch's delivery flag (owner 12-Q10).
- **P** Promised time = the engine's promise + area travel; late shown.
- **P** Kitchen as takeaway; every line of the bill key served when the rider leaves.
- **P** **Trips** with a Rider-role rider and an optional change float from a drawer shift.
- **P** Delivered / came back by the dispatcher in the pilot; came back → address change, re-send, or cancel (refund by original mode) + optional blacklist.
- **P** Blacklisted customer → prepaid only; a manager's one-use COD permit.
- **P** **Rider settlement** at the desk; short within the threshold with a reason; above it a manager's one-use permit in which the **manager** chooses loss or money owed.
- **P** Day close: unbilled delivery orders block as every unbilled order; force = 05 `CarryOverOrders`; a paid came-back blocks (a refund is owed); the rest warn with their age.
- **L** The **rider app** (separate APK) with offline queue and door payments (card / QR) — specified in §6.4 / §6.5.

### Out of scope

Aggregators, partner fleets, customer self-ordering; maps, geocoding, distance pricing; live tracking (needs the cloud); delivery menu prices; time / day / tag charge rules; SMS / WhatsApp; a delivery status page.

---

## §2. Existing architecture that must not change

- `order_type: 'delivery'` exists in `OrderPlaced` v1, the engine, 01a points and 05's `parts.ts`. **The hub `orders` table refuses it** (`0013_orders.sql:5` CHECK) and 02b's fold drops it (`orders/projection.ts:217`): row **Q-1** rebuilds the table (a merged migration is never edited; the 0027 / 0032 rebuild pattern).
- The engine is untouched: `pickup_at_ms` is the rider's pickup (03a D3); the order's promise is `max(plan.groups[].promise_ms)` incl. `promise_padding_delivery_ms` (`engine/apply-event.ts:354`, `config.ts:283`).
- One bill per **bill key** `'delivery:' + root order_id` (05 key scope); a delivery root and its additions share it.
- The delivery charge is an order line on a **system charge item**; 05's `ChargeApplied` stays `'service'` only.
- **Hub state vs projections** (as 05 `bill_texts`, 13 `customer_texts`): `delivery_texts` is hub state, never reset, never synced, never logged. Every other 12 table is a projection rebuilt from events only — **projections never read other projections** (catch-up replays each projection over the whole log in turn; `projections/registry.ts:59-110`). No FKs on projections.
- 04 `VoidItems` refuses a billed order (`void-items.ts:63-65`); 02b emits `OrderCancelled` only when no live line remains (`orders/line-change.ts:145-153`); 05 refunds a return **by the original payment modes** (05 DB-12, `return-items.ts`); `ReopenBill` credits without `return_id` (`InvoiceCredited.v1.ts:21-23`); `moneyShiftOf` takes the caller's own open shift (`money-shift.ts:26-33`); `CloseBusinessDay` has no force — 05 `CarryOverOrders` is the force (no order-type filter, `carry-over.ts:41-77`).
- `ItemServed.source` stays `tap | estimated | zone`.
- **Statement convention:** counts are **handler statements** (reads + hub-state writes), the 02b / 05 convention; envelope inserts, folds and checkpoints are not counted; `statementCounter` tests wrap the handler (`tables/require-lock.int.test.ts:102-110` pattern) (D2-M23).

---

## §3. Domain rules

### 3.1 Words

**Root** = the delivery order created with `DeliveryDetailsSet`. **Addition** = a later order on the same bill key (02b `adds_to_order_id`). **The delivery** = the root and its additions, one bill key, one D-token, one row on the board. **Paid** = the key's bill is billed (02b `OrdersBilled` for its orders, not later `OrdersUnbilled`). **Due** = the key's bill due (05), charge line and tax included. **Trip** = one dispatch of ≥ 1 deliveries with one rider. **Float** = change money from a drawer shift.

### 3.2 Delivery state (per delivery = per bill key; folded from events only)

```
                 DispatchTrip                 Delivered (dispatcher / app / settle)          settle or desk close
 WAITING ─────────────────────▶ OUT ──────────────────────────────────────▶ DELIVERED ─────────────────────▶ SETTLED
   │  ▲  │                        │                                  (paid when Delivered → SETTLED directly)
   │  │  │ address change         │ came back
   │  │  ▼                        ▼
   │  └──────── re-send ─────── CAME_BACK ──┬── unpaid: 04 voids of every live line incl. the charge → OrderCancelled ──┐
   │                                        └── paid:   05 ReturnFromInvoice (all) → ItemsReturned covering every unit ─┤
   ├── unpaid, nothing cooked: 02b stage-1 remove of every line incl. the charge → OrderCancelled ─────────────────────┤
   ├── unpaid, cooked: 04 voids incl. the charge → OrderCancelled ──────────────────────────────────────────────────────┤
   └── paid (prepaid or COD paid at the desk): 05 ReturnFromInvoice (all) + 04 return-voids of unserved units ──────────┴──▶ CANCELLED
```

| From | Event(s) folded | To |
|---|---|---|
| — | `DeliveryDetailsSet` | WAITING |
| WAITING, CAME_BACK | `TripDispatched` | OUT |
| OUT | `DeliveryDelivered` | DELIVERED when not paid; SETTLED when paid |
| OUT | `DeliveryCameBack` | CAME_BACK |
| DELIVERED | `RiderSettled` listing it, or `OrdersBilled` for every order of the key (desk close, S-8) | SETTLED |
| SETTLED (via desk close) | `OrdersUnbilled` (a reopen) | DELIVERED (the board shows "Reopened — collect") (D2-m10) |
| WAITING, CAME_BACK | 02b `OrderCancelled` for every order of the key, **or** `ItemsReturned` (with its `return_id`) covering every live unit of every line of the key | CANCELLED |

**Paid** is folded into `delivery_keys.paid` from 02b `OrdersBilled` / `OrdersUnbilled` (both carry `order_ids`); **returned units** into `delivery_lines.returned_units` from 05 `ItemsReturned.lines`; live units from 02b `ItemAdded` / `ItemRemoved` / `ItemVoided` for the key's lines. **`InvoiceCredited` without a `return_id` (a reopen) is never read** (D2-M1). A bill close never changes the state before DELIVERED; a COD delivery paid at the desk while WAITING travels as paid (slip PAID) and is SETTLED at Delivered. Board columns: **Cooking · Ready · Out · Delivered (to collect) · Came back** (D2-n6).

### 3.3 Intake (02b row Q-1), mapped onto 02b §3.2 (D2-M9)

`SubmitOrder` with `order_type: 'delivery'` and the `delivery` object (§6.1 #1). Steps in 02b's order, with 12's checks slotted in:

| 02b step | 12 adds | Refusal (precedence = this order) |
|---|---|---|
| 1 (day open, gate) | gate `deps.deliveryBillingReady` + branch `delivery.enabled` | `409 DELIVERY_DISABLED` |
| 2 (payload) | Zod (§6.1 #1): phone required; `address_id` xor `address_text`; `other` rules | `400 VALIDATION_FAILED` |
| 2b (pickup) | `deliver_at_ms` → `pickup_at_ms = deliver_at_ms − area.travel_ms`, then 02b R4's checks | `422 PICKUP_TIME_INVALID` |
| 3 (identity) | area active in the branch config (snapshot, 0 statements) | `422 DELIVERY_AREA_INVALID` |
| 3a (new) | **1 read:** 13 `customerOfPhone` → existing `customer_id` or none | — |
| 3b (new) | if existing: `blacklistState` (1) → blacklisted + COD → permit check (1 when an id is sent) | `409 DELIVERY_PREPAID_ONLY`; `409 DELIVERY_PERMIT_INVALID` |
| 3c (new) | `address_id` given → 13 `savedAddress(customer_id, address_id)` (1); none / not this customer's | `404 CUSTOMER_ADDRESS_NOT_FOUND` |
| 4–7 (build, engine plan) | the **charge line** (CH-1) appended; charge from `deliveryCharge` over the other lines (CR-3) | 02b's own (`ITEM_SOLD_OUT`, …) |
| 8 (events) | batch order, fixed: 02b's events (incl. `OrderContactSet`) → 13 `linkCustomerAtSubmit` drafts → 13 `addressDrafts` (when `save_address`; `address_id` minted by the hub with `ctx.ids`) → `DeliveryDetailsSet` → `BlacklistedCodUsed` | — |
| 9 (token) | per-type sequence (row Q-1) | — |
| 10a (append) | `delivery_texts` rows for `address_text`, `landmark`, `note` under subject `order_id` (≤ 3 writes) | — |

The promise is `max(plan.groups[].promise_ms)` from the plan the submit already computed (0 statements). `promised_at = promise + area.travel_ms`.

**Additions (D2-M5):** a 02b addition (`adds_to_order_id` = the root) is allowed only while the delivery is **WAITING and not paid** (else `409 DELIVERY_NOT_EDITABLE`). The addition payload is 02b's takeaway-addition shape with `order_type: 'delivery'`, no `delivery` object, no contact (R-34), no charge line, no `DeliveryDetailsSet`; it shares the bill key and token. Dispatch, Ready, served-at-dispatch, the slip's COLLECT amount, settle and cancel all act on **every order of the key** (one batched read).

### 3.4 Charge rules and the charge line (owner Q5, Q6, 12-Q8)

| Rule | Detail |
|---|---|
| CR-1 | Per branch, ordered rules: `area_id` (null = any), `min_amount_minor` (inclusive), `max_amount_minor` (exclusive), `charge_minor` (≥ 0). |
| CR-2 | First match; none → `delivery.default_charge_minor` (0). |
| CR-3 | Amount = `lineTotalMinor` sum of the root's live lines at submit, excluding the charge line. |
| CR-4 | Fixed at submit. **Re-run** on an address change (#5) when the delivery is **not paid and not OUT** — over the **root's current live lines** (additions included, charge line excluded) (D2-m28). A manager may set an amount (#6) under the same lock. |
| CR-5 | Example: `{ area A, 150 }`, `{ any, max 1 500, 100 }`, `{ any, min 1 500, 0 }`: area A 2 000 → 150; area B 1 200 → 100; area B 1 500 → 0. |
| CR-6 | Pure `deliveryCharge(rules, default_minor, area_id, amount_minor)` in `@pos/domain`. |
| CH-1 | **Charge item (D2-M10):** not in `items[]`. The snapshot's `delivery` key carries `charge_item: { item_id, name, tax_class_id }` (01a row A-1): `item_id` a fixed per-tenant id made by the cloud on first enable; **the owner must pick its tax class before delivery can be enabled** (the enable is refused without one). 02b builds the charge line from it: `line_kind 'item'`, quantity 1, price = the charge, `station_id` null, no category, never an engine line, never on a ticket or the Pass. **Every delivery root has exactly one charge line, price ≥ 0** (OQ-13); 0 is omitted from the printed receipt. |
| CH-2 | **Re-price** = 02b event `LinePriceSet { order_item_id, price_minor, reason: 'delivery_area' \| 'manager', note_id: string \| null }` (note text in `delivery_texts`), only on a charge line. **Lock (D2-B2):** refused when the key is **billed** (`orders.billed_at` set for any order of the key) **or has any live payment** on its live bill (05 `bill_payments` live row) — one statement, export `deliveryChargeLocked(tx, bill_key)` (row BL-4); **or** the delivery is OUT / DELIVERED (the freeze, CH-5). → `409 DELIVERY_CHARGE_LOCKED`. 02b also refuses `LinePriceSet` on a billed order (as `VoidItems`). |
| CH-3 | A whole-bill discount does not apply to the charge line: `ComputeLine` gains `discountable: boolean` (false for the charge line), honoured by `computeBill`, `computeSplit`, the frozen `bill_discount_lines` and the return recompute (row BL-1, D2-m12). The service-charge base excludes it too. A comp of the charge line is allowed (waives it). |
| CH-4 | The charge line voids, returns and refunds with the delivery (owner Q7). Its 04 void takes disposition **`none`** (a system line has no food; row V-1). |
| CH-5 | **Freeze (owner 12-Q8, D2-M20):** while the delivery is OUT or DELIVERED-unpaid, the key's bill refuses discounts, comps, voids, charge changes and returns → `409 DELIVERY_BILL_FROZEN { order_id, state }` (rows V-1, BL-1). CAME_BACK lifts the freeze; SETTLED ends it. The slip's COLLECT amount therefore stays true. |

### 3.5 Promised time

`promised_at = max(plan.groups[].promise_ms) + area.travel_ms`; re-stored by `DeliveryAddressSet` when the area changes. Late = now > `promised_at` and state ∈ WAITING, OUT. Promised vs delivered kept (07).

### 3.6 Trips and dispatch

| Rule | Detail |
|---|---|
| R-1 | `DispatchTrip { trip_id, rider_staff_id, order_ids (roots, 1..max_orders_per_trip), float_minor? }`. **The rider must hold the Rider role** (`default_key: 'rider'`, owner 12-Q5); riders have a PIN they never use in the pilot (owner Q1). A manager is not pickable unless also given the Rider role. |
| R-2 | Every delivery: WAITING or CAME_BACK; not cancelled; **no open void, comp, discount or return request on any order of the key** (reason `cancel_pending`, D2-M24); **every point of every order of the key Ready** at its Pass (`pass_orders` per point; lines with no point count as ready; 03b export `allPointsReady(tx, order_ids)`, row K-1; D2-M7); `prepaid` → paid. Any failing → `409 DELIVERY_NOT_DISPATCHABLE { order_id, reason }` (`not_ready`, `not_paid`, `already_out`, `cancelled`, `cancel_pending`, `not_delivery`), nothing written. |
| R-3 | A rider may hold several open trips. A trip is **open** while any of its deliveries is OUT or its float is not returned (D2-m20). |
| R-4 | `float_minor` (0 .. `delivery.float_max_major × 10^exponent`, default **2 000 major**, owner 12-Q4) leaves the **caller's own open shift that has a drawer** (`drawer_device_id` not null); `float_minor > 0` otherwise → `409 FLOAT_NEEDS_DRAWER_SHIFT` (D2-M22). 05's shifts fold: −float on `TripDispatched.float_shift_id`. |
| R-5 | Lines served at dispatch: 02b `markServedDrafts(tx, order_ids, actor)` for every live unserved line of every order of every key (charge line included), `source: 'tap'`. Pass cards clear; the Ready alert closes (K-1). |
| R-6 | Rider slip per delivery (03c P-1): D-token, area, address, landmark, phone, items, **COLLECT {key due}** or **PAID**. Stored in `print_jobs.payload` for 03c's retention (7 days); reprint needs `dispatch-delivery` (D2-m23). After commit; a dead printer never blocks. |
| R-7 | Re-send of a CAME_BACK delivery = a new `DispatchTrip`. |
| R-8 | **Batched reads (D2-M23):** dispatch reads keys, states, open requests, readiness and the shift with `json_each(?)` over the id list: **6 handler statements whatever the count**, + 1 per `delivery_texts` read for the slip text (batched: 1). |

### 3.7 Delivered and came back

| Rule | Detail |
|---|---|
| D-1 | Pilot: the dispatcher records #3 / #4. L: the rider app (§6.4). |
| D-2 | Both carry `trip_id`; a trip that is not the delivery's current → `409 DELIVERY_STATE_CHANGED`. Times = `X-Queued-At` clamped to ≥ `dispatched_at` (L; D2-m8), else hub time. |
| D-3 | Outcomes mirrored (D2-m7): same state on the same trip → `{ changed: false }`; the other final state on the same trip (Delivered vs Came back) → `409 DELIVERY_STATE_CHANGED { state }`; not OUT → `409 DELIVERY_NOT_OUT`. |
| D-4 | Came-back reasons `customer_not_found`, `refused`, `wrong_address`, `customer_cancelled`, `other`; note required for `other`. `blacklist: true` (needs `blacklist-customer` on a listed device) → 13 `blacklistDrafts` with the mapped reason; a mapped 13 `other` (from `customer_cancelled` / `other`) **requires the note**. Note text in `delivery_texts` (subject = `came_back_id`, minted per came-back, carried by the event). |
| D-5 | **Unpaid cancel** (CAME_BACK or WAITING cooked): 04 `VoidItems` for every live line of every order of the key **including the charge line** (disposition `none` for it) with the usual approval → 02b `OrderCancelled` → CANCELLED; the bill closes empty (D2-M3). A part payment on the open bill is refunded first by the desk (`AddPayment` out per mode) (D2-m9). WAITING with nothing cooked: 02b stage-1 remove of every line incl. the charge. |
| D-6 | **Paid cancel** (CAME_BACK, or WAITING paid; D2-M4): 05 `ReturnFromInvoice { lines: 'all', reason_code: 'delivery_came_back' \| 'delivery_cancelled', disposition }` (one manager approval; credit note incl. the charge, owner Q7). **Refund by the original modes** (05 DB-12; owner 12-Q3): `RecordReturnRefund` when the customer is reached; until then the refund stays owed (05's existing open-refund state). For units **not yet served** (a WAITING cancel), the return's apply also appends 04 **return-voids** (refund 0, the return's disposition) so the kitchen and Pass drop them (row V-1). CANCELLED when `ItemsReturned` covers every live unit. |
| D-7 | **Wrong address** (owner 12-Q7, D2-M25): #5 is allowed in WAITING **and CAME_BACK**; the charge re-runs only when not paid; `promised_at` re-stored; the re-send slip prints the new address. |
| D-8 | A DELIVERED delivery cannot come back. |

### 3.8 Rider settlement (05 row BL-4; after the gate)

| Rule | Detail |
|---|---|
| S-1 | `SettleRider { settlement_id, rider_staff_id, order_ids (roots, 0..30), trip_ids (0..30), given_minor, mode_id (cash), short_reason_code?, short_reason_note?, short_approval_alert_id? }` (`settle-rider-cash`; the caller's own open shift with a drawer). At least one id. **The caller may not be the rider** → `403 PERMISSION_DENIED { reason: 'own_request' }` (D2-M18). |
| S-2 | `order_ids` = any of the rider's deliveries that are **OUT or DELIVERED** — unpaid ones are collected; **paid OUT ones are accepted with due 0 and marked Delivered** (D2-m2; owner Q8). Came back, another rider's, cancelled → `409 DELIVERY_NOT_SETTLEABLE { order_id, state }`. `trip_ids` = his trips with a float not yet returned, else `409 TRIP_FLOAT_NOT_OPEN`. |
| S-3 | Should = Σ due of the unpaid keys (05 `keyBalances`, batched) + Σ float. Short = max(0, should − given); extra = max(0, given − should). |
| S-4 | **Money identity:** per unpaid key, 05 cash `AddPayment` of its full due (`taken_by` = cashier, `collected_by_staff_id` = rider, row BL-2) + close (**`print_receipt: false`**, row BL-4; invoice issued at settle, owner Q3). The shifts fold adds Σ due from the payments; `RiderSettled` carries **`shift_id`, `float_minor` (Σ), `drawer_delta_minor` = Σ float − short + extra** and the 05 shifts fold adds **exactly `drawer_delta_minor`** to that shift (D2-B4). Expected cash moves by Σ due + Σ float − short + extra = given. One settlement slip prints. |
| S-5 | **Pre-checks (D2-M21):** before writing, every unpaid key is checked against 05's close refusals (`BUYER_ID_REQUIRED`, `DISCOUNT_PENDING`, void pending, `weight_pending`, `PAYMENT_MODE_NOT_FISCAL`, `BILL_SPLIT_INVALID`); any → `409 DELIVERY_NOT_SETTLEABLE { order_id, state, blocker: <code> }`, nothing written, the screen shows the blocker per row. A COD over 05's buyer-id threshold must have the buyer ID captured at intake (the Delivery screen asks for it when the cart crosses the threshold) or waived at the desk before settle. |
| S-6 | **Short ≤ `delivery.short_threshold`** (major × 10^exponent, default 100): short > 0 needs `short_reason_code` (`counted_wrong`, `change_given`, `lost`, `other` + note). **Above it:** without a permit → settles nothing, raises `rider_short` (§6.2), returns `200 { pending: { alert_id, sent_to } }`; **the rider keeps the cash until approval** (D2-m11). The cashier may withdraw (01d `WithdrawRequest`) and re-count (D2-m5). |
| S-7 | **The manager decides loss or owed** in the approval (owner 12-Q1, D2-M28): `RiderShortApproved { alert_id, rider_staff_id, requester_id, shift_id, order_ids, trip_ids, given_minor, should_minor, short_minor, book_as_owed, business_date }`. The cashier re-sends with `short_approval_alert_id`; it must match **rider, requester, order and trip sets, given**, and the recomputed should / short must be equal, unused, same business day → else `409 DELIVERY_PERMIT_INVALID { reason }` or `409 RIDER_SHORT_APPROVAL_STALE` (D2-m6). The pending path writes no `settlement_id`. |
| S-8 | **Owed (D2-B3):** `book_as_owed` → `RiderShortBooked { settlement_id, rider_staff_id, amount_minor, alert_id }` → a 05 petty row **`kind 'receivable'`** (row BL-4: CHECK widened by a table rebuild; **skipped** by the shifts fold, `ADVANCE_RECORDED` and the daily cap, and the Z petty rows; shown in 05's open advances list as "Rider short"). Repaid later through 05's advance settle: cash **in** on the repaying shift; partial repayments allowed (`spent + returned + written_off ≤ amount`), the remainder written off by a manager. Not owed → a recorded loss: `RiderSettled.short_minor`, the Z Riders section; drawer variance 0 by design (D2-m1). |
| S-9 | Extra → recorded, into the drawer. |
| S-10 | A DELIVERED unpaid key closed at the desk directly → SETTLED by that close; it can no longer be settled. |
| S-11 | **Bounds:** ≤ 30 keys, ≤ 30 trips. Handler statements: reads 8 (rider + role, keys + states, `keyBalances` batch, pre-check batch, trips, permit, open requests, shift) + per unpaid key 05's `AddPayment` (≤ 7) + close (≤ 12 without print) ≈ 19 + hub-state writes 1 → **≤ 8 + 30 × 19 + 1 = 579**, a bounded per-bill loop accepted explicitly (one tap, one rider). Test 32 pins n = 1 and n = 3 by wrapping the handler; `test:perf` on the pilot box measures n = 30. |

### 3.9 Day close (owner Q4, 12-Q2)

- Unbilled deliveries (WAITING, OUT, DELIVERED-unpaid, CAME_BACK-unpaid) are blocked by 05's `unbilled_orders` guard; the force is `CarryOverOrders` (already accepts any order type; test 33 verifies). Carried rows keep their `business_date`; the Z marks them carried (OQ-10).
- **12 registers one guard after 05's:** a **paid CAME_BACK** delivery (a refund is owed) blocks `409 DAY_CLOSE_BLOCKED { reason: 'delivery_refund_owed', orders }` (≤ 40); the manager resolves it (return + refund, or re-send) — no force for this one (owner 12-Q2).
- Paid OUT deliveries, open floats, and open `rider_short` requests **warn** on the day-close checklist with their age; the Z lists them under "Delivery open".

### 3.10 Tax and fiscal (owner Q3, 12-Q10)

No tax-off switch: tax follows each line's class (items and the charge item's class, CH-1). `service_charge_bp.delivery` is 05's field, already default 0 (`admin/billing.ts:359`). The fiscal flag `fiscalize_by_order_type.delivery` defaults **true** for new docs (G1-13 supersedes 05 Q17 for own riders; row BL-5); the pilot branch is set explicitly. COD invoices at settle. ⚠️ **Owner action before go-live:** confirm with the branch's tax authority (PRA in the pilot) that invoice-at-settle is acceptable; else OQ-11.

### 3.11 Contact (owner 12-Q9, D2-M15)

For delivery orders 02b's `OrderContactSet` goes **only to the placer's sockets** (not every cashier kiosk; row Q-1 narrows the audience and the catch-up part for `order_type = 'delivery'`). The board and rider-cash queries carry no address or phone; the rider slip and the rider app carry them by job need (13 row C-1). `eta-preview`'s draft schema omits every contact / address / note field (row Q-1, D2-M14).

### 3.12 Races

| Race | Resolution |
|---|---|
| Two dispatchers send one delivery | `already_out` |
| Re-send while a void / return request is open | R-2 `cancel_pending` |
| A void / return approved while OUT | the freeze (CH-5) refuses the apply → the approver sees `DELIVERY_BILL_FROZEN` |
| Came back tapped during a settle | settle re-checks → `DELIVERY_NOT_SETTLEABLE` |
| Desk close during a settle | S-10 / S-2 re-check |
| Late rider tap after a re-send | D-2 |
| Pending `rider_short`, then a change | S-7 stale / permit check |
| Queued delivery submit refused on replay | §8 Not sent card |

---

## §4. Contracts

### 4.1 Consumes

| From | What |
|---|---|
| 02b | `SubmitOrder` (Q-1), `markServedDrafts`, `LinePriceSet`, stage-1 remove, `OrdersBilled` / `OrdersUnbilled`, `OrderCancelled`, `ItemAdded` / `ItemRemoved` / `ItemVoided` (folded), additions |
| 03a | the plan's group promises at submit |
| 03b | `allPointsReady` (K-1) |
| 03c | `printDocument` (rider slip, settlement slip) |
| 04 | `VoidItems` with disposition (`none` for the charge line; return-voids, row V-1) |
| 05 | `keyBalances`, `deliveryChargeLocked`, `AddPayment` / close with `print_receipt: false`, `ReturnFromInvoice` + `RecordReturnRefund`, `ItemsReturned` (folded), `CarryOverOrders`, shifts fold, petty receivable (rows BL-*) |
| 13 | `customerOfPhone`, `blacklistState`, `savedAddress`, `linkCustomerAtSubmit`, `addressDrafts`, `blacklistDrafts`, `addressUsedDrafts`, `writeCustomerTexts` (13 §4.2; draft order rule) |
| 01a | `delivery` snapshot key (A-1) |
| 01d | kinds `blacklisted_cod`, `rider_short` (D-1); `AlertRaised` v10 (13 D-1) |

### 4.2 Exposes

| Export | For |
|---|---|
| `deliveryCharge(…)` (`@pos/domain`) | client preview, hub |
| `deliveryStateOf(tx, order_ids)` → `Map` (1 read) | 05 desk Riders, 02b open-orders, Z |
| Events `packages/events/src/events/delivery/*.v1.ts` | 06, 07 |
| Queries `delivery-board`, `rider-cash`, `my-trips` (L) | screens |

### 4.3 Changes to other specs (numbers = next free at merge; **BL-*** after the gate)

| Row | Spec | Change |
|---|---|---|
| **F-1** | Foundation | `stream_type` `'delivery'`. Stream ids: root `order_id` (`DeliveryDetailsSet`, `DeliveryAddressSet`, `DeliveryDelivered`, `DeliveryCameBack`); `trip_id` (`TripDispatched`); `settlement_id` (`RiderSettled`, `RiderShortBooked`); `alert_id` (`BlacklistedCodApproved`, `BlacklistedCodUsed`, `RiderShortApproved`). |
| **A-1** | 01a | Snapshot key `delivery` (optional, R29) in `@pos/events` config: `enabled` (false), `default_charge_minor` (0), `short_threshold_major` (100), `float_max_major` (**2 000**), `float_chips_major` ([500, 1 000]), `max_orders_per_trip` (10) — **the owner confirms these on first enable** (D2-m17); `areas[]` (`area_id`, `name` ≤ 60, `travel_ms` 0–7 200 000, `min_order_minor`, `is_active`, `sort`); `charge_rules[]` (`rule_id`, `position`, `area_id`, `min_amount_minor`, `max_amount_minor`, `charge_minor`; min < max); **`charge_item: { item_id, name, tax_class_id }`** (outside `items[]`; enable refused without a tax class). Cloud module `modules/delivery-settings`, routes `/v1/admin/branches/:id/delivery-{settings,areas,charge-rules}`, cloud migration, `config_audit` entities; owner app pages Delivery settings / Areas / Charge rules as plain forms in the kit (no design round needed). |
| **B-1** | 01b | `dispatch-delivery` (orders, `branch`, allowed-only, not listed, not money); `deliver-orders` (orders, `branch`, allowed-only); `settle-rider-cash` (bills, `branch`, allowed-only, not money). **`DEFAULT_KEYS` + `rider`**: `roles_default_key_check` widened (cloud, the `0022` pattern), `DefaultRole.name` union + seed "Rider" in `default-roles.ts` (`deliver-orders` only; idle TTL 12 h), backfill + `directory_version` bump. Defaults: owner, manager `dispatch-delivery`, `settle-rider-cash` (**not** `deliver-orders`, so they are not riders); cashier `dispatch-delivery`, `settle-rider-cash`. Client `perm.*` strings. |
| **D-1** | 01d | Kinds `blacklisted_cod` (family request, `needs_pin: 'always'`, `answer_elsewhere: true`, steps: holders of `blacklist-customer`, label keys `alerts.kind.blacklisted_cod.*`, dedupe `blacklisted_cod:<customer>:<requester>`, expiry at day close) and `rider_short` (family request, `needs_pin: 'always'`, `answer_elsewhere: true`, steps: holders of `close-shift-for-others`, `beneficiary_staff_id` = rider, dedupe `rider_short:<rider>:<sorted ids hash>`, expiry at day close); **details on existing `AlertDetailsBase` keys** (`identifier` = rider name, `amount` = short, `expected_minor` = should, `counted_minor` = given); **no free text in values** (reason code only; the note in `delivery_texts`) (D2-M17); `registerRequestAction` pairs (AU-1). `AlertRaised` v10 = 13 D-1. |
| **Q-1** | 02b | (a) **Hub migration rebuilding `orders`** with `order_type IN ('dine_in','takeaway','parking','delivery')`, its indexes recreated, the new index `orders_token_type (business_date, order_type, token)`, and the `orders` checkpoint deleted (D2-B1); (b) `nextToken` `WHERE business_date = ? AND (order_type = 'delivery') = ?` (same count; 02b §3.11; D2-M6); (c) §3.1 row `delivery` (`table_key` and `bill_key` `'delivery:' + root`); `billKey()` and `additionTarget` accept delivery roots (`orders/projection.ts:246-252`, `submit-order.ts:454-461`); (d) the payload (§6.1 #1), `OrderContactSet` from `delivery.phone` / `delivery.customer_name` (`submit-order.ts:246-247`); `hashOmit` paths `delivery.customer_name`, `delivery.address_text`, `delivery.landmark`, `delivery.note` (note: `payload_hash` of `SubmitOrder` changes for a retry spanning the upgrade; acceptable, as HPA H-4); (e) the charge line (CH-1), `build-submit.ts:30,60-68` accepts a null-station system line; (f) **`LinePriceSet`** and its consumers, mirroring `LineWeightSet`: `orders/projection.ts:40,103`, `orders/audiences.ts:28`, `orders/open-order-bill.ts:20` (`MONEY_LINE_EVENTS`), `tables/projection.ts:49,422`, `ws/point-catch-up.ts:42`, `ws/kds-catch-up.ts:80`, client refetch lists (`OpenOrders.tsx:46` and the three others) (D2-M11); (g) `markServedDrafts` export in `orders/exports.ts`; (h) `OrderContactSet` audience + catch-up for delivery = the placer only (§3.11); (i) `eta-preview` draft omits contact / address / note fields (`eta-preview.ts:52`); (j) the **order-type inventory** (D2-M12, annex A); (k) estimated-served tick skips delivery; (l) queued delivery submit refused on replay → Not sent (§8). |
| **K-1** | 03b | `allPointsReady(tx, order_ids)` export (per point `pass_orders`; lines with no point = ready; 1 statement); point routing for delivery; `ROUTING_WARN_ORDER_TYPES` + delivery; Pass / KDS identifier `DELIVERY D12` via the `Identifier` delivery arm; the Ready alert's target for delivery = `dispatch-delivery` holders on devices with the Delivery screen (target arm, AlertRaised v10), no walk-to escalation, closed by served-at-dispatch; `bag-ready.ts:143` excludes delivery; `kds/details.ts:136-137`, `kds/commands/ready.ts:114,137-141`, `kds/commands/handover.ts:77-82`, `kds/order-screens.ts:9,40`, `kds/exports.ts:19`, `ws/kds-audiences.ts:53`, `ws/point-catch-up.ts:519` decided in annex A. |
| **P-1** | 03c | `kitchen-delivery.{58,80}` golden: bar `DELIVERY D12`, area line, **no rider line**; new docs **rider slip** and **settlement slip** with goldens; `print/render/jobs.ts:232-236` delivery identifier; reprint of a rider slip needs `dispatch-delivery`. |
| **S-1** | 05a | Screen type `delivery`; desk rail **Riders** only when enabled; **`device_type 'rider'`** added to the hub `devices` CHECK (`0027_device_profiles.sql:11`, table rebuild) for the L app. |
| **C-1** | 13 | Rider slip and `my-trips` show full address and phone for the rider's own deliveries (owner OK by G1-C4 "riders see what the job needs"). |
| **V-1** | 04 | Disposition `none` allowed only for a line of the system charge item; **return-voids** export (refund 0, a given disposition) used by 05's return apply for unserved units of a delivery (D-6); 04 `VoidItems` refuses with `DELIVERY_BILL_FROZEN` while the delivery is OUT / DELIVERED-unpaid; `voids/identifier.ts:32-37` delivery arm. |
| **AU-1** | 04 | Actions + maps: `DeliveryCameBack` → `delivery_came_back` (reason code, `{ trip_id }`); `RiderSettled` → `rider_settled` (`{ order_ids, trip_ids, short_minor, extra_minor }`); `RiderShortBooked` → `rider_short_booked` (`{ amount_minor }`); `LinePriceSet` (reason `manager`) → `delivery_charge_set` (`{ order_item_id, price_minor }`); request pairs for `blacklisted_cod`, `rider_short` (D2-n3). |
| **BL-1** | 05 | `ComputeLine.discountable` (CH-3) everywhere it is built; the freeze (CH-5) in discount, comp, return and charge paths → `DELIVERY_BILL_FROZEN`. |
| **BL-2** | 05 | `PaymentAdded` additive `collected_by_staff_id?`. |
| **BL-3** | 05 | `RETURN_REASONS` + `delivery_came_back`, `delivery_cancelled` (`packages/domain/src/billing/returns.ts:14`); `ReturnFromInvoice` request-level `disposition` (`waste` \| `to_stock`, default `waste`); the apply appends 04 return-voids for unserved units of a delivery (D-6). |
| **BL-4** | 05 | `SettleRider` (§3.8) in 05's commands; `CloseSplit` option `print_receipt: false`; `SHIFTS_EVENT_TYPES` + `TripDispatched` (−float on `float_shift_id`) and `RiderSettled` (+`drawer_delta_minor` on `shift_id`); petty **`kind 'receivable'`** (table rebuild of the CHECK; skipped by the shifts fold, `ADVANCE_RECORDED`, the cap and the Z petty rows; repaid by the advance settle; partial + write-off); `deliveryChargeLocked` export; `rider_short` kind wiring; the Z sections below; Q2 reads. |
| **BL-5** | 05 | `fiscalize_by_order_type.delivery` default true for new docs (G1-13 supersedes Q17 for own riders). |
| **BL-6** | 05 | Order-type inventory of billing (annex A): `ensure-bill.ts:23,234,373`, `lanes/open-order-bill.ts:93`, `billing/print/ready-times.ts:48,67-69`, `close-split.ts:265,618`, `print-docs.ts:166`, `print-cart-check-bill.ts:32,50,134,149`, `desk-money.ts:238`, `reports.ts:271-272`, `open-bills.ts:656`, `bill.ts:704`, `money-flags.ts:179`, `unsent.ts:8` (delivery stays paid-first). |
| **G-1** | 01a / 12 | 12's day-close guard (§3.9), registered after 05's. |
| **ID-1** | domain / events | `Identifier` gains `{ kind: 'delivery', token, date }` (`packages/domain/src/kds.ts:5-8,16`, `packages/events/src/ws.ts:108-112`) with its renderers. |

**Z report (row BL-4; D2-M31):** section **Riders**, per shift and for the day: floats out (Σ `TripDispatched.float_minor` by `float_shift_id`), floats returned (Σ `RiderSettled.float_minor` by `shift_id`, incl. floats from earlier shifts / days, shown as "from {date}"), COD collected (Σ settled due), short as loss, short booked as owed, extra; deliveries: trips, delivered, came back, average order → delivered minutes. Section **Delivery open**: paid OUT, paid CAME_BACK (refund owed), open floats with age, open `rider_short`.

---

## §5. Data model and migrations

Hub migration (one file, number at merge) + 02b's `orders` rebuild (row Q-1 a). **No FKs.**

```sql
-- projections (rebuildable from events only)
CREATE TABLE delivery_keys (                   -- one row per delivery (bill key)
  bill_key          TEXT PRIMARY KEY,           -- 'delivery:' + root order_id
  root_order_id     TEXT NOT NULL UNIQUE,
  customer_id       TEXT NOT NULL,
  address_id        TEXT,
  area_id           TEXT NOT NULL,
  area_name         TEXT NOT NULL,
  has_landmark      INTEGER NOT NULL DEFAULT 0 CHECK (has_landmark IN (0,1)),
  has_note          INTEGER NOT NULL DEFAULT 0 CHECK (has_note IN (0,1)),
  pay_plan          TEXT NOT NULL CHECK (pay_plan IN ('cod','prepaid')),
  charge_line_id    TEXT NOT NULL,
  promised_at       INTEGER NOT NULL,
  paid              INTEGER NOT NULL DEFAULT 0 CHECK (paid IN (0,1)),   -- OrdersBilled / OrdersUnbilled
  state             TEXT NOT NULL CHECK (state IN ('waiting','out','delivered','came_back','settled','cancelled')),
  trip_id           TEXT,
  rider_staff_id    TEXT,
  dispatched_at     INTEGER,
  delivered_at      INTEGER,
  came_back_at      INTEGER,
  came_back_reason  TEXT CHECK (came_back_reason IN ('customer_not_found','refused','wrong_address','customer_cancelled','other')),
  came_back_id      TEXT,
  settlement_id     TEXT,
  business_date     TEXT NOT NULL               -- from DeliveryDetailsSet (D2-B5)
);
CREATE INDEX delivery_keys_open  ON delivery_keys (state, promised_at) WHERE state NOT IN ('settled','cancelled');
CREATE INDEX delivery_keys_rider ON delivery_keys (rider_staff_id, state) WHERE rider_staff_id IS NOT NULL;

CREATE TABLE delivery_lines (                  -- live / returned units per line of the key (cancel fold)
  order_item_id  TEXT PRIMARY KEY,
  bill_key       TEXT NOT NULL,
  order_id       TEXT NOT NULL,
  live_units     INTEGER NOT NULL,
  returned_units INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX delivery_lines_key ON delivery_lines (bill_key);

CREATE TABLE delivery_trips (
  trip_id             TEXT PRIMARY KEY,
  rider_staff_id      TEXT NOT NULL,
  dispatched_by       TEXT NOT NULL,
  dispatched_at       INTEGER NOT NULL,
  float_minor         INTEGER NOT NULL DEFAULT 0 CHECK (float_minor >= 0),
  float_shift_id      TEXT,
  float_settlement_id TEXT,
  order_count         INTEGER NOT NULL CHECK (order_count >= 1)
);
CREATE INDEX delivery_trips_rider ON delivery_trips (rider_staff_id, dispatched_at DESC);
CREATE INDEX delivery_trips_float_open ON delivery_trips (rider_staff_id) WHERE float_minor > 0 AND float_settlement_id IS NULL;

CREATE TABLE rider_settlements (
  settlement_id      TEXT PRIMARY KEY,
  rider_staff_id     TEXT NOT NULL,
  settled_by         TEXT NOT NULL,
  shift_id           TEXT NOT NULL,              -- from RiderSettled (D2-B4)
  at                 INTEGER NOT NULL,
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
CREATE INDEX rider_settlements_rider ON rider_settlements (rider_staff_id, at DESC);
CREATE INDEX rider_settlements_shift ON rider_settlements (shift_id);            -- Z (D2-m21)

CREATE TABLE delivery_permits (                -- folded from the Approved / Used events (values in the event, D2-B5)
  alert_id      TEXT PRIMARY KEY,
  kind          TEXT NOT NULL CHECK (kind IN ('blacklisted_cod','rider_short')),
  subject_id    TEXT NOT NULL,                 -- customer_id or rider_staff_id
  requester_id  TEXT NOT NULL,
  business_date TEXT NOT NULL,
  values_json   TEXT NOT NULL,                 -- the approved sets / amounts / book_as_owed
  used_by       TEXT                           -- order_id or settlement_id
);

-- hub state (never reset, never synced, never logged; the bill_texts pattern; D2-B5)
CREATE TABLE delivery_texts (
  subject_id TEXT NOT NULL,                    -- root order_id | came_back_id | settlement_id | note_id (charge)
  field      TEXT NOT NULL CHECK (field IN ('address_text','landmark','note','came_back_note','short_reason','charge_reason')),
  text       TEXT NOT NULL,
  PRIMARY KEY (subject_id, field)
);
```

Queries join `delivery_texts` at read time. Projection **`delivery`** registered after `orders`, `billing` and `customers` (its own event list, never their tables).

---

## §6. Commands, events, queries

### 6.1 Commands

Common: staff session, `sessionKind: 'device'`, `countsAsActivity: true`; F §6.3 rule 4; retransmit → identical (D32), also with different free text (`hashOmit`). Client ids reused under a new `command_id`: same subject → `{ changed: false }`, another → `409 TRIP_ALREADY_EXISTS` / `409 SETTLEMENT_ALREADY_EXISTS`. Flags `save_address`, `blacklist` follow the existing payload-flag pattern.

**#1 payload (D2-M8):** 02b's takeaway payload with `order_type: 'delivery'` and

```ts
delivery: z.object({
  phone: Phone,                                   // 13 parsePhone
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
  buyer_id: BuyerId.optional(),                   // 05's shape, asked when the cart crosses the buyer-id threshold (S-5)
}).strict().superRefine(xor('address_id', 'address_text'))   // path 'delivery.address_text'
```

Result: 02b's (numeric `token`) + `{ delivery: { token_label: 'D12', charge_minor, promised_at } }`.

| # | Command | Permission | `hashOmit` | Preconditions → errors | Events (+ texts) | Result | Handler statements |
|---|---|---|---|---|---|---|---|
| 1 | `SubmitOrder` (delivery) | `take-order` | Q-1 (d) | §3.3 | 02b's + 13's + `DeliveryDetailsSet { order_id, bill_key, customer_id, address_id, area_id, area_name, has_landmark, has_note, pay_plan, charge_line_id, promised_at, business_date }` (+ `BlacklistedCodUsed`) + texts | above | takeaway's + 1 (customer) + 1 (blacklist) + 0–1 (permit) + 0–1 (saved address) + 0–2 (`addressDrafts`) + ≤ 3 text writes (D2-m19) |
| 2 | `DispatchTrip` | `dispatch-delivery` | — | R-1, R-2, R-4 → `RIDER_INVALID` 422 (not a Rider-role holder), `DELIVERY_NOT_DISPATCHABLE`, `FLOAT_NEEDS_DRAWER_SHIFT`, `400` (count / max) | `TripDispatched { trip_id, rider_staff_id, order_ids, float_minor, float_shift_id }` + 02b served drafts + 13 `CustomerAddressUsed` | `{ trip_id, printed }` | 6 + 1 (R-8) |
| 3 | `MarkDeliveryDelivered` | `dispatch-delivery` (L: the trip's rider, §6.4) | — | D-2, D-3 | `DeliveryDelivered { order_id, trip_id, delivered_at }` | `{ changed, state }` | 2 |
| 4 | `MarkDeliveryCameBack` | as #3 | `note` | D-2, D-3, D-4 (note rules → 400; `blacklist` without the right → 403) | `DeliveryCameBack { order_id, trip_id, came_back_id, reason, has_note, came_back_at }` (+ 13 `blacklistDrafts`) + text | `{ changed }` | 2 (+2) + ≤ 2 texts; audit |
| 5 | `SetDeliveryAddress` | `take-order` | `address_text`, `landmark` | WAITING or CAME_BACK (D-7), else `409 DELIVERY_NOT_EDITABLE`; area invalid 422; charge re-run per CR-4 | `DeliveryAddressSet { order_id, area_id, area_name, address_id, has_landmark, promised_at }` (+ `LinePriceSet { reason: 'delivery_area' }`) + texts | `{ changed, charge_minor }` | 4 + ≤ 2 texts |
| 6 | `SetDeliveryCharge` | `remove-service-charge` — **`allowed` only; a `requires_approval` grant → 403** (managers; OQ-12) | `reason` | not a delivery → `422 ORDER_NOT_DELIVERY`; CH-2 lock / freeze → `409 DELIVERY_CHARGE_LOCKED`; same → `{ changed: false }` | 02b `LinePriceSet { reason: 'manager', note_id }` + text `charge_reason` | `{ changed }` | 3 + 1 text; audit |
| 7 | `RequestBlacklistedCod` | `take-order` | — | not blacklisted → `{ needed: false }`; open request → `409 DELIVERY_PERMIT_PENDING` | 01d `AlertRaised` (`blacklisted_cod`) | `{ pending }` | 01d raise |
| 8 | `SettleRider` (BL-4) | `settle-rider-cash` | `short_reason_note` | S-1 – S-11: `403 own_request`, `DELIVERY_NOT_SETTLEABLE` (with `blocker`), `TRIP_FLOAT_NOT_OPEN`, `SHIFT_NOT_OPEN`, `FLOAT_NEEDS_DRAWER_SHIFT` (no drawer), `DELIVERY_PERMIT_INVALID`, `RIDER_SHORT_APPROVAL_STALE`, `DELIVERY_SETTLE_PENDING`, short without reason → 400 | OUT keys: `DeliveryDelivered`; per unpaid key 05 payment + close; `RiderSettled { settlement_id, rider_staff_id, shift_id, order_ids, trip_ids, should_minor, given_minor, float_minor, drawer_delta_minor, short_minor, extra_minor, short_reason_code, has_note, approval_alert_id }` (+ `RiderShortBooked`) + text | `{ settlement_id, short_minor, extra_minor }` or `{ pending }` | ≤ 579 (S-11) |

### 6.2 Approvals

| Kind | Raised by | Answerers | `values` | Approve (drafts only) | Reject / expiry |
|---|---|---|---|---|---|
| `blacklisted_cod` | #7 | `blacklist-customer` holders on listed devices | `{ customer_id, requester_id }` | `BlacklistedCodApproved { alert_id, customer_id, requester_id, business_date }` | prepaid only; expires at day close |
| `rider_short` | #8 above the threshold | `close-shift-for-others` holders; never the rider (`beneficiary_staff_id`) or the requester | `{ rider_staff_id, requester_id, shift_id, order_ids, trip_ids, given_minor, should_minor, short_minor, short_reason_code }` (no free text) | the answer carries **`book_as_owed`** (the manager's choice, owner 12-Q1) → `RiderShortApproved { …values, book_as_owed, business_date }` | nothing settled |

A used, foreign, other-day or unapproved permit id → `409 DELIVERY_PERMIT_INVALID { alert_id, reason: 'used' | 'other_requester' | 'expired' | 'not_approved' }` (D2-M26).

### 6.3 Queries

| # | Query | Permission | Statements | Response `data` |
|---|---|---|---|---|
| Q1 | `delivery-board` | `take-order` or `dispatch-delivery` | **4**: open keys (≤ **300**, oldest promised first) ⨝ `orders` tokens; per-point readiness batch (`allPointsReady` form); `keyBalances` batch; riders = Rider-role holders (directory, 0) + their open trips (1) | `{ deliveries: [{ order_id, bill_key, token_label, state, area_name, pay_plan, paid, due_minor, promised_at, late, ready: { points_ready, points }, rider?, trip_id?, came_back_reason? }], riders: [{ staff_id, name, out_deliveries, cash_to_bring_minor, out_since }] }` — no address or phone |
| Q2 | `rider-cash` | `settle-rider-cash` | **3** | `{ riders: [{ staff_id, name, out_since, out_now (count OUT), deliveries: [{ order_id, token_label, state, area_name, paid, due_minor, delivered_at, blocker? }], came_back: [{ order_id, token_label, area_name, reason }], floats: [{ trip_id, float_minor, dispatched_at }], should_bring_minor, door_payments: [] }] }` (L: `door_payments[{ order_id, kind, reference_last4 }]`) |
| Q3 | `my-trips` (L) | `deliver-orders`, own trips | **2** | §6.4 |

Audiences: `TripDispatched`, `DeliveryDelivered`, `DeliveryCameBack`, `RiderSettled` to staff sockets + cashier kiosks (ids and states); `DeliveryDetailsSet`, `DeliveryAddressSet` not broadcast.

### 6.4 Rider app (L; owner 12-Q6, D2-M29)

| Item | Rule |
|---|---|
| App | `apps/rider`, Capacitor shell like 05b, own package id, released through 00's `app_releases`; pairing `device_type 'rider'` (row S-1), listed to one Rider-role person; the rider's PIN. |
| Commands | #3, #4 are **`queueable: true`** and **`'checked-in-handler'`** (HPA `HANDLER_CHECKED_COMMANDS` row): the handler allows `dispatch-delivery` holders, or the trip's own rider on his listed rider device (D2-m8). `X-Queued-At` clamped to ≥ `dispatched_at`. |
| Q3 `my-trips` | the rider's open trips: per delivery full address, landmark, phone, name, items, due or PAID, promised time; stored on the phone; wiped when every delivery of the trip is settled or came back, and on sign-out. |
| Conflicts | `DELIVERY_STATE_CHANGED` → "The desk marked this order {state}". |

### 6.5 Door payments (L)

`RecordDoorPayment { order_id, trip_id, kind: 'card' | 'qr', mode_id, reference }` (queueable, rider or dispatcher, `hashOmit: ['reference']`): the delivery must be OUT on that trip, unpaid; writes `DoorPaymentRecorded { order_id, trip_id, kind, mode_id, has_reference }` + the reference in 05's `payment_references` at settle. At settle such keys count **0** in should-bring; 05 adds the payment in `mode_id` with the reference (`verify_state: 'unverified'` for a static-QR mode, 05 DB-4) and closes. Errors: `DELIVERY_NOT_OUT`, `DELIVERY_STATE_CHANGED`, `422 PAYMENT_MODE_INVALID`. Tests L1–L4.

---

## §7. Cross-cutting

| Item | Rule | Prevents |
|---|---|---|
| Hub-only texts | `delivery_texts`; events carry ids / `has_*` | addresses and notes in the replicated log |
| Contact audience | §3.11 | contact on every kiosk |
| `hashOmit` | §6.1 | free text in hashes |
| Build gate | injected `deps.deliveryBillingReady` | money without the charge in interim builds |
| Handler-only counts, batched reads | §2, R-8, S-11 | N+1, unpinnable bounds |
| The freeze | CH-5 | COLLECT amount going stale |
| Printing never blocks | after commit | dead printer blocking dispatch / settle |
| Not built (YAGNI) | maps, tracking, auto-assign, SMS | — |

---

## §8. Client contract

| Screen | Build | Behaviour |
|---|---|---|
| **Delivery — New order** | P | Phone → 13 chip (blacklist → "Prepaid only · Ask manager" → #7); saved-address picker (masked for a below-`branch` caller: label + area + last used, 13-Q3) or New (+ "Save for next time"); area; landmark; note; COD / Prepaid; deliver at; charge preview; min-order warning; buyer ID asked when the cart crosses 05's threshold (COD). Send → `D12`, promised time. Prepaid → desk pay panel. **Refused on replay** → red **Not sent** card with the customer's phone, Edit, Re-send. |
| **Delivery — Board** | P | Columns Cooking · Ready · Out · Delivered (to collect) · Came back; late in red; riders strip (Rider-role only); Send with rider (float chips; refused without a drawer shift); Out: Delivered / Came back; Came back: Change address, Send again, Cancel (unpaid → voids; paid → return wizard with disposition, refund by mode); WAITING: Cancel, Change address; Reopened → "collect". |
| **Desk rail Riders** | P (after the gate) | **Design round first** (D2-M30): the RiderSettle frame is redrawn from Q2 — drop the house number; add float rows, short-reason chips, "will be marked delivered", blocker per row, needs-a-manager / pending / withdraw, manager's owed-or-loss result, extra, done. Then: ticks, Rider gave → Short / Extra, Settle. |
| **Day close** | P | 05's unbilled list with D-tokens + Carry over; 12's paid-came-back block; warnings with ages. |
| Rider app | L | §6.4, §6.5 |

Strings `delivery.*`, `rider.*`, `errors.*` in every tenant language (pilot: en, ur).

---

## §9. Error catalogue additions

| Code | Status | Details |
|---|---|---|
| `DELIVERY_DISABLED` | 409 | `{}` |
| `DELIVERY_AREA_INVALID` | 422 | `{ area_id }` |
| `DELIVERY_PREPAID_ONLY` | 409 | `{ open_entries, last_at }` |
| `DELIVERY_NOT_DISPATCHABLE` | 409 | `{ order_id, reason }` |
| `RIDER_INVALID` | 422 | `{ rider_staff_id }` |
| `DELIVERY_NOT_OUT` | 409 | `{ order_id, state }` |
| `DELIVERY_STATE_CHANGED` | 409 | `{ order_id, state, trip_id }` |
| `DELIVERY_NOT_EDITABLE` | 409 | `{ order_id, state }` |
| `ORDER_NOT_DELIVERY` | 422 | `{ order_id }` (was `DELIVERY_NOT_DELIVERY`, D2-n2) |
| `DELIVERY_CHARGE_LOCKED` | 409 | `{ order_id }` |
| `DELIVERY_BILL_FROZEN` | 409 | `{ order_id, state }` |
| `DELIVERY_PERMIT_PENDING` | 409 | `{ alert_id }` |
| `DELIVERY_PERMIT_INVALID` | 409 | `{ alert_id, reason }` |
| `DELIVERY_NOT_SETTLEABLE` | 409 | `{ order_id, state, blocker? }` |
| `TRIP_FLOAT_NOT_OPEN` | 409 | `{ trip_id }` |
| `FLOAT_NEEDS_DRAWER_SHIFT` | 409 | `{}` |
| `DELIVERY_SETTLE_PENDING` | 409 | `{ alert_id }` |
| `RIDER_SHORT_APPROVAL_STALE` | 409 | `{ should_minor, short_minor }` |
| `TRIP_ALREADY_EXISTS` | 409 | `{ trip_id }` |
| `SETTLEMENT_ALREADY_EXISTS` | 409 | `{ settlement_id }` |

Reused: `SHIFT_NOT_OPEN`, `PICKUP_TIME_INVALID`, `CUSTOMER_ADDRESS_NOT_FOUND`, `VALIDATION_FAILED`, `PERMISSION_DENIED`, `DAY_CLOSE_BLOCKED`, `PAYMENT_MODE_INVALID`.

---

## §10. Tests

`apps/hub/test/delivery/*.int.test.ts`; the gate overridden through deps. Test 40 = retransmit (incl. different free text) over #1–#8.

| # | Test |
|---|---|
| 1 | Gate off → `DELIVERY_DISABLED` even with the setting on; setting off + gate on → `DELIVERY_DISABLED`; both on → placed, `orders` row kept (rebuilt CHECK), tokens D1, D2; takeaway tokens continue their own sequence |
| 2 | Charge rules CR-5; the charge line exists at price 0 too, has no station, is not on the ticket, Pass or engine; enabling without a charge tax class is refused (A-1) |
| 3 | Addition while WAITING unpaid: same key and token, no charge line; dispatch requires its readiness, serves it, COLLECT includes it; addition when paid or OUT → `DELIVERY_NOT_EDITABLE` |
| 4 | Saved address copied into `delivery_texts`; a later 13 edit leaves it; masked picker for a below-`branch` caller still copies the full text |
| 5 | Area invalid → 422; address both / neither → 400 (path `delivery.address_text`); `CUSTOMER_ADDRESS_NOT_FOUND` for another customer's `address_id` |
| 6 | Blacklisted + COD → `DELIVERY_PREPAID_ONLY`; prepaid → placed |
| 7 | `promised_at` = max group promise + travel; `deliver_at_ms` → pickup = door − travel; too early → `PICKUP_TIME_INVALID` |
| 8 | Dispatch with one point not Ready (two-point order) → `not_ready`; lines with no point don't block |
| 9 | Prepaid unpaid → `not_paid` (paid COD-at-desk case moved to task 9: test 9b) |
| 10 | Double dispatch → `already_out`; open void request → `cancel_pending` |
| 11 | Float without a drawer shift → `FLOAT_NEEDS_DRAWER_SHIFT` (the shift −float assert moves to test 25, after the gate) |
| 12 | Rider without the Rider role (a manager) → `RIDER_INVALID`; a Rider-role person is pickable |
| 13 | Dispatch serves every live line of the key incl. the charge line; Pass card cleared; Ready alert closed |
| 14 | D-3 outcomes for #3 and #4 (same → `changed: false`; other final → `STATE_CHANGED`; not OUT → `NOT_OUT`) |
| 15 | Late tap with an old `trip_id` → `STATE_CHANGED`; queued time clamped ≥ `dispatched_at` |
| 16 | Came back + blacklist without right → 403; `customer_cancelled` + blacklist without note → 400; `other` without note → 400; `refused` → 13 entry `refused` |
| 17 | Wrong address came-back → address changed (unpaid: charge re-run) → re-sent; slip prints the new address |
| 18 | Unpaid cancel: voids incl. the charge line (`none`) → `OrderCancelled`, due 0, bill closed empty, CANCELLED |
| 19 | Paid cancel (prepaid JazzCash): return all incl. charge; refund by JazzCash, drawer 0; CANCELLED from `ItemsReturned` |
| 19b | Paid WAITING cancel: return + return-voids of unserved units; Pass and KDS drop them |
| 20 | `SetDeliveryAddress` in OUT → `NOT_EDITABLE`; WAITING unpaid → re-priced; with a live payment → kept |
| 21 | `SetDeliveryCharge`: billed / live payment / OUT → `DELIVERY_CHARGE_LOCKED`; `requires_approval` grant → 403; discount leaves the charge line undiscounted; audit row |
| 22 | Rider slip fields + golden; printer offline → dispatch commits; reprint needs `dispatch-delivery` |
| 23 | Reset + replay → identical projection tables; `delivery_texts` untouched; a bill reopen (`InvoiceCredited` without `return_id`) leaves the delivery's state |
| 24 | `blacklisted_cod`: approve → COD placed + `Used`; second use / other requester / next day / unapproved → `DELIVERY_PERMIT_INVALID` with each reason; open request → `PERMIT_PENDING` |
| 25 | Settle exact: 3 unpaid keys + 1 float; drawer delta = given; float −/+ land on their shifts (`float_shift_id`, `shift_id`) |
| 26 | Settle short 60 with reason code → `short_minor` 60, drawer delta = given, variance 0; without reason → 400 |
| 27 | Settle extra 50 → drawer delta = given |
| 28 | Short 400 → pending, the rider keeps the cash; manager approves **as owed** → re-send settles, `RiderShortBooked`, petty `receivable` row, **no drawer movement**, not in the advance cap; repayment 150 on another shift (cash in) then 250 written off |
| 29 | Permit stale (given changed / an order changed) → `STALE`; reuse → `PERMIT_INVALID used`; withdraw + re-count works |
| 30 | Settle includes an OUT unpaid key (→ Delivered then settled) and a paid OUT key (due 0, → Delivered → SETTLED) |
| 31 | Desk close after Delivered → SETTLED; then in a settle → `NOT_SETTLEABLE`; reopen → DELIVERED "collect"; float already back → `TRIP_FLOAT_NOT_OPEN` |
| 32 | Handler statements pinned for n = 1 and n = 3; 31 keys → 400 |
| 33 | Day close: unbilled delivery → 05 refusal; `CarryOverOrders` → passes, date kept, Z "carried"; a paid CAME_BACK → `delivery_refund_owed`; paid OUT + open float → passes with warnings |
| 34 | Board: 4 statements at 150 deliveries; ≤ 300 cap; no address / phone; Delivered column; `late` |
| 35 | `rider-cash`: should = Σ due + Σ float; `out_since`, `out_now`, came-back `area_name`; a blocker shown per row |
| 36 | No delivery frame carries an address, phone or note; `OrderContactSet` of a delivery reaches only the placer; `eta-preview` with a phone in the draft → 400 |
| 37 | Reused client ids → `changed: false` / `…_ALREADY_EXISTS` |
| 38 | WAITING unpaid cancel: nothing cooked → stage-1 incl. charge; cooked → voids incl. charge; CANCELLED |
| 39 | Queued delivery submit refused on replay → Not sent (client e2e) |
| 40 | Retransmit #1–#8 identical, incl. different free text |
| 41 | Settle pre-check: a key with `BUYER_ID_REQUIRED` → `NOT_SETTLEABLE { blocker }`, nothing written; buyer ID at intake passes |
| 42 | Own settle (caller = rider) → `403 own_request` |
| 43 | Freeze: discount / comp / void / return on an OUT delivery → `DELIVERY_BILL_FROZEN`; after CAME_BACK allowed |
| 44 | D7: delivery bill service charge 0 by default; tax by line classes; fiscal flag honoured at settle (on → outbox row; off → `not_required`) |
| 45 | D10 / Z Riders: floats out / returned per shift (incl. from an earlier day), COD collected, short loss / owed, extra, trips, delivered, came back, average minutes |
| 46 | `ORDER_NOT_DELIVERY` on #6 for a takeaway; #7 `{ needed: false }`; #2 over max → 400; #8 without a drawer shift → `FLOAT_NEEDS_DRAWER_SHIFT` |
| 47 | Currency defaults: a 3-decimal tenant's thresholds scale by 10^exponent |
| 48 | P-1 golden `kitchen-delivery` (no rider line, area line); K-1 routing warning includes delivery |
| E1 | e2e `12-delivery` (kiosk, en + ur): phone order → Ready → send → delivered → settle |
| L1–L4 | (L) rider app taps queued and clamped; `checked-in-handler` lets only the trip's rider; `RecordDoorPayment` → settle counts 0, payment with reference; QR → unverified |

**Acceptance:** G1-1 (8–17); G1-2 (5); G1-3 (6, 9, 25, L3); G1-4 – G1-6 (L1, L2); G1-7 (8–12); G1-8 (25, 30, 35); G1-9 (26, 28, 29); G1-10 (16–19b, 38); G1-11 (6, 24); G1-12 (E1); G1-13 / G1-14 (2, 20, 21, 44); G1-15 (7, 20); G1-16 (33); G1-19 (11, 25); G1-20 (1, §1); D7 (44); D10 (45); run-1 Q1–Q8 (12, 28, 25, 33, 2/21, 20, 19, 30); run-2 12-Q1 (28), Q2 (33), Q3 (19), Q4 (A-1, 47), Q5 (12, 42), Q6 (L1–L4), Q7 (17), Q8 (43), Q9 (36), Q10 (44), Q12 (21).

---

## §11. Build order (TDD; tasks 9–11 after the gate; 13 tasks 1–9 first)

1a. Codes §9 + client `errors.*` — `packages/domain/src/errors.ts`.
1b. B-1 permissions, Rider role (`roles_default_key_check`, `default-roles.ts`, seed, backfill) + `perm.*`.
1c. F-1 stream; ID-1 `Identifier` delivery arm (domain + ws).
1d. D-1 kinds' schemas (hub `apps/hub/src/delivery/kinds.ts`); AU-1 actions + `apps/hub/src/delivery/audit-map.ts`.
2a. 01a A-1 cloud migration + `modules/delivery-settings` + snapshot schema.
2b. Owner pages (plain kit forms).
3. `deliveryCharge` + unit tests.
4. Event schemas (all, incl. post-gate and L) + fixtures; 02b `LinePriceSet`.
5. 02b Q-1 (a), (b): `orders` rebuild migration + token sequence (test 1 tokens).
6. Hub migration + `delivery` projection (test 23).
7. 02b Q-1 (c)–(l): delivery submit behind the gate, charge line, additions, `markServedDrafts`, `LinePriceSet` consumers, contact audience, eta-preview, inventory (tests 1–7, 36, 39) — **Cross**.
8. Commands #2–#7, permits, texts, 03b K-1, 03c P-1, 04 V-1 (tests 8, 10–18, 20, 22, 24, 37, 38, 46, 48).
9. **After the gate:** 05 BL-1, BL-2, BL-3, BL-5, BL-6; 12's day-close guard (tests 9b, 19, 19b, 21, 33, 43, 44).
10. **After the gate:** 05 BL-4 (`SettleRider`, receivable, shifts fold, Z, Q2) + **flip the gate default** (tests 25–32, 35, 41, 42, 45).
11. Client: 05a S-1, Delivery tab, **RiderSettle design round then** desk Riders (E1, 39).
12. **L:** rider app, `my-trips`, door payments, S-1 `device_type 'rider'` (L1–L4).

---

## §12. Done, decisions, deferred, fix maps

### 12.1 Definition of Done

Every §10 test exists once with its number and passes (gate + `lane-e2e`); handler counts pinned; fixtures and goldens; §4.3 rows applied with "⚠️ Changed by 12" markers; strings; the tax-authority check of §3.10 answered; lead's gate date recorded; owner dry run: 10 phone orders, 3 trips, an addition, an unpaid came-back cancel, a paid came-back refund by mode, a wrong-address re-send, a short above threshold booked as owed and repaid next day, carry-over at day close.

### 12.1a Endpoint checklist

| Endpoint | Kind | Permission | Tests |
|---|---|---|---|
| `submit-order` (delivery) | command (02b) | `take-order` | 1–7, 24, 36, 39, 40 |
| `dispatch-trip` | command | `dispatch-delivery` | 8–13, 22, 37, 46 |
| `mark-delivery-delivered` | command | `dispatch-delivery` / rider (L) | 14, 15, L1 |
| `mark-delivery-came-back` | command | as above | 14–17 |
| `set-delivery-address` | command | `take-order` | 17, 20 |
| `set-delivery-charge` | command | `remove-service-charge` (allowed) | 21, 46 |
| `request-blacklisted-cod` | command | `take-order` | 24, 46 |
| `settle-rider` | command (05) | `settle-rider-cash` | 25–32, 41, 42, 46 |
| `delivery-board` | query | `take-order` / `dispatch-delivery` | 34, 36 |
| `rider-cash` | query | `settle-rider-cash` | 35 |
| `my-trips`, `record-door-payment` | L | `deliver-orders` | L1–L4 |

### 12.2 Decisions (owner)

| # | Decision |
|---|---|
| OQ-1 | charge amount = root's live lines at submit excl. the charge line |
| OQ-2 | re-run only on an address change while unpaid and not OUT |
| OQ-3 | dispatch when every point of the key is Ready |
| OQ-4 | ≤ 10 per trip (setting) |
| OQ-5 | short threshold 100 major (setting) |
| OQ-6 | riders hold a PIN, unused in the pilot |
| OQ-7 | float from the caller's drawer shift |
| OQ-8 | COD paid at the desk: travels as paid; a DELIVERED one is settled by the close |
| OQ-9 | `rider_short` answerers `close-shift-for-others`, rider as beneficiary |
| OQ-10 | carried rows keep their date |
| OQ-11 | if the tax authority refuses invoice-at-settle → close at dispatch against "Rider to collect" |
| OQ-12 | `SetDeliveryCharge`: managers only (`allowed`; `requires_approval` → 403) |
| OQ-13 | one charge line per root, price ≥ 0 |
| OQ-14 | superseded by 12-Q2 |
| Run 1 Q1 | riders get a PIN they never use |
| Run 1 Q2 | short as owed = receivable, no drawer movement |
| Run 1 Q3 | COD invoice at settle |
| Run 1 Q4 | day-close force = `CarryOverOrders` |
| Run 1 Q5 | charge as a system line |
| Run 1 Q6 | re-run the charge on an area change while unpaid |
| Run 1 Q7 | a paid came-back refunds the charge too |
| Run 1 Q8 | settle may include OUT deliveries |
| 12-Q1 | the manager decides owed or loss |
| 12-Q2 | day close blocks only a paid came-back; warn for the rest with age |
| 12-Q3 | refund by original mode; record a cash refund when the customer is reached |
| 12-Q4 | float default 2 000 major, owner sets it |
| 12-Q5 | Rider-role picker; no self-settle |
| 12-Q6 | L slice specified now |
| 12-Q7 | address change before a re-send |
| 12-Q8 | freeze the bill once OUT |
| 12-Q9 | delivery contact only to the placer |
| 12-Q10 | tax = fiscal flag + the charge item's tax class |
| 12-Q11 | the lead names a merge date; after ~31 Jan → pilot with delivery off |
| 12-Q12 | OQ-11, OQ-13 accepted; OQ-12 managers only |

### 12.3 Deferred until needed

Live tracking, maps, distance pricing (06); aggregators, partner fleets, online ordering; time / day / tag charge rules; delivery menu prices; status page / SMS; promised-vs-delivered and per-rider performance reports (07).

### 12.4 Fix map — run 1

As in v0.3 §12.4 (unchanged pointers, all still valid); the PARTLY items of run 2 Table A are closed by the run-2 rows below.

### 12.5 Fix map — run 2 (`docs/reviews/12_v0.3_hostile_run2.md`)

| Finding | Fixed in |
|---|---|
| D2-B1 orders CHECK | row Q-1 (a), §2, §11 task 5, test 1 |
| D2-B2 charge lock | CH-2, `deliveryChargeLocked` (BL-4), tests 20, 21 |
| D2-B3 receivable | S-8, row BL-4, test 28 |
| D2-B4 `RiderSettled` shift | S-4, §6.1 #8, BL-4, §5, test 25 |
| D2-B5 rebuildability | §2, §5 (`delivery_texts`, `business_date`, permits from events), §6.2, test 23 |
| D2-M1 reopen | §3.2 (`return_id` only), test 23 |
| D2-M2 cross-projection reads | §2, §3.2 (own folds of 02b / 05 events), §5 `delivery_lines`, `paid` |
| D2-M3 charge line blocks cancel | D-5, CH-4, row V-1, test 18 |
| D2-M4 paid WAITING cancel | D-6, row BL-3 / V-1, test 19b |
| D2-M5 additions | §3.3, per-key model, test 3 |
| D2-M6 token sequence | row Q-1 (b), test 1 |
| D2-M7 every point Ready | R-2, row K-1, test 8 |
| D2-M8 payload | §6.1 #1 Zod, row Q-1 (d), test 5 |
| D2-M9 step order | §3.3 table |
| D2-M10 charge item | CH-1, row A-1, test 2 |
| D2-M11 `LinePriceSet` consumers | row Q-1 (f) |
| D2-M12 inventory | rows Q-1 (j), K-1, P-1, V-1, BL-6, ID-1 |
| D2-M13 v10 | 13 v0.4 row D-1 |
| D2-M14 eta-preview | §3.11, row Q-1 (i), test 36 |
| D2-M15 kiosk contact | §3.11, row Q-1 (h), test 36 (12-Q9) |
| D2-M16 address in events | 13 v0.4 A-1 (hub-only), §2 |
| D2-M17 `rider_short` text / details | row D-1, §6.2 |
| D2-M18 self-settle | S-1, R-1, B-1, test 42 (12-Q5) |
| D2-M19 refund mode | D-6, §2, BL-3, test 19 (12-Q3) |
| D2-M20 due changes after slip | CH-5 freeze, test 43 (12-Q8) |
| D2-M21 close refusals in settle | S-5, BL-4 `print_receipt`, test 41 |
| D2-M22 float without drawer | R-4, `FLOAT_NEEDS_DRAWER_SHIFT`, test 11 |
| D2-M23 bounds | §2 convention, R-8, S-11, test 32 |
| D2-M24 pending requests | R-2 `cancel_pending`, §3.12, test 10 |
| D2-M25 wrong address | D-7, #5, test 17 (12-Q7) |
| D2-M26 permit code | §6.2, §9, test 24 |
| D2-M27 gate seam, test order | header, §11, tests 9 / 9b, 11 / 25 |
| D2-M28 manager decides owed | S-7, §6.2, test 28 (12-Q1) |
| D2-M29 L slice | §6.4, §6.5, S-1 row, tests L1–L4 (12-Q6) |
| D2-M30 RiderSettle | §8 design round, §11 task 11 |
| D2-M31 D7 / D10 / Z | Z rows in §4.3, tests 44, 45 |
| D2-m1 variance wording | S-8 |
| D2-m2 paid OUT in settle | S-2, test 30 |
| D2-m3 OQ-14 | §3.9 (12-Q2) |
| D2-m4 float cap | A-1 2 000 (12-Q4) |
| D2-m5 re-count | S-6 |
| D2-m6 permit binding | S-7 |
| D2-m7 tap outcomes | D-3, test 14 |
| D2-m8 queueable / clamp / handler-checked | §6.4 |
| D2-m9 partly paid cancel | D-5 |
| D2-m10 reopen after paid | §3.2 SETTLED → DELIVERED |
| D2-m11 custody | S-6 |
| D2-m12 discount base | CH-3, BL-1 |
| D2-m13 carried COD pricing | 05's `keyBalances` projected key prices at next-day rules: accepted, noted; the freeze keeps an OUT bill stable |
| D2-m14 tax switch | §3.10 (12-Q10) |
| D2-m15 Q2 fields | Q2 |
| D2-m16 `requires_approval` | #6 (OQ-12) |
| D2-m17 currency defaults | A-1 owner confirms; test 47 |
| D2-m18 weak tests | tests 1, 22, 34, 48 |
| D2-m19 submit bound | #1 statements |
| D2-m20 board cap, open trip | Q1, R-3 |
| D2-m21 CHECKs / index | §5 |
| D2-m22 kind flags | row D-1 |
| D2-m23 slip retention | R-6 |
| D2-m24 charge reason home | #6, `delivery_texts` |
| D2-m25 Rider role row | B-1 |
| D2-m26 service charge field / Q17 | §3.10, BL-5 |
| D2-m27 task split | §11 |
| D2-m28 re-run basis | CR-4 |
| D2-m29 Z across shifts | Z rows |
| D2-m30 untested run-1 fixes | tests 22, 47, 48, 33 |
| D2-n1 diagram | §3.2 redrawn |
| D2-n2 code name | `ORDER_NOT_DELIVERY` |
| D2-n3 AU-1 map | row AU-1 |
| D2-n4 BL-6 already true | §3.9 "verify by test 33" |
| D2-n5 pilot names | §3.10, CR-5 neutral |
| D2-n6 Delivered column | §3.2, §8 |
| D2-n7 run-1 rows | §12.2 |

### Annex A — order-type inventory decisions (D2-M12)

| Site | Decision for `delivery` |
|---|---|
| `orders/projection.ts:247-248` `billKey()` | `'delivery:' + root` |
| `submit-order.ts:246-247` contact source | `delivery.phone` / `delivery.customer_name` |
| `submit-order.ts:295` print_slip | delivery prints no token slip (the rider slip at dispatch) |
| `orders/build-submit.ts:30,60-68` | accept the null-station charge line |
| `orders/exports.ts:340` `priceCartDraft` | include (check bill before send) |
| `orders/queries/eta-preview.ts:212` | pickup bounds as delivery (door − travel) |
| `orders/queries/open-orders.ts:76-77` | include while §3.2 open |
| `0029_orders_takeaway.sql:24` paid-open index | not used for delivery (12's own state) |
| `ensure-bill.ts:234` keyLabel | `DELIVERY D12` |
| `billing/print/ready-times.ts:48,67-69` | exclude (no counter ready times) |
| `close-split.ts:265,618`, `print-docs.ts:166`, `print-cart-check-bill.ts:32,50,134,149` | identifier `DELIVERY D12`; check bill allowed |
| `desk-money.ts:238`, `reports.ts:271-272`, `open-bills.ts:656`, `bill.ts:704`, `money-flags.ts:179` | label `DELIVERY D12`; include |
| `packages/domain/src/kds.ts:5-8,16`, `packages/events/src/ws.ts:108-112` | `Identifier` delivery arm (ID-1) |
| `kds/details.ts:136-137`, `kds/commands/ready.ts:114,137-141`, `kds/commands/handover.ts:77-82` | identifier arm; Ready alert target per K-1; no counter hand-over (served at dispatch) |
| `kds/order-screens.ts:9,40`, `kds/exports.ts:19`, `ws/kds-audiences.ts:53`, `ws/point-catch-up.ts:519` | include delivery on the Pass / point screens |
| `print/render/jobs.ts:232-236` | `DELIVERY D12` |
| `voids/identifier.ts:32-37`, `voids/lanes/handover-close.ts:19` | identifier arm; no hand-over close |
| `auth/device-upgrade.ts:30-32`, `approve-pairing-request.ts:271` | default screens: none for delivery (assigned as a screen type) |
| client (~140 hits / ~50 files) | §11 task 11 with the Delivery tab design |
