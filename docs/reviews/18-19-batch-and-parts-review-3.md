# Hostile review 3: 18 v0.3, 19 v0.3, business-questions.md

2026-12-29. Read only; invented figures. Only what remains.

| | Verdict |
|---|---|
| 18 v0.3 | **Not ready**: 2 MAJOR, 2 MINOR, all in "Weigh again" and the day choice |
| 19 v0.3 | **READY** once R3-5 (MINOR) is written in |
| Questions | figures right; question 2 needs R3-2's sentence |

R2-1 to R2-10 are closed. The closed-sheet rule is right: a closed sheet stays as it is, and a batch written on today instead would give +1 beyond against −11 difference.

## 18

### R3-1 MAJOR. V-7a: "Before" filled with the last count hides a real shortage
The last count is right only when nothing was sold, used or taken since. Meat, recipe 10 gives 12, count of day 1 = 20 kg, cooked down to 60 %:

| Day 2 | Difference | Beyond with 20 left standing | Still | Right "before" |
|---|---|---|---|---|
| 5 kg sold first, 15 → 9 kg | 16.67 − 7.5 − 4.17 = 5.00 | 9.17 | **−4.17**, "less used": hides 4.17 kg | 15: still 0 |
| 3 kg taken, 17 → 10.2 kg | 8.17 | 8.17 | **0: the taken goods are gone from "still missing"** | 17: still 2.5 kg |

The screen has no text saying that sold goods do not belong in "before", and "it hides nothing that was taken away" is not true. V-4 already forbids a filled-in weight for this reason.

**Fix, V-7a:** "'Before' is **empty** and must be typed: what stood there just before its weight changed. Beside it, only to read: 'Last count: 20 kg'. Not weighed then: Estimated, and the rows are not reliable (V-5)." Delete "so it hides nothing that was taken away"; write "A too high 'before' moves goods out of 'still missing'; that is why both weights and the name stand on the entry." §5: "Weight just before. Without what was sold or used since the count." / "تبدیلی سے پہلے کا وزن۔ جو گنتی کے بعد بکا یا استعمال ہوا وہ نہ گنیں۔" V-T8: both rows of the table. Picture 4: 20 kg typed.

### R3-2 MAJOR. §4 (16), question 2: weighing again shows as rupees "beyond the recipe" on the phone
`beyond_minor` adds up only what is above 0. In Example 7 day 1 gives −6.667 (left out) and day 2 +6.667, so the phone says "Beyond the recipe in batches: **Rs 4,667**" although only water went. It happens after every mix that cooks overnight. The sheet's line on day 2 says the same.

**Fix.** F-2: "`extra` = beyond of the batches + beyond of the new weighings (entries whose only line is their own output); F-3 takes off both." The sheet shows the second part on its own line: "Change of weight when weighed again: {qty}, {rs}" / "دوبارہ وزن پر فرق: {qty}، {rs}" (`batch.reweighed_qty`, `reweighed_value_minor`, optional). `shortage.beyond_minor` counts batches only; the new weighings get their own optional `shortage.reweighed_minor`, so nothing leaves the owner's sight. Question 2 (a) adds: "A mix that was weighed again (cooked down, dried) stands on a line of its own; there the rupees may be only water." V-T21: Example 7 gives beyond 0, weighed again Rs 4,667.

### R3-3 MINOR. V-7: only "today or the business day before"
A mix that went in two days ago and was not written fits neither, so "Today" is taken and the sheets go wrong as in review 1. Dp-4 allows any closed day without a sheet or a later one. **Fix, V-7:** "today, or 'Earlier': the closed days that can still be written, newest first; when none is left, the text 'That day's sheet is closed …'." The same for 19 W-10. New text "Earlier" / "پہلے".

### R3-4 MINOR. V-3, V-4, V-12: a leftover in the new pot is read as "more than the recipe"
8 kg of M left, one new batch of 12 in the same pot, 20 out: V-4 says "8 kg more than the recipe", V-12 asks "The recipe gives 12. Is 20 right?". **Fix, V-4 and V-12:** compare with `batches × batch_yield_qty` **+ the mix's own line** (here 20: "The same as the recipe"); `recipe_qty_stock_units` holds that sum. V-T13 gets the case.

## 19

### R3-5 MINOR. W-14's example needs a place that §4 does not give
The fold runs by `order_seq` alone (`mwa.ts:193`). A cut of day 1 typed on day 2 for a whole that has no count on day 1 has no `in_count`, so it lies **after** day 2's delivery: the average becomes 600 and 50 kg × 600 + 5,000 = Rs 35,000 of 36,000 paid; Rs 1,000 is lost. At its place: (20 × 500 + 30 × 700) ÷ 50 = 620, and 31,000 + 5,000 = 36,000.
**Fix, §4 hub migration:** "A cut on a closed day without `in_count` gets the `order_seq` just before the next business day was opened (`opened_seq − 1`), as `COUNTED_PLACE` does for a count." W-14's example adds "average of the whole afterwards: Rs 620". W-T12 checks it, live and after a rebuild.

## Checked and right
18: V-9, V-10, Example 7 (16.667, 6.667, Rs 4,667) and Example 8; a batch written next morning on day 1; "there now" after a new weighing; no cost moves with it. 19: W-2, W-10a, W-11, two entries for a part into a mix. Questions 1 and 3 and all rupee figures of the three.
