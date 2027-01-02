// ⚠️ 12 v1.4 §3.6 R-1 – R-5, R-7, §6.1 #2 `DispatchTrip` (`dispatch-delivery`; §11 task 8a). A rider leaves with 1..30
// delivery roots: the rider (R-1), every key dispatchable (R-2, the first failing key and its reason), the float from
// the caller's own open drawer shift (R-4), then `TripDispatched` → 02b's served drafts for every live unserved line of
// every order of every key, the charge line included (R-5) → 13 `CustomerAddressUsed` per key with a saved address.
// Statements (handler; 00's envelope excluded): trip id reuse 1, keys (+ orders, open requests, returns) 1, readiness
// 1, blacklist per came-back COD unpaid key 0–n, orderLines 1, shift 0–1; the rider slips (R-6, 03c P-1): the device's
// bill printer 1 + its width 0–1, then — with a printer — texts 1, keyCashDue 0–2 (the unpaid keys), 2 per slip job.
// No printer (none, or archived) → no job, `printed: false`, never a refusal (D3-M13).
import { DomainError, MANAGER_REQUEST_KINDS, ULID_RE } from '@pos/domain';
import { isOrderInEngine, type EngineState } from '@pos/engine';
import { draftOf, TripDispatched, TripDispatchedPayload, type EventDraft } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { defineCommand, type CommandCtx } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { addressUsedDrafts, blacklistedAmong } from '../../customers/exports.js';
import { servedDrafts, type ServeEntry } from '../../orders/commands/mark-served.js';
import { orderMoved } from '../../orders/change/moved.js';
import { orderLines } from '../../orders/exports.js';
import { allPointsReady } from '../../kds/exports.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { isMarkedIn } from './attendance.js';
import { printRiderSlips, type SlipKey } from '../slips.js';
import { riderAppOn } from '../rider-app.js';

export const DispatchTripPayload = z
  .object({
    trip_id: z.string().regex(ULID_RE),
    rider_staff_id: z.string().min(1).max(64),
    order_ids: z.array(z.string().min(1).max(64)).min(1).max(30),
    float_minor: z.number().int().min(0).optional(),
  })
  .strict()
  .refine((p) => new Set(p.order_ids).size === p.order_ids.length, { path: ['order_ids'], message: 'an order id repeated' });
type Payload = z.infer<typeof DispatchTripPayload>;

/** R-2 reasons, in the order they are checked per key. */
export type NotDispatchable =
  | 'not_delivery'
  | 'already_out'
  | 'cancelled'
  | 'partly_cancelled'
  | 'cancel_pending'
  | 'not_ready'
  | 'not_paid'
  | 'cod_blacklisted'
  | 'partly_returned';

const BLOCKING_KINDS = MANAGER_REQUEST_KINDS.filter((k) => k !== 'close_without_buyer_id');
const IN_KINDS = BLOCKING_KINDS.map((k) => `'${k}'`).join(', ');

/** ⚠️ 12r v0.9 RC-9: an open blocking request (R-2) on an order or a bill of the key `k`; shared with #3 `after_came_back`. */
export const REQUEST_OPEN = `EXISTS (SELECT 1 FROM alerts a WHERE a.state = 'open' AND a.kind IN (${IN_KINDS}) AND (
      (a.subject_stream_type = 'order' AND a.subject_stream_id IN (SELECT d.order_id FROM delivery_orders d WHERE d.bill_key = k.bill_key))
   OR (a.subject_stream_type = 'bill' AND a.subject_stream_id IN (SELECT b.bill_id FROM delivery_bills b WHERE b.bill_key = k.bill_key))))`;

// 1: the trip id already used — its rider and the roots it carried
const TRIP_OF = `SELECT t.rider_staff_id, (SELECT json_group_array(k.root_order_id) FROM delivery_keys k WHERE k.trip_id = t.trip_id) AS roots
  FROM delivery_trips t WHERE t.trip_id = ?`;

