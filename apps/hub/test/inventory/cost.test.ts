// 08 v1.4 Part D S6, S8, S18, S19, §4.2 (todaysCost, TodaysCostWire), Dp-16 (D§11 step 7; 08d plan h2): today's cost
// of an A-item (MWA for an ingredient with an average, else the 08a menu cost, else none — never 0), its wire with
// display_per, the unit adapter and the S19 large-quantity guard (apps/hub/src/inventory/cost.ts). The cost row read
// runs on the real 0043 table and is metered.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildCostInputs, DomainError, initialFoldState, stepItemCost, type CostInputs, type ItemFoldState, type ItemStep } from '@pos/domain';
import { TodaysCostWire } from '@pos/events';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { guardLargeQuantity, itemUnitRows, narrowStockUnit, todaysCost, todaysCostFromRow, toTodaysCostWire, type ItemCostRow } from '../../src/inventory/cost';
import { statementCounter } from '../helpers/statement-counter';

const MIGRATION = fileURLToPath(new URL('../../src/db/migrations/0043_inventory.sql', import.meta.url));
const BRANCH = 'B1';
const NOW = 1_800_000_000_000;
const AT = { branch_id: BRANCH, now_ms: NOW };

const item = (id: string, kind: string, stock_unit = 'g') => ({ stock_item_id: id, kind, name: id, code: null, stock_unit, cost_category: 'food', is_a_item: true });
const price = (price_id: string, stock_item_id: string, o: { branch_id?: string | null; minor: string; qty: string; den?: string; stock_unit?: string; created_at?: number; valid_until_at?: number | null }) => ({
  price_id,
  stock_item_id,
  branch_id: o.branch_id ?? null,
  kind: 'manual',
  unit_name: 'x',
  stock_unit: o.stock_unit ?? 'g',
  price_minor: o.minor,
  stock_qty_num: o.qty,
  stock_qty_den: o.den ?? '1',
  created_at: o.created_at ?? 1,
  valid_until_at: o.valid_until_at ?? null,
});

/**
 * beef (ingredient g): every-branch Rs 1 200 / kg, B1 Rs 1 300 / kg · TP1 (packet in g, item unit "pkt" = 1 000 g, as
 * the P0.6 sheet kit's TP-1): Rs 1 500 per pkt · ghee (ingredient ml): no price · fish (ingredient g): only an expired
 * price · PAYE_COOKED (prepared piece) · ODD (ingredient, stock unit "kg"): priced but unreadable. `tp1Kind` re-kinds
 * TP1 (G-6: the kind is read from the config applied at read time).
 */
function inputs(tp1Kind = 'packet', o: { beefUnit?: 'g' | 'piece'; tp1Unit?: 'g' | 'piece'; piecePrices?: boolean } = {}): CostInputs {
  return buildCostInputs({
    items: [item('beef', 'ingredient', o.beefUnit ?? 'g'), item('TP1', tp1Kind, o.tp1Unit ?? 'g'), item('ghee', 'ingredient', 'ml'), item('fish', 'ingredient'), item('PAYE_COOKED', 'prepared', 'piece'), item('ODD', 'ingredient', 'kg')],
    units: [
      { stock_item_id: 'beef', unit_name: 'Pcs', factor_num: '200', factor_den: '1' },
      { stock_item_id: 'beef', unit_name: 'half', factor_num: '1', factor_den: '2' },
      { stock_item_id: 'TP1', unit_name: 'pkt', factor_num: '1000', factor_den: '1' },
    ],
    prices: [
      price('P1', 'beef', { minor: '120000', qty: '1000' }),
      price('P2', 'beef', { branch_id: BRANCH, minor: '130000', qty: '1000' }),
      price('P3', 'TP1', { minor: '150000', qty: '1000' }),
      price('P4', 'fish', { minor: '90000', qty: '1000', valid_until_at: NOW }),
      price('P5', 'ODD', { minor: '1000', qty: '1', stock_unit: 'kg' }),
      // [08d G-10] menu prices in piece (read only when the config has the item in piece): beef Rs 250 per piece (25 000 minor),
      // TP1 Rs 40 per piece
      ...(o.piecePrices === true
        ? [price('P6', 'beef', { minor: '25000', qty: '1', stock_unit: 'piece' }), price('P7', 'TP1', { minor: '4000', qty: '1', stock_unit: 'piece' })]
        : []),
    ],
    yields: [],
    recipes: [],
  });
}

let db: Database.Database;
beforeEach(() => {
  db = new Database(':memory:');
  db.exec(readFileSync(MIGRATION, 'utf8'));
});
afterEach(() => db.close());

