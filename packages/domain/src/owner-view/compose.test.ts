import { describe, expect, it } from 'vitest';
import { baselineFor, branchCard, cloudComposeNow, composeBranches, composeOwnerView } from './compose.js';
import { mergeOwnerDays } from './merge.js';
import { MIN, at, dayDoc } from './owner-day.fixture.js';
import type { OwnerComposeOptions, OwnerDay, OwnerNames } from './types.js';

// 07 v0.9.2 §3.6 compose and baseline; T29 (compose part), T30 (compose part), plan 3.2 / 3.3.

const NAMES: OwnerNames = { staff: { ST_A: 'Asma' }, items: {}, stock_items: {}, categories: {}, tables: {}, discount_reasons: {} };
const OPTS: OwnerComposeOptions = { earlier_hub: [], minor_per_unit: 100 };
const FRI = '2026-12-11'; // a Friday
const PREV_FRIS = ['2026-11-13', '2026-11-20', '2026-11-27', '2026-12-04'];
/** Baseline days: 10 000 in each local hour 12..15 (Sales 40 000). */
const BASE_HOURS = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 10_000, 10_000, 10_000, 10_000];
const baseDocs = (dates = PREV_FRIS): OwnerDay[] => dates.map((date) => dayDoc({ date, hours: BASE_HOURS }));

describe('[07 §3.6] baseline (OQ-4, A7)', () => {
  it.each([
    [0, []],
    [1, PREV_FRIS.slice(-1)],
    [2, PREV_FRIS.slice(-2)],
    [4, PREV_FRIS],
  ])('[07 T30] %i usable dates → n and the dates used (ascending)', (n, dates) => {
    const b = baselineFor(FRI, 5, baseDocs(dates)).baseline;
    expect(b).toEqual({ business_date: FRI, weekday: 5, dates, n });
  });

  it('[07 §3.6] at most the previous 4; other weekdays, later dates and dates with an open session are skipped', () => {
    const pool = [
      ...baseDocs(['2026-11-06', ...PREV_FRIS]),
      dayDoc({ date: '2026-12-10' }), // a Thursday
      dayDoc({ date: '2026-12-18' }), // a later Friday
      dayDoc({ date: '2026-12-04', id: 'OPEN2', seq: 99, closed: false }), // 4 Dec has an open session → skipped
    ];
    expect(baselineFor(FRI, 5, pool).baseline.dates).toEqual(['2026-11-06', '2026-11-13', '2026-11-20', '2026-11-27']);
  });

  it('[07 §3.6] fewer than 2 dates → every usual is null ("Not enough history yet")', () => {
    const v = composeOwnerView(mergeOwnerDays([dayDoc({ date: FRI })]), baseDocs(PREV_FRIS.slice(-1)), NAMES, at(FRI, 23, 30), OPTS);
    expect(v.home.baseline.n).toBe(1);
    expect(v.home.sales_usual.usual_minor).toBeNull();
    expect(v.home.leak_usual_minor).toBeNull();
    expect(v.home.so_far!.usual_hours).toBeNull();
    expect(v.leaks.kinds!.every((k) => k.usual_minor === null)).toBe(true);
  });
});

