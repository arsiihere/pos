import { describe, expect, it } from 'vitest';
import { en } from '../../i18n/en';
import { ur } from '../../i18n/ur';
import { timeText } from '../alerts/labels';
import { BILLING_KEYS_05_44, billingErrorKey, paidElsewhereText } from './errors';

// ⚠️ 05 v1.0.44 DB-39 (owner 2026-11-29 DESK-BUILD fix 2, item 2): the paid-elsewhere refusal (`409 BILL_NOT_OPEN` from
// AddPayment / CloseSplit) names who closed the bill, when and on which device.
describe('[05 v1.0.44 DB-39] paid elsewhere: who / when / device', () => {
  const at = Date.UTC(2026, 10, 29, 9, 41);
  const offset = 5 * 3_600_000;
  const details = { bill_id: 'B1', state: 'closed', by_staff_name: 'Sana', at, device_name: 'Counter kiosk' };

  it('the refusal with a closer reads "{name} paid this at {time} on {device}", filled', () => {
    expect(en['errors.BILL_NOT_OPEN_paid_by']).toBe('{name} paid this at {time} on {device}');
    expect(billingErrorKey('BILL_NOT_OPEN', details)).toBe('errors.BILL_NOT_OPEN_paid_by');
    expect(paidElsewhereText(details, offset)).toBe(`Sana paid this at ${timeText(at, offset)} on Counter kiosk`);
  });

  it('no closer known (older hub, absorbed bill, unknown device) → the plain "already closed" text; a cancelled order keeps its own', () => {
    expect(billingErrorKey('BILL_NOT_OPEN', { bill_id: 'B1', state: 'closed' })).toBe('errors.BILL_NOT_OPEN');
    expect(billingErrorKey('BILL_NOT_OPEN', { ...details, by_staff_name: null, at: null, device_name: null, state: 'absorbed' })).toBe('errors.BILL_NOT_OPEN');
    expect(billingErrorKey('BILL_NOT_OPEN', { ...details, device_name: null })).toBe('errors.BILL_NOT_OPEN');
    expect(paidElsewhereText({ ...details, device_name: null }, offset)).toBeNull();
    expect(billingErrorKey('BILL_NOT_OPEN', { bill_id: null, state: 'cancelled' })).toBe('errors.BILL_NOT_OPEN_cancelled');
  });

  it('the key is in en and ur (draft), with the same placeholders', () => {
    const holes = (text: string) => [...text.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort().join();
    for (const key of BILLING_KEYS_05_44) {
      const e = (en as Record<string, string>)[key];
      const u = (ur as Record<string, string | undefined>)[key];
      expect(e, key).toBeTruthy();
      expect(u, key).toBeTruthy();
      expect(holes(u!), key).toBe(holes(e!));
    }
  });
});
