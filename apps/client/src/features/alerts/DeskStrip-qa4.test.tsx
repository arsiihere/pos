import { describe, expect, it } from 'vitest';
import { billChip } from './labels';
import { stripCountRows } from './DeskStrip';
import type { AlertRow } from './store';
import { view } from './test-fakes';

// ⚠️ 05 v1.0.52 QA4-11 (R4-11; docs/reviews/05-desk-qa4.md): the strip climbed from 16 to 21 while 0–2 requests were
// real, and went UP with every approval (each answer sends the requester a `request_result` notice). It counts OPEN
// REQUESTS only. QA4-19 (R4-19, R3-29): a token's chip reads "Token 7", never "#7".

const row = (o: Partial<AlertRow> & { alert_id: string }): AlertRow =>
  ({ ...view(o), seen_by_me: false, from_business_day: null, moved_to_name: null, for_staff_name: null, state: 'open', close_reason: null, decision: null, by_name: null, ...o }) as AlertRow;

describe('[05 v1.0.52 QA4-11 R4-11] the strip counts open requests only', () => {
  it('QA: 2 real requests + 3 approval notices + a running-late FYI → "2"; one approved → "1" (never up)', () => {
    const rows = [
      row({ alert_id: 'R1', kind: 'discount', family: 'action', answers: ['approve', 'reject'] }),
      row({ alert_id: 'R2', kind: 'void_approval', family: 'urgent', answers: ['approve', 'reject'] }),
      row({ alert_id: 'N1', kind: 'request_result', family: 'info' }),
      row({ alert_id: 'N2', kind: 'request_result', family: 'info' }),
      row({ alert_id: 'N3', kind: 'request_result', family: 'info' }),
      row({ alert_id: 'L1', kind: 'running_late', family: 'info' }),
    ];
    expect(stripCountRows(rows).map((r) => r.alert_id)).toEqual(['R1', 'R2']);
    const after = [...rows.map((r) => (r.alert_id === 'R1' ? { ...r, state: 'closed' as const } : r)), row({ alert_id: 'N4', kind: 'request_result', family: 'info' })];
    expect(stripCountRows(after).map((r) => r.alert_id)).toEqual(['R2']);
  });
});

describe('[05 v1.0.52 QA4-19 R4-19, R3-29] a token is "Token 7"', () => {
  it('a takeaway request card\'s chip (no table) reads "Token 7", never "#7"; a table stays "T12"', () => {
    const d = { kind_label_key: 'alert.discount.card', table_code: null, point_code: null, requester_name: 'Sana', device_name: null };
    expect(billChip({ ...d, details: { identifier: '#7' } })).toBe('Token 7');
    expect(billChip({ ...d, table_code: '12', details: { identifier: 'T12' } })).toBe('T12');
  });
});
