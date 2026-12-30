# 08e Phase 8, parts A and B: attack on the purchase-order stories

Read: `docs/stories/08f-purchase-orders.md` (PO-1 to PO-10, PO-14, PO-15, R1 to R24), spec 14 v0.3, 08 v1.4.10 (the current file; the task named v1.4.9), Foundation v1.23, and the code at `19ab8407d`. Names and rupees are invented. "O-n" is the answering rule in `docs/specs/15_Purchase_Orders_Spec_v0.1.md`. The decisions under "Faislay" are not touched.

**Count: 7 BLOCKER, 19 MAJOR, 13 MINOR.**

## BLOCKER

**B-1. PO-2 / N-7: a weekly item cannot go into the daily count.**
Today an item is either ticked (daily set) or it cannot be counted at all: a count of an unticked item is refused `not_a_item` (`apps/hub/src/inventory/items.ts:137-140`). If rice is put in the set only on Mondays, on-hand and its average start again after every day whose set does not hold it (`packages/domain/src/inventory/mwa.ts:239`, E3-14).
*Example:* rice bought at Rs 300 all month, Rs 340 last Friday. On Monday the average is Rs 340, not Rs 310, and the sheet says "first count" every week, so a missing 8 kg (Rs 2,720) never shows.
*Rule (O-2):* a weekly item stays unticked and gets its own field, the weekday. `RecordCount` accepts it, its count is outside the sheet, the average and the closing question.

**B-2. R6: the system has no "what is there now".**
`onHand` is last count + moves; it never subtracts sales (`mwa.ts:84`), and it starts again for unticked items. Usage by recipe is read for one business day only (`apps/hub/src/inventory/usage.ts:132`, `:455`).
*Example:* rice 50 kg counted Monday, 30 kg sold by Saturday. "Available" would read 50 kg, the order would be 0, and Sunday runs out.
*Rule (O-6):* one new read: last count + received + transferred in − wasted − used by recipes on lines sent after the count. The day query's lines are widened to a range, `usageOf` (`usage.ts:510`) is reused.

**B-3. R6 forgets goods that are already in the count, and transfers.**
A delivery written after its goods were counted is marked `already_counted` (`packages/events/src/events/inventory/GoodsReceived.v1.ts:37`, E5-12). "Last count + receipts after it" adds it again. Transfers in are missing from R6 altogether.
*Example:* 10 kg came at 21:00, counted 23:00 (20 kg in all), its paper written next morning. By R6: 30 kg there; tomorrow's order is 10 kg, Rs 17,000, short.
*Rule (O-6):* a delivery marked "already counted" is never added; packets transferred in are.

**B-4. PO-8: two tablets receive the same order.**
`command_id` only stops the same tap twice. Two people, two commands: both are written, stock and debt twice.
*Example:* order 41, 12 kg at Rs 1,700. Two phones save it: 24 kg in stock, Rs 40,800 owed instead of Rs 20,400.
*Rule (O-22):* `ReceiveGoods` carries the order's last change it saw. Newer → `409 PURCHASE_ORDER_CHANGED`; the form reads again and shows "12 kg came at 11:05".

**B-5. R3 / PO-3: an order made during the day ignores the rest of today.**
The story's sum is right only after the last sale. Ordering is allowed at any time (Faislay).
*Example:* 16:00, 30 kg there, today still needs 25 kg, tomorrow 40 kg. Story: 40 + 4 − 30 = 14 kg. Tomorrow opens with 5 kg + 14 kg = 19 kg for a need of 40.
*Rule (O-4, O-5):* need = what is left of today + every day up to the chosen day, both shown and changeable. With the day closed "rest of today" is 0 and the story's 24 kg comes out exactly.

**B-6. 8A alone counts arrived goods twice.**
Between 8A and 8B an order cannot be received against. The goods come, `ReceiveGoods` adds them to stock, and the order is still in transit until its day is over.
*Example:* order 12 kg due Tuesday, received Tuesday 09:00, new order Tuesday 16:00: there 12 + in transit 12 = 24, order 0; Wednesday is short by 12 kg.
*Rule (O-12, O-13):* 8A ships closing with the reason "It came", asked at the top of the order screen for everything due today or before. 8B makes it needless.

**B-7. Goods received without picking the order.**
R11 forbids guessing, R20 then makes a second, "made afterwards" order, and the first stays in transit.
*Example:* 12 kg from Karim Traders written without order 41. Order 44 is made by itself; 41 still says 12 kg on the way; the next order is 12 kg too small; later "12 kg never came" stands against Karim Traders.
*Rule (O-23):* no guess, a question: an open order of that supplier with one of these items → `409 PURCHASE_ORDER_OPEN`, "Is this order 41?". "No, it is separate" goes on.

