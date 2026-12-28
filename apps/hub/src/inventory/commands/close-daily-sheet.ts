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
import { computeSheet, countTime, DomainError, explodeStockItem, linkChanged, touches, type PreviousSheet, type Reach, type SheetItemInput, type SheetSettings, type Unit } from '@pos/domain';
import { CloseDailySheetPayload, HUB_ENGINE_SETTING_DEFAULTS, type CloseDailySheetResult, type CookedReach, type DailySheetClosedPayload, type EventDraft, type UncalculatedEntry } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { defineCommand, type CommandCtx } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { narrowStockUnit, todaysCostFromRow, type ItemCostRow } from '../cost.js';
import { cookedReachNow, noLongerTracked, requiredSetNow, requireInventory, type InventoryContext, type RequiredSet } from '../items.js';
import { theoreticalUsage, type UncalculatedDish } from '../usage.js';

const MAX_SEQ = '9223372036854775807';

/** 1. Dp-11 day row: the day's BusinessDayOpened by id, `closed` = a BusinessDayClosed before the next open, its sheet. */
const DAY_ROW = `
SELECT o.seq AS day_seq, json_extract(o.payload, '$.business_date') AS business_date,
       (SELECT n.seq FROM events n
         WHERE n.stream_type = 'hub' AND n.stream_id = o.stream_id AND n.seq > o.seq AND n.event_type = 'BusinessDayOpened'
         ORDER BY n.seq LIMIT 1) AS next_open_seq,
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
const DAY_SET = 'SELECT a_item_ids, cooked_item_ids, cooked_reach_json FROM inventory_day_sets WHERE business_day_id = ?';

/** 6. ⚠️ 08 v1.4.6: every count of the day, oldest first (S9: an item's current count is its last), with its frozen unit
 * (G-7) and what the item touched at that count (E3-3). */
const COUNTS = `SELECT stock_item_id, qty_stock_units, is_estimated, seq, stock_unit, reach_json
  FROM inventory_count_history WHERE business_day_id = ? ORDER BY seq`;

/** 7. The day's moves; a replacement keeps its original's `order_seq` (v0.4 N-1). Reversed lines (S19) come along only
 * for E3-7: waste as it was first booked. */
const MOVES = `SELECT stock_item_id, move, stock_unit, qty_stock_units, order_seq, seq, reversed
  FROM inventory_moves WHERE business_day_id = ?`;

/** 8. The remaining A-items' cost rows (`IN`), for `todaysCost` at the close (S13). */
const COSTS = `SELECT stock_item_id, avg_micro, max_seen, stock_unit, unpriced_qty FROM inventory_item_cost
  WHERE stock_item_id IN (SELECT value FROM json_each(?))`;

interface DayRow {
  day_seq: number;
  business_date: string;
  next_open_seq: number | null;
  closed: number;
  sheet_event_id: string | null;
}

interface CountRow {
  stock_item_id: string;
  qty_stock_units: number | null;
  is_estimated: number;
  seq: number;
  stock_unit: string;
  reach_json: string | null;
}

interface MoveRow {
  stock_item_id: string;
  move: 'received' | 'transfer_in' | 'waste_raw' | 'waste_cooked';
  stock_unit: string;
  qty_stock_units: number;
  order_seq: number;
  seq: number;
  reversed: number;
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

/** ⚠️ 08 v1.4.6: the previous sheet with what E3-6 and E3-11 ask of it. */
interface LastSheet extends PreviousSheet {
  /** the A-items with prepared food in their closing */
  with_prepared: string[];
  /** E3-6: the prepared items in its closing; null = closed before v1.4.6 */
  reach: Map<string, Reach> | null;
  uncalculated: UncalculatedEntry[];
}

const reachMap = (rows: CookedReach): Map<string, Reach> => new Map(rows.map((r) => [r.stock_item_id, r]));

/** The previous sheet's rows (G-7 b: each with the unit it was in); an unreadable payload or row adds nothing. */
function previousSheetOf(row: { business_day_id: string; payload_json: string } | undefined): LastSheet | null {
  if (row === undefined) return null;
  const items: PreviousSheet['items'][number][] = [];
  const with_prepared: string[] = [];
  let reach: Map<string, Reach> | null = null;
  let uncalculated: UncalculatedEntry[] = [];
  try {
    const p = JSON.parse(row.payload_json) as { items?: unknown; cooked_reach?: unknown; uncalculated?: unknown };
    for (const i of Array.isArray(p.items) ? (p.items as Array<Record<string, unknown>>) : []) {
      const unit = typeof i['stock_unit'] === 'string' ? narrowStockUnit(i['stock_unit']) : null;
      if (typeof i['stock_item_id'] === 'string' && unit !== null && Number.isSafeInteger(i['closing'])) {
        const reasons = Array.isArray(i['unreliable_reasons']) ? (i['unreliable_reasons'] as unknown[]) : [];
        // E3-9: a row closed before v1.4.6 knows only what was sold after its count
        const known = Number.isSafeInteger(i['used_after_count_qty']);
        const open = known ? i['used_after_open'] === true : reasons.includes('sales_after_count');
        const used = known ? i['used_after_count_qty'] : open ? i['sold_after_count_qty'] : 0;
        items.push({
          stock_item_id: i['stock_item_id'],
          stock_unit: unit,
          closing: i['closing'] as number,
          used_after_qty: Number.isSafeInteger(used) ? (used as number) : 0,
          open,
          estimated: reasons.includes('estimated'),
          incomplete: ['cooked_partial', 'cooked_excluded', 'moves_after_count'].some((r) => reasons.includes(r)),
        });
        if (Number(i['closing_cooked_equiv']) > 0) with_prepared.push(i['stock_item_id']);
      }
    }
    if (Array.isArray(p.cooked_reach)) reach = reachMap(p.cooked_reach as CookedReach);
    if (Array.isArray(p.uncalculated)) uncalculated = p.uncalculated as UncalculatedEntry[];
  } catch {
    // an unreadable previous sheet gives no opening: baseline
  }
  return { business_day_id: row.business_day_id, items, with_prepared, reach, uncalculated };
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
    if (m.reversed === 1) continue;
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

/**
 * ⚠️ 08 v1.4.6 E3-11: what the recipes could not turn into items: the day's dishes, last night's dishes entered after
 * its count, and the count-only prepared items without a complete recipe that were left, wasted, not counted, or left
 * last night.
 */
function notCalculated(
  inv: InventoryContext,
  o: { dishes: readonly UncalculatedDish[]; previous: readonly UncalculatedEntry[]; count: (id: string) => number | null; wasted: (id: string) => boolean },
): UncalculatedEntry[] {
  const dishes = o.dishes.map(({ after_count_qty, ...d }): UncalculatedEntry => ({ kind: 'dish', ...d, ...(after_count_qty > 0 ? { after_count_qty } : {}) }));
  const before = o.previous.flatMap((d): UncalculatedEntry[] =>
    d.kind === 'dish' && (d.after_count_qty ?? 0) > 0 ? [{ kind: 'dish_before', id: d.id, name: d.name, unit: d.unit, qty: d.after_count_qty!, reason: d.reason }] : [],
  );
  const leftLastNight = new Map(o.previous.flatMap((d) => (d.kind === 'prepared' && d.id !== null && (d.qty ?? 0) > 0 ? [[d.id, d] as const] : [])));
  const prepared: UncalculatedEntry[] = [];
  for (const id of new Set([...inv.sets.cooked.keys(), ...leftLastNight.keys()])) {
    const t = inv.sets.cooked.get(id);
    if (t?.reach) continue; // linked: it is in the calculation
    const qty = t === undefined ? null : o.count(id);
    if (t === undefined ? !leftLastNight.has(id) : qty === 0 && !o.wasted(id) && !leftLastNight.has(id)) continue;
    if (explodeStockItem(inv.inputs, id, 1n).status !== 'partial') continue;
    const last = leftLastNight.get(id);
    prepared.push({
      kind: 'prepared',
      id,
      name: t?.item.name ?? inv.inputs.items.get(id)?.name ?? last!.name,
      unit: t?.stock_unit ?? last!.unit,
      qty,
      reason: inv.inputs.publishedByOwner.has(`stock_item:${id}`) ? 'recipe_incomplete' : 'no_recipe',
    });
  }
  return [...dishes, ...before, ...prepared.sort((a, b) => byCodePoint(a.name, b.name))];
}

function closeDailySheet(ctx: CommandCtx, p: CloseDailySheetPayload): { events: EventDraft[]; result: CloseDailySheetResult } {
  const inv: InventoryContext = requireInventory(branchConfig());
  const db = ctx.tx.db;
  const day = closeDay(ctx, p.business_day_id); // 1, 2

  // Dp-5: the period is this day; the previous business day's sheet gives the opening, else baseline
  const prevSheet = previousSheetOf(db.prepare(PREVIOUS_SHEET).get(day.day_seq) as { business_day_id: string; payload_json: string } | undefined); // 3
  const prevDay = (db.prepare(PREVIOUS_DAY).pluck().get(day.day_seq) as string | undefined) ?? null; // 4

  // S2 (v0.3 M-5, v0.4 N-2): the day's frozen set; a day with no count yet takes the snapshot's set now
  const setRow = db.prepare(DAY_SET).get(p.business_day_id) as { a_item_ids: string; cooked_item_ids: string; cooked_reach_json: string | null } | undefined; // 5
  const required: RequiredSet =
    setRow === undefined ? requiredSetNow(inv.sets) : { a_item_ids: JSON.parse(setRow.a_item_ids) as string[], cooked_item_ids: JSON.parse(setRow.cooked_item_ids) as string[] };
  // v0.4 n-3: items of the set no longer tracked → excluded; the rest by what they are now (G-6)
  const excluded = noLongerTracked(required, inv.sets);
  const frozenIds = [...new Set([...required.a_item_ids, ...required.cooked_item_ids])];
  const aIds = frozenIds.filter((id) => inv.sets.a_items.has(id));
  const unitOf = (id: string): Unit | undefined => (inv.sets.a_items.get(id) ?? inv.sets.cooked.get(id))?.stock_unit;
  const linkedNow = (id: string): Reach | null => inv.sets.cooked.get(id)?.reach ?? null;

  // S14: a non-null count of every remaining required item, in its current unit (G-7 / G-10: a count in another unit is
  // not a count of the item now; the day view does not show it either). ⚠️ 08 v1.4.6 E3-4: a count-only item is never
  // asked for; E3-5: a prepared item linked now and counted today is in the closing, in the day set or not
  const history = db.prepare(COUNTS).all(p.business_day_id) as CountRow[]; // 6
  const counts = new Map(
    [...new Map(history.map((c) => [c.stock_item_id, c])).values()]
      .filter((c) => c.qty_stock_units !== null && c.stock_unit === unitOf(c.stock_item_id))
      .map((c) => [c.stock_item_id, c as CountRow & { qty_stock_units: number }]),
  );
  const missing = [...aIds, ...frozenIds.filter((id) => linkedNow(id) !== null)].filter((id) => !counts.has(id)).sort(byCodePoint);
  if (missing.length > 0) throw new DomainError('INVENTORY_COUNT_MISSING', { stock_item_ids: missing });
  const cookedIds = [...counts.keys()].filter((id) => linkedNow(id) !== null).sort(byCodePoint);

  // S14 (v0.4 N-1): a move ordered after its item's count needs a recount or the confirm; Dp-4: a cooked waste after its
  // item's count always needs the recount
  const moves = db.prepare(MOVES).all(p.business_day_id) as MoveRow[]; // 7
  const sums = sumMoves(moves, unitOf);
  const after = (id: string): boolean => (sums.get(id)?.last_order_seq ?? 0) > counts.get(id)!.seq;
  const confirm = p.confirm_moves_after_count === true;
  const afterCount = [...aIds.filter((id) => !confirm && after(id)), ...cookedIds.filter(after)].sort(byCodePoint);
  if (afterCount.length > 0) throw new DomainError('INVENTORY_MOVES_AFTER_COUNT', { stock_item_ids: afterCount });

  // S12 (O-11), ⚠️ 08 v1.4.6 E3-7: per A-item the earliest time among its raw count and the counts of the linked items
  // that touch it (usage, partial or all). E3-10: a count after the next day opened is an estimate for what it touches.
  // G-7 (b) / AD-15: a prepared item with a row of the day in another unit (its waste left out of the sums) → every
  // A-item it touches is `unit_changed` (baseline). In memory: no statement.
  const tonight = new Map(cookedIds.map((id) => [id, linkedNow(id)!]));
  const explode = (id: string, qty: bigint) => explodeStockItem(inv.inputs, id, qty);
  const timeOf = (id: string): number =>
    countTime(
      history.flatMap((c) => (c.stock_item_id === id && c.qty_stock_units !== null && c.stock_unit === unitOf(id) ? [{ qty: c.qty_stock_units, seq: c.seq }] : [])),
      // as first booked: also undone since; a correction's own row keeps the original's place, so it is not a booking
      moves.flatMap((m) => (m.stock_item_id === id && m.move === 'waste_cooked' && m.order_seq === m.seq && m.stock_unit === unitOf(id) ? [{ qty: m.qty_stock_units, seq: m.seq }] : [])),
    )!;
  const nextOpen = day.next_open_seq ?? Number.POSITIVE_INFINITY;
  const countSeq = new Map(aIds.map((id) => [id, timeOf(id)]));
  const late = new Set(aIds.filter((id) => countSeq.get(id)! > nextOpen));
  const cookedUnitChanged = new Set<string>();
  const cookedTimes = cookedIds.map(timeOf);
  cookedIds.forEach((c, i) => {
    const seq = cookedTimes[i]!;
    for (const id of aIds) {
      if (!touches(tonight.get(c)!, id)) continue;
      countSeq.set(id, Math.min(countSeq.get(id)!, seq));
      if (seq > nextOpen) late.add(id);
      if (sums.get(c)?.other_unit === true) cookedUnitChanged.add(id);
    }
  });

  // ⚠️ 08 v1.4.6 E3-3, E3-5, E3-6: what each prepared item touched in the day set and at its counts of today
  const setReach = setRow === undefined ? reachMap(cookedReachNow(inv.sets)) : setRow.cooked_reach_json === null ? null : reachMap(JSON.parse(setRow.cooked_reach_json) as CookedReach);
  const dayPrepared = new Map<string, (Reach | null)[]>(required.cooked_item_ids.map((id) => [id, []]));
  for (const c of history) {
    const prepared = c.reach_json !== null || dayPrepared.has(c.stock_item_id) || inv.sets.cooked.has(c.stock_item_id);
    if (!prepared) continue;
    const known = dayPrepared.get(c.stock_item_id) ?? [];
    if (c.reach_json !== null && c.qty_stock_units !== null) known.push(JSON.parse(c.reach_json) as Reach | null);
    dayPrepared.set(c.stock_item_id, known);
  }
  // E3-5: an item that stopped being linked today marks what it touched, as stored; nothing stored → v1.4.5's rule
  const stopped: Reach[] = [];
  const stoppedUnknown: string[] = [];
  for (const [id, atCounts] of dayPrepared) {
    if (linkedNow(id) !== null) continue;
    const stored = [setReach?.get(id) ?? null, ...atCounts].filter((r) => r !== null);
    stopped.push(...stored);
    if (setReach === null && atCounts.length === 0 && required.cooked_item_ids.includes(id)) stoppedUnknown.push(id);
  }
  // E3-6: the A-items whose last closing and tonight's hold other prepared items
  const changed =
    prevSheet === null || prevSheet.business_day_id !== prevDay
      ? new Set<string>()
      : prevSheet.reach !== null
        ? linkChanged({ a_item_ids: aIds, previous: prevSheet.reach, tonight, day: dayPrepared })
        : new Set([...prevSheet.with_prepared, ...[...inv.sets.cooked.values()].flatMap((c) => c.reach?.usage ?? [])]);
  const chargeItemId = branchConfig()?.delivery?.charge_item?.item_id ?? null;
  const earliest = Math.min(Number.POSITIVE_INFINITY, ...countSeq.values(), ...cookedTimes);
  const usage = theoreticalUsage(db, { business_day_id: p.business_day_id, count_seq_by_item: countSeq, uncalculated: { after_seq: earliest, charge_item_id: chargeItemId } }); // 3 statements, once (Dp-5)

  // S13: today's cost at the (first) close, in the item's current unit (G-10)
  const costRows = new Map((db.prepare(COSTS).all(JSON.stringify(aIds)) as Array<ItemCostRow & { stock_item_id: string; unpriced_qty: number }>).map((r) => [r.stock_item_id, r])); // 8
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
      late_count: late.has(id),
      link_changed: changed.has(id),
    };
  });
  const sheet = computeSheet({
    business_day_id: p.business_day_id,
    previous_business_day_id: prevDay,
    previous_sheet: prevSheet,
    settings: sheetSettings(),
    coverage_bp: usage.coverage_bp,
    a_items,
    cooked_counts: cookedIds.map((id) => ({ stock_item_id: id, qty: counts.get(id)!.qty_stock_units, is_estimated: counts.get(id)!.is_estimated === 1 })),
    // the waste of every item linked now, counted or not: what it used is known
    cooked_waste: [...sums].flatMap(([id, s]) => (linkedNow(id) === null ? [] : [{ stock_item_id: id, qty: s.waste_cooked }])),
    excluded_cooked_ids: stoppedUnknown,
    excluded_reaches: stopped,
    usage: usage.items,
    explode,
  });

  // ⚠️ 08 v1.4.8 E5-9: valued at an average that some stock without an amount was blended into; figures and flag stay
  const items = sheet.items.map((row) => {
    const unpriced_qty = row.unit_cost_source === 'mwa' ? (costRows.get(row.stock_item_id)?.unpriced_qty ?? 0) : 0;
    return unpriced_qty > 0 ? { ...row, unpriced_qty } : row;
  });

  const uncalculated = notCalculated(inv, {
    dishes: usage.uncalculated,
    previous: prevSheet !== null && prevSheet.business_day_id === prevDay ? prevSheet.uncalculated : [],
    count: (id) => counts.get(id)?.qty_stock_units ?? null,
    wasted: (id) => (sums.get(id)?.waste_cooked ?? 0) > 0,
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
    items,
    cooked_reach: cookedReachNow(inv.sets).filter((r) => tonight.has(r.stock_item_id)), // E3-6
    ...(uncalculated.length === 0 ? {} : { uncalculated }), // E3-11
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
  return { events: [], result: { event_id: event!.event_id, business_day_id: p.business_day_id, items, flag_summary: sheet.flag_summary, ...(uncalculated.length === 0 ? {} : { uncalculated }) } };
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
