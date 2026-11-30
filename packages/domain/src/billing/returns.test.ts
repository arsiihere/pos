import { describe, expect, it } from 'vitest';
import { invoiceAfterReturn, refundsByMode, RETURN_REASONS, returnedPart, type InvoicePartLine, type ReturnInvoiceInput } from './returns.js';

// 05 v1.0.41 DB-12: the return arithmetic from a sale invoice's frozen inputs (#65z).

const tax = (base: number, rate_bp: number, k: 'cash' | 'digital' = 'cash') => ({ tax_code: 'GST', payment_class: k, rate_bp, base_minor: base, tax_minor: Math.round((base * rate_bp) / 10_000) });
const line = (id: string, units: number, unit: number, o: Partial<InvoicePartLine> = {}): InvoicePartLine => ({
  order_item_id: id,
  item_id: `I_${id}`,
  name: id,
  units,
  unit_price_minor: unit,
  base_minor: units * unit,
  discount_minor: 0,
  tax_profile_id: 'restaurant',
  fiscal_category: null,
  taxes: [],
  ...o,
});

/** T7: Rs 5,710 of food, exclusive, cash 16 %, rounding Rs 1 nearest → Rs 6,624 (tax 913.60, rounding +0.40). */
function t7(o: Partial<ReturnInvoiceInput> = {}): ReturnInvoiceInput {
  const lines = [line('PAYE', 1, 145_000), line('KARAHI', 1, 320_000), line('NAAN', 4, 26_500)].map((l) => ({ ...l, taxes: [tax(l.base_minor, 1_600)] }));
  return {
    business_date: '2026-11-29',
    prices_include_tax: false,
    payment_class: 'cash',
    rounding: { step_minor: 100, mode: 'nearest', applies_to: 'all' },
    currency_exponent: 2,
    service_charge_bp: 0,
    lines,
    service_charge: null,
    subtotal_minor: 571_000,
    discount_minor: 0,
    service_charge_minor: 0,
    taxes: [{ tax_profile_id: 'restaurant', tax_code: 'GST', label: 'Sales tax', seq: 1, compound: false, payment_class: 'cash', rate_bp: 1_600, base_minor: 571_000, tax_minor: 91_360, rate_ref: null }],
    rounding_minor: 40,
    total_minor: 662_400,
    ...o,
  };
}

describe('[05 v1.0.41 DB-12] RETURN_REASONS', () => {
  it('holds the five reasons exactly', () => {
    expect(RETURN_REASONS).toEqual(['cold', 'wrong_item', 'quality', 'late', 'other']);
  });
});

