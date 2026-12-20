import { describe, expect, it } from 'vitest';
import { EMPTY_CART, toEtaDraft, type Cart } from '../../order-screen/cart';
import { freezeSubmit } from '../../send/send';

// 12 v1.4 §6.1 #1, §8 "Delivery — New order": the frozen SubmitOrder of a delivery root carries the delivery part
// (the door time from the cart's time row); the eta-preview draft never carries it (02b v1.0.69 Q-1 (i)).

const line = { key: 'A', item_id: 'I1', quantity: 1, options: [] };
const cart = (o: Partial<Cart> = {}): Cart => ({ ...EMPTY_CART, lines: [line], ...o });
const filled: Cart['delivery'] = { pay_plan: 'cod', phone: '0300 1234567', customer_name: 'Sara', area_id: 'A1', address: { kind: 'saved', address_id: 'AD1' } };

describe('[12 v1.4 §6.1 #1] delivery Send payload', () => {
  it('a root carries delivery (digits, saved address); the door time is the time row; no takeaway part, no print_slip', () => {
    const p = freezeSubmit(cart({ delivery: filled, pickup: { chip: 30, at_ms: 5_000 } }), { order_type: 'delivery' }, 'O1', { print_slip: true });
    expect(p).toMatchObject({ order_id: 'O1', order_type: 'delivery', delivery: { phone: '03001234567', customer_name: 'Sara', pay_plan: 'cod', area_id: 'A1', address_id: 'AD1', deliver_at_ms: 5_000 } });
    expect('takeaway' in p).toBe(false);
    expect('pickup_at_ms' in p).toBe(false);
    expect(Object.isFrozen(p.delivery)).toBe(true);
  });

  it('an addition (adds_to) names its root and carries no delivery part', () => {
    const p = freezeSubmit(cart({ delivery: filled, adds_to: { order_id: 'R1', token: 12 } }), { order_type: 'delivery' }, 'O2');
    expect(p.adds_to_order_id).toBe('R1');
    expect('delivery' in p).toBe(false);
  });

  it('the preview draft has no delivery part and no pickup', () => {
    const d = toEtaDraft(cart({ delivery: filled, pickup: { chip: 30, at_ms: 5_000 } }), { order_type: 'delivery' });
    expect(d.order_type).toBe('delivery');
    expect('delivery' in d).toBe(false);
    expect('pickup_at_ms' in d).toBe(false);
  });
});
