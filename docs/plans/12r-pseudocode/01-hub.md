# 12r pseudocode 1: the hub (steps 1 – 9)

Rules: spec `12r_Rider_App_Spec_v0.9.md`. `// n` after a read = its statement count. `refuse X` = `throw new DomainError('X', …)`. Money logic is **not** repeated here: it is runnable in [`door-money.mjs`](door-money.mjs).

---

## Step 1. Devices, sign-in, allow-list

### 1.1 Migration (a)  `db/migrations/<next>_rider_device.sql`

```
foreign keys off (as 0027)
devices, pair_requests: new table with 'rider' in the CHECK → INSERT … SELECT every column → drop → rename → same indexes and triggers
app_releases: the §5 table → copy with app = 'staff' → drop → rename
PRAGMA foreign_key_check must be empty
```

### 1.2 The allow-list  `auth/rider-allow-list.ts` (new, a leaf: imports nothing of the hub)

```
RIDER_ROUTES   = { 'POST /auth/pin', 'POST /auth/logout', 'GET /queries/:resource', 'POST /commands/:name',
                   'GET /app/android/latest', 'GET /app/android/:file',
                   'POST /delivery/door-payments/:id/photo' (step 7), 'POST /delivery/track' (step 15) }
RIDER_QUERIES  = { 'staff-roster', 'my-trips' (step 4) }
RIDER_COMMANDS = { 'mark-delivery-delivered', 'mark-delivery-came-back' (step 2), 'record-door-payment' (step 3) }

riderMayCall(method, routeUrl, params) → boolean
  key = method + ' ' + routeUrl
  if key not in RIDER_ROUTES → false
  if routeUrl = '/queries/:resource' → params.resource in RIDER_QUERIES
  if routeUrl = '/commands/:name'    → params.name in RIDER_COMMANDS
  true
```

`requireDevice` (`auth/guards.ts`), after `request.device` is set:

```
if device.device_type = 'rider' and not riderMayCall(request.method, request.routeOptions.url, request.params)
    refuse DEVICE_TYPE_NOT_ALLOWED { device_type: 'rider', allowed: the other types }
```

*Why here:* every device route passes `requireDevice`, admin routes too, so a new route is closed for riders without anybody remembering. *Test R5 reads* `listRouteGuards(app)` *and both registries, never a hand list.*

`/ws`: in both accept paths, `if device_type = 'rider' → close 4403`.

### 1.3 Idle pause  `auth/session-store.ts` `idlePause.boot`

```
rows = SELECT device_id FROM devices WHERE revoked_at IS NULL AND device_type <> 'rider'
```

Nothing else: `contact`, `flush`, `isPaused` and `overCap` read the map, and a rider phone is never put in it (only `socketOpened` adds one, and it has no socket).

### 1.4 Pairing

```
POST /pair/requests          hardware_hint enum + 'rider'
GET  /pair/requests/:id      approved answer + tenant_id, branch_id          // GAP P-16: the app builds its own command envelopes
ApprovePairingRequest        device_type enum + 'rider'
   superRefine for 'rider': access must be 'listed'; staff_ids 1–20 required; screens, point_id, station_id must be absent
   handler for 'rider':
      each staff_id: in the directory, else 404 STAFF_NOT_FOUND
                     requireRider(ctx, staff_id)  (dispatch-trip.ts), else RIDER_INVALID
      events DevicePaired { device_type: 'rider' }, DeviceProfileSet { access: 'listed', staff_ids, screens: [], point_id: null, cause: 'approved' }
SetDeviceProfile
   device is 'rider': same checks; its type never changes; no other device can become one → 400 VALIDATION_FAILED
applyToDeviceProfiles        `left.length === 0 && (row.device_type === 'phone' || row.device_type === 'rider')` → revoke
```

### 1.5 Sign-in  `auth/staff-session.ts` `POST /auth/pin`

```
LOGIN_TYPES + 'rider' (and the `allowed` list of its refusal)
checkDeviceAccess(...)                                             as today: only the phone's own people
if rider device and directory.resolve(staff_id, 'deliver-orders').grant ≠ 'allowed'
    refuse PERMISSION_DENIED { permission: 'deliver-orders' }     // before argon2, and again inside the writer
checkPin → openStaffSession(takeover)                             as today: DEVICE_SESSION_ACTIVE when another rider is signed in
answer + for a rider device: relay: null                          // step 18 fills it
```

