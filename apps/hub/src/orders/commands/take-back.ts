// 24 v0.3 TakeBack: dishes given out by mistake go back to the Pass as ready, or to their station when nobody marked them
// done. Only where the food is changes: no amount, no stock, no slip (T-1a, T-6). Not queueable (T-12). The right is
// checked here (HANDLER_CHECKED_COMMANDS, T-8).
// Order of checks: payload → order (404) → who may hand over this order (403) → cancelled → day closed for it → a delivery
// that is not `waiting` → each named row. A row nobody has given out (any more) is skipped, so two people tapping at once
// make one take-back.
// Statements: 1 order, 1 lines, + 1 `currentTableOf` (only floors), + 1 a delivery's state, 1 refunds of the rows (+ 1 the
// invoices when there are any), 1 hand-overs, 1 the order's events, + 1 the table's mark (no food among the rows).
import { DomainError } from '@pos/domain';
import { isEngineLine, isOrderInEngine } from '@pos/engine';
import { ItemAddedPayload, OrderLinePayload, type EventDraft, type ItemsTakenBackPayload } from '@pos/events';
import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { alerts } from '../../alerts/raise.js';
import { returnedLinesOfBills } from '../../billing/commands/return-items.js';
import type { CommandCtx } from '../../commands/registry.js';
import { defineCommand } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { currentTableOf } from '../../tables/reads.js';
import { carryTo, routedPointOf } from '../build-submit.js';
import type { LineView, OrderType } from '../contracts.js';
import { orderLines } from '../exports.js';
import { orderHistory, type OrderHistory, type RowHistory } from '../order-history.js';
import { orderCovered, servingOrders, type ScopedOrder } from './mark-served.js';

export const TakeBackPayload = z
  .object({
    order_id: z.string().min(1),
    order_item_ids: z
      .array(z.string().min(1))
      .min(1)
      .max(100)
      .refine((ids) => new Set(ids).size === ids.length, { message: 'duplicate order_item_id' }),
  })
  .strict();
type Payload = z.infer<typeof TakeBackPayload>;
type TakenBackLine = ItemsTakenBackPayload['lines'][number];

const wrongStage = (order_item_id: string, stage: string): DomainError => new DomainError('ITEM_WRONG_STAGE', { order_item_id, stage });

/** T-8 "can hand over": may run the Pass, or may mark this order served (02b §3.14 scope). */
function requireHandsOver(ctx: CommandCtx, order: ScopedOrder): void {
  const staffId = ctx.actor.staffId;
  const served = staffId === null ? null : ctx.directory.resolve(staffId, 'mark-served');
  if (staffId !== null) {
    if (ctx.directory.resolve(staffId, 'run-pass').grant === 'allowed') return;
    if (served?.grant === 'allowed') {
      const tables = order.order_type === 'dine_in' && served.scope === 'my_floors' ? currentTableOf(ctx.tx.db, [order.order_id]) : null;
      if (orderCovered(order, { staffId, resolution: served }, tables, (id) => ctx.directory.floorsOf(id))) return;
      throw new DomainError('PERMISSION_DENIED', { reason: 'outside_scope', order_ids: [order.order_id] });
    }
  }
  throw new DomainError('PERMISSION_DENIED', { permission: 'mark-served', grant: served?.grant ?? 'not_granted' });
}

interface HandedRow {
  order_item_id: string;
  handover_id: string;
  handed_at: number;
  receiver_staff_id: string;
  settled: 0 | 1;
  open_lines: number;
  /** the receiver's card "Served?", null = closed */
  card: string | null;
}

/** 1 statement: the hand-overs the rows are in. */
function handedRows(db: Database.Database, ids: readonly string[]): Map<string, HandedRow> {
  const rows = db
    .prepare(
      `SELECT l.order_item_id, l.handover_id, h.handed_at, h.receiver_staff_id, l.settled_at IS NOT NULL AS settled, h.open_lines,
              CASE WHEN h.card_closed_at IS NULL THEN h.served_card_alert_id END AS card
         FROM handover_lines l JOIN handovers h ON h.handover_id = l.handover_id
        WHERE l.order_item_id IN (SELECT value FROM json_each(?))`,
    )
    .all(JSON.stringify(ids)) as HandedRow[];
  return new Map(rows.map((r) => [r.order_item_id, r]));
}

/** T-7: the rows whose money was given back whole (05's rule: every live invoice with it returned it). */
function refundedRows(db: Database.Database, lines: readonly LineView[]): Set<string> {
  const ids = JSON.stringify(lines.map((l) => l.order_item_id));
  const bills = db
    .prepare('SELECT DISTINCT r.bill_id FROM bill_return_lines l JOIN bill_returns r ON r.return_id = l.return_id WHERE l.order_item_id IN (SELECT value FROM json_each(?))')
    .pluck()
    .all(ids) as string[];
  const out = new Set(lines.filter((l) => l.refunded === true).map((l) => l.order_item_id));
  if (bills.length === 0) return out;
  const live = new Map(lines.map((l) => [l.order_item_id, l.live_units]));
  for (const back of returnedLinesOfBills(db, bills).values()) for (const b of back) if (b.units >= (live.get(b.order_item_id) ?? Infinity)) out.add(b.order_item_id);
  return out;
}

