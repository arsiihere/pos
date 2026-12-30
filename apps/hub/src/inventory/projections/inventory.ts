import {
  foldItemCost,
  onHand,
  stepItemCost,
  initialFoldState,
  RESTART_DAYS,
  type ItemFoldState,
  type ItemStep,
  type Unit,
} from '@pos/domain';
import type {
  CountRecordedPayload,
  DailySheetClosedPayload,
  GoodsReceivedPayload,
  InventoryEntryReversedPayload,
  PosEvent,
  ReceiptPricedPayload,
  StockTransferReceivedPayload,
  WasteRecordedPayload,
} from '@pos/events';
import type Database from 'better-sqlite3';
import { chargedQty } from '../../purchase/charged.js';
import { costHistories, COUNTED_PLACE, IN_COOKED_SET, itemSteps, moveStep, type CostHistories, type MoveKind } from '../item-steps.js';
import type { Projection, ProjectionRegistry } from '../../projections/registry.js';

// 08 v1.4 Part D §5.2 "Projection group", Dp-13, Dp-2, S7, S9, S19, §6.1–§6.5 "apply" (D§11 step 6; 08d plan h1). ONE
// projection `inventory` (one name, one checkpoint, one `reset`, one catch-up) over the six inventory event types into
// the six tables of 0043 (⚠️ 08 v1.4.6: + 0051, `inventory_opened_days`; ⚠️ 08 v1.4.8: + 0052, `inventory_receipts`). Apply order per event: moves / count history / counts / day set → item cost → sheets. Every
// event's apply first reads its own `day_seq` (the BusinessDayOpened row's `seq`, looked up by the `event_id` PK,
// 1 statement, v0.3 m-1). Live and catch-up (and so a
// rebuild: `reset` + catch-up) run this same code, so the tables are a pure function of the events (test #22).
//
// Per-event statements (metered by rebuild.int.test.ts):
//   GoodsReceived / StockTransferReceived / WasteRecorded   1 + 2 × lines   (move insert + cost upsert, `stepItemCost`)
//   … as a replacement (`replaces_event_id`, Dp-2)            1 + lines + 3 × items (insert with the reversed event's
//                                                             `order_seq`; recompute each item; never a tail step)
//   CountRecorded                                            1 + 2 + 1 cost upsert (raw or cooked, G-5) (+1 day-set
//                                                             INSERT OR IGNORE when it carries `required_set`)
//   InventoryEntryReversed                                   1 + 1 (mark reversed) + 3 × reversed items
//                                                             (⚠️ 08 v1.4.6 E3-14: the event that stores a day set + 1
//                                                             UPDATE; a restart set also + 1 + 3 per held item with a
//                                                             cost row; a replacement and a reversal + 1 history read)
//   BusinessDayOpened                                        1
//   ⚠️ 08 v1.4.8: a GoodsReceived + 1 (its receipt row), a reversal + 1 (the row's mark); one whose goods were already
//   counted (E5-12) is placed before that count and recomputed, as a replacement
//   ReceiptPriced                                            1 + 1 (the row) + priced lines + 1 + 3 per priced item
//   DailySheetClosed                                         1 + 1 (`daily_sheets` upsert, out_of_date = 0)
// A live step needs the item's current fold state: the move / count-history INSERT returns it (`RETURNING` a scalar
// subquery on `inventory_item_cost`), so the read is part of the insert statement (no extra statement). This holds
// only while no trigger exists on these tables and no statement upserts `inventory_item_cost` together with the insert:
// the subquery must see the row as the previous event's apply left it.
// A recompute = 1 moves read (not reversed) + 1 count-history read, in `(order_seq, seq, line_no)` order, `foldItemCost`,
// 1 upsert. Every step carries `line_no` (the stored `inventory_moves.line_no`; 0 for a single-item event: a waste row
// is stored at line 0, a count has none), the last tiebreak of `compareSteps`; live steps one event's lines in line_no
// order too, so two lines of one item in one event fold the same live, on recompute and on rebuild.
//
// G-7 (b): each `inventory_moves` / `inventory_count_history` row keeps its event line's frozen `stock_unit`; every step
// carries it. Live: `stepItemCost` restarts the fold when the step's unit differs from the stored state's
// (`fold_state.stock_unit`). Recompute and rebuild: `foldItemCost` folds only `unitRun` (the rows from the last unit
// change on, by `seq`), so g and piece never meet in one sum, and a flip back starts a fresh run (the old run is not
// revived). `inventory_item_cost.stock_unit` / `unit_from_seq` = the fold state's. A unit change is the one seen in the
// steps (G-10 a); reads compare it with the item's current unit (h2 / h6 / c1, not here).
//
// No snapshot read (owner G-6): the tables are a pure function of the events, whatever config is applied (or none, as
// in boot catch-up before step 5). Packets fold like any item (a priced line moves the average; "a packet's cost is
// always its menu cost" is `todaysCost`'s rule, h2). Raw vs cooked count = the day's frozen set
// (`required_set` of the day's first CountRecorded → `inventory_day_sets.cooked_item_ids`), live and on recompute
// alike; cooked waste = `stage`. An item ticked as cooked after the day's first count is not in that set: its counts
// that day fold as raw (anchor, on_hand). Harmless: for a cooked item nothing reads on_hand / anchor (the cooked guard
// reads max_seen, which a raw and a cooked count raise alike; a cooked item is valued at close, S11).
// µ-minor values TEXT (decimal strings); `price_total_minor` INTEGER as §5.2 (≤ 10¹⁰); quantities INTEGER.

