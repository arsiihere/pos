// ⚠️ 05 v1.0.41 DB-2 (TAX RULE, owner): the rate per payment mode, `single(s, r)`, pro rata mixed payments, the dues
// per mode. Named cases (Rs 5,710 on PK-PB: cash 16 %, card 5 %) and seeded properties: Σ payments − change = the
// invoice total; one group = today's invoice; dues paid exactly close the split; no negative tax or base; the
// apportioned bases sum exactly; modes whose rate equals the class row give the class-row numbers byte for byte.
import { describe, expect, it } from 'vitest';
import {
  computeBill,
  computeSplit,
  spreadLineTaxes,
  type ComputeBillInput,
  type ComputeMode,
  type ComputePayment,
  type ComputeRules,
  type ComputeSplitResult,
  type ComputeTaxProfile,
} from './compute.js';
import { cashStepRules, line, noneRules, PK_PB_RULES, PK_REGRESSION, pkPbProfile, rates, TODAY } from './compute.fixtures.js';

const mode = (mode_id: string, kind: string, payment_class: 'cash' | 'digital', tax_rate_bp: number | null, is_active = true): ComputeMode => ({
  mode_id,
  kind,
  payment_class,
  tax_rate_bp,
  is_active,
});
/** The pilot modes (owner): Cash 16 %, Card 5 %, Easypaisa 5 %; plus a wallet at 4 % and a mode with no rate. */
const MODES: ComputeMode[] = [
  mode('cash', 'cash', 'cash', 1600),
  mode('card', 'card', 'digital', 500),
  mode('easypaisa', 'static_qr', 'digital', 500),
  mode('jazzcash', 'static_qr', 'digital', 400),
  mode('bank', 'static_qr', 'digital', null),
];

function bill(over: Partial<ComputeBillInput> = {}): ComputeBillInput {
  return {
    business_date: TODAY,
    rules: PK_PB_RULES,
    tax_profiles: [pkPbProfile()],
    lines: [line('L1', PK_REGRESSION.net_minor, 'restaurant')],
    discount: null,
    service_charge: null,
    plan: { mode: 'none', split_no: 1 },
    payments: [],
    modes: MODES,
    ...over,
  };
}
const pay = (mode_id: string, amount_minor: number, direction: 'in' | 'out' = 'in', split_no = 1): ComputePayment => ({
  split_no,
  mode_id,
  payment_class: MODES.find((m) => m.mode_id === mode_id)?.payment_class ?? (mode_id === 'cash' ? 'cash' : 'digital'),
  direction,
  amount_minor,
});
function only(b: ComputeBillInput): ComputeSplitResult {
  const r = computeBill(b);
  expect(r.splits).toHaveLength(1);
  return r.splits[0] as ComputeSplitResult;
}
const dueOf = (s: ComputeSplitResult, mode_id: string) => s.dues_by_mode.find((d) => d.mode_id === mode_id);

