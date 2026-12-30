import { SupplierStatementResponse, SuppliersOwedResponse, AddSupplierBillPayload, AgreeSupplierBalancePayload, ChangeDeliverySupplierPayload, EnterOpeningBalancePayload, PaySupplierFromCounterPayload, RecordSupplierPaymentPayload, ReduceSupplierBillPayload, TakeSupplierMoneyBackPayload, UndoSupplierEntryPayload } from '@pos/events';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import { setLanguage } from '../../i18n';
import type { Resolution } from '../staff/api';
import { ALLOW, lost, ok, refused, setValue } from '../inventory/test-fixtures';
import { ShellContext, type Shell } from '../staff/shell/hooks';
import { fullDay } from './format';
import { isOldDate } from './old-date';
import { SuppliersScreen } from './SuppliersScreen';
import { bill, fakeHub, line, owed, owedView, page, PERMS, supplierShell, TODAY, type FakeHub } from './test-fixtures';

// 14 v0.3 §8, tests T-16 / T-17: the device's Suppliers screen, to the pictures 35 – 37, 39, 40, 43, 44.

let m: Mounted;
let hub: FakeHub;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 28, 14, 5) }); // a day of long ago has its year (P7-22)
  m = mount();
  window.location.hash = '#/suppliers';
});
afterEach(() => {
  vi.useRealTimers();
  m.unmount();
  setLanguage('en');
  vi.restoreAllMocks();
  document.querySelectorAll('.dlg, .scrim').forEach((x) => x.remove());
});
const plain = (s: string | null | undefined): string => (s ?? '').replace(/[\u2066-\u2069]/g, '').replace(/\u00a0/g, ' ');
const $ = (sel: string): HTMLElement | null => document.querySelector<HTMLElement>(sel);
const say = (sel = 'body'): string => plain($(sel)?.textContent);
const button = (text: string, within = 'body'): HTMLButtonElement => {
  const b = [...document.querySelectorAll<HTMLButtonElement>(`${within} button`)].filter((x) => plain(x.textContent).trim() === text).at(-1);
  if (b === undefined) throw new Error(`no button "${text}" in: ${say(within).slice(0, 600)}`);
  return b;
};
const click = async (el: Element | null): Promise<void> => {
  if (el === null) throw new Error('nothing to tap');
  await act(async () => (el as HTMLElement).click());
  await flush(6);
};
const tap = (text: string, within?: string) => click(button(text, within));
const type = (name: string, value: string) => setValue($(`[name="${name}"]`), value);
const last = () => hub.sent.at(-1)!;
const amount = () => ($('[name="amount"]') as HTMLInputElement).value;

async function open(h: Partial<FakeHub> = {}, perms: Record<string, Resolution> = PERMS, over: Partial<Shell> = {}) {
  hub = fakeHub(h);
  for (const p of Object.values(hub.pages)) SupplierStatementResponse.parse(p); // the fixtures are the hub's own shape
  SuppliersOwedResponse.parse(hub.owed);
  m.render(
    <ShellContext.Provider value={supplierShell(hub, perms, over)}>
      <SuppliersScreen inventory />
    </ShellContext.Provider>,
  );
  await flush(6);
}
const DELIVERY = line('d1', '2026-12-16', 'delivery', 20_000, { bill_id: 'B1', amount_minor: 2_000_000, settle: 'later', receipt_event_id: 'R-B1' });
const DELIVERY2 = line('d2', '2026-12-23', 'delivery', 22_000, { bill_id: 'B2', amount_minor: 2_200_000, settle: 'later', receipt_event_id: 'R-B2' });
const two = (over = {}) => page([DELIVERY, DELIVERY2], { bills: [bill('B1', '2026-12-16', 20_000, { late: true }), bill('B2', '2026-12-23', 22_000)], ...over });
const openPage = async (over = {}, perms = PERMS, h: Partial<FakeHub> = {}) => {
  await open({ pages: { KT: two(over) }, ...h }, perms);
  await click($('[data-supplier="KT"]'));
};

const loose = (receipt_event_id: string, date: string, amount_minor: number | null, more = {}) => ({ receipt_event_id, date, amount_minor, goods: ['Salt'], typed: null, by_name: 'Hamza', recorded_at: Date.UTC(2026, 11, 27, 9), ...more });

describe('the list (picture 35)', () => {
  it('whom we owe in the hub\'s order, what waits, who has money of ours, and the deliveries without a supplier', async () => {
    await open({
      owed: owedView(
        [
          owed('A', 'Al-Noor', 300_000, { oldest_open: '2026-12-15' }),
          owed('H', 'Haji', 42_000, { open_bills: 2, late_minor: 2_000_000, late_bills: 1 }),
          owed('S', 'Bashir', 18_000, { waiting: { alert_id: 'AL', amount_minor: 1_800_000, direction: 'out', requester_staff_id: 'S-BILAL', requester_name: 'Bilal' } }),
          owed('K', 'Karim', 25_000, { to_follow: 1 }),
          owed('V', 'Ali', -5_000, { open_bills: 0, oldest_open: null }),
          owed('Z', 'Zaid', 0, { open_bills: 0, oldest_open: null, active: false }),
        ],
        { no_supplier: [loose('R1', TODAY, null), loose('R2', TODAY, 50_000)] },
      ),
    });
    expect(say('[data-total]')).toContain('Rs 385,000');
    expect(say('[data-total]')).toContain('+ 1 bill without an amount');
    expect([...document.querySelectorAll('[data-supplier]')].map((x) => plain(x.textContent))).toEqual([
      'Al-NoorRs 300,0001 bill, 15 Dec', 'HajiRs 42,0002 bills, 16 DecLate: Rs 20,000', 'BashirRs 18,0001 bill, 16 DecWaiting for approval', 'KarimRs 25,0001 bill, 16 Dec1 amount to follow', 'AliRs 5,000The next bill uses it.advance', 'ZaidRs 0Not used now',
    ]);
    expect([...document.querySelectorAll('.kh h2')].map((x) => x.textContent)).toEqual(['Whom we owe, oldest first', 'They have money of ours', 'Nothing to pay']);
    expect(say()).toContain('2 deliveries without a supplier');
  });

  it('a delivery without a supplier: whose it is and how it is paid, both asked (P-17, P-18)', async () => {
    await open({ owed: owedView([owed('KT', 'Karim', 0)], { no_supplier: [loose('R1', '2026-12-27', 50_000, { goods: ['Salt', 'Milk'], typed: 'Rafiq' })] }) });
    await tap('Look');
    // [P7-08] two of one day are told apart
    expect(say('[data-loose]')).toContain('Delivery of 27 Dec: Salt, Milk');
    expect(say('[data-loose]')).toMatch(/Rafiq, Hamza, \d+:\d\d [AP]M/);
    await tap('Pick the supplier');
    expect(say('[data-form="move"]')).toContain('Salt, Milk, Rafiq, Hamza');
    await tap('Save');
    expect(say('[role="alert"]')).toContain('Pick the supplier.');
    await act(async () => $('[name="supplier"]')!.focus());
    await click($('[data-pick="KT"]'));
    await tap('Save');
    expect(say('[role="alert"]')).toContain('Say how it is paid.');
    await click($('[name="settle"][value="petty_cash"]'));
    type('note', 'no name was typed');
    await tap('Save');
    expect(last()).toMatchObject({ name: 'ChangeDeliverySupplier', payload: { receipt_event_id: 'R1', supplier_id: 'KT', settle: 'petty_cash', note: 'no name was typed' } });
    ChangeDeliverySupplierPayload.parse(last().payload);
  });

  it('a new supplier by its name opens its page; a taken name says so and stays', async () => {
    await open({ pages: { NEW: page([], { opening_entered: false, supplier: { supplier_id: 'NEW', name: 'Ali', cadence: null, late_after_days: null, active: true } }) }, answers: { AddSupplier: [refused(409, 'SUPPLIER_NAME_TAKEN', { supplier_id: 'KT', active: true }), ok({ supplier_id: 'NEW', name: 'Ali' })] } });
    await click($('.kh-new'));
    type('name', 'Karim Traders');
    await tap('Save');
    expect(say('.inv-dlg')).toMatch(/already/i);
    type('name', 'Ali');
    await tap('Save');
    expect(last().payload).toEqual({ name: 'Ali' });
    expect(say('h1')).toBe('Ali');
    expect(say('[data-balance]')).toContain('How often: not written yet');
  });
});

