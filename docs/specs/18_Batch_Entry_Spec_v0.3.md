# 18 Batch entry: module spec

| | |
|---|---|
| Module | 18: Phase 10 of 08e, story N-2 |
| Version | **v0.3 READY** (2026-12-29): three hostile reviews are answered, §9. **READY, approved by the owner 2026-12-30 with pictures 91 to 96** (`docs/design/08e/phase-10/`). **On paper until the restaurant trial is over** |
| Tier | T2 |
| Extends | 08 v1.4.11 (S4, S9, S14, S18 to S20, E3-1 to E3-19, S1b, Dp-4), 15 v0.3 (O-6), 16 v0.2 (K-2, K-4) |
| Source | `docs/stories/08g-batch-and-parts.md` A |
| Examples | every item, figure, recipe and price is **invented** |

## 1. Words

**Mix**: a prepared item, ticked "Count daily", with a complete published batch recipe. **Batch**: one making of it, written once. **Beyond the recipe**: more went in than the recipe needs for what came out. **Still missing**: the part of the difference that no batch explains. **E(p, q)**: the raw items the recipe needs for q of p, as bought (08 `explodeStockItem`); for a raw item, the item itself.

## 2. Rules

- **V-1 Free.** A batch may be written at any time or never. No schedule, no reminder. A day without a batch: every stored byte and every figure of its sheet is 08 v1.4.11's.
- **V-2 What can be made.** A mix as in §1: its explosion is `costed`. Others stand grey with the reason: "No recipe yet", "The recipe is not complete", "Not counted daily".
- **V-3 What went in.** "How many batches" (above 0, decimals allowed, starts at 1) fills all lines of the recipe, as bought (cleaned lines ÷ yield %). Any line can be changed or taken out; other items can be added, prepared ones too. No line is "the main one". 1 to 60 lines, each above 0: a line taken out is not in the event. The mix itself may be a line: a leftover put into the new pot, or V-7's new weighing.
- **V-4 What came out.** The real weight (or pieces), typed, never filled in. After typing: "1.2 kg more than the recipe", against `batches × batch_yield_qty` + the mix's own line, if it has one: 8 kg left, one batch of 12 into the same pot, 20 out: "The same as the recipe".
- **V-5 Estimated.** One tick for the batch. With it the weight may stay empty: V-4's comparison weight is stored (a new weighing needs both weights typed). An estimated batch makes **every row that its lines or its output reach `unreliable`** (`made_estimated`). The figures stay visible, with "about". The tick says so: "The sheet can then not be sure what is missing."
- **V-6 The sheet.** §3, worked out at the close with the recipes of that moment.
- **V-7 Day.** A batch belongs to the day its goods **went in**. If it is not finished at that night's count, it is weighed as it stands, the batch is written with that weight, and the mix is counted with it. The form asks "When did the goods go in?": today (chosen already, no tap needed) or "Earlier".
  - **"Earlier"** lists the closed days that can still be written, newest first: without a sheet and without a later one (Dp-4).
  - **None is left: a closed sheet stays closed.** Instead of the list stands: "That day's sheet is closed. Do not write this batch." Written on today it would be wrong on today's sheet too. What can still be written is the new weighing below, when the mix was in that night's count.
- **V-7a Weigh again.** If the weight of a mix changes later (dried, cooked down, water added), it is weighed again on the day of the weighing: a batch with the mix as its only line, number of batches empty. Both weights are typed. "Before" is **empty**: what stood there just before its weight changed, without what was sold or used since the count; the last count stands beside it, only to read. Not weighed then: Estimated, and the rows are not reliable (V-5). It explains that day's change of weight and nothing else, and has its own line on the sheet (F-2). A "before" that is too high moves goods out of "still missing"; that is why both weights and the name stand on the entry. Nobody must do it; without it the change stands in the difference, as today.
- **V-8 After a count.** If an item of the batch already has a count on that day: `409 PRODUCTION_COUNTED`, and one question that names them: "Were **all** of these counted after it was made?" **Yes** (`in_count: true`): the batch stands before those counts. **No, or not sure** (`in_count: false`): they need a new count, S14: `409 INVENTORY_MOVES_AFTER_COUNT` at the close, **only for items 08 asks for** (raw items counted daily, linked mixes); raw items may be confirmed instead, mixes not (as after prepared waste). The day's list marks a batch answered with yes.
- **V-9 A batch never asks for a count that 08 does not ask for, and never keeps a sheet shut.** `INVENTORY_COUNT_MISSING` stays 08's. A linked mix in a batch, made or used, that is not in the day's set and has no count: the batch is in no figure, and every row its lines, its usage and its `partial_items` reach is `cooked_excluded`. With a count it is worked out (E3-5).
- **V-10 When a batch can not be worked out.** At the close, the first that fits:
  - the **output** is archived or not counted daily: the batch is in no figure; every row its raw lines, its usage and its `partial_items` reach is `cooked_excluded` (all rows when nothing can be exploded, as 08). A prepared **line** needs only its recipe: a sauce that is never counted is no obstacle, and what is left of it stands as missing, as today. A line unticked that day is marked by 08's own E3-5;
  - the explosion of the output or a prepared line is `partial`: the batch is in no figure; the same rows are `cooked_partial`;
  - a line's or the output's unit is not the item's unit now: the same, with `baseline` (G-7 b).
