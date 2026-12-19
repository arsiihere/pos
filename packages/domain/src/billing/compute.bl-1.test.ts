// ⚠️ Changed by 12 v1.4 (05 v1.0.99 row BL-1 (a), 12 CH-3): a line with `discountable: false` (the delivery charge)
// takes no share of the whole-bill discount — neither in the percent base nor in the caps, open or frozen.
import { describe, expect, it } from 'vitest';
import { computeBill, type ComputeBillInput } from './compute.js';
import { line, pkPbProfile, PK_RULES, TODAY } from './compute.fixtures.js';

function bill(over: Partial<ComputeBillInput> = {}): ComputeBillInput {
  return {
    business_date: TODAY,
    rules: PK_RULES,
    tax_profiles: [pkPbProfile('restaurant')],
    lines: [line('FOOD', 100_000, 'restaurant'), line('CHARGE', 15_000, 'restaurant', { discountable: false })],
    discount: null,
    service_charge: null,
    plan: { mode: 'none', split_no: 1 },
    payments: [],
    ...over,
  };
}

describe('[12 test 21] [05 v1.0.99 BL-1] the delivery charge line is never discounted', () => {
  it('a 10 % discount is 10 % of the food only; the charge line keeps its whole base', () => {
    const r = computeBill(bill({ discount: { kind: 'percent', value: 1000, frozen: null } }));
    expect(r.discount_minor).toBe(10_000);
    expect(r.lines.map((l) => [l.order_item_id, l.discount_minor])).toEqual([['FOOD', 10_000], ['CHARGE', 0]]);
  });
  it('an amount discount above the food is capped at the food (the charge line is no cap)', () => {
    const r = computeBill(bill({ discount: { kind: 'amount', value: 200_000, frozen: null } }));
    expect(r.discount_minor).toBe(100_000);
    expect(r.lines.find((l) => l.order_item_id === 'CHARGE')?.discount_minor).toBe(0);
  });
  it('a frozen discount that names the charge line still leaves it undiscounted', () => {
    const r = computeBill(bill({ discount: { kind: 'amount', value: 200_000, frozen: { amount_minor: 200_000, closed_discount_minor: 0, line_ids: ['FOOD', 'CHARGE'] } } }));
    expect(r.discount_minor).toBe(100_000);
    expect(r.lines.find((l) => l.order_item_id === 'CHARGE')?.discount_minor).toBe(0);
  });
  it('absent = discountable (every other line unchanged)', () => {
    const r = computeBill(bill({ lines: [line('FOOD', 100_000, 'restaurant'), line('MORE', 15_000, 'restaurant')], discount: { kind: 'percent', value: 1000, frozen: null } }));
    expect(r.discount_minor).toBe(11_500);
  });
});
