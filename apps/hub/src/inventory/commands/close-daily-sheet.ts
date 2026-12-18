// 08 v1.4 Part D §6.7 CloseDailySheet (`close-daily-sheet`, 'both': the Close screen and the hub admin), S2, S12, S13,
// S14, §5.3 DailySheetClosed, with the v1.0.1 patch: Dp-3 (`cooked_partial` from `partial_items`, the empty set → every
// A-item), Dp-4 (a cooked waste after its item's count always needs a recount: no confirm), Dp-5 (the period is one
// business day; a previous business day without a sheet → baseline; `theoreticalUsage` called once), Dp-7 (no
// `supersedes` / `note`: the first close only; a sheeted day → `409 has_sheet`), Dp-10 (an unknown day → `404
// BUSINESS_DAY_NOT_FOUND`), Dp-11 (the day row). Owner rulings G-7 / G-10: `stock_unit` on every sheet item = the item's
// current unit; only figures in that unit reach the sheet maths; a unit change in the day or a fold in another unit →
// baseline. D§11 step 13; 08d plan c1.
//
// Order (§6.7 script): payload Zod → static permission (pipeline) → configured (409, 0 reads) → day rule S14 (2 reads)
// → period (2 reads) → required set (1 read; none yet → the snapshot's set now) → excluded (`no_longer_tracked`) →
// counts of the day (1 read; `409 INVENTORY_COUNT_MISSING`) → moves of the day (1 read; `409
// INVENTORY_MOVES_AFTER_COUNT`) → 08c `theoreticalUsage` once (3) → cooked raw equivalents (memory) → item cost rows (1
// read, `todaysCost`) → S13 (domain `computeSheet`) → append `DailySheetClosed` on `sheet:<business_day_id>`.
//
// Handler statements: 8 reads + 3 (theoreticalUsage) = 11, fixed. The append (in `handle`, so the result carries the
// event id): the writer's seq read + 1 event row + 1 checkpoint UPDATE per projection; h1's fold: 1 `day_seq` read + 1
// `daily_sheets` upsert.
import { computeSheet, DomainError, explodeStockItem, type PreviousSheet, type SheetItemInput, type SheetSettings, type Unit } from '@pos/domain';
import { CloseDailySheetPayload, HUB_ENGINE_SETTING_DEFAULTS, type CloseDailySheetResult, type DailySheetClosedPayload, type EventDraft } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { defineCommand, type CommandCtx } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { narrowStockUnit, todaysCostFromRow, type ItemCostRow } from '../cost.js';
import { noLongerTracked, requiredSetNow, requireInventory, type InventoryContext, type RequiredSet } from '../items.js';
import { theoreticalUsage } from '../usage.js';

const MAX_SEQ = '9223372036854775807';

/** 1. Dp-11 day row: the day's BusinessDayOpened by id, `closed` = a BusinessDayClosed before the next open, its sheet. */
const DAY_ROW = `
SELECT o.seq AS day_seq, json_extract(o.payload, '$.business_date') AS business_date,
       EXISTS (SELECT 1 FROM events c
                WHERE c.stream_type = 'hub' AND c.stream_id = o.stream_id AND c.seq > o.seq AND c.event_type = 'BusinessDayClosed'
                  AND c.seq < COALESCE((SELECT n.seq FROM events n
                                         WHERE n.stream_type = 'hub' AND n.stream_id = o.stream_id AND n.seq > o.seq
                                           AND n.event_type = 'BusinessDayOpened'
                                         ORDER BY n.seq LIMIT 1), ${MAX_SEQ})) AS closed,
       s.event_id AS sheet_event_id
  FROM events o LEFT JOIN daily_sheets s ON s.business_day_id = o.event_id
 WHERE o.event_id = ? AND o.event_type = 'BusinessDayOpened' AND o.stream_type = 'hub'`;

