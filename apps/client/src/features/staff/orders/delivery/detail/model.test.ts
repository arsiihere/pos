import { describe, expect, it } from 'vitest';
import { actionsOf, addressPreview, changeOf, chargePresets, contactOf, riderNoteOf, stateOf, type BoardDelivery } from './model';

// 12 v1.4 §8 (task 11, design round 2026-12-20, frames DeliveryReady, DeliveryOut, CameBack, ChangeAddress,
// DeliveryCharge; GAPS-board exists rows and G-B22, G-B23, G-B24 client-only): what one opened delivery shows and offers.

const row = (o: Partial<BoardDelivery> = {}): BoardDelivery => ({
  order_id: 'O16',
  bill_key: 'delivery:2026-12-20:16',
  token_label: 'D16',
  state: 'waiting',
  area_name: 'Garden Block',
  pay_plan: 'cod',
  paid: false,
  cash_due_minor: 174_000,
  promised_at: 1_000,
  late: false,
  ready: { points_ready: 1, points: 1 },
  ...o,
});

const may = (...allowed: string[]) => (p: string) => allowed.includes(p);

describe('[12 §8] one delivery: state', () => {
  it('waiting and every point ready → Ready; part ready → n of m; out / came back / delivered', () => {
    expect(stateOf(row())).toEqual({ key: 'ready', ready: null });
    expect(stateOf(row({ ready: { points_ready: 1, points: 2 } }))).toEqual({ key: 'kitchen', ready: { n: 1, m: 2 } });
    expect(stateOf(row({ ready: { points_ready: 0, points: 0 } }))).toEqual({ key: 'kitchen', ready: null });
    expect(stateOf(row({ state: 'out', trip_id: 'T1', rider: { staff_id: 'R', name: 'Owais' } })).key).toBe('out');
    expect(stateOf(row({ state: 'came_back', came_back_reason: 'wrong_address' })).key).toBe('came_back');
    expect(stateOf(row({ state: 'delivered' })).key).toBe('delivered');
  });
});

describe('[12 §8, G-B22] one delivery: what can be done, and why not', () => {
  it('waiting: add items, change address, cancel for take-order; the charge for remove-service-charge only', () => {
    const a = actionsOf(row(), may('take-order'));
    expect(a.add).toEqual({ show: true, why: null });
    expect(a.address).toEqual({ show: true, why: null });
    expect(a.cancel).toEqual({ show: true, why: null });
    expect(a.charge).toEqual({ show: true, why: 'manager' });
    expect(a.delivered.show).toBe(false);
    expect(a.cameBack.show).toBe(false);
    expect(actionsOf(row(), may('take-order', 'remove-service-charge')).charge).toEqual({ show: true, why: null });
  });

  it('out: add / address / cancel / charge say "not while it is out"; Delivered and Came back for dispatch-delivery', () => {
    const out = row({ state: 'out', trip_id: 'T1' });
    const a = actionsOf(out, may('take-order', 'dispatch-delivery', 'remove-service-charge'));
    expect([a.add.why, a.address.why, a.cancel.why, a.charge.why]).toEqual(['out', 'out', 'out', 'out']);
    expect(a.delivered).toEqual({ show: true, why: null });
    expect(a.cameBack).toEqual({ show: true, why: null });
    expect(actionsOf(out, may('take-order')).delivered.show).toBe(false);
  });

  it('a paid delivery takes no new items (test 59); came back: address and charge, no add; delivered: nothing to change', () => {
    expect(actionsOf(row({ paid: true }), may('take-order')).add.why).toBe('paid');
    const back = actionsOf(row({ state: 'came_back' }), may('take-order', 'remove-service-charge'));
    expect(back.add.why).toBe('came_back');
    expect(back.address.why).toBeNull();
    expect(back.charge.why).toBeNull();
    const done = actionsOf(row({ state: 'delivered' }), may('take-order', 'dispatch-delivery', 'remove-service-charge'));
    expect([done.add.why, done.address.why, done.cancel.why, done.charge.why]).toEqual(['delivered', 'delivered', 'delivered', 'delivered']);
    expect(done.delivered.show).toBe(false);
  });

  it('without take-order nothing of the order is offered', () => {
    const a = actionsOf(row(), may());
    expect([a.add.show, a.address.show, a.cancel.show]).toEqual([false, false, false]);
  });
});

describe('[12 §8, owner 12-Q40 (14)] charge presets come from the charge rules', () => {
  it('Free, then each distinct rule amount and the default, ascending', () => {
    const rules = [
      { rule_id: 'R1', area_id: 'A1', min_amount_minor: null, max_amount_minor: null, charge_minor: 15_000 },
      { rule_id: 'R2', area_id: null, min_amount_minor: null, max_amount_minor: 150_000, charge_minor: 10_000 },
      { rule_id: 'R3', area_id: null, min_amount_minor: 150_000, max_amount_minor: null, charge_minor: 0 },
    ];
    expect(chargePresets(rules, 25_000)).toEqual([0, 10_000, 15_000, 25_000]);
    expect(chargePresets([], 0)).toEqual([0]);
  });
});

