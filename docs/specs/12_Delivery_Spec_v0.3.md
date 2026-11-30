# 12 Delivery — Module Spec

| | |
|---|---|
| Module | 12 Delivery: own-rider delivery orders — intake on a Delivery screen, delivery areas and charge rules (the charge as a system menu line), kitchen as takeaway, trips with a rider and a change float, delivered / came back, rider cash settlement at the desk, blacklist; the separate offline rider app after the pilot |
| Version | **v0.3 DRAFT (developer, 2026-12-01)** — hostile run 1 (`docs/reviews/12_v0.2_hostile_run1.md`, REWORK: 5 B / 17 M / 19 m / 2 n) fixed; §3.7, §3.8, day close and the money rows redesigned against the code; owner "all rec" on its Q1–Q10 (00:58 PKT) applied. Next: hostile run 2 in a fresh session, then owner approval |
| Inherits | Shared Standards from **Foundation v1.18** §6 (as on `origin/module-02b-tk` @ `2eb9e677`); not redefined here |
| Depends on | Foundation v1.18; 00 HPA v1.15; 01a v2.13; 01b v1.17; 01d v1.3.16; **02b v1.0.37**; 03a v1.2.13; 03b v1.0.22; 03c v1.0.17; 04 v1.0.9; **05 v1.0.49**; 05a v1.0.11; **13 Customers v0.3** (§4.2 exports) |
| Stories | `docs/stories/12-delivery-g0.md` D0–D10; `docs/stories/12-g1-decisions.md` G1-1 – G1-20; run-1 owner answers (§12.2); desk hand-off `origin/lane-05-desk/design:docs/design/handoff/05-desk/` (RiderSettle, J13, #21, GAPS G-14, slips `kitchen-delivery`) |
| Number | `12` proposed; lead to confirm. Other specs' bump numbers = next free at merge |
| **Build gate** | **Every 05 row (§4.5 BL-*) waits until the cash-desk lead's QA3 fix lane (to be named `lane-05/desk-qa3-fix`; not on the remote at 2026-12-01, only `desk-qa3-report`) is merged into `module-02b-tk`.** Until the BL rows ship, the hub refuses every delivery submit `409 DELIVERY_DISABLED` whatever the branch setting (hub constant `DELIVERY_BILLING_READY = false`, flipped by §11 task 10), so no interim build can take money on a delivery order (run 1 D-M3) |
| Rigor | T2. Races: two dispatchers on one order; a settle against a came-back tap; a desk payment during a settle; a late queued rider tap after a re-send. One hub writer; every command re-checks state inside `BEGIN IMMEDIATE` (§3.11) |

### Changelog

| Version | Date | Change |
|---|---|---|
| v0.1 | 2026-12-01 | First draft from the G1 decisions; batch 1. |
| v0.2 | 2026-12-01 | Owner "all rec" on OQ-1 – OQ-8; batch 2, §7–§12. |
| v0.3 | 2026-12-01 | **Run 1 fixed** (fix map §12.4) and **owner answers Q1–Q10**: riders hold a never-used PIN (D-B3 / Q1); the delivery charge is a **system menu line**, not a bill charge — `ChargeApplied` v2 and its ten billing touch points dropped (D-M1 / Q5); settle money identity Σdue + Σfloat − short + extra = given, folded once (D-B1); a short "as owed" is a **receivable with no drawer movement** (D-B2 / Q2); day-close force = 05 `CarryOverOrders` extended to delivery, no new guard (D-B4 / Q4); a paid order that comes back is cancelled through 05 `ReturnFromInvoice` + `RecordReturnRefund`, the charge refunded too (D-B5 / Q7); `rider_short` as a one-use permit, the cashier re-sends the settle (D-M4); settle may include the rider's OUT orders (Q8); COD invoice at settle (Q3); bounds and statement counts (D-M5); promise from the engine's padded promise, door time → pickup (D-M6); 13 exports (D-M7); reason mapping (D-M8); `AlertRaised` v10 via 13 row D-1 (D-M9); one state rule for paid-before-dispatch (D-M10); `trip_id` on rider taps (D-M11); refused queued submit (D-M12); lines served at dispatch (D-M13); permission row (D-M14); missing rows (D-M15); tests (D-M16); additions while WAITING (D-M17); every MINOR and NIT. |

---

## §1. Header

### In scope (**P** = 28 Feb 2027 pilot, **L** = right after the pilot; 12 G1-20)

- **P** Delivery on / off per branch (D0), behind the build gate.
- **P** Intake on a **Delivery** screen type: phone (required) → customer (13), saved address or a new one, area (required), landmark, note, pay plan **COD** or **prepaid**, deliver-later door time.
- **P** Delivery **areas** (name, travel minutes, minimum order) and an ordered **charge rule** list (area, order amount); the charge lands on the bill as a **system menu line** "Delivery charges" (owner Q5).
- **P** No service charge on delivery by default; tax / fiscal on by default; both per branch (G1-13).
- **P** Promised time = the engine's promise + area travel; late shown (G1-15).
- **P** Kitchen as takeaway; lines marked served when the rider leaves.
- **P** **Trips**: the dispatcher sends ready orders with a rider and an optional change float.
- **P** Delivered / came back recorded by the dispatcher in the pilot; came back → re-send or cancel (+ refund when paid) + optional blacklist.
- **P** Blacklisted customer → warning + prepaid only; a manager's one-use COD permit.
- **P** **Rider settlement** at the cash desk; short within the threshold with a reason, above it a manager's one-use permit, optionally booked as money the rider owes.
- **P** Day close: delivery orders not yet billed block as every unbilled order does; the force is 05 `CarryOverOrders`.
- **L** The rider app (separate APK), offline queue, card and wallet / QR at the door.

### Out of scope

Aggregators, partner fleets, customer self-ordering (G1-1); maps, geocoding, distance pricing (G1-2); live rider tracking (needs the cloud); delivery menu prices; charge rules on time / day / tags (G1-14); SMS / WhatsApp; customer status page for delivery.

---

## §2. Existing architecture that must not change

- `order_type: 'delivery'` exists in `OrderPlaced` v1, the engine (`packages/engine/src/{state,plan,pickup}.ts`), 01a points and 05's `parts.ts`. No event version bump for the type. 02b today refuses it (`400`) and its fold drops it (`apps/hub/src/orders/projection.ts:217`): row Q-1.
- The engine is untouched: a delivery's `pickup_at_ms` is the rider's pickup, a land floor (03a D3, `pickup.ts:19`); the order's `promise_ms` includes `promise_padding_delivery_ms` (`packages/events/src/config.ts:283`, `packages/engine/src/state.ts:117`).
- One bill per delivery order with `bill_key = 'delivery:' + order_id` (05 key scope; `apps/hub/src/billing/commands/ensure-bill.ts:23`).
- **The delivery charge is an order line**, not a bill charge: 05's `ChargeApplied` stays `charge: 'service'` only; `bills` gains no columns. Tax, invoice, fiscal, receipt, returns and Z treat it as any line.
- Card = a payment method; refunds of returns are cash (owner rulings). No card machine concept.
- Customer data lives in 13; 12 stores on the order a **copy** of the address used.
- `ItemServed.source` is `tap | estimated | zone` (`packages/events/src/events/order/ItemServed.v1.ts:7`); 12 adds none (served at dispatch is a `tap` by the dispatcher).
- 04 `VoidItems` refuses a billed order (`apps/hub/src/voids/commands/void-items.ts:63-65`); 05's `CloseBusinessDay` guard order puts `unbilled_orders` before any later guard, and `CloseBusinessDay` takes no force (`apps/hub/src/commands/close-business-day.ts:13`); the force path is 05 `CarryOverOrders` (`apps/hub/src/billing/commands/carry-over.ts`).

---

## §3. Domain rules

### 3.1 Words

**Delivery order** = `order_type: 'delivery'`. **Pay plan** at intake = `cod` or `prepaid`. **Paid** = the order's bill is closed (paid at the desk before dispatch, whatever the plan). **Trip** = one dispatch of ≥ 1 orders with one rider. **Float** = change money from the dispatcher's own shift. **Due** = the order's bill due (05), incl. the charge line and tax. **Should bring** = Σ due of the chosen unpaid orders + Σ float of the chosen trips. **Short / extra** = should − given (> 0) / given − should (> 0).

### 3.2 Delivery state

```
            DispatchTrip            MarkDeliveryDelivered / SettleRider          SettleRider / desk close
 WAITING ───────────────▶ OUT ───────────────────────────────────▶ DELIVERED ─────────────────────────▶ SETTLED
   │  ▲                    │                                           (paid at dispatch → SETTLED at Delivered)
   │  └── DispatchTrip ──  │ MarkDeliveryCameBack
   │      (re-send)        ▼
   │                   CAME_BACK ── unpaid: 04 void(s) → OrderCancelled ─┐
   │                             ── paid: 05 ReturnFromInvoice (all) ────┴──▶ CANCELLED
   └── stage-1 remove (nothing cooked) or 04 void (cooked) → OrderCancelled ─▶ CANCELLED
```

| From | Trigger | To | Rule |
|---|---|---|---|
| — | `SubmitOrder` (delivery) | WAITING | §3.3 |
| WAITING / CAME_BACK | `TripDispatched` | OUT | §3.6 R-2 |
| OUT | `DeliveryDelivered` (dispatcher, rider app, or inside `SettleRider`) | DELIVERED if unpaid, SETTLED if paid | |
| OUT | `DeliveryCameBack` | CAME_BACK | |
| DELIVERED | `RiderSettled` listing it, or the bill closed at the desk (S-7) | SETTLED | |
| CAME_BACK / WAITING | 02b `OrderCancelled` (unpaid) or 05 `InvoiceCredited` crediting every line of the order (paid) | CANCELLED | the projection folds 02b / 05 events; 12 writes nothing |

**One rule (run 1 D-M10): a bill close never changes the delivery state before DELIVERED.** A COD order paid at the desk while WAITING is dispatched as paid (slip says PAID) and goes to SETTLED at Delivered. "Open" for the board = WAITING, OUT, DELIVERED, CAME_BACK.

### 3.3 Intake (02b row Q-1; G1-12)

`SubmitOrder` with `order_type: 'delivery'` and a `delivery` object (§6.1 #1), inside the submit's transaction, in order:

1. Build gate + branch setting `delivery.enabled` → else `409 DELIVERY_DISABLED`.
2. `phone` required (13 `parsePhone`).
3. `area_id` an **active** area of the branch config → else `422 DELIVERY_AREA_INVALID`.
4. Address: `address_id` (13 `savedAddress` of the phone's customer, copied) **xor** typed `{ address_text, landmark?, label? }`; neither or both → `400 VALIDATION_FAILED` (path `delivery.address`). `save_address: true` with typed fields → 13 `addressDrafts` (add only; 2 reads).
5. Customer: the **one** `linkCustomerAtSubmit` call that 13 row Q-2 already makes for every order with a phone; 12 reads its `customer_id` (run 1 D-M7: never a second link).
6. Blacklist (G1-11): 13 `blacklistState` → blacklisted **and** `pay_plan: 'cod'` → `409 DELIVERY_PREPAID_ONLY { open_entries, last_at }` unless `cod_override_alert_id` names a **`BlacklistedCodApproved`** permit for **this customer and this requester**, unused, of the open business day (§6.2; run 1 D-m18).
7. Minimum order: warning on the client only.
8. **Charge** (§3.4) → the **charge line** appended to the order's lines (§3.4 CH-1).
9. **Token** `D` + per-day delivery sequence (02b §3.11 per (business day, order type); index row Q-1).
10. **Deliver later:** the client sends the customer's **door** time `deliver_at_ms`; the hub sets `pickup_at_ms = deliver_at_ms − area.travel_ms` and runs 02b R4's pickup checks on it (earliest / latest), row Q-1 lifting "takeaway only" for delivery (run 1 D-M6 c).
11. **Promise** (§3.5) after the engine plans the order.

Events besides 02b's and 13's: `DeliveryDetailsSet` (stream `delivery`, id `order_id`). `OrderContactSet` carries name and phone as for takeaway.

**Additions (run 1 D-M17):** 02b `adds_to_order_id` is allowed for a delivery root while it is WAITING (the customer calls to add 2 naan): shares the root's `bill_key` and D-token, no `DeliveryDetailsSet`, no new charge line, the charge is **not** re-run; refused once the root is not WAITING → `409 DELIVERY_NOT_EDITABLE`.

### 3.4 Charge rules and the charge line (G1-13, G1-14; owner Q5, Q6)

| Rule | Detail |
|---|---|
| CR-1 | Per branch, an ordered list; each rule: `area_id` (null = any), `min_amount_minor` (inclusive, null = none), `max_amount_minor` (exclusive, null = none), `charge_minor` (≥ 0). |
| CR-2 | The **first** matching rule sets the charge; none → `delivery.default_charge_minor` (default 0). |
| CR-3 | **Amount** = the `lineTotalMinor` sum of the order's live lines at submit, **excluding the charge line itself**, nothing else (no tax, discount or comp logic at submit; run 1 D-m17). |
| CR-4 | Computed at submit. **Re-run while the bill has no payment** when the area changes (`SetDeliveryAddress`, owner Q6); sticky once any payment exists. Additions never re-run it. A manager may set another amount while unpaid (`SetDeliveryCharge`, §6.1 #6). |
| CR-5 | Example: rule 1 `{ area: DHA Ph 5, charge 150 }`; rule 2 `{ any, max 1 500, charge 100 }`; rule 3 `{ any, min 1 500, charge 0 }`. DHA Rs 2 000 → 150; Gulberg Rs 1 200 → 100; Gulberg Rs 1 500 → 0. |
| CR-6 | Pure `deliveryCharge(rules, default_minor, area_id, amount_minor)` in `@pos/domain`; the client preview and the hub use it; the hub's value is written. |
| CH-1 | **The charge line:** one tenant-wide **system menu item** with `system_role: 'delivery_charge'` (01a row A-1): hidden from every menu, no station route, `is_ready_item: true`, a tax class the owner picks (default: the branch's default class), a display name the owner can rename (default "Delivery charges"). On every delivery submit, 02b appends one `item` line of it, quantity 1, price = the charge (row Q-1: a price override allowed **only** for this system role). It is **not** an engine line (excluded from `ProposedOrder` like a zone-served line), never on a kitchen ticket or the Pass. Charge 0 → the line at price 0 (CH-2). |
| CH-2 | Re-pricing (CR-4) = 02b event **`LinePriceSet { order_item_id, price_minor, reason: 'delivery_area' \| 'manager' }`** (row Q-1), allowed only on the delivery charge line, only while the bill has no live payment (05 read `keyBalances`; else `409 DELIVERY_CHARGE_LOCKED`). **Every delivery root has exactly one charge line, price ≥ 0** (OQ-13), so any later change is one `LinePriceSet`; a charge of 0 shows as "Delivery charges 0" on screens and is omitted from the printed receipt when 0. |
| CH-3 | **Discount:** a whole-bill discount does **not** apply to the charge line (05 row BL-1: `computeBill` excludes lines of `system_role: 'delivery_charge'` from the discount base). A comp of the charge line is allowed (the usual comp path), which is how a manager waives it after payment. |
| CH-4 | **Voids and refunds:** the charge line voids and refunds with the order (owner Q7: a paid came-back refunds the charge too). |

### 3.5 Promised time (G1-15; run 1 D-M6)

`promised_at = order.promise_ms + area.travel_ms`, where `promise_ms` is the engine's promise for the order (target + `promise_padding_delivery_ms`, 03a D6). Stored on `DeliveryDetailsSet`; re-stored on `DeliveryAddressSet` when the area changes. The engine's promise does not move (03a D13), so there is no other re-store event. **Late** = now > `promised_at` and state ∈ WAITING, OUT. Promised vs delivered kept for 07.

### 3.6 Trips and dispatch (G1-7, G1-19)

| Rule | Detail |
|---|---|
| R-1 | `DispatchTrip { trip_id, rider_staff_id, order_ids (1..max_orders_per_trip), float_minor? }`. The rider is a branch staff member holding **`deliver-orders`** in the staff directory. **Riders get a PIN they never use in the pilot** (owner Q1), so they are ordinary directory people with the Rider role; no 01b change for no-PIN staff (run 1 D-B3). |
| R-2 | Every order: delivery, WAITING or CAME_BACK, not cancelled; every live line except the charge line **Ready** at the Pass (03b) or already handed; a `prepaid` order must be **paid**; a `cod` order may be paid or not. Any failing → whole command refused `409 DELIVERY_NOT_DISPATCHABLE { order_id, reason }` (`not_ready`, `not_paid`, `already_out`, `cancelled`, `not_delivery`). |
| R-3 | A rider may hold several open trips. |
| R-4 | `float_minor` (0 .. `delivery.float_max_major × 10^exponent`) leaves the **caller's own open cash shift** (05 DG-6 rule); `float_minor > 0` without one → `409 SHIFT_NOT_OPEN`. Shift expected cash −float (05 row BL-4). |
| R-5 | **Lines served at dispatch (run 1 D-M13):** `DispatchTrip` appends, for every live unserved line of each order (charge line included), 02b's `ItemServed { source: 'tap' }` drafts through 02b's export `markServedDrafts` (row Q-1) with `actor_id` = the dispatcher; `OrderFoodServed` follows as 02b's rule says. The Pass card clears; 03b's Ready alert for the order closes (row K-1). |
| R-6 | Rider slip per order (03c row P-1): token, area, address, landmark, phone (full: the rider's job; 13 row C-1), items, **COLLECT {amount}** (unpaid) or **PAID**. Printed after commit; a dead printer never blocks. |
| R-7 | Re-send of a CAME_BACK order = a new `DispatchTrip` (any rider). The old trip keeps its came-back record. |

### 3.7 Delivered and came back (G1-10; owner Q7)

| Rule | Detail |
|---|---|
| D-1 | Pilot: the dispatcher records `MarkDeliveryDelivered` / `MarkDeliveryCameBack` (`dispatch-delivery`). L: the rider app sends the same commands under the rider's session, queued with `X-Queued-At`. |
| D-2 | **Both carry `trip_id`** (run 1 D-M11). A tap whose `trip_id` is not the order's current trip → `409 DELIVERY_STATE_CHANGED { state, trip_id }` (a late tap from rider A never marks rider B's re-send). `delivered_at` / `came_back_at` = `X-Queued-At` when present, else hub time. |
| D-3 | Came-back `reason` ∈ `customer_not_found`, `refused`, `wrong_address`, `customer_cancelled`, `other`; note (≤ 200) required for `other`. Optional `blacklist: true` (needs `blacklist-customer` on a listed device) → 13 `blacklistDrafts` with the mapped reason: `refused`→`refused`, `customer_not_found`→`not_found`, `wrong_address`→`wrong_address`; `customer_cancelled` and `other` → 13 `other`, which **requires the note** whatever 12's reason (run 1 D-M8): `blacklist: true` with a mapped `other` and no note → `400` (path `note`). |
| D-4 | **Cancel an unpaid came-back order:** 04 `VoidItems` per live line with a disposition (waste / to stock), the usual approval; when the last line is voided 02b's `OrderCancelled` follows; the bill closes empty (05). State → CANCELLED. |
| D-5 | **Cancel a paid came-back order (run 1 D-B5):** 05 `ReturnFromInvoice { invoice_id, lines: 'all', reason: 'delivery_came_back' }` (one manager approval, the partial / full credit note; the bill stays closed) → 05 `RecordReturnRefund` cash out from the cashier's shift (owner: returns refund in cash) → the food's fate by the return's per-line **disposition** (`waste` / `to_stock`, 05 row BL-3: `ReturnFromInvoice` gains it, mirroring 04's dispositions and stock effects). The charge line is refunded with the rest (owner Q7). State → CANCELLED when every line of the order is credited. |
| D-6 | A DELIVERED order cannot come back (a complaint after delivery is the normal 04 / 05 return). |
| D-7 | The came-back note text goes to the hub-only `delivery_texts` (05 `bill_texts` pattern); the event carries `has_note`. |

### 3.8 Rider settlement (G1-8, G1-9; owner Q2, Q3, Q8; 05 row BL-4; **after the build gate**)

| Rule | Detail |
|---|---|
| S-1 | `SettleRider { settlement_id, rider_staff_id, order_ids (0..30), trip_ids (0..30), given_minor, mode_id (a cash mode), short_reason?, short_approval_alert_id? }` (`settle-rider-cash`, the caller's own open shift). At least one id. |
| S-2 | `order_ids` = any of the rider's orders that are **OUT or DELIVERED and unpaid** (owner Q8: OUT ones are marked Delivered in the same transaction); `trip_ids` = any of his trips with a float not yet returned. A paid order, a came-back one, another rider's → `409 DELIVERY_NOT_SETTLEABLE { order_id, state }`; a trip whose float is back → `409 TRIP_FLOAT_NOT_OPEN { trip_id }`. |
| S-3 | **Should** = Σ due (05 `keyBalances`, one batch read) + Σ float. **Short** = max(0, should − given); **extra** = max(0, given − should). |
| S-4 | **Money identity (run 1 D-B1):** for each order, 05's cash `PaymentAdded` of its **full due** (`taken_by_staff_id` = the cashier, `collected_by_staff_id` = the rider, row BL-2) + the split / bill close (invoice issued **at settle**, owner Q3; fiscal per the branch's delivery flag). The shift fold already adds Σ due. `RiderSettled` then folds **Σ float − short + extra** into the shift's expected cash — **only that**. So the drawer's expected cash moves by exactly Σ due + Σ float − short + extra = **given**. No customer receipt prints at settle (the customer has the rider slip); one **settlement slip** prints for the cashier (03c row P-1). |
| S-5 | **Short ≤ `delivery.short_threshold`** (branch, major units × 10^exponent; default 100): a short > 0 needs `short_reason` (chips + `other` with a note). **Short above it:** without `short_approval_alert_id` → the command settles **nothing**, raises 01d `rider_short` (§6.2) and returns `200 { pending: { alert_id, sent_to } }`. The cashier re-sends `SettleRider` with the approved alert id: it must be a `RiderShortApproved` permit for **this rider, the same `order_ids` and `trip_ids` sets and the same `given_minor`**, unused, and the recomputed should and short must equal the approved ones → else `409 RIDER_SHORT_APPROVAL_STALE { should_minor, short_minor }` (run 1 D-M4). |
| S-6 | **Book as owed (owner Q2; run 1 D-B2):** chosen in the request (`book_as_owed: true` in its values); on the settle that uses the permit, `RiderShortBooked { settlement_id, rider_staff_id, amount_minor: short, alert_id }` → a **receivable with no drawer movement**, listed in 05's advances-owed view as "Rider short"; repaid later through 05's existing advance **settle** (cash in, approval, R-Q5); not counted against the daily advance cap (no cash left the drawer). Without `book_as_owed` the short is a recorded loss (`short_minor` on `RiderSettled`, the shift's variance shows it). |
| S-7 | **Extra** → recorded; no approval. |
| S-8 | **Desk payment (run 1 D-M10):** a DELIVERED COD bill closed at the desk directly (the customer walked in) → SETTLED by that close; it can no longer be in a settlement (S-2). |
| S-9 | **Bounds (run 1 D-M5):** ≤ 30 orders and ≤ 30 trips. Statements: reads 4 (rider + orders, `keyBalances` batch, trips, permit) + per order the 05 payment + close (≈ 13, 05 `close-split.ts:12-18`) + the settlement fold 3 → **≤ 4 + 30 × 13 + 3 = 397**, a bounded per-bill loop accepted explicitly (one rider, one tap; measured in `test:perf` on the pilot box). |

### 3.9 Day close (G1-16; owner Q4; run 1 D-B4)

- **No new guard and no new force.** An unbilled delivery order (WAITING, OUT, DELIVERED-unpaid, CAME_BACK-unpaid) is an unbilled order, so 05's `unbilled_orders` guard already blocks the close with its list (≤ 40 rows). The manager's force is 05 **`CarryOverOrders`** (manager, reason, ≤ 40 orders), extended to delivery orders (05 row BL-6). A carried delivery row keeps its `business_date`; the Z shows it as carried (OQ-10).
- **Paid** delivery orders still OUT or CAME_BACK at close, and floats not returned, **do not block** (the money is accounted for: the bill is closed, the float left the drawer on a shift). They appear on the day-close checklist as warnings and on the Z under "Delivery open" (05 row BL-4) and carry into the next day as they are.

### 3.10 Service charge, tax, fiscal (G1-13; owner Q3)

`service_charge_bp.delivery` default **0** (01a field exists). Delivery's fiscalize flag default **on** for new branch billing docs (05 row BL-5); stored docs keep their value, so the pilot branch is set explicitly at go-live (run 1 D-m16). **COD invoices are issued at settle** (owner Q3). ⚠️ **Compliance check (owner action before go-live):** confirm with PRA / the tax adviser that issuing a COD delivery's invoice at settle (hours after the customer has the food) is acceptable; if not, the alternative is a "Rider to collect" close at dispatch (bigger, §12.2 OQ-11).

### 3.11 Races

| Race | Resolution |
|---|---|
| Two dispatchers send one order | single writer; second → `already_out` |
| Came back tapped while a settle includes the order | the settle re-checks state inside its transaction → `DELIVERY_NOT_SETTLEABLE` |
| Desk closes a COD bill during a settle | S-8 / S-2 re-check |
| Late queued rider tap after a re-send | D-2 `trip_id` → `DELIVERY_STATE_CHANGED` |
| Rider app Delivered after the dispatcher's Delivered (same trip) | `{ changed: false }` |
| Pending `rider_short`, then an order changes | S-5 stale check on re-send |
| A queued delivery submit refused on replay | §8 "Not sent" card (run 1 D-M12) |

---

## §4. Contracts

### 4.1 Consumes

| From | What |
|---|---|
| 02b | `SubmitOrder` (row Q-1), `markServedDrafts` (row Q-1), `LinePriceSet` (row Q-1), stage-1 remove, `readOrder`, `OrderCancelled`, `adds_to_order_id` |
| 03a | `promise_ms` of the order (`EngineState`) |
| 03b | line Ready state (`readyAtOf`), points by order type |
| 03c | `printDocument` (rider slip, settlement slip) |
| 04 | `VoidItems` with disposition (unpaid cancel) |
| 05 | `ensureBill` with `bill_key`, `keyBalances`, payment + close, `ReturnFromInvoice` + `RecordReturnRefund`, `CarryOverOrders`, shifts, advances-owed view (rows BL-*) |
| 13 | `linkCustomerAtSubmit → { customer_id, drafts }`, `customerOfPhone`, `blacklistState`, `savedAddress`, `addressDrafts`, `blacklistDrafts`, `addressUsedDrafts` (13 §4.2) |
| 01a | delivery config + system item in the snapshot (row A-1) |
| 01d | kinds `blacklisted_cod`, `rider_short`; `AlertRaised` v10 (13 row D-1) |

### 4.2 Exposes

| Export | For |
|---|---|
| `deliveryCharge(…)` (`@pos/domain`) | client preview, hub |
| `deliveryStateOf(tx, order_ids)` → `Map<order_id, state>` (1 read) | 05 desk Riders segment, 02b open-orders, Z |
| Events `packages/events/src/events/delivery/*.v1.ts` | 06, 07 |
| Queries `delivery-board`, `rider-cash`, `my-trips` (L) | Delivery screen, desk RiderSettle, rider app |

### 4.5 Changes to other specs (numbers = next free at merge; **BL-*** after the build gate)

| Row | Spec | Change |
|---|---|---|
| **F-1** | Foundation | `stream_type` gains **`'delivery'`**. Stream ids: `order_id` for `DeliveryDetailsSet`, `DeliveryAddressSet`, `DeliveryDelivered`, `DeliveryCameBack`; `trip_id` for `TripDispatched`; `settlement_id` for `RiderSettled`, `RiderShortBooked`; `alert_id` for `BlacklistedCodApproved`, `BlacklistedCodUsed`, `RiderShortApproved` (run 1 D-m6). Zod enum only. |
| **A-1** | 01a | Snapshot key `delivery` (optional, R29 additive) in `@pos/events` config schema (run 1 D-M15): branch settings `enabled` (false), `default_charge_minor` (0), `short_threshold_major` (100), `float_max_major` (100 000), `float_chips_major` ([500, 1 000]), `max_orders_per_trip` (10) — defaults in **major units × 10^exponent** as 05 does (run 1 D-m1); `delivery_areas` (`area_id`, `branch_id`, `name` ≤ 60, `travel_ms` 0–7 200 000, `min_order_minor` nullable, `is_active`, `sort`); `delivery_charge_rules` (`rule_id`, `branch_id`, `position`, `area_id` nullable, `min_amount_minor`, `max_amount_minor`, `charge_minor`; CHECK min < max). **System menu item** `menu_items.system_role TEXT NULL CHECK (system_role IN ('delivery_charge'))` — one per tenant, created when delivery is first enabled, hidden from menus, no route, `is_ready_item` true, owner picks its tax class and name. Owner app pages: Delivery settings, Areas, Charge rules. Cloud migration + `config_audit` entities. New-branch default `service_charge_bp.delivery = 0`. |
| **B-1** | 01b | Permissions (run 1 D-M14): `dispatch-delivery` — group `orders`, scope `branch`, allowed-only **yes**, listed-only no, money no; `deliver-orders` — group `orders`, scope `branch`, allowed-only **yes**, listed-only no, money no (a rider "holds" it to be picked); `settle-rider-cash` — group `bills`, scope `branch`, allowed-only **yes**, listed-only no, money no (as `take-payment`). `DEFAULT_KEYS` gains **`rider`** (default role "Rider": `deliver-orders` only; a PIN like everyone, never used in the pilot, owner Q1). Defaults: owner, manager all three; cashier `dispatch-delivery`, `settle-rider-cash`; others none. Cloud backfill (04 `0013` / `0022` pattern) incl. the Rider role and a `tenants.directory_version` bump. |
| **D-1** | 01d | Kinds `blacklisted_cod` and `rider_short` (§6.2): `values_schema`, dedupe keys (`blacklisted_cod:<customer_id>:<requester>`, `rider_short:<rider>:<hash of order/trip sets>`), expiry at day close, `beneficiary_staff_id` = the rider for `rider_short` (R-Q5, 01d DN-8). `AlertRaised` v10 is **13 row D-1** (one bump; `blacklist-customer` as answer right). |
| **Q-1** | 02b | §3.1 row `delivery` (token `D`-sequence, `table_key 'delivery:' + order_id`, **`bill_key 'delivery:' + order_id`**, no lock, fields §6.1 #1); `SubmitOrder` accepts delivery behind the build gate (§3.3); `applyPlaced` keeps it (`projection.ts:217`); token index `(business_date, order_type, token)`; `pickup_at_ms` allowed for delivery (§3.3 step 10); `adds_to_order_id` for a WAITING delivery root (§3.3); the **charge line** (CH-1: price override only for `system_role: 'delivery_charge'`, excluded from `ProposedOrder`); new event **`LinePriceSet`** (CH-2); export **`markServedDrafts(tx, order_ids, actor)`** (R-5); estimated-served tick skips delivery; open-orders shows delivery while §3.2 open. **Order-type inventory** (run 1 D-M2), each file with its decision: `orders/open-order-bill.ts:40-42` include; `orders/queries/open-orders.ts:218,227` include; `orders/commands/request-unpaid-handover.ts` exclude; `packages/events/src/ws.ts:119` include in the order frames; `orders/commands/submit-order.ts:84-85` additions (above). Queued delivery submit refused on replay: kept in the device queue log as **Not sent** with its code (§8; run 1 D-M12). Bound: +1 (blacklist) +1 (saved address) +2 (`save_address`) +1 (permit) +1 (token) over takeaway, + 13's +3 / +4. |
| **K-1** | 03b | Point routing live for `delivery` (`kds.ts:78`); `ROUTING_WARN_ORDER_TYPES` gains delivery (`kds.ts:78-79`, run 1 D-m9); Pass shows `D12` + area; the **Ready alert** for a delivery order goes to `dispatch-delivery` holders on devices with the Delivery screen, **no walk-to escalation**, closed by the served-at-dispatch drafts (`kds/commands/ready.ts:71`, `kds/kinds.ts:22`); `kds/bag-ready.ts:143` excludes delivery (no bag hand-over at a counter). |
| **P-1** | 03c | Kitchen ticket bar `DELIVERY D12` + area line; the `kitchen-delivery.{58,80}` golden **drops** "Rider … out by …" (the rider is unknown at kitchen time; run 1 D-m8); new docs **rider slip** (R-6) and **settlement slip** (S-4); printed on the calling device's printer, else the desk printer. |
| **S-1** | 05a | Screen type **`delivery`** (tab "Delivery" / localised); the desk rail segment **Riders** shown only when `delivery.enabled`. |
| **C-1** | 13 | V-1 extension (run 1 D-m13): the **rider slip** prints full address and phone for the order's rider, whatever the dispatcher's contact scope; the rider app's `my-trips` shows full contact of **the rider's own open trips only** (`deliver-orders`). Justified by G1-C4 "riders see what the job needs". |
| **AU-1** | 04 | `AUDIT_ACTIONS` gains `delivery_came_back`, `rider_settled`, `rider_short_booked`, `delivery_charge_set` (manager re-price) — ids and amounts only. |
| **H-1** | 00 HPA | Nothing new beyond 13 H-1; 12's free text uses `hashOmit` per command (§6.1). |
| **BL-1** | 05 | `computeBill`'s discount base excludes lines whose item has `system_role: 'delivery_charge'` (CH-3); receipt and Z show the charge line by its item name. No `ChargeApplied` change. |
| **BL-2** | 05 | `PaymentAdded` additive `collected_by_staff_id?` (R29). |
| **BL-3** | 05 | `ReturnFromInvoice` gains an optional per-line `disposition` (`waste` \| `to_stock`, default `waste`) with 04's stock effects, and reason `delivery_came_back` (D-5). |
| **BL-4** | 05 | `SettleRider` (§3.8) in 05's billing commands (placement per the cash-desk lead); shift fold: `TripDispatched` −float on the float's shift, `RiderSettled` +(Σ float − short + extra) on the settling shift; `RiderShortBooked` into the advances-owed view (no cash, not in the cap; repaid by the advance settle); `rider_short` kind; Z sections "Riders" (settled, short, extra, floats out) and "Delivery open"; `rider-cash` reads. |
| **BL-5** | 05 | `fiscalize_by_order_type.delivery` default **true** for new docs (`packages/events/src/admin/billing.ts:395`). |
| **BL-6** | 05 | `CarryOverOrders` accepts delivery orders; **order-type inventory** of billing code (run 1 D-M2): `billing/commands/ensure-bill.ts:23,373` include (`bill_key`); `billing/lanes/open-order-bill.ts:93` include; `billing/unsent.ts:8` delivery stays "paid-first" (the kitchen gets every line at submit; no unsent-items block); desk queue, check bill, receipt, Z include. |

---

## §5. Data model and migrations

Hub migration `NNNN_delivery.sql` (projections, rebuildable from `delivery` + the 02b / 05 events it folds):

```sql
CREATE TABLE delivery_orders (
  order_id          TEXT PRIMARY KEY,
  customer_id       TEXT NOT NULL,
  address_id        TEXT,
  area_id           TEXT NOT NULL,
  area_name         TEXT NOT NULL,
  address_text      TEXT NOT NULL,
  landmark          TEXT,
  note_id           TEXT,                  -- delivery_texts
  pay_plan          TEXT NOT NULL CHECK (pay_plan IN ('cod','prepaid')),
  charge_line_id    TEXT NOT NULL,         -- the order_item_id of the charge line (CH-1)
  promised_at       INTEGER NOT NULL,
  state             TEXT NOT NULL CHECK (state IN ('waiting','out','delivered','came_back','settled','cancelled')),
  trip_id           TEXT,
  rider_staff_id    TEXT,
  dispatched_at     INTEGER,
  delivered_at      INTEGER,
  came_back_at      INTEGER,
  came_back_reason  TEXT,
  settlement_id     TEXT,
  business_date     TEXT NOT NULL
);
CREATE INDEX delivery_orders_open  ON delivery_orders (state, promised_at) WHERE state NOT IN ('settled','cancelled');  -- board
CREATE INDEX delivery_orders_rider ON delivery_orders (rider_staff_id, state) WHERE rider_staff_id IS NOT NULL;         -- rider-cash, settle

CREATE TABLE delivery_trips (
  trip_id             TEXT PRIMARY KEY,
  rider_staff_id      TEXT NOT NULL,
  dispatched_by       TEXT NOT NULL,
  dispatched_at       INTEGER NOT NULL,
  float_minor         INTEGER NOT NULL DEFAULT 0 CHECK (float_minor >= 0),
  float_shift_id      TEXT,
  float_settlement_id TEXT,
  order_count         INTEGER NOT NULL
);
CREATE INDEX delivery_trips_rider ON delivery_trips (rider_staff_id, dispatched_at DESC);
CREATE INDEX delivery_trips_float_open ON delivery_trips (rider_staff_id)
  WHERE float_minor > 0 AND float_settlement_id IS NULL;                                                               -- rider-cash, Z (run 1 D-m2)

CREATE TABLE rider_settlements (
  settlement_id     TEXT PRIMARY KEY,
  rider_staff_id    TEXT NOT NULL,
  settled_by        TEXT NOT NULL,
  shift_id          TEXT NOT NULL,
  at                INTEGER NOT NULL,
  should_minor      INTEGER NOT NULL,
  given_minor       INTEGER NOT NULL,
  short_minor       INTEGER NOT NULL DEFAULT 0 CHECK (short_minor >= 0),
  extra_minor       INTEGER NOT NULL DEFAULT 0 CHECK (extra_minor >= 0),
  short_reason      TEXT,
  approval_alert_id TEXT UNIQUE,            -- one use of a rider_short permit
  booked_as_owed    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX rider_settlements_rider ON rider_settlements (rider_staff_id, at DESC);

CREATE TABLE delivery_permits (               -- one-use approvals (run 1 D-m6)
  alert_id      TEXT PRIMARY KEY,
  kind          TEXT NOT NULL CHECK (kind IN ('blacklisted_cod','rider_short')),
  subject_id    TEXT NOT NULL,                -- customer_id or rider_staff_id
  requester_id  TEXT NOT NULL,
  business_date TEXT NOT NULL,
  values_json   TEXT NOT NULL,                -- the approved sets / amounts (rider_short)
  used_at       INTEGER,
  used_by       TEXT                          -- order_id or settlement_id
);

CREATE TABLE delivery_texts (                 -- hub-only free text (05 bill_texts pattern; D-7)
  text_id TEXT PRIMARY KEY,
  text    TEXT NOT NULL
);
```

---

## §6. Commands, events, queries

### 6.1 Commands

Common: staff session, `sessionKind: 'device'`, `countsAsActivity: true`; F §6.3 rule 4; retransmit → identical (D32). #1 queueable as `SubmitOrder` today. #3, #4 queueable **only** with a rider session (L). Client-made ids (`trip_id`, `settlement_id`) reused under a new `command_id` → `409 TRIP_ALREADY_EXISTS` / `409 SETTLEMENT_ALREADY_EXISTS` (run 1 D-m15). Booleans `save_address`, `blacklist`, `book_as_owed` follow the existing payload-flag pattern (as 13 §6.1; run 1 D-n2).

| # | Command | Permission | Payload | `hashOmit` | Preconditions → errors | Events | Result | Statements |
|---|---|---|---|---|---|---|---|---|
| 1 | `SubmitOrder` (delivery; 02b row Q-1) | `take-order` | 02b's + `phone`, `customer_name?`, `delivery: { pay_plan, area_id, address_id? \| { address_text, landmark?, label? }, save_address?, note?: ≤ 200, deliver_at_ms?, cod_override_alert_id? }` | `customer_name`, `delivery.address_text`, `delivery.landmark`, `delivery.note` | §3.3: `DELIVERY_DISABLED` 409, `VALIDATION_FAILED` 400, `DELIVERY_AREA_INVALID` 422, `CUSTOMER_ADDRESS_NOT_FOUND` 404, `DELIVERY_PREPAID_ONLY` 409, `PICKUP_TIME_INVALID` 422 (02b R4) | 02b's (incl. the charge line) + 13's + `DeliveryDetailsSet { order_id, customer_id, address_id, area_id, area_name, has_address, has_landmark, has_note, pay_plan, charge_line_id, promised_at }` (+ `BlacklistedCodUsed`) | 02b's + `{ delivery: { token: 'D12', charge_minor, promised_at } }` | takeaway's + Q-1 bound |
| 2 | `DispatchTrip` | `dispatch-delivery` | `{ trip_id: ulid, rider_staff_id, order_ids: string[1..max], float_minor?: int 0..float_max }` | — | rider not a `deliver-orders` holder → `422 RIDER_INVALID`; R-2 → `409 DELIVERY_NOT_DISPATCHABLE`; float without shift → `409 SHIFT_NOT_OPEN`; too many / over max → `400` | `TripDispatched { trip_id, rider_staff_id, order_ids, float_minor, float_shift_id }` + 02b `markServedDrafts` + 13 `CustomerAddressUsed` per saved address | `{ trip_id, printed }` | 3 reads + 1 per order (≤ 10) + served drafts + fold |
| 3 | `MarkDeliveryDelivered` | `dispatch-delivery` (L: the trip's rider) | `{ order_id, trip_id }` | — | trip not current → `409 DELIVERY_STATE_CHANGED`; already DELIVERED / SETTLED on this trip → `{ changed: false }`; CAME_BACK → `409 DELIVERY_STATE_CHANGED`; else not OUT → `409 DELIVERY_NOT_OUT` | `DeliveryDelivered { order_id, trip_id, delivered_at }` | `{ changed, state }` | 1 read + fold 1 |
| 4 | `MarkDeliveryCameBack` | `dispatch-delivery` (L: the trip's rider) | `{ order_id, trip_id, reason, note?: ≤ 200, blacklist?: boolean }` | `note` | D-2 trip check; note rules D-3 → 400; `blacklist` without `blacklist-customer` on a listed device → `403`, nothing written; not OUT → `409 DELIVERY_NOT_OUT` | `DeliveryCameBack { order_id, trip_id, reason, has_note, came_back_at }` (+ 13 `blacklistDrafts`) | `{ changed: true }` | 1 read (+ 2) + fold 1 (+ 2); audit |
| 5 | `SetDeliveryAddress` | `take-order` | `{ order_id, area_id, address_id? \| { address_text, landmark? } }` | `address_text`, `landmark` | not WAITING → `409 DELIVERY_NOT_EDITABLE`; area invalid 422; the charge re-run (CR-4) when the bill has no payment, else kept | `DeliveryAddressSet { order_id, area_id, area_name, address_id, has_address, has_landmark, promised_at }` (+ `LinePriceSet { reason: 'delivery_area' }` when the charge changed) | `{ changed, charge_minor }` | 3 reads + fold 1–2 |
| 6 | `SetDeliveryCharge` | `remove-service-charge` (the existing "charges" right; managers) | `{ order_id, amount_minor: int ≥ 0, reason: string(1–100) }` | `reason` | order not delivery → 422 `DELIVERY_NOT_DELIVERY`; bill has a payment → `409 DELIVERY_CHARGE_LOCKED`; same → `{ changed: false }` | 02b `LinePriceSet { reason: 'manager' }` | `{ changed }` | 2 reads + fold 1; audit |
| 7 | `RequestBlacklistedCod` | `take-order` | `{ customer_id }` | — | not blacklisted → `{ needed: false }`; an open request for this pair → `409 DELIVERY_PERMIT_PENDING { alert_id }` | 01d `AlertRaised` (kind `blacklisted_cod`) | `{ pending: { alert_id, sent_to } }` | 01d raise |
| 8 | `SettleRider` (05 row BL-4) | `settle-rider-cash` | §3.8 S-1 | `short_reason` | S-2, S-5, S-9: `DELIVERY_NOT_SETTLEABLE` 409, `TRIP_FLOAT_NOT_OPEN` 409, `SHIFT_NOT_OPEN` 409, `RIDER_SHORT_APPROVAL_STALE` 409, `DELIVERY_SETTLE_PENDING` 409 (an open `rider_short` for any of these orders), short > 0 without reason → 400 | per order (OUT ones: `DeliveryDelivered`) + 05 payment + close; `RiderSettled { settlement_id, rider_staff_id, order_ids, trip_ids, should_minor, given_minor, short_minor, extra_minor, has_reason, approval_alert_id }` (+ `RiderShortBooked`) | `{ settlement_id, short_minor, extra_minor }` or `{ pending }` | ≤ 397 (S-9) |

**Fold statements:** `DeliveryDetailsSet` 1 (+1 note), `DeliveryAddressSet` 1, `TripDispatched` 1 + 1 per order, `DeliveryDelivered` 1, `DeliveryCameBack` 1 (+1 note), `RiderSettled` 3 (settlement, orders, trips), `RiderShortBooked` 1, permits 1. The projection also folds 02b `OrderCancelled` and 05 `InvoiceCredited` (whole order) to CANCELLED, and 05 bill closes to SETTLED (S-8).

### 6.2 Approvals (01d kinds; 01d row D-1)

| Kind | Raised by | Answerers | `values` / `details` | Approve | Reject / expiry |
|---|---|---|---|---|---|
| `blacklisted_cod` | #7 | `blacklist-customer` holders on listed devices (13 B-5, B-6) | values `{ customer_id, requester_id }`; details: masked name, open entries, newest dates and reasons | `BlacklistedCodApproved { alert_id, customer_id, requester_id }` → `delivery_permits`; the requester's next delivery submit for this customer with `cod_override_alert_id` → `BlacklistedCodUsed { alert_id, order_id }` (one use, this requester, this business day) | stays prepaid-only; the permit expires at day close |
| `rider_short` | #8 above the threshold | `close-shift-for-others` holders (05's cash approvers; OQ-9), never the rider (`beneficiary_staff_id`) or the requester (R-Q5) | values `{ rider_staff_id, order_ids, trip_ids, given_minor, should_minor, short_minor, short_reason, book_as_owed }`; details: rider name, counts, should / gave / short, reason | `RiderShortApproved { alert_id }` (drafts only; **no settle in the answer**) → `delivery_permits` | nothing settled; the cashier re-counts |

### 6.3 Queries

| # | Query | Permission | Statements | Response `data` |
|---|---|---|---|---|
| Q1 | `delivery-board` | `take-order` or `dispatch-delivery` | **4**: open `delivery_orders` ⨝ `orders` (token, placed_at); kitchen progress batch (03b `readyAtOf`); `keyBalances` batch for `due_minor` (run 1 D-m3); riders = `deliver-orders` holders from the directory (0) + their open trips (1) | `{ orders: [{ order_id, token, state, area_name, pay_plan, paid, due_minor, promised_at, late, ready: { n, m }, rider?, trip_id?, came_back_reason? }], riders: [{ staff_id, name, out_orders, cash_to_bring_minor }] }` — riders with open trips first, then the rest of the Rider-role holders. **No address or phone.** |
| Q2 | `rider-cash` | `settle-rider-cash` | **3**: the rider's OUT / DELIVERED orders of **both** plans + `area_name` (run 1 D-m10); `keyBalances` batch; open floats | `{ riders: [{ staff_id, name, orders: [{ order_id, token, state, area_name, paid, due_minor, delivered_at }], came_back: [{ order_id, token }], floats: [{ trip_id, float_minor, dispatched_at }], should_bring_minor, out_now }] }` — never the address text |
| Q3 | `my-trips` (L) | `deliver-orders`, own trips | **2** | the rider's open trips with full address, landmark, phone, name, items, due or PAID, promised time (13 row C-1) |

Audiences: 12 adds `TripDispatched`, `DeliveryDelivered`, `DeliveryCameBack`, `RiderSettled` to the staff-socket + cashier-kiosk audience (ids and states only); `DeliveryDetailsSet`, `DeliveryAddressSet` are **not** broadcast.

### 6.4 Rider app contract (L)

| Item | Rule |
|---|---|
| App | Separate APK `apps/rider` (Capacitor shell like 05b, own package id), released through 00's `app_releases`. |
| Pairing / session | 05a pairing `device_type: 'rider'`, listed to one rider; the rider's PIN (owner Q1). |
| Offline | `my-trips` stored on the phone at dispatch on Wi-Fi; #3, #4 and `RecordDoorPayment { order_id, trip_id, kind: 'card' \| 'qr', reference }` queued with `X-Queued-At`; sent in order on return. |
| Conflicts | D-2 / §3.11 → "The desk marked this order {state}". |
| Privacy | the stored trip is wiped when every order of it is settled or came back, and on sign-out. |
| Door payments | at settle those orders count 0 in should-bring; 05 adds the payment with the reference (`verify_state: 'unverified'` for QR). |

---

## §7. Cross-cutting

| Item | Rule | Prevents |
|---|---|---|
| `hashOmit` + hub-only texts | §6.1 column; `delivery_texts`; events carry `has_*` | addresses and notes in hashes and the replicated log (run 1 D-M15) |
| Audience without contact | §6.3 | contact on every socket |
| Build gate | `DELIVERY_BILLING_READY` | money without the charge in interim builds |
| Fixed / bounded statements | §6.1, S-9; pinned by `statementCounter` | N+1 on the board; unbounded settle |
| Printing never blocks | slips after commit | a dead printer stopping dispatch or settle |
| Pure charge function | CR-6 | preview ≠ charged |
| Currency-neutral defaults | major units × 10^exponent | wrong thresholds for 0- / 3-decimal currencies |
| Not built (YAGNI) | maps, live tracking, auto-assign, rider limits, SMS | — |

---

## §8. Client contract

| Screen | Build | Behaviour |
|---|---|---|
| **Delivery tab — New order** | P | Phone → 13 chip (blacklist red: "Prepaid only · Ask manager" → #7); saved address picker or New (+ "Save for next time"); area (searchable, travel minutes); landmark, note; COD / Prepaid; deliver at (door time). **Charge preview** (CR-6) and "Min order {amount} for {area}" warning. The 02b-TK menu / cart. Send → `D12`, promised time; Prepaid → "Take payment" opens the desk pay panel. **Queued and refused on replay** → a red **Not sent** card on the board with the customer's phone ("Call the customer"), Edit and Re-send (02b row Q-1). |
| **Delivery tab — Board** | P | Columns **Cooking · Ready · Out · Came back**; late in red; riders strip; select Ready cards → **Send with rider** (rider list, float with chips from `float_chips_major`) → slips print. Out card: **Delivered** / **Came back** (reason chips, note, Blacklist only for `blacklist-customer` on a listed device). Came back card: **Send again** / **Cancel** (unpaid → 04 void request; paid → 05 return wizard with disposition). WAITING card: **Cancel** (stage-1 or 04 void, run 1 D-m14), **Change address**. |
| **Desk rail Riders** (RiderSettle frame) | P (after the gate) | Q2: rider → orders (COD due / PAID / came back) and floats, unpaid and floats ticked; OUT orders ticked too and marked "will be marked delivered" (owner Q8); **Rider gave** → Short / Extra live; reason chips; above threshold → "Needs a manager" → pending; on approval **Settle** again (same ticks, same amount). |
| **Day close** | P | 05's unbilled list shows delivery rows with D-token and rider; **Carry over** (05); warnings for paid orders still out and floats not back. |
| Rider app | L | §6.4 |

Strings `delivery.*`, `rider.*` in every tenant language (D12; desk `strings-table.md` has `rider.*`); errors `errors.<code>`.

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
| `DELIVERY_NOT_DELIVERY` | 422 | `{ order_id }` |
| `DELIVERY_CHARGE_LOCKED` | 409 | `{ order_id }` |
| `DELIVERY_PERMIT_PENDING` | 409 | `{ alert_id }` |
| `DELIVERY_NOT_SETTLEABLE` | 409 | `{ order_id, state }` |
| `TRIP_FLOAT_NOT_OPEN` | 409 | `{ trip_id }` |
| `DELIVERY_SETTLE_PENDING` | 409 | `{ alert_id }` |
| `RIDER_SHORT_APPROVAL_STALE` | 409 | `{ should_minor, short_minor }` |
| `TRIP_ALREADY_EXISTS` | 409 | `{ trip_id }` |
| `SETTLEMENT_ALREADY_EXISTS` | 409 | `{ settlement_id }` |

Reused: `SHIFT_NOT_OPEN`, `PICKUP_TIME_INVALID`, `CUSTOMER_ADDRESS_NOT_FOUND`, `VALIDATION_FAILED`, `PERMISSION_DENIED`.

---

## §10. Tests

Hub integration `apps/hub/test/delivery/*.int.test.ts`. **Test 40** runs the D32 retransmit check over commands 1–8.

| # | Test |
|---|---|
| 1 | Gate off → `409 DELIVERY_DISABLED` even with the setting on; gate + setting on → order placed, `orders` row kept, tokens `D1`, `D2`; takeaway tokens unaffected |
| 2 | Charge rules CR-5: DHA 2 000 → 150; Gulberg 1 200 → 100; Gulberg 1 500 → 0; no rule → default; the charge line exists (price 0 included), is not on the kitchen ticket or the Pass, not an engine line |
| 3 | An addition while WAITING shares `bill_key` and D-token, adds no charge line, does not re-run the charge; an addition when OUT → `409 DELIVERY_NOT_EDITABLE` |
| 4 | Saved address copied; a later 13 edit leaves the order's copy |
| 5 | Inactive / other branch area → `422 DELIVERY_AREA_INVALID`; address both / neither → `400` |
| 6 | Blacklisted + COD → `409 DELIVERY_PREPAID_ONLY`; prepaid → placed |
| 7 | `promised_at` = `promise_ms` (with delivery padding) + travel; `deliver_at_ms` → `pickup_at_ms = door − travel`, 02b R4 bounds applied → `422 PICKUP_TIME_INVALID` when too early |
| 8 | `DispatchTrip` with a not-Ready line → `not_ready`, nothing written |
| 9 | Prepaid unpaid → `not_paid`; COD paid at the desk while WAITING → dispatched, slip PAID, SETTLED at Delivered (D-M10) |
| 10 | Two dispatches of one order → `already_out` |
| 11 | Float > 0 without the caller's shift → `SHIFT_NOT_OPEN`; with → shift expected cash −float |
| 12 | Rider without `deliver-orders` → `422 RIDER_INVALID`; a Rider-role person with a PIN is pickable |
| 13 | Dispatch marks every live line served (`source: 'tap'`), Pass card cleared, Ready alert closed |
| 14 | Delivered twice (same trip) → `{ changed: false }`; came back then delivered → `DELIVERY_STATE_CHANGED`; not OUT → `DELIVERY_NOT_OUT` |
| 15 | A late tap with the old `trip_id` after a re-send → `DELIVERY_STATE_CHANGED`; `X-Queued-At` becomes `delivered_at` |
| 16 | Came back `blacklist: true` without `blacklist-customer` → 403, nothing written; `customer_cancelled` + blacklist without note → 400; `refused` + blacklist → 13 entry `refused` |
| 17 | Came back → re-sent with another rider → OUT on the new trip |
| 18 | Unpaid came-back cancel through 04 voids → `OrderCancelled`, bill closed empty, state CANCELLED (G1-10) |
| 19 | Paid came-back cancel: `ReturnFromInvoice` all + `RecordReturnRefund` cash + disposition → charge refunded too, state CANCELLED (G1-10, owner Q7) |
| 20 | `SetDeliveryAddress` on OUT → `DELIVERY_NOT_EDITABLE`; WAITING, unpaid, new area → charge line re-priced, promise re-stored; with a payment → charge kept |
| 21 | `SetDeliveryCharge` with a payment → `DELIVERY_CHARGE_LOCKED`; without → re-priced, audited; a whole-bill discount leaves the charge line undiscounted |
| 22 | Rider slip per order; printer offline → dispatch commits |
| 23 | Projection reset + replay → identical `delivery_*` tables |
| 24 | `blacklisted_cod`: request → approve → COD submit with the id placed, `BlacklistedCodUsed`; second use → 409; another requester → 409; next business day → 409; open request again → `DELIVERY_PERMIT_PENDING` |
| 25 | **Settle exact:** 3 unpaid orders + 1 float, given = should → bills closed paid (`collected_by` = rider), float back, **drawer expected delta = given** |
| 26 | **Settle short Rs 60:** without reason → 400; with → `short_minor` 60, **drawer delta = given** |
| 27 | **Settle extra Rs 50** → `extra_minor` 50, **drawer delta = given** |
| 28 | Short Rs 400 → `{ pending }`, nothing settled; approve → `RiderShortApproved`; re-send with the id → settled; `book_as_owed` → `RiderShortBooked`, advances-owed lists it, **no drawer movement**; the rider and the requester cannot answer |
| 29 | Re-send with the permit after an order changed / a different given → `RIDER_SHORT_APPROVAL_STALE`; second use → 409; another settle touching a pending order → `DELIVERY_SETTLE_PENDING` |
| 30 | Settle including an OUT order → marked Delivered then settled in one transaction (owner Q8) |
| 31 | COD bill closed at the desk after Delivered → SETTLED; then in a settle → `DELIVERY_NOT_SETTLEABLE`; a float already back → `TRIP_FLOAT_NOT_OPEN` |
| 32 | Settle bounds: 31 orders → 400; statements ≤ 4 + n × 13 + 3 pinned for n = 3 |
| 33 | Day close with an unbilled delivery order → 05's `unbilled_orders` refusal lists it; `CarryOverOrders` with it → close passes; a paid OUT order and an open float → close passes, Z "Delivery open" lists them |
| 34 | `delivery-board` 4 statements with 150 open orders; no address / phone in the body |
| 35 | `rider-cash`: should = Σ due + Σ float; both plans listed with `area_name`; came-back listed, not counted |
| 36 | broadcast audit: no delivery frame carries an address, phone or note |
| 37 | client ids reused → `TRIP_ALREADY_EXISTS` / `SETTLEMENT_ALREADY_EXISTS` |
| 38 | WAITING cancel: nothing cooked → stage-1 remove; cooked → 04 void; state CANCELLED |
| 39 | Queued delivery submit refused on replay (`DELIVERY_PREPAID_ONLY`) stays in the queue log as Not sent with its code (client e2e `12-not-sent`) |
| 40 | Retransmit of commands 1–8 with the same `command_id` → identical, no new events |
| E1 | e2e `12-delivery` (kiosk, en + ur): phone order → kitchen Ready → send with rider → delivered → settle (G1-12) |

**Acceptance:** G1-1 (8–17); G1-2 (5); G1-3 COD + prepaid (6, 9, 25), door payments L (§6.4); G1-4 – G1-6 rider app L; G1-7 (8–12); G1-8 (25, 30, 35); G1-9 (26, 28, 29); G1-10 came back + cancel + blacklist (16–19); G1-11 (6, 24); G1-12 (E1); G1-13 / G1-14 (2, 20, 21); G1-15 (7, 20); G1-16 (33); G1-19 (11, 25); G1-20 pilot cut (1 gate, §1); owner Q1 (12), Q2 (28), Q3 (25), Q4 (33), Q5 (2, 21), Q6 (20), Q7 (19), Q8 (30); stories AC3 same queue (1, engine untouched).

---

## §11. Build order (TDD, one task per commit; tasks 9–11 **after the build gate**; 13 Customers tasks 1–8 first)

1. Rows F-1, B-1 (Rider role, permissions, backfill), D-1 kinds' schemas, §9 codes — `packages/events/src/envelope.ts`, `packages/domain/src/{permissions,errors,audit}.ts`.
2. 01a A-1: cloud migration (areas, rules, settings, `system_role`), routes, snapshot, owner pages.
3. `deliveryCharge` + unit tests — `packages/domain/src/delivery-charge.ts`.
4. Event schemas + fixtures — `packages/events/src/events/delivery/*.v1.ts`; 02b `LinePriceSet`.
5. Hub migration `NNNN_delivery.sql` + projection (test 23).
6. 02b Q-1: delivery `SubmitOrder` path behind `DELIVERY_BILLING_READY = false`, charge line, token, additions, `markServedDrafts` (tests 1–7) — **Cross**.
7. Commands #2–#5, #7 + permits + audit (tests 8–17, 20, 22, 24, 37, 38); 03c P-1 slips; 03b K-1.
8. Queries Q1, `deliveryStateOf`, audiences (tests 34, 36).
9. **After the gate:** 05 BL-1, BL-2, BL-3, BL-5, BL-6 (tests 18, 19, 21, 33).
10. **After the gate:** 05 BL-4 `SettleRider`, `rider_short`, shift folds, receivable, Q2, Z (tests 25–32, 35); **flip `DELIVERY_BILLING_READY`**.
11. Client: 05a S-1, Delivery tab, desk Riders (after the design hand-off for the Delivery tab; RiderSettle is drawn); e2e E1, test 39.
12. **L:** rider app, Q3, `RecordDoorPayment`.

---

## §12. Done, decisions, deferred, fix map

### 12.1 Definition of Done

Every §10 test exists once with its number and passes in the gate and `lane-e2e`; statement counts pinned; fixtures; §4.5 rows applied with "⚠️ Changed by 12" markers; strings; PRA check of §3.10 answered; owner dry run at Lake City: 10 phone orders, 3 trips, one came back (unpaid cancel), one paid came back (refund), one short above the threshold, settle, carry-over at day close.

### 12.1a Endpoint checklist

| Endpoint | Kind | Permission | Tests |
|---|---|---|---|
| `submit-order` (delivery) | command (02b) | `take-order` | 1–7, 24, 39, 40 |
| `dispatch-trip` | command | `dispatch-delivery` | 8–13, 17, 22, 37, 40 |
| `mark-delivery-delivered` | command | `dispatch-delivery` (L: rider) | 14, 15, 40 |
| `mark-delivery-came-back` | command | `dispatch-delivery` (L: rider) | 14–17, 40 |
| `set-delivery-address` | command | `take-order` | 20, 40 |
| `set-delivery-charge` | command | `remove-service-charge` | 21, 40 |
| `request-blacklisted-cod` | command | `take-order` | 24, 40 |
| `settle-rider` | command (05 row) | `settle-rider-cash` | 25–32, 37, 40 |
| `delivery-board` | query | `take-order` / `dispatch-delivery` | 34, 36 |
| `rider-cash` | query | `settle-rider-cash` | 35 |
| `my-trips`, `record-door-payment` | L | `deliver-orders` | L |

### 12.2 Decisions (owner)

| # | Question | Decision |
|---|---|---|
| OQ-1 | Charge-rule amount | the `lineTotalMinor` sum of live lines at submit, excl. the charge line (CR-3) |
| OQ-2 | Charge re-run on later items | no; re-run only on an area change while unpaid (owner Q6) |
| OQ-3 | Dispatch rule | every live line Ready |
| OQ-4 | Orders per trip | 10, setting |
| OQ-5 | Short threshold | 100 major units, setting |
| OQ-6 | Rider PIN | a PIN they never use in the pilot (owner Q1 supersedes "no PIN") |
| OQ-7 | Float from the caller's shift | yes |
| OQ-8 | COD paid at the desk | settles a DELIVERED order; before dispatch the order travels as paid |
| OQ-9 | `rider_short` answerers | `close-shift-for-others` holders, rider as beneficiary |
| OQ-10 | Carried rows keep their date | yes |
| Q2 (run 1) | Short as owed | receivable, no drawer movement |
| Q3 (run 1) | COD invoice | at settle (pilot); PRA check (§3.10) |
| Q4 (run 1) | Day-close force | 05 `CarryOverOrders` |
| Q5 (run 1) | Delivery charge | a system menu line |
| Q7 (run 1) | Paid came-back | full refund incl. the charge |
| Q8 (run 1) | Settle OUT orders | yes, marked Delivered in the same settle |

New for run 2 (Rec): **OQ-11** if PRA refuses invoice-at-settle → close at dispatch against a "Rider to collect" mode (Rec: only if PRA says so). **OQ-12** `SetDeliveryCharge` under `remove-service-charge` (Rec yes: the existing managers' "charges" right). **OQ-13** always one charge line per delivery root, price ≥ 0 (Rec yes: makes re-pricing one event). **OQ-14** paid orders still out and floats not back don't block day close (Rec yes: money already accounted).

### 12.3 Deferred until needed

Rider app, `my-trips`, door card / QR (L); live tracking, maps, distance pricing (06); aggregators, partner fleets, online ordering; time / day / tag charge rules; delivery menu prices; status page / SMS; promised vs delivered and per-rider reports (07).

### 12.4 Fix map — hostile run 1 (`docs/reviews/12_v0.2_hostile_run1.md`)

| Finding | Fixed in |
|---|---|
| D-B1 drawer double count | §3.8 S-4 identity, row BL-4, tests 25–27 |
| D-B2 owed debits again | S-6 receivable, row BL-4, test 28 (owner Q2) |
| D-B3 no-PIN riders | R-1 PIN, row B-1 `rider`, test 12 (owner Q1) |
| D-B4 no force | §3.9 via 05 guard + `CarryOverOrders`, row BL-6, test 33 (owner Q4) |
| D-B5 paid cancel | §3.7 D-5, row BL-3, test 19 (owner Q7) |
| D-M1 BL-1 scope | charge as a system line (§3.4 CH-1 – CH-4), rows A-1, Q-1, BL-1 (owner Q5) |
| D-M2 hard-codes, `bill_key` | rows Q-1, K-1, BL-6 inventories; `bill_key` |
| D-M3 build gate | header gate, `DELIVERY_BILLING_READY`, §11, test 1 |
| D-M4 settle inside the answer | S-5 permit + re-send, §6.2, tests 28, 29 |
| D-M5 bounds | S-9, §6.1 counts, test 32 |
| D-M6 promise, dead event, door time | §3.5, §3.3 step 10, test 7; `DeliveryPromiseSet` dropped |
| D-M7 13 exports | §3.3 step 5, §4.1; 13 v0.3 §4.2 |
| D-M8 reason map | §3.7 D-3, test 16 |
| D-M9 AlertRaised v10, 01d row | row D-1 (+ 13 row D-1) |
| D-M10 state contradiction | §3.2 one rule, S-8, tests 9, 31 |
| D-M11 late taps | D-2 `trip_id`, test 15 |
| D-M12 refused queued submit | §8, row Q-1, test 39 |
| D-M13 served at dispatch | R-5, rows Q-1, K-1, test 13 |
| D-M14 permission row | row B-1 |
| D-M15 missing rows | rows D-1, C-1, AU-1, H-1, Q-1 additions, A-1 schema; `hashOmit` + `delivery_texts` |
| D-M16 tests | §10 tests 1–40, E1, acceptance table |
| D-M17 additions | §3.3 Additions, test 3 |
| D-m1 currency | A-1 major units, §8 chips |
| D-m2 float index | `delivery_trips_float_open` |
| D-m3 board count, riders | Q1 4 statements, riders defined |
| D-m4 submit bound | row Q-1 bound, token index |
| D-m5 details drift | §9 aligned; "202-style" removed |
| D-m6 stream ids, used table | row F-1, `delivery_permits` |
| D-m7 note home | D-7, `delivery_texts` |
| D-m8 golden | row P-1 |
| D-m9 routing warn | row K-1 |
| D-m10 Q2 shape | Q2 both plans + `area_name` |
| D-m11 promise on area change | #5, §3.5 |
| D-m12 caller's shift, max | R-4, #2 |
| D-m13 13 V-1 extension | row C-1 |
| D-m14 WAITING cooked cancel | §3.2, test 38 |
| D-m15 reused client ids | §6.1 common, §9, test 37 |
| D-m16 stored fiscal default | §3.10 |
| D-m17 CR-3 wording | CR-3 |
| D-m18 permit binding | §3.3 step 6, §6.2, test 24 |
| D-m19 settle OUT orders | S-2 (owner Q8), test 30 |
| D-n1 layout | sections in order |
| D-n2 naming | §3.5 uses `promise_ms`; flags noted in §6.1 |
