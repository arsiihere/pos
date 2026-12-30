# Review 1 of spec 15 v0.4, part C (draft)

Fresh reviewer, 2026-12-29, code at `203faf973`. `attack.md` was not read before these findings were made.

**Verdict: NOT READY. 0 BLOCKER, 5 MAJOR, 11 MINOR.** Each MAJOR is a text fix of one row; no new table, event or route.

Every sum was recomputed by hand and is right as written: O-40 (1,800; 2,000; 2,266.67; 1,700; 5,950 / 3 = 1,983.33), O-46 (10 days, 18, 42 kg, 84,000; 3,000; 87,000; 20 days, 30,000), question 1b (85 kg, 25,500), O-42 (1 short, 1 late), 2 % of 12 = 0.24. The faults below are in cases the examples do not show.

## MAJOR

### M-1. O-42: an order nobody has answered is called "came late"
**Row:** a line counts when "its day is over"; late = "not short, and by the end of that day more than 2 % was missing".
**Proof:** a line without a fill stays open with `arrived = 0` (`apps/hub/src/purchase/projection.ts`, `COUNT_ARRIVED`; `reads.ts` `OPEN_LINE`). That happens although the goods came on time:
- the delivery was written without a supplier. The app then asks "Chicken 12 kg came today at 09:05. Is it order 41?" (`queries/order-needs.ts` `OPEN_LINES`, `came`; O-12), and "No" lives on the tablet only (`model.ts` `not_it`);
- "No, it is separate" was tapped (O-23);
- goods written under 8A, before fills existed;
- nobody answered "Did it come?" (R9: "Aaya ya nahi?").

In each the owner reads "Orders: 1. Came late: 1" about a supplier who may have been on time. "Came" is also untrue of goods that never arrived.
**Fix, O-42:** replace "and the line is closed, complete (O-24), or its day is over" by: "and the line is closed, complete (O-24), or its day is over **and something was said about it: goods of it stand, or its day was moved (`PurchaseOrderMoved`) after it was told last**. A line past its day with neither is not counted; the page says so." Add the text "{n} orders have no answer yet: did it come? · 1 order has no answer yet: did it come?" / "{n} آرڈر کا جواب ابھی نہیں لکھا: آیا یا نہیں؟ · 1 آرڈر کا جواب ابھی نہیں لکھا: آیا یا نہیں؟", the field `no_answer` in `buying…suppliers[]`, and to T-23: goods written without a supplier on the day; "separate"; an open line with no answer.

### M-2. O-42: a rest we gave up before its day makes the supplier "short"
**Row:** closed with `elsewhere` / `not_needed` is left out only "when **nothing had come** and its day was not over".
**Proof:** 12 kg told for Friday. Monday 7 kg come (15 T-11 has this very case: "7 of 12 on Monday for Friday"). Tuesday we close the rest "Not needed any more". Something had come, so the exception does not apply; the line is closed and 5 of 12 never came → "Came short: 1". He still had three days, and we said no.
**Fix, O-42:** "closed with `elsewhere` or `not_needed` **before that day, whatever had come; or on that day when nothing had come**". (10 of 12 on the day itself and the rest bought elsewhere stays short, rightly.) §5: the day of the closing comes from `closed_seq`. T-23: add this case.

### M-3. O-40 / §5: money back by share gives a wrong rate for items counted in pieces, and a wrong "Came"
**Row:** "bad less f × itself"; the wire holds `came_qty`, `bad_paid_qty` after that, in "whole stock units"; "the cloud divides".
**Proof:** 4 pieces for Rs 6,800, 1 bad and charged, 850 back. f = 850 / 1,700 = 0.5, bad = 0.5 piece, which the whole-unit field rounds to 1, came = 4, amount = 5,950. The cloud shows Rate 5,950 ÷ 4 = **Rs 1,488**; he asked **Rs 1,700**. The same case in kg is right only because grams are small. It also breaks the row's own "rounded once, at the end". And after the money back the table says "Came 3 kg" (or 3.5) of goods that were 4 kg at the door, while `bad_back_qty` does not grow, so 1 kg vanishes from the page.
**Fix, O-40:** the money back touches the money of the real rate only.
- **Came** = good + bad charged, as it was at the door. **Rate** = amount asked ÷ came. Neither changes later.
- **Real rate** = (amount asked − `back` − let off) ÷ good, where `back` = this line's share of min(sent back, w), exact until the last division.
- "Bad, paid for" = bad × (1 − f), rounded only when shown.

