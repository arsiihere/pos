# 12r pseudocode 4: position, relay, map (steps 15 – 18)

## Phone: `GpsControl` (pure) + glue

```
wanted(s) = s.trackingOn and s.permission and s.locationOn and tripOpenOf(s.signedInStaff) and not over
over = every stop done and on staff Wi-Fi | now ≥ lastOutcome + 1 h | now ≥ dispatched_at + 4 h
mayAddType(s) = s.appOnScreen                                          // Android ends the app otherwise (GT-2)
step(s) → START  if wanted, not running, mayAddType
          WAIT   if wanted, not running, not on screen → notify "Open the app to keep location on"; gap 'app_closed' from last point
          STOP   if running and not wanted
gapReason(s) = !locationOn or !permission or coarseOnly → 'location_off' · batterySaver and screenOff → 'battery_saver'
             · service was dead → 'app_closed' · else 'no_gps'
interval = moved > 30 m in the last minute ? 15 s : 60 s
onPoint: insert { trip_id newest open trip of staff, staff_id, stamp, lat, lng, acc, spd, mock };   a tap adds one point with its command_id
```

`Chunker`: ≤ 100 points and gaps of **one** trip and one staff, in time order; `chunk_id` made once and stored **before** the first try; times through `HubClock.toHub` at that moment and then fixed. Newest points first every 30 s, then the backlog. Deleted at `stored` or `not_your_trip`; anything older than 7 days is deleted.

## Hub: `delivery/track/`

```
POST /delivery/track        group 'device' (no session), rider device only (allow-list)
  setting off → 409 RIDER_TRACKING_OFF
  trips = SELECT trip_id, rider_staff_id, dispatched_at … IN (…)                                       // 1
  per chunk: trip unknown or rider ≠ chunk.staff_id → 'not_your_trip'
             drop points: t < dispatched_at − 60 s, t > now + 60 s, |lat| > 90, |lng| > 180, acc > 2 000
             nothing left → 'stored' without a row
  INSERT OR IGNORE all rows, in one writer run                                                         // 1
  live.update(trip_id, newest point)  if newer
  after commit: rider_moved, at most one per 5 s
```

`live` = Map trip → last point; after a restart built from the newest chunk of each open trip. The phone's list is not checked: a rider taken off it still owns his old trip's points.

```
trailOf(points, gaps, taps, restaurant)  packages/domain/src/delivery/trail.ts, pure
  sort by t; drop repeats
  segments: cut where dt > 2 min or a gap lies between → a gap entry with its reason, else 'no_gps'
  stops: anchor = first point; while distance(anchor, p) ≤ 50 m extend; on leaving: length ≥ 3 min → stop, anchor = p
         a gap ends the current stop
         one outlier alone (> 50 m, back within 30 s) does not end it                                  // GPS jumps in a stairwell
  name: a tap inside the stop's time → its order; ≤ 150 m of the restaurant → "At the restaurant"; else none
  distance: Σ inside segments, points with acc > 100 m left out
rider-live, rider-trips, rider-trail: §6.10, §6.11
sweep: DELETE … WHERE to_ms < now − 30 days LIMIT 500, until 0
```

## Sealing (phone `Seal.kt`, hub `rider-relay/seal.ts`; the same test vectors in both)

```
aad  = "12r1|" + device_id + "|" + key_id + "|" + direction('up'|'down') + "|" + msg_id
seal(key, plain) → nonce(12 random) ‖ AES-256-GCM(key, nonce, plain, aad)
an answer uses the msg_id of its question, direction 'down'
open fails → drop and count; never an answer that says why
```

## Cloud: `modules/rider-relay` (memory only)

```
box: Map<tenant|branch, { hashes: Map<token_hash, device_id> | null, devices: Map<device_id, { up: Map<slot, msg>, down: Map<msg_id, msg> }>, seenAt }>
slot = 'tap' | 'trips' | 'track'                                        // one waiting message of each kind; a newer one replaces 'trips' only

POST /v1/rider-relay/phone   scope 'relay-token':
   hash = sha256(bearer); find the branch whose hashes has it
   not found → 401 RELAY_TOKEN_INVALID            // also right after a cloud restart, until the hub has sent its list
   60 a minute per device, 64 KB → 429 / 413
   down.delete(ack…);  up: slot taken and slot ≠ 'trips' and other msg_id → 429, else up.set(slot, msg)
   answer { down: [...] }
POST /v1/rider-relay/hub     scope 'branch-key':
   devices sent → hashes = new list, forget devices not in it
   down put to each device; ack → up.delete
   answer { up: ≤ 50, 'tap' first; need_devices: hashes = null }
timer 1 min: drop messages older than 1 h; a branch not seen for 24 h
```