describe('05 v1.0.41 DB-2 (1) the rate of a payment is its mode’s', () => {
  it('[05 #65c] seq 1 of every taxed profile at the mode rate; an exempt class row stays 0; seq ≥ 2 keep their rows; the ref only when equal', () => {
    const exempt: ComputeTaxProfile = { tax_profile_id: 'exempt', taxes: [{ seq: 1, tax_code: 'PST', label: 'PST', compound: false, rates: rates(0, 0) }] };
    const stacked: ComputeTaxProfile = {
      tax_profile_id: 'stacked',
      taxes: [
        { seq: 1, tax_code: 'FED', label: 'Federal', compound: false, rates: rates(1000, 1000, '2026-01-01', 'F') },
        { seq: 2, tax_code: 'PROV', label: 'Provincial', compound: true, rates: rates(200, 300) },
      ],
    };
    const s = only(
      bill({
        tax_profiles: [pkPbProfile(), exempt, stacked],
        lines: [line('A', 100_000, 'restaurant'), line('B', 100_000, 'exempt'), line('C', 100_000, 'stacked'), line('D', 100_000, null)],
        modes: [mode('cash', 'cash', 'cash', 1300), mode('card', 'card', 'digital', 500)],
      }),
    );
    const rows = (t: ComputeSplitResult['totals']['cash']) => t.taxes.map((x) => [x.tax_profile_id, x.tax_code, x.payment_class, x.rate_bp, x.rate_ref, x.tax_minor]);
    expect(rows(s.totals.cash)).toEqual([
      ['restaurant', 'PST', 'cash', 1300, null, 13_000],
      ['exempt', 'PST', 'cash', 0, null, 0],
      ['stacked', 'FED', 'cash', 1300, null, 13_000],
      ['stacked', 'PROV', 'cash', 200, null, 2_260],
    ]);
    // card 500 = the PK-PB digital row: its ref stays; seq 2 keeps its digital row (300)
    expect(rows(s.totals.digital)).toEqual([
      ['restaurant', 'PST', 'digital', 500, 'PRA.32-24/2026/1313', 5_000],
      ['exempt', 'PST', 'digital', 0, null, 0],
      ['stacked', 'FED', 'digital', 500, null, 5_000],
      ['stacked', 'PROV', 'digital', 300, null, 3_150],
    ]);
  });

  it('[05 #65c] a payment whose mode has no rate (or no mode) is priced at its class rows', () => {
    const r = computeBill(bill({ modes: [mode('cash', 'cash', 'cash', 1000), mode('card', 'card', 'digital', null)], payments: [] }));
    expect(r.splits[0]!.totals.cash.taxes[0]!.rate_bp).toBe(1000);
    expect(r.splits[0]!.totals.digital.taxes[0]!.rate_bp).toBe(500); // the card mode has no rate: the digital row
    expect(r.totals_by_mode).toEqual([
      { mode_id: 'cash', class: 'cash', tax_rate_bp: 1000, total_minor: 628_100 },
      { mode_id: 'card', class: 'digital', tax_rate_bp: null, total_minor: null },
    ]);
  });
});

describe('05 v1.0.41 DB-2 (2) single(s, r): one mode = today', () => {
  it('[05 #65d] regression: modes at the class rows give the class-row numbers byte for byte (Rs 5,710, PK-PB)', () => {
    for (const payments of [[], [pay('cash', 662_400)], [pay('card', 599_600)], [pay('card', 300_000)], [pay('cash', 300_000)]]) {
      const withModes = computeBill(bill({ payments }));
      const without = computeBill(bill({ payments: payments.map((p) => ({ split_no: p.split_no, payment_class: p.payment_class, direction: p.direction, amount_minor: p.amount_minor })), modes: undefined }));
      expect(withModes.splits[0]!.totals).toEqual(without.splits[0]!.totals);
      expect(withModes.totals_default).toEqual(without.totals_default);
      for (const k of ['balance_minor', 'card_due_minor', 'cash_due_minor', 'card_refund_due_minor', 'cash_refund_due_minor', 'rounding_minor'] as const) {
        expect(withModes.splits[0]![k]).toBe(without.splits[0]![k]);
      }
    }
    const s = only(bill({ payments: [pay('card', 599_600)] }));
    expect(s.totals.as_paid.total_minor).toBe(PK_REGRESSION.pk_pb.digital.total_minor);
    expect(s.totals.as_paid.taxes[0]).toMatchObject({ rate_bp: 500, rate_ref: 'PRA.32-24/2026/1313', tax_minor: 28_550 });
  });

  it('[05 #65d] dues per mode: unpaid → each mode its own total; Easypaisa 5 % = Card; JazzCash 4 %; Bank (no rate) not listed', () => {
    const s = only(bill());
    expect(s.dues_by_mode).toEqual([
      { mode_id: 'cash', due_minor: 662_400, refund_due_minor: 0 },
      { mode_id: 'card', due_minor: 599_600, refund_due_minor: 0 },
      { mode_id: 'easypaisa', due_minor: 599_600, refund_due_minor: 0 },
      // 5,710 × 1.04 = 5,938.40 → 5,938.00
      { mode_id: 'jazzcash', due_minor: 593_800, refund_due_minor: 0 },
    ]);
    expect([s.cash_due_minor, s.card_due_minor]).toEqual([662_400, 599_600]);
    const r = computeBill(bill());
    expect(r.totals_by_mode.map((t) => [t.mode_id, t.tax_rate_bp, t.total_minor])).toEqual([
      ['cash', 1600, 662_400],
      ['card', 500, 599_600],
      ['easypaisa', 500, 599_600],
      ['jazzcash', 400, 593_800],
      ['bank', null, null],
    ]);
  });

  it('[05 #65d] the card dues follow the first active card mode, else the first digital mode', () => {
    const r = only(bill({ modes: [mode('cash', 'cash', 'cash', 1600), mode('jazz', 'static_qr', 'digital', 400), mode('card', 'card', 'digital', 500, false)] }));
    expect(r.card_due_minor).toBe(593_800);
    expect(r.dues_by_mode.map((d) => d.mode_id)).toEqual(['cash', 'jazz']);
  });
});

