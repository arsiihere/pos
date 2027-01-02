# 22 Cooked and ready: module spec

| | |
|---|---|
| Module | 22: Part 3 of "Order changes" |
| Version | **v0.4, in review** (2027-01-02): the owner's decisions are settings now (§0, spec 23). v0.3: two hostile reviews (`docs/reviews/20-22_order_changes_reviews.md`) |
| Tier | T2 |
| Extends | 01a v2.29 (S14, S32, S41 to S46), 01c v1.8 (V5, V12, V20), 02b v1.0.77, 02q v1.2, 03a v1.2.30 (§3.7), 03b v1.0.55, 04 v1.0.19 (`moved`), 08 v1.4.12 (C13, C16), 21 v0.4, 23 v0.2 |
| Examples | invented |
| **Build** | last, after Part 2 with its kitchen screens |

## 0. The principle (owner, 2027-01-02; the same words in 20, 21 and 22)

**Every business decision is a setting with a sensible default.** Levels: restaurant, branch, category, item; **the nearest one wins**. Nobody has to open a setting: the defaults work. **Fixed in code is only the safety of money and data:** nothing lost, nothing doubled, everything in the log, a paid bill never changed silently. Dishes, numbers and examples in this spec are examples, never rules. How settings are stored, found and shown: **spec 23**.

| Setting of this part (restaurant, branch, category, item) | Choices | **Default** | Rule |
|---|---|---|---|
| Can be kept ready | no · yes | **no** | K-1 |
| Good for | minutes, hours or days (1 minute to 365 days) | asked when switched on; **60 minutes** is filled in | K-11 |
| Measured in | pieces or portions · kg · litres | **as the dish is sold** | K-2a |
| When the time is over | ask · stop giving out · write as waste | **ask; still given out, with a warning** | K-12 |
| Never given out after | off · a time | **off** | K-12a |
| At the day close | keep with its age · ask for a count · waste | **keep while its time is not over, else ask** | K-15 |
| When none is left | cook fresh · sold out | **cook fresh** | K-2 |
| A dish with a note or a special choice | cook it · take a ready one | **cook it** | K-9 |
| Cancelled or returned food becomes ready food again | never · if it did not leave the kitchen · also from the table | **if it did not leave the kitchen** | K-14 |
| … and needs an OK | no · yes, and by which roles | **no** | K-14 |
| Number buttons | one to four numbers | **5 10 20** pieces; **0.5 1 2** kg or litres | K-3 |
| Where "+ made" stands (restaurant, branch) | kitchen screen · Pass · counter · order tablets | **kitchen screen and Pass** | K-3 |

## 1. What exists and what is new

Exists: a count per stock item, "add" and "set" on the admin page, the reservation inside the one write at Send, pieces that go out from stock first **piece by piece** (5 naan, 3 there → 3 from stock, 2 cooked), back to stock when a dish is cancelled, release at the close.

New: an easy switch per dish or category, "+10" in the kitchen, the green sign, age, throwing away with its cost, one row for a mixed dish, leftovers at the close, plates of the day that do not look like missing flour.

**Ready food**: what is made and waits to be sold: pieces, portions, kilos or litres ("pieces" below stands for all of them, unless K-2a says more). **Box**: where they stand, one per dish. **Kept ready**: a dish with the switch on.

## 2. Rules

- **K-1 Off until set.** The owner switches a dish or a whole category on: "Can be kept ready", with "good for" (1 minute to 365 days). Any business, any dish: bread, samosa, pizza slices, a pot of curry, rice, sauce, cakes, closed bottles. Not for deals (their dishes can be). Without the switch everything is as today, also for prepared items that already use the count.
- **K-2 No other set-up.** The switch creates the hidden stock item. When none is left: cook fresh, or "sold out" for a business that bakes in the morning and not on order. Time to hand out: 0 minutes ("comes at once"); the owner may set minutes for warming up at a station that cooks one by one. At an oven or tandoor ready pieces take no place and no round. The switch is there only for a dish that draws on no prepared item; otherwise it is grey with the reason ("This dish already uses the count of Samosa"): such an item may be shared, and the nightly count of 08 counts it. One dish, one box; the sizes of one dish may share one (K-2a). It works **from the next day on** when a day is open (draws are frozen at Start day, V20); the page says so.
- **K-2a Pieces, portions, kilos, litres.**
  - A dish sold by the piece is counted in pieces; where the owner sells plates the word is "portions".
  - A dish sold by weight or volume is counted in kg or litres, to the gram or millilitre.
  - **Sizes from one pot:** the sizes of one dish may share one box in kg or litres; the owner types once what each size takes ("Half 0.5 kg, Full 1 kg"). Then 3 kg there = 6 half or 3 full, and the sign on each size says its own number. Cost and flour (§3) of what stands in such a box go by one size, the one with the most; the sale counts its own recipe as always.
  - **A weight is not divided.** 1.5 kg ordered and 1 kg there: nothing is taken, 1.5 kg are cooked, the order taker reads "1 kg ready, not enough for 1.5". A pot is one dish on the plate; pieces are divided, a weight is not.
  - **Weighed in the kitchen:** before the weight is known nothing can be taken. When it is typed and the dish is not begun and the box has that much, the sheet has the tick "from the ready ones", on. Off, or begun → cooked.
  - A rest below the smallest thing that can be sold from it stays there until somebody throws it away or corrects it; the sign is then off.