### The wire (built in 7.2; `packages/events/src/rider-relay/wire.ts`)

```
POST /v1/rider-relay/phone   Bearer <relay token>
  { up?: { slot: 'tap'|'trips'|'track', msg_id, key_id, sealed }, ack: [msg_id…] }
  → { data: { down: [ { msg_id, key_id, sealed } | { msg_id, error: 'unknown_key' } … ] } }
POST /v1/rider-relay/hub     Bearer <branch key>
  { ack: [ { device_id, msg_id }… ], down: [ { device_id, …one of the two above }… ], devices?: [ { device_id, token_hash }… ] }
  → { data: { up: [ { device_id, slot, msg_id, key_id, sealed }… ], need_devices } }
```

- `sealed` = base64 of nonce ‖ ciphertext ‖ tag. Ids: 1 – 64 of `A-Z a-z 0-9 _ -`. `token_hash` = sha256 of the token, lower-case hex. Any other field → `400`.
- Asking again after a lost answer: **the same `msg_id`**, sealed again with a fresh nonce. Another tap or track while one waits → `429`.
- `devices` is the full list; a device may be on it twice (newest and last used key). A device that is not on it loses its messages. Online switched off → the hub sends `devices: []` once (7.3).

| Limit | Value | Over it |
|---|---|---|
| Phone calls | 60 a minute per device, collecting included | `429 RATE_LIMITED { retry_after_ms }`, until the oldest call is a minute old |
| Another tap or track while one waits | 1 of each | `429 RATE_LIMITED`, 5 s |
| Phone's whole call | 64 KB (65,536 bytes) | `413 PAYLOAD_TOO_LARGE` |
| One answer's `sealed` | 64 KB of base64, about 48 KB before sealing | `400` for the **whole** hub call: the worker checks the size before it sends |
| Hub call | ≤ 50 answers, about 4.2 MB | `400` / `413` |
| Answer to the hub | ≤ 50 messages, taps first, then oldest first | the rest at the next ask |
| Life | message 1 h; a branch whose hub has not called for 24 h | gone; then `401` and `need_devices` |

Not limited: uncollected answers per phone (only by the 1 h), wrong tokens per address (7.5).

One cloud process (09), so memory is enough. The logger gets device id, sizes, slot; never a body.

## Hub worker  `rider-relay/worker.ts`

```
start with the other workers; each tick:
  active = setting on and (a key is OUT, or the last one was OUT < 2 h ago)
  not active → sleep 30 s
  r = post hub { ack: done, down: answers, devices: first ask | changed | need_devices ? list : absent }
  failed → back-off 5 s … 60 s, keep `answers` and `done`
  for m in r.up:  handled already (memory, last 500 msg_ids) → answer again from memory
     env = open(m) with the newest or the last used key of m.device_id;  no such key → answer 'unknown_key' (unsealed, no content)
     call = TABLE[env.call]; none → drop
     res = await app.inject({ method: call.method, url: call.url(env.query), payload: env.body, remoteAddress: '192.0.2.1',
             headers: { host: '127.0.0.1:' + port, authorization: env.device_token, 'x-session-token', 'x-queued-at' } })
     answers.push(seal({ status, body }))
  again at once if answers is not empty, else after 5 s
TABLE = my-trips GET · #3 #4 #16 POST /commands/<name> · track POST /delivery/track     (five constants, no path from outside)
```

Keys: `POST /auth/pin` on a rider device with the setting on makes `key`, `key_id`, `token`; keeps the newest and the last used; a revoke deletes them after 24 h.

## Map

```
map install <file>: first bytes 'PMTiles' and version 3 → copy to data_dir/map/city.pmtiles.tmp → rename
GET /staff/map/city.pmtiles  group 'static': no Range → 200 stream; one range → 206 with Content-Range; bad → 416; no file → 404
client-dist TYPES + '.pbf', '.json', '.mjs';  names starting with '.' are never loaded;  the precache list leaves out 'map-fonts/'
CSP of /staff/ only: img-src + data:, worker-src 'self'
client: maplibre-gl + pmtiles are loaded only when the Map tab is opened; no file → the list
```
