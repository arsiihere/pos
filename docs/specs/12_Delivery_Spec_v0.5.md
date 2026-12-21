# 12 Delivery — Module Spec

| | |
|---|---|
| Module | 12 Delivery: own-rider delivery orders — intake on a Delivery screen, delivery areas and charge rules (the charge as a system line), kitchen as takeaway, trips with a rider and a change float, delivered / came back, rider cash settlement at the desk, rider-short ledger, blacklist; the separate offline rider app after the pilot |
| Version | **v0.5 DRAFT (developer, 2026-12-01)** — hostile run 3 (`docs/reviews/12_v0.4_hostile_run3.md`, REWORK: 2 B / 22 M / 41 m / 9 n) fixed; owner "rec" on 12-Q13 – Q23 (03:02 PKT). Fix maps: run 1 §12.4, run 2 §12.5, run 3 §12.6. Next: a targeted check (money + alert wiring), then owner approval |
| Inherits | Shared Standards from **Foundation v1.18** §6 (as on `origin/module-02b-tk` @ `2eb9e677`) |
| Depends on | Foundation v1.18; 00 HPA v1.15; 01a v2.13; 01b v1.17; 01d v1.3.16; **02b v1.0.37**; 03a v1.2.13; 03b v1.0.22; 03c v1.0.17; 04 v1.0.9; **05 v1.0.49**; 05a v1.0.11; **13 Customers v0.5** |
| Stories | `docs/stories/12-delivery-g0.md` D0–D10; `docs/stories/12-g1-decisions.md` G1-1 – G1-20; owner answers runs 1–3 (§12.2) |
| Number | `12` proposed; lead to confirm. Other specs' numbers = next free at merge |
| **Build gate** | Every 05 money row (BL-1 – BL-5) waits until the cash-desk lead's QA3 fix lane (`lane-05/desk-qa3-fix`, not on the remote at 2026-12-01) merges into `module-02b-tk`. **The lead gives the merge date by 8 Dec 2026; hard cut-off 31 Jan 2027 — after it, the pilot starts with delivery off** (owner 12-Q11, 12-Q20; tracked in `docs/OPEN-QUESTIONS.md`). Until then the hub refuses every delivery submit `409 DELIVERY_DISABLED` through the injected hub dependency `deps.deliveryBillingReady` (default `false` until §11 task 10 flips it; tests override). **Reads and type arms are not money and are pre-gate** (BL-0, D3-M8) |
| Rigor | T2. Races §3.12; one hub writer; every command re-checks inside `BEGIN IMMEDIATE` |

### Changelog

| Version | Date | Change |
|---|---|---|
| v0.1 – v0.4 | 2026-12-01 | See v0.4. |
| v0.5 | 2026-12-01 | **Run 3 fixed** (§12.6) and **owner 12-Q13 – Q23**: rider-short **ledger owned by 12** with repay (any shift, partial) and manager write-off; 05's petty cash untouched (D3-B1 / Q13); **no buyer ID at intake** — captured or waived at the desk before settle (D3-B2 / Q14); delivery fold reads `OrderPlaced`, and a paid cancel is detected by **every live sale invoice of the key fully credited by returns** (works across splits; D3-M1, D3-M4); freeze covers reopen / payment / comp removal and desk payments while OUT; rider-settled keys stay SETTLED after a reopen (D3-M2); should-bring and COLLECT use the **cash due** (D3-M3); one return per live invoice; a branch whose fiscal adapter cannot credit takes **COD-at-door only** (Q15); cancel of a key with additions + `partly_cancelled` (D3-M5); manager's owed / loss via `AnswerRequest.decision_values` (D3-M6); 01d kinds in the registry shape, Ready alert via the existing `screen_devices` step (D3-M7); pre-gate reads (D3-M8); charge item category (D3-M9); rider = `deliver-orders` holder, owner / manager excluded by the seed, idle 4 h (D3-M10 / Q23); 04 dispositions (D3-M11); annex A completed (D3-M12); printer resolved before the job, recount from 05's numbers (D3-M13); 13 wiring (D3-M14); placer audience by lookup (D3-M15); rider money to the shift audience only (D3-M16); `AlertRaised` v10 frozen incl. 12's keys, landed by 13 (D3-M17); threshold per rider per business day (D3-M18 / Q16); payloads #3 – #7 + permit events (D3-M19); design round for the Delivery screens (D3-M20 / Q19); door payments (L) safe against cancels (D3-M21); cloud DDL (D3-M22); every MINOR and NIT. |

---

## §1. Header

### In scope (**P** = 28 Feb 2027 pilot, **L** = right after the pilot)

- **P** Delivery on / off per branch, behind the build gate.
- **P** Intake on a **Delivery** screen type: phone → customer (13), saved address or a new one, area, landmark, note, **COD (pre-selected, owner 12-Q22)** or prepaid, deliver-later door time.
- **P** Delivery **areas** and an ordered **charge rule** list; the charge is the root's **charge line** (system item).
- **P** Service charge 0 on delivery by default; tax by line classes; fiscal per the branch's delivery flag.
- **P** Promised time = engine promise + area travel; late shown.
- **P** Kitchen as takeaway; every line of the key served when the rider leaves.
- **P** **Trips** with a rider (`deliver-orders` holder) and an optional float from a drawer shift.
- **P** Delivered / came back by the dispatcher (and, after the app, still as an audited fallback, owner 12-Q18); came back → address change, re-send, or cancel (refund by original mode) + optional blacklist.
- **P** Blacklisted customer → prepaid only; a manager's one-use COD permit.
- **P** **Rider settlement** at the desk; short within the per-rider-per-day threshold with a reason; above it a manager's permit in which the manager chooses loss or owed; the rider keeps the cash until approval (owner 12-Q17).
- **P** **Rider-short ledger**: owed amounts repaid on any shift in parts, the rest written off by a manager; on the Z.
- **P** Day close: unbilled deliveries block (force = 05 `CarryOverOrders`); a paid came-back blocks until its return is approved; refunds still owed, paid OUT deliveries, open floats and open `rider_short` warn.
- **L** The **rider app** (separate APK) with offline queue and door payments.

### Out of scope

