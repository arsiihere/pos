import { afterEach, describe, expect, it } from 'vitest';
import { setLanguage } from './index';
import { shownId } from '../features/desk/Rail';
import { billLabel, carriedTag, deliveryLabel, tokenLabel, withShortDate, withTokenLabels } from './token-label';

// ⚠️ 05 v1.0.55 QA5-18 (R5-18): "Token 7" everywhere, one helper
describe('[05 v1.0.55 QA5-18 R5-18] token label helper', () => {
  afterEach(() => setLanguage('en'));
  it('a token number reads "Token 7"', () => {
    expect(tokenLabel(7)).toBe('Token 7');
    expect(tokenLabel('#7')).toBe('Token 7');
  });
  it('the hub identifier "#7" (and an older day\'s) reads "Token 7"; tables, names and plates as they are', () => {
    expect(billLabel('#7')).toBe('Token 7');
    // ⚠️ Changed by 05 v1.0.84 QA22-10: an earlier day's token names its day, never a raw ISO date
    expect(billLabel('#7 2026-11-30')).toBe('Token 7 · 30 Nov');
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
  it('[05 v1.0.84 QA22-10] no raw ISO date: "Token 2 · 11 Dec" in a label, a hub text and a plate; Urdu month names', () => {
    expect(billLabel('#2 2026-12-11')).toBe('Token 2 · 11 Dec');
    expect(billLabel('PARKING LEA-123 2026-12-01')).toBe('PARKING LEA-123 · 1 Dec');
    expect(withTokenLabels('Wallet to verify · #2 2026-12-11 · Raast')).toBe('Wallet to verify · Token 2 · 11 Dec · Raast');
    expect(withTokenLabels('#2 2026-12-11')).toBe('Token 2 · 11 Dec');
    for (const s of [billLabel('#2 2026-12-11')!, withTokenLabels('Return · #2 2026-12-11')]) expect(s).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    setLanguage('ur');
    expect(billLabel('#2 2026-12-11')).toBe('ٹوکن 2 · 11 دسمبر');
  });
  it('[08e QA P9-64] the kitchen\'s "#2 7 Mar" (Ready to serve): the day stands apart from the number, never "2 7"; a delivery too', () => {
    expect(billLabel('#2 7 Mar')).toBe('Token 2 · 7 Mar');
    expect(billLabel('D12 10 Nov')).toBe('D12 · 10 Nov');
    expect(billLabel('Family 2 May')).toBe('Family 2 May'); // a table's own name stays
    setLanguage('ur');
    expect(billLabel('#2 7 Mar')).toBe('ٹوکن 2 · 7 مارچ');
    expect(billLabel('#12 10 Nov')).toBe('ٹوکن 12 · 10 نومبر');
  });
  it('Urdu: "ٹوکن 7"', () => {
    setLanguage('ur');
    expect(billLabel('#7')).toBe('ٹوکن 7');
  });

  it('[05 v1.0.84 QA22-10] the screens that show the identifier as it is: "#2 · 11 Dec" (bill, open bills, day close); the counter "2 · 11 Dec"', () => {
    expect(withShortDate('#2 2026-12-11')).toBe('#2 · 11 Dec');
    expect(withShortDate('T7')).toBe('T7');
    expect(shownId('#2 2026-12-11')).toBe('2 · 11 Dec');
    expect(shownId('#2')).toBe('2');
    // 08e QA P9-65: with what the notice names behind it (an item, the customer)
    expect(billLabel('#2 8 Mar · Chicken tikka')).toBe('Token 2 · 8 Mar · Chicken tikka');
    expect(billLabel('#2 · Ali')).toBe('Token 2 · Ali');
  });
});

describe('[12 v1.3 ID-1] deliveryLabel', () => {
  it('a delivery order reads D12 in every language', () => {
    expect(deliveryLabel(12)).toBe('D12');
    expect(deliveryLabel('D7')).toBe('D7');
  });
});

// ⚠️ 12 v1.6 (QA, owner D-28, R3-15): a delivery carried from an earlier business day says "Carried" on its tag,
// whatever the date (several business days can share one calendar date); today's delivery shows as it is
describe('[12 v1.6 D-28 R3-15] carriedTag', () => {
  afterEach(() => setLanguage('en'));
  it('a carried delivery "D1 2026-12-21" reads "D1 · Carried · 21 Dec"; today\'s "D1" as it is', () => {
    expect(carriedTag('D1 2026-12-21')).toBe('D1 · Carried · 21 Dec');
    expect(carriedTag('D12')).toBe('D12');
    expect(carriedTag('D3 2026-12-01')).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });
  it('Urdu: "D1 · پچھلے دن سے · 21 دسمبر"', () => {
    setLanguage('ur');
    expect(carriedTag('D1 2026-12-21')).toBe('D1 · پچھلے دن سے · 21 دسمبر');
  });
  it('the desk rail\'s delivery badge "DELIVERY D1 2026-12-21" reads "D1 · Carried · 21 Dec"; a token keeps "2 · 11 Dec"', () => {
    expect(shownId('DELIVERY D1 2026-12-21')).toBe('D1 · Carried · 21 Dec');
    expect(shownId('DELIVERY D1')).toBe('D1');
    expect(shownId('#2 2026-12-11')).toBe('2 · 11 Dec');
  });
});
