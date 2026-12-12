# 02a Tables — Module Spec v1.1.33

## QA round 25 · real tablet (one face in portrait and landscape, "To clean", held drafts on the floor, chips after the close, one count unit) — v1.1.33

⚠️ Changed by v1.1.33 (lead rulings 2026-12-12, `docs/reviews/00-qa25.md` on `lane-05/qa25-report`, "Lead rulings (12 Dec)"; tablet report `docs/reviews/00-qa25-tablet.md`: QA25T-7, -8, -10, -16, -21 MINOR / NIT; lane `lane-05/tablet-app-qa25`). On v1.1.32. With 02b v1.0.62 (DN-B83 – DN-B87), 01d v1.3.38 (DN-18) and 05b v1.0.2 (TB-1 – TB-3). Version and row numbers are the next free ones at the lane's start; the lead renumbers at the final merge if another QA25 lane (tablet-layout-qa25 bumps 02a too) took them. **No new command, event, error code, migration or hub read.** Client only.

**Root cause shared by QA25T-7 and QA25T-10:** the real tablet is 600 dp wide in portrait, under the shell's phone width (≤ 760 px, `shell/layout.ts`), so portrait drew the phone floor (`map/Tile.tsx`), which read the hub state word ("Ordered") and the minutes open for every face except Food ready / With you (DN-97 (b) covered only those two) and never read the device's held drafts. Landscape (1000 dp) drew `DineFloor` / `FloorTile`.

| Row | QA25T | Rule | Where | Tests |
|---|---|---|---|---|
| DN-100 | QA25T-7 (MINOR; QA24-4 area): T2 tile "Ordered · 7 min" (portrait) while landscape at the same minute read "Cooking · Food 6:34" and the sheet "Cooking"; tiles "Paid" (broom) while Needs you and the legend read "To clean". | ⚠️ Changes DN-97 (b) (the phone tile took only Food ready / With you from the face) and DN-47's word for a paid table with nothing coming ("Paid"). **(a) Every tile, in every layout, is `tileFace` + `faceText`:** the phone / narrow-portrait tile (`Tile`) shows the face's word with its values and the face's one number (label + value, "Food 6:34", "Bill 3 min", "6 min"), never `tables.state.*` nor its own minutes open; its accessible name reads the same. **(b) One label for a paid table: "To clean".** THE paid-state rule (`paidWordKey`) gives `dn.st.clean` ("To clean") for a paid table whose food is all served (was "Paid"); "Paid · {n} coming" (food still owed) and "Refunded" (DN-58) stay. The tile (both layouts), the sheet header, the Join picker, Needs you's paid row and the legend chip all read it: Needs you's clean row and the legend's NEEDS_CLEANING word take `faceText` / `paidWordKey`, never a key of their own. The small "Paid" chip beside Late / Food ready (DN-67) is the bill's chip and stays. **(c) Test:** for tiles of every face kind (free, late, ready, with_you, food, bill, promise, no_order, open, none, paid, refunded) the phone tile's word = the floor tile's word = the sheet header's word, and Needs you / the legend name a paid table "To clean". The header "Cooking" over a line chip "Sent to kitchen" (T1, 18:18) is not two readings of one value: the header is the table's state (an order with the kitchen, DN-G3 `dn.st.ordered`), the chip is that line's stage (not started yet, 02b §8); both stay. | client `tables/paid-state.ts` (`paidWordKey`), `map/Tile.tsx`, `map/FloorNeeds.tsx` (clean row, `LEGEND_WORD`), `map/filters.ts` | client "[02a v1.1.33 DN-100, QA25T-7]" (`face-one-qa25.test.tsx`); e2e `05-tablet-qa25.spec.ts` (600 × 928 and 1000 × 528: tile word = sheet header) |
| DN-101 | QA25T-8 (MINOR): T2 sheet "Food ready at the pass · 1 dish · Take these now" while the Serve slot read "nothing ready". | **The Serve slot counts what the box counts.** One function `serveSlot(groups)` over `serveGroups` (DN-94): dishes with the waiter or at the counter → "{n} ready" (Mark served, as before); else dishes done at the Pass → "**{n} at the Pass**" (`dn.sl.serve_pass`; a tap scrolls to the "Ready at the Pass" rows, each with its own "Served (I took it)", DN-94 unchanged); else "nothing ready". The box's dish count and the slot's count come from the same `serveGroups` call. Test: for with_you / at_pass / counter / none mixes, the slot number = the box number. | client `tables/sheet/u3-model.ts` (`serveSlot`, `slotsOf`), `sheet/U3Parts.tsx`, `sheet/TableSheet.tsx`; i18n | client "[02a v1.1.33 DN-101, QA25T-8]" (`u3-model.test.ts`) |
| DN-102 | QA25T-10 (MINOR): T3's held draft ("Keep it for T3") left its tile reading "Free" with no mark (portrait); portrait "Open orders" read "No open orders". | **A held round is on the floor and in Open orders.** (a) Every floor tile (both layouts) shows the device's held drafts of that table for this person as a mark "**{n} held**" (`dn.t.held_n`; from `heldByTable`, one function with the Held list); refused queued rounds keep "n orders not sent" (QA19-33), a restored unsent order (DN-74) keeps "1 order not sent". (b) Open orders (`#/orders?type=dine_in`, phone and tablet) lists this person's held dine-in drafts on this device first, one row each ("T3 · Held · not sent · 2 items"), a tap opens the table's order screen with its "1 order not sent · Resume" bar; the empty text shows only when there is neither an open order nor a held draft. (c) The portrait / phone cart has Hold (02b DN-B85). | client `tables/map/Tile.tsx`, `map/TableMap.tsx`, `map/FloorTile.tsx`, `map/DineFloor.tsx`, `orders/lists/OpenOrders.tsx`, `orders/order-screen/held-list.ts` | client "[02a v1.1.33 DN-102, QA25T-10]" (`held-floor-qa25.test.tsx`); e2e `05-tablet-qa25.spec.ts` |
| DN-103 | QA25T-16 (MINOR): after the day close, T1 / T3 / T6's handed-over lines read the chip "Not tracked". | **A line's chip reads its hand-over before its engine stage.** One function `lineChip(line, place)`: the line's place from `serveWhere` (DN-94) first — handed over → "**With you**", done at the Pass → "Ready at the Pass", at the counter → "Counter ready" — then the stage (`lineStage`). "Not tracked" (the engine let the order go, `out_of_engine`) is shown only for a line that is neither handed over nor served, and on Open orders only when the row has no live line (was: every dine-in row). The table sheet's rounds, the order view and Open orders read it. Test: an `out_of_engine` line in `handed_item_ids` reads "With you", the box and the chip agree. | client `orders/view/stage.ts` (`lineChip`), `orders/view/LineRow.tsx`, `orders/table-view/Round.tsx`, `orders/lists/OpenOrdersRow.tsx`, `tables/sheet/u3-model.ts` | client "[02a v1.1.33 DN-103, QA25T-16]" (`stage.test.ts`) |
| DN-104 | QA25T-21 (NIT): T6's green box "14 dishes", its round "Served · 11 items" (units vs lines). | **One count unit on the waiter's screens: dishes = units.** One function `dishCount(lines)` (Σ live units of the top-level lines; an option child or a deal part never counts on its own) and one word "{n} dish / dishes" (`dn.n.dishes`). The round header's served count (`roundServedCounts`), the promise box, the Serve slot, the ServeBar, Needs you's Food ready row and the tile's "Ready · n" read it. Class search: "items" stays only for the cart's line count before a send (02b §8 cart, a count of rows the waiter edits) and the bill. Test: an 11-line round of 14 units reads "Served · 14 dishes" and the box "14 dishes". | client `orders/view/stage.ts` (`roundServedCounts`), `orders/table-view/Round.tsx`, `tables/sheet/u3-model.ts`; i18n | client "[02a v1.1.33 DN-104, QA25T-21]" (`stage.test.ts`, `u3-model.test.ts`) |

Class search (rule (1)): every reader of the table's state on a waiter's screen — floor tile (`FloorTile`, `Tile`), sheet header, promise box, Serve slot, ServeBar, Needs you, legend, Join picker, round chips, line chips, Open orders rows — now reads `tileFace` / `faceText`, `paidWordKey`, `serveGroups` / `serveSlot`, `lineChip` and `dishCount`. The unused legacy `map/NeedsYou.tsx` and `map/Legend.tsx` (tests only) read `faceText` too.

## QA round 24 fixes (Needs you is the tile's face, food done at the Pass is Food ready, the at-the-Pass row) — v1.1.32

