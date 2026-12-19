import type { SnapshotDelivery } from '@pos/events';
import { describe, expect, it } from 'vitest';
import { chargeOf, deliveryMissing, deliveryOffered, deliverySubmitOf, minOrderShortOf, payFirstOf, type CartDelivery } from './intake-model';

// 12 v1.4 §8 "Delivery — New order", §3.3 (CR rules, area, address), §6.1 #1 payload; 13 §6.2 card.

const D: SnapshotDelivery = {
  enabled: true,
  default_charge_minor: 25_000,
  float_max_minor: 200_000,
  areas: [
    { area_id: 'A1', name: 'Lake City', travel_ms: 1_200_000, min_order_minor: 100_000, is_active: true, sort: 0 },
    { area_id: 'A2', name: 'DHA', travel_ms: 1_800_000, min_order_minor: null, is_active: true, sort: 1 },
  ],
  charge_rules: [
    { rule_id: 'R1', area_id: 'A1', min_amount_minor: null, max_amount_minor: 150_000, charge_minor: 15_000 },
    { rule_id: 'R2', area_id: 'A1', min_amount_minor: 150_000, max_amount_minor: null, charge_minor: 0 },
  ],
  charge_item: { item_id: 'IT_D', name: 'Delivery charge', tax_class_id: 'TC', category_id: 'delivery_charge' },
};

const base: CartDelivery = { pay_plan: 'cod' };

describe('[12 v1.4 §8] delivery intake model', () => {
  it('what is still missing, in the order the cashier fills it: phone → area → address', () => {
    expect(deliveryMissing(base)).toBe('phone');
    expect(deliveryMissing({ ...base, phone: '0300 12' })).toBe('phone');
    expect(deliveryMissing({ ...base, phone: '0300 1234567' })).toBe('area');
    expect(deliveryMissing({ ...base, phone: '03001234567', area_id: 'A1' })).toBe('address');
    expect(deliveryMissing({ ...base, phone: '03001234567', area_id: 'A1', address: { kind: 'new', text: '  ', save: true } })).toBe('address');
    expect(deliveryMissing({ ...base, phone: '03001234567', area_id: 'A1', address: { kind: 'new', text: 'House 9', save: true } })).toBeNull();
    expect(deliveryMissing({ ...base, phone: '03001234567', area_id: 'A1', address: { kind: 'saved', address_id: 'AD1' } })).toBeNull();
  });

  it('charge preview by the CR rules over the items total (first match, min inclusive, max exclusive), default otherwise; no area → null', () => {
    expect(chargeOf(D, undefined, 50_000)).toBeNull();
    expect(chargeOf(D, 'A1', 149_999)).toBe(15_000);
    expect(chargeOf(D, 'A1', 150_000)).toBe(0);
    expect(chargeOf(D, 'A2', 50_000)).toBe(25_000);
  });

  it("the area's minimum order: the short amount, or null", () => {
    expect(minOrderShortOf(D, 'A1', 60_000)).toBe(40_000);
    expect(minOrderShortOf(D, 'A1', 100_000)).toBeNull();
    expect(minOrderShortOf(D, 'A2', 1)).toBeNull();
    expect(minOrderShortOf(D, undefined, 1)).toBeNull();
  });

  it('pay first: a blacklisted customer without an approved permit; an approved permit lets cash through once', () => {
    expect(payFirstOf(base, false)).toBe(false);
    expect(payFirstOf(base, true)).toBe(true);
    expect(payFirstOf({ ...base, permit: { alert_id: 'AL1', state: 'pending', waiting_for: [] } }, true)).toBe(true);
    expect(payFirstOf({ ...base, permit: { alert_id: 'AL1', state: 'approved', waiting_for: [] } }, true)).toBe(false);
  });

  it('the SubmitOrder delivery part: digits, trimmed texts, saved xor typed address, permit only with cash', () => {
    expect(deliverySubmitOf({ pay_plan: 'cod', phone: '+92 300-1234567', customer_name: ' Sara ', area_id: 'A1', address: { kind: 'new', text: ' House 9 ', landmark: ' blue door ', save: true }, note: ' ring twice ' })).toEqual({
      phone: '923001234567',
      customer_name: 'Sara',
      pay_plan: 'cod',
      area_id: 'A1',
      address_text: 'House 9',
      landmark: 'blue door',
      save_address: true,
      note: 'ring twice',
    });
    expect(deliverySubmitOf({ pay_plan: 'prepaid', phone: '03001234567', area_id: 'A2', address: { kind: 'saved', address_id: 'AD1' }, permit: { alert_id: 'AL1', state: 'approved', waiting_for: [] } })).toEqual({
      phone: '03001234567',
      pay_plan: 'prepaid',
      area_id: 'A2',
      address_id: 'AD1',
    });
    expect(deliverySubmitOf({ pay_plan: 'cod', phone: '03001234567', area_id: 'A2', address: { kind: 'saved', address_id: 'AD1' }, deliver_at_ms: 99, permit: { alert_id: 'AL1', state: 'approved', waiting_for: [] } })).toEqual({
      phone: '03001234567',
      pay_plan: 'cod',
      area_id: 'A2',
      address_id: 'AD1',
      deliver_at_ms: 99,
      cod_override_alert_id: 'AL1',
    });
  });
});

describe('[12 v1.4 §8, 05a S-1] where New delivery is offered', () => {
  it('only with delivery on, the device showing the Delivery screen, and take-order', () => {
    expect(deliveryOffered(D, ['takeaway', 'delivery'], true)).toBe(true);
    expect(deliveryOffered({ ...D, enabled: false }, ['delivery'], true)).toBe(false);
    expect(deliveryOffered(undefined, ['delivery'], true)).toBe(false);
    expect(deliveryOffered(D, ['takeaway'], true)).toBe(false);
    expect(deliveryOffered(D, undefined, true)).toBe(false);
    expect(deliveryOffered(D, ['delivery'], false)).toBe(false);
  });
});
