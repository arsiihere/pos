import { describe, expect, it } from 'vitest';
import type { Doc } from '../print.js';
import { buildReportDoc, type ReportDocInput } from './docs.js';

// 05 v1.0.119 CD-1 (QA R-85): the day report names a card difference of the close; a day without one prints to the letter as before.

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

type Card = NonNullable<ReportDocInput['card_methods']>[number];
const card = (name: string, pos: number, typed: number | null): Card => ({ mode_id: name, name, pos_total_minor: pos, typed_total_minor: typed, difference_minor: typed === null ? null : typed - pos, flagged: typed !== null && typed !== pos });
const lines = (over: Partial<ReportDocInput>): string[] => texts(buildReportDoc(report(over), {}, ctx)).map((x) => x.trim().replace(/ +/g, ' '));
const slip = (over: Partial<ReportDocInput>): string[] => {
  const all = lines(over);
  const at = all.indexOf('CARD SLIP');
  return at < 0 ? [] : all.slice(at, all.indexOf('TAKINGS BY TAKER')).filter((x) => x !== '');
};

describe('[05 v1.0.119 CD-1] the day report names a card difference of the close', () => {
  it('short: slip total, our total, Short with the difference', () => {
    expect(slip({ card_methods: [card('Card', 1_655_000, 1_650_000)] })).toEqual(['CARD SLIP', 'Slip total 16,500', 'Our total 16,550', 'Short 50']);
  });
  it('extra', () => {
    expect(slip({ card_methods: [card('Card', 80_000, 237_500)] })).toEqual(['CARD SLIP', 'Slip total 2,375', 'Our total 800', 'Extra 1,575']);
  });
  it('two methods that differ: each with its name; one that matches and one not typed have no line', () => {
    const card_methods = [card('Card \u00b7 HBL', 100_000, 90_000), card('Card \u00b7 UBL', 5_000, 5_000), card('Card \u00b7 MCB', 7_000, null), card('Card \u00b7 Meezan', 0, 2_000)];
    expect(slip({ card_methods })).toEqual(['CARD SLIP', 'Card - HBL', 'Slip total 900', 'Our total 1,000', 'Short 100', 'Card - Meezan', 'Slip total 20', 'Our total 0', 'Extra 20']);
  });
  it('a typed refunds line (R3-28a) is in the slip total: our total and the difference, never the typed sales', () => {
    // typed sales 5,000 and refunds 800, ours 4,250 net: the slip says 4,200
    expect(slip({ card_methods: [{ ...card('Card', 425_000, 500_000), difference_minor: -5_000 }] })).toEqual(['CARD SLIP', 'Slip total 4,200', 'Our total 4,250', 'Short 50']);
  });
  it('no difference, nothing typed, an older report: to the letter as before, on 80 mm and 58 mm', () => {
    for (const width_cols of [48, 32] as const) {
      const before = buildReportDoc(report(), {}, { ...ctx, width_cols });
      for (const card_methods of [[], [card('Card', 80_000, 80_000)], [card('Card', 80_000, null)]]) expect(buildReportDoc(report({ card_methods }), {}, { ...ctx, width_cols })).toEqual(before);
    }
  });
  it('nothing else on the paper changes: the lines are added to no sum', () => {
    const without = lines({});
    const all = lines({ card_methods: [card('Card', 1_655_000, 1_650_000)] });
    expect(all.filter((x) => !['CARD SLIP', 'Slip total 16,500', 'Our total 16,550', 'Short 50'].includes(x)).filter((x) => !/^-+$/.test(x))).toEqual(without.filter((x) => !/^-+$/.test(x)));
  });
  it('Today so far (the day not closed): no line, it is the difference of the close', () => {
    expect(slip({ kind: 'x', z_no: null, card_methods: [card('Card', 1_655_000, 1_650_000)] })).toEqual([]);
  });
});
