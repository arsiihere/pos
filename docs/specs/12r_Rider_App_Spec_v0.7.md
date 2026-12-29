# 12r Rider App — Module Spec

## §1. Header

| | |
|---|---|
| Module | 12r Rider App: a separate Android app for the restaurant's own riders, door payments, and 13's `ArchiveCustomer` (the "L" slice of 12, task 12) |
| Version | **v0.7** (2026-12-29), **waiting for the owner's approval**. The check of v0.6 fixed (`docs/reviews/12r_v0.6_targeted_check.md`: 0 BLOCKER, 8 MAJOR, 12 MINOR, 2 NIT). The door-money rules were run as a model on random histories (§3.7a). Earlier rounds: `12r_v0.1_hostile_run1.md`, `12r_v0.2_targeted_check.md`, `12r_v0.4_hostile_run2.md`, `12r_v0.5_hostile_run3.md` (maps §12.2) |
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
| **12-Q56** | Money taken at the door that is owed back is returned **in cash after a manager approves** | §3.7a, #17 |
| **12-Q57** | A blacklisted customer **cannot be archived**; a manager lifts the blacklist first | §6.8 |
| **12-Q58** | **The app also works online:** the counter sees where a rider is when a customer calls. With his internet off, the phone keeps recording, and the restaurant later sees where he went, where he stopped and for how long, and where each delivery was marked. **Reading taken from the lead's proposal:** only during a trip; kept 30 days; the past trail for managers only | §3.10 – §3.12 |
| ~~**12-Q59**~~ | Replaced by 12-Q61 the same day | |
| **12-Q60** | A rider without location **may still deliver**; the board says "Location off" | GT-6 |
| **12-Q61** | A rider who handed in cash for a wallet or card payment that later proves real gets back **all the cash he handed in for that order** (Rs 1,740, not Rs 1,580), after a manager approves. The difference is the restaurant's cost. What he was short in that settle and never repaid is taken off | §3.7a |
| **12-Q62** | A ticked payment that never arrives: **the manager decides each time** who carries it: the cashier, the rider or the restaurant | DP-12 |
| **12-Q63** | The counter has **its own map from the first version** (the review proposed a list first) | §3.12 |
| **12-Q64** | This stays **one spec** (the review proposed two). Build order: the offline app first (§11) | §11 |

### 3.2 The app

| ID | Rule | Prevents |
|---|---|---|
| RA-1 | **The screens are inside the APK.** Only data comes from the hub. (05b loads its page from the hub; that cannot work here.) A screen change is a new APK | A blank app when Android restarts it on the road |
| RA-2 | **Native code owns the trip, the queue and all hub calls** (Kotlin; app-private SQLite; OkHttp). The web screens only show state and send taps through `RiderNative` (§8.2) | A paused WebView that neither fetches nor sends |
| RA-3 | **A foreground service** keeps contact while a rider is signed in. **Path 1, staff Wi-Fi:** `my-trips` every 10 s. **Path 2 (v0.4), any internet:** the relay (§3.11), `my-trips` every 60 s while a trip is open. Path 1 is always tried first; `/health` is probed every 15 s on Wi-Fi. It takes from 05b (M-4 – M-6, M-20): wake lock, Wi-Fi lock, exact-alarm watchdog, restart after boot and update, and the first-run permission steps. **It always starts as type `specialUse`**; `location` is added by GT-2. The locks are held only while signed in on the hub's Wi-Fi, or while a trip is open | The rider leaving with a locked phone that never got the trip |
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
| RP-4 | A `rider` device may call **only**: `/pair/requests` and its poll, `/auth/pin`, `/auth/logout`, the roster of its own people, `my-trips`, `MarkDeliveryDelivered`, `MarkDeliveryCameBack`, `RecordDoorPayment`, the picture upload, the track upload (§6.9), `/app/android/*`, `/health`. Anything else, admin included → `403 DEVICE_TYPE_NOT_ALLOWED`. One allow-list of routes, commands and queries, checked in the device guard (`requireDevice`), so new device routes are closed by default. `/ws` refuses a rider device in both accept paths. **The relay has its own, shorter list** (RL-2) |

### 3.4 Sign-in and the road

| ID | Rule |
|---|---|
| RS-1 | The PIN is checked by the hub **on the staff Wi-Fi only**; it never goes through the relay |
| RS-2 | **With a trip on the phone the app opens straight to it, without a PIN**, also when the session has ended |
| RS-3 | Session length is the Rider role's 4 h without a tap; polling is not activity. **Rider devices are outside 00's M95 pause and its cap** (row H-4): they never open a socket, so M95 would end every session within 15 s once the hub has been up 4 h. When the hub answers `SESSION_EXPIRED` or `SESSION_INVALID`, the queue waits and the service notifies with sound: "Enter your PIN to get trips" / "Enter your PIN to send 3 taps". **On the road** the same answer is silent: "Taps will be sent at the restaurant"; the sound comes once he is on the staff Wi-Fi |
| RS-4 | A queued tap belongs to the rider who made it and is sent **only under his session**, oldest first, one at a time, with the same `command_id` on every try. It has no age limit. After 5 server errors in a row on one tap, the taps of **other orders** go on; that one is tried again every 5 min and shows "D11 cannot be sent, tell the counter" |
| RS-5 | Sign-out is refused while his taps are unsent: "2 taps are not sent yet". On a restaurant phone another listed rider may still sign in; the first rider's taps stay stored under his name, his customers' details are wiped, and the taps go at his next sign-in. The screen says "Sign in first" when a phone changes hands. Taps that can never be sent (RS-4) do not hold him: sign-out is allowed when only those are left, and they stay stored |
| RS-6 | If he never signs in again, the counter marks the orders; his taps then answer "same" or `DELIVERY_STATE_CHANGED`, and close (RC-3). Taps of a person **no longer listed** on the phone become a card for the counter, without customer details: "2 taps of Owais were never sent: D11 JazzCash Rs 1,580, D12 cash" |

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
| RC-2 | **When:** `delivered_at` / `came_back_at` = the tap's time, limited to `[dispatched_at, now]`. The phone stores each tap and point with its **running clock** (`elapsedRealtime`) and a boot id, and turns them into hub time when sending. The offset comes only from a direct Wi-Fi answer. Taps made after a reboot on the road wait for no one: they are sent with the wall clock's time and marked `time_unsure: true` (optional on #3, #4, #16 and their events, and in Q1), and the board shows "about 1:12" |
| RC-3 | **Which answers are final.** `2xx` → done. Every `4xx` except those below → the tap leaves the queue and becomes a card the rider must close: "D12: the counter marked this Delivered". `401` session codes → RS-3. `426`, `429`, guest network, not provisioned, `5xx` and no answer → the tap stays and is retried with backoff (RS-4) |
| RC-4 | The rider's Came back has a reason and, for Other, a note. `blacklist` and `ask_blacklist` from a rider device → `400`; the counter does that |
| RC-5 | **At the settle, every OUT stop is asked: "Delivered or Came back?"** before the total, because its tap may still be on the phone. Came back → #4 from the desk; it is then not in the settle. RiderSettle also says "Owais's phone has not sent these yet. Ask him to open the app" when his session fetched this trip or, after a hub restart, when a rider phone he is listed on was seen since the dispatch |
| RC-6 | **Audit:** `DeliveryDelivered` and `DeliveryCameBack` gain optional `by: 'rider' \| 'desk'`. `delivery_marked_by_desk` is written for `by: 'desk'` from #3 / #4. `SettleRider`'s own Delivered carries no `by` |
| RC-7 | #3 gains optional `paid_cash: true` (the rider chose Cash). RiderSettle shows "Owais said cash" when the cashier picks another mode for that order; the `rider_settled` audit names those orders |

### 3.7 Door payments

| ID | Rule |
|---|---|
| DP-1 | **Branch setting `door_card_enabled`** (delivery settings, default **off**). Off → everything is as today. On → active modes of kind `card` pass `doorModes` under the same tests as wallets (tax rate set; authority code when fiscalized) |
| DP-2 | With it on, the card price prints on the rider slip and the delivery bill, shows on Q2 `door_dues` and on the phone, and S-12 accepts the mode (`card_mode` is returned only when the setting is off). Prices come from `dues_by_mode`; **no tax rule changes here** |
| DP-3 | On Delivered for an unpaid order the phone asks **"How did they pay?"**: Cash Rs 1,740 / JazzCash Rs 1,580 / Card Rs 1,580. Cash sends #3 with `paid_cash`. Another mode sends #16 and then #3. No part payments |
| DP-4 | For a non-cash mode he may add the **number**, a **picture**, both or neither. The picture comes from the camera or the phone's photo picker (no storage permission) |
| DP-5 | **RiderSettle lists every open door payment** of the rider's orders with mode, amount, number and "See picture". To tick **Checked** the cashier enters the number and **the amount she saw** in the account or on the slip (prefilled with the phone's). At most one tick per order. She may correct the mode. One she saw and did not tick → the order is cash due: "Not checked: Owais must bring Rs 1,740" |
| DP-6 | **One door payment per order per trip.** The same mode and amount again → `{ changed: false }`; a different one → `409 DELIVERY_STATE_CHANGED`, so the rider gets a card and tells the counter. On a re-sent order each trip keeps its own, and both show |
| DP-7 | **Money that was paid is always recorded.** #16 is refused only for an unknown order, a trip this rider did not ride with that order, a cash mode, or a mode id the branch never had. A mode or card setting switched off after the tap does not stop the tick |
| DP-8 | A paid order never asks for payment on the phone |
| DP-9 | **Typed by hand:** a cashier may still mark an order paid at the door without a recorded payment (S-12). This **creates** the door-payment row of that order and trip, with number and seen amount; the rider's late tap for the same trip then answers `{ changed: false }`, and his picture is attached to it. If the order has an open recorded one, she must use that row, not a second one |
| DP-10 | **A number counts once.** At a tick and at a return, the number is compared, for that mode and the last **30 days**, with the numbers that **count**: 05 payments not removed, door payments ticked or returned, and open return requests. Never with this payment's own row or its own 05 payment, and never with one marked *not received*. Wallet → `door_payment_invalid { reason: 'duplicate_reference' }`. Card codes are short and can repeat by chance: the same business day → refused; older → a warning. A number that another rider only typed → a warning too |
| DP-11 | **Open** = `live`, or `unmatched`, or `settled` with money owed. A `live` or `unmatched` one on an order being settled must be ticked or left unticked knowingly (`door_payments_seen`). Settling never clears an `unmatched` one |
| DP-12 | **Every door payment goes to the manager's "To verify" list**, whatever its mode, typed by hand or recorded, with the rider, the cashier, the number and the picture. *Received* → done. *Not received* → **the manager must choose** (owner 12-Q62): **Cashier** = the shortage on her shift, as 05 does today; **Rider** = a debt in 12's ledger, repaid or written off as any short; **Restaurant** = a recorded loss. Nobody may judge a payment he ticked himself (as built). The answer can be corrected: to another choice while the cashier's shift is open (after it closed, her charge stays as it was, with a new line), and to *Received* when the money arrives late: a rider's open charge is closed, and what he had already repaid of it is owed back to him through #17 |
| DP-13 | **Cancel asks first** when an order has a door payment: "Omar paid Rs 1,580 at the door. Did he get the food? Then send it again and settle." |

