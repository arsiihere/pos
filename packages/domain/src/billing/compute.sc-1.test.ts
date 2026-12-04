// ⚠️ 05 v1.0.63 SC-1 (owner ruling 2026-12-05, R9-18): the service charge is taken ONCE per bill, rounded half up to
// WHOLE currency units, and the tax is charged on that charged amount — so every printed line recomputes
// (items − discount + service charge + tax + rounding = total); split parts share the bill's one charge exactly; a
// return's credit takes its share by the same rule; the day report sums the stored charged figures.
import { describe, expect, it } from 'vitest';
import {
  computeBill,
  computeSplit,
  scAmountOf,
  spreadLineTaxes,
  type ComputeBillInput,
  type ComputePayment,
  type ComputePlan,
  type ComputeSplitResult,
  type ComputeTotals,
} from './compute.js';
import { line, pkPbProfile, PK_RULES, TODAY } from './compute.fixtures.js';
import { buildReport, type ReportInput, type ReportInvoice } from './report.js';
import { returnedPart, type ReturnInvoiceInput } from './returns.js';

const RS = 100;
const SC5 = { rate_bp: 500, removed: false, tax_profile_id: 'restaurant' } as const;

/** PK-PB billing (cash 16 %, other methods 5 %, Rs 1 nearest), 5 % service charge taxed as food */
function bill(over: Partial<ComputeBillInput> = {}): ComputeBillInput {
  return {
    business_date: TODAY,
    rules: PK_RULES,
    tax_profiles: [pkPbProfile('restaurant')],
    lines: [line('L1', 1_730 * RS, 'restaurant')],
    discount: null,
    service_charge: SC5,
    plan: { mode: 'none', split_no: 1 },
    payments: [],
    ...over,
  };
}

/** What a printed paper's lines add up to (exclusive prices): items − discount + service charge + taxes + rounding */
const printed = (t: ComputeTotals) => t.subtotal_minor - t.discount_minor + t.service_charge_minor + t.taxes.reduce((a, x) => a + x.tax_minor, 0) + t.rounding_minor;

describe('[05 v1.0.63 SC-1] scAmountOf — THE service charge rule', () => {
  it('Rs 1,730 × 5 % = 86.50 → Rs 87 (half up to whole rupees)', () => {
    expect(scAmountOf(173_000, 500, 2)).toBe(8_700);
  });
  it('86.49 → 86, 86.51 → 87; whole amounts stay', () => {
    expect(scAmountOf(172_980, 500, 2)).toBe(8_600); // 86.49
    expect(scAmountOf(173_020, 500, 2)).toBe(8_700); // 86.51
    expect(scAmountOf(242_000, 500, 2)).toBe(12_100); // Rs 121 exactly
  });
  it('a rate of 0 or a net ≤ 0 charges nothing; exponent 0 and 3 round to the currency unit', () => {
    expect(scAmountOf(173_000, 0, 2)).toBe(0);
    expect(scAmountOf(0, 500, 2)).toBe(0);
    expect(scAmountOf(-500, 500, 2)).toBe(0);
    expect(scAmountOf(1_730, 500, 0)).toBe(87);
    expect(scAmountOf(1_730_000, 500, 3)).toBe(87_000);
  });
});

describe('[05 v1.0.63 SC-1] a bill charges its rounded service charge and taxes it', () => {
  it('QA9: a Rs 1,730 bill → service charge Rs 87; cash tax 16 % of 1,817 = 290.72; the paper recomputes to Rs 2,108', () => {
    const r = computeBill(bill());
    const t = r.totals_default;
    expect(t.service_charge_minor).toBe(8_700);
    expect(t.taxes.map((x) => x.tax_minor)).toEqual([29_072]);
    expect(t.taxes[0]!.base_minor).toBe(181_700);
    expect(t.total_minor).toBe(210_800);
    expect(t.rounding_minor).toBe(28);
    expect(printed(t)).toBe(t.total_minor);
    // by card (5 %): 1,817 × 5 % = 90.85 → Rs 1,908
    expect(r.totals_default_digital.service_charge_minor).toBe(8_700);
    expect(r.totals_default_digital.total_minor).toBe(190_800);
  });

  it('the invoice at close is the bill view: the charge and its tax spread (service_charge.taxes) on Rs 87', () => {
    const r = computeBill(bill({ payments: [{ split_no: 1, payment_class: 'cash', direction: 'in', amount_minor: 210_800 }] }));
    const s = r.splits[0]!;
    const input = { split_no: 1, business_date: TODAY, rules: PK_RULES, tax_profiles: [pkPbProfile('restaurant')], lines: s.lines, service_charge: SC5, payments: [{ split_no: 1, payment_class: 'cash' as const, direction: 'in' as const, amount_minor: 210_800 }], total_targets: s.total_targets, service_charge_share: s.service_charge_share };
    const priced = computeSplit(input);
    expect(priced.totals.as_paid.service_charge_minor).toBe(8_700);
    const spread = spreadLineTaxes(input);
    expect(spread.service_charge?.amount_minor).toBe(8_700);
    expect(spread.service_charge?.taxes.map((x) => [x.base_minor, x.tax_minor])).toEqual([[8_700, 1_392]]);
  });
});

