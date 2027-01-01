# 12r Rider App — Module Spec

## §1. Header

| | |
|---|---|
| Module | 12r Rider App: a separate Android app for the restaurant's own riders, door payments, and 13's `ArchiveCustomer` (the "L" slice of 12, task 12) |
| Version | **v0.4 DRAFT** (2026-12-29), for hostile review. On v0.3 (which the owner did not approve, asking for this first): **live location, GPS trail and online sync** (owner 12-Q58): §3.10 – §3.12, §5.2, §6.9 – §6.12, §8.3 and the rows marked v0.4 |
| Inherits | Shared Standards from **Foundation v1.22** §6; not redefined here |
| Depends on | 12 Delivery v1.7; 13 Customers v1.2; 05 v1.0.104; 05a v1.0.16; 05b v1.0.3 (patterns only); 00 HPA v1.25; 01a v2.23; 03c; 04 |
| Replaces | 12 v1.7 §6.4, §6.5 and tests L1 – L5 |
| Stories | `docs/stories/12-g1-decisions.md` G1-3 – G1-6, G1-9; gap list `docs/plans/12r-rider-app-gaps.md` (R-n) |
| Base | `module-02b-tk` @ `b81710504`. Other specs' versions and migration numbers = next free at merge |
| Rigor | T2 |

### In scope

`apps/rider` (own package id); pairing; the trip on the phone without a signal; Delivered / Came back by the rider; door payments by wallet and card with an optional picture; what the cashier sees at RiderSettle; APK updates; **(v0.4)** the rider's live position, the trail recorded without internet, and taps that reach the counter over mobile data; `rider.yml`; `ArchiveCustomer` with the address erase.

### Out of scope

Routes and arrival times by road, address search on a map, a tracking link for the customer, sharing a position between riders, iPhone, Play Store, partner fleets, order alerts by push, a rider's own short / debt view, part cash and part wallet on one delivery, reading a card or wallet payment automatically (Paymob, Raast), settling on a tablet.

The pilot does not wait for this app: the paper slip and the dispatcher's buttons (12-Q18) cover every step.

---

## §2. What must not change

- A door payment is **not a 05 payment** until `SettleRider` (12 §6.5, D4-m14). Until then, no bill, shift or invoice changes.
- An unticked door payment counts as **cash the rider owes** (D4-m14). Every short goes to a manager (12-Q37 of 2026-12-19).
- The dispatcher's #3 / #4 stay, audited (12-Q18).
- 12 D-2, D-3, D-8 and the freeze CH-5 stand. `SettleRider`'s money identity (S-4) stands.
- Dispatch never waits for a phone or a printer.
- Customer contact, payment numbers and pictures never go into events; rider amounts do, for the audience of 12 §3.11 only.

---

## §3. Decisions and rules

### 3.1 Owner rulings (2026-12-29)

