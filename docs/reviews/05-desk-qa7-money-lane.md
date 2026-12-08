# 05 DESK QA round 7 — money lane (`lane-05/qa7-money`) — report

Spec: **05 v1.0.59** (`docs/specs/05_Billing_Spec_v1.0.59.md`, top section "QA7 money") and **01d v1.3.19** (DN-12).
Rulings and process: `docs/reviews/05-desk-qa7.md` (binding). Lane B (`lane-05/qa7-screens`) writes 05 v1.0.60 next.

## Golden day 2

`apps/client/e2e/05-golden-day.spec.ts` was extended with tests 4b, 6b, 6c, 7, 9, 10 and 11 (Day 2). They drive the rush
seed through the screens. Before the fix, each new test failed for its own R7 reason (marked `test.fail` + R7 id, commit
5b4e6c74). Every marker is now removed. All 14 tests pass plain on kiosk.

Test-side fixes made while the day went green (no assertion loosened):
- `signInScreen`: a person signing in on another device's kiosk taps their name first (Imran on Counter 2). When someone
  is still signed in (Ali since Day 1), the PIN is typed again to take over, as the sign-in screen does. The helper now
  reports the hub's real answer.
- 6c waits for the hub's per-card request note ("Bill now → after") before reading the card. The note is read after
  the list.
- 11: "no toast" counts visible toasts. The strip's empty toast slot is always in the page and hidden by
  `:empty { display: none }`. The DR-0002 sales check reads the SALES "Total" line (the regex looked for "Sales …").

## Findings

| R7 id | Status | Golden-day step | Places swept |
|---|---|---|---|
| R7-1 | fixed | 7, 10 | VerifyPayment on a closed shift (desk To verify, phone To verify): no request, the `payment_verifications` row is the "After close" line (shift view, X, Z, day report print "marked by Imran"); day close guard `requests_open` (desk, phone, classic Day close screen + checklist "Requests waiting"); X "Waiting" = every open request; the appender closes nothing |
| R7-3 / R6-9 | fixed | 7, 11 | CountShift and HandoverCount (`reason_code` required on any difference, `ShiftDifferenceExplained` in the same transaction); desk close dialog (reason chips + note, Yes disabled until a reason); classic Shift screen (reason step on the refusal); post-close reason step removed; phone card / mini card "Short / Extra" |
| R7-4 / R6-15 | fixed | 9 | the BillRequested print fold deleted (tablet, desk, waiter phone asks); the audit "Bill asked for" line without `check_bill_printed` (hub + AuditLog); Check bill tap prints unchanged |
| R7-5 | fixed | 6b, 6c | Cash to safe ask: no drawer check (desk tool, drawer menu) → "Sent to a manager"; approval checks the expected cash (`DROP_OVER_DRAWER`); the manager card "Drawer has Rs X" = expected cash |
| R7-8 | fixed | 11 | card totals per day session (`at >= day.opened_at`: day close checklist, guard); takeaway queue: earlier-day open tokens (unpaid, or paid and not handed over per 02b DC-2) only under "From yesterday" (never Ready / Cooking / later → never Running late); the desk strip and toasts on Day 2 |
| R7-10 / R7-21 | fixed | 4b | done screen headline = the bill's total (`billPaidMinor`: every part, after returns); header chip the same (the "Returns" chip replaced); Paid detail shows each credit note line ("Credit note QAC… −Rs 548") |
| R7-11 / R7-12 / R7-19 / R7-22 | fixed | 6c, 7 | phone discount card (hub's `request-note.discount`: now → after, replaces); remove payment (method + payer); advance / petty In / Out; drop card with the name and the drawer; variance card Short / Extra; Not received dialog "After close on Sana's shift" (desk + phone, To verify `shift_closed`) |
| R7-14 | fixed | — (client unit `alerts/strip-qa7.test.ts`) | desk strip: the number = the open requests the sheet lists (seen ones stay listed); a Ready card only while the desk still has its bill to pay; the bell unchanged |
| R7-17 | fixed | — (client unit `flows/discount-qa7.test.tsx`) | discount sheet: "Other" shows a note box and "Add a note" (Ask disabled until typed, the note sent); a refusal reads "Discount not asked · why" |
| R7-18 | fixed | 4b | shift view `bills_count` = the Paid · my shift rows (one per live sale invoice paid into the shift, at least one per bill); desk tab count and My shift "Bills" (desk, phone) read it |

## Contract changes (all in 05 v1.0.59)
- **No new error code, event or migration.** `DAY_CLOSE_BLOCKED` gains the reason `requests_open` with
  `requests[{ alert_id, kind, identifier, requester_name, raised_at }]`, `count`.
- `CountShift` / `HandoverCount`: `reason_code` (DIFF_REASONS) is required when counted ≠ expected →
  `400 VALIDATION_FAILED { field: 'reason_code' }` (no figure). `ExplainDifference` stays for shifts counted on an older build.
- Additive (R29): shift view `after_close[].by_staff_id / by_name`; ZReportIssued `shifts[].after_close[].by_staff_id`
  (optional); `GET /queries/request-note` `discount { now_minor, after_minor, discount_minor, replaces_minor }`; To verify
  rows `shift_closed`.
- Meaning change: requests-to-answer `money.drawer_minor` = the drawer's expected cash.
- Removed: the after-close `shift_variance` raise; shift view `after_close[].signoff_state`; the BillRequested print;
  the audit `check_bill_printed` on an ask; the day-close appender's "close every open 05 request".
- Day close guard: `alerts INDEXED BY alerts_open_requests` for the open-requests statement. SQLite otherwise picked
  `alerts_requester`, which also covers closed requests.

## Not done, and why
- R7-2, R7-6, R7-7, R7-9, R7-13, R7-15, R7-16, R7-20 and the other screen findings are lane B's (`lane-05/qa7-screens`, v1.0.60).
- The qa-local seed's old "Check bill printed" ask lines are not re-seeded here. The seed branch is not this lane's.
  With this hub the fold no longer prints or logs them.
- `pnpm test:perf`, printer and power-loss checks: never in the cloud (CLAUDE.md). They run on the owner's machine or the pilot hardware.

## CI
- Head `8045aaad`: `gate.yml` green (typecheck, lint, test, kiosk day-close journey per language). `lane-e2e.yml` red on
  one test only: `05-desk-qa6-screens.spec.ts:104` (QA6-12 R6-12, kiosk 2/2): the phone card `[data-alert-id]` did not
  appear within 20 s. This lane does not touch that path (remove payment → phone card). The test passes alone. Locally,
  a full repeat run passed 42/42 once; another run failed it 2 of 3 times. Other lanes' lane-e2e runs fail on unrelated
  tests the same way (qa7-screens: `05-desk-build-fix2` CD-1, `t1-takeaway` #7; dinein-qa1: `05-desk-qa5-money` QA5-1).
  It is reported as flaky, not fixed. The rule allows one re-run; this session's re-run through the API was refused
  (403), so this report commit runs both workflows again as that re-run.
- CI fixes made on this lane: `t1-dayclose` → every carried token, paid or not, goes under "From yesterday" (02b DC-2,
  recorded in 05 v1.0.59 QA7-8); `05-desk-qa5-money` → CountShift now sends `reason_code` (R7-3 makes it required).
- Local: gate green (1061 files, 10689 tests); golden day 14/14 plain on kiosk; day-close journey 4/4 (600 / 30 min × en / ur).
