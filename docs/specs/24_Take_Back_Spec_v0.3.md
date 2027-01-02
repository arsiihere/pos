# 24 Take back a wrong hand-over

| | |
|---|---|
| Module | 24: step B2 of "Order changes" |
| Version | **v0.3 READY** (2027-01-02): take back works on paid bills too, the owner's answer to T-1a; v0.2 took the 20 findings of the hostile review |
| Tier | T2 |
| Extends | 02b v1.0.77 (§3.7 serving, §6.4), 03a v1.2.30 (§3.3 exit, §3.4), 03b v1.0.55 (§3.5 hand-over, KR4-10), 02a (food state of a table), 01d (requests), 23 v0.2 |
| Examples | invented |

## 0. What for

The Pass gives a Karahi of T7 to the waiter of T9, or a waiter taps "Served" on the wrong order. Today the app cannot go back. Now: **open bill or paid bill, until the day is closed, without another time limit**, the dish goes back to the Pass as ready, with its real standing time, and the log says who did it. Who may, and whether somebody must say OK, are settings (23 §0). Fixed in code: no stock twice, no bill touched, everything in the log.

"Given out" below means both: handed over at the Pass, and marked served.

## 1. Rules

- **T-1 What can be taken back.** Every dish given out of an order that is not cancelled and whose day is not closed for it (`cancelled_at` and `day_closed_at` are empty). Whether the bill is open, partly paid or paid makes no difference. No time limit inside that.
- **T-1a Paid bills (owner, 2027-01-02).** Taking back is only about where the food is. The dish goes back to the Pass as ready; bill, payment, invoice, the drawer's expected cash and stock do not change. Fixed, no setting: **no money goes out through a take-back**; the event has no amount and no billing fold reads it. Money back is only the normal return (05), with its own OK and log. The owner's earlier "after the bill is paid the normal return is used" is about giving money back. Setting `handover.back_paid` (T-8) can switch it off for paid bills (`billed_at` is set; a part-paid split bill is still open).
- **T-1b After it, everything normal works,** also on a paid bill: the dish is handed over and served as any ready dish; the normal return takes it although it was never served (again). A return of the whole row closes it at the Pass and in the kitchen, as today (`refundCancelDrafts`). A row closed that way is **refunded, not given out**: it is not in "Given out" and cannot be taken back, also after a restart.
- **T-2 Whole rows.** A row = the pieces of one cart line that were given out in the same step ("3 Naan" are three pieces; two given first and one later are two rows). It goes back as a whole; the options cooked elsewhere go with their dish. Several rows of one order at once: the sheet ticks the one that was tapped and offers what was given out together with it.
- **T-3 Where it goes.**
  - It was done → back on the Pass as ready. It stands **since its Done**, not since the take-back: orange at once if its limit (`late.stands_min`) is over.
  - It was given out while still cooking (never marked done) → back on its station as cooking, with its old Start. Nothing is started twice; it is not marked done by the clock either (as after Undo Done); the cook taps Done. "n min late" counts as after Undo Done. If the order left the kitchen's memory long ago (T-9), it is ready instead, standing since it was given out.
  - Nothing is cooked for it (a cola) → not given yet, on the order and, where such dishes stand there, on the Pass.
- **T-4 The hand-over is gone.** The dish counts as not handed over and can be handed over again, to anyone. The receiver's card "Served?" closes when nothing of that hand-over is left. No buzz and no sound: a person at the Pass reads "Taken back 8:14, Ali" on the row until it is given out again. The automatic "served after … minutes" starts again with the next hand-over, never from the old one.
- **T-5 The table follows.** An order with no live, not sent-back food row that is served counts as not served; the table's colour then goes by 02a's rule, as after a new round. The waiter's sheet and the order list show the dish as ready.
- **T-6 No money, no stock, no paper.** Price, bill, discounts, khata and food cost stay as they are; ingredients do not depend on serving. Ready-made stock that was consumed when the dish was given out is not consumed again. No slip is printed. An approval for an unpaid hand-over stays valid for its amount.
- **T-6a No free way off the bill.** Being served is what keeps a dish from being removed without approval today. So a row that was **ever** taken back, and a station row the engine does not hold, can only go off the bill by 04's cancel with its approval; `RemoveItems` refuses them. Else: cola drunk, taken back, removed, cash in the pocket.
- **T-7 Not possible,** with its reason in one sentence: the day is closed ("The day is closed."), the bill is paid and the setting says no ("The bill is paid. Taking back is switched off for paid bills."), a cancelled or wholly refunded dish, a dish already sent back or remade, a delivery that has left ("It has left with the rider."; a delivery dish, paid or not, only while its delivery is `waiting`), a dish from a counter stock with its own undo (zone). No sentence promises the normal return as a way to get the dish back: it gives money back.
- **T-8 Settings,** keys of 23, restaurant and branch:

