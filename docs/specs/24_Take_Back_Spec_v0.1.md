# 24 Take back a wrong hand-over

| | |
|---|---|
| Module | 24: step B2 of "Order changes" |
| Version | **v0.1, in review** (2027-01-02) |
| Tier | T2 |
| Extends | 02b v1.0.77 (§3.7 serving, §6.4), 03a v1.2.30 (§3.3 exit, §3.4), 03b v1.0.55 (§3.5 hand-over, KR4-10), 02a (food state of a table), 01d (requests), 23 v0.2 |
| Examples | invented |

## 0. What for

The Pass gives a Karahi of T7 to the waiter of T9, or a waiter taps "Served" on the wrong order. Today the app cannot go back. Now: **as long as the bill is open, without a time limit**, the dish goes back to the Pass as ready, with its real standing time, and the log says who did it. Who may, and whether somebody must say OK, are settings (23 §0). Fixed in code: no stock twice, no bill touched, everything in the log.

"Given out" below means both: handed over at the Pass, and marked served.

## 1. Rules

- **T-1 What can be taken back.** Every dish given out of an order whose bill is open: not paid, not cancelled, its day not closed. A check bill that is printed and a part payment leave the bill open. No time limit.
- **T-2 Whole rows.** A row goes back as a whole, as it was given; the options cooked elsewhere go with their dish. Several rows at once: the sheet ticks the one that was tapped and offers what was given out together with it.
- **T-3 Where it goes.**
  - It was done → back on the Pass as ready. It stands **since its Done**, not since the take-back: orange at once if its limit (`late.stands_min`) is over.
  - It was given out while still cooking (never marked done) → back on its station as cooking, with its old Start. Nothing is started twice; the cook taps Done. If the order left the kitchen's memory long ago (T-9), it is ready instead, standing since it was given out.
  - Nothing is cooked for it (a cola) → not given yet, on the order and, where such dishes stand there, on the Pass.
- **T-4 The hand-over is gone.** The dish counts as not handed over and can be handed over again, to anyone. The receiver's card "Served?" closes when nothing of that hand-over is left. No buzz and no sound: a person at the Pass reads "Taken back 8:14, Ali" on the row until it is given out again. The automatic "served after … minutes" starts again with the next hand-over, never from the old one.
- **T-5 The table follows.** When no food of the table is served any more, it is "ordered" again, not "eating". The waiter's sheet and the order list show the dish as ready.
- **T-6 No money, no stock, no paper.** Price, bill, discounts, khata, stock, food cost stay as they are. Flour that was counted when the dish was given out is not counted again at the next time. No slip is printed. An approval for an unpaid hand-over stays valid for its amount.
- **T-7 Not possible,** with its reason and the way out in one sentence: bill paid ("The bill is paid. Use Return."), cancelled or refunded dish, a dish already sent back or remade, a dish out with a rider ("Use the trip"), a dish from a counter stock with its own undo (zone), day closed.
- **T-8 Settings,** keys of 23, restaurant and branch:

| Key | In words | Choices | **Default** |
|---|---|---|---|
| `handover.back_who` | Who may take back | everybody who can hand over · only these roles | **everybody who can hand over** |
| `handover.back_ok` | Needs an OK | no · yes | **no** |
| `handover.back_ok_roles` | Who gives the OK | roles | **everybody who holds "Approve cancellations"** |

  "Can hand over" = may run the Pass or mark this order served, for this order (the same tables and orders as today). A chosen role also needs that. An archived role falls out; none left = the default. A personal "Never allow" always blocks.
- **T-9 Long ago.** An order leaves the kitchen's memory 30 minutes after its last dish was served. Taking back brings the order in again, with the rows taken back and no others. It is planned nowhere, takes no place at a station and raises no alert "Running late".
- **T-10 The OK,** when the setting says yes: as 21 R-23a. Who may give it confirms directly; on another person's tablet with their PIN; else a request "Take back 1 Karahi, T7" to those who may. Until the yes nothing changes. One request for each order. It ends by itself when the bill is paid, the order is cancelled, or nothing of it is given out any more.
- **T-11 Log.** "Taken back: 1 Karahi, T7, given out 8:02 to Bilal, back 8:14 by Ali", with who said OK. In the order's history and the activity log, with its own filter word.
- **T-12 Offline.** It needs the hub; without it the button is grey with "No connection". A "Served" typed offline **before** the take-back and sent after it does not serve the dish again; typed after it, it does.

## 2. Screens

- **Pass:** a button "Given out" in the head, with no number. It opens a sheet: open bills, newest first, the last hour on top, "Show older" below; search by table, token or car. Each row: dish, table, time, to whom, **Take back**.
- **Waiter:** a served or handed-over dish in the table sheet and in the order of a token or a car has "Take back" among its actions.
- **The sheet** (the same everywhere): the rows with ticks, one line "Goes back to the Pass as ready. It stands since 7:58 (16 min)." or "Goes back to the kitchen: it was not marked done.", two buttons **Take back** and **Not now**. No reason is asked. With an OK: "Needs an OK", PIN or request.
- **The row at the Pass:** the plate with its minutes as KR4-10, below the name "Taken back 8:14, Ali".
- **Owner, page "Rules", card "Giving out":** the three settings.

