import { afterEach, describe, expect, it } from 'vitest';
import { setLanguage } from '../../i18n';
import { alertText, titleText } from './labels';
import { view } from './test-fakes';

// ⚠️ 05 v1.0.52 QA4-2 (R4-8; docs/reviews/05-desk-qa4.md): Imran's phone showed the Rs 50,000 cash-to-safe request as
// "Petty cash · Rs 50,000" with no drawer amount, so he approved it. A drop card reads "Cash to safe", the amount and
// the drawer's expected cash when asked; who asked stays the card's own line.

afterEach(() => setLanguage('en'));

const d = { table_code: null, point_code: null, requester_name: 'Sana' };
const drop = (details: Record<string, unknown>) =>
  view({ alert_id: 'AD1', kind: 'petty_cash', lock: { ...d, kind_label_key: 'alert.petty_cash.lock' }, card: { ...d, device_name: null, kind_label_key: 'alert.petty_cash.card', details } });

describe('[05 v1.0.52 QA4-2 R4-8] the cash-to-safe approval card', () => {
  it('QA: Rs 20,000 asked, drawer Rs 20,550 → "Cash to safe · Rs 20,000 · drawer has Rs 20,550", never "Petty cash"', () => {
    const v = drop({ amount: 2_000_000, reason: 'drop', expected_minor: 2_055_000 });
    expect(alertText(v)).toBe('Cash to safe · Sana · Rs 20,000 · Drawer has Rs 20,550') // ⚠️ 05 v1.0.59 QA7-12 (R7-12): + who asks;
    expect(titleText(v)).toBe('Cash to safe · Sana · Rs 20,000 · Drawer has Rs 20,550') // ⚠️ 05 v1.0.59 QA7-12 (R7-12): + who asks;
    expect(alertText(v)).not.toContain('Petty cash');
  });
  it('[05 v1.0.62 QA9-14 R9-14] more than the drawer holds: the card warns before the PIN', () => {
    const v = drop({ amount: 5_000_000, reason: 'drop', expected_minor: 2_055_000 });
    expect(alertText(v)).toBe('Cash to safe · Sana · Rs 50,000 · Drawer has Rs 20,550 · More than the drawer holds — it will be refused');
    expect(alertText(drop({ amount: 2_000_000, reason: 'drop', expected_minor: 2_055_000 }))).not.toContain('More than');
  });
  it('an old request without the drawer amount still reads "Cash to safe · Rs 50,000"', () => {
    expect(alertText(drop({ amount: 5_000_000, reason: 'drop' }))).toBe('Cash to safe · Sana · Rs 50,000') // ⚠️ 05 v1.0.59 QA7-12;
  });
  it('Urdu: سیف میں نقد, money LTR digits', () => {
    setLanguage('ur');
    const s = alertText(drop({ amount: 2_000_000, reason: 'drop', expected_minor: 2_055_000 }));
    expect(s).toContain('سیف میں نقد');
    expect(s).toContain('20,550');
  });
});
