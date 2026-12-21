import { aBranchConfig } from '@pos/events/testing';
import type { BranchConfig } from '@pos/events';
import { describe, expect, it } from 'vitest';
import { heldDeliveryOf } from './Held';

// ⚠️ 12 v1.6 §8 (QA bug 8, owner 2026-12-20; v1.5 Hold row "held drafts keep the delivery block"): a held delivery
// reads as a delivery — never "Takeaway" — with the caller and the area, and its amount includes the area's charge.
const cfg = (): BranchConfig => ({
  ...aBranchConfig(),
  delivery: {
    enabled: true,
    default_charge_minor: 25_000,
    float_max_minor: 200_000,
    areas: [{ area_id: 'A2', name: 'DHA', travel_ms: 1, min_order_minor: null, is_active: true, sort: 0 }],
    charge_rules: [],
    charge_item: { item_id: 'IT_D', name: 'Delivery charge', tax_class_id: 'TC', category_id: 'delivery_charge' },
  },
});

describe('[12 v1.6 §8 QA bug 8] a held delivery', () => {
  it('is labelled Delivery · caller · area, with items + charge (Rs 720 + 250 = 970); masked without contact', () => {
    const cart = { lines: [], delivery: { pay_plan: 'cod' as const, phone: '03000000002', customer_name: 'QA Two', area_id: 'A2' } };
    expect(heldDeliveryOf(cfg(), cart, 72_000, true)).toEqual({ what: 'Delivery · QA Two · DHA', total_minor: 97_000 });
    expect(heldDeliveryOf(cfg(), cart, 72_000, false)!.what).toBe('Delivery · Q••• · DHA');
    expect(heldDeliveryOf(cfg(), { lines: [] }, 72_000, true)).toBeNull();
  });
});
