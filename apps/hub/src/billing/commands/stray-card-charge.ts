// ⚠️ 05 v1.0.48 R2-Q1 (QB-1, R2-1 BLOCKER; lead 2026-11-30 DESK QA round 2): "Yes, it was charged" on a bill already
// paid or closed never fails silently. `RecordStrayCardCharge { bill_ref, amount_minor, card_machine_id, reference }`
// (take-payment) records the card money that came in on the machine — event `StrayCardChargeRecorded` on the bill's
// stream (not a bill payment: the bill's totals do not move), counted in the caller's shift card line (the `shifts`
// fold) and that machine's settlement POS total (desk-money.ts CARD_TOTALS) — and raises the URGENT `stray_card_charge`
// alert to the holders of close-shift-for-others ("Card charged on a paid bill: refund Rs {amount}"). Answer
// `{ bill_id, alert_id }`. Audit action `stray_card_charge`.
// Order: openBillOf (1; unknown bill / order → 404, a projected bill → 409 BILL_NOT_OPEN { state: 'projected' }) → the
// branch's first active card-kind mode (none → 404 PAYMENT_MODE_NOT_FOUND { mode_id: null }) → the machine active (422
// CONFIG_REFERENCE_INVALID { field: 'card_machine_id' }) → the reference trimmed, upper-cased, held to the card pattern
// (422 PAYMENT_REFERENCE_INVALID) → the caller's own open shift (DG-6, 409 SHIFT_NOT_OPEN) (1) → scope (C8, orders of
// the bill, 1) → the reference into payment_references under the charge id (1) → the alert (01d raise).
// Statements ≤ 4 + the raise's own.
import { DomainError } from '@pos/domain';
import { draftOf, StrayCardChargeRecorded, StrayCardChargeRecordedPayload, type AlertDetails, type AlertDisplay } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { alerts } from '../../alerts/raise.js';
import { defineCommand, type CommandCtx } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { tableLabel } from '../../kds/details.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { STRAY_CARD_CHARGE_KIND, type BillRequestDetails, type StrayCardChargeValues } from '../kinds/values.js';
import { billAccess, ORDERS_OF_BILL, ordersOfBillParams } from '../queries/bill.js';
import { billingAt, BillRef, openBillOf, requestIdentifier } from './ensure-bill.js';
import { MONEY_SHIFT_COLUMNS, moneyShiftOf, type MoneyShiftColumns } from './money-shift.js';
import { cardMachinesOf, effectivePattern } from './payment-desk.js';

const MAX_MINOR = Math.min(1e12, Number.MAX_SAFE_INTEGER);

export const RecordStrayCardChargePayload = z
  .object({
    bill_ref: BillRef,
    amount_minor: z.number().int().min(1).max(MAX_MINOR),
    card_machine_id: z.string().min(1),
    reference: z.string().min(1).max(60),
  })
  .strict();
type Payload = z.infer<typeof RecordStrayCardChargePayload>;

const MONEY_SHIFT = `SELECT ${MONEY_SHIFT_COLUMNS}`;

