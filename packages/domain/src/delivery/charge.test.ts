import { describe, expect, it } from 'vitest';
import { deliveryCharge, type DeliveryChargeRule } from './charge.js';

// ⚠️ 12 v1.3 CR-1 – CR-6 (§11 task 3)
const CR5: DeliveryChargeRule[] = [
  { area_id: 'A', min_amount_minor: null, max_amount_minor: null, charge_minor: 15_000 },
  { area_id: null, min_amount_minor: null, max_amount_minor: 150_000, charge_minor: 10_000 },
  { area_id: null, min_amount_minor: 150_000, max_amount_minor: null, charge_minor: 0 },
];

describe('[12 CR-1 – CR-6] deliveryCharge', () => {
  it('[CR-5] A 2 000 → 150; B 1 200 → 100; B 1 500 → 0 (min inclusive, max exclusive)', () => {
    expect(deliveryCharge(CR5, 5_000, 'A', 200_000)).toBe(15_000);
    expect(deliveryCharge(CR5, 5_000, 'B', 120_000)).toBe(10_000);
    expect(deliveryCharge(CR5, 5_000, 'B', 150_000)).toBe(0);
    expect(deliveryCharge(CR5, 5_000, 'B', 149_999)).toBe(10_000);
  });

  it('[CR-2] first match wins; no match → the default; no rules → the default; a null area matches only an any-area rule', () => {
    expect(deliveryCharge([{ area_id: null, min_amount_minor: 0, max_amount_minor: null, charge_minor: 7 }, { area_id: null, min_amount_minor: 0, max_amount_minor: null, charge_minor: 9 }], 0, 'A', 1)).toBe(7);
    expect(deliveryCharge([{ area_id: 'A', min_amount_minor: 1_000, max_amount_minor: null, charge_minor: 7 }], 300, 'A', 999)).toBe(300);
    expect(deliveryCharge([], 0, 'A', 100)).toBe(0);
    expect(deliveryCharge([{ area_id: 'A', min_amount_minor: null, max_amount_minor: null, charge_minor: 7 }], 4, null, 100)).toBe(4);
  });
});
