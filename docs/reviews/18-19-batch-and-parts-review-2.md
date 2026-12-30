# Hostile review 2: 18 v0.2, 19 v0.2, business-questions.md

2026-12-29. Read only. Figures are invented.

| | Verdict | BLOCKER | MAJOR | MINOR |
|---|---|---|---|---|
| 18 v0.2 | **Not ready** | 1 | 3 | 1 |
| 19 v0.2 | **Not ready** | 1 | 1 | 1 |
| Questions | fix two texts | 0 | 1 | 1 |

## Round 1 findings
All 19 of 18 and all 13 of 19 are answered in the rows named, **except**: B-M1 is closed only for an unchanged weight (R2-2, R2-3); B-M5's rule is too wide (R2-4) and its V-9 is new and wrong (R2-1); P-M2 is undone by W-10 (R2-6).

The parts not taken are right:
- **B-m1**: `variance_qty` already shows single units from its own rounded sums. Accepted.
- **B-M5**, `cooked_excluded` for an unticked output: that is its meaning. Accepted for the output, not for lines (R2-4).
- **P-M4**, no weight for a whole in pieces: the loss reads "not known", nothing false. Accepted.
- P-M5 taken further (no weight split at all): accepted. B-m7 without the unreliable rows: accepted.

---

# 18

### R2-1 BLOCKER. V-9 refuses sheets that 08 closes, and one of them can then never be closed
"Every mix in a batch of the day … no count → `409 INVENTORY_COUNT_MISSING`." A mix in the day's set and linked is asked for by 08 already (`close-daily-sheet.ts`, `missing`). V-9 only adds cases where 08 closes today:
1. **Unticked or archived after the batch.** V-9 asks for its count; `RecordCount` refuses it (`checkLineItem('count')` gives `not_cooked_item`, or `404`). The sheet can not be closed until somebody undoes the batch or ticks the item again. V-10's own `cooked_excluded` is never reached.
2. **Count-only mix** (complete recipe, no counted ingredient: `uses_no_counted_ingredient`). E3-4: "A missing count … never refuses the close".
3. **Ticked after the day's first count.** Not in the frozen set; 08 closes without it.

So writing a batch can take the sheet away. The "free" of V-1 is then not true.

**Fix, V-9:** "**A batch never asks for a count that 08 does not ask for.** `INVENTORY_COUNT_MISSING` stays 08's. A linked mix in a batch (made or used) that is not in the day's set and has no count: the batch is in no figure, and every row its lines, its usage and its `partial_items` reach is `cooked_excluded`, as V-10." V-8's `INVENTORY_MOVES_AFTER_COUNT` likewise "only for items 08 asks for (counted daily raw items, linked mixes)". The Count page may show such a mix; nothing waits for it. V-T10: cases 1 to 3 **close**; case 3 without a count is not reliable, with a count exact.

### R2-2 MAJOR. V-7: a mix finished on day 2 gives a certain false shortage on day 2
V-7 sends the later loss into "the next day's difference", where nothing explains it. (The gap was in my round 1 fix too.)
In: 10 meat, 2 other and water; at the count of day 1 it weighs 20 kg. The recipe gives 12.

| | Difference, meat | Beyond | Still |
|---|---|---|---|
| Day 1 | 10 − E(20) = 10 − 16.67 = −6.67 | −6.67 | 0 |
| Day 2, cooked down to 12 kg | 16.67 − 10 = **+6.67 kg, Rs 4,667** | none | **`over`, certain** |

Nothing is missing. Example 1's 13.2 kg drying to 12 gives +1 kg, Rs 700. The entry that would explain it, M into M, is refused (`output_in_lines`).

**Fix.** Drop the refusal `output_in_lines` (V-2, V-3, errors, V-T3); F-1 needs no change. V-7, last sentence: "If its weight changes later, it is weighed again: a batch with the mix itself as its only line (20 in, 12 out), number of batches empty." Beyond = 16.67 − 10 = 6.67, still **0**. The form offers it when the mix has something left: "Weigh again" / "دوبارہ وزن کریں". It also covers a leftover put into the new pot of the same mix, which v0.2 can not write either. Example 6 gets this second half; V-T8 tests it.

### R2-3 MAJOR. V-7: the screen gives nobody a way to follow it
The batch is typed when it is weighed, often the next morning. `business_day_id` is optional and falls to the open day; §5 has no choice of day and no text about it. Saved like that, it gives round 1's +12 kg on day 1 and −12 on day 2, both certain.

**Fix, V-7 and §5:** the form shows its day, and when an earlier closed day has no sheet and the person may write on it, the choice "When did the goods go in?" / "سامان کب ڈالا؟" with "Today" and that date; preset today. When the day has its sheet: "That day's sheet is closed. Do not write this batch." / "اس دن کی شیٹ بند ہے۔ یہ بیچ نہ لکھیں۔" V-T8, V-T22: written next morning on day 1; sheet already there.

### R2-4 MAJOR. V-10, second bullet, makes every batch with an uncounted sub-mix not reliable
It applies to "its output **and each prepared line**". V-3 fills in all lines, also a sub-mix (a sauce) that was never ticked. "No longer counted daily" can not be told from "never" without its history, so each batch of N gets `cooked_excluded` on all it reaches, every time: a restaurant that does not count its sauce never gets a reliable sheet out of Phase 10.
The figure is right without it: 1 kg of raw went into S, S into N: difference 1 − 1 = 0, beyond E(S) − E(N) = 0. What is left of an uncounted S stands as missing, as today.