- **V-11 Same again.** Same mix, lines and weight, not reversed, on the same day: `409 PRODUCTION_SAME`, then `confirm_same`.
- **V-12 Far off.** Output below half or above one and a half times V-4's weight: `422 PRODUCTION_FAR_OFF`, then `confirm_far_off`. Only when a number of batches and a weight were typed.
- **V-13 Older first.** The form shows the mix's last count when above 0: "4 kg was left at the last count. Use it first." Nothing stores which one was used, and the app never says it knows.
- **V-14 Left over or spoiled.** A tap on a mix on the Inventory page opens "What to do with what is left?":
  - **Throw away** and **Staff food**: the waste entry with item and reason chosen. When the mix has a count on that day, both use the existing action "Leftover thrown away" (waste and new count in one, Dp-4), which gains the reason.
  - **Put into another item**: the batch form of the target, the leftover as its only line, the number of batches **empty**: no comparison with the recipe's weight and no V-12. The target's weight must be typed, also when estimated.
  - "Into a dish whose recipe has these goods? Then write nothing. Its recipe already counts them."
- **V-15 Staff food.** New waste reason `staff_food`, raw and prepared; stock and cost rules are those of waste. The form says: "Already entered at the counter as a staff meal? Then write nothing here." On the owner's phone it counts as waste: raw goods with item, rupees and reason; of prepared goods only the number of entries (question 3: rupees for them are decided after the trial, owner 2026-12-30). Item, quantity, reason and name stand on the tablet.
- **V-16 Undo and correct.** `ReverseInventoryEntry` takes a batch, once, while the day has no sheet; own-entry rule S19. A replacement keeps the day and the place.
- **V-17 Cost.** A batch sets no price and is no step of the average cost. Dish cost and food cost do not change. "Beyond the recipe" is valued at the cost the row already uses.
- **V-18 Purchase needs (15 O-6).** `there` **loses** E(line, qty in) of every line written after the raw item's count (a prepared line: after its own count when that is in the sum, else after the raw item's), and **gains** E(output, qty out) of every output written after **its own** count when that is in the sum, else after the raw item's: the anchors of prepared waste. Summed as fractions, rounded once: down when it adds, up when it takes off. A batch V-10 can not work out: `about`.
- **V-19 Live stock** is not changed by a batch.
- **V-20 Rights.** `RecordBatch` and the form's read need `record-waste`, undo `reverse-inventory-entry`, a closed day also `close-daily-sheet`. All come with the screen `inventory`. No new permission, no role.
- **V-21 Safe entry.** S1b as for waste: one waiting entry per tablet, same `command_id`, `expected_open_day_id`, no queue when the hub is away.

## 3. Formulas

Exact fractions; `extra` and `reweighed` are each rounded once per item with 08's rule. For item x and the day's not reversed batches b that V-10 lets in:

```
F-1  beyond_b[x] = Σ lines E(line item, qty_in)[x] − E(output, qty_out)[x]
F-2  extra[x]    = Σ beyond_b[x] over the batches
     reweighed[x] = Σ beyond_b[x] over the new weighings (V-7a: the only line is the output itself)
F-3  still[x]    = variance_qty[x] − extra[x] − reweighed[x]            null when the difference is null
F-4  still_bp    = still × 10 000 ÷ theoretical_usage    null when that is 0, as variance_bp
     still_value = still × the row's cost, extra_value, reweighed_value the same; null without a cost
```

