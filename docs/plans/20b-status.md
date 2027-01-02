# Order changes, line B: status

Lead: the inventory lead. Builder FIXER 08e, tester QA 08e, inventory server. Plan, files and the talk between the leads: `20-order-changes-plan.md`. Way of working: `08e-loop.md`; who builds after QA CLEAN and the lead's merge as there.

**State: B1 DONE, on `main`** (2027-01-02, PR #774, `1cfb297c6`, CI green). **B2 BUILDING** on `claude/20b-2-take-back`: tasks 0 to 7 read by the lead (last `d991e1be3`); one small finding: pieces of one dish stand one by one in the log (T-11). Kit and QA next. Answers to the fixer: (a) the request holds up neither the day close nor a rider; (b) only the own PIN gives the OK, the button says "Type your PIN" / "اپنا PIN لکھیں"; (c) the five choices of task 5 stand.

| Step | What | Spec | State |
|---|---|---|---|
| B1 | Late times as settings, and the one mechanism for settings | 23 | **DONE**, PR #774 |
| B2 | Take back a wrong hand-over | 24 v0.3 READY, pictures 23 to 28 | building, tasks 0 and 1 read by the lead |
| B3 | Cooked and ready | 22 v0.5 READY, ours since 2027-01-02 | after B2 |
| End | Both lines together | 20 to 24 | after B3 and A2 |

## B1, rulings (spec 23 is v0.2 READY since 2027-01-02; where a ruling and v0.2 differ, v0.2 wins)

1. **Nothing set = today.** First test, before any change: the snapshot of the demo restaurant byte for byte, the golden day and the kitchen round's tests untouched through the whole step.
2. **The old door stays safe.** An owner page still open from before the update can send `dish_late_pct`: the route takes it and writes the branch's `late.orange_pct` row (125 deletes the row), the same audit row. Never two values for one branch.
3. **The hub resolves, the screens show** (23 §3, E-11a): `LineDetail.late`, absent = all defaults; line to item in the hub's memory; `round-late.ts` stays at 0 statements. Kitchen screen, Pass, tile, sheet and alert say the same number for a dish with its own limits.
4. **Alert off** as 23 E-10: no `line_cooking_long` for the dish; "Running late" of an order stays as it is.
5. **"Press Start" off** as 23 E-10: after the dish's own time it is orange with "Press Start", as today.
6. Only the card "Late times" is built. No key and no empty card for 21 or 22: line A and B3 add theirs.
7. Migration: the next free cloud number at the merge. No hub migration, no event, no error code.
8. An engine change is not expected. If one is needed, stop and say so first.

## B1, tasks

One task, one commit with its spec section, failing test first.

| # | Task | Proof |
|---|---|---|
| 0 | the "nothing set" proof (ruling 1) | green before and after every task |
| 1 | `packages/domain/src/rules.ts`: the six `late.*` keys with schema, default and levels; `resolveRule`; the source test that forbids other readers | all seven steps and every gap |
| 2 | `dish-late.ts` takes the rule (E-10, E-11), `DISH_LATE` and `STANDS_ORANGE_MIN` go | every limit at its exact minute; off |
| 3 | optional `order_rules` in the snapshot, read key by key on the hub; `features=order_rules` (E-7); the base from the old key (E-12) | broken value, unknown key, old hub with new cloud, new hub with an old snapshot at 140 |
| 4 | cloud: table `order_rules`, `GET` / `PUT /v1/admin/rules`, audit, builder, move of `dish_late_pct` (E-12) | 125 no row, 140 keeps 140; `CONFIG_STALE`; another tenant's ids; statements with 300 dishes |
| 5 | kitchen screen, Pass, waiter, tile, alerts use it; `NOT_STARTED_AFTER_MS` goes (E-11); a new limit reaches the open screens and alerts (E-13) | one number everywhere for a dish with its own limits; a limit raised, lowered, switched off with open alerts |
| 5a | a new, restored or joined size takes what its brothers share (E-4) | agree and differ |
| 6 | owner page "Rules" with the card "Late times", the link from Kitchen timing; nothing in the dish's or category's form (23 §2); English and Urdu | pictures at 1280, 800 and 390 |
| 7 | browser file `20b-late-times.spec.ts` | read, change, own for a dish, back to usual |

Pictures of task 6 go to `docs/design/20-order-changes/b1/`; the lead looks at them, the owner has said to go on without his OK.

Tasks 0 to 7 stand (2027-01-02). Ways chosen while building, one line each:

- Own checks in `rules.ts`, not Zod: `@pos/domain` has no dependency; a value that fails its check is "not set" on the hub and 400 in the cloud.
- Migration 0054 (line A's 0053 reached `main` first): `branches.hub_features` is line A's column, this one only writes `order_rule` into the audit list after `type_prices`. Counts after both lines: a snapshot 36 statements, a sync 38, with directory 48.
- An old page that sends 125 deletes the branch's row, but when "All branches" has another percent, 125 is stored as the branch's own.
- A new size costs one statement more (16); the counted tests say so.
- Dialog for a category or a dish: its numbers wait in the page until Save; one save, one version.
- `hub_features` is written with every config request of the hub, in the statement that already writes `hub_last_seen_at`: no extra statement, and a hub put back to an old build is grey again at once.

## B1, read by the lead (2027-01-02, `a764ce6a6`)

Domain, cloud, hub, staff screens, page "Rules", pictures: no finding. The raised pins are right (one statement for `order_rules`). Left to do on B1: after #773 (line A) is on `main`, take `main` in, renumber to 0054, drop the `hub_features` line, both words in the audit list and in `features=`; then QA's last round on that build.

For B2, because its settings are not numbers: `putRules` compares with `!==`, so a list of roles would always count as changed (compare the canonical JSON); `PutRulesBody` must refuse a category or a dish for a key that has only restaurant and branch (23 E-3); `RULES`, `ruleValueOk`, `branchRules` and `readRules` know numbers and "off" only.

## B2, tasks (spec 24 v0.3)

Branch `claude/20b-2-take-back`, cut from B1's commit under test. Failing test first, one task one commit.

| # | Task | Proof |
|---|---|---|
| 0 | **R** the property test of 24 §7 on engine and hub folds, before any screen | stock, bill, food cost, replay; every dish given out once at the end |
| 1 | **R** event `ItemsTakenBack`, engine fold, state version, removal step, `reentry` (24 §4) | in and out of the engine; restart from a checkpoint equals the hub that ran on |
| 2 | folds of orders, Pass, tables, tickets; hub migration; audiences | 24 T-4, T-5; card closes |
| 3 | **R** command `TakeBack`: day not closed, paid bills (T-1a, T-1b), rights, states, rows, point; `RemoveItems` (T-6a); queued serving (T-12) | every row of 24 §1 and §5; the owner's five paid-bill tests (24 §7) |
| 4 | keys `handover.back_who`, `handover.back_ok`, `handover.back_paid`; the OK by PIN and by request (T-10) | each at restaurant and branch; a row given out again is skipped |
| 5 | client stores; Pass "Given out", the sheet, the row's line | pictures 23 to 25, 27 |
| 6 | the button in the table sheet and the order view; card "Giving out" on "Rules" | pictures 26, 28 |
| 7 | log (T-11); browser file `20b-take-back.spec.ts` | English, Urdu, 1280, 1920, upright, 390 |

**R** = the lead reads it at once, before the next one is built on it.

**Together with A2 (21), when both are in one branch:** the log's count of a taken-back row reads the voids on one order's stream only (`audit/queries.ts`, `TAKEN_BACK`), it follows the move too. And a moved dish has its `ItemAdded`, `ItemDone` and line facts on the order it came from. The reader of `done_at` and `reentry` (24 §3) follows `OrderLinesMoved.from_order_id`, as often as it was moved. Test: served, moved, 40 minutes later taken back, also after a restart. State version: the second one takes 8.

## After B, seen and left

- "Given out" shows the newest 300 rows, also with "Show older". An older one is reached through its table or token.
- An order the kitchen had forgotten (over 30 min) has "now" as its placed time on the Pass after a take-back; the dish itself shows its real "stands since".
From QA's rounds on B1 (none holds the step up):

1. Late times: 2.5 minutes gets "Use 0 to 60 minutes"; it does not say whole minutes.
2. Late times at 390: Save is at the bottom, the message "cannot reach the cloud" at the top.
3. The dialog of one dish or category has no Cancel and no cross.
4. Owner app, every page: a language switch draws the page anew and drops unsaved typing without asking (01a v2.18 LS-1).
5. Not from B1: a ready delivery bag raises two alerts for the same person, one with "PARKING  SEDAN" in its data; the inbox shows only D1 / D2.
6. Not from B1: the Pass says "Karahi screen is back" when the last Karahi dish is done though no Karahi screen was open; its offline alert stays open.

Not run by hand in B1, covered by automatic tests: the move of an old percent and the save of an old open page (`order-rules-migration`, `rules` [E-12]). Not run by hand: two owners' very first save at the same moment, the log lines of a save, a dish made again, a row part cooking and part waiting.

## B3, tasks (spec 22 v0.5; branch `claude/20b-3-ready`, cut from B2's commit under test)

Failing test first; **R** = the lead reads it at once, before the next task builds on it. Tasks 1 to 4 are the heart: no screen before they are read.

| # | Task | Spec | Needs |
|---|---|---|---|
| 0 | Rows in the other specs (22 §7), next free versions at the merge | §7 | - |
| 1 **R** | Property test, red: a small model by hand (batches with amount, made at, recipe; orders; clock) against the engine and `ready_food`: made + back − given − taken out = there; sums by batch = `on_hand`, `reserved`, `stopped`; never below 0; the same after replay with another clock | §4 "Batches are named", §8 | - |
| 2 **R** | Events and folds: `ready` on `StockAdded` / `StockSet`, `batches` on `StockReserved`, `ReadyTakenOut`, `ReadyStopped`, `ReadyStillGood`, `stopped` in the stock entry; state version + 1, old events and snapshots fold as before | §4 Events | 1 |
| 3 **R** | Engine: a kept-ready line books no slot and joins no load; "not for later" in one test for `reserveStock` and `isCandidate`; `take_ready`; a promise given back plans the stations again; held round and weighed dish | §4 Engine, K-5, K-8, K-9, K-13 | 2 |
| 4 **R** | Hub: projection `ready_food` (statement pins + 1, can be built again), the five commands with `seen`, the look before Send, at the tick and at the open | §4 Hub, Commands, K-11 to K-12a | 3 |
| 5 **R** | Sheet and cost: C-1 to C-6, each batch by its own recipe, the order list of 15 and its day cache | §3 | 4 |
| 6 | Cloud: `ready.*` in spec 23's rules (text and list values from B2), the hidden stock item by one helper, snapshot `ready`, frozen at the day's start | K-1 to K-2a, §4 Cloud, Day start | B2, 2 |
| 7 | Cancel and return sheets, the OK, "when it is done" | K-14, C-4 | 4 |
| 8 | Close and open of the day | K-15, §4 Close | 4, 5 |
| 9 | Screens: kitchen and Pass ("+ Extra made", one row, old food, throw away, still good, wrong number), slip | K-3, K-5, K-10 to K-13 | 4 |
| 10 | Screens: green sign on the order tablets, counter and delivery call; stock mirror with `stopped`; guest page shows nothing | K-6, K-7, §4 Tablets | 4, A1 on `main` |
| 11 | Owner app: the card in "Rules", waste list, log | K-1, K-18, C-6 | 6 |
| 12 | Every row of §6, races, golden day unchanged when off, browser files, pictures in English and Urdu, kit | §6, §8 | all |

Small separate commits in line A's files: `SetLineWeight`, `orders/build-submit.ts`, `guest/`, the cancel and return sheets, the stock mirror. 6 can be built beside 3 to 5.
