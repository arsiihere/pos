import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { BusinessDate, DeliveryId, DoorOwedTo, Minor } from './parts.js';

// 12r v0.10 §6.3, §6.4 #17: an approved return. Exactly one target: a door payment (rows 4 – 10), a lifted charge the rider
// had repaid (DP-12b), or named extra cash (DP-16). Every amount is what `doorMoney` gave at the approval; cash 0 only closes
// his debt. `mode_id`, `seen_minor` and `state_after` belong to a door payment. Stream 'delivery', stream_id = the root order_id.
export const DoorPaymentReturnedPayload = z
  .object({
    door_payment_id: DeliveryId.optional(),
    receivable_id: DeliveryId.optional(),
    extra_settlement_id: DeliveryId.optional(),
    order_id: DeliveryId,
    to: DoorOwedTo,
    rider_staff_id: DeliveryId.optional(),
    mode_id: DeliveryId.optional(),
    seen_minor: Minor.optional(),
    cash_minor: Minor,
    short_used_minor: Minor,
    covered_minor: Minor,
    settlement_id: DeliveryId.optional(),
    covered_receivable_id: DeliveryId.optional(),
    state_after: z.enum(['closed', 'settled']).optional(),
    owed_after_minor: Minor,
    cash_mode_id: DeliveryId,
    shift_id: DeliveryId,
    alert_id: DeliveryId,
    business_date: BusinessDate,
  })
  .strict()
  .superRefine((p, c) => {
    const targets = [p.door_payment_id, p.receivable_id, p.extra_settlement_id].filter((x) => x !== undefined).length;
    if (targets !== 1) c.addIssue({ code: 'custom', path: ['door_payment_id'], message: 'exactly one target' });
    const door = p.door_payment_id !== undefined;
    if (door !== (p.mode_id !== undefined && p.seen_minor !== undefined && p.state_after !== undefined)) c.addIssue({ code: 'custom', path: ['state_after'], message: 'mode_id, seen_minor and state_after are set exactly for a door payment' });
    if (p.covered_minor > p.short_used_minor) c.addIssue({ code: 'custom', path: ['covered_minor'], message: 'at most the short used' });
    if (p.short_used_minor > 0 && p.settlement_id === undefined) c.addIssue({ code: 'custom', path: ['settlement_id'], message: 'the settle whose short is used' });
    if (p.covered_minor > 0 && p.covered_receivable_id === undefined) c.addIssue({ code: 'custom', path: ['covered_receivable_id'], message: 'the debt that is covered' });
  });
export type DoorPaymentReturnedPayload = z.infer<typeof DoorPaymentReturnedPayload>;

export const DoorPaymentReturned = defineEvent({ eventType: 'DoorPaymentReturned', version: 1, payload: DoorPaymentReturnedPayload });
