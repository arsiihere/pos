import { PaySupplierFromCounterPayload, SuppliersToPayResponse, UndoSupplierEntryPayload } from '@pos/events';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NOW, requestRow } from '../../../test/alert-rows';
import { flush, mount, type Mounted } from '../../../test/dom';
import { createAnswerSender } from '../alerts/answer';
import { AnswerSheet } from '../alerts/AnswerSheet';
import { Banners } from '../alerts/Banner';
import { alertText, answerErrorText, lockText } from '../alerts/labels';
import { setLanguage } from '../../i18n';
import type { AlertRow } from '../alerts/store';
import { RowCard } from '../alerts/ui';
import { liveFlows } from '../desk/data/flows-live';
import { FIXTURE_TODAY, createManagerFixture } from '../desk/testing/manager-fake';
import { TodaySoFar } from '../desk/manager/TodaySoFar';
import { ok, refused, setValue } from '../inventory/test-fixtures';
import { ShellContext } from '../staff/shell/hooks';
import { DeskSuppliers } from './DeskSuppliers';
import { supplierDayRows } from './day-rows';
import { fakeHub, supplierShell, TODAY, type FakeHub } from './test-fixtures';

// 14 v0.3 P-21 – P-25, P-30, P-46 (pictures 41, 42): suppliers on the Cash desk, on the approval card and in the day.

let m: Mounted;
let hub: FakeHub;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 28, 14, 5) }); // a day of long ago has its year (P7-22)
  m = mount();
});
afterEach(() => {
  vi.useRealTimers();
  m.unmount();
  document.querySelectorAll('.dlg, .scrim').forEach((x) => x.remove());
});
const plain = (s: string | null | undefined): string => (s ?? '').replace(/[\u2066-\u2069]/g, '').replace(/\u00a0/g, ' ');
const $ = (sel: string): HTMLElement | null => document.querySelector<HTMLElement>(sel);
const say = (sel = 'body'): string => plain($(sel)?.textContent);
const tap = async (text: string, within = 'body') => {
  const b = [...document.querySelectorAll<HTMLButtonElement>(`${within} button`)].filter((x) => plain(x.textContent).trim() === text).at(-1);
  if (b === undefined) throw new Error(`no button "${text}" in: ${say(within).slice(0, 500)}`);
  await act(async () => b.click());
  await flush(8);
};

const ali = { supplier_id: 'V', name: 'Ali Vegetables', seen_seq: 9, waiting: null, last_refused: null, used_minor: 0, bills: [{ bill_id: 'B1', kind: 'delivery', date: TODAY, amount_minor: 950_000, open_minor: 450_000, advance_minor: 500_000 }] };
const bashir = { supplier_id: 'S', name: 'Bashir Chickpeas', seen_seq: 5, used_minor: 0, last_refused: null, waiting: { alert_id: 'AL', amount_minor: 1_800_000, direction: 'out', requester_staff_id: 'S-BILAL', requester_name: 'Bilal' }, bills: [] };
const toPay = (suppliers: unknown[]) => SuppliersToPayResponse.parse({ today: TODAY, limit_minor: 1_000_000, suppliers });
const paid = (over = {}, supplier = {}) => ({ entry_id: 'P1', kind: 'out', amount_minor: 450_000, category_name: null, paid_to: null, advance_staff_name: null, settled: false, supplier: { name: 'Ali Vegetables', undone: false, undoes_entry_id: null, can_undo: true, ...supplier }, ...over });

async function open(h: Partial<FakeHub>, part: 'pay' | 'paid' = 'pay') {
  hub = fakeHub(h);
  m.render(
    <ShellContext.Provider value={supplierShell(hub)}>
      <DeskSuppliers part={part} />
    </ShellContext.Provider>,
  );
  await flush(8);
}

