import { ErrorCatalogue } from '@pos/domain';
import { describe, expect, it } from 'vitest';
import { en } from './en';
import { ur } from './ur';

// ⚠️ 14 v0.3: every error code the suppliers return has its English and Urdu text.
const CODES = Object.keys(ErrorCatalogue).filter((c) => c.startsWith('SUPPLIER_') || c.startsWith('PURCHASE_')); // ⚠️ + 15 v0.3 §7

describe('[14 v0.3] supplier error strings', () => {
  it('covers the whole block (sanity)', () => {
    expect(CODES).toHaveLength(15); // ⚠️ 15 v0.3 O-23: + PURCHASE_ORDER_OPEN
  });
  it.each(CODES)('%s has en and ur text', (code) => {
    const key = `errors.${code}` as keyof typeof en;
    expect(en[key], `en ${code}`).toEqual(expect.any(String));
    expect(ur[key], `ur ${code}`).toEqual(expect.any(String));
  });
});
