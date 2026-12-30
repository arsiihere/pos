# 15 Purchase orders: module spec (DRAFT)

| | |
|---|---|
| Module | 15: what to buy, how much, from whom; what came of it; petty cash joined to its goods. 08e Phase 8, parts A, B and C (N-6, N-7) |
| Version | **v0.4** (2026-12-29): + part C (O-38 to O-50, T-21 to T-30, S-13 to S-16), after its own attack and two reviews (`docs/reviews/15-purchase-orders-8c-*.md`: 6 MAJOR, 17 MINOR, all answered); pictures 72 – 77 approved by the owner on 2026-12-29 ("theak ha design OK"): `docs/design/08e/phase-8c/`. A and B unchanged. v0.3 (2026-12-28): the second review (`docs/reviews/15-purchase-orders-review-2.md`: 3 BLOCKER, 10 MAJOR, 11 MINOR) is answered too. v0.2: the attack (39 findings) and the first review (`docs/reviews/15-purchase-orders-review-1.md`: 4 BLOCKER, 15 MAJOR, 14 MINOR) are answered here; its cuts are taken. Pictures 48 – 62 approved by the owner on 2026-12-28 ("design OK, Foundation haan"): `docs/design/08e/phase-8/`. Where a picture's text and the screens file differ, the picture wins |
| Sources | `docs/stories/08f-purchase-orders.md`: Faislay, PO-1 to PO-10, PO-14, PO-15, PO-11 to PO-13, R1 to R24. Every name, date and amount here is invented |
| Inherits | Foundation v1.24 §6; not redefined here |
| Depends on | 08 v1.4.10 (receiving, counts, usage, S19, E3-14, E5-1 to E5-21, E6-2, I-1 to I-4); 14 v0.3 (suppliers, bills, P-9 to P-19, P-42); 05 (`petty_cash`, advances, categories); 01a (snapshot); 07 (the push); part C: 16 v0.2 (the pattern of the page) |
| Rigor | T2. Races: two tablets receive one order, order one item, join one petty cash entry; closed by the hub's single writer and "what you saw" numbers |
| Parts | **8A**: O-1 to O-17. **8B**: O-18 to O-37. 8A is merged and useful alone before 8B is. **8C**: O-38 to O-50, on `main` after them; it only shows and suggests |

## 1. Not in this module

Sending an order by itself, an answer of the supplier in the app, a forecast by AI, one order for several branches, monthly counts, drafts on the hub, a cancel text, orders in the owner app, transfers between branches (no order).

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
| real rate | what the good goods cost, the bad ones charged included | "Real rate" |
| came short, came late | O-42 | "came short", "came late" |
| above your limit | there now − what the owner calls enough | "too much" |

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
  - ⚠️ **How long a written amount holds (lead, 2026-12-30, QA P8B-43).** What a person writes under "Look and write" is what they saw at that moment. A delivery, transfer in, waste or count of the item that is newer than the writing puts the written amount away, and with it what was typed by hand to order of the item. After a new count the count stands; else the box is empty and the person looks once more. The new goods are never added to the written amount: what was used in between is not known. 3 kg written, 40 kg came: not 3 kg and "order 57 kg", not 43 kg, but an empty box. An "already counted" delivery, an undone entry and a sale put nothing away; neither does anything while an order waits for its answer. The read `order-needs` says it per item as `changed_seq`, 0 when nothing ever moved.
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
- **O-18a The receiver writes the weight (owner, 2026-12-29; changes O-18, O-19, O-24; pictures 56, 63, 64, approved by the owner on 2026-12-29; the old 56 is replaced).** Each line of the picked orders stands with its name and an **empty** quantity. What was ordered is shown on Receive only after a number is written for that line and its box is left: "ordered 12 kg", then the difference, then the rest of that line. While a number is being typed nothing changes, or the first digit would tell it. The row on the Inventory page names the items without a weight. Save with an empty line is refused at that line: write what came, or tap "Did not come". The order's rate may stand grey, its amount follows the written quantity. The orders list and the order's own page keep the ordered quantity: they are where it is ordered. Changing a number after the difference is seen is allowed.
  **Branch setting** `engine_settings.receive_prefilled?: true` ("The ordered weight is filled in"): only then O-18 fills the rests in as quantities and "Chicken 12 kg" stands on the Inventory page. Absent = the receiver writes, also with a cloud or hub that does not know the setting. A question the hub asks about goods that are already written (O-22, O-23) may name quantities.
  **More ordered items than one entry holds (20; bug found by the fixer 2026-12-29):** an item without a row is named, without its weight, and is never counted as left. While one is there the line about the rest is not shown and the delivery is saved with the order staying on today, so that "It came" opens it again for the others. "Did not come" takes no place: the next item gets it.
  **As built:** the order's "ordered 12 kg" also needs the unit to be left (the whole box). Goods picked for an order cannot be removed from the form, only marked "Did not come". When nothing came or all of it was bad, there is no Save: "A new day" or "Close the order" (one picked order; with several, on their own pages). Another delivery that was typed and not saved is never dropped for "It came": the form says to save or cancel it first. On 8A's order page "It came" opens Receive for who may receive, and for others does what O-12 says.
