// 08 v1.4 Part D §6.6 `GET /queries/inventory-day?business_day_id=` (any S15 permission), S1, S2, S4, S6, S9, S10,
// S14, S18, S19, with the v1.0.1 patch (Dp-7: no reversal on a sheeted day; Dp-10: an unknown day → `404
// BUSINESS_DAY_NOT_FOUND`; Dp-11: the day row). Owner rulings G-6 (a packet always shows its menu cost), G-10 (today's
// cost reads the fold only in the item's current unit: `todaysCostFromRow`), G-11 (no countable day → `404
// BUSINESS_DAY_NOT_FOUND { business_day_id: null }`; §6.6 names no other answer). D§11 step 11; 08d plan h6.
//
// Order: device staff session (route) → any S15 permission through `ctx.directory` (AD-3 pattern; 403, 0 reads) →
// inventory configured (409, 0 reads) → the day row (404) → the six other reads → the response from the in-memory
// snapshot (`branchConfig()`, the module-08 CostInputs memo, h2's tracked sets).
//
// Statements: 8, fixed (§6.6; ⚠️ 08 v1.4.6: + the last deliveries; ⚠️ 15 v0.3 O-2: + the weekly items' last counts): 1 the day row (with G-18 (a) `closable_day`), 2 the moves of the day, 3 the counts of the day, 4 the day set, 5 the
// item costs of the listed A-items (`IN`), 6 the sheet row (with "a later day has a sheet", S14 / S19). 0 when refused
// before the day row; 1 for an unknown day. The engine state is never read (C3, test 21); names come from the
// directory (in memory); `reversible` from the S19 rules without a read. G-15 (a): a `close-daily-sheet` holder's
// `my_entries` lists every entry of the day (the recorder's name from the directory), anyone else's only their own.
import { DomainError, INVENTORY_PERMISSIONS } from '@pos/domain';
import { InventoryDayQuery, type InventoryCountWire, type InventoryDayResponse } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { defineQuery, queryRegistry, type QueryCtx } from '../../queries/registry.js';
import { lastDeliveries, lastDeliveryWire } from '../bills.js';
import { narrowStockUnit, todaysCostFromRow, toTodaysCostWire, type ItemCostRow } from '../cost.js';
import { noLongerTracked, requireInventory, resolvableUnits, type InventoryContext, type RequiredSet, type TrackedItem } from '../items.js';

const MAX_SEQ = '9223372036854775807';

/**
 * 1. Dp-11 day row (the Part C §6.5 pattern): the day's `BusinessDayOpened` by `event_id`; without an id §6.6's
 * default "the open day, else the latest closed day with no sheet of its own and none on a later day" = the latest
 * opened day with no `daily_sheets` row at or after its `day_seq` (08 v1.4.4, QA P1-32; an open day never has one).
 * `latest` = no later open; `closed` = an EXISTS `BusinessDayClosed` before the next open.
 * G-18 (a), in the same statement: `p` = the previous opened day (before `d`; when `d` is open it is the latest closed
 * day), kept only when it was closed before `d` opened and no sheet is at or after its `day_seq` (its own, or a later
 * day's) → `closable_id` / `closable_date`; the handler shows it only when `d` is open.
 */
const DAY_ROW = `
WITH d AS (
  SELECT o.event_id, o.stream_id, o.seq, json_extract(o.payload, '$.business_date') AS business_date,
         (SELECT n.seq FROM events n
           WHERE n.stream_type = 'hub' AND n.stream_id = o.stream_id AND n.event_type = 'BusinessDayOpened' AND n.seq > o.seq
           ORDER BY n.seq LIMIT 1) AS next_seq
    FROM events o
   WHERE o.stream_type = 'hub' AND o.event_type = 'BusinessDayOpened'
     AND o.event_id = COALESCE(:business_day_id,
           (SELECT l.event_id FROM events l
             WHERE l.stream_type = 'hub' AND l.event_type = 'BusinessDayOpened'
               AND NOT EXISTS (SELECT 1 FROM daily_sheets ls WHERE ls.day_seq >= l.seq)
             ORDER BY l.seq DESC LIMIT 1))),
p AS (
  SELECT o.event_id, json_extract(o.payload, '$.business_date') AS business_date, o.seq
    FROM events o, d
   WHERE o.stream_type = 'hub' AND o.stream_id = d.stream_id AND o.event_type = 'BusinessDayOpened' AND o.seq < d.seq
   ORDER BY o.seq DESC LIMIT 1)
SELECT d.event_id AS business_day_id, d.business_date, d.seq AS day_seq, d.next_seq IS NULL AS latest,
       EXISTS (SELECT 1 FROM events c
                WHERE c.stream_type = 'hub' AND c.stream_id = d.stream_id AND c.event_type = 'BusinessDayClosed'
                  AND c.seq > d.seq AND c.seq < COALESCE(d.next_seq, ${MAX_SEQ})) AS closed,
       p.event_id AS closable_id, p.business_date AS closable_date
  FROM d LEFT JOIN p
    ON EXISTS (SELECT 1 FROM events c
                WHERE c.stream_type = 'hub' AND c.stream_id = d.stream_id AND c.event_type = 'BusinessDayClosed'
                  AND c.seq > p.seq AND c.seq < d.seq)
   AND NOT EXISTS (SELECT 1 FROM daily_sheets s WHERE s.day_seq >= p.seq)`;

