# 02a — Urdu still to translate

Keys in `apps/client/src/i18n/en.ts` added for 02a by the client task W0.3 (handoff `CHANGES.md` §4 + §6, the toast frame, the §9 error toasts and the Q-18 reason tokens) with no entry in `ur.ts`. They show in English on an Urdu page until translated (01a S49 fallback). W0.3 filled `ur.ts` from the Urdu frames (`TableMapUrdu`, `TilesUrdu`, `TableSheetUrdu`). `apps/client/src/i18n/i18n.test.ts` checks that every 02a key is either in `ur.ts` or listed here. A lane that appends a 02a key without Urdu lists it here too.

Needs native review as well: the 02a entries of `ur.ts` that are not on a frame (below the table).

42 keys. ⚠️ QA21-23 (02a v1.1.29 DN-88): the dine screens' keys left this list with draft Urdu in `ur.ts` (native review pending); `i18n/dine-urdu.test.ts` fails on a dine-screen key with no Urdu.

| Key | English | Note |
|---|---|---|
| `handover.title` | Hand {table} to… |  |
| `handover.sub` | They must accept. Working people first. |  |
| `handover.assigned_here` | Assigned here |  |
| `handover.working` | Working |  |
| `handover.not_signed_in` | Not signed in |  |
| `handover.has_tables` | Has {n} tables |  |
| `handover.send` | Send request |  |
| `handover.waiting_late` | Waiting for {name} — {n} min · ask her in person |  |
| `forcemove.title` | Give {table} to {name} now? |  |
| `forcemove.sub` | {name} is not asked. This is logged. |  |
| `forcemove.give` | Give table |  |
| `forcemove.me` | Me |  |
| `move.title` | Move {table} to… |  |
| `move.sub` | Orders, holder and lock go with the party. |  |
| `move.to` | Move to {table} |  |
| `join.title` | Join to {table} |  |
| `join.free` | Free tables |  |
| `join.parties` | Other parties |  |
| `join.summary_absorb` | {table}'s party ({n} order) joins {into}. One bill. |  |
| `tables.toast.cleaned` | Clean {table} |  |

## In `ur.ts` but not on a frame (needs native review)

- `lock.released_by`
- `lock.released_ttl`
- `lock.holder_changed`
- `lock.other_device`
- `lock.keep_draft`
- `lock.holder_changed_can_send`
- `alert.table_handover.card`
- `alert.table_handover.lock`
- `alert.call_waiter.card`
- `alert.call_waiter.lock`
- `tables.reason.went_home`
- `tables.reason.tablet_dead`
- `tables.reason.left_table`
- `tables.reason.shift_ended`
- `tables.reason.rebalance`
- `tables.reason.ac`
- `tables.reason.bigger_table`
- `tables.reason.guest_asked`
- `tables.reason.other`

<!-- lane B (21b): keys added to en.ts without an Urdu text yet -->
- `tables.ny.by_ago`
- `tables.ny.ago`
- `tables.ny.call`
- `tables.flag.late_unknown`
- `tables.empty_sub`
- `tables.loading`
