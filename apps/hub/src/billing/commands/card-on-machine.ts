// ⚠️ 05 v1.0.47 QA-10 (F13 MAJOR; lead + owner 2026-11-29 DESK QA round 1): "card on the machine" lives on the hub, so
// the marker survives a reload and another desk sees it (the desk asks "Was the card charged?" first, QA-23).
// - `StartCardPayment { bill_ref, split_no?, card_machine_id }` (take-payment; `split_no` default 1): ensure bill (1) →
//   CLOSED / absorbed → 409 BILL_NOT_OPEN → the split open (SPLITS_OF_BILL, 1; none for a bill opened here) else 409
//   BILL_NOT_OPEN { state: 'closed' } → the machine an active card machine of the branch (422 CONFIG_REFERENCE_INVALID
//   { field: 'card_machine_id' }) → orders of the bill (1) → scope (C8) → `CardPaymentStarted` (bill stream). A later
//   start replaces the marker (the latest wins). ≤ 3 statements.
// - `CancelCardPayment { bill_ref }` (take-payment; "the card was not charged"): openBillOf (1; a `{ bill_id }` naming
//   no bill → 404) → no marker → `{ changed: false }` → orders (1) → scope → `CardPaymentCleared` (⚠️ 05 v1.0.49
//   QC-3: + `CardMachineReleased` when the caller's device is not the holding one). ≤ 2 statements.
// - AddPayment on the marker's split clears it (the read: a later PaymentAdded on that split, ensure-bill.ts
//   CARD_ON_MACHINE_JSON); a CLOSED bill shows none. The bill view gives `card_on_machine` (queries/bill.ts).
import { DomainError } from '@pos/domain';
import {
  CardMachineReleased,
  CardMachineReleasedPayload,
  CardPaymentCleared,
  CardPaymentClearedPayload,
  CardPaymentStarted,
  CardPaymentStartedPayload,
  draftOf,
  type EventDraft,
} from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { defineCommand, type CommandCtx } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { billAccess, ONE_OPEN_SPLIT, ORDERS_OF_BILL, ordersOfBillParams, SPLITS_OF_BILL, type SplitRow } from '../queries/bill.js';
import { billingAt, BillRef, ensureBill, openBillOf, requireCardFree, type BillHead } from './ensure-bill.js';
import { cardMachinesOf } from './payment-desk.js';

export const StartCardPaymentPayload = z
  .object({ bill_ref: BillRef, split_no: z.number().int().min(1).optional(), card_machine_id: z.string().min(1) })
  .strict();
type StartPayload = z.infer<typeof StartCardPaymentPayload>;

export const CancelCardPaymentPayload = z.object({ bill_ref: BillRef }).strict();
type CancelPayload = z.infer<typeof CancelCardPaymentPayload>;

const envelopeOf = (ctx: CommandCtx) => ({ occurred_at: ctx.clock.branchNow(), actor_id: ctx.actor.staffId, device_id: ctx.actor.deviceId });

function requireStaff(ctx: CommandCtx): string {
  const staff_id = ctx.actor.staffId;
  if (staff_id === null) throw new DomainError('PERMISSION_DENIED', { permission: 'take-payment', grant: 'not_granted' });
  return staff_id;
}