describe('[05 v1.0.63 SC-1] split parts share the bill\'s ONE service charge', () => {
  const equal2: ComputePlan = { mode: 'equal', splits: [{ split_no: 1 }, { split_no: 2 }] };
  it('QA9 T4 + T5: a Rs 121 charge split in two → 61 + 60, never 61 + 61', () => {
    const r = computeBill(bill({ lines: [line('A', 1_210 * RS, 'restaurant'), line('B', 1_210 * RS, 'restaurant')], plan: equal2 }));
    expect(r.totals_default.service_charge_minor).toBe(12_100);
    const shares = r.splits.map((s) => s.totals.cash.service_charge_minor);
    expect(shares).toEqual([6_100, 6_000]);
    expect(r.splits.map((s) => s.totals.digital.service_charge_minor)).toEqual([6_100, 6_000]);
    for (const s of r.splits) expect(printed(s.totals.cash)).toBe(s.totals.cash.total_minor);
    expect(r.splits.reduce((a, s) => a + s.totals.cash.total_minor, 0)).toBe(r.totals_default.total_minor);
  });

  it('an item split: the parts by their nets, whole rupees, Σ = the bill\'s charge', () => {
    const plan: ComputePlan = { mode: 'items', splits: [{ split_no: 1, lines: [{ order_item_id: 'A', units: 1 }] }, { split_no: 2, lines: [{ order_item_id: 'B', units: 1 }] }] };
    const r = computeBill(bill({ lines: [line('A', 1_010 * RS, 'restaurant'), line('B', 720 * RS, 'restaurant')], plan }));
    expect(r.totals_default.service_charge_minor).toBe(8_700); // 1,730 × 5 % = 86.50 → 87
    expect(r.splits.map((s) => s.totals.cash.service_charge_minor)).toEqual([5_100, 3_600]); // 50.50 / 36.00 → 51 + 36
  });

  it('split 1 closed at Rs 61: the open remainder carries the bill\'s Rs 121 less it → Rs 60', () => {
    const r = computeBill(bill({ lines: [line('B', 1_210 * RS, 'restaurant')], plan: { mode: 'none', split_no: 2 }, closed_service_charge: { net_minor: 121_000, amount_minor: 6_100 } }));
    expect(r.totals_default.service_charge_minor).toBe(6_000);
    expect(r.splits[0]!.totals.cash.service_charge_minor).toBe(6_000);
    expect(printed(r.splits[0]!.totals.cash)).toBe(r.splits[0]!.totals.cash.total_minor);
  });

  it('a split closed with its share: computeSplit at close reproduces the bill\'s share (service_charge_share)', () => {
    const lines = [line('A', 1_210 * RS, 'restaurant'), line('B', 1_210 * RS, 'restaurant')];
    const pay = (split_no: number, amount: number): ComputePayment => ({ split_no, payment_class: 'cash', direction: 'in', amount_minor: amount });
    const first = computeBill(bill({ lines, plan: equal2 }));
    const due = first.splits.map((s) => s.cash_due_minor);
    const r = computeBill(bill({ lines, plan: equal2, payments: [pay(1, due[0]!), pay(2, due[1]!)] }));
    r.splits.forEach((s) => {
      const priced = computeSplit({ split_no: s.split_no, business_date: TODAY, rules: PK_RULES, tax_profiles: [pkPbProfile('restaurant')], lines: s.lines, service_charge: SC5, payments: [pay(s.split_no, due[s.split_no - 1]!)], total_targets: s.total_targets, service_charge_share: s.service_charge_share });
      expect(priced.totals.as_paid.service_charge_minor).toBe(s.totals.as_paid.service_charge_minor);
      expect(priced.totals.as_paid.total_minor).toBe(s.totals.as_paid.total_minor);
    });
    expect(r.splits.map((s) => s.totals.as_paid.service_charge_minor)).toEqual([6_100, 6_000]);
  });

  it('a mixed bill (cash + card) charges the bill\'s Rs 87 once, apportioned over its groups', () => {
    const r = computeBill(bill({ payments: [{ split_no: 1, payment_class: 'cash', direction: 'in', amount_minor: 100_000 }] }));
    const due = r.splits[0]!.card_due_minor;
    const paid = computeBill(bill({ payments: [{ split_no: 1, payment_class: 'cash', direction: 'in', amount_minor: 100_000 }, { split_no: 1, payment_class: 'digital', direction: 'in', amount_minor: due }] }));
    const t = paid.splits[0]!.totals.as_paid;
    expect(t.service_charge_minor).toBe(8_700);
    expect(printed(t)).toBe(t.total_minor);
  });
});

