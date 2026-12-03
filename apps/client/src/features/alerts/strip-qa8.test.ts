import { describe, expect, it } from 'vitest';
import { deskStripRows, readyToServe } from './DeskStrip';
import { inboxSections } from './Inbox';
import type { AlertRow } from './store';

// ⚠️ 05 v1.0.61 QA8-13 (R8-13): "Ready to serve" never lists a paid bill — ONE rule (`readyToServe`) for the desk strip
// and the counter's inbox; a tablet's inbox (no to-pay list given) lists every Ready card as before.

const row = (o: Partial<AlertRow>): AlertRow =>
  ({ alert_id: 'X', kind: 'ready_to_serve', family: 'action', state: 'open', raised_at: 1, seen_by_me: false, for_staff_name: null, target: null, ...o }) as AlertRow;

describe('[05 v1.0.61 QA8-13 R8-13] Ready to serve: one rule for the strip and the inbox', () => {
  const paid = row({ alert_id: 'K1', target: { type: 'order', order_id: 'O_PAID' } } as Partial<AlertRow>);
  const toPay = row({ alert_id: 'K2', target: { type: 'table', table_id: 'T4', seating_id: 'S4' } } as Partial<AlertRow>);
  const other = row({ alert_id: 'D1', kind: 'discount' });
  const pay = new Set(['S4']);

  it('readyToServe: a paid bill no; a bill to pay yes; no list yet → none; other kinds pass', () => {
    expect(readyToServe(paid, pay)).toBe(false);
    expect(readyToServe(toPay, pay)).toBe(true);
    expect(readyToServe(toPay, null)).toBe(false);
    expect(readyToServe(other, null)).toBe(true);
  });

  it('the counter inbox and the strip agree; a tablet inbox (no list) keeps every Ready card', () => {
    const ids = (rs: AlertRow[]) => rs.map((r) => r.alert_id).sort();
    expect(ids(inboxSections([paid, toPay, other], pay).open)).toEqual(['D1', 'K2']);
    expect(ids(deskStripRows([paid, toPay], pay))).toEqual(['K2']);
    expect(ids(inboxSections([paid, toPay, other], null).open)).toEqual(['D1']);
    expect(ids(inboxSections([paid, toPay, other]).open)).toEqual(['D1', 'K1', 'K2']);
  });
});