### 3.7a What happens to a door payment

Three amounts: **shown** = the phone's price when he tapped; **seen** = what the cashier found (DP-5); **due** = the order's price for that mode at the settle, kept with the settle.

**At the settle**

| # | Situation | State | Owed |
|---|---|---|---|
| 1 | Ticked, seen = due | `settled` | nothing |
| 2 | Ticked, or typed by hand, seen > due | `settled` | customer: seen − due |
| 3 | Seen, not ticked (not found, or too low to tick) | `not_counted` | nothing yet: see row 6 |

**When the tap arrives, or later**

| # | Situation | State | Owed |
|---|---|---|---|
| 4 | The order came back or was cancelled, or was paid at the counter or before dispatch | `unmatched` | customer: seen |
| 5 | The tap arrives after its own trip was settled | with a counted payment of the **same trip**: DP-9; booked as his cash: `unmatched`, row 6; covered by **another** payment: `unmatched`, row 7 | |
| 6 | **It proves real, and the order was booked as his cash** | rider paid → `closed`, or `settled` while row 6b is open | **rider:** the cash booked − his unpaid short of that settle. If seen < due: the smaller of cash booked and seen, − his unpaid short. Never below 0 |
| 6b | Row 6, and seen > due | `settled` | also customer: seen − due |
| 7 | **It proves real, and the order is already covered** by another payment, or its cash already went back to a rider | `unmatched` | customer: seen (he paid twice) |
| 8 | A payment from an **earlier trip**, and the order was later booked as **another settle's cash** | `unmatched` | that later rider, by row 6 with **his** settle's short. The return card asks: "Did Omar also pay Bilal in cash?" Yes, or Bilal had tapped Cash → customer: seen |

An order's cash goes back to a rider **once**.

- **Unpaid short (row 6)** = that settle's short − what he repaid − what an earlier return already used. A written-off or lost short counts as unpaid: he never brought that money. A debt from *not received* (DP-12) is not a short and is never mixed in. The part taken off also closes what is **still open** of an owed short, at most that part, so he is not charged twice. *Example: D12 booked as cash Rs 1,740, short Rs 1,740, nothing repaid → cash 0, and his debt of Rs 1,740 is closed. Short Rs 100 on D10 → cash Rs 1,640, and the Rs 100 is closed.*
- **One way out:** #17 `CloseDoorPayment`. `returned` = cash from the cashier's own drawer shift **after a manager approves** (12-Q56, 12-Q61). `resolved` = a manager's note, no cash. Open rows are a day-close **warning**; row 3 is one line there: "Not checked at the door: 2 payments, Rs 3,160".
- **The manager sees what he approves:** the number, seen amount, picture, order, rider, who gets the cash and how much, with "Find this number in the JazzCash account before you approve". Number and picture are read when he opens the request, never stored in it.
- **The rider is told.** When the approval arrives, the desk that asked prints a slip with his name, the order and the amount, for his signature (`PrintDoorReturnSlip`, which also reprints; an approval itself cannot print). `my-trips` carries it for 7 days: "D12: Rs 1,740 was returned to you today by Sana".
- **Z report:** "Door payment returned" (cash out), and for row 6 "JazzCash proved later" (Rs 1,580 in), so the Rs 160 is visible. The invoice stays as issued, at the cash tax rate; how to book the difference is a question for the accountant.
- **Checked by a model** (`docs/reviews/12r_money_model.mjs.txt`): 2,000,000 random histories with two riders, late taps, wrong Came back, shorts, returns and false numbers. 14 ended wrong; in each one looked at, a cashier had ticked with another payment's real number and nobody corrected it. Only the manager's look at the account catches that. v0.6's rules failed in 1 of 4. Not in the model: change money, extra cash, card as its own kind, reopened bills, rounding.

### 3.8 Pictures

| ID | Rule |
|---|---|
| PH-1 | The phone shrinks the picture to at most 1,280 px and 400 KB, as JPEG, and removes its metadata (location included) before storing it |
| PH-2 | It is sent after #16 is accepted. A failed picture never blocks #16, #3 or the settle; the cashier sees "Picture not sent yet" |
| PH-3 | One picture per door payment, chosen before Save (§8.2). The hub accepts JPEG only (checked by its first bytes), at most 512 KB, only from the rider who recorded the payment, also after the settle. `404` is final for the phone |
| PH-4 | Files live in `data_dir/door-photos/<door_payment_id>.jpg`: never in events, the cloud or the nightly backup. Missing file → "Picture not available" |
| PH-5 | Who sees it: `settle-rider-cash` and `close-shift-for-others` holders: on RiderSettle, on the owed-back list, on "To verify" (DP-12), on the manager's return card, and on **Rider cash → Door payments**, a list of the last 30 days. Kept **30 days**, then deleted by the maintenance sweep; deleted at once by `ArchiveCustomer` |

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
| Revoked phone on the road | its next relay or Wi-Fi call answers `DEVICE_REVOKED` → wipes; with no internet, RT-3 limits it to 12 h. Revoking a phone with a trip out warns: "D11, D12 are out. Settle first". Before the wipe it keeps one card without customer details: "D11 JazzCash Rs 1,580 was not sent" |
| The same tap goes by relay and by Wi-Fi | same `command_id` → one result |
| The relay answer is lost | the phone asks again with the same `command_id` |
| Trail chunk sent twice | same `chunk_id` → stored once |

### 3.10 Position and trail (v0.4)

