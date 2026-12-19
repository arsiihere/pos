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
];

describe('[12 §6.1] delivery events', () => {
  it('every P event is registered at v1 and strict: no phone, address_text, landmark or note key is accepted', () => {
    for (const type of TYPES) {
      const schema = payloadSchema(type, 1);
      expect(schema, type).toBeDefined();
      const keys = Object.keys((schema as unknown as { shape: Record<string, unknown> }).shape);
      for (const banned of ['phone', 'address_text', 'landmark', 'note', 'customer_name', 'reason_note']) expect(keys, `${type}.${banned}`).not.toContain(banned);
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
});