// ------------------------------------------------------------------------------------------------- property

class Rng {
  private a: number;
  constructor(seed: number) {
    this.a = seed >>> 0;
  }
  next(): number {
    this.a = (this.a + 0x6d2b79f5) >>> 0;
    let t = this.a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  }
  int(lo: number, hi: number): number {
    return lo + Math.floor(this.next() * (hi - lo + 1));
  }
}

function randomBill(seed: number): ComputeBillInput {
  const g = new Rng(seed);
  const n = g.int(1, 6);
  const lines = Array.from({ length: n }, (_, i) => line(`L${i}`, g.int(1, 400_000), 'restaurant'));
  const rate_bp = [500, 750, 1_000, 1_250][g.int(0, 3)]!;
  const parts = g.int(1, 4);
  const nos = Array.from({ length: parts }, (_, i) => i + 1);
  const kind = g.int(0, 2);
  const plan: ComputePlan =
    parts === 1
      ? { mode: 'none', split_no: 1 }
      : kind === 0
        ? { mode: 'equal', splits: nos.map((split_no) => ({ split_no })) }
        : kind === 1
          ? { mode: 'items', splits: nos.map((split_no) => ({ split_no, lines: lines.filter((_, i) => i % parts === split_no - 1).map((l) => ({ order_item_id: l.order_item_id, units: 1 })) })) }
          : { mode: 'amount', splits: nos.map((split_no) => ({ split_no, share_minor: g.int(1, 50_000) })) };
  const discount = g.int(0, 2) === 0 ? { kind: 'percent' as const, value: g.int(1, 3_000), frozen: null } : null;
  return bill({ lines, plan, discount, service_charge: { ...SC5, rate_bp } });
}