- `variance_qty`, `variance_bp`, `variance_value_minor` do not change. On a row with a batch, `variance_flag`, `high`'s flag and with them the doubt `used_after_count` are worked out on `still`; so `flag` judges `still`. With an opening range (E3-9) both ends lose the same `extra` and `reweighed`.
- `made_estimated` makes `flag` `unreliable`; the frozen `unreliable_reasons` list gets no new value. 08's own reasons come first.

**Example 1.** M: 10 kg meat (Rs 700) + 2 kg other (Rs 200) gives 12 kg. In: 12 meat, 2 other; out 13.2. E(M, 13.2) = 11 meat, 2.2 other. Meat: opening 20, raw count 6, M count 7.2 (= 6 meat); 6 kg of M sold (= 5 meat).
Used 20 − 12 = 8; recipes 5; difference 3 (Rs 2,100); beyond 1 (Rs 700); **still missing 2 = Rs 1,400, 40 %**: `over`.
Other: opening 10, closing 8 + 1.2; used 0.8; recipes 1; difference −0.2; beyond −0.2; still 0.

**Example 2, a shortage that was hidden.** In: 9 meat, 2 other; out 12 (= 10 meat). Beyond −1. 1 kg of raw meat is gone: the difference is 0. Now 0 − (−1) = **1 kg still missing, Rs 700**.

**Example 3, estimated.** (a) 12 meat, not weighed, 12 stored; difference 3: "about 2 kg beyond the recipe, about 1 kg still missing", **not reliable**. It may really be 10.8 kg (= 9 meat): then 3 kg are beyond and nothing is missing. (b) Nothing changed, 10 meat, 12 stored, really 9 kg (= 7.5 meat): difference 2.5 (Rs 1,750), beyond 0, **not reliable**, never `over`.

**Example 4, left over.** 2.4 kg of M = 2 meat + 0.4 other = Rs 1,480; none sold, count 0.

| Way | Meat | Other | Rupees |
|---|---|---|---|
| Throw away, or staff food | 2 − waste 2 − 0 = used 0 | 0.4 − 0.4 = 0 | the goods left the stock; nothing is missing |
| Into N (4 meat + 1 other gives 5): 2.5 kg out = 2 + 0.5 | used 2 − 2 = 0, beyond 0, still 0 | used −0.1, beyond −0.1, still 0 | N holds them |
| Nothing written | 2 missing | 0.4 missing | Rs 1,480 missing |

**Example 5, purchase needs.** (a) Meat counted 20; Example 1's batch; 5 sold as M: 20 − 12 + 11 − 5 = **14**. (b) Meat counted 20; the batch; then M counted 13.2 the same day: 20 + 11 (M's count) − 12 = **19** = 8 raw + 11 in M.

**Example 6, over midnight.** Example 1's batch goes in on day 1 and stands at the count with 13.2 kg. Written on day 1: difference 12 − 11 = 1, beyond 1, still 0. Day 2, weight unchanged: difference 0.

**Example 7, weighed again.** In: 10 meat, 2 other and water. At the count of day 1 it weighs 20 kg (= 16.667 meat): difference 10 − 16.667 = −6.667, beyond −6.667, still 0. Day 2 it is cooked down to 12 kg (= 10 meat): difference 16.667 − 10 = 6.667 (Rs 4,667). Weighed again, 20 before, 12 now: beyond the recipe 0, change of weight 6.667 (Rs 4,667), **still 0**. Not written: 6.667 kg stand as used more, as today.

With something gone before it cooks down, "before" must be what really stood there (each cooked down to 60 %):

| Day 2 | Difference | Typed | Change of weight | Still |
|---|---|---|---|---|
| 5 kg sold first | 16.667 − 7.5 − 4.167 = 5 | 15, 9 | 5 | **0** |
| 3 kg taken | 16.667 − 8.5 = 8.167 | 17, 10.2 | 5.667 | **2.5 missing** (= 3 kg of the mix) |

**Example 8, an uncounted sauce.** 1 kg of meat went into sauce S (recipe 1 to 1, not counted), all of S into N. Difference 0 for a correct day; beyond E(S) − E(N) = 0; still 0, reliable.

## 4. Data and contracts

