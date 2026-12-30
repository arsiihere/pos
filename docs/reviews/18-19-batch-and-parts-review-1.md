# Hostile review 1: 18 batch entry v0.1, 19 one item into parts v0.1

2026-12-29, branch `purchase-8b` @ `66c7edcdd`. Read only: no repo change, no build, no test. My findings were written down before `stories-and-attack.md` was read; its A-n / D-n rows are cited only where they do not hold. Every figure is invented.

| | Verdict | BLOCKER | MAJOR | MINOR |
|---|---|---|---|---|
| 18 | **Not ready** | 1 | 6 | 12 |
| 19 | **Not ready** | 0 | 6 | 7 |

(The question 1 finding, P-M1, is counted under 19; question 2, B-m7, under 18.)

---

# 18 Batch entry

## BLOCKER

### B-B1. V-5, F-5, Example 3: an estimated batch still gives a certain accusation, and the range is no range
F-5 lets the doubt run only from 0 to the batch's own `beyond`. But what is not known is the **finished weight**, and that is not bounded by `beyond`.

1. **The commonest estimated batch** (nothing changed, weight empty): lines = recipe, output = recipe, so `beyond` = 0, p = n = 0, and the row gets no doubt at all. M: 10 meat + 2 other gives 12. In 10 meat, really 9 kg out, all counted or sold: E(M, 9) = 7.5 meat. Difference = 10 − 7.5 = **2.5 kg, Rs 1,750, flag `over`, certain**. Nothing is gone. The hub was told the weight is not known.
2. **Example 3 itself.** In 12 meat, 12 stored, really 10.8 out: E(10.8) = 9. Difference 3, nothing gone. The sheet says "between 1 and 3 kg" missing, Rs 700 to Rs 2,100, `over`. The true figure, 0, is outside the range.

08 does the opposite: an estimated prepared count marks every item it touches `estimated`, so `unreliable` (`sheet.ts:323-335`, `:393`, `:399`). A-3 of the attack ("the total stays certain … today's sums") leaves out that the sheet has now been told.

**Fix (it is also less code).**
- V-5, last sentence: "An estimated batch makes every row its lines or its output reach `unreliable` (`batch.doubt: 'estimated'`). The figures stay visible: the difference, beyond the recipe (estimated), still missing (about)."
- Delete the `estimated:` part of F-5, and `still_high` as an effect of estimated batches. A second end exists only from E3-9 (see B-m4).
- Example 3: "In 12 meat, not weighed, 12 stored: 'about 2 kg beyond the recipe', 'about 1 kg still missing', not reliable."
- Text "between {a} and {b}" only for the opening range, as today. New text "about {qty}" / "تقریباً {qty}".
- V-T5, V-T7: the two cases above must never be `over`.

## MAJOR

### B-M1. V-7: "belongs to the day it is weighed" gives a false shortage on two sheets
Goods mixed on day 1, weighed on day 2 (every overnight marinade). In 12 meat, out 13.2 (= 11 meat).

| | Difference | Beyond (day 2) | Still |
|---|---|---|---|
| Day 1, mix not counted because "not finished" | **+12 (Rs 8,400), `over`** | – | |
| Day 2 | −11 | +1 | **−12, `under`** |
| Day 1, mix counted as it stands, 12 kg = 10 meat (A-7) | **+2 (Rs 1,400), `over`** | – | |
| Day 2 | −1 | +1 | **−2** |

In both cases nothing is missing; written on day 1 with the weight it had at that count, day 1 gives still 0.

**Fix, V-7:** "A batch belongs to the day its goods **went in**. If it is not finished at that night's count, it is weighed as it stands, the batch is written with that weight, and the mix is counted with it. What it loses or gains later stands in the next day's difference." Add the help text on the form ("Not finished tonight? Weigh it as it is."), and a row V-T8b: over midnight, both days still = 0 for an unchanged weight.

### B-M2. V-17: "Σ `beyond` after the item's last count" is wrong when the raw item and the mix are not counted at the same moment
`order-needs` counts raw goods from the raw count and prepared goods from **their own** count (`order-needs.ts:444-447`, `isAfter(m, with_it ?? c)`). `beyond` lumps both sides under the raw item's count.
Raw meat counted 20; then the batch, 12 in, 13.2 out; then M counted 13.2 (= 11 meat). Really there: 8 + 11 = **19**. V-17: 20 + 11 − 1 = **30**: 11 kg too little is ordered. Example 5 passes only because M is not counted after the batch.

