// 08 v1.4 Part D §6.6 `GET /queries/inventory-day?business_day_id=` (any S15 permission), S1, S2, S6, S10, S14, S18,
// S19, §10.2 test 15, with the v1.0.1 patch (Dp-7: no reversal on a sheeted day; Dp-10: an unknown day → `404
// BUSINESS_DAY_NOT_FOUND`; Dp-11: the day row). Owner rulings: G-6 (a packet always shows its menu cost), G-10 (today's
// cost reads the fold only in the item's current unit), G-11 (no countable day → `404 { business_day_id: null }`).
// D§11 step 11; 08d plan h6. The moves and counts go through the real commands (h3, h4); sheets are seeded with
// appendSheet (AD-1). Statements: the hub db spy meter (helpers/statement-counter) on the query db handle.
import { InventoryDayResponse, type BranchConfig } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { queryRegistry } from '../../src/queries/registry';
import { currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { deviceProfile } from '../../src/auth/device-profile';
import { currentDirectory } from '../../src/auth/guards';
import { post, type Reply, type Who } from '../billing/fixtures';
import { statementCounter } from '../helpers/statement-counter';
import { useInventory } from './fixtures/peak-day';
import { appendDeviceProfile, seedDirectory } from '../helpers/test-hub';
import { STAFF } from '../voids/fixtures';
import { appendSheet, closeSheetDay, nextSheetDay, openNextSheetDay, sheetDirectory, sheetInventory, startSheetKit, STORE, SX, type SheetKit } from './fixtures/sheet';

let kit: SheetKit | undefined;
let counter: ReturnType<typeof statementCounter> | undefined;

afterEach(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  await kit?.hub.close();
  kit = undefined;
  counter = undefined;
});

async function start(): Promise<SheetKit> {
  kit = await startSheetKit();
  return kit;
}

type Day = InventoryDayResponse;
type Got = { status: number; data: Day; error: { code: string; details: Record<string, unknown> } | undefined; statements: number };

/** GET /queries/inventory-day as `who` (device session); statements metered on the query db handle. */
async function dayView(who: Who, business_day_id?: string): Promise<Got> {
  const hub = kit!.hub;
  counter ??= statementCounter(hub.deps.readDb);
  counter.reset();
  const url = business_day_id === undefined ? '/queries/inventory-day' : `/queries/inventory-day?business_day_id=${business_day_id}`;
  const res = await hub.app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken } });
  const statements = counter.count;
  const body = res.json() as { data: Day; error?: { code: string; details: Record<string, unknown> } };
  return { status: res.statusCode, data: body.data, error: body.error, statements };
}

/** 200, the P0.3 wire, 8 statements (§6.6 "Statements: 7 fixed, ⚠️ 08 v1.4.6 E3-12"). */
async function view(who: Who, business_day_id?: string): Promise<Day> {
  const r = await dayView(who, business_day_id);
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  expect(r.statements, '§6.6: 8 statements, fixed (⚠️ 15 v0.3 O-2: + the weekly items\' last counts)').toBe(8);
  expect(InventoryDayResponse.safeParse(r.data).success, 'the P0.3 wire').toBe(true);
  return r.data;
}

const ok = (r: Reply): Reply => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};

function aItem(d: Day, id: string): Day['a_items'][number] {
  const row = d.a_items.find((a) => a.stock_item_id === id);
  expect(row, `a_items has ${id}`).toBeDefined();
  return row!;
}

function cookedItem(d: Day, id: string): Day['cooked_items'][number] {
  const row = d.cooked_items.find((a) => a.stock_item_id === id);
  expect(row, `cooked_items has ${id}`).toBeDefined();
  return row!;
}

