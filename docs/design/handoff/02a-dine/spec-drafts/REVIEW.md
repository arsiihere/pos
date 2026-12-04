# Hostile review — 02a-dine spec drafts (3 Dec 2026)

Reviewed: `02a-v1.1.14-draft.md`, `02b-draft.md`, `03b-draft.md` (+ 03c companion row), `desk-lead-drafts.md`.
Against: 02a v1.1.12, 02b v1.0.40, 03b v1.0.22, 05 v1.0.58 (§6.3), the dine-in QA lead rulings (`docs/reviews/02-dinein-qa1.md`), R7-4 (`docs/reviews/05-desk-qa7.md`), owner rulings 3 Dec (`../DELTA.md` §5a).
Lens: wrong table · double / ghost seating · served to the wrong table · paid twice · offline · rotation · conflicts with rulings.

The reviewer read the specs fresh, not the hand-off's conclusions. Each finding is fixed in the drafts unless it says **OPEN** (owner question at the end). Markers **[R-n]** in the drafts point here.

**Result: 18 findings — 16 fixed in the drafts or GAPS, 2 left open as owner questions (R-9 → Q-1, R-18b → Q-3); 4 owner questions in all.**

| # | Sev | Lens | Finding | Fix (where) |
|---|---|---|---|---|
| R-1 | MAJOR | double seating | Two takers Send `open_table` on one FREE table at the same second. The first draft proposed `TABLE_NOT_FREE { seated_by_name }` — a new `details` key on an existing code (CLAUDE.md: never change error codes without asking). | Keep `TABLE_NOT_FREE { table_id }` unchanged; the client names the holder from the next `table-map`; the loser's cart is kept as held for that table. 02a C4, 02b C3, tests DN-T3, DN-B1. |
| R-2 | BLOCKER | ghost seating / offline | `open_table` on a **queued** submit would take a free lock on replay (violates 02a P-1b: a queued submit never takes a free lock) and opens a table offline (violates D1-42: opening a new table offline stays blocked). | `open_table` is online only: a queued one → `400 VALIDATION_FAILED { path: 'open_table', message: 'not_queueable' }`; the client never queues it ("Needs the hub to seat G3"). 02a C4, 02b C1/C2, DN-T4, DN-B3. |
| R-3 | MAJOR | ghost seating | A submit with `open_table` refused after the seating drafts (sold out, paused station) must not leave a seating. | Stated: the seating drafts are appended in the same batch, before `OrderPlaced`; any refusal appends nothing; COMMIT failure test. 02a C4, DN-T2, DN-T7, DN-B5. |
| R-4 | MAJOR | wrong table / held | `open_table` + `hold: true` would make a first round held — S6b-1 says a hold needs an open bill. | Refused `409 BILL_NOT_OPEN { state: 'none' }` as S6b-1; nothing appended. 02b C1 (e), DN-B4. |
| R-5 | MAJOR | wrong table | The chained naan round needs the seating the first round joined; the client had no hub-given `seating_id` after an `open_table` Send, so it could guess from a stale tile. | `SubmitOrder` result adds `seating_id` (dine-in, additive, in the D32 stored response); the second command uses only that value. 02a C4, 02b C1 step 11, DN-B7. |
| R-6 | MAJOR | served to wrong table | `ready_lines` on the tile counted Ready cards with lines still waiting (QA D1-13) — "Ready · 3" would send a waiter for food not all done. | `ready_lines` uses the fix lane's Pass rule (Ready only when every fired line is done); stated as a dependency. 02a C7. |
| R-7 | BLOCKER | paid twice / lost order | The two-command naan chain: if the first round is refused, the second must not go out alone (a held naan round with no karahi); if the second is refused, the naan must not vanish or be resent un-held. | Device-side `depends_on` link in the queue: second sent only after the first's 2xx; first refused → second not sent, lines back in the cart; second refused → lines back as **"not sent"**, never auto-resent. Survives reload. 02b C2, DN-B7 – DN-B10 (ruling C-6 test = DN-B9). |
| R-8 | MINOR | wording / ruling C-5 | S6b-4 labels every held round "Send to kitchen"; ruling C-5 wants "Send naan" for the naan. Two buttons for one command could confuse. | "Send naan" only for a naan-only held round created by "After karahi"; any other held round keeps "Send to kitchen". Chip "Held · after karahi" (C-5). 02b C3. |
| R-9 | MINOR | conflict | Ruling C-1 keeps the ask after a **new round**, but 02a §3.11 still clears `bill_requested_at` when a merge brings a live order. Inconsistent desk behaviour (merge drops the table out of the queue, a round doesn't). | **OPEN → Q-1.** The draft keeps §3.11 unchanged (not covered by the ruling) and pins it with test DN-T16. |
| R-10 | MAJOR | wrong table | The 03b party-label draft changed `currentTableOf`'s return — a **02a** export — inside an 03b row (module boundary; R26 needs the owning spec to bump). It also assumed a closed seating's tables are still readable. | Moved to the 02a draft §C4b with test DN-T33; "verify on apply" against v1.1.13; Q-4 if the last tables are not kept. |
| R-11 | MAJOR | rotation | None of the drafts said rotation must not re-send: a re-mount mid-chain or mid-Send could fire a second `SubmitOrder` with a new `command_id`. | Stated in 02a §8 and 02b §8: state lives in the route and the device draft / queue; rotation never re-mounts or re-sends; tests DN-T30, DN-B20 (same `command_id`s). |
| R-12 | MAJOR | module boundary | `ready_lines` had 02a read 03b's `pass_ready_lines` directly, with its own statement. 02a reads other modules' data through registrations (T-4 `registerTileMarks`). | 03b registers a tile-mark reader (03b draft §D, 1 statement); 02a's budget rule stays "3 + 1, + 1 per registered reader". 02a C7, DN-T12, DN-K8. |
| R-13 | MINOR | R7-4 | Rewritten test 31 asserted "no print job, no `CheckBillPrinted`" — those are 05's, not visible in 02a's unit suite. | 02a test 31 asserts only that `RequestBill`'s batch holds `BillRequested`; the no-print half is the desk lane's 05 test. 02a §D. |
| R-14 | MAJOR | conflict D1-8 | The 02a draft had no text for DN-G13's client half: Cancel / Clean still offered on someone else's table (QA D4, D1-8). | §8 bullet: holder only (or `force-release-table-lock`), greyed with the reason; clean-with-food uses v1.1.13's manager request (placeholder). DN-T31. |
| R-15 | MAJOR | R7-4 | No 02a client text said the Bill slot must not print or re-ask; the old as-built "Print again" path could survive. | §8 bullet DN-G19: Bill slot asks only, then sends nothing; Print check bill → 05 `PrintCheckBill`. DN-T32; desk draft D3 confirms the 05 side. |
| R-16 | MAJOR | conflict C-3 / 05 D-16 | Kiosk "Floor now" listed approvals "the person can answer" — approvals (void, comp, clean with food) are answered on the manager's **own device**, never a shared kiosk. | Kiosk shows approvals as information only, no Approve button. 02a §8, DN-T29. |
| R-17 | MINOR | wrong table | 02b payload: with `open_table`, the top-level `table_id` could disagree with `open_table.table_id`. | Top-level `table_id` / `seating_id` must be absent with `open_table`; else 400. 02b C1, DN-B2. |
| R-18 | MINOR | spec fact | GAPS DN-G8 said `top-items` is takeaway-only. 02b §6.18c already accepts `order_type: 'dine_in'`. | GAPS DN-G8 corrected to DONE in spec; 02b draft reads it as is. **R-18b OPEN → Q-3**: a per-floor filter ("Most ordered at dinner · Ground") is not in §6.18c. |

## Checks that passed (no finding)

- **Wrong table on a move between the two naan commands:** the second uses `seating_id`, which follows `TableMoved`; a hand-over in between → 403 → "not sent" (DN-B9).
- **Served to the wrong table:** "Served all n to G2" sends only that seating's ready lines (DN-B17); the phone serves exactly the alert's lines (desk draft D4); the party label covers a re-seated table (03b draft).
- **Paid twice:** nothing in these drafts takes money on the tablet. A round during a desk payment joins the same bill or is refused `BILL_NOT_OPEN` (05 S6b-5 / S6b-6, restated in desk draft D2); "+ new items" tells the cashier the total changed.
- **R7-4:** no draft prints on `RequestBill`; the only print is `PrintCheckBill`.
- **D1-2 / D1-5 / D1-13 / D1-42:** every place that needs the fix lane's text says "depends on v1.1.13 §x" with a placeholder; none guesses it.
- **D1-12:** held naan rounds never reach a KDS or the Pass before Send (S6b, fix lane) — DN-B12.

## Owner answers (3 Dec, binding) — applied

| Q | Answer | Applied in |
|---|---|---|
| Q-1 | A merge keeps the ask; only Paid or every order cancelled ends it (no cancel-ask command in the pilot — owner 3 Dec); ~~a reopened bill brings it back~~ (declined by the desk lead 3 Dec, D6: post-pilot, 05 T-3 stays); both asked → the earliest time. | 02a draft §3.1, §3.11, DN-T16 (R-9 closed). DN-T17 – DN-T17c. |
| Q-2 | Warning only on the seat sheet at the guest count, no extra step, no block at Send. | 02b draft §8 DN-G2, DN-B21; SeatParty frame text. |
| Q-3 | top-items branch-wide for the pilot; floor filter post-pilot, no 02b change. | 02b draft §8; GAPS DN-G8b post-pilot (R-18b closed). |
| Q-4 | `seatings.last_table_names` only if v1.1.13 doesn't already give a closed seating's last tables. | 02a draft §C4b "decide at apply time". |

## Open questions for the owner (as asked)

| Q | Question | Default in the drafts |
|---|---|---|
| Q-1 | A merged-in party brings orders to a BILL_REQUESTED table: should the merge also **keep** the ask, like a new round (C-1)? (R-9) | Unchanged: the merge clears it (§3.11). |
| Q-2 | Does the first `open_table` Send also need the "Seat now" guest-count step when the party is bigger than the table's seats, or is a warning enough? | Warning only ("Use F5 instead"), the Send is allowed. |
| Q-3 | "Most ordered at dinner · Ground": add `floor_id` to `top-items` (02b §6.18c, +1 join), or keep it branch-wide? (R-18b) | Branch-wide, no query change; the label reads "Most ordered at dinner". |
| Q-4 | If v1.1.13 does not keep a closed seating's last tables readable, may 02a add `seatings.last_table_names` (a migration) for the party label? (R-10) | Verify on apply; no migration drafted. |
