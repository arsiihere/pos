// 12r v0.10 §3.7a "Two ways out", §6.4: #17 `CloseDoorPayment` — cash back from the cashier's own drawer after a manager
// approves (12-Q56, 12-Q61) — and #19 `ResolveDoorPayment` — a manager's note, no cash.
// #17 `settle-rider-cash`: the caller's own open drawer shift (cash), never the rider whose money it is. It writes the asked
// number to `door_return_requests` (hub state, never on the alert) and raises 01d `door_payment_return`; nothing else changes
// before the approval (delivery/kinds.ts), which computes the same `planReturn` again. Nothing owed → `{ changed: false }`;
// asked already for the same payment → that open request. Statements: the shift 1, the plan 1, the used numbers 0–1, the
// number 1, the raise's own.
// #19 `close-shift-for-others`: closes an open payment with a note (`door_payment_proofs.note`). Statements 2.
import { labelDate } from '../../kds/token-date.js';
import { DomainError, ULID_RE } from '@pos/domain';
import { DoorPaymentResolved, DoorPaymentResolvedPayload, draftOf, type AlertDisplay, type BranchConfig, type EventDraft } from '@pos/events';
import type { EngineState } from '@pos/engine';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { alerts } from '../../alerts/raise.js';
import { MONEY_SHIFT_COLUMNS, moneyShiftOf, type MoneyShiftColumns } from '../../billing/commands/money-shift.js';
import { deskPaymentFacts, normalizedReference } from '../../billing/commands/payment-desk.js';
import { hubBilling } from '../../billing/defaults.js';
import { referenceKey } from '../../billing/number-counts.js';
import { defineCommand } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { requireRiderApp } from '../rider-app.js';
import { planReturn } from '../door-return.js';
import { requireFreeNumber, returnCashMode, type DoorReturnDetails, type DoorReturnValues } from '../kinds.js';

const Id = z.string().min(1).max(64);
const Ulid = z.string().regex(ULID_RE);

export const CloseDoorPaymentPayload = z
  .object({
    target: z.union([
      z.object({ door_payment_id: Ulid }).strict(),
      z.object({ door_payment_id: Ulid, order_id: Id, trip_id: Id }).strict(), // row 10: nobody recorded it
      z.object({ receivable_id: Id }).strict(), // DP-12b: repaid on a lifted charge
      z.object({ extra_settlement_id: Id, order_id: Id }).strict(), // DP-16
    ]),
    mode_id: Id.optional(),
    reference: z.string().trim().min(1).max(40).optional(),
    seen_minor: z.number().int().min(1).optional(),
  })
  .strict()
  .superRefine((p, c) => {
    if ('order_id' in p.target && 'door_payment_id' in p.target && p.mode_id === undefined) c.addIssue({ code: 'custom', path: ['mode_id'], message: 'required: nobody recorded this payment' });
  });

type CloseResult =
  | { changed: false }
  | {
      pending: { alert_id: string };
      /** asked before and still open: nothing new was written */
      already_asked?: true;
      to?: 'customer' | 'rider' | null;
      cash_minor?: number;
      /** the rider it goes to, or would go to: not always the one who recorded the payment (row 8) */
      rider_name?: string;
      /** the manager will say whose the cash was: what each answer pays */
      ask_whose?: boolean;
      customer_minor?: number;
      rider_minor?: number;
      /** DP-10: an older payment has the same card code (short codes repeat): a warning */
      card_code_used_before?: true;
    };

function modeOf(config: BranchConfig, mode_id: string) {
  const mode = hubBilling(config).settings.payment_modes.find((m) => m.mode_id === mode_id); // active or not (DP-7, R17)
  if (mode === undefined || mode.payment_class === 'cash') throw new DomainError('PAYMENT_MODE_INVALID', { mode_id });
  return mode;
}

