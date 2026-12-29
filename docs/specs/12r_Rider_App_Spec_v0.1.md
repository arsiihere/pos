# 12r Rider App — Module Spec

## §1. Header

| | |
|---|---|
| Module | 12r Rider App: a separate Android app for the restaurant's own riders, door payments, and 13's `ArchiveCustomer` (the "L" slice of 12, task 12) |
| Version | **v0.1 DRAFT** (2026-12-29), for hostile review. Not approved |
| Inherits | Shared Standards from **Foundation v1.22** §6; not redefined here |
| Depends on | 12 Delivery v1.7; 13 Customers v1.2; 05 v1.0.103; 05a v1.0.16; 05b v1.0.3 (patterns only); 00 HPA v1.25; 01a v2.23; 03c; 04 |
| Replaces | 12 v1.7 §6.4, §6.5 and tests L1 – L5 |
| Stories | `docs/stories/12-g1-decisions.md` G1-3 – G1-6, G1-9; gap list `docs/plans/12r-rider-app-gaps.md` (R-n) |
| Base | `module-02b-tk` @ `b81710504`. Other specs' versions and migration numbers = next free at merge |
| Rigor | T2 |

### In scope

`apps/rider` (own package id); pairing; the trip on the phone without a signal; Delivered / Came back by the rider; door payments by wallet and card with an optional picture; what the cashier sees at RiderSettle; APK updates; `rider.yml`; `ArchiveCustomer` with the address erase.

### Out of scope

GPS, maps, live tracking, cloud relay, iPhone, Play Store, partner fleets, order alerts by push, a rider's own short / debt view, part cash and part wallet on one delivery, reading a card or wallet payment automatically (Paymob, Raast), settling on a tablet.

The pilot does not wait for this app: the paper slip and the dispatcher's buttons (12-Q18) cover every step.

---

## §2. What must not change

- A door payment is **not a 05 payment** until `SettleRider` (12 §6.5, D4-m14). Until then, no bill, shift or invoice changes.
- An unticked door payment counts as **cash the rider owes** (D4-m14). Every short goes to a manager (12-Q37 of 2026-12-19).
- The dispatcher's #3 / #4 stay, audited (12-Q18).
- 12 D-2, D-3, D-8 and the freeze CH-5 stand. `SettleRider`'s money identity (S-4) stands.
- Dispatch never waits for a phone or a printer.
- Customer contact and rider money never go into events (12 §3.11, §7).

---

## §3. Decisions and rules

### 3.1 Owner rulings (2026-12-29)

