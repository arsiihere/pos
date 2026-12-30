# Review 1 of 15 Purchase orders v0.1 (hostile, fresh)

Read: spec 15 v0.1, its attack, the screens and the stories on `purchase-8a` (23ca17fdf); specs 08 v1.4.10, 14 v0.3, Foundation v1.23; code in the working tree at 8c309953f. Names and rupees are invented. "New text" replaces the named sentence or row.

**Count: 4 BLOCKER, 15 MAJOR, 14 MINOR.**

## BLOCKER

### 1. O-4: an order written at night or in the morning asks for nothing
**BLOCKER · O-4, O-12 · 8A**
O-4 adds up "each day from **tomorrow** to" the last day, and "for an **open** day also the rest of today". With no day open, "today" is the calendar date (`apps/hub/src/suppliers/page.ts:16-18`).
*Example:* Monday is closed at 00:40. At 01:00 on Tuesday the preset last day is Tuesday, the next day without a business day. Tomorrow is Wednesday. The range Wednesday to Tuesday is empty: need 0, order 0. Tuesday needs 40 kg and 20 kg is there. The right order is 24 kg (Rs 40,800). At 09:00, before Start day, the same: today's whole 40 kg is in no term. These are the two usual hours for ordering.
**New text (first sentences of O-4):**
> **The days bought for** start at the *first day*: with a day open, the rest of that day and then the date after it; with none open, the first date from the calendar date on that has no business day yet, whole. They end on the day the person picks (preset: the first **whole** day; at most 7 whole days). 01:00 on Tuesday after Monday was closed: Tuesday, whole. 09:00 on Tuesday before Start day: Tuesday, whole. Monday closed at 23:30: Tuesday, whole.

Add to T-3: these three times, and 00:30 with Monday still open.

### 2. O-7, O-12, O-13: 8A alone still counts arrived goods twice
**BLOCKER · 8A (the trial runs on it)**
The attack closed this (B-6) with a question at the top of the screen, but nothing ties the sum to the answer. The question is optional, and goods that come **before** their day are never asked about: O-12 asks only for "due today" and "before today".
*Example A:* order 41, 12 kg due Tuesday, received Tuesday 09:00 (Rs 20,400). At 16:00 somebody passes over the question: there 12 + on the way 12 = 24, order 0. Wednesday is 12 kg short.
*Example B:* the same order comes on Monday at 18:00. On Monday at 19:00 nothing asks, and Tuesday's order is 12 kg short.
**New text (add to O-12):**
> **8A:** a line of an open order whose item was received after the order was sent, on any day, is **not on the way** until somebody answers. It stands first: "Chicken 12 kg came today at 09:05. Is it order 41?" "Yes" closes that line with `came`. "No" is kept on the tablet for this sum and counts the line again. "See the orders" opens when each has an answer. 8B removes this question (O-21 knows).

This is a question, not a guess, so R11 holds. For a part (7 of 12) "Yes" closes the whole line in 8A; the rest is ordered again.

### 3. O-18: a rate from the order becomes a debt nobody read off a bill
**BLOCKER · O-18, S-8 · 8B**
"Picked, the form holds every line's rest **and its rate**; the person changes only what differs." The rate on an order is a guess, last time's rate (O-1). Receive today treats an old rate as **grey** and sends it only when the paper's total confirms it (08 E5-14, line 3063; `apps/client/src/features/inventory/forms.ts`, `buildGoods`: `a.k !== 'grey'`).
*Example:* order 41: 12 kg × 1,700, plus oil 10 l × 520. The driver has no bill; the paper comes on Thursday: chicken 1,750, total Rs 26,200. Saved without a touch: Rs 25,600 is a debt, "bill written", missing from "amount to follow", and Rs 1,700 becomes the last rate. The Rs 600 never shows.
**New text (O-18, second sentence):**
> Picked, the form holds every line's rest as its quantity. The order's rate stands **grey**, exactly as last time's rate does in 08 E5-14: it is sent only when the bill total confirms it or when it is typed; else the amount is "to follow". A changed quantity works the grey amount out again (11 × 1,700).

