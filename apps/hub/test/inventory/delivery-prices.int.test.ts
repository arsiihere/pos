// 08 v1.4.9 Part D §3.7 (08e Phase 6; story S-6), §10.2 tests 83, 84: what the hub tells the owner app about
// deliveries: each item's newest priced line and the one before it, in the newest session's document only. Real commands
// and real days on the sheet kit; the document through the worker's own reader.
import { foldOwnerDay, type OwnerDay } from '@pos/domain';
import { ownerDayHash } from '@pos/domain/hash';
import { OwnerDaySchemaV1 } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { hubTime } from '../../src/lib/hub-time';
import { deliveriesReader, type ReadDeliveries } from '../../src/owner-view/deliveries';
import { readOwnerInputs } from '../../src/owner-view/inputs';
import { branchConfig, currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { post, type Reply } from '../billing/fixtures';
import { statementCounter } from '../helpers/statement-counter';
import { seedDeliveryLines } from './fixtures/delivery-years';
import { useInventory } from './fixtures/peak-day';
import { closeSheetDay, openNextSheetDay, startSheetKit, type SheetKit } from './fixtures/sheet';

let kit: SheetKit;
let read: ReadDeliveries;
const warn = vi.fn();

type U = 'g' | 'ml' | 'piece';
const stock = (id: string, stock_unit: U, kind = 'ingredient') => ({ stock_item_id: id, kind, name: id, code: null, stock_unit, cost_category: 'food', is_a_item: false });
const items = (oil: U = 'g') => ({ items: [stock('MEAT', 'g'), stock('OIL', oil), stock('BOX', 'piece', 'packet'), stock('SAUCE', 'g', 'prepared')], units: [], prices: [], yields: [], recipes: [] });

beforeEach(async () => {
  kit = await startSheetKit();
  useInventory(items());
  read = deliveriesReader({ warn } as never);
  warn.mockReset();
});
afterEach(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  await kit.hub.close();
});

let n = 0;
const ok = (r: Reply): Reply => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};
const last = (type: string) => kit.hub.deps.db.prepare('SELECT event_id FROM events WHERE event_type = ? ORDER BY seq DESC LIMIT 1').pluck().get(type) as string;
type L = [id: string, qty: number, amount: number | null];
const lines = (ls: L[]) => ls.map(([id, qty, amount]) => ({ stock_item_id: id, unit_name: id === 'BOX' ? 'piece' : 'g', qty_num: qty, ...(amount === null ? {} : { price_total_minor: String(amount), confirm_large_price: true }) }));
async function receive(supplier: string | null, ...ls: L[]): Promise<string> {
  ok(await post(kit.hub, kit.storeKeeper, 'receive-goods', 'ReceiveGoods', { ...(supplier === null ? {} : { supplier_name_freetext: supplier }), lines: lines(ls) }, `dp-${(n += 1)}`));
  return last('GoodsReceived');
}
const undo = async (event_id: string, replacement?: { supplier: string; line: L }) =>
  ok(await post(kit.hub, kit.manager, 'reverse-inventory-entry', 'ReverseInventoryEntry', { event_id, note: 'typo', ...(replacement === undefined ? {} : { replacement: { supplier_name_freetext: replacement.supplier, lines: lines([replacement.line]).map((l) => ({ ...l, from_line_no: 1 })) } }) }, `dp-${(n += 1)}`));
const price = async (event_id: string, amount: number) =>
  ok(await post(kit.hub, kit.manager, 'price-receipt', 'PriceReceipt', { event_id, seen_price_event_id: null, lines: [{ line_no: 1, price_total_minor: String(amount), confirm_large_price: true }] }, `dp-${(n += 1)}`));

async function doc(business_day_id = kit.business_day_id, reader: ReadDeliveries = read): Promise<OwnerDay> {
  const r = await readOwnerInputs(kit.hub.deps.ownerReadDb, branchConfig()!, business_day_id, { now: kit.hub.clock.branchNow(), utc_offset_ms: hubTime(kit.hub.clock).utc_offset_ms, deliveries: reader });
  return OwnerDaySchemaV1.parse(foldOwnerDay(r!.inputs));
}
/** item → [newest amount, supplier, before's amount, before's supplier, same] */
const picked = async () => Object.fromEntries((await doc()).deliveries!.items.map((i) => [i.stock_item_id, [i.newest.amount_minor, i.newest.supplier, i.before?.amount_minor ?? null, i.before?.supplier ?? null, i.before_same_supplier]]));

