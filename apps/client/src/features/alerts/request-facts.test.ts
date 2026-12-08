import { afterEach, describe, expect, it } from 'vitest';
import { setLanguage } from '../../i18n';
import { factsLine, factsOf } from './request-facts';

// ⚠️ 05 v1.0.65 QA10-3 / QA10-4 (R10-3, R10-4): THE request facts line — the phone, the inbox, the answer sheet and
// Manager home all print this text (the Money trail's own difference words)
afterEach(() => setLanguage('en'));

describe('[05 v1.0.65 QA10-3] a cash difference: Extra / Short + amount + reason + note', () => {
  it('Extra Rs 62 · Don’t know · Recounted', () => {
    const f = factsOf('shift_variance', { alert_id: 'V', kind: 'shift_variance', reason_code: 'unknown', note: 'Recounted' });
    expect(factsLine('shift_variance', 6_200, f)).toBe('Extra Rs 62 · Don’t know · Recounted');
  });
  it('Short Rs 33 (never "−Rs 33"), before the facts are read', () => {
    expect(factsLine('shift_variance', -3_300, null)).toBe('Short Rs 33');
  });
});

describe('[05 v1.0.65 QA10-4] a return / a reopen names the payment method', () => {
  it('Paid by Card · HBL', () => {
    const f = factsOf('reopen_bill', { alert_id: 'R', kind: 'reopen_bill', reason_code: null, note: null, paid_by: [{ mode_id: 'card_hbl', mode_name: 'HBL', mode_kind: 'card', wallet: null }] });
    expect(factsLine('reopen_bill', 120_000, f)).toBe('Paid by Card · HBL');
  });
});
