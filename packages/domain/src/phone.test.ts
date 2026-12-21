import { describe, expect, it } from 'vitest';
import { parsePhone, phoneKey, phoneNationalDigits, phoneQueryMatches } from './phone.js';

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

// ⚠️ 13 v1.0 row Q-1 (02b v1.0.68): phoneKey and parsePhone moved into @pos/domain, one validator for 02b and 13.

describe('[13 v1.0 row Q-1, P-1] parsePhone and phoneKey', () => {
  it('parsePhone keeps digits of a 10–13 digit number written with +, spaces or dashes; anything else is null', () => {
    expect(parsePhone('0300-123 4567')).toBe('03001234567');
    expect(parsePhone('+92 300 1234567')).toBe('923001234567');
    expect(parsePhone('3001234567')).toBe('3001234567');
    expect(parsePhone('030012')).toBeNull(); // 6 digits
    expect(parsePhone('03001234567890')).toBeNull(); // 14 digits
    expect(parsePhone('0300 12x4567')).toBeNull(); // a letter
    expect(parsePhone('')).toBeNull();
  });

  it('phoneKey: rules 1–4, 3a, 3b give one key for every way of typing a Pakistani mobile', () => {
    for (const typed of ['03001234567', '923001234567', '9203001234567', '3001234567']) expect(phoneKey(typed), typed).toBe('923001234567');
    expect(phoneKey('0421234567')).toBe('0421234567'); // rule 4: 10 digits not starting with 3
  });
});
