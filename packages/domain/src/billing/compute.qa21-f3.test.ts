// ⚠️ 05 v1.0.83 QA21-F3 (QA21 follow-up 3, lead 11 Dec): a quoted split share never changes — also on a bill with a
// service charge and when the persons pay by different classes (cash 16 % / card 5 %). QA21-20's fix (v1.0.81) held the
// shares of every split but the last; the last moved by Re 1 once an earlier person paid at the other rate (T7: the card
// share shown as Rs 607, then 606 after person 1 paid cash), a service charge re-dealt by largest remainder over the open
// splits moved a middle share, and an equal split's base left-over (all on the last split) moved by a paisa. Each case
// failed before the fix.
import { describe, expect, it } from 'vitest';
import { absorberOf, computeBill, type ComputeBillInput, type ComputeBillResult, type ComputeClosedSplit, type ComputeLine, type ComputePlan } from './compute.js';
import { line, pkPbProfile, PK_RULES, TODAY } from './compute.fixtures.js';

function rng(seed: number) {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 0x1_0000_0000;
  };
}
type Mode = 'items' | 'equal';
type Cls = 'cash' | 'digital';
type Person = { no: number; lines: readonly ComputeLine[] };

function planOf(mode: Mode, persons: readonly Person[]): ComputePlan {
  return mode === 'equal'
    ? { mode: 'equal', splits: persons.map((p) => ({ split_no: p.no })) }
    : { mode: 'items', splits: persons.map((p) => ({ split_no: p.no, lines: p.lines.map((l) => ({ order_item_id: l.order_item_id, units: l.units })) })) };
}

/** the bill's open part as the hub reads it: the open lines, the closed splits as their invoices froze them */
function bill(lines: readonly ComputeLine[], plan: ComputePlan, sc_bp: number | null, closed: readonly ComputeClosedSplit[] = []): ComputeBillInput {
  return {
    business_date: TODAY,
    rules: PK_RULES,
    tax_profiles: [pkPbProfile()],
    lines,
    discount: null,
    service_charge: sc_bp === null ? null : { rate_bp: sc_bp, removed: false, tax_profile_id: 'restaurant' },
    plan,
    payments: [],
    closed_rounding_minor: closed.reduce((a, c) => a + c.rounding_minor, 0),
    closed_service_charge: {
      net_minor: closed.reduce((a, c) => a + c.lines.reduce((x, l) => x + l.base_minor - l.discount_minor, 0), 0),
      amount_minor: closed.reduce((a, c) => a + c.service_charge_minor, 0),
    },
    closed_splits: closed,
  };
}

/** split `k` (index) closes at class `cls`, at its quote: the open lines lose its parts (closed_split_units) */
function close(all: readonly ComputeLine[], r: ComputeBillResult, k: number, cls: Cls): { open: ComputeLine[]; closed: ComputeClosedSplit } {
  const s = r.splits[k]!;
  const t = s.totals[cls];
  const parts = new Map(s.lines.map((l) => [l.order_item_id, l]));
  const open = all.flatMap((l) => {
    const p = parts.get(l.order_item_id);
    if (p === undefined) return [l];
    const base = l.base_minor - p.base_minor;
    return base <= 0 ? [] : [{ ...l, base_minor: base }];
  });
  return { open, closed: { split_no: s.split_no, lines: s.lines, service_charge_minor: t.service_charge_minor, rounding_minor: t.total_minor - t.exact_total_minor } };
}

function persons(n: number, next: () => number): Person[] {
  return Array.from({ length: n }, (_, k) => ({ no: k + 1, lines: [line(`L${k}a`, 10_000 + Math.floor(next() * 90_000), 'restaurant'), line(`L${k}b`, 5_000 + Math.floor(next() * 40_000), 'restaurant')] }));
}