describe('[05 v1.0.63 SC-1] property: random bills, splits and returns', () => {
  const RUNS = 400;
  it('every split\'s printed lines recompute to its total; the charge is whole rupees; split parts sum to the bill\'s charge', () => {
    for (let i = 0; i < RUNS; i++) {
      const seed = 0x5c1 + i * 7919;
      const input = randomBill(seed);
      let r;
      try {
        r = computeBill(input);
      } catch (e) {
        throw new Error(`bill(${seed}): ${String(e)}`, { cause: e });
      }
      if (r.blocks.some((b) => b.reason === 'shares_sum')) continue;
      for (const k of ['cash', 'digital'] as const) {
        const whole = k === 'cash' ? r.totals_default : r.totals_default_digital;
        expect(whole.service_charge_minor % RS, `bill(${seed}) ${k} whole`).toBe(0);
        expect(printed(whole), `bill(${seed}) ${k} whole paper`).toBe(whole.total_minor);
        const parts = r.splits.map((s: ComputeSplitResult) => s.totals[k]);
        for (const t of parts) {
          expect(t.service_charge_minor % RS, `bill(${seed}) ${k} part whole rupees`).toBe(0);
          expect(printed(t), `bill(${seed}) ${k} part paper`).toBe(t.total_minor);
        }
        expect(parts.reduce((a, t) => a + t.service_charge_minor, 0), `bill(${seed}) ${k} Σ parts = the bill's charge`).toBe(whole.service_charge_minor);
      }
    }
  });

  it('a return\'s credit note: its service-charge share is whole rupees and its printed lines recompute', () => {
    for (let i = 0; i < RUNS; i++) {
      const seed = 0x7e7 + i * 104_729;
      const g = new Rng(seed);
      const input = randomBill(seed);
      const one = computeBill({ ...input, plan: { mode: 'none', split_no: 1 } });
      const due = one.splits[0]!.cash_due_minor;
      const pay: ComputePayment = { split_no: 1, payment_class: 'cash', direction: 'in', amount_minor: due };
      const paid = computeBill({ ...input, plan: { mode: 'none', split_no: 1 }, payments: [pay] }).splits[0]!;
      if (paid.lines.length < 2) continue; // a whole-bill return is a reopen, not a part credit
      const sIn = { split_no: 1, business_date: TODAY, rules: PK_RULES, tax_profiles: input.tax_profiles, lines: paid.lines, service_charge: input.service_charge, payments: [pay], total_targets: paid.total_targets, service_charge_share: paid.service_charge_share };
      const t = computeSplit(sIn).totals.as_paid;
      const spread = spreadLineTaxes(sIn);
      const inv: ReturnInvoiceInput = {
        business_date: TODAY,
        prices_include_tax: false,
        payment_class: 'cash',
        rounding: { ...PK_RULES.rounding },
        currency_exponent: 2,
        service_charge_bp: input.service_charge!.rate_bp,
        lines: paid.lines.map((l, j) => ({ order_item_id: l.order_item_id, item_id: l.order_item_id, name: l.order_item_id, units: l.units, unit_price_minor: l.unit_price_minor, base_minor: l.base_minor, discount_minor: l.discount_minor, tax_profile_id: l.tax_profile_id, fiscal_category: null, taxes: spread.lines[j]!.taxes })),
        service_charge: spread.service_charge,
        subtotal_minor: t.subtotal_minor,
        discount_minor: t.discount_minor,
        service_charge_minor: t.service_charge_minor,
        taxes: t.taxes.map((x) => ({ tax_profile_id: x.tax_profile_id, tax_code: x.tax_code, label: x.label, seq: x.seq, compound: x.compound, payment_class: x.payment_class, rate_bp: x.rate_bp, base_minor: x.base_minor, tax_minor: x.tax_minor, rate_ref: x.rate_ref })),
        rounding_minor: t.rounding_minor,
        total_minor: t.total_minor,
      };
      const back = paid.lines[g.int(0, paid.lines.length - 1)]!;
      const credit = returnedPart(inv, new Map(), new Map([[back.order_item_id, 1]]));
      expect(credit.service_charge_minor % RS, `return(${seed}) whole rupees`).toBe(0);
      expect(credit.total_minor % RS, `return(${seed}) credit whole rupees`).toBe(0);
      const lines = credit.subtotal_minor - credit.discount_minor + credit.service_charge_minor + credit.taxes.reduce((a, x) => a + x.tax_minor, 0) + credit.rounding_minor;
      expect(lines, `return(${seed}) credit paper`).toBe(credit.total_minor);
    }
  });

  it('the day report\'s service charge = Σ the receipts\' service-charge lines (nothing recomputes the 5 %)', () => {
    const invoices: ReportInvoice[] = [];
    let printedSc = 0;
    for (let i = 0; i < 60; i++) {
      const r = computeBill(randomBill(0xd47 + i * 31));
      if (r.blocks.length > 0) continue;
      r.splits.forEach((s, j) => {
        const t = s.totals.cash;
        printedSc += t.service_charge_minor;
        invoices.push({
          invoice_id: `inv-${i}-${j}`,
          series: 'sale',
          bill_id: `b${i}`,
          subtotal_minor: t.subtotal_minor,
          discount_minor: t.discount_minor,
          service_charge_minor: t.service_charge_minor,
          rounding_minor: t.rounding_minor,
          total_minor: t.total_minor,
          taxes: t.taxes.map((x) => ({ tax_code: x.tax_code, label: x.label, tax_profile_id: x.tax_profile_id, payment_class: x.payment_class, rate_bp: x.rate_bp, tax_minor: x.tax_minor })),
          fiscal_state: 'not_required',
          discount: t.discount_minor > 0 ? { reason_code: 'other', requester_staff_id: 's1', approver_staff_id: null } : null,
          credit_reason_code: null,
        });
      });
    }
    const input: ReportInput = {
      kind: 'z',
      z_no: 1,
      business_date: TODAY,
      issued_at: Date.UTC(2026, 10, 19, 18),
      currency_code: 'PKR',
      invoices,
      takings: [],
      comps: [],
      comp_removals: [],
      voids: [],
      reopens: [],
      full_refunds: [],
      petty: [],
      open_advances: [],
      shifts: [],
      variance_signoffs: [],
      pending_signoffs: [],
      open_bills: [],
      open_bill_flag_minutes: 240,
      carried_over: [],
      brought_forward: [],
      carried_forward: [],
    };
    const rep = buildReport(input);
    expect(rep.sales.service_charge_minor).toBe(printedSc);
    expect(rep.sales.service_charge_minor % RS).toBe(0);
    const rounding = invoices.reduce((a, x) => a + x.rounding_minor, 0);
    expect(rep.sales.rounding_minor).toBe(rounding);
  });
});

