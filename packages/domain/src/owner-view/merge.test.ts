import { describe, expect, it } from 'vitest';
import { mergeOwnerDays } from './merge.js';
import { at, dayDoc, sb } from './owner-day.fixture.js';
import type { OwnerDay, OwnerDayAnyVersion } from './types.js';

// 07 v0.9.2 §3.6 merge table; T6 (one date with two sessions, a 2-date range, an older schema_version doc).

const DATE = '2026-12-11';

function twoSessions(): [OwnerDay, OwnerDay] {
  const d1 = dayDoc({ date: DATE, id: 'S1', seq: 10, hours: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 10_000, 20_000] });
  const d2 = dayDoc({ date: DATE, id: 'S2', seq: 20, hours: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5_000, 7_000, 3_000], opened_at: at(DATE, 13, 30) });
  d1.meta.names.staff = { ST_A: 'Asma (old)', ST_B: 'Bilal' };
  d2.meta.names.staff = { ST_A: 'Asma' };
  d1.sums.money.by_mode = [{ mode_name: 'Cash', net_minor: 20_000 }, { mode_name: 'Card · HBL', net_minor: 10_000 }];
  d2.sums.money.by_mode = [{ mode_name: 'Card · HBL', net_minor: 15_000 }];
  d1.sums.money.takings = [{ staff_id: 'ST_A', net_minor: 30_000 }];
  d2.sums.money.takings = [{ staff_id: 'ST_A', net_minor: 10_000 }, { staff_id: 'ST_B', net_minor: 5_000 }];
  // Q07-40: report lines 1:1; the same class on cash (16 %) and digital (5 %) are two lines
  d1.sums.money.taxes = [{ payment_class: 'cash' as const, tax_code: 'GST', tax_profile_id: 'TC_FOOD', rate_bp: 1_600, label: 'GST 16%', tax_minor: 4_000 }, { payment_class: 'digital', tax_code: 'GST', tax_profile_id: 'TC_FOOD', rate_bp: 500, label: 'GST 16%', tax_minor: 500 }];
  d2.sums.money.taxes = [{ payment_class: 'cash' as const, tax_code: 'GST', tax_profile_id: 'TC_FOOD', rate_bp: 1_600, label: 'GST 16%', tax_minor: 2_000 }, { payment_class: 'cash', tax_code: 'GST', tax_profile_id: 'TC_RED', rate_bp: 500, label: 'Reduced 5%', tax_minor: 300 }];
  d1.sums.money.h_over = sb(0, 0);
  d1.sums.items = [
    { item_id: 'IT_1', line_kind: 'item', category_id: 'C1', units: 2, sales_minor: 20_000, cost_minor: 8_000, uncosted_units: 0, status: 'costed' },
    { deal_id: 'DL_1', line_kind: 'deal', category_id: null, units: 1, sales_minor: 9_000, cost_minor: 3_000, uncosted_units: 0, status: 'costed' },
  ];
  d2.sums.items = [
    { item_id: 'IT_1', line_kind: 'item', category_id: 'C1', units: 1, sales_minor: 10_000, cost_minor: 4_000, uncosted_units: 0, status: 'costed' },
    { item_id: 'IT_1', line_kind: 'option_child', category_id: 'C1', units: 1, sales_minor: 500, cost_minor: 0, uncosted_units: 1, status: 'partial' }, // G-5: same id, its own row
    { item_id: 'IT_2', line_kind: 'item', category_id: null, units: 1, sales_minor: 5_000, cost_minor: 0, uncosted_units: 1, status: 'partial' },
    { deal_id: 'DL_1', line_kind: 'deal', category_id: null, units: 2, sales_minor: 18_000, cost_minor: 6_000, uncosted_units: 0, status: 'costed' },
  ];
  d1.sums.leaks.void = { value_minor: 1_200, count: 1, by_requester: { ST_A: 1_200 }, by_approver: {}, by_reason: { wrong_item: 1_200 }, unattributed_minor: 0, after_print_count: 1, after_print_minor: 1_200 };
  d2.sums.leaks.void = { value_minor: 800, count: 1, by_requester: { ST_A: 500 }, by_approver: {}, by_reason: {}, unattributed_minor: 300, after_print_count: 0, after_print_minor: 0 };
  d1.sums.evidence.void = [{ at: at(DATE, 12), ref: 'line:L1', label: 'Tea × 1', value_minor: 1_200, requester_id: 'ST_A', approver_id: null, reason_code: 'wrong_item', after_print: true }];
  d2.sums.evidence.void = [{ at: at(DATE, 14), ref: 'line:L2', label: 'Tea × 1', value_minor: 800, requester_id: 'ST_A', approver_id: null, reason_code: null, after_print: false }];
  d1.sums.cash.shifts = [shift('SH1', at(DATE, 9))];
  d2.sums.cash.shifts = [shift('SH2', at(DATE, 13, 30))];
  d1.sums.waste = { by_reason: { spoiled: 100 }, by_item: { SI_1: 100 } };
  d2.sums.waste = { by_reason: { spoiled: 50, dropped: 20 }, by_item: { SI_1: 70 }, unvalued_count: 2 }; // G-7
  return [d1, d2];
}

