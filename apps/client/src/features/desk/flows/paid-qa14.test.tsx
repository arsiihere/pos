import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mount, type Mounted } from '../../../../test/dom';
import type { DeskBill, DeskTodayRow } from '../data/types';
import { PaidPanel, PaidRow } from './Paid';

// ⚠️ 05 v1.0.72 QA14-19 (MINOR): the refunded QAS000001 still read "Rs 1,158 · Cash" on the Paid list and its panel
// offered Reopen. A bill returned in full (the hub's net after returns is 0) reads "Refunded" at Rs 0 on its row, and
// the panel offers neither Return (QA13-17) nor Reopen.

let m: Mounted;
beforeEach(() => void (m = mount()));
afterEach(() => m.unmount());

const row = (over: Partial<DeskTodayRow> = {}): DeskTodayRow =>
  ({
    bill_id: 'B7',
    identifier: 'T7',
    order_type: 'dine_in',
    opened_at: 1_000,
    closed_at: 2_000,
    taken_by_name: 'Sana',
    methods: [{ mode_id: 'cash', name: 'Cash' }],
    invoices: [{ invoice_id: 'I1', invoice_ref: 'QAS000001', fiscal_number: null, split_no: 1, total_minor: 115_800, paid_at: 2_000, methods: [{ mode_id: 'cash', name: 'Cash' }], payers: [] }],
    total_minor: 115_800,
    paid_minor: 0,
    returned_minor: 115_800,
    net_minor: 0,
    reopen_count: 0,
    reprint_count: 0,
    ...over,
  }) as unknown as DeskTodayRow;
const bill = { splits: [], returns: [], prints: [] } as unknown as DeskBill;
const clock = () => '5:00 PM';

describe('[05 v1.0.72 QA14-19] a fully refunded bill on the Paid list', () => {
  it('its row reads "Refunded" at Rs 0, no method chip; a bill still kept reads its amount as before', () => {
    m.render(<PaidRow r={row()} sel={false} reopened={false} clock={clock} onPick={() => undefined} />);
    const r = m.container.querySelector('[data-paid-row="B7"]')!;
    expect(r.textContent).toContain('Refunded');
    expect(r.textContent).toContain('Rs 0');
    expect(r.textContent).not.toContain('1,158');
    expect(r.textContent).not.toContain('Cash');
    m.render(<PaidRow r={row({ returned_minor: 0, net_minor: 115_800, paid_minor: 115_800 })} sel={false} reopened={false} clock={clock} onPick={() => undefined} />);
    expect(m.container.querySelector('[data-paid-row="B7"]')!.textContent).not.toContain('Refunded');
  });

  it('its panel offers no Reopen (and no Return); a kept bill offers both', () => {
    const labels = () => [...m.container.querySelectorAll('button')].map((b) => b.textContent ?? '');
    m.render(<PaidPanel bill={bill} row={row()} clock={clock} onReprint={() => undefined} onReturn={() => undefined} onReopen={() => undefined} onScreen={null} offline={false} />);
    expect(labels().some((l) => l.includes('Reopen'))).toBe(false);
    expect(labels().some((l) => l.includes('Return'))).toBe(false);
    m.render(<PaidPanel bill={bill} row={row({ returned_minor: 0, net_minor: 115_800, paid_minor: 115_800 })} clock={clock} onReprint={() => undefined} onReturn={() => undefined} onReopen={() => undefined} onScreen={null} offline={false} />);
    expect(labels().some((l) => l.includes('Reopen'))).toBe(true);
  });
});

// ⚠️ 05 v1.0.74 QA16-27 (MINOR): "Print again" on the refunded Token 1 reprinted the receipt; QAC000001 had no reprint
describe('[05 v1.0.74 QA16-27] a credit note can be printed again from the paid bill', () => {
  it('one button per credit note ("Print credit note QAC000001 again · DUPLICATE") → its credit invoice id; Print again stays the receipt', () => {
    const asked: string[] = [];
    let receipt = 0;
    const withCredit = { ...bill, returns: [{ return_id: 'R1', credit_invoice_ref: 'QAC000001', credit_invoice_id: 'C1', credit_minor: 115_800, refunds: [], refunded: true, at: 1_500 }] } as unknown as DeskBill;
    m.render(<PaidPanel bill={withCredit} row={row()} clock={clock} onReprint={() => (receipt += 1)} onReprintCredit={(id) => asked.push(id)} onReturn={() => undefined} onReopen={() => undefined} onScreen={null} offline={false} />);
    const btn = m.container.querySelector<HTMLButtonElement>('[data-credit-reprint="QAC000001"]')!;
    expect(btn.textContent).toBe('Print credit note QAC000001 again · DUPLICATE');
    btn.click();
    expect(asked).toEqual(['C1']);
    expect(receipt).toBe(0);
  });
});
