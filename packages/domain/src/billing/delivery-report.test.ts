import { describe, expect, it } from 'vitest';
import type { Doc } from '../print.js';
import { buildReportDoc, buildShiftReportDoc, type ReportDocInput, type ShiftReportDocInput } from './docs.js';
import { shiftCashLines } from './shift-cash.js';

// ⚠️ 05 v1.0.102 DZ-2, DZ-4, DZ-5 (12 v1.6 task 10, tests 25 paper / X, 45, 18b Z row): the Z / X RIDERS and DELIVERY OPEN
// sections and the shift paper's rider rows; an older report (no `delivery`) prints as before.

const texts = (doc: Doc): string[] => doc.blocks.flatMap((b) => ('text' in b ? b.text.split('\n') : []));
const ctx = { width_cols: 48 as const, currency_exponent: 2, utc_offset_ms: 5 * 3_600_000 };
const ISSUED_AT = Date.UTC(2026, 11, 20, 18, 0);

function report(over: Partial<ReportDocInput> = {}): ReportDocInput {
  return {
    kind: 'z',
    z_no: 7,
    business_date: '2026-12-20',
    issued_at: ISSUED_AT,
    currency_code: 'PKR',
    sales: { invoice_count: 0, gross_minor: 0, discounts: { count: 0, value_minor: 0, by_reason: [], entries: [] }, service_charge_minor: 0, net_minor: 0, taxes: [], rounding_minor: 0, total_minor: 0 },
    credits: { count: 0, value_minor: 0, by_reason: [] },
    net_after_credits_minor: 0,
    payments_by_mode: [],
    comps: { value_minor: 0, voided_minor: 0, removals: { count: 0, value_minor: 0 } },
    voids: [],
    reopens: { count: 0, value_minor: 0, entries: [] },
    petty_cash: [],
    open_advances: [],
    shifts: [],
    variance_signoffs: [],
    pending_signoffs: [],
    takings_by_taker: [],
    full_refunds: { count: 0, value_minor: 0 },
    fiscal: { pending: 0, acked: 0, rejected: 0, not_required: 0 },
    bills: { count: 0, average_minor: 0 },
    open_bills: [],
    carried_over: [],
    brought_forward: [],
    carried_forward: [],
    ...over,
  } as ReportDocInput;
}

const DELIVERY: NonNullable<ReportDocInput['delivery']> = {
  riders: [
    {
      rider_staff_id: 'r1',
      floats_out_minor: 200_000,
      floats_returned_minor: 200_000,
      cod_collected_minor: 545_000,
      short_loss_minor: 0,
      short_owed_minor: 15_000,
      owed_repaid_minor: 5_000,
      owed_written_off_minor: 0,
      extra_minor: 0,
      trips: 2,
      delivered: 4,
      came_back: 1,
      avg_delivered_minutes: 38,
    },
  ],
  open: {
    paid_out: { count: 1, amount_minor: 174_000 },
    refunds_owed: { count: 1, amount_minor: 66_000 },
    money_held: { count: 1, amount_minor: 30_000 },
    floats: [{ rider_staff_id: 'r1', amount_minor: 50_000, age_minutes: 95 }],
    receivables: [{ rider_staff_id: 'r1', amount_minor: 10_000, from_business_date: '2026-12-18' }],
  },
};

