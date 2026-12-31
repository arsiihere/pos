import { describe, expect, it } from 'vitest';
import { billSummary, taxInsideRows, type BillSummary, type BillSummaryInput, type SummaryTotals } from './summary.js';

// ⚠️ 05 v1.0.54 QA5-3 (R5-3, MAJOR): ONE hub-computed bill summary. QA's footers that did not add up, replayed with
// their Rs amounts: T9 done, Family 2 part payment, T4 + T5 left to pay, T14 after the return, a mixed bill.

const MODES = [
  { mode_id: 'cash', kind: 'cash', name: 'Cash', payment_class: 'cash' as const },
  { mode_id: 'card_hbl', kind: 'card', name: 'Card · HBL', payment_class: 'digital' as const },
  { mode_id: 'ep', kind: 'static_qr', name: 'Easypaisa', payment_class: 'digital' as const },
];
const R = 100;
const tot = (subtotal: number, rate_bp: number, cls: 'cash' | 'digital', total: number, o: Partial<SummaryTotals> = {}): SummaryTotals => {
  const tax = Math.round((subtotal * rate_bp) / 10_000);
  return { subtotal_minor: subtotal, discount_minor: 0, service_charge_minor: 0, taxes: [{ payment_class: cls, rate_bp, tax_minor: tax }], rounding_minor: total - subtotal - tax, total_minor: total, ...o };
};
const input = (o: Partial<BillSummaryInput>): BillSummaryInput => ({ closed: [], open: [], returns: [], modes: MODES, currency_exponent: 2, ...o });
const adds = (s: BillSummary) => expect(s.rows.reduce((a, r) => a + r.minor, 0)).toBe(s.total_minor);
const whole = (s: BillSummary) => {
  for (const r of s.rows) expect(r.minor % R, r.kind).toBe(0);
  expect(s.total_minor % R).toBe(0);
};

