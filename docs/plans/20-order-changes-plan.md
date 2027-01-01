# Order changes: plan

Module: specs 20, 21, 22. Way of working: `08e-loop.md`. Lead branch: `claude/vibrant-heisenberg-pmouf1`. Builder FIXER 02q, tester QA 02q on the QR server. **Status: spec and pictures done, waits for the owner's OK. No code.**

## Order and time

| Step | What | Time, build and QA | Can start |
|---|---|---|---|
| 1 | Part 1, prices by order type | about 1 day | after the OK |
| 2 | Part 2, type change, move, pack, without the kitchen screens | 2 to 3 days | after Part 1 |
| 3 | Part 2, kitchen screens and Pass | half a day | after the kitchen round is on `main` |
| 4 | Part 3, cooked and ready | about 2 days | after step 3 |

The times come from similar parts of this repo: suppliers (14) took a bit more than a day of commits, delivery (12) two days. They are estimates.

Each step is one PR into `main`. Step 2 is not merged before step 3: without PACK on the kitchen screen the feature is only half there.

## Files that meet with the other lead (kitchen round, inventory)

| Files | Needed in | How we avoid a clash |
|---|---|---|
| `apps/client/src/features/kds/`, `features/pass/`, `kds-03-additions.css`, `pass-r3.css`, specs 03b and 03c | steps 3 and 4 | not touched before his round is on `main` |
| `apps/hub/src/kds/`, `apps/hub/src/print/` | step 2 (events, slip) | ask him first which files he changes; else step 3 |
| `apps/hub/src/inventory/usage.ts`, `queries/food-cost.ts`, `purchase/queries/order-needs.ts`, spec 08 | food cost by type (step 1, small), dish identity (step 2, small), box as used flour (step 4) | he is told before, one small commit each |
| `packages/domain/src/permissions.ts`, `errors.ts`, migrations, spec index | all | added at the end of the lists; numbers are given at the merge |

## Risks

- Part 2 touches nearly every module. The property test of 21 §8 comes first, before any screen.
- Part 3 changes the timing engine. It stands alone in its PR.
