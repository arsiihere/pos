// 14 v0.3 §9 (T-4 – T-13): the supplier commands and queries through the real hub. Names and amounts are invented; the
// counter limit is Rs 10,000, written here as 10_000 minor.
import { balanceOf } from '@pos/domain';
import type { SupplierOwed, SuppliersOwedResponse, SupplierStatementResponse, SuppliersToPayResponse } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hubBilling } from '../../src/billing/defaults';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { AgreeSupplierBalance } from '../../src/suppliers/commands/bills';
import { linesOf } from '../../src/suppliers/reads';
import { undoFor } from '../../src/suppliers/undo-rules';
import { currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { answer, post, type Reply, type Who } from '../billing/fixtures';
import { closeSheetDay, openNextSheetDay, startSheetKit, SX, type SheetKit } from '../inventory/fixtures/sheet';

let kit: SheetKit;
let n = 0;
const cid = () => `sup-${(n += 1)}`;
const db = () => kit.hub.deps.db;
const LIMIT = 10_000;

beforeEach(async () => {
  kit = await startSheetKit();
  await good(send('record-petty-cash', 'RecordPettyCash', { kind: 'in', amount_minor: 500_000, category_id: 'other' }));
  useConfig({});
});
afterEach(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  await kit.hub.close();
});

function useConfig(more: Record<string, unknown>): void {
  const entry = currentConfigEntry()!;
  const now = entry.config;
  const { settings, jurisdiction, tax_profiles } = hubBilling(now);
  const config = {
    ...now,
    billing: { ...settings, petty_cash_limit_minor: LIMIT, jurisdiction, tax_profiles: tax_profiles.map((t) => ({ tax_class_id: t.tax_profile_id, name: t.tax_profile_id, taxes: t.taxes })) } as never,
    suppliers: [
      { supplier_id: 'A', name: 'Karim Meat', cadence: 'weekly', late_after_days: 7, active: true },
      { supplier_id: 'B', name: 'Lahore Dairy', cadence: 'daily', late_after_days: null, active: true },
      { supplier_id: 'OLD', name: 'Old Shop', cadence: null, late_after_days: null, active: false },
    ],
    ...more,
  };
  swapBranchConfig({ ...entry, config });
}

const send = (route: string, type: string, payload: unknown, who: Who = kit.manager, id = cid()): Promise<Reply> => {
  kit.hub.clock.advance(1_000);
  return post(kit.hub, who, route, type, payload as never, id);
};
async function good(r: Promise<Reply>): Promise<Record<string, string>> {
  const got = await r;
  expect(got.status, JSON.stringify(got.error)).toBe(200);
  return got.result as Record<string, string>;
}
async function code(r: Promise<Reply>): Promise<string> {
  const got = await r;
  expect(got.status).not.toBe(200);
  return got.error!.code;
}
async function get<T>(path: string, who: Who = kit.manager): Promise<T> {
  const res = await kit.hub.app.inject({ method: 'GET', url: `/queries/${path}`, headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken } });
  if (res.statusCode !== 200) throw Object.assign(new Error(res.body), { status: res.statusCode, code: (res.json() as { error: { code: string } }).error.code });
  return (res.json() as { data: T }).data;
}
const seen = (s: string) => linesOf(db(), s).at(-1)?.seq ?? 0;
const balance = (s: string) => balanceOf(linesOf(db(), s));
const drawer = (who: Who) => db().prepare(`SELECT expected_cash_minor FROM shifts WHERE staff_id = ? AND state = 'open'`).pluck().get(who.staffId) as number;
const count = (type: string) => db().prepare('SELECT COUNT(*) FROM events WHERE event_type = ?').pluck().get(type) as number;
const lineOf = (s: string, kind: string) => linesOf(db(), s).filter((l) => l.kind === kind).at(-1)!;

const goods = (amount: number | null, more: Record<string, unknown> = {}, who: Who = kit.storeKeeper) =>
  send('receive-goods', 'ReceiveGoods', { lines: [{ stock_item_id: SX.beef, unit_name: 'kg', qty_num: 1, confirm_large: true, ...(amount === null ? {} : { price_total_minor: String(amount), confirm_large_price: true }) }], ...more }, who);
const bill = (supplier_id: string, amount_minor: number, more: Record<string, unknown> = {}) => send('add-supplier-bill', 'AddSupplierBill', { supplier_id, date: kit.business_date, amount_minor, what: 'Gas cylinder', ...more });
const pay = (supplier_id: string, amount_minor: number, more: Record<string, unknown> = {}, who: Who = kit.manager) =>
  send('pay-supplier-from-counter', 'PaySupplierFromCounter', { supplier_id, amount_minor, seen_seq: seen(supplier_id), ...more }, who);
const owner = (supplier_id: string, amount_minor: number, more: Record<string, unknown> = {}) =>
  send('record-supplier-payment', 'RecordSupplierPayment', { supplier_id, source: 'owner', amount_minor, paid_on: kit.business_date, seen_seq: seen(supplier_id), note: 'cash at home', ...more });
const undo = (entry_id: string, more: Record<string, unknown> = {}, who: Who = kit.manager) => send('undo-supplier-entry', 'UndoSupplierEntry', { entry_id, note: 'typed wrong', ...more }, who);
const statement = (supplier_id: string, from = '2020-01-01', to = '2099-12-31') => get<SupplierStatementResponse>(`supplier-statement?supplier_id=${supplier_id}&from=${from}&to=${to}`);