## MAJOR

**M-1. PO-5 / R8: goods that come after the day they are needed.** 20 kg due Friday lowers Tuesday's order to 4 kg; Tuesday is short 20 kg. *Rule (O-7):* for recipe items only goods due up to the last day bought for count; for limit items all of them.

**M-2. R9: "not here on its day" on the day itself.** At 09:00 an order due today is not late; at 23:00 it probably will not come. By the letter it counts until midnight. *Rule (O-12):* counted, but asked first: "Came / Comes on another day / Will not come". Late = the hub's "today" (`apps/hub/src/suppliers/page.ts:16`) is after the day; then not counted, red with the words.

**M-3. An item with limits that is also in recipes.** Oil: recipes ask 6 l, limits ask 16 l; both rules make a line, 22 l, Rs 3,000 too much. *Rule (O-5):* limits win when set, else recipes; never both.

**M-4. PO-3: marinated chicken counted at another time than the raw.** Raw counted Sunday 23:00 (20 kg), 10 kg marinated Monday, marinated counted Monday 23:00 (10 kg). Adding gives 30 kg where 20 kg is. *Rule (O-6):* the prepared part is added only when both were last counted in the same business day; otherwise it is named: "10 kg marinated is not included".

**M-5. Partial recipes.** R7 speaks of dishes without a recipe. A recipe can also be incomplete (`usage.ts` marks it `partial`). A dish missing its oil line gives an order quietly short of oil. *Rule (O-4):* both are named, with their number of plates.

**M-6. Same weekday last week was closed, or the system has no sale of that day.** Eid Monday: 0 karahi, order 0, no word. *Rule (O-4):* go back up to four weeks to the last such day with a sale, name the date used; none → empty and said, never 0.

**M-7. Two people order the same item at once (R10).** Both opened the screen at 16:00; the second saves at 16:10 with a sum that does not know the first: 24 kg twice, Rs 40,800 too much. *Rule (O-9):* `SendPurchaseOrder` carries `as_of_seq`; an order or delivery of these items since → `409`, the form shows it, a second tap sends anyway. News, not a stop.

**M-8. PO-7: saved, but never given.** An order closed by "Save" and never sent counts as on the way. 16 kg is awaited that nobody asked for. *Rule (O-9):* an order exists only by "Print", "Copy for WhatsApp" or "Told by phone". Before that it is a draft on that tablet and counts for nothing.

**M-9. PO-7: a new version after goods came.** Order 12, 7 came, new version says 6: "7 of 6, −1 left", and "ordered 12, came 10" is gone. *Rule (O-11):* a new version only until the first goods; afterwards only a new day, or closing the rest.

**M-10. PO-9: "0.2 kg left" for ever.** 12 ordered, 11.8 on the scale. The order stays open, turns red tomorrow, and the list of "did not come" fills with noise until nobody reads it. *Rule (O-24):* up to 2 % left counts as arrived; the difference is still shown.

**M-11. One trip, one bill, two orders.** Rest 5 kg of order 41 and 10 kg of order 44 come together. A delivery holds one line per item (`packages/events/src/inventory/wire.ts:32`, `:83`), so one of the orders stays open. *Rule (O-21):* a delivery may fill up to 5 orders of one supplier, the oldest first.

**M-12. Supplier switched off while an order is open.** `ReceiveGoods` answers `SUPPLIER_INACTIVE` (`apps/hub/src/suppliers/receiving.ts:23`); goods at the door cannot be written, against R24. *Rule (O-25):* allowed for an order sent before. An archived item is unknown to the hub (`items.ts:122`): its line is shown grey with the frozen name and what to do; the rest of the delivery is saved.

**M-13. PO-10: a line of 0 good kg.** 4 kg came, all 4 bad. A receipt line needs at least 1 unit, a receipt at least one line. *Rule (O-26):* bad goods are a list of their own beside the lines. Nothing good at all → no delivery; the order gets a new day or is closed with "It was bad".

**M-14. PO-10 with full pay makes the supplier look dearer.** 4 kg at Rs 1,700, 1 kg bad, Rs 6,800 paid. The last rate is amount ÷ quantity (`apps/hub/src/inventory/bills.ts:36`): Rs 2,267. The owner app says "33 % dearer" and the next delivery at Rs 1,700 asks "wrong rate?". R12 and R15 collide. *Rule (O-27):* the stock's cost uses good kg (2,267, R15); every comparison of rates uses kg charged (1,700).

**M-15. PO-10 and 14 P-16 for the same bad kg.** Refused at the door (amount already without it), then somebody also uses "Reduce the bill": Rs 1,700 off twice. *Rule (O-28):* that form says "1 kg was sent back at the door; the amount is without it" and asks once more.

