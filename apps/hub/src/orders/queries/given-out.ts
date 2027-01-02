import { DomainError, type GivenOutBody, type GivenOutRow, type TakeBackBody, type TakeBackRow } from '@pos/domain';
import type { ItemsTakenBackPayload } from '@pos/events';
import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { identifierOf } from '../../kds/details.js';
import { rootPlacedAtSql } from '../../kds/token-date.js';
import { defineQuery, queryRegistry, type QueryCtx } from '../../queries/registry.js';
import { orderRuleNow } from '../../sync/order-rules.js';
import { servingOrders } from '../commands/mark-served.js';
import { givenAt, handedRows, hasRole, okOf, orderRefusal, refundedRows, requireHandsOver, rowsToTakeBack, sentBack, takenBackDraft } from '../commands/take-back.js';
import type { LineView } from '../contracts.js';
import { orderLines } from '../exports.js';

// 24 v0.3 §2 GET /queries/given-out, staff session, read only:
// - without an order (`run-pass`): the Pass's sheet "Given out": what was given out in the last hour (`older=true`: all of
//   it) of every order that is not cancelled, whose day is not closed, and that has not left with a rider; a paid one only
//   while `handover.back_paid` says so. Newest first. The same row checks as the command.
// - `order_id` (who may hand this order over): the sheet "Take back" of one order: where each row goes back to, and whether
//   the person may, needs a PIN or asks. The command checks all of it again.

const RECENT_MS = 3_600_000;
/** the sheet is for a mistake just made; a day's hand-overs are far fewer than the orders behind it */
const ROWS_MAX = 300;

const ORDERS = (where: string) => `
SELECT o.order_id, o.order_type, o.business_date, o.bill_key, ${rootPlacedAtSql('o')} AS root_placed_at, o.token, o.car_number, o.car_type, o.billed_at
  FROM orders o
 WHERE o.cancelled_at IS NULL AND o.day_closed_at IS NULL AND ${where}`;
/** `orders_not_day_closed` keeps it to the days still open */
const OPEN_ORDERS = ORDERS(`(@back_paid OR o.billed_at IS NULL)
   AND (o.order_type <> 'delivery' OR COALESCE((SELECT k.state FROM delivery_keys k WHERE k.bill_key = o.bill_key), 'waiting') = 'waiting')
   AND EXISTS (SELECT 1 FROM order_lines l LEFT JOIN handover_lines hl ON hl.order_item_id = l.order_item_id
                WHERE l.order_id = o.order_id AND (l.served_at IS NOT NULL OR hl.handover_id IS NOT NULL))`);
const ONE_ORDER = ORDERS('o.order_id = @order_id');

interface OrderRow {
  order_id: string;
  order_type: 'dine_in' | 'takeaway' | 'parking' | 'delivery';
  business_date: string;
  bill_key: string | null;
  root_placed_at: number;
  token: number | null;
  car_number: string | null;
  car_type: 'sedan' | 'mini' | 'large' | null;
  billed_at: number | null;
}

type Handed = ReturnType<typeof handedRows>;

/** T-2: the rows of one order's lines, the pieces of one cart line given out in the same step together. */
function rowsOf(ctx: QueryCtx, orders: readonly OrderRow[], lines: readonly LineView[], handed: Handed): GivenOutRow[] {
  const byId = new Map(orders.map((o) => [o.order_id, o]));
  const identifier = identifierOf(ctx.db, ctx.state, new Set(orders.filter((o) => o.order_type === 'dine_in').map((o) => o.order_id)));
  const rows = new Map<string, GivenOutRow>();
  for (const l of lines) {
    const o = byId.get(l.order_id)!;
    const h = handed.get(l.order_item_id);
    const given_at = givenAt(l, handed)!;
    const together = h?.handover_id ?? `${l.order_id}:${given_at}`;
    const key = `${together}:${l.part_of ?? l.order_item_id}`;
    const row = rows.get(key);
    if (row !== undefined) {
      row.order_item_ids.push(l.order_item_id);
      row.units += l.live_units;
      continue;
    }
    rows.set(key, {
      order_id: l.order_id,
      order_item_ids: [l.order_item_id],
      item_name: l.name,
      units: l.live_units,
      sale_unit: l.sale_unit,
      quantity: l.quantity,
      identifier: identifier(o),
      paid: o.billed_at !== null,
      given_at,
      given_to: h === undefined ? null : (ctx.directory.get(h.receiver_staff_id)?.display_name ?? null),
      together,
    });
  }
  return [...rows.values()].sort((a, b) => b.given_at - a.given_at || (a.together < b.together ? -1 : a.together > b.together ? 1 : 0));
}

