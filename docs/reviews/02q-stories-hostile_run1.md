# 02q stories v0.1: hostile review, run 1

| | |
|---|---|
| Reviewed | `docs/stories/02q-stories.md` v0.1, `docs/stories/02q-g0.md`, against code at `ff9ca44b` |
| Date | 2026-12-28, fresh session, read-only |
| Result | 3 BLOCKER, 15 MAJOR, 7 MINOR. All answered in v0.2. No D-row reopened |
| Lead check | Evidence for F-01, 02, 05, 06 (zone), 07 (spec), 08, 11, 12, 15, 16, 19, 20 re-read in the code by the lead. The rest is the reviewer's reading, to be re-verified in the spec |

| ID | Sev. | Finding | Fixed in |
|---|---|---|---|
| F-01 | BLOCKER | 5 s Undo: no outcome when stock, Paid, day close or a restart lands inside it (`submit-order.ts` step 8 refuses the whole order) | R4-4, R4-7, outcome table |
| F-02 | BLOCKER | No legal actor or holder for a guest order (`orders.placed_by`, `seatings.holder_staff_id` NOT NULL; `openSeatingForSubmit` always drafts `TableLocked`) | R11-1, R11-2; spec: guest actor, unclaimed holder, claim command |
| F-03 | BLOCKER | A new guest on a "To clean" table joined the old party's visit and saw its bill | R1-6, R9-6 |
| F-04 | MAJOR | Popup total cannot equal the bill total (tax by mode, whole-bill rounding, second round) | R4-9, QR-4 done-when |
| F-05 | MAJOR | Kg item: the kitchen gets no wanted weight; payment blocked `weight_pending` (`close-split.ts:434`) | R2-5; owner S-1 |
| F-06 | MAJOR | Status: zone items served at submit, estimated served, auto done, printer-only stations | R5-1 |
| F-07 | MAJOR | `open_table.party_size` is required | R1-3; spec change to 02a / 02b |
| F-08 | MAJOR | Guest and order taker open the same free table: `TABLE_NOT_FREE` | R11-3 |
| F-09 | MAJOR | A cart on a free table lands on a party moved there | R3-5, R3-8 |
| F-10 | MAJOR | Merge and split unspecified | R3-4 |
| F-11 | MAJOR | A staff order after Paid clears `bill_closed`; two bills in one visit | R4-10, R9-2, R9-6 |
| F-12 | MAJOR | `call_waiter`: fixed chips, one per seating, needs a seating, no Done | R8-3, R8-4; spec: new alert kind |
| F-13 | MAJOR | `RequestBill` cannot carry a payment mode; "Cash or Card" was fixed policy | R9-3 |
| F-14 | MAJOR | The guest port (HPA M97 – M99) allows two GET routes and is too small | R13-5; HPA version first |
| F-15 | MAJOR | An Urdu note prints "NOTE IN URDU - SEE SCREEN" on a station with no screen | R2-7 |
| F-16 | MAJOR | Companions: only a cloud migration exists | R7-4 note |
| F-17 | MAJOR | The paid receipt carries staff names and buyer tax ID | R9-5; owner S-2 |
| F-18 | MAJOR | Live cart durability and load undecided | R13-6 |
| F-19 – F-25 | MINOR | Popup words, void reason, 40 lines, per-name sums, QR off, day close, untestable lines | R4 example, R11-4, R3-9, R9-4, R12-2, R12-6, done-when lines |

**Not taken:** dropping "abhi chun rahi hai" (R4-2 kept, never blocks), and moving owner-chosen items out of phase 1 (they are built second, still phase 1).

**Decided by the lead, not asked:** popup shows each differing total; the bill is visible to anyone on the table's visit until Paid, never to a phone that joins later; guest Wi-Fi has slow, limited internet.

**Not verified:** phone, router and access-point behaviour; video load; write latency on the mini PC; a new round after one share of a split bill is paid; legal status of a digital receipt.