describe('05 v1.0.41 DB-2 (3) mixed = pro rata', () => {
  it('[05 #65e] card 3,000 then cash: cash due (1 − 3,000 / 5,996) × 6,624 → 3,310; paid → one tax row per group with its modes', () => {
    const afterCard = only(bill({ payments: [pay('card', 300_000)] }));
    expect(dueOf(afterCard, 'cash')?.due_minor).toBe(331_000);
    expect(dueOf(afterCard, 'card')?.due_minor).toBe(299_600);
    expect(dueOf(afterCard, 'easypaisa')?.due_minor).toBe(299_600); // the same (class, rate) group
    const paid = only(bill({ payments: [pay('card', 300_000), pay('cash', 331_000)] }));
    expect(paid.balance_minor).toBe(0);
    expect(paid.dues_by_mode.every((d) => d.due_minor === 0 && d.refund_due_minor === 0)).toBe(true);
    expect(paid.totals.as_paid.taxes.map((t) => [t.payment_class, t.rate_bp, t.base_minor, t.tax_minor, t.mode_ids])).toEqual([
      ['cash', 1600, 285_319, 45_651, ['cash']],
      ['digital', 500, 285_681, 14_284, ['card']],
    ]);
    expect(paid.totals.as_paid.total_minor).toBe(631_000);
    expect(paid.totals.as_paid.rounding_minor).toBe(631_000 - (571_000 + 45_651 + 14_284));
  });

  it('[05 #65e] card and Easypaisa (both digital 5 %) are one group; JazzCash 4 % is its own (same class, two rows)', () => {
    const one = only(bill({ payments: [pay('card', 300_000), pay('easypaisa', 299_600)] }));
    expect(one.balance_minor).toBe(0);
    expect(one.totals.as_paid.taxes).toHaveLength(1);
    expect(one.totals.as_paid.taxes[0]).toMatchObject({ rate_bp: 500, tax_minor: 28_550 });
    const two = only(bill({ payments: [pay('card', 300_000)] }));
    const jazz = dueOf(two, 'jazzcash')!.due_minor;
    const done = only(bill({ payments: [pay('card', 300_000), pay('jazzcash', jazz)] }));
    expect(done.balance_minor).toBe(0);
    expect(done.totals.as_paid.taxes.map((t) => [t.payment_class, t.rate_bp, t.mode_ids])).toEqual([
      ['digital', 400, ['jazzcash']],
      ['digital', 500, ['card']],
    ]);
    expect(done.totals.as_paid.taxes.reduce((a, t) => a + t.base_minor, 0)).toBe(571_000);
  });

  it('[05 #65e] spreadLineTaxes on a mixed split: each line one entry per group; Σ per (tax, class, rate) = the invoice row', () => {
    const lines = [line('A', 240_000, 'restaurant'), line('B', 180_000, 'restaurant'), line('C', 151_000, 'restaurant')];
    const input = {
      split_no: 1,
      business_date: TODAY,
      rules: PK_PB_RULES,
      tax_profiles: [pkPbProfile()],
      lines: lines.map((l) => ({ ...l, discount_minor: 0 })),
      service_charge: { rate_bp: 1000, removed: false, tax_profile_id: 'restaurant' },
      payments: [pay('card', 300_000)],
      modes: MODES,
    };
    const cashDue = dueOf(computeSplit(input), 'cash')!.due_minor;
    const paidInput = { ...input, payments: [pay('card', 300_000), pay('cash', cashDue)] };
    const priced = computeSplit(paidInput);
    expect(priced.balance_minor).toBe(0);
    const spread = spreadLineTaxes(paidInput);
    for (const row of priced.totals.as_paid.taxes) {
      const key = (t: { tax_code: string; payment_class: string; rate_bp: number }) => t.tax_code === row.tax_code && t.payment_class === row.payment_class && t.rate_bp === row.rate_bp;
      const lineTax = spread.lines.flatMap((l) => l.taxes).filter(key);
      const scTax = (spread.service_charge?.taxes ?? []).filter(key);
      expect(lineTax.length).toBe(3);
      expect([...lineTax, ...scTax].reduce((a, t) => a + t.tax_minor, 0)).toBe(row.tax_minor);
      expect([...lineTax, ...scTax].reduce((a, t) => a + t.base_minor, 0)).toBe(row.base_minor);
    }
    expect(spread.service_charge?.amount_minor).toBe(priced.totals.as_paid.service_charge_minor);
    expect(priced.totals.as_paid.service_charge_minor).toBe(57_100); // 10 % on the pre-tax net, once
  });

  it('[05 #65f] refund dues per mode: a reopen to Rs 5,000 after card 3,000 + cash 3,310 → each mode up to what it paid', () => {
    const s = only(bill({ lines: [line('L1', 500_000, 'restaurant')], payments: [pay('card', 300_000), pay('cash', 331_000)] }));
    expect(s.balance_minor).toBeLessThan(0);
    const cash = dueOf(s, 'cash')!;
    const card = dueOf(s, 'card')!;
    expect(cash.due_minor).toBe(0);
    expect(card.refund_due_minor).toBeLessThanOrEqual(300_000);
    expect(cash.refund_due_minor).toBeLessThanOrEqual(331_000);
    // ⚠️ 05 v1.0.103 D-14 (owner D-14, 2026-12-21; was 0, "paid nothing"): any mode may give the difference back —
    // Easypaisa is at the card's rate, so its refund due is the card's figure
    expect(dueOf(s, 'easypaisa')!.refund_due_minor).toBe(card.refund_due_minor);
    // the cash refund shown, given back → paid
    const back = only(bill({ lines: [line('L1', 500_000, 'restaurant')], payments: [pay('card', 300_000), pay('cash', 331_000), pay('cash', cash.refund_due_minor, 'out')] }));
    expect(back.balance_minor).toBe(0);
  });

  it("[05 #65f] 'cash' step rule: a cash due under the step after a card part rounds to 0 → the split is paid", () => {
    const rules = cashStepRules();
    const modes = [mode('cash', 'cash', 'cash', 0), mode('card', 'card', 'digital', 0)];
    const s = only(bill({ rules, tax_profiles: [], lines: [line('A', 1202, null)], modes, payments: [pay('card', 1200)] }));
    // (1 − 12.00 / 12.02) × 12.00 = 0.0199… → 0 at the 0.05 step: paid
    expect(s.balance_minor).toBe(0);
    expect(s.totals.as_paid.total_minor).toBe(1200);
  });
});

