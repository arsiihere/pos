// 08 v1.4 Part D S6, S8, S18, S19, §4.2 (todaysCost, TodaysCostWire), Dp-16 (D§11 step 7; 08d plan h2): today's cost
// of an A-item (MWA for an ingredient with an average, else the 08a menu cost, else none — never 0), its wire with
// display_per, the unit adapter and the S19 large-quantity guard (apps/hub/src/inventory/cost.ts). The cost row read
// runs on the real 0043 table and is metered.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildCostInputs, DomainError, initialFoldState, stepItemCost, type CostInputs } from '@pos/domain';
import { TodaysCostWire } from '@pos/events';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { guardLargeQuantity, itemUnitRows, narrowStockUnit, todaysCost, todaysCostFromRow, toTodaysCostWire } from '../../src/inventory/cost';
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
function inputs(tp1Kind = 'packet'): CostInputs {
  return buildCostInputs({
    items: [item('beef', 'ingredient'), item('TP1', tp1Kind), item('ghee', 'ingredient', 'ml'), item('fish', 'ingredient'), item('PAYE_COOKED', 'prepared', 'piece'), item('ODD', 'ingredient', 'kg')],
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

function costRow(stock_item_id: string, avg_micro: string | null): void {
  db.prepare(
    `INSERT INTO inventory_item_cost (stock_item_id, fold_state, avg_micro, on_hand_stock_units, max_seen, updated_seq) VALUES (?, '{}', ?, 0, NULL, 1)`,
  ).run(stock_item_id, avg_micro);
}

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
    expect(todaysCostFromRow(inp, 'beef', { avg_micro: '125500000' }, AT)).toEqual({ unit_cost_micro: 125_500_000n, source: 'mwa' });
    expect(meter.count).toBe(0);
    expect(todaysCost(db, inp, 'beef', AT)).toEqual({ unit_cost_micro: 125_500_000n, source: 'mwa' });
    expect(meter.count).toBe(1);
  });

  it('[08d h2] an ingredient without an average → the 08a menu cost (branch row first), divRound(num × 10⁶, den), source menu', () => {
    const inp = inputs();
    expect(todaysCostFromRow(inp, 'beef', null, AT)).toEqual({ unit_cost_micro: 130_000_000n, source: 'menu' });
    expect(todaysCostFromRow(inp, 'beef', { avg_micro: null }, { branch_id: 'B2', now_ms: NOW })).toEqual({ unit_cost_micro: 120_000_000n, source: 'menu' });
    costRow('beef', null);
    const meter = statementCounter(db);
    expect(todaysCost(db, inp, 'beef', AT)).toEqual({ unit_cost_micro: 130_000_000n, source: 'menu' });
    expect(todaysCost(db, inp, 'ghee', AT)).toBeNull(); // no row, no price
    expect(meter.count).toBe(2);
  });

  it("[08d h2] a packet's cost is always menu (m-3; G-6: its fold may hold an avg, todaysCost never reads it)", () => {
    const inp = inputs();
    // Rs 1 500 per pkt of 1 000 g = 150 minor per g = 150 000 000 µ-minor
    expect(todaysCostFromRow(inp, 'TP1', { avg_micro: '999' }, AT)).toEqual({ unit_cost_micro: 150_000_000n, source: 'menu' });
  });

  it("[08d G-6] kind changes packet → raw: older receipts' avg is now used", () => {
    // a priced receipt of TP1 while it is a packet: the projection folds it like any item (G-6: no kind at apply time)
    const s = stepItemCost(initialFoldState(), { kind: 'move', order_seq: 7, seq: 7, day_seq: 1, qty_signed: 2_000, price_total_minor: '250000' });
    expect(s.avg_micro).toBe('125000000'); // Rs 2 500 / 2 000 g = 125 minor per g
    costRow('TP1', s.avg_micro);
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
    expect(todaysCostFromRow(inp, 'PAYE_COOKED', { avg_micro: '5' }, AT)).toBeNull();
    expect(todaysCostFromRow(inp, 'nope', null, AT)).toBeNull();
    expect(todaysCostFromRow(inp, 'ODD', null, AT)).toBeNull();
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
    expect(err(() => guardLargeQuantity({ stock_item_id: 'beef', qty_stock_units: 100_001 }, 20_000))).toEqual([
      'INVENTORY_LARGE_QUANTITY',
      { stock_item_id: 'beef', qty_stock_units: 100_001, max_seen: 20_000 },
    ]);
    expect(err(() => guardLargeQuantity({ stock_item_id: 'beef', qty_stock_units: 100_000 }, 20_000))).toBeNull();
    expect(err(() => guardLargeQuantity({ stock_item_id: 'beef', qty_stock_units: 185_000, confirm_large: true }, 20_000))).toBeNull();
    expect(err(() => guardLargeQuantity({ stock_item_id: 'beef', qty_stock_units: 185_000_000 }, null))).toBeNull();
  });
});