/** Sent back or remade: 02b §3.8 writes a new row with `return_of`. */
const sentBack = (l: LineView, lines: readonly LineView[]): boolean => l.returned_units > 0 || lines.some((r) => r.return_of === l.order_item_id && r.live_units > 0);

/** Where the row stands now: its own point, or the one the routing picks when that is archived (T-9; as ReturnToKitchen D7). */
function standsAt(at: { station_id: string; point_id: string | null; carry_ms: number }, order_type: OrderType): { point_id: string | null; carry_ms: number } {
  const own = { point_id: at.point_id, carry_ms: at.carry_ms };
  const config = branchConfig();
  if (config === null || at.point_id === null || config.points.some((p) => p.point_id === at.point_id && !p.is_archived)) return own;
  const station = config.stations.find((s) => s.station_id === at.station_id);
  if (station === undefined) return own;
  const point_id = routedPointOf(config, station, order_type);
  return { point_id, carry_ms: carryTo(new Map([[station.station_id, station]]), at.station_id, point_id) };
}

/** The row's own ItemAdded with what is left of it after a partial cancel (its pieces and their stock). */
function whatIsLeft(item: ItemAddedPayload, live_units: number): ItemAddedPayload {
  const copy = ItemAddedPayload.parse(item);
  if (copy.sale_unit !== 'piece' || copy.quantity === null || copy.quantity === live_units) return copy;
  const all = copy.quantity;
  return { ...copy, quantity: live_units, stock_draws: copy.stock_draws.map((d) => ({ ...d, quantity: (d.quantity * live_units) / all })) };
}

/**
 * T-5: is food of this order still given out? No food among the rows taken back → as the table has it now (also food served
 * and then cleared by `OrderFoodCleared`): a cola taken back never makes an eating table wait.
 */
function foodServedLeft(db: Database.Database, order: ScopedOrder, lines: readonly LineView[], taken: ReadonlySet<string>): boolean {
  if (!lines.some((l) => taken.has(l.order_item_id) && l.is_food) && order.order_type === 'dine_in') {
    return (db.prepare('SELECT MAX(served_any) FROM seating_orders WHERE order_id = ?').pluck().get(order.order_id) as number | null) === 1;
  }
  return lines.some((l) => l.is_food && l.served_at !== null && l.refunded !== true && l.live_units > 0 && !taken.has(l.order_item_id) && !sentBack(l, lines));
}

function rowOf(history: OrderHistory, id: string): RowHistory {
  const row = history.rows.get(id);
  // every order_lines row is folded from an ItemAdded on its order's stream
  if (row === undefined) throw new Error(`TakeBack: no ItemAdded for ${id}`);
  return row;
}

