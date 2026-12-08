# 08c Sale cost — Implementation Plan (spec 08 v1.4 Part C = 08c v1.1)

> **For agentic workers:** every task is TDD (failing test first, record the failure line, then implement). One task = one branch = one PR into `module-08c` = one commit after review. Cite spec sections in every commit. The spec wins over this plan; a spec–code contradiction stops the task.

**Goal:** build 08c v1.1 on the **hub** (`OrderCosted` at the last split close and the day close, same-day weight re-cost, `sale_line_costs`, `theoreticalUsage`, Food cost queries), the **cloud** (chip kinds, Meal people), and the **clients** (chips Kind, Meal people page, "Who ate?", hub admin Food cost page).

**Spec:** `docs/specs/08_Inventory_Costing_Spec_v1.4.md` **Part C** (APPROVED 2026-12-08; same text as `08c_Sale_Cost_Part_v0.6.md`), with its §4.5 rows as applied in **05 v1.0.74** (Q-1, Q-2), **02b v1.0.50** (O-1 – O-3; renumbered from v1.0.49, lead 2026-12-08: number clash with module-02b-tk QA15 v1.0.49), **01a v2.16** (A-0 – A-3), **01b v1.18** (B-1), **00 v1.17** (H-1), **Foundation v1.18** §6.2 (F-1), and Part B's additive **P-5** (`partial_items`). Cite as `C§x` (Part C section), `C<n>` (decision row), `#n` (Part C test).

**Starting point:** `module-02b-tk`. If `origin/spec/08c-sale-cost` is not yet in `module-02b-tk`, `module-08c` is cut from `module-02b-tk` and the spec branch is merged into it first (docs only). Builds after **08b** (on the base). **08d-1** may run in parallel in its own module branch; the shared pieces are listed under "Shared with 08d".

**Size:** Part C §11 = 11 tasks, 39 tests (1–39). This plan = 5 phase-0 tasks + 13 lane tasks + close. Lanes: **K** cost core, **B** hooks, **Q** queries, **C** comp, **W** cloud, **U** clients, **T** races (fresh session).

---

## Global rules (every task)

- **Branches:** integration branch `module-08c`. Task branch `lane-<L>/<task>`. Base = `origin/module-08c`, or the lane's previous unmerged task branch (stacked). Merge `origin/module-08c` before each push.
- **PR:** title `<task>: <title> [08 C§x]`; body: spec sections (C§…, C<n>, row Q-n / O-n / A-n / B-n / H-n / P-5), tests added with their failing-first output line, statement counts measured.
- **Commit:** one per task after review: `feat(08c): <title> [08 C§x; C§11 task N]`; for a 05 / 02b / 01a / 01b / 00-owned file: `feat(<module>): <title> [08c §4.5 <row>]`. End with the repo's Co-Authored-By line.
- **Review:** a **fresh reviewer subagent** reads the cited spec sections, the diff and these rules. **HIGH** tasks get a **second** fresh reviewer (statement counts, transaction safety C2a, frozen event shape §6.7, money rounding, never-throw).
- **Tests you run:** your own files (`TMPDIR=/dev/shm pnpm vitest run <files>`) and `pnpm -w typecheck` for the packages you touched. The full gate runs in CI. **Never `pnpm test:perf`** in the cloud or CI.
- **Tests:** names cite the spec: `it('[08c #14] …')`. Statement counts with the existing meters (hub db spy, cloud pg counter), never guessed. Handler statements and folds are counted separately (C§4.5 Q-2).
- **Money and quantities:** BigInt fractions inside, round **once** per figure (`roundMinor` / `divRound`); integer minor units; no floats.
- **Costing never throws** (Part B B9, B11; C2a): pure functions return `partial`. The two hooks catch everything and return `[]`, **except** an error that ended the transaction (`!db.inTransaction`) → rethrow.
- **Frozen shape:** `OrderCosted` v1 is exactly C§6.7. Any field change = stop and ask.
- **Files:** only the files of your task row. A spec–code mismatch, a missing helper or a contract change → stop, G-row in `docs/plans/08c-status.md`, ask the orchestrator.
- **Privacy:** a meal person's **phone** never appears in a hub table, snapshot, event, log line or device payload (C11a). Logs carry ids and outcomes only.

