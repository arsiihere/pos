import { describe, expect, it } from 'vitest';
import { LockLines } from '../kds/sound/TapForSound';
import { billChip, lockText, tableLabel } from './labels';
import { stripCountRows } from './DeskStrip';
import type { AlertRow } from './store';
import { view } from './test-fakes';
import { mount } from '../../../test/dom';

// ⚠️ 05 v1.0.55 (docs/reviews/05-desk-qa5.md): R5-12 the strip showed 16 / 14 / 16 with 2 requests open (it counted
// kitchen alerts); R5-47 the bell stayed at 1 – 2 after every request was answered; R5-25 the kitchen screen showed
// the discount and void requests; R5-42 "Running late" with no table; R5-18 "#7".

const row = (o: Partial<AlertRow> & { alert_id: string }): AlertRow =>
  ({ ...view(o), seen_by_me: false, from_business_day: null, moved_to_name: null, for_staff_name: null, state: 'open', close_reason: null, decision: null, by_name: null, ...o }) as AlertRow;

const kitchen = [
  row({ alert_id: 'K1', kind: 'slip_warning', family: 'action' }),
  row({ alert_id: 'K2', kind: 'ready_to_serve', family: 'action' }),
  row({ alert_id: 'K3', kind: 'station_overload', family: 'urgent' }),
  row({ alert_id: 'K4', kind: 'print_failed', family: 'urgent' }),
];

describe('[05 v1.0.55 QA5-12 R5-12, R5-47] the strip and the bell count open manager requests only', () => {
  it('QA: 2 requests open + kitchen alerts (seen or not) → "2"; both answered → 0', () => {
    const reqs = [row({ alert_id: 'R1', kind: 'discount', family: 'action' }), row({ alert_id: 'R2', kind: 'void_approval', family: 'urgent', seen_by_me: true })];
    expect(stripCountRows([...kitchen, ...reqs]).map((r) => r.alert_id)).toEqual(['R1', 'R2']);
    const answered = [...kitchen, ...reqs.map((r) => ({ ...r, state: 'closed' as const })), row({ alert_id: 'N1', kind: 'request_result', family: 'info' })];
    expect(stripCountRows(answered)).toEqual([]);
  });
});

describe('[05 v1.0.55 QA5-25 R5-25] the kitchen screen never shows a manager request', () => {
  it('a discount and a void request are not among its lock lines; a kitchen alert is', () => {
    const rows = [row({ alert_id: 'R1', kind: 'discount', family: 'action', lock: { kind_label_key: 'alert.discount.lock', table_code: '12', point_code: null, requester_name: 'Sana', device_name: null } }), row({ alert_id: 'R2', kind: 'void_approval', family: 'urgent' }), kitchen[0]!];
    const m = mount();
    m.render(<LockLines rows={rows} utcOffsetMs={0} nowMs={0} />);
    expect(m.container.querySelectorAll('.lockp__r')).toHaveLength(1);
    expect(m.text()).not.toContain(lockText(rows[0]!));
    m.unmount();
  });
});

describe('[05 v1.0.55 QA5-42 R5-42, QA5-18 R5-18] "Running late" names its token', () => {
  it('the hub\'s "#7" table code reads "Token 7"; a car number as it is; a table "T12"', () => {
    expect(tableLabel('#7')).toBe('Token 7');
    expect(tableLabel('LEA 4471')).toBe('LEA 4471');
    expect(tableLabel('12')).toBe('T12');
    const d = { kind_label_key: 'alert.slip_warning.card', table_code: '#7', point_code: null, requester_name: null, device_name: null };
    expect(billChip(d)).toBe('Token 7');
  });
});
