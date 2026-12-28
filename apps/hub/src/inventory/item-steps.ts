// 08 v1.4.6 Part D E3-14: the ONE reader of an item's fold steps and of the history its average starts from. The
// projection's recompute and ReverseInventoryEntry (its guard and its result) both read here, so a correction answers
// what the projection stores after it.
import type { CostHistory, ItemStep, Unit } from '@pos/domain';
import type Database from 'better-sqlite3';

export type MoveKind = 'received' | 'transfer_in' | 'waste_raw' | 'waste_cooked';

/** 1 when the item is in that day's frozen cooked set (S2 / v0.4 N-2): the same rule live and on recompute. */
export const IN_COOKED_SET = (day: string, item: string) =>
  `EXISTS (SELECT 1 FROM inventory_day_sets d, json_each(d.cooked_item_ids) j WHERE d.business_day_id = ${day} AND j.value = ${item})`;

/**
 * ⚠️ 08 v1.4.8 E5-12: the `order_seq` of a line whose goods were in that day's count: just before the item's first count
 * of the day, and before the day set that holds the item, so a restart (E3-14) never leaves it out. NULL = no count.
 */
export const COUNTED_PLACE = (day: string, item: string) =>
  `(SELECT MIN(c.first, COALESCE((SELECT s.frozen_seq FROM inventory_day_sets s, json_each(s.a_item_ids) j WHERE s.business_day_id = ${day} AND j.value = ${item}), c.first)) - 1
     FROM (SELECT MIN(seq) AS first FROM inventory_count_history WHERE business_day_id = ${day} AND stock_item_id = ${item}) c)`;

/** An item's moves, reversed lines out; `event_id <> ?`: an entry about to be reversed is not marked yet (v0.4 n-6). */
const ITEM_MOVES = `SELECT move, stock_unit, qty_stock_units, price_total_minor, day_seq, order_seq, seq, line_no
  FROM inventory_moves WHERE stock_item_id = ? AND reversed = 0 AND event_id <> ? ORDER BY order_seq, seq, line_no`;

const ITEM_COUNTS = `SELECT h.day_seq, h.stock_unit, h.qty_stock_units, h.seq, ${IN_COOKED_SET('h.business_day_id', 'h.stock_item_id')} AS cooked
  FROM inventory_count_history h WHERE h.stock_item_id = ? ORDER BY h.seq`;

/** The opened days, the day sets, and which of `?`'s items have a cost row (asked only when a set restarts): one read. */
const HISTORY = `SELECT 'day' AS k, opened_seq AS seq, NULL AS day_seq, NULL AS ids FROM inventory_opened_days
UNION ALL
SELECT 'set', s.frozen_seq, COALESCE(o.opened_seq, s.frozen_seq), s.a_item_ids
  FROM inventory_day_sets s LEFT JOIN inventory_opened_days o ON o.business_day_id = s.business_day_id
UNION ALL
SELECT 'item', 0, NULL, stock_item_id FROM inventory_item_cost WHERE stock_item_id IN (SELECT value FROM json_each(?))
 ORDER BY 1, 2`;

export function moveStep(m: MoveKind, qty: number, price: string | null, at: { day_seq: number; order_seq: number; seq: number; line_no: number; stock_unit: Unit }): ItemStep {
  if (m === 'waste_cooked') return { kind: 'cooked_waste', ...at, qty };
  return { kind: 'move', ...at, qty_signed: m === 'waste_raw' ? -qty : qty, price_total_minor: price };
}

/** An item's stored steps (any unit; the fold keeps the current run). 2 statements. */
export function itemSteps(db: Database.Database, stock_item_id: string, without_event_id = ''): ItemStep[] {
  const moves = db.prepare(ITEM_MOVES).all(stock_item_id, without_event_id) as Array<{
    move: MoveKind;
    stock_unit: Unit;
    qty_stock_units: number;
    price_total_minor: number | bigint | null;
    day_seq: number;
    order_seq: number;
    seq: number;
    line_no: number;
  }>;
  const counts = db.prepare(ITEM_COUNTS).all(stock_item_id) as Array<{ day_seq: number; stock_unit: Unit; qty_stock_units: number | null; seq: number; cooked: number }>;
  return [
    ...moves.map((m) => moveStep(m.move, m.qty_stock_units, m.price_total_minor === null ? null : String(m.price_total_minor), m)),
    ...counts.map(
      (c): ItemStep => ({
        kind: c.cooked === 1 ? 'cooked_count' : 'raw_count',
        day_seq: c.day_seq,
        order_seq: c.seq,
        seq: c.seq,
        line_no: 0, // a count is a single-item event
        stock_unit: c.stock_unit,
        qty: c.qty_stock_units,
      }),
    ),
  ];
}

export interface CostHistories {
  of(stock_item_id: string): CostHistory;
  /** of the ids asked for: those with a cost row */
  with_cost: string[];
}

/** E3-14: every item's history, from the day sets and the opened days. 1 statement. */
export function costHistories(db: Database.Database, ids: readonly string[] = []): CostHistories {
  const rows = db.prepare(HISTORY).all(JSON.stringify(ids)) as Array<{ k: 'day' | 'set' | 'item'; seq: number; day_seq: number | null; ids: string | null }>;
  const opened = rows.filter((r) => r.k === 'day').map((r) => r.seq);
  const sets = rows.filter((r) => r.k === 'set').map((r) => ({ frozen_seq: r.seq, day_seq: r.day_seq!, a: new Set(JSON.parse(r.ids!) as string[]) }));
  return {
    of: (id) => ({ opened, sets: sets.map(({ frozen_seq, day_seq, a }) => ({ frozen_seq, day_seq, holds: a.has(id) })) }),
    with_cost: rows.filter((r) => r.k === 'item').map((r) => r.ids!),
  };
}