| # | Ruling | Effect |
|---|---|---|
| **12-Q53** | The app runs on the rider's **own phone or a restaurant phone**; each restaurant chooses | RP-2 |
| **12-Q54** | **Card at the door is allowed.** Replaces "not card" in 12-Q37 of 2026-12-08 (the slip's door prices), S-12's `card_mode` refusal, R-6 and DB-1 | DP-1, DP-2 |
| **12-Q55** | The rider **may take a picture** of the customer's payment screen. **Reading taken:** the number and the picture are both optional for the rider; the cashier still needs a number before the payment counts | DP-4, DP-5 |
| **12-Q56** | Money taken at the door that is owed back is returned **in cash after a manager approves** | DP-10, #17 |
| **12-Q57** | A blacklisted customer **cannot be archived**; a manager lifts the blacklist first | §6.8 |
| **12-Q58** | **The app also works online:** the counter sees where a rider is when a customer calls. With his internet off, the phone keeps recording, and the restaurant later sees where he went, where he stopped and for how long, and where each delivery was marked. **Reading taken from the lead's proposal:** only during a trip; kept 30 days; the past trail for managers only | §3.10 – §3.12 |

### 3.2 The app

| ID | Rule | Prevents |
|---|---|---|
| RA-1 | **The screens are inside the APK.** Only data comes from the hub. (05b loads its page from the hub; that cannot work here.) A screen change is a new APK | A blank app when Android restarts it on the road |
| RA-2 | **Native code owns the trip, the queue and all hub calls** (Kotlin; app-private SQLite; OkHttp). The web screens only show state and send taps through `RiderNative` (§8.2) | A paused WebView that neither fetches nor sends |
| RA-3 | **A foreground service** keeps contact while a rider is signed in. **Path 1, staff Wi-Fi:** `my-trips` every 10 s. **Path 2 (v0.4), any internet:** the relay (§3.11), `my-trips` every 60 s while a trip is open. Path 1 is always tried first; `/health` is probed every 15 s on Wi-Fi. It takes from 05b (M-4 – M-6, M-20): type `specialUse`, wake lock, Wi-Fi lock, exact-alarm watchdog, restart after boot and update, and the first-run permission steps; **v0.4** adds type `location` (GT-2). The locks are held only while signed in on the hub's Wi-Fi, or while a trip is open | The rider leaving with a locked phone that never got the trip |
| RA-4 | A new trip posts one notification with sound: "Trip saved: 3 stops". Lock screen shows the count only, never a name or address | Contact on a lock screen |
| RA-5 | **Direct hub calls are bound to the Wi-Fi network** (`ConnectivityManager`, `TRANSPORT_WIFI`, the network's socket factory). Relay calls use whatever internet the phone has | Android sending hub calls over mobile data when the staff Wi-Fi has no internet |
| RA-6 | Every tap is written to the database **before** the screen says "Saved" | A lost tap when the app is killed |
| RA-7 | `allowBackup=false`; device and session tokens in encrypted storage. Android's cleartext setting is fixed at build time, so **the app's own HTTP client** refuses any address but the paired one and the relay's `https` address, which the hub gives at sign-in. Once per Wi-Fi connection, and again after a failed call, `/health` must return the paired `branch_id` before any token is sent | Tokens or addresses leaving the phone; tokens sent to a stranger on another Wi-Fi with the same address range |
| RA-9 | The app sends **no `X-Client-Version`** on commands and queries, so 00's version guard skips it. A rider minimum is added when a release first needs one | `426` on every call: the guard runs before the device is known, so the staff minimum would hit the riders |
| RA-8 | English and Urdu, light theme, large targets. Addresses stay as typed (English) | |

### 3.3 Pairing and people

| ID | Rule |
|---|---|
| RP-1 | Pairing is 05a's request flow, on the app's own bundled screens: hub address → `POST /pair/requests` with `hardware_hint: 'rider'` → code on screen → a person with hub access approves on `/admin/approve`. An approval as any other type is refused by the app ("Approve this phone as a Rider phone") |
| RP-2 | A `rider` device is always **`listed`**, with **1 – 20 people**, each a rider by 12 R-1. One person = the rider's own phone; several = a restaurant phone. `everyone`, screens, `point_id` and `station_id` → `400`. The profile stores `screens: []` |
| RP-3 | A directory change that empties the list **revokes** the device (as a `phone`, 05a M-5). A person who stops being a rider can no longer sign in |
| RP-4 | A `rider` device may call **only**: `/pair/*`, `/auth/pin`, `/auth/logout`, the roster of its own people, `my-trips`, `MarkDeliveryDelivered`, `MarkDeliveryCameBack`, `RecordDoorPayment`, the picture upload, `/app/android/*`, `/health`. the track upload (§6.9). Anything else, admin included → `403 DEVICE_TYPE_NOT_ALLOWED`. One allow-list of routes, commands and queries, checked in the device guard (`requireDevice`), so new device routes are closed by default. `/ws` refuses a rider device in both accept paths |

### 3.4 Sign-in and the road

| ID | Rule |
|---|---|
| RS-1 | The PIN is checked by the hub **on the staff Wi-Fi only**; it never goes through the relay |
| RS-2 | **With a trip on the phone the app opens straight to it, without a PIN**, also when the session has ended |
| RS-3 | Session length is the Rider role's 4 h without a tap; polling is not activity. **Rider devices are outside 00's M95 pause and its cap** (row H-4): they never open a socket, so M95 would end every session within 15 s once the hub has been up 4 h. When the hub answers `SESSION_EXPIRED` or `SESSION_INVALID`, the queue waits and the service notifies with sound: "Enter your PIN to get trips" / "Enter your PIN to send 3 taps" |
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
| RC-1 | **Who:** the caller holds `dispatch-delivery` (as built), **or** the device is a `rider` device **and** the caller is the trip's rider **and** he holds `deliver-orders`. Else `403`. `trip_id` is compared first, so an old trip's tap gets D-2's `409`, not `403` |
| RC-2 | **When:** `delivered_at` / `came_back_at` = the tap's time, limited to `[dispatched_at, now]`. The phone sends hub time: its clock offset is measured from `my-trips.now_ms` on each fetch |
| RC-3 | **Which answers are final.** `2xx` → done. `409`, `422`, `400 VALIDATION_FAILED`, `403 PERMISSION_DENIED` → the tap leaves the queue and becomes a card the rider must close: "D12: the counter marked this Delivered". `401` session codes → RS-3. **Anything else** (5xx, `426`, `429`, guest network, not provisioned, no answer) → the tap stays and is retried with backoff |
| RC-4 | The rider's Came back has a reason and, for Other, a note. `blacklist` and `ask_blacklist` from a rider device → `400`; the counter does that |
| RC-5 | When the desk settles an OUT key first, a later Delivered answers "same" and a later Came back is refused (D-3). RiderSettle warns before that: a rider whose session **fetched this trip on a phone** and who has OUT keys shows "Owais's phone has not sent these yet. Ask him to open the app." The cashier may go on. With the relay this is rare: his taps arrive while he is still out |
| RC-6 | **Audit:** `DeliveryDelivered` and `DeliveryCameBack` gain optional `by: 'rider' \| 'desk'`. `delivery_marked_by_desk` is written for `by: 'desk'` from #3 / #4. `SettleRider`'s own Delivered carries no `by` |
| RC-7 | #3 gains optional `paid_cash: true` (the rider chose Cash). RiderSettle shows "Owais said cash" when the cashier picks another mode for that order; the `rider_settled` audit names those orders |

### 3.7 Door payments

| ID | Rule |
|---|---|
| DP-1 | **Branch setting `door_card_enabled`** (delivery settings, default **off**). Off → everything is as today. On → active modes of kind `card` pass `doorModes` under the same tests as wallets (tax rate set; authority code when fiscalized) |
| DP-2 | With it on, the card price prints on the rider slip and the delivery bill, shows on Q2 `door_dues` and on the phone, and S-12 accepts the mode (`card_mode` is returned only when the setting is off). Prices come from `dues_by_mode`; **no tax rule changes here** |
| DP-3 | On Delivered for an unpaid order the phone asks **"How did they pay?"**: Cash Rs 1,740 / JazzCash Rs 1,580 / Card Rs 1,580. Cash sends #3 with `paid_cash`. Another mode sends #16 and then #3. No part payments |
| DP-4 | For a non-cash mode he may add the **number**, a **picture**, both or neither. The picture comes from the camera or the phone's photo picker (no storage permission) |
| DP-5 | **RiderSettle lists every open door payment** of the rider's orders with mode, amount, number and "See picture". The cashier types or corrects the number and ticks **Checked**, at most one per order. Only ticked ones enter #8 as `door_paid`. One she saw and did not tick → the order is cash due: "Not checked: Owais must bring Rs 1,740" |
| DP-6 | **One door payment per order per trip.** The same mode and amount again → `{ changed: false }`; a different one → `409 DELIVERY_STATE_CHANGED`, so the rider gets a card and tells the counter. On a re-sent order each trip keeps its own, and both show, so a customer who paid twice is seen |
| DP-7 | **Money that was paid is always recorded.** #16 is refused only for an unknown order, a trip this rider did not ride with that order, a cash mode, or a mode id the branch never had. When it cannot count now it is stored as `unmatched` with a reason: `came_back`, `cancelled`, `other_trip`, `settled`, `paid`, `mode_off`. Coming back or a cancel also turns a `live` one into `unmatched`. If that same order is sent again and settled, it may be ticked there. A mode or card setting switched off after the tap does not stop the tick |
| DP-9 | **The amount is what the customer paid**, as shown on the phone; the settle uses the fresh due (S-12). Paid more than the due → the settle books the due, and the rest is **owed back**. Paid less → it cannot be ticked (`door_payment_low`); the settle makes it `unmatched`, reason `low`. **Open** = `live`, or `unmatched` with money owed back. Settling never clears an `unmatched` one: only a tick or #17 does |
| DP-10 | **Owed-back money has one way out**, #17 `CloseDoorPayment`: `returned` (cash from the cashier's own drawer shift, **after a manager approves**; the shift's expected cash falls by that amount; Z line "Door payment returned") or `resolved` (a manager, with a note; no cash). Until then it is a day-close **warning** and stays on RiderSettle: "D12: JazzCash Rs 1,580 taken at the door, order cancelled". **Whose money:** the card names the **rider** only when he himself settled that order with no short in that settle; else it names the **customer**. If his settle was short, `returned` is refused: "Owais was short in this settle. Correct that first." A return also needs the cashier's number and passes the same duplicate checks as a tick; without a number only `resolved` is possible. (Replaces §6.5's `DoorPaymentOwedBack`.) (Owner 12-Q56) |
| DP-11 | **A card approval code counts once.** A door-paid card number already used on that mode that business day, at the door or the counter, or twice in one settle → `door_payment_invalid { reason: 'duplicate_reference' }`. Counter card payments keep their rule |
| DP-8 | A paid order never asks for payment on the phone |

### 3.8 Pictures

| ID | Rule |
|---|---|
| PH-1 | The phone shrinks the picture to at most 1,280 px and 400 KB, as JPEG, and removes its metadata (location included) before storing it |
| PH-2 | It is sent after #16 is accepted. A failed picture never blocks #16, #3 or the settle; the cashier sees "Picture not sent yet" |
| PH-3 | One picture per door payment; a new one replaces it. The hub accepts JPEG only (checked by its first bytes), at most 512 KB, only from the rider who recorded the payment, also after the settle. `404` is final for the phone |
| PH-4 | Files live in `data_dir/door-photos/<door_payment_id>.jpg`: never in events, the cloud or the nightly backup. Missing file → "Picture not available" |
| PH-5 | Who sees it: `settle-rider-cash` and `close-shift-for-others` holders: on RiderSettle, on the owed-back list, on the manager's return card, and on **Rider cash → Door payments**, a list of the last 30 days. Kept **30 days**, then deleted by the maintenance sweep; deleted at once by `ArchiveCustomer` |

### 3.9 Races

| Race | Resolution |
|---|---|
| Lost answer, tap sent again | same `command_id` → stored answer |
| Desk and rider mark the same order | first wins; D-3 (RC-3) |
| Re-sent on a new trip, then an old tap arrives | other `trip_id` → `DELIVERY_STATE_CHANGED` |
| #16 refused, #3 waiting behind it | #3 is still sent; the refusal is its own card |
| Undo during send | not possible: unsent for 10 s (RT-5) |
| Settle open on the desk while a door payment lands | #8 sends the ids the cashier saw; an open one on these orders that is not among them → `409 DELIVERY_NOT_SETTLEABLE { blocker: 'door_payment_changed' }`, nothing written, Q2 is read again |
| Two riders, one phone | RS-5; entries carry `staff_id` |
| Revoked phone on the road | its next relay or Wi-Fi call answers `DEVICE_REVOKED` → wipes; with no internet, RT-3 limits it to 12 h |
| The same tap goes by relay and by Wi-Fi | same `command_id` → one result |
| The relay answer is lost | the phone asks again with the same `command_id` |
| Trail chunk sent twice | same `chunk_id` → stored once |

### 3.10 Position and trail (v0.4)

| ID | Rule | Prevents |
|---|---|---|
| GT-1 | **Only during a trip:** recording starts when the phone has an open trip, and stops when every stop has an outcome **and** the phone is back on the staff Wi-Fi, at the latest 2 h after the last outcome. Nothing is recorded otherwise, signed in or not | Watching a person outside work, on his own phone |
| GT-2 | The service declares types `specialUse\|location` and is started when the rider signs in, with the app on screen, so "while using the app" permission is enough. Android does not let a service with that permission start from the background: after a restart on the road it notifies "Open the app to keep location on" and records a gap | A service Android kills with a security error |
| GT-3 | Position comes from the phone's own GPS (`LocationManager`), which needs no internet and no Google services. One point every **15 s** while moving, every **60 s** while still; one extra point at every tap. A point = time (hub clock), latitude, longitude, accuracy, speed, "mock" flag, tap's `command_id` | |
| GT-4 | **A gap is always explained as far as the phone knows:** `gps_off`, `permission_off`, `no_fix`, `phone_off` (seen at the next start), `battery_low` (last level), `signed_out`. The screens never draw a line across a gap longer than 2 min | A guessed route shown as fact |
| GT-5 | Points are written to the phone's database first, then sent in chunks of ≤ 100: **the newest chunk first**, then the backlog. Kept on the phone until the hub has them, at most 7 days | |
| GT-6 | Location off or refused **never blocks** a trip, a tap or a dispatch. The board says "Location off" | Deliveries stopping over a permission |
| GT-7 | **The rider is told.** First sign-in explains in his language what is recorded, when, who sees it and for how long; "I understand" is needed once per phone. During a trip a permanent notification says "Location is on for this trip" | Secret tracking |
| GT-8 | Branch setting **`rider_tracking_enabled`**, default off. Off → no location permission is asked, nothing is recorded | |

**What the counter sees while a trip is open** (a Delivery-screen device; `take-order` or `dispatch-delivery`):

| ID | Rule |
|---|---|
| GL-1 | **Live map** on the Delivery board: each rider out, with the age of his last point ("2 min ago"), his stops in order, done and left. Older than 3 min → grey, with the reason if known. The restaurant's pin is shown |
| GL-2 | **Find answers a call.** Typing D12, the phone or the name opens the delivery with one line: "Owais · 2 min ago · 1.4 km from this address · next stop · D10 delivered 1:12". The distance is a straight line and shows only when the address has a saved point (GL-4). No arrival time is promised |
| GL-3 | Without internet at the restaurant or on the phone the last known point stays, with its age. It is never shown as live |
| GL-4 | **Address points:** when a rider marks Delivered, the tap's point (accuracy ≤ 50 m, more than 150 m from the restaurant) is saved for that **saved address**. A later delivery marked more than 500 m from it does not replace it, and shows "Marked 1.2 km from this address's usual place" on the delivery and in the trail. A manager can clear a wrong point |

**The past trail** (`close-shift-for-others`; Manager tools → Rider trips):

| ID | Rule |
|---|---|
| GH-1 | Trips of the last 30 days by rider and date: left, back, distance, stops, time without location |
| GH-2 | One trip on the map with a time list: left 1:02 · D10 delivered 1:12 · **stopped 18 min, no delivery, 1:20 – 1:38** · D12 delivered 1:44 · location off 1:50 – 1:58 · back 2:05 |
| GH-3 | A **stop** = within 50 m for at least 3 min. It is named by the tap made there, else "At the restaurant" (≤ 150 m), else "no delivery". Computed when read, by one function in `@pos/domain` |
| GH-4 | Mock points are drawn red and counted. The trail is information for a manager; **no money rule and no automatic penalty uses it** |
| GH-5 | Trails are deleted after **30 days** by the maintenance sweep. Address points stay until the customer is archived |

### 3.11 The relay (v0.4)

```
 phone ── https ──▶ cloud mailbox ◀── https (poll) ── hub
   ▲                (sealed text only)                  │
   └────────────── answers, same way back ◀─────────────┘
```

| ID | Rule | Prevents |
|---|---|---|
| RL-1 | **The hub only calls out.** While any delivery is OUT, and 2 h after the last one, it asks the cloud for messages every **5 s**; else never. No port is opened at the restaurant | The restaurant's hub on the internet |
| RL-2 | **The relay carries the app's own hub calls,** not new ones: `my-trips`, #3, #4, #16, the track upload. The hub opens the envelope and runs the call through the same route, guards, session and allow-list as on Wi-Fi, from a non-loopback address | A second set of rules that drifts from the first |
| RL-3 | **Everything is sealed between phone and hub** (AES-256-GCM, a random key per device, given at sign-in on the staff Wi-Fi and replaced at each sign-in; the old key works until the new one is used). Device id, message id and direction are bound in. **The cloud stores only sealed text** | Phones, addresses, notes, payment numbers and positions in the cloud (07 OQ-6) |
| RL-4 | The phone signs in to the cloud with its own random relay token. The hub registers only its hash, with the branch key, and removes it 24 h after a revoke | Strangers filling the mailbox |
| RL-5 | The cloud deletes a message when it is acknowledged, at the latest after **1 h**. The phone's queue is the only lasting copy until the hub has answered | A second store to keep right |
| RL-6 | Limits per device: 60 messages a minute, 64 KB each, 200 waiting. Pictures, PIN, pairing and app updates wait for the Wi-Fi | |
| RL-7 | Cloud down, restaurant internet down or phone without data → exactly the offline app of §3.4 – §3.6 | |
| RL-8 | The relay runs when the branch switches it on (`rider_online_enabled`, default off). Live position needs both settings; the trail alone needs only GT-8 and also arrives over the Wi-Fi | |

### 3.12 The map (v0.4)

| ID | Rule | Prevents |
|---|---|---|
| MP-1 | **The hub serves the map itself:** one map file of the branch's city (PMTiles, OpenStreetMap data, credit shown), drawn by MapLibre in the client. The public OpenStreetMap server is not used: its policy forbids offline use and restricts apps like this | A bill per map view, a key to protect, a blank map when the internet is down |
| MP-2 | The file is installed on the hub by a command (`map install <file>`), beside the database, outside the nightly backup. No file → the same screens with the list, ages and distances, without a map | |
| MP-3 | The restaurant's own point is typed or pasted on the owner's delivery page | |
| MP-4 | Security header: only what MapLibre needs is opened (`worker-src blob:`), and only on `/staff/` | |

---

## §4. Contracts

### 4.1 Consumes

12: `doorModes`, `SettleRider`, delivery projection, `delivery_texts`; 09: cloud box; the branch API key (`tenantScope: 'branch-key'`); 05: `keyCashDue`, `addPaymentInTx`; 05a: pairing, profiles, `checkDeviceAccess`; 13: exports, `blacklist-customer`; 00: command, query and app-release routes, session sweeper.

### 4.2 Exposes

`my-trips`, #16 `RecordDoorPayment`, #17 `CloseDoorPayment`, their events, `eraseCustomerDoorPhotos(customer_id)`.

### 4.3 Changes to other specs (R26; applied in plan phase 0, each target's next version)

| Row | Target | Change |
|---|---|---|
| H-1 | 00 | `CommandDef.queuedFloor?: 'session' \| 'handler'` (default `session`, as built). `handler`: the route passes `min(now, X-Queued-At)` without the session-start limit, and the handler sets the lower bound. Used by #3, #4, #16 only |
| H-2 | 00 | `CommandCtx.actor.deviceType`; the RP-4 allow-list in `requireDevice`; `/ws` refuses `rider` |
| H-4 | 00 | M95: a `rider` device gets no pause row at boot and is never in `overCap`; the plain idle rule applies |
| H-3 | 00 | `app_releases` per app (§5): the hub picks `staff` or `rider` from the caller's device type; `app-release add / mark-good --app rider` (default `staff`); `--stage` must name a device of that app; pruning is per app; files in `apk/rider/` |
| A-1 | 05a | `device_type 'rider'` (Annex A); RP-2, RP-3; approve page and devices list gain "Rider phone" |
| D-1 | 12 | §6.4 / §6.5 → this spec; #3, #4 rules RC-1 – RC-7 and `queueable`; R-6, DB-1, S-12, Q2 for DP-1, DP-2, DP-5; #8 `door_paid[].door_payment_id?`, `door_payments_seen` |
| B-1 | 05 | Day-close warning and X / Z lines: paid at door by mode, owed back, returned; shifts fold + `DoorPaymentReturned` (−amount) |
| P-1 | 03c | Rider slip and delivery bill: a card price line when `door_card_enabled`; goldens with it on |
| K-1 | 01d | Request kind `door_payment_return`, subject the root `order`, answered by `close-shift-for-others`, on the manager-request list: an open one blocks the day close and, by 12 R-2, a re-send. Closing the asking shift closes it `obsolete`, as `petty_cash` |
| S-1 | 01a | Delivery settings: `door_card_enabled`, **v0.4** `rider_tracking_enabled`, `rider_online_enabled`, `branch_lat`, `branch_lng`: cloud columns, owner page, optional snapshot keys (absent = off / none) |
| O-1 | 07 | OQ-6 note: sealed relay messages may pass through the cloud, ≤ 1 h; nothing readable |
| Y-1 | 09, foundation §3 | New cloud module `rider-relay`; the hub's third outbound worker, beside config poll and owner push |
| W-1 | 00 | Client security header (MP-4); static route for the map file with byte ranges |
| C-1 | 13 | L-5 / L4 `ArchiveCustomer` built, which also deletes the customer's address points, calling `eraseCustomerDeliveryTexts` (**now also `note`, and every `came_back_note`**, its ids read from the `DeliveryCameBack` events of the customer's orders, because a re-send clears the id on the key) and `eraseCustomerDoorPhotos`; new refusals of §6.8 |
| U-1 | 04 | Audit: `door_payment_recorded`, `door_payment_returned`, `door_payment_resolved`; `delivery_marked_by_desk` by RC-6; maps for `customer_archived` and `rider_settled` (none exists today) |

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
CREATE TABLE delivery_trip_orders (            -- projection `delivery`; the key keeps only its latest trip
  trip_id       TEXT NOT NULL,
  root_order_id TEXT NOT NULL,
  PRIMARY KEY (trip_id, root_order_id)
);

ALTER TABLE delivery_keys ADD COLUMN rider_said_cash INTEGER NOT NULL DEFAULT 0;   -- RC-7; cleared by TripDispatched

CREATE TABLE delivery_door_payments (          -- projection `delivery`
  door_payment_id TEXT    PRIMARY KEY,
  bill_key        TEXT    NOT NULL,
  root_order_id   TEXT    NOT NULL,
  trip_id         TEXT    NOT NULL,
  rider_staff_id  TEXT    NOT NULL,
  mode_id         TEXT    NOT NULL,
  amount_minor    INTEGER NOT NULL CHECK (amount_minor > 0),    -- what the customer paid (DP-9)
  state           TEXT    NOT NULL CHECK (state IN ('live','unmatched','settled','not_counted','closed')),
  reason          TEXT,                                         -- unmatched only
  owed_back_minor INTEGER NOT NULL DEFAULT 0 CHECK (owed_back_minor >= 0),
  recorded_at     INTEGER NOT NULL,
  UNIQUE (bill_key, trip_id)                                    -- DP-6; also Q2 and #8 by bill_key
);
CREATE INDEX delivery_door_payments_owed ON delivery_door_payments (rider_staff_id)
  WHERE state = 'unmatched' OR owed_back_minor > 0;             -- Q2, day close

CREATE TABLE door_payment_proofs (             -- hub state: never reset, synced or logged
  door_payment_id TEXT PRIMARY KEY,
  reference       TEXT,
  photo_at        INTEGER                      -- null = no picture
);
CREATE INDEX door_payment_proofs_photo ON door_payment_proofs (photo_at) WHERE photo_at IS NOT NULL;  -- PH-5
```

Fold (events only): `TripDispatched` → one `delivery_trip_orders` row per order. `DoorPaymentRecorded` → a row, `live` or `unmatched` as the event says; `unmatched` owes back its whole amount. `DeliveryCameBack` and the key's cancel → `live` becomes `unmatched`. `RiderSettled.door_payments[]` carries the outcomes: ticked → `settled`, `owed_back_minor` = paid − counted; `live` and not ticked → `not_counted`; `live` and too low → `unmatched`, reason `low`. An unticked `unmatched` one is not in the list and does not change. Both new tables join `DELIVERY_TABLES`. `DoorPaymentReturned` / `DoorPaymentResolved` → `owed_back_minor` 0, and `unmatched` → `closed`. The migration deletes the `delivery` checkpoint, so existing trips are folded again.

Cloud: `door_card_enabled BOOLEAN NOT NULL DEFAULT false` on the delivery settings table of `0036`.

### 5.2 Position and relay (v0.4)

```sql
-- hub migration (c): hub state, never in events, never reset
CREATE TABLE rider_track_chunks (
  chunk_id       TEXT    PRIMARY KEY,           -- minted on the phone
  trip_id        TEXT    NOT NULL,
  rider_staff_id TEXT    NOT NULL,
  from_ms        INTEGER NOT NULL,
  to_ms          INTEGER NOT NULL,
  points_json    TEXT    NOT NULL,              -- ≤ 100 points and gaps, in time order
  received_at    INTEGER NOT NULL
);
CREATE INDEX rider_track_trip ON rider_track_chunks (trip_id, from_ms);   -- trail, live
CREATE INDEX rider_track_age  ON rider_track_chunks (to_ms);              -- 30-day sweep

CREATE TABLE address_points (
  address_id TEXT PRIMARY KEY,
  lat REAL NOT NULL, lng REAL NOT NULL, accuracy_m INTEGER NOT NULL,
  order_id TEXT NOT NULL, at INTEGER NOT NULL
);

CREATE TABLE rider_relay_keys (                 -- one row per live key; at most 2 per device
  device_id  TEXT NOT NULL, key_id TEXT NOT NULL,
  key BLOB NOT NULL, token_hash TEXT NOT NULL, created_at INTEGER NOT NULL,
  PRIMARY KEY (device_id, key_id)
);

-- cloud migration
CREATE TABLE rider_relay_devices (
  tenant_id TEXT NOT NULL, branch_id TEXT NOT NULL, device_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  PRIMARY KEY (tenant_id, branch_id, device_id, token_hash));
CREATE TABLE rider_relay_messages (
  tenant_id TEXT NOT NULL, branch_id TEXT NOT NULL, device_id TEXT NOT NULL,
  message_id TEXT NOT NULL, direction TEXT NOT NULL CHECK (direction IN ('up','down')),
  body BYTEA NOT NULL, created_at BIGINT NOT NULL,
  PRIMARY KEY (tenant_id, branch_id, device_id, direction, message_id));
CREATE INDEX rider_relay_wait ON rider_relay_messages (tenant_id, branch_id, direction, created_at);
```

The live position (last point per open trip) is kept in memory and read from the newest chunk after a restart. Size: 6 riders with 6 h of trips a day is about 8,600 points a day, under 150 chunk rows.

**Phone:** `trip` (JSON per trip, `staff_id`, `dispatched_at`), `queue` (`command_id`, `staff_id`, `type`, `payload`, `queued_at`, `send_after`, `state`), `photo` (file, `door_payment_id`, `sent_at`), `notice` (refused taps), `point`, `chunk` (v0.4).

---

## §6. Commands, events, queries

### 6.1 #3 `MarkDeliveryDelivered`, #4 `MarkDeliveryCameBack` (changed)

#3 gains `paid_cash?: true`, carried on `DeliveryDelivered`. Script: (1) the grant part of RC-1; (2) read the key (as built); (3) D-2; for the rider arm `key.rider_staff_id = caller`; D-3; (4) time by RC-2; (5) event with `by`. Now `queueable`, `queuedFloor: 'handler'`. Statements unchanged. Errors as built.

### 6.2 #16 `RecordDoorPayment`

Rider device only (`checked-in-handler`: `deliver-orders`), `queueable`, `queuedFloor: 'handler'`, `hashOmit: ['reference']`.

```ts
{ door_payment_id: ulid, order_id: string, trip_id: string, mode_id: string,
  amount_minor: int > 0,            // the price the phone showed
  reference?: string /* trim, 1–40 */ }
```

1. The grant.
2. One read: the trip with this order in it, the key's state, trip and paid flag, and any row with this id or this key and trip (1). Unknown order → `422 ORDER_NOT_DELIVERY`. Not a trip of the caller with that order → `403 PERMISSION_DENIED`. Id used for another order → `409 DELIVERY_ID_ALREADY_EXISTS`. A row for this key and trip → DP-6.
3. Mode unknown or cash → `422 PAYMENT_MODE_INVALID { mode_id }` (0).
4. `live`, or `unmatched` with DP-7's reason.
5. Write `door_payment_proofs` (1). The number is held to the mode's pattern at the settle, not here.
6. Append `DoorPaymentRecorded`.

Result `{ changed, state, reason? }`. Handler statements 2.

### 6.3 Events

- `DoorPaymentRecorded { door_payment_id, order_id, trip_id, rider_staff_id, mode_id, amount_minor, state, reason?, has_reference, recorded_at }`
- `DoorPaymentReturned { door_payment_id, order_id, amount_minor, mode_id (cash), shift_id, alert_id, business_date }`
- `DoorPaymentResolved { door_payment_id, order_id, has_note, business_date }`

Stream `delivery`, id = root `order_id`. Audience: `settle-rider-cash` and `close-shift-for-others` holders; Delivery screens get the contentless `delivery_board_changed`.

### 6.4 #8 `SettleRider` (changed) and #17 `CloseDoorPayment`

**#8:** `door_paid[]` gains `door_payment_id?`; new `door_payments_seen?: string[]` (≤ 60). Pre-checks, nothing written on a refusal: an open door payment on a key of this settle that is not in `door_payments_seen`, or a ticked id that is not open → `door_payment_changed`; paid < fresh due → `door_payment_low` (only when ticked); DP-11. `reference` stays required and is the cashier's. The booked amount stays the fresh `dues_by_mode` due. `RiderSettled` gains optional `door_payments: [{ door_payment_id, outcome, owed_back_minor }]` and `said_cash_order_ids`. +1 statement for the open rows, +1 for the day's card numbers when a card is ticked.

A client that sends no `door_payments_seen` while one is open is refused, so an old RiderSettle page can never lose one.

**#17** `{ door_payment_id, outcome: 'returned' | 'resolved', reference?: 1–40, note?: 1–200 }`, `hashOmit: ['reference', 'note']`.
1. `returned`: `settle-rider-cash`; caller ≠ the rider (`403 own_request`); own open drawer shift, else `409 SHIFT_NOT_OPEN`; `reference` required and not a duplicate, else 05's `PAYMENT_REFERENCE_*`. `resolved`: `close-shift-for-others`; note required.
2. The row (1): none → `404 DOOR_PAYMENT_NOT_FOUND`; nothing owed → `{ changed: false }`. A key still OUT → `409 DELIVERY_STATE_CHANGED`. `returned` on reason `settled` when that settle was short → `409 DELIVERY_STATE_CHANGED { reason: 'rider_short' }`.
3. `returned` always raises `door_payment_return` (order, mode, amount, the bill's own total, whether there is a number and a picture; the number itself stays in hub state; dedupe by id) → `{ pending }`. Approval re-reads everything: the shift open, the owed amount equal to the asked one, no duplicate; else `409`, nothing written. It then appends `DoorPaymentReturned`; the full owed amount only.
4. `resolved` appends `DoorPaymentResolved`; the note goes to hub state.

### 6.5 Picture

- `POST /delivery/door-payments/:id/photo` — device session, `rider` device, `image/jpeg`, body limit 512 KB. (1) proof row and its rider = caller, else `404 DOOR_PAYMENT_NOT_FOUND`; (2) first bytes, else `422 DOOR_PHOTO_INVALID`; (3) temp file, then rename; (4) `photo_at`. Repeat → replaces, `200`. Over the limit → `413 PAYLOAD_TOO_LARGE`.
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

Per rider `phone_has_trip` (memory: his session fetched it). Per delivery `rider_said_cash` and `door_payments: [{ door_payment_id, trip_id, state, mode_id, amount_minor, reference, has_photo }]`; per rider `owed_back[]` with token, order state, reason and amount. +1 statement (6).

### 6.7a `door-payments`

`settle-rider-cash` or `close-shift-for-others`. The last 30 days, newest first, 50 a page by cursor: token, date, rider, mode, amount, state, reason, number, `has_photo`. 1 statement.

### 6.8 `ArchiveCustomer` (13 L4, as specified in 13 L-5)

In one transaction: `CustomerArchived`; the fold wipes name, phones, addresses, birthday; `customer_texts` rows deleted; `eraseCustomerDeliveryTexts`; `eraseCustomerDoorPhotos` clears `photo_at` and `reference`, and the files go after commit (the sweep removes any file without a row). A customer with a delivery not SETTLED / CANCELLED → `409 CUSTOMER_HAS_OPEN_DELIVERY`, because the rider still needs the address; one with owed-back door money → `409 CUSTOMER_HAS_OPEN_DELIVERY { reason: 'door_payment' }`; one with an open blacklist entry → `409 CUSTOMER_BLACKLISTED`, because the archive frees the phone number (owner 12-Q57). Audit `customer_archived`. Client: Manager tools → Customers, with a confirm naming what is erased and that it cannot be undone.

### 6.9 `POST /delivery/track` (v0.4)

Rider device; the device token is enough, because an ended session must not lose the trail. Body `{ chunks: [{ chunk_id, trip_id, staff_id, points: [{ t, lat, lng, acc, spd?, mock?, tap? }], gaps: [{ from, to, reason }] }] }`, ≤ 5 chunks, ≤ 100 points each.
1. Setting on, else `409 RIDER_TRACKING_OFF` (the phone stops and deletes its points).
2. The trips (1 read): each trip's rider = `staff_id` **and** a person of this device, else that chunk is refused as `not_your_trip`.
3. Points before `dispatched_at`, in the future or out of range are dropped.
4. Insert, same `chunk_id` ignored (1); address points for Delivered taps (GL-4: 1 read, ≤ 1 write).
Answer: per chunk `stored` / `not_your_trip`. After commit: contentless `rider_moved` to Delivery screens, at most every 5 s.

### 6.10 `rider-live` (v0.4)

`take-order` or `dispatch-delivery` on a Delivery-screen device. Per open trip: rider, last point, `at`, mock, gap reason, stops `{ order_id, token_label, state, at, point? }`; the branch point. No phone, address or money. 1 statement (trips with keys and address points); positions from memory.

### 6.11 `rider-trips`, `rider-trail?trip_id` (v0.4)

`close-shift-for-others`. List: 30 days, 50 a page, 2 statements. Trail: chunks, trip, its orders with outcome times (3 statements) → points, gaps, stops from the domain function. Unknown or swept → `404 TRIP_NOT_FOUND`. `ClearAddressPoint { address_id }`: same permission, audited.

### 6.12 Relay endpoints (cloud, v0.4)

| Route | Caller | Does |
|---|---|---|
| `POST /v1/rider-relay/up` | relay token | stores one sealed message; same id → `200`; over a limit → `429` |
| `GET /v1/rider-relay/down` | relay token | its waiting answers; `?ack=` deletes those named |
| `POST /v1/rider-relay/hub/exchange` | branch key | `{ ack: [], down: [], devices?: [] }` → deletes, stores answers, replaces the token list when sent, returns ≤ 50 waiting `up` messages, oldest first |

Unknown relay token → `401 RELAY_TOKEN_INVALID`: the phone uses the Wi-Fi path only and wipes nothing. Every query is scoped by tenant and branch. Messages older than 1 h are never returned and are deleted by the exchange call.

**Hub worker:** exchange → open each envelope (`{ call, method, path, headers, body }`; wrong key or changed text → dropped and counted) → run it in-process → seal `{ status, body }` → next exchange. An answer lost on the way is asked for again: commands by `command_id`, chunks by `chunk_id`.

At sign-in on Wi-Fi `/auth/pin` answers a rider device with `relay: { url, token, key_id, key } | null`.

---

## §7. Cross-cutting

| Item | Rule |
|---|---|
| Update | As 05b M-15: checked after each reconnect and hourly; `sha256`; same signing key. Installed only with no open trip, an empty queue and no unsent picture. These phones are not managed, so Android asks the rider each time |
| Close / revoke | `DEVICE_REVOKED` or `DEVICE_TOKEN_INVALID` on an HTTP answer → wipe token, trips, queue and pictures, and return to pairing. No answer never wipes |
| CI | `.github/workflows/rider.yml`: a push runs it for `apps/rider/**`, `apps/client/src/features/rider/**` and itself; a PR also for `apps/client/src/**` and `packages/**` (a lane push already uses all 18 jobs); with `tablet.yml`'s `changes` job; one build job: build the web bundle, Gradle unit tests, debug APK; secrets `RIDER_RELEASE_*`; releases `rider-dev`, `rider-lane`, `rider-release-<run>`. The bundle's own tests run in `gate.yml` |
| Package id | `pk.arifchatkhara.rider`; code namespace `pos.rider` |
| Position and relay (v0.4) | Sealed bodies, keys, tokens and coordinates are never logged. Keys are in the hub database and its encrypted backup, as device tokens' hashes are |
| Logs | order id, command type and code only; never a phone, address, number or picture |

---

## §8. Client contract

### 8.1 Screens (390 wide; en + ur)

| Screen | Frame | Content |
|---|---|---|
| Hub address, pairing code, PIN | to draw | 05b M-16's messages; roster of the phone's own people |
| First run: notifications, battery, exact alarms | to draw | 05b M-20's steps, one per screen; "Not done" stays visible on No trip |
| No trip | to draw | "No trip yet. Keep this phone on the restaurant Wi-Fi." |
| Next stop | RiderStop | by-time, token, name, items, address, landmark, note, Collect, Give back; Call; Couldn't deliver; Delivered. A paid stop shows PAID |
| How did they pay? | to draw | one button per `dues` row with its amount. After a non-cash choice: number and picture, both skippable |
| What happened? | RiderWhy | five reasons; Other opens a note |
| Stops | RiderList | stops left, "Saved on this phone", no-signal strip, Undo for 10 s |
| Trip finished | RiderEnd | RT-4; wallet and card payments listed under it as "not cash" |
| Counter changed this | to draw | RC-3 card |

| Location notice, "Location off" | to draw | GT-7, GT-6 (v0.4) |

Before the client batch the owner signs off the missing frames on the delivery canvas. RiderSettle's door payment row, its picture view and the "phone has not sent" line are drawn there too.

### 8.2 `RiderNative`

`state()` and event `state` (one object: people, session, trips, queue, notices, network, version); `setHub`, `pair`, `signIn`, `signOut`, `deliver({ order_id, mode_id })` → `door_payment_id?`, `addReference(door_payment_id, text)` (until it is sent), `cameBack({ order_id, reason, note? })`, `undo(command_id)`, `takePhoto` / `pickPhoto(door_payment_id)`, `closeNotice(id)`, `call(order_id)` (opens the dialler; no call permission), `installUpdate`. A camera capture is written down before the camera opens, so it survives the app being killed. `undo` also deletes the door payment and its picture. The 10 s of RT-5 start again after a number or picture is added.

The screens are a separate entry in `apps/client` (`features/rider/`), copied into `apps/rider` at build. For tests and Chrome QA a browser stand-in for `RiderNative` runs the same screens against a real hub. It tests **screens and hub rules only**; the real queue, Wi-Fi and restart behaviour are proved by Gradle tests and on a phone (§10.3).

### 8.3 Counter and manager screens (v0.4)

| Screen | Content |
|---|---|
| Delivery board → Map (kiosk, tablet landscape; a tab in portrait) | GL-1; refetch on `rider_moved`, and every 15 s while open |
| Delivery drawer and Find | GL-2 line, "Show on map", GL-4 warning |
| Manager tools → Rider trips | GH-1 list, GH-2 trip: map beside the time list; on a phone the list first |
| Owner page → Delivery | three switches with one sentence each, and the restaurant's point |

All are new frames: drawn on the delivery canvas and signed off before the client batch.

---

## §9. Error catalogue additions

| Code | Status | Details |
|---|---|---|
| `DOOR_PAYMENT_NOT_FOUND` | 404 | `{ door_payment_id }` |
| `DOOR_PHOTO_INVALID` | 422 | `{}` |
| `CUSTOMER_HAS_OPEN_DELIVERY` | 409 | `{ order_id, reason }` |
| `RIDER_TRACKING_OFF` | 409 | `{}` |
| `TRIP_NOT_FOUND` | 404 | `{ trip_id }` |
| `RELAY_TOKEN_INVALID` | 401 | `{}` (cloud) |
| `CUSTOMER_BLACKLISTED` | 409 | `{ open_entries }` |

New `blocker` values `door_payment_changed`, `door_payment_low` on `DELIVERY_NOT_SETTLEABLE`.

---

## §10. Tests

### 10.1 Hub (gate)

| # | Test |
|---|---|
| R1 | (L1) #3 / #4 / #16 queued: time kept; before `dispatched_at` → raised to it; future → now; **a session started after the tap does not move the time**; staff commands keep the session limit |
| R2 | (L2) RC-1: trip's rider on a rider phone passes; another rider, the same rider on a tablet without the grant, a rider phone without `deliver-orders` → 403; the dispatcher passes and is audited; settle writes no such audit row |
| R3 | Desk first, then rider: same → `changed: false`; other → 409; old trip → 409; after settle → same / 409 |
| R4 | RC-4 blacklist flags from a rider phone → 400 |
| R5 | RP-1 – RP-4: approve with 1 and 3 people; a non-rider, `everyone`, screens → 400; emptied list → revoked (never `everyone`); every guarded route, command and query **enumerated** (`listRouteGuards` and both registries), all but the allow-list → 403; `/ws` refused with a valid staff session |
| R6 | (L3) #16: live; second on the trip → `changed: false`; retransmit; id reuse; cash and unknown mode → 422; another rider's trip → 403; each DP-7 reason recorded, the key re-sent to rider B included; 2 statements |
| R7 | (L3) Settle: ticked → 05 payment with the cashier's number; seen, unticked → cash due, `not_counted`; not seen → `door_payment_changed`, nothing written; paid more → due booked, rest owed back; paid less → `door_payment_low` when ticked, `unmatched` / `low` when not; two trips paid, one ticked → the other still owed back; money identity holds with cash + wallet + card in one settle |
| R8 | (L4) Unmatched after Came back and after Cancel, before and after the tap: on Q2, day-close warning; both trips' payments shown on a re-sent order; #17 `returned` → manager → expected cash falls, Z line, warning gone; rejected → still owed; `resolved`; twice; no number or a used number → refused; ticked or resolved before the approval → approval refused, no cash moves; shift closed → request closed, still owed, a new ask works; re-send refused while asked; reason `settled` with no short → rider named, with a short → refused, settled at the desk → customer named; own request → 403 |
| R9 | (L5) Card: slip, delivery bill, Q2 and phone show the same price; setting off → goldens byte-identical to today; one approval code on two deliveries, and on a counter payment then a delivery → `duplicate_reference` |
| R10 | Picture: accept, replace, not JPEG, too large, other rider, after settle; GET needs the permission; 30-day sweep; nothing in events or backup |
| R11 | `my-trips`: only own trips; contact only on `out` stops; ≤ 5 statements for 1, 10 and 60 stops; polling does not keep the session alive |
| R12 | `app_releases` migration keeps the tablet's rows and staging; the two apps never see or prune each other |
| R13 | Migration keeps every device, profile and open pairing request |
| R14 | `ArchiveCustomer`: 13 L-5's list, address texts and pictures gone; a came-back note on an order later re-sent is gone; open delivery, owed-back money, open blacklist entry → 409; twice → `changed: false`; projection rebuild gives the same result |
| R15 | Projection rebuild of trips and door payments from events alone; trips dispatched before the migration are there after it |
| R16 | Hub up 5 h, rider device paired before the boot: sign in, sweep twice → still signed in; 4 h without a tap → ended |
| R17 | #8 / #17 with a payment whose mode or card setting was switched off after the tap: may be ticked, or returned |
| R18 | RC-7: "said cash" shown and audited when the cashier picks a wallet |

| R19 | Track: other rider's trip, other device's person, before dispatch, future, setting off, chunk twice; ended session still stored; revoked device refused; nothing in events |
| R20 | Stops function: moving, 2 min 59 s / 3 min, drift inside 50 m, stop across two chunks, gap inside a stop, tap names the stop, restaurant, mock; no line over a gap |
| R21 | Address point: saved, poor accuracy, at the restaurant, far from the old one → kept and flagged, one-off address → none, archive deletes it, manager clears |
| R22 | `rider-live` without a Delivery screen → 403; no phone, address or money in it; `rider-trail` for a cashier → 403; 30-day sweep |
| R23 | Relay end to end against a real cloud app and hub: `my-trips`, #3, #16, track; the same tap also by Wi-Fi → one event; PIN, pairing, picture, admin and any staff call through it → refused; loopback-only routes not reachable |
| R24 | Relay security: changed text, wrong key, another device's envelope, up sent back as down, old key after the new one is used; **the cloud database holds no readable phone, name, address, number or coordinate** |
| R25 | Relay life: another tenant or branch sees nothing; limits; 1 h; hub polls only while something is OUT; cloud down changes nothing on Wi-Fi; revoke reaches the phone by relay |
| R26 | Map: byte ranges, no file → screens work without it; security header unchanged on every other page |

### 10.2 App

Gradle: tap stored before "Saved"; order; one at a time; retry with the same id; one case per RC-3 answer class; queue kept across an app update; no token sent when `/health` names another branch; session expiry waits and notifies; other rider's session never sends; undo inside 10 s; 12 h wipe; clock offset after a reboot; revoke wipes, no answer does not; update window. Client: each screen en + ur; `12r-rider.spec.ts` with the stand-in: dispatch → trip → cash, wallet, came back → settle with ticks.

### 10.3 By hand, on two phones (one Android 14 or newer, one low-cost brand)

M1 phone locked in a pocket at dispatch → trip saved within 15 s. M2 mobile data on, staff Wi-Fi without internet → hub calls still work. M3 app killed on the road → trip and taps still there. M4 camera opened, app killed, picture kept. M5 out for 5 h, back, PIN, right times on the board. M6 restaurant phone passed between two riders. M7 update offered only after the trip. **v0.4:** M8 a real ride with data on: board follows within 30 s, Delivered shows at once. M9 the same ride in flight mode: full trail after return, stops within 1 min of a stopwatch. M10 GPS switched off half way, phone restarted half way → honest gaps. M11 battery used in 1 h of trip, written down for both phones. M12 restaurant internet cut during a trip.

---

## §11. Build order

| Step | Work | Spec | Files | Tests |
|---|---|---|---|---|
| 0 | Owner approval; §4.3 rows as version bumps; codes, strings | §4.3, §9 | `docs/specs`, `packages/domain/src/errors.ts` | — |
| 1 | Migration (a), `device_type 'rider'`, allow-list, M95 row | §3.3, RS-3, Annex A | `apps/hub/src/{db/migrations,auth,commands,queries,ws}` | R5, R13, R16, R17 |
| 2 | Queued time; #3, #4 | §3.6, §6.1 | `commands/route.ts`, `delivery/commands/mark.ts` | R1 – R4, R18 (hub) |
| 3 | Migration (b), folds, #16, events | §3.7, §5, §6.2, §6.3 | `delivery/{projection.ts,commands}`, `packages/events` | R6, R15 |
| 4 | `my-trips`, Q2 | §6.6, §6.7 | `delivery/queries` | R11, R8 (reads) |
| 5 | #8, #17, request kind, day close, X / Z | §6.4 | `delivery/commands`, `delivery/kinds.ts`, `billing/queries` | R7, R8 |
| 6 | `door_card_enabled`, slips | DP-1, DP-2 | `apps/cloud/src/modules/delivery-settings`, `delivery/door-modes.ts`, `print/render` | R9 |
| 7 | Pictures | §3.8, §6.5 | `delivery/` | R10 |
| 8 | Rider releases | H-3 | `app-update/` | R12 |
| 9 | `ArchiveCustomer` | §6.8 | `customers/`, client Manager tools | R14 |
| 10 | Owner signs off the missing frames | §8.1 | design canvas | — |
| 11 | RiderSettle changes | DP-5, DP-10 | `features/staff/orders/delivery/cash` | client, `12-` e2e |
| 12 | Native core, `rider.yml` | §3.2, §3.4, §3.5, §7 | `apps/rider` | Gradle |
| 13 | Rider screens, stand-in, e2e | §8 | `apps/client/src/features/rider` | client, `12r-rider` |
| 14 | QA loop for the offline app, then M1 – M7 | §10.3 | — | M1 – M7 |
| 15 | **v0.4** Track upload, migration (c), stops function, trail and live queries, address points | §3.10, §5.2, §6.9 – §6.11 | `apps/hub/src/delivery/track`, `packages/domain` | R19 – R22 |
| 16 | GPS in the app | GT-1 – GT-7 | `apps/rider` | Gradle, M9, M10 |
| 17 | Map file, board map, Rider trips | §3.12, §8.3 | hub static route, `features/staff/orders/delivery`, Manager tools | R26, e2e |
| 18 | Cloud relay, hub worker, relay path in the app | §3.11, §6.12 | `apps/cloud/src/modules/rider-relay`, `apps/hub/src/rider-relay`, `apps/rider` | R23 – R25 |
| 19 | QA loop for v0.4, then M8 – M12 | §10.3 | — | M8 – M12 |

The offline app (steps 1 – 14) can go to the restaurant before steps 15 – 19 are done. The app of step 12 already asks for nothing about location; step 16 adds the notice and the permission.

Steps 1 – 9 and 12 do not wait for the frames. No door payment can be recorded in production before step 11 is merged: until then no rider phone exists.

---

## §12. Done and open

### 12.1 Done

R1 – R26, Gradle and client tests green; §10.3 recorded; QA round closed; owner dry run: one trip with cash, JazzCash with a picture, card, and one came back, settled to the rupee, and one door payment returned.

| Story | Tests |
|---|---|
| G1-3 card and wallet at the door | R6 – R9 |
| G1-4 the rider records his own steps | R1 – R4, `12r-rider` |
| G1-5 offline, sync on return | R1, Gradle, M2, M3, M5 |
| G1-6 separate app | R5, R12, M7 |
| 12-Q58 where is my rider; where did he go | R19 – R25, M8 – M12 |
| G1-9 short recorded against the rider | R7 (`not_counted` → cash due) |

**Endpoint checklist:** `mark-delivery-delivered`, `mark-delivery-came-back` (R1 – R4); `record-door-payment` (R6); `close-door-payment`, `door-payments` (R8); `settle-rider` (R7); `rider-cash` (R7, R8); `my-trips` (R11); photo POST / GET (R10); `/app/android/*` (R12); `archive-customer` (R14); `/delivery/track` (R19); `rider-live`, `rider-trips`, `rider-trail`, `clear-address-point` (R20 – R22); relay up / down / exchange (R23 – R25).

### 12.2 Fix map — hostile run 1

B-1 → RS-3, H-4, R16. B-2 → DP-7, RC-1, §6.2. B-3 → DP-10, #17, K-1. M-1 → DP-6, DP-7, §5. M-2 → DP-9. M-3 → #8 `door_payments_seen`. M-4 → RP-4, H-2, R5. M-5 → RA-9, §7. M-6 → RA-3, §8.1. M-7 → DP-11. M-8 → RC-3. m-1 → RC-7. m-2 → PH-3, PH-5. m-3 → C-1, §6.8. m-4 → B-1, P-1, H-4 rows. m-5 → RA-7. m-6 → Annex A. m-7 → §7. m-8 → §8.2. m-9 → RC-5. m-10 → §6.2. m-11 → §11, §12. n-1, n-2 → §1, RP-1.

**Targeted check of v0.2:** T-1 → DP-9, §5. T-2 → #17 step 3, K-1. T-3, T-4 → DP-10, #17. T-5 → K-1, R8. T-6 → PH-5, §6.7a. T-7 → RA-9. T-8 → DP-7, R17. T-9 → §6.1, §6.4, U-1. T-10 → C-1, R14. T-11 → §7. T-12 → DP-9. T-13 → DP-6. T-14 → RA-7. T-15 → §2.

**v0.4 sources checked 2026-12-29:** Android foreground service types and while-in-use limits (developer.android.com, "Restrictions on starting a foreground service from the background", "Foreground service types are required"); OpenStreetMap tile policy (operations.osmfoundation.org/policies/tiles); PMTiles (protomaps.com/faq).

### 12.3 Open questions (owner)

None. 12-Q53 – 12-Q58 are answered (§3.1).

### 12.4 Taken without asking, and deferred

**Taken without asking, for the owner to change:** pictures kept 30 days; customer details off the phone 12 h after dispatch at the latest; `door_card_enabled` is off until a restaurant switches it on; a rider cannot see his own short or debt in the app.

**v0.4, from the lead's proposal, for the owner to change:** location only during a trip; trails 30 days, managers only; both settings off until switched on.

**Deferred:** arrival times by road; a tracking link for the customer; a rider's position in the owner app; blacklist from the phone; rider reports (07).

### Annex A — places that list device types

`devices` and `pair_requests` CHECKs; `DeviceType` (`packages/domain/src/enums.ts`); `DevicePaired` v1 enum (additive value); `approve-pairing-request.ts` payload and page (`KIND_KEY`, `KIND_ICON`, `profileForKind`, `suggestDeviceName`); `pair-requests.ts` hint; `staff-session.ts` `LOGIN_TYPES` (+ rider); `admin-session.ts`, `recovery-link.ts` (**not** rider); `pin.ts` `checkDeviceAccess`; `apply-directory.ts` empty list (today any non-`phone` device becomes `everyone`; a rider device must be revoked); `staff-roster.ts`; `app-update/routes.ts`, `cli.ts`; `admin/page.ts` groups and icons; `screensOffered` (→ none); `SetDeviceProfile` validation; `alerts/routes.ts`, `alert-sockets.ts`, `bindings.ts` (**not** rider); `open-shift.ts`, `tables/queries.ts` (**not** rider). Also: `auth/device-upgrade.ts`, `orders/audiences.ts`, `orders/catch-up.ts`, `tables/audiences.ts`, `billing/index.ts`, `alerts/targets.ts` (**not** rider); `packages/domain/src/device-form.ts`, `apps/client/src/features/devices/ApproveForm.tsx` (+ rider). Re-grep at build.