| # | Ruling | Effect |
|---|---|---|
| **12-Q53** | The app runs on the rider's **own phone or a restaurant phone**; each restaurant chooses | RP-2 |
| **12-Q54** | **Card at the door is allowed.** Replaces "not card" in 12-Q37 of 2026-12-08 (the slip's door prices), S-12's `card_mode` refusal, R-6 and DB-1 | DP-1, DP-2 |
| **12-Q55** | The rider **may take a picture** of the customer's payment screen. **Reading taken:** the number and the picture are both optional for the rider; the cashier still needs a number before the payment counts | DP-4, DP-5 |

### 3.2 The app

| ID | Rule | Prevents |
|---|---|---|
| RA-1 | **The screens are inside the APK.** Only data comes from the hub. (05b loads its page from the hub; that cannot work here.) A screen change is a new APK | A blank app when Android restarts it on the road |
| RA-2 | **Native code owns the trip, the queue and all hub calls** (Kotlin; app-private SQLite; OkHttp). The web screens only show state and send taps through `RiderNative` (§8.2) | A paused WebView that neither fetches nor sends |
| RA-3 | **A foreground service polls `my-trips` every 10 s** while a rider is signed in and the hub answers; else it probes `/health` every 15 s on a staff Wi-Fi. No socket and no 01d alert kind | The rider leaving with a locked phone that never got the trip |
| RA-4 | A new trip posts one notification with sound: "Trip saved: 3 stops". Lock screen shows the count only, never a name or address | Contact on a lock screen |
| RA-5 | **Hub calls are bound to the Wi-Fi network** (`ConnectivityManager`, `TRANSPORT_WIFI`, the network's socket factory) | Android sending hub calls over mobile data when the staff Wi-Fi has no internet |
| RA-6 | Every tap is written to the database **before** the screen says "Saved" | A lost tap when the app is killed |
| RA-7 | `allowBackup=false`; device and session tokens in encrypted storage; cleartext HTTP only to the paired hub address | Tokens or addresses leaving the phone |
| RA-8 | English and Urdu, light theme, large targets. Addresses stay as typed (English) | |

### 3.3 Pairing and people

| ID | Rule |
|---|---|
| RP-1 | Pairing is 05a's request flow, drawn natively by the app: hub address → `POST /pair/requests` with `hardware_hint: 'rider'` → code on screen → a person with hub access approves on `/admin/approve`. An approval as any other type is refused by the app ("Approve this phone as a Rider phone") |
| RP-2 | A `rider` device is always **`listed`**, with **1 – 20 people**, each a rider by 12 R-1. One person = the rider's own phone; several = a restaurant phone. `everyone`, screens, `point_id` and `station_id` → `400`. The profile stores `screens: []` |
| RP-3 | A directory change that empties the list **revokes** the device (as a `phone`, 05a M-5). A person who stops being a rider can no longer sign in |
| RP-4 | A `rider` device may call **only**: `/pair/*`, `/auth/pin`, `/auth/logout`, the roster of its own people, `my-trips`, `MarkDeliveryDelivered`, `MarkDeliveryCameBack`, `RecordDoorPayment`, the picture upload, `/app/android/*`, `/health`. Anything else, admin included → `403 DEVICE_TYPE_NOT_ALLOWED`. One allow-list checked in the command route, the query route and admin sign-in |

### 3.4 Sign-in and the road

| ID | Rule |
|---|---|
| RS-1 | The PIN is checked by the hub, so it is asked only when the hub answers |
| RS-2 | **With a trip on the phone the app opens straight to it, without a PIN**, also when the session has ended |
| RS-3 | Session length is the Rider role's 4 h. When the hub answers `SESSION_EXPIRED`, the queue waits and the app asks for the PIN: "Enter your PIN to send 3 taps" |
| RS-4 | A queued tap belongs to the rider who made it and is sent **only under his session**, oldest first, one at a time, with the same `command_id` on every try. It has no age limit |
| RS-5 | Sign-out is refused while his taps are unsent: "2 taps are not sent yet". On a restaurant phone another listed rider may still sign in; the first rider's taps stay stored under his name, his customers' details are wiped, and the taps go at his next sign-in |
| RS-6 | If he never signs in again, the counter marks the orders. His taps then answer "same" or `DELIVERY_STATE_CHANGED`, and close (RC-3) |

### 3.5 The trip on the phone

| ID | Rule |
|---|---|
| RT-1 | The phone shows the amounts it got at the last fetch. While the hub answers, each poll refreshes them. At settle the desk's fresh amount wins (S-12) |
| RT-2 | **Order of stops** = dispatch order; the rider may open any stop |
| RT-3 | **Customer details of a stop** (name, phone, address, landmark, note) are wiped when its outcome is accepted by the hub, on a confirmed revoke, and at the latest **12 h after dispatch**, whether or not the hub answers |
| RT-4 | After the last stop, "Hand in at the counter" shows cash to bring = Σ cash of the stops he marked cash + change money, plus bags to bring back. It is cleared when `my-trips` no longer returns the trip |
| RT-5 | A tap may be undone for **10 s**: it is stored at once, and sent only after the 10 s. Later corrections are the desk's |

### 3.6 Outcomes from the rider (changes 12 #3, #4)

| ID | Rule |
|---|---|
| RC-1 | **Who:** the caller holds `dispatch-delivery` (as built), **or** the device is a `rider` device **and** the caller is the trip's rider **and** he holds `deliver-orders`. Else `403` |
| RC-2 | **When:** `delivered_at` / `came_back_at` = the tap's time, limited to `[dispatched_at, now]`. The phone sends hub time: its clock offset is measured from `my-trips.now_ms` on each fetch |
| RC-3 | A refused tap leaves the queue and becomes a card that the rider must close: "D12: the counter marked this Delivered". Already the same outcome → closed silently |
| RC-4 | The rider's Came back has a reason and, for Other, a note. `blacklist` and `ask_blacklist` from a rider device → `400`; the counter does that |
| RC-5 | When the desk settles an OUT key first, a later Delivered answers "same" and a later Came back is refused (D-3). RiderSettle warns before that: a rider with a rider phone and OUT keys shows "Owais's phone has not sent these yet. Ask him to open the app." The cashier may go on |
| RC-6 | **Audit:** `DeliveryDelivered` and `DeliveryCameBack` gain optional `by: 'rider' \| 'desk'`. `delivery_marked_by_desk` is written for `by: 'desk'` from #3 / #4. `SettleRider`'s own Delivered carries no `by` |

### 3.7 Door payments

| ID | Rule |
|---|---|
| DP-1 | **Branch setting `door_card_enabled`** (delivery settings, default **off**). Off → everything is as today. On → active modes of kind `card` pass `doorModes` under the same tests as wallets (tax rate set; authority code when fiscalized) |
| DP-2 | With it on, the card price prints on the rider slip and the delivery bill, shows on Q2 `door_dues` and on the phone, and S-12 accepts the mode (`card_mode` is returned only when the setting is off). Prices come from `dues_by_mode`; **no tax rule changes here** |
| DP-3 | On Delivered for an unpaid order the phone asks **"How did they pay?"**: Cash Rs 1,740 / JazzCash Rs 1,580 / Card Rs 1,580. Cash sends #3 only. Another mode sends #16 and then #3. No part payments |
| DP-4 | For a non-cash mode he may add the **number**, a **picture**, both or neither. The picture comes from the camera or the phone's photo picker (no storage permission) |
| DP-5 | **RiderSettle lists each door payment** with mode, amount, number and "See picture". The cashier types or corrects the number and ticks **Checked**. Only ticked ones enter #8 as `door_paid`. Unticked → cash due, with the line "Not checked: Owais must bring Rs 1,740" |
| DP-6 | **One live door payment per delivery.** A new one replaces the earlier one until the settle |
| DP-7 | **The desk changed the order first.** #16 is accepted while the key is OUT or DELIVERED and unpaid on that trip. If the desk already marked it Came back or Cancelled, the payment is still **recorded**, marked `unmatched`, and shown on RiderSettle and as a day-close **warning**: "D12: JazzCash Rs 1,580 taken at the door, but the order came back". If it is sent again and settled, the payment is offered there. No refund command here; a refund is cash, by the desk's existing paths. (Replaces §6.5's `DoorPaymentOwedBack`.) A SETTLED key → `409 DELIVERY_STATE_CHANGED` |
| DP-8 | A paid order never asks for payment; #16 on it → `409 DELIVERY_STATE_CHANGED` |

### 3.8 Pictures

| ID | Rule |
|---|---|
| PH-1 | The phone shrinks the picture to at most 1,280 px and 400 KB, as JPEG, and removes its metadata (location included) before storing it |
| PH-2 | It is sent after #16 is accepted. A failed picture never blocks #16, #3 or the settle; the cashier sees "Picture not sent yet" |
| PH-3 | One picture per door payment; a new one replaces it. The hub accepts JPEG only (checked by its first bytes), at most 512 KB, only from the rider who recorded the payment, until the settle |
| PH-4 | Files live in `data_dir/door-photos/<door_payment_id>.jpg`: never in events, the cloud or the nightly backup. Missing file → "Picture not available" |
| PH-5 | Who sees it: `settle-rider-cash` holders. Kept **30 days**, then deleted by the maintenance sweep; deleted at once by `ArchiveCustomer` |

### 3.9 Races

| Race | Resolution |
|---|---|
| Lost answer, tap sent again | same `command_id` → stored answer |
| Desk and rider mark the same order | first wins; D-3 (RC-3) |
| Re-sent on a new trip, then an old tap arrives | other `trip_id` → `DELIVERY_STATE_CHANGED` |
| #16 refused, #3 waiting behind it | #3 is still sent; the refusal is its own card |
| Undo during send | not possible: unsent for 10 s (RT-5) |
| Settle open on the desk while a door payment lands | #8 names the `door_payment_id` it ticked; superseded → `409 DELIVERY_NOT_SETTLEABLE { blocker: 'door_payment_changed' }`, and Q2 is read again |
| Two riders, one phone | RS-5; entries carry `staff_id` |
| Revoked phone on the road | keeps working until it meets the hub, then wipes; RT-3 limits it to 12 h |

---

## §4. Contracts

### 4.1 Consumes

12: `doorModes`, `SettleRider`, delivery projection, `delivery_texts`; 05: `keyCashDue`, `addPaymentInTx`; 05a: pairing, profiles, `checkDeviceAccess`; 13: exports, `blacklist-customer`; 00: command, query and app-release routes, session sweeper.

### 4.2 Exposes

`my-trips`, #16 `RecordDoorPayment`, `DoorPaymentRecorded`, `eraseCustomerDoorPhotos(customer_id)`.

### 4.3 Changes to other specs (R26; applied in plan phase 0, each target's next version)

| Row | Target | Change |
|---|---|---|
| H-1 | 00 | `CommandDef.queuedFloor?: 'session' \| 'handler'` (default `session`, as built). `handler`: the route passes `min(now, X-Queued-At)` without the session-start limit, and the handler sets the lower bound. Used by #3, #4, #16 only |
| H-2 | 00 | `CommandCtx.actor.deviceType`; the RP-4 allow-list |
| H-3 | 00 | `app_releases` per app (§5): the hub picks `staff` or `rider` from the caller's device type; `app-release add / mark-good --app rider` (default `staff`); `--stage` must name a device of that app; pruning is per app; files in `apk/rider/` |
| A-1 | 05a | `device_type 'rider'` (Annex A); RP-2, RP-3; approve page and devices list gain "Rider phone" |
| D-1 | 12 | §6.4 / §6.5 → this spec; #3, #4 rules RC-1 – RC-6 and `queueable`; R-6, DB-1, S-12, Q2 for DP-1, DP-2, DP-5; #8 `door_paid[].door_payment_id?`; day-close warning DP-7; Z "paid at door — {mode}" |
| S-1 | 01a | `door_card_enabled` in delivery settings: cloud column, owner page switch, optional snapshot key (absent = false) |
| C-1 | 13 | L-5 / L4 `ArchiveCustomer` built, calling `eraseCustomerDeliveryTexts` and `eraseCustomerDoorPhotos` |
| U-1 | 04 | Audit: `door_payment_recorded`; `delivery_marked_by_desk` by RC-6; map for `customer_archived` |

---

## §5. Data model

```sql
-- hub migration (a): foreign keys off, as 0027
-- devices rebuilt: device_type CHECK + 'rider'; every other column, CHECK and row unchanged
-- pair_requests rebuilt: hardware_hint CHECK + 'rider'

-- app_releases rebuilt; existing rows become app = 'staff'
CREATE TABLE app_releases (
  app              TEXT    NOT NULL CHECK (app IN ('staff','rider')),
  version_code     INTEGER NOT NULL,
  version_name     TEXT    NOT NULL,
  sha256           TEXT    NOT NULL,
  staged_device_id TEXT,
  added_at         INTEGER NOT NULL,
  PRIMARY KEY (app, version_code)
);

-- hub migration (b)
CREATE TABLE delivery_door_payments (          -- projection `delivery`
  door_payment_id TEXT    PRIMARY KEY,
  bill_key        TEXT    NOT NULL,
  root_order_id   TEXT    NOT NULL,
  trip_id         TEXT    NOT NULL,
  rider_staff_id  TEXT    NOT NULL,
  mode_id         TEXT    NOT NULL,
  amount_minor    INTEGER NOT NULL CHECK (amount_minor >= 0),   -- the hub's price for that mode when recorded
  state           TEXT    NOT NULL CHECK (state IN ('live','unmatched','replaced','settled','not_counted')),
  recorded_at     INTEGER NOT NULL
);
CREATE UNIQUE INDEX delivery_door_payments_open
  ON delivery_door_payments (bill_key) WHERE state IN ('live','unmatched');   -- DP-6, Q2, #8

CREATE TABLE door_payment_proofs (             -- hub state: never reset, synced or logged
  door_payment_id TEXT PRIMARY KEY,
  reference       TEXT,
  photo_at        INTEGER                      -- null = no picture
);
CREATE INDEX door_payment_proofs_photo ON door_payment_proofs (photo_at) WHERE photo_at IS NOT NULL;  -- PH-5
```

Fold: `DoorPaymentRecorded` closes the key's open row as `replaced`, then inserts the new one (`unmatched` when the event says so). `TripDispatched` on the key makes `unmatched` → `live`. `RiderSettled` listing the key → `settled` when its id is in the event's optional `door_payment_ids`, else `not_counted`.

Cloud: `door_card_enabled BOOLEAN NOT NULL DEFAULT false` on the delivery settings table of `0036`.

**Phone:** `trip` (JSON per trip, `staff_id`, `dispatched_at`), `queue` (`command_id`, `staff_id`, `type`, `payload`, `queued_at`, `send_after`, `state`), `photo` (file, `door_payment_id`, `sent_at`), `notice` (refused taps).

---

## §6. Commands, events, queries

### 6.1 #3 `MarkDeliveryDelivered`, #4 `MarkDeliveryCameBack` (changed)

Payloads unchanged. Script: (1) RC-1; (2) read the key (as built); for the rider arm `key.rider_staff_id = caller`; (3) D-2, D-3; (4) time by RC-2; (5) event with `by`. Now `queueable`, `queuedFloor: 'handler'`. Statements unchanged. Errors as built.

### 6.2 #16 `RecordDoorPayment`

`checked-in-handler` (RC-1), device session, `queueable`, `queuedFloor: 'handler'`, `hashOmit: ['reference']`.

```ts
{ door_payment_id: ulid, order_id: string, trip_id: string, mode_id: string,
  reference?: string /* trim, 1–40 */ }
```

1. RC-1.
2. Read the key with its open door payment and whether the id exists (1). Unknown order → `422 ORDER_NOT_DELIVERY`. Same id and same order → `{ changed: false }`; same id, other order → `409 DELIVERY_ID_ALREADY_EXISTS`.
3. Other trip, SETTLED, or paid → `409 DELIVERY_STATE_CHANGED { state }`. CAME_BACK / CANCELLED on this trip → `unmatched`.
4. Mode in `doorModes` and not cash, else `422 PAYMENT_MODE_INVALID { mode_id }` (0).
5. `keyCashDue` for the mode's amount (1).
6. Write `door_payment_proofs` (1). The number is not held to the mode's pattern here; the settle does that.
7. Append `DoorPaymentRecorded`.

Result `{ changed, state: 'live' | 'unmatched', amount_minor }`. Handler statements 3.

### 6.3 Event

`DoorPaymentRecorded { door_payment_id, order_id, trip_id, rider_staff_id, mode_id, amount_minor, unmatched, has_reference, recorded_at, by }`: stream `delivery`, id = root `order_id`; audience 05's shift audience rule for managers and cashiers with `settle-rider-cash`; contentless `delivery_board_changed` as other delivery events.

### 6.4 #8 `SettleRider` (changed)

`door_paid[]` gains `door_payment_id?`. When sent: it must be the key's open row, else `409 DELIVERY_NOT_SETTLEABLE { blocker: 'door_payment_changed' }`. `reference` stays required, and wins over the rider's. The amount stays the fresh `dues_by_mode` due. `RiderSettled` gains optional `door_payment_ids: string[]`. +1 statement when any id is sent.

### 6.5 Picture

- `POST /delivery/door-payments/:id/photo` — device session, `rider` device, `image/jpeg`, body limit 512 KB. (1) proof row and its rider = caller, state `live` or `unmatched`, else `404 DOOR_PAYMENT_NOT_FOUND`; (2) first bytes, else `422 DOOR_PHOTO_INVALID`; (3) temp file, then rename; (4) `photo_at`. Repeat → replaces, `200`. Over the limit → `413 PAYLOAD_TOO_LARGE`.
- `GET /delivery/door-payments/:id/photo` — `settle-rider-cash`; `image/jpeg`, `Cache-Control: no-store`; none → `404 DOOR_PAYMENT_NOT_FOUND`.

### 6.6 Q3 `my-trips`

Rider device, rider's session, `deliver-orders`. Does not count as activity. Trips of the caller with any key OUT, or DELIVERED and not settled, or a float not returned (≤ 10 trips, ≤ 60 stops).

```json
{ "now_ms": 1798500000000,
  "trips": [{ "trip_id": "01J…", "dispatched_at": 1798499000000, "float_minor": 100000,
    "stops": [{ "order_id": "01J…", "token_label": "D12", "state": "out",
      "customer_name": "Omar", "phone": "03001234567", "area_name": "Lake View",
      "address_text": "Tower 2, Flat 504", "landmark": "Lift on the left", "note": "Call at the gate",
      "promised_at": 1798502000000, "items": [{ "qty": 2, "name": "Chicken Karahi Half" }],
      "paid": false, "dues": [{ "mode_id": "CASH", "label": "Cash", "kind": "cash", "due_minor": 284000 }],
      "pays_with_minor": 300000, "change_minor": 16000,
      "door_payment": null }] }] }
```

Name, phone, address, landmark, note and items only for `out` stops. Statements ≤ 5, fixed for any number of stops: trips + keys + orders; texts; lines; `keyCashDue`; open door payments.

### 6.7 Q2 `rider-cash` (changed)

Per rider `has_rider_phone` (memory). Per delivery `door_payment?: { door_payment_id, mode_id, amount_minor, reference, has_photo }`; per rider `unmatched_door_payments[]` with token and state. +1 statement (6).

### 6.8 `ArchiveCustomer` (13 L4, as specified in 13 L-5)

In one transaction: `CustomerArchived`; the fold wipes name, phones, addresses, birthday; `customer_texts` rows deleted; `eraseCustomerDeliveryTexts`; `eraseCustomerDoorPhotos` clears `photo_at` and `reference`, and the files go after commit (the sweep removes any file without a row). A customer with a delivery not SETTLED / CANCELLED → `409 CUSTOMER_HAS_OPEN_DELIVERY`, because the rider still needs the address. Audit `customer_archived`. Client: Manager tools → Customers, with a confirm naming what is erased and that it cannot be undone.

---

## §7. Cross-cutting

| Item | Rule |
|---|---|
| Update | As 05b M-15: checked after each reconnect and hourly; `sha256`; same signing key. Installed only with no open trip, an empty queue and no unsent picture. These phones are not managed, so Android asks the rider each time |
| Close / revoke | `DEVICE_REVOKED` or `DEVICE_TOKEN_INVALID` on an HTTP answer → wipe token, trips, queue and pictures, and return to pairing. No answer never wipes |
| CI | `.github/workflows/rider.yml`: paths `apps/rider/**`, `apps/client/src/features/rider/**` and itself; one job: build the web bundle, Gradle unit tests, debug APK; secrets `RIDER_RELEASE_*`; releases `rider-dev`, `rider-lane`, `rider-release-<run>`. The bundle's own tests run in `gate.yml` |
| Package id | `pk.arifchatkhara.rider`; code namespace `pos.rider` |
| Logs | order id, command type and code only; never a phone, address, number or picture |

---

## §8. Client contract

### 8.1 Screens (390 wide; en + ur)

| Screen | Frame | Content |
|---|---|---|
| Hub address, pairing code, PIN | to draw | 05b M-16's messages; roster of the phone's own people |
| No trip | to draw | "No trip yet. Keep this phone on the restaurant Wi-Fi." |
| Next stop | RiderStop | by-time, token, name, items, address, landmark, note, Collect, Give back; Call; Couldn't deliver; Delivered. A paid stop shows PAID |
| How did they pay? | to draw | one button per `dues` row with its amount; then number and picture, both skippable |
| What happened? | RiderWhy | five reasons; Other opens a note |
| Stops | RiderList | stops left, "Saved on this phone", no-signal strip, Undo for 10 s |
| Trip finished | RiderEnd | RT-4; wallet and card payments listed under it as "not cash" |
| Counter changed this | to draw | RC-3 card |

Before the client batch the owner signs off the missing frames on the delivery canvas. RiderSettle's door payment row, its picture view and the "phone has not sent" line are drawn there too.

### 8.2 `RiderNative`

`state()` and event `state` (one object: people, session, trips, queue, notices, network, version); `setHub`, `pair`, `signIn`, `signOut`, `deliver({ order_id, mode_id, reference? })`, `cameBack({ order_id, reason, note? })`, `undo(command_id)`, `takePhoto` / `pickPhoto(door_payment_id)`, `closeNotice(id)`, `call(order_id)` (opens the dialler; no call permission), `installUpdate`. A camera capture is written down before the camera opens, so it survives the app being killed.

The screens are a separate entry in `apps/client` (`features/rider/`), copied into `apps/rider` at build. For tests and Chrome QA a browser stand-in for `RiderNative` runs the same screens against a real hub. It tests **screens and hub rules only**; the real queue, Wi-Fi and restart behaviour are proved by Gradle tests and on a phone (§10.3).

---

## §9. Error catalogue additions

| Code | Status | Details |
|---|---|---|
| `DOOR_PAYMENT_NOT_FOUND` | 404 | `{ door_payment_id }` |
| `DOOR_PHOTO_INVALID` | 422 | `{}` |
| `CUSTOMER_HAS_OPEN_DELIVERY` | 409 | `{ order_id }` |

New `blocker` value `door_payment_changed` on `DELIVERY_NOT_SETTLEABLE`.

---

## §10. Tests

### 10.1 Hub (gate)

| # | Test |
|---|---|
| R1 | (L1) #3 / #4 / #16 queued: time kept; before `dispatched_at` → raised to it; future → now; **a session started after the tap does not move the time**; staff commands keep the session limit |
| R2 | (L2) RC-1: trip's rider on a rider phone passes; another rider, the same rider on a tablet without the grant, a rider phone without `deliver-orders` → 403; the dispatcher passes and is audited; settle writes no such audit row |
| R3 | Desk first, then rider: same → `changed: false`; other → 409; old trip → 409; after settle → same / 409 |
| R4 | RC-4 blacklist flags from a rider phone → 400 |
| R5 | RP-1 – RP-4: approve with 1 and 3 people; a non-rider, `everyone`, screens → 400; emptied list → revoked; every registered command and query **enumerated**, all but the allow-list → 403 |
| R6 | (L3) #16: live, replaced, retransmit, id reuse, cash mode, inactive mode, card with the setting off / on; amount = `dues_by_mode`; 3 statements |
| R7 | (L3) Settle: ticked with id → 05 payment with the cashier's number; unticked → cash due, `not_counted`; replaced meanwhile → `door_payment_changed`, nothing written; money identity holds with cash + wallet + card in one settle |
| R8 | (L4) Unmatched after Came back and after Cancel: recorded, on Q2, day-close warning; re-sent → live → settled |
| R9 | (L5) Card: slip, delivery bill, Q2 and phone show the same price; setting off → goldens byte-identical to today |
| R10 | Picture: accept, replace, not JPEG, too large, other rider, after settle; GET needs the permission; 30-day sweep; nothing in events or backup |
| R11 | `my-trips`: only own trips; contact only on `out` stops; ≤ 5 statements for 1, 10 and 60 stops; polling does not keep the session alive |
| R12 | `app_releases` migration keeps the tablet's rows and staging; the two apps never see or prune each other |
| R13 | Migration keeps every device, profile and open pairing request |
| R14 | `ArchiveCustomer`: 13 L-5's list, address texts and pictures gone; open delivery → 409; twice → `changed: false`; projection rebuild gives the same result |
| R15 | Projection rebuild of door payments from events alone |

### 10.2 App

Gradle: tap stored before "Saved"; order; one at a time; retry with the same id; session expiry waits; other rider's session never sends; undo inside 10 s; 12 h wipe; clock offset after a reboot; revoke wipes, no answer does not; update window. Client: each screen en + ur; `12r-rider.spec.ts` with the stand-in: dispatch → trip → cash, wallet, came back → settle with ticks.

### 10.3 By hand, on two phones (one Android 14 or newer, one low-cost brand)

M1 phone locked in a pocket at dispatch → trip saved within 15 s. M2 mobile data on, staff Wi-Fi without internet → hub calls still work. M3 app killed on the road → trip and taps still there. M4 camera opened, app killed, picture kept. M5 out for 5 h, back, PIN, right times on the board. M6 restaurant phone passed between two riders. M7 update offered only after the trip.

---

## §11. Build order

0. Owner approval; §4.3 rows applied as version bumps; codes and strings.
1. Hub migration (a), `device_type 'rider'` (Annex A), allow-list (R5, R13).
2. H-1, H-2; #3 / #4 (R1 – R4). 3. `my-trips` (R11).
4. Migration (b), #16, event, fold, Q2, day-close warning (R6, R8, R15). 5. #8 and RiderSettle (R7).
6. `door_card_enabled`, slips (R9). 7. Pictures (R10). 8. H-3 (R12). 9. `ArchiveCustomer` (R14).
10. Missing frames signed off. 11. `apps/rider` native core and `rider.yml`. 12. Screens, stand-in, e2e. 13. QA loop, then §10.3.

Steps 1 – 9 do not wait for the frames.

---

## §12. Done and open

**Done:** R1 – R15, Gradle and client tests green; §10.3 recorded; QA round closed; owner dry run: one trip with cash, JazzCash with a picture, card, and one came back, settled to the rupee.

**Endpoint checklist:** `mark-delivery-delivered`, `mark-delivery-came-back` (R1 – R4); `record-door-payment` (R6, R8); `settle-rider` (R7); `rider-cash` (R7, R8); `my-trips` (R11); photo POST / GET (R10); `/app/android/*` (R12); `archive-customer` (R14).

**Taken without asking, for the owner to change:** pictures kept 30 days; customer details off the phone 12 h after dispatch at the latest; `door_card_enabled` is off until a restaurant switches it on; a rider cannot see his own short or debt in the app.

**Deferred:** live status over the cloud; blacklist from the phone; a refund command for DP-7; rider reports (07).

### Annex A — places that list device types

`devices` and `pair_requests` CHECKs; `DeviceType` (`packages/domain/src/enums.ts`); `DevicePaired` v1 enum (additive value); `approve-pairing-request.ts` payload and page (`KIND_KEY`, `KIND_ICON`, `profileForKind`, `suggestDeviceName`); `pair-requests.ts` hint; `staff-session.ts` `LOGIN_TYPES` (+ rider); `admin-session.ts`, `recovery-link.ts` (**not** rider); `pin.ts` `checkDeviceAccess`; `apply-directory.ts` empty list; `staff-roster.ts`; `app-update/routes.ts`, `cli.ts`; `admin/page.ts` groups and icons; `screensOffered` (→ none); `SetDeviceProfile` validation; `alerts/routes.ts`, `alert-sockets.ts`, `bindings.ts` (**not** rider); `open-shift.ts`, `tables/queries.ts` (**not** rider). Re-grep at build.