describe('[05 v1.0.41 DB-12 #65z] invoiceAfterReturn / returnedPart', () => {
  it('T7: return 1 Paye (Rs 1,450) of Rs 6,624 cash → new total Rs 4,942 → credit Rs 1,682', () => {
    const inv = t7();
    const after = invoiceAfterReturn(inv, new Map([['PAYE', 1]]));
    expect(after.total_minor).toBe(494_200);
    expect(after.subtotal_minor).toBe(426_000);
    expect(after.taxes.map((t) => t.tax_minor)).toEqual([68_160]);
    expect(after.lines.map((l) => l.order_item_id)).toEqual(['KARAHI', 'NAAN']);
    const part = returnedPart(inv, new Map(), new Map([['PAYE', 1]]));
    expect(part.total_minor).toBe(168_200);
    expect(part.subtotal_minor).toBe(145_000);
    expect(part.taxes).toEqual([{ ...inv.taxes[0], base_minor: 145_000, tax_minor: 23_200 }]);
    expect(part.rounding_minor).toBe(0);
    expect(part.lines).toEqual([{ ...inv.lines[0], units: 1, base_minor: 145_000, discount_minor: 0, taxes: [{ ...tax(145_000, 1_600), tax_minor: 23_200 }] }]);
  });

  it('no unit returned → the invoice as recorded; every unit → 0; a second return on what is left telescopes', () => {
    const inv = t7();
    expect(invoiceAfterReturn(inv, new Map()).total_minor).toBe(662_400);
    const all = new Map(inv.lines.map((l) => [l.order_item_id, l.units]));
    expect(invoiceAfterReturn(inv, all)).toMatchObject({ lines: [], total_minor: 0, taxes: [] });
    const first = returnedPart(inv, new Map(), new Map([['NAAN', 1]]));
    const second = returnedPart(inv, new Map([['NAAN', 1]]), new Map([['NAAN', 3], ['PAYE', 1]]));
    const left = invoiceAfterReturn(inv, new Map([['NAAN', 4], ['PAYE', 1]]));
    // what is left: Rs 5,445 + 16 % = 6,316.20 → Rs 6,316, so the credit is 6,624 − 6,316 = Rs 308
    expect(first.total_minor).toBe(30_800);
    expect(first.total_minor + second.total_minor + left.total_minor).toBe(662_400);
    expect(left.total_minor).toBe(371_200); // Rs 3,200 + 16 % = Rs 3,712
    expect(second.lines.map((l) => [l.order_item_id, l.units, l.base_minor])).toEqual([['PAYE', 1, 145_000], ['NAAN', 3, 79_500]]);
  });

  it('the discount share goes with the units; a card invoice keeps its card rate; a mixed one is taxed as cash (higher_rate)', () => {
    const base = t7();
    const disc = t7({ lines: base.lines.map((l) => (l.order_item_id === 'NAAN' ? { ...l, discount_minor: 10_000 } : l)), discount_minor: 10_000 });
    const part = returnedPart(disc, new Map(), new Map([['NAAN', 1]]));
    expect(part.lines[0]).toMatchObject({ units: 1, base_minor: 26_500, discount_minor: 2_500 });
    const card = t7({ payment_class: 'digital', taxes: [{ ...base.taxes[0]!, payment_class: 'digital', rate_bp: 500, tax_minor: 28_550 }], rounding_minor: 50, total_minor: 600_000 });
    // after: Rs 4,260 + 5 % = 4,473 → credit 6,000 − 4,473 = Rs 1,527
    expect(returnedPart(card, new Map(), new Map([['PAYE', 1]])).total_minor).toBe(152_700);
    expect(invoiceAfterReturn(t7({ payment_class: 'mixed' }), new Map([['PAYE', 1]])).total_minor).toBe(494_200);
  });

  it('the service charge is recomputed at the bill rate on what is left', () => {
    const inv = t7({ service_charge: { amount_minor: 57_100, tax_profile_id: null, taxes: [] }, service_charge_bp: 1_000, service_charge_minor: 57_100, rounding_minor: 40, total_minor: 719_500 });
    const part = returnedPart(inv, new Map(), new Map([['PAYE', 1]]));
    expect(part.service_charge).toEqual({ amount_minor: 14_500, tax_profile_id: null, taxes: [] });
    expect(part.total_minor).toBe(719_500 - (426_000 + 42_600 + 68_160 + 40)); // after: 5,367.60 → 5,368
  });

  it('refuses a line not on the invoice or more units than it has', () => {
    expect(() => invoiceAfterReturn(t7(), new Map([['X', 1]]))).toThrow(/not on the invoice/);
    expect(() => invoiceAfterReturn(t7(), new Map([['NAAN', 5]]))).toThrow(/of 4/);
  });
});

