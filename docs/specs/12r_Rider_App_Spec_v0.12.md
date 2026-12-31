# 12r Rider App — Module Spec

## §1. Header

| | |
|---|---|
| Module | 12r Rider App: a separate Android app for the restaurant's own riders, door payments, and 13's `ArchiveCustomer` (the "L" slice of 12, task 12) |
| Version | **v0.12** (2026-12-30). v0.12, second round (same day) = QA R-24, R-25, R-27, R-29: a second payment of the same trip has its own row once the first is counted or closed (#17); how the rider and the desk learn of cash given back (§3.7a), and the amount to check after a free dish (DP-5). v0.12 = QA R-18: a trip stays in `my-trips` while one of its bags is not answered (§6.6), so §6.6 and RT-4 agree; R-14: a tap made without signal shows its own time in the log and the order window (RC-2, 04 v1.0.18); no owner ruling changed. v0.11 = two findings of QA, no owner ruling changed: `my-trips` tells the phone what the hub knows about a stop, `rider_said` and `bag` (RT-4, §6.6; R-01, R-05), and the Delivery board's "to hand in" is the Cash desk's sum (§4.3 D-2; R-02). v0.10 (2026-12-29) = one correction found while building `doorMoney`: money already given back to the customer is never paid again (§3.7a, §6.4), one while building `VerifyPayment`: money of another trip found under another number asks about cash first (DP-12b), and three small additions to `RiderNative` (§8.2); one new owner ruling, 12-Q69 (§3.1). **The owner approved pictures A (15 screens, canvas page "Rider app") on 2026-12-29 and pictures B (11 screens, page "Rider payments") and C (8 screens, page "Rider location") on 2026-12-30.** The live map pins only what a phone reported: no pin for a stop that is not done yet. **v0.8 was approved by the owner on 2026-12-29.** v0.9 = the technical corrections found while writing the pseudocode against the code (`docs/plans/12r-pseudocode/`, P-1 – P-19, map §12.2); no owner ruling changed. Earlier rounds: `docs/reviews/12r_*` |
| Inherits | Shared Standards from **Foundation v1.22** §6; not redefined here |
| Depends on | 12 Delivery v1.7; 13 Customers v1.2; 05 v1.0.104; 05a v1.0.16; 05b v1.0.3 (patterns only); 00 HPA v1.25; 01a v2.23; 03c; 04 |
| Numbers since `main` came in (2026-12-30, with inventory 8C and 9) | Hub migrations 0059 – 0066 (`rider_device`, `rider_outcomes`, `rider_money`, `rider_relay_keys`, `rider_track`, `door_returns`, `door_payments_per_trip`, `door_photo_due`), were 0054 – 0061 on the lane; cloud 0049 – 0051 (`door_card`, `rider_position`, `rider_app`; 0048 is 08e's `buyer_skip`), were 0048 – 0050 until 08e. The rows of §4.3 stand in 00 v1.29, v1.30; 01a v2.28, v2.29; 01d v1.3.52; 03c v1.0.46; 04 v1.0.16 – v1.0.19; 05 v1.0.115, v1.0.116; 05a v1.0.19 – v1.0.21; 07 v0.9.17, v0.9.18; 09 v0.13; 10 v0.25; 12 v1.9 – v1.11; 13 v1.3; foundation draft v1.26 |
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
| **12-Q58** | **The app also works online:** the counter sees where a rider is when a customer calls. With his internet off, the phone keeps recording, and the restaurant later sees where he went, where he stopped and for how long, and where each delivery was marked. **Reading taken from the lead's proposal:** only during a trip; kept 30 days; ~~the past trail for managers only~~ (12-Q69: whoever has the Delivery screen) | §3.10 – §3.12 |
| ~~**12-Q59**~~ | Replaced by 12-Q61 the same day | |
| **12-Q60** | A rider without location **may still deliver**; the board says "Location off" | GT-6 |
| **12-Q61** | A rider who handed in cash for a wallet or card payment that later proves real gets back **all the cash he handed in for that order** (Rs 1,740, not Rs 1,580), after a manager approves. The difference is the restaurant's cost. What he was short in that settle and never repaid is taken off | §3.7a |
| **12-Q62** | A ticked payment that never arrives: **the manager decides each time** who carries it: the cashier, the rider or the restaurant | DP-12 |
| **12-Q63** | The counter has **its own map from the first version** (the review proposed a list first) | §3.12 |
| **12-Q64** | This stays **one spec** (the review proposed two). Build order: the offline app first (§11) | §11 |
| **12-Q65** | A wallet or card payment that is not in the account yet may wait: **"Check later"**. The rest of the rider's orders are settled, that one stays open | DP-14 |
| **12-Q66** | A rider may **not** take cash and send the wallet price from his own account to keep the difference. **He is told; the system does not check it** (the review proposed a check of the sender's name) | DP-15 |
| **12-Q67** | "Not received" and the manager picks Rider: he owes the order's **cash price** (Rs 1,740), not the wallet price | DP-12 |
| **12-Q68** | A payment that is a little too low and proves real: the rider gets his cash back **minus only what is missing** (Rs 1,740 − Rs 10 = Rs 1,730) | §3.7a row 6 |
| **12-Q69** | (2026-12-30) **Who has the Delivery screen also sees where a rider went, where he stopped and for how long**, on the open trip and on past ones, so that he can answer a customer. Replaces "the past trail for managers only" in 12-Q58 | §3.10, §6.11 |
| **12-Q70** | (2026-12-30, answer: "Yes") **A payment that never came is booked with all that is gone, whoever carries it.** Seen Rs 3,150 for an order of Rs 1,575, Rs 1,575 handed back in cash, then *Not received*: the rider owes his cash price plus the Rs 1,575 (as before), and the **cashier** or the **restaurant** now carries Rs 1,575 + Rs 1,575 = Rs 3,150, no longer only Rs 1,575. The manager still chooses who | DP-12 |
| **12-Q71** | (2026-12-30 19:44) **"The rider app comes into main switched off by default, and with it off nothing changes for the counter, delivery and the kitchen. Show me the test that proves it."** | §3.1a, R-OFF |
| **12-Q72** | (2026-12-31 00:57) **"Yes, repairs of faults that main has today stay on for everyone, also with the rider app off."** The line: "A repair makes an existing screen do what its spec already says." Everything new is behind the switch: "a new button, a new question, a new status, door payments, the riders' part of a report, a changed rule. If you are not sure, it is new and goes behind the switch." | §3.1a SW-5, R-OFF |
| **12-Q73** | (2026-12-31 21:08) **"Yes, the repairs list (12r-off-list.md) is OK, the PAISA lines too. When 08e is on main, QA is clean and the full CI is green, merge the rider app into main, switched off. No need to ask me again, unless a new line that changes money comes onto the list."** The list is the file as it stood at his answer (every line in it, with the four that only make text readable: R-26, R-49, R-38 twice). A new line that can change an amount, a drawer or a bill goes to him first; any other new line needs its section of `main`'s spec (12-Q72) and the lead's review. A merge is not an install |

### 3.1a The switch (⚠️ v0.12, 12-Q71)

Until now only card at the door, the position and the online part had a switch; the counter's new questions were there for everyone.

| # | Rule |
|---|---|
| SW-1 | Branch setting **`rider_app_enabled`** (delivery settings, default **off**; own cloud migration, the next free one; optional snapshot key, absent = off). The owner's Delivery page shows it first, with one sentence. `door_card_enabled`, `rider_tracking_enabled` and `rider_online_enabled` count only while it is on |
| SW-2 | **Off, the hub:** no rider phone can be paired and no rider can sign in on one: `409 RIDER_APP_OFF` (append to foundation §6.2 and `errors.ts`). The delivery commands and reads answer as 12 v1.7 says: no bag question and no bill that waits for it, no "delivered after all", no payment recorded at the door from the counter's screens. **⚠️ (QA R-89) A phone that is still signed in gets no order that left after the switch went off:** the hub leaves it out of `my-trips` (staff Wi-Fi and relay) and refuses its taps with `RIDER_APP_OFF`, so the counter settles that trip as 12 v1.7 says. When the switch comes on again, the trip is on the phone |
| SW-3 | **Off, the screens** of the counter, the tablet, the manager and the owner are `main`'s: the settle, the board, the delivery's panel, Came back, To verify, the day close, the reports and their papers, Devices (type "rider" is not offered). No Door payments, no Map or Rider trips, no Customers page in Manager tools |
| SW-4 | **Money never disappears with the switch.** A tap a rider made while it was on is still taken (DP-7). An open door payment, a bag not answered and a return stay on the counter, with their buttons, until they are done; then the screens are `main`'s. **⚠️ (QA R-89) An order that left while it was on stays on his phone until it is settled or back at the counter,** and only a rider who has such an order may still sign in while the switch is off (his 4 hours ran out, or his phone started again). Pairing stays refused. A tap that is still on a phone after that is not lost: it waits there and goes when the switch is on |
| SW-5 | ⚠️ **(12-Q72) Repairs of faults that `main` has stay for everyone; all else is behind the switch.** A line stands in `docs/plans/12r-off-list.md` only if it names the section of `main`'s own spec that the screen did not follow. No such section, or a doubt = new, so behind the switch. Each line: the screen, what was wrong, what is right now, `main`'s spec section, the test. **PAISA** marks each line that can change an amount, a drawer or a bill: it needs a test with the switch off, and QA looks at it with the rider app OFF. Before the merge the owner sees the list in simple Hinglish, one line each |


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
| RS-5 | Sign-out is refused while his taps are unsent: "2 taps are not sent yet". On a restaurant phone another listed rider may still sign in; the first rider's taps stay stored under his name, his customers' details are wiped, and the taps go at his next sign-in. When a phone changes hands and the first rider is still signed in, it asks "Kashif is signed in. Take over?" (`takeover`, as 05a built it). Taps that can never be sent (RS-4) do not hold him: sign-out is allowed when only those are left, and they stay stored |
| RS-6 | If he never signs in again, the counter marks the orders; his taps then answer "same" or `DELIVERY_STATE_CHANGED`, and close (RC-3). Taps of a person **no longer listed** on the phone become a card for the counter, without customer details: "2 taps of Owais were never sent: D11 JazzCash Rs 1,580, D12 cash" |

### 3.5 The trip on the phone

| ID | Rule |
|---|---|
| RT-1 | The phone shows the amounts it got at the last fetch. While the hub answers, each poll refreshes them. At settle the desk's fresh amount wins (S-12) |
| RT-2 | **Order of stops** = dispatch order; the rider may open any stop |
| RT-3 | **Customer details of a stop** (name, phone, address, landmark, note) are wiped when its outcome is accepted by the hub, on a confirmed revoke, and at the latest **12 h after dispatch**, whether or not the hub answers |
| RT-4 | After the last stop, "Hand in at the counter" shows cash to bring = Σ cash due of his **delivered** stops + change money, plus **bags to bring back** (each is ticked at the counter, RC-8). It is cleared when `my-trips` no longer returns the trip; an order left on "Check later" stays as one line: "D12: the counter is checking the payment". **⚠️ v0.11 (QA R-01, R-05): the same on every phone.** A delivered stop counts at its cash price, whoever marked it, unless it is paid, has a door payment of this trip, or he said "already paid". A stop he said cash for that the counter marked Came back meanwhile still counts, as before. A bag counts only while the hub has `bag: "waiting"`, or while his own Came back is not sent yet: a Came back by the counter is no bag to bring. His own tap that waits on this phone goes before the hub's word; else the hub's word goes before what the phone remembers. It stays the phone's own sum, never the settle's "should" (extra cash of DP-16 and an earlier trip's payment are not in it) ⚠️ v0.12 second round (QA R-62 to R-64): the app stays upright; amount, address and the field he types in are visible with letters up to 200 %, the page scrolls with its buttons when there is little height. The phone's back button goes one page back and leaves the app only from the first page; what he typed stays. After he signs out himself the phone asks "Who is riding?"; the money of the last rider is not shown to the next |
| RT-5 | A tap may be undone for **10 s**: it is stored at once, and sent only after the 10 s. Later corrections are the desk's |

### 3.6 Outcomes from the rider (changes 12 #3, #4)

| ID | Rule |
|---|---|
| RC-1 | **Who:** the caller holds `dispatch-delivery` (as built), **or** the device is a `rider` device **and** the caller is the trip's rider **and** he holds `deliver-orders`. Else `403`. `trip_id` is compared first, so an old trip's tap gets D-2's `409`, not `403` |
| RC-2 | **When:** `delivered_at` / `came_back_at` = the tap's time, limited to `[dispatched_at, now]`. The phone stores each tap and point with its **running clock** (`elapsedRealtime`) and a boot id, and turns them into hub time when sending. The offset comes only from a direct Wi-Fi answer. Taps made after a reboot on the road wait for no one: they are sent with the wall clock's time, held to the same limits. ⚠️ v0.12 (QA R-14): where a person reads when it happened, it is the tap's time: the order window says "Delivered 8:48 AM" and "Came back 8:52 AM"; the Activity log keeps its order by arrival and adds "tapped 8:52 AM" when the two are a minute or more apart |
| RC-3 | **Which answers are final.** `2xx` → done. Every `4xx` except those below → the tap leaves the queue and becomes a card the rider must close: "D12: the counter marked this Delivered". `401` session codes → RS-3. `426`, `429`, guest network, not provisioned, `5xx` and no answer → the tap stays and is retried with backoff (RS-4) |
| RC-4 | The rider's Came back has a reason and, for Other, a note. `blacklist` and `ask_blacklist` from a rider device → `400`; the counter does that |
| RC-5 | **At the settle, every OUT stop is asked: "Delivered or Came back?"** before the total, because its tap may still be on the phone. Came back → #4 from the desk; it is then not in the settle. RiderSettle also says "Owais's phone has not sent these yet. Ask him to open the app" when his session fetched this trip or, after a hub restart, when a rider phone he is listed on was seen since the dispatch. When another rider has that phone now: "His taps are on the phone Kashif has. Ask him, or use his slip" |
| RC-6 | **Audit:** `DeliveryDelivered` and `DeliveryCameBack` gain optional `by: 'rider' \| 'desk'`. `delivery_marked_by_desk` is written for `by: 'desk'` from #3 / #4. `SettleRider`'s own Delivered carries no `by` |
| RC-7 | #3 gains optional `rider_said: 'cash' \| 'already_paid'` (DP-3). RiderSettle shows "Owais said cash" or "Bilal said: already paid"; the `rider_settled` audit names the orders where the cashier booked something else |
| RC-8 | **The bag is checked.** A Came back marked **by a rider** starts as "bag not checked". At the counter each is answered once with #18 `ConfirmBag`: **Here** (`dispatch-delivery`), or **Not here** (`close-shift-for-others` only, note required). Until then RiderSettle refuses that rider's settle (blocker `bag_not_checked`), and the order cannot be cancelled (12's delivery guard, `DELIVERY_BILL_FROZEN`). A re-send, or RC-9, answers it by itself. The dispatcher's own Came back is already checked: the bag is in front of her ⚠️ v0.12 second round (QA R-47): after *Not here* the board's card and the order window say "Bag lost" |
| RC-9 | **A wrong Came back is corrected on the same trip.** #3 from the desk (`dispatch-delivery`) with `after_came_back: true`: CAME_BACK → DELIVERED (paid → SETTLED), while the key's trip is unchanged and no order of it is cancelled. No new dispatch, slip, bill or notification. `delivered_at` = the came-back time. Its door payment, if any, is `live` again. This narrows 12 D-3; D-8 stands ⚠️ v0.12 second round (QA R-52, R-53): only a cancelled ROOT order stops it, not a cancelled addition; the refusal says why (`reason: 'request_open'`: "A request for this order waits for a manager") |

### 3.7 Door payments

| ID | Rule |
|---|---|
| DP-1 | **Branch setting `door_card_enabled`** (delivery settings, default **off**). Off → everything is as today. On → active modes of kind `card` pass `doorModes` under the same tests as wallets (tax rate set; authority code when fiscalized) |
| DP-2 | With it on, the card price prints on the rider slip and the delivery bill, shows on Q2 `door_dues` and on the phone, and S-12 accepts the mode (`card_mode` is returned only when the setting is off). Prices come from `dues_by_mode`; **no tax rule changes here** |
| DP-3 | On Delivered for an unpaid order the phone asks **"How did they pay?"**: Cash Rs 1,740 / JazzCash Rs 1,580 / Card Rs 1,580. On an order that was **sent again** there is a fourth button, **"Already paid"**. Cash and Already paid send #3 with `rider_said`. Another mode sends #16 and then #3. No part payments |
| DP-4 | For a non-cash mode he may add the **number**, a **picture**, both or neither. The picture comes from the camera or the phone's photo picker (no storage permission) |
| DP-5 | **RiderSettle lists every open door payment** of the rider's orders with mode, amount, number and "See picture". To tick **Checked** the cashier enters the number and **the amount she saw** in the account or on the slip (prefilled with the phone's). At most one tick per order. She may correct the mode. One she saw and did not tick → the order is cash due ("Not checked: Owais must bring Rs 1,740") or waits (DP-14). **A payment of an earlier trip cannot be ticked when this trip's rider said cash** (`door_payment_invalid { reason: 'rider_said_cash' }`): it stays `unmatched`, and row 8 decides. When he said nothing, the cashier must ask "Did Bilal take cash for D12?" and answer No to tick it (`rider_took_cash: false`). ⚠️ v0.12 second round (R-27): the amount is prefilled only when the phone's amount is what the order costs in that mode **now**; after a free dish or another change it is empty, and she types what she saw |
| DP-6 | **One door payment per order per trip.** The same mode and amount again → `{ changed: false }`; a different one → `409 DELIVERY_STATE_CHANGED`, so the rider gets a card and tells the counter. On a re-sent order each trip keeps its own, and both show |
| DP-7 | **Money that was paid is always recorded.** #16 is refused only for an unknown order, a trip this rider did not ride with that order, a cash mode, or a mode id the branch never had. A mode or card setting switched off after the tap does not stop the tick (row B-3: 05 refuses it today) |
| DP-8 | A paid order never asks for payment on the phone |
| DP-9 | **Typed by hand:** a cashier may still mark an order paid at the door without a recorded payment (S-12). This **creates** the door-payment row of that order and trip, with number and seen amount; the rider's late tap for the same trip then answers `{ changed: false }` **with that row's id**; the phone sends its picture to that id, and his number is kept when the row has none. If the order has an open recorded one, she must use that row, not a second one |
| DP-10 | **A number counts once.** One shared function in the hub, `numberCountsAt(mode, reference, except)`, answers for the last **30 days**: 05 payments not removed and not marked *not received*, door payments ticked or returned, and open return requests; `except` = this payment's own row and its own 05 payment (`payment_id`). The same number twice in **one** settle is refused too. Used by **#8, #17, the correction to *Received*** and, for the door side only, **05's `AddPayment` at the counter** (05 keeps its own one-day check of 05 payments). Wallet → `door_payment_invalid { reason: 'duplicate_reference' }`, at the counter `PAYMENT_REFERENCE_DUPLICATE` with the order's label. Card codes are short and can repeat by chance: the same business day → refused; older → a warning |
| DP-11 | **Open** = `live`, or `unmatched`, or `settled` with money owed. A `live` or `unmatched` one on an order being settled must be ticked or left unticked knowingly (`door_payments_seen`). Settling never clears an `unmatched` one |
| DP-12 | **Every ticked door payment goes to the manager's "To verify" list**, whatever its mode, typed by hand or recorded, with the rider, the cashier, the number and the picture. (One returned under row 6 was judged on its return card.) *Received* (`verified`) → done; `flagged` as in 05. *Not received* → **the manager must choose** (owner 12-Q62): **Cashier** = the shortage on her shift, as 05 does today; **Rider** = a debt in 12's ledger of the order's **cash price** (12-Q67) plus any "too much" already handed back, less cash he had already brought for that order (DP-16); **Restaurant** = a recorded loss. *Not received* also cancels "too much" still owed to the customer. Nobody may judge a payment he ticked himself (as built). ⚠️ v0.12 second round (QA R-33, R-35): the refusal of his own payment says "Someone else must check your own payment" on every screen that has the button. Where the answer is shown (Activity log, Money trail, both also in the owner app) it names who carries it: "Not received: Sana", "Not received: Owais", "Not received: the restaurant". The Money trail keeps one row per step; its sum by person counts a payment once, by the answer that stands now, on a line "Not received" of its own, and not at all when it was received in the end. (R-34): the printed X is built from the same report as its screen ⚠️ **(12-Q70):** for Cashier and Restaurant the amount is the booked payment **plus the "too much" already handed back** (`to_customer_minor` at the answer), kept on `PaymentVerified` as the additive `given_back_minor`. It is a line of its own, as today: on the shift, X, Z, Money trail, log and owner app under "Not received" with who carries it. It is never a second movement of cash: expected cash, the count's difference and the method's total stay as they are, because the cash left with "Door payment returned". A changed answer moves the whole amount; *Received* takes all of it back |
| DP-12b | **The answer can be corrected at any time**, to another choice or to *Received*. Every change **away from Rider** lifts his charge: what is open closes, what he repaid is owed back to him (#17 by `receivable_id`), cash of DP-16 is free again. *Received* checks the number again (DP-10; it may count elsewhere by now → `409 PAYMENT_NOT_VERIFIABLE { reason: 'number_used', identifier }`) and brings back the "too much" owed. ***Received* under another number:** the manager may give the number and amount it really came under, or pick this order's other payment; the ticked payment takes that number, the other row closes. Amount below the booked one → `door_payment_low`: he chooses Not received → Restaurant and closes the other with a note. ⚠️ v0.10: **when the money found is of another trip than the settled one** (its row, or a number nobody recorded on an order that went out more than once), the manager must first ask "Did Bilal take cash for D12?", as at the settle (DP-5): only No is taken (`rider_took_cash: false`), and never after he said cash (`409 PAYMENT_NOT_VERIFIABLE { reason: 'rider_said_cash' }`); if he did take it, the answer is Not received → Rider, and #17 then gives Omar his earlier payment back by the question of row 8 ("the rider's own" → refused: correct the ticked one here). **Taking a payment off its bill** (reopened) also lifts a Rider charge on it. **A closed shift never changes:** the Cashier charge has a start and an end time; a change after her shift closed is an "after close" line, plus or minus |
| DP-13 | **Cancel asks first** when an order has a door payment: "Omar paid Rs 1,580 at the door. Did he get the food? Then mark it delivered (RC-9) and settle." |
| DP-14 | **Check later (12-Q65).** RiderSettle offers it on every order whose rider says it was paid by wallet or card. That order is simply **left out of #8** and stays DELIVERED; an OUT one is first marked Delivered. Nothing new is stored. Rider cash lists it with its age: "Check later: D12, JazzCash Rs 1,580, since 9:14". It is finished by another #8: ticked (cash handed in may be 0), or turned into his cash. Like every unbilled delivery it stops the day close (as built, with 12's carry-over as the manager's only way past it) |
| DP-15 | **The rider's rules (12-Q66)**, one page at the first sign-in, "I understand" once per person and phone: cash the customer gives is handed in as cash; he never pays for a customer from his own wallet or card account. No check, no report |
| DP-16 | **Extra cash gets an order.** When he hands in more than is due, RiderSettle asks "Which order is this Rs 1,740 for?" and lists his came-back orders and the ticked ones of this settle; "I don't know" is allowed. Named extra counts once: **as brought** when that order is settled with him again, or against his debt when its payment is *not received*. If the order is paid **without** it (paid in cash another way, its payment *received*, or cancelled), it goes back through #17, and the manager answers whose cash it was: **the rider's or the customer's**, who may have paid twice |

### 3.7a What happens to a door payment

Three amounts: **shown** = the phone's price when he tapped; **seen** = what the cashier found (DP-5), and on a return (rows 4 – 10) minus what the customer already got back of this payment (⚠️ v0.10); **due** = the order's price for that mode at the settle, kept with the settle.

**At the settle**

| # | Situation | State | Owed |
|---|---|---|---|
| 1 | Ticked, seen = due | `settled` | nothing |
| 2 | Ticked, or typed by hand, seen > due | `settled` | customer: seen − due |
| 3 | Seen, not ticked (not found, or too low to tick) | `not_counted` | nothing yet: see row 6 |

**When the tap arrives, or later**

| # | Situation | State | Owed |
|---|---|---|---|
| 4 | The order came back or was cancelled, was paid at the counter or before dispatch, or had nothing due | `unmatched` | customer: seen |
| 5 | The tap arrives after its own trip was settled | with a counted payment of the **same trip**: DP-9; booked as his cash: `unmatched`, row 6; covered by **another** payment: `unmatched`, row 7 | asked at #17 |
| 6 | **It proves real, and the order was booked as his cash** | rider paid → `closed`, or `settled` while row 6b is open | **rider:** the cash booked − what is missing (due − seen, if seen < due; 12-Q68) − his unpaid short of that settle. Never below 0 |
| 6b | Row 6, and seen > due | `settled` | also customer: seen − due |
| 7 | **It proves real, and the order is already covered** by another payment that is not marked *not received* (if it is: correct that one first, DP-12b), or its cash already went back to a rider | `unmatched` | customer: seen (he paid twice) |
| 8 | A payment from an **earlier trip**, and the order was later booked as **another settle's cash** | `unmatched` | **The manager answers on the return card:** "Whose was the Rs 1,740 cash?" **Omar's** (he paid twice) → customer: seen. **Bilal's own** → that later rider, by row 6 with **his** settle's short. The card shows what Bilal tapped; the tap never decides |
| 9 | **A counted payment was taken off its bill** (the bill was reopened), then proves real | `unmatched` | nothing paid instead yet → nothing to return, the desk books it on the bill. Paid by another wallet or card → row 7. **Paid in cash → the same question as row 8:** Omar's → customer: seen; the rider's → rider: that cash − what is missing |
| 10 | **Nobody recorded it** (paper slip, or he tapped Cash) | #17 creates the row | by rows 4 and 6 – 9, as if the tap had come late |

"Seen" is known only when somebody has looked. Until then lists and sums show the phone's price with "not checked yet".

An order's cash goes back to a rider **once**. ⚠️ v0.10: after that the cash payment stays on its bill: `RemovePayment` of it is refused, at the ask and at the approval, `409 DELIVERY_STATE_CHANGED { reason: 'cash_given_back' }`, because that cash has already left the drawer.

- **Unpaid short (row 6)** = that settle's short − what he repaid − what an earlier return already used. A written-off or lost short counts as unpaid: he never brought that money. A debt from *not received* (DP-12) is not a short and is never mixed in. The part taken off also closes what is **still open** of an owed short, at most that part, so he is not charged twice. *Example: D12 booked as cash Rs 1,740, short Rs 1,740, nothing repaid → cash 0, and his debt of Rs 1,740 is closed. Short Rs 100 on D10 → cash Rs 1,640, and the Rs 100 is closed. Omar sent Rs 1,570 → Rs 1,730; Rs 1,280 with a short of Rs 300 → Rs 1,140.*
- **Two ways out:** #17 `CloseDoorPayment` = cash from the cashier's own drawer shift **after a manager approves** (12-Q56, 12-Q61). #19 `ResolveDoorPayment` = a manager's note, no cash. Open rows are a day-close **warning**; row 3 is one line there: "Not checked at the door: 2 payments, Rs 3,160".
- **The manager sees what he approves:** the number, seen amount, picture, order, rider, who gets the cash and how much, with "Find this number in the JazzCash account before you approve". Number and picture are read when he opens the request, never stored in it. The number the cashier typed waits in hub state (`door_return_requests`), and counts for DP-10 while the request is open or once it is approved; a rejected, withdrawn or obsolete one no longer counts.
- **The rider is told.** When the approval arrives, the desk that asked prints a slip with his name, the order and the amount, for his signature (`PrintDoorReturnSlip`, §6.4a; an approval itself cannot print). `my-trips` carries it for 7 days: "D12: Rs 1,740 was returned to you today by Sana" (the cashier who asked). A return of Rs 0 prints nothing and is not shown. ⚠️ v0.12 second round (R-25): the desk hears the answer **on any screen**, not only with the list open, and after a reload: the open asks are kept on the device by request id, for the person who asked; at the answer it prints once and shows who gets how much until she taps OK. If she is signed out by then, at her next sign-in on that device. A row whose request is open says "Waiting for Hamza" on every desk of hers. (R-24): the line stands on the rider's first screen, under his orders, also with no trip; from the next day on with the date instead of "today".
- **Z report:** "Door payment returned" (cash out), and for row 6 "JazzCash proved later" (Rs 1,580 in), so the Rs 160 is visible. The invoice stays as issued, at the cash tax rate; how to book the difference is a question for the accountant.
- **Checked by two models** (`docs/reviews/12r_money_model.mjs.txt`, and the reviewer's own, `12r_money_model_run4.mjs.txt`, written without seeing the first). The second keeps the truth apart from the books and includes change money, extra cash, card, rounding, reopened bills, payments nobody recorded and changed choices. v0.7's rules ended wrong in 342,910 of 2,000,000 histories. **With `doorMoney` written exactly as in §6.4 and the other rules of this version** (`12r_money_model_v08.mjs.txt`): 82 of the same 2,000,000 and 39 of 1,000,000 fresh ones. 119 of the 121 are a cashier who ticked with another order's real number, 2 the same with a wrong Came back. Only the manager's look at the account catches that. The dice are loaded; these are not real-life rates. The model has RC-9 as a second trip and DP-14 as "wait until the account was looked at". Not in either model: two dishonest people together, a return rejected and asked again.

### 3.8 Pictures

| ID | Rule |
|---|---|
| PH-1 | The phone shrinks the picture to at most 1,280 px and 400 KB, as JPEG, and removes its metadata (location included) before storing it |
| PH-2 | It is sent after #16 is accepted. A failed picture never blocks #16, #3 or the settle; the cashier sees "Picture not sent yet" ⚠️ v0.12 second round (QA R-58): the payment (#16) says whether a picture belongs to it (`with_photo`, additive on the command and on `DoorPaymentRecorded`, column `photo_due` by a migration of its own), so the desk can tell "Picture not sent yet" from "No picture" |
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
| GT-4 | **A gap is always explained as far as the phone knows**, in four words: `location_off` (switched off, refused or only approximate), `battery_saver`, `app_closed` (closed, phone off, or waiting to be opened), `no_gps` (no fix). The screens never draw a line across a gap longer than 2 min ⚠️ v0.12 second round (QA R-83): a silence of more than 2 min is reported while it lasts, once a minute, each time from its start, so that the board says why while he is out; the reports of one silence are one gap | A guessed route shown as fact |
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

**The trail, of the open trip and of past ones** (⚠️ v0.10, 12-Q69: whoever may see the live map, on the Delivery board → Map → Trips; and `close-shift-for-others`, also from Manager tools → Rider trips):

| ID | Rule |
|---|---|
| GH-1 | Trips of the last 30 days by rider and date: left, back, distance, stops, time without location ⚠️ v0.12 second round (QA R-46): "without location" counts the whole trip: also from leaving to the first position, and from the last one until he is back (or now) (QA R-61): a step faster than 150 km/h is a wrong fix: it is not counted in the distance and no line is drawn to it |
| GH-2 | One trip on the map with a time list: left 1:02 · D10 delivered 1:12 · **stopped 18 min, 1:20 – 1:38** · D12 delivered 1:44 · location off 1:50 – 1:58 · back 2:05. Each outcome is shown at the point where he tapped it |
| GH-3 | A **stop** = within 50 m for at least 3 min. It gets a name only when one is known: the order tapped there, or "At the restaurant" (≤ 150 m); else just "Stopped 18 min", because a railway crossing or a slow customer looks the same. Computed when read, by one function in `@pos/domain` |
| GH-4 | Mock points are drawn red and counted. The trail is information; **no money rule and no automatic penalty uses it** |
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
| RL-3 | **Everything is sealed between phone and hub:** AES-256-GCM, a random key per device, a fresh random 12-byte nonce sent with each message; device id, message id and direction are bound in. The key is given at sign-in on the staff Wi-Fi, like the session token, and replaced at each sign-in. The hub keeps the newest key and the last one used. **The phone never gives the relay up:** without answers it waits 30 s, 60 s, then 5 min between tries, **neither sending nor collecting in between** (what it had sent stays in the mailbox), and is back to normal at the first answer; having no data itself is not a missing answer. For a key it does not know (a restored hub) the hub answers `unknown_key`, unsealed; the phone then asks for the PIN at the next Wi-Fi. **The cloud holds only sealed text**; it does see device ids, times and sizes | Phones, addresses, notes, payment numbers and positions in the cloud (07 OQ-6). Not prevented: someone listening on the staff Wi-Fi, who can already read the PIN and tokens there (RA-7, as every POS device today) |
| RL-4 | The phone signs in to the cloud with its own random relay token. The hub gives the cloud the **full list of token hashes** with the branch key: at its first ask, after every change, and when the cloud says `need_devices`. The list lives in memory beside the mailbox. After a cloud restart, until the list is back, the phone gets `RELAY_TOKEN_INVALID`; it always treats that as "no answer" and waits as in RL-3. A revoked token leaves the list at the next call after 24 h, so the phone can still hear of the revoke | Strangers filling the mailbox; a table to keep right |
| RL-5 | **The mailbox lives in the cloud process's memory**, never in its database, logs or dumps. A message goes when it is acknowledged, or after **1 h** by a one-minute timer. A cloud restart empties it, and the phones ask again: their queue is the only lasting copy | Sealed customer data staying for days in tables and restore points; a second store to keep right |
| RL-6 | **What may wait, per phone:** one tap (RS-4), one `my-trips`, one track upload. A newer `my-trips` or a lost answer replaces the waiting one. Answers are collected every 5 s while one is awaited and the phone is not in RL-3's wait, else not. A `my-trips` answer older than the last one applied, by either path, is dropped. Cloud limits: 60 messages a minute and 64 KB each, and ⚠️ v0.10 (attack 2026-12-30) the 50 newest uncollected answers per phone; points are sent with 5 decimals and whole metres, and at most **2 chunks** a message by relay. Pictures, PIN, pairing and app updates wait for the Wi-Fi | New taps waiting behind an hour of old polls; a late answer removing a new trip from the phone |
| RL-7 | Cloud down, restaurant internet down or phone without data → exactly the offline app of §3.4 – §3.6 | |
| RL-8 | The relay runs when the branch switches it on (`rider_online_enabled`, default off). Live position needs both settings; the trail alone needs only GT-8 and also arrives over the Wi-Fi | |

### 3.12 The map (v0.4)

| ID | Rule | Prevents |
|---|---|---|
| MP-1 | **The hub serves the map itself:** one map file of the branch's city (PMTiles, OpenStreetMap data, credit shown), drawn by MapLibre in the client; fonts and icons ship in the client build. The public OpenStreetMap server is not used: its policy forbids offline use and restricts apps like this | A bill per map view, a key to protect, a blank map when the internet is down |
| MP-2 | The file is installed on the hub by a command (`map install <file>`), beside the database, outside the nightly backup. No file → the same screens with the list and ages, without a map | ⚠️ v0.12 second round (QA R-45): the file is there but the device cannot draw: "This device cannot draw the map", never "No map is installed" |
| MP-3 | The restaurant's own point is typed or pasted on the owner's delivery page | |
| MP-4 | Security header: `img-src` gains `data:` for `/staff/` only; workers come from the hub itself (`worker-src 'self'`). Checked again with the chosen MapLibre version. ⚠️ v0.10: checked with MapLibre 6.23.1: the map library's lazy chunk carries exactly two `data:` strings, a 1×1 picture (allowed by this `img-src`) and a script address used only when its worker is on another host (never here, and the header would refuse it). The build test names both; `data:` stays forbidden in every other built file | |

---

## §4. Contracts

### 4.1 Consumes

12: `doorModes`, `SettleRider`, delivery projection, `delivery_texts`; 09: cloud box; the branch API key (`tenantScope: 'branch-key'`); 05: `keyCashDue`, `addPaymentInTx`; 05a: pairing, profiles, `checkDeviceAccess`; 13: exports, `blacklist-customer`; 00: command, query and app-release routes, session sweeper.

### 4.2 Exposes

`my-trips`, #16 `RecordDoorPayment`, #17 `CloseDoorPayment`, #18 `ConfirmBag`, #19 `ResolveDoorPayment`, `PrintDoorReturnSlip`, their events, `eraseCustomerDoorPhotos(customer_id)`.

### 4.3 Changes to other specs (R26; applied in plan phase 0, each target's next version)

| Row | Target | Change |
|---|---|---|
| H-1 | 00 | `CommandDef.queuedFloor?: 'session' \| 'handler'` (default `session`, as built). `handler`: the route passes `min(now, X-Queued-At)` without the session-start limit, and the handler sets the lower bound. Used by #3, #4, #16 only |
| H-2 | 00 | `CommandCtx.actor.deviceType`; the RP-4 allow-list in `requireDevice`; `/ws` refuses `rider` |
| H-4 | 00 | M95: a `rider` device gets no pause row at boot and is never in `overCap`; the plain idle rule applies |
| H-5 | 00 | `HANDLER_CHECKED_COMMANDS` + `ConfirmBag`; the approved answer of `GET /pair/requests/:id` + `tenant_id`, `branch_id` (the app builds its own commands) |
| H-3 | 00 | `app_releases` per app (§5): the hub picks `staff` or `rider` from the caller's device type; `app-release add / mark-good --app rider` (default `staff`); `--stage` must name a device of that app; pruning is per app; files in `apk/rider/` |
| A-1 | 05a | `device_type 'rider'` (Annex A); RP-2, RP-3; approve page and devices list gain "Rider phone" |
| D-1 | 12 | §6.4 / §6.5 → this spec; #3, #4 rules RC-1 – RC-7 and `queueable`; R-6, DB-1, S-12, Q2 for DP-1, DP-2, DP-5; #8's new fields (§6.4), S-3, S-4, S-9 with DP-16's extra; D-3 with RC-9; both delivery guards of CH-5 (`billing/delivery-locks.ts` and 04's `voids/delivery.ts`) and the path that removes uncooked lines also refuse while `bag = 'waiting'` (RC-8) |
| D-2 | 12 | ⚠️ v0.11 (QA R-02). DR-2 `to_hand_in_minor` = Q2's `should_bring_minor` **as the settle opens**, for every rider with something open: an order whose door payment the cashier must answer first, or that he called "already paid", is not in it, and free extra cash (DP-16) is taken off. Without door payments nothing changes. One shared rule for Q1 and Q2, not a copy. Q1 statements at most +1, fixed |
| B-1 | 05 | Day-close warning, "Not checked" line and X / Z lines (§3.7a); shifts fold + `DoorPaymentReturned` (−cash); `AddPayment` inner option `door: true` → `verify_state 'unverified'` for **every** mode kind (today `static_qr` only), and its own one-day number check is skipped, because #8 has already checked; the counter's `AddPayment` also asks `numberCountsAt` for the door side; To verify shows rider and picture; `VerifyPayment` gains `charge: 'cashier' \| 'rider' \| 'restaurant'`, required for *not received* on a payment that a `delivery_door_payments.payment_id` names, refused on others; "same answer" compares outcome **and** charge; `VerifyPayment` also gains `found?: { reference, seen_minor, door_payment_id? }`, only with *received*; `PaymentVerified` v3 with `charge`, `door_owed_minor?`, `door_seen_minor?`, `found_door_payment_id?`. **`payment_verifications.cashier_from` / `cashier_until` (§5):** `notReceivedOfShift` = charged at or before the shift's close and not ended before it; `afterCloseOfShift` = charged after it (+) or ended after it (−); `bills-today` and X / Z read the same two columns; X / Z show one line per choice. A payment *not received* leaves the **card total** of a day not yet settled, so it is not a card difference as well |
| B-4 | 05 | The shift's "written off" line and Q2's "short today" join `rider_receivables` by settlement: only `kind = 'short'` |
| B-3 | 05 | A named mode that was switched off can still be priced and booked **through the settle only**: `keyCashDue(…, { extra_mode_ids })` (compute takes active modes only today) and the inner `AddPayment` with `door: true` |
| O-2 | 07 | The owner's leak list (`packages/domain/src/owner-view/fold.ts`) names the cashier only while a Cashier charge stands (`cashier_from` set, `cashier_until` not) |
| B-2 | 05, 01d | Return card: number and picture sit beside `note_now`, for people who may answer only (`RequestMoneyNow` goes to everyone who sees the card). One shared function computes payee and cash for the card and for the approval |
| P-1 | 03c | Rider slip and delivery bill: a card price line when `door_card_enabled`; goldens with it on. New **Door return slip** (§6.4a), one golden per paper width |
| K-2 | 01d | `AnswerRequest.decision_values` and `RequestAnswered` allow only `book_as_owed`, only for `rider_short`, today: each kind declares its own, here `cash_whose: 'customer' \| 'rider'` |
| K-1 | 01d | Request kind `door_payment_return`, subject the root `order`, answered by `close-shift-for-others`, on the manager-request list: an open one blocks the day close and, by 12 R-2, a re-send. Closing the asking shift closes it `obsolete`: found by kind and `values.shift_id` (the petty-cash code finds its own by the shift as subject, so it needs a second lookup) |
| S-1 | 01a | Delivery settings: `door_card_enabled`, `rider_tracking_enabled`, `rider_online_enabled`, `branch_lat`, `branch_lng` (§5): cloud columns, owner page, optional snapshot keys (absent = off / none); GT-8's check |
| O-1 | 07 | OQ-6 note: sealed relay messages pass through the cloud's memory, ≤ 1 h, never stored; the cloud sees device ids, times and sizes |
| Y-1 | 09, foundation §3 | New cloud module `rider-relay`; tenant scope kind `relay-token` in `tenant-scope.ts`; the hub's third outbound worker, beside config poll and owner push; quiet log level for its routes |
| T-1 | 10 | `map install <file>`; the map file kept by upgrades, not part of a restore |
| W-1 | 00 | Client security header (MP-4); a streaming route for the map file with byte ranges (the static helper reads whole files into memory); the helper also serves `.pbf`, `.json` and `.mjs`, which it skips today (`lib/client-dist.ts`), else the map has no street names. Dot folders stay unserved (`.vite/manifest.json`), and map fonts, the map library's chunk and its worker stay out of the kiosk's precache list |
| C-1 | 13 | L-5 / L4 `ArchiveCustomer` built, with the `CustomerArchived` fold the customers projection does not have yet, calling `eraseCustomerDeliveryTexts` (**now also `note`, and every `came_back_note`**, its ids read from the `DeliveryCameBack` events of the customer's orders, because a re-send clears the id on the key) and `eraseCustomerDoorPhotos`; new refusals of §6.8 |
| U-1 | 04 | Audit: `door_payment_recorded`, `door_payment_returned`, `door_payment_resolved`, `door_payment_charged_to_rider`, `door_payment_charge_lifted`, `delivery_bag_checked`, `delivery_came_back_corrected`; `delivery_marked_by_desk` by RC-6; maps for `customer_archived` and `rider_settled` (none exists today) |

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

ALTER TABLE delivery_keys ADD COLUMN rider_said TEXT CHECK (rider_said IN ('cash','already_paid'));   -- RC-7; cleared by TripDispatched
ALTER TABLE delivery_keys ADD COLUMN bag TEXT CHECK (bag IN ('waiting','here','missing'));   -- RC-8; cleared by TripDispatched and RC-9

CREATE TABLE delivery_settled_orders (         -- projection `delivery`: how each order of a rider settle was booked
  settlement_id TEXT NOT NULL,
  root_order_id TEXT NOT NULL,
  trip_id       TEXT NOT NULL,
  booked        TEXT NOT NULL CHECK (booked IN ('cash','door','none')),
  cash_minor    INTEGER NOT NULL DEFAULT 0,                     -- row 6: the cash booked for this order
  dues_json     TEXT    NOT NULL DEFAULT '{}',                  -- due per door mode and in cash: rows 6, 6b, 12-Q67
  cash_back_at  INTEGER,                                        -- row 6 once
  payment_id    TEXT,                                           -- its 05 payment: is the bill's cash still the rider's?
  PRIMARY KEY (settlement_id, root_order_id)
);
CREATE INDEX delivery_settled_orders_order ON delivery_settled_orders (root_order_id, trip_id);

CREATE TABLE delivery_extra_cash (             -- projection `delivery`: DP-16
  settlement_id  TEXT NOT NULL,                -- the settle that took it
  root_order_id  TEXT NOT NULL,
  rider_staff_id TEXT NOT NULL,
  amount_minor   INTEGER NOT NULL CHECK (amount_minor > 0),
  used_minor     INTEGER NOT NULL DEFAULT 0 CHECK (used_minor BETWEEN 0 AND amount_minor),
  PRIMARY KEY (settlement_id, root_order_id)
);
CREATE INDEX delivery_extra_cash_open ON delivery_extra_cash (root_order_id) WHERE used_minor < amount_minor;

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
  covered_minor     INTEGER NOT NULL DEFAULT 0,                 -- short: row 6; door_payment: DP-16's extra
  lifted_at         INTEGER,                                    -- DP-12b: no longer owed
  returned_minor    INTEGER NOT NULL DEFAULT 0,                 -- lifted: repaid money given back (#17)
  extra_json        TEXT NOT NULL DEFAULT '[]',                 -- DP-16: the extra a charge used, freed again when lifted
  business_date     TEXT NOT NULL,
  CHECK ((kind = 'door_payment') = (payment_id IS NOT NULL)),
  CHECK (repaid_minor + written_off_minor + covered_minor <= amount_minor),
  CHECK (returned_minor = 0 OR (lifted_at IS NOT NULL AND returned_minor <= repaid_minor)),
  CHECK (lifted_at IS NULL OR kind = 'door_payment')
);
CREATE INDEX rider_receivables_open ON rider_receivables (rider_staff_id)
  WHERE lifted_at IS NULL AND repaid_minor + written_off_minor + covered_minor < amount_minor;
CREATE INDEX rider_receivables_owed_back ON rider_receivables (rider_staff_id) WHERE lifted_at IS NOT NULL AND returned_minor < repaid_minor;
CREATE UNIQUE INDEX rider_receivables_short ON rider_receivables (settlement_id) WHERE kind = 'short';
CREATE UNIQUE INDEX rider_receivables_payment ON rider_receivables (payment_id) WHERE payment_id IS NOT NULL AND lifted_at IS NULL;
-- rider_receivable_moves: dropped, created again (its two indexes too) and refolded; only the CHECK changes:
--   kind IN ('repaid','written_off','covered','lifted','returned'); the day report shows each by name

ALTER TABLE payment_verifications ADD COLUMN charge TEXT CHECK (charge IN ('cashier','rider','restaurant'));  -- null on old rows
ALTER TABLE payment_verifications ADD COLUMN cashier_from  INTEGER;   -- DP-12b: when the shortage became the cashier's
ALTER TABLE payment_verifications ADD COLUMN cashier_until INTEGER;   -- and when it was taken off after her shift closed
UPDATE payment_verifications SET cashier_from = at WHERE outcome = 'not_received';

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
  reason          TEXT CHECK (reason IN ('came_back','cancelled','other_trip','settled','paid','removed')),
  owed_to         TEXT CHECK (owed_to IN ('customer','rider')),
  owed_minor      INTEGER NOT NULL DEFAULT 0 CHECK (owed_minor >= 0),   -- "too much" owed to the customer; the rest is computed (§3.7a)
  payment_id      TEXT,                                         -- its 05 payment while ticked
  source          TEXT    NOT NULL CHECK (source IN ('rider','cashier')),   -- DP-9
  recorded_at     INTEGER NOT NULL,
  returned_at     INTEGER, returned_by TEXT, returned_alert_id TEXT,   -- the approval: its number counts (DP-10)
  to_customer_minor INTEGER NOT NULL DEFAULT 0, to_rider_minor INTEGER NOT NULL DEFAULT 0,   -- cash given back
  UNIQUE (bill_key, trip_id)                                    -- DP-6; also Q2 and #8 by bill_key ⚠️ v0.12 second round (QA R-29): taken out by a migration of its own (`0065_door_payments_per_trip`): one OPEN row per order and trip is the commands' rule; index (bill_key, trip_id) instead
);
CREATE INDEX delivery_door_payments_owed ON delivery_door_payments (rider_staff_id)
  WHERE state = 'unmatched' OR owed_minor > 0;             -- Q2, day close
CREATE UNIQUE INDEX delivery_door_payments_payment ON delivery_door_payments (payment_id) WHERE payment_id IS NOT NULL;   -- VerifyPayment, PaymentRemoved

-- delivery_texts (hub state) rebuilt with every row kept: field CHECK + 'bag_note'

CREATE TABLE door_payment_proofs (             -- hub state: never reset, synced or logged
  door_payment_id TEXT PRIMARY KEY,
  reference       TEXT,                        -- the rider's, then the cashier's
  reference_key   TEXT,                        -- 05 referenceKey, for DP-10
  photo_at        INTEGER,                     -- null = no picture
  note            TEXT                         -- #19
);
CREATE TABLE door_return_requests (            -- hub state: what an open #17 request is about (§3.7a)
  alert_id        TEXT PRIMARY KEY,
  door_payment_id TEXT,                        -- null for a lifted charge or extra cash
  order_id        TEXT,
  mode_id         TEXT, reference TEXT, reference_key TEXT, seen_minor INTEGER,
  asked_at        INTEGER NOT NULL
);
CREATE INDEX door_return_requests_key ON door_return_requests (reference_key) WHERE reference_key IS NOT NULL;
CREATE INDEX door_payment_proofs_key ON door_payment_proofs (reference_key) WHERE reference_key IS NOT NULL;
CREATE INDEX door_payment_proofs_photo ON door_payment_proofs (photo_at) WHERE photo_at IS NOT NULL;  -- PH-5
```

**Fold (events only; nothing here reads a table the event does not name, and every amount is carried, never computed):**

| Event | Does |
|---|---|
| `TripDispatched` | one `delivery_trip_orders` row per order; clears `rider_said`, `bag` |
| `DeliveryDelivered` | `rider_said`; with `after_came_back`: the state, and this trip's `unmatched` / `came_back` row → `live` |
| `DeliveryCameBack` | `by: 'rider'` → `bag = 'waiting'`, else `'here'`; `live` rows of the key → `unmatched`, `came_back`, customer |
| `DeliveryBagChecked` | `bag` |
| The key becomes CANCELLED (one statement after each of the three places: `cancelIfAllCancelled`, `cancelIfFullyReturned`, `healFoodCounts`) | `live` rows → `unmatched`, `cancelled`, customer |
| `RiderSettled` | `orders[]` → `delivery_settled_orders`; `door_payments[]` → rows 1 – 3 with `payment_id`, and a new `cashier` row for one typed by hand (`shown_minor` = seen); `extra_for[]` → `delivery_extra_cash`; `extra_used[]` → `used_minor` |
| `DoorPaymentRecorded` | a row in the state, reason and payee it carries |
| `PaymentRemoved` | the row with this `payment_id` → `unmatched`, `removed`, `payment_id` null, owed 0; an open Rider charge on it is lifted |
| `PaymentVerified` v3 | `door_owed_minor`, `door_seen_minor?` → the row with this `payment_id`; `found_door_payment_id?` → that row `closed` |
| `DoorPaymentReturned` | state, owed, `to_*_minor`; `short_used_minor`, `covered_minor`, `cash_back_at`; by `receivable_id` → its `returned_minor`; by `extra_settlement_id` → `used_minor` |
| `DoorPaymentResolved` | owed 0, `closed` |
| `DoorPaymentChargedToRider` | a `rider_receivables` row of kind `door_payment` with `covered_minor` = the extra it used, and that extra's `used_minor` |
| `DoorPaymentChargeLifted` | `lifted_at`; the extra it had used is free again |
| `RiderShortBooked` | kind `short` |

Every move of a receivable also writes `rider_receivable_moves`; the id of a `covered`, `lifted` or `returned` move is the event's id + kind. "Open receivable" = `lifted_at` null and repaid + written off + covered < amount: used by Q2, #9, #10, Z and the day close. Every reader of a settle's **short** ("short today", the shift view) takes `kind = 'short'` only. All new projection tables join `DELIVERY_TABLES`. The migration deletes the `delivery` checkpoint, so existing trips are folded again. `payment_verifications` keeps its checkpoint: v1 and v2 of the event fold as the UPDATE above does (the row's present answer), v3 with both times.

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

-- the relay needs no cloud table (RL-4, RL-5)
```

The live position (last point per open trip) is kept in memory and read from the newest chunk after a restart. Size: 6 riders with 6 h of trips a day, one upload every 30 s, is about 4,300 small rows a day and 130,000 in 30 days. The sweep deletes in batches of 500. Six riders make about 12 small writes a minute.

**Phone:** `trip` (JSON per trip, `staff_id`, `dispatched_at`), `queue` (`command_id`, `staff_id`, `type`, `payload`, `queued_at`, `send_after`, `state`), `photo` (file, `door_payment_id`, `sent_at`), `notice` (refused taps), `point`, `chunk` (v0.4).

---

## §6. Commands, events, queries

### 6.1 #3 `MarkDeliveryDelivered`, #4 `MarkDeliveryCameBack` (changed)

#3 gains `rider_said?: 'cash' | 'already_paid'` (rider devices only) and `after_came_back?: true` (desk only, RC-9), both carried on `DeliveryDelivered`. Script: (1) the grant part of RC-1; (2) read the key (as built); (3) D-2; for the rider arm `key.rider_staff_id = caller`; D-3, or for `after_came_back`: state CAME_BACK on this trip, no order of the key cancelled, no open request on it, else `409 DELIVERY_STATE_CHANGED`; (4) time by RC-2; (5) event with `by`. Now `queueable`, `queuedFloor: 'handler'`. Statements unchanged, +1 for `after_came_back`. Errors as built.

**#18 `ConfirmBag`** `{ order_id, trip_id, here: boolean, note?: 1–200 }`, `checked-in-handler` (RC-8), `hashOmit: ['note']`. (1) The key: CAME_BACK on this trip, else `409 DELIVERY_STATE_CHANGED`; the same answer → `{ changed: false }`; *missing* may later become *here*. (2) `DeliveryBagChecked { order_id, trip_id, here, has_note }`; the note goes to `delivery_texts` as the came-back note does (its CHECK gains `bag_note`, §5). 1 statement, 2 with a note.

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
4. The state and payee by §3.7a rows 4, 5 and 7, else `live`. Row 8 → `unmatched`, `settled`, payee empty until the manager answers. An order settled before this module was installed → row 4.
5. Write `door_payment_proofs` (1). The number is held to the mode's pattern at the settle, not here.
6. Append `DoorPaymentRecorded`.

Result `{ changed, door_payment_id, state, reason? }`: the id of the row that stands (DP-9). Handler statements 2.

### 6.3 Events

- `DoorPaymentRecorded { door_payment_id, order_id, trip_id, rider_staff_id, mode_id, shown_minor, state, reason?, owed_to?, source: 'rider' | 'cashier', has_reference, recorded_at, alert_id? }`
- `RiderSettled` gains optional `orders: [{ order_id, trip_id, booked, cash_minor, dues, payment_id? }]`, `door_payments: [{ door_payment_id, order_id, trip_id, payment_id?, source, mode_id, outcome, seen_minor, owed_minor }]`, `said_order_ids`, `extra_for: [{ order_id, amount_minor }]`, `extra_used: [{ settlement_id, order_id, amount_minor }]`
- `DoorPaymentReturned { door_payment_id?, receivable_id?, extra_settlement_id?, order_id, to: 'customer' | 'rider', rider_staff_id?, mode_id, seen_minor?, cash_minor (≥ 0), short_used_minor, covered_minor, settlement_id?, covered_receivable_id?, state_after?, owed_after_minor, cash_mode_id, shift_id, alert_id, business_date }`: exactly one of the first three
- `DoorPaymentChargedToRider { door_payment_id, payment_id, order_id, receivable_id, rider_staff_id, settlement_id, amount_minor, extra_used: [{ settlement_id, amount_minor }], business_date }`
- `DoorPaymentChargeLifted { receivable_id, door_payment_id, payment_id, order_id, rider_staff_id, repaid_minor, extra_released: [{ settlement_id, amount_minor }], business_date }`
- `DoorPaymentResolved { door_payment_id, order_id, has_note, business_date }`
- `DeliveryBagChecked { order_id, trip_id, here, has_note }`

`recorded_at` places a tap in time; a tap has no business date, and the day-close line counts every unanswered one, whatever its day.

Stream `delivery`, id = root `order_id`. Audience: `settle-rider-cash` and `close-shift-for-others` holders; Delivery screens get the contentless `delivery_board_changed`.

### 6.4 #8 `SettleRider` (changed), #17 `CloseDoorPayment`, `VerifyPayment`

**#8:** `door_paid[]` gains `door_payment_id` (the recorded one, or a new id for one typed by hand) and `seen_minor` (absent = the due); new `door_payments_seen?: string[]` (≤ 60). Pre-checks, nothing written on a refusal: an open door payment on a key of this settle that is not in `door_payments_seen`, a ticked id that is not open, or a hand-typed row on an order with an open one (DP-9) → `door_payment_changed`; seen < due → `door_payment_low`; DP-10. `reference` stays required and is the cashier's. The booked amount is the fresh `dues_by_mode` due. A came-back order of this rider with `bag = 'waiting'` → `bag_not_checked`.

**Extra (DP-16):** new `extra_for?: [{ order_id, amount_minor }]` (≤ 30, Σ ≤ the extra; each a came-back order of his or one ticked here, else `400`). The hub finds the free extra of the orders it settles as cash, of this rider, itself: `should = Σ cash due + Σ float − extra used` (at most each order's cash due), and `drawer_delta = Σ float − short + extra − extra used`, so expected cash still moves by exactly what he gives. Q2 shows it beforehand: "D12: Rs 1,740 is already in the drawer". A `rider_short` approval compares the same `should`.

+1 statement for the open rows, +1 for free extra and bags, +1 for the 30 days' numbers when any is ticked (read from `shifts_day` onwards; matched in memory with 05 `referenceKey`).

A client that sends no `door_payments_seen` while one is open is refused, so an old RiderSettle page can never lose one.

**#17** `CloseDoorPayment { target, mode_id?, reference?: 1–40, seen_minor?: int > 0 }`, `settle-rider-cash`, `hashOmit: ['reference']`, and **#19** `ResolveDoorPayment { door_payment_id, note: 1–200 }`, `close-shift-for-others`, `hashOmit: ['note']` (two commands, because a command has one permission). `target` is one of
- `{ door_payment_id }`;
- `{ door_payment_id (new), order_id, trip_id }`: **nobody recorded it** (row 10). The trip had that order, and no row of the two **is still open** (`live` or `unmatched`), else `409 DELIVERY_ID_ALREADY_EXISTS { door_payment_id }` of the one to use. ⚠️ v0.12 second round (QA R-29): when the row of that trip is already counted (`settled`) or `closed`, the customer paid a second time: a new row, by row 7 or 4. The same number is refused by DP-10 as everywhere;
- `{ receivable_id }`: money he repaid on a lifted charge (DP-12b);
- `{ extra_settlement_id, order_id }`: free extra (DP-16); an order not yet paid without it → `409 DELIVERY_STATE_CHANGED`. Payee by the manager's answer.

1. Caller ≠ the rider (`403 own_request`); own open drawer shift, else `409 SHIFT_NOT_OPEN`. For the first two targets `reference` and `seen_minor` are required and DP-10 applies (not for "too much" on a row already `settled`: its number and amount are known), else 05's `PAYMENT_REFERENCE_*`; `mode_id` is required for the second and may correct the first.
2. The row with its settle, short and bill (1): none, or an order settled before this module → `404 DOOR_PAYMENT_NOT_FOUND`; a key still OUT, or DELIVERED and not settled → `409 DELIVERY_STATE_CHANGED`; nothing owed → `{ changed: false }`.
3. Payee and cash by §3.7a in **one pure function** in `@pos/domain`, used by the ask, the manager's card and the approval:

```ts
doorMoney(i: {
  seen_minor: number; already_to_customer_minor: number   // v0.10: every row counts only seen − already
  key: 'came_back' | 'cancelled' | 'settled'
  ticked: { due_minor: number } | null              // rows 1, 2: it counts on the bill
  cover: 'none' | 'rider_cash' | 'desk_cash' | 'other'   // what pays the order now (live payments only); cash paid at the counter or before dispatch = 'other' (row 4)
  cash_minor: number; due_minor: number             // that cash, and this mode's due then; 0 = nothing was due (row 4), never "unknown"
  same_settle_trip: boolean; cash_back_done: boolean
  short: { minor: number; repaid_minor: number; used_minor: number; open_minor: number }
  cash_whose: 'customer' | 'rider' | null           // rows 8, 9: the manager's answer
}): { ask_whose: boolean; to: 'customer' | 'rider' | null; cash_minor: number
      short_used_minor: number; covered_minor: number
      state_after: 'closed' | 'settled'; customer_owed_after_minor: number }
```

4. It writes `door_return_requests` and raises `door_payment_return` (dedupe by target) → `{ pending, to, cash_minor, rider_name }` (⚠️ v0.10, found building 4.6: the rider it goes to; in row 8 that is not the one who recorded the payment, and the desk must name the right one). With `ask_whose` the card shows both amounts, and the answer carries `decision_values: { cash_whose }` (as `book_as_owed` does today); without it → `400`. **Approval computes steps 1 – 3 again:** another payee or amount, a used number, or a closed shift → `409`, nothing written, the request stays open and the cashier withdraws it and asks again. Else, in one transaction: `DoorPaymentRecorded` (`source: 'cashier'`) for a new one, then `DoorPaymentReturned`. **The approval is read-only** (01d §3.5): it mints no id and writes nothing but its events, which all carry `alert_id`. So the number stays in `door_return_requests` and counts while the alert is open or a row has it as `returned_alert_id`; rows older than 31 days are swept. Two returns of one settle use its short in the order they are approved. Cash 0 is allowed: it only closes his debt.
5. #19 appends `DoorPaymentResolved`; the note goes to `door_payment_proofs.note`.

**05 `VerifyPayment`** on a door payment: DP-12, DP-12b. To Rider → `DoorPaymentChargedToRider`: the cash price from the settle's `dues` + `to_customer_minor`, `extra_used` from free extra of that order. Away from Rider → `DoorPaymentChargeLifted`. `door_owed_minor` = 0 for *not received*; for *received* = seen − due − `to_customer_minor`, never below 0. Cashier: `cashier_from` is set; leaving it clears both times while her shift is open or when the charge itself came after the close, else sets `cashier_until`; choosing Cashier again clears `cashier_until`.

### 6.4a `PrintDoorReturnSlip`

`{ alert_id }`, `settle-rider-cash`, on the caller's bill printer (`billPrinterFor`; none → `printed: false`, never a refusal). The desk that asked sends it when the approval arrives; the same command reprints from **Rider cash → Door payments**, on any desk. Only for an approved return with cash > 0, else `404 DOOR_PAYMENT_NOT_FOUND`. Paper: branch name, `DOOR PAYMENT RETURNED`, D-token and date, "Paid to: Owais (rider)" or "Customer", the amount, method and seen amount, "Asked by Sana, approved by Mr Tariq", a signature line; a reprint says `COPY`. Never the number, a phone or an address. No event. Statements ≤ 5.

⚠️ v0.12 second round (QA R-25): the answer is `{ printed, token_label, to: 'customer' | 'rider', name: string | null, cash_minor }`, all from the return it reads (`name` = the rider's, null for the customer), so the desk can say who gets how much after a reload. A return of Rs 0 stays `404`, shown as "No cash to give".

### 6.5 Picture

- `POST /delivery/door-payments/:id/photo` — device session, `rider` device, `image/jpeg`, body limit 512 KB. (1) proof row and its rider = caller, else `404 DOOR_PAYMENT_NOT_FOUND`; (2) first bytes, else `422 DOOR_PHOTO_INVALID`; (3) temp file, then rename; (4) `photo_at`. Repeat → replaces, `200`. Over the limit → `413 PAYLOAD_TOO_LARGE`.
- `GET /delivery/door-payments/:id/photo` — `settle-rider-cash` or `close-shift-for-others`; `image/jpeg`, `Cache-Control: no-store`; none → `404 DOOR_PAYMENT_NOT_FOUND`.

### 6.6 Q3 `my-trips`

Rider device, rider's session, `deliver-orders`. Does not count as activity. Trips of the caller with any key OUT, or DELIVERED and not settled, **or CAME_BACK with `bag: "waiting"` (⚠️ v0.12, QA R-18: RT-4 names that bag until the counter answers)**, or a float not returned (≤ 10 trips, ≤ 60 stops).

```json
{ "now_ms": 1798500000000, "tracking": true,
  "trips": [{ "trip_id": "01J…", "dispatched_at": 1798499000000, "float_minor": 100000,
    "stops": [{ "order_id": "01J…", "token_label": "D12", "state": "out",
      "customer_name": "Omar", "phone": "03001234567", "area_name": "Lake View",
      "address_text": "Tower 2, Flat 504", "landmark": "Lift on the left", "note": "Call at the gate",
      "promised_at": 1798502000000, "items": [{ "qty": 2, "name": "Chicken Karahi Half" }],
      "paid": false, "sent_again": false, "dues": [{ "mode_id": "CASH", "label": "Cash", "kind": "cash", "due_minor": 284000 }],
      "pays_with_minor": 300000, "change_minor": 16000,
      "rider_said": null, "bag": null,
      "door_payment": null }] }],
  "returned": [{ "token_label": "D9", "cash_minor": 174000, "at": 1798430000000, "by_name": "Sana" }] }
```

`returned: [{ token_label, cash_minor, at, by_name }]` for 7 days (§3.7a). Name, phone, address, landmark, note and items only for `out` stops. ⚠️ v0.11: `rider_said` (`cash`, `already_paid`, null) and `bag` (`waiting`, `here`, `missing`, null) are the key's own columns, read in the first statement; an answer without them (an older hub) counts as null. Statements ≤ 6, fixed for any number of stops: trips + keys + orders; texts; lines; `keyCashDue`; open door payments; returns.

### 6.7 Q2 `rider-cash` (changed)

Per rider `phone_has_trip` (memory: his session fetched it). Per delivery `rider_said`, `bag`, `extra_minor` (free) and `door_payments: [{ door_payment_id, trip_id, state, mode_id, shown_minor, reference, has_photo }]`; per rider `owed[]` with token, order state, reason, payee and amount. +1 statement (6).

### 6.7a `door-payments`

`settle-rider-cash` or `close-shift-for-others`. The last 30 days, newest first, 50 a page by cursor: token, date, rider, mode, amount, state, reason, number, `has_photo`. 1 statement.

⚠️ v0.12 second round (QA R-25): each row gains `asked_alert_id` (its open request, or null), a sub-select of the same statement, so every desk says "Waiting for Hamza" at the right row.

### 6.8 `ArchiveCustomer` (13 L4, as specified in 13 L-5)

In one transaction: `CustomerArchived`; the fold wipes name, phones, addresses, birthday; `customer_texts` rows deleted; `eraseCustomerDeliveryTexts`; `eraseCustomerDoorPhotos` clears `photo_at`, `reference` and `reference_key`, and the files go after commit (the sweep removes any file without a row). A customer with a delivery not SETTLED / CANCELLED → `409 CUSTOMER_HAS_OPEN_DELIVERY`, because the rider still needs the address; one with an `unmatched` door payment, money still owed on one, an order on Check later, **or (⚠️ v0.12 second round, QA R-42) a `not_counted` one recorded in the last 30 days: the number and the picture are the rider's only proof until then** → `409 CUSTOMER_HAS_OPEN_DELIVERY { reason: 'door_payment' }`; one with an open blacklist entry → `409 CUSTOMER_BLACKLISTED`, because the archive frees the phone number (owner 12-Q57). Audit `customer_archived`. Client: Manager tools → Customers, with a confirm naming what is erased, that it cannot be undone, and **what stays**: the name and phone on old orders and in the event log (13 L-5), up to 30 days of riders' trails, and (QA R-41) the number of a payment that is on a bill.

### 6.9 `POST /delivery/track` (v0.4)

Rider device; the device token is enough, because an ended session must not lose the trail. Body `{ chunks: [{ chunk_id, trip_id, staff_id, points: [{ t, lat, lng, acc, spd?, mock?, tap? }], gaps: [{ from, to, reason }] }] }`, ≤ 5 chunks, ≤ 100 points each.
1. Setting on, else `409 RIDER_TRACKING_OFF` (the phone stops and deletes its points).
2. The trips (1 read): each trip's rider = `staff_id`, ⚠️ v0.10 (build review 1 m-1) **and he has signed in on this phone** (a session of his on it, open or ended: an ended session must not lose the trail, nor must the next rider of a restaurant phone), else that chunk is refused as `not_your_trip`, which is final: the phone drops it.
3. Points before `dispatched_at`, in the future or out of range are dropped, ⚠️ v0.10 (build review 1 m-1) and so are points after GT-1's end: 4 h after `dispatched_at`, or 1 h after the last outcome once every order of the trip has one. 1 min of slack on each side, for the clocks. A gap is cut to the same time. A chunk with nothing left is answered `stored`, so it is final too.
4. ⚠️ v0.10 (attack 2026-12-30): one trip keeps at most **10,000** points and gaps together (more than 40 h at one every 15 s; counted in step 2's read). A chunk that would go past it is refused as `trip_full`, also final: the phone drops it. A chunk that is stored already stays `stored`.
5. Insert, same `chunk_id` ignored (1).
Answer: per chunk `stored` / `not_your_trip` / `trip_full`. After commit: contentless `rider_moved` to Delivery screens, at most every 5 s.

### 6.10 `rider-live` (v0.4)

`take-order` or `dispatch-delivery` on a Delivery-screen device. Per open trip: rider, last point, `at`, mock, gap reason, stops `{ order_id, token_label, state, at }`; the branch point. No phone, address or money. 1 statement (trips with keys); positions from memory.

### 6.11 `rider-trips`, `rider-trail?trip_id` (v0.4)

⚠️ v0.10 (12-Q69): as `rider-live` (`take-order` or `dispatch-delivery` on a Delivery-screen device), or `close-shift-for-others` on any staff device. An open trip is listed too, first. List: 30 days, 50 a page, 2 statements. Trail: chunks, trip, its orders with outcome times (3 statements) → points, gaps, stops from the domain function. Unknown or swept → `404 TRIP_NOT_FOUND`. The list also says `kept`: a trail is still stored. Manager tools shows Rider trips, and the Delivery board its Map, while tracking is on **or** a trail is kept, so switching tracking off does not hide the last 30 days; the board's Map then has only the trips.

### 6.12 Relay endpoints (cloud, v0.4)

| Route | Caller | Does |
|---|---|---|
| `POST /v1/rider-relay/phone` | relay token | `{ up?: message, ack: [] }` → keeps the one sent, drops the acknowledged, returns its waiting answers; over a limit → `429` |
| `POST /v1/rider-relay/hub` | branch key | `{ ack: [], down: [], devices?: [] }` → drops, keeps answers, replaces the token list in memory when sent, returns ≤ 50 waiting messages, taps first; `need_devices: true` when it has no list |

Unknown relay token, or no list yet → `401 RELAY_TOKEN_INVALID`: the phone waits (RL-3) and wipes nothing. The mailbox is keyed by tenant, branch and device, taken from the credential, never from the body.

**Hub worker:** ask → open each envelope (`{ call, query?, body?, device_token, session_token?, queued_at? }`; wrong key, changed text, an unknown call or a message that breaks the call itself → dropped and counted, the others go on) → RL-2 → seal `{ status, body }` → hand over at the next ask. A lost answer is asked for again: commands by `command_id`, chunks by `chunk_id`.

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
| Rider's rules | RiderRules | DP-15, one page, en + ur; right after his first sign-in |
| How did they pay? | RiderPaid, RiderPaidAgain | one button per `dues` row with its amount, and "Already paid" on an order sent again. With cash as the only row and no earlier trip, Delivered opens "Did you take the cash?" at once |
| Number and picture | RiderNumber | after a non-cash choice; both skippable |
| What happened? | RiderWhy | five reasons; Other opens a note |
| Stops | RiderList | stops left, "Saved on this phone", no-signal strip, Undo for 10 s |
| Trip finished | RiderEnd | RT-4; wallet and card payments listed under it as "not cash". "The counter is checking the payment" shows on one of them once another stop of its trip is settled: the hub does not tell the phone of Check later (DP-14) |
| Counter changed this | to draw | RC-3 card |
| Location notice, "Location is off" | RiderLocNotice, RiderLocOff | GT-7 once per phone, then Android's own question; GT-6 a line on Stops that opens the setting |
| Version | – | on Hub address and No trip; held for 1 s it opens the last crash report (classes and code lines, no texts) |

Before the client batch the owner signs off the missing frames on the delivery canvas. RiderSettle's door payment row with Check later, its picture view, the "phone has not sent" line, the bag tick, "Which order is this for?", the return card's "Whose was the cash?", "Return a payment nobody recorded" "He has no cash" (today a count of 0 can never be sent) and "It was delivered after all" are drawn there too.

### 8.2 `RiderNative`

`state()` and event `state` (one object: people, session, trips, queue, notices, network, version); `setHub`, `pair`, `signIn`, `signOut`, `deliver({ order_id, mode_id? | already_paid?, reference?, photo_id? })`, `cameBack({ order_id, reason, note? })`, `undo(command_id)`, `takePhoto` / `pickPhoto({ order_id, mode_id, reference? })` → `photo_id`, null = closed without a picture, `dropPhoto(photo_id)`, `closeNotice(id)`, `call(order_id)` (opens the dialler; no call permission), `installUpdate`; ⚠️ v0.10: `setLanguage('en' | 'ur')` (the notifications follow it) and `openSetting('notifications' | 'battery' | 'exact_alarms')`, with `permissions: { notifications, battery, exact_alarms }` (true = granted) in `state()`, for the first run; `understoodRules()` (DP-15); `understoodLocation()` (GT-7; before it nothing is recorded), `openSetting('location')` (refused while the branch has it off, GT-8) and `permissions.location` (exact, and switched on); `showCrash()`. In `state()` also: `session.rules_read`; `photos: [{ photo_id, order_id, mode_id, reference?, at, ready }]` = pictures not yet on a tap; `stop.paid_by: { label, kind, amount_minor }` = what he recorded for a wallet or the card; `tracking: { on, told, recording }`; `network` is `wifi`, `relay` or `none`. A camera capture is written down before the camera opens, with the number typed so far, so both survive the app being killed. A picture not sent yet does not hold up the sign-out; it goes when he signs in again. `undo` also deletes the door payment and its picture. Number and picture are asked for before Save, so nothing is added afterwards.

The screens are a separate entry in `apps/client` (`features/rider/`), copied into `apps/rider` at build. For tests and Chrome QA a browser stand-in for `RiderNative` runs the same screens against a real hub. It tests **screens and hub rules only**; the real queue, Wi-Fi and restart behaviour are proved by Gradle tests and on a phone (§10.3).

### 8.3 Counter and manager screens (v0.4)

| Screen | Content |
|---|---|
| Delivery board → Map (kiosk, tablet landscape; a tab in portrait) | GL-1; refetch on `rider_moved`, and every 15 s while open |
| Delivery drawer and Find | GL-2 line, "Show on map" |
| Delivery board → Map → Trips, and Manager tools → Rider trips (12-Q69) | GH-1 list, GH-2 trip: map beside the time list; on a phone the list first |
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

New `blocker` values `door_payment_changed`, `door_payment_low`, `bag_not_checked` on `DELIVERY_NOT_SETTLEABLE`; reasons `duplicate_reference`, `rider_said_cash` of `door_payment_invalid`; reason `number_used` on `PAYMENT_NOT_VERIFIABLE`.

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
| R8 | (L4) §3.7a rows 4 – 8, one test each, before and after the tap. Row 6: full cash → Rs 1,740; short as loss, nothing repaid → 0; short owed → 0 and the debt closed; repaid → Rs 1,740; partly and fully written off → no crash, 0; Rs 100 short on another order → Rs 1,640 and closed; two payments in one settle use a short once; seen Rs 1,570 → Rs 1,730; seen Rs 1,280 with Rs 300 short → Rs 1,140 and closed; seen Rs 1,780 → Rs 1,740 to the rider and Rs 200 to the customer. Row 7: paid on both trips, either one ticked → the other is the customer's. Row 8: Bilal tapped Cash, the manager says his own → Bilal; Omar's → Omar; no answer → 400; cash goes back once. Row 9: card taken off a reopened bill, cash from the rider / from Omar / nothing yet. Row 10: nobody recorded it, on a settled, a cancelled and a came-back order; a row exists → its id is named; rejected → no row left. Bill reopened and the cash swapped → no second return. #17: the Rs 180 return with the ticked payment's own number passes; manager → expected cash falls, slip and reprint, Z lines, `my-trips` line; rejected → still owed; twice → once; changed between ask and approval → refused; shift closed → request closed, a new ask works; re-send refused while asked; a reader who may not answer sees no number; own request → 403; Cancel asks (DP-13) |
| R8b | The pure money function against the model's histories (fixed seeds, 20,000 in the gate): no rider and no customer ends too rich or too poor, no short used twice, every real payment closed or listed. Histories and truth checks from `docs/plans/12r-pseudocode/door-money.mjs`, run on the real commands: riders, customers, both drawers and a rebuild |
| R8c | DP-16: wrong Came back after cash → named, corrected (RC-9), settled again with Rs 0; the same with another cashier's shift: each shift's expected cash is right; false JazzCash tap with the cash handed in → *not received*, Rider → debt 0; lifted → free again; "I don't know" → nothing changes later |
| R8d | RC-8, RC-9: rider's Came back → settle and cancel refused until answered; Not here by a cashier → 403; re-send answers it; corrected → DELIVERED, no slip, bill or notification, door payment `live`; paid order → SETTLED; after a new dispatch or a cancel → 409 |
| R8e | DP-14: two of three orders settled, the third waits, day close blocked, later ticked with Rs 0 given, or turned into cash with a short |
| R9 | (L5) Card: slip, delivery bill, Q2 and phone show the same price; setting off → goldens byte-identical to today. DP-10: a wallet number used 29 days ago at the counter, at another door or in a return → refused; a card code the same day → refused, older → warning. A number of a returned payment at the counter → refused with the D-label; a number marked *not received* may be ticked again, also on the same day; then *Received* on the first → `number_used` |
| R9b | DP-12: every kind is on To verify; not received without a choice → 400; cashier → shift shortage; rider → debt of kind `door_payment`, "short today" unchanged; restaurant → loss only, and no reader names the cashier (shift close, after close, bills today, X / Z, owner list); rider → cashier → rider, and rider → restaurant → rider after he repaid → one open charge, no crash; cashier → restaurant with the shift open (gone) and closed (her shift reads the same, a minus line after close); an old *not received* row still counts for its shift; *Received* after the rider repaid → owed back once, by #17; Rider = Rs 1,740; "too much" still owed → cancelled, already given → added; the card total | judged by the one who ticked → 403 |
| R10 | Picture: accept, replace, not JPEG, too large, other rider, after settle; GET needs the permission; 30-day sweep; nothing in events or backup |
| R11 | `my-trips`: only own trips; contact only on `out` stops; ≤ 6 statements for 1, 10 and 60 stops; polling does not keep the session alive. ⚠️ v0.11: `rider_said` and `bag` for his tap, for the counter's Delivered and Came back, after #18; a second phone of the same rider shows the same cash and bags as the first; Q1 `to_hand_in_minor` = Q2 `should_bring_minor` for riders with cash, wallet, "already paid" and extra cash. ⚠️ v0.12: one order alone came back, no change money: the trip stays until #18 answers, then it goes; after his other orders are settled too |
| R12 | `app_releases` migration keeps the tablet's rows and staging; the two apps never see or prune each other |
| R13 | Migration keeps every device, profile and open pairing request |
| R14 | `ArchiveCustomer`: 13 L-5's list, address texts and pictures gone; a came-back note on an order later re-sent is gone; open delivery, owed-back money, open blacklist entry → 409; twice → `changed: false`; projection rebuild gives the same result; an `unmatched` payment nobody looked at → 409 |
| R15 | Projection rebuild of trips, door payments, extra cash, charges and lifted charges from events alone, equal to live, on the event log of R8b's histories; trips dispatched before the migration are there after it |
| R16 | Hub up 5 h, rider device paired before the boot: sign in, sweep twice → still signed in; 4 h without a tap → ended |
| R17 | #8 / #17 with a payment whose mode or card setting was switched off after the tap: may be ticked, or returned; a switched-off mode at the counter is still refused |
| R18 | RC-7: "said cash" and "already paid" shown and audited; an earlier trip's payment with "said cash" → refused, with "already paid" → ticked |
| R19 | Track: another rider's trip → final refusal; two open trips → the newest; before dispatch, future, setting off, chunk twice; after 4 h or 1 h after the last outcome → dropped; from a phone he never signed in on → final refusal; ended session still stored; revoked device refused; nothing in events |
| R20 | Stops function: moving, 2 min 59 s / 3 min, drift inside 50 m, stop across two chunks, gap inside a stop, tap names the stop, restaurant, unnamed stop says only its length, mock; no line over a gap |
| R21 | Settings: tracking without the restaurant's point → refused; `my-trips.tracking` follows the setting |
| R22 | `rider-live` without a Delivery screen → 403; no phone, address or money in it; `rider-trail` with neither the Delivery screen nor `close-shift-for-others` → 403, with either → 200 (12-Q69); 30-day sweep |
| R23 | Relay end to end against a real cloud app and hub: the five calls; the same tap also by Wi-Fi → one event; PIN, pairing, picture, `/admin/auth/bootstrap`, `/admin/login-roster`, `/pair/console`, `/setup/provision` and a staff command, each by name → dropped |
| R24 | Relay security: changed text, wrong key, another device's envelope, up sent back as down, newest and last used key; nonces never repeat; **nothing of a message in the cloud database or logs** |
| R25 | Relay life: another tenant or branch sees nothing; one waiting call of each kind; taps before polls; 1 h timer with no hub calling; cloud restart → `401`, the list sent again, live again by itself; hub restored from yesterday → `unknown_key`, PIN at the next Wi-Fi; restaurant offline 4 min → live again by itself within 5 min; a full backlog fits 64 KB; hub polls only while something is OUT; back-off; cloud down changes nothing on Wi-Fi; revoke reaches the phone |
| R27 | Map: the real page loads with street names (`.pbf`, `.json`, worker served), byte ranges, no file → screens work without it; security header unchanged on every other page |
| R-OFF | **The switch off changes nothing (12-Q71).** (1) `main`'s own test files of delivery, billing, desk, day close, reports, print, voids, devices, customers, kitchen and Pass, in `main`'s text (`git show origin/main:<file>`), run on the merged code with the switch off: green, except lines on the SW-5 list or a pure count of migrations, events or error codes. (2) The same evening of commands (30 deliveries, cash, wallets, came back, short, refund, shift and day close) on `main`'s hub and on ours with the switch off: the same answers, events, X, Z and papers, byte for byte, apart from ids and times. (3) Browser: `main`'s `12-` files and the golden day unchanged. (4) On → off with an open door payment, a waiting bag and a late tap (SW-4) **It compares with `main` plus exactly the lines of the SW-5 list, nothing else (12-Q72):** every allowed difference names its line; a difference without a line fails |

### 10.2 App

Gradle: tap stored before "Saved"; order; one at a time; retry with the same id; one case per RC-3 answer class; queue kept across an app update; no token sent when `/health` names another branch; session expiry waits, notifies on the Wi-Fi and is silent on the road; a relay answer 6 min late moves no time and removes no trip; a changed phone clock, also with a reboot; a tap that always fails does not hold other orders; update with a full queue; an unlisted rider's taps become a card; background restart → taps go on, no crash, gap `app_closed`; recording stops at 4 h with a forgotten tap, at sign-out and when another rider signs in; other rider's session never sends; undo inside 10 s; 12 h wipe; clock offset after a reboot; revoke wipes, no answer does not; update window. Client: each screen en + ur; `12r-rider.spec.ts` with the stand-in: dispatch → trip → cash, wallet, came back → settle with ticks.

### 10.3 By hand, on two phones (one Android 14 or newer, one low-cost brand)

M1 phone locked in a pocket at dispatch → trip saved within 15 s. M2 mobile data on, staff Wi-Fi without internet → hub calls still work. M3 app killed on the road → trip and taps still there. M4 camera opened, app killed, picture kept. M5 out for 5 h, back, PIN, right times on the board. M6 restaurant phone passed between two riders. M7 update offered only after the trip; install and update on a phone where Google's verification is active. **v0.4:** M8 a real ride with data on: board follows within 30 s, Delivered shows at once. M9 the same ride in flight mode: full trail after return, stops within 1 min of a stopwatch. M10 GPS off, Battery Saver on, phone restarted, app closed by the brand's own cleaner, each half way → honest gaps, taps still sent. Exactly: kill the app, wait for its restart, open it, lock the phone, ride 5 min → points exist. M11 battery used in 1 h of trip, written down for both phones. M12 restaurant internet cut during a trip.

---

## §11. Build order

*The steps are the parts of the work. Their order, the phases and what merges together: `docs/plans/12r-plan.md`. There migration (b) is cut into (b1) and (b2), and the money steps reach `main` in one merge.*

| Step | Work | Spec | Files | Tests |
|---|---|---|---|---|
| 0 | Owner approval; §4.3 rows as version bumps; codes, strings; **owner:** Google developer account (§7) | §4.3, §7, §9 | `docs/specs`, `packages/domain/src/errors.ts` | — |
| 1 | Migration (a), `device_type 'rider'`, allow-list, M95 row; today's release query gets `app = 'staff'` | §3.3, RS-3, Annex A, §11.1 | `apps/hub/src/{db/migrations,auth,commands,queries,ws,app-update}` | R5, R13, R16 |
| 2 | Migration (b); queued time; #3, #4, #18 | §3.6, §5, §6.1 | `commands/route.ts`, `delivery/commands/mark.ts`, `billing/delivery-locks.ts`, `voids/delivery.ts` | R1 – R4, R8d, R18 (hub) |
| 3 | All events and folds of §5, `RiderSettled.orders[]` included (written by #8 as built); #16 | §3.7, §3.7a, §5, §6.2, §6.3 | `delivery/{projection.ts,commands}`, `packages/events` | R6, R15 |
| 4 | `my-trips`, Q2 | §6.6, §6.7 | `delivery/queries` | R11, R8 (reads) |
| 5a | #8 with ticks, extra cash and bags; `numberCountsAt`; switched-off modes | §3.7, §3.7a, §6.4, B-3 | `delivery/commands`, `billing/{delivery-reads.ts,commands/payments.ts}`, `packages/domain/src/billing/compute.ts` | R7, R8c, R8e, R9 (numbers), R17 |
| 5b | The money function (first, against the model), #17, request kind, card facts, slip, short ledger, day close, X / Z | §3.7a, §6.4 | `packages/domain`, `packages/events`, `delivery/{commands,kinds.ts,projection.ts}`, `alerts/queries/requests-to-answer.ts`, `billing/queries` | R8, R8b |
| 5c | To verify for door payments, `charge`, its two times and their readers, the charge and its lift | DP-12, DP-12b, B-1, O-2 | `billing/commands/{desk-money,payment-desk,shift-close}.ts`, `billing/projections/billing.ts`, `billing/queries/{desk-money,shift,reports,bills-today}.ts`, `packages/domain/src/owner-view/fold.ts` | R9b |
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

### 11.1 Settled for the builder

- `SetDeviceProfile` never turns another device into a rider phone or back: pair it again. A person who loses `deliver-orders` but stays on staff stays on the phone's list and gets `403 PERMISSION_DENIED { permission: 'deliver-orders' }` at `/auth/pin`; only people who leave the staff empty the list (RP-3).
- `DEVICE_TYPE_NOT_ALLOWED.allowed` = the device types that may use that route. Each route, command and query joins the allow-list in the step that builds it. `/health` and `/pair/requests` have no device guard; they are named in RP-4 for the reader only.
- X / Z: "Door payment returned" belongs to the shift that gave the cash; "JazzCash proved later" is one line per mode on the day's Z and that shift's X, from `DoorPaymentReturned` (rows 6, 8 and 9 to a rider).
- Before the approval nothing is written but the request and its `door_return_requests` row. An approval is computed on a read-only view before the PIN, as today, and again inside the write.

---

## §12. Done and open

### 12.1 Done

R1 – R25, R8b – R8e, R9b and R27, Gradle and client tests green; §10.3 recorded; QA round closed; owner dry run: one trip with cash, JazzCash with a picture, card, and one came back, settled to the rupee, and one door payment returned.

| Story | Tests |
|---|---|
| G1-3 card and wallet at the door | R6 – R9 |
| G1-4 the rider records his own steps | R1 – R4, `12r-rider` |
| G1-5 offline, sync on return | R1, Gradle, M2, M3, M5 |
| G1-6 separate app | R5, R12, M7 |
| 12-Q58 where is my rider; where did he go | R19 – R25, M8 – M12 |
| G1-9 short recorded against the rider | R7 (`not_counted` → cash due) |

**Endpoint checklist:** `mark-delivery-delivered`, `mark-delivery-came-back` (R1 – R4); `record-door-payment` (R6); `confirm-bag` (R8d); `close-door-payment`, `resolve-door-payment`, `print-door-return-slip`, `door-payments` (R8); `settle-rider` (R7); `rider-cash` (R7, R8); `my-trips` (R11); photo POST / GET (R10); `/app/android/*` (R12); `archive-customer` (R14); `/delivery/track` (R19); `rider-live`, `rider-trips`, `rider-trail` (R19 – R22); relay phone / hub (R23 – R25).

### 12.2 Fix map — hostile run 1

*(Row numbers in the older maps are those of the version they were fixed in.)*

B-1 → RS-3, H-4, R16. B-2 → DP-7, RC-1, §6.2. B-3 → DP-10, #17, K-1. M-1 → DP-6, DP-7, §5. M-2 → DP-9. M-3 → #8 `door_payments_seen`. M-4 → RP-4, H-2, R5. M-5 → RA-9, §7. M-6 → RA-3, §8.1. M-7 → DP-11. M-8 → RC-3. m-1 → RC-7. m-2 → PH-3, PH-5. m-3 → C-1, §6.8. m-4 → B-1, P-1, H-4 rows. m-5 → RA-7. m-6 → Annex A. m-7 → §7. m-8 → §8.2. m-9 → RC-5. m-10 → §6.2. m-11 → §11, §12. n-1, n-2 → §1, RP-1.

**Targeted check of v0.2:** T-1 → DP-9, §5. T-2 → #17 step 3, K-1. T-3, T-4 → DP-10, #17. T-5 → K-1, R8. T-6 → PH-5, §6.7a. T-7 → RA-9. T-8 → DP-7, R17. T-9 → §6.1, §6.4, U-1. T-10 → C-1, R14. T-11 → §7. T-12 → DP-9. T-13 → DP-6. T-14 → RA-7. T-15 → §2.

**Pseudocode (v0.8 → v0.9):** P-1, P-2 → #17 step 4. P-3 → K-2. P-4 → #19, H-5. P-5 → §5 fold. P-6 → DP-12b, `PaymentRemoved`. P-7 → §6.4 VerifyPayment. P-8 → DP-10. P-9 → `delivery_settled_orders.payment_id`. P-10 → DP-16. P-11 → DP-5. P-12 → DP-12b `found`. P-13 → RiderSettle "He has no cash". P-14 → B-4. P-15 → C-1. P-16 → H-5. P-17 → no change. P-18 → §5 fold. P-19 → #17 step 1.

**Hostile run 4 (v0.7):** M1 → row 10, #17. M2 → row 6 (12-Q68). M3 → DP-16. M4 → RC-8. M5 → DP-3, DP-5, row 8. M6 → row 9, `PaymentRemoved`. M7 → DP-12b, `lifted_at`, `cashier_from` / `cashier_until`. M8 → DP-10. M9 → §5 fold, §6.3. M10 → `payment_id`. M11 → B-3. m1 → 12-Q67. m2 → DP-12, DP-12b. m3 → §6.4a. m4 → DP-9, §6.2. m5 → B-1, §5. m6 → `door_payment_proofs.note`, moves. m7 → B-1. m8 → 12-Q66, DP-15. m9 → DP-14. m10 → RC-9. m11 → RL-3, RL-6. m12 → §11. m13 → §3.7a, §6.8. m14 → RC-5. n1 → DP-12. n2 → §3.7a. Its questions for the builder → §11.1, §6.4. **Cut as proposed:** the cloud relay table, `time_unsure`, the warning about a number another rider typed. **Kept by the lead:** changing the manager's choice directly (every change is one lift, no pair rules).

**Check of v0.6:** C-1 → DP-10. C-2 → row 8. C-3 → rows 3, 6, `dues_json`. C-4 → DP-9, rows 2, 6b. C-5 → rows 5, 7. C-6 → `rider_receivables.kind`, DP-12. C-7 → B-1, O-2, §5. C-8 → `covered_minor` on the event. c-1 → `PrintDoorReturnSlip`. c-2 → §6.12, R24. c-3 → RC-2. c-4 → B-2. c-5 → W-1. c-6 → §6.4. c-7 → §6.8. c-8 → RS-5. c-9 → #17 step 3. c-10 → §6.6. c-11 → §5, §11. c-12 → R7 – R9b. n1, n2 → §3.7a, MP-2, R6.

**Hostile run 3 (v0.5):** B1, M1, M2, M3 → §3.7a, #8, #17, R7, R8. M4 → DP-10, B-2, §3.7a. M5 → RL-3, R25. M6 → RC-3, RS-4, RS-6, §7. M7 → §7, step 0. M8 → §3.7a (slip, `my-trips`, day-close line). m1, m4 → RC-5. m2 → RC-2. m3 → §3.9 revoke, RS-6. m5 → RL-6. m6 → W-1, R27. m7 → DP-13. m8 → GT-2, M10. m9 → DP-12. m10 → RL-3 (P-256 step dropped). m11 → §6.8. m12 → §10. n1 → §11. n2 → §3.7. n3 → RL-4. **Cut as proposed:** the P-256 step, half the gap reasons, `addReference`, replacing a picture. **Kept by the owner:** own map (12-Q63), one spec (12-Q64). **Kept by the lead:** the backlog by relay (12-Q58 asks for the trail as soon as there is internet) and staged releases (they exist for the tablet).

**Hostile run 2 (v0.4):** F-1 → RC-2. F-2 → RL-6, GT-5, GT-8, RL-1. F-3 → RL-2, RP-4. F-4 → RL-5. F-5 → GT-2, RA-3. F-6 → GT-1. F-7 → deferred. F-8, F-9 → DP-10, #17. m-1, m-2 → RL-3. m-3 → RS-3. m-4 → GH-3, GT-8. m-5 → GT-4. m-6 → GT-1, §6.9. m-7 → MP-1, MP-4, W-1. m-8 → T-1, Y-1, §5, step 6. m-9 → GH-5. m-10 → §5.2. m-11 → K-1. m-12 → §7. m-13 → RL-1, Y-1, §6.12. m-14 → §10. n-1 – n-3 → RP-4, R27, tables.

**v0.4 sources checked 2026-12-29:** Android foreground service types and while-in-use limits (developer.android.com, "Restrictions on starting a foreground service from the background", "Foreground service types are required"); OpenStreetMap tile policy (operations.osmfoundation.org/policies/tiles); PMTiles (protomaps.com/faq).

### 12.3 Open questions (owner)

None. 12-Q53 – 12-Q68 are answered (§3.1). For the accountant: how to book the Rs 160 of §3.7a row 6.

### 12.4 Taken without asking, and deferred

**Taken without asking, for the owner to change:** pictures kept 30 days; customer details off the phone 12 h after dispatch at the latest; `door_card_enabled` is off until a restaurant switches it on; a rider sees returns to him, but not his short or debt, in the app.

**v0.4, from the lead's proposal, for the owner to change:** location only during a trip; trails 30 days, managers only; both settings off until switched on.

**Known and accepted:** a rider who pays from his own wallet account is not detected (12-Q66); a cashier who ticks with another order's real number is caught only by the manager's look at the account.

**Deferred:** a saved map point per address, with the distance to it and a "marked far from the usual place" note (needs two agreeing deliveries and a reset when the address changes, or one wrong tap accuses honest riders); arrival times by road; a tracking link for the customer; a rider's position in the owner app; blacklist from the phone; rider reports (07).

### Annex A — places that list device types

`devices` and `pair_requests` CHECKs; `DeviceType` (`packages/domain/src/enums.ts`); `DevicePaired` v1 enum (additive value); `approve-pairing-request.ts` payload and page (`KIND_KEY`, `KIND_ICON`, `profileForKind`, `suggestDeviceName`); `pair-requests.ts` hint; `staff-session.ts` `LOGIN_TYPES` (+ rider); `admin-session.ts`, `recovery-link.ts` (**not** rider); `pin.ts` `checkDeviceAccess`; `apply-directory.ts` empty list (today any non-`phone` device becomes `everyone`; a rider device must be revoked); `staff-roster.ts`; `app-update/routes.ts`, `cli.ts`; `admin/page.ts` groups and icons; `screensOffered` (→ none); `SetDeviceProfile` validation; `alerts/routes.ts`, `alert-sockets.ts`, `bindings.ts` (**not** rider); `open-shift.ts`, `tables/queries.ts` (**not** rider). Also: `auth/device-upgrade.ts`, `orders/audiences.ts`, `orders/catch-up.ts`, `tables/audiences.ts`, `billing/index.ts`, `alerts/targets.ts` (**not** rider); `packages/domain/src/device-form.ts`, `apps/client/src/features/devices/ApproveForm.tsx` (+ rider). Re-grep at build.
