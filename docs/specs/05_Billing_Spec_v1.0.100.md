# 05 Billing — Module Spec

## 12 Delivery money rows BL-4, BL-7 (12 v1.4 §3.8, §4.3, §11 task 10) — v1.0.100

**v1.0.100 — APPROVED with 12 Delivery v1.2 (owner, 2026-12-08; carried by 12 v1.3 / v1.4); the billing gate is ON (owner 2026-12-19, 12-Q20).** On **v1.0.99** (rows BL-1, BL-2, BL-3, BL-5, BL-6); v1.0.97 is the 10 Hub Appliance lanes' (`lane-10/*`, renumbered at merge). Applied by lane `lane-05/delivery-12` (12 §11 task 10). No migration (12's `0048_delivery` holds the settlement and receivable tables), no new error code (12 §9's codes are in §6.2).

| Row | Change | Status |
|---|---|---|
| BL-7 | `serviceChargeRateFor(sc, 'delivery')` returns **0** for every scope (`every_bill`, `dine_in`, absent): no delivery bill opens with a rule service charge (owner 12-Q32, H4-M2). The owner Billing page hint "(never on delivery)" is client task 11. | Built (test 44, service-charge part). |
| BL-4 (a) shifts fold | `SHIFTS_EVENT_TYPES` + `TripDispatched` (− `float_minor` on the payload's `shift_id`; none / 0 → no move), `RiderSettled` (+ `drawer_delta_minor` on `shift_id`), `RiderShortRepaid` (+ `amount_minor` on `shift_id`). Events only, rebuild = live. | Built (tests 25, 28 fold parts). |
| BL-4 (b) repay / write-off | 12 #9 `RepayRiderShort` (cash in through 05 DG-6 `moneyShiftOf(…, cash)`, an active `payment_class: 'cash'` mode else `422 PAYMENT_MODE_INVALID`) and #10 `WriteOffRiderShort` (no cash). An unknown `receivable_id` → `400 VALIDATION_FAILED path receivable_id` (12 names no code for it). Audit maps `rider_short_repaid`, `rider_short_written_off` (subject `rider_receivable`). `PAYMENT_MODE_INVALID` (422) is appended to `@pos/domain/src/errors.ts`: 12 §9 and Foundation v1.22 list it as reused, but no earlier spec had added it. | Built (tests 28 repay / write-off parts, 42 repay / write-off). |
| BL-4 (c) Q2 | 12 Q2 `rider-cash` (`settle-rider-cash`) reads BL-0 `keyCashDue` and `closeBlockers` for the riders' OUT / DELIVERED keys; `BILL_NOT_OPEN` is not shown as a blocker (a paid key). Optional `rider_staff_id`. The door-mode filter (R-6 / S-12) is one helper `delivery/door-modes.ts`, shared with the rider slip. 5 statements. | Built (test 35). |
| BL-4 (d) shift audience | 05's §6.30 audience table gains `TripDispatched`, `RiderSettled`, `RiderShortBooked`, `RiderShortRepaid` → the shift audience by `payload.shift_id` (a no-float trip names no shift: `close-shift-for-others` holders only), and `RiderShortWrittenOff` → `close-shift-for-others` holders only (12 §3.11, D5-m2, D6-n1). | Built (test 36, rider-money part). |