describe('[12 §8, G-B23] change address preview (the hub result is the truth)', () => {
  const delivery = {
    enabled: true,
    default_charge_minor: 25_000,
    float_max_minor: 0,
    areas: [
      { area_id: 'A1', name: 'Lake City', travel_ms: 1_200_000, min_order_minor: null, is_active: true, sort: 0 },
      { area_id: 'A2', name: 'DHA', travel_ms: 1_800_000, min_order_minor: null, is_active: true, sort: 1 },
    ],
    charge_rules: [{ rule_id: 'R1', area_id: 'A1', min_amount_minor: null, max_amount_minor: null, charge_minor: 15_000 }],
    charge_item: { item_id: 'IT_D', name: 'Delivery charge', tax_class_id: 'TC', category_id: 'delivery_charge' },
  };

  it('a waiting delivery: the new area charge, and the promise moved by the travel difference from now at the earliest', () => {
    const now = 10_000_000;
    const p = addressPreview({ delivery, from_area_name: 'DHA', to_area_id: 'A1', amount_minor: 100_000, promised_at: now + 2_000_000, came_back: false, now, charge_locked: false });
    expect(p).toEqual({ charge_minor: 15_000, door_at: now + 2_000_000 - 1_800_000 + 1_200_000 });
  });

  it('came back: from now; a locked charge keeps the charge out of the preview', () => {
    const now = 10_000_000;
    const p = addressPreview({ delivery, from_area_name: 'Lake City', to_area_id: 'A2', amount_minor: 100_000, promised_at: now - 500_000, came_back: true, now, charge_locked: true });
    expect(p).toEqual({ charge_minor: null, door_at: now + 1_800_000 });
  });
});

describe('[12 v1.5 DR-6, DR-7, §8] Print slip again and Collect at the door instead', () => {
  it('#13 reprint: any state on the board, for whoever has the Delivery screen — take-order or dispatch-delivery (owner 12-Q49, 2026-12-20; 00 v1.25 H-B2)', () => {
    for (const state of ['waiting', 'out', 'delivered', 'came_back'] as const) expect(actionsOf(row({ state }), may('take-order')).reprint).toEqual({ show: true, why: null });
    expect(actionsOf(row(), may('dispatch-delivery')).reprint).toEqual({ show: true, why: null });
    expect(actionsOf(row(), may()).reprint).toEqual({ show: false, why: null });
  });
  it('#14 pay plan: only an unpaid prepaid delivery; WAITING / CAME_BACK, else why', () => {
    expect(actionsOf(row(), may('take-order')).payPlan.show).toBe(false); // already COD
    expect(actionsOf(row({ pay_plan: 'prepaid' }), may('take-order')).payPlan).toEqual({ show: true, why: null });
    expect(actionsOf(row({ pay_plan: 'prepaid', state: 'came_back' }), may('take-order')).payPlan).toEqual({ show: true, why: null });
    expect(actionsOf(row({ pay_plan: 'prepaid', paid: true }), may('take-order')).payPlan.show).toBe(false);
    expect(actionsOf(row({ pay_plan: 'prepaid', state: 'out', trip_id: 'T' }), may('take-order')).payPlan).toEqual({ show: true, why: 'out' });
    expect(actionsOf(row({ pay_plan: 'prepaid' }), may()).payPlan.show).toBe(false);
  });
});

describe('[12 v1.5 DR-1, DR-3] contact and change from Q1', () => {
  it('[12 v1.6 (owner D-6) R3-04] riderNoteOf: the rider note on a Delivery-screen row; none when blank or absent', () => {
    expect(riderNoteOf(row({ rider_note: 'Ring bell twice' }))).toBe('Ring bell twice');
    expect(riderNoteOf(row({ rider_note: '  ' }))).toBeNull();
    expect(riderNoteOf(row())).toBeNull();
  });

  it('contactOf: the Delivery-screen fields, null when the row has none (an older hub / another screen)', () => {
    expect(contactOf(row())).toBeNull();
    expect(contactOf(row({ customer_name: 'Rania', phone: '03000004692', address_text: 'House 52, Street 8', landmark: 'Next to the park' }))).toEqual({
      name: 'Rania',
      phone: '03000004692',
      address_text: 'House 52, Street 8',
      landmark: 'Next to the park',
    });
  });
  it('changeOf: pays with and the change to bring, only on an unpaid COD with a tender', () => {
    expect(changeOf(row({ pays_with_minor: 200_000, change_minor: 26_000 }))).toEqual({ pays_with_minor: 200_000, change_minor: 26_000 });
    expect(changeOf(row({ pays_with_minor: null }))).toBeNull();
    expect(changeOf(row({ pays_with_minor: 200_000, change_minor: null, paid: true }))).toBeNull();
  });
});
