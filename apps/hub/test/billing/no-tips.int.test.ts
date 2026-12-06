// ⚠️ 05 v1.0.41 DB-8 (R6, R2-6; #65s): no tips feature — `AddPayment` has no tip field (`.strict()` refuses one).
// (⚠️ 05 v1.0.50 S3: the DB-19 undo countdown tests that lived here went with the 2-minute undo; the holder's one-tap
// removal of their own part payment is tested in bill-hold.int.test.ts.)
import { describe, expect, it } from 'vitest';
import { AddPaymentPayload } from '../../src/billing/commands/payments';

describe('[05 v1.0.41 DB-8 #65s] no tips feature', () => {
  it('AddPayment has no tip field: .strict() refuses one; "round the change" is only a bigger tendered_minor', () => {
    const base = { bill_ref: { seating_id: 'S1' }, split_no: 1, mode_id: 'cash', direction: 'in', amount_minor: 10_000, expected_due_minor: 10_000 };
    expect(AddPaymentPayload.safeParse(base).success).toBe(true);
    expect(AddPaymentPayload.safeParse({ ...base, tendered_minor: 20_000 }).success).toBe(true);
    for (const tip of ['tip_minor', 'tip', 'gratuity_minor']) expect(AddPaymentPayload.safeParse({ ...base, [tip]: 500 }).success, tip).toBe(false);
    expect(Object.keys(AddPaymentPayload.shape).filter((k) => /tip|gratuity/.test(k))).toEqual([]);
  });
});
