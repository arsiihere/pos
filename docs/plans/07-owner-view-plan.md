# 07 Owner View — Implementation Plan (spec 07 v0.9.2)

> **For the builder:** every task is TDD. Write the failing test first and record its failure line in the commit body. Then implement and run the gate. One task = one commit: `feat(07): <title> [07 §x]`. For a 05 or 08 file it is `feat(05): … [07 §4.3; 05 R29]` or `refactor(08): … [07 §3.3]`. Every commit ends with the repo's Co-Authored-By line. Push only with the gate green.

**Spec:** `docs/specs/07_Owner_View_Spec_v0.9.2.md` (owner design round 2026-12-12; §16 maps every change to its batch; batch 1 was planned on v0.9.1 and amended in place, batches 2–6 follow v0.9.2). Screens in batch 6 come from `docs/design/handoff/07-owner-view/`. **Reviews:** `docs/reviews/07_*.md` (the last is `07_v0.9_targeted_check.md`). **Inherits:** Foundation v1.18, 00 HPA v1.18, 01a v2.16, 05 v1.0.35+, 08 v1.4.3. The spec is not edited. If code and spec disagree: stop, add a G-row to `docs/plans/07-status.md`, and ask the owner.

**Branch:** `build/07-owner-view`, cut from `review/07-owner-view` @ `f10356d`. That holds `main` @ `a5a2334`, the spec's own base. `gate.yml` runs on `build/**`.

**Base facts checked against the code (2026-12-11):**

| Fact | Where |
|---|---|
| Hub migrations end at `0043_inventory.sql` → 07 takes **`0044_owner_view.sql`** | `apps/hub/src/db/migrations/` |
| Cloud migrations end at `0029_inventory_receiving.sql` → 07 takes **`0030_owner_view.sql`**, unless one merges first (§5.4: "number assigned at merge") | `apps/cloud/src/db/migrations/` |
| `buildReport` | `packages/domain/src/billing/report.ts:221` |
| `ReportDocInput` | `packages/domain/src/billing/docs.ts:904` |
| `ZReportIssued` schema (`.strict()`) | `packages/events/src/events/hub/ZReportIssued.v1.ts` |
| `loadReportInput` (statements 1–9) | `apps/hub/src/billing/queries/reports.ts:368` |
| `INVOICES` (statement 1) | `reports.ts:46` |
| `SHIFTS` (statement 2) | `reports.ts:95` |
| `DAY_EVENTS` (statement 5) | `reports.ts:172` |
| `allOpen` (= `OpenBillRow[]`) | `reports.ts:387` |
| Day close parses the Z with `ZReportIssuedPayload.parse` | `apps/hub/src/billing/lanes/day-close.ts:468` |
| `CHECK_PRINTED_AT`, `CHECK_PRINTED_AS_OF` | `apps/hub/src/billing/check-printed.ts` |
| `foodCostDay` (reads 1–4 + staff names; throws `BUSINESS_DAY_NOT_FOUND`) | `apps/hub/src/inventory/queries/food-cost.ts:187` |
| `registerAuditAction` | `packages/domain/src/audit.ts:647` |
| `AUDIT_ACTIONS` | `audit.ts:87` |
| The registry is sealed when the projection is built | `apps/hub/src/audit/projection.ts:17-19` |
| The import-time registration pattern | `apps/hub/src/orders/unpaid-audit-map.ts` |
| `openReadOnly` | `apps/hub/src/db/connection.ts:13` |
| `defineQuery` | `apps/hub/src/queries/registry.ts:43` |
| `requireViewReports` | `reports.ts:663` |
| Statement counter | `apps/hub/test/helpers/statement-counter.ts` (hub) |
| | `apps/cloud/test/helpers/pg-counter.ts` (cloud) |
| `ROUTE_CASES` | `apps/cloud/test/helpers/route-cases.ts` |
| `registerTenantScope` | `apps/cloud/src/plugins/tenant-scope.ts` |
| `restoreBump` | `apps/cloud/src/cli/restore-bump.ts` |

**Statement pins this plan asserts** (spec §7.1, §6, §12.2, T5, T11, T27):

| Path | Pin |
|---|---|
| Owner build, closed session | **12** |
| Owner build, open session | **21** (pricing cache warmed) |
| Push | **3** (pending read, results update, status update) |
| Each hub read (`owner-days` / `-home` / `-sales` / `-leaks`) | **2** |
| Cloud ingest | **3** |
| Cloud reset | **1** |
| Cloud `days` | **1** |
| Cloud `branches` / `home` / `sales` / `leaks` | **2** each |
| 05 X / Z report | **10 / 6**, unchanged |
| Whole-append pins (`pre-08c + 3`) | **unchanged**: 07 adds no projection (R1). The `OwnerSyncReset` append is pinned like every other single hub-stream append. |

**Gate:** `TMPDIR=/dev/shm flock /tmp/pos-gate.lock -c "pnpm -w typecheck && pnpm -w lint && pnpm -w test"` before every push. No timing asserts in the gate. P1 and P2 live in `*.perf.test.ts`, never run in the cloud or in CI.

**Test names cite the spec:** `it('[07 T7] E6 fires on print → void → reprint')`.

**Not built (spec §12.3, §1.3):** anything in "Deferred until needed", 07k, 06, 07c, 07d, CSV export. A tempting extra goes to `yagni-review`, not into the code.

**Spec v0.9.2 (§16) changes to this plan.** Where a task row below says less, this table wins.

