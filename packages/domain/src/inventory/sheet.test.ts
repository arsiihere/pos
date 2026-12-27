import { describe, expect, it } from 'vitest';
import * as root from '../index';
import type { Explosion } from './costing';
import type { Fraction } from './conversions';
import { computeSheet, flagOf, flagSummary, sheetPeriod, varianceFlag, type SheetInputs, type SheetItem, type UsageFigures } from './sheet';

// 08 v1.4 Part D §10.1 tests 5, 6, 7 (pure; S13 with Dp-3, Dp-5, Dp-17, v1.0 n-e). `explode` is a stub of 08b
// `explodeStockItem` (the caller binds the real one to the snapshot applied at the close).

const fr = (num: bigint, den = 1n): Fraction => ({ num, den });
const Z = fr(0n);
const usage = (u: Partial<UsageFigures>): UsageFigures => ({ sold: Z, comp: Z, void_waste: Z, staff_meal: Z, sold_after_count: Z, used_after_count: Z, used_after_open: false, status: 'costed', ...u });

// per 1 unit of the cooked item: PAYE-COOKED (piece) = paye 125 g + ghee 10/3 g; biryani (plate) = rice 150 g + ghee 5/3 g
const RECIPES: Record<string, Record<string, Fraction>> = {
  'paye-cooked': { paye: fr(125n), ghee: fr(10n, 3n) },
  biryani: { rice: fr(150n), ghee: fr(5n, 3n) },
};
const stubExplode =
  (over: Record<string, Partial<Explosion>> = {}) =>
  (id: string, qty: bigint): Explosion => {
    const usageMap = new Map<string, Fraction>();
    for (const [k, v] of Object.entries(RECIPES[id] ?? {})) usageMap.set(k, { num: v.num * qty, den: v.den });
    return { usage: usageMap, status: 'costed', partial_items: new Set(), ...over[id] };
  };

const base = (over: Partial<SheetInputs> = {}): SheetInputs => ({
  business_day_id: 'bd-2',
  previous_business_day_id: 'bd-1',
  previous_sheet: {
    business_day_id: 'bd-1',
    items: [
      { stock_item_id: 'paye', stock_unit: 'g', closing: 500 },
      { stock_item_id: 'ghee', stock_unit: 'g', closing: 2_000 },
      { stock_item_id: 'rice', stock_unit: 'g', closing: 10_000 },
    ],
  },
  settings: { pct_bp: 300, value_minor: '50000' },
  coverage_bp: 10_000,
  a_items: [
    { stock_item_id: 'paye', stock_unit: 'g', received: 18_500, transfer_in: 0, user_waste_raw: 0, raw_count: { qty: 200, is_estimated: false }, unit_cost_micro: '180000000', unit_cost_source: 'mwa', moves_after_count: false },
    { stock_item_id: 'ghee', stock_unit: 'g', received: 0, transfer_in: 0, user_waste_raw: 0, raw_count: { qty: 1_500, is_estimated: false }, unit_cost_micro: '120000000', unit_cost_source: 'mwa', moves_after_count: false },
    { stock_item_id: 'rice', stock_unit: 'g', received: 5_000, transfer_in: 0, user_waste_raw: 100, raw_count: { qty: 8_000, is_estimated: false }, unit_cost_micro: '300000', unit_cost_source: 'menu', moves_after_count: false },
  ],
  cooked_counts: [
    { stock_item_id: 'paye-cooked', qty: 14, is_estimated: false },
    { stock_item_id: 'biryani', qty: 4, is_estimated: false },
  ],
  cooked_waste: [{ stock_item_id: 'biryani', qty: 1 }],
  excluded_cooked_ids: [],
  usage: new Map([
    ['paye', usage({ sold: fr(51_001n, 3n), comp: fr(1n, 3n), void_waste: fr(1n, 3n) })], // 17 000⅓ + ⅓ + ⅓
    ['ghee', usage({ sold: fr(400n), staff_meal: fr(20n) })],
    ['rice', usage({ sold: fr(6_000n), comp: fr(150n) })],
  ]),
  explode: stubExplode(),
  ...over,
});
const item = (items: readonly SheetItem[], id: string): SheetItem => {
  const found = items.find((i) => i.stock_item_id === id);
  expect(found, `sheet item ${id}`).toBeDefined();
  return found as SheetItem;
};
const reasonsOf = (inp: SheetInputs) => Object.fromEntries(computeSheet(inp).items.map((i) => [i.stock_item_id, i.unreliable_reasons]));

