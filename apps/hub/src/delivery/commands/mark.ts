// ⚠️ 12 v1.4 §3.7 D-1 – D-4, §6.1 #3 `MarkDeliveryDelivered`, #4 `MarkDeliveryCameBack` (§11 task 8b). The dispatcher
// records the outcome of a delivery that is OUT on its trip (the pilot; the rider app and the audited desk fallback
// are L, task 12). `checked-in-handler`: `dispatch-delivery` (allowed) — the trip's rider on his listed rider device
// comes with the app. D-3: the same state on the same trip → `{ changed: false }`; the other final state on that trip,
// SETTLED or CANCELLED → 409 DELIVERY_STATE_CHANGED { state }; another trip → DELIVERY_STATE_CHANGED; otherwise not
// OUT → 409 DELIVERY_NOT_OUT. Times: hub time.
// ⚠️ Changed by 12r v0.9 §3.6, §6.1: the trip's rider marks both on his rider phone (RC-1) with the time of his tap (RC-2)
// and what he said about the money (RC-7, `rider_said`); he never blacklists (RC-4); the events carry `by` (RC-6); the desk
// corrects a wrong Came back on the same trip (RC-9, `after_came_back`). For the dispatcher nothing else changes.
import { DomainError, maskName, ULID_RE } from '@pos/domain';
import { DeliveryCameBack, DeliveryCameBackPayload, DeliveryDelivered, DeliveryDeliveredPayload, draftOf, type AlertDetails, type AlertDisplay, type EventDraft } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { alerts } from '../../alerts/raise.js';
import { defineCommand, type CommandCtx } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { blacklistDrafts, blacklistState, writeCustomerTexts } from '../../customers/exports.js';
import { requireOnPhone, requireRiderApp, riderAppOn } from '../rider-app.js';
import { REQUEST_OPEN } from './dispatch-trip.js';
import { BLACKLIST_REQUEST, type BlacklistRequestDetails, type BlacklistRequestValues } from '../kinds.js';

// 1: the key of the root — its state on its trip, whether it is paid (every live order billed) and its customer
const KEY = `SELECT k.state, k.trip_id, k.dispatched_at, k.delivered_at, k.came_back_id, k.came_back_at, k.customer_id, k.rider_staff_id, k.bag,
  (SELECT o.token FROM orders o WHERE o.order_id = k.root_order_id) AS token,
  (SELECT CASE WHEN COUNT(*) > 0 AND SUM(d.billed) = COUNT(*) THEN 1 ELSE 0 END FROM delivery_orders d
     WHERE d.bill_key = k.bill_key AND d.cancelled = 0) AS paid
  FROM delivery_keys k WHERE k.root_order_id = ?`;

// ⚠️ 12 v1.5 §6.1 common (review F-2): #4's key read also names another key holding the same came_back_id (still 1)
const KEY_CAME_BACK = KEY.replace(
  'FROM delivery_keys k WHERE k.root_order_id = ?',
  ', (SELECT x.root_order_id FROM delivery_keys x WHERE x.came_back_id = ? AND x.root_order_id <> k.root_order_id LIMIT 1) AS cb_other FROM delivery_keys k WHERE k.root_order_id = ?',
);

interface KeyRow {
  cb_other?: string | null;
  state: string;
  trip_id: string | null;
  dispatched_at: number | null;
  delivered_at: number | null;
  came_back_id: string | null;
  came_back_at: number | null;
  bag: string | null;
  rider_staff_id: string | null;
  customer_id: string | null;
  token: number | null;
  paid: number;
}

// ⚠️ 12r v0.9 RC-9, 1: may a Came back be corrected — the root not cancelled (v0.12 second round, QA R-52: an addition may be), no open request on it (R-2's kinds)
// ('request_open' is told as the refusal's reason, QA R-53)
const CORRECTABLE = `SELECT CASE WHEN EXISTS (SELECT 1 FROM delivery_orders c WHERE c.order_id = k.root_order_id AND c.cancelled = 1) THEN 'no'
    WHEN ${REQUEST_OPEN} THEN 'request_open' ELSE 'yes' END
  FROM delivery_keys k WHERE k.root_order_id = ?`;