/** 2. S14: a sheet on a later business day (by day_seq). */
const LATER_SHEET = 'SELECT EXISTS (SELECT 1 FROM daily_sheets WHERE day_seq > ?) AS later';

/** 3. The latest sheet before this day (by day_seq). */
const PREVIOUS_SHEET = 'SELECT business_day_id, payload_json FROM daily_sheets WHERE day_seq < ? ORDER BY day_seq DESC LIMIT 1';

/** 4. Dp-5: the immediately previous business day (the BusinessDayOpened before this one). */
const PREVIOUS_DAY = `SELECT event_id FROM events
  WHERE stream_type = 'hub' AND event_type = 'BusinessDayOpened' AND seq < ? ORDER BY seq DESC LIMIT 1`;

/** 5. The day's frozen required set (v0.4 N-2). */
const DAY_SET = 'SELECT a_item_ids, cooked_item_ids FROM inventory_day_sets WHERE business_day_id = ?';

/** 6. The day's current counts (S9: the latest per item) with the count's frozen unit (G-7: its history row). */
const COUNTS = `SELECT c.stock_item_id, c.qty_stock_units, c.is_estimated, c.seq, h.stock_unit
  FROM inventory_counts c LEFT JOIN inventory_count_history h ON h.event_id = c.event_id
  WHERE c.business_day_id = ?`;

/** 7. The day's moves; reversed lines are absent (S19), a replacement keeps its original's `order_seq` (v0.4 N-1). */
const MOVES = `SELECT stock_item_id, move, stock_unit, qty_stock_units, order_seq
  FROM inventory_moves WHERE business_day_id = ? AND reversed = 0`;

/** 8. The remaining A-items' cost rows (`IN`), for `todaysCost` at the close (S13). */
const COSTS = `SELECT stock_item_id, avg_micro, max_seen, stock_unit FROM inventory_item_cost
  WHERE stock_item_id IN (SELECT value FROM json_each(?))`;

interface DayRow {
  day_seq: number;
  business_date: string;
  closed: number;
  sheet_event_id: string | null;
}

interface CountRow {
  stock_item_id: string;
  qty_stock_units: number | null;
  is_estimated: number;
  seq: number;
  stock_unit: string | null;
}

interface MoveRow {
  stock_item_id: string;
  move: 'received' | 'transfer_in' | 'waste_raw' | 'waste_cooked';
  stock_unit: string;
  qty_stock_units: number;
  order_seq: number;
}

/** One item's same-unit sums of the day (G-7 condition 4: g and piece never in one sum). */
interface ItemDay {
  received: number;
  transfer_in: number;
  waste_raw: number;
  waste_cooked: number;
  /** the largest `order_seq` among ALL the item's rows of the day, any unit (S14: "after count" is by order, not unit) */
  last_order_seq: number;
  /** a row of the day in another unit than the item's current one (G-7 b): left out of the sums */
  other_unit: boolean;
}

const byCodePoint = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function notAllowed(business_day_id: string, reason: 'not_closed' | 'has_sheet' | 'later_sheet'): DomainError {
  return new DomainError('INVENTORY_DAY_NOT_ALLOWED', { business_day_id, reason });
}

/** S14 (Dp-7, Dp-10): a closed business day with no sheet, and no later day with one. 2 statements. */
function closeDay(ctx: CommandCtx, business_day_id: string): DayRow {
  const day = ctx.tx.db.prepare(DAY_ROW).get(business_day_id) as DayRow | undefined;
  if (day === undefined) throw new DomainError('BUSINESS_DAY_NOT_FOUND', { business_day_id });
  const later = (ctx.tx.db.prepare(LATER_SHEET).get(day.day_seq) as { later: number }).later === 1;
  if (day.sheet_event_id !== null) throw notAllowed(business_day_id, 'has_sheet');
  if (later) throw notAllowed(business_day_id, 'later_sheet');
  if (day.closed !== 1) throw notAllowed(business_day_id, 'not_closed');
  return day;
}

