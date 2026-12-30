// 08 v1.4 Part D §6.1 `ReceiveGoods`, S2–S6, S19, §3.2, §3.3 (D§11 step 8; 08d plan h3): tests #8 and #9 through the
// real hub pipeline (POST /commands/receive-goods) on the sheet kit (P0.6). Statements (§6.1 "2 + 1 event + 1 + 2 ×
// lines"): the handler and the projection's fold are metered apart (`meterMoves`): handler 2 (open day + the lines'
// cost rows); fold 1 day_seq + 2 × lines (h1's apply); the event row is the writer's.
import type { BranchConfig } from '@pos/events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { requireInventory } from '../../src/inventory/items';
import { branchConfig, currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { post, STAFF, signIn, type Reply, type Who } from '../billing/fixtures';
import { statementCounter } from '../helpers/statement-counter';
import type { TestHub } from '../helpers/test-hub';
import { meterCommand } from './fixtures/meters';
import { useInventory } from './fixtures/peak-day';
import { closeSheetDay, sheetInventory, startSheetKit, SX, type SheetKit } from './fixtures/sheet';

// The inventory projection (h1) registered as built, its `apply` wrapped by a pass-through statement meter (a spy: the
// real apply runs), so a test pins the fold of a command's event apart from the handler and the writer's own statements.
const foldMeter = vi.hoisted(() => ({ count: (): number => 0, last: undefined as number | undefined }));
vi.mock('../../src/inventory/projections/inventory', async (importOriginal) => {
  const m = await importOriginal<typeof import('../../src/inventory/projections/inventory')>();
  return {
    ...m,
    registerInventoryProjection: (projections: Parameters<typeof m.registerInventoryProjection>[0]) => {
      const p = m.inventoryProjection();
      projections.register({
        ...p,
        apply(tx, e, mode) {
          const before = foldMeter.count();
          try {
            p.apply(tx, e, mode);
          } finally {
            foldMeter.last = foldMeter.count() - before;
          }
        },
      });
    },
  };
});

let kit: SheetKit | undefined;

afterEach(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  await kit?.hub.close();
  kit = undefined;
});


/** The applied snapshot without its `inventory` key (useInventory(undefined) would take its parameter default). */
function noInventoryKey(): void {
  const entry = currentConfigEntry()!;
  const config: Record<string, unknown> = { ...entry.config };
  delete config['inventory'];
  swapBranchConfig({ ...entry, config: config as unknown as BranchConfig });
}

const db = () => kit!.hub.deps.db;

let cmdSeq = 0;
function receive(who: Who, payload: Record<string, unknown>, commandId?: string): Promise<Reply> {
  cmdSeq += 1;
  return post(kit!.hub, who, 'receive-goods', 'ReceiveGoods', payload, commandId ?? `rcv-${cmdSeq}`);
}

const kg = (stock_item_id: string, qty_num: number, o: Record<string, unknown> = {}) => ({ stock_item_id, unit_name: 'kg', qty_num, ...o });

/** The handler's statements (meterCommand) and the inventory projection's apply of the command's event (h1's fold). */
function meterMoves(hub: TestHub, path: string): { readonly handler: number | undefined; readonly fold: number | undefined } {
  const handler = meterCommand(hub, path);
  const counter = statementCounter(hub.deps.db);
  foldMeter.count = () => counter.count;
  foldMeter.last = undefined;
  return {
    get handler() {
      return handler.handler;
    },
    get fold() {
      return foldMeter.last;
    },
  };
}

const costRow = (id: string) =>
  db().prepare('SELECT avg_micro, on_hand_stock_units, max_seen, stock_unit FROM inventory_item_cost WHERE stock_item_id = ?').get(id) as
    | { avg_micro: string | null; on_hand_stock_units: number; max_seen: number | null; stock_unit: string }
    | undefined;
const eventsOf = (type: string) => db().prepare('SELECT COUNT(*) FROM events WHERE event_type = ?').pluck().get(type) as number;

