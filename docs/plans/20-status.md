# Order changes: status

Way of working: `08e-loop.md`, with the order and the PRs of `20-order-changes-plan.md`. The fixer writes this file on the working branch with every push.

**State: BUILD. Step A1 (Part 1, prices by order type), branch `qr/20-type-prices`.**

This file is line A. Line B (late times, hand-over, cooked and ready) belongs to the inventory lead; see the plan.

| Step | State |
|---|---|
| A1. Prices by order type (spec 20 v0.4) | FIXER 02q builds since 2027-01-02 |
| A2. Type change, move, pack, with its kitchen screens (spec 21) | the lead changes the spec to settings |

## Tasks of step 1

| # | Task | State |
|---|---|---|
| 0 | The "nothing set" proof | done: `apps/cloud/test/type-prices/nothing-set.int.test.ts`, the bytes of the demo restaurant's three branches (own prices at two of them) from before any change; golden files untouched |
| 1 | Rows for the other specs | done: 01a v2.30, 01c v1.9, 02b v1.0.78, 02q v1.3, 08 v1.4.13, 12 v1.12, the index |
| 2 | `typePrice()` | done, with `typePricer()` (P-3, P-8, P-9 for one branch's set): the builder and the owner's page use the same |
| 3 | `type_prices`, `configForType()` | done |
| 4 | Cloud: migration 0053, `GET` and `PUT /v1/admin/type-prices` | done: 6 statements to read, the same number for 8 and for 308 things |
| 5 to 11 | | – |

## From the lead

2027-01-02: start with task 0 of Step 1 in the plan. Questions for the lead: under "FOR THE LEAD" here, push, and go on with what does not depend on it.

2027-01-02, second note: **refresh QA's folder now** (prompt, spec 20 v0.4, pictures), QA waits for it to work out the paper sums.

2027-01-02, third note: **tasks 0 to 4 read by the lead, good work.** Your five points: all yes, as built (the exponent, `currency_code` and `categories` in `GET`, `kind: 'category'` in `sleeping`, the answer of `PUT`, `branches.hub_features`). Go on with 5. At the merge the migration number and the audit list (`config_audit_entity_check`) are made again over what is on `main` then: line B adds `order_rule` to the same list.

**Two lines now:** files and who goes first stand in the plan. For A1: nothing in `packages/engine`, `features/kds/`, `features/pass/`, `hub/src/kds/`, `hub/src/print/`; task 10 (food cost) is one small commit.

## FOR THE LEAD

Nothing here stops me; each is built as written here, say so if you want it another way.

1. `typePrice()` needs the currency's exponent for P-6, so it has one more input than §4 names: `exponent`.
2. `GET /v1/admin/type-prices` also answers `currency_code` and `categories: [{ category_id, name }]` in the menu's order: the page needs both, and so it makes one request.
3. `sleeping` can also hold `{ kind: 'category' }`: the percentage of an archived category is kept like a fixed price of an archived dish.
4. `PUT` answers `{ branch_id, version }`; the page reads the set again.
5. "Stored at the branch's sync row": there is no such table; it is the column `branches.hub_features`, beside `hub_last_seen_at`, in the same migration.
