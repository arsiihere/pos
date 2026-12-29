# 19 One item into parts: module spec

| | |
|---|---|
| Module | 19: Phase 11 of 08e, story N-9 |
| Version | **v0.3 READY** (2026-12-29): three hostile reviews are answered, §11. READY by review 3 with R3-5 written in, **approved by the owner 2026-12-30 with pictures 97 to 101** (`docs/design/08e/phase-11/`). **On paper until the restaurant trial is over** |
| Tier | T2 |
| Extends | 18 v0.3 (the entry, its checks, `PRODUCTION_*`), 08 v1.4.11 (S3 to S7, S14, S18 to S20, E3-2, E3-13, E3-14, E5-9), 08a (items, prices), 15 v0.3, 16 v0.2 |
| Source | `docs/stories/08g-batch-and-parts.md` B |
| Examples | every item, figure and price is **invented** |

## 1. Words

**Whole**: the item that is cut. **Cutting list**: the rows its parts go to. **Part**: a row with its own free name. **Cut**: one cutting, written once. **Lost in cutting**: the whole less everything weighed.

## 2. Rules

### The list (owner app)
- **W-1** Any ingredient may have one cutting list: 1 to 30 rows, each with a free name (1 to 40 characters, unique in the list), an order and a target:
  - **Into stock** or **into another item**: an ingredient, the part's own or another one. In the data they are the same. The part has that item's unit, weight or pieces.
  - **Waste**: no item. Its unit is the whole's, g or ml; g when the whole is kept in pieces.
- **W-2** A target is any **ingredient**. What goes into a mix goes into stock as an item first, and the batch (18) says that it went in; a mix as target would create goods of its recipe that never went in. **Counting daily is no condition**, for the whole or a part: an item not counted daily has its stock moves and no sheet row, and beside it stands "Not counted daily: no shortage is worked out." The whole itself is refused. An item may stand in many lists, and in two rows of one.
- **W-3** A row with a target may be ticked "Worth nothing": it carries no cost. A row whose item has no price and no tick says so on the list page.
- **W-4** No expected weight, percent, name or number is set or suggested anywhere.
- **W-5** One list for all branches, like recipes, in the config snapshot. A cut freezes the names, targets and ticks it was written with.

### The cut (tablet)
- **W-6** Pick the whole, type how much was cut, type each part's real quantity. An empty row means none came out; before saving the form names the empty rows. At least one row must be above 0.
- **W-7 The average**, after a row is typed: "30 % of the whole. Average of the last 10 cuts: 28 %." = Σ part ÷ Σ whole over the latest 10 cuts of that whole in which the row stood, not reversed, not estimated. In the same unit it is a percent; else per kg, litre or piece of the whole ("2 per piece"). None yet: no line. It is never filled in and never warns. The 10 is a choice of display, not a rule of the restaurant.
- **W-8 Lost in cutting** = whole − Σ rows, shown when every typed row has the whole's unit; else "not known: {names} in another unit". It stands on the cut and in the day's list, never as missing stock. Below 0: `422 PRODUCTION_FAR_OFF { whole_qty, parts_qty }`: "More came out than went in. Sure?"
- **W-9 Estimated.** Every quantity is still typed, as a guess. The whole and every target it names become `unreliable` with 18's `made_estimated`; the figures stay visible.
- **W-10** Same again (18 V-11), undo and correct (V-16), rights (V-20) and safe entry (V-21) are 18's. The day is the day of the cutting, chosen as in V-7: "When was it cut?", today or "Earlier"; a day with its sheet stays closed: "That day's sheet is closed. Do not write this cut."
- **W-10a A cut never asks for a count and never keeps a sheet shut.** 18 V-8 asks only about the whole and targets that have a count on that day; after "No", only items counted daily hold the close, as after a delivery.

### The sheet
- **W-11** For a counted raw item x:

```
used[x] = opening + received + transfer in + cut in[x] − cut out[x] − waste − closing
```

- **W-12** Whole and parts have rows of their own, so the one that is short is named. A whole in no recipe that is not cut, thrown away or counted is missing.
- **W-13** No cut written: 08's figures, byte for byte. Under a sheet with a cut: "A cut that was not written is still in this figure."