### 4. O-6: "after the count" is not said, and the plain reading is wrong twice
**BLOCKER · O-6, I-2 · 8A**
08 orders goods and counts by (`day_seq`, `order_seq`) (`packages/domain/src/inventory/mwa.ts:95-97`), not by when they were typed. A builder who reads "after it" as `seq` gets:
*Example A, late count:* Monday's count, 20 kg, is typed on Tuesday at 13:00 (allowed, `record-count.ts:84-97`; E3-10). On Tuesday 10 kg came at 09:00 and 5 kg was used by 13:00. O-6 says 20; 25 is there. 5 kg too much is ordered.
*Example B, "not when already counted":* the mark is on the **whole delivery**. Only daily items need a count on that day (`apps/hub/src/inventory/bills.ts:104-105`); rice does not. Rice counted on Monday: 5 kg. Wednesday's bill (chicken + 25 kg rice) is entered as already counted. O-6 leaves the 25 kg out: "there: 5 kg", and 25 kg of rice (Rs 8,500) is ordered again.
**New text (O-6, first sentence):**
> The item's last count that holds a number, by 08's order. A move counts when it is **after that count as 08's fold orders it** (`after`, `mwa.ts`: a later business day, or the same day with a higher `order_seq`; reversed rows out), so an "already counted" delivery needs no rule of its own: it stands before the count that held it, and after an older one. A sold line counts when its `added_seq` is above the smaller of the count's `seq` and the `seq` of the `BusinessDayOpened` after the count's day.

## MAJOR

### 5. O-4: "the rest of today" is too much on a slow evening and too little on a busy one
**O-4 · 8A.** Last week's whole day − sold today measures the difference between two weeks, not what is still to come.
*Example:* last Monday 100 karahi. Tonight 60 were sold by 23:30, and the kitchen closes at 24:00. "Still today: 40" → 20 kg, Rs 34,000 too much. The other way: 100 sold by 20:00, last week 100 → "still today 0", though 30 more are sold after 20:00: 15 kg short.
**New text:** "For an open day also the rest of today: the plates of the same weekday last week that were sent **after this time of day** (`order_lines.added_at`; after midnight still that business day)."

### 6. O-6 leaves cooked waste out; R6 says "− waste"
**O-6 · 8A.** "less **raw** waste after it". Marinated chicken thrown away is `waste_cooked`, stored under the prepared item (`item-steps.ts:38`). The sheet explodes it to raw (`packages/domain/src/inventory/sheet.ts:352`).
*Example:* counted together on Sunday: 10 kg raw, 10 kg marinated = 20. On Monday 6 kg marinated is thrown away. O-6: 20. Real: 14. The order is 6 kg short, Rs 10,200.
**New text:** "less raw waste after it, less the raw part (`explodeStockItem`) of cooked waste after the prepared item's count, when that item is included".

### 7. O-6: an item in no recipe reads "used 0", so an unknown looks like 0
**O-6, S-2, PO-4 · 8A.** Tissue, garam masala and oil are the items limits exist for, and most have no recipe. Nothing is ever taken off between two counts. The same for a dish without a recipe: O-4 names it for the need, but not for what was used.
*Example:* garam masala 5 / 20, counted on Monday: 18 kg. By Saturday 15 kg is used and 3 kg is there. The screen says "Counted Monday 18 kg, came 0, **used 0 kg**", order 0. Right: 17 kg.
**New text (add to O-6):**
> An item that no published recipe uses has no used amount: the part reads "used: not known", never 0. With a count from an earlier business day it stands under "Look and write" with the counted amount as a grey hint, and is in the sum only when a person has typed or confirmed what is there. An item used by a dish without a recipe says "about".

PO-4's 4 kg / 16 kg and PO-5's 0 still come out: a person confirmed the 4 kg.