export const INVENTORY_PROJECTION = 'inventory';

export const INVENTORY_EVENT_TYPES = [
  'GoodsReceived',
  'StockTransferReceived',
  'WasteRecorded',
  'CountRecorded',
  'InventoryEntryReversed',
  'DailySheetClosed',
  'ReceiptPriced', // ⚠️ 08 v1.4.8 E5-6
  'BusinessDayOpened', // ⚠️ 08 v1.4.6 E3-14: the opened days, so a rebuild of `inventory` alone finds them
] as const;

export const INVENTORY_TABLES = [
  'inventory_moves',
  'inventory_count_history',
  'inventory_counts',
  'inventory_day_sets',
  'inventory_item_cost',
  'daily_sheets',
  'inventory_opened_days',
  'inventory_receipts',
] as const;

/** Warnings (ids only, §7): a fallback taken. console.warn as JSON (the apply-directory.ts pattern; no logger binding). */
export type InventoryWarn = (fields: Record<string, string | number>, msg: string) => void;

const consoleWarn: InventoryWarn = (fields, msg) => console.warn(JSON.stringify({ msg, ...fields }));

interface MoveLine {
  line_no: number;
  stock_item_id: string;
  move: MoveKind;
  stock_unit: Unit;
  qty: number;
  piece_count: number | null;
  price_total_minor: string | null;
  unit_cost_micro: string | null;
  unit_cost_source: string | null;
  /** ⚠️ 15 v0.3 O-27: good + bad they charged for; null = as it came */
  charged_qty?: number | null;
}

const DAY_SEQ = `SELECT seq FROM events WHERE event_id = ? AND event_type = 'BusinessDayOpened'`;

const MOVE_COLUMNS = `(event_id, line_no, business_day_id, day_seq, stock_item_id, move, stock_unit, qty_stock_units,
  piece_count, price_total_minor, unit_cost_micro, unit_cost_source, actor_id, business_date, seq, charged_qty, order_seq)`;
const MOVE_VALUES = `@event_id, @line_no, @business_day_id, @day_seq, @stock_item_id, @move, @stock_unit, @qty,
  @piece_count, @price_total_minor, @unit_cost_micro, @unit_cost_source, @actor_id, @business_date, @seq, @charged_qty`;

/** A live move: its own seq is its order_seq; returns the item's fold state as it stood before this line. */
const INSERT_MOVE = `INSERT INTO inventory_moves ${MOVE_COLUMNS} VALUES (${MOVE_VALUES}, @seq)
  RETURNING (SELECT fold_state FROM inventory_item_cost WHERE stock_item_id = @stock_item_id) AS fold_state`;

/** v0.4 N-1 / Dp-2: a replacement line takes the reversed event's order_seq, read from its inventory_moves rows. */
const INSERT_REPLACEMENT_MOVE = `INSERT INTO inventory_moves ${MOVE_COLUMNS} VALUES (${MOVE_VALUES},
  COALESCE((SELECT MIN(order_seq) FROM inventory_moves WHERE event_id = @replaces_event_id), @seq))
  RETURNING (SELECT MIN(order_seq) FROM inventory_moves WHERE event_id = @replaces_event_id) IS NULL AS fell_back`;

