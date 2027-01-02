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
| 1 to 11 | | – |

## From the lead

2027-01-02: start with task 0 of Step 1 in the plan. Questions for the lead: under "FOR THE LEAD" here, push, and go on with what does not depend on it.

2027-01-02, second note: **refresh QA's folder now** (prompt, spec 20 v0.4, pictures), QA waits for it to work out the paper sums.

2027-01-02, third note: **tasks 0 to 4 read by the lead, good work.** Your five points: all yes, as built (the exponent, `currency_code` and `categories` in `GET`, `kind: 'category'` in `sleeping`, the answer of `PUT`, `branches.hub_features`). Go on with 5. At the merge the migration number and the audit list (`config_audit_entity_check`) are made again over what is on `main` then: line B adds `order_rule` to the same list.

**Two lines now:** files and who goes first stand in the plan. For A1: nothing in `packages/engine`, `features/kds/`, `features/pass/`, `hub/src/kds/`, `hub/src/print/`; task 10 (food cost) is one small commit.

## FOR THE LEAD

–
