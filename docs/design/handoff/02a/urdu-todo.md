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
| `call.chip.water` | Water |  |
| `call.chip.clear` | Clear the table |  |
| `call.chip.come` | Come to the table |  |
| `call.chip.other` | Other |  |
| `tables.reason.note` | Note (optional) |  |
| `tables.toast.cleaned` | Clean {table} |  |
| `tables.err.TABLE_NEEDS_CLEANING` | This table must be cleaned first |  |
| `tables.err.TABLE_NOT_OPEN` | This table is free — nothing to do here |  |
| `tables.err.TABLE_HANDOVER_PENDING` | A handover is already waiting for an answer |  |
| `tables.err.TABLE_HANDOVER_STALE` | Bill paid, waiting for cleaning |  |
| `tables.err.HANDOVER_TARGET_INVALID` | This person cannot take the table |  |
| `tables.err.HANDOVER_TARGET_UNAVAILABLE` | This person is not working now |  |
| `tables.err.TABLE_NOT_FREE` | That table is not free any more |  |
| `tables.err.TABLE_MERGED` | Joined tables move together — split them first |  |
| `tables.err.MERGE_BLOCKED_BY_VOID` | A void is waiting on this table |  |
| `tables.err.SPLIT_INVALID` | Pick at least one order, and leave one behind |  |
| `tables.err.TABLE_NO_ORDERS` | No orders on this table yet |  |
| `tables.err.TABLE_HAS_OPEN_ORDERS` | The bill must be paid first |  |
| `tables.err.TABLE_NOT_FOUND` | This table is not in the setup any more |  |
| `tables.err.TABLE_ALREADY_LOCKED` | Someone is taking an order here |  |
| `tables.err.TABLE_LOCK_NOT_HELD` | You no longer hold this table |  |
| `tables.err.PERMISSION_DENIED` | You do not have permission for this |  |
| `tables.err.VALIDATION_FAILED` | Something in this request was not accepted |  |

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