describe('[08 #83] the newest line and the one before it', () => {
  it('the same supplier with another in between; none; no name; a packet; never a prepared item', async () => {
    await receive('Ali', ['MEAT', 1_000, 70_000], ['OIL', 1_000, 50_000]);
    await receive('Bashir', ['MEAT', 1_000, 75_000]);
    await receive('  ALI ', ['MEAT', 1_000, 80_000]);
    await receive(null, ['OIL', 1_000, 55_000], ['BOX', 10, 9_000]);
    expect(await picked()).toEqual({ MEAT: [80_000, 'ALI', 70_000, 'Ali', true], OIL: [55_000, null, 50_000, 'Ali', false], BOX: [9_000, null, null, null, false] });
    expect((await doc()).deliveries!.items.map((i) => i.stock_item_id)).toEqual(['BOX', 'MEAT', 'OIL']); // by id: the hash moves with the figures only
  });

  it('a phone number never leaves the hub, and two names with one are still compared whole', async () => {
    await receive('Ali 0300-1234567', ['MEAT', 1_000, 70_000]);
    await receive('ali  0300-1234567', ['MEAT', 1_000, 80_000]);
    await receive('0321 7654321', ['OIL', 1_000, 50_000]);
    const text = JSON.stringify(await doc());
    expect(text).not.toMatch(/1234567|7654321/);
    expect(await picked()).toEqual({ MEAT: [80_000, 'ali', 70_000, 'Ali', true], OIL: [50_000, null, null, null, false] });
  });

  it('[14 I-4] the supplier as the delivery stands now: picked, with the name of the list; moved to another page after', async () => {
    const entry = currentConfigEntry()!;
    const list = (a: string) => swapBranchConfig({ ...entry, config: { ...entry.config, suppliers: [{ supplier_id: 'A', name: a, cadence: null, late_after_days: null, active: true }, { supplier_id: 'B', name: 'Bashir', cadence: null, late_after_days: null, active: true }] } });
    list('Ali');
    const from = async (supplier_id: string, amount: number) => {
      ok(await post(kit.hub, kit.storeKeeper, 'receive-goods', 'ReceiveGoods', { supplier_id, settle: 'later', lines: lines([['MEAT', 1_000, amount]]) }, `dp-${(n += 1)}`));
      return last('GoodsReceived');
    };
    await receive('ali', ['MEAT', 1_000, 60_000]);
    const old = await from('B', 70_000);
    await from('A', 80_000);
    expect(await picked()).toEqual({ MEAT: [80_000, 'Ali', 60_000, 'ali', true] });
    ok(await post(kit.hub, kit.manager, 'change-delivery-supplier', 'ChangeDeliverySupplier', { receipt_event_id: old, supplier_id: 'A', note: 'wrong page' }, `dp-${(n += 1)}`));
    list('Ali Traders');
    expect(await picked()).toEqual({ MEAT: [80_000, 'Ali Traders', 70_000, 'Ali Traders', true] });
  });

  it('undone, replaced and unpriced lines; a bill priced late; goods already in a count; another stock unit', async () => {
    const first = await receive('Ali', ['MEAT', 1_000, 70_000]);
    const wrong = await receive('Ali', ['MEAT', 1_000, 99_000]);
    const late = await receive('Ali', ['MEAT', 1_000, null]);
    expect((await doc()).deliveries).toMatchObject({ unpriced_receipts: 1, items: [{ newest: { receipt_event_id: wrong, line_no: 1, business_date: kit.business_date, qty_stock_units: 1_000 } }] });
    await undo(wrong, { supplier: 'Ali', line: ['MEAT', 1_000, 72_000] });
    expect(await picked()).toMatchObject({ MEAT: [72_000, 'Ali', 70_000, 'Ali', true] });
    await price(late, 81_000);
    expect(await picked()).toMatchObject({ MEAT: [81_000, 'Ali', 72_000, 'Ali', true] });
    expect((await doc()).deliveries!.unpriced_receipts).toBe(0);
    await undo(late);
    await undo(first);
    expect(await picked()).toEqual({ MEAT: [72_000, 'Ali', null, null, false] });
    await receive('Ali', ['OIL', 1_000, 50_000]);
    useInventory(items('ml'));
    expect(await picked()).toEqual({ MEAT: [72_000, 'Ali', null, null, false] });
  });
});