**Fix, V-17:** "`there` loses E(line, qty_in) of every line written after the raw item's count (a prepared line: after its own count when that is in the sum, else after the raw item's), and gains E(output, qty_out) of every output written after **its own** count when that is in the sum, else after the raw item's. As for cooked waste (O-6). Summed as fractions, rounded once: down when it adds, up when it takes off." Add this case to V-T16 (expected 19).

### B-M3. §4 "Both widen v1": wrong. `WasteRecorded` and `InventoryEntryReversed` need v2
- Foundation v1.24 D46 (line 504): "Adding a value to an enum in a payload is a shape change: the event gets a new version whose upcaster is the identity … and a fixture of its own".
- 08e-g0 Shared standards (line 263), written for this very work: only an **optional field** may stay in v1; "anything else, a new value in an enum included, is a new version with an upcaster".
- 08 S3 says the same of its own `mode`; 08e T0-12 avoided a new `unreliable_reasons` value for that reason. Fixtures `AlertRaised.v2–v9`, `PaymentRemoved.v2/v3`, `PaymentVerified.v2`, `StaffDirectoryApplied.v2` follow it. `sent_back` (14 I-3) is the one slip, not the rule.

**Fix, §4 "Changed events":** "`WasteRecorded` **v2** (reason + `staff_food`) and `InventoryEntryReversed` **v2** (type + `ProductionBatchRecorded`), each with an identity upcaster, its fixture and the v1 schema kept as it is today (with `sent_back`). `DailySheetClosed` stays v1: optional keys only, the exception of g0." Every place that writes `schema_version: 1` for these two moves with it. 19 adds its value as one more version, or, if both ship together, v2 carries both.

### B-M4. V-13, V-14: staff food can be counted twice, and that hides a real shortage
Staff meals already exist twice in the sums: a comp of category `staff_meal` (`comp-line.ts:80`) and a void with `staff_meal` (`usage.ts:451`); both are in `theoretical_usage`. A leftover given to staff that is punched at the counter **and** written as waste "Staff food" is taken off twice: opening 2 meat, closing 0; waste 2, recipes 2: used 0, difference **−2**. If 2 kg are really gone as well, the sheet shows **0**. V-13 warns only about dishes from the menu that were sold.

**Fix, V-13 / V-14:** on the waste form, when "Staff food" is chosen: "Already entered at the counter as a staff meal? Then write nothing here." / "کاؤنٹر پر اسٹاف کے کھانے میں لکھ دیا ہے؟ تو یہاں کچھ نہ لکھیں۔" V-T13 gets the case punched once, written once, never both.

### B-M5. V-2, F-1: nothing is said for an explosion that is not whole, so `beyond` can hide everything
"Complete-enough" is not a rule. F-1 takes E as exact, but `explodeStockItem` returns `partial` with less or nothing in it (`costing.ts`, `emptyPartial`, `leaveOut`).
- M is archived, unticked or changes its unit between the batch and the close. E(M, 13.2) = {} (or a figure in another unit), so `beyond` = the whole **12 kg meat, Rs 8,400**: "Beyond the recipe", nothing still missing. 08's `cooked_excluded` marks the row only when M was in the day's frozen set or counted that day (`close-daily-sheet.ts` `dayPrepared`); a mix first ticked, made and unticked after the first count is in neither.
- A recipe line without its yield: E leaves the item out, the line's quantity stands whole in `beyond`.
- The error has no reason for it: `no_recipe | not_counted | output_in_lines`.

**Fix.** V-2: "a recipe whose explosion is `costed`; else grey, 'The recipe is not complete' / 'ترکیب مکمل نہیں'", and `PRODUCTION_NOT_POSSIBLE` reason `recipe_incomplete`. New row after F-3: "At the close, when the explosion of an output or of a prepared line is `partial`, or a side's unit is not the item's unit now, the batch is in no figure and every row its raw lines, its usage and its `partial_items` reach is `unreliable` with 08's own reason `cooked_partial` (unit: `baseline`, G-7 b)." V-T2, V-T19: archived, unticked, unit changed and yield removed after the batch.

### B-M6. V-8: one yes or no for several counts; the honest "Yes" hides a shortage
Raw meat counted 20 at 22:00, the batch (12 in) after it, M counted 13.2 at 23:00, the batch typed at 23:30. "Was this already in the count?" For the mix the answer is yes. With `in_count: true` the raw 20 stands as if it had been counted after the batch: closing 12 kg too high, difference −11 (nothing missing) or −9 with 2 kg really gone: `under`, the 2 kg are hidden.

**Fix, V-8 and the texts:** keep the one boolean, name the items and ask for all: "Were **all** of these counted after it was made? {names}" / "کیا یہ **سب** اس کے بننے کے بعد گنی گئیں؟ {names}"; answers "Yes, all after it" and "No, or not sure: count again". The hub cannot check it, so the close names the batches answered "yes". V-T9: raw before, mix after.