describe('[08d #8] ReceiveGoods happy path', () => {
  it('[08d #8] paye 18.5 kg (185/10), 92 pieces, Rs 33,300 + beef 12 kg unpriced: the event (business_day_id + label), moves, cost, result', async () => {
    kit = await startSheetKit();
    const r = await receive(kit.storeKeeper, {
      supplier_name_freetext: 'Ali meat shop',
      lines: [kg(SX.paye, 185, { qty_den: 10, piece_count: 92, price_total_minor: '3330000' }), kg(SX.beef, 12)],
    });
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    expect(r.events).toHaveLength(1);
    const e = r.events[0]!;
    const grn_id = (r.result as { grn_id: string }).grn_id;
    expect(e).toMatchObject({ event_type: 'GoodsReceived', stream_type: 'inventory', stream_id: `grn:${grn_id}`, actor_id: STORE_STAFF });
    expect(e.payload).toEqual({
      grn_id,
      business_day_id: kit.business_day_id,
      business_date: kit.business_date,
      mode: 'quick_receive',
      supplier_name_freetext: 'Ali meat shop',
      supplier_id: null, // ⚠️ 14 v0.3 I-1: none chosen
      purchase: { after: { order_id: expect.any(String) as string, order_no: 1 } }, // ⚠️ 15 v0.3 O-20
      lines: [
        { line_no: 1, stock_item_id: SX.paye, stock_unit: 'g', unit_name: 'kg', qty_num: 185, qty_den: 10, conv_num: 1000, conv_den: 1, qty_stock_units: 18_500, piece_count: 92, price_total_minor: '3330000' },
        { line_no: 2, stock_item_id: SX.beef, stock_unit: 'g', unit_name: 'kg', qty_num: 12, qty_den: 1, conv_num: 1000, conv_den: 1, qty_stock_units: 12_000 },
      ],
    });
    // the moves (h1's apply) and the S6 cost: first priced receipt avg = divRound(3 330 000 × 10⁶, 18 500) = 180 000 000
    const moves = db().prepare('SELECT line_no, stock_item_id, move, qty_stock_units, piece_count, price_total_minor, business_day_id, actor_id FROM inventory_moves ORDER BY line_no').all();
    expect(moves).toEqual([
      { line_no: 1, stock_item_id: SX.paye, move: 'received', qty_stock_units: 18_500, piece_count: 92, price_total_minor: 3_330_000, business_day_id: kit.business_day_id, actor_id: STORE_STAFF },
      { line_no: 2, stock_item_id: SX.beef, move: 'received', qty_stock_units: 12_000, piece_count: null, price_total_minor: null, business_day_id: kit.business_day_id, actor_id: STORE_STAFF },
    ]);
    expect(costRow(SX.paye)).toEqual({ avg_micro: '180000000', on_hand_stock_units: 18_500, max_seen: 18_500, stock_unit: 'g' });
    expect(costRow(SX.beef)).toEqual({ avg_micro: null, on_hand_stock_units: 12_000, max_seen: 12_000, stock_unit: 'g' });
    // result: today's cost after the receipt — paye by its MWA (Rs 1.80/g = Rs 1 800/kg), beef unpriced → menu cost
    expect(r.result).toEqual({
      grn_id,
      lines: [
        { stock_item_id: SX.paye, qty_stock_units: 18_500, todays_cost: { unit_cost_micro: '180000000', source: 'mwa', display_per: { unit: 'kg', minor: '180000' } } },
        { stock_item_id: SX.beef, qty_stock_units: 12_000, todays_cost: { unit_cost_micro: '160000000', source: 'menu', display_per: { unit: 'kg', minor: '160000' } } },
      ],
      after_order_no: 1, // 15 v0.3 O-20 (I-3): the order that was made afterwards
    });
  });

  it('[08d #8] a second priced receipt moves the MWA (one divRound) and the result shows it; an unpriced line leaves avg unchanged', async () => {
    kit = await startSheetKit();
    expect((await receive(kit.storeKeeper, { lines: [kg(SX.beef, 10, { price_total_minor: '1500000' })] })).status).toBe(200);
    const r = await receive(kit.storeKeeper, { lines: [kg(SX.beef, 5, { price_total_minor: '900000' }), kg(SX.ghee, 2)] });
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    // divRound(10 000 × 150 000 000 + 900 000 × 10⁶, 15 000) = 160 000 000
    expect(costRow(SX.beef)).toMatchObject({ avg_micro: '160000000', on_hand_stock_units: 15_000, max_seen: 10_000 });
    const lines = (r.result as { lines: Array<{ todays_cost: { unit_cost_micro: string; source: string } | null }> }).lines;
    expect(lines[0]!.todays_cost).toMatchObject({ unit_cost_micro: '160000000', source: 'mwa' });
    expect(lines[1]!.todays_cost).toMatchObject({ unit_cost_micro: '90000000', source: 'menu' });
    expect(costRow(SX.ghee)).toMatchObject({ avg_micro: null, on_hand_stock_units: 2_000 });
  });

  it('[08d #8] statements: handler 4 (open day + one IN read of the cost rows + ⚠️ 08 v1.4.8 E5-4 the last deliveries + ⚠️ 15 v0.3 O-20 the last order number); fold 1 day_seq + 1 receipt row + 2 × lines', async () => {
    kit = await startSheetKit();
    const meter = meterMoves(kit.hub, 'receive-goods');
    const sizes = [1, 2, 3];
    const lines = [kg(SX.beef, 1), kg(SX.ghee, 1), { stock_item_id: SX.anday, unit_name: 'darjan', qty_num: 2 }];
    for (const n of sizes) {
      const r = await receive(kit.storeKeeper, { lines: lines.slice(0, n) });
      expect(r.status, JSON.stringify(r.error)).toBe(200);
      expect(meter.handler, `handler, ${n} lines`).toBe(4);
      expect(meter.fold, `fold, ${n} lines`).toBe(1 + 1 + 2 * n); // h1: 1 day_seq + ⚠️ 08 v1.4.8 1 receipt row + per line 1 move insert + 1 cost upsert
    }
  });

  it('[08d #8] statements: the writer\'s append = 1 seq read + 1 event row (D§6 "1 event") + the fold + 1 checkpoint UPDATE per projection (Dp-13: inventory\'s +1)', async () => {
    kit = await startSheetKit();
    const hub = kit.hub;
    const meter = meterMoves(hub, 'receive-goods');
    // every statement run inside the append of the command's inventory event, by its SQL
    const runs: string[] = [];
    let recording = false;
    const prepare = hub.deps.db.prepare.bind(hub.deps.db);
    hub.deps.db.prepare = ((sql: string) => {
      const st = prepare(sql);
      for (const m of ['get', 'all', 'run'] as const) {
        const orig = st[m].bind(st) as (...a: unknown[]) => unknown;
        (st as unknown as Record<string, unknown>)[m] = (...a: unknown[]) => {
          if (recording) runs.push(sql);
          return orig(...a);
        };
      }
      return st;
    }) as typeof hub.deps.db.prepare;
    const writer = hub.deps.writer;
    const run = writer.run.bind(writer);
    writer.run = ((fn: Parameters<typeof run>[0]) =>
      run((tx) =>
        fn(
          new Proxy(tx, {
            get: (t, k) =>
              k === 'append'
                ? (drafts: Parameters<typeof t.append>[0]) => {
                    const inv = drafts.some((d) => d.stream_type === 'inventory');
                    recording = inv;
                    try {
                      return t.append(drafts);
                    } finally {
                      recording = false;
                    }
                  }
                : Reflect.get(t, k),
          }),
        ),
      )) as typeof writer.run;
    const r = await receive(kit.storeKeeper, { lines: [kg(SX.beef, 1), kg(SX.ghee, 1)] });
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    const projections = db().prepare("SELECT COUNT(*) FROM projection_checkpoints WHERE branch_id = 'branch-1'").pluck().get() as number;
    const count = (re: RegExp) => runs.filter((q) => re.test(q)).length;
    expect(count(/^\s*INSERT INTO events\b/)).toBe(1);
    expect(count(/UPDATE projection_checkpoints/)).toBe(projections);
    expect(meter.fold).toBe(1 + 1 + 2 * 2); // ⚠️ 08 v1.4.8 E5-6: + the receipt row
    expect(runs).toHaveLength(1 + 1 + meter.fold! + projections + 1 + 1); // ⚠️ 14 v0.3: + the bill of the suppliers projection; ⚠️ 15 v0.3 O-20: + the order's number
    const seq = db().prepare("SELECT seq FROM events WHERE event_type = 'GoodsReceived'").pluck().get() as number;
    expect(db().prepare("SELECT last_seq FROM projection_checkpoints WHERE projection = 'inventory'").pluck().get()).toBe(seq);
  });

  it('[08d #8] price_total_minor stored canonically: "000160000" → "160000"', async () => {
    kit = await startSheetKit();
    const r = await receive(kit.storeKeeper, { lines: [kg(SX.beef, 1, { price_total_minor: '000160000' })] });
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    expect(r.events).toHaveLength(1);
    expect((r.events[0]!.payload['lines'] as unknown[])[0]).toMatchObject({ price_total_minor: '160000' });
    expect(costRow(SX.beef)).toMatchObject({ avg_micro: '160000000' });
  });

  it('[08d #8] result after a G-10 unit change: the new unit\'s run only (g history not mixed in); unpriced in the new unit → null', async () => {
    kit = await startSheetKit();
    expect((await receive(kit.storeKeeper, { lines: [kg(SX.beef, 10, { price_total_minor: '1500000' })] })).status).toBe(200);
    const inv = sheetInventory() as { items: Array<Record<string, unknown>>; prices: Array<Record<string, unknown>> };
    inv.items = inv.items.map((i) => (i['stock_item_id'] === SX.beef ? { ...i, stock_unit: 'piece' } : i));
    inv.prices = inv.prices.filter((p) => p['stock_item_id'] !== SX.beef);
    useInventory(inv);
    const unpriced = await receive(kit.storeKeeper, { lines: [{ stock_item_id: SX.beef, unit_name: 'piece', qty_num: 2 }] });
    expect(unpriced.status, JSON.stringify(unpriced.error)).toBe(200);
    expect(unpriced.result).toMatchObject({ lines: [{ stock_item_id: SX.beef, qty_stock_units: 2, todays_cost: null }] });
    const priced = await receive(kit.storeKeeper, { lines: [{ stock_item_id: SX.beef, unit_name: 'piece', qty_num: 4, price_total_minor: '400000' }] });
    expect(priced.status, JSON.stringify(priced.error)).toBe(200);
    // piece run: 2 unpriced then 4 for Rs 4 000 → divRound(400 000 × 10⁶, 4) (on_hand 2 + the avg null → landed)
    expect(priced.result).toMatchObject({ lines: [{ todays_cost: { unit_cost_micro: '100000000000', source: 'mwa' } }] });
    expect(costRow(SX.beef)).toMatchObject({ avg_micro: '100000000000', on_hand_stock_units: 6, stock_unit: 'piece' });
  });

  it('[08d #8] a priced packet receipt: the fold keeps an average, the result shows the menu cost (G-6)', async () => {
    kit = await startSheetKit();
    const r = await receive(kit.storeKeeper, { lines: [{ stock_item_id: SX.packet, unit_name: 'pkt', qty_num: 1, price_total_minor: '99900' }] });
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    expect(r.result).toMatchObject({ lines: [{ stock_item_id: SX.packet, todays_cost: { unit_cost_micro: '150000000', source: 'menu' } }] });
    expect(costRow(SX.packet)).toMatchObject({ avg_micro: '99900000' });
  });
});