describe('the page (picture 36)', () => {
  it('head, statement and "More"', async () => {
    await openPage({ opening_entered: false });
    expect(say('[data-balance]')).toContain('Rs 42,000');
    expect(say('[data-balance]')).toContain('Oldest open bill: 16 Dec');
    expect(document.querySelectorAll('[data-line]')).toHaveLength(2);
    await tap('More');
    expect([...document.querySelectorAll('[data-more] button')].map((x) => [x.textContent, (x as HTMLButtonElement).disabled])).toEqual([['Reduce the bill', false], ['They gave money back', true], ['Opening balance', false]]);
    expect(button('Settle up').disabled).toBe(false);
  });

  it('a waiting request: no second payment, and Withdraw (P-25); a declined one says who (P-24)', async () => {
    await openPage({ waiting: { alert_id: 'AL', amount_minor: 2_200_000, direction: 'out', requester_staff_id: 'S-BILAL', requester_name: 'Bilal' } });
    expect(button('Pay').disabled).toBe(true);
    await tap('Withdraw');
    expect(last()).toMatchObject({ name: 'WithdrawRequest', payload: { alert_id: 'AL' } });
    m.unmount();
    m = mount();
    await openPage({ last_refused: { why: 'declined', by_name: 'Hamza', amount_minor: 2_200_000, at: 1 } });
    expect(say('[data-refused]')).toBe('Declined by Hamza. Rs 22,000 was not written.');
    expect(button('Pay').disabled).toBe(false);
  });

  it('prints its period in the language of the screen; the copy works on plain HTTP and stays selected when refused (P-42)', async () => {
    const copy = vi.fn(() => true);
    document.execCommand = copy;
    await openPage({}, PERMS, { answers: { PrintSupplierStatement: [ok({ printed: true, job_id: 'J', printer_name: 'Counter' })] } });
    await tap('Print');
    expect(last()).toMatchObject({ name: 'PrintSupplierStatement', payload: { supplier_id: 'KT', from: '2026-12-01', to: TODAY, lang: 'en' } });
    expect(say('.kh-paper')).toContain('Sent to Counter');
    await tap('Copy for WhatsApp');
    const text = () => ($('[name="statement"]') as HTMLTextAreaElement).value;
    expect(text()).toContain('Karim Traders\n1 Dec to 28 Dec\nBalance before: Rs 0');
    await tap('Copy');
    expect(copy).toHaveBeenCalledWith('copy');
    expect(say('[role="status"]')).toContain('Copied.');
    await click($('[name="copy_lang"][value="ur"]'));
    expect(text()).toContain('دسمبر');
    copy.mockReturnValue(false);
    await tap('Copy');
    expect(say('[role="status"]')).toContain('Copying is not allowed here');
    const box = $('[name="statement"]') as HTMLTextAreaElement;
    expect([box.selectionStart, box.selectionEnd]).toEqual([0, box.value.length]);
  });

  it('a line: a bill is paid, marked for the counter, reduced or moved from it (P-41)', async () => {
    await openPage();
    await click($('[data-line="d2"] button'));
    await tap('To pay at the counter');
    expect(last()).toMatchObject({ name: 'MarkSupplierBill', payload: { bill_id: 'B2', to_pay: true } });
    expect(button('Not at the counter').getAttribute('aria-pressed')).toBe('true');
    await tap('Pay');
    expect(($('[name="amount"]') as HTMLInputElement).value).toBe('22,000');
    expect(($('[name="bill.B2"]') as HTMLInputElement).checked).toBe(true);
  });
});

describe('one line opened (picture 37)', () => {
  it('[P-6, P-41, P7-01] an undone entry says who took it back, when and why; a link both ways', async () => {
    const paid = line('p1', '2026-12-20', 'paid', -3_000, { source: 'counter', by_name: 'Usman', undone: true });
    const undo = line('u1', '2026-12-20', 'undone', 3_000, { undoes: { kind: 'paid', entry_id: 'p1' }, source: 'counter', by_name: 'Imran', note: 'paid twice', written_on: '2026-12-21' });
    await openPage({ rows: page([DELIVERY, paid, undo]).rows });
    await click($('[data-line="p1"] button'));
    expect(say('[data-line-detail]')).toContain('Undone byImran, 21 Dec');
    expect(say('[data-line-detail]')).toContain('Why undonepaid twice');
    await tap('Open the undo');
    expect($('[data-line-detail="u1"]')).not.toBeNull();
    await tap('Open the undone entry');
    expect($('[data-line-detail="p1"]')).not.toBeNull();
  });

  it('[P-41, P7-01] goods sent back: which delivery, its goods, and the way to it', async () => {
    const back = line('r1', '2026-12-24', 'reduced', -1_000, { reason: 'sent_back', bill_id: 'B1', bill_date: '2026-12-16', amount_minor: 1_900_000, receipt_event_id: 'R-B1', items: [{ name: 'Rice', unit_name: 'kg', qty_num: 25, qty_den: 1 }] });
    await openPage({ rows: page([DELIVERY, back]).rows });
    await click($('[data-line="r1"] button'));
    expect(say('[data-line-detail]')).toContain('Delivery of 16 Dec: Rice. Rs 20,000, now Rs 19,000');
    expect(say('[data-line-detail]')).not.toContain('Goods'); // the whole delivery's, not what went back
    await tap('Open the delivery');
    expect(window.location.hash).toBe('#/inventory?page=deliveries&receipt=R-B1&look=1');
  });

  it('[P-41, P7-01] a corrected delivery: which one, the amount before and after', async () => {
    const fixed = line('c1', '2026-12-16', 'amount_changed', -700, { bill_id: 'B1', bill_date: '2026-12-16', amount_minor: 1_930_000, receipt_event_id: 'R-B1', items: [{ name: 'Rice', unit_name: 'kg', qty_num: 25, qty_den: 1 }] });
    await openPage({ rows: page([DELIVERY, fixed]).rows });
    await click($('[data-line="c1"] button'));
    expect(say('[data-line-detail]')).toContain('Delivery of 16 Dec: Rice. Rs 20,000, now Rs 19,300');
    button('Open the delivery');
  });

  it('[P-7b, P7-02] already paid from petty cash: the amount stands beside the debt of 0; to follow says it too', async () => {
    const petty = { settle: 'petty_cash', items: [{ name: 'Salt', unit_name: 'kg', qty_num: 2, qty_den: 1 }] };
    await openPage({ rows: page([line('s1', '2026-12-20', 'delivery', 0, { ...petty, amount_minor: 120_000 }), line('s2', '2026-12-21', 'delivery', 0, petty)]).rows });
    expect(say('[data-line="s1"]')).toContain('Delivery: Salt (already paid: 1,200)');
    await click($('[data-line="s1"] button'));
    expect(say('[data-line-detail]')).toContain('Rs 1,200, already paid from petty cash');
    await tap('Karim Traders');
    await click($('[data-line="s2"] button'));
    expect(say('[data-line-detail]')).toContain('Amount to follow, already paid from petty cash');
  });
});

