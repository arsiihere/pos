import { describe, expect, it } from 'vitest';
import { setLanguage } from '../../i18n';
import type { AuditEntryView } from './api';
import { entryReasonText, entryActionText, targetOf } from './labels';

// 21 R-24, 04 v1.0.20 CO-3: the log line of a changed order.
const row = (log: object, more: object = {}) => ({ action: 'order_changed', reason: null, detail_json: JSON.stringify({ guest_has_not: [], settings: [], ...log }), changed_items: [{ name: 'Roghni Naan', units: 2, sale_unit: 'piece', quantity: 2 }], first_taken_by: 'Hamza', ...more }) as unknown as AuditEntryView;

describe('[21 R-24] the log line of a changed order', () => {
  it('a whole table becomes a token: where from, where to, the dishes, old and new total, who took it first', () => {
    setLanguage('en');
    const e = row({ from: { order_type: 'dine_in', label: 'T7', old_minor: 320_000, new_minor: 0 }, to: { order_type: 'takeaway', label: '#12', old_minor: null, new_minor: 300_000 } });
    expect(entryActionText(e, {})).toBe('Order changed');
    expect(targetOf(e)).toEqual({ table: null, text: 'T7 → Token 12 · 2 × Roghni Naan' });
    expect(entryReasonText(e)).toMatch(/^Rs\s?3,200 → Rs\s?3,000 · Order first taken by Hamza$/);
  });

  it('a dish goes to a car that has a bill: both totals, the settings, the answer about the guest', () => {
    setLanguage('en');
    const e = row({
      from: { order_type: 'dine_in', label: 'T7', old_minor: 320_000, new_minor: 100_000 },
      to: { order_type: 'parking', label: 'LEB 1234', old_minor: 50_000, new_minor: 250_000 },
      settings: ['started_staff_old', 'served_moves', 'one_from_a_newer_hub'],
      guest_has_not: ['L1'],
    }, { first_taken_by: null });
    expect(targetOf(e).text).toContain('T7 → Parking · LEB 1234');
    expect(entryReasonText(e)).toMatch(/^T7: Rs\s?3,200 → Rs\s?1,000 · Parking · LEB 1234: Rs\s?500 → Rs\s?2,500 · Staff chose the old price for started dishes · Served dishes went along \(setting\) · Staff said the guest does not have them yet$/);
  });
});