⚠️ Changed by v1.1.32 (lead rulings 2026-12-12, `docs/reviews/00-qa24.md` on `lane-05/qa24-report`, "Lead rulings (12 Dec)": QA24-4 MINOR, QA24-11 NIT; lane `lane-05/dine-qa24`). On v1.1.31. With 02b v1.0.61 (QA24-6, DN-B82). Version numbers are the next free ones at the lane's start; the lead renumbers at the final merge if another QA24 lane took them. **No new command, event, error code, migration or `table-map` field.** `ready_lines` / `ready_units` change meaning (DN-98); 03b's tile-mark reader keeps only its hand-over half (03b's next version carries a "Changed by 02a v1.1.32 (DN-98)" marker at §4.2 DN-K; the pass-qa24 lane bumps 03b, so the row lives here, as DN-91). Statement 3 of §6.17 gains a column (`food_ids`), no statement. No new client key: the With you row reads the tile's own words (`dn.st.with_you` + `withYouText`, `withYouRowText`).

| Row | QA24 | Rule | Where | Tests |
|---|---|---|---|---|
| DN-97 | QA24-4 (MINOR; QA22-5 area): at 23:37 T1's tile read "With you · serve now" while Needs you read "All your tables are fine"; at 23:57 Needs you listed T1 and T2 but not T3, whose tile read "With you · 2 rounds cooking" with 7 handed dishes waiting. | ⚠️ Changes DN-93 (a) (only the paid row read the face) and DN-G3's Needs you numbers (`ready_lines` / `late` read apart from the face). **Needs you and the tile come from the same `tileFace`.** (a) For every role and every seating Needs you looks at (a taker's own tables, Everyone, Floor now, the cashier's and the waiter's paid rows), the seating's food row is the face's kind: **Late** → its Late row, **Food ready** → its Food ready row (n = the face's dishes, `ready_units`), **With you** → a **With you** row (new kind `with_you`: "With you · serve now" / "With you · {n} round(s) cooking", `withYouText`, the tile's words) — for an open bill as for a paid one, never left out. Else a paid seating's row stays "Paid · N coming" / "To clean" (DN-47). One row per seating (DN-77 / DN-82 unchanged); With you sorts right after Food ready. (b) The legend's chip (`legendKeyAt`) and the phone map tile's word read the same face: Late / Food ready / With you are taken from `tileFace`, never from the raw counts; the phone tile shows "Food ready" / "With you" where it read the hub state ("Ordered"). (c) **One words function `faceText(face)`** (the face word with its values) for the floor tile, the sheet header, the Join picker and the Needs-you row; JoinPick no longer shows "Paid · {n} coming" unfilled. (d) Test: for a set of tiles covering every face kind, the Needs-you row of each seating equals the face (kind and words) — shown = what the tile says. | client `tables/map/filters.ts` (`needsYou` → `faceRow`, `legendKeyAt`), `map/FloorTile.tsx` (`faceText`), `map/FloorNeeds.tsx`, `map/NeedsYou.tsx`, `map/Tile.tsx`, `sheet/TableSheet.tsx`, `dialogs/JoinPick.tsx`; i18n | client "[02a v1.1.32 DN-97, QA24-4]" (`filters.test.ts`, `FloorTile.test.tsx`); e2e golden service 37, 38 (chunk h) |
| DN-98 | QA24-4: after "Served all 2" on T1 (23:37) the tile and the sheet header read "Cooking · 6 min" while T1's only open dish (Chicken Karahi) was done and listed "Ready at the Pass" on the same sheet. | ⚠️ Changes DN-86 (c) ("a dish the Pass has not marked Ready reads as cooking on both"), §6.17 `ready_lines` (03b DN-K: "lines in an open Ready"), test #77. **Food ready = the kitchen food done and waiting at the Pass, "Ready to serve" tapped or not — exactly the dishes the sheet lists under "Ready at the Pass"** (DN-94 `serveWhere` → `at_pass`). Hub, §6.17: `ready_lines` / `ready_units` = the lines / engine live units of the seating's food lines (statement 3's new column **`food_ids`**: live, unserved, `is_food`, not a deal header, not zone-served, of a round not held) whose engine stage is `done`, not weight-pending, not of an `is_counter` station (`counter_ready_units`, DN-57) and not handed over (`handed_item_ids`, "With you", DN-86) — `passReady`, engine memory, 0 statements. 03b's reader answers only `handed_units` / `handed_item_ids` (its open-Ready half is gone; still 1 statement). A tile whose only open dish is done at the Pass reads **Food ready** (never Cooking, never the open minutes); one done dish while another round cooks reads Food ready with the box's "The rest is still cooking" (DN-86 `cooking`). Client, §8 map refresh: a cook's **`ItemDone` / `ItemDoneUndone`** frame now re-reads the map (debounced, as every trigger; Q-35 keeps `ItemStarted`, `FireDispatched`, `SlipWarned` out), since a Done changes Food ready (was: only an inferred ItemDone, DN-52). The Pass's own Ready / hand-over rules (03b KQ1-1, KQ2-2) are unchanged: they decide what the Pass may hand over, not what the waiter is told is waiting. | hub `tables/queries.ts` (statement 3 `food_ids`), `tables/tile-times.ts` (`passReady`), `kds/ready-tile-marks.ts`, `tables/contracts.ts`, `tables/tile-marks.ts`; client `tables/map/map-store.ts` | hub "[02a v1.1.32 DN-98, QA24-4]" (`tile-numbers.int.test.ts`: done not Ready → counted; handed → With you, not ready; counter / held / served / not food → not; the tile's count = the sheet's at_pass list); client `map-store.test.ts` (ItemDone re-reads); e2e golden service 36 (now Food ready with round 1 still listed With you), 37 |
| DN-99 | QA24-11 (NIT): in the "Ready at the Pass" row the "Served (I took it)" button covered the end of "Chicken Karahi — Half". | **The at-the-Pass row never lets its button cover the dish name.** Each dish row is a flex row: the name takes the free width and wraps (`min-width: 0`, words break normally, never clipped or ellipsised), the button keeps its own width (`flex: none`) beside it, the row wraps the button under the name when both do not fit. A CSS test pins the rule and the golden step measures it in Chromium (name and button boxes never overlap; the name is not clipped). | client `sheet/U3Parts.tsx` (`AtPassRow`); ui-kit `pulse-dine.css` (`.dn-prom__dish`) | client "[02a v1.1.32 DN-99, QA24-11]" (`css-qa24.test.ts`); e2e golden service 37 |

Class search (the lead's rule (1)): every place that computes or shows the table's food state — floor tile (`tileFace`), sheet header and promise box (`tileFace` since DN-86), Needs you on the tablet floor, kiosk Floor now, the cashier's and the waiter's lists (`needsYou`, all roles), the legend (`legendKeyAt`), the phone map tile (`Tile.tsx`), the Join picker (`JoinPick`) — now reads `tileFace`. The hub's Food ready count and the sheet's "Ready at the Pass" list take the same lines (DN-98). The waiter phone's Food ready list (#/ready) reads the `ready_to_serve` alerts (01d DN-16), not the tile: a Pass Ready, unchanged.


## QA round 23 fixes (With you and Served all from the hand-over; counts that match the list) — v1.1.31

⚠️ Changed by v1.1.31 (lead rulings 2026-12-12, `docs/reviews/00-qa23.md` on `lane-05/qa23-report`, QA23-1 MAJOR, QA23-9 NIT; lane `lane-05/dine-qa23`). On v1.1.30. With 03b v1.0.40. **No new command, event, error code or migration.** Additive `table-map` tile fields (R29): `handed_item_ids`, `counter_item_ids`; additive `TileMarks.handed_item_ids` (03b's reader, still 1 statement). Client keys `dn.prom.row_with_you`, `dn.prom.row_counter`, `dn.prom.at_pass_k`, `dn.prom.dish`, `dn.prom.took`, `dn.prom.took_label`, `dn.rd.refunded_n` (en, ur drafts). With 02b v1.0.60: its §8 Table view (Mark served pre-tick, round header, served badge) and token view (chip) carry "Changed by 02a v1.1.31 (DN-95 / DN-96)" markers (those client parts are 02b's, the rule is here, as DN-91), and its row DN-B79 is the hub's "food served" check (DN-96 (5)).

| Row | QA23 | Rule | Where | Tests |
|---|---|---|---|---|
| DN-94 | QA23-1 (MAJOR): T2 round 1 handed over at 00:07, round 2 (Mutton Karahi Half) done and still at the Pass ("Ready to serve" not tapped). The sheet read "With you · serve now · 3 dishes: 1 × Paye, 1 × Halwa Puri, 1 × Beef Nihari, 1 × Mutton Karahi — Half" and "Served all 4 to T2"; the tap took both cards off the Pass. T3 the same with Chicken Tikka. | ⚠️ Changes DN-86 (c) "the Serve slot still offers every done dish, DN-22", DN-80 (a), DN-81, DN-22's ready lines and 02b DN-4's "Served all n". **"With you" and "Served all" are built from the hand-over state, never from done lines.** (a) Hub tile, additive: **`handed_item_ids: string[]`** = the ids of the lines behind `handed_units` (03b's reader, the same statement; 03b v1.0.40 KQ23-1) and **`counter_item_ids: string[]`** = the ids of the lines behind `counter_ready_units` (memory, the same `counterReady` walk); `[]` on a free tile. (b) Client: **one function `serveGroups(orders, tile)`** puts each food line of the seating that is live, unserved, weighed, of a round not held and not in a queued MarkServed in one place: **with you** (its id in `handed_item_ids`), **at the counter** (done, its id in `counter_item_ids`; never on the Pass, DN-57), **at the Pass** (every other done line, Ready tapped or not). `serveWhere(line, tile)` is the per-line answer. (c) **"Served all n" and the Serve slot send exactly with you + at the counter**; n = Σ live units of the lines its MarkServed names. A dish at the Pass is never sent from the sheet: the Pass hands it over first, so "Served all" never removes a card the Pass still holds. (d) The promise box's kind stays the tile's face (DN-86); it lists the dishes of its own place (With you → with you; Food ready at the pass → at the Pass; Ready at the counter → at the counter), and each other non-empty place is a row of its own ("**With you** · …", "**Ready at the counter** · …"); the dishes at the Pass are their own section under the box, "**Ready at the Pass**" (DN-96 (2)). (e) An older hub without the id lists: every done line is "with you", as before v1.1.31. | hub `kds/ready-tile-marks.ts`, `tables/contracts.ts`, `tables/tile-marks.ts`, `tables/tile-times.ts`, `tables/queries.ts`; client `tables/contracts.ts`, `sheet/u3-model.ts` (`serveGroups`, `serveWhere`, `readyServe`, `promiseBox`), `sheet/U3Parts.tsx`, `sheet/TableSheet.tsx`; i18n | hub "[02a v1.1.31 DN-94]" (`tile-numbers.int.test.ts`); client "[02a v1.1.31 DN-94, QA23-1]" (`u3-model.test.ts`: T2, T3, nothing handed, shown = sent); e2e golden service 36 (chunk h: T2 → T5, T3 → T6, fail first `GD_QA23_FAIL_FIRST`) |
| DN-95 | QA23-9 (NIT): T1's green box read "1 dish" while it listed Halwa Puri, Chai and Soft drink ("Served all 3"); on T7 "Round 1 · Served · 2 items" counted the refunded Paye as served. | **A heading counts what it lists; a refunded dish never counts as served.** (a) The promise box's number is Σ units of the dishes it lists (`serveGroups`, DN-94 (d)); the counter's items are their own row, so "1 dish · 1 × Halwa Puri" + "Ready at the counter · 1 × Chai, 1 × Soft drink" add up to "Served all 3". With no list (an older hub, or a read between two refreshes) the tile's number stays. (b) **`isServedToGuest(line)`** = served and not closed by a return (`refunded`, 02b DN-B78) is the one predicate of every "Served" count, badge and chip on the waiter's screens: the round header reads "**Served · {n} items · {m} refunded**" (`roundServedCounts`), every dish refunded → "Refunded · {n} items"; the order view's Served badge and the takeaway token chip of a refunded line read "Refunded", never "Served" / "Handed over". | client `sheet/u3-model.ts`, `sheet/U3Parts.tsx`, `orders/view/stage.ts` (`isServedToGuest`, `roundServedCounts`), `orders/table-view/Round.tsx`, `orders/view/LineRow.tsx`, `orders/takeaway/TokenView.tsx`; i18n | client "[02a v1.1.31 DN-94, QA23-1]" (T1 case, shown = sent), "[02a v1.1.31 DN-95, QA23-9]" (`Round.test.tsx`) |

### QA23-1 with QA16-2: bulk vs deliberate (DN-96)

⚠️ Changed by v1.1.31 (lead ruling 2026-12-12 on the lane's question: "QA23-1 does NOT overrule QA16-2 / DN-70. Both hold, split by intent"). ⚠️ Changes DN-70 (QA16-2, owner ruling 9 Dec) in **how** the done Karahi is served, never **whether**: it stays servable while the Naan cooks, through its own button, no longer through Serve / Served all.

| Row | QA | Rule | Where | Tests |
|---|---|---|---|---|
| DN-96 | QA23-1 with QA16-2 | **Bulk actions take only what the Pass handed over; serving a dish still at the Pass is a deliberate per-dish act.** (1) **Bulk** — "With you", the green box, the Serve slot and "Served all n" — covers only units the Pass handed over (and the counter's, DN-94). (2) **Deliberate:** a dish done and not handed over shows in its own section "**Ready at the Pass**", one row per dish ("1 × Mutton Karahi — Half", units added per name, DN-90) with its own button "**Served (I took it)**"; the tap sends one MarkServed for exactly that dish's lines (the row's units = the units sent), which takes it off the Pass card. That is the QA16-2 case: the Karahi done, the Naan cooking, the waiter took the Karahi. (3) **Per-line Mark served** (02b §8, the table view): pre-ticks only handed-over and counter-ready units (`preTicked`, the same `serveWhere`); done-not-handed units are listed unticked and can be ticked on purpose. (4) The waiter phone's "I served G2" (01d v1.3.25 DN-16) stays as is: a deliberate per-dish action. (5) Hub: a refunded line (`served_refunded`) never counts as served in the seating's "food served" check (`seatingHasServedFood`, the next round's `follow_up`; 02b v1.0.60 DN-B79). (6) Every button sends what it shows: Served all n (n = Σ units sent), each "Served (I took it)" (row units = units sent), Mark n served (n = the ticked rows sent). | client `sheet/u3-model.ts` (`DishGroup.entries`, `preTicked`), `sheet/U3Parts.tsx` (`AtPassRow`, `useServe` label), `sheet/TableSheet.tsx`, `orders/table-view/OrdersPart.tsx`; hub `orders/commands/submit-order.ts`; i18n | client "[02a v1.1.31 DN-96]" (`u3-model.test.ts`: QA16-2, shown = sent per dish, pre-tick), `at-pass-row.test.tsx`; hub "[02b v1.0.60 DN-B79]" (`served-food-refunded.int.test.ts`); e2e golden service 20 (chunk d: the Karahi served with "Served (I took it)" while the Naan cooks; its assertions kept), golden 36 (chunk h), golden a / b Mark served steps tick the Pass's dishes on purpose |



## QA round 22 fixes (Needs you reads the tile, refunded food is not coming) — v1.1.30

⚠️ Changed by v1.1.30 (lead rulings 2026-12-11, `docs/reviews/00-qa22.md`, QA22-5; lane `lane-05/pass-dine-qa22`). On v1.1.29. With 03b v1.0.38, 02b v1.0.58. **No new command, event, error code or migration; no table-map field.** Additive `TileMarks` field `refunded_unserved` (05's reader, R29).

| Row | QA22 | Rule | Where | Tests |
|---|---|---|---|---|
| DN-93 | QA22-5 (MINOR; rest of QA21-4) | **Needs you takes its state from the tile's face.** ⚠️ Changes DN-47 for Needs you, extends DN-86. (a) Client: a paid seating's one Needs-you row (kind `clean`, one per seating, QA7-23) reads what `tileFace` reads for its tile, the same function as the tile and the sheet: **"With you · serve now"** / "With you · {n} round cooking" while the Pass handed food over (never "Paid · 3 coming" after a hand-over); a face that reads Late or Food ready is that seating's Late / Food ready row (DN-77 one row, now for every role, the cashier's list too); else "Paid · N coming", then "To clean" (unchanged). The row keeps the number of rounds still cooking and builds its words when it is shown, in the screen's language. (b) Hub: **a refunded unit is not coming.** The tile's `unserved_count` (and so `food_pending`, "Paid · N coming") leaves out `refunded_unserved` — for each live, unserved food line of the seating with a return on it: its live units minus the units still on the seating's live sale invoices (Σ invoiced − returned, at most the live units; a line on no invoice is all still coming). An items split adds its invoices' units; an equal / amount split's invoices each carry the line, so one guest's half returned leaves the line coming until every invoice returned it. 05's refunded tile-marks reader answers it in its one statement (still 1 per reader). A line the return already closed (03b KQ14-1, `served_at` set) is not unserved and is not counted twice. | client `tables/map/filters.ts` (`needsYou`), `map/NeedsYou.tsx`, `map/FloorNeeds.tsx`; hub `billing/refunded-tile-marks.ts`, `tables/contracts.ts` (`TileMarks.refunded_unserved`), `tables/tile-marks.ts`, `tables/queries.ts` | client "[02a v1.1.30 DN-93]" (`filters.test.ts`, `FloorTile.test.tsx`: English and Urdu); hub "[02a v1.1.30 DN-93]" (`qa14-refund-cancel.int.test.ts`: items split, partial, equal split, both invoices) |

## QA round 21 fixes (one table state, the earliest promise, tablet text) — v1.1.29

⚠️ Changed by v1.1.29 (lead rulings on QA21, 2026-12-11, `docs/reviews/00-qa21.md`, K rows; lane `lane-05/dine-qa21`). On v1.1.28. With 02b v1.0.56, 03b v1.0.35. **No new command, event, error code or migration.** Additive `table-map` tile fields only (R29): `handed_units`, `cooking_rounds`; `next_promise_ms` changes meaning (DN-87). Hub: an "ordering" presence goes silent after 180 s without a heartbeat (DN-92).

| Row | QA21 | Rule | Where | Tests |
|---|---|---|---|---|
| DN-86 | QA21-4 (MAJOR; QA19-4, QA13-1, QA14-13 back) | **Tile and sheet derive their state from one function.** (a) Hub tile, additive: **`handed_units`** = live units of the seating's lines the Pass handed over (03b `Handover`, `handover_lines` unsettled) and not served — 03b's tile-mark reader answers it in its one statement (still 1 per reader); a handed line no longer counts in `ready_lines` / `ready_units` (Food ready = only food still waiting at the Pass). **`cooking_rounds`** = live, not held rounds of the seating (any bill) with a food line still to cook (engine stage `added` / `cooking`), memory. (b) Client: `tileFace` is THE function. By priority: Late → Food ready (`ready_units`) → **With you** (`handed_units` > 0, per round handed over, even while another round still cooks): "**With you · serve now**", or "**With you · {n} round cooking**" while `cooking_rounds` > 0 (extends DN-80) → Paid · N coming → Bill asked → Food at → No order. A paid table keeps the "Paid" chip (DN-67). (c) The sheet's header chip is the tile's face word (+ the Paid chip), and the promise box's kind is the face's kind (late / ready / with you / bill / food at), with the tile's own numbers; the box keeps its detail lines (held, karahi, Asking…). The sheet never counts on its own: DN-80 (a)'s cap and DN-70's sheet-only "{n} of {all} ready" are replaced (a dish the Pass has not marked Ready reads as cooking on both; the Serve slot still offers every done dish, DN-22). (d) The legend counts With you under Ready. | hub `kds/ready-tile-marks.ts`, `tables/tile-times.ts`, `tables/queries.ts`; client `tables/map/FloorTile.tsx`, `map/filters.ts`, `sheet/u3-model.ts`, `sheet/U3Parts.tsx`, `sheet/TableSheet.tsx` | hub tile-numbers "[02a DN-86]"; client "[QA21-4]" (T1, T2 / T4, T5 + T6, T7) |
| DN-87 | QA21-14 (MINOR) | **The earliest promise still owed.** `next_promise_ms` = the smallest round promise among the seating's live, not held rounds (any bill, a paid bill's too) with food still to cook (`cooking`, as `cooking_rounds`); null when none. `@pos/domain` **`nextFoodAt`** replaces `foodTogetherAt` (DN-34 / 02b DN-B39's "latest" is withdrawn); the sheet's box shows the tile's `next_promise_ms` (DN-86) and reads "**Next food at**". A second round never moves the time later while the first is still owed. | `packages/domain/src/late.ts`; hub `tables/tile-times.ts`; client `sheet/u3-model.ts`, i18n `dn.prom.together_k` | domain "[02a DN-87]"; hub tile-numbers #76; client "[QA21-14]" |
| DN-88 | QA21-23 (MINOR, tablet part; QA19-17 / QA19-20 left) | **Every key a dine screen names has Urdu.** The Urdu tablet read English for "Mark served", "Comp", "Remove items", "Only before the kitchen starts. Free, no approval", "Needs a manager's approval · online only", "Pick a reason", "Ask for approval", "Void asked — waiting for approval", "Withdraw", "Bilal has this table…" and the rest of the table, order-panel, serve / comp / remove / send back, late, zone and void sheets (214 keys, drafts; native review pending, 02a / 02b `urdu-todo.md` lose them). A client test lists every quoted en key in the dine screens' sources (`staff/tables`, `staff/orders/{table-view, actions, view, sheets, order-screen, late, zones}`, `voids`) and fails on one with no Urdu or other placeholders. The phone's urgent card for a free item (the first half of QA21-23) is not a K item. | client `i18n/ur.ts`, `i18n/dine-urdu.test.ts` | client "[02a v1.1.29 DN-88, QA21-23]" |
| DN-89 | QA21-24 (NIT) | **Start order with no guests says what is missing.** The seat sheet's Start order and "Seat now, order later" are no longer `disabled` while no guest count is picked (`aria-disabled`, greyed): a tap shows "**Pick how many guests first**" (`role="alert"`) and opens nothing; picking a count clears it. Seat now stays disabled while busy or offline. New key `dn.seat.pick_first`. | client `tables/sheet/SeatSheet.tsx`; ui-kit `pulse-dine.css` (`.dn-seat__need`) | client "[02a v1.1.29 DN-89, QA21-24]" |
| DN-90 | QA21-26 (NIT) | **The ready box adds a dish's units.** DN-81's names list one entry per dish name, its ready units added across lines and rounds ("**2 × Soft drink**", never "1 × Soft drink, 1 × Soft drink"), in first-seen order. | client `tables/sheet/u3-model.ts` (`readyNames`) | client "[02a v1.1.29 DN-90, QA21-26]" |
| DN-91 | QA21-28 (NIT) | **A cash-desk bill row's chips stay inside the rail.** On the tablet's 430 px rail, T2's chips ("Waiting", "Back · approved", "Ready", "New items") stayed on one line and ran into the pay column, over "Already paid" (Chromium, built CSS: right edge 441 px > 430 px). The row's chip line (`.dk-row__m > .row.dk-x-gap6`) wraps, `min-width: 0`. Desk CSS only; 05's next version carries a "Changed by 02a v1.1.29 (DN-91)" marker at its rail section (a QA21 D lane may bump 05 at the same time, so the row lives here). | ui-kit `staff-05-desk.css` | client "[02a v1.1.29 DN-91, QA21-28]" (+ the Chromium check) |
| DN-92 | QA21-29 (NIT) | **A silent "ordering" presence ends after 3 missed heartbeats.** T8 kept "Bilal ordering" ~18 min until a hub restart: only DN-78's in-memory presence goes with a restart (a lock row and the staff sessions stay), and DN-78 kept a presence with no heartbeat for the whole lock TTL (`table_lock_ttl_ms`, 10 – 60 min, owner-set) once its "off" was lost (a tablet asleep, a reload, offline). The `table_locks` tick now ends a presence with no heartbeat for **`ORDERING_SILENT_MS` = 180 s** (3 × the screen's 60 s heartbeat), whatever the lock TTL; the no-live-session rule stays. ⚠️ Changes DN-78's "no heartbeat within the lock TTL". The table lock itself is unchanged (§3.3: its TTL counts activity, a Touch included). | hub `tables/ordering.ts` | hub "[02a v1.1.29 DN-92, QA21-29]" (`test/tables/ordering.int.test.ts`) |


## QA round 19 fixes (tiles, the sheet, Needs you, the floor) — v1.1.28

⚠️ Changed by v1.1.28 (lead rulings on QA19, 2026-12-10, `docs/reviews/00-qa19.md`, O rows; lane `lane-05/orders-qa19-fix`). On v1.1.27. With 02b v1.0.55. **No new command, event, error code or migration; client only.** The hub rule "Food ready = open Pass Ready marks" (03b §3.5; hub test tile-numbers #77) is unchanged.

| Row | QA19 | Rule | Where | Tests |
|---|---|---|---|---|
| DN-80 | QA19-4 (MAJOR; regression of QA13-1 / QA14-13) | **After a Pass hand-over the tile and the sheet read one state.** (a) The sheet's ready box counts only food really waiting: at most the tile's `ready_units` + `counter_ready_units` (an older hub without them: every done line), "n of m" when more cooks; food the Pass handed to someone (its Ready closed) is never "take now". The cap applies only when nothing of the rounds still cooks: while food cooks the Pass has no Ready (03b KQ1-1), so DN-70's done dish stays servable ("1 of 2 ready"). (b) The floor follows the Pass: Pass Ready and Hand over reach a waiter's tablet only as `ready_to_serve` / `served_card` alerts (no table frame), so the map store re-reads `table-map` when the open set of those alerts changes (`followReadyAlerts`, mounted by the staff shell). | client `tables/sheet/u3-model.ts`, `tables/map/map-store.ts`, `StaffApp.tsx` | client "[QA19-4]" (u3-model, map-store); e2e golden service 31 (chunk g, 3 tables) |
| DN-81 | QA19-35 (MINOR) | "**n dishes ready**" names them ("1 × Lassi, 1 × Soft drink"): the ready box lists the dishes `readyServe` takes. | client `tables/sheet/u3-model.ts` (`readyNames`), `U3Parts.tsx`, `TableSheet.tsx` | client "[QA19-35]" |
| DN-82 | QA19-22 (NIT; QA17 NIT 32 back) | Needs you lists a table once: a paid table with food ready is its Food ready row, never also "Paid · n coming" (DN-77 extended from Late to Ready). | client `tables/map/filters.ts` | client "[02a QA19-22]" |
| DN-83 | QA19-26 (NIT) | A tile name breaks between words only ("Family / 1", never "Famil / y 1"); still two lines at most (DN-43). | ui-kit `pulse-dine.css` (`.dn-t__code`) | client "[02a QA19-26]" |
| DN-84 | QA19-15 (MINOR) | The offline banner says what can wait and what can't: "Hub offline — a round on an open bill waits here and goes when it's back; a new table needs the hub. Floor as of {t}." | client i18n `dn.ban.offline` | client "[02a-DINE DN-20]" (TableMap) |
| DN-85 | QA19-33, QA19-34 (MAJOR; 02b DN-B68, DN-B70) | The tile's "**1 order not sent**" mark also counts a refused queued round of the table and this person's held order of it ("n orders not sent" for more, one mark); the floor's Held button shows the count. | client `tables/map/FloorTile.tsx`, `DineFloor.tsx` | client "[02b QA19-33]" (FloorTile); e2e golden service 32, 34 |

## 08d as built: call-waiter statement pin — v1.1.27

⚠️ Changed by 08 v1.4.2 (row call-waiter statement pin, AD-12 / AD-40). **APPROVED (as-built row of 08 v1.4.2, owner merged #689).** On v1.1.26. Applies `docs/specs/08_Inventory_Costing_Spec_v1.4.3.md` Part D v1.4.2 as-built patch **§F** (lane `lane-05/spec-rows-08`, 2026-12-10, on `module-02b-tk` @ `b009556c`). **No new command, event, error code or migration; no behaviour change.**

| Row (08 v1.4.2 §F) | Section | Change | Code (module-02b-tk) |
|---|---|---|---|
| **Call-waiter statement pin** (AD-12 / AD-40) | §6.14 `CallWaiter`; test 35 | The whole-append pin = **pre-08c + 3** (`sale_cost`, `table_ordering` (DN-78), `inventory` checkpoint `UPDATE`s, 00 M48): `CallWaiter` = **49** statements (pre-08c 46). A new projection adds 1 and says so. | `apps/hub/test/tables/call-waiter.int.test.ts:601` (`expect(counter.count).toBe(49)`) |

## QA round 18 fixes (tablet) — v1.1.26

⚠️ Changed by v1.1.26 (lead rulings on QA18, 2026-12-09, `docs/reviews/00-qa18.md`, K rows; lane `lane-05/dine-qa18-fix`). On v1.1.25. With 01d v1.3.29, 02b v1.0.54, 03b v1.0.33, 03c v1.0.30. **No new command, event, error code or migration; client only.**

| Row | QA18 | Rule | Where | Tests |
|---|---|---|---|---|
| DN-79 | QA18-16 (NIT) | The Add slot's sub-line (Quick add, DN-22 / #116) reads **"Quick add…"** in English (was the Roman Urdu "aur 4 naan…", even on a table with no order); Urdu keeps "اور 4 نان…". Changes DN-22's English text only. | client i18n `dn.sl.add_sub` | client "[02a v1.1.26 DN-79]" |

Not changed here: QA18-14 ("Join a free table" lists only free tables). DN-25 / DN-38 / DN-57 list the parties I hold under the free tables on purpose (MergeTables party into party, §3.11; the e2e `dl-deeplinks.spec.ts` joins a called, seated table through this sheet, §3.13.3 step 2). Dropping them removes that journey; held for the lead's ruling (reported by the lane).

## "<name> ordering" before the first send — v1.1.25

⚠️ Changed by v1.1.25 (lead ruling on QA17-7, 2026-12-09, `docs/reviews/00-qa17.md`; lane `lane-05/qa17-followup`). On v1.1.24. **One new command (`MarkTableOrdering`), two new events (`TableOrderingStarted`, `TableOrderingEnded`), one optional `table-map` tile field (`ordering`); no new error code, no migration.** DN-6 stays: guests / seats are set at the first send; nothing here books a seat or takes the lock.

| Row | QA17 | Rule | Where | Tests |
|---|---|---|---|---|
| DN-78 | QA17-7 (ruling) | **A free table's order screen shows "<name> ordering" everywhere, and asks before a second waiter seats there.** (1) A waiter who opens the order screen on a FREE table (before its first send) takes a light **ordering presence**: `MarkTableOrdering { table_id, on: true }` (permission `take-order`, device session, never queued, dropped offline) at open and again at the order screen's lock Touch period (§8 D61, `TOUCH_EVERY_MS`; the same heartbeat, no timer of its own); `{ on: false }` when the screen closes or its first send seats the table. Hub: `on: true` → `TableOrderingStarted { table_id, staff_id }` (`{ ordering: true }`); a table with an open seating has no presence (`{ ordering: false }`, no event); someone else's live presence is kept (`{ ordering: false, staff_id }`, no event); `on: false` by the presence's own staff on its own device → `TableOrderingEnded { table_id, staff_id, reason: 'left' }`, else nothing. 1 statement. (2) The presence ends: `left`; a send or a seat (`TableOpened` on the table drops it in the fold, no event of its own); `silent` — the existing `table_locks` tick (§3.4, no new timer): no live staff session of (staff, device), or no heartbeat within `engine_settings.table_lock_ttl_ms` → `TableOrderingEnded { reason: 'silent' }` (actor null, device `hub`). (3) Kept **in memory** per hub, folded from live events only (a presence, not a record): a hub restart forgets it and the next heartbeat takes it again. Its fold is a registered projection (`table_ordering`), so every append costs **+1 statement** (its checkpoint UPDATE, 00 M48), as each projection before it (`billing_prints`, `device_profiles`); the statement-count tests carry "+1 since 02a v1.1.25 DN-78". (4) `table-map` tile `ordering: { staff_id, name, mine } \| null` (FREE tiles; null on a seated tile). Both events are table frames (table audiences; the client map re-reads). (5) Client: every other tablet's tile reads "<name> ordering" (`dn.t.ordering`, as a lock's); tapping that free table asks "<name> is ordering at T1 · Seat anyway?" — **Cancel** (default, focused) closes the sheet; **Seat anyway** goes on to the seat sheet as before. (6) It never blocks anything: a send, a seat or "Seat now, order later" by anyone goes through as before (the first `TableOpened` wins as today). The desk (the cashier's screen) has no table tiles; it shows tables through their bills, and a table with no seating has no bill. ⚠️ Changed by v1.1.29 (DN-92): silent = no heartbeat for 180 s (`ORDERING_SILENT_MS`), not the lock TTL. | events `table/TableOrderingStarted.v1.ts`, `table/TableOrderingEnded.v1.ts`; hub `tables/ordering.ts` (new), `tables/tick.ts`, `tables/queries.ts`, `tables/audiences.ts`, `tables/index.ts`; client `staff/tables/{api,contracts}.ts`, `map/map-store.ts`, `map/FloorTile.tsx`, `lock/useTableOrdering.ts` (new), `dialogs/TableBusy.tsx` (`SeatAnyway`), `sheet/TableSheet.tsx`, `orders/order-screen/OrderScreen.tsx`, i18n en / ur | hub tables/ordering "[02a v1.1.25 DN-78]" (4); client useTableOrdering, FloorTile, TableSheet "[02a v1.1.25 DN-78 · QA17-7]"; e2e `02a-map-qa17-ordering.spec.ts` (two tablets: Bilal starts T1, Owais taps T1) |


## QA round 17 fixes — v1.1.24

⚠️ Changed by v1.1.24 (lead rulings 2026-12-09, `docs/reviews/00-qa17.md` "Lead rulings (binding)", DINE rows; lane `lane-05/dine-qa17-fix`). On v1.1.23. With 02b v1.0.52, 03b v1.0.32, 03c v1.0.29. **No new command, no new event, no new error code, no migration, no hub change** (client only).

| Row | QA17 | Rule | Where | Tests |
|---|---|---|---|---|
| DN-75 | QA17-11 (MINOR) | **Joined tables count the joined seats everywhere.** On the order screen of a seated, joined seating the seat count (the bar's "n guests · m seats" warning) is the sum of every joined table's seats (as the seat sheet and the tile already count), never the opened table's alone; all tables without a seat count → none. | client `staff/orders/order-screen/OrderScreen.tsx` | client dine-u2 "[02a v1.1.24 DN-75]" |
| DN-76 | QA17-12 (MINOR) | **The Late and Cooking chips count live, from the tiles' own data.** The floor's state chips (counts) and their filter use the same late rule as the tiles (`tileLateMin` at the screen's ticking now), so a table turns Late on the chip the moment its tile does, never at the next map read. `legendKeyAt(tile, nowMs)`; `stateCounts(tiles, nowMs)`; `floorSections(…, { nowMs })`. | client `staff/tables/map/filters.ts`, `DineFloor.tsx` | client filters "[02a v1.1.24 DN-76]" |
| DN-77 | QA17 NIT 32 | **One Needs-you row per table.** A paid seating whose food is late reads "Late n min" once, never also "Paid · n coming"; paid with the food on time keeps "Paid · n coming". | client `staff/tables/map/filters.ts` (`needsYou`) | client filters "[02a v1.1.24 DN-77]" |

## A restored unsent order never takes the waiter away — v1.1.23

⚠️ Changed by v1.1.23 (lead ruling 2026-12-08 on the lane-05/net-flake report, golden service 12 / 13; lane `lane-05/net-flake`). On v1.1.22. **No new command, no new event, no new error code, no migration, no hub change** (client only). 02b v1.0.48 DN-B53 (a kept in-flight send is sent only by a tap: "1 order not sent · Send / Discard") is unchanged.

| Row | Source | Rule | Where | Tests |
|---|---|---|---|---|
| DN-74 | golden service 12 / 13 flake (lane-05/net-flake report: after a reload the sign-in landing and the restored order screen raced — the landing's move to the floor hit the order screen's leave guard, or the order screen opened over the floor the waiter was already using) | **After sign-in the tablet opens a restored unsent order by itself ONLY if the person has not acted yet.** A restored unsent order = this device's and this person's kept free-table cart with a Send in flight (02b §3.12 DN-2 `inflight`, DN-B53). When the sign-in's landing is due (the session read answered): (a) **no tap, no key and no navigation since the sign-in finished** (the PIN accepted) → the tablet opens that order's screen, as today (its "1 order not sent · Send / Discard" bar, DN-B53), never the landing tab; (b) **the person has already acted** → the tablet never moves them: it stays where they are, the floor shows a notice **"<table>'s order isn't sent · Open"** (ur: **"<table> کا آرڈر نہیں بھیجا گیا · کھولیں"**), and that table's tile carries **"1 order not sent"** (02b `dn.send.unsent_back`). **Open** goes to that order's screen. The cart is never lost (it stays kept until Send or Discard). The leave guard ("<table>'s order isn't sent · Keep it / Throw it away / Stay here", 02a v1.1.14 DN-G2) is unchanged: it shows when the person leaves the order screen themselves. With no restored unsent order the landing is as before. | client `staff/StaffApp.tsx` (the landing), `staff/orders/kept-unsent.ts` (the rule), `tables/map/DineFloor.tsx` (the notice), `tables/map/FloorTile.tsx` (the tile line) | client `orders/kept-unsent.test.ts`, `StaffApp.kept-unsent.test.tsx` (no action → opens; a tap or a navigation first → stays), `tables/map/kept-notice.test.tsx` (en + ur), `FloorTile.test.tsx` "[02a v1.1.23 DN-74]"; e2e golden service 12 (no action: the order screen opens) and 12b (the floor tapped first: stays, notice, Open) |


## QA round 16 fixes — v1.1.22

⚠️ Changed by v1.1.22 (lead rulings, `docs/reviews/00-qa16.md` "Lead rulings (binding)", DINE rows; owner ruling QA16-2 9 Dec; lane `lane-05/dine-qa16-fix`). On v1.1.21. With 02b v1.0.51 (v1.0.50 is the 08c lane's), 03b v1.0.31, 03c v1.0.28 (03a v1.2.19 unchanged). **No new command, no new event, no new error code, no migration.** Client only (the hub fields are 03b KQ16-2 and 03c PQ16-1).

| Row | QA16 | Rule | Where | Tests |
|---|---|---|---|---|
| DN-69 | QA16-2, QA16-4 (MAJOR; owner ruling 9 Dec) | **Counter items alone never make a tile Ready.** ⚠️ Changed by v1.1.22 (v1.1.20 DN-57, v1.1.21 DN-64): a tile whose only ready items are the counter's (`counter_ready_units`) is never green, never "Ready · n" and never counted under the **Food ready** legend chip (`legendKey` READY = `ready_units` / `ready_lines` only). Paid and **Bill asked** lead before it: after Ask for bill the tile reads **"Bill asked"**, as Needs-you and the desk (QA16-4). Otherwise the face's word is **"Counter ready"** (on a promise face: the food time stays; on an ORDERED / FOOD_ON_TABLE / SEATED tile with no promise: the open face, its minutes). | client `map/FloorTile.tsx` (`tileFace`), `map/filters.ts` (`legendKey`) | client FloorTile / filters "[02a v1.1.22 DN-69]"; golden service 22 |
| DN-70 | QA16-2 (MAJOR; owner ruling 9 Dec) | **The sheet says "n of m ready" for a part.** Serving part of an order stays (each ready dish on its own). The sheet's ready box (PromiseBox `ready`) carries `of` = its ready dishes + the unserved, not-done food of the fired, not-held rounds when that is more: **"1 of 2 ready"** · "Take these now. The rest is still cooking." Only the ready dishes are servable. | client `sheet/u3-model.ts` (`promiseBox`), `sheet/U3Parts.tsx` | client u3-model "[02a v1.1.22 DN-70]"; golden service 20 | ⚠️ Changed by v1.1.31 (DN-96, QA23-1 with QA16-2): the done Karahi is served through its own "Served (I took it)" in "Ready at the Pass", never through Serve / Served all (bulk = handed over only).
| DN-71 | QA16-14 (MINOR) | **"<name> ordering" only while that waiter is on the order screen.** "Seat now, order later" (`OpenTable { party_size }`) releases the lock OpenTable took (`ReleaseTableLock`, fire and forget) at once. A release the tablet could not send (offline) is owed: sent once at the next live catch-up, dropped if the same table / seating is locked again on this page first. | client `sheet/SeatSheet.tsx`, `lock/useTableLock.ts` | client TableSheet / useTableLock "[02a v1.1.22 DN-71]" |
| DN-72 | QA16-13 (MINOR) | **The Bill asked chip = the list; Everyone shows everyone.** A taker's Needs-you list on **Everyone** holds every seating's rows (numbers, Bill asked, paid / to clean; another's row names its holder), **Mine** only theirs. The legend's Bill asked chip counts the Bill asked rows of the list beside it (Mine or Everyone; a waiter keeps the floor's count). | client `map/filters.ts` (`needsYou { everyone }`), `map/DineFloor.tsx` | client filters / TableMap "[02a v1.1.22 DN-72]" |
| DN-73 | QA16-25 (MINOR) | **An offline sheet is never a bare "Free".** Offline, every table sheet header carries the **"as of <time>"** chip (v1.1.16 DN-29) — a FREE table's too, not only a seating's. | client `sheet/TableSheet.tsx` | client TableSheet "[02a v1.1.22 DN-73]" |

## QA round 15 fixes — v1.1.21

⚠️ Changed by v1.1.21 (lead rulings 2026-12-08, `docs/reviews/00-qa15.md` "Lead rulings (binding)", DINE rows; lane `lane-05/dine-qa15-fix`). On v1.1.20. With 02b v1.0.49, 03b v1.0.30, 03c v1.0.27 (03a v1.2.19 unchanged). **No new command, no new event, no new error code, no migration, no new hub field.** Client only, plus the 03c catch-up (PQ15-1).

| Row | QA15 | Rule | Where | Tests |
|---|---|---|---|---|
| DN-63 | QA15-2 (MAJOR) | **An offline tablet never shows an occupied table as "Free · Take order".** The table sheet reads the page's one map (the floor's shared map store, `pageMapStore`; it never creates one) and follows its newer maps; before, the sheet took the live catch-up's `tables` part on open, which an offline page could hold from before the table was seated. Offline, the sheet shows the last known state with its "as of hh:mm" (§8 Offline), the actions the offline banner promises, and **no Take order / seat sheet** on an occupied table. | client `tables/sheet/TableSheet.tsx` (`useSheetMap`), `tables/map/map-store.ts` (`pageMapStore`) | golden service 17 "[02a v1.1.21 DN-63]" |
| DN-64 | QA15-11 (MINOR) | **The counter's ready is never called "Drinks".** ⚠️ Changed by v1.1.21: v1.1.20 DN-57's words "Drinks ready" / "Drinks ready at the counter" now read **"Counter ready"** / **"Ready at the counter"** — the counter's Ready-at-once items include a Raita or a Kheer, and the menu has no drink flag (only owner-named categories). The numbers (`counter_ready_units`) are unchanged. | client i18n `dn.st.drinks_ready`, `dn.prom.drinks_k` (en, ur) | client FloorTile "[02a v1.1.21 DN-64]"; golden service 11 |
| DN-65 | QA15-18 (MINOR) | **Ask for bill reaches the desk on the socket.** Verified, no change: the desk row leaves "quiet" within 2 s of the request-bill answer (the `BillRequested` push, not a poll). The seconds QA saw are the tablet's 5 s Undo hold before the request is sent (DN-19c, owner D7 Option 1), which stays. | — | golden service 19 "[02a v1.1.21 DN-65]" |
| DN-66 | QA15 NIT | **Guests over a table's seats warn on the order screen too.** The dine bar's sub reads "⚠ 11 guests · 10 seats" (the seat sheet's own warning, `dn.seat.big_none`) when the party is larger than the table's seats; never a block. | client `order-screen/OrderScreen.tsx` | client dine-u2 "[02a v1.1.21 DN-66]" |
| DN-67 | QA15 NIT | **A paid tile says "Paid".** When Late, Food ready or Counter ready leads a paid tile's face (THE paid-state rule DN-47: `paidState` not null and not refunded), the tile carries a **"Paid"** chip (and in its spoken label); a plain paid face keeps its one word. | client `map/FloorTile.tsx` (`tileFace` → `paid`) | client FloorTile "[02a v1.1.21 DN-67]" |
| DN-68 | QA15 NIT | **The clock never goes backwards — not changed here; escalated.** The page clock is re-read from the hub on every reconnect (05 v1.0.62 QA9-5), so a reading a moment behind can turn the header back a minute. A guard on the page clock (or on the shown time) changed the desk's reconnect behaviour (e2e 05-desk-qa6-screens QA6-33 failed 5 / 5 with it); the counter is DESK's, so the rule is left for DESK (05) to own. | — | — |

## QA round 14 fixes — v1.1.20

⚠️ Changed by v1.1.20 (lead rulings 2026-12-08, `docs/reviews/00-qa14.md` "Lead rulings (binding)", DINE rows; lane `lane-05/dine-qa14-fix`). On v1.1.19. With 02b v1.0.48, 03b v1.0.29, 03c v1.0.26 (03a v1.2.19 unchanged). **No new command, no new error code, no migration.** Two additive `MapTile` fields (`counter_ready_units`, `refunded?`, R29); 03b's additive `ItemServed.reason` / `alert_id` (03b KQ14-1). Hostile review `docs/reviews/02-dine-qa14-fix-hostile.md`.

| Row | QA14 | Rule | Where | Tests |
|---|---|---|---|---|
| DN-57 | QA14-13 (MAJOR) | **"Food ready" is the kitchen's food only.** ⚠️ Changed by v1.1.20: v1.1.19 DN-52 added the seating's done, unserved counter lines (`counterReady`) to `ready_lines` / `ready_units`; now §6.17 keeps `ready_lines` / `ready_units` = the Pass Ready marks only (03b DN-K) and gives the counter's apart as **`counter_ready_units: number`** (0 on a free tile; engine memory + the config holder, 0 statements, as before). The tile's face (`tileFace`): Late → **Food ready · n** (kitchen) → **Drinks ready · n** (counter only) → the rest; the legend counts either under Ready; the sheet's ready box reads "Drinks ready at the counter" when only the counter's is ready. **The Join sheet and the tile read one state**: the Join picker's word is the tile's own face word (`tileFace`), never the raw hub state. | §6.17 `tableMapBody`; client `FloorTile.tileFace`, `filters.legendKey`, `dialogs/JoinPick`, `sheet/u3-model.promiseBox` | hub tile-numbers "[02a v1.1.13 DN-52]" (now `counter_ready_units`), queries #76; client FloorTile, move-join-split "[02a v1.1.20 DN-57]", u3-model; golden service 11 |
| DN-58 | QA14-14 (MAJOR) | **A bill returned in full reads "Refunded".** 05's tile marks (registerTileMarks, 05 T-4 pattern) gain a second reader `refundedTileMarks` (billing): a seating with no open bill whose every non-absorbed bill is closed, has a return, and has every unit of every live sale invoice returned (units, not money: two partial credits round on their own and can leave Rs 1 of net on a bill with nothing left; the same test as 03b v1.0.29 KQ14-1's close) → `refunded: true` (1 statement for all seatings). `MapTile.refunded?: true` on a `NEEDS_CLEANING` tile only. Its unserved food was closed by the return (03b v1.0.29 KQ14-1), so THE paid-state rule (DN-47) reads `{ kind: 'paid', refunded: true }` → the word **"Refunded"** on the floor tile, the map tile and the sheet header — never "Paid · 1 coming". Mark clean as for "Paid". | §6.17; hub `billing/refunded-tile-marks.ts`, `tables/tile-marks.ts`; client `paid-state.ts` (`paidWordKey`) | hub `billing/qa14-refund-cancel.int` ; client paid-state "[02a v1.1.20 DN-58]"; golden service 14 |
| DN-59 | QA14-20 (MINOR) | **A paid or refunded sheet never reads "Open N min".** The sheet header shows the minutes open only while the bill is open (`paidState(tile) === null`). | §8 Table sheet header | golden service 14 |
| DN-60 | QA14-22 (MINOR) | **The "Bill asked" chip = the Needs-you list.** One predicate `billAsked(tile)` (not FREE, not NEEDS_CLEANING, `BILL_REQUESTED` or `bill_requested_at` set) is read by the tile's face, the legend and Needs you's Bill asked rows. The Bill asked chip counts **every asked seating once** (a joined table once, as Needs you, 02b QA7-23) — also one whose face reads Late or Ready first (that tile counts under both chips); the chip's filter keeps those tiles. ⚠️ Changed by v1.1.20: v1.1.17 DN-42's "the chips add up to the tiles" now holds for every chip but Bill asked (the face chips count each tile once; Bill asked counts the asked seatings). | client `map/filters.ts` (`billAsked`, `stateCounts`, `needsYou`, `floorSections`) | client filters "[02a v1.1.20 DN-60]" |
| DN-61 | QA14 NIT | **"Asked again?" only after a real second ask.** The bill part's note "Asked again? Nothing to send — the counter already has it." shows only after a tap on Ask for bill while the bill is already asked (with its toast), never on opening the sheet of an asked bill. | §8 Bill part | client U3Sheet "[#109 D1-40; 02a v1.1.20 DN-61]" |
| DN-62 | QA14-26 (MINOR) | **"<name> ordering" clears when that waiter leaves.** The order screen of a FREE table took the lock with its first Send (DN-G2 `open_table`: `TableOpened` + `TableLocked`) but held no lock hook, so leaving never released it (the tile kept "<name> ordering" until the lock's TTL). From the Send's answer the screen's lock hook holds the new seating, so leaving the screen releases it (`ReleaseTableLock`, 02a §8 Banners) as for a seated table. | client `OrderScreen` (02b v1.0.48 DN-B54) | client dine-u2 "[02b v1.0.48 DN-B54]" |


## QA round 13 fixes — v1.1.19

⚠️ Changed by v1.1.19 (owner + lead rulings 2026-12-08, `docs/reviews/00-qa13.md` "Lead rulings (binding)", DINE rows; lane `lane-05/dine-qa13-fix`). On v1.1.18. With 02b v1.0.47, 03b v1.0.28 (03a v1.2.19, 03c v1.0.25 unchanged). **No new command, no new event, no new error code, no migration.** Hostile review `docs/reviews/02-dine-qa13-fix-hostile.md`.

| Row | QA13 | Rule | Where | Tests |
|---|---|---|---|---|
| DN-52 | QA13-1 (MAJOR) | **A "Ready at once" dish reads ready on the tile, as on the sheet (one state).** A dine-in line of an `is_counter` station is done at its fire (03a LN-5) and never waits on the Pass (03b v1.0.28 KQ13-1). §6.17: the tile's `ready_lines` / `ready_units` add the seating's done, unserved counter lines of its not-held rounds (`counterReady`, engine memory + the config holder, 0 statements) to the Pass Ready marks, so the tile reads **"Food ready"** exactly when the sheet's Serve offers them — never "Cooking". The map re-reads once on a counter line's done frame (`ItemDone { source: 'inferred' }`); Q-35 still holds for a cook's tap. | §6.17 `tableMapBody`; client `map-store` | hub "[02a v1.1.19 DN-52; 03b v1.0.28 KQ13-1, QA13-1]"; client map-store "[02a v1.1.19 DN-52, QA13-1]"; golden service 11 |
| DN-53 | QA13-14 (MINOR) | **One warning on Clean with food still coming.** When the tile says food is still coming (paidState "coming") and the device is online, the Clean dialog sends the plain `CleanTable` at once (no `unserved_ok`) and shows "Checking…" while it waits; the hub's `409 TABLE_HAS_UNSERVED` draws CleanWarn ("1 dish not served yet. Clean anyway?") — the only warning. Never a generic "Mark T1 clean? The table becomes free" first. Still drawn only from the refusal (DN-27); offline, the plain confirm as before. | §8 Clean | client call-bill-clean "[02a v1.1.19 DN-53, QA13-14]", U3Sheet DN-48 test |
| DN-54 | QA13-15 (MINOR) | **The waiter's own Clean ends the sheet.** After this device's Mark clean / Clean anyway is sent (or queued), the sheet closes back to the map: no "This table changed — refreshed" toast (T18 is for someone else's change) and no Seat sheet for the table just freed. | §8 Table sheet | client call-bill-clean "[02a v1.1.19 DN-54, QA13-15]" |
| DN-55 | QA13-22 (MINOR) | **The first Ask for bill is never "Asked again".** The bill part's "Asked again? Nothing to send — the counter already has it." note shows only for an ask made before (the hub's or another device's), never for this part's own held ask; a second tap on a slow link (before or after the re-render) sends nothing and keeps the "Bill asked for T4 · Undo" toast; after Undo a tap asks again. | §8 Bill part | client U3Sheet "[02a v1.1.19 DN-55, QA13-22]" |
| DN-56 | QA13-8 (MAJOR) | **"Add" always opens the menu.** A table-sheet command waits for the hub at most `SEND_ANSWER_MS` (8 s, 02b DN-B51) and then reads as no answer — a stalled link never holds the sheet's one in-flight slot (the cause of a dead Add with no message). Add on my own seated table whose `OpenTable` gets no answer opens the order screen as offline (DN-29: no lock; its Send queues). Any other no-answer: the usual "Needs the hub". | §8 Table sheet | client U3Sheet "[02a v1.1.19 DN-56, QA13-8]"; golden service 13 |

## QA round 12 — the bill and the table are separate — v1.1.18

⚠️ Changed by v1.1.18 (owner + lead final design 2026-12-07, `docs/reviews/00-qa12.md` lead rulings QA12-1, QA12-4, QA12-6, binding; lane `lane-05/dine-qa12-fix`). On v1.1.17. With 02b v1.0.46, 03a v1.2.19, 03b v1.0.27, 03c v1.0.25. **Principle: the BILL and the TABLE are separate; paying closes the bill, never the table.** The hub's seating fold is unchanged: `BillClosed` still makes the seating `NEEDS_CLEANING` (= "the bill is closed, the table is still occupied"); a new round still re-opens it (05 T-3 S-9 (b)); only `CleanTable` frees the table. **No migration, no new command, no new event, no new error code.** One additive command field (`CleanTable.unserved_ok`, R29). Hostile review `docs/reviews/02-dine-qa12-fix-hostile.md`.

| Row | QA12 | Ruling | Change | Where | Tests |
|---|---|---|---|---|---|
| DN-47 | QA12-1 (1)(2) | **ONE paid-state rule.** ⚠️ Changed by v1.1.33 (DN-100, QA25T-7): the word for a paid table with nothing coming is "To clean" (was "Paid") everywhere. A `NEEDS_CLEANING` seating is **"Paid · N coming"** while the hub's `food_pending` is true (`unserved_count` > 0: fired food not yet served; after Paid every line is fired, 05 S6) and **"Paid"** otherwise (everything served, or nothing fired). | client `paidState(tile)` (`features/staff/tables/paid-state.ts`, the one place): `{ kind: 'coming', n: unserved_count }` / `{ kind: 'paid' }` / `null` (not paid). Read by: the floor tile (state word "Paid · {n} coming" / "Paid"; Late and Ready still win the face, DN-G3), the old map tile, the sheet header, the sheet layout (DN-48), Needs you on the tablet, the waiter phone and the kiosk Floor ("Paid · {n} coming" / "To clean"), and the legend / counter counts (`legendKey`): **"Paid · N coming" counts under Cooking, never under To clean**; "Paid" counts under To clean. The hub is unchanged (`food_pending` = `NEEDS_CLEANING` ∧ `unserved_count` > 0, v1.1.13 TQ1-3). No auto-close: a "Paid" table stays until Mark clean (guests may still be eating). | §3.1, §8 | client paid-state, tile face, legend counts, needs rows |
| DN-48 | QA12-1 (1)(3), DN-46 | **The paid sheet is the U3 sheet, not a second layout.** One sheet frame before and after payment, so nothing jumps under a tap at Paid (DN-46's cause). On a paid seating the four slots read **Start a new bill · Serve · Bill "Paid" · Clean**: **Start a new bill** (take-order, holder or take-order-anywhere as Add) opens the order screen for the seating with no `OpenTable` (OpenTable refuses `TABLE_NEEDS_CLEANING`, unchanged); its first Send is a live `SubmitOrder` that passes a `NEEDS_CLEANING` seating (05 T-3 S-9 (b), unchanged) with **no** `bill_order_id` (02b S6b-5: the paid bill is not the screen's open bill), so it is a **new bill**; the paid bill stays paid; the new bill is never born "Bill asked" (DN-31: `BillClosed` cleared the ask). **Serve** works on every ready food line of the seating, the paid bill's included (02b `MarkServed` has no seating-state check). **Bill** is greyed "Paid". **Clean** = Mark clean (DN-49). On **"Paid"** Mark clean is also the main button at the top (today's behaviour); on **"Paid · N coming"** it is only the Clean slot. The round lines show (OrdersPart, the paid bill's rounds: 02b QA7-7 `currentBillOrders`). The promise box shows the Late line (DN-51). **DN-46 kept:** a live `BillClosed` naming the shown seating still turns its tiles `NEEDS_CLEANING` in the sheet's map at that frame and the map takes the frame's seq as its `as_of_seq` (no older read brings the unpaid layout back); the patched tile also sets `food_pending` = `unserved_count` > 0, so it is already the paid layout of the right kind; the 5 s guard now holds the **paid** sheet (its Clean slot node stays mounted while stale reads answer). | §8 | U3Sheet "[02a v1.1.18 DN-48]", golden service (a)(b) |
| DN-49 | QA12-1 (4) | **Mark clean with food not served: warn, then keep the food.** `CleanTable { table_id, seating_id, unserved_ok?: true }`. A `NEEDS_CLEANING` seating with unserved food lines (TQ1-1's read, unchanged: live order, live units, `served_at IS NULL`, not zone-served, not a deal header, `is_food = 1`) and no `unserved_ok` → `409 TABLE_HAS_UNSERVED { count, lines }` **for every caller** (the `force-release-table-lock` skip of v1.1.13 TQ1-1 is removed). With `unserved_ok: true` → `TableCleaned { reason: 'cleaned' }` as usual; **the unserved lines are not closed** (v1.1.13 TQ1-1's `ItemServed { source: 'estimated' }` at clean is removed): they stay in the kitchen and on the Pass, labelled **"T1 · table cleared: pack or hand over"** (03b v1.0.27 KQ12-1), and are handed over / served from the Pass as any line. The table becomes FREE. A line not yet fired on a closed seating still never fires (03a EQ1-6, unchanged; after Paid none is left: 05 S6). Client CleanWarn (frame CleanWarn, text changed): "Clean {c}?" · red box **"{n} dishes not served yet. Clean anyway?"** with the refusal's lines · "They stay on the Pass as {c} · table cleared: pack or hand over." · **Cancel** · **Clean anyway** (sends `CleanTable` again with `unserved_ok: true`; one tap in flight). Was: "Ask a manager to clean" with OK only. `unserved_ok` on a SEATED seating is ignored (no unserved line can exist). A queued clean replays with the same payload. Statements unchanged (1 + 1 unserved read + 2 byDedupeKey + closeMany's bound). | §3.13, §6.13, §8 | bill-clean "[02a v1.1.18 DN-49]", Clean dialog, golden service (c) |
| DN-50 | QA12-6 | **Payment firing held lines is by design (05 S6) but never silent.** A round that was held and is now billed (the hub's `held_paid` ≠ null, 02b v1.0.46 DN-B49: Paid fired it — a held round sent by hand has `held = 0`, 02b HeldOrderSent) shows its chip **"Sent"** in place of "Held" (02b v1.0.46 DN-B49), and the sheet shows one line **"Held naan sent: bill paid"** (a naan-after-karahi round, `held_paid = 'after_karahi'`) or **"Held items sent: bill paid"** (any other held round). | client `paidSentHeld(orders)` (02b's one place) → the sheet's line | §8 | U3Sheet "[02a v1.1.18 DN-50]" |
| DN-51 | QA12-4 | **Same Late minutes on the paid sheet.** The sheet's promise box (Late → Ready → …) reads its Late and Ready over **every live round of the seating** (the paid bill's included, also after "Start a new bill"), as the hub's `late_promise_ms` does (every order of the seating with a line in flight, DN-35); the Bill-asked and Food-together parts stay on the current bill. Same function (`@pos/domain` `waiterLate`) for tile, sheet and phone; the equal-minutes tests are extended to the paid state. | client `promiseBox` / `readyServe` | §8 | u3-model "[02a v1.1.18 DN-51]", tile-late-equals-alert "[02a v1.1.18 DN-51]" |

DN-46 root cause, recorded for the QA12 report: the sheet chose its layout from `state !== 'NEEDS_CLEANING'` and the sheet model gave a `NEEDS_CLEANING` tile Mark clean only (v1.1.14 "final" rule); v1.1.17 DN-46 made that switch happen at the `BillClosed` frame, so every paid table — food pending or not — lost Serve, its rounds and Add at once. The tile and Needs you already read `food_pending`; the sheet and the legend counts did not.


## Dine-in QA round 2 fixes — v1.1.17

⚠️ Changed by v1.1.17 (owner + desk lead rulings 2026-12-06, `docs/reviews/02-dinein-qa2.md` §8, binding; lane `lane-05/dine-qa2-fix`). On v1.1.16. With 02b v1.0.45, 03a v1.2.18, 03b v1.0.26, 03c v1.0.24. **No new command, no new error code, no migration.** Additive `table-map` tile fields only (R29): `late_promise_ms`, `held_only`, `naan_held_orders`, `ready_units`; `next_promise_ms` changes meaning (the latest, not the earliest, open round promise: DN-34). Statement 3 of §6.17 reads each held order's `OrderHeld.after` inside the same statement (a correlated read over `events_stream`; still 3 statements, review H-22). Review findings resolved in this version (see the rows). Hostile review `docs/reviews/02-dinein-qa2-fix-hostile.md`.

| Row | QA2 | Ruling | Change | Where | Tests |
|---|---|---|---|---|---|
| DN-31 | D2-2, D2-17, D2-0b, D2-12 | **The bill ask lives on the BILL, not the seating.** Paid clears it. A new bill ("Start a new bill") is never born asked. DN-5 stays: on an UNPAID bill the ask survives a new round and a merge. A paid / to-clean table never shows "Bill asked"; the counter's Waiting to pay never lists a bill nobody asked for. "Start a new bill" still sends at once. | hub §3.1 fold: **`BillClosed` and `BillClosedEmpty` (with a seating) set `bill_requested_at = NULL`** with `bill_closed = 1`; a **`BillRequested` on a seating with `bill_closed = 1` folds nothing** (defensive: `RequestBill` already refuses a closed bill; review H-19). Asks folded before this version stay as they were (no rewrite of history; QA re-seeds). A tablet's lost ask (U3 `pending-ask`) is dropped once the tile reads `NEEDS_CLEANING` (review H-18). `OrderPlaced` / `OrderLinesAdded` / `TablesMerged` keep the ask of an unpaid bill (DN-5 / DN-5b unchanged). Replay folds the same (pure on the events). Client: the tile's Bill face only for `BILL_REQUESTED` (never `NEEDS_CLEANING`). 05's Waiting to pay reads `seatings.bill_requested_at` (05 unchanged). | §3.1, §3.13, §8 | hub projection "paid clears the ask; a new bill is not asked; unpaid ask kept after a round and a merge"; client tile; golden service (both cases) |
| DN-32 | D2-8, D2-7 | **All served except a held round → tile "Eating · Held".** "after karahi" / "Naan waiting" only for a naan-after-karahi round (02b v1.0.45 DN-B38); any other held round says "Held". | `table-map` tile + **`held_only: boolean`** (an open `ORDERED` / `FOOD_ON_TABLE` seating, `held_orders > 0`, at least one live not-held food order and every one of them served — review H-10) and **`naan_held_orders`** (held rounds marked after karahi, 02b DN-B38). Client: `held_only` → word Eating + flag "Held" (sheet header Eating too); the amber flag reads "Naan waiting" only when `naan_held_orders > 0`, else "Held"; Needs you "Naan waiting for you" (the send-naan nudge) only for naan rounds; a plain held round has no Needs-you row. Held rounds sent before v1.0.45 carry no marker and read "Held" (review H-22). The seating state fold is unchanged. | §6.17, §8 | hub tile-map; client tileFace |
| DN-33 | D2-15 | During the 5 s hold the sheet says **"Asking… · Undo"**, never "the counter has it". | client: the held ask is its own box kind (`asking`) with an Undo button; the Bill slot reads "Asking…"; "Bill asked {t} · the counter has it" only once `bill_requested_at` is set. | §8 | client u3-model |
| DN-34 | D2-9 | **One promise time everywhere.** | tile `next_promise_ms` = **`foodTogetherAt`** (`@pos/domain`, 02b v1.0.45 DN-B39): the latest stored round promise over the live, not held, not billed rounds with unserved food; the sheet's "Food together at" calls the same function on `seating-orders`. | §6.17 | hub tile = sheet |
| DN-35 | D2-1, D2-13, D2-14 | **Late = NOW > P** (03a v1.2.18 LN-1–LN-6). | tile + **`late_promise_ms`** (smallest `P` among the seating's orders with an in-flight line, 03a LN-6), `late_min` = `waiterLate` at the read; the client recomputes minutes live from `late_promise_ms`. Needs you / kiosk Floor now read the same, and their "Food was due {t}" shows **`late_promise_ms`** (the promise that is late), never `next_promise_ms` (review H-8). | §6.17 | hub "tile = sheet = alert" |
| DN-36 | owner list | **The tile's Ready count counts dishes** (units, as the ready toast). CleanWarn counts units (already, v1.1.16). | tile + **`ready_units`** (03b v1.0.26 KQ2-5 reader); the client shows `ready_units` (falls back to `ready_lines` from an older hub). | §6.17 | hub tile-marks |
| DN-37 | D2-22 | Merged party guests = **the sum**. | §3.11 fold: an absorbing merge sets `S.party_size` = the sum of the non-null party sizes of S and S2 (null when both null). A split keeps the party on S and the new seating has none (unchanged §3.12; review H-17 — the waiter sets it in the Seat sheet; a split guest-count prompt is not in this lane). | §3.11 | hub projection |
| DN-38 | D2-23 | **Join lists FREE same-floor tables**, and the parties **you** hold on that floor, labelled "your table". Another waiter's party is not listed (a `force-release-table-lock` holder still sees them, greyed "{name}'s table"). | client JoinPick | §8 | client |
| DN-39 | D2-24 | **Split targets are same floor only**, like Join / Move (Move picker: same floor only too). | client Split / MovePick: the primary table's floor only. The hub does not refuse a cross-floor split or move (review H-27: a hub refusal would be a new error code; recorded as an open question for the desk lead, not built). **⚠️ OPEN (lead 2026-12-07): hub must refuse too, after the dry run.** Not now. | §8 | client |
| DN-40 | D2-29 | **More's sub-line shows only what this user can do.** | client: the sub-line lists the More rows that are offered and enabled for this user (e.g. "call a helper"), never the fixed "move · join · give". | §8 | client |
| DN-41 | D2-31 | **Mine = my tables + free tables on my floors only**; the header counts my tables (held by me); **Seat a table offers only my floors.** "My floors" = floors with a table I hold or am assigned; none → every floor (a waiter with no zone). | client filters / SeatPicker / header | §8 | client filters |
| DN-42 | D2-36 | The floor legend includes **Late** and **Ready**; each tile is counted once, by its face (late, ready, then its state word). | client FloorLegend | §8 | client |
| DN-43 | D2-21, D2-27 | No clipped table names, numbers or Urdu labels: tile names wrap to two lines; the number label wraps; the Seat button keeps its height (class no longer shared with the Seat sheet); Urdu header alert line wraps. Floor names stay data (not translated). | CSS | §8 | build shots |
| DN-44 | owner list | `dn.t.not_sent` Urdu = `'{n} نہیں گئے'`. | ur.ts | §8 | — |
| DN-46 | lead 2026-12-07 (golden service 1 flake, markClean) | **A paid table's sheet turns To clean at once and stays put.** Cause: an open sheet kept the pre-payment U3 layout (More, slots) until its own map re-read answered after `BillClosed` (250 ms debounce + a read); the read then swapped the whole U3 foot for the To-clean sheet under a tap. Now a live `BillClosed` (or `BillClosedEmpty` with a seating) naming the shown seating turns its tiles `NEEDS_CLEANING` in the sheet's map at once, and the sheet's map takes that event's seq as its `as_of_seq`, so an older read can never bring the U3 sheet back. The To-clean sheet then never re-mounts while reads answer (5 s guard). | TableSheet `useSheetMap` | §8 | U3Sheet.test "[02a v1.1.17 DN-46]" |
| DN-45 | D2-34, D2-35, D2-37, D2-44, D2-6, D2-38 | Not changed here (review H-26): D2-34 ("dishes" counts drinks) is the same unit count as the ready toast (owner list: units) — kept; D2-35 is the QA kit's naming; D2-37 / D2-44 are seed checks reported in the lane report; D2-6 by design (05 v1.0.63); D2-38 post-pilot. | — | — | — |


## Desk lead U4 brief — the table sheet's More, the offline sheet, hand-over safety — v1.1.16

⚠️ Changed by v1.1.16 (desk lead 2026-12-05 U4 brief; lane `lane-05/dine-u4-more`). On v1.1.15. With 02b v1.0.44. Frames `docs/design/handoff/02a-dine/` SheetMore, MovePick, JoinPick, GiveTable, CleanWarn, SheetOffline (800×1280, 1280×800, Urdu RTL). **No new command, no new event, no new error code, no migration.** The hub already owns every rule below (desk lead: "the screens show the hub's answer and never re-implement it"); v1.1.16 adds client text and builds two hub rows written earlier and not built (`MERGE_OTHER_FLOOR`, v1.1.14 DN-16; the split-back target list, v1.1.13 TQ1-6 client half). Hostile review: `docs/reviews/02a-v1.1.16-u4-hostile.md`.

| Row | Ruling | Change | Where | Tests |
|---|---|---|---|---|
| DN-23 | **More is its own sheet** (frame SheetMore; CHANGES DN-18) | client text: the More slot opens a sheet in place of the table sheet ("More for G5", the seating's line), rows in one fixed order, an off row greyed with its reason | §8 | #124 – #126 |
| DN-24 | **Move picker** (frame MovePick) | client text: free tables grouped by floor, seats shown, a table with fewer seats than the party marked "too small" (a hint, still pickable — review H-6); one primary "Move to F5"; reason chips dropped (the reason is optional, §6.9) | §8 | #127 |
| DN-25 | **Join picker, same floor only** (frame JoinPick; DN-G16) | client text: only the seating's own floor is listed, "Tables on other floors can't be joined"; hub: **v1.1.14 DN-16 built** (`MergeTables` → `409 MERGE_OTHER_FLOOR`, §3.11, §6.10) | §3.11, §6.10, §8 | #93 – #95, #128 |
| DN-26 | **Give the table to…** (frame GiveTable; DN-G12) | client text: one sheet for Hand over (the holder: `RequestTableHandover`) and Force move (a `force-release-table-lock` holder on another's table: `ForceMoveTable`); who is working, why chips (required for Force move, sent as `ForceMoveTable.reason`; for Hand over sent as `note`, not stored and not shown — review H-5); "An unsent cart on Bilal's tablet stays there as held — it is never lost"; on the losing tablet the open cart is written as a held device draft **at once** | §8 | #87, #129, #130 |
| DN-27 | **CleanWarn and TABLE_NOT_YOURS shown as the hub says them** (frame CleanWarn; D1-2, D1-8; DN-G11, DN-G13) | client text: `409 TABLE_HAS_UNSERVED` → the CleanWarn sheet from the refusal's `details` (count, names); `409 TABLE_NOT_YOURS` → a plain message naming the holder (or the locker) by the refusal's ids; nothing checked on the device first (v1.1.14's sheet pre-check "N items still in the kitchen" is replaced — review H-7) | §8 | #99, #131, #132 |
| DN-28 | **Cancel table on your own table only** (DN-G13 client half, v1.1.14) — built | none (v1.1.14 text stands); the More row reads "Cancel this table's order · your table only · a manager approves" | §8 | #99 |
| DN-29 | **The offline sheet pinned to its seating** (frame SheetOffline; DN-G14, D1-26) — v1.1.14 DN-14 built | client text: the "as of" time is the hub-clock estimate of the last moment the socket was known live (review H-12); the box names what waits on the tablet (Send, Serve, Bill, Clean) and what needs the hub (money, moves) | §8 | #89, #90, #133 |
| DN-30 | **Split back into a split-off table** (QA D1-4; v1.1.13 TQ1-6 client half) | client text: the Split target list adds the seatings 02b v1.0.44 `seating-orders.split_off` names (the hub's own TQ1-6 test), "split off · n orders" | §3.12, §8 | #134 |

**Open for the owner (not built differently):** the CleanWarn frame's primary button reads "Ask a manager to clean G7". There is no command that asks a manager to clean (D1-2 / ruling C-3: the manager cleans on their own device). v1.1.16 draws that sentence as the sheet's instruction and the button as **OK** (it closes the sheet, sends nothing). A real "ask a manager" request would be a new 01d kind — a spec change for the owner.


## Owner ruling 2026-12-05 (D7 Option 1) + desk lead U3 rows — v1.1.15

⚠️ Changed by v1.1.15 (owner 2026-12-05: D7 Option 1; desk lead 2026-12-05 U3 brief; lane `lane-05/dine-u3-sheet`). On v1.1.14. With 05 v1.0.64 (D2, D3), 01d v1.3.25 (DN-16) and 02b v1.0.43. **No new command, no new event, no new error code, no migration.** DN-5c and test 85c stand (no cancel-ask command). Hostile review: `docs/reviews/02a-v1.1.15-u3-hostile.md`.

| Row | Ruling | Change | Where | Tests |
|---|---|---|---|---|
| DN-19c | **Ask for bill is held on the tablet for 5 s** (owner 2026-12-05, D7 Option 1; replaces DN-19b's "sent at once" and its OPEN hub half) | client rule: one tap → toast "Bill asked for G5 · Undo" for 5 s; `RequestBill` goes out when the 5 s end, **at once** if the page is hidden, the sheet closes or the app navigates away; only Undo drops it; a failed or offline send goes through the normal queue. The desk sees the ask up to 5 s later. | §3.13, §8 | #101 – #103, #107 – #110 |
| DN-19d | **A lost hold is shown, never sent** (desk lead 2026-12-05, approving D7 Option 1 + DN-5 / DN-5b) | client rule: before the Undo toast shows, the pending ask `{ seating_id, table_id, table_code, asked_at }` is written to the tablet's IndexedDB (own database `pos-bill-ask`, store `pending`, durable write, as drafts); it is deleted when `RequestBill` is handed to the queue or Undo is tapped. A pending ask still there with no live hold (the tablet lost power or the app was killed inside the 5 s) → the table's sheet shows **"Bill not asked yet"** with **Ask now** (one `RequestBill`, at once); never sent by itself; dropped when its seating is closed or the seating already has an ask (`bill_requested_at`), on app start (the floor's first map) and when that table's sheet opens | §3.13 | #121 – #123 |
| DN-5d | The ask is kept after a new round and a merge (earliest) — **built** (v1.1.14 DN-5 / DN-5b were written, not built: `projection.ts` still nulled it on `OrderPlaced`, `OrderLinesAdded` and a merge bringing a live order). A reopen still clears it (05 T-3; D6 declined). | none (v1.1.14 text stands) | §3.1, §3.11 | #31, #83 – #86, #111 |
| DN-21 | **P-2 wording: the unserved count is food lines only** (owner 2026-12-04, GAPS DN-G24; the code is right: `queries.ts` LIVE_ORDER_COUNTS, `bill-clean.ts` UNSERVED_LINES) | text: an unserved line (TQ1-1), so `unserved_count`, `food_pending` and `TABLE_HAS_UNSERVED`, counts only lines with `is_food = 1`; a drink never makes "food pending" | TQ1-1, §3.1, §6.17, §8 | #112 |
| DN-22 | **The table sheet, U3** (frames SheetCooking, SheetReady, SheetLate, SheetNaan, SheetBill, SheetLocked, SheetApproval, QuickAdd; desk lead U3 brief) | client text: four fixed slots **Add · Serve · Bill · More**; one promise box with one number per state; Serve; Quick add; held round; Print check bill (05 v1.0.64 D3); locked and approval states | §8 | #113 – #120 |


## Owner rulings 2026-11-30 DINE + 2026-12-03 — v1.1.14

⚠️ Changed by v1.1.14 (owner 2026-11-30 DINE; owner 2026-12-03 rulings on the 02a-dine delta; lane `lane-05/dine-specs`). On v1.1.13. With 02b v1.0.42. Design hand-off `docs/design/handoff/02a-dine/`. One new error code (`MERGE_OTHER_FLOOR`); no new event; no migration.

| Row | Ruling | Change | Where | Tests |
|---|---|---|---|---|
| DN-2 | No ghost seating: the seating opens with the first Send (DN-G2) | 02b `SubmitOrder { open_table }` opens the seating through 02a's new `openSeatingForSubmit` (§4.2); online only; `OpenTable` stays for "Seat now" | §3.2, §4.2 | #69 – #75 |
| DN-3 | One number per tile (DN-G3) | `MapTile` gains `next_promise_ms`, `ready_lines`, `late_min`, `held_orders`; "Paid · food coming" tile from v1.1.13's fields | §6.17, §8 | #76 – #82 |
| DN-5 | The ask stays after a new round; asking never prints (DN-G5; rulings C-1, C-2; R7-4) | `bill_requested_at` kept on `OrderPlaced` / `OrderLinesAdded`; §6.12 print sentence struck; test 31 rewritten | §3.1, §3.13, §6.12, §10 #31 | #31, #83, #86 |
| DN-5b | A merge keeps the ask, earliest time (DN-G5, answer Q-1) | §3.11 last bullet rewritten | §3.11 | #84 |
| DN-5c | No cancel-ask in the pilot; the ask ends on Paid or every order cancelled (owner 2026-12-03) | §3.1 bullet | §3.1 | #85 – #85c |
| DN-12 | Unsent cart never lost on a hand-over (DN-G12; C-7) | client text | §8 | #87, #88 |
| DN-14 | Offline sheet pinned to its seating (DN-G14) | client text | §8 | #89 – #91 |
| DN-15 | Merged party = one tile (DN-G15) | client text | §8 | #92 |
| DN-16 | Join same floor only (DN-G16) | `MergeTables` → `409 MERGE_OTHER_FLOOR` | §3.11, §6.10, §9 | #93 – #95 |
| DN-17 | Floor name as heading (DN-G17) | client text | §8 | #96 |
| DN-18 | Kiosk "Floor now" (DN-G18) | client text; approvals info only | §8 | #97 |
| DN-13 | Cancel / Clean only for the holder — client half (DN-G13) | client text; hub half is v1.1.13 (D1-8) | §8 | #99 |
| DN-19 | Bill slot asks only; Print check bill (DN-G19, R7-4; desk lead D3: same `bill_ref` as the desk's Check bill) | client text | §8 | #100 |
| DN-20 | **Check bill printed chip only from a real print of the CURRENT seating** (desk QA8 R8-14) | §6.17 tile `check_printed_at` contract; client chip rule | §6.17, §8 | #104 – #106 |
| DN-19b | Ask for bill = one tap, sent at once, Undo within 5 s cancels it, nothing prints (desk lead 3 Dec D7; supersedes 02b QA7-20) | client text; **hub half OPEN** (conflicts with DN-5c, owner) | §3.13, §8 | #101 – #103 |

Tests: the hand-off's DN-T1 – DN-T39 are §10 tests 69 – 106 (DN-T17b / DN-T17c → 85b / 85c; DN-T33 dropped with the party label, owner Q-B1); each row keeps "(was DN-Tn)".

## Dine-in QA round 1 fixes — v1.1.13

⚠️ Changed by v1.1.13 (lead rulings, `docs/reviews/02-dinein-qa1.md` "Lead rulings (binding)", 2026-12-03; lane `lane-05/dinein-qa1`, with 03a v1.2.16, 03b v1.0.23, 03c v1.0.19). On v1.1.12. No 01d change, no new request kind, no migration.

| Row | Ruling | Change | Where | Tests |
|---|---|---|---|---|
| TQ1-1 | **D1-2.** "Paying a table does NOT free it. While any item is not served or handed over, the table is 'Paid · food coming'. 'Mark clean' with food pending says 'N items still in the kitchen' and needs a manager." | ⚠️ **Changed by v1.1.18 (DN-49, QA12-1 (4)):** the `force-release-table-lock` path below (the manager's clean closes the lines `ItemServed { source: 'estimated' }`) is **removed**: every caller gets the 409 and may send `CleanTable` again with `unserved_ok: true` ("Clean anyway"); the lines then stay unserved, on the Pass ("table cleared"). The unserved-line read and the 409 body are unchanged. **Unserved line** of a seating: a line of one of its live orders (`cancelled_at IS NULL`) with live units (`units − removed − voided > 0`), `served_at IS NULL`, not zone-served, not a deal header (its parts count). ⚠️ Changed by v1.1.15 (DN-21, P-2; owner 2026-12-04): **a food line only** (`order_lines.is_food = 1`); a drink or any non-food line is never unserved here, so it never holds a paid table as "food coming" nor blocks its clean. `CleanTable` on a `NEEDS_CLEANING` seating with unserved lines → **409 `TABLE_HAS_UNSERVED` `{ table_id, count, lines: [{ order_item_id, name, units }] }`** (`count` = Σ units, the screen's "N items still in the kitchen"), unless the **caller** holds `force-release-table-lock` (`allowed` grant, any scope, as §3.15). With the grant the clean goes ahead and the same transaction closes every unserved line with `ItemServed { order_item_ids, source: 'estimated' }` (one per order, the order stream), so nothing of a cleaned table fires, prints or runs late again (03a v1.2.16 EQ1-6). Statements: +1 (the unserved read). | §3.13, §6.13, §9 | test: paid T12 with 3 unserved units → 409 `TABLE_HAS_UNSERVED { count: 3 }`; manager → cleaned + ItemServed estimated; golden service 2 |
| TQ1-2 | **D1-8.** "'Clean anyway' on another waiter's seated, locked table needs a manager." | `CleanTable` on a `SEATED` seating (the `left_without_order` path) whose holder is not the caller, or that another staff member's lock holds, → **409 `TABLE_NOT_YOURS` `{ table_id, holder_staff_id, locked_by_staff_id }`**, unless the caller holds `force-release-table-lock` (`allowed`). The holder (or an unlocked table of one's own) cleans as before. | §6.13, §9 | test: Owais cleans Bilal's locked seated T3 → 409; manager → `left_without_order`; golden service 7 |
| TQ1-3 | **D1-2 (floor read model).** "FOR THE NEW FLOOR: on table-map tiles add `food_pending` and `unserved_count`." | §6.17 tiles gain **`unserved_count: number`** (Σ units of the seating's unserved lines, TQ1-1; `0` on a free tile) and **`food_pending: boolean`** (`state = 'NEEDS_CLEANING'` and `unserved_count > 0`: the seating is paid but not every item is served / handed over — the screen's "Paid · food coming"). Read in the builder's statement 3 (the live-order counts, grouped by seating): no extra statement, never per tile. No screen change in this lane. | §6.17 | test: paid T12 tile `food_pending: true, unserved_count: 3`; served → `false, 0`; golden service 1 / 2 |
| TQ1-4 | **D1-11.** "Add table_label to the payload of the module that raises each alert (02a CallWaiter / handover)." | `call_waiter` values gain **`table_label: string`** (the seating's tables as the map shows them, primary first, joined with " + ", e.g. `T7 + T1`; the table id when archived), and so does `table_handover`'s. Optional in the values schema (old rows parse). No 01d change: values are each kind's own (01d §3.5). | §6.14, §6.15 | test: CallWaiter values `table_label: 'T9'`; golden service 6 |
| TQ1-5 | **D1-41.** "Call waiter goes to the table's holder; if the holder is away, to ANY waiter on the floor (any team), then a manager. Never 'Nobody else is working' while someone is." | `CallWaiter` raises to `table_team` (direct) as before; when that step-0 set (caller left out, D-3) is empty it raises instead to `permission: take-order` (every present `take-order` holder of the branch, any team; **present** = the step reaches them on a route), and when nobody is reached, to `managers` (same rule). One raise is kept; the earlier drafts are dropped (raise writes nothing, 01d §4.2) and the dropped raise's key leaves the transaction's map (01d §4.2 `kind \0 dedupe_key`). Nobody reached by any → the table-team raise as before (`recipients: 0`). `recipients: 0` ("Nobody else is working") only when all three are empty. | §3.13, §6.14 | test: Owais calls on his own T11 with Bilal present → Bilal; nobody but a manager → the manager |
| TQ1-6 | **D1-4 (owner 2026-12-03: a blocker, this lane).** "A table stays a valid split target until it has no rounds left to move back." | `SplitSeating` with `order_ids` non-empty may name as `to_table_id` the **primary table of an open seating `S2` split off from `S`** (a `SeatingSplit { from_seating_id: S, new_seating_id: S2 }` on one of `S`'s table streams; one read by `events_stream`, only in this case), with the same holder as `S` and not `NEEDS_CLEANING`: the orders move into `S2` (no new seating). `SeatingSplit.new_seating_id` = `S2` (the receiving seating; the event shape is unchanged); the fold inserts no seating when `S2` exists, keeps `S2`'s tables, clears `S2`'s `bill_requested_at` (a live order arrives, as §3.11) and refolds both. Checks: any other seating's table → `409 TABLE_NOT_FREE` as before; no R23 check (the party stays with its holder); the guard list runs over `[S, S2]`; the pending handovers of `S` and `S2` close `obsolete`. | §3.12, §6.11 | test: T7 split T1 back with round 1, then round 2 into T1's seating → both on T1, one seating; an unrelated seating's table → 409; golden service 3 |

`TABLE_HAS_UNSERVED` and `TABLE_NOT_YOURS` are appended to Foundation §6.2 and `@pos/domain/src/errors.ts` (§9).

## Owner rulings 2026-11-29 DESK-BUILD — v1.1.12

⚠️ Changed by v1.1.12 (owner 2026-11-29 DESK-BUILD; lane `lane-05/desk-build`, with 05 v1.0.41 row DB-13). On v1.1.11. Rulings in `docs/plans/02b-tk-run3-decisions.md` "Cash desk build rulings (2026-11-29)".

| Row | Ruling | Change | Where | Tests |
|---|---|---|---|---|
| BR-1 | **R11.** "A waiter / order taker taps Bill for a table on the tablet → the bill appears at the top of the cash-desk queue with the time asked." | `RequestBill` (§6.12) is unchanged on the wire; `seatings.bill_requested_at` (set by `BillRequested`, cleared by `SeatingReopened` and a new round as today) is the **asked-at** of 05's desk queue (05 DB-13). A second `RequestBill` on a `BILL_REQUESTED` seating keeps the **first** time (`requested: false`, no event — as built; now a guarded rule). 05 reads the column in `openBills`' seating statement (§4.2 To 05: `bill_requested_at` added to the read list). | §3.13, §4.2, §6.12 | test: second RequestBill keeps the first `bill_requested_at` |

| | |
|---|---|
| Doc type | Module spec (Module mode, 12 sections, README checklist) |
| Version | **v1.1.11 — APPROVED (owner ruling R-43 of 2026-11-20, with 05 Billing v1.0.7 row T-4; gap G-40 from the 05 task 5 review; owner-ruled text only, no re-review)**: `TableMarksChanged` gains `alert_id?: string` — optional and never `null`, like `SeatingReopened` — present when 05's `reopen_bill` approval `apply` writes it, so that `apply`'s drafts pass 01d `checkAlertIds` ⚠️ Changed by 05 (row T-4, R-43). **v1.1.10 — APPROVED (owner ruling R-39 of 2026-11-20, with 05 Billing row T-3 (4); owner-ruled text only, no re-review)**: `RemoveItems` on a `CLOSED` seating (a corrections-only reopen) skips the lock **but not the authorisation**: `requireLock` gains an authorise-only mode, "authorise only, no lock", that still applies the holder rule, `take-order-anywhere` and scope, and writes nothing; a non-holder gets the same 403 as on an open seating ⚠️ Changed by 05 (row T-3, R-39). **v1.1.9 — APPROVED (owner ruling R-30 (b) of 2026-11-19, with 05 Billing v1.0.6 §4.5 row T-4; design brief Q-11, gap G-30; owner-ruled text only, no re-review)**: table-map tile marks `reopened` and `check_printed_at` through an ordered hook list `registerTileMarks` (05 registers a reader of its own tables; 02a never reads them), and the ids-only event `TableMarksChanged { seating_id }` for the live map refresh ⚠️ Changed by 05 (row T-4). **v1.1.8 — APPROVED (owner 2026-11-18, 16:33 PKT, with 05 Billing v1.0; 05 §4.5 rows T-1, T-2, T-3; numbers as re-taken in 05 v1.0.1; applied by 05 phase 0 task P0.2f, 2026-11-19)**: merge guard list, bill / BillClosed text, SeatingReopened and the NEEDS_CLEANING re-entry ⚠️ Changed by 05 (rows T-1, T-2, T-3). **v1.1.7 — APPROVED (owner 2026-11-18), 10:05 PKT, with 01d v1.3 (notification deep links, owner 2026-11-18; 01d v1.3 §4.6 row L-4a)**: pointer lines in §6.14, §6.15 and §8, no rule change. **v1.1.6 — APPROVED (owner, 2026-11-12, client gap rulings Q-3, Q-5, Q-12–Q-18, Q-25; "Rec" to every Q)**: §3.13 / §8 "Call sent" on the calling device only; §6.14 call display carries `requester_name` (one small hub change, test 63); §8 map refresh from live frames (no timer), Login also on WS `4403`, reason token format, Offline Bill / Clean "Needs the hub" until 02b's client queue lands, lock hook / banner exported to 02b, waiting card after a reload, scope 403 text, late / "Waiting to send" flags, `other_owner` preset rule. v1.1.5 kept as history. |
| Module | **02a Tables** — seatings, table state, table lock, holder and assignment, take-over, handover with acceptance, force move, move / merge / split, bill request, cleaning, call waiter, zones and `zoneOf`, the owner / team reads other modules use. **02b Ordering** (next spec) owns orders, Served, returns, comps, zone stock, takeaway token, the device command queue. |
| Depends on | Foundation **v1.10**; 00 **v1.7**; 01a **v2.2**; 01b **v1.6**; 01d **v1.2** (spec) and v1.1 as built (`apps/hub/src/alerts/`); 03a **v1.1** |
| Read by | 02b, 03a, 01d (resolvers), 03b, 04, 05, 07 (R25) |
| Sources | `docs/stories/02-g0.md` (G0 + owner answers §5.4, 2026-11-06), `stories-refined.md` E2-TBL, E2-HAND (`01d-notifications-teams-refined.md`), `docs/design/inventory/02-ordering-tables.md`; reviews `02a_v0.2_g2_completeness.md`, `02a_v0.3_hostile_run1.md` |
| Inherits | Shared Standards from **Foundation v1.9 §6**. Not redefined here. |

### Changelog

| Version | Change |
|---|---|
| v1.1.16 | **Desk lead U4 brief (dine-in U4 lane), on v1.1.15, with 02b v1.0.44.** DN-23 More as its own sheet; DN-24 Move picker; DN-25 Join same floor (v1.1.14 DN-16 `MERGE_OTHER_FLOOR` built on the hub); DN-26 Give the table to… (the losing tablet's cart held at once); DN-27 CleanWarn / `TABLE_NOT_YOURS` from the hub's refusal; DN-28 Cancel own table (built); DN-29 offline sheet (built); DN-30 split back into a split-off table (02b `split_off`). No new command, event, error code or migration. Tests #124 – #134.  Hostile review (NOT APPROVED, 1 Blocker, 9 Major) fixed in the same version before merge: H-5 Why chips (Force move required / Hand over `note`), H-6 too small is a hint, H-7 the v1.1.14 Clean pre-check replaced by CleanWarn, H-8 Take over stays primary, H-11 TABLE_NOT_YOURS by ids, H-12 as-of, H-13 queued label, H-14 empty Give list, H-15 catch-up step, H-16 R23 before floor, H-17 non-holder rows, H-18 "Held on this screen" (built label), H-19 queued Clean refusals; H-10 bounded (02b DN-B37); H-9 post-pilot (owner, GAPS DN-G33). |
| v1.1.15 | **Owner 2026-12-05 D7 Option 1 + desk lead U3 (dine-in U3 lane), on v1.1.14, with 05 v1.0.64, 01d v1.3.25, 02b v1.0.43.** (1) DN-19c: Ask for bill is held 5 s on the tablet with Undo, sent at the end of the 5 s or at once when the page hides, the sheet closes or the app navigates; no hub command (DN-5c, #85c stand); §3.13 OPEN text replaced; tests 101 – 103 rewritten, 107 – 110 added. (2) DN-5d: v1.1.14 DN-5 / DN-5b built; test 111. (3) DN-21 (P-2): unserved = food lines only (TQ1-1, §3.1, §6.17, §8); test 112. (4) DN-22: the U3 table sheet (§8); tests 113 – 120. (5) DN-19d (desk lead 2026-12-05): a lost hold (power cut / app killed inside the 5 s) is kept in IndexedDB and shown as "Bill not asked yet" with Ask now, never sent by itself (§3.13); tests 121 – 123. |
| v1.1.14 | **Owner 2026-11-30 DINE + owner 2026-12-03 rulings (02a-dine delta; DN-G2, DN-G3, DN-G5, DN-G12 – DN-G19), on v1.1.13, with 02b v1.0.42.** (1) DN-G2: 02b `SubmitOrder` may carry `open_table: { table_id, party_size }` for a FREE table; it calls 02a's `openSeatingForSubmit(tx, …)` (§4.2), which drafts `TableOpened` + `TableLocked` into the submit's batch — the seating exists only if the order is accepted. Online only: a queued submit with `open_table` → 400 (D1-42). `OpenTable` unchanged ("Seat now"). (2) DN-G3: `MapTile` gains `next_promise_ms`, `ready_lines`, `late_min`, `held_orders` (§6.17; statements 3 + 1, + 1 per registered tile reader); the "Paid · food coming" tile reads v1.1.13's `food_pending` / `unserved_count`. (3) DN-G5 (rulings C-1, C-2, answer Q-1; R7-4): `bill_requested_at` is **no longer cleared** by `OrderPlaced` / `OrderLinesAdded` (§3.1) or by a merge (§3.11 keeps the earliest ask); no cancel-ask command; §6.12's "05 prints the check bill from `BillRequested`" is struck (R7-4: RequestBill never prints); test 31 rewritten. `SeatingReopened` unchanged (a reopened bill's ask: desk lead). (4) DN-G16: `MergeTables` refuses a table on another floor, new `409 MERGE_OTHER_FLOOR` (§9; foundation §6.2 and `errors.ts` appended). (5) §8 client: Cancel / Clean only for the holder (DN-G13, with v1.1.13 D1-8), the Bill slot asks only and Print check bill sends 05 `PrintCheckBill` (DN-G19, R7-4), kiosk approvals shown as information only, one tile per merged seating, floor-name headings, kiosk Floor now, Paid · food coming tile, unsent cart kept as held on a hand-over / refusal (Send to the new holder only with `take-order-anywhere`), offline sheet pinned to its seating. Markers "⚠️ Changed by v1.1.14 (… DN-Gn)". |
| v1.1.11 | **With 05 Billing v1.0.7 row T-4 (owner ruling R-43, 2026-11-20; gap G-40; 05 plan row P0.11d).** 05's `reopen_bill` `apply` (05 §6.13) may append `TableMarksChanged { seating_id }` (05 §6.4a: a dine-in reopen on a not-`CLOSED` seating with no `SeatingReopened`), and 01d `checkAlertIds` requires every `apply` draft to carry the request's `alert_id`; the v1.1.9 schema (`{ seating_id }`, `.strict()`) had no such key, so the answer was refused. R-43: `TableMarksChanged { seating_id, alert_id?: string }` — `alert_id` **optional, never `null`** (the `SeatingReopened` pattern, row T-3): present when written by an approval `apply`, absent on the direct paths (05 `PrintCheckBill`, a direct `ReopenBill`). Fold (none), audiences, `TABLE_EVENT_TYPES` and the client frame list unchanged (§6.19); new test 68; §11 step 21 cites it. No new error code, command, query or migration. Markers "⚠️ Changed by 05 (row T-4, R-43)". |
| v1.1.10 | **With 05 Billing row T-3 (4) (owner ruling R-39, 2026-11-20; plan row P0.11).** Today §4.2 and test 64 say `RemoveItems` on a `CLOSED` seating "skips the lock". R-39: only the **lock** is skipped (no lock drafts, no lock-taking write, no `table_locks` read); the **authorisation** that `requireLock` applies still runs: the seating's holder, or `take-order-anywhere` covering the floor (an `allowed` grant, §3.15), plus scope. Anyone else gets the same `403 PERMISSION_DENIED` as on an open seating (reason `not_holder`). §4.2 `requireLock` gains the authorise-only mode `requireLockHolder`, called by `RemoveItems` only and only when `readOrder.seating_state` is `CLOSED`; test 64 clause reworded; new test 67; §11 step 8 cites it. No new error code, event, command or migration; the open-seating path is unchanged. Markers "⚠️ Changed by 05 (row T-3, R-39)". |
| v1.1.9 | **With 05 Billing v1.0.6 (§4.5 row T-4; owner ruling R-30 (b), 2026-11-19; plan P0.11d).** T-4: `registerTileMarks(fn)` (ordered list, the `registerMergeGuard` pattern, §4.2); `table-map` asks it once for the open seatings and each `MapTile` gains `reopened: boolean` and `check_printed_at: number \| null` (`false` / `null` with no registration); statements 3 + 1 → 4 + 1 with a registration, unchanged with none (§6.17); new event `TableMarksChanged { seating_id }` (ids only, written by 05, no fold effect; table audiences without KDS, `TABLE_EVENT_TYPES`, client map frame list) (§5, §6.19, §8); tests 65, 66; §11 step 21; §12.2. No migration, no error code. Markers "⚠️ Changed by 05 (row T-4)". |
| v1.1.8 | **With 05 Billing v1.0 / v1.0.1 (§4.5 rows T-1, T-2, T-3; plan P0.2f; approved with 05 v1.0, owner 2026-11-18 16:33 PKT).** T-1: `registerMergeGuard` appends to an ordered list (04 first, then 05); `MergeGuard` returns `{ code, details } \| null`; `merge-tables` and `split-seating` throw the first non-null result (§3.11, §3.12, §4.1, §6.10, §6.11); 05's guard `409 BILL_HAS_PAYMENTS { bill_id }`. T-2: "the seating's last open bill" → "the bill's last split"; `BillClosed` written at a bill's last close while the seating is open and holds no other open bill (§4.3 To 05); `RequestBill` prints the check bill from `BillRequested` at the zone / floor bill printer (§6.12); OQ1 closed, no cashier alert. T-3: event `SeatingReopened { seating_id, bill_id, alert_id? }`; `bill_closed` cleared by it and by `OrderPlaced`; `requireLock(…, { allowBillClosed })` for a live `SubmitOrder` only; `readOrder` adds `seating_state`, `RemoveItems` skips the lock when it is `CLOSED`; `SeatingReopened`, `BillClosed` and `BillClosedEmpty` join the table audiences and the client frame sets; `BillClosedEmpty` folds like `BillClosed` when its `seating_id` is non-null (§3.1, §4.2, §6.19, §8, test 64). No other change. Markers "⚠️ Changed by 05 (row T-n)". |
| v1.1.7 | **APPROVED (owner 2026-11-18), with 01d v1.3** (owner request 2026-11-18, notification deep links; 01d v1.3 §4.6 row L-4a). §6.14 `call_waiter` and §6.15 `table_handover` each gain one pointer line: the kind registers 01d's `link`, `{ type: 'table', table_id: values.table_id, seating_id: values.seating_id }` (01d v1.3 §3.13.1 rows 3, 4). The tap opens the seating's table sheet. A seating absorbed by a merge resolves to the survivor through the map's `seating_id` / `opened_at` (01d §3.13.3; hostile review M1). §8 gains the client hooks: `data-table` on tiles, `data-seating` on the table sheet header, and the floor and tile view for a `table` route with `focus` (review m6, m7). No values, display, steps, endpoint, event or migration change. Markers "⚠️ Changed by 01d v1.3 (L-4a)". |
| v1.1.6 | **APPROVED (owner, 2026-11-12, 02a client gap sweep G2a-1…15, rulings Q-3, Q-5, Q-12–Q-18, Q-25 = Rec; board AD-27–AD-36).** §3.13 (Q-16): "Call sent" is shown on the calling device only (local, lost on reload). §6.14 (Q-12): the `call_waiter` display carries `requester_name` (lock-safe, 01d §3.12); the chip is not shown on the card; test 63. §8: Table map (Q-5) refreshes from live frames, no timer — the design handoff's "every 30 s" refetch (02a CHANGES Q5 / PROMPT step 4) is overridden; tile flags (Q-17); zone heading assignee (Q-25); Login (Q-13) also on WS close `4403`, and the 00 pair page sends non-KDS devices to `/staff/` (00 v1.9.1); Order screen (Q-3) `useTableLock` + `LockBanner` exported for 02b; Handover waiting card after a reload (Q-14); Table sheet reasons as `<chip_token>: <note>` ≤ 120 (Q-18), `other_owner` preset rule (Q-25); Offline (Q-3) Bill / Clean "Needs the hub" behind one `enqueue()` until 02b's client queue lands; Rules (Q-15) scope 403 text. Markers "⚠️ Changed by 02a v1.1.6 (owner ruling 2026-11-12, Q-n)". No new command, event, table or error code. |
| v1.1.5 | **APPROVED (owner, 2026-11-12, "M sab rec", design handoff PR #93 mismatch M-6). Text only, no behaviour change:** §8 Tiles — the fixed palette (FREE green, SEATED blue, …) is replaced by "colours per the design handoff `docs/design/handoff/02a/`; every state looks different (icon + word + colour)". |
| v1.1.4 | **APPROVED (owner, 2026-11-10). Text only, no behaviour change** (build review `docs/reviews/02a_v1.1.3_build_review.md`; board "Next 02a text bump (v1.1.4)"): §6.7 the handover `note` is accepted and validated but **not stored** (carrying it to the receiver's card needs a `table_handover` `values_schema` change → a later bump; AD-18); §3.1, §3.11 "a live order" (AD-16); §6.17 floor `archived` and the archived pseudo-floor (AD-23); §12.2 row 6.14 lists the scope 403 (AD-20) and rows 6.15, 6.16 added. Markers "⚠️ Changed by v1.1.4". |
| v1.1.3 | **APPROVED (owner, 2026-11-10).** §4.2 `requireLock` P-1b: with `ctx.queued` no lock is taken **or moved** — a free lock stays free and the caller's lock stays on his other device; a lock held by another staff still gives `TABLE_ALREADY_LOCKED` (owner rulings AD-8, AD-13). §10 test 60 adds: queued replay does not move the caller's lock from his other device. Markers "⚠️ Changed by v1.1.3". |
| v1.1.2 | **APPROVED (owner, 2026-11-09).** §3.4: "live staff session" also needs `s.started_at <= l.last_activity_at` — a session that started after the lock's last activity does not keep it — in both `due` and `intents` (the rule of §3.4's last bullet, now in the predicate). §10 test 8 adds: same staff re-signs in on the same device → `session_expired`; a T15 move to his other device is still kept. Markers "⚠️ Changed by v1.1.2". |
| v1.1.1 | Schedule only: §11 step 1 moved to `02p_Platform_Changes_Spec` (01a A-1, 01b B-1–B-3, 01d D-1, D-3, 03a Q-1, Q-2); 02a starts after 02p. |
| v1.1 | **APPROVED** with 02b v1.0 (`docs/specs/02b_Ordering_Spec_v1.0.md` §4.5 P-1–P-1f): P-1 activity fold adds `LineWeightSet`, `LineComped`; P-1b `requireLock(…, { queued })` never takes a free lock; P-1c 02b reads `seating_orders`, `seatings` read-only; **P-1d** table state ORDERED / FOOD_ON_TABLE chosen over live **food** orders (`seating_orders.has_food`, 02b `OrderFoodServed` / `OrderFoodCleared`; `ItemServed` no longer sets `served_any`); P-1e only submit and remove call `requireLock`; P-1f `RequestBill`, `CleanTable` queueable, `CallWaiter` not. T21 kept. Tests 57–62. |
| v1.0 | **APPROVED.** OQ4 decided (the proposed rule); §4.5 rows applied in the target specs with "⚠️ Changed by 02a v1.0" markers; §2 and §4.1 now cite the bumped versions. |
| v0.6.2 | Text only (`02a_v0.6.1_targeted_check.md`): M-1 §3.8 names test 52 only; M-2 To 03a says `'dine_in:' + seating_id`; §12.2 row 6.10 says "either side"; test 55's log line is written live only, not on replay. |
| v0.6.1 | Targeted check (`02a_v0.6_targeted_check.md`): **N-1** the `dine_in` key keeps 03a's format, `'dine_in:' + seating_id` instead of `'dine_in:' + table_id` — new R26 row **Q-2** against 03a §3.2 (03a:241); the fold strips the prefix; **N-2** merge needs force when **any** table of either side is assigned to someone other than the caller (mirror absorb closed); N-3 §2 "re-acquires" holder-only; N-4 test 46; N-5 §3.8 sentence order. |
| v0.6 | G4 run 3 (`02a_v0.5_hostile_run3.md`) closed, see §12.8: `TableLockReleased` carries `alert_id` when the handover `apply` writes it (01d `checkAlertIds`); **a non-holder never takes a free lock in `requireLock`** and the old holder's banner offers "Keep as draft"; absorbing onto a table assigned to someone else needs force (T6 closed through the merge path); **the fold maps `dine_in` orders to their seating by `table_key`** (no new `OrderPlaced` field; other order types ignored); minors (tests 10 / 22, Q-1 tie = oldest order in 03a, merged-party slip groups, `details: {}`, stale `seating_id` on Open, call-waiter recipients, holder clause, To 03b Ready-to-serve on party changes, kinds registered at boot, `party_size` on the map). |
| v0.5 | G4 run 2 (`02a_v0.4_hostile_run2.md`) closed, see §12.7: **one projection `tables`** writes all four tables (no cross-projection read in catch-up); `requireLock` applies the holder rule; **a holder change releases the old holder's lock** (`holder_changed`); R23 rule compares the **caller** with the target table's assignee (hand over to that person, who then moves it); `table_key = seating_id` for `dine_in` (02b) with a Q-1 tie rule; empty-seating handover card; no live order → SEATED before BILL_REQUESTED; minors (D-1 gaps, step-target notation, `TABLE_OTHER_OWNER` → 403, call waiter skips the caller (D-3), counts, tick predicate, split lock guard, YAGNI leftovers). |
| v0.4 | G4 run 1 (`02a_v0.3_hostile_run1.md`) closed, see §12.6. Main changes: **lock bound to (staff, device)**, not to a session id: events carry no session ids, every activity refresh is a fold (D44); `tableOwners` keeps 03a's `Map<table_id, staff_id>`; new `holdersOfOrders` for 03a's slips after a move (R26 row to 03a); `table_team` resolver keyed by depth and returning the holder too (owner Q2 as written); handover withdraw = `alerts.close(…, 'obsolete')`, stale accept = `apply` throws `TABLE_HANDOVER_STALE`; every seating command carries the `seating_id` it acted on (`TABLE_SEATING_CHANGED`); moving / merging across owners needs the force permission (R23); state edges (all cancelled → SEATED; `OrderLinesAdded` folded; submit refused on NEEDS_CLEANING; archived tables keep their seating). |
| v0.3 | G2 fixes. |
| v0.2 | Batch-1 review, §6 batch 2, §7–§12. |
| v0.1 | §1–§5, §6 batch 1. |

---

## §1. Header

### 1.1 Stories covered

| Story | ACs in 02a | Notes |
|---|---|---|
| E2-TBL (`stories-refined.md:441`) | AC1 states (fixed palette), AC2–AC3 lock with name everywhere, AC4 assignment (owner Q1/Q2), AC5 force release, AC6a keep-alive (D61), AC6b move with reason, AC7 merge, AC8 split | AC9 order types → 02b |
| E2-HAND (`01d-notifications-teams-refined.md:40`) | AC1–AC6 | accept kind on 01d |
| R23, R24, R25 (README) | handover and cross-owner moves need acceptance or the force permission; alerts to the table's team; holder and every move recorded | |

### 1.2 In scope

Seating lifecycle and table state; table lock; holder vs assigned order taker; take-over; handover with acceptance; force move; move, merge, split; bill request; cleaning; call waiter; zones and `zoneOf`; `tableOwners`, `holdersOfOrders`, `seatingOf`, `currentTableOf`, `requireLock`, the `table_team` / `zone_order_taker` resolvers; queries `table-map`, `handover-candidates`; catch-up part `tables`.

### 1.3 Out of scope

Orders, lines, Served, returns, comps, zone stock, takeaway token, device queue (**02b**). Bill and `BillClosed` (**05**). Voids, pending-void state (**04**, through a guard). Pass pick-up identity (deferred, owner round 2). Reservations (P2). Table canvas (01a S9). Hub-side assignment screen (owner Q1). Configurable colours and call chips (§12.4).

### 1.4 Decisions log (developer, 2026-11-06)

| # | Decision | Prevents | Source |
|---|---|---|---|
| T1 | **02 is split into 02a Tables and 02b Ordering**; 02a is built first. | One spec above the README budget (~30). | README size budget |
| T2 | **A seating is one party**, from `OpenTable` on a free table to `TableCleaned`; it holds one primary table and 0..n joined tables. 05 bills a seating; 03a's `follow_up` reads it. | "Current seating" undefined (03a To 02 #3). | 02-g0 §3 #9 |
| T3 | **No separate Seated step**: `OpenTable` on a FREE table opens the seating and the lock together. | A tap nobody makes in a rush. | inventory Q6 |
| T4 | **Two people per seating** (owner Q2): the **assigned order taker** (setup) and the **holder** (who opened it or took it over). Waiter alerts go to the assigned order taker's working waiters **and to the holder**; order-taker alerts go to the holder. | Ali's waiters serving Ali's tables while Bilal took the order, and Bilal still seeing them on his tablet. | owner Q2 ("Ali's waiters and Bilal's tab") |
| T5 | **Take-over** by the assigned order taker: no acceptance, always an event. | Ali waiting for Bilal. | owner B |
| T6 | **R23: a party never lands on someone else without them** (owner rule, README:123). A holder change to someone else needs acceptance (handover) or the force permission (`force-release-table-lock`, audited). A move, join or split onto a table **assigned to a person other than the caller** needs that person to act: the caller hands the seating over to them, and they move it; or a force holder does it. Absorbing a seating held by someone else likewise: hand over first, or force. | R23 bypassed by merge or move (G4-1 #14) without a dead end (G4-2 #4). | R23; E2-HAND AC1 |
| T7 | **The lock belongs to (staff, device)**, not to a session id: 00 allows one live staff session per device (`staff_sessions_active_device`, `0002_devices_sessions.sql:79`), and the envelope carries `actor_id` and `device_id` but no session (`packages/events/src/envelope.ts`). Every lock change and every activity refresh is the fold of an event (D44). | A projection write outside an event (G4-1 #3); session ids pushed to every socket (G4-1 #31). | F §4.3 D44, D51, D61 |
| T8 | **`own_tables` = seatings whose holder is the person.** | 01b's "tables they open" breaks after a handover. | 02-g0 §3 #8 |
| T9 | **Zones are 01a data**; a table without a zone counts as its floor's implicit zone. | `zoneOf` with no data. | 02-g0 §3 #5 |
| T10 | **Assignment is 01b data**, one person per zone and per table; a table's assignment wins over its zone's; **a seating's assignee = its primary table's assignee**, everywhere. | Two assignees for one merged party (G4-1 #20). | owner Q1 |
| T11 | **Table events live on the `table` stream** (stream = the table named per event, §6.19). | One fact, one event. | F §3.5 |
| T12 | **States are derived** from 02a events plus folds of `OrderPlaced`, `OrderLinesAdded`, `ItemServed`, `OrderCancelled` (02b) and `BillClosed` (05). | State events out of sync. | F §4.3 |
| T13 | **Lock scope D39 unchanged.** | A lock holder blocking checkout. | F §4.3 D39 |
| T14 | **The lock tick is 02a's** (F-2), `due` = one indexed statement. | — | 03a To 02 #2 |
| T15 | **Same staff on another device takes the lock over** (review R1). | Ali stuck for the TTL after a dead tablet. | review 2026-11-06 |
| T16 | **Waiter team counts only people working now** (review R2), with two fallbacks; the holder is always added (T4). | Alerts to waiters who are off. | review 2026-11-06 |
| T17 | **Moves, merges, splits move whole seatings and whole orders.** | Engine line ids moving between orders. | owner Q3 |
| T18 | **Every command on an open seating names the `seating_id` the screen showed**; a different current seating → `409 TABLE_SEATING_CHANGED`. | A queued or stale command hitting the next party (G4-1 #15). | owner Q8 (auto-send) |
| T19 | **One projection `tables`** writes `seatings`, `seating_tables`, `seating_orders` and `table_locks`, so every fold sees all four tables as of that event, live and in catch-up. | The activity fold reading another projection's final state during catch-up (`projections/registry.ts:89-112`; G4-2 #1). | G4-2 #1 |
| T20 | **A holder change releases a lock held by anyone else** in the same transaction (`TableLockReleased { reason: 'holder_changed' }`); the old holder's draft stays on his device. | Ali taking over and still waiting up to 15 min for Bilal's pocketed tablet (G4-2 #3). | T5 |
| T21 | **The `dine_in` table key names the seating:** 02b sets `OrderPlaced.table_key = 'dine_in:' + seating_id` — 03a's format `order_type + ':' + id` (03a:241) with the seating instead of the table (R26 row **Q-2**; no new field in 03a's v1 schema). A slip group never holds two parties and is stable across moves; a merged party may have one group per original seating (accepted). 02a's fold maps a `dine_in` order to its seating by stripping the `dine_in:` prefix (N-1). | Two parties in one `slip:<table_key>` alert after a move (G4-2 #5); a silently ignored order (G4-3 #4, N-1). | 03a:241, :476 |

---

## §2. Existing architecture that must not change

- **Foundation §4.3:** lock projection `table_locks`; `TABLE_ALREADY_LOCKED` with the locker's name; D39; D51 auto-release by **02's own tick** (F-2); D61 `TouchTableLock` (holder check → `TABLE_LOCK_NOT_HELD`; no `TableLockTouched` yet, or ≥ 50 s since the last → write; else success without writing); force release audited; a submit re-acquires a free lock (02b) — **for the holder only**; a non-holder's submit never takes a free lock (§4.2 `requireLock`, G4-3 #2; N-3).
- **Foundation §4.4:** BUILDING is device-local; a release never loses the draft.
- **Foundation §5.7:** idle TTL per role (01b); commands count as activity, polled queries never (00 M59).
- **00 v1.7 §4.2:** `defineCommand` (one `permission` key; `'checked-in-handler'` only for `HANDLER_CHECKED_COMMANDS`), `defineQuery`, `registerProjection`, `registerTick` (01d §4.2), `registerCatchUp`, `registerEventAudience`, `StaffDirectory`, `clock`, `ids`; command response `{ data: { command_id, event_ids, result } }` (`commands/route.ts:150-153`); `staff_sessions` with `staff_sessions_active (branch_id) WHERE ended_at IS NULL` and `staff_sessions_active_device`; the sweeper owns session expiry (activity flushed every 15 s, `auth/session-sweeper.ts`).
- **01a v2.1:** floors, tables, snapshot V3 with `engine_settings.table_lock_ttl_ms` (02's setting); an order on an archived table stays usable (§6.5).
- **01b v1.5:** `take-order-anywhere`, `force-release-table-lock` (`branch`, `my_floors`); `reports_to`; C8.
- **01d v1.1.1 (code is the truth where it differs):** `defineAlertKind` (§3.5); `alerts.raise(ctx, input)` → `{ alert_id, events, deduped }`; `alerts.byDedupeKey(db, kind, key)`; `alerts.close(ctx, alert_id, reason, note?)` → drafts (`OWNER_CLOSE_REASONS`, incl. `obsolete`); request part `{ answers, right: { mode: 'named' }, needs_pin, apply(ctx & { alert }, answer), onWithdraw? }` — `apply` **throws `DomainError` to refuse**, and a refused answer leaves the request open (`alerts/commands/answer-request.ts`); `WithdrawRequest` is the requester's command only; `registerTargetResolver(kind, fn(tx, targets[]))`, one statement per call; card `details` = `AlertDetailsBase { item, quantity, amount, reason }` (`packages/events/src/alerts.ts:66-79`); requests never expire (01d:148).
- **03a v1.0:** `tableOwners(db, table_ids[]) → Map<table_id, staff_id>`, one statement (03a:577, :640); slips grouped per `table_key` (03a:476); lock state is not `EngineState`.

---

## §3. Domain rules

### 3.1 Seating and table state

```
             OpenTable (FREE table)
  FREE ──────────────────────────────► SEATED ──OrderPlaced──► ORDERED
   ▲                                  ▲   │                      │ every live order has a served line
   │ CleanTable                       │   │ CleanTable           ▼
   │                  all orders      │   ▼ (no live order)  FOOD_ON_TABLE ◄─┐
   │                  cancelled ──────┘  FREE                    │ RequestBill
   │                                                             ▼
 NEEDS_CLEANING ◄──────── BillClosed (05) ─────────────── BILL_REQUESTED ── every order cancelled ──► SEATED
```

⚠️ Changed by v1.1.14 (owner 2026-12-03 ruling C-1, DN-G5): the arrow label "OrderLinesAdded / OrderPlaced → ORDERED" out of BILL_REQUESTED is struck. BILL_REQUESTED → SEATED by `OrderCancelled` leaving no live order; → NEEDS_CLEANING by `BillClosed`.

- **Live order** = an order of the seating with `cancelled = 0`.
- **State fold** (one function, run after every folded event of the seating): NEEDS_CLEANING if set by `BillClosed` (sticky); else **SEATED if there is no live order** (checked before the bill, G4-2 #7); else BILL_REQUESTED if `bill_requested_at` is set; else ORDERED if any live order has `served_any = 0`; else FOOD_ON_TABLE.
  ⚠️ Changed by v1.1.14 (owner 2026-12-03 ruling C-1, DN-G5): wording unchanged; the effect is that a BILL_REQUESTED seating with a new unserved food order stays BILL_REQUESTED (the ask check comes before ORDERED). The tile shows "Food coming" through `unserved_count` (v1.1.13 TQ1-3, §6.17: Σ units of the seating's unserved lines, TQ1-1 — live order, live units, `served_at IS NULL`, not zone-served, not a deal header, ⚠️ Changed by v1.1.15 (DN-21, P-2): **food lines only** (`is_food = 1`); `0` on a free tile) *(from unmerged fix lane — re-check after it merges)* and `next_promise_ms` (§C7).
  ⚠️ Changed by 02b v1.0 (P-1d): the ORDERED / FOOD_ON_TABLE choice looks only at **live food orders** (`has_food = 1`): ORDERED if any has `served_any = 0`, or if the seating has **no** live food order (a drinks-only or zone-only table never turns green); else FOOD_ON_TABLE. Live orders for SEATED, the bill request, cleaning and the merge / split guards stay every order with `cancelled = 0`.
- ⚠️ Changed by v1.1.14 (owner 2026-12-03 ruling C-1, answer Q-1, ruling "no cancel-ask"; DN-G5): `bill_requested_at` — the ask — is **no longer cleared by `OrderPlaced` or `OrderLinesAdded`** (this includes a return-to-kitchen line). A new round on a BILL_REQUESTED seating keeps the ask and its time (the desk queue's `asked_at`, BR-1): the seating stays BILL_REQUESTED and stays in the cash-desk queue; the new lines are on the same open bill (02b S6b-5 `bill_order_id`). A merge keeps it (§3.11, earliest time). There is **no cancel-ask command in the pilot**; the ask ends only (1) by **Paid** — `BillClosed` (and `BillClosedEmpty` with a seating) makes the seating NEEDS_CLEANING (sticky, before the ask in the fold), as today; or (2) by **every order cancelled** — `OrderCancelled` leaving no live order clears it (the seating is SEATED). `SeatingReopened` is **unchanged** (it still sets `bill_requested_at = NULL`, 05 T-3). Was: "cleared by `OrderPlaced`, by `OrderLinesAdded` (G4-1 #12 …), by a merge that brings an order (… AD-16), and by `OrderCancelled` when no live order is left."
- `OrderLinesAdded` also sets `served_any = 0` for its order.
- ⚠️ Changed by 02b v1.0 (P-1d): `served_any` is set to 1 **only** by 02b's `OrderFoodServed { order_id }` (which also sets `has_food = 1`); `ItemServed` no longer sets it. `OrderFoodCleared { order_id, food_served }` → `served_any = 1` when `food_served`, else `has_food = 0`. `has_food` starts from `OrderPlaced.has_food` (03a v1.2 E-1).
- **NEEDS_CLEANING is final** for the seating: no order, merge, split, handover or bill request reaches it (`409 TABLE_NEEDS_CLEANING`); only `CleanTable`.
  ⚠️ Changed by 05 (row T-3, H1-10 + S-9, owner R2): two ways back, both clear `bill_closed` and re-run the state fold. (1) `SeatingReopened { seating_id, bill_id, alert_id? }` (§6.19) sets `bill_closed = 0` (only while the state is not `CLOSED`) and `bill_requested_at = NULL`. (2) `OrderPlaced` on a seating with `bill_closed = 1` sets `bill_closed = 0` (S-9 (b)). `BillClosedEmpty` (05 §6.29) folds like `BillClosed` (NEEDS_CLEANING) **only when its `seating_id` is non-null** (⚠️ Changed by 05 v0.6.2 (H8-5): 05 sets it only under §6.12's `BillClosed` rule). `CleanTable` and `OpenTable` are unchanged (`TABLE_HAS_OPEN_ORDERS`; `OpenTable` re-enters an open seating, H2-23). Everything else here keeps `TABLE_NEEDS_CLEANING`, and no new error code (H2-14).
- Tiles: icon + word + colour per state, colours from the design handoff `docs/design/handoff/02a/`; every state looks different; padlock + locker name. ⚠️ Changed by v1.1.5 (owner 2026-11-12, M-6): was "fixed palette (FREE green, SEATED blue, ORDERED amber, FOOD_ON_TABLE teal, BILL_REQUESTED purple, NEEDS_CLEANING grey)".

### 3.2 Opening a table (`OpenTable`, permission `take-order`, new, §4.5 B-1)

| Situation | Needs | Result |
|---|---|---|
| FREE table, not archived | `take-order` (`branch`, or `my_floors` with the floor) | New seating, holder = caller, lock = (caller, device) |
| FREE table, archived | — | `404 TABLE_NOT_FOUND` |
| Open seating, unlocked, holder = caller | `take-order` | Lock |
| Open seating, unlocked, holder ≠ caller | `take-order` + `take-order-anywhere` (scope covering the floor) | Lock; holder unchanged |
| Locked by the caller on this device | `take-order` | Success, no event |
| Locked by the caller on another device | as above | **Lock moves** (T15): `TableLocked { replaced_device_id }`; the old device shows "Opened on another device" and keeps its draft |
| Locked by another staff | — | `409 TABLE_ALREADY_LOCKED { table_id, locked_by_staff_id, locked_by_name }` |
| NEEDS_CLEANING | — | `409 TABLE_NEEDS_CLEANING` |

⚠️ Changed by v1.1.14 (owner 2026-11-30 DINE, DN-G2): **opening with the first Send.** A FREE table can also be opened by 02b's `SubmitOrder { open_table: { table_id, party_size } }` (02b v1.0.42 §3.2 step 2, §6.1). It applies the first row of the table above (FREE, not archived: new seating, holder = caller, lock = (caller, device)), **in the submit's transaction**, through `openSeatingForSubmit` (§4.2). If the submit is refused for any reason, nothing is appended — no seating, no lock (no ghost table). Rules:
- **Online only.** A queued submit (`X-Queued-At`) with `open_table` → `400 VALIDATION_FAILED { path: 'open_table', message: 'not_queueable' }` (D1-42: opening a new table offline stays blocked; P-1b: a queued submit never takes a free lock).
- The table must be FREE at the read: an open seating → `409 TABLE_NOT_FREE { table_id }` (details unchanged; another taker sat first — the client first checks whether the order is its own, 02b v1.0.42 §3.12, else names the holder from the next `table-map`); NEEDS_CLEANING → `409 TABLE_NEEDS_CLEANING { table_id }` (as `OpenTable`; 02b hostile [H-12]); unknown or archived → `404 TABLE_NOT_FOUND`.
- `party_size` 1–50, required with `open_table`.
- `take-order` with scope covering the table's floor (as `OpenTable` row 1) — checked by 02b before the call (02b v1.0.42 §3.2 step 2 (a), `403 PERMISSION_DENIED { reason: 'outside_scope', table_ids }`; hostile [H-8]); `openSeatingForSubmit` itself checks no grant.
- A draft started on a FREE table is only ever sent with `open_table`; once the table is seated it is offered to the new seating only by an explicit tap (02b v1.0.42 §8, [H-6]).
- The result carries the new `seating_id` (02b v1.0.42 §3.2 step 11), so the device keys its draft and any chained held round to it (02b DN-G7).
- `OpenTable` is unchanged; the client uses it only for "Seat now, order later".

Opening a joined table opens its seating: the lock is stored under the seating's primary table. `OpenTable` on an open seating takes an optional `seating_id`; if given and different → `409 TABLE_SEATING_CHANGED`.

### 3.3 Lock

- One lock per seating, row keyed by the primary table: `(staff_id, device_id)`, `locked_at`, `last_activity_at`, `last_touch_at` (null until the first `TableLockTouched`, D61).
- **Activity refresh is a fold** (T7) of the one projection `tables` (T19): `last_activity_at = recorded_at` on each of these events whose envelope `actor_id = lock.staff_id AND device_id = lock.device_id` and whose seating (for `OrderPlaced` of `order_type = 'dine_in'` from its `table_key` (prefix `dine_in:` stripped, T21); for later order events through `seating_orders`, **as of that event** — same projection, same fold order) is the lock's: every 02a `table`-stream event of §6.19, and 02b's `OrderPlaced`, `OrderLinesAdded`, `ItemRemoved`, `LineWeightSet` and `LineComped` (⚠️ Changed by 02b v1.0 (P-1): was "and its edit event types (added to this list by row P-1 when 02b is approved)"; activity only, no state change). `requireLock` on a held lock writes nothing.
- Released by `ReleaseTableLock`, `ForceReleaseTableLock` (reason), the tick (§3.4), **a holder change when the lock is someone else's** (T20: `TakeOverTable`, `ForceMoveTable` and the handover `apply` append `TableLockReleased { reason: 'holder_changed' }` in the same transaction), and inside the folds of `TableCleaned` and `TablesMerged` (absorbed side). Moves with `TableMoved` and to the same staff's other device (T15).
- A release never discards the device's draft.

### 3.4 Lock tick `table_locks`

- `registerTick({ name: 'table_locks', due(db, state, now), intents(tx, state, now) })`.
- **Live staff session of (staff, device)** = a `staff_sessions` row with that `staff_id` and `device_id`, `kind IN ('staff','station')` (so SQLite proves the partial index `staff_sessions_active_device` applies; station rows have `staff_id` NULL and never match) and `ended_at IS NULL` (the sweeper owns expiry).
  ⚠️ Changed by v1.1.2: **and `s.started_at <= l.last_activity_at`** — a session that started after the lock's last activity does not keep the lock (same staff re-signing in on the same device). A T15 move to the staff's other device sets `last_activity_at` to the move, so that device's earlier session keeps it.
- **`due`**: one statement — `SELECT 1 FROM table_locks l WHERE NOT EXISTS (SELECT 1 FROM staff_sessions s WHERE s.device_id = l.device_id AND s.staff_id = l.staff_id AND s.kind IN ('staff','station') AND s.ended_at IS NULL AND s.started_at <= l.last_activity_at) OR :now - l.last_activity_at > :ttl LIMIT 1` (⚠️ Changed by v1.1.2: `AND s.started_at <= l.last_activity_at` added). The outer scan reads ≤ ~60 lock rows (no index needed); the inner lookup uses `staff_sessions_active_device` (asserted with `EXPLAIN QUERY PLAN` in test 8).
- **`intents`**: one read with the same predicate (⚠️ Changed by v1.1.2: including `s.started_at <= l.last_activity_at`) returning the rows; no live session → `TableLockReleased { reason: 'session_expired' }`; else `now − last_activity_at > ttl` → `reason: 'lock_ttl'`. **Same comparison (`>`) in both** (G4-1 #19). 1 read + 1 append per pass.
- `ttl` = `branchConfig().engine_settings.table_lock_ttl_ms`.
- A new sign-in by the same staff on the same device does **not** keep the lock: the old session's end releases it (`session_expired`) (⚠️ Changed by v1.1.2: enforced by the `started_at` clause above, so the release does not depend on the old session's row being ended before the new one exists); the draft stays on the device and the next submit re-acquires a free lock.

### 3.5 Holder, alerts and the waiter team

- Holder set at open; changed only by `TableHolderChanged` (take-over, accepted handover, force move); move, merge and split never change it (G4-3 #11).
- **Order-taker alerts** → the holder: 03a slip warning (by order, §4.2 `holdersOfOrders`), 04 rejected-void notice, handover results.
- **Waiter team** of a seating at `now`, with `A` = the seating's assignee (T10):
  1. `W` = `A`'s direct reports with a live staff session (`kind = 'staff'`, `ended_at IS NULL`), if `A` exists and `W` ≠ ∅;
  2. else `W` = the holder's direct reports with a live staff session, if ≠ ∅;
  3. else `W` = ∅.
  **Waiter alerts** (03b Ready to serve, `call_waiter`) go to **`W ∪ {holder}`** (T4, owner Q2).
- The rule is one internal function `waiterTeam(seating, liveStaffIds)`, unit-tested directly (G4-1 #17).

### 3.6 Assignment (setup data)

- 01a `zones`, `tables.zone_id`; 01b `assigned_zone_ids[]`, `assigned_table_ids[]` per staff and branch (§4.5 A-1, B-2).
- **Assignee of a table** = staff whose `assigned_table_ids` contains it, else whose `assigned_zone_ids` contains its zone, else none; only staff holding `take-order` at the branch count. **Assignee of a seating** = assignee of its primary table.
- Never changed on the hub.

### 3.7 Take-over (`TakeOverTable`)

- Caller = the seating's assignee, holds `take-order`, scope covers the floor (C8, last), ≠ holder; seating not NEEDS_CLEANING → `TableHolderChanged { reason: 'take_over' }`; a lock held by anyone else → `TableLockReleased { reason: 'holder_changed' }` (T20); the seating's pending handover is closed `obsolete` (§3.9).

### 3.8 Handover with acceptance (`RequestTableHandover`, kind `table_handover`)

- Sender = the holder, or a person holding `force-release-table-lock`. Receiver: holds `take-order` covering the floor, active, **working** (a live staff session), ≠ holder, **≠ the sender** (a manager taking a table uses `ForceMoveTable`, G4-1 #6).
- One pending handover per seating (dedupe key `table_handover:<seating_id>`; `deduped: true` → `409 TABLE_HANDOVER_PENDING`). Not on NEEDS_CLEANING.
- Kind: §6.15. Card: `display` carries the table names and the sender's name; `details` (AlertDetailsBase) `quantity` = live order count and `amount` = running total (`seatingTotals` from 02b, §4.1) — **both keys omitted, sent as `details: {}`, when the seating has no live order** (`quantity` is `min(1)` and `details_schema` is a `z.object`, so neither `quantity: 0` nor a missing `details` passes; G4-2 #6, G4-3 #8), and `amount` omitted until 02b is built.
- **Accept** → `apply(ctx & { alert }, answer)` reads the seating by `alert.values.seating_id` (1 statement). If it is open, not NEEDS_CLEANING, and its holder = `alert.values.from_staff_id`, `apply` returns `TableHolderChanged { table_id: <the seating's current primary>, reason: 'handover', alert_id, from_staff_id, to_staff_id: answer.answerer_staff_id, by_staff_id: answer.answerer_staff_id }`, plus `TableLockReleased { reason: 'holder_changed', alert_id }` when the lock is someone else's (T20). Otherwise it **throws `409 TABLE_HANDOVER_STALE`** and the request stays open. Separately, a build rule: **every draft `apply` returns carries `alert_id` = the alert's id**; a draft without it fails 01d's `checkAlertIds` with a plain `Error` (500), so test 52 asserts it (`alerts/commands/request-row.ts:107-113`; N-5). Because every holder change and every party change closes the handover in its own transaction (below), the only reachable stale case is **NEEDS_CLEANING** (bill paid before the answer); the other checks stay as defence (G4-2 #19).
- **Decline** → `apply` returns `[]`; 01d tells the sender.
- **Closing a pending handover** (`obsolete`, §3.9): take-over, force move, **every party change** (move, merge — either side —, split of the source), clean. One rule, so the card never shows a table the party has left (G4-2 #10).
- Day close does not close requests (01d:148); `CleanTable` does.

### 3.9 Closing a pending handover

`closeHandover(ctx, seating_id, note)` (internal): `alerts.byDedupeKey(db, 'table_handover', 'table_handover:' + seating_id)` (1 statement) → if found, `alerts.close(ctx, alert_id, 'obsolete', note)` drafts appended in the same transaction (`AlertClosed`, and 01d's result to the sender). Never `WithdrawRequest` (requester-only, G4-1 #4).

### 3.10 Move (`MoveTable`)

- A seating with **one** table moves to a FREE, non-archived table (`TABLE_MERGED` for a merged seating; split first). Holder, orders and the lock (if the caller's) move with it. Reason optional.
- **R23 (T6):** the caller is the holder with `take-order`. If the target table has an assignee and it is **not the caller**, the caller also needs `force-release-table-lock`; else `403 PERMISSION_DENIED { reason: 'other_owner', table_id, assigned_staff_id }` (client: "Hand it over to Sara; she moves it"). After the handover Sara is holder and the target's assignee, so her move passes (G4-2 #4). A target with no assignee, or the caller's own: free, on any floor — **pending owner confirmation, OQ4**.
- Lock held by another staff/device → `409 TABLE_ALREADY_LOCKED`.
- Slips keep their group: `table_key` = `'dine_in:' + seating_id` (T21, Q-2), and the receiver is the holder of the group's orders (`holdersOfOrders`, Q-1).

### 3.11 Merge (`MergeTables`)

- `{ into_table_id, into_seating_id, table_id, table_seating_id: string | null }`:
  - `table_id` FREE (non-archived) → **joins** the `into` seating.
  - `table_id` with seating `S2` → **absorbed**: orders move to `S`, tables join, `S2` closes `merged`, its lock ends.
- Guards: `seating_id`s as shown (T18); either side NEEDS_CLEANING → 409; a lock on either side by someone other than (caller, device) → `TABLE_ALREADY_LOCKED`; 04 `mergeGuard` → `MERGE_BLOCKED_BY_VOID`. ⚠️ Changed by 05 (row T-1): the merge guards are an ordered list (04 first, then 05); each returns `{ code, details } | null` and `MergeTables` throws the first non-null result (04's guard keeps `MERGE_BLOCKED_BY_VOID { order_item_ids }`); 05's guard throws `409 BILL_HAS_PAYMENTS { bill_id }` when the bill has payments, a discount, a closed split or `reopen_count ≥ 1`. ⚠️ Changed by v1.1.14 (owner 2026-11-30 DINE, DN-G16): **same floor only.** The joining table (`table_id`, FREE or with `S2`) must be on the floor of `S`'s primary table (`floors[].tables[]` of the config, memory); else `409 MERGE_OTHER_FLOOR { table_id, floor_id, into_floor_id }`. Checked after the T18 seating checks and before the lock and guard checks. A seating that already spans two floors (merged before v1.1.14) is left as it is; only new joins are refused. ⚠️ Changed by v1.1.16 (review H-16): the order is T18 → NEEDS_CLEANING → R23 (`403 other_owner`) → `MERGE_OTHER_FLOOR` → locks → guards → scope (as built, test #136).
- **R23 (T6):** the caller must be `S`'s holder (or hold the force permission). The merge also needs `force-release-table-lock`, else `403 PERMISSION_DENIED { reason: 'other_owner', … }`, when **any table of either side** (`S`'s tables, `S2`'s tables, or the FREE joining table) has an assignee other than the caller, or `S2`'s holder ≠ the caller. One rule covers both directions: "open Sara's free T9, absorb T3 into it" (G4-3 #3) and "open Sara's free T9, absorb T9 into T3" (N-2) are both refused without force. `S`'s holder and assignee stay.
- Pending handovers of `S` and `S2` are closed `obsolete` (the party changed, G4-1 #21).
- ⚠️ Changed by v1.1.14 (owner 2026-12-03 answer Q-1, DN-G5): **a merge keeps the ask**, like a new round. After the merge `S.bill_requested_at` = the **earliest non-null** of `S`'s and `S2`'s (`S2` asked and `S` not → `S2`'s time; both asked → the earlier; neither → null). The merged table stays BILL_REQUESTED in the desk queue at that time. Was: "cleared when `S2` brings a live order (v1.1.4, AD-16)".

### 3.12 Split (`SplitSeating`)

- `{ from_table_id, seating_id, to_table_id, order_ids[] }`:
  - `order_ids` non-empty, `to_table_id` FREE or a joined table of `S` (not the primary) → a new seating on `to_table_id` with those **whole live orders**; holder = `S`'s holder.
  - ⚠️ Changed by v1.1.13 (TQ1-6, D1-4): `order_ids` non-empty and `to_table_id` the primary table of an open seating `S2` split off from `S` (same holder, not NEEDS_CLEANING) → those orders move into `S2`; no new seating.
  - `order_ids` empty and `to_table_id` a joined table → **detach**: the table leaves `S` and is FREE (no empty seating, G4-1 #22).
- `409 SPLIT_INVALID { reason: 'empty' | 'all_orders' | 'not_in_seating', order_ids? }` (409: it depends on the seating's current orders, G4-1 #24). 04 guard on the moved orders. ⚠️ Changed by 05 (row T-1): the same ordered guard list as §3.11 (first non-null `{ code, details }` is thrown); 05's guard also refuses a seating split with `409 BILL_HAS_PAYMENTS { bill_id }` on the same conditions (05 §3.9).
- **R23 (T6):** a new seating on a table whose assignee is someone other than the caller needs `force-release-table-lock`, else `403 PERMISSION_DENIED { reason: 'other_owner' }`. A lock on `S` held by another (staff, device) → `409 TABLE_ALREADY_LOCKED` (as Merge; G4-2 #18).
- The pending handover of `S` is closed `obsolete`. The lock stays on `S`.

### 3.13 Bill request, cleaning, call waiter

- **`RequestBill`** (`take-order`, no lock, D39): ORDERED / FOOD_ON_TABLE → `BillRequested`; BILL_REQUESTED → `result: { requested: false }`; SEATED → `409 TABLE_NO_ORDERS`; NEEDS_CLEANING → `409 TABLE_NEEDS_CLEANING`. ⚠️ Changed by 05 (row T-2, Q13): no cashier alert (OQ1 closed).
  ⚠️ Changed by v1.1.14 (R7-4; owner 2026-12-03 ruling C-2, DN-G5): **`RequestBill` never prints** and never logs "Check bill printed". A check bill prints only from 05's `PrintCheckBill` (a Check bill tap on the desk or the tablet's "Print check bill"). A second `RequestBill` on a BILL_REQUESTED seating stays `requested: false` with no event (BR-1).
  ~~⚠️ Changed by v1.1.14 (desk lead 3 Dec D7; DN-19b): one-tap ask with Undo, sent at once; hub half OPEN (owner).~~ **⚠️ Changed by v1.1.15 (owner 2026-12-05, D7 Option 1; DN-19c): the ask is held on the tablet for 5 s.** One tap on **Ask for bill** (no confirm; supersedes 02b v1.0.41 QA7-20) shows the toast **"Bill asked for G5 · Undo"** for 5 s and sends nothing yet. **When the 5 s end, `RequestBill` is sent once.** It is sent **at once** — never dropped — when, inside the 5 s, the page is hidden (`visibilitychange` → hidden, `pagehide`), the sheet closes, or the app navigates away (another route). **Only Undo drops it**: nothing reaches the hub, no event is written, the desk never sees it. A send that fails, or a tablet that is offline, goes through the **normal queue** like any `RequestBill` (P-1f, queueable): queued with its `seating_id`, replayed in order; `TABLE_SEATING_CHANGED` on replay is shown as today (DN-G14). A second tap inside the 5 s, or on a seating that already asked (the tile's `bill_requested_at`), sends nothing more ("asked · n min", D1-40): one ask per tap window. Nothing prints on the ask or the Undo (R7-4). **The desk sees the ask up to 5 s later** than the tap. There is **no hub command that clears a sent ask** (DN-5c, test 85c stand): once sent, the ask ends only by Paid or every order cancelled (§3.1), or a reopen (05 T-3). **⚠️ Changed by v1.1.15 (desk lead 2026-12-05; DN-19d): a lost hold.** Before the toast shows, the tablet writes the pending ask `{ seating_id, table_id, table_code, asked_at }` to IndexedDB (database `pos-bill-ask`, store `pending`, key `seating_id`, durable write like a draft; a failed write still holds and asks); it deletes it once `RequestBill` is handed to the queue (stored there, P-1f) or Undo is tapped. If the tablet loses power or the app is killed inside the 5 s, the record stays: on app start (the floor's first map) and whenever that table's sheet opens, a record with no live hold whose seating is closed (no open seating with that `seating_id`) or already asked (`bill_requested_at` set: a newer ask) is deleted; otherwise the sheet shows **"Bill not asked yet"** ("You tapped Ask for bill at 9:04 PM; it was not sent.") with **Ask now**, which sends one `RequestBill` at once (no second hold; a double tap → one) and deletes the record. It is **never sent by itself**. Device-local: another tablet never sees it.
- ⚠️ Changed by v1.1.18 (DN-49, QA12-1 (4)): unserved food on a NEEDS_CLEANING seating → `409 TABLE_HAS_UNSERVED` for every caller unless `unserved_ok: true`; then the lines stay unserved (on the Pass, "table cleared"), never closed at clean.
- **`CleanTable`** (`clean-table`, new): NEEDS_CLEANING → `TableCleaned { reason: 'cleaned' }`; SEATED → `reason: 'left_without_order'` (this includes "every order cancelled", G4-1 #10); else `409 TABLE_HAS_OPEN_ORDERS { order_count }`. The fold closes the seating, frees its tables, ends its lock; `CleanTable` closes the pending handover and the open `call_waiter` alert (`obsolete`).
- **`CallWaiter`** (`take-order`): kind `call_waiter` raised to `{ kind: 'table_team', table_id, depth: 'direct' }` (= `W ∪ {holder}`, **minus the caller**: kind flag `skip_requester: true`, 01d row D-3; G4-2 #12); the result carries `recipients: n` (count of step-0 recipients in the `AttemptSent` draft `raise` returns); at 0 the client shows "Nobody else is working" (G4-3 #10); one open per seating (dedupe `call_waiter:<seating_id>` → `result: { alert_id, repeated: true }`). **Closes after 5 minutes** (`closes_on: { after_ms: 300_000 }`) or at Clean; no "seen closes it" (01d's `seen` is single-recipient, AD-107; G4-1 #7). The sender sees the result only on the table map of the calling device ("Call sent", kept in that device's memory, lost on reload; the sub line names no recipients and a repeat toast shows no time) — there is no "my sent alerts" view for non-request kinds (G4-1 #29). ⚠️ Changed by 02a v1.1.6 (owner ruling 2026-11-12, Q-16): was "The sender sees the result only on the table map ("Call sent 1 min ago")" (`MapTile` carries no call field).

### 3.14 Archived tables (01a §6.5, G4-1 #13)

`404 TABLE_NOT_FOUND` for an archived table only where a **new** seating or join would land on it: `OpenTable` on a FREE archived table, a FREE `to_table_id` of Move / Split, a FREE `table_id` of Merge. Every command on an existing seating finds it through `seating_tables`, archived or not. The table map shows an archived table while it still has a seating (marked "archived").

### 3.15 Handler-checked second permissions (G4-1 #26)

Commands register `permission: 'take-order'` (or `clean-table`, `force-release-table-lock`). A second permission checked in the handler (`take-order-anywhere`, `force-release-table-lock`) passes only with an `allowed` grant whose scope covers every table named; a `requires_approval` grant counts as **denied** (no approval flow for these in the pilot). Scope checks run last (C8).

---

## §4. Contracts

### 4.1 Consumes

| From | What | Used for |
|---|---|---|
| 00 | registry, writer, projections, tick, catch-up, audiences, `StaffDirectory`, `staff_sessions`, `clock`, `ids` | everything |
| 01a | snapshot `floors[]`, `tables[]`; **`zones[]`, `tables[].zone_id`** (A-1); `engine_settings.table_lock_ttl_ms` | map, zones, tick |
| 01b | `resolve`, `floorsOf`, `teamOf`; **`assignedOrderTaker(table_id)`** (B-2) | §3.2, §3.5, §3.6 |
| 01d | `defineAlertKind`, `alerts.raise`, `alerts.byDedupeKey`, `alerts.close`, `registerTargetResolver` | §3.8, §3.9, §3.13 |
| 02b | events `OrderPlaced` (its 03a v1 schema: a `dine_in` order names its seating through `table_key = 'dine_in:' + seating_id`, T21, Q-2; other order types are ignored by the fold), `OrderLinesAdded`, `ItemRemoved`, `OrderCancelled { order_id }`, 02b's edit events (activity, §3.3); `ItemServed` (03a schema, stream `order`/`order_id`); **`seatingTotals(db, seating_id) → { total_minor }`** (1 statement; until 02b exists, `amount` is left out) | folds, handover card |
| 05 | `BillClosed { seating_id }` = ⚠️ Changed by 05 (row T-2, K-3): **the bill's last split** closed (row To 05) | NEEDS_CLEANING |
| 04 | `registerMergeGuard((db, { seating_ids, order_ids? }) → { blocked, order_item_ids })`; unregistered → never blocked ⚠️ Changed by 05 (row T-1): `registerMergeGuard` appends to an ordered list (04 first, then 05); a guard returns `{ code: ErrorCode, details } \| null` (04's maps to today's `MERGE_BLOCKED_BY_VOID { order_item_ids }`, unchanged); `MergeTables` and `SplitSeating` throw the first non-null result; none registered → never blocked | merge, split |

### 4.2 Exposes

| Export | Shape | Statements | Used by |
|---|---|---|---|
| `tableOwners(db, table_ids[])` | **`Map<table_id, staff_id>`** = holder of the table's open seating (03a's type, unchanged; G4-1 #8) | 1 | 03a (as specified), 04 |
| `holdersOfOrders(db, order_ids[])` | `Map<order_id, staff_id>` = holder of the order's seating now (through `seating_orders`, after moves, merges, splits) | 1 | 03a slip receivers (R26 row Q-1) |
| `seatingOf(db, table_id)` | `{ seating_id, primary_table_id, table_ids[], state, holder_staff_id } \| null` | 1 | 02b, 05 |
| `currentTableOf(db, order_ids[])` | `Map<order_id, { seating_id, primary_table_id, table_ids[] }>` | 1 | 02b edits, 03b, 05 |
| `requireLock(tx, { table_id, seating_id }, ctx)` | throws `TABLE_SEATING_CHANGED` (no seating, or another), `TABLE_NEEDS_CLEANING`, `TABLE_ALREADY_LOCKED`. **Holder = actor:** held by (actor, device) → nothing; free → `[TableLocked]`; same actor other device → `[TableLocked { replaced_device_id }]`. **Holder ≠ actor:** needs `take-order-anywhere` (§3.15, else `403 PERMISSION_DENIED`); held by (actor, device) → nothing; **free → nothing, the lock is not taken** (an old holder's draft never re-locks someone else's table, G4-3 #2); held by another → `TABLE_ALREADY_LOCKED`. ⚠️ Changed by 02b v1.0 (P-1b): with `ctx.queued` (a replay with `X-Queued-At`, 00 v1.8) a **free** lock is never taken, holder or not — the submit proceeds without it. ⚠️ Changed by v1.1.3: with `ctx.queued` **no lock is taken or moved**: a free lock stays free and the caller's lock stays on his other device (no `TableLocked { replaced_device_id }`); a lock held by another staff still gives `TABLE_ALREADY_LOCKED`. ⚠️ Changed by 05 (row T-3): `requireLock(…, { allowBillClosed: true })` — passed by `SubmitOrder` only — no longer refuses a NEEDS_CLEANING seating with `TABLE_NEEDS_CLEANING`; `OpenTable`, merge and handover keep it. Only a **live** submit gets it (`ctx.queuedAt === null`, 05 H2-13): a queued replay keeps `TABLE_NEEDS_CLEANING` (the client queue log shows "bill closed — send again?"; a fresh resend is accepted and opens a new bill). A submit naming a cleaned seating keeps `TABLE_SEATING_CHANGED` (T18). `readOrder` adds `seating_state` (same statement) and `RemoveItems` skips the lock when it is `CLOSED` ⚠️ Changed by 05 (row T-3, R-39): **only the lock is skipped, the authorisation is not.** `requireLockHolder(ctx, { table_id, holder_staff_id })` (a separate export, "authorise only, no lock"; 0 statements: the holder comes from `readOrder`, the grants from the directory) is called by `RemoveItems` only, and only when `readOrder.seating_state` is `CLOSED` (a corrections-only reopen, 05 H2-27); an open seating takes the normal path above, unchanged. In this mode `requireLock` applies the **same holder rule** as above to the seating's `holder_staff_id`: **holder = actor** → nothing; **holder ≠ actor** → needs `take-order-anywhere` (§3.15; an `allowed` grant whose scope covers the floor of the seating's `primary_table_id`; a `requires_approval` grant counts as denied), else `403 PERMISSION_DENIED { reason: 'not_holder' }`, the same 403 as on an open seating. Scope is judged as for an open seating (the command's own `take-order` scope check, C8, unchanged). It **never** writes (no `TableLocked`, no `TableLockReleased`, no lock draft of any kind), never reads `table_locks`, and so never answers `TABLE_ALREADY_LOCKED`, `TABLE_NEEDS_CLEANING` or `TABLE_SEATING_CHANGED`; it returns an empty draft list. Its statement count is the one 05 plan row P0.11 measures; no number is fixed here | 1 | 02b submit and edits |
| `zoneOf(table_id)` | `{ floor_id, zone_id \| null, zone_order_taker_staff_id \| null }` | 0 | 01d resolver, 02b |
| `registerTileMarks(fn)`, `resetTileMarks()` (`tables/tile-marks.ts`) ⚠️ Changed by 05 (row T-4) | `type TileMarks = { reopened: boolean; check_printed_at: number \| null }`; `fn(db, seating_ids: string[]) → Map<seating_id, TileMarks>`. Startup only (before listen, like `registerMergeGuard`); **appends** to an ordered list (registration order); `resetTileMarks()` for tests. `tileMarksOf(db, seating_ids)` asks every registered `fn` once and combines per seating: `reopened` = any `true`, `check_printed_at` = the largest non-null; a seating absent from every map → `{ reopened: false, check_printed_at: null }`; an empty `seating_ids` asks nothing. 02a never reads another module's tables: the registered `fn` is the other module's code | 0 with none; 1 per registered `fn` (each answers the whole list in 1 statement) | 05 (registers; row T-4) |
| Resolver `table_team` | `fn(tx, targets[])` for `{ kind: 'table_team', table_id, depth?: 'owner' \| 'direct' }` (missing depth normalised to `direct` before keying) → per target `{ staff_ids, device_ids: [], owner_staff_id }`: `owner` → `[holder]`; `direct` → `W ∪ {holder}` (§3.5); directory through `alertDirectoryOf(tx)` (`alerts/raise.ts:90`) | 1 (`UNION ALL` of open seatings of the targets and the branch's live staff sessions, `staff_sessions_active`) | 01d (D-1) |
| Resolver `zone_order_taker` | per target `{ staff_ids: [zone assignee] }` | 0 | 01d |
| `openSeatingForSubmit(tx, { table_id, party_size, staff_id, device_id })` ⚠️ Changed by v1.1.14 (DN-G2) | `{ seating_id, primary_table_id, drafts }` — FREE and not archived → drafts `TableOpened { table_id, seating_id, holder_staff_id, party_size }` + `TableLocked`; NEEDS_CLEANING → throws `TABLE_NEEDS_CLEANING`; another open seating → `TABLE_NOT_FREE`; unknown / archived → `TABLE_NOT_FOUND`. The caller appends the drafts **before** `OrderPlaced` (02b §3.2 step 10), so the `tables` projection sees the seating when it folds `OrderPlaced` (T19). Never called on a queued command. | 1 (seating + lock of the table, the same read as §6.1 step 1) | 02b `SubmitOrder` |
| Events, projections, kinds, queries, catch-up | §6.19, §5, §6.14–6.15, §6.17–6.18 | — | all |

### 4.3 Requirements carried to other modules

| To | Requirement |
|---|---|
| 02b | For `dine_in`, `OrderPlaced.table_key = 'dine_in:' + seating_id` (T21, Q-2; no new field in 03a's v1 schema); submit and every order edit call `requireLock` with the seating the screen showed (⚠️ Changed by 02b v1.0 (P-1e): only `SubmitOrder` and `RemoveItems` call it; serve, release, boost, return, comp, weight and zone stock never need the lock, 02b O9); edits resolve the table by `currentTableOf(order_id)`; write `OrderCancelled { order_id }` when no live line is left; expose `seatingTotals`; the device queue accepts `RequestBill`, `CleanTable`, `CallWaiter` with their `seating_id` and records a drop on `TABLE_SEATING_CHANGED`; no other 02a command is queued; 02b's approval adds its edit event types to 02a §3.3 through an 02a version bump (P-1; ⚠️ done in v1.1). |
| 03a | Slip receivers for `dine_in` groups: the holder of the group's **oldest** order, from `holdersOfOrders(order_ids of the group)` (Q-1; matches 03a:479's oldest-order subject). The slip card's table label (`display.table_code`) comes from `currentTableOf(order_ids)`, never from `table_key` (`'dine_in:' + seating_id` since T21 / Q-2; G4-3 #7). |
| 03b | Show the current table (`currentTableOf`, "T4 + T5"); Ready to serve with `{ kind: 'table_team', table_id, depth: 'direct' }`; **on `TableMoved`, `TablesMerged`, `SeatingSplit` close and re-raise the seating's open Ready-to-serve alerts on its current primary table**, since 01d re-resolves a frozen `table_id` at every step (`alerts/targets.ts:222-235`; G4-3 #12). |
| 04 | Register `registerMergeGuard`; rejected-void notice with `depth: 'owner'`. |
| 05 | Bill per seating; write `BillClosed { seating_id }` only when ⚠️ Changed by 05 (row T-2, K-3): **the bill's last split** closes (split bills, G4-1 #32): `BillClosed` is written at a bill's last close while the seating is open and holds no other open bill (a full-edit re-close writes it again; ⚠️ Changed in 05 v0.3 (H1-10 + S-9, owner R2)); fold `TablesMerged` / `SeatingSplit` for bills already opened; ~~reprint after `bill_requested_at` is cleared.~~ ⚠️ Changed by v1.1.14 (R7-4, DN-G5): struck — the ask no longer clears on a new round, and nothing prints from the ask (§6.12). ⚠️ Changed by 05 (row T-4): register one `registerTileMarks` reader (1 statement over its own tables) and append `TableMarksChanged { seating_id }` (§6.19) in the transaction of each event that changes a mark of an open seating and is not already a table frame. |

### 4.4 Shared types

Event schemas in `packages/events/src/events/table/*.ts`; `TableState` in `@pos/domain`. *(02p task 0, n-2: was `@pos/events/src/tables/*.ts`; the path of 02p §10 Acceptance.)*

### 4.5 Changes to other specs (R26) — **Applied 2026-11-07** (Foundation v1.10 F-1–F-3; 01a v2.2 A-1; 01b v1.6 B-1–B-3; 01d v1.2 D-1–D-3; 03a v1.1 Q-1, Q-2; README R-1). P-1 stays open until 02b is approved.

| Row | Target | Change |
|---|---|---|
| F-1 | Foundation §4.3 | "serialises all `OpenTable` commands"; FREE → SEATED inside `OpenTable` (T3); the lock belongs to (staff, device) and moves to the same staff's other device (T7, T15). |
| F-2 | Foundation §4.3 D51 | "the role's idle TTL (01b; Order taker 15 min)" instead of "5 min" (R21). |
| F-3 | Foundation §6.2 | Append the §9 codes. |
| Q-1 | **03a §3.8 / §6.2a** | `dine_in` slip receivers: the holder of the group's **oldest** order (`placed_at` in 03a's state), read with `holdersOfOrders(db, order_ids)` (1 statement) instead of `tableOwners` over `table_key`; the tie test is 03a's. Groups stay per `table_key` (`'dine_in:' + seating_id`, T21 and Q-2); the card's table label from `currentTableOf`. `tableOwners` stays as 03a specified. |
| Q-2 | **03a §3.2 (03a:241)** | **Table key for `dine_in`:** `'dine_in:' + seating_id` (the seating from 02a, supplied by 02b on `OrderPlaced`), instead of `'dine_in:' + table_id`. Other order types unchanged (`car_number`, `order_id`). Effect in 03a: none in code beyond the key's origin (03a groups and dedupes by whatever `table_key` 02 sends, 03a:476); 03a's tests that build `dine_in` keys from a table id use a seating id. Prevents an order the 02a fold cannot place (N-1) and two parties in one slip group (G4-2 #5). |
| A-1 | 01a | `zones` (`zone_id`, `branch_id`, `floor_id`, `name` 1–40, `sort_order`, `archived_at`; unique active name per floor), nullable `tables.zone_id` (same floor; archiving a zone nulls its tables' `zone_id` in the same transaction); cloud migration `NNNN_zones.sql`, **next free number at build time**; admin routes (C1–C9, `Idempotency-Key` on create); **snapshot schema 4**, breaking — **ships in the same release as 03a's V3, before the pilot (R29); fixtures move V3 → V4 once**; sync bound +1. |
| B-1 | 01b | `take-order` (group `orders`, scopes `branch`, `my_floors`; default Owner, Manager, Order taker, Cashier) and `clean-table` (group `orders`, `branch`; default Owner, Manager, Order taker, Waiter, Cashier), by `default_key`; R29 re-seed. |
| B-2 | 01b | Staff form "Assigned tables": `assigned_zone_ids[]`, `assigned_table_ids[]` per branch; one person per zone and per table (`422 CONFIG_REFERENCE_INVALID { reason: 'already_assigned', staff_id }`); directory v3 additive; `StaffDirectory.assignedOrderTaker(table_id)` (§3.6); cloud migration `NNNN_assignments.sql`, next free number at build time. |
| B-3 | 01b §3.3 | `own_tables` = seatings the person holds (T8); 01b:352 text corrected. |
| D-1 | **01d §3.4.2, §4.2 and `alerts/targets.ts`** | For `table_team`: (a) a missing `depth` is normalised to `direct`, then `targetKey` includes it (`table_team:<table_id>:<depth>`); (b) `resolveTarget` uses the resolver's `staff_ids` as the full recipient set for both depths and no longer adds `teamOf(owners)` (AD-51 reversed for this kind; `targets.ts:411-414`), **still applying the presence filter** (`targets.ts:414`); (c) the absent-owner marker and zone-order-taker fallback use the resolver's `owner_staff_id` (`targets.ts:361-370`); (d) **type change:** `ResolvedTarget` (`targets.ts:57-60`) and 01d §4.2's resolver type gain an optional `owner_staff_id`; (e) resolvers read the directory through `alertDirectoryOf(tx)`. Tests: one batch with `owner` + `direct` for one table → two lists; marker once per holder; missing depth = `direct`. 01d:721's `tableOwner` reads `tableOwners`. |
| D-2 | 01d §4.4 | "Served card" moves to 03b. |
| D-3 | 01d §3.5, `alerts/targets.ts:357` | New optional kind flag `skip_requester: boolean` (default false): when true, the requester is left out of **every** set of every step (today only `answerer` entries skip him). `call_waiter` sets it. Startup error: `skip_requester` on a request kind (requests already skip). |
| P-1 | **02a (this spec)** | ⚠️ **Done in v1.1** (02b v1.0 P-1–P-1f). When 02b is approved, its edit event types are added to §3.3's activity list and §5's consumed events by an 02a version bump, with replay identity re-proven (test 9). |
| R-1 | README | Module map: 02 → 02a (this spec) + 02b; split as a README decision; carried row "01a §6.5 archived table stays billable". |

### 4.6 Carried rows "To 02" after the split (README:160–228)

| README row | Owner | Where |
|---|---|---|
| :160 queued commands after session end (M19, MQ6) | 02b | owner Q8: auto-send in the original name; 02a's queued commands carry `seating_id` (T18) |
| :161 Capacitor LAN transport (MQ7) | 02b + 9b | — |
| :173 pair-page resume (00 N3) | **02a** | §8 Login |
| :174 polled queries not activity (M59) | 02a + 02b | §6.17, §6.18 |
| :176 client stack | 02a + 02b | §8 |
| :177 R5, R14, R15 client rules | 02a + 02b | §8 |
| :178–179, 01a §4.4 rows, :198–202 | 02b | — |
| :183 default grants by `default_key` | **02a** | B-1 |
| :184 Order taker ≠ Waiter | **02a** | B-1 |
| :190 handover with acceptance (R23) | **02a** | §3.8, §3.10–§3.12 |
| :212 stale-save pattern | none | no versioned form in 02a |
| :216 01d To 02 | **02a**: resolvers, handover, call waiter; Served card → 03b (D-2); `order` audience, comp → 02b | §4.2, §6.14–6.16 |
| :218 comp kind | 02b + 05 | — |
| :220 01d data gaps | 02b / 01e | — |
| :228 03a To 02 #2, #6 | **02a** | §3.4, §4.2 |
| :228 03a To 02 #1, #3–#5, #7–#9 | 02b | — |
| 01a §6.5 archived table | 02a + 02b + 05 | §3.14 |

---

## §5. Data model (hub SQLite)

Migration `apps/hub/src/db/migrations/NNNN_tables.sql`, **next free number at build time**.

```sql
CREATE TABLE seatings (
  seating_id        TEXT PRIMARY KEY,
  primary_table_id  TEXT NOT NULL,
  state             TEXT NOT NULL CHECK (state IN
                      ('SEATED','ORDERED','FOOD_ON_TABLE','BILL_REQUESTED','NEEDS_CLEANING','CLOSED')),
  holder_staff_id   TEXT NOT NULL,
  party_size        INTEGER,
  opened_at         INTEGER NOT NULL,
  bill_requested_at INTEGER,
  bill_closed       INTEGER NOT NULL DEFAULT 0 CHECK (bill_closed IN (0,1)),  -- sticky NEEDS_CLEANING
  closed_at         INTEGER,
  close_reason      TEXT CHECK (close_reason IN ('cleaned','left_without_order','merged'))
);
CREATE INDEX seatings_open ON seatings (state) WHERE state <> 'CLOSED';         -- table-map, catch-up

CREATE TABLE seating_tables (                     -- tables of OPEN seatings only
  table_id   TEXT PRIMARY KEY,                    -- one open seating per table (T2)
  seating_id TEXT NOT NULL,
  joined_at  INTEGER NOT NULL
);
CREATE INDEX seating_tables_seating ON seating_tables (seating_id);           -- merge, split, close

CREATE TABLE seating_orders (
  order_id   TEXT PRIMARY KEY,
  seating_id TEXT NOT NULL,
  served_any INTEGER NOT NULL DEFAULT 0 CHECK (served_any IN (0,1)),
  has_food   INTEGER NOT NULL DEFAULT 1 CHECK (has_food IN (0,1)),          -- ⚠️ Changed by 02b v1.0 (P-1d): from OrderPlaced.has_food
  cancelled  INTEGER NOT NULL DEFAULT 0 CHECK (cancelled IN (0,1))            -- fold of 02b's OrderCancelled
);
CREATE INDEX seating_orders_seating ON seating_orders (seating_id);           -- state, merge, split, counts, holdersOfOrders

CREATE TABLE table_locks (                        -- F §4.3; one per seating, keyed by its primary table
  table_id         TEXT PRIMARY KEY,
  seating_id       TEXT NOT NULL,
  staff_id         TEXT NOT NULL,
  device_id        TEXT NOT NULL,
  locked_at        INTEGER NOT NULL,
  last_activity_at INTEGER NOT NULL,
  last_touch_at    INTEGER                        -- NULL until the first TableLockTouched (D61, G4-1 #27)
);
CREATE INDEX table_locks_seating ON table_locks (seating_id);                 -- activity fold by seating
```

- **One projection `tables`** (T19) writes `seatings`, `seating_tables`, `seating_orders` and `table_locks`, with `reset`; it consumes every §6.19 event, `OrderPlaced` (only `order_type = 'dine_in'`, seating = `table_key` without its `dine_in:` prefix, if that is an open seating; others ignored), `OrderLinesAdded`, `ItemRemoved`, `OrderCancelled`, 02b's edit events (P-1), `ItemServed` (by `stream_id` = `order_id`), `BillClosed`. **Only 02a writes these tables.** ⚠️ Changed by 05 (row T-3): it also consumes `SeatingReopened` and `BillClosedEmpty` (§3.1). ⚠️ Changed by 05 (row T-4): `TableMarksChanged` changes **no** 02a row (the projection skips it; replay identity unchanged, test 9); it exists only as a frame that makes clients re-read `table-map`.
  ⚠️ Changed by 02b v1.0 (P-1, P-1c, P-1d): the edit events are `LineWeightSet`, `LineComped` (activity only), `OrderFoodServed`, `OrderFoodCleared` (state); `ItemServed` is no longer folded for `served_any`. 02b reads `seating_orders` and `seatings` read-only for its joins (`seating-orders`, `seatingTotals`); it never writes them.
- The tick reads `staff_sessions` (00's) read-only.
- Times are `recorded_at`.

---

## §6. Commands, events and queries

**Common rules.** `POST /commands/:name`, `sessionKind: 'device'`, staff session, D32 idempotency, no PIN. Responses are `200 { data: { command_id, event_ids, result } }` (00); only `result` is listed below. Every command on an open seating carries **`seating_id`** (the one shown); a different current seating → `409 TABLE_SEATING_CHANGED { table_id, seating_id }` (T18); a table with no seating, or another one, while a `seating_id` was given → `409 TABLE_SEATING_CHANGED` (so a queued command for a cleaned table is dropped, G4-2 #11); no seating and no `seating_id` given → `409 TABLE_NOT_OPEN`. Statement counts below exclude 01d's own bounds where named. Archived tables per §3.14. Second permissions per §3.15. Scope checks last (C8, `403 PERMISSION_DENIED { reason: 'outside_scope', table_ids }`).

### 6.1 `OpenTable`

| | |
|---|---|
| Permission | `take-order` (+ `take-order-anywhere` when holder ≠ caller) |
| Payload | `{ table_id, seating_id?: string, party_size?: int 1–50 }` |
| Script | 1. read seating and lock of the table (1 statement); 2. no seating: a `seating_id` was given → `409 TABLE_SEATING_CHANGED` (stale tile, G4-3 #9); archived → 404; else `TableOpened` + `TableLocked`; 3. seating: `seating_id` given and ≠ → 409 `TABLE_SEATING_CHANGED`; NEEDS_CLEANING → 409; holder ≠ caller → second permission; lock by (caller, device) → `result: { opened: false }`; lock by caller elsewhere → `TableLocked { replaced_device_id }`; lock by other staff → `TABLE_ALREADY_LOCKED`; no lock → `TableLocked`; 4. scope |
| Result | `{ seating_id, primary_table_id, opened: boolean, holder_staff_id }` |

### 6.2 `TouchTableLock` (D61)

`{ table_id, seating_id }`; `take-order`. Lock not (caller, device) → `409 TABLE_LOCK_NOT_HELD`; `last_touch_at` set and `now − last_touch_at < 50 000` → `result: { touched: false }`; else `TableLockTouched`.

### 6.3 `ReleaseTableLock`

`{ table_id, seating_id }`; `take-order`. Not (caller, device) → `result: { released: false }`; else `TableLockReleased { reason: 'released' }`.

### 6.4 `ForceReleaseTableLock`

`{ table_id, seating_id, reason: 1–120 }`; `force-release-table-lock`. No lock → `{ released: false }`; else `TableLockReleased { reason: 'force', by_staff_id, note }`; scope.

### 6.5 Tick `table_locks`

§3.4. `actor_id = null`, `device_id = 'hub'`.

### 6.6 `TakeOverTable`

| | |
|---|---|
| Permission | `take-order` |
| Payload | `{ table_id, seating_id }` |
| Script | 1. seating checks (T18); NEEDS_CLEANING → 409; 2. seating's assignee ≠ caller → `403 PERMISSION_DENIED { reason: 'not_assigned', assigned_staff_id }` (G4-1 #24: config, not state); 3. holder = caller → `{ changed: false }`; 4. `TableHolderChanged { reason: 'take_over' }` (+ `TableLockReleased { holder_changed }`, T20); 5. `closeHandover`; 6. scope |
| Statements | 1 (seating + lock) + 1 `byDedupeKey` + `alerts.close` bound |

### 6.7 `RequestTableHandover`

| | |
|---|---|
| Permission | `take-order`; non-holder sender needs `force-release-table-lock` (§3.15) |
| Payload | `{ table_id, seating_id, to_staff_id, note?: ≤ 120 }` (⚠️ Changed by v1.1.4: `note` is accepted and validated but **not stored and not shown** — `table_handover`'s `values_schema` has no note field. Carrying it to the receiver's card needs a schema change and is left to a later bump; AD-18) |
| Script | 1. seating checks; NEEDS_CLEANING → 409; 2. sender rule → `403 PERMISSION_DENIED { reason: 'not_holder' }`; 3. receiver: `to_staff_id` = holder → `422 HANDOVER_TARGET_INVALID { reason: 'is_holder' }`; = sender → `{ reason: 'is_requester' }`; no `take-order` covering the floor → `{ reason: 'no_permission' }` / `'outside_scope'`; inactive or no live session → `409 HANDOVER_TARGET_UNAVAILABLE { reason: 'inactive' \| 'not_working' }`; 4. `alerts.raise(ctx, { kind: 'table_handover', subject: { stream_type: 'table', stream_id: primary_table_id }, target: { kind: 'person', staff_id: to_staff_id }, values: { table_id, seating_id, from_staff_id: holder }, display, details, dedupe_key: 'table_handover:' + seating_id, requester_staff_id: caller, request: { receiver_staff_id: to_staff_id } })`; `deduped` → `409 TABLE_HANDOVER_PENDING { alert_id, to_staff_id }`; 5. scope |
| Result | `{ alert_id }` |
| Statements | 1 (seating + lock) + 1 (receiver's live session) + 1 `seatingTotals` + `alerts.raise` bound |

### 6.8 `ForceMoveTable`

`{ table_id, seating_id, to_staff_id, reason: 1–120 }`; `force-release-table-lock`. Seating checks; NEEDS_CLEANING → 409; `to_staff_id` = holder → `{ changed: false }`; receiver checks as 6.7 step 3 (minus `is_requester`: a manager may move a table to himself); `TableHolderChanged { reason: 'force_move', note }` (+ `TableLockReleased { holder_changed }`, T20); statements: 1 + 1 (receiver session) + 1 `byDedupeKey` + close bound; `closeHandover`; scope.

### 6.9 `MoveTable`

`{ from_table_id, seating_id, to_table_id, reason?: 1–120 }`; `take-order` (holder; else `force-release-table-lock`). Seating checks; > 1 table → `409 TABLE_MERGED`; `to` has a seating → `409 TABLE_NOT_FREE`; `to` archived → 404; R23 rule §3.10 → `403 PERMISSION_DENIED { reason: 'other_owner' }`; lock by other (staff, device) → `TABLE_ALREADY_LOCKED`; `TableMoved { seating_id, from_table_id, to_table_id, by_staff_id, note }` (fold: primary and `seating_tables` → `to`, lock re-keyed); scope both tables. Pending handover closed `obsolete` (§3.8). Statements: 2 (seating + lock; target) + 1 `byDedupeKey` + close bound. Result `{ primary_table_id }`.

### 6.10 `MergeTables`

`{ into_table_id, into_seating_id, table_id, table_seating_id: string | null }`; `take-order`. **Permission sentence (same in §12.2):** the caller is `S`'s holder; any table of either side assigned to someone other than the caller, or `S2` held by someone else, also needs `force-release-table-lock` (§3.11); a non-holder caller needs `force-release-table-lock` (§3.15). Checks per §3.11 (`TABLE_SEATING_CHANGED`; NEEDS_CLEANING; `TABLE_ALREADY_LOCKED`; `MERGE_BLOCKED_BY_VOID`; `403 other_owner`; ⚠️ Changed by 05 (row T-1): the first non-null guard result in list order, so `BILL_HAS_PAYMENTS` too; `MERGE_OTHER_FLOOR` (§3.11, ⚠️ Changed by v1.1.14, DN-G16; statements unchanged, the floor comes from the config in memory)); `TablesMerged { into_seating_id, into_table_id, table_ids, absorbed_seating_id, order_ids, by_staff_id }`; pending handovers of `S` and `S2`: 2 `byDedupeKey` + one `alerts.closeMany`; scope all tables. Result `{ seating_id, table_ids }`. Statements: 3 reads + guard + 2 + `closeMany` bound.

### 6.11 `SplitSeating`

`{ from_table_id, seating_id, to_table_id, order_ids: string[] (set, C1, ≤ 50) }`; `take-order` (holder; else force; target assigned to someone other than the caller → force, §3.12). Checks per §3.12 incl. a lock on `S` by another (staff, device) → `TABLE_ALREADY_LOCKED` (⚠️ Changed by 05 (row T-1): and the first non-null guard result, so `BILL_HAS_PAYMENTS` too); `SeatingSplit { from_seating_id, new_seating_id: string | null, to_table_id, order_ids, by_staff_id }` (`null` = detach); `closeHandover(S)`; scope. Result `{ new_seating_id }`. Statements: 3 reads + guard + 1 `byDedupeKey` + close bound.

### 6.12 `RequestBill`

`{ table_id, seating_id }`; `take-order`. §3.13; `BillRequested { seating_id, table_id, by_staff_id }`; scope. ~~⚠️ Changed by 05 (row T-2, G1-10): 05 prints the check bill from `BillRequested` at the zone / floor bill printer.~~ **⚠️ Changed by v1.1.14 (R7-4: RequestBill never prints; lead ruling R7-4 / R6-15, desk QA7; owner 2026-12-03 ruling C-2; DN-G5).** Only 05's `PrintCheckBill` prints a check bill. 05's live-only reaction to `BillRequested` (05 §6.4) is removed by the desk lane (05 v1.0.59).

### 6.13 `CleanTable`

`{ table_id, seating_id, unserved_ok?: true }` (⚠️ Changed by v1.1.18 DN-49: `unserved_ok` additive); `clean-table`. §3.13; `TableCleaned { seating_id, table_ids, reason, by_staff_id }`; open `table_handover` and `call_waiter` of the seating: 2 `byDedupeKey` + one `alerts.closeMany` (`obsolete`). Statements: 1 + 2 + `closeMany` bound.

### 6.14 `CallWaiter` and kind `call_waiter`

> ⚠️ Changed by 08 v1.4.2 (row call-waiter statement pin, AD-12 / AD-40): a `CallWaiter` append costs **49** statements = pre-08c 46 + 3 checkpoint `UPDATE`s (`sale_cost`, `table_ordering`, `inventory`; 00 M48). A new projection adds 1 and says so.

`{ table_id, seating_id, chip?: 'water' | 'clear' | 'come' | 'other' }`; `take-order`. `alerts.raise(ctx, { kind: 'call_waiter', subject: { stream_type: 'table', stream_id: primary_table_id }, target: { kind: 'table_team', table_id, depth: 'direct' }, values: { table_id, seating_id, chip }, display, dedupe_key: 'call_waiter:' + seating_id, requester_staff_id: caller })`; `deduped` → `result: { alert_id, repeated: true }`; else `result: { alert_id, repeated: false, recipients: n }`.

⚠️ Changed by 02a v1.1.6 (owner ruling 2026-11-12, Q-12): `display` = `{ table_code, requester_name: <caller's display name>, kind_label_key }` (lock-safe, 01d §3.12; no schema change) → "F4 · Call · Ali". The `chip` stays in `values` only and is **not shown** on the card or the lock line (no `details_schema`; the client's "Needs you" line shows no chip). Was: `display` without `requester_name`.

```typescript
defineAlertKind({
  kind: 'call_waiter', family: 'action', subject: 'table',
  steps: [{ at: { ms: 0 }, to: [{ target: 'raised_target', set: 'recipient' }] }],
  closes_on: { after_ms: 300_000 },          // not 'seen' (single-recipient rule, AD-107; G4-1 #7)
  values_schema: z.object({ table_id: z.string().min(1), seating_id: z.string().min(1),
                            chip: z.enum(['water','clear','come','other']).optional() }),
  details_schema: null, lead_fallback: true, expires_at_day_close: true, silent: false,
  skip_requester: true,                       // D-3: the caller's own tablet does not ring
  labels: { card: 'alert.call_waiter.card', lock: 'alert.call_waiter.lock' },
  request: null,
});
```

⚠️ Changed by 01d v1.3 (L-4a): **Target** — `link: (v) => ({ type: 'table', table_id: v.table_id, seating_id: v.seating_id })`. A tap opens the seating's table sheet and glows it. If the seating was absorbed by `MergeTables` (closed `merged`), the target resolves to the seating that now holds `table_id`, provided that seating opened no later than the alert was raised. Otherwise it shows "This item is no longer open." (01d v1.3 §3.13.1 row 4, §3.13.3).

### 6.15 Kind `table_handover`

```typescript
defineAlertKind({
  kind: 'table_handover', family: 'action', subject: 'table',
  steps: [
    { at: { ms: 0 },       to: [{ target: 'raised_target',  set: 'answerer' }] },
    { at: { ms: 60_000 },  to: [{ target: 'raised_target',  set: 'answerer' }] },   // remind (A14)
    { at: { ms: 120_000 }, to: [{ target: { kind: 'requester_lead' }, set: 'informed' }] },   // sender's lead (G0-1)
  ],
  closes_on: 'owner',                          // 02a closes it 'obsolete' (§3.9); requests never expire
  values_schema: z.object({ table_id: z.string().min(1), seating_id: z.string().min(1), from_staff_id: z.string().min(1) }),
  details_schema: AlertDetailsBase.pick({ quantity: true, amount: true }),   // order count, running total (G4-1 #16)
  lead_fallback: false,
  expires_at_day_close: true,                  // required field; no effect on a request kind (01d:148)
  silent: false,
  labels: { card: 'alert.table_handover.card', lock: 'alert.table_handover.lock' },
  request: {
    answers: ['accept', 'decline'],
    right: { mode: 'named' },
    needs_pin: 'never',
    apply(ctx, answer),                        // §3.8: accept → TableHolderChanged, or throw TABLE_HANDOVER_STALE; decline → []
    onWithdraw: () => [],
  },
});
```

⚠️ Changed by 01d v1.3 (L-4a): **Target** — `link: (v) => ({ type: 'table', table_id: v.table_id, seating_id: v.seating_id })`, with the same merge resolution as §6.14; its `request_result` links the same target (01d §3.13.1 rows 3, 14). The sender's `ResultCard` (§8 Banners) is unchanged.

### 6.16 Resolvers

`registerTargetResolver('table_team', tableTeam)` (§4.2; 1 statement); `registerTargetResolver('zone_order_taker', …)` (0 statements). Both batch-shaped; results keyed per D-1.

### 6.17 `GET /queries/table-map`

Staff session; `deviceTypes: ['tablet', 'phone', 'cashier_kiosk']`; `countsAsActivity: false`. Query `{ floor_id?: string }`. Result `{ as_of_seq, floors: [{ floor_id, name, archived, zones: [{ zone_id | null, name | null, tables: [{ table_id, name, seats, archived, state, seating_id | null, party_size | null, primary_table_id | null, joined_table_names, holder: { staff_id, name } | null, assignee: { staff_id, name } | null, lock: { staff_id, name, mine: boolean } | null, opened_at | null, bill_requested_at | null, live_order_count, reopened, check_printed_at | null }] }] }] }` (⚠️ Changed by 05 (row T-4): `reopened`, `check_printed_at`) — `mine` computed for the asking (staff, device); archived tables only while seated. ⚠️ Changed by v1.1.4 (AD-23, SG-4): every configured floor carries `archived: false`; seated tables absent from the config come last as one pseudo-floor `{ floor_id: '', name: null, archived: true, zones: [{ zone_id: null, name: null, tables }] }` (tile `name` = `table_id`, `seats: null`, `archived: true`); the client keys on `archived: true` and supplies the "Archived tables" label. It is sent even under a `floor_id` filter (its floor is unknown); an unknown `floor_id` returns no configured floor (only that group, when one exists). Statements: **3 + 1** (open seatings with tables; locks; live order counts; `last_seq`).

⚠️ Changed by 05 (row T-4): **tile marks.** After statement 1 the builder calls `tileMarksOf(db, open seating ids)` (§4.2) **once** for every open seating of the answer (not per tile, not per floor; skipped when there is none). Each seated tile carries `reopened: boolean` (the open seating's bill was reopened) and `check_printed_at: number | null` (Unix ms, like `bill_requested_at`: a check bill of the open seating was printed); a free tile and a seating absent from the answer carry `false` / `null`; with **no** registration every tile carries `false` / `null`. The meaning and the source of both are the registering module's (05 §6.4a); 02a shows them only. Statements: **3 + 1 with no registration; 4 + 1 with one** (+1 per registered reader). The catch-up part `tables` uses the same builder, so it carries the marks too.

⚠️ Changed by v1.1.13 (TQ1-3, D1-2): every tile also carries **`unserved_count: number`** (Σ units of the seating's unserved lines, §TQ1-1 — ⚠️ Changed by v1.1.15 (DN-21, P-2): food lines only, `is_food = 1`; 0 on a free tile) and **`food_pending: boolean`** (`state = 'NEEDS_CLEANING'` and `unserved_count > 0`, "Paid · food coming"). Read in statement 3 (grouped by seating), no extra statement.

⚠️ Changed by v1.1.14 (owner 2026-11-30 DINE, DN-G3): each seated tile also carries
- `next_promise_ms: number | null` — the earliest `promise_ms` of the seating's live, **not held**, not fully served orders (`EngineOrder.promise_ms`, memory, 0 statements); `null` when none.
  ⚠️ Changed by v1.1.29 (DN-87, QA21-14): the earliest round promise still owed — live, not held rounds of any bill with food still to cook (`nextFoodAt`).
- ⚠️ Changed by v1.1.29 (DN-86, QA21-4; additive, R29): `handed_units: number` (03b's reader: units handed over at the Pass, not served) and `cooking_rounds: number` (memory); `0` on a free tile.
- ⚠️ Changed by v1.1.31 (DN-94, QA23-1; additive, R29): `handed_item_ids: string[]` (03b's reader, the lines behind `handed_units`) and `counter_item_ids: string[]` (memory, the lines behind `counter_ready_units`); `[]` on a free tile. The sheet's With you / Served all / Ready at the Pass take these (DN-94).
- ⚠️ Changed by v1.1.32 (DN-98, QA24-4): `ready_lines` / `ready_units` = the seating's kitchen food done and waiting at the Pass, Ready tapped or not (`passReady`: statement 3's `food_ids`, engine stage `done`, not counter, not handed over; memory). The text below (open Ready, 03b's reader) is withdrawn.
- `ready_lines: int` — lines of the seating's orders that are in an **open Ready** at the Pass and not served. **02a never reads 03b's tables**: 03b provides it through the existing `registerTileMarks` reader list (§4.2, the 05 T-4 pattern; 03b v1.0.24 §D), asked once with every open seating id; with no 03b registration → `0`. Uses 03b v1.0.23's Pass readiness rule (KQ1-1, D1-13: Ready only when every fired line of the card is done).
- `late_min: int | null` — whole minutes the seating's most-late line is past its target, under 03a v1.2.16 EQ1-1 (§3.8): only an in-flight line (fired and not started, or COOKING) can be late; an unfired (planned or held), done / served / ended line, a counter-only station's line (EQ1-7) and a line waiting for a weight (EQ1-8) are never late. Memory, 0 statements. Shown to **every** reader (Q-17's "holder's own `slip_warning`" is replaced). `null` when not late.
- `held_orders: int` — count of the seating's live orders with `orders.held = 1` (02b S6b-3); joins the existing live-order-count statement (statement 3), **0 extra**.
- **Paid · food coming:** 02a v1.1.14 adds no field; §8 draws the tile from `food_pending` (v1.1.13 TQ1-3, §6.17: `state = 'NEEDS_CLEANING'` and `unserved_count > 0`) and `unserved_count` (v1.1.13 TQ1-3, §6.17: Σ units of the seating's unserved lines, TQ1-1 — live order, live units, `served_at IS NULL`, not zone-served, not a deal header, ⚠️ Changed by v1.1.15 (DN-21, P-2): **food lines only** (`is_food = 1`); `0` on a free tile) *(from unmerged fix lane — re-check after it merges)*.

⚠️ Changed by v1.1.14 (desk QA8 R8-14, DN-20): **`check_printed_at` (05's tile mark, T-4) is set only by a real Check bill print for the table's CURRENT open seating** — a `CheckBillPrinted` from the desk's Check bill, or later the tablet's Print check bill with the same `bill_ref` (desk-lead D3) — whose seating is the tile's `seating_id`. Paid (`BillClosed`), a bill ask (`BillRequested`), a reopen (`SeatingReopened`), a new seating (`TableOpened`, `open_table`) and a joined seating (`TablesMerged`: the absorbed seating's print is not carried) **never set it**; a seating that never had a real print carries `null`. The floor's "Check bill printed" chip shows only while it is non-null. (The mark is 05's: the reader keys it by the open seating it is asked with; a 05 row follows if 05's reader keys it otherwise.)

⚠️ Changed by v1.1.32 (DN-98): statement 3 also returns `food_ids`; 03b's reader answers `handed_units` / `handed_item_ids` only (still 1 statement); the counts below are unchanged.

A free tile carries `null` / `0`. **Statements: 3 + 1 with no tile-mark registration, + 1 per registered reader** (05's marks and 03b's `ready_lines` reader = 5 + 1 in a full hub; the base is v1.1.13's, which reads `unserved_count` in statement 3 with no extra statement). `next_promise_ms`, `late_min` are memory; `held_orders` joins statement 3. The catch-up part `tables` uses the same builder. Totals stay off the map.

### 6.18 `GET /queries/handover-candidates`

Staff session; `countsAsActivity: false`. Query `{ table_id }`. Result `{ staff: [{ staff_id, name, is_assignee, working, tables_held }] }` — `take-order` holders covering the floor, holder and caller excluded; working first. Statements: 2.

Catch-up part **`tables`**: the §6.17 builder for the socket's (staff, device).

### 6.19 Events (`table` stream, `schema_version` 1; **no session ids**, T7)

| Event | Stream | Payload | Fold |
|---|---|---|---|
| `TableOpened` | table | `{ table_id, seating_id, holder_staff_id, party_size: int \| null }` | seating SEATED, `seating_tables` |
| `TableLocked` | primary | `{ table_id, seating_id, staff_id, replaced_device_id?: string }` (device = envelope `device_id`) | upsert lock |
| `TableLockTouched` | primary | `{ table_id, seating_id }` | `last_touch_at`, activity |
| `TableLockReleased` | primary | `{ table_id, seating_id, staff_id, reason: 'released' \| 'force' \| 'session_expired' \| 'lock_ttl' \| 'holder_changed', by_staff_id?, note?, alert_id?: string }` (`alert_id` set when written by the handover `apply`, G4-3 #1) | delete lock |
| `TableHolderChanged` | primary | `{ table_id, seating_id, from_staff_id, to_staff_id, reason: 'take_over' \| 'handover' \| 'force_move', by_staff_id, alert_id?, note? }` | holder |
| `TableMoved` | from table | `{ seating_id, from_table_id, to_table_id, by_staff_id, note? }` | primary, tables, lock key |
| `TablesMerged` | into table | `{ into_seating_id, into_table_id, table_ids, absorbed_seating_id: string \| null, order_ids, by_staff_id }` | join / absorb, absorbed lock deleted |
| `SeatingSplit` | from table | `{ from_seating_id, new_seating_id: string \| null, to_table_id, order_ids, by_staff_id }` | new seating or detach |
| `BillRequested` | primary | `{ seating_id, table_id, by_staff_id }` | `bill_requested_at` |
| `TableCleaned` | primary | `{ seating_id, table_ids, reason: 'cleaned' \| 'left_without_order', by_staff_id }` | CLOSED, tables freed, lock deleted |
| `SeatingReopened` ⚠️ Changed by 05 (row T-3) | primary | `{ seating_id, bill_id, alert_id?: string }` (`alert_id` present when written by an approval `apply`, 05 H2-1; absent on the direct path) — written by 05's full-edit reopen of a **CLOSED** bill only (05 H2-27); `packages/events/src/events/table/SeatingReopened.v1.ts` | `bill_closed = 0` (only while state ≠ `CLOSED`), `bill_requested_at = NULL`, state re-fold (§3.1) |
| `TableMarksChanged` ⚠️ Changed by 05 (row T-4) | primary | `{ seating_id }` — **ids only, no totals, no mark values** (`.strict()`); ⚠️ Changed by 05 (row T-4, R-43): **`{ seating_id, alert_id?: string }`** — `alert_id` optional and never `null` (like `SeatingReopened`), present when written by an approval `apply` (05's `reopen_bill`, 05 §6.13), absent on the direct paths, so the `apply`'s drafts pass 01d `checkAlertIds`; written by 05 (05 §6.29, row T-4) when a tile mark of an open seating may have changed; `packages/events/src/events/table/TableMarksChanged.v1.ts` | none: no 02a row changes; clients re-read `table-map` (§8) |

**Audiences:** every event to staff sockets and cashier kiosks of the branch (ids only, no totals); `TableMoved`, `TablesMerged`, `SeatingSplit` also to KDS stations. ⚠️ Changed by 05 (row T-3, H2-7): `SeatingReopened` and `BillClosed` join `TABLE_EVENT_TYPES` (staff sockets + cashier kiosks); so does 05's `BillClosedEmpty`. ⚠️ Changed by 05 (row T-4): `TableMarksChanged` joins `TABLE_EVENT_TYPES` and goes to staff sockets and cashier kiosks of the branch (the table audiences), **not** to KDS stations.

**Size:** 13 commands (6.1–6.4, 6.6–6.14) + 1 tick + 2 kinds + 2 queries + 1 catch-up. (⚠️ Changed by 05 (row T-4): + 1 hook list, `registerTileMarks`; no endpoint.)

---

## §7. Cross-cutting

| Item | Decision | Justification |
|---|---|---|
| Tick | idle = 1 indexed statement; pass = 1 read + 1 append | 500 ms loop, ~60 locks |
| Boot | projections replay from checkpoint (00 M48); nothing else | lock state is events only (T7) |
| Performance | `table-map` p99 < 50 ms at 80 tables / 40 seatings; `OpenTable` p99 < 30 ms | first tap of every order |
| Logs | `table_id`, `seating_id`, `command_type`, `reason`; no names, no totals | disputes without money leaks |
| Rate limits | none beyond D61 and the two dedupe keys | ≤ 10 devices per branch |
| Privacy | no session ids in events (T7); the running total only on the receiver's handover card | 00 keeps sessions per socket |

---

## §8. Client contract (`apps/client`, 01d's `/staff/` entry, ui-kit only)

- **Login** (README:173, 00 N3): the staff entry starts from `GET /queries/staff-roster`; `401 DEVICE_TOKEN_INVALID` / `403 DEVICE_REVOKED` wipe the stored token and go to `/pair`. ⚠️ Changed by 02a v1.1.6 (owner ruling 2026-11-12, Q-13): the same codes from `staff-roster` **and a WS close `4403`** wipe the stored `token`, `device_id` and `device_type`, show "Pair again", then go to `/pair`; after approve / resume the 00 pair page sends non-KDS devices to `/staff/` (00 v1.9.1 §8.2). Was: `staff-roster` codes only, no redirect named.
- **Table map:** floor → zone tiles (icon + word, names, "T4 + T5", holder initials, assignee when ≠ holder, padlock + name, time open); filter "Mine". Every action sends the tile's `seating_id`.
  - ⚠️ Changed by 02a v1.1.6 (owner ruling 2026-11-12, Q-5): **refresh from live frames, no timer.** `catch_up` `tables` replaces the map; any table frame except `TableLockTouched`, any order frame of 02b's audiences (`orders/audiences.ts`) except the kitchen-progress frames `ItemStarted`, `ItemDone`, `ItemDoneUndone`, `FireDispatched` and `SlipWarned` (they change no tile; owner ruling 2026-11-12, Q-35), `BillClosed`, `SeatingReopened` (⚠️ Changed by 05 (row T-3, H2-7): the client map and table-view frame sets add `SeatingReopened` and `BillClosed`), `TableMarksChanged` (⚠️ Changed by 05 (row T-4): the client map frame list adds it; it is a table frame, so the table-view set may take it too but needs nothing from it), a socket reconnect and `visibilitychange` → visible each trigger one debounced (≈ 250 ms) `table-map` read; a reply whose `as_of_seq` is below the last frame `seq` seen is dropped. ⚠️ Changed by 05 (row T-3, H2-7): the hub side is the §6.19 audience (`SeatingReopened`, `BillClosed` and `BillClosedEmpty` join `TABLE_EVENT_TYPES`); was: no hub change, `BillClosed` without an audience until 05 registers one (AD-25). The design handoff's "refetch every 30 s" (`docs/design/handoff/02a/` CHANGES Q5, PROMPT step 4) is overridden; handoff files are not specs. Was: no refresh rule.
  - ⚠️ Changed by 02a v1.1.6 (owner ruling 2026-11-12, Q-17): tile flags only from data the device has — "late" from the holder's own open `slip_warning` rows (matched by `table_code`); "Waiting to send" once 02b's client queue exists; void waiting (04) and bill-paid time (05) not shown until those modules. Zone heading (Q-25): an assignee only when every tile of the zone has the same `assignee`; a tile whose assignee differs gets the hollow avatar. Was: not stated.
  - ⚠️ Changed by 05 (row T-4): **tile marks** — a small **Reopened** mark while `reopened`, and a small printer mark while `check_printed_at` is set (the table sheet may show the time); both per the design handoff (05 design brief 05-X01, `TableBillStates`); nothing shown when they are `false` / `null`.
  - ⚠️ Changed by v1.1.14 (owner 2026-11-30 DINE, DN-G15): **DN-G15 one tile per seating:** a seating with more than one table is drawn as **one wide tile** labelled by the 03b identifier rule (primary first: "T5 + T6"); the same label on the sheet, Needs you and every alert line. Needs you has one row per seating.
  - ⚠️ Changed by v1.1.14 (owner 2026-11-30 DINE, DN-G17): **DN-G17 headings:** section heading = the floor's `name`, then the zone `name` when not null ("Ground · Window"); a null zone never reads "No zone". The archived group keeps its own label.
  - ⚠️ Changed by v1.1.14 (owner 2026-11-30 DINE, DN-G3): **DN-G3 one number per tile:** code · guests (`party_size`) · state word · **one** number with its label, by priority: Late `late_min` → Ready `ready_lines` → Paid · food coming → Bill asked minutes (`bill_requested_at`) → Food `next_promise_ms` (clock time) → No order minutes (SEATED, `opened_at`). Naan waiting = an amber flag while `held_orders > 0`. Q-17's tile-flag rule is replaced: late comes from `late_min` for every reader.
  - ⚠️ Changed by v1.1.14 (owner 2026-12-03 ruling C-4, DN-G3): **DN-G3 / ruling C-4 Paid · food coming tile:** shown while `food_pending` (v1.1.13 TQ1-3, §6.17: `state = 'NEEDS_CLEANING'` and `unserved_count > 0`). State word "Paid · food coming", big number **"N items"** = `unserved_count` (v1.1.13 TQ1-3, §6.17: Σ units of the seating's unserved lines, TQ1-1 — live order, live units, `served_at IS NULL`, not zone-served, not a deal header, ⚠️ Changed by v1.1.15 (DN-21, P-2): **food lines only** (`is_food = 1`); `0` on a free tile) *(from unmerged fix lane — re-check after it merges)*.
  - ⚠️ Changed by v1.1.14 (owner 2026-11-30 DINE; owner 2026-12-03 ruling C-3, DN-G18): **DN-G18 kiosk "Floor now":** on a device whose profile has `manager` (or a kiosk signed in by a manager), Needs you lists every seating's late / ready / bill asked / Paid · food coming row, most urgent first; not only the cashier rule. Waiting approvals (void, comp, clean with food pending) are listed **as information only** ("Void waiting · Imran") — they are answered on the manager's **own device** (05 D-16; owner ruling 3 Dec C-3), never from the kiosk.
  - ⚠️ Changed by v1.1.14 (owner 2026-11-30 DINE; QA D4, D1-8, DN-G13): **DN-G13 client half (QA D4, D1-8):** the table sheet offers **Cancel table** and **Clean / Guests left** only to the seating's holder, or with `force-release-table-lock`; for anyone else the slot stays, greyed, with the reason ("Owais's table"). A refusal the hub gives anyway (stale screen) is `409 TABLE_NOT_YOURS { table_id, holder_staff_id, locked_by_staff_id }` (v1.1.13 TQ1-2, §6.13, §9: `CleanTable` on another's SEATED / locked seating, unless `force-release-table-lock`) → the same greyed reason. **Clean with food still in the kitchen:** the sheet shows "N items still in the kitchen" and follows v1.1.13 TQ1-1 (§3.13, §6.13): `CleanTable` on a NEEDS_CLEANING seating with unserved lines → `409 TABLE_HAS_UNSERVED { table_id, count, lines: [{ order_item_id, name, units }] }` (`count` = the sheet's "N items"), unless the caller holds `force-release-table-lock` (`allowed`, any scope); with it the clean goes ahead and closes every unserved line `ItemServed { source: 'estimated' }`. So the sheet shows **Clean** only to a `force-release-table-lock` holder (on their own device, ruling C-3); anyone else sees "Ask a manager to clean G7".
  - ⚠️ Changed by v1.1.14 (R7-4; desk lead D3, D7, DN-G19): **DN-G19 Print check bill (R7-4):** the Bill slot only asks (`RequestBill`, one tap, sent at once, with a 5 s Undo toast — desk lead D7, §3.13); after an ask it reads "asked · n min" and sends nothing (D1-40). A separate **Print check bill** button — a deliberate tap — sends 05 `PrintCheckBill` with the **same `bill_ref`** the desk's Check bill sends for that seating (desk lead D3; no new form), and toasts the printer name (05 §6.3); the desk then shows "Check bill printed" (S9).
- **Open:** `TABLE_ALREADY_LOCKED` → "Ali is taking an order here", Force release (permission, reason chips); the draft stays.
- **Order screen** (02b): Touch once a minute (D61); Release on leaving. ⚠️ Changed by 02a v1.1.6 (owner ruling 2026-11-12, Q-3): 02a exports `useTableLock(table_id, seating_id)` (Touch every 60 s, Release on unmount, lock frames → banner state) and `LockBanner` (the Banners below); 02b's order screen mounts them. Was: not stated who builds them.
- **Banners:** my lock released → "Your table was released (reason)"; ⚠️ Changed by v1.1.16 (desk QA5-1, 05 v1.0.54 R5-1): **while the order screen shows "This bill was paid — round not added"** (02b S6b-5), the release banners ("Your table was released", "Opened on another device") are not drawn: the hub releases the lock on Paid and the paid notice's Discard / Start a new bill is the one choice; a holder change keeps its own view. Was: drawn over the notice (the floating banner covered "Start a new bill"). `TableLocked { replaced_device_id = mine }` → "Opened on another device"; ⚠️ Changed by v1.1.14 (DN-G12, C-7; QA D3): **`TableHolderChanged` away from me while my order screen is open:** the open cart becomes a **held device draft** for that seating at once ("Owais now has G5 — your 15 items are kept"), then Release. A **Send to Owais** button only when my effective permissions include `take-order-anywhere` (that submit never takes the lock, test 53); otherwise only **Keep as held**. The same when a Send is refused with `TABLE_SEATING_CHANGED`, `PERMISSION_DENIED { reason: 'not_holder' }` or `TABLE_NOT_FREE`: the cart is never cleared, never sent to another seating. Drafts are never dropped. Was: `TableHolderChanged` away from me while my order screen is open → "Ali now has this table. Keep as draft", then Release; a Send button only when my effective permissions include `take-order-anywhere`, and that submit never takes the lock (G4-1 #33, G4-3 #2).
- ⚠️ Changed by 01d v1.3 (L-4a): **Deep-link hooks** (01d v1.3 §3.13.5). Each map tile carries `data-table="<table_id>"`, and the table sheet's header carries `data-seating="<seating_id>"`. On `#/tables/<table_id>?…&focus=table` (or `order:` / `line:` / `late:`), the map selects the floor that holds the tile in the table map's `floors[]`, as if picked by the floor control. On a landscape tablet it scrolls the map so the tile sits in the part beside the side panel. If the tile is still covered, or is in the archived group, the sheet header glows instead.
- **Table sheet:** Take over (assignee), Hand over (candidates, working first), Force move (permission), Move, Merge, Split, Ask for bill, Clean, Call waiter (chips); `403 other_owner` → "Hand it over to Sara; she moves it" with the Hand over button preset to Sara (G4-2 #4) (⚠️ Changed by 02a v1.1.6 (owner ruling 2026-11-12, Q-25): preset only when `assigned_staff_id` is set and ≠ me; else a text naming `holder_staff_id` with OK; was: always preset). Reasons (⚠️ Changed by 02a v1.1.6 (owner ruling 2026-11-12, Q-18)): Force release, Force move and Move send `reason` = `<chip_token>` or `<chip_token>: <note>` (stable client token, e.g. `went_home: left early`), cut to 120 characters; on display a known token is shown localised (Urdu / English), any other text raw (was: chips and the note format not stated). A handover card whose Accept returns `TABLE_HANDOVER_STALE` shows "Bill paid, waiting for cleaning" (G4-2 #19).
- **Handover waiting card** (sender, 01d AD-1): "Waiting for Bilal — 0:42", Withdraw (01d `WithdrawRequest`, the sender is the requester). ⚠️ Changed by 02a v1.1.6 (owner ruling 2026-11-12, Q-14): the device remembers `{ alert_id → table_id, seating_id, receiver }` on send; after a reload it shows "Waiting for an answer" (no name) and attaches the card by `table_code` = the tile's joined names; a `request_result` frame → refetch `my-requests`, diff by `alert_id`. The 01d fields (`request_alert_id`, `request_kind`, receiver name) are deferred (`docs/OPEN-QUESTIONS.md` §9). Was: receiver name always shown.
- **Top bar:** Requests (n) + Inbox (n) (01d AD-168).
- **Offline:** Open, Take over, Hand over, Force, Move, Merge, Split disabled ("Needs the hub"); Ask for bill and Clean go to 02b's queue with their `seating_id` (⚠️ Changed by 02b v1.0 (P-1f): `RequestBill` and `CleanTable` declare `queueable: true`, 00 v1.8; **Call waiter is not queued** — offline it shows "Needs the hub"; was "Ask for bill, Clean, Call waiter go to 02b's queue"); `TABLE_SEATING_CHANGED` on replay → dropped, shown in the queue log (⚠️ Changed by v1.1.14, DN-G14: and on the tile, below). Touch and Release dropped. ⚠️ Changed by 02a v1.1.6 (owner ruling 2026-11-12, Q-3): 02a sends Ask for bill and Clean through one `enqueue(command_type, payload)` interface; **until 02b's client queue lands** that interface answers offline with "Needs the hub" (like Call waiter); 02b's queue implements it and flips both to queued. Was: queued from the start.
  - ⚠️ Changed by v1.1.14 (DN-G14; QA D5, D1-26): **the table sheet offline reads its own seating** from the device cache by `seating_id` (never by tile position), shows "as of h:mm", the rounds already sent, and each queued round with its real number ("2nd order · Not sent yet"). Every queued command is pinned to that `seating_id`; one dropped on replay (`TABLE_SEATING_CHANGED`) is listed on the tile ("1 not sent") and in the queue log, never silent. Opening a free table offline stays blocked (D1-42; DN-G2 is online only).
- ⚠️ Changed by v1.1.15 (desk lead U3 brief; DN-22): **The table sheet (U3; frames SheetCooking, SheetReady, SheetLate, SheetNaan, SheetBill, SheetLocked, SheetApproval, QuickAdd at 800×1280 and 1280×800, Urdu RTL).** Header: the big code (`dn-code--xl`; a merged seating "T5 + T6"), "Table G1 · Ground", "4 guests · Bilal · seated 8:39 PM (25 min)", the state chip, close. **One promise box, one number** (from 02b `seating-orders`, the sheet's own read): **Late** (a fired food line unserved past its order's `promise_ms`) → "Late · 6 min" (`dn-prom--late`); else **Ready** (food lines at stage `done`, not served) → "Food ready at the pass · 3 dishes · 1 min" (`dn-prom--ready`); else **Bill asked** → "Bill asked 8:58 PM · waiting 6 min · Nothing printed" (`dn-prom--info`); else **Food together at** the latest `promise_ms` of the seating's unserved, in-engine food orders → "Food together at 9:12 PM · in 8 min · on time" (QA D1-17); else nothing. Below it the rounds ("1st order 8:41 PM · Bilal", each line with its stage chip; a served line "Served · Owais" from 02b `served_by_name`; a held round "Held · after karahi" with **Send naan**, 02b `SendHeldOrder`; a held round's lines the kitchen has not got read **"Held"** ("held — after karahi" in that round), never "Later" (QA D1-31); while a held round waits the promise box reads "Karahi lands 9:12 PM" — the held naan's own cook time is not on any read, so no "naan takes n min" line in the pilot) and "Bill so far Rs 4,210". **Four fixed slots, always in this order and always drawn: Add · Serve · Bill · More** (`dn-slots`): a slot that cannot act now is drawn greyed with its reason as its sub-line, never removed (nothing moves under a finger). **Add** → the order screen for the seating (sub "aur 4 naan…": a long press or the sub opens **Quick add**, below). **Serve** (sub "n ready" / "nothing ready") → the sheet's **"Served all n to G2"** bar: one tap sends 02b `MarkServed` for the ready food lines (stage `done`, unserved, live, weighed); a weighed line still waiting for its weight is not offered, and a stale `409 ITEM_WRONG_STAGE { stage: 'weight_pending' }` reads "Weigh it first — then mark it served". **Bill** (sub "ask · no print"; after an ask "asked · n min", sends nothing, D1-40) → the bill part: cash / card totals (05 bill view `totals_by_mode`), "Pay at the counter", the 5 s ask (§3.13 DN-19c) and a separate **Print check bill** button "at the counter printer" (05 v1.0.64 D3: `PrintCheckBill { bill_ref: { seating_id } }`, a deliberate tap, never part of the ask). **More** → the v1.1.14 list (move, join, give, guests left / clean, cancel), unchanged. **Quick add** ("aur 4 naan", frame QuickAdd): this table's items already ordered (from `seating-orders`, most units first) and the branch's top dine-in items (02b `top-items?order_type=dine_in`), each a row with the quantity chips **×1 · ×2 · ×4** (a tapped chip is the row's quantity; tap again to clear), a sum line and the total; **Full menu** opens the order screen; **Send to G5 · 2nd order** sends one new round (02b `SubmitOrder`, the seating's `table_id` + `seating_id`, queueable as any round): two taps for "aur 4 naan" (×4, Send). The ask is kept after it (§3.1). **Locked** (frame SheetLocked: someone else's order screen holds the lock) → the lock line "Ali is taking an order here" and Add greyed "Ali is ordering"; Serve and Bill stay (they take no lock, D39). **Approval** (frame SheetApproval: a void / comp of this seating waits for a manager) → an info card "Void waiting · Imran" with the asker and **Take back** (01d `WithdrawRequest`, asker only); the bill total stays as it stands (DB-41). Offline: Add and Serve queue as today (§8 Offline), Print check bill and Quick add's Send say "Needs the hub" only when the hub is needed (Print), the offline sheet itself is v1.1.14 DN-14's (unchanged).
- ⚠️ Changed by v1.1.16 (desk lead U4 brief; DN-23 – DN-30): **More, the pickers, Give, CleanWarn, the offline sheet (frames SheetMore, MovePick, JoinPick, GiveTable, CleanWarn, SheetOffline at 800×1280 and 1280×800, Urdu RTL).** The rule for all of them: **the hub owns the rule, the screen shows the hub's answer** — a refusal is shown with the hub's `details`, never checked on the device first (the only device-side greying is a hint from data the screen already has, named below; the hub still decides).
  - **More (SheetMore, DN-23).** The More slot opens a sheet **in place of** the table sheet (as Quick add; the floor stays behind it): the big code, "More for G5", the seating's line ("3 guests · seated 4 min · no order yet" / "· 2 orders"), close. Rows, **always in this order**, each an icon, a name and a sub-line: **Move to another table** ("same party, bigger / quieter table") · **Join a table** ("push two tables together · same floor") · **Split the party** ("move orders to another table"; greyed "needs an order to split" with no live order and no joined table) · **Give the table to…** ("another order taker takes it over") · **Call a helper** ("water, plates, clean-up") · **Guests left — free the table** ("only when nothing was ordered"; greyed with that text once an order exists) · **Cancel this table's order** (red, "your table only · a manager approves"). After them, only when they apply: **Let go of the table** (my own lock) and **Release Ali's lock** (`force-release-table-lock`). A row the person's grants never allow is not drawn; a row that cannot act now is drawn greyed with its reason as the sub-line and says why on tap (nothing moves under a finger). A merged seating's Move is greyed "split it first". Cancel and Guests left on another waiter's table are greyed "Owais's table" unless `force-release-table-lock` (v1.1.14 DN-13). Offline every row but Guests left / Clean is greyed "Needs the hub" (§8 Offline). Back / close returns to the table sheet. ⚠️ Review fixes (H-7, H-8, H-17): **Take over G5** (the assignee, `TakeOverTable`) stays the sheet's primary button above the four slots (v1.1.15, unchanged), never a More row. A **`NEEDS_CLEANING`** seating keeps the v1.1.14 Clean sheet (its primary **Clean G7** = `CleanTable`, the CleanWarn entry point); it has no More sheet. A person who is **not the holder and has no `force-release-table-lock`** gets no More rows for Move · Join · Split · Give · Cancel (the hub would refuse them `not_holder`); Call a helper and Guests left follow their grants. A seating with no order: Cancel is not drawn (nothing to cancel; Guests left frees it).
  - **Move (MovePick, DN-24).** A sheet: "Move G4 to…", "pick a table"; the lead line "Free tables · 6 guests need 6 seats" (no party size → "Free tables"); the FREE, non-archived tables **grouped by floor** (floor name, the 01a order), each "F5 · 6 seats"; a table with `seats` below `party_size` reads "4 seats · too small" in the muted colour and **stays pickable** (a hint only: `MoveTable` takes any FREE table; review H-6); a table assigned to someone else keeps the "Sara's" tag. One primary **Move to F5** (disabled until a pick) → `MoveTable` without a reason (optional, §6.9). `403 other_owner` → v1.1.6 Q-25 as before; any other refusal → its §9 text.
  - **Join (JoinPick, DN-25).** A sheet: "Join to F1", "pick a table"; the lead "Join a free table to F1 · same floor only"; **only the seating's primary table's floor** is listed: its FREE tables ("4 seats"; the picked one "4 seats · 9 seats together") and its other open parties (mine: "yours · eating", pickable; another holder's: "Owais · eating", greyed unless `force-release-table-lock`, as `403 other_owner` would answer; a FREE table assigned to someone else keeps the "Sara's" tag; `NEEDS_CLEANING` parties are not listed); then the line "Tables on other floors can't be joined." One primary **Join F1 + F2 · 9 seats** → `MergeTables`. A `409 MERGE_OTHER_FLOOR` the hub still gives (a stale map) → "F2 is on another floor — tables on other floors can't be joined." and the picker re-reads the map.
  - **Give the table to… (GiveTable, DN-26).** One sheet for both commands: "Give G4 to…", sub "your table" (holder) or "Bilal's table · you are the manager"; "Who takes G4 from Bilal?" — the §6.18 candidates (working first: "working · 5 tables"; not working: greyed "not signed in"); **Why** chips (Shift ended · Too many tables · Guest asked): for **Force move one is required** (Give stays disabled until one is picked; sent as `ForceMoveTable.reason`, §6.8 `1–120`); for **Hand over** optional, sent as `RequestTableHandover.note` (accepted, not stored and not shown, §6.7 AD-18 — the receiver never sees it) (review H-5); an empty candidate list reads **"Nobody else can take G4 now."** with Give disabled (H-14); a manager takes a table **himself** with Take over / Force move from the sheet, never through Give (§6.18 lists others only); the note **"An unsent cart on Bilal's tablet stays there as held — it is never lost."**; one primary **Give G4 to Owais**. The holder sends `RequestTableHandover` (the waiting card follows, as today); a `force-release-table-lock` holder on another's table sends `ForceMoveTable`. **On the tablet that loses the table** (`TableHolderChanged` away from me with my order screen open and a cart with lines): the cart is written as a **held device draft for that seating at once**, before any tap — the OrderRefused dialog (v1.1.14 DN-12) then only chooses what happens next (Keep as held / Send to Owais with `take-order-anywhere`); closing the app or the dialog never loses it. The same step runs when a `catch_up` or a map read shows the holder changed away from me (a tablet offline during the Give, review H-15); that tablet's **queued** rounds replay into `403 not_holder` and go to the queue log (Q-2: never lost; not held). The draft is listed under **"Held on this screen"** (the device list, `held.title`), never in the hub's "Held" rounds (H-18).
  - ⚠️ **Changed by v1.1.18 (DN-49):** the CleanWarn text and buttons below are replaced: the red box reads **"{n} dishes not served yet. Clean anyway?"** (one: "1 dish"), the line "They stay on the Pass as {c} · table cleared: pack or hand over.", buttons **Cancel** · **Clean anyway** (`unserved_ok: true`); no "Ask a manager", no OK; every caller sees it (no force path). The `TABLE_NOT_YOURS` part is unchanged. Kept below for history.
  - **CleanWarn (DN-27).** `CleanTable` refused **`409 TABLE_HAS_UNSERVED { count, lines }`** → the CleanWarn sheet: "Clean G7?", the holder's name; the red box **"2 items still in the kitchen"** with the refusal's lines ("Chicken karahi, 4 naan" — `name`, `units` > 1 as "4 naan") and "If you clean now the next party could get them."; the line "A manager must approve on their own phone."; the instruction **"Ask a manager to clean G7"**; one button **OK** (closes, sends nothing; see the open item above). The kitchen-ticket party label is post-pilot (DN-G11b) and not drawn. A `force-release-table-lock` holder never sees it (the hub cleans and closes the lines, TQ1-1). **`409 TABLE_NOT_YOURS { holder_staff_id, locked_by_staff_id }`** → a plain message picked **by the refusal's ids** (names from the roster): `holder_staff_id` ≠ me → "G3 is Bilal's table — only Bilal or a manager can free it."; else (my table, another's lock) → "Ali is ordering at G3 — ask Ali or a manager." (review H-11); with OK; nothing else changes. ⚠️ This replaces v1.1.14's device pre-check on the sheet ("N items still in the kitchen" / "Ask a manager to clean G7" drawn before any tap): the sheet draws Clean for whoever has `clean-table` and shows CleanWarn only from the hub's refusal (review H-7). A **queued** Clean refused on replay (`TABLE_HAS_UNSERVED`, `TABLE_NOT_YOURS`, `TABLE_HAS_OPEN_ORDERS`) goes to the queue log (Q-2), never to CleanWarn (H-19).
  - **Offline sheet (SheetOffline, DN-29).** v1.1.14 DN-14 as written, drawn: the header chip "as of 9:02" = the hub-clock estimate (01a §4.5) of the **last moment the socket was known live** — the latest of the last frame, the last map read and the moment the drop was seen (review H-12); the red box "Hub offline · this is G1 as of 9:02 PM" / "Send, Serve, Bill and Clean wait on this tablet for G1's seating only. Money and moves need the hub."; the rounds the device last read for that `seating_id`; each queued round dashed **"Waiting to send"** with its queued time and person ("9:03 PM · Bilal"; no order number — it is known only once the hub accepts the round, review H-13; ⚠️ v1.1.14 DN-14's "2nd order · Not sent yet" label is replaced by "Waiting to send"); the slots: Add live, Serve queues, Bill "queued" once a `RequestBill` for the seating is in the queue, More's moves greyed; **Send naan** (a held round's `SendHeldOrder`, 02b S6b-4) queues like Serve (H-23).
  - **Split back (DN-30, D1-4, TQ1-6).** The Split target list is: the seating's joined tables (not the primary), **then the seatings 02b v1.0.44 `seating-orders.split_off` names** ("T1 · split off · 1 order"; the hub decides, TQ1-6), then the FREE tables. Ticked rounds move into that seating (`SplitSeating` to its primary table); the toast says how many moved ("2 orders moved to T1"). **Post-pilot (owner 2026-12-05, review H-9):** both the hub's TQ1-6 check and `split_off` find the split on the streams of the tables the seating holds **now**, so after a `TableMoved` / detach of the table the split ran on, the split-off seating stops being a target (the hub refuses `TABLE_NOT_FREE`; the list agrees). GAPS DN-G33; no migration. The read is bounded to the seating's life (02b DN-B37, H-10).
- ⚠️ Changed by v1.1.14 (owner 2026-11-30 DINE, DN-G3, DN-G12 – DN-G19): **Rotation (all of the above):** layout follows the viewport; rotation never re-mounts the map, the sheet or the cart; the route keeps `?floor=` and `?seating=`.
- **Rules:** buttons from effective permissions (R5) (⚠️ Changed by 02a v1.1.6 (owner ruling 2026-11-12, Q-15): by grant only — the client has no floor list; `403 PERMISSION_DENIED { reason: 'outside_scope' }` → "This table is outside your floors"; `floor_ids` on the session deferred, `docs/OPEN-QUESTIONS.md` §9); Urdu / English, Latin digits (R20); no service worker except the flagged kiosk, no secure-context APIs, ULIDs from `crypto.getRandomValues` (R14, R15).

---

## §9. Error catalogue additions (Foundation §6.2, `@pos/domain/src/errors.ts`)

| Code | Status | `details` | When |
|---|---|---|---|
| `TABLE_NEEDS_CLEANING` | 409 | `{ table_id }` | any seating action on NEEDS_CLEANING except Clean |
| `TABLE_NOT_OPEN` | 409 | `{ table_id }` | seating command on a FREE table |
| `TABLE_SEATING_CHANGED` | 409 | `{ table_id, seating_id }` | the seating shown is no longer the current one (T18) |
| `TABLE_HANDOVER_PENDING` | 409 | `{ table_id, alert_id, to_staff_id }` | second handover |
| `TABLE_HANDOVER_STALE` | 409 | `{ table_id, seating_id }` | accept after the seating closed, waits for cleaning, or changed holder |
| `HANDOVER_TARGET_INVALID` | 422 | `{ reason: 'is_holder' \| 'is_requester' \| 'no_permission' \| 'outside_scope' }` | bad receiver (config / request shape) |
| `HANDOVER_TARGET_UNAVAILABLE` | 409 | `{ reason: 'inactive' \| 'not_working' }` | receiver not working now (state) |
| `TABLE_NOT_FREE` | 409 | `{ table_id }` | move / split target has a seating |
| `TABLE_MERGED` | 409 | `{ seating_id, table_ids }` | moving a merged seating |
| `MERGE_BLOCKED_BY_VOID` | 409 | `{ order_item_ids }` | 04's guard |
| `SPLIT_INVALID` | 409 | `{ reason: 'empty' \| 'all_orders' \| 'not_in_seating', order_ids? }` | split against the seating's current orders |
| `TABLE_NO_ORDERS` | 409 | `{ table_id }` | bill request on SEATED |
| `TABLE_HAS_OPEN_ORDERS` | 409 | `{ table_id, order_count }` | clean before the bill closed |
| `TABLE_HAS_UNSERVED` ⚠️ v1.1.13 | 409 | `{ table_id, count, lines: [{ order_item_id, name, units }] }` | clean of a paid table with food not served and no `unserved_ok` (⚠️ v1.1.18 DN-49: every caller; was: caller without `force-release-table-lock`, TQ1-1) |
| `TABLE_NOT_YOURS` ⚠️ v1.1.13 | 409 | `{ table_id, holder_staff_id, locked_by_staff_id }` | clean of another person's seated table, caller without `force-release-table-lock` (TQ1-2) |
| `MERGE_OTHER_FLOOR` ⚠️ v1.1.14 | 409 | `{ table_id, floor_id, into_floor_id }` | join a table on another floor (§3.11, v1.1.14, DN-G16) |

Reused: `TABLE_NOT_FOUND` (404, `{ table_id }`, already in `errors.ts:32`), `TABLE_ALREADY_LOCKED`, `TABLE_LOCK_NOT_HELD`, `PERMISSION_DENIED` (reasons `outside_scope`, `not_holder`, `not_assigned`, `other_owner` with `{ table_id, assigned_staff_id \| null, holder_staff_id \| null }` — config and permission, not state, G4-2 #14), `VALIDATION_FAILED`.

---

## §10. Tests (`apps/hub/test/tables/*.test.ts`)

Every command: happy path, each error code, D32 retransmit, scope (C8), stale `seating_id`. Listed where more is needed.

| # | Test |
|---|---|
| 1 | Open FREE → `TableOpened` + `TableLocked` (device from envelope), SEATED |
| 2 | Open again on the same device → no event |
| 3 | Same staff, other device → `TableLocked { replaced_device_id }`; old device Touch → `TABLE_LOCK_NOT_HELD` |
| 4 | Other staff → `TABLE_ALREADY_LOCKED` with name |
| 5 | Holder ≠ caller: without `take-order-anywhere` → 403; with a `requires_approval` grant → 403 (§3.15); with `allowed` → lock, holder kept |
| 6 | Two opens on one FREE table → one seating |
| 7 | Touch: first touch within 50 s of the lock writes (`last_touch_at` null); then < 50 s no write (D61) |
| 8 | Tick: TTL → `lock_ttl`; session ended → `session_expired`; at exactly `ttl` neither `due` nor a write; idle → one statement, no `writer.run`; ⚠️ Changed by v1.1.2: same staff re-signs in on the same device → `session_expired`; a T15 move to his other device → still kept |
| 9 | **Lock activity is a fold:** a 02b `OrderPlaced` by the lock's (staff, device) refreshes `last_activity_at`; the same event by another device does not; after `reset` + replay the lock row is identical and the tick does not release early |
| 9b | Lock refreshed by `OrderLinesAdded` on order O, later O split to S3; `reset` + replay → identical lock row (single projection, T19) |
| 10 | Take-over by the assignee → holder changes; the old holder's lock released `holder_changed`; the assignee's own lock kept; pending handover `AlertClosed 'obsolete'` and a result to its sender |
| 11 | Take-over by a non-assignee → 403 `not_assigned`; on NEEDS_CLEANING → 409; outside scope → 403 |
| 12 | Handover accept → `TableHolderChanged { handover }`, `to_staff_id` = answerer |
| 13 | Accept after `BillClosed` → 409 `TABLE_HANDOVER_STALE`, request still open; Clean then closes it `obsolete` |
| 14 | Decline → no 02a event |
| 15 | Second handover → `TABLE_HANDOVER_PENDING`; receiver not working → 409 `HANDOVER_TARGET_UNAVAILABLE`; receiver = sender → 422 `is_requester` |
| 16 | Steps at 60 s and 120 s (fake clock) |
| 17 | Force move → holder with note, handover closed; to the holder → `changed: false` |
| 18 | `waiterTeam`: assignee's working reports + holder |
| 19 | `waiterTeam`: assignee's reports all off → holder's working reports + holder |
| 20 | `waiterTeam`: nobody working → `[holder]` |
| 21 | Resolver: one batch with `owner` and `direct` targets for one table → `[holder]` and `W ∪ {holder}`; 1 statement for 40 targets; `owner_staff_id` = holder (D-1) |
| 22 | Move → seating, orders, lock follow; **pending handover closed `obsolete`**; `holdersOfOrders` gives the moved party's holder after a new party opens the old table |
| 23 | Move merged → `TABLE_MERGED`; to busy → `TABLE_NOT_FREE`; to Sara's table by Bilal → 403 `other_owner`; Bilal hands over to Sara, Sara moves → passes; with force → passes |
| 24 | Merge FREE table → joins; "T4 + T5" |
| 25 | Merge absorbing own seating → orders move, absorbed CLOSED `merged`, its lock gone, both handovers closed |
| 26 | Merge absorbing another holder's seating without force → 403 `other_owner`; with force → merged |
| 27 | Merge blocked by the 04 guard stub; other side locked by another device → `TABLE_ALREADY_LOCKED` |
| 28 | Split orders to FREE → new seating, same holder; target assigned to someone other than the caller without force → 403 `other_owner`; lock on `S` by another device → `TABLE_ALREADY_LOCKED` |
| 29 | Detach a joined table with no orders → the table is FREE, no new seating |
| 30 | Split all / foreign orders → 409 `SPLIT_INVALID` |
| 31 | ⚠️ Changed by v1.1.14 (C-1, DN-G5): RequestBill → BILL_REQUESTED, `bill_requested_at` = t1; repeat → `requested: false`, no event, still t1; a new `OrderPlaced` **and** an `OrderLinesAdded` after the bill → still BILL_REQUESTED, `bill_requested_at` still t1; `OrderCancelled` of every live order → SEATED, cleared; RequestBill's own batch holds only `BillRequested` (02a makes no print call; the "no print job, no `CheckBillPrinted`" half of R7-4 is asserted in 05's suite by the desk lane) |
| 32 | `BillClosed` → NEEDS_CLEANING; Open / Merge / Handover / `requireLock` (without `allowBillClosed`) → 409 `TABLE_NEEDS_CLEANING`; Clean → FREE ⚠️ Changed by 05 (row T-3) |
| 33 | Every order cancelled → SEATED; **bill requested, then every order cancelled → SEATED**; Clean → `left_without_order` |
| 34 | Clean with live orders → `TABLE_HAS_OPEN_ORDERS` |
| 35 | CallWaiter → to `W ∪ {holder}`; repeat → `repeated: true`; closes after 5 min; Clean closes it `obsolete` |
| 36 | table-map: 3 + 1 statements at 80 tables; `mine` per device; archived table shown while seated |
| 37 | handover-candidates: working first; holder and caller excluded |
| 38 | Projection reset + replay → identical tables (incl. activity) |
| 39 | COMMIT failure during OpenTable → no seating, no lock |
| 40 | Archived seated table: Bill, Clean, Move-from work; Open on a FREE archived table → 404 |
| 41 | ForceReleaseTableLock: note, banner event, no lock → `released: false` |
| 42 | `TableMoved` re-keys the lock; Touch on the new table works |
| 43 | Open on a joined table locks the primary |
| 44 | **Queued Clean with an old `seating_id`** after a new party sat → `TABLE_SEATING_CHANGED`, the new seating untouched |
| 45 | `requireLock` with a moved order's old table → `TABLE_SEATING_CHANGED`; through `currentTableOf` → passes |
| 46 | `requireLock` by a non-holder **without** `take-order-anywhere` → 403, free and held cases; old holder without the permission submitting after a take-over → 403 (with it: test 53) (N-4) |
| 47 | Take-over / accepted handover / force move while the old holder's tablet holds the lock → `TableLockReleased { holder_changed }`; the new holder opens at once |
| 48 | Handover on SEATED with no order → `alerts.raise` input has `details: {}`; raised, card without `quantity` / `amount` |
| 49 | Queued Clean for a seating already cleaned (table FREE) → `TABLE_SEATING_CHANGED` |
| 50 | CallWaiter by the holder → his own devices get nothing (D-3); the rest of `W` do |
| 50b | CallWaiter with `W = ∅` by the holder → `recipients: 0` |
| 51 | `holdersOfOrders` returns one holder per order after a split and a handover of one part (the tie rule is tested in 03a, Q-1) |
| 52 | Handover accept while the old holder's tablet holds the lock → `TableHolderChanged` and `TableLockReleased`, **both with `alert_id`**; no 500 (01d `checkAlertIds`) |
| 53 | After a take-over, Bilal with `take-order-anywhere` submits from his draft → order written, **no `TableLocked`**; Ali opens at once. Without the permission → 403 |
| 54 | Open Sara's FREE T9 by Bilal, then absorb T3 into it without force → 403 `other_owner` |
| 54b | Mirror: Bilal opens Sara's FREE T9, then absorbs T9 into his T3 without force → 403 `other_owner`; merging two of Bilal's own seatings on tables assigned to Bilal or nobody → passes without force (N-2) |
| 55 | A takeaway / delivery `OrderPlaced` leaves every table row unchanged; a `dine_in` one with `table_key = 'dine_in:' + S` joins seating S; a `dine_in` key naming no open seating is ignored and logged once (`{ order_id, table_key }`, live fold only — not during replay or `reset`) |
| 56 | `OpenTable { seating_id: S }` on a FREE table (S cleaned) → `TABLE_SEATING_CHANGED`; without `seating_id` → new seating |
| 57 | P-1d: karahi order then served (`OrderFoodServed`) → FOOD_ON_TABLE; water-only order (`has_food = 0`) → ORDERED, never FOOD_ON_TABLE; `ItemServed` alone does not set `served_any` |
| 58 | P-1d: `OrderFoodCleared { food_served: true }` → `served_any = 1`; `{ food_served: false }` → `has_food = 0`, the table leaves ORDERED when no other unserved food order; replay identical (test 9) |
| 59 | P-1: `LineWeightSet` / `LineComped` by the lock holder refresh `last_activity_at`; by another person → no refresh; no state change |
| 60 | P-1b: `requireLock` with `queued` on a free lock → nothing taken, no `TableLocked`; held by the actor → nothing; ⚠️ Changed by v1.1.3: queued replay does not move the caller's lock from his other device |
| 61 | P-1f: `RequestBill`, `CleanTable` registered `queueable`; `CallWaiter` not (its `X-Queued-At` ignored) |
| 62 | P-1e: `MarkServed` by a non-holder on a locked table → allowed (no `requireLock`) |
| 63 | ⚠️ Added by 02a v1.1.6 (Q-12): CallWaiter by Ali → the raised alert's `display.requester_name` = Ali's display name, present in the lock view (`alerts_open` / `alert` frame); `chip` not in the display; repeat (`repeated: true`) leaves the display unchanged |
| 64 | ⚠️ Changed by 05 (row T-3): `SeatingReopened` → `bill_closed = 0`, state re-folded, frames sent, no effect once `CLOSED`; `CleanTable` on a reopened seating with a live order → `TABLE_HAS_OPEN_ORDERS`; live `SubmitOrder` on a NEEDS_CLEANING seating accepted (`bill_closed = 0` after `OrderPlaced`), a queued replay → `TABLE_NEEDS_CLEANING`; a submit naming a cleaned seating → `TABLE_SEATING_CHANGED`; `RemoveItems` on a `CLOSED` seating skips the lock, not the authorisation (⚠️ Changed by 05 (row T-3, R-39); test 67); ⚠️ Changed by 05 (row T-1): merge and split throw the first non-null guard result in list order |
| 65 | ⚠️ Changed by 05 (row T-4): `registerTileMarks` — no registration → every tile `reopened: false`, `check_printed_at: null`, statements 3 + 1 (test 36 unchanged); one stub reader → asked **once** with every open seating id (none for an all-free map: not asked), its values on the seated tiles, a seating it omits → `false` / `null`, statements 4 + 1 at 1 and 40 open seatings; two readers → `reopened` OR-ed, the larger `check_printed_at`; the catch-up `tables` part carries the same marks; `resetTileMarks()` clears the list |
| 66 | ⚠️ Changed by 05 (row T-4): `TableMarksChanged { seating_id }` — ⚠️ Changed by 05 (row T-4, R-43): the schema refuses any key other than the optional `alert_id`; it reaches staff sockets and cashier kiosks, never a KDS station; the `tables` projection changes no row (replay identity, test 9); the client map re-reads `table-map` once (debounced) on the frame |
| 67 | ⚠️ Changed by 05 (row T-3, R-39): `requireLockHolder(ctx, { table_id, holder_staff_id })` on a `CLOSED` seating — a non-holder without `take-order-anywhere` → `403 PERMISSION_DENIED { reason: 'not_holder' }`, **nothing written** (no event, no `table_locks` row, no draft); a non-holder with a `requires_approval` grant → the same 403; the holder → ok, no lock event; a non-holder with an `allowed` `take-order-anywhere` covering the floor → ok, no lock event; a `take-order-anywhere` whose scope does not cover the floor → 403; with a `CLOSED` seating the result is never `TABLE_ALREADY_LOCKED`, `TABLE_NEEDS_CLEANING` or `TABLE_SEATING_CHANGED`; `RemoveItems` on an **open** seating is unchanged (full `requireLock`, test 46) |
| 68 | ⚠️ Changed by 05 (row T-4, R-43): `TableMarksChanged` — `{ seating_id }` and `{ seating_id, alert_id: '<id>' }` both parse; `alert_id: null` or any other key is refused; a 05 `reopen_bill` approve whose `apply` returns `TableMarksChanged` with the request's `alert_id` passes 01d `checkAlertIds` (the answer commits); the `tables` projection still changes no row and the audiences are as test 66 |
| 69 | ⚠️ Changed by v1.1.14 (was DN-T1): `SubmitOrder { open_table }` on a FREE table → one batch: `TableOpened { party_size }` + `TableLocked` + `OrderPlaced` …; seating ORDERED; result has `seating_id`. |
| 70 | ⚠️ Changed by v1.1.14 (was DN-T2): Same, refused by `ITEM_SOLD_OUT` (or any 4xx) → no `TableOpened`, no lock, table FREE (no ghost). |
| 71 | ⚠️ Changed by v1.1.14 (was DN-T3): Two takers, two `open_table` submits on one FREE table → first opens, second `409 TABLE_NOT_FREE`, one seating, nothing appended for the second. |
| 72 | ⚠️ Changed by v1.1.14 (was DN-T4): `open_table` with `X-Queued-At` → `400 VALIDATION_FAILED` path `open_table`, nothing appended. |
| 73 | ⚠️ Changed by v1.1.14 (was DN-T5): `open_table` on an archived table → 404; on NEEDS_CLEANING → `409 TABLE_NEEDS_CLEANING`; on a SEATED table → `409 TABLE_NOT_FREE`. |
| 74 | ⚠️ Changed by v1.1.14 (was DN-T6): D32 retransmit of an accepted `open_table` submit → the stored result, one seating. |
| 75 | ⚠️ Changed by v1.1.14 (was DN-T7): COMMIT failure during an `open_table` submit → no seating, no lock, no order (as test 39). |
| 76 | ⚠️ Changed by v1.1.14 (was DN-T8): table-map `next_promise_ms` = earliest promise of live, not-held orders; a held round is ignored; free tile null. |
| 77 | ⚠️ Changed by v1.1.14 (was DN-T9): `ready_lines` counts unserved open-Ready lines only; after `MarkServed` → 0; a line of a card not Ready → not counted. |
| 78 | ⚠️ Changed by v1.1.14 (was DN-T10): `late_min` under 03a v1.2.16 EQ1-1 (§3.8): only an in-flight line (fired and not started, or COOKING) can be late; an unfired (planned or held), done / served / ended line, a counter-only station's line (EQ1-7) and a line waiting for a weight (EQ1-8) are never late: the lines that rule excludes all give `null`; one late line → its minutes; same value for holder and non-holder readers. |
| 79 | ⚠️ Changed by v1.1.14 (was DN-T11): `held_orders` = count of `orders.held = 1`; after `SendHeldOrder` → 0; after Paid fires it → 0. |
| 80 | ⚠️ Changed by v1.1.14 (was DN-T12): Statements: 3 + 1 at 80 tables with no registration; + 1 per registered reader (05 marks, 03b `ready_lines`); `held_orders` adds none (tests 36, 65 updated). |
| 81 | ⚠️ Changed by v1.1.14 (was DN-T13): Catch-up `tables` carries the same four fields. |
| 82 | ⚠️ Changed by v1.1.14 (was DN-T14): (client) Paid · food coming tile drawn from `food_pending` (v1.1.13 TQ1-3, §6.17: `state = 'NEEDS_CLEANING'` and `unserved_count > 0`), "N items" = `unserved_count` (v1.1.13 TQ1-3, §6.17: Σ units of the seating's unserved lines, TQ1-1 — live order, live units, `served_at IS NULL`, not zone-served, not a deal header, ⚠️ Changed by v1.1.15 (DN-21, P-2): **food lines only** (`is_food = 1`); `0` on a free tile) *(from unmerged fix lane — re-check after it merges)*. |
| 83 | ⚠️ Changed by v1.1.14 (was DN-T15): `OrderLinesAdded` from a return-to-kitchen on BILL_REQUESTED keeps the ask (desk row unchanged). |
| 84 | ⚠️ Changed by v1.1.14 (was DN-T16): (answer Q-1) Merge: `S` asked at t2, `S2` asked at t1 < t2 → merged `bill_requested_at` = t1, BILL_REQUESTED; `S` not asked, `S2` asked t1 → t1; `S` asked t2, `S2` not → t2; neither → null. |
| 85 | ⚠️ Changed by v1.1.14 (was DN-T17): (no cancel-ask) Paid (`BillClosed`) on a BILL_REQUESTED seating → NEEDS_CLEANING; the tile shows no ask; not in 05's queue. (Reopen: unchanged, existing `SeatingReopened` tests — a reopen clears the ask, 05 T-3.) |
| 85b | ⚠️ Changed by v1.1.14 (was DN-T17b): Every order cancelled on a BILL_REQUESTED seating → SEATED, `bill_requested_at` null; a new round afterwards → ORDERED, no ask. |
| 85c | ⚠️ Changed by v1.1.14 (was DN-T17c): No `CancelBillRequest` command is registered (registry test): the only ways out of an ask are Paid and every-order-cancelled. |
| 86 | ⚠️ Changed by v1.1.14 (was DN-T18): Replay (test 38) of a seating with a kept ask → identical `bill_requested_at`. |
| 87 | ⚠️ Changed by v1.1.14 (was DN-T19): (client) `TableHolderChanged` away mid-cart → the cart is a held draft for that seating, Send hidden without `take-order-anywhere`, "Keep as held" only. |
| 88 | ⚠️ Changed by v1.1.14 (was DN-T20): (client) Send refused `TABLE_SEATING_CHANGED` / `not_holder` / `TABLE_NOT_FREE` → cart kept, never re-targeted. |
| 89 | ⚠️ Changed by v1.1.14 (was DN-T21): (client) Offline: tap T1+T3 → the sheet for that seating from the cache, "as of", never another seating's drawer (QA D5). |
| 90 | ⚠️ Changed by v1.1.14 (was DN-T22): (client) Offline: sent round visible; queued round labelled with its real number (D1-26). |
| 91 | ⚠️ Changed by v1.1.14 (was DN-T23): (client) A queued Clean dropped as `TABLE_SEATING_CHANGED` → "1 not sent" on the tile + queue log. |
| 92 | ⚠️ Changed by v1.1.14 (was DN-T24): (client) A merged seating → one tile, label primary first, one Needs-you row. |
| 93 | ⚠️ Changed by v1.1.14 (was DN-T25): `MergeTables` joining a FREE table on another floor → `409 MERGE_OTHER_FLOOR`, nothing appended. |
| 94 | ⚠️ Changed by v1.1.14 (was DN-T26): Absorbing a seating on another floor → `409 MERGE_OTHER_FLOOR`; same floor → passes (tests 24–27 unchanged). |
| 95 | ⚠️ Changed by v1.1.14 (was DN-T27): The check order: stale `seating_id` → `TABLE_SEATING_CHANGED` before `MERGE_OTHER_FLOOR`. |
| 96 | ⚠️ Changed by v1.1.14 (was DN-T28): (client) Heading = floor name (+ zone); a null zone never "No zone". |
| 97 | ⚠️ Changed by v1.1.14 (was DN-T29): (client) Kiosk with a manager: Floor now lists every seating's late / ready / bill / paid-food-coming rows; approvals shown with no Approve button. |
| 98 | ⚠️ Changed by v1.1.14 (was DN-T30): (client) Rotation mid-cart, with the sheet open, and on the bill sheet → same route, same draft, no second command sent. |
| 99 | ⚠️ Changed by v1.1.14 (was DN-T31): (client) Cancel table / Clean on another waiter's table → greyed with the reason; with `force-release-table-lock` → offered; a hub refusal `409 TABLE_NOT_YOURS { table_id, holder_staff_id, locked_by_staff_id }` (v1.1.13 TQ1-2, §6.13, §9: `CleanTable` on another's SEATED / locked seating, unless `force-release-table-lock`) shows the same reason. |
| 100 | ⚠️ Changed by v1.1.14 (was DN-T32): (client) Bill slot after an ask sends nothing; Print check bill sends `PrintCheckBill` with the desk's `bill_ref` for that seating, never `RequestBill`. |
| 101 | ⚠️ Changed by v1.1.15 (was v1.1.14 DN-T34; owner D7 Option 1): (client, D7 / DN-19c) One tap on Ask for bill → toast "Bill asked for G5 · Undo", **nothing sent**; after 5 s `RequestBill` sent **once**; no confirm; no print job. |
| 102 | ⚠️ Changed by v1.1.15 (was v1.1.14 DN-T35; owner D7 Option 1): (client, DN-19c) Undo within 5 s → no command at all, the desk never sees it (the hub has no cancel-ask, #85c); after the 5 s no Undo is offered. |
| 103 | ⚠️ Changed by v1.1.15 (was v1.1.14 DN-T36; owner D7 Option 1): (client, DN-19c) Offline: after the 5 s the ask goes to the queue; Undo before the 5 s end drops it unqueued; a send that fails online is queued, never dropped. |
| 104 | ⚠️ Changed by v1.1.14 (was DN-T37): (R8-14) Desk Check bill on seating S of G5 → tile `check_printed_at` set and the chip shows; then Paid → no chip after a new seating opens on G5. |
| 105 | ⚠️ Changed by v1.1.14 (was DN-T38): (R8-14) `RequestBill`, `BillClosed`, `SeatingReopened`, `TableOpened` / `open_table` each leave `check_printed_at` null on a seating with no print. |
| 106 | ⚠️ Changed by v1.1.14 (was DN-T39): (R8-14) G5 (printed) joined into G6's seating (not printed) → the merged tile carries no chip; a print on the merged seating → chip. |
| 107 | ⚠️ Changed by v1.1.15 (DN-19c): page hidden (`visibilitychange` hidden / `pagehide`) inside the 5 s → `RequestBill` sent at once, once; the timer then sends nothing. |
| 108 | ⚠️ Changed by v1.1.15 (DN-19c): the sheet closes, or the app navigates to another route, inside the 5 s → sent at once, once. |
| 109 | ⚠️ Changed by v1.1.15 (DN-19c): a double tap (two taps inside the 5 s) → one ask; a tap on an asked seating → "asked · n min", nothing sent. |
| 110 | ⚠️ Changed by v1.1.15 (DN-19c): registry — still no command that clears `bill_requested_at` (#85c), and `RequestBill` stays queueable. |
| 111 | ⚠️ Changed by v1.1.15 (DN-5d) (hub): ask at t1 → `OrderPlaced` round 2 and `OrderLinesAdded` → `bill_requested_at` = t1, state BILL_REQUESTED, `open-bills` `asked_at` = t1 with `new_items` (05 v1.0.64 D2); merge S (t2) + S2 (t1) → t1; `SeatingReopened` → null (05 T-3). |
| 112 | ⚠️ Changed by v1.1.15 (DN-21) (hub): a paid seating whose only unserved line is a drink (`is_food = 0`) → `unserved_count` 0, `food_pending` false, `CleanTable` allowed without force. |
| 113 | ⚠️ Changed by v1.1.15 (DN-22) (client): the four slots Add · Serve · Bill · More are always drawn in this order; a slot that cannot act is greyed with its reason, never removed. |
| 114 | ⚠️ Changed by v1.1.15 (DN-22) (client): the promise box shows one number, by priority Late → Ready → Bill asked → Food together at; "Food together at" = the latest unserved in-engine food promise. |
| 115 | ⚠️ Changed by v1.1.15 (DN-22) (client): Serve → "Served all n to G2" sends `MarkServed` for exactly the ready, weighed, unserved food lines; `ITEM_WRONG_STAGE weight_pending` → "Weigh it first"; a served line shows "Served · <name>". |
| 116 | ⚠️ Changed by v1.1.15 (DN-22) (client): Quick add + / Send → one `SubmitOrder` round on the seating (two taps for one item). |
| 117 | ⚠️ Changed by v1.1.15 (DN-22) (client): a held round shows "Held · after karahi" and Send naan → `SendHeldOrder`. |
| 118 | ⚠️ Changed by v1.1.15 (DN-22) (client): Print check bill → `PrintCheckBill { bill_ref: { seating_id } }`, toast with the printer name; `printed: false` → "No bill printer — ask the counter". |
| 119 | ⚠️ Changed by v1.1.15 (DN-22) (client): locked by another → Add greyed "Ali is ordering", Serve / Bill live. |
| 120 | ⚠️ Changed by v1.1.15 (DN-22) (client): a waiting void of the seating → the approval card with the asker; Take back only for the asker. |
| 121 | ⚠️ Changed by v1.1.15 (DN-19d) (client): Ask for bill writes the pending ask before the toast; the app killed inside the 5 s (no page hide, nothing sent) → reopened, G4's sheet shows "Bill not asked yet" with Ask now; nothing is sent by itself. |
| 122 | ⚠️ Changed by v1.1.15 (DN-19d) (client): Ask now → one `RequestBill` (a double tap → one), the note and the record gone; after a sent ask or Undo no record is left. |
| 123 | ⚠️ Changed by v1.1.15 (DN-19d) (client): a pending ask whose seating is closed, or whose seating already has `bill_requested_at`, is deleted on app start and on sheet open, no note. |
| 124 | ⚠️ Changed by v1.1.16 (DN-23) (client): More opens its own sheet; the rows are Move · Join · Split · Give · Call a helper · Guests left · Cancel, in that order, for a holder; off rows greyed with the reason as the sub-line. |
| 125 | ⚠️ Changed by v1.1.16 (DN-23) (client): a seating with no order → Split "needs an order to split" greyed, Guests left live; with an order → Guests left greyed, Split live. |
| 126 | ⚠️ Changed by v1.1.16 (DN-23) (client): offline → every More row greyed "Needs the hub" except Guests left / Clean (queued). |
| 127 | ⚠️ Changed by v1.1.16 (DN-24) (client): Move lists FREE tables by floor; a table with fewer seats than the party reads "too small" and **is still pickable** (review H-6); Move to F5 sends `MoveTable` without a reason. |
| 128 | ⚠️ Changed by v1.1.16 (DN-25) (client): Join lists only the primary table's floor; another holder's party greyed (pickable with `force-release-table-lock`); a `409 MERGE_OTHER_FLOOR` reply shows "F2 is on another floor …". |
| 129 | ⚠️ Changed by v1.1.16 (DN-26) (client): Give as the holder → `RequestTableHandover { to_staff_id, note? }` (the chip as `note`); as a manager on another's table → `ForceMoveTable { to_staff_id, reason }`; not-working candidates greyed.  Force move with no Why chip: Give disabled; an empty candidate list reads "Nobody else can take G4 now." (review H-5, H-14) |
| 130 | ⚠️ Changed by v1.1.16 (DN-26) (client): `TableHolderChanged` away from me with a cart → a held device draft for that seating is stored before any tap; a reload shows it in Held. |
| 131 | ⚠️ Changed by v1.1.16 (DN-27) (client): Clean refused `409 TABLE_HAS_UNSERVED { count: 2, lines }` → CleanWarn with "2 items still in the kitchen" and the names from `lines`; OK sends nothing. |
| 132 | ⚠️ Changed by v1.1.16 (DN-27) (client): Clean refused `409 TABLE_NOT_YOURS { holder_staff_id }` → "G3 is Bilal's table — only Bilal or a manager can free it."  My own table under Ali's lock → "Ali is ordering at G3 — ask Ali or a manager." (review H-11) |
| 135 | ⚠️ Changed by v1.1.16 (review H-8, H-17) (client): the assignee's sheet keeps **Take over G5** as its primary above the slots; a non-holder without `force-release-table-lock` gets no Move · Join · Split · Give · Cancel rows; a `NEEDS_CLEANING` seating shows the Clean sheet, no More. |
| 136 | ⚠️ Changed by v1.1.16 (review H-16) (hub): `MergeTables` of a FREE table on another floor that is assigned to someone else, by a caller without force → `403 other_owner` (R23 runs before the floor check); with force → `409 MERGE_OTHER_FLOOR`. |
| 133 | ⚠️ Changed by v1.1.16 (DN-29) (client): offline, the sheet of G1 shows "as of h:mm" (hub time of the last map read), the sent rounds and the queued round "Waiting to send" with its real number. |
| 134 | ⚠️ Changed by v1.1.16 (DN-30) (client): after T7 split T1 back with round 1, the Split list of T7 offers T1 ("split off") and moves round 2 into T1's seating; golden service 3 drives it through the screen. |

### Acceptance

| AC | Tests |
|---|---|
| E2-TBL AC1 | 1, 31–34 |
| AC2–AC3 | 4, 6, 36 |
| AC4 | 5, 10, 11, 18–21 |
| AC5 | 41 |
| AC6a | 7, 8, 9 |
| AC6b | 22, 23 |
| AC7 | 24–27 |
| AC8 | 28–30 |
| E2-HAND AC1–AC6 | 12–17, 23, 26 |

---

## §11. Build order (one task per commit, TDD)

1. ~~Approved bumps first (not 02a tasks): 01a A-1, 01b B-1–B-3, 01d D-1 and D-3 (with their tests), 03a Q-1 and Q-2.~~ **Built in 02p** (`02p_Platform_Changes_Spec`, batches 2–5) before this sprint; 02a registers the real readers behind 02p's hooks (the 03a Q-1 reader pair `holdersOfOrders` **and** `currentTableOf` in one `registerSlipReaders` call, 03a v1.2 §4.4; 02p task 0, n-3: was "`holdersOfOrders` for 03a Q-1" alone; the `table_team` / `zone_order_taker` resolvers for 01d D-1) in steps 6–7. 02a declares `RequestBill`, `CleanTable` `queueable` (00 v1.8) in step 17.
2. `packages/events/src/events/table/*` (§6.19); `@pos/domain` `TableState`, §9 codes. *(02p task 0, n-2: was `@pos/events/src/tables/*`.)*
3. Migration `NNNN_tables.sql` (§5).
4. Projection `tables` (T19) with the state fold (§3.1) and `reset` (tests 31–33, 38).
5. Lock part of `tables`: activity fold (§3.3; tests 9, 9b).
6. Reads: `tableOwners`, `holdersOfOrders`, `seatingOf`, `currentTableOf`, `zoneOf` (§4.2).
7. `waiterTeam` + resolver `table_team`, `zone_order_taker` (§3.5, §6.16; tests 18–21).
8. `requireLock` (§4.2; tests 32, 45; ⚠️ Changed by 05 (row T-3, R-39): 67).
9. `OpenTable` (tests 1–6, 39, 43).
10. Touch, Release, ForceRelease (tests 7, 41).
11. Tick (test 8).
12. `closeHandover` + kind `table_handover` + `RequestTableHandover` (tests 12–16, 52). **Kinds are defined at module top level and imported by the boot chain before projection replay** (01d `alerts/kinds.ts:183-186`), else a replayed open handover is an unknown kind (G4-3 #13).
13. `TakeOverTable`, `ForceMoveTable` (tests 10, 11, 17).
14. `MoveTable` (tests 22, 23, 42).
15. `MergeTables` + `registerMergeGuard` (tests 24–27).
16. `SplitSeating` (tests 28–30).
17. `RequestBill`, `CleanTable` (tests 31–34, 40, 44).
18. Kind `call_waiter` + `CallWaiter` (tests 35, 50, 50b; top-level definition as step 12).
19. Queries, catch-up, audiences (tests 36, 37).
20. Client (§8), Playwright flows.
21. ⚠️ Changed by 05 (row T-4; 05 plan row P0.11d): `tables/tile-marks.ts` (`registerTileMarks`, `resetTileMarks`, `tileMarksOf`), `TableMarksChanged.v1.ts`, `MapTile` fields and the builder call (`tables/queries.ts`), the hook type (`tables/contracts.ts`), the audience (`tables/audiences.ts`), the client map frame list and marks (tests 65, 66); ⚠️ Changed by 05 (row T-4, R-43): the optional `alert_id` in `TableMarksChanged.v1.ts` (test 68).

Files: `apps/hub/src/tables/`, `apps/hub/test/tables/`, `packages/events/src/events/table/`, `apps/client/src/features/staff/tables/`. *(02p task 0, n-2: was `packages/events/src/tables/`, `apps/client/src/staff/tables/`; the paths of 02p §10 Acceptance.)*

---

## §12. Definition of Done, checklist, questions, deferred, reviews

### 12.1 Definition of Done

All §10 tests pass; per-command happy / error / retransmit / scope / stale-seating tests; replay identity (38, 9); statement counts (8, 21, 36); §4.5 rows approved and applied with markers (R26); README updated (R-1); §8 flows pass on a tablet and a phone.

### 12.2 Endpoint checklist

| # | Name | Kind | Permission | Events | Errors |
|---|---|---|---|---|---|
| 6.1 | OpenTable | command | take-order (+ anywhere) | TableOpened, TableLocked | 404, 409×3, 403 |
| 6.2 | TouchTableLock | command | take-order | TableLockTouched | 409×2 |
| 6.3 | ReleaseTableLock | command | take-order | TableLockReleased | 409 |
| 6.4 | ForceReleaseTableLock | command | force-release-table-lock | TableLockReleased | 409, 403 |
| 6.5 | table_locks | tick | — | TableLockReleased | — |
| 6.6 | TakeOverTable | command | take-order | TableHolderChanged, AlertClosed | 409×3, 403 |
| 6.7 | RequestTableHandover | command | take-order (+ force) | AlertRaised; TableHolderChanged on accept | 409×5, 422, 403 |
| 6.8 | ForceMoveTable | command | force-release-table-lock | TableHolderChanged, AlertClosed | 409×4, 422, 403 |
| 6.9 | MoveTable | command | take-order (+ force for non-holder or a target assigned to someone else) | TableMoved, AlertClosed | 404, 409×5, 403 |
| 6.10 | MergeTables | command | take-order (holder of `S`; + force when any table of either side is assigned to someone else, `S2` is held by someone else, or the caller is not the holder) | TablesMerged, AlertClosed | 404, 409×5, 403 |
| 6.11 | SplitSeating | command | take-order (+ force for non-holder or a target assigned to someone else) | SeatingSplit, AlertClosed | 404, 409×6, 403 |
| 6.12 | RequestBill | command | take-order | BillRequested | 409×4, 403 |
| 6.13 | CleanTable | command | clean-table | TableCleaned, AlertClosed | 409×3 |
| 6.14 | CallWaiter | command | take-order | AlertRaised | 409×3, 403 (⚠️ Changed by v1.1.4: scope 403 per the §10 preamble, AD-20) |
| 6.15 | `table_handover` (kind) | alert kind | — (answer right: named receiver) | on accept `TableHolderChanged`, `TableLockReleased` (`alert_id` set); decline → none | 409 `TABLE_HANDOVER_STALE` (⚠️ Changed by v1.1.4: row added) |
| 6.16 | resolvers `table_team`, `zone_order_taker` | hook | — | — | — (⚠️ Changed by v1.1.4: row added; 1 / 0 statements) |
| 6.17 | table-map (⚠️ Changed by 05 (row T-4): + `reopened`, `check_printed_at`; 3 + 1 → 4 + 1 with a registered reader) | query | session | — | — |
| 6.18 | handover-candidates | query | session | — | 404 |

### 12.3 Open questions

OQ1–OQ3 decided (developer, 2026-11-06): bill alert → 05; `clean-table` defaults; four fixed chips. ⚠️ Changed by 05 (row T-2, Q13): OQ1 closed — `BillRequested` raises no cashier alert.

| # | Question for the owner (plain) | Decides | Proposed |
|---|---|---|---|
| **OQ4** | Bilal moves his own party from a ground-floor table to an upstairs table that **nobody is assigned to** (or that is his own). Is that fine without asking anyone? | Whether R23's "another floor" needs a request when no other person is involved | **Decided (developer as the owner's proxy, 2026-11-07): yes, free** — R23's request is needed only when another person is involved (T6). One-line change if the owner rules otherwise. |

> ⚠️ **Note from 02p (owner, 2026-11-09, 03a AD-E6):** 03a test 121 bounds the slip pass at 2 + ≤ 2 + ≤ 1 + 01d. So each real reader 02a registers with `registerSlipReaders`, `holdersOfOrders` and `currentTableOf`, must be **exactly one SQL statement** per call. Text only; no rule change.

### 12.4 Deferred until needed

Pass pick-up identity (owner round 2); hub-side assignment screen (owner Q1); per-line moves (bill split is 05's); configurable colours and call chips; reservations (P2); moving a merged seating in one step; approval flow for the handler-checked second permissions (§3.15).

### 12.5 Hostile self-review (v0.4, kept; v0.5 additions in §12.7)

| Area | Finding | Handling |
|---|---|---|
| Race | Take-over and accept in one tick | Take-over closes the request first; a later accept gets 01d's `REQUEST_NOT_PENDING`. |
| Race | Queued command on the next party | `seating_id` on every seating command (T18, test 44). |
| Replay | Lock activity | Fold only (T7, test 9). |
| Contract | 03a `tableOwners` type | Kept; new `holdersOfOrders` + Q-1. |
| Contract | 01d `table_team` semantics | D-1 (a)–(c), test 21. |
| Owner rule | Holder in waiter alerts | `W ∪ {holder}` (T4). |
| Owner rule | R23 through merge / move | T6 (v0.5: caller vs target assignee, `403 other_owner`). |
| Over-engineering | `source` field, empty detach seating, in-memory tick map | Removed. |

### 12.6 G4 run 1 closure (`02a_v0.3_hostile_run1.md`)

| # | Fix in v0.4 | # | Fix in v0.4 |
|---|---|---|---|
| 1 | D-1 (a)–(c), resolver `owner_staff_id`, test 21 | 18 | live = `ended_at IS NULL`, `staff_sessions_active(_device)` |
| 2 | `direct` = `W ∪ {holder}` (owner Q2 as written) | 19 | `>` in `due` and `intents`, test 8 |
| 3 | lock = (staff, device), activity fold, test 9 | 20 | seating's assignee = primary's (T10) |
| 4 | `closeHandover` = `byDedupeKey` + `close 'obsolete'` | 21 | `apply` by `seating_id`; move keeps; merge / split close |
| 5 | `apply` throws `TABLE_HANDOVER_STALE`; tests 13 | 22 | empty detach frees the table |
| 6 | `is_requester`; test 15 | 23 | `TABLE_NOT_FOUND` reused |
| 7 | `closes_on: { after_ms: 300_000 }`, Clean closes | 24 | `HANDOVER_TARGET_UNAVAILABLE` 409; `SPLIT_INVALID` 409; `not_assigned` 403 |
| 8 | `tableOwners` unchanged; `seatingOwners` | 25 | `result` notation (§6 common rules) |
| 9 | `holdersOfOrders` + R26 Q-1 | 26 | §3.15; Take-over scope + NEEDS_CLEANING; ForceMove to holder |
| 10 | no live order → SEATED; test 33 | 27 | `last_touch_at` nullable; test 7 |
| 11 | `requireLock` refusals; `currentTableOf` for edits; test 45 | 28 | stale text refreshed (13 commands, 3 + 1, no §6.17) |
| 12 | `OrderLinesAdded` folded; test 31 | 29 | sender-view claim dropped |
| 13 | §3.14; test 40 | 30 | `expires_at_day_close` noted; `to_staff_id` from `answer` |
| 14 | T6, `TABLE_OTHER_OWNER`; tests 23, 26, 28 | 31 | no session ids in events (T7) |
| 15 | T18 `TABLE_SEATING_CHANGED`; test 44 | 32 | To 05: last bill; merge / split folds |
| 16 | card via `AlertDetailsBase` (`quantity`, `amount`); `seatingTotals` from 02b | 33 | §8 banner on holder change |
| 17 | `source` dropped; `waiterTeam` unit-tested | | |


### 12.7 G4 run 2 closure (`02a_v0.4_hostile_run2.md`)

| # | Fix in v0.5 | # | Fix in v0.5 |
|---|---|---|---|
| 1 | one projection `tables` (T19); test 9b | 11 | `seating_id` given + no / other seating → `TABLE_SEATING_CHANGED`; test 49 |
| 2 | `requireLock` holder rule; test 46 | 12 | D-3 `skip_requester`; test 50 |
| 3 | T20 `holder_changed` release; test 47 | 13 | return lines clear the bill request — accepted, stated (§3.1) |
| 4 | T6 compares the caller with the target's assignee; hand over then move; OQ4 for the floor case; test 23 | 14 | `TABLE_OTHER_OWNER` → `403 PERMISSION_DENIED other_owner` |
| 5 | T21 `table_key = seating_id` (02b), Q-1 tie rule; test 51 | 15 | statement counts per command; `closeMany` in Clean and Merge |
| 6 | card omits `quantity` / `amount` at 0; test 48 | 16 | `kind IN ('staff','station')`; ≤ 60 rows; re-sign-in claim corrected; EXPLAIN in test 8 |
| 7 | SEATED checked before BILL_REQUESTED; `OrderCancelled` clears; test 33 | 17 | row P-1 |
| 8 | D-1 (a)–(e) | 18 | one permission sentence; Split refuses a foreign lock; test 28 |
| 9 | `{ target: { kind: 'requester_lead' } }` | 19 | only NEEDS_CLEANING reachable; §8 text |
| 10 | every party change closes the handover; `apply` uses the current primary | 20 | `merged_into_seating_id` and `seatingOwners` dropped |

### 12.8 G4 run 3 closure (`02a_v0.5_hostile_run3.md`)

| # | Fix in v0.6 | # | Fix in v0.6 |
|---|---|---|---|
| 1 | `TableLockReleased.alert_id?`, set by `apply`; §3.8 rule; test 52 | 8 | `details: {}`; test 48 |
| 2 | `requireLock`: non-holder never takes a free lock; §8 "Keep as draft"; test 53 | 9 | §6.1 stale `seating_id` → `TABLE_SEATING_CHANGED`; `TABLE_NOT_OPEN` dropped from `requireLock`; test 56 |
| 3 | absorb into a foreign-assigned primary needs force; test 54 | 10 | `recipients: n`; test 50b |
| 4 | fold maps `dine_in` by `table_key`; others ignored; no new field; test 55 | 11 | holder clause deleted |
| 5 | tests 10, 22 rewritten | 12 | To 03b: close / re-raise Ready to serve on party changes |
| 6 | Q-1 tie = oldest order, in 03a; test 51 per-order map | 13 | §11: kinds at top level before replay |
| 7 | T21 merged-party groups accepted; label from `currentTableOf` | 14 | `party_size` returned on the table map |

### 12.9 Targeted check closure (`02a_v0.6_targeted_check.md`)

| # | Fix in v0.6.1 |
|---|---|
| N-1 | T21 key `'dine_in:' + seating_id`, R26 row Q-2 against 03a:241; fold strips the prefix; test 55 |
| N-2 | §3.11 / §6.10: any table of either side assigned to someone else → force; test 54b |
| N-3 | §2: re-acquire is holder-only |
| N-4 | test 46 rewritten (no `TABLE_LOCK_NOT_HELD`; consistent with 53) |
| N-5 | §3.8: the stale rule and the `alert_id` build rule are separate sentences; a missing `alert_id` is a 500, not a 409 |

### 12.10 v0.6.1 targeted check notes (`02a_v0.6.1_targeted_check.md`)

| # | Fix in v0.6.2 |
|---|---|
| M-1 | §3.8 cites test 52 only |
| M-2 | To 03a row: `'dine_in:' + seating_id` |
| Obs 1 | §12.2 row 6.10 "either side" |
| Obs 2 | test 55 logs live only |