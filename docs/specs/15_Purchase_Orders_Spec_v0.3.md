# 15 Purchase orders: module spec (DRAFT)

| | |
|---|---|
| Module | 15: what to buy, how much, from whom; what came of it; petty cash joined to its goods. 08e Phase 8, parts A and B (N-6, N-7) |
| Version | **v0.3** (2026-12-28): the second review (`docs/reviews/15-purchase-orders-review-2.md`: 3 BLOCKER, 10 MAJOR, 11 MINOR) is answered too. v0.2: the attack (39 findings) and the first review (`docs/reviews/15-purchase-orders-review-1.md`: 4 BLOCKER, 15 MAJOR, 14 MINOR) are answered here; its cuts are taken. Pictures 48 – 62 approved by the owner on 2026-12-28 ("design OK, Foundation haan"): `docs/design/08e/phase-8/`. Where a picture's text and the screens file differ, the picture wins |
| Sources | `docs/stories/08f-purchase-orders.md`: Faislay, PO-1 to PO-10, PO-14, PO-15, R1 to R24. Every name, date and amount here is invented |
| Inherits | Foundation v1.24 §6; not redefined here |
| Depends on | 08 v1.4.10 (receiving, counts, usage, S19, E3-14, E5-1 to E5-21, E6-2, I-1 to I-4); 14 v0.3 (suppliers, bills, P-9 to P-19, P-42); 05 (`petty_cash`, advances, categories); 01a (snapshot); 07 (the push) |
| Rigor | T2. Races: two tablets receive one order, order one item, join one petty cash entry; closed by the hub's single writer and "what you saw" numbers |
| Parts | **8A**: O-1 to O-17. **8B**: O-18 to O-37. 8A is merged and useful alone before 8B is |

## 1. Not in this module

Comparing suppliers, money lying in the freezer, the three-tap urgent order (PO-11 to PO-13, part C; no field for them). Sending an order by itself, an answer of the supplier in the app, a forecast by AI, one order for several branches, monthly counts, drafts on the hub, a cancel text, orders in the owner app, transfers between branches (no order).

## 2. Words

| Word | Meaning | On the screen |
|---|---|---|
| need | what the dishes will use, or what the limits ask for | "Needed" |
| there | what the store holds now, worked out (O-6) | "There now" |
| on the way | ordered, due today or later, not yet arrived | "On the way" |
| order | what was asked of **one** supplier, sent | "Order 41" |
| made afterwards | an order the hub made from goods that had none | "Made afterwards" |
| rest | ordered − arrived, of a line not closed | "5 kg left" |
| join | petty cash said to have paid a delivery | "Join" |

## 3. Rules

### 3.1 Items, suppliers, counting (8A)

- **O-1 An item's suppliers (PO-1, R13).** In the owner app, per branch and item: an ordered list of up to 10 `{ supplier_id, pack_qty?, lead_days (0 – 14, preset 1) }`. `pack_qty` is a quantity in the stock unit (5,000 g), not an item unit: one item has different packs with different suppliers. The system never changes the order of the list. A supplier who brought the item, or was sent an order for it, and is not on the list is offered after it, worked out from the deliveries. The last rate is not a setting: it is that supplier's own last priced delivery of the item (R16), else "No rate yet".
- **O-2 How often an item is counted (PO-2).** The item's "Count" is one of: every day (`is_a_item`, as now), **once a week** with a weekday (`count_weekday` 1 – 7, 1 = Monday), or not. Never both; weekly only for ingredients and packets. A weekly item stays **outside** the daily sheet: not in its frozen set, no opening or closing, no average, no difference, no closing question. `RecordCount` accepts it on any day that takes a count (08 S14); after the sheet the form says "Today's sheet is closed. Count it when the next day has started." Its weekday only decides when the Count form shows "Also count today". Not counted that day, nothing is refused; the order says "counted 9 days ago".
- **O-3 Limits and safety.** Per branch and item, in the owner app: `min_qty` and `max_qty` (both or neither, max > min), `safety_bp` (0 – 5,000; absent = 1,000, i.e. 10 %). Each row holds the `stock_unit` it was typed in; after a unit change it is ignored on the hub and the owner app says "Enter the limits again".

### 3.2 How much (8A)

