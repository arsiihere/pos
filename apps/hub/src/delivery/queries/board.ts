// ⚠️ 12 v1.4 §6.3 Q1 `delivery-board` (D6-n6, D3-M16), §3.11, §11 task 8; test 34. `take-order` or `dispatch-delivery`
// (allowed, session-bound). The open keys (every state but SETTLED / CANCELLED, ≤ 300 by promise time, `meta.truncated`
// when more), with their token, area, pay plan, paid, cash due, promise, late, readiness per point, rider and trip, and
// the came-back reason; and the riders out now. **No address, phone, float or short** (§3.11). Statements: **4** —
// keys ⨝ tokens (with each key's orders), 03b `allPointsReady`, 05 BL-0 `keyCashDue` (its pricing read is cached
// after the first call), open trips. Names from the directory (memory).
import { DomainError, type Permission } from '@pos/domain';
import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { keyCashDue } from '../../billing/delivery-reads.js';
import { allPointsReady } from '../../kds/exports.js';
import { defineQuery, queryRegistry, type QueryCtx } from '../../queries/registry.js';

export const BOARD_LIMIT = 300;

// 1: the open keys by promise time (index delivery_keys_open), the root's token, every order of the key
const KEYS = `
SELECT k.bill_key, k.root_order_id, k.state, k.area_name, k.pay_plan, k.promised_at, k.rider_staff_id, k.trip_id, k.came_back_reason,
       o.token, o.business_date,
       (SELECT json_group_array(json_object('order_id', d.order_id, 'cancelled', d.cancelled, 'billed', d.billed))
          FROM delivery_orders d WHERE d.bill_key = k.bill_key) AS orders_json
  FROM delivery_keys k JOIN orders o ON o.order_id = k.root_order_id
 WHERE k.state NOT IN ('settled', 'cancelled')
 ORDER BY k.promised_at, k.bill_key
 LIMIT ${BOARD_LIMIT + 1}`;

// 4: the riders out now (OUT keys), with their earliest dispatch
const RIDERS_OUT = `SELECT rider_staff_id, COUNT(*) AS n, MIN(dispatched_at) AS since FROM delivery_keys
 WHERE state = 'out' AND rider_staff_id IS NOT NULL GROUP BY rider_staff_id ORDER BY since, rider_staff_id`;

interface KeyRow {
  bill_key: string;
  root_order_id: string;
  state: 'waiting' | 'out' | 'delivered' | 'came_back';
  area_name: string;
  pay_plan: 'cod' | 'prepaid';
  promised_at: number;
  rider_staff_id: string | null;
  trip_id: string | null;
  came_back_reason: string | null;
  token: number | null;
  business_date: string;
  orders_json: string;
}

export interface BoardDelivery {
  order_id: string;
  bill_key: string;
  token_label: string;
  state: KeyRow['state'];
  area_name: string;
  pay_plan: KeyRow['pay_plan'];
  paid: boolean;
  cash_due_minor: number;
  promised_at: number;
  late: boolean;
  ready: { points_ready: number; points: number };
  rider?: { staff_id: string; name: string };
  trip_id?: string;
  came_back_reason?: string;
}

export interface DeliveryBoard {
  deliveries: BoardDelivery[];
  riders: Array<{ staff_id: string; name: string; out_deliveries: number; out_since: number }>;
}

const MAY_SEE: readonly Permission[] = ['take-order', 'dispatch-delivery'];

function requireBoard(ctx: QueryCtx): void {
  const staff = ctx.session?.staff_id ?? null;
  if (staff !== null && MAY_SEE.some((p) => ctx.directory.resolve(staff, p).grant === 'allowed')) return;
  throw new DomainError('PERMISSION_DENIED', { permission: 'dispatch-delivery' });
}

/** Q1 body. 4 statements (3 with no open key). */
export function deliveryBoard(db: Database.Database, ctx: Pick<QueryCtx, 'state' | 'directory' | 'now'>): { data: DeliveryBoard; meta: { truncated: boolean } } {
  const rows = db.prepare(KEYS).all() as KeyRow[];
  const truncated = rows.length > BOARD_LIMIT;
  const keys = rows.slice(0, BOARD_LIMIT);
  const ordersOf = new Map(keys.map((k) => [k.bill_key, (JSON.parse(k.orders_json) as Array<{ order_id: string; cancelled: number; billed: number }>).filter((o) => o.cancelled === 0)]));
  const deliveries: BoardDelivery[] = [];
  if (keys.length > 0) {
    const readiness = allPointsReady(db, ctx.state as never, [...ordersOf.values()].flat().map((o) => o.order_id));
    const dues = keyCashDue(db, keys.map((k) => k.bill_key));
    const today = ctx.state.business_day?.business_date ?? null;
    for (const k of keys) {
      const live = ordersOf.get(k.bill_key)!;
      const ready = { points_ready: 0, points: 0 };
      for (const o of live) {
        const r = readiness.get(o.order_id);
        if (r === undefined) continue;
        ready.points_ready += r.points_ready;
        ready.points += r.points;
      }
      const label = `D${k.token ?? 0}`;
      deliveries.push({
        order_id: k.root_order_id,
        bill_key: k.bill_key,
        token_label: k.business_date === today ? label : `${label} ${k.business_date}`,
        state: k.state,
        area_name: k.area_name,
        pay_plan: k.pay_plan,
        paid: live.length > 0 && live.every((o) => o.billed === 1),
        cash_due_minor: dues.get(k.bill_key)?.cash_due_minor ?? 0,
        promised_at: k.promised_at,
        late: (k.state === 'waiting' || k.state === 'out') && ctx.now > k.promised_at,
        ready,
        ...(k.rider_staff_id === null ? {} : { rider: { staff_id: k.rider_staff_id, name: ctx.directory.get(k.rider_staff_id)?.display_name ?? k.rider_staff_id } }),
        ...(k.trip_id === null ? {} : { trip_id: k.trip_id }),
        ...(k.came_back_reason === null ? {} : { came_back_reason: k.came_back_reason }),
      });
    }
  }
  const riders = (db.prepare(RIDERS_OUT).all() as Array<{ rider_staff_id: string; n: number; since: number }>).map((r) => ({
    staff_id: r.rider_staff_id,
    name: ctx.directory.get(r.rider_staff_id)?.display_name ?? r.rider_staff_id,
    out_deliveries: r.n,
    out_since: r.since,
  }));
  return { data: { deliveries, riders }, meta: { truncated } };
}

export function registerDeliveryBoardQuery(app: FastifyInstance): void {
  queryRegistry(app).register(
    defineQuery({
      resource: 'delivery-board',
      sessionKind: 'device',
      session: 'required',
      querySchema: z.object({}),
      handle(ctx) {
        requireBoard(ctx);
        return deliveryBoard(ctx.db, ctx);
      },
    }),
  );
}
