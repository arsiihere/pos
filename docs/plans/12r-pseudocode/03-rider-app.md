# 12r pseudocode 3: the rider app (steps 12, 13)

`apps/rider`, Kotlin `pos.rider`. As in 05b: every decision is a **pure object** with a JVM test; Android glue only carries it out. Reused from `apps/tablet` by copy (separate Gradle projects): `Watchdog`, `UpdateClient`, `CrashLog`, `AlertLog`, `Guard`, `BootReceiver`.

## Files

| File | Pure? | Does |
|---|---|---|
| `Store.kt` | – | SQLite: `kv`, `trip`, `queue`, `photo`, `notice`, `point`, `chunk`. One writer thread |
| `HubClock.kt` | yes | running clock → hub time |
| `AnswerRule.kt` | yes | what an answer means (RC-3) |
| `QueuePlan.kt` | yes | which tap goes next |
| `TripMerge.kt` | yes | `my-trips` answer + stored trip → stored trip |
| `HubHttp.kt` | – | OkHttp bound to the Wi-Fi network |
| `RiderService.kt` | – | foreground service, the loop, locks, notifications |
| `RiderNativePlugin.kt` | – | §8.2 for the screens |

## `HubClock`

```
state: bootId, offset (hubMs − elapsedRealtime), offsetBoot, wallOffset (hubMs − wall clock)
onWifiAnswer(now_ms, sentElapsed, gotElapsed):         // only a DIRECT answer, never the relay's
    if gotElapsed − sentElapsed > 5 000 → ignore        // a slow answer says little
    offset = now_ms − (sentElapsed + gotElapsed) / 2;  offsetBoot = bootId;  wallOffset = now_ms − wall()
stamp() → { elapsed, bootId, wall }                     // stored with every tap and point
toHub(stamp) →
    if stamp.bootId = offsetBoot → stamp.elapsed + offset
    else → stamp.wall + wallOffset                      // rebooted on the road; the hub limits it to [dispatched_at, now]
bootId = Settings.Global.BOOT_COUNT
```

A tap is turned into hub time **when it is sent**, so a tap made before the first good answer after a reboot is still right.

## `AnswerRule`

```
an answer below 500 that is not the hub's `{ data }` or `{ error: { code } }` (another Wi-Fi's login page) = no answer
of(status, code) →
  2xx                                                       DONE
  no answer, 5xx, 426, 429, GUEST_NETWORK_FORBIDDEN,
  HUB_NOT_PROVISIONED, HOST_NOT_ALLOWED                     RETRY
  401/403 SESSION_EXPIRED, SESSION_INVALID                  NEED_PIN      (the tap stays)
  DEVICE_REVOKED, DEVICE_TOKEN_INVALID                      REVOKED
  any other 4xx                                             REFUSED(code) (the tap leaves, a card stays)
```

Codes come before statuses: a session answer is `401` or `403` by route, so only the code decides.

## `QueuePlan.next(rows, signedInStaff, now)`

```
row = { seq, command_id, staff_id, order_id, type, payload, stamp, send_after, fails, retry_at }
mine = rows where staff_id = signedInStaff, by seq
for r in mine:
   if r.send_after > now → return WAIT(r.send_after)            // the 10 s of Undo; later taps wait too: order is kept
   if an earlier row of the SAME order is stuck → skip r
   if r.fails ≥ 5 and r.retry_at > now → mark its order stuck; continue
   return SEND(r)
return IDLE
```

`send_after` and `retry_at` are on the running clock, which starts again at a reboot: a wait set in an earlier boot is over (the row keeps its boot). `fails` counts only `5xx` answers, never "no network". One tap at a time; the same `command_id` on every try. **After 7 days** the hub has forgotten `command_id` (`processed_commands`), and the state rules answer instead: #3 / #4 "same", #16 by its row (GAP P-17, no change needed).

## Taps

```
deliver({ order_id, mode_id? | already_paid?, reference?, photo_id? }):
  one SQLite transaction:
     stop = trip row; state ≠ 'out' → ERROR 'already done'
     if mode_id is not cash:
         queue RecordDoorPayment { door_payment_id = ulid(), order_id, trip_id, mode_id, shown_minor = stop.dues[mode], reference }
         photo row { photo_id → door_payment_id }
     queue MarkDeliveryDelivered { order_id, trip_id, rider_said: cash → 'cash', already_paid → 'already_paid', else absent }
     every row: staff_id, stamp(), send_after = now + 10 s, group = tap_id
     stop.state = 'delivered_here'
  only after COMMIT → answer "Saved"
cameBack: the same with one row
undo(tap_id):                                       // tap_id = the command_id of its #3 / #4, so §8.2's undo(command_id)
  in one transaction, if every row of the group is unsent and send_after > now → delete rows, photo, file; stop.state = 'out'; else refuse
```

