# Review 2 of 15 Purchase orders v0.2 (second and last round)

Read: spec 15 v0.2, review 1, the stories, `docs/plans/15-purchase-orders-screens.md`, and the code, all at `purchase-8a` f74ba5530. "Spec:39" is a line of `15_Purchase_Orders_Spec_v0.2.md`. Names and rupees are invented; chicken is Rs 1,700 per kg.

**Count: 3 BLOCKER, 10 MAJOR, 11 MINOR.**

## The 33 findings of review 1

| Answered | Findings |
|---|---|
| Fully (24) | 3, 4, 7, 9, 10, 12, 13, 14, 15, 18, 19, 20, 21, 22, 23, 25, 27, 28, 29, 30, 31, 32, and 1 and 2 for the cases they named |
| In part (9) | 5 (new 7), 6 (new 9), 8 (new 14), 11 (new 12), 16 (new 13: the screens file still says it), 17 (its fix brings new 2), 24 (new 16), 26 (new 11), 33 (new 17) |

Findings 1 and 2 come back by another way: 1 through the fix of 17 (new 2), 2 in 8B, where the question is removed (new 3).

## BLOCKER

### 1. O-6, I-2: food on tables that have not paid is not taken off
**O-6, I-2, T-2 · 8A · Spec:46, :110**
`usageOf` takes nothing for a line without a cost row (`apps/hub/src/inventory/usage.ts:526-530`, "contributes nothing"). A line gets that row only when its bill closes or the day closes (`apps/hub/src/inventory/sale-cost/bill-close.ts:1-7`, `sale-cost/day-close.ts:1-14`). "Same statement, same `usageOf`" therefore leaves out every open bill. They are not in "the rest of today" either, because they were sent before now.
*Example:* 21:00, 36 karahi are on tables that have not paid: 36 × 0.5 = 18 kg cooked. Counted 50, used on paid bills 12: the screen says 38 there, 20 is there. The order is 18 kg short (Rs 30,600), and the screen says "used 12 kg" as if it knew. T-2 ("= the sheet's own usage for one day") does not see it, because a sheet is made after the day has closed and everything has its row.
**New text (add to O-6 after "above the smaller of …"):**
> A sold line has its cost row only when its bill or the day closes (08 C2, C3). A line without one is exploded here with the recipes published now, by the same `costLines` that the bill close uses, in memory: nothing is written. So food on a table that has not paid is used.

**I-2:** "the day's lines are read for a range of `seq`, same statement; lines without a cost row first go through `costLines` in memory, then the same `usageOf`".
**T-2, add:** "36 karahi on open bills are used; the same number before and after the bills are paid".

### 2. O-12 with O-4: a day over 16 hours old removes the next day from the sum
**O-4, O-12, T-3 · 8A · Spec:39, :63**
The fix of finding 17 says: when the day is stale, "today" is the calendar date and "no rest of today is added". O-4 with a day open then starts at "the date after it". The calendar date itself is in no term. Stale is 16 hours after the opening (`packages/domain/src/line-total.ts:6`, `apps/hub/src/queries/stock.ts:60`), which is an ordinary night for a restaurant that opens in the morning.
*Example A:* Monday was opened at 08:00. At 00:30 it is 16.5 hours old: stale. Today = Tuesday, no rest of it, first whole day = Wednesday. Tuesday's 40 kg is in nothing. The right order was 24 kg (Rs 40,800).
*Example B:* nobody closed Tuesday. Wednesday 09:00: Wednesday's 40 kg is missing.
Whole Wednesday would be wrong too: at 16:00 what was sold on Wednesday is already off "there now".
**New text (O-12, last paragraph):**
> When the open day is stale by 01a's own rule (`day_stale`, in the answer of `order-needs`), "today" on this screen is the calendar date, and **the rest of that date is bought for by O-4's own rule** (the plates of the same weekday last week sent after this moment): 00:30 is all of Tuesday, 16:00 on Wednesday is Wednesday's evening. Then the dates after it. The top says "Monday's day is still open. Close it first, or check these numbers."

**T-3, replace "a day left open for two days" by:** "a day opened at 08:00, asked at 00:30 → Tuesday whole; Monday still open on Wednesday at 09:00 → all of Wednesday, at 16:00 → its evening".

