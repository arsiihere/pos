import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mount, type Mounted } from '../../../../test/dom';
import type { DeskBill, DeskTodayRow } from '../data/types';
import { PaidPanel, type SendLater } from './Paid';

// ⚠️ 05 v1.0.103 FB-13c (05 v1.0.101 FB-10, owner 2026-12-20: late uploads are normal): the receipt tapped, a Final
// bill not sent yet (`system_only`), offers "Send to {AUTHORITY}"; sent / Final with the authority / returned → none.

let m: Mounted;
beforeEach(() => void (m = mount()));
afterEach(() => m.unmount());

const inv = (invoice_id: string, system_only: boolean) => ({
  invoice_id,
  invoice_ref: `QAS${invoice_id}`,
  fiscal_number: null,
  split_no: 1,
  total_minor: 7_000,
  paid_at: 2_000,
  methods: [{ mode_id: 'cash', name: 'Cash' }],
  payers: [],
  reprint_count: 0,
  ...(system_only ? { system_only: true as const } : {}),
});
const row = (invoices: unknown[]): DeskTodayRow =>
  ({ bill_id: 'B1', identifier: 'Token 3', order_type: 'takeaway', opened_at: 1_000, closed_at: 2_000, taken_by_name: 'Sana', methods: [{ mode_id: 'cash', name: 'Cash' }], invoices, total_minor: 7_000, paid_minor: 7_000, returned_minor: 0, net_minor: 7_000, reopen_count: 0, reprint_count: 0 }) as unknown as DeskTodayRow;
const bill = (returns: unknown[] = []) => ({ splits: [], returns, prints: [] }) as unknown as DeskBill;
const clock = () => '11:40 PM';
const sendBtn = () => m.container.querySelector<HTMLButtonElement>('[data-send-authority]');

function render(r: DeskTodayRow, b: DeskBill, sendLater: SendLater | undefined) {
  m.render(<PaidPanel bill={b} row={r} clock={clock} onReprint={() => undefined} onReturn={() => undefined} onReopen={() => undefined} onScreen={null} offline={false} invoiceId={null} {...(sendLater === undefined ? {} : { sendLater })} />);
}

describe('[05 v1.0.103 FB-13c] "Send to {AUTHORITY}" on a paid Final bill', () => {
  it('a system-only receipt shows "Send to PRA"; a tap sends that invoice', () => {
    const sent: string[] = [];
    render(row([inv('1', true)]), bill(), { authority: 'PRA', busy: false, onSend: (id) => sent.push(id) });
    expect(sendBtn()?.textContent).toContain('Send to PRA');
    sendBtn()!.click();
    expect(sent).toEqual(['1']);
  });

  it('busy (sending or a manager asked) → the button is off and a second tap sends nothing', () => {
    const sent: string[] = [];
    render(row([inv('1', true)]), bill(), { authority: 'PRA', busy: true, onSend: (id) => sent.push(id) });
    expect(sendBtn()?.getAttribute('aria-disabled')).toBe('true');
    sendBtn()!.click();
    expect(sent).toEqual([]);
  });

  it('sent / Final with the authority (no mark), a returned bill, or no send action → no button', () => {
    render(row([inv('1', false)]), bill(), { authority: 'PRA', busy: false, onSend: () => undefined });
    expect(sendBtn()).toBeNull();
    render(row([inv('1', true)]), bill([{ return_id: 'R1', credit_minor: 7_000, credit_invoice_ref: 'C1', credit_invoice_id: 'C1' }]), { authority: 'PRA', busy: false, onSend: () => undefined });
    expect(sendBtn()).toBeNull();
    render(row([inv('1', true)]), bill(), undefined);
    expect(sendBtn()).toBeNull();
  });
});