describe('[08 #84] in which document, and when it is read again', () => {
  it('only the newest session has it; the day before loses it when a new day opens; a closed newest day keeps it', async () => {
    await receive('Ali', ['MEAT', 1_000, 70_000]);
    const day = kit.business_day_id;
    expect((await doc(day)).deliveries!.items).toHaveLength(1);
    await closeSheetDay(kit);
    expect((await doc(day)).deliveries!.items).toHaveLength(1);
    await openNextSheetDay(kit);
    useInventory(items());
    expect(await doc(day)).not.toHaveProperty('deliveries');
    expect((await doc()).deliveries!.items[0]!.newest.business_date).not.toBe(kit.business_date); // whichever day the line is of
  });

  it('a list that cannot be read leaves the document whole', async () => {
    const { purchases, ...whole } = await doc(kit.business_day_id, async () => undefined);
    expect(purchases).toEqual({ received: expect.any(Number) as number, without_order: expect.any(Number) as number }); // ⚠️ 15 v0.3 O-37: of the same table, so absent too
    const broken = deliveriesReader({ warn } as never);
    kit.hub.deps.db.exec('ALTER TABLE inventory_receipts RENAME TO gone');
    try {
      const d = await doc(kit.business_day_id, broken);
      expect(d).toEqual(whole);
      expect(warn).toHaveBeenCalledWith({ err: expect.any(Error) as unknown }, 'owner_view.deliveries_failed');
    } finally {
      kit.hub.deps.db.exec('ALTER TABLE gone RENAME TO inventory_receipts');
    }
  });

  it('stops 200 lines back: the same supplier there is found, one line further the latest other line stands', async () => {
    seedDeliveryLines(kit.hub.deps.db, { items: ['MEAT'], days: 1, perDay: 306, supplier: (r) => (r < 17 ? 'Ali' : 'Bashir') }); // 102 of Ali, then 204 of Bashir
    await receive('Ali', ['MEAT', 1_000, 90_000]);
    const undone = (from: number) => {
      kit.hub.deps.db.prepare("UPDATE inventory_moves SET reversed = 1 WHERE stock_item_id = 'MEAT' AND price_total_minor BETWEEN ? AND 70305").run(from);
      read = deliveriesReader({ warn } as never);
    };
    undone(70_302); // 200 of Bashir
    expect(await picked()).toEqual({ MEAT: [90_000, 'Ali', 70_301, 'Bashir', false] });
    undone(70_301); // 199
    expect(await picked()).toEqual({ MEAT: [90_000, 'Ali', 70_101, 'Ali', true] });
  });

  it('nothing new → no read of receipts and the same hash; a receipt, an amount, an undo, a config → read again', async () => {
    const db = kit.hub.deps.ownerReadDb;
    const id = await receive('Ali', ['MEAT', 1_000, 70_000], ['OIL', 1_000, null]);
    const before = await doc();
    const counter = statementCounter(db);
    const reads = async () => {
      counter.reset();
      await read(db, branchConfig()!);
      return counter.count;
    };
    expect(await reads()).toBe(1); // only "did anything move"
    ok(await post(kit.hub, kit.storeKeeper, 'record-waste', 'RecordWaste', { stage: 'raw', stock_item_id: 'MEAT', unit_name: 'g', qty_num: 5, reason: 'spoiled' }, 'dp-waste'));
    expect(await reads()).toBe(1);
    expect(ownerDayHash({ ...before, deliveries: (await read(db, branchConfig()!))! })).toBe(ownerDayHash(before));
    ok(await post(kit.hub, kit.manager, 'price-receipt', 'PriceReceipt', { event_id: id, seen_price_event_id: null, lines: [{ line_no: 2, price_total_minor: '50000' }] }, 'dp-price'));
    expect(await reads()).toBeGreaterThan(1);
    expect(await reads()).toBe(1);
    await undo(id);
    expect(await reads()).toBeGreaterThan(1);
    useInventory(items('ml'));
    expect(await reads()).toBeGreaterThan(1);
  });
});