/** An `inventory_item_cost` row as the projection writes it: the fold's figures in its unit (G-7 b; default g). */
function costRow(stock_item_id: string, avg_micro: string | null, o: { unit?: 'g' | 'piece' | null; max_seen?: number | null } = {}): void {
  db.prepare(
    `INSERT OR REPLACE INTO inventory_item_cost (stock_item_id, fold_state, avg_micro, on_hand_stock_units, max_seen, stock_unit, unit_from_seq, updated_seq) VALUES (?, '{}', ?, 0, ?, ?, 1, 1)`,
  ).run(stock_item_id, avg_micro, o.max_seen ?? null, o.unit === undefined ? 'g' : o.unit);
}

/** A cost row from a fold state (the projection's upsert columns). */
function costRowOf(stock_item_id: string, s: ItemFoldState): void {
  costRow(stock_item_id, s.avg_micro, { unit: s.stock_unit === 'ml' ? null : s.stock_unit, max_seen: s.max_seen });
}

const receipt = (seq: number, qty: number, price_total_minor: string, stock_unit: 'g' | 'piece'): ItemStep => ({ kind: 'move', order_seq: seq, seq, line_no: 0, day_seq: 1, stock_unit, qty_signed: qty, price_total_minor });

describe('[08d h2] Dp-16 unit adapter', () => {
  it('[08d h2] ItemUnitRow from CostUnit: unit_row_id = name, base_unit = the item stock unit, created_at 0', () => {
    const inp = inputs();
    expect(itemUnitRows(inp, inp.items.get('beef')!)).toEqual([
      { unit_row_id: 'pcs', unit_name: 'pcs', base_unit: 'g', factor_num: 200n, factor_den: 1n, created_at: 0 },
      { unit_row_id: 'half', unit_name: 'half', base_unit: 'g', factor_num: 1n, factor_den: 2n, created_at: 0 },
    ]);
    expect(itemUnitRows(inp, inp.items.get('TP1')!)).toEqual([{ unit_row_id: 'pkt', unit_name: 'pkt', base_unit: 'g', factor_num: 1000n, factor_den: 1n, created_at: 0 }]);
    expect(itemUnitRows(inp, inp.items.get('ghee')!)).toEqual([]);
    expect(itemUnitRows(inp, inp.items.get('ODD')!)).toEqual([]);
  });

  it('[08d h2] stock units narrow to g / ml / piece; anything else is unreadable (null)', () => {
    expect(['g', 'ml', 'piece', 'kg', 'G', ''].map(narrowStockUnit)).toEqual(['g', 'ml', 'piece', null, null, null]);
  });
});