/** ⚠️ 08 v1.4.8 E5-12: a line whose goods were already counted stands before that count, else at its own seq. */
const INSERT_COUNTED_MOVE = `INSERT INTO inventory_moves ${MOVE_COLUMNS} VALUES (${MOVE_VALUES},
  COALESCE(${COUNTED_PLACE('@business_day_id', '@stock_item_id')}, @seq))`;

const INSERT_RECEIPT = `INSERT INTO inventory_receipts
  (event_id, business_day_id, business_date, day_seq, seq, actor_id, recorded_at, supplier, already_counted, bill_total_minor, rounded, for_order)
  VALUES (@event_id, @business_day_id, @business_date, @day_seq, @seq, @actor_id, @at, @supplier, @already_counted, @bill_total, @rounded, @for_order)`;

/** E5-1: the bill total only when the price event names it; the rounding always as of the last one. */
const PRICE_RECEIPT = `UPDATE inventory_receipts SET bill_total_minor = CASE WHEN @names_total THEN @bill_total ELSE bill_total_minor END,
  rounded = @rounded, price_event_id = @event_id, priced_by = @actor_id, priced_at = @at WHERE event_id = @receipt`;

const PRICE_LINE = 'UPDATE inventory_moves SET price_total_minor = ? WHERE event_id = ? AND line_no = ? RETURNING stock_item_id';

const INSERT_COUNT_HISTORY = `INSERT INTO inventory_count_history
  (event_id, business_day_id, day_seq, stock_item_id, qty_stock_units, seq, stock_unit, is_estimated, reach_json)
  VALUES (@event_id, @business_day_id, @day_seq, @stock_item_id, @qty, @seq, @stock_unit, @is_estimated, @reach_json)
  RETURNING (SELECT fold_state FROM inventory_item_cost WHERE stock_item_id = @stock_item_id) AS fold_state,
    ${IN_COOKED_SET('@business_day_id', '@stock_item_id')} AS cooked`;

const UPSERT_COUNT = `INSERT INTO inventory_counts
  (business_day_id, day_seq, stock_item_id, qty_stock_units, is_estimated, counted_by, counted_at, event_id, seq)
  VALUES (@business_day_id, @day_seq, @stock_item_id, @qty, @is_estimated, @actor_id, @at, @event_id, @seq)
  ON CONFLICT (business_day_id, stock_item_id) DO UPDATE SET
    day_seq = excluded.day_seq, qty_stock_units = excluded.qty_stock_units, is_estimated = excluded.is_estimated,
    counted_by = excluded.counted_by, counted_at = excluded.counted_at, event_id = excluded.event_id, seq = excluded.seq`;

/**
 * The day's first required set wins. Answers a row only when it was stored: `restart` (E3-14 b) = no set before it, or
 * more than 7 business days opened after the day of the set before it, up to and with its own.
 */
const INSERT_DAY_SET = `INSERT OR IGNORE INTO inventory_day_sets (business_day_id, a_item_ids, cooked_item_ids, frozen_seq, cooked_reach_json)
  VALUES (@business_day_id, @a_item_ids, @cooked_item_ids, @seq, @cooked_reach_json)
  RETURNING COALESCE((SELECT (SELECT COUNT(*) FROM inventory_opened_days o WHERE o.opened_seq <= @day_seq
        AND o.opened_seq > COALESCE((SELECT b.opened_seq FROM inventory_opened_days b WHERE b.business_day_id = p.business_day_id), p.frozen_seq))
      FROM inventory_day_sets p WHERE p.frozen_seq < @seq ORDER BY p.frozen_seq DESC LIMIT 1) > ${RESTART_DAYS}, 1) AS restart`;

/** E3-14 (a): an item the day set does not hold among its A-items starts again; the S19 guard's `max_seen` stays. */
const CLEAR_NOT_HELD = `UPDATE inventory_item_cost SET avg_micro = NULL, on_hand_stock_units = 0, updated_seq = @seq,
    unpriced_qty = 0, fold_state = json_set(fold_state, '$.avg_micro', NULL, '$.anchor', NULL, '$.pending', json('[]'), '$.unpriced_qty', 0)
  WHERE stock_item_id NOT IN (SELECT value FROM json_each(@a_item_ids))`;