// ------------------------------------------------------------------------------------------------ properties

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
  pick<T>(xs: readonly T[]): T {
    return xs[this.int(0, xs.length - 1)] as T;
  }
  chance(p: number): boolean {
    return this.next() < p;
  }
}

const ROUNDINGS: ComputeRules['rounding'][] = [
  { step_minor: 100, mode: 'nearest', applies_to: 'all' },
  { step_minor: 5, mode: 'nearest', applies_to: 'cash' },
  { step_minor: 5, mode: 'up', applies_to: 'cash' },
  { step_minor: 10, mode: 'down', applies_to: 'all' },
  { step_minor: null, mode: 'nearest', applies_to: 'all' },
];

function genBill(seed: number): ComputeBillInput {
  const rng = new Rng(seed);
  const rounding = rng.pick(ROUNDINGS);
  const inclusive = rng.chance(0.3);
  const rules: ComputeRules = { ...noneRules(), prices_include_tax: inclusive, rounding };
  const profiles: ComputeTaxProfile[] = [pkPbProfile('p1'), { tax_profile_id: 'p0', taxes: [{ seq: 1, tax_code: 'EX', label: 'Exempt', compound: false, rates: rates(0, 0) }] }];
  const n = rng.int(1, 6);
  const lines = Array.from({ length: n }, (_, i) => line(`L${i}`, rng.int(1, 900_000), rng.pick(['p1', 'p1', 'p0', null] as const)));
  const modes = [
    mode('cash', 'cash', 'cash', rng.pick([1600, 1500, 0])),
    mode('card', 'card', 'digital', rng.pick([500, 800])),
    mode('ep', 'static_qr', 'digital', 500),
    mode('jc', 'static_qr', 'digital', rng.pick([400, 500, 1600])),
  ];
  const sc = rng.chance(0.4) ? { rate_bp: rng.int(0, 1500), removed: false, tax_profile_id: rng.pick(['p1', null] as const) } : null;
  return { business_date: TODAY, rules, tax_profiles: profiles, lines, discount: rng.chance(0.3) ? { kind: 'percent', value: rng.int(1, 3000), frozen: null } : null, service_charge: sc, plan: { mode: 'none', split_no: 1 }, payments: [], modes };
}