describe('[05 v1.0.102 DZ-4; 12 test 45] the day report RIDERS and DELIVERY OPEN sections', () => {
  it('prints the rider lines and the open items before SHIFTS; zero lines are left out', () => {
    const t = texts(buildReportDoc(report({ delivery: DELIVERY }), { r1: 'Faisal' }, ctx));
    const at = (s: string) => t.findIndex((l) => l.startsWith(s));
    expect(at('RIDERS')).toBeGreaterThan(0);
    expect(at('RIDERS')).toBeLessThan(at('SHIFTS'));
    expect(t).toContain('Faisal');
    for (const [label, amount] of [
      ['Floats out', '2,000'],
      ['Floats back', '2,000'],
      ['COD collected', '5,450'],
      ['Short (owed)', '150'],
      ['Owed repaid', '50'],
    ] as const) {
      expect(t.find((l) => l.startsWith(`  ${label}`))).toMatch(new RegExp(` ${amount}$`));
    }
    expect(t.some((l) => l.startsWith('  Short (loss)'))).toBe(false);
    expect(t.some((l) => l.startsWith('  Owed written off'))).toBe(false);
    expect(t).toContain('  Trips 2 - delivered 4 - came back 1');
    expect(t.find((l) => l.startsWith('  Avg to door'))).toMatch(/ 38 min$/);
    expect(at('DELIVERY OPEN')).toBeGreaterThan(at('RIDERS'));
    expect(t.find((l) => l.startsWith('Paid on the road (1)'))).toMatch(/ 1,740$/);
    expect(t.find((l) => l.startsWith('Refunds owed (1)'))).toMatch(/ 660$/);
    expect(t.find((l) => l.startsWith('Money held, cancelled (1)'))).toMatch(/ 300$/);
    expect(t.find((l) => l.startsWith('Float out Faisal 95 min'))).toMatch(/ 500$/);
    expect(t.find((l) => l.startsWith('Owed Faisal from 2026-12-18'))).toMatch(/ 100$/);
  });

  it('[12r QA R-74] what was charged to a rider stands before what was taken off, so his lines end at his debt; none = no line', () => {
    const riders = [{ ...DELIVERY.riders[0]!, short_owed_minor: 50_000, owed_repaid_minor: 4_000, owed_written_off_minor: 6_000, owed_covered_minor: 30_000, owed_charged: { count: 3, amount_minor: 679_500 }, owed_lifted_minor: 505_500 }];
    const t = texts(buildReportDoc(report({ delivery: { ...DELIVERY, riders } }), { r1: 'Kashif' }, ctx));
    const at = t.findIndex((l) => l.startsWith('  Not received, charged (3)'));
    expect(t[at]).toMatch(/ 6,795$/);
    expect(t[at + 1]).toMatch(/^ {2}Charge taken off .* 5,055$/);
    expect(texts(buildReportDoc(report({ delivery: DELIVERY }), { r1: 'Kashif' }, ctx)).some((l) => l.includes('Not received, charged'))).toBe(false);
  });

  it('an older report or a day with no delivery prints neither section; an empty open part prints no DELIVERY OPEN', () => {
    expect(texts(buildReportDoc(report(), {}, ctx)).some((l) => l === 'RIDERS' || l === 'DELIVERY OPEN')).toBe(false);
    const none = { paid_out: { count: 0, amount_minor: 0 }, refunds_owed: { count: 0, amount_minor: 0 }, money_held: { count: 0, amount_minor: 0 }, floats: [], receivables: [] };
    const t = texts(buildReportDoc(report({ delivery: { riders: DELIVERY.riders, open: none } }), {}, ctx));
    expect(t).toContain('RIDERS');
    expect(t).not.toContain('DELIVERY OPEN');
  });
});

describe('[05 v1.0.102 DZ-5; 12 test 25 paper part] the shift paper adds up with the rider rows', () => {
  const takings = [{ payment_class: 'cash' as const, in_minor: 300_000, out_minor: 0 }];
  it('rider money is never "Advances returned": opening + net − floats out + rider cash back + short repaid = expected', () => {
    // opening 5,000; cash 3,000; float 2,000 out; settle back 2,000 − 150 short = 1,850; repaid 50 → expected 7,900
    const rider = { floats_out_minor: 200_000, cash_back_minor: 185_000, short_repaid_minor: 5_000 };
    const lines = shiftCashLines({ takings, float_minor: 500_000, petty_in_minor: 0, petty_out_minor: 0, cash_to_safe_minor: 0, expected_minor: 790_000, rider });
    expect(lines.advances_returned_minor).toBe(0);
    const without = shiftCashLines({ takings, float_minor: 500_000, petty_in_minor: 0, petty_out_minor: 0, cash_to_safe_minor: 0, expected_minor: 790_000 });
    expect(without.advances_returned_minor).toBe(-10_000); // the old residue that hid rider money
  });

  // ⚠️ 05 v1.0.103 DZ-8 (owner D-13): an older view's `rider` (no breakdown) still prints "Rider cash back"; "Rider floats
  // out" is now "Change money out" (no "float" in a printed word, R5-49)
  it('prints "Change money out", "Rider cash back", "Rider short repaid" between Cash to safe and the totals', () => {
    const s: ShiftReportDocInput = {
      staff_name: 'Sana',
      drawer_name: 'Counter 1',
      opened_at: ISSUED_AT - 8 * 3_600_000,
      closed_at: ISSUED_AT,
      float_minor: 500_000,
      cash_taken_minor: 300_000,
      cash_back_minor: 0,
      advances_returned_minor: 0,
      methods: [],
      petty_in_minor: 0,
      petty_out_minor: 0,
      cash_to_safe_minor: 0,
      expected_minor: 790_000,
      counted_minor: 790_000,
      variance_minor: 0,
      not_received_minor: 0,
      rider: { floats_out_minor: 200_000, cash_back_minor: 185_000, short_repaid_minor: 5_000 },
    };
    const t = texts(buildShiftReportDoc(s, ctx));
    expect(t.find((l) => l.startsWith('Change money out'))).toMatch(/ -2,000$/);
    expect(t.find((l) => l.startsWith('Rider cash back'))).toMatch(/ 1,850$/);
    expect(t.find((l) => l.startsWith('Rider short repaid'))).toMatch(/ 50$/);
    expect(t.findIndex((l) => l.startsWith('Change money out'))).toBeLessThan(t.findIndex((l) => l.startsWith('Expected cash')));
    const none = texts(buildShiftReportDoc({ ...s, rider: undefined }, ctx));
    expect(none.some((l) => l.startsWith('Rider') || l.startsWith('Change money'))).toBe(false);
  });
});

