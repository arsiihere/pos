# 08d A-item daily sheet — build board

Plan: `08d-plan.md` (Plan v1.1 box wins). Spec: `docs/specs/08_Inventory_Costing_Spec_v1.4.md` **Part D** (= 08d v1.0 + v1.0.1 patch Dp-1 – Dp-23; unchanged in 08 v1.4.1, PR #662), Part C §4.2–§4.4 (R-c `theoreticalUsage`), Part B P-5. Integration branch: **`module-08d-2`** (see Gates). Only the integrator (orchestrator session) edits this file.

> **Status (owner summary, newest first):**
> - 2026-12-09: **merged** cl1 #665, cl2 #667, h1 #666, h2 #669, u0 #668, h3 #670 (all rebase, gate green). h4 PR next. h5, h6, t1, u1, c1, c2, c3, t2 built and reviewed (fixes in); u2 waits for u1 (close sits on the same screen). Owner rulings G-12 – G-16.
> - 2026-12-09: **Phase 0 merged (PR #663, rebase, gate green).** cl1 PR next; h3 / h4 built and reviewed. Owner rulings G-10, G-11.
> - 2026-12-09: Phase 0 PR opened (P0.2–P0.6 + G-1/G-2 out-of-row + G-6/G-7 amends). cl1, h1, h2 built and reviewed, stacked on it; cl2 in progress. Owner rulings G-1 – G-9 below.
> - 2026-12-09: `module-08d-2` created at `origin/module-08c` @ `2b6c2281` (08c + module-02b-tk @ `7002cb18`). `origin/module-08d` (@ `48e67696`) sits on an older `module-02b-tk` base, so per the owner's instruction a new name was taken (no force push). Phase 0 started.

## Gates

| Check | State |
|---|---|
| Base | `origin/module-08c` @ `2b6c2281` → `module-08d-2` (owner 2026-12-09); main, module-02b-tk, module-08c, module-08d untouched |
| **08d-2 plan gate** ("08c merged", box item 12) | **met by this base** (08c built on it, `theoreticalUsage`, `partial_items`); 08d-2 is BUILT here. **Pilot switch-on:** 08d-2 goes on at the pilot only after the **Z2 perf** row passes: `theoreticalUsage` ≤ 50 ms on the owner's laptop (Part C C19, Dp-5) |
| Hub migration number | last `0042_sale_cost.sql` → **0043** (re-check at PR time) |
| Cloud migration number | last `0028_comp_chips_meal_people.sql` → **0029** (re-check at PR time) |
| Spec numbers taken | 02b v1.0.49 / v1.0.50 / v1.0.51, 05 v1.0.74 / v1.0.75, 00 v1.17, 01a v2.16, 01b v1.18, 01c v1.6, Foundation v1.18. Part D §4.5 rows applied at approval are not re-applied |
| Shared from 08c (imported, not copied) | `partial_items` + `CostItem` flags (costing.ts), memo `inventory/inputs.ts`, `divRound` (sale-cost.ts), `BUSINESS_DAY_NOT_FOUND`, `theoreticalUsage` (usage.ts) |
| Known pre-existing e2e flakes | G-4 QA6-33, G-5 CR-3/CR-8, G-6 `02b-tk-qa4.spec.ts:128` (08c board): one fresh run (real commit), red again → stop + report |
| New flake **F-1** (2026-12-09, t1 PR #674) | `test client + packages (2/2)`: all 282 files / 2967 tests passed, then vitest exit 1 on an unhandled `ReferenceError: window is not defined` (react-dom scheduler) from `apps/client/src/features/staff/orders/order-screen/held-round.test.tsx` (owner 02b / 01d; untouched by 08d). Plain `module-08d-2` @ `73ce0b7d`: that file alone 15/15 green, no error → load-dependent teardown race (a render scheduled after the jsdom env is torn down). Owner: log + one fresh run (real commit); red again → stop + report. No test change |

## P0.0 gap sweep

29 items ✓ (match Part D / 08c as built: `theoreticalUsage` R-c 3 statements, `partial_items`, `CostItem` flags, `divRound`, `BUSINESS_DAY_NOT_FOUND`, memo `inputs.ts`, registry, meters, 08c test kit), 7 AD (AD-1 – AD-7 below), 1 STOP (→ G-1). Base spec versions are newer than Dp-1 lists (Foundation v1.18, 00 v1.17, 01a v2.16, 01b v1.18, 01c v1.6, 02b v1.0.51, 05 v1.0.75, 05a v1.0.12); registry `HANDLER_CHECKED_COMMANDS` at :37 not :36.

## Gaps that need the owner (G)

| # | Gap | Options | Ruling |
|---|---|---|---|
| G-1 | 05a caps a device at 6 screens; `inventory` is the 7th key | (a) keep 6 / (b) cap = `SCREEN_KEYS.length` | **(b)**, + one repo sweep; error code / shape unchanged, message "1–7". No spec states 6 as a rule (grep) → AD-9 |
| G-2 | P0.5's 5 permissions + screen key break client compile and pinned lists outside the rows | allow forced edits in Phase 0 / stop | **Allow** (1-line forced edits, `[08d P0.5]` comments) → AD-10 |
| G-3 | cl1 migration shifts 13 older migration pins; builder lacks 2 engine_settings keys | allow + move builder keys into cl1 / … | **Allow + move fixes into cl1** → AD-11 |
| G-4 | h1 breaks 21 hub pins (+1 checkpoint UPDATE, rewind, wiring) | allow in h1 / stop | **Allow**: every pin exactly +1 with comment; rewinds only 0043 + user_version 43; wiring only the new projection → AD-12 |
| G-5 | §6.4 statement line gives no cost upsert to cooked counts; S19/§5.2 need cooked `max_seen` | (a) upsert like raw / (b) guard reads history | **(a)**, same pattern as raw; live = recompute = rebuild pinned → AD-13 |
| G-6 | the projection read item kind from the current config (boot catch-up runs before config) | (a) fold ignores kind / (b) kind on event / (c) refuse priced packets | **(a)**; cooked from the day's frozen set → AD-14 |
| G-7 | `stock_unit` can change (untick → change → retick, or kind change) and mix units in the fold | (b) freeze `stock_unit` on event lines / (a) / (c) | **(b)**: required on every inventory event line; fold restarts on a unit change; sheet → `baseline` (existing state, no new UI); Dp-20 widened to before OR after → AD-15 |
| G-8 | cl2: 08a's own `STOCK_ITEM_COLUMNS` (cloud `inventory/repository.ts:40`) lacks the 2 new columns → detail GET 500 | allow 1 line / stop | **Allow** → AD-16 |
| G-10 | the fold sees a unit change only when a step arrives in the new unit (config change is not an event) | (a) step-seen + read guard / (b) config-change floor | **(a)**: every read compares the fold's `stock_unit` with the item's current unit; mismatch → no history (menu cost, sheet baseline); `stateForUnit` → AD-20 |
| G-11 | a count with no `business_day_id` when no day exists (or every day has a sheet): spec silent | keep 404 `{business_day_id: null}` / `BUSINESS_DAY_NOT_OPEN` | **keep 404 `{null}`**: Dp-10 also covers "no day to count on" → AD-21 |
| G-9 | Dp-20 / 01c C-2 breaks 08a #29, 08a #13, 08b #22 (change an A-item's unit on purpose) | (a) untick first / (b) expect 422 | **(a)** → AD-16 |

| G-12 | h5 measured handler = 2 + 2 × affected items; §6.5 line says 3 + 2 × replacement items (its own script names 2 fixed reads) | (a) as built + spec-line AD / (b) match the line | **(a)** → AD-27 |
| G-13 | `hashOmit` can't name a path through a union, so the reversal's replacement free text was hashed (00 H-4) | (a) registry walks unions / (b) accept exception | **(a)** → AD-27 |
| G-14 | roles editor "Undo own entries" placement + tick-with-first (S15, B-1, n-1) has no plan row | add to u0 / later | **add to u0** (RoleEditor.tsx out of row) → AD-28 |
| G-15 | §8.1 / #34: a manager sees Undo on every entry, but §6.6 `my_entries` lists only the caller's | (a) `my_entries` = all for a close-daily-sheet holder / (b) new field / (c) drop for pilot | **(a)**: same field and shape, 6 statements, names from the in-memory directory; h5 confirmed to allow own or close-daily-sheet → AD-29 |
| G-16 | #36 targets the admin report, dropped by Dp-9 (and corrections by Dp-7) | (a) re-point to the Close screen list + detail / (b) move to 08d-3 | **(a)**: list of last 14 (15th not listed) + detail values = sheet, labelled by `unit_cost_source` (S18 + Dp-9); "costs from the first close" → 08d-3 list → AD-30 |

## As-built decisions (AD)

| # | Gap | Ruling applied | Task |
|---|---|---|---|
| AD-1 | domain `Unit` vs string | narrowed at the boundary; Dp-16 adapter `unit_row_id = name`, `base_unit = item.stock_unit`, `created_at = 0` | h2 |
| AD-2 | pg returns BIGINT as string | `Number()` / `::int` on `inventory_variance_value_minor` reads | cl1 |
| AD-3 | `QueryDef` has no permission field | the handler checks `close-daily-sheet` OR `view-reports` via `ctx.directory` (`requireViewReports` pattern) | c2 |
| AD-4 | `EngineState.business_day` has no id | one read for the open day id | h3–h6 |
| AD-5 | client `screenHeld` / `SCREEN_ROUTE` need `inventory` | case added; `/inventory` falls to Inbox until u1 | P0.5 (G-2) |
| AD-6 | V4 `engine_settings` strips unknown keys | keys added at `config.ts:339` | P0.5 |
| AD-7 | file-name collisions (cloud `migration.int.test.ts`, `fixtures.ts`, hub `fixtures/`) | `receiving-migration.int.test.ts`; `test/inventory/fixtures/sheet.ts` | cl1, P0.6 |
| AD-8 | `chain_broken` in §5.3 vs Dp-5 "goes" | dropped from `DailySheetClosed` reasons (Dp-5 wins); 08d-3 would need v2 | P0.3 |
| AD-9 | G-1 | `set-device-profile.ts` (zod + `validate()` cap/message), `approve-pairing-request.ts` → `SCREEN_KEYS.length`; test `[08d G-1]`. Cross-spec: 00 / 01d / 05a "1–6 screens" → 1–7 | P0.5 oor |
| AD-10 | G-2 | en/ur `perm.*` + `alerts.screen.inventory`; screens.ts route/held/fallback; DeviceList group; Forms.test; hub `counter.int.test` LISTED_ONLY; events `alert-raised-v6.test` slice; `approve-pairing-request-v2.int.test.ts:458`. AlertRaised v6 screen enum widened by the key; `COUNTER_SCREEN_KEYS` includes inventory | P0.5 oor |
| AD-11 | G-3 | 13 older cloud migration pins (config_version / directory_version +1, 5 grants, last file 0029); staff-roles `repository.ts` `Number()`; builder `selectEngineSettings` + item fields moved into cl1 (builder 29 statements); B-2 settings keys moved from P0.5 to cl1 (08c AD-20 pattern) | cl1 |
| AD-12 | G-4 | +1 checkpoint UPDATE (Dp-13, 08c AD-35) in alerts/deeplink-copy, deeplink-counts, downgraded-raise, auth/device-waiting, tables/call-waiter, inventory/z1-gaps-submit; 11 rewind tests (0043 undo, user_version 43); kds/wiring. Cross-spec: 01d alerts, 00 auth, 02a tables statement pins +1 | h1 |
| AD-13 | G-5 | §6.4 statement line correction: a cooked count also upserts the cooked item's cost row (`max_seen`), same as raw (count 4 statements) | h1 |
| AD-14 | G-6 | fold reads no kind (`FoldOptions` removed); a packet's priced receipt moves avg; "a packet's cost is always menu" decided at read time (todaysCost / sheet / screen) from the applied config. **Edge:** a packet re-kinded to raw → the old receipts' avg is used from then on. Cooked vs raw count from the day's frozen `inventory_day_sets`. Test 1 renamed | P0.4, h1, h2 |
| AD-15 | G-7 | §5.3: `stock_unit` REQUIRED on GoodsReceived / StockTransferReceived lines, WasteRecorded, CountRecorded, DailySheetClosed items; fold `unitRun`: only steps from the last unit change on (live resets on mismatch); sheet → `baseline` on a unit change. §5.2 rows carry the unit (h1). Cross-spec: 01c C-2 widened to `before.is_a_item OR merged.is_a_item` | P0.3, P0.4, h1, cl2 |
| AD-16 | G-8 / G-9 | cloud `inventory/repository.ts:40` column list + 2 columns; 08a #29, 08a #13, 08b #22 untick `is_a_item` first. Cross-spec 08a | cl2 |
| AD-17 | P0.4 choices | cooked waste is a cost no-op (S19 over §5.2); a null recount does not un-anchor; `max_seen` from a typo count is an accepted risk; negative qty → 0n only where the spec says ≥ 0 | P0.4 |
| AD-18 | event checks not in the spec | proposed, NOT applied: unit_cost ≥ 0; entered null ⇔ qty null; waste note min 1; excluded ⊆ required | P0.3 |
| AD-20 | G-10 | `stateForUnit` (domain); h2 `historyInUnit` in `todaysCost` and `guardLargeQuantity(line, row, currentUnit)`; c1 sheet baseline on mismatch | P0.4, h2, c1 |
| AD-21 | G-11 | h4 answers 404 `BUSINESS_DAY_NOT_FOUND {business_day_id: null}` with no countable day | h4 |
| AD-22 | Phase 0 review | event ranges spec-exact: sheet quantities only ≤ 10⁹ (no ≥ 0); `TodaysCostWire` `-?\d+`; leading-zero money strings accepted; `LineNo` / `from_label` min / `coverage_bp` ranges removed; 'other' waste needs a note present (§3.3, blank allowed); `actual_usage` / `variance_qty` uncapped (differences of capped values); `compareSteps` tiebreak `line_no`; V4 `engine_settings` variance keys moved to cl1 (gate); P0.5 commit message still names `staff.ts` (B-2 moved to cl1, AD-11) | P0.3, P0.4, P0.5 |
| AD-23 | h1 | `stock_unit` + `line_no` on projection rows; cost row `stock_unit`, `unit_from_seq`; day set inserted before the history row; replacement fallback warns once per event; waste row `line_no` 0; reversal recompute sets `unit_from_seq` to the first remaining step | h1 |
| AD-24 | cl2 | receiving-field 400s at the stored flag's path; version hash gains the 2 fields (one 409 CONFIG_STALE per item after deploy); `ItemSections.test.tsx` fixture (u0-row file) completed | cl2 |
| AD-25 | h4 | Dp-7 replaces the plan row's "sheeted-day manager rule" (409 `has_sheet` for everyone); default day = latest opened day without sheet (§6.4); `entered.unit_name` as typed; `confirm_large` as sent; local meter (08c `meterCommand` sees only appends inside `handle`) | h4 |
| AD-26 | h3 | `hashOmit` on free-text fields (00 H-4); transfers apply the S4 weigh rule (§6.2 "script as 6.1"); result `todays_cost` from `stepItemCost` on the state read (no extra read); Dp-4 error order 404 → 409 → 403; `price_total_minor` stored canonical; `from_label` "" accepted (spec ≤ 40 only) | h3 |
| AD-27 | h5, G-12, G-13 | handler = 2 + 2 × affected items (reversed ∪ replacement; §6.5 line corrected for 08 v1.4.2); `registry.ts` `resolvesToField` accepts a path that resolves in any union member (registry.ts outside the row; 00 H-4 cross-spec note); replacement free text omitted from the hash; a waste replacement may switch stage / item | h5 |
| AD-28 | u0, G-14 | owner-app folders `stock-items/`, `branches/`; RoleEditor (out of row) orders "Undo own entries" under the three recording keys and ticks it with the first of them; never unticks it; shared permission list unchanged; Urdu in `urdu-todo.md` | u0 |
| AD-29 | h6, G-15 | `my_entries` = the caller's entries; for a close-daily-sheet holder (directory-masked, listed device), every entry of that day (§6.6 note for 08 v1.4.2); another person's entry summary prefixed with their directory name, none when the directory has no name; 6 statements; day view counts / moves filtered to the item's current unit (G-7); 403 detail `{permission: 'receive-stock', grant}` | h6 |
| AD-30 | G-16 | #36 re-pointed to the Close screen's last-14 list + sheet detail; "costs from the first close" goes with Dp-7 to 08d-3 | u2 |
| AD-31 | c1 | `DailySheetClosed` appended inside `handle` (route.ts allows it, as submit-order) so the result carries `event_id`; a count in another `stock_unit` counts as missing (409 `INVENTORY_COUNT_MISSING`); a cooked item with a day row in another unit marks every A-item of its explosion (usage ∪ `partial_items`; empty partial → all) `baseline` (G-7); "moves after count" counts rows of any unit (S14 has no unit condition); variance settings read with defaults 300 / 50 000; Z2 perf file `close-daily-sheet.perf.test.ts` (typecheck only, outside the row); #17 built as the pilot half only (rest 08d-3, Dp-7) | c1 |
| AD-32 | c2 | default list = newest 14; one bound → 62 days from / to it; span > 62, from > to or a non-calendar date → 400 before any read; newest first by `business_date DESC, day_seq DESC`; `closed_by` carries the display name (null when unknown); detail rows shown only in the sheet item's frozen unit (other-unit rows hidden; the sheet is `baseline` then); moves in fold order; tests use a bare day change (token limit) | c2 |
| AD-33 | u1 | Inventory screen in `features/inventory/`; a retry re-sends the same `command_id` (kept with the draft); the screen never sends `business_day_id` on a waste (§6.3 / Dp-4: only the Close screen; counts always do, Dp-12); Undo only where the hub says `reversible`; "Transfer in" list per the owner note (filtered from the client config if it carries the kind, else every A-item with the hub's `not_packet` refusal); ui-kit row classes as a stopgap, no new CSS (proper styling on Z3); Urdu in `urdu-todo-u1.md` | u1 |
| AD-19 | P0.6 | no re-sign-in after a day change in fixtures (token limit repeats) | P0.6 |

## Tasks

| Task | Lane | Branch | PR | State |
|---|---|---|---|---|
| P0.0 gap sweep | 0 | — | — | done |
| P0.1 cut + board | 0 | `module-08d-2` | — | done |
| P0.2 stream type + errors | 0 | `lane-p0/phase0-08d-pr` | #663 | merged |
| P0.3 events + wires | 0 | `lane-p0/phase0-08d-pr` | #663 | merged |
| P0.4 pure mwa / sheet | 0 | `lane-p0/phase0-08d-pr` | #663 | merged |
| P0.5 permissions / screens / settings / snapshot | 0 | `lane-p0/phase0-08d-pr` | #663 | merged |
| P0.6 fixtures | 0 | `lane-p0/phase0-08d-pr` | #663 | merged |
| cl1 cloud migration | C | `lane-C/cl1-08d-pr` | #665 | merged |
| cl2 cloud fields + settings + snapshot | C | `lane-C/cl2-08d-pr` | #667 | merged |
| h1 hub migration + projection | H | `lane-H/h1-08d-pr` | #666 | merged |
| h2 items + cost | H | `lane-H/h2-08d-pr` | #669 | merged |
| h3 moves | H | `lane-H/h3-08d-pr` | #670 | merged |
| h4 counts | H | `lane-H/h34-08d-pr` | (this PR) | PR open |
| h5 reversal | H | `lane-H/h5-08d` | | built, 2 reviews, fixed (G-12, G-13) |
| h6 day view | H | `lane-H/h6-08d-r2` | | built, reviewed, G-15 done |
| t1 races (08d-1) | T | `lane-T/t1-08d-r2` | | #23, #25, #28 green 5/5, mutation-proved |
| u0 owner app | U | `lane-U/u0-08d-pr` | #668 | merged |
| u1 Inventory screen | U | `lane-U/u1-08d-r2` | | built, reviewed; fixes in progress |
| c1 close | H | `lane-H/c1-08d-r2` | | built, 2 reviews, fixed |
| c2 sheet queries | H | `lane-H/c2-08d-r2` | | built, reviewed, fixed |
| c3 permissions sweep | H | `lane-H/c3-08d-r2` | | built, reviewed, fixed (4 `it.todo` filled at re-cut) |
| t2 races (08d-2) | T | `lane-T/t2-08d` | | #24, #27 green 5/5; #26 after h5 + c1 merge |
| u2 close screen + sheet list | U | | | waits for u1 (same screen) |