describe('the Cash desk (P-21, picture 41)', () => {
  it('who is to pay, what an advance covers, and what waits; nothing to pay and nothing to undo shows nothing', async () => {
    await open({ toPay: toPay([ali, bashir]) });
    expect(say()).toContain('Suppliers to pay2');
    expect(say('[data-supplier="V"]')).toBe('Ali VegetablesRs 4,500Delivery today Rs 9,500, Rs 5,000 from the advancePay');
    expect(say('[data-supplier="S"]')).toBe('Bashir ChickpeasRs 18,000Waiting for approvalWithdraw');
    m.unmount();
    m = mount();
    await open({});
    expect(m.container.textContent).toBe('');
  });

  it('a bill of another day, partly paid', async () => {
    await open({ toPay: toPay([{ ...ali, bills: [{ bill_id: 'B', kind: 'bill', date: '2026-12-23', amount_minor: 800_000, open_minor: 300_000, advance_minor: 0 }] }]) });
    expect(say('[data-supplier="V"]')).toContain('Bill, 23 Dec: Rs 8,000, Rs 5,000 paid');
  });

  it('Pay sends what is open of the marked bill from the counter, once, and says so', async () => {
    await open({ toPay: toPay([ali]) });
    await tap('Pay');
    expect(say('.dlg')).toContain('Pay Ali Vegetables');
    expect($('input[name="source"]'), 'the counter only').toBeNull();
    await tap('Pay', '.dlg');
    expect(hub.sent.map((s) => [s.name, s.payload])).toEqual([['PaySupplierFromCounter', { supplier_id: 'V', amount_minor: 450_000, seen_seq: 9, bill_ids: ['B1'] }]]);
    PaySupplierFromCounterPayload.parse(hub.sent[0]!.payload);
    expect($('.dlg')).toBeNull();
    expect(say()).toContain('Paid Rs 4,500 to Ali Vegetables.');
  });

  it('[P7-20] what was paid is said above those still to pay, not under the last of them', async () => {
    const at = vi.fn();
    const was = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = at;
    await open({ toPay: toPay([ali, bashir]) });
    await tap('Pay');
    await tap('Pay', '[role="dialog"]');
    const text = say();
    expect(text).toContain('Paid Rs 4,500 to Ali Vegetables.');
    expect(text.indexOf('Paid Rs 4,500')).toBeLessThan(text.indexOf('Suppliers to pay'));
    Element.prototype.scrollIntoView = was;
    expect(at).toHaveBeenCalled();
  });

  it('above the day\'s limit for this supplier it says it will ask; with no open shift it says why', async () => {
    await open({ toPay: toPay([{ ...ali, used_minor: 600_000 }]), answers: { PaySupplierFromCounter: [refused(409, 'SHIFT_NOT_OPEN'), ok({ entry_id: 'E', pending: { alert_id: 'X' } })] } });
    await tap('Pay');
    expect(say('.dlg')).toContain('This will ask for approval.');
    await tap('Ask for approval', '.dlg');
    expect($('.dlg [role="alert"], .dlg .kh, .dlg')!.textContent).toMatch(/shift/i);
    await tap('Ask for approval', '.dlg');
    expect(say()).toContain('Asked for approval: Rs 4,500. Nothing is paid before it.');
  });

  it('[P-44] what is owed in all is not said; more than that asks once more, with the hub\'s figure (P-27)', async () => {
    await open({ toPay: toPay([ali]), answers: { PaySupplierFromCounter: [refused(409, 'SUPPLIER_OVERPAID', { advance_minor: 50_000 }), ok({ entry_id: 'E' })] } });
    await tap('Pay');
    expect(say('.dlg')).not.toContain('We owe');
    expect(($('[name="amount"]') as HTMLInputElement).value).toBe('4,500');
    await tap('Pay', '.dlg');
    expect(say()).toContain('Rs 500 more than we owe.');
    await tap('Yes, pay Rs 4,500');
    expect(hub.sent.map((s) => s.payload['confirm_advance'])).toEqual([undefined, true]);
  });

  it('[P-24, P-25] money back says its way; only who asked may withdraw; one not approved says why', async () => {
    await open({ toPay: toPay([{ ...bashir, waiting: { ...bashir.waiting, direction: 'in', requester_staff_id: 'OTHER' } }, { ...ali, last_refused: { why: 'declined', by_name: 'Imran', amount_minor: 450_000, at: 1 } }]) });
    expect(say('[data-supplier="S"]')).toContain('Rs 18,000 back into the counter waits for approval.');
    expect(say('[data-supplier="S"]')).not.toContain('Withdraw');
    expect(say('[data-supplier="V"]')).toContain('Declined by Imran. Rs 4,500 was not written.');
  });

  it('the shift closed: its entries go, they do not stay from the last read', async () => {
    await open({ shift: { petty: [paid()] } }, 'paid');
    expect(say()).toContain('Paid in this shift');
    delete hub.shift;
    await tap('Undo it');
    await tap('Cancel', '.dlg');
    await flush(8);
    expect(say()).not.toContain('Paid in this shift');
  });

  it('Withdraw takes the request back', async () => {
    await open({ toPay: toPay([bashir]) });
    await tap('Withdraw');
    expect(hub.sent.map((s) => [s.name, s.payload])).toEqual([['WithdrawRequest', { alert_id: 'AL' }]]);
    expect(say()).toContain('The request is withdrawn.');
  });

  it('[P-30] my own payment of this shift can be undone here, with a reason; what I may not undo is not offered', async () => {
    await open({ shift: { petty: [paid(), paid({ entry_id: 'P2' }, { can_undo: false, name: 'Karim' })] } }, 'paid');
    expect(say()).toContain('Paid in this shift');
    expect(say()).not.toContain('Karim');
    await tap('Undo it');
    expect(say('.dlg')).toContain('The money goes back into the open drawer.');
    await tap('Undo it', '.dlg');
    expect(hub.sent, 'a reason first').toEqual([]);
    await setValue($('[name="note"]'), 'wrong supplier');
    await tap('Undo it', '.dlg');
    expect(hub.sent.map((s) => [s.name, s.payload])).toEqual([['UndoSupplierEntry', { entry_id: 'P1', note: 'wrong supplier' }]]);
    UndoSupplierEntryPayload.parse(hub.sent[0]!.payload);
    expect(say()).toContain('The entry is undone.');
  });

  it('[P7-03] "Your requests waiting" names the supplier and the amount, with the same word to take it back', async () => {
    const lock = { kind_label_key: 'alert.petty_cash.lock', table_code: null, requester_name: 'Bilal' };
    const mine = (alert_id: string) => ({ alert_id, kind: 'petty_cash', state: 'pending', raised_at: NOW, lock });
    const query = vi.fn(async (path: string) => (path === '/queries/my-requests' ? ok({ requests: [mine('AL'), mine('OTHER')] }) : ok(toPay([ali, bashir]))));
    const r = await liveFlows({ transport: { query } } as unknown as Parameters<typeof liveFlows>[0]).myRequests!();
    expect(r.ok && r.data.map((x) => [plain(x.text), x.withdraw ?? false])).toEqual([['Pay a supplier from the counter · Bashir Chickpeas · Rs 18,000', true], ['Petty cash · Bilal', false]]);
  });

  it('[P7-06] "Asked for approval" goes when nothing waits any more', async () => {
    const every = vi.spyOn(window, 'setInterval');
    await open({ toPay: toPay([{ ...ali, used_minor: 1_000_000 }]) });
    await tap('Pay');
    hub.answers['PaySupplierFromCounter'] = [ok({ entry_id: 'E', seen_seq: 9, pending: { alert_id: 'AL2' } })];
    hub.toPay = toPay([{ ...ali, bills: [], waiting: { ...bashir.waiting, alert_id: 'AL2', amount_minor: 450_000 } }]);
    await tap('Ask for approval', '.dlg');
    expect(say()).toContain('Nothing is paid before it.');
    hub.toPay = toPay([bashir]);
    await act(async () => every.mock.calls.filter((c) => c[1] === 20_000).slice(-2).forEach((c) => (c[0] as () => void)()));
    every.mockRestore();
    await flush(8);
    expect(say()).toContain('Bashir');
    expect(say()).not.toContain('Nothing is paid before it.');
  });
});