const receive = (who: Who, lines: Record<string, unknown>[]) => post(kit!.hub, who, 'receive-goods', 'ReceiveGoods', { lines });
const transfer = (who: Who, lines: Record<string, unknown>[]) => post(kit!.hub, who, 'receive-transfer', 'ReceiveTransfer', { from_label: 'CK', lines });
const waste = (who: Who, p: Record<string, unknown>) => post(kit!.hub, who, 'record-waste', 'RecordWaste', p);
const count = (who: Who, entries: Record<string, unknown>[], business_day_id = kit!.business_day_id) =>
  post(kit!.hub, who, 'record-count', 'RecordCount', { business_day_id, entries });

/** The inventory key with extra items / recipes (test data in 08b's shape, read element-wise). */
function inventoryWith(o: { items?: unknown[]; recipes?: unknown[]; patch?: (i: { stock_item_id: string } & Record<string, unknown>) => Record<string, unknown> }): unknown {
  const inv = sheetInventory() as { items: Array<{ stock_item_id: string } & Record<string, unknown>>; recipes: unknown[] };
  const items = inv.items.map((i) => (o.patch === undefined ? i : o.patch(i)));
  return { ...inv, items: [...items, ...(o.items ?? [])], recipes: [...inv.recipes, ...(o.recipes ?? [])] };
}

/** The store keeper's full day on the open day (the "Example day" of §6.6). */
async function storeKeeperDay(k: SheetKit): Promise<void> {
  // BEEF 10 kg at Rs 16 000 (160 minor / g); PAYE 18.5 kg, 92 pcs, Rs 22 200 (120 minor / g)
  ok(
    await receive(k.storeKeeper, [
      { stock_item_id: SX.beef, unit_name: 'kg', qty_num: 10, price_total_minor: '1600000' },
      { stock_item_id: SX.paye, unit_name: 'kg', qty_num: 37, qty_den: 2, piece_count: 92, price_total_minor: '2220000' },
    ]),
  );
  // G-6: a priced receipt of the packet moves its fold average, the view still shows the menu cost
  ok(await receive(k.manager, [{ stock_item_id: SX.packet, unit_name: 'pkt', qty_num: 1, price_total_minor: '999999', confirm_large_price: true }]));
  ok(await transfer(k.manager, [{ stock_item_id: SX.packet, unit_name: 'pkt', qty_num: 2 }]));
  ok(await waste(k.storeKeeper, { stage: 'raw', stock_item_id: SX.beef, unit_name: 'g', qty_num: 500, reason: 'spoiled' }));
  ok(await waste(k.storeKeeper, { stage: 'cooked', stock_item_id: SX.payeCooked, unit_name: 'piece', qty_num: 2, reason: 'burnt' }));
  ok(
    await count(k.storeKeeper, [
      { stock_item_id: SX.beef, qty: { unit_name: 'g', qty_num: 9_000 } },
      { stock_item_id: SX.payeCooked, qty: { unit_name: 'piece', qty_num: 14 }, is_estimated: true },
      { stock_item_id: SX.ghee, qty: null },
    ]),
  );
  // after the count: an unpriced BEEF receipt (moves_after_count) and a GHEE receipt after GHEE's null count
  ok(await receive(k.manager, [{ stock_item_id: SX.beef, unit_name: 'kg', qty_num: 1 }]));
  ok(await receive(k.manager, [{ stock_item_id: SX.ghee, unit_name: 'kg', qty_num: 1 }]));
}