| ID | Rule | Prevents |
|---|---|---|
| GT-1 | **Only during a trip.** Recording starts when the phone has an open trip of the signed-in rider. It stops at the first of: every stop done and the phone back on the staff Wi-Fi; 1 h after the last outcome; **4 h after dispatch**; sign-out; another person signing in. Nothing is recorded otherwise. Points always belong to the rider who was signed in, and to his newest open trip | Watching a person outside work, on his own phone; one rider's road in another's name |
| GT-2 | The service adds type `location` **only while the app is on screen, permission is held and location is on**: at sign-in, and again at every opening of the app. "While using the app" permission is enough, and recording then goes on with the screen off. If Android restarted the app in the pocket, taps and trips keep working without location, a notification says "Open the app to keep location on", and the gap says `app_closed`. If opening it does not bring location back on a phone model (M10), the service is stopped and started again while the app is on screen | A background restart with type `location`: Android 14+ ends the whole app with a security error |
| GT-3 | Position comes from the phone's own GPS (`LocationManager`), which needs no internet and no Google services. One point every **15 s** while moving, every **60 s** while still; one extra point at every tap. A point = time (hub clock), latitude, longitude, accuracy, speed, "mock" flag, tap's `command_id` | |
| GT-4 | **A gap is always explained as far as the phone knows**, in four words: `location_off` (switched off, refused or only approximate), `battery_saver`, `app_closed` (closed, phone off, or waiting to be opened), `no_gps` (no fix). The screens never draw a line across a gap longer than 2 min | A guessed route shown as fact |
| GT-5 | Points are written to the phone's database first, then sent: **the newest every 30 s** while there is a path, then the backlog in chunks of ≤ 100. Kept on the phone until the hub has them, at most 7 days | |
| GT-6 | Location off or refused **never blocks** a trip, a tap or a dispatch. The board says "Location off" (Owner 12-Q60) | Deliveries stopping over a permission |
| GT-7 | **The rider is told.** First sign-in explains in his language what is recorded, when, who sees it and for how long; "I understand" is needed once per phone. During a trip a permanent notification says "Location is on for this trip" | Secret tracking |
| GT-8 | Branch setting **`rider_tracking_enabled`**, default off; it cannot be switched on without the restaurant's point (MP-3). The phone learns it from `my-trips.tracking`. Off → no location permission is asked, nothing is recorded | |

**What the counter sees while a trip is open** (a Delivery-screen device; `take-order` or `dispatch-delivery`):

| ID | Rule |
|---|---|
| GL-1 | **Live map** on the Delivery board: each rider out, with the age of his last point ("2 min ago"), his stops in order, done and left. Older than 3 min → grey, with the reason if known. The restaurant's pin is shown |
| GL-2 | **Find answers a call.** Typing D12, the phone or the name opens the delivery with one line: "Owais · 2 min ago · D10 delivered 1:12 · D12 is next", and "Show on map". No distance and no arrival time is promised |
| GL-3 | Without internet at the restaurant or on the phone the last known point stays, with its age. It is never shown as live |

**The past trail** (`close-shift-for-others`; Manager tools → Rider trips):

| ID | Rule |
|---|---|
| GH-1 | Trips of the last 30 days by rider and date: left, back, distance, stops, time without location |
| GH-2 | One trip on the map with a time list: left 1:02 · D10 delivered 1:12 · **stopped 18 min, 1:20 – 1:38** · D12 delivered 1:44 · location off 1:50 – 1:58 · back 2:05. Each outcome is shown at the point where he tapped it |
| GH-3 | A **stop** = within 50 m for at least 3 min. It gets a name only when one is known: the order tapped there, or "At the restaurant" (≤ 150 m); else just "Stopped 18 min", because a railway crossing or a slow customer looks the same. Computed when read, by one function in `@pos/domain` |
| GH-4 | Mock points are drawn red and counted. The trail is information for a manager; **no money rule and no automatic penalty uses it** |
| GH-5 | Trails are deleted after **30 days** by the maintenance sweep; the hub's own backups keep them up to 7 days more. A customer who is archived keeps no address or phone here, but the rider's road past the door stays until then. GT-7's text says 30 days plus backups |

### 3.11 The relay (v0.4)

```
 phone ── https ──▶ cloud mailbox ◀── https (poll) ── hub
   ▲                (sealed text only)                  │
   └────────────── answers, same way back ◀─────────────┘
```

| ID | Rule | Prevents |
|---|---|---|
| RL-1 | **The hub only calls out.** While any delivery is OUT, and 2 h after the last one, it asks the cloud for messages every **5 s**, at once again when it has answers to hand over, and backs off to 60 s while the cloud is down; else never. No port is opened at the restaurant | The restaurant's hub on the internet |
| RL-2 | **The relay carries five calls and nothing else:** `my-trips`, #3, #4, #16, the track upload. The envelope names the call; it holds no path, method or header. The hub worker has a fixed table of the five, builds the request itself (Host `127.0.0.1:<port>`, caller address `192.0.2.1`, never loopback) and runs it through the same route, guards, session and rules as on Wi-Fi | A second set of rules; PIN, pairing, setup and admin pages reachable from the internet |
| RL-3 | **Everything is sealed between phone and hub:** AES-256-GCM, a random key per device, a fresh random 12-byte nonce sent with each message; device id, message id and direction are bound in. The key is given at sign-in on the staff Wi-Fi, like the session token, and replaced at each sign-in. The hub keeps the newest key and the last one used. **The phone never gives the relay up:** without answers it waits 30 s, 60 s, then 5 min between tries, and is back to normal at the first answer; having no data itself is not a missing answer. For a key it does not know (a restored hub) the hub answers `unknown_key`, unsealed; the phone then asks for the PIN at the next Wi-Fi. **The cloud holds only sealed text**; it does see device ids, times and sizes | Phones, addresses, notes, payment numbers and positions in the cloud (07 OQ-6). Not prevented: someone listening on the staff Wi-Fi, who can already read the PIN and tokens there (RA-7, as every POS device today) |
| RL-4 | The phone signs in to the cloud with its own random relay token. The hub registers only its hash, with the branch key, and removes it at the next call after 24 h from a revoke | Strangers filling the mailbox |
| RL-5 | **The mailbox lives in the cloud process's memory**, never in its database, logs or dumps. A message goes when it is acknowledged, or after **1 h** by a one-minute timer. A cloud restart empties it, and the phones ask again: their queue is the only lasting copy | Sealed customer data staying for days in tables and restore points; a second store to keep right |
| RL-6 | **What may wait, per phone:** one tap (RS-4), one `my-trips`, one track upload. A newer `my-trips` or a lost answer replaces the waiting one. Answers are collected every 5 s while one is awaited, else not. A `my-trips` answer older than the last one applied, by either path, is dropped. Cloud limits: 60 messages a minute and 64 KB each; points are sent with 5 decimals and whole metres, and at most **2 chunks** a message by relay. Pictures, PIN, pairing and app updates wait for the Wi-Fi | New taps waiting behind an hour of old polls; a late answer removing a new trip from the phone |
| RL-7 | Cloud down, restaurant internet down or phone without data → exactly the offline app of §3.4 – §3.6 | |
| RL-8 | The relay runs when the branch switches it on (`rider_online_enabled`, default off). Live position needs both settings; the trail alone needs only GT-8 and also arrives over the Wi-Fi | |

### 3.12 The map (v0.4)

