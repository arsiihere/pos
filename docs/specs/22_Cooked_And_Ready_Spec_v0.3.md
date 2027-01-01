# 22 Cooked and ready: module spec

| | |
|---|---|
| Module | 22: Part 3 of "Order changes" |
| Version | **v0.3 DRAFT, waits for the owner** (2027-01-01); two hostile reviews, every finding answered (`docs/reviews/20-22_order_changes_reviews.md`) |
| Tier | T2 |
| Extends | 01a v2.29 (S14, S32, S41 to S46), 01c v1.8 (V5, V12, V20), 02b v1.0.77, 02q v1.2, 03a v1.2.30 (§3.7), 03b v1.0.54, 04 v1.0.19 (`moved`), 08 v1.4.12 (C13, C16), 21 v0.3 |
| Examples | invented |
| **Build** | **after the kitchen round of the other lead is on `main`** |

## 1. What exists and what is new

Exists: a count per stock item, "add" and "set" on the admin page, the reservation inside the one write at Send, pieces that go out from stock first **piece by piece** (5 naan, 3 there → 3 from stock, 2 cooked), back to stock when a dish is cancelled, release at the close.

New: an easy switch per dish, "+10" in the kitchen, the green sign, age, throwing away with its cost, one row for a mixed dish, leftovers at the close, plates of the day that do not look like missing flour.

**Ready food**: cooked pieces of a dish that stand and wait. **Box**: where they stand, one per dish. **Kept ready**: a dish with the switch on.

## 2. Rules

