import { afterEach, describe, expect, it } from 'vitest';
import { setLanguage } from '../../i18n';
import type { AuditEntryView } from './api';
import { csvOf } from './export';
import { entryActionText, entryReasonText, targetOf } from './labels';

// 24 v0.3 T-11: "Taken back: 1 Karahi, T7, given out 8:02 to Bilal, back 8:14 by Ali", with who said OK.
const at = (h: number, m: number) => Date.UTC(2027, 0, 2, h, m);
const dish = (over: object = {}) => ({ name: 'Karahi', units: 1, sale_unit: 'piece', quantity: 1, given_at: at(20, 2), given_to: 'Bilal', ...over });
const row = (taken_back: unknown[]): AuditEntryView =>
  ({
    seq: 1, event_id: 'E1', recorded_at: at(20, 14), action: 'item_taken_back', actor_staff_id: 's1', approver_staff_id: 's2', method: null, device_id: 'd1', subject_type: 'order', subject_id: 'O1', order_id: 'O1',
    table_code: 'T7', table_id: 'T7', reason: null, outcome: null, amount_minor: null, detail_json: '{}', actor_name: 'Ali', approver_name: 'Imran', table_name: 'T7', taken_back,
  }) as unknown as AuditEntryView;
afterEach(() => setLanguage('en'));

describe('[24 T-11] a take-back in the activity log', () => {
  it('names the dish, the table, when it was given out and to whom', () => {
    const e = row([dish()]);
    expect(entryActionText(e, {})).toBe('Taken back');
    expect(targetOf(e)).toEqual({ table: 'T7', text: '1 × Karahi' });
    expect(entryReasonText(e, 0)).toBe('Given out 20:02 to Bilal');
  });

  it('several dishes: each once; the same time and person are said once; nobody named = the time alone', () => {
    const e = row([dish(), dish({ name: 'Naan', units: 4 }), dish({ name: 'Raita', given_at: at(20, 5), given_to: null })]);
    expect(targetOf(e).text).toBe('1 × Karahi, 4 × Naan, 1 × Raita');
    expect(entryReasonText(e, 0)).toBe('Given out 20:02 to Bilal, Given out 20:05');
  });

  it('an older hub sends no dishes: the row stands without them', () => {
    const e = row([]);
    expect([targetOf(e).text, entryReasonText(e, 0)]).toEqual([null, null]);
  });

  it('in Urdu, and in the file', () => {
    setLanguage('ur');
    expect(entryReasonText(row([dish()]), 0)).toContain('Bilal');
    expect(entryReasonText(row([dish()]), 0)).not.toContain('Given');
    setLanguage('en');
    const line = csvOf([row([dish()])], 0).split('\r\n')[1]!;
    expect(line).toBe('2027-01-02,20:14,Ali,Taken back,T7,1 × Karahi,,Given out 20:02 to Bilal,,,Imran,');
  });
});