**Tests first:** R5, R13, R16.

---

## Step 2. Queued time, #3, #4, #18, the bag

### 2.1 Migration (b): the first SQL block of §5 without `app_releases`, then `DELETE FROM projection_checkpoints WHERE name = 'delivery'`

### 2.2 `commands/route.ts` `queuedAtOf`

```
if def.queueable ≠ true or the header is missing / not digits → null
raw = Number(header)
if def.queuedFloor = 'handler' → return min(now, raw)                             // no session limit
return clamp(raw, session.started_at − 120 000, now)                              // as today
register(): queuedFloor 'handler' without queueable → throw at boot
CommandCtx.actor + deviceType (from request.device)
```

### 2.3 Who may mark  `delivery/commands/mark.ts`

```
grantOf(ctx) →
   if resolve(staff, 'dispatch-delivery') = allowed → 'desk'
   if ctx.actor.deviceType = 'rider' and resolve(staff, 'deliver-orders') = allowed → 'rider'
   else refuse PERMISSION_DENIED { permission: 'dispatch-delivery' }

tapTime(ctx, k) → clamp(ctx.queuedAt ?? now, k.dispatched_at ?? now, now)
```

### 2.4 #3 `MarkDeliveryDelivered { order_id, trip_id, rider_said?, after_came_back? }`

```
by = grantOf(ctx)                                    // 0
if rider_said present and by ≠ 'rider' → 400;  if after_came_back and by ≠ 'desk' → 400
k = keyOf(order_id)                                  // 1   (its SELECT + rider_staff_id, came_back_at)
if k.trip_id ≠ trip_id → DELIVERY_STATE_CHANGED      // compared BEFORE the rider, RC-1
if by = 'rider' and k.rider_staff_id ≠ staff → PERMISSION_DENIED

if after_came_back and k.state = 'came_back':
    if an order of the key is cancelled, or a request on the key is open → DELIVERY_STATE_CHANGED     // +1, dispatch-trip's `request_open` SQL
    event DeliveryDelivered { …, by, after_came_back: true, delivered_at: k.came_back_at }
    return { changed: true, state: paid ? 'settled' : 'delivered' }

outcomeGate(...)                                     as today → 'same' answers { changed: false }
event DeliveryDelivered { order_id, trip_id, delivered_at: tapTime, by, rider_said? }
```

### 2.5 #4 `MarkDeliveryCameBack`

```
by = grantOf(ctx); by = 'rider' and (blacklist or ask_blacklist present) → 400
trip, then rider, then outcomeGate as #3
event + by; came_back_at = tapTime;  the rest as today
```

### 2.6 #18 `ConfirmBag { order_id, trip_id, here, note? }`  (`checked-in-handler`; add to `HANDLER_CHECKED_COMMANDS`, GAP P-4)

`Hub.confirmBag` in `door-money.mjs`, with:

```
here = true  → needs dispatch-delivery
here = false → needs close-shift-for-others (allowed) and a note → delivery_texts (order_id, 'bag_note')
```

### 2.7 Folds  `delivery/projection.ts`

`TripDispatched`, `DeliveryDelivered`, `DeliveryCameBack`, `DeliveryBagChecked`: `Hub.fold`. Two traps in today's code:

- The `DeliveryDelivered` fold returns unless the state is `out`. It must also accept `after_came_back` from `came_back` (GAP P-5), and then clear `came_back_reason`, `came_back_id`, `came_back_at`.
- `by` is missing on every old event: treat it as `desk`, so an old Came back has `bag = 'here'`.

### 2.8 Guards while the bag is not checked

```
requireDeliveryNotFrozen (billing/delivery-locks.ts and voids/delivery.ts), and the remove-line path of an uncooked order:
   SELECT + k.bag;  frozen = … or (k.state = 'came_back' and k.bag = 'waiting')
```

RC-9 and a re-send do not pass these guards, so they stay possible.

