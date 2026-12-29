import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { BusinessDate, DeliveryId, DoorPaymentSource, Minor, ShortReasonCode } from './parts.js';

// ⚠️ 12 v1.3 §6.1 #8, §3.8: a rider's cash settled at the desk (after the inner AddPayment / CloseSplit). Stream 'delivery', stream_id = settlement_id.
// ⚠️ Changed by 12r v0.10 (§6.3, additive, optional; absent on older events): how each order was booked, what became of its door
// payments, the orders booked otherwise than the rider said (RC-7), and extra cash named for an order or used (DP-16).
/** `dues`: the order's price per mode at the settle, by mode_id, and `cash` = its cash price; {} = nothing was due. */
export const SettledOrder = z
  .object({ order_id: DeliveryId, trip_id: DeliveryId, booked: z.enum(['cash', 'door', 'none']), cash_minor: Minor, dues: z.record(z.string(), Minor), payment_id: DeliveryId.optional() })
  .strict();
/** `settled` = ticked, or typed by hand (`source` 'cashier': a new row); `not_counted` = seen and not ticked (§3.7a row 3). */
export const SettledDoorPayment = z
  .object({
    door_payment_id: DeliveryId,
    order_id: DeliveryId,
    trip_id: DeliveryId,
    payment_id: DeliveryId.optional(),
    source: DoorPaymentSource,
    mode_id: DeliveryId,
    outcome: z.enum(['settled', 'not_counted']),
    seen_minor: Minor.min(1).optional(),
    owed_minor: Minor,
  })
  .strict()
  .refine((d) => (d.outcome === 'settled') === (d.seen_minor !== undefined), { path: ['seen_minor'], message: 'the amount seen is set exactly on a ticked one' });

export const RiderSettledPayload = z
  .object({
    settlement_id: DeliveryId,
    rider_staff_id: DeliveryId,
    shift_id: DeliveryId,
    order_ids: z.array(DeliveryId).max(30),
    trip_ids: z.array(DeliveryId).max(30),
    should_minor: Minor,
    given_minor: Minor,
    float_minor: Minor,
    drawer_delta_minor: z.number().int(),
    short_minor: Minor,
    extra_minor: Minor,
    short_reason_code: ShortReasonCode.nullable(),
    has_note: z.boolean(),
    approval_alert_id: DeliveryId.nullable(),
    business_date: BusinessDate,
    orders: z.array(SettledOrder).max(30).optional(),
    door_payments: z.array(SettledDoorPayment).max(90).optional(),
    said_order_ids: z.array(DeliveryId).max(30).optional(),
    extra_for: z.array(z.object({ order_id: DeliveryId, amount_minor: Minor.min(1) }).strict()).max(30).optional(),
    extra_used: z.array(z.object({ settlement_id: DeliveryId, order_id: DeliveryId, amount_minor: Minor.min(1) }).strict()).optional(),
  })
  .strict();
export type RiderSettledPayload = z.infer<typeof RiderSettledPayload>;

export const RiderSettled = defineEvent({ eventType: 'RiderSettled', version: 1, payload: RiderSettledPayload });