- **O-19 The difference (PO-8, R12).** Per line, in words: less or more than ordered, and the rate against the order's: (paid rate − order's rate) × what was charged: "1 kg less. Rs 50 per kg dearer: **a difference of Rs 550**" (11 × 50); never called "to pay", the bill itself is smaller. The order's line had no rate, or this one has no amount yet → no figure and no 0; it appears when the amount is written. Information only: the wrong-rate question stays 08's one (E5-4) and is not asked a second time.
- **O-20 Goods without an order (PO-14, R2, R20).** `ReceiveGoods` without `purchase.orders` (no `purchase`, or `separate`) makes the order in the same event: `after: { order_id, order_no }`; its lines are what came. It lives on the delivery alone, no row in the order tables: "Order 43, made afterwards"; the supplier may be missing; never on the way, never in "did not come", never late. Nothing more to type. Deliveries from before 8B get none.
- **O-21 What fills what (R11).** The hub writes per delivery line `fills: [{ order_id, order_line_id | null, qty }]` into the event: the picked orders that hold the item, oldest due first, each up to its rest; what is over goes to the last of them ("1 kg more"). ⚠️ A line that has arrived by O-24 (at most 2 % is missing) takes goods only when no other picked line of the item waits (lead, 2026-12-30, QA P8B-45): order 42 has 9.8 of 10 kg, order 45 waits for 10 kg, 10 kg come → all to 45, both are done. One function for the form and the hub (`fillOrders`); fills already written stay as they are in their events. An item in none of them has `order_line_id: null` on the newest. By item within the **picked** orders, never across others: it knows only the orders that were picked; for the others see O-12. For a picked order the rest is `ordered − arrived` **also on a closed line** (not one closed with `came` or `declined`); the form fills that in and the goods fill it. A closed line that takes goods is open again with its new rest and `rest`'s day (R24); a rest of 0 is done.
- **O-22 Two tablets.** An order whose last change is newer than `seen_seq` → `409 PURCHASE_ORDER_CHANGED`; the form reads again, keeps what was typed and says "12 kg came at 11:05, written by Hamza".
- **O-23 Not picked.** With a supplier chosen and without `purchase`, when an open order of that supplier has one of these items → `409 PURCHASE_ORDER_OPEN { orders }`: "Is this order 41?" with "Yes" and "No, it is separate". When the form showed that supplier's orders and "Without an order" was tapped, it sends `separate: true` and nothing is asked.
- **O-24 The rest (PO-9, R23).** Stays open by itself with a new day, preset tomorrow, or the order's own day when that is later; not a question but one line already filled in, "5 kg left, comes tomorrow. Change" (O-18 `rest`); then O-12. A rest of at most **2 %** of the line counts as arrived; the difference is still shown. "Ordered, did not come" lists open late lines and closed ones with their reason, by supplier and day, without `came` and `declined`.
- **O-25 Switched off meanwhile.** Goods of an order sent before are accepted from an inactive supplier (14 P-4 row S-1). An item switched off or with another unit is shown grey and can only be closed; the other lines are saved.
- **O-26 Bad goods (PO-10, R14).** One tap "Bad, sent back" on a line, then how much. In the event `refused: [{ stock_item_id, qty_stock_units, charged }]` beside the lines, so it is never in stock, cost quantity, or `arrived`. The line's amount is what the bill asks: 3 kg, Rs 5,100; "They charged for it" → 3 kg good, Rs 6,800, `charged: true`. Nothing good at all: no delivery; the order gets another day or is closed with `was_bad`; when they took the money it is a typed bill on the supplier's page (14 P-15), and the screen says so. `charged` needs a good line of the same item (else `400`); an item with nothing good left that was charged is such a typed bill too, and the bill total here is without it; the text says who can write it when the person lacks the Suppliers screen. In the command `refused` has `unit_name, qty_num, qty_den` like a line. Goods found bad later stay 14 P-16.
- **O-27 Two rates.** Stock cost = amount ÷ good quantity (Rs 2,267, R15). Every comparison with another rate (E5-4, E5-11, E6-2, O-1, O-19) = amount ÷ (good + charged bad) (Rs 1,700): else the owner app would call a supplier 33 % dearer who asked the same. One helper; the owner app gets the charged quantity as an optional field.
- **O-28** 14's "Reduce the bill" on a delivery with `refused` says "1 kg was sent back at the door. The amount is already without it" (or "They charged for it"). A sentence, no extra tap. `SupplierBillWire` carries `refused` for it.
- **O-29 Correction and undo.** A correction (S19) keeps order, `refused` and `after`; `purchase` in the replacement changes the order it belongs to; the hub fills anew. An undone delivery fills nothing and its rest is open again; its order "made afterwards" goes with it. No stored sum has to be put back. Neither is refused because of the order. `purchase.orders` in the replacement takes `after` away; `separate` gives a delivery with orders a new `after`. When a delivery comes to another supplier (14 P-10, P-17), it no longer fills an order of the old one; that rest is open again.

### 3.5 Petty cash joined (8B)

- **O-30 What can be joined (PO-15).** Petty cash out, whole amount, and a **settled** advance, its spent amount. Not: an open advance ("Settle it first"), cash in, a drop, an entry with a supplier (14 P-22). A category gains the owner's tick "Goods" (`for_goods`, absent = no); it decides only what the list O-35 shows. No category ticked: the list says "Choose in the owner app which petty cash is for goods."
- **O-31 The join (R22).** An entry may have several joins (tomatoes today, garlic tomorrow). `JoinPettyCash { join_id, entry_id, seen_left_minor, parts: [{ bill_id, amount_minor }] (0 – 20), rest_other, confirm_advance? }`. What is left = spent − its standing parts on bills that stand. Another amount than `seen_left_minor`, or parts above it → `409 PETTY_CASH_CHANGED { left_minor, by, at }`: two people with one entry never both pass. All standing parts of a bill at most its amount after reductions (else `409 PETTY_JOIN_TOO_MUCH { left_minor }`); a bill to follow needs its amount first. `rest_other`: "The rest is not goods" (with no part: nothing of it was); it stores the amount left at that moment, and what is left = spent − standing parts − that amount. 2,600 → 1,000 + 1,600, nothing left.
- **O-32 The debt (R21).** The joined part belongs to the bill like a reduction: 14's `weightOf` = amount − reductions − joined. Bill 10,000, joined 4,000 → **Rs 6,000** owed. New line kind `petty` on the supplier's page, "Paid from petty cash", debt − 4,000. Its date is the later of the entry's business date (a settled advance: the day it was given) and the bill's date, its undo the same; behind an agreed day it carries "Added after you agreed" (14 P-37). Already paid by other money → 14's `SUPPLIER_OVERPAID` question, **bill by bill** (14 P-11): it asks when a joined part is more than its own bill has open, also while the supplier is owed for other bills; `advance_minor` is then how much of it is paid already (lead, 2026-12-30, P8B-16). Without a supplier, or "already paid", the weight stays 0 and the join only explains it. It moves and goes with the bill; a later correction below the joined sum is not refused and shows "Rs 200 more joined than the bill". A payment that waits for approval is checked again when answered, as 14 P-24 does.
  **No drawer, shift, X, Z, limit or petty cash report changes**, and goods are no expense line there, so nothing is counted twice.
