import { DomainError, qtyStockUnits } from '@pos/domain';
import { RecordCountPayload, type CountRecordedPayload, type EventDraft, type RecordCountResult } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { defineCommand, type CommandCtx } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { guardLargeQuantity, type ItemCostRow } from '../cost.js';
import { checkLineItem, cookedReachNow, requiredSetNow, requireInventory, resolveLineUnit, type TrackedItem } from '../items.js';

// 08 v1.4 Part D §6.4 RecordCount (`count-inventory`, device, not queueable), S9, S14, S19, v0.4 N-2, with the v1.0.1
// patch: Dp-7 (a sheeted day → `409 has_sheet` for everyone: no manager recount, no `out_of_date` in the pilot), Dp-10
// (an unknown day → `404 BUSINESS_DAY_NOT_FOUND`), Dp-11 (the day row), Dp-12 (the screen always sends the day; the
// default stays for tests / admin), Dp-13 (the `superseded` read is counted). Owner G-7: each CountRecorded carries the
// item's `stock_unit` from the snapshot at record time. D§11 step 9; 08d plan h4.
//
// Order (§3.2 / §6.4 script): payload Zod → static permission (pipeline) → inventory configured → S2 per entry → day
// rule S14 → S3 per entry (`qty_num` 0 allowed; null = not counted) → cost rows → S19 guard → day set → superseded →
// one CountRecorded per entry on `sheet:<business_day_id>`; the day's first carries `required_set` (N-2).
//
// Handler statements: 5, fixed — the day row (1), the sheets of later days (1), the entries' cost rows (1, `IN`), the
// day set (1), the entries' current counts of the day (1, `superseded`). The append and the projection folds (h1: per
// event 1 day_seq + 1 history + 1 counts upsert + 1 cost upsert, +1 day-set INSERT OR IGNORE on the first) are apart.

/** §3.3: `qty_stock_units` ≤ 10⁹ (§5.3 MAX_QTY). */
const MAX_STOCK_UNITS = 1_000_000_000;
const MAX_SEQ = '9223372036854775807';

/**
 * Dp-11 day row (the Part C §6.5 pattern), 1 statement: the day's `BusinessDayOpened` by `event_id` (no id → §6.4's
 * default "the open day, else the latest closed day without sheet" = the latest opened day with no sheet: an open day
 * never has one; with a later sheeted day it then answers `later_sheet`), `closed` = an EXISTS `BusinessDayClosed`
 * before the next open, `latest` = no later open, its sheet (LEFT JOIN daily_sheets). No day at all (or every day
 * sheeted) and no id → `404 BUSINESS_DAY_NOT_FOUND { business_day_id: null }` (Part D names no answer; as built).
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
           (SELECT l.event_id FROM events l LEFT JOIN daily_sheets ls ON ls.business_day_id = l.event_id
             WHERE l.stream_type = 'hub' AND l.event_type = 'BusinessDayOpened' AND ls.business_day_id IS NULL
             ORDER BY l.seq DESC LIMIT 1)))
SELECT d.event_id AS business_day_id, d.business_date, d.seq AS day_seq, d.next_seq IS NULL AS latest,
       EXISTS (SELECT 1 FROM events c
                WHERE c.stream_type = 'hub' AND c.stream_id = d.stream_id AND c.event_type = 'BusinessDayClosed'
                  AND c.seq > d.seq AND c.seq < COALESCE(d.next_seq, ${MAX_SEQ})) AS closed,
       s.event_id AS sheet_event_id
  FROM d LEFT JOIN daily_sheets s ON s.business_day_id = d.event_id`;

/** S14: a sheet on a later business day (by `day_seq`). 1 statement. */
const LATER_SHEET = 'SELECT 1 FROM daily_sheets WHERE day_seq > ? LIMIT 1';

const COST_ROWS = `SELECT stock_item_id, avg_micro, max_seen, stock_unit FROM inventory_item_cost
  WHERE stock_item_id IN (SELECT value FROM json_each(?))`;

/** v0.4 N-2: does the day have its frozen set (a CountRecorded with `required_set`) already. */
const DAY_SET = 'SELECT 1 FROM inventory_day_sets WHERE business_day_id = ?';

/** S9 / Dp-13: the entries already counted that day (a recount supersedes). */
const COUNTED = `SELECT stock_item_id FROM inventory_counts
  WHERE business_day_id = ? AND stock_item_id IN (SELECT value FROM json_each(?))`;

interface DayRow {
  business_day_id: string;
  business_date: string;
  day_seq: number;
  latest: number;
  closed: number;
  sheet_event_id: string | null;
}

type Payload = RecordCountPayload;

function notAllowed(business_day_id: string, reason: 'not_closed' | 'has_sheet' | 'later_sheet'): DomainError {
  return new DomainError('INVENTORY_DAY_NOT_ALLOWED', { business_day_id, reason });
}

/**
 * S14 (Dp-7, Dp-10): the open day, or a closed day without a sheet when no later day has one. 2 statements.
 * Unknown → 404; its own sheet → `has_sheet` (everyone, Dp-7); a later sheet → `later_sheet`; neither open nor closed →
 * `not_closed`.
 */
