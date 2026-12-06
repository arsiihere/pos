import { notPrinted, notPrintedOn } from '../../print/not-printed.js';
import { DomainError } from '@pos/domain';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { defineQuery, queryRegistry, type QueryCtx } from '../../queries/registry.js';
import { orderCovered } from '../commands/mark-served.js';
import type { OrderView } from '../contracts.js';
import { orderLines } from '../exports.js';
import { pendingComps, toSeatingOrder, type PendingCompLog, type SeatingOrder } from './seating-orders.js';

// ⚠️ 02b v1.0.11 §6.18a GET /queries/order-view (owner ruling 2026-11-12, Q-8; scope Q-27, §12.3 Q6): `{ order_id }` →
// one order in the §6.15 SeatingOrder shape (the shared builder `toSeatingOrder`), for the takeaway / parking token view.
// Staff session; countsAsActivity false. Statements: 2 (the order row, its lines through orderLines) + 1 (the open comp
// requests of `pending_comp`, ⚠️ Q-11, as §6.15) = 3.
// Order: order (unknown → 404 ORDER_NOT_FOUND) → scope (C8, last):
// - takeaway / parking: as MarkServed (§3.14), from placed_by — the caller's `mark-served` right through the shared
//   pure rule `orderCovered` (branch → any; own_tables / my_floors → placed by the caller); 0 statements. orderCovered
//   checks the scope only, so a right that is not `allowed` covers nothing (MarkServed itself would refuse it).
//   Outside → 403 PERMISSION_DENIED { reason: 'outside_scope', order_ids }, as checkOrderScope.
// - dine-in: any staff session, as seating-orders (Q-27).
// ⚠️ Changed by 01d v1.3 (L-4b; review B1), 02b v1.0.15 §6.18a / test 52: the body also carries `order_type` and
// `seating_id`, the order's seating **now** (seating_orders, rewritten by TablesMerged / SeatingSplit; null for
// takeaway / parking), read in the same ORDER statement (LEFT JOIN), so still 3 statements. Added here only, never in
// the shared `toSeatingOrder`, so seating-orders rows keep their keys (dl plan R-1). `table_key` is not exposed.

const ORDER = `SELECT o.order_id, o.order_type, o.table_key, o.business_date, o.token, o.car_number, o.car_type, o.order_note,
       o.placed_by, o.placed_at, o.follow_up, o.cancelled_at, o.billed_at, o.held, o.day_closed_at, o.sent_after_reconnect,
       o.phone IS NOT NULL AS has_phone, o.ready_at_ms, so.seating_id
  FROM orders o
  LEFT JOIN seating_orders so ON so.order_id = o.order_id
 WHERE o.order_id = ?`;

type OrderRow = Omit<OrderView, 'follow_up' | 'cancelled' | 'billed' | 'held' | 'sent_after_reconnect' | 'has_phone' | 'lines'> & {
  held: number;
  follow_up: number;
  sent_after_reconnect: number;
  has_phone: number;
  seating_id: string | null;
};

/** 02b v1.0.15 §6.18a: the §6.15 element plus `order_type` and the current `seating_id` (01d v1.3 L-4b). */
/** ⚠️ 03c v1.0.23 PQ11-1 (05 v1.0.68 QA11-2, additive): + the order's kitchen tickets (not cancelled) and those not acked */
export type OrderViewBody = SeatingOrder & { order_type: OrderView['order_type']; seating_id: string | null; kitchen_jobs: number; kitchen_waiting: number };

export function orderViewBody(ctx: QueryCtx, order_id: string, log: PendingCompLog): OrderViewBody {
  const r = ctx.db.prepare(ORDER).get(order_id) as OrderRow | undefined;
  if (r === undefined) throw new DomainError('ORDER_NOT_FOUND', { order_id });
  if (r.order_type !== 'dine_in') {
    const staffId = ctx.session?.staff_id ?? null;
    const right = staffId === null ? null : ctx.directory.resolve(staffId, 'mark-served');
    const scoped = { order_id, order_type: r.order_type, placed_by: r.placed_by, holder_staff_id: null };
    const who = { staffId, resolution: right !== null && right.grant === 'allowed' ? right : null };
    if (!orderCovered(scoped, who, null, (id) => ctx.directory.floorsOf(id))) {
      throw new DomainError('PERMISSION_DENIED', { reason: 'outside_scope', order_ids: [order_id] });
    }
  }
  const { seating_id, ...row } = r;
  const order: OrderView = {
    ...row,
    follow_up: r.follow_up === 1,
    cancelled: r.cancelled_at !== null,
    billed: r.billed_at !== null,
    held: r.held === 1 && r.billed_at === null, // ⚠️ 02b v1.0.38 S6b
    sent_after_reconnect: r.sent_after_reconnect === 1,
    has_phone: r.has_phone === 1,
    lines: orderLines(ctx.db, [order_id]).get(order_id)!,
  };
  // ⚠️ 05 v1.0.61 QA8-9 (R8-9): a token's lines say which printer they wait on, as a seating's (03c PQ8-3)
  const printedOn = notPrintedOn(notPrinted(ctx.db, [order.order_id]));
  // ⚠️ 03c v1.0.23 PQ11-1 (05 v1.0.68 QA11-2, additive): the order's kitchen tickets still waiting for the printer's ack
  // (0 of ≥ 1 = every ticket on paper: "Printed"); with `not_printed_on` (THE rule) the counter's Send toast ends in a final state
  const k = ctx.db.prepare(KITCHEN_JOBS).get(order.order_id) as { jobs: number; waiting: number | null };
  return { ...toSeatingOrder(ctx.state, ctx.directory, order, ctx.now, pendingComps(ctx.db, log), printedOn), order_type: r.order_type, seating_id, kitchen_jobs: k.jobs, kitchen_waiting: k.waiting ?? 0 };
}

const KITCHEN_JOBS = `SELECT COUNT(*) AS jobs, SUM(acked_at IS NULL) AS waiting FROM print_jobs WHERE order_id = ? AND kind = 'kitchen' AND cancelled_at IS NULL`;

export function registerOrderViewQuery(app: FastifyInstance): void {
  queryRegistry(app).register(
    defineQuery({
      resource: 'order-view',
      sessionKind: 'device',
      session: 'required',
      countsAsActivity: false,
      querySchema: z.object({ order_id: z.string().min(1) }),
      handle: (ctx, q) => ({ data: orderViewBody(ctx, q.order_id, app.log) }),
    }),
  );
}