describe('receiving (P-19, P-15, P-14)', () => {
  it('[T-8] pay later, from the counter, owner paid, already paid: each leaves the right debt and moves no drawer', async () => {
    const before = drawer(kit.manager);
    const a = await good(goods(3_000, { supplier_id: 'A', settle: 'later' }));
    expect(balance('A')).toBe(3_000);
    expect(a).toMatchObject({ bill_id: expect.any(String) as string, seen_seq: seen('A') });
    await good(goods(4_000, { supplier_id: 'A', settle: 'counter' }));
    expect(balance('A')).toBe(7_000);
    await good(goods(5_000, { supplier_id: 'A', settle: 'owner', note: 'he paid at home' }));
    expect(balance('A')).toBe(7_000);
    expect(lineOf('A', 'paid')).toMatchObject({ source: 'owner', debt_minor: -5_000, shift_id: null });
    await good(goods(6_000, { supplier_id: 'A', settle: 'petty_cash' }));
    expect(balance('A')).toBe(7_000);
    expect(drawer(kit.manager)).toBe(before);
    const { suppliers } = await get<SuppliersToPayResponse>('suppliers-to-pay');
    expect(suppliers).toMatchObject([{ supplier_id: 'A', name: 'Karim Meat', bills: [{ open_minor: 4_000 }] }]);
  });

  it('[P-21] the Cash desk hears what an advance already covers of a marked bill', async () => {
    await good(owner('A', 5_000, { confirm_advance: true }));
    expect(await good(goods(9_500, { supplier_id: 'A', settle: 'counter' }))).toMatchObject({ open_minor: 4_500 }); // [P7-17]
    const r = await get<SuppliersToPayResponse>('suppliers-to-pay');
    expect(r.suppliers).toMatchObject([{ bills: [{ kind: 'delivery', date: r.today, amount_minor: 9_500, open_minor: 4_500, advance_minor: 5_000 }] }]);
  });

  it('owner paid: an advance they hold comes off first', async () => {
    await good(owner('A', 2_000, { confirm_advance: true }));
    expect(await good(goods(5_000, { supplier_id: 'A', settle: 'owner', note: 'x' }))).toMatchObject({ open_minor: 0 });
    expect(lineOf('A', 'paid').debt_minor).toBe(-3_000);
    expect(balance('A')).toBe(0);
  });

  it('an amount to follow is paid later or was paid already; no supplier owes nothing and stands apart', async () => {
    expect(await code(goods(null, { supplier_id: 'A', settle: 'counter' }))).toBe('VALIDATION_FAILED');
    await good(goods(null, { supplier_id: 'A', settle: 'later' }));
    await good(goods(900));
    const owed = await get<SuppliersOwedResponse>('suppliers-owed');
    expect(owed).toMatchObject({ total_owed_minor: 0, to_follow: 1, no_supplier: [{ amount_minor: 900, by_name: expect.any(String) as string, typed: null, goods: [expect.any(String) as string] }] });
    // [P-4, P7-12] an inactive one with nothing open is still there, last
    expect(owed.suppliers.at(-1)).toMatchObject({ supplier_id: 'OLD', active: false, balance_minor: 0 });
    expect(await code(goods(900, { supplier_id: 'OLD', settle: 'later' }))).toBe('SUPPLIER_INACTIVE');
    expect(await code(goods(900, { supplier_id: 'NOBODY', settle: 'later' }))).toBe('SUPPLIER_NOT_FOUND');
  });

  it('[P-15] the same amount on the same day asks once; a typed bill asks against yesterday\'s delivery too', async () => {
    await good(goods(2_000, { supplier_id: 'B', settle: 'later' }));
    expect(await code(goods(2_000, { supplier_id: 'B', settle: 'later' }))).toBe('SUPPLIER_BILL_SAME');
    await good(goods(2_000, { supplier_id: 'B', settle: 'later', confirm_same: true }));
    await closeSheetDay(kit);
    await openNextSheetDay(kit);
    useConfig({});
    await good(goods(2_000, { supplier_id: 'B', settle: 'later' })); // milk every morning
    expect(await code(bill('B', 2_000))).toBe('SUPPLIER_BILL_SAME');
    await good(bill('B', 2_000, { confirm_same: true }));
    // the first amount written later
    const late = await good(goods(null, { supplier_id: 'B', settle: 'later' }));
    const write = (more = {}) => send('price-receipt', 'PriceReceipt', { event_id: late.bill_id, seen_price_event_id: null, lines: [{ line_no: 1, price_total_minor: '2000', confirm_large_price: true }], ...more }, kit.storeKeeper);
    expect(await code(write())).toBe('SUPPLIER_BILL_SAME');
    await good(write({ confirm_same: true }));
    expect(balance('B')).toBe(10_000);
  });

  it('[T-9, P-14] an older delivery never comes onto a page with an opening balance', async () => {
    const loose = await good(goods(700));
    const receipt = db().prepare('SELECT event_id FROM inventory_receipts ORDER BY seq DESC LIMIT 1').pluck().get() as string;
    expect(loose.bill_id).toBeUndefined();
    const opening = (more = {}) => send('enter-opening-balance', 'EnterOpeningBalance', { supplier_id: 'A', bills: [{ date: '2023-01-02', amount_minor: 42_000 }], advance_minor: 2_000, ...more });
    const { entry_id } = (await good(opening())) as { entry_id: string };
    expect(balance('A')).toBe(40_000);
    expect(await code(opening())).toBe('SUPPLIER_OPENING_EXISTS');
    const change = { receipt_event_id: receipt, supplier_id: 'A', note: 'it was his', settle: 'later' };
    expect(await code(send('change-delivery-supplier', 'ChangeDeliverySupplier', change))).toBe('SUPPLIER_BILL_IN_OPENING');
    await good(undo(entry_id));
    expect(balance('A')).toBe(0);
    await good(send('change-delivery-supplier', 'ChangeDeliverySupplier', change));
    expect(balance('A')).toBe(700);
  });
});

