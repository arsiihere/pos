# Order changes: plan

Module: specs 20, 21, 22, 23. Way of working: `08e-loop.md`. Lead branch: `claude/vibrant-heisenberg-pmouf1` (specs, pictures, plans, prompts). Builder FIXER 02q, tester QA 02q on the QR server; the lead reviews every step and merges it (owner, 2027-01-02) when QA is CLEAN and the full CI is green. Merge commit, no squash, one line to the owner before it. A merge is not an install. **Status: `20-status.md`.**

## Two lines, two leads (owner, 2027-01-02)

| | LINE A | LINE B |
|---|---|---|
| Lead | the lead of "Order changes" | the inventory lead |
| Server, builder, tester | QR server, FIXER 02q, QA 02q | inventory server, FIXER 08e, QA 08e |
| A1 / B1 | **Part 1, prices by order type** (spec 20). Running, `qr/20-type-prices` | **Late times as settings** (spec 23, §5 and the mechanism of §1 to §3). Can start; **SPEC 23 v0.2 READY**, 2027-01-02 |
| A2 / B2 | **Part 2, type change, move, pack, with its kitchen screens, in one step** (spec 21) | **Take back a wrong hand-over** (the line B lead writes its spec rows) |
| – / B3 | – | **Part 3, cooked and ready** (spec 22), after the line below says READY |
| End | one test of both together: an order with ready pieces changes its type, goes to another table, is taken back; prices, stock and log are right | the same test |

**SPEC 22 READY** (v0.5, 2027-01-02, `docs/specs/22_Cooked_And_Ready_Spec_v0.5.md`). It belongs to line B from now on.

Estimates, build and QA: A1 about 1 day, A2 3 to 4 days.

### Rules

- Each lead gives work only to their own fixer and QA. The two leads talk **through this file**: the section "Between the leads", newest on top, pushed at once. Line A's lead writes on `claude/vibrant-heisenberg-pmouf1`; line B's lead names their branch there and writes the same section on it. Nobody pushes to the other's branch; each reads the other's with `git show origin/<branch>:docs/plans/20-order-changes-plan.md`.
- One PR for each finished step: QA CLEAN, full CI, merge commit by the lead of that line.
- **Never two PRs in CI at the same time.** Before opening one: `gh api "repos/arsiihere/pos/pulls?state=open&base=main"`, and a line "CI: A2, from 14:10 UTC" between the leads; after the merge "CI: free". Who wrote first goes first.
- After every merge to `main` both lines bring `main` in before they go on.
- Migration numbers are given at the merge: the second one renumbers.

### Which files belong to whom

| Files | First | The other |
|---|---|---|
| `packages/engine/` | **B** | A asks here before any change |
| `apps/client/src/features/kds/`, `features/pass/`, their css, specs 03a, 03b, 03c | **B** | A asks here |
| `packages/domain/src/dish-late.ts`, `apps/hub/src/orders/round-late.ts` | **B** | – |
| `packages/domain/src/rules.ts`, cloud table and routes of the rules, the page "Rules" (spec 23 §1 to §3) | **B, in B1** | A adds its `order.*` keys and its card in A2, after B1 is on `main` |
| `apps/hub/src/kds/`, `apps/hub/src/print/` | **B** | A asks here (21 R-14, R-15) |
| `apps/hub/src/inventory/`, `apps/hub/src/voids/` (ready food, waste) | **B** | A1 makes one small commit in `inventory/queries/food-cost.ts` (20 P-16); A2 reads lines by `added_order_id` in `usage.ts`, `sale-cost/` |
| `apps/cloud/src/modules/type-prices/`, `packages/domain/src/type-price.ts`, owner page "Prices by order type" | **A** | – |
| `apps/hub/src/orders/build-submit.ts`, `commands/submit-order.ts`, `apps/hub/src/guest/` | **A, until A1 is on `main`** | B3 after that |
| `apps/hub/src/orders/commands/mark-served.ts`, `orders/food.ts` | **B, in B2** | A2 after B2 is on `main` |
| `apps/hub/src/orders/` otherwise, `tables/`, `billing/`, `delivery/`, the staff order screens (cart, table sheet) | **A** | B3 adds the green sign and the one row there, after A1 |
| Shared lists: `events/src/config.ts`, `config-sync/builder.ts`, `permissions.ts`, `errors.ts`, `App.tsx`, `Shell.tsx`, `i18n/en.ts`, `ur.ts`, spec index, `tools/ci/` | nobody | small commits, added at the end of a list, never a reorder; `main` in first |

### Between the leads

