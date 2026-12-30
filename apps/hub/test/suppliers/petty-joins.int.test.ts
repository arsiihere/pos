// 15 v0.3 §9 (T-15, T-17 to T-19, the petty cash half): petty cash joined to deliveries, through the real hub. Names and
// amounts are invented.
import { balanceOf } from '@pos/domain';
import type { JoinPettyCashPayload, PettyJoinsResponse, SupplierStatementResponse } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadDeviceProfiles } from '../../src/auth/device-profile';
import { hubBilling } from '../../src/billing/defaults';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { suppliersProjection, SUPPLIERS_TABLES } from '../../src/suppliers/projection';
import { linesOf } from '../../src/suppliers/reads';
import { currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { answer, post, STAFF, type Reply, type Who } from '../billing/fixtures';
import { seedDirectory } from '../helpers/test-hub';
import { statementCounter } from '../helpers/statement-counter';
import { closeSheetDay, openNextSheetDay, sheetDirectory, startSheetKit, SX, type SheetKit } from '../inventory/fixtures/sheet';

let kit: SheetKit;
let n = 0;
const cid = () => `sup-${(n += 1)}`;
const db = () => kit.hub.deps.db;
let goodsCategory: string | null = 'supplies';
const LIMIT = 10_000;

beforeEach(async () => {
  goodsCategory = 'supplies';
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
    billing: { ...settings, petty_cash_limit_minor: LIMIT, petty_categories: settings.petty_categories.map((c) => ({ ...c, for_goods: c.category_id === goodsCategory })), jurisdiction, tax_profiles: tax_profiles.map((t) => ({ tax_class_id: t.tax_profile_id, name: t.tax_profile_id, taxes: t.taxes })) } as never,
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

const goods = (amount: number | null, more: Record<string, unknown> = {}, who: Who = kit.storeKeeper) =>
  send('receive-goods', 'ReceiveGoods', { lines: [{ stock_item_id: SX.beef, unit_name: 'kg', qty_num: 1, confirm_large: true, ...(amount === null ? {} : { price_total_minor: String(amount), confirm_large_price: true }) }], ...more }, who);
const pay = (supplier_id: string, amount_minor: number, more: Record<string, unknown> = {}, who: Who = kit.manager) =>
  send('pay-supplier-from-counter', 'PaySupplierFromCounter', { supplier_id, amount_minor, seen_seq: seen(supplier_id), ...more }, who);
const owner = (supplier_id: string, amount_minor: number, more: Record<string, unknown> = {}) =>
  send('record-supplier-payment', 'RecordSupplierPayment', { supplier_id, source: 'owner', amount_minor, paid_on: kit.business_date, seen_seq: seen(supplier_id), note: 'cash at home', ...more });
const statement = (supplier_id: string, from = '2020-01-01', to = '2099-12-31') => get<SupplierStatementResponse>(`supplier-statement?supplier_id=${supplier_id}&from=${from}&to=${to}`);

const petty = async (amount_minor: number, more: Record<string, unknown> = {}): Promise<string> =>
  (await good(send('record-petty-cash', 'RecordPettyCash', { kind: 'out', amount_minor, category_id: 'supplies', ...more }))).entry_id!;
/** given, approved; settled as asked (spent) or not at all */
async function advance(given: number, spent: number | null): Promise<string> {
  const { entry_id, pending } = (await good(send('record-petty-cash', 'RecordPettyCash', { kind: 'advance', amount_minor: given, category_id: 'supplies', advance_staff_id: STAFF.orderTaker }))) as unknown as { entry_id: string; pending: { alert_id: string } };
  expect((await answer(kit.hub, kit.owner, pending.alert_id, 'approve')).status).toBe(200);
  if (spent !== null) {
    const s = (await good(send('settle-petty-advance', 'SettlePettyAdvance', { entry_id, spent_minor: spent, returned_minor: given - spent }))) as unknown as { pending: { alert_id: string } };
    expect((await answer(kit.hub, kit.owner, s.pending.alert_id, 'approve')).status).toBe(200);
  }
  return entry_id;
}
type Parts = Array<[string, number]>;
const join = (entry_id: string, seen_left_minor: number, parts: Parts, more: Partial<JoinPettyCashPayload> = {}, who: Who = kit.manager) =>
  send('join-petty-cash', 'JoinPettyCash', { join_id: `J${(n += 1)}`, entry_id, seen_left_minor, parts: parts.map(([bill_id, amount_minor]) => ({ bill_id, amount_minor })), rest_other: false, ...more }, who);
const unjoin = (join_id: string, who: Who = kit.manager) => send('unjoin-petty-cash', 'UnjoinPettyCash', { join_id, note: 'WRONGONE' }, who);
const lists = (who: Who = kit.manager) => get<PettyJoinsResponse>('petty-joins', who);
/** the bill of a delivery, also of one without a supplier */
async function came(amount: number | null, more: Record<string, unknown> = {}): Promise<string> {
  await good(goods(amount, more));
  return db().prepare('SELECT bill_id FROM supplier_bills ORDER BY seq DESC LIMIT 1').pluck().get() as string;
}
const later = { supplier_id: 'A', settle: 'later' };
const undoDelivery = (bill_id: string) =>
  good(send('reverse-inventory-entry', 'ReverseInventoryEntry', { event_id: db().prepare('SELECT receipt_event_id FROM supplier_bills WHERE bill_id = ?').pluck().get(bill_id), note: 'never came' }, kit.storeKeeper));
const correct = (bill_id: string, amount: number) =>
  good(send('reverse-inventory-entry', 'ReverseInventoryEntry', {
    event_id: db().prepare('SELECT receipt_event_id FROM supplier_bills WHERE bill_id = ?').pluck().get(bill_id), note: 'less came',
    replacement: { lines: [{ stock_item_id: SX.beef, unit_name: 'kg', qty_num: 1, confirm_large: true, price_total_minor: String(amount), confirm_large_price: true, from_line_no: 1 }], seen_price_event_id: null },
  }, kit.storeKeeper));

describe('the join (O-30, O-31)', () => {
  it('[T-17] an advance of 3,000, spent 2,600: 1,000 and 1,600 at once, nothing left', async () => {
    const e = await advance(3_000, 2_600);
    const [t, g] = [await came(1_000), await came(1_600)];
    expect((await lists()).entries).toMatchObject([{ entry_id: e, kind: 'advance', given_minor: 3_000, spent_minor: 2_600, left_minor: 2_600, date: kit.business_date }]);
    expect(await good(join(e, 2_600, [[t, 1_000], [g, 1_600]]))).toMatchObject({ left_minor: 0 });
    const now = await lists();
    expect(now.entries).toEqual([]);
    expect(now.deliveries).toEqual([]);
    expect(now.joins).toMatchObject([{ entry: { entry_id: e }, parts: [{ bill_id: t, amount_minor: 1_000, gone: false }, { bill_id: g, amount_minor: 1_600 }], rest_other_minor: 0, undone: null }]);
  });

  it('[T-17] on two days: what is left stands until the second join', async () => {
    const e = await advance(3_000, 2_600);
    const t = await came(1_000);
    await good(join(e, 2_600, [[t, 1_000]]));
    await closeSheetDay(kit);
    await openNextSheetDay(kit);
    useConfig({});
    const g = await came(1_600);
    expect((await lists()).entries).toMatchObject([{ left_minor: 1_600 }]);
    await good(join(e, 1_600, [[g, 1_600]]));
    expect((await lists()).entries).toEqual([]);
  });

  it('[T-17] two entries on one delivery; never more than the delivery', async () => {
    const [one, two] = [await petty(600), await petty(900)];
    const d = await came(1_000);
    await good(join(one, 600, [[d, 600]]));
    const too = await join(two, 900, [[d, 401]]);
    expect(too).toMatchObject({ status: 409, error: { code: 'PETTY_JOIN_TOO_MUCH', details: { left_minor: 400 } } });
    await good(join(two, 900, [[d, 400]]));
    expect((await lists()).entries).toMatchObject([{ entry_id: two, left_minor: 500 }]);
    expect((await lists()).deliveries).toEqual([]);
  });

  it('[T-17] two people with one entry never both pass, and the second hears who and when; nor more than was spent', async () => {
    const e = await petty(2_600);
    const [a, b] = [await came(2_600), await came(2_600)];
    await good(join(e, 2_600, [[a, 2_000]], {}, kit.manager));
    const second = await join(e, 2_600, [[b, 2_600]], {}, kit.owner);
    expect(second).toMatchObject({ status: 409, error: { code: 'PETTY_CASH_CHANGED', details: { left_minor: 600, by: 'Manager', at: expect.any(Number) as number } } });
    expect(await join(e, 600, [[b, 601]])).toMatchObject({ status: 409, error: { code: 'PETTY_CASH_CHANGED', details: { left_minor: 600 } } });
  });

  it('[O-30] not: an open advance, cash in, a supplier\'s payment, an entry nobody knows', async () => {
    const d = await came(500);
    expect(await code(join(await advance(3_000, null), 3_000, [[d, 500]]))).toBe('VALIDATION_FAILED');
    expect(await code(join(await petty(500, { kind: 'in' }), 500, [[d, 500]]))).toBe('VALIDATION_FAILED');
    await came(900, later);
    const { entry_id } = await good(pay('A', 900));
    expect(await code(join(entry_id!, 900, [[d, 500]]))).toBe('VALIDATION_FAILED');
    expect(await code(join('NOPE', 500, [[d, 500]]))).toBe('PETTY_CASH_NOT_FOUND');
    expect((await lists()).entries).toEqual([]);
  });

  it('[O-31] a delivery to follow needs its amount first; one that is gone or unknown is not found; nothing to say is refused', async () => {
    const e = await petty(500);
    const d = await came(null);
    expect((await lists()).deliveries).toMatchObject([{ bill_id: d, amount_minor: null, left_minor: null, not_known: true }]);
    expect(await code(join(e, 500, [[d, 100]]))).toBe('VALIDATION_FAILED');
    expect(await code(join(e, 500, [['X', 100]]))).toBe('SUPPLIER_BILL_NOT_FOUND');
    expect(await code(join(e, 500, []))).toBe('VALIDATION_FAILED');
    const { entry_id } = await good(send('add-supplier-bill', 'AddSupplierBill', { supplier_id: 'A', date: kit.business_date, amount_minor: 500, what: 'Gas' }));
    expect(await code(join(e, 500, [[entry_id!, 100]]))).toBe('VALIDATION_FAILED'); // a typed bill is no delivery
  });

  it('[O-31] "The rest is not goods": with a part, and with none; a delivery undone later frees its part only', async () => {
    const e = await petty(1_000);
    const d = await came(700);
    await good(join(e, 1_000, [[d, 700]], { rest_other: true }));
    expect((await lists()).entries).toEqual([]);
    await undoDelivery(d);
    expect((await lists()).entries).toMatchObject([{ entry_id: e, left_minor: 700 }]);
    expect((await lists()).joins).toMatchObject([{ parts: [{ gone: true }], rest_other_minor: 300 }]);
    const { join_id } = await good(join(e, 700, [], { rest_other: true }));
    expect(await code(join(e, 0, [], { rest_other: true }))).toBe('VALIDATION_FAILED');
    await good(unjoin(join_id!));
    expect((await lists()).joins[0]).toMatchObject({ rest_other_minor: 700, undone: { note: 'WRONGONE', at: expect.any(Number) as number } });
    // the ticked category only decides the list: 700 are left either way
    expect((await lists()).entries).toMatchObject([{ left_minor: 700 }]);
  });
});

describe('what is owed (O-32 to O-34)', () => {
  it('[T-17] 10,000 less 4,000 is 6,000; undone, 10,000; the page says who and why, and its own undo does not take it', async () => {
    const e = await petty(4_000);
    const d = await came(10_000, later);
    const { join_id } = await good(join(e, 4_000, [[d, 4_000]]));
    expect(balance('A')).toBe(6_000);
    const s = await statement('A');
    expect(s.balance_minor).toBe(6_000);
    expect(s.rows.at(-1)).toMatchObject({ kind: 'petty', entry_id: join_id, debt_minor: -4_000, balance_minor: 6_000, can_undo: null, undone: false, added_after: false });
    expect(s.bills).toMatchObject([{ bill_id: d, amount_minor: 6_000, open_minor: 6_000, petty_minor: 4_000, petty_over_minor: 0 }]);
    expect(await code(send('undo-supplier-entry', 'UndoSupplierEntry', { entry_id: join_id, note: 'x' }))).toBe('SUPPLIER_BILL_NOT_FOUND');
    await good(unjoin(join_id!));
    expect(balance('A')).toBe(10_000);
    expect((await statement('A')).rows.slice(-2)).toMatchObject([{ kind: 'petty', undone: true }, { kind: 'undone', undoes: { kind: 'petty', entry_id: join_id }, note: 'WRONGONE', debt_minor: 4_000 }]);
    expect(await code(unjoin(join_id!))).toBe('SUPPLIER_ENTRY_UNDONE');
    expect(await code(unjoin('NOPE'))).toBe('PETTY_CASH_NOT_FOUND');
    expect((await lists()).entries).toMatchObject([{ left_minor: 4_000 }]);
  });

  it('[T-17, P-37] behind an agreed day it is marked as added after it', async () => {
    const e = await petty(4_000);
    const d = await came(10_000, later);
    await good(send('agree-supplier-balance', 'AgreeSupplierBalance', { supplier_id: 'A', up_to: kit.business_date, claimed_minor: 10_000, seen_seq: seen('A') }));
    await good(join(e, 4_000, [[d, 4_000]]));
    const s = await statement('A');
    expect(s.rows.at(-1)).toMatchObject({ kind: 'petty', added_after: true, date: kit.business_date });
    expect(s.agreed).toMatchObject({ added: 1, added_minor: -4_000 });
  });

  it('[O-32, P-27] paid in full by other money: asked once, then it stands as an advance', async () => {
    const e = await petty(4_000);
    const d = await came(10_000, later);
    await good(owner('A', 9_000));
    const asked = await join(e, 4_000, [[d, 4_000]]);
    expect(asked).toMatchObject({ status: 409, error: { code: 'SUPPLIER_OVERPAID', details: { advance_minor: 3_000 } } });
    await good(join(e, 4_000, [[d, 4_000]], { confirm_advance: true }));
    expect(balance('A')).toBe(-3_000);
  });

  it('[O-32; QA P8B-16] the bill is paid, though the supplier is owed for another: asked too; the rest of the bill is free', async () => {
    const e = await petty(4_000);
    await came(50_000, later);
    const d = await came(3_000, later);
    await good(owner('A', 2_000, { bill_ids: [d] }));
    expect(await join(e, 4_000, [[d, 1_000]]).then((r) => r.status), 'still to pay').toBe(200);
    const paid = await came(800, later);
    await good(owner('A', 800, { bill_ids: [paid] }));
    const asked = await join(e, 3_000, [[paid, 800]]);
    expect(asked).toMatchObject({ status: 409, error: { code: 'SUPPLIER_OVERPAID', details: { advance_minor: 800 } } });
    expect(balance('A')).toBe(50_000);
    await good(join(e, 3_000, [[paid, 800]], { confirm_advance: true }));
    expect(balance('A')).toBe(49_200);
  });

  it('[O-31; QA P8B-26] a part of an "already paid" bill: the line says how much was joined, also when it is undone', async () => {
    const e = await petty(4_000);
    const d = await came(6_000, { supplier_id: 'A', settle: 'petty_cash' });
    const { join_id } = await good(join(e, 4_000, [[d, 4_000]]));
    expect((await statement('A')).rows.at(-1)).toMatchObject({ kind: 'petty', debt_minor: 0, amount_minor: 6_000, joined_minor: 4_000 });
    await good(unjoin(join_id!));
    expect((await statement('A')).rows.at(-1)).toMatchObject({ kind: 'undone', debt_minor: 0, joined_minor: 4_000 });
    expect((await statement('A')).rows[0]!.joined_minor).toBeNull();
  });

  it('[14 P-41; QA P8B-28] the line of a join says which bill it paid, and from which petty cash', async () => {
    const e = await petty(4_000, { paid_to: 'the corner shop' });
    const d = await came(7_200, later);
    const { join_id } = await good(join(e, 4_000, [[d, 4_000]]));
    const about = { category_name: expect.any(String), person_name: null, date: kit.business_date, words: 'the corner shop', bill_minor: 7_200 };
    expect((await statement('A')).rows.at(-1)).toMatchObject({ kind: 'petty', petty: about, joined_minor: null, items: [{ qty_num: 1 }], receipt_event_id: expect.any(String) });
    await good(unjoin(join_id!));
    expect((await statement('A')).rows.at(-1)).toMatchObject({ kind: 'undone', petty: about });
    expect((await statement('A')).rows[0]!.petty).toBeNull();
  });

  it('[O-32, P-24] a payment that waits is checked again when it is answered', async () => {
    const e = await petty(4_000);
    const d = await came(22_000, later);
    const { pending } = (await good(pay('A', 22_000, { bill_ids: [d] }))) as unknown as { pending: { alert_id: string } };
    const { join_id } = await good(join(e, 4_000, [[d, 4_000]]));
    expect(await answer(kit.hub, kit.owner, pending.alert_id, 'approve')).toMatchObject({ status: 409, error: { code: 'SUPPLIER_CHANGED' } });
    const cards = await get<{ requests: Array<{ money: { supplier: { bills: unknown[] } } }> }>('requests-to-answer', kit.owner);
    expect(cards.requests[0]!.money.supplier.bills).toMatchObject([{ amount_minor: 18_000 }]);
    await good(unjoin(join_id!));
    expect((await answer(kit.hub, kit.owner, pending.alert_id, 'approve')).status).toBe(200);
    expect(balance('A')).toBe(0);
  });

  it('[T-15, T-17] the bill moved, corrected below the joined part, undone; live = rebuilt alone', async () => {
    const e = await petty(4_000);
    const d = await came(10_000, later);
    await good(join(e, 4_000, [[d, 4_000]]));
    await good(send('change-delivery-supplier', 'ChangeDeliverySupplier', { receipt_event_id: d, supplier_id: 'B', note: 'theirs' }));
    expect([balance('A'), balance('B')]).toEqual([0, 6_000]);
    await correct(d, 3_800);
    expect(balance('B')).toBe(-200);
    expect((await statement('B')).bills).toMatchObject([{ petty_minor: 4_000, petty_over_minor: 200 }]);
    expect((await lists()).entries).toEqual([]);
    await undoDelivery(d);
    expect(balance('B')).toBe(0);
    expect((await lists()).entries).toMatchObject([{ entry_id: e, left_minor: 4_000 }]);
    // `suppliers` rebuilt alone, while `petty_cash` is at its end
    const snapshot = () => Object.fromEntries(SUPPLIERS_TABLES.map((t) => [t, db().prepare(`SELECT * FROM ${t} ORDER BY 1, 2`).all()]));
    const live = snapshot();
    const p = suppliersProjection();
    p.reset!(db());
    for (const x of db().prepare('SELECT * FROM events ORDER BY seq').all() as Array<{ event_type: string; payload: string }>) if (p.eventTypes.includes(x.event_type)) p.apply(db(), { ...x, payload: JSON.parse(x.payload) } as never, 'catchup');
    expect(snapshot()).toEqual(live);
  });

  it('[O-34] "already paid" by mistake: the same supplier with `later` owes the rest; anything else is still refused', async () => {
    const e = await petty(4_000);
    const d = await came(10_000, { supplier_id: 'A', settle: 'petty_cash' });
    expect((await lists()).deliveries).toMatchObject([{ bill_id: d, not_known: true, supplier_name: 'Karim Meat' }]);
    await good(join(e, 4_000, [[d, 4_000]]));
    expect(balance('A')).toBe(0);
    const change = (more: Record<string, unknown>) => send('change-delivery-supplier', 'ChangeDeliverySupplier', { receipt_event_id: d, supplier_id: 'A', note: 'not from petty cash', ...more });
    expect(await code(change({}))).toBe('VALIDATION_FAILED');
    expect(await code(change({ settle: 'petty_cash' }))).toBe('VALIDATION_FAILED');
    await good(change({ settle: 'later' }));
    expect(balance('A')).toBe(6_000);
    expect(await code(change({ settle: 'later' }))).toBe('VALIDATION_FAILED');
    expect((await statement('A')).rows.at(-1)).toMatchObject({ kind: 'amount_written', debt_minor: 6_000, note: 'not from petty cash' });
    expect((await lists()).deliveries).toMatchObject([{ bill_id: d, not_known: false }]);
  });
});

describe('the lists (O-35)', () => {
  it('ticked categories, or partly joined; none ticked is said; what came before the update is not in "payment not known"', async () => {
    const [ice, bus] = [await petty(600), await petty(300, { category_id: 'transport' })];
    const d = await came(700);
    expect(await lists()).toMatchObject({ goods_chosen: true, entries: [{ entry_id: ice, category_name: expect.any(String) as string, person_name: null }] });
    await good(join(bus, 300, [[d, 200]]));
    await good(join(ice, 600, [[d, 500]]));
    expect((await lists()).entries.map((e) => [e.entry_id, e.left_minor])).toEqual([[bus, 100], [ice, 100]]);
    goodsCategory = null;
    useConfig({});
    expect((await lists()).goods_chosen).toBe(false);
    const old = await came(900);
    db().prepare('UPDATE petty_since SET seq = (SELECT MAX(seq) FROM events)').run();
    expect((await lists()).deliveries).toMatchObject([{ bill_id: old, not_known: false }]);
  });

  it('a delivery is called by its goods and its order: made afterwards, or the one it came for', async () => {
    const after = await came(100);
    await good(send('send-purchase-order', 'SendPurchaseOrder', { order_id: 'PO1', supplier_id: 'A', due_date: kit.business_date, by: 'copy', as_of_seq: db().prepare('SELECT MAX(seq) FROM events').pluck().get(), confirm_changed: true, lines: [{ order_line_id: 'PO1-1', stock_item_id: SX.beef, stock_unit: 'g', qty: 1_000, proposed_qty: null }] }));
    const { last_seq } = db().prepare('SELECT last_seq FROM purchase_orders').get() as { last_seq: number };
    const ordered = await came(200, { supplier_id: 'A', settle: 'petty_cash', purchase: { orders: [{ order_id: 'PO1', seen_seq: last_seq }] } });
    // O-21, QA P8B-34: two orders at one time
    await good(send('send-purchase-order', 'SendPurchaseOrder', { order_id: 'PO2', supplier_id: 'A', due_date: kit.business_date, by: 'copy', as_of_seq: db().prepare('SELECT MAX(seq) FROM events').pluck().get(), confirm_changed: true, lines: [{ order_line_id: 'PO2-1', stock_item_id: SX.beef, stock_unit: 'g', qty: 1_000, proposed_qty: null }] }));
    const seq = (id: string) => db().prepare('SELECT last_seq FROM purchase_orders WHERE order_id = ?').pluck().get(id) as number;
    const both = await came(300, { supplier_id: 'A', settle: 'petty_cash', purchase: { orders: ['PO2', 'PO1'].map((order_id) => ({ order_id, seen_seq: seq(order_id) })) } });
    const by = new Map((await lists()).deliveries.map((x) => [x.bill_id, x]));
    expect(by.get(after)).toMatchObject({ order_no: 1, made_afterwards: true, items: [{ name: SX.beef, unit_name: 'kg', qty_num: 1, qty_den: 1 }] });
    expect(by.get(ordered)).toMatchObject({ order_no: 2, made_afterwards: false });
    expect(by.get(both)).toMatchObject({ order_no: 2, order_nos: [2, 3], made_afterwards: false });
    // O-29: another supplier's goods fill no order of the old one, so none is named any more, on Deliveries neither
    const e = await petty(100);
    await good(join(e, 100, [[both, 100]]));
    const orders = async () => (await get<{ receipts: Array<{ event_id: string; purchase: { orders: unknown[] } }> }>('receipts?show=all')).receipts.find((x) => x.event_id === both)!.purchase.orders;
    expect(await orders()).toHaveLength(2);
    await good(send('change-delivery-supplier', 'ChangeDeliverySupplier', { receipt_event_id: both, supplier_id: 'B', note: 'theirs' }));
    expect((await lists()).joins[0]!.parts[0]).toMatchObject({ bill_id: both, supplier_id: 'B', order_no: null, order_nos: [], made_afterwards: false });
    expect(await orders()).toEqual([]);
  });

  it('[QA P8B-23] an item that is archived keeps the name of its last order, on every list of deliveries', async () => {
    const inventory = currentConfigEntry()!.config.inventory as { items: Array<{ stock_item_id: string; name: string }> };
    const name = 'Beef mince';
    useConfig({ inventory: { ...inventory, items: inventory.items.map((x) => (x.stock_item_id === SX.beef ? { ...x, name } : x)) } });
    await good(send('send-purchase-order', 'SendPurchaseOrder', { order_id: 'PO1', supplier_id: 'A', due_date: kit.business_date, by: 'copy', as_of_seq: db().prepare('SELECT MAX(seq) FROM events').pluck().get(), confirm_changed: true, lines: [{ order_line_id: 'PO1-1', stock_item_id: SX.beef, stock_unit: 'g', qty: 1_000, proposed_qty: null }] }));
    await came(500, { ...later, purchase: { separate: true } });
    await came(300);
    useConfig({ inventory: { ...inventory, items: inventory.items.filter((x) => x.stock_item_id !== SX.beef) } });
    expect((await lists()).deliveries.map((d) => d.items[0]!.name)).toEqual([name, name]);
    expect((await statement('A')).rows.at(-1)!.items[0]!.name).toBe(name);
    expect((await get<{ no_supplier: Array<{ goods: string[] }> }>('suppliers-owed')).no_supplier[0]!.goods).toEqual([name]);
    expect((await get<{ receipts: Array<{ lines: Array<{ name: string }> }> }>('receipts?show=all')).receipts.map((r) => r.lines[0]!.name)).toEqual([name, name]);
  });
  it('[QA P8B-27] an entry says what was written with it, before and after it is joined', async () => {
    const e = await petty(500, { paid_to: 'Eggs, the corner shop', note: 'for the breakfast' });
    const other = await petty(500, { note: 'ice' });
    await petty(500);
    expect((await lists()).entries.map((x) => x.words)).toEqual(expect.arrayContaining(['Eggs, the corner shop', 'ice', null]));
    expect((await lists()).entries.find((x) => x.entry_id === other)!.words).toBe('ice');
    await good(join(e, 500, [[await came(500), 500]]));
    expect((await lists()).joins[0]!.entry.words).toBe('Eggs, the corner shop');
  });
  it('the same number of statements, whatever there is', async () => {
    const run = async () => {
      const c = statementCounter(db());
      await lists();
      return c.count;
    };
    await came(100);
    const few = await run();
    for (let i = 0; i < 4; i += 1) await good(join(await petty(50), 50, [[await came(100 + i), 50]]));
    // the counter wraps itself once more at each call
    const c = statementCounter(db());
    await lists();
    expect(c.count).toBe(few);
  });
});

describe('nothing of the money changes (T-18)', () => {
  const money = async () => ({
    drawers: db().prepare('SELECT * FROM shifts ORDER BY shift_id').all(),
    petty: db().prepare('SELECT * FROM petty_cash ORDER BY entry_id').all(),
    shift: await get('shift'),
    x: await get<{ report: { suppliers?: { owed_minor: number } } }>('x-report', kit.owner),
  });
  /** the X says when it was read; nothing else may differ */
  const still = (m: unknown) => JSON.stringify(m, (k, v: unknown) => (k === 'issued_at' ? undefined : v));

  it('byte for byte the same before a join, after it and after its undo: drawer, shift, X and petty cash', async () => {
    const e = await advance(3_000, 2_600);
    const d = await came(2_600);
    const before = await money();
    const { join_id } = await good(join(e, 2_600, [[d, 2_600]]));
    expect(still(await money())).toBe(still(before));
    await good(unjoin(join_id!));
    expect(still(await money())).toBe(still(before));
    expect(await good(petty2())).not.toHaveProperty('pending'); // the limit neither
  });
  const petty2 = () => send('record-petty-cash', 'RecordPettyCash', { kind: 'out', amount_minor: LIMIT, category_id: 'supplies' });

  it('with a supplier only "We owe now" is less, by the joined part; a closed Z stays, and the next Z has the rest the same', async () => {
    const e = await petty(4_000);
    const d = await came(10_000, later);
    const before = await money();
    await good(join(e, 4_000, [[d, 4_000]]));
    const after = await money();
    expect(after.x.report.suppliers!.owed_minor).toBe(6_000);
    after.x.report.suppliers!.owed_minor = before.x.report.suppliers!.owed_minor;
    expect(still(after)).toBe(still(before));
    await closeSheetDay(kit);
    const z = () => db().prepare('SELECT report_json FROM z_reports ORDER BY z_no DESC LIMIT 1').pluck().get() as string;
    const closed = z();
    await openNextSheetDay(kit);
    useConfig({});
    const { joins } = await lists();
    await good(unjoin(joins[0]!.join_id));
    expect(z()).toBe(closed);
  });
});

describe('rights, notes, repeats (T-19)', () => {
  it('without the Suppliers screen, and with "Never allow": no join, no undo, no list', async () => {
    const e = await petty(1_000);
    const d = await came(500);
    const { join_id } = await good(join(e, 1_000, [[d, 400]]));
    const none = async (who: Who) => {
      expect(await code(join(e, 600, [[d, 100]], {}, who))).toBe('PERMISSION_DENIED');
      expect(await code(unjoin(join_id!, who))).toBe('PERMISSION_DENIED');
      await expect(lists(who)).rejects.toMatchObject({ status: 403, code: 'PERMISSION_DENIED' });
    };
    // the store keeper receives and orders on a device without the screen
    db().prepare(`UPDATE device_profiles SET screens = '["inventory"]' WHERE device_id = ?`).run(kit.storeKeeper.deviceId);
    loadDeviceProfiles(db());
    await none(kit.storeKeeper);
    const dir = await sheetDirectory();
    await seedDirectory(kit.hub, { ...dir, directory_version: 2, staff: dir.staff.map((s) => (s.staff_id === STAFF.manager ? { ...s, denied_permissions: ['manage-suppliers'] } : s)) } as never);
    await none(kit.manager);
    expect(await good(unjoin(join_id!, kit.owner))).toHaveProperty('entry_id');
  });

  it('the note is in `supplier_texts` only; the audit log has both, ids and amounts', async () => {
    const e = await petty(500);
    const d = await came(500);
    const { join_id } = await good(join(e, 500, [[d, 400]]));
    await good(unjoin(join_id!));
    const tables = db().prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`).pluck().all() as string[];
    expect(tables.filter((t) => JSON.stringify(db().prepare(`SELECT * FROM "${t}"`).all()).includes('WRONGONE'))).toEqual(['supplier_texts']);
    expect(db().prepare(`SELECT action, subject_type, subject_id, amount_minor FROM audit_entries WHERE action LIKE 'petty_cash_%joined' ORDER BY seq`).all()).toEqual([
      { action: 'petty_cash_joined', subject_type: 'petty_join', subject_id: join_id, amount_minor: 400 },
      { action: 'petty_cash_unjoined', subject_type: 'petty_join', subject_id: join_id, amount_minor: null },
    ]);
  });

  it('the same command twice is one join; the same id with another command is refused', async () => {
    const e = await petty(500);
    const d = await came(500);
    const body = { join_id: 'SAME', entry_id: e, seen_left_minor: 500, parts: [{ bill_id: d, amount_minor: 100 }], rest_other: false };
    const id = cid();
    const one = await good(send('join-petty-cash', 'JoinPettyCash', body, kit.manager, id));
    expect(await good(send('join-petty-cash', 'JoinPettyCash', body, kit.manager, id))).toEqual(one);
    expect(await code(send('join-petty-cash', 'JoinPettyCash', { ...body, seen_left_minor: 400 }))).toBe('VALIDATION_FAILED');
    expect((await lists()).entries).toMatchObject([{ left_minor: 400 }]);
  });
});