### 3. O-12, O-21: 8B removes the question, but does not know every delivery
**O-12, O-20, O-21, O-23 · 8B · Spec:62, :76, :78**
"8B removes this question: O-21 knows." O-21 knows only picked orders. O-23 asks only "with a supplier chosen", and O-20 allows goods without one. Goods received by 8A are not known either on the day 8B is installed. This is finding 2 of review 1 again.
*Example:* order 41, Karim, 12 kg, due today. At the rush the 12 kg is written without a supplier: "Order 43, made afterwards", no question. At 16:00: there 12 + on the way 12 = 24, order 0. Tomorrow is 12 kg short (Rs 20,400). Order 41 also still stands on the Inventory page with "It came": one tap and the same 12 kg is in the stock twice, with a second debt of Rs 20,400.
**New text (O-12, last sentence of "8A only"; the heading becomes "Came without its order"):**
> From 8B on it is asked only for a delivery that carries no supplier and no `purchase`, or that is from before 8B; every other delivery is known by O-21 and O-23. The same question stands before "It came" on the Inventory page.

**O-21, add:** "It knows only the orders that were picked; for the others see O-12."
**T-12, add:** "goods without a supplier: the order is not on the way until somebody answered; an order whose goods came under 8A, after the update to 8B".

## MAJOR

### 4. O-9: the second half of a split always warns about the first
**O-9, T-6 · 8A · Spec:55-56**
Both cards come from one sum and carry one `as_of_seq`. The first order is "an order of one of its items after `as_of_seq`".
*Example:* PO-6: Karim 12 kg is sent. Bilal's 8 kg → `409`: "Chicken 12 kg is ordered already (you, 16:02). Send too?" It comes at every split, so people learn to tap it away, and the one real warning (Hamza's 24 kg, Rs 40,800) goes the same way. Taking the first answer's `seq` as the new `as_of_seq` is no way out: an order Hamza made in between, for another item of the second card, would be skipped.
**New text (O-9, payload and first bullet):**
> `… as_of_seq, sent_here?: [order_id] (0 – 20) …`
> An order or a delivery of one of its items after `as_of_seq`, **other than the orders in `sent_here` (sent by this tablet from the same sum)** → `409 PURCHASE_ORDER_CHANGED`.

**T-6, add:** "a split over two suppliers asks nothing; with Hamza's order in between it asks once".

### 5. O-10, O-7: an order that waits is invisible, so the same goods are ordered twice
**O-7, O-9, O-10 · 8A · Spec:50, :59**
A waiting order is rightly not on the way, but nothing says it is there, and the holder's sending has no rule for `as_of_seq`.
*Example:* 16:00 Hamza orders 24 kg; it waits. 16:30 Sana opens the sum: on the way 0, order 24. Hamza's order is older than her `as_of_seq`, so no `409`. She sends. 17:00 the holder sends Hamza's: 48 kg, Rs 40,800 too much.
**New text (O-7, add):**
> A line that waits for approval is not counted, but stands beside the sum: "24 kg waits for approval (Hamza, 16:00)".

**O-10, add:**
> With `replaces_seen_seq` the check of O-9 runs from the `seq` of the version it replaces, and leaves that order itself out: the holder reads "Chicken 24 kg is ordered already (Sana, 16:30)" before he sends.

**T-8, add** this example.

### 6. O-11, O-10: changing a sent order takes it off the road while the goods still come
**O-10, O-11, T-8 · 8A · Spec:59-60** ("the approval is asked again")
The new version waits, and a waiting order is not on the way. But the supplier has the first version.
*Example:* 60 kg mutton at Rs 2,000 was approved and sent. Sana changes it to 62 kg: it waits, on the way 0, and the next sum asks for 60 kg again (Rs 120,000). "Decline" then closes all lines with `declined`, which "did not come" leaves out: 60 kg comes on an order the hub calls closed.
**New text (O-11, instead of "the approval is asked again"):**
> An order the supplier was already told of never waits again: when the new version would need approval, only a holder may send it, else `403 PERMISSION_DENIED`: "This order is above the limit. Ask somebody who may approve it." The sent version stands. An order that still waits may be changed by anybody and goes on waiting.

**T-8, replace "new version asks again" by:** "a sent order changed above the limit: 403, the old version stays on the way".

