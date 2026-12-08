// 08 v1.4 Part C C6, C4a, C8, C14, C16; C§11 task 5 (08c plan k2): the pure costing core. Hand-built CostRow inputs
// (the read-1 row shape of §6.1 / §6.2) over a small snapshot `inventory` key through buildCostInputs. No DB.
import { buildCostInputs, type CostInputs } from '@pos/domain';
import { OrderCostedPayload } from '@pos/events';
import { describe, expect, it } from 'vitest';
import { costLines, type CostedLine, type CostRow, type CostLinesResult } from '../../src/inventory/sale-cost/cost-lines';

const CTX = { branch_id: 'B1', now_ms: 1_800_000_000_000 };
const DAY = 'E_DAY_OPEN_1';

const item = (id: string, stock_unit = 'g') => ({ stock_item_id: id, kind: 'ingredient', name: id, code: null, stock_unit, cost_category: 'food', is_a_item: false });
let priceSeq = 0;
// `minorPerG` minor units per stock unit
const price = (id: string, minorPerG: number) => {
  priceSeq += 1;
  return {
    price_id: `P${String(priceSeq).padStart(4, '0')}`,
    stock_item_id: id,
    branch_id: null,
    kind: 'manual',
    unit_name: 'x',
    stock_unit: 'g',
    price_minor: String(minorPerG * 1000),
    stock_qty_num: '1000',
    stock_qty_den: '1',
    created_at: 1_700_000_000_000 + priceSeq,
    valid_until_at: null,
  };
};
const rline = (id: string, grams: number) => ({ stock_item_id: id, stock_qty_num: String(grams), stock_qty_den: '1', stock_unit: 'g', qty_basis: 'AP' });
const version = (id: string, owner_type: string, owner_id: string, lines: ReturnType<typeof rline>[], extra: Record<string, unknown> = {}) => ({
  recipe_version_id: id,
  status: 'published',
  owner_type,
  owner_id,
  basis: 'per_unit',
  base_qty: null,
  measure_unit: null,
  recipe_archived: false,
  batch_yield_qty: null,
  batch_stock_unit: null,
  misc_allowance_bp: 0,
  published_at: 1_700_000_000_000,
  lines,
  ...extra,
});

// beef 150 / g, yogurt 20 / g, flour 10 / g, chili 40 / g (minor units). Misc 0 everywhere for round figures.
//  I_KAR   karahi sold by the gram: per_measure 1 000 g = 600 g beef → 90 minor per gram sold
//  I_KP    karahi sold by the piece: 200 g beef → 30 000 a piece
//  I_RAITA raita (a linked option's item): 100 g yogurt → 2 000
//  I_NAAN  naan: 100 g flour → 1 000
//  O_SPICY plain option: 5 g chili → 200
function kitchen(): CostInputs {
  return buildCostInputs({
    items: [item('beef'), item('yogurt'), item('flour'), item('chili')],
    units: [],
    prices: [price('beef', 150), price('yogurt', 20), price('flour', 10), price('chili', 40)],
    yields: [],
    recipes: [
      version('V-KAR', 'menu_item', 'I_KAR', [rline('beef', 600)], { basis: 'per_measure', base_qty: 1000, measure_unit: 'g' }),
      version('V-KP', 'menu_item', 'I_KP', [rline('beef', 200)]),
      version('V-RAITA', 'menu_item', 'I_RAITA', [rline('yogurt', 100)]),
      version('V-NAAN', 'menu_item', 'I_NAAN', [rline('flour', 100)]),
      version('V-SPICY', 'modifier_option', 'O_SPICY', [rline('chili', 5)]),
    ],
  });
}
const NOT_CONFIGURED = (): CostInputs => buildCostInputs(undefined);

let seq = 100;
function row(o: Partial<CostRow> & { order_item_id: string }): CostRow {
  seq += 1;
  return {
    order_id: 'O1',
    line_kind: 'item',
    parent_order_item_id: null,
    item_id: 'I_KP',
    deal_id: null,
    sale_unit: 'piece',
    units: 1,
    quantity: 1,
    option_refs_json: null,
    return_of: null,
    is_remake: 0,
    added_seq: seq,
    business_day_id: DAY,
    parent_deal_quantity: null,
    orig_item_id: null,
    orig_sale_unit: null,
    orig_quantity: null,
    orig_option_refs_json: null,
    orig_line_kind: null,
    orig_parent_deal_quantity: null,
    orig_linked_json: null,
    recost: 0,
    ...o,
  };
}