| English | Urdu (to confirm) |
|---|---|
| Given out | دے دیا گیا |
| Take back | واپس لیں |
| Goes back to the Pass as ready. It stands since {time} ({n} min). | پاس پر تیار واپس جائے گا۔ {time} سے رکھا ہے ({n} منٹ)۔ |
| Goes back to the kitchen: it was not marked done. | کچن میں واپس جائے گا: اسے تیار نہیں کہا گیا تھا۔ |
| Taken back {time}, {name} | {time} واپس لیا، {name} |
| The bill is paid. Use Return. | بل ادا ہو چکا ہے۔ واپسی استعمال کریں۔ |
| Giving out | کھانا دینا |
| Who may take back | کون واپس لے سکتا ہے |
| Everybody who can hand over | جو بھی کھانا دے سکتا ہے |

## 3. Mechanism

- **Command `TakeBack`** `{ lines: [{ order_id, order_item_ids }], pin? }`, at most 20 orders, not queueable, staff session. The right is checked in the handler (T-8), then the setting. Answer `{ taken_back, skipped, request_id | null }`; a dish nobody has given out (any more) is skipped, so two people tapping at once make one take-back.
- **Event `ItemsTakenBack` v1,** one per order, on the order's stream: `{ lines: [{ order_item_id, was: 'handed' | 'served', to: 'done' | 'cooking', done_at, handover_id | null }], food_served_left, ok_alert_id | null, reentry | null }`. `food_served_left` = some food of the order is still served. `reentry` = the order's header (02b E-4 form) and the rows' `ItemAdded` copies, only when the engine holds the order or a row no more. The fold reads nothing else, so a replay gives the same state.
- **Folds.** Orders: `served_at`, `served_source`, `served_by`, later `served_as` (21) are emptied; new `taken_back_at`, `taken_back_by` stay after the next serving (21 R-4 asks by them). Pass: the rows' `handover_lines` and old Ready memberships go, `open_lines` follows; a card with nothing open closes `obsolete`. Tables: `served_any` = `food_served_left`. Tickets: a row back to cooking is not done. Engine: §4.
- **Hub migration** (next free): the two columns. Snapshot: the three keys through 23's `order_rules`. Cloud: no migration.
- **Errors:** existing `ITEM_WRONG_STAGE` with `stage`: `cancelled`, `refunded`, `returned`, `on_trip`, `zone_served`; existing codes for a paid bill and a closed day as the other commands of 02b; `PERMISSION_DENIED`. No new code.

## 4. Engine (03a)

- New fold `ItemsTakenBack`, state version + 1. A row at `served` with `to: 'done'` → `done`, `done_at` from the event; `to: 'cooking'` → `cooking`, `started_at` = its Start, else its fire time (as `ItemDoneUndone`), so neither the next Start nor the next serving consumes its stock again. `to: 'done'` also sets a missing `started_at`, for the same reason. A row at `done` (`was: 'handed'`) is unchanged.
- The order's `last_served_at` becomes empty, its clock is now (as every fold). **The step that removes exited orders must leave this order alone,** as it does for `OrderLinesAdded`.
- `reentry`: the order and the rows are made again at their stage, with no place booked, no draws, no group to wait for. An order that is there already only gets its rows.
- No new plan for anything else: a ready dish takes no place. A dish back to cooking counts at its station as after "Undo Done" today.
- No late alert and no "Running late" for an order whose open rows are only taken-back ready ones.

## 5. Hard cases

| Case | What happens |
|---|---|
| Given out by the Pass, then marked served by the waiter, then taken back | both steps go back at once |
| Half the order is taken back, the rest eaten | the table stays "eating" |
| The dish is taken back and then cancelled | as any ready dish that is cancelled: 04 asks what happens with it |
| The table was cleaned meanwhile, the bill is open | the dish stands at the Pass with the sign of a cleared table; handing it over finishes it |
| The table moved or was joined | the order's table now counts |
| Takeaway with an approval "hand over unpaid" | the approval stays; the counter's list shows the token again |
| Day not closed and the dish is from before midnight | open bill → allowed |
| The bill is paid between tap and yes | refused with the way out |
| A guest's phone (QR) shows "served" | it shows "ready" again |
| Ready food from the box (22) | goes back to the Pass, not to the box; "Cancelled but still good" stays 22's |
| Hub restarts right after | the same state from the events |

## 6. Rows for other specs

02b (§3.7, §6.4 queued serving, columns), 03a (fold, exit), 03b (Pass button, row, hand-over), 00 HPA (`HANDLER_CHECKED_COMMANDS` gains `TakeBack`), 02a (`served_any`), 01d (request kind), 03c (ticket rows), 01a / 23 (three keys, card), 21 R-4 (reads `taken_back_at`). Foundation: none.

## 7. Tests

Property first: give out and take back in any order and number, with restarts between → stock, food cost, bill and the events' replay the same as without it, and every dish given out exactly once at the end. Then each row of §1 and §5; one second and five hours after the serving, in and out of the engine; the automatic serving does not fire again; a queued "Served" from before and after; two at once; each setting at restaurant and branch; a role without the right to hand over; never-cooked, still-cooking, weighed and deal dishes. Nothing used: golden day unchanged. Browser: Pass and waiter, English and Urdu, 1280, 1920, upright and 390.

## 8. Not built

After the bill is paid (the owner's word: the normal return). A dish given to the wrong guest and eaten there: 21 "Move a dish". Taking back half a row.