- **O-33 Undoing a join.** `UnjoinPettyCash { join_id, note (1 – 200) }`, once; the record says who joined and who undid it. An undone delivery frees its part by itself. `UndoSupplierEntry` does not take a `petty` line.
- **O-34 "Already paid" by mistake.** 14's `ChangeDeliverySupplier` accepts the same supplier when `settle` turns `petty_cash` into `later`; the bill then weighs what O-32 says (kind `amount_written`, not a move: `moved` stays).
- **O-35 Two lists.** "Petty cash for goods, not joined": entries of ticked categories, or partly joined, with what is left. "Deliveries, payment not known": from 8B on, without a supplier or "already paid", not fully joined. Joining is never required.

### 3.6 Rights and the owner app

- **O-36 Rights.** New permission `order-stock`, given by the screen `inventory` beside its five; "Never allow" works. It covers every command of 8A, 14's `AddSupplier` and its supplier list. Receiving, `refused` and `purchase` stay `receive-stock`. Joins and their lists need `manage-suppliers` and stand on the Suppliers screen. No new screen key. Rates are seen by `order-stock`; what is owed is not.
- **O-37 The owner app.** Edits O-1 to O-3, the approval limit and the tick of O-30. Reads one line on the Deliveries page: "**Last 7 days: 50 deliveries, 12 without an order before**" (optional `purchases: { received, without_order }` in the owner day). Counted: deliveries that stand, a corrected one once, and carry `purchase.orders` (with an order before) or `after` (without). A day without `purchases` is "not known for 3 days", never 0. Joined money is in 14's "Debt lowered" list as "Joined to petty cash".

### 3.7 What orders teach (8C)

- **O-38 Where it is worked out.** On the hub, because only the hub has it: the cloud holds two delivery lines per item, no order and no "there now". The newest day's document gains two optional keys beside `deliveries`, written as that is (08 E6-3): `buying` (O-39 to O-42) and `stock` (O-44). The cloud adds names, the owner's limits and rupees and stores nothing. No event, no projection, no hub table, no error code. A key that is absent, from an older hub or because the list could not be built, reads "The branch has not sent this yet", never 0.
- **O-39 Which deliveries (PO-11).** Those of the 30 business dates up to the document's date (`from` = date − 29) that stand now: not undone, as last corrected, with the supplier the bill has now, in the item's unit of now. An order is not needed. A line without an amount is outside with its money and its quantity and is counted (`unpriced`). Deliveries without a supplier are only counted, per item. **An item is in the list when two or more suppliers brought it or were sent an order for it** that O-42 counts.
- **O-40 The two rates (R15).** Per item and supplier, over its priced lines: `amount` = what the bills ask for these lines, paid yet or not; `good` = what went into the stock; `bad` = bad goods sent back at the door and charged (O-26) = the line's `charged_qty` − its quantity; a delivery has one line per item.
  - **Came** = good + bad. **Rate** = amount ÷ came. **Real rate** = what is left of the amount (below) ÷ good.
  - *Money back for charged bad goods* touches only the money of the real rate. A bill's "sent back" money (14 P-16) first pays the bad goods charged on that same delivery, all items together: `w` = Σ line amount × bad ÷ came. `back` of a line = its share of min(sent back, `w`), exact until `back_minor`, which is rounded once to the paisa. **Real rate = (amount − back − let off) ÷ good.** Came and Rate stay as they were at the door. "Bad, charged" shows bad × (1 − back ÷ its worth), rounded for the eye only. Money above `w` changes nothing: the goods went with it.
  - *Price let off* lowers the money of the real rate only, and only on a bill whose good lines are all of one item. On a bill of several items it is not shared out; the page says so.
  - Exact fractions; each figure is rounded once, half up, at the end. Never 0 for "not known". One pure function `realRate` in `@pos/domain`.

  | Supplier | Asked | Came | Rate | Bad, charged | Real rate |
  |---|---|---|---|---|---|
  | A | 6 kg 10,500 + 4 kg 7,500 = 18,000 | 10 kg | Rs 1,800 | 0 | 18,000 ÷ 10 = Rs 1,800 |
  | B | 12,000 | 6 kg | Rs 2,000 | 0 | Rs 2,000 |
  | C | 6,800, 1 kg bad and charged | 4 kg | Rs 1,700 | 1 kg | 6,800 ÷ 3 = **Rs 2,267** |
  | C, 1,700 back later | 6,800 | 4 kg | Rs 1,700 | 0 | 5,100 ÷ 3 = **Rs 1,700** |
  | C, only 850 back | 6,800 | 4 kg | Rs 1,700 | 0.5 kg | 5,950 ÷ 3 = **Rs 1,983** |
  | in pieces, 1 of 4 bad, 850 back | 6,800 | 4 | Rs 1,700 | 1 (half a piece, rounded up) | 5,950 ÷ 3 = Rs 1,983 |
