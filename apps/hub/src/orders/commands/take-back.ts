// 24 v0.3 TakeBack: dishes given out by mistake go back to the Pass as ready, or to their station when nobody marked them
// done. Only where the food is changes: no amount, no stock, no slip (T-1a, T-6). Not queueable (T-12). The right is
// checked here (HANDLER_CHECKED_COMMANDS, T-8).
// Order of checks: payload → order (404) → who may hand over this order, and has one of the roles set (403, T-8) → cancelled
// → day closed for it → a delivery that is not `waiting` → a paid bill when that is switched off → each named row → the OK
// (T-10): given at once by who holds `approve-void` (on a device that is not listed with their own PIN), else one request. A row nobody has given out (any more) is skipped, so two people tapping at once
// make one take-back.
// Statements: 1 order, 1 lines, + 1 `currentTableOf` (only floors), + 1 a delivery's state, 1 refunds of the rows (+ 1 the
// invoices when there are any), 1 hand-overs, 1 the order's events, + 1 the table's mark (no food among the rows).
import { DomainError } from '@pos/domain';
import { isEngineLine, isOrderInEngine } from '@pos/engine';
import { ItemAddedPayload, OrderLinePayload, type EventDraft, type ItemsTakenBackPayload } from '@pos/events';
import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { returnedLinesOfBills } from '../../billing/commands/return-items.js';
import type { CommandCtx } from '../../commands/registry.js';
import { defineCommand } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { orderRuleNow } from '../../sync/order-rules.js';
import { currentTableOf } from '../../tables/reads.js';
import { carryTo, routedPointOf } from '../build-submit.js';
import type { LineView, OrderType } from '../contracts.js';
import { orderLines } from '../exports.js';
import { orderHistory, type OrderHistory, type RowHistory } from '../order-history.js';
import { orderCovered, servingOrders, type HandoverFacts, type ScopedOrder } from './mark-served.js';
import { askTakeBack } from '../take-back-request.js';

export const TakeBackPayload = z
  .object({
    order_id: z.string().min(1),
    order_item_ids: z
      .array(z.string().min(1))
      .min(1)
      .max(100)
      .refine((ids) => new Set(ids).size === ids.length, { message: 'duplicate order_item_id' }),
    /** the caller's own PIN, where their OK needs it (T-10); never stored */
    pin: z.string().min(1).max(12).optional(),
  })
  .strict();
type Payload = z.infer<typeof TakeBackPayload>;
type TakenBackLine = ItemsTakenBackPayload['lines'][number];

const wrongStage = (order_item_id: string, stage: string): DomainError => new DomainError('ITEM_WRONG_STAGE', { order_item_id, stage });

/** What the checks of the person read: a command's ctx, or a query's (queries/given-out.ts). */
export interface TakeBackAsk {
  db: Database.Database;
  directory: CommandCtx['directory'];
  staffId: string | null;
}
const askOf = (ctx: CommandCtx): TakeBackAsk => ({ db: ctx.tx.db, directory: ctx.directory, staffId: ctx.actor.staffId });

/** T-8 "can hand over": may run the Pass, or may mark this order served (02b §3.14 scope). */
export function requireHandsOver(ctx: TakeBackAsk, order: ScopedOrder): void {
  const { staffId } = ctx;
  const served = staffId === null ? null : ctx.directory.resolve(staffId, 'mark-served');
  if (staffId !== null) {
    if (ctx.directory.resolve(staffId, 'run-pass').grant === 'allowed') return;
    if (served?.grant === 'allowed') {
      const tables = order.order_type === 'dine_in' && served.scope === 'my_floors' ? currentTableOf(ctx.db, [order.order_id]) : null;
      if (orderCovered(order, { staffId, resolution: served }, tables, (id) => ctx.directory.floorsOf(id))) return;
      throw new DomainError('PERMISSION_DENIED', { reason: 'outside_scope', order_ids: [order.order_id] });
    }
  }
  throw new DomainError('PERMISSION_DENIED', { permission: 'mark-served', grant: served?.grant ?? 'not_granted' });
}

/** T-8 `handover.back_who`: one of the roles set, too. A role that is gone falls out; none left = everybody. */
export function hasRole(ctx: TakeBackAsk): boolean {
  const set = orderRuleNow('handover.back_who');
  if (set === 'all') return true;
  const roles = ctx.directory.rolesThere(set);
  const mine = ctx.directory.get(ctx.staffId!)?.role_ids ?? [];
  return roles.length === 0 || mine.some((id) => roles.includes(id));
}

