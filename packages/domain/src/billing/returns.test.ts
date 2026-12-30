import { describe, expect, it } from 'vitest';
import { computeSplit, moneyStep, spreadLineTaxes, type ComputeTaxProfile } from './compute.js';
import { DELIVERY_RETURN_REASONS, invoiceAfterReturn, RETURN_REASONS, returnedPart, type InvoicePartLine, type ReturnInvoiceInput } from './returns.js';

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
  // ⚠️ 12 v1.5 (05 row BL-3): + the two delivery reasons (a delivery's paid cancel, 12 D-6), set only by that cancel
  it('holds the five desk reasons and the two delivery reasons exactly', () => {
    expect(RETURN_REASONS).toEqual(['cold', 'wrong_item', 'quality', 'late', 'other', 'delivery_came_back', 'delivery_cancelled']);
    expect(DELIVERY_RETURN_REASONS).toEqual(['delivery_came_back', 'delivery_cancelled']);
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
    // ⚠️ 05 v1.0.54 R5-2: the credit is its own amount to the nearest rupee — 1 Naan Rs 265 + 16 % = 307.40 → Rs 307
    // (was 6,624 − 6,316 = Rs 308); the credits never add up to more than the invoice
    expect(first.total_minor).toBe(30_700);
    expect(first.total_minor + second.total_minor + left.total_minor).toBeLessThanOrEqual(662_400);
    expect(left.total_minor).toBe(371_200); // Rs 3,200 + 16 % = Rs 3,712
    expect(second.lines.map((l) => [l.order_item_id, l.units, l.base_minor])).toEqual([['PAYE', 1, 145_000], ['NAAN', 3, 79_500]]);
  });

  it('the discount share goes with the units; a card invoice keeps its card rate; a mixed one is taxed as cash (higher_rate)', () => {
    const base = t7();
    const disc = t7({ lines: base.lines.map((l) => (l.order_item_id === 'NAAN' ? { ...l, discount_minor: 10_000 } : l)), discount_minor: 10_000 });
    const part = returnedPart(disc, new Map(), new Map([['NAAN', 1]]));
    expect(part.lines[0]).toMatchObject({ units: 1, base_minor: 26_500, discount_minor: 2_500 });
    const card = t7({ payment_class: 'digital', taxes: [{ ...base.taxes[0]!, payment_class: 'digital', rate_bp: 500, tax_minor: 28_550 }], rounding_minor: 50, total_minor: 600_000 });
    // ⚠️ 05 v1.0.54 R5-2: Paye Rs 1,450 + 5 % = 1,522.50 → Rs 1,523 nearest (was 6,000 − 4,473 = Rs 1,527)
    expect(returnedPart(card, new Map(), new Map([['PAYE', 1]])).total_minor).toBe(152_300);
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

// ⚠️ 05 v1.0.50 S8: the per-mode refund apportion (refundsByMode, DB-12 REFUND RULE / DB-37 cash share) is removed — the
// money always goes back as cash; the credit recompute stays
describe('[05 v1.0.42 DB-37 #65av] a mixed return: the remainder rounded by the invoice\'s own rule', () => {
  it('T7 card 2,000 + cash 4,415, return 1 Paye: remainder 4,785.5733 → Rs 4,786 (rounding in rounding_minor); credit Rs 1,629', () => {
    const after = invoiceAfterReturn(t7Mixed(), new Map([['PAYE', 1]]));
    expect(after.total_minor).toBe(478_600);
    expect(after.total_minor % 100).toBe(0);
    const credit = returnedPart(t7Mixed(), new Map(), new Map([['PAYE', 1]]));
    expect(credit.total_minor).toBe(162_900);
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

// ⚠️ 05 v1.0.54 R5-2 (QA5 BLOCKER): a credit note rounds its OWN amount to the nearest step, the same as sales — never
// the difference of two rounded totals (QAC000001 printed 548.10 + 0.90 = Rs 549); never more than the paid share.
describe('[05 v1.0.54 R5-2] credit notes round to the nearest rupee', () => {
  /** T14: Mix Sabzi 450 + Garlic Naan 120 + Raita 125, service charge 5 % (taxed; ⚠️ v1.0.63 SC-1 whole rupees 35), 16 % cash → 846.80 → Rs 847. */
  function t14(): ReturnInvoiceInput {
    const lines = [line('MIXSABZI', 1, 45_000), line('GARLICNAAN', 1, 12_000), line('RAITA', 1, 12_500)].map((l) => ({ ...l, taxes: [tax(l.base_minor, 1_600)] }));
    return {
      ...t7(),
      lines,
      service_charge_bp: 500,
      service_charge: { amount_minor: 3_500, tax_profile_id: 'restaurant', taxes: [tax(3_500, 1_600)] },
      subtotal_minor: 69_500,
      service_charge_minor: 3_500,
      taxes: [{ tax_profile_id: 'restaurant', tax_code: 'GST', label: 'Sales tax', seq: 1, compound: false, payment_class: 'cash', rate_bp: 1_600, base_minor: 73_000, tax_minor: 11_680, rate_ref: null }],
      rounding_minor: 20,
      total_minor: 84_700,
    };
  }
  const sumOf = (p: ReturnType<typeof returnedPart>) => p.subtotal_minor - p.discount_minor + p.service_charge_minor + p.taxes.reduce((a, t) => a + t.tax_minor, 0);

  // ⚠️ 05 v1.0.63 SC-4 (owner ruling 2026-12-05): the charge is whole rupees (bill 34.75 → 35, after 12.25 → 12), so the
  // credit's charge is 35 − 12 = 23 (was 22.50) and QAC000001 moves Rs 548 → Rs 549 (accepted, ≤ Re 1)
  it('QAC000001: Mix Sabzi 450 + service charge 23 + tax 75.68 = 548.68 → Rs 549 (rounding +0.32, nearest)', () => {
    const credit = returnedPart(t14(), new Map(), new Map([['MIXSABZI', 1]]));
    expect(credit.service_charge_minor).toBe(2_300);
    expect(sumOf(credit)).toBe(54_868);
    expect(credit.total_minor).toBe(54_900);
    expect(credit.rounding_minor).toBe(32);
  });

  it('Garlic Naan on the same bill: 146.16 → Rs 146', () => {
    expect(returnedPart(t14(), new Map(), new Map([['GARLICNAAN', 1]])).total_minor).toBe(14_600);
  });

  it('never more than the paid share: returning everything after Mix Sabzi gives back at most what is left of Rs 847', () => {
    const first = returnedPart(t14(), new Map(), new Map([['MIXSABZI', 1]]));
    const rest = returnedPart(t14(), new Map([['MIXSABZI', 1]]), new Map([['GARLICNAAN', 1], ['RAITA', 1]]));
    expect(first.total_minor + rest.total_minor).toBeLessThanOrEqual(84_700);
    expect(rest.total_minor % 100).toBe(0);
  });
});

describe('[05 v1.0.61 QA8-2 R8-2 BLOCKER] a card bill\'s credit rounds by the one money step (moneyStep), every class', () => {
  /** Token 7 on Card · HBL: 10 naan at Rs 42, card 5 %, rounding Rs 1 nearest on CASH only → Rs 441 */
  function card(): ReturnInvoiceInput {
    const naan = { ...line('NAAN', 10, 4_200), taxes: [tax(42_000, 500, 'digital')] };
    return {
      ...t7(),
      payment_class: 'digital',
      rounding: { step_minor: 100, mode: 'nearest', applies_to: 'cash' },
      lines: [naan],
      subtotal_minor: 42_000,
      taxes: [{ tax_profile_id: 'restaurant', tax_code: 'GST', label: 'Sales tax', seq: 1, compound: false, payment_class: 'digital', rate_bp: 500, base_minor: 42_000, tax_minor: 2_100, rate_ref: null }],
      rounding_minor: 0,
      total_minor: 44_100,
    };
  }

  it('1 naan: Rs 44.10 → Rs 44, with its rounding line −0.10 (as a cash credit note)', () => {
    const credit = returnedPart(card(), new Map(), new Map([['NAAN', 1]]));
    expect(credit.total_minor).toBe(4_400);
    expect(credit.rounding_minor).toBe(-10);
  });

  it('moneyStep: the bill\'s frozen step for every class; null → the minor unit', () => {
    expect(moneyStep({ step_minor: 100 })).toBe(100);
    expect(moneyStep({ step_minor: null })).toBe(1);
  });
});


// ⚠️ 05 v1.0.107 RT-1 (02q P4-31): prices with the tax inside AND a service charge. The charge's own tax is never inside
// (§3.5 (4)), so it stands on top of the sale, and must come back with the dish.
describe('[05 v1.0.107 RT-1] a return with the tax inside the prices and a service charge', () => {
  const PROFILE: ComputeTaxProfile = {
    tax_profile_id: 'restaurant',
    taxes: [{ seq: 1, tax_code: 'GST', label: 'Sales tax', compound: false, rates: ([['cash', 1_600], ['digital', 500]] as const).map(([payment_class, rate_bp]) => ({ payment_class, integration_status: 'integrated' as const, effective_from: '2026-01-01', rate_bp, ref: null })) }],
  };
  type Dish = { id: string; units: number; base: number; discount: number };
  /** the sale invoice as the close writes it, by the same two functions */
  function sale(dishes: readonly Dish[], o: { k?: 'cash' | 'digital'; sc_bp?: number; step?: number; inclusive?: boolean } = {}): ReturnInvoiceInput {
    const k = o.k ?? 'cash';
    const inclusive = o.inclusive ?? true;
    const rounding = { step_minor: o.step ?? 1_000, mode: 'nearest' as const, applies_to: 'all' as const };
    const lines = dishes.map((d) => ({ order_item_id: d.id, line_kind: 'item' as const, units: d.units, unit_price_minor: d.base / d.units, base_minor: d.base, discount_minor: d.discount, tax_profile_id: 'restaurant' }));
    const input = {
      split_no: 1,
      business_date: '2026-12-29',
      rules: { tax_enabled: true, prices_include_tax: inclusive, rounding, mixed_class_rule: 'higher_rate' as const, integration_status: 'integrated' as const, currency_exponent: 2 },
      tax_profiles: [PROFILE],
      lines,
      service_charge: o.sc_bp === 0 ? null : { rate_bp: o.sc_bp ?? 1_000, removed: false, tax_profile_id: 'restaurant' },
      payments: [{ split_no: 1, payment_class: k, direction: 'in' as const, amount_minor: 1 }],
    };
    const t = computeSplit(input).totals[k];
    const spread = spreadLineTaxes(input);
    return {
      business_date: input.business_date,
      prices_include_tax: inclusive,
      payment_class: k,
      rounding,
      currency_exponent: 2,
      service_charge_bp: input.service_charge?.rate_bp ?? 0,
      lines: lines.map((l, i) => ({ order_item_id: l.order_item_id, item_id: l.order_item_id, name: l.order_item_id, units: l.units, unit_price_minor: l.unit_price_minor, base_minor: l.base_minor, discount_minor: l.discount_minor, tax_profile_id: l.tax_profile_id, fiscal_category: null, taxes: spread.lines[i]!.taxes })),
      service_charge: spread.service_charge,
      subtotal_minor: t.subtotal_minor,
      discount_minor: t.discount_minor,
      service_charge_minor: t.service_charge_minor,
      taxes: t.taxes.map((x) => ({ tax_profile_id: x.tax_profile_id, tax_code: x.tax_code, label: x.label, seq: x.seq, compound: x.compound, payment_class: x.payment_class, rate_bp: x.rate_bp, base_minor: x.base_minor, tax_minor: x.tax_minor, rate_ref: x.rate_ref })),
      rounding_minor: t.rounding_minor,
      total_minor: t.total_minor,
    };
  }
  /** what the credit note's lines make: the tax of the dishes is inside them, the charge's is not */
  const paper = (p: ReturnType<typeof returnedPart>) => p.subtotal_minor - p.discount_minor + p.service_charge_minor + (p.service_charge?.taxes ?? []).reduce((a, t) => a + t.tax_minor, 0) + p.rounding_minor;
  /** QA's bill: Karahi 1,450, Fish 1,810, Rs 260 off, service 10 %, to Rs 10 */
  const QA: Dish[] = [{ id: 'KARAHI', units: 1, base: 145_000, discount: 11_564 }, { id: 'FISH', units: 1, base: 181_000, discount: 14_436 }];

  it("QA's bill of Rs 3,300: the Karahi gives 1,470, then the Fish 1,830: nothing stays with the shop", () => {
    const inv = sale(QA);
    expect(inv.total_minor).toBe(330_000);
    const first = returnedPart(inv, new Map(), new Map([['KARAHI', 1]]));
    const second = returnedPart(inv, new Map([['KARAHI', 1]]), new Map([['FISH', 1]]));
    expect([first.total_minor, second.total_minor]).toEqual([147_000, 183_000]);
    expect([paper(first), paper(second)]).toEqual([147_000, 183_000]);
    expect(Math.abs(first.rounding_minor)).toBeLessThanOrEqual(500);
  });

  it('all of it in one return is the whole bill, by cash and by card', () => {
    for (const k of ['cash', 'digital'] as const) {
      const inv = sale(QA, { k, step: 100 });
      expect(returnedPart(inv, new Map(), new Map([['KARAHI', 1], ['FISH', 1]])).total_minor, k).toBe(inv.total_minor);
    }
  });

  it('a mixed bill: each rate group gives its own part of the charge\'s tax back', () => {
    const cash = sale(QA, { step: 100 });
    const card = sale(QA, { step: 100, k: 'digital' });
    const half = (n: number) => Math.round(n / 2);
    const both = <T extends { base_minor: number; tax_minor: number }>(a: readonly T[], b: readonly T[]) => [...a, ...b].map((t) => ({ ...t, base_minor: half(t.base_minor), tax_minor: half(t.tax_minor) }));
    const inv: ReturnInvoiceInput = { ...cash, payment_class: 'mixed', taxes: both(card.taxes, cash.taxes), service_charge: { ...cash.service_charge!, taxes: both(card.service_charge!.taxes, cash.service_charge!.taxes) }, total_minor: Math.round((cash.total_minor + card.total_minor) / 200) * 100 };
    const credit = returnedPart(inv, new Map(), new Map([['KARAHI', 1]]));
    expect(credit.service_charge!.taxes).toHaveLength(2);
    expect(paper(credit)).toBe(credit.total_minor);
    expect(Math.abs(credit.rounding_minor)).toBeLessThanOrEqual(50);
  });

  it('without a service charge, and with the tax added to the prices, a credit is what it was', () => {
    expect(returnedPart(sale(QA, { sc_bp: 0, step: 100 }), new Map(), new Map([['KARAHI', 1]])).total_minor).toBe(133_400); // 1,334.36
    const added = returnedPart(sale(QA, { inclusive: false, step: 100 }), new Map(), new Map([['KARAHI', 1]]));
    expect(added.total_minor).toBe(Math.round((added.subtotal_minor - added.discount_minor + added.service_charge_minor + added.taxes.reduce((a, t) => a + t.tax_minor, 0)) / 100) * 100);
  });

  it('any bill given back dish by dish: every note adds up, and together they are the bill within half a step a note', () => {
    let seed = 41;
    const next = (n: number) => (seed = (seed * 48_271) % 2_147_483_647) % n;
    for (let i = 0; i < 300; i += 1) {
      const dishes = Array.from({ length: 2 + next(4) }, (_, j) => {
        const units = 1 + next(4);
        const base = units * (5_000 + next(300) * 1_000);
        return { id: `D${j}`, units, base, discount: next(3) === 0 ? next(base / 4) : 0 };
      });
      const inv = sale(dishes, { k: next(2) === 0 ? 'cash' : 'digital', sc_bp: 500 + next(3) * 250, step: 100 });
      const prior = new Map<string, number>();
      let back = 0;
      for (const d of dishes) {
        const credit = returnedPart(inv, prior, new Map([[d.id, d.units]]));
        expect(paper(credit), `bill ${i} ${d.id}`).toBe(credit.total_minor);
        back += credit.total_minor;
        prior.set(d.id, d.units);
      }
      expect(Math.abs(inv.total_minor - back), `bill ${i}`).toBeLessThanOrEqual(50 * (dishes.length + 1));
    }
  });
});
