# 08c Sale cost — build board

Plan: `08c-plan.md`. Spec: `docs/specs/08_Inventory_Costing_Spec_v1.4.md` **Part C** (= 08c v1.1, APPROVED 2026-12-08), with 05 v1.0.74 (Q-1, Q-2), 02b v1.0.49 (O-1 – O-3), 01a v2.16 (A-0 – A-3), 01b v1.18 (B-1), 00 v1.17 (H-1), Foundation v1.18 §6.2 (F-1), Part B P-5. Integration branch: `module-08c`. Only the integrator (orchestrator session) edits this file.

> **Status (owner summary, newest first):**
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
| G-5 | **#646 (b1) gate red on 05-net-flows CR-3/CR-8 (d)** (`05-net-flows.spec.ts:171`, kiosk: "Try again" not seen in 15 s). Investigation: pre-existing timing flake, 02b/05-owned: the dropped close-split reply leaves "Try again" on screen only ~90–200 ms (the close's live frames → CR-8 finishPay resend clears it); Playwright's polling (0/20/70/170/270 ms, then every 500 ms) can miss the window on a slow runner. CI 1/56 without b1 (pr/desk-qa15-fix d519c142; same tree re-run passed), local 18/18 pass on both trees; b1 adds no frame, no reply change, no latency. Side note: the three close frames each fire finishPay → 3 idempotent close-split resends in 2 ms (both trees) | **(a) pre-existing, not 08c** | **Ruled 2026-12-08: (a).** Standing rule (owner 2026-12-08, until the 02b/05 fixes land on module-02b-tk): an 08c PR whose only red is QA6-33 (G-4) or this test, same signature → ONE fresh run via a real commit; same test red again, or any other red → stop and report with the log; never loop, never touch the test. **Uses:** #646 (this board commit, 2026-12-08). Fix belongs to 02b/05 (hold the frames / the re-read until the error is asserted, or an observer) |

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
| q2 Food cost queries + H-1 | Q | `lane-Q/q2-08c` | this PR | reviewed (2) → clear, gate |
| c1 `CompLine` who ate | C | `lane-C/c1-08c` → `-r` | #634 | **merged** `92c23dfb` |
| w1 cloud settings + snapshot keys | W | `lane-W/w1` → `-r2` | #640 | **merged** `637f981a` |
| w2 Meal people endpoints | W | `lane-W/w2` → `-r` | #632 | **merged** `b7ee3c38` |
| u1 owner app | U | `lane-U/u1-08c-r` | #643 | **merged** `d4cd65f9` |
| u2 staff "Who ate?" | U | `lane-U/u2-r` | #639 | **merged** |
| u3 hub admin Food cost | U | `lane-U/u3` | — | — |
| t1 races | T | `lane-T/t1-08c` | — | building (fresh agent, wrote none of B) |
| g3 roster `no_pin_staff` (G-3 (a)) | C | `lane-C/g3-no-pin-staff` | #636 | **merged** `9f85150e` |

## Acceptance map (C§10.5 → tests → PR) — filled at Z1

| Story / ruling | Tests | PRs |
|---|---|---|
| R39-C6 bill-close snapshot (C1, C2) | 7, 8, 33 | |
| R39-C6 day-close appender (C3) | 12, 13, 14 | |
| R39-C6 config at close (C5) | 9 | |
| Q-C costing never blocks a close (C2a) | 28 | |
| R39-C5 categories + who ate, Q-5 meal people (C9 – C11a) | 3, 4, 26, 27, 31, 32, 34, 37, 38 | |
| R39-C10 / C11 void waste, moved (C13) | 19 | |
| D12 comps / remake usage (C12, C14) | 1, 16 | |
| S12 / R-c (C12 – C17) | 15, 19 – 21, 23, 24 | |
| Q-A / Q-B / Q-2 / Q-3 / Q-4 (C4a, C6, C16 – C18) | 9, 11, 14, 16, 20, 21, 29 | |
| FC % ex-tax (C18) | 2, 18, 29, 39 | |
| "unreliable below 95 %" (C17, C18) | 5, 15, 35 | |
| No work on the order path (C19) | 24, 35, 36 | |
| One `ItemAdded` per line (C17, O-3) | 20, 36 | |