/** 2. The day's moves; reversed lines are absent (S19), a replacement's lines are on the reversed event's day. */
const MOVES = `SELECT event_id, stock_item_id, move, stock_unit, qty_stock_units, piece_count, actor_id, seq, order_seq
  FROM inventory_moves WHERE business_day_id = ? AND reversed = 0 ORDER BY seq, line_no`;

/** 3. The day's current counts (S9: the latest per item), with the count's frozen unit (G-7: its history row). */
const COUNTS = `SELECT c.event_id, c.stock_item_id, c.qty_stock_units, c.is_estimated, c.counted_by, c.counted_at, c.seq, h.stock_unit
  FROM inventory_counts c LEFT JOIN inventory_count_history h ON h.event_id = c.event_id
  WHERE c.business_day_id = ? ORDER BY c.seq`;

/** 4. The day's frozen required set (v0.4 N-2). */
const DAY_SET = 'SELECT a_item_ids, cooked_item_ids FROM inventory_day_sets WHERE business_day_id = ?';

/** 5. The listed A-items' cost rows (`IN`), for `todays_cost`. */
const COSTS = `SELECT stock_item_id, avg_micro, max_seen, stock_unit FROM inventory_item_cost
  WHERE stock_item_id IN (SELECT value FROM json_each(?))`;

/** 6. The day's sheet row, and whether a later business day (by `day_seq`) has a sheet (S14, S19). */
const SHEET = `SELECT s.event_id, s.flag_summary, s.out_of_date,
       EXISTS (SELECT 1 FROM daily_sheets l WHERE l.day_seq > :day_seq) AS later_sheet
  FROM (SELECT :business_day_id AS id) d LEFT JOIN daily_sheets s ON s.business_day_id = d.id`;

/** 8 (⚠️ 15 v0.3 O-2). Each weekly item's last count with a number on a day before this one, in its frozen unit. */
const LAST_COUNTS = `SELECT i.value AS stock_item_id, h.qty_stock_units, h.stock_unit, json_extract(o.payload, '$.business_date') AS business_date
  FROM json_each(:ids) i
  JOIN inventory_count_history h ON h.event_id = (
    SELECT x.event_id FROM inventory_count_history x
     WHERE x.stock_item_id = i.value AND x.qty_stock_units IS NOT NULL AND x.day_seq < :day_seq ORDER BY x.day_seq DESC, x.seq DESC LIMIT 1)
  JOIN events o ON o.event_id = h.business_day_id`;

interface DayRow {
  business_day_id: string;
  business_date: string;
  day_seq: number;
  latest: number;
  closed: number;
  closable_id: string | null;
  closable_date: string | null;
}

interface MoveRow {
  event_id: string;
  stock_item_id: string;
  move: 'received' | 'transfer_in' | 'waste_raw' | 'waste_cooked';
  stock_unit: string;
  qty_stock_units: number;
  piece_count: number | null;
  actor_id: string;
  seq: number;
  order_seq: number;
}

interface CountRow {
  event_id: string;
  stock_item_id: string;
  qty_stock_units: number | null;
  is_estimated: number;
  counted_by: string;
  counted_at: number;
  seq: number;
  stock_unit: string | null;
}

interface SheetRow {
  event_id: string | null;
  flag_summary: string | null;
  out_of_date: number | null;
  later_sheet: number;
}

type EntryType = InventoryDayResponse['my_entries'][number]['type'];

const MOVE_EVENT: Record<MoveRow['move'], EntryType> = {
  received: 'GoodsReceived',
  transfer_in: 'StockTransferReceived',
  waste_raw: 'WasteRecorded',
  waste_cooked: 'WasteRecorded',
};