describe('the approval card (P-24, picture 42)', () => {
  const card = { kind_label_key: 'alert.petty_cash.card', table_code: null, requester_name: 'Bilal', details: { amount: 2_200_000, reason: null } };
  const ask = (supplier: object, direction: 'in' | 'out' = 'out') => requestRow({ alert_id: 'R1', kind: 'petty_cash', card, money: { direction, supplier } } as unknown as Parameters<typeof requestRow>[0]);
  const show = (row: ReturnType<typeof ask>) => {
    const link = { isUp: () => true, subscribe: () => () => undefined };
    m.render(<AnswerSheet row={row} canAnswer me={{ staffId: 'S', name: 'Imran' }} sender={createAnswerSender({ link, context: () => ({ deviceToken: 'd', sessionToken: 's', tenantId: 'T', branchId: 'B', deviceId: 'D', staffId: 'S' }), fetch: vi.fn(), newCommandId: () => 'C' })} link={link} nowMs={NOW} utcOffsetMs={0} sheet={false} onClose={() => undefined} onToast={() => undefined} />);
  };

  it('names the supplier, the bill and what is owed now', () => {
    const row = ask({ name: 'Haji Charcoal', owed_minor: 4_200_000, bills: [{ kind: 'delivery', date: '2026-12-23', amount_minor: 2_200_000 }] });
    show(row);
    expect(say('#dt')).toBe('Pay a supplier from the counter');
    expect(say()).toContain('Rs 22,000');
    expect(say('[data-supplier-facts]')).toBe('SupplierHaji CharcoalBillDelivery, 23 DecWe owe them nowRs 42,000');
    expect(alertText(row)).toBe('Pay a supplier from the counter · Haji Charcoal · Rs 22,000');
  });

  it('no bill ticked: the oldest first; money back says what they have of ours', () => {
    show(ask({ name: 'Haji', owed_minor: 100, bills: [] }));
    expect(say('[data-supplier-facts]')).toContain('BillThe oldest first');
    show(ask({ name: 'Haji', owed_minor: -500_000, bills: [] }, 'in'));
    expect(say('#dt')).toBe('Money back from a supplier');
    expect(say('[data-supplier-facts]')).toBe('SupplierHajiThey have money of oursRs 5,000');
  });

  it('[P7-03] the category is no reason: "supplier_payment" is on no card', () => {
    const row = requestRow({ alert_id: 'R1', kind: 'petty_cash', card: { ...card, details: { amount: 100, reason: 'supplier_payment' } }, money: { direction: 'out', supplier: { name: 'Haji Charcoal', owed_minor: 100, bills: [] } } } as unknown as Parameters<typeof requestRow>[0]);
    show(row);
    expect(say()).toContain('Haji Charcoal');
    expect(say()).not.toContain('supplier_payment');
    expect(say()).not.toContain('Reason');
  });

  it('[P7-03] the pop-up names the supplier and the amount', () => {
    const row = { ...ask({ name: 'Haji Charcoal', owed_minor: 100, bills: [] }), state: 'open' } as unknown as AlertRow;
    m.render(<Banners banners={[]} requests={[row]} nowMs={NOW} lockOnly={false} onOpen={() => undefined} onOpenInbox={() => undefined} />);
    expect(say('[data-request-stack]')).toContain('Pay a supplier from the counter');
    expect(say('[data-request-stack]')).toContain('Haji Charcoal · Rs 22,000');
  });

  it('[P-24, P7-28] answered, both inboxes still say whom it was for and how much, in both languages; the lock line never', () => {
    const money = { direction: 'out' as const, supplier: { name: 'Haji Charcoal', owed_minor: 100, bills: [] } };
    const asked = { ...ask(money.supplier), state: 'closed', close_reason: 'answered', decision: 'reject', by_name: 'Imran' } as unknown as AlertRow;
    const lock = { kind_label_key: 'alert.request_result.lock', table_code: null, requester_name: 'Bilal' };
    const result = { ...asked, alert_id: 'R2', kind: 'request_result', family: 'info', outcome: 'rejected', request_label_key: 'alert.petty_cash.lock', lock, card: { ...lock, kind_label_key: 'alert.request_result.card', details: { amount: 2_200_000 } } } as unknown as AlertRow;
    const list = (row: AlertRow) => {
      m.render(<RowCard row={row} utcOffsetMs={0} onOpen={() => undefined} />);
      return say('.ar__t');
    };
    expect(list(asked)).toContain('Pay a supplier from the counter · Haji Charcoal · Rs 22,000');
    expect(list(result)).toContain('Pay a supplier from the counter · Haji Charcoal · Rs 22,000 · Rejected by Imran');
    expect(lockText(result)).not.toMatch(/Haji|22,000/);
    setLanguage('ur');
    try {
      expect(list(result)).toContain('سپلائر کو کاؤنٹر سے پیسے');
      expect(list(result)).toContain('Haji Charcoal');
      expect(list(result)).not.toContain('Petty');
    } finally {
      setLanguage('en');
    }
  });

  it('[P-24, P7-04] a payment that no longer fits says so, and only Reject is left', async () => {
    const said = 'This payment no longer fits what we owe them or the bills it was for. Reject it, then a new one can be asked for.';
    expect(answerErrorText('SUPPLIER_CHANGED', { seen_seq: 4 })).toBe(said);
    const link = { isUp: () => true, subscribe: () => () => undefined };
    const sender = { canSend: () => true, answer: async () => ({ ok: false as const, code: 'SUPPLIER_CHANGED', details: {}, message: said }) };
    m.render(<AnswerSheet row={{ ...ask({ name: 'Haji', owed_minor: 100, bills: [] }), needs_pin: 'never' }} canAnswer me={{ staffId: 'S', name: 'Imran' }} sender={sender} link={link} nowMs={NOW} utcOffsetMs={0} sheet={false} onClose={() => undefined} onToast={() => undefined} />);
    await tap('Approve');
    expect(say()).toContain(said);
    const b = (text: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find((x) => plain(x.textContent).trim() === text)!;
    expect(b('Approve').getAttribute('aria-disabled')).toBe('true');
    expect(b('Reject').disabled).toBe(false);
  });
});

describe('the day (P-46, picture 42)', () => {
  const none = { counter_minor: 0, counter_back_minor: 0, owner_minor: 0, bank_minor: 0, owner_back_minor: 0, put_right: [], owed_minor: 0, advance_minor: 0, to_follow: 0 };
  const day = { ...none, counter_minor: 2_650_000, owner_minor: 10_000_000, bank_minor: 5_000_000, owed_minor: 44_300_000, advance_minor: 500_000, to_follow: 1, put_right: [{ from_minor: 890_000, to_minor: 900_000 }, { from_minor: 100, to_minor: null }] };

  it('what came from the drawer and what did not, what we owe, and an older shift put right; zeros are left out', () => {
    expect(supplierDayRows(day).map((x) => plain([x.text, x.sub, x.amount].join(' | ')))).toEqual([
      'Paid from the counter | inside petty cash | Rs 26,500',
      'Paid by the owner | not from the drawer | Rs 100,000',
      'Paid by bank | not from the drawer | Rs 50,000',
      'A counter payment of an older shift was corrected | not from the drawer | Rs 8,900 → Rs 9,000',
      'A counter payment of an older shift was corrected | not from the drawer | Rs 1 undone',
      'We owe now | + 1 bill without an amount | Rs 443,000',
      'They have of ours |  | Rs 5,000',
    ]);
    expect(supplierDayRows(none).map((x) => x.k)).toEqual(['owe']);
  });

  it('is a card of its own in "Today so far"; none without a supplier\'s line', async () => {
    const data = createManagerFixture();
    data.today = vi.fn(async () => ({ ok: true as const, data: { ...FIXTURE_TODAY, suppliers: day } }));
    m.render(<TodaySoFar data={data} online now={() => NOW} utcOffsetMs={0} onNavigate={() => undefined} toast={() => undefined} />);
    await flush(8);
    expect(say('[data-supplier-day="counter"]')).toBe('Paid from the counterinside petty cashRs 26,500');
    m.unmount();
    m = mount();
    data.today = vi.fn(async () => ({ ok: true as const, data: FIXTURE_TODAY }));
    m.render(<TodaySoFar data={data} online now={() => NOW} utcOffsetMs={0} onNavigate={() => undefined} toast={() => undefined} />);
    await flush(8);
    expect($('[data-supplier-day]')).toBeNull();
  });
});