### Cost
- **W-14** The cost of the whole is frozen at the cut: quantity × its average **at the cut's place** (its day; before the counts when `in_count`), not the one of now; else the set price, always so when it is not counted daily (E3-13); else none. Example: 30 kg at Rs 500 on day 1, 30 kg at Rs 700 on day 2; a cut of 10 kg of day 1, written on day 2, costs Rs 5,000, not Rs 6,000, and the whole's average afterwards is (20 × 500 + 30 × 700) ÷ 50 = Rs 620: 31,000 + 5,000 = the 36,000 paid.
- **W-15 The split, by market price** (question 1, answered by the owner 2026-12-30: by market price, no split by weight). Over the rows with a target, without "Worth nothing": share = the whole's cost × (quantity × set price) ÷ the sum of these. Whole paisa, the last takes the rest, so the shares add up exactly. "Worth nothing" and waste: 0.
  - **A row has no price:** no split at all, never another method in silence: "Cost not known: no price for {names}." The form says it before saving, and only this; what to do (write the price, or tick "Worth nothing") stands in the owner app, where it is done; the cut can be saved, and its parts arrive like an unpriced delivery (E5-9). Corrected while the day has no sheet, it takes the prices of then.
  - **The whole has no cost:** the same, naming the whole.
  - **Nothing carries** (only waste or "Worth nothing"): these rows 0, and the cut says "{rs} went onto no part."
- **W-16** A raw part enters its item's average as an arrival with its share; 0 is a real price only for "Worth nothing". The whole keeps its average, as with waste. A later bill or price does not rewrite a cut.
- **W-17** Dish cost and food cost come from the set prices (08c C7) and **do not change** with the split. It changes today's cost of a part: on the tablet's Inventory page, on the sheet, in raw waste.
- **W-18** A cut is no delivery: no supplier, bill, order, price question or "last delivery".
- **W-19 Purchase needs.** `there` gains the parts and loses the whole of cuts after the item's count. The need stays on the part; to buy it or to cut a whole is a person's choice. The whole is ordered by its limits.

### Cleaning a bought part
- **W-20 Not part of this module.** Nobody weighs it: the yield % and "cleaned" recipe lines (08a I8). It is weighed and stands cleaned on the shelf: a mix with one recipe line and a batch (18). One way per item. Example: recipe 1 kg gives 0.9 kg; 5 kg in, 4.4 kg out: "0.1 kg less than the recipe", 0.111 kg beyond it.

## 3. Worked example

Whole W: 30 kg bought at Rs 500. Cut: 10 kg = Rs 5,000. Out: part A 3 kg, part B 4 kg, bones 2 kg (into stock, "Worth nothing"), waste 0.6 kg. Lost in cutting 0.4 kg. Set prices: A Rs 900, B Rs 600.

| | kg | × price | share | per kg |
|---|---|---|---|---|
| A | 3 | 2,700 | 2,647.06 | 882.35 |
| B | 4 | 2,400 | 2,352.94 | 588.24 |
| Bones | 2 | – | 0 | 0 |
| Waste, lost | 1 | – | 0 | |
| **Sum** | **10** | 5,100 | **5,000.00** | |

**One stock.** 2 kg of A were bought the same day at Rs 900: (1,800 + 2,647.06) ÷ 5 = Rs 889.41 per kg.
**Sheet.** A: opening 0 + received 2 + cut in 3 − closing 0.7 = used 4.3; recipes 3.5; **0.8 kg of A missing, Rs 711.53** (22.9 %). W: 0 + 30 − 10 − closing 20 = 0. The sheet names A.
**W never counted:** A's row is the same; W has no row.
**The same day, cut not written:** W 10 kg "missing" (Rs 5,000); A used 1.3 of 3.5: "2.2 kg less". Today's picture.
**A whole in pieces:** 10 pieces cut, A 9 kg, C 20 pieces: "0.9 kg per piece", "2 per piece"; lost in cutting: not known.
**Part goes on into a mix:** two entries. The cut puts 2 kg of trim into stock; the batch says 2 kg of trim and 2 kg of onion went in, 4 kg came out. Only what went in leaves the stock.

