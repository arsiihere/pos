import { describe, expect, it } from 'vitest';
import { deskStripRows, stripCountRows } from './DeskStrip';
import type { AlertRow } from './store';
import { view } from './test-fakes';

// ⚠️ 05 v1.0.59 QA7-14 (R7-14; docs/reviews/05-desk-qa7.md): the bell showed 1 with an empty list, and paid bills (LEB 118,
// LEA 4471, Token 8, Token 9) still showed "Ready to serve" on the desk strip. The number is the open requests the
// strip's sheet lists; a Ready card shows only while its bill is still to pay.

const row = (o: Partial<AlertRow> & { alert_id: string }): AlertRow =>
  ({ ...view(o), seen_by_me: false, from_business_day: null, moved_to_name: null, for_staff_name: null, state: 'open', close_reason: null, decision: null, by_name: null, ...o }) as AlertRow;

describe('[05 v1.0.59 QA7-14 R7-14] the desk strip is exact', () => {
  it('a SEEN open request stays in the list the number counts (never "1" with an empty list)', () => {
    const rows = [row({ alert_id: 'R1', kind: 'discount', family: 'action', seen_by_me: true }), row({ alert_id: 'L1', kind: 'running_late', family: 'info', seen_by_me: true })];
    const list = deskStripRows(rows, new Set());
    expect(list.map((r) => r.alert_id)).toEqual(['R1']);
    expect(stripCountRows(list)).toHaveLength(1);
  });

  it('a Ready card shows only while its bill is still to pay (takeaway / parking order, dine-in seating)', () => {
    const rows = [
      row({ alert_id: 'K8', kind: 'ready_to_serve', family: 'action', target: { type: 'order', order_id: 'O8' } }),
      row({ alert_id: 'K9', kind: 'ready_to_serve', family: 'action', target: { type: 'order', order_id: 'O9' } }),
      row({ alert_id: 'KT', kind: 'ready_to_serve', family: 'action', target: { type: 'table', table_id: 'T4', seating_id: 'S4' } }),
    ];
    expect(deskStripRows(rows, new Set(['O9', 'S4'])).map((r) => r.alert_id)).toEqual(['K9', 'KT']);
    expect(deskStripRows(rows, new Set()).map((r) => r.alert_id)).toEqual([]);
    // ⚠️ 05 v1.0.61 QA8-13 (R8-13): no desk list read yet → no Ready card (was: nothing hidden)
    expect(deskStripRows(rows, null).map((r) => r.alert_id)).toEqual([]);
  });

  it('closed rows, approval notices and "No one can approve" are never listed', () => {
    const rows = [row({ alert_id: 'R1', kind: 'discount', state: 'closed' }), row({ alert_id: 'N1', kind: 'request_result', family: 'info' }), row({ alert_id: 'A1', kind: 'no_approver', family: 'info' })];
    expect(deskStripRows(rows, null)).toEqual([]);
  });
});