describe('[05 v1.0.54 QA5-3 R5-3] billSummary — the footer is the sum of its lines in every case', () => {
  it('T9 done (split by person: Sana Card · HBL Rs 369 + Ali cash Rs 408): Total Rs 777 = items + card 5 % + cash 16 %; "Total", never "Total in cash Rs 408"', () => {
    const s = billSummary(
      input({
        closed: [
          { totals: tot(35_100, 500, 'digital', 36_900), payments: [{ mode_id: 'card_hbl', direction: 'in', amount_minor: 36_900 }] },
          { totals: tot(35_200, 1_600, 'cash', 40_800), payments: [{ mode_id: 'cash', direction: 'in', amount_minor: 40_800 }] },
        ],
      }),
      null,
    );
    expect(s.total_minor).toBe(77_700);
    expect(s.total_key).toBe('total');
    expect(s.rows.filter((r) => r.kind === 'tax').map((r) => r.kind === 'tax' && [r.key, r.rate_bp, r.method_names])).toEqual([
      ['card', 500, ['Card · HBL']],
      ['cash', 1_600, ['Cash']],
    ]);
    expect(s.left_minor).toBe(0);
    adds(s);
    whole(s);
  });

  it('Family 2 part payment (cash Rs 5,000 paid, the rest by Card · HBL): cash tax for the cash part, card tax for the rest, Total = 5,000 + the card due; never "Total in cash Rs 5,000"', () => {
    const cashT = tot(1_100_000, 1_600, 'cash', 1_276_000);
    const cardT = tot(1_100_000, 500, 'digital', 1_155_000);
    const s = billSummary(
      input({ open: [{ totals: { cash: cashT, digital: cardT }, payments: [{ mode_id: 'cash', direction: 'in', amount_minor: 500_000 }], dues_by_mode: [{ mode_id: 'cash', due_minor: 776_000 }, { mode_id: 'card_hbl', due_minor: 702_400 }] }] }),
      'card_hbl',
    );
    expect(s.total_minor).toBe(500_000 + 702_400);
    expect(s.paid_minor).toBe(500_000);
    expect(s.left_minor).toBe(702_400);
    expect(s.left_key).toBe('card');
    expect(s.total_key).toBe('total');
    expect(s.rows.filter((r) => r.kind === 'tax').map((r) => r.kind === 'tax' && [r.key, r.rate_bp, r.minor])).toEqual([
      ['cash', 1_600, 69_000],
      ['card', 500, 33_400],
    ]);
    adds(s);
    whole(s);
  });

  it('T4 + T5 left to pay (Card · HBL Rs 1,462 paid, the rest in cash): the cash tax line is there; Left = the cash due (never "Left: card")', () => {
    const cashT = tot(250_000, 1_600, 'cash', 290_000);
    const cardT = tot(250_000, 500, 'digital', 262_500);
    const s = billSummary(
      input({ open: [{ totals: { cash: cashT, digital: cardT }, payments: [{ mode_id: 'card_hbl', direction: 'in', amount_minor: 146_200 }], dues_by_mode: [{ mode_id: 'cash', due_minor: 128_500 }, { mode_id: 'card_hbl', due_minor: 116_300 }] }] }),
      'cash',
    );
    expect(s.rows.some((r) => r.kind === 'tax' && r.key === 'cash')).toBe(true);
    expect(s.rows.some((r) => r.kind === 'tax' && r.key === 'card')).toBe(true);
    expect(s.left_key).toBe('cash');
    expect(s.left_minor).toBe(128_500);
    expect(s.total_minor).toBe(146_200 + 128_500);
    adds(s);
  });

  it('T14 after the return (Rs 4,909 paid, credit note QAC000001 Rs 548): the lines still add to 4,909; the credit its own row; after the return Rs 4,361', () => {
    const s = billSummary(
      input({ closed: [{ totals: tot(423_190, 1_600, 'cash', 490_900), payments: [{ mode_id: 'cash', direction: 'in', amount_minor: 490_900 }] }], returns: [{ credit_invoice_ref: 'QAC000001', credit_minor: 54_800 }] }),
      null,
    );
    expect(s.total_minor).toBe(490_900);
    adds(s);
    expect(s.credits).toEqual([{ ref: 'QAC000001', minor: -54_800 }]);
    expect(s.after_return_minor).toBe(436_100);
    expect(s.total_key).toBe('cash');
  });

  it('a mixed bill (cash + Easypaisa on one invoice): "Total", each method its own tax row; whole rupees', () => {
    const t: SummaryTotals = { subtotal_minor: 300_000, discount_minor: 0, service_charge_minor: 15_000, taxes: [{ payment_class: 'cash', rate_bp: 1_600, tax_minor: 25_217, mode_ids: ['cash'] }, { payment_class: 'digital', rate_bp: 500, tax_minor: 7_869, mode_ids: ['ep'] }], rounding_minor: 14, total_minor: 348_100 };
    const s = billSummary(input({ closed: [{ totals: t, payments: [{ mode_id: 'cash', direction: 'in', amount_minor: 180_000 }, { mode_id: 'ep', direction: 'in', amount_minor: 168_100 }] }] }), null);
    expect(s.total_key).toBe('total');
    expect(s.rows.filter((r) => r.kind === 'tax').map((r) => r.kind === 'tax' && r.key)).toEqual(['cash', 'qr']);
    adds(s);
    whole(s);
  });

  it('⚠️ 05 v1.0.57 P3 (R6-25): an untouched open bill with no method — the cash summary WITH its tax line\'s amount (never "16% · 5%" alone)', () => {
    const s = billSummary(input({ open: [{ totals: { cash: tot(100_000, 1_600, 'cash', 116_000), digital: tot(100_000, 500, 'digital', 105_000) }, payments: [], dues_by_mode: [{ mode_id: 'cash', due_minor: 116_000 }] }] }), null);
    expect(s.tax_pending).toBe(false);
    expect(s.rows.find((r) => r.kind === 'tax')).toMatchObject({ key: 'cash', rate_bp: 1_600, minor: 16_000 });
    expect(s.total_minor).toBe(116_000);
    expect(s.total_key).toBe('cash');
    adds(s);
  });
});

describe('[05 v1.0.57 P3 R6-4 / R6-5 / R6-26] a part-paid open bill with no method picked', () => {
  it('QA Token 9: Rs 500 cash taken, no method picked → the rest at cash: Total = 500 + the cash due, "Left" in cash; no invented rounding (never "Rounding −Rs 388, Total Rs 500")', () => {
    const cashT = tot(80_000, 1_600, 'cash', 92_800);
    const cardT = tot(80_000, 500, 'digital', 84_000);
    const s = billSummary(
      input({ open: [{ totals: { cash: cashT, digital: cardT }, payments: [{ mode_id: 'cash', direction: 'in', amount_minor: 50_000 }], dues_by_mode: [{ mode_id: 'cash', due_minor: 42_800 }, { mode_id: 'card_hbl', due_minor: 38_700 }] }] }),
      null,
    );
    expect(s.total_minor).toBe(92_800);
    expect(s.paid_minor).toBe(50_000);
    expect(s.left_minor).toBe(42_800);
    expect(s.left_key).toBe('cash');
    expect(s.tax_pending).toBe(false);
    const rounding = s.rows.find((r) => r.kind === 'rounding');
    expect(Math.abs(rounding?.minor ?? 0)).toBeLessThanOrEqual(R);
    adds(s);
    whole(s);
  });
});

