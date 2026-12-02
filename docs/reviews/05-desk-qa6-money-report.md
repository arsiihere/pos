# 05 Cash desk — QA round 6, money lane report (`lane-05/qa6-money`)

**Head: `64a4beaf`** — CI **gate ✓** and **lane-e2e ✓** (kiosk 1/2, 2/2, tablet-landscape 1/2, 2/2) on that SHA; local gate (`TMPDIR=/dev/shm … typecheck && lint && test`) ✓ (1052 test files) on `bc1bc3a9`, and the later change (02b notice + QA5 e2e) re-run locally: client unit tests ✓, `05-desk-qa5-money` + `05-golden-day` e2e ✓ on kiosk and tablet-landscape. This report's own commit follows that head (docs only).

Specs: **05 v1.0.57**, **02b v1.0.40**, **01d v1.3.18** (lane B writes 05 v1.0.58 on top).
Lead rulings applied after the first push (2026-12-02): R6-13 reverses R5-22 (blind count kept, no drawer figure on any cashier screen); R6-1 snapshot at the first order + migration 0040 OK; ZReportIssued `shifts[].after_close`, `requests-to-answer.money` and the shift view fields OK (`drop_available_minor` removed).

## Golden day (lead triage process (1))

`apps/client/e2e/05-golden-day.spec.ts` + `apps/client/e2e/golden-fixture.ts`: QA6's day on the RUSH seed (qa-local menu, prices, billing, people) on a hub of its own in the spec's worker; Sana (Counter 1), Ali (Counter 2), Owais (tablet), Imran (phone), Arsalan; a ledger kept in the test. Ten serial parts, kiosk only (the `05-` set, so lane-e2e runs it). Committed failing first (`b9e0b758`, each known failure `test.fail` + its R6 id); it reproduced QA's numbers (T12 Rs 3,394 after 5 → 10 %, "Total in cash Rs 4,421" on a card bill, Rounding −Rs 861, T14 Rs 3,264, the vanished offline round, the 1:50 print). **Now passes plain; no `test.fail` left.**

## Findings

| R6 | Spec row | Fixed | Tests | Places swept |
|---|---|---|---|---|
| R6-1 BLOCKER | 05 P1 | ✓ | hub `desk-qa6-money.int.test.ts` (P1 ×2); golden 1 | ensureBill, bill view + summaries, open bills (rail, open pane), key/seating balances, check bill, AddPayment rate, CloseSplit + receipt, SetSplits, discount, service charge, buyer id, reopen settle |
| R6-2 | 02b S6b-6 | ✓ | client `queue/queue-refused.test.ts`; golden 8; `05-desk-qa5-money` R5-1 (still green) | shell notice on every other screen (`QueuedPaidNotice`, `data-queued-paid`), the seating's own order screen (the round back in its cart with its notice; the queue-log copy settled — one notice per round), queue log |
| R6-3 | 05 P2 | ✓ | hub P2; golden 2 (hub + Paid list UI) | bills-today payers / paid_at; Paid list rows, "Paid · my shift" |
| R6-4/5/25/26 | 05 P3 | ✓ | domain `summary.test.ts`; client BillCol-qa4, desk-qa2(-fix2), desk-screen, desk-flows (updated); golden 3 | billSummary; BillCol (part paid, Paid in full, tax line); DeskScreen done re-read; SplitLeft |
| R6-6 | 05 P4 | ✓ | golden 4 | bill view summary input |
| R6-18 | 05 P5 | ✓ | domain `docs.test.ts`; hub close-split (updated R-92 case); golden 4 | credit note (fold + reprint), receipt (close + reprint) |
| R6-8 | 05 P6 | ✓ | client manager-live, day-close (updated); golden 10 | day close row + list |
| R6-9 | 05 P7 | ✓ | hub shift-close / money-properties (updated to P7); golden 7 | CountShift, HandoverCount, count preview |
| R6-10 | 05 P8 | ✓ | hub desk-build-a1 (updated); golden 7, 10 | VerifyPayment, shift view, X/Z, day report, ZReportIssued |
| R6-11 | 05 P9 | ✓ | hub P9; golden 5 (sheet UI + card) | discount-preview query, Discount sheet, approver card |
| R6-13 | 05 P10 (lead ruling) | ✓ | hub P10 blind guard, desk-qa4 (strict); client `i18n/qa6-blind-guard.test.ts`, desk-qa4, desk-flows; blind-count tests restored strict; golden 6 | drop ask + approval, drop dialog, refusal texts, approver card |
| R6-14 | 05 P11 | ✓ | golden 6 | approver petty card (phone, strip sheet, inbox) |
| R6-15 | 05 P12 | ✓ | golden 9 | §6.4 BillRequested fold |
| R6-16 | 01d DN-11 | ✓ | hub alerts inbox-catch-up (updated) | always_on resolution for approvals + no_approver |
| R6-30 | 05 P13 | ✓ | golden 10 | Today so far |
| R6-31 | 05 P14 | ✓ | domain `docs.test.ts` | receipt + credit note totals |
| R6-34 | 05 P15 | ✓ | golden 9 | audit-log query + client row, money-flags |

## Event / schema / migration changes
- Migration **0040 `config_applied`** (backfilled from BranchConfigApplied); projection `branch_config` writes it.
- **ZReportIssued v1**: R29-additive optional `report.shifts[].after_close[]`.
- Query contracts: `requests-to-answer` rows `money` (optional); shift view `after_close`; `bills-today` invoice `payers`; new `GET /queries/discount-preview`.
- `DROP_OVER_DRAWER` details are now `{}`. No new event type, no new error code.

## Not done / notes
- The golden day plays the day by the hub API with targeted screen checks (desk footers, done screens, Paid list, discount sheet, day close, Today so far, tablet notice) rather than tapping every action through the UI.
- Superseded tests updated to the new rules (not weakened): the variance threshold (P7), R-92's change line (P5), drop refusal at approval only (P10), approval escalation to kitchen screens (DN-11), "Left" in two methods (P3), the X's waiting list voids-only (P6), QA5-39's "no sign-off" e2e (P7, now signed off and approved).
- R6-15: the root cause pinned is the waiter's ask landing while a counter had the bill open; opening alone never printed in the replay.
- Spec rows naming `BillCol-qa6`, `Discount-qa6`, `drop-qa6`, `labels-qa6`, `today-qa6`, `day-close-qa6` test files: covered by the updated existing tests and the golden day instead (listed above).