- **O-41 Beside the rates.** The number of deliveries, "Only 1 delivery" in words; the supplier's **last** rate (amount ÷ came of its last priced delivery) with its day, because prices move within 30 days; "1 kg more was bad and went back, not paid for". The one who brought most comes first, then by name: the order of the rows points at nobody. **No winner, no badge, no colour, no percent, and never "dearer"** (R16: that word belongs to 08 E6-12, one supplier against himself). Nothing here changes the owner's order of suppliers, and no other screen reads it.
- **O-42 Short and late.** Counted per order line, by the day the supplier was **told or agreed last**: `due_date` of the last `PurchaseOrderSent`. Not `first_due_date` (it stays when we ask for another day, O-11). A move (`PurchaseOrderMoved`) made **before** the day, to a later one, was agreed in time: that later day counts from then on. A move made on the day or after it, or to an earlier day, changes nothing. The day lies in the 30 dates, and the line is closed, complete (O-24), or its day is over **and something was said about it: goods of it stand, or it was moved on that day or after it**. A line past its day with neither is not counted; it is said apart (`no_answer`): the goods may have been written without a supplier or as "separate".
  - Not counted: an order that waits or was declined; one made afterwards (R20); closed with `came`; closed with `elsewhere` or `not_needed` **before that day, whatever had come, or on that day when nothing had come**: we said no, not he.
  - **Came short**: closed, and more than 2 % never came. **Came late**: not short, and by the end of that day more than 2 % was missing (the business dates of the goods that stand). Never both. The document's date is "today".
  - 22 Dec: 12 of 12 → in full. 24 Dec: 7, then 5 on the 25th → late. 27 Dec: 8 of 10, "The supplier had none" → short. Due today, nothing yet → not counted. **"3 orders: 1 came short, 1 came late".**