| Key | In words | Choices | **Default** |
|---|---|---|---|
| `handover.back_who` | Who may take back | everybody who can hand over · only these roles | **everybody who can hand over** |
| `handover.back_ok` | Needs an OK | no · yes | **no** |
| `handover.back_paid` | Take back on paid bills | yes · no | **yes** |

  "Can hand over" = may run the Pass or mark this order served, for this order (the same tables and orders as today). A chosen role also needs that. An archived role falls out; none left = the default. A personal "Never allow" always blocks. The OK is given by everybody who holds "Approve cancellations" (`approve-void`), as with a cancellation; choosing roles for it can come with 21's list of roles.
- **T-9 Long ago.** An order leaves the kitchen's memory 30 minutes after its last dish was served. Taking back brings the order in again, with the rows taken back and no others. It is planned nowhere, takes no place at a station and raises no alert "Running late". If the Pass point of the dish was archived meanwhile, it goes to the point the routing picks now.
- **T-10 The OK,** when the setting says yes: as 21 R-23a. Who may give it and is signed in confirms directly; on a device that is not listed with **their own** PIN. Nobody types a PIN on a tablet where another person is signed in (05a D-2); everybody else sends a request "Take back 1 Karahi, T7" to those who may. Until the yes nothing changes. One request for each order. It holds up neither the day close nor a rider (ruling 2027-01-02): no money hangs on it. It ends by itself when the day is closed, the delivery has left with the rider, the bill is paid and `handover.back_paid` is no, the order is cancelled, or nothing of it is given out any more. The request keeps when each row was given out: a row that was taken back and given out again meanwhile is skipped at the yes.
- **T-11 Log.** "Taken back: 1 Karahi, T7, given out 8:02 to Bilal, back 8:14 by Ali", with who said OK. In the activity log, its filter and its CSV (there is no other screen with an order's history; ruling 2027-01-02). Pieces of one dish stand as one entry with their number; an option goes with its dish and is not named.
- **T-12 Offline.** It needs the hub; without it the button is grey with "No connection". A "Served" typed offline **before** the take-back and sent after it does not serve the dish again; typed after it, it does. Compared is the time the tablet noted, **before** the hub lifts it to the start of the session; `served_at` keeps today's limits.

## 2. Screens

- **Pass:** a button "Given out" in the head, with no number. It opens a sheet: dishes given out that can be taken back, on open and on paid bills (a paid one says "paid"), newest first, the last hour on top, "Show older" below. Each row: dish, table, time, to whom, **Take back**.
- **Waiter:** a served or handed-over dish in the table sheet and in the order of a token or a car has "Take back" among its actions.
- **The sheet** (the same everywhere): the rows with ticks, one line "Goes back to the Pass as ready. It stands since 7:58 (16 min)." or "Goes back to the kitchen: it was not marked done.", two buttons **Take back** and **Not now**. No reason is asked. With an OK: who holds the right sees "Needs an OK" and, where needed, the field for their own PIN; everybody else reads "Needs an OK. You ask for it." (this replaces the words "Somebody types a PIN here" of picture 27, ruling 2027-01-02).
- **The row at the Pass:** the plate with its minutes as KR4-10, below the name "Taken back 8:14, Ali".
- **Owner, page "Rules", card "Giving out":** the three settings.

| English | Urdu (to confirm) |
|---|---|
| Given out | دے دیا گیا |
| Take back | واپس لیں |
| Goes back to the Pass as ready. It stands since {time} ({n} min). | پاس پر تیار واپس جائے گا۔ {time} سے رکھا ہے ({n} منٹ)۔ |
| Goes back to the kitchen: it was not marked done. | کچن میں واپس جائے گا: اسے تیار نہیں کہا گیا تھا۔ |
| Taken back {time}, {name} | {time} واپس لیا، {name} |
| The bill is paid. Taking back is switched off for paid bills. | بل ادا ہو چکا ہے۔ ادا شدہ بل پر واپس لینا بند ہے۔ |
| The day is closed. | دن بند ہو چکا ہے۔ |
| paid | ادا شدہ |
| Take back on paid bills? | ادا شدہ بل پر بھی واپس لے سکتے ہیں؟ |
| It has left with the rider. | یہ رائیڈر کے ساتھ جا چکا ہے۔ |
| Giving out | کھانا دینا |
| Who may take back | کون واپس لے سکتا ہے |
| Everybody who can hand over | جو بھی کھانا دے سکتا ہے |

## 3. Mechanism

- **Command `TakeBack`** `{ order_id, order_item_ids, pin? }`, one order, not queueable, staff session. The right is checked in the handler (T-8), then the setting. Answer `{ taken_back, skipped, request_id | null }`; a dish nobody has given out (any more) is skipped, so two people tapping at once make one take-back.
- **Event `ItemsTakenBack` v1** on the order's stream: `{ lines: [{ order_item_id, was: 'handed' | 'served', to: 'done' | 'cooking', done_at, handover_id | null, given_at, given_by, given_to, point_id, carry_ms }], food_served_left, ok_alert_id | null, ok_by_staff_id | null, reentry | null }`.
  - `food_served_left` = after this, a live food row that is not sent back is still served (T-5). If no food row is among the rows taken back (only a cola), it keeps what was: a table whose food was served and cleared stays as it is (ruling 2027-01-02).
  - `done_at` = the engine's. Outside the engine: the last `ItemDone` in the order's events that no `ItemDoneUndone` follows, min(`done_at`, `recorded_at`); none → when it was given out. Never `ticket_lines.done_at`, which a serving fills too.
  - `reentry`, only when the order or a row is not in the engine **by `isOrderInEngine` at now** (not by presence): the order's header (02b E-4 form) and per row the `OrderLinesAdded` line form (station, point, carry, alternates, weights) **plus** its `ItemAdded` copy. `return_of` is dropped.
  - The folds read nothing else, so a replay gives the same state.
- **Folds.** Orders: `served_at`, `served_source`, `served_by`, later `served_as` (21) are emptied; new `taken_back_at`, `taken_back_by` stay after the next serving (T-6a, 21 R-4). Pass: the rows' `handover_lines` and old Ready memberships go, `open_lines` follows; a card with nothing open closes `obsolete`. Tables: `served_any` = `food_served_left`. Tickets: a row back to cooking is not done. Engine: §4.
- **Live screens.** The event goes to everybody who gets `ItemServed` or kitchen progress. Every client store that reads `ItemServed` handles it: Pass, kitchen screen, table sheet and map, takeaway book, open orders, order view, availability, alerts, pending cancellations. Else a ready dish reads "waiting" until the next reconnect.
- **Hub migration** (next free): the two columns. Snapshot: the three keys through 23's `order_rules`. Cloud: no migration.
- **Errors:** existing `ITEM_WRONG_STAGE` with `stage`: `cancelled`, `refunded`, `returned`, `on_trip` (any delivery state but `waiting`), `zone_served`; existing codes for a paid bill and a closed day as the other commands of 02b; `PERMISSION_DENIED`. No new code.

## 4. Engine (03a)

- New fold `ItemsTakenBack`, state version + 1. A row at `served` with `to: 'done'` → `done`, `done_at` from the event; `to: 'cooking'` → `cooking`, `started_at` = its Start, else its fire time, and `done_undone` set (as `ItemDoneUndone`; else an `auto_done` station marks it done at the next tick), so neither the next Start nor the next serving consumes its stock again. `to: 'done'` also sets a missing `started_at`, for the same reason. A row at `done` (`was: 'handed'`) is unchanged.
- The order's `last_served_at` becomes empty, its clock is now (as every fold). **The step that removes exited orders** leaves this order alone when `reentry` is null. With `reentry`, an exited order that is still in memory is removed first and then built anew, so a hub that runs on and a hub restarted from a checkpoint are the same.
- `reentry`: the order and the rows are made again at their stage, with no place booked. Each row gets a group of its own (`serve_mode` immediate; the group index moves on). Draws as copied, `reserved` 0, `reserved_seq` null: nothing is consumed again, and 04's "back into stock" still works. An order that is in the engine only gets its missing rows.
- `point_id`, `carry_ms` of the event win over the row's own (an archived point).
- No new plan for anything else: a ready dish takes no place. A dish back to cooking counts at its station as after "Undo Done" today.
- No late alert and no "Running late" for an order whose open rows are only taken-back ready ones.

## 5. Hard cases

| Case | What happens |
|---|---|
| Given out by the Pass, then marked served by the waiter, then taken back | both steps go back at once |
| Half the order is taken back, the rest eaten | the table stays "eating" |
| The dish is taken back and then cancelled | as any ready dish that is cancelled: with 04's approval, which asks what happens with it; never by Remove (T-6a) |
| The table was cleaned meanwhile | the dish stands at the Pass with the sign of a cleared table; handing it over finishes it |
| A paid takeaway is taken back and the day is closed before it is given out again | it stays open over the close, as any paid takeaway not handed over (02b DC-2) |
| A paid dish is taken back and its money returned | the normal return with its OK; the whole row returned → it leaves Pass and kitchen; part of it → the row stays, as today |
| The table moved or was joined | the order's table now counts |
| Takeaway with an approval "hand over unpaid" | the approval stays; the counter's list shows the token again |
| Day not closed and the dish is from before midnight | allowed |
| The bill is paid between tap and yes | goes on; with `handover.back_paid` = no: refused with the sentence |
| A guest's phone (QR) shows "served" | it shows what it showed before the serving |
| Ready food from the box (22) | goes back to the Pass, not to the box; "Cancelled but still good" stays 22's |
| Hub restarts right after | the same state from the events |

## 6. Rows for other specs

02b (§3.7, §6.4 queued serving, `RemoveItems`, columns), 03a (fold, exit), 03b (Pass button, row, hand-over), 00 HPA (`HANDLER_CHECKED_COMMANDS` gains `TakeBack`; the time the tablet noted without the session floor), 02a (`served_any`), 01d (request kind), 03c (ticket rows), 01a / 23 (three keys, card), 21 R-4 (reads `taken_back_at`). Foundation: none.

**Files of line A that B2 touches,** asked in the plan: `orders/projection.ts`, `orders/commands/remove-items.ts`, `tables/projection.ts`, the client stores above, and the two places for the button. Small separate commits.

## 7. Tests

Property first: give out and take back in any order and number, with restarts between → stock, food cost, bill and the events' replay the same as without it, and every dish given out exactly once at the end. Then each row of §1 and §5; one second and five hours after the serving, in and out of the engine; the automatic serving does not fire again; a queued "Served" from before and after; two at once; each setting at restaurant and branch; a role without the right to hand over; never-cooked, still-cooking (also on an `auto_done` station), weighed, split and deal dishes, a sent-back dish's replacement; the Pass point archived between; a restart from the day-close checkpoint before and after; a delivery in each state; Remove after a take-back.

**Paid bills, each as its own test (owner):** (1) a takeaway paid first; (2) a prepaid delivery before the rider leaves, and refused once it has left; (3) a split bill with one part paid, rows of the paid and of the unpaid part; (4) each of them after the day close: refused, "The day is closed."; (5) each with `handover.back_paid` = no. In 1 to 3: bill, payments, invoice, expected cash in the drawer, day report and stock are the same before and after; then the dish is handed over and served; in a second run it is returned for money without ever being served: one credit note, with its OK and log, the row gone from Pass and kitchen and not in "Given out". Nothing used: golden day unchanged. Browser: Pass and waiter, English and Urdu, 1280, 1920, upright and 390.

## 8. Not built

Taking back after the day is closed. A dish given to the wrong guest and eaten there: 21 "Move a dish". Taking back half a row.
