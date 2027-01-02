# 08 — Inventory & Costing — Module Spec v1.4.13 (READY; food cost by order type)

## Prices by order type (20 v0.4 §7) — v1.4.13

**v1.4.13 — READY (2027-01-02, with 20, approved by the owner the same day; "Order changes", step 1).** On v1.4.12. The rules and their reasons are in [20](20_Prices_By_Order_Type_Spec_v0.4.md); "⚠️ Changed by 20 v0.4" stands at each changed rule. With no type price set nothing of this is seen, sent or stored (20 P-1).

| Row | Change |
|---|---|
| TP-1 | **Food cost by order type (20 P-16).** `GET /admin/queries/food-cost-day` (§6.6): each `items[]` row gains the optional `by_type: [{ order_type, sold, sales_minor, cost_minor }]`, sent only when the branch has type prices. The same rules as in the row itself: a deal's dishes count with their share. The order's type comes with a read that is there already; the number of statements stays. The page opens a dish's row by type: sold, sales, cost, %. |


## Tasks and forms (17 v0.4 §9) — v1.4.12

**v1.4.12 — READY (2026-12-30, with 17 v0.4; 08e Phase 9, N-1).** On v1.4.11. The rules are in [17](17_Tasks_and_Forms_Spec_v0.4.md); markers "⚠️ 17 v0.4 (row X)" stand in the code.

| Row | Change |
|---|---|
| T-10 | The Inventory screen shows the forms' card on top of its first page, in every state of it, with a read of its own (17 C-25). The five rights of the screen open the forms (17 C-28). |
| W-1 | **One word for one thing in Urdu (owner, 2026-12-30).** Units are کلو، گرام، لیٹر and ملی لیٹر on every page of the client, the owner app included; this changes S1a-5, S1a-6 and the approved pictures that show kg, g or L in Urdu. A sign stays on the left of its number. A unit the restaurant named itself stays as named. A recipe is ریسیپی everywhere, never ترکیب. English, the figures, the printed slips and what is sent do not change. |

## Orders to suppliers (15 v0.3 §4) — v1.4.11

**v1.4.11 — READY (2026-12-29, with 15 v0.3; 08e Phase 8A, N-6 and N-7).** On v1.4.10. The rules are in [15](15_Purchase_Orders_Spec_v0.3.md); markers "⚠️ 15 v0.3 (row X)" stand in the code.

| Row | Change |
|---|---|
| I-1 | `RecordCount` accepts a weekly item. `required_set` goes on the day's first count of an item that is not a weekly one, on that item's own event; a command with only weekly items carries none, freezes no list and moves no average. The weekly item's cost stays the menu cost (E3-13). `inventory-day` lists the weekly items with their last count (15 O-16). |
| I-2 | The day's lines are read for a range of `seq` by the same statement; lines without a cost row go through `costLines` in memory, then the same `usageOf` (15 O-6). The closed sheet does not change. |

## Suppliers and khata (14 v0.3 §4) — v1.4.10

**v1.4.10 — READY (2026-12-28, with 14 v0.3; 08e Phase 7A, N-3).** On v1.4.9. The rules are in [14](14_Suppliers_Khata_Spec_v0.3.md); markers "⚠️ 14 v0.3 (row X)" stand in the code.

| Row | Change |
|---|---|
| I-1 | `GoodsReceived` gains optional `supplier_id`, `settle`; `InventoryEntryReversed` gains optional `replaced`. `ReceiveGoods` and `PriceReceipt` take `confirm_same`. 08's own projection reads none of these. |
| I-2 | E5-8: a correction keeps the supplier and way of paying as they stand now; `GET /queries/receipts` returns them with what was taken off and what is paid. |
| I-3 | S4: the waste reason `sent_back`, for raw goods. |
| I-4 | E6-2: two deliveries whose supplier was picked are compared by its id, as the delivery stands now; one only typed, by the name. |

**v1.4.9 — READY (2026-12-28, 08e Phase 6; two review rounds; the owner approved pictures 30 – 34 and the supplier's name in the owner app, without a phone number, on 2026-12-28; it is built after Phase 5 is on `main`).** v1.4.8 + rows **E6-1 – E6-14** (Part D §3.7 the rules, §8.8 the screens), from `docs/stories/08e-g0.md` T2-1 – T2-10 and T2-12, and `docs/stories/08f-purchase-orders.md` R16. **Hub:** the owner-day document gains one optional list; no command, event, query, setting or migration. **Cloud:** one read, one write ("Keep"), one branch setting, one migration (a column, a table). **Owner app:** one page, "Delivery prices", and one line on Dashboard. **The cloud goes out before any hub** (the document is strict). Tests #83 – #92 are new. **Departures from T2, all technical:** (1) "dearer" and "cheaper" are said only against the same supplier's delivery before it (R16), so the list carries that line, and another supplier's line only when there is none; (2) the page lists the last 30 days, so an item nobody buys any more leaves it.

**v1.4.8 — READY (2026-12-28, 08e Phase 5; two review rounds; the owner approved pictures 21 – 29 and the rounding limit, Rs 100 and 2 %, on 2026-12-28).** v1.4.7 + rows **E5-1 – E5-21** (Part D §3.6 the rules, §8.7 the screens; E5-21 is the owner's D-9 of 2026-12-28, built with Phase 6), from `docs/stories/08e-g0.md` T3-1 – T3-12 and T2-11 (owner rulings, 08e G0, answers 1 and 3), and the owner's word of 2026-12-27 on a delivery that was already counted. **Hub:** one new command `PriceReceipt`, one new event `ReceiptPriced` v1, one new query `receipts`, one migration (one table; `inventory` folded again), four error codes; `ReceiveGoods` and a receipt's correction take a bill total. **Events:** additive optional fields on `GoodsReceived` and `DailySheetClosed`. No new permission, setting or cloud change. Tests #72 – #82 are new. **Departures from T3 and T2-11, all technical:** (1) "Rate not confirmed" is not stored per line: it is an unpriced line of a receipt that has a bill total; (2) a stale form is found by one id, the receipt's last price event, not by the amount of each line; (3) the note of T3-10 is left out on a row valued at the menu cost, which no delivery moves; and an unpriced delivery leaves the note when the average itself starts anew on an empty stock; (4) the price question compares with the set price **and** the last delivery, and is asked only when the amount is far from every one that exists, so an old set price does not ask at every delivery; an amount can be taken away by `PriceReceipt` itself, with a note, because a sheeted day takes no correction; (5) the screen takes a rate or an amount, and only the amount is stored.

**v1.4.7 — READY (2026-12-27, 08e Phase 4; design approved by the owner, `docs/design/08e/phase-4/`).** v1.4.6 + rows **E4-1 – E4-12** (Part D §3.5 the rules, §8.6 the screens), from `docs/stories/08e-g0.md` T1-1 – T1-7 (owner rulings, 08e G0, answer 2: it warns, it never stops the day). **Hub:** the X report and `GET /queries/business-day` each gain one optional field. **Cloud:** one branch setting, `inventory_count_at_close`, one column. No new command, event, permission, error code, query or hub migration. Tests #66 – #71 are new. Review rounds 1 (2 MAJOR, 5 MINOR) and 2, the last (2 MAJOR, 6 MINOR), are fixed. **Departures from T1, technical:** (1) the reminders outside the checklist read `business-day`, which every device session may already read, not a new query; (2) the reminder at "Start day" is on the staff app only: the hub admin's stock page also opens days, but has no way to a count.


**v1.4.6 — READY (2026-12-27, 08e Phase 3; design approved by the owner, `docs/design/08e/phase-3/`).** v1.4.5 + rows **E3-1 – E3-14** (Part D §3.4 the rules, §8.5 the screens), from `docs/stories/08e-g0.md` T0-1 – T0-13 (T0-14 is in v1.4.5). **Hub:** every ticked prepared item is counted (linked or count-only); receipts, transfers and raw waste take unticked items; a changed recipe link closes as `baseline`; food used after a count makes the next opening a range; the sheet lists what it could not calculate; an item's average restarts when it comes back to the count. **Events:** additive optional fields on `CountRecorded` and `DailySheetClosed`, no new event, no new value in `unreliable_reasons` (D46). **One hub migration** (columns, `inventory` refolded). No new command, permission, error code or cloud change. `inventory-day` changes its answer (E3-12). Tests #51 – #65 are new. **⚠️ 2026-12-27, Chrome QA:** S1a-9 (P3-03, client) and the owner's D-8 (P3-05, hub: C17, §6.6; no statement, field or migration). Review rounds 1 (5 MAJOR, 6 MINOR) and 2, the last (2 MAJOR, 3 MINOR), are fixed. **Departures from T0, all technical:** (1) the reach of a count is stored on `inventory_count_history`, not `inventory_counts`: T0-12 needs every count of the day, and the close then reads that table instead, so it has no statement more; (2) the reasons of a count-only item are `no_recipe`, `recipe_incomplete`, `uses_no_counted_ingredient`: too many levels cannot be published (Part B) and falls under `recipe_incomplete`; (3) the "up to … missing" of T0-12 is said in the owner's words of 2026-12-25 ("more used than the recipes say").


**v1.4.5 — READY (2026-12-27, 08e Phase 2; design approved by the owner, `docs/design/08e/phase-2/`; review rounds 1 and 2 fixed).** v1.4.4 + rows **S1b-1 – S1b-12** (Part D §8.4), from `docs/stories/08e-g0.md` T5-13, T0-14 and T5-11 (owner rulings, 08e G0, R4). **Hub:** the device's screen gives the five inventory rights (05a v1.0.16, 01b v1.23); `ReceiveGoods`, `ReceiveTransfer` and `RecordWaste` take an optional `expected_open_day_id`, and `409 INVENTORY_DAY_NOT_ALLOWED` gains the reason `other_day_open`. No new error code, event, event field, statement or migration. **Client:** one unconfirmed entry per tablet. Replaces parts of S1a-2, S1a-4 and S1a-9 (marked). Tests #45 – #50 are new. **Departures from T5-11, all because T0-14 is built with it:** (1) "Try again" stays after the day changed, since the hub's answer is definite then too (S1b-9); the "look in the old day's list, tap Checked" step is kept only for an entry the hub cannot answer for (S1b-8a); (2) the open day is read when a form opens and on focus, not before every send: the hub checks it.

**v1.4.4 — READY (2026-12-25, 08e Phase 1; design approved by the owner, `docs/design/08e/`; review rounds 1 and 2 fixed).** v1.4.3 + one client change: the device Inventory screen is redrawn in the Pulse staff kit (rows **S1a-1 – S1a-14**, Part D §8.3), from `docs/stories/08e-g0.md` T5-1 – T5-10 and T5-12 (owner rulings, 08e G0). **No command, event, payload, query, permission, error code, statement count or migration changes.** Part D §8.1, §8.2 and §10.5 carry "⚠️ Changed by 08 v1.4.4" markers; tests #37 – #42 are new. **⚠️ 2026-12-26, Chrome QA round 1:** the owner's decisions D-1 – D-7 (row **S1a-15**, client only), and **one hub change** (QA P1-32, S14 and §6.6): the default day of `GET /queries/inventory-day` skips a day that a later sheet has already passed. No new statement, field, error code or migration. Not in this version: who may use the screen, the right day and the unconfirmed entry (T5-13, T0-14, T5-11: 08e Phase 2), and the counting rules of T0 (Phase 3).


**v1.4.3 — APPROVED (owner 2026-12-10, "500ms ka budget rakh do").** v1.4.2 + one change: the C19 / Dp-5 performance budget is **500 ms on the pilot box** for `theoreticalUsage` (p95, 03a peak day) **and** for the whole `CloseDailySheet` (was `theoreticalUsage` ≤ 50 ms). Reason: Z2 on the owner's laptop (2026-12-10) measured `theoreticalUsage` p95 154 ms (read 1 42 / read 2 55 / read 3 24 / in-memory 44 ms) and the whole close 172 ms; the close runs once a day, off the order path (bill close +2 ms, day close +2–6 ms, both within budget). 08d-2 goes on at the pilot once the Z3 pilot-box check passes (§I). Markers "⚠️ Changed by 08 v1.4.3 (owner 2026-12-10, budget)". v1.4.2 is kept as history.

**v1.4.2 — as-built (2026-12-10), APPROVED (owner merged #689).** v1.4.1 + the **Part D v1.4.2 as-built patch** (after the Part D v1.0.1 patch table): the 08d build on `module-08d-2` (board `docs/plans/08d-status.md` @ `455fb051`; 18 task PRs #663 – #683, sync #687) — owner rulings G-1 – G-20 (2026-12-09 / 10), as-built AD-1 – AD-40. **Contract changes the owner ruled during the build:** `stock_unit` required on every inventory event line (G-7; no inventory event had been emitted), §6.6 additive `closable_day` (G-18), §6.6 `my_entries` scope for a close-daily-sheet holder (G-15), the §6.4 / §6.5 statement lines (G-5, G-12), `chain_broken` dropped (Dp-5), 01c C-2 widened (G-7), a device holds 1–7 screens (G-1). Markers read "⚠️ Changed by 08 v1.4.2 (AD-n / G-n)". Cross-spec rows (§B – §F of the patch) are applied on each target's next free version at the final `module-08d-2` sync, as 08c did (AD-47). v1.4.1 is kept as history.

**v1.4.1 — as-built (2026-12-09), owner: "v1.4.1 likho: yes" (lead ruling 2026-12-09).** v1.4 + the **v1.4.1 as-built patch** (before Part C): 08c build decisions AD-1 – AD-45, G-1 – G-5, the 5th uncovered reason `recipe_not_in_config`, its log, the pilot retention note and the Deferred 35-day retention. Cross-spec as-built rows are applied at the final `module-02b-tk` → `module-08c` sync (AD-47): 05 v1.0.78, 02b v1.0.53, 01a v2.16, 01b v1.18, 00 v1.17. v1.4 is kept as history.


**v1.4 — APPROVED (owner 2026-12-08 04:56 PKT, "approve").** Checks: `docs/reviews/08_v1.4_targeted_check.md`, `08_v1.4_spot_check.md` (its findings fixed in place; no further run on the reviewer's advice). **§4.5 rows applied** on `module-02b-tk` @ the merge of 2026-12-08: **05 v1.0.73 → v1.0.74** (Q-1, Q-2), **02b v1.0.48 → v1.0.49** (O-1 – O-3), **01a v2.15 → v2.16** (A-0 – A-3), **01b v1.17 → v1.18** (B-1), **00 v1.16 → v1.17** (H-1), **01c v1.5 → v1.6** (08d C-2 only) — re-taken on 2026-12-08 evening after `module-02b-tk` used 05 v1.0.72 – v1.0.73, 02b v1.0.48 and 00 v1.16, **Foundation v1.18** §6.2 append (F-1, no bump), README; Parts A, B, D carry P-1 – P-5 here. *History:* v1.4 was DRAFT (2026-12-08), for one targeted check, then owner approval. Re-based on `module-02b-tk` @ `c23902199`. **Part C** = 08c **v1.1 DRAFT** (`08c_Sale_Cost_Part_v0.6.md`: hostile run 4 fixed, owner answers of 2026-12-08 incl. the Meal people list). **Part D** = 08d v1.0 + **v1.0.1 patch** (08d recheck fixed, owner answers Q-1 – Q-8). **Part B** gains the additive `partial_items` (Part C row P-5) and two optional `CostItem` flags (Part D Dp-15). **Part D** adds one cross-spec row: **01c C-2** (Dp-20), applied at approval. Fixes of the targeted check of v1.4 (`docs/reviews/08_v1.4_targeted_check.md`) are in Part C (08c draft v0.6) and the Dp rows (Dp-2, Dp-3, Dp-4, Dp-5, Dp-7, Dp-13, Dp-20) with markers in every place its M-5 named. v1.3's §4.5 applications (05 v1.0.64, 02b v1.0.43, 01a v2.14, 01b v1.18, 00 v1.16) were withdrawn before merge (those numbers were taken on `module-02b-tk`); they are applied at approval on the then-free numbers. Reviews: `docs/reviews/08c_v1.0_hostile_run4.md`, `docs/reviews/08d_v1.0_hostile_recheck.md`. v1.3 kept as history.

**v1.3 — APPROVED (superseded by v1.4 before merge).**
**v1.3 — APPROVED (owner 2026-12-08 02:51 PKT, "agar koi aur review nahi karwana tw spec approve kardo", 08c).** Adds **Part C = 08c** sale cost, comp / void food outcome and theoretical usage (v1.0, between Parts B and D). Drafts `08c_Sale_Cost_Part_v0.1.md` – `v0.4.md` kept. Reviews: `docs/reviews/08c_v0.1_hostile_run1.md`, `08c_v0.2_hostile_run2.md`, `08c_v0.3_targeted_check.md` (its remaining items fixed in v0.4, approved without a further run on the reviewer's advice). Part C's §4.5 rows applied with it: **05 v1.0.63 → v1.0.64** (Q-1, Q-2), **02b v1.0.42 → v1.0.43** (O-1 – O-3), **01a v2.13 → v2.14** (A-0, A-1, A-3), **01b v1.17 → v1.18** (B-1), **00 v1.15 → v1.16** (H-1), **Foundation v1.18** §6.2 append (F-1, no bump), this file (P-1 – P-4, markers "⚠️ Changed by 08c v1.0 (P-n)"), README (R-1). Owner rulings for 08c: OQ-1 – OQ-12 (a), Q-A – Q-D (Part C §12.3). Build: `docs/plans/08c-plan.md` (next); 08d-2 after 08c.

**v1.2 — APPROVED (owner 2026-11-24 00:23 PKT, 08d).** Adds **Part D = 08d** A-item daily sheet (v1.0, at the end of this file) to Parts A and B. Reviews of 08d: `docs/reviews/08d_v0.1_hostile_run1.md`, `08d_v0.2_hostile_run2.md`, `08d_v0.3_targeted_check.md`, `08d_v0.4_final_check.md` (YES). Part D's §4.5 rows applied with it: **Foundation v1.16 → v1.17** (F-1 `inventory` stream type, F-2 D50 note, F-3 §6.2 codes), **01b v1.10.4 → v1.11** (B-1 five permissions, B-2 settings wire), **01c v1.3 → v1.4** (C-1 receiving fields, "Count daily"), **01a v2.9 → v2.10** (A-1 variance settings + release bump), **05a v1.0.5 → v1.0.6** (D-1 screen key `inventory`, listed-only), README (R-1). Part A changes (row P-1) and Part B changes (row R-b) carry "⚠️ Changed by 08d v1.0 (row)". Build: 08d-1 after 08b is built; 08d-2 after 08c (`docs/plans/08d-plan.md`). 08c is added here as a later version.

**v1.1 — APPROVED (owner 2026-11-24 00:18 PKT, 08b).** One file for the module (owner OQ-1): **Part A = 08a** inventory config (v1.0.1, as built on main), **Part B = 08b** recipes + cost engine (v1.0, below). 08c and 08d are added here as later versions. Part A changes from 08b's §4.5 rows P-1 – P-3 carry "⚠️ Changed by 08b v1.0 (P-n)": the no-bump rule I11 is replaced by Part B's B16 (inventory writes bump), the 08a POST / PATCH statement counts and tests #9, #25, #28, #31, #35 follow, R4 refuses a `kind` change of a recipe owner, and `BUILTIN_UNITS` gains `lb` / `oz`.

# Part A — 08a Inventory config (v1.0.1, as built)


**v1.0.1 — as-built patch (2026-11-23), no behaviour change.** Records the build's AD-rows that differ from v1.0 text (`docs/plans/08a-status.md` Z1, AD-1 – AD-12, G-1). AD-10 and AD-11 owner-approved; G-1 owner ruling (→ AD-5). Markers "⚠️ v1.0.1 (AD-n)". One line per item:
- **AD-11** §7 Logging: no explicit write log line (no 01a / 01c config write logs one; the owner request logger exposes only `error`) → §12.4 deferred. Notes are still never logged.
- **AD-5 / G-1** test 23 and §12.1: the 01c suite passes unchanged **except #35** and the wire-shape expected values of **#28**, plus two non-numbered fixtures (`menu-variants/versions.test.ts` version input, client `owner/menu/ItemSections.test.tsx`), each marked "⚠️ 08a C-7 / C-5"; no logic or assertion change.
- **AD-8** §6.3 Queries: R4 adds one drawers read when R1 / R2 do not run (the precedence row's shared read); `code: null` skips R7's read (a null never clashes); R7 also runs on an archived merged row.
- **§5.3** `MenuCostWire.branch_id` = the branch of the chosen price row; `null` when the every-branch price won.
- **Audit `after`** of units, prices and yields = the wire without display fields (`recorded_by_name`, `is_current`) + `stock_item_id`.
- **AD-3** each new route adds its own `ROUTE_CASES` entry (§6); the C7 sweep and append-only tests stay one task.
- **AD-10** `AuditEntity` (`apps/cloud/src/lib/config-audit.ts`) mirrors A-1's three entities; **AD-6** the 05 billing-settings test pins `scratchDatabaseAt(18)`.
- **AD-12** test 26 skips its git comparison in CI's shallow checkout; the gate's hub + engine jobs are the evidence there; the git check runs locally.
- **AD-1** `CloudTestHooks` (`apps/cloud/src/server.ts`) gains the optional `afterStockItemLock?(route)` (test only). **AD-2** `STOCK_ITEM_COLUMNS` carries the four new columns. **AD-7** the price-candidate read exists twice (inventory repository, stock-items list): cleanup later.
- Follow-ups (not spec rules, board): the cross-tenant test's 404 list lacks the four 08a routes; the item page's route moves to `router.ts`.


**v1.0 — APPROVED (owner, 2026-11-23 19:58 PKT, "approve karo").** Reviews: hostile run 1 (`docs/reviews/08a_v0.1_hostile_run1.md`), targeted check (`08a_v0.2_targeted_check.md`), spot check (`08a_v0.3_spot_check.md`), final check (`08a_v0.5_final_check.md`: 6/6 ✓, checklist 27/27, "Ready for owner approval: YES", 2 NIT). The two NITs are folded here (markers "⚠️ v1.0 (Q-n)"): **Q-1** I11's reason no longer says market rates are daily (since OQ-3 a rate may hold up to 30 days); **Q-2** C-3 / I9 place the `kind` check right after the draw's own reference check, so its order against the other references of the step is the draw's `not_found` / `archived` order today. The §4.5 rows are applied in the same commit: **01c → v1.2** (C-1 – C-10), **01a → v2.8** (A-1, A-2), README (R-1). No other change from v0.5. **Next: plan** `docs/plans/08a-plan.md` (pipeline step 5).


**v0.5 — DRAFT (2026-11-23), fixes the spot check** (`docs/reviews/08a_v0.3_spot_check.md` on v0.3: 7 ✓, 2 ✗ (N-3, N-4); new 0 BLOCKER, 0 MAJOR, 4 MINOR, 2 NIT, P-1 – P-6). Text and tests only; no rule, route, table or count changes. Markers "⚠️ v0.5 (P-n)":
- **P-1** I9 / C-3: a sent draw is checked `not_found`, then `archived` **only when the merged item is active** (01c's `requireActive`, `restaurant/service.ts` reference step), then `wrong_kind`; a POST is always active.
- **P-2** §9 `wrong_kind` row restated by the I9 draw rule.
- **P-3** test 15 (a): archived item PATCH sending a draw onto an ingredient → `wrong_kind`; test 15 (b): ordinary PATCH of an active item over a raw-edited wrong-kind stored draw → `wrong_kind`, nothing written.
- **P-4** test 19b: order A = PATCH holds at `afterStockItemLock`, restore → `422 wrong_kind`; order B = restore holds at `patchMenuItem`'s existing `beforeBump`, PATCH → `409 CONFIG_IN_USE`. The unnamed hook is dropped.
- **P-5** I11 / A-2: "first statement inside the transaction (after the idempotency key, on a POST)"; §11 step 4 wording.
- **P-6** §5.1 FK comments separated.


**v0.4 — DRAFT (2026-11-23), owner answers to §12.3 OQ-1 – OQ-4** (owner, 2026-11-23 19:42 PKT). Markers "⚠️ v0.4 (OQ-n)". One line per item:
- **OQ-1** one file for the whole module: 08b, 08c and 08d are added to **this** file as later versions (each slice its own part, 12 sections, after this one), not as separate `08b_…` files.
- **OQ-2** the owner enters market rates from the owner app until 08d's hub screen (as the v0.3 default).
- **OQ-3** **the owner sets a market rate's validity when he enters it**: body `valid_for_hours` 1 … 720 (30 days), default 24; `valid_until_at = created_at + valid_for_hours × 3 600 000`. Replaces the fixed 24 h (I6, §5.1 CHECK, §6.6, §8.3, tests 4, 33, 40). Manual prices stay open-ended.
- **OQ-4** `price_minor` 0 stays refused (as v0.3).


**v0.3 — DRAFT (2026-11-23), fixes the targeted check** (`docs/reviews/08a_v0.2_targeted_check.md`: 22 ✓, 2 ✗ (m-4, m-6), new findings 0 BLOCKER, 0 MAJOR, 9 MINOR N-1 – N-9). Next: spot check of N-1 – N-9, then owner approval. Each change carries "⚠️ v0.3 (N-n)". One line per item:
- **N-1** §5.3 `is_current` = latest row among those with its name **and** `base_unit` = the item's `stock_unit` (the I5 step 2 set); test 29 adds the g → piece → g case.
- **N-2** `recorded_by` FKs restored (the audit insert's actor FK takes the `owner_users` key-share lock anyway, so dropping them saved nothing); the lock paragraph names that lock. Run 1 m-4 is closed by naming the locks, not by avoiding them.
- **N-3** I9 is the one statement of the draw rule; §3.3, C-3 and C-9 point to it: a **sent** draw is checked on every item POST / PATCH in C4's reference step (`not_found` / `archived`, then `wrong_kind`); a **stored** draw is checked by R9b when the merged item is active and `stock_draws` is not sent, after R9.
- **N-4** test 19b: restore vs kind PATCH as two transactions.
- **N-5** race tests use a test-only hook `afterStockItemLock`, called on the PATCH and on the three POSTs right after their stock-item lock (`beforeBump` does not run on a no-bump PATCH); test 21 moves to §11 step 8.
- **N-6** §6.3: `assertTenantWide` is 01c's first statement inside the transaction on every path (as built, `menu-variants/service.ts` `patchStockItem`); I11 only drops the two bump statements. I11, A-2 and §6.3 Queries reworded (the v0.2 "+1 tenant-wide read when no bump" was wrong).
- **N-7** a `stock_items_active_code` violation maps to `409 CONFIG_NAME_TAKEN { entity: 'stock_item_code' }` (constraint-name map, as the name index); on a restore or two concurrent POSTs either `409` may answer; test 8 adds the restore case.
- **N-8** test 3 values in minor units: 30/1 per g, 10 000/3 per piece.
- **N-9** v0.2 changelog: M-4 tests are 2, 28.

**v0.2 — DRAFT (2026-11-23), fixes hostile review run 1** (`docs/reviews/08a_v0.1_hostile_run1.md`: 0 BLOCKER, 8 MAJOR, 16 MINOR; resolution table at the end of that file). Next: a **targeted check** of the rows below, not a full run 2. Each change carries "⚠️ v0.2 (M-n / m-n / cut-n)". One line per item:
- **M-1** C-9 (new): 01c §6.5 checks the **merged** draw's stock item is `prepared` on every PATCH whose merged item is active (restore included); test 19.
- **M-2** C-10 (new), §8.6: the menu item form's draw picker asks `kind=prepared`; test 37.
- **M-3** §6.4 runs the §6.1 candidate read for `menu_cost` (7 statements); test 30.
- **M-4** I4 / I5: an item unit may carry a built-in's name when that built-in's base is not the item's stock unit (`l` on ghee in g, `kg` on a piece item); item units resolve before built-ins; tests 2, 28 (⚠️ v0.3 N-9: was "2, 24").
- **M-5** I10: P1 has one owner covering every branch (01b B8 / M8); every 08a write is tenant-wide; `branch_id` on a price is the price's scope, not the writer's.
- **M-6** I6: `branch_id` only with `kind = 'market_rate'` (it expires by itself); branch manual prices → §12.4.
- **M-7** §4.5: rows C-9, C-10; C-5 names 01c test #35 (4 → 5 statements); A-2 targets 01a S8, S26 and the §6 common write script; test 23 / DoD say "except #35".
- **M-8** §10.3 tests 20–22: the three POSTs against the PATCH they serialise with.
- **m-1** `display_per.minor` a decimal string; an exact value above 0 never shows as Rs 0 (`below_one_minor`). **m-2** scripts "validate → `BEGIN` → key → tenant-wide read → …" with exact statement counts. **m-3** a body `branch_id` is a C1 reference (`422 not_found`), not C2. **m-4** the `branches` key-share lock named (⚠️ v0.3 N-2: the `recorded_by` FKs are back; the `owner_users` lock is named instead). **m-5** paye edge row rewritten. **m-6** unit / price rows of an old stock unit come back if the unit changes back — stated as intended (I5). **m-7** one time column: `created_at` + `valid_until_at`. **m-8** moot (the two booleans move to 08d). **m-9** `stock_items_kind` index dropped. **m-10** `StockItemWire` extended in place in `admin/menu-variants.ts`. **m-11** `inventory/conversions.ts`, `Unit` imported from `../units`. **m-12** BIGINT columns → `BigInt(string)`, never `Number()`. **m-13** code clash read before the write: code `409` before name `409`. **m-14** `400` on §6.1, §6.4. **m-15** yield test quantities in the item's stock unit. **m-16** README marker text aligned at approval.
- **Pilot cuts adopted** (review "Over-engineering" 1–4): cut-1 no branch-scoped writer path; cut-2 = M-6; cut-3 `shelf_life_days`, `default_purchase_unit`, `must_weigh_on_receipt`, `track_piece_count` move to **08d** with their consumer (R6, R7's piece rule, two CHECKs, tests gone); cut-4 no `stock_items_kind` index, no single-value `yield_profiles.source`, one time column. 14 → 11 build tasks.

**v0.1 — DRAFT (2026-11-23)**, kept as history.

This file holds **slice 08a**; 08b (recipes + cost engine), 08c (sale cost + comp / void outcome) and 08d (A-item daily sheet) are added to this same file as later versions (⚠️ v0.4 OQ-1).

---

## §1. Header

| Field | Value |
|---|---|
| Module | 08a Inventory config: ingredients and packets as stock items with a `kind`, three inventory fields, item units (purchase units, the paye piece weight, per-litre ghee), the price list ("menu cost": manual and market-rate prices with history), yield profiles. Cloud and owner app only |
| Version | **v1.0.1 — APPROVED, as built** (2026-11-23, AD-rows). **v1.0 — APPROVED** (owner 2026-11-23). v0.5 — DRAFT (spot check fixed). v0.4 — DRAFT (owner answers OQ-1 – OQ-4). v0.3 — DRAFT (targeted check fixed). v0.2 — DRAFT (run 1 fixed). v0.1 — DRAFT |
| Depends on | Foundation v1.15 (APPROVED); 00 Hub Platform & Access v1.12.3 (owner auth, tenant guard); 01a Restaurant Setup v2.7.5 (`config_audit`, `withIdempotency`, S7, S8, S26, common write script, C1 / C2); 01b Staff and Roles v1.10.3 (B8: one owner per tenant in P1); 01c Menu Variants v1.1.4 (`stock_items`, `stock_item_branches`, `stock_draws`, versioned writes, snapshot `stock_items[]`) |
| Inherits | **Shared Standards from Foundation v1.15 §6**, unchanged. Carried conventions C1–C9 (README). 08a extends 01c's stock-item routes, so 01c's behaviour is the default where this spec is silent |
| Changes other specs | 01c → v1.2 (rows C-1 – C-10), 01a → v2.8 (rows A-1, A-2), README (R39, module map, Milestone A). 01b, 03a / engine, foundation: **no change in 08a** (§4.5 says why). Full list: §4.5 |
| Tier | T2 Production (foundation §1) |
| Milestone | A (pilot), by README R39. Slice order 08a → 08b → 08c → 08d |
| Inputs | `docs/stories/08-g0.md` §0, §1 (D3, D7, D8, D9), §2, §3.1–§3.6, §4; README R18, R26, R28, R29, R30, R39, C1–C9; 01b B8, M8; 01c V3–V5, V13, §3.3, §4.6, §5.4, §6 lock order, §6.4–§6.9, §8; review run 1; code `apps/cloud/src/modules/menu-variants/`, `apps/cloud/src/modules/restaurant/` (item writes), `apps/cloud/src/modules/config-sync/builder.ts`, `apps/cloud/src/lib/config-version.ts`, `packages/events/src/admin/menu-variants.ts`, `packages/domain/src/units.ts`, `apps/client/src/features/owner/{stock-items,menu}/` |

### Stories covered

| Source (08-g0) | Item | How |
|---|---|---|
| §2 PILOT "Units & conversions (global + item-specific, versioned)" | Seed globals kg↔g, pao, maund, darjan; item-specific paye piece ≈ X g; versioned; on-hand never recomputed | Built-in units are constants (I3); item units are append-only versions (I4) |
| §2 PILOT "Item master" | raw / packet / produced; `cost_category`, `is_a_item`, code | `stock_items.kind` + three fields (I1, I2). The receiving fields (`must_weigh_on_receipt`, `track_piece_count`, `shelf_life_days`, purchase unit) come with 08d, their first reader (⚠️ v0.2 cut-3) |
| §2 PILOT "PriceObserved (manual, market_rate)" | Price history only; every write with user + note | Price list rows, append-only, `config_audit` (I6, I7) |
| §2 PILOT "Yield profiles (manual test cut, versioned)" | One active profile per item; test AP / EP | `yield_profiles`, append-only; yield in basis points (I8) |
| §4 rules | Item create / edit = MGR+; every price change audited with user + note; missing price → never 0 | Owner-app writes (I10); `config_audit` + `recorded_by` + `note`; no price row = no price (I7) |
| §7 drill 1 (paye yield test) | Record the test cut's AP / EP and the g per piece | Yield POST with `test_ap_qty` / `test_ep_qty`; item unit `piece` on raw paye |
| Roadmap I3, I17 (part) | Purchase / stock / recipe units; price history per ingredient | I4, I6 |

### In scope
- Cloud: `stock_items.kind`, `code`, `cost_category`, `is_a_item`; item units; price list; yield profiles; changed 01c stock-item routes (§6.6–§6.9), a changed 01c item-write rule (C-9), four new routes. Migration `0018_inventory_config.sql`.
- The snapshot builder lists only `kind = 'prepared'` stock items (01c §4.6 rule 4, defence in depth; I9).
- Pure functions in `@pos/domain` (`inventory/`): built-in units, unit resolution, price per stock unit, effective menu price, yield from a test cut. 08b–08d call them.
- Owner app: stock items list by kind, item form with the new fields, item page with Units, Menu cost and Yield sections; the menu item form's draw picker lists prepared items only.

### Out of scope
- Recipes, cost engine, plate cost, coverage %, `require_recipe_for_menu`, `visibility_scope` / `ck_only` → **08b**.
- Any snapshot key for inventory data (items, units, prices, yields) → **08b** (first hub consumer). 08a changes nothing a hub receives.
- Sale cost, `OrderCosted`, comp kinds, theoretical usage → **08c**.
- `inventory` stream type (foundation bump), receiving and its item fields (`must_weigh_on_receipt`, `track_piece_count`, `shelf_life_days`, `default_purchase_unit`), waste, counts, MWA ("today's cost"), daily sheet, hub permissions → **08d** (⚠️ v0.2 cut-3).
- Branch-specific manual prices, a second (branch-scoped) owner user, suppliers, quotes, `supplier_id` on prices or yields, price-jump alerts, tenant-defined global units, retiring a unit → §12.4.

---

## §2. Existing architecture that must not change

| Item | Source |
|---|---|
| Cloud config is relational and canonical; owner routes under `/v1/admin`, JWT + tenant guard; creating `POST`s through `withIdempotency` with the key inserted first inside the transaction (S7); `writeConfigAudit` insert-only | F §3.3, §6.4; 01a S7, S8, S26 |
| Tenant-level writes need an owner covering every branch: `coversEveryBranch` reads the owner row inside the write's transaction (`403 PERMISSION_DENIED { reason: 'tenant_wide_write' }`, S8, `lib/config-version.ts`) | 01a S8 |
| **P1 has one owner per tenant, covering every branch**; a second owner login is deferred | 01b B8, M8 |
| Stock items: `stock_unit ∈ piece, g, ml`; name unique among active stock items (all kinds); versioned PATCH (`expected_version`, `409 CONFIG_STALE`); one version builder (`menu-variants/versions.ts`) | 01c V3, V13, §5.4 |
| Pre-cooked stock is engine-owned: `EngineState.stock` folds only the snapshot's `stock_items[]` (rows with a `stock_item_branches` row); `stock_draws` reserve from them; the builder drops a draw onto an uncounted stock item | 01c V4, V5, V12, §4.6; F §3.1 D50 |
| Money is integer minor units, quantities integers in the smallest unit; BigInt inside calculations; no floats or decimal strings in storage | F §4.1 D47; 01a S44 |
| Snapshot schema 4; additive optional keys only within a version | 01a S28, R29 |
| Lock order of 01c §6 (kinds 1–10, `stock_items` = 5, `branches` = 10 last) | 01c §6 |

---

## §3. Domain rules

### 3.1 Module decisions

| # | Decision | Reason | Overrides / changes |
|---|---|---|---|
| I1 | **Ingredients and packets are stock items with a `kind`** (owner ruling C2 (a), R28). `stock_items.kind ∈ prepared \| ingredient \| packet`, default `prepared`; every existing row becomes `prepared`. `prepared` = 01c's pre-cooked pool (PAYE-COOKED, karahi pot); `ingredient` = purchased raw item (beef, paye, ghee, onion); `packet` = coded CK output used at branches (TP-1, QM-1, PY-1). 08-g0's `produced` item is a `prepared` stock item (paye cooked at the branch, owner ruling on OQ3); `purchased_prepared` is not in the pilot (§12.4) | One table, one name space, R28 as approved; PAYE-COOKED already exists as a prepared row | 01c V3 ("the inventory module adds `kind`") — fulfilled |
| I2 | **Three inventory fields on every stock item:** `code` (null or 1–16 of `A–Z 0–9 -` after trim + uppercase, unique among active), `cost_category ∈ food \| packaging \| cleaning \| beverage` (default `food`), `is_a_item` (default false). `packet` ⇒ `stock_unit = 'g'` (08-g0 §0). `carries_over` ⇒ `kind = prepared` (it has no meaning off the engine). ⚠️ v0.2 cut-3: `must_weigh_on_receipt`, `track_piece_count`, `shelf_life_days`, `default_purchase_unit` are 08d's | 08-g0 §3.2; 08b / 08c / 08d lists read these three; the others have no reader before 08d | 08-g0 `purchase_pack_qty` dropped: the pack size is an item unit ("1 peti = 12 kg", I4) |
| I3 | **Built-in units are constants, not data** (`@pos/domain` `BUILTIN_UNITS`): `kg` = 1 000 g, `pao` = 250 g, `maund` = 40 000 g, `l` = 1 000 ml, `darjan` = 12 piece. Names case-insensitive, stored lowercase. They are physical or trade facts, the same for every tenant: no seed, no table, no 00 CLI change. `tray` is **not** built in (24 or 30 by supplier): it is an item unit on Anday | 08-g0 §3.1 seed list; R18 covers settings that differ by restaurant, these do not | 08-g0 §3.1 "seed globals" as rows → constants; tenant-defined global units deferred (§12.4) ⚠️ Changed by 08b v1.0 (P-3): `BUILTIN_UNITS` gains **`lb`** = 45 359 237 / 100 000 g and **`oz`** = 45 359 237 / 1 600 000 g (exact BigInt fractions; built-ins are domain constants, so `stock_item_units`' `factor_den ≤ 10^6` does not bind them); no gallon |
| I4 | **Item units, append-only versions.** A row `stock_item_units { stock_item_id, unit_name, base_unit, factor_num, factor_den }` means "1 `unit_name` = `factor_num / factor_den` `base_unit`", `base_unit` = the item's `stock_unit` at write time. A newer row for the same `(stock_item_id, unit_name)` supersedes the older (latest `created_at`, then id); rows are never updated or deleted. `unit_name`: 1–20 chars, trimmed, lowercase, `[a-z0-9 ._-]`; **not the item's own `stock_unit`**; **not a built-in whose base is the item's `stock_unit`** (that built-in already resolves). ⚠️ v0.2 M-4: a built-in name whose base differs **is** allowed — `l` on ghee stocked in g (1 l = 920 g), `kg` on a piece item bought by weight (1 kg = 5 / 7 piece); `piece` on a g / ml item (paye: 1 piece = 182.5 g → 365 / 2), `g` / `ml` on a piece item. `factor_num` 1 … 1 000 000 000, `factor_den` 1 … 1 000 000, stored reduced by their gcd. **On-hand stock and stored prices are never recomputed** when a unit changes (08-g0 §3.1) | Exact ratios with integers (owner ruling C4 (a)); per-litre ghee and per-kg pricing of piece items without paisa loss | 08-g0 `UnitConversionDefined` event → config rows (C7 (a): config is cloud-canonical) ⚠️ Changed by 08b v1.0 (P-3): `lb` / `oz` cannot be an item unit on a g item (they resolve already) and may be one on a piece item; an item unit already named `lb` / `oz` keeps resolving with its own factor (I5 step 2), no migration |
| I5 | **Resolving a unit for an item** (`resolveUnit(item, unitName, itemUnits)`), direct only, no chains, in this order (⚠️ v0.2 M-4): (1) `unitName = item.stock_unit` → 1/1; (2) the item's latest item unit with that name **whose `base_unit` = the item's current `stock_unit`**; (3) a built-in whose base = the item's `stock_unit`; else not convertible. Step 2 never collides with step 3 (I4 refuses that name). A unit row whose `base_unit` is not the item's current `stock_unit` is ignored and shown as "other unit" in history; ⚠️ v0.2 m-6: if the item's `stock_unit` later changes back, those rows (and prices in that unit, I7) count again — intended: they were right for that unit, and no row is ever rewritten | One rule for every later slice (08b recipe save, 08d receipt) | — |
| I6 | **Price list ("menu cost").** Append-only rows `item_prices { stock_item_id, branch_id, kind ∈ manual \| market_rate, unit_name, price_minor, stock_qty_num, stock_qty_den, stock_unit, created_at, valid_until_at, note, recorded_by }`. At write the server resolves `unit_name` (I5) and **freezes** the conversion (`stock_qty_num / stock_qty_den` stock units per 1 `unit_name`) and the item's `stock_unit`. `price_minor` 1 … 1 000 000 000 (0 refused: a free item is not a price, D9). A price takes effect at `created_at` (no backdating; restatement is POST, §12.4). `manual`: `valid_until_at` null, `branch_id` **must be null** (⚠️ v0.2 M-6: a branch manual price could never be removed; one pilot branch needs none). `market_rate`: the owner sets its validity when he enters it (⚠️ v0.4 OQ-3): `valid_for_hours` 1 … 720, default 24, `valid_until_at = created_at + valid_for_hours × 3 600 000` (08-g0 §3.4 said "today only"; the owner chose an entered validity); `branch_id` null (tenant mandi rate) or one branch. Price per stock unit = `price_minor × stock_qty_den / stock_qty_num` minor units, a fraction, never rounded or stored. ⚠️ v0.2 m-12: BIGINT columns reach the service as strings and are read with `BigInt(string)`, never `Number()` (01c §5.4's canonicalisation helper is not used for prices) | Owner ruling C7 (a): plate cost in the owner app from day one; a frozen conversion keeps old prices meaningful when a unit is corrected | 08-g0 `PriceObserved` event (manual, market_rate) → config rows; `price_per_stock_unit NUMERIC(14,4)` → a fraction (C4 (a)); ⚠️ v0.2 m-7: `valid_from` / `valid_to` → `created_at` / `valid_until_at` (F §6.6 `_at`) |
| I7 | **Effective menu price** (`effectiveMenuPrice(rows, branchId, nowMs, stockUnit)`, pure): candidates are rows with `stock_unit` = the item's current `stock_unit`, `created_at ≤ now` and (`valid_until_at` null or `now < valid_until_at`). If any candidate has `branch_id = branchId`, choose among those; else among `branch_id` null. Within the chosen set the latest wins: `created_at` desc, then `price_id` desc. Kind does not rank: a newer market rate beats an older manual price and the reverse (08-g0 §3.5 step 2). A branch market rate expires at its `valid_until_at` and the branch falls back to the every-branch set by itself. No candidate → `null` (**no price**; 08b marks the cost `partial`, D9; never 0) | 08-g0 §3.5 step 2, D9 | — |
| I8 | **Yield profiles, append-only.** `yield_profiles { stock_item_id, yield_bp, test_ap_qty, test_ep_qty, test_unit, note, recorded_by }`; `yield_bp` 1 … 50 000 (0.01 % … 500 %, D8 `0 < y ≤ 5`). Sent either as `yield_bp` or as both test quantities in the item's `stock_unit` (1 … 1 000 000 000), then `yield_bp = round_half_up(ep × 10 000 / ap)`, refused (`400`) outside 1 … 50 000. The active profile is the latest row. The source is always a manual test in the pilot (no column, ⚠️ v0.2 cut-4; 08-g0's `batch_avg` is POST and adds it). **Ingredient only** (`422 wrong_kind`): a packet is already edible, a prepared item's yield is its batch recipe (08b) | Owner ruling C4 (a): `yield_bp`; drill 1 records the test cut | 08-g0 `yield` fraction → basis points |
| I9 | **Only `prepared` stock items reach the engine.** A `stock_item_branches` row (counted at a station) may point only at a `prepared` stock item (`422 wrong_kind`, C-4). **Draw rule (⚠️ v0.3 N-3, the one statement C-3, C-9 and §3.3 use):** a **sent** draw (`stock_draws` in the body of any item POST or PATCH, active or archived item) must be `prepared`, checked in C4's reference step with the existing `FOR SHARE` read: `not_found`, then `archived` **only when the merged item is active** (01c's `requireActive`; an archived item may keep a draw onto an archived stock item until R9 at its restore), then `wrong_kind` (⚠️ v0.5 P-1); a **stored** draw is checked by R9b when the merged item is active and `stock_draws` is not sent (a restore, or an ordinary PATCH over raw-edited data), after R9 (`archived` first, then `wrong_kind`). Both answer `422 { field: 'stock_draws.0.stock_item_id', reason: 'wrong_kind' }` (⚠️ v0.2 M-1). Changing `kind` away from `prepared` is refused while the item has a `stock_item_branches` row or an active drawer (`409 CONFIG_IN_USE`); an archived drawer does not block it, and is then caught at its restore. The builder also filters `kind = 'prepared'`. So `EngineState.stock`, the hub stock page and 02b's reservations never see an ingredient or packet, and **no engine or hub code changes** | Owner ruling C3 (a): the engine never sees inventory stock; an invariant at the write plus a builder filter is cheaper and safer than filters in engine code | 01c §6.4, §6.5, §6.8, §6.9, §4.6 rule 4 (rows C-3 – C-6, C-9) |
| I10 | **Who may write** (⚠️ v0.2 M-5, cut-1). P1 has one owner covering every branch (01b B8), so **every 08a write is a tenant-level write**: `assertTenantWide` inside the transaction (S8's check, without the bump). A price's `branch_id` is the price's scope, not the writer's. 08-g0's "MGR+" is met by the owner alone in the pilot; managers enter nothing in the cloud. Hub permissions are 08d's | Reuses 00 / 01a guards; no user the pilot cannot have | — |
| I11 | **Inventory-only writes do not bump `config_version`.** Item units, prices, yields, and a stock-item PATCH that changes only fields absent from every snapshot (`kind`, `code`, `cost_category`, `is_a_item`) write and audit but do not bump: no hub reads them in 08a, so a bump would make every hub append `BranchConfigApplied` and refetch an identical snapshot, on every price, unit or yield entry (⚠️ v1.0 Q-1: was "(market rates are daily)"). A stock-item PATCH that changes `name`, `stock_unit`, `carries_over` or `archived` bumps every branch as 01c §6.8 does. ⚠️ v0.3 N-6: the tenant-wide check is unchanged: 01c's writes already run `assertTenantWide` as their first statement inside the transaction (after the idempotency key, on a POST; ⚠️ v0.5 P-5) and then `bumpEveryBranch` without a second read (`lib/config-version.ts`); a no-bump write keeps the first and drops the two bump statements; the three new POSTs do the same. **08b changes this rule** when it adds the inventory snapshot key | Avoids pointless hub refetch; keeps the bump tied to snapshot content | 01a S8, S26 and the §6 common write script; 01c §6.8 (rows A-2, C-5) ⚠️ Changed by 08b v1.0 (P-1): **replaced by Part B's B16** — item units, prices, yields and a stock-item PATCH of `kind` / `code` / `cost_category` / `is_a_item` now bump (every branch; a branch market rate bumps only that branch); A-2's exception in 01a is removed |
| I12 | **"Menu cost" vs "today's cost" (owner ruling C7).** Everything 08a stores and shows is **menu cost**: the configured price of I7. "Today's cost" is reserved for the hub's moving weighted average from receipts (08d) and is never shown in 08a. Owner-app labels: section **"Menu cost"**, help line "Price you set. Today's cost from deliveries is on the hub's Inventory screen" (⚠️ Changed by 08d v1.0 (P-1): was "… on the hub (coming)"). Neither label is used for the other value anywhere in 08a–08d | Two price sources must never be confused | — |
| I13 | **Versioned stock-item writes keep 01c V13**; the version input (01c §5.4) gains `kind`, `code`, `cost_category`, `is_a_item`. Units, prices and yields are append-only and need no version: two concurrent writes both land and the latest wins by I4 / I7 / I8 | A lost update is impossible on an append | 01c §5.4 (row C-7) |
| I14 | **Names** (⚠️ v0.2 m-8). `is_a_item` follows F §6.6; `carries_over` keeps 01c's name | — | — |

### 3.2 Kinds and fields

| Field | prepared | ingredient | packet |
|---|---|---|---|
| `stock_unit` | piece / g / ml | piece / g / ml | **g only** |
| Branch row (counted at a station), drawer of an active menu item | yes (01c) | **no** (I9) | **no** (I9) |
| `carries_over` | 01c meaning | false only (`400`) | false only (`400`) |
| `code`, `cost_category`, `is_a_item`, item units, prices | yes | yes | yes |
| Yield profile | no | **yes** | no |

### 3.3 Validation rules (cloud, beyond 01c §3.3)

| Rule | Error |
|---|---|
| `kind ∈ prepared, ingredient, packet` | `400` |
| `code` null or `^[A-Z0-9-]{1,16}$` after trim + uppercase; unique among active stock items (one read before the write when `code` is sent, ⚠️ v0.2 m-13; the `stock_items_active_code` index is the backstop and maps to the same `409` by constraint name, as the name index does, ⚠️ v0.3 N-7: on a restore or two concurrent POSTs, where only the indexes answer, either `409` may come first) | `400` / `409 CONFIG_NAME_TAKEN { entity: 'stock_item_code' }` |
| `cost_category` in its list | `400` |
| Merged row: `kind = packet` ⇒ `stock_unit = 'g'` | `422 CONFIG_REFERENCE_INVALID { field: 'stock_unit', reason: 'packet_unit' }` |
| Merged row: `carries_over` ⇒ `kind = prepared` | `400` |
| `kind` away from `prepared` while a `stock_item_branches` row or an active drawer exists | `409 CONFIG_IN_USE { used_by: { entity: 'stock_item_branch' \| 'menu_item', ids } }` (branch rows reported first) |
| Branch-row set onto a non-prepared item | `422 { field: 'stock_item_id', reason: 'wrong_kind' }` |
| Item draw onto a non-prepared item, by the I9 draw rule (sent: any item; stored: merged-active item) | `422 { field: 'stock_draws.0.stock_item_id', reason: 'wrong_kind' }` |
| Item unit: name rules I4; num / den ranges | `400` |
| Item unit / price / yield on an archived item | `422 { field: 'stock_item_id', reason: 'archived' }` |
| Price `unit_name` not resolvable (I5) | `422 { field: 'unit_name', reason: 'not_convertible' }` |
| Price `kind = 'manual'` with `branch_id` not null | `400` (⚠️ v0.2 M-6) |
| Price `valid_for_hours`: market rate only, 1 … 720, default 24 | `400` (⚠️ v0.4 OQ-3) |
| Price `branch_id` unknown or another tenant's (a body reference, C1; ⚠️ v0.2 m-3) | `422 { field: 'branch_id', reason: 'not_found' }` |
| Yield on a non-ingredient | `422 { field: 'stock_item_id', reason: 'wrong_kind' }` |
| Yield body: exactly one of `yield_bp` or (`test_ap_qty` and `test_ep_qty`); computed or sent value in 1 … 50 000 | `400` |
| `note` ≤ 200 chars, trimmed, empty → null | `400` |

---

## §4. Contracts

### 4.1 Consumes

| From | What |
|---|---|
| 00 | owner JWT, tenant guard, password guard |
| 01a | `withIdempotency`, `writeConfigAudit`, `assertTenantWide`, `coversEveryBranch`, `bumpEveryBranch`, the common write script |
| 01c | `stock_items` routes and service (`apps/cloud/src/modules/menu-variants/`), item draw checks (`apps/cloud/src/modules/restaurant/`), `versions.ts`, the builder's stock-items query, owner-app stock-items and item-form views |

### 4.2 Exposes (later slices rely only on these)

| Export | Shape | Used by |
|---|---|---|
| `@pos/domain` `inventory/conversions.ts` (⚠️ v0.2 m-11; `Unit` from `../units`) | `BUILTIN_UNITS: Readonly<Record<'kg'\|'pao'\|'maund'\|'l'\|'darjan', { base: Unit, num: bigint, den: bigint }>>`; `normaliseUnitName(s) → string`; `resolveUnit(item: { stock_unit: Unit }, unitName, itemUnits: ItemUnitRow[]) → { num: bigint, den: bigint } \| null` (I5); `toStockUnits(qty: bigint, conv) → { num: bigint, den: bigint }` | 08b recipe save, 08d receipt |
| `@pos/domain` `inventory/prices.ts` | `pricePerStockUnit(row) → { num: bigint, den: bigint }` (minor units per stock unit, I6; row values as `bigint`); `effectiveMenuPrice(rows, branchId, nowMs, stockUnit) → PriceRow \| null` (I7) | 08b, 08c |
| `@pos/domain` `inventory/yield.ts` | `yieldBpFromTest(ap: number, ep: number) → number` (I8, half up); `activeYield(rows) → YieldRow \| null` | 08b ⚠️ Changed by 08b v1.0 (P-1): done in Part B (`inventory` key B15, bump rule B16; no `ck_only` in the pilot, owner ruling) |
| `@pos/events` | `StockItemWire` extended **in place** in `admin/menu-variants.ts` (⚠️ v0.2 m-10); new `ItemUnitWire`, `ItemPriceWire`, `MenuCostWire`, `YieldProfileWire` and the §6 bodies in `admin/inventory.ts` | owner app, 08b |
| Invariant | A snapshot `stock_items[]` entry is always `kind = prepared`; an active menu item's draw points only at a prepared stock item (I9) | 03a engine, 02b, hub stock page, 08b |
| `config_audit` entities | `stock_item_unit`, `item_price`, `yield_profile` (action `create`) | 06, 07 |

### 4.3 Requirements carried to later slices

| To | Requirement |
|---|---|
| 08b | Adds the inventory snapshot key (items by kind, current item units, effective-price inputs, active yields; `ck_only` filtering) and with it the bump rule for inventory writes (replaces I11). Recipe-line convertibility uses `resolveUnit`. Missing price (`effectiveMenuPrice` null) or yield → `partial`. Adds `visibility_scope` |
| 08c | Hub cost uses `effectiveMenuPrice` until 08d's MWA exists for the item. **⚠️ Changed by 08c v1.0 (P-1): 08c v1.0 costs at menu cost only (`cost_basis: 'menu'`); MWA is not a sale-cost basis in the pilot** |
| 08d | Adds `must_weigh_on_receipt`, `track_piece_count`, `shelf_life_days` (if still wanted), `default_purchase_unit` (with its `resolveUnit` rule) to `stock_items`; MWA = "today's cost" (I12); hub permissions (01b bump); the `inventory` stream (foundation bump) |

### 4.4 Story → slice map (08-g0 §2 PILOT)

08a: units, item master (kind, code, cost category, A-item), PriceObserved (manual, market_rate), yield profiles. 08b: recipes, cost engine, plate cost, `require_recipe_for_menu`. 08c: `SaleCompleted` cost snapshot (as `OrderCosted`), void / comp food outcome, theoretical food cost report. 08d: receiving fields, locations (implicit), A-item daily sheet. Deal cost range and suggested price: POST (R39).

### 4.5 Changes to other specs (R26)

Applied when 08a is approved, each target bumped with a changelog and "⚠️ Changed by 08a v1.0 (row X)" markers.

| Row | Target → version, section | Change | Why |
|---|---|---|---|
| C-1 | 01c → **v1.2** §3.1 V3 | `stock_items` gains `kind` (prepared / ingredient / packet), `code`, `cost_category`, `is_a_item` (08a I1, I2); "(the inventory module adds `kind`)" fulfilled | I1, I2 |
| C-2 | 01c §3.3 | New rows from 08a §3.3 (kind, code, packet unit, carries-over vs kind, kind change, wrong kind) | I2, I9 |
| C-3 | 01c §6.4, §6.5 | The **sent** half of the I9 draw rule: on any item POST / PATCH that sends `stock_draws`, in C4's reference step after `not_found` and, for a merged-active item, `archived` (⚠️ v0.5 P-1), placed right after the draw's own `assertReference`, so its order against the step's other references (variant group, category, tax class) is the draw's existing order (⚠️ v1.0 Q-2): `422 { field: 'stock_draws.0.stock_item_id', reason: 'wrong_kind' }`, read in the existing `FOR SHARE` reference statement (`shareStockItem` returns `kind`); +0 statements | I9 |
| C-4 | 01c §6.9 | A set (`station_id` not null) needs `kind = prepared`: `422 { field: 'stock_item_id', reason: 'wrong_kind' }`, after the `archived` check; a remove is always allowed | I9 |
| C-5 | 01c §6.6, §6.7, §6.8; 01c test **#35** | As 08a §6.1–§6.3: list gains `kind?` and `branch_id?` query, the new wire fields and `menu_cost`, **5 statements (01c test #35: 4 → 5)**; POST and PATCH take the new fields; PATCH merged rules R4 (kind change in use), R5 (packet unit), R6 (carries-over vs kind), R7 (code read); **bump only when `name`, `stock_unit`, `carries_over` or `archived` changes** (I11) | I2, I9, I11 |
| C-6 | 01c §4.6 rule 4 | The builder lists active stock items counted at this branch **and `kind = 'prepared'`** (I9); no schema or statement-count change | I9 |
| C-7 | 01c §5.4 | `StockItemWire` (in place) and its version input gain `kind`, `code`, `cost_category`, `is_a_item`. Every stored stock item's version string changes once at release: an open owner tab gets one `409 CONFIG_STALE` and reloads (accepted) | I13 |
| C-8 | 01c §8, §9 | Owner-app stock items: kind tabs, new form fields, item page (08a §8.1–§8.5); §9 adds reasons `wrong_kind`, `packet_unit`, `not_convertible` and entity `stock_item_code` (08a §9) | I2, I9 |
| C-9 ⚠️ v0.2 M-1 | 01c §6.5 (next to **R9**) | **R9b** (the **stored** half of the I9 draw rule, ⚠️ v0.3 N-3): on an item PATCH whose merged row is active, has a draw, and does **not** send `stock_draws` (a restore, or an ordinary PATCH over raw-edited data), the stored draw's stock item, read under its existing `FOR SHARE` lock, must be `prepared`, else `422 { field: 'stock_draws.0.stock_item_id', reason: 'wrong_kind' }`, nothing written; after R9 (`archived` first, then `wrong_kind`); +0 statements. A sent draw is C-3's | I9 |
| C-10 ⚠️ v0.2 M-2 | 01c §8 (item form) | The menu item form's draw picker calls `GET /v1/admin/stock-items?kind=prepared` (`ItemForm.tsx` `listStockItems`); the archived fallback read for a stored draw keeps `kind=prepared`; a stored draw onto a non-prepared item (impossible after C-9, possible only on raw-edited data) shows its name with the `wrong_kind` text | I9 |
| A-1 | 01a → **v2.8** §5.2 (`config_audit`) | Entity CHECK widens with `stock_item_unit`, `item_price`, `yield_profile` (in `0018_inventory_config.sql`, as 0014 did); actions unchanged | I4, I6, I8 |
| A-2 ⚠️ v0.2 M-7 (d), v0.3 N-6 | 01a §3.1 **S8**, **S26**, §6 common write script | Named exception: 08a's inventory-only writes (I11) end without `bumpConfigVersion`. Their tenant-wide `403` comes from `assertTenantWide` as the first statement inside the transaction (after the idempotency key, on a POST; ⚠️ v0.5 P-5), as 01c's writes already do (S8's check without the bump's locking read); S26's "before `bumpConfigVersion`" no-op rule reads "before the write" for them. Until 08b | I10, I11 |
| R-1 | README | **R39** (08 in Milestone A, slicing, fallback, C1–C12 rulings); module map row **08a**; Milestone A modules + "08a–08d". Markers already carry "⚠️ Changed by 08a v0.1, R39" (R39 is in force as an owner ruling); aligned to "08a v1.0" at approval (⚠️ v0.2 m-16) | owner 2026-11-23 |
| — | 01b | **No change in 08a.** One owner covers every branch (B8); 08a has only owner-app routes (00 / 01a guards). Hub permissions come with 08d's 01b bump | I10 |
| — | 03a / `@pos/engine`, 02b, hub | **No change.** The engine's stock input is the snapshot `stock_items[]`, which can only hold `prepared` items (C-3, C-4, C-6, C-9). Tests #25, #26 pin it | I9 |
| — | Foundation | **No change in 08a.** The `inventory` stream type (owner ruling C3, bump approved) is written in 08d's spec | — |

---

## §5. Data model and migrations

### 5.1 Cloud — `0018_inventory_config.sql` (expand; one transaction)

```sql
-- 08a §5.1: inventory config. Expand only; no config_version bump (no snapshot content changes, I11).
ALTER TABLE stock_items
  ADD COLUMN kind TEXT NOT NULL DEFAULT 'prepared' CHECK (kind IN ('prepared','ingredient','packet')),
  ADD COLUMN code TEXT CHECK (code ~ '^[A-Z0-9-]{1,16}$'),
  ADD COLUMN cost_category TEXT NOT NULL DEFAULT 'food'
    CHECK (cost_category IN ('food','packaging','cleaning','beverage')),
  ADD COLUMN is_a_item BOOLEAN NOT NULL DEFAULT false,
  ADD CONSTRAINT stock_items_packet_unit CHECK (kind <> 'packet' OR stock_unit = 'g'),
  ADD CONSTRAINT stock_items_carries_over_kind CHECK (NOT carries_over OR kind = 'prepared');
CREATE UNIQUE INDEX stock_items_active_code ON stock_items (tenant_id, code)
  WHERE archived_at IS NULL AND code IS NOT NULL;                -- §3.3 code read before the write; backstop

CREATE TABLE stock_item_units (                                  -- I4: append-only
  tenant_id TEXT NOT NULL, unit_row_id TEXT NOT NULL,            -- ULID
  stock_item_id TEXT NOT NULL, unit_name TEXT NOT NULL CHECK (unit_name ~ '^[a-z0-9 ._-]{1,20}$'),
  base_unit TEXT NOT NULL CHECK (base_unit IN ('piece','g','ml')),
  CHECK (unit_name <> base_unit),
  factor_num BIGINT NOT NULL CHECK (factor_num BETWEEN 1 AND 1000000000),
  factor_den INT NOT NULL CHECK (factor_den BETWEEN 1 AND 1000000),
  note TEXT CHECK (length(note) <= 200),
  recorded_by TEXT NOT NULL, created_at BIGINT NOT NULL,
  PRIMARY KEY (tenant_id, unit_row_id),
  FOREIGN KEY (tenant_id, stock_item_id) REFERENCES stock_items,
  FOREIGN KEY (tenant_id, recorded_by) REFERENCES owner_users (tenant_id, user_id));   -- v0.3 N-2
CREATE INDEX stock_item_units_item ON stock_item_units (tenant_id, stock_item_id, unit_name, created_at DESC);
                                                                 -- I5 latest per name; §6.4 history; §6.6 resolve

CREATE TABLE item_prices (                                       -- I6: append-only
  tenant_id TEXT NOT NULL, price_id TEXT NOT NULL,               -- ULID
  stock_item_id TEXT NOT NULL, branch_id TEXT,                   -- null = every branch
  kind TEXT NOT NULL CHECK (kind IN ('manual','market_rate')),
  CHECK (kind = 'market_rate' OR branch_id IS NULL),             -- M-6: no branch manual price
  unit_name TEXT NOT NULL, price_minor BIGINT NOT NULL CHECK (price_minor BETWEEN 1 AND 1000000000),
  stock_qty_num BIGINT NOT NULL CHECK (stock_qty_num >= 1), stock_qty_den BIGINT NOT NULL CHECK (stock_qty_den >= 1),
  stock_unit TEXT NOT NULL CHECK (stock_unit IN ('piece','g','ml')),   -- frozen at write (I6)
  created_at BIGINT NOT NULL,                                    -- the price takes effect here (I6)
  valid_until_at BIGINT,
  CHECK ((kind = 'manual') = (valid_until_at IS NULL)),
  CHECK (valid_until_at IS NULL OR (valid_until_at > created_at AND valid_until_at <= created_at + 2592000000)),  -- v0.4 OQ-3: 1 h … 30 days
  note TEXT CHECK (length(note) <= 200),
  recorded_by TEXT NOT NULL,
  PRIMARY KEY (tenant_id, price_id),
  FOREIGN KEY (tenant_id, stock_item_id) REFERENCES stock_items,
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches,     -- key-share lock on branches at insert (§6 lock order)
  FOREIGN KEY (tenant_id, recorded_by) REFERENCES owner_users (tenant_id, user_id));   -- v0.3 N-2
CREATE INDEX item_prices_item ON item_prices (tenant_id, stock_item_id, created_at DESC);
                                                                 -- §6.1 / §6.4 / §6.6 candidates; §6.4 history page

CREATE TABLE yield_profiles (                                    -- I8: append-only
  tenant_id TEXT NOT NULL, yield_profile_id TEXT NOT NULL,       -- ULID
  stock_item_id TEXT NOT NULL,
  yield_bp INT NOT NULL CHECK (yield_bp BETWEEN 1 AND 50000),
  test_ap_qty BIGINT CHECK (test_ap_qty BETWEEN 1 AND 1000000000),
  test_ep_qty BIGINT CHECK (test_ep_qty BETWEEN 1 AND 1000000000),
  test_unit TEXT CHECK (test_unit IN ('piece','g','ml')),
  CHECK ((test_ap_qty IS NULL) = (test_ep_qty IS NULL) AND (test_ap_qty IS NULL) = (test_unit IS NULL)),
  note TEXT CHECK (length(note) <= 200),
  recorded_by TEXT NOT NULL, created_at BIGINT NOT NULL,
  PRIMARY KEY (tenant_id, yield_profile_id),
  FOREIGN KEY (tenant_id, stock_item_id) REFERENCES stock_items,
  FOREIGN KEY (tenant_id, recorded_by) REFERENCES owner_users (tenant_id, user_id));   -- v0.3 N-2
CREATE INDEX yield_profiles_item ON yield_profiles (tenant_id, stock_item_id, created_at DESC);  -- active + history

-- 01a §5.2 config_audit (08a row A-1): entities widen; actions unchanged.
ALTER TABLE config_audit DROP CONSTRAINT config_audit_entity_check;
ALTER TABLE config_audit ADD CONSTRAINT config_audit_entity_check CHECK (entity IN (
  'floor','table','station','batch_program','tax_class','category','menu_item','item_route','branch_settings',
  'staff','role','responsibility','branch','owner_user',
  'variant_group','stock_item','stock_item_branch','modifier_group','deal','deal_branch',
  'point','zone','billing_settings',
  'stock_item_unit','item_price','yield_profile'));
```

Notes: the entity list is `0014_billing_settings.sql`'s (the last writer; `0015`–`0017` do not touch it) plus three; the build task re-reads the live CHECK from the test DB first (01b D-5). Append-only is enforced by the service (no update / delete statement exists for the three tables) and by test #34; no DB trigger (YAGNI: one writer). `recorded_by` is the owner user id from the verified JWT, with a FK to `owner_users` (⚠️ v0.3 N-2: v0.2 dropped it to avoid a key-share lock, but the same transaction's `config_audit` insert takes that lock through its actor FK (`0002_restaurant_setup.sql:25`), so the drop saved nothing; the FK is kept for integrity). Every existing stock item reads as `prepared`, `food`, not an A-item: no behaviour change for 01c, the engine or any hub (test #27).

### 5.2 Hub

None. No hub migration, no event, no snapshot change.

### 5.3 Wire shapes

- `StockItemWire` (01c, `packages/events/src/admin/menu-variants.ts`, extended in place) + `kind`, `code`, `cost_category`, `is_a_item`. Version input (`apps/cloud/src/modules/menu-variants/versions.ts`) = 01c §5.4 keys + these four (C-7).
- In `packages/events/src/admin/inventory.ts`:
  - `ItemUnitWire { unit_row_id, unit_name, base_unit, factor_num: string, factor_den: number, is_current, note, recorded_by, recorded_by_name, created_at }`; `is_current` = the latest row (`created_at`, then id) **among the rows with its name and `base_unit` = the item's current `stock_unit`** — the I5 step 2 set, so the Units section and `resolveUnit` always agree (⚠️ v0.3 N-1).
  - `ItemPriceWire { price_id, branch_id, kind, unit_name, price_minor: number, stock_qty_num: string, stock_qty_den: string, stock_unit, created_at, valid_until_at, note, recorded_by, recorded_by_name }`.
  - `MenuCostWire { branch_id: string | null /* ⚠️ v1.0.1: branch of the chosen price row; null = the every-branch price won */, price_id, per_stock_unit: { num: string, den: string }, display_per: { unit: 'kg' | 'l' | 'piece', minor: string, below_one_minor: boolean } }` — BigInt-safe decimal strings. `display_per` = the price of 1 kg / 1 L / 1 piece rounded half up to the minor unit; ⚠️ v0.2 m-1: when the exact value is above 0 and rounds to 0, `minor` is `"1"` and `below_one_minor` is true (shown "< Rs 0.01"), so a real price never reads Rs 0. Display only, never stored or reused in a calculation.
  - `YieldProfileWire { yield_profile_id, yield_bp, test_ap_qty: string | null, test_ep_qty: string | null, test_unit, note, recorded_by, recorded_by_name, created_at }`.
  - `recorded_by_name` = the owner user's `display_name`.

---

## §6. Endpoints

Owner routes: JWT, tenant guard, password guard. Check order C4. Creating `POST`s run through `withIdempotency` (S7: the key insert is the first statement inside the transaction; the response store and the prune are the last two). No cloud route emits an event. Shared failure cases not repeated: `400 VALIDATION_FAILED`, `401 JWT_INVALID`, `403 PERMISSION_DENIED { reason: 'tenant_wide_write' }`, `403 PASSWORD_CHANGE_REQUIRED`, `422 IDEMPOTENCY_KEY_MISMATCH`, `503 SERVICE_UNAVAILABLE`. Every route adds its case to `apps/cloud/test/helpers/route-cases.ts` (C7).

**Lock order:** 01c §6 kinds. The three new POSTs lock their stock item `FOR SHARE` (kind 5), so a concurrent stock-item PATCH (`FOR UPDATE`: archive, `stock_unit` or `kind` change) serialises with them, and every rule they check reads the **locked** row. ⚠️ v0.2 m-4: a price insert with a `branch_id` takes the FK's `FOR KEY SHARE` on that `branches` row after kind 5; it waits behind a tenant-wide bump's `FOR UPDATE` on `branches` (S8), with no cycle (both orders are 5 → 10). ⚠️ v0.3 N-2: every insert of these routes, and its `config_audit` row, takes `FOR KEY SHARE` on the actor's `owner_users` row through their FKs, as every 01a / 01c write already does; it conflicts only with a key update or delete of that owner row (none in P1). No bump, so the bump's own kind-10 step is skipped (I11).

#### 6.0 Permission, audit and bump per route

| § | Route | Permission | `config_audit` | Bumps |
|---|---|---|---|---|
| 6.1 | `GET /v1/admin/stock-items` (changed) | owner | — | — |
| 6.2 | `POST /v1/admin/stock-items` (changed) | owner covering every branch | `stock_item` / `create` | every branch (01c §6.7 kept) |
| 6.3 | `PATCH /v1/admin/stock-items/:id` (changed) | same | `stock_item` / `update`, `archive`, `restore` | every branch **only** if `name`, `stock_unit`, `carries_over` or `archived` changed (I11) ⚠️ Changed by 08b v1.0 (P-1): every snapshot-visible change bumps, including `kind`, `code`, `cost_category`, `is_a_item` (they are in `inventory.items[]`) |
| 6.4 | `GET /v1/admin/stock-items/:id/inventory` | owner | — | — |
| 6.5 | `POST /v1/admin/stock-items/:id/units` | owner covering every branch (`assertTenantWide`) | `stock_item_unit` / `create` | none ⚠️ Changed by 08b v1.0 (P-1): bumps every branch |
| 6.6 | `POST /v1/admin/stock-items/:id/prices` | same | `item_price` / `create` (`branch_id` on the audit row = the price's) | none ⚠️ Changed by 08b v1.0 (P-1): bumps that branch only for a branch market rate, else every branch |
| 6.7 | `POST /v1/admin/stock-items/:id/yields` | same | `yield_profile` / `create` | none ⚠️ Changed by 08b v1.0 (P-1): bumps every branch |

### Batch 1 — stock items (changed 01c routes)

#### 6.1 `GET /v1/admin/stock-items` (changed, 01c §6.6)

| | |
|---|---|
| Query | `status?` (01c), `kind?` ∈ `prepared`, `ingredient`, `packet` (absent = all), `branch_id?` (for `menu_cost`; C2 `assertBranchAllowed` before any SQL) |
| Response | 01c's, each item + `kind`, `code`, `cost_category`, `is_a_item`, `menu_cost: MenuCostWire \| null` (I7 for `branch_id`; without it the every-branch set only). Order `lower(name)`, id (C3) |
| Queries | **5 fixed**: 01c's 4 + 1 candidate read for the listed ids (`stock_item_id = ANY`, `created_at ≤ now`, `valid_until_at IS NULL OR valid_until_at > now`, `branch_id IS NULL OR branch_id = $branch`; `item_prices_item`); I7 runs in the service. 01c test #35 changes 4 → 5 (C-5) |
| Errors | `400` (bad `kind`, `status`), `404 BRANCH_NOT_FOUND` |

#### 6.2 `POST /v1/admin/stock-items` (changed, 01c §6.7) (Idempotency-Key)

Body 01c's + `kind?` (default `prepared`), `code?`, `cost_category?`, `is_a_item?`. Script 01c's, plus the §3.3 rules on the body and, when `code` is sent, one code read before the insert. `201 { data: { stock_item } }`. Errors 01c's + `409 CONFIG_NAME_TAKEN { entity: 'stock_item_code' }`, `422 packet_unit`. Queries: 01c's 8 (key, tenant-wide, insert, audit, 2 bump, key response, prune) + 1 code read when `code` is sent.

| Edge | Answer |
|---|---|
| `kind: 'packet'`, `stock_unit: 'piece'` | `422 { field: 'stock_unit', reason: 'packet_unit' }` |
| `carries_over: true`, `kind: 'ingredient'` | `400` |
| `code: 'tp-1'` | stored `TP-1` |
| Code taken by an active item | `409 CONFIG_NAME_TAKEN { entity: 'stock_item_code' }`; taken only by an archived item → `201` |
| Name **and** code taken | `409 { entity: 'stock_item_code' }` (the code read runs before the insert; m-13) |
| Retry with the same key | stored `201` replayed |
| Audit | one `stock_item` / `create`, new fields in `after` |

#### 6.3 `PATCH /v1/admin/stock-items/:stock_item_id` (changed, 01c §6.8)

| | |
|---|---|
| Body | 01c's (`expected_version` + any of `name`, `stock_unit`, `carries_over`, `archived`) + any of `kind`, `code`, `cost_category`, `is_a_item` |
| Script | 01c's (as built): validate → `BEGIN` → `assertTenantWide` (`403`, every path) → lock `FOR UPDATE` (`404 STOCK_ITEM_NOT_FOUND`) → version (`409 CONFIG_STALE`) → payload checks → no-op (`200`, no audit, no bump) → merged rules → write → audit → **bump every branch only if `name`, `stock_unit`, `carries_over` or `archived` changed (I11)** → `COMMIT` (⚠️ v0.3 N-6) |
| Merged-row rules | 01c **R1** (unit rule on drawers), **R2** (archive with active drawer), **R3** (name) kept; **R4** `kind` changes away from `prepared` with a `stock_item_branches` row (any branch) or an active drawer → `409 CONFIG_IN_USE { used_by: { entity: 'stock_item_branch', ids: [branch_id…] } }` (branch rows first) or `{ entity: 'menu_item', ids }`; **R5** packet unit (`422 packet_unit`); **R6** carries-over vs kind (`400`); **R7** code unique among active (one read, only when `code` is sent and differs; `409 stock_item_code`) ⚠️ Changed by 08b v1.0 (P-2): **R4** also refuses a `kind` change of a stock item that owns a non-archived recipe → `409 CONFIG_IN_USE { used_by: { entity: 'recipe', ids } }` (+1 read of `recipes`, only when `kind` changes) |
| Precedence | `400` (R6) → `409` (R2, R4; one drawers read serves R1, R2, R4; one branch-rows read for R4) → `422` (R1, R5) → R7 (`409` code) → R3 (`409` name, index at the write) |
| Queries | 01c's + 1 branch-rows read (only when `kind` changes away from `prepared`) + 1 drawers read for R4 when R1 / R2 do not run (⚠️ v1.0.1 AD-8) + 1 code read (R7, when `code` is sent non-null and differs; also on an archived merged row) − 2 bump statements when no snapshot field changed (I11) |

| Edge | Answer |
|---|---|
| Only `is_a_item` changes | `200`, one audit row, **no bump** (I11, test 9) |
| `name` and `is_a_item` change | `200`, one audit row, bump every branch |
| `kind: 'ingredient'` on PAYE-COOKED counted at Lake City | `409 CONFIG_IN_USE { used_by: { entity: 'stock_item_branch', ids: ['lake-city'] } }` |
| `kind: 'ingredient'` on a prepared item whose only drawer is archived | `200`; restoring that drawer later answers `422 wrong_kind` (C-9) |
| `kind: 'prepared'` on an ingredient | `200` (it may then get a branch row and drawers) |
| `kind: 'packet'` on an ingredient in piece | `422 packet_unit` (send `stock_unit: 'g'` in the same PATCH) |
| ⚠️ v0.2 m-5: `stock_unit` g → piece on raw paye (ingredient, with a `piece` unit and g prices) | `200`; the g rows become "other unit" (I5) and the item has no menu cost until a price in the new unit is set; its `piece` item unit is now the stock unit's own name and is ignored by `resolveUnit` step 2 (base g ≠ piece). Changing back to g restores both (I5, m-6) |
| Stale tab | `409 CONFIG_STALE` (also on a no-op) |

### Batch 2 — inventory detail, units, prices, yields (new)

#### 6.4 `GET /v1/admin/stock-items/:stock_item_id/inventory`

| | |
|---|---|
| Query | `branch_id?` (C2 assert before SQL) for `menu_cost` |
| Response | `200 { data: { can_edit_tenant, stock_item: StockItemWire, builtin_units: [{ unit_name, base, num, den }] (the built-ins whose base = stock_unit), units: ItemUnitWire[] (every row, newest first), prices: ItemPriceWire[] (newest 100 by created_at, id; every branch's), menu_cost: MenuCostWire \| null, yields: YieldProfileWire[] (newest 20), active_yield: YieldProfileWire \| null } }` |
| Queries | **7 fixed** (⚠️ v0.2 M-3): coversEveryBranch, stock item, units, price history (LIMIT 100), **price candidates** (the §6.1 read for this one item, so `menu_cost` never depends on the history LIMIT), yields (LIMIT 20), owner names for `recorded_by` (`= ANY`) |
| Errors | `400` (bad query), `404 STOCK_ITEM_NOT_FOUND` (unknown, foreign), `404 BRANCH_NOT_FOUND` |

#### 6.5 `POST /v1/admin/stock-items/:stock_item_id/units` (Idempotency-Key)

| | |
|---|---|
| Body | `{ unit_name, factor_num, factor_den?: 1, note? }` — "1 `unit_name` = num / den of the item's stock unit". The client turns "1 peti = 12 kg" into `12000 / 1`, "1 piece = 182.5 g" into `1825 / 10`, "1 l = 0.92 kg" into `920 / 1` (the server reduces) |
| Script | validate (name pattern, ranges) → `BEGIN` → key → tenant-wide read (`403`) → lock stock item `FOR SHARE` (`404 STOCK_ITEM_NOT_FOUND`) → active (`422 archived`) → I4 name rules against the **locked** `stock_unit` (`400`) → reduce by gcd → insert (`base_unit` = locked stock unit) → audit → key response → prune → `COMMIT` |
| Response | `201 { data: { unit: ItemUnitWire } }` |
| Queries | **7 fixed** (⚠️ v0.2 m-2): key insert, tenant-wide, lock, insert, audit, key response, prune. ⚠️ Changed by 08b v1.0 (P-1): **9** (+2 bump statements) |

| Edge | Answer |
|---|---|
| `unit_name: 'KG'` on beef (g) | `400` (built-in on the item's own base) |
| `unit_name: 'l'` on ghee (g), 920 / 1 | `201`; `resolveUnit(ghee, 'l')` = 920 g (⚠️ v0.2 M-4) |
| `unit_name: 'kg'` on murgi (piece), 5 / 7 | `201` |
| `unit_name: 'piece'` on Anday (`stock_unit: piece`) | `400` (its own stock unit) |
| `unit_name: 'piece'` on raw paye (g) | `201` |
| Second `peti` row with another factor | `201`; the new row is current, the old stays in history (I4) |
| Two tabs add `peti` at once | both `201`; the later `created_at` (then id) is current |
| Retry with the same key | stored `201` replayed |

#### 6.6 `POST /v1/admin/stock-items/:stock_item_id/prices` (Idempotency-Key)

| | |
|---|---|
| Body | `{ kind: 'manual' \| 'market_rate', branch_id?: string \| null (default null; non-null only with market_rate), valid_for_hours?: int 1 … 720 (market_rate only, default 24; with manual → `400`, ⚠️ v0.4 OQ-3), unit_name, price_minor, note? }` |
| Script | validate (`400` for manual + `branch_id`) → `BEGIN` → key → tenant-wide read (`403`) → lock stock item `FOR SHARE` (`404`) → active (`422 archived`) → when `branch_id` is set: branch read (`422 { field: 'branch_id', reason: 'not_found' }`, C1) → read the item's units for `unit_name` → `resolveUnit` with the locked `stock_unit` (`422 not_convertible`) → insert with the frozen conversion, `stock_unit`, `created_at = now`, `valid_until_at = now + valid_for_hours × 3 600 000` for a market rate (I6) → candidates read (I7 for the price's `branch_id`) → audit → key response → prune → `COMMIT` |
| Response | `201 { data: { price: ItemPriceWire, menu_cost: MenuCostWire \| null } }` |
| Queries | **9 fixed** without `branch_id`, **10** with (key, tenant-wide, lock, [branch read], units read, insert, candidates, audit, key response, prune) ⚠️ Changed by 08b v1.0 (P-1): **11** without `branch_id` (+2, every branch), **11** with (+1, that branch) |

| Edge | Answer |
|---|---|
| Beef `manual`, `kg`, Rs 1,500 (`150000`) | `201`; per stock unit `150000 / 1000` = 150 minor per g; `display_per { unit: 'kg', minor: '150000' }` |
| Ghee `manual`, `l` (920 g), Rs 2,300 | `201`; per g = 230000 / 920 = 250 minor |
| `manual` with `branch_id` | `400` (⚠️ v0.2 M-6) |
| `market_rate` at Lake City, no `valid_for_hours` | `201`; at Lake City it beats every-branch prices for 24 h, then the branch falls back (I7) |
| `market_rate`, `valid_for_hours: 72` | `201`; valid 3 days (⚠️ v0.4 OQ-3) |
| `valid_for_hours: 0`, `721`, or sent with `manual` | `400` |
| `branch_id` unknown or another tenant's | `422 { field: 'branch_id', reason: 'not_found' }` |
| `price_minor: 0` | `400` |
| `unit_name: 'peti'` with no `peti` unit | `422 { field: 'unit_name', reason: 'not_convertible' }` |
| Item archived meanwhile | `422 { field: 'stock_item_id', reason: 'archived' }` |
| `kind: 'quote'` | `400` (POST, §12.4) |

#### 6.7 `POST /v1/admin/stock-items/:stock_item_id/yields` (Idempotency-Key)

| | |
|---|---|
| Body | `{ yield_bp } \| { test_ap_qty, test_ep_qty }`, + `note?` (test quantities in the item's `stock_unit`) |
| Script | validate (one form only; computed `yield_bp` 1 … 50 000, I8) → `BEGIN` → key → tenant-wide read (`403`) → lock stock item `FOR SHARE` (`404`) → active (`422 archived`) → `kind = ingredient` (`422 wrong_kind`) → insert (`test_unit` = locked `stock_unit`) → audit → key response → prune → `COMMIT` |
| Response | `201 { data: { yield: YieldProfileWire } }` |
| Queries | **7 fixed**: key, tenant-wide, lock, insert, audit, key response, prune. ⚠️ Changed by 08b v1.0 (P-1): **9** (+2 bump statements) |

| Edge | Answer |
|---|---|
| Raw beef test: AP 10 000 g, EP 7 120 g | `yield_bp` 7 120 |
| AP 1 000, EP 2 400 (chanay, soaked) | 24 000 |
| AP 1 000, EP 6 000 | `400` (> 50 000) |
| Both forms sent, or neither | `400` |
| On PAYE-COOKED (prepared) or TP-1 (packet) | `422 wrong_kind` |

---

## §7. Cross-cutting (this module only)

| Item | Decision |
|---|---|
| Logging | ⚠️ v1.0.1 (AD-11): no write log line (as 01a / 01c config writes); deferred, §12.4. Notes are never logged (they may name suppliers) |
| Performance | Bounded data (tens of items, a few hundred price rows per item per year); no pagination beyond the LIMITs in §6.4 |
| Rate limits | 01a's owner-route limits; nothing new |
| Risks | (1) Owners confuse "menu cost" with real cost — I12 labels. (2) A wrong unit factor silently skews every later cost — the item page shows each unit as a sentence ("1 peti = 12 kg") with who and when. (3) Version strings change once at release (C-7) — one reload. (4) The owner is the only writer (I10): he enters every mandi rate until 08d's hub screen exists (§12.3 OQ-2) |

---

## §8. Client contract (owner app `apps/client`, entry `owner`)

1. **Stock items list** (`features/owner/stock-items/StockItemList.tsx`): tabs **Prepared · Ingredients · Packets** (the `kind` query); columns name, code, stock unit, A-item badge, **Menu cost** (`display_per`, e.g. "Rs 1,500 / kg"; "< Rs 0.01 / piece" when `below_one_minor`; "No price" in the warning style, never "Rs 0"); the existing `BranchPicker` drives `branch_id`. 01c's branch rows and drawers stay on the Prepared tab.
2. **Item form** (`StockItemForm.tsx`): kind (on create; on edit, a refusal shows R4's text with the branches or items that block it), code, stock unit, cost category, A-item; `carries_over` only on Prepared.
3. **Item page** (new `StockItemInventory.tsx`), three sections:
   - **Units**: built-ins for the stock unit (read-only), the item's current units as sentences, "Add or change a unit" (name + "= N kg / g / L / ml / piece"; the client converts kg / L to g / ml and decimals to num / den, so "1 l = 0.92 kg" sends 920 / 1), history under a disclosure; rows of another base unit greyed with "other unit".
   - **Menu cost** (I12 label and help line): current menu cost for the picked branch; "Set price" sheet with kind **Manual** (every branch) / **Today's market rate** (every branch or one branch; **Valid for**: 1 day (default) / 2 days / 1 week / custom hours up to 30 days, ⚠️ v0.4 OQ-3), unit pick-list (the units `resolveUnit` accepts), amount, note; history list (newest first) with who / when / branch / kind.
   - **Yield** (ingredients only): active yield as a percentage with one decimal (`yield_bp / 100`); "Record a test" (AP and EP in the item's stock unit, entered as kg / g, L / ml or pieces; ⚠️ v0.2 m-15) or "Set yield %"; history.
4. Errors use the existing `errors.*` texts; new reason texts for `wrong_kind`, `packet_unit`, `not_convertible`, `branch_id` `not_found`, and `CONFIG_NAME_TAKEN` with `stock_item_code`. Urdu strings go to the urdu-todo list as in 05.
5. Money and quantities format through the existing client formatters (Rs, kg / L). `display_per` is display only.
6. ⚠️ v0.2 M-2 (C-10): **menu item form** (`features/owner/menu/ItemForm.tsx`): the stock-draw picker calls `listStockItems({ kind: 'prepared' })` and its archived fallback `{ status: 'archived', kind: 'prepared' }`; `api/cloud-admin.ts` `listStockItems` gains the optional `kind`.

---

## §9. Error catalogue additions

No new error codes. New `details` values on existing codes:

| Code | New value | Condition |
|---|---|---|
| `422 CONFIG_REFERENCE_INVALID` | `reason: 'wrong_kind'` | a branch row (C-4), or an item draw by the I9 draw rule (sent: any item; stored: merged-active item; C-3, C-9), onto a non-prepared item; a yield on a non-ingredient (I8) (⚠️ v0.5 P-2) |
| `422 CONFIG_REFERENCE_INVALID` | `reason: 'packet_unit'`, `field: 'stock_unit'` | packet not in g (I2) |
| `422 CONFIG_REFERENCE_INVALID` | `reason: 'not_convertible'`, `field: 'unit_name'` | unit does not resolve (I5) |
| `422 CONFIG_REFERENCE_INVALID` | `field: 'branch_id'`, `reason: 'not_found'` (existing reason, new field) | a price's branch unknown or foreign (C1) |
| `409 CONFIG_NAME_TAKEN` | `entity: 'stock_item_code'` | code clash (§3.3) |
| `409 CONFIG_IN_USE` | `used_by.entity: 'stock_item_branch'` (ids = branch ids) | kind change away from prepared while counted (R4) |

---

## §10. Tests

### 10.1 Pure functions (`packages/domain/src/inventory/*.test.ts`)

| # | Case |
|---|---|
| 1 | `BUILTIN_UNITS`: kg 1000/1 g, pao 250/1 g, maund 40000/1 g, l 1000/1 ml, darjan 12/1 piece; names case-insensitive ⚠️ Changed by 08b v1.0 (P-3): plus `lb` 45359237/100000 g and `oz` 45359237/1600000 g; Rs 1 000 per lb → per g = 1 000 × 100 × 100 000 / 45 359 237 minor (exact) |
| 2 | `resolveUnit`: stock unit → 1/1; item unit before built-in; built-in with matching base; built-in with other base and no item unit → null; `l` item unit on a g item → its factor (M-4); `kg` item unit on a piece item → its factor; latest row wins; a row whose `base_unit` ≠ current stock unit ignored, and counted again after the unit changes back (m-6); no chains |
| 3 | `pricePerStockUnit` with **string** BIGINT inputs converted by `BigInt()` (m-12): Rs 1,500 / kg → 150/1 per g; Rs 3,600 / peti (12 000 g) → 360 000 / 12 000 = 30/1 per g; Rs 400 / darjan → 40 000 / 12 = 10 000/3 per piece (⚠️ v0.3 N-8: v0.1–v0.2 had rupee values); Rs 2,300 / l of ghee (920 g) → 250/1; exact |
| 4 | `effectiveMenuPrice`: branch market rate before every-branch; latest `created_at`, then id; a market rate expired at its `valid_until_at` (24 h default, or the entered validity) falls back to the older manual; a newer manual beats an older unexpired market rate; a branch market rate expires and the branch falls back to the every-branch price; rows in another stock unit ignored; none → null (never 0) |
| 5 | `yieldBpFromTest`: 10 000 / 7 120 → 7 120; 3 / 2 → 6 667; 1 000 / 2 400 → 24 000; out of range throws |
| 6 | gcd reduction: 1825 / 10 → 365 / 2; `display_per`: Rs 3 per peti of 1 000 pieces → `minor '1'`, `below_one_minor: true` (m-1); 1e9 per unit of 1/1e6 g per kg stays exact as a string |

### 10.2 Cloud — stock items (`apps/cloud/test/inventory/stock-items.int.test.ts`)

| # | Case |
|---|---|
| 7 | POST each kind; defaults (`prepared`, `food`, not A-item); packet in piece → `422 packet_unit`; carries_over on ingredient → `400`; 8 statements, 9 with `code` |
| 8 | Code: uppercased; active clash → `409 stock_item_code`; archived-only clash → `201`; name **and** code taken → `409 stock_item_code` (m-13); ⚠️ v0.3 N-7: restoring an item whose code another active item now holds → `409 stock_item_code` (index map), nothing written |
| 9 | PATCH only `is_a_item` → `200`, one audit row, every branch's `config_version` unchanged; statement count = the bump path's − 2 (I11, N-6) ⚠️ Changed by 08b v1.0 (P-1): now **bumps every branch** (the field is in `inventory.items[]`); count = the bump path's |
| 10 | PATCH `name` + `is_a_item` → bump every branch |
| 11 | PATCH `kind` away from prepared with a branch row → `409 { entity: 'stock_item_branch', ids }`; with only an active drawer → `409 { entity: 'menu_item', ids }`; with an archived drawer only → `200` |
| 12 | PATCH stale → `409 CONFIG_STALE`; version-only body → `400` (C9); the version string covers every new field |
| 13 | GET list: `kind` filter; bad `kind` → `400`; foreign `branch_id` → `404` before SQL; `menu_cost` per I7; 5 statements |
| 14 | Rule precedence: PATCH with `carries_over: true` on an ingredient **and** a kind change in use → `400` first |

### 10.3 Cloud — 01c routes changed and races (`apps/cloud/test/menu-variants/*` additions, `apps/cloud/test/inventory/races.int.test.ts`)

| # | Case |
|---|---|
| 15 | Item POST / PATCH with a sent draw onto an ingredient → `422 { field: 'stock_draws.0.stock_item_id', reason: 'wrong_kind' }`; statement counts unchanged (C-3). ⚠️ v0.5 P-3: (a) an **archived** item's PATCH sending a draw onto an ingredient → `422 wrong_kind`; onto an archived ingredient → `422 wrong_kind` (no `archived` check on an archived item); (b) an **active** item whose stored draw points at an ingredient (raw SQL setup, as test 24) → PATCH `name` only → `422 wrong_kind`, nothing written (R9b) |
| 16 | Stock-item branch PUT set on a packet → `422 { field: 'stock_item_id', reason: 'wrong_kind' }`; remove on any kind → `200` (C-4) |
| 17 | Kind change and a branch PUT race (two transactions): one wins, the other `409 CONFIG_IN_USE` or `422 wrong_kind`; never a branch row on a non-prepared item |
| 18 | Kind change and an item draw write race: same guarantee (draw takes the stock item `FOR SHARE`; `kind` read in that statement) |
| 19 | ⚠️ v0.2 M-1: archived "Paye Half" draws from PAYE-COOKED (no branch row) → PATCH PAYE-COOKED `kind: 'ingredient'` `200` → restore "Paye Half" → `422 { field: 'stock_draws.0.stock_item_id', reason: 'wrong_kind' }`, nothing written; archived stock item + ingredient → `archived` reported first (R9 before R9b) |
| 19b | ⚠️ v0.3 N-4, v0.5 P-4: restore of the archived drawer vs `kind: 'ingredient'` PATCH on its stock item, as two transactions. **Order A:** the stock-item PATCH holds at `afterStockItemLock`; the restore runs, waits on the stock item's `FOR SHARE`, then reads `kind = ingredient` → `422 wrong_kind`. **Order B:** the restore holds at `patchMenuItem`'s existing `beforeBump` (after all rules, `FOR SHARE` held); the PATCH waits, then its drawers read sees an active drawer → `409 CONFIG_IN_USE { used_by: { entity: 'menu_item' } }`. Never an active item drawing from an ingredient; a build that reads `kind` outside the `FOR SHARE` statement fails order A |
| 20 | ⚠️ v0.2 M-8: price POST vs `stock_unit` PATCH (⚠️ v0.3 N-5: test-only hook `afterStockItemLock`, called by the PATCH and by the three POSTs right after their stock-item lock, holds either side open; `beforeBump` does not run on a no-bump PATCH), both orders: either the price lands in the old unit and the PATCH then commits (the price is "other unit"), or the PATCH commits first and the POST answers `422 not_convertible` / stores in the new unit; never a price whose frozen `stock_unit` differs from the item's `stock_unit` at the POST's lock |
| 21 | ⚠️ v0.2 M-8: yield POST vs `kind` PATCH to `packet` (a no-bump PATCH; hook `afterStockItemLock`, both orders): one wins; a yield row never exists on an item that was a packet when the yield was inserted (`422 wrong_kind` when the PATCH wins) |
| 22 | ⚠️ v0.2 M-8: unit POST vs archive PATCH (hook `afterStockItemLock`, both orders): one wins; no unit row inserted after the archive committed (`422 archived` when the PATCH wins) |
| 23 | 01c suite passes unchanged **except #35** (4 → 5 statements, C-5) and, ⚠️ v1.0.1 (AD-5), the wire-shape expected values of #28 plus the `versions.test.ts` and client `ItemSections.test.tsx` fixtures (C-7); no logic or assertion change |

### 10.4 Snapshot and engine invariant

| # | Case |
|---|---|
| 24 | Builder: a raw-SQL row in `stock_item_branches` pointing at an ingredient (constraint bypass in the test) is **not** in the snapshot's `stock_items[]` (I9 defence) |
| 25 | Snapshot of a tenant with prepared, ingredient and packet items, where only prepared items are counted, equals the pre-08a snapshot byte for byte (no new keys, same hash) ⚠️ Changed by 08b v1.0 (P-1): inverted — top-level keys gain `inventory`; builder count 23 → **28**; ingredient / packet items change `inventory.items[]` and bump (`inventory-filter.int.test.ts`) |
| 26 | No engine / hub / 02b test changes: the gate's hub and engine projects pass without edits (⚠️ v1.0.1 AD-12: the git comparison skips in CI's shallow checkout and runs locally) |
| 27 | Migration on a 01c-era database: every stock item `prepared`, `food`, not A-item; no `config_version` change |

### 10.5 Cloud — units, prices, yields (`apps/cloud/test/inventory/*.int.test.ts`)

| # | Case |
|---|---|
| 28 | Unit POST: `kg` on a g item `400`; own stock unit `400`; `piece` on a g item `201`; `l` on ghee (g) `201`; `kg` on a piece item `201`; reduce 1825/10 → 365/2; archived item `422`; foreign item `404`; replay; 7 statements ⚠️ Changed by 08b v1.0 (P-1): statements **9** |
| 29 | Unit POST then PATCH `stock_unit` → old row `is_current: false`, in history; ⚠️ v0.3 N-1: ghee `peti` row A (base g, 12 kg) → `stock_unit` piece → `peti` row B (base piece) → `stock_unit` g: row A `is_current: true`, row B false, and `resolveUnit(ghee, 'peti')` = 12 000 g |
| 30 | ⚠️ v0.2 M-3: detail GET with 101 expired market rates and 1 older manual → `menu_cost` = the manual; history shows 100 rows; 7 statements |
| 31 | Price POST: manual + `branch_id` `400`; `branch_id` unknown / foreign `422 { field: 'branch_id', reason: 'not_found' }`; market rate at a branch `201`; 9 / 10 statements ⚠️ Changed by 08b v1.0 (P-1): statements **11 / 11** |
| 32 | Price frozen conversion: `peti` = 12 kg, Rs 3,600 / peti, then `peti` = 10 kg → the stored price keeps 12 000 / 1; `menu_cost` unchanged |
| 33 | Market rate without `valid_for_hours` → `valid_until_at = created_at + 86 400 000`; with 72 → `+ 259 200 000`; `0`, `721`, or with `manual` → `400`; manual `valid_until_at` null (DB CHECKs, ⚠️ v0.4 OQ-3); `kind: 'quote'` `400`; `price_minor: 0` `400` |
| 34 | Append-only: no route updates or deletes a unit, price or yield row (route inventory + a grep test on the module for `UPDATE` / `DELETE` against the three tables, as 05's) |
| 35 | Yield POST: both forms `400`; neither `400`; on prepared / packet `422 wrong_kind`; AP / EP stored with `test_unit`; 6 000 % `400`; 7 statements ⚠️ Changed by 08b v1.0 (P-1): statements **9** |
| 36 | Audit: one row per POST with entity / action; the price audit row carries the price's `branch_id`. Cross-tenant sweep (C7) for routes 6.4–6.7 |

### 10.6 Client

| # | Case |
|---|---|
| 37 | ⚠️ v0.2 M-2: menu `ItemForm` draw picker lists prepared stock items only (`ItemForm.test.tsx`) |
| 38 | Stock items: tabs by kind; Menu cost "Rs 1,500 / kg"; "< Rs 0.01 / piece"; no price → "No price" (never "Rs 0") |
| 39 | Unit sentence input: "1 peti = 12 kg" → 12000/1; "1 piece = 182.5 g" → 1825/10; "1 l = 0.92 kg" → 920/1 |
| 40 | Price sheet: Manual has no branch or validity choice; Today's market rate offers every branch or one branch and a **Valid for** choice (default 1 day) that sends `valid_for_hours` |
| 41 | Labels: the section is "Menu cost"; "Today's cost" appears only in the help line (I12); Yield section hidden for prepared and packet items |

### 10.7 Acceptance

| Source | Check | Test |
|---|---|---|
| 08-g0 §3.1 seeds, item-specific paye g / piece | built-ins + item unit | 1, 2, 28 |
| §3.1 "on-hand never recomputed" | frozen conversion | 32 |
| §3.2 item master fields (08a part) | kind + I2 | 7, 8 |
| §3.4 price history, user + note | append-only + audit | 33, 34, 36 |
| §3.5 step 2 resolution | I7 | 4, 13, 30 |
| §3.6 yield | I8 | 5, 35 |
| D9 missing price never 0 | null menu cost; `below_one_minor` | 4, 6, 38 |
| Owner C3: engine never sees inventory | I9 | 15–19, 19b, 24–26 |
| §7 drill 1 (data entry part) | AP / EP test + piece unit | 28, 35 |

---

## §11. Build order

1. `0018_inventory_config.sql` + schema test (live CHECK names first, 01b D-5) — §5.1 — test 27.
2. `@pos/domain/src/inventory/{conversions,prices,yield}.ts` + index exports — §3.1 I3–I8, §4.2 — tests 1–6.
3. Wires: `StockItemWire` in place + version input (`menu-variants/versions.ts`); `admin/inventory.ts` — §5.3, C-7 — test 12.
4. Stock-item POST / PATCH / list in `apps/cloud/src/modules/menu-variants/` (I11 no-bump path, R4–R7; ⚠️ v0.5 P-5) — §6.1–§6.3 — tests 7–14, 23.
5. 01c guards: sent draw (C-3), branch PUT (C-4), stored-draw R9b (C-9) in `apps/cloud/src/modules/{restaurant,menu-variants}/`; test hook `afterStockItemLock` — tests 15–19, 19b.
6. Builder filter `kind = 'prepared'` — C-6 — tests 24–26.
7. New module `apps/cloud/src/modules/inventory/`: §6.4 detail — test 30.
8. §6.5 units, §6.7 yields — tests 21, 22, 28, 29, 35 (⚠️ v0.3 N-5: test 21 moved here).
9. §6.6 prices — tests 20, 31–33.
10. Audit, append-only and route cases — tests 34, 36.
11. Owner app: list tabs and Menu cost, form fields, item page, `ItemForm` picker — §8 — tests 37–41.

Then the §4.5 bumps (01c v1.2, 01a v2.8, README markers) at approval. 11 tasks, 7 routes (4 new): inside the size budget.

---

## §12. Definition of Done, checklist, open questions, deferred

### 12.1 Definition of Done
- Tests 1–41 and 19b green in the gate; no hub, engine or 02b test edited; the 01c suite passes with only #35 changed (4 → 5) and the AD-5 wire-shape lines (⚠️ v1.0.1).
- A 01c-era database migrates with no behaviour change (test 27) and no `config_version` bump.
- Owner app shows Menu cost with the I12 label everywhere; a real price never reads Rs 0 and "No price" never reads as zero.
- 01c v1.2, 01a v2.8 and README carry the §4.5 rows with markers.

### 12.2 Endpoint checklist

| § | Route | Status codes |
|---|---|---|
| 6.1 | GET stock-items | 200, 400, 401, 403, 404 (branch) |
| 6.2 | POST stock-items | 201, 400, 401, 403, 409, 422 |
| 6.3 | PATCH stock-items/:id | 200, 400, 401, 403, 404, 409, 422 |
| 6.4 | GET stock-items/:id/inventory | 200, 400, 401, 403, 404 |
| 6.5 | POST …/units | 201, 400, 401, 403, 404, 422 |
| 6.6 | POST …/prices | 201, 400, 401, 403, 404, 422 |
| 6.7 | POST …/yields | 201, 400, 401, 403, 404, 422 |

### 12.3 Open questions

| # | Question | Default if not answered |
|---|---|---|
| OQ-1 | Spec files: one file or one per slice | **Answered (owner, 2026-11-23): one file**; 08b–08d are added here as later versions |
| OQ-2 | Who enters market rates at Lake City until 08d's hub screen? | **Answered: the owner**, from the owner app (I10). ⚠️ Changed by 08d v1.0 (P-1): the owner keeps entering market rates in the owner app after 08d too — the hub screen records receipts, not market rates |
| OQ-3 | Market rate validity | **Answered: entered by the owner with the rate** (`valid_for_hours`, default 24, ≤ 30 days; I6) |
| OQ-4 | `price_minor` 0 | **Answered: refused** (D9) |

### 12.4 Deferred until needed

| Item | Why not now |
|---|---|
| Branch-specific **manual** prices (with an "inherit" row to undo them) | One pilot branch; a branch manual price could never be removed in an append-only list (run 1 M-6) |
| A second, branch-scoped owner user who enters branch prices | 01b B8 / M8 defer multi-owner |
| `must_weigh_on_receipt`, `track_piece_count`, `shelf_life_days`, `default_purchase_unit` | 08d, with their first reader (run 1 cut 3) |
| `quote` prices, `supplier_id` on prices and yields, supplier-scoped yield resolution, a yield `source` column | POST (08-g0 §5) |
| Price-jump owner alert (X %) | POST (08-g0 §3.4) |
| Backdated prices / restatement | POST (`SaleCostRestated`, 08-g0 §5) |
| Tenant-defined global units (e.g. a tenant-wide `bori`) | Every pack unit seen so far differs by item; item units cover them |
| Retiring an item unit | A corrected factor supersedes; no pilot case needs removal |
| `purchased_prepared` kind | No pilot item |
| `visibility_scope` | 08b (recipes) |
| Bulk "today's mandi rates" entry for several items | Five A-items; per-item entry first, measure |
| ⚠️ v1.0.1 (AD-11) Write log line `{ route, tenant_id, stock_item_id, outcome }` | No config write logs one today; add with a shared logger for all owner writes |

---

# Part B — 08b Recipes + cost engine (v1.0)

**v1.0 — APPROVED (owner 2026-11-24 00:18 PKT, "8b approve").** Folded from `08b_Recipes_Cost_Part_v0.4.md` (kept as history with v0.1–v0.3) plus the final-check MINORs f-1 – f-4 and NITs n-1 – n-3 (`docs/reviews/08b_v0.4_final_check.md`, markers "⚠️ v1.0 (id)"). OQ-7 unanswered → its default stands (the builder logs `inventory_key_invalid` and still sends the key). Reviews: hostile run 1 (`08b_v0.1_hostile_run1.md`), run 2 (`08b_v0.2_hostile_run2.md`), targeted check (`08b_v0.3_targeted_check.md`), final check (`08b_v0.4_final_check.md`). **Inside Part B, "§n" means Part B's section; Part A (08a) is cited as "08a §n".** The §4.5 rows are applied with this version (Part A markers "⚠️ Changed by 08b v1.0 (P-n)"; other specs bumped, README).

**Part B draft history (v0.1 – v0.4):**

**v0.4 — DRAFT (2026-11-24), fixes the targeted check (run 3)** (`docs/reviews/08b_v0.3_targeted_check.md`: 0 BLOCKER, 4 MAJOR, 8 MINOR; run-2 rows left ✗ there: N-1, N-4, N-6, n-1, n-2). No owner ruling needed. Next: **a second targeted check on T-1 … T-4 and t-1 … t-8 only**, as the check asked. Markers "⚠️ v0.4 (id)". Still the 08b part of module 08 (module OQ-1: folded into `08_Inventory_Costing_Spec` at approval).

**Changes in v0.4, one line per id:**
- **T-1** the dead end is gone: an **archived** recipe accepts a draft save, and **publishing that draft runs every B6 check on the current owner and lines and, when they pass, publishes the version and un-archives the recipe in the same transaction** (one `recipe` / `restore` audit row in the same insert; +1 statement). A draft save derives `basis`, `measure_unit` and `batch_stock_unit` from the **locked owner row** (B3), so after a legal owner edit (karahi piece → g) the owner writes a new `per_measure` draft and publishes it. Restore of the **old** version stays refused when its checks fail; its `422` names the way forward ("save a new draft and publish"). Lock order unchanged (kind 0 first on publish). Counts: draft 17 / 16 (owner row read under lock), publish 17 / 16 / 16 / 15 + 1 on an archived recipe. Test 18b (karahi piece → g → new `per_measure` recipe publishes, recipe active again).
- **T-2** a `per_measure` version **freezes `measure_unit ∈ g, ml`** (the owner's `sale_unit` at draft save; CHECK `(basis = 'per_measure') = (measure_unit IS NOT NULL)`). Publish and restore refuse `measure_unit ≠` the owner's current `sale_unit` (`422 basis_mismatch`); the snapshot's `recipes[]` carries it; the engine treats a `per_measure` recipe on a line of another sale unit, or a `per_unit` recipe on a g / ml line (and the reverse), as unknown (`partial`) — the backstop for superseded versions. **No new 01c rule**: C-14 already refuses any `sale_unit` change (g ↔ ml included) while the owner has a non-archived recipe, and the archived path is now covered by these checks and the backstop (smallest change). B17 wording: "any `sale_unit` change". Tests 2, 18, 18b.
- **T-3** §4.3 08d row and §4.2 "Used by" state the rule both slices use: **"not configured" = the `inventory` key is absent, or `buildCostInputs` returns no items — never a whole-key `InventorySnapshotSchema.safeParse`; that schema is for the builder and tests.** 08d's own text is aligned by its author (08d S2 / §3.3 row "fails `InventorySnapshotSchema`", m-2, R-b (2)).
- **T-4** §4.3 08d row carries 08d **v0.3** R-b (3) verbatim; the `stockItemUnitCost` sentence is replaced (08d takes an A-item's menu cost from 08a `pricePerStockUnit(effectiveMenuPrice(…))`, 08d M-7); `stockItemUnitCost` stays exported for the owner app's line costs only. §4.3 08c row carries 08d v0.3 R-c's signature verbatim (input `count_seq_by_item`, output `sold_after_count`, `revenue_minor`).
- **t-1** `buildCostInputs` replaces each snapshot price row's `created_at` with its **rank** per item (0, 1, 2 … by `created_at`, then `price_id`): every rank is below any hub clock (all rows in effect) and 08a I7's order is kept exactly. No builder change. Test 27.
- **t-2** §6.3 conflict path = **7** (key, tenant-wide, owner, insert 0 rows, existing-id read, stored `409`, prune). Test 13.
- **t-3** `SaleLineShape` gains `deal_qty?: bigint`: on a g / ml deal-part line, a plain option's multiplier = `deal_qty` (01c B2 / `menu-lines.ts`), not 1. Test 6.
- **t-4** §6.4 script names the owner read: "owner row (`FOR SHARE`, kind 1 / 4) for a menu-item / option owner; the owner (if a stock item) + line stock items `FOR SHARE` (kind 5, one `= ANY`)", as §6.5.
- **t-5** `buildCostInputs` uses a separate **lenient element set** `InventoryElementsLenient` (same objects, enum-like fields `z.string()`); the typed `InventorySnapshotSchema` stays for the builder and tests. Test 10.
- **t-6** `plateCost` and `dealCost` return `known: boolean` (at least one line known); `CostWire.minor = null` when `!known` ("No cost yet · partial"). Tests 2, 6, 29.
- **t-7** (a) §4.3 08c row: "Σ `explodeUsage` over the lines 08c's rules count (sale, comp, and the void dispositions of 08c / 08d R-c)". (b) The snapshot's `recipes[]` now carries the versions of **archived** recipes too (published + ≤ 3 superseded, `recipe_archived: true`), so a line sold before an archive still explodes at that night's close; `publishedByOwner` skips archived recipes (no new sale gets a cost from them). Test 23.
- **t-8** P-3: existing item units named `lb` / `oz` keep resolving (08a I5 step 2: item unit before built-in), no migration; test #1 in numbers.


**v0.3 — DRAFT (2026-11-23), fixes hostile review run 2** (`docs/reviews/08b_v0.2_hostile_run2.md`: 0 BLOCKER, 7 MAJOR, 12 MINOR; the partly-✗ run-1 rows M-4, M-5, M-8, M-9, M-12, m-13, m-18, m-19) **and applies the owner rulings of 2026-11-23 23:15–23:45 PKT**. Rebased onto current `main` + 08a v1.0.1 (PR #476); cites Foundation v1.16, 00 v1.12.4, 01d v1.3.6, 05a v1.0.5, 08a v1.0.1. Next: **targeted check (run 3) on the changed rows only**, as run 2 asked. Markers "⚠️ v0.3 (id)". Still the **08b part of module 08**, folded into `08_Inventory_Costing_Spec` at approval (**module OQ-1**: one file for 08a–08d; ⚠️ v0.3 n-9 — not this file's §12.3 OQ-1).

**Owner rulings recorded (2026-11-23 23:15–23:45 PKT):**
- **OQ-4 → the misc allowance applies once, at the top recipe of the sale line only**, never compounded through sub-recipes or produced items (B5; was the v0.2 default).
- **OQ-5 → the snapshot keeps 3 superseded versions per recipe; a line costed with an older one explodes `partial`** (B11, B15 e; accepted).
- **Generality ("is 08 Arif-only?"):** (a) a **per-volume basis**: the weight basis is generalised into **`per_measure`** (base quantity in the owner's sale unit, g **or** ml; default 1 000 = per kg / per litre), so lassi or juice sold by volume costs like karahi sold by weight (B3); (b) **imperial built-in units** `lb` = 45 359 237 / 100 000 g and `oz` = 45 359 237 / 1 600 000 g join 08a's `BUILTIN_UNITS` (row P-3); no gallon.
- **Cooked items are counted in their own stock unit:** PAYE-COOKED in pieces, biryani / pulao in plates (`stock_unit = 'piece'`, one piece = one plate, `batch_yield_qty` = plates per deg); `explodeStockItem` takes that quantity unchanged (B11, test 11).

**Changes in v0.3, one line per id:**
- **N-1** restore runs **every** publish-time check, not only the graph: basis vs the owner's current `sale_unit` / kind, plain option, `prepared` owner, lines active, frozen line units = current, frozen batch unit = the owner's current (`422 { field: 'archived', reason }`) (§6.6, B6); `recipe_versions.batch_stock_unit` frozen with `batch_yield_qty`, and `stock_unit` added to the snapshot's `lines[]` and `recipes[]` (§5.1, §5.3); the engine treats a frozen unit ≠ the item's current `stock_unit` as unknown (`partial`) — the backstop for superseded versions (B9, B11); a **prepared owner's** `stock_unit` change is refused while it owns a non-archived recipe (B17, row C-11); tests 18, 22.
- **N-2** every `PATCH` with `archived: false` takes the publish lock (kind 0) **first**, before the recipe lock, whatever the row turns out to be; counts restore 10 (9 for a stock-item owner) / 5 / no-op 3 (§6.6); race tests 37, 38.
- **N-3** the builder has its **own time-free** `selectSnapshotPrices(db, branchId)` (the dominance window query); 08a's `selectPriceCandidates` (`inventory/repository.ts`, the as-built one of 08a AD-7's two copies) stays for the §6 cost context only (§4.1, §5.3, §11 step 3; m-13 corrected).
- **N-4** "strict" defined (B15 c): `InventorySnapshotSchema` objects are **not** `.strict()` (unknown fields stripped); the builder `safeParse`s its output, and a failure logs `inventory_key_invalid` (branch id, issue paths) and **sends the key as built** — the sync never `500`s for it; `buildCostInputs` parses **element by element** (a bad row is dropped and counted in `dropped`), enum-like fields as strings, an unknown value → that line / recipe unknown (`partial`), never "no costs at all"; test 27b.
- **N-5** `kind: 'deal'` dropped from `SaleLineShape`: 08c costs and explodes **each part line** (quantity = part qty × deal qty, 01c §3.4.2, already applied) and sums with the pure `dealCost(partResults)` (B10's deal status rule); test 6 reworded.
- **N-6** `stockItemUnitCost(inputs, stockItemId, branchId, nowMs)` exported (B9 (a)–(c); for ingredient / packet it equals 08a `pricePerStockUnit(effectiveMenuPrice(…))` on the snapshot inputs, so 08d may call either for an A-item); 08d's R-b (3) sentence copied verbatim into §4.3; `explodeStockItem` on a prepared item with no published recipe → `{ usage: empty, status: 'partial' }`; `qty` is a `bigint` (`1n`); `buildCostInputs` ignores unknown item fields.
- **N-7** §4.5 completed: P-1 names 08a test #25 (`inventory-filter.int.test.ts`: top-level keys gain `inventory`, builder 23 → 28, "ingredient / packet items now change `inventory.items[]` and bump", hash test inverted) and 08a tests 28 / 31 / 35 → 9 / 11 / 11 / 9 statements; **C-16** 01c §6 lock table gains kinds 0 and 0.5; A-4's gzip lines corrected (`:84`, `:149` directory ≤ 35 → 40; `:166` config-only ≤ 28 → 33); 01a S8 lists no lock kinds (no row).
- **n-1** snapshot `prices[]` carries `unit_name` and `stock_unit`; `buildCostInputs` sets every snapshot price row's `created_at` to 0 (in effect on any hub clock); a null `valid_until_at` is +∞ on both sides of the dominance rule. **n-2** recipe create: `INSERT … ON CONFLICT DO NOTHING RETURNING`; 0 rows → read the existing id (conflict path 9). **n-3** §6.1's stock-items read takes `kind = 'prepared' OR archived_at IS NULL` (archived prepared owners named; same statement). **n-4** `main_line_off` compares with the owner's `sale_unit`, read in the owner-names statement; edge row warns on makhan too. **n-5** depth = the longest `prepared` chain anywhere in the graph ≤ 3. **n-6** the B7 cap on a `per_measure` parent = direct AP qty × `q / base_qty`. **n-7** `childQuantity` takes numbers: quantities are converted at the boundary (`Number()` of a bigint ≤ 10^6); `CloudCostRows` defined (§4.2). **n-8** 08c / 08d memoise `CostInputs` per applied `snapshot_hash` (§4.3). **n-9** header names "module OQ-1". **n-10** `setting: 'warn'` dropped from §6.1's wire (the client hard-codes `warn`). **n-11** accepted and stated: a superseded version naming a since-archived stock item explodes that line `partial` (B15 e). **n-12** restore race tests 37, 38.

**v0.2 — DRAFT (2026-11-23), fixes hostile review run 1** (`docs/reviews/08b_v0.1_hostile_run1.md`: 1 BLOCKER, 14 MAJOR, 20 MINOR; resolution table at the end of that file) **and applies the owner rulings of 2026-11-23 22:13 PKT ("sab recs")**. Next: hostile review **run 2 (full)**, as the review asked. Markers "⚠️ v0.2 (id)". This is the **08b part of module 08**, a separate file only so 08b and 08d can be drafted in parallel; **at approval it is folded into `08_Inventory_Costing_Spec` as that file's next version (owner OQ-1: one file for 08a–08d)**, and its §4.5 rows are applied then.

**Owner rulings recorded (2026-11-23 22:13 PKT):**
- **R7 pilot cuts:** no `ck_only` / packet recipes and no `visibility_scope` (packets are costed at menu price at a branch; D10's secret BOM is POST, when a CK hub exists); no `is_garnish`, no `scale_with_parent`, no `served` `kg_basis`, no ±20 % refusal (a warning only), no `parents_missing_removals`, no settings table (`require_recipe_for_menu` is the constant `warn` in the pilot).
- **Cross-slice contract (same text in 08d):** **08c owns `theoreticalUsage`**, with full explosion and no `stopAt`. **08b exposes** `explodeStockItem` (stock-item explosion for 08d's cooked counts) and a per-line-version `explodeUsage` (B11, §4.2). `cookedFormsOf` / `stopAt` are removed.
- **Merge order:** 08b first, then 08d. 08b takes cloud migration `0019` and the next free versions of the specs it bumps (§4.5, numbers fixed at approval).

**Changes in v0.2, one line per id:**
- **B-1** one tenant-wide publish lock `pg_advisory_xact_lock(8020, hashtext(tenant_id))` = lock kind **0**, taken before the graph read by publish and restore (B6, §6 lock order); the engine never throws: a cycle or depth > 3 marks the branch `partial` (B9, B11); test 16 rewritten (`afterPublishLock`).
- **M-1** `0019_recipes.sql` ends with `UPDATE branches SET config_version = config_version + 1` (01a MD-3 / AD-9 pattern); row A-6; test 33.
- **M-2** the snapshot carries price rows chosen by a **time-free dominance rule** (B15 a): the body is a function of the stored rows only, so one `config_version` always builds one body and hash; the hub applies expiry on its clock; test 27 crosses an expiry.
- **M-3** the publish / restore graph check reads the **whole** published, non-archived graph of the tenant (one statement) and checks acyclicity and the longest nesting ≤ 3 over the whole graph after the change (B6); restore runs it under the B-1 lock (§6.6); tests 16, 18.
- **M-4** three owner-edit guards (01c §6.5 `sale_unit`, 01c §6.12 plain → linked, 08a R4 `kind` of a stock item owning a recipe → `409 CONFIG_IN_USE { used_by: { entity: 'recipe' } }`) and a builder backstop (only `prepared` stock-item owners in `recipes[]`); rows C-14, C-15, P-2; test 22. (c) "packet leaks a BOM" is gone with R7.
- **M-5** the hub snapshot schema takes `inventory: z.unknown().optional()`; the typed `InventorySnapshotSchema` is exported separately, used strictly by the cloud builder and lazily by 08c (a failed parse = no costs, never a rejected config) (B15 c); test 27.
- **M-6** an empty published recipe is allowed for a `modifier_option` owner (costs 0, `costed`) (B6); test 15.
- **M-7** the `qty_basis` default is derived at draft save from locked data: an `ingredient` line on a `per_unit` / `per_kg` recipe defaults to EP only when the item has an active yield, else AP with the warning `no_yield_defaulted_ap`; an explicit EP with no yield stays `partial` (D7, D9 kept) (B4); test 12.
- **M-8** `plateCost` returns the recipe version id of the item **and of each option**; `explodeUsage` takes those per-line ids; the snapshot keeps up to 3 superseded versions per recipe so a day's lines explode with the versions they were costed with (B11, B15 e); 08c stores them (§4.3).
- **M-9** `explodeStockItem` added to §4.2 (owner contract text); `items[]` carries active items only, and 08d is told so (§4.3).
- **M-10** gone with R7 (no `ck_only`).
- **M-11** `plateCost` is for the **whole sale line**; plain-option quantity via 01c `childQuantity(optionQty, parentQty, parentSaleUnit)`; `per_kg` quantity in the sale unit; a line through a `partial` sub-recipe is `partial`; a deal is `no_recipe` only when every part is (B10); tests 5, 6.
- **M-12** §4.5 complete: 01b row B-x (sync bound), full A-4 test list, 08a test #9 in P-1, C-13 (01c §9), C-14, C-15, P-2, A-6, F-1 + `errors.ts`, R-x (README).
- **M-13** one **cost context** (5 tenant-wide reads) reused by every cost response; exact counts per route (§6.1 = 9, §6.2 = 11, §6.3 = 8, §6.4 = 16, §6.5 = 17 / 16 / 15, §6.6 = 4 / 6 / 8).
- **M-14** lock order written (§6): 0 publish lock → 0.5 `recipes` → 1 the option's modifier group (`FOR SHARE`) → 4 menu item (`FOR SHARE`) → 5 owner + line stock items in one `= ANY` statement, id order → 10 `branches`; race tests 16, 34–36; hooks `afterPublishLock`, `afterRecipeLock` in `CloudTestHooks`.
- **m-1** array orders stated, sorted in JS by code point (§5.3). **m-2** builder sends the latest manual in the item's current `stock_unit`; the hub treats every row of an applied snapshot as already in effect (no `created_at ≤ now` check on the hub) (B15 a). **m-3** `minor: null` when no line is known ("No cost yet · partial"). **m-4** rounding half away from zero (negative option costs). **m-5** the B7 cap compares AP stock units after yield, per parent unit × parent quantity, direct lines only. **m-6** misc allowance applied only at the **top** recipe of a sale line, never on a batch recipe used as a line (owner OQ-4, default). **m-7** basis / negative checks → `422 { reason: 'basis_mismatch' | 'negative_not_option' }` after the recipe read. **m-8** entered qty `^-?\d{1,6}(\.\d{1,4})?$`; frozen `|stock_qty_num|` ≤ 10^15 after reduction, else `422 qty_out_of_range`. **m-9** one audit row per entity changed (multi-row insert). **m-10** archived recipes never block (B17); draft save / publish on an archived recipe → `422 { field: 'recipe_id', reason: 'archived' }`. **m-11** the `per_kg` main-line check is a warning, only when the line's stock unit equals the sale unit. **m-12** coverage defined (B14). **m-13** build starts after `module-08a` merges into `main`; builder, §6.1 and 08a share `selectPriceCandidates` (§11). **m-14** hooks in `apps/cloud/src/server.ts` `CloudTestHooks`. **m-15** the S48 gzip e2e fixture gains the inventory key (30 days of daily rates); test 25. **m-16** BIGINT values as strings throughout; `units[].base_unit` dropped. **m-17** accepted for the pilot: the menu badge reads §6.1 (9 statements). **m-18** a second recipe for an owner → `409 CONFIG_IN_USE { used_by: { entity: 'recipe', ids: [existing] } }`. **m-19** OQs renumbered; "V13". **m-20** lines aggregated with `json_agg` into the versions read: builder **+5**, not +6.
- **R7 cuts** (owner): removed B13, `visibility_scope`, §6.6 visibility, §6.7 settings route and table, `is_garnish`, `scale_with_parent`, `kg_basis` (per_kg is raw input by definition), `main_line` refusal, `parents_missing_removals`. 8 routes → 6.

**v0.1 — DRAFT (2026-11-23)**, kept as history.

---

## §1. Header

| Field | Value |
|---|---|
| Module | 08b Recipes + cost engine: recipes as cloud config (draft → published versions → archive) for sellable menu items (sold by piece, weight or volume), plain modifier options and `prepared` stock items; a pure, non-throwing cost engine and usage explosion in `@pos/domain`; plate cost and recipe coverage in the owner app (`require_recipe_for_menu` = `warn`, a constant); the snapshot's `inventory` key that 08a deferred, with the bump rule that replaces 08a I11 |
| Version | **v0.4 — DRAFT** (2026-11-24, targeted check fixed). v0.3 — DRAFT (run 2 fixed + owner rulings 23:15–23:45). v0.2 — DRAFT (run 1 fixed). v0.1 — DRAFT |
| Depends on | Foundation v1.16; 00 v1.12.4; 01d v1.3.6; 05a v1.0.5; 01a v2.8 (S8, S26, S27, S28, S48, MD-3, AD-9, common write script); 01b v1.10.3 (B8, §4.4 row 6); 01c v1.2 (V2, V6, V7, V10, V13, V14, §3.4 line rules, §6 lock order, §6.5, §6.8, §6.12); **08a v1.0.1** (`stock_items.kind`, item units, prices, yields, `BUILTIN_UNITS`, `resolveUnit`, `effectiveMenuPrice`, `activeYield`, `pricePerStockUnit`, I12 labels; as built, PR #476) |
| Inherits | Shared Standards of Foundation v1.16 §6; carried conventions C1–C9; 08a's conventions (integers only, `BigInt(string)`, fractions, round once) |
| Changes other specs | 08a part of this file (I11 ends, statement counts, R4, tests #9 / #25 / #28 / #31 / #35, imperial built-ins), 01a → next (A-2 ends; `inventory` key; builder / sync bounds; audit entities and action; release bump), 01b → next (sync bound), 01c → next (stock-item archive / unit in use; `sale_unit` and plain → linked guards; §6 lock table; §9), foundation §6.2 (one code), README. Full list §4.5 |
| Tier | T2 |
| Milestone | A (pilot), R39 slice 2 of 4 |
| Inputs | 08-g0 §2, §3.5, §3.7–§3.9, §3.11, D6–D9; R18, R28, R29, R39; owner rulings 2026-11-23 22:13 and 23:15–23:45 PKT; reviews run 1, run 2; 08d v0.3 (`spec/08d-daily-sheet` @ `821b733`, read only); targeted check run 3; code on `main` (08a merged, #476) |

### Stories covered

| Source | Item | How |
|---|---|---|
| 08-g0 §2 "Recipes: per_unit / per_kg / per_batch, variants, add-ons (incl. negative deltas), produced items, packet items as ingredients" | owners, bases, lines | B1–B8 (packet as **ingredient line** yes; packet as **owner** no, R7) |
| §2 "Cost engine + plate cost" | pure engine, plate cost | B9–B12 |
| §2 "`require_recipe_for_menu` = warn" | badge + coverage | B14 (constant `warn`, R7) |
| §3.7 validation | convertibility, removal add-on, cycles ≤ 3, EP-in-batch warning | B6, B7 |
| §3.8 formulas | line / recipe / produced / per-measure (kg or litre) cost, status | B9, B10 |
| 08a §4.3 row 08b | `inventory` key, bump rule, `partial` on missing price / yield | B15, B16 |
| D10 secret BOM | — | **POST** (R7; §12.4) |
| §2 "deal cost range + suggested price" | — | **POST** (R39 (e); §12.4) |

### In scope
- Cloud: `recipes`, `recipe_versions`, `recipe_lines`; six routes (§6); migration `0019_recipes.sql` with the release bump.
- `@pos/domain/src/inventory/costing.ts`: cost inputs, plate cost, `dealCost`, `stockItemUnitCost`, `explodeUsage`, `explodeStockItem` (pure, non-throwing).
- 08a's `BUILTIN_UNITS` gains `lb` and `oz` (owner ruling; row P-3).
- Snapshot schema 4 gains the optional `inventory` key (S28 c); builder **+5** statements.
- Owner app: Recipes page (coverage list), recipe editor, plate cost with "Menu cost" labels, "No recipe" badge on menu items.

### Out of scope
- Hub code that **uses** the `inventory` key (08c sale cost and `theoreticalUsage`; 08d daily sheet). The hub stores the body as today.
- Sale-time cost, `OrderCosted`, comps (08c). MWA, receiving, counts (08d).
- Packet recipes, `ck_only`, a CK hub; deal cost range, suggested price / MFC, restatement, quotes, batch-learned yields, prep instructions; a `require_recipe_for_menu` setting and `block` (§12.4).

---

## §2. Existing architecture that must not change

| Item | Source |
|---|---|
| Config is cloud-canonical, delivered as a per-branch snapshot; within schema 4 the cloud may add **optional** keys; an older hub drops them (schema objects are not `.strict()`), and stores and hashes the raw body | 01a S28 (c); `packages/events/src/config.ts`; `apps/hub/src/sync/config-poller.ts` |
| The cloud answers `not_modified` when the hub's `config_version` equals the branch's; a body change without a version change never reaches a hub | `config-sync/service.ts`; 01a MD-3, AD-9 |
| Snapshot hash = `sha256(canonicalJson(raw))`: key order free, **array order matters**; builder arrays sorted in JS by code point, never collation | 01a S27, S28; `builder.ts` |
| Builder bound today **≤ 23**; sync config-only `200` ≤ 28, with directory ≤ 35 (01b §4.4 row 6); gzip e2e at the S48 design size; 08a test #25 pins the top-level keys, the 23 and an unchanged hash for ingredient / packet items | `builder.int.test.ts`, `sync-config.int.test.ts`, `sync-gzip-e2e.int.test.ts`, `inventory-filter.int.test.ts`; 01b v1.10.3 |
| Every config write: one transaction; `assertTenantWide` first (after the key on a creating POST); `bumpEveryBranch` = 2 statements; `bumpConfigVersion` for one branch = 1 | 01a S8; `lib/config-version.ts` |
| 08a as built: stock items with `kind`; item units; price rows; yields; `BUILTIN_UNITS`, `resolveUnit`, `effectiveMenuPrice`, `activeYield`, `pricePerStockUnit`, `displayPer`, `reduceFraction`; I12 labels; `CloudTestHooks.afterStockItemLock`; `selectPriceCandidates` (time-filtered, two copies, AD-7) | 08a v1.0.1; PR #476 |
| A variant is a full `menu_items` row; plain options carry a price; linked options become `option_child` lines with their own `item_id`; deal parts → choices → `item_id`; child quantity and option charge per 01c §3.4.2 / §3.4.3 | 01c V2, V6, V10, §3.4 |
| 01c lock order kinds 1–10 (modifier groups 1 … stock items 5 … `branches` 10), one global table for every write | 01c §6 |

---

## §3. Domain rules

### 3.1 Module decisions

| # | Decision | Reason | Overrides / changes |
|---|---|---|---|
| B1 | **Recipes are cloud config rows**, not hub events (C7 (a)). `recipes` (one per owner, ever) → `recipe_versions` (`draft` / `published` / `superseded`) → `recipe_lines`. Every write audited, one `config_audit` row per entity changed (⚠️ v0.2 m-9). 08-g0's `RecipeDraftSaved` / `RecipeVersionPublished` / `RecipeArchived` events become the routes of §6 | Owner edits in the owner app; branches receive published versions in the snapshot | 08-g0 §3.7 events → config rows |
| B2 | **Owners** (`owner_type`, `owner_id`): `menu_item` (any sellable row: plain item or variant — no D11 default variant, R39 (d)); `modifier_option` (**plain options only**: a linked option is costed through its linked item's recipe as its `option_child` line; `422 { reason: 'linked_option' }`); `stock_item` of kind **`prepared`** only (PAYE-COOKED, QEEMA-COOKED). `ingredient` and **`packet`** owners → `422 wrong_kind` (⚠️ v0.2 R7: packets are costed at menu price; their BOM is POST). **Deals own no recipe**: a deal line's cost is the sum of its part lines | 08-g0 §3.7 owner types mapped to the repo | 08-g0 `variant` / `addon_option` / `produced_item` |
| B3 | **Basis follows the owner**, derived at every draft save from the **locked owner row** (⚠️ v0.4 T-1), with `measure_unit` and `batch_stock_unit` frozen from it (⚠️ v0.4 T-2): `menu_item` with `sale_unit = 'piece'` → `per_unit`; with `sale_unit ∈ g, ml` → **`per_measure`** (⚠️ v0.3 owner ruling: the v0.2 `per_kg` generalised; `base_qty` in the owner's sale unit, g **or** ml, default 1 000 = per kg / per litre; ⚠️ v0.4 T-2: that unit is frozen on the version as `measure_unit`; the UI says "per kg" or "per litre" from the sale unit; **always raw-input basis**, D6 — ⚠️ v0.2 R7: no `kg_basis` field, `served` is POST). One basis for weight and volume is the smaller change: same arithmetic (`q / base_qty`), one code path, nothing built yet, and a lassi or juice by volume (`sale_unit: 'ml'`) costs like a karahi by weight; `modifier_option` → `per_unit` (per 1 option quantity per parent unit, B10); `stock_item` → `per_batch` (`batch_yield_qty` in the item's `stock_unit`, integer 1 … 1 000 000 000, required to publish). A "1 kg karahi" sold as a piece is `per_unit` with a 1 000 g raw-chicken AP line; a karahi sold by weight is `per_measure` (g); a lassi sold by the glass is `per_unit`, sold by volume `per_measure` (ml, e.g. milk 800 ml + yoghurt 200 g per 1 000 ml). A cooked item counted in plates (biryani, pulao) is a `prepared` stock item in `piece` (one piece = one plate), its batch yield in plates (⚠️ v0.3 owner ruling) | One rule per owner kind; a sale line's quantity always matches its recipe's basis | 08-g0 `basis` field → derived; `per_kg` → `per_measure`; `portion_qty`, `kg_basis` dropped |
| B4 | **Lines.** `stock_item_id` (any kind: `ingredient`, `packet`, `prepared`); quantity entered as a decimal string `^-?\d{1,6}(\.\d{1,4})?$` in a unit the item resolves (08a I5), stored as the entered fraction **and** the frozen stock-unit quantity (`stock_qty_num / stock_qty_den`, reduced, `|num|` ≤ 10^15 else `422 qty_out_of_range`, ⚠️ v0.2 m-8) with the item's `stock_unit` at save (as 08a I6 freezes a price's conversion). `qty_basis ∈ AP \| EP`: sent, or derived at draft save from the **locked** data (⚠️ v0.2 M-7): `per_batch` → AP (D7); `per_unit` / `per_measure` → for an `ingredient` line, EP **only when the item has an active yield**, else AP with the warning `no_yield_defaulted_ap`; for `packet` / `prepared` lines, AP (no yield applies). An explicit EP on an ingredient with no yield stays `partial` (D9: never yield 1). At most 60 lines; a stock item once per version. Negative quantities only in `modifier_option` recipes (removals); elsewhere `422 { field: 'lines.N.qty', reason: 'negative_not_option' }` (⚠️ v0.2 m-7) | D7 without double yield; pantry items (oil, salt, masala) without a yield profile are honestly AP; units validated at save (08-g0 §3.1) | — |
| B5 | **Misc allowance** `misc_allowance_bp` 0 … 5 000, default 500 (5 %, 08-g0 §3.7); applied to **cost only, never to usage**, and only at the **top** recipe of a sale line (the menu item's or the option's), never again when a `per_batch` recipe is costed as a line (⚠️ v0.2 m-6; ⚠️ v0.3 **owner ruling OQ-4**: once, at the top only). Example: Paye Half = (PAYE-COOKED piece Rs 200 + shorba Rs 20) × 1.05 = Rs 231, not Rs 241.50 | 08-g0 §3.7; no compounding through PAYE-COOKED | `misc_allowance_pct` → bp (C4) |
| B6 | **Validation at publish** (draft saves check shape, references, units only): ⚠️ v0.4 T-1: an **archived** recipe may be published — the checks below run on the current owner and lines and, when they pass, the recipe is un-archived in the same transaction (m-10's `422 archived` on publish is dropped); basis matches B3 for the owner's **current** `sale_unit` / kind, and a `per_measure` version's frozen `measure_unit` = the owner's current `sale_unit` (`422 basis_mismatch`, ⚠️ v0.4 T-2); the owner is still a plain option (`422 linked_option`) / a `prepared` stock item (`422 wrong_kind`); `per_batch` has `batch_yield_qty` (`422 batch_yield_missing`) and its frozen `batch_stock_unit` is the owner's current `stock_unit` (`422 { field: 'batch_yield_qty', reason: 'unit_changed' }`, ⚠️ v0.3 N-1); every line's stock item active (`422 archived`) and its frozen `stock_unit` still the item's `stock_unit` (`422 unit_changed`, re-save); at least one line, **except** for a `modifier_option` owner, whose empty recipe costs 0 and is `costed` ("Spicy", "Less oil") (⚠️ v0.2 M-6; else `422 empty`); **graph** (⚠️ v0.2 B-1, M-3): under the publish lock (lock kind 0), read the tenant's whole published, non-archived graph (one statement), apply the change (this version replaces the owner's published one), and refuse when the result has a **cycle** (`422 cycle`) or any chain of `prepared` recipes **anywhere in the graph** longer than **3** levels (`422 too_deep`; ⚠️ v0.3 n-5: also a prepared-only chain no menu item uses yet, so `explodeStockItem` on its top is never cut short), in either direction through this recipe. **Restore runs this whole list** (⚠️ v0.3 N-1, §6.6). **Warnings** (non-blocking, returned and shown): EP line inside `per_batch` (D7); `no_yield_defaulted_ap`; EP ingredient line with no active yield; line with no menu cost (cost `partial`); `per_measure` with no AP ingredient line whose stock quantity is within ±20 % of `base_qty`, checked only when that line's stock unit equals the owner's `sale_unit` (`main_line_off`; ⚠️ v0.2 R7 / m-11: warning, never a refusal; ⚠️ v0.3 n-4: the owner's `sale_unit` comes from the owner row) | 08-g0 §3.7; a serial graph check is the only way to keep "no cycle" true under concurrent publishes | 08-g0 §3.7 kg_basis rule → warning |
| B7 | **Removal options against many parents.** A modifier group attaches to categories, variant groups and items (01c V7), so "the item exists in the parent's recipe" cannot be kept true at publish. Rule: publish never refuses for it, and the engine **caps** a negative option line: removed AP stock quantity ≤ the parent recipe's own **direct** AP stock quantity of that stock item (after yield), per parent unit × parent quantity on a `per_unit` parent, and × `q / base_qty` on a `per_measure` parent (⚠️ v0.2 m-5; ⚠️ v0.3 n-6); never below 0. "No onion" on a dish without a direct onion line costs and uses nothing. ⚠️ v0.2 R7: the editor's parent-missing list (`parents_missing_removals`) is cut; the cap alone keeps removals safe | Many parents make a refusal impossible to keep true | 08-g0 §3.7 "removal add-on valid only if…" → cap |
| B8 | **Versions are immutable once published.** One draft and one published version per recipe at most. Saving replaces the draft (versioned, `expected_version`, 01c V13); publishing turns the draft into the published version and the old published into `superseded` (`published_at` = effective time, no backdating; restatement POST). A new draft is created by `PUT … /draft` with `expected_version: null` (the editor sends the published content) | 08-g0 §3.7 | — |
| B9 | **Cost engine** (`@pos/domain/src/inventory/costing.ts`, pure, BigInt fractions, **never throws**, ⚠️ v0.2 B-1). For a branch at time `now`: `cost_per_stock_unit(item)` = (a) `prepared` item with a published batch recipe in the inputs: that recipe's cost (no misc, B5) ÷ `batch_yield_qty`; (b) `ingredient`, `packet`, or `prepared` without a recipe: `pricePerStockUnit(effectiveMenuPrice(…))` (08a I7; packets by menu price, 08-g0 §3.5 step 4); (c) none → unknown. `line_cost = stock_qty × cost_per_stock_unit ÷ (qty_basis = EP and kind = ingredient ? yield_bp / 10 000 : 1)`; an EP ingredient line with no active yield → unknown (D9). **Frozen-unit backstop** (⚠️ v0.3 N-1): a line whose frozen `stock_unit` is not the item's current `stock_unit`, or a batch recipe whose frozen `batch_stock_unit` is not its owner's current `stock_unit`, is unknown (`partial`), never re-read in the new unit; ⚠️ v0.4 T-2: likewise a `per_measure` recipe costed for a line whose `sale_unit` ≠ its frozen `measure_unit`, and a `per_unit` recipe on a g / ml line or a `per_measure` recipe on a piece line — this covers superseded versions in the snapshot, which B17 does not guard. (a)–(c) are exported as `stockItemUnitCost` (⚠️ v0.3 N-6, §4.2; ⚠️ v0.4 T-4: used by the owner app's line costs; 08d does not use it); for an ingredient or packet it is exactly 08a `pricePerStockUnit(effectiveMenuPrice(…))` on the same inputs. A line whose sub-recipe is itself `partial` is `partial` (⚠️ v0.2 M-11). A cycle or a nesting deeper than 3 met in the inputs (possible only on raw-edited data or a broken snapshot) marks that line unknown — the engine returns `partial`, never throws. `recipe_cost = Σ line_cost × (10 000 + misc_bp) / 10 000` at the top recipe only (B5). A `per_measure` recipe's cost is for `base_qty`; a sale of `q` (sale unit, g or ml) costs `recipe_cost × q / base_qty`. **Status:** `costed` when every line is known; `partial` when at least one line is unknown (value = the known part, shown labelled; `minor: null` when no line is known, ⚠️ v0.2 m-3 — ⚠️ v0.4 t-6: the engine returns `known: boolean` so a known 0, e.g. an empty "Spicy" option, is told apart from "nothing known"); `no_recipe` when the owner has no published version. Rounded to minor units **once**, at the edge, **half away from zero** (⚠️ v0.2 m-4) | 08-g0 §3.8, D9 | 08-g0 `NUMERIC(14,4)` → fractions |
| B10 | **Plate cost of a sale line** (⚠️ v0.2 M-11) — `plateCost` is for the **whole item sale line**, quantities in the line's sale unit: item recipe cost × line quantity (`per_unit`) or × `q / base_qty` (`per_measure`); + each chosen **plain** option's recipe cost × `childQuantity(optionQty, parentQty, parentSaleUnit)` (01c §3.4.2: × parent quantity on a piece parent, once per line on a g / ml parent — ⚠️ v0.4 t-3: **× `deal_qty` on a g / ml deal-part line** (01c B2, `menu-lines.ts` deal-part rule: parent qty = deal qty with `'piece'`), passed as `SaleLineShape.deal_qty`; ⚠️ v0.2 R7: no `scale_with_parent`); linked options and deal parts are their own sale lines with their own item recipes. ⚠️ v0.3 N-5: **a deal is not a `SaleLineShape`**: 08c calls `plateCost` / `explodeUsage` **once per part line**, with that line's `quantity` = part quantity × deal quantity (01c §3.4.2) already applied, and combines the parts with the pure `dealCost(partResults) → { value, status, known }` (⚠️ v0.4 t-6: `known` = any part known): value = Σ parts; status `no_recipe` only when every part is `no_recipe`, else `partial` if any part is not `costed`, else `costed`. **Item line status:** `partial` if any part is `partial`, or a plain option has no recipe (adds 0, 08-g0 §3.11); `no_recipe` when the item has no recipe | 08-g0 §3.8, §3.9, §3.11; 01c §3.4 | — |
| B11 | **⚠️ Changed by 08c v1.1 (P-5): `explodeUsage` / `explodeStockItem` also return `partial_items: Set<stock_item_id>` (the items left out: missing yield, unresolvable unit, depth); additive, callers that ignore it are unaffected.** **Usage explosion** (pure, non-throwing). `explodeUsage(inputs, line: SaleLineUsage)` takes a sale line **with the recipe version ids recorded for it** (item and each option; ⚠️ v0.2 M-8) and returns `{ usage: Map<stock_item_id, Fraction /* stock units, as purchased */>, status }`: EP ingredient lines ÷ yield (AP = EP ÷ yield; unknown yield → that item is left out and `status = 'partial'`); `prepared` lines explode through their published batch recipe (÷ `batch_yield_qty`) — **always, no `stopAt`** (⚠️ v0.2 contract); `packet` lines never explode (they are stock); negative option lines capped per B7; **misc never applied** (B5); a version id not in the inputs (⚠️ v0.3 owner ruling OQ-5: more than 3 republishes back) → that part `partial`; a frozen unit ≠ the item's current one → that line `partial` (N-1 backstop); ⚠️ v1.0 f-2: a recipe whose basis / `measure_unit` does not fit the line's `sale_unit` (B9's T-2 backstop: `per_measure` on a line of another sale unit, `per_unit` on a g / ml line and the reverse) → that part `partial`, nothing exploded from it; ⚠️ v1.0 n-2: a `prepared` **sub**-line explodes through its item's **current** published version (`publishedByOwner`), not a recorded id, so after that sub-recipe is archived the day's lines that use it explode `partial` — only the top recipe's recorded version survives an archive; cycle / depth > 3 → that branch dropped, `partial`. `explodeStockItem(inputs, preparedStockItemId, qty: bigint)` explodes a quantity of a `prepared` item, **in that item's own stock unit** (pieces of PAYE-COOKED, plates of biryani), by the same rules: raw = qty × line ÷ `batch_yield_qty`; a prepared item with no published recipe in the inputs → `{ usage: empty Map, status: 'partial' }` (⚠️ v0.3 N-6) (contract text §4.2). Yields used are those in the inputs (the snapshot applied at the time 08c runs) | 08-g0 §3.9, §3.12 | 08-g0 "yields effective at sale time" → the applied snapshot's (pilot simplification, like C6; restatement POST) |
| B12 | **Owner-app plate cost uses the branch the owner picks** (`branch_id` query) and `now`; labels per 08a I12: **"Menu cost"** / **"Plate cost (menu cost)"**, never "today's cost". With R7 the owner app and every hub use the same recipes (no `ck_only`), so one plate has one number (⚠️ v0.2 M-10) | Two price sources must never be confused | — |
| B13 | ~~`visibility_scope` / `ck_only`~~ — **cut** (⚠️ v0.2 R7). Packet BOMs (D10) are POST, with a CK hub | Pilot has no CK hub | — |
| B14 | **`require_recipe_for_menu` = `warn`, a constant in the pilot** (⚠️ v0.2 R7; no table, no route). A "No recipe" badge on every active sellable menu item without a non-archived published recipe (menu page, Recipes page), and **coverage by count** on the Recipes page: active menu items (each variant row counts; plain items count; options and stock items do not) with a non-archived published recipe ÷ active menu items (⚠️ v0.2 m-12). `off` and `block` are POST (§12.4). Coverage **by revenue** is 08c's (hub) | C9; the cloud has no sales | 08-g0 §3.11 `off \| warn \| block` → constant `warn` |
| B15 | **Snapshot `inventory` key** (optional, schema stays 4, S28 (c); 08a §4.3). Built per branch, **a function of the stored rows only** (⚠️ v0.2 M-2): (a) `prices[]`: per (stock item, scope ∈ {this branch, every branch}) the rows **not dominated** in the item's current `stock_unit` — a row R is dominated when a newer row (`created_at`, then id) of the same item and scope has `valid_until_at` ≥ R's, where a null `valid_until_at` counts as **+∞ on both sides** (⚠️ v0.3 n-1; the newer row would always win over R, 08a I7); so: the latest manual, and the newer market rates that expire after it (normally one); **no time filter** — built by the builder's own `selectSnapshotPrices(db, branchId)` (one window query), never by 08a's time-filtered `selectPriceCandidates` (⚠️ v0.3 N-3). The hub evaluates expiry on its own clock and treats every row of an applied snapshot as already in effect: ⚠️ v0.4 t-1: `buildCostInputs` replaces each snapshot price row's `created_at` with its **rank** within its item (0, 1, 2 … ordered by `created_at`, then `price_id` — 08a I7's own order), so every row is in effect on any hub clock and I7's tie order is kept exactly (v0.3's "set to 0" left only `price_id` to decide); (b) `items[]`: active stock items (`stock_item_id, kind, name, code, stock_unit, cost_category, is_a_item`; archived items not sent — 08d is told, §4.3); (c) **`inventory` is `z.unknown().optional()` in the hub snapshot schema**; the typed `InventorySnapshotSchema` (§5.3) is exported separately. ⚠️ v0.3 N-4, "strict" defined: its objects are **not** `.strict()` (unknown fields are stripped, so a later slice may add fields, as 08d does); the **builder** `safeParse`s its own output — a failure logs `inventory_key_invalid` (branch id, issue paths) and the key is **sent as built** (the sync never `500`s because of it; tests catch builder bugs); the **hub** (`buildCostInputs`) parses **element by element** with the **lenient element set** `InventoryElementsLenient` (⚠️ v0.4 t-5: the same objects with enum-like fields as `z.string()`; the typed schema's literal unions are for the builder and tests) — each `items` / `units` / `prices` / `yields` / `recipes` / `lines` element with its own `safeParse`, a failing element dropped and counted in `CostInputs.dropped`; enum-like fields (`kind`, `basis`, `owner_type`, `qty_basis`, units) are parsed as strings and an unknown value makes that line / recipe unknown (`partial`). One bad row never voids every cost, and never rejects a config (⚠️ v0.2 M-5). ⚠️ v0.4 T-3: every hub consumer (08c, 08d) decides "inventory not configured" by **the key being absent or `buildCostInputs` returning no items**, never by a whole-key `InventorySnapshotSchema.safeParse`; (d) `units[]` current item units (I5 step-2 set), `yields[]` active per ingredient; (e) `recipes[]`: for each recipe — ⚠️ v0.4 t-7 (b): **archived recipes included**, each version marked `recipe_archived` — whose owner is an active-or-archived `menu_item`, a plain `modifier_option`, or a **`prepared`** stock item (builder backstop, ⚠️ v0.2 M-4), the published version **and its up to 3 most recent superseded versions** (by `published_at`, then id; ⚠️ v0.3 owner ruling OQ-5) with their lines (`json_agg`, each line with its frozen `stock_unit`; each version with its `batch_stock_unit`, ⚠️ v0.3 N-1), so 08c can explode a day's lines with the versions they were costed with (⚠️ v0.2 M-8), also when the recipe was archived later that day (t-7 b); `publishedByOwner` skips archived recipes, so no new sale line is costed from one. Each version also carries its `measure_unit` (⚠️ v0.4 T-2). ⚠️ v0.3 n-11, accepted: a superseded version may name a stock item archived since (not in `items[]`); that line explodes `partial` — rare, and honest. **No cost values** in the snapshot. Builder **+5** statements (items, units, prices, yields, versions with lines) | Hub needs the inputs; hash stays a function of `config_version`; a key no hub reads cannot take down ordering config | 01a snapshot (rows A-3, A-4) |
| B16 | **Bump rule (replaces 08a I11).** A write bumps exactly the branches whose snapshot it changes: stock-item POST / PATCH of any `items[]` field → every branch; item unit POST → every branch; price POST → every branch if `branch_id` null, else that branch (1 statement); yield POST → every branch; recipe **publish**, **archive** and **restore** of a recipe that has a published version → every branch. **No bump:** recipe create (draft only), draft saves, archive / restore of a recipe with no published version. Market-rate **expiry** changes no body (B15 a). The **release** bumps every branch once (`0019`, ⚠️ v0.2 M-1, row A-6). 01a A-2 (08a) ends | The key now carries this data | 08a I11, §6.0, A-2 (rows P-1, A-2′) |
| B17 | **In use.** A stock item that is a line of a **non-archived** recipe's published or draft version cannot be archived, and its `stock_unit` cannot change while a non-archived published line freezes the old unit — `409 CONFIG_IN_USE { used_by: { entity: 'recipe', ids } }` (⚠️ v0.2 m-10: archived recipes never block). **Owner edits** that would silently corrupt a recipe are refused while the owner has a **non-archived** recipe (⚠️ v0.2 M-4): a menu item's `sale_unit` change (⚠️ v0.4 T-2: **any** change, g ↔ ml included — the basis or the frozen `measure_unit` would no longer fit), a plain option becoming linked (cost counted twice), a stock item's `kind` change (a prepared owner must stay prepared), and a **prepared owner's own `stock_unit` change** (its `batch_yield_qty` is in that unit; ⚠️ v0.3 N-1 b) → `409 CONFIG_IN_USE { used_by: { entity: 'recipe', ids: [recipe_id] } }`; the owner archives the recipe first. ⚠️ v0.3 N-1: while a recipe is archived nothing guards it, so **restore re-runs every publish check** (§6.6) — "archive, edit, restore" can no longer bring a stale recipe back. ⚠️ v0.4 T-1: and "archive, edit, **new draft, publish**" is the way forward: the archived recipe takes a draft (basis re-derived from the edited owner) and its publish un-archives it. A menu item, option or stock item that **owns** a recipe can still be archived (the recipe stays for old orders, 08c) and is listed as "owner archived" | No silent `partial` costs, frozen-unit drift or wrong basis | 01c §6.5, §6.8 R2, §6.12; 08a R4 (rows C-11, C-14, C-15, P-2) |

### 3.2 Owner kinds

| Owner | Basis | `batch_yield_qty` | Negative lines | Empty recipe |
|---|---|---|---|---|
| `menu_item`, sale unit piece | `per_unit` | — | no | refused |
| `menu_item`, sale unit g / ml | `per_measure` (`base_qty` in g or ml) | — | no | refused |
| `modifier_option` (plain) | `per_unit` | — | **yes** | **allowed** (costs 0) |
| `stock_item` `prepared` | `per_batch` | required, in the owner's `stock_unit` (pieces, plates as `piece`, g, ml), frozen as `batch_stock_unit` | no | refused |
| `stock_item` `ingredient` / `packet` | — (`422 wrong_kind`) | | | |

### 3.3 Validation rules

| Rule | When | Error |
|---|---|---|
| `owner_type` / `owner_id` exist in the tenant | create | `422 { field: 'owner_id', reason: 'not_found' }` |
| Linked option; ingredient or packet owner | create | `422 { field: 'owner_id', reason: 'linked_option' \| 'wrong_kind' }` |
| One recipe per owner (archived included) | create | `409 CONFIG_IN_USE { used_by: { entity: 'recipe', ids: [existing] } }` (⚠️ v0.2 m-18; ⚠️ v0.3 n-2: `ON CONFLICT DO NOTHING`, then the existing id is read) |
| Lines ≤ 60, each stock item once, qty matches the B4 pattern and ≠ 0; `misc_allowance_bp` 0 … 5 000; `base_qty` 1 … 1 000 000; `batch_yield_qty` 1 … 1 000 000 000 | draft save | `400` |
| A field that does not apply to the basis derived from the locked owner (B3; `base_qty` off `per_measure`, `batch_yield_qty` off `per_batch`), or a field that basis needs and lacks (`base_qty` on `per_measure`, ⚠️ v1.0 n-1); a negative qty off an option recipe | draft save, after the owner read (⚠️ v0.4 T-1) | `422 { field, reason: 'basis_mismatch' \| 'negative_not_option' }` (⚠️ v0.2 m-7) |
| Line stock item unknown / archived | draft save | `422 { field: 'lines.N.stock_item_id', reason: 'not_found' \| 'archived' }` |
| Line unit not resolvable (08a I5); frozen quantity out of range | draft save | `422 { field: 'lines.N.unit_name' \| 'lines.N.qty', reason: 'not_convertible' \| 'qty_out_of_range' }` |
| ~~Recipe archived~~ (⚠️ v0.4 T-1: removed — an archived recipe accepts a draft save, and its publish un-archives it after the B6 checks) | — | — |
| No draft to publish; stale `expected_version` | publish | `409 CONFIG_STALE` |
| B6 refusals | publish | `422 { field, reason: 'basis_mismatch' \| 'linked_option' \| 'wrong_kind' \| 'batch_yield_missing' \| 'archived' \| 'unit_changed' \| 'cycle' \| 'too_deep' \| 'empty' }` |
| Restore failing any B6 check (⚠️ v0.3 N-1) | PATCH restore | `422 { field: 'archived', reason: 'basis_mismatch' \| 'linked_option' \| 'wrong_kind' \| 'archived' \| 'unit_changed' \| 'cycle' \| 'too_deep', hint: 'new_draft' }` (⚠️ v0.4 T-1: the old version cannot come back; save a new draft and publish it) |
| B17: stock item archive / `stock_unit` change (as a line, or as a prepared owner); menu item `sale_unit` change; plain → linked option; stock item `kind` change | 01c / 08a writes | `409 CONFIG_IN_USE { used_by: { entity: 'recipe', ids } }` |

---

## §4. Contracts

### 4.1 Consumes
08a: `BUILTIN_UNITS` (+ `lb`, `oz`, row P-3), `resolveUnit`, `toStockUnits`, `reduceFraction`, `pricePerStockUnit`, `effectiveMenuPrice`, `activeYield`, `displayPer`; `selectPriceCandidates` from `apps/cloud/src/modules/inventory/repository.ts` (the as-built copy of 08a AD-7's two) — **for the §6 cost context only**; the builder has its own time-free `selectSnapshotPrices` (⚠️ v0.3 N-3, m-13 corrected); tables `stock_items`, `stock_item_units`, `item_prices`, `yield_profiles`. 01c: menu items, modifier options and groups, deals, `childQuantity`; versions builder. 01a: write script, audit, bump helpers, builder, `CloudTestHooks`.

### 4.2 Exposes

| Export | Shape | Used by |
|---|---|---|
| `@pos/domain` `inventory/costing.ts` | ⚠️ Changed by 08c v1.1 (P-5) and 08d v1.0.1 (Dp-15): the explosions return `partial_items`; `CostItem` gains optional `must_weigh_on_receipt`, `track_piece_count` (`parseItem`). `type Fraction = { num: bigint, den: bigint }`. `type CostInputs` = items, current units, price rows, active yields, recipe versions by id, `publishedByOwner: Map<'menu_item:<id>' \| 'modifier_option:<id>' \| 'stock_item:<id>', recipeVersionId>`, `dropped: number`; built by **`buildCostInputs(source: unknown /* the snapshot's inventory key */ \| CloudCostRows)`** — element-wise parse with `InventoryElementsLenient` (⚠️ v0.4 t-5), bad elements dropped and counted, unknown item fields ignored, each snapshot price row's `created_at` replaced by its per-item rank (⚠️ v0.4 t-1), archived recipes' versions kept by id but not in `publishedByOwner` (⚠️ v0.4 t-7) (⚠️ v0.3 N-4, N-6, n-1). `type CloudCostRows` = the five cost-context row sets of §6, as the cloud repository returns them (⚠️ v0.3 n-7). `recipeCost(inputs, recipeVersionId, branchId, nowMs, { top: boolean }) → { value: Fraction, status: 'costed' \| 'partial', unknown: string[] }`. **`stockItemUnitCost(inputs, stockItemId, branchId, nowMs) → { per_stock_unit: Fraction, source: 'menu' \| 'recipe' } \| null`** — B9 (a)–(c); `null` = unknown, never 0; `source: 'recipe'` for a prepared item costed through its batch recipe (⚠️ v0.3 N-6). `plateCost(inputs, line: SaleLineShape, branchId, nowMs) → { value: Fraction, status: 'costed' \| 'partial' \| 'no_recipe', known: boolean /* ⚠️ v0.4 t-6 */, recipe_version_ids: { item: string \| null, options: { option_id: string, recipe_version_id: string \| null }[] } }` (⚠️ v0.2 M-8). **`dealCost(parts: { value: Fraction, status: 'costed' \| 'partial' \| 'no_recipe', known: boolean }[]) → { value: Fraction, status, known }`** (B10 deal rule; ⚠️ v0.3 N-5; ⚠️ v0.4 t-6). `explodeUsage(inputs, line: SaleLineUsage) → { usage: Map<string, Fraction>, status: 'costed' \| 'partial' }` with `SaleLineUsage = SaleLineShape & { recipe_version_ids }` (the ids `plateCost` returned and 08c stored). **`explodeStockItem(inputs, preparedStockItemId: string, qty: bigint) → { usage: Map<string /* stock_item_id */, { num: bigint, den: bigint }>, status: 'costed' \| 'partial' }`** — through the item's published `per_batch` recipe, raw = qty × line ÷ `batch_yield_qty`, recursing through prepared sub-items, depth ≤ 3; a cycle or depth > 3 never throws: that branch is dropped and `status = 'partial'`; a prepared item with no published recipe → empty `usage`, `partial`; `qty` is a `bigint` (08d passes `1n`) (⚠️ v0.2 M-9, owner contract; ⚠️ v0.3 N-6). `SaleLineShape = { kind: 'item', item_id, quantity: bigint, sale_unit: 'piece' \| 'g' \| 'ml', deal_qty?: bigint, options: { option_id, quantity: bigint }[] }` — ⚠️ v0.3 N-5: **no deal arm**; a deal part is an item line; ⚠️ v0.4 t-3: `deal_qty` set on a deal-part line (the deal's quantity), used as the plain-option multiplier on a g / ml part. Quantities are bigints; the call to 01c `childQuantity(optionQty: number, parentQty: number, parentSaleUnit)` converts them with `Number()` at that boundary (both ≤ 10^6, 01c) (⚠️ v0.3 n-7). None of these throws | 08c (sale cost, `OrderCosted`, `theoreticalUsage`), 08d (**`explodeStockItem` only**, with `buildCostInputs`; ⚠️ v0.4 T-4: an A-item's menu cost comes from 08a's functions, not `stockItemUnitCost`), owner app (`stockItemUnitCost` for line costs) |
| `@pos/events` | `InventorySnapshotSchema` (typed, §5.3, exported separately; objects not `.strict()`, ⚠️ v0.3 N-4); **`InventoryElementsLenient`** (⚠️ v0.4 t-5: one schema per element kind, enum-like fields `z.string()`); `BranchConfigSnapshotSchemaV4.inventory = z.unknown().optional()` (⚠️ v0.2 M-5); `admin/recipes.ts` wires and bodies | typed schema: **cloud builder (`safeParse` + log) and tests only** — never a hub consumer's "configured?" check (⚠️ v0.4 T-3); lenient set: `buildCostInputs`; wires: owner app |
| `config_audit` | entities `recipe`, `recipe_version`; action `publish` | 06, 07 |

### 4.3 Requirements carried to later slices (contract text identical in 08d where it names 08d)

| To | Requirement |
|---|---|
| 08c | **08c owns `theoreticalUsage`**, with full explosion (no `stopAt`): Σ `explodeUsage` over **the lines 08c's rules count (sale, comp, and the void dispositions of 08c / 08d R-c)** (⚠️ v0.4 t-7 a), each with the recipe version ids 08c stored for it; coverage by revenue and day attribution are 08c's rules. ⚠️ v0.4 T-4, 08d v0.3 §4.1 / R-c verbatim: **`theoreticalUsage(db, { business_day_id, count_seq_by_item: Map<string, number> }) → { items: Map<stock_item_id, { sold, comp, void_waste, staff_meal, sold_after_count /* each { num: bigint, den: bigint } in stock units */, status: 'costed' \| 'partial' }>, coverage_bp: number, revenue_minor: string }`**. ⚠️ v0.3 N-5: a deal is costed and exploded **per part line** (quantity = part qty × deal qty, `deal_qty` set, ⚠️ v0.4 t-3) and summed with `dealCost`. Sale-line cost = `plateCost` from the hub's `inventory` key at the **`config_version` applied at bill close** (owner ruling C6); 08c stores `recipe_version_ids` per line (item + options) **in `OrderCosted` (Part C C1), costed once per line (C4), with `CostInputs` memoised per applied config object (C8) (⚠️ Changed by 08c v1.0, P-2)**. A version id no longer in the applied snapshot (more than 3 republishes since) → that line `partial`; a version of a since-archived recipe is still in the snapshot (t-7 b). Build `CostInputs` with `buildCostInputs` (element-wise; a bad element = that line `partial`, never a rejected config, ⚠️ v0.3 N-4) and **memoise it per applied `snapshot_hash`** (one parse per apply, not per bill; ⚠️ v0.3 n-8). "Inventory not configured" = key absent or `buildCostInputs` returns no items (⚠️ v0.4 T-3). Hub stores no recipe projection unless 08c needs one |
| 08d | ⚠️ v0.4 T-4, 08d **v0.3** R-b (3) verbatim: **"08c owns `theoreticalUsage` (full explosion, no `stopAt`); 08d counts the prepared items the owner ticks as themselves and converts them with `explodeStockItem`; 08d adds two optional fields to `inventory.items[]`".** Also: cooked items are counted **in their own stock unit** (PAYE-COOKED pieces, biryani / pulao plates as `piece`) and `explodeStockItem(inputs, id, qty)` takes that quantity as a `bigint`; a prepared item with no published recipe returns empty usage, `partial`. **08d takes an A-item's menu cost from 08a `pricePerStockUnit(effectiveMenuPrice(…))` on `CostInputs`' price rows** (08d M-7); `stockItemUnitCost` returns the same value for ingredients and packets and is used by the owner app. ⚠️ v0.4 T-3: **"not configured" = the `inventory` key is absent, or `buildCostInputs` returns no items. Never a whole-key `InventorySnapshotSchema.safeParse`; that schema is for the builder and tests** (08d S2 / §3.3 / m-2 / R-b (2) align at 08d's next version: R-b (2) becomes "`InventorySnapshotSchema` is exported for tests"). `buildCostInputs` ignores unknown item fields, so 08d's fields need no 08b change; `is_a_item` is sent for every kind (08d decides which prepared items it counts). `inventory.items[]` holds **active** stock items only. MWA ("today's cost") is 08d's and is never mixed into `plateCost` (I12). Memoise `CostInputs` per applied `snapshot_hash` (n-8) |
| 08c / 08d | Coverage by revenue (R39 "unreliable below 95 %") is 08c's, returned with `theoreticalUsage` |

### 4.4 Story → slice map
08b: recipes (by piece, weight or volume, and batch), cost engine, plate cost, coverage by count, `require_recipe_for_menu` (constant `warn`), snapshot `inventory` key, explosion functions, imperial built-in units. 08c / 08d as 08a §4.4.

### 4.5 Changes to other specs (R26) — applied at approval; version numbers = next free at approval (08b merges before 08d)

| Row | Target → section | Change | Why |
|---|---|---|---|
| P-1 | **08a part of this file** I11, §4.3, §6.0 bump column, §6.3 PATCH, §6.5–§6.7 counts; 08a tests **#9, #25, #28, #31, #35** | I11 replaced by B16: unit POST 7 → **9**; price POST every-branch 9 → **11**, branch 10 → **11** (+1, one branch); yield POST 7 → **9** (08a tests #28, #31, #35); stock-item PATCH of `kind` / `code` / `cost_category` / `is_a_item` bumps every branch; test #9 ("no bump … = bump path − 2") becomes "bumps every branch"; **test #25** (`inventory-filter.int.test.ts` `:31`–`:52`, `:78`–`:85`, `:213`, `:250`): top-level keys gain `inventory`, builder count 23 → **28**, and "ingredient / packet items leave the snapshot byte for byte the same" is inverted to "they change `inventory.items[]` and bump" (⚠️ v0.2 M-12; ⚠️ v0.3 N-7) | B16 |
| P-2 | **08a part** R4 (stock-item PATCH merged rules) | `kind` change of a stock item that owns a non-archived recipe → `409 CONFIG_IN_USE { used_by: { entity: 'recipe', ids } }`, checked with R4's drawers read's statement (+1 read of `recipes` when `kind` changes) (⚠️ v0.2 M-4) | B17 |
| P-3 | **08a part** I3, I4 name rule, §4.2, test **#1** | ⚠️ v0.3 owner ruling: `BUILTIN_UNITS` gains **`lb`** = 45 359 237 / 100 000 g and **`oz`** = 45 359 237 / 1 600 000 g (exact; built-ins are domain constants, not DB rows, so `stock_item_units`' `factor_den ≤ 10^6` does not bind them); I4: `lb` / `oz` cannot be an item unit on a g item (they resolve already) and may be on a piece item; test #1 adds both, in numbers (⚠️ v0.4 t-8 b): "Rs 1 000 per lb → per g = 1 000 × 100 × 100 000 / 45 359 237 minor" (⚠️ v1.0 f-3: × 100 restored, as test 1); ⚠️ v0.4 t-8 (a): an existing item unit named `lb` / `oz` (allowed before P-3) keeps resolving with the owner's own factor (I5 step 2: item unit before built-in) — no migration; no gallon | owner |
| A-2′ | 01a → next, S8, S26, §6 write script | 08a's no-bump exception (A-2) removed; ⚠️ markers updated | B16 |
| A-3 | 01a §4 snapshot, S28 | Optional `inventory` key in schema 4, `z.unknown().optional()` on the hub schema; typed schema exported separately (§5.3) | B15 |
| A-4 | 01a builder / sync bounds (⚠️ v0.2 M-12 full list; ⚠️ v0.3 N-7 corrected) | builder `≤ 23` → **`≤ 28`** (`builder.int.test.ts:395`, `:384`; and 08a #25, row P-1); `snapshot-v4.int.test.ts` constants; config-only `200` ≤ 28 → **≤ 33** (`sync-config.int.test.ts:58`, `sync-gzip-e2e.int.test.ts:166`); with directory ≤ 35 → **≤ 40** (`sync-gzip-e2e.int.test.ts:84`, `:149`); gzip e2e fixture gains the key (m-15) | B15 |
| A-5 | 01a §5.2 `config_audit` | entities + `recipe`, `recipe_version`; action + `publish` | B1 |
| A-6 | 01a migrations (MD-3 / AD-9 pattern) | `0019_recipes.sql` ends with `UPDATE branches SET config_version = config_version + 1` (every branch; release delivery of the key) (⚠️ v0.2 M-1) | B16 |
| B-x | **01b** → next, §4.4 row 6 | sync `200` bound with the directory ≤ 35 → **≤ 40** (written by 01a v2.7 R-32) (⚠️ v0.2 M-12) | B15 |
| C-11 | 01c → next, §6.8 R2 | archive of a stock item used by a non-archived recipe's draft / published line, or `stock_unit` change while a non-archived published line freezes it **or while it owns a non-archived recipe** (⚠️ v0.3 N-1 b) → `409 CONFIG_IN_USE { used_by: { entity: 'recipe', ids } }`; +1 statement (one read of `recipe_lines` ∪ `recipes`) only when archiving or changing `stock_unit` | B17 |
| C-12 | 01c §8 (menu page) | "No recipe" badge from `GET /v1/admin/recipes` (client only) | B14 |
| C-13 | 01c §9 | `409 CONFIG_IN_USE` `used_by.entity: 'recipe'` (⚠️ v0.2 M-12) | B17 |
| C-14 | 01c §6.5 | `sale_unit` change of an item that owns a non-archived recipe → `409 CONFIG_IN_USE { used_by: { entity: 'recipe', ids } }`; +1 statement only when `sale_unit` changes (⚠️ v0.2 M-4) | B17 |
| C-15 | 01c §6.12 | a plain option that owns a non-archived recipe cannot gain a `linked_item_id` → same `409`; +1 statement only when an option becomes linked (⚠️ v0.2 M-4) | B17 |
| C-16 | 01c §6 global lock-order table (⚠️ v0.3 N-7) | rows **0** "tenant publish lock `pg_advisory_xact_lock(8020, hashtext(tenant_id))` (08b)" and **0.5** "`recipes` `FOR UPDATE` (08b)" before kind 1, with the note: no 01c write takes them; 01c writes read `recipes` / `recipe_lines` without a lock (B17). 01a S8 lists no lock kinds — no 01a row | §6 |
| F-1 | Foundation v1.16 §6.2 (append, no bump) and `@pos/domain/src/errors.ts` | `RECIPE_NOT_FOUND` (404) | §6 |
| R-x | README | module map row 08b; R39 slice status (08a R-1 pattern) | — |
| — | 03a / engine, 02b, hub commands | **No change.** The hub stores the body; nothing reads `inventory` until 08c | B15 |

---

## §5. Data model

### 5.1 Cloud — `0019_recipes.sql` (expand; ends with the release bump)

```sql
CREATE TABLE recipes (                                             -- B1: one per owner, ever
  tenant_id TEXT NOT NULL REFERENCES tenants, recipe_id TEXT NOT NULL,     -- ULID
  owner_type TEXT NOT NULL CHECK (owner_type IN ('menu_item','modifier_option','stock_item')),
  owner_id TEXT NOT NULL,                                          -- polymorphic: checked by the service (B2)
  archived_at BIGINT, created_at BIGINT NOT NULL, updated_at BIGINT NOT NULL,
  PRIMARY KEY (tenant_id, recipe_id),
  UNIQUE (tenant_id, owner_type, owner_id));                       -- §3.3 one per owner; B17 owner-edit reads

CREATE TABLE recipe_versions (                                     -- B8
  tenant_id TEXT NOT NULL, recipe_version_id TEXT NOT NULL,        -- ULID
  recipe_id TEXT NOT NULL, version_no INT NOT NULL CHECK (version_no >= 1),
  status TEXT NOT NULL CHECK (status IN ('draft','published','superseded')),
  basis TEXT NOT NULL CHECK (basis IN ('per_unit','per_measure','per_batch')),   -- v0.3: per_kg → per_measure (g or ml)
  base_qty INT CHECK (base_qty BETWEEN 1 AND 1000000),
  batch_yield_qty BIGINT CHECK (batch_yield_qty BETWEEN 1 AND 1000000000),
  CHECK ((basis = 'per_measure') = (base_qty IS NOT NULL)),
  CHECK (basis = 'per_batch' OR batch_yield_qty IS NULL),
  CHECK (status = 'draft' OR basis <> 'per_batch' OR batch_yield_qty IS NOT NULL),
  batch_stock_unit TEXT CHECK (batch_stock_unit IN ('piece','g','ml')),   -- v0.3 N-1: owner's stock_unit frozen with batch_yield_qty
  CHECK ((batch_yield_qty IS NULL) = (batch_stock_unit IS NULL)),
  measure_unit TEXT CHECK (measure_unit IN ('g','ml')),                -- v0.4 T-2: owner's sale_unit frozen on a per_measure version
  CHECK ((basis = 'per_measure') = (measure_unit IS NOT NULL)),
  misc_allowance_bp INT NOT NULL DEFAULT 500 CHECK (misc_allowance_bp BETWEEN 0 AND 5000),
  created_by TEXT NOT NULL, created_at BIGINT NOT NULL, updated_at BIGINT NOT NULL,
  published_by TEXT, published_at BIGINT,
  CHECK ((status = 'draft') = (published_at IS NULL)),
  PRIMARY KEY (tenant_id, recipe_version_id),
  UNIQUE (tenant_id, recipe_id, version_no),
  FOREIGN KEY (tenant_id, recipe_id) REFERENCES recipes,
  FOREIGN KEY (tenant_id, created_by) REFERENCES owner_users (tenant_id, user_id),
  FOREIGN KEY (tenant_id, published_by) REFERENCES owner_users (tenant_id, user_id));
CREATE UNIQUE INDEX recipe_versions_one_draft ON recipe_versions (tenant_id, recipe_id) WHERE status = 'draft';
CREATE UNIQUE INDEX recipe_versions_one_published ON recipe_versions (tenant_id, recipe_id) WHERE status = 'published';
CREATE INDEX recipe_versions_recent ON recipe_versions (tenant_id, recipe_id, published_at DESC, recipe_version_id DESC)
  WHERE status IN ('published','superseded');                      -- B15 (e) published + 3 superseded; §6.2 history

CREATE TABLE recipe_lines (                                        -- B4
  tenant_id TEXT NOT NULL, recipe_version_id TEXT NOT NULL, line_no INT NOT NULL CHECK (line_no BETWEEN 1 AND 60),
  stock_item_id TEXT NOT NULL,
  unit_name TEXT NOT NULL,                                         -- as entered; resolved by resolveUnit at save
  entered_num BIGINT NOT NULL CHECK (entered_num <> 0), entered_den BIGINT NOT NULL CHECK (entered_den >= 1),
  stock_qty_num BIGINT NOT NULL CHECK (stock_qty_num <> 0 AND abs(stock_qty_num) <= 1000000000000000),
  stock_qty_den BIGINT NOT NULL CHECK (stock_qty_den >= 1),
  stock_unit TEXT NOT NULL CHECK (stock_unit IN ('piece','g','ml')),   -- frozen at save (B4)
  CHECK (sign(entered_num) = sign(stock_qty_num)),
  qty_basis TEXT NOT NULL CHECK (qty_basis IN ('AP','EP')),
  PRIMARY KEY (tenant_id, recipe_version_id, line_no),
  UNIQUE (tenant_id, recipe_version_id, stock_item_id),
  FOREIGN KEY (tenant_id, recipe_version_id) REFERENCES recipe_versions,
  FOREIGN KEY (tenant_id, stock_item_id) REFERENCES stock_items);
CREATE INDEX recipe_lines_stock_item ON recipe_lines (tenant_id, stock_item_id);   -- B17 in-use read

-- config_audit entity / action CHECKs widen (row A-5): live lists re-read first (01b D-5).
-- ⚠️ v0.2 M-1 (row A-6): release delivery of the inventory key, as 0017 (01a MD-3) and 0012 (AD-9).
UPDATE branches SET config_version = config_version + 1;
```

Published content is append-only in the service: no statement updates `recipe_lines` of a non-draft version or a non-draft version's fields except `status` (published → superseded). Draft lines are replaced (delete + insert) inside the draft save.

### 5.2 Hub
No migration, no event, no projection. The snapshot body (with `inventory`) is stored and hashed as today.

### 5.3 Snapshot `inventory` key — `InventorySnapshotSchema` (`packages/events/src/config.ts`, exported; the V4 hub schema has `inventory: z.unknown().optional()`)

```ts
inventory?: {
  items: { stock_item_id: string; kind: 'prepared'|'ingredient'|'packet'; name: string; code: string|null;
           stock_unit: 'piece'|'g'|'ml'; cost_category: string; is_a_item: boolean;
           must_weigh_on_receipt?: boolean; track_piece_count?: boolean }[];   // active only; ⚠️ Changed by 08d v1.0 (R-b, Part D S17 / 01c C-1): two optional fields, emitted by the builder, read by 08d (buildCostInputs ignores them)
  units: { stock_item_id: string; unit_name: string; factor_num: string; factor_den: string }[];   // m-16
  prices: { price_id: string; stock_item_id: string; branch_id: string|null; kind: 'manual'|'market_rate';
            unit_name: string; stock_unit: 'piece'|'g'|'ml';                // v0.3 n-1: PriceRow needs both
            price_minor: string; stock_qty_num: string; stock_qty_den: string;
            created_at: number; valid_until_at: number|null }[];          // B15 (a) non-dominated rows; buildCostInputs replaces created_at by its per-item rank (v0.4 t-1)
  yields: { stock_item_id: string; yield_bp: number }[];
  recipes: { recipe_version_id: string; status: 'published'|'superseded';
             owner_type: 'menu_item'|'modifier_option'|'stock_item'; owner_id: string;
             basis: 'per_unit'|'per_measure'|'per_batch'; base_qty: number|null; measure_unit: 'g'|'ml'|null;   // v0.4 T-2
             recipe_archived: boolean;                                                                      // v0.4 t-7 b
             batch_yield_qty: string|null; batch_stock_unit: 'piece'|'g'|'ml'|null;   // v0.3 N-1
             misc_allowance_bp: number; published_at: number;
             lines: { stock_item_id: string; stock_qty_num: string; stock_qty_den: string;
                      stock_unit: 'piece'|'g'|'ml'; qty_basis: 'AP'|'EP' }[] }[];  // v0.3 N-1: frozen unit
  // v0.3 N-4: no object is .strict(); v0.4 t-5: buildCostInputs parses with InventoryElementsLenient (enum-like fields as strings)
}
```

**Order (⚠️ v0.2 m-1), sorted in JS by code point:** `items` by `stock_item_id`; `units` by (`stock_item_id`, `unit_name`); `prices` by `price_id`; `yields` by `stock_item_id`; `recipes` by `recipe_version_id`; `lines` by `line_no`. **Builder: 5 statements** (items; units `DISTINCT ON (stock_item_id, unit_name)` over the current base; prices — **`selectSnapshotPrices(db, branchId)`**, the dominance rule as one window query with **no `now`** (⚠️ v0.3 N-3; not 08a's `selectPriceCandidates`); yields `DISTINCT ON`; versions with `json_agg(lines ORDER BY line_no)`, `ROW_NUMBER() ≤ 4` per recipe over published + superseded, owner filter of B15 (e), **archived recipes included** with `recipe_archived`, ⚠️ v0.4 t-7 b — same statement, so still 5). After building, `InventorySnapshotSchema.safeParse(key)`; failure → log `inventory_key_invalid` and send the key as built (B15 c, N-4).

### 5.4 Wires (`packages/events/src/admin/recipes.ts`)
`RecipeSummaryWire { recipe_id, owner_type, owner_id, owner_name, owner_archived, archived, has_draft, published: { recipe_version_id, version_no, published_at } | null, plate_cost: CostWire }`; `CostWire { status: 'costed'|'partial'|'no_recipe', minor: string | null, unknown_items: string[] }` (`minor` rounded once, half away from zero; `null` for `no_recipe` or when `known` is false, ⚠️ v0.4 t-6); `RecipeVersionWire { recipe_version_id, version_no, status, basis, base_qty, measure_unit /* v0.4 T-2 */, batch_yield_qty: string | null, batch_stock_unit, misc_allowance_bp, lines: RecipeLineWire[], cost: CostWire, warnings: { code, line_no? }[], created_by_name, published_by_name, published_at, version }` (`version` for `expected_version`, V13); `RecipeLineWire { line_no, stock_item_id, stock_item_name, kind, unit_name, qty: string, qty_basis, line_cost: CostWire }`; `CoverageWire { items_total, items_with_recipe, pct_bp }`.

---

## §6. Endpoints

Owner routes (JWT, tenant guard, password guard, C4 order). Every route is tenant-wide (`assertTenantWide` / `coversEveryBranch`; one owner covers every branch, 01b B8, 08a I10). `branch_id?` query for costs: C2 assert before SQL; absent = every-branch prices only. Shared failures as 08a §6. Every route in `route-cases.ts` (C7).

**Cost context (⚠️ v0.2 M-13)** = **5 tenant-wide reads**, run once per request and reused by every cost in the response: active stock items; current item units; price rows (08a's `selectPriceCandidates`, `inventory/repository.ts`, for `branch_id` and every branch — time-filtered, fine for a response at `now`; ⚠️ v0.3 N-3); active yields; every non-archived recipe's published version with lines (`json_agg`). The publish graph read **is** the fifth read. (The cost context stays non-archived: the owner app costs live recipes; only the snapshot carries archived recipes' versions, t-7 b.)

**Lock order (⚠️ v0.2 M-14, B-1)** for 08b writes:

| # | Kind | Taken by |
|---|---|---|
| 0 | tenant publish lock `pg_advisory_xact_lock(8020, hashtext(tenant_id))` (8020 = 08b's advisory namespace) | §6.5 publish; §6.6 **every `PATCH` with `archived: false`**, whatever the row turns out to be (⚠️ v0.3 N-2) — before any row lock and before the graph read |
| 0.5 | `recipes` (`FOR UPDATE`) | §6.4, §6.5, §6.6 target |
| 1 | the option's `modifier_groups` row (`FOR SHARE`) — an option owner is read under its group | §6.3, §6.4 (⚠️ v0.4 T-1), §6.5, §6.6 restore when the owner is a `modifier_option` |
| 4 | `menu_items` (`FOR SHARE`) | §6.3, §6.4 (⚠️ v0.4 T-1), §6.5, §6.6 restore when the owner is a `menu_item` |
| 5 | `stock_items` (`FOR SHARE`): the owner (if a stock item) **and** the line stock items in **one** `= ANY` statement, id order | §6.3, §6.4, §6.5, §6.6 restore |
| 10 | `branches` (bump) | §6.5, §6.6 when they bump |

This table is copied into 01c §6's global table as kinds 0 and 0.5 (row C-16, ⚠️ v0.3 N-7). No 01a / 01c / 08a write locks `recipes` or the advisory key (B17's checks read `recipes` / `recipe_lines` without a lock), so 08b's kinds 0 and 0.5 before 01c's kinds 1–10 create no cycle. A B17 owner-edit check (C-14, C-15, P-2) races a recipe create only through the owner row (create takes it `FOR SHARE`, the 01c / 08a write `FOR UPDATE`): one serialises behind the other, and the second sees the first's commit (READ COMMITTED read after its lock).

| § | Route | Audit | Bump |
|---|---|---|---|
| 6.1 | `GET /v1/admin/recipes` | — | — |
| 6.2 | `GET /v1/admin/recipes/:recipe_id` | — | — |
| 6.3 | `POST /v1/admin/recipes` (Idempotency-Key) | `recipe` / `create`, `recipe_version` / `create` (2 rows, one insert) | none |
| 6.4 | `PUT /v1/admin/recipes/:recipe_id/draft` | `recipe_version` / `create` or `update` | none |
| 6.5 | `POST /v1/admin/recipes/:recipe_id/publish` | `recipe_version` / `publish` (new) + `recipe_version` / `update` (superseded, when one existed) + `recipe` / `restore` (when the recipe was archived, ⚠️ v0.4 T-1) — one insert | every branch |
| 6.6 | `PATCH /v1/admin/recipes/:recipe_id` | `recipe` / `archive`, `restore` | every branch when the recipe has a published version |

#### 6.1 `GET /v1/admin/recipes` — Recipes page and coverage
Query `branch_id?`, `filter? ∈ all | missing | partial`. Response `{ can_edit_tenant, coverage: CoverageWire, rows: RecipeSummaryWire[] }` (⚠️ v0.3 n-10: no `setting` field; the client hard-codes `warn`): one row per **active** sellable menu item, active plain option and active `prepared` stock item (with or without recipe), plus archived owners that have a recipe. Order: owner kind (menu items, options, stock items), then `lower(name)`, id. **9 fixed statements:** coversEveryBranch, menu items, plain options, recipes (all, with draft / published flags) + cost context 5. The cost context's stock-items read takes `kind = 'prepared' OR archived_at IS NULL`, so it doubles as the prepared-owner list **including archived prepared owners** (⚠️ v0.3 n-3; same statement; cost uses only active rows).

#### 6.2 `GET /v1/admin/recipes/:recipe_id`
Response `{ can_edit_tenant, recipe: RecipeSummaryWire, draft: RecipeVersionWire | null, published: RecipeVersionWire | null, history: [{ recipe_version_id, version_no, status, published_at, published_by_name }] (≤ 50) }`. **11 fixed:** coversEveryBranch, recipe, owner row, versions (≤ 50), draft with lines (`json_agg`), owner names (`= ANY`) + cost context 5. Errors `404 RECIPE_NOT_FOUND`, `404 BRANCH_NOT_FOUND`.

#### 6.3 `POST /v1/admin/recipes` (Idempotency-Key)
Body `{ owner_type, owner_id }`. Script: validate → `BEGIN` → key → tenant-wide → owner read `FOR SHARE` (kind 1 group for an option, 4, or 5) → B2 checks → `INSERT INTO recipes … ON CONFLICT (tenant_id, owner_type, owner_id) DO NOTHING RETURNING recipe_id` → **0 rows**: read the existing recipe's id and answer `409 CONFIG_IN_USE { used_by: { entity: 'recipe', ids: [existing] } }` (the transaction is not aborted, so the read works; ⚠️ v0.3 n-2) → insert draft v1 (basis, `base_qty` 1 000 and `measure_unit` from the owner row read above, B3; no lines; ⚠️ v1.0 f-4) → audit (2 rows) → key response → prune → `COMMIT`. `201 { data: { recipe: RecipeSummaryWire, draft: RecipeVersionWire } }`. **8 statements**; ⚠️ v0.4 t-2: the conflict path **7** (key, tenant-wide, owner, insert 0 rows, existing-id read, stored `409` key response, prune — no draft insert, no audit).

| Edge | Answer |
|---|---|
| "Paye Half" (piece) | draft `per_unit` |
| "Chicken karahi by weight" (g) | draft `per_measure`, `base_qty 1000` (per kg), `measure_unit: 'g'` (⚠️ v1.0 f-4) |
| "Lassi by volume" (ml) | draft `per_measure`, `base_qty 1000` (per litre), `measure_unit: 'ml'` (⚠️ v0.3 owner ruling; v1.0 f-4) |
| "BIRYANI-COOKED" (prepared, `piece` = plate) | `per_batch`; `batch_yield_qty` = plates per deg (⚠️ v0.3 owner ruling) |
| PAYE-COOKED (prepared) | `per_batch`, `batch_yield_qty` null until set |
| TP-1 (packet) or raw beef (ingredient) | `422 wrong_kind` |
| Linked option "Extra naan" | `422 linked_option` |
| Second recipe for the same owner | `409 CONFIG_IN_USE { used_by: { entity: 'recipe', ids: [existing] } }` |
| Retry with the same key | stored `201` replayed |

#### 6.4 `PUT /v1/admin/recipes/:recipe_id/draft`
Body `{ expected_version: string | null, base_qty?, batch_yield_qty?, misc_allowance_bp?, lines: [{ stock_item_id, unit_name, qty, qty_basis? }] }` (`null` = no draft exists; creates version `max + 1`). Script: validate → `BEGIN` → tenant-wide → lock recipe `FOR UPDATE` (`404 RECIPE_NOT_FOUND`; ⚠️ v0.4 T-1: an **archived** recipe is accepted) → `afterRecipeLock` hook → draft read (`409 CONFIG_STALE`) → ⚠️ v0.4 t-4 / T-1: **owner row** `FOR SHARE` (kind 1 group for an option, kind 4 for a menu item) → the owner (if a stock item) + line stock items `FOR SHARE` (kind 5, one `= ANY`, id order; `not_found` / `archived`) → derive `basis`, `measure_unit`, `batch_stock_unit` from the locked owner (B3) → basis / negative checks (`422`, m-7) → their item units → their active yields (M-7 default) → `resolveUnit` per line on the locked `stock_unit`, freeze, range check → upsert draft version → delete draft lines → insert lines (one multi-row) → audit → `COMMIT`. `200 { data: { draft: RecipeVersionWire } }` with B6 warnings and the draft's cost. ⚠️ v0.4 T-1 / t-4: **17 statements** (**16** for a stock-item owner): 11 for the write (tenant-wide, lock, draft read, owner row — none for a stock-item owner, read with the line stock items —, stock items, units, yields, upsert, delete, insert, audit) + 6 for the response (owner names **joined with the owner row** — its `sale_unit` for `main_line_off`, ⚠️ v0.3 n-4 — + cost context 5). No bump. A `per_batch` draft freezes `batch_stock_unit` = the owner's `stock_unit` with `batch_yield_qty`; a `per_measure` draft freezes `measure_unit` = the owner's `sale_unit` (⚠️ v0.4 T-2); both from the **locked** owner row.

| Edge | Answer |
|---|---|
| "Tawa piece": beef 250 g (beef has a yield), TP-1 15 g, oil 20 ml, onion 30 g (no yield), makhan 10 g (no yield) | `200`; beef EP; onion, oil and makhan AP, each with `no_yield_defaulted_ap` (⚠️ v0.3 n-4: makhan too); TP-1 AP |
| Explicit EP on onion with no yield | `200`; warning; cost `partial` (D9) |
| Line `ghee 0.92 l` on ghee in g with `l` = 920 g | frozen 846.4 g = 4232 / 5 |
| Line `-30 g onion` on plain option "No onion" | `200` |
| Negative on a menu-item recipe | `422 negative_not_option` |
| `batch_yield_qty` on a `per_unit` recipe | `422 basis_mismatch` |
| Same stock item twice | `400` |
| Stale tab | `409 CONFIG_STALE` |
| ⚠️ v0.4 T-1: draft on an **archived** "Chicken karahi" whose `sale_unit` changed piece → g, with `base_qty: 1000` | `200`; basis `per_measure`, `measure_unit: 'g'` (derived from the locked owner) |
| Same, still sending a piece-only recipe without `base_qty` | `422 { field: 'base_qty', reason: 'basis_mismatch' }` (the derived basis needs it) |

#### 6.5 `POST /v1/admin/recipes/:recipe_id/publish`
Body `{ expected_version }`. Script: validate → `BEGIN` → tenant-wide → **publish lock (kind 0)** → `afterPublishLock` hook → lock recipe `FOR UPDATE` (⚠️ v0.4 T-1: an archived recipe is accepted; it is un-archived below when every check passes) → draft with lines (`409 CONFIG_STALE` when none / stale) → owner row `FOR SHARE` (kind 1 / 4; a stock-item owner is read in the next statement) → owner (if stock item) + line stock items `FOR SHARE` (kind 5, one statement) → **graph read** (cost-context read 5: every non-archived published version with lines) → B6 (basis and `measure_unit` vs current owner, yield, archived lines, frozen units, empty, cycle / depth over the whole graph with this version in place — the graph read covers non-archived recipes, and this recipe's own new version is placed in it whether the recipe was archived or not) → old published → `superseded` → draft → `published` (`published_at = now`) → ⚠️ v0.4 T-1: **when the recipe was archived: `UPDATE recipes SET archived_at = NULL`** → audit (1, 2 or 3 rows, one insert: + `recipe` / `restore`) → bump every branch (2) → `COMMIT`. `200 { data: { published: RecipeVersionWire } }`. **Statements (exact):** write = tenant-wide, publish lock, recipe lock, draft with lines, owner row (menu item, or the option's group; none for a stock-item owner, which is read with the line stock items), stock items, graph, supersede, publish, audit, bump 2 = **12** (**11** for a stock-item owner); response = owner names + stock items, units, prices, yields of the cost context (its versions read is the graph read) = **5**. Total **17**, **16** for a stock-item owner; −1 each when no published version existed (no supersede): **16 / 15**; ⚠️ v0.4 T-1: **+1** each when the recipe was archived (the un-archive update): **18 / 17 / 17 / 16**.

| Edge | Answer |
|---|---|
| PAYE-COOKED batch: 40 paye AP (kg via peti), ghee, onion, adrak-lehsan, 2 × PY-1 (packet, AP), yield 160 pieces | `200`; cost per piece = batch cost ÷ 160 (no misc on the batch when used as a line, B5) |
| PAYE-COOKED uses QEEMA-COOKED which uses PAYE-COOKED | `422 cycle` |
| Menu item → A → B → C → D (prepared) | `422 too_deep` |
| Publishing C (C → D) where M → A → B → C already exists | `422 too_deep` (the whole graph is checked, M-3) |
| Two tabs publish PAYE-COOKED (→ QEEMA) and QEEMA-COOKED (→ PAYE) at once | one `200`, the other waits on the publish lock and then `422 cycle` (test 16) |
| Option "Spicy" with no lines | `200`, costs 0, `costed` (M-6) |
| `per_measure` with no main AP line near `base_qty` | `200` with warning `main_line_off` (R7) |
| PAYE-COOKED's `stock_unit` changed (g ≠ frozen `batch_stock_unit` piece) | `422 { field: 'batch_yield_qty', reason: 'unit_changed' }` (⚠️ v0.3 N-1; normally refused earlier by C-11) |
| Line stock item's unit changed since the draft save | `422 unit_changed` |
| Publish twice with the same version | second `409 CONFIG_STALE` |
| ⚠️ v0.4 T-1: publish the new `per_measure` draft of the archived "Chicken karahi" (now g) | `200`; recipe active again; one `recipe` / `restore` audit row; bump every branch; the old per_unit version is `superseded` (it stays in the snapshot for old lines, B15 e) |
| ⚠️ v0.4 T-2: publish a `per_measure` draft frozen at `g` after the owner moved g → ml (archived path) | `422 basis_mismatch` — save the draft again (it re-derives `ml`) and publish |

#### 6.6 `PATCH /v1/admin/recipes/:recipe_id`
Body `{ expected_version, archived }` (recipe-level version, V13; R7: no `visibility_scope`).

- **`archived: true`** (archive): validate → `BEGIN` → tenant-wide → lock recipe `FOR UPDATE` (`404`) → version (`409 CONFIG_STALE`) → already archived: no-op `200`, no audit, no bump (**2**) → write → audit → bump 2 when it has a published version = **6** (4 without). Archiving never breaks the graph (it only removes nodes), so it takes no publish lock.
- **`archived: false`** (restore, ⚠️ v0.3 N-2): validate → `BEGIN` → tenant-wide → **publish lock (kind 0) first, always** — before the recipe lock, whatever the row turns out to be (the request cannot know whether it is a restore with a published version until it reads the row, and reading it under kind 0.5 first would invert 0 → 0.5) → `afterPublishLock` → lock recipe `FOR UPDATE` (`404`) → version (`409 CONFIG_STALE`) → already active: no-op `200` (**3**: tenant-wide, lock 0, recipe) → no published version: write → audit (**5**) → with a published version (⚠️ v0.3 N-1, **every** B6 check, not only the graph): graph read (the tenant's non-archived published graph **plus this recipe's published version with its lines**, one statement) → owner row `FOR SHARE` (kind 1 group for an option, 4 for a menu item; none for a stock-item owner) → owner (if stock item) + line stock items `FOR SHARE` (kind 5, one statement) → checks on the locked rows: basis vs the owner's current `sale_unit` / kind and a `per_measure` version's `measure_unit` vs the current `sale_unit` (`basis_mismatch`, ⚠️ v0.4 T-2), plain option (`linked_option`), `prepared` owner (`wrong_kind`), lines active (`archived`), frozen line `stock_unit` = current and `batch_stock_unit` = the owner's current (`unit_changed`), cycle / depth over the whole graph with the recipe back (`cycle` / `too_deep`) → `422 { field: 'archived', reason, hint: 'new_draft' }`, nothing written (⚠️ v0.4 T-1: the way forward is a new draft and a publish, §6.4 / §6.5) → write → audit → bump 2 = **10** (**9** for a stock-item owner).

An owner-archived recipe may be restored (the owner stays archived; its checks still run against the owner row). The graph read before the row locks is safe: kind 0 excludes every concurrent publish and restore, and every check that can change under a concurrent 01c / 08a write reads a row locked here.

| Edge | Answer |
|---|---|
| "Chicken karahi" (piece) recipe archived → item `sale_unit` → g → restore | `422 { field: 'archived', reason: 'basis_mismatch', hint: 'new_draft' }` (N-1 a); ⚠️ v0.4 T-1: then `PUT …/draft` (per_measure, g) `200` → publish `200`, recipe active again |
| ⚠️ v0.4 T-2: "Lassi" `per_measure` at g archived → `sale_unit` g → ml → restore | `422 basis_mismatch` (frozen `measure_unit` g ≠ ml) |
| Plain option "Spicy" archived → made linked → restore | `422 linked_option` |
| "Tawa piece" archived → ghee `stock_unit` ml → g → restore | `422 unit_changed` (N-1 c) |
| PAYE-COOKED archived → its `stock_unit` piece → g → restore | `422 unit_changed` (frozen `batch_stock_unit`) |
| Restore ∥ publish of the same recipe (two tabs) | serial on kind 0: one commits, the other sees it (`409 CONFIG_STALE` or the checks against the new state); never `40P01` (test 37) |
| Restore that closes a cycle ∥ a publish that closes it the other way | exactly one `422 cycle` (test 38) |

---

## §7. Cross-cutting
Logging as 08a AD-11 (no explicit write log). Performance: tens of menu items, a few hundred lines; the cost context is 5 reads; owner pages < 300 ms p95 locally. **Snapshot growth** (⚠️ v0.2 m-15): measured, not guessed — the S48 gzip e2e fixture (5 000 items) gains an inventory key with 200 stock items, 30 days of daily market rates (dominance keeps ~1–2 rows per item), 300 recipes × 4 versions; the test asserts the gzip size bound of S48 and the statement bound. Risks: (1) partial costs read as real — the `partial` badge and "unknown items" always show; (2) a wrong recipe quantity skews everything — the editor shows each line's cost and the plate cost live; (3) the no-yield AP default hides a forgotten test cut — the `no_yield_defaulted_ap` warning shows on each such line.

---

## §8. Client contract (owner app)
1. **Recipes page** (new `features/owner/recipes/RecipeList.tsx`): coverage line ("38 of 52 items have a recipe — 73 %"), filter All / Missing / Partial, rows grouped Menu items · Options · Prepared, each with **Plate cost (menu cost)** (`CostWire`: "Rs 412", "Rs 380 · partial", "No cost yet · partial", "No recipe"), branch picker.
2. **Recipe editor** (`RecipeEditor.tsx`): owner header, basis fields per §3.2 (batch yield "makes 160 piece" / "makes 40 plates"; `per_measure` shown as "per kg" or "per litre" from the sale unit, ⚠️ v0.3), misc allowance %, line table (stock item search across kinds, quantity + unit pick-list from `resolveUnit`-accepted units, AP / EP toggle showing the derived default), live line cost and plate cost, warnings, **Save draft** / **Publish** / history.
3. **Menu page badge** (01c item list): "No recipe" on every active item without a published recipe (data from §6.1, C-12; 9 statements accepted for the pilot, m-17).
4. Labels per 08a I12. Urdu strings to the urdu-todo list.
5. 01c / 08a forms show the B17 `409 { entity: 'recipe' }` text with a link to the recipe ("archive the recipe first").

---

## §9. Error catalogue additions
New code **`RECIPE_NOT_FOUND`** (404). New `details`: `422 CONFIG_REFERENCE_INVALID` reasons (also with `field: 'archived'` on restore, ⚠️ v0.3 N-1) `linked_option`, `basis_mismatch`, `negative_not_option`, `batch_yield_missing`, `unit_changed`, `cycle`, `too_deep`, `empty`, `qty_out_of_range`, and on restore `hint: 'new_draft'` (⚠️ v0.4 T-1) (and existing `not_found`, `archived`, `not_convertible`, `wrong_kind` on new fields); `409 CONFIG_IN_USE` `used_by.entity: 'recipe'`.

---

## §10. Tests

### 10.1 Pure (`packages/domain/src/inventory/costing.test.ts`)
| # | Case |
|---|---|
| 1 | Line cost: beef 250 g EP, Rs 1,500 / kg, yield 7 120 → exact fraction; AP line with no yield divides by 1; ⚠️ v0.4 t-8: a beef price of Rs 1 000 per `lb` (P-3) → per g = 1 000 × 100 × 100 000 / 45 359 237 minor (exact fraction); an existing item unit named `lb` keeps its own factor |
| 2 | Missing price → line unknown, `partial`, value = known lines; EP ingredient line with no yield → `partial` (never yield 1); EP on packet / prepared → no division; all lines unknown → `minor: null`; ⚠️ v0.3 N-1: a line whose frozen `stock_unit` ≠ the item's current one → unknown (never re-read in the new unit); a batch whose `batch_stock_unit` ≠ the owner's → `partial`; ⚠️ v0.4 T-2: a `per_measure` recipe frozen at `g` on an `ml` line → unknown, `partial`; a `per_unit` recipe on a g line → `partial`; ⚠️ v0.4 t-6: an empty "Spicy" option → `known: true`, value 0; every line unknown → `known: false`; `stockItemUnitCost`: ingredient = 08a `pricePerStockUnit(effectiveMenuPrice(…))` (`source: 'menu'`), prepared with recipe → `source: 'recipe'`, none → `null` |
| 3 | Misc 500 bp at the top recipe only (owner ruling OQ-4): Paye Half = (200 + 20) × 1.05 = Rs 231, not 241.50 (B5); `explodeUsage` never applies it |
| 4 | Produced item: PAYE-COOKED batch cost ÷ 160 pieces; "Paye Half" uses it; a `partial` batch makes Paye Half `partial`; packet costs by menu price |
| 5 | `per_measure`: karahi recipe for 1 000 g, sale 1 250 g → × 5/4; **lassi recipe for 1 000 ml, sale 300 ml → × 3/10** (⚠️ v0.3); option on a g / ml parent costs once per line; on a piece parent × parent qty (`childQuantity`, bigint → number at the boundary) |
| 6 | ⚠️ v0.3 N-5: `dealCost` over part results: one part `no_recipe` + others costed → `partial`; every part `no_recipe` → `no_recipe`; all costed → `costed`; a part line's quantity = part qty × deal qty (2 deals × part qty 2 → `plateCost` called with 4); ⚠️ v0.4 t-3: 2 family deals with a 1 000 g karahi part + plain "No onion" (−30 g) → the option counted × 2 (`deal_qty: 2n`); ⚠️ v0.4 t-6: every part unknown → `known: false` ("No cost yet"); plain option without recipe → +0, `partial`; `recipe_version_ids` returned for item and options |
| 7 | B7 cap in AP stock units after yield: "No onion" −30 g on a parent with 20 g direct onion → −20 g; on a parent with onion only inside QEEMA-COOKED → 0; per parent unit × parent qty; on a `per_measure` parent × `q / base_qty` (⚠️ v0.3 n-6) |
| 8 | `explodeUsage` with per-line version ids: EP → AP by yield; prepared always exploded; packet never; unknown yield → `partial`; a version id absent from inputs → that part `partial`; ⚠️ v1.0 f-2: a karahi line ordered in g whose recorded version is `per_measure` ml → `partial`, nothing exploded |
| 9 | Round once, half away from zero: +0.5 → 1, −0.5 → −1; summing rounded lines never used |
| 10 | **Never throws** (B-1): inputs with a cycle and with depth 4 → `recipeCost`, `plateCost`, `explodeUsage`, `explodeStockItem`, `stockItemUnitCost` return `partial` / `null`; ⚠️ v0.3 N-4: `buildCostInputs` on a key with one element of an unknown `kind` and one malformed price row → `dropped = 1`, the unknown-kind element kept as a string (⚠️ v0.4 t-5: `InventoryElementsLenient`) and treated unknown; every other line costed |
| 11 | `explodeStockItem`: 14n pieces PAYE-COOKED → 14/160 of each batch line in stock units; **6n plates BIRYANI-COOKED (`piece`, batch 40 plates) → 6/40 of rice, chicken, ghee** (⚠️ v0.3 owner ruling); through a prepared sub-item; depth 4 dropped, `partial`; a prepared item with no published recipe → empty usage, `partial` (N-6) |

### 10.2 Cloud routes (`apps/cloud/test/recipes/*.int.test.ts`)
| # | Case |
|---|---|
| 12 | §6.4 edges table; M-7 AP default with `no_yield_defaulted_ap`; frozen ghee quantity; range `422 qty_out_of_range`; ⚠️ v0.4 T-1 / t-4: 17 statements (16 for a stock-item owner); owner read `FOR SHARE` before the line stock items (statement log); `measure_unit` frozen from the locked owner; draft on an archived recipe `200`; stale `409` |
| 13 | §6.3 owner kinds and edges (packet `wrong_kind`; lassi `per_measure` ml with `measure_unit: 'ml'` asserted, ⚠️ v1.0 f-4; biryani `per_batch`); 8 statements; ⚠️ v0.4 t-2: conflict path **7** with `ids: [existing]` read after `ON CONFLICT DO NOTHING`, no audit; 2 audit rows on the normal path; replay |
| 14 | §6.5 publish: `superseded` / `published`; immutability (grep test: no UPDATE of non-draft lines, as 08a #34); 17 / 16 / 16 / 15 statements; ⚠️ v0.4 T-1: 18 / 17 / 17 / 16 on an archived recipe |
| 15 | §6.5 refusals (each reason; ⚠️ v0.4 T-1: an archived recipe is no longer refused; T-2: `measure_unit` ≠ current `sale_unit` → `basis_mismatch`); empty option recipe `200` `costed`; warnings (EP-in-batch, `no_yield_defaulted_ap`, no price, `main_line_off` only when units match) |
| 16 | **B-1 race:** two publishes forming a cycle, both started after `afterPublishLock` holds the first → exactly one `200`, the other `422 cycle`; the published graph is acyclic after both commit |
| 17 | §6.5 bump: every branch +1 |
| 18 | §6.6 archive (6 / 4; no-op 2); restore (⚠️ v0.3 N-1, N-2): kind 0 taken first on every `archived: false` (statement log order); no-op 3; without published 5; with published 10 / 9 (stock-item owner); each §6.6 edge row: `basis_mismatch` after a `sale_unit` change, `linked_option`, `unit_changed` (line and batch), `cycle` (M-3 scenario b); nothing written on a refusal; ⚠️ v0.4 T-1: the refusal carries `hint: 'new_draft'`; T-2: "Lassi" g → ml restore `422 basis_mismatch` |
| 18b | ⚠️ v0.4 T-1: **the way forward**: "Chicken karahi" (piece) with a published recipe → archive → `sale_unit` → g `200` → restore `422` → `PUT …/draft` (`expected_version` = the existing draft's, or `null`) with `base_qty: 1000` → `200` `per_measure`, `measure_unit: 'g'` → publish `200` → recipe active, the per_unit version `superseded`, one `recipe` / `restore` audit row, every branch bumped; a karahi line of 1 250 g is costed from the new version (× 5/4); the race publish-of-archived ∥ C-14 `sale_unit` change → one serialises on the menu item, never a published version whose `measure_unit` ≠ the committed `sale_unit` |
| 19 | §6.1 coverage by count (variants count, options / stock items do not, archived recipes do not); rows incl. an **archived prepared owner** named (n-3); no `setting` field (n-10); 9 statements; `branch_id` foreign `404` |
| 20 | §6.2 detail; 11 statements |
| 21 | Audit rows per route (one per entity); cross-tenant sweep (C7) |
| 22 | B17: C-11 stock-item archive / `stock_unit` with a non-archived line → `409`; **a prepared owner's own `stock_unit` change → `409`** (⚠️ v0.3 N-1 b); archived recipe → `200`; C-14 `sale_unit` change of an owner → `409`; C-15 plain → linked → `409`; P-2 `kind` change of a prepared owner → `409`; each `200` after the recipe is archived — and each such recipe's **restore** then `422` (test 18) |

### 10.3 Snapshot and bump (`apps/cloud/test/config-sync/inventory-key.int.test.ts`)
| # | Case |
|---|---|
| 23 | Key contents for Lake City: active items, current units, non-dominated prices with `unit_name` / `stock_unit` (latest manual; a newer market rate expiring later; a dominated older rate absent), active yields, published + ≤ 3 superseded versions of menu-item / option / prepared owners with `batch_stock_unit` and lines' `stock_unit`; drafts absent; a raw-SQL recipe owned by a packet absent (backstop); the builder's price read has no `now` parameter (N-3); ⚠️ v0.4 t-7 b: an archived recipe's published + superseded versions present with `recipe_archived: true`, and absent from `publishedByOwner` on the hub; ⚠️ v0.4 T-2: `measure_unit` on per_measure versions |
| 24 | Typed `InventorySnapshotSchema` parses every built key; it is not `.strict()` (an extra field on `items[]` parses); a builder output that fails the schema logs `inventory_key_invalid` and the sync still answers `200` with the key (N-4) |
| 25 | Builder ≤ 28; sync config-only ≤ 33, with directory ≤ 40 (01b row); S48 gzip e2e with the key within its size bound |
| 26 | B16: unit / yield / every-branch price POST bump every branch; branch market rate bumps one; draft save, create, archive of a never-published recipe bump none; stock-item PATCH of `is_a_item` bumps (08a #9 updated); 08a #28 / #31 / #35 counts 9 / 11 / 11 / 9; 08a #25 inverted (P-1) |
| 27 | **Hash stability (M-2):** two builds of one version, the second after a market rate's `valid_until_at` → equal hash. **Hub (M-5):** a body whose `inventory` fails the typed schema still applies (`branch_config` updated, no `schema_invalid`); a body without the key parses; **hub clock 10 min behind** the newest manual price's `created_at` → that price is used (n-1); ⚠️ v0.4 t-1: two price rows of one item whose `price_id` order differs from their `created_at` order → the hub picks the same row as 08a I7 on the cloud |
| 27b | ⚠️ v0.3 N-4: a key with one `items[]` row of `kind: 'semi_prepared'` and one malformed `recipes[]` element → every other sale line is costed from it on the hub (`buildCostInputs`, `dropped = 1`) |
| 28 | No hub projection reads the key (grep); engine / 02b suites unchanged |
| 33 | **Release (M-1):** after `0019` migrates, `GET /v1/sync/config` with the pre-migration version returns `200` with `inventory` |

### 10.4 Races (`apps/cloud/test/recipes/races.int.test.ts`, ⚠️ v0.2 M-14)
| # | Case |
|---|---|
| 34 | Draft save ∥ stock-item archive of a line item: `409 { entity: 'recipe' }` or `422 archived`, never both committed |
| 35 | Publish ∥ `stock_unit` change of a line item: `422 unit_changed` or `409 CONFIG_IN_USE`, never a published line with a stale frozen unit |
| 36 | Publish ∥ §6.6 archive of the same recipe: serialised on `recipes`; result is either published-then-archived, or archived-then-published (the recipe is active again, one `recipe` / `restore` audit row; ⚠️ v1.0 f-1); never a published version left on an archived recipe |
| 37 | ⚠️ v0.3 N-2, n-12: restore ∥ publish of the same recipe, both orders (`afterPublishLock` holds one) → serial on kind 0, never `40P01`; restore ∥ a C-14 `sale_unit` change of its owner → either the restore `422 basis_mismatch` or the owner edit `409 CONFIG_IN_USE`, never a restored recipe with a flipped basis |
| 38 | ⚠️ v0.3 N-2: restore of A (A → B) ∥ publish of B (B → A) → exactly one `422 cycle`; the graph is acyclic after both commit |

### 10.5 Client
| # | Case |
|---|---|
| 29 | Recipes page coverage text, filters; `partial` / "No cost yet · partial" (`known: false`, ⚠️ v0.4 t-6) / "No recipe" (never "Rs 0" for a missing cost); restore `422` with `hint: 'new_draft'` shows "Make a new recipe version" (T-1) |
| 30 | Editor: unit pick-list; AP / EP derived default shown; live cost; publish errors mapped |
| 31 | Menu badge "No recipe" |
| 32 | Labels: "Plate cost (menu cost)"; no "today's cost" string; B17 `409` text links the recipe |

### 10.6 Acceptance
| Source | Check | Test |
|---|---|---|
| 08-g0 §7 drill 2: Half paye, tawa piece, anda tikki, 1 kg karahi, paper vs system to Rs 1 | fixtures with the owner's paper figures; `plateCost` rounded = paper | 4, 5, 9 + `[08b drill 2]` (filled when the owner gives the figures, OQ-1) |
| §3.7 validation | B6 | 12, 15, 16, 18, 18b |
| §3.8 formulas | B9, B10 | 1–6 |
| D9 | partial, never 0 | 2, 29 |
| Owner contract | `explodeStockItem`, per-line versions | 8, 11 |

---

## §11. Build order
**Start after `module-08a` merges into `main`** (PR #476; ⚠️ v0.3 m-13: 08a's price POST and its `selectPriceCandidates` must exist — the cost context uses it; the builder does not).
1. Migration `0019_recipes.sql` + audit CHECKs (A-5) + release bump (A-6) — schema test, test 33.
2. `@pos/domain/src/inventory/costing.ts` (+ `dealCost`, `stockItemUnitCost`, element-wise `buildCostInputs`) and 08a's `BUILTIN_UNITS` `lb` / `oz` (P-3, 08a test #1) — tests 1–11.
3. Snapshot: `InventorySnapshotSchema` (not `.strict()`), V4 `inventory: z.unknown().optional()`, builder 5 reads with its **own time-free `selectSnapshotPrices`**, `safeParse` + `inventory_key_invalid` log, bounds (A-3, A-4, B-x), 08a #25 (P-1) — tests 23–25, 27, 27b, 28.
4. Bump rule on 08a routes and stock-item PATCH (P-1, A-2′; 08a #9, #28, #31, #35) — test 26.
5. Recipes module `apps/cloud/src/modules/recipes/`: §6.3, §6.4; hooks `afterRecipeLock`, `afterPublishLock` in `apps/cloud/src/server.ts` `CloudTestHooks` (⚠️ v0.2 m-14) — tests 12, 13.
6. §6.5 publish (lock 0, whole-graph check) — tests 14–17.
7. §6.6 (kind 0 first on restore; every B6 check) — tests 18, 18b, 37, 38.
8. §6.1, §6.2 (cost context) — tests 19, 20.
9. B17 guards: C-11 (incl. prepared owner's `stock_unit`), C-14, C-15, P-2 — test 22.
10. Audit + route cases + races — tests 21, 34–36.
11. Owner app: Recipes page, editor, badge, B17 texts — tests 29–32.

11 tasks, 6 routes: inside the size budget. Spec bumps at approval include C-16 (01c lock table).

---

## §12. DoD, checklist, open questions, deferred

### 12.1 Definition of Done
Tests 1–38, 18b and 27b green; hub, engine, 02b suites unchanged; drill 2 acceptance green with the owner's paper numbers; §4.5 rows applied at the fold into `08_Inventory_Costing_Spec`.

### 12.2 Endpoint checklist
| § | Route | Codes |
|---|---|---|
| 6.1 | GET recipes | 200, 400, 401, 403, 404 |
| 6.2 | GET recipes/:id | 200, 400, 401, 403, 404 |
| 6.3 | POST recipes | 201, 400, 401, 403, 409, 422 |
| 6.4 | PUT …/draft | 200, 400, 401, 403, 404, 409, 422 |
| 6.5 | POST …/publish | 200, 400, 401, 403, 404, 409, 422 |
| 6.6 | PATCH recipes/:id | 200, 400, 401, 403, 404, 409, 422 |

### 12.3 Open questions (owner) — renumbered (⚠️ v0.2 m-19; these are **08b's** OQs, not the module OQ-1 of the header, ⚠️ v0.3 n-9)

| # | Question | Default |
|---|---|---|
| OQ-1 | Drill 2 paper numbers (Half paye, tawa piece, anda tikki, 1 kg karahi): when? They become the acceptance test | Before build task 2 |
| OQ-2 | Snapshot shape: cost **inputs** (B15) rather than precomputed costs | Inputs (v0.1 default, review ✓) |
| OQ-3 | B16: every price / unit / yield write bumps (hub refetch). Fine for one pilot branch? | Yes |
| OQ-4 | B5: misc allowance only at the top recipe of a sale line | **Answered (owner 2026-11-23): top only, once** |
| OQ-5 | B11 / §4.3: 3 superseded versions kept; older → `partial` | **Answered (owner 2026-11-23): yes** |
| OQ-6 | As built in 08a: `displayPer`, `reduceFraction`, `selectPriceCandidates` exported (not in 08a §4.2); 08a v1.0.1 records AD-7 (two copies) but not these exports — record at the fold | Accept |
| OQ-7 | ⚠️ v0.3 N-4: a builder output failing `InventorySnapshotSchema` is **sent as built and logged** (the hub copes element-wise) rather than dropped from the body. OK, or drop the key for that branch until fixed? | Send + log |

### 12.4 Deferred until needed
Packet / CK recipes, `visibility_scope`, `ck_only`, a CK hub (D10, R7); `require_recipe_for_menu` as a setting, `off` and `block` (R7, C9); `kg_basis: 'served'`, `is_garnish`, `scale_with_parent`, parents-missing-removal lists (R7); deal cost range and suggested price / MFC (R39 (e)); gallon and other imperial volume units (owner: no gallon); `served`-basis per-measure recipes; restatement / backdated recipes (`SaleCostRestated`); batch-learned yields (`ProductionBatchRecorded`); prep instructions, plating photo, utensil, accompaniments; `derived_from_recipe_id`; coverage by revenue in the cloud (needs 06); per-supplier yields; a cheaper menu-badge read (m-17).

---


## v1.4.1 as-built patch — 08c build (owner 2026-12-09)

**v1.4.1 — as-built (2026-12-09).** Records what the 08c build on `module-08c` (Z1 board `docs/plans/08c-status.md` @ `6647bbfd`, tk sync @ `2b6c2281`) decided where the code and Part C v1.1 differed: AD-1 – AD-46 and the ruled G-1 – G-6 (owner rulings 2026-12-08 / 09). **No behaviour change beyond what the owner ruled during the build** (G-1 – G-3, the naan verdict / `recipe_not_in_config`, the log placement, the pilot retention). Rows below override the Part B / C text they name; the most-read places carry a "⚠️ Changed by 08 v1.4.1 (AD-n)" marker. Wording marked **(board)** is the board's own text.

**Cross-spec rows (§B – §F below)** are as-built notes for 05, 02b, 01a, 01b, 00. They are applied on each target's **next free version when `module-08c` is merged into `module-02b-tk`** (the tk sync, PR #659 → `module-08c` @ `2b6c2281`, renumbered 08c's own versions: 02b v1.0.49 → **v1.0.50**, 05 v1.0.74 → **v1.0.75**, AD-46), with markers in the named sections — the Part C §4.5 rule. **Applied at the final sync (lead / owner 2026-12-09, AD-47):** `module-02b-tk` @ `5bd65b6d` merged into `module-08c` (PR #684): **05 v1.0.78** (on the module's v1.0.77), **02b v1.0.53** (on v1.0.52), **01a v2.16** (on v2.15), **01b v1.18** (on v1.17), **00 v1.17** (on v1.16); each = the module's newest, all its text and markers kept, + 08c's delta + the rows below as "⚠️ Changed by 08 v1.4.1 (AD-n)" in its 08c section. The interim 02b v1.0.50 / 05 v1.0.75 (AD-46) are history: their reservation was cancelled.

#### A. This file (Parts B, C) — applied here

| AD / G | Section | Kind | Proposed 08 v1.4.1 text |
|---|---|---|---|
| G-1 → **AD-26** | Part B §4.2 row P-5; Part C §4.5 row P-5; B11 | text | **(board)** P-5 "depth limit" → "(a prepared item that cannot be exploded is not named, Dp-3)". Full: "`partial_items` names the stock items dropped at a line (missing yield, unresolvable unit, unknown item); a prepared item with no usable batch recipe, a cycle or depth > 3 makes the explosion `partial` with nothing named (Part D Dp-3: 08d's empty-set fallback marks every A-item `cooked_partial`)." |
| G-2 → **AD-27** | Part C §4.5 row B-1; test 32 | text | **(board)** B-1 "+1 read" → "**+0** (the locked branch row read carries the stored chips)". Test 32: "chips without kinds → … statements pinned (7, unchanged)". |
| G-3 → **AD-29** | Part C §4.5 row O-2; §8 item 2 | text | **(board)** O-2 "(the lists the client already has)" → "PIN staff from `staff-roster` plus its additive `no_pin_staff: [{ staff_id, name }]` (00 §6.19 as built; ids + names, 0 statements; not narrowed by the device profile)". |
| AD-30 | §6.8 Statements | text | **(board)** "≈ 9 / ≈ 10 statements" → "**8 / 9**, pinned with the meter" (POST script lists exactly 8). |
| AD-35 | C19 (order-submit bullet) | text | **(board)** C19 "None is a statement" → "None is a handler statement; the `sale_cost` checkpoint `UPDATE` is one statement per append call (00 M48), so every whole-append statement pin (01d, 00, 02a, 05a …) moves + 1." Also §7 Logging: "`sale_cost.inputs_built` is logged by a writer after-commit hook, only on a `BranchConfigApplied` commit." |
| AD-36 | C17 coverage; §6.4; §6.6 `uncovered_top` | text | **(board)** C17: "a line is covered when its cost row is `costed` **and** its explosion under the applied config is not partial; a deal only when every part is; an item is `partial` only when an exploded line touching it is (a money-only partial row keeps exact usage); a remake whose walk misses its first original is partial. DB read errors propagate; only the in-memory step never throws." |
| AD-37 | §6.6 Statements | text | **(board)** §6.6 "returns via `bill_returns_bill` (1)" → "returns via `bill_returns_bill` (1), **with the day row** (`business_date`, `closed` = a `BusinessDayClosed` before the next open; no row → `404 BUSINESS_DAY_NOT_FOUND`)". Counts stay days 1 / day 5 / 403 0; an unknown id runs 4. |
| AD-39 | §6.6 Computation / Response | text | **(board)** §6.6 wording: "remake live units with no `LineComped` → comp category `remake_quality` (no `comps[]` row); comped units with no event → `other`; `comps[]` one row per `LineComped`, units trimmed latest-first by later voids (02b §3.4), a row may show 0; `voids[]` one row per `ItemVoided` on non-deal lines; `items[]`: `units_sold` = C12 sold, `cost_minor` = sold cost, `status` costed only if every line covered, `no_recipe` only if every line is, sorted by revenue desc, a fully comped item with no revenue has no row; `uncovered_top` top 10 by revenue, tie by plain code-unit name order, reason = first in §6.6 order; `fc_all_bp` = Σ the four rounded cells ÷ revenue; `revenue_minor` a decimal string in `totals` / `items[]`, a number in `uncovered_top`." |
| **AD-43** | C18 note; §6.6 / §8 item 4 label | text | **08 v1.4.1:** C18 + §6.6 wording: "**day report**" for "Z report" in the C18 note ("can differ from the day report when a bill was carried, reopened or returned on another day …") — 05 R5-49 / QA5-49 guard. |
| **AD-44** | C17; §6.6 `uncovered_top` reasons; §7 Logging; §12.4 | text | Owner 2026-12-08 naan verdict: rows costed, no return / credit; coverage strict per AD-36 (covered = costed **and** explodes fully under the applied config). **08 v1.4.1:** §6.6 / C17 list a 5th reason **`recipe_not_in_config`** (before `partial_cost` in §6.6 order; UI "recipe changed or missing in the current config, usage not counted"), and §7 adds the log `sale_cost.recipe_not_in_config { business_day_id, count, recipe_version_ids (capped) }` at warn, once per `food-cost-day` request that finds such lines (no names, 0 new statements, never throws) — **not** at day close (owner (b): at a day's own close the version is always present). Retention accepted for the pilot: the snapshot keeps published + 3 superseded versions per recipe → an old day's coverage can drop after a dish's 4th republish; money stays correct; 08d sheets frozen, unaffected. **Deferred (08 v1.4.1 §12.4):** "After the pilot the snapshot keeps every recipe version referenced by `sale_line_costs` of the last 35 days (08b change)." Built in #653 (lane-Q/q2-fix). |
| **AD-45** | §11 build order / §10 (plan gap) | process + note | Owner 2026-12-08: no task row owned the Z1 gap tests (#15 both cases, #24 SubmitOrder, #9 via `theoreticalUsage`, #14 real bill close) → test-only task **z1-gaps** (#652); nor the 08c perf files → test-only task **z2-perf** (#654; typecheck only, never run here / CI). #32 stays under AD-27. Optional 08 v1.4.1 note in §11 task 10: "the `test:perf` files are their own task". |
| **AD-42** | §8 item 4 / H-1 (as built) | text (note) | u3 out-of-row (owner accepted): hub admin nav / tile `page.ts`, `routes.ts`, `client-dist.ts`, `server.ts` `registerClientDist`, `strings.ts` nav key; deploy `ship-client.sh` (+ test); client `vite.config.ts`, `package.json`, `admin-food-cost/index.html`, `build-output.test.ts`; test support `node-dom.ts`, `tsconfig.test.json` include `../hub/src/types`; real-hub test in `apps/client/test` (S35 f lint). **08 v1.4.1 note:** "the Food cost page is a client build served by the hub admin (`/admin/food-cost/`), shown in the nav / home only with `view-reports` **and** a build present." Also 00 H-1 as-built (see F). |
| AD-21 | C17 / §4.4 coverage helper | text | "`coverage_bp` is clamped to [0, 10 000]; revenue ≤ 0 → 10 000 (as revenue 0)." |
| AD-8 | §4.4 shared types; C18 | text | "`divRound(num, den)` lives in `@pos/domain/src/inventory/sale-cost.ts` (over `roundMinor`, half-away, once per figure); 08d imports it." |
| AD-28 | §6.1 / §11 task 5 | text | "`costLines(inputs, rows, { branch_id, now_ms })` → `{ new_lines, weight_change, skipped }`; read 1 ordered `order_id, added_seq, order_item_id`; `orig_*` from the first original; a remake's status combines original + linked children by the deal rule; a header with a skipped / partial part is `partial`; a negative or oversized cost → null + `partial`." |
| AD-19 | C4a | text | "The C4a flag is `ctx.state.business_day?.closed_at === null`; a null `business_day` → no re-cost." |
| AD-17 | §6.1, §6.2, §7 | text | "`CommandCtx` has no logger: both hooks take a logger bound at registration (the `bindDayClose({ clock, warn })` pattern, `billing/index.ts:183`)." |
| AD-31 | §6.3 / §7 Logging | text | "`sale_cost.consumer_dropped` is logged after the line guard, inside the writer tx; a wrong PIN found after 01d's prepare may still have logged it. `consumed_by` (an id) also reaches devices in the comp request's `values` (§7 allows ids)." |
| AD-12 | §6.3 / C9 | text | "The hub reads `comp_reason_chips` and `comp_reason_chip_kinds` from `branchConfig()?.engine_settings` (memory, 0 statements); no earlier hub reader exists." |
| AD-7 | §4.4 / §6.3 | cite | "`CompLinePayload` / `CompValues` are in `apps/hub/src/orders/commands/comp-line.ts` (hub), not `@pos/events`; only `LineComped` widens in `@pos/events`." |
| AD-5 | §4.5 A-1 / A-2 | cite | "Snapshot schema is `BranchConfigSnapshotSchemaV4` (`packages/events/src/config.ts:532`), not V1." |
| AD-1 | §5.1 projection | cite | "Projection interface is `{ name, eventTypes, apply(tx, e, mode), reset? }` (`projections/registry.ts`)." |
| AD-13 | §5.1, §5.2 | cite | "Migrations taken: hub **`0042_sale_cost.sql`**, cloud **`0028_comp_chips_meal_people.sql`**." |
| AD-38 | §6.6 / C19 (note) | text (note) | "q2 explodes each costed line twice (q1's `usageOf([line])` with a 1-minor probe for per-line coverage); a later additive `coverageOut` on `usageOf` removes it. Measured in the Z2 `food-cost-day` row." |
| AD-41 | §10.2 file names | cite | "Hub test files as built: `sale-cost-bill-close.int.test.ts`, `day-close.int.test.ts`, `sale-cost-projection.int.test.ts`, `inputs.int.test.ts`, `cost-lines.test.ts`, `usage.int.test.ts`, `food-cost.int.test.ts`, `sale-cost-races.int.test.ts`, `added-seq.int.test.ts`. Tests that hand-write cost rows call `resetBillCloseAppenders()`." |
| AD-24 | §10 (test kit) | text (note) | "Test kit: a fix return also adds a Rs 0 `return_of` line (no `ItemReturned`); a weighed remake has `quantity` null (cost from the original's grams, C6); 'D closed, D+1 not opened' keeps `business_day` with `closed_at` set." |
| AD-23 | test 32 | text | "the first-of-two-duplicates case is pure only (test 4): chips are unique ignoring case on the wire." |
| AD-4 | C8 | cite | `apps/hub/src/engine-host/writer.ts:112` (spec: `db/writer.ts`). |
| AD-10 | §6.6 | cite | `bill_returns*`, `bill_returns_bill (bill_id, returned_at)` are in `0031_billing_returns.sql`. |
| AD-11 | C3 / C4a | cite | `reopen-bill.ts` is `apps/hub/src/billing/commands/reopen-bill.ts:167–168`. |
| AD-18 | §2 | cite | `close-business-day.ts:45–56` / `:106–121` (spec `:43–55` / `:101–121`). |
| AD-33 | **Part B** test 28 | text | "Part B test 28's guard ('no hub projection reads the key') exempts `apps/hub/src/inventory/` and its importers (Part B M-5: used lazily by 08c)." |
| **AD-46** | Part C §4.5 Q-1 / Q-2 / O-1 – O-3 version targets | cite | "tk sync PR #659 (merge commit, `module-08c` @ `2b6c2281`): 08c's 02b file is **v1.0.50**, 05 file **v1.0.75**; the module's 02b v1.0.49 / v1.0.51 and 05 v1.0.74 kept byte for byte. 00 v1.17, 01a v2.16, 01b v1.18, 01c v1.6, Foundation v1.18 unchanged. Migrations hub `0042`, cloud `0028` unchanged." **Superseded by AD-47** (final numbers 02b v1.0.53, 05 v1.0.78). |
| **AD-47** | Part C §4.5 version targets, final | cite | "Lead 2026-12-09: the 02b v1.0.50 / 05 v1.0.75 reservation is cancelled (the module moved past them). Final sync PR #684 (merge commit): 05 **v1.0.78** on v1.0.77, 02b **v1.0.53** on v1.0.52, 01a v2.16, 01b v1.18, 00 v1.17 (still free), each the module's newest + 08c's delta + §B – §F as built. Migrations hub `0042`, cloud `0028` (still the next free; the module's last are `0041` / `0027`)." |
| G-6 (ruled a) | — (not 08c) | follow-up | `02b-tk-qa4.spec.ts:128` (tablet-landscape): menu-room race (`useMenuRoom`, 01d `features/alerts/Banner.tsx`) vs the takeaway screen; pre-existing on `module-02b-tk` `7002cb18`; owner 02b/01d. A real tablet UX bug (the banner can cover menu tiles): fix on `module-02b-tk` before QA17. #659 used its one fresh run on it. |


#### B. 05 Billing (applied as **v1.0.78** on the module's v1.0.77, AD-47)

| AD | Section | Kind | Proposed text |
|---|---|---|---|
| AD-2 | Q-1 / A-3 registration | cite | "05 registers its day-close appender at `billing/index.ts:186`; 08c registers both hooks in the hub boot after `registerBilling` (`server.ts`)." |
| AD-41 | §6.12 Q-2 note | text | "Tests that stand in for the bill close with hand-written cost rows call `resetBillCloseAppenders()` (the test hub registers 08c's hooks by default)." |
| AD-35 | §6.12 / 05a pins | text | "Whole-append statement pins + 1 (`sale_cost` checkpoint UPDATE, C19)." |
| G-5 (ruled a) | — (not 08c) | follow-up | **#646 (b1) gate red on 05-net-flows CR-3/CR-8 (d)** (`05-net-flows.spec.ts:171`, kiosk: "Try again" not seen in 15 s): pre-existing timing flake, 02b/05-owned — the dropped close-split reply leaves "Try again" on screen only ~90–200 ms (the close's live frames → CR-8 finishPay resend clears it); Playwright polling (0/20/70/170/270 ms, then every 500 ms) can miss it. CI 1/56 without b1; local 18/18 both trees; b1 adds no frame / reply change / latency. Side note: three close frames → 3 idempotent close-split resends in 2 ms (both trees). **Ruled 2026-12-08 (a):** one re-run of #646 (module-08c merged in after q2); red again → report and hold; test untouched. Fix belongs to 02b/05 (hold the frames / the re-read until the error is asserted, or an observer). **Rule amendment (owner 2026-12-08):** a fresh run = a small real task commit (e.g. its board line) or a re-cut onto current `module-08c` as a new branch / PR; **never merge `module-08c` into a task branch**; only #633 uses a merge commit. No 08 text. |
| G-4 (ruled a) | — (not 08c) | follow-up | **#633 (module-02b-tk → module-08c sync) gate red on QA6-33** (`05-desk-qa6-screens.spec.ts:568`, kiosk): pre-existing desk race on module-02b-tk (hold TTL 10 s vs WS silence 10 s + reconnect; passes only via the frozen test-hub clock re-read); fails on e6de10f2 too (trace on 2/4; CI 5/77 without 08c vs 3/17 with, p≈0.15); no 08c code on the path. Test also expects 'Type the code again' (real text lowercase, shown only after `*`). **Ruled 2026-12-08 (a):** #633 parked (open, no CI retry, test untouched). Blocked on 02b/05: when their QA6-33 fix lands on module-02b-tk → merge it into #633 again, merge #633 as a merge commit on green. 08c lanes continue on module-08c; any lane that needs a tk change → stop and ask. No 08 text. |

#### C. 02b Ordering (applied as **v1.0.53** on the module's v1.0.52, AD-47; was: → v1.0.50 as renumbered, AD-32, AD-46)

**Superseded (AD-47, owner 2026-12-09):** at the final sync the 08c file was built on the module's newest (v1.0.52) as **v1.0.53**, so the carry-forward rule below is resolved by construction. *History:* **Carry-forward rule (AD-46; owner-side ruling 2026-12-09):** `module-02b-tk`'s **v1.0.51** (QA16) is built on v1.0.49 and does **not** carry 08c's rows O-1 – O-3. The 02b version cut at the `module-08c` → `module-02b-tk` merge (v1.0.52 or the next free) is built on the module's latest (v1.0.51 or later) and **re-applies O-1 – O-3 with their "⚠️ Changed by 08c v1.1" markers from v1.0.50**, plus the as-built rows below, in one changelog entry. No 02b text is lost or chosen between: both lines merge.


| AD | Section | Kind | Proposed text |
|---|---|---|---|
| AD-32 | O-1 – O-3 header | text | "08c's rows O-1 – O-3 are applied as **02b v1.0.50** (v1.0.49 is QA15's on `module-02b-tk`)." |
| AD-7 | O-1 (3) | cite | `CompValues` / `CompLinePayload` at `orders/commands/comp-line.ts:30, :46`. |
| AD-31 | O-1 (2), (3) | text | "`CompMeta`'s three fields are required (ledger, remove-items, set-line-weight tests set them); `sale_cost.consumer_dropped` logged after the line guard." |
| AD-29 | O-2, §8 | text | "The staff-meal picker = `staff-roster` PIN staff + `no_pin_staff` (00 §6.19 as built)." |

#### D. 01a Restaurant setup (applied in **v2.16** on the module's v2.15, AD-47)

| AD | Section | Kind | Proposed text |
|---|---|---|---|
| AD-5 | A-1 / A-2 snapshot | cite | "Keys sit on `BranchConfigSnapshotSchemaV4`: `engine_settings.comp_reason_chip_kinds: z.array(z.string()).optional()`, top-level `meal_people` `.optional()` (elements `.passthrough()`)." |
| AD-34 | A-2 | text | "`meal_people` is always sent (`[]` when none), ordered `meal_person_id COLLATE "C"`; the hub still reads absent as empty." |
| AD-6 | A-1 | cite | default branch insert at `apps/cloud/src/cli/issue-registration-code.ts:93`. |
| AD-2 / AD-18 | A-3 | cite | 05's registration `billing/index.ts:186`; `close-business-day.ts:45–56`, `:106–121`. |

#### E. 01b Staff roles (applied in **v1.18** on the module's v1.17, AD-47)

| AD | Section | Kind | Proposed text |
|---|---|---|---|
| G-2 → AD-27 | §6.10 PATCH statement line | text | **(board)** "+1" → "**+0** (the locked branch row read carries the stored chips); pinned at 7." |
| AD-34 | B-1 wire | text | "`BranchEngineSettings.comp_reason_chip_kinds` is **required** on the branch read wire (PATCH stays partial); `staff-roles/service.ts` no longer defaults it." |
| AD-20 | B-1 | text | "The branch-settings version hash includes the kinds → one `CONFIG_STALE` per open owner app at deploy." |
| AD-29 | B-1 as-built (board) | text | cross-reference to 00 §6.19 `no_pin_staff`. |
| AD-9 | §6.8 / `AuditEntity` | text (note) | "`AuditEntity` gains `'meal_person'`; it still lacks `recipe` / `recipe_version` (pre-existing, not 08c's)." |

#### F. 00 Hub platform access (applied in **v1.17** on the module's v1.16, AD-47) and Foundation (v1.18, no bump)

| AD | Section | Kind | Proposed text |
|---|---|---|---|
| G-3 → **AD-29** | **00 §6.19** `staff-roster` query | text | **(board)** "Additive `no_pin_staff: [{ staff_id, name }]` from `noPinStaff()` (memory; statements stay 2); not narrowed by the 05a device profile (sign-in only)." |
| AD-40 | M89 / `AdminAuthResponse`; H-1 | text | "`view-reports` added to `adminPermissions()` and `AdminAuthResponse` (additive); `admin-bootstrap` and `session-directory` pins updated under H-1." |
| AD-42 | H-1 (2) §8 admin shell | text | "The Food cost nav entry / home tile show only with `view-reports` true **and** the client build shipped (`client-dist.ts`, `registerClientDist`, `ship-client.sh`); nav key in `strings.ts`." |
| AD-3 | H-1 (3) | cite | `requireViewReports` at `billing/queries/reports.ts:633` (spec `:618–621`), now exported. |
| AD-35 | M48 / 00 pins | text | "Every registered projection adds one checkpoint UPDATE per append (now incl. `sale_cost`); 00's whole-append pins + 1." |
| F-1 | Foundation §6.2 | none | applied as spec (`BUSINESS_DAY_NOT_FOUND`, `MEAL_PERSON_NOT_FOUND`); no as-built change. |


#### G. Process only (no spec text)

AD-45 (z1-gaps / z2-perf test-only tasks), AD-14 (Phase 0 one PR, one commit per task), AD-15 (spec branch flattened, PR #627), AD-16 (per-lane cloud test DBs), AD-20 (B-1 PATCH moved into Phase 0 — plan change; spec note in 01b above), AD-22 (type-only client edits), AD-25 (`-08c` branch suffix), AD-32 (check `origin/module-02b-tk` before taking a spec number).

#### Ruled G rows (summary)

| G | Ruling | AD | Spec change |
|---|---|---|---|
| G-1 | (a) | AD-26 | 08 Part B / Part C P-5 wording |
| G-2 | (a) | AD-27 | 08 Part C B-1 + 01b §6.10 "+0" |
| G-3 | (a) | AD-29 | 00 §6.19 `no_pin_staff`; 08 Part C O-2 / 02b O-2 |
| G-4 | (a) pre-existing | — | none (02b/05 fix; #633 parked, merge commit on green once fixed) |
| G-5 | (a) pre-existing | — | none (02b/05 fix); one re-run rule + amendment: fresh run = real task commit or re-cut, never merge module-08c into a task branch |




---

# Part C — 08c Sale cost, comp / void outcome, theoretical usage (v1.1 APPROVED)

From `08c_Sale_Cost_Part_v0.6.md` (its changelog §12.7 is the review trail). Rows are **C1 …** (C2a, C4a, C11a included). v1.0 of this part (08 v1.3) is superseded.

## §1. Header

| Field | Value |
|---|---|
| Module | 08c — sale cost and food outcome. On the branch hub, every sale line gets a frozen **plate cost** (`OrderCosted`) when its bill closes. Lines not costed by the day close are costed there. Every comp carries a **comp category**; an owner meal names **who ate it** from the owner's **Meal people** list, and a staff meal may name the staff member. Void waste is read from `ItemVoided.disposition`. **`theoreticalUsage`** for 08d's sheet. A hub admin **Food cost** page (day list + day detail) |
| Version | **v1.1 — APPROVED** (owner 2026-12-08 04:56 PKT; = `08c_Sale_Cost_Part_v0.6.md`; v1.0 approved 2026-12-08 in 08 v1.3, re-opened by run 4) |
| Depends on | See the list below the table. |
| Inherits | **Shared Standards from Foundation v1.18 §6**, unchanged. Carried conventions: 08d C1 – C9 (envelope, money in integer minor units, BigInt inside calculations, `divRound`, one writer, `command_id` idempotency) |
| Changes other specs | 05 (Q-1 bill-close hook, Q-2 counts); 02b (O-1 comp category and `consumed_by`, O-2 client, O-3 `order_lines.added_seq` + indexes); 01a (A-0 chips default, A-1 chip categories, A-2 `meal_people` snapshot key, A-3 day-close count); 01b (B-1 settings wire); 00 (H-1 admin page and `view-reports`); Foundation §6.2 (F-1, one code appended, no bump, R34); module 08 file (P-1 – P-5, P-5 = Part B `partial_items`); README (R-1). Full list in §4.5 |
| Tier | T2 Production |
| Milestone | A (pilot), by R39 (a). 08d-2 (`CloseDailySheet`) ships after this part |
| Size | **1 new event** (`OrderCosted` v1). **1 event widened additively** (`LineComped` +3 optional fields). **0 new hub commands**; **1 command widened** (`CompLine` + optional `consumed_by` / `consumed_by_kind`). **2 hooks** (05 bill-close appender, 01a day-close appender). **2 hub admin queries**. **1 domain export** (`theoreticalUsage`). **1 hub table** + 1 hub column on 02b's `order_lines` (O-3). **Cloud:** 1 migration (chips default, `comp_reason_chip_kinds`, table `meal_people`), **3 owner endpoints** (Meal people list / add / edit). **2 error codes**. **11 build tasks, 39 tests** |

**Depends on:**
- **Foundation v1.18** (envelope, `order` stream, §6, §6.2 `VALIDATION_FAILED { issues[] }`).
- **00 v1.15** (projection registry M48, hub admin pages, M89 admin sign-in `permissions`, `/admin/queries/:resource`, `ctx.directory`).
- **01a v2.15** (business day S33 / S55; `CloseBusinessDay` appender list; `branch_engine_settings.comp_reason_chips`, v2.4.4 default; config holder `currentConfigEntry()`).
- **01b v1.17** (§6.10 settings wire, `view-reports`; B8 single owner for owner-app writes; no-PIN staff).
- **02b v1.0.46**:
  - `order_lines` ledger §3.4, `option_refs_json` (hub `0029`), `return_of`, `part_of`;
  - `ItemAdded` v1, `ItemReturned` v1 (remake only), `OrderLinesAdded`;
  - `LineComped`, `LineCompRemoved`, `CompLine` §3.9;
  - `OrdersBilled` / `OrdersUnbilled`, `orders.day_closed_at` and the day-close order rule §3.3.
- **04 v1.0.9** (`ItemVoided.disposition` V3, V4, V6; read only).
- **05 v1.0.71**:
  - `CloseSplit` §6.12, `bill_orders`;
  - `ReopenBill` §3.10 / §6.13;
  - `BillClosedEmpty`;
  - `ReturnFromInvoice` / `ItemsReturned` (DB-12), `bill_returns` / `bill_return_lines`;
  - `InvoiceIssued` / `InvoiceCredited` and `invoices.doc_json` (both series store `lines` verbatim);
  - day close §3.13 / §6.25; carried orders.
- **08 v1.3** (Parts A, B, D; this part replaces its Part C):
  - Part A: I7, I12, `effectiveMenuPrice`;
  - Part B: `buildCostInputs`, `plateCost`, `dealCost`, `explodeUsage`, the snapshot `inventory` key B15;
  - Part D: R-c / S12, the contract this part implements.

### Stories covered

| Source | Item | How |
|---|---|---|
| 08-g0 §3.8 / R39-C6 | Sale cost snapshot when the bill closes (`SaleCompleted` → `OrderCosted`) | C1 – C6, §6.1 |
| R39-C6 | Day-close appender costs every line not costed by the close (fully voided, left open, carried, failed at the bill close) | C3, §6.2 |
| R39-C5 | Comps keep the owner's chips, plus one fixed category per chip in config, plus an optional `consumed_by` on `LineComped` | C9 – C11, §6.3 |
| R39-C10 | Void waste comes from `ItemVoided.disposition`; no `WasteRecorded { void_after_prep }` | C13 |
| R39-C11 | Only stock-tracked food can be "reused" (`moved`) | C13 (04 V3 already enforces it, `stock_not_tracked`) |
| 08-g0 D12, owner O-4 | Comps and staff meals are usage, never theft; `remake_quality` = the original and the remake are both consumed | C12, C14 |
| 08 v1.2 S12 / R-c | `theoreticalUsage` exactly as R-c, including attribution, coverage by revenue and `sold_after_count` | C12 – C17, §6.4 |
| R39 (b) / owner | A food cost report on the hub admin: FC % on the ex-tax line base, by the bill's `prices_include_tax` | C18, §6.5, §6.6 |
| 08d OQ-10 | The pilot counts PAYE-COOKED only; plates drawn from cooked stock explode through the prepared item's batch recipe | C16 |

### In scope

**Hub:**
- `OrderCosted` written by two hooks:
  - 05's new bill-close appender, at the last split close;
  - 01a's day-close appender list.
- One projection, one table: `sale_line_costs`, from `OrderCosted`.
- `theoreticalUsage`.
- Two hub admin queries and the **Food cost** admin page.
- `CompLine` gains an optional `consumed_by`.
- `LineComped` gains `comp_category` and `consumed_by`.

**Cloud:**
- One migration: the 01a v2.4.4 chips default (drop "Other", never written so far), then the new column `comp_reason_chip_kinds` with its default, backfill and CHECK, and the release bump.
- The settings wire and the optional snapshot `engine_settings` key.

**Client:**
- Owner app: the chips editor gets a category per chip.
- Staff comp dialog: an optional "Who ate?" picker for a staff or owner meal.
- Hub admin: a **Food cost** page.

### Out of scope

- **MWA ("today's cost") as a cost basis.** The pilot costs at **menu cost** only (Part A row "08c", I12 label "Menu cost"). `todaysCost` stays 08d's (C7).
- **POST** (R39, owner): deal cost range; suggested price; restatement / re-costing of past sales; per-staff meal limits.
- **06 sync and cloud reports.** Hub-side only; `OrderCosted` stays on the hub until 06 exists.
- **Re-costing a line at the config of its `ItemAdded`.** Costing uses the config applied at the costing point (R39-C6, C5).
- **A range report** (31 days, comp by category across days). The pilot has a day list and a day detail; ranges go to 07 (run 1 YAGNI 4).
- **"For {name}" on the approval card.** The name shows only in the Food cost report (run 1 M-5, YAGNI 3).

---

## §2. Existing architecture that must not change

| Item | Source |
|---|---|
| The envelope and the `order` stream (id = `order_id`). `stream_type` is a Zod enum with **no DB CHECK**. No new stream type is needed | F §4.1 |
| The engine replays only its own `(stream_type, event_type)` lists. `OrderCosted` is in none of them | F §5.8; 03a |
| Hub projections register with the 00 registry. The registry advances every projection's checkpoint once **per append call** (00 M48, `projections/registry.ts:53–55`). Folds run in the writer transaction | 00 M48 |
| No `SaleCompleted` event. A sale is: `OrderPlaced` / `OrderLinesAdded` + one `ItemAdded` v1 per line, then `LineWeightSet`, `LineComped` / `LineCompRemoved`, `ItemVoided` (+ `ItemMovedToStock`) and `ItemRemoved`. Billing: `InvoiceIssued` per split close, then `OrdersBilled` at the **last** split close only (`close-split.ts:460`), when `bill_orders` is written. Reopen: `InvoiceCredited` (full) + `OrdersUnbilled`. Return after close: `InvoiceCredited` (part) + `ItemsReturned` | 02b §6.19; 05 §6.12, §3.10, DB-12 |
| **Kitchen remakes are built from the first `ItemAdded` of the served line** (`orders/commands/return-to-kitchen.ts:217`): for a weighed item its `quantity` is null (`build-submit.ts:223`), a return line can never be weighed (`set-line-weight.ts:54–55`), station-less linked option children are copied in as **plain options** (`returnOptions`, `return-to-kitchen.ts:100–113`), and a deal part's remake is written as `line_kind: 'item'`, `deal_id: null` (`:220–224`). 08c therefore costs a remake from the returned line (C6) | 02b §3.8a; run 4 M-1, M-2 |
| **Weights can change after a costing:** `SetLineWeight` refuses only a billed order (`set-line-weight.ts:50`, `:57`); a reopen sets `billed_at = NULL` (`projection.ts:182`), and a carried order is costed at the day close while unbilled | 02b §3.6; run 4 M-3 |
| **`StaffDirectory`** holds PIN staff and no-PIN staff (`noPinStaff()`, `auth/staff-directory.ts:391`); it has no deactivated staff (`staff_names` has) | 00; run 4 m-3 |
| **The hub snapshot schema strips unknown keys** (`packages/events/src/config.ts:309`, `:339–344`): a new snapshot key must be declared on the hub, loosely, so a newer cloud never fails an apply | 01a; run 4 m-1 |
| **08b's explosion drops a line whose item has no yield** (or a unit it cannot resolve) and only marks the line `partial` (`costing.ts:367–374`, `:688–693`): the stock item that lost usage is not named | 08 Part B; 08d-rc M-3 |
| **Kitchen returns (02b O20, §3.8a):** `ReturnToKitchen` adds a new line whose `ItemAdded.return_of` is the returned line's id (a **string**; `order_lines.return_of` holds the same id). The mode is on `OrderLinesAdded.lines[].return_of = { order_item_id, mode }` and, **for a remake only**, on `ItemReturned { order_item_id, mode: 'remake', replacement_order_item_id }`. A fix writes no `ItemReturned`. Return lines carry no money | 02b §3.8a; `ItemAdded.v1.ts:56`, `ItemReturned.v1.ts:4–8` |
| **Line options:** `order_lines.options_json` is `[{ name, quantity }]` (display). The option ids are in **`order_lines.option_refs_json`** `[{ option_id, quantity }]` (hub `0029`, `projection.ts:315`) | 02b v1.0.7 B3-2; 02b-TK |
| **One line, one `ItemAdded`:** a repeated `ItemAdded` of a known `order_item_id` changes nothing (`orders/projection.ts:291`, `ON CONFLICT DO NOTHING`, 03a AD-8): the first copy stays, and a line refused by the engine may have a second `ItemAdded` under another order (`engine-host/kinds.ts:41–46`). 08c uses the copy `order_lines` keeps (the first by seq, under its payload `order_id`), through `order_lines.added_seq` (row O-3), never by scanning `ItemAdded`. (The engine's own-order rule can differ only for an id reused after its order left the engine state, `apply-event.ts:237–240`: a pre-existing 02b behaviour with device-minted ULIDs, practically unreachable.) | 02b; 03a AD-8 |
| The event store's indexes have no `event_type`: `events_stream (stream_type, stream_id, seq)`, `events_branch_stream (branch_id, stream_type, seq)`. A filter on `event_type` fetches every row of the range | hub `0001`, `0007` |
| The 02b ledger: units per line (§3.4: `quantity` for piece lines; 1 for g / ml lines; deal qty for deal lines; part rules for deal parts). `live_units = units − removed − voided`. A void or remove takes **uncomped** units first | 02b §3.4 |
| The business day is an action. `business_date` is only a label: two days may share a date (01a test 143; 05 R-85). A day's identity is its `BusinessDayOpened.event_id`. `orders` has **no** `business_day_id` column. `orders.day_closed_at` is set at `BusinessDayClosed` on every order that is cancelled, billed or finished; a **carried** order keeps it null | 01a S33, S55; 02b §3.3 (`projection.ts:441–457`) |
| `CloseBusinessDay` appends `[...appenderDrafts, ...withStockEffects([BusinessDayClosed])]` in one transaction. Appenders run in registration order; 05's is registered at `billing/index.ts:185` | 01a §6.18b; `close-business-day.ts:43–55` (list), `:101–121` (append) |
| Void dispositions are a fact on `ItemVoided` (04 V3, V6). `moved` = `ItemMovedToStock` then `ItemVoided`, only for stock-tracked food (R39-C11) | 04 V3, V4 |
| Costing is pure and never throws (`costing.ts` try/catch). A version id missing from the snapshot → that line is `partial` and explodes to nothing. Bad snapshot elements are dropped and counted | 08 v1.2 B10, B11, B15, §4.2, T-3 |
| The config holder already exposes the applied hash: `currentConfigEntry()` → `{ config, snapshotHash, configVersion, … }` | `sync/branch-config-holder.ts:4–10, 22` |
| Invoices: `invoices.doc_json` keeps `lines` of **both** series verbatim (`order_item_id`, `base_minor`, `discount_minor`, `taxes[].tax_minor`, …), with `prices_include_tax` as a column; `invoices.business_date` is the open day at issue (the Z key) | 05 §5; `billing/projections/billing.ts:404–407`, `0023_billing.sql:81–103`, `invoice-parts.ts` |
| Money is integer minor units, rounded **once** per figure (`roundMinor` / `divRound`). Fractions are BigInt `{ num, den }` | F §4.1 D47; 08b B-rules |
| `COMP_KIND` already names the alert kind `'comp'` (`orders/line-change.ts:63`, `orders/comp-kind.ts`), and `lineShares` names 02b's money shares (`orders/ledger.ts:69`). 08c uses neither name | run 1 m-1 |

---

## §3. Domain rules

### 3.1 Module decisions

| # | Decision | Reason | Overrides / changes |
|---|---|---|---|
| C1 | **`OrderCosted` v1 is the one cost fact per sale line; its shape is frozen here (owner OQ-1 (a), 2026-12-08).** Stream `order`, id = `order_id`, one event per order that has lines to cost at that point. Each line carries: `order_item_id`, `line_kind`, `parent_order_item_id`, `item_id`, `deal_id`, `sale_unit`, `units`, `return_of`, `business_day_id` (the placing day), `added_seq` (its `ItemAdded` seq), `quantity` (in `sale_unit`; `null` when no weight was known), `recipe_version_ids` (item, plain options **with the quantity costed**, and a remake's station-less linked children; run 4 m-7, M-2), `line_cost_minor`, `cost_status`. **A `deal` line's `line_cost_minor` is `dealCost` over its parts: informational, never summed with the parts** (readers sum non-deal lines only). The event carries `trigger` (`bill_close` / `day_close` / **`weight_change`**, C4a), `bill_id`, `cost_basis: 'menu'`, `config_version` and `snapshot_hash`. Shape in §6.7 | The event cannot be migrated cheaply once written. `item_id` / `deal_id` / `sale_unit` / `parent_order_item_id` / `return_of` let 07 and the cloud (after 06) say what was costed, in which unit, under which deal unit and whether it was a remake, without joining `ItemAdded` / `ItemReturned` (run 1 m-8, run 2 n-4). Every `OrderCosted` line with `return_of` is a remake (fix lines are never costed, C14). `business_day_id` / `added_seq` are the line's day facts for 06 and 07; hub reads re-derive them from the event store (§6.4) | R39-C6 + run 1 m-6 – m-8, run 2 n-4 |
| C2 | **The bill-close hook point is the last split close.** 05 gains a bill-close appender list (`registerBillCloseAppender`, the `registerDayCloseAppender` pattern). `CloseSplit` calls the list **only where it appends `OrdersBilled`** (`lastOpen`, `close-split.ts:460`): in the same transaction, after `OrdersBilled` and `BillClosed`. Input `{ bill_id, order_ids }`. An earlier split close costs nothing. `BillClosedEmpty` calls no appender; the day close costs those orders (C3) | `OrdersBilled` is the one moment every line of the bill is final | 05 §6.12 (row Q-1) |
| C2a | **A costing failure never refuses a close (owner Q-C, 2026-12-08).** Both appenders wrap their whole body, **including the validation of their own drafts**: each `OrderCosted` payload is built with `OrderCostedPayload.safeParse` inside the try, and an order whose payload does not parse is dropped and logged. Any error → log `sale_cost.failed { trigger, bill_id, code }` at error, return `[]` (or the orders that did parse). **Exception (run 2 N-1):** when the error has ended the transaction (`!ctx.tx.db.inTransaction`, e.g. `SQLITE_FULL`, `SQLITE_IOERR`, `SQLITE_NOMEM`), the appender **rethrows**: the close then fails cleanly and nothing is half-committed in autocommit. The appenders only **read** before they return, and the `sale_cost` fold cannot throw on a payload the schema accepted (`INSERT OR IGNORE` covers the key and the CHECKs; the `weight_change` upsert writes only schema-valid values, so its CHECKs hold), so in every other case the closing transaction is intact. The lines stay uncosted: a bill-close failure is retried by the day close (C3); a day-close failure leaves them uncosted for good, and coverage shows them as uncovered (C17) | A costing bug must not stop a payment at the counter or the Z at night (run 1 M-2); a disk error must not create a second invoice on retry (run 2 N-1) | — |
| C3 | **The day-close appender** (01a list, registered after 05's) costs **every line of every order with `day_closed_at IS NULL` that has no cost row** — this day's orders (billed, cancelled, open), carried orders still open, and orders of a cross-day reopen (`projection.ts:182` clears `day_closed_at`). The orders fold that sets `day_closed_at` runs in the `BusinessDayClosed` fold, after the appenders, so all of them are still null when 08c reads. This covers: orders fully voided or cancelled, orders left open, carried orders, unpaid hand-overs (05 QM-3), and lines whose bill-close costing failed (C2a). Each line gets its own placing day (C17), so a D line of a carried order that D's close missed is costed under D. Its drafts land before `BusinessDayClosed` | R39-C6. Starts from the small set of open orders, not from the day's events (run 1 M-9) | 01a §6.18b (row A-3) |
| C4 | **Costed once per line (owner OQ-2 (a)).** A line with a `sale_line_costs` row is never in a later `bill_close` / `day_close` `OrderCosted` (only C4a re-costs it). A reopen → re-close writes `OrderCosted` only for lines added after the first costing, and nothing when there are none. A carried order's lines costed at D's close are not costed again when it is billed on D+1; lines added on D+1 are costed at that bill's close, under D+1. The projection uses `INSERT OR IGNORE` (first wins) for `bill_close` / `day_close`. **One exception: C4a** | A line's cost is a fact of one moment. Usage and revenue are read live (C12, C18), so a later void, comp or return is still counted | — |
| C4a | **A weight corrected after the line was costed is re-costed (owner Q-2 (a), 2026-12-08; run 4 M-3).** At each costing point that still holds the order (its bill's last split close; a day close while `day_closed_at IS NULL`), read 1 also takes the order's weighed lines (`sale_unit` g / ml, not a remake) whose live `order_lines.quantity` **differs from** the cost row's `quantity` (null included: a line costed with no weight and weighed later) **and whose placing day is the current open day**: the line's placing `BusinessDayOpened` is the newest open in the opens CTE **and** the engine state's `business_day.closed_at === null` (`ctx.state`, in memory; spot check N-1). Between D's Z and D+1's open, D's open is still the newest but D is closed, so nothing is re-costed — `ReopenBill`, `SetLineWeight` and `CloseSplit` are all possible in that gap (`reopen-bill.ts:167–168`, `set-line-weight.ts:47–57`, `close-split.ts:250`). 0 statements. They are re-costed from the live quantity at the config applied now, in **their own `OrderCosted` per order with `trigger: 'weight_change'`**; the fold **replaces** the row for that trigger only (`ON CONFLICT (order_item_id) DO UPDATE`). **Q-B stands as ruled:** once the line's placing day is closed, a later weight is ignored — also after a cross-day reopen, which clears `day_closed_at` (`projection.ts:182`) but does not reopen the business day; so a closed (and sheeted) day's cost and usage never move (targeted check M-3). In practice C4a covers a same-day reopen and a same-day weight fix. 0 extra statements: it is the same read 1 with one more `OR` | The invoice bills the corrected weight, so cost and usage must follow it; a refused correction (`409`) would stop a cashier fixing a real mistake | 02b unchanged |
| C5 | **Recipe version and prices come from the config applied at the costing point** (bill close or day close), not from the config at `ItemAdded` time (R39-C6, owner OQ-9 (a)). A menu or recipe republished between ordering and paying moves that order to the new version. Note for FC % readers: 05 v1.0.57 P1 **prices** a bill at the config applied before its first `OrderPlaced` (`billing/pricing.ts:3`), so price and cost of one bill can come from two configs around a republish (run 1 m-13). Costing at the placing config is cheap later (§12.4) | R39-C6 (owner, accepted) | — |
| C6 | **What a line costs.** | | 08b B10, N-5, t-3 |
| | — `item` and `option_child` lines: `plateCost(inputs, { kind: 'item', item_id, quantity, sale_unit, options }, branch_id, now)`. `options` are the line's plain options from **`option_refs_json`** (`option_id`, quantity) (run 1 M-1). A linked option is its own `option_child` line with its own item recipe (B2). `recipe_version_ids.options[]` records each option's `quantity` (run 4 m-7). | | |
| | — `deal_part` lines: `plateCost` of that part line, with `deal_qty` = the parent deal line's quantity. | | |
| | — `deal` lines: `dealCost` over the deal's part results (so parts are costed **before** their deal), with recipe ids `{ item: null, options: [] }`. | | |
| | — A **fix** return line is not costed (C14). A **remake** line is costed **from the returned line** (owner Q-3 (a); run 4 M-1, M-2): the returned line's `item_id`, `sale_unit`, `quantity` (its weight), `option_refs_json` and `deal_qty`, **plus** each live station-less `option_child` of the returned line costed as its own item line at **the child line's own `order_lines.quantity`** (= option qty × parent qty for a piece parent, `build-submit.ts:240–241`; **not** `option_quantity`, which is per parent unit) and summed into the remake's one cost; `recipe_version_ids.linked[]` lists them with that quantity (targeted check M-2). For a deal part, the returned line's **parent deal line's** quantity is `deal_qty`. **Remake chains:** a served remake can be returned again (`return-to-kitchen.ts:123–135`), so read 1 walks `return_of` with a bounded `WITH RECURSIVE` inside the order (depth ≤ 5, still one statement) to the **first non-return line** and its parent deal line, and costs from there (targeted check m-1). The remake's own `order_item_id`, `units`, `return_of` and money (0) are kept. | | |
| | — `line_cost_minor = roundMinor(value)`, once. `cost_status` is `plateCost`'s / `dealCost`'s status. | | |
| | — A weighed line whose `quantity` is null at its costing point (voided before weighing; or live and unweighed in a carried order at the day close) has `line_cost_minor = null`, `cost_status = 'partial'`, recipe ids still recorded. If it is weighed later while its placing day is still open, C4a re-costs it at the next costing point; once its placing day is closed, a later weight is ignored (Q-B). The close refuses a bill while a **live, non-return** weighed line is unweighed (`close-split.ts:323`); a remake takes the original's weight (above), so a null quantity here is only a voided line or a carried order. **No recipe beats no quantity:** on a hub without inventory such a line is `no_recipe`, cost 0 (C8; run 4 m-4) | | run 1 M-7, run 4 M-1 |
| C7 | **Cost basis = menu cost.** `cost_basis` is `'menu'` on every v1 event (I12 label "Menu cost"). 08d's `todaysCost` (MWA) is not used. Another basis is a new event version (§12.4) | Part A row "08c". One basis keeps FC % comparable day to day | — |
| C8 | **`CostInputs` are memoised per applied config** (one memo for module 08, `apps/hub/src/inventory/inputs.ts`, shared with 08d, 08d Dp-22). One `buildCostInputs` per applied snapshot, keyed by the **config object** (`WeakMap<BranchConfig, CostInputs>`; no 01a change). The `onBranchConfigApplied` hook gets the new config as `next` — the same object the poller swaps in (`config-poller.ts:253`) — and only registers `tx.onCommit(() => { try { warm(next) } catch (e) { log } })`. It does not read `currentConfigEntry()`, because the poller's own swap is registered **after** the hooks and runs after 08c's callback (`config-poller.ts:261–262`; run 3 T-1). A close looks up `currentConfigEntry()?.config` in the map. `snapshotHash` is only logged. The hook runs before COMMIT (`branch-config-holder.ts:30–31`), so warming only in `onCommit`, inside a try, means a `buildCostInputs` bug can never roll back an apply or turn a committed apply into a 500 (`writer.ts:112` runs `onCommit` callbacks without a try; run 2 n-3). Also warmed at boot. A miss still builds lazily. One entry. **Not configured** (key absent, or no items) → `OrderCosted` is **still written**, every line `no_recipe`, `line_cost_minor: 0`, recipe ids as `plateCost` returns them (`item: null`, options listed with null versions; run 4 m-4), so coverage reads 0 %, never a silent 100 % | 08 v1.2 n-8, T-3 | — |
| C9 | **Comp category per chip (owner OQ-6 (a), Q-D).** `COMP_CATEGORIES = ['staff_meal', 'owner_meal', 'guest_comp', 'remake_quality', 'other']` (`@pos/domain/src/inventory/comp-categories.ts`). The UI label is "Kind". | R39-C5. A parallel array keeps the chips' wire, snapshot shape and every chips reader unchanged (R29). Stamping keeps history right after a rename or re-category. The name avoids `COMP_KIND` (run 1 m-1) | 01a A-1, 01b B-1, 02b O-1 |
| | — **Config:** `branch_engine_settings.comp_reason_chip_kinds TEXT[]` (column name kept short; values are categories), index-aligned with `comp_reason_chips`, replaced as a whole with them. Delivered as an optional `engine_settings` key; absent → every chip `'other'`. | | |
| | — The fixed client "Other" chip (`reason_code 'other'`, 02b v1.0.11) is category `'other'`. | | |
| | — **Stamping:** the category is resolved **when `LineComped` is written** (direct, or at `apply`): label match on `trim(lower(label))` against the applied chips, the **first** matching chip wins (the client trims and drops exact duplicates, the cloud allows both; run 4 m-2); no match → `'other'`. **Every** `LineComped` of one comp (deal parts, option children; `planComp` writes one per touched line, `ledger.ts:239`) carries the same `comp_category`, `consumed_by` and `consumed_by_kind` (`CompMeta` extended; run 1 m-2). | | |
| C10 | **Default categories.** The default chips "Late", "Wrong item", "Quality", "Guest" get `guest_comp`, `remake_quality`, `remake_quality`, `guest_comp`. The migration first applies 01a v2.4.4 (drop "Other" from the default and from every stored list; an emptied list takes the new default), then backfills each branch's categories by those four labels (case-insensitive), every other label `'other'`. **No new chip is added** (owner OQ-7 (a)); no owner-app hint | R39-C5; run 1 B-1 | 01a A-0, A-1 |
| C11 | **Who ate (R39-C5; owner OQ-8, Q-5 of 2026-12-08).** `CompLine` and `LineComped` carry two optional fields: `consumed_by` (an id) and `consumed_by_kind` (`'staff'` \| `'meal_person'`). | Who ate is a fact about a person, never free text. The meal person's phone stays in the cloud, so the later WhatsApp slice reads it there (§12.4) | 02b O-1 |
| | — **Owner meal** (chip category `owner_meal`): `consumed_by` **required**, kind `meal_person`, an **active** person of the applied snapshot's `meal_people` (C11a). Missing → `400 VALIDATION_FAILED { issues: [{ path: 'consumed_by', message }] }`; unknown or archived → `404 MEAL_PERSON_NOT_FOUND { meal_person_id }`. | | |
| | — **Staff meal** (`staff_meal`): `consumed_by` **optional**, kind `staff`, any staff member in `ctx.directory` **with or without a PIN** (PIN staff and `noPinStaff()`; run 4 m-3); else `404 STAFF_NOT_FOUND { staff_id }`. | | |
| | — Any other category: both fields must be absent, else `400 VALIDATION_FAILED` (path `consumed_by`). A wrong kind for the category → the same 400. `path` is a dotted string as `route.ts:620` (run 1 M-6, run 2 n-1). | | |
| | — Carried in the comp request's `values` as `consumed_by` / `consumed_by_kind`, each `.nullable().default(null)`, so requests raised before the upgrade still parse (run 1 M-10). | | |
| | — **At `apply`** the category is re-resolved (C9). When it no longer matches what was sent (a chip re-categorised between request and approval), both fields are written as `null` and `sale_cost.consumer_dropped` is logged; an owner meal that lost its person is still applied. An approval is never refused over it (run 1 M-10). | | |
| C11a | **Meal people (owner 2026-12-08).** An owner-managed list per tenant: `{ meal_person_id, name (1–60), phone (7–19 digits, an optional leading `+`), archived }`, cloud table `meal_people` (§5.2), owner-only writes (01b B8, the 08a write pattern: row + `config_audit` + the B16 bump of every branch of the tenant). The hub receives **names only**: optional snapshot key `meal_people: [{ meal_person_id, name, active }]` (row A-2), archived people kept with `active: false` so old reports still show the name. The staff picker lists active people only. The phone never leaves the cloud: not in the snapshot, not in an event, not on a device | Keeps the WhatsApp slice a pure add-on: it reads `LineComped { consumed_by_kind: 'meal_person' }` (after 06 sync) and the phone from this table | 01a A-2 |
| C12 | **Usage counts the food, from the live ledger.** For each line of the day, in units of the line: | 08 v1.2 S12 / R-c verbatim; 02b §3.4 | — |
| | — `live = units − removed − voided`; `comp = comped_units`; `sold = live − comp`; | | |
| | — `void_waste` = voided units with disposition `wastage` or `other`; `staff_meal` = voided units with disposition `staff_meal`; voided `moved` or `null` → nothing. | | |
| | Each figure is `explodeUsage(line) × figure / units`, per stock item, as exact fractions. `theoretical_usage = sold + comp + void_waste + staff_meal` (08d's formula). Comps of every category go in `comp`; the category is a report breakdown (C18). The shares come from `usageShares` (§4.4). | | |
| C13 | **Void outcome** (R39-C10, R39-C11). Dispositions come only from `ItemVoided.disposition`, summed per `order_item_id` over the order streams of the day's orders (one read, §6.4). `moved` excluded (back to pre-cooked stock, counted when drawn); `null` (never started) excluded; `other` counts as wastage | 04 V3; S12 | 04 unchanged |
| C14 | **Kitchen return lines (owner OQ-3 (a), OQ-4 (a)).** A line with `return_of` is a **remake** when an `ItemReturned` on its order stream names it as `replacement_order_item_id`; otherwise it is a **fix** (run 1 B-2). | O20: the replacement is the only free line. D12: original + remake are both consumed | P-4 |
| | — **Remake:** costed from the returned line (C6); all its live units count in **`comp`**, and its usage explodes the returned line's item, weight, options and linked children. The original line stays `sold` (still billed), unless comped or voided. | | |
| | — **Fix** (re-plating or warming the same dish): **excluded**, never costed. | | |
| | — Every read decides the mode the same way: an `EXISTS` on `ItemReturned` for **return lines only** (`order_lines.return_of IS NOT NULL`, rare), on the line's own order stream (`events_stream`). So a remake with no cost row (a failed costing) is still a remake: it counts in `uncosted_lines` and is uncovered, never silently dropped (run 2 n-6). | | |
| | — A comp of category `remake_quality` on the original counts like any comp, so "original + remake both consumed" holds (D12). | | |
| C15 | **Returns after the bill (owner OQ-5 (a)).** The returned units were cooked and served, so they **stay in `sold`**. Their money leaves revenue through the credit invoice (C18), so FC % rises — which is true. The day detail lists returned units (§6.6) | The food left the kitchen; a return gives money back, not stock | P-4 |
| C16 | **Weighed, deal, option-child and cooked-stock lines.** | 08b B10, N-5; 08d R-b; 08d OQ-10 | — |
| | — A weighed line (`sale_unit` g / ml, `units = 1`) explodes by its **costed** `quantity` (`sale_line_costs.quantity`, kept equal to the live weight by C4a while the line's placing day is open), never the live one after that day closed (owner Q-B). Costed with `quantity` null → adds nothing; every stock item its recipe touches (exploded at quantity 1 to find them) is marked `partial`; the line counts in `uncosted_lines`. | | run 1 M-7 |
| | — Deal headers explode nothing: their parts do. `option_child` lines explode as their own item lines. | | |
| | — A line drawn from pre-cooked stock (`from_stock`) explodes like any line. Its recipe's prepared line (e.g. PAYE-COOKED) explodes to raw through that item's **current** published batch recipe (B11, R-b). So 08d's cooked count and the sales meet in raw units. | | |
| C17 | **Attribution, seq and coverage** (S12 verbatim; owner OQ-10 (a), Q-A). | S12 / R-c; run 1 M-3, M-8 | — |
| | — **One placing-day rule for costing and usage (run 2 n-5):** a line's seq is `order_lines.added_seq` (the seq of the `ItemAdded` copy that `order_lines` keeps, the first by seq; §2). It belongs to day D when `D.open_seq < added_seq < ` the next `BusinessDayOpened`'s seq (or no next open). So a line added between D's close and D+1's open (refused by `SubmitOrder` today) is D's in both places. `OrderCosted.business_day_id` is stamped by this rule. A line with **no** `BusinessDayOpened` below its `added_seq` (a dev hub with orders from before 01a's business day, a restore without the hub stream) has no placing day: it is **skipped** at costing (the rest of its order is costed), logged `sale_cost.line_without_day` at warn once per close, and stays uncosted (run 3 m-6). A carried order's lines stay with their placing day; a line added on D+1 belongs to D+1. Comps, voids and returns that land later stay with the line's day. | | |
| | — **The day's line set comes from `order_lines.added_seq`, not from the cost rows** (§6.4 read 1). So a line without a cost row — any day closed before 08c shipped, a day-close costing failure (C2a), a carried order still unbilled — is still a line of the day. | | |
| | — `sold_after_count` = the part of `sold + comp` from lines with `added_seq > count_seq_by_item[item]`. | | |
| | — **Coverage by revenue:** a line is *covered* when it has a cost row with status `costed`; a deal is covered when every part is. Revenue is C18's per-line net. `coverage_bp = revenue = 0 ? 10 000 : divRound(Σ covered revenue × 10 000, Σ revenue)`. An uncosted line with revenue is uncovered, so a day with sales and no cost rows reads **0 %**, never 100 % (C8). | | |
| | — **⚠️ Added 2026-12-27 (owner D-8, QA P3-05): the delivery charge is out of the coverage.** Owner: "Keep the delivery charge out of the 95 % calculation. It is not food and can never have a recipe." A line whose `item_id` is the applied config's `delivery.charge_item.item_id` (E3-11's test, 12 CH-1) counts neither in Σ covered revenue nor in Σ revenue **of `coverage_bp`**. Food Rs 1,900 with full recipes + Rs 150 charge → 10 000, not 9 268; no food revenue left → 10 000, as revenue 0. A dish without a recipe counts against it as before. **Unchanged:** `revenue_minor`, FC %, FC % all and every sales, bill and day-close total keep the charge. No charge item in the config → nothing changes. One place, `usageOf`: the sheet, §6.6 and the owner view's day (07) all take it from there; 0 statements more. A closed sheet is immutable and keeps its percentage and flags; §6.6 sums an old day anew, so its percentage can rise. | owner D-8 | — |
| | — Per-item `status = 'partial'` when any exploded line touching the item was partial, **or** the item is in the explosion's **`partial_items`** (08b returns the stock items it had to leave out: missing yield, unresolvable unit, depth; row P-5; 08d-rc M-3). So a beef line dropped for a missing yield marks **beef** `partial`. A line whose recipe version is gone explodes to nothing and names no item: only coverage shows it (run 1 m-14). 08d marks the sheet by coverage and by item status. | | |
| | — **⚠️ Changed by 08 v1.4.1 (AD-36, AD-44): covered = cost row `costed` and its explosion under the applied config is not partial; reasons in §6.6 order: `no_cost_row`, `item_no_recipe`, `option_no_recipe`, **`recipe_not_in_config`**, `partial_cost`.)** **Strict coverage, made visible (owner Q-4 (a); run 4 M-6).** A `partial` line is uncovered, also when its only gap is a recipe-less plain option ("less spicy"). The day detail returns `uncovered_top` (§6.6): the ten largest uncovered revenues with a reason (`item_no_recipe`, `option_no_recipe`, `partial_cost`, `no_cost_row`), so the owner knows to publish an empty recipe for "Less spicy" (08b B6 allows a 0-cost option recipe). | | |
| C18 | **Revenue = ex-tax net per line, read from the invoices at query time** (run 1 YAGNI 2). For each of the day's lines: Σ over its invoice lines (`invoices.doc_json` → `$.lines` where `order_item_id` = the line, on the **distinct** bills of the day's orders via `bill_orders`, so a multi-order bill is read once, run 2 N-3), **+** for the `sale` series and **−** for `credit`, of `invoiceLineNet`. | Owner: "FC % on ex-tax `base_minor`, using the `prices_include_tax` setting". The invoice is the only place where discount and tax are split per line | — |
| | — `invoiceLineNet = base_minor − discount_minor − (prices_include_tax ? Σ taxes[].tax_minor : 0)` (G-8 confirmed by run 1: inclusive `base_minor` is gross, `compute.ts` `spreadPart`). | | |
| | — A reopen nets to the re-issued invoice; a return lowers revenue by its credit. A return's credit lines come from a re-spread (`billing/returns.ts:225–240`), so a line's net can be ±1 minor off and a fully returned line can keep a residue of ±1; this is accepted (run 1 m-12). | | |
| | — Service charge and rounding are not line revenue. A comped line's share is already 0 in `base_minor`. A line whose bill is not closed yet has no revenue (no `bill_orders` row): a carried, part-paid bill shows its cost on its placing day but its money only after its last close on a later day, so a closed day's figures can still change (run 2 n-9). | | |
| | — **FC %** (menu cost) = `divRound(sold cost × 10 000, revenue)`. **FC % all** = (sold + comp + void waste + staff meal cost) ÷ revenue (owner OQ-12 (a)). Revenue 0 → "—". | | |
| | — **Sales are by the order's day, not the invoice's day (owner Q-A).** The report says "Sales (by order day)" with the note ("day report", not "Z report", AD-43) "can differ from the Z report when a bill was carried, reopened or returned on another day; a bill still open on a later day adds its sales when it closes" (run 1 M-8, run 2 n-9). | | |
| | — Below 9 500 bp coverage the report and 08d mark the day **"Unreliable — recipes cover N % of sales"** (R39). | | |
| C19 | **Performance bound (owner OQ-11 (a)).** | 03a perf budget belongs to the order path | 05 row Q-2 |
| | — **⚠️ Changed by 08 v1.4.1 (AD-35): "None is a statement" means no handler statement; the `sale_cost` checkpoint UPDATE is one statement per append call, so whole-append pins in other modules moved + 1.)** **Order submit:** 08c folds no `ItemAdded`, `ItemVoided` or `LineComped` and adds **no statement** to any order or engine command. Its standing costs on the order path: the registry's checkpoint `UPDATE` **once per append call** (00 M48); one more value in 02b's existing `order_lines` `INSERT` (`added_seq`, row O-3) and one entry in its index `order_lines_added_seq`; one entry in `orders_not_day_closed` per `OrderPlaced` (deleted at the day close) (run 2 n-8). None is a statement; all are inside the 03a perf run of task 28. Run 1 m-10 sized it: one PK update inside an 8.9 ms p99 `SubmitOrder` (03a §7.1, dev laptop), negligible for the 50 ms gate. It adds a little to 00 #79's 5 ms no-op budget (already ≈ 7 ms on the dev box). The 08c projection is added to the pilot-box run of 03a task 28. A new projection's first boot replays the whole event store (`catchUp` from seq 0); fine before the pilot. | | |
| | — **Bill close (last split only):** +1 handler read, + 1 fold per `OrderCosted`. The placing day is found by joining the lines to a `MATERIALIZED` CTE of the `BusinessDayOpened` seqs from the one below the lowest `added_seq` onward (`events_branch_stream`, `hub` stream), not by a per-line subquery (run 4 m-5). CPU: `plateCost` per line; a 40-line bill must add ≤ 10 ms p95 on the pilot mini PC, warm memo and cold memo (`test:perf`, §10). | | |
| | — **Day close:** +1 handler read, + 1 fold per `OrderCosted`. | | |
| | — **`theoreticalUsage`: 3 fixed reads per day, and bounded work per read (run 2 N-4).** Read 1 is an index range on `order_lines_added_seq` (no event scan). Read 2 reads the invoices of the day's distinct bills by key. Read 3 is the one event-store pass: the day's orders' streams by `events_stream` (`:order_ids` bound from read 1), filtered to `ItemVoided`. In memory, `explodeUsage` runs **once per distinct key `(recipe_ids_json, sale_unit, quantity, option_refs_json, deal_qty)`**; the value is the **whole line's** usage and is used as `× figure / units` (C12) with no further scaling (run 3 m-2, run 4 M-4). 08d's `CloseDailySheet` runs it **once** inside the writer (08d Dp-5: one-day period), so the budget is: `theoreticalUsage` ≤ 50 ms on the **pilot box** at the 03a peak day. **⚠️ Changed by 08 v1.4.3 (owner 2026-12-10, budget):** budget **≤ 500 ms** (p95) on the pilot box, and the whole `CloseDailySheet` ≤ 500 ms; laptop Z2 2026-12-10: 154 ms / 172 ms. The `test:perf` row records **read 1, read 2, read 3 and the in-memory step separately**, so a miss names its lever: read 3 → a `sale_cost` fold of `ItemVoided` into a per-line disposition table (+1 fold on 04's void commands, not the order path); the in-memory step → a per-day memo of explosions. The owner rules then. `CloseDailySheet` is still offered after the day close (row P-3), but with one day its writer hold is ≈ the 50 ms budget, so a morning close during service is safe. Indicative probe (run 3, cloud VM, not the pilot box): read 3 on a 28k-event day 21 ms cold, 6 ms warm. | | |

### 3.2 Line outcome table (one line, its units)

| Unit state (02b §3.4, 04) | Usage column | Costed (`OrderCosted`) | Revenue |
|---|---|---|---|
| live, not comped | `sold` | yes | invoiced net |
| live, comped (any category) | `comp` | yes | 0 (share comped) |
| live, on a remake line | `comp` | yes | 0 |
| live, on a fix line | — | no | 0 |
| removed (stage 1) | — | yes (cheap, uniform) | 0 |
| voided, `wastage` / `other` | `void_waste` | yes | 0 (refund) |
| voided, `staff_meal` | `staff_meal` | yes | 0 |
| voided, `moved` | — (back to pre-cooked stock) | yes | 0 |
| voided, `null` (never started) | — | yes | 0 |
| live, returned after the bill (`ItemsReturned`) | `sold` | yes | net of the credit |
| weighed, costed with `quantity` null | — (items `partial`) | yes, money null; re-costed by C4a if weighed while its placing day is open | as invoiced (0 if voided) |
| weighed, weight corrected after costing, placing day still open | as the new weight | re-costed, `trigger: 'weight_change'` (C4a) | the new weight's invoice |
| weighed, weight corrected after the placing day closed (cross-day reopen) | as costed | no (Q-B) | the new weight's invoice (FC % for that line off by the correction; accepted) |
| any, no cost row (pre-08c day, failed day close) | — | no | as invoiced → uncovered |

### 3.3 When a line is costed

```
ItemAdded (day D) ──► … ──► last split close (OrdersBilled) ──► OrderCosted{trigger:'bill_close'}  (lines with no cost row)
                     └──► day close, order still has day_closed_at NULL, line has no cost row ──► OrderCosted{trigger:'day_close'}
bill-close costing failed ──► the bill closes anyway; the day close costs the lines (C2a)
reopen ──► re-close ──► OrderCosted only for lines added since; none → no event
carried to D+1, billed ──► lines of D already costed; lines added on D+1 → costed at that close (business_day_id = D+1)
weight changed after costing, placing day still open ──► next costing point: OrderCosted{trigger:'weight_change'} for that line (C4a)
weight changed after the placing day closed (incl. a cross-day reopen) ──► ignored (Q-B)
kitchen remake ──► costed with its order, from the returned line (C6)
```

---

## §4. Contracts

### 4.1 Consumes

| From | What | Used for |
|---|---|---|
| F | envelope, `order` stream, §6 | §6.7 |
| 00 | projection registry, hub admin pages, M89 `permissions`, `/admin/queries/:resource`, `ctx.directory` (PIN staff, `noPinStaff()`), `ctx.clock` | §5, §6.5, C11 |
| 01a | `currentConfigEntry()` (`config`, `snapshotHash`, `configVersion`), `onBranchConfigApplied`, `engine_settings.comp_reason_chips` / `comp_reason_chip_kinds`, `registerDayCloseAppender`, `BusinessDayOpened` / `BusinessDayClosed`, snapshot `meal_people` (A-2) | C3, C8, C9, C11a |
| 02b | `order_lines` (units, removed, voided, comped, quantity, `option_refs_json`, `option_quantity`, `return_of`, `parent_order_item_id`, `line_kind`, `item_id`, `deal_id`, `sale_unit`, `station_id`, `name`), `orders.day_closed_at`, `order_lines.added_seq` (O-3), `ItemReturned` (remake), `LineComped` (+O-1), `CompLine` (+O-1), `planComp` / `CompMeta` | C6, C12 – C14 |
| 04 | `ItemVoided { order_item_id, units, disposition }` | C13 |
| 05 | `registerBillCloseAppender` (row Q-1), `bill_orders`, `invoices` (`series`, `prices_include_tax`, `doc_json.$.lines`), `bill_return_lines` (report only) | C2, C15, C18 |
| 08 Part A | `effectiveMenuPrice` (inside `plateCost`), I12 labels | C7 |
| 08 Part B | `buildCostInputs`, `plateCost`, `dealCost`, `explodeUsage` (+ `partial_items`, row P-5), `roundMinor`, `Fraction` (`packages/domain/src/inventory/costing.ts`) | C6, C8, C12, C17 |

### 4.2 Exposes

| Export | Shape | Statements | Used by |
|---|---|---|---|
| `theoreticalUsage(db, { business_day_id, count_seq_by_item: Map<string, number> })` (`apps/hub/src/inventory/usage.ts`) | **R-c verbatim:** `→ { items: Map<stock_item_id, { sold, comp, void_waste, staff_meal, sold_after_count /* each { num: bigint, den: bigint } in stock units */, status: 'costed' \| 'partial' }>, coverage_bp: number, revenue_minor: string }` | **3, fixed, bounded** (the day's lines from `order_lines.added_seq` with their cost rows, if any; the invoice lines of their distinct bills; the `ItemVoided` payloads of their orders, C19). `CostInputs` from the memo: 0 | 08d `CloseDailySheet` (once per day of the period), §6.6 |
| `OrderCosted` v1 schema (`packages/events/src/events/order/OrderCosted.v1.ts`) | §6.7 | — | 07 later, 06 later |
| Cloud `GET` / `POST /v1/admin/meal-people`, `PATCH /v1/admin/meal-people/:meal_person_id` | §6.8 | 1 / ≈ 9 / ≈ 10 (metered) | owner app |
| `COMP_CATEGORIES`, `CompCategory`, `MEAL_CATEGORIES` (`@pos/domain/src/inventory/comp-categories.ts`) | the five categories | 0 | 01a, 01b, 02b, owner app, report |
| `usageShares(row)`, `invoiceLineNet(line, prices_include_tax)`, `compCategoriesOf(compRows, comped_units)` (`@pos/domain/src/inventory/sale-cost.ts`, pure) | §4.4 | 0 | hub, tests |

### 4.3 Requirements carried to other modules

| To | Requirement |
|---|---|
| 08d (Part D) | `CloseDailySheet` calls `theoreticalUsage` **once** (the period is one business day, 08d-rc Q-2): 3 statements. The "Unreliable" mark uses 9 500 bp coverage (C18); item `status` now also names items left out of an explosion (`partial_items`, C17), so `usage_partial` lands on the right item (08d-rc M-3). The `staff_meal` column holds **voided** staff meals; comped staff meals are in `comp` (08d labels it "Staff meal (voided)", 08d-rc m-10). Unknown day → `404 BUSINESS_DAY_NOT_FOUND` in all of module 08 (08d-rc m-9) |
| 07 | Sales cost by item, category, hour and staff reads `OrderCosted` (`item_id` / `deal_id` on each line; the latest event per line wins, `weight_change` after the first) + the ledger. Comp cost by category reads `LineComped.comp_category` (absent on events before 08c → `other`) |
| WhatsApp slice (later, owner 2026-12-08) | Reads `LineComped { comp_category: 'owner_meal', consumed_by_kind: 'meal_person', consumed_by }` after 06 sync, the line's `OrderCosted` cost, and `meal_people.phone` in the cloud. 08c sends nothing |
| 06 | `OrderCosted` is an `order`-stream event and syncs with its stream once 06 exists. No cloud read model until then |
| 02b audiences | `OrderCosted` is in no device audience (02b has no catch-all on `order`, `orders/audiences.ts:6`): cost data never reaches tablets or the cashier (run 1 m-15; test 33) |

### 4.4 Shared types

```typescript
// @pos/domain/src/inventory/comp-categories.ts
export const COMP_CATEGORIES = ['staff_meal', 'owner_meal', 'guest_comp', 'remake_quality', 'other'] as const;
export type CompCategory = (typeof COMP_CATEGORIES)[number];
export const MEAL_CATEGORIES: readonly CompCategory[] = ['staff_meal', 'owner_meal']; // C11
export const CONSUMER_KINDS = ['staff', 'meal_person'] as const;                        // C11

// @pos/domain/src/inventory/sale-cost.ts (pure, browser-safe)
export interface LineUsageUnits { units: number; sold: number; comp: number; void_waste: number; staff_meal: number }
export function usageShares(r: { units: number; removed_units: number; voided_units: number; comped_units: number;
  is_remake: boolean; voids: { wastage: number; staff_meal: number; other: number } }): LineUsageUnits;
export function invoiceLineNet(l: { base_minor: number; discount_minor: number; taxes: { tax_minor: number }[] },
  prices_include_tax: boolean): number;
// 08c convention (not 02b's): comps kept earliest-first; units trimmed latest-first down to comped_units (run 1 m-3).
export function compCategoriesOf(rows: { seq: number; comp_category: CompCategory; consumed_by: string | null;
  consumed_by_kind: 'staff' | 'meal_person' | null; units: number }[], comped_units: number):
  { comp_category: CompCategory; consumed_by: string | null; consumed_by_kind: 'staff' | 'meal_person' | null; units: number }[];
```

### 4.5 Changes to other specs (R26) — *proposed; applied at approval with the next free number of each target*

Bases are `module-02b-tk` @ `c23902199`. **Applied at approval on the next free version of each target at that moment**, each with a changelog entry **and** "⚠️ Changed by 08c v1.1 (row X)" markers in **every section the row names** (run 4 B-1, M-5).

| Row | Target, section | Change | Why |
|---|---|---|---|
| Q-1 | **05 v1.0.71 → next**, §6.12 `CloseSplit` step 6, §4.2 Exposes (`registerBillCloseAppender`, `close-hooks.ts`), `apps/hub/src/billing/close-hooks.ts` (new) | `registerBillCloseAppender(fn: (ctx, { bill_id, order_ids }) => EventDraft[])`: an ordered list, a repeat registration is ignored, reset for tests (the `registerDayCloseAppender` pattern). `CloseSplit` calls it **only at the last open split**, right after the `OrdersBilled` / `BillClosed` drafts, and appends the returned drafts in the same transaction. Not called by `BillClosedEmpty`, `ReopenBill`, `ReturnFromInvoice` or an earlier split close. An appender must not throw (08c C2a) | C2 |
| Q-2 | 05 §6.12 Statements | `CloseSplit` at the last open split: **+1 handler read** per registered appender that reads (08c: 1), so the pinned "13 handler statements" (`test/billing/close-split.int.test.ts`, the pinned handler-statement test) becomes 14 at the last split and stays 13 at an earlier split. Folds are listed separately: + 1 `sale_cost` fold per `OrderCosted`. `ReopenBill`, `ReturnFromInvoice` and the earlier split closes: **no change** (no revenue fold any more). **Events:** the last split close appends + n `OrderCosted` (one per order with an uncosted line, **also when inventory is not configured**, C8); the 05 tests that pin appended event lists, frames or seqs are updated with a Q-2 comment. The test hub registers 08c's hooks **by default** (as the boot does), so 05 / 01a fixtures see them unless a test resets the lists (run 2 n-11) | C19; run 1 M-11 (3) |
| O-1 | **02b v1.0.46 → next**, §3.9, §6.19, `LineComped.v1.ts`, `orders/commands/comp-line.ts`, `orders/ledger.ts` (`CompMeta`) | (1) `LineComped` gains **`comp_category?: CompCategory`**, **`consumed_by?: string \| null`** and **`consumed_by_kind?: 'staff' \| 'meal_person' \| null`**, optional and additive (R29), no version bump; absent reads as `'other'` / `null`. (2) `CompLine { …, consumed_by?, consumed_by_kind? }`: rule C11 (`400 VALIDATION_FAILED` path `consumed_by`; `404 STAFF_NOT_FOUND`; `404 MEAL_PERSON_NOT_FOUND`), after the existing payload checks and before the line guard; 0 new statements (directory and snapshot in memory). (3) `CompValues.consumed_by` / `consumed_by_kind`: `.nullable().default(null)`. `apply` re-resolves the category (C9) and drops both fields when they no longer fit (C11). (4) `CompMeta` (a `Pick` of `LineCompedPayload`, `ledger.ts:233`) carries the three fields, so every cascaded `LineComped` gets them. (5) `planCompRemoval` / `LineCompRemoved` unchanged. (6) §5: hub index `orders_not_day_closed` on `orders` (in 08c's hub migration; 02b's table, no column change) | C9, C11, §6.2 |
| O-2 | **⚠️ Changed by 08 v1.4.1 (AD-29 / G-3): the staff-meal picker = `staff-roster` PIN staff + its additive `no_pin_staff: [{ staff_id, name }]` (00 §6.19 as built).** 02b §8 (client), `features/staff/orders/` comp dialog | After a chip whose category is **`owner_meal`**: a **required** "Who ate?" picker of the active **Meal people** (from the applied snapshot; Send stays disabled until one is chosen). After **`staff_meal`**: an optional "Who ate?" picker of every staff member, **with and without a PIN** (the lists the client already has). Other chips: no change. The approval card is **unchanged** (no 01d change) | C11; run 1 M-5, run 4 m-3 |
| O-3 | **02b v1.0.46 → next**, §5 `order_lines`, `orders/projection.ts` `applyAdded`, hub migration (08c's, §5.1) | New column **`order_lines.added_seq INTEGER`** = the seq of the `ItemAdded` copy that `order_lines` keeps (the first by seq; the existing `ON CONFLICT DO NOTHING`). Filled by the **existing** `INSERT` of `applyAdded`, (`applyAdded(tx, p, at)`, `orders/projection.ts:279`), which takes `event.seq` as a 4th argument: no new statement. Index `order_lines_added_seq (added_seq)`. Refold by deleting the `orders` checkpoint (the `0021` pattern), so every stored line gets it. Readers other than 08c: none | C17, §6.4; run 2 N-2, N-4, n-5 |
| A-0 | **01a v2.15 → next (with A-1, A-2)**, §5.2a, cloud migration (the 08c migration's first statements) | Applies the unwritten **01a v2.4.4** migration: `comp_reason_chips` default becomes `ARRAY['Late','Wrong item','Quality','Guest']`; every stored "Other" (case-insensitive) is removed; a list left empty takes the new default (v2.4.4 Q-28). The v2.4.4 note "a new cloud migration, not yet written" is closed by this row | run 1 B-1 |
| A-1 | **01a v2.15 → next**, §5.2a `branch_engine_settings`, the snapshot `engine_settings` section, §8 owner Settings → Ordering page | New column `comp_reason_chip_kinds TEXT[] NOT NULL`, default `ARRAY['guest_comp','remake_quality','remake_quality','guest_comp']`, backfill by C10, CHECK equal length to `comp_reason_chips` and every value in `COMP_CATEGORIES`. A branch row inserted with every default (`issue-registration-code.ts:93`) passes the CHECK. Delivered as the **optional** snapshot key `engine_settings.comp_reason_chip_kinds`; the **hub** schema declares it as `z.array(z.string()).optional()` and reads an unknown value as `'other'`, so a category added later in the cloud never fails an apply on an older hub (run 4 m-1). No schema version bump (R29). The migration ends with the **release bump** `UPDATE branches SET config_version = config_version + 1;` (as `0017_max_delay.sql:16`). §8: the chips editor shows a "Kind" select per chip: "Guest (free)", "Remake / quality", "Staff meal", "Owner meal", "Other" | C9, C10 |
| A-2 | **01a v2.15 → next**, the snapshot section (tenant-level keys) | Optional snapshot key **`meal_people: [{ meal_person_id, name, active }]`** (no phone), built from `meal_people` (+1 statement in the snapshot builder; 01a's `GET /v1/sync/config` bound + 1); hub schema `z.array(z.object({ meal_person_id: z.string(), name: z.string(), active: z.boolean() }).passthrough()).optional()`; absent → empty list (no owner meal can be sent) | C11a |
| A-3 | 01a §6.18b | Note only: 08c registers a day-close appender after 05's (in the hub boot, after `billing/index.ts:185`). `CloseBusinessDay`'s count is plus 08c's **1 handler read**, folds + 1 per `OrderCosted` (the existing "plus registered appenders" rule). 01a tests that pin the close's event list gain `OrderCosted` only in fixtures with uncosted lines | C3 |
| B-1 | **⚠️ Changed by 08 v1.4.1 (AD-27 / G-2): "+1 read" is +0 — the locked branch row carries the stored chips; pinned at 7.** **01b v1.17 → next**, §6.10 (its PATCH statement line), `packages/events/src/admin/staff.ts` `BranchEngineSettings` | `comp_reason_chip_kinds: z.array(z.enum(COMP_CATEGORIES))`. Chips are matched by `trim(lower(label))`, first match (C9). Three PATCH shapes (run 4 m-10): **chips + kinds** → taken as sent, lengths must match; **chips alone** → the stored row is read (+1 read), unchanged labels keep their kinds, new labels get `'other'`; **kinds alone** → length checked against the stored chips (the same +1 read). A length mismatch → `400 VALIDATION_FAILED { issues: [{ path: 'comp_reason_chip_kinds' }] }`. The generic settings PATCH (`staff-roles/repository.ts:807`, `SET ${assignments}` over `BRANCH_ENGINE_SETTING_KEYS`) follows the same rules; **§6.10's statement line gains + 1**. The fixture `apps/cloud/test/config-sync/snapshot-v4.int.test.ts:145` (2 chips) also sets 2 categories (run 2 n-10, run 4 M-5) | C9 |
| H-1 | **00 v1.15 → next**, **M89 body**, §6.6 / §6.29 responses, §8 admin shell, `AdminAuthResponse` (`@pos/events/src/admin/hub.ts`), `apps/hub/src/auth/staff-directory.ts` `adminPermissions()` | (1) M89's `permissions` object gains a fifth additive key **`'view-reports'`**, true when the grant is `allowed` **or** `requires_approval` (a read cannot be approved, 05 §6.23a; this matches `requireViewReports`, `billing/queries/reports.ts:618–621`; **H-1 exports it**, it is module-private today); the other four keys stay `allowed`-only. (2) §8: admin side-nav entry **"Food cost"** and a home tile, shown when that key is true. (3) The `/admin/queries/food-cost-days` and `food-cost-day` resources call `requireViewReports(ctx.directory, ctx.session?.staff_id)` inside `handle`, as the X / Z queries do (`sessionKind: 'admin'`, the `print-queue.ts:46` pattern). The marker goes into the M89 row itself, not only the changelog (run 4 M-5) | §6.5, §6.6; run 1 M-4, run 2 n-2 |
| F-1 | Foundation v1.18 §6.2 + `@pos/domain/src/errors.ts` | Append `BUSINESS_DAY_NOT_FOUND` (404, `{ business_day_id }`; also used by 08d, 08d-rc m-9) and `MEAL_PERSON_NOT_FOUND` (404, `{ meal_person_id }`). No bump (R34) | §9 |
| P-1 | Module 08 file, Part A §4.3 row "08c" | "… until 08d's MWA exists for the item" becomes "… **08c v1.0 costs at menu cost only (`cost_basis: 'menu'`); MWA is not a sale-cost basis in the pilot**" | C7 |
| P-2 | Module 08 file, Part B §4.3 row "08c" | Adds after "08c stores `recipe_version_ids` per line": "**in `OrderCosted` (08c C1), costed once per line (C4), with `CostInputs` memoised per applied config object (C8)**" | C1, C4, C8 |
| P-3 | Module 08 file, Part D §6.7 Statements, S13 flag text, §8 | "08c's per day" becomes "**3 per business day** (08c §4.2)". The `usage_partial` / coverage reason uses 9 500 bp and reads coverage, not item status alone. The Close screen offers the close after the day close and says "Close the sheet after the day is closed" (no new rule, no error); with 08d's one-day period (Dp-5) the writer hold is one `theoreticalUsage` call | §4.3, C19 |
| P-4 | Module 08 file, Part D S12 | After "sold + comp lines": "**kitchen returns: a remake line counts in `comp`, a fix line is excluded; units returned after the bill stay in `sold` (08c C14, C15)**" | C14, C15; run 1 m-17 |
| P-5 | **⚠️ Changed by 08 v1.4.1 (AD-26 / G-1): a prepared item that cannot be exploded (no usable batch recipe, cycle, depth) is **not** named; the explosion is `partial` with an empty set (Dp-3 fallback).** Module 08 file, Part B §4.2 `explodeUsage` / `explodeStockItem` | **Additive, pure:** both also return `partial_items: Set<stock_item_id>` — the stock items the explosion had to leave out (missing yield, unresolvable unit, depth limit). Signatures otherwise unchanged; callers that ignore it are unaffected. 08c ORs it into item status (C17); 08d uses it for `cooked_partial` / `usage_partial` (08d-rc M-3) | C17 |
| R-1 | README | Module map row 08 → next with Part C; 08c status; rows 00, 01a, 01b, 02b, 05 | — |
| — | 04 | **No change** (read only: `ItemVoided.disposition`) | C13 |
| — | 03a / `@pos/engine`, 02a, 03b, 03c | **No change**: `OrderCosted` is in no replay list or fold | C19 |
| — | 01d | **No change** (the approval card keeps its fields; run 1 M-5 cut) | O-2 |
| — | 05a, 01c | **No change** from 08c (08d's 01c row is Part D's) | — |

---

## §5. Data model and migrations

### 5.1 Hub — `apps/hub/src/db/migrations/NNNN_sale_cost.sql` (the next free number **at PR time**; the base has `0041`; whichever of 08c / 08d merges first takes the lower number)

```sql
-- 08c C1/C4/C4a: one row per costed sale line, from OrderCosted only. bill_close / day_close: INSERT OR IGNORE (first wins);
-- weight_change: ON CONFLICT (order_item_id) DO UPDATE (C4a).
CREATE TABLE sale_line_costs (
  order_item_id      TEXT PRIMARY KEY,               -- served by every read (join on the day's lines)
  order_id           TEXT NOT NULL,
  quantity           INTEGER,                        -- sale-unit quantity costed; NULL: no weight known (C6, C16)
  recipe_ids_json    TEXT NOT NULL,                  -- { item, options: [{ option_id, recipe_version_id, quantity }], linked: [...] }
  line_cost_minor    INTEGER,                        -- NULL with quantity NULL
  cost_status        TEXT NOT NULL CHECK (cost_status IN ('costed','partial','no_recipe')),
  costed_seq         INTEGER NOT NULL,               -- the OrderCosted seq
  trigger            TEXT NOT NULL CHECK (trigger IN ('bill_close','day_close','weight_change'))
);
```

```sql
-- 02b row O-3: the first ItemAdded seq per line; filled by applyAdded's existing INSERT; refold below.
ALTER TABLE order_lines ADD COLUMN added_seq INTEGER;
CREATE INDEX order_lines_added_seq ON order_lines (added_seq);              -- §6.4 read 1: the day's lines
DELETE FROM projection_checkpoints WHERE projection = 'orders';             -- refold (the 0021 pattern)

-- 08c §6.2 (02b row O-1 (6)): the day-close sweep's candidate orders. orders_open excludes billed orders, and a
-- billed order of today still has day_closed_at NULL until this close; without this index the sweep scans all of orders.
CREATE INDEX orders_not_day_closed ON orders (order_id) WHERE day_closed_at IS NULL;
```

No index on `sale_line_costs` beyond its key: every read starts from the day's lines and joins by primary key. The two 02b indexes add one entry per line / per order on the order path (C19, run 2 n-8). `business_day_id` and `added_seq` stay in the event (C1) and are re-derived by the reads from the event store (C17), so the table has no copy that could disagree.

**Projection `sale_cost`** (one registered projection, one checkpoint):
- **Events:** `OrderCosted` only.
- **Fold,** one statement: `INSERT OR IGNORE INTO sale_line_costs … SELECT … FROM json_each(:lines)`; for `trigger = 'weight_change'` the same insert with `ON CONFLICT (order_item_id) DO UPDATE SET quantity, recipe_ids_json, line_cost_minor, cost_status, costed_seq, trigger` (C4a).
- `reset` deletes the table. Live, catch-up and rebuild give the same rows: the values come from the event.

No `ItemAdded`, `ItemVoided`, `LineComped`, `InvoiceIssued` or `InvoiceCredited` fold (C19; run 1 YAGNI 2).

### 5.2 Cloud — `apps/cloud/src/db/migrations/NNNN_comp_chips_meal_people.sql` (the next free number **at PR time**; the base has `0027`; one release bump)

```sql
-- 01a v2.4.4 (row A-0): the chips default without "Other"; stored "Other" removed; an emptied list takes the default.
ALTER TABLE branch_engine_settings
  ALTER COLUMN comp_reason_chips SET DEFAULT ARRAY['Late','Wrong item','Quality','Guest'];
UPDATE branch_engine_settings
   SET comp_reason_chips = COALESCE(
         NULLIF((SELECT array_agg(c ORDER BY i) FROM unnest(comp_reason_chips) WITH ORDINALITY t(c, i) WHERE lower(c) <> 'other'), '{}'),
         ARRAY['Late','Wrong item','Quality','Guest'])
 WHERE EXISTS (SELECT 1 FROM unnest(comp_reason_chips) c WHERE lower(c) = 'other');

-- 08c (row A-1): one category per chip, index-aligned.
ALTER TABLE branch_engine_settings
  ADD COLUMN comp_reason_chip_kinds TEXT[] NOT NULL
    DEFAULT ARRAY['guest_comp','remake_quality','remake_quality','guest_comp'];
UPDATE branch_engine_settings SET comp_reason_chip_kinds = (
  SELECT array_agg(CASE lower(c) WHEN 'late' THEN 'guest_comp' WHEN 'wrong item' THEN 'remake_quality'
                                  WHEN 'quality' THEN 'remake_quality' WHEN 'guest' THEN 'guest_comp' ELSE 'other' END
                   ORDER BY i)
  FROM unnest(comp_reason_chips) WITH ORDINALITY AS t(c, i));                                   -- C10 backfill
ALTER TABLE branch_engine_settings ADD CONSTRAINT comp_reason_chip_kinds_valid CHECK (
  cardinality(comp_reason_chip_kinds) = cardinality(comp_reason_chips)
  AND comp_reason_chip_kinds <@ ARRAY['staff_meal','owner_meal','guest_comp','remake_quality','other']);
-- 08c C11a (row A-2): Meal people, owner-managed, per tenant. The phone never leaves the cloud.
-- Cloud conventions (0018 / 0019): TEXT ids (ULID minted by the service), BIGINT ms times, owner writes FK owner_users.
CREATE TABLE meal_people (
  tenant_id       TEXT NOT NULL REFERENCES tenants (tenant_id),
  meal_person_id  TEXT NOT NULL,                                   -- ULID
  name            TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  phone           TEXT NOT NULL CHECK (phone ~ '^\+?[0-9]{7,19}$'),
  archived_at     BIGINT,
  created_by      TEXT NOT NULL,
  created_at      BIGINT NOT NULL,
  updated_at      BIGINT NOT NULL,
  PRIMARY KEY (tenant_id, meal_person_id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES owner_users (tenant_id, user_id)
);                                                    -- GET list and the snapshot read: by tenant_id (PK prefix)
-- config_audit entity 'meal_person' (the 0019 pattern; re-read the live list first, 01b D-5: last written by 0019).
ALTER TABLE config_audit DROP CONSTRAINT config_audit_entity_check;
ALTER TABLE config_audit ADD CONSTRAINT config_audit_entity_check CHECK (entity IN (
  'floor','table','station','batch_program','tax_class','category','menu_item','item_route','branch_settings',
  'staff','role','responsibility','branch','owner_user',
  'variant_group','stock_item','stock_item_branch','modifier_group','deal','deal_branch',
  'point','zone','billing_settings',
  'stock_item_unit','item_price','yield_profile',
  'recipe','recipe_version',
  'meal_person'));
-- release bump (0017 / MD-3 pattern): every branch's config_version + 1 so hubs receive the changes
UPDATE branches SET config_version = config_version + 1;
```

---

## §6. Commands, hooks, queries, events

Hooks and fixed reads in two hub batches, plus a small cloud batch (§6.8). No new hub command.

### Batch 1 — costing (writers)

#### 6.1 Bill-close appender `costOnBillClose(ctx, { bill_id, order_ids })` (`apps/hub/src/inventory/sale-cost/bill-close.ts`, registered through 05 Q-1)

| | |
|---|---|
| When | `CloseSplit` at the last open split, after `OrdersBilled` (C2) |
| Result | drafts; nothing in `CloseSplit`'s result |
| Failure | C2a: caught, logged, `[]` |
| Statements | **1 read**; folds: 1 per `OrderCosted` |

**Script:**
1. **Read 1** (one statement, CTEs): the bill's orders' lines with **no** `sale_line_costs` row:
   - `order_lines` (02b) `WHERE order_id IN (SELECT value FROM json_each(:order_ids))`, with `option_refs_json`, the parent deal line's `quantity`; for a remake, the **first original** (a bounded `WITH RECURSIVE` on `return_of`, depth ≤ 5), its parent deal line, and its live station-less `option_child` rows with their own `quantity` (C6);
   - **also** the weighed lines whose cost row's `quantity` differs from the live one **and whose placing open is the newest open, while `ctx.state.business_day.closed_at === null`** (C4a; the second condition is a bound flag, 0 statements);
   - `added_seq` from the line's own `order_lines` row (O-3; no `ItemAdded` read);
   - `remake`: for a line with `return_of` only, `EXISTS` an `ItemReturned` on its order stream whose `replacement_order_item_id` = the line (C14);
   - the placing day: from a `MATERIALIZED` CTE of the `BusinessDayOpened` seqs from the one below the lowest `added_seq` onward, joined by range (C17, C19; run 4 m-5). None → the line is skipped (C17, run 3 m-6).
2. Drop fix lines (`return_of` set and not a remake).
3. `inputs = memo(currentConfigEntry())` (C8).
4. Cost each line by C6: deal parts first, then their deal.
5. Group by `order_id`: one `OrderCosted` per order with ≥ 1 new line, `trigger: 'bill_close'`, `bill_id`; and one per order with ≥ 1 re-costed line, `trigger: 'weight_change'`, `bill_id` (C4a).
6. No line → `[]`.

| Edge | Answer |
|---|---|
| Split bill, 3 splits | Splits 1–2: nothing. Split 3 (last): one `OrderCosted` per order |
| Reopen → add a karahi → re-close | `OrderCosted` with only the karahi line; the others keep their first cost |
| Reopen → void a line → re-close | Nothing written (no uncosted line). The void is counted live (C12) |
| Takeaway paid first, food not cooked yet (05 QB-13) | Costed at the close. Cooking later changes nothing |
| Takeaway "addition after close" (05 #44e) | A new order with its own bill, costed at its own close |
| Held tablet round on the bill (05 S6b) | Costed with the bill |
| Weighed line voided before weighing | Costed with `quantity` null, money null, `partial` (C6) |
| Reopen → karahi weight 1 000 g → 1 500 g → re-close | `OrderCosted { trigger: 'weight_change' }` for that line at 1 500 g; the row is replaced (C4a) |
| Kitchen remake of a weighed karahi with raita as a station-less linked option | Costed from the original: its grams, its plain options and the raita child's own recipe; `costed` (C6) |
| Menu republished between ordering and paying | Costed with the new version (C5) |
| Inventory not configured | `OrderCosted`, every line `no_recipe`, cost 0 (C8) |
| A recipe version past the 3 kept | That line `partial` (08b) |
| Costing throws (bad stored JSON, a bug) | The bill closes; no `OrderCosted`; `sale_cost.failed`; the day close retries (C2a) |
| A line with no `BusinessDayOpened` below it | That line skipped, the rest of the order costed; `sale_cost.line_without_day` once per close (C17) |
| A draft fails `OrderCostedPayload` | That order dropped inside the try; the bill closes; `sale_cost.failed` (C2a) |
| An error that ended the transaction (`SQLITE_FULL`, `IOERR`) | Rethrown: `CloseSplit` fails as a whole, nothing committed; the retry starts clean (C2a) |
| The same `order_item_id` with a second `ItemAdded` on another order of the bill | One cost line: `order_lines` holds one row per id (C17) |

#### 6.2 Day-close appender `costOnDayClose(ctx)` (`apps/hub/src/inventory/sale-cost/day-close.ts`, `registerDayCloseAppender` after 05's)

| | |
|---|---|
| Failure | C2a: caught, logged, `[]`; the lines stay uncosted and show as uncovered (C17) |
| Statements | **1 read**; folds: 1 per `OrderCosted` |

**Script:**
1. **Read 1** (one statement, the §6.1 shape): the lines of `orders WHERE day_closed_at IS NULL` (this day's orders and carried ones; index `orders_not_day_closed`, §5.1) with no `sale_line_costs` row, with `added_seq`, the `remake` check and the placing-day subquery exactly as §6.1.
2. Drop fix lines. Cost by C6. One `OrderCosted` per order for new lines, `trigger: 'day_close'`, `bill_id: null`; one per order for re-costed lines, `trigger: 'weight_change'` (C4a).

| Edge | Answer |
|---|---|
| Order fully voided (cancelled) | costed; its voids count by disposition |
| `BillClosedEmpty` bill | its cancelled orders are costed here |
| Carried order (05 §6.25) | costed here under its placing day; billed on D+1 → its D lines are not costed again |
| Unpaid hand-over carried across several closes (05 QM-3) | costed at the first close only |
| A bill-close costing failed earlier today | those lines are costed here (the order has `day_closed_at` null until this close) |
| A live weighed line still unweighed (carried order) | costed with `quantity` null at D's close; weighed on D+1 → ignored, D is closed (Q-B) |
| A line added after D closed and before D+1 opened (refused by `SubmitOrder` today) | placing day = D (C17, the same rule as usage); logged `sale_cost.line_after_close` |
| No branch config (05 R-85 (2): the Z is skipped) | `OrderCosted` with `no_recipe`, `snapshot_hash: null`, `config_version: null` |

#### 6.3 `CompLine` widened (02b row O-1)

| | |
|---|---|
| Payload | `{ order_item_id, units, reason_code, note?, consumed_by?: string, consumed_by_kind?: 'staff' \| 'meal_person' }` |
| Checks | the existing ones, then C11 (`400 VALIDATION_FAILED { issues: [{ path: 'consumed_by', message }] }`; `404 STAFF_NOT_FOUND { staff_id }`; `404 MEAL_PERSON_NOT_FOUND { meal_person_id }`), then the line guard as today |
| Event | Every `LineComped` of the comp (cascade included) gets `comp_category`, `consumed_by` and `consumed_by_kind`. Approval: `values.consumed_by` / `consumed_by_kind` (default null); `apply` re-resolves the category from the config applied **at apply** and drops both when they no longer fit (C11) |
| Statements | unchanged (0 added) |

### Batch 2 — reads

#### 6.4 `theoreticalUsage(db, { business_day_id, count_seq_by_item })` (`apps/hub/src/inventory/usage.ts`)

**Read 1** (one statement): the day's bounds — `D.open_seq` = the seq of the `BusinessDayOpened` with `event_id = business_day_id`, and `next_open_seq` = the first `BusinessDayOpened` after it (or none), both on the `hub` stream (C17) — then the day's lines: `order_lines WHERE added_seq > :open AND added_seq < :next` with `:next` bound to the next open's seq, or to `9223372036854775807` when there is none, so the index range has **both ends** (`SEARCH … (added_seq>? AND added_seq<?)`; run 3 m-1), with:
- `units`, `removed_units`, `voided_units`, `comped_units`, `sale_unit`, `item_id`, `deal_id`, `line_kind`, `name`, `option_refs_json`, `parent_order_item_id`, `return_of`, `order_id`, `added_seq`;
- for a remake: the first original's `item_id`, `sale_unit`, `quantity`, `option_refs_json`, its parent deal's `quantity` (the same bounded `WITH RECURSIVE`); its linked children come from the stored `linked[]` with their quantities (C6);
- the parent deal's `quantity`;
- for a line with `return_of`: the `ItemReturned` `EXISTS` (C14);
- `sale_line_costs` (LEFT JOIN): `quantity`, `recipe_ids_json`, `line_cost_minor`, `cost_status`.

**Read 2:** the invoice lines of those lines: `invoices WHERE bill_id IN (SELECT DISTINCT bill_id FROM bill_orders WHERE order_id IN (SELECT value FROM json_each(:order_ids)))`, then `json_each(doc_json, '$.lines')` filtered to the day's `order_item_id`s, with `series` and `prices_include_tax` (run 2 N-3).

**Read 3:** the `ItemVoided` payloads (`order_item_id`, `units`, `disposition`) on the day's orders' streams: `events_stream` with `stream_type = 'order' AND stream_id IN (SELECT value FROM json_each(:order_ids)) AND event_type = 'ItemVoided'`. This is the one event-store pass (C19).

`:order_ids` is the distinct `order_id` set of read 1, bound as a JSON parameter (run 2 N-4): reads 2 and 3 never repeat read 1.

**Then, in memory:**
1. Drop fix lines (`return_of` set and no `ItemReturned`; C14).
2. Revenue per line = Σ `invoiceLineNet`, + sale − credit (C18).
3. For each non-deal line with a cost row: `usageShares` (C12 – C14), then `explodeUsage(inputs, line with its stored recipe ids, costed quantity for weighed lines)` (memoised by the C19 key; a remake explodes the returned line's item, options and `linked` children); add `usage × share / units` into the item's columns, as exact fractions, and OR the explosion's `partial_items` into item status (C17). A line with no cost row explodes nothing.
4. `sold_after_count` when `added_seq > (count_seq_by_item.get(item) ?? +∞)`.
5. Status and coverage by C16 and C17. `revenue_minor` = Σ line revenue, as a decimal string.

`CostInputs` = the current memo (08 v1.2: "a version id no longer in the **applied** snapshot → that line `partial`").

| Edge | Answer |
|---|---|
| Day with no lines | `items` empty, `coverage_bp` 10 000, `revenue_minor` "0" (reads 2 and 3 get an empty `:order_ids`) |
| A two-order seating, one bill | each invoice read once; each line's revenue once (N-3) |
| A remake whose costing failed | still a remake (`ItemReturned`), uncosted, uncovered, in `uncosted_lines` (n-6) |
| `business_day_id` unknown | the same empty answer (the caller, 08d, has already checked the day) |
| Day closed before 08c shipped, with sales | lines found, none costed → coverage 0, "Unreliable" |
| Day-close costing failed (C2a) | those lines uncosted → uncovered |
| Line costed `no_recipe` | contributes nothing; uncovered |
| Open day (lines not yet billed) | lines without a bill have no revenue and may have no cost row; 08d closes only closed days (S14) |

**Statements:** **3, fixed**, for any number of lines; work bounded as C19. Memo miss: 0.

#### 6.5 `GET /admin/queries/food-cost-days` (`view-reports`, hub admin session, 00 row H-1)

| | |
|---|---|
| Response | `{ days: [{ business_day_id, business_date, closed: boolean }] }`, newest first, **at most 62 days** (two per date on close → reopen → close days, 05 R-85) |
| Statements | **1:** the newest 62 `BusinessDayOpened` on the `hub` stream, each with `closed` = an `EXISTS BusinessDayClosed` before the next open (run 2 n-12) |

The list has no figures: figures need the day's three reads, and a list with figures would be one set of reads per day (run 1 YAGNI 4). A range view is 07's.

#### 6.6 `GET /admin/queries/food-cost-day?business_day_id=…` (`view-reports`)

| | |
|---|---|
| Rules | `business_day_id` missing → `400 VALIDATION_FAILED { issues: [{ path: 'business_day_id' }] }`; unknown → `404 BUSINESS_DAY_NOT_FOUND { business_day_id }`. An open day is answered with `closed: false` (figures move until it closes) |
| Response | `{ business_day_id, business_date, closed, cost_label: 'menu', totals: { revenue_minor, sold_cost_minor, comp_cost_minor, comp_by_category: Record<CompCategory, number>, void_waste_cost_minor, staff_meal_voided_cost_minor, fc_bp: number \| null, fc_all_bp: number \| null, coverage_bp, unreliable: boolean, uncosted_lines: number }, uncovered_top: [{ name, reason: 'no_cost_row' \| 'item_no_recipe' \| 'option_no_recipe' \| 'recipe_not_in_config' \| 'partial_cost', revenue_minor }] /* ⚠️ Changed by 08 v1.4.1 (AD-44) */, items: [{ item_id \| deal_id, name, line_kind, units_sold, revenue_minor, cost_minor, fc_bp, status }], comps: [{ order_item_id, name, units, comp_category, reason_code, consumed_by_name: string \| null, consumed_by_kind: 'staff' \| 'meal_person' \| null, cost_minor }], voids: [{ name, units, disposition, cost_minor }], returned: [{ name, units, reason_code, cost_minor }] }` ⚠️ Changed by 20 v0.4 (TP-1): `items[]` + optional `by_type`. |
| Computation | Each cost cell = Σ over lines of `line_cost_minor × figure / units`, as fractions, rounded **once** per cell. Deal headers are excluded from cost sums (their parts carry it); their revenue counts under the deal. Comp categories come from `compCategoriesOf`. **Deal rows (run 4 M-7):** an `items[]` row for a deal = the deal header's revenue **+ the sum of its parts' costs**; a `deal_part` line never makes an item row of its own. `comps[]` = one row per `LineComped` on a **non-deal-part** line; a deal header's row has `cost_minor` = Σ its parts' comp cost and the header's units. **`uncovered_top`** = the ten largest uncovered revenues of the day, grouped by item, with the first reason that applies (no cost row; item recipe missing; a plain option without a recipe; other partial), from rows already read (0 statements; owner Q-4). ⚠️ 2026-12-27 (owner D-8, C17): the delivery charge is never in it; its `items[]` row, with its revenue and its `status`, stays as it was. **`uncosted_lines`** = the day's lines (fix lines excluded; a remake is never a fix, C14) with no cost row or with `line_cost_minor` null (run 1 m-11, run 2 n-6). Cost cells sum **non-deal** lines only (C1). A null cost is never summed as 0: the line is uncosted (run 1 M-7). "Staff meals — voided" and "Staff meals — comped" are two cells side by side (run 1 m-4) |
| Statements | **⚠️ Changed by 08 v1.4.1 (AD-37, AD-38): the day row rides in statement 4; an unknown id runs 4; per-line coverage uses a probe call to `usageOf` (each costed line explodes twice, Z2 row).)** **5, fixed, all indexed (run 4 m-6):** §6.4's reads 1 and 2; read 3 widened to `event_type IN ('ItemVoided', 'LineComped')` (one event-store pass for voids and comps); returns via `bill_returns WHERE bill_id IN (read 2's bills)` (`bill_returns_bill`) joined to `bill_return_lines` by `return_id` (1); `staff_names` for staff eaters (1). Meal people's names come from the applied snapshot (0) |

**Client** (`apps/client/src/features/admin/food-cost/`): a list of days and a day detail.
- Every money figure is labelled **"Menu cost"** (I12). Sales are labelled **"Sales (by order day)"** with the C18 note.
- A day with `unreliable` shows **"Unreliable — recipes cover N % of sales"**.
- `fc_bp` null → "—". An open day shows "Day still open — figures will change".
- **"Why not covered"**: the `uncovered_top` list under the Unreliable mark, e.g. "Karahi (less spicy) — option has no recipe — Rs 12,400".

### 6.7 Event `OrderCosted` v1 — **frozen shape (owner OQ-1 (a), m-8, 2026-12-08)**

```typescript
// packages/events/src/events/order/OrderCosted.v1.ts — stream 'order', stream_id = order_id
export const OrderCostedPayload = z.object({
  order_id: z.string(),
  trigger: z.enum(['bill_close', 'day_close', 'weight_change']), // weight_change: a re-cost of lines already costed (C4a); latest wins
  bill_id: z.string().nullable(),                       // bill_close: the bill; day_close: null
  cost_basis: z.enum(['menu']),                         // C7: one basis per event
  config_version: z.number().int().nullable(),          // the applied snapshot's; null only with no config (§6.2)
  snapshot_hash: z.string().nullable(),
  lines: z.array(z.object({
    order_item_id: z.string(),
    line_kind: z.enum(['item', 'option_child', 'deal', 'deal_part']),
    parent_order_item_id: z.string().nullable(),        // deal_part → its deal unit; option_child → its line (as on ItemAdded)
    item_id: z.string().nullable(),                     // as on ItemAdded
    deal_id: z.string().nullable(),                     // as on ItemAdded
    sale_unit: z.enum(['piece', 'g', 'ml']),            // = ItemAddedPayload.shape.sale_unit: the unit of `quantity`
    units: z.number().int().positive(),                 // 02b §3.4 ledger units (piece = quantity; g / ml = 1; g / ml deal_part = deal qty): the unit of every later comp / void / return
    return_of: z.string().nullable(),                   // set only on a remake line (fix lines are never costed, C14)
    business_day_id: z.string(),                        // C17 placing day
    added_seq: z.number().int().positive(),             // order_lines.added_seq: the ItemAdded copy order_lines keeps (C17)
    quantity: z.number().int().nullable(),              // sale-unit quantity costed; null: no weight known
    recipe_version_ids: z.object({
      item: z.string().nullable(),
      options: z.array(z.object({ option_id: z.string(), recipe_version_id: z.string().nullable(),
        quantity: z.number().int().positive() }).strict()),             // the option quantity costed (run 4 m-7)
      linked: z.array(z.object({ item_id: z.string(), recipe_version_id: z.string().nullable(),
        quantity: z.number().int().positive() }).strict()),             // a remake's station-less linked children, at the child LINE's quantity (C6); [] otherwise
    }).strict(),
    // deal line: dealCost over its parts — informational, NEVER summed with the parts (sum non-deal lines only).
    line_cost_minor: z.number().int().nonnegative().nullable(),
    cost_status: z.enum(['costed', 'partial', 'no_recipe']),
  }).strict()).min(1),
}).strict();
```

Fixtures: dine-in bill close; deal with parts; weighed line; remake line with a linked child; weight change; day close with a null-quantity line; not configured. `sale_unit` reuses `ItemAddedPayload.shape.sale_unit`; `units` is the `order_lines.units` value at costing (run 3 m-4, m-5).

`LineComped` additive fields (02b O-1): `comp_category: z.enum(COMP_CATEGORIES).optional()`, `consumed_by: z.string().nullable().optional()`, `consumed_by_kind: z.enum(CONSUMER_KINDS).nullable().optional()`.

### Batch 3 — cloud (owner app)

#### 6.8 Meal people — `GET` / `POST /v1/admin/meal-people`, `PATCH /v1/admin/meal-people/:meal_person_id` (owner only, 01b B8)

| | |
|---|---|
| GET | `200 { data: { meal_people: [{ meal_person_id, name, phone, archived }] } }`, active first then by name; 1 statement |
| POST | **⚠️ Changed by 08 v1.4.1 (AD-30): measured 8 statements.** `{ name, phone }` → `201 { data: { meal_person: … } }`. Script (the 08a write pattern, `modules/inventory/service.ts`): `withIdempotency` (key insert / stored response / prune), insert the row, `config_audit` (`entity 'meal_person'`, action `create`; `AuditEntity` in `apps/cloud/src/lib/config-audit.ts` gains it), tenant-wide bump (`lib/config-version.ts`: `owner_users` read, branches `FOR UPDATE`, update). **≈ 9 statements, pinned with the meter** like 08a's (targeted check m-2). An owner who misses a branch of the tenant → `403 PERMISSION_DENIED { reason: 'tenant_wide_write' }` (the 08a rule) |
| PATCH | **⚠️ Changed by 08 v1.4.1 (AD-30): measured 9 statements.** `{ name?, phone?, archived? }` (at least one) → `200`. `withIdempotency`, row read `FOR UPDATE`, update, `config_audit` (action `update`, `archive`, or `restore` for `archived: false`), tenant-wide bump. **≈ 10 statements, pinned with the meter.** Unknown → `404 MEAL_PERSON_NOT_FOUND`; `403 tenant_wide_write` as POST |
| Validation | name 1–60 after trim; phone `^\+?[0-9]{7,19}$` after removing spaces and dashes; else `400 VALIDATION_FAILED` with `path` `name` / `phone` |
| Errors | `401`, `403 PERMISSION_DENIED` (not the owner; `reason: 'tenant_wide_write'`), `404 MEAL_PERSON_NOT_FOUND`, `400 VALIDATION_FAILED` |
| Routes | Added to `ROUTE_CASES` and the cross-tenant test list (08 Part A AD-3) |
| Privacy | The phone is returned only here, to the owner. It is never in the snapshot, an event, a log line or a device |

---

## §7. Cross-cutting (this part only)

| Item | Rule | YAGNI check |
|---|---|---|
| Logging | **⚠️ Changed by 08 v1.4.1 (AD-44, AD-35): + `sale_cost.recipe_not_in_config { business_day_id, count, recipe_version_ids (≤ 20) }` at warn, once per `food-cost-day` request that finds such lines (not at day close); `sale_cost.inputs_built` from a writer after-commit hook.** `sale_cost.costed { trigger, orders, lines, partial, no_recipe, ms }` at info, once per hook call. `sale_cost.failed { trigger, bill_id, code }` at error (C2a). `sale_cost.inputs_built { snapshot_hash, items, dropped }` once per apply. `sale_cost.line_after_close`, `sale_cost.line_without_day` and `sale_cost.consumer_dropped` at warn. No payload values, no names, no phone numbers | Needed to see the pilot's coverage and failures without a DB |
| Failure isolation | C2a: the hooks read only, validate their drafts inside the try, then return them; any error → `[]`, except an error that ended the transaction → rethrown | A costing bug must never stop a payment or a Z; a disk error must never half-commit a close |
| Concurrency | Single writer. The hooks run inside the closing transaction, so "has no cost row" and the insert are one atomic step. A command retry is idempotent by `command_id` | No lock beyond the writer |
| Rebuild | `reset` + replay gives byte-equal rows (test 22) | — |
| Memory | One `CostInputs` memo, rebuilt after each apply | — |
| Privacy | `consumed_by` is a staff or meal-person id; names only at read (`staff_names`, the snapshot's `meal_people`); the phone stays in the cloud (C11a). It reaches staff sockets with `LineComped` through 02b's existing `LineComped` audience (`registerLineCompedAudience`): an id, no name, accepted (run 2 n-13). `OrderCosted` reaches no device (§4.3) | — |

---

## §8. Client contract

1. **Owner app — Settings → Ordering → Comp reasons:**
   - each chip row gains a "Kind" select with the five labels of row A-1, in English and Urdu (urdu-todo);
   - saving sends `comp_reason_chips` and `comp_reason_chip_kinds` together (01b B-1).
2. **Staff comp dialog** (02b O-2): after an **Owner meal** chip, "Who ate?" is **required** and lists the active Meal people; after a **Staff meal** chip it is optional and lists every staff member, with or without a PIN (search by name). The approval card is unchanged.
3. **Owner app — Settings → Meal people** (§6.8): list, add (name + phone), edit, archive; a note "Phone numbers stay in your account; they are not sent to the restaurant's devices".
4. **Hub admin — Food cost** (00 H-1; §6.5, §6.6):
   - day list, then day detail;
   - "Menu cost" and "Sales (by order day)" labels with the C18 note;
   - the "Unreliable" mark;
   - "Why not covered" list (`uncovered_top`);
   - comps grouped by category, with the eater's name for meals;
   - voids by disposition; "Staff meals — voided / comped" side by side;
   - returned after the bill.

No offline queue change.

---

## §9. Error catalogue additions

| Code | Status | `details` | Condition |
|---|---|---|---|
| `BUSINESS_DAY_NOT_FOUND` | 404 | `{ business_day_id }` | §6.6; also 08d (08d-rc m-9) |
| `MEAL_PERSON_NOT_FOUND` | 404 | `{ meal_person_id }` | `CompLine` (C11), §6.8 |

**Existing codes, with the Foundation §6.2 shape:**
- `400 VALIDATION_FAILED { issues: [{ path, message }] }` with `path` a dotted string: `'consumed_by'` (C11), `'comp_reason_chip_kinds'` (B-1), `'business_day_id'` (§6.6), `'name'` / `'phone'` (§6.8).
- `404 STAFF_NOT_FOUND { staff_id }` from `CompLine` (C11).

Appended to F §6.2 and `@pos/domain/src/errors.ts` (row F-1).

---

## §10. Tests

### 10.1 Pure (`packages/domain/src/inventory/sale-cost.test.ts`, `comp-categories.test.ts`)

| # | Case |
|---|---|
| 1 | `usageShares`: piece line 5 units, 1 removed, 1 voided (wastage), 1 comped → sold 2, comp 1, void_waste 1; a later void of 3 takes the comped unit last (02b §3.4); remake line: all live → comp; disposition `other` → void_waste; `moved` / `null` → nothing |
| 2 | `invoiceLineNet`: exclusive (base − discount); inclusive (base − discount − Σ tax); a partial-return credit leaves a line within ±1 minor of the exact net (re-spread, C18) |
| 3 | `compCategoriesOf`: comps `guest_comp` 2 then `staff_meal` 1, `comped_units` 2 → the staff-meal unit trimmed (latest first, 08c convention); 0 → empty |
| 4 | C9 resolution: `trim(lower())` match, the first of two duplicate labels wins; the `'other'` chip → other; renamed chip → other; absent `comp_reason_chip_kinds` → other |
| 5 | Coverage: revenue 0 → 10 000; 82 % covered → 8 200 and `unreliable`; a deal is covered only when every part is costed; an uncosted line with revenue is uncovered; `divRound` once |
| 6 | Cost cell rounding: three lines of 1/3 minor each sum to 1, rounded once (not 0); a null cost is not summed and counts in `uncosted_lines` |

### 10.2 Hub integration (`apps/hub/test/inventory/sale-cost.int.test.ts`, `usage.int.test.ts`, `food-cost.int.test.ts`)

| # | Case |
|---|---|
| 7 | Dine-in bill: karahi ×2 (per_unit recipe) with raita (plain option with a recipe, read from `option_refs_json`), naan (no recipe): last `CloseSplit` appends `OrderCosted { trigger: 'bill_close', bill_id, cost_basis: 'menu' }` after `OrdersBilled`, same transaction; `item_id` / `deal_id` set; costs equal `plateCost` rounded once; naan `no_recipe`; karahi `costed` with the raita usage present (fails if read from `options_json`) |
| 8 | Split bill (3 item splits): splits 1–2 append no `OrderCosted`; split 3 one per order; seating with 2 orders → 2 events |
| 9 | Reopen → add → re-close: one `OrderCosted` with only the new line. Reopen → void → re-close: none. First costs unchanged after a republish in between (C4). **Same-day reopen → weight 1 000 g → 1 500 g → re-close:** one `OrderCosted { trigger: 'weight_change' }`, the row replaced, usage at 1 500 g; **cross-day reopen** (D's bill on D+1) → weight change → re-close → **no** re-cost, D's cost and usage unchanged; **D closed and D+1 not yet opened: reopen → weight change → re-close → no re-cost** (spot check N-1); a carried order weighed on D+1 → unchanged (C4a, Q-B) |
| 10 | Deal ×2 with a g part: parts costed with `deal_qty` = 2, before the deal; deal line = `dealCost`, ids `{ item: null, options: [] }`; all parts `no_recipe` → deal `no_recipe` |
| 11 | Weighed karahi (g, per_measure): costed by the `LineWeightSet` grams; usage reads `sale_line_costs.quantity` |
| 12 | `BillClosedEmpty`: no `OrderCosted` at the close; the day close costs the orders |
| 13 | Day close: carried order, open order, fully voided order → one `OrderCosted` each (`trigger: 'day_close'`) after `ZReportIssued`, before `BusinessDayClosed`; already-costed orders absent; billed on D+1 → nothing for D's lines; a line added on D+1 → `business_day_id` = D+1 |
| 14 | No placing day: an order with one line below the first `BusinessDayOpened` and one after → only the second costed, `sale_cost.line_without_day` once, no `sale_cost.failed` (m-6). Null quantity: a weighed line voided before weighing (bill close) and a live unweighed line of a carried order (day close) → `partial`, money null; `LineWeightSet` **after its placing day closed** → no second cost, usage still adds nothing, its items `partial`, `uncosted_lines` counts it (Q-B); weighed while the placing day is still open → re-costed at the next costing point (C4a) |
| 15 | Not configured: `OrderCosted` with every line `no_recipe`, cost 0; coverage 0 when revenue > 0. No branch config: `snapshot_hash` / `config_version` null. **A day closed before 08c (no cost rows) with sales → coverage 0, `unreliable`** |
| 16 | Kitchen returns: fix (no `ItemReturned`) → not in `OrderCosted`, not in usage; remake (`ItemReturned` names it) → costed with `return_of` set, all live units in `comp`; **a remake of a weighed karahi → `costed`, quantity = the original's grams (M-1); karahi ×2 with a station-less linked raita ×1 → the remake costs **2** raitas, `linked[0].quantity` = 2 (targeted check M-2); a remake of a remake of a weighed karahi → costed from the first original's grams (m-1); a remake of a g deal part → costed with the original's parent `deal_qty`**; original stays `sold`; original comped `remake_quality` → its units in `comp` too; a remake with no cost row → in `uncosted_lines`, not dropped (n-6) |
| 17 | `ItemsReturned` after close: returned units stay `sold`; revenue drops by the partial credit's net |
| 18 | Revenue from `invoices.doc_json`: inclusive and exclusive bills; discount; a reopen (full credit + re-issue) nets to the new invoice; a 2-split item plan sums both invoices' lines; service charge excluded; **a seating with 2 orders and 1 bill → each line's revenue once, Σ = the invoices' line nets (N-3)**; a carried part-paid bill: no revenue until its last close (n-9) |
| 19 | Dispositions: wastage → void_waste, other → void_waste, staff_meal → staff_meal, moved → excluded, null (unstarted part) → excluded; deal void with per-line dispositions (04 V3) |
| 20 | Attribution: a line placed on D, comped and voided on D+1 → counted in D; a carried order's D+1 line → D+1; two business days on one date (close → reopen → close) are two separate line sets; a line added between D's close and D+1's open → D in both `OrderCosted` and usage (n-5). **Duplicate `ItemAdded`:** a second `ItemAdded` with the same id on another order of the same bill, same day → one cost line, usage and revenue once (N-2) |
| 21 | `sold_after_count`: count seq between two lines → only the later line's sold + comp; item absent from the map → 0. **Memo key (M-4):** two karahi lines, same recipe, raita ×1 and raita ×2 → different raita usage; two g deal parts with the same grams and different deal quantities → different option usage |
| 22 | Rebuild: `reset` + replay of a day (bill closes, reopen, returns, day close) gives byte-equal `sale_line_costs`; a republish before the rebuild changes nothing |
| 23 | Explosion through cooked stock: a paye plate drawn from PAYE-COOKED explodes to raw paye + ghee through the current batch recipe (R-b); a version id past the 3 kept → that line `partial`, coverage drops, item status unchanged (m-14); **beef's yield archived → beef in `partial_items`, beef's status `partial` (P-5, 08d-rc M-3)** |
| 24 | Statement counts (db spy, the 05 / 08d pattern; handler statements and folds counted separately): `CloseSplit` last split = 05's 13 + 1 read (14), folds + n `OrderCosted`; an earlier split = 13, no fold added; `CloseBusinessDay` + 1 read, + n folds; `theoreticalUsage` = 3 for 1 line and for 500 lines, read 1 uses `order_lines_added_seq` with both bounds, `(added_seq>? AND added_seq<?)` (EXPLAIN QUERY PLAN) and reads 2–3 take `:order_ids` (no range sub-select); `SubmitOrder` + 1 checkpoint update only, no 08c fold, `order_lines` statement count unchanged with `added_seq` set |
| 25 | Memo: warmed in `onCommit` with the hook's `next` config (the object the poller swaps in), so the first close after an apply finds it — fails if warmed from `currentConfigEntry()` (T-1); not inside the first close; two bill closes → no `buildCostInputs` in either; boot builds once; a `buildCostInputs` that throws in the warm-up → the apply stays committed, the command answers 200, logged, the next close builds lazily (n-3) |
| 26 | `CompLine` + who ate: staff-meal chip + a **no-PIN** staff id → `LineComped { comp_category: 'staff_meal', consumed_by, consumed_by_kind: 'staff' }` on the line **and on every cascaded part / child**; owner-meal chip **without** a person → 400 (path `consumed_by`); owner-meal chip + an active meal person → `consumed_by_kind: 'meal_person'`; an archived or unknown person → `404 MEAL_PERSON_NOT_FOUND`; a staff id with kind `meal_person` → 400; guest chip + `consumed_by` → `400 { issues: [{ path: 'consumed_by' }] }`; unknown staff → `404 STAFF_NOT_FOUND`; approval: `values.consumed_by` kept; chip re-categorised to `other` between raise and apply → `comp_category: 'other'`, `consumed_by` and kind `null`, approval succeeds, `sale_cost.consumer_dropped`; a stored request without `consumed_by` parses (null) |
| 27 | Older `LineComped` without the fields parses; the report reads it as `other`, no eater |
| 28 | **Failure isolation:** a bill-close appender that throws → `CloseSplit` 200, bill closed, no `OrderCosted`, `sale_cost.failed`; the day close then costs those lines. A draft that fails `OrderCostedPayload` → `CloseSplit` 200, that order not costed, `sale_cost.failed`. A day-close appender that throws → `CloseBusinessDay` 200, `ZReportIssued` and `BusinessDayClosed` written, lines uncovered. **An error that ended the transaction** (simulated: the read throws after `ROLLBACK` / `inTransaction` false) → rethrown, `CloseSplit` fails, no invoice and no command row committed; the retry issues exactly one invoice (N-1) |
| 29 | Deal rows (M-7): a deal of 2 parts → one `items[]` row with the deal's revenue and the parts' cost, no part rows; a deal comp → one `comps[]` row with the parts' comp cost. `uncovered_top`: a karahi with "Less spicy" (no option recipe) → reason `option_no_recipe`; after an empty recipe is published for it → covered. `food-cost-days`: close / reopen / close on one date → 2 rows; newest first; at most 62 days; `view-reports` required (403 without; a `requires_approval` grant is served); 1 statement. `food-cost-day`: totals, FC % and FC % all, comp by category with eater names, voids, returned, deal revenue under the deal and cost from parts, staff meals voided / comped as two cells; an owner meal shows the meal person's name (from the snapshot), an archived person's too; missing id → 400 with `issues`; unknown id → `404 BUSINESS_DAY_NOT_FOUND`; open day → `closed: false`; 5 statements, `bill_returns_bill` used |
| 30 | Concurrency: a `CloseSplit` and a `CloseBusinessDay` racing — single writer: whichever commits first costs the lines; the other finds them costed (no duplicate rows, no second `OrderCosted` for a line) |

### 10.3 Cloud (`apps/cloud/test/settings/comp-chip-kinds.int.test.ts`)

| # | Case |
|---|---|
| 31 | Migration: a branch with the old 5-label default → "Other" removed, 4 categories; a branch with only "Other" → the new default; custom chips "Staff khana", "Late" → `other`, `guest_comp`; **a branch row inserted with every default (the `issue-registration-code.ts` insert) passes the CHECK**; CHECK refuses a length mismatch and an unknown category; release bump raises `config_version` |
| 32 | Settings PATCH: chips + kinds of equal length saved and delivered in `engine_settings`; length mismatch → `400 { issues: [{ path: 'comp_reason_chip_kinds' }] }`; chips without kinds → unchanged labels keep their kinds, new labels `other`, +1 read pinned; `snapshot-v4` fixture updated (n-10) |
| 37 | Meal people endpoints: owner adds "Abbu" +923001234567 → 201, statement count pinned with the meter, a `config_audit` row with `entity 'meal_person'`, every branch's `config_version` + 1; the snapshot carries `{ meal_person_id, name, active }` and **no phone**; archive → `active: false` in the snapshot, the picker hides it; a non-owner → 403; bad phone → 400 path `phone`; unknown id → 404 `MEAL_PERSON_NOT_FOUND`; an owner missing a branch → 403 `tenant_wide_write`; the migration runs on a database at the base (FK types, CHECK) |
| 38 | Hub snapshot: `meal_people` and `comp_reason_chip_kinds` absent → empty / all `other`; an unknown category value from a newer cloud → read as `other`, the apply succeeds (m-1) |
| 36 | Hub migration O-3: after the refold every stored line has `added_seq` = the seq of the `ItemAdded` copy `order_lines` keeps; a new line gets it from the live fold; a duplicate `ItemAdded` leaves it unchanged |

### 10.4 Schema, client, perf

| # | Case |
|---|---|
| 33 | `OrderCosted` v1 fixtures parse; `.strict()` refuses an unknown field; `lines` min 1; `cost_basis` only `'menu'`; registered in `@pos/events`; the engine replay lists do not contain it; **no device audience receives it** (no frame for `OrderCosted`) |
| 34 | Owner app chips editor: "Kind" select per chip, saved together; Urdu labels present (urdu-todo). Staff comp dialog: "Who ate?" required after an owner-meal chip (Meal people), optional after a staff-meal chip (PIN and no-PIN staff); sends `consumed_by` / `consumed_by_kind`; approval card unchanged. Owner app Meal people page: add, edit, archive, the privacy note |
| 39 | Revenue with mixed-class invoices (per-mode tax rates, `spreadLineTaxes` parts): each line's net once, Σ = the invoice's line nets (run 4 check 1) |
| 35 | Hub admin Food cost: side-nav entry and home tile shown only when `permissions['view-reports']` is true (`allowed` or `requires_approval`; false for `not_granted`) (00 H-1); list, detail, "Menu cost", "Sales (by order day)" note, "Why not covered" list, "Unreliable — recipes cover 82 % of sales", "—" when revenue 0, "Day still open". **`test:perf` (owner machine only, not the gate):** 40-line bill last `CloseSplit` with costing ≤ +10 ms p95 over the same close without the appender, warm memo and cold memo; **on the pilot box (task-28 style, not the dev laptop):** `theoreticalUsage` on the 03a peak day ≤ 50 ms, recorded as read 1 / read 2 / read 3 / in-memory step, (C19; N-4) (⚠️ Changed by 08 v1.4.3 (owner 2026-12-10, budget): ≤ 500 ms); `CloseBusinessDay` on the peak day with 08c registered, recorded against the same close without it |

### 10.5 Acceptance (story → test)

| Story / ruling | Rule | Tests |
|---|---|---|
| R39-C6 bill-close snapshot | C1, C2 | 7, 8, 33 |
| R39-C6 day-close appender | C3 | 12, 13, 14 |
| R39-C6 config at close (simplification) | C5 | 9 |
| Owner Q-C: costing never blocks a close | C2a | 28 |
| R39-C5 comp categories + who ate; owner Q-5 meal people | C9 – C11a | 3, 4, 26, 27, 31, 32, 34, 37, 38 |
| R39-C10 void waste from disposition | C13 | 19 |
| R39-C11 only tracked food is "moved" | C13 (04 V3) | 19 |
| D12 comps / staff meals are usage; remake both consumed | C12, C14 | 1, 16 |
| S12 / R-c contract | C12 – C17 | 15, 19 – 21, 23, 24 |
| Owner Q-A / Q-B / Q-2 / Q-3 / Q-4 | C4a, C6, C16 – C18 | 9, 11, 14, 16, 20, 21, 29 |
| FC % ex-tax by `prices_include_tax` | C18 | 2, 18, 29, 39 |
| R39 "unreliable below 95 %" | C17, C18 | 5, 15, 35 |
| No work on the order path | C19 | 24, 35, 36 |
| One `ItemAdded` per line, one placing-day rule | C17, O-3 | 20, 36 |

---

## §11. Build order

Build after 08b (merged) and before 08d-2. 08d-1 and 08c may run in parallel: they share only migration numbers, re-taken at merge.

1. **Foundation F-1** (`errors.ts` + §6.2), `COMP_CATEGORIES`, pure `sale-cost.ts`. Cites §4.4, C9, C12, C17, C18. Tests 1–6.
2. **`OrderCosted` v1 schema + fixtures**; **02b O-1 (1)** `LineComped` optional fields. Cites §6.7. Tests 27, 33.
3. **Cloud migration (A-0 + A-1 + `meal_people`, release bump SQL) + 01b B-1 settings wire** (three PATCH shapes, typed and generic PATCH, `snapshot-v4` fixture) + snapshot keys `comp_reason_chip_kinds`, `meal_people` (A-2; hub schemas loose, m-1). Cites §5.2, C10, C11a. Tests 31, 32, 38.
3b. **Cloud Meal people endpoints** §6.8 + owner app Meal people page. Cites C11a, §6.8. Tests 37, 34 (page part).
4. **Hub migration (incl. 02b O-3 `added_seq` + refold, `orders_not_day_closed`) + `sale_cost` projection + `CostInputs` memo** (`apps/hub/src/inventory/sale-cost/projection.ts`, the module-08 memo `apps/hub/src/inventory/inputs.ts` shared with 08d (08d Dp-22), `orders/projection.ts` `applyAdded`). Cites §5.1, C8, C17. Tests 22, 25, 36.
5. **Costing core** `costLines(inputs, rows)`: deal parts before their deal, fix lines dropped, null quantity, remake from the returned line with linked children, weight-change re-cost; 08b P-5 `partial_items` (additive, in `costing.ts`). Cites C4a, C6, C14, C16, P-5. Tests 9 (weight part), 10, 11, 14 (cost part), 16 (cost part), 23.
6. **05 Q-1 hook list** + `costOnBillClose` + C2a; Q-2 counts. Cites §6.1, C2, C2a. Tests 7, 8, 9, 24 (close part), 28 (bill part), 30.
7. **`costOnDayClose`** + C2a; A-3. Cites §6.2, C3. Tests 12, 13, 14, 15, 28 (day part).
8. **02b O-1 (2)–(4)** `CompLine.consumed_by` / `consumed_by_kind` (staff with and without PIN, meal people from the snapshot), category stamping on every cascaded line, apply re-check. Cites §6.3, C9, C11. Test 26.
9. **`theoreticalUsage`** + report queries + 00 H-1 server part. Cites §6.4 – §6.6, C12 – C18. Tests 16, 17, 18, 19, 20, 21, 23, 24 (usage part), 29.
10. **Clients:** owner chips editor (A-1), comp dialog (O-2), hub admin Food cost page and nav (§8, H-1). Tests 34, 35 (UI part). Then the `test:perf` cases on the owner's machine.

**11 tasks** (3b added). 0 new hub commands, 2 hub queries, 2 hooks, 1 widened command, 1 hub table + 1 02b column, 1 cloud migration, 3 cloud endpoints.

---

## §12. Definition of Done, checklist, open questions, deferred

### 12.1 Definition of Done

- Tests 1–39 green in the gate; test 35's `test:perf` lines run once on the **pilot box** (task-28 style, real disk). If the `theoreticalUsage` budget fails, the owner rules the C19 fallback before 08d-2 ships. **If the pilot box is not there when 08c is otherwise done**, the row runs on the owner's machine (recorded as such), 08c merges, and the pilot-box run moves to 03a task 28's on-site check before go-live; 08d-2 is not switched on at the branch until it passes.
- No engine test edited.
- 05's and 01a's pinned statement / event-list tests updated only with comments naming Q-2 / A-3.
- Every §4.5 row applied on the next free versions **at approval**, with markers in every named section (run 4 M-5); this part replaces Part C in the module 08 file's next version.
- **Hand check, once, on a pilot day with no carried order, no cross-day reopen and no later return:** on a day with **no credit**: with exclusive prices, the Food cost revenue = the Z's `sales.net_minor` (it already excludes the service charge, `packages/domain/src/billing/report.ts:399`); with inclusive prices, = Z `sales.net_minor` − (Z tax rows − the service charge's tax rows). On any other day a difference is expected and is explained by the C18 note (run 1 M-8, run 4 m-8).
- 08d-2 can call `theoreticalUsage` with the R-c signature unchanged (type test).

### 12.2 Endpoint / hook checklist

| § | Command / query / hook | Codes |
|---|---|---|
| 6.1 | bill-close appender (inside `CloseSplit`) | none of its own (C2a: catches, logs, returns `[]`) |
| 6.2 | day-close appender (inside `CloseBusinessDay`) | none of its own (C2a) |
| 6.3 | `CompLine` (widened) | existing + 400 (`issues` path `consumed_by`), 404 `STAFF_NOT_FOUND`, 404 `MEAL_PERSON_NOT_FOUND` |
| 6.8 | cloud Meal people GET / POST / PATCH | 200 / 201, 400, 401, 403, 404 `MEAL_PERSON_NOT_FOUND` |
| 6.5 | `GET /admin/queries/food-cost-days` | 200, 401, 403 |
| 6.6 | `GET /admin/queries/food-cost-day` | 200, 400, 401, 403, 404 |
| — | Owner settings PATCH (01b §6.10, widened) | existing + 400 (`issues` path `comp_reason_chip_kinds`) |

### 12.3 Owner decisions (all answered 2026-12-08, "all rec")

| # | Question | Answer |
|---|---|---|
| OQ-1 ⚠️ | `OrderCosted` shape | (a) one event per order, frozen as §6.7 (with m-8 `item_id` / `deal_id`; without `unit_cost_minor` and per-line `cost_basis`) |
| OQ-2 ⚠️ | Re-cost on reopen / carry | (a) once per line (C4), except a weight correction (C4a, run 4 Q-2) |
| OQ-3 | Remake line's usage column | (a) `comp` |
| OQ-4 | Fix line | (a) excluded |
| OQ-5 | Returns after the bill | (a) stay `sold`; revenue drops by the credit |
| OQ-6 ⚠️ | Where the comp category lives | (a) parallel array, stamped on `LineComped` |
| OQ-7 | Default meal chips | (a) none; no owner-app hint |
| OQ-8 | `consumed_by` | (a) staff id, meal categories only, optional |
| OQ-9 | Config at bill close | (a) kept for the pilot (§12.4) |
| OQ-10 | Late comp / void / weight on a D line | (a) stays with D (a weight after the costing: C4a while D is open, ignored after D closed) |
| OQ-11 | Checkpoint update per append | (a) accept (C19) |
| OQ-12 | FC % figures | (a) two: FC % and FC % all |
| Q-A | FC % day | the order's (placing) day; note against the Z |
| Q-B | Weight entered after costing | ignored once the line's placing day is closed; before that, C4a (run 4 Q-2) |
| Q-C | Costing failure | the close goes through; lines uncosted (C2a) |
| Q-D | Field name | `comp_category` (UI "Kind") |
| Run 4 Q-1 | Re-apply on the next free numbers | yes (at approval) |
| Run 4 Q-2 ⚠️ | Weight changed after costing | (a) re-cost, `trigger: 'weight_change'` (C4a), **only while the line's placing day is open**; Q-B unchanged (targeted check M-3, rec (a)) |
| Run 4 Q-3 ⚠️ | Remake costed from | (a) the returned line, with its weight, options and linked children (C6) |
| Run 4 Q-4 | Coverage with recipe-less options | (a) strict, made visible (`uncovered_top`) |
| Run 4 Q-5 | Who ate | owner meal **requires** a person from the owner's **Meal people** list (name + phone, phone cloud-only, room for a later WhatsApp slice); staff meal optional, PIN and no-PIN staff |
| Run 4 Q-6 | Pilot cuts | **none** (owner: "kuch nahi katna") |

No open question remains.

### 12.4 Deferred until needed

| Item | Why not now |
|---|---|
| Deal cost range, suggested price, restatement of past sales | POST (R39, owner) |
| `cost_basis: 'mwa'` (today's cost on sale lines) | C7; MWA exists for 5 A-items only. A new event version |
| Costing at the order's placing config (`0040_config_applied`, as `pricing.ts` already does) | OQ-9; pilot simplification R39-C6 |
| Range report, comp by category over a month, per-staff meal report | 07; `consumed_by` and `comp_category` are enough to build them |
| Cloud copy / owner-app Food cost report | Needs 06 sync; 07 |
| "For {name}" on the approval card | Needs a 01d change (run 1 M-5); the report shows the name |

> ⚠️ Changed by 08 v1.4.1 (AD-44): **Deferred:** after the pilot the snapshot keeps every recipe version referenced by `sale_line_costs` of the last 35 days (08b change); until then an old day's coverage can drop after a dish's 4th republish (money unchanged; 08d sheets frozen).)

| **WhatsApp message to a meal person** (owner 2026-12-08: its own slice) | Needs a cloud sender (WhatsApp Business API, templates, cost) and 06 sync; 08c keeps the room: `consumed_by_kind`, cost per line, the phone in `meal_people` (§4.3) |
| Second costing of a line weighed after its placing day closed | Q-B |
| A category change on an existing `LineComped` | Categories are stamped facts; a wrong one is fixed in config for the future |

### 12.5 Code-vs-spec findings on `module-02b-tk`

| # | Finding | Status |
|---|---|---|
| G-1 | No `SaleCompleted`; `OrdersBilled` only at the last split close, not on `BillClosedEmpty` | C2, C3 |
| G-2 | Kitchen returns and returns after the bill are not in 08 v1.2 S12 | C14, C15, row P-4 |
| G-3 | `orders` has no `business_day_id`; `business_date` is not unique per day | C17: the day comes from event seq |
| G-4 | Hub `0040_config_applied` keeps the applied-config history | C5, §12.4 |
| G-5 | 08d's planned migration numbers were stale | closed: both slices take the next free number at PR time (§5; 08d plan updated) |
| G-6 | ~~The holder exposes no hash~~ — wrong in v0.1: `currentConfigEntry().snapshotHash` exists | closed (row A-2 deleted) |
| G-7 | Cloud `0009` chips default still has "Other"; 01a v2.4.4's migration was never written | closed by row A-0 and test 31 |
| G-8 | Inclusive `base_minor` is gross; line taxes are the included tax | confirmed by run 1; closed; test 18 kept |

### 12.6 Self-review against the README approval checklist

| Line | ✓ | Note |
|---|---|---|
| §1 Header, depends with versions, stories, scope, inherits F v1.18 | ✓ | re-based on `c23902199` |
| §2 Existing architecture | ✓ | return mode (B-2), `option_refs_json` (M-1), `day_closed_at`, holder hash, duplicate `ItemAdded` (N-2), event-store indexes |
| §3 Domain rules | ✓ | C1 – C19 + C2a, outcome table, timeline |
| §4 Contracts | ✓ | R-c signature verbatim; §4.5 has 00, 01a A-0, P-4; no 01d |
| §5 Data model, index per query | ✓ | `order_lines_added_seq` (§6.4 read 1), `orders_not_day_closed` (§6.2); `sale_line_costs` by PK; their order-path entries stated (C19) |
| §6 Phase 3 format, batches | ✓ | 2 batches |
| §7 Cross-cutting, YAGNI | ✓ | failure isolation |
| §8 Client contract | ✓ | |
| §9 Error catalogue | ✓ | F §6.2 `issues[]` shape |
| §10 Tests incl. concurrency, acceptance | ✓ | 39 |
| §11 Build order | ✓ | 10 tasks, deal parts before the deal |
| §12 DoD, checklist, OQ, deferred | ✓ | DoD hand check on a clean day |
| No N+1, fixed statements | ✓ | count fixed and work bounded (C19, N-4) |
| R26 every change listed | ✓ | |
| Build only what the spec asks | ✓ | run 1 YAGNI 1 – 6 applied |

### 12.7 Changelog

| Version | Change |
|---|---|
| v0.6 (2026-12-08) | **Spot check** (`docs/reviews/08_v1.4_spot_check.md`) folded in the same draft: **N-1** C4a / §6.1 read 1 = the placing day is the **current open day** (newest open and `closed_at` null), test 9 gap case; n-2 `restore`; n-3 phone wording. **Targeted check of 08 v1.4** (`docs/reviews/08_v1.4_targeted_check.md`). **M-1** `meal_people` with TEXT ids, BIGINT ms, FK `owner_users`; `config_audit` entity CHECK + `AuditEntity` gain `'meal_person'`; test 37. **M-2** linked children at the child line's quantity; test 16. **M-3** C4a only while the placing day is open; Q-B as ruled; §3.2, §3.3, §6.2 edge, tests 9, 14. **m-1** remake chains by bounded `WITH RECURSIVE`, parent deal; test 16. **m-2** Meal people statements metered (≈ 9 / ≈ 10), `tenant_wide_write`, `ROUTE_CASES`. **m-6** one-day `CloseDailySheet` wording, perf row. **m-10** "today" numbers dropped. **n-1** markers "08c v1.1". **n-2** H-1 exports `requireViewReports`; C2a upsert. **n-3** cite |
| v0.5 (2026-12-08) | **Run 4 fixes** (`docs/reviews/08c_v1.0_hostile_run4.md`) and owner answers of 2026-12-08. **B-1** v1.0's applications withdrawn; re-based on `c23902199`; §4.5 applied at approval on the then-free numbers. **M-1 / M-2 (Q-3)** remake costed from the returned line (weight, options, `deal_qty`, station-less linked children in `recipe_version_ids.linked`); §2 rows; test 16. **M-3 (Q-2)** C4a `trigger: 'weight_change'`, fold upsert for that trigger; Q-B narrowed; tests 9, 14. **M-4** memo key with option quantities and `deal_qty`, whole-line value; test 21. **M-5** markers in every named section; H-1 into M89's body; B-1 names §6.10's statement line. **M-6 (Q-4)** `uncovered_top` with reasons; client list. **M-7** deal item rows and deal comp rows defined; test 29. **m-1** loose hub schemas; test 38. **m-2** `trim(lower())`, first match. **m-3 / Q-5** staff with and without PIN; owner meal requires a **meal person** — new C11a, cloud table `meal_people`, §6.8 endpoints, snapshot key (A-2), `consumed_by_kind`, `MEAL_PERSON_NOT_FOUND`; tests 26, 37. **m-4** no recipe beats no quantity. **m-5** materialised placing-day CTE. **m-6** §6.6 5 statements, one event pass, `bill_returns_bill`. **m-7** option quantity in `recipe_version_ids`. **m-8** DoD formula. **m-9** cites re-taken; `requireViewReports` exported. **m-10** three PATCH shapes. **08d recheck:** M-3 → row P-5 `partial_items`, C17; m-9 one unknown-day code; m-10 staff-meal label in §4.3; Q-2 one-day period in §4.3. **Q-6** nothing cut. 10 → 11 tasks, 36 → 39 tests |
| v0.4 (2026-12-08) | **Targeted check fixes** (`docs/reviews/08c_v0.3_targeted_check.md`). **T-1** memo keyed by the config object, warmed in `onCommit` with the hook's `next`; test 25. **m-1** read 1 bound at both ends (`:next` = max when none); test 24. **m-2** perf row per read + in-memory step; explode once per distinct recipe key; `CloseDailySheet` off-peak (P-3); DoD when the pilot box is not there. **m-3** O-3 wording (the copy `order_lines` keeps). **m-4** `sale_unit` enum. **m-5** `units` on the frozen line. **m-6** a line with no placing day skipped, not its order; test 14. **m-7** §9 paths. **m-8** release bump SQL |
| v0.3 (2026-12-08) | **Run 2 fixes** (`docs/reviews/08c_v0.2_hostile_run2.md`). **N-1** C2a: drafts validated with `safeParse` inside the try; an error that ended the transaction is rethrown; the fold cannot throw on accepted data; test 28. **N-2** one `ItemAdded` per line (the first, own order) via new 02b column `order_lines.added_seq` (row O-3, existing `INSERT`, refold); §2 row; tests 20, 36. **N-3** read 2 over `DISTINCT bill_id`; test 18. **N-4** read 1 an index range on `order_lines_added_seq`, reads 2–3 take `:order_ids` from read 1, one event-store pass (voids); C19 budget on the pilot box (≤ 50 ms per day, `CloseDailySheet` 7 days ≤ 400 ms writer hold) with the `ItemVoided` fold as the owner's fallback; P-3 / §4.3. **n-1** `issues[].path` dotted string. **n-2** H-1 `view-reports` true for `allowed` or `requires_approval`; `requireViewReports` in `handle`. **n-3** memo warm-up in `onCommit` with a try. **n-4** `OrderCosted` lines + `sale_unit`, `parent_order_item_id`, `return_of`; deal header cost never summed. **n-5** one placing-day rule (open, next open). **n-6** remake decided by `ItemReturned` in every read; in `uncosted_lines`. **n-7** §4.2 wording. **n-8** order-path index entries stated in C19. **n-9** C18 note for open bills. **n-10** generic settings PATCH (+1 read), `snapshot-v4` fixture, release bump as SQL. **n-11** Q-2 events and test-hub registration. **n-12** day list limit by days. **n-13** `consumed_by` on staff sockets. Tests 35 → 36 |
| v0.2 (2026-12-08) | **Owner answers ("all rec"):** OQ-1 – OQ-12 (a); Q-A placing day; Q-B ignore a late weight; Q-C failure never refuses a close (new C2a); Q-D `comp_category`; m-8 `item_id` / `deal_id`. **Run 1 fixes:** B-1 → row A-0 + migration first statements + test 31; B-2 → C14 remake via `ItemReturned`, §2 row; M-1 → `option_refs_json` (C6, §6.1, §6.4, test 7); M-2 → C2a, test 28; M-3 → C17 day line set from the event store, test 15; M-4 → row H-1, test 35; M-5 → card change cut; M-6 → `issues[]` everywhere; M-7 → C6 / C16 costed quantity, `uncosted_lines`, test 14; M-8 → C18 label + note, DoD; M-9 → C3 / §6.2 start from `day_closed_at IS NULL`, §6.1 `ItemAdded` read once; M-10 → C11 apply re-check, `CompValues` default; M-11 → A-2 deleted, Q-2 restated (13 → 14). m-1 names; m-2 cascade; m-3 08c convention; m-4 two cells; m-5 build order; m-6, m-7 dropped fields; m-9 memo after apply + cold perf; m-10 C19; m-11 `uncosted_lines`; m-12 C18; m-13 C5; m-14 C17; m-15 §4.3 + test 33; m-16 00 v1.15; m-17 row P-4. **Cuts:** `sale_line_revenue` + folds (revenue from `invoices.doc_json`); 31-day range report (day list + detail); `unit_cost_minor`, per-line `cost_basis` (now event-level); "for {name}" on the card. `theoreticalUsage` 2 → 3 statements (P-3). 12 → 10 tasks, 36 → 35 tests |
| v0.1 (2026-12-06) | First draft |

---

# Part D — 08d A-item daily sheet (v1.0, with the v1.0.1 patch)

## Part D v1.0.1 patch — 08d recheck against `module-02b-tk` @ `c23902199` (owner 2026-12-08)

**v1.0.1 — APPROVED (owner 2026-12-08 04:56 PKT, with 08 v1.4).** Fixes `docs/reviews/08d_v1.0_hostile_recheck.md` (0 BLOCKER, 6 MAJOR, 15 MINOR, 3 NIT) with the owner's answers of 2026-12-08: Q-1 build on `module-02b-tk`; Q-2 one-day period; Q-3 corrections after go-live; Q-4 central kitchen packets **do** arrive (transfers kept); Q-5 "keep it simple": one total count per item from everywhere; Q-6 08b names the left-out item; Q-7 the report is a list on the Close screen; Q-8 one unknown-day code. **Where Part D's text below disagrees with a row here, the row wins**; the most-read places carry a "⚠️ Changed by 08d v1.0.1 (Dp-n)" marker. Builders read this table first.

| Row | Change | Recheck / owner |
|---|---|---|
| Dp-1 | **Base and numbers.** 08d builds on `module-02b-tk` (the existing `module-08d`, cut from it), not `main`. Migration files are named **"next free number at PR time"** (cloud and hub; today ≥ cloud `0028`, hub `0042`); whichever of 08c / 08d merges first takes the lower number; one release bump per cloud migration. Bases: Foundation v1.18, 00 v1.15, 01a v2.15, 01b v1.17, 01c v1.5, 02b v1.0.46, 05 v1.0.71, 05a as on the base (P0.0 records the exact versions). Rows F-1, B-1, B-2, C-1, A-1, D-1 are already in those specs; their **code** lands in Phase 0 | M-1; Q-1 |
| Dp-2 | **Reversal without `replacement_event_id`.** Event ids are minted at append (`engine-host/append-events.ts:23`), so a draft cannot name its sibling. `InventoryEntryReversed` drops `replacement_event_id`; the replacement's own `replaces_event_id` is the link; `ReverseInventoryEntry`'s result returns the replacement's handler-minted `grn_id` / `transfer_id` / `waste_id` instead. **Two applies** (the registry applies event by event, `projections/registry.ts:46–50`): `InventoryEntryReversed` → mark the reversed lines `reversed` (1) + recompute each reversed item (3 each); the replacement event → insert its moves with the reversed event's `order_seq` (1 + lines) + recompute each of its items (3 each). Drafts in that order. Statements = `3 + 2 × replacement items (guard) + 1 or 2 events + 1 (day_seq) + 1 (mark reversed) + 3 × reversed items + [1 (day_seq) + replacement lines + 3 × replacement items]` — each event's apply reads its own `day_seq` (Dp-13; targeted check m-3). Live and rebuild take the same path. Lands before P0.3 (event schemas) | M-2 |
| Dp-3 | **The left-out item is named.** 08b's `explodeUsage` / `explodeStockItem` return `partial_items` (08 Part C row P-5, additive). 08c ORs it into item `status` (Part C C17), so `usage_partial` lands on beef when beef's yield is missing; 08d puts **`cooked_partial`** on the A-items in a cooked explosion's `partial_items`; a cooked explosion that is `partial` **with an empty** `partial_items` (batch recipe version gone, depth on a prepared item) puts `cooked_partial` on **every** A-item of the day's frozen set, so nothing goes silently `over` (targeted check m-5). The §6.7 edge "Beef's yield archived → `usage_partial`" and test 16 stand | M-3; Q-6 (a) |
| Dp-4 | **Cooked waste after its count, on the right day.** A cooked waste ordered after that cooked item's count always needs a **recount** (no `confirm_moves_after_count` for cooked waste). `RecordWaste` for a **cooked** item takes an optional `business_day_id`, with the **count's** day rule (S14): the open day, or a **closed day without a sheet**, by a holder of `close-daily-sheet` when it is not the open day. The Close screen's leftover prompt sends `RecordWaste { business_day_id: D }` and then `RecordCount { business_day_id: D, qty: count − wasted }` as **one screen action**, so the leftover lands on D (not D+1) and is never both in `closing` and in `user_waste`. Raw waste keeps the open-day rule. The count help says "count only what you keep" | M-4; targeted check M-4 |
| Dp-5 | **The sheet period is one business day.** Accepted pilot risk (targeted check m-8): a close → reopen → close date gives a reopened business day of its own; without a count and sheet for it, the next day closes as baseline and the reopened day's sales are in no sheet — the Close screen says "Count again for the reopened day". A day whose previous business day has no sheet closes as **baseline** (no `opening`, no variance). `chain_broken`, the ≤ 7-day period, the period-coverage weighting and the 8-day edge go; `period_business_day_ids` always holds one id (field kept, frozen shape). `CloseDailySheet` calls `theoreticalUsage` **once** (3 statements). "Off-peak" stays as screen advice (P-3); one day is ≈ 50 ms on the pilot box (C19 budget), so a morning close no longer freezes the till (⚠️ Changed by 08 v1.4.3 (owner 2026-12-10, budget): budget ≤ 500 ms; measured 172 ms whole close on the laptop — a sub-second hold once a day) | M-5; Q-2 |
| Dp-6 | **One count per item, from everywhere.** A count is the **total** of the item wherever it is: stove, degh, counters / zones, fridge, store. The count screen says **"Count everything, everywhere — one total"** (Urdu: "Sab jagah ka mila kar total likhein"). No per-place counts, no zone logic (owner: keep it simple). Risk (4) also names carried orders cooked after the count (`under` on D, `over` on D+1; `sales_after_count` does not see them) | M-6; Q-5 |
| Dp-7 | **Corrections move to 08d-3 (after go-live).** Cut for the pilot: S20 (`supersedes`, `out_of_date`, re-use of superseded costs), recount on a sheeted day, reversal on a sheeted day. In the pilot a day with a sheet refuses counts and reversals (`409 INVENTORY_DAY_NOT_ALLOWED { reason: 'has_sheet' }`) and `CloseDailySheet` takes no `supersedes` / `note`; a wrong sheet gets a note on the paper sheet. **Accepted pilot risks** (targeted check m-9): a kg-for-g typo found after the morning sheet stays in the MWA (the large-quantity guard is the only defence), and late changes to a sheeted day (offline replay, later voids / comps read live) cannot be re-closed; §7 risk (7)'s re-close promise is 08d-3's. Same-day recounts before the sheet (S9 `superseded`) are **not** cut. `INVENTORY_SHEET_CLOSED` stays reserved (appended, unused until 08d-3). Tests 17 and the sheeted-day halves of 13, 14, 24, 26 move to 08d-3 | X-2; Q-3 |
| Dp-8 | **Transfers stay.** The central kitchen delivers packets to the pilot branch, so `ReceiveTransfer` / `StockTransferReceived` ship in 08d-1 (name kept; recheck n-2 not taken) | X-3; Q-4 |
| Dp-9 | **Report = a list on the Close screen.** No hub admin report pages in the pilot (§8 item 3 deferred; no 00 admin-nav row needed, m-8 moot). The two queries stay, as **device** queries for `close-daily-sheet` or `view-reports` holders: `GET /queries/daily-sheets?from=&to=` (the last 14 by default) and **`GET /queries/daily-sheet?business_day_id=`** (the `/queries/:resource` pattern, m-7). The Close screen lists the last 14 sheets and opens one | X-4, m-7, m-8; Q-7 |
| Dp-10 | **One unknown-day answer in module 08.** An unknown `business_day_id` → **`404 BUSINESS_DAY_NOT_FOUND { business_day_id }`** (Part C F-1) in every 08d command and query; `INVENTORY_DAY_NOT_ALLOWED` keeps only the state reasons (`not_closed`, `has_sheet`, `later_sheet`); `INVENTORY_SHEET_NOT_FOUND` = a known day with no sheet | m-9; Q-8 |
| Dp-11 | **The day read.** "Day row" = one statement (the Part C §6.5 pattern): the day's `BusinessDayOpened` by `event_id`, `closed` = an `EXISTS BusinessDayClosed` before the next open, `LEFT JOIN daily_sheets`. Used by §6.4, §6.6, §6.7 | m-1 |
| Dp-12 | The screen always sends `business_day_id` (required from the client; the default stays for tests / admin only), so a count typed at the morning open never lands on the new day | m-2 |
| Dp-13 | **One `Projection`** (one name, one checkpoint) for the six inventory tables: +1 checkpoint `UPDATE` per append on the order path, inside 03a task 28's run (as Part C C19). `RecordCount` with N entries does N `day_seq` reads (per-event apply); result fields that need reads (`superseded` — S9's same-day recount flag, **kept**, its read counted; the reversal's `todays_cost`) are counted; statement lines are recounted with the test meter at build | m-3 |
| Dp-14 | `weigh_required`: the allowed units of a `g` item with `must_weigh_on_receipt` are `g` and the built-ins on `g` (`kg`, `pao`, `maund`, `lb`, `oz`); **every item unit** (e.g. "pcs = 200 g") → `422 CONFIG_REFERENCE_INVALID { reason: 'weigh_required' }` | m-4 |
| Dp-15 | 08b `parseItem` / `CostItem` gain two optional booleans `must_weigh_on_receipt`, `track_piece_count` (additive, 08b-owned file, Phase 0 P0.5), so 08d never parses the key itself (S2) | m-5 |
| Dp-16 | `resolveUnit` adapter in `apps/hub/src/inventory/cost.ts`: `ItemUnitRow` from `CostUnit` (`base_unit` = the item's `stock_unit`, one row per name as the snapshot sends) | m-6 |
| Dp-17 | The sheet's `staff_meal` column is labelled **"Staff meal (voided)"**; comped staff meals are in `comp` (Part C C12) | m-10 |
| Dp-18 | Accepted and stated in risk (4): a raw sale between a cooked count and a later raw count is flagged `sales_after_count` (conservative, never hides a loss) | m-11 |
| Dp-19 | Moot with Dp-5 and Dp-7 (no multi-day period, no corrections) | m-12 |
| Dp-20 | **01c row C-2** (listed in Part D §4.5 below and applied at approval on 01c's next free version): the cloud refuses a `stock_unit` change while `is_a_item = true` (`422 CONFIG_REFERENCE_INVALID { reason: 'a_item_unit' }`, +0 statements; the check sits beside 08b's C-11 recipe check, `menu-variants/service.ts:450–456`) | m-13 **⚠️ Changed by 08 v1.4.2 (G-7, AD-15):** widened to `before.is_a_item OR merged.is_a_item` (01c note, patch §B). |
| Dp-21 | Count screen: **"Enter last night's count"**; a count taken in the morning → tick "estimated" | m-14 |
| Dp-22 | **One `CostInputs` memo** for module 08: `apps/hub/src/inventory/inputs.ts` (Part C C8), owned by whichever of 08c / 08d merges first; the other imports it | m-15 |
| Dp-23 | Part D's version line records P-3 / P-4 (08c) and this patch; markers read "⚠️ Changed by 08d v1.0.1 (Dp-n)"; S13 carries the P-3 marker. Error codes live in `packages/domain/src/errors.ts` | n-1, n-3 |

## Part D v1.4.2 as-built patch — 08d build (owner 2026-12-09 / 10)

**v1.4.2 — as-built (2026-12-10).** Records where the 08d build (`module-08d-2`, board `docs/plans/08d-status.md`) and Part D v1.0.1 differed. Every change below was ruled by the owner during the build (G-n) or is an as-built choice inside the spec's text (AD-n, appendix G). Built: **08d-1 and 08d-2**. Not built: **08d-3** (Dp-7: corrections; list in H).

#### A. This file (Part D) — applied here, markers in place

| G / AD | Section | Change |
|---|---|---|
| G-7 → AD-15 | §5.2, §5.3; Dp-20 | **`stock_unit` is REQUIRED** on every inventory event line: `GoodsReceived` / `StockTransferReceived` lines, `WasteRecorded`, `CountRecorded` entries, `DailySheetClosed` items. §5.2 rows carry it (cost row also `unit_from_seq`). The fold (`unitRun`) uses only the steps from the item's last unit change on; a live state in another unit resets. A sheet item whose unit changed in the period closes `baseline` (existing reason; no new UI). |
| G-10 → AD-20 | §5.2, S7, §6.6, §6.7 | A config change is not an event, so every **read** compares the fold's `stock_unit` with the item's current unit (`stateForUnit`): mismatch → no history (menu cost; sheet `baseline`; day view lists only current-unit rows). |
| G-6 → AD-14 | S6, S7, S18, §5.2 | The fold reads **no item kind**. A packet's priced receipt moves avg; "a packet's cost is always menu" is decided at read time (`todaysCost`, sheet, screen) from the applied config. Cooked vs raw counts come from the day's frozen `inventory_day_sets`. Edge (accepted): a packet re-kinded to raw uses the old receipts' avg from then on. Test 1: "a packet's cost is always menu". |
| AD-8 | §5.3 `DailySheetClosed` | `chain_broken` dropped from `unreliable_reasons` (Dp-5: one-day period). 08d-3 would need `DailySheetClosed` v2 to bring it back. |
| G-5 → AD-13 | §6.4 Statements | A **cooked** count also upserts the cooked item's cost row (`max_seen`), the same way a raw count does: "… + 1 + 1 + (raw + cooked) entries × 1". Live = recompute = rebuild for cooked `max_seen` (test 22). |
| G-12 → AD-27 | §6.5 Statements | Handler = **2 + 2 × affected items** (reversed ∪ replacement); the v1.0.1 line said 3 + 2 × replacement items while its own script names 2 fixed reads. A waste replacement may switch stage / item. |
| G-15 → AD-29 | §6.6, §8.1, test 34 | **⚠️ Changed by 08 v1.4.5 (S1b-1, S1b-2, S1b-4): everyone on the Inventory screen holds `close-daily-sheet`, so everyone sees every entry.** `my_entries` = the caller's entries; for a **close-daily-sheet holder** (directory-masked, on a listed device) every entry of that day, another person's summary prefixed with their directory name. Same field, same shape, 6 statements. `ReverseInventoryEntry` already allows own or close-daily-sheet (h5). |
| G-18 → AD-35 | §6.6, S14, §6.7 edge | Additive **`closable_day: { business_day_id, business_date } \| null`**: the immediately previous business day when it is closed, has no sheet and no later sheet, and the shown day is open — exactly what `CloseDailySheet` accepts. Folded into the Dp-11 day-row statement (+0; 6 statements). The screen offers "Count last night's day" / "Close last night's sheet". |
| G-19 → AD-36 | Dp-5, §8 | The Close section shows a static line to close-daily-sheet holders: "If the day was reopened, count again before closing". No wire field. |
| AD-31 | §6.7 | A count in another `stock_unit` counts as **missing** (`409 INVENTORY_COUNT_MISSING`); a cooked item with a day row in another unit marks every A-item of its explosion (usage ∪ `partial_items`; empty partial → all) `baseline`; "moves after count" counts rows of any unit (S14 has no unit condition); variance settings read with defaults 300 bp / Rs 500. `DailySheetClosed` is appended inside `handle` so the result carries `event_id`. |
| AD-38, AD-33 | §8 (Close screen) | Leftover cooked food on the Close screen = `RecordWaste{cooked, business_day_id: D}` + `RecordCount{business_day_id: D, qty = count − wasted}`, whole stock units only; the Inventory screen never sends `business_day_id` on a waste (§6.3, Dp-4). UI says "Difference" (05 R5-49 bans "variance"). Per-unit cost not shown; each value labelled by `unit_cost_source` (S18). |
| G-16 → AD-30 | §10.5 test 36 | **Test 36 re-pointed** to the Close screen: last-14 list (15th not listed) + detail values = sheet, labelled by `unit_cost_source`. "Costs from the first close" goes with Dp-7 to 08d-3. |
| AD-37 | S15, Dp-9 | A person with only `view-reports` cannot open the Inventory screen (05a D-1: the five S15 keys), so cannot reach the sheet list at the pilot. Owner / Manager hold the keys by default. A reports-only path waits for the admin report (Dp-9). |
| G-11 → AD-21 | §6.4, Dp-10 | A count with no countable day → `404 BUSINESS_DAY_NOT_FOUND { business_day_id: null }` (Dp-10 also covers "no day to count on"). |
| AD-12, AD-40 | Dp-13 | The inventory projection's checkpoint `UPDATE` is +1 statement per append call (08c AD-35 pattern). On the merged tree every whole-append pin = **pre-08c + 3** (08c `sale_cost`, 02a DN-78 `table_ordering`, 08d `inventory`). |
| AD-18 | §5.3 | Event checks **proposed, not applied** (not in the spec): unit_cost ≥ 0; entered null ⇔ qty null; waste note min 1; excluded ⊆ required. A later version may adopt them. |
| AD-22 | §5.3 ranges | Event ranges are spec-exact: sheet quantities only ≤ 10⁹ (no ≥ 0); `actual_usage` / `variance_qty` uncapped (differences of capped values); 'other' waste needs a note present (blank allowed, §3.3). |

#### B. 01c Menu variants (→ next free version at the 08d final sync)

| G / AD | Row | Change |
|---|---|---|
| G-7 → AD-15 | C-2 (Dp-20) | "The cloud refuses a `stock_unit` change when the item is an A-item **before OR after** the change (`before.is_a_item OR merged.is_a_item`), so a kind ↔ packet change in one PATCH is covered." The untick → change → retick path stays open; the fold's unit runs (§A G-7) keep it correct. |
| G-9 → AD-16 | C-2 note | 08a #29, 08a #13, 08b #22 untick `is_a_item` before changing an A-item's unit on purpose. |

#### C. 00 Hub platform access (→ next free version at the 08d final sync)

| G / AD | Section | Change |
|---|---|---|
| G-13 → AD-27 | H-4 (`hashOmit`) | "A `hashOmit` path may resolve through a union: the registry accepts a path that resolves in any union member (`registry.ts` `resolvesToField`)." The reversal's replacement free text is omitted from the hash. |
| G-1 → AD-9 | device screens | "A device holds **1 – `SCREEN_KEYS.length`** screens (7 with `inventory`); error code and shape unchanged, message '1–7'." |
| AD-12 / AD-40 | auth statement pins | Device-waiting approve and every whole-append pin: pre-08c + 3 checkpoint `UPDATE`s. |

#### D. 01d Notifications / requests (→ next free version at the 08d final sync)

| G / AD | Section | Change |
|---|---|---|
| G-2 → AD-10 | AlertRaised screen enum | AlertRaised v6's screen enum includes `inventory` (additive key); `alerts.screen.inventory` string. |
| AD-12 / AD-40 | alert statement pins | deeplink-copy / deeplink-counts / downgraded-raise pins: pre-08c + 3. |
| G-1 → AD-9 | screens | "1–7 screens" where 01d names the count. |

#### E. 05a Device access screens (→ next free version at the 08d final sync)

| G / AD | Section | Change |
|---|---|---|
| G-1 → AD-9 | device profile | `set-device-profile` / `approve-pairing-request` cap = `SCREEN_KEYS.length` (7); `inventory` is the 7th key; D-1 lists the five S15 keys that open it. |

#### F. 02a Tables (→ next free version at the 08d final sync)

| G / AD | Section | Change |
|---|---|---|
| AD-12 / AD-40 | call-waiter statement pin | pre-08c + 3. |

#### G. As-built appendix (no spec change; inside the spec's text)

AD-1 – AD-7 (P0.0 sweep), AD-11 (cloud migration pins, builder keys into cl1), AD-16 (08a column list), AD-17 (cooked waste cost no-op; null recount does not un-anchor; typo `max_seen` accepted risk), AD-19, AD-23 – AD-26, AD-28 (roles editor: "Undo own entries" under the three recording keys, ticked with the first, never unticked), AD-32 (sheet list: newest 14 by default; one bound → 62 days; span > 62 → 400), AD-34 (08a I12 / 08b #32 guards allow the S18 08d labels), AD-39 (flake F-1). Full text: the 08d board.

**Migrations taken:** hub **`0043`**, cloud **`0029`**.

#### H. 08d-3 (not built, Dp-7)

Test #17 (corrections: out of date, `supersedes` + note, superseded costs, "costs from the first close"); the sheeted-day halves of #13, #14, #24, #26; S20. The pilot half of #17 is built (#677): a sheeted day refuses the recount and a second close; `supersedes` / `note` → 400.

#### I. Pilot switch-on (G-20) and remaining checks

- **⚠️ Changed by 08 v1.4.3 (owner 2026-12-10, budget):** Z2 on the laptop failed the old 50 ms (154 ms); the budget is now **500 ms**, so Z2 passes on the laptop. The pilot-box check (Z3) is `CloseDailySheet` on the 03a peak day ≤ 500 ms; if it passes, 08d-2 stays ON and the roles untick below is not needed.
- **⚠️ Changed by 08 v1.4.5 (S1b-1, S1b-2, S1b-4): the roles untick below no longer exists. To keep one person from closing the sheet, "Never allow" on that person; to keep all, no Inventory tick.** **08d-2 (daily sheet close) is ON by default** (0029 grants `close-daily-sheet` to Owner and Manager). **No code switch.** At pilot setup, if **Z2** has not passed, the owner unticks "Close daily sheet" on the Owner and Manager roles (roles editor) until it passes. Z3 #12 checks the Close section is hidden and `CloseDailySheet` answers 403.
- **Z2 perf** (owner's laptop, real disk): `theoreticalUsage` p95 ≤ 500 ms (v1.4.3; was 50 ms) on the peak day (`close-daily-sheet.perf.test.ts`), plus 08c's perf files.
- **Z3 hand checks** (real tablet): the 12 items on the board.
- **Acceptance map:** tests 1 – 36 each mapped to a merged PR on the board; #35 and #36 → **#683**.


**v1.0 — APPROVED (owner 2026-11-24 00:23 PKT, "8d approve!").** Reviews: hostile run 1 (`docs/reviews/08d_v0.1_hostile_run1.md`), run 2 (`08d_v0.2_hostile_run2.md`), targeted check (`08d_v0.3_targeted_check.md`), final check (`08d_v0.4_final_check.md`: 13/13 ✓, "Ready for owner approval: YES", 0 BLOCKER, 0 MAJOR, 6 MINOR, 4 NIT). Owner defaults confirmed with the approval: **OQ-10** the pilot counts only PAYE-COOKED among cooked items; **OQ-11** "Undo own entries" is ticked together with the recording keys (the owner may untick it). The final check's MINORs and NITs are folded here with markers "⚠️ v1.0 (id)": **n-a** test 28 order `(order_seq, seq)`; **n-b** test 9 split (bad item element vs bad price row); **n-c** the dead second `wanted` arm of `0020` dropped (no role holds the new recording keys before 0020; custom roles get the Undo key from the roles editor); **n-d** OQ-11 wording; **n-e** new unreliable reason **`cooked_excluded`**; **n-f** a correction's required set = superseded `required` minus its `excluded`; **nit-a** header version; **nit-b** 08b's own words quoted; **nit-c** day view lists `no_longer_tracked`; **nit-d** S13 line on the day after an exclusion. The part history below (v0.4 … v0.1) is kept as in `docs/specs/08d_Daily_Sheet_Part_v0.4.md`.

**v0.4 — DRAFT (2026-11-24), fixes the targeted check** (`docs/reviews/08d_v0.3_targeted_check.md`: 0 BLOCKER, 4 MAJOR, 7 MINOR, 2 NIT; resolution table at the end of that file). Next: quick check of the changed lines only. Markers "⚠️ v0.4 (id)". One line per item:
- **N-1** every move carries an **ordering position `order_seq`** (its own `seq`; a reversal's replacement takes the **reversed event's** `order_seq`). The fold, the recompute reads, "moves after count" and `count_seq_by_item` all order by `(order_seq, seq)`; a replacement is always applied by recompute (`foldItemCost`), never as a tail step; affected items = reversed ∪ replacement items. Test 14 / 2b hold by construction (S7, S14, S19, §5.2, §6.5).
- **N-2** the day's required set is written into the day's **first `CountRecorded`** (`required_set`), so a rebuild reproduces it; `inventory_day_sets` is derived from that field only (S2, §5.3, §6.4, tests 22, 33).
- **N-3** 08b v0.4's text applied: **"Snapshot has no `inventory` key, or `buildCostInputs` returns no items"** → `409 INVENTORY_NOT_CONFIGURED`; never a whole-key `InventorySnapshotSchema.safeParse` (that schema is for tests). An item dropped by 08b's element parse is `404 STOCK_ITEM_NOT_FOUND` for that line only; the day view shows `dropped > 0` (S2, §3.2, §3.3, §4.1, R-b (2), §9, test 9).
- **N-4** contract text checked: 08b v0.4 §4.3 carries R-b (3) verbatim and the 08c row carries R-c's signature verbatim (`count_seq_by_item`, `sold_after_count`, per-item `status`, `revenue_minor`); 08d's §4.1 row unchanged, R-b gate met once 08b v0.4 is approved.
- **n-1** default: **a role that holds `receive-stock`, `record-waste` or `count-inventory` also holds `reverse-inventory-entry`** ("Undo own entries"): the roles editor ticks it with the first of the three (01b row B-1), the seed and the `0020` backfill grant it to every active role holding any of the three. Own entry only; others' entries still need `close-daily-sheet`. OQ-11 asks the owner to confirm. **n-2** one processing order (§6.5's) written into §3.2. **n-3** an item of the frozen set that is no longer tracked at close (unticked / archived) is **excluded** with reason `no_longer_tracked`, not required (S2, S14). **n-4** S14 / S20 wording aligned; a correction's required set = the superseded sheet's; `cost_from: 'now'` removed. **n-5** backfill writes `role_permissions` (`ON CONFLICT (tenant_id, role_id, permission)`). **n-6** fold step input `ItemStep`; §6.5 statements add 2 × replacement items for the guard. **n-7** header cites 08b v0.4; F-1 path `packages/events/src/envelope.ts`. **nit-1** risk (4) states `sold_after_count` is by placing `seq`. **nit-2** `ignored_ticked` reason `no_recipe`.


**v0.3 — DRAFT (2026-11-23), fixes hostile run 2** (`docs/reviews/08d_v0.2_hostile_run2.md`: 0 BLOCKER, 10 MAJOR, 19 MINOR; run-1 rows M-4, M-7 ✗; resolution table at the end of that file) **and applies the owner rulings of 2026-11-23 23:15–23:45 PKT**. Next: targeted check of the changed rows. Markers "⚠️ v0.3 (id)". One line per item:
- **Owner rulings O-8 – O-11 (23:15–23:45):** **O-8** the person who recorded an entry may reverse their own entry, a manager may reverse any entry (S19, S15); **O-9** cooked items counted = the `prepared` items the owner ticks (`is_a_item` on a prepared item), each counted in **its own stock unit** — PAYE-COOKED in pieces, biryani / pulao in plates (`piece`); pilot set PAYE-COOKED, biryani / pulao by tick (S2, S10); **O-10** a sheet correction keeps the original frozen unit costs and can change counts (S14, S20); **O-11** sales after the count → reason `sales_after_count` with the quantity, no counting block (S13).
- **M-1** reversal: static permission `reverse-inventory-entry` checked by the pipeline (§3.2 order: `403` before any read) + a handler rule "own entry, or the actor holds `close-daily-sheet`" through `ctx.directory` (no `checked-in-handler`, no 00 row). **M-2** reversal carries optional `replacement` lines recorded on the **original** day. **M-3** while a day holds the latest sheet, a manager may recount and reverse for it; the sheet is marked out of date; the correction re-closes with the **original** costs (O-10). **M-4** one pure step function `stepItemCost` (`packages/domain/src/inventory/mwa.ts`), folded in `seq` order by live apply, reversal recompute and rebuild. **M-5** cooked set explicit (O-9) and frozen per day at its first count. **M-6** cloud `0020` ends with the release bump. **M-7** menu cost through 08a `pricePerStockUnit(effectiveMenuPrice(…))`; `stockItemUnitCost` gone. **M-8** `theoreticalUsage` returns per-item `status`, `revenue_minor`, `sold_after_count`; period coverage revenue-weighted; voids without disposition excluded; late lines → risk. **M-9** bases: Foundation **v1.16** (main, 05b) → **v1.17** by F-1 / F-2; 00 v1.12.4; 01d v1.3.6; 05a v1.0.5; 08a v1.0.1; "F-8" → F §5.8. **M-10** `sales_after_count` (O-11).
- **m-1** `day_seq` read from the event store by PK. **m-2** a key that fails `InventorySnapshotSchema` = not configured. **m-3** packets have no MWA: source `menu` always. **m-4** `on_hand` from the fold state; the extra read gone. **m-5** guard against 5 × the largest receipt **or count**; cooked waste guarded by cooked counts. **m-6** counts refused `later_sheet`. **m-7** paye's MWA ≈ last delivery: accepted, stated. **m-8** one `divRound` per item per sum. **m-9** close inputs = the applied snapshot. **m-10** period capped at 7 business days. **m-11** `flag_summary` shape. **m-12** index on `business_date`. **m-13** detail permission. **m-14** screen hint on cooked waste vs voids. **m-15** "Start the day first". **m-16** two races added. **m-17** backfill statement written. **m-18** checklist codes. **m-19** `lot_code` cut, ingredient transfer refused, moves device-only.

**v0.2 — DRAFT (2026-11-23)**, run 1 + owner rulings O-1 – O-7. **v0.1 — DRAFT (2026-11-23)**. Both kept as history.

This is the **08d part of module 08**, in its own file only so 08b and 08d can be drafted in parallel; **at approval it is folded into `08_Inventory_Costing_Spec` as its next version (owner OQ-1: one file for 08a–08d)**. Inputs: `docs/stories/08-g0.md` §3.3, §3.5, §3.12, §4, §7 drill 3; README **R39** (b) minimal scope, (c) paper fallback, (d) rulings C1–C12; 08a **v1.0.1** §4.3 row "08d"; 08b **v0.4** (`spec/08b-recipes-v0.3`, `c759a91b`, read only; ⚠️ v0.4 n-7) — the cross-slice contract below is fixed. Decision rows are **S1 …**.

---

## §1. Header

| Field | Value |
|---|---|
| Module | **⚠️ Changed by 08d v1.0.1 (Dp-5, Dp-7, Dp-9): one-day period, no corrections, no hub admin report in the pilot.** 08d A-item daily sheet: on the branch hub, **one screen** to record quick receipts, transfers-in, user waste and the closing count of the **A-items** and of the **cooked items the owner ticks**; a moving weighted average cost per raw A-item ("**today's cost**", 08a I12); `DailySheetClosed` per business day with variance flags; a hub admin report |
| Version | **v1.0.1 — APPROVED** (owner 2026-12-08; the patch above; with ⚠️ Changed by 08c v1.0 P-3, P-4). **v1.0 — APPROVED** (owner 2026-11-24, in module 08 v1.2). ⚠️ v1.0 (nit-a): v0.4 — DRAFT (2026-11-24, targeted check), v0.3 — DRAFT (run 2 + O-8 – O-11), v0.2, v0.1 — DRAFT |
| Depends on | ⚠️ v0.3 M-9: **Foundation v1.16** (→ v1.17 by F-1, F-2); **00 v1.12.4** (command pipeline, sessions, queries, `ctx.directory`); 01a v2.8 (business day S33, S55, day close); 01b v1.10.3 (permissions, §6.10 settings wire); 01c v1.2 (stock items, `prepared` stock); 01d v1.3.6; **05a v1.0.5** (screens, listed-only; the 05b staff tablet loads the same `/staff/` page, so the `inventory` key works there too); 04 v1.0.8 (`ItemVoided.disposition`, read through 08c); **08a v1.0.1** (`kind`, `is_a_item`, item units, `resolveUnit`, `effectiveMenuPrice`, `pricePerStockUnit`); **08b** (snapshot `inventory` key, `CostInputs`, `explodeStockItem`; row R-b); **08c** (`theoreticalUsage`; row R-c; 08d-2 only) |
| Inherits | **Shared Standards from Foundation v1.16 §6**, unchanged. Carried conventions C1–C9 |
| Changes other specs | Foundation (F-1, F-2, F-3), 01b (B-1, B-2), 01c (C-1), 01a (A-1), 05a (D-1), 08a (P-1), 08b requirement (R-b), 08c requirement (R-c), README (R-1). Versions (applied, ⚠️ v1.0): Foundation v1.17, 01b v1.11, 01c v1.4, 01a v2.10, 05a v1.0.6 (after 08b's 01a v2.9, 01b v1.10.4, 01c v1.3). Full list §4.5 |
| Tier | T2 Production |
| Milestone | A (pilot), by R39 (a). **Fallback (R39 c): if 08d is not live by 2027-02-28, the manager runs the paper sheet (5 A-items, signed daily) until it ships; the pilot does not slip for 08d** |
| Build split | **08d-1** (receive, transfer-in, waste, counts, reversal, today's cost, the screen, the day view) needs 08a + 08b. **08d-2** (`CloseDailySheet`, variance, report) ships **after 08c** (no close path without theoretical usage) |

### Stories covered

| Source | Item | How |
|---|---|---|
| 08-g0 §3.12, D13 | A-item daily sheet: quick receive, transfers, waste, closing count raw + cooked, daily variance | §6 batches 1–3 |
| 08-g0 D3, §3.5 step 1, MWA formula | MWA driven only by stock receipts with qty + price | S5, S6, S7 |
| 08-g0 D4 | One receiving event `GoodsReceived` with `mode`; pilot `quick_receive` only | S3 |
| 08-g0 D5 | One `CountRecorded` shape | S9 |
| 08-g0 §4 | "Not counted ≠ 0"; all A-items must be entered to close; weight + piece count on paye receipt; voided prepared food → waste, never unexplained | S9, S10, S4, S12 |
| 08-g0 D12, owner O-4 | Comps and staff meals are usage, never theft | S12, S13 |
| 08-g0 §7 drill 3 | Paper dry run, one week | §1 fallback; §12.3 OQ-6 |
| R39 (b) | 5 A-items, one hub screen, MWA, `DailySheetClosed` + flags 3 % AND Rs 500, hub admin report; nothing from POST | whole part |
| Owner O-8 – O-11 | Own-entry reversal, ticked cooked items in their own unit, corrections keep costs, sales after count flagged | S10, S13, S14, S19, S20 |

### In scope
- ⚠️ Changed by 08d v1.0.1 (Dp-7, Dp-9): `CloseDailySheet` without corrections; two device queries for the Close screen's list, no admin pages. Hub: six commands (`ReceiveGoods`, `ReceiveTransfer`, `RecordWaste`, `RecordCount`, `ReverseInventoryEntry`, `CloseDailySheet`), six events on a new **`inventory`** stream type, one projection group (six tables), three queries (screen day view, sheet list, sheet detail).
- Cloud: two `stock_items` columns 08a moved here (`must_weigh_on_receipt`, `track_piece_count`), two branch settings (variance thresholds), the permission backfill, the release bump; delivered to the hub (S15–S17).
- Client: the device screen **Inventory** (05a screen key `inventory`), ~~the hub admin report page~~ (⚠️ Changed by 08d v1.0.1, Dp-9: the Close screen's sheet list instead), owner-app fields.

### Out of scope
- Everything in 08-g0 §5 POST (suppliers, PO, full GRN modes, blind receiving, landed cost, credit memos, cash advances, requisitions, store / kitchen split, transit, CK dispatch and lots, count sessions, spot counts, 3-stage variance, vendor scores, restatement).
- `default_purchase_unit` (the screen remembers the last unit per item on the device), `opening_seed`, the engine level beside the cooked count, transfer of raw stock from another branch (⚠️ v0.3 m-19: refused), `lot_code` (⚠️ v0.3 m-19), `shelf_life_days`, receipt photos → §12.4.
- Market-rate entry on the hub: the owner keeps entering market rates in the owner app (08a I10, OQ-2); the hub screen records receipts.
- Cloud ingest and cloud reports (06 sync not built): every 08d report is on the hub.
- Theoretical usage itself → **08c** (R-c).

---

## §2. Existing architecture that must not change

| Item | Source |
|---|---|
| Hub is the authority for its events; envelope `{ event_id (ULID), tenant_id, branch_id, stream_type, stream_id, event_type, schema_version, payload, occurred_at, recorded_at, actor_id, device_id, seq }`; `stream_type` is a Zod enum with **no DB CHECK** | F §4.1 (C1) |
| Commands run through `POST /commands/<name>` (device) or `/admin/commands/<name>`, `defineCommand`, one writer transaction, `command_id` idempotency; **the pipeline resolves a static `CommandDef.permission` before the handler runs**; `'checked-in-handler'` is reserved for `HANDLER_CHECKED_COMMANDS` (`apps/hub/src/commands/registry.ts:36`, 00 §3.7 H-3); a handler reads further grants through `ctx.directory` (the session view, 05a §3.3a rules applied) | F §6.3; 00 v1.12.4 §3.5, §3.7 |
| The engine replays only its own `(stream_type, event_type)` lists (F §5.8); hub projections register with `registerHubProjections` and keep checkpoints | F §5.8; 04 H-2 |
| **The business day is an action, `business_date` only a label.** Two business days may share one `business_date` (01a test 143); a day's identity is its `BusinessDayOpened.event_id`, as `PresenceSet.business_day_id` already uses | 01a S33, S55 |
| Pre-cooked stock (`StockSet` / `StockAdded` / `StockReserved` / `StockConsumed`) is engine-owned and day-scoped; only `prepared` items reach it (08a I9) | F §3.1 D50; 01c V4–V5; 08a I9 |
| Money is integer minor units; quantities integers in the stock unit; BigInt inside calculations | F §4.1 D47; 01a S44; C4 |
| Void waste is a fact on `ItemVoided.disposition`; no second event for it (C10) | 04 V3, V4 |
| Config reaches the hub only as the cloud snapshot; optional `engine_settings` keys carry hub defaults (03b A-1 pattern); a snapshot body change needs a `config_version` bump to reach hubs (`0017` / AD-9 release pattern) | 01a S28, R29, MD-3 |
| Permissions not in `ALLOWED_ONLY_PERMISSIONS` may be granted `requires_approval`; default grants reach running tenants only by a migration selecting `roles.default_key` (`0015_billing_defaults_backfill.sql` pattern) | 01b §3.3; README row 199 |

---

## §3. Domain rules

### 3.1 Module decisions

| # | Decision | Reason | Overrides / changes |
|---|---|---|---|
| S1 | **New stream type `inventory`** (C3 (a), foundation bump approved). Stream ids: `grn:<grn_id>` (`GoodsReceived`), `xfer:<transfer_id>` (`StockTransferReceived`), `waste:<waste_id>` (`WasteRecorded`), `sheet:<business_day_id>` (`CountRecorded`, `DailySheetClosed`); `InventoryEntryReversed` is appended to the **reversed event's** stream. Every 08d payload carries `business_day_id` (the day it belongs to) **and** `business_date` (its label, C1). The engine never replays the stream | Engine replay untouched; one document per stream | F §4.1 (F-1), §3.1 D50 note (F-2) |
| S2 | **⚠️ Changed by 08 v1.4.6 (E3-1 – E3-3): every ticked prepared item is tracked, linked or count-only; raw lines take unticked items.** **Tracked items.** The **A-item set** = snapshot inventory items with `is_a_item = true` **and** `kind ∈ ingredient, packet`. ⚠️ v0.3 M-5 / O-9: the **tracked cooked items** = `prepared` stock items **the owner ticks** (`is_a_item = true` on a `prepared` item; owner form label "Count daily") whose published batch recipe, exploded with 08b `explodeStockItem(inputs, id, 1n)`, uses ≥ 1 A-item; a ticked prepared item whose explosion uses none is ignored and listed in the day view as "uses no A-item". Each is counted in **its own stock unit** (PAYE-COOKED in pieces; biryani / pulao in plates, stock unit `piece`). Raw lines (receive, transfer, raw waste, raw count) name an A-item; cooked lines (cooked waste, cooked count) name a tracked cooked item. Else `404 STOCK_ITEM_NOT_FOUND` (unknown / archived) or `422 INVENTORY_ITEM_NOT_TRACKED { stock_item_id, reason: 'not_a_item' \| 'not_cooked_item' \| 'not_packet' }`. ⚠️ v0.4 N-3 (08b v0.4 text): **"the `inventory` key is absent, or `buildCostInputs` returns no items" (⚠️ v1.0 nit-b: 08b's words)** → every 08d command and query `409 INVENTORY_NOT_CONFIGURED`; the screen shows "Inventory not set up". Never a whole-key `InventorySnapshotSchema.safeParse` (that schema is for the builder and tests). An item dropped by 08b's element-wise parse is simply absent: a line naming it answers `404 STOCK_ITEM_NOT_FOUND` for that line, and the day view shows `dropped > 0` as "Some inventory settings could not be read". ⚠️ v0.3 M-5: the **required set of a day** (A-items + tracked cooked items) is **frozen at the day's first `CountRecorded`**; ⚠️ v0.4 N-2: the command computes it when the day has none and writes it **into that event** (`required_set`), and `inventory_day_sets` is derived from that field only, so a rebuild reproduces it; an item ticked later that day is not required that day; `DailySheetClosed` stores the set. ⚠️ v0.4 n-3: an item of the frozen set that is **no longer tracked at close** (unticked, archived, or dropped by the parse) is not required: the sheet lists it under `excluded` with reason `no_longer_tracked` | R39 (b): the owner chooses what is counted; one pot counted once, in its own unit; a recipe publish never adds a nightly count by itself | — |
| S3 | **`GoodsReceived` is the only receiving event** (08-g0 D4); `mode: 'quick_receive'` is the only value of the v1 enum; a later mode is a **v2** with an identity upcaster (D46). Lines enter a quantity in any unit `resolveUnit` accepts for the item (08a I5, snapshot units); the event stores the entered `{ unit_name, qty_num, qty_den }`, the conversion used (`conv_num`, `conv_den`) and `qty_stock_units` = `divRound(qty_num × conv_num, qty_den × conv_den)` (S6 helper), ≥ 1 for receipts / transfers / waste, ≥ 0 for counts | One event as 08-g0 D4; integers (C4); the entered value stays auditable | 08-g0 §3.12 → integer form |
| S4 | **Receipt checks per item flag** (cloud fields, C-1): `must_weigh_on_receipt` ⇒ the entered unit resolves through `g` (the item's own `g`, a built-in on `g`, an item unit with `base_unit = 'g'`), never `piece` (`422 CONFIG_REFERENCE_INVALID { field: 'lines.N.unit_name', reason: 'weigh_required' }`); allowed only on items with `stock_unit = 'g'` (cloud CHECK + `400`). `track_piece_count` ⇒ `piece_count` 1 … 100 000 required on the line (`400`), refused on other items (`400`). Paye: kg **and** pieces (08-g0 §4); `piece_count` is shown in the day view and the sheet detail ("18.5 kg · 92 pcs", drill 1's input) | 08-g0 §4 | 08a §4.3 (fields moved here) |
| S5 | **Price on a receipt is optional.** `price_total_minor` (1 … 10¹⁰) present ⇒ the line updates the MWA (S6) and **is** the price observation; no separate `PriceObserved{grn}` event | 08-g0 D3's grn trend is the line itself (C10 reasoning) | 08-g0 D3 → the line is the observation |
| S6 | **⚠️ Changed by 08 v1.4.6 (E3-13, E3-14): an unticked item costs its menu cost; the average restarts.** **MWA ("today's cost") of an `ingredient` A-item**, in **micro-minor per stock unit** (1 µ-minor = 10⁻⁶ paisa; integer). One helper `divRound(n, d)` (BigInt, half away from zero, also for negatives) and **one division per update**: on a priced line `new_avg = divRound(on_hand × avg + price_total_minor × 10⁶, on_hand + qty)`; if `on_hand ≤ 0` or no `avg` yet: `new_avg = divRound(price_total_minor × 10⁶, qty)` (08-g0 §3.5). An unpriced line changes `on_hand` only. ⚠️ v0.3 m-3: **packets have no MWA** (their only cost is the menu price frozen on a transfer, S8). ⚠️ v0.3 M-7: **cost of an A-item at a moment** (`todaysCost`) = for an `ingredient`, its `avg_micro` with source `'mwa'` when it has one; otherwise (and always for a `packet`) its **menu cost** = 08a `pricePerStockUnit(effectiveMenuPrice(rows, branch_id, now, stock_unit))` on the snapshot's price rows (`CostInputs`, 08b; every row of an applied snapshot is in effect on the hub, 08b m-2), converted `divRound(num × 10⁶, den)`, source `'menu'`; else **none** (`null`, never 0) | Integers that do not grow; one rounding; no forward reference | 08-g0 MWA formula, integer form |
| S7 | **`on_hand` for the MWA: (a) count-anchored** (owner OQ-1 default). The **anchor** is the item's latest **non-null raw closing count ordered by business day** (`day_seq`, S1 / m-1), and `on_hand = anchor + Σ moves of later business days + Σ moves of the anchor day ordered after the anchor count (by `order_seq`, ⚠️ v0.4 N-1)`; no anchor → Σ of all moves. A null count never anchors. ⚠️ v0.3 M-4: the rule is evaluated by **one pure step function** `stepItemCost(state, event) → state` (`packages/domain/src/inventory/mwa.ts`) over the item's events **in `(order_seq, seq)` order** (⚠️ v0.4 N-1: a move's `order_seq` is its own `seq`, a replacement's is the reversed event's `order_seq`; a count's is its own `seq`), with "counts" meaning the counts **seen so far** (§5.2 fold state); live apply = one step; the reversal recompute (S19) and a projection rebuild = `foldItemCost(events) = events.reduce(stepItemCost, init)` over the same events in the same order, reversed events skipped — so all three give identical `avg_micro`, `on_hand` and `max_seen`. ⚠️ v0.3 m-7: paye sits in the degh at night, so its raw count is ≈ 0 and its MWA ≈ the last delivery's price — accepted (paye's "today's cost" reads as "last paye price"). The MWA is a projection and can be rebuilt under another rule; values frozen into later events (`unit_cost_micro`) keep the rule of their time | Pilot counts A-items daily; no 08c dependency; one fold, three callers | — |
| S8 | **⚠️ Changed by 08 v1.4.6 (E3-2): unticked packets too.** **Transfer-in, branch side only, packets only** (`StockTransferReceived`): `from_label` ≤ 40 (CK name), lines as S3 (`{ unit_name, qty_num, qty_den }` with frozen conversion). Unit cost = the packet's menu cost at receipt (08-g0 §3.5.4, S6), frozen as `unit_cost_micro` with `unit_cost_source: 'menu'` (null / null when it has no price). ⚠️ v0.3 m-19: an `ingredient` line → `422 INVENTORY_ITEM_NOT_TRACKED { reason: 'not_packet' }`; `lot_code` cut (CK lots are POST). No dispatch side, no discrepancy (POST) | 06 sync not built; one pilot branch | 08-g0 `StockTransferDispatched` → POST |
| S9 | **`CountRecorded`** (one shape, 08-g0 D5): one count per `(business_day_id, stock_item_id)` where the item is an **A-item (raw count)** or a **tracked cooked item (cooked count)**; `kind: 'closing'` only. `qty_stock_units` integer **0 … 10⁹** (an explicit 0 is entered and is zero) or **null = not counted**; `is_estimated`; entered unit kept as S3. A later `CountRecorded` for the same `(business_day_id, stock_item_id)` **supersedes** the earlier (recount, by `seq`). "Not counted" = no count or a null count; the screen's field starts blank, never 0, and offers a "0" chip. The row shows "counted by X at 22:10" | 08-g0 D5, §4 | 08-g0 `session_id`, `spot`, `opening_seed` → POST / removed |
| S10 | **⚠️ Changed by 08d v1.0.1 (Dp-4, Dp-6): one total count per item from everywhere; a cooked leftover after its count is waste + recount in one action.** **Cooked items, counted and wasted as themselves** (O-6, ⚠️ v0.3 O-9). A cooked count / waste names the tracked cooked item in **its** stock unit (PAYE-COOKED pieces, biryani plates), once, never under an A-item. Paye still in the degh at the night count is counted as PAYE-COOKED; a leftover that will be thrown away is a **cooked waste entry before the close** (the Close screen prompts for it). **Cooked and raw keep their own costs** (a cooked item's cost is its batch recipe's, 08b); the conversion below is **only** for the A-items' quantity variance: at close a cooked quantity's raw equivalent per A-item = `explodeStockItem(inputs, cooked_id, qty).usage[a_item]` (08b; EP → AP by yield, nested prepared items, depth ≤ 3, never throws); a `partial` explosion adds reason `cooked_partial` (S13). ⚠️ v0.3 m-9: the inputs are the snapshot **applied at the close** (a republish overnight moves last night's equivalents — accepted, stated). 08d does **not** write or read the engine's `StockSet`; no engine level is shown | One pot, one number, in the unit staff see; physical counts stay blind | — |
| S11 | **Waste.** `WasteRecorded` is **user waste only** (C10): `stage ∈ raw, cooked` (raw → an A-item, cooked → a tracked cooked item), `reason ∈ spoiled, expired, dropped, burnt, quality_reject, other` (`other` needs a note), quantity as S3. One valuation rule: raw waste freezes `unit_cost_micro` + `unit_cost_source` at record (S6); cooked waste freezes none and is valued at close through its raw equivalents (S10). Void waste is read by 08c from `ItemVoided` (R-c). ⚠️ v0.3 m-14: the cooked-waste form says "Voided plates are counted automatically — do not enter them here" (a voided plate also entered as cooked waste counts twice, §7). The engine's pre-cooked level is not touched (OQ-3) | C10; one source per fact | 08-g0 `void_after_prep, source: system` → 04 via 08c |
| S12 | **⚠️ Changed by 08 v1.4.6 (E3-7, E3-8): the time of a count, `used_after_count`, `used_after_open`.** **Theoretical usage comes from 08c** (cross-slice contract, R-c): `CloseDailySheet` calls `theoreticalUsage(db, { business_day_id, count_seq_by_item })` **once per business day of the period** (S13). ⚠️ v0.3 M-8: per stock item it returns `{ sold, comp, void_waste, staff_meal, sold_after_count, status: 'costed' \| 'partial' }` (fractions of stock units, full explosion, no `stopAt`), plus `coverage_bp` and `revenue_minor` for the day. Rules: sold + comp lines (**kitchen returns: a remake line counts in `comp`, a fix line is excluded; units returned after the bill stay in `sold` (Part C C14, C15; ⚠️ Changed by 08c v1.0, P-4)**); voided lines excluded except `wastage` (→ `void_waste`) and `staff_meal` (→ `staff_meal`, usage, its own column); `moved` excluded; `other` as `wastage`; **voids without a disposition (voided before preparation) excluded**; attribution = the `business_day_id` the line was placed in (carried-over orders stay with their placing day); coverage by revenue computed by 08c; `status = 'partial'` when any of the item's exploded lines was partial (e.g. an EP line with no yield); `sold_after_count` = the part of `sold + comp` from lines with `seq` greater than `count_seq_by_item[item]` (O-11). `theoretical_usage = sold + comp + void_waste + staff_meal`. Period: per-item fractions summed; **period coverage = `divRound(Σ coverage_bp × revenue_minor, Σ revenue_minor)`** (a day with 0 revenue counts as 10 000 bp, weight 0). There is no close before 08c | D12; one owner of the explosion; a missing yield never hides | 08b v0.1's `stopAt` model → removed |
| S13 | **⚠️ Changed by 08 v1.4.6 (E3-5 – E3-11): `baseline` on a changed link, the opening range, `opening_doubt`, `uncalculated`.** **⚠️ Changed by 08d v1.0.1 (Dp-5, Dp-3, Dp-17; ⚠️ Changed by 08c v1.0, P-3): the period is one business day (a gap → baseline); `cooked_partial` / `usage_partial` from `partial_items`; "Staff meal (voided)".** **The sheet** (`DailySheetClosed`, immutable), per A-item (cooked counts enter as raw equivalents). The **period** = the business days after the item's previous closed sheet up to this day (normally one; more when a closed day was skipped, then `chain_broken`; ⚠️ v0.3 m-10: **at most 7** business days — a longer gap closes as `baseline`). `opening` = the previous sheet's `closing` (none → **baseline**: `opening`, `actual_usage`, variance null, reason `baseline`); `received`, `transfer_in`, `user_waste` (raw + raw equivalent of cooked waste); `closing` = raw count + raw equivalent of the cooked counts; `actual_usage = opening + received + transfer_in − user_waste − closing`; `sold`, `comp`, `void_waste`, `staff_meal`, `theoretical_usage` (S12); ⚠️ v0.3 m-8: every fraction sum (theoretical, cooked equivalents of counts and of waste) is rounded **once per item** with `divRound`, at close; `variance_qty = actual_usage − theoretical_usage`; `variance_bp = divRound(variance_qty × 10 000, theoretical_usage)` (null when theoretical = 0); `unit_cost_micro` + `unit_cost_source` = `todaysCost` at the **first** close of the day (S20); `variance_value_minor = divRound(variance_qty × unit_cost_micro, 10⁶)` (null without a cost). **Flags**, two fields: `variance_flag` — `over` ⇔ `variance_qty > 0`, `under` ⇔ `< 0`, only when `|variance_bp| > pct_bp` (theoretical 0 with `variance_qty ≠ 0` passes the pct test) **and** `|variance_value_minor| > value_minor`, else `ok`; `null` when actual or the value is null. `unreliable_reasons[]` ⊆ `baseline`, `chain_broken`, `coverage` (`coverage_bp < 9 500`), `estimated` (any count of the item or its cooked items `is_estimated`), `no_cost`, `cooked_partial`, `usage_partial` (⚠️ v0.3 M-8: 08c `status = 'partial'`), `moves_after_count` (S14), `sales_after_count` (⚠️ v0.3 O-11: `sold_after_count > 0`; the item row carries `sold_after_count_qty` and the Close screen says "≈ 1 200 g paye sold after the count — recount after service next time"). `flag` (list view) = `unreliable` if any reason, else `variance_flag`; the detail always shows `variance_flag` beside the reasons | 08-g0 §3.12 formulas, integer form; a real `over` is never hidden; late sales never pass silently | — ⚠️ v1.0 n-e: when a **cooked** item of the day's set is excluded at close (`no_longer_tracked`), every A-item its explosion uses gets reason **`cooked_excluded`** (flag `unreliable`), because that item's raw equivalent is missing from their `closing`. ⚠️ v1.0 nit-d: the day after an exclusion, the item's opening looks back to its last sheet (period > 1 → `chain_broken`; > 7 → `baseline`) |
| S14 | **⚠️ Changed by 08 v1.4.6 (E3-4): only A-items and linked items can refuse a close.** **⚠️ Changed by 08d v1.0.1 (Dp-4, Dp-7, Dp-10): a cooked waste may name a closed day without a sheet (Dp-4); no counts, reversals or corrections on a sheeted day in the pilot; an unknown day → `404 BUSINESS_DAY_NOT_FOUND`.** **Day and close rules.** Moves (receive, transfer, waste) need the **open** day and belong to it (`409 BUSINESS_DAY_NOT_OPEN`, C8; ⚠️ v0.3 m-15: the screen says "Start the day first"), except a reversal's `replacement` (S19). Counts are allowed for the open day or a **closed day without a sheet**, provided no later day has a sheet (⚠️ v0.3 m-6: else `later_sheet`); **⚠️ Changed by 08 v1.4.4 (QA P1-32, 2026-12-26): so the day the Inventory page opens by itself (§6.6's default) is one that can still take a count;** ⚠️ v0.3 M-3: and for the day holding the **latest** sheet (no later day has a sheet) by a holder of `close-daily-sheet` — the day is then **out of date** (S20). `CloseDailySheet` is allowed only for a **closed** business day (after `BusinessDayClosed`) that has **no sheet**, or, with `supersedes`, for any day holding the **latest** sheet (⚠️ v0.4 n-4), provided **no later day has a sheet**; else `409 INVENTORY_DAY_NOT_ALLOWED { business_day_id, reason: 'not_closed' \| 'has_sheet' \| 'later_sheet' \| 'unknown' }`. Close needs a **non-null** count for every item of the day's **required set** that is still tracked (S2, ⚠️ v0.4 n-3; `409 INVENTORY_COUNT_MISSING { stock_item_ids }`). A move of an item on that day ordered **after** its count (by `order_seq`, ⚠️ v0.4 N-1; a replacement keeps its original's place, so a fixed typo is never "after count") is listed on the Close screen as "after count — recount?"; the close needs a recount or `confirm_moves_after_count: true`, and the confirmed items carry reason `moves_after_count`. Day close is **not** blocked by an unclosed sheet (fallback) | Counting happens at night; sheets closable next morning; no sale or move falls between two sheets; a wrong count is fixable | — |
| S15 | **⚠️ Changed by 08 v1.4.5 (S1b-1): on a device session the Inventory screen of the device gives all five; the roles decide only on admin sessions.** **Permissions** (01b row B-1): `receive-stock` (`ReceiveGoods`, `ReceiveTransfer`), `record-waste` (`RecordWaste`), `count-inventory` (`RecordCount`), `close-daily-sheet` (`CloseDailySheet`, corrections, recount / reversal on a sheeted day, the report), ⚠️ v0.3 M-1 / O-8 **`reverse-inventory-entry`** (`ReverseInventoryEntry`; the handler then narrows it, S19). Group `menu_stock`, scope `branch`. All five are **`ALLOWED_ONLY_PERMISSIONS`** (no approval flow exists for them; the roles API answers `422` on `requires_approval`, as 04 B-2). Defaults: Owner + Manager all five, reaching the running pilot tenant through an idempotent cloud **backfill migration by `default_key`** (§5.1, 0015 pattern). ⚠️ v0.4 n-1: **`reverse-inventory-entry` goes with the recording keys**: the roles editor shows it as "Undo own entries" under `receive-stock` / `record-waste` / `count-inventory` and ticks it together with the first of them (the owner may untick it); the `0020` backfill also grants it to every active role that already holds any of the three. No default role other than Owner / Manager records 08d entries, so the owner makes a "Store keeper" role with the four keys (OQ-4, OQ-11). `close-daily-sheet` is **listed-only** (05a row D-1): a manager's undo of someone else's entry, a recount after the sheet and a close need a listed device | Fill and close by different people, as on paper; the recorder fixes his own typo (O-8) | 01b §3.3, §4.2 (B-1); 05a §3.3 (D-1) ⚠️ v1.0 n-c: the `0020` backfill grants the Undo key to Owner + Manager only (no role holds the recording keys before 0020); custom roles get it from the roles editor, ticked with the first recording key |
| S16 | **⚠️ Changed by 08 v1.4.7 (E4-1): a third key, `inventory_count_at_close`.** **Settings** (R18, 01a row A-1, 01b row B-2): `inventory_variance_pct_bp` (default 300, 1 … 10 000) and `inventory_variance_value_minor` (default 50 000, 0 … 100 000 000) in `branch_engine_settings`, delivered as optional snapshot `engine_settings` keys with hub defaults. The engine never reads them; `engine_settings` is the branch-settings delivery channel (03b A-1 pattern). The close freezes the values used | 08-g0 §3.12 "configurable" | 01a §5 / snapshot `engine_settings`; 01b §6.10 wire |
| S17 | **Item fields from 08a** (01c row C-1): `must_weigh_on_receipt` (`stock_unit = 'g'` only), `track_piece_count` (`stock_unit ∈ g, ml`, not `packet`). Delivered by **08d's own row on 08b's snapshot `inventory.items[]`** (two optional fields; schema + builder; builder statement count unchanged, R-b); `inventory.items[]` holds active items only (08b §4.3). ⚠️ v0.3 M-6: the cloud migration ends with the **release bump** (§5.1) | Their first reader is this screen | 08a §4.3 row "08d" |
| S18 | **Labels** (08a I12, C7). The screen shows per A-item: **"Today's cost"** (`todaysCost`; when its source is `'menu'` — always for packets — the value is labelled **"Menu cost"**, never "today's cost"), today's received / transfer-in / waste, the count. Every frozen cost carries `unit_cost_source`; the report labels each value by it ("Rs 620 at today's cost" / "at menu cost") | 08a I12 | 08a I12 help line (row P-1) |
| S19 | **⚠️ Changed by 08 v1.4.8 (E5-21): a correction of a delivery or a transfer also needs `receive-stock`.** **⚠️ Changed by 08 v1.4.5 (S1b-2): everyone on the Inventory screen may reverse any entry of a day without a sheet; own-entry only for a person denied `close-daily-sheet`.** **⚠️ Changed by 08d v1.0.1 (Dp-2): no `replacement_event_id`; reversal and replacement are applied as two events.** **Reversal of moves** (⚠️ v0.3 M-1, M-2, O-8). `ReverseInventoryEntry { event_id, note, replacement? }` → `InventoryEntryReversed { reversed_event_id, reversed_event_type, business_day_id, business_date, note }` on the reversed event's stream, plus, when `replacement` is sent, **one new event of the reversed event's type** (same shape as its command's lines / fields, S2–S4 checks, guard) carrying the **reversed event's** `business_day_id` / `business_date`. Allowed for `GoodsReceived`, `StockTransferReceived`, `WasteRecorded` only (counts are recounted); once (`409 INVENTORY_ENTRY_REVERSED`); note 1 … 200 (`400`). **Who** (O-8): the pipeline checks `reverse-inventory-entry`; the handler then allows it when `actor_id` = the reversed event's `actor_id` (**own entry**), **or** the actor holds `close-daily-sheet` through `ctx.directory.resolve` (05a session rules: listed device), else `403 PERMISSION_DENIED { reason: 'not_own_entry' }`. **When:** the event's day has no sheet; or (M-3) it holds the latest sheet and the actor holds `close-daily-sheet` (the day becomes out of date, S20); else `409 INVENTORY_DAY_NOT_ALLOWED { reason: 'has_sheet' \| 'later_sheet' }`. Projections treat the reversed event's lines as absent; ⚠️ v0.4 N-1: the replacement's lines take the reversed event's **`order_seq`** (read from its `inventory_moves` rows, so a rebuild derives the same value from the events); `inventory_item_cost` of each **affected item (reversed ∪ replacement items)** is **recomputed** by `foldItemCost` over that item's steps in `(order_seq, seq)` order (S7, §6.5) — a replacement is never applied as a tail `stepItemCost`. Costs already frozen into later `WasteRecorded` rows are **not** rewritten (§7). **Large-quantity guard** (⚠️ v0.3 m-5): a receive / transfer / raw-waste / raw-count line whose `qty_stock_units` exceeds 5 × the item's `max_seen` (largest receipt line **or** count so far; cooked waste and cooked counts against the cooked item's largest count) needs `confirm_large: true`, else `422 INVENTORY_LARGE_QUANTITY { stock_item_id, qty_stock_units, max_seen }`; an item with nothing seen yet has no guard; `max_seen` comes from the fold, so a reversed 18 500 kg no longer counts | A typo of kg for g must not ruin the MWA or two sheets; the recorder fixes it at once | — |
| S20 | **⚠️ Changed by 08d v1.0.1 (Dp-7): deferred to 08d-3 (after go-live); not built in the pilot.** ⚠️ v0.3 M-3 / O-10: **Sheet corrections.** A day holding the latest sheet becomes **out of date** when a recount or a reversal lands on it after its sheet (`daily_sheets.out_of_date = 1`); the day view and the report show "Sheet out of date — close again". The correction is `CloseDailySheet { business_day_id, supersedes: <current sheet>, note }` (note required; `supersedes` must be the day's current sheet, else `409 INVENTORY_SHEET_CLOSED`); it recomputes quantities from the current counts and moves and **re-uses the superseded sheet's `unit_cost_micro` / `unit_cost_source` per item**; ⚠️ v0.4 n-4: its **required set is the superseded sheet's `required` minus its `excluded`** (⚠️ v1.0 n-f: = the items on the superseded sheet, so every item has a superseded cost; items still untracked go to `excluded` again; `cost_from: 'now'` is removed); settings and period are the superseded sheet's. A correction of a sheet that is not out of date is allowed too (late 08c lines, §7) | A wrong count found after closing is fixable; a correction never re-prices the day | — |

### 3.2 Command processing order (each command, a subset of F §6.3)

payload Zod (`400`) → session kind + **static** permission (pipeline, `403`) → inventory configured (key present and `buildCostInputs` returns items, ⚠️ v0.4 N-3; `409 INVENTORY_NOT_CONFIGURED`) → item checks S2 (`404` / `422`) → day rule S14 (`409`) → command rules (`422` / `409`). ⚠️ v0.4 n-2, **`ReverseInventoryEntry`** (§6.5's order, the only one): event lookup (`404 INVENTORY_ENTRY_NOT_FOUND`, `409 INVENTORY_ENTRY_REVERSED`) → handler narrowing (own entry, else `close-daily-sheet`; `403 not_own_entry`) → day rule S19 (`409`) → replacement checks S2–S4 and guard (`404` / `422`) → append (one writer transaction; projections applied live) → result. Idempotent retransmit by `command_id` returns the stored result (00 §3.5). ⚠️ v0.3 M-1: no event id is read before the static permission check.

### 3.3 Validation rules

| Rule | Error |
|---|---|
| Snapshot has no `inventory` key, or `buildCostInputs` returns no items (⚠️ v0.4 N-3) | `409 INVENTORY_NOT_CONFIGURED` |
| Line `stock_item_id` not in the snapshot's inventory items, or archived | `404 STOCK_ITEM_NOT_FOUND { stock_item_id }` |
| Raw line not an A-item; cooked line not a tracked cooked item; transfer line not a packet (S2, S8) | `422 INVENTORY_ITEM_NOT_TRACKED { stock_item_id, reason }` |
| Unit does not resolve for the item (08a I5) | `422 CONFIG_REFERENCE_INVALID { field: 'lines.N.unit_name', reason: 'not_convertible' }` |
| Weigh-required item entered in a non-weight unit (S4) | `422 CONFIG_REFERENCE_INVALID { field: 'lines.N.unit_name', reason: 'weigh_required' }` |
| `piece_count` missing on a `track_piece_count` item, or sent on another item | `400` |
| `qty_num` 1 … 10⁹ (counts: 0 … 10⁹), `qty_den` 1 … 10⁶; `qty_stock_units` ≥ 1 (counts ≥ 0) and ≤ 10⁹ | `400` |
| `price_total_minor` 1 … 10¹⁰ | `400` |
| Lines per command: 1 … 20; one line per item per command | `400` |
| Line above 5 × the item's `max_seen` without `confirm_large` (S19) | `422 INVENTORY_LARGE_QUANTITY { stock_item_id, qty_stock_units, max_seen }` |
| Waste `reason = 'other'` without `note`; any `note` ≤ 200; reversal / correction note 1 … 200 | `400` |
| Move with no open day | `409 BUSINESS_DAY_NOT_OPEN` |
| Count / close / reversal day not allowed (S14, S19); ⚠️ 08 v1.4.5 (S1b-5) a move meant for another open day: reason `other_day_open` | `409 INVENTORY_DAY_NOT_ALLOWED { business_day_id, reason }` |
| Reversal of someone else's entry without `close-daily-sheet` (S19) | `403 PERMISSION_DENIED { reason: 'not_own_entry' }` |
| ⚠️ New in 08 v1.4.8 (E5-21) A correction of a receipt or a transfer without `receive-stock` | `403 PERMISSION_DENIED { reason: 'may_not_receive' }` |
| Close without a non-null count for every item of the day's required set | `409 INVENTORY_COUNT_MISSING { stock_item_ids }` |
| Close with moves after a count and neither recount nor `confirm_moves_after_count` | `409 INVENTORY_MOVES_AFTER_COUNT { stock_item_ids }` |
| Correction whose `supersedes` is not the day's current sheet | **⚠️ Changed by 08d v1.0.1 (Dp-7): 08d-3 only.** `409 INVENTORY_SHEET_CLOSED { business_day_id, current_event_id }` |
| Reversal of an unknown event or a type not in S19 | `404 INVENTORY_ENTRY_NOT_FOUND { event_id }` |
| Second reversal of one event | `409 INVENTORY_ENTRY_REVERSED { event_id }` |
| `replacement` of the wrong shape for the reversed type | `400` |

### 3.4 Any item can be tracked (⚠️ New in 08 v1.4.6; 08e stories S-2, S-3, S-9; rules T0-1 – T0-13)

**Words.** *A-item*: as S2. *Prepared item*: a ticked `prepared` item. *Reach* of a prepared item = from `explodeStockItem(inputs, id, 1n)`, A-items only: `usage` (the ids it uses), `partial` (the ids in `partial_items`), and `all: true` when the explosion is `partial` and `partial_items` is empty. "Touches" = usage, partial, or all. *Day set* = the frozen required set (S2).

| Row | Rule |
|---|---|
| **E3-1** Tracked sets (T0-1 – T0-3, T0-6) | Changes S2. Every ticked `prepared` item with a readable stock unit is tracked. It is **linked** when `usage` or `partial` holds an A-item, else **count-only**, with a reason: `no_recipe` (no published batch recipe of its own), `recipe_incomplete` (the explosion is `partial` for any other cause), `uses_no_counted_ingredient` (complete, but nothing in it is counted). Linked items behave as before v1.4.6; new is that an item whose only A-item has a missing yield is linked. `ignored_ticked` is removed. |
| **E3-2** Lines (T0-1, T0-9) | `checkLineItem`: **raw** (receive, raw waste) takes any `ingredient` or `packet`, ticked or not; **transfer** any `packet`; **cooked** any tracked prepared item; **count** an A-item or a tracked prepared item. Else the same `422` with the same reasons (`not_a_item` on a raw line = not an ingredient or packet). S3, S4 and S19 hold for unticked items. |
| **E3-3** What is stored | `RequiredSet.cooked_item_ids` holds linked **and** count-only ids (both fold as cooked counts). New optional `required_set.cooked_reach: [{ stock_item_id, usage: [..], partial: [..], all? }]`, one per linked item; a cooked id without one is count-only. `CountRecorded` of a prepared item: optional `reach: { usage, partial, all? } \| null` (`null` = count-only at this count). `cooked_reach` or `reach` absent = an event from before v1.4.6: "not known", today's rules. `DailySheetClosed.required` never carries `cooked_reach`. From v1.4.6 on all of them are **always written**, `[]` when nothing is linked: an empty list is not "not known". |
| **E3-4** Count-only at the close (T0-4, T0-5) | A count-only item gives nothing to `computeSheet`: no count, waste, exclusion, count time or unit change. A missing count, or a waste after its count, never refuses the close, and the day view sends `moves_after_count: false` for it; `INVENTORY_COUNT_MISSING` names A-items and items linked at the close only. |
| **E3-5** An item that starts or stops being linked (T0-8) | **Starts:** a prepared item linked at the close with a non-null count that day enters the closing and `cooked_reach`, in the day set or not; not in the set, its missing count never refuses the close. **Stops:** an item of the day set, or counted that day, that was linked in the set or in any count of the day and is not linked at the close (count-only, or no longer tracked) adds nothing and marks `cooked_excluded` on every A-item it touches in **any** reach stored that day (set and counts), never by exploding it now. No reach known (old events) → v1.4.5's rule. Only an item no longer tracked goes into `excluded`. |
| **E3-6** Same items in opening and closing (T0-12) | `DailySheetClosed` gets optional `cooked_reach`, one per item that entered its closing (linked at the close). For A-item x and every prepared item p on the previous sheet's `cooked_reach`, in the day set or counted that day, ask "is x in p's `usage`" of: the previous sheet, **each** count of p that day (a null count and an unknown reach are skipped), and **this sheet's own `cooked_reach`** (a p that did not enter tonight's closing = no; never p's recipe now). Not the same everywhere → x closes as `baseline`, and, when x would otherwise have an opening, its row says `baseline_cause: 'link_changed'` (optional; absent = no opening count). Quantities do not matter, 0 included. Previous sheet without the field: `baseline` for every x with `closing_cooked_equiv` above 0 on it or in the `usage` of an item linked now. |
| **E3-7** The time of a count (T0-12, F-64) | = the `seq` of the item's last non-null count of the day in its current unit. **Exception, the leftover action (Dp-4):** a count that equals the count before it minus the cooked waste booked between the two (more than 0; as first booked, also when undone or corrected later) keeps the time of the count before it, through repeats. `count_seq_by_item[x]` = the earliest time among x's raw count and the counts of the linked items that touch x. S14's "after the count" keeps the count's own `seq`. |
| **E3-8** Used after the count (S12, T0-12) | `theoreticalUsage` also returns per item `used_after_count` (= sold + comp + void_waste + staff_meal of lines with `added_seq` above the time) and `used_after_open` (such a line used something, and names the item in its `partial_items`, or uses it with an unknown quantity). Same call, 3 statements. The row stores optional `used_after_count_qty` and `used_after_open?: true`. **Same day:** reason `sales_after_count` when the quantity is above 0 or open (was: `sold_after_count`, whose field keeps its meaning). |
| **E3-9** The opening is a range (T0-12) | With U = the previous row's `used_after_count_qty`: `high` = its `closing`, `low` = max(0, closing − U). The row's `opening`, `actual_usage`, `variance_*` and `variance_flag` are worked out from **low**; when U > 0 the same six from high are stored in optional `high: { opening, actual_usage, variance_qty, variance_bp, variance_value_minor, variance_flag }`. The row also stores optional `opening_used_after_qty` (= U, when above 0) and `opening_open: true` (the previous row is open, below). **`opening_doubt`** (optional list, this order): `estimated` (the previous row has that reason); `used_after_count` (U > 0 and the two `variance_flag` differ or are null; or the previous row is open: `used_after_open`, or a row without the new fields whose reasons hold `sales_after_count`, U then = its `sold_after_count_qty`); `incomplete_closing` (the previous row has `cooked_partial`, `cooked_excluded` or `moves_after_count`). `flag` = `unreliable` when a reason **or** a doubt is there. No opening (`baseline`) → no doubt and no `high`. A doubt keeps every figure, and never repeats itself the next day: only the previous row's own reasons and U are read, not its doubts. |
| **E3-10** A late count (T0-12, F-49) | A count whose time (E3-7) is after the next `BusinessDayOpened` counts as estimated for the A-items it touches: reason `estimated`, and the row says `late_count: true` (optional) when no count that touches it was ticked Estimated. `is_estimated` on the event does not change. |
| **E3-11** What is not in the calculation (T0-13, S-9) | `DailySheetClosed` gets optional `uncalculated: [{ kind, id: string \| null, name, unit, qty: number \| null, after_count_qty?, reason }]`; absent when empty; at any coverage; flags and the 95 % limit do not change. **`dish`**: each menu item of the day with lines used (sold, comped, voided as wastage, staff meal or other) whose usage is not fully known: no cost row, no recipe, an option without a recipe, a `partial` explosion at any level, or an unknown quantity. Partial only in money → not listed. The delivery charge line (`config.delivery.charge_item.item_id`) → never listed, as in `owner-view/inputs.ts`. Grouped by item and reason; `qty` = what was used, in the sale unit; `after_count_qty` = the part entered after the day's earliest required count (E3-7 times of A-items and linked items). **`dish_before`**: the previous business day's `dish` entries with `after_count_qty` above 0, that as `qty`. **`prepared`**: a count-only item whose explosion is `partial`, when its count tonight is above 0, or it was not counted, or it was wasted today (not reversed), or the previous business day's sheet lists it with a quantity above 0 (also when it has left the day set); `qty` = tonight's count, null when there is none. Reasons: `no_recipe`, `option_no_recipe`, `old_recipe` (= Part C `recipe_not_in_config`), `recipe_incomplete` (also a line without a cost row). `CloseDailySheetResult` gets `uncalculated?` too. `name` = the name on the order line, or the item's. |
| **E3-12** Day view (T0-6, T0-9, T0-10) | `inventory-day`: `cooked_items[]` holds all tracked prepared items, each with `count_only: null \| 'no_recipe' \| 'recipe_incomplete' \| 'uses_no_counted_ingredient'`; `ignored_ticked` is gone; new `next_day_open: boolean` (a later day has opened); new **`other_items[]`**: the unticked ingredients and packets by name, `{ stock_item_id, name, code, kind, stock_unit, units, must_weigh_on_receipt, track_piece_count, received, received_pieces, transfer_in, user_waste_raw, last_delivery: { display_per, business_date } \| null }`; `a_items[]` gets `kind`. *Last delivery* = price ÷ quantity of the latest priced, not reversed receipt in the item's current unit, latest by `order_seq`, `seq`, `line_no`. **Statements: 7** (+1: the last deliveries, one read for all items). The size of the answer with 200 items is recorded in the plan. |
| **E3-13** Cost of an unticked item (T0-9) | `todaysCost`: an item that is not ticked in the config applied now answers its menu cost or none, never the average. |
| **E3-14** The average restarts (S6, S7, T0-9) | An item's average and on-hand are folded only from its **start**; `max_seen` still from its whole unit run. The start is the later of: **(a)** just after the last day set (by `frozen_seq`) that does not hold the item among its A-items: steps with `order_seq` above that `frozen_seq`; **(b)** for each **restart set** that holds it (no day set before it, or more than 7 business days opened after the day of the set before it by `frozen_seq`, up to and with its own day; a branch that was closed opened none): with L = the item's last priced receipt with `order_seq` between the two sets' `frozen_seq`, the earliest priced receipt of the 7 opened business days that end on L's day, and before the set; that receipt counts whole; no L → this set moves nothing. Neither → the whole run, as before. Corrections find it again from the rows (reversed lines out, a replacement at its original's place and date). **Live:** storing a day set clears average and on-hand of every item it does not hold (1 `UPDATE`); a restart set also recomputes every item it holds. **Opened days**: the `inventory` projection folds `BusinessDayOpened` into `inventory_opened_days` (+ 1 statement on that event), so a rebuild of `inventory` alone finds them; the day sets and the opened days are one read. **One reader** of an item's steps and start serves the projection and `ReverseInventoryEntry` (whose own copy goes). Live = recompute = rebuild. |

**Accepted** (T0): one prepared item counted in the afternoon widens the range of everything it reaches by the evening's sales; the same recipe with other quantities still moves last night's equivalents (S10 m-9); a dish entered before the count and cooked after it (§7 risk 4); an item unticked through one night's count falls back to the menu cost until its next priced receipt; raw waste entered before a branch's first count keeps the average of that moment.

### 3.5 Closing the day reminds about the count (⚠️ New in 08 v1.4.7; 08e story S-4; rules T1-1 – T1-7)

| Row | Rule |
|---|---|
| **E4-1** The setting (T1-1) | `inventory_count_at_close`: `off` \| `warn`, default `warn`, per branch, in `branch_engine_settings`, by S16's channel: an optional snapshot `engine_settings` key, absent → `warn`. A value this hub does not know reads as `warn` (loose on the hub, R29; the engine never reads it). There is no `block` value. |
| **E4-2** What "not counted" is (T1-2) | For one business day: the day's set (frozen, else `requiredSetNow`) minus `noLongerTracked`, minus every item whose current count of that day is non-null **and** in the item's stock unit of the config applied now. A count of 0 is a count. A null count, or one in another unit, is not (S14). **Count-only items are in it** (T0-5). One pure function of (set row, count rows, tracked sets) returns the ids; the names come from the config. It never writes the day's set. An empty day set gives 0. Beside the ids it says how many of them a close needs (**`needed`**: A-items and linked items, `CloseDailySheet`'s own list, E3-4): `needed` 0 means that no count is missing for the close, whatever count-only item is left; an entry made after a count can still ask for a recount on the Close page (S14). **Accepted (P4-01, 2026-12-27):** an item made "Count daily" after the day's first count is not in that day's set (S2), so the reminder leaves it out, while the count page lists it and counts it in M (S1a-3: what the hub lists now). For the rest of that day the two can differ, "All 11 items are counted" beside "11 of 12 counted". The day and its sheet close without it, a count of it is taken, and from the next day both agree. |
| **E4-3** The X report (T1-2, T1-4, T1-6) | `GET /queries/x-report` gains optional `inventory_count: { not_counted: number, needed: number, names: string[], total: number } \| { unreadable: true }` for the open day: `names` = the first three, those a close needs first, then by name, no cost and no quantity. **Absent** when the setting is `off`, the config has no `inventory` key or an empty one, or items are readable and there is nothing to count (`total` 0; `total` = the set minus `noLongerTracked`). An `inventory` key with entries of which no item could be read, or any failure while working it out, → `{ unreadable: true }` and a hub log line; the X report itself never fails for it. Permission: the X's own (`view-reports`); no inventory right is asked. + 1 statement (the day row, its set and its counts together); 0 when absent for the setting or the config. The Z report and the printed X do not carry it. |
| **E4-4** The business day (T1-5, T1-7) | `GET /queries/business-day` gains, beside `day`, optional `inventory_sheet: { business_day_id, business_date, z_no?, not_counted: number, needed: number } \| { business_day_id, business_date, z_no?, not_counted: null }` (`z_no`: its report number, only when another business day has the same date): the **latest closed** business day, when neither it nor a later day has a sheet (S14's own condition, by `day_seq`). `not_counted` null = could not be read. **Absent** when that day has a sheet, when only an older day has none, when no day was ever closed, when that day has nothing to count, and by E4-3's two conditions. **Accepted:** on the morning inventory is first set up, it names the evening before; such a day can still be counted (S14), and an exception would hide the first missed nights of a new branch. Between two days it is the day just closed; while a day is open, the day before it. Any device session reads it, as today: a date and a number, no name and no money. + 1 statement. |
| **E4-5** It never stops anything (T1-3) | No day-close guard, no refusal, no tick. `CloseBusinessDay` and `OpenBusinessDay` do not change (S14, C8). |

### 3.6 The bill of a delivery (⚠️ New in 08 v1.4.8; 08e stories S-5, S-7; rules T3-1 – T3-12, T2-11)

**Words.** *Receipt* = a `GoodsReceived`. *Amount* = a line's `price_total_minor`, what the bill says for that line. *Rate* = amount ÷ quantity; it is shown and typed, never stored. *Priced* line = one with an amount. *Items' sum* = the sum of a receipt's amounts. *Fold order* = `order_seq`, `seq`, `line_no`.

| Row | Rule |
|---|---|
| **E5-1** What is stored | `GoodsReceived` gains optional `bill_total_minor` (as `price_total_minor`: 1 … 10¹⁰), `rounded: true` ("Rounded by the seller"), `confirm_bill_difference`, per line `confirm_large_price` (both as `confirm_large` today: stored, so a confirmed odd price can be found later) and `already_counted: true` (E5-12). New event **`ReceiptPriced` v1** on the receipt's own `grn:` stream: `{ receipt_event_id, business_day_id, business_date, lines: [{ line_no, stock_item_id, price_total_minor \| null, confirm_large_price? }] (0 … 20), bill_total_minor?: amount \| null, rounded?: true, confirm_bill_difference?, note? }`, `.strict()`; the day is the receipt's. The latest by `seq` wins, per line and for the bill total. `null` = taken away. `rounded` is the bill's **as it stands after it** (absent = not rounded). |
| **E5-2** Receiving with a bill (T3-12) | `ReceiveGoods` takes optional `bill_total_minor`, `rounded`, `confirm_bill_difference`, and per line `confirm_large_price`. The bill total is of this receipt's lines, 20 at most (§3.3). Lines without an amount stay allowed, with or without a bill total. **The hub never makes an amount**: it stores what it was sent. |
| **E5-3** The bill against the items (T3-12) | One pure function, `billCheck({ bill_total, rounded, amounts: (bigint \| null)[] })`, for receiving, `PriceReceipt` (on the receipt as it would stand after it) and a correction, and the same one on the screen. No bill total → nothing to check (a `rounded` without one: `400`). **Every line priced:** `d = bill total − items' sum`. With `rounded`: `|d|` ≤ Rs 100 and ≤ 2 % of the bill total → **match**, else `400`. Without it: `|d|` ≤ Rs 1 × lines → **match**, else **different**. **Some line unpriced:** `rounded` → `400`; the items' sum below the bill total → **open**; at or above it → **different** (nothing is left for the rest). *Different* without `confirm_bill_difference: true` → `422 INVENTORY_BILL_MISMATCH { bill_total_minor, items_total_minor, unpriced: number }`, nothing stored. **The difference is never spread over the lines, stored as a rate or shown as one.** |
| **E5-4** A rate that looks wrong (T2-11, S-7) | Each amount in `ReceiveGoods` and `PriceReceipt`, and in a correction's lines except one whose item, stock quantity and amount equal its old line's. *References*: the set price (`effectiveMenuPrice` now, for the branch) and the item's **latest priced, not reversed receipt line in its current unit**, never the receipt being priced or corrected. Far = more than 50 % away: `2 × |a·Q − A·q| > A·q` in exact integers, for amount `a` of quantity `q` against `A` for `Q`. Far from **every** reference that exists, and at least one exists, without `confirm_large_price: true` → `422 INVENTORY_LARGE_PRICE { line_no, stock_item_id, display_per, reference: { kind: 'last_delivery' \| 'set_price', display_per, business_date? } }` for the first such line (the last delivery named first when both exist). No reference → no check. + 1 statement in each command (the last deliveries of its items, one read). After `INVENTORY_LARGE_QUANTITY`, before `INVENTORY_BILL_MISMATCH`. |
| **E5-5** `PriceReceipt` (T3-1, T3-2, T3-3, T3-6, T3-7) | Permission `receive-stock`, device session, not queueable; the Inventory screen gives it (S1b-1). `{ event_id, seen_price_event_id: id \| null, lines: [{ line_no, price_total_minor \| null, confirm_large_price? }] (0 … 20, no `line_no` twice), bill_total_minor?: amount \| null, rounded?: true, confirm_bill_difference?, note? }`; neither a line nor a bill total → `400`. Any person may price any receipt, of any past day, **with or without a sheet, with or without an open day**; it moves no stock. Order: `404 INVENTORY_ENTRY_NOT_FOUND` (unknown id or not a receipt) → `409 INVENTORY_ENTRY_REVERSED` → `seen_price_event_id` is not the receipt's last price event → **`409 INVENTORY_PRICE_CHANGED { event_id }`** (someone else added or changed an amount) → an unknown `line_no` `400` → a line or a bill total that has a value and gets another one, without a `note` of 1 – 200: `400` at `note` → E5-4 → E5-3. `null` **takes a stored amount or bill total away** (it is a change, so it needs the note; on one that is not stored: `400`): an amount written on the wrong delivery always has a way back, also when its day has a sheet. `note` is free text: `hashOmit`. Result: `{ event_id: <receipt>, price_event_id, items: [{ stock_item_id, before: TodaysCostWire \| null, after: TodaysCostWire \| null }] }`. |
| **E5-6** The fold (T3-4) | New table `inventory_receipts` (§5.2), one row per receipt. `ReceiptPriced` writes the amounts on the receipt's `inventory_moves` rows, the bill on its `inventory_receipts` row, then recomputes each priced item as a reversal does (E3-14's one reader): **the amount counts at the receipt's place in the fold**, as if it had been typed that day. Its own `seq` orders nothing. The command's `after` = the same fold with the new amounts put in. Live = recompute = rebuild. The event is in `INVENTORY_EVENT_TYPES`; a `ReceiptPriced` whose receipt has no row does nothing and warns (ids only). |
| **E5-7** What a late amount changes (T3-5) | Today's cost from now on, and last deliveries. **Never** a closed sheet, a frozen waste cost, an `OrderCosted` row or a closed day's food cost. |
| **E5-8** A correction keeps the amounts (T3-9) | For a receipt, `ReverseInventoryEntry.replacement` takes E5-2's fields, `seen_price_event_id` (absent counts as `null`), `confirm_price_removed?`, and per line `from_line_no: number \| null` (each old line at most once, a known one, else `400`). `seen_price_event_id` stale → `409 INVENTORY_PRICE_CHANGED`. An old line with an amount that no line names, or whose line has none, or a bill total that is gone, without `confirm_price_removed: true` → **`409 INVENTORY_PRICE_LOST { line_nos, bill_total: boolean }`**, so an older screen that sends neither field is refused, never obeyed. `INVENTORY_PRICE_CHANGED` is checked first. An absent `seen_price_event_id` on a receipt with a price event is stale. Nothing is matched by item or by position. Then E5-4 and E5-3 as for a new receipt. The replacement `GoodsReceived` carries everything itself: a price event of the reversed receipt has no effect on it, and its own last price event is `null`. `already_counted` is copied from the reversed receipt, and then every replacement line goes through E5-12 again: its check for a count, and its own place. An Undo without a replacement asks nothing of this. |
| **E5-9** The sheet says it (T3-10) | The fold state gains `unpriced_qty`: + the quantity of each step that adds stock without an amount; back to 0 when the average is set from one line alone on an on-hand of 0 or less, at a restart (E3-14) and at a unit change; **an amount on a later delivery does not clear it**. It is in `inventory_item_cost.unpriced_qty`. `DailySheetClosed.items[]` gains optional `unpriced_qty` (above 0, on an ingredient row whose `unit_cost_source` is `mwa`), as of the close. Quantity, value and flag do not change. No statement more. |
| **E5-10** Query `GET /queries/receipts?show=missing\|all&cursor=&limit=`, or `?event_id=` for one receipt (T3-8) | Any of the five, device session; `limit` 1 … 50, default 20 (F §6.3 paging). Not reversed receipts; `event_id` of a reversed or unknown one → `404 INVENTORY_ENTRY_NOT_FOUND`, of any other → that one, priced or not. `missing` = with at least one unpriced line, **oldest first** by `day_seq`, `seq`; `all` = newest first. `{ total, receipts: [{ event_id, business_day_id, business_date, supplier: string \| null, received_by_name, received_at, already_counted: boolean, price_event_id: id \| null, priced_by_name: string \| null, priced_at: number \| null, bill_total_minor: string \| null, rounded: boolean, amount_minor: string \| null, reversible: boolean, lines: [{ line_no, stock_item_id, name, stock_unit, unit_name, qty_num, qty_den, conv_num, conv_den, qty_stock_units, piece_count: number \| null, price_total_minor: string \| null, last_delivery \| null }] }], next_cursor }`. `amount_minor` = the bill total, else the items' sum when every line is priced, else null: **the one amount of the delivery** (T3-11), which the supplier module will read. `reversible` = S19's rules with E5-12's exception, for the asking person. `last_delivery` = E5-11's, from another receipt than this one. **3 statements**: the page with the total, its lines, the last deliveries. |
| **E5-11** Day view | `a_items[].last_delivery` like `other_items[]`; both gain `price_total_minor` and `qty_stock_units`, the exact pair behind `display_per`. Same statement, now for every raw item, here and in E5-4: latest by `day_seq`, then `order_seq`, `seq`, so a bill typed late never hides a newer delivery. |
| **E5-12** A bill whose goods are already counted (owner, 2026-12-27) | A delivery refused because its day ended (S1b-10), and which was in that night's count, is not entered again, so its bill would be lost: 20 kg at Rs 700 is Rs 14,000 in no cost and no khata. `ReceiveGoods` takes optional `counted_day_id`, not together with `expected_open_day_id` (`400`): **any closed** business day (unknown → `404 BUSINESS_DAY_NOT_FOUND`; the open one → `409 INVENTORY_DAY_NOT_ALLOWED { reason: 'day_open' }`), with or without a sheet, whether or not a day is open. Every line whose item is ticked "Count daily" needs a count of that day with a quantity, else `409 INVENTORY_DAY_NOT_ALLOWED { reason: 'item_not_counted', stock_item_ids }`: such goods are not in a count, they are received today. The receipt belongs to **that** day, with `already_counted: true`. In the fold each line stands **just before that day's first count of its item** (`order_seq` = the smaller of that count's `order_seq` and, when the day's set (S14) holds the item, the set's `frozen_seq`, minus 1; a tie goes by `seq`, so a restart, E3-14, never leaves it out), an item without a count that day at the receipt's own `seq`; its items are recomputed, never stepped. So the count already holds it, today's stock of a counted item does not grow, no count of that day asks for a recount (S14), and its rate enters the average as if typed on the day, also when the day before was counted late. Without a sheet yet, that day's sheet shows it as received. **With a sheet, the sheet stays as it is**: it showed that much less used than the recipes say, and says nothing new. **Undo:** for an `already_counted` receipt S19's `has_sheet` and `later_sheet` hold only when its **own** day has a sheet recorded after the receipt: no other sheet ever held it, so a bill saved twice or on the wrong day can be taken back. |

**Accepted** (T3): two rates that are wrong by the same amount in opposite directions still match; a bill of more than 20 items is entered as two receipts, each without the paper's total; an unpriced delivery that was used up long ago keeps the note until its amount is added; free goods have no amount (0 is not one): free goods of an item that is also paid are added to that line's quantity, which is their true rate; another free item stays under "Amount missing".

---

### 3.7 The delivery's rate against the set price (⚠️ New in 08 v1.4.9; 08e story S-6; rules T2-1 – T2-10, T2-12; 08f R16)

**Words.** *Set price* = `effectiveMenuPrice` for the branch now. *Newest line* = an item's latest priced, not reversed receipt line in its current stock unit, in E5-11's order (`day_seq`, `order_seq`, `seq`, `line_no`). *Line before* = E6-2's.

| Row | Rule |
|---|---|
| **E6-1** Two costs stay two (T2-1) | Food cost keeps the owner's set price, the sheet keeps today's cost. This compares them and lets the owner answer. **Nothing changes a price without the owner's tap** (T2-5). |
| **E6-2** What the hub sends (T2-8, T2-12) | `OwnerDaySchemaV1` gains optional `deliveries: { unpriced_receipts: Count, items: [{ stock_item_id, stock_unit, newest: Line, before: Line \| null, before_same_supplier: boolean }] }`, `Line = { receipt_event_id, line_no, business_date, amount_minor, qty_stock_units, supplier: string \| null }`, `.strict()`. Per ingredient and packet of the snapshot that has a newest line, whichever day it is of. **`before`** = the latest earlier line of the **same supplier**; none → the latest earlier line of any other, with `before_same_supplier: false`; none → `null`. *Same supplier* = the typed names are equal after trimming, joining inner spaces and lower-casing; **a line without a name is never the same as another**, also not as another without one (R16: a changed supplier is not "dearer"); then the page shows both rates and "No supplier name". **The name is typed text, so it leaves the hub only by row O-1's exception and never with a phone number:** 7 or more digits (any script's, `\p{Nd}`) with nothing but non-letters between them are cut out first, what is left is trimmed and cut at 60 characters, and an empty rest is `null`. The comparison uses the whole typed name, on the hub. `unpriced_receipts` = E5-10's `missing` total. Sorted by `stock_item_id`, so the hash moves only with the figures. |
| **E6-3** In which document | Only in the document of the **newest session** (the latest `BusinessDayOpened`); any other carries no list. `schema_version` stays 1, and no old document is rebuilt for it. A list that cannot be read or built is left out and the day still goes (07 C-16's pattern). **Cost:** the list is kept in memory and read again only when a receipt, its amount, its reversal or the config snapshot has changed since; the every-minute build otherwise reuses it. The read goes back item by item from the newest line and stops at the first line of the same supplier, at most 200 lines per item (then the latest other line stands), in chunks of 25 items with a yield between them (07 P1). Offline nothing is lost, and receiving never waits for the cloud. Delay: about a minute while a day is open, up to 15 minutes with none open. |
| **E6-4** The read | `GET /v1/admin/delivery-prices?branch_id=` (owner JWT; the branch checked as every owner read): `{ can_edit_tenant, branch_id, as_of: number \| null, earlier_hub: boolean, alert_bp, unpriced_receipts, items: [{ stock_item_id, name, stock_unit, newest: LineWire, before: LineWire \| null, before_same_supplier, change_bp: number \| null, effect_minor: string \| null, set_price: { price_id, display_per, scope: 'branch' \| 'every_branch', valid_until_at \| null } \| null, gap_bp: number \| null, ask: 'price_differs' \| 'no_price' \| null, kept: boolean }], branch_rates: [{ stock_item_id, branch_id, branch_name, display_per, valid_until_at }] }`. `LineWire` = E6-2's `Line` with `amount_minor` and `qty_stock_units` as strings, as is `amount_minor` in E6-10's body. `as_of` = the branch's `open_as_of` when that document is the open day, else the document's own. `change_bp` and `effect_minor` are computed from the exact fractions and rounded half away from zero, as `gap_bp`. It reads the list of the branch's newest **visible** document (date, then `open_seq`); none, **or one without the `deliveries` key** (an older hub, a list that could not be built) → `as_of: null`, `items: []`: the page never says "all match" where nothing was compared. An **earlier hub's** document (07's `earlier_hub` rule, Q07-48) may be the newest visible one after a reset; the answer then carries `earlier_hub: true` and the page says "From an earlier hub" (07's own words). `branch_rates` is `[]` when `can_edit_tenant` is false. Skipped: an item that is archived, unknown, or whose `stock_unit` is not the line's. **6 statements** (rights, document, items, prices, setting with keeps, branches), whatever the number of items. |
| **E6-5** When it asks (T2-2, T2-4, T2-6) | `d` = the newest line's amount ÷ quantity, `p` = the set price per stock unit, both exact fractions. `alert_bp` 0 → never. `p` exists and `\|d − p\| × 10 000 > alert_bp × p` → `price_differs`, up or down; exactly at the limit → nothing. **Nothing is asked when the set price's `display_per` already equals the delivery's** (E6-7 sends that rounded price, so an Update always ends its question; tissues at 7.5 paisa are set as 8). No set price → `no_price`: never read as 0. `gap_bp` is rounded half away from zero for display only. |
| **E6-6** The setting (T2-3) | `receipt_price_alert_bp` on `branch_engine_settings`, integer 0 … 5 000, default 500 (5 %), 0 = off, edited with the branch's inventory settings (01b §6.10's wire, audited as they are). **Cloud only: not in the snapshot, no hub default.** The settings write raises `config_version` as it does for every key; the hub then reads a snapshot with the same content, which is harmless. Whoever may change the branch's other settings may change this one, also to 0 (intended; audited as they are). |
| **E6-7** Update (T2-7) | The existing `POST …/stock-items/:id/prices`, nothing new in it: **"This branch"** sends `kind: 'market_rate'`, the branch, `valid_for_hours: 720` **written out** (the default is 24); **"Every branch"** sends `kind: 'manual'`. The price is the one the owner sees: `display_per` of the newest line, per kg, l or piece, rounded to a paisa. An **exact** rate below one paisa per kg, l or piece is not rounded up to one: no Update, "Set the price on the item's page". ⚠️ Lead, QA P6-04: the history is append-only. The same Update sent from two open tabs is two taps with two keys, so it writes two equal rows; the price **in force** is one and right. A double tap or a "Try again" in one dialog writes one row. |
| **E6-8** A price that does not reach a branch (T2-7) | A branch with a market rate that is still valid does not see a new every-branch price. `branch_rates` names them. **The branch being looked at** is never left behind: if it has such a rate, "Every branch" writes its new rate too (720 hours), without a tick, and the dialog says so: "Gulberg gets it too, until 27 Jan." **Other** branches are listed before the tap, each **not ticked**, because their rate was set for a reason: "**Lahore keeps its own rate, Rs 800/kg, until 24 Jan. Change it too?**"; a ticked one gets a market rate of the same price, 720 hours, by the same route. Each is its own request with its own idempotency key; the every-branch price goes first. One that fails is named and can be tried again; what was saved stays saved. The item's own price page (08a §8.4) names the same branches when "every branch" is picked; its read (`GET …/stock-items/:id/inventory`) gains the same `branch_rates` for its one item, `[]` without the tenant right. Rates may overlap: a branch is named once, with the rate in force now and the **latest** end among its valid ones, because it stays deaf until then. ⚠️ Lead, QA P6-09: only `branch_rates` follows the tenant right. `prices` and `menu_cost` of that read are 08a's and stay as they are; a branch-scoped owner is deferred by 08a §12.4, and what such an owner may see is decided there. |
| **E6-9** When a rate ends (T2-7, S-6) | A set price with `valid_until_at` shows "ends on 24 Jan". When it ends the set price is the older one again, the comparison is made against that, and the question comes back by itself. |
| **E6-10** Keep (T2-8) | `PUT /v1/admin/delivery-prices/keep` `{ branch_id, stock_item_id, receipt_event_id, line_no, amount_minor, price_id \| null }`, tenant-wide owner (`403` else), audited (`delivery_price_keep` / `update`). Stored in `delivery_price_keeps`, one row per branch and item, the last one wins; no idempotency key: the same PUT twice is the same row. Read as *kept* only while the newest line has that `receipt_event_id`, `line_no` and amount **and** the set price is still that `price_id` (`null` = still none) **and** no price row of the item for this branch — or for every branch, when the kept price was an every-branch one or none — was recorded at or after the Keep (F-34: a rate that came and ended since then asks again, although the old price is back). So a new delivery, a corrected or late amount, a new price or a rate that ended all ask again. An unknown item is `404 STOCK_ITEM_NOT_FOUND`, a branch of another tenant the branch check's own error; a `price_id` that is not the item's `404` the same way. The cloud does not check the sent line against the document: a Keep that matches nothing hides nothing. |
| **E6-11** A question goes away by itself (T2-9) | No question is stored. Price set some other way, receipt reversed, a newer delivery that agrees: gone at the next read. |
| **E6-12** Dearer and cheaper (T2-12, R16) | `change_bp` = newest against `before`, `effect_minor` = (newest rate − rate before) × newest quantity, both **only when `before_same_supplier`**; equal rates, or an effect that rounds to no paisa → the item is not listed as changed. Another supplier: both rates are shown with both names, **without "dearer", percent or effect** (owner, 2026-12-28). The list holds lines of the last 30 business dates before the document's date (as built: outside it, or with equal rates, the read answers `before: null`, so the page lists what it is given), biggest `\|effect_minor\|` first, then by name; those without an effect after them. E6-5's questions have no such limit of days. |
| **E6-13** Who may answer (T2-10) | Whoever may set prices today: a tenant-wide owner (`can_edit_tenant`). A branch-limited owner sees every difference of their branches, without buttons. |
| **E6-14** Nothing else moves | Closed sheets, `OrderCosted` rows and today's cost never change by an Update; food cost uses the new price from the hub's next snapshot on, for sales after it. |

**Accepted** (T2): a supplier typed two ways ("Ali", "Ali Traders") counts as two until Phase 7's supplier list; after a reset the earlier hub's list may stand, marked, until the new hub has pushed a day of that date or later; several branches are looked at one at a time.

---

## §4. Contracts

### 4.1 Consumes

| From | What |
|---|---|
| 08a v1.0.1 | `resolveUnit`, `normaliseUnitName`, `toStockUnits`, `effectiveMenuPrice`, `pricePerStockUnit` (`@pos/domain/inventory`) |
| 08b (row R-b) | snapshot `inventory` key (items with 08d's two fields, current item units, price candidates, yields, published recipes); **`buildCostInputs`** (element-wise parse; `CostInputs.dropped`; ⚠️ v0.4 N-3: 08d never parses the whole key); **`explodeStockItem(inputs, preparedStockItemId: string, qty: bigint) → { usage: Map<string /* stock_item_id */, { num: bigint, den: bigint }>, status: 'costed' \| 'partial' }`** (depth ≤ 3, never throws). ⚠️ v0.3 M-7: no other 08b function |
| 08c (row R-c) | `theoreticalUsage(db, { business_day_id, count_seq_by_item: Map<string, number> }) → { items: Map<stock_item_id, { sold, comp, void_waste, staff_meal, sold_after_count /* each { num: bigint, den: bigint } in stock units */, status: 'costed' \| 'partial' }>, coverage_bp: number, revenue_minor: string }` |
| 00 | pipeline (static permission), `ctx.directory.resolve(staffId, permission)` (S19) |
| 01a | open / closed business days (`BusinessDayOpened` event ids and `seq`, `BusinessDayClosed`), `branchConfig()`, `engine_settings` defaults pattern |
| 04 | `ItemVoided.disposition` — through 08c only |

### 4.2 Exposes

| Export | Shape | Used by |
|---|---|---|
| Events (`@pos/events`, stream `inventory`) | `GoodsReceived` v1, `StockTransferReceived` v1, `WasteRecorded` v1, `CountRecorded` v1, `InventoryEntryReversed` v1, `DailySheetClosed` v1 (§5.3), one fixture each (`packages/events/fixtures/<EventType>.v1.json`, D46) | 06, 07, POST receiving |
| `stepItemCost`, `foldItemCost`, `divRound` (`packages/domain/src/inventory/mwa.ts`, pure) | §5.2 fold state | 08d projections and commands |
| `todaysCost(db, inputs, stockItemId) → { unit_cost_micro: bigint, source: 'mwa' \| 'menu' } \| null` | `apps/hub/src/inventory/cost.ts` | 08c (its own choice), 08d screen |
| `TodaysCostWire { unit_cost_micro: string, source: 'mwa' \| 'menu', display_per: { unit: 'kg' \| 'l' \| 'piece', minor: string } }` | `packages/events/src/inventory/wire.ts` | client |
| Projections `inventory_moves`, `inventory_count_history`, `inventory_counts`, `inventory_day_sets`, `inventory_item_cost`, `daily_sheets` | §5.2 | 08d queries, 07 |

### 4.3 Requirements on other parts of module 08

| Row | To | Requirement |
|---|---|---|
| R-b | 08b | (1) Exposes `explodeStockItem` exactly as §4.1. (2) ⚠️ v0.4 N-3: `buildCostInputs` accepts the snapshot key with 08d's two optional item fields present (unknown fields ignored); 08b's words: "`InventorySnapshotSchema` is exported for tests" (⚠️ v1.0 nit-b) (3) 08b's §4.3 row "08d" reads: "08c owns `theoreticalUsage` (full explosion, no `stopAt`); 08d counts the prepared items the owner ticks as themselves and converts them with `explodeStockItem`; 08d adds two optional fields to `inventory.items[]`". **08d cannot be approved until 08b's approved text carries this row** (⚠️ v0.4 N-4: 08b v0.4 §4.3 carries it verbatim, and its 08c row carries R-c's signature verbatim) |
| R-c | 08c | Exposes `theoreticalUsage(db, { business_day_id, count_seq_by_item })` exactly as §4.1, with the S12 rules (sold, comp; `wastage` → `void_waste`; `staff_meal` → `staff_meal`; `moved` excluded; `other` as `wastage`; voids without disposition excluded; attribution by placing `business_day_id`; carried-over orders stay with their placing day; per-item `status`; `sold_after_count` by line `seq`; `coverage_bp` and `revenue_minor` by revenue in the same call) and a fixed statement count per call |

### 4.4 Story → part

08d-1: S2–S11, S14 (moves and counts), S15–S19, screen, day view. 08d-2 (after 08c): S12, S13, S14 (close), S20, report.

### 4.5 Changes to other specs (R26)

**Applied with module 08 v1.2 (owner 2026-11-24):** Foundation **v1.17** (F-1 – F-3), 01b **v1.11** (B-1, B-2), 01c **v1.4** (C-1), 01a **v2.10** (A-1), 05a **v1.0.6** (D-1), Parts A and B of this file (P-1, R-b), README (R-1), each with a changelog and "⚠️ Changed by 08d v1.0 (row X)" markers. ⚠️ v0.3 M-9: bases are main's — Foundation v1.16, 00 v1.12.4, 01d v1.3.6, 05a v1.0.5, 08a v1.0.1.

| Row | Target, section | Change | Why |
|---|---|---|---|
| F-1 | **Foundation v1.16 → v1.17** §4.1 envelope + `packages/events/src/envelope.ts` (⚠️ v0.4 n-7) | `stream_type` gains **`'inventory'`** (stream ids `grn:`, `xfer:`, `waste:`, `sheet:<business_day_id>`); Zod enum only, no DB CHECK; not replayed by the engine (F §5.8's replay lists unchanged) | S1, C3 |
| F-2 | Foundation v1.17 §3.1 D50 | Note: "one stock projection" is the engine's **pre-cooked** stock; purchased inventory (`ingredient`, `packet`) is a separate hub projection on the `inventory` stream the engine never reads | S1, 08a I9 |
| F-3 | Foundation §6.2 status map | 08d §9 codes appended (no bump on its own, R34) | §9 |
| B-1 | **⚠️ Changed by 08 v1.4.5 (S1b-1, S1b-2, S1b-4): no control and no auto-tick in the roles editor; the label is "Undo stock entries".** **01b** §3.3, §4.2 catalogue, `packages/domain/src/permissions.ts` ⚠️ v0.4 n-1: the roles editor shows `reverse-inventory-entry` as "Undo own entries" directly under the three recording keys in `menu_stock` and ticks it together with the first of them (the owner may untick it); ⚠️ v1.0 n-c: the `0020` backfill grants it to Owner + Manager by `default_key` only (no role holds the recording keys before 0020; custom roles get it from the editor) | `receive-stock`, `record-waste`, `count-inventory`, `close-daily-sheet`, **`reverse-inventory-entry`**: group `menu_stock`, scope `branch`; all five in `ALLOWED_ONLY_PERMISSIONS` (roles API `422` on `requires_approval`); defaults Owner + Manager in the seed (Manager = all but `MANAGER_EXCLUDED`, so the seed grants them already) **and** the cloud backfill migration (§5.1) by `default_key`; client labels `perm.*` | S15 |
| B-2 | 01b §6.10, `packages/events/src/admin/staff.ts` `BranchEngineSettings` / `BRANCH_ENGINE_SETTING_KEYS` | The owner settings wire takes `inventory_variance_pct_bp`, `inventory_variance_value_minor` (as 01b v1.10.2 did for `max_delay_default_ms`) | S16 |
| C-1 | **01c** §3.1 V3, §3.3, §5.4, §6.7, §6.8, §8 | `stock_items` gains `must_weigh_on_receipt` (CHECK `NOT must_weigh_on_receipt OR stock_unit = 'g'`) and `track_piece_count` (CHECK `NOT track_piece_count OR (stock_unit IN ('g','ml') AND kind <> 'packet')`); both in the version input and the owner form; they are `inventory.items[]` fields, so they bump by 08b's rule. ⚠️ v0.3 M-5: the owner form **shows** `is_a_item` on `prepared` items, labelled "Count daily" (S2) | S4, S17, S2 |
| A-1 | **01a** `branch_engine_settings`, snapshot `engine_settings` | Two optional keys with hub defaults 300 / 50 000; cloud columns; owner settings page. ⚠️ v0.3 M-6: the migration ends with the release bump (0017 pattern, MD-3) | S16, S17 |
| C-2 | **01c v1.5 → next at approval** (08d v1.0.1, Dp-20) | The cloud refuses a `stock_unit` change while `is_a_item = true` (`422 CONFIG_REFERENCE_INVALID { reason: 'a_item_unit' }`, +0 statements) | m-13 |
| D-1 | **⚠️ Changed by 08 v1.4.5 (S1b-1, S1b-2, S1b-4): the screen gives the five; `close-daily-sheet` is no longer listed-only.** **05a v1.0.5** §3.3, §3.6, `packages/domain/src/{screens,permissions}.ts` | `SCREEN_KEYS` gains **`inventory`**, offered on every staff device type (`screensOffered` offers every key; **no existing profile gets it automatically — the manager adds it in Devices**), shown to a person holding any S15 permission (05a §3.6's "hidden when the person holds none" line); works in the 05b staff tablet (same `/staff/` page); `close-daily-sheet` added to `LISTED_ONLY_PERMISSIONS` | S15, S18 |
| P-1 | **08a** (module 08 file) I12, §12.3 OQ-2 | I12's owner-app help line becomes "Today's cost from deliveries is on the hub's Inventory screen"; OQ-2: the owner keeps entering market rates in the owner app (the hub screen records receipts, not market rates) | S18 |
| R-b | 08b (module 08 file) | §4.3 above | S2, S10, S17 |
| R-1 | README | Module map row 08d (status, depends on 08b, 08c for 08d-2) | — |
| — | 00 | ⚠️ v0.3 M-1: **no change**: `ReverseInventoryEntry` has a static permission; the own-entry rule is a handler narrowing through `ctx.directory` | S19 |
| — | 03a / `@pos/engine` | **No change**: the `inventory` stream is in no reducer list; pre-cooked stock untouched | S1, S10 |
| — | 04, 05 | **No change** (04 read through 08c) | S12 |
| A-2 | ⚠️ New in 08 v1.4.7. **01a** `branch_engine_settings`, snapshot `engine_settings`; **01b** §6.10 the settings wire | One optional key `inventory_count_at_close` (`off` \| `warn`, hub default `warn`), one cloud column with a CHECK, the release bump at the end of the migration (A-1's pattern) | E4-1 |
| O-1 | ⚠️ New in 08 v1.4.9. **07** §5.3 `OwnerDaySchemaV1`, `foldOwnerDay`, the worker's build | One optional top-level key `deliveries` (E6-2, E6-3), as FB-O1 under the pre-release clause: the cloud first. **OQ-6, R8 and §7.5 gain one named exception (**owner, 2026-12-28: "Show it, without a phone number"**): the supplier's typed name on a delivery, without phone numbers (E6-2).** The privacy test (T24a) gains `inventory_receipts.supplier` as a forbidden column and `$.supplier_name_freetext` as a forbidden path; the one file allowed to read it, `apps/hub/src/owner-view/deliveries.ts`, lies in the scanned folder and is named in the test. | E6-2 |
| A-3 | ⚠️ New in 08 v1.4.9. **01a** `branch_engine_settings`; **01b** §6.10 the settings wire | One column `receipt_price_alert_bp INT NOT NULL DEFAULT 500 CHECK (BETWEEN 0 AND 5000)`, cloud only; `config_audit`'s entity CHECK and `AuditEntity` gain `delivery_price_keep`; new table `delivery_price_keeps` (tenant_id, branch_id, stock_item_id, receipt_event_id, line_no, amount_minor, price_id NULL, recorded_by, created_at; PK the first three; foreign keys to branches, stock_items, owner_users) | E6-6, E6-10 |
| G-1 | ⚠️ New in 08 v1.4.7. **05** §6.26 X report and business day; the day-close checklist, done screen and Manager tools home | Two optional fields (R29) and the client rows of §8.6; no guard | E4-3 – E4-10 |
| — | `CloseBusinessDay` | **No new guard** (S14) | fallback |

---

## §5. Data model and migrations

### 5.1 Cloud — `NNNN_inventory_receiving.sql` (⚠️ Changed by 08d v1.0.1 (Dp-1): the next free number at PR time; was `0020`)

```sql
-- 08d §5.1 (01c row C-1, 01a row A-1, 01b row B-1). Expand only.
ALTER TABLE stock_items
  ADD COLUMN must_weigh_on_receipt BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN track_piece_count BOOLEAN NOT NULL DEFAULT false,
  ADD CONSTRAINT stock_items_weigh_unit CHECK (NOT must_weigh_on_receipt OR stock_unit = 'g'),
  ADD CONSTRAINT stock_items_piece_count CHECK (NOT track_piece_count OR (stock_unit IN ('g','ml') AND kind <> 'packet'));
ALTER TABLE branch_engine_settings                               -- audit entity 'branch_settings' (0012 pattern)
  ADD COLUMN inventory_variance_pct_bp INT NOT NULL DEFAULT 300 CHECK (inventory_variance_pct_bp BETWEEN 1 AND 10000),
  ADD COLUMN inventory_variance_value_minor BIGINT NOT NULL DEFAULT 50000
    CHECK (inventory_variance_value_minor BETWEEN 0 AND 100000000);
-- ⚠️ v0.3 m-17: 01b row B-1 backfill, 0015 pattern (by default_key, active roles, ON CONFLICT DO NOTHING,
-- directory_version + 1 once per tenant that changed; a second run changes nothing).
WITH defaults (default_key, permission, grant_type, scope) AS (
  VALUES
    ('owner',   'receive-stock',           'allowed', 'branch'),
    ('owner',   'record-waste',            'allowed', 'branch'),
    ('owner',   'count-inventory',         'allowed', 'branch'),
    ('owner',   'close-daily-sheet',       'allowed', 'branch'),
    ('owner',   'reverse-inventory-entry', 'allowed', 'branch'),
    ('manager', 'receive-stock',           'allowed', 'branch'),
    ('manager', 'record-waste',            'allowed', 'branch'),
    ('manager', 'count-inventory',         'allowed', 'branch'),
    ('manager', 'close-daily-sheet',       'allowed', 'branch'),
    ('manager', 'reverse-inventory-entry', 'allowed', 'branch')
), wanted AS (
  SELECT r.tenant_id, r.role_id, d.permission, d.grant_type, d.scope
    FROM defaults d JOIN roles r ON r.default_key = d.default_key AND r.archived_at IS NULL
  -- ⚠️ v1.0 n-c: no second arm. The three recording keys are new in this release, so no role holds them
  -- before 0020, and a WITH's sub-statements share one snapshot (an arm cannot see `granted`'s rows).
  -- Custom roles get "Undo own entries" from the roles editor, ticked with the first recording key (S15).
), granted AS (
  -- ⚠️ v0.4 n-5: table and conflict target as 0015_billing_defaults_backfill.sql; approver_role_id NULL for 'allowed' (0001 CHECK)
  INSERT INTO role_permissions (tenant_id, role_id, permission, grant_type, approver_role_id, scope)
  SELECT tenant_id, role_id, permission, grant_type, NULL, scope FROM wanted
  ON CONFLICT (tenant_id, role_id, permission) DO NOTHING
  RETURNING tenant_id
)
UPDATE tenants SET directory_version = directory_version + 1
WHERE tenant_id IN (SELECT DISTINCT tenant_id FROM granted);
-- ⚠️ v0.3 M-6: release delivery (0017 pattern, MD-3 / AD-9): the builder now emits two item fields and two
-- engine_settings keys, so every branch's body changes; bump once so hubs fetch it.
UPDATE branches SET config_version = config_version + 1;
```
The build task re-reads `0015_billing_defaults_backfill.sql` (⚠️ v0.4 n-5: `role_permissions`, conflict target, `RETURNING` shape — as written above; ⚠️ v1.0 n-c: one `wanted` arm only — Owner + Manager by `default_key`) and the live `branch_engine_settings` first (01b D-5) and copies them exactly.

### 5.2 Hub — `NNNN_inventory.sql` (⚠️ Changed by 08d v1.0.1 (Dp-1): the next free number at PR time; was `0028`)

**⚠️ Changed by 08 v1.4.2 (G-7, AD-15, AD-20, AD-23):** built as **`0043_inventory.sql`**. Every row carries `stock_unit` (cost row also `unit_from_seq`); the fold uses only the steps from the item's last unit change on; reads compare with the item's current unit (`stateForUnit`). The fold reads no item kind (G-6, AD-14).

```sql
CREATE TABLE inventory_moves (                    -- one row per receipt / transfer / waste line
  event_id TEXT NOT NULL, line_no INTEGER NOT NULL,
  business_day_id TEXT NOT NULL, day_seq INTEGER NOT NULL,
  stock_item_id TEXT NOT NULL,                    -- the A-item (raw) or the cooked item (waste_cooked)
  move TEXT NOT NULL CHECK (move IN ('received','transfer_in','waste_raw','waste_cooked')),
  qty_stock_units INTEGER NOT NULL, piece_count INTEGER,
  price_total_minor INTEGER, unit_cost_micro TEXT, unit_cost_source TEXT,
  actor_id TEXT NOT NULL,                         -- S19 own-entry rule
  reversed INTEGER NOT NULL DEFAULT 0,
  seq INTEGER NOT NULL,
  order_seq INTEGER NOT NULL,                     -- ⚠️ v0.4 N-1: own seq, or the reversed event's order_seq for a replacement
  PRIMARY KEY (event_id, line_no));
CREATE INDEX inventory_moves_day ON inventory_moves (business_day_id, stock_item_id);  -- day view, close
CREATE INDEX inventory_moves_item_order ON inventory_moves (stock_item_id, order_seq, seq);  -- ⚠️ v0.4 N-1: recompute in fold order

CREATE TABLE inventory_count_history (            -- ⚠️ v0.3 M-4: every CountRecorded line, for the fold
  event_id TEXT PRIMARY KEY, business_day_id TEXT NOT NULL, day_seq INTEGER NOT NULL,
  stock_item_id TEXT NOT NULL, qty_stock_units INTEGER, seq INTEGER NOT NULL);
CREATE INDEX inventory_count_history_item_seq ON inventory_count_history (stock_item_id, seq);   -- a count's order_seq = its seq

CREATE TABLE inventory_counts (                   -- latest count per (day, item) (S9)
  business_day_id TEXT NOT NULL, day_seq INTEGER NOT NULL, stock_item_id TEXT NOT NULL,
  qty_stock_units INTEGER,                        -- NULL = not counted
  is_estimated INTEGER NOT NULL, counted_by TEXT NOT NULL, counted_at INTEGER NOT NULL,
  event_id TEXT NOT NULL, seq INTEGER NOT NULL,
  PRIMARY KEY (business_day_id, stock_item_id));

CREATE TABLE inventory_day_sets (                 -- ⚠️ v0.3 M-5 / v0.4 N-2: derived from the day's first CountRecorded.required_set only
  business_day_id TEXT PRIMARY KEY, a_item_ids TEXT NOT NULL, cooked_item_ids TEXT NOT NULL,  -- JSON arrays
  frozen_seq INTEGER NOT NULL);

CREATE TABLE inventory_item_cost (                -- S6 / S7 / S19
  stock_item_id TEXT PRIMARY KEY,
  fold_state TEXT NOT NULL,                       -- JSON of stepItemCost's state (below)
  avg_micro TEXT,                                 -- = fold_state.avg_micro; NULL = no priced receipt (or a packet)
  on_hand_stock_units INTEGER NOT NULL,           -- = derived from fold_state (⚠️ v0.3 m-4)
  max_seen INTEGER,                               -- S19 guard
  updated_seq INTEGER NOT NULL);

CREATE TABLE daily_sheets (                       -- current DailySheetClosed per business day (S14, S20)
  business_day_id TEXT PRIMARY KEY, day_seq INTEGER NOT NULL, business_date TEXT NOT NULL,
  event_id TEXT NOT NULL, supersedes TEXT,
  flag_summary TEXT NOT NULL,                     -- ⚠️ v0.3 m-11: JSON { over, under, unreliable, ok } (counts)
  out_of_date INTEGER NOT NULL DEFAULT 0,         -- ⚠️ v0.3 M-3 / S20
  closed_by TEXT NOT NULL, closed_at INTEGER NOT NULL,
  payload_json TEXT NOT NULL, seq INTEGER NOT NULL);
CREATE INDEX daily_sheets_day ON daily_sheets (day_seq);                 -- order rule, previous sheet
CREATE INDEX daily_sheets_date ON daily_sheets (business_date);          -- ⚠️ v0.3 m-12: list by label
```

**⚠️ Changed by 08 v1.4.6:** `NNNN_inventory_reach.sql` (next free number), then the projection is refolded at boot (0029 pattern):
```sql
ALTER TABLE inventory_moves ADD COLUMN business_date TEXT;            -- the day's label (E3-12)
ALTER TABLE inventory_count_history ADD COLUMN is_estimated INTEGER;  -- the close reads this table (E3-6, E3-7)
ALTER TABLE inventory_count_history ADD COLUMN reach_json TEXT;       -- E3-3: NULL = not known; 'null' = count-only
CREATE INDEX inventory_count_history_day ON inventory_count_history (business_day_id, seq);
CREATE TABLE inventory_opened_days (                                  -- E3-14 b: the days that opened, folded from BusinessDayOpened
  business_day_id TEXT PRIMARY KEY, business_date TEXT NOT NULL, opened_seq INTEGER NOT NULL) STRICT;
ALTER TABLE inventory_day_sets ADD COLUMN cooked_reach_json TEXT;     -- E3-3; NULL = not known
DELETE FROM projection_checkpoints WHERE projection = 'inventory';
```

**Fold state** (⚠️ v0.3 M-4, `packages/domain/src/inventory/mwa.ts`): `{ avg_micro: string | null, anchor: { day_seq, order_seq, qty } | null, pending: [{ day_seq, order_seq, qty_signed }] /* moves not before the anchor */, max_seen: number | null }`; `on_hand = (anchor?.qty ?? 0) + Σ pending where (day_seq > anchor.day_seq) or (day_seq = anchor.day_seq and order_seq > anchor.order_seq)` (⚠️ v0.4 N-1). ⚠️ v0.4 n-6: the step input is **`ItemStep = { kind: 'move' | 'raw_count' | 'cooked_count' | 'cooked_waste', order_seq, seq, day_seq, qty_signed | qty, price_total_minor? }`** — one line of one item, built from `inventory_moves` / `inventory_count_history` rows (live: from the event's lines); steps are applied in `(order_seq, seq)` order. `stepItemCost(state, step)`: a move adds to `pending` (and, if priced, updates `avg_micro` with S6 using the current `on_hand`); a non-null raw count with `day_seq ≥ anchor.day_seq` re-anchors and prunes `pending` older than the new anchor; a cooked count / cooked waste only updates the cooked item's own `max_seen`; a reversed event is skipped by the caller. `pending` holds only moves since the last count (days between counts).

**Projection group** (one group, registered, applied and rebuilt together; one `reset`, one catch-up). Apply order per event: moves / count history / counts / day set → item cost → sheets. ⚠️ v0.3 m-1: `day_seq` = `events.seq WHERE event_id = payload.business_day_id` (event store PK read, immutable; 1 per event). µ-minor values and every `_minor` derived from them are stored as decimal strings (`TEXT`); quantities stay `INTEGER` (≤ 10⁹).

**⚠️ New in 08 v1.4.8 — `NNNN_inventory_bills.sql`** (additive; the `inventory` checkpoint is deleted, so the projection folds again at the first start, as `0051`): table `inventory_receipts (event_id TEXT PRIMARY KEY, business_day_id, business_date, day_seq, seq, actor_id, recorded_at, supplier, already_counted, bill_total_minor, rounded, price_event_id, priced_by, priced_at, reversed)` STRICT, index `(day_seq, seq)`; `inventory_item_cost.unpriced_qty INTEGER NOT NULL DEFAULT 0`. A receipt's apply gains 1 statement (its row), a reversal 1 (the row's mark). `ReceiptPriced`: 1 day read + 1 per priced line + 1 (the row) + 1 history read + 3 per item.

### 5.3 Events (`packages/events/src/events/inventory/*.v1.ts`, stream `inventory`)

**⚠️ Changed by 08 v1.4.2 (G-7, AD-15):** `stock_unit` (the item's unit at record time) is **required** on every line below: `GoodsReceived` / `StockTransferReceived` lines, `WasteRecorded`, `CountRecorded` entries, `DailySheetClosed` items. **⚠️ Changed by 08 v1.4.2 (AD-8):** `chain_broken` is not in `DailySheetClosed.unreliable_reasons` (Dp-5). Ranges as AD-22; checks of AD-18 not applied.

Every payload carries `business_day_id` and `business_date` (S1). µ-minor values and `_minor` values are decimal strings (`z.string().regex(/^-?\d+$/)`); quantities are `number` (≤ 10⁹).

```jsonc
// ⚠️ Changed by 08 v1.4.6 (E3-3, E3-6, E3-8, E3-9, E3-11): additive optional fields only (v1 kept):
//   CountRecorded: reach?, required_set.cooked_reach?
//   DailySheetClosed: cooked_reach?, uncalculated?; items[]: used_after_count_qty?, used_after_open?, high?, opening_doubt?, baseline_cause?, late_count?, opening_used_after_qty?, opening_open?
GoodsReceived v1 {            // stream_id "grn:<grn_id>"
  grn_id, business_day_id, business_date, mode: "quick_receive",
  supplier_name_freetext?,    // ≤ 60
  replaces_event_id?,         // ⚠️ v0.3 M-2: set when written as a reversal's replacement
  lines: [{ line_no, stock_item_id, unit_name, qty_num, qty_den, conv_num, conv_den,
            qty_stock_units, piece_count?, price_total_minor?, confirm_large? }]
}
StockTransferReceived v1 {    // "xfer:<transfer_id>"; packets only (S8)
  transfer_id, business_day_id, business_date, from_label, replaces_event_id?,
  lines: [{ line_no, stock_item_id, unit_name, qty_num, qty_den, conv_num, conv_den,
            qty_stock_units, unit_cost_micro: string | null, unit_cost_source: "menu" | null, confirm_large? }]
}
WasteRecorded v1 {            // "waste:<waste_id>"
  waste_id, business_day_id, business_date, stage: "raw" | "cooked", replaces_event_id?,
  stock_item_id,              // A-item (raw) or tracked cooked item (cooked)
  unit_name, qty_num, qty_den, conv_num, conv_den, qty_stock_units,
  reason: "spoiled" | "expired" | "dropped" | "burnt" | "quality_reject" | "other", note?,
  unit_cost_micro: string | null, unit_cost_source: "mwa" | "menu" | null,   // raw only (S11)
  confirm_large?
}
CountRecorded v1 {            // "sheet:<business_day_id>"
  business_day_id, business_date, stock_item_id, kind: "closing",
  entered: { unit_name, qty_num, qty_den, conv_num, conv_den } | null,
  qty_stock_units: number | null,             // null = not counted
  is_estimated, confirm_large?,
  required_set?: { a_item_ids: [..], cooked_item_ids: [..] }   // ⚠️ v0.4 N-2: only on the day's first CountRecorded
}
InventoryEntryReversed v1 {   // the reversed event's stream
  reversed_event_id, reversed_event_type: "GoodsReceived" | "StockTransferReceived" | "WasteRecorded",
  business_day_id, business_date, note,
  // ⚠️ Changed by 08d v1.0.1 (Dp-2): replacement_event_id removed (ids are minted at append); the replacement's replaces_event_id is the link
}
DailySheetClosed v1 {         // "sheet:<business_day_id>"
  business_day_id, business_date, period_business_day_ids: [..],   // ≤ 7 (m-10); ⚠️ Changed by 08d v1.0.1 (Dp-5): always one id
  supersedes?, note?, confirm_moves_after_count?,
  required: { a_item_ids: [..], cooked_item_ids: [..] },            // ⚠️ v0.3 M-5: the day's frozen set (a correction: the superseded sheet's, v0.4 n-4)
  excluded?: [{ stock_item_id, reason: "no_longer_tracked" }],     // ⚠️ v0.4 n-3
  settings: { pct_bp, value_minor }, coverage_bp,
  items: [{ stock_item_id, opening, received, transfer_in, user_waste, closing, closing_raw, closing_cooked_equiv,
            actual_usage, sold, comp, void_waste, staff_meal, theoretical_usage, sold_after_count_qty,
            variance_qty, variance_bp, variance_value_minor, unit_cost_micro, unit_cost_source,
            cost_from: "close" | "superseded",                       // ⚠️ v0.3 O-10 (S20); v0.4 n-4: "now" removed
            variance_flag: "ok" | "over" | "under" | null, flag: "ok" | "over" | "under" | "unreliable",
            unreliable_reasons: ("baseline" | "chain_broken" | "coverage" | "estimated" | "no_cost" | "cooked_excluded" /* ⚠️ v1.0 n-e */
            // ⚠️ Changed by 08 v1.4.2 (AD-8): "chain_broken" dropped as built (Dp-5)
                                 | "cooked_partial" | "usage_partial" | "moves_after_count"
                                 | "sales_after_count")[] }]
}
```
`opening`, `actual_usage`, `variance_*`, `unit_cost_*` may be null (S13). `actor_id` = the session's staff.

---

## §6. Commands and queries

Moves (`ReceiveGoods`, `ReceiveTransfer`, `RecordWaste`) and `RecordCount`: ⚠️ v0.3 m-19 `sessionKind: 'device'` (the Inventory screen). `ReverseInventoryEntry`, `CloseDailySheet`: `'both'` (screen and hub admin). All: `command_id` idempotency; queueable **no** (counts depend on the moment; the screen keeps typed, unsent values in `localStorage` per (branch, `business_day_id`, staff) as 01a S55 does for stock counts). **No WS message**; the screen refetches `inventory-day` after each own command and on focus. Shared failures not repeated: `400 VALIDATION_FAILED`, `401`, `403 PERMISSION_DENIED`, `403 DEVICE_ACCESS_DENIED` (05a), `409 INVENTORY_NOT_CONFIGURED`, `404 STOCK_ITEM_NOT_FOUND`, `422 INVENTORY_ITEM_NOT_TRACKED`. Statement counts are the writer transaction's statements after the pipeline's own (idempotency row, result row); every projection apply adds its own (1 `day_seq` read + its upserts), counted below.

### Batch 1 — receiving and waste (08d-1)

#### 6.1 `ReceiveGoods` (permission `receive-stock`)

| | |
|---|---|
| Payload | ⚠️ Changed by 08 v1.4.5 (S1b-5): + `expected_open_day_id?`. `{ supplier_name_freetext?, lines: [{ stock_item_id, unit_name, qty_num, qty_den?: 1, piece_count?, price_total_minor?, confirm_large? }] (1–20, one per item) }` |
| Script | §3.2: S2 per line → open day (id + `day_seq`, 1 read) → S3 resolve → S4 → **1 read** of the lines' `inventory_item_cost` rows (`IN`; fold state holds `on_hand`, `max_seen`; ⚠️ v0.3 m-4: no second read) → S19 guard → append `GoodsReceived` → apply: 1 `day_seq` read, per line 1 move insert + 1 cost upsert (`stepItemCost`) |
| Result | `{ grn_id, lines: [{ stock_item_id, qty_stock_units, todays_cost: TodaysCostWire \| null }] }` |
| Statements | 2 + 1 event + 1 + 2 × lines |

| Edge | Answer |
|---|---|
| Paye 18.5 kg (185/10), 92 pieces, Rs 33,300 | `qty_stock_units` 18 500; first receipt `avg` = divRound(3 330 000 × 10⁶, 18 500) = 180 000 000 µ-minor/g (Rs 1.80/g) |
| Paye in `piece` | `422 weigh_required` |
| Paye without `piece_count` | `400` |
| Beef 12 kg, no price | `on_hand` + 12 000; `avg` unchanged |
| Beef 18 500 kg (`max_seen` 20 kg) without `confirm_large` | `422 INVENTORY_LARGE_QUANTITY { max_seen: 20000 }` |
| Unticked ingredient or packet (⚠️ Changed by 08 v1.4.6 E3-2) | stored; `todays_cost` = its menu cost or null; no sheet row |
| A prepared item | `422 INVENTORY_ITEM_NOT_TRACKED { reason: 'not_a_item' }` |
| No open day | `409 BUSINESS_DAY_NOT_OPEN` ("Start the day first") |
| Retransmit | stored result, no second event |

#### 6.2 `ReceiveTransfer` (`receive-stock`)

**⚠️ Changed by 08 v1.4.5 (S1b-5): + `expected_open_day_id?`.**

Payload `{ from_label, lines: [{ stock_item_id, unit_name, qty_num, qty_den?, confirm_large? }] }`. Script as 6.1 with S8 (packets only; menu cost from snapshot inputs, frozen with source `'menu'`; no MWA update). Result `{ transfer_id, lines }`. Statements as 6.1. Edges: TP-1 2 400 g, menu cost Rs 3.00/g → `unit_cost_micro` "300000000", source `menu`; a packet with no price → stored, cost null; beef → `422 INVENTORY_ITEM_NOT_TRACKED { reason: 'not_packet' }`.

#### 6.3 `RecordWaste` (`record-waste`)

**⚠️ Changed by 08 v1.4.5 (S1b-5): + `expected_open_day_id?`, never together with `business_day_id` (`400`).**

**⚠️ Changed by 08d v1.0.1 (Dp-4): a cooked waste takes an optional `business_day_id` with the count's day rule (open day, or a closed day without a sheet by a `close-daily-sheet` holder); raw waste keeps the open-day rule.**

Payload `{ stage, stock_item_id, unit_name, qty_num, qty_den?, reason, note?, confirm_large?, business_day_id? }` (⚠️ Changed by 08d v1.0.1, Dp-4: `business_day_id` only with `stage: 'cooked'`; with it, the **S14 count day rule** replaces "open day": day row + sheets of this and later days (**2 reads**, the Dp-11 read), `404 BUSINESS_DAY_NOT_FOUND`, `409 INVENTORY_DAY_NOT_ALLOWED { reason: 'not_closed' (not the open day and not closed) \| 'has_sheet' \| 'later_sheet' }`, `403 PERMISSION_DENIED` without `close-daily-sheet` when it is not the open day — deliberate: only the Close screen sends it, the paired `RecordCount` needs only `count-inventory`; statements **+ 1**; `business_day_id` with `stage: 'raw'` → `400 VALIDATION_FAILED`). Script: S2 (raw → A-item, cooked → tracked cooked item) → open day (1) → S3 → cost row read (1; raw: cost + guard; cooked: the cooked item's `max_seen`) → S19 guard → append → apply: 1 `day_seq` read, 1 move insert, 1 cost upsert. Result `{ waste_id, qty_stock_units, unit_cost: TodaysCostWire \| null }`. **Statements: 2 + 1 event + 3** (raw and cooked alike; ⚠️ v0.3 m-5). Edges: `reason: 'other'` without note `400`; PAYE-COOKED 6 pieces cooked → stored in pieces, no cost frozen, valued at close; ghee raw 500 g → `on_hand` − 500, cost frozen with its source; biryani 3 plates cooked → stored in plates (if ticked).

### Batch 2 — counts, reversal, day view (08d-1)

**⚠️ Changed by 08d v1.0.1 (Dp-7, Dp-10, Dp-12): no recount on a sheeted day in the pilot (→ 08d-3); `business_day_id` always sent; unknown day → `404 BUSINESS_DAY_NOT_FOUND`; `superseded` (same-day recount) stays.**
**⚠️ Changed by 08 v1.4.6 (E3-3, E3-14): events carry `reach` and `cooked_reach`, from memory: the handler's 5 statements stay. Applying the event that stores a day set: + 1 `UPDATE`; for a restart set also + 1 + 3 per item it holds that has a cost row.**
 #### 6.4 `RecordCount` (`count-inventory`; on a sheeted day also `close-daily-sheet`, S14)

| | |
|---|---|
| Payload | `{ business_day_id?, entries: [{ stock_item_id, qty: { unit_name, qty_num, qty_den? } \| null, is_estimated?: false, confirm_large? }] (1–20) }` |
| Script | **⚠️ Changed by 08d v1.0.1 (Dp-7, Dp-10, Dp-12): a sheeted day → `409 has_sheet` for everyone (no manager recount); unknown day → `404 BUSINESS_DAY_NOT_FOUND`; the screen always sends the day.** S2 (A-item or tracked cooked item) → day rule S14 (default open day, else latest closed day without sheet; 2 reads: day row, sheets of this and later days; `409 INVENTORY_DAY_NOT_ALLOWED`; on the latest sheeted day: `ctx.directory.resolve(actor, 'close-daily-sheet')` else `409 { reason: 'has_sheet' }`) → S3 (`qty_num` 0 allowed) → cost rows read (1, guard and fold) → S19 guard → one `CountRecorded` per entry → apply: 1 `day_seq` read; per entry: 1 history insert + 1 `inventory_counts` upsert; ⚠️ v0.4 N-2: the **command** reads the day's set (1 read of `inventory_day_sets`); when absent it computes it from the snapshot and writes it into this first `CountRecorded` as `required_set`; the apply stores it with 1 `INSERT OR IGNORE` from the event field; raw A-item entries: 1 cost upsert each (re-anchor, `stepItemCost`); on a sheeted day: 1 `daily_sheets` update (`out_of_date = 1`) |
| Result | `{ business_day_id, counts: [{ stock_item_id, qty_stock_units, superseded: boolean }] }` (⚠️ Changed by 08d v1.0.1, Dp-7: no `sheet_out_of_date`; `superseded` = S9 same-day recount, kept) |
| Statements | 3 + 1 day-set read (⚠️ v0.4 N-2) + per entry (1 event + 2, with its own `day_seq` read per event apply, Dp-13) + 1 + 1 + raw entries × 1 (⚠️ Changed by 08d v1.0.1, Dp-7: no "+ 1 on a sheeted day") **⚠️ Changed by 08 v1.4.2 (G-5, AD-13):** the last term is **(raw + cooked) entries × 1** — a cooked count upserts the cooked item's cost row (`max_seen`) as a raw count does. Count with no countable day → 404 `{ business_day_id: null }` (G-11). |

Edges (⚠️ Changed by 08d v1.0.1, Dp-7: the sheeted-day edges below are 08d-3's): `qty: null` → stored "not counted"; `qty_num: 0` → zero; recount → `superseded: true`; count for last night's closed day after this morning's open → accepted (no sheet yet); count for a day with a sheet by a store keeper → `409 has_sheet`, by a manager on the latest sheeted day → accepted, `sheet_out_of_date: true`; count for D−2 when D−1 has a sheet → `409 later_sheet`; PAYE-COOKED 14 pieces (degh) → cooked count; beef 185 000 g when `max_seen` 20 000 → `422 INVENTORY_LARGE_QUANTITY`.

**⚠️ Changed by 08 v1.4.6 (E3-14): + 1 read of the day sets in the handler and + 1 in each apply (once per event, for all its items).**

#### 6.5 `ReverseInventoryEntry` (permission `reverse-inventory-entry`; handler narrowing S19)

| | |
|---|---|
| Payload | `{ event_id, note, replacement?: <the reversed command's payload without command fields: GoodsReceived lines + supplier, transfer lines + from_label, or the waste fields> }` |
| Script | **⚠️ Changed by 08d v1.0.1 (Dp-2, Dp-7): two applies (reversal, then replacement); no reversal on a sheeted day (`409 has_sheet`).** pipeline: static permission (`403` before any read) → read the event's lines from `inventory_moves` (1; `404 INVENTORY_ENTRY_NOT_FOUND` for an unknown id or another type; `reversed` → `409 INVENTORY_ENTRY_REVERSED`) → own-entry rule (`actor_id` match, else `ctx.directory.resolve(actor, 'close-daily-sheet')`; `403 not_own_entry`) → day rule (sheets of that and later days, 1 read; `409 has_sheet` / `later_sheet`; a sheeted latest day only for a `close-daily-sheet` holder) → `replacement`: S2–S4, guard against the fold **without** the reversed lines (⚠️ v0.4 n-6: 1 moves read + 1 count-history read per replacement item, before append) → append `InventoryEntryReversed` (+ the replacement event, on the original's `business_day_id`) → apply: mark lines `reversed` (1); replacement moves with **`order_seq` = the reversed lines' `order_seq`** (⚠️ v0.4 N-1; 1 + lines); per affected item (**reversed ∪ replacement items**): recompute (1 moves read + 1 count-history read in `(order_seq, seq)` order, `foldItemCost`, 1 upsert) — never a tail step; on a sheeted day: 1 `daily_sheets` update |
| Result | `{ reversed_event_id, replacement_ref?: { grn_id } \| { transfer_id } \| { waste_id }, items: [{ stock_item_id, todays_cost }] }` (⚠️ Changed by 08d v1.0.1 (Dp-2, Dp-7): no `replacement_event_id`, no `sheet_out_of_date`) |
| Statements | **⚠️ Changed by 08d v1.0.1 (Dp-2):** 3 + 2 × replacement items (guard) + 1 or 2 events + 1 (day_seq) + 1 (mark reversed) + 3 × reversed items + [1 (day_seq) + replacement lines + 3 × replacement items]. *Was:* 3 + 2 × replacement items (guard, ⚠️ v0.4 n-6) + 1 or 2 events + 1 + (1 + replacement lines) + 3 × affected items (≤ 20) (+ 1 on a sheeted day). The two recompute reads grow with one item's history (~1 000 rows per item per year in the pilot); accepted, stated **⚠️ Changed by 08 v1.4.2 (G-12, AD-27):** handler as built = **2 + 2 × affected items** (reversed ∪ replacement), pinned with the meter. |

Edges (⚠️ Changed by 08d v1.0.1, Dp-7: every "sheeted day" edge below → `409 INVENTORY_DAY_NOT_ALLOWED { reason: 'has_sheet' }` in the pilot): store keeper reverses **his own** 18 500 kg receipt this morning with `replacement` 18.5 kg → yesterday's `received` = 18 500 g, today unaffected, `avg` as if the typo never happened (M-2); store keeper reverses **someone else's** receipt → `403 not_own_entry`; manager reverses it → accepted; a waste of a sheeted day by the store keeper → `409 has_sheet`, by the manager on the latest sheet → accepted, sheet out of date; reverse twice → `409 INVENTORY_ENTRY_REVERSED`; a cashier without `reverse-inventory-entry` → `403` (no read); `replacement` of another type's shape → `400`.

#### 6.6 Query `GET /queries/inventory-day?business_day_id=` (any S15 permission)

**⚠️ Changed by 08 v1.4.6 (E3-12): `other_items`, `count_only`, `next_day_open`, no `ignored_ticked`; 7 statements.** **⚠️ Changed by 08 v1.4.4 (QA P1-32, 2026-12-26): the default day.** Without `business_day_id`: the open day, else the latest closed day with **no sheet of its own and no sheet on a later day** (by `day_seq`; `closable_day` already asks this). None left → the `404 BUSINESS_DAY_NOT_FOUND { business_day_id: null }` of G-11, and the page says "Start the day first". Before: 26 Dec closed with no sheet and 27 Dec closed with one → 26 Dec opened and refused every count (`later_sheet`). The condition is in the day-row statement: still 6 statements, 1 on the 404. A day asked for by its id is answered as before. `RecordCount`'s own default (§6.4) stays: the screen always sends the day (Dp-12), and `409 later_sheet` is the right answer there.

Response: `{ business_day_id, business_date, day_state: 'open' | 'closed', sheet: { event_id, flag_summary, out_of_date } | null, required_frozen: boolean, no_longer_tracked: string[] /* ⚠️ v1.0 nit-c: frozen-set items no longer tracked; same read */, a_items: [{ stock_item_id, name, code, stock_unit, units: [...resolvable], must_weigh_on_receipt, track_piece_count, todays_cost: TodaysCostWire | null, received, received_pieces, transfer_in, user_waste_raw, count: { qty_stock_units, is_estimated, counted_by_name, counted_at } | null, moves_after_count: boolean }], cooked_items: [{ stock_item_id, name, stock_unit, user_waste, count: {…} | null, moves_after_count }], ignored_ticked: [{ stock_item_id, name, reason: 'uses_no_a_item' | 'no_recipe' }] /* ⚠️ v0.4 nit-2: 'no_recipe' = `explodeStockItem` partial with empty usage */, dropped: number /* ⚠️ v0.4 N-3: CostInputs.dropped; > 0 → "Some inventory settings could not be read" */, my_entries: [{ event_id, type, summary, reversible: boolean }] }`. Default day = open day, else latest closed day without sheet. **Statements: 6 fixed** (day row, moves of the day, counts of the day, day set, item costs for the listed items, sheet row); items, units, menu cost and tracked cooked items from the in-memory snapshot (`branchConfig()`, 08b `CostInputs`); `reversible` from the S19 rules without a read.

**⚠️ Changed by 08 v1.4.2 (G-15, AD-29; G-18, AD-35):** `my_entries` = the caller's entries, and for a close-daily-sheet holder every entry of the day (another person's summary prefixed with their name). Additive **`closable_day: { business_day_id, business_date } | null`** = the previous business day that `CloseDailySheet` would accept (closed, no sheet, no later sheet, shown day open); +0 statements (6).

### Batch 3 — close and report (08d-2, after 08c)

#### 6.7 `CloseDailySheet` (`close-daily-sheet`)

**⚠️ Changed by 08 v1.4.6 (E3-4 – E3-11).** The script's order stays. The day row also gives the next opening's `seq`; the counts read is the day's count history; the moves read also brings reversed lines (used only for E3-7). **Statements unchanged: 8 + 3.**

| | |
|---|---|
| Payload | `{ business_day_id, confirm_moves_after_count?: boolean }` (⚠️ Changed by 08d v1.0.1 (Dp-7): `supersedes` / `note` are 08d-3's). *Was:* `{ business_day_id, supersedes?: event_id, note?, confirm_moves_after_count?: boolean }` |
| Script | **⚠️ Changed by 08d v1.0.1 (Dp-5, Dp-7, Dp-11): one-day period (a previous day without a sheet → baseline), no correction path, the day read of Dp-11, one `theoreticalUsage` call.** day rule S14 (day row, current and later sheets: 2 reads; `409 INVENTORY_DAY_NOT_ALLOWED` / `INVENTORY_SHEET_CLOSED`) → period: previous sheet (1 read) and the business days after it up to this one, ≤ 7 (1 read) → required set (1 read; a day with no count yet takes the current snapshot's set, carried in `DailySheetClosed.required`; a correction takes the superseded sheet's, ⚠️ v0.4 n-4) → ⚠️ v0.4 n-3: items of the set no longer tracked → `excluded` (`no_longer_tracked`) → counts of the day (1 read): every remaining required item non-null (`409 INVENTORY_COUNT_MISSING`) → moves of the period (1 read) → moves ordered after their item's count by `order_seq` (⚠️ v0.4 N-1; a replacement keeps its original's place) without recount or confirm (`409 INVENTORY_MOVES_AFTER_COUNT`) → `theoreticalUsage` per period day with `count_seq_by_item` (per A-item: the earliest `seq` among its raw count and the counts of the cooked items whose explosion uses it) (08c, its fixed count × days) → cooked raw equivalents (`explodeStockItem`, memory) → costs: first close → item cost rows (1 read, `todaysCost`); correction → the superseded sheet's payload (same read as the current sheet) → S13 per item, settings frozen (correction: the superseded sheet's) → append `DailySheetClosed` → apply: 1 `day_seq` read, 1 `daily_sheets` upsert (`out_of_date = 0`) |
| Result | `{ event_id, business_day_id, items: [...], flag_summary }` |
| Statements | 8 reads + **3 per business day** (08c §4.2; ⚠️ Changed by 08c v1.0, P-3) + 1 event + 2 **⚠️ Changed by 08 v1.4.2 (AD-31):** a count in another `stock_unit` = missing (409 `INVENTORY_COUNT_MISSING`); a cooked item's other-unit row → its A-items `baseline`; `DailySheetClosed` appended inside `handle`. |

| Edge | Answer |
|---|---|
| Day still open | `409 INVENTORY_DAY_NOT_ALLOWED { reason: 'not_closed' }` |
| Yesterday's day, closed, no sheet, today already open | closes |
| D−2 when D−1 already has a sheet | `409 { reason: 'later_sheet' }` |
| PAYE-COOKED count missing | `409 INVENTORY_COUNT_MISSING { stock_item_ids: ['paye-cooked'] }` |
| A count-only item not counted (⚠️ Changed by 08 v1.4.6 E3-4) | closes; `uncalculated` names it when its recipe is missing or incomplete |
| 5 kg used after last night's count, nothing missing (E3-9) | flag `unreliable`, `opening_doubt: [used_after_count]`, low 0, `high` +5 kg |
| Batch recipe published since the last sheet (E3-6) | `baseline` for the A-items it uses; normal the day after |
| Biryani ticked at 15:00, after the day's first count at 14:00 | not required that day (set frozen at 14:00) |
| A ghee receipt recorded after ghee's count | `409 INVENTORY_MOVES_AFTER_COUNT` → recount, or confirm → reason `moves_after_count` |
| Paye counted at 22:00, 4 plates of Paye Half sold until 23:30 | reason `sales_after_count`, `sold_after_count_qty` = their paye; flag `unreliable`; detail keeps `variance_flag` (O-11) |
| Beef's yield archived (EP lines partial) | 08c `status: 'partial'` → reason `usage_partial` |
| First sheet of an item | baseline |
| Skipped closed day | ⚠️ Changed by 08d v1.0.1 (Dp-5): **baseline** (was: `period_business_day_ids` = both days; `chain_broken`; a gap of 8 days → baseline) |
| Beef +4 % and +Rs 620 | `variance_flag` `over`, flag `over` |
| Beef −4 % but −Rs 300 | `ok` |
| Beef 5 kg gone, no beef sold (theoretical 0) | pct passes; value test decides → `over` |
| No cost for an item | value null, `variance_flag` null, reason `no_cost` |
| Coverage 9 200 bp and beef `over` | flag `unreliable`; detail shows `variance_flag: over` beside `coverage` |
| Second close | `409 INVENTORY_DAY_NOT_ALLOWED { reason: 'has_sheet' }` (⚠️ Changed by 08d v1.0.1, Dp-7: no `supersedes` in the pilot) |
| ~~Manager recounts beef after the sheet, then corrects~~ (⚠️ Changed by 08d v1.0.1, Dp-7: 08d-3) | new sheet with the new closing, **Monday's Rs 1,500/kg** kept (`cost_from: 'superseded'`), history 2 (O-10) |
| Retransmit | stored result |

#### 6.8 Query `GET /queries/daily-sheets?from=&to=` (`close-daily-sheet` or `view-reports`; ⚠️ Changed by 08d v1.0.1 (Dp-9): a device query for the Close screen, was `/admin/queries/…`)

`from` / `to` are business dates (labels); one row per business day: `{ business_day_id, business_date, flag_summary: { over, under, unreliable, ok }, out_of_date, closed_by, closed_at }` (max 62 days). **1 statement** (`daily_sheets_date`).

#### 6.9 Query `GET /queries/daily-sheet?business_day_id=` (same permission as §6.8; ⚠️ Changed by 08d v1.0.1 (Dp-9, Dp-10): device query, `/queries/:resource` pattern; unknown day → `404 BUSINESS_DAY_NOT_FOUND`, known day without a sheet → `404 INVENTORY_SHEET_NOT_FOUND`)

**⚠️ Changed by 08d v1.0.1 (Dp-10): unknown day → `404 BUSINESS_DAY_NOT_FOUND`; a known day without a sheet → `404 INVENTORY_SHEET_NOT_FOUND`; no `supersedes` history in the pilot (Dp-7).** The current sheet's payload + its history (`supersedes` chain) + the period's moves (with `piece_count`, reversed lines and replacements marked) + counts with "counted by". **3 statements.** Unknown id or no sheet → `404 INVENTORY_SHEET_NOT_FOUND { business_day_id }`.

---

## §7. Cross-cutting

| Item | Decision |
|---|---|
| Logging | Command logs carry ids and counts only; notes and supplier names never logged |
| Offline | Commands need the hub (LAN); not queueable; local draft (§6); "hub unreachable" state |
| Performance | ⚠️ Changed by 08d v1.0.1 (Dp-5): the close reads **one** day. ≤ 20 lines per command; the day view reads one day; the close reads one period (≤ 7 days, *was*); the reversal recompute reads one item's history (§6.5) |
| Folders | `apps/hub/src/inventory/{commands,queries,projections}/` + `cost.ts`, following the `billing/` and `voids/` precedent (F v1.16 §6 module folders) |
| Privacy | `supplier_name_freetext` is business data; no person data beyond `actor_id` and `counted_by` |
| Risks | **⚠️ Changed by 08d v1.0.1 (Dp-6, Dp-7, Dp-18): (4) also covers carried orders cooked after the count and a raw sale between a cooked and a raw count; (7)'s re-close is 08d-3's — in the pilot a late change to a sheeted day is not re-closed.** (1) Staff skip a count → the close refuses (S14); drill 3 shows which step. (2) A wrong batch yield skews the cooked equivalent → `cooked_partial` only when a yield is missing; drill 1 numbers first. (3) S7 (a) bias between counts, and paye's MWA ≈ last price (m-7) — accepted. (4) Sales after the count → reason `sales_after_count` with the quantity (O-11); staff should count after service. ⚠️ v0.4 nit-1: measured by the sale line's `seq` (placing time): a plate ordered before the count and taken from the degh after it is not flagged — accepted. (5) A reversed receipt does not rewrite costs already frozen into that day's raw waste (S19). (6) ⚠️ v0.3 m-14: a voided plate also entered as cooked waste counts twice → a false `under`; the form hint (S11). (7) ⚠️ v0.3 M-8: a sale line that reaches the hub after the day's sheet (offline replay) changes that day's theoretical after the sheet; the report shows the sheet as closed, the manager may re-close (S20) |

---

## §8. Client contract

> ⚠️ Changed by 08c v1.1 (P-3) and ⚠️ Changed by 08d v1.0.1 (Dp-5): `CloseDailySheet` calls `theoreticalUsage` **once** (3 statements, ≈ 50 ms budget, Part C C19). (⚠️ Changed by 08 v1.4.3 (owner 2026-12-10, budget): ≤ 500 ms.) *Was:* **`CloseDailySheet` is an off-peak command.** It calls `theoreticalUsage` (3 statements per business day, Part C §4.2) up to 7 times inside the writer, holding it up to ≈ 400 ms (Part C C19), so the screen offers it after the day close and says "Close the sheet after the day is closed" (no new rule, no error). The `coverage` reason reads coverage (`coverage_bp < 9 500`), not item status alone (Part C C17).


1. **⚠️ Changed by 08 v1.4.4 (S1a-1 – S1a-14): layout, components, states and quantity texts are §8.3's; the actions and rules here stay.** **Device screen "Inventory"** (05a screen key `inventory`; `apps/client/src/features/inventory/`; works in the 05b staff tablet): one page; A-items as rows, tracked cooked items below (in their own unit: "PAYE-COOKED — pieces", "Biryani — plates"); "uses no A-item" note for an ignored tick; actions **Receive** (unit pick-list from `units`, the last unit used preselected from the device; kg + pieces for paye; optional total price; supplier free text), **Transfer in** (packets), **Waste** (raw / cooked, reason chips, note; cooked hint "Voided plates are counted automatically"), **Count** (blank by default with a "0" chip, never 0; "estimated" toggle; "counted by X at hh:mm"), **Undo entry** (⚠️ 08 v1.4.5 S1b-2: on every entry, for everyone on the screen; before: on the person's own entries; a manager sees it on every entry; note required; optional "enter the correct amount" form that becomes the replacement). A "large quantity — sure?" confirm on `422 INVENTORY_LARGE_QUANTITY`. "Start the day first" on `409 BUSINESS_DAY_NOT_OPEN`. Labels per S18. No engine level shown. Only the actions the person's permissions allow are shown.
2. **⚠️ Changed by 08 v1.4.4 (S1a-10, S1a-11): the sheet's layout, and a reason shared by every row is said once.** **⚠️ Changed by 08d v1.0.1 (Dp-4, Dp-9):** the leftover prompt = waste + recount in one action; the Close screen also lists the last 14 sheets and opens one. **Close** (same screen, `close-daily-sheet` holders; days that are closed and have no sheet, or are out of date): lists missing counts (raw and cooked), "after count — recount?" rows, a prompt for a discarded cooked leftover as cooked waste; on close, the per-item table with `variance_flag`, reasons (`sales_after_count` with "≈ 1 200 g paye sold after the count"), the separate `staff_meal` column; "Sheet out of date — close again" with a note.
3. **⚠️ Changed by 08d v1.0.1 (Dp-9): deferred after the pilot.** **Hub admin report** (`apps/client/src/features/admin/inventory/`): list by business day (label + flag summary + out-of-date mark), sheet detail (items, period, settings used, required set, history, moves with pieces, reversals and replacements). Every value labelled by `unit_cost_source`; corrected sheets say "costs from the first close".
4. **Owner app** (01c C-1, 01a A-1): stock item form gains "Weigh on receipt" (g items only) and "Count pieces on receipt"; on `prepared` items `is_a_item` is shown as **"Count daily"** (⚠️ v0.3 M-5); branch settings gain the two thresholds.
5. Errors use existing texts plus the §9 codes; Urdu strings go to the urdu-todo list.

### 8.3 The Inventory screen's design (⚠️ New in 08 v1.4.4; 08e story S-1a, rules T5-1 – T5-10, T5-12)

**Approved design (owner, 2026-12-25): the pictures in `docs/design/08e/`** (tablet 1280 × 800 and phone; Receive and Count also in Urdu). The screen is built to match them and Chrome QA checks against them; a later design change is a new owner decision, not a bug. They are drawings with made-up data: the app's own top bar and tabs stand around them, and the rows below win where a drawing cannot show a rule. Files: `apps/client/src/features/inventory/`, one new sheet `packages/ui-kit/components/staff-08-inventory.css` loaded by the feature's own `styles.ts`, strings in `i18n/en.ts` + `ur.ts`.

| Row | Rule |
|---|---|
| **S1a-1** Kit (T5-1) | The screen uses the Pulse staff kit only (root `.pu.staff`; the staff `Dialog`, `Ico`, `.btn`, `.st`, `.msg` …). No `pos-*` or `dv__*` class and no old-kit component is left under `features/inventory/`. `bundle.css` is never loaded by the staff entry. The new CSS is scoped to the screen's own `inv` classes and clips no scroll box listed in `staff-qa25t-tablet.css`. |
| **S1a-2** Contract (T5-2) | ⚠️ Changed by 08 v1.4.5 (S1b-1, S1b-5, S1b-6, S1b-9): rights, `command_id` handling and the added reads. Every command, payload and `command_id` rule is as in v1.4.3. Two reads are added: S1a-11's `GET /queries/daily-sheet` after a close, and S1a-9's `inventory-day` when the hub is back, once after a lost reply, and once when a day opens while the page has none to show. ⚠️ 2026-12-26: and `daily-sheets` once after a close with a shared `baseline` (S1a-15, D-7). ⚠️ 2026-12-27: and the shown open day once when it closes (S1a-9, QA P3-03). Rights do not change, and no text on these screens names a role. |
| **S1a-3** Pages (T5-4) | **Inventory** (picture 3), from the top: title, "N of M counted", Live stock; the three action buttons; the night count with today's entries and "Before you count" beside it (landscape ≥ 1 000 px) or under it; the Close sheet card; the Daily sheets card. **Receive, Transfer in, Waste** (1, 2), **Close sheet** (4), **Sheet** (5) and the list of sheets are pages of their own under the same tab, each with "‹ Inventory". Entries: the last three, newest first, then "Show all n". **N of M:** M = the A-items and prepared items the hub lists for the day, N = those whose hub count is a number (0 is counted; "not counted" and a typed, unsaved number are not). A closed day says so in the count's heading. **Day shown:** "‹ Inventory" from Close sheet or a sheet reads the hub's default day again (today). "Count last night's day", and "Count" / "Count again" on the Close sheet page, open that closed day's count, whose head has "‹ Back to today". A form page names the day only when it is the open one (a move is always booked on the open day, S14). |
| **S1a-4** Forms (T5-3) | ⚠️ Changed by 08 v1.4.5 (S1b-8): a form whose send got no answer closes; the card on top keeps it. The three action buttons are ≥ 64 px high. A form page has Cancel and Save in view at the bottom while the page scrolls. **Back** ("‹ Inventory", Escape, Android Back) keeps what was typed and the same action opens it again, one draft per action (Undo: per entry; leftover: per item); **Cancel** drops it. While a leftover's waste or recount is unanswered or unfinished, only that prompt opens, and closing it warns as in v1.4.3 once the waste is stored. While a send runs, Back, Cancel and Escape do nothing and the form's fields are off; a definite success removes the stored draft even when the person has left the screen meanwhile. Receive holds many items: supplier first, one row per item, then the search row; the space above Save is where a later phase puts the bill total (T3-12), and nothing is shown there now. A row left completely empty is not sent when another row is filled; text typed in its search and not picked makes it incomplete, not empty. At 20 rows (§3.3) Add item goes and a line says so. Transfer in is the same page without price, with "From". Undo, the leftover prompt and "Large quantity — sure?" are the staff `Dialog` (a bottom sheet on portrait and phone), with the same Back and Cancel; on a screen ≤ 640 px high, where the whole dialog scrolls, its buttons stay in view (`position: sticky`). |
| **S1a-5** Item picker (T5-7) | The item field is a search box over the items the form allows (as in v1.4.3), any number of them, in the hub's order. It matches a part of the name, or of the code where the hub sends one (A-items), not case-sensitive. An item already on another line of the same form is not listed (the hub refuses a repeated item). Picking shows the name with "Change". Nothing found → "No item found". **Unit:** the last one used on the device; else `kg` or `l` when the item's `units` has it (`l` is shown as "L", `piece` as "pcs"); else the stock unit (count rows too). |
| **S1a-6** Quantities (T5-6) | From 1 000 up, a gram or millilitre number is shown in kg or L, exact, up to 3 decimals, no trailing zeros, thousands grouped: 18 500 g → "18.5 kg", 1 250 000 g → "1,250 kg"; below → "950 g"; pieces → "14 pieces". On a closed sheet kg / L start at 100 ("0.6 kg") and zero is "0". In the hub's entry summaries only a number that follows a known item's name and closes its part is changed. A number below zero follows its size and keeps its sign ("−1.5 kg"). Integer arithmetic on the hub's number, display only, nothing is summed; what is sent stays as typed. |
| **S1a-7** Count rows (T5-4, T5-7) | One line per item on a tablet: name, number, unit, "0", Estimated, state; stacked on a phone. State = "Not counted" (warning tint), "typed, not saved", or the hub's count and who counted. The field stays empty (S9); a saved count is only its hint, with its own unit ("1.9 kg"). Received, transfer in, waste and cost open under the name. "Save counts (n)" stays in view while the list scrolls and is off at 0. The tag place (today "After count — recount?") is where a later phase puts "Counted, no shortage calculation". A number changed while its save ran stays typed. |
| **S1a-8** Targets and states (T5-5) | Every button, field, select, toggle and link is ≥ 44 px high (the staff floors of 48 and 56 px stay where they apply). In words: **saving** — the pressed button says "Saving…" and every send button is off; **saved** — "Saved"; **error** — the hub's line beside the button that was pressed (Save counts: in its bar; Close sheet: above it), what was typed stays, and a bad number marks its own row and names the item. |
| **S1a-9** Hub unreachable (T5-5) | ⚠️ Changed by 08 v1.4.5 (S1b-6 – S1b-9): the "may not have gone through" text, the kept `command_id` and the second-entry text are gone; a lost reply is the card's. "Try again" is the send button that stays on while only `readsOk` is false. `online` false or `readsOk` false → every send button is off with the line "Can't reach the hub. Save is off; what you typed stays here.", on the page and in an open dialog; forms still open and take typing. **Exception:** any send button whose own last send got no answer stays on while only `readsOk` is false (that lost reply is what set it), and shows v1.4.3's "may not have gone through" text in place of the hub line: the retry is the same command. The day is read again on the live bus's `reconnect` (00 CR-6), never on the `readsOk` edge, so a failing read cannot start a loop. **⚠️ Added 2026-12-26 (QA P1-14, lead):** a send on the Inventory page that ends with no answer (not one the person left) reads the shown day **once**, with the shown day kept if that read fails too: no second try, no error of its own. So "Today's entries" shows an entry that was stored although its reply was lost. The form, its typed values, its "may not have gone through" text and its kept `command_id` stay as they are: the read never decides whether the send went through. **⚠️ Added 2026-12-26 (QA P1-26, lead):** while the page has no day to show ("Start the day first"), the live bus's `BusinessDayOpened`, from this device or another, reads the day once. ⚠️ 08 v1.4.5 (S1b-9): with a move form open it reads the open day. Else, with a day on the screen that event reads nothing. **⚠️ Added 2026-12-27 (QA P3-03, lead):** while the page shows an **open** day, the live bus's `BusinessDayClosed`, from this device or another, reads that day **once, by its id**, so its head says "closed" and "Close sheet" comes without a new sign-in. If that read fails the shown day stays as it is, with no second try of its own (focus and `reconnect` read it as before). The page never moves to another day by it; typed counts, an open or kept form and the unconfirmed entry stay as they are. **⚠️ Added 2026-12-26 (QA P1-29, lead):** an Undo that succeeds while a form of the same kind (receive, transfer in, waste), open or kept, waits for an answer drops that form's kept `command_id`; the form keeps its typed values and says "The first save may have gone through. Saving now makes a second entry." The next Save is a new command, so "Saved" is never said for an entry that was undone. An Undo of another kind, or a refused or unanswered one, drops nothing. Accepted: the screen cannot tell which entry was the form's, so an Undo of another entry of that kind has the same effect, and the text is true there too; an Undo made on another device is not seen. |
| **S1a-10** Closed sheet | Top: Over / Under / OK / Unreliable from the hub's `flag_summary` (after a close: the reply's; a past sheet: its `daily-sheets` row), and one line on what "Used" and "Recipes say" mean. "Closed by … at …" stands in the head when a `daily-sheet` read gave it (the close reply does not). Per item, a table row on a wide page and a card otherwise: Opening, Received, Waste, Closing, Used, Recipes say, the flag, and beside it **the difference in words** with its value: "0.6 kg more used than the recipes say, Rs 960"; "… less used …"; "Used exactly what the recipes say"; no opening → "No difference yet". The value is without a sign; no cost → "no cost". No word blames a person. Tapping an item opens the rest (transfer in, sold, comp, voided, staff meal, percent, value by source, `variance_flag`); the first item is open. No figure of v1.4.3 is removed. |
| **S1a-11** Same reason once (T5-8) | When a sheet has two or more items, **all** `unreliable`, each reason that **every** row carries is said once at the top with what to do, and not on the rows; a row left without a reason shows no "Unreliable" chip either. `sales_after_count` is never moved (its quantity differs per row). **Texts:** `coverage` "Recipes cover {pct} % of sales. 95 % is needed. Add missing recipes and missing prices." (pct = `coverage_bp / 100` rounded down, 95 from `UNRELIABLE_BELOW_BP`); `baseline` "First sheet: there is no opening count yet. The next sheet shows the difference."; `estimated` "Every item has an estimated count in it. Weigh or count the items next time."; `no_cost` "No item has a cost yet. Enter the price when you receive, or set prices in the owner app."; `cooked_excluded` "A prepared item is no longer counted. Tick it again in the owner app if it should be."; `cooked_partial` "A prepared item's recipe is incomplete. Complete it in the owner app."; `usage_partial` "A recipe is incomplete. Complete it in the owner app."; `moves_after_count` "Every item was entered after its count. Count again after the last entry next time.". `coverage_bp` is not in the close reply, so a close with a shared `coverage` reads that day's sheet once; until then, or when that fails, "Recipes cover too few of the sales. 95 % is needed. …". |
| **S1a-12** Stock link (T5-9) | A "Live stock" link to `/admin/stock/`, also when the day could not be read, for a person with `manage-stock` allowed at `branch` scope, whatever else they hold. Others do not see it. The hub page keeps its own sign-in. |
| **S1a-13** Owner app text (T5-12) | `stock_items.fresh` "Counted fresh each morning" → "Ready stock: count again each day" (wording only). |
| **S1a-14** Languages and words | English and Urdu, right to left; names, numbers and units do not flip. Days read "25 Dec" (Urdu: the app's month names). No text is cut and the page has no sideways scroll at 1280 × 800, 800 × 1280 and 390 × 844. New Urdu is a draft, "Urdu to confirm". The word is **"Prepared"** (Urdu "تیار"), never "Cooked", everywhere on these screens; the stored value `cooked` stays. |
| **S1a-15** Owner decisions of QA round 1 (⚠️ 2026-12-26, client only) | **D-1:** a quantity, count or number of pieces takes thousands commas: "1,000" is 1000, "1,20,000" is 120000, "1,250.5" is 1250.5. The last group has three digits and the ones before it two or three; any other comma ("1,5") is refused as a bad number, so nobody books 15 kg for 1.5; so is a first group that begins with 0 ("0,500"), more likely a half than 500. **D-2:** "Large quantity — sure?" names the item, first in its line. **D-3:** waste with the reason "Other" needs a note with something in it: on Waste, in Undo's correction and in the leftover prompt; empty or only spaces → "Write why" at the note's box. The hub still takes a blank one (AD-22): this screen is the only sender. **D-4:** the Daily sheets card and its pages open for the people who may see them (Dp-9) also when the page has no day to show, under "Start the day first". Rights do not change. **D-5:** the line on the sheet reads "= opening + received + transfer in − waste − closing." **D-6:** for an item kept in pieces, a quantity that does not come to whole pieces in its unit is refused in every form and in the count, at its box: "{name}: whole pieces only". Decided with the unit's `num / den` from the day (a prepared item has only its stock unit): 2.5 eggs is refused, 0.5 dozen is 6 pieces and is taken. g and ml items are not touched. **D-7:** a shared `baseline` reason (S1a-11) says "First sheet: …" only when no older sheet exists. An older one exists → "The last night has no sheet, so there is no opening count. The next sheet shows the difference." Not known → "There is no opening count for this day. The next sheet shows the difference." Known from `GET /queries/daily-sheets` without a range (the last 14, newest first): a sheet listed after this one is older; this one last in a list of fewer than 14 → it is the first; else not known. After a close that list is read once; for a past sheet the list is there already. On a single row `baseline` reads "No opening count yet", never "First sheet". |

### 8.4 Who may use the screen, and one entry, once, on its day (⚠️ New in 08 v1.4.5; 08e story S-1b, rules T5-13, T0-14, T5-11)

**The entry** = what the tablet stores before it sends a command of this screen. **The five** = `INVENTORY_PERMISSIONS`.

| Row | Rule |
|---|---|
| **S1b-1** The screen gives the right (T5-13) | `@pos/domain` has one map `SCREEN_PERMISSIONS`: screen → permissions, one entry: `inventory` → the five. Only `SessionDirectory.resolve` reads it, for the session's own person (`staff_id`) on a session with a `device_id` whose kind is neither `admin` nor `station` (an absent kind counts as staff): a permission in the map is `allowed`, scope `branch`, when the device's profile has that screen, else `not_granted`, whatever the roles say and whatever the device's access (`listed` or `everyone`; no profile = no screen). **Before it:** a person the directory does not hold, or with the permission in `denied_permissions`, resolves as today, so a denial wins. Admin sessions (role, as today), station sessions, other people's resolution and every other permission do not change. `close-daily-sheet` leaves `LISTED_ONLY_PERMISSIONS`. No other code names the screen: commands, queries and `/session` permissions follow from `resolve`. 0 statements. **Client:** a `device_profile` message makes the staff app read `/session` again (today it does so only on `reconnect` and `permissions`), so a new tick shows the tab, and a removed one hides it, without a new sign-in. |
| **S1b-2** What follows (S15, S19, G-15) | Everyone on the screen: receives, transfers, wastes, counts, closes the sheet, sees every entry of the day with its person's name, and may undo any entry of a day without a sheet. Handler rules do not change; they ask `close-daily-sheet`, which these people now hold. A person denied `close-daily-sheet` alone sees and undoes only their own, and closes nothing. |
| **S1b-3** Device forms (05a §3.6) | When the Inventory screen is ticked, the approve form and the device edit form show under the screens: "Everyone who can sign in here can receive, waste, count, close the sheet and undo." It goes when the tick goes. |
| **S1b-4** Roles editor (01b) | The five stand in "Menu and stock" as text rows "Given by the Inventory screen", with no control, and one line where to give it: "Tick Inventory on the tablet, in Devices." A role is saved with the stored grants of the five unchanged (a new role: `not_granted`), the group's summary does not count them, and ticking no longer adds "Undo own entries". In the staff form they are not listed under what a person can do; "Never allow" still lists them. Labels: `reverse-inventory-entry` "Undo own entries" → "Undo stock entries". |
| **S1b-5** Expected day (T0-14) | `ReceiveGoods`, `ReceiveTransfer` and `RecordWaste` take optional `expected_open_day_id` (same type as `business_day_id`). After the open-day read, before anything else is read: the open day is another one → `409 INVENTORY_DAY_NOT_ALLOWED { business_day_id: <the open day>, reason: 'other_day_open' }`, nothing stored. No day open → `409 BUSINESS_DAY_NOT_OPEN` as today. Absent → as today. A stored command is answered first (00 §3.7). With waste's `business_day_id` → `400`. Not in an Undo's `replacement` (`400`): the shared shape is split, the replacement keeps today's. Not stored in the event. Statements unchanged. |
| **S1b-6** The entry is stored first (T5-11 A) | Save locks the form at the tap (a ref, not a render), so a double tap is one command. Each new entry gets a new `command_id`; ids are never found by content again. Before the request, the tablet stores **one** entry in `localStorage`, key `pos.inventory.entry.<branch_id>` (not the device or the person: it outlives a sign-out, a restart and a new pairing): `{ command_id, command, payload (exact, with any confirm), day (shown), open_day_id, open_day_date, staff_id, name, at, items: [{ name, qty text }], draft }`; `draft` = where the form came from and the form itself. **At the send the form leaves its draft slot** and lives only in the entry; counts stay in the sender's draft (S1b-11). An answer ends the stored entry only when the stored `command_id` is its own (a late first reply never clears a newer entry). A store that fails keeps it in the page's memory. It covers receive, transfer in, waste, Undo, each group of 20 counts and close. The leftover pair keeps its own stored payloads (v1.4.4) and is off while an entry waits. |
| **S1b-7** What ends it (T5-11 A) | **Saved:** a 2xx; or `400 VALIDATION_FAILED` with an issue at `command_id` ("already used": the payload is exact, so the hub has it from before a new pairing). **Not saved:** any other 4xx the hub gives about this command, except 401 and 403; the form goes back to its slot and opens again as it was with the hub's line, and the next Save is a new entry (its slot is free: S1b-8). `other_day_open` and `BUSINESS_DAY_NOT_OPEN` are S1b-10's instead. **Everything else keeps it:** no answer, 5xx, 401, 403, `426`, `409 HUB_NOT_PROVISIONED` (both come before the hub looks for a stored command), an unreadable reply, and the client's own refusals that never reach the hub (status 0, "reload the page"). `INVENTORY_LARGE_QUANTITY` and `INVENTORY_MOVES_AFTER_COUNT` are "not saved": the question is asked, and "Yes" is a new entry; for a move it waits for the open day as Save does (S1b-9). **An answer that comes after its page was left** (another tab, a sign-out): saved ends the entry, and the page open now says "Saved" and reads the day; not saved keeps it, so that the card's "Try again" says why; no further group of counts is sent. |
| **S1b-8** While it waits (T5-11 A) | After a send without a definite answer the form closes and a card stands on top of every Inventory page (also after a restart, for anyone who signs in): **"Not confirmed yet"**, "Receive · Chicken 20 kg · Bilal · 14:10" (more items: "+ 2 more"), "Do not enter it again, here or on another tablet.", for a move one line per item, at most three, "Chicken received on 27 Dec, as the hub has it: 20 kg" (a read of the entry's `open_day_id`, after the lost reply and when the card appears; no line while there is no answer), and the button **"Try again"**. Every other send button of the screen, the leftover's too, is off with "Finish the entry above first."; the other forms open and take typing. The button of the waiting entry's own kind (and Undo, for an Undo of the same entry) opens nothing: it brings the card into view with that line, so a refused form always finds its place free. "Try again" sends the stored payload under the stored id; anyone signed in on the tablet may tap it, and an entry the hub did not have then carries that person's name. A sign-in problem (401, 403) says so on the card. Nothing is sent by itself. Saved → "Saved" with the entry's line, the day read again; a close opens its sheet. Not saved, tapped by another person → the line says so with the sender's name, and the form waits in the sender's drafts. |
| **S1b-8a** The hub cannot say | The hub forgets stored commands after 7 days (`session-sweeper.ts`), and an answer of 5xx or `403 PERMISSION_DENIED` could repeat for ever. So an entry older than **6 days**, or one whose "Try again" (for a count: "Check") got 5xx or 403 **twice**, shows in place of (6 days) or under (twice) "Try again": "**Look in the list.** The hub could not confirm this entry. These are the receipts of 26 Dec:", that day's entries of its kind with their people, "If it is in the list, it is saved. If not, enter it again." (its day over: "If not, " and S1b-10's advice, whose "Not sure?" is left out here: "If not, do not enter it. …"), and **"Checked"**, which ends the entry (a count's sent numbers are emptied: S1b-11). An Undo or a close says "Look at the day's entries / the daily sheets" the same way. The day's list not readable → no "Checked"; but `404 BUSINESS_DAY_NOT_FOUND` for the entry's own day (another hub's data) ends it as not saved. To a person denied `close-daily-sheet`, who sees only their own entries, another person's entry says "Ask {name} to look.", with no list and no "Checked". |
| **S1b-9** The day of a move (T5-11 B, T0-14) | Opening Receive, Transfer in or Waste reads `inventory-day` without an id. `day_state: 'open'` → that day is the form's day: shown in its head ("For 27 Dec"), kept with the draft, sent as `expected_open_day_id`. The form opens at once; Save is off until the read has answered. While it has no answer it is read again on focus, when `readsOk` returns, on `reconnect`, and by "Try again" beside the line. A form with no day takes the first day that opens; a draft of v1.4.4 without a day counts as the day in its key. Any other answer that names no open day → "Start the day first" and Save is off; no answer → S1a-9's hub line. A draft of another open day, or a form open when the day changes (with a form open, focus, `reconnect` and `BusinessDayOpened` also read without an id): "A new day has started. This entry was for 26 Dec." with S1b-10's line of advice under it and **"Go to today"**; it is not sent, nothing is carried over and the page never moves by itself. **"Try again" also goes after the day changed:** the hub answers a stored entry with its result, and refuses the others with `other_day_open` or `BUSINESS_DAY_NOT_OPEN`, so the answer is always definite. (T5-11 B wanted the person to look in the old day's list; T0-14 makes that unnecessary. Its advice stays: S1b-10.) |
| **S1b-10** Not saved, and its day is over | For a move refused with `other_day_open`, or with `BUSINESS_DAY_NOT_OPEN`, from "Try again" or from the first send, the card says: "**It was not saved.** A new day has started." (no day open: "The day is closed.", and "today" below reads "when the new day starts") and one line of advice, from one read of the entry's own day: every item of it counted that night → receive, transfer in: "Enter it today only if it was **not** in last night's count."; waste: "Enter it today only if the food **was** still in last night's count."; an item not counted, and the day takes counts → "Count last night first." with the button that opens that day; else, or when the read fails → "Not sure? Do not enter it. Ask the person who received it." (waste: "… who threw it away."). **The entry itself has ended:** this card is a notice of its own, stored under `pos.inventory.refused.<branch_id>` (one, the newest), so it outlives a restart and turns no send button off. Its day is read again when it appears and after each saved count, and the card follows the page when the page reads that same day, so "Count last night first" gives way to the advice, also when another tablet counted. Its button brings the entry's first uncounted item into view. "OK" removes it. The form is not opened again; it goes back to the drafts of its own day. "Last night" is the entry's date when it is not the day before the open one ("the count of 24 Dec"); with no day open, when it is not the last day the hub names. The count page says "last night" by the same rule ("Enter the count of 24 Dec"). |
| **S1b-11** An unanswered count (T5-11 A) | A count is never sent a second time (the leftover's recount excepted: its day is closed, nothing is sold): food may have been sold since. Its card has **"Check"** in place of "Try again": one read of its day. For **every** item of the group the hub's count has the same quantity in stock units and the same Estimated mark, was counted by the entry's own person, and is not the count the tablet saw before it sent (`counted_at` kept in the entry) → "Saved". The numbers stay in the sender's draft while the entry waits; on "Saved", by a 2xx or by "Check", whoever tapped, the fields that still hold the sent values are emptied, so an old number is never saved again as a new count. Else "Not saved as you typed it. Count these again: Chicken, Beef." and those fields are emptied; on a day that takes no counts any more: "… was not saved, and the day has its sheet." No answer → the card stays. The groups after the lost one were not sent; their numbers stay typed. No clock is compared. |
| **S1b-12** Upgrade | Client and hub arrive together (the hub serves the client). Stored role grants stay, unused on devices. The Inventory form's own `.pending` ids of v1.4.4 are removed when read; the Close section's (`….close.pending`, the leftover pair) stay and work as in v1.4.4. A v1.4.4 form that was sent without an answer (`sent`) opens with "This may already be saved. Look in the entries first." until it is changed or cancelled. The release note says it plainly for the owner (his words, 2026-12-27): anyone who signs in on a tablet with the Inventory screen can undo another person's entry and close the sheet, so tick it only on the store tablet; "Never allow" keeps one person out. It lists the devices with the Inventory screen, and the roles that hold one of the five while none of their people can sign in on such a device: `docs/runbooks/inventory-screen-rights.md`, with the two queries. A tablet without the screen that receives today must get the tick first. |

### 8.5 Any item, on the screens (⚠️ New in 08 v1.4.6; the client side of §3.4)

**Pictures:** `docs/design/08e/phase-3/` (approved 2026-12-27; tablet and phone, English and Urdu). Rules of §8.3 stay.

| Row | Rule |
|---|---|
| **E3-15** Count | Prepared items stand under "Prepared items" as before; a count-only one has the tag **"Counted, no shortage calculation"** beside its count status (under the name on a phone) and, opened, why: "It has no recipe." / "Its recipe is not complete." / "Nothing in its recipe is counted daily.". It is in N of M. "Before you count" says: everything, everywhere, one total per item; after the last dish has left the kitchen, all in one go; nothing left → type 0; "Tick Estimated only if you guessed"; food you will throw away: enter it as waste, do not count it. On a closed day with `next_day_open`: "A new day has started, so this count is taken as an estimate. Next time count before Start day." |
| **E3-16** Receive, Transfer in, raw Waste | The item search lists the ticked items first, then, under "Not counted daily", `other_items`; found by the same search. A picked unticked item shows "Last delivery: Rs 150/kg, 20 Dec" (none: nothing). An unticked item is never in the count list. The unconfirmed-entry card (S1b-8) reads its received total from `other_items`; for S1b-10's advice an unticked item is never "not counted": an entry of only such items says "Enter it again today.", a mixed one adds that line for them by name. |
| **E3-17** Close sheet | "Not counted yet" is two lists: items the sheet needs (as today), and "Not counted, the sheet can still close: {names}" for count-only items. |
| **E3-18** Closed sheet: the figures | **Words** (S1a-10), with a range or a doubt: both ends `over` → "At least {low} more used …"; both `under` → "At least {the end nearer 0} less used …"; else high above 0 → "**Up to** {high} more used than the recipes say, {value of high}", high 0 or less → "Up to {low without sign} less used …" ("Used exactly …" when both are 0). "Up to" and "At least" become **"About"** with the doubt `estimated` or `incomplete_closing`, an open opening (`opening_open`), or one of the row's own reasons `estimated`, `sales_after_count`, `moves_after_count`, `cooked_partial`, `cooked_excluded`, `usage_partial`, `coverage`; without a range or a doubt the words of S1a-10 stay; a doubt without a range → "About {figure} …". Opening, Used and, in the details, the difference, "By the numbers" and the value show both ends ("15 – 20 kg", "0 – +5 kg", "OK – Over", "Rs 0 – 3,500"); the percent is left out. **Why**, one line each under the words: `opening_used_after_qty`, doubt or not, "{qty} was used after the last count, so the opening is not certain."; `opening_open` instead: "Some was used after the last count, so the opening is not certain."; `estimated` "The last count was an estimate."; `incomplete_closing` "The last sheet's closing was not complete.". `sales_after_count` now says "{qty} was used after the count." (open: "Some was used after the count."). **Three texts for the new causes**, on the row and in S1a-11's box: `baseline_cause` "A recipe, or what is counted daily, changed, so there is no difference today. The next sheet shows it." (in the box only when every row has the same cause); `cooked_excluded` "The recipe of a prepared item was removed or changed today, or the item is no longer counted."; `late_count` "Counted after the new day started.". S1a-11 reads reasons and doubts together: a doubt every row carries is said once, `used_after_count` never. |
| **E3-19** Closed sheet: what is left out | When `uncalculated` is there, a box above the rows: "**Not in this calculation**", then "Naan × 1 (no recipe)", "Green sauce 3 kg (no recipe)", "Kebab mix (not counted)" when `qty` is null, no quantity when it is 0, and "Used after the last count: Naan × 2 (no recipe)" for `dish_before`; at most six, then "Show all n"; and "What they used can show as more used on the items below. A prepared item without Count daily cannot be named here.". A row whose flag, or whose high end, is `over` adds "May be one of the items in \"Not in this calculation\".". |
| **E3-20** Owner app | The batch recipe's Publish area says: "If this item is counted daily and what it is made of changes, the next sheet shows no difference for those items. Publish batch recipes together." |

### 8.6 The reminder, on the screens (⚠️ New in 08 v1.4.7; the client side of §3.5)

Text below is English; Urdu is written with it, short everyday words. No text names a role.

| Row | Rule |
|---|---|
| **E4-6** The checklist row (T1-2, T1-3, T1-4, T1-6) | Close the day gets the row "**Inventory count**", last, by the X's `inventory_count`. Not counted > 0: amber, "{n} items not counted: {three names} +{more}. Without a count, tonight and tomorrow have no shortage check." With `needed` 0 the last sentence is left out. And, on a device with the Inventory screen, for a person who sees it, the button "**Count**". 0: green, "All {total} items are counted". `unreadable`: amber, "The count could not be checked. Look in Inventory." Absent: no row. It is not in "N to fix", does not ask for a tick, and Close stays pressable. |
| **E4-7** Read again (T1-2) | Inventory entries send no live message to the desk. So the checklist also reads again when the page becomes visible or gets the focus, every 60 s while its row is amber, and beside the close when Close is sent. These reads are the X alone, change this row only, and do not count as a read of the checklist, so a refusal of Close stays on the screen (05 QA28-4b). The close never waits for them (T1-3): the page after the close names what is left. |
| **E4-8** After the close (T1-5) | The done screen, and the read-only page of the closed day, show a card while `inventory_sheet` is there. `needed` > 0: "**{n} items not counted for {day}.** Count before the next day is started. After that, the count is only an estimate." `needed` 0: "**The sheet of {day} is not closed yet.** Everything is counted. Close the sheet to see what is short."; with a count-only item left, "{n} items not counted, the sheet can still close." in place of "Everything is counted.". null: "The sheet of {day} is not closed yet. The count could not be checked." On a device with the Inventory screen, for a person who sees it: one button, "**Count**" (`needed` > 0 or null; only with `count-inventory`) or "**Close sheet**" (`needed` 0; only with `close-daily-sheet`), so "Never allow" leaves the text without a button. The same holds for E4-6, E4-9 and E4-10. On another device: "Open Inventory on the tablet that has it." |
| **E4-8a** The way there | The button opens `#/inventory?day={business_day_id}&page=count` or `&page=close`: that day by its id, never the hub's default day, which is today once a day is open. The asked day and page are kept until the hub answers: a lost read, "Try again", focus and reconnect ask for the same id, never the default. Only a definite refusal, or a day that has a sheet by now, opens the default day; from then on the refused id is not asked for again. After the answer they leave the address. A `page` the person has no right to is the count page. The checklist's "Count" (E4-6) opens the open day the same way. Rights and the "Everyone" rule stay the Inventory screen's. A form or an Undo left open is put away, so it does not cover the count; its text is not lost (S1a-4). |
| **E4-9** Start day (T1-7) | While no day is open and `inventory_sheet` is there, a second line stands under the "Day not started" banner, on every screen that shows the banner, for a person who may start the day or who sees the Inventory screen: "Last night: {n} items not counted. Count before you start the day. After that, the count is only an estimate." or "Last night's sheet is not closed yet." (`needed` 0 or null), with E4-8's button. When two days share a date, the day's date and report number stand in place of "last night" (E4-11). **Not on Close the day (it has the card) and not on Inventory.** **Start day stays where it is and works at once.** |
| **E4-10** The next day (T1-7) | While a day is open and `inventory_sheet` is there, Manager tools home shows the same line under its title: "**The sheet of {day} is not closed.** Close it before today's, or both days have no shortage check." With `needed` > 0 it adds "{n} items not counted. A count made now is an estimate.", and E4-8's button. The Inventory screen keeps its own "Count last night's day" and "Close last night's sheet" (S1a-3). |
| **E4-11** One reader | One client hook, in the shell, reads `business-day` for E4-8 – E4-10: at sign-in, on `BusinessDayOpened` / `BusinessDayClosed`, on reconnect, when the page becomes visible, when the route changes, after an accepted `RecordCount` or `CloseDailySheet` on this device, and **every 60 s while a reminder is on the screen** (a kiosk is never hidden, and the count may be made on another tablet). A failed read keeps what was shown; nothing shown stays nothing. An older hub sends no field: no reminder. The day is named by its date, with its report number (E4-4 `z_no`) when two days share a date (05 QA14-21). |
| **E4-12** The owner's setting | Owner app, branch settings, a section "**Count at day close**" with two choices: "**Remind** — Close the day says how many items are not counted." and "**Off** — no reminder." Help: "The day can always be closed." |

### 8.7 The bill, on the screens (⚠️ New in 08 v1.4.8; the client side of §3.6)

**Pictures:** `docs/design/08e/phase-5/`, 21 – 29 (approved 2026-12-28; tablet and phone, English and Urdu). Rules of §8.3 – §8.5 stay. Text is English; Urdu is written with it, short everyday words. No text names a role.

| Row | Rule |
|---|---|
| **E5-13** Receive: a rate or an amount | Each item has quantity, unit, **Rate** (per the unit picked, "Rs per kg") and **Amount** ("Rs, whole line"). Typing one works out the other (amount = rate × quantity, rounded to a paisa; the worked-out one is shown, not stored as typed); the box typed last leads, also when quantity or unit change. In a form filled from the hub (E5-17, E5-18) **the amount leads** until a rate is typed: 152 kg for Rs 49,800 corrected to 150 kg stays Rs 49,800. Both empty: the last delivery's rate for the unit picked stands in Rate as grey text, its amount grey in Amount, and under the row "Last time: Rs 100/kg, 20 Dec". **Grey is not typed**; its box has a dashed edge. No earlier price: empty. |
| **E5-14** Receive: the bill | **One item: no bill total is asked**, its Amount is the bill ("Amount on the bill"; a grey one says "Grey is last time's amount. Type the one on the bill."); a total already typed stays shown. From two items on, under the items: "**Bill total**" (optional), then one line, which stands above Save and is always in view. Every item has a typed or a grey rate and `billCheck` says match → green "**Adds up to the bill.**", and Save sends the grey amounts too: the bill confirmed them. Different → amber "**The bill is Rs 600 more than the items. Whose rate changed?**" ("less"), and, when E5-3 allows it, the button "**Rounded by the seller: Rs 20**", which makes it a match and shows as a line that can be taken back. An item with neither rate → amber "No rate: Ginger. The others make Rs 5,000 of Rs 7,000." No bill total → "Items with an amount: Rs 6,400"; grey rates are then not saved, and the line says so: "Grey rates are not saved. Type them, or type the bill total." **Save always works.** Without a match it sends the typed amounts and the bill total only, and the saved line says "Saved. Rate not confirmed: Onions, Ginger. Add it under Deliveries." `INVENTORY_BILL_MISMATCH` → a question, "The items make Rs 7,200, the bill says Rs 7,000. Save anyway?", Go back first. |
| **E5-15** "Sure?" on a rate | `INVENTORY_LARGE_PRICE` → a dialog as S1a-13's: "**Rs 7,000 per kg. Sure?** Chicken was Rs 700 per kg last time (20 Dec)." or "Your set price is Rs 700 per kg."; "Change it" first, "Yes, Rs 7,000". Several such lines are asked one after the other. |
| **E5-16** Deliveries | The Inventory home has, under the three buttons, a row "**Deliveries**"; with receipts that miss an amount it is amber: "**3 deliveries have no bill amount**". It opens a page with two tabs, "Amount missing (3)", oldest first, and "All", newest first, 20 at a time with "Show more". One card per receipt: supplier or "No supplier name", date, who received it, its items with quantity and each amount, "No amount" or, with a bill total, "Rate not confirmed", the bill total, and who added a late amount. Button "**Add amount**", or "Change amount" when nothing is missing; and "**Undo**" when the hub says `reversible`, with the same dialog as an entry of the day. `total` 0: "Every delivery has its amount." An entry's own page and Undo ask for the receipt by `event_id`. The home's number is read with the day view; a failed read shows the row without a number. The row and its page stay when no day is open (E5-5 needs none). |
| **E5-17** Add or change an amount | A page with the receipt's items and quantities, which cannot be changed here, and E5-13's and E5-14's boxes, filled with what is stored. A note box appears when a stored amount or bill total was changed or emptied; emptied ones are asked as in E5-18. Saved: "Today's cost of Tomatoes is now Rs 160/kg.", or "Saved. Today's cost does not change." when `before` and `after` are equal for every item; closed sheets stay as they are, and the page says so when the receipt's day is not the open one: "Sheets already closed do not change." `INVENTORY_PRICE_CHANGED` → "Someone just added an amount to this delivery. Look at it again." and the page reads the receipt again; what was typed stays on every line, and on the bill total, whose stored amount did not change. It is an entry like the others (S1b-6 – S1b-8): stored before it is sent, one at a time, "Try again"; it has no day of its own, so S1b-9 and S1b-10 do not touch it. |
| **E5-18** Correcting a receipt | "Enter the correct amount" (Undo of a receipt) opens **filled with the receipt**: supplier, items, quantities, pieces, amounts and the bill total as they are now; each row remembers its old line. A row taken out, an amount or the bill total emptied → before it is sent: "**Rs 14,000 for Chicken will be gone.** Take it out?". `INVENTORY_PRICE_CHANGED` as in E5-17. When the receipt cannot be read, the form does not open and says so; Undo without a correction still works. |
| **E5-19** Close sheet, and the sheet | Close sheet lists, above its button, the deliveries of tonight's ingredients that have no amount: "**No bill amount: Chicken 90 kg (24 Dec).** Rupee values can be wrong." with "**Add amount**" (E5-17; Back returns to Close). It never stops the close. A closed row with `unpriced_qty` says under its value: "**Rupee value may be wrong: 90 kg had no bill amount.**" |
| **E5-20** The refused delivery | S1b-10's card for a **receive** of which every "Count daily" item was counted that night (and at least one was) has, under its advice, the button "**It was in last night's count: save only the bill**"; S1b-10's extra line for its other items is then left out, because the whole bill goes one way, today or with this button. The notice keeps the refused form (E5-20 needs its amounts, for whoever signs in). The button opens Receive in this form: the day in its head, "**For 24 Dec. These items are already in the count, so today's stock does not grow.**", with the refused entry's items, quantities and amounts filled in, and Save sends `counted_day_id`. Saved → the card ends, "Bill saved for 24 Dec." `item_not_counted` → "Chicken was not counted on 24 Dec. Enter it under Receive.", the form stays. It has a draft slot of its own, and S1b-9 and S1b-10 do not touch it: its day is meant to be over. |
| **E5-21** Who may correct a delivery (owner, D-9, 2026-12-28) | **Built with Phase 6 (v1.4.9), by the owner's word of 2026-12-28; until then a correction needs only what S19 asks.** "Only a person who may receive stock can correct a delivery's amount or quantity. Undo alone stays as it is today." **Hub:** `ReverseInventoryEntry` **with** a `replacement` of a `GoodsReceived` or a `StockTransferReceived` (both are entered with `receive-stock`) needs `receive-stock` of the same person, resolved as S19 resolves `close-daily-sheet`, also for the person's own entry; else `403 PERMISSION_DENIED { reason: 'may_not_receive' }`, right after S19's own-entry rule and before the day rule; nothing is written, so the entry still stands. Without a `replacement`, and for a waste, nothing changes. No statement, code, event or migration more. **Screen:** for such a person Undo of a delivery or a transfer shows the note and Undo, not "Enter the correct amount", as they have no "Add amount" (E5-5). A right taken away while the form is open: the hub's `403` in S1a's words for a missing right; the form stays and Undo alone works. |

---

### 8.8 The delivery's rate, in the owner app (⚠️ New in 08 v1.4.9; the client side of §3.7)

**Pictures:** `docs/design/08e/phase-6/`, 30 – 34 (to be approved; laptop and phone, English and Urdu). No text names a role.

| Row | Rule |
|---|---|
| **E6-15** The page | Owner app, menu group, "**Delivery prices**" (`#/delivery-prices`), one branch at a time (the branch picker of the other pages). Its nav entry has no number: the number would need a read on every page. "Up to 28 Dec, 4:10 PM", and when receipts have no amount: "2 deliveries have no bill amount and are not in here." |
| **E6-16** "Your price is different" | First part, one card per question, biggest gap in percent first, those without a set price last, by name: "**Chicken: delivery Rs 800/kg, your price Rs 700/kg**", under it supplier and date, "14% more" and, for a rate that ends, "Your price ends on 24 Jan". Buttons "**Update**" and "**Keep my price**". No price: "**No price set. Delivery Rs 800/kg**", "**Use this price**" and "Not now". A kept card is not shown and not counted. "Your prices match the deliveries." only when at least one item was compared and none is kept; some kept, none left to ask: "Nothing needs your answer. You kept your price on 2 items."; an empty list: "No delivery prices from this branch yet." `as_of: null`: "No delivery prices from this branch yet." `alert_bp` 0: "Questions are off for this branch" with the way to the setting; the second part stays. |
| **E6-17** Update | A dialog: "Food cost will use Rs 800/kg." and two choices: "**This branch, for 30 days**" (first, chosen), "**Every branch**"; under the second, E6-8's line on this branch and the other branches with empty ticks. With one branch only the choice stays, because one ends after 30 days and the other does not. Saved: "Price of Chicken is now Rs 800/kg in Gulberg, until 27 Jan." ⚠️ Lead, QA P6-06: an answer that was **lost** is not a refusal. The dialog says "No answer yet: Gulberg. It may be saved. Try again.", never "Not saved", and holds the choice; "Try again" uses the same key. Closed without an answer, the page says "No answer came for the price of Chicken. It may be saved. Look at its price before you change it again." |
| **E6-18** "What got dearer, what got cheaper" | Second part: "**Tomatoes Rs 100 → Rs 130/kg**", "30% dearer" / "cheaper", "Rs 600 more on this delivery", supplier and both dates. Another supplier: "Onion: Ali Rs 180/kg, 20 Dec. Bashir Rs 200/kg, 28 Dec." and "Different supplier". Dearer and cheaper differ by word and arrow, not by colour alone. |
| **E6-19** Dashboard | One line above the day's figures (picture 33) when the branch has questions: "**3 delivery prices need your answer**" (kept ones not counted, items without a price counted; without the right to answer: "3 delivery prices differ") → the page. Read apart from the dashboard's own reads, one branch only; when it fails there is no line. |
| **E6-20** The setting | Branch settings, beside the shortage limits: "**Ask me when a delivery's price differs by more than**" `5` %, or "Never ask". |

---

## §9. Error catalogue additions

| Code | Status | `details` | Condition |
|---|---|---|---|
| `INVENTORY_NOT_CONFIGURED` | 409 | `{}` | S2 (no key, or `buildCostInputs` returns no items; ⚠️ v0.4 N-3) |
| `INVENTORY_ITEM_NOT_TRACKED` | 422 | `{ stock_item_id, reason: 'not_a_item' \| 'not_cooked_item' \| 'not_packet' }` | S2, S8 |
| `INVENTORY_LARGE_QUANTITY` | 422 | `{ stock_item_id, qty_stock_units, max_seen }` | S19 |
| `INVENTORY_DAY_NOT_ALLOWED` | 409 | `{ business_day_id, reason: 'not_closed' \| 'has_sheet' \| 'later_sheet' \| 'other_day_open' \| 'day_open' \| 'item_not_counted', stock_item_ids? }` (⚠️ Changed by 08 v1.4.8, E5-12: the last two) (⚠️ Changed by 08 v1.4.5, S1b-5: `'other_day_open'`; ⚠️ Changed by 08d v1.0.1 (Dp-10): `'unknown'` → `404 BUSINESS_DAY_NOT_FOUND`) | S14, S19 |
| `INVENTORY_PRICE_CHANGED` | 409 | `{ event_id }` (⚠️ New in 08 v1.4.8) | E5-5, E5-8 |
| `INVENTORY_PRICE_LOST` | 409 | `{ line_nos: number[], bill_total: boolean }` (⚠️ New in 08 v1.4.8) | E5-8 |
| `INVENTORY_LARGE_PRICE` | 422 | `{ line_no, stock_item_id, display_per, reference }` (⚠️ New in 08 v1.4.8) | E5-4 |
| `INVENTORY_BILL_MISMATCH` | 422 | `{ bill_total_minor, items_total_minor, unpriced }` (⚠️ New in 08 v1.4.8) | E5-3 |
| `INVENTORY_COUNT_MISSING` | 409 | `{ stock_item_ids: string[] }` | S14 |
| `INVENTORY_MOVES_AFTER_COUNT` | 409 | `{ stock_item_ids: string[] }` | S14 |
| `INVENTORY_SHEET_CLOSED` | 409 | `{ business_day_id, current_event_id }` | S20 (reserved; 08d-3, Dp-7) |
| `INVENTORY_SHEET_NOT_FOUND` | 404 | `{ business_day_id }` | §6.9 |
| `INVENTORY_ENTRY_NOT_FOUND` | 404 | `{ event_id }` | S19 |
| `INVENTORY_ENTRY_REVERSED` | 409 | `{ event_id }` | S19 |

New reason `weigh_required` on `422 CONFIG_REFERENCE_INVALID` (S4); new reason `not_own_entry` on `403 PERMISSION_DENIED` (S19). `BUSINESS_DAY_NOT_OPEN` keeps its meaning (moves only). Appended to F §6.2 and `@pos/domain/src/errors.ts` (row F-3).

---

## §10. Tests

### 10.1 Pure (`packages/domain/src/inventory/{mwa,sheet}.test.ts`)

| # | Case |
|---|---|
| 1 | MWA: first priced receipt; weighted second; `on_hand ≤ 0` → landed; unpriced → avg unchanged; **one** `divRound` per update; max values (qty 10⁹, price 10¹⁰) stay exact as strings; packets never get an `avg` (m-3) |
| 2 | S7 via `stepItemCost`: anchor = latest non-null raw count **by business day**; later days' moves added; anchor day's moves after the count added; null count never anchors; late count (next morning) and recount re-anchor; no anchor → all moves; `pending` pruned on re-anchor |
| 2b | ⚠️ v0.3 M-4: one history with a late count, a recount, a reversed receipt and a replacement: `foldItemCost` over it = live steps (without the reversed event, replayed) = a rebuild — equal `avg_micro`, `on_hand`, `max_seen`; ⚠️ v0.4 N-1: a **priced replacement on day D written after D's count** gives the same `avg_micro`, `on_hand`, `max_seen` as the history without the typo (the replacement sits at the original's `order_seq`) |
| 3 | S3 conversion: 18.5 kg (185/10) → 18 500 g; 1.5 darjan → 18 pieces; 1/3 kg → 333 g; count 0 → 0 |
| 4 | `divRound`: 2.5 → 3, −2.5 → −3, −2.4 → −2 |
| 5 | Sheet formulas S13: actual, theoretical (sold + comp + void_waste + staff_meal), variance qty / bp / value; baseline; cooked equivalents through a stub `explodeStockItem` (paye + ghee from one PAYE-COOKED count; rice + ghee from biryani plates); one `divRound` per item |
| 6 | Flags: sign; both thresholds; theoretical 0 with a loss → pct passes; no cost → `no_cost`, `variance_flag` null; every reason incl. `usage_partial`, `sales_after_count`; `flag` = `unreliable` when any reason, detail keeps `variance_flag` |
| 7 | **⚠️ Changed by 08d v1.0.1 (Dp-5): one-day period; a skipped day → baseline; no `chain_broken`, no 8-day case.** Period: previous sheet → one day; skipped closed day → two days, `chain_broken`; 8 days → baseline (m-10); period coverage revenue-weighted, 0-revenue day weight 0 |

### 10.2 Hub commands (`apps/hub/test/inventory/*.int.test.ts`) — every §3.3 error a command can return, and a retransmit, per command (F §6.7)

| # | Case |
|---|---|
| 8 | `ReceiveGoods` happy path: event (with `business_day_id` + label), moves, cost; statements 2 + 1 + 1 + 2 × lines |
| 9 | `ReceiveGoods` each error: not configured (no key; `buildCostInputs` returns no items — ⚠️ v0.4 N-3); ⚠️ v1.0 n-b: **one malformed `items[]` element → that item's line `404`, the other items receive, day view `dropped: 1`**; **one malformed `prices[]` element → every item receives, that item's menu cost from its other rows or `null`, `dropped: 1`**; not found, not tracked, not convertible, weigh required, piece count missing / not allowed, large quantity (and accepted with `confirm_large`), no open day, duplicate item line; retransmit → one event |
| 10 | **⚠️ Changed by 08d v1.0.1 (Dp-4): + a cooked waste with `business_day_id` = yesterday (closed, no sheet) by a `close-daily-sheet` holder → lands on yesterday, then the recount; the same for a sheeted day → `409 has_sheet`; with `stage: 'raw'` → 400; without `close-daily-sheet` → 403.** `ReceiveTransfer`: packet menu cost frozen with source `menu`, no MWA; packet without price → null; ingredient → `not_packet`; each error; retransmit |
| 11 | `RecordWaste`: raw freezes cost + source; cooked freezes none; cooked guard vs the cooked item's largest count; cooked on an A-item → `not_cooked_item`; raw on PAYE-COOKED → `not_a_item`; `other` needs note; statements 2 + 1 + 3; each error; retransmit |
| 12 | **⚠️ Changed by 08d v1.0.1 (Dp-10, Dp-12): unknown day → `404 BUSINESS_DAY_NOT_FOUND`; the screen always sends the day.** `RecordCount`: null vs 0; recount supersedes; raw A-item and cooked item counts (pieces; plates); closing raw count re-anchors S7; day set frozen at the first count; count guard; each error (`has_sheet` for a store keeper, `later_sheet`, `unknown` day); retransmit |
| 13 | **⚠️ Changed by 08d v1.0.1 (Dp-7): the sheeted-day recount case → 08d-3.** `RecordCount` for last night's closed day after this morning's open → accepted; two days with **one `business_date`** → two separate count sets; manager recount on the latest sheeted day → `out_of_date` |
| 14 | **⚠️ Changed by 08d v1.0.1 (Dp-7): the sheeted-day half ("out of date (manager, latest sheet)") → 08d-3; in the pilot a reversal on a sheeted day → `409 has_sheet` for everyone.** `ReverseInventoryEntry`: own receipt reversed with replacement on yesterday after today's open → yesterday's `received` = 18 500 g, today unaffected, `avg` / `on_hand` / `max_seen` equal a history without the typo (M-2, M-4; ⚠️ v0.4 N-1: holds by construction, the replacement takes the original's `order_seq`), and yesterday's close shows **no** "after count" row; ⚠️ v0.4 n-2: a store keeper reversing someone else's entry on a sheeted day → `403 not_own_entry` (narrowing before the day rule); someone else's entry by a store keeper → `403 not_own_entry`, by a manager → accepted; waste reversed; count / sheet ids → `404`; day with sheet → `409 has_sheet` (store keeper) / out of date (manager, latest sheet); second time → `409 INVENTORY_ENTRY_REVERSED`; without `reverse-inventory-entry` → `403` before any read; replacement of the wrong shape → `400`; retransmit; statement count |
| 15 | Day view: 6 statements; default day rules; `todays_cost` source labels; `moves_after_count`; counted by; `piece_count`; `ignored_ticked`; `my_entries.reversible`; no engine read |
| 16 | **⚠️ Changed by 08d v1.0.1 (Dp-5, Dp-7, Dp-3): no chain-broken / correction cases; `cooked_partial` from `partial_items` and its empty-set fallback.** `CloseDailySheet` (08c stub): day open → `not_closed`; yesterday after today's open → closes; D−2 after D−1 sheet → `later_sheet`; missing raw or cooked count → `409`; item ticked after the first count not required; moves after count → `409`, confirm → reason; `sales_after_count` with quantity from the stub's `sold_after_count`; `usage_partial`; baseline; chain broken; settings and required set frozen; `staff_meal` column; each error; retransmit; ⚠️ v1.0 n-e: an unticked A-item closes without its count and is listed in `excluded` (`no_longer_tracked`); an unticked PAYE-COOKED → paye carries `cooked_excluded`, flag `unreliable`; n-f: a correction after re-ticking an excluded item does not require it |
| 17 | **⚠️ Changed by 08d v1.0.1 (Dp-7): moved to 08d-3 (not built in the pilot).** Correction: manager recount after the sheet → out of date → close with `supersedes` + note → new closing, **original** `unit_cost_micro` (`cost_from: 'superseded'`), history 2; wrong `supersedes` → `409 INVENTORY_SHEET_CLOSED` (O-10, M-3) |
| 18 | Two business days with one `business_date` → two sheets, two stream ids |
| 19 | **⚠️ Changed by 08 v1.4.5 (S1b-1, S1b-2; #45): the key is the device's Inventory screen, on `listed` and `everyone` alike; another's entry is refused only to a person denied `close-daily-sheet`; the store keeper with the screen closes.** Permissions: each command refused without its key; reversal: own entry with `reverse-inventory-entry` only, another's entry needs `close-daily-sheet` through `ctx.directory` (an `everyone` device refuses it); store keeper (four keys) cannot close; `close-daily-sheet` refused on an `everyone` device; roles API refuses `requires_approval` for the five (01b) |
| 20 | **⚠️ Changed by 08d v1.0.1 (Dp-9, Dp-10): device routes `/queries/daily-sheets`, `/queries/daily-sheet`; unknown day → `404 BUSINESS_DAY_NOT_FOUND`.** Report queries: list 1 statement, detail 3 statements, 62-day cap, `404 INVENTORY_SHEET_NOT_FOUND`, detail permission as list |
| 21 | Engine untouched: a full day of 08d commands leaves `EngineState` byte-identical; replay filter excludes `inventory` |
| 22 | Projection group rebuild: one `reset` + catch-up reproduces the six tables exactly, including reversed lines, replacements (`order_seq`), late counts and day sets (same fold as live, test 2b); ⚠️ v0.4 N-2: rebuild **after a tick change** keeps each past day's old required set (from `required_set`) |

### 10.3 Races (`apps/hub/test/inventory/races.int.test.ts`)

| # | Case |
|---|---|
| 23 | Two devices count the same item and day: both events land (single writer); the later `seq` wins; "counted by" shows the later |
| 24 | `CloseDailySheet` vs a late `RecordCount` by a store keeper on the same day: the writer serialises; the count after the sheet → `409 has_sheet` |
| 25 | `ReceiveGoods` vs `CloseBusinessDay`: the receipt commits on the open day or is refused `409 BUSINESS_DAY_NOT_OPEN`; never on a closed day |
| 26 | `ReverseInventoryEntry` vs `CloseDailySheet` for that day: one wins; a reversal after the sheet by a store keeper → `409 has_sheet` |
| 27 | ⚠️ v0.3 m-16: two managers close D−1 and D at once: serialised; if D closes first, D−1 → `409 later_sheet` |
| 28 | ⚠️ v0.3 m-16: reversal of a receipt vs a new receipt of the same item: serialised; final `avg` = `foldItemCost` of the committed history in `(order_seq, seq)` order (⚠️ v1.0 n-a) |

### 10.4 Cloud (`apps/cloud/test/inventory/receiving-fields.int.test.ts`)

| # | Case |
|---|---|
| 29 | Stock item PATCH: weigh on a non-`g` item refused (CHECK + `400`); piece count on a packet / piece item refused; both in the version input; `is_a_item` editable on a `prepared` item ("Count daily") |
| 30 | Branch settings via the 01b §6.10 wire: ranges; snapshot `engine_settings` carries them; hub default when absent |
| 31 | Migration on an 08b-era database: defaults false / 300 / 50 000; backfill grants the five keys to Owner + Manager by `default_key`, bumps `directory_version` once per changed tenant; **every branch's `config_version` + 1 once** (M-6); a re-run of the backfill changes nothing |
| 32 | Snapshot `inventory.items[]` carries the two fields; builder statement count unchanged (R-b); after the migration a hub receives the new body (not `not_modified`) |

### 10.5 Events and client

| # | Case |
|---|---|
| 33 | One fixture per event v1 parses; `GoodsReceived.mode` enum is v1-only; `replaces_event_id` round-trip; **`InventoryEntryReversed` has no `replacement_event_id` and `.strict()` refuses one (⚠️ Changed by 08d v1.0.1, Dp-2)**; `DailySheetClosed.period_business_day_ids` has exactly one id (Dp-5); ⚠️ v0.4 N-2 / n-3: `CountRecorded.required_set` and `DailySheetClosed.excluded` round-trip |
| 34 | Inventory screen: actions per permission; Undo on own entries (store keeper) and on all (manager); replacement form; paye receive asks kg + pieces; count blank by default with a "0" chip; cooked items in their own unit; local draft survives a sign-out; S18 labels; "Start the day first"; no engine level |
| 35 | **⚠️ Changed by 08d v1.0.1 (Dp-4, Dp-7, Dp-9): the leftover prompt = waste + recount on D in one action; no out-of-date re-close; the Close screen lists the last 14 sheets.** Close: missing raw and cooked counts listed; moves-after-count rows; `sales_after_count` text; cooked-leftover prompt; flags and reasons; `staff_meal` column; out-of-date re-close needs a note |
| 36 | Admin report list / detail; values labelled by `unit_cost_source`; corrected sheets say "costs from the first close" **⚠️ Changed by 08 v1.4.2 (G-16, AD-30):** re-pointed to the Close screen's last-14 list (15th not listed) + sheet detail, values labelled by `unit_cost_source`; "costs from the first close" → 08d-3. Built in #683. |
| 37 | ⚠️ New in 08 v1.4.4 (S1a-6): 999 g, 1 000 g → "1 kg", 18 500, 1 250 000 → "1,250 kg", 1 234 ml → "1.234 L", 0, pieces; the sheet from 100 g; entry summaries: "Paye 18500 g, Beef 500 g" → "Paye 18.5 kg, Beef 500 g"; a size inside a name and an unknown name are not changed |
| 38 | ⚠️ New in 08 v1.4.4 (S1a-3 – S1a-5, S1a-7): picker search, nothing found, an item on another line not listed, Change, the unit picked first; Back keeps a draft per action (Undo per entry, leftover per item), Cancel drops it; an unfinished leftover pair is the only prompt that opens; back to today; "N of M counted" with a 0 and a null count; Save counts off at 0; a number changed during its save stays; a bad number names its item |
| 39 | ⚠️ New in 08 v1.4.4 (S1a-8, S1a-9): saving text, all send buttons, Back and the form's fields off while a send runs; a success after the screen is gone removes the stored draft; `online` / `readsOk` false: send buttons off with the line, in a dialog too, typed text kept; a lost reply through the real read health: that form's Save stays on; one more day read on `reconnect`, none on the `readsOk` edge; ⚠️ 2026-12-26: a lost reply → exactly one more day read, the stored entry is listed, form, text and `command_id` unchanged; that read failing too → no further read, the day stays; `BusinessDayOpened` with no day shown → one read and the day appears, with a day shown → no read; an Undo that succeeds drops the kept `command_id` of a waiting form of the same kind, and its next Save is a new command under the second-entry text; an Undo of another kind, refused or unanswered → the same `command_id` |
| 40 | ⚠️ New in 08 v1.4.4 (S1a-10, S1a-11): the difference in words (more, less, none, no opening, no cost); a shared reason once, percent rounded down, the detail read once after a close and its failure; one row reliable or one item → nothing moved; `sales_after_count` and a row's own reason stay |
| 41 | ⚠️ New in 08 v1.4.4 (S1a-1, S1a-12, S1a-14): the link only with `manage-stock` at `branch`, also beside `open-business-day`; no `pos-*` / `dv__*` class or old-kit import; no "cooked" or "manager" in the screen's English texts |
| 42 | ⚠️ New in 08 v1.4.4 browser test `apps/client/e2e/08-inventory.spec.ts`, its own hub, run by one project, which sets 1280 × 800, 800 × 1280 and 390 × 844 itself, in English and Urdu; its days are made with the hub's own commands: receive, waste, count, close the sheet with real taps; every action ≥ 44 px high; Save in view (Undo's dialog at 1000 × 528 too); no sideways scroll. CI runs it (`08-` in `SET` of `tools/ci/e2e-shard.mjs`) |
| 43 | ⚠️ New in 08 v1.4.4 (2026-12-26, QA P1-32; hub): D−1 closed with no sheet, D closed with one, no day open → the default is `404 { business_day_id: null }`, 1 statement; D−1 sheeted, D closed with none → D; a day open → that day, whatever sheets there are; D−1 asked for by id → answered as before; `RecordCount` with no day in the first case → `409 later_sheet`, as #13 |
| 44 | ⚠️ New in 08 v1.4.4 (2026-12-26, S1a-15; client): commas "1,000", "1,20,000", "1,250.5" taken, "1,5", "1,00", ",100", "1,,000" refused; the item's name in the large prompt; "Other" with no note, with spaces, with a note, in all three places; sheets opened with no day; the "Used" line; pieces 2.5 refused, 0.5 dozen sent as typed, 0.5 kg of a g item taken, a prepared item in pieces 2.5 refused, one bad row among good ones named; the three `baseline` texts and the single row's |
| 45 | ⚠️ New in 08 v1.4.5 (S1b-1, S1b-2): each of the five on a device with the screen (`listed`, `everyone`) and without it, no profile, a role that holds it and one that does not, a denial, an unknown person, an admin session, a station session; every other permission resolves as before; every inventory command and query with and without the screen and with a denial; undo another person's entry; denied `close-daily-sheet` only; a `device_profile` message shows and hides the tab for a signed-in person |
| 46 | ⚠️ New in 08 v1.4.5 (S1b-5), for all three commands: the open day, another day, none open, absent, a stored command sent again after the day changed (its result), with `business_day_id` (`400`), inside a `replacement` (`400`); statement counts unchanged |
| 47 | ⚠️ New in 08 v1.4.5 (S1b-6 – S1b-8a; fake hub), for receive, transfer in and waste: the button of the waiting kind opens nothing, another kind's form typed meanwhile stays; the refused notice after a restart turns nothing off and its advice changes after the count; a late first reply after a newer entry; 426 and `HUB_NOT_PROVISIONED` keep it; 6 days old, and 5xx or 403 twice, show the list and "Checked"; the leftover's `.close.pending` survives the upgrade and its retry is the same command; a double tap is one send; two equal deliveries with the first answer lost → the second is off until the first is settled, then both exist; a confirmed large quantity, lost, restarted, tried again → one entry; 5xx, 401, 403, an unreadable reply and status 0 keep it, 409 and 422 end it; another person tries again, stored and not stored; a stored Undo after a new pairing ends as saved; a lost close; every other send button off, the leftover's too; a store that fails |
| 48 | ⚠️ New in 08 v1.4.5 (S1b-9, S1b-10): the form's day from Monday's view with Tuesday open; a day that opens under an open form, by focus, event and refusal; "Go to today"; no day open; no answer; "Try again" after the day changed, stored and not stored, and after closing time with no day open; a failed open-day read answered later turns Save on; the card's day total is the entry's day, not the shown one; for a sheeted old day and after a restart; the three advice lines and the waste ones; the leftover with no open day |
| 49 | ⚠️ New in 08 v1.4.5 (S1b-11): a lost count never sent again: stored, not stored, a newer count of another tablet, the same number counted before by the same and by another person not seen here; 25 counts with the first group lost; after "Saved" the sent fields are empty, for another person's tap too; a number changed meanwhile stays; 403 twice; a day the hub does not know |
| 50 | ⚠️ New in 08 v1.4.5 (S1b-3, S1b-4): the device forms' line with and without the tick; the roles editor's five rows without a control, stored grants sent back unchanged, the summary; the browser test's Inventory steps with a lost reply and the card, three sizes, English and Urdu |
| 51 | ⚠️ New in 08 v1.4.6 (E3-1 – E3-4): a ticked item with no recipe, with an incomplete one, with only unticked ingredients: tracked, its reason, count and waste taken, in the day set; the sheet closes with and without its count, and with a waste after it, and no A-item gets `cooked_partial` or `cooked_excluded` from it; a linked item with a missing yield still marks the right A-item. |
| 52 | ⚠️ New in 08 v1.4.6 (E3-3, E3-5; F-54): recipe archived, swapped to an unticked and to a ticked ingredient between the count and the sheet, also published, counted and swapped on one day with the set frozen before the publish: never `over`; unticked during the day; events without the new fields. |
| 53 | ⚠️ New in 08 v1.4.6 (E3-6): overnight with 10 kg on hand: recipe published, archived, swapped, yield filled in; each with a final count of 10 kg and of 0: `baseline`, the day after normal; no change and 10 kg stolen: `over`; a previous sheet without the field; unticked when the set froze, ticked again and not counted since: `baseline`; counted since: in the closing as last night, normal; ticked after the day's first count, then counted: in the closing, `baseline`, never `over`; the first sheet ever: no `baseline_cause`. |
| 54 | ⚠️ New in 08 v1.4.6 (E3-8, E3-9): used after the count as sold, comped, wastage, staff meal: nothing missing → `unreliable`, 0 to 5 kg; 10 kg theft → `over`, 10 kg; below the limits → `ok`; 5 kg by day and a 5 kg staff meal after the count → that day `unreliable`; served before and entered after the count; low never below 0; a missing yield after the count → open; three nights running keep the figure; a real loss with sales after both counts: "About", never "Up to"; open with a known quantity too: "About", never "At least"; no cost. |
| 55 | ⚠️ New in 08 v1.4.6 (E3-7; F-64, F-72): the leftover action, repeated, and with its waste corrected later: the first count's time; a sale between the raw and the prepared count; one prepared item counted at 16:00 and 20 kg stolen. |
| 56 | ⚠️ New in 08 v1.4.6 (E3-9; F-48, F-63): the previous row `estimated` (10 kg too high; too low with a theft), `cooked_partial`, `cooked_excluded`, `moves_after_count`: figures kept, `unreliable`, one day only. |
| 57 | ⚠️ New in 08 v1.4.6 (E3-10; F-49): last night counted after today opened, with a sale or a receipt before it: `estimated`, today `unreliable`; before Start day: normal; the leftover action after today's first sales: no `estimated`. |
| 58 | ⚠️ New in 08 v1.4.6 (E3-11): a dish without a recipe, one whose part has none, an option without one: sold, comped, voided as wastage and as staff meal, a deal part, a dish by weight, at 100 % and 99 %; the delivery charge: never listed; a missing price: not listed; `dish_before`; a prepared item without a recipe tonight and tomorrow, not counted, wasted, unticked since. |
| 59 | ⚠️ New in 08 v1.4.6 (E3-2, E3-13): receive, transfer and waste an unticked item: stored, menu cost, the sheet unchanged; ticked the next day: `baseline`, no false difference; a prepared item on a raw line refused. |
| 60 | ⚠️ New in 08 v1.4.6 (E3-14): every history of T0-9: 18 weeks unticked then ticked; a new item bought on the day of its first count, and the day before; first count after 20 receipts; a pause of weeks; the 1 kg top-up (same day, same week, 10 days before, after 9 days with the branch closed): about Rs 703; a corrected older receipt; a day counted late; a unit change; the guard still asks. **Random histories: live = recompute = rebuild = the correction's result**. |
| 61 | ⚠️ New in 08 v1.4.6 (E3-12): the day view: `count_only`, `other_items` with the last delivery (corrected, reversed, unpriced, another unit), `next_day_open`; 7 statements; 200 items: size recorded. |
| 62 | ⚠️ New in 08 v1.4.6 the generic fixture (R1): one parameterised test, count → sale → waste → close, for three unrelated menus: grams (marinated meat from meat, yoghurt and a packet), pieces (a patty, 50 per batch, in a burger), millilitres (a syrup, 5 000 ml per batch, in a drink). |
| 63 | ⚠️ New in 08 v1.4.6 (E3-15 – E3-19; client): the tag and its why; N of M; the late-count line; the two lists of the Close sheet; both picker groups and the last delivery; the card's advice for unticked items; every wording of E3-18, English and Urdu; the box, its "Show all", and the line on `over` rows. |
| 64 | ⚠️ New in 08 v1.4.6 (E3-15 – E3-20; browser): at 1280 × 800, 800 × 1280 and 390 × 844, English and Urdu: receive an unticked item, count a count-only one, close, read the range and the box; 200 items in the picker; the owner app's line. |
| 65 | ⚠️ New in 08 v1.4.6 (owner D-8, C17, §6.6; hub): Rs 1,900 of food with full recipes + Rs 150 delivery charge → 10 000 on the sheet, no `coverage` reason, on Food cost and in the owner view's day, which carry the same `revenue_minor` and FC % as before (Rs 2,050 in it); with a dish without a recipe beside it the percentage is of the food alone; only a charge → 10 000; `uncovered_top` without the charge, its `items[]` row unchanged; the charge returned (credit) → no effect; no charge item in the config → as before; statement counts unchanged |
| 66 | ⚠️ New in 08 v1.4.7 (E4-2; hub, pure): frozen set and none; 0 and 2 missing; a count of 0; a null count; a count in another unit; an item unticked or archived after the first count; a count-only item missing (`needed` 0); an empty set. |
| 67 | ⚠️ New in 08 v1.4.7 (E4-1, E4-3; hub): setting `off`, absent, unknown value × configured or not; a person without any inventory right reads the row; names at most three, no cost; an item counted between two reads; a reader that throws, and a key of which no item could be read → `unreadable`, the X answers 200; statement count of the X + 1, and + 0 when absent; the day's set is not written by the read. |
| 68 | ⚠️ New in 08 v1.4.7 (E4-4; hub): just closed; a day open after it; the sheet closed → absent; only an older day without a sheet → absent; two days with one date; the first day ever; a closed day never counted, with no earlier set or sheet → named; `off`; not configured; + 1 statement; any device session. |
| 69 | ⚠️ New in 08 v1.4.7 (E4-6 – E4-11; client): each state of the row and of the cards, with and without the Inventory screen; the row is not in "N to fix"; read again on focus, every 60 s while amber and beside Close, which never waits and whose refusal stays on the screen; no button for a person with "Never allow"; the reminder goes after a count or a close on this device, and on another within 60 s; `needed` 0 with a count-only item left; the button opens that day by its id, a refused id the default, a lost read the same id again; never twice on a page; Start day works at once; an older hub shows nothing; English and Urdu. |
| 70 | ⚠️ New in 08 v1.4.7 (E4-1, E4-12; cloud and owner app): the column and its default, PATCH `off` and `warn`, any other value `400`, the snapshot carries it, a branch without the key reads `warn`. |
| 71 | ⚠️ New in 08 v1.4.7 (E4-6 – E4-10; browser): three sizes, English and Urdu: two items not counted → the row → count one on another device → the row says one → close → the card → count and close the sheet → the card is gone; the next evening without a count: Start day with the reminder, then the card on Manager tools home. |
| 72 | ⚠️ New in 08 v1.4.8 (E5-3; pure): `billCheck`: exact, Rs 1 per line at the edge and past it, rounded at Rs 100, Rs 101, over 2 %, with an unpriced line, without a total, one unpriced line below, at and above the total, no total, 1 and 20 lines, greatest values. |
| 73 | ⚠️ New in 08 v1.4.8 (E5-2, E5-4; hub): receive with a match, open, different asked and confirmed; 700 typed as 7,000 against the last delivery, the set price, both, neither; exactly 50 % and just past, up and down; an expired market rate; the last delivery in another unit; g, ml, piece and a crate; an old set price with an agreeing last delivery asks nothing; statements + 1. |
| 74 | ⚠️ New in 08 v1.4.8 (E5-5, E5-6; hub): after the sheet closed: average moves, sheet bytes, waste cost and `OrderCosted` same; an old receipt after newer ones = priced on its day; a restart start that moves; an unticked item, a packet; no open day; unknown receipt, a waste's id, unknown line, line twice, reversed; a changed amount without a note; an amount and a bill total taken away, on a sheeted day too; a retransmit; rebuild = live; statement pins. |
| 75 | ⚠️ New in 08 v1.4.8 (E5-5; races): two people price one line; two price two lines (the second is told); price ∥ reversal; price ∥ correction; price ∥ close. |
| 76 | ⚠️ New in 08 v1.4.8 (E5-8; hub): only the weight corrected keeps amount and total; the item changed; a row taken out; an amount emptied, asked and confirmed; the bill total emptied; a stale form; no `from_line_no` at all → refused; an unpriced receipt from an older screen → taken; untouched line asks no rate question, a changed one does; a second correction. |
| 77 | ⚠️ New in 08 v1.4.8 (E5-9): Monday unpriced on Tuesday's sheet, also after a priced delivery on Tuesday; gone with the amount, with the reversal, on an empty stock, after a restart; menu cost → no note; rebuild = live. |
| 78 | ⚠️ New in 08 v1.4.8 (E5-10, E5-11; hub): oldest first, second page, a tie on the day, gone when priced or reversed; `all`; `amount_minor` in each case; a reader without the five → 403; one by `event_id`, priced, reversed, unknown; 3 statements with 1 and 50 receipts; the last delivery is never the receipt itself; free text not in a hash. |
| 79 | ⚠️ New in 08 v1.4.8 (E5-12; hub): no sheet yet: that day's `received`, no recount asked, average = typed on the day; with a sheet: sheet bytes same, today's `received` and tomorrow's opening same; the day before counted after this day opened (5 kg at Rs 700 + 20 kg at Rs 1,000 → Rs 940); an older closed day; a ticked item without a count, an unticked one; open, unknown; with both ids; before Start day; undo before the sheet, after a sheet that holds it (refused), after one that does not, and with a later day's sheet and none of its own (taken); a correction to another item keeps the place; first count night, two items in one batch; rebuild = live. |
| 80 | ⚠️ New in 08 v1.4.8 (E5-13 – E5-20; client): rate leads, amount leads, quantity and unit changed after; grey is never sent without a match; match, one correction, rounding taken back, no rate; every dialog; each saved line; the lost answer of `PriceReceipt` and its "Try again"; the filled correction; the refused card's bill. |
| 81 | ⚠️ New in 08 v1.4.8 (events): fixtures of `ReceiptPriced` v1 and of `GoodsReceived` with and without the new fields; a v1.4.7 store folds the same. |
| 82 | ⚠️ New in 08 v1.4.8 (browser): three sizes, English and Urdu: a bill of three items that matches after one rate; one that does not, then completed under Deliveries after the sheet closed; "Sure?"; a corrected weight keeps the amount; the close page's "Add amount". Every action ≥ 44 px. |
| 82a | ⚠️ New in 08 v1.4.8 (E5-21, D-9): hub: denied `receive-stock`: a correction of a receipt and of a transfer → `403 may_not_receive`, own entry too, and no event is written; Undo alone of the same entries works; a waste correction works; allowed → as before; without the undo right the pipeline's `403` comes first. Client: no "Enter the correct amount" for that person on a delivery or a transfer, still there on a waste, and there for everyone who may receive. |
| 83 | ⚠️ New in 08 v1.4.9 (E6-2; pure and hub): the pick of newest and before: same supplier, another in between, none, names with other case and spaces, no name against no name and a name against none (never the same); reversed, unpriced, replaced and `already_counted` lines; an old bill priced late; another stock unit; a packet; a prepared item absent. Names: "Ali 0300-1234567" → "Ali", only a number → none, "0300/123/4567" and Urdu digits cut, 61 characters. |
| 84 | ⚠️ New in 08 v1.4.9 (E6-3; hub): only the newest session's document has the list; the day before loses it when a new day opens; no open day; a broken list leaves the day's document whole; same figures → same hash; nothing new → no read of receipts; the 200-line stop. `test:perf`: three years of lines (48 a day), within 07 P1. |
| 85 | ⚠️ New in 08 v1.4.9 (E6-2; contract): the strict schema with and without the list; a document of a v1.4.8 hub. |
| 86 | ⚠️ New in 08 v1.4.9 (E6-5; pure): exactly 5 % and just above, up and down; g, ml, piece, a crate; 7.5 paisa set as 8 → silent, 0.6 paisa → no Update; no price; expired rate; 0 = off; amounts of 10¹⁰. |
| 87 | ⚠️ New in 08 v1.4.9 (E6-4; cloud): the newest visible document, two sessions on a date, an earlier generation (`earlier_hub`), a document without the key (`as_of: null`); archived, unknown and re-united items skipped; a branch-limited owner; another tenant's branch; 6 statements for 1 and 200 items. |
| 88 | ⚠️ New in 08 v1.4.9 (E6-10; cloud): Keep, then: same read → silent; new delivery, corrected amount, new price, rate ended → asks; a rate set and ended after the Keep, the same old price back → asks; unknown item and foreign price `404`; its audit row; a branch's own kept rate stays silent after a new every-branch price; no price kept, then set; twice the same PUT; branch-limited `403`; another branch untouched. |
| 89 | ⚠️ New in 08 v1.4.9 (E6-7 – E6-9; cloud): Update for branch A leaves B; ends after 720 hours and asks again; an every-branch price names the branches it does not reach; two overlapping rates → the latest end; the branch looked at, with its own rate, changes too; no names without the tenant right. |
| 90 | ⚠️ New in 08 v1.4.9 (E6-12): percent, effect and order; another supplier has no percent; equal rates absent; day 30 and day 31. |
| 91 | ⚠️ New in 08 v1.4.9 (E6-15 – E6-20; client): each card, both choices, one branch fails and is tried again, no buttons without the right, the dashboard line and its failed read, English and Urdu. |
| 92 | ⚠️ New in 08 v1.4.9 (E6-6; migration and settings): default 500, 0 and 5 000, out of range `400`; the snapshot has no new key. |

**⚠️ Changed by 08 v1.4.4:** expected texts of #34 – #36 follow S1a-6, S1a-7, S1a-10 and S1a-14, their preselected unit and way of picking an item follow S1a-5, and their way to a form or the close page follows S1a-3; no other assertion of them changes. **⚠️ 2026-12-26:** in #15 the default-day case with a later sheet follows §6.6 (P1-32) and opens that day by its id for its other assertions.

### 10.6 Acceptance

| Source | Check | Test |
|---|---|---|
| 08-g0 §3.12 daily sheet | receive, transfer, waste, count, close | 8–17 |
| D3 MWA from receipts only | S6, S7 | 1, 2, 2b, 8 |
| §4 not counted ≠ 0; all A-items (and ticked cooked items) to close | S9, S14 | 12, 16 |
| §4 weight + count on paye | S4 | 9 |
| §4 voided prepared food → waste; D12 staff meals = usage | via 08c | 16 (stub) |
| R39 (b) thresholds 3 % AND Rs 500 | S13, S16 | 6, 16, 30 |
| C3 engine never sees inventory | S1, S10 | 21 |
| R39 (c) fallback | close never blocks day close; next-morning close | 13, 16, 25 |
| O-3 / O-8 typo correction, own entry | S19 | 14, 19 |
| O-9 ticked cooked items in their own unit | S2, S10 | 12, 16 |
| O-10 correction keeps costs | S20 | 17 |
| O-11 sales after count | S13 | 16, 35 |

---

## §11. Build order

**08d-1** (after 08a and 08b are merged):
1. Foundation F-1 (`envelope.ts` stream enum) + §9 codes in `errors.ts` — typecheck + schema test.
2. Event schemas `packages/events/src/events/inventory/*.v1.ts` + six fixtures + `TodaysCostWire` — test 33.
3. Pure `packages/domain/src/inventory/{mwa,sheet}.ts` (`divRound`, `stepItemCost`, `foldItemCost`, S13) — tests 1–7, 2b.
4. 01b B-1 permissions (five, allowed-only, defaults) + B-2 settings wire; 05a D-1 screen key + listed-only — tests 19 (part), screens test.
5. Cloud migration (fields, settings, backfill, release bump) + 01c C-1 + 01a A-1 + snapshot fields on 08b's `inventory.items[]` — tests 29–32.
6. Hub migration + projection group (`apps/hub/src/inventory/projections/`) — test 22.
7. `apps/hub/src/inventory/{items,cost}.ts` (S2 sets, day-set freeze, `todaysCost`, S19 guard) — tests 8 (part), 15 (part).
8. Commands `receive-goods`, `receive-transfer`, `record-waste` — tests 8–11, 25.
9. `record-count` — tests 12, 13, 23.
10. `reverse-inventory-entry` (own-entry rule, replacement, recompute) — tests 14, 26, 28.
11. Query `inventory-day` — tests 15, 21.
12. Client Inventory screen (receive / transfer / waste / count / undo) — test 34.

**08d-2** (after 08c is merged):
13. `close-daily-sheet` (first close only; ⚠️ Changed by 08d v1.0.1, Dp-7: correction → 08d-3) with 08c's `theoreticalUsage` — tests 16, 18, 24, 27.
14. Report queries — test 20.
15. Client close + the Close screen's sheet list (⚠️ Changed by 08d v1.0.1, Dp-9: no admin report pages) — tests 35, 36.

15 tasks, 6 commands + 3 queries (plus 3 cloud changes): inside the size budget.

---

## §12. Definition of Done, checklist, open questions, deferred

### 12.1 Definition of Done
- Tests 1–36 and 2b green **except those Dp-7 moves to 08d-3** (17 and the sheeted-day halves of 13, 14, 24, 26; ⚠️ Changed by 08d v1.0.1); no engine test edited; test 21 proves the engine untouched.
- One week on the pilot hub with the paper sheet in parallel (drill 3): system and paper agree on every A-item's actual usage.
- Every §4.5 row applied with markers; 08b's text carries R-b; 08c's carries R-c.

### 12.2 Endpoint checklist

| § | Command / query | Codes |
|---|---|---|
| 6.1 | ReceiveGoods | 200, 400, 403, 404, 409, 422 |
| 6.2 | ReceiveTransfer | 200, 400, 403, 404, 409, 422 |
| 6.3 | RecordWaste | 200, 400, 403, 404, 409, 422 |
| 6.4 | RecordCount | 200, 400, 403, 404, 409, 422 |
| 6.5 | ReverseInventoryEntry | 200, 400, 403, 404, 409, 422 (⚠️ v0.3 m-18: replacement checks) |
| 6.6 | inventory-day | 200, 400, 403, 409 |
| 6.7 | CloseDailySheet | 200, 400, 403, 409 |
| 6.8 | daily-sheets list | 200, 400, 403, 409 |
| 6.9 | daily-sheets detail | 200, 403, 404, 409 |

### 12.3 Open questions

| # | Question | Answer / default |
|---|---|---|
| OQ-1 | MWA `on_hand` rule (S7) | **(a) count-anchored**, by business day, one fold (v0.3) |
| OQ-2 | Cooked items counted on the sheet, engine keeps its own level (S10) | Separate; no engine hint (O-7) |
| OQ-3 | Cooked waste on the sheet does not reduce the engine's pre-cooked level | OK (kitchen uses `SetPrecookedStock`) |
| OQ-4 | Who fills, who closes (⚠️ Changed by 08d v1.0.1, Dp-7: no correction after the sheet in the pilot) | Store keeper fills and undoes his own entries; manager closes, undoes any entry, corrects after the sheet (O-8). No default store-keeper role exists: the owner creates it (⚠️ v0.4 n-1, OQ-11) |
| OQ-5 | Final A-item list (paye, beef, ghee, anday, packets) — chanay, atta? | The five |
| OQ-6 | Drill 3 (one paper week) before or in parallel with the first system week? | In parallel |
| OQ-7 | Migration numbers (⚠️ Changed by 08d v1.0.1, Dp-1: next free at PR time; was cloud `0020`, hub `0028`) | Recheck at build |
| OQ-8 | **Answered (owner 2026-11-23 22:13):** O-1 – O-7 | Applied (v0.2) |
| OQ-9 | **Answered (owner 2026-11-23 23:15–23:45):** O-8 own-entry reversal; O-9 ticked cooked items in their own unit (PAYE-COOKED; biryani / pulao by tick); O-10 corrections keep the original costs; O-11 `sales_after_count` flag with the quantity | Applied (v0.3) |
| OQ-10 | New: should biryani / pulao be ticked for the pilot? Ticking makes their plates a required nightly count; unticked, the ghee in a leftover biryani reads as used (small) | Not ticked (PAYE-COOKED only) until drill 3 shows the count is quick |
| OQ-11 | ⚠️ v0.4 n-1, new: who receives the dawn paye delivery? Whoever records entries should be able to undo **their own** — confirm the rule "a role with `receive-stock`, `record-waste` or `count-inventory` also gets `reverse-inventory-entry` (Undo own entries), ticked together; the owner may untick it" (⚠️ v1.0 n-d) | **Answered with the approval (owner 2026-11-24): that rule.** The owner creates a "Store keeper" role with the four keys; if Cook / Cashier receives deliveries, their role gets `receive-stock` and the Undo key comes with it |

### 12.4 Deferred until needed

| Item | Why not now |
|---|---|
| `default_purchase_unit` | O-7: the device remembers the last unit |
| `opening_seed` | O-5: first sheet is a baseline |
| Engine level beside the cooked count | O-7: defeats a blind count |
| Transfer of raw stock from another branch; `lot_code` | O-7 / m-19: one pilot branch; CK lots are POST |
| `shelf_life_days` | No pilot reader |
| Receipt photos | No hub media store |
| `supplier_delivery`, `cash_purchase`, `night_drop`, blind receiving, landed cost, discrepancies | 08-g0 §5 POST |
| `StockTransferDispatched`, transfer discrepancy, `transfer_out` | Needs 06 sync; no pilot case |
| Count sessions, spot counts, store / kitchen split | POST |
| Counting an item that is not ticked | R39 (b): the owner chooses (⚠️ 08 v1.4.6: it can be received and wasted, E3-2) |
| Re-pricing a corrected sheet at today's cost | O-10: corrections keep the first close's costs |
| Cloud copy of the sheet / owner-app report | Needs 06 sync; 07 |
| Variance × shift roster | POST |
| ⚠️ Owner idea (2026-11-26, not in force): **leftover cooked stock carries to the next day** marked "from yesterday"; the order-taker and takeaway screens show a **"sell these first"** list so it sells before it spoils | A later 08 slice, after the 02b-TK pilot; Tier 1 only keeps a waiting pickup order's reservation over the day close (03a PK-10, ruling DC-1) |