- **O-43 Where it stands.** A last section on the owner app's "Delivery prices" page, one branch: a line per item, the most money first, which opens its suppliers. Phone: one card per supplier; from 760 px a table. No new page, route or menu entry; `GET /v1/admin/delivery-prices` answers it too, with the names from `suppliers` by id (today's name; two ids stay two rows).
- **O-44 What is there, for the owner (PO-12).** Per bought item: "there now" by **O-6, the same function** as `order-needs`; the day of the count; what the dishes used on the **sale days** = the dates among the 14 calendar dates before today that are closed and sold something, exploded with the recipes published now as O-4 does (sold, given free, staff meals). An item no published recipe uses: **its last count, not older than 14 days, plus what came, less what was thrown away after it** (O-6's own parts), with the day of the count and no use. Not known (never counted, too old, another unit, less than nothing) → no figure, with the reason. Also how many dishes sold on these days have no recipe or an incomplete one. Worked out at most once an hour, and again after any inventory event, a day opened or closed, or a new config. The worker first fills the kept days one by one with a yield after each, then calls the same function; `order-needs` calls it as now.
- **O-45 The owner's limit.** "Enough" = **"At most"** (O-3) when set in the item's unit of now; else **"Enough for how many days?"**, a new field of the same form, 1 to 90, × use per sale day, rounded up once; else none. The days change **no order**: the hub does not get the field. Without a limit nothing is called too much (§11). **A limit in days works only with a known use** (a published recipe, and 7 sale days): without it the item stands under "No limit set" with its own sentence and is not in the number of "Nothing above your limits".
- **O-46 The figures.** Days of goods = there × sale days ÷ used, rounded down. The sale days of an item start with the first one in the window that used it (used 0: all of them); under 7, no days and no use. Too much = there − enough, not below 0. Rupees = quantity × the last rate asked for the item, by any supplier (`deliveries.newest`, amount ÷ billed quantity); none → no rupees. One pure function `stockMoney` in `@pos/domain`.
  - 60 kg, 84 kg used on 14 sale days (6 a day), 3 days: 60 × 14 ÷ 84 = **10 days**; 3 × 6 = 18; 60 − 18 = **42 kg**; × 2,000 = **Rs 84,000**. The sum of O-5 for the next 3 days, 18 + 1.8 − 60, is below 0: order **0**.
  - Oil, at most 20 l, 26 l there, last Rs 500: 6 l, Rs 3,000. The page's sum: **Rs 87,000**.
  - Rice, no limit, 100 kg, 5 a day, last Rs 300: "20 days of goods", Rs 30,000, not in the sum.
  - Used 0 in 14 days, 3 days set: all of it is too much, "Not used in the last 14 days".
- **O-47 The page "Money in stock"** in the owner app, one branch, on the pattern of 16: the sum above the limits; the items above them, most rupees first; "Nothing above your limits" says for how many items; "No limit set (12)" with days, quantity and rupees, each with "Set a limit" (the item's form, at "Enough for how many days?" when a recipe uses the item, else at "At most"); "Not known (5)" with its reason, closed. The sum says how many items without a rate it leaves out, and how much of it stands on a count whose later use is not known. `GET /v1/admin/stock-money`, read again every minute while it is seen (16 K-5c), rights as 16 K-9. "Worked out at 16:00", and 07's words when the branch is not live. No dashboard row, no message.
- **O-48 One thing now (PO-13).** Inventory, for `order-stock`: a row "Order one thing now". **Tap 1** the row; **tap 2** the item (a list with a search box, items the sum asks for first); **tap 3** "Copy for WhatsApp", "Print" or "Told by phone". One page holds the amount, the supplier with "Change", the day (preset today) and the three ways. The amount is 8A's own sum when it is above 0, whole packs as O-8; the supplier is 8A's preset (O-8). **Three taps when both are there; else the amount is typed or a supplier chosen first**, and the buttons wait for it. It is the same `SendPurchaseOrder` with one line: number, approval, text, changes, receiving and lists are those of 8A and 8B. The hub changes nothing. Its draft is its own, beside the big one, per person and device; without an answer the same order goes again (O-9).
- **O-49 Somebody ordered it already (R10).** On that page, above the amount, every open line of the item from the answer already read: "6 kg is ordered already: Bilal, 20 minutes ago, order 44". Minutes up to 59, then the time, on another day the day; an order that is late or waits says so (existing words). Only told, no extra tap. An order or delivery that arose after the page was read: O-9's question at sending, as now. The big order, sent later from the same tablet, asks once about the item too.
- **O-50 Not built.** A supplier chosen, ranked or marked by the system; the comparison on the tablets or on the order; all branches in one table; another period than 30 days; a graph or an earlier month; a market price; the reason a delivery was late; goods found bad after the door and thrown away without money back, or all bad and charged (a typed bill has no item): neither has a supplier **and** an item, so neither is in the real rate; a limit in days on the tablet or in the sum of an order; a message about money in stock; prepared goods as rows of their own; several items in the urgent way.

## 4. Changes to other specs

| Row | Spec | Part | Change |
|---|---|---|---|
| F-1 | Foundation v1.24 (owner's OK 2026-12-28) | A | §4.1 `stream_type` gains `'purchase'` (stream id = `order_id` or `join_id`); Zod only, no DB CHECK; `PurchaseOrder…` events are replayed by 15's projection, `PettyCashJoined` and `PettyCashUnjoined` by 14's |
| F-2 | Foundation §6.2 | A, B | the codes of §7, appended |
| R-1 | 01b, 05a | A | permission `order-stock`; `inventory` gives six |
| C-1 | 01a snapshot (cloud 0041; B: 0042 `receive_prefilled`) | A | inventory item `count_weekday?`; optional key `ordering { items: [{ stock_item_id, stock_unit, min_qty?, max_qty?, safety_bp?, suppliers }] }`; `engine_settings.order_approval_over_minor?`; B: `engine_settings.receive_prefilled?` (O-18a); B: petty category `for_goods?` |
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
| O-2 | 07 owner day (next free version) | C | optional `buying`, `stock`, only in the newest session's document. No schema version bump; the pinned shape file is edited in place, as for K-7. **The cloud goes out before any hub that writes them** |
| E-1 | 08 E6-4, §8.8 | C | the `delivery-prices` answer gains `buying`; the page a last section |
| C-2 | 01a | C | the snapshot leaves out a row that holds only `keep_days`. The field moves `config_version` like the rest of that form; the hub ignores it |
| R-2 | 01b | C | no new permission |

## 5. Data

- **Events on `purchase`:** A: `PurchaseOrderSent` (whole version: number, supplier, day, lines `{ order_line_id, stock_item_id, name, stock_unit, proposed_qty, qty, rate_minor?, rate_per }`, `by`, `waits`), `PurchaseOrderMoved`, `PurchaseOrderLinesClosed`; B: `PettyCashJoined` (with the entry's spent amount and date: 14's projection reads no `petty_cash` row, which in a rebuild is already at its end), `PettyCashUnjoined`. No supplier's name, no phone; notes go to `supplier_texts` with `hashOmit`, as 14 P-34.
- **Hub 8A** (next free migration number): projections `purchase_orders` (`order_id` PK, `order_no`, `supplier_id`, `due_date`, `first_due_date`, `version`, `state`, `last_seq`, `first_sent_at`, `first_sent_seq`, `actor_id`), `purchase_order_lines` (`order_line_id` PK, `order_id`, item, name, unit, proposed, qty, rate, `closed_reason`). Index on lines by item for open orders. `purchase_number (one, last_no)`, raised by `PurchaseOrderSent` and, from 8B on, by `GoodsReceived.after`, never lowered.
- **Hub 8B:** `purchase_fills` (receipt event, `line_no`, order, order line, qty; a reversed receipt's rows are removed), `petty_joins` (`join_id`, `entry_id`, `rest_other`, `undone`), `petty_join_parts` (`join_id`, `bill_id`, amount); `supplier_bills.petty_minor`; `inventory_moves.charged_qty`. 15's projection also reads `GoodsReceived`, `InventoryEntryReversed` and `DeliverySupplierChanged`. `petty_joins`, `petty_join_parts` and `petty_minor` belong to 14's projection `suppliers`.
- Whole-append statement pins: + 1 for the new projection, stated in the commit.
- **Cloud 8A:** `stock_items.count_weekday` (CHECK: not with `is_a_item`, not on prepared); `stock_item_ordering` (branch, item: unit, min, max, safety); `stock_item_suppliers` (branch, item, supplier: rank, pack, lead days). 8B: nothing new to store but the optional keys of the owner day.

**Part C**

- **Hub:** no migration. The whole-append pins do not move.
- **Cloud:** migration `0043_keep_days.sql`: `stock_item_ordering.keep_days INT CHECK (keep_days BETWEEN 1 AND 90)`, null = not set. A row that holds only this is kept (`isEmpty`), and the form's version and audit entry include it; without a row it is not set. The number says nothing about a unit, so it survives a unit change; `unit_changed` is said only when the row has limits, a safety or a supplier.
- **Owner day:**

```
buying?: { to, items: [{ stock_item_id, stock_unit, no_supplier,
  suppliers: [{ supplier_id, deliveries, unpriced,
    amount_minor, came_qty, good_qty, bad_charged_qty, back_minor, let_off_minor, bad_not_charged_qty,
    last: { business_date, amount_minor, qty } | null,
    orders, short, late, no_answer }] }] }
stock?: { at, dishes_left_out, items: [{ stock_item_id, stock_unit,
  there: int ≥ 0 | null, why?: 'never' | 'old' | 'unit' | 'below',
  counted: date | null, used: int | null, sale_days: int, more_used?: true }] }
```

  `deliveries` counts the priced ones. `amount_minor` is as asked; `back_minor` and `let_off_minor` are only what O-40 takes off, each rounded once per supplier and item; `bad_charged_qty` is only shown, never divided by; the cloud divides. `more_used` = a dish with an incomplete recipe uses it. **Size:** about 330 bytes per item and supplier, 150 per stock item: 60 items × 2.5 suppliers and 200 items add about 80 KB; far under the hub's 512 KB packed and the cloud's 1 MiB. `used` = over all sale days; null = no published recipe uses it. Whole stock units and minor units. No name, no person, no note.
- **Reads on the hub:** `buying` 3 statements whatever the number of items (lines with bill and `refused`; order lines with the day last told; their fills by date), again only when the config or the date changed, or one of `GoodsReceived`, `ReceiptPriced`, `InventoryEntryReversed`, `DeliverySupplierChanged`, `SupplierBillReduced`, `SupplierEntryUndone`, `PurchaseOrderSent`, `PurchaseOrderMoved`, `PurchaseOrderLinesClosed` came. The day last told is read from the `PurchaseOrderSent` event, not from `purchase_orders.due_date`, which a move overwrites. The day of a move is that of its event, the day of a closing that of the event at `closed_seq`. `stock` = the statements of O-6 and O-4, taken out of `order-needs` into functions both call. `test:perf`: `buying` with 30 days × 50 deliveries ≤ 50 ms; `stock` in pieces ≤ 50 ms, together ≤ 250 ms the first time.

## 6. Queries (hub)

| Query | Who | Answer |
|---|---|---|
| `order-needs?until` (A) | `order-stock` | plates per dish and day with the date copied, sold today, usage per dish as exact fractions, dishes not included; per item: O-6 with its parts, O-7, limits, safety, suppliers with last rate; the questions of O-12 (order, line, delivery, amount, time); the lines that wait for approval; `day_stale`; `as_of_seq` |
| `purchase-orders?state&supplier_id&from&to` (A) | `order-stock` or `receive-stock` | open, waiting, late, done; B: `did_not_come`; at most 200, else `400` |
| `purchase-order?order_id` (A) | the same | lines, versions, deliveries (B), `seen_seq` |
| `petty-joins` (B) | `manage-suppliers` | the two lists of O-35, last 60 days, and what can be joined |

Statements fixed, whatever the number of items, orders or days. Budget in `test:perf`: `order-needs` with 14 days × 2,000 lines ≤ 200 ms, because the hub answers nobody else meanwhile. Each item is read only from its own last count: the daily ones from last night, 14 days only for a weekly item that needs them; the parts read from the store are kept until the `seq` of their sources, the applied config or the calendar date changes; the rest of today and what is on the way are worked out at every read. As built: what is kept is one answer per business day before the last opened one (what it sold, and what it used of each item since that item's count); an event on the stream of one of its orders drops that day. The first read after a start or a new config works all of it out once.

Commands: A `SendPurchaseOrder`, `MovePurchaseOrder`, `ClosePurchaseOrderLines`, `PrintPurchaseOrder { order_id, lang }`; B `JoinPettyCash`, `UnjoinPettyCash`. All `device` sessions, none queueable (R19 by command id).
Part C adds no hub query. Cloud: `GET /v1/admin/delivery-prices` (O-43), `GET /v1/admin/stock-money` (O-47).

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
| S-13 | owner app, Delivery prices | C | O-39 to O-43 |
| S-14 | owner app, Money in stock | C | O-44 to O-47 |
| S-15 | owner app, item, "Limits and suppliers" | C | "Enough for how many days?" |
| S-16 | Inventory, "Order one thing now" | C | O-48, O-49 |

**Part C, layout:** pictures 72 – 77. **Texts.** `{…}` is filled in; money, quantities, names and dates as the existing pages write them. The Urdu is a proposal for the owner. A text not listed here exists and is used as it stands ("Choose a supplier", "Copy for WhatsApp", "Told by phone", "No rate yet", "Order {no} waits for approval …", "Send anyway").

| Where | English | Urdu |
|---|---|---|
| S-13 head | What each supplier really cost | کس سپلائر کا مال اصل میں کتنے کا پڑا |
| help | Last 30 days. The real rate counts only the goods that could be used. | پچھلے 30 دن۔ اصل ریٹ صرف اس مال پر ہے جو استعمال ہو سکتا تھا۔ |
| item line | {name}: {n} suppliers | {name}: {n} سپلائر |
| columns | Supplier · Came · Rate · Bad, charged · Real rate | سپلائر · آیا · ریٹ · خراب، پیسے لگے · اصل ریٹ |
| under a name | {n} deliveries · Only 1 delivery | {n} ڈیلیوریاں · صرف 1 ڈیلیوری |
| last | last rate {rate} per {unit}, {date} | پچھلا ریٹ {rate} فی {unit}، {date} |
| bad, not paid | {qty} more was bad and went back, not paid for. | {qty} اور خراب تھا، واپس گیا، پیسے نہیں دیے۔ |
| no amount | {n} deliveries have no amount and are not in the rate. · 1 delivery has no amount and is not in the rate. | {n} ڈیلیوریوں کی رقم نہیں لکھی، ریٹ میں شامل نہیں۔ · 1 ڈیلیوری کی رقم نہیں لکھی، ریٹ میں شامل نہیں۔ |
| orders | Orders: {n}. Came short: {s}. Came late: {l}. | آرڈر: {n}۔ کم آیا: {s} بار۔ لیٹ آیا: {l} بار۔ |
| all good | Orders: {n}. All came in full and on time. | آرڈر: {n}۔ سب پورے اور وقت پر آئے۔ |
| no answer | {n} orders have no answer yet: did they come? · 1 order has no answer yet: did it come? | {n} آرڈر کا جواب ابھی نہیں لکھا: آیا یا نہیں؟ · 1 آرڈر کا جواب ابھی نہیں لکھا: آیا یا نہیں؟ |
| no order | No order to go by. | کوئی آرڈر نہیں جس سے پتا چلے۔ |
| no supplier | {n} deliveries without a supplier are not here. · 1 delivery without a supplier is not here. | {n} ڈیلیوریوں پر سپلائر نہیں لکھا، وہ یہاں نہیں۔ · 1 ڈیلیوری پر سپلائر نہیں لکھا، وہ یہاں نہیں۔ |
| foot | Late goes by the day the goods were written in. Money let off on a bill with several items is not in the real rate. Money back for goods sent back is first taken for the bad goods charged on that bill. | لیٹ اس دن سے گنا ہے جس دن مال لکھا گیا۔ کئی چیزوں والے بل پر چھوڑی گئی رقم اصل ریٹ میں شامل نہیں۔ واپس کیے مال کے پیسے پہلے اسی بل کے اُس خراب مال کے گنے جاتے ہیں جس کے پیسے لگے تھے۔ |
| nothing | No item had two suppliers in the last 30 days. | پچھلے 30 دن میں کسی چیز کے دو سپلائر نہیں تھے۔ |
| not sent (S-13, S-14) | The branch has not sent this yet. | برانچ سے یہ حساب ابھی نہیں آیا۔ |
| S-14 title, menu | Money in stock | اسٹاک میں رکا پیسہ |
| sum | {amount} is in goods above your limits. | آپ کی حد سے زیادہ مال میں {amount} رکے ہیں۔ |
| sum, no rate | {n} items without a rate are not in this. · 1 item without a rate is not in this. | {n} چیزوں کا ریٹ نہیں، وہ اس میں نہیں۔ · 1 چیز کا ریٹ نہیں، وہ اس میں نہیں۔ |
| as of | Worked out at {t} | {t} بجے کا حساب |
| days | {n} days of goods: {qty} · 1 day of goods: {qty} · Less than a day of goods: {qty} | {n} دن کا مال: {qty} · 1 دن کا مال: {qty} · ایک دن سے کم کا مال: {qty} |
| use | About {qty} is used a day. | روز تقریباً {qty} لگتا ہے۔ |
| above | {qty} too much. Your limit: {n} days. · Your limit: 1 day. · Your limit: at most {max}. | {qty} زیادہ ہے۔ آپ کی حد: {n} دن۔ · آپ کی حد: 1 دن۔ · آپ کی حد: زیادہ سے زیادہ {max}۔ |
| rate | at {rate} per {unit}, {date} | {rate} فی {unit} کے حساب سے، {date} |
| not used | Not used in the last 14 days. | پچھلے 14 دن میں نہیں لگا۔ |
| count only | {qty} by the count of {date} and what came since. How much was used is not known. | {date} کی گنتی اور اس کے بعد آئے مال سے {qty}۔ کتنا لگا، پتا نہیں۔ |
| sum, count only | {amount} of it may be less: how much was used since the count is not known. | اس میں سے {amount} کم ہو سکتے ہیں: گنتی کے بعد کتنا لگا، پتا نہیں۔ |
| more used | More is used: a dish with it has no complete recipe. | اصل میں زیادہ لگتا ہے: اس والے ایک کھانے کی ریسیپی پوری نہیں۔ |
| few days | Fewer than 7 days of sales. The use is not known yet. | 7 دن سے کم کی سیل ہے۔ ابھی پتا نہیں کتنا لگتا ہے۔ |
| nothing above | Nothing above your limits ({n} items). | آپ کی حد سے زیادہ کچھ نہیں ({n} چیزیں)۔ |
| no limit | No limit set ({n}) | حد نہیں لکھی ({n}) |
| button | Set a limit | حد لکھیں |
| not known | Not known ({n}) | پتا نہیں ({n}) |
| reasons | Never counted. · Counted more than 14 days ago. · Counted in another unit. · Less than nothing left: please count. | کبھی گنا نہیں۔ · گنتی 14 دن سے پرانی ہے۔ · گنتی کسی اور ناپ میں تھی۔ · حساب سے کم پڑ رہا ہے: گنتی کر لیں۔ |
| dishes | {n} dishes have no complete recipe. What they use is not in this. · 1 dish has no complete recipe. What it uses is not in this. | {n} کھانوں کی ریسیپی پوری نہیں۔ ان میں لگا مال اس میں شامل نہیں۔ · 1 کھانے کی ریسیپی پوری نہیں۔ اس میں لگا مال اس میں شامل نہیں۔ |
| S-15 field | Enough for how many days? | کتنے دن کا مال کافی ہے؟ |
| help | Only for “Money in stock”. It changes no order. It needs a recipe that uses this item; without one write “At most”. | صرف ”اسٹاک میں رکا پیسہ“ کے لیے۔ آرڈر پر کوئی اثر نہیں۔ اس کے لیے ریسیپی میں یہ چیز ہونی چاہیے، ورنہ ”زیادہ سے زیادہ“ لکھیں۔ |
| help, with "At most" | “At most” counts here, and the order goes by it too. | یہاں ”زیادہ سے زیادہ“ والی حد چلے گی، اور آرڈر بھی اسی سے بنے گا۔ |
| error | Write 1 to 90. | 1 سے 90 تک لکھیں۔ |
| S-16 row, title | Order one thing now | ایک چیز ابھی منگوائیں |
| list | Which item? | کون سی چیز؟ |
| amount | How much? | کتنا چاہیے؟ |
| ordered | {qty} is ordered already: {name}, {n} minutes ago, order {no}. · 1 minute ago · just now | {qty} پہلے ہی منگوایا ہے: {name}، {n} منٹ پہلے، آرڈر {no}۔ · 1 منٹ پہلے · ابھی ابھی |
| ordered, longer ago | {qty} is ordered already: {name}, {when}, order {no}. | {qty} پہلے ہی منگوایا ہے: {name}، {when}، آرڈر {no}۔ |
| no amount | Write how much. | لکھیں کتنا چاہیے۔ |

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
| T-10a | B | O-18a: nothing on Receive, its rows, the rest or the Inventory page holds the ordered quantity before a number is written and its box left; typing "1" of 11 shows nothing; an empty line is refused by name; "Did not come"; two orders of one item; the setting on: filled as in O-18; the setting changed while a form is open: what is written stays |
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
| T-21 | C | O-40's table to the rupee; a delivery with two lines of one item is still refused; 9 of 10 kg after "sent back" stays 2,200; more than the charged bad comes back; two items with charged bad on one bill; 4 pieces, 1 bad, 850 back; let off on one item, on several; no float |
| T-22 | C | outside: no amount, amount taken away, undone, corrected, other unit, day 30 and 31; moved to another supplier; no supplier counted; one supplier → the item is not in the list; ordered three times and never came → a row without a rate; the rows by how much came |
| T-23 | C | O-42's four orders; goods written without a supplier on the day, "separate", no answer → not late; 7 of 12 before the day and the rest not needed → not counted; 10 of 12 on the day, the rest elsewhere → short; a new version with a later day, on time → not late; moved on the day or after it → late; moved two days before, came on the new day → not late; moved before, nothing said after the new day → no answer; 7 of 12 on Monday for Friday, the rest's day put to Tuesday, came Friday → not late; 11.8 and 11.7 of 12; 11.8 in time and 0.2 the next day → not late; each reason before and after its day; made afterwards, waiting, declined; goods undone; after midnight on the open day |
| T-24 | C | `stock`: the same "there now" as `order-needs` in every case of T-2, except an item no recipe uses; a counted item no recipe uses reads the same by night and the next noon; 6 and 7 sale days; 5 l counted + 40 l came; 26 l − 15 l thrown away; a dish added 2 days ago; an undone delivery is seen at once; the same figures with and without the yields; two sessions on one date; a dish without a recipe is counted; worked out once in an hour, again after a count |
| T-25 | C | `stockMoney`: 10 days, 42 kg, 84,000; at most wins over days; at most in an old unit is ignored; rice without a limit not in the sum; used 0; no rate; a limit in days without a recipe, and with 6 sale days, stands under "No limit set"; the page's sum = its rows; O-5 answers 0 for the mutton |
| T-26 | C | document with, without and with one of the keys against the cloud's schema; an older hub → "not sent"; a list that throws leaves the day's money alone; privacy: no name, note or phone in either key; 200 items, 100 with 3 suppliers, 7 documents under the limits |
| T-27 | C | another branch's person is refused; a renamed supplier has the new name; `keep_days` 1, 90, 0, 91; alone in a row; cleared; stale version `409`; the snapshot is byte for byte as before but for `config_version` |
| T-28 | C | urgent: three taps counted in the browser, with an amount and a supplier; none of either → the ways stay closed; preset today; packs; ordered 20 minutes ago, yesterday, late, waiting; two tablets at once; lost answer, the page opened again; hub away; above the approval limit; the big draft is untouched and asks once later; no `order-stock` → no row |
| T-29 | C | after all of 8C's reads: no event was appended by them; stock, cost, khata and the owner's order of suppliers byte for byte the same |
| T-30 | C | browser: S-13 to S-16; phone, tablet both ways; English and Urdu, right to left; nothing scrolls sideways |

## 10. Build order

**8A:** cloud: columns, item form, snapshot (out before the hub) → `@pos/domain`: `orderNeed`, texts → events, migration, projection → weekly count (08 rows) → range read and `order-needs` → order commands → screens S-1 to S-7 → print and copy → the approval last. If something slips, it is the approval or the look at earlier versions: neither loses money. Merged, then on trial.
**8B** after 8A is on `main`: cloud first: optional owner-day keys, line kind `petty` → `GoodsReceived` fields, fills, order made afterwards → `ReceiveGoods` checks and correction → bad goods and the two rates → receive screens, list → bill's joined part (14 rows), join commands, lists → owner app.
A recipe for the dishes that sell most, and one tick "Goods" on a petty cash category, are needed on the day it goes live.

**8C**, a branch cut from 8B: `@pos/domain` (`realRate`, `stockMoney`), owner day keys → **cloud**: migration, form field, `delivery-prices`, `stock-money` → hub: `buying`; O-6 and O-4 as shared functions, `stock` → owner screens S-13 to S-15 → S-16, which needs nothing of the others and can come first.
**Release:** the cloud, then the hubs: an older cloud refuses a **whole day** with an unknown key. New cloud with an old hub: "not sent". Going back: the hub first, then the cloud. On `main` only after 8A and 8B.

## 11. Decided, for the owner to object to with the pictures

An item without a limit is never called "too much": the page shows its days and rupees apart, with "Set a limit". (Example: rice, 100 kg, 5 kg a day, Rs 300: "20 days, Rs 30,000", not in the big sum.) A general 3 days for everything would call goods too much that are bought once a month on purpose.