Wire: `amount_minor` (as asked), `came_qty`, `good_qty`, `bad_paid_qty` (shown only, never divided by), `back_minor`, `let_off_minor`, `last`. Table: C with 1,700 back: asked 6,800, 1,700 back; came **4 kg**, rate 1,700, bad paid 0, real 5,100 ÷ 3 = 1,700. C with 850 back: came **4 kg**, rate 1,700, bad paid 0.5 kg, real 5,950 ÷ 3 = 1,983. No real rate in the draft's table changes. T-21: add the 4 pieces.

### M-4. O-45 / O-46 / O-47: a limit in days without a known use has no place on the page
**Row:** O-46 "under 7 sale days, no days"; O-44 no recipe → "no use". O-45 still says a limit is set, so the item is not under "No limit set", and its stock is known, so it is not under "Not known".
**Proof:** first week after going live, or any oil / tissue without a recipe with "Enough for 3 days". The item can only fall into "Nothing above your limits ({n} items)": the owner reads that his limit was checked and it was not. The field's help says nothing about it either.
**Fix, O-45:** "A limit in days works only with a known use (a recipe, and 7 sale days). Without it the item stands under "No limit set" with its own sentence ("How much is used is not known" / "Fewer than 7 days of sales…") and is **not** in the number of "Nothing above your limits"." S-15 help, added: "It needs a recipe that uses this item. Without one write “At most”." / "اس کے لیے ترکیب میں یہ چیز ہونی چاہیے۔ ورنہ ”زیادہ سے زیادہ“ لکھیں۔" T-25: both cases.

### M-5. O-44: an item without a recipe ignores what came after its count
**Row:** "the figure is **its last count, with its day**, not older than 14 days".
**Proof:** oil, at most 20 l, counted 5 l on the 15th, 40 l received on the 20th. The page says "5 l", nothing above; at least 20 l too much is hidden. The other way: 26 l counted 13 days ago and 15 l thrown away since stays "6 l too much, Rs 3,000" in the big sum. The hub knows both moves: `order-needs.ts` has already summed `received`, `transfer_in`, `waste_raw` for that item and drops them only in the `used_not_known` branch. Only the use is unknown.
**Fix, O-44:** "An item no published recipe uses: its last count (not older than 14 days) **plus what came, less what was thrown away after it** (O-6's own parts), with the day of the count and no use." Text "count only": "{qty} by the count of {date} and what came since. How much was used is not known." / "{date} کی گنتی اور اس کے بعد آئے مال سے {qty}۔ کتنا لگا، پتا نہیں۔" Under the sum, when such an item is in it: "{amount} of it may be less: how much was used since the count is not known." / "اس میں سے {amount} کم ہو سکتے ہیں: گنتی کے بعد کتنا لگا، پتا نہیں۔" T-24: 5 l + 40 l; 26 l − 15 l.

## MINOR

### m-1. O-46: use per day of an item that is new
12 kg used in the 2 days since a dish was added, 14 sale days in the window: 12 ÷ 14 = 0.86 a day, so 60 kg = "70 days of goods" and with 3 days 57 kg "too much" (Rs 114,000). It is 10 days. **Fix:** `sale_days` per item = the sale days from the first one in the window that used it (used 0 → all of them); under 7 → not known. Mutton stays 84 / 14.

### m-2. O-45, §4 C-2, §5, T-27: "nothing in the snapshot" is not true of the code
`selectSnapshotOrdering` (`apps/cloud/src/modules/stock-ordering/repository.ts`) sends every row of `stock_item_ordering`. A row kept only for `keep_days` would go out as `{ stock_item_id, stock_unit, suppliers: [] }`, so T-27's "byte for byte" fails. And `readOrdering` (`service.ts`, `unit_changed`) would ask "Enter the limits again" after a unit change for a row that holds no quantity. **Fix, §5 Cloud:** "The snapshot leaves out a row that holds only `keep_days`; `unit_changed` is said only when the row has limits, a safety or a supplier."

### m-3. O-41 against O-50
"Lowest real rate first" is a ranking; O-50 lists "a supplier … ranked … by the system" as not built. **Fix:** order the suppliers by how much came (most first, then name); then nothing on the page points at one of them, as the row wants. Else strike "ranked" in O-50. T-22 follows.

### m-4. O-40: whose money came back is a guess, and the page does not say it
A bill has 1 kg of chicken bad and charged (1,700) and tomatoes; later 1,700 come back for the tomatoes (14 P-16 has an amount and a reason, no item). The chicken's real rate falls from 2,267 to 1,700. **Fix:** keep the rule, add to the foot: "Money back for goods sent back is first taken for the bad goods they charged for on that bill." / "واپس کیے مال کے پیسے پہلے اسی بل کے اُس خراب مال کے گنے جاتے ہیں جس کے پیسے لگے تھے۔"