## MINOR

- **B-m1. V-T6 "always gives still = 0" is false by rounding.** Closing, waste, recipes and `extra` are rounded apart. Recipe 1 g gives 3 g; 20 g in, 62 g out, 31 g counted, 31 g thrown away: used = 20 − 10 − 10 = 0, extra = 20 − 20.67 → −1, still = **+1 g**. Fix: V-T6 says "at most 1 stock unit for each rounded sum (closing, waste, recipes, extra)", and rows within that show nothing.
- **B-m2. V-19 names no permission.** A command declares exactly one (`registry.ts:62`), and "Never allow" (T5-13) works per permission; "any of its permissions" needs a place in `HANDLER_CHECKED_COMMANDS` and cannot be denied. Fix: "`RecordBatch` and the form's read need `record-waste`; undo needs `reverse-inventory-entry`. Both come with the screen."
- **B-m3. V-7 "as other entries" is not so.** Receive, transfer and raw waste take only the open day (`receive-goods.ts:47`, `record-waste.ts:83`). A closed day is the rule of counts and of prepared waste, which also refuses `later_sheet` and asks `close-daily-sheet` (`record-waste.ts:52-73`). Fix: "the open day, or the day rule of prepared waste (Dp-4)". `INVENTORY_SHEET_CLOSED` is reserved and unused (`errors.ts:225`): take it out, a sheeted day is `INVENTORY_DAY_NOT_ALLOWED`; add `BUSINESS_DAY_NOT_OPEN`, `INVENTORY_NOT_CONFIGURED`, `STOCK_ITEM_NOT_FOUND`.
- **B-m4. §3 flag against `variance_flag` and `opening_doubt`.** `sheet.ts:391` raises `used_after_count` when the two ends of the **difference** have different flags. With a batch, `flag` judges `still`, so a row certain on `still` stays `unreliable`, or the reverse. Fix: "`variance_flag`, `high.variance_flag` and the `used_after_count` doubt are worked out on `still` when the row has a batch; `variance_qty`, `_bp`, `_value` do not change." Also: `still_qty` is null when the difference is null (baseline), `extra_value` / `still_value` null without a cost.
- **B-m5. V-12 after the count.** The Close screen already has "Leftover thrown away", which writes waste and recount in one action (Dp-4). V-12 opens the plain waste form, so the same leftover then needs a second count by hand. Fix: with a count of the mix on that day, both "Throw away" and "Staff food" use that action (it gains the reason). Say also **where** "What to do with what is left?" stands; §5 has no place for it.
- **B-m6. V-12 "Put into another item"** leaves the batch number at 1: 2.4 kg M into N (5 kg a batch) with 2.4 kg out reads "2.6 kg less than the recipe" and then "Is it right?" (below half). Fix: opened this way the number of batches is empty, no comparison with the recipe's weight, no V-10.
- **B-m7. Question 2, "Beyond the recipe in batches: Rs 700"** is not defined: which rows, and are minus figures taken off? In Example 1 it could be Rs 700 or Rs 660 (700 − 40). Fix: "the sum of `extra_value` above 0, over all rows with a known cost, `ok` ones included; less than the recipe is not taken off." Both options are otherwise described correctly; 2,100 / 700 / 1,400 are right.
- **B-m8. No words for less than 0.** "Still missing: −2 kg" on an `under` row. Fix: a second text "Still less used: {qty}" / "اب بھی کم استعمال ہوا: {qty}". The Urdu "اب بھی کم" alone reads as both; use "اب بھی کم نکلا".
- **B-m9. V-13's sentence "Its recipe already counts it" is true only when the dish's recipe holds these goods.** 2 kg given into a dish without them stand as missing. Fix: "Into a dish whose recipe has it? Then write nothing."
- **B-m10. V-14 "a line of its own on the owner's waste page".** The card lists by item, not by reason (`Leakage.tsx:201-228`); the reason stands only in the detail; prepared waste has no rupees there at all ("counted, unvalued", G-7). So Rs 1,480 of Example 4 appears nowhere on the phone, and raw staff food counts as leakage. Fix: say so; the reason needs its label (07); claim only what the page shows.
- **B-m11. §6.3 and §4 on the cloud.** The hub sends no inventory events to the cloud, only the owner day document and the suppliers' lines, so "an older cloud refuses the widened events" is not true. What needs the cloud first is `shortage.unreliable[].reason`, a closed list (`owner-day.ts`, `OWNER_SHORTAGE_REASONS`): `doubt` needs a new value there, `batch_estimated`, whatever question 2 answers; without it `reasonOf` throws (`shortage.ts`) and the day has no shortage. Fix: rewrite §6 points 1 and 3, add the value to the 16 row.
- **B-m12. Gaps and YAGNI in §4.** (a) All lines 0 is accepted and makes `beyond` = −E(output): refuse (at least one line above 0). (b) `EnteredQty` starts at 1 (`parts.ts:33`), so a line of 0 needs "left out of the event", not 0. (c) The replacement's shape in `ReverseInventoryEntry` is missing, and its lookup reads only `inventory_moves` (`reverse-inventory-entry.ts`, `ENTRY`): name the change. (d) Cut `lines[].changed` (nobody reads it), `items[].staff_food_qty` (the owner asked for the way, not for a column), and the second close read: `order_seq` is in `production_lines` and the counts are read already, so one statement is enough.