### 8. O-2, I-1: a weekly count does change the daily sheet
**O-2, I-1, T-4 · 8A.** "The close ignores it" is true (`unitOf` in `close-daily-sheet.ts` knows only tracked items). But the **first** count of a day, whatever the item, carries `required_set` (`record-count.ts:146`). It freezes the day's list, moves every average's start (E3-14, `mwa.ts` `costStart`) and fixes the place of "already counted" goods (`COUNTED_PLACE`, `item-steps.ts`). It also runs `CLEAR_NOT_HELD` (`projections/inventory.ts:393`) before the rice count steps: live on-hand becomes 50, a later recompute drops that count (`order_seq` < `frozen_seq` + 1), so live ≠ recompute.
*Example:* rice counted on Monday at 10:00. Mutton is ticked "every day" at noon: it is not in Monday's list, which it would have been with the first count at 23:00.
**New text (I-1):**
> `RecordCount` accepts a weekly item (`checkLineItem`, a kind of its own). **`required_set` goes on the day's first count of a *daily* item**: a command with only weekly items carries none. The weekly item's cost stays the menu cost (E3-13). `inventory-day` lists weekly items with their last count.

T-4: a weekly count before, between and after the daily ones; live = recompute = rebuild.

### 9. O-10: approved is "on the way", but nobody has told the supplier
**O-10, O-14 · 8A.** `AnswerPurchaseOrder { approve }` makes it `sent`. Nothing was printed or copied (O-10 forbids it before). That is the attack's own M-8 again.
*Example:* 60 kg mutton, Rs 120,000, approved at 23:10 from the counter. The writer went home. 60 kg is "on the way", tomorrow's order is 0, and no supplier knows.
**New text (O-10, whole):**
> Branch setting `order_approval_over_minor`, absent = off. Above it, or **with a line without a rate**, an order sent by somebody who does not hold `close-shift-for-others` is saved as "Waiting for approval": not printed or copied, not on the way. A holder opens it and uses the same three buttons: his `SendPurchaseOrder` with `replaces_seen_seq` is the approval **and** the sending. "Decline" = `ClosePurchaseOrderLines` for all lines with reason `declined`, same right. No other command, event or alert.

Cut `AnswerPurchaseOrder` and `PurchaseOrderAnswered` in §5, §6, T-8.

### 10. O-10: a line without a rate slips past the limit
**O-10 · 8A.** "Lines without a rate are not in the sum": 60 kg mutton with no rate is Rs 0 against a limit of Rs 50,000 and goes out. An unknown amount works as 0. Fixed by finding 9's text.

### 11. O-18, O-21: R24 cannot be reached
**O-18, O-23 · 8B.** "A closed line still takes goods and opens again", but Receive lists only **open** orders, O-23 asks only about open ones, and R11 forbids guessing.
*Example:* 12 ordered, 10 came, 2 closed as "had none". Next day the 2 kg come. No order to pick → order 47 "Made afterwards"; "did not come 2" stands against the supplier for ever, and the owner's "12 of 50" becomes 13.
**New text (O-18, first sentence):** "Receive first lists the chosen supplier's open orders, due first; under them, closed small, those of the last 7 days with a line that did not come in full ("Order 41, 2 kg did not come")." **O-21, last sentence:** "A closed line that takes goods is open again with its new rest and `rest_due` (R24); a rest of 0 is done."

### 12. P8-8's "It will not come" has no field to go into
**O-18, O-24, S-8 · 8B.** `purchase` has only `rest_due?`. A second command after saving can fail at the door, and P8-8 asks no reason (R23: a reason is required).
*Example:* 7 of 12 came, "It will not come" is tapped, saved. The hub keeps 5 kg due tomorrow; tomorrow's order is 5 kg short.
**New text (O-18, payload):** `purchase?: { orders: [{ order_id, seen_seq }] (1 – 5, one supplier), rest?: { due_date } | { close: reason } } | { separate: true }`. "`rest` is for all rests of these orders; absent = tomorrow. `close` writes `PurchaseOrderLinesClosed` in the same transaction."

### 13. O-31, O-35: a half-joined petty cash entry is a dead end
**O-31, O-33, O-35 · 8B.** "One standing join per entry" and "a list of entries **partly joined**, with what is left" cannot both hold: the rest is refused with `PETTY_CASH_JOINED`.
*Example:* 2,600 spent. In the evening only the tomatoes are written: joined 1,000. Next day the garlic (1,600) is written; joining it → "Hamza joined this at 11:20". The only way is to open the right join, with a reason, and do it again. The same when one of two deliveries is undone.
**New text (O-31, second sentence):**
> An entry may have several joins. `JoinPettyCash { join_id, entry_id, seen_left_minor, parts (0 – 20), rest_other, confirm_advance? }`. What is left = spent − its standing parts on bills that stand. Another amount than `seen_left_minor`, or parts above it → `409 PETTY_CASH_CHANGED { left_minor, by, at }`: two people with one entry never both pass. All parts of a bill at most its amount after reductions, else `409 PETTY_JOIN_TOO_MUCH { left_minor }`.