/** A dish that is given out and not gone from the order another way (T-7); an option goes with its dish. */
function takeable(db: Database.Database, lines: ReadonlyMap<string, LineView[]>, handed: Handed): LineView[] {
  const out = [...lines.values()].flatMap((all) =>
    all.filter((l) => l.line_kind !== 'deal' && l.line_kind !== 'option_child' && l.live_units > 0 && !l.zone_served && givenAt(l, handed) !== null && !sentBack(l, all)),
  );
  const refunded = refundedRows(db, out);
  return out.filter((l) => !refunded.has(l.order_item_id));
}

function givenOut(ctx: QueryCtx, all: boolean): GivenOutBody {
  const staffId = ctx.session?.staff_id ?? null;
  const right = staffId === null ? null : ctx.directory.resolve(staffId, 'run-pass');
  if (right === null || right.grant !== 'allowed') throw new DomainError('PERMISSION_DENIED', { permission: 'run-pass', grant: right?.grant ?? 'not_granted' });
  const orders = ctx.db.prepare(OPEN_ORDERS).all({ back_paid: orderRuleNow('handover.back_paid') === 'no' ? 0 : 1 }) as OrderRow[];
  const lines = orderLines(ctx.db, orders.map((o) => o.order_id));
  const handed = handedRows(ctx.db, [...lines.values()].flatMap((ls) => ls.map((l) => l.order_item_id)));
  const rows = rowsOf(ctx, orders, takeable(ctx.db, lines, handed), handed);
  const recent = rows.filter((r) => r.given_at >= ctx.now - RECENT_MS);
  return { rows: (all ? rows : recent).slice(0, ROWS_MAX), older: !all && recent.length < rows.length };
}

function takeBackOf(ctx: QueryCtx, order_id: string): TakeBackBody {
  const order = servingOrders(ctx.db, [order_id]).get(order_id);
  if (order === undefined) throw new DomainError('ORDER_NOT_FOUND', { order_id });
  const ask = { db: ctx.db, directory: ctx.directory, staffId: ctx.session?.staff_id ?? null };
  requireHandsOver(ask, order);
  const ok = okOf(ask);
  const body = { order_id, ok: ok === 'pin' || ok === 'ask' ? ok : ('none' as const) };
  const refusal = orderRefusal(ctx.db, order) ?? (hasRole(ask) ? null : 'role');
  if (refusal !== null) return { ...body, rows: [], refusal };
  const head = ctx.db.prepare(ONE_ORDER).all({ order_id }) as OrderRow[];
  const lines = orderLines(ctx.db, [order_id]);
  const handed = handedRows(ctx.db, lines.get(order_id)!.map((l) => l.order_item_id));
  const rows = rowsOf(ctx, head, takeable(ctx.db, lines, handed), handed);
  if (rows.length === 0) return { ...body, rows: [], refusal: null };
  const taken = rowsToTakeBack(ctx.db, order, rows.flatMap((r) => r.order_item_ids));
  // what the command would write now says where each row goes and since when it stands
  const draft = takenBackDraft({ state: ctx.state, clock: { branchNow: () => ctx.now }, tx: { db: ctx.db } }, taken, { actor_id: null, device_id: '', ok_alert_id: null, ok_by_staff_id: null });
  const to = new Map((draft.payload as ItemsTakenBackPayload).lines.map((l) => [l.order_item_id, l]));
  return {
    ...body,
    refusal: null,
    rows: rows.map((r): TakeBackRow => {
      const back = r.order_item_ids.map((id) => to.get(id)!);
      if (back.some((l) => l.to === 'cooking')) return { ...r, to: 'cooking', since: null };
      const since = back.flatMap((l) => (l.done_at === null ? [] : [l.done_at]));
      return since.length === 0 ? { ...r, to: 'open', since: null } : { ...r, to: 'done', since: Math.min(...since) };
    }),
  };
}

export function registerGivenOutQuery(app: FastifyInstance): void {
  queryRegistry(app).register(
    defineQuery({
      resource: 'given-out',
      sessionKind: 'device',
      session: 'required',
      querySchema: z.object({ order_id: z.string().min(1).optional(), older: z.literal('true').optional() }).strict(),
      handle: (ctx, q) => ({ data: q.order_id === undefined ? givenOut(ctx, q.older === 'true') : takeBackOf(ctx, q.order_id) }),
    }),
  );
}
