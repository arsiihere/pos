import { describe, expect, it } from 'vitest';
import { serviceChargeRateFor } from './billing.js';

// 12 v1.4 BL-7 (owner 12-Q32, H4-M2), test 44 (service-charge part): a delivery bill never opens with a rule service
// charge, whatever the branch's scope; the other order types keep 05 v1.0.67 SM-1.
describe('[12 v1.4 BL-7, test 44] serviceChargeRateFor on delivery', () => {
  it('returns 0 for delivery under every_bill, dine_in and off', () => {
    expect(serviceChargeRateFor({ on: true, rate_bp: 1000, scope: 'every_bill' }, 'delivery')).toBe(0);
    expect(serviceChargeRateFor({ on: true, rate_bp: 1000, scope: 'dine_in' }, 'delivery')).toBe(0);
    expect(serviceChargeRateFor({ on: false, rate_bp: 1000, scope: 'every_bill' }, 'delivery')).toBe(0);
  });

  it('keeps SM-1 for the other types', () => {
    expect(serviceChargeRateFor({ on: true, rate_bp: 1000, scope: 'every_bill' }, 'takeaway')).toBe(1000);
    expect(serviceChargeRateFor({ on: true, rate_bp: 1000, scope: 'dine_in' }, 'takeaway')).toBe(0);
    expect(serviceChargeRateFor({ on: true, rate_bp: 1000, scope: 'dine_in' }, 'dine_in')).toBe(1000);
  });
});