/** The previous sheet's rows (G-7 b: each with the unit it was in); an unreadable payload or row adds nothing. */
function previousSheetOf(row: { business_day_id: string; payload_json: string } | undefined): PreviousSheet | null {
  if (row === undefined) return null;
  const items: PreviousSheet['items'][number][] = [];
  try {
    const p = JSON.parse(row.payload_json) as { items?: unknown };
    for (const i of Array.isArray(p.items) ? (p.items as Array<Record<string, unknown>>) : []) {
      const unit = typeof i['stock_unit'] === 'string' ? narrowStockUnit(i['stock_unit']) : null;
      if (typeof i['stock_item_id'] === 'string' && unit !== null && Number.isSafeInteger(i['closing'])) {
        items.push({ stock_item_id: i['stock_item_id'], stock_unit: unit, closing: i['closing'] as number });
      }
    }
  } catch {
    // an unreadable previous sheet gives no opening: baseline
  }
  return { business_day_id: row.business_day_id, items };
}

/** S16: the variance thresholds of the applied snapshot's `engine_settings`, hub defaults when absent; frozen. */
function sheetSettings(): SheetSettings {
  const es = (branchConfig()?.engine_settings ?? {}) as Record<string, unknown>;
  const pct = es['inventory_variance_pct_bp'];
  const value = es['inventory_variance_value_minor'];
  return {
    pct_bp: Number.isSafeInteger(pct) ? (pct as number) : HUB_ENGINE_SETTING_DEFAULTS.inventory_variance_pct_bp,
    value_minor: String(Number.isSafeInteger(value) ? (value as number) : HUB_ENGINE_SETTING_DEFAULTS.inventory_variance_value_minor),
  };
}

/** Per item: the day's sums of its moves in its current unit, the largest `order_seq` of any row, other-unit rows. */
function sumMoves(moves: readonly MoveRow[], unitOf: (id: string) => Unit | undefined): Map<string, ItemDay> {
  const out = new Map<string, ItemDay>();
  for (const m of moves) {
    let s = out.get(m.stock_item_id);
    if (s === undefined) {
      s = { received: 0, transfer_in: 0, waste_raw: 0, waste_cooked: 0, last_order_seq: 0, other_unit: false };
      out.set(m.stock_item_id, s);
    }
    // S14 / Dp-4: a row in another unit still counts as a move after the count (never hidden); it only stays out of the sums
    s.last_order_seq = Math.max(s.last_order_seq, m.order_seq);
    if (m.stock_unit !== unitOf(m.stock_item_id)) {
      s.other_unit = true;
      continue;
    }
    if (m.move === 'received') s.received += m.qty_stock_units;
    else if (m.move === 'transfer_in') s.transfer_in += m.qty_stock_units;
    else if (m.move === 'waste_raw') s.waste_raw += m.qty_stock_units;
    else s.waste_cooked += m.qty_stock_units;
  }
  return out;
}