const INSERT_OPENED_DAY = 'INSERT OR IGNORE INTO inventory_opened_days (business_day_id, business_date, opened_seq) VALUES (?, ?, ?)';

const UPSERT_COST = `INSERT INTO inventory_item_cost
  (stock_item_id, fold_state, avg_micro, on_hand_stock_units, max_seen, stock_unit, unit_from_seq, unpriced_qty, updated_seq)
  VALUES (@stock_item_id, @fold_state, @avg_micro, @on_hand, @max_seen, @stock_unit, @unit_from_seq, @unpriced_qty, @seq)
  ON CONFLICT (stock_item_id) DO UPDATE SET
    fold_state = excluded.fold_state, avg_micro = excluded.avg_micro, on_hand_stock_units = excluded.on_hand_stock_units,
    max_seen = excluded.max_seen, stock_unit = excluded.stock_unit, unit_from_seq = excluded.unit_from_seq,
    unpriced_qty = excluded.unpriced_qty, updated_seq = excluded.updated_seq`;

const MARK_RECEIPT_REVERSED = 'UPDATE inventory_receipts SET reversed = 1 WHERE event_id = ?';
const MARK_REVERSED = 'UPDATE inventory_moves SET reversed = 1 WHERE event_id = ? RETURNING stock_item_id';

const UPSERT_SHEET = `INSERT INTO daily_sheets
  (business_day_id, day_seq, business_date, event_id, supersedes, flag_summary, out_of_date, closed_by, closed_at, payload_json, seq)
  VALUES (@business_day_id, @day_seq, @business_date, @event_id, @supersedes, @flag_summary, 0, @actor_id, @at, @payload_json, @seq)
  ON CONFLICT (business_day_id) DO UPDATE SET
    day_seq = excluded.day_seq, business_date = excluded.business_date, event_id = excluded.event_id,
    supersedes = excluded.supersedes, flag_summary = excluded.flag_summary, out_of_date = 0,
    closed_by = excluded.closed_by, closed_at = excluded.closed_at, payload_json = excluded.payload_json, seq = excluded.seq`;

/** The fold state as stored: fixed key order, so equal states are equal strings (live = recompute = rebuild). */
function stateJson(s: ItemFoldState): string {
  return JSON.stringify({
    avg_micro: s.avg_micro,
    anchor: s.anchor === null ? null : { day_seq: s.anchor.day_seq, order_seq: s.anchor.order_seq, qty: s.anchor.qty },
    pending: s.pending.map((p) => ({ day_seq: p.day_seq, order_seq: p.order_seq, qty_signed: p.qty_signed })),
    max_seen: s.max_seen,
    stock_unit: s.stock_unit,
    unit_from_seq: s.unit_from_seq,
    unpriced_qty: s.unpriced_qty,
  });
}

function parseState(json: string | null | undefined): ItemFoldState {
  if (typeof json !== 'string') return initialFoldState();
  return { ...initialFoldState(), ...(JSON.parse(json) as Partial<ItemFoldState>) };
}

function priceBind(p: string | null): bigint | null {
  return p === null ? null : BigInt(p);
}

function movesOf(e: PosEvent): { lines: MoveLine[]; replaces: string | undefined } {
  switch (e.event_type) {
    case 'GoodsReceived': {
      const p = e.payload as GoodsReceivedPayload;
      return {
        replaces: p.replaces_event_id,
        lines: p.lines.map((l) => ({
          line_no: l.line_no,
          stock_item_id: l.stock_item_id,
          move: 'received',
          stock_unit: l.stock_unit,
          qty: l.qty_stock_units,
          piece_count: l.piece_count ?? null,
          price_total_minor: l.price_total_minor ?? null,
          unit_cost_micro: null,
          unit_cost_source: null,
          charged_qty: p.refused?.some((r) => r.charged && r.stock_item_id === l.stock_item_id) === true ? chargedQty(l, p.refused) : null,
        })),
      };
    }
    case 'StockTransferReceived': {
      const p = e.payload as StockTransferReceivedPayload;
      return {
        replaces: p.replaces_event_id,
        lines: p.lines.map((l) => ({
          line_no: l.line_no,
          stock_item_id: l.stock_item_id,
          move: 'transfer_in',
          stock_unit: l.stock_unit,
          qty: l.qty_stock_units,
          piece_count: null,
          price_total_minor: null,
          unit_cost_micro: l.unit_cost_micro,
          unit_cost_source: l.unit_cost_source,
        })),
      };
    }
    default: {
      const p = e.payload as WasteRecordedPayload;
      return {
        replaces: p.replaces_event_id,
        lines: [
          {
            line_no: 0, // a single-item event's one line (`ItemStep.line_no`)
            stock_item_id: p.stock_item_id,
            move: p.stage === 'raw' ? 'waste_raw' : 'waste_cooked',
            stock_unit: p.stock_unit,
            qty: p.qty_stock_units,
            piece_count: null,
            price_total_minor: null,
            unit_cost_micro: p.unit_cost_micro,
            unit_cost_source: p.unit_cost_source,
          },
        ],
      };
    }
  }
}