Drop `PETTY_CASH_JOINED`. T-17: 1,000 today, 1,600 tomorrow.

### 14. F-1 and §5: joins cannot be "replayed by 15's projection only"
**F-1, §5, S-2 · 8B.** The `petty` line and `petty_minor` are rows of the `suppliers` projection (`apps/hub/src/suppliers/projection.ts:28-45`, `:95`). A second projection writing them breaks the reset and rebuild of either one.
*Example:* a rebuild of `suppliers` alone empties `supplier_lines`; without the join events Rs 6,000 owed is Rs 10,000 again.
**New text (F-1):** "§4.1 `stream_type` gains `'purchase'` (stream id = `order_id`, or `join_id`); Zod only, no DB CHECK; `PurchaseOrder…` events are replayed by 15's projection, **`PettyCashJoined` and `PettyCashUnjoined` by 14's**." **§5:** `petty_joins` and `petty_join_parts` belong to the projection `suppliers` (`SUPPLIERS_EVENT_TYPES`, `SUPPLIERS_TABLES`).

### 15. O-32: the `petty` line has no date
**O-32, S-2 · 8B.** 14 P-7: a line's date is the day it is about, and the agreed balance depends on it (P-36, P-37).
*Example:* delivery Rs 10,000 on 28 Dec, petty cash Rs 4,000 the same day, joined on 5 Jan. Dated 5 Jan, "Settle up" to 31 Dec shows Rs 10,000 while the supplier says 6,000: "They say Rs 4,000 less", and nobody finds why.
**New text (add to O-32):** "The line's date is the later of the entry's business date (a settled advance: the day it was given) and the bill's date; its undo has the same date. Behind an agreed day it carries 'Added after you agreed' (14 P-37)."

### 16. P8-8: "Rs 550 more to pay" is false
**O-19, P8-8 · 8B.** 11 × 1,750 = Rs 19,250; the order was Rs 20,400. There is Rs 1,150 **less** to pay. The Rs 550 is only what the dearer rate costs (the story: "Rs 550 ka farq").
**New text:** "1 kg less · Rs 50 per kg dearer: **Rs 550 extra**" / "1 کلو کم · فی کلو 50 روپے مہنگا، **550 روپے کا فرق**". And in O-19: "the order's line had no rate, or this one has no amount yet → no figure and no 0".

### 17. A business day nobody closed makes the sum wrong without a word
**O-4, O-12 · 8A.** "Today" stays the open day's date for as long as it is open. The hub allows that and only asks after `day_stale_after_hours` (`apps/hub/src/queries/stock.ts:46-61`).
*Example:* Wednesday 16:00, Monday still open. Preset last day: Tuesday, which is over. An order due Tuesday that never came is still "due later" and counts. The order is for a day that has passed; Thursday has nothing.
**New text (add to O-12):** "When the open day is stale by 01a's own rule (`day_stale`), 'today' on this screen is the calendar date, no rest of today is added, and the top says: 'Monday's day is still open. Close it first, or check these numbers.'" Pass `day_stale` in the `order-needs` answer.

### 18. O-11 with O-7: changing an order counts it against itself
**O-11, §6 · 8A.** "Change the order" on 41 (24 kg) opens the sum; 24 kg is on the way: 40 + 4 − 20 − 24 = 0. Read as "nothing needed", a new version with no chicken goes out.
**New text (add to O-11):** "Changing opens the order's own lines with the numbers they were sent with; the sum is not made again there." (No new query field.)