describe('[05 v1.0.83 QA21-F3] a quoted split share never changes — service charge, mixed cash / card', () => {
  for (const sc of [null, 500, 1_000])
    for (const mode of ['items', 'equal'] as const)
      for (const n of [2, 3])
        it(`${mode}, ${n} persons${sc === null ? '' : `, service charge ${sc / 100} %`}: person 1, the absorbing (largest) one or the last pays first by cash or card — every other quote holds at both classes`, () => {
          const next = rng(2112 + n * 7 + (sc ?? 0) + (mode === 'equal' ? 100 : 0));
          const moved: string[] = [];
          for (let i = 0; i < 200; i += 1) {
            const p = persons(n, next);
            const all = p.flatMap((x) => x.lines);
            const before = computeBill(bill(all, planOf(mode, p), sc));
            const big = before.splits.findIndex((s) => s.split_no === absorberOf(before.splits.map((x) => ({ split_no: x.split_no, goods: x.totals.cash.subtotal_minor - x.totals.cash.discount_minor }))));
            for (const first of [...new Set([0, big, n - 1])])
              for (const paidAs of ['cash', 'digital'] as const) {
                const { open, closed } = close(all, before, first, paidAs);
                const rest = p.filter((_, j) => j !== first);
                const after = computeBill(bill(open, planOf(mode, rest), sc, [closed]));
                rest.forEach((x, j) => {
                  const k = p.indexOf(x);
                  for (const c of ['cash', 'digital'] as const) {
                    const q = before.splits[k]!.totals[c].total_minor;
                    const a = after.splits[j]!.totals[c].total_minor;
                    if (q !== a) moved.push(`#${i} split ${first + 1} paid ${paidAs}: person ${k + 1} ${c} ${q} → ${a}`);
                  }
                });
              }
          }
          expect(moved.slice(0, 5)).toEqual([]);
        });

  it('T7: Paye Rs 650 + Halwa Puri Rs 450, service charge 5 %, two equal shares; person 2’s card quote holds after person 1 pays cash Rs 670 (was 607 → 606)', () => {
    const lines = [line('PAYE', 65_000, 'restaurant'), line('HALWA', 45_000, 'restaurant')];
    const plan: ComputePlan = { mode: 'equal', splits: [{ split_no: 1 }, { split_no: 2 }] };
    const before = computeBill(bill(lines, plan, 500));
    expect(before.splits.map((s) => [s.totals.cash.total_minor, s.totals.digital.total_minor])).toEqual([
      [67_000, 60_700],
      [67_000, 60_600],
    ]);
    const { open, closed } = close(lines, before, 0, 'cash');
    const after = computeBill(bill(open, { mode: 'equal', splits: [{ split_no: 2 }] }, 500, [closed]));
    expect(after.splits[0]!.totals.digital.total_minor).toBe(60_600);
    expect(after.splits[0]!.totals.cash.total_minor).toBe(67_000);
  });

  it('every person paying at the same class still adds up to the bill rounded once (the largest share absorbs)', () => {
    const next = rng(77);
    for (let i = 0; i < 200; i += 1) {
      const p = persons(3, next);
      const all = p.flatMap((x) => x.lines);
      const before = computeBill(bill(all, planOf('items', p), 1_000));
      for (const c of ['cash', 'digital'] as const) {
        const one = computeBill({ ...bill(all, { mode: 'none', split_no: 1 }, 1_000) }).splits[0]!.totals[c].total_minor;
        expect(before.splits.reduce((a, s) => a + s.totals[c].total_minor, 0)).toBe(one);
      }
    }
  });
});

// ⚠️ 05 v1.0.83 QA21-F3 (lead ruling 11 Dec): the LARGEST share absorbs (ties: the highest number), never a tiny one
describe('[05 v1.0.83 QA21-F3] fixed examples: the largest share absorbs; the one exception', () => {
  it('11 paisa: a share of Rs 0.11 next to one of Rs 989.90 at a 5 % service charge takes no charge — the Rs 989.90 share absorbs the bill\u2019s Re 1 of charge rounding (the last share took Re 1 of charge on 11 paisa)', () => {
    // the bill's charge: 5 % of Rs 990.01 = Rs 49.5005 → Rs 50; the big share's own: 5 % of Rs 989.90 = Rs 49.495 → Rs 49
    const lines = [line('BIG', 98_990, 'restaurant'), line('TINY', 11, 'restaurant')];
    const plan: ComputePlan = { mode: 'items', splits: [{ split_no: 1, lines: [{ order_item_id: 'BIG', units: 1 }] }, { split_no: 2, lines: [{ order_item_id: 'TINY', units: 1 }] }] };
    const r = computeBill(bill(lines, plan, 500));
    for (const c of ['cash', 'digital'] as const) {
      expect(r.splits[1]!.totals[c].service_charge_minor).toBe(0);
      expect(r.splits[0]!.totals[c].service_charge_minor).toBe(5_000);
      expect(r.splits[0]!.totals[c].total_minor + r.splits[1]!.totals[c].total_minor).toBe(c === 'cash' ? r.totals_default.total_minor : r.totals_default_digital.total_minor);
    }
    // the tiny share is its own amount rounded: Rs 0.11 + its tax, to the Re 1 step (nearest, a half down) → 0
    expect(r.splits[1]!.totals.cash.total_minor).toBe(0);
  });

  it('the one exception: a Rs 10 bill (four × Rs 1.93, Rs 5 step, up) — the others’ own Rs 5 each would be Rs 15, so the absorbing share is 0 and the others give the Rs 5 back, latest first: 5 + 5 + 0 + 0', () => {
    const rules = { ...PK_RULES, tax_enabled: false, rounding: { step_minor: 500, mode: 'up' as const, applies_to: 'all' as const } };
    const lines = [1, 2, 3, 4].map((k) => line(`P${k}`, 193, null));
    const plan: ComputePlan = { mode: 'items', splits: [1, 2, 3, 4].map((k) => ({ split_no: k, lines: [{ order_item_id: `P${k}`, units: 1 }] })) };
    const r = computeBill({ ...bill(lines, plan, null), rules, tax_profiles: [] });
    expect(r.splits.map((s) => s.totals.cash.exact_total_minor)).toEqual([193, 193, 193, 193]);
    expect(r.totals_default.total_minor).toBe(1_000);
    expect(r.splits.map((s) => s.totals.cash.total_minor)).toEqual([500, 500, 0, 0]);
    expect(r.splits.map((s) => s.totals.digital.total_minor)).toEqual([500, 500, 0, 0]);
  });
});
