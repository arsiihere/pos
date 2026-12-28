# 08e plan

One phase at a time (`08e-loop.md` §1). Only the current phase is planned here.

## Phase 5: S-5 and S-7, the bill total and the wrong rate [08 v1.4.8 Part D §3.6, §8.7]

Built to match `docs/design/08e/phase-5/` (pictures 21 to 29). One new event (`ReceiptPriced`), one hub migration (0052), three new error codes, no cloud change. Failing test first; each commit cites its rows.

| Task | Rows | Files | Test first |
|---|---|---|---|
| T1 Pure rules | E5-3, E5-4, E5-9 | `packages/domain/src/inventory/` | bill check, price check, `unpriced_qty` in the fold |
| T2 Events, wires, errors | E5-1, E5-2, §9 | `packages/events`, `packages/domain/src/errors.ts`, foundation §6.2 | fixtures, strict payloads |
| T3 Migration and projection | §5.2, E5-6, E5-9 | `0052_inventory_bills.sql`, `projections/inventory.ts`, `item-steps.ts` | live = recompute = rebuild |
| T4 Receive with a bill | E5-1 – E5-4, E5-12 | `commands/receive-goods.ts` | bill, large price, a counted day |
| T5 Add or change the amount | E5-5, E5-7 | `commands/price-receipt.ts` | order of refusals, one price at a time |
| T6 Correct and undo | E5-8, E5-12 | `commands/reverse-inventory-entry.ts` | amounts kept, asked before one is lost |
| T7 Close and queries | E5-9 – E5-11 | `close-daily-sheet.ts`, `queries/` | fixed statements |
| T8 Screens | E5-13 – E5-20 | `features/inventory/`, i18n, CSS | pictures 21 to 29 |
| T9 Browser test, screenshots, prompts | all | `apps/client/e2e/`, `docs/plans/08e-prompt-*.md` | three sizes, en and ur |

## Phase 4: S-4, closing the day reminds about the count [08 v1.4.7 Part D §3.5, §8.6; 01a v2.23, 01b v1.24, 05 v1.0.104]

Built to match `docs/design/08e/phase-4/` (pictures 17 to 20). One cloud migration (0038), no hub migration, event, command, permission or error code. Failing test first; each commit cites its rows.

| Task | Rows | Files | Test first |
|---|---|---|---|
| T1 The setting | E4-1 | `packages/events` (staff, config), cloud migration 0038, config-sync builder | #70 |
| T2 What is not counted, on the two queries | E4-2 – E4-5 | hub `inventory/not-counted.ts`, `billing/queries/reports.ts` | #66 – #68 |
| T3 The reminders | E4-6 – E4-11 | client `inventory/reminder.tsx`, `InventoryScreen.tsx`, `desk/manager/`, `staff/shell/`, `StaffApp.tsx`, i18n, CSS | #69 |
| T4 The owner's choice | E4-12 | `owner/branches/BranchSettings.tsx` | #70 |
| T5 Browser test, screenshots | #71 | `apps/client/e2e/08-inventory-c.spec.ts` (its own hub) | #71 |

## Phase 3: S-2, S-3, S-9, any item can be counted and received [08 v1.4.6 Part D §3.4, §8.5]

Built to match `docs/design/08e/phase-3/` (pictures 12 to 16). One migration (`0051`), no new event, command, permission or error code. Failing test first; each commit cites its rows.

| Task | Rows | Files | Test first |
|---|---|---|---|
| T1 Tracked sets, lines, reach | E3-1 – E3-3 | `packages/events` (events, wire), hub `inventory/items.ts`, `commands/record-count.ts`, migration 0051, projection | #51, #59 |
| T2 The average restarts | E3-13, E3-14 | projection, `reverse-inventory-entry.ts`, `cost.ts` | #60 |
| T3 The close | E3-4 – E3-11 | `packages/domain/src/inventory/sheet.ts`, `usage.ts`, `close-daily-sheet.ts` | #52 – #58, #62 |
| T4 Day view | E3-12 | `queries/inventory-day.ts` | #61 |
| T5 Screens | E3-15 – E3-20 | `apps/client/src/features/inventory/`, `RecipeEditor.tsx`, i18n, CSS | #63 |
| T6 Browser test, screenshots | #64 | `apps/client/e2e/08-inventory-b.spec.ts` (its own hub), `08-inventory-shared.ts`, `owner-audit/batch-note.spec.ts` | #64 |

Day view with 200 uncounted items (T4, #61): 105 007 bytes, 7 statements.

## Phase 2: S-1b, who may use the screen, and one entry once, on its day [08 v1.4.5 Part D §8.4, 05a v1.0.16, 01b v1.23]

Built to match `docs/design/08e/phase-2/` (pictures 6 to 11). No event, migration or new error code. Failing test first; each commit cites its rows.

| Task | Rows | Files | Test first |
|---|---|---|---|
| T1 The screen gives the right | S1b-1, S1b-2 | `packages/domain/src/permissions.ts`, `apps/hub/src/auth/staff-directory.ts`, `features/staff/StaffApp.tsx` | #45 |
| T2 Expected open day | S1b-5 | `packages/events/src/inventory/wire.ts`, the three hub commands | #46 |
| T3 The stored entry and the card | S1b-6 – S1b-8a, S1b-11 | `features/inventory/` (`entry.ts`, `EntryCard.tsx`, the screen, the Close section), i18n, CSS | #47, #49 |
| T4 The day of a move | S1b-9, S1b-10 | same | #48 |
| T5 Hub admin and owner app text | S1b-3, S1b-4 | `apps/hub/src/admin/page.ts`, `features/owner/roles/RoleEditor.tsx`, `owner/staff/StaffForm.tsx`, i18n | #50 |
| T6 Browser test, runbook, screenshots | #50, S1b-12 | `apps/client/e2e/08-inventory*.ts`, `docs/runbooks/inventory-screen-rights.md` | #50 |

T3 and T4 are one commit: they share the screen and its state.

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