### 19. O-9: "a repeat is one order" is not true when the draft was changed in between
**O-9, O-16, R19 · 8A.** `command_id` protects the same tap. After a lost answer the tablet still holds a draft with the same `order_id`.
*Example:* 24 kg sent, the answer is lost, the person makes it 30 kg and taps again. Either the hub answers "done" with 24 kg on record and 30 kg on the paper, or it refuses for good.
**New text (add to O-9):** "Until an answer is here the draft is locked and the next tap sends the same command (14 P-28). A `SendPurchaseOrder` whose `order_id` exists and that has no `replaces_seen_seq`: same content → the same answer, nothing written; else `409 PURCHASE_ORDER_CHANGED`, and the form shows the order as it is on the hub."

## MINOR

20. **O-2 "accepts it on any day".** A day with a sheet refuses every count (`has_sheet`, `record-count.ts:91`): Monday closed with its sheet at 00:30, rice counted at 00:45 → refused, and there is no other day to put it in. *New text:* "on any day that takes a count (S14); after the sheet the form says 'Today's sheet is closed. Count it when the next day has started.'"
21. **O-15: rights.** `AddSupplier` and the `suppliers` list need `manage-suppliers` or `receive-stock` (`commands/bills.ts:59`, `queries/suppliers.ts:65`). Somebody with "Never allow" on receiving can order but gets 403 on "New supplier" and on the list. *Add row S-4:* "14 P-43, H-1: `AddSupplier` and `suppliers` also open to `order-stock`; part A."
22. **O-1 / O-15: a supplier new at ordering does not join the item's list** until goods came ("a supplier who **brought** the item"). PO-1: "Order ya receive ke dauran … list mein khud aa jaye". *New text:* "who brought the item, or was sent an order for it".
23. **O-8: the first supplier is switched off.** "The first supplier gets all" → `SUPPLIER_INACTIVE` on sending. *New text:* "the first **active** supplier".
24. **O-1: `lead_days` is stored and used nowhere.** *Add to O-9:* "`due_date` is preset to today + the longest `lead_days` of its lines; when that is after the first day bought for, the card says 'Comes after you need it'."
25. **O-4: two business days with one date** (closed at 16:00, opened again at 18:00; the label is the date at opening, `open-business-day.ts` `localDate`). *Add:* "all business days with that date together".
26. **O-37: an older week looks better than it was.** Deliveries from before 8B are in neither number, and an older hub sends none. *Add:* "Counted: deliveries that stand (a corrected one once) and carry `purchase` or `after`. A day without `purchases` is 'not known for 3 days', never 0."
27. **O-30, O-35: no category ticked → list 1 is empty** and reads as "all joined". *Add:* "No category ticked: the list says 'Choose in the owner app which petty cash is for goods.'"
28. **O-26: all bad and charged.** 4 of 4 kg bad, Rs 6,800 taken: no delivery, so no bill. *Add to the text of P8-9:* "Did they take the money? Write it as a bill on the supplier's page." No new field.
29. **O-32: two entries on one bill**, 4,000 + 6,000 on 10,000: say "0 left" and leave it out of list 2. "Not fully joined" already implies it; add it to T-17.
30. **O-34 is not one line.** `move()` (`projection.ts:147-155`) would write `moved_out` 0 and `moved_in` 10,000 on the same page, and set `moved`, after which an older reduction can never be undone. *Add to S-3:* "the same supplier: not `move()` but `change()` with only `settle` new, kind `amount_written`; `moved` stays."
31. **The attack's M-14 overstates.** E5-4 asks only above 50 % (`packages/domain/src/inventory/bill.ts:43`); 2,267 against 1,700 never asks. O-27 is still needed for the owner app's "33 % dearer" and the last rate. State that as its reason.
32. **O-9, O-18: 40 lines and "received in two deliveries".** A delivery takes 20 lines (`packages/events/src/inventory/wire.ts`, `GoodsLines`). After the first 20 the other 20 get `rest_due` "tomorrow" while they stand at the door. *New text (O-9):* "lines (1 – 20); more items make a second order." Drop the last sentence of O-18.
33. **§6 budget.** 200 ms for one read is 200 ms in which the hub answers nobody (`better-sqlite3` is synchronous) at the rush. *New text:* "Each item is read only from its own last count: the daily items from last night; the 14 days only when a weekly item needs them. The answer is kept until the `seq` of its sources moves."

