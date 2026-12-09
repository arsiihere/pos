// 08 v1.4 Part D §6.8 `GET /queries/daily-sheets?from=&to=` and §6.9 `GET /queries/daily-sheet?business_day_id=`, S15,
// §10.2 test 20, with the v1.0.1 patch (Dp-5: the period is the one business day; Dp-7: no `supersedes` history in the
// pilot; Dp-9: DEVICE queries for the Close screen, `close-daily-sheet` or `view-reports`, the last 14 by default;
// Dp-10: an unknown day → `404 BUSINESS_DAY_NOT_FOUND { business_day_id }`, a known day without a sheet → `404
// INVENTORY_SHEET_NOT_FOUND { business_day_id }`). Owner rulings G-7 / G-10: the detail never mixes units — per item
// only the rows in one unit (the sheet item's frozen `stock_unit`; see `referenceUnits`). D§11 step 14; 08d plan c2.
//
// Order (both): device staff session (route) → `close-daily-sheet` allowed, or `view-reports` allowed / requires_approval
// (AD-3: the handler checks through `ctx.directory`, session-masked, so `close-daily-sheet` is refused on an `everyone`
// device, 05a D-1; 403, 0 reads) → inventory configured (409, 0 reads) → the range check (list, 400, 0 reads) → reads.
//
// Statements: list 1 (`daily_sheets_date`); detail 3, fixed: 1 the day row with its sheet (404s), 2 the day's moves
// (reversed lines and replacements marked, each with its event's `recorded_at`), 3 the day's counts. 1 on a 404.
// Names come from the directory (in memory); the engine state is never read (C3).
import { DomainError } from '@pos/domain';
import {
  DailySheetQuery,
  DailySheetsQuery,
  type DailySheetClosedPayload,
  type DailySheetResponse,
  type DailySheetsResponse,
  type FlagSummary,
} from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { defineQuery, queryRegistry, type QueryCtx } from '../../queries/registry.js';
import { requireInventory, type InventoryContext } from '../items.js';

/** §6.8: at most 62 days (business dates, inclusive). */
export const DAILY_SHEETS_MAX_DAYS = 62;
/** Dp-9: the Close screen lists the last 14 sheets. */
export const DAILY_SHEETS_DEFAULT = 14;

const LIST_COLUMNS = 'business_day_id, business_date, flag_summary, out_of_date, closed_by, closed_at';
/** §6.8 default (Dp-9): the newest 14 sheets; two days of one date → the later day first. */
const LIST_LATEST = `SELECT ${LIST_COLUMNS} FROM daily_sheets ORDER BY business_date DESC, day_seq DESC LIMIT ${DAILY_SHEETS_DEFAULT}`;
/** §6.8 range (`daily_sheets_date`). */
const LIST_RANGE = `SELECT ${LIST_COLUMNS} FROM daily_sheets WHERE business_date BETWEEN ? AND ? ORDER BY business_date DESC, day_seq DESC`;

/** §6.9 read 1: the day (its `BusinessDayOpened` by `event_id`) LEFT JOIN its sheet. 0 rows = unknown day. */
const DAY_SHEET = `SELECT s.event_id, s.closed_by, s.closed_at, s.payload_json
  FROM events o LEFT JOIN daily_sheets s ON s.business_day_id = o.event_id
  WHERE o.event_id = ? AND o.stream_type = 'hub' AND o.event_type = 'BusinessDayOpened'`;

/** §6.9 read 2: the day's moves in fold order (a replacement sits at its original's `order_seq`), reversed lines kept. */
const MOVES = `SELECT m.event_id, m.stock_item_id, m.move, m.stock_unit, m.qty_stock_units, m.piece_count, m.unit_cost_micro,
       m.unit_cost_source, m.reversed, m.actor_id, e.recorded_at, json_extract(e.payload, '$.replaces_event_id') AS replaces_event_id
  FROM inventory_moves m JOIN events e ON e.event_id = m.event_id
  WHERE m.business_day_id = ? ORDER BY m.order_seq, m.seq, m.line_no`;

/** §6.9 read 3: the day's current counts (S9), with the count's frozen unit (G-7: its history row). */
const COUNTS = `SELECT c.stock_item_id, c.qty_stock_units, c.is_estimated, c.counted_by, c.counted_at, h.stock_unit
  FROM inventory_counts c LEFT JOIN inventory_count_history h ON h.event_id = c.event_id
  WHERE c.business_day_id = ? ORDER BY c.seq`;

