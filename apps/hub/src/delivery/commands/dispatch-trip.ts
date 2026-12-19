// ⚠️ 12 v1.4 §3.6 R-1 – R-5, R-7, §6.1 #2 `DispatchTrip` (`dispatch-delivery`; §11 task 8a). A rider leaves with 1..30
// delivery roots: the rider (R-1), every key dispatchable (R-2, the first failing key and its reason), the float from
// the caller's own open drawer shift (R-4), then `TripDispatched` → 02b's served drafts for every live unserved line of
// every order of every key, the charge line included (R-5) → 13 `CustomerAddressUsed` per key with a saved address.
// Statements (handler; 00's envelope excluded): trip id reuse 1, keys (+ orders, open requests, returns) 1, readiness
// 1, blacklist per came-back COD unpaid key 0–n, orderLines 1, shift 0–1; the rider slips (R-6, 03c P-1): the device's
// bill printer 1 + its width 0–1, then — with a printer — texts 1, keyCashDue 0–2 (the unpaid keys), 2 per slip job.
// No printer (none, or archived) → no job, `printed: false`, never a refusal (D3-M13).
import { currencyExponent, currencyText, DomainError, formatMoney, MANAGER_REQUEST_KINDS, ULID_RE, type Doc } from '@pos/domain';
import { isOrderInEngine, type EngineState } from '@pos/engine';
import { draftOf, TripDispatched, TripDispatchedPayload, type EventDraft } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { defineCommand, type CommandCtx } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { addressUsedDrafts, blacklistState } from '../../customers/exports.js';
import { servedDrafts, type ServeEntry } from '../../orders/commands/mark-served.js';
import { orderLines } from '../../orders/exports.js';
import { keyCashDue } from '../../billing/delivery-reads.js';
import { hubBilling } from '../../billing/defaults.js';
import { printDocument } from '../../print/api.js';
import { billPrinterFor } from '../../print/bill-routes.js';
import { clock12 } from '../../print/render/jobs.js';
import { buildRiderSlipDoc, collectLines } from '../../print/render/rider-slip.js';
import { hubTime } from '../../lib/hub-time.js';
import { branchConfig } from '../../sync/branch-config-holder.js';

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

// 1: the trip id already used — its rider and the roots it carried
const TRIP_OF = `SELECT t.rider_staff_id, (SELECT json_group_array(k.root_order_id) FROM delivery_keys k WHERE k.trip_id = t.trip_id) AS roots
  FROM delivery_trips t WHERE t.trip_id = ?`;