/** §6.6 "any S15 permission" (AD-3 pattern: the handler checks through `ctx.directory`, session-masked). 0 reads. */
export function requireAnyInventoryPermission(ctx: QueryCtx): string {
  const staffId = ctx.session?.staff_id ?? null;
  if (staffId === null || !INVENTORY_PERMISSIONS.some((p) => ctx.directory.resolve(staffId, p).grant === 'allowed')) {
    // hub any-of convention (billing/queries/bill.ts, fiscal/status.ts): the first key and its grant
    const permission = INVENTORY_PERMISSIONS[0];
    throw new DomainError('PERMISSION_DENIED', { permission, grant: staffId === null ? 'not_granted' : ctx.directory.resolve(staffId, permission).grant });
  }
  return staffId;
}

/** Per item: the day's sums of its moves and the largest `order_seq` of its moves (for "after count"). */
interface ItemMoves {
  received: number;
  received_pieces: number;
  transfer_in: number;
  waste_raw: number;
  waste_cooked: number;
  last_order_seq: number;
}

/**
 * G-7 (condition 4: g and piece never in one sum) / G-10 (every read compares a row's unit with the item's current
 * unit): only the rows in the item's current stock unit are summed; rows in another unit are left out (0 statements).
 */
function sumMoves(moves: readonly MoveRow[], unitOf: (id: string) => string | undefined): Map<string, ItemMoves> {
  const out = new Map<string, ItemMoves>();
  for (const m of moves) {
    if (m.stock_unit !== unitOf(m.stock_item_id)) continue;
    let s = out.get(m.stock_item_id);
    if (s === undefined) {
      s = { received: 0, received_pieces: 0, transfer_in: 0, waste_raw: 0, waste_cooked: 0, last_order_seq: 0 };
      out.set(m.stock_item_id, s);
    }
    if (m.move === 'received') {
      s.received += m.qty_stock_units;
      s.received_pieces += m.piece_count ?? 0;
    } else if (m.move === 'transfer_in') s.transfer_in += m.qty_stock_units;
    else if (m.move === 'waste_raw') s.waste_raw += m.qty_stock_units;
    else s.waste_cooked += m.qty_stock_units;
    s.last_order_seq = Math.max(s.last_order_seq, m.order_seq);
  }
  return out;
}

/** E3-12: the ingredients and packets with a readable unit that are not counted daily, by name. */
function otherItems(inv: InventoryContext): TrackedItem[] {
  const out: TrackedItem[] = [];
  for (const item of inv.inputs.items.values()) {
    const stock_unit = narrowStockUnit(item.stock_unit);
    if (stock_unit !== null && !item.is_a_item && (item.kind === 'ingredient' || item.kind === 'packet')) out.push({ item, stock_unit });
  }
  return out.sort((a, b) => a.item.name.localeCompare(b.item.name) || (a.item.stock_item_id < b.item.stock_item_id ? -1 : 1));
}