interface ListRow {
  business_day_id: string;
  business_date: string;
  flag_summary: string;
  out_of_date: number;
  closed_by: string;
  closed_at: number;
}

interface DaySheetRow {
  event_id: string | null;
  closed_by: string | null;
  closed_at: number | null;
  payload_json: string | null;
}

interface MoveRow {
  event_id: string;
  stock_item_id: string;
  move: 'received' | 'transfer_in' | 'waste_raw' | 'waste_cooked';
  stock_unit: string;
  qty_stock_units: number;
  piece_count: number | null;
  unit_cost_micro: string | null;
  unit_cost_source: 'mwa' | 'menu' | null;
  reversed: number;
  actor_id: string;
  recorded_at: number;
  replaces_event_id: string | null;
}

interface CountRow {
  stock_item_id: string;
  qty_stock_units: number | null;
  is_estimated: number;
  counted_by: string;
  counted_at: number;
  stock_unit: string | null;
}

type Move = DailySheetResponse['moves'][number];

const MOVE_EVENT: Record<MoveRow['move'], [Move['event_type'], Move['stage']]> = {
  received: ['GoodsReceived', null],
  transfer_in: ['StockTransferReceived', null],
  waste_raw: ['WasteRecorded', 'raw'],
  waste_cooked: ['WasteRecorded', 'cooked'],
};

/**
 * Dp-9: `close-daily-sheet` allowed (listed-only: masked on an `everyone` device), or `view-reports` allowed or
 * requires_approval (as `requireViewReports`, 00 H-1). Refused → the hub any-of convention (billing/queries/bill.ts,
 * inventory-day.ts): the first key and its grant. 0 reads.
 */
function requireSheetReader(ctx: QueryCtx): void {
  const staffId = ctx.session?.staff_id ?? null;
  if (staffId === null) throw new DomainError('PERMISSION_DENIED', { permission: 'close-daily-sheet', grant: 'not_granted' });
  const close = ctx.directory.resolve(staffId, 'close-daily-sheet').grant;
  const reports = ctx.directory.resolve(staffId, 'view-reports').grant;
  if (close === 'allowed' || reports === 'allowed' || reports === 'requires_approval') return;
  throw new DomainError('PERMISSION_DENIED', { permission: 'close-daily-sheet', grant: close });
}

const DAY_MS = 86_400_000;

/** A business date's day number (UTC calendar arithmetic), or null when it is not a real date (2026-13-45). */
function dayNumber(date: string): number | null {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const ms = Date.UTC(y, m - 1, d);
  const back = new Date(ms);
  return back.getUTCFullYear() === y && back.getUTCMonth() === m - 1 && back.getUTCDate() === d ? ms / DAY_MS : null;
}

const dateOf = (day: number): string => new Date(day * DAY_MS).toISOString().slice(0, 10);

function invalid(path: string, message: string): DomainError {
  return new DomainError('VALIDATION_FAILED', { issues: [{ path, message }] });
}

/** §6.8: [from, to] inclusive, at most 62 days; one bound alone → the 62 days from / up to it. */
function range(q: { from?: string | undefined; to?: string | undefined }): [string, string] {
  const from = q.from === undefined ? null : dayNumber(q.from);
  const to = q.to === undefined ? null : dayNumber(q.to);
  if (q.from !== undefined && from === null) throw invalid('from', 'invalid_date');
  if (q.to !== undefined && to === null) throw invalid('to', 'invalid_date');
  const lo = from ?? to! - (DAILY_SHEETS_MAX_DAYS - 1);
  const hi = to ?? from! + (DAILY_SHEETS_MAX_DAYS - 1);
  if (lo > hi) throw invalid('from', 'after_to');
  if (hi - lo + 1 > DAILY_SHEETS_MAX_DAYS) throw invalid('to', `range_above_${DAILY_SHEETS_MAX_DAYS}_days`);
  return [dateOf(lo), dateOf(hi)];
}

const nameOf = (ctx: QueryCtx, staffId: string | null): string | null => (staffId === null ? null : (ctx.directory.get(staffId)?.display_name ?? null));

