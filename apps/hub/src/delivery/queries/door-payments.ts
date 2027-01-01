// 12r v0.10 §6.7a `door-payments` (PH-5): Rider cash → Door payments. Every payment made at the door in the last 30 days, newest
// first, 50 a page by cursor, whatever became of it. `settle-rider-cash` or `close-shift-for-others` (allowed). 1 statement.
// ⚠️ QA R-40 (additive): `?order_id` = only what that order costs, by method (`order_prices`), for a payment nobody recorded.
import { tokenDate } from '../../kds/token-date.js';
import { DomainError } from '@pos/domain';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { defineQuery, queryRegistry, type QueryCtx } from '../../queries/registry.js';
import { orderPrices, type OrderPrices } from '../door-prices.js';

export const DOOR_PAYMENTS_PAGE = 50;
export const DOOR_PAYMENTS_DAYS = 30;

const LIST = `
SELECT d.door_payment_id, d.root_order_id, d.trip_id, d.rider_staff_id, d.mode_id, d.shown_minor, d.seen_minor, d.state, d.reason, d.owed_to, d.owed_minor,
       d.source, d.recorded_at, d.returned_at, d.returned_alert_id, d.to_customer_minor, d.to_rider_minor, k.state AS order_state, o.token, o.business_date, o.placed_at, o.customer_name,
       COALESCE((SELECT x.reference FROM delivery_door_returns r JOIN door_return_requests x ON x.alert_id = r.alert_id WHERE r.door_payment_id = d.door_payment_id AND x.reference IS NOT NULL ORDER BY r.at DESC, r.alert_id DESC LIMIT 1), p.reference) AS reference, p.photo_at IS NOT NULL AS has_photo, p.photo_due,
       (SELECT a.alert_id FROM alerts a JOIN door_return_requests q ON q.alert_id = a.alert_id WHERE a.state = 'open' AND a.kind = 'door_payment_return' AND q.door_payment_id = d.door_payment_id LIMIT 1) AS asked_alert_id
  FROM delivery_door_payments d
  JOIN delivery_keys k ON k.bill_key = d.bill_key
  JOIN orders o ON o.order_id = d.root_order_id
  LEFT JOIN door_payment_proofs p ON p.door_payment_id = d.door_payment_id
 WHERE d.recorded_at >= @from AND (d.recorded_at, d.door_payment_id) < (@at, @id)
 ORDER BY d.recorded_at DESC, d.door_payment_id DESC
 LIMIT ${DOOR_PAYMENTS_PAGE + 1}`;

interface Row {
  door_payment_id: string;
  root_order_id: string;
  trip_id: string;
  rider_staff_id: string;
  mode_id: string;
  shown_minor: number;
  seen_minor: number | null;
  state: 'live' | 'unmatched' | 'settled' | 'not_counted' | 'closed';
  reason: string | null;
  owed_to: 'customer' | 'rider' | null;
  owed_minor: number;
  source: 'rider' | 'cashier';
  recorded_at: number;
  returned_at: number | null;
  returned_alert_id: string | null;
  to_customer_minor: number;
  to_rider_minor: number;
  order_state: string;
  token: number | null;
  business_date: string;
  placed_at: number;
  customer_name: string | null;
  reference: string | null;
  has_photo: 0 | 1;
  photo_due: 1 | null;
  asked_alert_id: string | null;
}

export interface DoorPaymentList {
  payments: Array<
    Pick<Row, 'door_payment_id' | 'trip_id' | 'business_date' | 'recorded_at' | 'mode_id' | 'shown_minor' | 'seen_minor' | 'state' | 'reason' | 'owed_to' | 'owed_minor' | 'source' | 'order_state' | 'reference' | 'customer_name'> & {
      order_id: string;
      token_label: string;
      rider: { staff_id: string; name: string };
      has_photo: boolean;
      /** ⚠️ v0.12 second round (PH-2, QA R-58): the rider's phone still has to send it */
      photo_due?: true;
      /** ⚠️ v0.12 second round (QA R-25): its open request, whoever asked */
      asked_alert_id: string | null;
      /** the last approved return; `alert_id` prints its slip again (§6.4a) */
      returned: { at: number; alert_id: string; to_customer_minor: number; to_rider_minor: number } | null;
    }
  >;
  /** ⚠️ QA R-40: with `?order_id` only */
  order_prices?: OrderPrices;
}

