# DRAFT — 02b Ordering v1.0.__ (02a-dine: U2, U3)

> **Superseded 3 Dec (lane `lane-05/dine-specs`): applied as `docs/specs/02b_Ordering_Spec_v1.0.42.md`, with the fixes of `docs/reviews/02b-v1.0.42-dine-hostile.md`. Kept for history.**

**Status: DRAFT, not applied.** Docs only. **Version left blank:** v1.0.42 or v1.0.43, whichever is free when applied (the desk's lane-05/qa7-screens takes v1.0.41; the fix lane's Phase 2 may take v1.0.42). Base text quoted is v1.0.40; re-check against the version it lands on. Needs 02a v1.1.14 (`openSeatingForSubmit`, `held_orders`).

Marker for every change: **"⚠️ Changed by v1.0.__ (owner 2026-11-30 DINE / owner 2026-12-03 rulings, DN-Gn)"**. Hostile review: `REVIEW.md` ([R-n]).

---

## A. Header block

```
## Owner rulings 2026-11-30 DINE + 2026-12-03 — v1.0.__

⚠️ Changed by v1.0.__ (owner 2026-11-30 DINE; owner 2026-12-03 rulings; lane `lane-02a-dine/*`). On v1.0.__ . With 02a v1.1.14. No new event, no migration.

| Row | Rule | Tests |
|---|---|---|
| DN-2 | `SubmitOrder` (dine-in) takes `open_table: { table_id, party_size }` when the device has no seating yet: the seating opens with the first Send, in the same transaction (02a v1.1.14 `openSeatingForSubmit`). Online only. Result carries `seating_id`. | DN-B1 – DN-B6 |
| DN-7 | Naan after the karahi = **the client chains two commands**: the karahi round, then `SubmitOrder { hold: true }` with the "After karahi" lines; "Send naan" = `SendHeldOrder`. No hub change. If the second fails, the naan stays in the cart as "not sent". | DN-B7 – DN-B13 |
| DN-8 | Quick add / "Most ordered at dinner" read `top-items?order_type=dine_in` (exists, §6.18c). | DN-B14 |
| DN-4 | `seating-orders` lines carry `served_by_name`; `MarkServed` result names the table. Ready always from the Pass (no setting, ruling G4). | DN-B15 – DN-B17 |
| DN-1 | Dine-in-only shell: "Seat a table" replaces New order on Dine in; Held + Waiting to send (dine-in rows) replace Open orders. | DN-B18 |
| DN-12 | Order screen keeps the cart as held on a hand-over / refusal (02a v1.1.14 §8). | DN-B19 |
```

## B. Changelog row

```
| v1.0.__ | **Owner 2026-11-30 DINE + 2026-12-03 rulings (02a-dine; DN-G1, DN-G2, DN-G4, DN-G7, DN-G8, DN-G12), with 02a v1.1.14.** (1) DN-G2: `SubmitOrder` dine-in payload takes `open_table?: { table_id, party_size: 1–50 }` instead of `seating_id` for a FREE table; step 2 calls 02a's `openSeatingForSubmit`; a queued submit with `open_table` → 400; result adds `seating_id` (dine-in). (2) DN-G7 (rulings C-5, C-6): §8 "After karahi" lines are sent as a second, held round chained after the first; the hold stays per round (S6b); a failed second command leaves its lines in the cart, "not sent". (3) DN-G8: §8 reads `top-items` with `order_type=dine_in` (no query change). (4) DN-G4: §6.15 lines add `served_by_name`; §6.4 result adds `table_label` (dine-in). (5) §8 dine-in-only shell. No new event, error code or migration. |
```

---

## C. Text changes

### C1. §6.1 `SubmitOrder` payload + §3.2 step 2 — DN-G2

**Payload, add:** `open_table?: { table_id: string, party_size: int 1–50 }` (dine-in only).

**§3.2 step 2, append:**

> ⚠️ Changed by v1.0.__ (owner 2026-11-30 DINE, DN-G2): **first Send opens the table.** A `dine_in` payload carries **either** `{ table_id, seating_id }` (an open seating, as today) **or** `open_table` (a FREE table; the top-level `table_id` and `seating_id` are then absent) — both, or neither → `400 VALIDATION_FAILED` path `open_table`. **[R-17]** With `open_table`: (a) a queued submit (`queued`) → `400 VALIDATION_FAILED { path: 'open_table', message: 'not_queueable' }` (02a v1.1.14 §3.2; D1-42); (b) `openSeatingForSubmit(tx, { table_id, party_size, staff_id, device_id })` (02a §4.2, 1 statement, the same read as the seating read it replaces) → `seating_id`, drafts, or `409 TABLE_NOT_FREE` / `404 TABLE_NOT_FOUND`; (c) `requireLock` is **not** called (the lock is in the drafts); (d) the rest of the script runs with that `seating_id`; `follow_up` = false (first round). (e) `hold: true` with `open_table` → `409 BILL_NOT_OPEN { bill_id: null, state: 'none' }` as S6b-1 (there is no open bill yet). **[R-4]** Any later refusal (steps 3–8) appends nothing — the seating never exists.

**Step 10 (append order), add:** "02a's `openSeatingForSubmit` drafts (`TableOpened`, `TableLocked`) come first, in place of the lock drafts."

**Step 11 (result), add:** `seating_id: string | null` (dine-in: the seating the order joined, opened or existing; else `null`; additive; in the D32 stored response). **[R-5]**

**Statements:** unchanged (the seating read is replaced, not added).

**Errors, add:** `TABLE_NOT_FREE`, `TABLE_NOT_FOUND` (02a).

### C2. §3.12 Device command queue — DN-G2, DN-G7

Append:

> ⚠️ Changed by v1.0.__ (DN-G2): a `SubmitOrder` with `open_table` is **never queued**: offline, the Send button reads "Needs the hub to seat G3" and the cart stays as a device draft keyed by `table_id` (D1-42).
>
> ⚠️ Changed by v1.0.__ (DN-G7, ruling C-6): **chained held round.** A round sent with a dependent held round ("After karahi") is queued as **two entries linked by `depends_on: <first command_id>`** (device-side only; nothing new on the wire). The second is sent only after the first is **accepted** (2xx, its result's `seating_id` known). If the first is refused, the second is **not sent** and its lines go back to the cart marked "not sent" with the first's notice. If the second is refused, its lines go back to the cart marked **"not sent"** — never dropped, never sent un-held, never auto-retried as a plain round. A reload keeps the link (QO-1). **[R-7]**

### C3. §8 Client — Order screen (dine-in) — DN-G1, DN-G7, DN-G8, DN-G12

Add (each marked ⚠️ Changed by v1.0.__ (…)):

> - **DN-G1 Dine-in-only shell:** with a 05a profile whose only screen is `dine_in`, no tab bar; on Dine in, **Seat a table** (a free table by size) replaces New order; **Held** and **Waiting to send** (dine-in rows) replace Open orders; no takeaway / token / parking word on any dine-in path (QA D33).
> - **DN-G2 Seat a party:** tapping a free tile asks the party size; a party bigger than the table's seats shows a **warning only** on the seat sheet at the guest count ("6 guests · 4 seats · Use F5 instead", F5 = a free table of the same floor with enough seats) — no extra step, never a block at Send (owner answer 3 Dec Q-2). It then opens the order screen **without** a command; the draft is keyed by `table_id` ("not booked until you send"). The first Send carries `open_table`. "Seat now, order later" sends `OpenTable { table_id, party_size }`. Leaving with a cart → the leave guard (Keep it for G5 / Stay here / Throw it away); the table stays FREE. `TABLE_NOT_FREE` → "Owais just seated G3", the cart kept as held for G3 (Keep as held / Seat at another table). **[R-1]**
> - **Context slot:** "G5 · Table G5 · Ground · 6 guests · Bilal" in the bar; the cart head and the Send button name the table ("Send to G5") (D1-10). Back button off the floor.
> - **DN-G7 After karahi (rulings C-5, C-6):** a line's "After karahi" chip moves it to an **After karahi** group in the cart. Send then queues two linked entries (§3.12): (1) the round without them; (2) `SubmitOrder { hold: true, seating_id: <(1)'s seating_id>, lines: <after-karahi lines> }`. The table view shows (2) as its own round with the chip **"Held · after karahi"** and the button **"Send naan"** (`SendHeldOrder`, queued). If (2) is refused, its lines return to the cart marked **"not sent"** with the reason. A naan-only held round reads "Send naan"; any other held round keeps S6b-4's "Send to kitchen". The cart's "Food together" promise covers (1) only and says "naan when you send it". Paid fires a held round ("PAID", 05 S6b) — the tablet shows it as sent. **[R-8]**
> - **DN-G8 top items:** "Most ordered at dinner" and Quick add read `GET /queries/top-items?order_type=dine_in&minutes=60` (§6.18c, no change; **branch-wide for the pilot** — the per-floor filter is post-pilot, owner answer 3 Dec Q-3). Quick add lists this seating's own items first (from `seating-orders`, client), then the top items.
> - **DN-G12:** the order screen mounts 02a v1.1.14's hand-over rule: cart → held device draft, Send to the new holder only with `take-order-anywhere`, else Keep as held only.
> - **Rotation:** the order screen, the cart, the leave guard and the chained-send state live in the route and the device draft / queue, never in component state alone; rotation re-lays out, never re-mounts, never re-sends. **[R-11]**

### C4. §6.15 `seating-orders` — DN-G4

Append:

> ⚠️ Changed by v1.0.__ (DN-G4): each line carries **`served_by_name: string | null`** — the display name of the actor of the line's `ItemServed` (envelope actor; `null` for zone-served or not served). Read with the existing lines statement (join `staff`), **Statements: 3** (unchanged). Each order already carries `held` (S6b-3).

### C5. §6.4 `MarkServed` — DN-G4

Result, add (additive): **`table_label: string | null`** — the dine-in identifier (03b §3.1 rule, "T4 + T5") of the order's current seating, from `currentTableOf` (+1 statement for a dine-in order); `null` otherwise. The client toast reads "Served 3 to G2". Ready-to-serve source: always the Pass (`pass_ready`); no branch setting (owner ruling 3 Dec #9; the station-Done setting is post-pilot).

---

## D. §10 Tests (numbered after the version's last test; `DN-Bn` here)

1. DN-B1 `SubmitOrder { open_table }` online → seating opened + order placed in one batch; result `seating_id`.
2. DN-B2 Both `seating_id` and `open_table` → 400 path `open_table`; neither on dine-in → 400.
3. DN-B3 `open_table` with `X-Queued-At` → 400 `not_queueable`, nothing appended.
4. DN-B4 `open_table` + `hold: true` → `409 BILL_NOT_OPEN { state: 'none' }`, nothing appended.
5. DN-B5 `open_table` refused at step 8 (`STATION_PAUSED`) → nothing appended, table FREE.
6. DN-B6 Statement count of an `open_table` submit = an existing-seating submit.
7. DN-B7 (client) Send with After-karahi lines → two queue entries, the second `depends_on` the first; the second sent only after the first's 2xx, with the first's `seating_id`.
8. DN-B8 (client) First refused → second not sent; all lines back in the cart, "not sent".
9. DN-B9 (client) **Second refused** (e.g. `BILL_NOT_OPEN closed`, `ITEM_SOLD_OUT`) → karahi round shown sent; naan lines back in the cart marked **"not sent"**; nothing auto-resent. (ruling C-6 test)
10. DN-B10 (client) Offline: both queued in order; on reconnect the karahi round replays first; reload in between keeps the link.
11. DN-B11 (client) Held round chip "Held · after karahi", button "Send naan" → `SendHeldOrder`; queued offline.
12. DN-B12 (hub) Held naan round never on a KDS / the Pass until `HeldOrderSent` (fix lane D1-12 test reused) and fires "PAID" at Paid.
13. DN-B13 (client) "Food together" ignores the held round; after Send naan the promise updates.
14a. DN-B21 (client) Seat sheet: 6 guests on a 4-seat table → warning "6 guests · 4 seats · Use F5 instead"; Start order and Send still allowed (no block).
14. DN-B14 (client) Quick add: the seating's items first, then `top-items?order_type=dine_in`; a deal never appears.
15. DN-B15 `seating-orders` `served_by_name` = the server's name; zone-served → null; statements 3.
16. DN-B16 `MarkServed` result `table_label` for dine-in ("T5 + T6" after a merge), null for takeaway.
17. DN-B17 (client) "Served all 3 to G2" sends one `MarkServed` with the ready lines of that seating only.
18. DN-B18 (client) Dine-in-only profile: no tab bar, Seat a table, no takeaway string on any dine-in screen (string scan).
19. DN-B19 (client) Hand-over mid-cart → held draft, Keep as held only without `take-order-anywhere`.
20. DN-B20 (client) Rotation mid-cart and mid-chain → no re-mount, no second submit (same `command_id`s).