### m-5. The heading "Bad, paid for"
By O-40 the bill may still be unpaid, and 8B's own words are "They charged for it". **Fix:** "Bad, charged" / "خراب، پیسے لگے".

### m-6. §5 reads: the events that make `buying` new are not named
The pattern it follows (`owner-view/deliveries.ts` `SINCE`) has neither reductions nor orders, so a copy of it would leave a real rate unchanged after money came back. **Fix, name them:** `GoodsReceived`, `ReceiptPriced`, `InventoryEntryReversed`, `DeliverySupplierChanged`, `SupplierBillReduced`, `SupplierEntryUndone`, `PurchaseOrderSent`, `PurchaseOrderMoved`, `PurchaseOrderLinesClosed`. Also: the day last told is **not** `purchase_orders.due_date`, which `PurchaseOrderMoved` overwrites, also by itself after a part delivery (`receiving.ts` `ordersOfNew`); it is read from the event.

### m-7. O-44: when `stock` is worked out again
"After a count, a day opened or closed, or a new config" leaves out an undone or corrected entry and a delivery. A typed 600 kg put right to 60 stays on the owner's phone up to an hour; 40 kg received are missing for as long. The days are kept, so a further run is cheap. **Fix:** "at most once an hour, and again after any inventory event (count, delivery, transfer, waste, undo), a day opened or closed, or a new config."

### m-8. O-44 / §5: "the same function" and "a yield between the days" do not fit as the code is
`orderNeeds` is one synchronous handler: it reads the lines of all missing days in one `readLinesIn(db, merged(missing))`, and `keptDays` hangs on the connection, so the worker's `ownerReadDb` starts empty. Called as it is, the first run is one block of up to 200 ms. **Fix, §5 Reads:** "the worker first fills the kept days one by one, with a yield after each, then calls the same function, which finds them kept; `order-needs` calls it as now." T-24: the figures with and without the yields are the same.

### m-9. §5: the size of the document is not stated
Spec 16 K-7 states it. Here about 330 bytes per item and supplier and 150 per stock item: 60 items × 2.5 suppliers ≈ 50 KB and 200 items ≈ 30 KB, about 80 KB more in a document that is sent whole every minute with an event (the limits are 512 KB packed at the hub, 1 MiB at the cloud, so it fits). **Fix:** write the numbers down and add to T-26: 200 items, 100 with 3 suppliers, stays under the hub's limit with 7 documents. Leave out `buying.from` (= the document's date − 29).

### m-10. §5 `about?` is sent and shown nowhere
O-6 marks an item that an incomplete recipe uses; then the use is too low and "too much" is too high. No text of S-14 says it: "About {qty} is used a day" stands on every item. **Fix:** on such a row "More is used: a dish with it has no complete recipe." / "اصل میں زیادہ لگتا ہے: اس والے ایک کھانے کی ترکیب پوری نہیں۔", or cut the key.

### m-11. O-47 "Set a limit" can change the way an item is ordered
It opens the item's form. "At least / At most" there beat the recipe in the order sum (O-5; `need.ts` `orderNeed`: `limits !== null` first). An owner who only wants the money page to judge the rice may write "At most" and so stop ordering it by its sales; the help only says that the **days** change no order. **Fix:** the button opens the form at "Enough for how many days?" when a recipe uses the item, else at "At most"; the help beside "At most" reads "“At most” counts here, and the order goes by it too." / "یہاں ”زیادہ سے زیادہ“ والی حد چلے گی، اور آرڈر بھی اسی سے بنے گا۔"

## Checked and right

- Nothing here changes stock, cost, khata or the owner's order of suppliers; no event and no hub table. The urgent order is the existing `SendPurchaseOrder`; a double tap or a lost answer is covered by `order_id` and the locked draft (`SendBox.tsx`).
- One line per item in a delivery holds (`packages/events/src/inventory/wire.ts` `onePerItem`), so "a bill of one item" is a bill of one line. `charged_qty` and `sent_back_minor` exist as O-40 needs them; the only reasons of a reduction are `sent_back` and `let_off`.
- A correction keeps the delivery's business date, and "already counted" goods carry the earlier one, so neither makes a supplier late.
- The owner day is `.strict()`, so "the cloud before the hub" is needed and is stated. Old hub, missing key and several branches are covered.
- Three taps are possible with the page as described; `order-needs` already holds the amount, supplier, rate, name and time that O-48 and O-49 show.
- No text names a role or accuses anybody; the Urdu is everyday Urdu.
- Over-engineering: the only piece to cut is the share of the bad **quantity** (M-3). The rest answers a story line.