describe('corrections of a delivery (P-10, P-16)', () => {
  const correct = (event_id: unknown, amount: number, more: Record<string, unknown> = {}, who: Who = kit.storeKeeper) =>
    send('reverse-inventory-entry', 'ReverseInventoryEntry', {
      event_id, note: 'less came',
      replacement: { lines: [{ stock_item_id: SX.beef, unit_name: 'kg', qty_num: 1, confirm_large: true, price_total_minor: String(amount), confirm_large_price: true, from_line_no: 1 }], seen_price_event_id: null, ...more },
    }, who);

  it('[T-7] keeps its supplier and is one line; paid money stays; the next correction follows', async () => {
    const { bill_id } = await good(goods(22_000, { supplier_id: 'A', settle: 'later' }));
    await good(owner('A', 22_000));
    const { replacement_ref } = (await good(correct(bill_id, 20_900))) as unknown as { replacement_ref: { grn_id: string } };
    expect(replacement_ref.grn_id).toBeDefined();
    expect(balance('A')).toBe(-1_100);
    expect(linesOf(db(), 'A').map((l) => [l.kind, l.debt_minor])).toEqual([['delivery', 22_000], ['paid', -22_000], ['amount_changed', -1_100]]);
    const [now] = (await get<{ receipts: Array<{ event_id: string; supplier: string; bill: unknown }> }>('receipts?show=all', kit.storeKeeper)).receipts;
    expect(now).toMatchObject({ supplier: 'Karim Meat', bill: { bill_id, supplier_id: 'A', settle: 'later', paid_minor: 20_900, sent_back_minor: 0 } });
    // to another supplier: the debt goes with it, the payment stays
    await good(correct(now!.event_id, 20_900, { supplier_id: 'B' }));
    expect([balance('A'), balance('B')]).toEqual([-22_000, 20_900]);
    await good(send('reverse-inventory-entry', 'ReverseInventoryEntry', { event_id: db().prepare('SELECT receipt_event_id FROM supplier_bills WHERE bill_id = ?').pluck().get(bill_id), note: 'never came' }, kit.storeKeeper));
    expect(balance('B')).toBe(0);
  });

  it('[P7-10, P7-11, P-33] 08\'s reason stands on the line; a moved delivery keeps its goods and says where it is', async () => {
    const { bill_id } = await good(goods(22_000, { supplier_id: 'A', settle: 'later' }));
    await good(send('price-receipt', 'PriceReceipt', { event_id: bill_id, seen_price_event_id: null, lines: [{ line_no: 1, price_total_minor: '21000', confirm_large_price: true }], note: 'sour milk' }, kit.storeKeeper));
    const at = db().prepare('SELECT price_event_id FROM inventory_receipts WHERE event_id = ?').pluck().get(bill_id) as string | null;
    await good(correct(bill_id, 20_900, { seen_price_event_id: at }));
    const receipt = () => db().prepare('SELECT receipt_event_id FROM supplier_bills WHERE bill_id = ?').pluck().get(bill_id) as string;
    await good(send('change-delivery-supplier', 'ChangeDeliverySupplier', { receipt_event_id: receipt(), supplier_id: 'B', note: 'it was theirs' }));
    const a = (await statement('A')).rows;
    expect(a.map((r) => [r.kind, r.note, r.items.length, r.moved_to ?? null])).toEqual([
      ['delivery', null, 1, null],
      ['amount_changed', 'sour milk', 1, null],
      ['amount_changed', 'less came', 1, null],
      ['moved_out', 'it was theirs', 1, 'Lahore Dairy'],
    ]);
    await good(send('reverse-inventory-entry', 'ReverseInventoryEntry', { event_id: receipt(), note: 'never came' }, kit.storeKeeper));
    expect((await statement('B')).rows.at(-1)).toMatchObject({ kind: 'undone', note: 'never came' });
  });

  it('[P-17, KR-30, P7-30] the reason of a delivery that gets its supplier, and of one that comes from another, stands on its line', async () => {
    await good(goods(800));
    const receipt_event_id = db().prepare('SELECT receipt_event_id FROM supplier_bills').pluck().get() as string;
    const change = (supplier_id: string, note: string, more = {}) => send('change-delivery-supplier', 'ChangeDeliverySupplier', { receipt_event_id, supplier_id, note, ...more });
    await good(change('A', 'came with the milk', { settle: 'later' }));
    expect((await statement('A')).rows).toMatchObject([{ kind: 'delivery', note: 'came with the milk' }]);
    await good(change('B', 'it was theirs'));
    await good(change('A', 'no, it was his'));
    expect((await statement('A')).rows.map((r) => [r.kind, r.note])).toEqual([['delivery', 'came with the milk'], ['moved_out', 'it was theirs'], ['moved_in', 'no, it was his']]);
    expect((await statement('B')).rows.map((r) => [r.kind, r.note])).toEqual([['moved_in', 'it was theirs'], ['moved_out', 'no, it was his']]);
    await good(goods(500, { supplier_id: 'B', settle: 'later' }));
    expect((await statement('B')).rows.at(-1)).toMatchObject({ kind: 'delivery', note: null });
  });

  it('[P-16] a bill is reduced by at most itself; undone, it takes the reduction with it', async () => {
    const { bill_id } = await good(goods(22_000, { supplier_id: 'A', settle: 'later' }));
    const reduce = (amount_minor: number, more = {}) => send('reduce-supplier-bill', 'ReduceSupplierBill', { bill_id, amount_minor, reason: 'sent_back', date: kit.business_date, note: '2 kg bad', ...more });
    const { entry_id } = (await good(reduce(2_200))) as { entry_id: string };
    expect(balance('A')).toBe(19_800);
    expect(await code(reduce(19_801))).toBe('VALIDATION_FAILED');
    expect(await code(reduce(1, { date: '2020-01-01' }))).toBe('VALIDATION_FAILED');
    await good(send('reverse-inventory-entry', 'ReverseInventoryEntry', { event_id: bill_id, note: 'never came' }, kit.storeKeeper));
    expect(balance('A')).toBe(0);
    expect(await code(undo(entry_id))).toBe('SUPPLIER_ENTRY_UNDONE');
    expect(await code(reduce(1))).toBe('SUPPLIER_BILL_NOT_FOUND');
  });

  it('[T-13, I-3] "sent back" takes the goods out of the stock, raw only', async () => {
    await good(goods(1_000, { supplier_id: 'A', settle: 'later' }));
    const waste = (stage: string) => send('record-waste', 'RecordWaste', { stage, stock_item_id: SX.beef, unit_name: 'g', qty_num: 200, reason: 'sent_back' }, kit.storeKeeper);
    await good(waste('raw'));
    expect(db().prepare(`SELECT move || ' ' || qty_stock_units FROM inventory_moves ORDER BY seq DESC LIMIT 1`).pluck().get()).toBe('waste_raw 200');
    expect(await code(waste('cooked'))).toBe('VALIDATION_FAILED');
    expect(balance('A')).toBe(1_000);
  });
});