/** T-10: is an OK needed, and who gives it: the caller (`own`; `pin` = with their own PIN), or somebody who is asked. */
export function okOf(ctx: TakeBackAsk): 'not_needed' | 'own' | 'pin' | 'ask' {
  if (orderRuleNow('handover.back_ok') === 'no') return 'not_needed';
  const held = ctx.directory.resolve(ctx.staffId!, 'approve-void');
  // a device that is not on the list hides the right (05a L-1): there it counts with the person's own PIN
  return held.grant === 'allowed' ? 'own' : held.masked === 'listed_only' ? 'pin' : 'ask';
}

interface HandedRow {
  order_item_id: string;
  handover_id: string;
  handed_at: number;
  receiver_staff_id: string;
}

/** 1 statement: the hand-overs the rows are in. */
export function handedRows(db: Database.Database, ids: readonly string[]): Map<string, HandedRow> {
  const rows = db
    .prepare(
      `SELECT l.order_item_id, l.handover_id, h.handed_at, h.receiver_staff_id
         FROM handover_lines l JOIN handovers h ON h.handover_id = l.handover_id
        WHERE l.order_item_id IN (SELECT value FROM json_each(?))`,
    )
    .all(JSON.stringify(ids)) as HandedRow[];
  return new Map(rows.map((r) => [r.order_item_id, r]));
}