- **O-4 What will be prepared (PO-3, R7).** **The days bought for** start at the *first day*: with a day open, the rest of that day and then the date after it; with none open, the first date from the calendar date on that has no business day yet, whole. They end on the day the person picks (preset: the first **whole** day; at most 7 whole days). 01:00 or 09:00 on Tuesday, Monday closed and Tuesday not started: Tuesday, whole. For each whole day the plates of the **same weekday last week** (only business days that are closed, all with that date together; an open one is passed over like a day without a sale); closed that day or without a sale → the week before, up to 4 weeks back; none → empty, "No sale to copy", never 0. The rest of today = the plates of that same business day (k weeks back) whose `added_at` is later than **this moment minus k × 7 days**. A moment, not a clock time: at 00:30 only what last Monday sold after 00:30 that night. The person sees and changes **one number per dish** for all the days together, with the dates it was copied from. Counted: sold, given free, staff meals; not what was thrown away or cancelled. A dish's options stay in last week's proportion. Dishes without a recipe, and with an incomplete one, are named with their plates: "Not included".
- **O-5 The sum (R3, R4).**
  - with limits: `there + on the way ≤ min` → `max − (there + on the way)`, else 0;
  - else by recipe: `need + need × safety − there − on the way`, not below 0;
  - an item has one of the two, **limits win**; an item with neither is ordered by hand.

  Need is exploded to raw goods by `explodeUsage` and `explodeStockItem` with the recipes published now, in exact fractions, rounded up once to a whole stock unit at the end. One pure function `orderNeed` in `@pos/domain`; the screen runs it on each change, the hub does not check it again. 40 kg + 4 − 20 = **24 kg**. 4 kg there, 5 / 20 → **16 kg**; with 6 kg on the way → **0**.