Checked and sound: O-5's arithmetic (24, 16, 0; 34,800; 11,040); O-27 (6,800 ÷ 3 = 2,267); O-24 (2 % of 12 kg = 0.24: 11.8 done, 11.7 not); no `CHECK` on `kind` on the hub (0053) or in the cloud (0040: JSONB); a cloud older than the hub refuses the batch and takes it later (`SupplierPushLine` is a strict enum), so "cloud first" is right; the hub drops unknown snapshot fields, so an older hub ignores O-1 to O-3; 8B's new event types need no replay of old receipts, because those carry neither `purchase` nor `after`; the 14 weight formula through move, undo and correction.

## "Mukammal jab", word for word

| Story | Met? |
|---|---|
| PO-1 | after 22, 24 |
| PO-2 | yes; also countable on other days, which does no harm; after 8, 20 |
| PO-3 | 24 kg yes; the marinated part only when counted the same day, else named: acceptable, it is said; after 1, 5, 6 |
| PO-4 | 16 yes; after 7 |
| PO-5 | 0 yes; after 2 |
| PO-6 | yes |
| PO-7 | yes; after 18, 19 |
| PO-8 | "Rs 550 ka farq": after 16 |
| PO-9 | after 11, 12 |
| PO-10 | yes |
| PO-14 | yes; after 26 |
| PO-15 | "kuch baqi na rahe" when both are joined at once; next day only after 13 |

## YAGNI

| Mechanism | Verdict | Failure it prevents / why |
|---|---|---|
| Per-item supplier list, pack, first choice (O-1) | KEEP | PO-1, PO-6 |
| Weekly count (O-2) | KEEP | PO-2 |
| Own safety per item (O-3) | KEEP | a decision; one number |
| Range up to 7 days, own plates per day (O-4) | SIMPLIFY | keep the date; one number per **dish** for all days together, not 40 dishes × 7 boxes |
| Look back 4 weeks for a closed day (O-4) | KEEP | after Eid the order is empty; one query |
| "There now" worked out (O-6) | KEEP | without it: 0 ordered with 0 there |
| `orderNeed` pure, run on the screen | KEEP | no round trip per change |
| `as_of_seq` + `confirm_changed` (O-9) | KEEP | 24 kg twice, Rs 40,800 (R10) |
| Three ways to send | KEEP | an order nobody was told of |
| Versions (O-11) | SIMPLIFY | PO-7 asks for them; earlier versions are read from the events, no table, one line on the screen |
| `AnswerPurchaseOrder` + its event (O-10) | CUT | finding 9: the approver's own sending is the approval |
| Approval itself in 8A | SIMPLIFY | a decision, but off at the start and in no PO story: build it last in 8A, or move it to 8B |
| `declined` as a state of its own | SIMPLIFY | a closing reason |
| `MovePurchaseOrder` | KEEP | R9, R23 |
| 40 lines, two deliveries | CUT | 20, finding 32 |
| Tabs "Waiting" and "Done" in the orders list | SIMPLIFY | "Waiting" only when there are any; "Done" as a link |
| `test:perf` for `order-needs` | KEEP | it runs beside the rush |
| Order "made afterwards" (O-20) | SIMPLIFY | the number and the mark live on `GoodsReceived` alone; no `purchase_orders` row or lines: it *is* the delivery (the next number = highest of both + 1) |
| `PURCHASE_ORDER_OPEN` (O-23) | SIMPLIFY | only with a supplier chosen; "Without an order", tapped when orders were shown, sends `separate: true` and asks nothing |
| Up to 5 orders in one delivery (O-21) | KEEP | one trip, one bill, two orders |
| 2 % (O-24) | KEEP | "0.2 kg left" for ever; one constant |
| Two rates (O-27) | KEEP | "33 % dearer" said of a supplier who did not get dearer |
| Second question in "Reduce the bill" (O-28) | SIMPLIFY | the sentence stays, the extra tap goes |
| `rest_other` (O-31) | KEEP | "100 not joined" for ever |
| `PETTY_CASH_JOINED` | CUT | finding 13: one code |
| `ChangeDeliverySupplier` with the same supplier (O-34) | KEEP | Rs 6,000 never owed |
| Tick "Goods" (O-30) | KEEP | every tea and taxi in the list |
| `billed_qty` in the owner day | KEEP | the same as "two rates" |