## Checked and right
Examples 1, 2, 4 and 5 to the gram and rupee; F-1 to F-4 for several batches, a mix in a mix, a forgotten batch (stays in "still"), corrected and undone ones; a recipe with other quantities between batch and close (both sides use the recipe of the close); no batch = today's bytes; average cost, dish cost, food cost and Live stock untouched; statement pin + 1; Urdu words match the repo's; no role, no real figure or name.

---

# 19 One item into parts

## MAJOR

### P-M1. Question 1 does not compare the two options fairly, and says something about the app that is not so
1. **Bones.** The "by market price" column gives bones Rs 0, as if the method did it. By W-16 it does not: bones without a price and **not** ticked "Worth nothing" make the whole cut fall back to weight. The tick is needed for both, and with it "by weight" gives A = B = Rs 714.29, bones 0, no Rs 1,111 waste. That is hidden in brackets as a weakness of weight only.
2. **"250 g in a dish" (138.89 / 220.59) and "the figure you see when you set a price"**: the owner app shows today's cost nowhere (no `todays_cost` in `features/owner`; the prices page shows deliveries). A dish's cost comes from the set price and is the **same** in both options. Today's cost stands on the tablet's Inventory screen, on the sheet and in raw waste.
3. "A dish of A looks about Rs 82 cheaper than it is" is measured against the market split, not against buying: 225.00 − 138.89 = **Rs 86.11**.

**Fix:** three columns: by weight; by weight, bones worth nothing (A and B 714.29); by market price, bones worth nothing (882.35 / 588.24). Drop the two dish rows; keep "1 kg of A missing" (556 / 714 / 882) and "1 kg of A thrown away". Say: "The dish cost does not change with your answer." Correct the last sentence of "What it touches" and W-18 the same way. All other figures are right, and (c) is described correctly.

### P-M2. W-2, W-1: "counted daily" for the whole and every part shuts restaurants out
08 takes receipts and waste of any ingredient, ticked or not (E3-2, `items.ts` `checkLineItem('raw')`), and 15 O-2 has weekly items. R2: no forced workflow. By W-2 a restaurant that counts bones once a week, or never counts the whole, cannot write a cut; its parts then read "less used" and a real shortage of a part is hidden: 3 kg of A cut in, 0.8 kg gone, not written: difference −2.2. D-17's reason ("a part would vanish") does not hold: such an item has stock moves and no sheet row, as when it is received.

**Fix, W-1 / W-2:** "The whole and a target may be any ingredient. An item not counted daily has its moves and no sheet row; its cost is the set price (E3-13). A **mix** as target still needs a recipe and 'Count daily' (18 V-2)." Drop the reason `not_counted_daily` for ingredients, the ban on unticking, the text "Turn on 'Count daily' …", picture 2's refusal. The list page says beside such a row "Not counted daily: no shortage is worked out." W-T1 changes, and a test: whole never counted, parts counted, A short by 0.8 kg is named.

### P-M3. W-10: "estimated … word for word, by F-5's test" cannot be applied to a cut
18 V-5 stores **the recipe's weight** when the weight is empty; a cut has none, and W-6 says an empty row means "none came out". F-5 works on `beyond`; a cut line in stock has no `beyond`, only `cut in` / `cut out`, so p and n do not exist. And 18's F-5 is itself wrong (B-B1).

**Fix, W-10:** "Estimated: every quantity is still typed, as a guess. An estimated cut makes the whole and every target it names (for a mix, what it reaches) `unreliable`, `cut_doubt: 'estimated'`; the figures stay visible." Take 18 V-T5 and V-T11 out of W-T14.