- **O-6 There now (R6).** The item's last count that holds a number, by 08's own order. Plus what was received and transferred in, less raw waste, less the raw part (`explodeStockItem`) of **every** cooked waste (of a prepared item that is included, what was thrown away after **its own** count; of one that is not included, after the raw item's count), less what recipes used. A move counts when it is **after that count as 08's fold orders it** (`after`, `mwa.ts`: a later business day, or the same day with a higher `order_seq`; reversed rows out), so an "already counted" delivery needs no rule of its own. A sold line counts when its `added_seq` is above the smaller of the count's `seq` and the `seq` of the `BusinessDayOpened` after the count's day (a late count of last night takes the whole of today). A sold line has its cost row only when its bill or the day closes (08 C2, C3). A line without one is exploded here with the recipes published now, by the same `costLines` that the bill close uses, in memory: nothing is written. So food on a table that has not paid is used.
  - Below 0 → 0, "less than nothing left: please count". The age of the count stands beside it. Every part can be opened: "Counted Sunday 50 kg, came 0, used 30 kg".
  - **Not known**: no count, one older than 14 days, or in another unit. **An item that no published recipe uses** has no used amount: the part reads "used: not known", never 0; with a count from an earlier business day it stands under "Look and write", the counted amount as a grey hint. Neither is in the sum until a person has typed or confirmed what is there. An item used by a dish without a recipe, or by an incomplete one, says "about".
  - Prepared goods (marinated) are added as their raw part only when they were last counted in the same business day as the raw item; else they are named as not included.
- **O-7 On the way (PO-5, R8, R9).** The rest of every line that is sent, not waiting for an answer, not closed, not "made afterwards", and due today or later. For an item by recipe only what is due by the last day bought for. A line that waits for approval is not counted, but stands beside the sum: "24 kg waits for approval (Hamza, 16:00)". The screen shows from which order, how much, for when and who sent it (R10).
- **O-8 Split and round (PO-6, R5).** Need → split over suppliers → each supplier's line up to a whole pack, once. The first **active** supplier gets all until the person splits. An amount typed by hand that is no whole pack is shown rounded, with "Keep 12 kg". The proposal and the order stay side by side and both are stored. Above the most: said, not refused. 12 kg × 1,700 + 8 kg × 1,800 = **Rs 34,800**. A rate is per kg, litre or piece, can be changed, and may be missing: "+ 1 item without a rate".

### 3.3 The order (8A)

- **O-9 Sending (PO-7, R19).** One order per supplier; a supplier is required. The order comes to be only with "Print", "Copy for WhatsApp" or "Told by phone": `SendPurchaseOrder { order_id, supplier_id, due_date, lines (1 – 20), as_of_seq, sent_here?: [order_id] (0 – 20), by: 'print' | 'copy' | 'phone', confirm_changed?, replaces_seen_seq? }`; more items make a second order. `lines: [{ order_line_id, stock_item_id, qty, proposed_qty | null, rate_minor?, rate_per? }]`, one line per item (else `400`), `qty` 1 – 10⁹ in the stock unit, `stock_unit` as the page read it (another one now → `400`), `rate_per` `kg` | `l` | `piece` (given exactly when there is a rate); a line's amount is `divRound(qty × rate, 1000 or 1)`, and the total, the paper and the limit of O-10 are the sum of these. `due_date` is today or later, else `400` (an order that waited past its day gets a new one). It is preset to today + the longest `lead_days` of its lines; when that is after the first **whole** day bought for, the card says "Comes after you need it". Before it is sent it is a draft on that tablet and counts for nothing.
  - An order or a delivery of one of its items after `as_of_seq`, **other than the orders in `sent_here` (sent by this tablet from the same sum)** → `409 PURCHASE_ORDER_CHANGED { orders, receipts }`: "Chicken 24 kg is ordered already (Bilal, 16:02)"; `confirm_changed` sends it.
  - `order_id` is made on the tablet. Until an answer is here the draft is locked and the next tap sends the same command (14 P-28). An `order_id` that exists, without `replaces_seen_seq`: same content → the same answer, nothing written; else the same `409`, and the form shows the order as it is on the hub.
  - The answer carries the number and the text; if the copy or the printer then fails, the order stands and both can be done again.
- **O-10 Approval (R18; built last in 8A).** Branch setting `order_approval_over_minor`, absent = off. Above it, or **with a line without a rate** while it is on, an order sent by somebody who does not hold `close-shift-for-others` is saved as "Waiting for approval": not printed or copied, not on the way. A holder opens it and uses the same three buttons: that `SendPurchaseOrder` with `replaces_seen_seq` is the approval **and** the sending, so an order is on the way only when somebody has told the supplier. With `replaces_seen_seq` the check of O-9 runs from the `seq` of the version it replaces, and leaves that order itself out: the holder reads "Chicken 24 kg is ordered already (Sana, 16:30)" before sending. "Decline" = `ClosePurchaseOrderLines` for all lines, reason `declined`, same right. No other command, event or alert.
- **O-11 A new version (PO-7).** `SendPurchaseOrder` with the same `order_id` and `replaces_seen_seq` writes the whole order anew, `version` + 1, same number, until the first goods came or a line was closed. An order the supplier was already told of never waits again: when the new version would need approval, only a holder may send it, else `403 PERMISSION_DENIED`: "This order is above the limit. Ask somebody who may approve it." The sent version stands. An order that still waits may be changed by anybody and goes on waiting. Changing opens the order's own lines with the numbers they were sent with; the sum is not made again there (the order would count against itself). The paper says "Replaces the order of 16:02". Earlier versions are read from the events.
- **O-12 Its day (R9).** "Today" is 14's (`supplierToday`). Due today: on the way, and asked at the top: "It came" (8A: closes it with `came`, O-13; 8B: opens Receive with it, O-18), "Comes on another day", "Will not come". Due before today: **not** on the way, red, "Did it come?". `MovePurchaseOrder { order_id, due_date, seen_seq }`: today or later. The first day stays in the record.
  - **Came without its order:** a line of an open order whose item was received after the order was **first** sent, on any day, is **not on the way** until somebody answers. It stands first: "Chicken 12 kg came today at 09:05. Is it order 41?" "Yes" closes that line with `came`; "No" is kept on the tablet for this sum and counts the line again. "See the orders" opens when each has an answer. From 8B on it is asked only for a delivery that carries no supplier and no `purchase`, or that is from before 8B; every other delivery is known by O-21 and O-23. The same question stands before "It came" on the Inventory page.
  - When the open day is stale by 01a's own rule (`day_stale`, in the answer of `order-needs`), "today" on this screen is the calendar date, and the rest of that date is bought for by O-4's own rule (the plates of the same weekday last week sent after this moment): 00:30 is all of Tuesday, 16:00 on Wednesday is Wednesday's evening. Then the dates after it. The top says "Monday's day is still open. Close it first, or check these numbers."
- **O-13 Closing the rest (PO-9, R23).** `ClosePurchaseOrderLines { order_id, line_ids, reason, seen_seq }`, for one line or all: `had_none` (the supplier had none), `elsewhere` (bought elsewhere), `not_needed`, `was_bad`, `came` (it came but was written without this order). Nothing arrived yet is closed the same way; that is the cancel. What arrived is not touched: "ordered 12, came 10, did not come 2, the supplier had none".
- **O-14 Number and record (R17).** The hub gives `order_no` = the last number given + 1 per branch. An order holds its items' names and units as they were. It moves no stock, no cost, no debt (R1); the orders "made afterwards" take their numbers from the same row. Its state is worked out from its events: `waiting`, `sent`, `part`, `done`; `rest = ordered − arrived`, 0 when closed.
- **O-15 A new supplier** while ordering is 14's `AddSupplier` (a like name is offered first, P-3). It then stands with the item by O-1.
- **O-16 Without internet and without an open day.** All of it is on the hub. Orders need no open day. Hub away: the draft stays, "Try again" sends the same command.
- **O-17 The text (PO-7).** Restaurant's first receipt line, order number, day it is needed, supplier, items with amount (and packs) and rate, total; English or Urdu, chosen there. No name of a person, no "there now", no proposal. Print goes to the report printer, Urdu as a picture; the copy works over plain HTTP; both as 14 P-42, from one function in `@pos/domain`. As there, a name typed in Urdu makes the English paper of 80 mm a picture and stands on a line of its own; the 58 mm paper says "(Urdu)" where it leaves words out.

### 3.4 Goods against the order (8B)

- **O-18 Receiving with the order (PO-8).** The orders due today stand on the Inventory page, "Karim Traders · Chicken 12 kg · today", each with one button "It came", which opens Receive with supplier and lines filled in. Receive without that lists the chosen supplier's open orders, due first; under them, small, those of the last 7 days with a line closed short (reason other than `came` or `declined`; R24). Picked, the form holds every line's rest as its quantity; the person changes only what differs and removes what did not come. The order's rate stands **grey**, exactly as last time's rate in 08 E5-14: it is sent only when the bill total confirms it or when it is typed; else the amount is "to follow". A changed quantity works the grey amount out again. **Weights first, the bill after them**: "Save" and "Write the bill now". An item not ordered is added as usual.
  `ReceiveGoods` gains `purchase?: { orders: [{ order_id, seen_seq }] (1 – 5, one supplier), rest?: { due_date } | { close: reason } } | { separate: true }`. `rest` is for all rests of these orders; absent = tomorrow, or the order's own day when that is later; each order its own. `close` writes `PurchaseOrderLinesClosed` in the same transaction. No open day → `BUSINESS_DAY_NOT_OPEN` as now.
- **O-19 The difference (PO-8, R12).** Per line, in words: less or more than ordered, and the rate against the order's: (paid rate − order's rate) × what was charged: "1 kg less. Rs 50 per kg dearer: **a difference of Rs 550**" (11 × 50); never called "to pay", the bill itself is smaller. The order's line had no rate, or this one has no amount yet → no figure and no 0; it appears when the amount is written. Information only: the wrong-rate question stays 08's one (E5-4) and is not asked a second time.
- **O-20 Goods without an order (PO-14, R2, R20).** `ReceiveGoods` without `purchase.orders` (no `purchase`, or `separate`) makes the order in the same event: `after: { order_id, order_no }`; its lines are what came. It lives on the delivery alone, no row in the order tables: "Order 43, made afterwards"; the supplier may be missing; never on the way, never in "did not come", never late. Nothing more to type. Deliveries from before 8B get none.
- **O-21 What fills what (R11).** The hub writes per delivery line `fills: [{ order_id, order_line_id | null, qty }]` into the event: the picked orders that hold the item, oldest due first, each up to its rest; what is over goes to the last of them ("1 kg more"); an item in none of them has `order_line_id: null` on the newest. By item within the **picked** orders, never across others: it knows only the orders that were picked; for the others see O-12. For a picked order the rest is `ordered − arrived` **also on a closed line** (not one closed with `came` or `declined`); the form fills that in and the goods fill it. A closed line that takes goods is open again with its new rest and `rest`'s day (R24); a rest of 0 is done.
- **O-22 Two tablets.** An order whose last change is newer than `seen_seq` → `409 PURCHASE_ORDER_CHANGED`; the form reads again, keeps what was typed and says "12 kg came at 11:05, written by Hamza".
- **O-23 Not picked.** With a supplier chosen and without `purchase`, when an open order of that supplier has one of these items → `409 PURCHASE_ORDER_OPEN { orders }`: "Is this order 41?" with "Yes" and "No, it is separate". When the form showed that supplier's orders and "Without an order" was tapped, it sends `separate: true` and nothing is asked.
- **O-24 The rest (PO-9, R23).** Stays open by itself with a new day, preset tomorrow, or the order's own day when that is later; not a question but one line already filled in, "5 kg left, comes tomorrow. Change" (O-18 `rest`); then O-12. A rest of at most **2 %** of the line counts as arrived; the difference is still shown. "Ordered, did not come" lists open late lines and closed ones with their reason, by supplier and day, without `came` and `declined`.
- **O-25 Switched off meanwhile.** Goods of an order sent before are accepted from an inactive supplier (14 P-4 row S-1). An item switched off or with another unit is shown grey and can only be closed; the other lines are saved.
- **O-26 Bad goods (PO-10, R14).** One tap "Bad, sent back" on a line, then how much. In the event `refused: [{ stock_item_id, qty_stock_units, charged }]` beside the lines, so it is never in stock, cost quantity, or `arrived`. The line's amount is what the bill asks: 3 kg, Rs 5,100; "They charged for it" → 3 kg good, Rs 6,800, `charged: true`. Nothing good at all: no delivery; the order gets another day or is closed with `was_bad`; when they took the money it is a typed bill on the supplier's page (14 P-15), and the screen says so. `charged` needs a good line of the same item (else `400`); an item with nothing good left that was charged is such a typed bill too, and the bill total here is without it; the text says who can write it when the person lacks the Suppliers screen. In the command `refused` has `unit_name, qty_num, qty_den` like a line. Goods found bad later stay 14 P-16.
- **O-27 Two rates.** Stock cost = amount ÷ good quantity (Rs 2,267, R15). Every comparison with another rate (E5-4, E5-11, E6-2, O-1, O-19) = amount ÷ (good + charged bad) (Rs 1,700): else the owner app would call a supplier 33 % dearer who asked the same. One helper; the owner app gets the charged quantity as an optional field.
- **O-28** 14's "Reduce the bill" on a delivery with `refused` says "1 kg was sent back at the door. The amount is already without it" (or "They charged for it"). A sentence, no extra tap.
- **O-29 Correction and undo.** A correction (S19) keeps order, `refused` and `after`; `purchase` in the replacement changes the order it belongs to; the hub fills anew. An undone delivery fills nothing and its rest is open again; its order "made afterwards" goes with it. No stored sum has to be put back. Neither is refused because of the order. `purchase.orders` in the replacement takes `after` away; `separate` gives a delivery with orders a new `after`. When a delivery comes to another supplier (14 P-10, P-17), it no longer fills an order of the old one; that rest is open again.