Aggregators, partner fleets (an area's `served_by` is reserved for them, D3-n8), customer self-ordering; maps, geocoding, distance pricing; live tracking; delivery menu prices; time / day / tag charge rules; SMS / WhatsApp; a delivery status page.

---

## §2. Existing architecture that must not change

- `order_type: 'delivery'` exists in `OrderPlaced` v1, the engine, 01a points and 05's `parts.ts`. The hub `orders` table refuses it (`0013_orders.sql:5`) and 02b's fold drops it (`orders/projection.ts:217`): row Q-1 rebuilds the table.
- The engine is untouched: `pickup_at_ms` = rider pickup (03a D3); the order's promise = `max(plan.groups[].promise_ms)` (incl. `promise_padding_delivery_ms`).
- One bill per **bill key** `'delivery:' + root order_id`; a root and its additions share it (02b `table_key` = the same string).
- The charge is an order line on a **system charge item**; 05's `ChargeApplied` stays `'service'` only.
- **Hub state vs projections:** `delivery_texts` is hub state (never reset, synced or logged; 05 `bill_texts` pattern). Every other 12 table is a projection rebuilt **from events only**; projections never read other projections; no FKs.
- 04 `VoidItems` refuses a billed order and takes one `order_id` (`void-items.ts:28-31, 63-65`); 02b emits `OrderCancelled` only when no live line is left (`line-change.ts:145-153`); 05 returns credit one invoice per `ReturnFromInvoice` (`return-items.ts:71-75`), refund by the original modes (DB-12), and refuse when the branch adapter cannot credit (`requireCreditable`, `:222-227`); `ReopenBill` credits without `return_id`; `CloseSplit` emits `OrdersBilled` (`close-split.ts:446-453`); `moneyShiftOf` = the caller's own open shift; `CloseBusinessDay` has no force — 05 `CarryOverOrders` is the force.
- `ItemServed.source` stays `tap | estimated | zone`. 04's dispositions stay `moved | wastage | staff_meal | other` (`packages/domain/src/voids.ts:5`) + `none` for the charge line (row V-1).
- `printDocument` writes the job **inside** the caller's transaction (2 statements) and throws `PRINTER_NOT_FOUND` for an unknown or archived printer (`print/api.ts:8-21`).
- **Statement convention:** handler statements (reads + hub-state writes), the 02b / 05 convention, with 05's published per-command numbers (§6.12 `CloseSplit` ≤ 18, `AddPayment` ≤ 7); pinned by wrapping the handler.

---

## §3. Domain rules

### 3.1 Words

**Root** = the order with `DeliveryDetailsSet`. **Addition** = a later order with `adds_to_order_id` = the root. **The delivery** = the root + its additions, one bill key, one D-token, one row on the board. **Paid** = every non-cancelled order of the key billed (02b `OrdersBilled`, not later `OrdersUnbilled`). **Cash due** = the key's due for a cash payment (05 `splits[].dues` cash entry, with cash rounding and per-class rates; not the split balance; D3-M3). **Trip** = one dispatch of ≥ 1 deliveries with one rider. **Float** = change money from a drawer shift. **Short ledger** = 12's record of what a rider owes.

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
| DELIVERED | `RiderSettled` listing the key | SETTLED (`via 'rider'`) |
| DELIVERED | `OrdersBilled` making the key paid, with no `RiderSettled` for it in the same transaction | SETTLED (`via 'desk'`) |
| SETTLED `via 'desk'` | `OrdersUnbilled` | DELIVERED ("Reopened — collect") |
| SETTLED `via 'rider'` / `'prepaid'` | `OrdersUnbilled` | stays SETTLED; the money correction runs through 05 (the rider is never asked twice; D3-M2 b) |
| WAITING, CAME_BACK | 02b `OrderCancelled` for every order of the key | CANCELLED |
| WAITING, CAME_BACK | the key paid and **every live sale invoice of the key** has Σ `ItemsReturned.credit_minor` = its total | CANCELLED |

**What the fold reads (D3-M1):** 02b `OrderPlaced` (orders whose `table_key` starts `delivery:` → `delivery_orders`, with `bill_key` and `is_root`), `OrderCancelled`, `OrdersBilled`, `OrdersUnbilled`; 05 `BillOpened` (`bill_key` → `bill_id`), `InvoiceIssued` (sale invoice of a bill: `invoice_id`, total), `InvoiceCredited` (**without** `return_id` = a reopen → that invoice is **dead**, never counted; with `return_id` = ignored, `ItemsReturned` carries the credit), `ItemsReturned` (`invoice_id`, `credit_minor`); 12's own events. Within one transaction the fold applies `RiderSettled` before deciding the `via` of an `OrdersBilled` of the same batch (D3-n7). Board columns: Cooking · Ready · Out · Delivered (to collect) · Came back.

### 3.3 Intake (02b row Q-1), mapped onto 02b §3.2 by name (D3-m1)

| 02b step (name) | 12 adds | Refusal (precedence = this order) |
|---|---|---|
| business day + gate | `deps.deliveryBillingReady` + branch `delivery.enabled` | `409 DELIVERY_DISABLED` |
| payload | Zod §6.1 #1 (COD pre-selected on the client; `address_id` xor `address_text`) | `400 VALIDATION_FAILED` |
| identity | area active in the snapshot (0 statements) | `422 DELIVERY_AREA_INVALID` |
| pay plan | branch adapter cannot credit notes (`requireCreditable` false) and `pay_plan: 'prepaid'` → refused (owner 12-Q15) | `409 DELIVERY_PREPAID_UNAVAILABLE` |
| pickup | `deliver_at_ms` → `pickup_at_ms = deliver_at_ms − area.travel_ms` (area validated above), then 02b R4 | `422 PICKUP_TIME_INVALID` |
| customer (new) | **1 read:** 13 `customerOfPhone` → `known` (passed to `linkCustomerAtSubmit`, which then does not read again; 13 v0.5) | — |
| blacklist (new) | known → `blacklistState` (1); blacklisted + COD → permit check (1 when sent) | `409 DELIVERY_PREPAID_ONLY`; `409 DELIVERY_PERMIT_INVALID` |
| saved address (new) | `address_id` → 13 `savedAddress` (1) | `404 CUSTOMER_ADDRESS_NOT_FOUND` |
| build + plan | charge line (CH-1) appended; charge from `deliveryCharge` over the other lines | 02b's own |
| events | batch: 02b's events (incl. `OrderPlaced`, `ItemAdded`, `OrderContactSet`) → 13 `linkCustomerAtSubmit` drafts → 13 `addressDrafts` (when `save_address`; `address_id` minted by the hub; `contact_visible` from 13 `contactVisible(tx, ctx, customer_id)`; at the limit for a masked caller the save is **skipped**, the order goes through, result `address_saved: false`, 13-Q7) → `DeliveryDetailsSet` → `BlacklistedCodUsed` | — |
| token | per-type sequence (row Q-1 b) | — |
| append | hub-state texts: 12's `delivery_texts` (address_text, landmark, note; ≤ 3) **and** 13's `texts` from `addressDrafts` through `writeCustomerTexts` (≤ 2) (D3-M14) | — |

Promise = `max(plan.groups[].promise_ms)` from the submit's plan; `promised_at = promise + area.travel_ms`.

**Additions:** allowed while the delivery is **WAITING and not paid**, else `409 DELIVERY_NOT_EDITABLE`. Payload = 02b's addition shape with `order_type: 'delivery'`, no `delivery` object, no contact, no charge line. Dispatch, Ready, served-at-dispatch, COLLECT, settle and cancel act on every order of the key (one batched read). Gates in 02b that read `takeaway` for additions, pickup and tokens are listed in annex A.

### 3.4 Charge rules and the charge line

| Rule | Detail |
|---|---|
| CR-1 | Per branch, ordered rules: `area_id` (null = any), `min_amount_minor` (inclusive), `max_amount_minor` (exclusive), `charge_minor` (≥ 0). |
| CR-2 | First match; none → `delivery.default_charge_minor` (0). |
| CR-3 | **Amount** = Σ `lineTotalMinor` of the **root's** live lines (after comps, before discount, service charge, tax), charge line excluded (owner OQ-1). At submit: the root's lines. On a re-run (CR-4): the root's current live lines **only** (additions never count; D3-m12). |
| CR-4 | Fixed at submit. Re-run on an address change (#5) when the delivery is not paid and not OUT. A manager may set an amount (#6) under the same lock. |
| CR-5 | Example: `{ area A, 150 }`, `{ any, max 1 500, 100 }`, `{ any, min 1 500, 0 }`: A 2 000 → 150; B 1 200 → 100; B 1 500 → 0. |
| CR-6 | Pure `deliveryCharge(rules, default_minor, area_id, amount_minor)` in `@pos/domain`. |
| CH-1 | **Charge item:** the snapshot's `delivery.charge_item: { item_id, name, tax_class_id, category_id }` (01a row A-1), **per tenant**, outside `items[]`; `category_id` = a per-tenant system category `delivery_charge`, hidden from menus and from item-sales reports (`ItemAdded.category_id` stays required; D3-M9). Enabling delivery without a tax class → `422 DELIVERY_CHARGE_TAX_CLASS_REQUIRED`. 02b builds one charge line per root: `line_kind 'item'`, quantity 1, price = the charge (≥ 0), `station_id` null, not an engine line, not on a ticket or the Pass; 0 omitted from the printed receipt. |
| CH-2 | **Re-price** = 02b event `LinePriceSet { order_item_id, price_minor, reason: 'delivery_area' \| 'manager', note_id: string \| null }` on a charge line only. **Lock order (D3-m23):** OUT / DELIVERED → `409 DELIVERY_BILL_FROZEN`; else billed or a live payment (`deliveryChargeLocked(tx, bill_key)`, 1 statement, pre-gate read BL-0) → `409 DELIVERY_CHARGE_LOCKED`; a **comped** charge line → `409 DELIVERY_CHARGE_LOCKED` (re-pricing below its comp breaks `0013_orders.sql:49`; D3-m22). 02b also refuses `LinePriceSet` on a billed order. |
| CH-3 | A whole-bill discount and the service-charge base exclude the charge line (`ComputeLine.discountable: false`, every builder; row BL-1). A comp of it is allowed (waives it). |
| CH-4 | The charge line voids (disposition `none`, row V-1), returns and refunds with the delivery. |
| CH-5 | **Freeze (owner 12-Q8):** while the delivery is OUT or DELIVERED-unpaid, the key's bill refuses discounts, comps, comp removal, voids, returns, charge changes, `ReopenBill`, `RemovePayment` and **desk `AddPayment`** → `409 DELIVERY_BILL_FROZEN { order_id, state }` (D3-M2 a). CAME_BACK lifts it; SETTLED ends it. A request approved while the freeze holds is **refused at apply and closed as failed** (`answer-request.ts` failure path, so it never blocks re-send or settle; D3-m8). At a branch whose adapter cannot credit, desk payments on a delivery are refused **before** dispatch too (COD-at-door only, owner 12-Q15). |

### 3.5 Promised time

`promised_at = max(plan.groups[].promise_ms) + area.travel_ms`; re-stored by `DeliveryAddressSet` when the area changes. Late = now > `promised_at` and state ∈ WAITING, OUT.

### 3.6 Trips and dispatch

| Rule | Detail |
|---|---|
| R-1 | `DispatchTrip { trip_id, rider_staff_id, order_ids (roots, 1..max_orders_per_trip), float_minor? }`. **A rider = a staff member holding `deliver-orders` (allowed)** in the hub directory; the seed gives it only to the Rider role and **excludes it from Owner and Manager** (row B-1; D3-M10). |
| R-2 | Every delivery: WAITING or CAME_BACK; not cancelled; **no order of the key cancelled while another is live** (`partly_cancelled`, D3-M5); no open void, comp, discount or return request on any order of the key (`cancel_pending`); every point of every order Ready (03b `allPointsReady`; lines with no point = ready); `prepaid` → paid. A came-back that was blacklisted since (`blacklistState`) and is COD unpaid → `cod_blacklisted` (D3-m10). Any failing → `409 DELIVERY_NOT_DISPATCHABLE { order_id, reason }`. |
| R-3 | A trip is **open** while any of its deliveries is OUT or its float is not returned. |
| R-4 | `float_minor` (0 .. `float_max_major × 10^exponent`, default 2 000) from the **caller's own open shift with a drawer**, else `409 FLOAT_NEEDS_DRAWER_SHIFT`. 05 shifts fold: −float on `float_shift_id`. |
| R-5 | Served at dispatch: 02b **`servedDrafts(tx, { order_item_ids, actor_id, source: 'tap' })`**, the existing served primitive's shape (row Q-1 g; D3-m41), for every live unserved line of every order of every key (charge line included). |
| R-6 | **Rider slip** per delivery (03c P-1): D-token, area, address, landmark, phone, items, **COLLECT {cash due}** or **PAID**. Printer = the dispatching device's **bill printer** (05 `billPrinterFor(device)`); resolved **before** `printDocument`; none or archived → no job, `printed: false` in the result, never a refusal (D3-M13). The job is written inside the transaction (03c). Retention: 03c's 7 days for printed jobs; unprinted rider-slip jobs are purged at day close (D3-m34). Reprint needs `dispatch-delivery`. |
| R-7 | Re-send of a CAME_BACK delivery = a new `DispatchTrip`. |
| R-8 | **Handler statements:** reads 7 (trip id reuse; keys + states + orders of the keys; open requests; readiness; `keyCashDue` batch; shift; printer) + served drafts 0 (pure) + per slip 2 (job) + texts batch 1 → **8 + 2n**; pinned for n = 1, 3, 10. |

### 3.7 Delivered and came back

| Rule | Detail |
|---|---|
| D-1 | The dispatcher records #3 / #4 (pilot); after the app, the rider records them and **the dispatcher keeps an audited fallback** (owner 12-Q18; audit `delivery_marked_by_desk`). |
| D-2 | Both carry `trip_id`; not the current trip → `409 DELIVERY_STATE_CHANGED`. Times = `X-Queued-At` clamped to ≥ `dispatched_at` (L), else hub time. |
| D-3 | Same state on the same trip → `{ changed: false }`; the other final state on the same trip → `409 DELIVERY_STATE_CHANGED { state }`; SETTLED or CANCELLED → `409 DELIVERY_STATE_CHANGED { state }` (D3-m4); otherwise not OUT → `409 DELIVERY_NOT_OUT`. |
| D-4 | Came-back reasons `customer_not_found`, `refused`, `wrong_address`, `customer_cancelled`, `other`; note required for `other`. `blacklist: true` (needs `blacklist-customer` on a listed device) → 13 `blacklistDrafts` with the mapped reason and **`entry_id` minted by the hub**; a mapped 13 `other` requires the note. The note is stored **twice** (owner 13-Q8): `delivery_texts (came_back_id, came_back_note)` and 13's `customer_texts (entry_id, entry_note)` via `writeCustomerTexts`. |
| D-5 | **Unpaid cancel** (WAITING or CAME_BACK): per order of the key, one cancel step — nothing cooked → 02b stage-1 remove of every line; cooked → 04 `VoidItems` of every live line, **charge line included** (disposition `none`) — with one void request per order, **raised together from one Cancel tap** and answerable together; `OrderCancelled` per order → CANCELLED when every order of the key is cancelled. A **part payment** on the open bill is refunded first at the desk (`AddPayment` out per mode) (D3-m9). |
| D-6 | **Paid cancel** (CAME_BACK or WAITING paid): **one `ReturnFromInvoice { invoice_id, lines: 'all', reason_code: 'delivery_came_back' \| 'delivery_cancelled', disposition }` per live sale invoice of the key** (a split bill has several), raised together, one approval each (D3-M4); disposition from 04's set (default `wastage`; `moved` = back to stock; D3-M11). Refund by the original modes; `RecordReturnRefund` when the customer is reached; until then the refund is owed (05 open-refund state; Z "Refunds owed", D3-m11). For units not yet served, the return's apply appends 04 **return-voids** (refund 0) so the kitchen and Pass drop them; a return-void on a billed order **does not** emit `OrderCancelled` (the order stays billed; the delivery's CANCELLED comes from the invoice rule, D3-m7). |
| D-7 | Wrong address: #5 in WAITING and CAME_BACK; charge re-run only when not paid; `promised_at` re-stored; `delivery_texts` rows **replaced, and deleted when cleared** (D3-m21); audited `delivery_address_changed` (D3-m36). |
| D-8 | A DELIVERED delivery cannot come back. |

### 3.8 Rider settlement (05 row BL-4; after the gate)

| Rule | Detail |
|---|---|
| S-1 | `SettleRider` (§6.1 #8) under `settle-rider-cash`, the caller's own open drawer shift; **caller ≠ rider** → `403 PERMISSION_DENIED { reason: 'own_request' }`. |
| S-2 | `order_ids` = the rider's deliveries OUT or DELIVERED: unpaid ones collected; paid OUT ones accepted with due 0 and marked Delivered. Came back, another rider's, cancelled → `409 DELIVERY_NOT_SETTLEABLE`. An unpaid key with **cash due 0** (fully comped) is closed without a payment line (05 zero-due close; D3-m14). `trip_ids` = his trips with a float not returned. |
| S-3 | Should = Σ **cash due** of the unpaid keys (`keyCashDue`, batched, pre-gate read BL-0) + Σ float. Short = max(0, should − given); extra = max(0, given − should). |
| S-4 | **Money identity:** per unpaid key with cash due > 0: 05 cash `AddPayment` of its **cash due** (`collected_by_staff_id` = rider, BL-2) + `CloseSplit { print_receipt: false }` (invoice at settle, owner Q3); the shifts fold adds Σ cash due. `RiderSettled { shift_id, float_minor, drawer_delta_minor = Σ float − short + extra, … }`; the shifts fold adds exactly `drawer_delta_minor` to `shift_id`. Expected cash moves by **given**. One settlement slip prints (bill printer; none → skipped). |
| S-5 | **Pre-checks** before writing: every unpaid key against 05's close refusals (`BUYER_ID_REQUIRED`, `DISCOUNT_PENDING`, void pending, `weight_pending`, `PAYMENT_MODE_NOT_FISCAL`, `BILL_SPLIT_INVALID`) via 05 export `closeBlockers(tx, bill_keys)` (pre-gate read BL-0) → `409 DELIVERY_NOT_SETTLEABLE { order_id, state, blocker }`, nothing written. **Buyer ID (owner 12-Q14, D3-B2):** never taken at intake; when a key needs one, the cashier captures or waives it at the desk through 05's existing path, then settles. |
| S-6 | **Threshold per rider per business day (owner 12-Q16, D3-M18):** short > 0 needs `short_reason_code`. If the rider's Σ short of the business day **including this one** > `short_threshold` → without a permit: settles nothing, raises `rider_short`, returns `{ pending }`. The rider keeps the cash until approval (owner 12-Q17). The cashier may withdraw and re-count. An open `rider_short` for any of the same keys or trips → `409 DELIVERY_SETTLE_PENDING` (dedupe on the rider, not on the id sets; D3-m5). |
| S-7 | **The manager decides** in the answer: `AnswerRequest.decision_values: { book_as_owed: boolean }` (row D-1 b; D3-M6). `RiderShortApproved { alert_id, rider_staff_id, requester_id, shift_id, order_ids, trip_ids, given_minor, should_minor, short_minor, book_as_owed, business_date }`. Re-send with `short_approval_alert_id` must match rider, requester, sets and given; recomputed should / short equal; unused; same business day → else `DELIVERY_PERMIT_INVALID` / `RIDER_SHORT_APPROVAL_STALE`. |
| S-8 | **Short ledger (owner 12-Q13, D3-B1)** — 12's own, no 05 petty change: `book_as_owed` → `RiderShortBooked { receivable_id, settlement_id, rider_staff_id, amount_minor, alert_id, business_date }` → `rider_receivables` (open amount). **`RepayRiderShort`** (§6.1 #9; `settle-rider-cash`, caller ≠ rider, caller's drawer shift, cash, any amount ≤ open, any shift and day) → `RiderShortRepaid { receivable_id, repayment_id, amount_minor, shift_id }`, which the 05 shifts fold adds **+amount** to `shift_id` (row BL-4). **`WriteOffRiderShort`** (§6.1 #10; `close-shift-for-others`, allowed, caller ≠ rider; reason code + note) → `RiderShortWrittenOff { receivable_id, amount_minor, reason_code, has_note }`, no cash. Not owed → a recorded loss (`RiderSettled.short_minor`); drawer variance 0 by design. |
| S-9 | Extra → recorded, in the drawer. |
| S-10 | A DELIVERED unpaid key closed at the desk directly is refused while frozen (CH-5) — the desk settles it through `SettleRider` (with the rider) or after a came-back. (v0.4's "desk close settles it" applies only to a reopened `via 'desk'` key.) |
| S-11 | **Bounds:** ≤ 30 keys, ≤ 30 trips. Handler statements: reads 9 (id reuse, rider, keys + states, `keyCashDue`, `closeBlockers`, trips, permit, open requests, day's Σ short) + per unpaid key `AddPayment` ≤ 7 + `CloseSplit` ≤ 18 + slip 2 + texts 1 → **≤ 12 + 25n**; pinned for n = 1 and 3; `test:perf` at n = 30 on the pilot box (D3-M13). |

### 3.9 Day close (owner Q4, 12-Q2, 12-Q15)

- Unbilled deliveries block via 05's `unbilled_orders`; force = `CarryOverOrders`; carried rows keep their date; the Z marks them carried.
- **12's guard** (after 05's): a **paid CAME_BACK whose return is not yet approved** blocks `409 DAY_CLOSE_BLOCKED { reason: 'delivery_return_pending', orders }`; **no force** (owner 12-Q15: resolve the return or re-send). Once the return is approved, a refund still owed only **warns** and shows on the Z (D3-m27).
- Warn with age: paid OUT deliveries, open floats, open `rider_short`, open rider receivables.

### 3.10 Tax and fiscal

Tax follows each line's class (items and the charge item's). `service_charge_bp.delivery` is 05's field, default 0. `fiscalize_by_order_type.delivery` default true for new docs (G1-13 supersedes 05 Q17 for own riders; BL-5). COD invoices at settle. ⚠️ **Owner action now (12-Q21):** ask the branch's tax authority (PRA in the pilot) whether invoice-at-settle is acceptable, **before the gate date**; tracked in `docs/OPEN-QUESTIONS.md`. If refused → OQ-11 fallback: the COD key is closed at dispatch against a non-fiscal "Rider to collect" mode, and `SettleRider` swaps it for cash (05 row, specified only if needed).

### 3.11 Contact and money audiences

- `OrderContactSet` of a delivery goes **only to the placer's sockets**: 02b's audience function, for an `OrderContactSet`, looks up `orders.order_type` and `placed_by_device_id` (1 read per frame, as 05's key-bill placer rule) and catch-up filters the same way (row Q-1 h; D3-M15).
- **Rider money** (`TripDispatched`, `RiderSettled`, `RiderShortBooked`, `RiderShortRepaid`, `RiderShortWrittenOff`) goes to **05's shift audience** only (the shift's owner and `close-shift-for-others` holders; `billing/index.ts:292-300`). Delivery-screen devices get a contentless **`delivery_board_changed { bill_keys }`** frame and refetch Q1 (D3-M16).
- Q1 / Q2 carry no address or phone. `eta-preview` refuses a draft with contact fields **before** logging the draft (the draft parameter is redacted with `phone` / `q`, 13 row H-1 extended to `draft`; D3-m33).

### 3.12 Races

| Race | Resolution |
|---|---|
| Two dispatchers send one delivery | `already_out` |
| Re-send while a request is open / a key half-cancelled | `cancel_pending` / `partly_cancelled` |
| A request approved while OUT | refused at apply, closed failed |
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
| 03c | `printDocument`; 05's `billPrinterFor` |
| 04 | `VoidItems` (`none` for the charge line), return-voids (V-1) |
| 05 | pre-gate reads `keyCashDue`, `deliveryChargeLocked`, `closeBlockers`, `ensureBill` delivery arm (BL-0); `AddPayment`, `CloseSplit { print_receipt: false }`, `ReturnFromInvoice`, `RecordReturnRefund`, `CarryOverOrders`, shifts fold (BL-1 – BL-5); folded: `BillOpened`, `InvoiceIssued`, `InvoiceCredited`, `ItemsReturned` |
| 13 | `customerOfPhone`, `blacklistState`, `savedAddress`, `contactVisible`, `linkCustomerAtSubmit({ known })`, `addressDrafts`, `blacklistDrafts`, `addressUsedDrafts`, `writeCustomerTexts` |
| 01a | `delivery` snapshot key (A-1) |
| 01d | kinds `blacklisted_cod`, `rider_short`; `AnswerRequest.decision_values` (D-1 b); `AlertRaised` v10 (13 D-1) |

### 4.2 Exposes

`deliveryCharge` (`@pos/domain`); `deliveryStateOf(tx, order_ids)` (1 read; 05 desk, 02b open-orders, Z); events `packages/events/src/events/delivery/*.v1.ts`; queries Q1–Q3.

### 4.3 Changes to other specs (numbers = next free at merge; each row names its target §; D3-m40)

| Row | Spec (§) | Change |
|---|---|---|
| **F-1** | Foundation §4.1, §6.2 | `stream_type` `'delivery'` (stream ids: root `order_id` for `DeliveryDetailsSet` / `DeliveryAddressSet` / `DeliveryDelivered` / `DeliveryCameBack` / `DoorPaymentRecorded` (L); `trip_id`; `settlement_id`; `receivable_id` for `RiderShortBooked` / `RiderShortRepaid` / `RiderShortWrittenOff`; `alert_id` for the permit events). §6.2 gains §9's codes (no bump needed). |
| **A-1** | 01a (delivery config, new §) | Cloud DDL (D3-M22): `delivery_settings (branch_id PK, enabled, default_charge_minor, short_threshold_minor, float_max_minor, float_chips_json, max_orders_per_trip, updated_at)` — **stored in minor units**, the owner app enters major units × 10^exponent; `delivery_areas (area_id PK, branch_id, name, travel_ms CHECK 0–7 200 000, min_order_minor NULL, served_by TEXT NOT NULL DEFAULT 'own' CHECK (served_by = 'own'), is_active, sort)`; `delivery_charge_rules (rule_id PK, branch_id, position, area_id NULL, min_amount_minor NULL, max_amount_minor NULL, charge_minor ≥ 0, CHECK (min < max when both))`; **`delivery_charge_item (tenant_id PK, item_id, name, tax_class_id NOT NULL, category_id)`** — per tenant; the category is a per-tenant system category `delivery_charge`. Routes `/v1/admin/delivery/charge-item` (tenant) and `/v1/admin/branches/:id/delivery-{settings,areas,charge-rules}`; `config_audit` entities; snapshot key `delivery` (branch settings + areas + rules + the tenant's charge item). Errors `422 DELIVERY_CHARGE_TAX_CLASS_REQUIRED`; rule bounds → `400 VALIDATION_FAILED` (path). Owner confirms the defaults on first enable. |
| **B-1** | 01b (catalogue, defaults) | `dispatch-delivery` (orders, `branch`, allowed-only); `deliver-orders` (orders, `branch`, allowed-only); `settle-rider-cash` (bills, `branch`, allowed-only, not money). **Rider role:** `roles_default_key_check` widened with `rider` (cloud, `0022` pattern), `DefaultRole.name` + seed "Rider" (`deliver-orders` only; idle TTL **4 h**, within the cloud CHECK, owner 12-Q23); `deliver-orders` added to the Manager exclusion list and the Owner seed exclusion (`default-roles.ts:35-44`); backfill + `directory_version`. Defaults: owner, manager `dispatch-delivery`, `settle-rider-cash`; cashier the same. **The three keys land in 13's task 1d** (so 13's frozen v10 list includes them; D3-M17). |
| **D-1** | 01d (kind registry, `AnswerRequest`) | (a) Kinds in the registry shape (D3-M7): **`blacklisted_cod`** — family `action`, subject stream `delivery` / root-less (`customer_id` as subject id), steps `[{ target: { kind: 'permission', permission: 'blacklist-customer' } }]`, `needs_pin: 'always'`, `answer_elsewhere: true`, closes on answer / day close, labels `alert.blacklisted_cod.card` / `.detail`, details `{ identifier: masked name, count: open_entries, date: last_at }` (no phone, no name in full; D3-m38), dedupe `blacklisted_cod:<customer>:<requester>`. **`rider_short`** — family `action`, subject stream `delivery` / `rider_staff_id`, steps permission `close-shift-for-others`, `beneficiary_staff_id` = rider, `needs_pin: 'always'`, `answer_elsewhere: true`, closes on answer / withdraw / day close, labels `alert.rider_short.card` / `.detail`, details `{ identifier: rider name, amount: short, expected_minor: should, counted_minor: given, note_ref: settlement_attempt_id }` (the reason note is readable by the approver from `delivery_texts` via `note_ref`; D3-m35), dedupe `rider_short:<rider>`. (b) **`AnswerRequest.decision_values?: { book_as_owed: boolean }`** (R29 additive on the command and its answered event) allowed only for kind `rider_short`, required when approving it; `AnswerFacts` passes it to the kind's apply (D3-M6). (c) `AlertRaised` v10 = 13 D-1 (frozen list incl. 12's three keys). |
| **Q-1** | 02b (§3.1, §3.2, §3.11, §6.x) | (a) **Hub migration rebuilding `orders`** (columns as `0013_orders.sql` + later ALTERs, CHECK `order_type IN ('dine_in','takeaway','parking','delivery')`, every index recreated, plus `orders_token_delivery (business_date, token) WHERE order_type = 'delivery'` and `orders_token_other (business_date, token) WHERE order_type <> 'delivery'` for `nextToken`; the `orders` checkpoint deleted) (D3-m16, D3-m40); (b) `nextToken` with `AND order_type = 'delivery'` / `<> 'delivery'` (two statements of the same shape, one chosen); (c) §3.1 row `delivery` (`table_key` / `bill_key` `'delivery:' + root`); `billKey()`, `additionTarget` accept delivery; the fold keeps delivery (`projection.ts:217`) and the tests pinning "delivery refused" are replaced; (d) payload §6.1 #1; `OrderContactSet` from `delivery.phone` / `customer_name`; `hashOmit` `delivery.customer_name`, `delivery.address_text`, `delivery.landmark`, `delivery.note`; (e) charge line (CH-1); (f) `LinePriceSet` + its consumers mirroring `LineWeightSet` (`orders/projection.ts:40,103`, `orders/audiences.ts:28`, `orders/open-order-bill.ts:20,40,42`, `tables/projection.ts:49,422`, `ws/point-catch-up.ts:42`, `ws/kds-catch-up.ts:80`, client refetch lists); (g) `servedDrafts` export in `orders/exports.ts`; (h) contact audience lookup + catch-up (§3.11); (i) `eta-preview` draft without contact, refused before logging; (j) annex A; (k) estimated-served tick skips delivery; (l) queued delivery submit refused on replay → Not sent; (m) `LineDetailSchema.order_type` on the wire (`ws.ts:119`) accepts delivery (D3-m39). |
| **K-1** | 03b | `allPointsReady(tx, order_ids)` (1 statement); point routing for delivery; `ROUTING_WARN_ORDER_TYPES` + delivery; identifier `DELIVERY D12`; the **Ready alert** for a delivery uses the existing step target `{ kind: 'screen_devices', screen_from_value: 'delivery' }` (no new target arm), no walk-to escalation, closed by served-at-dispatch; annex A rows. |
| **P-1** | 03c | `kitchen-delivery` golden: `DELIVERY D12`, area line, no rider line, **the customer's name is not printed** on the kitchen ticket (D3-m37); rider slip and settlement slip docs + goldens; `print/render/jobs.ts:232-236, 371` delivery identifier / who-line; unprinted rider-slip jobs purged at day close. |
| **S-1** | 05a | Screen type `delivery`; desk rail Riders when enabled; (L) `device_type 'rider'` in the hub `devices` CHECK (table rebuild). |
| **C-1** | 13 | Rider slip and `my-trips` show full address and phone for the rider's own deliveries. |
| **V-1** | 04 | Disposition `none` only for a charge line; return-voids export (refund 0, 04's dispositions) for 05's return apply; `VoidItems`, `RemoveComp` refuse with `DELIVERY_BILL_FROZEN` during the freeze; identifier arm (`voids/identifier.ts:32-37`). |
| **AU-1** | 04 | Actions + maps: `delivery_came_back`, `delivery_address_changed`, `delivery_marked_by_desk` (L fallback), `rider_settled`, `rider_short_booked`, `rider_short_repaid`, `rider_short_written_off`, `delivery_charge_set`; request pairs for both kinds. |
| **H-1** | 00 HPA | `HANDLER_CHECKED_COMMANDS` gains `MarkDeliveryDelivered`, `MarkDeliveryCameBack`, `RecordDoorPayment` (L) (`registry.ts:36`; D3-m3); the URL redaction (13 H-1) also covers `draft`. |
| **BL-0** | 05 (pre-gate: reads and a type arm, no money; D3-M8) | `BillOrderType` + `'delivery'` and the `ensure-bill.ts:23,234,373` arm; exports `keyCashDue(tx, bill_keys)` (the cash entry of `splits[].dues`, 1 statement), `deliveryChargeLocked(tx, bill_key)` (billed or live payment, 1), `closeBlockers(tx, bill_keys)` (the close refusals as codes, 1). |
| **BL-1** | 05 | `ComputeLine.discountable` everywhere (CH-3); the freeze in discount, comp, comp removal, return, reopen, payment removal, desk payment and charge paths. |
| **BL-2** | 05 | `PaymentAdded` additive `collected_by_staff_id?`. |
| **BL-3** | 05 | `RETURN_REASONS` + `delivery_came_back`, `delivery_cancelled`; request-level `disposition` from 04's set (default `wastage`); the return apply appends 04 return-voids for unserved units of a delivery. |
| **BL-4** | 05 | `SettleRider`, `RepayRiderShort` (cash in; `moneyShiftOf` with a drawer); `CloseSplit` option `print_receipt: false`; zero-due close without a payment line; `SHIFTS_EVENT_TYPES` + `TripDispatched` (−float), `RiderSettled` (+`drawer_delta_minor`), `RiderShortRepaid` (+amount); Z sections (below); the shift audience for rider money (§3.11). |
| **BL-5** | 05 | `fiscalize_by_order_type.delivery` default true for new docs; a branch whose adapter cannot credit → delivery is COD-at-door only (CH-5, §3.3). |
| **BL-6** | 05 | Billing order-type inventory, annex A. |
| **G-1** | 12 | 12's day-close guard (§3.9). |
| **ID-1** | domain / events | `Identifier` + `{ kind: 'delivery', token, date }` (`kds.ts:5-8,16`, `ws.ts:108-112`) + renderers. |

**Z report (BL-4):** **Riders** — per shift and day: floats out (by `float_shift_id`), floats returned (by `shift_id`, "from {date}" when earlier), COD collected (Σ cash due settled), short as loss, short booked as owed, **owed repaid** (by `shift_id`), **owed written off**, extra; trips, delivered, came back, average order → delivered minutes. **Delivery open** — paid OUT, paid CAME_BACK pending return, **refunds owed**, open floats with age, open `rider_short`, **open rider receivables** with age (D3-m13).

---

## §5. Data model and migrations

Hub migrations (numbers at merge; 13 takes the first free one; D3-m15): **(1)** 02b `orders` rebuild (Q-1 a); **(2)** 12's tables below; **(L)** the `devices` rebuild (S-1). No FKs. Projection **`delivery`** registered after `orders`, `billing` and `customers`, with its own event list.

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

CREATE TABLE delivery_invoices (               -- sale invoices of a key and their return credits (paid-cancel rule)
  invoice_id      TEXT PRIMARY KEY,
  bill_key        TEXT NOT NULL,
  total_minor     INTEGER NOT NULL,
  returned_minor  INTEGER NOT NULL DEFAULT 0,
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

CREATE TABLE delivery_permits (
  alert_id      TEXT PRIMARY KEY,
  kind          TEXT NOT NULL CHECK (kind IN ('blacklisted_cod','rider_short')),
  subject_id    TEXT NOT NULL,
  requester_id  TEXT NOT NULL,
  business_date TEXT NOT NULL,
  values_json   TEXT NOT NULL,
  used_by       TEXT
);

-- hub state (never reset, synced or logged; erased with the order's retention or a 13 archive of the customer — D3-m20)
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

Result: 02b's + `{ delivery: { token_label, charge_minor, promised_at, address_saved } }`. Handler statements: takeaway's + 1 customer + 0–1 blacklist + 0–1 permit + 0–1 saved address + 0–2 `addressDrafts` + ≤ 3 `delivery_texts` + ≤ 2 `customer_texts` (pinned: new customer with typed address + save; known customer with saved address; D3-m32).

**#2 `DispatchTrip`** (`dispatch-delivery`): `{ trip_id: ulid, rider_staff_id, order_ids: string[1..max], float_minor?: int ≥ 0 }`. Errors: `RIDER_INVALID` 422, `DELIVERY_NOT_DISPATCHABLE`, `FLOAT_NEEDS_DRAWER_SHIFT`, `TRIP_ALREADY_EXISTS`, 400 (count / max). Events `TripDispatched { trip_id, rider_staff_id, order_ids, float_minor, float_shift_id }` + 02b served drafts + 13 `CustomerAddressUsed`. Result `{ trip_id, printed: number }`. Statements 8 + 2n.

**#3 `MarkDeliveryDelivered`** (`checked-in-handler`: `dispatch-delivery`, or (L) the trip's rider on his listed rider device): `{ order_id, trip_id }`. Event `DeliveryDelivered { order_id, trip_id, delivered_at }` (+ audit `delivery_marked_by_desk` when the desk marks after the app ships). Result `{ changed, state }`. Statements 2. Queueable (L).

**#4 `MarkDeliveryCameBack`** (as #3): `{ order_id, trip_id, came_back_id: ulid, reason, note?: ≤ 200, blacklist?: boolean }`, `hashOmit: ['note']`. Event `DeliveryCameBack { order_id, trip_id, came_back_id, reason, has_note, came_back_at }` (+ 13 `blacklistDrafts` with a hub-minted `entry_id`). Texts: `delivery_texts (came_back_id, came_back_note)` + 13's. Statements 2 (+2 blacklist) + ≤ 2 texts. Audit.

**#5 `SetDeliveryAddress`** (`take-order`): `{ order_id, area_id, address_id?: string, address_text?: 1–200, landmark?: ≤ 100 \| null }` xor as #1, `hashOmit: ['address_text', 'landmark']`. Errors `DELIVERY_NOT_EDITABLE`, `DELIVERY_AREA_INVALID`, `CUSTOMER_ADDRESS_NOT_FOUND`. Event `DeliveryAddressSet { order_id, area_id, area_name, address_id, promised_at }` (+ `LinePriceSet { reason: 'delivery_area' }`). Texts replaced / deleted. Result `{ changed, charge_minor }`. Statements 4 + ≤ 2 texts. Audit `delivery_address_changed`.

**#6 `SetDeliveryCharge`** (`remove-service-charge`, `allowed` only — a `requires_approval` grant → 403): `{ order_id, note_id: ulid, amount_minor: int ≥ 0, reason: string(1–100) }`, `hashOmit: ['reason']`. Errors `ORDER_NOT_DELIVERY` 422, `DELIVERY_BILL_FROZEN`, `DELIVERY_CHARGE_LOCKED`. Event 02b `LinePriceSet { order_item_id, price_minor, reason: 'manager', note_id }`; text `(note_id, charge_reason)`. Result `{ changed }`. Statements 3 + 1. Audit.

**#7 `RequestBlacklistedCod`** (`take-order`): `{ customer_id }`. Not blacklisted → `{ needed: false }`; an open request for this pair → `409 DELIVERY_PERMIT_PENDING`. 01d `AlertRaised` (`blacklisted_cod`). Result `{ pending: { alert_id, sent_to } }`. Statements 3 + 01d raise.

**#8 `SettleRider`** (`settle-rider-cash`; BL-4): `{ settlement_id: ulid, attempt_id: ulid, rider_staff_id, order_ids: string[0..30], trip_ids: string[0..30], given_minor: int ≥ 0, mode_id, short_reason_code?, short_reason_note?: ≤ 200, short_approval_alert_id? }`, `hashOmit: ['short_reason_note']` (note in `delivery_texts (attempt_id, short_reason)`, readable by the approver; D3-m35). Errors per §3.8 (incl. `SHIFT_NOT_OPEN`, `FLOAT_NEEDS_DRAWER_SHIFT`, `SETTLEMENT_ALREADY_EXISTS`). Events: OUT keys `DeliveryDelivered`; per unpaid key 05 payment + close; `RiderSettled { settlement_id, rider_staff_id, shift_id, order_ids, trip_ids, should_minor, given_minor, float_minor, drawer_delta_minor, short_minor, extra_minor, short_reason_code, has_note, approval_alert_id, business_date }` (+ `RiderShortBooked`). Result `{ settlement_id, short_minor, extra_minor, receivable_id? }` or `{ pending }`. Statements ≤ 12 + 25n.

**#9 `RepayRiderShort`** (`settle-rider-cash`; BL-4): `{ repayment_id: ulid, receivable_id, amount_minor: int > 0, mode_id (cash) }`. Caller ≠ rider (403 `own_request`); caller's drawer shift; amount ≤ open → else `409 RIDER_RECEIVABLE_EXCEEDED { open_minor }`; closed → `409 RIDER_RECEIVABLE_CLOSED`. Event `RiderShortRepaid { receivable_id, repayment_id, rider_staff_id, amount_minor, shift_id }`. Statements 3. Audit.

**#10 `WriteOffRiderShort`** (`close-shift-for-others`, allowed; caller ≠ rider): `{ write_off_id: ulid, receivable_id, amount_minor: int > 0, reason_code: 'unrecoverable' \| 'left_job' \| 'other', note?: ≤ 200 }` (`other` needs the note), `hashOmit: ['note']`. Same amount errors. Event `RiderShortWrittenOff { receivable_id, write_off_id, amount_minor, reason_code, has_note }`. Statements 2 + 1 text. Audit.

**Permit events:** `BlacklistedCodApproved { alert_id, customer_id, requester_id, business_date }`; `BlacklistedCodUsed { alert_id, order_id }`; `RiderShortApproved` (S-7).

### 6.2 Approvals

| Kind | Raised by | Answerers | Approve | Reject / expiry |
|---|---|---|---|---|
| `blacklisted_cod` | #7 | `blacklist-customer` holders on listed devices | `BlacklistedCodApproved` | prepaid only; expires at day close |
| `rider_short` | #8 over the day threshold | `close-shift-for-others`; never the rider or the requester | with `decision_values.book_as_owed` → `RiderShortApproved` | nothing settled; withdraw allowed |

Permit misuse → `409 DELIVERY_PERMIT_INVALID { alert_id, reason: 'used' | 'other_requester' | 'expired' | 'not_approved' }`.

### 6.3 Queries

| # | Query | Permission | Statements | Response `data` |
|---|---|---|---|---|
| Q1 | `delivery-board` | `take-order` or `dispatch-delivery` | **4**: open keys (≤ 300, `meta.truncated` when more) ⨝ tokens; readiness batch; `keyCashDue` batch; open trips | `{ deliveries: [{ order_id, bill_key, token_label, state, area_name, pay_plan, paid, cash_due_minor, promised_at, late, ready: { points_ready, points }, rider?, trip_id?, came_back_reason? }], riders: [{ staff_id, name, out_deliveries, out_since }] }` — no address, phone, float or short |
| Q2 | `rider-cash` | `settle-rider-cash` | **4**: the rider's OUT / DELIVERED keys (≤ 60) + `area_name`; `keyCashDue` + `closeBlockers` batch; open floats; open receivables + day's Σ short | `{ riders: [{ staff_id, name, out_since, out_now, deliveries: [{ order_id, token_label, state, area_name, paid, cash_due_minor, delivered_at, blocker? }], came_back: [{ order_id, token_label, area_name, reason }], floats: [{ trip_id, float_minor, dispatched_at }], should_bring_minor, short_today_minor, receivables: [{ receivable_id, open_minor, business_date }] }] }` |
| Q3 | `my-trips` (L) | the trip's rider | **2** | §6.4 |

### 6.4 Rider app (L)

`apps/rider` (Capacitor, own package id, `app_releases`); pairing `device_type 'rider'` listed to one rider; the rider's PIN; #3 / #4 queueable and `checked-in-handler` (H-1); `X-Queued-At` ≥ `dispatched_at`; `my-trips` stored on the phone and wiped when the trip ends or on sign-out; conflicts → "The desk marked this order {state}". The dispatcher keeps the fallback (D-1).

### 6.5 Door payments (L; D3-M21)

`RecordDoorPayment { door_payment_id, order_id, trip_id, kind: 'card' \| 'qr', mode_id, reference }` (rider or dispatcher; queueable; `checked-in-handler`; `hashOmit: ['reference']`). Event `DoorPaymentRecorded { door_payment_id, order_id, trip_id, kind, mode_id }` (stream `delivery`), reference in 05 `payment_references` at settle. **Every door payment is `unverified`** (card and QR) and is verified at the desk (05 `PaymentVerified`) before the key can be settled with it; until verified, should-bring counts it as cash due. A door payment whose key is **not OUT on that trip** when it reaches the hub (came back / cancelled meanwhile) is **recorded as owed back** (`DoorPaymentOwedBack`), shown on Q2 and the day-close checklist, and refunded by the desk — never refused. Errors: `PAYMENT_MODE_INVALID`. Tests L1–L5.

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

**Design round first (owner 12-Q19; D3-M20):** the 05-desk designer draws the **Delivery New-order**, **Delivery Board** and the revised **RiderSettle** frames under `docs/design/handoff/12-delivery/`, from §6.3's data; the owner signs off before §11 task 11. RiderSettle changes: drop the house number; float rows; short-reason chips; "will be marked delivered"; blocker per row; needs-a-manager / pending / withdraw; the manager's owed-or-loss result; extra; done; header counts only OUT / DELIVERED (not came-back); the receivables strip with Repay / Write off; drop the "LATER / not in the pilot" notes (CHANGES R2-13, GAPS G-14).

| Screen | Build | Behaviour |
|---|---|---|
| Delivery — New order | P | Phone → 13 chip; saved-address picker (masked below `branch`) or New + "Save for next time" ("Address not saved — 5 already, ask a manager" when skipped); area; landmark; note; **COD pre-selected**; deliver at; charge preview; min-order warning. Send → D12. Prepaid → desk pay panel (not offered at a non-crediting branch). Not sent card on replay refusal. |
| Delivery — Board | P | Columns Cooking · Ready · Out · Delivered (to collect) · Came back; late red; riders strip; Send with rider; Delivered / Came back; Change address, Send again, Cancel (one tap raises the per-order requests or returns); refetch on `delivery_board_changed`. |
| Desk rail Riders | P (after gate) | the redesigned RiderSettle; Repay / Write off on receivables. |
| Day close | P | 05's unbilled list + Carry over; 12's return-pending block; warnings with age. |
| Rider app | L | §6.4, §6.5 |

Client order-type switches (annex A, client rows) land with task 11. Strings `delivery.*`, `rider.*`, `errors.*` in every tenant language.

---

## §9. Error catalogue additions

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
| `DELIVERY_NOT_SETTLEABLE` | 409 | `{ order_id, state, blocker? }` |
| `TRIP_FLOAT_NOT_OPEN` | 409 | `{ trip_id }` |
| `FLOAT_NEEDS_DRAWER_SHIFT` | 409 | `{}` |
| `DELIVERY_SETTLE_PENDING` | 409 | `{ alert_id }` |
| `RIDER_SHORT_APPROVAL_STALE` | 409 | `{ should_minor, short_minor }` |
| `RIDER_RECEIVABLE_EXCEEDED` | 409 | `{ open_minor }` |
| `RIDER_RECEIVABLE_CLOSED` | 409 | `{ receivable_id }` |
| `TRIP_ALREADY_EXISTS` | 409 | `{ trip_id }` |
| `SETTLEMENT_ALREADY_EXISTS` | 409 | `{ settlement_id }` |

Reused: `SHIFT_NOT_OPEN`, `PICKUP_TIME_INVALID`, `CUSTOMER_ADDRESS_NOT_FOUND`, `VALIDATION_FAILED`, `PERMISSION_DENIED`, `DAY_CLOSE_BLOCKED`, `PAYMENT_MODE_INVALID`.

---

## §10. Tests

`apps/hub/test/delivery/*.int.test.ts`; the gate overridden through deps. Test 40 = retransmit over #1–#10 (incl. different free text).

| # | Test |
|---|---|
| 1 | Gate off → `DELIVERY_DISABLED` even with the setting on; setting off → `DELIVERY_DISABLED`; both on → placed (rebuilt CHECK), D1, D2; takeaway tokens continue their own sequence |
| 2 | CR-5; the charge line at price 0 too; null station; not on ticket / Pass / engine; its category hidden from item reports; enable without a tax class → `DELIVERY_CHARGE_TAX_CLASS_REQUIRED` |
| 3 | Addition WAITING unpaid: same key / token, no charge line; dispatch requires its readiness and serves it; COLLECT includes it; a CR-4 re-run ignores it; addition when paid / OUT → `NOT_EDITABLE` |
| 4 | Saved address copied to `delivery_texts`; a later 13 edit leaves it; a masked picker copies the full text; a typed address with "Save" writes 13's `customer_texts` and the **next order's picker returns the text** (D3-M14) |
| 4b | Masked caller, customer with 5 addresses, "Save" ticked → order placed, `address_saved: false`, nothing evicted (13-Q7) |
| 5 | Area invalid → 422; address both / neither → 400; another customer's `address_id` → 404 |
| 6 | Blacklisted + COD → `PREPAID_ONLY`; prepaid → placed; prepaid at a non-crediting branch → `PREPAID_UNAVAILABLE` |
| 7 | Promise + travel; door → pickup; too early → `PICKUP_TIME_INVALID` |
| 8 | Two-point order with one point Ready → `not_ready`; no-point lines don't block |
| 9 | Prepaid unpaid → `not_paid` |
| 9b | COD paid at the desk while WAITING → travels PAID; Delivered → SETTLED `via 'prepaid'` |
| 10 | Double dispatch → `already_out`; open void request → `cancel_pending`; root cancelled with a live addition → `partly_cancelled`; blacklisted since came-back + COD unpaid → `cod_blacklisted` |
| 11 | Float without a drawer shift → `FLOAT_NEEDS_DRAWER_SHIFT` |
| 12 | A manager (no `deliver-orders` by seed) → `RIDER_INVALID`; a Rider-role holder is pickable; the seed gives Owner / Manager no `deliver-orders`; Rider idle TTL 4 h passes the cloud CHECK |
| 13 | Dispatch serves every live line of the key incl. the charge line (`servedDrafts`); Pass cleared; Ready alert (screen_devices step) closed |
| 14 | D-3 outcomes for #3 / #4 incl. SETTLED / CANCELLED → `STATE_CHANGED` |
| 15 | (L, task 12) late tap with an old `trip_id` → `STATE_CHANGED`; queued time clamped |
| 16 | Came-back blacklist rules; the note in both `delivery_texts` and `customer_texts`; `entry_id` hub-minted |
| 17 | Wrong address → change (texts replaced; cleared landmark deleted; audited) → re-send prints the new address |
| 18 | Unpaid cancel with an addition: one tap raises one request per order; all approved → both `OrderCancelled`, charge line voided `none`, due 0, CANCELLED |
| 18b | Part-paid unpaid cancel: refund the part payment first, then voids → CANCELLED |
| 19 | Paid cancel, **split bill (2 invoices)**, prepaid JazzCash: two returns, refunds by JazzCash, drawer 0; CANCELLED only after both are fully credited; a one-line return never cancels |
| 19b | Paid WAITING cancel: returns + return-voids of unserved units; Pass / KDS drop them; no `OrderCancelled` emitted |
| 19c | Reopen of a paid WAITING key (`InvoiceCredited` without `return_id`) → state unchanged, that invoice dead |
| 20 | #5 in OUT → `NOT_EDITABLE`; WAITING unpaid → re-priced; live payment → kept |
| 21 | #6: OUT → `BILL_FROZEN`; billed / live payment / comped charge → `CHARGE_LOCKED`; `requires_approval` → 403; discount leaves the charge line undiscounted |
| 22 | Rider slip fields + golden; no bill printer → `printed: 0`, dispatch commits; reprint needs `dispatch-delivery`; unprinted slip jobs purged at day close |
| 23 | Reset + replay → identical projections; `delivery_texts` untouched |
| 24 | `blacklisted_cod`: approve → COD + `Used`; each `PERMIT_INVALID` reason; `PERMIT_PENDING`; details carry no phone |
| 25 | Settle exact: 3 keys + 1 float; Δ = given; float −/+ on their shifts; settlement slip |
| 26 | Settle short 60 with reason → loss, Δ = given, variance 0 |
| 27 | Extra 50 → Δ = given |
| 28 | Rider's day: short 60 then short 60 (threshold 100) → second settle pending (day Σ 120); the rider keeps the cash; manager approves **as owed** (`decision_values`) → re-send settles, `RiderShortBooked`, receivable 60, **no drawer movement**; next day `RepayRiderShort` 20 on another shift (+20 there); manager `WriteOffRiderShort` 40 → closed; Z lines |
| 29 | Permit stale / reused; withdraw + re-count; `DELIVERY_SETTLE_PENDING` for an overlapping attempt |
| 30 | Settle with an OUT unpaid key and a paid OUT key |
| 31 | Desk `AddPayment` on a DELIVERED unpaid key → `BILL_FROZEN`; a rider-settled key reopened → stays SETTLED; float back → `TRIP_FLOAT_NOT_OPEN` |
| 32 | Statements pinned: #2 n = 1, 3, 10; #8 n = 1, 3; 31 keys → 400 |
| 33 | Day close: unbilled → 05 refusal; `CarryOverOrders` passes, date kept; paid CAME_BACK pending return → `delivery_return_pending`; after approval → warning, Z "Refunds owed"; paid OUT, open float, open receivable → warnings |
| 34 | Board: 4 statements at 150; `truncated` past 300; no address / phone / money; Delivered column; `late`; `delivery_board_changed` triggers refetch |
| 35 | `rider-cash`: should = Σ cash due + Σ float; blockers; receivables; `short_today_minor` |
| 36 | No delivery frame carries an address, phone or note; `OrderContactSet` of a delivery reaches only the placer (live and catch-up); `eta-preview` with a phone → 400 and the logged URL is redacted; rider money only on shift-audience sockets |
| 37 | Reused client ids |
| 38 | WAITING unpaid cancel: nothing cooked → stage-1 incl. charge; cooked → voids incl. charge |
| 39 | (task 11) queued delivery submit refused on replay → Not sent |
| 40 | Retransmit #1–#10 incl. different free text |
| 41 | Settle pre-check: `BUYER_ID_REQUIRED` → `NOT_SETTLEABLE { blocker }`; captured or waived at the desk → settles; the intake payload has no buyer field (strict Zod refuses one) |
| 42 | Own settle / repay / write-off → `403 own_request` |
| 43 | Freeze: discount, comp, comp removal, void, return, reopen, payment removal, desk payment on an OUT key → `BILL_FROZEN`; an approval during the freeze closes as failed; after CAME_BACK allowed |
| 44 | Service charge 0 by default; tax by line classes; fiscal flag honoured at settle |
| 45 | Z Riders and Delivery open rows (§4.3) incl. repaid, written off, refunds owed, floats from an earlier day |
| 46 | `ORDER_NOT_DELIVERY`; #7 `{ needed: false }`; #2 over max → 400; #8 without a drawer shift; `SHIFT_NOT_OPEN` on #8 |
| 47 | Thresholds stored in minor units scale by 10^exponent (3-decimal tenant) |
| 48 | P-1 goldens (no customer name on the kitchen ticket); K-1 routing warning |
| 49 | Cash due vs balance: cash rounding on + a part wallet payment → should-bring = cash due; the settle's close passes with variance 0 |
| 50 | Zero-due (fully comped) unpaid key → settled without a payment line |
| 51 | `AnswerRequest.decision_values` refused on other kinds, required for `rider_short` approve |
| E1 | e2e `12-delivery` (kiosk, en + ur) |
| L1–L5 | (L) app taps queued / clamped; `checked-in-handler` lets the trip's rider and the dispatcher (fallback, audited); door payment unverified until the desk verifies; door payment after a cancel → owed back; QR / card references |

**Acceptance:** G1-1 (8–17); G1-2 (5); G1-3 (6, 9, 25, L3); G1-4 – G1-6 (L1, L2); G1-7 (8–12); G1-8 (25, 30, 35); G1-9 (26, 28, 29); G1-10 (16–19c, 38); G1-11 (6, 24); G1-12 (E1); G1-13 / G1-14 (2, 20, 21, 44); G1-15 (7, 20); G1-16 (33); G1-19 (11, 25); G1-20 (1); D0 (1); D1 (2–7); D2 (6, 9); D3 (8, 13, 48); D4 (10–13, 22); D5 (14–19c); D6 (25–31); D7 (44); D8 (33); D9 (38); D10 (45); runs 1–3 owner answers (§12.2 rows → 12, 28, 25, 33, 2, 20, 19, 30, 28, 33, 19, 47, 12/42, L1, 17, 43, 36, 44, 21, 28, 41, 33, 28, 28, L2, §8, 1, §3.10, §8, 12) (D3-m31).

---

## §11. Build order (13's tasks 1–9 first; tasks 9–10 after the gate)

1a. Codes §9 + `errors.*`. 1b. (done in 13 task 1d) the three permission keys; here: the Rider role seed, Manager / Owner exclusions, TTL. 1c. F-1 stream; ID-1. 1d. D-1 kinds (`apps/hub/src/delivery/kinds.ts`) + `AnswerRequest.decision_values`; AU-1 + `apps/hub/src/delivery/audit-map.ts`; H-1.
2a. 01a A-1 cloud DDL + `modules/delivery-settings` + snapshot. 2b. Owner pages (plain kit forms).
3. `deliveryCharge` + unit tests.
4. **P** event schemas + fixtures (L events in task 12; D3-m29); 02b `LinePriceSet`.
5. 02b Q-1 (a), (b): `orders` rebuild + tokens.
6. Hub migration + `delivery` projection (tests 23, 19c).
7a. **05 BL-0** (pre-gate reads + `BillOrderType` arm).
7b. 02b Q-1 (c)–(m): delivery submit behind the gate (tests 1–7, 4b, 36) — **Cross**.
8. Commands #2–#7, permits, texts, 03b K-1, 03c P-1, 04 V-1 (tests 8–14, 16–18b, 20–22, 24, 37, 38, 46 (excl. #8), 48).
9. **After the gate:** 05 BL-1, BL-2, BL-3, BL-5, BL-6; 12's guard (tests 19, 19b, 33, 43, 44).
10. **After the gate:** 05 BL-4: #8 – #10, shifts fold, Z, Q2, shift audience; **flip the gate default** (tests 25–32, 35, 41, 42, 45, 46 (#8), 49–51).
11. **Design round signed off**, then client: 05a S-1, Delivery tab, desk Riders (E1, 39).
12. **L:** rider app, L events, `my-trips`, door payments, S-1 `device_type` (15, L1–L5).

---

## §12. Done, decisions, deferred, fix maps

### 12.1 Definition of Done

Every §10 test passes once with its number (gate + `lane-e2e`); handler counts pinned; fixtures and goldens; §4.3 rows applied with "⚠️ Changed by 12"; strings; the tax-authority answer and the lead's gate date recorded in `docs/OPEN-QUESTIONS.md`; the design round signed off; owner dry run: 10 phone orders, 3 trips, an addition, an unpaid cancel, a paid split-bill came-back refund by mode, a wrong-address re-send, a day's shorts crossing the threshold booked as owed, repaid in part next day and the rest written off, carry-over at day close.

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
| `settle-rider` | command (05) | `settle-rider-cash` | 25–32, 41, 42, 46, 49–51 |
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
| OQ-5 | short threshold 100 major (per rider per day, 12-Q16) |
| OQ-6 | riders hold a PIN, unused in the pilot |
| OQ-7 | float from the caller's drawer shift |
| OQ-8 | COD paid at the desk before dispatch travels as paid |
| OQ-9 | `rider_short` answerers `close-shift-for-others` |
| OQ-10 | carried rows keep their date |
| OQ-11 | invoice-at-settle refused by the authority → "Rider to collect" close at dispatch |
| OQ-12 | `SetDeliveryCharge` managers only |
| OQ-13 | one charge line per root, price ≥ 0 |
| Run 1 Q1–Q8 | PIN; receivable no drawer movement; invoice at settle; `CarryOverOrders`; charge as a system line; re-run on area change while unpaid; paid came-back refunds the charge; settle may include OUT |
| Run 2 12-Q1 – Q12 | manager decides owed / loss; day close (now 12-Q15); refund by mode; float 2 000; Rider-role picker, no self-settle; L slice; address change before re-send; freeze once OUT; contact to the placer; tax = fiscal flag + charge class; gate date; OQ-11 / 12 / 13 |
| **12-Q13** | rider short = **12's own ledger**; repay on any shift in parts; manager writes off the rest; on the Z |
| **12-Q14** | buyer ID at the desk at settle (or waived there), never at intake |
| **12-Q15** | paid came-back blocks day close until the return is approved; then refund owed only warns; a non-crediting branch → delivery COD-at-door only |
| **12-Q16** | short threshold per rider per business day |
| **12-Q17** | the cash stays with the rider until approval |
| **12-Q18** | dispatcher fallback stays after the rider app, audited |
| **12-Q19** | the 05-desk designer draws the delivery screens; owner sign-off before task 11 |
| **12-Q20** | the lead gives the merge date by 8 Dec 2026; hard cut-off 31 Jan 2027 |
| **12-Q21** | ask the tax authority now, before the gate date |
| **12-Q22** | COD pre-selected on New order |
| **12-Q23** | Rider idle TTL 4 h |

### 12.3 Deferred until needed

Live tracking, maps, distance pricing (06); aggregators, partner fleets (`served_by` reserved), online ordering; time / day / tag rules; delivery menu prices; status page / SMS; per-rider performance reports (07).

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

### Annex A — order-type inventory decisions

| Site | Decision for `delivery` |
|---|---|
| `orders/projection.ts:217, 247-248` | keep delivery; `billKey()` `'delivery:' + root` |
| `orders/commands/submit-order.ts:84` (addition target type gate) | accept a delivery root (§3.3 additions) |
| `orders/commands/submit-order.ts:108` (pickup gate) | accept `pickup_at_ms` for delivery (from `deliver_at_ms`) |
| `orders/commands/submit-order.ts:173` (token gate) | per-type sequence (Q-1 b) |
| `orders/commands/submit-order.ts:230` (contact source) | `delivery.phone` / `customer_name` |
| `orders/commands/submit-order.ts:246-247, 295` | contact; no token slip for delivery |
| `orders/build-submit.ts:60` (pickup only for takeaway) | allow delivery; and the null-station charge line |
| `orders/exports.ts:340` `priceCartDraft` | include |
| `orders/queries/eta-preview.ts:212` | delivery pickup bounds |
| `orders/queries/open-orders.ts:227` (`'all'` = takeaway + parking) | `'all'` includes delivery; a `delivery` filter value added |
| `orders/open-order-bill.ts:40,42` | include delivery (desk sees re-prices via `LinePriceSet`) |
| `orders/commands/request-unpaid-handover.ts` | exclude (delivery never hands over unpaid at a counter) |
| `0029_orders_takeaway.sql:24` | not used for delivery |
| `billing/commands/ensure-bill.ts:23, 234, 373` | BL-0 arm; keyLabel `DELIVERY D12` |
| `billing/print/ready-times.ts:48,67-69` | exclude |
| `billing/commands/close-split.ts:265,618`, `billing/print-docs.ts:166`, `billing/print-cart-check-bill.ts:32,50,134,149`, `billing/print-check-bill.ts:224` | identifier `DELIVERY D12`; check bill allowed |
| `apps/hub/src/billing/queries/desk-money.ts:238`, `billing/queries/reports.ts:271-272`, `billing/queries/open-bills.ts:656`, `billing/queries/bill.ts:704`, `billing/money-flags.ts:179` | label `DELIVERY D12`; include |
| `billing/unsent.ts:8` | delivery paid-first |
| `packages/domain/src/kds.ts:5-8,16`, `packages/events/src/ws.ts:108-112, 119` | ID-1; wire `order_type` |
| `kds/details.ts:136-137`, `kds/commands/ready.ts:114,137-141`, `kds/commands/handover.ts:77-82` | identifier; Ready via `screen_devices`; no counter hand-over |
| `kds/order-screens.ts:9,40`, `kds/exports.ts:19`, `ws/kds-audiences.ts:53`, `ws/point-catch-up.ts:519` | include on Pass / point screens |
| `kds/bag-ready.ts:143` | already excludes delivery; verify by test 13 |
| `print/render/jobs.ts:232-236, 371` | identifier; who-line without the customer's name |
| `voids/identifier.ts:32-37`, `voids/lanes/handover-close.ts:19` | identifier; no hand-over close |
| `auth/device-upgrade.ts:30-32`, `auth/approve-pairing-request.ts:271` | no default screens for delivery |
| client (~140 hits / ~50 files) | task 11, after the design round |
