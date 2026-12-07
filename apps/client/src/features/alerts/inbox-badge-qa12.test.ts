// ⚠️ 05 v1.0.70 QA12-12: the inbox badge counts what the inbox lists (QA: 7 on the badge, 1 item inside)
import { describe, expect, it } from 'vitest';
import { inboxSections, inboxUnseen } from './Inbox';
import type { AlertRow } from './store';
import { paidAtOf } from '../desk/flows/Paid';

const a = (alert_id: string, o: Partial<AlertRow> = {}) => ({ alert_id, kind: 'no_approver', family: 'info', state: 'open', seen_by_me: false, raised_at: Number(alert_id.slice(1)), for_staff_name: null, ...o }) as unknown as AlertRow;

describe('[05 v1.0.70 QA12-12] inbox badge = the real count', () => {
  it('7 "No one can approve" rows → the inbox lists 1, the badge says 1', () => {
    const rows = Array.from({ length: 7 }, (_, i) => a(`A${i + 1}`));
    const s = inboxSections(rows);
    expect(s.open.length + s.today.length).toBe(1);
    expect(inboxUnseen(rows)).toBe(1);
  });
  it('seen and closed rows are not counted', () => {
    expect(inboxUnseen([a('A1', { kind: 'x', seen_by_me: true }), a('A2', { kind: 'x', state: 'closed' } as Partial<AlertRow>), a('A3', { kind: 'x' })])).toBe(1);
  });
});

describe('[05 v1.0.70 QA12-12] one paid time everywhere', () => {
  it('the receipt\'s time (the latest invoice\'s paid time), else the bill\'s close', () => {
    const t1 = { closed_at: 1_000, invoices: [{ paid_at: 3_000 }, { paid_at: 2_000 }] } as never;
    expect(paidAtOf(t1)).toBe(3_000);
    expect(paidAtOf({ closed_at: 1_000, invoices: [] } as never)).toBe(1_000);
  });
});