**Tests first:** R1 – R4, R8d, R18.

---

## Step 3. Door payment events, folds, #16

All of it is in `door-money.mjs`: `Hub.fold`, `recordDoorPayment`. The hub adds:

```
#16 RecordDoorPayment: device type 'rider' and deliver-orders, else 403; delivery_trips.rider_staff_id = staff in the trip read
   mode: in settings.payment_modes, active or not; payment_class 'cash' or unknown → 422 PAYMENT_MODE_INVALID
   the id already on another order → 409 DELIVERY_ID_ALREADY_EXISTS
   reference_key = 05 referenceKey(reference)
one read (1):  SELECT k.state, k.trip_id, paid, t.rider_staff_id, the row by (bill_key, trip_id), the row by id, the newest delivery_settled_orders
one write (1): door_payment_proofs, only when a number was given
```

**Cancelled keys (GAP P-5).** Three places cancel a key, and `healFoodCounts` does it in one UPDATE without `setState`. So one statement runs after each of them:

```
unmatchCancelled(tx) = UPDATE delivery_door_payments SET state='unmatched', reason='cancelled', owed_to='customer'
                       WHERE state='live' AND bill_key IN (SELECT bill_key FROM delivery_keys WHERE state='cancelled')
```

**Move ids (GAP P-18).** `rider_receivable_moves.move_id` for `covered`, `lifted`, `returned` = the event's id + kind, so a rebuild writes the same rows.

**Tests first:** R6, R15.

---

## Step 4. What the phone and the counter read

### 4.1 Q3 `my-trips`  `delivery/queries/my-trips.ts`

`defineQuery({ resource: 'my-trips', sessionKind: 'device', session: 'required', deviceTypes: ['rider'], countsAsActivity: false })`

```
staff = ctx.session.staff_id;  deliver-orders allowed, else 403
T = trips of staff where a key is OUT, or (DELIVERED and not settled), or float > 0 and not returned
    joined with their keys and root orders; ≤ 10 trips, ≤ 60 stops, dispatch order            // 1
outIds = roots with state OUT on that trip
texts  = delivery_texts of outIds (address_text, landmark, note)                              // 1
lines  = orderLines(outIds)                                                                   // 1
dues   = keyCashDue(bill_keys of unpaid keys) → filtered by doorModes(now)                    // 1
doors  = delivery_door_payments of these keys and trips (state, mode)                         // 1
returned = DoorPayments with to_rider_minor > 0, returned to staff in the last 7 days         // 1
remember in memory: phoneHasTrip.add(staff, trip_id)                                          // Q2 `phone_has_trip`
stop = { order_id, token_label, state, paid, sent_again: key has more than one delivery_trip_orders row, dues, door_payment, … }
       + name, phone, area, address, landmark, note, items ONLY when state = 'out'
```

### 4.2 Q2 `rider-cash` + `door-payments`

```
KEYS    + k.rider_said, k.bag, k.trip_id
DOORS   (+1) = door payments of these keys, plus every owed one of the rider; number and has_photo from door_payment_proofs
EXTRA   in the same statement (UNION ALL): free delivery_extra_cash per order
MONEY   open = amount − repaid − written off − covered, only lifted_at IS NULL;  the short's LEFT JOIN … AND v.kind = 'short'   // GAP P-14
should_bring −= min(cash due, free extra) per order
```

**Every reader that must change with the new receivables** (grep `rider_receivables`): `rider-cash.ts` MONEY; `rider-shorts.ts` RECEIVABLE (`open_minor` − covered; a lifted one → `RIDER_RECEIVABLE_CLOSED`); `shift.ts` RIDER_OF_SHIFT (written off only `kind = 'short'`); `delivery-report.ts`; the day close.

**Tests first:** R11, R8 (reads).

---

## Step 5a. #8 `SettleRider`

Order inside today's handler (`delivery/commands/settle.ts`); the money itself = `Hub.settle`.

