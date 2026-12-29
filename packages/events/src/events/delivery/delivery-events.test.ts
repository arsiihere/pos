import { describe, expect, it } from 'vitest';
import { payloadSchema } from '../../registry';
import '../../index';

// ⚠️ 12 v1.3 §6.1 (§11 task 4): the delivery P events carry no free text and no phone (H4-m16); LinePriceSet only on
// the two reasons.
const TYPES = [
  'DeliveryDetailsSet',
  'DeliveryAddressSet',
  'TripDispatched',
  'DeliveryDelivered',
  'DeliveryCameBack',
  'BlacklistedCodApproved',
  'BlacklistedCodUsed',
  'RiderShortApproved',
  'RiderSettled',
  'RiderShortBooked',
  'RiderShortRepaid',
  'RiderShortWrittenOff',
  // ⚠️ 12 v1.5 DR-5, DR-6, DR-7, DR-15
  'DeliveryAreaPauseSet',
  'RiderSlipReprinted',
  'DeliveryPayPlanSet',
  'RiderMarkedIn',
  'RiderMarkedOut',
  'DeliveryBagChecked', // 12r v0.9 RC-8
  'DoorPaymentRecorded', 'DoorPaymentReturned', 'DoorPaymentResolved', 'DoorPaymentChargedToRider', 'DoorPaymentChargeLifted', // 12r v0.10 §6.3
];

describe('[12 §6.1] delivery events', () => {
  it('every P event is registered at v1 and strict: no phone, address_text, landmark or note key is accepted', () => {
    for (const type of TYPES) {
      const schema = payloadSchema(type, 1);
      expect(schema, type).toBeDefined();
      const keys = Object.keys((schema as unknown as { shape: Record<string, unknown> }).shape);
      for (const banned of ['phone', 'address_text', 'landmark', 'note', 'customer_name', 'reason_note', 'reference']) expect(keys, `${type}.${banned}`).not.toContain(banned);
    }
  });

  it('LinePriceSet: reason delivery_area or manager only, price ≥ 0', () => {
    const schema = payloadSchema('LinePriceSet', 1)!;
    expect(schema.safeParse({ order_item_id: 'L1', price_minor: 0, reason: 'delivery_area', note_id: null }).success).toBe(true);
    expect(schema.safeParse({ order_item_id: 'L1', price_minor: 0, reason: 'discount', note_id: null }).success).toBe(false);
    expect(schema.safeParse({ order_item_id: 'L1', price_minor: -1, reason: 'manager', note_id: 'N1' }).success).toBe(false);
  });

  it('TripDispatched: 1..30 roots; shift_id absent with no float is allowed', () => {
    const schema = payloadSchema('TripDispatched', 1)!;
    expect(schema.safeParse({ trip_id: 'T1', rider_staff_id: 'S1', order_ids: [], float_minor: 0 }).success).toBe(false);
    expect(schema.safeParse({ trip_id: 'T1', rider_staff_id: 'S1', order_ids: ['O1'], float_minor: 0 }).success).toBe(true);
  });

  it('[12 v1.5 DR-3, DR-5, DR-7, DR-15] pays_with on DeliveryDetailsSet is optional; pause until null lifts; pay plan cod only', () => {
    const details = payloadSchema('DeliveryDetailsSet', 1)!;
    const base = { order_id: 'O1', customer_id: 'C1', address_id: null, area_id: 'A1', area_name: 'DHA', pay_plan: 'cod', charge_line_id: 'L1', charge_minor: 0, promised_at: 1, has_landmark: false, has_note: false, cod_override_alert_id: null, business_date: '2026-12-20' };
    expect(details.safeParse(base).success).toBe(true);
    expect(details.safeParse({ ...base, pays_with_minor: 500_000 }).success).toBe(true);
    expect(details.safeParse({ ...base, pays_with_minor: -1 }).success).toBe(false);
    const pause = payloadSchema('DeliveryAreaPauseSet', 1)!;
    expect(pause.safeParse({ area_id: 'A1', until_ms: null }).success).toBe(true);
    expect(pause.safeParse({ area_id: 'A1', until_ms: 5 }).success).toBe(true);
    const plan = payloadSchema('DeliveryPayPlanSet', 1)!;
    expect(plan.safeParse({ order_id: 'O1', pay_plan: 'cod' }).success).toBe(true);
    expect(plan.safeParse({ order_id: 'O1', pay_plan: 'prepaid' }).success).toBe(false);
    expect(payloadSchema('RiderMarkedIn', 1)!.safeParse({ rider_staff_id: 'S1', business_date: '2026-12-20' }).success).toBe(true);
    expect(payloadSchema('RiderSlipReprinted', 1)!.safeParse({ order_id: 'O1', reprint_id: 'R1' }).success).toBe(true);
  });
});