function countDay(ctx: CommandCtx, requested: string | undefined): DayRow {
  const day = ctx.tx.db.prepare(DAY_ROW).get({ business_day_id: requested ?? null }) as DayRow | undefined;
  if (day === undefined) throw new DomainError('BUSINESS_DAY_NOT_FOUND', { business_day_id: requested ?? null });
  const later = ctx.tx.db.prepare(LATER_SHEET).get(day.day_seq) !== undefined;
  if (day.sheet_event_id !== null) throw notAllowed(day.business_day_id, 'has_sheet');
  if (later) throw notAllowed(day.business_day_id, 'later_sheet');
  const open = day.latest === 1 && day.closed === 0;
  if (!open && day.closed !== 1) throw notAllowed(day.business_day_id, 'not_closed');
  return day;
}

interface Resolved {
  stock_item_id: string;
  tracked: TrackedItem;
  entered: CountRecordedPayload['entered'];
  qty_stock_units: number | null;
  is_estimated: boolean;
  confirm_large: boolean | undefined;
}

function recordCount(ctx: CommandCtx, p: Payload): { events: EventDraft[]; result: RecordCountResult } {
  const inv = requireInventory(branchConfig());
  // S2 per entry (A-item → raw count, tracked cooked item → cooked count), before any read
  const items = p.entries.map((e) => checkLineItem(inv, e.stock_item_id, 'count').tracked);
  const day = countDay(ctx, p.business_day_id);
  // S3: the entered unit → the item's stock unit, rounded once; null = not counted
  const lines: Resolved[] = p.entries.map((e, i) => {
    const tracked = items[i]!;
    const base = { stock_item_id: e.stock_item_id, tracked, is_estimated: e.is_estimated, confirm_large: e.confirm_large };
    if (e.qty === null) return { ...base, entered: null, qty_stock_units: null };
    const conv = resolveLineUnit(inv, tracked, e.qty.unit_name, { field: `entries.${i}.qty.unit_name` });
    const qty = qtyStockUnits(BigInt(e.qty.qty_num), BigInt(e.qty.qty_den), conv);
    if (qty > BigInt(MAX_STOCK_UNITS)) throw new DomainError('VALIDATION_FAILED', { issues: [{ path: `entries.${i}.qty`, message: 'qty_stock_units_above_max' }] });
    const entered = { unit_name: e.qty.unit_name, qty_num: e.qty.qty_num, qty_den: e.qty.qty_den, conv_num: Number(conv.num), conv_den: Number(conv.den) };
    return { ...base, entered, qty_stock_units: Number(qty) };
  });
  const ids = JSON.stringify(lines.map((l) => l.stock_item_id));
  // S19 guard against the item's own max_seen (raw: receipts and counts; cooked: its largest count), in its current unit
  const rows = new Map((ctx.tx.db.prepare(COST_ROWS).all(ids) as Array<ItemCostRow & { stock_item_id: string }>).map((r) => [r.stock_item_id, r]));
  for (const l of lines) {
    if (l.qty_stock_units === null) continue;
    guardLargeQuantity({ stock_item_id: l.stock_item_id, qty_stock_units: l.qty_stock_units, confirm_large: l.confirm_large }, rows.get(l.stock_item_id), l.tracked.stock_unit);
  }
  // v0.4 N-2: the day's first CountRecorded carries the required set as of now
  const frozen = ctx.tx.db.prepare(DAY_SET).get(day.business_day_id) !== undefined;
  const counted = new Set(ctx.tx.db.prepare(COUNTED).pluck().all(day.business_day_id, ids) as string[]);
  // ⚠️ 15 v0.3 I-1: a weekly item freezes no list: the set goes on the first entry that is not one
  const carrier = frozen ? -1 : lines.findIndex((l) => !inv.sets.weekly.has(l.stock_item_id));
  const occurred_at = ctx.clock.branchNow();
  const events: EventDraft[] = lines.map((l, i) => {
    const prepared = inv.sets.cooked.get(l.stock_item_id);
    const payload: CountRecordedPayload = {
      business_day_id: day.business_day_id,
      business_date: day.business_date,
      stock_item_id: l.stock_item_id,
      stock_unit: l.tracked.stock_unit, // G-7
      kind: 'closing',
      entered: l.entered,
      qty_stock_units: l.qty_stock_units,
      is_estimated: l.is_estimated,
      ...(l.confirm_large === undefined ? {} : { confirm_large: l.confirm_large }),
      ...(i === carrier ? { required_set: { ...requiredSetNow(inv.sets), cooked_reach: cookedReachNow(inv.sets) } } : {}),
      // ⚠️ 08 v1.4.6 E3-3: what a prepared item touches at this count (null = count-only)
      ...(prepared === undefined ? {} : { reach: prepared.reach }),
    };
    return {
      stream_type: 'inventory',
      stream_id: `sheet:${day.business_day_id}`,
      event_type: 'CountRecorded',
      schema_version: 1,
      payload,
      occurred_at,
      actor_id: ctx.actor.staffId,
      device_id: ctx.actor.deviceId,
    };
  });
  return {
    events,
    result: {
      business_day_id: day.business_day_id,
      counts: lines.map((l) => ({ stock_item_id: l.stock_item_id, qty_stock_units: l.qty_stock_units, superseded: counted.has(l.stock_item_id) })),
    },
  };
}

export const recordCountCommand = defineCommand({
  commandType: 'RecordCount',
  payloadSchema: RecordCountPayload,
  sessionKind: 'device',
  permission: 'count-inventory',
  handle: (ctx, payload) => recordCount(ctx, payload),
});

export function registerRecordCount(app: FastifyInstance): void {
  commandRegistry(app).register(recordCountCommand);
}