## 4. Contracts

**Cloud (migration, next free).** `cutting_lists(tenant_id, whole_item_id PRIMARY KEY, version)` and `cutting_rows(row_id, tenant_id, whole_item_id, position, name, target_item_id NULL, worth_nothing, removed_at)`. `GET` and `PUT /stock-items/:id/cutting-list` (the full list, `expected_version` → `409 CONFIG_STALE`), audited, bumps every branch. Refusals: `422 { field, reason: 'self' | 'archived' | 'wrong_kind' }`. An item in a list can not be archived nor change its unit or kind: `409 CONFIG_IN_USE { used_by: { entity: 'cutting_list', ids } }`; unticking "Count daily" is free.
**Snapshot.** Optional `inventory.cutting[]`: `{ whole_item_id, version, rows: [{ row_id, name, target_item_id | null, worth_nothing? }] }`. Without lists no key: the body stays the same.

**Event `ItemCut` v1**, stream `inventory`, id `cut:<cut_id>`, `.strict()`: `{ cut_id, business_day_id, business_date, replaces_event_id?, list_version, whole: { stock_item_id, stock_unit, …EnteredQty, qty_stock_units, unit_cost_micro | null, unit_cost_source | null, cost_minor | null }, parts: [{ line_no, row_id, name, target_item_id | null, stock_unit, …EnteredQty, qty_stock_units, worth_nothing?, cost_minor | null }] (1 … 30, each ≥ 1), empty_row_ids: [row_id], estimated?, in_count?, confirm_same?, confirm_far_off?, confirm_large?, note? }`. The empty rows are frozen by id, so a rebuild needs no list; the averages read them as 0.
`InventoryEntryReversed`: the type `ItemCut` is one more version (D46); if 18 and 19 ship together, 18's v2 holds both. `DailySheetClosed` v1, optional keys: `items[].cut_in_qty`, `cut_out_qty`.

**Hub migration (next free).** `inventory_moves` is made again with `cut_in`, `cut_out` in its CHECK (rows copied, indexes made again); a waste row makes no move. The place (`order_seq`) of a cut written on a closed day: with `in_count: true` `COUNTED_PLACE`; else just before the next business day was opened (`opened_seq − 1`), but after that day's last count of the item if it was counted later than that, so that S14 still asks for the new count. `production_cut_rows(event_id, row_id, whole_item_id, day_seq, whole_qty, qty, estimated, reversed, seq)`, one row for each row of the list, 0 when empty. Written by 18's projection `production`; the moves by the inventory projection: no further pin.

**Command `RecordCut`**: 18's order of checks. No new code: 18's, with `PRODUCTION_NOT_POSSIBLE` reasons `no_list`, `nothing_out`; `PRODUCTION_CHANGED` for another list version.
**Reads.** `GET /queries/cut-form?item_id=` (list, averages, names without a price; 3 statements). Inventory day and sheet detail gain `cuts[]` (+ 1 statement each): parts, cost per part, loss.

## 5. Every reader of `inventory_moves`

| Reader | Cut in | Cut out |
|---|---|---|
| Close, day view, sheet detail | +, own line | −, own line |
| Average fold, recompute, undo guard | arrival with its share, or worth nothing | as raw waste |
| Average restart (`costStart`) | in the average, but never the delivery that starts it | – |
| Order needs | + after the count | − after the count |
| Deliveries, supplier page, price questions, last delivery, owner's waste | never | never |

Four places take an unknown kind in silence today and become exhaustive over `MoveKind`, so a missing case does not compile: `sumMoves` (its last `else` is prepared waste), `moveStep` (all but waste is stock in, so `cut_out` would add), `order-needs` (`sum[m.move]` gives NaN), `costStart` (any priced step). The fold step carries the marks "from a cut" and "worth nothing".

## 6. Screens

Owner app, on the item: "Parts when cut". Tablet, Inventory: "**Cut into parts**", shown only when a list exists.