describe('[08d #15] GET /queries/inventory-day (Part D §6.6)', () => {
  it('[08d #15] the open day by default: 8 statements, figures, todays_cost labels, counted by, piece_count, moves_after_count', async () => {
    const k = await start();
    await storeKeeperDay(k);
    const d = await view(k.storeKeeper);
    expect(d.business_day_id).toBe(k.business_day_id);
    expect(d.business_date).toBe(k.business_date);
    expect(d.day_state).toBe('open');
    expect(d.sheet).toBeNull();
    expect(d.required_frozen).toBe(true);
    expect(d.no_longer_tracked).toEqual([]);
    expect(d.dropped).toBe(0);
    expect(d.next_day_open).toBe(false);
    expect(d.cooked_items.map((c) => c.count_only)).toEqual([null]);
    expect(d.a_items.map((a) => a.stock_item_id)).toEqual([SX.beef, SX.ghee, SX.paye, SX.anday, SX.packet]);
    expect(d.cooked_items.map((c) => c.stock_item_id)).toEqual([SX.payeCooked]);

    const beef = aItem(d, SX.beef);
    expect(beef).toMatchObject({ name: SX.beef, code: null, stock_unit: 'g', must_weigh_on_receipt: false, track_piece_count: false });
    expect(beef).toMatchObject({ received: 11_000, received_pieces: 0, transfer_in: 0, user_waste_raw: 500, moves_after_count: true });
    expect(beef.todays_cost).toEqual({ unit_cost_micro: '160000000', source: 'mwa', display_per: { unit: 'kg', minor: '160000' } });
    expect(beef.count).toMatchObject({ qty_stock_units: 9_000, is_estimated: false, counted_by_name: 'Store keeper' });
    expect(typeof beef.count?.counted_at).toBe('number');

    // S6 / S18: no priced receipt → the menu cost, labelled 'menu'; a receipt after a NULL count is not "after count"
    const ghee = aItem(d, SX.ghee);
    expect(ghee.todays_cost).toEqual({ unit_cost_micro: '90000000', source: 'menu', display_per: { unit: 'kg', minor: '90000' } });
    expect(ghee.count).toMatchObject({ qty_stock_units: null, counted_by_name: 'Store keeper' });
    expect(ghee).toMatchObject({ received: 1_000, moves_after_count: false });

    // S4: the piece count of the receipts; the S4 flags; the units it can be entered in (08a I5)
    const paye = aItem(d, SX.paye);
    expect(paye).toMatchObject({ received: 18_500, received_pieces: 92, must_weigh_on_receipt: true, track_piece_count: true, count: null, moves_after_count: false });
    expect(paye.todays_cost).toEqual({ unit_cost_micro: '120000000', source: 'mwa', display_per: { unit: 'kg', minor: '120000' } });
    expect(paye.units[0]).toEqual({ unit_name: 'g', num: '1', den: '1' });
    expect(paye.units).toContainEqual({ unit_name: 'pcs', num: '200', den: '1' });
    expect(paye.units).toContainEqual({ unit_name: 'kg', num: '1000', den: '1' });

    // G-6: the packet shows its menu cost (Rs 1 500 / pkt of 1 000 g), never its fold average
    const packet = aItem(d, SX.packet);
    expect(packet).toMatchObject({ code: 'TP-1', received: 1_000, transfer_in: 2_000 });
    expect(packet.todays_cost).toEqual({ unit_cost_micro: '150000000', source: 'menu', display_per: { unit: 'kg', minor: '150000' } });

    const anday = aItem(d, SX.anday);
    expect(anday).toMatchObject({ stock_unit: 'piece', received: 0, count: null });
    expect(anday.todays_cost).toEqual({ unit_cost_micro: '3500000000', source: 'menu', display_per: { unit: 'piece', minor: '3500' } });
    expect(anday.units).toContainEqual({ unit_name: 'darjan', num: '12', den: '1' });

    // S10: the cooked item, in its own unit
    const cooked = cookedItem(d, SX.payeCooked);
    expect(cooked).toMatchObject({ name: SX.payeCooked, stock_unit: 'piece', user_waste: 2, moves_after_count: false });
    expect(cooked.count).toMatchObject({ qty_stock_units: 14, is_estimated: true, counted_by_name: 'Store keeper' });

    // my_entries: the asker's own entries of the day, by seq; S19 without a read (moves reversible, counts never)
    expect(d.my_entries.map((e) => [e.type, e.reversible])).toEqual([
      ['GoodsReceived', true],
      ['WasteRecorded', true],
      ['WasteRecorded', true],
      ['CountRecorded', false],
      ['CountRecorded', false],
      ['CountRecorded', false],
    ]);
    expect(d.my_entries.map((e) => e.summary)).toEqual([
      `${SX.beef} 10000 g, ${SX.paye} 18500 g`,
      `${SX.beef} 500 g`,
      `${SX.payeCooked} 2 piece`,
      `${SX.beef} 9000 g`,
      `${SX.payeCooked} 14 piece`,
      `${SX.ghee} –`,
    ]);

    // G-15 (a): the Manager holds close-daily-sheet → every entry of the day (by seq), the others' named from the directory
    const m = await view(k.manager);
    expect(m.my_entries.map((e) => e.type)).toEqual([
      'GoodsReceived',
      'GoodsReceived',
      'StockTransferReceived',
      'WasteRecorded',
      'WasteRecorded',
      'CountRecorded',
      'CountRecorded',
      'CountRecorded',
      'GoodsReceived',
      'GoodsReceived',
    ]);
  });

  it('[08d #15] G-15 (a) my_entries: a close-daily-sheet holder sees every entry of the day, anyone else only their own', async () => {
    const k = await start();
    ok(await receive(k.storeKeeper, [{ stock_item_id: SX.beef, unit_name: 'kg', qty_num: 2 }]));
    ok(await receive(k.manager, [{ stock_item_id: SX.ghee, unit_name: 'kg', qty_num: 1 }]));
    ok(await count(k.storeKeeper, [{ stock_item_id: SX.beef, qty: { unit_name: 'g', qty_num: 1_500 } }]));
    const mine = (d: Day) => d.my_entries.map((e) => [e.type, e.summary, e.reversible]);

    // the Manager (close-daily-sheet): his own entry plus the Store keeper's, named from the in-memory directory;
    // another person's move is reversible (S19 + close-daily-sheet), a count never; still 8 statements (view())
    expect(mine(await view(k.manager))).toEqual([
      ['GoodsReceived', `Store keeper: ${SX.beef} 2000 g`, true],
      ['GoodsReceived', `${SX.ghee} 1000 g`, true],
      ['CountRecorded', `Store keeper: ${SX.beef} 1500 g`, false],
    ]);
    // the Owner holds it too
    expect((await view(k.owner)).my_entries).toHaveLength(3);
    // the Store keeper (no close-daily-sheet): only his own, the Manager's receipt is absent
    expect(mine(await view(k.storeKeeper))).toEqual([
      ['GoodsReceived', `${SX.beef} 2000 g`, true],
      ['CountRecorded', `${SX.beef} 1500 g`, false],
    ]);

    // the Manager with close-daily-sheet denied → back to his own entry only
    const dir = await sheetDirectory();
    await seedDirectory(k.hub, {
      ...dir,
      directory_version: dir.directory_version + 1,
      staff: dir.staff.map((s) => (s.staff_id === STAFF.manager ? { ...s, denied_permissions: ['close-daily-sheet'] } : s)),
    });
    expect(mine(await view(k.manager))).toEqual([['GoodsReceived', `${SX.ghee} 1000 g`, true]]);
  });

  it('[08d #15] G-15 (a) ⚠️ 08 v1.4.5 S1b-2: on an everyone device with the Inventory screen everyone sees every entry; without the screen → 403', async () => {
    const k = await start();
    ok(await receive(k.storeKeeper, [{ stock_item_id: SX.beef, unit_name: 'kg', qty_num: 2 }]));
    ok(await receive(k.manager, [{ stock_item_id: SX.ghee, unit_name: 'kg', qty_num: 1 }]));
    ok(await count(k.storeKeeper, [{ stock_item_id: SX.beef, qty: { unit_name: 'g', qty_num: 1_500 } }]));
    appendDeviceProfile(k.hub, k.manager.deviceId, { access: 'everyone', screens: ['dine_in', 'inventory'] });
    expect((await view(k.manager)).my_entries.map((e) => [e.type, e.summary, e.reversible])).toEqual([
      ['GoodsReceived', `Store keeper: ${SX.beef} 2000 g`, true],
      ['GoodsReceived', `${SX.ghee} 1000 g`, true],
      ['CountRecorded', `Store keeper: ${SX.beef} 1500 g`, false],
    ]);
    appendDeviceProfile(k.hub, k.manager.deviceId, { access: 'everyone', screens: ['dine_in', 'manager'] });
    expect((await dayView(k.manager)).status).toBe(403);
  });

  it('[08d #15] G-15 (a) a sheeted day: the holder still sees every entry, none reversible (Dp-7)', async () => {
    const k = await start();
    ok(await receive(k.storeKeeper, [{ stock_item_id: SX.beef, unit_name: 'kg', qty_num: 2 }]));
    const d1 = await closeSheetDay(k);
    appendSheet(k.hub, d1);
    const d = await view(k.manager, d1.business_day_id);
    expect(d.my_entries.map((e) => [e.type, e.summary, e.reversible])).toEqual([['GoodsReceived', `Store keeper: ${SX.beef} 2000 g`, false]]);
  });

  it('[08d #15] the open day by default with a closed day before it; that day by its id; reversible false after a later sheet', async () => {
    const k = await start();
    ok(await receive(k.storeKeeper, [{ stock_item_id: SX.beef, unit_name: 'kg', qty_num: 2 }]));
    const { closed: d1 } = await nextSheetDay(k);
    // D closed, no sheet, D+1 open → the open day by default
    expect((await view(k.storeKeeper)).business_day_id).toBe(k.business_day_id);
    // D, asked by id: closed, no sheet
    const old = await view(k.storeKeeper, d1.business_day_id);
    expect(old).toMatchObject({ business_day_id: d1.business_day_id, business_date: d1.business_date, day_state: 'closed', sheet: null });
    expect(old.my_entries.map((e) => [e.type, e.reversible])).toEqual([['GoodsReceived', true]]);
    const d2 = await closeSheetDay(k);
    appendSheet(k.hub, d2);
    // D+1 closed WITH a sheet, D closed without → no default (08 v1.4.4 §6.6, #43); D by its id
    const later = await view(k.storeKeeper, d1.business_day_id);
    expect(later.business_day_id).toBe(d1.business_day_id);
    expect(later.day_state).toBe('closed');
    // S19 / S14: a later day has a sheet → the entry can no longer be reversed (later_sheet)
    expect(later.my_entries.map((e) => [e.type, e.reversible])).toEqual([['GoodsReceived', false]]);
  });

  it('[08e #43; §6.6, S14; QA P1-32] the default skips a day that a later sheet has passed: D−1 closed with no sheet, D closed with one, no day open → 404 null, 1 statement', async () => {
    const k = await start();
    const { closed: d1 } = await nextSheetDay(k);
    const d2 = await closeSheetDay(k);
    // both closed, no sheet yet → the latest closed day
    expect((await view(k.storeKeeper)).business_day_id).toBe(d2.business_day_id);
    appendSheet(k.hub, d2);
    const none = await dayView(k.storeKeeper);
    expect([none.status, none.error?.code, none.error?.details]).toEqual([404, 'BUSINESS_DAY_NOT_FOUND', { business_day_id: null }]);
    expect(none.statements).toBe(1);
    // asked for by its id: answered as before
    expect(await view(k.storeKeeper, d1.business_day_id)).toMatchObject({ business_day_id: d1.business_day_id, day_state: 'closed', sheet: null });
    // a day open → that day, whatever sheets there are
    await openNextSheetDay(k);
    expect(await view(k.storeKeeper)).toMatchObject({ business_day_id: k.business_day_id, day_state: 'open' });
  });

  it('[08e #43; §6.6, S14; QA P1-32] D−1 closed with its sheet, D closed with none, no day open → D', async () => {
    const k = await start();
    const { closed: d1 } = await nextSheetDay(k);
    appendSheet(k.hub, d1);
    const d2 = await closeSheetDay(k);
    expect(await view(k.storeKeeper)).toMatchObject({ business_day_id: d2.business_day_id, day_state: 'closed', sheet: null });
  });

  it('[08d #15] a sheeted day: the sheet row, reversible false (Dp-7 has_sheet); G-11 no countable day → 404 business_day_id null', async () => {
    const k = await start();
    ok(await receive(k.storeKeeper, [{ stock_item_id: SX.beef, unit_name: 'kg', qty_num: 2 }]));
    const d1 = await closeSheetDay(k);
    const sheet = appendSheet(k.hub, d1);
    const d = await view(k.storeKeeper, d1.business_day_id);
    expect(d.sheet).toEqual({ event_id: sheet.event_id, flag_summary: { over: 0, under: 0, unreliable: 5, ok: 0 }, out_of_date: false });
    expect(d.my_entries.map((e) => [e.type, e.reversible])).toEqual([['GoodsReceived', false]]);
    // every day sheeted, none open → no default day
    const none = await dayView(k.storeKeeper);
    expect(none.status).toBe(404);
    expect(none.error?.code).toBe('BUSINESS_DAY_NOT_FOUND');
    expect(none.error?.details).toEqual({ business_day_id: null });
  });

  it('[08d #15] unknown day → 404 BUSINESS_DAY_NOT_FOUND (Dp-10, 1 statement); no S15 key → 403 (0); not configured → 409 (0)', async () => {
    const k = await start();
    const unknown = await dayView(k.storeKeeper, 'NO-SUCH-DAY');
    expect(unknown.status).toBe(404);
    expect(unknown.error?.code).toBe('BUSINESS_DAY_NOT_FOUND');
    expect(unknown.error?.details).toEqual({ business_day_id: 'NO-SUCH-DAY' });
    expect(unknown.statements).toBe(1);
    const cashier = await dayView(k.cashier);
    expect(cashier.status).toBe(403);
    expect(cashier.error?.code).toBe('PERMISSION_DENIED');
    expect(cashier.error?.details).toEqual({ permission: 'receive-stock', grant: 'not_granted' });
    expect(cashier.statements).toBe(0);
    const entry = currentConfigEntry()!;
    swapBranchConfig({ ...entry, config: { ...entry.config, inventory: undefined } as BranchConfig }); // S2: no `inventory` key
    const notSet = await dayView(k.storeKeeper);
    expect(notSet.status).toBe(409);
    expect(notSet.error?.code).toBe('INVENTORY_NOT_CONFIGURED');
    expect(notSet.statements).toBe(0);
  });

  it('[08d #15] no_longer_tracked (frozen set), count-only items and why, dropped', async () => {
    const k = await start();
    ok(await count(k.storeKeeper, [{ stock_item_id: SX.beef, qty: { unit_name: 'g', qty_num: 0 } }])); // freezes the set
    const prepared = (id: string) => ({ stock_item_id: id, kind: 'prepared', name: id, code: null, stock_unit: 'piece', cost_category: 'food', is_a_item: true });
    useInventory(
      inventoryWith({
        // ANDAY unticked after the day's set was frozen
        patch: (i) => (i.stock_item_id === SX.anday ? { ...i, is_a_item: false } : i),
        // KHEER: ticked, its recipe uses only RICE (not an A-item); HALWA: ticked, no recipe; one malformed element
        items: [prepared('KHEER'), prepared('HALWA'), { stock_item_id: 'BAD' }],
        recipes: [
          {
            recipe_version_id: 'RV-KHEER',
            status: 'published',
            owner_type: 'stock_item',
            owner_id: 'KHEER',
            basis: 'per_batch',
            base_qty: null,
            measure_unit: null,
            recipe_archived: false,
            batch_yield_qty: '10',
            batch_stock_unit: 'piece',
            misc_allowance_bp: 0,
            published_at: 1_700_000_000_000,
            lines: [{ stock_item_id: SX.rice, stock_qty_num: '1000', stock_qty_den: '1', stock_unit: 'g', qty_basis: 'AP' }],
          },
        ],
      }),
    );
    const d = await view(k.storeKeeper);
    expect(d.required_frozen).toBe(true);
    expect(d.no_longer_tracked).toEqual([SX.anday]);
    expect(d.a_items.map((a) => a.stock_item_id)).not.toContain(SX.anday);
    // ⚠️ 08 v1.4.6 E3-1, E3-12: tracked, counted only; was `ignored_ticked`
    expect(d.cooked_items.map((c) => [c.stock_item_id, c.count_only])).toEqual([[SX.payeCooked, null], ['KHEER', 'uses_no_counted_ingredient'], ['HALWA', 'no_recipe']]);
    expect(d).not.toHaveProperty('ignored_ticked');
    expect(d.other_items.map((o) => o.stock_item_id)).toContain(SX.anday);
    expect(d.dropped).toBe(1);
  });

  it('[08d #15] G-10: a stock-unit change reads no history — the menu cost or null, never the old average', async () => {
    const k = await start();
    ok(await receive(k.storeKeeper, [{ stock_item_id: SX.beef, unit_name: 'kg', qty_num: 10, price_total_minor: '1600000' }]));
    expect(aItem(await view(k.storeKeeper), SX.beef).todays_cost?.source).toBe('mwa');
    // BEEF now counted in pieces (its g price rows no longer price it): no history in the new unit, no menu cost → null
    useInventory(inventoryWith({ patch: (i) => (i.stock_item_id === SX.beef ? { ...i, stock_unit: 'piece' } : i) }));
    const beef = aItem(await view(k.storeKeeper), SX.beef);
    expect(beef.stock_unit).toBe('piece');
    expect(beef.todays_cost).toBeNull();
  });

  it('[08d #15] G-7 / G-10: a unit change mid-day — the day view shows only the current unit\'s rows, never a g + piece sum', async () => {
    const k = await start();
    ok(await receive(k.storeKeeper, [{ stock_item_id: SX.beef, unit_name: 'kg', qty_num: 2 }]));
    ok(await waste(k.storeKeeper, { stage: 'raw', stock_item_id: SX.beef, unit_name: 'g', qty_num: 100, reason: 'spoiled' }));
    ok(await count(k.storeKeeper, [{ stock_item_id: SX.beef, qty: { unit_name: 'g', qty_num: 1_500 } }]));
    useInventory(inventoryWith({ patch: (i) => (i.stock_item_id === SX.beef ? { ...i, stock_unit: 'piece' } : i) }));
    ok(await receive(k.storeKeeper, [{ stock_item_id: SX.beef, unit_name: 'piece', qty_num: 3 }]));
    const beef = aItem(await view(k.storeKeeper), SX.beef);
    expect(beef.stock_unit).toBe('piece');
    // only the piece receipt; the g receipt, g waste and g count are left out
    expect(beef).toMatchObject({ received: 3, received_pieces: 0, transfer_in: 0, user_waste_raw: 0, count: null, moves_after_count: false });
  });

  it('[08d #15] a cooked waste after the cooked count → moves_after_count true', async () => {
    const k = await start();
    ok(await count(k.storeKeeper, [{ stock_item_id: SX.payeCooked, qty: { unit_name: 'piece', qty_num: 14 } }]));
    ok(await waste(k.storeKeeper, { stage: 'cooked', stock_item_id: SX.payeCooked, unit_name: 'piece', qty_num: 3, reason: 'burnt' }));
    const cooked = cookedItem(await view(k.storeKeeper), SX.payeCooked);
    expect(cooked).toMatchObject({ user_waste: 3, moves_after_count: true });
    expect(cooked.count?.qty_stock_units).toBe(14);
  });

  it('[08d #15] my_entries.reversible false when the actor lacks reverse-inventory-entry (S19)', async () => {
    const k = await start();
    const dir = await sheetDirectory();
    await seedDirectory(k.hub, {
      ...dir,
      directory_version: dir.directory_version + 1,
      staff: dir.staff.map((s) => (s.staff_id === STORE.staff ? { ...s, denied_permissions: ['reverse-inventory-entry'] } : s)),
    });
    ok(await receive(k.storeKeeper, [{ stock_item_id: SX.beef, unit_name: 'kg', qty_num: 2 }]));
    const d = await view(k.storeKeeper);
    expect(d.my_entries.map((e) => [e.type, e.reversible])).toEqual([['GoodsReceived', false]]);
  });

  it('[08d #15] no engine read: the handler never touches the engine state', async () => {
    const k = await start();
    await storeKeeperDay(k);
    const def = queryRegistry(k.hub.app).byResource('inventory-day');
    expect(def, 'inventory-day is registered').toBeDefined();
    const touched: string[] = [];
    const state = new Proxy({}, { get: (_t, p) => (touched.push(String(p)), undefined), has: (_t, p) => (touched.push(String(p)), false) });
    const directory = currentDirectory(k.hub.app).forSession({ staff_id: STORE.staff, device_id: k.storeKeeper.deviceId }, deviceProfile);
    const out = def!.handle(
      {
        db: k.hub.deps.readDb,
        page: { cursor: null, limit: 50 },
        directory,
        device: undefined,
        session: { staff_id: STORE.staff } as never,
        state: state as never,
        branchConfig: currentConfigEntry()!.config as BranchConfig,
        now: k.hub.clock.branchNow(),
      },
      {},
    ) as { data: Day };
    expect(out.data.business_day_id).toBe(k.business_day_id);
    expect(out.data.my_entries.length).toBe(6);
    expect(touched).toEqual([]);
  });
});