| Item | Batch / task | What changes | Test |
|---|---|---|---|
| A1 | 1.7 (done, in place); 4.1, 4.3, 4.4 | `owner_sync_state.last_ok_at`; `status_at` = last change; the push status update sets `status_at` only on a change and `last_ok_at` on every `ok` (still 1 statement); new hub read `owner-sync-status` (**2 statements**; `{ status: 'starting' }` with no row); the `MODULE_PAGES` row's `query` is that read | T28 |
| A2 | 1.8 (done); 2.x fold; 3.x rules | void evidence `after_print`; `leaks.void.after_print_count` / `_minor` over all voids; E6 reads the count; every rule row gets `target: { tab, kind, ref }` | T7 |
| A3 | 1.8 (`meta.utc_offset_ms`, done); 2.x fold; 3.x merge / baseline | clock-hour buckets from `day0` (`hubTime(clock).utc_offset_ms`); merge by index; usual by clock time, label rounded down to :00 / :30 | T29 |
| A4, G-13, G-14 | 6.x client | owner-app Dashboard nav + landing; hub page back link; Reset disabled with a reason when offline / key refused | T23 |
| A5 | 2.x fold | comp = report comps − removals | T30 |
| A6 | 1.8 (done); 2.x fold | `live.open_bills[]` `ref` (`bill:` / `order:` / `seating:`) + `due_minor` from `OpenBillRow` | T30 |
| A7, G-10 | 3.x compose | `baseline: { weekday, dates, n }`; per-kind whole-day usual | T30 |
| G-8 | 3.x compose; 4.x hub read; 6.x | `yesterday` on `.home` (the previous closed doc joins the doc statement; no new statement) | T30 |
| G-9 | 6.x cloud `days` | rows carry `sales_minor`, `bills`, `z_no`, `closed` | T30 |
| G-11 | 1.8 (done); 2.x fold | `live.fiscal.acked` | T30 |
| **G-5** (owner 2026-12-12; into spec §5.3 items row at the next bump) | 2.0 (schema); 2.3 fold; 6.x categories view | Deals stay in `items`, exactly as `foodCostDayFrom` returns them: a row carries `item_id` **or** `deal_id` (plus Food cost's `line_kind`, its row key), `category_id` null for a deal; the categories view groups null under "Deals". Deal headers and parts follow Food cost's own rules (C1, m12): no double counting | T2 (a day with a deal) |
| **G-6** (owner 2026-12-12; into spec §7.1 read 9 list at the next bump) | 2.4 read 9 | `item_removed` and `order_cancelled` feed no leak kind (nothing was cooked or charged; 05's day report does not count them either, `reports.ts:189`). Both are dropped from read 9's action filter: it reads 5 actions. Read 9 stays 1 statement (pins closed 12 / open 21 unchanged) | T3 (read 9 returns none on a day with cancelled orders) |

**QA round 1 rulings (owner 2026-12-13).** Fix pass on `build/07-qa1-fix` (lead: server) and `build/07-qa1-fix-screens` (lane D: client), merged into `build/07-owner-view` only after QA round 2 passes. Spec text follows at the next bump where a row says so.

| Finding | Ruling | Who / where | Test |
|---|---|---|---|
| **Q07-1** BLOCKER | Margin "—" for any item with uncosted units; Food cost's "Unreliable — recipes cover N %" note on the items card; categories the same. Server: optional doc `sums.items_meta { coverage_bp, revenue_minor, open_units }` (Food cost's own figures; merge weights coverage by revenue, any doc without it → null); Sales view `items_coverage { coverage_bp, unreliable }` (spec §5.3, §3.6 at the next bump) | lead (server, `6a04fc60`); lane D (card) | owner-day, compose, build-items (T2) |
| **Q07-2** BLOCKER (01b People page, not 07) | Cloud staff reads return only the token's allowed branches' staff and assignments; Reset PIN outside them → 404 `STAFF_NOT_FOUND`. A person in no branch is seen only by a full-tenant owner (owner 2026-12-13; the tenant's branches ride the same statement, list still 7) | lead (`4046bb08`, `c6c20292`) | `staff-roles/branch-scope.int.test.ts` (owner-a) |
| **Q07-3** | The client never recomputes "usual"; Home, All-branches card and hub page show compose's value; one shared function rounds the % | lane D | same input → same % on all three |
| **Q07-4** | A rule with ref null opens its kind and scrolls to + highlights that kind's section | lane D | client |
| **Q07-5** | A date with two sessions: Sales / Leakage show the whole date; header "Sat 5 Dec · whole date (DR-0029 + DR-0030)". No API change | lane D | client |
| **Q07-6** | Header chip and status strip follow the range shown (7 days / 28 days / custom); drill headers name their real date | lane D | client |
| **Q07-7** | Range baselines use the history pool: both range reads give compose every doc read, the range's own included (still 2 statements) | lead (`e30ab85e`) | hub `queries.int` + cloud `read-range.int` (Mon 7 Dec usual) |
| **Q07-8** | Confirmed by the Z (8 Dec −500 approved): the API sends `cash.shifts[].state = "approved"`, the screen said "Sign-off waiting". Client only: show the state the API sends | lane D | client |
| **Q07-9** | Food cost counts units on open bills the same way (units from the order lines, not invoices; same `foodCostDayFrom`), so the count stays and is labelled "includes N on open bills (not yet charged)"; N = `items_meta.open_units` (Food cost's counting on lines with no invoice line, a part / option child following its parent), Sales view `items_open_units` | lead (`6a04fc60`); lane D (label) | build-items (an open day) |
| **Q07-10** | Sign-out revoked the refresh token, but inside the 30 s rotation grace the previous token still got the (revoked) successor and a fresh 60-min access token. The grace now refuses a revoked successor. Access token ttl stays 60 min | lead (`ef63c830`) | `owner-auth/sign-out-client.int.test.ts` |
| **Q07-11** | Leaving a drill re-reads at once; a figure older than 2 min without a successful read dims with "As of", never "Live" | lane D | client |
| **Q07-12, Q07-28** | Tab, range, picked day and open kind live in the URL hash; Back and refresh keep them | lane D | client |
| **Q07-31** | Keep the hub tile; its line adds "· last sent HH:MM" (`last_ok_at`). No banner | lead (`0c9b80ab`) | `admin-page.int` (T28) |
| MINOR: fiscal row | No fiscal adapter (`none`) → `live.fiscal` null → no fiscal row (spec §5.3 at the next bump) | lead (`ea02e39f`) | build-open, compose, rules (E10), OwnerView |
| Other MINOR / NIT | Fixed as reported: layout overlaps, 14 px, "None" on past days, "No approver" bucket, void help text, waste item name, dates on shift rows, Yesterday card dates, 7-day label, hour axis from opening, kg for weighed items, Urdu date LTR + singular, badge spacing, C card "No data yet", All-branches date chip + as of, "1 time", past-day wording, average bill label, median line, pill colour, "Parking SEDAN", Pick dates affordance, sidebar overlap in ur | lane D | client |
| **Q07-40** (v0.9.4) | `money.taxes` = the day report's tax lines 1:1 (`payment_class`, `tax_code`, `tax_profile_id`, `rate_bp`, `label`, `tax_minor`); `OwnerDaySchemaV1` edited in place; merge keys on the four ids | lead (`eaf697a6`) | fold, merge, owner-day schema, hub build-closed (= the Z lines) |
| **Q07-41** (v0.9.4) | A usual of Rs 0 from ≥ 2 dates is a usual. Compose already returns 0 (not null); the QA text is the client's display | lead pins it (`5eda0496`); lane D displays it | compose |
| **Q07-44** (v0.9.4) | "As of" = the data time: head `as_of` (live open session: hub build time / cloud `open_as_of`; else the latest close; never `now`) and `not_live_since` (= `last_push_at` while E15′ fires), on every view and each All-branches card. Cloud compose `now` = `last_hub_time` while not live, so ages stop | lead (`6be76db3`); lane D shows it | compose, hub `queries.int`, cloud `read-home` / `read-branches` |
| **Q07-47** (v0.9.4 BLOCKER) | Push envelope `hub_seq` (hub-stream head, in the pending statement; push still 3). `branch_owner_sync.max_hub_seq` + sticky `needs_reset` (unmerged 0030 edited in place). Ingest step 2a: same generation and (`needs_reset` or `hub_seq` < `max_hub_seq`) → `needs_reset = true`, `reset_required`, nothing else stored, **2 statements**; step 4 restarts `max_hub_seq` when the generation rose; a Reset restarts both (still 1). E15′ `needs_reset` on any view of the branch | lead (`3cca04c5`) | ingest-store, reset, migration, hub push, rules; T18b drill 3 = the QA drill |
| **Q07-48** (v0.9.4) | `earlier_hub` = row generation < `branch_owner_sync.generation` (same sub-select, no new statement); an earlier-hub open session has no live section | lead (`31c600f6`) | visibility (after a Reset every row is labelled until re-pushed) |
| **Q07-49** | Reset with an ended admin sign-in: the dialog closes, sign-in opens and says nothing was reset | lead (`eafd3d6b`) | `admin-page.int` (T26) |
| **Q07-31** (v0.9.4 §7.4) | The tile's "last sent" and "Offline since" in 12-hour local time ("7:01 PM") | lead (`b97ed67e`) | `admin-page.int` (T28) |
| **Q07-5, Q07-26, Q07-50** (v0.9.4) | owner-home without an id = the newest business **date**, its sessions merged; with an id = that session alone (`scope: 'session'`), no usual comparison when its date has 2+ sessions. Yesterday = the **previous business date** merged, its own weekday's usual and baseline (`OwnerYesterday`: `business_date`, `weekday`, `sessions[]`, `baseline`). Still 2 statements on hub and cloud | lead (`8788e185`); lane D: headers, card | compose, hub `queries.int`, cloud `read-home`, adapter contract |
| **Q07-36** | Parking leak label reads the car type upper-case ("Parking SEDAN") | lead (`048ef27b`) | `fold-leaks.test` |
| **Q07-17** | Waste rows name raw ingredients and packets: the names map adds the cost inputs' stock items (config `stock_items` holds prepared items only). No new statement | lead (`923002dc`, `7c556ec6`) | hub `names.test` |
| **Q07-42** | `OwnerBranchCard.open` (= the home's open flag; false with no session) so a card tells closed from live | lead (`24e739b7`) | compose |
| Lane D merge 1 | `build/07-qa1-fix-screens` @ `acd509cd1` merged (`217f791b`); urdu-todo.md kept both sides. Gate 22 green | lead | gate 22 |
| Lane D merge 2 | `build/07-qa1-fix-screens` @ `97e0ac96` merged (`54f2af8f`): Q07-44, Q07-45 + needs_reset, Q07-42/46/18, Q07-26, Q07-20/50 (Yesterday weekday = `weekdayName(y.weekday)`, 0 = Sun), Q07-19, Q07-40 names. Gate 23 green | lead | gate 23 |
| **v0.9.5 §19** (owner 2026-12-13) | Q07-43: compose returns ≤ 50 rule rows (`RULES_ROWS_MAX` 50, `24cb0ab6`); Home 12 + "N more" in place, badge = strip = `total` (lane D). Needs a Reset: `not_live` / `not_live_since` on every view head (`22dda772`); banner on every view, only open-session figures dim (lane D). Q07-23: item rows carry `weighed?: true` from config `requires_weighing`, merged as any (`76bdef60`; the owner chose the field, spec text at the next bump); "N orders" on screen (lane D); kg deferred (§12.3). Help texts reworded (lane D). T18b (3) expects `reset_required` (already so) | lead + lane D | rules, compose, merge, owner-day, hub `build-items.int` |
| **OwnerDay shape rule** (QA kit, owner 2026-12-13) | The Q07-40 tax rows changed `OwnerDaySchemaV1` under `schema_version` 1, so docs from the older build would be refused (`DOC_INVALID`) for good and never rebuilt (the hub rebuilds only the last 14 dates or a lower `schema_version`). Harmless: v1 never shipped. **Rule: after the first release, every OwnerDay shape change bumps `OWNER_DAY_SCHEMA_VERSION`** (the hub then rebuilds every closed doc) **and adds a new pinned file; a pinned file never changes.** Before the first release a v1 change edits `owner-day.shape.v1.json` in the same commit. Guard: `owner-day.shape.test.ts` compares `z.toJSONSchema` of each version's schema with `packages/events/src/owner-view/shapes/owner-day.shape.v<N>.json` (read with `readFileSync`, so `vitest -u` cannot rewrite it); the current version must be the newest pinned one, and every pinned file keeps its schema | lead | events `owner-day.shape.test` |
| **QA round 2** (v0.9.6 §20, owner 2026-12-13) | Rulings below; lane D builds the client findings (Q07-52–59, 61, 11, 19, 25, 37, 42; Q-1, Q-4, Q-8) on `build/07-qa1-fix-screens`. Q07-10 accepted for the pilot (deferred) | lead / lane D | — |
| **Q07-51** (v0.9.6 BLOCKER) | `open_as_of` = the time of the open-doc version the cloud **holds**: `now` only when the held hash is current, the build time while the open doc is current but unpushed, `pushed_at` of the held version while a newer one is pending or set aside, null when none is held (pending statement, push still 3). A set-aside doc retries when rebuilt with a new hash (STORE_SQL clears `push_error`), plus boot and 24 h | lead (`742451f8`) | push.int, worker.int; restore drill = the QA steps (Data delayed ≤ 5 min, never Live with old figures, recovers on its own) |
| **Q07-60, Q07-62** | Tile: set_aside > 0 → main state "1 day / N days not accepted" (never "Up to date" beside it); reset_required → the §7.2 banner on the admin home | lead (`9f81201b`) | admin-page.int |
| **Q-3** | The hub page's "as of" = the worker's last check of the open session (max with the build time); no new statement | lead (`da5e4713`) | queries.int |
| **Q07-1** (v0.9.6 BLOCKER) | Item rows carry Food cost's own `status` (costed / partial / no_recipe), schema v1 + pinned shape edited in the same commit; merge / categories combine it (same → same, else partial). Client: margin only when costed, else "—" | lead (`3dfa2e3b`) / lane D | build-items.int (13 Dec no_recipe + partial, 8 Dec deal), merge, compose |
| **Q-5** | Read 9 also takes `item_removed` rows whose line showed on a printed check → Void value, `after_print`, E6; removals before any print stay out (G-6). Read 9 still 1 statement | lead (`f278021f`) | build-leaks.int (T5 pins unchanged) |
| **Q-2** (owner 2026-12-13, option A) | Ingest statement 1 (the lock) records `stale_hub_seen_at` (cloud time) for a lower-generation push (0030 edited in place; still 1 statement). E15′ `hub_replaced` when the current generation is silent > 3 min **and** `stale_hub_seen_at` > `last_push_at`; no 3-min window on the lower push (the refused hub stops pushing, §7.2 unchanged); cleared by the current generation's next push. Text "The branch hub needs a Reset (was it replaced?)" | lead (`38c5ae36`, client `2715fb1f`) | rules, ingest-store, migration, restore drill (3c) = QA S343 |
| **Q07-57, Q07-19 card fields** (lane D ask, 2026-12-13) | `OwnerBranchCard.not_closed_earlier_hub` (the shown session is from an earlier hub and never closed, = head `not_closed_earlier_hub` non-empty) and `synced` (the cloud has a push from the branch: `last_push_at` not null; false → "Not synced yet"). From the existing sync row; still 2 statements. Spec text at the next bump | lead | compose, read-branches (T22) |
| **QA round 3** (v0.9.7 §21, owner 2026-12-14) | Rulings below; lane D builds the client findings (Q07-64, 67, 69 banners, 70–73, 19 / Q-12, Q-11, Q-8, Q07-65 labels) and the layout audit on `build/07-qa1-fix-screens` | lead / lane D | — |
| **Q07-63** (v0.9.7 BLOCKER) | Staff takings = 05's `takings_by_taker.amount_minor` as is (already in − out); the fold no longer subtracts `out_minor` | lead | build-open.int (cash refund: Σ staff = Σ methods), queries.int (7 dates) |
| **Q07-65** (v0.9.7 BLOCKER) | `/branches`: statement 1 picks a date per branch (`business_date`; else its open session's date, else newest; `previous=true` → its date before). View `business_date` null when cards differ. Still 2 statements | lead | read-branches (B opens 14 Dec while A's 13 Dec is open) |
| **Q07-66** | Ingest: `open_as_of = hub_time` when the push stores or confirms the open doc, else the sent value. Still 3 statements | lead | ingest-store, restore drills (quiet 6 min, after Reset, set-aside retry) |
| **Q07-68** | After-print removal found by any bill of the order (bill_orders, seating, bill key; open or paid) via 05's `ORDER_CHECK_SHOWED_BEFORE` in `check-printed.ts`; the key is a JOIN term only (R4-M-2) and stays out of 07's folder, so the T24a scan is unchanged. Read 9 still 1 statement | lead | build-leaks.int (open takeaway) |
| **Q07-69** (server half) | An earlier-hub open session shown → compose `now` = `last_hub_time` (home, range, card) | lead | read-home (T21) |
| **Q07-19** (owner 2026-12-14) | `OwnerPushRequest.utc_offset_ms` (required); `branch_owner_sync.utc_offset_ms` (0030 in place); card `last_push_at` + zone without a session; home / range 404 (no day) details carry `last_push_at`, `utc_offset_ms`. Ingest still 3; home / range 404 with no id now 2 statements | lead | events push, hub push.int, ingest-store, read-branches, read-home, read-range |
| **CI: owner layout audit** (owner 2026-12-14) | `playwright.owner-audit.config.ts` is one timed item (`owner-audit`) of the kiosk lane set in `tools/ci/e2e-shard.mjs`; the shard given it runs it after its files (`gate.yml` e2e, `lane-e2e.yml`); no new CI job. Measured 52.4 s on CI | lead | `e2e-timings.json` |
| **QA round 4** (v0.9.8 §22, owner 2026-12-14) | Server below (lead); lane D builds the client findings (Q07-74, 75, 71, 58, 78–84, 86–90, Q07-19 / Q07-79 client half) and the audit (text-overlap check, Q07-85 fixtures, the missing states, new shots) on `build/07-qa1-fix-screens` | lead / lane D | — |
| Push zone field (owner 2026-12-14) | §22's "hub_tz (IANA)" is recorded wrongly: the built field `utc_offset_ms` (integer, as `meta.utc_offset_ms`) stands; the spec row is corrected at the next bump | lead | — |
| Q-19 | No code change needed: the real RemoveItems / void cascade marks the header and every part, and `usageShares` takes removed and voided units out, so Food cost and Item sales never count a removed deal. QA's 13 Dec rows (Naan 12 / 480, Soft drink 2 / 300) are full-price sales. Guard test in food-cost.int (T5 deal, removal by the real command) | lead | 08 at its next bump: nothing to change |
| Q07-76 | Read 9 adds the line's kind and parent and names a deal header by its deal (`COALESCE(item_id, deal_id)`), still 1 statement; the fold folds a part's value into its header's row (the newest earlier row of the same action), so a deal is one row "Karahi combo × 2" at its whole value and counts once (after_print too) | lead | build-leaks.int |
| Q-21 | Read 3 marks a sale `undone` when a reopen credit of this session names it (a credit with no bill_returns row), as 05's report counts bills; still 1 statement. The timeline counts a bill once, at its first sale not undone; Σ order-type bills = Σ hour bills = Z bills | lead | fold.test, build-leaks.int |
| Q-17 | The pending read takes a set-aside doc whose `push_error_at` is ≥ 5 min old (3 statements unchanged); a refusal sets it aside anew, an acceptance clears it; new hash, boot and 24 h stay | lead | push.int |
| Q07-77, Q-18 | `DateKey` refuses a non-calendar date on /branches and the range routes; /branches with business_date and previous together → 400 VALIDATION_FAILED, before any statement | lead | read-branches.int, read-range.int |
| Q07-19 (server) | A /branches card with no day for what was asked (no day, or none earlier on previous=true) has business_date null and baseline.weekday null; the page date ignores it; an asked business_date still names every card | lead | read-branches.int |
| **Q-22** (v0.9.9 §23) | New data, not only pre-fix events: 02b's RemoveItems writes one ItemRemoved per line in first-touch order, so entries [part, deal] put the part's row before its header; and a part voided before its deal is removed carries another action. The fold now joins a deal part's row to a row of its deal (the newest at or before it, else the first after it) whatever the order or action; a part with no row of its deal stays its own. Read 9 unchanged (1 statement) | lead | build-leaks.int (real RemoveItems, both orders) |
| **module-02b-tk merge** (PR #707, 2026-12-15) | Hub migration `0044_owner_view` → `0045_owner_view` (02b's merged `0044_order_lines_served_refunded` keeps its number); migration tests undo 0045 before 0044. A QA kit hub that already ran `0044_owner_view` cannot boot the new build without a manual fix (QA kit only, no code change; kit finding 2026-12-15): drop `owner_days` + `owner_sync_state`, delete the version-44 `0044_owner_view` record, `user_version` 43, boot (the worker resets owner sync itself, as on a first start) (`docs/runbooks/owner-sync.md`, "QA kit only"). Checks after the merge: the ItemRemoved note is never read (T24a) or sent (T24b fixture with a typed note); T1 / T3 parity on a day with a cash refund and a cancellation (05 D7F-7: a bill closed empty with no credit is no full refund); weighed rows unchanged ("N orders"). `owner_view.not_closed_earlier` removed (unused since Q07-97). |
| **Final kit check** (owner rulings 2026-12-15, spec v0.9.9 unchanged) | Q07-98: read 9 skips an `item_removed` when a reopen credit (not a return) of a bill of its order came before it: that money is in Bills reopened (C-3), leakage counts it once; read 9 stays 1 statement. The desk lane (`lane-05/desk-07g`) adds "Removed after check bill" to the Money trail with this same definition; whichever branch reaches main second adds the agreement test (07 after-print void count = desk count on the same day). Q07-99: void help = approved voids plus items removed after the check bill was printed. Q07-100 (owner chose C): a weighed void / comp row is "<name> · weighed" with no count (read 9 carries `sale_unit` as an input; no schema change; kg stays deferred, §12.3). Q07-101: Sales help = §4.2's wording (the service-charge part left out at Rs 0, Q07-73). Q07-102: ur `food_cost.status.no_recipe` / `partial`. Q07-103: one open shift = `owner_view.shift_still_open` (ur ابھی کھلی). |
| Spec text at the next bump | T18b (3) still reads "`stale` + status hint" for a restored hub without Reset; v0.9.4 §6.2 step 2a now answers `reset_required` (built as 2a). E15′ `needs_reset` fires on any view of the branch (§3.6 reads "also fires"). v0.9.6 Q-2: the owner's option A condition (no 3-min window on the lower push). | — | — |

Unchanged by v0.9.2: build pins closed 12 / open 21, the 05 patch, the 08 refactor, error codes, push / ingest pins, the cloud tables.

**Reporting:** after each batch, the lead reports four things:
- the tasks done;
- the tests added;
- the pins asserted;
- any G-rows (decisions needed).

---

## Batch 1 — foundations, the 05 patch, the 08 refactor (§2, §3.3, §4.3, §5, §9, §12.1; T11, T12, T27)

Batch 1 is larger than the usual ~5 tasks because the spec fixes what it contains. It is pushed in two halves:
- **1a:** the 05 / 08 patches (tasks 1.1–1.5);
- **1b:** 07's own base (tasks 1.6–1.10).

The gate runs before each push.

| # | Task | Files | Failing test first | Spec | Pins |
|---|---|---|---|---|---|
| 1.1 | **`CHECK_SHOWED_BEFORE(b, added, t)`**, beside `CHECK_PRINTED_AT`. It is true when some acked check print of bill `b` was acked before `t` **and** its job was created at or after `added`. | `apps/hub/src/billing/check-printed.ts` | `apps/hub/test/billing/check-showed-before.int.test.ts`, three cases (it fails because the export is missing): print → void → true; print → line added → void → false; tap with no ack → false. | §4.3 row 8, §3.6 E6, N-5 | — (a scalar SQL helper; no statement) |
| 1.2 | **05 report fields from existing statements:** `discounts.entries[].at` (statement 1, `'at', e.recorded_at`); `reopens.entries[].at` (statement 5, `a.recorded_at`); `shifts[].reason_code` (statement 2, from the `ShiftDifferenceExplained` subquery statement 4 has); copy `discounts.entries[].reason_code / bill_id` and `shifts[].shift_id`. Each new key is optional in `ReportInput`, `buildReport`, `ReportDocInput` and the `ZReportIssued` schema. | `reports.ts`, `packages/domain/src/billing/{report,docs}.ts`, `ZReportIssued.v1.ts` | `packages/domain/src/billing/report.test.ts`: one case per field. `apps/hub/test/billing/reports.int.test.ts`: the fields on a real day, X **10** / Z **6** pins. `z-report-build.test.ts`: a Z with the fields parses. | §4.3 rows 1, 2, 3, 6, 7 | X 10 / Z 6 |
| 1.3 | **05 derived fields:** `reopens.entries[].reason_code / value_minor / bill_id`, from the reopen's credit invoices; `returns_by_reason` (credits not named by a reopen, grouped by `ItemsReturned` reason). Both are optional schema keys. | `report.ts`, `docs.ts`, `ZReportIssued.v1.ts` | `report.test.ts`: a day with a reopen and a return. Σ `returns_by_reason` = credits − reopens, and each is counted once. | §4.3 rows 4, 5; §3.4 | X 10 / Z 6 |
| 1.4 | **`open_bill_rows`:** `loadReportInput` returns the `OpenBillRow[]` it already holds (X only, never in the Z). **T27 close:** the existing X/Z outputs are byte-identical once the added keys are stripped. A Z carrying every new field passes `ZReportIssuedPayload`, and **Close day appends it**. | `reports.ts` | `reports.int.test.ts`: `open_bill_rows` on an X, absent from the Z. `apps/hub/test/billing/day-close.int.test.ts`: a full-field Z closes the day. A byte-identity case runs against a fixture day. | §4.3 row 9, N-1, T27 | X 10 / Z 6; day close unchanged |
| 1.5 | **08 `foodCostDayFrom(config, { lines, invoiceLines, events, dayRows }, staffNames, warn?)`.** A pure refactor: `foodCostDay` runs reads 1–5 and calls it, and keeps its `BUSINESS_DAY_NOT_FOUND` throw. `foodCostDayFrom` with empty `dayRows` returns an empty day. Commit: `refactor(08): …`. | `apps/hub/src/inventory/queries/food-cost.ts` | `apps/hub/test/inventory/food-cost.int.test.ts`: `foodCostDayFrom` (the same inputs) equals `foodCostDay`'s data, and empty `dayRows` gives empty items. All existing Food cost tests stay green. | §3.3, C-16, N-6 | Food cost day unchanged |
| — | **README 05 patch row** (in 1.4's commit): a "⚠️ Changed by 07 v0.9.1 §4.3 (owner Y-4)" marker on module-map row 05, listing every field. | `docs/specs/README.md` | — | §4.3, §12.1 | — |
| 1.6 | **`PAYLOAD_TOO_LARGE` (413)** in `ErrorCatalogue`, plus the foundation §6.2 table's first 413 row and a "⚠️ Changed by 07 v0.9.1 §9" marker. Appending a code needs no version bump. | `packages/domain/src/errors.ts`, `docs/specs/00_Foundation_Spec_v1.18.md` | The errors catalogue test: `PAYLOAD_TOO_LARGE.status === 413`. | §9, R3-m-2 | — |
| 1.7 | **Hub migration `0044_owner_view.sql`** (`owner_days` and its 2 indexes, `owner_sync_state`) and **`ownerReadDb`** (`openReadOnly`, opened at boot and closed at shutdown, used only by builds). | `apps/hub/src/db/migrations/0044_owner_view.sql`, hub boot / `server.ts` | `apps/hub/test/owner-view/schema.int.test.ts`: columns, `CHECK`s, `k = 1`; `ownerReadDb` refuses a write; it is closed after `app.close()`. | §5.1, §7.1, R6 | — |
| 1.8 | **`OwnerDaySchemaV1`** (`.strict()`) in `@pos/events` and the `OwnerDay` type in `@pos/domain`, tied by a type test. Also `IdKey`, the `reason_code` / `ref` formats, and **the hash** (`sha256hex(canonicalJson(doc))`; the envelope fields are not in the doc). | `packages/events/src/owner-view/owner-day.ts`, `packages/domain/src/owner-view/types.ts`, `hash.ts` beside it (or in `types.ts`) | `owner-day.test.ts`: the schema half of T4 (`"Eid-Offer"` passes, `"Card · HBL"` passes as a value, `__proto__` fails, a note fails). T12: the hash is stable under key order and changes only with figures. | §5.3, §3.6 (IdKey), T4, T12 | — |
| 1.9 | **`OwnerSyncReset` v1** (hub stream; `{ generation, reason }`), plus the audit action `owner_sync_reset` in `AUDIT_ACTIONS`. It is registered **at module import** (`subject_type 'device'`, `subject_id` = the hub device id) and the module is imported before the projection seals. | `packages/events/src/events/hub/OwnerSyncReset.v1.ts`, `packages/domain/src/audit.ts`, `apps/hub/src/owner-view/audit-map.ts` | `apps/hub/test/owner-view/reset-event.int.test.ts` (T11): one append folds one `audit_entries` row with the right mapping. The append statement count equals the existing single-hub-stream-append pin. The whole-append pins in `deeplink-counts` and the like stay unchanged. | §1.4 R1, §5.2, T11 | Single hub-stream append = existing pin; whole-append unchanged |
| 1.10 | **README row 07:** the spec link v0.9.1, status "Building (`build/07-owner-view`)", "built before 06; depends on 05 + 08". Also `docs/plans/07-status.md` (G-rows, per-batch log). | `docs/specs/README.md`, `docs/plans/07-status.md` | — | §12.1 | — |

---

## Batch 2 — `readOwnerInputs` (report-first) + `foldOwnerDay` (§3.2–§3.5, §7.1, §7.5; T1–T5, T24, T25)

`apps/hub/src/owner-view/inputs.ts` holds every read. `packages/domain/src/owner-view/fold.ts` holds the pure fold. The tests use a real hub through the command pipeline and the statement counter on `ownerReadDb`.

| # | Task | Failing test first | Spec | Pins |
|---|---|---|---|---|
| 2.1 | **The snapshot and closed-session skeleton:** one read transaction on `ownerReadDb` with `setImmediate` yields between statements; read 0 (`MAX(seq)`); read 1 (session bounds via `events_stream`); read 2 (`z_reports.report_json`); read 13 (`staff_names`). The fold maps `meta` and the report-first money (`sales_minor` = Z `net_after_credits_minor`, taxes, bills, `by_mode` = in − out, `takings`). | `apps/hub/test/owner-view/build-closed.int.test.ts`: T1 (closed, two sessions on one date, Σ `by_mode` = Σ (in − out) with change given). T25: a commit between two statements doesn't change the doc, while `readDb` and `billScopeOf` see it. | §3.1, §3.2, §7.1 reads 0–2, 13; R2, R4, R6 | — (completed in 2.5) |
| 2.2 | **Read 3:** hourly buckets (`floor((t − opened_at)/3 600 000)`, ≤ 36 + `h_over`), order type, and the X's `unrefunded`. | T1: Σ hours + `h_over` = Sales, including a 30-hour session and an open session with an unrefunded return. | §3.2 hourly / order type | — |
| 2.3 | **Items:** reads 5–8 call 08's reads 1–4 for the `business_day_id`, then `foodCostDayFrom`. Empty `dayRows` gives an empty items section. Read 13 is the superset of staff-eater ids. | `build-items.int.test.ts` (T2): items = Food cost for a deal, an option, a weighed line, a void, a comp and a return. | §3.3, R3 | — |
| 2.4 | **Leakage, cash and waste:** read 9 (the 7 listed audit actions, the payload fields, `order_lines.unit_price_minor`, and the scalar `CHECK_SHOWED_BEFORE` over `bill_orders` / the seating's open bill); read 11 (waste); the fold of every §3.4 kind, `evidence` ≤ 50 per kind plus a count, "Other" for unattributed rupees, and `cash.shifts` from the report. | `build-leaks.int.test.ts` (T3): splits + unattributed = value; reopen and return are each counted once; the return split comes from `returns_by_reason` on a day with a reopen; not received is split by shift; an order on two bills doesn't duplicate its audit row. | §3.4, §3.5, §7.1 reads 9, 11 | — |
| 2.5 | **The open session and labels:** 2′ `loadReportInput('x')` with `open_bill_rows` (the fold derives `kind` and **drops `identifier` / `customer_name` / `phone_last4`**); 2″ `deskReport`; read 12 (the label sources and `MIN(bill_payments.added_at)`); `live` (`open_bills`, `flag_minutes`, `to_verify`, `fiscal`); the §7.5 label templates. Also: **T5 build pins** and **T24 privacy**. | `build-open.int.test.ts`: T1 open (= the X); **T5 closed 12 / open 21**, with the pricing cache warmed. `privacy.test.ts` (T24a): a static whole-word, table-qualified scan of `apps/hub/src/owner-view/**` SQL. `privacy.int.test.ts` (T24b): void / comp / waste notes, a parking plate (raw and normalised), an open phone takeaway with a name, and a buyer ID are all absent from the decoded doc. Plus the T4 fold half (a note fails). | §4.1, §7.1 reads 2′, 2″, 12, §7.5, R8 | **closed 12, open 21** |

---

## Batch 3 — merge, compose, baseline, 8 rules (§3.6; T6, T7)

Pure code in `packages/domain/src/owner-view/{merge,compose,rules}.ts`. Unit tests only, with no DB.

| # | Task | Failing test first | Spec |
|---|---|---|---|
| 3.1 | **`mergeOwnerDays`:** the §3.6 merge table (sums; arrays matched by `mode_name` / `staff_id`; the hourly series summed by index, since every session's buckets are clock hours of the same `business_date` (A3; v0.9.3 §3.6, §17); per-date bars for a range; concatenation newest first with the view capped at 200; min `oldest_at`; no `bills_average` merge; names as a union where the newest wins; `live` from the open session only); records via `Object.create(null)`; an older `schema_version` gives "—". | `merge.test.ts` (T6): one date with two sessions; a 2-date range; an older `schema_version` doc. | §3.6 Merge |
| 3.2 | **Baseline:** the previous ≤ 4 same-weekday dates whose sessions are all closed; Sales at the same elapsed hour; whole-day means for leakage and discounts; "Not enough history yet" below 2. | `baseline.test.ts`: 0, 1, 2 and 4 dates; an open date is skipped. | §3.6 Baseline, OQ-4 |
| 3.3 | **`composeOwnerView(merged, baseline, names, now, { earlier_hub })`** → `.home` / `.sales` / `.leaks`. `now` is hub-clock time. `live` is dropped for `earlier_hub`, which shows "Not closed (earlier hub)". | `compose.test.ts`: the three shapes, "—" with a reason, the earlier-hub chip, and the "average across days" label. | §3.6, R5, N-4 |
| 3.4 | **Rules E1, E2, E3, E4, E10** (constants in `rules.ts`). | `rules.test.ts` (T7): each fires at its threshold and not below it, with the right severity. | §3.6 rules, OQ-3, Y-5 |
| 3.5 | **Rules E6, E7, E15′**, plus sorting (severity, then Rs), the 12-row cap, and dropping live-only rules for `earlier_hub`. | T7: E6 fires on print → void → reprint, but not on print → line added → void or on no ack. E7 fires with no events and matches the X's flagged list. A hub 5 min behind doesn't fire E15′. A hub 10 min behind fires E7 at the same elapsed minute on the hub and cloud inputs. A healthy hub quiet for 10 min doesn't fire E15′. | §3.6 E6 / E7 / E15′, C-9, C-10, N-4, N-5 |

---

## Batch 4 — worker, hub reads, page wiring, reset route (§6.1, §6.2, §7.2, §7.4, §8; T8, T9, T26)

Until batch 5, the cloud is a local fake HTTP server (a test helper in `apps/hub/test/owner-view/fake-cloud.ts`) that answers `/v1/sync/owner-days/reset`. Batch 5 swaps in the real ingest for the T18b drills.

| # | Task | Files | Failing test first | Spec | Pins |
|---|---|---|---|---|---|
| 4.1 | **Hub reads** `owner-days`, `owner-home`, `owner-sales`, `owner-leaks` (`defineQuery`; `requireViewReports` before any statement; ≤ 31 dates; `404 BUSINESS_DAY_NOT_FOUND`; `200 { building: true, left }`). Each calls `composeOwnerView` with `Date.now()`. | `apps/hub/src/owner-view/queries.ts` | `queries.int.test.ts` (T8): 403 with 0 statements; 32 dates → `400 { field: 'to' }`; 404; `building`. Each read = **2**. | §6.1, §12.2 | 2 each |
| 4.2 | **One FIFO mutex** (a queue; a 25 s wait bound) plus the **reset** function and route `POST /admin/owner-sync/reset` (`close-business-day`). It awaits the cloud with `AbortSignal.timeout(20 s)`, then runs `writer.run(tx => …)`: append `OwnerSyncReset`, upsert `owner_sync_state`, clear `pushed_hash` / `push_error`. | `apps/hub/src/owner-view/{mutex,reset}.ts`, an admin route registration | `reset.int.test.ts` (T26): permission; audited as `owner_sync_reset`; cloud down → 503 and nothing changes; a double press makes two resets and the hub ends on the last value; a hung push then Reset → 503 within the bound (fake timers, no wall-clock assert); `/admin/commands/record-owner-sync-reset` → 404. | §6.2, N-2, N-3, Y-2 | 1 append + 2 writes |
| 4.3 | **The worker:** one 60 s tick that never overlaps (an overrun skips a tick); first start resets before any push; open session builds when head > `built_seq` and always updates `built_seq` / `built_at`, but changes the doc columns only on a new hash; one closed session per tick in the §7.2 step 2 order (closed since built → no doc → older `schema_version` → oldest `built_at` within the 14 business dates). | `apps/hub/src/owner-view/worker.ts`, hub boot | `worker.int.test.ts` (T9): first-start order; pick order including `schema_version`; a figure-neutral rebuild updates `built_at` and pushes nothing; an overrun skips. Driven tick by tick, no timers asserted. | §7.2 steps 0–2, Y-3, OQ-5 | build 12 / 21 (from 2.5) |
| 4.4 | **Page wiring:** the `MODULE_PAGES` row `ownerView`; the `chart` icon in `lib/page.ts`; `links.ownerView` (`existsSync`); en / ur strings; the `admin-owner` entry in `vite.config.ts` `ENTRIES`, the `package.json` build and `build-output.test.ts`; `registerClientDist` at `/admin/owner/`; the **"Reset owner sync"** button with a confirm dialog (`close-business-day`); the §7.4 status line on the admin home. | `apps/hub/src/admin/{page,routes}.ts`, `lib/strings.ts`, `apps/client/vite.config.ts`, `apps/client/test/build-output.test.ts` | The admin page test: the nav row appears only with `view-reports`; the button only with `close-business-day`; the status line texts. `build-output.test.ts`: the entry exists. | §8 hub wiring, §7.4 | — |
| 4.5 | **Runbook lines:** the rebuild `DELETE FROM owner_days WHERE business_date >= ? AND closed = 1`; "deploy the cloud before the hubs"; "after restoring a hub DB, press Reset owner sync". | new `docs/runbooks/owner-sync.md` | — (docs) | §7.2, §12.1 | — |

---

## Batch 5 — push + cloud ingest, reset, generation store, visibility (§5.4, §6.2, §7.2 step 3, §7.3, §9; T14, T17, T18, T18b, T21)

| # | Task | Files | Failing test first | Spec | Pins |
|---|---|---|---|---|---|
| 5.1 | **Cloud migration `0030_owner_view.sql`** (`owner_days`, `branch_owner_sync`); the **error-handler `FST_ERR_CTP_*` mapping** (413 → `PAYLOAD_TOO_LARGE`, other 4xx → `VALIDATION_FAILED`, for every route); the **`config.tenantGuardHook: 'onRequest'`** route option in `registerTenantScope`. | the cloud migration, the error handler, `plugins/tenant-scope.ts` | Error-handler test: a malformed JSON body on an existing route → 400, not 500 (today's bug). Tenant-scope test: with the option, a bad key → 401 before the body parser runs. | §5.4, §9, §7.3, C-7 | — |
| 5.2 | **The ingest route scope:** `removeAllContentTypeParsers()`; only `application/vnd.pos.owner-days.v1+gzip` (`parseAs: 'buffer'`, `bodyLimit` 1 MiB); an async parser using `gunzipSync` with `maxOutputLength` 8 MiB and `secure-json-parse` (`protoAction` / `constructorAction` `'error'`; a direct `apps/cloud` dependency, 4.1.1 is in the lockfile); a `ROUTE_CASES` entry with a gzip body. | `apps/cloud/src/modules/owner-view/ingest.ts`, `apps/cloud/package.json` | `ingest.int.test.ts` (T17): bad key + bomb → 401 and the next request is served; valid key + bomb → 413; compressed > 1 MiB → 413; `application/json` → 400; bad gzip → 400; `__proto__` → 400; empty → 400; decoded > 1 MiB stored; the cross-tenant case. | §7.3, Y-1 | — |
| 5.3 | **Ingest processing** in one transaction: lock or create `branch_owner_sync` `FOR UPDATE`; `reset_required` when the generation is lower; per-doc validation (`OwnerDaySchemaV1`, `meta.branch_id`) and results; one upsert with the store rule and a cloud-computed `doc_hash`; the sync row update with `GREATEST`. Plus `restoreBump` bumping `branch_owner_sync.generation`. | `ingest.ts`, `cli/restore-bump.ts` | `ingest-store.int.test.ts` (T18): the store rule's 5 cases; two concurrent ingests leave the higher result; a cloud restored behind the hub. `DOC_*` rejects while the other docs store. Ingest = **3** (`pg-counter`). | §6.2, C-12, C-13 | ingest 3 |
| 5.4 | **`POST /v1/sync/owner-days/reset`** (the default scope, no body, `onRequest` guard; `INSERT … VALUES (…, 1) ON CONFLICT … +1 RETURNING`) plus the **visibility** helper (the highest generation per date; lower generations only for dates no higher one has, labelled `earlier_hub`). | `apps/cloud/src/modules/owner-view/{reset,visibility}.ts` | `reset.int.test.ts`: the first reset returns 1, then 2; = **1** statement. `visibility.int.test.ts` (T21): three generations; an earlier-hub open session has no `live`. | §6.2, §5.4, R3-M-7 | reset 1 |
| 5.5 | **Hub push:** the pending read (open first, then newest `open_seq`); packing ≤ 7 docs and ≤ 512 KB gzipped; a heartbeat when nothing is pending; `AbortSignal.timeout(20 s)`; the full §7.2 response table; set-aside retries at boot and every 24 h. All of it runs under the FIFO mutex from 4.2. The fake cloud is replaced by the real cloud app for the drills. | `apps/hub/src/owner-view/push.ts` | `push.int.test.ts` (T14): every row of the response table. Mutex: a reset waits for an in-flight push, whose results apply before the reset clears the hashes, and no banner is set. Push = **3**. `restore-drills.int.test.ts` (T18b): the three drills, hub ↔ cloud in-process. | §7.2 step 3, §7.4, N-3, N-8 | push 3 |

---

## Batch 6 — cloud reads, All branches, client screens (§6.3, §8; T19, T20, T22, T23)

**Screens come from direction C** (`docs/design/handoff/07-owner-view/design-c/`, signed off 2026-12-12, commit 588a037).
- A size or state drawn only in v1 is built from the same C parts (MAPPING.md).
- Spec 07 v0.9.2 wins over any frame.
- The desk's labels and Urdu strings are kept as the hand-off uses them.

**Colour rule (owner 2026-12-12):**
- Every `--ov-*` token in `packages/ui-kit/components/pulse-07-owner.css` is defined from a Pulse theme token in `tokens.css` (`var(--…)`), never a raw colour. Another brand's `--brand-*` values, or `data-theme="dark"`, then restyle the owner view with no layout or token edit.
- The C frames' inline hex values are drawing values only.
- The token block and its guard `apps/client/src/features/owner-view/css-tokens.test.ts` are already in. That test checks for no hex, no colour function and no named colour, and that every `--ov-*` value resolves to a `tokens.css` var.
- **Font rule (owner 2026-12-12):** no new font. The layer names no font family, only `var(--font-*)` through `--ov-font` (`--font-sans`), `--ov-font-display` (`--font-display`) and `--ov-font-urdu` (`--font-urdu`). Plus Jakarta Sans is not added to `packages/ui-kit/fonts`. The same test checks this.
- Task 6.3 adds the component rules below the tokens, and the test must stay green.

| # | Task | Files | Failing test first | Spec | Pins |
|---|---|---|---|---|---|
| 6.1 | **Cloud reads** `days`, `home`, `sales`, `leaks` (owner JWT; `assertBranchAllowed` before any statement; visibility from 5.4; compose `now` = `last_hub_time + (cloud now − last_push_at)`). | `apps/cloud/src/modules/owner-view/reads.ts` | `reads.int.test.ts` (T19): a disallowed branch → refused with 0 statements; pins days **1**, others **2**. `same-output.int.test.ts` (T20): the same docs, names, `now` and `earlier_hub` give equal hub and cloud JSON. | §6.3, R5, N-4 | 1 / 2 |
| 6.2 | **`branches`:** one card per allowed branch (Sales vs usual, Total leakage, the Needs-your-eye count, E15′ "Not live") plus the combined total. No ranking. | `reads.ts` | T22: cards plus total; one branch offline; one with no history. = **2**. | §6.3, D22 | 2 |
| 6.3 | **Shared screens, Home tab:** the header (session picker with "Day 2", "As of", sync state, the earlier-hub chip); KPIs with deltas; Needs your eye; sales so far vs usual; the splits; a re-read every 60 s while visible; en / ur, RTL, kit parts. | `apps/client/src/features/owner-view/`, `packages/ui-kit/components/pulse-07-owner.css` (component rules below the C tokens) | Component tests (T23): the Home states (building, not enough history, offline, earlier hub), the session picker, RTL. `css-tokens.test.ts` stays green (no raw colour in the layer). | §8 Tabs, UX rules | — |
| 6.4 | **Sales and Leakage tabs:** range chips (≤ 31), hours or dates vs the baseline, payment methods and staff, tax by class, the items table with its §3.3 help text, categories; leak cards with drill-down to evidence, cash per shift, payments to check, waste. | same | Component tests: the drill-down, "Other", "Void value (not on the Z)", "—" with a reason. | §8, §3.3, §3.4 | — |
| 6.5 | **Adapters and routing:** `hubOwnerApi` in the `admin-owner` entry; `cloudOwnerApi` in the owner app; one branch → Dashboard; several → All branches → Dashboard; the branch picker kept for the config pages. | `apps/client/src/{admin-owner entry, features/owner}` | T23: both adapters against recorded responses; `build-output` has no `cloudOwnerApi` / JWT code in the hub bundle. | §8 layout / owner app | — |

---

## Batch 7 — E2E and pilot checks (§7.6, §12.1)

| # | Task | Notes |
|---|---|---|
| 7.1 | **E2E: the hub owner page** — `apps/client/e2e/07-owner-view.spec.ts`. It covers the Home, Sales and Leakage walkthrough on a seeded day, the Reset button, and the status line. | The file goes into `tools/ci/e2e-timings.json` after its first CI run. If it should join the lane pre-push set, that is the owner's call (G-row). |
| 7.2 | **E2E: internet cut and a restore drill** — cloud unreachable → "Offline since …" → back → "up to date"; restore + Reset → the earlier-hub chip. | It runs on the QA kit. |
| 7.3 | **P1 and P2** as `apps/hub/test/owner-view/*.perf.test.ts` (an open build at 2 000 orders; a 31-date hub read) inside `pnpm test:perf`. | **Never run in the cloud or CI.** The owner records them on the pilot mini PC. |
| 7.4 | **Manual checks + DoD:** `docs/plans/07-manual-checks.md` (the owner's phone walkthrough over mobile data, hub and cloud); `07-status.md` gets the T-row → test-file map; the README row 07 → Implemented after the owner's sign-off. | DoD §12.1. |

---

## Endpoint checklist → task

| Endpoint | Task |
|---|---|
| GET `/admin/queries/owner-{days,home,sales,leaks}` | 4.1 |
| POST `/admin/owner-sync/reset` | 4.2 |
| POST `/v1/sync/owner-days` | 5.2, 5.3 |
| POST `/v1/sync/owner-days/reset` | 5.4 |
| GET `/v1/admin/owner-view/{days,home,sales,leaks}` | 6.1 |
| GET `/v1/admin/owner-view/branches` | 6.2 |

## Test → task

| Test | Task(s) |
|---|---|
| T1 | 2.1, 2.2, 2.5 |
| T2 | 2.3 |
| T3 | 2.4 |
| T4 | 1.8, 2.5 |
| T5 | 2.5 |
| T6 | 3.1 |
| T7 | 3.4, 3.5 |
| T8 | 4.1 |
| T9 | 4.3 |
| T11 | 1.9 |
| T12 | 1.8 |
| T14 | 5.5 |
| T17 | 5.2 |
| T18 | 5.3 |
| T18b | 5.5 |
| T19 | 6.1 |
| T20 | 6.1 |
| T21 | 5.4 |
| T22 | 6.2 |
| T23 | 6.3–6.5 |
| T24 | 2.5 |
| T25 | 2.1 |
| T26 | 4.2 |
| T27 | 1.2–1.4 |

## Open items for the owner (G-rows; none blocks batch 1a)

| # | Item |
|---|---|
| G-1 | **Foundation §6.2's 503 row says "cloud only; the hub has no remote dependency on its request path".** 07 §6.2's hub reset route returns `503 SERVICE_UNAVAILABLE` when the cloud is unreachable. The 07 spec isn't changed; is a foundation note (append-only marker) acceptable, or does this need a bump? It is needed by task 4.2. |
| G-2 | **CLAUDE.md names Foundation v1.15** as the source of truth; 07 inherits v1.18 (spec §12.5 note 1). Task 1.6 appends `PAYLOAD_TOO_LARGE` to **v1.18** (the approved, latest file). CLAUDE.md itself is not touched. |
| G-3 | **The cloud migration number:** `0030` today; it is renumbered if another cloud migration merges first (§5.4). |
| G-4 | **The runbook location:** there is no restore runbook yet (06 owns restore). 4.5 adds `docs/runbooks/owner-sync.md`; 06 links it. |