export function inventoryProjection(o: { warn?: InventoryWarn } = {}): Projection {
  const warn = o.warn ?? consoleWarn;

  function daySeq(tx: Database.Database, e: PosEvent, business_day_id: string): number {
    const seq = tx.prepare(DAY_SEQ).pluck().get(business_day_id) as number | undefined;
    // the commands check the day before append; an id that is no BusinessDayOpened folds at the event's own seq (never
    // throws), with a warning
    if (seq === undefined) warn({ event_id: e.event_id, business_day_id, seq: e.seq }, 'inventory.day_seq_fallback');
    return seq ?? e.seq;
  }

  function upsertCost(tx: Database.Database, stock_item_id: string, s: ItemFoldState, seq: number): void {
    tx.prepare(UPSERT_COST).run({
      stock_item_id,
      fold_state: stateJson(s),
      avg_micro: s.avg_micro,
      on_hand: onHand(s),
      max_seen: s.max_seen,
      stock_unit: s.stock_unit,
      unit_from_seq: s.unit_from_seq,
      unpriced_qty: s.unpriced_qty,
      seq,
    });
  }

  /** S19 / Dp-2: the item's steps from the tables (reversed lines left out), its average from its start (E3-14). 3 statements. */
  function recompute(tx: Database.Database, stock_item_id: string, h: CostHistories, seq: number): void {
    // G-7 (b): `foldItemCost` folds the current unit run only (`unitRun`), the rows of older units left out
    upsertCost(tx, stock_item_id, foldItemCost(itemSteps(tx, stock_item_id), h.of(stock_item_id)), seq);
  }

  /** One history read for all the event's items (E3-14), then 3 statements per item. */
  function recomputeAll(tx: Database.Database, ids: readonly string[], seq: number): void {
    const h = costHistories(tx);
    for (const id of [...new Set(ids)].sort()) recompute(tx, id, h, seq);
  }

  function applyMoves(tx: Database.Database, e: PosEvent): void {
    const p = e.payload as { business_day_id: string; business_date: string };
    const day_seq = daySeq(tx, e, p.business_day_id);
    const { lines, replaces } = movesOf(e);
    const base = { event_id: e.event_id, business_day_id: p.business_day_id, day_seq, actor_id: e.actor_id ?? '', business_date: p.business_date, seq: e.seq };
    const bind = (l: MoveLine) => ({
      ...base,
      line_no: l.line_no,
      stock_item_id: l.stock_item_id,
      move: l.move,
      stock_unit: l.stock_unit,
      qty: l.qty,
      piece_count: l.piece_count,
      price_total_minor: priceBind(l.price_total_minor),
      unit_cost_micro: l.unit_cost_micro,
      unit_cost_source: l.unit_cost_source,
      charged_qty: l.charged_qty ?? null,
    });
    const receipt = e.event_type === 'GoodsReceived' ? (e.payload as GoodsReceivedPayload) : undefined;
    if (receipt !== undefined) {
      const { already_counted, supplier_name_freetext, bill_total_minor, rounded } = receipt;
      tx.prepare(INSERT_RECEIPT).run({
        ...base,
        at: e.recorded_at,
        supplier: supplier_name_freetext ?? null,
        already_counted: already_counted === true ? 1 : 0,
        bill_total: priceBind(bill_total_minor ?? null),
        rounded: rounded === true ? 1 : 0,
        for_order: receipt.purchase === undefined ? 0 : 'after' in receipt.purchase ? 1 : 2, // ⚠️ 15 v0.3 O-12
      });
    }
    if (receipt?.already_counted === true) {
      // E5-12: in the past of its items, so recomputed; a correction finds its own place, not the reversed entry's
      const insert = tx.prepare(INSERT_COUNTED_MOVE);
      for (const l of lines) insert.run(bind(l));
      recomputeAll(tx, lines.map((l) => l.stock_item_id), e.seq);
      return;
    }
    if (replaces !== undefined) {
      // Dp-2 / S19: a replacement keeps the reversed entry's place in the fold; its items are recomputed, never stepped
      const insert = tx.prepare(INSERT_REPLACEMENT_MOVE);
      let fellBack = false;
      for (const l of lines) {
        const row = insert.get({ ...bind(l), replaces_event_id: replaces }) as { fell_back: number };
        fellBack ||= row.fell_back === 1;
      }
      // the lines share the reversed id: one warning per event
      if (fellBack) warn({ event_id: e.event_id, replaces_event_id: replaces, seq: e.seq }, 'inventory.replacement_order_seq_fallback');
      recomputeAll(tx, lines.map((l) => l.stock_item_id), e.seq);
      return;
    }
    // live steps in fold order (`compareSteps`: one event's lines by line_no), whatever the payload's array order
    for (const l of [...lines].sort((a, b) => a.line_no - b.line_no)) {
      const row = tx.prepare(INSERT_MOVE).get(bind(l)) as { fold_state: string | null };
      const step = moveStep(l.move, l.qty, l.price_total_minor, { day_seq, order_seq: e.seq, seq: e.seq, line_no: l.line_no, stock_unit: l.stock_unit });
      upsertCost(tx, l.stock_item_id, stepItemCost(parseState(row.fold_state), step), e.seq);
    }
  }

  function applyCount(tx: Database.Database, e: PosEvent): void {
    const p = e.payload as CountRecordedPayload;
    const day_seq = daySeq(tx, e, p.business_day_id);
    const bind = {
      event_id: e.event_id,
      business_day_id: p.business_day_id,
      day_seq,
      stock_item_id: p.stock_item_id,
      stock_unit: p.stock_unit,
      qty: p.qty_stock_units,
      is_estimated: p.is_estimated ? 1 : 0,
      seq: e.seq,
    };
    // the day set first (INSERT OR IGNORE: the day's first required_set wins), so the history insert's RETURNING reads
    // the frozen set for every count, the first included — the same rule as the recompute's count read, even when a
    // later count carries another required_set (live = recompute)
    if (p.required_set !== undefined) {
      const { a_item_ids, cooked_item_ids, cooked_reach } = p.required_set;
      const set = { business_day_id: p.business_day_id, a_item_ids: JSON.stringify(a_item_ids), seq: e.seq };
      const stored = tx.prepare(INSERT_DAY_SET).get({
        ...set,
        day_seq,
        cooked_item_ids: JSON.stringify(cooked_item_ids),
        cooked_reach_json: cooked_reach === undefined ? null : JSON.stringify(cooked_reach),
      }) as { restart: number } | undefined;
      if (stored !== undefined) {
        // E3-14: the averages start again before this count steps
        tx.prepare(CLEAR_NOT_HELD).run({ a_item_ids: set.a_item_ids, seq: e.seq });
        if (stored.restart === 1) {
          const h = costHistories(tx, a_item_ids);
          for (const id of h.with_cost.sort()) recompute(tx, id, h, e.seq);
        }
      }
    }
    const row = tx.prepare(INSERT_COUNT_HISTORY).get({ ...bind, reach_json: p.reach === undefined ? null : JSON.stringify(p.reach) }) as { fold_state: string | null; cooked: number };
    tx.prepare(UPSERT_COUNT).run({ ...bind, actor_id: e.actor_id ?? '', at: e.recorded_at });
    // §6.4: a raw (A-item) count re-anchors the item's MWA on_hand (S7); a cooked count raises the cooked item's own
    // max_seen (§5.2, S19 guard; owner G-5 2026-12-09) — always 1 upsert per entry, a null count included (the fold
    // leaves the state as it was). Cooked = in the day's frozen cooked set, read in the history insert's RETURNING (G-6).
    const kind = row.cooked === 1 ? 'cooked_count' : 'raw_count';
    const step: ItemStep = { kind, day_seq, order_seq: e.seq, seq: e.seq, line_no: 0, stock_unit: p.stock_unit, qty: p.qty_stock_units };
    upsertCost(tx, p.stock_item_id, stepItemCost(parseState(row.fold_state), step), e.seq);
  }

  function applyReversal(tx: Database.Database, e: PosEvent): void {
    const p = e.payload as InventoryEntryReversedPayload;
    daySeq(tx, e, p.business_day_id); // (read, unused) Dp-2 / Dp-13: each event's apply reads its own day_seq
    const rows = tx.prepare(MARK_REVERSED).all(p.reversed_event_id) as Array<{ stock_item_id: string }>;
    if (p.reversed_event_type === 'GoodsReceived') tx.prepare(MARK_RECEIPT_REVERSED).run(p.reversed_event_id);
    recomputeAll(tx, rows.map((r) => r.stock_item_id), e.seq);
  }

  /** ⚠️ 08 v1.4.8 E5-6: the amounts count at the receipt's own place, as if they had been typed that day. */
  function applyPrice(tx: Database.Database, e: PosEvent): void {
    const p = e.payload as ReceiptPricedPayload;
    const known = tx.prepare(PRICE_RECEIPT).run({
      event_id: e.event_id,
      receipt: p.receipt_event_id,
      names_total: p.bill_total_minor === undefined ? 0 : 1,
      bill_total: priceBind(p.bill_total_minor ?? null),
      rounded: p.rounded === true ? 1 : 0,
      actor_id: e.actor_id ?? '',
      at: e.recorded_at,
    }).changes;
    if (known === 0) {
      warn({ event_id: e.event_id, receipt_event_id: p.receipt_event_id, seq: e.seq }, 'inventory.price_without_receipt');
      return;
    }
    const line = tx.prepare(PRICE_LINE).pluck();
    const ids = p.lines.flatMap((l) => {
      const id = line.get(priceBind(l.price_total_minor), p.receipt_event_id, l.line_no) as string | undefined;
      return id === undefined ? [] : [id];
    });
    if (ids.length > 0) recomputeAll(tx, ids, e.seq);
  }

  function applySheet(tx: Database.Database, e: PosEvent): void {
    const p = e.payload as DailySheetClosedPayload;
    const day_seq = daySeq(tx, e, p.business_day_id);
    const summary = { over: 0, under: 0, unreliable: 0, ok: 0 };
    for (const item of p.items) summary[item.flag] += 1;
    tx.prepare(UPSERT_SHEET).run({
      business_day_id: p.business_day_id,
      day_seq,
      business_date: p.business_date,
      event_id: e.event_id,
      supersedes: p.supersedes ?? null,
      flag_summary: JSON.stringify(summary),
      actor_id: e.actor_id ?? '',
      at: e.recorded_at,
      payload_json: JSON.stringify(p),
      seq: e.seq,
    });
  }

  return {
    name: INVENTORY_PROJECTION,
    eventTypes: [...INVENTORY_EVENT_TYPES],
    apply(tx, e) {
      switch (e.event_type) {
        case 'GoodsReceived':
        case 'StockTransferReceived':
        case 'WasteRecorded':
          applyMoves(tx, e);
          return;
        case 'CountRecorded':
          applyCount(tx, e);
          return;
        case 'InventoryEntryReversed':
          applyReversal(tx, e);
          return;
        case 'ReceiptPriced':
          applyPrice(tx, e);
          return;
        case 'DailySheetClosed':
          applySheet(tx, e);
          return;
        case 'BusinessDayOpened':
          tx.prepare(INSERT_OPENED_DAY).run(e.event_id, (e.payload as { business_date: string }).business_date, e.seq);
          return;
        default:
          return;
      }
    },
    reset(tx) {
      for (const t of INVENTORY_TABLES) tx.prepare(`DELETE FROM ${t}`).run();
    },
  };
}

/** D§5.2: inside registerHubProjections (boot, the test hub, the big fixture); reads only its own tables and `events`
 * (no config, no other projection, G-6). */
export function registerInventoryProjection(projections: ProjectionRegistry): void {
  projections.register(inventoryProjection());
}