function shift(shift_id: string, opened_at: number): OwnerDay['sums']['cash']['shifts'][number] {
  return { shift_id, staff_id: 'ST_A', opened_at, closed_at: null, expected_minor: 0, counted_minor: null, variance_minor: null, state: null, reason_code: null, not_received_minor: 0 };
}

describe('[07 T6] mergeOwnerDays', () => {
  it('[07 T6] one date with two sessions: sums, arrays matched by name / id, hours summed by index', () => {
    const [d1, d2] = twoSessions();
    const m = mergeOwnerDays([d1, d2]);
    expect(m.dates).toEqual([DATE]);
    expect(m.sessions.map((s) => s.business_day_id)).toEqual(['S2', 'S1']); // newest first
    expect(m.money!.sales_minor).toBe(30_000 + 15_000);
    expect(m.money!.bills).toBe(d1.sums.money.bills + d2.sums.money.bills);
    expect(m.money!.bills_average_minor).toBe(Math.round(45_000 / (d1.sums.money.bills + d2.sums.money.bills)));
    expect(m.money!.average_across_days).toBe(false);
    expect(m.money!.hours!.map((h) => h.sales_minor)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 10_000, 25_000, 7_000, 3_000]);
    expect(m.money!.hours!.reduce((a, h) => a + h.sales_minor, 0) + m.money!.h_over.sales_minor).toBe(m.money!.sales_minor);
    expect(m.money!.by_mode).toEqual(expect.arrayContaining([{ mode_name: 'Cash', net_minor: 20_000 }, { mode_name: 'Card · HBL', net_minor: 25_000 }]));
    expect(m.money!.by_mode).toHaveLength(2);
    expect(m.money!.takings).toEqual(expect.arrayContaining([{ staff_id: 'ST_A', net_minor: 40_000 }, { staff_id: 'ST_B', net_minor: 5_000 }]));
    // Q07-40: lines with the same (payment class, tax code, profile, rate) sum; every other line stays apart (first seen, newest doc first)
    expect(m.money!.taxes).toEqual([
      { payment_class: 'cash' as const, tax_code: 'GST', tax_profile_id: 'TC_FOOD', rate_bp: 1_600, label: 'GST 16%', tax_minor: 6_000 },
      { payment_class: 'cash', tax_code: 'GST', tax_profile_id: 'TC_RED', rate_bp: 500, label: 'Reduced 5%', tax_minor: 300 },
      { payment_class: 'digital', tax_code: 'GST', tax_profile_id: 'TC_FOOD', rate_bp: 500, label: 'GST 16%', tax_minor: 500 },
    ]);
    expect(m.money!.by_date).toEqual([{ business_date: DATE, sales_minor: 45_000, bills: m.money!.bills }]);
    // G-5: summed by Food cost's key (line_kind + item_id | deal_id)
    expect(m.items).toHaveLength(4);
    expect(m.items).toEqual(
      expect.arrayContaining([
        { item_id: 'IT_1', line_kind: 'item', category_id: 'C1', units: 3, sales_minor: 30_000, cost_minor: 12_000, uncosted_units: 0, status: 'costed' },
        { item_id: 'IT_1', line_kind: 'option_child', category_id: 'C1', units: 1, sales_minor: 500, cost_minor: 0, uncosted_units: 1, status: 'partial' },
        { item_id: 'IT_2', line_kind: 'item', category_id: null, units: 1, sales_minor: 5_000, cost_minor: 0, uncosted_units: 1, status: 'partial' },
        { deal_id: 'DL_1', line_kind: 'deal', category_id: null, units: 3, sales_minor: 27_000, cost_minor: 9_000, uncosted_units: 0, status: 'costed' },
      ]),
    );
    expect(m.leaks!.void).toEqual({ value_minor: 2_000, count: 2, by_requester: { ST_A: 1_700 }, by_approver: {}, by_reason: { wrong_item: 1_200 }, unattributed_minor: 300, after_print_count: 1, after_print_minor: 1_200 });
    expect(m.evidence!.void.map((e) => e.ref)).toEqual(['line:L2', 'line:L1']); // newest first
    expect(m.cash!.shifts.map((s) => s.shift_id)).toEqual(['SH2', 'SH1']);
    expect(m.waste).toEqual({ by_reason: { spoiled: 150, dropped: 20 }, by_item: { SI_1: 170 }, unvalued_count: 2 });
    expect(m.names.staff).toEqual({ ST_A: 'Asma', ST_B: 'Bilal' }); // union, newest wins
    expect(m.live).toBeNull();
    expect(m.open_business_day_id).toBeNull();
  });

  it('[07 v0.9.5 §19, Q07-23] an item is weighed when any merged doc says so, in either order', () => {
    const [d1, d2] = twoSessions();
    d1.sums.items = d1.sums.items.map((r) => ('item_id' in r && r.item_id === 'IT_1' && r.line_kind === 'item' ? { ...r, weighed: true as const } : r)); // the older session (merge copies the newest first)
    for (const docs of [[d1, d2], [d2, d1]]) {
      const it1 = mergeOwnerDays(docs).items!.find((r) => 'item_id' in r && r.item_id === 'IT_1' && r.line_kind === 'item')!;
      expect('weighed' in it1 && it1.weighed).toBe(true);
      expect(it1.units).toBe(3);
    }
    const it2 = mergeOwnerDays([d1, d2]).items!.find((r) => 'item_id' in r && r.item_id === 'IT_2')!;
    expect('weighed' in it2).toBe(false);
  });

  it('[07 v0.9.6 §20 Q07-1] one item over two sessions: costed + costed → costed, no recipe + no recipe → no_recipe, costed + no recipe → partial', () => {
    const [d1, d2] = twoSessions();
    const it = (id: string, status: 'costed' | 'partial' | 'no_recipe') => ({ item_id: id, line_kind: 'item' as const, category_id: 'C1', units: 1, sales_minor: 1_000, cost_minor: 0, uncosted_units: 0, status });
    d1.sums.items = [it('A', 'costed'), it('B', 'no_recipe'), it('C', 'costed')];
    d2.sums.items = [it('A', 'costed'), it('B', 'no_recipe'), it('C', 'no_recipe')];
    for (const docs of [[d1, d2], [d2, d1]]) {
      const m = mergeOwnerDays(docs).items!;
      expect(['A', 'B', 'C'].map((id) => m.find((r) => 'item_id' in r && r.item_id === id)!.status)).toEqual(['costed', 'no_recipe', 'partial']);
    }
  });

  it('[07 T6] the input order does not matter', () => {
    const [d1, d2] = twoSessions();
    expect(JSON.stringify(mergeOwnerDays([d2, d1]))).toBe(JSON.stringify(mergeOwnerDays([d1, d2])));
  });

  it('[07 T6] a 2-date range: per-date bars, no hourly series, average across days', () => {
    const a = dayDoc({ date: '2026-12-10', bills: 2 });
    const b = dayDoc({ date: '2026-12-11', bills: 4, hours: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 40_000] });
    const m = mergeOwnerDays([b, a]);
    expect(m.dates).toEqual(['2026-12-10', '2026-12-11']);
    expect(m.money!.hours).toBeNull();
    expect(m.money!.by_date).toEqual([
      { business_date: '2026-12-10', sales_minor: 30_000, bills: 2 },
      { business_date: '2026-12-11', sales_minor: 40_000, bills: 4 },
    ]);
    expect(m.money!.bills_average_minor).toBe(Math.round(70_000 / 6));
    expect(m.money!.average_across_days).toBe(true);
  });

  it('[07 T6] live comes from the open session only; utc_offset_ms from the newest', () => {
    const closed = dayDoc({ date: DATE, id: 'S1', seq: 10 });
    const open = dayDoc({ date: DATE, id: 'S2', seq: 20, closed: false });
    open.meta.utc_offset_ms = 4 * 3_600_000;
    open.live!.to_verify = { count: 1, value_minor: 500, oldest_at: at(DATE, 14) };
    const m = mergeOwnerDays([closed, open]);
    expect(m.live).toEqual(open.live);
    expect(m.open_business_day_id).toBe('S2');
    expect(m.utc_offset_ms).toBe(4 * 3_600_000);
  });

  it('[07 T6] evidence and shifts are capped at 200 rows, newest first', () => {
    const docs = [1, 2, 3].map((n) => {
      const d = dayDoc({ date: DATE, id: `S${n}`, seq: n });
      d.sums.evidence.discount = Array.from({ length: 80 }, (_, i) => ({ at: n * 1_000 + i, ref: `bill:B${n}_${i}`, label: 'x', value_minor: 1, requester_id: null, approver_id: null, reason_code: null }));
      return d;
    });
    const m = mergeOwnerDays(docs);
    expect(m.evidence!.discount).toHaveLength(200);
    expect(m.evidence!.discount[0]!.ref).toBe('bill:B3_79');
  });

  it('[07 T6] an older schema_version doc is accepted; a section it lacks shows "—" (null)', () => {
    const v1 = dayDoc({ date: DATE, id: 'S2', seq: 20 });
    const old = dayDoc({ date: DATE, id: 'S1', seq: 10 }) as OwnerDayAnyVersion;
    old.schema_version = 0;
    delete old.sums.items;
    delete old.sums.waste;
    const m = mergeOwnerDays([v1, old]);
    expect(m.items).toBeNull();
    expect(m.waste).toBeNull();
    expect(m.money!.sales_minor).toBe(60_000);
    expect(m.sessions.map((s) => s.schema_version)).toEqual([1, 0]);
  });

  it('[07 T6] record keys never touch the prototype', () => {
    const d = dayDoc({ date: DATE });
    d.sums.waste.by_reason = JSON.parse('{"__proto__": 5}') as Record<string, number>;
    const m = mergeOwnerDays([d, dayDoc({ date: DATE, id: 'S9', seq: 1 })]);
    expect(Object.getPrototypeOf(m.waste!.by_reason)).toBeNull();
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('[07 T6] no docs is refused', () => {
    expect(() => mergeOwnerDays([])).toThrow();
  });
});

// ⚠️ 07 v0.9.13 FB-O1: the split sums only when every merged day carries it — never a guessed split
describe('[07 v0.9.13 FB-O1] merged money.fiscal', () => {
  const F = { authority: 'PRA', sent_gross_minor: 30_000, sent_tax_minor: 4_800, system_only_gross_minor: 10_000, system_only_tax_minor: 1_600, sent_later_gross_minor: 0, sent_later_tax_minor: 0 };
  it('two days with the split → summed; one day without it → null', () => {
    const [d1, d2] = twoSessions();
    d1.sums.money.fiscal = { ...F };
    d2.sums.money.fiscal = { ...F, sent_later_gross_minor: 5_000, sent_later_tax_minor: 800 };
    expect(mergeOwnerDays([d1, d2]).money!.fiscal).toEqual({ authority: 'PRA', sent_gross_minor: 60_000, sent_tax_minor: 9_600, system_only_gross_minor: 20_000, system_only_tax_minor: 3_200, sent_later_gross_minor: 5_000, sent_later_tax_minor: 800 });
    delete d2.sums.money.fiscal;
    expect(mergeOwnerDays([d1, d2]).money!.fiscal).toBeNull();
  });
});