```
1  today's checks 1–2 (id, keys OUT / DELIVERED of this rider)
2  NEW  a came-back key of this rider with bag = 'waiting' → DELIVERY_NOT_SETTLEABLE { blocker: 'bag_not_checked' }       // +1, with free extra
3  NEW  open door rows of the keys (+1): one not in door_payments_seen → 'door_payment_changed'
4  keyCashDue(keys, { extra_mode_ids: modes of door_paid })                                                              // B-3
5  door_paid checks, in this order: key in this settle and unpaid → mode exists (active not required) → card only if door_card_enabled
   or the row is a rider's → tax rate set → DP-9 → DP-5 rider_said_cash → seen ≥ due → numberCountsAt, and not twice in THIS settle (GAP P-8)
6  today's S-5 blockers, fiscal choice, comp_pending, floats, own drawer shift
7  extra_used = free extra of the orders booked as cash, each ≤ that order's cash due
   should = Σ cash due + Σ float − Σ extra_used;  short / extra as today;  extra_for: Σ ≤ extra, each order his came-back or ticked here
8  today's short approval (compares the NEW should)
9  staged appends: DeliveryDelivered → per key AddPayment { door: true for a ticked one } + CloseSplit → RiderSettled (+ RiderShortBooked)
   payment_id of each key = the PaymentAdded draft's own id → RiderSettled.orders[].payment_id and door_payments[].payment_id   // GAP P-9
10 door_payment_proofs: the cashier's number for each ticked row
drawer_delta = Σ float − short + extra − Σ extra_used
```

`addPaymentInTx` with `door: true`: accepts a switched-off mode, sets `verify_state = 'unverified'` for every kind, skips its own one-day number check.

### `numberCountsAt`  `billing/number-counts.ts` (leaf: SQL only, so `billing` and `delivery` can both import it)

```
key = referenceKey(reference);  from = business date − 30 days
A = payment_references ⋈ bill_payments ⋈ shifts: this mode, 'in', not removed, date ≥ from, verification ≠ not_received, payment ≠ except.payment
B = door_return_requests: this mode, reference_key = key, row ≠ except.row, and (its alert is open, or a door payment has returned_alert_id = alert_id)
match A in memory by referenceKey; return { order label, business_date } | null
wallet: any hit → refuse.   card: a hit of the same business date → refuse; older → warning in the result
```

The counter's `AddPayment` calls it with `doorOnly: true` (B, and A's rows that have a door payment).

**Tests first:** R7, R8c, R8e, R9 (numbers), R17.

---

## Step 5b. Money back: #17, its request, the slip

- `packages/domain/src/delivery/door-money.ts` = `doorMoney` of `door-money.mjs`. **Built first**, against R8b.
- **Two commands (GAP P-4: a command has one permission):** #17 `CloseDoorPayment` = give money back, `settle-rider-cash`; `ResolveDoorPayment { door_payment_id, note }`, `close-shift-for-others`, → `DoorPaymentResolved`, the note in `door_payment_proofs`.

```
#17 handler                                                     Hub.plan, Hub.askReturn
  caller ≠ the rider; own open drawer shift (moneyShiftOf, cash)
  p = plan(target)         null → { changed: false }
  door_return_requests ← { alert_id, … }                       // the number waits here; nothing in the alert
  alerts.raise('door_payment_return', subject order root, values { target ids, shift_id, to, cash_minor, ask_whose, requester_id }, dedupe by target)

kind 'door_payment_return'  delivery/kinds.ts                   Hub.approve
  right holders of close-shift-for-others, needs_pin always, answer_elsewhere; joins MANAGER_REQUEST_KINDS
  apply(ctx, answer) is READ-ONLY and runs twice (before the PIN and inside the write), so:                             // GAP P-1
     no id may be minted, nothing written; every draft carries alert_id, DoorPaymentRecorded too                       // GAP P-2
     p = plan(target, cash_whose = answer.decision_values?.cash_whose)
     the asking shift closed → SHIFT_NOT_OPEN;  p.ask_whose → 400;  other payee or amount → DELIVERY_STATE_CHANGED
     returns [DoorPaymentRecorded?] + DoorPaymentReturned { alert_id, … }
  the number is NOT moved on approval: the fold writes returned_alert_id, and numberCountsAt joins it to door_return_requests
  reject / withdraw / obsolete write nothing: the closed alert alone makes the number free again
  door_return_requests rows older than 31 days: maintenance sweep

AnswerRequest (01d)                                                                                                    // GAP P-3
  decision_values = { book_as_owed } | { cash_whose: 'customer' | 'rider' }; each kind declares its own; RequestAnswered's schema too
requests-to-answer: number, seen, picture flag, what the rider tapped, and doorMoney's two amounts, only on rows I may answer
shift close: closePettyRequests' filter + kind 'door_payment_return' (values.shift_id)
shifts fold: DoorPaymentReturned → − cash_minor on shift_id
PrintDoorReturnSlip: §6.4a
```