### P-M4. W-1, W-8: waste and percent do not work when the whole is in pieces
W-1: waste is "weighed in the whole's unit". A whole kept in pieces (10 birds, 4 fish) then has waste in **pieces**. W-8's "% of the whole" and "pieces per kg" also need a weight the whole does not have.

**Fix.** W-1: "Waste is weighed in g, or in ml for a whole kept in ml." W-8: "With a weight of the whole: % of its weight, or pieces per kg. Without one: per piece of the whole ('0.9 kg per piece', '2 per piece'). A cut without the figure the row needs is left out of that average." W-9 uses `weight_g` for a whole in pieces, as §4 already has it. W-T4, W-T5: a whole in pieces, with and without its weight.

### P-M5. W-16: one missing price moves the whole cut to the other method without anyone deciding it
A has a price, B has one, a third part (a 0.2 kg trim) has none and no tick: A goes from Rs 882 to about Rs 694 (5,000 ÷ 7.2), and back the next day when the price is typed. The average of A then holds two methods. The event stores the method, but nothing asks.

**Fix, W-16.2:** weight is used only when **no** carrying row has a price (or, if the owner answers (b), always). When some have one and some do not: no split yet, "Cost not known: no price for {names}. Write the price, or tick 'Worth nothing'." The parts arrive unpriced, as an unpriced delivery does (E5-9), and the list page warns about such a row when it is made. If the owner prefers the fallback, he must see this in question 1.

### P-M6. §4 "Owner app: … the last 10 cuts of a branch, read from the events the cloud already has"
The cloud has no hub events: its only ways in are the owner day document and the suppliers' lines (`apps/cloud/src/modules/owner-view`, migration 0030); no table of `ItemCut` or any other inventory event exists. The page and picture 6 cannot be built as written. The owner's B6 ("the app shows their average") is met on the tablet (W-8).

**Fix:** cut the sentence, and with it the averages on the list page. Picture 6 becomes the tablet's day list: one cut with its cost per part, one with "Cost not known". If the owner wants it on the phone, that is a key in the owner day of its own, later.

## MINOR

- **P-m1. §7 "opens only when all branches report a hub version".** The cloud hears `hub_version` only at registration (`hub-registration/schemas.ts:9,30`), so it goes stale with the first update. Nothing breaks without the gate: an older hub ignores the key. Fix: cut it; the release note says hubs first, then the first list.
- **P-m2. W-12 and W-20:** a cut into a mix is not in W-20, so `there` of the raw goods misses E(p, qty). Fix: "`there` also gains E(p, qty) after p's own count", with the anchors of B-M2. W-T13 gets the case.
- **P-m3. §5 names readers, not the traps.** `sumMoves` ends in `else s.waste_cooked +=` (`close-daily-sheet.ts:208`), so an unknown kind counts as prepared waste in silence; `moveStep` books every unknown kind as stock in (`item-steps.ts:37-39`), so `cut_out` would **add**; `order-needs.ts:438` gives NaN; `costStart` takes any priced step as a receipt (`mwa.ts:240`), so a cut in would start an average again, against the table. Fix: name the four, make them exhaustive over `MoveKind` (compile error, not a test that reads SQL), and give the fold step a mark "from a cut".
- **P-m4. Errors.** `PRODUCTION_FAR_OFF { recipe_qty }` has no meaning for a cut (W-9). Fix: details `{ whole_g, parts_g }` there. `ItemCut` in `InventoryEntryReversed` is a new version (B-M3).
- **P-m5. W-16, all rows "Worth nothing"** (or only waste came out): W-T9 says "then none", W-17 says 0 is real for such rows. Fix: "every such row 0, `split: 'none'`, and the cut says 'Rs 5,000 went onto no part'."
- **P-m6. §4 `cutting_rows`:** "one version number per whole" has no column or table. Fix: name it.
- **P-m7. W-4 against the average "of the last 10".** The number 10 is fixed in code; that is fine as a display choice, but say so, since "nothing fixed" is the first rule. The Urdu line "پورے کا {pct}٪۔ پچھلی {n} بار کی اوسط" is good.

## Checked and right
§3 to the paisa: 2,647.06 + 2,352.94 = 5,000; 882.35, 588.24; (1,800 + 2,647.06) ÷ 5 = 889.41; 0.8 kg = Rs 711.53 = 22.9 %; the whole 0; "cut not written" 10 kg / Rs 5,000 and −2.2. W-21: 5 − 4.4 ÷ 0.9 = 0.111, 4.5 − 4.4 = 0.1. Bought and cut in one stock; waste of a cut not also in the day's waste (nothing twice); W-12's sign; a part cut again; one part from two wholes; food cost and dish cost unchanged; no yield, name or number preset; no role; no real figure or name.
