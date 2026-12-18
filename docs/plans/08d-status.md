# 08d A-item daily sheet — build board

Plan: `08d-plan.md` (Plan v1.1 box wins). Spec: `docs/specs/08_Inventory_Costing_Spec_v1.4.md` **Part D** (= 08d v1.0 + v1.0.1 patch Dp-1 – Dp-23; unchanged in 08 v1.4.1, PR #662), Part C §4.2–§4.4 (R-c `theoreticalUsage`), Part B P-5. Integration branch: **`module-08d-2`** (see Gates). Only the integrator (orchestrator session) edits this file.

> **Status (owner summary, newest first):**
> - 2026-12-10: **Z2 measured** on the owner's laptop: `theoreticalUsage` p95 154 ms (read 1 42 / read 2 55 / read 3 24 / in-memory 44), whole `CloseDailySheet` 172 ms; 08c R3 day close with / without 08c 41 / 36–40 ms; R1 bill close +2 ms. **G-21 (owner): budget 500 ms** for `theoreticalUsage` and the whole close on the pilot box (08 v1.4.3); perf limits 50 → 500 ms. 08d-2 ON at the pilot once the Z3 pilot-box check passes; roles untick (G-20) only if it fails.
> - 2026-12-09: **08c final sync merged in** (`origin/module-08c` @ `baf5ede3` = 08c + module-02b-tk @ `5bd65b6d`; merge commit, no rebase, no force push). New CI (golden service six chunks, kiosk 6 + tablet 5 shards). Statement pins = 08c base + 2 (AD-40, accounting below). hub 0043 / cloud 0029 still free; no spec renumber. **08d-2 pilot switch = roles editor** (G-20).
> - 2026-12-09: **08d-1 and 08d-2 BUILT.** Merged (rebase, gate green): Phase 0 #663, cl1 #665, h1 #666, cl2 #667, u0 #668, h2 #669, h3 #670, h4 #671, h5 #672, h6 #673, t1 #674, h6b #675, u1 #676, c1 #677, c2 #678, c3 #680, t2 #681, u2 (last PR, carries this board). Owner rulings G-1 – G-19; as-built AD-1 – AD-39; new flake F-1 logged. **08d-2 goes on at the pilot only after Z2 perf passes** (`theoreticalUsage` ≤ 50 ms on the owner's laptop). Acceptance map, 08 v1.4.2 as-built list, Z2 and Z3 lists at the end of this board. 08d-3 (Dp-7 corrections) not built.
> - 2026-12-09: **merged** cl1 #665, cl2 #667, h1 #666, h2 #669, u0 #668, h3 #670 (all rebase, gate green). h4 PR next. h5, h6, t1, u1, c1, c2, c3, t2 built and reviewed (fixes in); u2 waits for u1 (close sits on the same screen). Owner rulings G-12 – G-16.
> - 2026-12-09: **Phase 0 merged (PR #663, rebase, gate green).** cl1 PR next; h3 / h4 built and reviewed. Owner rulings G-10, G-11.
> - 2026-12-09: Phase 0 PR opened (P0.2–P0.6 + G-1/G-2 out-of-row + G-6/G-7 amends). cl1, h1, h2 built and reviewed, stacked on it; cl2 in progress. Owner rulings G-1 – G-9 below.
> - 2026-12-09: `module-08d-2` created at `origin/module-08c` @ `2b6c2281` (08c + module-02b-tk @ `7002cb18`). `origin/module-08d` (@ `48e67696`) sits on an older `module-02b-tk` base, so per the owner's instruction a new name was taken (no force push). Phase 0 started.

## Gates

| Check | State |
|---|---|
| Base | `origin/module-08c` @ `2b6c2281` → `module-08d-2` (owner 2026-12-09); main, module-02b-tk, module-08c, module-08d untouched |
| Final 08c sync | `origin/module-08c` @ `baf5ede3` (final; module-02b-tk @ `5bd65b6d`) merged into `module-08d-2` (merge commit, owner 2026-12-09). New CI read (CLAUDE.md "Cloud sessions and CI"): golden service = `02-golden-service-a` … `-f` on fresh hubs, golden day one file, kiosk 6 + tablet-landscape 5 shards. 08d added no e2e / golden step (diff of `apps/client/e2e` empty), so nothing moves into a chunk |
| **08d-2 pilot switch (G-20)** | **08d-2 pilot switch = roles editor.** Pilot setup par owner Owner aur Manager dono roles par 'Close daily sheet' untick karega, jab tak Z2 pass na ho. Z2 pass → wapas tick. Koi code switch nahi. (Cloud 0029 and the default roles grant `close-daily-sheet` to Owner and Manager, so without the untick close is ON. Unticked: the Close section is hidden and `CloseDailySheet` answers 403.) If Z2 passes before pilot setup, skip this step |
| **08d-2 plan gate** ("08c merged", box item 12) | **met by this base** (08c built on it, `theoreticalUsage`, `partial_items`); 08d-2 is BUILT here. **Pilot switch-on:** 08d-2 goes on at the pilot only after the **Z2 perf** row passes: `theoreticalUsage` ≤ 50 ms on the owner's laptop (Part C C19, Dp-5) |
| Hub migration number | last `0042_sale_cost.sql` → **0043**. Re-checked at the final sync: module-08c newest 0042, module-02b-tk newest 0041 → 0043 still free |
| Cloud migration number | last `0028_comp_chips_meal_people.sql` → **0029**. Re-checked at the final sync: module-08c newest 0028, module-02b-tk below 0028 → 0029 still free |
| Spec numbers taken | 02b v1.0.49 / v1.0.50 / v1.0.51, 05 v1.0.74 / v1.0.75, 00 v1.17, 01a v2.16, 01b v1.18, 01c v1.6, Foundation v1.18. Part D §4.5 rows applied at approval are not re-applied. **Final sync:** 08d changed no spec file; 01c v1.6 (C-2, from the 08c base) is not taken on module-02b-tk (newest 01c v1.5) → no renumber; the Dp-20 widening (G-7) goes in 08 v1.4.2 |
| Shared from 08c (imported, not copied) | `partial_items` + `CostItem` flags (costing.ts), memo `inventory/inputs.ts`, `divRound` (sale-cost.ts), `BUSINESS_DAY_NOT_FOUND`, `theoreticalUsage` (usage.ts) |
| Known pre-existing e2e flakes | G-4 QA6-33, G-5 CR-3/CR-8, G-6 `02b-tk-qa4.spec.ts:128`, G-7 reopen-bill CNIC (05) (08c board), F-1 held-round (below), **08c G-8** `05-desk-qa17.spec.ts:126` (QA17-2; red on module-02b-tk `1edf9c27` without 08c, 05-owned): one fresh run (real commit), red again → stop + report |
| New flake **F-1** (2026-12-09, t1 PR #674) | `test client + packages (2/2)`: all 282 files / 2967 tests passed, then vitest exit 1 on an unhandled `ReferenceError: window is not defined` (react-dom scheduler) from `apps/client/src/features/staff/orders/order-screen/held-round.test.tsx` (owner 02b / 01d; untouched by 08d). Plain `module-08d-2` @ `73ce0b7d`: that file alone 15/15 green, no error → load-dependent teardown race (a render scheduled after the jsdom env is torn down). Owner: log + one fresh run (real commit); red again → stop + report. No test change |
| **08c G-8 seen on sync PR #687** (2026-12-09) | `e2e (kiosk 5/6)` red on `05-desk-qa17.spec.ts:126` [05 v1.0.76 QA17-2] "Error: the waiting-to-pay chip counts it" (head `14263132`, job 148692842792); 34 others passed. Same test and signature as 08c G-8, shown red on module-02b-tk's own tip without 08c; no 08d file on the desk path. Not in the owner's known list (G-4 – G-7, F-1), but its plain-base reproduction is already on record → treated as pre-existing: one fresh run = this commit; test untouched. Red again → stop + report. **Owner: 05** |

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

| G-17 | the 08a and 08b "today's cost" guards pin the i18n keys containing that text; S18 requires the 08d labels | allow / rename | **allow**: append only the S18 08d keys (u1 `inventory.todays_cost`; u2 `inventory.sheet.at_todays_cost`) with an [08d] S18 comment; later S18 keys go in AD-34 without asking → AD-34 |
| G-18 | once today is opened, a previous day without a sheet was unreachable from the screen (S14 "closable next morning", §6.7 edge) | (a) `closable_day` on §6.6 / (b) hint only | **(a)**: additive `closable_day { business_day_id, business_date } \| null`, +0 statements (Dp-11 day row) → AD-35 |
| G-19 | Dp-5's "Count again for the reopened day" has no wire signal | (a) static hint / (b) additive flag | **(a)**: static line on the Close section for close-daily-sheet holders → AD-36 |
| G-20 | no built-in switch keeps 08d-2 off at the pilot (0029 + default roles grant `close-daily-sheet` to Owner / Manager) | roles untick / default-off code / decide later | **roles untick**: no code; pilot setup unticks 'Close daily sheet' on Owner and Manager until Z2 passes (Gates row, Z3 #12) |
| G-21 | Z2: `theoreticalUsage` p95 154 ms on the laptop vs the C19 50 ms budget | optimize / change budget / keep 08d-2 off | **budget 500 ms** (pilot box; `theoreticalUsage` p95 and the whole close), 08 v1.4.3; no optimization lane |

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
| AD-34 | G-17 | `owner/stock-items/inventory.test.ts` (08a) and `owner/recipes/Recipes.test.tsx` (08b #32) pinned "today's cost" key lists gain the S18 08d keys `inventory.todays_cost` (u1) and `inventory.sheet.at_todays_cost` (u2, 08b list only: lowercase); cross-spec note 08a I12 / 08b #32 | u1, u2 |
| AD-35 | G-18 | §6.6 gains additive `closable_day` (the immediately previous business day when it is closed, has no sheet and no later sheet, and the shown day is open; exactly what `CloseDailySheet` accepts), folded into the Dp-11 day-row statement (6 statements); the screen offers "Count last night's day" and "Close last night's sheet" (§6.6 note for 08 v1.4.2) | h6b, u1, u2 |
| AD-36 | G-19 | Close section shows "If the day was reopened, count again before closing" to close-daily-sheet holders on any day (Dp-5) | u2 |
| AD-37 | u2 review (b) | a person holding only `view-reports` cannot open the Inventory screen (05a D-1: the five S15 keys), so cannot reach the sheet list in the pilot; Owner and Manager hold the keys by default; a reports-only path waits for the admin report (Dp-9, after the pilot) | u2 |
| AD-38 | u2 | Close section + last-14 list on the Inventory screen (`features/inventory/close/`); list loads when opened; client also caps at 14 newest first; `view-reports` requires_approval shows the list (as c2); leftover = RecordWaste{cooked, business_day_id: D} + RecordCount{business_day_id: D, qty = count − wasted} computed, whole stock units only (never counted twice), payloads and ids kept until both answer, Cancel after a stored waste warns; "Close without a recount" only for raw after-count rows (Dp-4); "Difference" label (05 R5-49 bans "variance" in UI text); per-unit cost not shown, each value labelled by `unit_cost_source` (S18); has_sheet / later_sheet refusal refreshes; no admin pages (Dp-9), no re-close (Dp-7) | u2 |
| AD-39 | F-1 | new flake (held-round teardown `window is not defined`, owner 02b / 01d) logged under Gates; one fresh run green (owner ruling); no test change | t1 |
| AD-40 | final 08c sync | the six AD-12 files conflicted: 08c (02a v1.1.25 DN-78, `table_ordering` checkpoint) and 08d (Dp-13, `inventory` checkpoint) each moved the same 08c-base pin by +1; git kept one. Resolved to 08c base + 2 = pre-08c + 3 (sale_cost, table_ordering, inventory), both comments kept. One more pin outside AD-12: `inventory/count.int.test.ts` [08d #12] counts the registered projections (21 → 22) and the append totals (+1 each). Accounting table under the AD list | sync |
| AD-19 | P0.6 | no re-sign-in after a day change in fixtures (token limit repeats) | P0.6 |

### Statement-pin accounting at the final 08c sync (AD-40)

pre-08c = before 08c k1; each step is one checkpoint UPDATE per append (00 M48): `sale_cost` (08c k1), `table_ordering` (02a v1.1.25 DN-78, via 08c sync 2), `inventory` (08d h1, Dp-13). Merged = pre-08c + 3. No pin moved by anything but these three.

| File | Pin | pre-08c | 08c base `2b6c2281` (+sale_cost) | module-08c `baf5ede3` (+table_ordering) | module-08d-2 before sync (+inventory) | merged |
|---|---|---|---|---|---|---|
| alerts/deeplink-copy | raise / answer / closeMany | 46 / 56 / 44 | 47 / 57 / 45 | 48 / 58 / 46 | 48 / 58 / 46 | **49 / 59 / 47** |
| alerts/deeplink-counts | rejectWithout / rejectWithAlso / rejectWithAlsoDropped | 66 / 76 / 68 | 67 / 77 / 69 | 68 / 78 / 70 | 68 / 78 / 70 | **69 / 79 / 71** |
| alerts/downgraded-raise | approval, holders, named | 51 ×3 | 52 ×3 | 53 ×3 | 53 ×3 | **54 ×3** |
| auth/device-waiting | `TODAY_APPROVE` | 42 | 43 | 44 | 44 | **45** |
| inventory/z1-gaps-submit | `PRE_08C_APPEND` {1, 3} (the pre-08c append; sale_cost is its own `+1` below it) | 25 / 29 | 25 / 29 | 26 / 30 | 26 / 30 | **27 / 31** |
| tables/call-waiter | `counter.count` | 46 | 47 | 48 | 48 | **49** |
| inventory/count [08d #12] (08d's own) | checkpoints / append first / three | — | — | — | 21 / 28 / 37 | **22 / 29 / 38** |

z1-gaps-submit's `PRE_08C_APPEND` excludes sale_cost by name, so it is pre-08c's own figure + table_ordering + inventory; its sale_cost claim (`+ 1`) is unchanged.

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
| h4 counts | H | `lane-H/h4-08d-pr` | #671 | merged |
| h5 reversal | H | `lane-H/h5-08d-pr2` | #672 | merged |
| h6 day view (+ h6b `closable_day`, G-18) | H | `lane-H/h6-08d-pr2`, `lane-H/h6b-08d-pr` | #673, #675 | merged |
| t1 races (08d-1) | T | `lane-T/t1-08d-pr3` | #674 | merged |
| u0 owner app | U | `lane-U/u0-08d-pr` | #668 | merged |
| u1 Inventory screen | U | `lane-U/u1-08d-pr3` | #676 | merged |
| c1 close | H | `lane-H/c1-08d-pr3` | #677 | merged |
| c2 sheet queries | H | `lane-H/c2-08d-pr3` | #678 | merged |
| c3 permissions sweep | H | `lane-H/c3-08d-pr4` | #680 | merged |
| t2 races (08d-2) | T | `lane-T/t2-08d-pr4` | #681 | merged |
| u2 close screen + sheet list | U | `lane-U/u2-08d-pr2` | (this PR) | merged with this board |

## Acceptance map (Part D tests → merged PR)

Every Part D test is mapped to the PR that pins it. Dp-7 moved **#17** and the sheeted-day halves of #13, #14, #24, #26 to **08d-3**; those halves are not built and are listed under "08d-3" below. #36 is re-pointed by G-16 (a).

| # | What | Where | PR |
|---|---|---|---|
| 1 | MWA steps (first priced, weighted, landed, unpriced, one `divRound`, max values); "a packet's cost is always menu" (G-6) | `packages/domain/src/inventory/mwa.test.ts`; `apps/hub/test/inventory/cost.test.ts` | #663, #669 |
| 2 | S7 count-anchored `on_hand` via `stepItemCost` | `mwa.test.ts` | #663 |
| 3 | S3 conversion | `mwa.test.ts` | #663 |
| 4 | `divRound` | `mwa.test.ts` | #663 |
| 5 | Sheet formulas S13 | `packages/domain/src/inventory/sheet.test.ts` | #663 |
| 6 | Flags and reasons | `sheet.test.ts` | #663 |
| 7 | Period (Dp-5: one day; skipped day → baseline) | `sheet.test.ts` | #663 |
| 8 | `ReceiveGoods` happy path + statements | `receive.int.test.ts` | #670 |
| 9 | `ReceiveGoods` errors; retransmit → stored result | `receive.int.test.ts` | #670 |
| 10 | `ReceiveTransfer`; Dp-4 cooked waste on yesterday by a close-daily-sheet holder | `transfer.int.test.ts`, `waste.int.test.ts` | #670 |
| 11 | `RecordWaste` raw / cooked, guards | `waste.int.test.ts` | #670 |
| 12 | `RecordCount` null vs 0, supersede, unknown day 404 (Dp-10/12, G-11) | `count.int.test.ts` | #671 |
| 13 | count for last night's closed day; two days on one date (pilot half; sheeted-day recount → 08d-3) | `count.int.test.ts` | #671 |
| 14 | `ReverseInventoryEntry` (pilot half: reversal on a sheeted day → 409 `has_sheet`; out-of-date half → 08d-3) | `reverse.int.test.ts` | #672 |
| 15 | Day view: 6 statements, default day, labels, `my_entries` (G-15), `closable_day` (G-18) | `day-view.int.test.ts` | #673, #675 |
| 16 | `CloseDailySheet` (Dp-3/5/7) | `close.int.test.ts` | #677 |
| 17 | **08d-3** (Dp-7). Pilot half only: a sheeted day refuses the recount and a second close; `supersedes` / `note` → 400 | `correction.int.test.ts` | #677 (pilot half) |
| 18 | Two business days on one date → two sheets | `same-date.int.test.ts` | #677 |
| 19 | Permissions sweep (hub + cloud 0029 grant) | `apps/hub/test/inventory/permissions.int.test.ts`, `apps/cloud/test/inventory/permissions.int.test.ts` | #680 |
| 20 | Sheet list / detail device queries (Dp-9, Dp-10) | `report.int.test.ts` | #678 |
| 21 | Engine untouched | `engine-untouched.int.test.ts` | #673 |
| 22 | Projection rebuild = live (S7), incl. boot catch-up before config (G-6) | `rebuild.int.test.ts` | #666 |
| 23 | Race: two devices count the same item | `races.int.test.ts` | #674 |
| 24 | Race: close ∥ late count (pilot half; sheeted-day manager recount → 08d-3) | `close-races.int.test.ts` | #681 |
| 25 | Race: receive ∥ close business day | `races.int.test.ts` | #674 |
| 26 | Race: reverse ∥ close (pilot half: store keeper after the sheet → 409 `has_sheet`) | `close-races.int.test.ts` | #681 |
| 27 | Race: two managers close D−1 and D | `close-races.int.test.ts` | #681 |
| 28 | Race: reversal ∥ new receipt; final avg = fold | `races.int.test.ts` | #674 |
| 29 | Stock item PATCH receiving flags; Dp-20 widened (G-7) | `apps/cloud/test/inventory/receiving-fields.int.test.ts`; owner app `StockItems.test.tsx` | #667, #668 |
| 30 | Branch settings thresholds (wire, snapshot, hub default) | `receiving-fields.int.test.ts`; owner app `BranchSettings.test.tsx`; hub default in `close.int.test.ts` | #667, #668, #677 |
| 31 | Migration 0029 on an 08b-era DB; backfill grants | `apps/cloud/test/inventory/receiving-migration.int.test.ts` | #665 |
| 32 | Snapshot carries the two fields; builder count unchanged | `receiving-migration.int.test.ts`, `receiving-fields.int.test.ts`, `config-sync/inventory-key.int.test.ts` | #665, #667 |
| 33 | One fixture per event v1 parses; strictness | `packages/events/src/events/inventory/inventory-events.test.ts` | #663 |
| 34 | Inventory screen | `apps/client/src/features/inventory/InventoryScreen.test.tsx` | #676 |
| 35 | Close section: missing counts, after-count rows, leftover = waste + recount (count − wasted) | `apps/client/src/features/inventory/close/CloseSection.test.tsx` | #683 |
| 36 | G-16 (a): Close screen last-14 list (15th not listed) + detail values = sheet, labelled by `unit_cost_source` | `CloseSection.test.tsx` | #683 |

**08d-3 (not built, Dp-7):** #17 (corrections: out of date, `supersedes` + note, superseded costs, "costs from the first close"); the sheeted-day halves of #13, #14, #24, #26; S20.

## As-built list for 08 v1.4.2

Spec patches the build needs (no number taken here; the 08 v1.4.2 writer takes the next free one):
- **§5.2 / §5.3** (G-7, AD-15): `stock_unit` required on every inventory event line; the fold restarts on a unit change; the sheet closes such an item `baseline`.
- **§5.3 `DailySheetClosed`** (AD-8): `chain_broken` dropped from the reason list (Dp-5).
- **§6.4 statement line** (G-5, AD-13): a cooked count also upserts the cooked item's cost row (`max_seen`), the same way a raw count does.
- **§6.5 statement line** (G-12, AD-27): handler = 2 + 2 × affected items (reversed ∪ replacement).
- **§6.6** (G-15, AD-29): `my_entries` = the caller's entries; for a close-daily-sheet holder, every entry of that day. (G-18, AD-35): additive `closable_day`.
- **§6.7** (AD-31): count in another unit = missing; cooked other-unit row → its A-items `baseline`; moves after count counts rows of any unit.
- **00 H-4** (G-13, AD-27): `hashOmit` paths resolve through a union.
- **01c C-2 / Dp-20** (G-7, AD-15): refuse a `stock_unit` change when the item is an A-item before OR after the change.
- **05a** (G-1, AD-9): a device holds 1–7 screens (`SCREEN_KEYS.length`), cross-spec note 00 / 01d.
- **08a I12 / 08b #32** (G-17, AD-34): the "today's cost" guards allow the S18 08d labels.
- **Test #36** (G-16, AD-30): re-pointed to the Close screen list + detail.
- Cross-spec statement pins +1 checkpoint UPDATE (G-4, AD-12): 01d alerts, 00 auth, 02a tables.
All other AD rows above (AD-1 – AD-39) are as-built choices inside the spec's text; they need no spec change but go into the as-built appendix of 08 v1.4.2.

## Z2 perf list (owner's laptop; gates the 08d-2 pilot switch-on)

`pnpm test:perf` was never run in this build (rule). Each file below is typechecked only.
| Check | File | Target |
|---|---|---|
| `theoreticalUsage` on the peak day, all 11 ingredients ticked | `apps/hub/test/inventory/close-daily-sheet.perf.test.ts` | p95 ≤ 50 ms (Part C C19, Dp-5) |
| one whole `CloseDailySheet` on the peak day (recorded, no target in the spec) | same file | record the time |
| 08c `[08c Z2, C19]` peak-day test (also flaked once locally under load) | 08c perf file | as 08c |

**08d-2 goes on at the pilot only after the first row passes on the owner's laptop.**

## Z3 hand-check list (on a real tablet, by the owner)

1. Inventory screen layout: the staff app loads only the `.pu` layer, so `pos-*` buttons / fields render unstyled; rows use `dv__*` as a stopgap (AD-33, AD-38). Needs a design pass.
2. All new Urdu strings: `docs/design/handoff/08d/urdu-todo.md`, `urdu-todo-u1.md`, `urdu-todo-u2.md` (drafts marked "Urdu to confirm").
3. Paye receive: kg + pieces on a real scale; "large quantity — sure?" with a kg-for-g typo.
4. Count at night: blank field + "0" chip; "estimated"; "counted by X at hh:mm".
5. Morning: "Count last night's day" and "Close last night's sheet" after opening the day (G-18).
6. Close: missing counts, "after count — recount?", leftover prompt (count − wasted), the sheet table with reasons and the Staff meal column; "Difference" label.
7. Undo: store keeper on own entries; manager on every entry on a listed device, not on an everyone device (G-15).
8. Transfer in lists packets only (config snapshot kind).
9. Lost reply → retry: one entry on the hub (same `command_id`), also after closing and reopening the app.
10. Owner app: "Weigh on receipt", "Count pieces on receipt", "Count daily", the two thresholds, roles editor "Undo own entries" placement.
11. A device with 7 screens (G-1).
12. Pilot switch (G-20): with 'Close daily sheet' unticked on Owner and Manager, the Close section is hidden on the Inventory screen and `CloseDailySheet` answers 403. Skip if Z2 passed before pilot setup.

