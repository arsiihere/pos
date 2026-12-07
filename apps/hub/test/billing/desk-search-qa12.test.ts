// ⚠️ 05 v1.0.70 QA12-5: a bill number search lists only that bill — "QAS000001" is not a phone query (its 6 digits
// ended every phone "…0001")
import { describe, expect, it } from 'vitest';
import { deskQueryMatches, type DeskSearchFields } from '../../src/billing/queries/desk-search.js';

const row = (o: Partial<DeskSearchFields>): DeskSearchFields => ({ refs: [], table_name: null, token: null, plate: null, customer_name: null, phone: null, total_minor: 0, ...o });

describe('[05 v1.0.70 QA12-5] desk search: a bill number is not a phone', () => {
  it('"QAS000001" finds its bill, never a token whose phone ends 0001', () => {
    expect(deskQueryMatches('QAS000001', row({ refs: ['QAS000001'] }), 2)).toBe(true);
    expect(deskQueryMatches('QAS000001', row({ refs: ['QAS000002'], token: 1, phone: '03000000001' }), 2)).toBe(false);
  });
  it('a phone query still finds the phone (digits, spaces, +, -)', () => {
    expect(deskQueryMatches('4567', row({ phone: '03001234567' }), 2)).toBe(true);
    expect(deskQueryMatches('0300-1234567', row({ phone: '03001234567' }), 2)).toBe(true);
    expect(deskQueryMatches('+92 300 1234567', row({ phone: '03001234567' }), 2)).toBe(true);
  });
  it('"T1" finds table T1', () => {
    expect(deskQueryMatches('T1', row({ table_name: 'T1' }), 2)).toBe(true);
  });
});