// 1: per asked root — its key, the key's orders (cancelled / billed), an open blocking request on the key's orders or
// bills (R-2 cancel_pending; close_without_buyer_id never blocks, H4-m11), a live invoice with units returned
const KEYS = `
WITH wanted AS (SELECT key AS n, value AS order_id FROM json_each(@ids))
SELECT w.order_id, k.bill_key, k.state, k.pay_plan, k.customer_id, k.address_id, k.area_name,
  (SELECT o.phone FROM orders o WHERE o.order_id = k.root_order_id) AS phone,
  (SELECT o.token FROM orders o WHERE o.order_id = k.root_order_id) AS token,
  (SELECT o.business_date FROM orders o WHERE o.order_id = k.root_order_id) AS business_date,
  (SELECT json_group_array(json_object('order_id', d.order_id, 'cancelled', d.cancelled, 'billed', d.billed))
     FROM delivery_orders d WHERE d.bill_key = k.bill_key) AS orders_json,
  EXISTS (SELECT 1 FROM alerts a WHERE a.state = 'open' AND a.kind IN (${IN_KINDS}) AND (
      (a.subject_stream_type = 'order' AND a.subject_stream_id IN (SELECT d.order_id FROM delivery_orders d WHERE d.bill_key = k.bill_key))
   OR (a.subject_stream_type = 'bill' AND a.subject_stream_id IN (SELECT b.bill_id FROM delivery_bills b WHERE b.bill_key = k.bill_key)))) AS request_open,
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
  phone: string | null;
  token: number | null;
  business_date: string | null;
  orders_json: string | null;
  request_open: number;
  returned: number;
}

// 1: the points that are Ready (03b pass_orders.ready_at) for the keys' orders
const READY_POINTS = `SELECT order_id, point_id FROM pass_orders WHERE ready_at IS NOT NULL AND order_id IN (SELECT value FROM json_each(?))`;

/**
 * 03b K-1 `allPointsReady` (0 statements here: the caller reads READY_POINTS once): every point that holds a live
 * engine line of the order has its Ready; a line with no point is ready (R-2).
 */
function pointsReady(state: EngineState, order_ids: ReadonlySet<string>, ready: ReadonlySet<string>): Set<string> {
  const notReady = new Set<string>();
  for (const line of Object.values(state.lines)) {
    if (!order_ids.has(line.order_id) || line.point_id === null) continue;
    if (line.stage === 'served' || line.stage === 'removed' || line.stage === 'voided' || line.stage === 'returned') continue;
    if (!ready.has(`${line.order_id}\u0000${line.point_id}`)) notReady.add(line.order_id);
  }
  return notReady;
}

// 0–1: the caller's own open shift with a drawer (R-4)
const OWN_DRAWER_SHIFT = "SELECT shift_id FROM shifts WHERE staff_id = ? AND state = 'open' AND drawer_device_id IS NOT NULL";

function refuse(order_id: string, reason: NotDispatchable): never {
  throw new DomainError('DELIVERY_NOT_DISPATCHABLE', { order_id, reason });
}

/** R-1: holds `deliver-orders` (allowed) and does not hold `dispatch-delivery`. 0 statements (directory in memory). */
function requireRider(ctx: CommandCtx, rider_staff_id: string): void {
  const rider = ctx.directory.resolve(rider_staff_id, 'deliver-orders');
  const dispatcher = ctx.directory.resolve(rider_staff_id, 'dispatch-delivery');
  const holdsDispatch = dispatcher.grant === 'allowed' || dispatcher.grant === 'requires_approval';
  if (rider.grant !== 'allowed' || holdsDispatch) throw new DomainError('RIDER_INVALID', { rider_staff_id });
}

export const RIDER_SLIP_KIND_LABEL = 'Rider slip';

// 1: the orders' own address / landmark copies (§3.3 append)
const TEXTS = "SELECT subject_id, field, text FROM delivery_texts WHERE field IN ('address_text', 'landmark') AND subject_id IN (SELECT value FROM json_each(?))";

/**
 * R-6 (03c P-1): one rider slip per key on the dispatching device's bill printer, inside the transaction. COLLECT from
 * `keyCashDue`'s dues: cash and each active wallet-class mode S-12 would accept (payment_class ≠ cash, kind ≠ card, a
 * rate, an authority code when the bill is fiscalized); a paid key → PAID. Returns whether slips were written.
 */
function printRiderSlips(
  ctx: CommandCtx,
  keys: KeyRow[],
  paid: ReadonlySet<string>,
  lines: ReturnType<typeof orderLines>,
  ordersOf: Map<string, Array<{ order_id: string }>>,
  charge_item_id: string | null,
): boolean {
  const db = ctx.tx.db;
  const printer_id = billPrinterFor(db, { device_id: ctx.actor.deviceId ?? undefined }); // 1
  const printer = printer_id === null ? undefined : (db.prepare('SELECT paper_width_mm FROM printers WHERE printer_id = ? AND archived_at IS NULL').get(printer_id) as { paper_width_mm: number } | undefined);
  if (printer_id === null || printer === undefined) return false;
  const cols = printer.paper_width_mm <= 58 ? 32 : 48;
  const config = branchConfig()!;
  const billing = hubBilling(config);
  const exponent = currencyExponent(config.currency_code);
  const money = (minor: number) => `${currencyText(config.currency_code)} ${formatMoney(minor, exponent)}`.trim();
  const texts = db.prepare(TEXTS).all(JSON.stringify(keys.map((k) => k.order_id))) as Array<{ subject_id: string; field: string; text: string }>; // 1
  const textOf = (id: string, field: string) => texts.find((t) => t.subject_id === id && t.field === field)?.text ?? null;
  const unpaid = keys.filter((k) => !paid.has(k.order_id)).map((k) => k.bill_key!);
  const dues = keyCashDue(db, unpaid); // 0–2
  const f = billing.settings.fiscal;
  const fiscalized = f.fiscalize_by_order_type.delivery && billing.jurisdiction.adapter_key !== 'none' && (f.switched_at === null || ctx.clock.branchNow() >= Date.parse(f.switched_at));
  const accepted = billing.settings.payment_modes.filter(
    (m) => m.is_active && (m.payment_class === 'cash' || (m.kind !== 'card' && (!fiscalized || m.authority_codes.some((c) => c.adapter_key === billing.jurisdiction.adapter_key)))),
  );
  const { utc_offset_ms } = hubTime(ctx.clock);
  const today = (ctx.state as EngineState).business_day?.business_date ?? null;
  for (const k of keys) {
    const items = new Map<string, number>();
    for (const o of ordersOf.get(k.order_id) ?? []) {
      for (const l of lines.get(o.order_id) ?? []) {
        if (l.live_units <= 0 || l.item_id === charge_item_id || l.line_kind === 'option_child' || l.line_kind === 'deal_part') continue;
        items.set(l.name, (items.get(l.name) ?? 0) + l.live_units);
      }
    }
    const due = dues.get(k.bill_key!);
    const prices = paid.has(k.order_id) || due === undefined ? null : accepted.flatMap((m) => {
      const d = due.dues_by_mode.find((x) => x.mode_id === m.mode_id);
      return d === undefined ? [] : [{ name: m.name, due_minor: d.due_minor }];
    });
    const doc: Doc = buildRiderSlipDoc(
      {
        reprint: false,
        token_label: `D${k.token ?? 0}${k.business_date === today ? '' : ` ${k.business_date}`}`,
        area: k.area_name ?? '',
        time_text: clock12(ctx.clock.branchNow(), utc_offset_ms),
        address: textOf(k.order_id, 'address_text') ?? '',
        landmark: textOf(k.order_id, 'landmark'),
        phone: k.phone,
        items: [...items].map(([name, units]) => ({ units, name })),
        collect: prices === null ? null : prices.length === 0 ? [money(due!.cash_due_minor)] : collectLines(prices, money),
      },
      cols,
    );
    printDocument(ctx.tx, printer_id, doc, { kind_label: RIDER_SLIP_KIND_LABEL, order_id: k.order_id }); // 2
  }
  return true;
}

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

  // R-2 (1 + 1): the keys, then the Ready points of every order of every key
  const keys = db.prepare(KEYS).all({ ids: JSON.stringify(p.order_ids) }) as KeyRow[];
  const ordersOf = new Map(keys.map((k) => [k.order_id, JSON.parse(k.orders_json ?? '[]') as Array<{ order_id: string; cancelled: number; billed: number }>]));
  const allOrders = [...ordersOf.values()].flat().map((o) => o.order_id);
  const readyRows = db.prepare(READY_POINTS).all(JSON.stringify(allOrders)) as Array<{ order_id: string; point_id: string }>;
  const notReady = pointsReady(state, new Set(allOrders), new Set(readyRows.map((r) => `${r.order_id}\u0000${r.point_id}`)));
  const paidKeys = new Set<string>();
  for (const k of keys) {
    if (k.bill_key === null || k.state === null) refuse(k.order_id, 'not_delivery');
    if (k.state === 'out' || k.state === 'delivered' || k.state === 'settled') refuse(k.order_id, 'already_out');
    if (k.state === 'cancelled') refuse(k.order_id, 'cancelled');
    const orders = ordersOf.get(k.order_id)!;
    const live = orders.filter((o) => o.cancelled === 0);
    if (live.length < orders.length) refuse(k.order_id, 'partly_cancelled');
    if (k.request_open === 1) refuse(k.order_id, 'cancel_pending');
    if (live.some((o) => notReady.has(o.order_id))) refuse(k.order_id, 'not_ready');
    const paid = live.length > 0 && live.every((o) => o.billed === 1);
    if (paid) paidKeys.add(k.order_id);
    if (k.pay_plan === 'prepaid' && !paid) refuse(k.order_id, 'not_paid');
    // a came-back COD delivery blacklisted since (0–1 each)
    if (k.state === 'came_back' && k.pay_plan === 'cod' && !paid && k.customer_id !== null && blacklistState(ctx, k.customer_id).blacklisted) refuse(k.order_id, 'cod_blacklisted');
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
  const printed = printRiderSlips(ctx, keys, paidKeys, lines, ordersOf, delivery.charge_item?.item_id ?? null);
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