describe('[07 T29] clock-time usual (A3, G-3)', () => {
  const open = () => dayDoc({ date: FRI, id: 'TODAY', closed: false, hours: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5_000, 6_000, 1_000] });

  it('[07 T29] at 14:41 on a +05:00 hub: m = 41, label 2:30 PM', () => {
    const v = composeOwnerView(mergeOwnerDays([open()]), baseDocs(), NAMES, at(FRI, 14, 41), OPTS);
    // Σ hours[0..13] + hours[14] × 41/60 = 20 000 + 10 000 × 41/60 = 26 833.33 → 26 833
    expect(v.home.sales_usual).toEqual({ at: { kind: 'clock', label_minute: 14 * 60 + 30 }, usual_minor: 26_833 });
    expect(v.home.so_far!.now_hour).toBe(14);
    expect(v.home.so_far!.usual_hours).toEqual(BASE_HOURS);
    expect(v.home.baseline).toEqual({ weekday: 5, dates: PREV_FRIS, n: 4 });
  });

  it('[07 T29] a closed day compares whole day with whole day', () => {
    const v = composeOwnerView(mergeOwnerDays([dayDoc({ date: FRI })]), baseDocs(), NAMES, at(FRI, 14, 41), OPTS);
    expect(v.home.sales_usual).toEqual({ at: { kind: 'whole_day' }, usual_minor: 40_000 });
    expect(v.home.so_far!.now_hour).toBeNull();
  });

  it('[07 T29] a session past midnight keeps counting (25:10 → label 1:00 AM, H = 25)', () => {
    const v = composeOwnerView(mergeOwnerDays([open()]), baseDocs(), NAMES, at(FRI, 25, 10), OPTS);
    expect(v.home.sales_usual.at).toEqual({ kind: 'clock', label_minute: 60 });
    expect(v.home.sales_usual.usual_minor).toBe(40_000);
    expect(v.home.so_far!.now_hour).toBe(25);
  });

  it('[07 T29] two sessions on one date sum by index', () => {
    const d1 = dayDoc({ date: FRI, id: 'S1', seq: 1, hours: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1_000] });
    const d2 = dayDoc({ date: FRI, id: 'S2', seq: 2, hours: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2_000, 3_000] });
    const v = composeOwnerView(mergeOwnerDays([d1, d2]), [], NAMES, at(FRI, 23), OPTS);
    expect(v.sales.by_hour!.hours.slice(12).map((h) => h.sales_minor)).toEqual([3_000, 3_000]);
  });

  it('[07 T29] the cloud gives the same answer as the hub (N-4: hub-clock now)', () => {
    const hubNow = at(FRI, 14, 41);
    // A hub clock 10 min behind: its last push said hub_time = hubNow − 3 min, sent at cloud time C − 3 min.
    const cloudNow = hubNow + 10 * MIN;
    const now = cloudComposeNow(hubNow - 3 * MIN, cloudNow - 3 * MIN, cloudNow);
    expect(now).toBe(hubNow);
    const docs = [open()];
    const hub = composeOwnerView(mergeOwnerDays(docs), baseDocs(), NAMES, hubNow, OPTS);
    const cloud = composeOwnerView(mergeOwnerDays(docs), baseDocs(), NAMES, now, OPTS);
    expect(JSON.stringify(cloud)).toBe(JSON.stringify(hub));
  });
});