describe('[08d h2] S6 todaysCost', () => {
  it('[08d h2] an ingredient with an average → its avg_micro, source mwa; from a passed row 0 statements, from the db 1', () => {
    const inp = inputs();
    costRow('beef', '125500000');
    const meter = statementCounter(db);
    expect(todaysCostFromRow(inp, 'beef', { avg_micro: '125500000', max_seen: null, stock_unit: 'g' }, AT)).toEqual({ unit_cost_micro: 125_500_000n, source: 'mwa' });
    expect(meter.count).toBe(0);
    expect(todaysCost(db, inp, 'beef', AT)).toEqual({ unit_cost_micro: 125_500_000n, source: 'mwa' });
    expect(meter.count).toBe(1);
  });

  it('[08d h2] an ingredient without an average → the 08a menu cost (branch row first), divRound(num × 10⁶, den), source menu', () => {
    const inp = inputs();
    expect(todaysCostFromRow(inp, 'beef', null, AT)).toEqual({ unit_cost_micro: 130_000_000n, source: 'menu' });
    expect(todaysCostFromRow(inp, 'beef', { avg_micro: null, max_seen: null, stock_unit: 'g' }, { branch_id: 'B2', now_ms: NOW })).toEqual({ unit_cost_micro: 120_000_000n, source: 'menu' });
    costRow('beef', null);
    const meter = statementCounter(db);
    expect(todaysCost(db, inp, 'beef', AT)).toEqual({ unit_cost_micro: 130_000_000n, source: 'menu' });
    expect(todaysCost(db, inp, 'ghee', AT)).toBeNull(); // no row, no price
    expect(meter.count).toBe(2);
  });

  it("[08d #1] a packet's cost is always menu (m-3; G-6: its fold may hold an avg in its current unit, todaysCost never reads it)", () => {
    const inp = inputs();
    // Rs 1 500 per pkt of 1 000 g = 150 minor per g = 150 000 000 µ-minor
    expect(todaysCostFromRow(inp, 'TP1', { avg_micro: '999', max_seen: 10, stock_unit: 'g' }, AT)).toEqual({ unit_cost_micro: 150_000_000n, source: 'menu' });
    // its priced receipt folded (G-6: like any item), in the packet's current unit: still menu
    costRowOf('TP1', stepItemCost(initialFoldState(), receipt(3, 1_200, '360000', 'g')));
    expect(todaysCost(db, inp, 'TP1', AT)).toEqual({ unit_cost_micro: 150_000_000n, source: 'menu' });
    // [08d G-10] a packet re-united to piece with a piece receipt: menu in piece (Rs 40 = 4 000 minor), never the piece average
    costRowOf('TP1', stepItemCost(initialFoldState(), receipt(4, 10, '50000', 'piece')));
    expect(todaysCost(db, inputs('packet', { tp1Unit: 'piece', piecePrices: true }), 'TP1', AT)).toEqual({ unit_cost_micro: 4_000_000_000n, source: 'menu' });
  });

  it("[08d G-6] kind changes packet → raw: older receipts' avg is now used", () => {
    // a priced receipt of TP1 while it is a packet: the projection folds it like any item (G-6: no kind at apply time)
    const s = stepItemCost(initialFoldState(), receipt(7, 2_000, '250000', 'g'));
    expect(s.avg_micro).toBe('125000000'); // Rs 2 500 / 2 000 g = 125 minor per g
    costRowOf('TP1', s);
    expect(todaysCost(db, inputs('packet'), 'TP1', AT)).toEqual({ unit_cost_micro: 150_000_000n, source: 'menu' });
    // the owner re-kinds TP1 as a raw ingredient (same stock unit g); the next read uses the older receipts' average
    expect(todaysCost(db, inputs('ingredient'), 'TP1', AT)).toEqual({ unit_cost_micro: 125_000_000n, source: 'mwa' });
    // and back to a packet: menu again, the stored average untouched
    expect(todaysCost(db, inputs('packet'), 'TP1', AT)).toEqual({ unit_cost_micro: 150_000_000n, source: 'menu' });
  });

  it('[08d h2] none (null, never 0): no price, an expired price, a prepared item, an unknown item, an unreadable stock unit', () => {
    const inp = inputs();
    expect(todaysCostFromRow(inp, 'ghee', null, AT)).toBeNull();
    expect(todaysCostFromRow(inp, 'fish', null, AT)).toBeNull();
    expect(todaysCostFromRow(inp, 'PAYE_COOKED', { avg_micro: '5', max_seen: null, stock_unit: 'piece' }, AT)).toBeNull();
    expect(todaysCostFromRow(inp, 'nope', null, AT)).toBeNull();
    expect(todaysCostFromRow(inp, 'ODD', null, AT)).toBeNull();
  });
});

describe('[08d G-10] today\'s cost and the S19 guard read only the current unit\'s history (owner ruling a: stateForUnit)', () => {
  // beef's g history: Rs 1 440 for 12 000 g (120 minor per g), max_seen 12 000
  const gHistory = () => stepItemCost(initialFoldState(), receipt(5, 12_000, '1440000', 'g'));

  it('[08d G-10] the config changes g → piece with no piece step: today\'s cost is menu (or null), never the g average', () => {
    costRowOf('beef', gHistory());
    expect(todaysCost(db, inputs(), 'beef', AT)).toEqual({ unit_cost_micro: 120_000_000n, source: 'mwa' });
    // beef is now in piece: the stored row is a g row — no history in piece
    expect(todaysCost(db, inputs('packet', { beefUnit: 'piece', piecePrices: true }), 'beef', AT)).toEqual({ unit_cost_micro: 25_000_000_000n, source: 'menu' });
    expect(todaysCost(db, inputs('packet', { beefUnit: 'piece' }), 'beef', AT)).toBeNull(); // no piece price: none, never the g avg
    // a row with no unit yet (no step) is no history either
    costRow('beef', '777', { unit: null });
    expect(todaysCost(db, inputs(), 'beef', AT)).toEqual({ unit_cost_micro: 130_000_000n, source: 'menu' });
  });

  it('[08d G-10] g → piece → g with nothing recorded: the g history is used again', () => {
    costRowOf('beef', gHistory());
    expect(todaysCost(db, inputs('packet', { beefUnit: 'piece', piecePrices: true }), 'beef', AT)).toEqual({ unit_cost_micro: 25_000_000_000n, source: 'menu' });
    // back to g, no step in piece was ever recorded: the fold is still the g run
    expect(todaysCost(db, inputs(), 'beef', AT)).toEqual({ unit_cost_micro: 120_000_000n, source: 'mwa' });
  });

  it('[08d G-10] after a piece receipt the piece average is used, never mixed with g', () => {
    // 40 pieces for Rs 2 000 = 50 minor per piece: the fold restarts in piece (G-7 b)
    const s = stepItemCost(gHistory(), receipt(9, 40, '200000', 'piece'));
    expect(s).toMatchObject({ avg_micro: '5000000000', max_seen: 40, stock_unit: 'piece' });
    costRowOf('beef', s);
    expect(todaysCost(db, inputs('packet', { beefUnit: 'piece', piecePrices: true }), 'beef', AT)).toEqual({ unit_cost_micro: 5_000_000_000n, source: 'mwa' });
    // a read in g now (config back to g, no g step since): no g history — menu, not the piece average nor the old g one
    expect(todaysCost(db, inputs(), 'beef', AT)).toEqual({ unit_cost_micro: 130_000_000n, source: 'menu' });
  });

  it('[08d G-10] S19: the large-quantity guard reads max_seen only when the units match; otherwise no guard history', () => {
    costRowOf('beef', gHistory()); // max_seen 12 000 g
    const row = db.prepare('SELECT avg_micro, max_seen, stock_unit FROM inventory_item_cost WHERE stock_item_id = ?').get('beef') as ItemCostRow;
    const line = { stock_item_id: 'beef', qty_stock_units: 60_001 };
    expect(() => guardLargeQuantity(line, row, 'g')).toThrow(DomainError);
    expect(() => guardLargeQuantity({ ...line, qty_stock_units: 60_000 }, row, 'g')).not.toThrow();
    // the item is now in piece: the g max_seen is not a piece figure — no guard history
    expect(() => guardLargeQuantity(line, row, 'piece')).not.toThrow();
    // after a piece receipt (max_seen 40 pieces): the guard is on the piece figure
    const s = stepItemCost(gHistory(), receipt(9, 40, '200000', 'piece'));
    const piece = { avg_micro: s.avg_micro, max_seen: s.max_seen, stock_unit: s.stock_unit };
    expect(() => guardLargeQuantity({ stock_item_id: 'beef', qty_stock_units: 201 }, piece, 'piece')).toThrow(DomainError);
    expect(() => guardLargeQuantity({ stock_item_id: 'beef', qty_stock_units: 60_001 }, piece, 'g')).not.toThrow();
  });
});