function problems(s: ComputeSplitResult): string | null {
  const t = s.totals.as_paid;
  const taxSum = t.taxes.reduce((a, x) => a + x.tax_minor, 0);
  if (t.exact_total_minor !== t.pre_tax_net_minor + t.service_charge_minor + taxSum) return 'G ≠ N + SC + Σ tax';
  if (t.total_minor !== t.exact_total_minor + t.rounding_minor) return 'T ≠ G + R';
  for (const x of t.taxes) if (x.tax_minor < 0 || x.base_minor < 0) return `negative tax / base ${JSON.stringify(x)}`;
  if (t.total_minor < 0 || t.pre_tax_net_minor < 0) return 'negative total / net';
  for (const d of s.dues_by_mode) if (d.due_minor < 0 || d.refund_due_minor < 0) return 'negative due';
  return null;
}

describe('05 v1.0.41 DB-2 properties (seeded)', () => {
  it('[05 #65g] pay random modes to zero through dues_by_mode: every shown due paid exactly closes; Σ payments − change = the invoice total; no negative tax or base; exclusive bases apportioned exactly', () => {
    const failures: string[] = [];
    for (let i = 0; i < 3_000; i++) {
      const seed = 0x6500_0000 + i;
      const input = genBill(seed);
      const rng = new Rng(seed ^ 0x9e3779b9);
      const payments: ComputePayment[] = [];
      let s = only(input);
      const step = input.rules.rounding.step_minor;
      const cashStepped = input.rules.rounding.applies_to === 'cash' && step !== null;
      for (let k = 0; k < 40 && s.balance_minor !== 0; k++) {
        const open = s.dues_by_mode.filter((d) => d.due_minor > 0);
        if (open.length === 0) {
          failures.push(`bill(${seed}): balance ${s.balance_minor} with no due`);
          break;
        }
        const d = rng.pick(open);
        const m = input.modes!.find((x) => x.mode_id === d.mode_id)!;
        const exact = rng.chance(0.5) || payments.length >= 3;
        let amount = exact ? d.due_minor : rng.int(1, d.due_minor);
        if (m.payment_class === 'cash' && cashStepped) amount = Math.max(step as number, Math.floor(amount / (step as number)) * (step as number));
        if (amount > d.due_minor) amount = d.due_minor;
        payments.push({ split_no: 1, mode_id: m.mode_id, payment_class: m.payment_class, direction: 'in', amount_minor: amount });
        s = only({ ...input, payments });
        if (amount === d.due_minor && s.balance_minor !== 0) failures.push(`bill(${seed}): ${m.mode_id} due ${d.due_minor} paid exactly leaves ${s.balance_minor}`);
        const p = problems(s);
        if (p !== null) failures.push(`bill(${seed}): ${p}`);
      }
      if (s.balance_minor !== 0) {
        failures.push(`bill(${seed}): stuck at ${s.balance_minor}`);
        continue;
      }
      const net = payments.reduce((a, p) => a + p.amount_minor, 0);
      if (s.totals.as_paid.total_minor !== net) failures.push(`bill(${seed}): total ${s.totals.as_paid.total_minor} ≠ Σ payments ${net}`);
      // apportioned bases sum exactly (exclusive: a simple tax's base is N_p + SC_p whatever the rate)
      if (!input.rules.prices_include_tax) {
        for (const pid of ['p1', 'p0']) {
          const one = s.totals.cash.taxes.find((x) => x.tax_profile_id === pid);
          const parts = s.totals.as_paid.taxes.filter((x) => x.tax_profile_id === pid).reduce((a, x) => a + x.base_minor, 0);
          if (one !== undefined && one.base_minor !== parts) failures.push(`bill(${seed}): ${pid} bases ${parts} ≠ ${one.base_minor}`);
        }
      }
      // one group = today's invoice at that rate
      const groups = new Set(payments.map((p) => `${p.payment_class}:${input.modes!.find((m) => m.mode_id === p.mode_id)!.tax_rate_bp}`));
      if (groups.size === 1) {
        const m = input.modes!.find((x) => x.mode_id === payments[0]!.mode_id)!;
        const alone = only({ ...input, modes: [{ ...m, kind: m.payment_class === 'cash' ? 'cash' : 'card' }], payments: [] });
        const at = m.payment_class === 'cash' ? alone.totals.cash : alone.totals.digital;
        if (JSON.stringify(at.taxes) !== JSON.stringify(s.totals.as_paid.taxes) || at.exact_total_minor !== s.totals.as_paid.exact_total_minor) {
          failures.push(`bill(${seed}): one group ≠ single(s, r)`);
        }
      }
    }
    expect(failures.slice(0, 10)).toEqual([]);
  }, 600_000);

  it('[05 #65h] payment order never changes the result; computeSplit = computeBill', () => {
    const failures: string[] = [];
    for (let i = 0; i < 1_500; i++) {
      const seed = 0x6510_0000 + i;
      const input = genBill(seed);
      const rng = new Rng(seed);
      const payments: ComputePayment[] = Array.from({ length: rng.int(1, 4) }, () => {
        const m = rng.pick(input.modes!);
        return { split_no: 1, mode_id: m.mode_id, payment_class: m.payment_class, direction: 'in', amount_minor: rng.int(1, 400_000) };
      });
      const a = only({ ...input, payments });
      const b = only({ ...input, payments: [...payments].reverse() });
      if (JSON.stringify(a) !== JSON.stringify(b)) failures.push(`bill(${seed}): order changed the split`);
      const alone = computeSplit({ split_no: 1, business_date: TODAY, rules: input.rules, tax_profiles: input.tax_profiles, lines: a.lines, service_charge: input.service_charge, payments, modes: input.modes!, total_targets: a.total_targets, service_charge_share: a.service_charge_share });
      if (JSON.stringify(alone) !== JSON.stringify(a)) failures.push(`bill(${seed}): computeSplit ≠ computeBill`);
      const p = problems(a);
      if (p !== null) failures.push(`bill(${seed}): ${p}`);
    }
    expect(failures.slice(0, 10)).toEqual([]);
  }, 600_000);
});