describe('Pay (picture 39)', () => {
  it('the limit is said before the tap: 6,000 used + 5,000 asks; 4,000 does not (KO-3)', async () => {
    await openPage({ used_minor: 600_000 });
    await tap('Pay');
    type('amount', '4000');
    expect(say('[data-form]')).not.toContain('This will ask');
    expect(button('Pay', '[data-form]')).toBeDefined();
    type('amount', '5000');
    expect(say('[data-form]')).toContain('up to Rs 10,000 for this supplier, Rs 6,000 used.');
    hub.answers['PaySupplierFromCounter'] = [ok({ entry_id: 'E', pending: { alert_id: 'AL', sent_to: ['S'] } })];
    await tap('Ask for approval');
    expect(last().payload).toEqual({ supplier_id: 'KT', amount_minor: 500_000, seen_seq: 40 });
    PaySupplierFromCounterPayload.parse(last().payload);
    expect(say('[role="status"]')).toContain('Asked for approval: Rs 5,000. Nothing is paid before it.');
  });

  it('ticked bills fill the amount; a typed amount stays the person\'s own', async () => {
    await openPage();
    await tap('Pay');
    expect(amount()).toBe('42,000');
    await click($('[name="bill.B1"]'));
    expect(amount()).toBe('20,000');
    type('amount', '15000');
    await click($('[name="bill.B2"]'));
    expect(amount()).toBe('15,000');
    await tap('Ask for approval');
    expect(last().payload).toMatchObject({ bill_ids: ['B1', 'B2'], amount_minor: 1_500_000 });
  });

  it('more than is owed needs the second tap, and only that sends it (KO-1)', async () => {
    await openPage();
    await tap('Pay');
    type('amount', '47000');
    await tap('Ask for approval');
    expect(hub.sent).toHaveLength(0);
    expect(say('.inv-dlg')).toContain('Rs 5,000 more than we owe.');
    await tap('Change the amount');
    expect(hub.sent).toHaveLength(0);
    await tap('Ask for approval');
    await tap('Yes, ask for Rs 47,000');
    expect(last().payload).toMatchObject({ amount_minor: 4_700_000, confirm_advance: true });
  });

  it('the owner needs a reason, the bank a reference; neither touches the drawer (P-26)', async () => {
    await openPage();
    await tap('Pay');
    await click($('[name="source"][value="owner"]'));
    expect(say('[data-form]')).not.toContain('This will ask');
    await tap('Pay', '[data-form]');
    expect(say('[role="alert"]')).toContain('Write the reason.');
    await click($('[name="source"][value="bank"]'));
    await tap('Pay', '[data-form]');
    expect(say('[role="alert"]')).toContain('Write the bank reference.');
    type('reference', 'IBFT 1');
    type('paid_on', '2026-12-27');
    await tap('Pay', '[data-form]');
    expect(last()).toMatchObject({ name: 'RecordSupplierPayment', payload: { direction: 'paid', source: 'bank', reference: 'IBFT 1', paid_on: '2026-12-27', amount_minor: 4_200_000 } });
    RecordSupplierPaymentPayload.parse(last().payload);
  });

  it('a card says everything that stands: waiting, late, an amount to follow', async () => {
    await open({ owed: owedView([owed('H', 'Haji', 42_000, { late_minor: 2_000_000, late_bills: 1, to_follow: 1, waiting: { alert_id: 'AL', amount_minor: 1, direction: 'out', requester_staff_id: 'S-BILAL', requester_name: 'Bilal' } })]) });
    expect(say('.kh-sup__s')).toBe('Waiting for approvalLate: Rs 20,0001 amount to follow');
  });

  it('[P-3, P7-07] a name that is there already: the way to it, also when it is not used now; a number alone is no name', async () => {
    await open({ pages: { KT: two(), Z: two({ supplier: { supplier_id: 'Z', name: 'Zaid', cadence: null, late_after_days: null, active: false } }) }, answers: { AddSupplier: [refused(409, 'SUPPLIER_NAME_TAKEN', { supplier_id: 'Z', active: false }), refused(409, 'SUPPLIER_NAME_TAKEN', { supplier_id: 'KT', active: true })] } });
    await click($('.kh-new'));
    type('name', '0300 1234567');
    await tap('Save');
    expect(say('.inv-dlg')).toContain('Write a name, not only a number.');
    expect(hub.sent).toHaveLength(0);
    type('name', 'zaid');
    await tap('Save');
    expect(say('.inv-dlg')).toContain('zaid is not used now. Switch it on in the owner app.');
    type('name', 'Karim Traders');
    expect(say('.inv-dlg')).not.toContain('Open ');
    await tap('Save');
    await tap('Open Karim Traders');
    expect($('.inv-dlg')).toBeNull();
    expect(say('h1')).toBe('Karim Traders');
  });

  it('[P7-15] the drawer is with somebody else: said with the name', async () => {
    await openPage({}, PERMS, { answers: { PaySupplierFromCounter: [refused(409, 'SHIFT_NOT_OPEN', { reason: 'drawer_of_other', staff_name: 'Usman' }), refused(409, 'SHIFT_NOT_OPEN', { reason: 'no_shift' })] } });
    await tap('Pay');
    type('amount', '1000');
    await tap('Pay', '[data-form]');
    expect(say('[role="alert"]')).toContain('This drawer is with Usman.');
    await tap('Pay', '[data-form]');
    expect(say('[role="alert"]')).toContain('Open your shift first.');
  });

  it('[P7-06] the question about too much does not carry the words of the tap before', async () => {
    await openPage({ balance_minor: 500_000 }, PERMS, { answers: { PaySupplierFromCounter: [refused(409, 'SUPPLIER_CHANGED', {})] } });
    await tap('Pay');
    type('amount', '5000');
    hub.pages['KT'] = two({ seen_seq: 41, balance_minor: 450_000 });
    await tap('Pay', '[data-form]');
    expect(say('[data-form]')).toContain('Something new was written');
    await tap('Pay', '[data-form]');
    expect(say('.dlg, .inv-dlg')).toContain('500 more');
    expect(say()).not.toContain('Something new was written');
  });

  it('[P7-10] a delivery that left the page says where it is now', async () => {
    await openPage({ rows: [line('m1', '2026-12-20', 'moved_out', -1_910_000, { moved_to: 'City Wholesale', items: [{ name: 'Milk', unit_name: 'l', qty_num: 100, qty_den: 1 }], note: 'it was theirs' })] });
    await click($('[data-line] button'));
    expect(say('[data-line-detail]')).toContain('SupplierNow with City Wholesale');
    expect(say('[data-line-detail]')).toContain('Milk');
  });

  it('[P-19] a supplier not used now, by name: said, never offered as new', async () => {
    await open({ owed: owedView([owed('KT', 'Karim', 0), owed('Z', 'Zaid', 0, { active: false })]) });
    await tap('Add a bill');
    await act(async () => $('[name="supplier"]')!.focus());
    type('supplier', 'zaid');
    expect(say('[data-supplier-pick]')).toContain('Zaid is not used now. Switch it on in the owner app.');
    expect($('[data-new-supplier]')).toBeNull();
  });

  it('without petty cash there is no counter to pay from', async () => {
    await openPage({}, { ...PERMS, 'record-petty-cash': { grant: 'not_granted' } });
    await tap('Pay');
    expect([...document.querySelectorAll<HTMLInputElement>('[name="source"]')].map((x) => x.value)).toEqual(['owner', 'bank']);
  });

  it('a lost answer: the same tap sends the same entry, and nothing else can be sent before an answer (00 command id)', async () => {
    await openPage({}, PERMS, { answers: { PaySupplierFromCounter: [lost, lost, ok({ entry_id: 'E' })] } });
    await tap('Pay');
    type('amount', '1000');
    await tap('Pay', '[data-form]');
    expect(say('[role="alert"]')).toContain('trying again is safe');
    await tap('Pay', '[data-form]');
    expect(hub.sent[1]!.id).toBe(hub.sent[0]!.id);
    // nobody knows yet whether it was written: another amount only after an answer
    expect($('[name="amount"]')!.matches(':disabled')).toBe(true);
    await tap('Pay', '[data-form]');
    expect(hub.sent[2]).toEqual(hub.sent[0]);
    expect(say()).toContain('Paid Rs 1,000');
  });

  it('somebody wrote meanwhile: what was typed stays, the page is read again, and the next tap carries the new state (P-28)', async () => {
    await openPage({}, PERMS, { answers: { PaySupplierFromCounter: [refused(409, 'SUPPLIER_CHANGED', { seen_seq: 44 })] } });
    await tap('Pay');
    type('amount', '1000');
    hub.pages['KT'] = two({ seen_seq: 44, balance_minor: 100_000 });
    await tap('Pay', '[data-form]');
    expect(($('[name="amount"]') as HTMLInputElement).value).toBe('1,000');
    expect(say('[data-form]')).toContain('We owe Rs 1,000');
    await tap('Pay', '[data-form]');
    expect(last().payload).toMatchObject({ amount_minor: 100_000, seen_seq: 44 });
  });

  it('[P-28] a ticked bill stays ticked after "the page changed"; one that is paid meanwhile does not', async () => {
    await openPage({}, PERMS, { answers: { PaySupplierFromCounter: [refused(409, 'SUPPLIER_CHANGED', { seen_seq: 44 })] } });
    await tap('Pay');
    await click($('[name="bill.B1"]'));
    await click($('[name="bill.B2"]'));
    type('amount', '1000');
    hub.pages['KT'] = two({ seen_seq: 44, bills: [bill('B1', '2026-12-16', 20_000, { open_minor: 0, state: 'paid' }), bill('B2', '2026-12-23', 22_000), bill('B3', '2026-12-24', 1_000)] });
    await tap('Pay', '[data-form]');
    expect(($('[name="bill.B2"]') as HTMLInputElement).checked).toBe(true);
    await tap('Pay', '[data-form]');
    expect(last().payload).toMatchObject({ bill_ids: ['B2'], amount_minor: 100_000 });
  });

  it('paisa and Urdu digits are typed as they are; a bill with paisa is paid whole', async () => {
    await openPage({ balance_minor: 105_750 });
    await tap('Pay');
    expect(amount()).toBe('1,057.50');
    type('amount', '۱۲۳۴٫۵');
    expect(amount()).toBe('1,234.5');
    type('amount', '1057.509x');
    await tap('Pay', '[data-form]');
    expect(last().payload).toMatchObject({ amount_minor: 105_750 });
  });

  it('[P-40] paying whom we owe nothing says what they have of ours', async () => {
    await openPage({ balance_minor: -500_000, bills: [] });
    await tap('Pay');
    expect(say('[data-form]')).toContain('They have of ours: Rs 5,000');
    expect(say('[data-form]')).not.toContain('We owe');
  });

  it('what we owe now is said only from the page read after the save', async () => {
    await openPage();
    await tap('Pay');
    type('amount', '1000');
    hub.pages['KT'] = two({ seen_seq: 41, balance_minor: 4_100_000 });
    await tap('Pay', '[data-form]');
    expect(say()).toContain('We owe Rs 41,000 now.');
    await tap('Pay');
    type('amount', '1000');
    hub.failRead = lost;
    await tap('Pay', '[data-form]');
    expect(say()).toContain('Paid Rs 1,000 to Karim Traders.');
    expect(say()).not.toMatch(/We owe Rs [\d,]+ now/);
  });

  it('[P7-06] the green line goes when the page moves on: approved, declined, or something new was written', async () => {
    const every = vi.spyOn(window, 'setInterval');
    const again = async () => {
      await act(async () => (every.mock.calls.at(-1)![0] as () => void)()); // the read of every 20 s
      await flush(6);
    };
    const waiting = { alert_id: 'AL', amount_minor: 100_000, direction: 'out' as const, requester_staff_id: 'S', requester_name: 'Usman' };
    await openPage({ used_minor: 1_000_000 });
    await tap('Pay');
    type('amount', '1000');
    hub.answers['PaySupplierFromCounter'] = [ok({ entry_id: 'E', seen_seq: 40, pending: { alert_id: 'AL' } })];
    hub.pages['KT'] = two({ waiting });
    await tap('Ask for approval', '[data-form]');
    expect(say()).toContain('Nothing is paid before it.');
    await again();
    expect(say(), 'it still waits').toContain('Nothing is paid before it.');
    hub.pages['KT'] = two({ seen_seq: 41, balance_minor: 4_100_000 });
    await again();
    expect(say()).toContain('Rs 41,000');
    expect(say()).not.toContain('Nothing is paid before it.');
  });

  it('a right that is gone takes the page away; no answer does not', async () => {
    await openPage();
    hub.failRead = lost;
    await tap('Pay');
    await tap('Cancel');
    expect(say('[data-balance]')).toContain('42,000');
    hub.failRead = refused(403, 'PERMISSION_DENIED');
    await tap('Pay');
    await tap('Cancel');
    expect($('[data-balance]')).toBeNull();
    expect(say()).toContain('Try again');
  });

  it('money back: at most what they have, into the counter or to the owner (P-29)', async () => {
    await openPage({ balance_minor: -500_000, bills: [] });
    expect(say('[data-balance]')).toContain('Rs 5,000 advance');
    await tap('More');
    await tap('They gave money back');
    type('amount', '6000');
    await tap('Save');
    expect(say('[role="alert"]')).toContain('They have only Rs 5,000 of ours.');
    type('amount', '5000');
    await tap('Save');
    expect(last().name).toBe('TakeSupplierMoneyBack');
    TakeSupplierMoneyBackPayload.parse(last().payload);
  });
});