describe('[05 v1.0.63 SC-1] a return: QAC000001-style credit note', () => {
  it('Rs 1,730 bill (Mix Sabzi Rs 450 + Rs 1,280), 5 % charge, cash 16 %: return the Sabzi → credit service charge Rs 23 (87 − 64), the credit recomputes', () => {
    const lines = [line('SABZI', 450 * RS, 'restaurant'), line('REST', 1_280 * RS, 'restaurant')];
    const pay: ComputePayment = { split_no: 1, payment_class: 'cash', direction: 'in', amount_minor: 210_800 };
    const s = computeBill(bill({ lines, payments: [pay] })).splits[0]!;
    const sIn = { split_no: 1, business_date: TODAY, rules: PK_RULES, tax_profiles: [pkPbProfile('restaurant')], lines: s.lines, service_charge: SC5, payments: [pay], total_targets: s.total_targets, service_charge_share: s.service_charge_share };
    const t = computeSplit(sIn).totals.as_paid;
    expect(t.total_minor).toBe(210_800);
    const spread = spreadLineTaxes(sIn);
    const inv: ReturnInvoiceInput = {
      business_date: TODAY,
      prices_include_tax: false,
      payment_class: 'cash',
      rounding: { ...PK_RULES.rounding },
      currency_exponent: 2,
      service_charge_bp: 500,
      lines: s.lines.map((l, j) => ({ order_item_id: l.order_item_id, item_id: l.order_item_id, name: l.order_item_id, units: l.units, unit_price_minor: l.unit_price_minor, base_minor: l.base_minor, discount_minor: l.discount_minor, tax_profile_id: l.tax_profile_id, fiscal_category: null, taxes: spread.lines[j]!.taxes })),
      service_charge: spread.service_charge,
      subtotal_minor: t.subtotal_minor,
      discount_minor: t.discount_minor,
      service_charge_minor: t.service_charge_minor,
      taxes: t.taxes.map((x) => ({ tax_profile_id: x.tax_profile_id, tax_code: x.tax_code, label: x.label, seq: x.seq, compound: x.compound, payment_class: x.payment_class, rate_bp: x.rate_bp, base_minor: x.base_minor, tax_minor: x.tax_minor, rate_ref: x.rate_ref })),
      rounding_minor: t.rounding_minor,
      total_minor: t.total_minor,
    };
    const credit = returnedPart(inv, new Map(), new Map([['SABZI', 1]]));
    // after: 1,280 + 64 (5 % = 64.00) + 16 % of 1,344 = 215.04 → 1,559.04 → Rs 1,559; credit = 2,108 − 1,559 = Rs 549
    expect(credit.service_charge_minor).toBe(2_300);
    expect(credit.total_minor).toBe(54_900);
    expect(credit.subtotal_minor - credit.discount_minor + credit.service_charge_minor + credit.taxes.reduce((a, x) => a + x.tax_minor, 0) + credit.rounding_minor).toBe(54_900);
  });
});