### 3.5 Petty cash joined (8B)

- **O-30 What can be joined (PO-15).** Petty cash out, whole amount, and a **settled** advance, its spent amount. Not: an open advance ("Settle it first"), cash in, a drop, an entry with a supplier (14 P-22). A category gains the owner's tick "Goods" (`for_goods`, absent = no); it decides only what the list O-35 shows. No category ticked: the list says "Choose in the owner app which petty cash is for goods."
- **O-31 The join (R22).** An entry may have several joins (tomatoes today, garlic tomorrow). `JoinPettyCash { join_id, entry_id, seen_left_minor, parts: [{ bill_id, amount_minor }] (0 – 20), rest_other, confirm_advance? }`. What is left = spent − its standing parts on bills that stand. Another amount than `seen_left_minor`, or parts above it → `409 PETTY_CASH_CHANGED { left_minor, by, at }`: two people with one entry never both pass. All standing parts of a bill at most its amount after reductions (else `409 PETTY_JOIN_TOO_MUCH { left_minor }`); a bill to follow needs its amount first. `rest_other`: "The rest is not goods" (with no part: nothing of it was); it stores the amount left at that moment, and what is left = spent − standing parts − that amount. 2,600 → 1,000 + 1,600, nothing left.
- **O-32 The debt (R21).** The joined part belongs to the bill like a reduction: 14's `weightOf` = amount − reductions − joined. Bill 10,000, joined 4,000 → **Rs 6,000** owed. New line kind `petty` on the supplier's page, "Paid from petty cash", debt − 4,000. Its date is the later of the entry's business date (a settled advance: the day it was given) and the bill's date, its undo the same; behind an agreed day it carries "Added after you agreed" (14 P-37). Already paid in full by other money → 14's `SUPPLIER_OVERPAID` question. Without a supplier, or "already paid", the weight stays 0 and the join only explains it. It moves and goes with the bill; a later correction below the joined sum is not refused and shows "Rs 200 more joined than the bill". A payment that waits for approval is checked again when answered, as 14 P-24 does.
  **No drawer, shift, X, Z, limit or petty cash report changes**, and goods are no expense line there, so nothing is counted twice.