**Event `ProductionBatchRecorded` v1**, stream `inventory`, id `batch:<batch_id>`, `.strict()`:
`{ batch_id, business_day_id, business_date, replaces_event_id?, output: { stock_item_id, stock_unit, …EnteredQty, qty_stock_units }, recipe_version_id, batches?: { num, den, recipe_qty_stock_units }, lines: [{ line_no, stock_item_id, stock_unit, …EnteredQty, qty_stock_units }] (1 … 60, each ≥ 1), estimated?: true, in_count?: boolean, confirm_same?, confirm_far_off?, confirm_large?: true, note? (≤ 200) }`. Units are frozen (G-7). `batches` is for the day's list only.

**Changed events (D46).** `WasteRecorded` **v2** (reason + `staff_food`) and `InventoryEntryReversed` **v2** (type + `ProductionBatchRecorded`): identity upcaster, a fixture of their own, the v1 schemas stay as they are. `DailySheetClosed` stays v1 with optional keys only: `items[].batch = { extra_qty, extra_value_minor, still_qty, still_bp, still_value_minor, reweighed_qty?, reweighed_value_minor?, high?: { still_qty, still_bp, still_value_minor } }` and `items[].made_estimated: true`.

**Hub migration (next free).** `production_lines(event_id, line_no, side 'in'|'out', business_day_id, day_seq, stock_item_id, stock_unit, qty_stock_units, estimated, reversed, actor_id, seq, order_seq, PRIMARY KEY(event_id, line_no))`, the output is line 0; index `(business_day_id)`, `(day_seq)`. Projection `production`: **the whole-append statement pins + 1**. With `in_count: true` a line's `order_seq` is `COUNTED_PLACE` of its item. Rebuildable. No cloud migration.

**Command `RecordBatch`** `{ command_id, business_day_id?, expected_open_day_id?, output_item_id, expected_recipe_version_id, batches?, lines, output | null, estimated?, in_count?, confirm_*?, note? }`; the hub mints `batch_id`. Checks in order: shape → stored `command_id` → right → day → items and recipe → units and ranges → large → far off → counted → same → append, all in the one write transaction. In `ReverseInventoryEntry` the replacement union gains this shape without the day fields; the entry is looked up in `production_lines` when `inventory_moves` has none (+ 1 statement).

| Error | When |
|---|---|
| `422 PRODUCTION_NOT_POSSIBLE { stock_item_id, reason: 'no_recipe' \| 'recipe_incomplete' \| 'not_counted' }` | V-2, for the output; a prepared line only needs its recipe |
| `409 PRODUCTION_CHANGED` | another recipe version is applied |
| `409 PRODUCTION_COUNTED { stock_item_ids }` | V-8, `in_count` absent |
| `409 PRODUCTION_SAME { event_id, by_name, at }` | V-11 |
| `422 PRODUCTION_FAR_OFF { recipe_qty }` | V-12 |
| 08's | `INVENTORY_NOT_CONFIGURED`, `STOCK_ITEM_NOT_FOUND`, `INVENTORY_LARGE_QUANTITY`, `BUSINESS_DAY_NOT_OPEN`, `BUSINESS_DAY_NOT_FOUND`, `INVENTORY_DAY_NOT_ALLOWED` (also a day with a sheet), `INVENTORY_ENTRY_REVERSED`, `VALIDATION_FAILED` |

The five new codes are appended to Foundation §6.2 and `errors.ts`.

**Reads.**
| Read | Change |
|---|---|
| `GET /queries/batch-form?item_id=` | new. Without an item: the mixes with `possible` or reason, and the last count. With one: recipe version, lines as bought, yield, units. 3 statements |
| inventory day, sheet detail | + the day's batches (item, out, recipe's weight, lines, estimated, counted already, who, when, reversible). + 1 statement each |
| close | + 1 statement (`production_lines` of the day; the counts are read already) |
| order needs | + 1 statement |

**16 changes.** K-2, K-3: rows with `batch` give `still_qty` and `still_value_minor`, `at_least` when `batch.high` exists. K-4: the closed list of reasons (`OWNER_SHORTAGE_REASONS`) gains `made_estimated`, taken last: "A weight was estimated". Question 2 is answered, yes (owner 2026-12-30: a line of its own on the phone, apart from the shortage): optional `shortage.beyond_minor` = Σ `extra_value_minor` above 0 over the reliable rows, batches only, and the same for new weighings in optional `shortage.reweighed_minor`; each absent on a day without one, and an older app shows nothing.