// ⚠️ 05 v1.0.41 DB-27 (lead answer 3): a payment keeps the rate its mode had when it was taken (`tax_rate_bp` on the
// payment); absent = the mode's current rate. A rate change moves only the payments taken after it.
describe('05 v1.0.41 DB-27 the rate is frozen per payment', () => {
  const at = (mode_id: string, amount_minor: number, tax_rate_bp: number): ComputePayment => ({ ...pay(mode_id, amount_minor), tax_rate_bp });
  const card400 = MODES.map((m) => (m.mode_id === 'card' ? { ...m, tax_rate_bp: 400 } : m));

  it('[05 #65aq] card 3,000 at 5 %, then the card rate set to 4 %: the cash due, the balance and the 5 % group do not move', () => {
    const before = only(bill({ payments: [pay('card', 300_000)] }));
    const after = only(bill({ modes: card400, payments: [at('card', 300_000, 500)] }));
    expect(after.balance_minor).toBe(before.balance_minor);
    expect(dueOf(after, 'cash')).toEqual(dueOf(before, 'cash'));
    expect(dueOf(after, 'easypaisa')).toEqual(dueOf(before, 'easypaisa'));
    expect(after.totals.as_paid).toEqual(before.totals.as_paid);
    // the card's own due is now at 4 % (the next card payment's rate): (1 − 3,000 / 5,996) × 5,938.40 → 2,967.00
    expect(dueOf(after, 'card')!.due_minor).not.toBe(dueOf(before, 'card')!.due_minor);
  });

  it('[05 #65aq] paid in full at 5 %, then the rate changed: the invoice rows stay at 5 % and the split stays paid', () => {
    const full = PK_REGRESSION.pk_pb.digital.total_minor;
    const before = only(bill({ payments: [pay('card', full)] }));
    const after = only(bill({ modes: card400, payments: [at('card', full, 500)] }));
    expect(after.balance_minor).toBe(0);
    expect(after.totals.as_paid).toEqual(before.totals.as_paid);
    expect(after.totals.as_paid.taxes.map((t) => [t.payment_class, t.rate_bp, t.tax_minor])).toEqual([['digital', 500, PK_REGRESSION.pk_pb.digital.tax_minor]]);
  });

  it('[05 #65aq] a later card payment at the new 4 % is its own group: two digital rows, 5 % and 4 %, each naming card', () => {
    const first = at('card', 300_000, 500);
    const mid = only(bill({ modes: card400, payments: [first] }));
    const rest = dueOf(mid, 'card')!.due_minor;
    const s = only(bill({ modes: card400, payments: [first, at('card', rest, 400)] }));
    expect(s.balance_minor).toBe(0);
    expect(s.totals.as_paid.taxes.map((t) => [t.payment_class, t.rate_bp, t.mode_ids])).toEqual([
      ['digital', 400, ['card']],
      ['digital', 500, ['card']],
    ]);
    expect(s.totals.as_paid.total_minor).toBe(300_000 + rest);
  });

  it('[05 #65aq] a stored rate outside 0 … 10 000 is refused', () => {
    expect(() => computeBill(bill({ payments: [at('card', 1_000, 10_001)] }))).toThrow(/tax_rate_bp/);
  });
});