**Tests first:** R8b, then R8.

## Step 5c. `VerifyPayment`

`Hub.verify` and the `PaymentVerified` fold. The hub adds: the judge ≠ who ticked it (as built); `reason_code` stays required for *not received*; `found` writes 05's `payment_references` (its number replaces the old one) and, with a door row, that row's proof. Readers of `cashier_from` / `cashier_until`:

```
notReceivedOfShift(s)  = Σ where cashier_from ≤ COALESCE(s.closed_at, ∞) and (cashier_until IS NULL or cashier_until > s.closed_at)
afterCloseOfShift(s)   = + where cashier_from > s.closed_at and cashier_until IS NULL
                         − where cashier_from ≤ s.closed_at and cashier_until > s.closed_at
```

**Tests first:** R9b.

---

## Step 6. Settings and the card price

```
cloud 0036: §5's columns;  DeliverySettingsBody + five optional fields; service: tracking on needs both coordinates → 400
snapshot `delivery` + the five keys only when set (an old hub ignores them; absent = off)
doorModes(billing, now, { card: branchConfig().delivery.door_card_enabled })  → kind 'card' passes with the wallets' tests
slips.ts: the card price joins the merged price lines;  with the setting off, goldens are byte-identical (R9)
```

## Step 7. Pictures  `delivery/door-photos.ts`

```
POST /delivery/door-payments/:id/photo    device-session; content type parser image/jpeg, bodyLimit 512 KB
  row = proof + door payment; none, or rider ≠ session staff → 404
  first bytes FF D8 FF, else 422 DOOR_PHOTO_INVALID
  write <id>.jpg.tmp, fsync, rename;  then photo_at in the writer
GET: settle-rider-cash or close-shift-for-others, else 403; no-store
sweep (maintenance hour): photo_at older than 30 days → photo_at = null, delete the file; delete every file without a row
```

`:id` is matched against `ULID_RE` before it touches a path.

## Step 8. Releases  `app-update/`

`appOf(device_type)`: `tablet → 'staff'`, `rider → 'rider'`, else `DEVICE_TYPE_NOT_ALLOWED`. Every statement gets `AND app = ?`, **the inner `MAX(version_code)` too**. Files: `apk/<n>.apk` stays for staff, `apk/rider/<n>.apk` for the rider. CLI `--app rider|staff` (default staff); `--stage` must be an unrevoked device of that app's type; prune per app.

## Step 9. `ArchiveCustomer`

The event schema and audit labels exist; **the customers projection has no fold for it** (GAP P-15).

```
handler: blacklist-customer on a listed device
  already archived → { changed: false }
  open blacklist entry → CUSTOMER_BLACKLISTED
  a key of his not settled / cancelled → CUSTOMER_HAS_OPEN_DELIVERY { order_id, reason: 'open' }
  a door payment unmatched, or owed > 0, or its return request open → … { reason: 'door_payment' }
  came_back_ids = every DeliveryCameBack event of his roots (events table, stream 'delivery')     // a re-send clears the id on the key
  delete customer_texts of the customer, his addresses, his entries
  eraseCustomerDeliveryTexts: address_text, landmark, note, bag_note of his roots; came_back_note of came_back_ids
  eraseCustomerDoorPhotos: proofs → reference, reference_key, photo_at = null;  tx.onCommit → delete the files
  door_return_requests of his roots → reference, reference_key = null
  event CustomerArchived { customer_id, reason }
fold: customers.name = null, archived_at; delete customer_phones, customer_addresses rows; birthday null; keep blacklist rows
```

**Tests first:** R9, R10, R12, R14.
