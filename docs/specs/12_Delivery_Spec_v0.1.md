# 12 Delivery — Module Spec

| | |
|---|---|
| Module | 12 Delivery: own-rider delivery orders — intake on a Delivery screen, delivery areas and charge rules, kitchen as takeaway, trips with a rider and a change float, delivered / came back, rider cash settlement at the desk, blacklist, day-close guard; the separate offline rider app after the pilot |
| Version | **v0.1 DRAFT (developer, 2026-12-01)**: §1–§5, §6.1 (first command batch), §9, §10 for that batch. **STOP for owner review** (backend-spec-writer). §6.2 (approvals, queries, guard), §7, §8, §11, §12 follow in v0.2 |
| Inherits | Shared Standards from **Foundation v1.18** §6 (as on `origin/module-02b-tk` @ `2eb9e677`); not redefined here |
| Depends on | Foundation v1.18; 00 HPA v1.15; 01a v2.13 (snapshot, branch settings, `registerDayCloseGuard`); 01b v1.17; 01d v1.3.16 (request kinds); **02b v1.0.37** (`SubmitOrder`, §3.1 identity, §3.11 tokens, pickup later R4, stage-1 cancel); 03a v1.2.13 (`pickup_at_ms` = rider pickup floor, D3; `target_land_time`); 03b v1.0.22 (points by order type); 03c v1.0.17 (slips, `printDocument`); 04 v1.0.9 (void dispositions); **05 v1.0.49** (bills, sticky charges B8 / G1-14, payments, shifts, Q17 fiscalize flag, petty advance DG-2 / DG-3); 05a v1.0.11 (screen types); **13 Customers v0.2** (exports §4.2) |
| Stories | `docs/stories/12-delivery-g0.md` D0–D10; `docs/stories/12-g1-decisions.md` G1-1 – G1-20; desk hand-off `origin/lane-05-desk/design:docs/design/handoff/05-desk/` (RiderSettle, J13, brief #21, GAPS G-14, slips `kitchen-delivery`) |
| Number | `12` proposed; lead to confirm. Other specs' bump numbers = next free at merge (05 v1.0.50 and 01d v1.3.17 taken) |
| Build gate | **Every 05 row (§4.5 BL-*) waits for `lane-05/desk-qa3-fix` to merge** (cash-desk lead, 2026-12-01). Spec and design only until then |
| Rigor | T2. Real races: two dispatchers sending the same ready order; a settle while the rider's order is being marked came back; a cashier closing a COD bill at the desk while the rider settles it. All on one hub writer; each command re-checks state inside `BEGIN IMMEDIATE` (§3.10) |

### Changelog

| Version | Date | Change |
|---|---|---|
| v0.1 | 2026-12-01 | First draft from the G1 decisions. Stops after the first command batch for owner review. |

---

## §1. Header

### In scope (**P** = 28 Feb 2027 pilot, **L** = right after the pilot; 12 G1-20)

- **P** Delivery on / off per branch (D0).
- **P** Delivery order intake on a **Delivery** screen type: phone (required) → customer (13), saved address or a new one, area (required), landmark, note, pay plan **COD** or **prepaid**, deliver-later time (G1-12, D1).
- **P** Delivery **areas** (name, travel minutes, minimum order) and an ordered **charge rule** list (area, order amount), per branch (G1-2, G1-13, G1-14).
- **P** No service charge on delivery by default; tax / fiscalization on by default; both per-branch settings (G1-13).
- **P** Promised time = kitchen ready + area travel; late shown (G1-15).
- **P** Kitchen as takeaway: same queue, `DELIVERY D12` ticket bar, Pass point can take only delivery (D3).
- **P** **Trips**: the dispatcher sends one or more ready orders with a rider, an optional change float (G1-7, G1-19).
- **P** Delivered / came back recorded **by the dispatcher** in the pilot (G1-20); came back → re-send or cancel (void approval) + optional blacklist (G1-10).
- **P** Blacklisted customer → warning + prepaid only, manager override (G1-11).
- **P** **Rider settlement** at the cash desk: any time, any subset; short / extra; short above threshold → manager, optional "book as money owed" (G1-8, G1-9).
- **P** Day close blocked while orders are out or cash is unsettled; manager force carries them over (G1-16).
- **L** The **rider app** (separate APK), offline queue, sync on return to Wi-Fi (G1-4 – G1-6).
- **L** Card on delivery, wallet / QR at the door (G1-3).

### Out of scope

Aggregator orders in, partner fleets, customer self-ordering (G1-1); maps, geocoding, distance pricing (G1-2); live rider tracking (needs the cloud); delivery menu prices; charge rules on time / day / customer tags (G1-14); SMS / WhatsApp to the customer; a customer status page for delivery (G0 Q15).

---

## §2. Existing architecture that must not change

- `order_type: 'delivery'` already exists in `OrderPlaced` v1 (`packages/events/src/events/order/OrderPlaced.v1.ts:45`), the engine (`packages/engine/src/{state,plan,pickup}.ts`), 01a points and 05's `parts.ts`. **No event version bump for the order type itself.** What changes is 02b accepting it (today `400`) and its `orders` fold keeping it (today `projection.ts:217` drops it).
- The engine is untouched: a delivery's `pickup_at_ms` is the rider's pickup, a land floor (03a D3, `pickup.ts:19`); with no deliver-later time it is `null` and the order cooks as soon as possible, as takeaway.
- One bill per delivery order (05: per order for takeaway / parking). The delivery charge is a **sticky charge** written once at bill creation (05 B8, G1-14). No read, print, split or reopen re-applies it.
- Billing code is not touched until `desk-qa3-fix` merges; 12's money parts are 05 rows (§4.5).
- Card = a payment method (owner ruling); refunds of returns are cash (owner ruling). 12 adds no card machine concept.
- Customer data lives in 13; 12 stores on the order a **copy** of the address used (an order never changes when the customer edits their address later).

---

## §3. Domain rules

### 3.1 Words

**Delivery order** = order with `order_type: 'delivery'`. **Pay plan** = `cod` (rider collects) or `prepaid` (bill paid at the desk before dispatch). **Trip** = one dispatch of ≥ 1 orders with one rider. **Float** = change money given to the rider at dispatch. **Settle** = the rider hands cash over for a chosen set of his COD orders and trips. **Should bring** = sum of the chosen COD orders' due + the chosen trips' float. **Short / extra** = should bring − rider gave (positive / negative).

### 3.2 Delivery state (per order, beside the kitchen stages)

```
            DispatchTrip            MarkDeliveryDelivered          SettleRider (COD)
 WAITING ───────────────▶ OUT ─────────────────────────▶ DELIVERED ───────────────▶ SETTLED
   │  ▲                    │                                 │ (prepaid: bill already closed → SETTLED at Delivered)
   │  └─── DispatchTrip ── │ MarkDeliveryCameBack
   │      (re-send)        ▼
   │                   CAME_BACK ── cancel (04 void request, disposition) ──▶ CANCELLED
   └── 02b stage-1 cancel (nothing dispatched) ─────────────────────────────▶ CANCELLED
```

| From | Event | To | Rule |
|---|---|---|---|
| — | `OrderPlaced` (delivery) + `DeliveryDetailsSet` | WAITING | §3.3 |
| WAITING / CAME_BACK | `TripDispatched` | OUT | every live line **Ready** (03b) or handed (§3.6 R-2); prepaid → bill closed; not already OUT on another trip |
| OUT | `DeliveryDelivered` | DELIVERED (COD) / SETTLED (prepaid) | |
| OUT | `DeliveryCameBack` | CAME_BACK | reason required |
| DELIVERED | `RiderSettled` lists it | SETTLED | §3.8 |
| CAME_BACK | 04 void of every live line approved + `OrderCancelled` | CANCELLED | §3.7 |
| WAITING | 02b stage-1 remove of every line (`OrderCancelled`) | CANCELLED | as takeaway |

"Open" for the order lists and the day-close guard = WAITING, OUT, DELIVERED, CAME_BACK (K-5: not "until handed over" as takeaway).

### 3.3 Intake (built as a 02b bump, row Q-1; G1-12)

`SubmitOrder` with `order_type: 'delivery'` takes a `delivery` object (§6.1 #1). Checks, in order, inside the submit's transaction:

1. Branch setting `delivery.enabled` → else `409 DELIVERY_DISABLED`.
2. `phone` required (13 P-1 validator).
3. `area_id` an **active** area of the branch config → else `422 DELIVERY_AREA_INVALID { area_id }` (13 A-2: a saved address's area is re-checked here).
4. Address: either `address_id` (13 `savedAddress` of this phone's customer; the order copies its fields) or typed fields (`address_text` 1–200, `landmark` ≤ 100); `save_address: true` also saves the typed address on the customer (13 `SaveCustomerAddress` drafts in the same transaction).
5. Customer: 13 `linkCustomerAtSubmit` (find-or-create + link).
6. **Blacklist** (G1-11): 13 `blacklistState(customer)` → blacklisted **and** `pay_plan: 'cod'` → `409 DELIVERY_PREPAID_ONLY { open_entries, last_at }` unless `cod_override_alert_id` names an **approved** `blacklisted_cod` request for this customer, unused (§6.2, v0.2).
7. **Minimum order** (G0 Q17 Rec: warn, not block): the client warns; the hub does not refuse.
8. **Charge** (§3.4) computed from the cart; written onto `DeliveryDetailsSet.charge_minor`; 05 applies it as the bill's sticky delivery charge when the bill opens (row BL-1).
9. **Token**: own sequence per business day for delivery (`D1`, `D2`, …; G0 Q20), 02b §3.11 extended (row Q-1).
10. **Promise** (§3.5) after the engine plans the order.

Events in the submit (besides 02b's): `DeliveryDetailsSet` (stream `delivery`, id `order_id`) + 13's drafts. `OrderContactSet` carries name and phone as for takeaway.

### 3.4 Charge rules (G1-13, G1-14)

| Rule | Detail |
|---|---|
| CR-1 | Per branch, an **ordered** list; each rule: `area_id` (null = any area), `min_amount_minor` (null = no lower bound, inclusive), `max_amount_minor` (null = no upper bound, **exclusive**), `charge_minor` (≥ 0; 0 = free). |
| CR-2 | The **first** rule whose area and amount match sets the charge. No rule matches → the branch's `delivery.default_charge_minor` (default 0). |
| CR-3 | **Amount** = the order's items total after comps, before discount, service charge, tax and the delivery charge itself (`lineTotalMinor` sum of live lines at submit) [ASSUMPTION, §12.2 OQ-1]. |
| CR-4 | Computed **once, at submit**, and stored on the order (`charge_minor`). Later items added or removed do **not** re-run the rules (sticky, 05 M-3: staff hated charges changing); a manager can change it on the bill with the existing charge remove / re-add (05 B8), extended to delivery (row BL-1). |
| CR-5 | Example (Lake City, owner): rule 1 `{ area: DHA Ph 5, charge 150 }`; rule 2 `{ any area, max 1 500, charge 100 }`; rule 3 `{ any area, min 1 500, charge 0 }`. A DHA order of Rs 2 000 → 150 (rule 1 first). |
| CR-6 | Pure function `deliveryCharge(rules, default, area_id, amount_minor)` in `@pos/domain`, shared by the client preview and the hub (the hub's value is the one written). |

### 3.5 Promised time (G1-15)

`promised_at = max(target_land_time, pickup_at_ms ?? 0) + area.travel_ms` — the engine's land time of the order's last line (03a `target_land_time`) plus the area's travel minutes. Stored on `DeliveryDetailsSet` (and re-stored by `DeliveryPromiseSet` only when the engine's promise for the order moves: 03a's overrun cascade keeps the promise fixed, so normally never). **Late** = now > `promised_at` and state ∈ WAITING, OUT. Promised vs delivered is kept for later numbers (L, D10).

### 3.6 Trips and dispatch (G1-7, G1-19)

| Rule | Detail |
|---|---|
| R-1 | `DispatchTrip { trip_id, rider_staff_id, order_ids (1–10), float_minor? }`. The rider is a staff member of the branch with the **`deliver-orders`** permission (row B-1; default_key `rider`). Riders need **no PIN** in the pilot (01b no-PIN staff). |
| R-2 | Every order: delivery, WAITING or CAME_BACK, not cancelled, every live line **Ready** at the Pass (03b) or handed over; prepaid → its bill closed (paid); COD → bill open, or closed if the customer paid at the desk meanwhile (the slip then says PAID, S-7). Any order failing → the whole command is refused `409 DELIVERY_NOT_DISPATCHABLE { order_id, reason }` (`not_ready`, `not_paid`, `already_out`, `cancelled`, `not_delivery`), nothing written. |
| R-3 | A rider may hold several open trips (one trip comes back with an order still out). No limit in v1. |
| R-4 | `float_minor` (0 – 100 000 00 minor = Rs 100 000) leaves the **dispatcher's open cash shift** (05 shift, row BL-3: shift expected cash −float). No open shift on the device → `409 SHIFT_NOT_OPEN` (05's code) when `float_minor > 0`. |
| R-5 | Rider slip per order prints at dispatch (03c row P-1): token, area, address, landmark, phone (full: the rider needs it), items, **COLLECT Rs X** (COD due incl. charge) or **PAID**. |
| R-6 | Re-send of a CAME_BACK order = a new `DispatchTrip` (any rider). Its old trip keeps the came-back record. |

### 3.7 Delivered and came back (G1-10)

| Rule | Detail |
|---|---|
| D-1 | Pilot: the dispatcher records `MarkDeliveryDelivered` / `MarkDeliveryCameBack` (`dispatch-delivery`). L: the rider app sends the same commands under the rider's session (queued, `X-Queued-At` = the tap time). |
| D-2 | Came back: `reason` ∈ `customer_not_found`, `refused`, `wrong_address`, `customer_cancelled`, `other` (note required for `other`); optional `blacklist: true` → also appends 13's `CustomerBlacklisted` **only if** the actor holds `blacklist-customer` (else the client sends no flag and shows "Ask a manager to blacklist", 13 OQ-5). Reason map to 13: `refused`→`refused`, `customer_not_found`→`not_found`, `wrong_address`→`wrong_address`, `customer_cancelled`/`other`→`other`. |
| D-3 | Cancel after came back = 04's void request per live line (approval, disposition waste / to stock); when the last line is voided 02b's `OrderCancelled` follows (04 / 02b, unchanged). A **prepaid** order's bill is then refunded **in cash** at the desk through 05's existing reopen + refund path (owner ruling: returns refund in cash; row BL-4 only names the flow). |
| D-4 | A DELIVERED order cannot be marked came back (a customer complaint after delivery is 04's normal return / void). |

### 3.8 Rider settlement (G1-8, G1-9; 05 rows; **build after desk-qa3-fix**)

| Rule | Detail |
|---|---|
| S-1 | `SettleRider { settlement_id, rider_staff_id, order_ids[], trip_ids[], given_minor, mode_id (a cash mode), short_reason?, book_as_owed? }` at the cash desk under `settle-rider-cash`, inside the cashier's open shift. |
| S-2 | `order_ids` = any subset of the rider's **DELIVERED COD** orders; `trip_ids` = any subset of his trips whose float is not yet returned. At least one of the two non-empty. |
| S-3 | **Should bring** = Σ due of the orders (05 bill due incl. delivery charge and tax) + Σ float of the trips. **Short** = should − given (> 0), **extra** = given − should (> 0). |
| S-4 | One transaction: for each order, 05's payment-in of its **full due** in `mode_id` + close (the bill closes paid; fiscal as 05 for the order type), `taken_by` = the cashier, `collected_by` = the rider (desk brief #23, row BL-2); the floats return to the shift (+float); then `RiderSettled { …, should_minor, given_minor, short_minor, extra_minor }`. The drawer's expected cash moves by **given**, not should: a short is money missing from the drawer, recorded against the rider (row BL-3). |
| S-5 | Short ≤ branch `delivery.short_threshold_minor` (default Rs 100) → `short_reason` required when short > 0. Short above it → **manager approval** (01d request kind `rider_short`, v0.2; R-Q5: not the rider, not the cashier who settles); `book_as_owed: true` → on approval 05's petty **advance** to the rider for the short (DG-2 / DG-3 path) is appended with it. |
| S-6 | Extra → recorded (`extra_minor`), goes into the drawer; no approval. |
| S-7 | A COD bill may also be paid at the desk directly (customer came in, rider gave it separately): then the order is SETTLED by 05's close and can no longer be in a settlement (`409 DELIVERY_NOT_SETTLEABLE { order_id }`). |

### 3.9 Service charge, tax, fiscal (G1-13)

`service_charge_bp.delivery` default **0** (01a field exists; only the default for new branches is set; existing branches already have 0). Fiscalize flag for delivery (05 Q17) default **on** for own-rider delivery [the Q17 default "off" was for platform orders, G0 K-2]; row BL-5. Tax applies as on any bill.

### 3.10 Races

| Race | Resolution |
|---|---|
| Two dispatchers send the same order | single writer; the second sees OUT → `409 DELIVERY_NOT_DISPATCHABLE { reason: 'already_out' }` |
| Came back recorded while a settle includes the order | single writer; settle re-checks DELIVERED inside the transaction → `409 DELIVERY_NOT_SETTLEABLE` |
| Desk closes a COD bill while the settle runs | S-7 |
| Rider app (L) sends Delivered after the dispatcher already marked it | same state → `200 { changed: false }`; a conflicting state (CAME_BACK) → `409 DELIVERY_STATE_CHANGED { state }`, the app shows the dispatcher's version |

---

## §4. Contracts

### 4.1 Consumes

| From | What |
|---|---|
| 02b | `SubmitOrder` (extended, row Q-1), stage-1 cancel, `readOrder`, `OrderCancelled` |
| 03a | `target_land_time` of the order (`EngineState`) |
| 03b | line Ready / handed state (`readyAtOf`, Pass), points by order type |
| 03c | `printDocument` (rider slip) |
| 04 | void request with disposition (came back cancel) |
| 05 | bill per order, sticky charge, due, payment-in + close, shifts, petty advance, Q17 flag (rows BL-*) |
| 13 | `linkCustomerAtSubmit`, `customerOfPhone`, `blacklistState`, `savedAddress`, `addressUsedDrafts`, `SaveCustomerAddress` / `CustomerBlacklisted` drafts |
| 01a | delivery config in the snapshot (row A-1), `registerDayCloseGuard` |
| 01d | request kinds `blacklisted_cod`, `rider_short` (v0.2) |

### 4.2 Exposes

| Export | For |
|---|---|
| `deliveryCharge(rules, default_minor, area_id, amount_minor)` (`@pos/domain`) | client preview, hub |
| `deliveryStateOf(tx, order_ids)` → `Map<order_id, state>` (1 read) | 05 desk rail Riders segment, 02b open-orders |
| Events `packages/events/src/events/delivery/*.v1.ts` | 06, 07 |
| Queries (v0.2): `delivery-board`, `rider-cash` | Delivery screen, desk RiderSettle |

### 4.5 Changes to other specs (numbers = next free at merge; **BL-*** after `desk-qa3-fix`)

| Row | Spec | Change |
|---|---|---|
| **F-1** | Foundation | `stream_type` gains **`'delivery'`** (stream ids: `order_id` for `DeliveryDetailsSet` / `DeliveryPromiseSet` / `DeliveryDelivered` / `DeliveryCameBack`; `trip_id` for `TripDispatched`; `settlement_id` for `RiderSettled`). Zod enum only. Not replayed by the engine. |
| **A-1** | 01a | Cloud config + snapshot key `delivery` (optional, R29 additive): branch settings `enabled` (default false), `default_charge_minor` (0), `short_threshold_minor` (10 000 = Rs 100), `max_orders_per_trip` (10); `delivery_areas` (`area_id`, `branch_id`, `name` ≤ 60, `travel_ms` 0–7 200 000, `min_order_minor` nullable, `is_active`, `sort`); `delivery_charge_rules` (`rule_id`, `branch_id`, `position`, `area_id` nullable, `min_amount_minor`, `max_amount_minor`, `charge_minor`; CHECK min < max when both). Owner app pages: Delivery settings, Areas, Charge rules (drag to order). New-branch default `service_charge_bp.delivery = 0` (field exists). Cloud migration + `config_audit` entities. |
| **B-1** | 01b | Permissions: `dispatch-delivery` (send trips, mark delivered / came back; group `orders`), `deliver-orders` (be a rider; listed-only, the rider picker reads holders), `settle-rider-cash` (group `bills`). `default_key` **`rider`** (new default role "Rider": `deliver-orders`, no PIN required). Defaults: owner, manager all three; cashier `dispatch-delivery`, `settle-rider-cash`. |
| **Q-1** | 02b | §3.1 identity row `delivery` (token `D`-sequence, `table_key 'delivery:' + order_id`, no lock, fields §6.1 #1); `SubmitOrder` accepts `delivery` (§3.3 here); `applyPlaced` keeps delivery orders (`projection.ts:217`); token sequence per (business day, order type) for `takeaway` and `delivery`; `open-orders` shows delivery orders while §3.2 open; estimated-served tick skips delivery (as takeaway). Statement bound +3 (area / rules from config are in memory: 0; customer 1; blacklist 1; saved address 1). |
| **K-1** | 03b | `POINT_ORDER_TYPES` routing for `delivery` live (comment `kds.ts:78`); Pass shows `D12` + area; Ready on a delivery → the Delivery screen's "Ready" column (event already reaches staff sockets). |
| **P-1** | 03c | Kitchen ticket bar `DELIVERY D12` (golden `kitchen-delivery.{58,80}` exists); new doc **rider slip** (§3.6 R-5) at 58 / 80 mm; printed on the Delivery screen device's printer, else the desk printer. |
| **S-1** | 05a | Screen type **`delivery`** (assignable to any device; tab "Delivery" / "ڈیلیوری"); the desk rail segment **Riders** shown only when `delivery.enabled`. |
| **BL-1** | 05 | `ChargeApplied` **v2**: `charge: 'service' \| 'delivery'`, delivery = flat `amount_minor` (no `rate_bp`); ensure-bill on a delivery order appends `ChargeApplied v2 { charge: 'delivery', source: 'rule', amount_minor: DeliveryDetailsSet.charge_minor }` when > 0; remove / re-add as B8 with the same permission; upcaster v1 → v2 (`charge: 'service'`). |
| **BL-2** | 05 | `PaymentAdded` additive `collected_by_staff_id?` (the rider). |
| **BL-3** | 05 | Shift expected cash folds `TripDispatched.float_minor` (−) and `RiderSettled` (+given, the float part included); Z report section "Riders" (D10). |
| **BL-4** | 05 | `SettleRider` command (§3.8; 05 owns the bill writes, 12 owns the delivery event) — numbering and file placement per the cash-desk lead. |
| **BL-5** | 05 | Q17 fiscalize flag default **on** for `delivery` (own riders). |
| **G-1** | 01a | Day-close guard for delivery (v0.2): blocked while any order is WAITING / OUT / DELIVERED (COD unsettled) / CAME_BACK, or a trip's float is unreturned; force = manager (G1-16), items carried over. |

---

## §5. Data model and migrations

Hub migration `NNNN_delivery.sql` (projections, rebuildable from `delivery` + 02b / 05 events):

```sql
CREATE TABLE delivery_orders (
  order_id         TEXT PRIMARY KEY,
  customer_id      TEXT NOT NULL,
  address_id       TEXT,                 -- 13 saved address used, if any
  area_id          TEXT NOT NULL,
  area_name        TEXT NOT NULL,        -- as at submit
  address_text     TEXT NOT NULL,        -- copy (§2)
  landmark         TEXT,
  delivery_note    TEXT,
  pay_plan         TEXT NOT NULL CHECK (pay_plan IN ('cod','prepaid')),
  charge_minor     INTEGER NOT NULL CHECK (charge_minor >= 0),
  promised_at      INTEGER NOT NULL,
  state            TEXT NOT NULL CHECK (state IN ('waiting','out','delivered','came_back','settled','cancelled')),
  trip_id          TEXT,                 -- current / last trip
  rider_staff_id   TEXT,
  dispatched_at    INTEGER,
  delivered_at     INTEGER,
  came_back_at     INTEGER,
  came_back_reason TEXT,
  settlement_id    TEXT,
  business_date    TEXT NOT NULL
);
CREATE INDEX delivery_orders_open  ON delivery_orders (state, promised_at) WHERE state NOT IN ('settled','cancelled');  -- board, guard
CREATE INDEX delivery_orders_rider ON delivery_orders (rider_staff_id, state) WHERE rider_staff_id IS NOT NULL;         -- rider-cash, settle

CREATE TABLE delivery_trips (
  trip_id         TEXT PRIMARY KEY,
  rider_staff_id  TEXT NOT NULL,
  dispatched_by   TEXT NOT NULL,
  dispatched_at   INTEGER NOT NULL,
  float_minor     INTEGER NOT NULL DEFAULT 0 CHECK (float_minor >= 0),
  float_shift_id  TEXT,
  float_settlement_id TEXT,             -- set when the float came back
  order_count     INTEGER NOT NULL
);
CREATE INDEX delivery_trips_rider ON delivery_trips (rider_staff_id, dispatched_at DESC);

CREATE TABLE rider_settlements (
  settlement_id   TEXT PRIMARY KEY,
  rider_staff_id  TEXT NOT NULL,
  settled_by      TEXT NOT NULL,
  shift_id        TEXT NOT NULL,
  at              INTEGER NOT NULL,
  should_minor    INTEGER NOT NULL,
  given_minor     INTEGER NOT NULL,
  short_minor     INTEGER NOT NULL DEFAULT 0,
  extra_minor     INTEGER NOT NULL DEFAULT 0,
  short_reason    TEXT,
  approval_alert_id TEXT
);
CREATE INDEX rider_settlements_rider ON rider_settlements (rider_staff_id, at DESC);
```

Token counter: 02b's (row Q-1). Config tables live in the 01a snapshot (in memory); no hub table.

---

## §6. Commands and events

### 6.1 Batch 1

Common: staff session, `sessionKind: 'device'`, `countsAsActivity: true`; F §6.3 rule 4 script; retransmit → identical (D32). `#1` is queueable (as `SubmitOrder` today); #2–#4 queueable **only from the rider app (L)**, not from the Delivery screen in the pilot.

| # | Command | Permission | Payload | Preconditions → errors | Events | Result |
|---|---|---|---|---|---|---|
| 1 | `SubmitOrder` with `order_type: 'delivery'` (02b row Q-1) | `take-order` | 02b's payload + `phone` (required), `customer_name?`, `pickup_at_ms?` (deliver later, 02b R4 rules), `delivery: { pay_plan: 'cod'\|'prepaid', area_id, address_id? \| { address_text, landmark?, label? }, save_address?: boolean, note?: string(≤ 200), cod_override_alert_id?: string }` | §3.3 steps 1–10: `DELIVERY_DISABLED` 409, `VALIDATION_FAILED` 400 (phone, address both / neither), `DELIVERY_AREA_INVALID` 422, `CUSTOMER_ADDRESS_NOT_FOUND` 404 (13), `DELIVERY_PREPAID_ONLY` 409 | 02b's + `DeliveryDetailsSet { order_id, customer_id, address_id, area_id, area_name, address_text, landmark, note, pay_plan, charge_minor, promised_at }` + 13 drafts | 02b's result + `{ delivery: { token: 'D12', charge_minor, promised_at } }` |
| 2 | `DispatchTrip` | `dispatch-delivery` | `{ trip_id: ulid, rider_staff_id, order_ids: string[1..max_orders_per_trip], float_minor?: int ≥ 0 }` | rider unknown or without `deliver-orders` → `422 RIDER_INVALID`; §3.6 R-2 → `409 DELIVERY_NOT_DISPATCHABLE { order_id, reason }`; float without shift → `409 SHIFT_NOT_OPEN`; too many → `400` | `TripDispatched { trip_id, rider_staff_id, order_ids, float_minor, float_shift_id }`; 13 `CustomerAddressUsed` per order with an `address_id`; rider slips (03c jobs, never block) | `{ trip_id, printed: n }` |
| 3 | `MarkDeliveryDelivered` | `dispatch-delivery` (L: or the rider of that trip) | `{ order_id }` | not OUT → DELIVERED / SETTLED: `{ changed: false }`; CAME_BACK → `409 DELIVERY_STATE_CHANGED { state }`; else `409 DELIVERY_NOT_OUT` | `DeliveryDelivered { order_id, trip_id }` | `{ changed, state }` |
| 4 | `MarkDeliveryCameBack` | `dispatch-delivery` (L: or the rider) | `{ order_id, reason, note?: string(≤ 200), blacklist?: boolean }` | `other` without note → 400; not OUT → `409 DELIVERY_NOT_OUT`; `blacklist` without `blacklist-customer` → `403 PERMISSION_DENIED` (nothing written) | `DeliveryCameBack { order_id, trip_id, reason, has_note }` (+ 13 `CustomerBlacklisted { reason: mapped, order_id }`) | `{ changed: true }` |
| 5 | `SetDeliveryAddress` (before dispatch: the customer corrects the address on the phone) | `take-order` | `{ order_id, area_id, address_id? \| { address_text, landmark? } }` | not WAITING → `409 DELIVERY_NOT_EDITABLE`; area invalid 422. **The charge is not re-run** (CR-4); a changed area shows a "charge was Rs X for {old area}" hint on the screen only | `DeliveryAddressSet { order_id, area_id, area_name, address_id, address_text, landmark }` | `{ changed }` |
| 6 | `SettleRider` (05 row BL-4, **after desk-qa3-fix**) | `settle-rider-cash` | §3.8 S-1 | S-2 / S-7 → `409 DELIVERY_NOT_SETTLEABLE { order_id }` / `409 TRIP_FLOAT_NOT_OPEN { trip_id }`; short > 0 without `short_reason` → 400; short > threshold → `202`-style `200 { pending: { alert_id } }` with nothing settled (v0.2 kind `rider_short`) | per order 05 payment + close (BL-2); `RiderSettled { settlement_id, rider_staff_id, order_ids, trip_ids, should_minor, given_minor, short_minor, extra_minor, has_reason }` | `{ settlement_id, short_minor, extra_minor }` |

**Batch 2 (v0.2):** request kinds `blacklisted_cod` (manager allows COD for one order of a blacklisted customer) and `rider_short`; queries `delivery-board` (open orders by state, rider, age, late) and `rider-cash` (per rider: out, delivered COD due, floats out, should bring; the RiderSettle frame); day-close guard (G-1); `DeliveryPromiseSet`; the rider app contract (L): pairing, rider session, offline queue, conflict screen; §7, §8, §11, §12.

---

## §9. Error catalogue additions (batch 1)

| Code | Status | Details |
|---|---|---|
| `DELIVERY_DISABLED` | 409 | `{}` |
| `DELIVERY_AREA_INVALID` | 422 | `{ area_id }` |
| `DELIVERY_PREPAID_ONLY` | 409 | `{ open_entries, last_at }` |
| `DELIVERY_NOT_DISPATCHABLE` | 409 | `{ order_id, reason }` |
| `RIDER_INVALID` | 422 | `{ rider_staff_id }` |
| `DELIVERY_NOT_OUT` | 409 | `{ order_id, state }` |
| `DELIVERY_STATE_CHANGED` | 409 | `{ order_id, state }` |
| `DELIVERY_NOT_EDITABLE` | 409 | `{ order_id, state }` |
| `DELIVERY_NOT_SETTLEABLE` | 409 | `{ order_id, state }` |
| `TRIP_FLOAT_NOT_OPEN` | 409 | `{ trip_id }` |

---

## §10. Tests (batch 1)

| # | Test |
|---|---|
| 1 | Delivery off → `409 DELIVERY_DISABLED`; on → order placed, `orders` row kept (02b fold), token `D1`, then `D2`; takeaway tokens unaffected |
| 2 | Charge rules CR-5 table: DHA Rs 2 000 → 150; Gulberg Rs 1 200 → 100; Gulberg Rs 1 500 → 0 (min inclusive); no rule → default |
| 3 | Adding an item after submit does not change `charge_minor` (CR-4) |
| 4 | Saved address: copied onto the order; later `SaveCustomerAddress` edit leaves the order's copy unchanged |
| 5 | Inactive area / another branch's area → `422 DELIVERY_AREA_INVALID` |
| 6 | Blacklisted + COD → `409 DELIVERY_PREPAID_ONLY`; prepaid → placed; not blacklisted COD → placed |
| 7 | `promised_at` = engine land time + travel; with `pickup_at_ms` later → pickup + travel |
| 8 | `DispatchTrip` with one not-Ready order → `409 { reason: 'not_ready' }`, nothing written for the others |
| 9 | Prepaid order with an open bill → `not_paid`; COD whose bill was paid at the desk → dispatched, slip says PAID |
| 10 | Two `DispatchTrip` with the same order → second `already_out` |
| 11 | Float > 0 without an open shift → `409 SHIFT_NOT_OPEN`; with → trip row, float recorded |
| 12 | Rider without `deliver-orders` → `422 RIDER_INVALID` |
| 13 | Delivered twice → second `{ changed: false }`; came back then delivered → `409 DELIVERY_STATE_CHANGED` |
| 14 | Came back with `blacklist: true` by a dispatcher without `blacklist-customer` → 403, nothing written; with → `CustomerBlacklisted` reason mapped |
| 15 | Came back → re-dispatched with another rider → OUT on the new trip; old trip keeps the record |
| 16 | `SetDeliveryAddress` on OUT → `409 DELIVERY_NOT_EDITABLE`; on WAITING with a new area → charge unchanged |
| 17 | Rider slip print job per order; printer offline → dispatch still commits (03c never blocks) |
| 18 | Projection reset + replay → identical `delivery_*` tables |

`SettleRider` tests (S-1 – S-7, races §3.10) are written with 05's rows after `desk-qa3-fix`.

---

## §12.2 Open questions (so far)

| # | Question | Rec |
|---|---|---|
| OQ-1 | Charge-rule amount = items total after comps, before discount / service / tax (CR-3)? | Yes |
| OQ-2 | Charge fixed at submit; items added later don't re-run rules (CR-4)? | Yes (sticky, as service charge) |
| OQ-3 | Dispatch only when every line is Ready at the Pass (R-2)? Or allow "send what's ready"? | Every line Ready |
| OQ-4 | Max orders per trip default 10? | 10, branch setting |
| OQ-5 | Short threshold default Rs 100? | Rs 100, branch setting |
| OQ-6 | Rider is a staff role with no PIN in the pilot (no rider device until the app)? | Yes |
| OQ-7 | Float comes out of the dispatcher's own cash shift? | Yes |
| OQ-8 | A COD order paid at the desk directly (customer walked in) is simply settled by that payment (S-7)? | Yes |