// ⚠️ 05 v1.0.61 QA8-1 (R8-1 BLOCKER, QA8): a return's money always goes back as cash (S8), on a CARD bill too. The cash
// `out` reverses the card money it gives back: it nets against the split's other groups, never a group of its own with
// a negative net (that threw `compute: …` → 500 on the reopen of Token 7: Card · HBL in, 2 × Rs 44 cash out).
describe('[05 v1.0.61 QA8-1 R8-1] a cash refund out of a card-paid split', () => {
  it('[05 v1.0.61 QA8-1] card Rs 5,996 in, cash Rs 100 out twice → no throw; one digital 5 % group', () => {
    const s = only(bill({ payments: [pay('card', 599_600), pay('cash', 10_000, 'out'), pay('cash', 10_000, 'out')] }));
    expect(s.totals.as_paid.taxes.map((t) => [t.payment_class, t.rate_bp])).toEqual([['digital', 500]]);
  });
  it('[05 v1.0.61 QA8-1] a cash bill\'s refund stays in its own group (unchanged)', () => {
    const s = only(bill({ payments: [pay('cash', 662_400), pay('cash', 10_000, 'out')] }));
    expect(s.totals.as_paid.taxes.map((t) => [t.payment_class, t.rate_bp])).toEqual([['cash', 1600]]);
  });
  it('[05 v1.0.61 QA8-1] a mixed bill: the deficit is taken from the other groups by rank (cash first), never negative', () => {
    const s = only(bill({ payments: [pay('cash', 100_000), pay('card', 400_000), pay('easypaisa', 10_000, 'out'), pay('jazzcash', 5_000, 'out')] }));
    for (const t of s.totals.as_paid.taxes) expect(t.base_minor).toBeGreaterThanOrEqual(0);
  });
});