- **K-1 Off until set.** The owner switches a dish on: "Can be kept ready", and "good for … minutes" (5 to 1,440). Any restaurant, any dish sold by the piece: roti, samosa, fried chicken, boiled eggs. Not for dishes sold by weight, and not for deals (their dishes can be). A size is a dish of its own. Without the switch everything is as today, also for prepared items that already use the count.
- **K-2 No other set-up.** The switch creates the hidden stock item, one piece per piece, and "cook fresh when empty". Time to hand out: 0 minutes ("comes at once"); the owner may set minutes for warming up at a station that cooks one by one. At an oven or tandoor ready pieces take no place and no round. The switch is there only for a dish that draws on no prepared item; otherwise it is grey with the reason ("This dish already uses the count of Samosa"): such an item may be shared, and the nightly count of 08 counts it. One dish, one box. It works **from the next day on** when a day is open (draws are frozen at Start day, V20); the page says so.
- **K-3 "+ Extra made".** On the kitchen screen and the Pass: one button, a sheet with this station's kept-ready dishes, each with **+5 +10 +20** and − / +. Two taps. On the Pass all stations. 1 to 200 at once. The words: "made extra, not for an order".
- **K-4 Waiting orders first, if the cook does not see them yet.** New pieces first go to orders whose time at this station has not come (as today), in their order. The answer says it: "10 made. 4 went to waiting orders, 6 are ready." A ticket the cook already sees takes none: those dishes are the cook's own work, "extra" is what is left after them. The sheet says so when such tickets exist: "5 Roti on the screen are not counted in."
- **K-5 Wrong tap:** "Undo" for 30 seconds takes back **all** pieces of that tap. Dishes that were promised some and are not begun go back to "to cook" and are planned again, newest first, as a recount does today; the screen says "4 go back to cooking". Only pieces an order has really got stop it: "2 are already out: type the right number." Later **"Wrong number?"**: the sheet shows "10 there · 4 promised · 6 free", the cook types how many **stand there**, up or down. It is a correction, not waste, and is logged as such.
- **K-6 The sign.** Everywhere staff takes an order (menu tile, sizes, a deal's choice, quick add, delivery call, counter): green "**12 ready**, comes at once". The number is what is free, without what is in this cart. 0 → no sign, the normal time. In the cart: "3 at once · 2 at 8:20". Another tablet's cart is not taken off: what counts is who sends first, and Send answers with what really came from the box.
- **K-7 Never on the guest's page.** The QR page shows no number, no "ready", and the dish's **normal** time, so nobody can read the box from it. The guest's order still takes from the box.
- **K-8 Ready first, oldest first.** An order takes from the box as far as it goes, the rest is cooked. **Not for later:** a round on hold takes nothing until it is sent; an order with a pickup or delivery time further away than "good for" minutes takes nothing and is cooked fresh, also when new pieces are made (K-4); an order without such a time always takes (new, for kept-ready dishes only: today both take at once, 03a PK-8). "Oldest first" is how the system reckons; the screen says "Take the oldest first".
- **K-9 A dish with a wish is cooked.** A kitchen note or any choice that is not the standard one ("extra crisp") → not from the box. An extra that is a dish of its own does not count as a wish.
- **K-10 One row.** "5 Roti · **3 ready** · 2 to cook", on the kitchen screen, the Pass and the waiter's sheet; the kitchen slip: "5 ROTI (3 READY, COOK 2)". Start counts for those to cook; one Done finishes the row. All five from the box: "5 Roti · take from the box", Done only. A meal served together waits for the cooked ones, as today; the waiter may bring the ready ones first (existing "drinks first" choice does not change).
- **K-11 How long.** Each entry keeps the time it was made. The sheet shows "12 ready · oldest 35 min". After the owner's minutes: orange on the kitchen screen and the Pass, "8 Roti have stood for 62 min", with **Throw away** and **Still good**. "Still good" asks again after the same number of minutes. A reminder is no alarm: no sound more than once, nothing blocks.
- **K-12 Until somebody decides, pieces over the time are still given out** (question 3).
- **K-13 Throw away** asks how many (all old ones are filled in). It takes them out of the box and writes them as waste with the cost of the recipe, in one step. Pieces that are only promised to a dish not begun may go too: that dish goes back to "to cook", planned again, and the sheet says it first: "4 of these were for T4: they will be cooked." Pieces an order has really got are not thrown away from here. No recipe: the number is written, cost "not known".
- **K-14 Cancelled and wrong dishes.** When a dish is cancelled and is **done, unchanged and never left the kitchen**, the sheet offers "Put it with the ready ones", chosen already for a kept-ready dish. Its age counts from when it was **made**: a piece from the box keeps the age it had there, a cooked one counts from its Done. In the middle of cooking: after Done the kitchen adds it with "+". What stood on a guest's table does not come back (question 4). The bill of the cancelled dish is 04's as today.
- **K-15 The end of the day.** Close the day lists what is left: "12 Roti, 4 Samosa". What may not be kept overnight is written as waste "left at close" by the close itself, with its cost; nobody has to tap, nothing blocks (question 5). A dish with the owner's second switch "may be kept for tomorrow" stays, with its age.
- **K-16 The stock sheet is right.** What is made is used flour, sold or not: §3. Without this, 60 roti made and 48 sold would show flour of 12 as missing.
- **K-17 Who.** On a kitchen screen nobody signs in: the log names the screen ("Tandoor screen"), as with Start and Done. On the Pass the person. The right comes from the screen: new permission `handle-ready-food`, given by Pass and Manager tools (21 R-23's way); a kitchen screen may do it for its own station.
- **K-18 Log:** made, undone, corrected, thrown away, still good, left at close; who or which screen, how many, cost.
- **K-19 No connection:** the button is grey with the reason. A tap whose answer was lost is sent again with the same id; ten stay ten.
- **K-20 Selling switch off, station paused:** no sign, nothing is given out; the box stays and its clock runs.

## 3. Cost and stock

- **C-1** A piece from the box counts its full recipe when it is sold, as today (C16). Making extra books **nothing**, so nothing counts twice.
- **C-2** Thrown away or left at close: the day's usage gains `recipe × pieces`, group `ready_waste`, valued like the waste of a cancelled dish.
- **C-3 The box is used flour, at every moment.** What was used up to a moment = the sales and waste up to it (as today) **+ recipe × the free pieces in the box then − recipe × the free ones when the day began**. Free, not "there": a promised piece already counts as sold from the moment its order was sent. The moment is the close, and also each **count** of a raw good during the evening: 12 roti made at 9, flour counted at 10, the 12 written off at 11:30 → at 10 they already count as used, at 11:30 nothing is added after the count. Nothing is missing and no row says "used after the count". The same for pieces made before the count and sold after it, and for pieces kept overnight.
- **C-3a** One recipe for the sale and the box: the day's. So a piece made at Rs 8 and sold the next day at Rs 10 makes no usage out of nothing.
- **C-4** Cancelled → box: nothing until it is sold or thrown away (C13, as today).
- **C-5** Corrected down: not waste, so the goods stand as missing on the sheet, on purpose; corrected up: as made now. The log has both.
- **C-6** Owner app: in the waste list with item, number, rupees, reason "stood too long" or "left at close".

Example. A roti's recipe costs Rs 8. Made extra: 60. Sold from the box: 44. Cancelled and back: + 1. Thrown away at 9: 5. At the close: 60 + 1 − 44 − 5 = **12**. Waste: 17 × 8 = **Rs 136** on the owner's phone. Flour used in theory: cooked to order + 44 sold + 17 waste = 61 for 60 made and 1 cancelled. Nothing missing.

## 4. Mechanism

- **Cloud:** `menu_items` + `keep_ready_ms INT NULL`, `keep_overnight BOOLEAN`, `ready_stock_item_id`; switching on creates the stock item in the same transaction. Snapshot: optional `ready: { keep_ms, overnight }` on an item, absent when off.
- **Engine** (03a §3.7; the largest piece of this part, with property tests of its own): a from-stock line of a kept-ready dish with hand-out time 0 books no slot and joins no load, at every station type; its time is its group's. `ItemAdded` + optional `ready: { keep_ms }` copy; for K-9 the build leaves the draw out. `isTracked`, `isCandidate`, `checkProgram` (a batch station without a stock program) and `reserveStock` (K-8 "not for later", at Submit and at `HeldOrderSent`) learn this case. One test for "not for later" in both `reserveStock` and `isCandidate`: `pickup_at_ms − now > keep_ms`.
  **A promise given back** (K-5, K-13) is more than today's recount, which only frees dishes the kitchen does not see yet: `StockReleased`, then `ReadyTakenOut`, whose fold plans the stations again. A dish not seen yet gets a normal place; a dish already on the screen and not begun gets a booking from now (the earliest free place) and its row turns to "to cook"; its new time goes to the waiter like any other late change.
  **A held round** takes its pieces at the send: `StockReserved` stands **before** `HeldOrderSent`, the promised time is worked out on the state after it, inside the one helper both senders use (send by hand or at the payment, and the paid delivery). State version + 1, replay list + `ReadyTakenOut`.
- **Events**, stream `stock`. No second way to add: today's `StockAdded` and `StockSet` (when nothing was counted today; otherwise a first cancelled dish would be invisible, as now) get one optional field `ready: { batch_id, made_at_ms, source: 'made' | 'cancelled' | 'correction', station_id | null }`. A cancelled dish keeps its one path, 04's `ItemMovedToStock`, whose stock event carries the field (`StockSet` when this dish was not counted today, `StockAdded` else): one piece cancelled is one piece in the box. New: `ReadyTakenOut` v1 `{ stock_item_id, item_id, quantity, reason: 'undo' | 'too_old' | 'correction' | 'left_at_close', batch_id? }` (folded as a negative add, like `StockTransferredOut`), `ReadyStillGood` v1 `{ stock_item_id, until_ms }` (screens only).
- **Hub projection `ready_food`:** one row per `batch_id` with what is left, reduced oldest first by `StockConsumed` and `ReadyTakenOut`; and which batch each dish's pieces came from (K-14's age). Whole-append statement pins **+ 1**. It can be built again. Ages are read from here, never from the engine.
- **Commands**, online only, all through the one writer: `AddReadyFood { item_id, quantity }`, `UndoReadyFood { batch_id }`, `CorrectReadyFood { item_id, there, seen }`, `ThrowReadyFood { item_id, quantity, seen }`, `KeepReadyFood { item_id }`. `there` and `seen` are pieces **standing there** (free + promised), the number the cook can count. Another one now → `409 READY_CHANGED { there, promised }`, the sheet shows the new number. Each of them gives back promises newest first when the free pieces do not suffice. Station sessions: own station only.
- `SetPrecookedStock` and `AddPrecookedStock` go on for other prepared items and refuse kept-ready ones, so that there is one door.
- Reminder (K-11): computed by the screens from `oldest_made_at` and the server's clock; no timer event, so a replay stays the same.
- Stock frames also go to kitchen screens, for their own station's dishes only.

| Error | When |
|---|---|
| `409 READY_CHANGED { there, promised }` | `seen` is not true any more, or fewer pieces there than asked for (also Undo after an order got some) |
| `422 READY_NOT_KEPT { item_id }` | the dish is not kept ready today |
| `CONFIG_REFERENCE_INVALID` (existing) | the switch on a dish K-2 does not allow |
| existing | `BUSINESS_DAY_NOT_OPEN`, `VALIDATION_FAILED`, `PERMISSION_DENIED` |

## 5. Screens

Pictures 13 to 19. Look and place on the kitchen screen and the Pass follow the other lead's new round; the pictures show the content.

| English | Urdu (to confirm) |
|---|---|
| + Extra made | + اضافی بنایا |
| Made extra, not for an order | اضافی بنایا، کسی آرڈر کے لیے نہیں |
| 12 ready, comes at once | 12 تیار، فوراً آئے گا |
| 3 ready · 2 to cook | 3 تیار · 2 بنانے ہیں |
| Take from the box | تیار میں سے لیں |
| oldest 35 min | سب سے پرانا 35 منٹ |
| 8 Roti have stood for 62 min | 8 روٹی 62 منٹ سے پڑی ہیں |
| Throw away | پھینک دیں |
| Still good | ابھی ٹھیک ہے |
| Wrong number? | تعداد غلط ہے؟ |
| 10 there · 4 promised · 6 free | 10 موجود · 4 آرڈر کے لیے · 6 فری |
| 4 go back to cooking | 4 دوبارہ بنانے میں گئے |
| Put it with the ready ones | تیار کے ساتھ رکھ دیں |
| 10 made. 4 went to waiting orders, 6 are ready. | 10 بن گئے۔ 4 انتظار والے آرڈر میں گئے، 6 تیار ہیں۔ |
| Can be kept ready · Good for … minutes | تیار رکھا جا سکتا ہے · … منٹ تک ٹھیک |
| May be kept for tomorrow | کل کے لیے رکھ سکتے ہیں |
| Left at close | دن کے آخر میں بچا |

## 6. Hard cases

| Case | What happens |
|---|---|
| Two waiters send 8 roti each, 12 ready | the first gets 8, the second 4 and 4 cooked; both are told at once |
| Two screens tap +10 for the same roti | two entries, 20; each has its Undo |
| Order cancelled before Done, pieces came from the box | they go back with their old age |
| Dish moved to another table, or packed (21) | keeps its pieces |
| Deal with 2 roti per deal, 3 ready, 2 deals | pieces as far as a deal's whole part fits: 2 from the box, 2 cooked |
| Order for 9 PM, 20 roti there at 7, good for 60 minutes | takes none, is cooked for 9 |
| Order for 7:40, the same box | takes them |
| Round on hold | takes pieces only when sent |
| +10 by mistake, 4 already promised, Undo | all 10 go, the 4 are cooked |
| 8 are too old, 4 of them promised to T4 | all 8 go to waste, T4's 4 are cooked |
| Return and remake | the remade dish is cooked, never from the box |
| Hub restarts | same pieces, same ages |
| Clock changed | ages by the hub's clock; never below 0 |
| Owner switches the dish off in the evening | works as before until the close; the close writes what is left |
| Count goes down by 08's daily count | 08 counts raw goods and mixes; the box is never one of them (K-2) |
| 18 (batches) | a batch is a mix by weight; the box is finished dishes by the piece. Two words, two buttons |

## 7. Rows for other specs (task 1 of the build)

01a, 01c, 02b (K-6, K-9), 02q (K-7), 03a, 03b, 03c (K-10), 04 (K-14), 05 (close list), 05a and 01b (`handle-ready-food`), 07 and 08 (§3; also the order list, `purchase/queries/order-needs.ts`, which reads "used after the count" and keeps a day cache), Foundation §4.2 and §6.2.

## 8. Tests

Property: made + back − given − taken out = there, for random days, after replay too; the box is never below 0; ages never younger than the real oldest piece. The sheet with and without kept pieces equals a count by hand (§3's example), with the raw good counted before, between and after making, selling and throwing away. One cancelled piece adds exactly one. No promise is left without a piece behind it; each dish given back has a place and a time, seen by the kitchen or not. Four sent before a count and handed out after it count once. Races of two sends, of Throw and Send, of Undo and Send. Every row of §6. Guest page: the same bytes with 0 and with 50 ready. Off: golden day unchanged. Browser: made, sold mixed, old, thrown away, close; kitchen screen, Pass, order tablet, phone, English and Urdu.

## 9. Not in this version

A plan that says when to make extra; scales or sensors; boxes in several places; moving ready food to another branch.