/** C8, last: the caller's take-payment scope covers the bill (orders of the bill, 1 statement). */
function requireScope(ctx: CommandCtx, head: BillHead, created: boolean, staff_id: string): void {
  const config = branchConfig();
  if (config === null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');
  const orders = ctx.tx.db.prepare(ORDERS_OF_BILL).all({ ...ordersOfBillParams(head), bill_id: created ? null : head.bill_id }) as Array<{ placed_by: string }>; // 1
  billAccess(ctx.directory, config, staff_id, { seating: head.seating, scope: head.scope, placed_by: orders.map((o) => o.placed_by) }, ['take-payment']);
}

function startCardPayment(ctx: CommandCtx, p: StartPayload): { events: EventDraft[]; result: unknown } {
  const staff_id = requireStaff(ctx);
  const { head, events, created, card } = ensureBill(ctx, p.bill_ref); // 1
  if (head.state === 'closed' || head.absorbed || head.bill_id === null) {
    throw new DomainError('BILL_NOT_OPEN', { bill_id: head.bill_id, state: head.absorbed ? 'absorbed' : head.state });
  }
  // ⚠️ 05 v1.0.48 R2-Q1 (QB-1): one bill, one card machine — another device's marker refuses a second start (the
  // holding device restarting it still replaces its own marker)
  requireCardFree(ctx, card);
  const bill_id = head.bill_id;
  const split_no = p.split_no ?? 1;
  const rows = created ? [] : (ctx.tx.db.prepare(SPLITS_OF_BILL).all(bill_id) as SplitRow[]); // 1
  const split = (rows.length === 0 ? [ONE_OPEN_SPLIT] : rows).find((s) => s.split_no === split_no);
  if (split === undefined || split.state !== 'open') throw new DomainError('BILL_NOT_OPEN', { bill_id, state: 'closed' });
  const config = branchConfig();
  if (config === null || head.business_date === null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');
  const { billing } = billingAt(config, head.business_date);
  if (!cardMachinesOf(billing.settings).some((m) => m.is_active && m.machine_id === p.card_machine_id)) {
    throw new DomainError('CONFIG_REFERENCE_INVALID', { field: 'card_machine_id' });
  }
  requireScope(ctx, head, created, staff_id); // 1
  const payload = CardPaymentStartedPayload.parse({ bill_id, split_no, card_machine_id: p.card_machine_id, by_staff_id: staff_id, device_id: ctx.actor.deviceId });
  events.push(draftOf(CardPaymentStarted, { stream_type: 'bill', stream_id: bill_id, payload, ...envelopeOf(ctx) }));
  return { events, result: { bill_id, split_no } };
}

function cancelCardPayment(ctx: CommandCtx, p: CancelPayload): { events: EventDraft[]; result: unknown } {
  const staff_id = requireStaff(ctx);
  const { head, missing, card } = openBillOf(ctx.tx.db, p.bill_ref, ctx.state.business_day?.business_date ?? null); // 1
  if (missing && 'bill_id' in p.bill_ref) throw new DomainError('BILL_NOT_FOUND', { bill_id: p.bill_ref.bill_id });
  if (missing && 'order_id' in p.bill_ref) throw new DomainError('ORDER_NOT_FOUND', { order_id: p.bill_ref.order_id });
  if (head.bill_id === null || card === null) return { events: [], result: { bill_id: head.bill_id, changed: false } };
  // ⚠️ 05 v1.0.48 R2-Q1 (QB-1, R2-3): only the holding device cancels — or a holder of close-shift-for-others from any
  // device (a manager releases a stuck machine); anyone else → 409 CARD_ON_MACHINE { device_name, since }
  if (ctx.directory.resolve(staff_id, 'close-shift-for-others').grant !== 'allowed') requireCardFree(ctx, card);
  requireScope(ctx, head, false, staff_id); // 1
  const payload = CardPaymentClearedPayload.parse({ bill_id: head.bill_id, split_no: card.split_no, by_staff_id: staff_id });
  const events: EventDraft[] = [draftOf(CardPaymentCleared, { stream_type: 'bill', stream_id: head.bill_id, payload, ...envelopeOf(ctx) })];
  // ⚠️ 05 v1.0.49 QC-3: a release by anyone but the holding device is a money-trail fact (`card_machine_released`):
  // who released it, the machine, the holding device and staff, since when. The holder's own cancel appends none.
  if (card.device_id !== ctx.actor.deviceId) {
    const released = CardMachineReleasedPayload.parse({
      bill_id: head.bill_id,
      split_no: card.split_no,
      card_machine_id: card.card_machine_id,
      holder_device_id: card.device_id,
      holder_staff_id: card.by_staff_id,
      since: card.since,
      by_staff_id: staff_id,
    });
    events.push(draftOf(CardMachineReleased, { stream_type: 'bill', stream_id: head.bill_id, payload: released, ...envelopeOf(ctx) }));
  }
  return { events, result: { bill_id: head.bill_id, changed: true } };
}

export const StartCardPayment = defineCommand({
  commandType: 'StartCardPayment',
  payloadSchema: StartCardPaymentPayload,
  sessionKind: 'device',
  permission: 'take-payment',
  handle: (ctx, p: StartPayload) => startCardPayment(ctx, p),
});

export const CancelCardPayment = defineCommand({
  commandType: 'CancelCardPayment',
  payloadSchema: CancelCardPaymentPayload,
  sessionKind: 'device',
  permission: 'take-payment',
  handle: (ctx, p: CancelPayload) => cancelCardPayment(ctx, p),
});

export function registerCardOnMachine(app: FastifyInstance): void {
  commandRegistry(app).register(StartCardPayment);
  commandRegistry(app).register(CancelCardPayment);
}