// one A-item "beef" with a 400 g loss on 10 000 g sold: +4 %, × 155 000 000 µ/g = +62 000 minor (Rs 620)
const beef = (over: Partial<SheetInputs> = {}, item: Partial<SheetInputs['a_items'][number]> = {}): SheetInputs =>
  base({
    previous_sheet: { business_day_id: 'bd-1', items: [{ stock_item_id: 'beef', stock_unit: 'g', closing: 5_000 }] },
    a_items: [{ stock_item_id: 'beef', stock_unit: 'g', received: 10_000, transfer_in: 0, user_waste_raw: 0, raw_count: { qty: 4_600, is_estimated: false }, unit_cost_micro: '155000000', unit_cost_source: 'mwa', moves_after_count: false, ...item }],
    cooked_counts: [],
    cooked_waste: [],
    usage: new Map([['beef', usage({ sold: fr(10_000n) })]]),
    ...over,
  });

describe('[08d §10.1] daily sheet formulas (packages/domain/src/inventory/sheet.ts)', () => {
  it('[08d #5] S13: actual, theoretical, variance qty / bp / value; cooked equivalents through explodeStockItem; one divRound per item; baseline', () => {
    const sheet = computeSheet(base());
    expect(sheet.period_business_day_ids).toEqual(['bd-2']);
    expect(sheet.baseline).toBe(false);
    // paye: closing = 200 raw + 14 PAYE-COOKED × 125 g; theoretical = divRound(17 000⅓ + ⅓ + ⅓) = 17 001 (not 17 000 + 0 + 0)
    expect(item(sheet.items, 'paye')).toEqual({
      stock_item_id: 'paye',
      stock_unit: 'g',
      opening: 500,
      received: 18_500,
      transfer_in: 0,
      user_waste: 0,
      closing: 1_950,
      closing_raw: 200,
      closing_cooked_equiv: 1_750,
      actual_usage: 17_050,
      sold: 17_000,
      comp: 0,
      void_waste: 0,
      staff_meal: 0,
      theoretical_usage: 17_001,
      sold_after_count_qty: 0,
      variance_qty: 49,
      variance_bp: 29, // 490 000 / 17 001 = 28.8
      variance_value_minor: '8820', // 49 × 180 000 000 / 10⁶
      unit_cost_micro: '180000000',
      unit_cost_source: 'mwa',
      cost_from: 'close',
      variance_flag: 'ok',
      flag: 'ok',
      unreliable_reasons: [],
      used_after_count_qty: 0,
    });
    // ghee from both cooked items: 14 × 10/3 + 4 × 5/3 = 160/3 = 53.3 → 53 once (rounded per cooked item: 47 + 7 = 54);
    // cooked waste: 1 biryani × 5/3 = 1.67 → 2; Staff meal (voided) 20 is usage
    expect(item(sheet.items, 'ghee')).toMatchObject({
      opening: 2_000,
      user_waste: 2,
      closing_raw: 1_500,
      closing_cooked_equiv: 53,
      closing: 1_553,
      actual_usage: 445,
      sold: 400,
      staff_meal: 20,
      theoretical_usage: 420,
      variance_qty: 25,
      variance_bp: 595, // 250 000 / 420 = 595.2
      variance_value_minor: '3000',
      variance_flag: 'ok', // pct passes, value does not
      flag: 'ok',
    });
    // rice from biryani plates: closing 8 000 + 4 × 150; user waste 100 raw + 1 × 150 cooked
    expect(item(sheet.items, 'rice')).toMatchObject({
      opening: 10_000,
      received: 5_000,
      user_waste: 250,
      closing: 8_600,
      closing_cooked_equiv: 600,
      actual_usage: 6_150,
      sold: 6_000,
      comp: 150,
      theoretical_usage: 6_150,
      variance_qty: 0,
      variance_bp: 0,
      variance_value_minor: '0',
      unit_cost_source: 'menu',
      variance_flag: 'ok',
    });
    expect(sheet.flag_summary).toEqual({ over: 0, under: 0, unreliable: 0, ok: 3 });

    // baseline: no previous sheet → opening, actual, variance null; reason baseline; the rest still computed
    const b = computeSheet(base({ previous_sheet: null, previous_business_day_id: null }));
    expect(b.baseline).toBe(true);
    expect(item(b.items, 'paye')).toMatchObject({
      opening: null,
      closing: 1_950,
      actual_usage: null,
      theoretical_usage: 17_001,
      variance_qty: null,
      variance_bp: null,
      variance_value_minor: null,
      variance_flag: null,
      flag: 'unreliable',
      unreliable_reasons: ['baseline'],
    });
    expect(b.flag_summary).toEqual({ over: 0, under: 0, unreliable: 3, ok: 0 });
    // an item missing from the previous sheet (its first sheet) is baseline on its own
    const noRice = base({ previous_sheet: { business_day_id: 'bd-1', items: [{ stock_item_id: 'paye', stock_unit: 'g', closing: 500 }, { stock_item_id: 'ghee', stock_unit: 'g', closing: 2_000 }] } });
    const firstOfRice = computeSheet(noRice);
    expect(reasonsOf(noRice)).toEqual({ paye: [], ghee: [], rice: ['baseline'] });
    expect(item(firstOfRice.items, 'rice').opening).toBeNull();
    expect(firstOfRice.baseline).toBe(false);
    // exported from the package root
    expect(root.computeSheet).toBe(computeSheet);
  });

  it('[08d #6] flags: sign; both thresholds; theoretical 0 with a loss; no cost; every reason; flag = unreliable when any reason, detail keeps variance_flag', () => {
    const s = { pct_bp: 300, value_minor: '50000' };
    // beef +4 % and +Rs 620 → over; −4 % and −Rs 300 → ok; −4 % and −Rs 620 → under; +2 % and +Rs 620 → ok
    expect(varianceFlag({ variance_qty: 400, variance_bp: 400, variance_value_minor: '62000', theoretical_usage: 10_000 }, s)).toBe('over');
    expect(varianceFlag({ variance_qty: -400, variance_bp: -400, variance_value_minor: '-30000', theoretical_usage: 10_000 }, s)).toBe('ok');
    expect(varianceFlag({ variance_qty: -400, variance_bp: -400, variance_value_minor: '-62000', theoretical_usage: 10_000 }, s)).toBe('under');
    expect(varianceFlag({ variance_qty: 200, variance_bp: 200, variance_value_minor: '62000', theoretical_usage: 10_000 }, s)).toBe('ok');
    // strictly above both thresholds
    expect(varianceFlag({ variance_qty: 300, variance_bp: 300, variance_value_minor: '62000', theoretical_usage: 10_000 }, s)).toBe('ok');
    expect(varianceFlag({ variance_qty: 400, variance_bp: 400, variance_value_minor: '50000', theoretical_usage: 10_000 }, s)).toBe('ok');
    // theoretical 0 with a loss: the pct test passes, the value test decides
    expect(varianceFlag({ variance_qty: 5_000, variance_bp: null, variance_value_minor: '775000', theoretical_usage: 0 }, s)).toBe('over');
    expect(varianceFlag({ variance_qty: 100, variance_bp: null, variance_value_minor: '15500', theoretical_usage: 0 }, s)).toBe('ok');
    expect(varianceFlag({ variance_qty: 0, variance_bp: null, variance_value_minor: '0', theoretical_usage: 0 }, s)).toBe('ok');
    // no value or no actual → null
    expect(varianceFlag({ variance_qty: 400, variance_bp: 400, variance_value_minor: null, theoretical_usage: 10_000 }, s)).toBeNull();
    expect(varianceFlag({ variance_qty: null, variance_bp: null, variance_value_minor: null, theoretical_usage: 10_000 }, s)).toBeNull();
    // flag = unreliable when any reason, else variance_flag
    expect(flagOf('over', [])).toBe('over');
    expect(flagOf('over', ['coverage'])).toBe('unreliable');
    expect(flagOf(null, ['no_cost'])).toBe('unreliable');
    expect(flagSummary([{ flag: 'over' }, { flag: 'under' }, { flag: 'unreliable' }, { flag: 'unreliable' }, { flag: 'ok' }])).toEqual({ over: 1, under: 1, unreliable: 2, ok: 1 });

    // through the sheet: beef +4 % / +Rs 620 → over
    const over = item(computeSheet(beef()).items, 'beef');
    expect(over).toMatchObject({ actual_usage: 10_400, theoretical_usage: 10_000, variance_qty: 400, variance_bp: 400, variance_value_minor: '62000', variance_flag: 'over', flag: 'over', unreliable_reasons: [] });
    // coverage 9 200 bp → unreliable, the detail keeps variance_flag over; 9 500 is not below
    expect(item(computeSheet(beef({ coverage_bp: 9_200 })).items, 'beef')).toMatchObject({ variance_flag: 'over', flag: 'unreliable', unreliable_reasons: ['coverage'] });
    expect(item(computeSheet(beef({ coverage_bp: 9_500 })).items, 'beef').unreliable_reasons).toEqual([]);
    // 5 kg gone, no beef sold (theoretical 0): pct passes, value decides → over
    expect(item(computeSheet(beef({ usage: new Map() }, { received: 0, raw_count: { qty: 0, is_estimated: false } })).items, 'beef')).toMatchObject({
      actual_usage: 5_000,
      theoretical_usage: 0,
      variance_bp: null,
      variance_value_minor: '775000',
      variance_flag: 'over',
    });
    // no cost → value null, variance_flag null, reason no_cost
    expect(item(computeSheet(beef({}, { unit_cost_micro: null, unit_cost_source: null })).items, 'beef')).toMatchObject({
      variance_qty: 400,
      variance_value_minor: null,
      variance_flag: null,
      flag: 'unreliable',
      unreliable_reasons: ['no_cost'],
    });
    // estimated raw count; usage_partial (08c status); moves_after_count (confirmed); sales_after_count + qty
    expect(reasonsOf(beef({}, { raw_count: { qty: 4_600, is_estimated: true } })).beef).toEqual(['estimated']);
    expect(reasonsOf(beef({ usage: new Map([['beef', usage({ sold: fr(10_000n), status: 'partial' })]]) })).beef).toEqual(['usage_partial']);
    expect(reasonsOf(beef({}, { moves_after_count: true })).beef).toEqual(['moves_after_count']);
    const sac = item(computeSheet(beef({ usage: new Map([['beef', usage({ sold: fr(10_000n), sold_after_count: fr(1_200n), used_after_count: fr(1_200n) })]]) })).items, 'beef');
    expect(sac).toMatchObject({ sold_after_count_qty: 1_200, variance_flag: 'over', flag: 'unreliable', unreliable_reasons: ['sales_after_count'] });
    expect(item(computeSheet(beef({ usage: new Map([['beef', usage({ sold: fr(10_000n), sold_after_count: fr(1n, 3n), used_after_count: fr(1n, 3n) })]]) })).items, 'beef')).toMatchObject({
      sold_after_count_qty: 0,
      unreliable_reasons: ['sales_after_count'],
    });
    // every reason at once, in the listed order
    const all = item(
      computeSheet(
        beef(
          { previous_sheet: null, coverage_bp: 9_000, usage: new Map([['beef', usage({ sold: fr(10_000n), sold_after_count: fr(5n), used_after_count: fr(5n), status: 'partial' })]]) },
          { unit_cost_micro: null, unit_cost_source: null, raw_count: { qty: 4_600, is_estimated: true }, moves_after_count: true },
        ),
      ).items,
      'beef',
    );
    expect(all.unreliable_reasons).toEqual(['baseline', 'coverage', 'estimated', 'no_cost', 'usage_partial', 'moves_after_count', 'sales_after_count']);

    // estimated through a cooked count: PAYE-COOKED estimated → paye and ghee (its explosion uses them), not rice
    expect(reasonsOf(base({ cooked_counts: [{ stock_item_id: 'paye-cooked', qty: 14, is_estimated: true }, { stock_item_id: 'biryani', qty: 4, is_estimated: false }] }))).toEqual({
      paye: ['estimated'],
      ghee: ['estimated'],
      rice: [],
    });
    // cooked_partial (Dp-3): the A-items in partial_items ...
    expect(reasonsOf(base({ explode: stubExplode({ 'paye-cooked': { status: 'partial', partial_items: new Set(['ghee', 'not-an-a-item']) } }) }))).toEqual({
      paye: [],
      ghee: ['cooked_partial'],
      rice: [],
    });
    // ... a partial explosion with an EMPTY partial_items (recipe gone, depth; AD-26) → every A-item
    expect(reasonsOf(base({ explode: stubExplode({ biryani: { status: 'partial', partial_items: new Set() } }) }))).toEqual({
      paye: ['cooked_partial'],
      ghee: ['cooked_partial'],
      rice: ['cooked_partial'],
    });
    // ... the same from the cooked waste's explosion
    expect(
      reasonsOf(
        base({
          cooked_counts: [{ stock_item_id: 'paye-cooked', qty: 14, is_estimated: false }],
          explode: stubExplode({ biryani: { status: 'partial', partial_items: new Set(['rice']) } }),
        }),
      ),
    ).toEqual({ paye: [], ghee: [], rice: ['cooked_partial'] });
    // a cooked quantity of 0 adds nothing and flags nothing
    expect(
      reasonsOf(
        base({
          cooked_counts: [{ stock_item_id: 'biryani', qty: 0, is_estimated: false }],
          cooked_waste: [],
          explode: stubExplode({ biryani: { status: 'partial', partial_items: new Set() } }),
        }),
      ),
    ).toEqual({ paye: [], ghee: [], rice: [] });
    // ... but an estimated 0 is still an estimate for the A-items it uses
    expect(reasonsOf(base({ cooked_counts: [{ stock_item_id: 'biryani', qty: 0, is_estimated: true }], cooked_waste: [] }))).toEqual({ paye: [], ghee: ['estimated'], rice: ['estimated'] });

    // cooked_excluded (v1.0 n-e): biryani no longer tracked → its count and waste are left out; rice and ghee (its
    // explosion) get the reason; paye does not
    const ex = computeSheet(base({ excluded_cooked_ids: ['biryani'] }));
    expect(Object.fromEntries(ex.items.map((i) => [i.stock_item_id, i.unreliable_reasons]))).toEqual({ paye: [], ghee: ['cooked_excluded'], rice: ['cooked_excluded'] });
    expect(item(ex.items, 'rice')).toMatchObject({ closing_cooked_equiv: 0, closing: 8_000, user_waste: 100, flag: 'unreliable' });
    expect(item(ex.items, 'ghee')).toMatchObject({ closing_cooked_equiv: 47, user_waste: 0 }); // 140/3 → 47
    // an excluded cooked item that cannot be exploded any more (archived: partial, EMPTY partial_items, AD-26) → every A-item
    const gone = stubExplode({ 'gone-cooked': { status: 'partial', partial_items: new Set() } });
    expect(reasonsOf(base({ excluded_cooked_ids: ['gone-cooked'], explode: gone }))).toEqual({ paye: ['cooked_excluded'], ghee: ['cooked_excluded'], rice: ['cooked_excluded'] });
    expect(ex.flag_summary).toEqual({ over: 0, under: 0, unreliable: 2, ok: 1 });
  });

  it('[08d #6] cooked_excluded uses the cooked_partial rule (Dp-3, AD-26): A-items in usage ∪ partial_items; every A-item when partial with an empty set', () => {
    // biryani excluded, its explosion partial on paye (an EP line with no yield): rice, ghee (usage) and paye (partial_items)
    const partial = stubExplode({ biryani: { status: 'partial', partial_items: new Set(['paye', 'not-an-a-item']) } });
    expect(reasonsOf(base({ excluded_cooked_ids: ['biryani'], explode: partial }))).toEqual({
      paye: ['cooked_excluded'],
      ghee: ['cooked_excluded'],
      rice: ['cooked_excluded'],
    });
    // partial with an EMPTY partial_items but some usage → still every A-item
    const emptySet = stubExplode({ biryani: { status: 'partial', partial_items: new Set() } });
    expect(reasonsOf(base({ excluded_cooked_ids: ['biryani'], cooked_counts: [], cooked_waste: [], explode: emptySet }))).toEqual({
      paye: ['cooked_excluded'],
      ghee: ['cooked_excluded'],
      rice: ['cooked_excluded'],
    });
    // a costed explosion that uses no A-item marks none
    expect(reasonsOf(base({ excluded_cooked_ids: ['no-a-item'], cooked_counts: [], cooked_waste: [] }))).toEqual({ paye: [], ghee: [], rice: [] });
  });

  it('[08d #7] period (Dp-5): one business day; previous sheet on the previous day → opening; a skipped day → baseline; no chain_broken', () => {
    expect(sheetPeriod({ business_day_id: 'bd-2', previous_business_day_id: 'bd-1', previous_sheet_business_day_id: 'bd-1' })).toEqual({
      period_business_day_ids: ['bd-2'],
      baseline: false,
    });
    // bd-1 was closed without a sheet: the last sheet is bd-0's → baseline, still one day
    expect(sheetPeriod({ business_day_id: 'bd-2', previous_business_day_id: 'bd-1', previous_sheet_business_day_id: 'bd-0' })).toEqual({
      period_business_day_ids: ['bd-2'],
      baseline: true,
    });
    expect(sheetPeriod({ business_day_id: 'bd-2', previous_business_day_id: 'bd-1', previous_sheet_business_day_id: null })).toEqual({ period_business_day_ids: ['bd-2'], baseline: true });
    // the first business day ever
    expect(sheetPeriod({ business_day_id: 'bd-1', previous_business_day_id: null, previous_sheet_business_day_id: null })).toEqual({ period_business_day_ids: ['bd-1'], baseline: true });

    // through the sheet: a skipped day → every item baseline (never chain_broken), opening null; the period's coverage
    // is the day's own (one day: no revenue weighting left)
    const skipped = computeSheet(
      base({ coverage_bp: 9_700, previous_sheet: { business_day_id: 'bd-0', items: [{ stock_item_id: 'paye', stock_unit: 'g', closing: 500 }, { stock_item_id: 'ghee', stock_unit: 'g', closing: 2_000 }, { stock_item_id: 'rice', stock_unit: 'g', closing: 10_000 }] } }),
    );
    expect(skipped.period_business_day_ids).toEqual(['bd-2']);
    expect(skipped.baseline).toBe(true);
    expect(skipped.coverage_bp).toBe(9_700);
    for (const i of skipped.items) {
      expect(i.opening).toBeNull();
      expect(i.unreliable_reasons).toEqual(['baseline']);
    }
    expect(skipped.settings).toEqual({ pct_bp: 300, value_minor: '50000' });

    // G-7 (b): one unit per row. The previous sheet's row in another unit, or a unit change in the period
    // (`unit_changed`), closes the item as baseline (opening null, reason baseline); the other items keep their opening
    const prevPiece = computeSheet(
      base({ previous_sheet: { business_day_id: 'bd-1', items: [{ stock_item_id: 'paye', stock_unit: 'piece', closing: 40 }, { stock_item_id: 'ghee', stock_unit: 'g', closing: 2_000 }, { stock_item_id: 'rice', stock_unit: 'g', closing: 10_000 }] } }),
    );
    expect(prevPiece.baseline).toBe(false);
    expect(item(prevPiece.items, 'paye')).toMatchObject({ stock_unit: 'g', opening: null, actual_usage: null, variance_qty: null, flag: 'unreliable', unreliable_reasons: ['baseline'] });
    expect(item(prevPiece.items, 'ghee')).toMatchObject({ stock_unit: 'g', opening: 2_000 });
    const changed = base();
    const flagged = computeSheet({ ...changed, a_items: changed.a_items.map((a) => (a.stock_item_id === 'rice' ? { ...a, unit_changed: true } : a)) });
    expect(item(flagged.items, 'rice')).toMatchObject({ opening: null, actual_usage: null, unreliable_reasons: ['baseline'] });
    expect(item(flagged.items, 'paye').opening).toBe(500);
    expect(computeSheet(base()).items.map((i) => i.stock_unit)).toEqual(['g', 'g', 'g']);
  });
});