describe('Reduce (picture 40)', () => {
  const reduce = async (b: Parameters<typeof bill>[3] = {}, h: Partial<FakeHub> = {}) => {
    await open({ pages: { KT: page([DELIVERY], { bills: [bill('B1', '2026-12-16', 14_000, b)] }) }, ...h });
    await click($('[data-supplier="KT"]'));
    await tap('More');
    await tap('Reduce the bill');
  };
  it('15 O-28: what was sent back at the door is said, never taken off twice', async () => {
    await reduce({ refused: [{ name: 'Chicken', stock_unit: 'g', qty: 1_000, charged: false }, { name: 'Onion', stock_unit: 'g', qty: 2_000, charged: true }] });
    expect(say('[data-refused=""]')).toBe('Chicken 1 kg was sent back at the door. The amount is already without it.');
    expect(say('[data-refused="charged"]')).toContain('it is still in the amount');
  });
  it('[P-16; QA P8B-40] a typed bill: nobody knows if its goods were in the stock, so after "sent back" it asks', async () => {
    await reduce({ kind: 'bill', what: 'Handi cut, bad', receipt_event_id: null });
    await click($('[name="reason"][value="sent_back"]'));
    type('amount', '1000');
    type('note', 'money came back');
    await tap('Save');
    expect(last().payload).toMatchObject({ reason: 'sent_back', amount_minor: 100_000 });
    expect(say()).toContain('Saved');
    expect(say('[data-stock-note]')).toContain('Did these goods come into your stock?');
    expect(say('[data-stock-note]')).toContain('If they never came in, there is nothing to do.');
    expect(say('[data-stock-note]')).not.toContain('Take out what went back');
    await tap('Take the goods out of the stock');
    expect(window.location.hash).toBe('#/inventory?page=waste&reason=sent_back');
  });
  it('says what the bill becomes; after "sent back" the stock is still to do, and the way to it', async () => {
    await reduce();
    await click($('[name="reason"][value="sent_back"]'));
    type('amount', '1000');
    expect(say('[data-form]')).toContain('The bill becomes Rs 13,000.');
    type('note', '2 bags were wet');
    await tap('Save');
    expect(last().payload).toEqual({ bill_id: 'B1', amount_minor: 100_000, reason: 'sent_back', date: TODAY, note: '2 bags were wet' });
    ReduceSupplierBillPayload.parse(last().payload);
    expect(say('[data-stock-note]')).toContain('The stock has not changed.');
    expect(say('[data-stock-note]')).toContain('Take out what went back');
    expect(say('[data-stock-note]')).not.toContain('Did these goods');
    await tap('Take the goods out of the stock');
    expect(window.location.hash).toBe('#/inventory?page=waste&reason=sent_back');
  });

  it('a day without a sheet: "Correct the delivery" first; only for goods sent back', async () => {
    await reduce({ day_has_sheet: false });
    await click($('[name="reason"][value="let_off"]'));
    expect($('[data-correct-first]')).toBeNull();
    await click($('[name="reason"][value="sent_back"]'));
    await tap('Correct the delivery');
    expect(window.location.hash).toBe('#/inventory?page=deliveries&receipt=R-B1');
  });

  it('already corrected 22,000 → 19,800: Save asks once more, never twice for the same goods', async () => {
    await reduce({ amount_minor: 1_980_000, open_minor: 1_980_000, first_amount_minor: 2_200_000 });
    await click($('[name="reason"][value="sent_back"]'));
    type('amount', '2200');
    type('note', 'back');
    await tap('Save');
    expect(hub.sent).toHaveLength(0);
    expect(say('.inv-dlg')).toContain('This delivery was already corrected: Rs 22,000 → Rs 19,800.');
    await tap('Yes, other goods went back');
    expect(hub.sent).toHaveLength(1);
  });

  it('never below 0, and no bill that is not one: to follow, paid from petty cash, reduced to 0', async () => {
    await reduce();
    await click($('[name="reason"][value="let_off"]'));
    type('amount', '14001');
    type('note', 'x');
    await tap('Save');
    expect(say('[role="alert"]')).toContain('This bill is only Rs 14,000.');
    expect(hub.sent).toHaveLength(0);
    m.unmount();
    m = mount();
    await reduce({ amount_minor: null, open_minor: 0, state: 'to_follow' });
    expect(say('.kh')).toContain('There is no bill to reduce.');
  });
});