describe('[07 §3.6] compose views', () => {
  it('[07 T30] per-kind whole-day usual (G-10) and the total leakage usual', () => {
    const pool = baseDocs();
    pool.forEach((d, i) => {
      d.sums.leaks.void.value_minor = 1_000 * (i + 1); // 1 000, 2 000, 3 000, 4 000 → mean 2 500
      d.sums.leaks.discount.value_minor = 500;
    });
    const today = dayDoc({ date: FRI });
    today.sums.leaks.void.value_minor = 4_000;
    const v = composeOwnerView(mergeOwnerDays([today]), pool, NAMES, at(FRI, 23), OPTS);
    expect(v.leaks.kinds!.find((k) => k.kind === 'void')!.usual_minor).toBe(2_500);
    expect(v.leaks.kinds!.find((k) => k.kind === 'discount')!.usual_minor).toBe(500);
    expect(v.leaks.kinds!.find((k) => k.kind === 'waste')!.usual_minor).toBe(0);
    expect(v.leaks.total_minor).toBe(4_000);
    expect(v.leaks.total_usual_minor).toBe(3_000);
    expect(v.home.leak_usual_minor).toBe(3_000);
    expect(v.leaks.baselines).toEqual([{ business_date: FRI, weekday: 5, dates: PREV_FRIS, n: 4 }]);
  });

  it('[07 §3.6] a range: per-date bars with each date its own usual; no hourly series; average across days', () => {
    const thu = '2026-12-10';
    const pool = [...baseDocs(), ...['2026-11-26', '2026-12-03'].map((date) => dayDoc({ date, hours: [7_000] }))];
    const v = composeOwnerView(mergeOwnerDays([dayDoc({ date: thu }), dayDoc({ date: FRI })]), pool, NAMES, at(FRI, 23), OPTS);
    expect(v.sales.by_hour).toBeNull();
    expect(v.sales.money!.average_across_days).toBe(true);
    expect(v.sales.by_date.map((d) => [d.business_date, d.usual_minor, d.baseline.n])).toEqual([
      [thu, 7_000, 2],
      [FRI, 40_000, 4],
    ]);
    expect(v.leaks.baselines.map((b) => b.business_date)).toEqual([thu, FRI]);
  });

  it('[07 v0.9.6 §20 Q07-1] a category carries Food cost\'s status over its items: all costed → costed, all no recipe → no_recipe, mixed → partial (QA 8 Dec / 13 Dec)', () => {
    const d = dayDoc({ date: FRI });
    const row = (item_id: string, category_id: string, status: 'costed' | 'partial' | 'no_recipe') => ({ item_id, line_kind: 'item' as const, category_id, units: 1, sales_minor: 1_000, cost_minor: status === 'costed' ? 400 : 0, uncosted_units: 0, status });
    d.sums.items = [
      row('FISH', 'C_MAIN', 'no_recipe'), // 8 Dec: Fried Fish, Karahi … "No recipe", cost 0 (was 100 %)
      row('KARAHI', 'C_MAIN', 'no_recipe'),
      row('DAAL', 'C_VEG', 'no_recipe'), // 13 Dec: Daal Mash "No recipe · Menu cost Rs 0"
      row('NAAN', 'C_VEG', 'partial'), // 13 Dec: Naan "Partial"
      row('TEA', 'C_DRINK', 'costed'),
    ];
    const v = composeOwnerView(mergeOwnerDays([d]), [], NAMES, at(FRI, 23), OPTS);
    expect(v.sales.categories!.map((c) => [c.category_id, c.status])).toEqual([
      ['C_MAIN', 'no_recipe'],
      ['C_VEG', 'partial'],
      ['C_DRINK', 'costed'],
    ]);
  });

  it('[07 §3.6] categories sum the items; names union with the input names winning', () => {
    const d = dayDoc({ date: FRI });
    d.meta.names.staff = { ST_A: 'Old', ST_B: 'Bilal' };
    d.sums.items = [
      { item_id: 'I1', line_kind: 'item', category_id: 'C1', units: 1, sales_minor: 100, cost_minor: 40, uncosted_units: 0, status: 'costed' },
      { item_id: 'I2', line_kind: 'item', category_id: 'C1', units: 2, sales_minor: 200, cost_minor: 0, uncosted_units: 2, status: 'partial' },
      { deal_id: 'D3', line_kind: 'deal', category_id: null, units: 1, sales_minor: 50, cost_minor: 10, uncosted_units: 0, status: 'costed' },
    ];
    const v = composeOwnerView(mergeOwnerDays([d]), [], NAMES, at(FRI, 23), OPTS);
    expect(v.sales.categories).toEqual([
      { category_id: 'C1', units: 3, sales_minor: 300, cost_minor: 40, uncosted_units: 2, status: 'partial' },
      { category_id: null, units: 1, sales_minor: 50, cost_minor: 10, uncosted_units: 0, status: 'costed' },
    ]);
    expect(v.home.names.staff).toEqual({ ST_A: 'Asma', ST_B: 'Bilal' });
  });

  it('[02q X-10a] orders from phones: summed over the days that had any; a range without one says nothing', () => {
    const a = dayDoc({ date: FRI, id: 'S1', seq: 1 });
    const b = dayDoc({ date: FRI, id: 'S2', seq: 2, closed: false });
    const qr = () => composeOwnerView(mergeOwnerDays([b, a]), [], NAMES, at(FRI, 23), OPTS).sales.qr;
    expect(qr()).toBeNull();
    a.sums.qr = { rounds: 4, sales_minor: 90_000 };
    expect(qr()).toEqual({ rounds: 4, sales_minor: 90_000 });
    b.sums.qr = { rounds: 1, sales_minor: 10_000 };
    expect(qr()).toEqual({ rounds: 5, sales_minor: 100_000 });
    // X-10: the pairs of all days together, best sellers first
    const pair = (item_id: string, shown: number, units: number, sales_minor: number) => ({ from_item_id: 'KARAHI', item_id, shown, units, sales_minor });
    a.sums.qr = { ...a.sums.qr, suggestions: [pair('RAITA', 10, 2, 2_000), pair('ROTI', 5, 4, 16_000)] };
    b.sums.qr = { ...b.sums.qr, suggestions: [pair('RAITA', 30, 9, 18_000)] };
    expect(qr()!.suggestions).toEqual([pair('RAITA', 40, 11, 20_000), pair('ROTI', 5, 4, 16_000)]);
  });

  it('[Q07-1, Q07-9] items_meta: Food cost coverage weighted by revenue over the docs, unreliable below 95 %, open units summed', () => {
    const a = dayDoc({ date: FRI, id: 'S1', seq: 1 });
    a.sums.items_meta = { coverage_bp: 9_000, revenue_minor: 30_000, open_units: 0 };
    const b = dayDoc({ date: FRI, id: 'S2', seq: 2, closed: false });
    b.sums.items_meta = { coverage_bp: 10_000, revenue_minor: 10_000, open_units: 3 };
    const v = composeOwnerView(mergeOwnerDays([b, a]), [], NAMES, at(FRI, 23), OPTS);
    // (9 000 × 30 000 + 10 000 × 10 000) / 40 000 = 9 250
    expect(v.sales.items_coverage).toEqual({ coverage_bp: 9_250, unreliable: true });
    expect(v.sales.items_open_units).toBe(3);
    // one doc: exactly Food cost's figure; at 95 % the note is not shown (Food cost's UNRELIABLE_BELOW_BP)
    a.sums.items_meta = { coverage_bp: 9_500, revenue_minor: 30_000, open_units: 0 };
    const one = composeOwnerView(mergeOwnerDays([a]), [], NAMES, at(FRI, 23), OPTS);
    expect(one.sales.items_coverage).toEqual({ coverage_bp: 9_500, unreliable: false });
    expect(one.sales.items_open_units).toBe(0);
    // no revenue → fully covered, as Food cost
    a.sums.items_meta = { coverage_bp: 10_000, revenue_minor: 0, open_units: 0 };
    expect(composeOwnerView(mergeOwnerDays([a]), [], NAMES, at(FRI, 23), OPTS).sales.items_coverage).toEqual({ coverage_bp: 10_000, unreliable: false });
    // a doc without it (an older hub) → unknown, never a guess
    delete b.sums.items_meta;
    a.sums.items_meta = { coverage_bp: 9_000, revenue_minor: 30_000, open_units: 0 };
    const old = composeOwnerView(mergeOwnerDays([b, a]), [], NAMES, at(FRI, 23), OPTS);
    expect(old.sales.items_coverage).toBeNull();
    expect(old.sales.items_open_units).toBeNull();
  });

  it('[07 §3.6] a missing section shows "—" (null), not 0', () => {
    const d = dayDoc({ date: FRI }) as unknown as { sums: Partial<OwnerDay['sums']>; schema_version: number };
    d.schema_version = 0;
    delete d.sums.leaks;
    delete d.sums.items;
    const v = composeOwnerView(mergeOwnerDays([d as never]), [], NAMES, at(FRI, 23), OPTS);
    expect(v.home.leak_total_minor).toBeNull();
    expect(v.leaks.kinds).toBeNull();
    expect(v.sales.items).toBeNull();
    expect(v.sales.categories).toBeNull();
  });

  it('[07 T30] open now: Σ due, bills, too long, fiscal with acked (A6, G-11)', () => {
    const d = dayDoc({ date: FRI, closed: false });
    d.live!.flag_minutes = 45;
    d.live!.fiscal = { pending: 2, acked: 30, rejected: 0 };
    d.live!.open_bills = [
      { kind: 'bill', ref: 'bill:B1', label: 'Table T4', opened_at: at(FRI, 13), due_minor: 4_000 },
      { kind: 'no_bill', ref: 'seating:S1', label: 'Table T5', opened_at: at(FRI, 13, 50), due_minor: 1_500 },
    ];
    const v = composeOwnerView(mergeOwnerDays([d]), [], NAMES, at(FRI, 14), OPTS);
    expect(v.home.open_now).toEqual({ due_minor: 5_500, bills: 2, too_long: 1, fiscal: { pending: 2, acked: 30, rejected: 0 } });
    expect(v.home.open_bills.map((b) => [b.ref, b.minutes, b.too_long])).toEqual([
      ['bill:B1', 60, true],
      ['seating:S1', 10, false],
    ]);
    d.live!.fiscal = null; // QA1 MINOR: no fiscal adapter → no fiscal row
    expect(composeOwnerView(mergeOwnerDays([d]), [], NAMES, at(FRI, 14), OPTS).home.open_now?.fiscal).toBeNull();
  });

  it('[07 §3.6] earlier hub: live dropped, "Not closed (earlier hub)", no live-only rules', () => {
    const d = dayDoc({ date: FRI, id: 'OLD', closed: false });
    d.live!.to_verify = { count: 2, value_minor: 900, oldest_at: at(FRI, 10) };
    d.live!.fiscal = { ...d.live!.fiscal!, rejected: 1 };
    d.live!.open_bills = [{ kind: 'bill', ref: 'bill:B1', label: 'Table T4', opened_at: at(FRI, 9), due_minor: 100 }];
    const v = composeOwnerView(mergeOwnerDays([d]), [], NAMES, at(FRI, 23), { ...OPTS, earlier_hub: ['OLD'] });
    expect(v.home.open).toBe(false);
    expect(v.home.earlier_hub).toEqual(['OLD']);
    expect(v.home.not_closed_earlier_hub).toEqual(['OLD']);
    expect(v.home.open_now).toBeNull();
    expect(v.home.open_bills).toEqual([]);
    expect(v.leaks.to_verify).toBeNull();
    expect(v.home.rules.rows.map((r) => r.id)).toEqual([]);
    expect(v.home.sales_usual.at).toEqual({ kind: 'whole_day' });
  });
});

