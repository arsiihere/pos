# 12r Rider app — what 12 v1.7 §6.4 / §6.5 lack for an implementable spec

Lane `lane-05/rider-app`, base `module-02b-tk` @ `b81710504`, 2026-12-29. Input to 12 task 12's spec. **Nothing here is approved**: each "Proposed" goes through the spec bump and a hostile review in a fresh session. Code was read, not run.

**Proposed form:** a new spec `12r_Rider_App_Spec` (05b's size: an Android app plus small hub rows) that replaces §6.4 / §6.5, with a small 12 bump pointing to it. 12 v1.7 is already 1,319 lines.

## 1. What exists

| Item | State |
|---|---|
| #3 `MarkDeliveryDelivered`, #4 `MarkDeliveryCameBack` | Built for the dispatcher only (`requireDispatcher`, `delivery/commands/mark.ts`); hub time only; not `queueable` |
| `RecordDoorPayment` | Name only, in `HANDLER_CHECKED_COMMANDS`; no command, event or table |
| `my-trips`, `device_type 'rider'`, `apps/rider` | Not built |
| Rider role, `deliver-orders`, idle 4 h | Built (cloud `0035_rider_role.sql`) |
| `eraseCustomerDeliveryTexts` | Built, no caller |
| 13 `ArchiveCustomer` | **Not built**: only the event schema, the audit action and its labels exist. The command, the fold and the audit map are 13 task 14 (L4), so the scope here is L4 itself, not just the wiring |
| Paid at door by the cashier (S-12) | Built on hub and RiderSettle; refuses card and cash modes |
| Rider frames | Four English frames on the canvas "Delivery and Customers", all tagged PROPOSED, LATER |

## 2. Gaps

| # | Gap | Evidence | Proposed |
|---|---|---|---|
| R-1 | **05b's "load the page from the hub" does not work on the road.** If Android kills the app away from the Wi-Fi, the page cannot load again. | 05b O-10, M-1 | The rider UI is bundled in the APK; only data comes from the hub. A UI change therefore ships as an APK through `app_releases`, not `ship-client` |
| R-2 | **A PIN cannot be checked away from the hub.** | `auth/staff-session.ts` | While a trip is open the app opens straight to it, with no PIN. The PIN is asked only when the hub is reachable |
| R-3 | **Queued times break after a new sign-in.** `X-Queued-At` is clamped to session start − 2 min. A rider out longer than his session who signs in on return would get every "Delivered" stamped at the sign-in. | `commands/route.ts` `queuedAtOf`; 12 D-2 | 00 row: for #3, #4 and `RecordDoorPayment` the lower bound is the trip's `dispatched_at`, checked in the handler |
| R-4 | **The session ends while he is out** (idle 4 h, and the paused-device cap). | `auth/session-sweeper.ts` | The queue never drops a tap for a dead session: it waits and is sent after his next PIN, only if the same person signs in. No age limit on rider taps |
| R-5 | **App killed on the road loses an in-memory token.** The staff queue keeps the token in page memory. | `orders/queue/queue.ts` | Trip and queue in an app-private database; the token in encrypted storage |
| R-6 | **The rider can leave before his phone has the trip.** The board sends after a 5 s Undo; the phone may be locked in a pocket. | 12 §8 board | A foreground service while he is signed in fetches the trip by itself and notifies "Trip saved: 3 stops". Dispatch never waits for the phone; the paper slip is the fallback |
| R-7 | **The hub frame for the rider is missing.** `delivery_board_changed` goes only to devices with the `delivery` screen. | `delivery/board-frames.ts` | A contentless frame to the trip's rider, who refetches `my-trips` |
| R-8 | **`app_releases` holds one app.** Its key is `version_code`, `latest` and the download are tablet-only, and pruning would mix two apps. | `app-update/routes.ts`, `cli.ts`, `0006_alerts.sql` | An `app` column (`staff` / `rider`), key `(app, version_code)`; the hub picks the app from the device type; `app-release add --app rider` |
| R-9 | **`device_type 'rider'` touches more than the `devices` CHECK**: `pair_requests.hardware_hint`, the `DevicePaired` enum, the `DeviceType` type, the approval payload and page, sign-in types, the PIN check, the devices list, alert routes, and the "at least one screen" rule. | `0027_device_profiles.sql`, `approve-pairing-request.ts`, `auth/*` | One inventory table in the spec, as 12 Annex A. A rider device has no screens, is always `listed` to exactly one rider, and is revoked when that rider is removed |
| R-10 | **What a rider session may call is unwritten.** | — | Only `my-trips`, #3, #4, `RecordDoorPayment`, sign-in and out, app update. Anything else → `403` |
| R-11 | **`my-trips` has no response shape.** | §6.3 Q3 | Per stop: token, name, items, area, address, landmark, phone, rider note, by-time, paid, due per door mode, tender and change; per trip: float. Fields named in the spec, 2 statements kept |
| R-12 | **The amount can change while he is out** (a refused-item comp). The phone is offline. | S-12, 12-Q37 | The phone shows the amount at dispatch; the desk's fresh amount wins at settle, as today |
| R-13 | **The desk settles before the phone syncs.** Settle marks OUT keys delivered; a late "Came back" is then refused. | `settle.ts`, D-3 | The refused tap stays on the phone as "The desk marked this order Delivered", until the rider reads it. RiderSettle shows "phone not synced yet" when a trip has OUT keys and a rider device |
| R-14 | **When the phone wipes a trip.** §6.4 says "when the trip ends or on sign-out", but sign-out with unsent taps would lose them. | §6.4 | Wipe after the last tap is accepted **and** every stop has an outcome. Sign-out with unsent taps is refused with the count |
| R-15 | **Undo of a wrong tap** is missing; D-8 forbids Came back after Delivered. | D-3, D-8 | A tap can be changed on the phone until it is sent, with a 10 s hold on Wi-Fi. After that the desk handles it |
| R-16 | **Door payment refund text is stale.** §6.5 refunds an owed-back payment by card or wallet; every delivery refund is cash. | 12-Q31, owner 17 Dec | Cash from the drawer, owed until it leaves (12-Q27). No new question |
| R-17 | **Door payment lifecycle is incomplete**: no table, no payload for the ticks on #8, no rule for two payments on one order or a changed mind. | §6.5 | One live door payment per order; a later one replaces it until settle. Needs DDL and a `door_payment_id` on #8's `door_paid` |
| R-18 | **Missing frames**: pairing, PIN, no trip, trip saved, paid at door, "Other" note, conflict, not sent yet, update ready, Urdu for all. RiderStop has no "Paid by wallet" action. | Canvas | Draw them after the owner's answers, before the client batch |
| R-19 | **CI.** `tablet.yml` covers `apps/tablet/**` only, with that app's key and release names. | `.github/workflows/tablet.yml` | `rider.yml` on `apps/rider/**` with its own names. Android stays one job, inside the 18-job cap |
| R-20 | **Phone updates need a tap.** These phones are not device-owner, so Android asks before each install. | 05b M-15 | "Update ready" only with no open trip and an empty queue |

## 3. Tests

L1 – L5 are one line in 12 §10. The spec splits them, and adds: app killed mid-trip; sign-in on return keeps tap times (R-3); settle before sync (R-13); two riders on one phone; a rider calling anything outside R-10; the `app_releases` move keeps the tablet's releases.

## 4. Taken without asking

- The pilot does not wait for the rider app (12 §1 "L"); the paper slip and the dispatcher fallback (12-Q18) cover it.
- App in English and Urdu; addresses in English.
- Package id `pk.arifchatkhara.rider`, next to `pk.arifchatkhara.pos`. Changing it later means reinstalling the app.
- Migration numbers at merge: `0053` is already used by both the 08e and 02q lanes, and 08e has drafts up to `0056`.
- No GPS, maps, live tracking or cloud relay.

## 5. Owner questions (asked and answered 2026-12-29; recorded in 12r §3.1)

| # | Question | Lead's recommendation | Owner |
|---|---|---|---|
| 12-Q53 | Rider's own phone, or a phone the restaurant gives? | Own phone; the design allows both | Both |
| 12-Q54 | Card at the door? §6.5 allows it, while S-12 and the rider slip never do. | No card for now: cash and wallet | Card too |
| 12-Q55 | Who enters the wallet transaction number? | Rider may; the cashier must before it counts | The rider may also take a picture |