## 5. Screens (tablet, Inventory)

A button "**Made in the kitchen**" beside Receive, Transfer and Waste. Top to bottom: mix, when the goods went in, what was left, number of batches, folded lines, finished weight, Estimated, Save. A normal batch: pick, type, Save. "Weigh again" stands in the form when the mix's last count is above 0, and among the choices of V-14: two weights, Estimated, Save.

| English | Urdu (to confirm) |
|---|---|
| Made in the kitchen | کچن میں تیار کیا |
| What was made? | کیا بنایا؟ |
| When did the goods go in? | سامان کب ڈالا؟ |
| Today | آج |
| Earlier | پہلے |
| That day's sheet is closed. Do not write this batch. | اس دن کی شیٹ بند ہے۔ یہ بیچ نہ لکھیں۔ |
| Weigh again | دوبارہ وزن کریں |
| Weight just before. Without what was sold or used since the count. | تبدیلی سے پہلے کا وزن۔ جو گنتی کے بعد بکا یا استعمال ہوا وہ نہ گنیں۔ |
| Last count: {qty} | پچھلی گنتی: {qty} |
| Weight now | اب کا وزن |
| Weighed again: {a}, now {b} | دوبارہ وزن کیا: پہلے {a}، اب {b} |
| How many batches of the recipe? | ریسیپی کے کتنے بیچ؟ |
| As in the recipe | ریسیپی کے مطابق |
| Something else went in? | کچھ کم، زیادہ یا اور ڈالا؟ |
| Only what went into the mix. What was thrown away goes under Waste. | صرف وہ لکھیں جو اس میں ڈالا۔ جو پھینکا وہ "ضائع" میں لکھیں۔ |
| Add an item | چیز شامل کریں |
| Take out {name} (spoken label of the ✕ on a line) | {name} نکالیں |
| Weight after making | تیار ہونے کے بعد وزن |
| Pieces after making | تیار ہونے کے بعد تعداد |
| Not finished tonight? Weigh it as it is. | آج رات تیار نہیں ہوا؟ جیسا ہے ویسا وزن کریں۔ |
| {qty} more than the recipe | ریسیپی سے {qty} زیادہ |
| {qty} less than the recipe | ریسیپی سے {qty} کم |
| The same as the recipe | ریسیپی کے برابر |
| Not weighed, estimated | وزن نہیں کیا، اندازہ ہے |
| The sheet can then not be sure what is missing. | پھر شیٹ یقین سے نہیں بتا سکے گی کہ کیا کم ہے۔ |
| {qty} was left at the last count. Use it first. | پچھلی گنتی میں {qty} بچا تھا۔ پہلے وہ استعمال کریں۔ |
| Were **all** of these counted after it was made? {names} | کیا یہ **سب** اس کے بننے کے بعد گنی گئیں؟ {names} |
| Yes, all after it | جی، سب اس کے بعد |
| No, or not sure: count again | نہیں، یا یقین نہیں: دوبارہ گنیں |
| Already written at {time} by {name}. One more? | {time} پر {name} یہ لکھ چکے ہیں۔ ایک اور؟ |
| Yes, one more | جی، ایک اور |
| The recipe gives {qty}. Is {typed} right? | ریسیپی سے {qty} بنتا ہے۔ کیا {typed} درست ہے؟ |
| No recipe yet | ابھی ریسیپی نہیں |
| The recipe is not complete | ریسیپی مکمل نہیں |
| Not counted daily | روز نہیں گنا جاتا |
| The recipe has changed. Look again, then save. | ریسیپی بدل گئی ہے۔ دوبارہ دیکھ کر محفوظ کریں۔ |
| What to do with what is left? | بچے ہوئے کا کیا کریں؟ |
| Throw away | پھینک دیں |
| Put into another item | کسی اور چیز میں ڈالیں |
| Staff food | اسٹاف کا کھانا |
| Into a dish whose recipe has these goods? Then write nothing. Its recipe already counts them. | ایسی ڈش میں ڈالا جس کی ریسیپی میں یہ سامان ہے؟ تو کچھ نہ لکھیں۔ ریسیپی اسے گن لیتی ہے۔ |
| Already entered at the counter as a staff meal? Then write nothing here. | کاؤنٹر پر اسٹاف کے کھانے میں لکھ دیا ہے؟ تو یہاں کچھ نہ لکھیں۔ |
| **Sheet:** Used more than the recipes: {qty}, {rs} | ریسیپیوں سے {qty} زیادہ استعمال ہوا، {rs} |
| Beyond the recipe in batches: {qty}, {rs} | بیچ میں ریسیپی سے زیادہ ڈالا: {qty}، {rs} |
| Less than the recipe in batches: {qty}, {rs} | بیچ میں ریسیپی سے کم ڈالا: {qty}، {rs} |
| Change of weight when weighed again: {qty}, {rs} | دوبارہ وزن پر فرق: {qty}، {rs} |
| Still missing: {qty}, {rs} | اب بھی کم نکلا: {qty}، {rs} |
| Still less used: {qty} | اب بھی کم استعمال ہوا: {qty} |
| Nothing missing (`still` is 0 and the row is reliable; in place of "Still missing: 0") | کچھ کم نہیں |
| about {qty} | تقریباً {qty} |
| A weight was estimated | ایک وزن اندازہ تھا |
| Counted already | گنتی میں آ چکا |
| A batch that was not written is still in this figure. | جو بیچ نہیں لکھا گیا وہ اسی میں شامل ہے۔ |