## Markers

| Marker | Meaning |
|---|---|
| **HIGH** | migrations, the costing hooks inside `CloseSplit` / `CloseBusinessDay`, the projection and refold, the frozen event, `theoreticalUsage`, statement counts. Two fresh reviewers |
| **Shared** | `packages/domain`, `packages/events`. Phase 0 only |
| **Cross** | a 05 / 02b / 01a / 01b / 00-owned file (`apps/hub/src/billing/`, `apps/hub/src/orders/`, `apps/hub/src/commands/close-business-day.ts`, `apps/hub/src/sync/`, `apps/hub/src/auth/`, `apps/cloud/src/modules/{config-sync,staff-roles}/`) |
| **UI** | `apps/client`; existing kit components only |

## Shared with 08d (whoever reaches it first builds it; the other imports)

| Piece | Spec | Where |
|---|---|---|
| `partial_items` from `explodeUsage` / `explodeStockItem` (additive) | Part B P-5 | `packages/domain/src/inventory/costing.ts` |
| `CostItem` flags `must_weigh_on_receipt`, `track_piece_count` | Part D Dp-15 | same file (`parseItem`) |
| The one `CostInputs` memo, warmed in `onCommit` with the hook's `next` config, keyed by the config object | C8, Dp-22 | `apps/hub/src/inventory/inputs.ts` |
| `BUSINESS_DAY_NOT_FOUND` | F-1 | `packages/domain/src/errors.ts` |
| Migration numbers | C§5, Dp-1 | next free **at PR time**; the lower number goes to whichever merges first |

Before P0.2 / k1, `git fetch` and check `origin/module-08d` (and `module-02b-tk`) for these. Already there → import it, no copy.

---

## Phase 0 — contracts, shared files, migrations (integrator, one session, sequential)