type By = 'rider' | 'desk';
interface Marker {
  /** RC-1, after the trip is compared: who marks this key, else 403. The trip's own rider on a rider phone is 'rider'. */
  of(k: KeyRow): By;
}

const onRiderPhone = (ctx: CommandCtx): boolean => ctx.actor.deviceType === 'rider';
const refused = (path: string, message: string) => new DomainError('VALIDATION_FAILED', { issues: [{ path, message }] });

/**
 * The handler's permission check (HANDLER_CHECKED_COMMANDS), 0 statements. ⚠️ Changed by 12r v0.9 RC-1: `dispatch-delivery`
 * allowed, or a rider device and `deliver-orders` allowed (then only for his own trip, `of`).
 */
function requireMarker(ctx: CommandCtx): Marker {
  const staff = ctx.actor.staffId;
  const r = staff === null ? null : ctx.directory.resolve(staff, 'dispatch-delivery');
  const desk = r?.grant === 'allowed';
  const rider = staff !== null && onRiderPhone(ctx) && ctx.directory.resolve(staff, 'deliver-orders').grant === 'allowed';
  const denied = () => new DomainError('PERMISSION_DENIED', { permission: 'dispatch-delivery', grant: r?.grant ?? 'not_granted' });
  if (!desk && !rider) throw denied();
  return {
    of(k) {
      if (rider && k.rider_staff_id === staff) return 'rider';
      if (!desk) throw denied();
      return 'desk';
    },
  };
}

/** RC-6. ⚠️ 12r v0.12 SW-2: with the rider app off the counter's event is 12 v1.7's. */
const byOf = (by: By): { by?: By } => (by === 'desk' && !riderAppOn() ? {} : { by });

/** The outcome's time, never before the dispatch. ⚠️ 12r v0.9 RC-2: a rider's queued tap keeps its own time (≤ now, H-1). */
function markedAt(ctx: CommandCtx, k: KeyRow, by: By): number {
  const now = ctx.clock.branchNow();
  const at = by === 'rider' ? (ctx.queuedAt ?? now) : now;
  return Math.max(at, k.dispatched_at ?? now);
}

function keyOf(ctx: CommandCtx, order_id: string): KeyRow {
  const k = ctx.tx.db.prepare(KEY).get(order_id) as KeyRow | undefined;
  if (k === undefined) throw new DomainError('ORDER_NOT_DELIVERY', { order_id });
  return k;
}

/** D-2: another trip → 409, compared before the rider (12r RC-1: an old trip's tap gets the 409, not a 403). */
function requireTrip(k: KeyRow, trip_id: string): void {
  if (k.trip_id !== trip_id) throw new DomainError('DELIVERY_STATE_CHANGED', { state: k.state });
}

/** D-3 for a key whose outcome on its trip is `target`; `same` = that outcome is already recorded on this trip. */
function outcomeGate(k: KeyRow, same: boolean, other: boolean): 'same' | 'go' {
  if (same) return 'same';
  if (other || k.state === 'settled' || k.state === 'cancelled') throw new DomainError('DELIVERY_STATE_CHANGED', { state: k.state });
  if (k.state !== 'out') throw new DomainError('DELIVERY_NOT_OUT', { state: k.state });
  return 'go';
}

const envelopeOf = (ctx: CommandCtx) => ({ occurred_at: ctx.clock.branchNow(), actor_id: ctx.actor.staffId, device_id: ctx.actor.deviceId });

// #3 ---------------------------------------------------------------------------------------------------------------
export const MarkDeliveredPayload = z
  .object({
    order_id: z.string().min(1).max(64),
    trip_id: z.string().min(1).max(64),
    // ⚠️ 12r v0.9 §6.1: what the rider said about the money (RC-7; a rider device only)
    rider_said: z.enum(['cash', 'already_paid']).optional(),
    // ⚠️ 12r v0.9 RC-9: a wrong Came back corrected on the same trip (the desk only)
    after_came_back: z.literal(true).optional(),
  })
  .strict();