describe('[05 v1.0.41 DB-12 REFUND RULE] refundsByMode', () => {
  it('cash → all cash; card → card; mixed → apportioned by net per mode; nets ≤ 0 take nothing', () => {
    expect(refundsByMode(168_200, [{ mode_id: 'cash', direction: 'in', amount_minor: 662_400 }])).toEqual([{ mode_id: 'cash', amount_minor: 168_200 }]);
    expect(refundsByMode(152_700, [{ mode_id: 'card', direction: 'in', amount_minor: 600_000 }])).toEqual([{ mode_id: 'card', amount_minor: 152_700 }]);
    expect(
      refundsByMode(1_000, [
        { mode_id: 'cash', direction: 'in', amount_minor: 3_000 },
        { mode_id: 'card', direction: 'in', amount_minor: 1_000 },
        { mode_id: 'cash', direction: 'out', amount_minor: 1_000 },
      ]),
    ).toEqual([
      { mode_id: 'cash', amount_minor: 667 },
      { mode_id: 'card', amount_minor: 333 },
    ]);
    expect(refundsByMode(0, [{ mode_id: 'cash', direction: 'in', amount_minor: 1 }])).toEqual([]);
  });
});

// ⚠️ 05 v1.0.42 DB-37 (lead 2026-11-29, #574 review): a mixed return rounds like its invoice; the cash share is whole-step.

/** T7 paid card Rs 2,000 (5 %) + cash Rs 4,415 (16 %): the pro-rata invoice of Rs 6,415 — its two groups' bases. */
function t7Mixed(): ReturnInvoiceInput {
  const base = t7();
  return {
    ...base,
    payment_class: 'mixed',
    taxes: [
      { tax_profile_id: 'restaurant', tax_code: 'GST', label: 'Sales tax', seq: 1, compound: false, payment_class: 'digital', rate_bp: 500, base_minor: 190_447, tax_minor: 9_522, rate_ref: null },
      { tax_profile_id: 'restaurant', tax_code: 'GST', label: 'Sales tax', seq: 1, compound: false, payment_class: 'cash', rate_bp: 1_600, base_minor: 380_553, tax_minor: 60_888, rate_ref: null },
    ],
    rounding_minor: 641_500 - (571_000 + 9_522 + 60_888),
    total_minor: 641_500,
  };
}

const T7_MIXED_PAYMENTS = [
  { mode_id: 'card', payment_class: 'digital' as const, direction: 'in' as const, amount_minor: 200_000 },
  { mode_id: 'cash', payment_class: 'cash' as const, direction: 'in' as const, amount_minor: 441_500 },
];

describe('[05 v1.0.42 DB-37 #65av] a mixed return: the remainder rounded by the invoice\'s own rule; the cash share whole-step', () => {
  it('T7 card 2,000 + cash 4,415, return 1 Paye: remainder 4,785.5733 → Rs 4,786 (rounding in rounding_minor); credit Rs 1,629', () => {
    const after = invoiceAfterReturn(t7Mixed(), new Map([['PAYE', 1]]));
    expect(after.total_minor).toBe(478_600);
    expect(after.total_minor % 100).toBe(0);
    const credit = returnedPart(t7Mixed(), new Map(), new Map([['PAYE', 1]]));
    expect(credit.total_minor).toBe(162_900);
  });

  it('the refund split: apportioned 507.87 / 1,121.13 → cash Rs 1,121 (half up to the step), card Rs 508 takes the difference; card + cash = the credit', () => {
    const parts = refundsByMode(162_900, T7_MIXED_PAYMENTS, 100);
    expect(parts).toEqual([
      { mode_id: 'card', amount_minor: 50_800 },
      { mode_id: 'cash', amount_minor: 112_100 },
    ]);
    expect(parts.reduce((a, p) => a + p.amount_minor, 0)).toBe(162_900);
  });

  it('a cash-only refund is the credit itself; no step (NULL) leaves the split as apportioned; a tiny card share never goes below 0 (cash rounds down instead)', () => {
    expect(refundsByMode(162_900, [T7_MIXED_PAYMENTS[1]!], 100)).toEqual([{ mode_id: 'cash', amount_minor: 162_900 }]);
    expect(refundsByMode(162_900, T7_MIXED_PAYMENTS, null)).toEqual([
      { mode_id: 'card', amount_minor: 50_787 },
      { mode_id: 'cash', amount_minor: 112_113 },
    ]);
    // card 1 paisa of 10,001: its share is 0 or 1 paisa — cash 9,960 → up to 10,000 would need −40 from card; down to 9,900
    const tiny = refundsByMode(10_000, [{ mode_id: 'card', payment_class: 'digital', direction: 'in', amount_minor: 40 }, { mode_id: 'cash', payment_class: 'cash', direction: 'in', amount_minor: 9_961 }], 100);
    expect(tiny.every((p) => p.amount_minor >= 0)).toBe(true);
    expect(tiny.find((p) => p.mode_id === 'cash')!.amount_minor % 100).toBe(0);
    expect(tiny.reduce((a, p) => a + p.amount_minor, 0)).toBe(10_000);
  });
});