describe('[05 v1.0.62 QA9-2 (R9-2)] a reopened bill already paid reads as the invoice its close stores — no fake rounding', () => {
  it('Token 7 (Card · HBL Rs 1,301, two Naan returned, Rs 88 given back in cash, reopened): tax Rs 58 (57.75 as paid), no "Rounding −Rs 4"', () => {
    // the split's lines after the returns: items 1,100 + service 55; at cash 16 % / card 5 %; as paid (card) 57.75 → 1,213
    const cash: SummaryTotals = { subtotal_minor: 110_000, discount_minor: 0, service_charge_minor: 5_500, taxes: [{ payment_class: 'cash', rate_bp: 1_600, tax_minor: 18_480 }], rounding_minor: 20, total_minor: 134_000 };
    const digital: SummaryTotals = { subtotal_minor: 110_000, discount_minor: 0, service_charge_minor: 5_500, taxes: [{ payment_class: 'digital', rate_bp: 500, tax_minor: 5_775 }], rounding_minor: 25, total_minor: 121_300 };
    const s = billSummary(
      input({
        open: [
          {
            totals: { cash, digital, as_paid: digital },
            payments: [
              { mode_id: 'card_hbl', direction: 'in', amount_minor: 130_100 },
              { mode_id: 'cash', direction: 'out', amount_minor: 4_400 },
              { mode_id: 'cash', direction: 'out', amount_minor: 4_400 },
            ],
            dues_by_mode: [
              { mode_id: 'cash', due_minor: 0 },
              { mode_id: 'card_hbl', due_minor: 0 },
            ],
          },
        ],
      }),
      null,
    );
    expect(s.rows.map((r) => [r.kind, r.minor])).toEqual([
      ['items', 110_000],
      ['service', 5_500],
      ['tax', 5_800],
    ]);
    expect(s.total_minor).toBe(121_300);
    adds(s);
    whole(s);
  });
});

// Karahi Rs 1,450 + Fish Rs 1,810, discount Rs 260, service 10 %, tax 16 % inside the prices, to the next Rs 10
describe('[05 v1.0.113 TI-1] taxInsideRows: tax inside the prices', () => {
  const inside = (service: number, scTax: number, total: number, rounding: number): SummaryTotals => ({ subtotal_minor: 326_000, discount_minor: 26_000, service_charge_minor: service, taxes: [{ payment_class: 'cash', rate_bp: 1_600, tax_minor: 41_379 + scTax }], rounding_minor: rounding, total_minor: total });
  const of = (t: SummaryTotals) => {
    const s = billSummary(input({ open: [{ totals: { cash: t, digital: t }, payments: [], dues_by_mode: [{ mode_id: 'cash', due_minor: t.total_minor }] }] }), null);
    return { s, r: taxInsideRows(s, [{ state: 'open', totals: { cash: t, digital: t, as_paid: t } }], 'cash', 2) };
  };
  it('the service charge carries its own tax, the rounding is the true one, the tax is told apart; the rows add up', () => {
    const { s, r } = of(inside(30_000, 4_800, 335_000, 200));
    expect(r.adds.map((x) => [x.kind, x.minor])).toEqual([['items', 326_000], ['discount', -26_000], ['service', 34_800], ['rounding', 200]]);
    expect(r.inside.map((x) => [x.kind, x.minor])).toEqual([['tax', 46_200]]);
    expect(r.adds.reduce((n, x) => n + x.minor, 0)).toBe(s.total_minor);
  });
  it('no service charge and nothing to round: no rounding row at all', () => {
    expect(of(inside(0, 0, 300_000, 0)).r.adds.map((x) => [x.kind, x.minor])).toEqual([['items', 326_000], ['discount', -26_000]]);
  });
});
