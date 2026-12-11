// ⚠️ 05 v1.0.81 QA21-20 (docs/reviews/00-qa21.md, lead ruling 11 Dec): a quoted split share never changes after it is
// quoted. T4 by items: person 2 was quoted Rs 292 and became Rs 293 once person 1 paid by card (T7: a card share 607 →
// 606). Every open split but the last takes its own exact total in whole steps; the last absorbs the rest. Failed
// before the fix (the old largest remainder over the open splits moved a Re 1 between persons 2 and 3).
// ⚠️ Changed by 05 v1.0.83 QA21-F3 (lead ruling 11 Dec): the LARGEST share absorbs (ties: the highest number), chosen
// over the open and closed splits, so the closed person 1 goes in as the hub passes it (`closed_splits`).
import { describe, expect, it } from 'vitest';
import { computeBill, type ComputeBillInput, type ComputeClosedSplit, type ComputeLine } from './compute.js';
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

const items = (persons: ReadonlyArray<{ no: number; lines: readonly ComputeLine[] }>) => ({
  mode: 'items' as const,
  splits: persons.map((p) => ({ split_no: p.no, lines: p.lines.map((l) => ({ order_item_id: l.order_item_id, units: l.units })) })),
});

function bill(lines: readonly ComputeLine[], plan: ComputeBillInput['plan'], closed_rounding_minor = 0, closed_splits: readonly ComputeClosedSplit[] = []): ComputeBillInput {
  return { business_date: TODAY, rules: PK_RULES, tax_profiles: [pkPbProfile()], lines, discount: null, service_charge: null, plan, payments: [], closed_rounding_minor, closed_splits };
}

describe('[05 v1.0.81 QA21-20] a quoted share holds after another person pays', () => {
  it('by items, 3 persons, PST 16 % cash / 5 % card: person 2’s cash and card quotes hold after person 1 pays by card or by cash (400 random bills)', () => {
    const next = rng(2112);
    let moved = 0;
    for (let i = 0; i < 400; i += 1) {
      const p = [1, 2, 3].map((no) => ({ no, lines: [line(`L${no}a`, 10_000 + Math.floor(next() * 90_000), 'restaurant'), line(`L${no}b`, 5_000 + Math.floor(next() * 40_000), 'restaurant')] }));
      const all = p.flatMap((x) => x.lines);
      const before = computeBill(bill(all, items(p)));
      const quote2 = before.splits[1]!.totals;
      for (const paidAs of ['digital', 'cash'] as const) {
        // person 1 closes at their own quote at that class; their invoice's rounding R carries to the open part
        const s1 = before.splits[0]!.totals[paidAs];
        const r1 = s1.total_minor - s1.exact_total_minor;
        const open = p.slice(1);
        const after = computeBill(bill(open.flatMap((x) => x.lines), items(open), r1, [{ split_no: 1, lines: before.splits[0]!.lines, service_charge_minor: 0, rounding_minor: r1 }]));
        const now2 = after.splits[0]!.totals;
        if (now2.cash.total_minor !== quote2.cash.total_minor || now2.digital.total_minor !== quote2.digital.total_minor) moved += 1;
        expect([now2.cash.total_minor, now2.digital.total_minor]).toEqual([quote2.cash.total_minor, quote2.digital.total_minor]);
      }
    }
    expect(moved).toBe(0);
  });

  it('Σ the open shares is still the bill rounded once (the largest absorbs): T4-like Rs 292.45 + Rs 600.40 + Rs 150.30 at cash', () => {
    const p = [
      { no: 1, lines: [line('A', 51_759, 'restaurant')] },
      { no: 2, lines: [line('B', 25_211, 'restaurant')] },
      { no: 3, lines: [line('C', 12_957, 'restaurant')] },
    ];
    const r = computeBill(bill(p.flatMap((x) => x.lines), items(p)));
    const cash = r.splits.map((s) => s.totals.cash.total_minor);
    expect(cash.every((x) => x % 100 === 0)).toBe(true);
    expect(cash.reduce((a, b) => a + b, 0)).toBe(r.totals_default.total_minor);
  });
});