export function dailySheets(ctx: QueryCtx, q: { from?: string | undefined; to?: string | undefined }): DailySheetsResponse {
  requireSheetReader(ctx);
  requireInventory(ctx.branchConfig);
  const latest = q.from === undefined && q.to === undefined;
  const bounds = latest ? null : range(q); // 400 before any read
  const rows = (bounds === null ? ctx.db.prepare(LIST_LATEST).all() : ctx.db.prepare(LIST_RANGE).all(...bounds)) as ListRow[]; // 1
  return {
    sheets: rows.map((r) => ({
      business_day_id: r.business_day_id,
      business_date: r.business_date,
      flag_summary: JSON.parse(r.flag_summary) as FlagSummary,
      out_of_date: r.out_of_date === 1,
      closed_by: nameOf(ctx, r.closed_by),
      closed_at: r.closed_at,
    })),
  };
}

/**
 * G-7 / G-10: one unit per item in the detail — the sheet item's frozen `stock_unit`; for an item not on the sheet (a
 * cooked item, an excluded one) its current unit from the applied config; else the unit of its last row of the day.
 */
function referenceUnits(sheet: DailySheetClosedPayload, inv: InventoryContext, moves: readonly MoveRow[], counts: readonly CountRow[]): (id: string) => string | undefined {
  const units = new Map<string, string>();
  for (const m of moves) units.set(m.stock_item_id, m.stock_unit);
  for (const c of counts) if (c.stock_unit !== null) units.set(c.stock_item_id, c.stock_unit);
  for (const t of [...inv.sets.cooked.values(), ...inv.sets.a_items.values()]) units.set(t.item.stock_item_id, t.stock_unit);
  for (const i of sheet.items) units.set(i.stock_item_id, i.stock_unit);
  return (id) => units.get(id);
}

export function dailySheet(ctx: QueryCtx, q: { business_day_id: string }): DailySheetResponse {
  requireSheetReader(ctx);
  const inv = requireInventory(ctx.branchConfig);
  const db = ctx.db;
  const day = db.prepare(DAY_SHEET).get(q.business_day_id) as DaySheetRow | undefined; // 1
  if (day === undefined) throw new DomainError('BUSINESS_DAY_NOT_FOUND', { business_day_id: q.business_day_id });
  if (day.event_id === null || day.payload_json === null) throw new DomainError('INVENTORY_SHEET_NOT_FOUND', { business_day_id: q.business_day_id });
  const moves = db.prepare(MOVES).all(q.business_day_id) as MoveRow[]; // 2
  const counts = db.prepare(COUNTS).all(q.business_day_id) as CountRow[]; // 3
  const sheet = JSON.parse(day.payload_json) as DailySheetClosedPayload;
  const unitOf = referenceUnits(sheet, inv, moves, counts);

  return {
    event_id: day.event_id,
    sheet,
    closed_by: nameOf(ctx, day.closed_by),
    closed_at: day.closed_at ?? 0,
    moves: moves
      .filter((m) => m.stock_unit === unitOf(m.stock_item_id))
      .map((m) => {
        const [event_type, stage] = MOVE_EVENT[m.move];
        return {
          event_id: m.event_id,
          event_type,
          stage,
          stock_item_id: m.stock_item_id,
          qty_stock_units: m.qty_stock_units,
          piece_count: m.piece_count,
          unit_cost_micro: m.unit_cost_micro,
          unit_cost_source: m.unit_cost_source,
          reversed: m.reversed === 1,
          replaces_event_id: m.replaces_event_id,
          recorded_by_name: nameOf(ctx, m.actor_id),
          recorded_at: m.recorded_at,
        };
      }),
    counts: counts
      .filter((c) => c.stock_unit === null || c.stock_unit === unitOf(c.stock_item_id))
      .map((c) => ({
        stock_item_id: c.stock_item_id,
        qty_stock_units: c.qty_stock_units,
        is_estimated: c.is_estimated === 1,
        counted_by_name: nameOf(ctx, c.counted_by),
        counted_at: c.counted_at,
      })),
  };
}

export function registerDailySheetQueries(app: FastifyInstance): void {
  const registry = queryRegistry(app);
  registry.register(
    defineQuery({ resource: 'daily-sheets', sessionKind: 'device', session: 'required', querySchema: DailySheetsQuery, handle: (ctx, q) => ({ data: dailySheets(ctx, q) }) }),
  );
  registry.register(
    defineQuery({ resource: 'daily-sheet', sessionKind: 'device', session: 'required', querySchema: DailySheetQuery, handle: (ctx, q) => ({ data: dailySheet(ctx, q) }) }),
  );
}