export const MarkDeliveryDelivered = defineCommand({
  commandType: 'MarkDeliveryDelivered',
  payloadSchema: MarkDeliveredPayload,
  sessionKind: 'device',
  permission: 'checked-in-handler',
  queueable: true, // ⚠️ 12r v0.9 RC-2, H-1
  queuedFloor: 'handler',
  handle(ctx, p): { events: EventDraft[]; result: { changed: boolean; state: string } } {
    const marker = requireMarker(ctx);
    if (p.after_came_back === true && onRiderPhone(ctx)) throw refused('after_came_back', 'the counter corrects a Came back');
    const k = keyOf(ctx, p.order_id); // 1
    requireTrip(k, p.trip_id);
    if (onRiderPhone(ctx)) requireOnPhone(ctx.tx.db, p.trip_id); // ⚠️ 12r v0.12 SW-2 (QA R-89)
    const by = marker.of(k);
    if (p.rider_said !== undefined && by !== 'rider') throw refused('rider_said', 'only from the rider, on his phone');
    const correcting = p.after_came_back === true && k.delivered_at === null;
    if (correcting) {
      if (k.bag !== 'waiting') requireRiderApp(); // ⚠️ 12r v0.12 SW-2, SW-4: off, only a bag the rider's phone left waiting is still answered
      // RC-9: only a CAME_BACK key of this trip, whole and with nothing asked about it
      const may = k.state === 'came_back' ? ctx.tx.db.prepare(CORRECTABLE).pluck().get(p.order_id) : 'no'; // 1
      if (may !== 'yes') throw new DomainError('DELIVERY_STATE_CHANGED', { state: k.state, ...(may === 'request_open' ? { reason: may } : {}) });
    } else if (outcomeGate(k, k.delivered_at !== null, k.state === 'came_back') === 'same') return { events: [], result: { changed: false, state: k.state } };
    const payload = DeliveryDeliveredPayload.parse({
      order_id: p.order_id,
      trip_id: p.trip_id,
      // RC-9: the time he was at the door is the came-back time
      delivered_at: correcting ? (k.came_back_at ?? ctx.clock.branchNow()) : markedAt(ctx, k, by),
      ...byOf(by),
      ...(p.rider_said === undefined ? {} : { rider_said: p.rider_said }),
      ...(correcting ? { after_came_back: true } : {}),
    });
    // the fold: paid → SETTLED via 'prepaid' (§3.2), else DELIVERED
    return { events: [draftOf(DeliveryDelivered, { stream_type: 'delivery', stream_id: p.order_id, payload, ...envelopeOf(ctx) })], result: { changed: true, state: k.paid === 1 ? 'settled' : 'delivered' } };
  },
});

// #4 ---------------------------------------------------------------------------------------------------------------
const CAME_BACK_REASONS = ['customer_not_found', 'refused', 'wrong_address', 'customer_cancelled', 'other'] as const;
/** D-4 (owner 13-Q11): the came-back reason → 13's blacklist reason. */
const BLACKLIST_REASON = { customer_not_found: 'not_found', refused: 'refused', wrong_address: 'wrong_address', customer_cancelled: 'refused', other: 'other' } as const;

export const MarkCameBackPayload = z
  .object({
    order_id: z.string().min(1).max(64),
    trip_id: z.string().min(1).max(64),
    came_back_id: z.string().regex(ULID_RE),
    reason: z.enum(CAME_BACK_REASONS),
    note: z.string().trim().min(1).max(200).optional(),
    blacklist: z.boolean().optional(),
    // ⚠️ 12 v1.5 DR-16 (12-Q41): a caller without blacklist-customer asks a holder (01d kind blacklist_request)
    ask_blacklist: z.boolean().optional(),
  })
  .strict()
  .refine((p) => p.reason !== 'other' || p.note !== undefined, { path: ['note'], message: 'a note is needed for other' })
  .refine((p) => !(p.blacklist === true && p.ask_blacklist === true), { path: ['ask_blacklist'], message: 'blacklist or ask_blacklist, not both' });