| ID | Rule | Prevents |
|---|---|---|
| MP-1 | **The hub serves the map itself:** one map file of the branch's city (PMTiles, OpenStreetMap data, credit shown), drawn by MapLibre in the client; fonts and icons ship in the client build. The public OpenStreetMap server is not used: its policy forbids offline use and restricts apps like this | A bill per map view, a key to protect, a blank map when the internet is down |
| MP-2 | The file is installed on the hub by a command (`map install <file>`), beside the database, outside the nightly backup. No file → the same screens with the list and ages, without a map | |
| MP-3 | The restaurant's own point is typed or pasted on the owner's delivery page | |
| MP-4 | Security header: `img-src` gains `data:` for `/staff/` only; workers come from the hub itself (`worker-src 'self'`). Checked again with the chosen MapLibre version | |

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
| B-1 | 05 | Day-close warning, "Not checked" line and X / Z lines (§3.7a); shifts fold + `DoorPaymentReturned` (−cash); `AddPayment` inner option `door: true` → `verify_state 'unverified'` for **every** mode kind (today `static_qr` only); To verify shows rider and picture; `VerifyPayment` gains `charge: 'cashier' \| 'rider' \| 'restaurant'`, required for *not received* on a door payment; "same answer" compares outcome **and** charge; `PaymentVerified` v3 with it; `payment_verifications.charge` (§5; old rows and other payments = `cashier`). **Readers that name the cashier filter on `charge = 'cashier'`:** `notReceivedOfShift` (shift close, shift view, reports), `afterCloseOfShift`, `bills-today`; X / Z show one line per choice |
| O-2 | 07 | The owner's leak list (`packages/domain/src/owner-view/fold.ts`) names the cashier only for `charge = 'cashier'` |
| B-2 | 05, 01d | Return card: number and picture sit beside `note_now`, for people who may answer only (`RequestMoneyNow` goes to everyone who sees the card). One shared function computes payee and cash for the card and for the approval |
| P-1 | 03c | Rider slip and delivery bill: a card price line when `door_card_enabled`; goldens with it on |
| K-1 | 01d | Request kind `door_payment_return`, subject the root `order`, answered by `close-shift-for-others`, on the manager-request list: an open one blocks the day close and, by 12 R-2, a re-send. Closing the asking shift closes it `obsolete`: found by kind and `values.shift_id` (the petty-cash code finds its own by the shift as subject, so it needs a second lookup) |
| S-1 | 01a | Delivery settings: `door_card_enabled`, `rider_tracking_enabled`, `rider_online_enabled`, `branch_lat`, `branch_lng` (§5): cloud columns, owner page, optional snapshot keys (absent = off / none); GT-8's check |
| O-1 | 07 | OQ-6 note: sealed relay messages pass through the cloud's memory, ≤ 1 h, never stored; the cloud sees device ids, times and sizes |
| Y-1 | 09, foundation §3 | New cloud module `rider-relay`; tenant scope kind `relay-token` in `tenant-scope.ts`; the hub's third outbound worker, beside config poll and owner push; quiet log level for its routes |
| T-1 | 10 | `map install <file>`; the map file kept by upgrades, not part of a restore |
| W-1 | 00 | Client security header (MP-4); a streaming route for the map file with byte ranges (the static helper reads whole files into memory); the helper also serves `.pbf`, `.json` and `.mjs`, which it skips today (`lib/client-dist.ts`), else the map has no street names. Dot folders stay unserved (`.vite/manifest.json`), and map fonts stay out of the kiosk's precache list |
| C-1 | 13 | L-5 / L4 `ArchiveCustomer` built, calling `eraseCustomerDeliveryTexts` (**now also `note`, and every `came_back_note`**, its ids read from the `DeliveryCameBack` events of the customer's orders, because a re-send clears the id on the key) and `eraseCustomerDoorPhotos`; new refusals of §6.8 |
| U-1 | 04 | Audit: `door_payment_recorded`, `door_payment_returned`, `door_payment_resolved`, `door_payment_charged_to_rider`; `delivery_marked_by_desk` by RC-6; maps for `customer_archived` and `rider_settled` (none exists today) |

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

CREATE TABLE delivery_settled_orders (         -- projection `delivery`: how each order of a rider settle was booked
  settlement_id TEXT NOT NULL,
  root_order_id TEXT NOT NULL,
  trip_id       TEXT NOT NULL,
  booked        TEXT NOT NULL CHECK (booked IN ('cash','door','none')),
  cash_minor    INTEGER NOT NULL DEFAULT 0,                     -- row 6: the cash booked for this order
  dues_json     TEXT    NOT NULL DEFAULT '{}',                  -- due per door mode, for "too low" and row 6b
  cash_back_at  INTEGER,                                        -- row 6 once
  PRIMARY KEY (settlement_id, root_order_id)
);
CREATE INDEX delivery_settled_orders_order ON delivery_settled_orders (root_order_id, trip_id);

ALTER TABLE rider_settlements ADD COLUMN short_used_minor INTEGER NOT NULL DEFAULT 0;   -- row 6: each short once
-- rider_receivables: a projection, dropped, created again and refolded
DROP TABLE rider_receivables;
CREATE TABLE rider_receivables (
  receivable_id     TEXT PRIMARY KEY,
  kind              TEXT NOT NULL CHECK (kind IN ('short','door_payment')),
  payment_id        TEXT,                                       -- door_payment only
  rider_staff_id    TEXT NOT NULL,
  settlement_id     TEXT NOT NULL,
  amount_minor      INTEGER NOT NULL CHECK (amount_minor > 0),
  repaid_minor      INTEGER NOT NULL DEFAULT 0,
  written_off_minor INTEGER NOT NULL DEFAULT 0,
  covered_minor     INTEGER NOT NULL DEFAULT 0,
  business_date     TEXT NOT NULL,
  CHECK ((kind = 'door_payment') = (payment_id IS NOT NULL)),
  CHECK (repaid_minor + written_off_minor + covered_minor <= amount_minor)
);
CREATE INDEX rider_receivables_open ON rider_receivables (rider_staff_id) WHERE repaid_minor + written_off_minor + covered_minor < amount_minor;
CREATE UNIQUE INDEX rider_receivables_short ON rider_receivables (settlement_id) WHERE kind = 'short';
CREATE UNIQUE INDEX rider_receivables_payment ON rider_receivables (payment_id) WHERE payment_id IS NOT NULL;

ALTER TABLE payment_verifications ADD COLUMN charge TEXT CHECK (charge IN ('cashier','rider','restaurant'));  -- null = cashier, as before

CREATE TABLE delivery_door_payments (          -- projection `delivery`
  door_payment_id TEXT    PRIMARY KEY,
  bill_key        TEXT    NOT NULL,
  root_order_id   TEXT    NOT NULL,
  trip_id         TEXT    NOT NULL,
  rider_staff_id  TEXT    NOT NULL,
  mode_id         TEXT    NOT NULL,
  shown_minor     INTEGER NOT NULL CHECK (shown_minor > 0),     -- the phone's price
  seen_minor      INTEGER,                                      -- the cashier's; null until a tick or a return
  state           TEXT    NOT NULL CHECK (state IN ('live','unmatched','settled','not_counted','closed')),
  reason          TEXT CHECK (reason IN ('came_back','cancelled','other_trip','settled','paid')),
  owed_to         TEXT CHECK (owed_to IN ('customer','rider')),
  owed_minor      INTEGER NOT NULL DEFAULT 0 CHECK (owed_minor >= 0),   -- customer rows; a rider's is computed (§3.7a)
  source          TEXT    NOT NULL CHECK (source IN ('rider','cashier')),   -- DP-9
  recorded_at     INTEGER NOT NULL,
  returned_at     INTEGER, returned_minor INTEGER, returned_by TEXT,
  UNIQUE (bill_key, trip_id)                                    -- DP-6; also Q2 and #8 by bill_key
);
CREATE INDEX delivery_door_payments_owed ON delivery_door_payments (rider_staff_id)
  WHERE state = 'unmatched' OR owed_minor > 0;             -- Q2, day close

CREATE TABLE door_payment_proofs (             -- hub state: never reset, synced or logged
  door_payment_id TEXT PRIMARY KEY,
  reference       TEXT,                        -- the rider's, then the cashier's
  reference_key   TEXT,                        -- 05 referenceKey, for DP-10
  photo_at        INTEGER                      -- null = no picture
);
CREATE INDEX door_payment_proofs_key ON door_payment_proofs (reference_key) WHERE reference_key IS NOT NULL;
CREATE INDEX door_payment_proofs_photo ON door_payment_proofs (photo_at) WHERE photo_at IS NOT NULL;  -- PH-5
```

Fold (events only): `TripDispatched` → one `delivery_trip_orders` row per order. `RiderSettled.orders[]` → `delivery_settled_orders`. `DoorPaymentRecorded` → a row in the state, reason and payee the event carries. `DeliveryCameBack` and the key's cancel → `live` becomes `unmatched`, customer. `RiderSettled.door_payments[]` → the outcomes of rows 1 – 3, and a new `cashier` row for one typed by hand. `DoorPaymentReturned` → the state and owed amount it carries; for a rider also `short_used_minor`, `covered_minor` (both carried, never computed in the fold) and `cash_back_at`. `DoorPaymentResolved` → owed 0, `closed`. `DoorPaymentChargedToRider` → a `rider_receivables` row of kind `door_payment`; `RiderShortBooked` → kind `short`. Every reader of an open receivable (Q2 and its "owed / written off" outcome, #9, #10, Z, day close) subtracts `covered_minor`; every reader of a settle's **short** ("short today", the shift view) takes `kind = 'short'` only. All new tables join `DELIVERY_TABLES`. The migration deletes the `delivery` checkpoint, so existing trips are folded again.

Cloud, on `delivery_settings` (`0036`):

```sql
ALTER TABLE delivery_settings
  ADD COLUMN door_card_enabled      BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN rider_tracking_enabled BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN rider_online_enabled   BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN branch_lat DOUBLE PRECISION CHECK (branch_lat BETWEEN -90 AND 90),
  ADD COLUMN branch_lng DOUBLE PRECISION CHECK (branch_lng BETWEEN -180 AND 180),
  ADD CHECK ((branch_lat IS NULL) = (branch_lng IS NULL)),
  ADD CHECK (NOT rider_tracking_enabled OR branch_lat IS NOT NULL);
```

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

CREATE TABLE rider_relay_keys (                 -- the newest and the last used, per device
  device_id  TEXT NOT NULL, key_id TEXT NOT NULL,
  key BLOB NOT NULL, token_hash TEXT NOT NULL, created_at INTEGER NOT NULL,
  PRIMARY KEY (device_id, key_id)
);

-- cloud migration
CREATE TABLE rider_relay_devices (
  tenant_id TEXT NOT NULL, branch_id TEXT NOT NULL, device_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  PRIMARY KEY (tenant_id, branch_id, device_id, token_hash));
```

The live position (last point per open trip) is kept in memory and read from the newest chunk after a restart. Size: 6 riders with 6 h of trips a day, one upload every 30 s, is about 4,300 small rows a day and 130,000 in 30 days. The sweep deletes in batches of 500. Six riders make about 12 small writes a minute.

**Phone:** `trip` (JSON per trip, `staff_id`, `dispatched_at`), `queue` (`command_id`, `staff_id`, `type`, `payload`, `queued_at`, `send_after`, `state`), `photo` (file, `door_payment_id`, `sent_at`), `notice` (refused taps), `point`, `chunk` (v0.4).

---

## §6. Commands, events, queries

### 6.1 #3 `MarkDeliveryDelivered`, #4 `MarkDeliveryCameBack` (changed)

#3 gains `paid_cash?: true`, carried on `DeliveryDelivered`. Script: (1) the grant part of RC-1; (2) read the key (as built); (3) D-2; for the rider arm `key.rider_staff_id = caller`; D-3; (4) time by RC-2; (5) event with `by`. Now `queueable`, `queuedFloor: 'handler'`. Statements unchanged. Errors as built.

### 6.2 #16 `RecordDoorPayment`

Rider device only (`checked-in-handler`: `deliver-orders`), `queueable`, `queuedFloor: 'handler'`, `hashOmit: ['reference']`.

```ts
{ door_payment_id: ulid, order_id: string, trip_id: string, mode_id: string,
  shown_minor: int > 0,             // the price the phone showed
  reference?: string /* trim, 1–40 */ }
```

1. The grant.
2. One read: the trip with this order in it, the key's state, trip and paid flag, and any row with this id or this key and trip (1). Unknown order → `422 ORDER_NOT_DELIVERY`. Not a trip of the caller with that order → `403 PERMISSION_DENIED`. Id used for another order → `409 DELIVERY_ID_ALREADY_EXISTS`. A row for this key and trip → DP-6.
3. Mode unknown or cash → `422 PAYMENT_MODE_INVALID { mode_id }` (0).
4. The state and payee by §3.7a rows 4, 5, 7 and 8, else `live`.
5. Write `door_payment_proofs` (1). The number is held to the mode's pattern at the settle, not here.
6. Append `DoorPaymentRecorded`.

Result `{ changed, state, reason? }`. Handler statements 2.

### 6.3 Events

- `DoorPaymentRecorded { door_payment_id, order_id, trip_id, rider_staff_id, mode_id, shown_minor, state, reason?, owed_to?, has_reference, recorded_at }`
- `DoorPaymentReturned { door_payment_id, order_id, to: 'customer' | 'rider', seen_minor, cash_minor (≥ 0), short_used_minor, covered_minor, settlement_id?, receivable_id?, state_after, owed_after_minor, mode_id (cash), shift_id, alert_id, business_date }`
- `DoorPaymentChargedToRider { door_payment_id?, payment_id, order_id, receivable_id, rider_staff_id, settlement_id, amount_minor, business_date }`
- `DoorPaymentResolved { door_payment_id, order_id, has_note, business_date }`

Stream `delivery`, id = root `order_id`. Audience: `settle-rider-cash` and `close-shift-for-others` holders; Delivery screens get the contentless `delivery_board_changed`.

### 6.4 #8 `SettleRider` (changed) and #17 `CloseDoorPayment`

**#8:** `door_paid[]` gains `door_payment_id` (the recorded one, or a new id for one typed by hand) and `seen_minor` (absent = the due); new `door_payments_seen?: string[]` (≤ 60). Pre-checks, nothing written on a refusal: an open door payment on a key of this settle that is not in `door_payments_seen`, a ticked id that is not open, or a hand-typed row on an order with an open one (DP-9) → `door_payment_changed`; seen < due → `door_payment_low`; DP-10. `reference` stays required and is the cashier's. The booked amount is the fresh `dues_by_mode` due. `RiderSettled` gains optional `orders: [{ order_id, trip_id, booked, cash_minor, dues }]`, `door_payments: [{ door_payment_id, source, mode_id, outcome, seen_minor, owed_minor }]` and `said_cash_order_ids`. +1 statement for the open rows, +1 for the 30 days' numbers when any is ticked (read from `shifts_day` onwards; matched in memory with 05 `referenceKey`).

A client that sends no `door_payments_seen` while one is open is refused, so an old RiderSettle page can never lose one.

**#17** `{ door_payment_id, outcome: 'returned' | 'resolved', reference?: 1–40, seen_minor?: int > 0, customer_paid_later_rider?: boolean, note?: 1–200 }`, `hashOmit: ['reference', 'note']`.
1. `returned`: `settle-rider-cash`; caller ≠ the rider (`403 own_request`); own open drawer shift, else `409 SHIFT_NOT_OPEN`; `reference` and `seen_minor` required; DP-10, else 05's `PAYMENT_REFERENCE_*`. `resolved`: `close-shift-for-others`; note required.
2. The row with its settle and short (1): none → `404 DOOR_PAYMENT_NOT_FOUND`; a key still OUT → `409 DELIVERY_STATE_CHANGED`; `settled` with nothing owed, or `closed` → `{ changed: false }`.
3. Payee and cash by §3.7a rows 2, 4 and 6 – 8, in **one pure function** in `@pos/domain`, used by the ask, the manager's card and the approval. Row 6 also needs that order's cash payment to be still live on its bill (a reopened bill may have swapped it); else row 7. Row 8's answer is `customer_paid_later_rider?: boolean`, required there.
4. `returned` raises `door_payment_return` (dedupe by id) → `{ pending, to, cash_minor }`. **Approval computes step 2 and 3 again**: another payee or amount, a used number, or a closed shift → `409`, nothing written. Else `DoorPaymentReturned`. Cash 0 is allowed: it only closes his debt.
5. `resolved` appends `DoorPaymentResolved`; the note goes to hub state.

**05 `VerifyPayment`** on a door payment: DP-12. `rider` also appends `DoorPaymentChargedToRider` for the booked amount. A later *Received* appends `DoorPaymentChargeLifted { receivable_id, covered_minor, repaid_minor }`: the open part is closed, and what he repaid becomes owed to him (#17 `returned`, by `receivable_id`). A payment returned under row 6 is not on the list, because it was never a 05 payment.

### 6.5 Picture

- `POST /delivery/door-payments/:id/photo` — device session, `rider` device, `image/jpeg`, body limit 512 KB. (1) proof row and its rider = caller, else `404 DOOR_PAYMENT_NOT_FOUND`; (2) first bytes, else `422 DOOR_PHOTO_INVALID`; (3) temp file, then rename; (4) `photo_at`. Repeat → replaces, `200`. Over the limit → `413 PAYLOAD_TOO_LARGE`.
- `GET /delivery/door-payments/:id/photo` — `settle-rider-cash` or `close-shift-for-others`; `image/jpeg`, `Cache-Control: no-store`; none → `404 DOOR_PAYMENT_NOT_FOUND`.

### 6.6 Q3 `my-trips`

Rider device, rider's session, `deliver-orders`. Does not count as activity. Trips of the caller with any key OUT, or DELIVERED and not settled, or a float not returned (≤ 10 trips, ≤ 60 stops).

```json
{ "now_ms": 1798500000000, "tracking": true,
  "trips": [{ "trip_id": "01J…", "dispatched_at": 1798499000000, "float_minor": 100000,
    "stops": [{ "order_id": "01J…", "token_label": "D12", "state": "out",
      "customer_name": "Omar", "phone": "03001234567", "area_name": "Lake View",
      "address_text": "Tower 2, Flat 504", "landmark": "Lift on the left", "note": "Call at the gate",
      "promised_at": 1798502000000, "items": [{ "qty": 2, "name": "Chicken Karahi Half" }],
      "paid": false, "dues": [{ "mode_id": "CASH", "label": "Cash", "kind": "cash", "due_minor": 284000 }],
      "pays_with_minor": 300000, "change_minor": 16000,
      "door_payment": null }] }],
  "returned": [{ "token_label": "D9", "cash_minor": 174000, "at": 1798430000000, "by_name": "Sana" }] }
```

`returned: [{ token_label, cash_minor, at, by_name }]` for 7 days (§3.7a). Name, phone, address, landmark, note and items only for `out` stops. Statements ≤ 6, fixed for any number of stops: trips + keys + orders; texts; lines; `keyCashDue`; open door payments; returns.

### 6.7 Q2 `rider-cash` (changed)

Per rider `phone_has_trip` (memory: his session fetched it). Per delivery `rider_said_cash` and `door_payments: [{ door_payment_id, trip_id, state, mode_id, shown_minor, reference, has_photo }]`; per rider `owed[]` with token, order state, reason, payee and amount. +1 statement (6).

### 6.7a `door-payments`

`settle-rider-cash` or `close-shift-for-others`. The last 30 days, newest first, 50 a page by cursor: token, date, rider, mode, amount, state, reason, number, `has_photo`. 1 statement.

### 6.8 `ArchiveCustomer` (13 L4, as specified in 13 L-5)

In one transaction: `CustomerArchived`; the fold wipes name, phones, addresses, birthday; `customer_texts` rows deleted; `eraseCustomerDeliveryTexts`; `eraseCustomerDoorPhotos` clears `photo_at`, `reference` and `reference_key`, and the files go after commit (the sweep removes any file without a row). A customer with a delivery not SETTLED / CANCELLED → `409 CUSTOMER_HAS_OPEN_DELIVERY`, because the rider still needs the address; one with owed-back door money → `409 CUSTOMER_HAS_OPEN_DELIVERY { reason: 'door_payment' }`; one with an open blacklist entry → `409 CUSTOMER_BLACKLISTED`, because the archive frees the phone number (owner 12-Q57). Audit `customer_archived`. Client: Manager tools → Customers, with a confirm naming what is erased, that it cannot be undone, and **what stays**: the name and phone on old orders and in the event log (13 L-5), and up to 30 days of riders' trails.

### 6.9 `POST /delivery/track` (v0.4)

Rider device; the device token is enough, because an ended session must not lose the trail. Body `{ chunks: [{ chunk_id, trip_id, staff_id, points: [{ t, lat, lng, acc, spd?, mock?, tap? }], gaps: [{ from, to, reason }] }] }`, ≤ 5 chunks, ≤ 100 points each.
1. Setting on, else `409 RIDER_TRACKING_OFF` (the phone stops and deletes its points).
2. The trips (1 read): each trip's rider = `staff_id`, else that chunk is refused as `not_your_trip`, which is final: the phone drops it.
3. Points before `dispatched_at`, in the future or out of range are dropped.
4. Insert, same `chunk_id` ignored (1).
Answer: per chunk `stored` / `not_your_trip`. After commit: contentless `rider_moved` to Delivery screens, at most every 5 s.

### 6.10 `rider-live` (v0.4)

`take-order` or `dispatch-delivery` on a Delivery-screen device. Per open trip: rider, last point, `at`, mock, gap reason, stops `{ order_id, token_label, state, at }`; the branch point. No phone, address or money. 1 statement (trips with keys); positions from memory.

### 6.11 `rider-trips`, `rider-trail?trip_id` (v0.4)

`close-shift-for-others`. List: 30 days, 50 a page, 2 statements. Trail: chunks, trip, its orders with outcome times (3 statements) → points, gaps, stops from the domain function. Unknown or swept → `404 TRIP_NOT_FOUND`.

### 6.12 Relay endpoints (cloud, v0.4)

| Route | Caller | Does |
|---|---|---|
| `POST /v1/rider-relay/phone` | relay token | `{ up?: message, ack: [] }` → keeps the one sent, drops the acknowledged, returns its waiting answers; over a limit → `429` |
| `POST /v1/rider-relay/hub` | branch key | `{ ack: [], down: [], devices?: [] }` → drops, keeps answers, replaces the token list when sent, returns ≤ 50 waiting messages, taps first |

Unknown relay token → `401 RELAY_TOKEN_INVALID`: the phone uses the Wi-Fi path only and wipes nothing. The mailbox is keyed by tenant, branch and device, taken from the credential, never from the body.

**Hub worker:** ask → open each envelope (`{ call, query?, body?, device_token, session_token?, queued_at? }`; wrong key, changed text or an unknown call → dropped and counted) → RL-2 → seal `{ status, body }` → hand over at the next ask. A lost answer is asked for again: commands by `command_id`, chunks by `chunk_id`.

At sign-in on Wi-Fi `/auth/pin` answers a rider device with `relay: { url, token, key_id, key } | null`.

---

## §7. Cross-cutting

| Item | Rule |
|---|---|
| Update | As 05b M-15: checked after each reconnect and hourly; `sha256`; same signing key. Installed whenever **no trip is open**; the queue and pictures are app data and survive the update, so a stuck tap never blocks it. These phones are not managed, so Android asks the rider each time |
| Close / revoke | `DEVICE_REVOKED` or `DEVICE_TOKEN_INVALID` on an HTTP answer → wipe token, trips, queue and pictures, and return to pairing. No answer never wipes |
| CI | `.github/workflows/rider.yml`: PRs run it for `apps/rider/**`, `apps/client/src/**`, `packages/**` and itself; on a lane it is started by hand, because a lane push already uses all 18 jobs; with `tablet.yml`'s `changes` job; one build job: build the web bundle, Gradle unit tests, debug APK; secrets `RIDER_RELEASE_*`; releases `rider-dev`, `rider-lane`, `rider-release-<run>`. The bundle's own tests run in `gate.yml` |
| Package id | `pk.arifchatkhara.rider`; code namespace `pos.rider` |
| Google developer verification | From 2027 Google extends its check to all apps on certified phones worldwide; an unregistered app then needs a special setting with a 24 h wait. **Step 0 task for the owner, before the first rider gets the app:** a verified developer account, with this package and `pk.arifchatkhara.pos` and their signing keys registered. When it reaches Pakistan is not confirmed |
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

`state()` and event `state` (one object: people, session, trips, queue, notices, network, version); `setHub`, `pair`, `signIn`, `signOut`, `deliver({ order_id, mode_id, reference?, photo_id? })`, `cameBack({ order_id, reason, note? })`, `undo(command_id)`, `takePhoto` / `pickPhoto()` → `photo_id`, `closeNotice(id)`, `call(order_id)` (opens the dialler; no call permission), `installUpdate`. A camera capture is written down before the camera opens, so it survives the app being killed. `undo` also deletes the door payment and its picture. Number and picture are asked for before Save, so nothing is added afterwards.

The screens are a separate entry in `apps/client` (`features/rider/`), copied into `apps/rider` at build. For tests and Chrome QA a browser stand-in for `RiderNative` runs the same screens against a real hub. It tests **screens and hub rules only**; the real queue, Wi-Fi and restart behaviour are proved by Gradle tests and on a phone (§10.3).

### 8.3 Counter and manager screens (v0.4)

| Screen | Content |
|---|---|
| Delivery board → Map (kiosk, tablet landscape; a tab in portrait) | GL-1; refetch on `rider_moved`, and every 15 s while open |
| Delivery drawer and Find | GL-2 line, "Show on map" |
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
| R2 | (L2) RC-1: trip's rider on a rider phone passes; another rider, the same rider on a tablet without the grant, a rider phone without `deliver-orders` → 403; the dispatcher passes and is audited; settle writes no such audit row; RC-5: each OUT stop answered, a Came back one is not in the settle; the warning after a hub restart |
| R3 | Desk first, then rider: same → `changed: false`; other → 409; old trip → 409; after settle → same / 409 |
| R4 | RC-4 blacklist flags from a rider phone → 400 |
| R5 | RP-1 – RP-4: approve with 1 and 3 people; a non-rider, `everyone`, screens → 400; emptied list → revoked (never `everyone`); every guarded route, command and query **enumerated** (`listRouteGuards` and both registries), all but the allow-list → 403; `/ws` refused with a valid staff session |
| R6 | (L3) #16: live; second on the trip → `changed: false`; retransmit; id reuse; cash and unknown mode → 422; another rider's trip → 403; each reason of §3.7a recorded, the key re-sent to rider B included; 2 statements |
| R7 | (L3) Settle, §3.7a rows 1 – 3: seen = / > / < due; seen, unticked; not seen → `door_payment_changed`, nothing written; typed by hand: refused beside a recorded one, else creates the row, Rs 180 too much is owed to the customer, and the late tap changes nothing; mode corrected; refused dish with a wallet: seen Rs 1,280, due Rs 1,280 → nothing owed; money identity with cash + wallet + card in one settle |
| R8 | (L4) §3.7a rows 4 – 8, one test each, before and after the tap. Row 6: full cash → Rs 1,740; short as loss, nothing repaid → 0; short owed → 0 and the debt closed; repaid → Rs 1,740; partly and fully written off → no crash, 0; Rs 100 short on another order → Rs 1,640 and closed; two payments in one settle use a short once; seen Rs 1,280 with Rs 300 short → Rs 980 and closed; seen Rs 1,780 → Rs 1,740 to the rider and Rs 200 to the customer. Row 7: paid on both trips, either one ticked → the other is the customer's. Row 8: Bilal paid from his pocket → Bilal; Omar paid him too → Omar; cash goes back once. Bill reopened and the cash swapped → no second return. #17: the Rs 180 return with the ticked payment's own number passes; manager → expected cash falls, slip and reprint, Z lines, `my-trips` line; rejected → still owed; twice → once; changed between ask and approval → refused; shift closed → request closed, a new ask works; re-send refused while asked; a reader who may not answer sees no number; own request → 403; Cancel asks (DP-13) |
| R8b | The pure money function against the model's histories (fixed seeds, 20,000 in the gate): no rider and no customer ends too rich or too poor, no short used twice, every real payment closed or listed |
| R9 | (L5) Card: slip, delivery bill, Q2 and phone show the same price; setting off → goldens byte-identical to today. DP-10: a wallet number used 29 days ago at the counter, at another door or in a return → refused; a card code the same day → refused, older → warning |
| R9b | DP-12: every kind is on To verify; not received without a choice → 400; cashier → shift shortage; rider → debt of kind `door_payment`, "short today" unchanged; restaurant → loss only, and no reader names the cashier (shift close, after close, bills today, X / Z, owner list); cashier → restaurant corrected, with the shift open and closed; *Received* after the rider repaid → owed back to him; judged by the one who ticked → 403 |
| R10 | Picture: accept, replace, not JPEG, too large, other rider, after settle; GET needs the permission; 30-day sweep; nothing in events or backup |
| R11 | `my-trips`: only own trips; contact only on `out` stops; ≤ 6 statements for 1, 10 and 60 stops; polling does not keep the session alive |
| R12 | `app_releases` migration keeps the tablet's rows and staging; the two apps never see or prune each other |
| R13 | Migration keeps every device, profile and open pairing request |
| R14 | `ArchiveCustomer`: 13 L-5's list, address texts and pictures gone; a came-back note on an order later re-sent is gone; open delivery, owed-back money, open blacklist entry → 409; twice → `changed: false`; projection rebuild gives the same result |
| R15 | Projection rebuild of trips and door payments from events alone; trips dispatched before the migration are there after it |
| R16 | Hub up 5 h, rider device paired before the boot: sign in, sweep twice → still signed in; 4 h without a tap → ended |
| R17 | #8 / #17 with a payment whose mode or card setting was switched off after the tap: may be ticked, or returned |
| R18 | RC-7: "said cash" shown and audited when the cashier picks a wallet |
| R19 | Track: another rider's trip → final refusal; two open trips → the newest; before dispatch, future, setting off, chunk twice; ended session still stored; revoked device refused; nothing in events |
| R20 | Stops function: moving, 2 min 59 s / 3 min, drift inside 50 m, stop across two chunks, gap inside a stop, tap names the stop, restaurant, unnamed stop says only its length, mock; no line over a gap |
| R21 | Settings: tracking without the restaurant's point → refused; `my-trips.tracking` follows the setting |
| R22 | `rider-live` without a Delivery screen → 403; no phone, address or money in it; `rider-trail` for a cashier → 403; 30-day sweep |
| R23 | Relay end to end against a real cloud app and hub: the five calls; the same tap also by Wi-Fi → one event; PIN, pairing, picture, `/admin/auth/bootstrap`, `/admin/login-roster`, `/pair/console`, `/setup/provision` and a staff command, each by name → dropped |
| R24 | Relay security: changed text, wrong key, another device's envelope, up sent back as down, newest and last used key; nonces never repeat; **nothing of a message in the cloud database or logs** |
| R25 | Relay life: another tenant or branch sees nothing; one waiting call of each kind; taps before polls; 1 h timer with no hub calling; cloud restart → asked again; hub restored from yesterday → `unknown_key`, PIN at the next Wi-Fi; restaurant offline 4 min → live again by itself within 5 min; a full backlog fits 64 KB; hub polls only while something is OUT; back-off; cloud down changes nothing on Wi-Fi; revoke reaches the phone |
| R27 | Map: the real page loads with street names (`.pbf`, `.json`, worker served), byte ranges, no file → screens work without it; security header unchanged on every other page |

### 10.2 App

Gradle: tap stored before "Saved"; order; one at a time; retry with the same id; one case per RC-3 answer class; queue kept across an app update; no token sent when `/health` names another branch; session expiry waits, notifies on the Wi-Fi and is silent on the road; a relay answer 6 min late moves no time and removes no trip; a changed phone clock, also with a reboot; a tap that always fails does not hold other orders; update with a full queue; an unlisted rider's taps become a card; background restart → taps go on, no crash, gap `app_closed`; recording stops at 4 h with a forgotten tap, at sign-out and when another rider signs in; other rider's session never sends; undo inside 10 s; 12 h wipe; clock offset after a reboot; revoke wipes, no answer does not; update window. Client: each screen en + ur; `12r-rider.spec.ts` with the stand-in: dispatch → trip → cash, wallet, came back → settle with ticks.

### 10.3 By hand, on two phones (one Android 14 or newer, one low-cost brand)

M1 phone locked in a pocket at dispatch → trip saved within 15 s. M2 mobile data on, staff Wi-Fi without internet → hub calls still work. M3 app killed on the road → trip and taps still there. M4 camera opened, app killed, picture kept. M5 out for 5 h, back, PIN, right times on the board. M6 restaurant phone passed between two riders. M7 update offered only after the trip; install and update on a phone where Google's verification is active. **v0.4:** M8 a real ride with data on: board follows within 30 s, Delivered shows at once. M9 the same ride in flight mode: full trail after return, stops within 1 min of a stopwatch. M10 GPS off, Battery Saver on, phone restarted, app closed by the brand's own cleaner, each half way → honest gaps, taps still sent. Exactly: kill the app, wait for its restart, open it, lock the phone, ride 5 min → points exist. M11 battery used in 1 h of trip, written down for both phones. M12 restaurant internet cut during a trip.

---

## §11. Build order

| Step | Work | Spec | Files | Tests |
|---|---|---|---|---|
| 0 | Owner approval; §4.3 rows as version bumps; codes, strings; **owner:** Google developer account (§7) | §4.3, §7, §9 | `docs/specs`, `packages/domain/src/errors.ts` | — |
| 1 | Migration (a), `device_type 'rider'`, allow-list, M95 row | §3.3, RS-3, Annex A | `apps/hub/src/{db/migrations,auth,commands,queries,ws}` | R5, R13, R16 |
| 2 | Migration (b); queued time; #3, #4 | §3.6, §5, §6.1 | `commands/route.ts`, `delivery/commands/mark.ts` | R1 – R4, R18 (hub) |
| 3 | Folds, #16, events | §3.7, §3.7a, §5, §6.2, §6.3 | `delivery/{projection.ts,commands}`, `packages/events` | R6, R15 |
| 4 | `my-trips`, Q2 | §6.6, §6.7 | `delivery/queries` | R11, R8 (reads) |
| 5a | #8, `delivery_settled_orders`, numbers of 30 days | §3.7a, §6.4 | `delivery/commands` | R7, R9 (numbers), R17 |
| 5b | The money function, #17, request kind, card facts, slip, short ledger, day close, X / Z | §3.7a, §6.4 | `packages/domain`, `packages/events`, `delivery/{commands,kinds.ts,projection.ts}`, `alerts/queries/requests-to-answer.ts`, `billing/queries` | R8, R8b |
| 5c | To verify for door payments, `charge` and its readers | DP-12, B-1, O-2 | `billing/commands/{desk-money,payment-desk,shift-close}.ts`, `billing/projections/billing.ts`, `billing/queries/{desk-money,shift,reports,bills-today}.ts`, `packages/domain/src/owner-view/fold.ts` | R9b |
| 6 | The five delivery settings and their owner page; card price on slips | S-1, DP-1, DP-2 | `apps/cloud/src/modules/delivery-settings`, `delivery/door-modes.ts`, `print/render` | R9 |
| 7 | Pictures | §3.8, §6.5 | `delivery/` | R10 |
| 8 | Rider releases | H-3 | `app-update/` | R12 |
| 9 | `ArchiveCustomer` | §6.8 | `customers/`, client Manager tools | R14 |
| 10 | Owner signs off the missing frames | §8.1 | design canvas | — |
| 11 | RiderSettle changes | DP-5, DP-10 | `features/staff/orders/delivery/cash` | client, `12-` e2e |
| 12 | Native core, `rider.yml` | §3.2, §3.4, §3.5, §7 | `apps/rider` | Gradle |
| 13 | Rider screens, stand-in, e2e | §8 | `apps/client/src/features/rider` | client, `12r-rider` |
| 14 | QA loop for the offline app, then M1 – M7 | §10.3 | — | M1 – M7 |
| 15 | **v0.4** Track upload, migration (c), stops function, trail and live queries | §3.10, §5.2, §6.9 – §6.11 | `apps/hub/src/delivery/track`, `packages/domain` | R19 – R22 |
| 16 | GPS in the app | GT-1 – GT-7 | `apps/rider` | Gradle, M9, M10 |
| 17 | Map file, board map, Rider trips | §3.12, §8.3 | hub static route, `features/staff/orders/delivery`, Manager tools | R27, e2e |
| 18 | Cloud relay, hub worker, relay path in the app | §3.11, §6.12 | `apps/cloud/src/modules/rider-relay`, `apps/hub/src/rider-relay`, `apps/rider` | R23 – R25 |
| 19 | QA loop for v0.4, then M8 – M12 | §10.3 | — | M8 – M12 |

The offline app (steps 1 – 14) can go to the restaurant before steps 15 – 19 are done. The app of step 12 already asks for nothing about location; step 16 adds the notice and the permission.

Steps 1 – 9 and 12 do not wait for the frames. No door payment can be recorded in production before step 11 is merged: until then no rider phone exists.

---

## §12. Done and open

### 12.1 Done

R1 – R25, R8b, R9b and R27, Gradle and client tests green; §10.3 recorded; QA round closed; owner dry run: one trip with cash, JazzCash with a picture, card, and one came back, settled to the rupee, and one door payment returned.

| Story | Tests |
|---|---|
| G1-3 card and wallet at the door | R6 – R9 |
| G1-4 the rider records his own steps | R1 – R4, `12r-rider` |
| G1-5 offline, sync on return | R1, Gradle, M2, M3, M5 |
| G1-6 separate app | R5, R12, M7 |
| 12-Q58 where is my rider; where did he go | R19 – R25, M8 – M12 |
| G1-9 short recorded against the rider | R7 (`not_counted` → cash due) |

**Endpoint checklist:** `mark-delivery-delivered`, `mark-delivery-came-back` (R1 – R4); `record-door-payment` (R6); `close-door-payment`, `print-door-return-slip`, `door-payments` (R8); `settle-rider` (R7); `rider-cash` (R7, R8); `my-trips` (R11); photo POST / GET (R10); `/app/android/*` (R12); `archive-customer` (R14); `/delivery/track` (R19); `rider-live`, `rider-trips`, `rider-trail` (R19 – R22); relay phone / hub (R23 – R25).

### 12.2 Fix map — hostile run 1

*(Row numbers in the older maps are those of the version they were fixed in.)*

B-1 → RS-3, H-4, R16. B-2 → DP-7, RC-1, §6.2. B-3 → DP-10, #17, K-1. M-1 → DP-6, DP-7, §5. M-2 → DP-9. M-3 → #8 `door_payments_seen`. M-4 → RP-4, H-2, R5. M-5 → RA-9, §7. M-6 → RA-3, §8.1. M-7 → DP-11. M-8 → RC-3. m-1 → RC-7. m-2 → PH-3, PH-5. m-3 → C-1, §6.8. m-4 → B-1, P-1, H-4 rows. m-5 → RA-7. m-6 → Annex A. m-7 → §7. m-8 → §8.2. m-9 → RC-5. m-10 → §6.2. m-11 → §11, §12. n-1, n-2 → §1, RP-1.

**Targeted check of v0.2:** T-1 → DP-9, §5. T-2 → #17 step 3, K-1. T-3, T-4 → DP-10, #17. T-5 → K-1, R8. T-6 → PH-5, §6.7a. T-7 → RA-9. T-8 → DP-7, R17. T-9 → §6.1, §6.4, U-1. T-10 → C-1, R14. T-11 → §7. T-12 → DP-9. T-13 → DP-6. T-14 → RA-7. T-15 → §2.

**Check of v0.6:** C-1 → DP-10. C-2 → row 8. C-3 → rows 3, 6, `dues_json`. C-4 → DP-9, rows 2, 6b. C-5 → rows 5, 7. C-6 → `rider_receivables.kind`, DP-12. C-7 → B-1, O-2, §5. C-8 → `covered_minor` on the event. c-1 → `PrintDoorReturnSlip`. c-2 → §6.12, R24. c-3 → RC-2. c-4 → B-2. c-5 → W-1. c-6 → §6.4. c-7 → §6.8. c-8 → RS-5. c-9 → #17 step 3. c-10 → §6.6. c-11 → §5, §11. c-12 → R7 – R9b. n1, n2 → §3.7a, MP-2, R6.

**Hostile run 3 (v0.5):** B1, M1, M2, M3 → §3.7a, #8, #17, R7, R8. M4 → DP-10, B-2, §3.7a. M5 → RL-3, R25. M6 → RC-3, RS-4, RS-6, §7. M7 → §7, step 0. M8 → §3.7a (slip, `my-trips`, day-close line). m1, m4 → RC-5. m2 → RC-2. m3 → §3.9 revoke, RS-6. m5 → RL-6. m6 → W-1, R27. m7 → DP-13. m8 → GT-2, M10. m9 → DP-12. m10 → RL-3 (P-256 step dropped). m11 → §6.8. m12 → §10. n1 → §11. n2 → §3.7. n3 → RL-4. **Cut as proposed:** the P-256 step, half the gap reasons, `addReference`, replacing a picture. **Kept by the owner:** own map (12-Q63), one spec (12-Q64). **Kept by the lead:** the backlog by relay (12-Q58 asks for the trail as soon as there is internet) and staged releases (they exist for the tablet).

**Hostile run 2 (v0.4):** F-1 → RC-2. F-2 → RL-6, GT-5, GT-8, RL-1. F-3 → RL-2, RP-4. F-4 → RL-5. F-5 → GT-2, RA-3. F-6 → GT-1. F-7 → deferred. F-8, F-9 → DP-10, #17. m-1, m-2 → RL-3. m-3 → RS-3. m-4 → GH-3, GT-8. m-5 → GT-4. m-6 → GT-1, §6.9. m-7 → MP-1, MP-4, W-1. m-8 → T-1, Y-1, §5, step 6. m-9 → GH-5. m-10 → §5.2. m-11 → K-1. m-12 → §7. m-13 → RL-1, Y-1, §6.12. m-14 → §10. n-1 – n-3 → RP-4, R27, tables.

**v0.4 sources checked 2026-12-29:** Android foreground service types and while-in-use limits (developer.android.com, "Restrictions on starting a foreground service from the background", "Foreground service types are required"); OpenStreetMap tile policy (operations.osmfoundation.org/policies/tiles); PMTiles (protomaps.com/faq).

### 12.3 Open questions (owner)

None. 12-Q53 – 12-Q64 are answered (§3.1). For the accountant: how to book the Rs 160 of §3.7a row 6.

### 12.4 Taken without asking, and deferred

**Taken without asking, for the owner to change:** pictures kept 30 days; customer details off the phone 12 h after dispatch at the latest; `door_card_enabled` is off until a restaurant switches it on; a rider sees returns to him, but not his short or debt, in the app.

**v0.4, from the lead's proposal, for the owner to change:** location only during a trip; trails 30 days, managers only; both settings off until switched on.

**Deferred:** a saved map point per address, with the distance to it and a "marked far from the usual place" note (needs two agreeing deliveries and a reset when the address changes, or one wrong tap accuses honest riders); arrival times by road; a tracking link for the customer; a rider's position in the owner app; blacklist from the phone; rider reports (07).

### Annex A — places that list device types

`devices` and `pair_requests` CHECKs; `DeviceType` (`packages/domain/src/enums.ts`); `DevicePaired` v1 enum (additive value); `approve-pairing-request.ts` payload and page (`KIND_KEY`, `KIND_ICON`, `profileForKind`, `suggestDeviceName`); `pair-requests.ts` hint; `staff-session.ts` `LOGIN_TYPES` (+ rider); `admin-session.ts`, `recovery-link.ts` (**not** rider); `pin.ts` `checkDeviceAccess`; `apply-directory.ts` empty list (today any non-`phone` device becomes `everyone`; a rider device must be revoked); `staff-roster.ts`; `app-update/routes.ts`, `cli.ts`; `admin/page.ts` groups and icons; `screensOffered` (→ none); `SetDeviceProfile` validation; `alerts/routes.ts`, `alert-sockets.ts`, `bindings.ts` (**not** rider); `open-shift.ts`, `tables/queries.ts` (**not** rider). Also: `auth/device-upgrade.ts`, `orders/audiences.ts`, `orders/catch-up.ts`, `tables/audiences.ts`, `billing/index.ts`, `alerts/targets.ts` (**not** rider); `packages/domain/src/device-form.ts`, `apps/client/src/features/devices/ApproveForm.tsx` (+ rider). Re-grep at build.