describe('the counter (P-22 – P-25, P-28, P-29)', () => {
  it('[T-4] the limit is one supplier\'s, over the whole day: 6,000 + 5,000 asks, two suppliers of 6,000 do not', async () => {
    await good(bill('A', 50_000));
    await good(bill('B', 50_000));
    const before = drawer(kit.manager);
    expect(await good(pay('A', 6_000))).not.toHaveProperty('pending');
    expect(await good(pay('B', 6_000))).not.toHaveProperty('pending');
    expect(drawer(kit.manager)).toBe(before - 12_000);
    expect(await good(pay('A', 5_000))).toHaveProperty('pending');
    expect(balance('A')).toBe(44_000);
    expect(count('SupplierPaid')).toBe(2);
    // the page says so before the tap
    expect(await statement('A')).toMatchObject({ used_minor: 6_000, limit_minor: LIMIT, waiting: { amount_minor: 5_000, direction: 'out' } });
  });

  it('[T-5] approved: both are written, and it does not use the day\'s limit up (KO-3)', async () => {
    const { entry_id } = (await good(bill('A', 50_000))) as { entry_id: string };
    const asked = (await good(pay('A', 22_000, { bill_ids: [entry_id], note: 'for the gas' }))) as unknown as { entry_id: string; pending: { alert_id: string } };
    expect(await code(pay('A', 100))).toBe('SUPPLIER_PAYMENT_WAITING');
    expect(await code(owner('A', 100))).toBe('SUPPLIER_PAYMENT_WAITING');
    await good(bill('A', 1_000)); // bills go on
    const cards = await get<{ requests: Array<{ alert_id: string; money: unknown; note_now?: string }> }>('requests-to-answer', kit.owner);
    expect(cards.requests).toMatchObject([{ alert_id: asked.pending.alert_id, note_now: 'for the gas', money: { direction: 'out', supplier: { name: 'Karim Meat', owed_minor: 51_000, bills: [{ date: kit.business_date, amount_minor: 50_000 }] } } }]);
    expect((await answer(kit.hub, kit.owner, asked.pending.alert_id, 'approve')).status).toBe(200);
    expect(balance('A')).toBe(29_000);
    expect(lineOf('A', 'paid')).toMatchObject({ entry_id: asked.entry_id, approved: true, picks: [entry_id] });
    expect(count('PettyCashOut')).toBe(1);
    expect(await good(pay('A', 500))).not.toHaveProperty('pending');
  });

  it('[T-5] declined: nothing is written, and the page says who', async () => {
    await good(bill('A', 50_000));
    const { pending } = (await good(pay('A', 22_000))) as unknown as { pending: { alert_id: string } };
    expect((await answer(kit.hub, kit.owner, pending.alert_id, 'reject')).status).toBe(200);
    expect(count('SupplierPaid')).toBe(0);
    expect(await statement('A')).toMatchObject({ waiting: null, last_refused: { why: 'declined', amount_minor: 22_000 } });
  });

  it('[P-24, P7-03] the note of the one who asks is on the card of the one who answers', async () => {
    await good(bill('A', 50_000));
    const { pending } = (await good(pay('A', 22_000, { note: 'he waits outside' }))) as unknown as { pending: { alert_id: string } };
    expect(await get(`request-note?alert_id=${pending.alert_id}`, kit.owner)).toMatchObject({ note: 'he waits outside' });
    expect(JSON.stringify(db().prepare('SELECT * FROM alerts WHERE alert_id = ?').get(pending.alert_id))).not.toContain('he waits');
  });

  it('[P-24, P7-28] after the answer the inbox still names the supplier, for both; no name is stored on an alert', async () => {
    await good(bill('A', 50_000));
    const { pending } = (await good(pay('A', 22_000))) as unknown as { pending: { alert_id: string } };
    const id = pending.alert_id;
    expect((await answer(kit.hub, kit.owner, id, 'reject')).status).toBe(200);
    type Inbox = { alerts: Array<{ alert_id: string; kind: string; money?: unknown }> };
    const named = { direction: 'out', supplier: { name: 'Karim Meat', owed_minor: 50_000, bills: [] } };
    const row = (await get<Inbox>('alerts-inbox', kit.owner)).alerts.find((a) => a.alert_id === id);
    expect(row).toMatchObject({ kind: 'petty_cash', state: 'closed', money: named });
    const result = (await get<Inbox>('alerts-inbox')).alerts.find((a) => a.kind === 'request_result');
    expect(result).toMatchObject({ outcome: 'rejected', money: named });
    expect(JSON.stringify(db().prepare('SELECT * FROM alerts').all())).not.toContain('Karim');
  });

  it('[T-5] what was asked for no longer fits: the approval is refused; a bill that goes withdraws it', async () => {
    const { entry_id } = (await good(bill('A', 22_000))) as { entry_id: string };
    const { pending } = (await good(pay('A', 22_000, { bill_ids: [entry_id] }))) as unknown as { pending: { alert_id: string } };
    const less = (await good(send('reduce-supplier-bill', 'ReduceSupplierBill', { bill_id: entry_id, amount_minor: 2_000, reason: 'let_off', date: kit.business_date, note: 'x' }))) as { entry_id: string };
    expect(await answer(kit.hub, kit.owner, pending.alert_id, 'approve')).toMatchObject({ status: 409, error: { code: 'SUPPLIER_CHANGED' } });
    await good(undo(less.entry_id));
    await good(undo(entry_id));
    expect(db().prepare('SELECT close_reason FROM alerts WHERE alert_id = ?').pluck().get(pending.alert_id)).toBe('obsolete');
    expect(await statement('A')).toMatchObject({ balance_minor: 0, last_refused: { why: 'changed' } });
  });

  it('[T-10] two tablets pay: the second sees that the page changed; the same command twice is one', async () => {
    await good(bill('A', 8_000));
    const seen_seq = seen('A');
    const id = cid();
    const first = await good(pay('A', 3_000, { seen_seq }, kit.manager));
    expect(await code(pay('A', 3_000, { seen_seq }))).toBe('SUPPLIER_CHANGED');
    const body = { supplier_id: 'A', amount_minor: 1_000, seen_seq: seen('A') };
    const one = await good(send('pay-supplier-from-counter', 'PaySupplierFromCounter', body, kit.manager, id));
    const again = await good(send('pay-supplier-from-counter', 'PaySupplierFromCounter', body, kit.manager, id));
    expect(again).toEqual(one);
    expect(first.entry_id).not.toBe(one.entry_id);
    expect(balance('A')).toBe(4_000);
  });

  it('[P-27] more than is owed needs the second tap and stands as an advance', async () => {
    await good(bill('A', 1_000));
    expect(await code(pay('A', 1_500))).toBe('SUPPLIER_OVERPAID');
    await good(pay('A', 1_500, { confirm_advance: true }));
    expect(balance('A')).toBe(-500);
    expect(await get<SuppliersOwedResponse>('suppliers-owed')).toMatchObject({ total_owed_minor: 0, total_advance_minor: 500 });
  });

  it('[T-11] money back: at most their advance; into the drawer or to the owner', async () => {
    await good(owner('A', 9_000, { confirm_advance: true }));
    const back = (amount_minor: number) => send('take-supplier-money-back', 'TakeSupplierMoneyBack', { supplier_id: 'A', amount_minor, seen_seq: seen('A') });
    expect(await code(back(9_001))).toBe('SUPPLIER_BACK_TOO_MUCH');
    const before = drawer(kit.manager);
    await good(back(4_000));
    expect([balance('A'), drawer(kit.manager)]).toEqual([-5_000, before + 4_000]);
    await good(send('record-supplier-payment', 'RecordSupplierPayment', { supplier_id: 'A', direction: 'back', source: 'bank', reference: 'TX-1', amount_minor: 5_000, paid_on: kit.business_date, seen_seq: seen('A') }));
    expect([balance('A'), drawer(kit.manager)]).toEqual([0, before + 4_000]);
  });
});