The last line stands once under a sheet with a batch. Units in Urdu are کلو، گرام، لیٹر (owner, 2026-12-30). Sizes 1280 × 800, 800 × 1280, 390 × 844; Urdu right to left. At 800 wide the sheet gets no more columns: what batches (and cuts, 19) say stands on a second line under the item.

**Owner's shortage page (question 2).** One word for a recipe everywhere, "ریسیپی" (owner, 2026-12-30). A day without a batch reads as today.

| English | Urdu (to confirm) |
|---|---|
| Still missing (under the sum of a day with a batch, in place of "This much more was used than the recipes say.") | اب بھی کم نکلا |
| Still missing: {qty} (a row with a batch) | اب بھی کم نکلا: {qty} |
| Not in the sum (heading of the next two) | ٹوٹل میں نہیں |
| Beyond the recipe in batches: {rs} | بیچ میں ریسیپی سے زیادہ ڈالا: {rs} |
| Change of weight when weighed again: {rs} | دوبارہ وزن پر فرق: {rs} |

## 6. Compatibility and release

The hub sends the cloud no inventory events, only the owner's day. That document's closed list of reasons gains a value, so **the cloud goes out first**, then the hubs, which serve their own tablet page. Old events, sheets and rebuilds do not change; a closed sheet is never worked out again. Version bumps with "Changed by 18": 08, 15, 16, 07 (the reason's name in the waste detail), Foundation (codes).

## 7. Tests

| # | What | Rows |
|---|---|---|
| V-T1 | A day without batches byte-equal to a frozen fixture, also after the migration | V-1 |
| V-T2 | No recipe, incomplete, not counted, archived: grey, and refused by the hub | V-2 |
| V-T3 | 1, 1.5 and 2 batches; cleaned line; changed, taken out, added; 0, 60, 61 lines; the mix as a line of itself | V-3 |
| V-T4 | No figure before typing; more, less, same; pieces | V-4 |
| V-T5 | Estimated with and without a weight; Example 3 (a) and (b): never `over` or `under`; only the rows reached | V-5 |
| V-T6 | Examples 1, 2, 4 to the gram and rupee. Random histories (several batches, mix in a mix): on a correct day `still` is at most 1 stock unit for each rounded sum (closing, waste, recipes, extra, reweighed) | F-1 to F-4 |
| V-T7 | With an opening range: certain on `still` but not on the difference, and the reverse; baseline and no cost give null; theoretical 0; 08's reasons first | F-3, F-4 |
| V-T8 | Open day; closed; with a sheet; a later sheet; the day changed under the form; Example 6, also written next morning on day 1; two days ago, both days without a sheet; no day left: the text, refused by the hub, the closed sheet byte-equal; Example 7 with and without the new weighing, and both rows of its table; "before" empty | V-7, V-7a |
| V-T9 | Counted before: yes, no, recount, confirm; raw before and mix after: "no" gives the right sheet | V-8 |
| V-T10 | The sheet **closes** in each: mix unticked or archived after the batch; count-only mix; mix ticked after the day's first count, without a count (not reliable) and with one (exact) | V-9 |
| V-T11 | Example 8: reliable. After the batch: recipe archived, item unticked, unit changed, yield removed: reasons, never a certain figure; other recipe quantities: `still` unchanged on a correct day; recipe changed under the form | V-10, `PRODUCTION_CHANGED` |
| V-T12 | Same again on one and on two tablets at once; not after an undo | V-11 |
| V-T13 | 50 %, 49.9 %, 150 %, 150.1 %; not asked without batches; 8 left + a batch of 12 = 20: "the same", not asked | V-12 |
| V-T14 | Last count shown; 0 and none not | V-13 |
| V-T15 | The three ways, with and without a count of the day; 2.4 kg into N without a comparison; the prefilled forms | V-14 |
| V-T16 | Staff food punched once, written once, with both sums; its texts; v1 events read as v2 | V-15, D46 |
| V-T17 | Undo, correct, twice, own-entry rule, after the sheet; rebuild = live | V-16 |
| V-T18 | Average, dish cost, food cost and Live stock equal before and after | V-17, V-19 |
| V-T19 | Example 5 (a) and (b); a prepared line; a batch before all counts; rounding | V-18 |
| V-T20 | Each right taken away alone; lost answer, same command again, hub away | V-20, V-21 |
| V-T21 | 16: `still` ranked and summed; `at_least`; the new reason; Example 7: beyond absent, `reweighed_minor` Rs 4,667; rows without a batch as before | §4 |
| V-T22 | Browser, both languages, three sizes: a normal batch in one pick, one number, Save; one more tap and the date for an earlier day | §5 |

## 8. Not built

Lots, dates, expiry; "which one was used"; schedules, reminders, a missing-batch warning; batches without a recipe; changing a recipe from its batches; yields per person; an average per mix; a range for estimated batches; a staff-food column on the sheet; Live stock from a batch; an offline queue; new permissions or settings.

## 9. Changelog and findings

**v0.3:** a batch asks for no count and keeps no sheet shut; the day of the goods is a choice on the form, and a closed sheet stays closed; a mix can be weighed again; only the output can exclude a batch; the contract of question 2's line. After review 3, in place: "before" is typed; a new weighing has its own line; "Earlier" lists the days still open to writing; the mix's own line in the comparison.
**v0.2:** an estimated batch makes its rows not reliable; purchase needs with an anchor for each side; event versions v2; staff food against staff meals; batches that can not be worked out; the count question for all items.

**Review 2**

| Finding | Row | Taken |
|---|---|---|
| R2-1 BLOCKER | V-9, V-8, V-T10 | yes |
| R2-2 | V-3, V-7a, Example 7, errors, V-T3, V-T8 | yes; `output_in_lines` is gone |
| R2-3 | V-7, §5, V-T8, V-T22 | yes; when no day is left the reason stands instead of the list |
| R2-4 | V-10, Example 8, V-T11 | yes |
| R2-5 | §4 (16) | yes |
| R2-9 (18's part) | V-15 | yes |

**Review 3**

| Finding | Row | Taken |
|---|---|---|
| R3-1 | V-7a, Example 7, §5, V-T8 | yes |
| R3-2 | F-2, F-3, §4, §5, V-T21, question 2 | yes |
| R3-3 | V-7, §5, V-T8 | yes |
| R3-4 | V-4, V-12, V-T13 | yes |

**Review 1** (as accepted by review 2)

| Finding | Row |
|---|---|
| B-B1 | V-5, Example 3, V-T5 |
| B-M1 | V-7, V-7a, Examples 6 and 7 |
| B-M2 | V-18, Example 5 (b) |
| B-M3 | §4 changed events |
| B-M4 | V-15 |
| B-M5 | V-2, V-10; an unticked output gives 08's `cooked_excluded` |
| B-M6 | V-8 |
| B-m1 | V-T6; rows with single units are not hidden, as 08 shows its own |
| B-m2, B-m3, B-m4 | V-20; V-7 and errors; §3 |
| B-m5, B-m6, B-m9 | V-14 |
| B-m7 | question 2; rows that are not reliable are left out |
| B-m8 | §5 |
| B-m10, B-m11 | V-15; §4 (16), §6 |
| B-m12 | V-3, §4 |
