import { afterEach, describe, expect, it } from 'vitest';
import { setLanguage } from './index';
import { billLabel, tokenLabel, withTokenLabels } from './token-label';

// ⚠️ 05 v1.0.55 QA5-18 (R5-18): "Token 7" everywhere, one helper
describe('[05 v1.0.55 QA5-18 R5-18] token label helper', () => {
  afterEach(() => setLanguage('en'));
  it('a token number reads "Token 7"', () => {
    expect(tokenLabel(7)).toBe('Token 7');
    expect(tokenLabel('#7')).toBe('Token 7');
  });
  it('the hub identifier "#7" (and an older day\'s) reads "Token 7"; tables, names and plates as they are', () => {
    expect(billLabel('#7')).toBe('Token 7');
    expect(billLabel('#7 2026-11-30')).toBe('Token 7 2026-11-30');
    expect(billLabel('T4 + T5')).toBe('T4 + T5');
    expect(billLabel('Family 2')).toBe('Family 2');
    expect(billLabel('')).toBeNull();
    expect(billLabel(null)).toBeNull();
  });
  it('every "#7" inside a hub text is named', () => {
    expect(withTokenLabels('Running late · #7 · Chai')).toBe('Running late · Token 7 · Chai');
    expect(withTokenLabels('#14 (addition)')).toBe('Token 14 (addition)');
    expect(withTokenLabels('Order QAS#12 kept')).toBe('Order QAS#12 kept');
  });
  it('Urdu: "ٹوکن 7"', () => {
    setLanguage('ur');
    expect(billLabel('#7')).toBe('ٹوکن 7');
  });
});
