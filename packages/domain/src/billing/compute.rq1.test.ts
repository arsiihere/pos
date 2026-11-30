// ⚠️ 05 v1.0.47 R-Q1 (F2, F53, F11; lead + owner 2026-11-29 DESK QA round 1): every payment method's total is whole
// rupees, rounded with the bill's frozen rule exactly as cash is — also under `applies_to: 'cash'` (the QA kit's
// rule): the card / wallet due, `totals_by_mode[].total_minor`, a split's due per mode; the difference is that
// mode's untaxed rounding line (§3.5 (7)); the tax rows stay on the exact amounts (§25).
import { describe, expect, it } from 'vitest';
import { computeBill, type ComputeBillInput, type ComputeMode, type ComputePayment, type ComputeSplitResult } from './compute.js';
import { line, PK_RULES, pkPbProfile, TODAY } from './compute.fixtures.js';

const mode = (mode_id: string, kind: string, payment_class: 'cash' | 'digital', tax_rate_bp: number): ComputeMode => ({ mode_id, kind, payment_class, tax_rate_bp, is_active: true });
/** the QA kit's modes (qa-local setup): Cash 16 %, Card 5 %, wallets 5 %; rounding Rs 1 nearest, applies_to 'cash' */
const MODES: ComputeMode[] = [mode('cash', 'cash', 'cash', 1600), mode('card', 'card', 'digital', 500), mode('easypaisa', 'static_qr', 'digital', 500)];
const KIT_RULES = { ...PK_RULES, rounding: { step_minor: 100, mode: 'nearest' as const, applies_to: 'cash' as const } };

function bill(base_minor: number, over: Partial<ComputeBillInput> = {}): ComputeBillInput {
  return {
    business_date: TODAY,
    rules: KIT_RULES,
    tax_profiles: [pkPbProfile()],
    lines: [line('L1', base_minor, 'restaurant')],
    discount: null,
    service_charge: null,
    plan: { mode: 'none', split_no: 1 },
    payments: [],
    modes: MODES,
    ...over,
  };
}
const pay = (mode_id: string, amount_minor: number, split_no = 1): ComputePayment => ({
  split_no,
  mode_id,
  payment_class: mode_id === 'cash' ? 'cash' : 'digital',
  direction: 'in',
  amount_minor,
});
const dueOf = (s: ComputeSplitResult, mode_id: string) => s.dues_by_mode.find((d) => d.mode_id === mode_id)?.due_minor;
const byMode = (b: ComputeBillInput, mode_id: string) => computeBill(b).totals_by_mode.find((m) => m.mode_id === mode_id)?.total_minor;

describe('[05 v1.0.47 R-Q1, F2] every mode total is whole rupees under the bill’s frozen rule (applies_to cash too)', () => {
  it.each([
    ['T9', 67_000, 70_400, 77_700],
    ['T2', 363_000, 381_200, 421_100],
    ['LEA 4471', 103_000, 108_200, 119_500],
    ['Family 2', 1_060_500, 1_113_500, 1_230_200],
  ])('%s base %i → card / wallet %i, cash %i (whole rupees, the split due and totals_by_mode agree)', (_name, base, card, cash) => {
    const b = bill(base);
    const s = computeBill(b).splits[0] as ComputeSplitResult;
    expect(dueOf(s, 'card')).toBe(card);
    expect(dueOf(s, 'easypaisa')).toBe(card);
    expect(dueOf(s, 'cash')).toBe(cash);
    expect(s.card_due_minor).toBe(card);
    expect(byMode(b, 'card')).toBe(card);
    expect(byMode(b, 'easypaisa')).toBe(card);
    expect(byMode(b, 'cash')).toBe(cash);
    expect(computeBill(b).totals_default_digital.total_minor).toBe(card);
  });

  it('T9: card 703.50 → 704 is what pays it; the invoice: tax on the exact amount, +0.50 untaxed rounding line', () => {
    const s = computeBill(bill(67_000, { payments: [pay('card', 70_400)] })).splits[0] as ComputeSplitResult;
    expect(s.balance_minor).toBe(0);
    expect(s.totals.as_paid.taxes.map((t) => [t.rate_bp, t.base_minor, t.tax_minor])).toEqual([[500, 67_000, 3_350]]);
    expect(s.totals.as_paid.exact_total_minor).toBe(70_350);
    expect(s.totals.as_paid.rounding_minor).toBe(50);
    expect(s.totals.as_paid.total_minor).toBe(70_400);
  });

  it('T2: 3,811.50 → 3,812 by card; a card in of 3,812 closes it with a +0.50 rounding line', () => {
    const s = computeBill(bill(363_000, { payments: [pay('card', 381_200)] })).splits[0] as ComputeSplitResult;
    expect(s.balance_minor).toBe(0);
    expect(s.totals.as_paid.rounding_minor).toBe(50);
  });

  it('an equal split of 2 by card: each split’s card due is whole rupees and Σ = the bill’s card total', () => {
    const b = bill(67_000, { plan: { mode: 'equal', splits: [{ split_no: 1 }, { split_no: 2 }] } });
    const r = computeBill(b);
    const dues = r.splits.map((s) => dueOf(s, 'card') as number);
    for (const d of dues) expect(d % 100).toBe(0);
    expect(dues.reduce((a, x) => a + x, 0)).toBe(70_400);
    expect(byMode(b, 'card')).toBe(70_400);
  });
});
