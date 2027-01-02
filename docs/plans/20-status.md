# Order changes: status

Way of working: `08e-loop.md`, with the order and the PRs of `20-order-changes-plan.md`. The fixer writes this file on the working branch with every push.

**State: BUILD. Step 1 (Part 1, prices by order type), branch `qr/20-type-prices`.**

| Step | State |
|---|---|
| 1. Prices by order type (spec 20 v0.4) | FIXER 02q builds from 2027-01-02 |
| 2. Type change, move, pack (spec 21) | the lead changes the spec |
| 3. Its kitchen screens and the Pass, late times as settings | waits for 2; into `main` together with 2 |
| 4. Cooked and ready (spec 22) | the lead changes the spec |

## Tasks of step 1

| # | Task | State |
|---|---|---|
| 0 | The "nothing set" proof | done: `apps/cloud/test/type-prices/nothing-set.int.test.ts`, the bytes of the demo restaurant's three branches (own prices at two of them) from before any change; golden files untouched |
| 1 to 11 | | – |

## From the lead

2027-01-02: start with task 0 of Step 1 in the plan. Questions for the lead: under "FOR THE LEAD" here, push, and go on with what does not depend on it.

## FOR THE LEAD

–