| English | Urdu (to confirm) |
|---|---|
| Parts when cut | کاٹنے پر حصے |
| Part name | حصے کا نام |
| Goes into stock | اسٹاک میں جائے |
| Goes into another item | کسی اور چیز میں جائے |
| Goes into a mix? Choose the item it is, then write the batch. | کسی تیار چیز میں ڈالنا ہے؟ یہاں اصل چیز چنیں، پھر بیچ لکھیں۔ |
| Waste | ضائع |
| Worth nothing: the other parts carry the cost | اس کی قیمت نہیں، لاگت باقی حصوں پر جائے گی |
| Add a part | حصہ شامل کریں |
| Not counted daily: no shortage is worked out. | روز نہیں گنا جاتا: کمی کا حساب نہیں ہوگا۔ |
| Delete part | حصہ ہٹائیں |
| No price yet: the cost of a cut will not be known. Write the price, or tick "Worth nothing". (owner app only) | ابھی ریٹ نہیں لکھا: کاٹنے کی لاگت معلوم نہیں ہوگی۔ ریٹ لکھیں یا "اس کی قیمت نہیں" چنیں۔ |
| Cut into parts | حصوں میں کاٹیں |
| What was cut? | کیا کاٹا؟ |
| When was it cut? | کب کاٹا؟ |
| Today | آج |
| Earlier | پہلے |
| That day's sheet is closed. Do not write this cut. | اس دن کی شیٹ بند ہے۔ یہ کٹائی نہ لکھیں۔ |
| How much was cut? | کتنا کاٹا؟ |
| What came out? | کیا نکلا؟ |
| {pct} % of the whole. Average of the last {n} cuts: {avg} %. | پورے کا {pct}٪۔ پچھلی {n} بار کی اوسط: {avg}٪۔ |
| {rate} per {unit}. Average of the last {n} cuts: {avg}. | فی {unit} {rate}۔ پچھلی {n} بار کی اوسط: {avg}۔ |
| Lost in cutting: {qty} | کاٹنے میں کم ہوا: {qty} |
| Lost in cutting: not known, {names} in another unit | کاٹنے میں کمی معلوم نہیں: {names} کی اکائی الگ ہے |
| Nothing written: {names} | کچھ نہیں لکھا: {names} |
| More came out than went in. Sure? | جتنا کاٹا اس سے زیادہ نکلا۔ یقین ہے؟ |
| Cost not known: no price for {names}. (tablet; what to do stands in the owner app) | لاگت معلوم نہیں: {names} کا ریٹ نہیں لکھا۔ |
| {rs} went onto no part. | {rs} کسی حصے پر نہیں گئے۔ |
| **Sheet:** From cutting | کاٹنے سے آیا |
| Cut into parts | حصوں میں کاٹا |
| A cut that was not written is still in this figure. | جو کٹائی نہیں لکھی گئی وہ اسی میں شامل ہے۔ |

On the cut form and in the day's list a row that goes to waste says so beside its name: "Fat · Waste" / "چربی · ضائع" (invented name). In Urdu "no price" is always "ریٹ نہیں لکھا", so that it is not read as "Worth nothing" ("اس کی قیمت نہیں"). At 800 wide the sheet gets no more columns: "From cutting" and "Cut into parts" stand on a second line under the item, with 18's batch lines.

## 7. Compatibility and release

18 is live first. Then the cloud, then the hubs, then the first list is made; the release note says so. No gate is needed: an older hub ignores the key, its staff can only not write a cut. Version bumps: 08, 01a (tables, snapshot), 15, 18, Foundation (reasons of a code).

## 8. What must be known before it is built

1. The trial is over and Phase 10 is in use. 2. Question 1 is answered: by market price. 3. From each restaurant itself, in the app and **not** in code or this repo: its parts, their units, where each goes, which are worth nothing, and a set price for the others. 4. Whether staff can weigh the parts each time; if not, most cuts are estimated and their rows not reliable.
**Not needed:** yields. None is asked for, none is assumed.

## 9. Tests

