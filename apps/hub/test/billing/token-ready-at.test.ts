// ⚠️ 05 v1.0.56 L1 (lead 2026-12-02, R5-54; supersedes 05 v1.0.48 QB-16's engine read): QA's token slips said
// 7:19–7:46 while the receipts of Tokens 1–6 all said "Ready ~7:18", and Token 10's kitchen ticket said 7:43 against its
// slip's 7:46. One ready time per token: computed once at accept, stored on the order, printed everywhere; a kitchen
// delay never rewrites it.
import { describe, expect, it } from 'vitest';
import { tokenReadyAt } from '../../src/billing/print/ready-times';
import { tokenReadyOf } from '../../src/print/render/ready-at';

const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 1, 14, 0); // 7:00 PM PKT
const order = (ready_at_ms: number | null) => ({ order_type: 'takeaway' as const, placed_by: 'S1', token: 10, car_number: null, ready_at_ms });

describe('[05 v1.0.56 L1 R5-54] a token\'s one ready time', () => {
  it('Token 10: the receipt prints the stored 7:46 — the same as its slip — however late the kitchen runs', () => {
    expect(tokenReadyAt([order(T0 + 46 * MIN)])).toBe(T0 + 46 * MIN);
  });
  it('a token with an addition: the latest of its orders\' stored times; an order with none adds nothing', () => {
    expect(tokenReadyAt([order(T0 + 19 * MIN), order(T0 + 31 * MIN), order(null)])).toBe(T0 + 31 * MIN);
    expect(tokenReadyAt([order(null)])).toBeNull();
  });
  it('tokenReadyOf leaves cancelled orders out', () => {
    expect(tokenReadyOf([{ cancelled_at: null, ready_at_ms: T0 + 10 * MIN }, { cancelled_at: T0, ready_at_ms: T0 + 50 * MIN }])).toBe(T0 + 10 * MIN);
  });
});