const all = (r: CostLinesResult): CostedLine[] => [...r.new_lines, ...r.weight_change].flatMap((o) => o.lines);
const byId = (r: CostLinesResult, id: string): CostedLine => {
  const l = all(r).find((x) => x.order_item_id === id);
  if (l === undefined) throw new Error(`no line ${id}`);
  return l;
};
// every output order wraps into a valid OrderCosted payload (C2a: b1 / b2 safeParse the same drafts)
function expectParses(r: CostLinesResult): void {
  for (const [trigger, orders] of [
    ['bill_close', r.new_lines],
    ['weight_change', r.weight_change],
  ] as const) {
    for (const o of orders) {
      const parsed = OrderCostedPayload.safeParse({ order_id: o.order_id, trigger, bill_id: 'BILL', cost_basis: 'menu', config_version: 7, snapshot_hash: 'h', lines: o.lines });
      expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true);
    }
  }
}

// a g deal ×2: header D (2 units), g part P1 (2 × 250 g = 500 g, units 2), naan part P2 (2 pieces)
const dealRows = (): CostRow[] => [
  row({ order_item_id: 'D', line_kind: 'deal', item_id: null, deal_id: 'DL', quantity: 2, units: 2 }),
  row({
    order_item_id: 'P1',
    line_kind: 'deal_part',
    parent_order_item_id: 'D',
    item_id: 'I_KAR',
    deal_id: 'DL',
    sale_unit: 'g',
    quantity: 500,
    units: 2,
    parent_deal_quantity: 2,
    option_refs_json: JSON.stringify([{ option_id: 'O_SPICY', quantity: 1 }]),
  }),
  row({ order_item_id: 'P2', line_kind: 'deal_part', parent_order_item_id: 'D', item_id: 'I_NAAN', deal_id: 'DL', quantity: 2, units: 2, parent_deal_quantity: 2 }),
];