export const MarkDeliveryCameBack = defineCommand({
  commandType: 'MarkDeliveryCameBack',
  payloadSchema: MarkCameBackPayload,
  sessionKind: 'device',
  permission: 'checked-in-handler',
  hashOmit: ['note'],
  queueable: true, // ⚠️ 12r v0.9 RC-2, H-1
  queuedFloor: 'handler',
  handle(ctx, p): { events: EventDraft[]; result: { changed: boolean; state: string; blacklisted?: boolean; blacklist_request?: { alert_id: string; changed: boolean } } } {
    const marker = requireMarker(ctx);
    // ⚠️ 12r v0.9 RC-4: the counter blacklists, never the rider's phone
    for (const flag of ['blacklist', 'ask_blacklist'] as const) if (p[flag] !== undefined && onRiderPhone(ctx)) throw refused(flag, 'the counter does this');
    const k = ctx.tx.db.prepare(KEY_CAME_BACK).get(p.came_back_id, p.order_id) as KeyRow | undefined; // 1
    if (k === undefined) throw new DomainError('ORDER_NOT_DELIVERY', { order_id: p.order_id });
    if (k.cb_other !== null && k.cb_other !== undefined) throw new DomainError('DELIVERY_ID_ALREADY_EXISTS', { field: 'came_back_id', id: p.came_back_id });
    requireTrip(k, p.trip_id);
    if (onRiderPhone(ctx)) requireOnPhone(ctx.tx.db, p.trip_id); // ⚠️ 12r v0.12 SW-2 (QA R-89)
    const by = marker.of(k);
    // D-3: CAME_BACK on this trip is the same state on the same trip, whatever its came_back_id (review F-2)
    const same = k.state === 'came_back';
    if (outcomeGate(k, same, k.delivered_at !== null) === 'same') return { events: [], result: { changed: false, state: k.state } };
    // D-4: blacklisting needs `blacklist-customer` on the caller's listed device (13 B-5); a cashier without it gets 403
    if (p.blacklist === true) {
      const g = ctx.actor.staffId === null ? null : ctx.directory.resolve(ctx.actor.staffId, 'blacklist-customer');
      if (g === null || g.grant !== 'allowed') throw new DomainError('PERMISSION_DENIED', { permission: 'blacklist-customer', grant: g?.grant ?? 'not_granted' });
    }
    const payload = DeliveryCameBackPayload.parse({
      order_id: p.order_id,
      trip_id: p.trip_id,
      came_back_id: p.came_back_id,
      reason: p.reason,
      has_note: p.note !== undefined,
      came_back_at: markedAt(ctx, k, by),
      ...byOf(by),
    });
    const events: EventDraft[] = [draftOf(DeliveryCameBack, { stream_type: 'delivery', stream_id: p.order_id, payload, ...envelopeOf(ctx) })];
    // the note twice (owner 13-Q8): the delivery's own copy, and 13's entry note
    // an id that already carried a note (an earlier trip of this order, or another order since re-sent) → ALREADY_EXISTS (F-2)
    if (p.note !== undefined && ctx.tx.db.prepare("INSERT OR IGNORE INTO delivery_texts (subject_id, field, text) VALUES (?, 'came_back_note', ?)").run(p.came_back_id, p.note).changes === 0) {
      throw new DomainError('DELIVERY_ID_ALREADY_EXISTS', { field: 'came_back_id', id: p.came_back_id });
    }
    let blacklisted = false;
    if (p.blacklist === true && k.customer_id !== null) {
      const b = blacklistDrafts(ctx, { customer_id: k.customer_id, entry_id: ctx.ids.next(), reason: BLACKLIST_REASON[p.reason], note: p.note ?? null, order_id: p.order_id }); // 2
      events.push(...b.drafts);
      writeCustomerTexts(ctx, b.texts);
      blacklisted = b.changed;
    }
    // ⚠️ 12 v1.5 DR-16: the ask raises blacklist_request (one open per customer and order: else its open alert)
    let blacklist_request: ReturnType<typeof askBlacklist> | undefined;
    // ⚠️ 12 v1.5 DR-16 (step-8 review F-m5): the ask is for a caller **without** blacklist-customer on this device; one
    // who may blacklist here sends `blacklist: true` (0 statements: the directory is in memory)
    if (p.ask_blacklist === true && ctx.actor.staffId !== null && ctx.directory.resolve(ctx.actor.staffId, 'blacklist-customer').grant === 'allowed') {
      throw new DomainError('VALIDATION_FAILED', { issues: [{ path: 'ask_blacklist', message: 'this caller may blacklist: send blacklist: true' }] });
    }
    if (p.ask_blacklist === true && k.customer_id !== null) {
      blacklist_request = askBlacklist(ctx, { customer_id: k.customer_id, order_id: p.order_id, came_back_id: p.came_back_id, reason: BLACKLIST_REASON[p.reason], token: k.token });
      events.push(...blacklist_request.events);
    }
    return {
      events,
      result: {
        changed: true,
        state: 'came_back',
        ...(p.blacklist === true ? { blacklisted } : {}),
        ...(blacklist_request === undefined ? {} : { blacklist_request: { alert_id: blacklist_request.alert_id, changed: blacklist_request.changed } }),
      },
    };
  },
});