describe('[07 T30] yesterday (G-8)', () => {
  const prev = () => {
    const y = dayDoc({ date: '2026-12-10', id: 'YDAY', hours: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 50_000] });
    y.sums.cash.shifts = [{ shift_id: 'SH1', staff_id: 'ST_A', opened_at: 1, closed_at: 2, expected_minor: 0, counted_minor: -60_000, variance_minor: -60_000, state: null, reason_code: null, not_received_minor: 0 }];
    y.sums.leaks.void.value_minor = 700;
    return y;
  };
  const today = (bills: number) => dayDoc({ date: FRI, id: 'TODAY', closed: false, opened_at: at(FRI, 9), bills });
  const opts = { ...OPTS, previous_date: [prev()] };

  it('[07 T30] shows while the open session is < 60 min old', () => {
    const v = composeOwnerView(mergeOwnerDays([today(50)]), [], NAMES, at(FRI, 9, 59), opts);
    expect(v.home.yesterday).toEqual({
      business_date: '2026-12-10',
      weekday: 4,
      sessions: [{ business_day_id: 'YDAY', z_no: 1 }],
      sales_minor: 50_000,
      bills: 1,
      usual_minor: null,
      baseline: { weekday: 4, dates: [], n: 0 },
      leak_minor: 700,
      rules_n: 1,
    });
  });

  it('[07 T30] shows while the open session has < 10 bills', () => {
    expect(composeOwnerView(mergeOwnerDays([today(9)]), [], NAMES, at(FRI, 15), opts).home.yesterday).not.toBeNull();
  });

  it('[07 T30] hidden at 60 min with 10 bills, for a closed session, and without a previous doc', () => {
    expect(composeOwnerView(mergeOwnerDays([today(10)]), [], NAMES, at(FRI, 10), opts).home.yesterday).toBeNull();
    expect(composeOwnerView(mergeOwnerDays([dayDoc({ date: FRI, bills: 1 })]), [], NAMES, at(FRI, 9, 10), opts).home.yesterday).toBeNull();
    expect(composeOwnerView(mergeOwnerDays([today(1)]), [], NAMES, at(FRI, 9, 10), OPTS).home.yesterday).toBeNull();
  });

  it('[Q07-50, v0.9.4 §8] the previous business date merged (both its sessions), never a session of the date shown', () => {
    const second = dayDoc({ date: '2026-12-10', id: 'YDAY2', seq: 20261211, hours: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5_000] });
    second.meta.z_no = 2;
    const sameDay = dayDoc({ date: FRI, id: 'EARLIER_TODAY' }); // a session of the date shown: never Yesterday
    const y = composeOwnerView(mergeOwnerDays([today(1)]), [], NAMES, at(FRI, 9, 10), { ...OPTS, previous_date: [prev(), second, sameDay] }).home.yesterday!;
    expect(y).toMatchObject({ business_date: '2026-12-10', weekday: 4, sales_minor: 55_000, bills: 2 });
    expect(y.sessions).toEqual([
      { business_day_id: 'YDAY2', z_no: 2 }, // newest first, as head.sessions
      { business_day_id: 'YDAY', z_no: 1 },
    ]);
  });

  it('[07 T30] its usual comes from its own weekday in the baseline docs', () => {
    const pool = ['2026-11-26', '2026-12-03'].map((date) => dayDoc({ date, hours: [20_000] }));
    expect(composeOwnerView(mergeOwnerDays([today(1)]), pool, NAMES, at(FRI, 9, 10), opts).home.yesterday!.usual_minor).toBe(20_000);
  });
});