## Envelope

```
{ command_id, command_type, tenant_id, branch_id, device_id,     // from pairing (GAP P-16)
  actor_id: row.staff_id, occurred_at: toHub(stamp), payload }
headers: Authorization, X-Session-Token, X-Queued-At: toHub(stamp);  NO X-Client-Version (RA-9)
```

`occurred_at` is not part of the hub's payload hash, so a better clock on a later try does not break the replay.

## `TripMerge.apply(stored, answer, seqOfRequest)`

```
if seqOfRequest ≤ stored.appliedSeq → drop                       // an old answer, by either path (RL-6)
for trip in answer: for stop in trip:
    if a queued tap exists for stop → keep the local state         // the hub does not know it yet
    else state = answer's state;  amounts = answer's
    state ≠ 'out' in the answer → wipe name, phone, address, landmark, note, items
trips missing from the answer: keep while they have queued taps, else delete
new trip_id not stored before → NOTIFY("Trip saved: n stops")   // after the commit, so a sound means "it is on the phone"
after every merge: wipeOld again, or each poll brings the details of an old trip back
wipeOld: every stop with dispatched_at older than 12 h loses its contact, on every loop, hub or no hub
```

## `RiderService` loop (one worker thread)

```
every tick (10 s on staff Wi-Fi; 15 s otherwise), and at once on: tap saved, Undo time over, network change, watchdog
  wipeOld()
  if not signed in → stop unless a trip is stored
  path = choosePath()
  WIFI:
     once per connection, and after a failed call: GET /health → branch_id must be ours, else treat as no path   // no token before this
     while QueuePlan says SEND: send → AnswerRule:
         DONE → delete row (RecordDoorPayment: remember answer.door_payment_id for its photo, DP-9)
         REFUSED → notice(card text), delete row;  the group's other rows still go (§3.9)
         RETRY → 5xx: fails + 1, retry_at;  stop this round      NEED_PIN → notify, stop      REVOKED → revoke()
     photos whose payment is accepted: upload; 404 / 422 → drop the picture
     GET my-trips → TripMerge
     updates: once an hour and only when no trip is open
  RELAY: step 18        NONE: nothing
choosePath: a validated or unvalidated TRANSPORT_WIFI network where /health answers with our branch → WIFI; else relay set and any internet → RELAY; else NONE
revoke(): notices = "D11 JazzCash Rs 1,580 was not sent" for unsent taps; delete token, session, trips, queue, photos, points; screen → pairing
```

The locks (RA-3) are held while signed in on the hub's Wi-Fi, or while a stop is out or a tap is unsent. A trip that is only waiting for the counter ("Check later") holds none.

Start and stop, from the watchdog, boot, update and sign-in: `startForeground(type specialUse)`. `location` is added only by `GpsControl` (part 4).

## Sign-in and out

```
signIn(staff_id, pin): only on path WIFI → POST /auth/pin { staff_id, pin, takeover }
   DEVICE_SESSION_ACTIVE → screen asks "Kashif is signed in. Take over?" → again with takeover: true
   ok → session token; if another rider was here: wipe his stops' contact, keep his queue rows
signOut: unsent rows of mine, except those with fails ≥ 5 → refuse "2 taps are not sent yet"; else POST /auth/logout
no longer listed (roster on Wi-Fi without him) and rows of his left → notice without customer details, rows deleted
```

## Screens  `apps/client/src/features/rider`

One reducer over `state()`; no fetch in the web layer.

```
screenOf(s) = !paired → Pair · !signedIn && !trip → Pin · notices[0] → Card · openStop → Stop | HowPaid | WhatHappened
            · trip with stops out → Stops · trip done → TripFinished · else NoTrip
moneyToBring(trip) = Σ cash of stops he marked cash + float        // never the hub's `should`: the phone may not know the counter's changes
```

`RiderNativeStub` (browser): the same interface against a real hub with `fetch`, for e2e and Chrome QA.

**Gradle tests:** one class per pure object, one case per line above; then the list in §10.2.