function takeBack(ctx: CommandCtx, p: Payload): { events: EventDraft[]; result: { taken_back: string[]; skipped: string[]; request_id: string | null } } {
  const db = ctx.tx.db;
  const now = ctx.clock.branchNow();
  const { order_id } = p;
  const order = servingOrders(db, [order_id]).get(order_id);
  if (order === undefined) throw new DomainError('ORDER_NOT_FOUND', { order_id });
  requireHandsOver(ctx, order);
  const first = p.order_item_ids[0]!;
  if (order.cancelled_at !== null) throw wrongStage(first, 'cancelled');
  if (order.day_closed_at !== null) throw new DomainError('BUSINESS_DAY_NOT_OPEN', { order_id });
  if (order.order_type === 'delivery') {
    const state = db.prepare('SELECT state FROM delivery_keys WHERE bill_key = ?').pluck().get(order.bill_key) as string | undefined;
    if (state !== undefined && state !== 'waiting') throw wrongStage(first, 'on_trip');
  }

  const lines = orderLines(db, [order_id]).get(order_id)!;
  const byId = new Map(lines.map((l) => [l.order_item_id, l]));
  const named = p.order_item_ids.map((id, i) => {
    const line = byId.get(id);
    if (line === undefined) throw new DomainError('ORDER_NOT_FOUND', { order_id });
    if (line.line_kind === 'deal') throw new DomainError('VALIDATION_FAILED', { issues: [{ path: `order_item_ids.${i}`, message: 'deal header line' }] });
    return line;
  });
  // T-2: the options cooked elsewhere go with their dish
  const options = lines.filter((l) => l.line_kind === 'option_child' && p.order_item_ids.includes(l.parent_order_item_id ?? '') && !p.order_item_ids.includes(l.order_item_id));
  const handed = handedRows(db, [...named, ...options].map((l) => l.order_item_id));
  const refunded = refundedRows(db, [...named, ...options]);
  const refusal = (l: LineView): string | null =>
    l.zone_served ? 'zone_served' : l.live_units === 0 ? (l.voided_units > 0 ? 'voided' : 'removed') : refunded.has(l.order_item_id) ? 'refunded' : sentBack(l, lines) ? 'returned' : null;
  const given = (l: LineView): boolean => l.served_at !== null || handed.has(l.order_item_id);
  for (const l of named) {
    const stage = refusal(l);
    if (stage !== null) throw wrongStage(l.order_item_id, stage);
  }
  const back = [...named, ...options.filter((l) => refusal(l) === null)].filter(given);
  const skipped = named.filter((l) => !given(l)).map((l) => l.order_item_id);
  if (back.length === 0) return { events: [], result: { taken_back: [], skipped, request_id: null } };

  const history = orderHistory(db, [order_id]);
  const inEngine = isOrderInEngine(ctx.state, order_id, now);
  const reentry: NonNullable<ItemsTakenBackPayload['reentry']>['lines'] = [];
  const rows = back.map((l): TakenBackLine => {
    const id = l.order_item_id;
    const row = rowOf(history, id);
    const h = handed.get(id);
    const given_at = h?.handed_at ?? l.served_at!;
    const fixed = {
      order_item_id: id,
      was: l.served_at === null ? ('handed' as const) : ('served' as const),
      handover_id: h?.handover_id ?? null,
      given_at,
      given_by: h === undefined ? (l.served_by ?? null) : (history.handed_by.get(h.handover_id) ?? null),
      given_to: h?.receiver_staff_id ?? null,
    };
    if (!isEngineLine(row.item) || row.line === null) return { ...fixed, to: 'done', done_at: null, point_id: null, carry_ms: 0 }; // nothing is cooked for it
    const held = inEngine ? ctx.state.lines[id] : undefined;
    const at = standsAt(held ?? row.line, order.order_type);
    if (held === undefined) {
      // T-9: the kitchen's memory let it go: ready, standing since its Done, else since it was given out
      reentry.push({ line: OrderLinePayload.parse(row.line), item: whatIsLeft(row.item, l.live_units) });
      return { ...fixed, ...at, to: 'done', done_at: row.done_at ?? given_at };
    }
    // a ready-made dish (a cola) is never cooked: it stands ready, not "cooking", when nobody tapped Done
    const done_at = held.stage === 'done' ? held.done_at : (row.done_at ?? (row.item.is_ready_item ? given_at : null));
    return { ...fixed, ...at, to: done_at === null ? 'cooking' : 'done', done_at };
  });
  if (reentry.length > 0 && history.header === null) throw new Error(`TakeBack: no OrderPlaced for ${order_id}`);

  const taken = new Set(back.map((l) => l.order_item_id));
  const payload: ItemsTakenBackPayload = {
    order_id,
    lines: rows,
    food_served_left: foodServedLeft(db, order, lines, taken),
    ok_alert_id: null,
    ok_by_staff_id: null,
    reentry: reentry.length === 0 ? null : { order_header: history.header!, lines: reentry },
  };
  const event: EventDraft = {
    stream_type: 'order',
    stream_id: order_id,
    event_type: 'ItemsTakenBack',
    schema_version: 1,
    payload,
    occurred_at: now,
    actor_id: ctx.actor.staffId,
    device_id: ctx.actor.deviceId,
  };
  return { events: [event, ...closeCards(ctx, back, handed)], result: { taken_back: [...taken], skipped, request_id: null } };
}

/** T-4: the receiver's card "Served?" closes when nothing of that hand-over is on its way any more. */
function closeCards(ctx: CommandCtx, back: readonly LineView[], handed: ReadonlyMap<string, HandedRow>): EventDraft[] {
  const left = new Map<string, number>();
  for (const l of back) {
    const h = handed.get(l.order_item_id);
    if (h !== undefined && h.card !== null) left.set(h.card, (left.get(h.card) ?? h.open_lines) - (h.settled === 1 ? 0 : 1));
  }
  const empty = [...left].filter(([, open]) => open <= 0).map(([alert_id]) => ({ alert_id, reason: 'obsolete' as const }));
  return empty.length === 0 ? [] : alerts.closeMany(ctx, empty);
}

export const takeBackCommand = defineCommand({
  commandType: 'TakeBack',
  payloadSchema: TakeBackPayload,
  sessionKind: 'device',
  permission: 'checked-in-handler',
  handle: (ctx, payload) => takeBack(ctx, payload),
});

export function registerTakeBack(app: FastifyInstance): void {
  commandRegistry(app).register(takeBackCommand);
}