describe('[08d #15] G-18 (a) closable_day (Part D §6.6, additive; folded into the Dp-11 day row, 8 statements)', () => {
  /** view() + the field is on the wire (the schema parses it back unchanged). */
  async function closable(who: Who, business_day_id?: string): Promise<Day['closable_day']> {
    const d = await view(who, business_day_id);
    expect(d, 'closable_day is on the wire').toHaveProperty('closable_day');
    expect(InventoryDayResponse.parse(d).closable_day).toEqual(d.closable_day);
    return d.closable_day;
  }

  it('[08d #15] G-18 (a) open D+1, D closed without a sheet → closable_day = D (8 statements)', async () => {
    const k = await start();
    // the first day, open, nothing before it → null
    expect(await closable(k.storeKeeper)).toBeNull();
    const { closed: d1 } = await nextSheetDay(k);
    expect(await closable(k.storeKeeper)).toEqual({ business_day_id: d1.business_day_id, business_date: d1.business_date });
    // the open day asked by id: the same
    expect(await closable(k.storeKeeper, k.business_day_id)).toEqual({ business_day_id: d1.business_day_id, business_date: d1.business_date });
  });

  it('[08d #15] G-18 (a) D has a sheet → closable_day null (8 statements)', async () => {
    const k = await start();
    const d1 = await closeSheetDay(k);
    appendSheet(k.hub, d1);
    await openNextSheetDay(k);
    expect(await closable(k.storeKeeper)).toBeNull();
  });

  it('[08d #15] G-18 (a) a later day has a sheet → closable_day null (8 statements)', async () => {
    const k = await start();
    // D closed without a sheet, D+1 closed with a sheet, D+2 open: D is before a sheet, D+1 has one
    await nextSheetDay(k);
    const d2 = await closeSheetDay(k);
    appendSheet(k.hub, d2);
    await openNextSheetDay(k);
    expect(await closable(k.storeKeeper)).toBeNull();
  });

  it('[08d #15] G-18 (a) the shown day is closed → closable_day null (8 statements)', async () => {
    const k = await start();
    const { closed: d1 } = await nextSheetDay(k);
    // a closed day asked by id while D+1 is open
    expect(await closable(k.storeKeeper, d1.business_day_id)).toBeNull();
    // no open day: the default is the latest closed day without a sheet (D+1), itself closed
    const d2 = await closeSheetDay(k);
    const dflt = await view(k.storeKeeper);
    expect(dflt.business_day_id).toBe(d2.business_day_id);
    expect(dflt.day_state).toBe('closed');
    expect(dflt.closable_day).toBeNull();
  });
});