**8A in about a day:** O-1 to O-9, O-11 to O-17 with the cuts above, S-1 to S-7 without the approval. Order: weekly count → `order-needs` → sending and list → paper and copy → owner app → approval last. That is still a full day; the approval and the look at earlier versions are the first to slip, and neither loses money.

## UX: the store keeper at the door

**Questions today, one delivery on order 41, one item short:** supplier, which order, quantity, bad or not, money for the bad, when the rest comes, bill, rate, how paid (4 choices), then perhaps "is this order 41?", "same bill again?", "bill differs?". Up to 12.

1. **Start from the order, not from the supplier.** Orders due today stand on the Inventory home: "Karim Traders · Chicken 12 kg · today" with one button, "It came" / "آ گیا". It opens Receive with supplier and lines filled in: two questions fewer. Picking a supplier stays for goods without an order.
2. **Quantities first, money last, on its own step.** The driver waits for the weight, not for the bill. After the weights: "Save" and "Write the bill now". Saved without the bill = "to follow".
3. **The day of the rest is not a question.** One line, already filled in: "5 kg left, comes tomorrow. Change". Three taps only for somebody who wants it.
4. **"Some is bad" is one small button per line** and opens nothing until tapped. The money question comes only then.
5. **Never ask twice about the order** (YAGNI: `PURCHASE_ORDER_OPEN`).
6. **P8-1 shows too much at once.** The plates (40 dishes) stand closed under one line: "Tuesday like last Tuesday: 100 plates. Change". Below it only the items to order; items that are enough go under "Enough (31)". On a phone show two figures, "there now" and "order"; the other two on a tap (P8-2 has them).
7. **P8-3 "proposed 24 kg" on a 12 kg card** looks like a mistake after a split. Show the proposal once, over the cards: "Chicken: by the sum 24 kg, ordered 20 kg".
8. **P8-4's fifth reason** ("It came, written without this order") is the way out of a mistake: put it last, apart from the four.
9. No text in the file names a role. The unknown shown as 0 is "used 0 kg" (finding 7) and the approval sum (finding 10).

**Urdu: replace**