export const CloseDoorPayment = defineCommand({
  commandType: 'CloseDoorPayment',
  payloadSchema: CloseDoorPaymentPayload,
  sessionKind: 'device',
  permission: 'settle-rider-cash',
  hashOmit: ['reference'],
  handle(ctx, p): { events: EventDraft[]; result: CloseResult } {
    const staff_id = ctx.actor.staffId!;
    const db = ctx.tx.db;
    const day = (ctx.state as EngineState).business_day;
    const config = branchConfig();
    if (day === null || day.closed_at !== null || config === null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');
    if ('door_payment_id' in p.target && 'order_id' in p.target) requireRiderApp(); // ⚠️ 12r v0.12 SW-2: nobody recorded it
    returnCashMode(config);
    const cols = db.prepare(`SELECT ${MONEY_SHIFT_COLUMNS}`).get({ device_id: ctx.actor.deviceId, staff_id }) as MoneyShiftColumns; // 1
    const shift_id = moneyShiftOf(ctx, cols, true);

    const plan = planReturn(db, p.target, { mode_id: p.mode_id, seen_minor: p.seen_minor }); // 1
    if (plan === null) return { events: [], result: { changed: false } };
    if (plan.riders.includes(staff_id)) throw new DomainError('PERMISSION_DENIED', { reason: 'own_request' });

    // what she found in the account: only for a payment that does not count anywhere yet
    const door = plan.door;
    let number: string | null = null;
    let older = false;
    if (door !== null && !door.known) {
      const mode = modeOf(config, door.mode_id);
      const reference = normalizedReference(mode, p.reference);
      if (reference === undefined) throw new DomainError('PAYMENT_REFERENCE_REQUIRED', { mode_id: mode.mode_id });
      deskPaymentFacts(mode, { direction: 'in', reference, door: true }); // its pattern
      older = requireFreeNumber(db, day, mode, reference, door.door_payment_id); // 1
      number = reference;
    }

    const values: DoorReturnValues = {
      ...p.target,
      order_id: plan.order_id,
      ...(door === null ? {} : { trip_id: door.trip_id }),
      shift_id,
      requester_id: staff_id,
      rider_staff_id: plan.rider_staff_id,
      ask_whose: plan.ask_whose,
      to: plan.to,
      cash_minor: plan.cash_minor,
      customer_minor: plan.customer_minor,
      rider_minor: plan.rider_minor,
      order_cash_minor: plan.order_cash_minor,
    };
    const date = labelDate(plan, day.business_date); // ⚠️ 12 v1.8.1 SD-1
    const label = `D${plan.token ?? 0}${date === null ? '' : ` ${date}`}`;
    const who = plan.rider_staff_id === null ? undefined : ctx.directory.get(plan.rider_staff_id)?.display_name;
    // the order only (QA R-25): the rider may not be who gets the cash; the card says who does
    const details: DoorReturnDetails = { identifier: label, ...(plan.ask_whose ? {} : { amount: plan.cash_minor }) };
    const display: AlertDisplay = { kind_label_key: 'alert.door_payment_return.lock', table_code: label, point_code: null, requester_name: ctx.directory.get(staff_id)?.display_name ?? null, device_name: null };
    const raised = alerts.raise(ctx, {
      kind: 'door_payment_return',
      subject: { stream_type: 'order', stream_id: plan.order_id },
      target: { kind: 'answerers' },
      values,
      details,
      display,
      // "too much" on a counted payment is its own question, beside a second payment of that trip (QA R-29)
      dedupe_key: door !== null ? (door.known ? `door:${door.door_payment_id}` : `door:${plan.order_id}:${door.trip_id}`) : 'receivable_id' in p.target ? `charge:${p.target.receivable_id}` : `extra:${'extra_settlement_id' in p.target ? p.target.extra_settlement_id : ''}:${plan.order_id}`,
      requester_staff_id: staff_id,
      // nobody approves cash to himself
      request: plan.rider_staff_id === null ? {} : { beneficiary_staff_id: plan.rider_staff_id },
    });
    if (raised.deduped) return { events: [], result: { pending: { alert_id: raised.alert_id }, already_asked: true } };
    db.prepare('INSERT INTO door_return_requests (alert_id, door_payment_id, order_id, mode_id, reference, reference_key, seen_minor, asked_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
      raised.alert_id,
      door?.door_payment_id ?? null,
      plan.order_id,
      door === null || door.known ? null : door.mode_id,
      number,
      number === null ? null : referenceKey(number),
      door === null || door.known ? null : door.seen_minor,
      ctx.clock.branchNow(),
    ); // 1
    return {
      events: raised.events,
      result: {
        pending: { alert_id: raised.alert_id },
        to: plan.to,
        cash_minor: plan.cash_minor,
        ...(who === undefined ? {} : { rider_name: who }),
        ...(plan.ask_whose ? { ask_whose: true, customer_minor: plan.customer_minor, rider_minor: plan.rider_minor } : {}),
        ...(older ? { card_code_used_before: true as const } : {}),
      },
    };
  },
});

export const ResolveDoorPaymentPayload = z.object({ door_payment_id: Id, note: z.string().trim().min(1).max(200) }).strict();

// 1: the payment, its rider and the rider whose settle booked the order
const OPEN_ROW = `SELECT d.root_order_id, d.state, d.owed_minor, d.rider_staff_id,
  (SELECT rs.rider_staff_id FROM delivery_settled_orders so JOIN rider_settlements rs ON rs.settlement_id = so.settlement_id
    WHERE so.root_order_id = d.root_order_id ORDER BY so.rowid DESC LIMIT 1) AS settle_rider
  FROM delivery_door_payments d WHERE d.door_payment_id = ?`;

export const ResolveDoorPayment = defineCommand({
  commandType: 'ResolveDoorPayment',
  payloadSchema: ResolveDoorPaymentPayload,
  sessionKind: 'device',
  permission: 'close-shift-for-others',
  hashOmit: ['note'],
  handle(ctx, p): { events: EventDraft[]; result: { changed: boolean } } {
    const db = ctx.tx.db;
    const day = (ctx.state as EngineState).business_day;
    if (day === null || day.closed_at !== null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');
    const r = db.prepare(OPEN_ROW).get(p.door_payment_id) as { root_order_id: string; state: string; owed_minor: number; rider_staff_id: string; settle_rider: string | null } | undefined; // 1
    if (r === undefined) throw new DomainError('DOOR_PAYMENT_NOT_FOUND', { door_payment_id: p.door_payment_id });
    if (r.rider_staff_id === ctx.actor.staffId || r.settle_rider === ctx.actor.staffId) throw new DomainError('PERMISSION_DENIED', { reason: 'own_request' });
    if (r.state === 'closed' || (r.state === 'settled' && r.owed_minor === 0)) return { events: [], result: { changed: false } };
    // still on the road or not settled: the cashier ticks it or not at the settle
    if (r.state === 'live') throw new DomainError('DELIVERY_STATE_CHANGED', { state: r.state, reason: 'not_settled' });
    db.prepare('INSERT INTO door_payment_proofs (door_payment_id, note) VALUES (?, ?) ON CONFLICT (door_payment_id) DO UPDATE SET note = excluded.note').run(p.door_payment_id, p.note); // 1
    const payload = DoorPaymentResolvedPayload.parse({ door_payment_id: p.door_payment_id, order_id: r.root_order_id, has_note: true, business_date: day.business_date });
    return {
      events: [draftOf(DoorPaymentResolved, { stream_type: 'delivery', stream_id: r.root_order_id, payload, occurred_at: ctx.clock.branchNow(), actor_id: ctx.actor.staffId, device_id: ctx.actor.deviceId })],
      result: { changed: true },
    };
  },
});

export function registerCloseDoorPayment(app: FastifyInstance): void {
  commandRegistry(app).register(CloseDoorPayment);
  commandRegistry(app).register(ResolveDoorPayment);
}