// 1: per asked root — its key, the key's orders (cancelled / billed), an open blocking request on the key's orders or
// bills (R-2 cancel_pending; close_without_buyer_id never blocks, H4-m11), a live invoice with units returned
const KEYS = `
WITH wanted AS (SELECT key AS n, value AS order_id FROM json_each(@ids))
SELECT w.order_id, k.bill_key, k.state, k.pay_plan, k.customer_id, k.address_id, k.area_name, k.promised_at, k.pays_with_minor,
  (SELECT o.phone FROM orders o WHERE o.order_id = k.root_order_id) AS phone,
  (SELECT o.customer_name FROM orders o WHERE o.order_id = k.root_order_id) AS customer_name,
  (SELECT o.token FROM orders o WHERE o.order_id = k.root_order_id) AS token,
  (SELECT o.business_date FROM orders o WHERE o.order_id = k.root_order_id) AS business_date,
  (SELECT o.placed_at FROM orders o WHERE o.order_id = k.root_order_id) AS placed_at,
  (SELECT json_group_array(json_object('order_id', d.order_id, 'cancelled', d.cancelled, 'billed', d.billed))
     FROM delivery_orders d WHERE d.bill_key = k.bill_key AND d.moved_to_order_id IS NULL) AS orders_json, -- 21 §4: a round that moved away is no cancelled one
  ${REQUEST_OPEN} AS request_open,
  EXISTS (SELECT 1 FROM delivery_invoices i WHERE i.bill_key = k.bill_key AND i.dead = 0 AND i.units_returned > 0) AS returned
FROM wanted w LEFT JOIN delivery_keys k ON k.root_order_id = w.order_id
ORDER BY w.n`;

interface KeyRow {
  order_id: string;
  bill_key: string | null;
  state: string | null;
  pay_plan: 'cod' | 'prepaid' | null;
  customer_id: string | null;
  address_id: string | null;
  area_name: string | null;
  promised_at: number | null;
  pays_with_minor: number | null;
  phone: string | null;
  customer_name: string | null;
  token: number | null;
  business_date: string | null;
  placed_at: number | null;
  orders_json: string | null;
  request_open: number;
  returned: number;
}

// 0–1: the caller's own open shift with a drawer (R-4)
const OWN_DRAWER_SHIFT = "SELECT shift_id FROM shifts WHERE staff_id = ? AND state = 'open' AND drawer_device_id IS NOT NULL";

function refuse(order_id: string, reason: NotDispatchable): never {
  throw new DomainError('DELIVERY_NOT_DISPATCHABLE', { order_id, reason });
}

/** R-1: holds `deliver-orders` (allowed) and does not hold `dispatch-delivery`. 0 statements (directory in memory). */
export function requireRider(ctx: Pick<CommandCtx, 'directory'>, rider_staff_id: string): void {
  if (!mayRide(ctx.directory, rider_staff_id)) throw new DomainError('RIDER_INVALID', { rider_staff_id });
}

/** The rule itself, memory only; 05a §6.8 `may_ride` reads it for the rider phone's people picker. */
export function mayRide(directory: Pick<CommandCtx['directory'], 'resolve'>, staff_id: string): boolean {
  const dispatcher = directory.resolve(staff_id, 'dispatch-delivery').grant;
  return directory.resolve(staff_id, 'deliver-orders').grant === 'allowed' && dispatcher !== 'allowed' && dispatcher !== 'requires_approval';
}

// ⚠️ 12 v1.5: the slips moved to delivery/slips.ts (shared with #13); the label is re-exported here
export { RIDER_SLIP_KIND_LABEL } from '../slips.js';