describe('undo (P-30)', () => {
  it('[T-6] in an open shift the drawer and the limit come back; once only', async () => {
    await good(bill('A', 50_000));
    const before = drawer(kit.manager);
    const { entry_id } = (await good(pay('A', 6_000))) as { entry_id: string };
    expect(await code(undo(entry_id, {}, kit.storeKeeper))).toBe('PERMISSION_DENIED');
    expect(await code(undo(entry_id, { correct: { supplier_id: 'A', amount_minor: 5, seen_seq: seen('A') } }))).toBe('VALIDATION_FAILED');
    await good(undo(entry_id));
    expect([balance('A'), drawer(kit.manager)]).toEqual([50_000, before]);
    expect(await code(undo(entry_id))).toBe('SUPPLIER_ENTRY_UNDONE');
    expect(await good(pay('A', 9_000))).not.toHaveProperty('pending');
  });

  it('[T-6] after the shift only the page changes, and the right entry comes with it, in no limit', async () => {
    await good(bill('A', 50_000));
    const { entry_id } = (await good(pay('A', 8_900))) as { entry_id: string };
    const date = kit.business_date;
    await closeSheetDay(kit);
    await openNextSheetDay(kit);
    useConfig({});
    const out = count('PettyCashOut') + count('PettyCashIn');
    const row = (await statement('A')).rows.find((r) => r.entry_id === entry_id)!;
    expect(row).toMatchObject({ can_undo: 'page', can_correct: true, balance_minor: 41_100 });
    await good(undo(entry_id, { correct: { supplier_id: 'A', amount_minor: 9_000, seen_seq: seen('A') } }));
    // P7-31: the reason stands on the entry that is right now too, the one the owner's list shows (P-33)
    expect((await statement('A')).rows.filter((r) => r.note === 'typed wrong').map((r) => [r.kind, r.debt_minor])).toEqual([['undone', 8_900], ['paid', -9_000]]);
    expect(balance('A')).toBe(41_000);
    expect(count('PettyCashOut') + count('PettyCashIn')).toBe(out);
    expect(lineOf('A', 'paid')).toMatchObject({ date, shift_id: null, corrects_entry_id: entry_id, source: 'counter' });
    expect(await statement('A')).toMatchObject({ used_minor: 0 });
    expect(await good(pay('A', 10_000))).not.toHaveProperty('pending');
  });
});