export function inventoryDay(ctx: QueryCtx, q: { business_day_id?: string | undefined }): InventoryDayResponse {
  const me = requireAnyInventoryPermission(ctx);
  const inv = requireInventory(ctx.branchConfig);
  const db = ctx.db;
  const day = db.prepare(DAY_ROW).get({ business_day_id: q.business_day_id ?? null }) as DayRow | undefined; // 1
  // Dp-10 / G-11: an unknown id → that id; no countable day (no id sent) → null
  if (day === undefined) throw new DomainError('BUSINESS_DAY_NOT_FOUND', { business_day_id: q.business_day_id ?? null });
  const moves = db.prepare(MOVES).all(day.business_day_id) as MoveRow[]; // 2
  const counts = db.prepare(COUNTS).all(day.business_day_id) as CountRow[]; // 3
  const setRow = db.prepare(DAY_SET).get(day.business_day_id) as { a_item_ids: string; cooked_item_ids: string } | undefined; // 4
  const unitOf = (id: string): string | undefined => narrowStockUnit(inv.inputs.items.get(id)?.stock_unit ?? '') ?? undefined;
  const aItems = [...inv.sets.a_items.values()];
  const costRows = new Map(
    (db.prepare(COSTS).all(JSON.stringify(aItems.map((a) => a.item.stock_item_id))) as Array<ItemCostRow & { stock_item_id: string }>).map((r) => [r.stock_item_id, r]),
  ); // 5
  const sheet = db.prepare(SHEET).get({ business_day_id: day.business_day_id, day_seq: day.day_seq }) as SheetRow; // 6

  const others = otherItems(inv);
  const last = lastDeliveries(db, [...aItems, ...others].map((t) => t.item.stock_item_id)); // 7 (⚠️ 08 v1.4.8 E5-11: every raw item)
  const lastDelivery = (t: TrackedItem) => lastDeliveryWire(last(t.item.stock_item_id, t.stock_unit));
  const sums = sumMoves(moves, unitOf);
  // G-7 / G-10: a count in another unit than the item's current one is not shown
  const countOf = new Map(counts.filter((c) => c.stock_unit === unitOf(c.stock_item_id)).map((c) => [c.stock_item_id, c]));
  const nameOf = (staffId: string): string | null => ctx.directory.get(staffId)?.display_name ?? null;
  const countWire = (c: CountRow | undefined): InventoryCountWire | null =>
    c === undefined ? null : { qty_stock_units: c.qty_stock_units, is_estimated: c.is_estimated === 1, counted_by_name: nameOf(c.counted_by), counted_at: c.counted_at };
  // S14: a move of the item on that day ordered after its count (by order_seq; a count's order_seq is its seq). A null
  // count is "not counted" (S9), so nothing is after it.
  const afterCount = (id: string): boolean => {
    const c = countOf.get(id);
    return c !== undefined && c.qty_stock_units !== null && (sums.get(id)?.last_order_seq ?? 0) > c.seq;
  };
  const at = { branch_id: ctx.branchConfig?.branch_id ?? null, now_ms: ctx.now };

  const a_items = aItems.map((t) => {
    const id = t.item.stock_item_id;
    const s = sums.get(id);
    return {
      stock_item_id: id,
      name: t.item.name,
      code: t.item.code ?? null,
      kind: t.item.kind as 'ingredient' | 'packet',
      stock_unit: t.stock_unit,
      units: resolvableUnits(inv, t),
      must_weigh_on_receipt: t.item.must_weigh_on_receipt === true,
      track_piece_count: t.item.track_piece_count === true,
      // S6 / S18 / G-6 / G-10: the kind and the unit are read now, from the applied config
      todays_cost: toTodaysCostWire(todaysCostFromRow(inv.inputs, id, costRows.get(id), at), t.stock_unit),
      received: s?.received ?? 0,
      received_pieces: s?.received_pieces ?? 0,
      transfer_in: s?.transfer_in ?? 0,
      user_waste_raw: s?.waste_raw ?? 0,
      count: countWire(countOf.get(id)),
      moves_after_count: afterCount(id),
      last_delivery: lastDelivery(t),
    };
  });
  const cooked_items = [...inv.sets.cooked.values()].map((t) => {
    const id = t.item.stock_item_id;
    return {
      stock_item_id: id,
      name: t.item.name,
      stock_unit: t.stock_unit,
      user_waste: sums.get(id)?.waste_cooked ?? 0,
      count: countWire(countOf.get(id)),
      // ⚠️ 08 v1.4.6 E3-4: a waste after a count-only item's count never holds the sheet
      moves_after_count: t.count_only === null && afterCount(id),
      count_only: t.count_only,
    };
  });
  // ⚠️ 08 v1.4.6 E3-12: what is received and wasted but not counted daily, by name
  const other_items = others.map((t) => {
    const id = t.item.stock_item_id;
    const s = sums.get(id);
    return {
      stock_item_id: id,
      name: t.item.name,
      code: t.item.code ?? null,
      kind: t.item.kind as 'ingredient' | 'packet',
      stock_unit: t.stock_unit,
      units: resolvableUnits(inv, t),
      must_weigh_on_receipt: t.item.must_weigh_on_receipt === true,
      track_piece_count: t.item.track_piece_count === true,
      received: s?.received ?? 0,
      received_pieces: s?.received_pieces ?? 0,
      transfer_in: s?.transfer_in ?? 0,
      user_waste_raw: s?.waste_raw ?? 0,
      last_delivery: lastDelivery(t),
    };
  });

  const weekly = [...inv.sets.weekly.values()].sort((a, b) => a.item.name.localeCompare(b.item.name) || (a.item.stock_item_id < b.item.stock_item_id ? -1 : 1));
  const lastCounts = new Map(
    (db.prepare(LAST_COUNTS).all({ ids: JSON.stringify(weekly.map((t) => t.item.stock_item_id)), day_seq: day.day_seq }) as Array<{ stock_item_id: string; qty_stock_units: number; stock_unit: string; business_date: string }>).map((r) => [r.stock_item_id, r]),
  ); // 8
  const weekly_items = weekly.map((t) => {
    const id = t.item.stock_item_id;
    const l = lastCounts.get(id);
    return {
      stock_item_id: id,
      name: t.item.name,
      stock_unit: t.stock_unit,
      units: resolvableUnits(inv, t),
      count_weekday: t.count_weekday,
      count: countWire(countOf.get(id)),
      last_count: l === undefined || l.stock_unit !== t.stock_unit ? null : { business_date: l.business_date, qty_stock_units: l.qty_stock_units },
    };
  });

  // G-15 (a): `my_entries` = the caller's entries; for a `close-daily-sheet` holder (through `ctx.directory`, as
  // ReverseInventoryEntry's "own entry, else close-daily-sheet"), every entry of that day. Another person's entry names
  // its recorder from the directory (in memory, no read). S19 without a read: GoodsReceived / StockTransferReceived /
  // WasteRecorded only (counts are recounted), not reversed (reversed lines are absent), the pipeline's
  // `reverse-inventory-entry`, own entry or `close-daily-sheet`, and (Dp-7) the day has no sheet and no later day has one.
  const allEntries = ctx.directory.resolve(me, 'close-daily-sheet').grant === 'allowed';
  const dayReversible = sheet.event_id === null && sheet.later_sheet === 0 && ctx.directory.resolve(me, 'reverse-inventory-entry').grant === 'allowed';
  const itemName = (id: string): string => inv.inputs.items.get(id)?.name ?? id;
  const shown = (by: string): boolean => by === me || allEntries;
  const entries = new Map<string, { seq: number; type: EntryType; by: string; parts: string[] }>();
  for (const m of moves) {
    if (!shown(m.actor_id)) continue;
    let e = entries.get(m.event_id);
    if (e === undefined) {
      e = { seq: m.seq, type: MOVE_EVENT[m.move], by: m.actor_id, parts: [] };
      entries.set(m.event_id, e);
    }
    e.parts.push(`${itemName(m.stock_item_id)} ${m.qty_stock_units} ${m.stock_unit}`);
  }
  for (const c of counts) {
    if (!shown(c.counted_by)) continue;
    entries.set(c.event_id, {
      seq: c.seq,
      type: 'CountRecorded',
      by: c.counted_by,
      parts: [c.qty_stock_units === null ? `${itemName(c.stock_item_id)} –` : `${itemName(c.stock_item_id)} ${c.qty_stock_units} ${c.stock_unit ?? ''}`.trimEnd()],
    });
  }
  const summaryOf = (e: { by: string; parts: string[] }): string => {
    const text = e.parts.join(', ');
    if (e.by === me) return text;
    const name = nameOf(e.by);
    return name === null ? text : `${name}: ${text}`;
  };
  // every listed entry is the caller's own or the caller holds close-daily-sheet, so the S19 "who" rule holds for each
  const my_entries = [...entries.entries()]
    .sort((a, b) => a[1].seq - b[1].seq)
    .map(([event_id, e]) => ({ event_id, type: e.type, summary: summaryOf(e), reversible: e.type !== 'CountRecorded' && dayReversible }));

  const dayOpen = day.latest === 1 && day.closed === 0;
  const frozen: RequiredSet | null =
    setRow === undefined ? null : { a_item_ids: JSON.parse(setRow.a_item_ids) as string[], cooked_item_ids: JSON.parse(setRow.cooked_item_ids) as string[] };

  return {
    business_day_id: day.business_day_id,
    business_date: day.business_date,
    day_state: dayOpen ? 'open' : 'closed',
    sheet:
      sheet.event_id === null
        ? null
        : { event_id: sheet.event_id, flag_summary: JSON.parse(sheet.flag_summary ?? '{}') as NonNullable<InventoryDayResponse['sheet']>['flag_summary'], out_of_date: sheet.out_of_date === 1 },
    // G-18 (a): only on an open day (from the day row, statement 1)
    closable_day: dayOpen && day.closable_id !== null && day.closable_date !== null ? { business_day_id: day.closable_id, business_date: day.closable_date } : null,
    next_day_open: day.latest === 0,
    required_frozen: frozen !== null,
    no_longer_tracked: frozen === null ? [] : noLongerTracked(frozen, inv.sets),
    a_items,
    cooked_items,
    other_items,
    weekly_items,
    dropped: inv.sets.dropped,
    my_entries,
  };
}

export function registerInventoryDayQuery(app: FastifyInstance): void {
  queryRegistry(app).register(
    defineQuery({
      resource: 'inventory-day',
      sessionKind: 'device',
      session: 'required',
      querySchema: InventoryDayQuery,
      handle: (ctx, q) => ({ data: inventoryDay(ctx, q) }),
    }),
  );
}
