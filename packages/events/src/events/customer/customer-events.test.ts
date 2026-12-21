// ⚠️ 13 v1.1 §6.0, §11 task 2: the customer events (P and L), stream 'customer', stream_id = customer_id, v1.
import { describe, expect, it } from 'vitest';
import { latestVersion } from '../../index.js';
import { payloadSchema } from '../../registry.js';

const C = '01J0000000000000000000C001';
const A = '01J0000000000000000000A001';
const O = '01J0000000000000000000O001';

const valid: Record<string, Record<string, unknown>> = {
  CustomerCreated: { customer_id: C, name: 'Rashid', phone: '03001234567', source: 'manual', order_id: null },
  CustomerNameSet: { customer_id: C, name: 'Rashid', source: 'order' },
  CustomerPhoneAdded: { customer_id: C, phone: '03211234567' },
  CustomerPhoneRemoved: { customer_id: C, phone: '03211234567' },
  CustomerPrimaryPhoneSet: { customer_id: C, phone: '03211234567' },
  CustomerAddressSaved: { customer_id: C, address_id: A, label: 'home', area_id: null, area_name: 'Lake City', has_landmark: true, mode: 'add' },
  CustomerAddressRemoved: { customer_id: C, address_id: A, reason: 'evicted' },
  CustomerAddressUsed: { customer_id: C, address_id: A, order_id: O },
  CustomerBlacklisted: { customer_id: C, entry_id: '01J0000000000000000000E001', reason: 'refused', has_note: false, order_id: O },
  CustomerBlacklistLifted: { customer_id: C, lift_id: '01J0000000000000000000L001', entry_ids: ['01J0000000000000000000E001'], has_note: true },
  OrderCustomerLinked: { customer_id: C, order_id: O },
  CustomerTagged: { customer_id: C, tag_id: 'T1' },
  CustomerUntagged: { customer_id: C, tag_id: 'T1' },
  CustomerNoteSet: { customer_id: C, has_note: true },
  CustomerBirthdaySet: { customer_id: C, day: 20, month: 10, year: null },
  CustomerArchived: { customer_id: C, reason: 'privacy_request' },
};

const parse = (type: string, payload: unknown) => payloadSchema(type, 1).safeParse(payload).success;

describe('[13 v1.1 §6.0] customer events', () => {
  it('all sixteen exist at v1 and accept the §6.0 payloads', () => {
    for (const [type, payload] of Object.entries(valid)) {
      expect(latestVersion(type), type).toBe(1);
      expect(parse(type, payload), type).toBe(true);
    }
  });

  it('payloads are strict: an extra field (a phone key, a free text) is refused', () => {
    for (const [type, payload] of Object.entries(valid)) {
      expect(parse(type, { ...payload, phone_key: '923001234567' }), type).toBe(false);
      expect(parse(type, { ...payload, address_text: 'House 1' }), type).toBe(false);
    }
  });

  it('field rules: name 1–40, phone digits 10–13, area_name ≤ 60, reasons and labels from their lists, lift needs ≥ 1 entry, birthday ranges', () => {
    expect(parse('CustomerCreated', { ...valid.CustomerCreated, name: 'x'.repeat(41) })).toBe(false);
    expect(parse('CustomerCreated', { ...valid.CustomerCreated, phone: '0300-1234567' })).toBe(false);
    expect(parse('CustomerCreated', { ...valid.CustomerCreated, phone: '030012' })).toBe(false);
    expect(parse('CustomerAddressSaved', { ...valid.CustomerAddressSaved, area_name: 'x'.repeat(61) })).toBe(false);
    expect(parse('CustomerAddressSaved', { ...valid.CustomerAddressSaved, label: 'shop' })).toBe(false);
    expect(parse('CustomerBlacklisted', { ...valid.CustomerBlacklisted, reason: 'rude' })).toBe(false);
    expect(parse('CustomerBlacklistLifted', { ...valid.CustomerBlacklistLifted, entry_ids: [] })).toBe(false);
    expect(parse('CustomerBlacklistLifted', { ...valid.CustomerBlacklistLifted, has_note: false })).toBe(false);
    expect(parse('CustomerBirthdaySet', { ...valid.CustomerBirthdaySet, month: 13 })).toBe(false);
    expect(parse('CustomerBirthdaySet', { customer_id: C, day: null, month: null, year: null })).toBe(true);
  });
});
