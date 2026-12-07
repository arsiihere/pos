import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../../test/dom';
import { setLanguage } from '../../../i18n';
import type { DeskTodayRow } from '../data/types';
import { PaidList, PaidPanel } from './Paid';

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

// ⚠️ 05 v1.0.54 QA5-4 (R5-4, R5-43): QA's T9 split — QAS000015 (Sana, Card · HBL Rs 369) showed as "Ali · Rs 777";
// QAS000014 was rewritten to "8:01 PM · Rs 2,168" (it was Rs 1,535 at 7:15). Each row is its invoice.
describe('[05 v1.0.54 QA5-4 R5-4 R5-43] each Paid row is its invoice: payer, amount, time, methods', () => {
  it('T9: QAS000015 "7:35 PM · Sana" Rs 369 Card · HBL; QAS000016 "7:36 PM · Ali" Rs 408 Cash', async () => {
    const at = (h: number, mm: number) => h * 60 + mm;
    const rows = [
      row({
        bill_id: 'b9',
        identifier: 'T9',
        taken_by_name: 'Ali',
        closed_at: at(19, 36),
        methods: [{ mode_id: 'card_hbl', name: 'Card · HBL', amount_minor: 36_900 }, { mode_id: 'cash', name: 'Cash', amount_minor: 40_800 }],
        invoices: [
          { invoice_id: 'q15', invoice_ref: 'QAS000015', fiscal_number: null, split_no: 1, total_minor: 36_900, paid_at: at(19, 35), paid_by_name: 'Sana', methods: [{ mode_id: 'card_hbl', name: 'Card · HBL' }], mine: true },
          { invoice_id: 'q16', invoice_ref: 'QAS000016', fiscal_number: null, split_no: 2, total_minor: 40_800, paid_at: at(19, 36), paid_by_name: 'Ali', methods: [{ mode_id: 'cash', name: 'Cash' }], mine: false },
        ],
      }),
    ];
    m.render(<PaidList rows={rows} q="" count={1} selId={null} reopenedIds={new Set()} clock={(x) => `${Math.floor(x / 60) - 12}:${String(x % 60).padStart(2, '0')} PM`} onPick={() => undefined} />);
    await flush(2);
    const r = [...m.container.querySelectorAll<HTMLElement>('[data-paid-row="b9"]')];
    expect(r.map((x) => x.querySelector('.dk-row__m small')!.textContent)).toEqual(['7:35 PM · Sana', '7:36 PM · Ali']);
    expect(r.map((x) => x.querySelector('.dk-row__r .money')!.textContent)).toEqual(['Rs 369', 'Rs 408']);
    expect(r[0]!.textContent).toContain('Card · HBL');
    expect(r[0]!.textContent).not.toContain('Cash');
    expect(r[1]!.textContent).not.toContain('Card');
  });
});

// ⚠️ 05 v1.0.71 QA13-17 (MINOR): QAS000003, returned in full, still said "Paid · Rs 2,010" and offered "Return an item".
describe('[05 v1.0.71 QA13-17] a fully refunded bill reads "Refunded · net Rs 0" and offers no Return', () => {
  const bill = (credit: number) =>
    ({
      splits: [{ state: 'closed', invoice: null, payments: [{ payment_id: 'p1', direction: 'in', mode_id: 'cash', mode_name: 'Cash', amount_minor: 201_000, tendered_minor: null, change_minor: 0 }, { payment_id: 'p2', direction: 'out', mode_id: 'cash', mode_name: 'Cash', amount_minor: credit, tendered_minor: null, change_minor: 0 }] }],
      prints: [],
      returns: [{ return_id: 'r1', credit_invoice_ref: 'QAC000001', credit_minor: credit }],
      lines: [],
    }) as never;
  const draw = (credit: number) =>
    m.render(
      <PaidPanel
        bill={bill(credit)}
        row={row({ bill_id: 'b3', identifier: 'T3', total_minor: 201_000, paid_minor: 201_000 - credit, net_minor: 201_000 - credit, returned_minor: credit, invoices: [{ invoice_id: 'i3', invoice_ref: 'QAS000003', fiscal_number: null, split_no: 1 }] })}
        clock={() => '1:00 AM'}
        onReprint={() => undefined}
        onReturn={() => undefined}
        onReopen={() => undefined}
        onScreen={null}
        offline={false}
      />,
    );
  it('returned in full: the hero says "Refunded · net Rs 0"; no "Return an item"', async () => {
    draw(201_000);
    await flush(2);
    expect(m.container.querySelector('.dk-done__hero')!.textContent).toBe('Refunded · net Rs 0');
    expect(m.container.textContent).not.toContain('Return an item');
  });
  it('a part return keeps "Paid" and Return', async () => {
    draw(54_800);
    await flush(2);
    expect(m.container.querySelector('.dk-done__hero')!.textContent).not.toContain('Refunded');
    expect(m.container.textContent).toContain('Return an item');
  });
});