describe('[08c C6] costLines — the sale-line costing core (apps/hub/src/inventory/sale-cost/cost-lines.ts)', () => {
  it('[08c #10] deal ×2 with a g part: parts with deal_qty 2, before the deal; deal = dealCost, ids { item: null, options: [] }', () => {
    const r = costLines(kitchen(), dealRows(), CTX);
    expect(r.weight_change).toEqual([]);
    expect(r.new_lines).toHaveLength(1);
    const ids = r.new_lines[0]!.lines.map((l) => l.order_item_id);
    expect(ids.indexOf('P1')).toBeLessThan(ids.indexOf('D'));
    expect(ids.indexOf('P2')).toBeLessThan(ids.indexOf('D'));
    // P1: 500 g × 90 = 45 000, + spicy × deal_qty 2 (t-3: the plain-option multiplier of a g part) = 400
    expect(byId(r, 'P1')).toMatchObject({ line_cost_minor: 45_400, cost_status: 'costed', quantity: 500, units: 2 });
    expect(byId(r, 'P1').recipe_version_ids).toEqual({ item: 'V-KAR', options: [{ option_id: 'O_SPICY', recipe_version_id: 'V-SPICY', quantity: 1 }], linked: [] });
    expect(byId(r, 'P2')).toMatchObject({ line_cost_minor: 2_000, cost_status: 'costed' });
    expect(byId(r, 'D')).toMatchObject({
      line_kind: 'deal',
      deal_id: 'DL',
      item_id: null,
      quantity: 2,
      units: 2,
      line_cost_minor: 47_400,
      cost_status: 'costed',
      recipe_version_ids: { item: null, options: [], linked: [] },
    });
    expectParses(r);
  });

  it('[08c #10] all parts no_recipe → the deal no_recipe (inventory not configured: every line no_recipe, cost 0, C8)', () => {
    const r = costLines(NOT_CONFIGURED(), dealRows(), CTX);
    for (const l of all(r)) expect(l).toMatchObject({ cost_status: 'no_recipe', line_cost_minor: 0 });
    expect(byId(r, 'P1').recipe_version_ids).toEqual({ item: null, options: [{ option_id: 'O_SPICY', recipe_version_id: null, quantity: 1 }], linked: [] });
    expectParses(r);
  });

  it('[08c #11] weighed karahi (g, per_measure) costed by its grams', () => {
    const r = costLines(kitchen(), [row({ order_item_id: 'K', item_id: 'I_KAR', sale_unit: 'g', quantity: 1_250 })], CTX);
    expect(byId(r, 'K')).toMatchObject({ quantity: 1_250, line_cost_minor: 112_500, cost_status: 'costed', sale_unit: 'g', business_day_id: DAY });
    expect(byId(r, 'K').recipe_version_ids.item).toBe('V-KAR');
    expectParses(r);
  });

  it('[08c #9] C4a: a recost row → the weight_change group, costed at the live quantity; new lines stay apart', () => {
    const r = costLines(kitchen(), [row({ order_item_id: 'K', item_id: 'I_KAR', sale_unit: 'g', quantity: 1_500, recost: 1 }), row({ order_item_id: 'N', order_id: 'O1' })], CTX);
    expect(r.weight_change).toHaveLength(1);
    expect(r.weight_change[0]!.order_id).toBe('O1');
    expect(r.weight_change[0]!.lines).toEqual([expect.objectContaining({ order_item_id: 'K', quantity: 1_500, line_cost_minor: 135_000, cost_status: 'costed' })]);
    expect(r.new_lines[0]!.lines.map((l) => l.order_item_id)).toEqual(['N']);
    expectParses(r);
  });

  it('[08c #9] lines are grouped by order, first appearance first', () => {
    const r = costLines(kitchen(), [row({ order_item_id: 'A', order_id: 'O2' }), row({ order_item_id: 'B', order_id: 'O1' }), row({ order_item_id: 'C', order_id: 'O2' })], CTX);
    expect(r.new_lines.map((o) => [o.order_id, o.lines.map((l) => l.order_item_id)])).toEqual([
      ['O2', ['A', 'C']],
      ['O1', ['B']],
    ]);
  });

  it('[08c #14] null quantity on a weighed line → money null, partial, recipe ids recorded; no recipe beats no quantity', () => {
    const rows = [row({ order_item_id: 'K', item_id: 'I_KAR', sale_unit: 'g', quantity: null, option_refs_json: JSON.stringify([{ option_id: 'O_SPICY', quantity: 1 }]) })];
    const r = costLines(kitchen(), rows, CTX);
    expect(byId(r, 'K')).toMatchObject({ quantity: null, line_cost_minor: null, cost_status: 'partial' });
    expect(byId(r, 'K').recipe_version_ids).toEqual({ item: 'V-KAR', options: [{ option_id: 'O_SPICY', recipe_version_id: 'V-SPICY', quantity: 1 }], linked: [] });
    expectParses(r);
    const bare = costLines(NOT_CONFIGURED(), rows, CTX);
    expect(byId(bare, 'K')).toMatchObject({ quantity: null, line_cost_minor: 0, cost_status: 'no_recipe' });
    expectParses(bare);
    const noRecipe = costLines(kitchen(), [row({ order_item_id: 'X', item_id: 'I_NONE', sale_unit: 'g', quantity: null })], CTX);
    expect(byId(noRecipe, 'X')).toMatchObject({ line_cost_minor: 0, cost_status: 'no_recipe' });
  });

  it('[08c #16] a fix line is dropped; a remake keeps its own id, units and return_of', () => {
    const r = costLines(kitchen(), [
      row({ order_item_id: 'K' }),
      row({ order_item_id: 'KF', return_of: 'K', is_remake: 0, orig_item_id: 'I_KP', orig_sale_unit: 'piece', orig_quantity: 1 }),
      row({ order_item_id: 'KR', return_of: 'K', is_remake: 1, orig_item_id: 'I_KP', orig_sale_unit: 'piece', orig_quantity: 1 }),
    ], CTX);
    expect(all(r).map((l) => l.order_item_id)).toEqual(['K', 'KR']);
    expect(byId(r, 'KR')).toMatchObject({ return_of: 'K', units: 1, line_cost_minor: 30_000, cost_status: 'costed' });
    expectParses(r);
  });

  it('[08c #16] remake of a weighed karahi → costed at the original grams (its own quantity is null, AD-24)', () => {
    const r = costLines(kitchen(), [
      row({ order_item_id: 'KR', item_id: 'I_KAR', sale_unit: 'g', quantity: null, return_of: 'K', is_remake: 1, orig_item_id: 'I_KAR', orig_sale_unit: 'g', orig_quantity: 1_250 }),
    ], CTX);
    expect(byId(r, 'KR')).toMatchObject({ quantity: 1_250, line_cost_minor: 112_500, cost_status: 'costed', return_of: 'K' });
    expectParses(r);
  });

  it('[08c #16] karahi ×2 with a station-less linked raita (child line qty 2) → the remake costs 2 raitas, linked[0].quantity = 2', () => {
    const r = costLines(kitchen(), [
      row({
        order_item_id: 'KR',
        quantity: 2,
        units: 2,
        return_of: 'K',
        is_remake: 1,
        // the remake's own refs carry the child as a plain option (returnOptions): never read
        option_refs_json: JSON.stringify([{ option_id: 'O_RAITA', quantity: 1 }]),
        orig_item_id: 'I_KP',
        orig_sale_unit: 'piece',
        orig_quantity: 2,
        orig_option_refs_json: JSON.stringify([{ option_id: 'O_SPICY', quantity: 1 }]),
        orig_linked_json: JSON.stringify([{ item_id: 'I_RAITA', quantity: 2 }]),
      }),
    ], CTX);
    // 2 × 30 000 + spicy 1 × 2 × 200 + 2 raitas × 2 000
    expect(byId(r, 'KR')).toMatchObject({ quantity: 2, units: 2, line_cost_minor: 64_400, cost_status: 'costed' });
    expect(byId(r, 'KR').recipe_version_ids).toEqual({
      item: 'V-KP',
      options: [{ option_id: 'O_SPICY', recipe_version_id: 'V-SPICY', quantity: 1 }],
      linked: [{ item_id: 'I_RAITA', recipe_version_id: 'V-RAITA', quantity: 2 }],
    });
    expectParses(r);
  });

  it('[08c #16] remake of a remake → costed from the first original (the orig_* fields), not the remake it returns', () => {
    const r = costLines(kitchen(), [
      row({ order_item_id: 'KRR', item_id: 'I_KAR', sale_unit: 'g', quantity: null, return_of: 'KR', is_remake: 1, orig_item_id: 'I_KAR', orig_sale_unit: 'g', orig_quantity: 1_000 }),
    ], CTX);
    expect(byId(r, 'KRR')).toMatchObject({ return_of: 'KR', quantity: 1_000, line_cost_minor: 90_000, cost_status: 'costed' });
  });

  it("[08c #16] remake of a g deal part → the original's parent deal_qty (a plain item line of its own, 02b §3.8a)", () => {
    const r = costLines(kitchen(), [
      row({
        order_item_id: 'P1R',
        item_id: 'I_KAR',
        sale_unit: 'g',
        quantity: 500,
        units: 1,
        return_of: 'P1',
        is_remake: 1,
        orig_item_id: 'I_KAR',
        orig_sale_unit: 'g',
        orig_quantity: 500,
        orig_line_kind: 'deal_part',
        orig_parent_deal_quantity: 2,
        orig_option_refs_json: JSON.stringify([{ option_id: 'O_SPICY', quantity: 1 }]),
      }),
    ], CTX);
    expect(byId(r, 'P1R')).toMatchObject({ line_kind: 'item', deal_id: null, quantity: 500, line_cost_minor: 45_400, cost_status: 'costed' });
    expectParses(r);
  });

  it('[08c #16] a remake with linked children on a hub without inventory → no_recipe, cost 0, children listed', () => {
    const r = costLines(NOT_CONFIGURED(), [
      row({ order_item_id: 'KR', return_of: 'K', is_remake: 1, orig_item_id: 'I_KP', orig_sale_unit: 'piece', orig_quantity: 1, orig_linked_json: JSON.stringify([{ item_id: 'I_RAITA', quantity: 1 }]) }),
    ], CTX);
    expect(byId(r, 'KR')).toMatchObject({ line_cost_minor: 0, cost_status: 'no_recipe' });
    expect(byId(r, 'KR').recipe_version_ids.linked).toEqual([{ item_id: 'I_RAITA', recipe_version_id: null, quantity: 1 }]);
    expectParses(r);
  });

  it('[08c #23] a recipe version past the 3 kept (missing from the inputs) → that line partial', () => {
    const inputs = kitchen();
    inputs.versions.delete('V-KP'); // published id still named, the version itself gone
    const r = costLines(inputs, [row({ order_item_id: 'K' }), row({ order_item_id: 'N', item_id: 'I_NAAN' })], CTX);
    expect(byId(r, 'K')).toMatchObject({ cost_status: 'partial', line_cost_minor: 0 });
    expect(byId(r, 'K').recipe_version_ids.item).toBe('V-KP');
    expect(byId(r, 'N')).toMatchObject({ cost_status: 'costed', line_cost_minor: 1_000 });
    expectParses(r);
  });

  it('[08c C2a] never throws: bad option_refs_json → that line partial; malformed rows skipped and named', () => {
    const rows = [
      row({ order_item_id: 'BAD', option_refs_json: '{not json' }),
      row({ order_item_id: 'BADEL', option_refs_json: JSON.stringify([{ option_id: 'O_SPICY', quantity: 0 }, 7]) }),
      row({ order_item_id: 'BADLINK', return_of: 'K', is_remake: 1, orig_item_id: 'I_KP', orig_sale_unit: 'piece', orig_quantity: 1, orig_linked_json: '[' }),
      row({ order_item_id: 'NODAY', business_day_id: null as unknown as string }),
      row({ order_item_id: 'ZERO', units: 0 }),
      null as unknown as CostRow,
      { garbage: true } as unknown as CostRow,
      row({ order_item_id: 'OK' }),
    ];
    const r = costLines(kitchen(), rows, CTX);
    expect(byId(r, 'BAD')).toMatchObject({ cost_status: 'partial', line_cost_minor: 30_000 });
    expect(byId(r, 'BAD').recipe_version_ids.options).toEqual([]);
    expect(byId(r, 'BADEL')).toMatchObject({ cost_status: 'partial', line_cost_minor: 30_000 });
    expect(byId(r, 'BADLINK')).toMatchObject({ cost_status: 'partial', line_cost_minor: 30_000 });
    expect(byId(r, 'OK')).toMatchObject({ cost_status: 'costed' });
    expect(r.skipped.map((s) => s.order_item_id)).toEqual(['NODAY', 'ZERO', null, null]);
    expect(r.skipped[0]!.reason).toBe('no_business_day');
    expectParses(r);
    expect(() => costLines(null as unknown as CostInputs, rows, CTX)).not.toThrow();
    expect(costLines(kitchen(), 'x' as unknown as CostRow[], CTX)).toEqual({ new_lines: [], weight_change: [], skipped: [] });
  });

  it('[08c C6] line_cost_minor = roundMinor(value), once (half away from zero)', () => {
    // 1 g of karahi = 600 × 150 / 1 000 = 90 exactly; 7 g = 630; 1 001 g = 90 090 — use a fraction: 3 g of a 7-base recipe
    const inputs = buildCostInputs({
      items: [item('beef')],
      units: [],
      prices: [price('beef', 1)],
      yields: [],
      recipes: [version('V-ODD', 'menu_item', 'I_ODD', [rline('beef', 5)], { basis: 'per_measure', base_qty: 2, measure_unit: 'g' })],
    });
    // 1 g × 5 / 2 = 2.5 → 3
    const r = costLines(inputs, [row({ order_item_id: 'X', item_id: 'I_ODD', sale_unit: 'g', quantity: 1 })], CTX);
    expect(byId(r, 'X').line_cost_minor).toBe(3);
  });

  describe('[08c review] fixes', () => {
    it('[08c C17] a deal header whose part row was skipped → partial (never silently cheaper)', () => {
      const rows = dealRows();
      rows[2] = { ...rows[2]!, business_day_id: null as unknown as string };
      const r = costLines(kitchen(), rows, CTX);
      expect(r.skipped).toEqual([{ order_item_id: 'P2', reason: 'no_business_day' }]);
      expect(byId(r, 'D')).toMatchObject({ cost_status: 'partial', line_cost_minor: 45_400 });
      const bad = dealRows();
      bad[1] = { ...bad[1]!, units: 0 };
      expect(byId(costLines(kitchen(), bad, CTX), 'D')).toMatchObject({ cost_status: 'partial', line_cost_minor: 2_000 });
      expectParses(r);
    });

    it('[08c C1] a deal part with money null (weight unknown) adds 0 to the informational header, which reads partial', () => {
      const rows = dealRows();
      rows[1] = { ...rows[1]!, quantity: null };
      const r = costLines(kitchen(), rows, CTX);
      expect(byId(r, 'P1')).toMatchObject({ line_cost_minor: null, cost_status: 'partial' });
      expect(byId(r, 'D')).toMatchObject({ line_cost_minor: 2_000, cost_status: 'partial' });
    });

    it('[08c C6 t-3] a remake of a g deal part with no orig_parent_deal_quantity → partial', () => {
      const r = costLines(kitchen(), [
        row({ order_item_id: 'P1R', item_id: 'I_KAR', sale_unit: 'g', quantity: 500, return_of: 'P1', is_remake: 1, orig_item_id: 'I_KAR', orig_sale_unit: 'g', orig_quantity: 500, orig_line_kind: 'deal_part', orig_parent_deal_quantity: null }),
      ], CTX);
      expect(byId(r, 'P1R')).toMatchObject({ cost_status: 'partial', line_cost_minor: 45_000 });
    });

    it('[08c C6] a remake whose first original is not found → partial, own item, no options (never its own refs)', () => {
      const r = costLines(kitchen(), [row({ order_item_id: 'KR', return_of: 'K', is_remake: 1, option_refs_json: JSON.stringify([{ option_id: 'O_SPICY', quantity: 1 }]) })], CTX);
      expect(byId(r, 'KR')).toMatchObject({ cost_status: 'partial', line_cost_minor: 30_000 });
      expect(byId(r, 'KR').recipe_version_ids.options).toEqual([]);
    });

    it('[08c C6] remake status: original no_recipe + costed child → partial at the child cost; costed original + no-recipe child → partial', () => {
      const a = costLines(kitchen(), [
        row({ order_item_id: 'KR', return_of: 'K', is_remake: 1, orig_item_id: 'I_NONE', orig_sale_unit: 'piece', orig_quantity: 1, orig_linked_json: JSON.stringify([{ item_id: 'I_RAITA', quantity: 1 }]) }),
      ], CTX);
      expect(byId(a, 'KR')).toMatchObject({ cost_status: 'partial', line_cost_minor: 2_000 });
      const b = costLines(kitchen(), [
        row({ order_item_id: 'KR', return_of: 'K', is_remake: 1, orig_item_id: 'I_KP', orig_sale_unit: 'piece', orig_quantity: 1, orig_linked_json: JSON.stringify([{ item_id: 'I_NONE', quantity: 1 }]) }),
      ], CTX);
      expect(byId(b, 'KR')).toMatchObject({ cost_status: 'partial', line_cost_minor: 30_000 });
      expect(byId(b, 'KR').recipe_version_ids.linked).toEqual([{ item_id: 'I_NONE', recipe_version_id: null, quantity: 1 }]);
    });

    it('[08c C17] a repeated order_item_id is costed once (first row wins)', () => {
      const r = costLines(kitchen(), [row({ order_item_id: 'K' }), row({ order_item_id: 'K', item_id: 'I_NAAN' })], CTX);
      expect(all(r)).toHaveLength(1);
      expect(byId(r, 'K').line_cost_minor).toBe(30_000);
      expect(r.skipped).toEqual([{ order_item_id: 'K', reason: 'duplicate' }]);
    });

    it('[08c C6] an option_child line is costed as its own item line', () => {
      const r = costLines(kitchen(), [row({ order_item_id: 'K', quantity: 2, units: 2 }), row({ order_item_id: 'KC', line_kind: 'option_child', parent_order_item_id: 'K', item_id: 'I_RAITA', quantity: 2, units: 2 })], CTX);
      expect(byId(r, 'KC')).toMatchObject({ line_kind: 'option_child', parent_order_item_id: 'K', line_cost_minor: 4_000, cost_status: 'costed' });
      expect(byId(r, 'KC').recipe_version_ids).toEqual({ item: 'V-RAITA', options: [], linked: [] });
    });

    it('[08c C4a] a re-costed g deal_part goes to weight_change without its header (the header cost is informational)', () => {
      const [, part] = dealRows();
      const r = costLines(kitchen(), [{ ...part!, quantity: 600, recost: 1 }], CTX);
      expect(r.new_lines).toEqual([]);
      expect(r.weight_change[0]!.lines.map((l) => [l.order_item_id, l.line_cost_minor])).toEqual([['P1', 54_400]]);
      expectParses(r);
    });

    it('[08c #14] no placing day: a line below the first open and one after → only the second costed', () => {
      const r = costLines(kitchen(), [row({ order_item_id: 'EARLY', business_day_id: null }), row({ order_item_id: 'LATE' })], CTX);
      expect(all(r).map((l) => l.order_item_id)).toEqual(['LATE']);
      expect(r.skipped).toEqual([{ order_item_id: 'EARLY', reason: 'no_business_day' }]);
    });
  });
});
