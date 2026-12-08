import { describe, expect, it } from 'vitest';
import { phoneNationalDigits, phoneQueryMatches } from './phone.js';

// 02b v1.0.36 DO-4 (owner 2026-11-29 DESK-BUILD, R9 / R2-5 / G-33): DO-1 (2)'s phone key, one rule for the takeaway
// queue and the hub's desk queries (05 v1.0.41 DB-11).
describe('[02b v1.0.36 DO-4] phoneNationalDigits', () => {
  it('keeps digits only and drops a leading +92, 92 (with ≥ 12 digits) or 0', () => {
    expect(phoneNationalDigits('+92 321 4449876')).toBe('3214449876');
    expect(phoneNationalDigits('923214449876')).toBe('3214449876');
    expect(phoneNationalDigits('0321-4449876')).toBe('3214449876');
    expect(phoneNationalDigits('3214449876')).toBe('3214449876');
    expect(phoneNationalDigits('9221')).toBe('9221');
    expect(phoneNationalDigits('')).toBe('');
  });
});

describe('[02b v1.0.36 DO-4] phoneQueryMatches', () => {
  const phone = { last4: '9876', national: '3214449876' };
  it('a query of ≥ 4 digits whose national number ends with last4 matches (last 4, local, +92)', () => {
    for (const q of ['9876', '49876', '4449876', '03214449876', '+923214449876', '+92 321 4449876', '923214449876']) expect(phoneQueryMatches(q, phone), q).toBe(true);
  });
  it('with the full number known, a query of ≥ 7 digits must be its suffix', () => {
    expect(phoneQueryMatches('03004449876', phone)).toBe(false);
    expect(phoneQueryMatches('03004449876', { last4: '9876' })).toBe(true);
  });
  it('1 – 3 digits are never a phone; another last 4 never matches', () => {
    expect(phoneQueryMatches('876', phone)).toBe(false);
    expect(phoneQueryMatches('321', phone)).toBe(false);
    expect(phoneQueryMatches('1234', phone)).toBe(false);
    expect(phoneQueryMatches('9876', { last4: '' })).toBe(false);
  });
});
