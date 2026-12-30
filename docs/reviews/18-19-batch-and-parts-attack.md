# Batch entry (N-2) and one item into parts (N-9): stories, rules, attack

**Where this differs from `18-batch-spec-v0.3.md` and `19-parts-spec-v0.3.md` (after two reviews), the specs win: A-3, A-7, A-8, A-17, A-25, D-3, D-6, D-9, D-17 and the event version note are replaced.**

Paper only; no code before the trial. Base: `docs/stories/08g-batch-and-parts.md` (the owner's second answer), 08 v1.4.11, 14 v0.3, 15 v0.3, 16 v0.2 and the code of branch `purchase-8b`. **Every item, recipe, weight, yield and price here is an invented example.**

## 1. How the sheet counts today (read in the code)

For each item ticked "Count daily" (`computeSheet`, `explodeStockItem`):

```
closing    = raw count + Σ E(prepared item, its count)
used       = opening + received + transfer in − waste − closing
recipes    = sold + comped + void waste + staff meals, through the recipes
difference = used − recipes
```

`E(p, q)` = the counted raw items the published recipe needs for quantity q of prepared item p, taken **when the sheet is closed**, "as bought" (yield % applied), at most 3 mixes deep.

- No batch is recorded. A prepared item is known only by its count, and its raw part comes from the recipe.
- So the kitchen's extra goods and goods that are really gone stand in one figure. The recipe needs 10 kg, 12 kg went in: 2 kg show as "used more than the recipes".
- The reverse is worse: 9 kg went in where the recipe needs 10, and 1 kg of raw meat is gone. The sheet shows **0**.

## 2. What a written batch changes

For batch b and counted item x:

```
beyond(b, x)     = Σ inputs E(input, quantity in)[x] − E(output, quantity out)[x]     (E of a raw item is itself)
still missing(x) = difference(x) − Σ over the day's batches beyond(b, x)
```

`used`, `recipes` and `difference` do not change. The batch only **splits** the difference. No batch: nothing is added to the row, and it is today's, byte for byte.

**Why it is exact.** If I went in, O came out and S was sold, the shelf lost I and holds E(O) − E(S) more of the mix. So difference = I − E(O) = `beyond`. What is left over cannot be explained by the batch.

**Worked example.** Mix M: 10 kg meat + 2 kg other gives 12 kg. Meat Rs 700/kg, other Rs 200/kg. Written: 12 kg meat and 2 kg other went in, 13.2 kg came out. The recipe needs 11 kg meat and 2.2 kg other for 13.2 kg.

| | Meat | Other |
|---|---|---|
| Opening | 20 | 10 |
| Raw count at night | 6 | 8 |
| M at night 7.2 kg, as raw | 6 | 1.2 |
| Closing | 12 | 9.2 |
| Used | 8 | 0.8 |
| Recipes (6 kg of M sold) | 5 | 1 |
| Difference (today's figure) | **+3** (Rs 2,100) | −0.2 |
| Beyond the recipe, from the batch | +1 (Rs 700) | −0.2 |
| **Still missing** | **+2 (Rs 1,400)** | 0 |

## 3. Refined stories: batch

- **B-1 Write a batch.** I pick the mix, say how many recipe batches, type the real finished weight, save. Done when: a normal batch takes one pick, one number and Save.
- **B-2 See the difference.** After I type the weight: "1.2 kg more than the recipe". Done when: it shows after typing, not before, so that nobody copies the recipe's figure (as on receiving goods, PO-8).
- **B-3 Something else went in.** I can change any amount or add another item. Done when: 12 kg instead of 10 can be written, and a changed line stands out.
- **B-4 Not weighed.** I tick "Estimated". Done when: the batch and the sheet both say "estimated".
- **B-5 Beyond the recipe and still missing.** On the sheet I see both figures in quantity and rupees, with who wrote which batch. Done when: §2's example shows Rs 700 and Rs 1,400.
- **B-6 No batch, no change.** A place that never writes one sees the sheet of today.
- **B-7 What is left over.** Each time I choose: throw away, put into another item, or staff food. Done when: stock and cost are right in all three (§5).
- **B-8 Use the older first.** Before a new batch I see what was left at the last count.
- **B-9 Correct it.** I can undo or correct a batch while the day has no sheet.
- **B-10 Any day, any time.** Nothing is expected daily; no reminder, no empty place, no "batch missing".

## 4. Refined stories: parts

- **C-1 Set the parts.** In the owner app I give a whole item a list: own names, own number of rows, and for each: into stock (which item), into another item, or waste.
- **C-2 Write a cut.** I pick the whole, type its weight and what each part really weighed or counted.
- **C-3 The part is named.** Part B is short: the sheet names part B, not the whole.
- **C-4 Bought or cut, one stock.** 2 kg of part A bought and 3 kg cut stand together: 5 kg.
- **C-5 Loss is seen.** 10 kg in, 9 kg of parts: "1 kg lost in cutting", on the cut, not as missing stock.
- **C-6 The average, never a target.** After typing I see how it compares with the average of earlier cuts.
- **C-7 The cost follows.** The whole's cost goes onto the parts, to the rupee.
- **C-8 Whole, parts or both** work beside each other; a place that only buys parts never sees the cutting screen.

## 5. Left over or spoiled: the three ways

Example: 2.4 kg of M is left = 2 kg meat (Rs 1,400) + 0.4 kg other (Rs 80) = **Rs 1,480**. Count that night: 0, none sold.

| Way | What is written | Stock | Sheet for meat | Rupees |
|---|---|---|---|---|
| Throw away | today's waste entry, prepared | M −2.4 kg | opening 2 − waste 2 − closing 0 = used 0, difference 0 | Rs 1,480 as waste |
| Staff food | the same entry, new reason "Staff food" | M −2.4 kg | the same, the 2 kg named staff food | Rs 1,480 as staff food |
| Into another counted item N | a batch: M in, N out | M −2.4, N +2.5 kg | opening 2 − closing 2 = used 0, difference 0 | nothing lost; N holds it |
| (nothing written) | | M gone | used 2, difference +2 | Rs 1,480 stands as missing |

Example N: 4 kg meat + 1 kg other gives 5 kg, so 2.5 kg of N = 2 kg meat + 0.5 kg other. Other: difference −0.1 kg, beyond −0.1 kg, still missing 0.

**Into a dish straight from the menu, not counted:** nothing is to be written. The sold dish is already counted as raw meat through its recipe, and the leftover going down pays for it. An entry would count it twice. The screen says so.

## 6. Hostile attack, batch

| # | Attack | Decision |
|---|---|---|
| A-1 | Some batches written, some forgotten | The forgotten one stays in "still missing", as today. The sheet cannot know it, so it says "A batch that was not written is still in this figure". No balance per mix is built: it would need every batch, which the owner refused to promise. |
| A-2 | Someone writes 3 kg too much "went in" to cover 3 kg gone | It moves from "still missing" to "beyond the recipe", so it must not leave the owner's sight: the total difference stays on the row, "beyond" has its own rupees, and who and when stand on the batch. Whether it also shows on the phone is question 2. |
| A-3 | Estimated weight | The day's total stays certain, only the split is doubtful. The flag is worked out with and without the estimated part. Both alike: that flag. Different: "not reliable". Nothing typed over (recipe amounts, recipe weight): beyond = 0, today's sums. |
| A-4 | Output above the main input (water, breadcrumbs) | No "main input" exists anywhere. All goods in are compared with all goods the recipe needs for what came out. Water that is not a stock item is written nowhere. |
| A-5 | The yield differs from batch to batch | The real weight is written; the recipe is never changed by itself. A constant difference is a sign to correct the recipe, by hand. |
| A-6 | Only the main item, or all of them? | All the recipe's lines are filled in, folded away as "As in the recipe". Changing one is one tap. Writing only the main item would put the others wrongly at "beyond −". |
| A-7 | A batch over midnight or two days | It is written when it is weighed, on that business day. Until then the goods are counted as what they still are. If they are already mixed at the count, the mix is counted. |
| A-8 | Made after the night's count | Asked once: "Was this already in the count?" Yes: before the count. No: the counted items need a new count or today's "close anyway" (Dp-4). Next morning it can still be written on yesterday while yesterday has no sheet. |
| A-9 | Leftovers counted daily | Nothing special: tonight's closing is tomorrow's opening, in raw amounts by the recipe. "Beyond" belongs only to the day of the batch and is never carried. |
| A-10 | "Older one first" | Not knowable: a count says how much, not which. Lots and dates would need a label per pot and a choice per use. Built: one line "4 kg was left at the last count. Use it first." It is a reminder, no proof, and no text claims otherwise. |
| A-11 | Spoiled batch | §5. A batch must be written first, then thrown away. If neither was written, nothing is known; the raw goods can be written as raw waste, never both. |
| A-12 | Scraps thrown while mixing | They are waste. If they are also inside "went in", they count twice. The form says: "Only what went into the mix". |
| A-13 | A mix inside a mix | M goes into N: E(M) − E(N). It adds up over both batches, up to today's depth of 3. A deeper one makes the row `cooked_partial`, as today. |
| A-14 | The recipe changed between batch and close | `beyond` uses the recipe of the close, as the count does; otherwise the two would not cancel. A changed link gives `baseline`, as today. The weight shown on saving is frozen in the event for the day's list. |
| A-15 | The recipe changed while the form was open | `409`; the form reloads the lines and keeps the typed weight. |
| A-16 | No recipe | Refused, with "This has no recipe yet". Without one nothing can be compared, and S-9 already names such items on the sheet. |
| A-17 | The mix is not ticked "Count daily" | Not offered: what stands on the shelf would come out as missing. The screen says where to tick it. |
| A-18 | Yield % missing on one line | That item gets today's `cooked_partial`; the other items are split normally. |
| A-19 | An input that is not counted daily (salt) | Stored, shown on the batch, no sheet row, no error. |
| A-20 | Does food cost change? | No. A dish's cost comes from the prices the owner sets (08c C7). The average cost neither moves: a batch buys nothing. New: the rupees beyond the recipe. |
| A-21 | Double tap, lost answer, hub off | The one waiting entry per tablet (S1b): same `command_id`, "Try again", no queue. |
| A-22 | Two tablets write the same batch | Same mix, same goods, same weight, same day: "Already written at 14:10 by … One more?" Two equal batches a day are normal, so it asks and does not refuse. |
| A-23 | 132 kg typed for 13.2 | Off by more than half of the recipe's weight: "Sure?". The existing large-quantity check stays too. |
| A-24 | Undo when M is already sold | Allowed: only the split changes. Not when the day has its sheet (S20 as today). |
| A-25 | Purchase needs | "There now" takes off `beyond` of batches after the last count: raw meat 20, 5 kg sold through M, 1 kg beyond: 14 kg, not 15. |
| A-26 | Live stock on the tablets | Not touched. It is set by hand today, for sale; a batch changing it could switch a dish off or on without anyone deciding it. |
| A-27 | A range at the opening (E3-9) | Both ends lose the same `beyond`. The flag needs the same result at all ends. |
| A-28 | The owner's shortage page copies `variance_*` | It must read "still missing" where a batch is on the row, else the split is lost on the phone. 16 K-2 changes with 18. |

## 7. Hostile attack, parts

| # | Attack | Decision |
|---|---|---|
| D-1 | The cut is not written | Today's sums: the whole looks short, its parts too full. Both rows stand on one sheet, so both show it. The text of A-1 also covers cuts. |
| D-2 | Expected parts filled in | Never. An average of real cuts, shown only after typing. |
| D-3 | A piece part (4 wings) in a whole sold by kilo | The part has its own unit. Its weight is optional. Without it, "lost in cutting" reads "not known", not a guess. |
| D-4 | A row left empty | Empty = none came out, said before saving: "Nothing written: Part B". Zero parts in all is refused. |
| D-5 | More comes out than went in | "More came out than went in. Sure?" |
| D-6 | A part with no price | By market price is impossible; the whole cut then goes by weight. If a piece part has no weight either: no cost, "cost not known". Never a made-up price. |
| D-7 | Bones: worth nothing or a price? | The owner's choice per row. "Worth nothing" gives 0 and the others carry all. The average fold must accept 0; today it reads 0 as "no price". |
| D-8 | Waste parts | Go into no stock and carry nothing, so the good parts cost more. They are listed on the cut, **not** also in the day's waste: the same rupees would stand twice. |
| D-9 | A part goes straight into a pot | The row's target is a prepared item: the same formula as a batch, minus E(target). It needs its recipe and "Count daily". |
| D-10 | The whole's bill comes later | The cut keeps the cost it had, as raw waste does. The sheet shows no wrong quantity, and the next purchase corrects the average. |
| D-11 | Bought parts and cut parts at two costs | One item, one average: 2 kg at Rs 900 and 3 kg at Rs 882.35 make Rs 889.41. |
| D-12 | Cut goods look like a delivery | They must not: no supplier, no bill, no price question, no order. Every reader of the moves is named in 19 §5. |
| D-13 | Need of a part: buy it or cut a whole? | The system does not decide. The need stays on the part; the whole is ordered by its limits (PO-4). |
| D-14 | One part comes from two wholes | Works: many lists may name the same item. A whole inside its own list is refused. |
| D-15 | A cut part is cut again | It has its own list. No chain at saving; each cut is its own entry. |
| D-16 | The list changes later | Old cuts keep their frozen names, targets and shares. The average matches a row by its id. |
| D-17 | The whole or a part is not counted daily | Refused in the settings with the item's name; otherwise a part would vanish. |
| D-18 | Cleaning a bought part (less comes out) | Already covered, **no new mechanism**: the yield % of the recipe line when nobody weighs it; or, when it is weighed and stands cleaned on the shelf, a prepared item with a one-line recipe and Phase 10's batch. Never both for one item. |
| D-19 | Do the parts through Phase 10 alone? | No: a batch has one output with a recipe. Here there are many outputs and no recipe, which the owner forbade. |

## 8. YAGNI: cut from the design

Lots, labels and expiry; schedules and reminders; a balance per mix; a yield per person; recipes that change themselves; batches without a recipe; an offline queue; expected parts; two cutting lists for one whole; purchase needs from parts to wholes; new permissions; new settings for Phase 10.

## 9. For the lead

- **Enum values in stored events.** 08e-g0's Shared standards ask for a new event version for a new enum value; 14 I-3 (`sent_back`) widened v1 in place. Both drafts follow 14's way (cloud first). The spec review should confirm one of the two.
- `flag` keeps its place but judges "still missing" when a batch stands on the row. Only the hub reads it for the phone (`shortageOf`), so 16 must change in the same release.
- Phase 11 is the larger change: it rebuilds `inventory_moves` (its CHECK lists the kinds) and touches every reader of it. Phase 10 touches neither that table nor the average cost.