describe('[07 v0.9.3 §6.1] owner-home pool with both weekdays (G-8)', () => {
  it('[07 T30] one pool holding today\'s and yesterday\'s weekday baselines fills both usuals, each from its own weekday', () => {
    const yday = dayDoc({ date: '2026-12-10', id: 'YDAY', hours: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 50_000] });
    yday.sums.leaks.discount.value_minor = 1;
    const thursdays = ['2026-11-19', '2026-11-26', '2026-12-03'].map((date, i) => {
      const d = dayDoc({ date, hours: [10_000 * (i + 1)] }); // 10 000, 20 000, 30 000 → mean 20 000
      d.sums.leaks.discount.value_minor = 999_999_999; // would wreck Friday's usual if mixed in
      return d;
    });
    // As the read returns it: Friday baseline + yesterday's doc + Thursday baseline, in no order (≤ 10 docs).
    const pool = [thursdays[1]!, ...baseDocs(), yday, thursdays[0]!, thursdays[2]!];
    const today = dayDoc({ date: FRI, id: 'TODAY', closed: false, opened_at: at(FRI, 9), bills: 1 });
    const home = composeOwnerView(mergeOwnerDays([today]), pool, NAMES, at(FRI, 9, 10), { ...OPTS, previous_date: [yday] }).home;
    expect(home.baseline).toEqual({ weekday: 5, dates: PREV_FRIS, n: 4 });
    expect(home.sales_usual.usual_minor).toBe(0); // 9:10 on the Fridays: nothing sold before noon
    expect(home.leak_usual_minor).toBe(0);
    expect(home.yesterday).toMatchObject({ sessions: [{ business_day_id: 'YDAY' }], sales_minor: 50_000, usual_minor: 20_000, baseline: { weekday: 4, n: 3 } });
  });
});