describe('a bill, the opening balance, a move, an undo (pictures 37, 43)', () => {
  it('the same bill twice asks: "Already there" (P-15)', async () => {
    await openPage({}, PERMS, { answers: { AddSupplierBill: [refused(409, 'SUPPLIER_BILL_SAME', { bill_id: 'X', date: '2026-12-18', amount_minor: 8_000_000 })] } });
    await tap('Add a bill');
    type('what', 'Gas');
    type('amount', '80000');
    await tap('Save');
    AddSupplierBillPayload.parse(last().payload);
    expect(say('.inv-dlg')).toContain('Already there: Rs 80,000 on 18 Dec.');
    await tap('Yes, it is another bill');
    expect(last().payload).toMatchObject({ confirm_same: true, what: 'Gas', amount_minor: 8_000_000, date: TODAY });
    expect(hub.sent[1]!.id).not.toBe(hub.sent[0]!.id);
  });

  // the fixtures' today is 2026-12-28
  const oldBill = async (date: string, h: Partial<FakeHub> = {}) => {
    await openPage({}, PERMS, h);
    await tap('Add a bill');
    type('what', 'Gas');
    type('amount', '80000');
    type('date', date);
    await tap('Save');
  };

  it('[P-47, D-10] a bill of more than a year ago is asked about once, with its year; Yes sends it once', async () => {
    await oldBill('2006-12-29');
    expect(say('.inv-dlg')).toContain('29 December 2006, sure?');
    expect(hub.sent).toHaveLength(0);
    const yes = button('Yes, save', '.inv-dlg')!;
    await act(async () => {
      yes.click();
      yes.click();
    });
    await flush(8);
    expect(hub.sent.map((x) => x.payload)).toEqual([{ supplier_id: 'KT', date: '2006-12-29', amount_minor: 8_000_000, what: 'Gas' }]);
    expect(say()).toContain('Bill of Rs 80,000 saved.');
  });

  it('[P-47] the same day of last year is not asked about, the day before it is', async () => {
    await oldBill('2025-12-28');
    expect(hub.sent).toHaveLength(1);
    expect([isOldDate('2025-12-28', TODAY), isOldDate('2025-12-27', TODAY)]).toEqual([false, true]);
    // a leap day: 29 Feb counts as 28 Feb, and a year with one has 366 days
    expect([isOldDate('2027-02-28', '2028-02-29'), isOldDate('2027-02-27', '2028-02-29')]).toEqual([false, true]);
    expect([isOldDate('2028-03-01', '2029-03-01'), isOldDate('2028-02-29', '2029-03-01'), isOldDate('2027-03-01', '2028-03-01'), isOldDate('2027-02-28', '2028-03-01')]).toEqual([false, true, false, true]);
  });

  it('[P-47] "Change the date" keeps what was typed and goes back to the date; another old date is asked about again', async () => {
    await oldBill('2006-12-20');
    await tap('Change the date', '.inv-dlg');
    await act(async () => void (await new Promise((r) => setTimeout(r, 20))));
    expect($('.inv-dlg')).toBeNull();
    expect(document.activeElement?.getAttribute('name')).toBe('date');
    expect(['what', 'amount', 'date'].map((n) => ($(`[name="${n}"]`) as HTMLInputElement).value)).toEqual(['Gas', '80,000', '2006-12-20']);
    type('date', '2016-12-20');
    await tap('Save');
    expect(say('.inv-dlg')).toContain('20 December 2016, sure?');
    expect(hub.sent).toHaveLength(0);
    await tap('Change the date', '.inv-dlg');
    type('date', '2026-12-20');
    await tap('Save');
    expect(last().payload).toMatchObject({ date: '2026-12-20' });
  });

  it('[P-47] it comes before the hub asks about the same bill; neither that nor a lost answer asks about the date again', async () => {
    await oldBill('2006-12-18', { answers: { AddSupplierBill: [lost, refused(409, 'SUPPLIER_BILL_SAME', { bill_id: 'X', date: '2006-12-18', amount_minor: 8_000_000 })] } });
    await tap('Yes, save', '.inv-dlg');
    expect(hub.sent).toHaveLength(1);
    await tap('Save', '[data-form]');
    expect(hub.sent, 'the retry').toHaveLength(2);
    expect(say('.inv-dlg')).toContain('Already there: Rs 80,000 on 18 Dec 2006.');
    await tap('Yes, it is another bill', '.inv-dlg');
    expect(last().payload).toMatchObject({ confirm_same: true, date: '2006-12-18' });
  });

  it('[P-47] older bills: one question names each old date; Urdu says it in Urdu', async () => {
    await openPage({ opening_entered: false });
    await tap('More');
    await tap('Opening balance');
    for (const [i, date] of ['2006-12-10', '2019-03-03', '2026-11-05'].entries()) {
      if (i > 0) await tap('+ One more bill');
      type(`date.${i}`, date);
      type(`amount.${i}`, '500');
    }
    await tap('Save', '[data-form]');
    expect(say('.inv-dlg')).toContain('10 December 2006, 3 March 2019, sure?');
    expect(say('.inv-dlg')).not.toContain('November');
    await tap('Yes, save', '.inv-dlg');
    expect(hub.sent).toHaveLength(1);
    setLanguage('ur');
    expect(fullDay('2006-12-29').replace(/[\u2066-\u2069]/g, '').replace(/\u00a0/g, ' ')).toBe('29 دسمبر 2006');
    setLanguage('en');
  });

  it('[P-47] a payment by bank: the date first, then "more than we owe"; the counter has no date', async () => {
    await openPage({ balance_minor: 500_000 });
    await tap('Pay');
    await click($('[name="source"][value="bank"]'));
    type('amount', '6000');
    type('reference', 'TT-1');
    type('paid_on', '2025-12-27');
    await tap('Pay', '[data-form]');
    expect(say('.inv-dlg')).toContain('27 December 2025, sure?');
    await tap('Yes, save', '.inv-dlg');
    expect(say('.inv-dlg')).toContain('1,000 more');
    expect(hub.sent).toHaveLength(0);
    await click([...document.querySelectorAll('.inv-dlg button')].at(-1) ?? null);
    expect(hub.sent.map((x) => x.payload)).toEqual([expect.objectContaining({ paid_on: '2025-12-27', source: 'bank', confirm_advance: true })]);
  });

  it('the opening balance: older bills and an advance; what is already here is named, a bill to follow by its words (P-13, P-14)', async () => {
    await openPage({ opening_entered: false, bills: [bill('B1', '2026-12-16', 20_000), bill('B9', '2026-12-20', 0, { amount_minor: null, open_minor: 0, state: 'to_follow' })] });
    await tap('More');
    await tap('Opening balance');
    expect(say('[data-form]')).toContain('Delivery, 16 Dec: Rs 20,000');
    expect(say('[data-form]')).toContain('Delivery, 20 Dec. Its amount comes by itself. Do not enter it.');
    type('date.0', '2026-12-10');
    await tap('Save');
    expect(say('[role="alert"]')).toContain('Write the amount.');
    type('amount.0', '300000');
    await tap('+ One more bill');
    await tap('Save');
    expect(last()).toMatchObject({ name: 'EnterOpeningBalance', payload: { supplier_id: 'KT', bills: [{ date: '2026-12-10', amount_minor: 30_000_000 }] } });
    EnterOpeningBalancePayload.parse(last().payload);
  });

  it('a move says what is already paid and with whom it stays (P-17)', async () => {
    await open({ owed: owedView([owed('KT', 'Karim Traders', 14_000), owed('H', 'Haji', 0)]), pages: { KT: page([DELIVERY], { bills: [bill('B1', '2026-12-16', 20_000, { open_minor: 600_000, state: 'part_paid' })] }) } });
    await click($('[data-supplier="KT"]'));
    await click($('[data-line="d1"] button'));
    await tap('Change the supplier');
    expect(say('[data-form]')).toContain('Rs 14,000 is already paid. It stays with Karim Traders.');
    expect($('[name="settle"]')).toBeNull();
    await act(async () => $('[name="supplier"]')!.focus());
    expect($('[data-pick="KT"]')).toBeNull();
    await click($('[data-pick="H"]'));
    type('note', 'wrong one');
    await tap('Save');
    expect(last().payload).toEqual({ receipt_event_id: 'R-B1', supplier_id: 'H', note: 'wrong one' });
  });

  it('undo from an open drawer; from a closed one the drawer stays, and the right entry can go with it (P-30)', async () => {
    const paid = line('p1', '2026-12-20', 'paid', -8_900, { source: 'counter', can_undo: 'page', can_correct: true });
    await open({ pages: { KT: page([DELIVERY, paid], { bills: [bill('B1', '2026-12-16', 20_000, { open_minor: 1_110_000, state: 'part_paid' })] }) } });
    await click($('[data-supplier="KT"]'));
    await click($('[data-line="p1"] button'));
    await tap('Undo this entry');
    expect(say('[data-form]')).toContain('The drawer of 20 Dec does not change.');
    type('note', 'typed wrong');
    await click($('[name="right"]'));
    await tap('Undo and write the right one');
    expect(say('[role="alert"]')).toContain('This is the same entry.');
    type('amount', '9000');
    await tap('Undo and write the right one');
    expect(last()).toMatchObject({ name: 'UndoSupplierEntry', payload: { entry_id: 'p1', note: 'typed wrong', correct: { supplier_id: 'KT', amount_minor: 900_000, seen_seq: 40 } } });
    UndoSupplierEntryPayload.parse(last().payload);
  });

  it('an entry that cannot be undone by this person has no button', async () => {
    await open({ pages: { KT: page([line('p1', '2026-12-20', 'paid', -900, { source: 'owner' })]) } }, { 'manage-suppliers': ALLOW });
    await click($('[data-supplier="KT"]'));
    await click($('[data-line="p1"] button'));
    expect(say('[data-line-detail]')).not.toContain('Undo this entry');
  });
});

