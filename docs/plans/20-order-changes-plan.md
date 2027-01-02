# Order changes: plan

Module: specs 20, 21, 22. Way of working: `08e-loop.md`. Lead branch: `claude/vibrant-heisenberg-pmouf1` (specs, pictures, plans, prompts). Builder FIXER 02q, tester QA 02q on the QR server; the lead reviews every step and merges it (owner, 2027-01-02) when QA is CLEAN and the full CI is green. Merge commit, no squash, one line to the owner before it. A merge is not an install. **Status: `20-status.md`.**

## Order and time

| Step | What | Time, build and QA | Can start |
|---|---|---|---|
| 1 | Part 1, prices by order type | about 1 day | now |
| 2 | Part 2, type change, move, pack, without the kitchen screens | 2 to 3 days | after Part 1 |
| 3 | Part 2, kitchen screens and Pass; the late times as settings | 1 day | after step 2 |
| 4 | Part 3, cooked and ready | about 2 days | after step 3 |

The times come from similar parts of this repo: suppliers (14) took a bit more than a day of commits, delivery (12) two days. They are estimates.

Steps 1 and 4 are one PR each. Steps 2 and 3 are built and tested one after the other and go into `main` in **one** PR (owner): without PACK on the kitchen screen the feature is only half there. The kitchen round (PR #770) is on `main` since 2027-01-02.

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