function mayRead(ctx: QueryCtx): void {
  const staff = ctx.session?.staff_id ?? null;
  if (staff !== null && (['settle-rider-cash', 'close-shift-for-others'] as const).some((p) => ctx.directory.resolve(staff, p).grant === 'allowed')) return;
  throw new DomainError('PERMISSION_DENIED', { permission: 'settle-rider-cash' });
}

const encode = (r: Row): string => Buffer.from(JSON.stringify([r.recorded_at, r.door_payment_id])).toString('base64url');
function decode(cursor: string): [at: number, id: string] {
  try {
    return z.tuple([z.number().int(), z.string()]).parse(JSON.parse(Buffer.from(cursor, 'base64url').toString()));
  } catch {
    throw new DomainError('VALIDATION_FAILED', { issues: [{ path: 'cursor', message: 'bad cursor' }] });
  }
}

export function doorPayments(ctx: QueryCtx, cursor: string | null): { data: DoorPaymentList; meta: { next_cursor: string | null } } {
  const [at, id] = cursor === null ? [Number.MAX_SAFE_INTEGER, ''] : decode(cursor);
  const rows = ctx.db.prepare(LIST).all({ from: ctx.now - DOOR_PAYMENTS_DAYS * 86_400_000, at, id }) as Row[]; // 1
  const page = rows.slice(0, DOOR_PAYMENTS_PAGE);
  const labelOf = (r: Row) => { // ⚠️ 12 v1.8.1 SD-1, 12r v0.12: one carried over a close keeps its date, also onto the same date, as on the counter
    const date = tokenDate(ctx.state, { business_date: r.business_date, root_placed_at: r.placed_at });
    return `D${r.token ?? 0}${date === null ? '' : ` ${date}`}`;
  };
  return {
    data: {
      payments: page.map((r) => ({
        door_payment_id: r.door_payment_id,
        order_id: r.root_order_id,
        trip_id: r.trip_id,
        token_label: labelOf(r),
        business_date: r.business_date,
        recorded_at: r.recorded_at,
        rider: { staff_id: r.rider_staff_id, name: ctx.directory.get(r.rider_staff_id)?.display_name ?? r.rider_staff_id },
        mode_id: r.mode_id,
        shown_minor: r.shown_minor,
        seen_minor: r.seen_minor,
        state: r.state,
        reason: r.reason,
        owed_to: r.owed_to,
        owed_minor: r.owed_minor,
        source: r.source,
        order_state: r.order_state,
        reference: r.reference,
        customer_name: r.customer_name,
        has_photo: r.has_photo === 1,
        ...(r.photo_due === 1 ? { photo_due: true as const } : {}),
        asked_alert_id: r.asked_alert_id,
        returned: r.returned_at === null || r.returned_alert_id === null ? null : { at: r.returned_at, alert_id: r.returned_alert_id, to_customer_minor: r.to_customer_minor, to_rider_minor: r.to_rider_minor },
      })),
    },
    meta: { next_cursor: rows.length > page.length ? encode(page.at(-1)!) : null },
  };
}

export function registerDoorPaymentsQuery(app: FastifyInstance): void {
  queryRegistry(app).register(
    defineQuery({
      resource: 'door-payments',
      sessionKind: 'device',
      session: 'required',
      querySchema: z.object({ cursor: z.string().min(1).max(200).optional(), order_id: z.string().min(1).max(64).optional() }).strict(),
      handle(ctx, q) {
        mayRead(ctx);
        if (q.order_id !== undefined) return { data: { payments: [], order_prices: orderPrices(ctx.db, [q.order_id]).get(q.order_id) ?? {} }, meta: { next_cursor: null } };
        return doorPayments(ctx, q.cursor ?? null);
      },
    }),
  );
}