describe('[05 v1.0.42 DB-37 #65aw] property: any mixed split — the cash part is a step multiple and the parts sum to the credit', () => {
  it('2 000 seeded cases', () => {
    let seed = 0x5eed;
    const rnd = (n: number) => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed % n;
    };
    for (let k = 0; k < 2_000; k += 1) {
      const step = [100, 500, 1_000, 10][rnd(4)]!;
      const digitals = 1 + rnd(3);
      const payments = [
        { mode_id: 'cash', payment_class: 'cash' as const, direction: 'in' as const, amount_minor: 1 + rnd(1_000_000) },
        ...Array.from({ length: digitals }, (_, i) => ({ mode_id: `d${i}`, payment_class: 'digital' as const, direction: 'in' as const, amount_minor: 1 + rnd(1_000_000) })),
      ];
      const paid = payments.reduce((a, p) => a + p.amount_minor, 0);
      const credit = 1 + rnd(paid);
      const parts = refundsByMode(credit, payments, step);
      expect(parts.reduce((a, p) => a + p.amount_minor, 0), JSON.stringify({ credit, payments, step })).toBe(credit);
      expect(parts.every((p) => p.amount_minor > 0)).toBe(true);
      const cash = parts.find((p) => p.mode_id === 'cash')?.amount_minor ?? 0;
      expect(cash % step, JSON.stringify({ credit, payments, step, parts })).toBe(0);
    }
  });
});

// ⚠️ 05 v1.0.48 QB-18 (R2-37): QAC000003 (Family 2, mixed) printed lines summing to Rs 4,807.99 for a Rs 4,808 credit —
// the rounding line must absorb the paisa the mixed remainder's own rounding leaves.
describe('[05 v1.0.48 QB-18, R2-37] credit-note lines sum exactly to its total', () => {
  const sumOf = (p: ReturnType<typeof returnedPart>, inclusive: boolean) =>
    p.subtotal_minor - p.discount_minor + p.service_charge_minor + (inclusive ? 0 : p.taxes.reduce((a, t) => a + t.tax_minor, 0)) + p.rounding_minor;

  it('[05 v1.0.48 QB-18, R2-37] "credit note sum test": the mixed T7 return (Rs 1,629): subtotal − discount + taxes + rounding = total', () => {
    const credit = returnedPart(t7Mixed(), new Map(), new Map([['PAYE', 1]]));
    expect(credit.total_minor).toBe(162_900);
    expect(sumOf(credit, false)).toBe(credit.total_minor);
  });

  it('[05 v1.0.48 QB-18] property: every single-line return sums exactly (cash / mixed, 1 – all units)', () => {
    for (const inv of [t7(), t7Mixed()]) {
      for (const l of inv.lines) {
        for (let u = 1; u <= l.units; u += 1) {
          const credit = returnedPart(inv, new Map(), new Map([[l.order_item_id, u]]));
          expect(sumOf(credit, false), `${inv.payment_class} ${l.order_item_id} × ${u}`).toBe(credit.total_minor);
        }
      }
    }
  });
});