### 7. O-4: "after this time of day" is wrong after midnight
**O-4, T-3 · 8A · Spec:39**
Review 1 had "after midnight still that business day"; v0.2 dropped it. T-3 lists "00:30 with yesterday still open" and gives no result.
*Example:* 00:30, Monday still open (opened at 11:00, so not stale). Of last Monday's 100 karahi, 3 were sent after 00:30. Compared by the clock, 100 of them (11:00 to 24:00 and later) are "after 00:30": 97 × 0.5 = 48.5 kg too much, Rs 82,450.
**New text (O-4):**
> The rest of today = the plates of that same business day (k weeks back) whose `added_at` is later than **this moment minus k × 7 days**. A moment, not a clock time: at 00:30 only what last Monday sold after 00:30 that night.

**T-3:** "00:30 with yesterday still open → 3 plates, not 100".

### 8. O-4: seven days copy from today, which is not over
**O-4, T-3 · 8A · Spec:39**
With a day open, the last of 7 whole days is the same weekday as today, and "last week" for it is today itself.
*Example:* Monday 16:00, buying until next Monday (a usual span for a weekly item). For next Monday it copies today: 25 karahi so far instead of 100. 75 × 0.5 = 37.5 kg short, Rs 63,750. "Copied from 28 Dec" does not say that the day was half over.
**New text (O-4, after "the same weekday last week"):** "(only business days that are closed; an open one is passed over like a day without a sale)".

### 9. O-6: cooked waste is dropped, or taken off twice
**O-6, T-2 · 8A · Spec:46, :49**
Two cases of finding 6 are left.
*(a) Not included:* raw chicken was counted on Sunday, 20 kg; the marinated one was not. On Monday 6 kg is marinated and thrown away. The prepared item is "not included", so its waste is left out: there 20, real 14. Its **sales** are taken off all the same, so the two halves of one sum follow different rules. 6 kg short, Rs 10,200.
*(b) Included:* raw counted at 22:00 (10 kg), 6 of 10 kg marinated thrown away at 22:30, marinated counted at 23:00 (4 kg). "After that count" is the raw count: 10 + 4 − 6 = 8; real 14.
**New text (O-6, "less the raw part … that is included"):**
> less the raw part (`explodeStockItem`) of **every** cooked waste: of a prepared item that is included, what was thrown away after **its own** count; of one that is not included, after the raw item's count

### 10. O-18, O-24: goods that come early move the rest to an earlier day
**O-18, O-24, T-11 · 8B · Spec:73, :79**
"`rest` … absent = tomorrow", for every rest of the order, whatever its day was.
*Example:* order 44: 12 kg due Friday. On Monday Karim brings 7. The rest, 5 kg, is now due Tuesday. From Wednesday on it is late, red and not on the way; Friday's sum orders the 5 kg again: Rs 8,500 too much.
**New text (O-18):** "absent = tomorrow, or the order's own day when that is later; each order its own." **O-24:** "preset tomorrow, or the order's own day when that is later".
**T-11, add:** "7 of 12 on Monday for Friday: the rest stays on Friday".

### 11. O-20, O-37: goods called "separate" get no order and count as ordered before
**O-20, O-23, O-37 · 8B · Spec:75, :78, :99**
O-20 makes the order "without `purchase`". "No, it is separate" sends `purchase: { separate: true }`, so by the text no order is made: this breaks R20 and PO-14. O-37 then counts the delivery ("carry `purchase` or `after`") among those with an order before.
*Example:* 50 deliveries, 12 without an order before, 5 of them after the tap "Without an order". The owner reads "7 without an order before".
**New text (O-20, first sentence):** "`ReceiveGoods` without `purchase.orders` (no `purchase`, or `separate`) makes the order in the same event." **O-37:** "Counted: deliveries that stand, a corrected one once, and carry `purchase.orders` (with an order before) or `after` (without)."
**T-13, add:** "`separate` makes one too, and counts among the 12".

