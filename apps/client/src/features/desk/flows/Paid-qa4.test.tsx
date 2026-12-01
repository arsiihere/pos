import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../../test/dom';
import { setLanguage } from '../../../i18n';
import type { DeskTodayRow } from '../data/types';
import { PaidList } from './Paid';

// ⚠️ 05 v1.0.52 QA4-17 (R4-17; docs/reviews/05-desk-qa4.md): the Paid list — the header said "PAID TODAY 18" while the
// tab said 17; T4 + T5's three invoices (QAS000019–21) showed as one cut-off "QAS000…" row; Token 4 (not received) was
// not marked; part-paid T11 read "Reopened" although it was never reopened.

let m: Mounted;
beforeEach(() => void (m = mount()));
afterEach(() => {
  m.unmount();
  setLanguage('en');
});

const row = (o: Partial<DeskTodayRow> & { bill_id: string; identifier: string }): DeskTodayRow =>
  ({ seating_id: null, order_id: null, state: 'paid', order_type: 'dine_in', table_name: null, token: null, plate: null, customer_first_name: null, phone_last4: null, opened_at: 0, closed_at: 0, total_minor: 100_000, paid_minor: 100_000, net_minor: 100_000, methods: [{ mode_id: 'cash', name: 'Cash', amount_minor: 100_000 }], invoices: [{ invoice_id: `i-${o.bill_id}`, invoice_ref: `INV-${o.bill_id}`, fiscal_number: null, split_no: 1 }], taken_by_name: 'Sana', reopen_count: 0, reprint_count: 0, returned_minor: 0, ...o }) as DeskTodayRow;

describe('[05 v1.0.52 QA4-17 R4-17] the Paid list', () => {
  it('QA: header = the tab\'s count (17); T4 + T5 one row per invoice (QAS000019, 20, 21); Token 4 "Not received"; T11 part-paid never "Reopened"', async () => {
    const rows = [
      row({ bill_id: 'b45', identifier: 'T4+T5', invoices: [19, 20, 21].map((n, i) => ({ invoice_id: `q${n}`, invoice_ref: `QAS0000${n}`, fiscal_number: null, split_no: i + 1 })) }),
      row({ bill_id: 'b4', identifier: '#4', order_type: 'takeaway', not_received_minor: 108_000 }),
      row({ bill_id: 'b11', identifier: 'T11', state: 'open', reopen_count: 0 }),
    ];
    m.render(<PaidList rows={rows} q="" count={17} selId={null} reopenedIds={new Set()} clock={() => '2:04 PM'} onPick={() => undefined} />);
    await flush(2);
    expect(m.container.querySelector('.tk-sec')!.textContent).toBe('Paid · my shift17'); // ⚠️ 05 v1.0.55 QA5-19 (R5-19)
    const refs = [...m.container.querySelectorAll('[data-paid-row] .dk-u2-inv')].map((x) => x.textContent);
    expect(refs).toEqual(['QAS000019', 'QAS000020', 'QAS000021', 'INV-b4', 'INV-b11']);
    const t4 = [...m.container.querySelectorAll<HTMLElement>('[data-paid-row="b4"]')];
    expect(t4[0]!.textContent).toContain('Not received');
    const t11 = m.container.querySelector<HTMLElement>('[data-paid-row="b11"]')!;
    expect(t11.textContent).not.toContain('Reopened');
  });
});