describe('rights, names, reads', () => {
  it('[T-12] the store keeper names a supplier and sees no money', async () => {
    const added = (await good(send('add-supplier', 'AddSupplier', { name: '  Ali   Sabzi ' }, kit.storeKeeper))) as { supplier_id: string; name: string };
    expect(added.name).toBe('Ali Sabzi');
    expect(await code(send('add-supplier', 'AddSupplier', { name: 'ALI SABZI' }))).toBe('SUPPLIER_NAME_TAKEN');
    const list = await get<{ suppliers: Array<Record<string, unknown>> }>('suppliers', kit.storeKeeper);
    expect(list.suppliers.map((s) => s.name)).toEqual(['Ali Sabzi', 'Karim Meat', 'Lahore Dairy', 'Old Shop']);
    await good(goods(500, { supplier_id: added.supplier_id, settle: 'later' }));
  });

  it('[P-39] each row follows from the one above; the head is the sum of all', async () => {
    await good(send('enter-opening-balance', 'EnterOpeningBalance', { supplier_id: 'A', bills: [{ date: '2023-01-02', amount_minor: 42_000 }] }));
    const { bill_id } = await good(goods(3_000, { supplier_id: 'A', settle: 'later' }));
    await good(pay('A', 5_000));
    const all = await statement('A');
    let running = all.before_minor;
    for (const r of all.rows) expect(r.balance_minor).toBe((running += r.debt_minor));
    expect(all).toMatchObject({ balance_minor: 40_000, after_minor: 40_000, opening_entered: true, seen_seq: seen('A') });
    expect(all.rows.at(-1)!.paid).toMatchObject([{ date: '2023-01-02', amount_minor: 5_000 }]);
    expect(all.rows.find((r) => r.bill_id === bill_id)!.items).toMatchObject([{ unit_name: 'kg', qty_num: 1 }]);
    expect(await statement('A', kit.business_date)).toMatchObject({ before_minor: 42_000, after_minor: 40_000 });
    const [a] = (await get<SuppliersOwedResponse>('suppliers-owed')).suppliers as [SupplierOwed];
    expect(a).toMatchObject({ supplier_id: 'A', balance_minor: 40_000, open_bills: 2, late_bills: 1, late_minor: 37_000, oldest_open: '2023-01-02' });
  });

  it('[P-41, P7-01] goods sent back knows its delivery and the goods, also when the delivery is not in the period', async () => {
    const { bill_id } = await good(goods(3_000, { supplier_id: 'A', settle: 'later' }));
    await good(send('reduce-supplier-bill', 'ReduceSupplierBill', { bill_id, amount_minor: 1_000, reason: 'sent_back', date: kit.business_date, note: '2 kg bad' }));
    const rows = (await statement('A')).rows;
    const [came, back] = ['delivery', 'reduced'].map((k) => rows.find((r) => r.kind === k)!);
    expect(back!.receipt_event_id).toBe(came!.receipt_event_id);
    expect(back!.items).toEqual(came!.items);
    expect(back!.items).toHaveLength(1);
  });

  it('[P-42] the statement prints in both languages, without our notes; no printer is said, never an error', async () => {
    await good(bill('A', 1_000, { what: 'Gas' }));
    await good(owner('A', 100, { note: 'OURNOTE' }));
    const print = (lang: string) => send('print-supplier-statement', 'PrintSupplierStatement', { supplier_id: 'A', from: '2020-01-01', to: '2099-12-31', lang });
    const paper = () => db().prepare("SELECT payload FROM print_jobs WHERE json_extract(payload, '$.kind_label') = 'Supplier statement' ORDER BY rowid DESC LIMIT 1").pluck().get() as string | undefined;
    expect(await good(print('en'))).toMatchObject({ printed: false });
    db().prepare(`INSERT INTO printers (printer_id, name, connection, address, paper_width_mm, archived_at, updated_at) VALUES ('PR_R', 'Office', 'lan', '192.168.1.50:9100', 80, NULL, 1)`).run();
    db().prepare(`INSERT INTO bill_routes (scope, ref_id, printer_id) VALUES ('report', '', 'PR_R')`).run();
    expect(await good(print('en'))).toMatchObject({ printed: true });
    expect(paper()).toContain('Gas');
    expect(paper()).not.toContain('OURNOTE');
    expect(await good(print('ur'))).toMatchObject({ printed: true });
    expect(paper()).toContain('باقی');
    // 08e P7B-07: words typed in Urdu stand on the English paper too; the 58 mm paper, which takes no picture, says that some are in Urdu
    await good(bill('A', 700, { what: 'شاپر بڑے' }));
    await good(print('en'));
    expect(paper()).toContain('شاپر بڑے');
    db().prepare(`UPDATE printers SET paper_width_mm = 58 WHERE printer_id = 'PR_R'`).run();
    await good(print('en'));
    expect(paper()).not.toContain('شاپر بڑے');
    expect(paper()).toContain(' (Urdu)');
  });

  it('[T-15] no note, word or reference is in an event or a log table', async () => {
    await good(bill('A', 1_000, { what: 'SECRETWORD gas' }));
    await good(send('record-supplier-payment', 'RecordSupplierPayment', { supplier_id: 'A', source: 'bank', reference: 'SECRETWORD-1', note: 'SECRETWORD', amount_minor: 1_000, paid_on: kit.business_date, seen_seq: seen('A') }));
    const tables = db().prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`).pluck().all() as string[];
    const holding = tables.filter((t) => JSON.stringify(db().prepare(`SELECT * FROM "${t}"`).all()).includes('SECRETWORD'));
    expect(holding).toEqual(['supplier_texts']);
    expect((await statement('A')).rows.map((r) => [r.what, r.reference])).toEqual([['SECRETWORD gas', null], [null, 'SECRETWORD-1']]);
  });
});

describe('the day (P-46)', () => {
  it('[T-16] Today so far and the Z say the same, and a closed Z stays as it was', async () => {
    const x = async () => (await get<{ report: { suppliers?: Record<string, unknown>; petty_cash: Array<{ kind: string; amount_minor: number }> } }>('x-report', kit.owner)).report;
    expect((await x()).suppliers).toBeUndefined();
    await good(bill('A', 50_000));
    await good(goods(null, { supplier_id: 'B', settle: 'later' }));
    const { entry_id } = (await good(pay('A', 9_500))) as { entry_id: string };
    await good(owner('A', 10_000));
    const want = { counter_minor: 9_500, owner_minor: 10_000, bank_minor: 0, put_right: [], owed_minor: 30_500, advance_minor: 0, to_follow: 1 };
    expect((await x()).suppliers).toMatchObject(want);
    await closeSheetDay(kit);
    const z = () => JSON.parse(db().prepare('SELECT report_json FROM z_reports ORDER BY z_no DESC LIMIT 1').pluck().get() as string) as Awaited<ReturnType<typeof x>>;
    const closed = z();
    expect(closed.suppliers).toMatchObject(want);
    expect(closed.petty_cash.filter((p) => p.kind === 'out').reduce((sum, p) => sum + p.amount_minor, 0)).toBe(9_500);
    await openNextSheetDay(kit);
    useConfig({});
    await good(undo(entry_id, { correct: { supplier_id: 'A', amount_minor: 9_000, seen_seq: seen('A') } }));
    expect((await x()).suppliers).toMatchObject({ counter_minor: 0, put_right: [{ from_minor: 9_500, to_minor: 9_000 }], owed_minor: 31_000 });
    expect(z()).toEqual(closed);
  });
});

it('[P-14, P7-08] only the advance of an opening pays a bill, the old bill beside it does not', async () => {
  await good(send('enter-opening-balance', 'EnterOpeningBalance', { supplier_id: 'A', bills: [{ date: kit.business_date, amount_minor: 3_000 }, { date: kit.business_date, amount_minor: 1_500 }], advance_minor: 500, note: 'old book' }));
  expect((await statement('A')).rows.map((r) => [r.kind, r.paid.length])).toEqual([['opening', 0], ['opening', 0], ['advance_before', 1]]);
});

describe('what the review of 7A found', () => {
  const change = (receipt_event_id: string, supplier_id: string, more: Record<string, unknown> = {}) => send('change-delivery-supplier', 'ChangeDeliverySupplier', { receipt_event_id, supplier_id, note: 'it was theirs', ...more });
  const reduce = (bill_id: string, amount_minor: number, reason = 'sent_back') => send('reduce-supplier-bill', 'ReduceSupplierBill', { bill_id, amount_minor, reason, date: kit.business_date, note: 'x' });

  it('[T-12, P-44] the Cash desk hears the marked bills, never what is owed in all', async () => {
    await good(bill('A', 469_000));
    await good(goods(4_000, { supplier_id: 'A', settle: 'counter' }));
    const r = await get<SuppliersToPayResponse>('suppliers-to-pay');
    expect(r.suppliers[0]!.bills).toMatchObject([{ open_minor: 4_000 }]);
    expect(JSON.stringify(r)).not.toMatch(/balance|469000|473000/);
  });

  it('[P-24] the Cash desk hears why a request came back, and whose it is while it waits', async () => {
    await good(goods(22_000, { supplier_id: 'A', settle: 'counter' }));
    const { pending } = (await good(pay('A', 22_000))) as unknown as { pending: { alert_id: string } };
    expect((await get<SuppliersToPayResponse>('suppliers-to-pay')).suppliers).toMatchObject([{ waiting: { requester_staff_id: kit.manager.staffId }, last_refused: null }]);
    await answer(kit.hub, kit.owner, pending.alert_id, 'reject');
    expect((await get<SuppliersToPayResponse>('suppliers-to-pay')).suppliers).toMatchObject([{ waiting: null, last_refused: { why: 'declined', amount_minor: 22_000 } }]);
    await good(pay('A', 5_000));
    expect((await get<SuppliersToPayResponse>('suppliers-to-pay')).suppliers).toMatchObject([{ last_refused: null }]);
  });

  it('[P-24] why a request ended does not change when the shift closes', async () => {
    const { entry_id } = await good(bill('A', 22_000));
    await good(pay('A', 22_000, { bill_ids: [entry_id] }));
    await good(undo(entry_id!));
    const why = async () => (await statement('A')).last_refused?.why;
    expect(await why()).toBe('changed');
    await closeSheetDay(kit);
    expect(await why()).toBe('changed');
  });

  it('[P-34, T-15] a phone number typed with the name is cut; only a number is no name', async () => {
    expect(await good(send('add-supplier', 'AddSupplier', { name: 'Ali 0300 1234567' }))).toMatchObject({ name: 'Ali' });
    expect(await code(send('add-supplier', 'AddSupplier', { name: '0300-1234567' }))).toBe('VALIDATION_FAILED');
    expect(db().prepare("SELECT group_concat(payload) FROM events WHERE event_type = 'SupplierAdded'").pluck().get()).not.toContain('123');
  });

  it('[P-22] the reports name the category', async () => {
    await good(bill('A', 9_500));
    await good(pay('A', 9_500));
    const x = await get<{ report: { petty_cash: Array<{ category_name: string }> } }>('x-report', kit.owner);
    expect(x.report.petty_cash.map((p) => p.category_name)).toContain('Supplier payment');
    expect(JSON.stringify(x)).not.toContain('supplier_payment');
  });

  it('[P-7a, P-39] a reduction shows the bill after it, and undone it keeps its own words', async () => {
    const { bill_id } = await good(goods(9_000, { supplier_id: 'A', settle: 'later' }));
    const { entry_id } = await good(reduce(bill_id!, 1_000));
    expect(lineOf('A', 'reduced')).toMatchObject({ debt_minor: -1_000, amount_minor: 8_000 });
    await good(undo(entry_id!));
    expect(lineOf('A', 'undone')).toMatchObject({ reason: 'sent_back', debt_minor: 1_000, amount_minor: 9_000 });
  });

  it('[P-21] the mark goes with a delivery to its right supplier; a paid one comes unmarked', async () => {
    const marked = async () => (await get<SuppliersToPayResponse>('suppliers-to-pay')).suppliers.map((s) => s.supplier_id);
    const one = await good(goods(4_000, { supplier_id: 'A', settle: 'counter' }));
    await good(change(one.bill_id!, 'B'));
    expect(await marked()).toEqual(['B']);
    const two = await good(goods(5_000, { supplier_id: 'A', settle: 'counter' }));
    await good(pay('A', 5_000, { bill_ids: [two.bill_id] }));
    await good(change(two.bill_id!, 'B'));
    expect((await get<SuppliersToPayResponse>('suppliers-to-pay')).suppliers).toMatchObject([{ supplier_id: 'B', bills: [{ open_minor: 4_000 }] }]);
  });

  it('[P-7] a day that does not exist is refused', async () => {
    expect(await code(bill('A', 100, { date: '2023-02-31' }))).toBe('VALIDATION_FAILED');
  });

  it('[P-14] until the old balance is entered, the page has every bill, also an older paid one', async () => {
    await good(bill('A', 700, { date: '2023-01-02' }));
    await good(owner('A', 700));
    const today = kit.business_date;
    expect((await statement('A', today, today)).bills).toMatchObject([{ date: '2023-01-02', open_minor: 0 }]);
    await good(send('enter-opening-balance', 'EnterOpeningBalance', { supplier_id: 'A', bills: [], advance_minor: 1 }));
    expect((await statement('A', '2023-02-01', '2023-02-02')).bills).toEqual([]);
  });
});

describe('the cases that were not tested yet', () => {
  it('[T-4] the limit is over two bills and two people of the day', async () => {
    await good(bill('A', 50_000));
    await good(bill('A', 40_000, { what: 'Coal' }));
    expect(await good(pay('A', 6_000))).not.toHaveProperty('pending');
    // the same day, that shift is somebody else's
    db().prepare("UPDATE shifts SET staff_id = 'S_ELSE' WHERE staff_id = ? AND state = 'open'").run(kit.manager.staffId);
    await good(send('open-shift', 'OpenShift', { float_minor: 0, as_drawer: false }));
    await good(send('record-petty-cash', 'RecordPettyCash', { kind: 'in', amount_minor: 9_000, category_id: 'other' }));
    expect(await good(pay('A', 5_000))).toHaveProperty('pending');
  });

  it('[T-5] withdrawn: nothing is written, the page says so, and the next one may be asked', async () => {
    await good(bill('A', 50_000));
    const { pending } = (await good(pay('A', 22_000))) as unknown as { pending: { alert_id: string } };
    await good(send('withdraw-request', 'WithdrawRequest', { alert_id: pending.alert_id }));
    expect(await statement('A')).toMatchObject({ balance_minor: 50_000, waiting: null, last_refused: { why: 'withdrawn' } });
    expect(await good(pay('A', 22_000))).toHaveProperty('pending');
  });

  it('[T-5] the shift closed under it: nothing is written, and that is the reason said', async () => {
    await good(bill('A', 50_000));
    await good(pay('A', 22_000));
    await closeSheetDay(kit);
    expect(await statement('A')).toMatchObject({ balance_minor: 50_000, waiting: null, last_refused: { why: 'shift_closed' } });
  });

  it.each([
    ['their own in the open shift', {}, [], 'drawer'],
    ['handed over', { shift_staff_id: 'NEXT' }, [], null],
    ['approved', { approved: true }, [], null],
    ['the shift is over', { shift_state: 'closed' }, [], null],
    ['of another person, by who closes shifts for others', { shift_staff_id: 'NEXT' }, ['close-shift-for-others'], 'drawer'],
    ['after the shift, by them', { shift_state: 'closed' }, ['close-shift-for-others'], 'page'],
    ['the owner paid', { source: 'owner', shift_id: null }, [], null],
    ['the owner paid, by who keeps the suppliers', { source: 'owner', shift_id: null }, ['manage-suppliers'], 'page'],
  ])('[T-6] who may take a payment back: %s', (_, f, rights, want) => {
    const has = ['record-petty-cash', ...rights];
    const directory = { resolve: (_s: string, p: string) => ({ grant: has.includes(p) ? 'allowed' : 'not_granted' }) } as never;
    expect(undoFor(directory, 'ME', { source: 'counter', approved: false, shift_id: 'SH', shift_state: 'open', shift_staff_id: 'ME', ...f })).toBe(want);
  });

  it('[T-9, P-14] a bill of a counted day, written after the opening: not onto that page', async () => {
    const { business_day_id } = kit;
    await good(send('record-count', 'RecordCount', { entries: [{ stock_item_id: SX.beef, qty: { unit_name: 'g', qty_num: 100 }, is_estimated: false }] }, kit.storeKeeper));
    await closeSheetDay(kit);
    await openNextSheetDay(kit);
    useConfig({});
    await good(send('enter-opening-balance', 'EnterOpeningBalance', { supplier_id: 'A', bills: [{ date: '2023-01-02', amount_minor: 900 }] }));
    expect(await code(goods(700, { supplier_id: 'A', settle: 'later', counted_day_id: business_day_id }))).toBe('SUPPLIER_BILL_IN_OPENING');
    expect(balance('A')).toBe(900);
  });
});

describe('"Settle up" (P-35 – P-38, 7B)', () => {
  const agree = (up_to: string, claimed_minor: number, more: Record<string, unknown> = {}, who: Who = kit.manager) => send('agree-supplier-balance', 'AgreeSupplierBalance', { supplier_id: 'A', up_to, claimed_minor, seen_seq: seen('A'), ...more }, who);
  const back = (days: number) => new Date(Date.parse(`${kit.business_date}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);

  it('[T-17] agreed only at a difference of 0; 465,000 against 460,000 is put right by a reduction of that day', async () => {
    const { entry_id } = (await good(bill('A', 465_000, { date: back(9) }))) as { entry_id: string };
    await good(bill('A', 7_000));
    const day = back(3);
    expect(await code(agree(day, 460_000))).toBe('VALIDATION_FAILED');
    await good(send('reduce-supplier-bill', 'ReduceSupplierBill', { bill_id: entry_id, amount_minor: 5_000, reason: 'let_off', date: day, note: 'x' }));
    expect(await code(agree(day, 460_000, { seen_seq: seen('A') - 1 }))).toBe('SUPPLIER_CHANGED');
    expect(AgreeSupplierBalance.permission).toBe('manage-suppliers');
    expect(await code(agree(back(-1), 467_000))).toBe('VALIDATION_FAILED');
    await good(agree(day, 460_000));
    expect(lineOf('A', 'agreed')).toMatchObject({ date: day, debt_minor: 0, amount_minor: 460_000 });
    expect(balance('A')).toBe(467_000);
    expect(await statement('A')).toMatchObject({ agreed: { up_to: day, added: 0, added_minor: 0, added_from: null } });
    expect(await code(agree(day, 460_000))).toBe('VALIDATION_FAILED'); // up to that day it is agreed already
  });

  it('[T-17, P-37] an entry about an agreed day, written later, is allowed and marked; undone, the agreement is gone (P-38)', async () => {
    await good(bill('A', 25_000, { date: back(9) }));
    const { entry_id } = (await good(agree(back(3), 25_000))) as { entry_id: string };
    await good(bill('A', 2_200, { date: back(5) }));
    await good(bill('A', 900));
    const s = await statement('A');
    expect(s.agreed).toEqual({ up_to: back(3), added: 1, added_minor: 2_200, added_from: back(5) });
    expect(s.rows.map((r) => [r.kind, r.debt_minor, r.added_after])).toEqual([['bill', 25_000, false], ['bill', 2_200, true], ['agreed', 0, false], ['bill', 900, false]]);
    expect(s.rows[2]).toMatchObject({ can_undo: 'page', can_correct: false });
    await good(undo(entry_id));
    expect((await statement('A')).agreed).toBeNull();
    expect(balance('A')).toBe(28_100);
    // P-39, D-11: both lines keep what was agreed, whatever came after
    expect((await statement('A')).rows.filter((r) => r.kind === 'agreed' || r.undoes?.kind === 'agreed').map((r) => [r.kind, r.amount_minor])).toEqual([['agreed', 25_000], ['undone', 25_000]]);
    expect(await code(undo(entry_id))).toBe('SUPPLIER_ENTRY_UNDONE');
    await good(agree(back(3), 27_200));
  });

  it('[T-17, P-7] 8,900 typed for 9,000 and put right on a later day: 91,000 on the day it is about', async () => {
    await good(bill('A', 100_000));
    const date = kit.business_date;
    const { entry_id } = (await good(pay('A', 8_900))) as { entry_id: string };
    await closeSheetDay(kit);
    await openNextSheetDay(kit);
    useConfig({});
    await good(undo(entry_id, { correct: { supplier_id: 'A', amount_minor: 9_000, seen_seq: seen('A') } }));
    await good(agree(date, 91_000));
  });

  it('an advance is agreed below 0, and a payment that waits is not in the way', async () => {
    await good(owner('A', 5_000, { confirm_advance: true }));
    await good(agree(kit.business_date, -5_000));
    expect((await statement('A')).agreed).toMatchObject({ up_to: kit.business_date, added: 0 });
  });
});