- **O-33 Undoing a join.** `UnjoinPettyCash { join_id, note (1 – 200) }`, once; the record says who joined and who undid it. An undone delivery frees its part by itself. `UndoSupplierEntry` does not take a `petty` line.
- **O-34 "Already paid" by mistake.** 14's `ChangeDeliverySupplier` accepts the same supplier when `settle` turns `petty_cash` into `later`; the bill then weighs what O-32 says (kind `amount_written`, not a move: `moved` stays).
- **O-35 Two lists.** "Petty cash for goods, not joined": entries of ticked categories, or partly joined, with what is left. "Deliveries, payment not known": from 8B on, without a supplier or "already paid", not fully joined. Joining is never required.

### 3.6 Rights and the owner app

- **O-36 Rights.** New permission `order-stock`, given by the screen `inventory` beside its five; "Never allow" works. It covers every command of 8A, 14's `AddSupplier` and its supplier list. Receiving, `refused` and `purchase` stay `receive-stock`. Joins and their lists need `manage-suppliers` and stand on the Suppliers screen. No new screen key. Rates are seen by `order-stock`; what is owed is not.
- **O-37 The owner app.** Edits O-1 to O-3, the approval limit and the tick of O-30. Reads one line on the Deliveries page: "**Last 7 days: 50 deliveries, 12 without an order before**" (optional `purchases: { received, without_order }` in the owner day). Counted: deliveries that stand, a corrected one once, and carry `purchase.orders` (with an order before) or `after` (without). A day without `purchases` is "not known for 3 days", never 0. Joined money is in 14's "Debt lowered" list as "Joined to petty cash".

