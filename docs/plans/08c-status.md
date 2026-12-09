# 08c Sale cost — build board

Plan: `08c-plan.md`. Spec: `docs/specs/08_Inventory_Costing_Spec_v1.4.md` **Part C** (= 08c v1.1, APPROVED 2026-12-08), with 05 v1.0.78 (Q-1, Q-2), 02b v1.0.53 (O-1 – O-3) (final numbers, AD-47; interim v1.0.75 / v1.0.50, AD-46), 01a v2.16 (A-0 – A-3), 01b v1.18 (B-1), 00 v1.17 (H-1), Foundation v1.18 §6.2 (F-1), Part B P-5. Integration branch: `module-08c`. Only the integrator (orchestrator session) edits this file.

> **Status (owner summary, newest first):**
> - 2026-12-09 (final tk sync): module-02b-tk @ `5bd65b6d` (new CI, QA17, QA17 follow-ups) merged into module-08c by PR #684 (two syncs, merge commit). Final spec numbers (AD-47): 05 v1.0.78, 02b v1.0.53, 01a v2.16, 01b v1.18, 00 v1.17, with 08 v1.4.1 as built. G-7, G-8 (05-owned, pre-existing). Lead flattens module-08c into module-02b-tk.
> - 2026-12-08 (tk sync): module-02b-tk @ `7002cb18` (QA15, CI shards, QA16 dine + desk incl. QA6-33, NET CR-3/CR-8 fix #657) merged into module-08c by PR #659 (merge commit), replacing #633. 08c spec files renumbered: 02b v1.0.49 → v1.0.50, 05 v1.0.74 → v1.0.75 (AD-46). G-4 / G-5 closed by the 02b/05 fixes.
> - 2026-12-08 (Z1): **all tasks merged** — b1 #646, t1 #649 (all green, no G-row), q2 #648, z1-gaps #652, q2-fix #653 (AD-44), z2-perf #654, u3 #655. G-4 / G-5 ruled pre-existing (02b/05); #633 parked. AD-42 – AD-45. **Z1 done:** acceptance map 1–39 all covered (#35 UI #655, perf half Z2); AD list for 08 v1.4.1; Z2 perf list and Z3 hand-check list below. **Stopped here:** Z2 runs on the owner machine; Z4 only on the owner's word.
> - 2026-12-08 (wave 2): k1, q1, w1, u1, u2, g3, b2 merged; b1 re-cut on b2 (#646); q2 reviewed (2) clear → PR. **G-4** (#633 / QA6-33) ruled (a): pre-existing 02b/05 desk race, #633 parked, blocked on 02b/05. AD-37 – AD-41.
> - 2026-12-08 (wave 1): **Phase 0 merged** (#629 → `module-08c` @ `b81c853a`, gate green). Owner ruled **G-1 (a)** and **G-2 (a)** → AD-26, AD-27. Wave 1 running (k1, k2, c1, w1, w2, u1, u2, u3); k2 reviewed (2 reviewers clear, MINORs fixed) → PR. **G-3 asked** (no device-readable no-PIN staff list for the staff-meal picker).
> - 2026-12-08 (later): Phase 0 built (P0.2 – P0.4 + B-1's PATCH, AD-20), two fresh reviewers: 0 BLOCKER; findings fixed (G-1 provisional; kit gets a real `CloseBusinessDay`). PR #627 (docs) gate red only on an e2e shard timeout (kiosk 5/5, every test green; re-run refused, 403) → its commits ride in the Phase 0 PR. **Rulings asked (non-blocking): G-1, G-2.**
> - 2026-12-08: `module-08c` created at `module-02b-tk` @ `78727cb2` (gate green on that commit); the spec branch (`origin/spec/08c-sale-cost`, not in the base) comes in flattened by PR #627 (docs only, AD-15). `origin/module-08d` has no 08d code yet (it is an ancestor of `module-02b-tk`): nothing to import; 08c builds every "Shared with 08d" piece. P0.0 gap sweep done: **no spec–code contradiction**; small gaps recorded as AD-1 – AD-19. Phase 0 (P0.2 – P0.4) next.

## Gates

| Check | State |
|---|---|
| Base | `module-02b-tk` @ `78727cb2` (gate green) → `module-08c`; sync to `e6de10f2` (time-balanced e2e shards) in PR #633 — lead 2026-12-08: merge commits now allowed on the module ruleset; #633 lands as a MERGE COMMIT on green; task PRs stay rebase |
| Spec on `module-08c` | PR #627 (flattened `spec/08c-sale-cost`, docs only) |
| Hub migration number | last `0041_order_lines_served_by.sql` → **0042** (08d has none yet) |
| Cloud migration number | last `0027_station_is_counter.sql` → **0028** |
| `module-*` ruleset | PR only, rebase merge only, required check `gate` (also on create), no force push, no delete |
| Parallel cloud tests | every cloud test truncates the shared DB: each cloud lane worktree runs with its own `DATABASE_URL=…/pos_test_<task>` (created by the integrator); CI unaffected |
| `origin/module-08d` | ancestor of `module-02b-tk`, no 08d code: no shared piece to import (re-checked before each wave) |

## P0.0 gap sweep (2026-12-08, `module-02b-tk` @ `78727cb2`)

| Name (plan / spec) | Found | Note |
|---|---|---|
| `close-split.ts` `lastOpen` / `OrdersBilled` | `apps/hub/src/billing/commands/close-split.ts:400` (`lastOpen = openRows.length === 1`), `:460–467` (`OrdersBilled`, `BillClosed`), `:490` one `ctx.tx.append(drafts)` | ✓ C2. The appender is called after `:467`, its drafts pushed into the same `drafts` before `:490` (one append, same transaction). `unsentDrafts` (`:320`) are `FireDispatched` of existing lines only: no line added in the close |
| unweighed-line refusal | `close-split.ts:322–323` (`weight_pending`) | ✓ C6 |
| `ctx.state.business_day.closed_at` | `CommandCtx.state: EngineState` (`commands/registry.ts:13–33`); `business_day: BusinessDay \| null` (`packages/engine/src/checkpoint.ts:11`), `closed_at` set at `BusinessDayClosed` (`apply-event.ts:1591`) | ✓ C4a flag (0 statements). close-split itself does not read it (it uses the bill head, `:250`) |
| `registerDayCloseAppender` | `apps/hub/src/commands/close-business-day.ts:45–56` (`DayCloseAppender = (ctx: CommandCtx) => EventDraft[]`, repeat ignored, `resetDayCloseAppenders()`); called `:106`, appended `:107–121` before `BusinessDayClosed` | ✓ C3. 05 registers at `billing/index.ts:186` (spec `:185`) → **AD-2** |
| appender ctx | full `CommandCtx` (`tx`, `state`, `clock`, `ids`, `directory`, `config`, …), **no logger** | → **AD-17** |
| `ctx.tx.db.inTransaction` | `WriterTx.db: Database` (`engine-host/writer.ts:10–18`) | ✓ C2a |
| `onCommit` without try | `apps/hub/src/engine-host/writer.ts:112` (spec: `db/writer.ts`) | path → **AD-4** |
| `applyAdded(tx, p, at)` | `apps/hub/src/orders/projection.ts:279`, one caller `:101`, INSERT `:286–291` (26 columns, `ON CONFLICT (order_item_id) DO NOTHING`) | ✓ O-3 (4th arg `seq`) |
| reopen clears `day_closed_at` | `orders/projection.ts:182` (`OrdersUnbilled`: `billed_at = NULL, day_closed_at = NULL`) | ✓ C3 |
| `day_closed_at` at the close | `orders/projection.ts:448–457` (`applyDayClosed`) | ✓ |
| `order_lines` | `0013_orders.sql:24–50` + ALTERs (`options_json` 0016, `station_id` 0019, `option_quantity` 0020, `option_refs_json` 0029, `served_by` 0041); no `added_seq` | ✓ O-3 adds it |
| indexes | `order_lines_order (order_id)`; `orders_open` (excludes billed) | ✓ §5.1 adds two |
| `planComp` / `CompMeta` | `orders/ledger.ts:239`, `:233` (`Pick<LineCompedPayload, …>`) | ✓ O-1 (4) |
| `CompLinePayload` / `CompValues` | **`orders/commands/comp-line.ts:30`, `:46`** (not in `@pos/events`); `applyComp` `:236`; `comp-kind.ts:19,35` | → **AD-7** |
| chips on the hub | **no hub reader of `comp_reason_chips` today**; snapshot `engine_settings.comp_reason_chips` (`config.ts:344`) via `branchConfig()` | → **AD-12** |
| `return-to-kitchen.ts` | `returnOptions` `:100–113`; remake build `:213–236` (`line_kind: 'item'`, `deal_id: null`); `checkReturnable` `:123–138` (a served return line can be returned again) | ✓ C6 remake chains |
| `set-line-weight.ts` | `:47–57` (`ORDER_BILLED` `:50`, return line refused `:55`) | ✓ |
| `reopen-bill.ts` | **`apps/hub/src/billing/commands/reopen-bill.ts:167–168`** (spec `orders/`) | path → **AD-11** |
| `onBranchConfigApplied` | `sync/branch-config-holder.ts:31`; hook `(prev, next, tx: WriterTx) => void` (`:12`); poller `config-poller.ts:253` runs hooks, own swap `:261–263` after | ✓ C8 (3 positional args) |
| `currentConfigEntry()` | `branch-config-holder.ts:4–10, 22` (`config`, `snapshotHash`, `configVersion`, …) | ✓ |
| snapshot schema | **`BranchConfigSnapshotSchemaV4`** (`packages/events/src/config.ts:532`; base `:313`), `engine_settings` `:339–344` (plain `z.object`: strips unknown keys); `inventory: z.unknown().optional()` | spec says "V1" → **AD-5** |
| `BranchEngineSettings` | `packages/events/src/admin/staff.ts:95` (`comp_reason_chips` `:116–120`), `BRANCH_ENGINE_SETTING_KEYS` `:133`; generic PATCH `apps/cloud/src/modules/staff-roles/repository.ts:803–809`; typed PATCH `staff-roles/routes.ts:188` | ✓ B-1 |
| snapshot builder | `apps/cloud/src/modules/config-sync/builder.ts:319` (`selectEngineSettings` `:625–643`, 1 statement), header bound `:89` | ✓ A-1, A-2 |
| `snapshot-v4` fixture | `apps/cloud/test/config-sync/snapshot-v4.int.test.ts:145–146` (`ARRAY['Late','Other']`) | ✓ B-1 (needs 2 kinds after the CHECK) |
| `config_audit` CHECK | last written by **`0019_recipes.sql:59–65`** (ends `'recipe','recipe_version'`) | ✓ §5.2 list equals 0019's + `'meal_person'` |
| `AuditEntity` | `apps/cloud/src/lib/config-audit.ts:5–30` (lacks `'recipe'`, `'recipe_version'` though the DB allows them) | → **AD-9** |
| `owner_users` PK, `tenants` | `(tenant_id, user_id)` `0001_platform.sql:17`; `tenant_id TEXT PRIMARY KEY` `:6` | ✓ §5.2 FK |
| chips default | `0009_zones.sql:55` (5 labels incl. "Other") | ✓ A-0 |
| release bump | `0017_max_delay.sql:16` | ✓ |
| default branch insert | **`apps/cloud/src/cli/issue-registration-code.ts:93`** (column defaults) | path → **AD-6** |
| 08a write pattern | `apps/cloud/src/modules/inventory/service.ts:131–169`: `withIdempotency` → `assertTenantWide` → write → `writeConfigAudit` → `bumpEveryBranch`; `lib/config-version.ts:68` (`tenant_wide_write`) | ✓ §6.8 |
| `ROUTE_CASES` | `apps/cloud/test/helpers/route-cases.ts:29`; `cross-tenant.int.test.ts:166` | ✓ |
| statement meters | hub `apps/hub/test/helpers/statement-counter.ts` (`statementCounter`); cloud `apps/cloud/test/helpers/pg-counter.ts:11` (`pgCounter`) | ✓ |
| `CloseSplit` pinned count | `apps/hub/test/billing/close-split.int.test.ts:1184–1198` (`[13, 13]`, `countHandle` subtracts the append) | ✓ Q-2 (→ 14 at the last split) |
| `CloseBusinessDay` counts | `apps/hub/test/commands/business-day.int.test.ts:380–428`, `:559+`; `apps/hub/test/billing/day-close.int.test.ts` | ✓ A-3 |
| `requireViewReports` | **`apps/hub/src/billing/queries/reports.ts:633–636`** (spec `:618–621`), module-private | ✓ H-1 exports it |
| `adminPermissions()` / `noPinStaff()` | `auth/staff-directory.ts:453` (4 keys, `allowed` only), `:391` | ✓ H-1 |
| `AdminAuthResponse` | `packages/events/src/admin/hub.ts:26` (`permissions` `:35`) | ✓ H-1 |
| admin query resource | `apps/hub/src/queries/print-queue.ts:50–58` (`defineQuery({ resource, sessionKind: 'admin', session: 'none', … })`), `queries/registry.ts:31,43,82` | ✓ §6.5 |
| projection registry | `apps/hub/src/projections/registry.ts:6–11` (`{ name, eventTypes, apply(tx, e, mode), reset? }`), checkpoint `:54–56` | names → **AD-1** |
| refold pattern | `0021_orders_billing.sql:18` | ✓ |
| invoices / `bill_orders` | `0023_billing.sql:81–104`, `:38–41` (+ `bill_orders_order`) | ✓ |
| `bill_returns` / `bill_return_lines` / `bill_returns_bill` | **`0031_billing_returns.sql:6, 21, 25`** (`bill_returns_bill (bill_id, returned_at)`) | file → **AD-10** |
| `events_stream` / `events_branch_stream` | `0001_event_store.sql:18`, `0007_engine.sql:26` | ✓ |
| engine replay lists / audiences | `packages/engine/src/replay-events.ts:2–29`; `orders/audiences.ts:12` (`ORDER_EVENT_TYPES`), `:59–61` (`registerLineCompedAudience`) | ✓ test 33 |
| `ItemAdded` / `ItemReturned` / `LineComped` | `ItemAdded.v1.ts:22` (`sale_unit`), `:55` `return_of`; `ItemReturned.v1.ts:5–9`; `LineComped.v1.ts:5–16` (`.strict()`) | ✓ |
| `costing.ts` P-5 / Dp-15 | **absent** (no `partial_items`, no `must_weigh_on_receipt` / `track_piece_count`); not on `module-08d` | P0.2 builds both (Shared with 08d) |
| `roundMinor` / `divRound` | `roundMinor` `packages/domain/src/inventory/costing.ts:66`; **`divRound` exists nowhere** (08d plans it in `mwa.ts`) | → **AD-8** |
| `BUSINESS_DAY_NOT_FOUND`, `MEAL_PERSON_NOT_FOUND` | absent (`packages/domain/src/errors.ts` `ErrorCatalogue`) | P0.2 (F-1) |
| `apps/hub/src/inventory/` | absent | k1 creates it (`inputs.ts` shared with 08d, Dp-22) |

## Gaps that need the owner (G)

| # | Gap | Options | Ruling |
|---|---|---|---|
| G-1 | **`partial_items` for a prepared item that cannot be exploded.** Part C P-5 lists "depth limit" among the named items; Part D Dp-3 says a cooked explosion that is partial **with an empty** `partial_items` ("batch recipe version gone, depth on a prepared item") flags every A-item, so nothing goes silently `over`. Reviewer A (P0.2) found the two read differently | **(a) Rec, built (provisional):** `partial_items` names the items dropped at a line (missing yield, unit, unknown item); a prepared item with no usable batch recipe, a cycle or depth > 3 sets `partial` and names nothing (Dp-3). 08c's figures are the same either way. Spec patch for 08 v1.4.1: P-5 "depth limit" → "(a prepared item that cannot be exploded is not named, Dp-3)". **(b)** name the prepared item (P-5 literal); then 08d's empty-set fallback never fires for depth | **(a)**, owner 2026-12-08 → AD-26 |
| G-2 | **01b B-1 "+1 read" for a chips-alone / kinds-alone PATCH.** The PATCH already reads the branch row under its lock; the stored chips and kinds come from it, so the measured count stays **7** (pgCounter), not 8 | **(a) Rec, built:** keep 7; spec patch "+0 (the locked row read carries the stored chips)". **(b)** add the separate read to match the text | **(a)**, owner 2026-12-08 → AD-27 |
| G-3 | **No device-readable list of no-PIN staff.** 02b O-2 says the staff-meal picker lists every staff member with and without a PIN, "the lists the client already has"; the client has none: `GET /queries/staff-roster` = PIN staff only (`directory.list()`, narrowed on a `listed` device); no-PIN names only via `GET /queries/audit-staff` (`view-audit-log`) | **(a) Rec:** additive `no_pin_staff: [{ staff_id, display_name }]` on the hub staff-roster query from `noPinStaff()` (0 statements; a 00/01b query contract + files outside the plan). **(b)** as built in u2: roster + audit-staff when the user holds `view-audit-log`; AD for 08 v1.4.1. **(c)** PIN staff only | *asked* | **Ruled (a) 2026-12-08 → AD-29.**
| G-4 | **#633 (module-02b-tk → module-08c sync) gate red on QA6-33** (`05-desk-qa6-screens.spec.ts:568`, kiosk). Investigation: pre-existing desk race on module-02b-tk (hold TTL 10 s vs WS silence 10 s + reconnect; passes only via the frozen test-hub clock re-read); fails on e6de10f2 too (trace on 2/4; CI 5/77 without 08c vs 3/17 with, p≈0.15); no 08c code on the path. Test also expects 'Type the code again' (real text lowercase, shown only after `*`) | **(a) pre-existing, not 08c** | **Ruled 2026-12-08: (a).** #633 parked (open, no CI retry, test untouched). **Blocked on 02b/05:** when their QA6-33 fix lands on module-02b-tk → merge it into #633 again, merge #633 as a merge commit on green. 08c lanes continue on module-08c; any lane that needs a tk change → stop and ask **One-fresh-run rule (see G-5). Uses:** #647 (q2: QA6-33 red at 7ebf412c, `05-desk-qa6-screens.spec.ts:590`, 21.5 s; fresh run = merge of module-08c `5650671e`, green 2026-12-08; then re-cut as `lane-Q/q2-08c-r` (rebase-only) for the merge) |
| G-5 | **#646 (b1) gate red on 05-net-flows CR-3/CR-8 (d)** (`05-net-flows.spec.ts:171`, kiosk: "Try again" not seen in 15 s). Investigation: pre-existing timing flake, 02b/05-owned: the dropped close-split reply leaves "Try again" on screen only ~90–200 ms (the close's live frames → CR-8 finishPay resend clears it); Playwright's polling (0/20/70/170/270 ms, then every 500 ms) can miss the window on a slow runner. CI 1/56 without b1 (pr/desk-qa15-fix d519c142; same tree re-run passed), local 18/18 pass on both trees; b1 adds no frame, no reply change, no latency. Side note: the three close frames each fire finishPay → 3 idempotent close-split resends in 2 ms (both trees) | **(a) pre-existing, not 08c** | **Ruled 2026-12-08: (a).** Standing rule (owner 2026-12-08, until the 02b/05 fixes land on module-02b-tk): an 08c PR whose only red is QA6-33 (G-4) or this test, same signature → ONE fresh run via a real commit; same test red again, or any other red → stop and report with the log; never loop, never touch the test. **Uses:** #646 (this board commit, 2026-12-08). Fix belongs to 02b/05 (hold the frames / the re-read until the error is asserted, or an observer) **Amended (owner 2026-12-08):** a fresh run = a small real task commit (e.g. its board line) or a re-cut onto the current module-08c as a new branch / PR; never merge module-08c into a task branch; only #633 uses a merge commit. **Uses:** #646 (green), #647 → re-cut #648 (green) |
| G-6 | **#659 (tk sync) gate red on `02b-tk-qa4.spec.ts:128` (tablet-landscape)**: menu-room race (`useMenuRoom`, `features/alerts/Banner.tsx:57-88`) vs the takeaway screen — for ~3 s the check sees 6 menu tiles ("Chicken Karahi", …) under the banner; the banner's auto-hide (`features/alerts/store.ts:13-14, 238`) then unmounts `.abns` and turns it into a null `.abns` crash (`getBoundingClientRect` of null, 10 s timeout). Pre-existing on module-02b-tk `7002cb18` (1/19 local); merged `7844d17b` 2/19 (CI 1, local 1). Not in 08c's diff (no 08c file under alerts, the takeaway order screen, the lock banner or hub `alerts/`). Evidence: failing tk trace `/tmp/claude-0/s/387450274059/scratchpad/sync/rep15/trace-tk-r3-02b-tk-qa4--QA-R4-UX-8-01d-437e6-covers-no-visible-menu-tile-tablet-landscape-repeat2.zip`, 15× summary `/tmp/claude-0/s/387450274059/scratchpad/sync/rep15/summary.txt`, logs `/tmp/claude-0/s/387450274059/scratchpad/sync/tl3.log` (#659 CI job 147916472598), `/tmp/claude-0/s/387450274059/scratchpad/sync/qa4-run1.log`, `/tmp/claude-0/s/387450274059/scratchpad/sync/rep15/tk-r3.log`. **Owner: 02b/01d.** Ruled (a) by the lead 2026-12-09: pre-existing; #659 gets ONE fresh run = this G-6 commit; red again → stop and report. Test, retries and 02b/01d files untouched. | lead ruled (a) |
| G-7 | **#684 (tk sync 1) `test hub (2/2)` red on `apps/hub/test/billing/reopen-bill.int.test.ts:1107`** ("no printer routed → … logged with ids only"): the test's CNIC `3520298765431` ends in `5431`, and it asserts the raw log line does not contain `5431`; the line held no CNIC — its own ms timestamp `"time":1796843054316` holds `…3054316`. Chance ≈ 1/1 000 per run; test from `2e87bf7c` (05). Local 3/3 green on the #684 tree. Not 08c. Log `/tmp/claude-0/s/387450274059/scratchpad/sync2/j148579512720.log` (CI job 148579512720). **Owner: 05** (fix idea: check the parsed fields, not the raw line). Rule D: one fresh run of #684 = this commit; test untouched. | rule D |
| G-8 | **#684 (tk sync 1) `e2e (kiosk 5/6)` red on `05-desk-qa17.spec.ts:126`** (QA17-2 "Enter with nothing open opens the bill waiting longest": `.dk-seg button:first-child .tk-chip` stayed "0" for 15 s, "a bill waits to pay"). **Same test, same signature red on module-02b-tk's own tip `1edf9c27`** (run 48376178985, job 148561405354) without 08c; green on #684's first head `1266a5ac`. Not 08c (no 08c file on the desk path). Logs `/tmp/claude-0/s/387450274059/scratchpad/sync2/k5.log` (#684 job 148579513792), `/tmp/claude-0/s/387450274059/scratchpad/sync2/tk-k5.log`. **Owner: 05.** Rule D: one fresh run = this commit; test untouched. | rule D |

## As-built decisions (AD): small gaps, plan Rec applied

| # | Gap | Ruling applied | Task |
|---|---|---|---|
| AD-1 | Projection interface is `{ name, eventTypes, apply, reset? }`, not `events` / `fold` | `sale_cost` uses the registry's names; behaviour as §5.1 | k1 |
| AD-2 | 05 registers its day-close appender at `billing/index.ts:186` (spec `:185`) | 08c registers after `registerBilling` in the hub boot (`server.ts`), so after 05's | b2 |
| AD-3 | `requireViewReports` at `reports.ts:633` | exported there (H-1) | q2 |
| AD-4 | writer is `apps/hub/src/engine-host/writer.ts` | cite fixed | — |
| AD-5 | hub snapshot schema is `BranchConfigSnapshotSchemaV4` (`config.ts:532`), not "V1" | A-1 / A-2 keys go on V4: `engine_settings.comp_reason_chip_kinds: z.array(z.string()).optional()`; top-level `meal_people` `.optional()` (elements `.passthrough()`) | P0.2 |
| AD-6 | `issue-registration-code.ts` lives in `apps/cloud/src/cli/` | cite fixed; test 31 uses that insert | P0.3 |
| AD-7 | `CompLinePayload` and `CompValues` live in the hub command file `orders/commands/comp-line.ts`, not in `@pos/events` | their widening moves from P0.2 to **c1** (its own file); P0.2 widens `LineComped` only | P0.2, c1 |
| AD-8 | `divRound` exists nowhere | 08c rounds every ratio with `roundMinor({ num, den })` (the same half-away rule, once per figure) through a small `divRound(num, den)` in `@pos/domain/src/inventory/sale-cost.ts`; 08d imports it instead of writing its own | P0.2 |
| AD-9 | `AuditEntity` TS union lacks `recipe` / `recipe_version` (DB CHECK has them) | w2 adds `'meal_person'` only; the older gap is noted, not fixed (not 08c's) | w2 |
| AD-10 | `bill_returns*` and `bill_returns_bill (bill_id, returned_at)` are in `0031_billing_returns.sql` | cite fixed | q2 |
| AD-11 | `reopen-bill.ts` is under `billing/commands/` | cite fixed | — |
| AD-12 | the hub reads `comp_reason_chips` nowhere today | c1 reads chips and kinds from `branchConfig()?.engine_settings` (in memory, 0 statements) | c1 |
| AD-13 | migration numbers | hub **0042**, cloud **0028** (re-checked at PR time) | P0.3 |
| AD-14 | Phase 0 P0.2 – P0.4 | one PR, one commit per task (rebase merge keeps them), the 08b AD-10 pattern | P0 |
| AD-15 | the `module-*` ruleset refuses a push of a merge commit to a new `module-08c` | `module-08c` created at the base head; the spec branch flattened into one docs commit, PR #627 | P0.1 |
| AD-16 | cloud tests share one DB | each cloud lane worktree uses its own `pos_test_<task>` | w1, w2 |
| AD-17 | `CommandCtx` has no logger | 08c's hooks take a logger by a bind at registration (the `bindDayClose({ clock, warn })` pattern, `billing/index.ts:183`) | b1, b2 |
| AD-18 | spec cites `close-business-day.ts:43–55` / `:101–121` | as found (`:45–56`, `:106–121`) | — |
| AD-20 | 0028's CHECK makes the base generic settings PATCH fail (500) on a chips-length change until B-1 exists | B-1's PATCH part (three shapes, typed + generic, #32 PATCH half) moved from **w1 into Phase 0**; w1 keeps A-1 / A-2 snapshot delivery, #32 delivery half, #38 cloud half. Side effect: the branch-settings version hash includes the kinds → one `CONFIG_STALE` per open owner app at deploy | P0 (w1) |
| AD-21 | `coverageBp` with revenue < 0 (a ±1 return residue) or covered > revenue | clamped to [0, 10 000]; revenue ≤ 0 → 10 000 (as revenue 0, C17) | P0.2 |
| AD-22 | out-of-row type-only client edits once `comp_reason_chip_kinds` joined `BranchEngineSettings`: `owner/branches/KitchenTiming.tsx` (`NumericKey` Exclude), `BranchSettings.test.tsx` number-input list | accepted (typecheck); the Kind select is u1's | P0 |
| AD-23 | #32 "first of two duplicate labels" cannot go through the wire (chips are unique ignoring case; a stored duplicate breaks GET) | covered by the pure C9 test (#4); the wire test uses reorder / rename | P0 |
| AD-24 | test kit: a fix return also adds a Rs 0 `return_of` line (no `ItemReturned`); a weighed remake has `quantity` null (C6: cost from the original's weight); `nextDay` runs the real `CloseBusinessDay` (raw close only with `{ raw: true }`); "D closed, D+1 not opened" keeps `business_day` with `closed_at` set | as built; lanes reuse `apps/hub/test/inventory/fixtures/*` | P0.4 |
| AD-25 | `lane-U/u1` (and possibly other `lane-*` names) already exist on origin from 08b | the task pushes to `<name>-08c` (u1 → `lane-U/u1-08c`); no force push | U |
| AD-26 | G-1 ruled (a) | `partial_items` names line-level drops only; a prepared item that cannot be exploded → `partial`, empty set (Dp-3); 08d's empty-set fallback marks every A-item `cooked_partial`. **08 v1.4.1:** P-5 / B11 "depth limit" wording | P0.2 |
| AD-27 | G-2 ruled (a) | chips-only / kinds-only settings PATCH = +0 statements (the locked branch row carries the stored chips), pinned at 7. **08 v1.4.1:** Part C §4.5 B-1 and 01b v1.18 §6.10 "+1" → "+0" | P0 (B-1) |
| AD-28 | k2 contract | `costLines(inputs, rows, { branch_id, now_ms })` → `{ new_lines, weight_change, skipped }`; `CostRow` documented in `cost-lines.ts` (read 1 `ORDER BY order_id, added_seq, order_item_id`; `orig_*` from the first original; `orig_linked_json` `{ item_id, quantity }`); a remake's status combines original + linked children by the deal rule; a header with a skipped / partial part is `partial`; a negative or oversized cost → null + `partial` | k2 |
| AD-29 | G-3 ruled (a) | hub `staff-roster` gains additive `no_pin_staff: [{ staff_id, name }]` (ids + names only; memory, statements stay 2, pinned); not narrowed by the 05a device profile (sign-in only), so on a `listed` device the picker = that device's PIN staff + every no-PIN person; u2 picker = PIN staff + `no_pin_staff`, the audit-staff workaround dropped. **08 v1.4.1 / 00 §6.19 / 01b B-1 as-built:** Part C O-2 assumed the client already had this list | g3 (#636), u2 |
| AD-30 | w2 statement counts | POST 8 / PATCH 9 measured (pgCounter), spec "≈ 9 / ≈ 10"; the spec's own POST script lists exactly the 8. **08 v1.4.1:** §6.8 counts → 8 / 9 (owner accepted 2026-12-08) | w2 |
| AD-31 | c1 who-ate drop log | `sale_cost.consumer_dropped` logged after the line guard, inside the writer tx only; a wrong PIN found after 01d's prepare may still have logged it (owner accepted 2026-12-08; noted in code, pin.ts untouched). `CompMeta` 3 fields required → 3 hub test files set them (ledger, remove-items, set-line-weight). `consumed_by` (id) also reaches devices in the comp request's `values` (§7 allows ids) | c1 |
| AD-32 | 02b spec number clash (lead 2026-12-08) | module-02b-tk owns 02b v1.0.49 (QA15); 08c's 02b rows O-1 – O-3 renumbered to **02b v1.0.50** on top of it (PR #633). Before taking a spec number, check `origin/module-02b-tk` first | — |
| AD-33 | 08b #28 guard (`inventory-key.int.test.ts`) grepped every hub file | scoped to Part B test 28's words ("no hub projection reads the key"): `apps/hub/src/inventory/` and imports from it exempt (Part B M-5: "used … lazily by 08c"); the rest of the hub and the engine stay clean | k2 (#631) |
| AD-34 | w1 out-of-row | `BranchEngineSettings.comp_reason_chip_kinds` required on the branch wire (PATCH stays partial; B-1), `staff-roles/service.ts` `?? []` dropped, `meal-people.test.ts` assertion; `meal_people` always sent (`[]`), ordered `meal_person_id COLLATE "C"`; `billing-settings.int.test.ts` scratch DB 27 → 28 | w1 |
| AD-35 | k1 | registry checkpoint UPDATE +1 per append (C19 / OQ-11 (a)) → 5 pins in other modules +1; `inputs_built` logged by a writer after-commit hook (existing `addAfterCommit`), only on a `BranchConfigApplied` commit; `server.ts` one registration line, `boot.ts` projection + boot warm. **08 v1.4.1 wording:** C19 "None is a statement" excludes the checkpoint UPDATE; the 01d / 00 / 02a whole-append pins move too | k1 |
| AD-36 | q1 coverage / status reading | a line is covered when its cost row is `costed` **and** its explosion under the applied config is not partial (`lineCoverage`, exported for q2 `uncovered_top`; reasons in §6.6 order); a deal only when every part is; an item is `partial` only when an exploded line touching it is (a money-only partial row keeps exact usage); a remake whose walk misses its first original is partial; DB read errors propagate (only the in-memory step never throws). **08 v1.4.1:** C17 text "costed and its explosion not partial" (test #23 m-14 needs it) | q1, q2 |
| AD-37 | q2 day row | §6.6 lists 5 reads and no separate day read; §6.4 read 1 (q1's merged `readDayLines`) returns line rows only, so the day row (`business_date`, `closed` = EXISTS BusinessDayClosed before the next open, Dp-11 pattern; no row → 404 `BUSINESS_DAY_NOT_FOUND`) rides in statement 4 (returns via `bill_returns_bill`). Counts stay 1 / 5 / 0 (403); an unknown id runs 4. **08 v1.4.1:** §6.6 "returns … (1), with the day row" | q2 |
| AD-38 | q2 per-line coverage for `uncovered_top` | q1's explode helper is not exported, so q2 runs `usageOf([line])` with a 1-minor probe invoice line: covered ⇔ 10 000 bp (same `lineCoverage` path, AD-36). Correct, but each costed line is exploded twice; `usage.ts` not touched (outside q2's row). **Z2 perf note;** a later additive `coverageOut` on `usageOf` would drop the probe | q2 |
| AD-39 | q2 silent-spec choices | remake live units with no `LineComped` → comp category `remake_quality` (no `comps[]` row); comped units no event names → `other`; `comps[]` = one row per `LineComped`, units trimmed latest-first by later voids (02b §3.4; a row may show 0); `voids[]` = one row per `ItemVoided` on non-deal lines (deal parts carry their own); `items[]`: `units_sold` = C12 sold, `cost_minor` = sold cost, `status` costed only if every line covered, `no_recipe` only if every line is, sorted by revenue desc, a fully comped item with no revenue has no row; `uncovered_top` = top 10 by revenue, tie by plain name compare, reason = first by §6.6's order; `fc_all_bp` = Σ the four rounded cells ÷ revenue; `revenue_minor` a decimal string in `totals` / `items[]` (number in `uncovered_top`, u3 type). **08 v1.4.1:** §6.6 wording | q2 |
| AD-40 | q2 out-of-row | `server.ts` one import + one registration line (AD-35 pattern); H-1's `view-reports` in `adminPermissions()` and `AdminAuthResponse` (additive), with 2 pinned auth tests (`admin-bootstrap`, `session-directory`) updated under H-1 comments | q2 |
| AD-41 | b1 + b2 integration | once both appenders are registered, hand-written cost rows in `usage.int` (4 tests) and `day-close.int` #13 were pre-empted by the real bill-close appender → those tests call `resetBillCloseAppenders()` (⚠️ [08c b1] comments); no source change. Test files `sale-cost-bill-close.int.test.ts` / `day-close.int.test.ts` (names differ from the plan's) | b1 (#646), b2 (#644) |
| AD-42 | u3 out-of-row (owner accepted) | hub admin nav/tile page.ts, routes.ts, client-dist.ts, server.ts registerClientDist, strings.ts nav key; deploy ship-client.sh (+test); client vite.config.ts, package.json, admin-food-cost/index.html, build-output.test.ts; test support node-dom.ts, tsconfig.test.json include ../hub/src/types; real-hub test in apps/client/test (S35 f lint). | u3 (#655) |
| AD-43 | "day report" for "Z report" | "day report" for "Z report" in the C18 note (05 R5-49 / QA5-49 guard) — 08 v1.4.1: C18 + §6.6 wording. | u3 (#655) |
| AD-44 | naan verdict, `recipe_not_in_config`, retention | rows costed, no return/credit; coverage strict per AD-36 (covered = costed AND explodes fully under the applied config; 08 v1.4.1 C17 wording). New reason `recipe_not_in_config` (before partial_cost in §6.6 order; UI "recipe changed or missing in the current config, usage not counted") via lane-Q/q2-fix; the food-cost-day query logs `sale_cost.recipe_not_in_config` once per request that finds such lines ({business_day_id, count, capped recipe_version_ids}, no names, 0 new statements, never throws) — not at day close (owner ruled (b): at a day's own close the version is always present). **08 v1.4.1:** §6.6 / C17 list the 5th reason `recipe_not_in_config` (before partial_cost) and the log. Retention accepted for the pilot: snapshot keeps published + 3 superseded versions per recipe → an old day's coverage can drop after a dish's 4th republish; money stays correct; 08d sheets frozen, unaffected. **Deferred (08 v1.4.1):** after the pilot the snapshot keeps every recipe version referenced by sale_line_costs of the last 35 days (08b change). | q2-fix (#653), u3 (#655) |
| AD-45 | plan gap: Z1 gap tests, Z2 perf files | no task row owned Z1 gap tests (#15 both cases, #24 SubmitOrder, #9 via theoreticalUsage, #14 real bill close) → test-only task z1-gaps; and the 08c perf files → test-only task z2-perf (typecheck only, never run here/CI). #32 stays under AD-27. | z1-gaps (#652), z2-perf (#654) |
| AD-46 | tk sync: spec renumber (lead 2026-12-08) | module-02b-tk @ `7002cb18` merged into module-08c by PR #659 (merge commit; replaces #633). The module took **02b v1.0.49** (QA15), **v1.0.51** (QA16) and **05 v1.0.74** (desk QA16), so 08c's files were renumbered, never the module's: `02b_Ordering_Spec_v1.0.49.md` (08c) → **`02b_Ordering_Spec_v1.0.50.md`** = the module's v1.0.49 + 08c's delta (rows O-1 – O-3 and their markers); `05_Billing_Spec_v1.0.74.md` (08c) → **`05_Billing_Spec_v1.0.75.md`** = the module's v1.0.74 + 08c's delta (rows Q-1, Q-2 and markers). The module's v1.0.49, v1.0.51 and 05 v1.0.74 are kept byte for byte. README lists 02b 1.0.49 → 1.0.50 (08c) → 1.0.51 (QA16; built on v1.0.49, so it does **not** carry O-1 – O-3: lead to rule) and 05 1.0.74 → 1.0.75 (08c). 00 Hub v1.17, 01a v2.16, 01b v1.18, 01c v1.6, Foundation v1.18 not taken on the module (unchanged). References updated in 08 v1.4 header, 08c-plan, this board, README, and 12 08c-authored code comments / test titles (comment text only). Migrations stay hub 0042 / cloud 0028 (the module added none). | — |
| AD-47 | final spec numbers (lead + owner 2026-12-09) | Lead cancelled the 02b v1.0.50 / 05 v1.0.75 reservation (the module moved past them). Final sync PR #684 (sync 1: module-02b-tk @ `1edf9c27`; sync 2: @ `5bd65b6d`, QA17 follow-ups), merge commit: each 08c spec = the module's newest (all its text and markers) + 08c's delta + the 08 v1.4.1 §B – §F as-built rows as "⚠️ Changed by 08 v1.4.1 (AD-n)". **05 v1.0.75 → v1.0.78** (on v1.0.77), **02b v1.0.50 → v1.0.53** (on v1.0.52), 01a v2.16 (on v2.15), 01b v1.18 (on v1.17), 00 v1.17 (on v1.16) — the last three still free. v1.0.75 / v1.0.50 kept as history. 08 v1.4 / v1.4.1 headers, v1.4.1 §B – §F headers (§C carry-forward: superseded), AD-46, README, 08c-plan, this board, 12 08c code comments updated. Sync-2 merge fix: 5 hub statement-pin files where 08c's `sale_cost` +1 and 02a v1.1.25 DN-78's `table_ordering` +1 met (both comments kept, pins +2 over the base). Migrations hub 0042 / cloud 0028 (still next free; the module's last 0041 / 0027; 08d-2 holds 0043 / 0029). | — |
| AD-19 | the C4a flag reads `ctx.state.business_day?.closed_at === null` (a null `business_day` → no re-cost) | as C4a | b1, b2 |

## Tasks

| Task | Lane | Branch | PR | State |
|---|---|---|---|---|
| P0.0 gap sweep | 0 | — | — | **done** (this board) |
| P0.1 cut + board | 0 | `lane-p0/p0.1-spec` | #627 → in the Phase 0 PR | superseded |
| P0.2 shared domain + events | 0 | `lane-p0/phase0` | #629 | **merged** |
| P0.3 migrations + O-3 | 0 | `lane-p0/phase0` | #629 | **merged** |
| P0.4 hooks registry + test kit | 0 | `lane-p0/phase0` | #629 | **merged** |
| k1 projection + memo | K | `lane-K/k1` → `lane-K/k1-r2` | #638 | **merged** `5408da89` |
| k2 costing core | K | `lane-K/k2` → `lane-K/k2-r` | #631 | **merged** `a02b3ab2` |
| b1 bill-close appender | B | `lane-B/b1-08c` → `-r2` | #646 | **merged** `3ffcbeab` (G-5 one fresh run) |
| b2 day-close appender | B | `lane-B/b2-08c` → `-r` | #644 | **merged** `adc6e1e0` |
| q1 `theoreticalUsage` | Q | `lane-Q/q1-08c` → `-r` | #642 | **merged** `b2adfc07` |
| q2 Food cost queries + H-1 | Q | `lane-Q/q2-08c` → `-r` | #647 → #648 | **merged** `8b25cd99` (G-4 one fresh run) |
| c1 `CompLine` who ate | C | `lane-C/c1-08c` → `-r` | #634 | **merged** `92c23dfb` |
| w1 cloud settings + snapshot keys | W | `lane-W/w1` → `-r2` | #640 | **merged** `637f981a` |
| w2 Meal people endpoints | W | `lane-W/w2` → `-r` | #632 | **merged** `b7ee3c38` |
| u1 owner app | U | `lane-U/u1-08c-r` | #643 | **merged** `d4cd65f9` |
| u2 staff "Who ate?" | U | `lane-U/u2-r` | #639 | **merged** |
| u3 hub admin Food cost | U | `lane-U/u3` → `-r` → `-r2` | #655 | **merged** `852048ec` |
| t1 races | T | `lane-T/t1-08c` | #649 | **merged** `9e4b2ea3` (all green, no G-row) |
| g3 roster `no_pin_staff` (G-3 (a)) | C | `lane-C/g3-no-pin-staff` | #636 | **merged** `9f85150e` |
| q2-fix `recipe_not_in_config` (AD-44) | Q | `lane-Q/q2-fix` | #653 | **merged** `64882978` |
| z1-gaps tests (AD-45) | Z | `lane-Z/z1-gaps-2` | #652 | **merged** `a06f693b` |
| z2-perf files (AD-45) | Z | `lane-Z/z2-perf` | #654 | **merged** `c1c673ca` (never run here; Z2 on the owner machine) |
| Z1 acceptance map + AD list + Z2 / Z3 lists | Z | `lane-Z/z1-board` | this PR | — |

## Z1 — acceptance map (filled 2026-12-08)


Source: `origin/module-08c` @ `c1c673ca` and `module-08c` (#655) (#35), refreshed 2026-12-08. Grep: `git grep -n -P "08c #N(?![0-9])" origin/module-08c -- ':!docs'` for N = 1..39 (184 hits, every hit read). PR per test file from `gh api pulls/N/files` of the merged PRs into `module-08c`.

Merged PRs: #629 P0 (P0.2–P0.4), #631 k2, #632 w2, #634 c1, #636 g3, #638 k1, #639 u2, #640 w1, #642 q1, #643 u1, #644 b2, #646 b1, #648 q2, #649 t1, **#652 z1-gaps, #653 q2-fix, #654 z2-perf**. Open: #633 (02b-tk sync, parked, G-4).


### Gaps at a glance (refreshed after #652, #653, #654; u3 = #655 merged)

| # | Status | Note |
|---|---|---|
| 35 | **covered** — UI half #655 (merged `852048ec`); perf half Z2 | UI half: 20 `[08c #35]` tests on `module-08c` (#655) (client + hub admin-page). Perf half: perf files merged in #654 (owner-run only, Z2); not a gate test |
| 32 | covered, AD | spec "+1 read pinned" → pinned **+0** (7), AD-27 (stays) |
| 24 | covered, AD note | 05 pin `[14, 14]` (Q-2 13 → 14); 08c's own meter "10 → 11, earlier 9" (different fixture, handler-only) |
| — | none MISSING, none partial on `module-08c` | #15, #24 SubmitOrder, #9 usage (same-day and cross-day), #14 bill-close voided-before-weighing and weighed-after-D-closed closed by #652 (AD-45). #11's usage half now shown by #652's #9 test (usage reads the costed grams) |

### Map

| # | Spec wording (short) | Test file(s) → test name(s) | PR(s) | Status |
|---|---|---|---|---|
| 1 | `usageShares`: removed / voided / comped units; later void takes comp last; remake all comp; dispositions | `packages/domain/src/inventory/sale-cost.test.ts:9` "[08c #1] usageShares: removed / voided / comped units; …" | #629 | covered |
| 2 | `invoiceLineNet` excl / incl; partial-return credit ±1 | `sale-cost.test.ts:37` "[08c #2] invoiceLineNet: exclusive …" | #629 | covered |
| 3 | `compCategoriesOf` trim latest first; 0 → empty | `sale-cost.test.ts:49` "[08c #3] compCategoriesOf …" | #629 | covered |
| 4 | C9 resolution: `trim(lower())`, first duplicate, other, renamed, absent kinds | `packages/domain/src/inventory/comp-categories.test.ts:19` "[08c #4] C9 resolution …" | #629 | covered (AD-23: duplicate-label case pure only) |
| 5 | Coverage: revenue 0 → 10 000; 82 % → 8 200 unreliable; deal all parts; `divRound` once | `sale-cost.test.ts:63` "[08c #5] coverage …" | #629 | covered |
| 6 | Cost cell: 3 × 1/3 → 1; null not summed, `uncosted_lines` | `sale-cost.test.ts:86` "[08c #6] cost cell …" | #629 | covered |
| 7 | Dine-in karahi ×2 + raita (`option_refs_json`) + naan: `OrderCosted { bill_close }` after `OrdersBilled`, same tx; plateCost once; naan no_recipe | `apps/hub/test/inventory/sale-cost-bill-close.int.test.ts:138` "[08c #7] dine-in karahi ×2 …"; `:204` "[08c #7, C8] inventory not configured …" | #646 | covered |
| 8 | Split bill: splits 1–2 none, split 3 one per order; seating 2 orders → 2 | `sale-cost-bill-close.int.test.ts:234` "[08c #8] 3 item splits …"; `:247` "[08c #8] a seating with 2 orders …" | #646 | covered |
| 9 | Reopen → add / void; C4 republish; same-day weight → `weight_change`, usage at 1 500 g; cross-day no re-cost; D closed / D+1 not opened; carried order | **cost half:** `apps/hub/test/inventory/cost-lines.test.ts:177, 186`. **hook half:** `sale-cost-bill-close.int.test.ts:260, 277, 289, 303, 320, 339, 354`. **usage:** `apps/hub/test/inventory/z1-gaps.int.test.ts`:190 "[08c #9] same-day … theoreticalUsage reads the re-costed quantity (usage at 1 500 g)", `:210` "[08c #9, C16, Q-B] cross-day … D's cost AND usage unchanged" | #631, #646, #652 | covered |
| 10 | Deal ×2 with g part: parts deal_qty 2 before deal; deal = dealCost; all parts no_recipe → deal no_recipe | `cost-lines.test.ts:139`, `:163`; `sale-cost-bill-close.int.test.ts:421` "[08c #10 / #16 read half, C6 t-3] deal ×2 with a g part …" | #631, #646 | covered |
| 11 | Weighed karahi by `LineWeightSet` grams; usage reads `sale_line_costs.quantity` | `cost-lines.test.ts:170`; usage of a weighed line from its costed grams: `apps/hub/test/inventory/z1-gaps.int.test.ts`:190, :210 (#9), `usage.int.test.ts:334, 363` (#16) | #631, #652, #642 | covered |
| 12 | `BillClosedEmpty`: no `OrderCosted`; day close costs | `apps/hub/test/inventory/day-close.int.test.ts:269` "[08c #12] BillClosedEmpty …" | #644 | covered |
| 13 | Day close: carried / open / fully voided → one `day_close` each, after `ZReportIssued`, before `BusinessDayClosed`; billed D+1; D+1 line → D+1 | `day-close.int.test.ts:186` "[08c #13] day close: carried order, BillClosedEmpty order and fully voided order …"; `:228` "[08c #13] carried to D+1 …" | #644 (+#646 AD-41 edits) | covered |
| 14 | No placing day → skip, `line_without_day` once; null quantity → partial; weight after placing day closed → no second cost, usage nothing, items partial, `uncosted_lines`; weighed while open → C4a | **cost:** `cost-lines.test.ts:194, 406`. **day:** `day-close.int.test.ts:280, 298, 319`. **real bill close:** `apps/hub/test/inventory/z1-gaps.int.test.ts`:235 "[08c #14] the weighed fish voided before weighing … OrderCosted { bill_close } has the fish partial, money null"; `:273` "[08c #14, C16, Q-B] a carried unweighed line weighed on D+1 … usage adds nothing, beef partial; food-cost-day uncosted_lines 1". Usage: `usage.int.test.ts:731` | #631, #644, #652, #642 | covered |
| 15 | Not configured → all no_recipe, cost 0; coverage 0 when revenue > 0; no config → hash / version null; pre-08c closed day → coverage 0, unreliable | `day-close.int.test.ts:334, 349`; `apps/hub/test/inventory/z1-gaps.int.test.ts`:135 "[08c #15] not configured …, revenue > 0 → … coverage 0 by theoreticalUsage and by GET food-cost-day (unreliable)"; `:152` "[08c #15] a day closed before 08c (sales, no cost rows) → coverage 0, unreliable" | #644, #652 | covered |
| 16 | Kitchen returns: fix excluded; remake comp, `return_of`; weighed remake (M-1); linked raita ×2 (M-2); remake of remake (m-1); g deal part remake; original sold; `remake_quality`; remake with no cost row (n-6) | **cost:** `cost-lines.test.ts:207, 218, 226, 253, 260, 282`. **read:** `sale-cost-bill-close.int.test.ts:383, 399, 421`. **usage:** `usage.int.test.ts:319, 334, 363, 378, 400, 415`. Report: `food-cost.int.test.ts:372` | #631, #646, #642, #648 | covered |
| 17 | `ItemsReturned` after close: units stay sold; revenue drops by credit net | `usage.int.test.ts:424` | #642 | covered |
| 18 | Revenue from `invoices.doc_json`: incl / excl, discount, reopen, 2-split, service charge, seating 2 orders 1 bill (N-3), carried part-paid (n-9) | `usage.int.test.ts:443, 460, 472, 489` | #642 | covered |
| 19 | Dispositions wastage / other / staff_meal / moved / null; deal void per-line (04 V3) | `usage.int.test.ts:286, 307` | #642 | covered |
| 20 | Attribution D vs D+1; two days one date; line between close and open → D (n-5); duplicate `ItemAdded` (N-2) | `usage.int.test.ts:533, 549, 571` | #642 | covered (`OrderCosted` side of n-5: `day-close.int.test.ts:228` AC_GAP) |
| 21 | `sold_after_count`; memo key M-4 | `usage.int.test.ts:587, 602` | #642 | covered |
| 22 | Rebuild byte-equal; republish before rebuild changes nothing | `apps/hub/test/inventory/sale-cost-projection.int.test.ts:98, 160` | #638 (+#644, #646) | covered |
| 23 | Cooked stock (R-b); version past 3 kept → partial (m-14); beef yield archived → `partial_items` (P-5) | **cost:** `cost-lines.test.ts:291`. **usage:** `usage.int.test.ts:708, 718, 731`; `:680` version gone from applied config stays uncovered (AD-36 / AD-44) | #631, #642, #653 | covered |
| 24 | Statement counts: CloseSplit last 13 → 14 + folds, earlier 13; CloseBusinessDay + 1; `theoreticalUsage` 3 (1 and 500 lines), EXPLAIN, `:order_ids`; SubmitOrder + 1 checkpoint only | **close:** `sale-cost-bill-close.int.test.ts:438, 456, 497`; 05 pin `apps/hub/test/billing/close-split.int.test.ts:1203` `[14, 14]`. **day:** `day-close.int.test.ts:483`. **usage:** `usage.int.test.ts:278, 747`. **SubmitOrder:** `apps/hub/test/inventory/z1-gaps-submit.int.test.ts:118` "[08c #24] SubmitOrder = + 1 checkpoint UPDATE only: handler unchanged, no 08c fold, order_lines statements unchanged, added_seq set" | #646, #644, #642, #652 (#638 k1 pins) | covered |
| 25 | Memo warmed in `onCommit` with hook's `next` (T-1); not in first close; two closes no build; boot once; throwing warm-up (n-3) | `apps/hub/test/inventory/inputs.int.test.ts:82, 119, 142, 161, 201` | #638 (+#646) | covered |
| 26 | `CompLine` who ate: no-PIN staff on every cascaded line; owner meal rules; 404s; 400s; approval; re-categorised → other + `consumer_dropped`; old stored request | `apps/hub/test/orders/comp-who-ate.int.test.ts:149, 168, 179, 203, 220, 232, 244, 259, 281, 299, 311` | #634 | covered |
| 27 | Older `LineComped` without fields parses; report reads other, no eater | `packages/events/src/events/order/order-costed.test.ts:76`; report half `apps/hub/test/inventory/food-cost.int.test.ts:286` | #629, #648 | covered |
| 28 | Failure isolation: bill appender throws; bad draft; day appender throws; transaction-ended error rethrown, retry one invoice (N-1) | **bill half:** `sale-cost-bill-close.int.test.ts:512, 523, 532`. **day half:** `day-close.int.test.ts:393, 409, 421, 449`. **t1 (fresh agent):** `apps/hub/test/inventory/sale-cost-races.int.test.ts:300, 337, 376, 441, 459` | #646, #644, #649 | covered |
| 29 | Deal rows (M-7); `uncovered_top` Less spicy → covered after empty recipe; days list (2 rows, newest first, 62, `view-reports`, requires_approval, 1 stmt); day detail totals, FC %, comps w/ names, voids, returned, staff meal cells, meal person names; 400 / 404 / open day; 5 statements, `bill_returns_bill` | `food-cost.int.test.ts:191, 226, 286, 300, 317, 355, 372, 381, 540, 564, 581`; AD-44 `recipe_not_in_config` reason + log: `:415, 449, 490, 512, 528` | #648, #653 | covered |
| 30 | `CloseSplit` ∥ `CloseBusinessDay`: no duplicate rows / second `OrderCosted` | `sale-cost-races.int.test.ts:135` "[08c #30] the last split close and the day close in flight together …" | #649 | covered |
| 31 | Cloud migration: old 5-label default; only "Other"; custom chips; default insert passes CHECK; CHECK refuses; release bump | `apps/cloud/test/settings/comp-chip-kinds.int.test.ts:61, 68, 76, 87, 94` | #629 | covered |
| 32 | Settings PATCH: chips + kinds saved and delivered; mismatch 400; chips alone keep kinds, new → other, **+1 read pinned**; `snapshot-v4` fixture | **PATCH half:** `comp-chip-kinds.int.test.ts:189, 193, 200, 204, 213, 219`. **delivery half:** `apps/cloud/test/config-sync/comp-kinds-meal-people.int.test.ts:68`; `apps/cloud/test/config-sync/snapshot-v4.int.test.ts:155` | #629, #640 | covered (pinned +0, AD-27) |
| 33 | `OrderCosted` fixtures, `.strict()`, lines min 1, `cost_basis` menu, registered, not in replay lists, no device audience | `order-costed.test.ts:13, 25, 54, 58`; live: `apps/hub/test/inventory/order-costed-audience.int.test.ts:21` | #629 | covered |
| 34 | Owner chips "Kind" select + Urdu; staff "Who ate?" required / optional (PIN + no-PIN); sends fields; approval card unchanged; Meal people page add / edit / archive / privacy note | **owner:** `apps/client/src/features/owner/branches/BranchSettings.test.tsx:456, 467, 480, 494, 506`; `apps/client/src/features/owner/meal-people/MealPeople.test.tsx:59, 70, 85, 98, 177`. **staff:** `apps/client/src/features/staff/orders/actions/who-ate.test.tsx:159, 178, 189, 202, 213, 225, 240, 252, 264, 275` | #643, #639 (#629 BranchSettings base) | covered |
| 35 | Hub admin Food cost: nav + tile iff `view-reports`; list, detail, "Menu cost", "Sales (by order day)", Why not covered, "Unreliable — 82 %", "—", Day still open. **Perf:** 40-line close ≤ +10 ms p95; `theoreticalUsage` ≤ 50 ms; `CloseBusinessDay` with / without | **UI (on `lane-U/u3-r2`):** `apps/client/src/features/admin/food-cost/FoodCost.test.tsx:107, 114, 126, 137, 159, 175, 196, 237, 257`; `apps/client/src/features/admin/food-cost/format.test.ts:8, 16, 25, 35, 41`; `apps/client/test/food-cost-hub.test.tsx:156, 209, 228, 240` (real hub); `apps/hub/test/admin/admin-page.int.test.ts:533, 563` (H-1 nav / tile, real sign-in). **Perf (merged, owner-run):** `apps/hub/test/inventory/close-split-costing.perf.test.ts:137` (R1); `peak-day-usage.perf.test.ts:66` (R2), `:115` (R4); `peak-day-close.perf.test.ts:109` (R3); gate guard `peak-day-fixture.int.test.ts:23` | **#655 (open)**; perf #654 | **#655** merged; perf → Z2 run |
| 36 | Hub migration O-3: refold fills `added_seq`; live fold; duplicate unchanged | `apps/hub/test/inventory/added-seq.int.test.ts:42, 50, 68` | #629 | covered |
| 37 | Meal people endpoints: POST "Abbu" 201 pinned, audit, bump; snapshot no phone; archive; 403; bad phone; 404; tenant_wide_write; migration at base | **endpoints:** `apps/cloud/test/meal-people/meal-people.int.test.ts:51, 99, 127, 169, 191, 211`. **migration half:** `comp-chip-kinds.int.test.ts:108, 124, 135, 140`. Snapshot no phone: `comp-kinds-meal-people.int.test.ts:95` (#38) | #632, #629, #640 | covered (counts 8 / 9, AD-30) |
| 38 | Hub snapshot keys absent → empty / other; unknown category → other, apply succeeds | `packages/events/src/config-comp-kinds.test.ts:8, 18, 31`; `comp-categories.test.ts:29`; cloud half `comp-kinds-meal-people.int.test.ts:95, 119` | #629, #640 | covered |
| 39 | Mixed-class invoices (per-mode tax, `spreadLineTaxes`): each line net once | `usage.int.test.ts:510` | #642 | covered |

### Story map (C§10.5) → PRs, for the board's empty PR column

| Story / ruling | Tests | PRs |
|---|---|---|
| R39-C6 bill-close snapshot (C1, C2) | 7, 8, 33 | #646, #629 |
| R39-C6 day-close appender (C3) | 12, 13, 14 | #644, #631 |
| R39-C6 config at close (C5) | 9 | #631, #646 |
| Q-C costing never blocks a close (C2a) | 28 | #646, #644, #649 |
| R39-C5 categories + who ate, Q-5 meal people (C9 – C11a) | 3, 4, 26, 27, 31, 32, 34, 37, 38 | #629, #634, #640, #632, #643, #639, #648 |
| R39-C10 / C11 void waste, moved (C13) | 19 | #642 |
| D12 comps / remake usage (C12, C14) | 1, 16 | #629, #631, #642, #646, #648 |
| S12 / R-c (C12 – C17) | 15, 19 – 21, 23, 24 | #644, #642, #631, #646, #652, #653 |
| Q-A / Q-B / Q-2 / Q-3 / Q-4 (C4a, C6, C16 – C18) | 9, 11, 14, 16, 20, 21, 29 | #631, #646, #644, #642, #648, #652, #653 |
| FC % ex-tax (C18) | 2, 18, 29, 39 | #629, #642, #648 |
| "unreliable below 95 %" (C17, C18) | 5, 15, 35 | #629, #644, #652, #655 |
| No work on the order path (C19) | 24, 35, 36 | #646, #644, #642, #652, #629, #654 (perf), #655 |
| One `ItemAdded` per line (C17, O-3) | 20, 36 | #642, #629 |


## Z1 — as-built AD list for 08 v1.4.1


Source: `docs/plans/08c-status.md` on `origin/module-08c` @ `8b25cd99` (AD-1 – AD-45, with G-4, G-5 and the G-5 rule amendment; no AD-19 gap: AD-19 sits at the end of the table) and G-1 – G-5 (all ruled). Wording marked **(board)** is the board's own "08 v1.4.1:" text; everything else is a drafted one-liner.

Version targets (final, AD-47): **05 v1.0.78** (on v1.0.77), **02b v1.0.53** (on v1.0.52), 01a v2.16, 01b v1.18, 00 v1.17, Foundation v1.18 (no bump); each as built per §B – §F below. *History (AD-32, AD-46):* **05 v1.0.75** (renumbered from v1.0.74, AD-46), **02b v1.0.50** (renumbered from v1.0.49, AD-32, AD-46), 01a v2.16, 01b v1.18, 00 v1.17, Foundation v1.18. The as-built notes below go on the **next** free number of each target at approval (Part C §4.5 rule).

Legend: **text** = spec text changes; **cite** = path / line correction only; **none** = process only, no spec text (listed for completeness).

---

### A. 08 Part C (→ 08 v1.4.1)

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

### B. 05 Billing (applied as **v1.0.78** on the module's v1.0.77, AD-47)

| AD | Section | Kind | Proposed text |
|---|---|---|---|
| AD-2 | Q-1 / A-3 registration | cite | "05 registers its day-close appender at `billing/index.ts:186`; 08c registers both hooks in the hub boot after `registerBilling` (`server.ts`)." |
| AD-41 | §6.12 Q-2 note | text | "Tests that stand in for the bill close with hand-written cost rows call `resetBillCloseAppenders()` (the test hub registers 08c's hooks by default)." |
| AD-35 | §6.12 / 05a pins | text | "Whole-append statement pins + 1 (`sale_cost` checkpoint UPDATE, C19)." |
| G-5 (ruled a) | — (not 08c) | follow-up | **#646 (b1) gate red on 05-net-flows CR-3/CR-8 (d)** (`05-net-flows.spec.ts:171`, kiosk: "Try again" not seen in 15 s): pre-existing timing flake, 02b/05-owned — the dropped close-split reply leaves "Try again" on screen only ~90–200 ms (the close's live frames → CR-8 finishPay resend clears it); Playwright polling (0/20/70/170/270 ms, then every 500 ms) can miss it. CI 1/56 without b1; local 18/18 both trees; b1 adds no frame / reply change / latency. Side note: three close frames → 3 idempotent close-split resends in 2 ms (both trees). **Ruled 2026-12-08 (a):** one re-run of #646 (module-08c merged in after q2); red again → report and hold; test untouched. Fix belongs to 02b/05 (hold the frames / the re-read until the error is asserted, or an observer). **Rule amendment (owner 2026-12-08):** a fresh run = a small real task commit (e.g. its board line) or a re-cut onto current `module-08c` as a new branch / PR; **never merge `module-08c` into a task branch**; only #633 uses a merge commit. No 08 text. |
| G-4 (ruled a) | — (not 08c) | follow-up | **#633 (module-02b-tk → module-08c sync) gate red on QA6-33** (`05-desk-qa6-screens.spec.ts:568`, kiosk): pre-existing desk race on module-02b-tk (hold TTL 10 s vs WS silence 10 s + reconnect; passes only via the frozen test-hub clock re-read); fails on e6de10f2 too (trace on 2/4; CI 5/77 without 08c vs 3/17 with, p≈0.15); no 08c code on the path. Test also expects 'Type the code again' (real text lowercase, shown only after `*`). **Ruled 2026-12-08 (a):** #633 parked (open, no CI retry, test untouched). Blocked on 02b/05: when their QA6-33 fix lands on module-02b-tk → merge it into #633 again, merge #633 as a merge commit on green. 08c lanes continue on module-08c; any lane that needs a tk change → stop and ask. No 08 text. |

### C. 02b Ordering (applied as **v1.0.53** on the module's v1.0.52, AD-47; the carry-forward rule is superseded: the file was built on the module's newest)

| AD | Section | Kind | Proposed text |
|---|---|---|---|
| AD-32 | O-1 – O-3 header | text | "08c's rows O-1 – O-3 are applied as **02b v1.0.50** (v1.0.49 is QA15's on `module-02b-tk`)." |
| AD-7 | O-1 (3) | cite | `CompValues` / `CompLinePayload` at `orders/commands/comp-line.ts:30, :46`. |
| AD-31 | O-1 (2), (3) | text | "`CompMeta`'s three fields are required (ledger, remove-items, set-line-weight tests set them); `sale_cost.consumer_dropped` logged after the line guard." |
| AD-29 | O-2, §8 | text | "The staff-meal picker = `staff-roster` PIN staff + `no_pin_staff` (00 §6.19 as built)." |

### D. 01a Restaurant setup (applied in **v2.16** on the module's v2.15, AD-47)

| AD | Section | Kind | Proposed text |
|---|---|---|---|
| AD-5 | A-1 / A-2 snapshot | cite | "Keys sit on `BranchConfigSnapshotSchemaV4`: `engine_settings.comp_reason_chip_kinds: z.array(z.string()).optional()`, top-level `meal_people` `.optional()` (elements `.passthrough()`)." |
| AD-34 | A-2 | text | "`meal_people` is always sent (`[]` when none), ordered `meal_person_id COLLATE "C"`; the hub still reads absent as empty." |
| AD-6 | A-1 | cite | default branch insert at `apps/cloud/src/cli/issue-registration-code.ts:93`. |
| AD-2 / AD-18 | A-3 | cite | 05's registration `billing/index.ts:186`; `close-business-day.ts:45–56`, `:106–121`. |

### E. 01b Staff roles (applied in **v1.18** on the module's v1.17, AD-47)

| AD | Section | Kind | Proposed text |
|---|---|---|---|
| G-2 → AD-27 | §6.10 PATCH statement line | text | **(board)** "+1" → "**+0** (the locked branch row read carries the stored chips); pinned at 7." |
| AD-34 | B-1 wire | text | "`BranchEngineSettings.comp_reason_chip_kinds` is **required** on the branch read wire (PATCH stays partial); `staff-roles/service.ts` no longer defaults it." |
| AD-20 | B-1 | text | "The branch-settings version hash includes the kinds → one `CONFIG_STALE` per open owner app at deploy." |
| AD-29 | B-1 as-built (board) | text | cross-reference to 00 §6.19 `no_pin_staff`. |
| AD-9 | §6.8 / `AuditEntity` | text (note) | "`AuditEntity` gains `'meal_person'`; it still lacks `recipe` / `recipe_version` (pre-existing, not 08c's)." |

### F. 00 Hub platform access (applied in **v1.17** on the module's v1.16, AD-47) and Foundation (v1.18, no bump)

| AD | Section | Kind | Proposed text |
|---|---|---|---|
| G-3 → **AD-29** | **00 §6.19** `staff-roster` query | text | **(board)** "Additive `no_pin_staff: [{ staff_id, name }]` from `noPinStaff()` (memory; statements stay 2); not narrowed by the 05a device profile (sign-in only)." |
| AD-40 | M89 / `AdminAuthResponse`; H-1 | text | "`view-reports` added to `adminPermissions()` and `AdminAuthResponse` (additive); `admin-bootstrap` and `session-directory` pins updated under H-1." |
| AD-42 | H-1 (2) §8 admin shell | text | "The Food cost nav entry / home tile show only with `view-reports` true **and** the client build shipped (`client-dist.ts`, `registerClientDist`, `ship-client.sh`); nav key in `strings.ts`." |
| AD-3 | H-1 (3) | cite | `requireViewReports` at `billing/queries/reports.ts:633` (spec `:618–621`), now exported. |
| AD-35 | M48 / 00 pins | text | "Every registered projection adds one checkpoint UPDATE per append (now incl. `sale_cost`); 00's whole-append pins + 1." |
| F-1 | Foundation §6.2 | none | applied as spec (`BUSINESS_DAY_NOT_FOUND`, `MEAL_PERSON_NOT_FOUND`); no as-built change. |

### G. Process only (no spec text)

AD-45 (z1-gaps / z2-perf test-only tasks), AD-14 (Phase 0 one PR, one commit per task), AD-15 (spec branch flattened, PR #627), AD-16 (per-lane cloud test DBs), AD-20 (B-1 PATCH moved into Phase 0 — plan change; spec note in 01b above), AD-22 (type-only client edits), AD-25 (`-08c` branch suffix), AD-32 (check `origin/module-02b-tk` before taking a spec number).

### Ruled G rows (summary)

| G | Ruling | AD | Spec change |
|---|---|---|---|
| G-1 | (a) | AD-26 | 08 Part B / Part C P-5 wording |
| G-2 | (a) | AD-27 | 08 Part C B-1 + 01b §6.10 "+0" |
| G-3 | (a) | AD-29 | 00 §6.19 `no_pin_staff`; 08 Part C O-2 / 02b O-2 |
| G-4 | (a) pre-existing | — | none (02b/05 fix; #633 parked, merge commit on green once fixed) |
| G-5 | (a) pre-existing | — | none (02b/05 fix); one re-run rule + amendment: fresh run = real task commit or re-cut, never merge module-08c into a task branch |
| G-6 | (a) pre-existing (02b/01d menu-room race) | — | none (02b/01d fix); one fresh run of #659 = the G-6 commit |
| G-7 | rule D, pre-existing (05: CNIC digits vs log timestamp) | — | none (05 fix); one fresh run of #684 |
| G-8 | rule D, pre-existing (05: QA17-2 desk e2e, red on module-02b-tk 1edf9c27 too) | — | none (05 fix); one fresh run of #684 |


## Z2 — perf list (owner machine / pilot box; never in the cloud or CI)


Plan Z2: "**Owner's machine / pilot box only (not cloud, not CI):** `pnpm test:perf` rows of #35 — 40-line last `CloseSplit` ≤ +10 ms p95 (warm and cold memo); `theoreticalUsage` on the 03a peak day ≤ 50 ms, split read 1 / read 2 / read 3 / in-memory; `CloseBusinessDay` with 08c vs without. Recorded on the board; the pilot-box run before go-live (DoD)." Sources: Part C test 35, C19, §12.1 DoD; board AD-35, AD-38, AD-45.

Perf files built by **#654** (`lane-Z/z2-perf`, merged; test-only task, AD-45), all in `apps/hub/test/inventory/`, project **perf-hub**; excluded from the normal gate (`apps/hub/vitest.config.ts` excludes `test/**/*.perf.test.ts`). No agent runs them.

| File | Rows |
|---|---|
| `close-split-costing.perf.test.ts` | R1 |
| `peak-day-usage.perf.test.ts` | R2, R4 |
| `peak-day-close.perf.test.ts` | R3 |
| `fixtures/peak-day.ts` | loader: 03a AD-27 normal peak day, seed 7 (`generateDay(7)`, 2 000 orders), every bill closed by the real `CloseSplit` with the appender |
| `peak-day-fixture.int.test.ts` | gate guard (normal gate, no clock): first 30 orders load, bill, cost; usage + Food cost covered; day closes |

### Setup

- [ ] Machine: owner's machine first (record as such); the **pilot box** (task-28 style, real disk, not the dev laptop) before go-live.
- [ ] `git checkout module-08c && git pull` (with #655 u3 merged if available); `pnpm install`; nothing else running (the script refuses if `/tmp/pos-perf.running` exists; `/tmp/pos-gate.lock` blocks overlap with the gate).
- [ ] **All 08c rows:** `pnpm test:perf apps/hub/test/inventory/`
- [ ] One row at a time:
  - R1: `pnpm test:perf apps/hub/test/inventory/close-split-costing.perf.test.ts`
  - R2 + R4: `pnpm test:perf apps/hub/test/inventory/peak-day-usage.perf.test.ts`
  - R3: `pnpm test:perf apps/hub/test/inventory/peak-day-close.perf.test.ts`
- [ ] (`pnpm test:perf` = `bash tools/test-perf.sh` → `vitest run --config vitest.perf.config.ts --project perf --project perf-hub --project perf-cloud <args>`; optional env `POS_PERF_OUT`, `POS_PERF_SEEDS`, `POS_PERF_POLICY`.) Results print to stderr as `[08c #35 R1]` … `[08c #35 R4 AD-38]` lines — copy them to the board.
- [ ] Budget: the peak-day loads have 1 h watchdogs each (`HOOK_MS = 3_600_000`); R3 loads 4 + 1 days. Plan for a long run.
- [ ] **Never** in the cloud or CI.

### Rows

- [ ] **R1 — last `CloseSplit`, 40-line bill** (`close-split-costing.perf.test.ts:137`): one dine-in seating, 4 orders × 10 lines (2 per station × 5 stations), one split. Variants round-robin per bill: `without` (appender reset), `warm` (memo built), `cold` (memo dropped → lazy build). **3 untimed warm-up bills per variant, then 101 samples per variant** (p95 = the 96th). Sample = the `CloseSplit` POST alone via Fastify inject (WAL + `synchronous=FULL`). **Pass: warm and cold p95 ≤ +10 ms over `without`.**
- [ ] **R2 — `theoreticalUsage` on the peak day** (`peak-day-usage.perf.test.ts:66`): day open, every line costed. 3 untimed warm-ups, **31 samples**; `first` (JIT cold) reported apart. Records **read 1 / read 2 / read 3 / in-memory** and the whole call. **Pass: p95 ≤ 50 ms (pilot box).**
  - [ ] Miss on read 3 → lever: a `sale_cost` fold of `ItemVoided` into a per-line disposition table (+1 fold on 04's void commands).
  - [ ] Miss on the in-memory step → lever: a per-day memo of explosions.
  - [ ] Any miss → **owner rules the C19 fallback before 08d-2 ships** (DoD).
- [ ] **R3 — `CloseBusinessDay` on the peak day, with 08c vs without** (`peak-day-close.perf.test.ts:109`): **one untimed warm-up close** on a small day (first 50 orders, with 08c), then **2 alternating pairs** (with, without, with, without), each sample on its own freshly loaded peak day, ONE close timed (POST via inject). `with` = 05's appender then `costOnDayClose`; `without` = only 05's. Records each run in order + 08c's share per pair. No spec budget: record both. (Isolates the day-close appender; the projection is registered in both — its order-path cost is R5.)
- [ ] **R4 — `food-cost-day` on the peak day, AD-38** (`peak-day-usage.perf.test.ts:115`): its 5 statements and the in-memory step timed separately, 31 samples. Recorded: the in-memory step beyond one `usageOf` over the day = an **upper bound of the probe explosion's share** (each costed line is exploded twice). No budget; if material → additive `coverageOut` on `usageOf` drops the probe.
- [ ] **R5 — order path (C19, 03a task 28; no 08c file):** the existing 03a run on the pilot box (e.g. `apps/hub/test/orders/submit.perf.test.ts`) now includes the `sale_cost` projection: `SubmitOrder` p99 vs the 50 ms gate (dev laptop 8.9 ms p99 before 08c); 00 #79 no-op budget 5 ms (≈ 7 ms already). 08c's standing cost: one checkpoint UPDATE per append (AD-35), `added_seq` in the `order_lines` INSERT + `order_lines_added_seq` entry, one `orders_not_day_closed` entry per `OrderPlaced`.
- [ ] **R6 — first boot after deploy:** the new projection catches up from seq 0 (whole event store); time it once on pilot data (spec: fine before the pilot). No file.

### Statement counts (pinned in the gate; context for the timings)

- [ ] q1 `theoreticalUsage`: **3** for 1 and 500 lines (`usage.int.test.ts:747`).
- [ ] q2 `food-cost-days` **1**; `food-cost-day` **5** (day row in statement 4, AD-37); unknown id **4**; 403 **0**; AD-44's `recipe_not_in_config` log adds 0.
- [ ] `CloseSplit` last split 13 → **14** (`close-split.int.test.ts:1203`), earlier 13; + 2 per `OrderCosted` (event row + fold).
- [ ] `CloseBusinessDay` **+1** handler read; + 2 per `OrderCosted` (`day-close.int.test.ts:483`).
- [ ] `SubmitOrder`: **+1** checkpoint UPDATE only, handler unchanged (`z1-gaps-submit.int.test.ts:118`).

### Record

- [ ] Board (`08c-status.md`), new "Z2 perf" table: machine, date, commit; R1 p50 / p95 per variant and Δ; R2 per-read split + whole p95; R3 each run + share per pair; R4 per-statement + in-memory + probe upper bound; R5 / R6 if run.
- [ ] Pilot box not available when 08c is otherwise done: owner-machine numbers recorded, 08c merges, the pilot-box run moves to 03a task 28's on-site check before go-live; **08d-2 not switched on at the branch until it passes** (DoD).


## Z3 — owner hand-check list


Plan Z3: "Owner hand check: **deferred to the module-08 end** (owner rule). The list goes to the board." Sources: plan Z3 row, Part C §12.1 DoD hand check, §8 client contract items 1–4, test 34 / 35 UI wording, AD-20, AD-29, the Urdu to-do files.

Run once on a **pilot day with no carried order, no cross-day reopen and no later return** (DoD), on the real hub + owner app + staff tablet + hub admin.

### 1. Figures (plan Z3 core)

- [ ] **Clean day's Food cost revenue vs the Z (C§12.1 formula)**, on a day with **no credit**:
  - exclusive prices: Food cost revenue = Z `sales.net_minor` (already excludes the service charge, `packages/domain/src/billing/report.ts:399`);
  - inclusive prices: = Z `sales.net_minor` − (Z tax rows − the service charge's tax rows).
  - On any other day a difference is expected and explained by the C18 note.
- [ ] **Karahi remake costed from the original**: return a weighed karahi as a remake → its cost uses the original's grams, options and linked children (C6); it shows in comps as `remake_quality`; the original stays sold.
- [ ] **Same-day reopen weight fix re-costed**: close, reopen the same day, 1 000 g → 1 500 g, re-close → cost moves to 1 500 g (`weight_change`).
- [ ] **Cross-day one not re-costed**: D's bill reopened on D+1, weight changed, re-closed → D's cost unchanged.
- [ ] **Owner meal with a meal person**: comp with an Owner meal chip, pick a meal person → the Food cost day shows the comp under Owner meal with that person's name.
- [ ] **"Why not covered" for "Less spicy"**: a karahi with "Less spicy" (no option recipe) → listed with "option has no recipe"; publish an empty recipe for it → next karahi covered.
- [ ] **Food cost page with `view-reports`**: an admin with `view-reports` (allowed and requires_approval) sees the nav entry + home tile; one with `not_granted` does not.

### 2. u1 — Owner app (C§8 items 1, 3; test 34 owner half)

- [ ] Settings → Ordering → Comp reasons: every chip row has a **"Kind"** select with the 5 labels (Guest (free), Remake / quality, Staff meal, Owner meal, Other); a change saves chips + kinds together; an added chip defaults to Other.
- [ ] After the deploy, an open owner app gets **one `CONFIG_STALE`** on the branch settings page (AD-20), then works.
- [ ] Settings → **Meal people**: list (active first, then archived), add (name + phone), edit, archive (asks first), restore; the privacy note "Phone numbers stay in your account; they are not sent to the restaurant's devices" is shown.
- [ ] Bad phone / name shows the inline error; nothing saved.

### 3. u2 — Staff comp dialog "Who ate?" (C§8 item 2; 02b O-2; test 34 staff half)

- [ ] Owner meal chip → **required** picker of active meal people; Send disabled until one is chosen; an archived person is not listed.
- [ ] Owner meal chip with no meal people → hint, Send stays disabled.
- [ ] Staff meal chip → **optional** picker listing PIN staff **and no-PIN staff** (AD-29: on a `listed` device = that device's PIN staff + every no-PIN person); Send works without a choice.
- [ ] Guest / other chips → no picker.
- [ ] Approval card (comp needing approval) **unchanged** — no "For {name}" (deferred, §12.4).
- [ ] Error paths: person archived meanwhile → "pick again", list refreshed.

### 4. u3 — Hub admin Food cost (C§8 item 4, §6.5, §6.6; test 35 UI half) — u3 = #655 merged `852048ec`

- [ ] Side-nav "Food cost" + home tile only with `permissions['view-reports']`.
- [ ] Day list: newest first; close / reopen / close on one date → 2 rows; at most 62 days.
- [ ] Day detail: every money figure labelled **"Menu cost"**; sales labelled **"Sales (by order day)"** with the C18 note.
- [ ] Coverage < 95 % → **"Unreliable — recipes cover N % of sales"**, with the **"Why not covered"** list under it.
- [ ] Revenue 0 → FC % shows **"—"**.
- [ ] Open day → **"Day still open — figures will change"**.
- [ ] Comps grouped by category with the eater's name for meals (staff and meal person, archived too); voids by disposition; **"Staff meals — voided" and "Staff meals — comped" side by side**; returned after the bill.
- [ ] AD-44: after a dish is republished 4+ times, an old day's "Why not covered" shows "recipe changed or missing in the current config, usage not counted"; money unchanged.
- [ ] Deal shows as one row (deal revenue, parts' cost); no part rows.

### 5. Urdu (native read)

- [ ] `docs/design/handoff/08c/urdu-todo.md`: 23 owner-app keys (`branches.chips.kind*`, `owner.nav.meal_people`, `meal_people.*`) — draft Urdu in `ur.ts`, each needs the native read.
- [ ] `docs/design/handoff/02b/urdu-todo.md`: `comp.who_ate`, `comp.optional`, `comp.who_ate_search`, `comp.who_ate_none`, `comp.who_ate_gone`, `comp.who_ate_changed` (08c O-2).
- [ ] u3's hub admin Food cost strings (once u3 lands; add to the 08c Urdu to-do if the admin pages are Urdu-checked).
- [ ] Urdu page check: owner Meal people page shows the Urdu privacy note; Kind select labels in Urdu.

### 6. Privacy (C11a)

- [ ] A meal person's **phone** never appears on the staff tablet, kiosk, KDS, hub admin, or hub logs (`sale_cost.*` lines carry ids / counts only).
- [ ] `OrderCosted` reaches no device (no frame on staff / cashier / KDS).

### 7. Failure behaviour (spot check, optional)

- [ ] A close on a branch with inventory not configured still pays and closes; Food cost shows the lines as uncovered (coverage 0, Unreliable).

- [ ] **AD-44 retention:** republish one dish's recipe 4 times, then open an old day's Food cost (a day that sold it) → the line shows "recipe changed or missing in the current config, usage not counted" in Why not covered; money figures unchanged.