// ⚠️ 08 v1.4.6 E3-5, E3-6, E3-8 – E3-10 (pure): tests 53, 54, 56, 57.
describe('[08 E3-9] the opening is a range', () => {
  /** last night: 20 kg counted, `used` g of it used after the count; today: 10 kg sold, `closing` counted; Rs 700 a kg */
  const night = (prev: Partial<NonNullable<SheetInputs['previous_sheet']>['items'][number]>, closing: number, o: Partial<SheetInputs['a_items'][number]> = {}, sold = 10_000n) =>
    item(
      computeSheet(
        beef(
          { previous_sheet: { business_day_id: 'bd-1', items: [{ stock_item_id: 'beef', stock_unit: 'g', closing: 20_000, ...prev }] }, usage: new Map([['beef', usage({ sold: fr(sold) })]]) },
          { received: 0, unit_cost_micro: '70000000', raw_count: { qty: closing, is_estimated: false }, ...o },
        ),
      ).items,
      'beef',
    );

  it('[08 #54] 5 kg used after the count, nothing missing: 0 to 5 kg, unreliable; the row is worked out from the low end', () => {
    const r = night({ used_after_qty: 5_000 }, 5_000);
    expect(r).toMatchObject({ opening: 15_000, actual_usage: 10_000, variance_qty: 0, variance_flag: 'ok', opening_used_after_qty: 5_000, opening_doubt: ['used_after_count'], flag: 'unreliable', unreliable_reasons: [] });
    expect(r.high).toEqual({ opening: 20_000, actual_usage: 15_000, variance_qty: 5_000, variance_bp: 5_000, variance_value_minor: '350000', variance_flag: 'over' });
    expect(r).not.toHaveProperty('opening_open');
  });

  it('[08 #54] a real loss of 10 kg stays `over` with its low figure; both ends below the limits → ok; no cost → unreliable', () => {
    expect(night({ used_after_qty: 1_000, closing: 25_000 }, 4_000)).toMatchObject({ variance_qty: 10_000, variance_flag: 'over', flag: 'over', high: { variance_qty: 11_000, variance_flag: 'over' } });
    expect(night({ used_after_qty: 1_000, closing: 25_000 }, 4_000)).not.toHaveProperty('opening_doubt');
    expect(night({ used_after_qty: 200 }, 9_800)).toMatchObject({ variance_qty: 0, flag: 'ok', high: { variance_qty: 200, variance_flag: 'ok' } });
    expect(night({ used_after_qty: 200 }, 9_800, { unit_cost_micro: null, unit_cost_source: null })).toMatchObject({ variance_flag: null, opening_doubt: ['used_after_count'], flag: 'unreliable', unreliable_reasons: ['no_cost'] });
  });

  it('[08 #54] the low end is never below 0', () => {
    expect(night({ used_after_qty: 25_000 }, 0, {}, 0n)).toMatchObject({ opening: 0, actual_usage: 0, high: { opening: 20_000, variance_qty: 20_000 } });
  });

  it('[08 #54] open: more was used than is known → a doubt even with equal ends, with and without a quantity', () => {
    expect(night({ open: true }, 10_000)).toMatchObject({ opening: 20_000, opening_open: true, opening_doubt: ['used_after_count'], flag: 'unreliable' });
    expect(night({ open: true }, 10_000)).not.toHaveProperty('high');
    expect(night({ open: true, used_after_qty: 100 }, 9_900)).toMatchObject({ opening: 19_900, opening_used_after_qty: 100, opening_open: true, opening_doubt: ['used_after_count'] });
  });

  it('[08 #56] last night estimated, or incomplete: figures kept, unreliable; all three in their order', () => {
    expect(night({ estimated: true }, 0)).toMatchObject({ variance_qty: 10_000, variance_flag: 'over', opening_doubt: ['estimated'], flag: 'unreliable', unreliable_reasons: [] });
    expect(night({ incomplete: true }, 10_000)).toMatchObject({ variance_qty: 0, opening_doubt: ['incomplete_closing'], flag: 'unreliable' });
    expect(night({ estimated: true, incomplete: true, used_after_qty: 5_000 }, 5_000).opening_doubt).toEqual(['estimated', 'used_after_count', 'incomplete_closing']);
  });

  it('[08 #53] other prepared items than last night → no opening, no doubt, the cause; no cause when there was no opening anyway', () => {
    const r = night({ used_after_qty: 5_000, estimated: true }, 5_000, { link_changed: true });
    expect(r).toMatchObject({ opening: null, variance_qty: null, flag: 'unreliable', unreliable_reasons: ['baseline'], baseline_cause: 'link_changed' });
    for (const k of ['high', 'opening_doubt', 'opening_used_after_qty']) expect(r).not.toHaveProperty(k);
    expect(item(computeSheet(beef({ previous_sheet: null }, { link_changed: true })).items, 'beef')).not.toHaveProperty('baseline_cause');
    expect(night({}, 5_000, { link_changed: true, unit_changed: true })).not.toHaveProperty('baseline_cause');
  });

  it('[08 #57] a late count is an estimate; `late_count` only when nobody ticked Estimated', () => {
    expect(night({}, 10_000, { late_count: true })).toMatchObject({ unreliable_reasons: ['estimated'], late_count: true });
    const ticked = night({}, 10_000, { late_count: true, raw_count: { qty: 10_000, is_estimated: true } });
    expect(ticked.unreliable_reasons).toEqual(['estimated']);
    expect(ticked).not.toHaveProperty('late_count');
    // a ticked prepared count touches the items its unfinished recipe names too, or every item when it names none
    for (const partial_items of [new Set(['beef']), new Set<string>()]) {
      const row = item(computeSheet(beef({ cooked_counts: [{ stock_item_id: 'mix', qty: 5, is_estimated: true }], explode: () => ({ usage: new Map(), status: 'partial', partial_items }) }, { late_count: true })).items, 'beef');
      expect(row.unreliable_reasons).toContain('estimated');
      expect(row).not.toHaveProperty('late_count');
    }
  });

  it('[08 #54] today: anything used after the count, or an unknown quantity, is `sales_after_count`; the quantity is stored', () => {
    const of = (u: Partial<UsageFigures>) => item(computeSheet(beef({ usage: new Map([['beef', usage({ sold: fr(10_000n), ...u })]]) })).items, 'beef');
    expect(of({ staff_meal: fr(500n), used_after_count: fr(500n) })).toMatchObject({ used_after_count_qty: 500, sold_after_count_qty: 0, unreliable_reasons: ['sales_after_count'] });
    expect(of({ used_after_open: true })).toMatchObject({ used_after_count_qty: 0, used_after_open: true, unreliable_reasons: ['sales_after_count'] });
  });

  it('[08 #52] a prepared item that stopped being linked marks what it touched as stored; `all` marks every item', () => {
    expect(reasonsOf(base({ excluded_reaches: [{ usage: ['paye'], partial: ['ghee'] }] }))).toEqual({ paye: ['cooked_excluded'], ghee: ['cooked_excluded'], rice: [] });
    expect(reasonsOf(base({ excluded_reaches: [{ usage: [], partial: [], all: true }] })).rice).toEqual(['cooked_excluded']);
  });
});