describe('[07 §6.3] All branches (D22)', () => {
  it('[07 §6.3] cards plus a combined total; a branch with no session; no ranking', () => {
    const a = composeOwnerView(mergeOwnerDays([dayDoc({ date: FRI })]), baseDocs(), NAMES, at(FRI, 23), OPTS).home;
    const cards = [branchCard('BR_1', FRI, a, 5), branchCard('BR_2', FRI, null, 5)];
    expect(cards[1]).toMatchObject({ branch_id: 'BR_2', business_day_id: null, sales_minor: null, baseline: { weekday: 5, dates: [], n: 0 } });
    const v = composeBranches(FRI, cards);
    expect(v.cards.map((c) => c.branch_id)).toEqual(['BR_1', 'BR_2']);
    expect(v.total).toEqual({ sales_minor: 30_000, sales_usual_minor: 40_000, leak_total_minor: 0, rules_n: 0 });
    expect(cards[0]!.baseline.dates).toEqual(PREV_FRIS);
  });

  it('[07 §6.3 D-3] each card carries its doc meta utc_offset_ms (the client never assumes a zone); null without a session', () => {
    const d = dayDoc({ date: FRI });
    d.meta.utc_offset_ms = -3.5 * 3_600_000;
    const a = composeOwnerView(mergeOwnerDays([d]), [], NAMES, at(FRI, 23), OPTS).home;
    expect(branchCard('BR_1', FRI, a, 5).utc_offset_ms).toBe(-3.5 * 3_600_000);
    expect(branchCard('BR_2', FRI, null, 5).utc_offset_ms).toBeNull();
  });

  it('[07 §6.3] the combined usual is null when a branch with a session has none', () => {
    const a = composeOwnerView(mergeOwnerDays([dayDoc({ date: FRI })]), baseDocs(), NAMES, at(FRI, 23), OPTS).home;
    const b = composeOwnerView(mergeOwnerDays([dayDoc({ date: FRI })]), [], NAMES, at(FRI, 23), OPTS).home;
    expect(composeBranches(FRI, [branchCard('BR_1', FRI, a, 5), branchCard('BR_2', FRI, b, 5)]).total.sales_usual_minor).toBeNull();
  });
});