/**
 * DR-16: raise 01d `blacklist_request` to holders of `blacklist-customer` (answerers): the masked name, open entries,
 * the mapped reason and the newest 2 open entries; the display's table_code = the D-label. 2 statements (the name, the
 * blacklist state) + the raise's own. The came-back note is not stored on the alert: the apply reads it.
 */
function askBlacklist(
  ctx: CommandCtx,
  a: { customer_id: string; order_id: string; came_back_id: string; reason: BlacklistRequestValues['reason']; token: number | null },
): { events: EventDraft[]; alert_id: string; changed: boolean } {
  const staff_id = ctx.actor.staffId!;
  const name = ctx.tx.db.prepare('SELECT name FROM customers WHERE customer_id = ?').pluck().get(a.customer_id) as string | null | undefined; // 1
  const bl = blacklistState(ctx, a.customer_id); // 1
  const values: BlacklistRequestValues = { customer_id: a.customer_id, requester_id: staff_id, order_id: a.order_id, came_back_id: a.came_back_id, reason: a.reason };
  const details: BlacklistRequestDetails = {
    ...(name === null || name === undefined ? {} : { identifier: maskName(name)! }),
    ...(bl.open_entries > 0 ? { quantity: bl.open_entries } : {}), // AlertDetails quantity ≥ 1: none open → absent
    reason: a.reason,
    entries: bl.entries.slice(0, 2).map((e) => ({ reason: e.reason, at: e.at })),
  };
  const display: AlertDisplay = { kind_label_key: 'alert.blacklist_request.lock', table_code: a.token === null ? null : `D${a.token}`, point_code: null, requester_name: ctx.directory.get(staff_id)?.display_name ?? null, device_name: null };
  const raised = alerts.raise(ctx, {
    kind: BLACKLIST_REQUEST.kind,
    subject: { stream_type: 'customer', stream_id: a.customer_id },
    target: { kind: 'answerers' },
    values,
    details: details as AlertDetails,
    display,
    dedupe_key: `blacklist_request:${a.customer_id}:${a.order_id}`,
    requester_staff_id: staff_id,
    request: {},
  });
  return { events: raised.events, alert_id: raised.alert_id, changed: !raised.deduped };
}

export function registerMarkCommands(app: FastifyInstance): void {
  commandRegistry(app).register(MarkDeliveryDelivered);
  commandRegistry(app).register(MarkDeliveryCameBack);
}