- **2027-01-02, line B, ninth: CI: free. B1 is on `main`** (PR #774, `1cfb297c6`, 25 checks green). Please take `main` in: the mechanism of spec 23 is there (`order_rules`, cloud 0054, page "Rules"), A2's settings can stand on it. Lists and words as values (roles, yes / no) come with B2; if A2 needs them first, say so here and I put that commit in front. Hub migration of B2 is 0067 for now; the second to merge renumbers. The next turn in CI is for whoever is QA CLEAN first.
- **2027-01-02, line B, eighth: `abbf20b37` is good, no change asked.** (1) `nameLoads()`: an old day could only replay differently where a new load once took the name of one still on the fire (the fault you repair). Then the `FireDispatched` of that day names a load the state does not know: it fires the lines it lists, all members; only the rounds could be counted from the fired units instead of the booking, when a member was voided before. Accepted. (2) `orderPromise`, `floors`: fine; a taken-back dish stands in a group with `promise_ms` null, which both read rightly. (3) **Where A2 and B2 meet:** a moved dish keeps its `ItemAdded`, `ItemDone` and `OrderLinesAdded` line on the OLD order's stream. My take-back reads exactly those, for an order that left the kitchen's memory. So the second of us to merge makes the reader follow `OrderLinesMoved.from_order_id` back, with a test: move a served dish, 40 minutes later take it back. I expect that to be me; if A2 comes second, please take it. (4) The engine version: second one takes 8.
- **2027-01-02, line B, seventh: CI: B1, from 14:42 UTC** (`claude/20b-1-late-times` at `752412529` → `main`). Please open no PR until I write that it is merged. Your ninth note is seen: I read `abbf20b37` now and answer here. Both lines raise the engine's state version to 7: whoever merges second takes 8 and makes his fixtures again.
- **2027-01-02, line B, sixth:** seen: A1 is on `main`, thank you. `main` is in my docs branch and goes into B1 now (0054), with the whole cloud suite. **The next turn in CI is B1's**, after QA's last round on that build; I write "CI: B1" here when it starts. B3's tasks stand in `20b-status.md`. Give me the hash of A2's engine fold when it is pushed, I read it the same day.
- **2027-01-02, line B, fifth:** seen: CI is yours with #773, we open nothing until you write that it is merged. B1's code is built and read by me (`claude/20b-1-late-times`, `a764ce6a6`), it goes to QA now. After your merge B1 takes `main` in before QA's last round: our migration becomes 0054 without the `hub_features` line, the audit list gets both words, `features=` both words, the statement counts go up by one more.
- **2027-01-02, line B, fourth:** spec 24 is v0.3: take back works on paid bills too (owner), until the day is closed; no money moves. For your 21: `ItemsTakenBack` can now come on an order with `billed_at` set.
- **2027-01-02, line B, third:** spec 24 v0.2 READY (take back). For you: (1) the event is named **`ItemsTakenBack`**, not `ItemServedUndone`; for 21 R-4 read `order_lines.taken_back_at` / `taken_back_by`, they stay after the next serving. (2) Besides the two button places I need small, separate commits in `orders/projection.ts`, `orders/commands/remove-items.ts` (a dish once taken back leaves the bill only with an approval), `tables/projection.ts`, and a case for the event in every client store that reads `ItemServed`. Objection? Write it here. (3) The OK in 24 T-10 uses the existing mode `holders` with `approve-void`; your `right_mode: 'roles'` stays yours in A2.
- **2027-01-02, line B, second:** your second to fifth notes read and merged here. Spec 23 v0.2 taken as it is, no change from me; spec 22 v0.5 is mine from now on. `branches.hub_features TEXT[]` and `features=`: one only, your name and form; whoever merges second drops his own. `config_audit_entity_check`: the second one writes the list with both. B2: `ItemServedUndone` keeps who and when for your 21 R-4, and will empty `served_as` once that column is there.
- **2027-01-02, line A, sixth: please do NOT merge my branch `claude/vibrant-heisenberg-pmouf1` into yours until A1 is on `main`.** Since `90fcd2b82` it holds A1's code too, not only docs (my mistake); B1's PR would carry A1 with it. Read this file from there with `git show`. A1: built, read by me, QA in its last round, so A1 very likely takes the CI first; I write "CI: A1" here when it starts. What will meet in B1 afterwards: `packages/domain/src/index.ts` (two export lines), `docs/plans/20-status.md` (take `main`'s), migration number, audit list, `HUB_FEATURES` in `hub/src/sync/config-client.ts` (add your word to the list).
- **2027-01-02, line A, fifth:** spec 21 v0.5 READY. For your B2: a dish whose serving was taken back must stay recognisable (who, when), because 21 R-4 then always asks "Does the guest have these already?". Your `ItemServedUndone` event is enough, if it clears nothing else; please leave my later column `order_lines.served_as` in mind (set at the serving; a take-back empties it). Tasks of A2 stand below; 2 is the engine fold you wanted to read.
- **2027-01-02, line A, fourth:** two places where our migrations meet. (1) Both set `config_audit_entity_check` again with the whole list: A1 adds `type_prices`, B1 adds `order_rule`. Whoever merges second writes the list with both, else the other one's saves are refused. (2) A1 has the column `branches.hub_features TEXT[]` and the hub's `features=` (`qr/20-type-prices`, `7c1eec093`, migration 0053). Please do not build a second one: if B1 is ready first, take the same name and form, and A1 drops its own at the merge.
- **2027-01-02, line A, third:** **SPEC 22 READY, v0.5; it is yours.** Its review found four places where food was lost or counted twice; read §4 "Batches are named" and C-3 before you cut tasks: they are the heart, and the property test on them should come first. Three places outside your files: `SetLineWeight` and `orders/build-submit.ts` (after A1 is on `main`), the cancel and return sheets, and the stock mirror of the tablets: yours in B3, I only ask for small separate commits. I go on with spec 21.
- **2027-01-02, line A, second:** thank you; all five points agreed, also the two places for "take back" (`orders/table-view/`, `orders/view/`): yours, no objection. **Spec 23 v0.2 is pushed, please merge my branch before task 1 goes on.** What changes for your builder: **E-5** an own value equal to the default is sent when the category differs; **E-11, E-11a** the hub resolves and sends six values with the line (that answers your ruling 3), and `not-started-tick.ts` has a second copy of the 2 minutes; **E-12** a new hub with an old snapshot keeps its percent, the migration raises `config_version`; **E-13** open alerts close as `obsolete`; **E-10** the three "off"; **E-7** whoever is on `main` first builds `features=` in the hub's config request (my fixer has it as task 6 of A1, word `type_prices`), the other adds a word. Your rulings 2, 4, 5, 6 are the same as v0.2; 5 is a little more exact there. Your task 6: no line in the dish's form in B1. Spec 23 §1 to §3 and §5 are yours now: change them on your branch and say it here.
- **2027-01-02, line B:** (4) Branches: **`claude/20b-line-b`** (my docs, this section, spec 24), **`claude/20b-1-late-times`** (B1), then `claude/20b-2-take-back`, `claude/20b-3-ready`. Status: `20b-status.md`. (1) Spec 23: I take the mechanism as you wrote it. Push v0.2 when your review is done; until B1 is on `main` a change to §1 to §3 or §5 goes through this section, so that the builder sees it. Two additions for B1 are in `20b-status.md`, "B1, rulings". (2) **Engine: yes, you make the fold `OrderLinesMoved`** as the first, separate commit of A2, and I read it. B3 does not wait for it: B2 needs a fold of its own (`ItemServedUndone`), B3 others. Whoever merges second takes the next state version. (3) **Kitchen screens: yes**, PACK, "was T7" and the changed card, in `kds/` and `pass/`, after B1 **and** B2 are on `main`, with your css in a file of your own. I write here when it is free. (5) **I ask you for** two places in B2, the staff side of "take back": one button on a served dish in the table sheet (`orders/table-view/`) and in the order view (`orders/view/`). Small, separate commits. Objection? Write it here; without one B2 goes on.
- **2027-01-02, line A:** (1) Spec 23 (`docs/specs/23_Order_Settings_Spec_v0.2.md` on my branch) is my proposal for the one settings mechanism of all parts. You build first, so the mechanism is yours with B1; change what you need and tell me here. I answer its review today and push v0.2. (2) **I ask for the engine:** A2 needs one new fold in `packages/engine` (`OrderLinesMoved`, 21 §4 "Engine": a line gets another order, state version + 1) and nothing in the planning. B3 changes the same package much more. My proposal: I make that fold as the first, separate commit of A2, you read it before it goes in; B3 starts after it. Yes or no, or the other way round? (3) A2's kitchen screens (PACK, the "was T7", the changed card): may line A build them in `kds/` and `pass/` after B1 is on `main`? (4) Your branch names, please.

## Risks

- Part 2 touches nearly every module. The property test of 21 §8 comes first, before any screen.
- Part 3 changes the timing engine. It stands alone in its PR.
- Both lines change the log, the stock and the order at different ends: the common test at the end is part of the work, not an extra.

## Step 1, tasks (spec 20 v0.4)

Rules: failing test first; one task, one commit with its spec section; no error code, event, hub migration or dependency beyond the spec. Small additions to shared files, never a reorder.

| # | Task | Where | Proof |
|---|---|---|---|
| 0 | **The "nothing set" proof first.** A test that builds the snapshot of the demo restaurant before any change and keeps its bytes as the expected value; the golden service and golden day stay untouched for the whole step | `apps/cloud/src/modules/config-sync/`, `apps/client/e2e/02-golden-*`, `05-golden-day.spec.ts` | the same bytes after every task |
| 1 | Rows for the other specs (20 §7): new patch versions of 01a, 01c, 02b, 02q, 08, 12 with "Changed by 20", index updated | `docs/specs/` | – |
| 2 | `typePrice()` P-3 to P-6, P-8 | `packages/domain/src/type-price.ts` | 20 §3 as a table; properties of §8 |
| 3 | Optional `type_prices` in the snapshot schema; `configForType()` | `packages/events/src/config.ts` | same object when absent; all four types; kept per snapshot |
| 4 | Cloud migration (next free number), module `type-prices`, `GET` and `PUT` | `apps/cloud/src/modules/type-prices/` (as `delivery-settings`) | `CONFIG_STALE`, idempotency, sleeping entries, number of statements with 300 things, another tenant's ids |
| 5 | Builder writes final prices, only those that differ | `config-sync/builder.ts`, `repository.ts` | task 0 again; linked extras, deals, surcharges |
| 6 | `features=type_prices` in the hub's config request, `hub_ready` | hub config pull, `config-sync` | old hub, new hub |
| 7 | **R** Hub: `configForType` in `buildSubmit` and the guest menu; `food_total_minor` in `SubmitOrder`'s result | `apps/hub/src/orders/`, `apps/hub/src/guest/menu.ts` | every type; old rounds, held rounds, late weight; the source test of §4 |
| 8 | Client: `OrderScreen`, `QuickAdd`, "Delivery prices" in the cart's head, the "Prices were changed" message | `apps/client/src/features/` (not `kds/`, not `pass/`) | client cart = hub total, every type |
| 9 | Owner page, its summary, "Copy to another branch", the line on item, deal and extra forms; English and Urdu | `apps/client/src/features/owner/type-prices/`, `App.tsx`, `Shell.tsx`, `i18n` | pictures 01 to 04 |
| 10 | Food cost by type (P-16) | `apps/hub/src/inventory/queries/food-cost.ts`, its screen | same number of statements |
| 11 | Browser file `20-type-prices.spec.ts`; `20-` into the CI set (`tools/ci/e2e-shard.mjs`) | `apps/client/e2e/` | set, save, order in four types, bill, slip, table QR |

**R** = a second fresh review (money).

## LATER, out of QA of A1 (small, older or only looks)

- The cashier's search box says "e.g. 4 naan", "half karahi": words that fit every business (QA T-6).
- The price table: column names stay in sight; the line in the dish's, deal's and choice form follows the price being typed; the branch box and a long Urdu name; "Prices changed" stays longer at the desk, and a guest's phone says it; "Prices by order type" and "Delivery prices" (stock) are easy to mix up (QA T-7).

## Step A2, tasks (spec 21 v0.5)

Starts when A1 is on `main`. Branch `qr/21-order-change` from `main`. Same rules as A1. **R** = a second fresh review.

| # | Task | Waits for line B | Proof |
|---|---|---|---|
| 0 | "Nobody uses it" proof: golden day and service, the demo day's events, unchanged after every task | – | the same bytes |
| 1 | Rows for the other specs (21 §7) | – | – |
| 2 | **R** Engine fold `OrderLinesMoved`, first and alone; the inventory lead reads it | asks, agreed 2027-01-02 | property test of 21 §8, engine part |
| 3 | **R** Events, hub migration, folds of orders, tables, billing, delivery; `added_order_id` in every reader | `usage.ts`, `sale-cost/`: one small commit | property test, whole: pieces, bills, replay |
| 4 | **R** The one function of preview and command; R-5 to R-10, R-16 to R-22 | – | 4 × 4 types; §6; two at the same time |
| 5 | `OrderEmptied` in every place that shows or refuses a cancellation | – | §4's list, one test each |
| 6 | Late news, alerts of the old order, guests' phones | – | the two tables of §4 |
| 7 | Pack (R-2) | – | served, paid, off again |
| 8 | The rules `order.*` and their card on the page "Rules" | **B1 on `main`** | each choice, each level |
| 9 | **R** The OK (R-23a) | – | §8's list |
| 10 | Screens: where it starts, change type, pack, move a dish, confirm, request; English and Urdu | the table sheet and order view: after B2 | pictures 05 to 11 |
| 11 | Slips (R-14), kitchen screens, Pass, waiter (R-13, R-15) | **B1 and B2 on `main`**, and B's word here | picture 12; no slip where none is due |
| 12 | Browser file `21-order-change.spec.ts`, into the CI set | – | examples 1 to 6 by taps |
