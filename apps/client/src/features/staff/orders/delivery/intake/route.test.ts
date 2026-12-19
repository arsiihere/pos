import { describe, expect, it } from 'vitest';
import { matchStaffRoute, orderHref } from '../../../shell/routes';

// 12 v1.4 §8 "Delivery — New order": a delivery draft opens the generic order screen on its own route.
describe('[12 v1.4 §8] delivery order route', () => {
  it('/order/delivery/<draft> is the order screen of a delivery', () => {
    expect(orderHref('delivery', 'D1')).toBe('/order/delivery/D1');
    expect(matchStaffRoute('/order/delivery/D1')).toEqual({ name: 'order', order_type: 'delivery', id: 'D1' });
  });
});