### 12. O-14, O-21: a closed line has "rest 0", so late goods do not find it
**O-14, O-18, O-21 · 8B · Spec:65, :73, :76**
R24 can be picked now, but `rest` is "0 when closed", the form fills in "every line's rest", and O-21 fills "each up to its rest".
*Example:* order 41: 12 ordered, 10 came, 2 closed as "had none". Order 46: 5 kg open. Karim brings 7 kg for both. By the text 41 takes 0, 46 takes 5, and "what is over goes to the last": 46 reads "2 kg more", 41 "did not come 2" for ever. With 41 alone picked, the form opens empty.
Also "did not come in full" lists lines closed with `came`: on the first days of 8B every order that 8A closed that way is offered again.
**New text (O-21, add):**
> For a picked order the rest is `ordered − arrived` **also on a closed line** (not one closed with `came` or `declined`); the form fills that in and the goods fill it.

**O-18, instead of "with a line that did not come in full (R24)":** "with a line closed short (reason other than `came` or `declined`; R24)".
**T-11, add** the example.

### 13. §8: the screens file still says what v0.2 took out
**§8 · 8A and 8B · Spec:148**
"Exact texts and example data" are in `docs/plans/15-purchase-orders-screens.md`. That file was last changed at 23ca17fdf, before review 1, and the next step is to draw pictures from it. It contradicts the spec:

| Where | Says | Spec |
|---|---|---|
| P8-1 | the plates in full; no question "Is it order 41?", no "Look and write", no "used: not known", no stale-day line, no "Enough (31)" | O-6, O-12, S-1 |
| P8-3 | "proposed 24 kg" on the 12 kg card; no "Comes after you need it" | O-9 |
| P8-4 | "Approve · Decline"; four tabs | O-10: three ways to send, and Decline |
| P8-8 | "Rs 550 more to pay"; "Write only what is different"; no weights-then-bill step; no closed orders | O-18, O-19: "a difference of Rs 550" |
| P8-9 | "Reduce more?"; all bad without "write it as a bill" | O-28, O-26 |
| P8-12 | "Open the join" | O-33, review 1's texts |

*Example:* the owner approves "Rs 550 more to pay" on a bill that is Rs 1,150 smaller.
**New text (§8, first sentence):** "Exact texts and example data: `docs/plans/15-purchase-orders-screens.md`, **brought to v0.2 first** (the texts of review 1 and of review 2 included); where the two disagree, this spec holds."

## MINOR

**14. I-1 (8A, Spec:109): "a *daily* item" leaves out prepared items.** Built as `is_a_item`, a day whose first count is marinated chicken carries no `required_set`; `IN_COOKED_SET` is then false and the count folds as a raw one (`projections/inventory.ts:405`, `item-steps.ts:10`), and differently after the set is there: live ≠ recompute. *New text:* "on the day's first count of an item that is **not** a weekly one (a daily item or a tracked prepared one), on that item's own event".

**15. O-12 (8A, Spec:62): "after the order was sent" when there are two versions.** Order 41 sent at 09:00, 12 kg came at 10:00, changed at 11:00 without an answer (8A does not know that goods came): nothing came after 11:00, so no question, and 12 kg counts twice. *New text:* "after the order was **first** sent"; §5: `sent_at` = `first_sent_at` + `first_sent_seq`.

**16. O-9 (8A, Spec:55): "Comes after you need it" stands on every ordinary order.** With a day open the *first day* is today (O-4); lead time 1 gives tomorrow. Monday 16:00, due Tuesday: warned. *New text:* "when that is after the first **whole** day bought for".

**17. §6 (8A, Spec:138): the kept answer can be old without a new `seq`.** The rest of today shrinks with the clock, and at midnight an order due Monday becomes late: asked at 23:50 and again at 09:00 with no event between, 12 kg is still on the way. *New text:* "the parts read from the store are kept until the `seq` of their sources, the applied config or the calendar date changes; the rest of today and what is on the way are worked out at every read".

**18. O-9, §5, §6 (8A): what a builder has to guess.** *New text (O-9):* "`lines: [{ order_line_id, stock_item_id, qty, proposed_qty | null, rate_minor?, rate_per? }]`, one line per item (else `400`), `qty` 1 – 10⁹ in the stock unit, `rate_per` `kg` | `l` | `piece` (given exactly when there is a rate); a line's amount is `divRound(qty × rate, 1000 or 1)`, and the total, the paper and the limit of O-10 are the sum of these. `due_date` is today or later, else `400` (an order that waited past its day gets a new one)." *§6, `order-needs`, add:* "the questions of O-12 (order, line, delivery, amount, time), the lines that wait for approval".