describe('[Q07-44, v0.9.4 §3.6] "as of" is the data time; not_live_since', () => {
  const C = at(FRI, 20);
  const fresh = { cloud_now: C, last_push_at: C - 30_000, last_hub_time: C - 30_000, open_business_day_id: null as string | null, open_as_of: null as number | null, hub_last_seen_at: C - 30_000, needs_reset: false, stale_hub_seen_at: null };

  it('an open session: as_of = opts.open_as_of (hub: its build time; cloud: open_as_of), never now', () => {
    const open = dayDoc({ date: FRI, closed: false });
    const v = composeOwnerView(mergeOwnerDays([open]), [], NAMES, C, { ...OPTS, open_as_of: C - 90_000 });
    for (const view of [v.home, v.sales, v.leaks]) expect(view.as_of).toBe(C - 90_000);
    expect(v.home.now).toBe(C);
  });

  it('closed sessions only: as_of = the latest close; an open session from an earlier hub does not count', () => {
    const closed = dayDoc({ date: FRI, seq: 1 });
    const v = composeOwnerView(mergeOwnerDays([closed]), [], NAMES, C, { ...OPTS, open_as_of: C - 1 });
    expect(v.home.as_of).toBe(closed.meta.closed_at);
    const old = dayDoc({ date: FRI, seq: 2, closed: false });
    const w = composeOwnerView(mergeOwnerDays([closed, old]), [], NAMES, C, { ...OPTS, earlier_hub: [old.meta.business_day_id], open_as_of: C - 1 });
    expect(w.home.as_of).toBe(closed.meta.closed_at);
  });

  it('no closed session and no live open one → as_of null', () => {
    const old = dayDoc({ date: FRI, closed: false });
    expect(composeOwnerView(mergeOwnerDays([old]), [], NAMES, C, { ...OPTS, earlier_hub: [old.meta.business_day_id] }).home.as_of).toBeNull();
  });

  it('not_live_since = last_push_at while E15′ fires, else null; the All-branches card carries as_of and not_live_since', () => {
    const open = dayDoc({ date: FRI, closed: false });
    const id = open.meta.business_day_id;
    const live = composeOwnerView(mergeOwnerDays([open]), [], NAMES, C, { ...OPTS, open_as_of: C - 30_000, sync: { ...fresh, open_business_day_id: id, open_as_of: C - 30_000 } });
    expect(live.home.not_live_since).toBeNull();
    const late = composeOwnerView(mergeOwnerDays([open]), [], NAMES, C, { ...OPTS, open_as_of: C - 600_000, sync: { ...fresh, last_push_at: C - 600_000, open_business_day_id: id, open_as_of: C - 600_000 } });
    expect([late.home.not_live, late.home.not_live_since]).toEqual(['data_delayed', C - 600_000]);
    expect(late.sales.not_live_since).toBe(C - 600_000);
    const card = branchCard('BR_1', FRI, late.home, 5);
    expect([card.as_of, card.not_live_since]).toEqual([C - 600_000, C - 600_000]);
    expect([branchCard('BR_2', FRI, null, 5).as_of, branchCard('BR_2', FRI, null, 5).not_live_since]).toEqual([null, null]);
  });
});

describe('[07 v0.9.5 §19, E15′] "needs a Reset" scope', () => {
  const C = at(FRI, 20);
  const sync = { cloud_now: C, last_push_at: C - 30_000, last_hub_time: C - 30_000, open_business_day_id: null as string | null, open_as_of: null as number | null, hub_last_seen_at: C - 30_000, needs_reset: true, stale_hub_seen_at: null };

  it('a closed past day: every view says needs_reset; its figures and as_of stay as accepted', () => {
    const closed = dayDoc({ date: FRI, seq: 1 });
    const plain = composeOwnerView(mergeOwnerDays([closed]), [], NAMES, C, OPTS);
    const reset = composeOwnerView(mergeOwnerDays([closed]), [], NAMES, C, { ...OPTS, sync });
    for (const view of [reset.home, reset.sales, reset.leaks]) expect(view.not_live).toBe('needs_reset');
    expect(reset.home.money).toEqual(plain.home.money);
    expect(reset.sales.as_of).toBe(closed.meta.closed_at);
    expect(branchCard('BR_1', FRI, reset.home, 5).not_live).toBe('needs_reset');
    expect(reset.home.rules.rows.filter((r) => r.id === 'E15')).toHaveLength(1);
  });
});

