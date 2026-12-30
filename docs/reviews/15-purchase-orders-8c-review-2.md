# Review 2 of spec 15 v0.4, part C (`v2.md`)

Second and last round, 2026-12-29, same reviewer, code at `203faf973`.

**Verdict: NOT READY by one row: 0 BLOCKER, 1 MAJOR, 6 MINOR. With the texts below put in as they stand it is READY; no third round is needed.**

M-1, M-2, M-4, M-5 and m-1 to m-5, m-7 to m-11 are put in and right. M-3 is right in its figures; m-6 lacks one source (N-3). All sums were recomputed again, the piece row included (4 × 1,700 = 6,800; 5,950 ÷ 3 = 1,983.33). Both new Urdu groups of texts read as everyday Urdu.

## MAJOR

### N-1. O-42: a day we moved ourselves, in time, makes the supplier "late"
Missed in round 1; M-1's fix now leans on it too ("its day was moved" counts as the answer).
**Proof:** the row says our own asking goes by a new version (O-11) and a `PurchaseOrderMoved` never counts. But the order's page has the button "Change the day" on every order the supplier was told of (`apps/client/src/features/purchase/Orders.tsx:229`, `po.change_day`), and it sends `MovePurchaseOrder`. Told for the 24th; on the 22nd we agree on the 26th there; all 12 kg come on the 26th. At the end of the 24th 12 kg were missing → "Came late: 1".
**Fix, O-42, first paragraph:** replace "and not a moved day (O-12)" by: "A move (`PurchaseOrderMoved`) made **before** the day, to a later one, was agreed in time: that later day counts from then on. A move made on the day or after it, or to an earlier day, changes nothing." Then replace "or its day was moved after it was told last (`PurchaseOrderMoved`)" by "or it was moved on that day or after it". "Told last" at the start becomes "told or agreed last".
**T-23:** "“Comes on another day” → late" becomes "moved on the day or after it → late; moved two days before, came on the new day → not late; moved before, and nothing said after the new day → no answer; 7 of 12 on Monday for Friday, the rest's day put to Tuesday, came Friday → not late".

## MINOR

- **N-2. O-40, "Bad, charged" after half the money for a piece.** The table says "half of it back"; there is no such text, and `bad_charged_qty` is a whole number. **Fix:** the cell reads "1 (half a piece, rounded up)". And because `back_minor` travels rounded to the paisa, "exact until the last division" is not what §5 sends: write "exact until `back_minor`, which is rounded once to the paisa".
- **N-3. §5 Reads: the day of a closing and of a move has no source.** O-42 now asks "before that day" of both. **Fix, after "which a move overwrites":** "The day of a move is that of its event, the day of a closing that of the event at `closed_seq`."
- **N-4. T-24 contradicts O-44.** "The same “there now” as `order-needs` in every case of T-2" cannot hold for an item no recipe uses: there `order-needs` answers "not known" from the next day on. **Fix:** add "except an item no recipe uses".
- **N-5. T-27 cannot pass.** `keep_days` moves `config_version` (C-2), and the snapshot carries it. **Fix:** "the snapshot is byte for byte as before but for `config_version`".
- **N-6. The pictures do not show the new states.** **Fix:** C-1: "C with 1 kg bad **charged**; the rows by how much came (A, B, C)". C-2: + "1 order has no answer yet; money back for the bad kilo". C-3: + "oil by its count and what came since, with “Rs 3,000 of it may be less” under the sum". C-4: + "a limit in days without a recipe and with fewer than 7 days, both under “No limit set”; “More is used”". C-5: "the form with the days and its help; with “At most” set and its help". Also §2, "real rate": "the bad ones **charged** included".
- **N-7. Text "no answer", English.** "{n} orders have no answer yet: did **they** come?"; the line for one stays.

(§12 is the next number only if part C also brings a §11; else it is §11, and O-45 points there.)

Nothing changes stock, cost, khata or the owner's order of suppliers, and no supplier is chosen by the system.