describe('[05 v1.0.103 DZ-8; owner D-13; QA R3-19 (1)(2)] the shift paper shows the riders\' money gross, Expected unchanged', () => {
  // the QA shift: riders handed in 1,750 = 870 for bills (already in Cash taken) + 1,000 change money back − 120 short;
  // 1,000 change money out; the 120 short approved as a loss. Expected 13,790 (DZ-5's net 880 = 1,000 − 120).
  const rider = { floats_out_minor: 100_000, cash_back_minor: 88_000, short_repaid_minor: 0, handed_in_minor: 175_000, floats_back_minor: 100_000, short_minor: 12_000, extra_minor: 0, written_off_minor: 12_000 };
  const takings = [{ payment_class: 'cash' as const, in_minor: 500_000, out_minor: 0 }];
  const s: ShiftReportDocInput = {
    staff_name: 'Usman',
    drawer_name: 'Counter 1',
    opened_at: ISSUED_AT - 8 * 3_600_000,
    closed_at: ISSUED_AT,
    float_minor: 891_000,
    cash_taken_minor: 500_000,
    cash_back_minor: 0,
    advances_returned_minor: 0,
    methods: [],
    petty_in_minor: 0,
    petty_out_minor: 0,
    cash_to_safe_minor: 0,
    expected_minor: 1_379_000,
    counted_minor: 1_379_000,
    variance_minor: 0,
    not_received_minor: 0,
    rider,
    delivery_charge_minor: 30_000,
  };
  const amt = (t: string[], label: string) => t.find((l) => l.startsWith(`${label} `))?.slice(label.length).trim();

  it('shiftCashLines is unchanged: no Advances returned for rider money', () => {
    expect(shiftCashLines({ takings, float_minor: 891_000, petty_in_minor: 0, petty_out_minor: 0, cash_to_safe_minor: 0, expected_minor: 1_379_000, rider }).advances_returned_minor).toBe(0);
  });

  it('sum lines Change money out / back, Rider short; memo lines Riders handed in, For bills, Rider short written off', () => {
    const t = texts(buildShiftReportDoc(s, ctx));
    expect(amt(t, 'Change money out')).toBe('-1,000');
    expect(amt(t, 'Change money back')).toBe('1,000');
    expect(amt(t, 'Rider short')).toBe('-120');
    expect(t.some((l) => l.startsWith('Rider extra'))).toBe(false);
    expect(t.some((l) => l.startsWith('Rider cash back'))).toBe(false);
    expect(amt(t, 'Riders handed in')).toBe('1,750');
    expect(amt(t, '  For bills, in Cash taken')).toBe('870');
    expect(amt(t, 'Rider short written off')).toBe('120');
    // the sum lines sit above Expected cash, the memo lines below Difference, before Delivery charges
    const at = (label: string) => t.findIndex((l) => l.startsWith(label));
    expect(at('Change money out')).toBeLessThan(at('Change money back'));
    expect(at('Change money back')).toBeLessThan(at('Rider short '));
    expect(at('Rider short ')).toBeLessThan(at('Expected cash'));
    expect(at('Difference')).toBeLessThan(at('Riders handed in'));
    expect(at('Riders handed in')).toBeLessThan(at('  For bills'));
    expect(at('  For bills')).toBeLessThan(at('Rider short written off'));
    expect(at('Rider short written off')).toBeLessThan(at('Delivery charges'));
    // the paper adds up: opening + net cash − out + back − short = expected
    const n = (label: string) => Number((amt(t, label) ?? '0').replace(/,/g, ''));
    expect(n('Opening cash') + n('Net cash') + n('Change money out') + n('Change money back') + n('Rider short')).toBe(n('Expected cash'));
    // and the memo: handed in = for bills + back − short
    expect(n('  For bills, in Cash taken') + n('Change money back') + n('Rider short')).toBe(n('Riders handed in'));
  });

  it('a rider extra prints in the sum; no memo line at 0', () => {
    const t = texts(buildShiftReportDoc({ ...s, rider: { ...rider, short_minor: 0, written_off_minor: 0, extra_minor: 5_000, cash_back_minor: 105_000, handed_in_minor: 192_000 } }, ctx));
    expect(amt(t, 'Rider extra')).toBe('50');
    expect(t.some((l) => l.startsWith('Rider short'))).toBe(false);
    expect(amt(t, '  For bills, in Cash taken')).toBe('870');
  });
});