- **K-3 "+ Extra made".** One button, a sheet with the kept-ready dishes of this place, each with its number buttons (**+5 +10 +20** until the owner changes them) and a field for any number. Two taps. A kitchen screen shows its own station's dishes, the others all. Places: kitchen screen and Pass; a business without them (a bakery, a bar) puts the button on the counter or the order tablets. 1 to 9,999 pieces, up to 999 kg or litres at once. The words: "made extra, not for an order".
- **K-4 Waiting orders first, if the cook does not see them yet.** New pieces first go to orders whose time at this station has not come (as today), in their order. The answer says it: "10 made. 4 went to waiting orders, 6 are ready." A ticket the cook already sees takes none: those dishes are the cook's own work, "extra" is what is left after them. The sheet says so when such tickets exist: "5 Roti on the screen are not counted in."
- **K-5 Wrong tap:** "Undo" for 30 seconds takes back **all** pieces of that tap. Dishes that were promised some and are not begun go back to "to cook" and are planned again, newest first, as a recount does today; the screen says "4 go back to cooking". Only pieces an order has really got stop it: "2 are already out: type the right number." Later **"Wrong number?"**: the sheet shows "10 there · 4 promised · 6 free", the cook types how many **stand there**, up or down. It is a correction, not waste, and is logged as such.
- **K-6 The sign.** Everywhere staff takes an order (menu tile, sizes, a deal's choice, quick add, delivery call, counter): green "**12 ready**, comes at once". The number is what is free, without what is in this cart. 0 → no sign, the normal time. For a weight: "**2.4 kg ready**". In the cart: "3 at once · 2 at 8:20". Another tablet's cart is not taken off: what counts is who sends first, and Send answers with what really came from the box.
- **K-7 Never on the guest's page.** The QR page shows no number, no "ready", and the dish's **normal** time, so nobody can read the box from it. The guest's order still takes from the box.
- **K-8 Ready first, oldest first.** An order takes from the box as far as it goes, the rest is cooked. **Not for later:** a round on hold takes nothing until it is sent; an order with a pickup or delivery time further away than "good for" takes nothing and is cooked fresh, also when new pieces are made (K-4); an order without such a time always takes (new, for kept-ready dishes only: today both take at once, 03a PK-8). "Oldest first" is how the system reckons; the screen says "Take the oldest first".
- **K-9 A dish with a wish is cooked**, by default: a kitchen note or any choice that is not the standard one ("extra crisp") → not from the box. With "take a ready one" (a bun "cut in half", a coffee cake "with fork") it is taken, and the note stands on the row as always. An extra that is a dish of its own does not count as a wish.
- **K-10 One row.** "5 Roti · **3 ready** · 2 to cook", on the kitchen screen, the Pass and the waiter's sheet; the kitchen slip: "5 ROTI (3 READY, COOK 2)". Start counts for those to cook; one Done finishes the row. All five from the box: "5 Roti · take from the box", Done only. A meal served together waits for the cooked ones, as today; the waiter may bring the ready ones first (existing "drinks first" choice does not change).
- **K-11 How long.** Each entry keeps the time it was made. The sheet shows "12 ready · oldest 35 min". Long times read in hours and days ("oldest 2 days 3 h"). After the owner's time: orange on the kitchen screen and the Pass, "8 Roti have stood for 62 min", with **Throw away** and **Still good**. "Still good" asks again after the same time, for a time of more than a day after one day. A reminder is no alarm: no sound more than once, nothing blocks.
- **K-12 When the time is over,** the setting decides. **Ask** (default): orange, the two buttons, and until somebody decides the pieces are still given out. **Stop:** the old pieces are not given out and not in the sign; they stand in the sheet as "3 stopped" until Throw away or Still good. **Waste:** the hub writes them as waste by itself, reason "too old". Only free pieces are stopped or written off: what is promised to an order goes out with it.
- **K-12a The last limit** ("never given out after"), where set: from then on as "stop" whatever K-12 says, and there is no "Still good" any more. It is never shorter than "good for".
- **K-13 Throw away** asks how many (all old ones are filled in). It takes them out of the box and writes them as waste with the cost of the recipe, in one step. Pieces that are only promised to a dish not begun may go too: that dish goes back to "to cook", planned again, and the sheet says it first: "4 of these were for T4: they will be cooked." Pieces an order has really got are not thrown away from here. No recipe: the number is written, cost "not known".
- **K-14 Cancelled and wrong dishes.** When a dish is cancelled and is **done, unchanged and never left the kitchen**, the sheet offers "Put it with the ready ones", chosen already for a kept-ready dish. Its age counts from when it was **made**: a piece from the box keeps the age it had there, a cooked one counts from its Done. In the middle of cooking: after Done the kitchen adds it with "+". **Setting:** never → no offer; **if it did not leave the kitchen** (default) → as above; **also from the table** → the return sheet offers it too, for a dish that was served or given out, not chosen by itself: a closed bottle yes, a plate no. Its age runs on from when it was made; older than its time → K-12. With "needs an OK" the person confirms who has the role, else a request goes to them (01d), and until the yes the dish is out of the box. The bill of the dish is 04's as today. A dish that is not kept ready is never offered.
- **K-15 The end of the day.** Close the day lists what is left: "12 Roti, 4 Samosa". By the setting: **keep** = stays with its age, for as many days as it is good; **ask** = the list has a field "how many stand there?" and Keep / Throw away for it; **waste** = written as waste "left at close" by the close itself. **Default:** what is still in its time is kept without a question, what is over it is asked. **The close never waits for it:** a question nobody answers leaves the food there with its age, orange, and it is asked again at the next open. The clock runs while the day is closed; what becomes too old meanwhile is stopped or written off when the day opens, on the new day.
- **K-16 The stock sheet is right.** What is made is used flour, sold or not: §3. Without this, 60 roti made and 48 sold would show flour of 12 as missing.
- **K-17 Who.** On a kitchen screen nobody signs in: the log names the screen ("Tandoor screen"), as with Start and Done. On the Pass the person. The right comes from the screen: new permission `handle-ready-food`, given by Pass and Manager tools, and by the counter and the order screens where the owner put the button there (21 R-23's way); a kitchen screen may do it for its own station.
- **K-18 Log:** made, undone, corrected, thrown away, still good, left at close; who or which screen, how many, cost.
- **K-19 No connection:** the button is grey with the reason. A tap whose answer was lost is sent again with the same id; ten stay ten.
- **K-20 Selling switch off, station paused:** no sign, nothing is given out; the box stays and its clock runs.

## 3. Cost and stock

- **C-1** A piece from the box counts its full recipe when it is sold, as today (C16). Making extra books **nothing**, so nothing counts twice.
- **C-2** Thrown away or left at close: the day's usage gains `recipe × pieces`, group `ready_waste`, valued like the waste of a cancelled dish.
- **C-3 The box is used flour, at every moment.** What was used up to a moment = the sales and waste up to it (as today) **+ recipe × the free pieces in the box then − recipe × the free ones when the day began**. Free, not "there": a promised piece already counts as sold from the moment its order was sent. The moment is the close, and also each **count** of a raw good during the evening: 12 roti made at 9, flour counted at 10, the 12 written off at 11:30 → at 10 they already count as used, at 11:30 nothing is added after the count. Nothing is missing and no row says "used after the count". The same for pieces made before the count and sold after it, and for pieces kept over one or many nights. "Recipe × pieces" reads for a weight "recipe × amount ÷ the recipe's amount", in exact fractions like today's sale by weight.
- **C-3a** One recipe for the sale and the box: the day's. So a piece made at Rs 8 and sold days later at Rs 10 makes no usage out of nothing.
- **C-4** Cancelled → box: nothing until it is sold or thrown away (C13, as today).
- **C-5** Corrected down: not waste, so the goods stand as missing on the sheet, on purpose; corrected up: as made now. The log has both.
- **C-6** Owner app: in the waste list with item, number, rupees, reason "stood too long" or "left at close".

Example. A roti's recipe costs Rs 8. Made extra: 60. Sold from the box: 44. Cancelled and back: + 1. Thrown away at 9: 5. At the close: 60 + 1 − 44 − 5 = **12**. Waste: 17 × 8 = **Rs 136** on the owner's phone. Flour used in theory: cooked to order + 44 sold + 17 waste = 61 for 60 made and 1 cancelled. Nothing missing.

## 4. Mechanism

- **Cloud:** the settings are rows of 23 (`ready.*`). The hidden stock item (`carries_over` true, `stock_unit` piece, g or ml) is made in the same transaction by one helper that every write runs which can switch a dish on: the setting, a new dish, a dish moved to another category, a size added. Switched off: the stock item stays, hidden; on again it is the same one. Shared pot: the sizes draw on one stock item, `quantity_per_sale_unit` = the typed amount. Snapshot: optional `ready: { keep_ms, limit_ms?, when_over, at_close, back, wish, buttons, box_id }` on an item, absent when off, resolved by 23's one function.
- **Ages in the engine:** the engine knows amounts, not ages, so stopping is an **event**: `ReadyStopped` v1 `{ stock_item_id, batch_id, quantity }` and, by "Still good", `ReadyStillGood`. The stock entry gets `stopped` (default 0), available = on hand − reserved − stopped. The hub's existing tick looks at the oldest free batches of `ready_food` (memory, no statement when none is due) and writes `ReadyStopped` or `ReadyTakenOut`; Send and the open of the day run the same look first, so nothing too old goes out between two ticks. Replay gives the same state, because it reads events, not the clock.
- **Engine** (03a §3.7; the largest piece of this part, with property tests of its own): a from-stock line of a kept-ready dish with hand-out time 0 books no slot and joins no load, at every station type; its time is its group's. `ItemAdded` + optional `ready: { keep_ms }` copy; for K-9 the build leaves the draw out. `isTracked`, `isCandidate`, `checkProgram` (a batch station without a stock program) and `reserveStock` (K-8 "not for later", at Submit and at `HeldOrderSent`) learn this case. One test for "not for later" in both `reserveStock` and `isCandidate`: `pickup_at_ms − now > keep_ms`.
  **A promise given back** (K-5, K-13) is more than today's recount, which only frees dishes the kitchen does not see yet: `StockReleased`, then `ReadyTakenOut`, whose fold plans the stations again. A dish not seen yet gets a normal place; a dish already on the screen and not begun gets a booking from now (the earliest free place) and its row turns to "to cook"; its new time goes to the waiter like any other late change.
  **A held round** takes its pieces at the send: `StockReserved` stands **before** `HeldOrderSent`, the promised time is worked out on the state after it, inside the one helper both senders use (send by hand or at the payment, and the paid delivery). State version + 1, replay list + `ReadyTakenOut`.
- **Events**, stream `stock`. No second way to add: today's `StockAdded` and `StockSet` (when nothing was counted today; otherwise a first cancelled dish would be invisible, as now) get one optional field `ready: { batch_id, made_at_ms, source: 'made' | 'cancelled' | 'correction', station_id | null }`. A cancelled dish keeps its one path, 04's `ItemMovedToStock`, whose stock event carries the field (`StockSet` when this dish was not counted today, `StockAdded` else): one piece cancelled is one piece in the box. New: `ReadyTakenOut` v1 `{ stock_item_id, item_id, quantity, reason: 'undo' | 'too_old' | 'correction' | 'left_at_close', batch_id? }` (folded as a negative add, like `StockTransferredOut`; it takes from `stopped` first when the batch is stopped), `ReadyStopped` (above), `ReadyStillGood` v1 `{ stock_item_id, until_ms, released }` (gives `released` stopped pieces free again). Amounts are integers in the stock unit, as everywhere.
- **Hub projection `ready_food`:** one row per `batch_id` with what is left, reduced oldest first by `StockConsumed` and `ReadyTakenOut`; and which batch each dish's pieces came from (K-14's age). Whole-append statement pins **+ 1**. It can be built again. Ages are read from here, never from the engine.
- **Commands**, online only, all through the one writer: `AddReadyFood { item_id, quantity }`, `UndoReadyFood { batch_id }`, `CorrectReadyFood { item_id, there, seen }`, `ThrowReadyFood { item_id, quantity, seen }`, `KeepReadyFood { item_id }`. `there` and `seen` are pieces (or g, ml) **standing there** (free + promised), the number the cook can count. Another one now → `409 READY_CHANGED { there, promised }`, the sheet shows the new number. Each of them gives back promises newest first when the free pieces do not suffice. Station sessions: own station only.
- `SetPrecookedStock` and `AddPrecookedStock` go on for other prepared items and refuse kept-ready ones, so that there is one door.
- Reminder (K-11): computed by the screens from `oldest_made_at` and the server's clock; the only events by time are `ReadyStopped` and the automatic waste above.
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
| 2.4 kg ready | 2.4 کلو تیار |
| 1 kg ready, not enough for 1.5 | 1 کلو تیار ہے، 1.5 کے لیے کم ہے |
| 3 stopped, too old | 3 روک دیے، وقت گزر گیا |
| from the ready ones | تیار میں سے |
| How many stand there? | وہاں کتنے پڑے ہیں؟ |
| 10 there · 4 promised · 6 free | 10 موجود · 4 آرڈر کے لیے · 6 فری |
| 4 go back to cooking | 4 دوبارہ بنانے میں گئے |
| Put it with the ready ones | تیار کے ساتھ رکھ دیں |
| 10 made. 4 went to waiting orders, 6 are ready. | 10 بن گئے۔ 4 انتظار والے آرڈر میں گئے، 6 تیار ہیں۔ |
| Can be kept ready · Good for … | تیار رکھا جا سکتا ہے · … تک ٹھیک |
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
| Owner switches the dish off in the evening | works as before until the close; the close asks what happens with the rest, whatever K-15 says |
| Good for 5 days, made Monday | there on Tuesday to Saturday with its age, in every close's list, never counted as used twice (C-3) |
| Two batches, one too old and stopped, one fresh | the sign and the orders see the fresh one only |
| Too old in the same second as a Send | the look runs first: not given |
| 2 kg there, two waiters send 1.5 kg each | the first takes, the second is cooked |
| Half and Full from one pot, 1 kg there: Full and Half sent together | in the order of the lines: Full takes, Half is cooked |
| The owner changes the unit of a box | from the next day on, only when the box is empty; else the page says "Use up or throw away the 2.4 kg first" |
| The owner shortens "good for" | counts for what stands there at once |
| A category is on, one dish of it may not (draws on a prepared item) | that dish stays as it is, the page names it |
| No kitchen screen, no Pass | the button stands on the counter (K-3); rows are finished as at any place without a kitchen |
| Bakery: 300 buns in the morning | typed once, "sold out" when none is left, rest by the close's rule |
| Count goes down by 08's daily count | 08 counts raw goods and mixes; the box is never one of them (K-2) |
| 18 (batches) | a batch is a mix the kitchen uses for dishes; the box is finished dishes that are sold. Two words, two buttons |

## 7. Rows for other specs (task 1 of the build)

01a, 01c, 02b (K-6, K-9), 02q (K-7), 03a, 03b, 03c (K-10), 04 (K-14, returns too), 01d (the OK), 05 (close and open list), 05a and 01b (`handle-ready-food`), 07 and 08 (§3; also the order list, `purchase/queries/order-needs.ts`, which reads "used after the count" and keeps a day cache), Foundation §4.2 and §6.2.

## 8. Tests

Property: made + back − given − taken out = there, for random days, after replay too; the box is never below 0; ages never younger than the real oldest piece. The sheet with and without kept pieces equals a count by hand (§3's example), with the raw good counted before, between and after making, selling and throwing away. One cancelled piece adds exactly one. No promise is left without a piece behind it; each dish given back has a place and a time, seen by the kitchen or not. Four sent before a count and handed out after it count once. Ages over several days and closes with `stop`, `waste` and a last limit, replayed with another clock. Weights: kg and litres, a shared pot, weighed in the kitchen. Every setting with every choice, and none set. Races of two sends, of Throw and Send, of Undo and Send. Every row of §6. Guest page: the same bytes with 0 and with 50 ready. Off: golden day unchanged. Browser: made, sold mixed, old, thrown away, close; kitchen screen, Pass, order tablet, phone, English and Urdu.

## 9. Not in this version

A plan that says when to make extra; scales or sensors; boxes in several places; moving ready food to another branch; a lower price for yesterday's goods; one pot shared by **different** dishes (that stays with prepared items and 18's batches).