const STORE_STAFF = 'S_STORE';

describe('[08d #9] ReceiveGoods errors', () => {
  it('[08d #9] not configured: no inventory key; buildCostInputs returns no items → 409 INVENTORY_NOT_CONFIGURED, no event', async () => {
    kit = await startSheetKit();
    noInventoryKey();
    expect((await receive(kit.storeKeeper, { lines: [kg(SX.beef, 1)] })).error?.code).toBe('INVENTORY_NOT_CONFIGURED');
    useInventory({ items: [{ stock_item_id: 'X' }], units: [], prices: [], yields: [], recipes: [] });
    const r = await receive(kit.storeKeeper, { lines: [kg(SX.beef, 1)] });
    expect([r.status, r.error]).toEqual([409, { code: 'INVENTORY_NOT_CONFIGURED', details: {} }]);
    expect(eventsOf('GoodsReceived')).toBe(0);
  });

  it('[08d #9] one malformed items[] element: that item\'s line → 404, the other items receive; dropped 1 (the day view\'s figure)', async () => {
    kit = await startSheetKit();
    const inv = sheetInventory() as { items: Array<Record<string, unknown>> };
    inv.items = inv.items.map((i) => (i['stock_item_id'] === SX.beef ? { ...i, name: 5 } : i));
    useInventory(inv);
    expect(requireInventory(branchConfig()).sets.dropped).toBe(1);
    const bad = await receive(kit.storeKeeper, { lines: [kg(SX.ghee, 1), kg(SX.beef, 1)] });
    expect([bad.status, bad.error]).toEqual([404, { code: 'STOCK_ITEM_NOT_FOUND', details: { stock_item_id: SX.beef } }]);
    const good = await receive(kit.storeKeeper, { lines: [kg(SX.ghee, 1), kg(SX.paye, 1, { piece_count: 5 })] });
    expect(good.status, JSON.stringify(good.error)).toBe(200);
  });

  it('[08d #9] one malformed prices[] element: every item receives; that item\'s menu cost from its other rows, else null; dropped 1', async () => {
    kit = await startSheetKit();
    const inv = sheetInventory() as { prices: Array<Record<string, unknown>> };
    // beef's only price row broken; ghee gets a second, newer row (Rs 1 000/kg) and its first row broken
    inv.prices = inv.prices.map((p) => (p['stock_item_id'] === SX.beef || p['stock_item_id'] === SX.ghee ? { ...p, price_minor: 'abc' } : p));
    inv.prices.push({ ...inv.prices.find((p) => p['stock_item_id'] === SX.ghee)!, price_id: 'SP9', price_minor: '100000' });
    useInventory(inv);
    expect(requireInventory(branchConfig()).inputs.dropped).toBe(2);
    const r = await receive(kit.storeKeeper, { lines: [kg(SX.beef, 1), kg(SX.ghee, 1)] });
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    expect(r.events).toHaveLength(1);
    expect(r.result).toMatchObject({ lines: [{ stock_item_id: SX.beef }, { stock_item_id: SX.ghee }] });
    const lines = (r.result as { lines: Array<{ todays_cost: unknown }> }).lines;
    expect(lines[0]!.todays_cost).toBeNull();
    expect(lines[1]!.todays_cost).toMatchObject({ unit_cost_micro: '100000000', source: 'menu' });
  });

  it('[08d #9] not found 404; not tracked 422 not_a_item (a prepared item; ⚠️ 08 v1.4.6 E3-2: an unticked ingredient is taken); not convertible / weigh required 422 with lines.N', async () => {
    kit = await startSheetKit();
    const err = async (lines: unknown[]) => {
      const r = await receive(kit!.storeKeeper, { lines });
      return [r.status, r.error];
    };
    expect(await err([kg('NOPE', 1)])).toEqual([404, { code: 'STOCK_ITEM_NOT_FOUND', details: { stock_item_id: 'NOPE' } }]);
    expect(await err([{ stock_item_id: SX.payeCooked, unit_name: 'piece', qty_num: 1 }])).toEqual([
      422,
      { code: 'INVENTORY_ITEM_NOT_TRACKED', details: { stock_item_id: SX.payeCooked, reason: 'not_a_item' } },
    ]);
    expect(await err([kg(SX.ghee, 1), { stock_item_id: SX.beef, unit_name: 'bori', qty_num: 1 }])).toEqual([
      422,
      { code: 'CONFIG_REFERENCE_INVALID', details: { field: 'lines.1.unit_name', reason: 'not_convertible' } },
    ]);
    // S4 / Dp-14: paye in piece, and in its own item unit "pcs" (= 200 g) → weigh_required
    for (const unit_name of ['piece', 'pcs']) {
      expect(await err([{ stock_item_id: SX.paye, unit_name, qty_num: 90, piece_count: 90 }])).toEqual([
        422,
        { code: 'CONFIG_REFERENCE_INVALID', details: { field: 'lines.0.unit_name', reason: 'weigh_required' } },
      ]);
    }
    expect(eventsOf('GoodsReceived')).toBe(0);
  });

  it('[08d #9] piece_count missing on paye / sent on beef → 400; duplicate item line → 400; qty_stock_units outside 1 … 10⁹ → 400', async () => {
    kit = await startSheetKit();
    const code = async (lines: unknown[]) => {
      const r = await receive(kit!.storeKeeper, { lines });
      return [r.status, r.error?.code];
    };
    const bad: [number, string] = [400, 'VALIDATION_FAILED'];
    expect(await code([kg(SX.paye, 18)])).toEqual(bad);
    expect(await code([kg(SX.beef, 1, { piece_count: 3 })])).toEqual(bad);
    expect(await code([kg(SX.beef, 1), kg(SX.beef, 2)])).toEqual(bad);
    expect(await code([{ stock_item_id: SX.beef, unit_name: 'g', qty_num: 1, qty_den: 3 }])).toEqual(bad); // 1/3 g → 0
    expect(await code([kg(SX.beef, 2_000_000)])).toEqual(bad); // 2·10⁹ g
    expect(eventsOf('GoodsReceived')).toBe(0);
  });

  it('[08d #9] large quantity: beef 18 500 kg after 20 kg → 422 INVENTORY_LARGE_QUANTITY { max_seen: 20000 }; accepted with confirm_large', async () => {
    kit = await startSheetKit();
    expect((await receive(kit.storeKeeper, { lines: [kg(SX.beef, 20)] })).status).toBe(200);
    const r = await receive(kit.storeKeeper, { lines: [kg(SX.ghee, 1), kg(SX.beef, 18_500)] });
    expect([r.status, r.error]).toEqual([
      422,
      { code: 'INVENTORY_LARGE_QUANTITY', details: { stock_item_id: SX.beef, qty_stock_units: 18_500_000, max_seen: 20_000 } },
    ]);
    // exactly 5 × max_seen passes without a confirm
    expect((await receive(kit.storeKeeper, { lines: [kg(SX.beef, 100)] })).status).toBe(200);
    const ok = await receive(kit.storeKeeper, { lines: [kg(SX.beef, 18_500, { confirm_large: true })] });
    expect(ok.status, JSON.stringify(ok.error)).toBe(200);
    expect((ok.events[0]!.payload['lines'] as unknown[])[0]).toMatchObject({ qty_stock_units: 18_500_000, confirm_large: true });
  });

  it('[08d #9] no open day → 409 BUSINESS_DAY_NOT_OPEN; without receive-stock → 403', async () => {
    kit = await startSheetKit();
    const cashier = await receive(kit.cashier, { lines: [kg(SX.beef, 1)] });
    expect([cashier.status, cashier.error?.code]).toEqual([403, 'PERMISSION_DENIED']);
    await closeSheetDay(kit);
    const r = await receive(kit.storeKeeper, { lines: [kg(SX.beef, 1)] });
    expect([r.status, r.error?.code]).toEqual([409, 'BUSINESS_DAY_NOT_OPEN']);
    expect(eventsOf('GoodsReceived')).toBe(0);
  });

  it('[08d #9] retransmit (same command_id) → the stored result, one event', async () => {
    kit = await startSheetKit();
    const manager = signIn(kit.hub, STAFF.manager);
    const payload = { lines: [kg(SX.beef, 3, { price_total_minor: '480000' })] };
    const first = await receive(manager, payload, 'rcv-same');
    const again = await receive(manager, payload, 'rcv-same');
    expect(first.status).toBe(200);
    expect(again.status).toBe(200);
    expect(again.result).toEqual(first.result);
    expect(eventsOf('GoodsReceived')).toBe(1);
    expect(costRow(SX.beef)).toMatchObject({ on_hand_stock_units: 3_000 });
  });
});