/** T-7: the rows whose money was given back whole (05's rule: every live invoice with it returned it). */
export function refundedRows(db: Database.Database, lines: readonly LineView[]): Set<string> {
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
export const sentBack = (l: LineView, lines: readonly LineView[]): boolean => l.returned_units > 0 || lines.some((r) => r.return_of === l.order_item_id && r.live_units > 0);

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

/** What is read of the order: `servingOrders` (mark-served.ts). */
export type TakeableOrder = ScopedOrder & HandoverFacts;
/** The part of a command's ctx the work below needs: the answer to a request has it too. */
export type TakeBackCtx = Pick<CommandCtx, 'state'> & { clock: Pick<CommandCtx['clock'], 'branchNow'>; tx: Pick<CommandCtx['tx'], 'db'> };

/** T-7, for the whole order: why nothing of it can be taken back now, or null. */
export function orderRefusal(db: Database.Database, order: TakeableOrder): 'cancelled' | 'day_closed' | 'on_trip' | 'billed' | null {
  if (order.cancelled_at !== null) return 'cancelled';
  if (order.day_closed_at !== null) return 'day_closed';
  if (order.order_type === 'delivery') {
    const state = db.prepare('SELECT state FROM delivery_keys WHERE bill_key = ?').pluck().get(order.bill_key) as string | undefined;
    if (state !== undefined && state !== 'waiting') return 'on_trip';
  }
  // T-1a: a split bill with one part paid is still open
  return order.billed_at !== null && orderRuleNow('handover.back_paid') === 'no' ? 'billed' : null;
}

export function requireTakeable(db: Database.Database, order: TakeableOrder, order_item_id: string): void {
  const why = orderRefusal(db, order);
  if (why === 'cancelled' || why === 'on_trip') throw wrongStage(order_item_id, why);
  if (why === 'day_closed') throw new DomainError('BUSINESS_DAY_NOT_OPEN', { order_id: order.order_id });
  if (why === 'billed') throw new DomainError('ORDER_BILLED', { order_id: order.order_id });
}

export interface TakeBackRows {
  order: TakeableOrder;
  /** every row of the order */
  lines: LineView[];
  back: LineView[];
  /** named and not given out (any more) */
  skipped: string[];
  handed: Map<string, HandedRow>;
}
export const givenAt = (l: LineView, handed: ReadonlyMap<string, { handed_at: number }>): number | null => handed.get(l.order_item_id)?.handed_at ?? l.served_at;

/** Row by row, what can go back. `asked` = a request's rows with the time each was given out: what changed since is skipped. */
export function rowsToTakeBack(db: Database.Database, order: TakeableOrder, ids: readonly string[], asked: ReadonlyMap<string, number> | null = null): TakeBackRows {
  const { order_id } = order;
  const lines = orderLines(db, [order_id]).get(order_id)!;
  const byId = new Map(lines.map((l) => [l.order_item_id, l]));
  const named = ids.map((id, i) => {
    const line = byId.get(id);
    if (line === undefined) throw new DomainError('ORDER_NOT_FOUND', { order_id });
    if (line.line_kind === 'deal') throw new DomainError('VALIDATION_FAILED', { issues: [{ path: `order_item_ids.${i}`, message: 'deal header line' }] });
    return line;
  });
  // T-2: the options cooked elsewhere go with their dish (a request has them among its rows)
  const options = asked !== null ? [] : lines.filter((l) => l.line_kind === 'option_child' && ids.includes(l.parent_order_item_id ?? '') && !ids.includes(l.order_item_id));
  const handed = handedRows(db, [...named, ...options].map((l) => l.order_item_id));
  const refunded = refundedRows(db, [...named, ...options]);
  const refusal = (l: LineView): string | null =>
    l.zone_served ? 'zone_served' : l.live_units === 0 ? (l.voided_units > 0 ? 'voided' : 'removed') : refunded.has(l.order_item_id) ? 'refunded' : sentBack(l, lines) ? 'returned' : null;
  const given = (l: LineView): boolean => {
    const at = givenAt(l, handed);
    return at !== null && (asked === null || (refusal(l) === null && asked.get(l.order_item_id) === at));
  };
  if (asked === null) {
    for (const l of named) {
      const stage = refusal(l);
      if (stage !== null) throw wrongStage(l.order_item_id, stage);
    }
  }
  const back = [...named, ...options.filter((l) => refusal(l) === null)].filter(given);
  return { order, lines, back, skipped: named.filter((l) => !given(l)).map((l) => l.order_item_id), handed };
}

/** who takes it back, on which device, and whose OK it has */
export interface TakenBy {
  actor_id: string | null;
  device_id: string;
  ok_alert_id: string | null;
  ok_by_staff_id: string | null;
}

/** The one event. The receiver's card "Served?" is closed after it (take-back-follow-up.ts). */
export function takenBackDraft(ctx: TakeBackCtx, t: TakeBackRows, by: TakenBy): EventDraft {
  const db = ctx.tx.db;
  const now = ctx.clock.branchNow();
  const { order, lines, back, handed } = t;
  const { order_id } = order;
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

  const payload: ItemsTakenBackPayload = {
    order_id,
    lines: rows,
    food_served_left: foodServedLeft(db, order, lines, new Set(back.map((l) => l.order_item_id))),
    ok_alert_id: by.ok_alert_id,
    ok_by_staff_id: by.ok_by_staff_id,
    reentry: reentry.length === 0 ? null : { order_header: history.header!, lines: reentry },
  };
  return { stream_type: 'order', stream_id: order_id, event_type: 'ItemsTakenBack', schema_version: 1, payload, occurred_at: now, actor_id: by.actor_id, device_id: by.device_id };
}

function takeBack(ctx: CommandCtx, p: Payload): { events: EventDraft[]; result: { taken_back: string[]; skipped: string[]; request_id: string | null } } {
  const db = ctx.tx.db;
  const { order_id } = p;
  const order = servingOrders(db, [order_id]).get(order_id);
  if (order === undefined) throw new DomainError('ORDER_NOT_FOUND', { order_id });
  const ask = askOf(ctx);
  requireHandsOver(ask, order);
  if (!hasRole(ask)) throw new DomainError('PERMISSION_DENIED', { reason: 'not_in_roles' });
  requireTakeable(db, order, p.order_item_ids[0]!);
  const rows = rowsToTakeBack(db, order, p.order_item_ids);
  const { skipped } = rows;
  if (rows.back.length === 0) return { events: [], result: { taken_back: [], skipped, request_id: null } };
  const okBy = okOf(ask);
  if (okBy === 'ask' || (okBy === 'pin' && p.pin === undefined)) {
    const asked = askTakeBack(ctx, rows);
    return { events: asked.events, result: { taken_back: [], skipped, request_id: asked.alert_id } };
  }
  const by = { actor_id: ctx.actor.staffId, device_id: ctx.actor.deviceId, ok_alert_id: null, ok_by_staff_id: okBy === 'not_needed' ? null : ctx.actor.staffId };
  return { events: [takenBackDraft(ctx, rows, by)], result: { taken_back: rows.back.map((l) => l.order_item_id), skipped, request_id: null } };
}

export const takeBackCommand = defineCommand({
  commandType: 'TakeBack',
  payloadSchema: TakeBackPayload,
  sessionKind: 'device',
  permission: 'checked-in-handler',
  pinCheck: (p, pre) => (p.pin === undefined || pre.actor.staffId === null ? null : { staff_id: pre.actor.staffId, pin: p.pin, field: 'pin' }),
  handle: (ctx, payload) => takeBack(ctx, payload),
});

export function registerTakeBack(app: FastifyInstance): void {
  commandRegistry(app).register(takeBackCommand);
}