**19. O-14, O-20 (8B, Spec:65, :75): the highest "made afterwards" number is stored nowhere.** No row in the order tables, so the next number means a search through all receipts; read only from deliveries that stand, an undone order 43 gives 43 away a second time. *New text (§5, hub 8A):* "`purchase_number (one, last_no)`, raised by `PurchaseOrderSent` and by `GoodsReceived.after`, never lowered".

**20. O-31, §5 (8B, Spec:89): `rest_other` has no amount.** 2,600: tomatoes 1,000 joined, 1,600 "not goods". The tomato delivery is undone and written again: 1,000 is free, but the entry is still marked "the rest is not goods" and stays out of the list. *New text:* "`rest_other` stores the amount left at that moment; what is left = spent − standing parts − that amount". And §5: "`PettyCashJoined` carries the entry's spent amount and its date: 14's projection reads no `petty_cash` row, which in a rebuild is already at its end".

**21. O-26 (8B, Spec:81): one item all bad and charged, the others good.** Chicken 4 kg all bad, Rs 6,800 taken; oil good, Rs 5,200. Chicken has no line, so Rs 6,800 has no place: without a paper total the debt is 5,200. *New text:* "`charged` needs a good line of the same item (else `400`). An item with nothing good left that was charged: its money is a typed bill (14 P-15), as when all is bad, and the bill total here is without it. The one at the door may lack the Suppliers screen: the text then says who can write it." Also: "in the command `refused` has `unit_name, qty_num, qty_den` like a line; the hub works out the stock units".

**22. O-29 (8B, Spec:84): the supplier of a delivery with an order is changed.** 14 P-17 moves 12 kg, wrongly written for Karim's order 41, to Bilal. Order 41 stays full; Karim's 12 kg is not on the way and is ordered again (Rs 20,400). *New text:* "When a delivery comes to another supplier (14 P-10, P-17), it no longer fills an order of the old one; that rest is open again. 15's projection reads `DeliverySupplierChanged` too."

**23. O-29 (8B): a delivery "made afterwards" that is corrected onto order 41** "keeps `after`" and also gets `purchase`: both numbers, and it is counted twice in O-37's rule. *New text:* "`purchase.orders` in the replacement takes `after` away; `separate` gives a delivery with orders a new `after`."

**24. T-14 (8B, Spec:182): "Reduce asks"** against O-28 "A sentence, no extra tap". *New text:* "Reduce says it".

## Can 8A be built and tested alone?

Yes, after 1, 2, 4 to 9, and 14 to 18. Nothing in 8A needs a field, table or event of 8B. The build order is right: cloud before hub, weekly count before `order-needs`, approval last. If the approval slips, 5 and 6 slip with it. Tables, events, rights and errors of 8A are complete, except for the payload in 18.

## Checked and sound

- O-5: 24, 16, 0, 34,800. O-19: 550. O-24: 11.8 and 11.7. O-27: 2,267 and 1,700.
- O-6's place of a late count, of an "already counted" delivery and of a weekly count that the day's set clears afterwards: `order-needs` reads counts and moves, not the fold state, so `CLEAR_NOT_HELD` does not touch it.
- O-32: the weight through reduction, correction, move, undo and join in any order; a reduction after a join gives an advance, which is right, because the money was paid. `settleBills` takes the new kind as it is (it has a `bill_id`).
- O-31: two people with one entry, two entries on one bill. O-34 as `change()`, not `move()`.
- O-30 to O-34 write no shift event, so the drawer, X and Z do not move.
- O-22, and the repeat of a lost answer in O-9.

## Business questions

**None.** 6 follows from R8 and R18: goods the supplier was told of are on the way.

## Findings that change a screen

2 (stale day still shows "still today"), 3 (the question stays in 8B, also before "It came"), 5 ("waits for approval" beside the sum), 6 (text when a change is refused), 10 (preset day of the rest), 12 (closed lines filled in), 13 (the whole screens file), 16 (fewer warnings), 21 (text at the bad goods).

## Not verified

- Nothing was run: no test, build or timing. All numbers were worked out by reading.
- The cloud side, the owner-day push and the owner app were not read; O-37 was judged from the spec only.
- That `costLines` is fast enough for the open bills inside the 200 ms of §6.
- X, Z and the petty cash report were not read line by line.
- Printing, copying over plain HTTP, and the Urdu.