| # | What | Rows |
|---|---|---|
| W-T1 | List: 1, 30, 31 rows; same name; self; a mix as target; archived; stale version; unit change refused; unticking allowed; no list = same snapshot bytes | W-1 to W-5 |
| W-T2 | Three wholes of different kinds, 1, 4 and 12 parts, weight and pieces: only data, no code | W-1, W-4 |
| W-T3 | Whole never counted, weekly, daily; a part not counted: no row, no error; A short by 0.8 kg is named in each; whole and parts unticked, no counts: the sheet closes; the day before with a sheet: refused, its sheet byte-equal | W-2, W-10, W-10a |
| W-T4 | Empty rows named; all empty refused | W-6 |
| W-T5 | Average: ratio of the sums, an empty row as 0; reversed and estimated left out; the 11th drops the 1st; whole in pieces; nothing before typing | W-7 |
| W-T6 | Loss 0, above, below 0, not known; waste in g for a whole in pieces | W-1, W-8 |
| W-T7 | An estimated cut: whole and targets not reliable, others untouched | W-9 |
| W-T8 | §3 to the gram and paisa; cut not written; one part from two wholes; a part cut again; a cut and then its batch, still 0 for all | W-11, W-12 |
| W-T9 | Random histories over receipts, cuts, batches, waste and counts: on a correct day the difference (or `still`) stays within 18 V-T6's units | W-11 |
| W-T10 | A day without cuts byte-equal | W-13 |
| W-T11 | Split: exact sum; one price missing, none, the whole without a cost, only waste, all "Worth nothing"; correction after a price | W-14, W-15 |
| W-T12 | Average with bought and cut parts, with 0, unpriced, after an undo, after a late bill, over a restart; W-14's example (5,000 and 620), live and after a rebuild; the same with a count typed after the next opening: S14 asks; rebuild = live | W-16 |
| W-T13 | Dish cost and food cost unchanged; sheet and raw waste use the new average | W-17 |
| W-T14 | No cut in deliveries, supplier pages, price questions, orders, the owner's waste | W-18 |
| W-T15 | Needs before and after a count | W-19 |
| W-T16 | 18's V-T9, V-T12, V-T17, V-T20 on a cut | W-10 |
| W-T17 | Cleaning by yield % and by a batch; W-20's example | W-20 |
| W-T18 | Browser, both languages, three sizes: set a list, write a cut, see the short part | §6 |

## 10. Not built

Expected yields and warnings against them; suggested lists; two lists for one whole; a list per branch; a mix as target; a second weight for pieces; a split by weight, or a choice between two; needs turned from parts into wholes; cutting on receiving; cuts or averages in the owner app; costs of a cut worked out again later; lots; labels.

## 11. Changelog and findings

**v0.3:** targets are ingredients only; a cut asks for no count and keeps no sheet shut; the whole's average is the one at the cut's place; the day is a choice on the form. After review 3, in place: the place of a cut written later.
**v0.2:** any ingredient may be whole or part; no silent switch to weight; the owner app shows the list only; the second weight for pieces is cut; the traps in four readers are named.

**Review 2**

| Finding | Row | Taken |
|---|---|---|
| R2-6 BLOCKER | W-10, W-10a, W-T3 | yes |
| R2-7 | W-2, W-9 to W-11, W-15, W-19, §3, §4, §6, §10 | yes |
| R2-8 | W-14, W-T12 | yes |

**Review 3**

| Finding | Row | Taken |
|---|---|---|
| R3-5 | W-14, §4 hub migration, W-T12 | yes; with a rule for a count typed after the next opening |
| R3-3 (19's part) | W-10, §6 | yes |

**Review 1** (as accepted by review 2)

| Finding | Row |
|---|---|
| P-M1 | question 1, W-17 |
| P-M2 | W-1, W-2, W-10a |
| P-M3 | W-9 |
| P-M4 | W-1, W-7, W-8; no weight for a whole in pieces, the loss reads "not known" |
| P-M5 | W-15; no split by weight at all |
| P-M6 | §4 reads, §10 |
| P-m1, P-m4, P-m6, P-m7 | §7; W-8 and §4; §4; W-7 |
| P-m2 | no longer needed: no mix as target |
| P-m3, P-m5 | §5; W-15 |