| Where | Now | Better |
|---|---|---|
| P8-1 day | کب تک کا مال: منگل 29 دسمبر تک | کس دن تک کا مال چاہیے؟ منگل 29 دسمبر |
| P8-1 plates help | پچھلے منگل، 22 دسمبر سے لیا ہے۔ جو الگ ہوگا وہ بدلیں۔ | پچھلے منگل (22 دسمبر) اتنا بکا تھا۔ کم یا زیادہ لگے تو بدل دیں۔ |
| P8-1 hub away | رابطہ نہیں۔ جو لکھا ہے وہ اس آلے پر محفوظ ہے۔ | کنکشن نہیں۔ آپ کا لکھا یہیں محفوظ ہے۔ |
| P8-1 zero | کافی ہے۔ منگوانے کی ضرورت نہیں۔ | کافی ہے، نہ منگوائیں۔ |
| P8-1 incomplete | پورا نہیں، ترکیب ادھوری ہے | حساب پورا نہیں، ترکیب ادھوری ہے |
| P8-2 marinated | 10 کلو مرینیٹ کیا ہوا شامل نہیں: گنتی دوسرے دن کی ہے۔ | 10 کلو مصالحہ لگا ہوا شامل نہیں۔ وہ کسی اور دن گنا تھا۔ |
| P8-2, no recipe (new) | – | کتنا لگا، معلوم نہیں۔ دیکھ کر لکھیں کتنا ہے۔ |
| P8-2 above most | حد سے 4 کلو اوپر | زیادہ سے زیادہ سے 4 کلو اوپر |
| P8-3 somebody else | Hamza نے 4:02 بجے 24 کلو chicken منگوا لی ہے… آپ کا بھی بھیجیں؟ | Chicken 24 کلو پہلے ہی منگوایا جا چکا ہے (Hamza، 4:02 بجے، آرڈر 40)۔ پھر بھی بھیجیں؟ |
| P8-3 buttons | حساب دوبارہ دیکھیں · یہ بھی بھیجیں | حساب پھر دیکھیں · پھر بھی بھیجیں |
| P8-8 more | منگوائے سے 1 کلو زیادہ | آرڈر سے 1 کلو زیادہ |
| P8-8 difference | 1 کلو کم · ریٹ 50 روپے زیادہ · 550 روپے زیادہ | 1 کلو کم · فی کلو 50 روپے مہنگا، 550 روپے کا فرق |
| P8-8 the rest | 5 کلو باقی۔ کب آئے گا: منگل 29 دسمبر | 5 کلو باقی، کل آئے گا۔ دن بدلیں |
| P8-8 somebody was first | …آپ کا کچھ محفوظ نہیں ہوا۔ | …آپ کا ابھی محفوظ نہیں ہوا۔ جو لکھا تھا وہ یہیں ہے، دیکھ لیں۔ |
| P8-9 money | خراب مال کے پیسے لیے؟ | سپلائر نے خراب مال کے پیسے بھی لیے؟ |
| P8-9 when yes | صحیح مال اصل میں 2,267 روپے فی کلو پڑا۔ | اچھا مال 2,267 روپے فی کلو پڑا۔ |
| P8-9 all bad | صحیح مال کچھ نہیں آیا، اس لیے وصول کچھ نہیں۔ … | سارا مال خراب تھا، اس لیے کچھ نہیں لکھا۔ نیا دن چنیں یا آرڈر بند کریں۔ |
| P8-9 in Reduce | 1 کلو دروازے سے واپس گیا تھا۔ رقم میں سے پہلے ہی نکلا ہوا ہے۔ اور کم کریں؟ | 1 کلو آتے ہی واپس کر دیا تھا۔ اس کے پیسے پہلے ہی کم ہیں۔ |
| P8-11 list 1 | مال کا پیٹی کیش، جو جڑا نہیں (2) | پیٹی کیش سے لیا مال، ڈیلیوری سے نہیں جوڑا (2) |
| P8-11 list 2 | ڈیلیوری، پیسے کہاں سے گئے معلوم نہیں (3) | ڈیلیوریاں جن کے پیسوں کا پتا نہیں (3) |
| P8-11 drawer | دراز نہیں بدلتا۔ یہ پیسے پہلے ہی نکل چکے ہیں۔ | دراز میں کچھ نہیں بدلے گا۔ یہ پیسے پہلے ہی نکل چکے ہیں۔ |
| P8-12 button | Open the join · جوڑ کھولیں ("open" reads as "look at") | Undo this join · یہ جوڑ ختم کریں |
| P8-12 after | Opened by Hamza · Hamza نے 29 دسمبر کو کھولا | Undone by Hamza · Hamza نے 29 دسمبر کو ختم کیا |
| P8-13 line | 50 ڈیلیوری، 12 پہلے آرڈر کے بغیر | 50 ڈیلیوریاں، 12 کا آرڈر پہلے نہیں لکھا تھا |
| P8-13 tick help | اس قسم کے اندراج لسٹ میں رہتے ہیں جب تک کسی ڈیلیوری سے نہ جڑیں۔ | یہ خرچے لسٹ میں رہیں گے، جب تک ڈیلیوری سے نہ جوڑیں۔ |

The rest is short and everyday, and its words (سپلائر, ترکیب, پیٹی کیش, گنتی) are the app's own.

## Business questions

**None.** Nothing here is irreversible, and the stories settle every question of money and policy. The Foundation bump (F-1) still needs the owner's OK, as the spec says.

## Not verified

- Nothing was run: no test, no build, no timing. The 200 ms of §6, "8A in a day" and the live ≠ recompute of finding 8 are read from the code.
- The cloud's item form, its admin routes and the owner-day push were only skimmed; O-3's "Enter the limits again" and the config audit were not checked.
- X, Z and petty cash report code (R21, T-18) was not read line by line: the claim that a join changes none of them rests on the join writing no `shift` event.
- Printing the order on the report printer, and the copy over plain HTTP after a slow answer from the hub, were not checked beyond 14's existing pattern.
- The Urdu was judged by reading; no native speaker in the restaurant has seen it.
