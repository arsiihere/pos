import { ErrorCatalogue } from '@pos/domain';
import { describe, expect, it } from 'vitest';
import { en } from './en';
import { ur } from './ur';

// ⚠️ 12 v1.5 §9 (step-8 review F-m10): every error code 12 Delivery returns has its English and Urdu text, the reused
// PAYMENT_MODE_INVALID (#9 RepayRiderShort, S-4) included.
const DELIVERY_CODES = (() => {
  const keys = Object.keys(ErrorCatalogue);
  return keys.slice(keys.indexOf('DELIVERY_DISABLED'), keys.indexOf('RIDER_ON_TRIP') + 1);
})();

describe('[12 v1.5 §9] delivery error strings', () => {
  it('covers the whole 12 block (sanity) and PAYMENT_MODE_INVALID', () => {
    expect(DELIVERY_CODES).toContain('PAYMENT_MODE_INVALID');
    expect(DELIVERY_CODES.length).toBeGreaterThan(25);
  });
  it.each(DELIVERY_CODES)('%s has en and ur text', (code) => {
    const key = `errors.${code}` as keyof typeof en;
    expect(en[key], `en ${code}`).toEqual(expect.any(String));
    expect(ur[key], `ur ${code}`).toEqual(expect.any(String));
  });
});