**M-16. PO-15: Rs 4,000 of 10,000 has no home in the khata.** A bill is wholly petty cash (weight 0) or wholly owed (`apps/hub/src/suppliers/projection.ts:95`). A payment with a new source would need changes in five places and lose its bill when the delivery moves to another supplier. *Rule (O-32):* the joined money is a part of the bill, exactly like a reduction: it lowers what the bill weighs, moves with it, goes with it. Bill 10,000, joined 4,000, owed 6,000.

**M-17. PO-15 / R22: joined twice.** Two people join the same Rs 2,600 to two deliveries: Rs 5,200 of debt gone for Rs 2,600 spent. *Rule (O-31):* one standing join per petty cash entry (`409 PETTY_CASH_JOINED`), its parts at most what was spent, all parts of a bill at most the bill.

**M-18. PO-15: which petty cash can be joined.** An advance not settled yet has no known spending: 3,000 given, 2,600 spent. Money paid to a supplier from the counter is already on his page (14 P-22). *Rule (O-30):* plain cash out, and a settled advance with what was **spent**; never an open advance, never a counter payment to a supplier.

**M-19. "Already paid" chosen by mistake cannot be put right.** `ChangeDeliverySupplier` refuses the same supplier (`apps/hub/src/suppliers/commands/bills.ts:135`), and a bill already paid from petty cash weighs 0 for good. Rs 10,000 with Rs 4,000 petty cash marked "Already paid": Rs 6,000 is never owed. *Rule (O-34):* the same supplier is accepted when it turns "already paid" into "pay later".

## MINOR

- **m-1. Correction of a received order.** The replacement is built field by field (`reverse-inventory-entry.ts`) and would lose order and bad goods. *O-29:* both are carried; a correction may also name another order.
- **m-2. Undo of a delivery.** Nothing may remain filled or joined. *O-29, O-33:* what is left is always worked out, never stored, so the order opens again by itself; the petty cash entry returns to "not joined".
- **m-3. Pack above the most.** 16 kg needed, pack 5 kg → 20 kg, 24 kg there against a most of 20. *O-8:* rounded as R5 says, with "4 kg above the most".
- **m-4. A person types 12 kg where the pack is 5 kg.** R5 would make it 15 against his will. *O-8:* 15 is proposed, "Keep 12 kg" is one tap.
- **m-5. PO-6: split before or after rounding.** 24 kg split 12 / 12 with a 5 kg pack on both gives 30. *O-8:* each line once, and the total says "6 kg more than needed".
- **m-6. An old count.** After two missed Mondays the sum is a guess over weeks. *O-6:* older than 14 days → "not known", the person types the amount. This also bounds the read (14 days of sales).
- **m-7. A recipe changed yesterday.** Need uses the recipes of now; what was used uses the recipe the sale was costed with, as today.
- **m-8. An item's unit changed (g → piece) while an order is open.** The left amount has no meaning. *O-25:* that line is only closable; limits and packs in the old unit are ignored and the owner app says so.
- **m-9. Order number after a restore from backup** may repeat. Accepted; day and supplier stand beside it.
- **m-10. No day open.** Orders are allowed, receiving needs the open day as now (`receive-goods.ts:45`). The preset day to cook for is the next day without a business day.
- **m-11. PO-14's "12 of 50" counts late papers too.** Goods ordered by phone and never written down also count as "without an order before". That is what the owner wants to see; the text says "written without an order before", not "without permission".
- **m-12. A petty cash entry that is only partly goods.** 2,600 = 2,500 goods + 100 fare: "100 not joined" for ever. *O-31:* "The rest is not goods".
- **m-13. The stories say PO-15 joins "to an order".** The money belongs to a delivery's bill: an order may have three. *O-31:* the screen shows orders, the join names the delivery.

## Part C is not blocked

Kept in events without a field for C: ordered and proposed amount, first and moved day, arrived per delivery, bad and charged amounts, reason of closing, supplier per order, made before or after. PO-11, PO-12 and PO-13 can be read from these.

## Cut (YAGNI)

- Monthly counting (PO-2 asks weekly and daily).
- Drafts on the hub; a draft lives on the tablet, as in Inventory now.
- A new kind of alert for the approval; the order waits in the order list.
- A cancel text to the supplier; closing the rest is ours, he is told by phone.
- Joining a delivery to an order afterwards; a correction of the delivery does it.
- Joining petty cash inside the receive form; "Already paid" is there already.
- Orders in the owner app; only the count of PO-14 goes up.
- Adding a dish that did not sell last week to the forecast; change the item's amount instead.
- Events that take joins back when a delivery is undone or moved; the bill carries them.
- Any field for part C.