function recordStrayCardCharge(ctx: CommandCtx, p: Payload) {
  const staff_id = ctx.actor.staffId;
  if (staff_id === null) throw new DomainError('PERMISSION_DENIED', { permission: 'take-payment', grant: 'not_granted' });
  const db = ctx.tx.db;
  const { head, missing } = openBillOf(db, p.bill_ref, ctx.state.business_day?.business_date ?? null); // 1
  if (missing && 'bill_id' in p.bill_ref) throw new DomainError('BILL_NOT_FOUND', { bill_id: p.bill_ref.bill_id });
  if (missing && 'order_id' in p.bill_ref) throw new DomainError('ORDER_NOT_FOUND', { order_id: p.bill_ref.order_id });
  if (head.bill_id === null) throw new DomainError('BILL_NOT_OPEN', { bill_id: null, state: 'projected' });
  const bill_id = head.bill_id;
  const config = branchConfig();
  if (config === null || head.business_date === null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');
  const { billing } = billingAt(config, head.business_date);
  const mode = billing.settings.payment_modes.find((m) => m.is_active && m.kind === 'card');
  if (mode === undefined) throw new DomainError('PAYMENT_MODE_NOT_FOUND', { mode_id: null });
  if (!cardMachinesOf(billing.settings).some((m) => m.is_active && m.machine_id === p.card_machine_id)) {
    throw new DomainError('CONFIG_REFERENCE_INVALID', { field: 'card_machine_id' });
  }
  const reference = p.reference.trim().toUpperCase();
  const pattern = effectivePattern(mode);
  if (reference === '' || (pattern !== null && !new RegExp(pattern).test(reference))) throw new DomainError('PAYMENT_REFERENCE_INVALID', { pattern });
  const shift = db.prepare(MONEY_SHIFT).get({ device_id: ctx.actor.deviceId, staff_id }) as MoneyShiftColumns; // 2
  const shift_id = moneyShiftOf(ctx, shift, false);
  // C8: the scope last
  const orders = db.prepare(ORDERS_OF_BILL).all({ ...ordersOfBillParams(head), bill_id }) as Array<{ placed_by: string }>; // 3
  billAccess(ctx.directory, config, staff_id, { seating: head.seating, scope: head.scope, placed_by: orders.map((o) => o.placed_by) }, ['take-payment']);

  const charge_id = ctx.ids.next();
  db.prepare('INSERT INTO payment_references (payment_id, reference) VALUES (?, ?)').run(charge_id, reference); // 4
  const table = head.seating?.primary_table_id;
  const table_code = table === undefined || head.scope !== 'seating' ? null : tableLabel(config.floors.flatMap((f) => f.tables).find((t) => t.table_id === table)?.name ?? table).slice(0, 40);
  const details: BillRequestDetails = { amount: p.amount_minor, ...requestIdentifier(head, table_code) };
  const values: StrayCardChargeValues = { charge_id, bill_id, amount_minor: p.amount_minor, card_machine_id: p.card_machine_id };
  const display: AlertDisplay = {
    kind_label_key: `alert.${STRAY_CARD_CHARGE_KIND}.lock`,
    table_code,
    point_code: null,
    requester_name: ctx.directory.get(staff_id)?.display_name ?? null,
    device_name: null,
  };
  const raised = alerts.raise(ctx, {
    kind: STRAY_CARD_CHARGE_KIND,
    subject: { stream_type: 'bill', stream_id: bill_id },
    target: { kind: 'answerers' },
    values,
    details: details as AlertDetails,
    display,
    dedupe_key: `stray_card:${charge_id}`,
    requester_staff_id: staff_id,
    request: {},
  });
  const payload = StrayCardChargeRecordedPayload.parse({
    charge_id,
    bill_id,
    mode_id: mode.mode_id,
    amount_minor: p.amount_minor,
    card_machine_id: p.card_machine_id,
    has_reference: true,
    shift_id,
    by_staff_id: staff_id,
    device_id: ctx.actor.deviceId,
    alert_id: raised.alert_id,
  });
  const recorded = draftOf(StrayCardChargeRecorded, { stream_type: 'bill', stream_id: bill_id, payload, occurred_at: ctx.clock.branchNow(), actor_id: staff_id, device_id: ctx.actor.deviceId });
  return { events: [recorded, ...raised.events], result: { bill_id, alert_id: raised.alert_id } };
}

export const RecordStrayCardCharge = defineCommand({
  commandType: 'RecordStrayCardCharge',
  payloadSchema: RecordStrayCardChargePayload,
  sessionKind: 'device',
  permission: 'take-payment',
  hashOmit: ['reference'],
  handle: (ctx, p: Payload) => recordStrayCardCharge(ctx, p),
});

export function registerStrayCardCharge(app: FastifyInstance): void {
  commandRegistry(app).register(RecordStrayCardCharge);
}