it('nothing can be sent while the hub is away; what was typed stays', async () => {
  await open({ pages: { KT: two() } }, PERMS, { online: false });
  await click($('[data-supplier="KT"]'));
  await tap('Add a bill');
  type('what', 'Gas');
  expect(button('Save').disabled).toBe(true);
  expect(($('[name="what"]') as HTMLInputElement).value).toBe('Gas');
});

describe('"Settle up" (P-35 – P-38, picture 47)', () => {
  const settle = async (over = {}, h: Partial<FakeHub> = {}) => {
    await openPage(over, PERMS, h);
    await tap('Settle up');
  };
  const says = async (v: string) => (type('claimed', v), await flush(4));

  it('yesterday, our balance, the difference in words; nothing to agree before both say the same', async () => {
    await settle({ after_minor: 2_500_000 });
    expect(($('[name="up_to"]') as HTMLInputElement).value).toBe('2026-12-27');
    expect(hub.asked.at(-1)).toContain('from=2026-10-01&to=2026-12-27');
    expect(say('[data-ours]')).toBe('Our balance, 27 DecRs 25,000');
    expect($('[data-difference]')).toBeNull();
    await says('27200');
    expect(say('[data-difference]')).toContain('They say Rs 2,200 more.');
    expect(say()).not.toContain('Agreed up to');
    await says('24000');
    expect(say('[data-difference]')).toContain('They say Rs 1,000 less.');
    await says('25000');
    expect($('[data-difference]')).toBeNull();
    expect(say()).toContain('Both say Rs 25,000.');
    await tap('Agreed up to 27 Dec');
    expect(last().name).toBe('AgreeSupplierBalance');
    expect(AgreeSupplierBalancePayload.parse(last().payload)).toEqual({ supplier_id: 'KT', up_to: '2026-12-27', claimed_minor: 2_500_000, seen_seq: 40 });
    expect($('[data-form="settle"]')).toBeNull();
    expect(say('[data-balance]')).toContain('Rs 42,000');
  });

  it('a difference is put right with the forms: they start with that day, and come back to what was typed', async () => {
    await settle({ after_minor: 2_500_000 });
    await says('27200');
    await tap('Add a bill');
    expect(($('[name="date"]') as HTMLInputElement).value).toBe('2026-12-27');
    type('what', 'Gas');
    type('amount', '2200');
    await flush(4);
    await tap('Save');
    expect(last().payload).toMatchObject({ date: '2026-12-27', amount_minor: 220_000 });
    expect(($('[name="claimed"]') as HTMLInputElement).value).toBe('27,200');
    await tap('Owner or bank paid');
    expect(($('[name="paid_on"]') as HTMLInputElement).value).toBe('2026-12-27');
    expect($('[value="counter"]')).toBeNull();
    await tap('Cancel');
    await tap('Reduce the bill');
    expect(($('[name="date"]') as HTMLInputElement).value).toBe('2026-12-27');
    await tap('Cancel');
    expect($('[data-form="settle"]')).not.toBeNull();
  });

  it('[08e P7B-01] back from a form that made both the same, a second tap on Save agrees nothing; the stock is still asked about after the days are agreed', async () => {
    await settle({ after_minor: 2_500_000, bills: [bill('B1', '2026-12-16', 14_000)] });
    await says('24500');
    await tap('Reduce the bill');
    await click($('[name="reason"][value="sent_back"]'));
    type('amount', '500');
    type('note', 'one was sour');
    await flush(4);
    hub.pages['KT'] = { ...hub.pages['KT']!, after_minor: 2_450_000 };
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: new Date(2026, 11, 28, 14, 5) });
    await tap('Save');
    expect(last().name).toBe('ReduceSupplierBill');
    expect(say()).toContain('Both say Rs 24,500.');
    const n = hub.sent.length;
    expect(button('Agreed up to 27 Dec').disabled).toBe(true);
    await tap('Agreed up to 27 Dec');
    expect(hub.sent.length).toBe(n);
    await act(async () => void vi.advanceTimersByTime(1_500));
    await tap('Agreed up to 27 Dec');
    expect(last().name).toBe('AgreeSupplierBalance');
    expect($('[data-form="settle"]')).toBeNull();
    expect(say()).toContain('The stock has not changed');
  });

  it('[P-28, 08e P7B-03] the answer is lost and the fresh page brings the agreed line: the button stays, sends the same entry again and says it is agreed', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: new Date(2026, 11, 28, 14, 5) });
    await settle({ after_minor: 2_500_000 }, { answers: { AgreeSupplierBalance: [lost] } });
    await says('25000');
    await tap('Agreed up to 27 Dec');
    const first = last();
    hub.pages['KT'] = { ...hub.pages['KT']!, agreed: { up_to: '2026-12-27', added: 0, added_minor: 0, added_from: null } };
    const n = hub.asked.length;
    await act(async () => void vi.advanceTimersByTime(20_000));
    await flush(6);
    expect(hub.asked.length).toBeGreaterThan(n);
    expect(say()).not.toContain('already');
    expect(say('[data-ours]')).toContain('Rs 25,000');
    await tap('Try again');
    expect(last()).toEqual(first);
    expect($('[data-form="settle"]')).toBeNull();
    expect(say()).toContain('Agreed up to 27 Dec.');
  });

  it.each([[0], [1], [2], [3]])('[08e P7B-09] after a lost answer the statement loads: %i fresh reads before the second tap', async (reads) => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: new Date(2026, 11, 28, 14, 5) });
    await settle({ after_minor: 2_500_000 }, { answers: { AgreeSupplierBalance: [lost] } });
    await says('25000');
    await tap('Agreed up to 27 Dec');
    hub.pages['KT'] = { ...hub.pages['KT']!, agreed: { up_to: '2026-12-27', added: 0, added_minor: 0, added_from: null } };
    for (let i = 0; i < reads; i += 1) {
      await act(async () => void vi.advanceTimersByTime(20_000));
      await flush(6);
    }
    await tap('Try again');
    await flush(6);
    expect(say()).not.toContain('Loading');
    expect($('[data-before]')).not.toBeNull();
    expect(say()).toMatch(/We owe .* now/);
  });

  it('[08e P7B-04] they say less: "Owner or bank paid" starts with the difference, not with the whole debt; they say more: with nothing', async () => {
    await settle({ after_minor: 1_250_000 });
    await says('7500');
    await tap('Owner or bank paid');
    expect(m.container.querySelector('h1, h2')?.textContent ?? say()).toContain('Owner or bank paid');
    expect(amount()).toBe('5,000');
    await tap('Cancel');
    await says('15000');
    await tap('Owner or bank paid');
    expect(amount()).toBe('');
  });

  it('[08e P7B-04] a bill without an amount up to that day is said beside our balance', async () => {
    const late = { ...bill('B9', '2026-12-28', 0), amount_minor: null, open_minor: 0, state: 'to_follow' as const };
    await settle({ after_minor: 1_250_000, bills: [{ ...late, bill_id: 'B8', date: '2026-12-20' }, late] });
    expect(say('[data-form="settle"]')).toContain('+ 1 bill without an amount');
  });

  it('[08e P7B-04] agreed up to today: it says so, and no later day is asked for', async () => {
    await settle({ agreed: { up_to: TODAY, added: 0, added_minor: 0, added_from: null } });
    expect(say('[data-form="settle"]')).toContain('Agreed up to today already.');
    expect(say('[data-form="settle"]')).not.toContain('Pick a later day');
  });

  it('[08e P7B-04] the agreed line opened, and its undo, say what was agreed, not Rs 0', async () => {
    const agreed = line('a1', '2026-12-20', 'agreed', 0, { amount_minor: 1_220_000, can_undo: 'page' });
    await open({ pages: { KT: page([agreed]) } });
    await click($('[data-supplier="KT"]'));
    await click($('[data-line="a1"] button'));
    expect(say('[data-line-detail]')).toContain('Rs 12,200');
    expect(say('[data-line-detail]')).not.toMatch(/Rs 0(?!\d)/);
    await tap('Undo this entry');
    expect(say('[data-form="undo"]')).toContain('Rs 12,200');
    expect(say('[data-form="undo"]')).not.toMatch(/Rs 0(?!\d)/);
  });

  it('[P-39, D-11] the row says what was agreed, not the balance of now; the undo form says it once', async () => {
    const at = line('g1', '2026-12-28', 'agreed', 0, { amount_minor: 1_220_000, can_undo: 'page' });
    const rows = page([line('b1', '2026-12-20', 'bill', 12_700, { what: 'Gas' }), at, line('g2', '2026-12-28', 'agreed', 0, { amount_minor: -500_000, undone: true }), line('g3', '2026-12-28', 'undone', 0, { amount_minor: -500_000, undoes: { kind: 'agreed', entry_id: 'g2' } })]).rows;
    await openPage({ rows });
    const row = (id: string) => say(`[data-line="${id}"] button`);
    expect([row('g1'), row('g2'), row('g3')]).toEqual(['Agreed up to 28 Dec: Rs 12,200', 'Agreed up to 28 Dec: Rs 5,000 advance', 'No longer agreed: up to 28 Dec, Rs 5,000 advance']);
    await click($('[data-line="g1"] button'));
    await tap('Undo this entry');
    expect(say('[data-form="undo"] p')).toBe('Agreed up to 28 Dec: Rs 12,200');
    m.unmount();
    m = mount();
    window.location.hash = '#/suppliers';
    setLanguage('ur');
    await openPage({ rows });
    expect(row('g1')).toBe('28 دسمبر تک حساب برابر: Rs 12,200');
  });

  it('[08e P7B-04] Urdu, picture 47: it WAS agreed, when something came after it', async () => {
    setLanguage('ur');
    await openPage({ agreed: { up_to: '2026-12-20', added: 1, added_minor: 220_000, added_from: '2026-12-18' } });
    expect(say('[data-agreed]')).toContain('تک حساب برابر تھا۔ اس کے بعد');
  });

  it('an agreed day is not picked again; the lines start after it, or with what came behind it', async () => {
    const agreed = { up_to: '2026-12-20', added: 1, added_minor: 220_000, added_from: '2026-12-18' };
    await settle({ agreed, after_minor: 4_200_000 });
    expect(hub.asked.at(-1)).toContain('from=2026-12-18&to=2026-12-27');
    setValue($('[name="up_to"]'), '2026-12-20');
    await flush(4);
    expect(say()).toContain('Agreed up to 20 Dec already. Pick a later day.');
    expect($('[data-ours]')).toBeNull();
  });

  it('an advance: what they hold of ours, never a minus', async () => {
    await settle({ after_minor: -500_000, balance_minor: -500_000 });
    expect(say('[data-ours]')).toContain('Rs 5,000');
    await says('3000');
    expect(say('[data-difference]')).toContain('They say Rs 2,000 less advance.');
    await says('5000');
    await tap('Agreed up to 27 Dec');
    expect(last().payload).toMatchObject({ claimed_minor: -500_000 });
  });

  it('[P-28] somebody wrote meanwhile: nothing is agreed, the page is read again', async () => {
    await settle({ after_minor: 2_500_000 }, { answers: { AgreeSupplierBalance: [refused(409, 'SUPPLIER_CHANGED')] } });
    await says('25000');
    const n = hub.asked.length;
    await tap('Agreed up to 27 Dec');
    expect(hub.asked.length).toBeGreaterThan(n);
    expect($('[data-form="settle"]')).not.toBeNull();
    expect(say('[role="alert"]')).not.toBe('');
  });

  it('[P-37] the head says what came behind the agreed day, and the line is marked', async () => {
    await open({ pages: { KT: page([DELIVERY, { ...DELIVERY2, added_after: true }], { agreed: { up_to: '2026-12-27', added: 1, added_minor: 220_000, added_from: '2026-12-23' } }) } });
    await click($('[data-supplier="KT"]'));
    expect(say('[data-agreed]')).toBe('Agreed up to 27 Dec. 1 entry was added after that: Rs 2,200.');
    expect(say('[data-line="d2"]')).toContain('added after you agreed');
    expect(say('[data-line="d1"]')).not.toContain('added after you agreed');
  });
});
