# 08e plan

One phase at a time (`08e-loop.md` §1). Only the current phase is planned here.

## Phase 1: S-1a, the Inventory screen's design [08 v1.4.4 Part D §8.3]

Built to match the approved pictures in `docs/design/08e/`. Client only: no hub, event, cloud or migration file changes. Failing test first in every task; one commit per task, citing its rows.

| Task | Rows | Files | Test first |
|---|---|---|---|
| T1 Quantity text | S1a-6 | `inventory/qty.ts`, `close/CloseSection.tsx` (`fracText`), i18n | #37 in `qty.test.ts`; expected texts of #34 – #36 |
| T2 Kit parts and CSS | S1a-1, S1a-4, S1a-8 | `inventory/parts.tsx`, `inventory/styles.ts`, `packages/ui-kit/components/staff-08-inventory.css` | #41 (source guard) |
| T3 Screen: order, actions, entries, count, picker, states | S1a-1 – S1a-5, S1a-7 – S1a-9, S1a-12 | `inventory/InventoryScreen.tsx`, i18n | #38, #39, #41 |
| T4 Close section: dialogs, states, sheet cards, same reason once | S1a-1, S1a-8 – S1a-11 | `inventory/close/CloseSection.tsx`, i18n | #39, #40 |
| T5 Owner app text | S1a-13 | i18n, `owner/stock-items/StockItems.test.tsx` | the pinned text |
| T6 Browser test and CI | S1a-14, #42 | `apps/client/e2e/08-inventory*.ts`, `tools/ci/e2e-shard.mjs`, `tools/ci/e2e-timings.json` | #42 |
| T7 Screenshots | S1a-14 | none in the repo | three sizes, en and ur, looked at by the lead |

T1 – T5 are one commit: they share the screen, the drafts and the text files, and none of them passes its tests alone. T6 is its own.

Existing tests change only where a row changes the text or the way an item is picked; the commit names the row. No assertion is dropped.