describe('[Q07-41, v0.9.4 §3.6] a usual of Rs 0 from 2 or more dates is a usual, not "Not enough history"', () => {
  it('leak usuals (total, per kind, Home) are 0, not null; sales usual 0 too', () => {
    const pool = baseDocs(PREV_FRIS.slice(1)); // 3 dates
    pool.forEach((d) => {
      d.sums.money.sales_minor = 0;
      d.sums.money.hours = [];
    });
    const today = dayDoc({ date: FRI });
    today.sums.leaks.cash_short.value_minor = 500;
    const v = composeOwnerView(mergeOwnerDays([today]), pool, NAMES, at(FRI, 23), OPTS);
    expect(v.leaks.baselines[0]!.n).toBe(3);
    expect(v.leaks.total_usual_minor).toBe(0);
    expect(v.leaks.kinds!.every((k) => k.usual_minor === 0)).toBe(true);
    expect(v.home.leak_usual_minor).toBe(0);
    expect(v.home.sales_usual.usual_minor).toBe(0);
  });
});

describe('[Q07-5, Q07-26, v0.9.4 §8] Home scope: the whole date, or the picked session alone', () => {
  const pool = () => baseDocs().map((d) => Object.assign(d, { sums: { ...d.sums, leaks: { ...d.sums.leaks, void: { ...d.sums.leaks.void, value_minor: 1_000 } } } }));
  it('default: scope "date" with its usuals', () => {
    const h = composeOwnerView(mergeOwnerDays([dayDoc({ date: FRI })]), pool(), NAMES, at(FRI, 23), OPTS).home;
    expect(h.scope).toBe('date');
    expect([h.sales_usual.usual_minor, h.leak_usual_minor]).toEqual([40_000, 1_000]);
  });

  it('a picked session on a date with 2 sessions: scope "session", no usual comparison (sales, leakage, hours, discount rule)', () => {
    const h = composeOwnerView(mergeOwnerDays([dayDoc({ date: FRI, id: 'DR30' })]), pool(), NAMES, at(FRI, 23), { ...OPTS, session_only: { date_sessions: 2 } }).home;
    expect(h.scope).toBe('session');
    expect([h.sales_usual.usual_minor, h.leak_usual_minor, h.so_far!.usual_hours]).toEqual([null, null, null]);
    expect(h.baseline.n).toBe(4); // the dates are still named
  });

  it('a picked session alone on its date keeps the usual', () => {
    const h = composeOwnerView(mergeOwnerDays([dayDoc({ date: FRI })]), pool(), NAMES, at(FRI, 23), { ...OPTS, session_only: { date_sessions: 1 } }).home;
    expect(h.scope).toBe('session');
    expect(h.sales_usual.usual_minor).toBe(40_000);
  });
});

describe('[Q07-42] All-branches card: open', () => {
  it('true for a live open session, false for a closed day and without a session', () => {
    const live = composeOwnerView(mergeOwnerDays([dayDoc({ date: FRI, closed: false })]), [], NAMES, at(FRI, 15), OPTS).home;
    const closed = composeOwnerView(mergeOwnerDays([dayDoc({ date: FRI })]), [], NAMES, at(FRI, 23), OPTS).home;
    expect(branchCard('BR_1', FRI, live, 5).open).toBe(true);
    expect(branchCard('BR_1', FRI, closed, 5).open).toBe(false);
    expect(branchCard('BR_2', FRI, null, 5).open).toBe(false);
  });
});

describe('[v0.9.6 Q07-57, Q07-19] All-branches card: not_closed_earlier_hub, synced', () => {
  it('not_closed_earlier_hub: the shown session is from an earlier hub and never closed; synced = the cloud has a push from the branch', () => {
    const old = dayDoc({ date: FRI, closed: false });
    const unclosed = composeOwnerView(mergeOwnerDays([old]), [], NAMES, at(FRI, 23), { ...OPTS, earlier_hub: [old.meta.business_day_id] }).home;
    const closedOld = dayDoc({ date: FRI });
    const closed = composeOwnerView(mergeOwnerDays([closedOld]), [], NAMES, at(FRI, 23), { ...OPTS, earlier_hub: [closedOld.meta.business_day_id] }).home;
    expect(branchCard('BR_1', FRI, unclosed, 5, true)).toMatchObject({ earlier_hub: true, not_closed_earlier_hub: true, open: false, synced: true });
    expect(branchCard('BR_1', FRI, closed, 5, true)).toMatchObject({ earlier_hub: true, not_closed_earlier_hub: false });
    expect(branchCard('BR_2', FRI, null, 5, false)).toMatchObject({ not_closed_earlier_hub: false, synced: false });
    expect(branchCard('BR_2', FRI, null, 5, true).synced).toBe(true); // synced, no session on this date
  });
});