**Fix, V-10 bullet 2:** "**the output** is archived or not counted daily: the same, with `cooked_excluded`. A prepared **line** needs only its recipe (bullet 1). A line that stopped being linked that day is marked by 08's own E3-5." V-T11: N with a sauce never ticked is reliable; still 0 on a correct day.

### R2-5 MINOR. The line of question 2 has no contract
If the answer is (a), the owner's day needs an optional key (the sum of positive `extra_value_minor` over reliable rows), read as absent by an older app. **Fix, §4 "16 changes":** "If question 2 is (a): optional `shortage.beyond_minor`; absent on a day without a batch."

**Checked and right:** Examples 1 to 6 as written; V-5; V-8; V-14 and V-15 over two days (opening 2, waste 2, count 0: 0); V-18 (14 and 19); event versions; permissions; cost, food cost and Live stock untouched; a day without a batch is today's sheet.

---

# 19

### R2-6 BLOCKER. W-10 takes V-9 over "with the whole and all targets as the items": the sheet can not be closed
W-2 allows items that are not counted daily. By W-10 the close then asks for the count of an unticked whole or part. `RecordCount` refuses that count (`checkLineItem('count')`: `not_a_item`), so the day's sheet stays shut until the cut is undone. It also undoes P-M2.

**Fix, W-10:** take V-9 out of the list and write: "A cut never asks for a count. V-8 asks only about items that have a count that day; after 'No', only items counted daily hold the close, as after a delivery." W-T3: whole and part unticked, no counts: the sheet closes.

### R2-7 MAJOR. W-2, W-11: a mix as target creates goods that never existed
`E(p, qty)` treats the part as **finished p**. What goes into a pot is an ingredient of p. (I passed this row in round 1; that was wrong.)
p per kg = 0.5 x + 0.5 onion. A cut puts 2 kg of trim into p; 2 kg of onion come from the shelf (10 → 8); p weighs and is counted 4 kg = 2 x + 2 onion.

| | Opening | Cut in | Closing | Used | True |
|---|---|---|---|---|---|
| Onion | 10 | **+1** | 8 + 2 | **+1 kg "missing"** | 0 |
| x | 0 | 1 | 0 + 2 | −1 | 0 |

A false shortage of an item that was never in the cut, each time.

**Fix (and less code).** W-2: "A target is any **ingredient**. What goes into a mix goes into stock as an item first, and the batch (18) says that it went in." Then `into another item` = the stock of another ingredient (trim → mince), which is the owner's B4. Delete: E(p, qty) in W-11 and W-19, "a mix's price" in W-15, "for a mix: all it reaches" in W-9, 18 V-10 and the mix reasons in W-10 and §4, the example "Into a mix", the mix parts of W-T8 and W-T15. §10 names it as not built. A help text beside the target: "Goes into a mix? Choose the item it is, then write the batch." / "کسی تیار چیز میں ڈالنا ہے؟ یہاں اصل چیز چنیں، پھر بیچ لکھیں۔"

### R2-8 MINOR. W-14 "at that moment" for a cut written the next day
W-10 allows a closed day; no raw waste does that today. 30 kg at Rs 500 on day 1, 30 more at Rs 700 on day 2, the cut of day 1 written after: Rs 5,000 or, at the average now, Rs 6,000? **Fix, W-14:** "its average **at the cut's place** (its day, before the counts when `in_count`), not the one of now: Rs 5,000." W-T12 gets the case.

**Checked and right:** §3 to the paisa, bought and cut parts in one stock, the bones, §5's readers, the average, food and dish cost, no gate.

---

# Questions

### R2-9 MAJOR. Question 3 says of option (a) what the phone does not do
"The entry, its reason and quantity stand in the list." On the phone they do not: only valued waste gets a line, a reason or an entry (`fold.ts`, `valuedWaste`); a prepared one is only added to a number: "Plus 1 cooked waste entries, not valued here (see Daily sheets on the hub)" (`en.ts:7609`). So 2.4 kg given to staff every night can not be seen on the phone as staff food.
**Fix.** Example: "the phone shows only 'Plus 1 cooked waste entries, not valued here'." (a): "Leave it so now. Item, quantity, reason and name stand **on the tablet**; the phone shows only how many entries there were." Recommendation unchanged. 18 V-15 the same: "the reason stands in the phone's detail for raw goods only".

### R2-10 MINOR. Question 1: "the cost of that cut is 'not known' until you write it"
Writing the price alone changes nothing (W-15, W-16): the cut must be corrected, and only while its day has no sheet. **Fix:** "… is 'not known'. Write the price and correct the cut before that day's sheet is closed; later it stays not known."

**Rupee figures, all recomputed, right.** Q1: 2,142.86 / 2,857.14 (714.29); 2,647.06 / 2,352.94 (882.35 / 588.24); 788.57; 889.41. Q2: 2,100 / 700 / 1,400, and 700 − 40 = 660. Q3: 1,400 + 80 = 1,480. The options of 1 and 2 are now described fairly.