function closeDailySheet(ctx: CommandCtx, p: CloseDailySheetPayload): { events: EventDraft[]; result: CloseDailySheetResult } {
  const inv: InventoryContext = requireInventory(branchConfig());
  const db = ctx.tx.db;
  const day = closeDay(ctx, p.business_day_id); // 1, 2

  // Dp-5: the period is this day; the previous business day's sheet gives the opening, else baseline
  const prevSheet = previousSheetOf(db.prepare(PREVIOUS_SHEET).get(day.day_seq) as { business_day_id: string; payload_json: string } | undefined); // 3
  const prevDay = (db.prepare(PREVIOUS_DAY).pluck().get(day.day_seq) as string | undefined) ?? null; // 4

  // S2 (v0.3 M-5, v0.4 N-2): the day's frozen set; a day with no count yet takes the snapshot's set now
  const setRow = db.prepare(DAY_SET).get(p.business_day_id) as { a_item_ids: string; cooked_item_ids: string } | undefined; // 5
  const required: RequiredSet =
    setRow === undefined ? requiredSetNow(inv.sets) : { a_item_ids: JSON.parse(setRow.a_item_ids) as string[], cooked_item_ids: JSON.parse(setRow.cooked_item_ids) as string[] };
  // v0.4 n-3: items of the set no longer tracked → excluded; the rest by what they are now (G-6)
  const excluded = noLongerTracked(required, inv.sets);
  const frozenIds = [...new Set([...required.a_item_ids, ...required.cooked_item_ids])];
  const aIds = frozenIds.filter((id) => inv.sets.a_items.has(id));
  const cookedIds = frozenIds.filter((id) => inv.sets.cooked.has(id));
  const unitOf = (id: string): Unit | undefined => (inv.sets.a_items.get(id) ?? inv.sets.cooked.get(id))?.stock_unit;

  // S14: a non-null count of every remaining required item, in its current unit (G-7 / G-10: a count in another unit is
  // not a count of the item now; the day view does not show it either)
  const counts = new Map(
    (db.prepare(COUNTS).all(p.business_day_id) as CountRow[]) // 6
      .filter((c) => c.qty_stock_units !== null && c.stock_unit === unitOf(c.stock_item_id))
      .map((c) => [c.stock_item_id, c as CountRow & { qty_stock_units: number }]),
  );
  const missing = [...aIds, ...cookedIds].filter((id) => !counts.has(id)).sort(byCodePoint);
  if (missing.length > 0) throw new DomainError('INVENTORY_COUNT_MISSING', { stock_item_ids: missing });

  // S14 (v0.4 N-1): a move ordered after its item's count needs a recount or the confirm; Dp-4: a cooked waste after its
  // item's count always needs the recount
  const sums = sumMoves(db.prepare(MOVES).all(p.business_day_id) as MoveRow[], unitOf); // 7
  const after = (id: string): boolean => (sums.get(id)?.last_order_seq ?? 0) > counts.get(id)!.seq;
  const confirm = p.confirm_moves_after_count === true;
  const afterCount = [...aIds.filter((id) => !confirm && after(id)), ...cookedIds.filter(after)].sort(byCodePoint);
  if (afterCount.length > 0) throw new DomainError('INVENTORY_MOVES_AFTER_COUNT', { stock_item_ids: afterCount });

  // S12 (O-11): per A-item the earliest seq among its raw count and the counts of the cooked items whose explosion uses it.
  // G-7 (b) / AD-15: a cooked item with a row of the day in another unit (its waste left out of the sums) → every A-item
  // of its explosion is `unit_changed` (baseline); the A-items in usage ∪ partial_items, every A-item when the explosion
  // is partial with an empty partial_items (Dp-3 / v1.0 n-e's rule). Same explosion, in memory: no statement.
  const explode = (id: string, qty: bigint) => explodeStockItem(inv.inputs, id, qty);
  const countSeq = new Map(aIds.map((id) => [id, counts.get(id)!.seq]));
  const cookedUnitChanged = new Set<string>();
  for (const c of cookedIds) {
    const seq = counts.get(c)!.seq;
    const ex = explode(c, 1n);
    for (const id of ex.usage.keys()) {
      const cur = countSeq.get(id);
      if (cur !== undefined && seq < cur) countSeq.set(id, seq);
    }
    if (sums.get(c)?.other_unit === true) {
      if (ex.status === 'partial' && ex.partial_items.size === 0) for (const id of aIds) cookedUnitChanged.add(id);
      else for (const id of [...ex.usage.keys(), ...ex.partial_items]) cookedUnitChanged.add(id);
    }
  }
  const usage = theoreticalUsage(db, { business_day_id: p.business_day_id, count_seq_by_item: countSeq }); // 3 statements, once (Dp-5)

  // S13: today's cost at the (first) close, in the item's current unit (G-10)
  const costRows = new Map((db.prepare(COSTS).all(JSON.stringify(aIds)) as Array<ItemCostRow & { stock_item_id: string }>).map((r) => [r.stock_item_id, r])); // 8
  const at = { branch_id: ctx.branch.branchId, now_ms: ctx.clock.branchNow() };
  const a_items: SheetItemInput[] = aIds.map((id) => {
    const stock_unit = inv.sets.a_items.get(id)!.stock_unit;
    const s = sums.get(id);
    const row = costRows.get(id);
    const count = counts.get(id)!;
    const cost = todaysCostFromRow(inv.inputs, id, row, at);
    return {
      stock_item_id: id,
      stock_unit,
      // G-7 (b) / G-10: a row of the day in another unit (its own, or a cooked item's it explodes into), or a fold in
      // another unit → baseline
      unit_changed: s?.other_unit === true || cookedUnitChanged.has(id) || (row !== undefined && row.stock_unit !== stock_unit),
      received: s?.received ?? 0,
      transfer_in: s?.transfer_in ?? 0,
      user_waste_raw: s?.waste_raw ?? 0,
      raw_count: { qty: count.qty_stock_units, is_estimated: count.is_estimated === 1 },
      unit_cost_micro: cost === null ? null : cost.unit_cost_micro.toString(),
      unit_cost_source: cost === null ? null : cost.source,
      moves_after_count: after(id),
    };
  });
  const excludedSet = new Set(excluded);
  const sheet = computeSheet({
    business_day_id: p.business_day_id,
    previous_business_day_id: prevDay,
    previous_sheet: prevSheet,
    settings: sheetSettings(),
    coverage_bp: usage.coverage_bp,
    a_items,
    cooked_counts: cookedIds.map((id) => ({ stock_item_id: id, qty: counts.get(id)!.qty_stock_units, is_estimated: counts.get(id)!.is_estimated === 1 })),
    cooked_waste: cookedIds.map((id) => ({ stock_item_id: id, qty: sums.get(id)?.waste_cooked ?? 0 })),
    excluded_cooked_ids: required.cooked_item_ids.filter((id) => excludedSet.has(id)),
    usage: usage.items,
    explode,
  });

  const payload: DailySheetClosedPayload = {
    business_day_id: p.business_day_id,
    business_date: day.business_date,
    period_business_day_ids: sheet.period_business_day_ids,
    ...(p.confirm_moves_after_count === undefined ? {} : { confirm_moves_after_count: p.confirm_moves_after_count }),
    required,
    ...(excluded.length === 0 ? {} : { excluded: excluded.map((stock_item_id) => ({ stock_item_id, reason: 'no_longer_tracked' as const })) }),
    settings: sheet.settings,
    coverage_bp: sheet.coverage_bp,
    items: sheet.items,
  };
  // appended here, not returned: the result carries the event's id (minted at append, Dp-2)
  const [event] = ctx.tx.append([
    {
      stream_type: 'inventory',
      stream_id: `sheet:${p.business_day_id}`,
      event_type: 'DailySheetClosed',
      schema_version: 1,
      payload,
      occurred_at: ctx.clock.branchNow(),
      actor_id: ctx.actor.staffId,
      device_id: ctx.actor.deviceId,
    },
  ]);
  return { events: [], result: { event_id: event!.event_id, business_day_id: p.business_day_id, items: sheet.items, flag_summary: sheet.flag_summary } };
}

export const closeDailySheetCommand = defineCommand({
  commandType: 'CloseDailySheet',
  payloadSchema: CloseDailySheetPayload,
  sessionKind: 'both',
  permission: 'close-daily-sheet',
  handle: (ctx, payload) => closeDailySheet(ctx, payload),
});

export function registerCloseDailySheet(app: FastifyInstance): void {
  commandRegistry(app).register(closeDailySheetCommand);
}