describe('[08d h2] §4.2 TodaysCostWire', () => {
  it('[08d h2] µ-minor as a decimal string, display_per per kg / l / piece (08a displayPer), null stays null', () => {
    const kg = toTodaysCostWire({ unit_cost_micro: 125_500_000n, source: 'mwa' }, 'g');
    expect(kg).toEqual({ unit_cost_micro: '125500000', source: 'mwa', display_per: { unit: 'kg', minor: '125500' } });
    expect(TodaysCostWire.parse(kg)).toEqual(kg);
    expect(toTodaysCostWire({ unit_cost_micro: 233_333_333n, source: 'menu' }, 'piece')).toEqual({ unit_cost_micro: '233333333', source: 'menu', display_per: { unit: 'piece', minor: '233' } });
    expect(toTodaysCostWire({ unit_cost_micro: 1_500n, source: 'menu' }, 'ml')).toEqual({ unit_cost_micro: '1500', source: 'menu', display_per: { unit: 'l', minor: '2' } });
    expect(toTodaysCostWire(null, 'g')).toBeNull();
  });
});

describe('[08d h2] S19 large-quantity guard', () => {
  const err = (fn: () => void) => {
    try {
      fn();
    } catch (e) {
      if (e instanceof DomainError) return [e.code, e.details];
      throw e;
    }
    return null;
  };

  it('[08d h2] above 5 × max_seen without confirm_large → 422 INVENTORY_LARGE_QUANTITY; at 5 ×, confirmed, or nothing seen → passes', () => {
    const seen = { avg_micro: null, max_seen: 20_000, stock_unit: 'g' };
    expect(err(() => guardLargeQuantity({ stock_item_id: 'beef', qty_stock_units: 100_001 }, seen, 'g'))).toEqual([
      'INVENTORY_LARGE_QUANTITY',
      { stock_item_id: 'beef', qty_stock_units: 100_001, max_seen: 20_000 },
    ]);
    expect(err(() => guardLargeQuantity({ stock_item_id: 'beef', qty_stock_units: 100_000 }, seen, 'g'))).toBeNull();
    expect(err(() => guardLargeQuantity({ stock_item_id: 'beef', qty_stock_units: 185_000, confirm_large: true }, seen, 'g'))).toBeNull();
    expect(err(() => guardLargeQuantity({ stock_item_id: 'beef', qty_stock_units: 185_000_000 }, null, 'g'))).toBeNull();
    expect(err(() => guardLargeQuantity({ stock_item_id: 'beef', qty_stock_units: 185_000_000 }, { ...seen, max_seen: null }, 'g'))).toBeNull();
  });
});