// ⚠️ 05 v1.0.103 D-14 (owner D-14, 2026-12-21; QA R3-08): a reopened bill's give-back goes back by ANY active mode the
// cashier picks — each rated mode's refund due is the split's over-paid money (no longer capped at what that mode paid);
// the per-class card / cash refund dues are unchanged. Given back alone by any rated mode, it settles the split.
describe('05 v1.0.103 D-14 the give-back of a reopened bill by any mode', () => {
  const settledAll = (s: ComputeSplitResult) =>
    s.balance_minor === 0 && s.dues_by_mode.every((d) => d.due_minor === 0 && d.refund_due_minor === 0);

  it('[05 D-14] card-paid in full, reopened lower: every rated mode owes back the over-paid money; cash given back settles it at the card rate', () => {
    const paid = PK_REGRESSION.pk_pb.digital.total_minor;
    const s = only(bill({ lines: [line('L1', 500_000, 'restaurant')], payments: [pay('card', paid)] }));
    const back = -s.balance_minor;
    expect(back).toBeGreaterThan(0);
    for (const id of ['cash', 'card', 'easypaisa', 'jazzcash']) expect(dueOf(s, id)!.refund_due_minor).toBe(back);
    // the per-class fields stay as before: cash paid nothing
    expect(s.card_refund_due_minor).toBe(back);
    expect(s.cash_refund_due_minor).toBe(0);
    for (const id of ['cash', 'card', 'easypaisa', 'jazzcash']) {
      const after = only(bill({ lines: [line('L1', 500_000, 'restaurant')], payments: [pay('card', paid), pay(id, back, 'out')] }));
      expect(settledAll(after), id).toBe(true);
      expect(after.totals.as_paid.total_minor, id).toBe(paid - back);
      expect(after.totals.as_paid.taxes.map((t) => [t.payment_class, t.rate_bp]), id).toEqual([['digital', 500]]);
    }
  });

  it('[05 D-14] cash-paid, reopened lower: the card can give the difference back', () => {
    const paid = PK_REGRESSION.pk_pb.cash.total_minor;
    const s = only(bill({ lines: [line('L1', 500_000, 'restaurant')], payments: [pay('cash', paid)] }));
    const back = dueOf(s, 'cash')!.refund_due_minor;
    expect(back).toBeGreaterThan(0);
    expect(dueOf(s, 'card')!.refund_due_minor).toBe(back);
    expect(s.card_refund_due_minor).toBe(0); // per class: unchanged
    const after = only(bill({ lines: [line('L1', 500_000, 'restaurant')], payments: [pay('cash', paid), pay('card', back, 'out')] }));
    expect(settledAll(after)).toBe(true);
  });

  it('[05 D-14] mixed card 3,000 + cash 3,310 reopened to Rs 5,000: any rated mode alone gives back the rest and settles; a mode its group covers keeps its old figure', () => {
    const ins = [pay('card', 300_000), pay('cash', 331_000)];
    const s = only(bill({ lines: [line('L1', 500_000, 'restaurant')], payments: ins }));
    expect(s.balance_minor).toBeLessThan(0);
    for (const d of s.dues_by_mode.filter((x) => x.mode_id !== 'bank')) {
      expect(d.refund_due_minor, d.mode_id).toBeGreaterThan(0);
      const after = only(bill({ lines: [line('L1', 500_000, 'restaurant')], payments: [...ins, pay(d.mode_id, d.refund_due_minor, 'out')] }));
      expect(settledAll(after), `${d.mode_id} ${d.refund_due_minor} → ${after.balance_minor}`).toBe(true);
    }
    // easypaisa is at the card's rate (one group): the same figure as the card
    expect(dueOf(s, 'easypaisa')!.refund_due_minor).toBe(dueOf(s, 'card')!.refund_due_minor);
  });

  // the rounding left after one give-back is what the dues already leave today (#65f: the half-up refund at a mixed
  // split, the cash floor of applies_to 'cash'): at most one rounding step (1 minor unit with no step), never money
  it('[05 D-14] seeded: paid to zero, reopened lower, the refund due of any rated mode given back settles the split (within one rounding step)', () => {
    const failures: string[] = [];
    for (let i = 0; i < 1_500; i++) {
      const seed = 0x6514_0000 + i;
      const input = genBill(seed);
      const rng = new Rng(seed ^ 0x14);
      const payments: ComputePayment[] = [];
      let s = only(input);
      for (let k = 0; k < 20 && s.balance_minor !== 0; k++) {
        const open = s.dues_by_mode.filter((d) => d.due_minor > 0);
        if (open.length === 0) break;
        const d = rng.pick(open);
        const m = input.modes!.find((x) => x.mode_id === d.mode_id)!;
        payments.push({ split_no: 1, mode_id: m.mode_id, payment_class: m.payment_class, direction: 'in', amount_minor: k < 2 && rng.chance(0.5) ? Math.max(1, Math.floor(d.due_minor / 2)) : d.due_minor });
        s = only({ ...input, payments });
      }
      if (s.balance_minor !== 0) continue; // not this test's subject (#65g)
      // the reopen: a line's price halved (or dropped while two or more)
      const lines = input.lines.length > 1 && rng.chance(0.5) ? input.lines.slice(1) : input.lines.map((l, j) => (j === 0 ? { ...l, base_minor: Math.floor(l.base_minor / 2) } : l));
      const reopened = only({ ...input, lines, payments });
      for (const d of reopened.dues_by_mode) {
        if (d.refund_due_minor === 0) continue;
        const m = input.modes!.find((x) => x.mode_id === d.mode_id)!;
        const after = only({ ...input, lines, payments: [...payments, { split_no: 1, mode_id: m.mode_id, payment_class: m.payment_class, direction: 'out', amount_minor: d.refund_due_minor }] });
        const unit = input.rules.rounding.step_minor ?? 1;
        if (!settledAll(after) && Math.abs(after.balance_minor) > unit) failures.push(`bill(${seed}): ${m.mode_id} gave back ${d.refund_due_minor} → B ${after.balance_minor}, dues ${JSON.stringify(after.dues_by_mode)}`);
        const p = problems(after);
        if (p !== null) failures.push(`bill(${seed}) ${m.mode_id}: ${p}`);
      }
    }
    expect(failures.slice(0, 10)).toEqual([]);
  }, 600_000);
});
