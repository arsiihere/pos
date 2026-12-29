// 14 v0.3 §5: the drafts of the supplier events, on the supplier's stream.
import { payloadSchema, type EventDraft, type SupplierMoneyBackPayload, type SupplierPaidPayload } from '@pos/events';
import type { CommandCtx } from '../commands/registry.js';

export function supplierDraft(ctx: CommandCtx, event_type: string, payload: { supplier_id: string } & Record<string, unknown>): EventDraft {
  return {
    stream_type: 'supplier',
    stream_id: payload.supplier_id,
    event_type,
    schema_version: 1,
    occurred_at: ctx.clock.branchNow(),
    actor_id: ctx.actor.staffId,
    device_id: ctx.actor.deviceId,
    payload: payloadSchema(event_type, 1).parse(payload),
  } as EventDraft;
}

type Defaults = 'bill_ids' | 'shift_id' | 'approver_staff_id' | 'alert_id' | 'corrects_entry_id';
export const paidDraft = (ctx: CommandCtx, p: Omit<SupplierPaidPayload, Defaults> & Partial<Pick<SupplierPaidPayload, Defaults>>): EventDraft =>
  supplierDraft(ctx, 'SupplierPaid', { bill_ids: [], shift_id: null, approver_staff_id: null, alert_id: null, corrects_entry_id: null, ...p });

type BackDefaults = 'shift_id' | 'approver_staff_id' | 'alert_id';
export const moneyBackDraft = (ctx: CommandCtx, p: Omit<SupplierMoneyBackPayload, BackDefaults> & Partial<Pick<SupplierMoneyBackPayload, BackDefaults>>): EventDraft =>
  supplierDraft(ctx, 'SupplierMoneyBack', { shift_id: null, approver_staff_id: null, alert_id: null, ...p });