## 4. Changes to other specs

| Row | Spec | Part | Change |
|---|---|---|---|
| F-1 | Foundation v1.24 (owner's OK 2026-12-28) | A | §4.1 `stream_type` gains `'purchase'` (stream id = `order_id` or `join_id`); Zod only, no DB CHECK; `PurchaseOrder…` events are replayed by 15's projection, `PettyCashJoined` and `PettyCashUnjoined` by 14's |
| F-2 | Foundation §6.2 | A, B | the codes of §7, appended |
| R-1 | 01b, 05a | A | permission `order-stock`; `inventory` gives six |
| C-1 | 01a snapshot | A | inventory item `count_weekday?`; optional key `ordering { items: [{ stock_item_id, stock_unit, min_qty?, max_qty?, safety_bp?, suppliers }] }`; `engine_settings.order_approval_over_minor?`; B: petty category `for_goods?` |
| I-1 | 08 S2, §3.3 | A | `RecordCount` accepts a weekly item. **`required_set` goes on the day's first count of an item that is not a weekly one** (a daily item or a tracked prepared one), on that item's own event: a command with only weekly items carries none, so it freezes no list and moves no average. The weekly item's cost stays the menu cost (E3-13). `inventory-day` lists weekly items with their last count |
| I-2 | 08 §6.4 | A | the day's lines are read for a range of `seq`, same statement; lines without a cost row first go through `costLines` in memory, then the same `usageOf` |
| I-3 | 08 events | B | `GoodsReceived` gains optional `purchase`, `refused`; `ReceiveGoods` and `ReverseInventoryEntry` as O-18, O-29; `ReceiptWire` returns them |
| I-4 | 08 E5-4, E5-11, E6-2 | B | O-27: rate by charged quantity |
| S-4 | 14 P-43, H-1 | A | `AddSupplier` and `suppliers` also open to `order-stock` |
| S-1 | 14 P-4, P-19 | B | an inactive supplier's sent order can be received |
| S-2 | 14 P-7, P-7a, P-11, P-30, P-33 | B | line kind `petty`, `weightOf`, not undone there, "Joined to petty cash" |
| S-3 | 14 P-16, P-17 | B | O-28, O-34 |
| M-1 | 05 settings | B | `for_goods` on a petty category. No petty cash event changes |
| O-1 | 07 owner day | B | `purchases?`, `billed_qty?` on a delivery line; the cloud goes out before any hub |
| A-1 | 04 | A, B | audit actions for every command here: ids and amounts |

## 5. Data

- **Events on `purchase`:** A: `PurchaseOrderSent` (whole version: number, supplier, day, lines `{ order_line_id, stock_item_id, name, stock_unit, proposed_qty, qty, rate_minor?, rate_per }`, `by`, `waits`), `PurchaseOrderMoved`, `PurchaseOrderLinesClosed`; B: `PettyCashJoined` (with the entry's spent amount and date: 14's projection reads no `petty_cash` row, which in a rebuild is already at its end), `PettyCashUnjoined`. No supplier's name, no phone; notes go to `supplier_texts` with `hashOmit`, as 14 P-34.
- **Hub 8A** (next free migration number): projections `purchase_orders` (`order_id` PK, `order_no`, `supplier_id`, `due_date`, `first_due_date`, `version`, `state`, `last_seq`, `first_sent_at`, `first_sent_seq`, `actor_id`), `purchase_order_lines` (`order_line_id` PK, `order_id`, item, name, unit, proposed, qty, rate, `closed_reason`). Index on lines by item for open orders. `purchase_number (one, last_no)`, raised by `PurchaseOrderSent` and, from 8B on, by `GoodsReceived.after`, never lowered.
- **Hub 8B:** `purchase_fills` (receipt event, `line_no`, order, order line, qty; a reversed receipt's rows are removed), `petty_joins` (`join_id`, `entry_id`, `rest_other`, `undone`), `petty_join_parts` (`join_id`, `bill_id`, amount); `supplier_bills.petty_minor`; `inventory_moves.charged_qty`. 15's projection also reads `GoodsReceived`, `InventoryEntryReversed` and `DeliverySupplierChanged`. `petty_joins`, `petty_join_parts` and `petty_minor` belong to 14's projection `suppliers`.
- Whole-append statement pins: + 1 for the new projection, stated in the commit.
- **Cloud 8A:** `stock_items.count_weekday` (CHECK: not with `is_a_item`, not on prepared); `stock_item_ordering` (branch, item: unit, min, max, safety); `stock_item_suppliers` (branch, item, supplier: rank, pack, lead days). 8B: nothing new to store but the optional keys of the owner day.

## 6. Queries (hub)

| Query | Who | Answer |
|---|---|---|
| `order-needs?until` (A) | `order-stock` | plates per dish and day with the date copied, sold today, usage per dish as exact fractions, dishes not included; per item: O-6 with its parts, O-7, limits, safety, suppliers with last rate; the questions of O-12 (order, line, delivery, amount, time); the lines that wait for approval; `day_stale`; `as_of_seq` |
| `purchase-orders?state&supplier_id&from&to` (A) | `order-stock` or `receive-stock` | open, waiting, late, done; B: `did_not_come`; at most 200, else `400` |
| `purchase-order?order_id` (A) | the same | lines, versions, deliveries (B), `seen_seq` |
| `petty-joins` (B) | `manage-suppliers` | the two lists of O-35, last 60 days, and what can be joined |

Statements fixed, whatever the number of items, orders or days. Budget in `test:perf`: `order-needs` with 14 days × 2,000 lines ≤ 200 ms, because the hub answers nobody else meanwhile. Each item is read only from its own last count: the daily ones from last night, 14 days only for a weekly item that needs them; the parts read from the store are kept until the `seq` of their sources, the applied config or the calendar date changes; the rest of today and what is on the way are worked out at every read. As built: what is kept is one answer per business day before the last opened one (what it sold, and what it used of each item since that item's count); an event on the stream of one of its orders drops that day. The first read after a start or a new config works all of it out once.

Commands: A `SendPurchaseOrder`, `MovePurchaseOrder`, `ClosePurchaseOrderLines`, `PrintPurchaseOrder { order_id, lang }`; B `JoinPettyCash`, `UnjoinPettyCash`. All `device` sessions, none queueable (R19 by command id).

## 7. Errors (new, appended to Foundation §6.2)

A: `PURCHASE_ORDER_NOT_FOUND` 404; `PURCHASE_ORDER_CHANGED` 409 `{ order_id?, last_seq?, orders?, receipts? }` (also: no new version after goods, waiting for approval). B: `PURCHASE_ORDER_OPEN` 409 `{ orders }`; `PETTY_CASH_CHANGED` 409 `{ left_minor, by, at }`; `PETTY_JOIN_TOO_MUCH` 409 `{ left_minor }`. Reused: `PETTY_CASH_NOT_FOUND`, `SUPPLIER_*`, `STOCK_ITEM_NOT_FOUND`, `CONFIG_REFERENCE_INVALID`.

## 8. Screens

Layout and texts: the approved pictures 48 – 62. More texts and example data: `docs/plans/15-purchase-orders-screens.md`; where it disagrees with a picture or with this spec, it is out of date. Phone, tablet and counter sizes, English and Urdu (Urdu is read first), right to left. No text names a role. Every colour also has a word. An amount not known is never shown as 0.

| # | Where | Part | What |
|---|---|---|---|
| S-1 | Inventory, "Order" | A | due today and late; last day to buy for; the plates closed under one line; items to order; "Look and write"; "Enough (31)" closed. On a phone "There now" and "Order", the rest on a tap |
| S-2 | one item | A | parts of "there now", split over suppliers, rate, pack |
| S-3 | orders by supplier, sending | A | one card per supplier, day, three ways to send |
| S-4 | orders | A | open, late, waiting; one order with versions; close the rest |
| S-5 | paper and WhatsApp text | A | O-17 |
| S-6 | Count | A | "Also count today" |
| S-7 | owner app: item, branch settings | A | O-1 to O-3, O-10 |
| S-8 | Receive with an order | B | order picked, differences, the rest's day, the questions of O-22, O-23 |
| S-9 | bad goods | B | how much, charged or not |
| S-10 | "Ordered, did not come" | B | by supplier and day |
| S-11 | Suppliers, "Join petty cash" | B | two lists, the join, opening it |
| S-12 | owner app | B | O-37, the "Goods" tick |

## 9. Tests

| # | Part | What |
|---|---|---|
| T-1 | A | `orderNeed`: 24; 16; 0 with 6 on the way; limits and recipe together → limits; random amounts never below 0, never a pack too few |
| T-2 | A | there now: a count of last night typed at 13:00; a weekly item on an "already counted" bill; cooked waste; an item in no recipe is "not known"; its goods came before its order's day and nobody answered; received, transferred, wasted, sold after the count; "already counted" not added; undone delivery; 36 karahi on open bills are used, the same number before and after the bills are paid; 14 / 15 days; other unit; marinated the same day and another day; = the sheet's own usage for one day |
| T-3 | A | the day open at 16:00 and closed; 01:00 and 09:00 with no day open; 00:30 with yesterday still open → 3 plates, not 100; a day opened at 08:00, asked at 00:30 → Tuesday whole; Monday still open on Wednesday at 09:00 → all of Wednesday, at 16:00 → its evening; bought for until the same weekday next week with the day open → the week before, not the half day; 60 sold of 100 by 23:30; last week closed; no sale in 4 weeks; no recipe and incomplete recipe named; a weighed dish; a deal's parts |
| T-4 | A | weekly item: counted, outside the sheet; counted before, between and after the daily ones: the daily sheet, its list, average and closing question byte for byte as before; live = recompute = rebuild |
| T-5 | A | 34,800; pack up once per line; "Keep 12 kg"; above the most |
| T-6 | A | send twice = one order; the draft changed after a lost answer; a new version does not count against itself; two people the same item; a split over two suppliers asks nothing, with Hamza's order in between it asks once; hub away; a draft is not on the way; no open day; the clipboard refused |
| T-7 | A | due today, tomorrow, yesterday, over midnight before the day closes; moved; closed with each reason |
| T-8 | A | approval off, below, above, without a rate, sent by a holder, declined; a waiting order is neither printed nor on the way, but named beside the sum; 24 kg waits, another person orders 24 → the holder is asked before sending; a sent order changed above the limit: 403, the old version stays on the way |
| T-9 | A | texts: English and Urdu, 58 and 80 mm, nothing internal on them |
| T-10 | B | 12 / 11 / 1,750 → 1 kg less, 50 more, 550; amount written next day |
| T-11 | B | 12 → 7 → 3 → closed 2: ordered 12, came 10, did not come 2; 13 of 12; extra item; goods after closing open it again; "will not come" with its reason in the same save; 11.8 is done, 11.7 is not; 7 of 12 on Monday for Friday: the rest stays on Friday; order 41 closed 2 short and order 46 open 5: 7 kg for both fills 2 and 5 |
| T-12 | B | two tablets receive one order: one delivery, stock and debt once; order not picked; separate; two orders in one delivery; goods without a supplier: the order is not on the way until somebody answered; an order whose goods came under 8A, after the update to 8B |
| T-13 | B | order made afterwards: one event, not on the way, not in the lists; no supplier; `separate` makes one too; 12 of 50; none for older deliveries |
| T-14 | B | bad: stock 3, 5,100; charged 6,800 → cost 2,267, comparison 1,700, the owner app says no rise; all bad; one item all bad and charged, the others good; Reduce says it |
| T-15 | B | correct and undo a delivery with order, bad goods and join: rest, stock, debt; live = rebuild |
| T-16 | B | inactive supplier, archived item, changed unit |
| T-17 | B | join: 3,000 / 2,600 / 400 to two deliveries, at once and on two days; two entries on one bill; joined behind an agreed day; `suppliers` rebuilt alone; 10,000 − 4,000 = 6,000; joined twice by two people; more than spent; open advance; opened again; bill moved, undone, corrected below; 14's T-1 (balance = sum of lines, hub = cloud) with joins |
| T-18 | B | drawer, shift, X, Z and petty cash report byte for byte the same before and after a join |
| T-19 | A, B | rights: each command without the screen, "Never allow"; no balance in any answer to `order-stock` |
| T-20 | A, B | browser: order by recipe and by limits, send, receive with a difference, close the rest, join; three sizes, both languages |

## 10. Build order

**8A:** cloud: columns, item form, snapshot (out before the hub) → `@pos/domain`: `orderNeed`, texts → events, migration, projection → weekly count (08 rows) → range read and `order-needs` → order commands → screens S-1 to S-7 → print and copy → the approval last. If something slips, it is the approval or the look at earlier versions: neither loses money. Merged, then on trial.
**8B** after 8A is on `main`: cloud first: optional owner-day keys, line kind `petty` → `GoodsReceived` fields, fills, order made afterwards → `ReceiveGoods` checks and correction → bad goods and the two rates → receive screens, list → bill's joined part (14 rows), join commands, lists → owner app.
A recipe for the dishes that sell most, and one tick "Goods" on a petty cash category, are needed on the day it goes live.