| # | Task | Spec | Files | Tests first | Marker |
|---|---|---|---|---|---|
| P0.0 | **Gap sweep** against the base (file:line in the board): `close-split.ts` `lastOpen` / `OrdersBilled` point; `registerDayCloseAppender` + 05's registration line; `applyAdded(tx, p, at)`; `planComp` / `CompMeta` / `CompValues`; `return-to-kitchen.ts` (`returnOptions`, remake build); `config-poller.ts` hook order and `onBranchConfigApplied` signature (`next`); `currentConfigEntry()`; `requireViewReports` (module-private) + `adminPermissions()`; `noPinStaff()`; `BranchConfigSnapshotSchemaV1` + `engine_settings`; `BranchEngineSettings` wire + generic PATCH keys; `invoices.doc_json` lines, `bill_orders`, `bill_returns_bill`; `events_stream` / `events_branch_stream`; `config_audit` CHECK (last written by `0019`?), `AuditEntity`, `owner_users` PK; last hub / cloud migration numbers; the shared pieces above on `module-08d`. Small naming / signature differences → apply, AD-row. A contradiction (contract, table, event, count, transaction order) → **stop and ask** | C§2, §4.1 | board only | — | — |
| P0.1 | Cut `module-08c` from `module-02b-tk` (merge `origin/spec/08c-sale-cost` first if it is not in the base); status board `docs/plans/08c-status.md` (task table, G / AD rows, acceptance map from C§10.5) | — | board | — | — |
| P0.2 | **Shared domain + events:** `errors.ts` F-1 (`BUSINESS_DAY_NOT_FOUND`, `MEAL_PERSON_NOT_FOUND`); `inventory/comp-categories.ts` (`COMP_CATEGORIES`, `MEAL_CATEGORIES`, `CONSUMER_KINDS`); pure `inventory/sale-cost.ts` (`usageShares`, `invoiceLineNet`, `compCategoriesOf`, coverage + cell rounding helpers); `costing.ts` P-5 `partial_items` + Dp-15 flags (if not on the base); `OrderCosted.v1.ts` exactly C§6.7 + fixtures + registration (no engine replay list, no device audience); `LineComped` 3 optional fields; `CompLine` payload + `CompValues` widening (schemas only); snapshot schema: `engine_settings.comp_reason_chip_kinds` (`z.array(z.string()).optional()`), `meal_people` (`.passthrough()`, optional); `BranchEngineSettings.comp_reason_chip_kinds`; Meal people wire schemas | C§4.4, C§6.7, C9, C11, C11a, F-1, P-5, A-1, A-2, B-1 | `packages/domain/src/{errors.ts,inventory/*}`, `packages/events/src/{events/order/OrderCosted.v1.ts,events/order/LineComped.v1.ts,config.ts,admin/*}` | **1–6, 27, 33**, 38 (schema half) | Shared, HIGH |
| P0.3 | **Migrations:** hub `NNNN_sale_cost.sql` exactly C§5.1 (`sale_line_costs`, `order_lines.added_seq` + `order_lines_added_seq`, `orders_not_day_closed`, refold by deleting the `orders` checkpoint); cloud `NNNN_comp_chips_meal_people.sql` exactly C§5.2 (A-0 chips default + "Other" removal, `comp_reason_chip_kinds` + backfill + CHECK, `meal_people`, `config_audit` CHECK re-add with `'meal_person'` — re-read the live list first, release bump). **Plus** 02b O-3 code: `applyAdded` takes `event.seq` as a 4th argument and writes `added_seq` in its existing `INSERT` (0 new statements) | C§5.1, §5.2, O-3, A-0, A-1, C11a | the two migrations; `apps/hub/src/orders/projection.ts` (`applyAdded` only) | **36**, 31 (migration half: old 5-label default, only "Other", custom labels, default insert passes the CHECK, release bump), 37 (migration half) | HIGH, Cross |
| P0.4 | **Hooks registry + test kit:** 05 Q-1 `apps/hub/src/billing/close-hooks.ts` (`registerBillCloseAppender`, ordered, repeat ignored, reset for tests) and the call in `CloseSplit` **at the last open split only**, after `OrdersBilled` / `BillClosed`, drafts appended in the same transaction (no 08c logic yet; an empty list changes nothing — 05's tests stay green); hub test fixtures: bill builders (split, two-order seating, deal with g part, weighed karahi, remake / fix return, carried order, cross-day reopen), `OrderCosted` writer for read-side tests, statement meter helpers | C2, Q-1 | `apps/hub/src/billing/{close-hooks.ts,commands/close-split.ts}`, `apps/hub/test/inventory/fixtures/*` | registry unit test; 05's close-split tests unchanged | Cross, HIGH |

**Phase 0 done** when P0.0–P0.4 are merged and CI on `module-08c` is green.

---

## Lanes

| Lane | Task | What | Spec | Files (own) | Tests first | Needs | Marker |
|---|---|---|---|---|---|---|---|
| K | k1 | **Projection + memo:** `sale_cost` projection (one registered projection; fold `INSERT OR IGNORE`, `weight_change` → `ON CONFLICT DO UPDATE`; `reset`); the module-08 memo `inventory/inputs.ts` (`WeakMap` by config object, warmed in `tx.onCommit` with the hook's `next`, inside a try; boot warm; lazy miss) | C§5.1, C4, C4a, C8 | `apps/hub/src/inventory/sale-cost/projection.ts`, `apps/hub/src/inventory/inputs.ts`, registration in the hub boot | **22, 25** | P0 | HIGH |
| K | k2 | **Costing core** `costLines(inputs, rows)`: deal parts before their deal; fix lines dropped; remake from the **first original** (bounded `WITH RECURSIVE` rows given), its weight, options, parent `deal_qty`, station-less linked children at the **child line's quantity** into `linked[]`; null quantity → `partial`, money null (no recipe beats no quantity); C4a re-cost rows; options from `option_refs_json` with quantity | C6, C4a, C14, C16 | `apps/hub/src/inventory/sale-cost/cost-lines.ts` | **10, 11**, 9 (cost half), 14 (cost half), 16 (cost half), 23 | P0 | HIGH |
| B | b1 | **Bill-close appender** `costOnBillClose`: read 1 exactly C§6.1 (one statement; placing day by the `MATERIALIZED` opens CTE; C4a only when the placing open is the newest **and** `ctx.state.business_day.closed_at === null`); one `OrderCosted` per order for new lines (`bill_close`), one per order for re-costed lines (`weight_change`); C2a (`safeParse` inside the try, rethrow when `!inTransaction`); 05 Q-2 counts (13 → 14 at the last split) | C§6.1, C2, C2a, C4, C4a, Q-2 | `apps/hub/src/inventory/sale-cost/bill-close.ts`, registration | **7, 8**, 9 (hook half), 24 (close half), 28 (bill half) | k1, k2 | HIGH, Cross |
| B | b2 | **Day-close appender** `costOnDayClose`: registered after 05's; read 1 over `orders WHERE day_closed_at IS NULL` (index `orders_not_day_closed`), same shape as b1; a line without a placing day skipped (`sale_cost.line_without_day`); C2a; 01a A-3 count | C§6.2, C3, C2a, A-3 | `apps/hub/src/inventory/sale-cost/day-close.ts`, registration | **12, 13, 15**, 14 (day half), 28 (day half) | k1, k2 (∥ b1) | HIGH, Cross |
| Q | q1 | **`theoreticalUsage`** exactly R-c: 3 statements (read 1 = `order_lines_added_seq` range with both bounds; read 2 = invoices of the **distinct** bills; read 3 = one `events_stream` pass, `:order_ids` bound from read 1); `usageShares`; `explodeUsage` memoised per C19 key, `partial_items` ORed into status; coverage by revenue; `sold_after_count`; revenue via `invoiceLineNet` ± by series | C§6.4, C12 – C19 | `apps/hub/src/inventory/usage.ts` | **17, 18, 19, 20, 21, 39**, 16 (usage half), 23 (usage half), 24 (usage half) | k1 (rows via the P0.4 writer; ∥ k2) | HIGH |
| Q | q2 | **Food cost queries** `GET /admin/queries/food-cost-days` (1 statement) and `food-cost-day` (5 statements: reads 1, 2, 3 widened to `ItemVoided` + `LineComped`, returns via `bill_returns_bill`, `staff_names`); deal rows and comp rows (C§6.6); `uncovered_top`; meal person names from the snapshot; **00 H-1 server**: `adminPermissions()` + `view-reports` (allowed or requires_approval), `requireViewReports` exported and called in `handle` | C§6.5, §6.6, H-1, C17 (Q-4) | `apps/hub/src/inventory/queries/food-cost.ts`; `apps/hub/src/auth/staff-directory.ts`, `apps/hub/src/billing/queries/reports.ts` (export only), `@pos/events` `AdminAuthResponse` | **29** | q1 | Cross |
| C | c1 | **`CompLine` who ate + category stamping:** C11 rules (owner meal requires an active meal person from the snapshot; staff meal optional, PIN and no-PIN staff; others none; 400 path `consumed_by`, 404 `STAFF_NOT_FOUND` / `MEAL_PERSON_NOT_FOUND`); C9 `trim(lower())` first match; `CompMeta` carries 3 fields → every cascaded `LineComped`; approval `values` defaults; `apply` re-resolves and drops; 0 new statements | C§6.3, C9, C11, O-1 | `apps/hub/src/orders/{commands/comp-line.ts,ledger.ts}` and the comp approval apply | **26** | P0 | HIGH, Cross |
| W | w1 | **Cloud settings + snapshot keys:** 01b B-1 three PATCH shapes on the typed **and** generic settings PATCH (`repository.ts:807`, +1 read), 400 path `comp_reason_chip_kinds`; 01a A-1 / A-2 snapshot builder (`engine_settings.comp_reason_chip_kinds`, tenant `meal_people` names only, +1 statement); `snapshot-v4` fixture gets 2 kinds | B-1, A-1, A-2 | `apps/cloud/src/modules/{staff-roles,config-sync}/…` | **32, 38**, 31 (wire half) | P0 | Cross |
| W | w2 | **Meal people endpoints** `GET` / `POST` / `PATCH /v1/admin/meal-people` (owner only; 08a write pattern: `withIdempotency`, row, `config_audit 'meal_person'`, tenant-wide bump; `403 tenant_wide_write`; validation; ROUTE_CASES + cross-tenant list) | C§6.8, C11a | `apps/cloud/src/modules/meal-people/` (new), `apps/cloud/src/lib/config-audit.ts` (`AuditEntity`), route cases | **37** | P0 (∥ w1) | — |
| U | u1 | **Owner app:** Settings → Ordering → Comp reasons "Kind" select per chip (5 labels, saved with the chips); Settings → **Meal people** page (list, add, edit, archive, privacy note); i18n (urdu-todo) | C§8 items 1, 3; A-1 | `apps/client/src/features/owner/{settings,meal-people}/*`, `api/cloud-admin.ts`, i18n | **34** (owner half) | P0.2 (stubs), then w1, w2 | UI |
| U | u2 | **Staff comp dialog "Who ate?":** after an Owner meal chip a **required** picker of active Meal people (Send disabled until chosen); after a Staff meal chip an optional picker of all staff (PIN and no-PIN); sends `consumed_by` / `consumed_by_kind`; approval card unchanged | C§8 item 2; O-2 | `apps/client/src/features/staff/orders/` comp dialog | **34** (staff half) | P0.2 (stubs), then c1 | UI, Cross |
| U | u3 | **Hub admin Food cost:** side-nav "Food cost" + home tile when `permissions['view-reports']`; day list; day detail ("Menu cost", "Sales (by order day)" note, Unreliable mark, "Why not covered" list, comps by category with eater names, voids, staff meals voided / comped side by side, returned, "Day still open"); "—" when revenue 0 | C§6.5, §6.6, §8 item 4; H-1 | `apps/client/src/features/admin/food-cost/*`, admin shell nav | **35** (UI half) | P0.2 (stubs), then q2 | UI |
| T | t1 | **Races and transaction safety, by a session that wrote none of B:** `CloseSplit` ∥ `CloseBusinessDay` (no duplicate rows / costs, test 30); a transaction-ended error (`SQLITE_FULL` simulated: `inTransaction` false) → rethrown, no invoice, no command row, the retry issues exactly one invoice (28, N-1 half); 5 runs green. A failure is **not** fixed here: failing test + G-row | C2a, C§7 | `apps/hub/test/inventory/sale-cost-races.int.test.ts` | **30**, 28 (transaction-ended case) | b1, b2 | HIGH |

### Lane launch schedule (as parallel as the dependencies allow)

1. **Phase 0** (P0.0 → P0.4) by the orchestrator, sequential.
2. **Wave 1, all at once (7 subagents):** k1, k2, c1, w1, w2, u1 (stubs), u3 (stubs). u2 starts on stubs too if the session can hold 8.
3. **Wave 2:** k1 merged → **q1**. k1 + k2 merged → **b1 ∥ b2**.
4. **Wave 3:** q1 merged → **q2**. b1 + b2 merged → **t1** (a fresh subagent). c1 merged → u2 on the real command. w1 + w2 merged → u1 on the real routes. q2 merged → u3 on the real queries.
5. UI tasks merge last, each after its backend.

---

## Close (orchestrator)

| # | Task |
|---|---|
| Z1 | Board complete: every test 1–39 mapped to a merged PR (acceptance map C§10.5); G-rows ruled; as-built AD-rows listed for an 08 v1.4.1 patch |
| Z2 | **Owner's machine / pilot box only (not cloud, not CI):** `pnpm test:perf` rows of #35 — 40-line last `CloseSplit` ≤ +10 ms p95 (warm and cold memo); `theoreticalUsage` on the 03a peak day ≤ 50 ms, split read 1 / read 2 / read 3 / in-memory; `CloseBusinessDay` with 08c vs without. Recorded on the board; the pilot-box run before go-live (DoD) |
| Z3 | Owner hand check: deferred to the module-08 end (owner rule). The list goes to the board: a clean day's Food cost revenue vs the Z (C§12.1 formula), a karahi remake costed from the original, a same-day reopen weight fix re-costed and a cross-day one not, an owner meal with a meal person, "Why not covered" for "Less spicy", the Food cost page with `view-reports` |
| Z4 | PR `module-08c` → `module-02b-tk` (or the branch the owner names) **on the owner's word only**, gate green |

---

## Orchestrator prompt (owner pastes into a fresh Claude Code web session)

```
Repo: arsiihere/pos. Tum 08c build ke ORCHESTRATOR ho. Pehle yeh parho: CLAUDE.md, docs/plans/08c-plan.md (POORA), docs/specs/08_Inventory_Costing_Spec_v1.4.md Part C POORA (+ Part B ka P-5 marker, Part D ke Dp-15 / Dp-22 rows), aur in specs ke "Changed by 08c v1.1" markers: 05_Billing_Spec_v1.0.74.md, 02b_Ordering_Spec_v1.0.49.md, 01_Restaurant_Setup_Spec_v2.16.md, 01b_Staff_Roles_Spec_v1.18.md, 00_Hub_Platform_Access_Spec_v1.17.md, 00_Foundation_Spec_v1.18.md §6.2. (Agar ye files module-02b-tk par nahi hain to origin/spec/08c-sale-cost se parho.)

GOAL: 08c ko plan ke mutabiq POORA build karo — Phase 0 → lanes K, B, Q, C, W, U, T → close Z1 — FULL SPEED, MAXIMUM PARALLEL SUBAGENTS.

SETUP:
- `module-08c` ko `origin/module-02b-tk` se cut karo. Agar `origin/spec/08c-sale-cost` us mein merged nahi to pehle usay `module-08c` mein merge karo (sirf docs). `main` aur `module-02b-tk` ko KABHI touch mat karna; `module-08c` → `module-02b-tk` ka PR mat banana — wo main kahunga.
- 08d-1 kisi aur session mein `module-08d` par chal raha ho sakta hai: plan ka "Shared with 08d" table follow karo — `partial_items`, CostItem flags, `apps/hub/src/inventory/inputs.ts`, `BUSINESS_DAY_NOT_FOUND`, migration numbers. Pehle `origin/module-08d` check karo; jo wahan ho chuka, import karo, copy mat karo.
- Ek clone; HAR parallel subagent apni git worktree mein (Agent tool, isolation "worktree"; denied ho to `git worktree add` se alag folder). Push/fetch ek waqt mein ek — git proxy 2 se zyada concurrent ops par 429; 429 aaye to 5s ruk kar ek dafa retry. Force-push allowed na ho to nayi branch naam se push karo.

PARALLELISM (dependencies ke andar MAXIMUM — idle subagent slot mat chhodo):
1. Phase 0 (P0.0 → P0.4) tum khud sequential. P0.0 gap sweep: chhota naming/signature farq → apply + AD-row in docs/plans/08c-status.md; spec–code CONTRADICTION (contract, table, event, count, transaction order) → RUK kar mujh se ruling.
2. Phase 0 merge hote hi EK SAATH (wave 1): subagents K1 (k1), K2 (k2), C1 (c1), W1 (w1), W2 (w2), U1 (u1 stubs par), U3 (u3 stubs par), U2 (u2 stubs par).
3. k1 merge → Q1 (q1). k1 + k2 merge → B1 (b1) aur B2 (b2) PARALLEL.
4. q1 merge → Q2 (q2). b1 + b2 merge → T1 (t1) — NAYA subagent jis ne B ka code nahi likha; race/transaction test fail ho to fix mat kare: failing test + G-row, aur mujhe batao.
5. U tasks apne backend (c1 / w1+w2 / q2) merge hone ke baad real routes par tests chala kar aakhir mein merge.
Har waqt jitne tasks ki dependencies poori hon, un sab ke subagents ek saath chalao.

HAR TASK (har subagent ko plan ki "Global rules" aur apni task row prompt mein do):
- TDD: failing test pehle (failure line PR body mein). Test names `[08c #N]`. Statement counts meter se (hub db spy, cloud pg counter), handler aur folds alag. BigInt fractions, round once. Costing kabhi throw na kare; hooks C2a (catch → [], magar !inTransaction par rethrow). OrderCosted shape bilkul C§6.7. Meal person ka phone kabhi hub/snapshot/event/log/device par nahi. Sirf task row ki files.
- Apne test files + touched packages ka typecheck: `TMPDIR=/dev/shm pnpm vitest run <files>` aur `pnpm -w typecheck`. KABHI `pnpm test:perf` nahi.
- Branch `lane-<L>/<task>`, PR into `module-08c`, commit message plan ke format mein, end mein repo ki Co-Authored-By line.
- Review: ek FRESH reviewer subagent; HIGH par DO fresh reviewers (statement counts, C2a transaction safety, frozen event, rounding, never-throw, phone privacy). Findings fix karo, phir merge.
- MERGE PERMISSION (sirf module-08c): reviewers clear + CI gate green → task PR ko module-08c mein rebase-merge kar sakte ho. module-02b-tk aur main mein kabhi nahi.

STATUS: docs/plans/08c-status.md har merge ke baad (sirf tum edit karoge). Har wave ke baad 3–5 line Roman Urdu/English update: kya merge hua, kya chal raha hai, koi ruling chahiye to kya.

STOP CONDITIONS (ruk kar pucho): spec–code contradiction; kisi approved spec ka contract / table / event / statement count / transaction order badalna; OrderCosted shape mein koi farq; plan se bahar file; CI gate 2 koshishon ke baad bhi red; t1 ka koi test fail.

END: Z1 (acceptance map: tests 1–39 har ek merged PR se mapped; as-built AD list for 08 v1.4.1), Z2 ki perf list aur Z3 ki hand-check list board mein likh kar ruk jao. Z2 meri machine par chalega; Z4 mere kehne par.
```

---

## Self-review (writer, 2026-12-08)

- Every Part C §11 task maps to a plan task: 1 → P0.2; 2 → P0.2; 3 → P0.3 (cloud half) + w1; 3b → w2 + u1; 4 → P0.3 (hub half) + k1; 5 → k2; 6 → P0.4 (registry) + b1; 7 → b2; 8 → c1; 9 → q1 + q2; 10 → u1, u2, u3 (+ Z2 perf).
- Every test 1–39 appears in a task row: 1–6, 27, 33 P0.2; 36 P0.3; 22, 25 k1; 10, 11, 23 k2; 7, 8 b1; 12, 13, 15 b2; 17–21, 39 q1; 29 q2; 26 c1; 32, 38 w1; 37 w2; 34 u1 + u2; 35 u3 (+ Z2 perf rows); 30 t1. Split tests (9, 14, 16, 23, 24, 28, 31) name each half's owner.
- The race / transaction-safety tests sit in a lane that did not write the code under test (t1).
- No engine file in any row; `OrderCosted` is in no replay list and no device audience (P0.2, #33).
- 05 / 02b / 01a / 01b / 00 files appear only in Cross rows that name them; `CloseSplit` is touched once (P0.4), its counts by b1.