function dispatchTrip(ctx: CommandCtx, p: Payload): { events: EventDraft[]; result: { trip_id: string; printed: boolean; changed?: false } } {
  const db = ctx.tx.db;
  const state = ctx.state as EngineState;
  const config = branchConfig();
  if (config === null || state.business_day === null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');
  const delivery = config.delivery;
  if (delivery === undefined) throw new DomainError('DELIVERY_DISABLED', {});
  // R-4: the float within the branch's maximum (400 at its path)
  const float_minor = p.float_minor ?? 0;
  if (float_minor > delivery.float_max_minor) throw new DomainError('VALIDATION_FAILED', { issues: [{ path: 'float_minor', message: `at most ${delivery.float_max_minor}` }] });

  // §6.1 common: a trip id used again — same rider and roots → changed false; another subject → TRIP_ALREADY_EXISTS (1)
  const used = db.prepare(TRIP_OF).get(p.trip_id) as { rider_staff_id: string; roots: string } | undefined;
  if (used !== undefined) {
    const roots = (JSON.parse(used.roots) as string[]).sort();
    const same = used.rider_staff_id === p.rider_staff_id && JSON.stringify(roots) === JSON.stringify([...p.order_ids].sort());
    if (same) return { events: [], result: { trip_id: p.trip_id, printed: false, changed: false } };
    throw new DomainError('TRIP_ALREADY_EXISTS', { trip_id: p.trip_id });
  }
  requireRider(ctx, p.rider_staff_id);
  // ⚠️ 12 v1.5 R-1 (owner 12-Q45): the rider is marked in for the open business day (DR-15), 1 statement
  if (!isMarkedIn(db, p.rider_staff_id, state.business_day.business_date)) throw new DomainError('RIDER_NOT_IN', { rider_staff_id: p.rider_staff_id });

  // R-2 (1 + 1): the keys, then the Ready points of every order of every key
  const keys = db.prepare(KEYS).all({ ids: JSON.stringify(p.order_ids) }) as KeyRow[];
  const ordersOf = new Map(keys.map((k) => [k.order_id, JSON.parse(k.orders_json ?? '[]') as Array<{ order_id: string; cancelled: number; billed: number }>]));
  const allOrders = [...ordersOf.values()].flat().map((o) => o.order_id);
  // 03b K-1 `allPointsReady` (1)
  const readiness = allPointsReady(db, state, allOrders);
  // ⚠️ 12 v1.6 (QA, owner D-24, R3-26): an order the kitchen dropped (03a §3.3, out of the engine by the predicate) is
  // never `not_ready` — its points are no longer the kitchen's (after its physical removal they were already 0)
  const notReady = new Set([...readiness].filter(([id, r]) => r.points_ready < r.points && isOrderInEngine(state, id, ctx.clock.branchNow())).map(([id]) => id));
  const paidKeys = new Set<string>();
  // R-8 (step-8 review F-4): the blacklist of every came-back COD key in one read (0–1)
  const blacklisted = blacklistedAmong(ctx, keys.filter((k) => k.state === 'came_back' && k.pay_plan === 'cod' && k.customer_id !== null).map((k) => k.customer_id!));
  for (const k of keys) {
    if (k.bill_key === null || k.state === null) refuse(k.order_id, 'not_delivery');
    if (k.state === 'out' || k.state === 'delivered' || k.state === 'settled') refuse(k.order_id, 'already_out');
    const moved = k.state === 'cancelled' ? orderMoved(db, k.order_id) : null;
    if (moved !== null) throw moved; // 21 §4: no delivery any more, and not a cancelled one
    if (k.state === 'cancelled') refuse(k.order_id, 'cancelled');
    const orders = ordersOf.get(k.order_id)!;
    const live = orders.filter((o) => o.cancelled === 0);
    // ⚠️ 12 v1.11 R-2, second round (12r QA R-52): the cancelled ROOT (its dish and the charge are gone); a cancelled addition stops nothing
    // ⚠️ 12r v0.12 SW-5 (12-Q72): with the rider app off 12 v1.7's R-2: any cancelled order beside a live one
    if (riderAppOn() ? orders.some((o) => o.order_id === k.order_id && o.cancelled === 1) : live.length < orders.length) refuse(k.order_id, 'partly_cancelled');
    if (k.request_open === 1) refuse(k.order_id, 'cancel_pending');
    if (live.some((o) => notReady.has(o.order_id))) refuse(k.order_id, 'not_ready');
    const paid = live.length > 0 && live.every((o) => o.billed === 1);
    if (paid) paidKeys.add(k.order_id);
    if (k.pay_plan === 'prepaid' && !paid) refuse(k.order_id, 'not_paid');
    // a came-back COD delivery blacklisted since
    if (k.state === 'came_back' && k.pay_plan === 'cod' && !paid && k.customer_id !== null && blacklisted.has(k.customer_id)) refuse(k.order_id, 'cod_blacklisted');
    if (paid && k.returned === 1) refuse(k.order_id, 'partly_returned');
  }

  // R-4 (0–1): the float comes out of the caller's own open drawer shift
  let shift_id: string | undefined;
  if (float_minor > 0) {
    const caller = ctx.actor.staffId;
    const row = caller === null ? undefined : (db.prepare(OWN_DRAWER_SHIFT).get(caller) as { shift_id: string } | undefined);
    if (row === undefined) throw new DomainError('FLOAT_NEEDS_DRAWER_SHIFT', {});
    shift_id = row.shift_id;
  }

  const now = ctx.clock.branchNow();
  const envelope = { occurred_at: now, actor_id: ctx.actor.staffId, device_id: ctx.actor.deviceId };
  const dispatched = TripDispatchedPayload.parse({ trip_id: p.trip_id, rider_staff_id: p.rider_staff_id, order_ids: p.order_ids, float_minor, ...(shift_id === undefined ? {} : { shift_id }) });
  const events: EventDraft[] = [draftOf(TripDispatched, { stream_type: 'delivery', stream_id: p.trip_id, payload: dispatched, ...envelope })];

  // R-5 (1): served at dispatch — every live, unserved line of every order of every key (the charge line included)
  const lines = orderLines(db, allOrders);
  const serves: ServeEntry[] = [];
  for (const order_id of allOrders) {
    const ids = (lines.get(order_id) ?? [])
      .filter((l) => l.served_at === null && l.live_units > 0 && l.line_kind !== 'deal' && !(l.sale_unit !== 'piece' && l.line_total_minor === null))
      .map((l) => l.order_item_id);
    if (ids.length > 0) serves.push({ order_id, ids, inEngine: isOrderInEngine(state, order_id, now) });
  }
  events.push(...servedDrafts(state, lines, serves, envelope, 'tap'));

  // A-4: a saved address moves to the top of the customer's list
  for (const k of keys) {
    if (k.customer_id !== null && k.address_id !== null) events.push(...addressUsedDrafts(ctx, k.customer_id, k.address_id, k.order_id));
  }
  // R-6: the rider slips, inside the transaction (no printer → printed false, never a refusal)
  // ⚠️ 12 v1.5 DR-9: the rider's first name and each bag's place in the trip (dispatch order)
  const rider_first_name = (ctx.directory.get(p.rider_staff_id)?.display_name ?? p.rider_staff_id).split(' ')[0]!;
  const slipKeys: SlipKey[] = keys.map((k, i) => ({
    order_id: k.order_id,
    bill_key: k.bill_key!,
    area_name: k.area_name ?? '',
    phone: k.phone,
    token: k.token,
    business_date: k.business_date,
    placed_at: k.placed_at,
    customer_name: k.customer_name,
    promised_at: k.promised_at!,
    pays_with_minor: k.pays_with_minor,
    paid: paidKeys.has(k.order_id),
    trip: { rider_first_name, position: i + 1, of: keys.length },
  }));
  const printed = printRiderSlips(ctx, slipKeys, lines, ordersOf, { reprint: false, not_sent: false });
  return { events, result: { trip_id: p.trip_id, printed } };
}

export const DispatchTrip = defineCommand({
  commandType: 'DispatchTrip',
  payloadSchema: DispatchTripPayload,
  sessionKind: 'device',
  permission: 'dispatch-delivery',
  handle: (ctx, p) => dispatchTrip(ctx, p),
});

export function registerDispatchTrip(app: FastifyInstance): void {
  commandRegistry(app).register(DispatchTrip);
}
