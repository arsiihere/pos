// 08 v1.4 Part D §6.3 `RecordWaste`, S2, S3, S6, S11, S14, S19, Dp-4, Dp-10, Dp-11, §3.3 (D§11 step 8; 08d plan h3):
// test #11 and the Dp-4 half of test #10 (a cooked waste on a named business day) through the real hub pipeline on the
// sheet kit (P0.6). Raw waste freezes today's cost with its source; cooked waste freezes none. Statements: handler 2
// (open day + the item's cost row; + 1 with `business_day_id`: the Dp-11 day row and the later-sheet read replace the
// open-day read); fold 3 (h1: 1 day_seq + 1 move insert + 1 cost upsert; metered apart); the event row is the writer's.
import type { BranchConfig } from '@pos/events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { post, type Reply, type Who } from '../billing/fixtures';
import { statementCounter } from '../helpers/statement-counter';
import type { TestHub } from '../helpers/test-hub';
import { meterCommand } from './fixtures/meters';
import {
  appendFixtureEvent,
  appendSheet,
  closeSheetDay,
  nextSheetDay,
  SHEET_A_ITEMS,
  SHEET_COOKED_ITEMS,
  startSheetKit,
  SX,
  type SheetKit,
} from './fixtures/sheet';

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
function waste(who: Who, payload: Record<string, unknown>, commandId?: string): Promise<Reply> {
  cmdSeq += 1;
  return post(kit!.hub, who, 'record-waste', 'RecordWaste', payload, commandId ?? `waste-${cmdSeq}`);
}
function receive(who: Who, lines: unknown[]): Promise<Reply> {
  cmdSeq += 1;
  return post(kit!.hub, who, 'receive-goods', 'ReceiveGoods', { lines }, `waste-rcv-${cmdSeq}`);
}

const raw = (stock_item_id: string, unit_name: string, qty_num: number, o: Record<string, unknown> = {}) => ({
  stage: 'raw',
  stock_item_id,
  unit_name,
  qty_num,
  reason: 'spoiled',
  ...o,
});
const cooked = (stock_item_id: string, qty_num: number, o: Record<string, unknown> = {}) => ({
  stage: 'cooked',
  stock_item_id,
  unit_name: 'piece',
  qty_num,
  reason: 'burnt',
  ...o,
});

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
  db().prepare('SELECT avg_micro, on_hand_stock_units, max_seen FROM inventory_item_cost WHERE stock_item_id = ?').get(id) as
    | { avg_micro: string | null; on_hand_stock_units: number; max_seen: number | null }
    | undefined;
const wastes = () => db().prepare("SELECT COUNT(*) FROM events WHERE event_type = 'WasteRecorded'").pluck().get() as number;

/** A cooked count of PAYE-COOKED on the kit's open day (h4's RecordCount is not built here: the P0.6 appender). */
function cookedCount(qty: number): void {
  appendFixtureEvent(kit!.hub, {
    event_type: 'CountRecorded',
    stream_id: `sheet:${kit!.business_day_id}`,
    payload: {
      business_day_id: kit!.business_day_id,
      business_date: kit!.business_date,
      stock_item_id: SX.payeCooked,
      stock_unit: 'piece',
      kind: 'closing',
      entered: { unit_name: 'piece', qty_num: qty, qty_den: 1, conv_num: 1, conv_den: 1 },
      qty_stock_units: qty,
      is_estimated: false,
      required_set: { a_item_ids: [...SHEET_A_ITEMS], cooked_item_ids: [...SHEET_COOKED_ITEMS] },
    },
  });
}

describe('[08d #11] RecordWaste', () => {
  it('[08d #11] raw ghee 500 g after a priced receipt: on_hand − 500, today\'s cost (mwa) frozen with its source; result unit_cost', async () => {
    kit = await startSheetKit();
    expect((await receive(kit.storeKeeper, [{ stock_item_id: SX.ghee, unit_name: 'kg', qty_num: 2, price_total_minor: '200000' }])).status).toBe(200);
    const r = await waste(kit.storeKeeper, raw(SX.ghee, 'g', 500));
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    const waste_id = (r.result as { waste_id: string }).waste_id;
    expect(r.events).toHaveLength(1);
    expect(r.events[0]).toMatchObject({ event_type: 'WasteRecorded', stream_type: 'inventory', stream_id: `waste:${waste_id}` });
    expect(r.events[0]!.payload).toEqual({
      waste_id,
      business_day_id: kit.business_day_id,
      business_date: kit.business_date,
      stage: 'raw',
      stock_item_id: SX.ghee,
      stock_unit: 'g',
      unit_name: 'g',
      qty_num: 500,
      qty_den: 1,
      conv_num: 1,
      conv_den: 1,
      qty_stock_units: 500,
      reason: 'spoiled',
      unit_cost_micro: '100000000',
      unit_cost_source: 'mwa',
    });
    expect(costRow(SX.ghee)).toEqual({ avg_micro: '100000000', on_hand_stock_units: 1_500, max_seen: 2_000 });
    expect(r.result).toEqual({ waste_id, qty_stock_units: 500, unit_cost: { unit_cost_micro: '100000000', source: 'mwa', display_per: { unit: 'kg', minor: '100000' } } });
  });

  it('[08d #11] raw waste with no MWA → the menu cost frozen, source menu; a note is kept; reason other needs a note (400)', async () => {
    kit = await startSheetKit();
    const r = await waste(kit.storeKeeper, raw(SX.beef, 'kg', 1, { reason: 'other', note: 'rat' }));
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    expect(r.events).toHaveLength(1);
    expect(r.events[0]!.payload).toMatchObject({ qty_stock_units: 1_000, reason: 'other', note: 'rat', unit_cost_micro: '160000000', unit_cost_source: 'menu' });
    const noNote = await waste(kit.storeKeeper, raw(SX.beef, 'kg', 1, { reason: 'other' }));
    expect([noNote.status, noNote.error?.code]).toEqual([400, 'VALIDATION_FAILED']);
    const long = await waste(kit.storeKeeper, raw(SX.beef, 'kg', 1, { note: 'x'.repeat(201) }));
    expect([long.status, long.error?.code]).toEqual([400, 'VALIDATION_FAILED']);
    expect(wastes()).toBe(1);
  });

  it('[08d #11] cooked PAYE-COOKED 6 pieces: stored in pieces, no cost frozen (null / null), result unit_cost null', async () => {
    kit = await startSheetKit();
    const r = await waste(kit.storeKeeper, cooked(SX.payeCooked, 6));
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    expect(r.events).toHaveLength(1);
    expect(r.events[0]!.payload).toMatchObject({
      business_day_id: kit.business_day_id,
      stage: 'cooked',
      stock_item_id: SX.payeCooked,
      stock_unit: 'piece',
      qty_stock_units: 6,
      unit_cost_micro: null,
      unit_cost_source: null,
    });
    expect(r.result).toMatchObject({ qty_stock_units: 6, unit_cost: null });
    expect(db().prepare('SELECT move, qty_stock_units FROM inventory_moves').get()).toEqual({ move: 'waste_cooked', qty_stock_units: 6 });
  });

  it('[08d #11] cooked guard against the cooked item\'s largest count; cooked on an A-item → not_cooked_item; raw on PAYE-COOKED → not_a_item', async () => {
    kit = await startSheetKit();
    // no count yet: no guard
    expect((await waste(kit.storeKeeper, cooked(SX.payeCooked, 40))).status).toBe(200);
    cookedCount(2);
    const big = await waste(kit.storeKeeper, cooked(SX.payeCooked, 11));
    expect([big.status, big.error]).toEqual([
      422,
      { code: 'INVENTORY_LARGE_QUANTITY', details: { stock_item_id: SX.payeCooked, qty_stock_units: 11, max_seen: 2 } },
    ]);
    expect((await waste(kit.storeKeeper, cooked(SX.payeCooked, 10))).status).toBe(200);
    expect((await waste(kit.storeKeeper, cooked(SX.payeCooked, 11, { confirm_large: true }))).status).toBe(200);
    const onA = await waste(kit.storeKeeper, cooked(SX.paye, 1, { unit_name: 'g' }));
    expect([onA.status, onA.error]).toEqual([422, { code: 'INVENTORY_ITEM_NOT_TRACKED', details: { stock_item_id: SX.paye, reason: 'not_cooked_item' } }]);
    const unticked = await waste(kit.storeKeeper, cooked(SX.biryani, 1));
    expect(unticked.error).toEqual({ code: 'INVENTORY_ITEM_NOT_TRACKED', details: { stock_item_id: SX.biryani, reason: 'not_cooked_item' } });
    const rawCooked = await waste(kit.storeKeeper, raw(SX.payeCooked, 'piece', 1));
    expect([rawCooked.status, rawCooked.error]).toEqual([422, { code: 'INVENTORY_ITEM_NOT_TRACKED', details: { stock_item_id: SX.payeCooked, reason: 'not_a_item' } }]);
  });

  it('[08d #11] raw guard against the receipts; not found 404; not convertible 422 unit_name; qty_stock_units 0 → 400; not configured 409', async () => {
    kit = await startSheetKit();
    expect((await receive(kit.storeKeeper, [{ stock_item_id: SX.beef, unit_name: 'kg', qty_num: 20 }])).status).toBe(200);
    const big = await waste(kit.storeKeeper, raw(SX.beef, 'kg', 101));
    expect(big.error).toEqual({ code: 'INVENTORY_LARGE_QUANTITY', details: { stock_item_id: SX.beef, qty_stock_units: 101_000, max_seen: 20_000 } });
    expect((await waste(kit.storeKeeper, raw('NOPE', 'g', 1))).error).toEqual({ code: 'STOCK_ITEM_NOT_FOUND', details: { stock_item_id: 'NOPE' } });
    expect((await waste(kit.storeKeeper, raw(SX.ghee, 'piece', 1))).error).toEqual({
      code: 'CONFIG_REFERENCE_INVALID',
      details: { field: 'unit_name', reason: 'not_convertible' },
    });
    const zero = await waste(kit.storeKeeper, raw(SX.ghee, 'g', 1, { qty_den: 3 }));
    expect([zero.status, zero.error?.code]).toEqual([400, 'VALIDATION_FAILED']);
    noInventoryKey();
    expect((await waste(kit.storeKeeper, raw(SX.ghee, 'g', 1))).error?.code).toBe('INVENTORY_NOT_CONFIGURED');
    expect(wastes()).toBe(0);
  });

  it('[08d #11] no open day → 409 BUSINESS_DAY_NOT_OPEN (raw, and cooked without a day); without record-waste → 403', async () => {
    kit = await startSheetKit();
    expect((await waste(kit.cashier, raw(SX.ghee, 'g', 1))).error?.code).toBe('PERMISSION_DENIED');
    await closeSheetDay(kit);
    expect((await waste(kit.storeKeeper, raw(SX.ghee, 'g', 1))).error?.code).toBe('BUSINESS_DAY_NOT_OPEN');
    expect((await waste(kit.storeKeeper, cooked(SX.payeCooked, 1))).error?.code).toBe('BUSINESS_DAY_NOT_OPEN');
    expect(wastes()).toBe(0);
  });

  it('[08d #11] statements: handler 2 (open day + cost row), fold 3 — raw and cooked alike; retransmit → one event', async () => {
    kit = await startSheetKit();
    const meter = meterMoves(kit.hub, 'record-waste');
    for (const payload of [raw(SX.ghee, 'g', 5), cooked(SX.payeCooked, 1)]) {
      const r = await waste(kit.storeKeeper, payload);
      expect(r.status, JSON.stringify(r.error)).toBe(200);
      expect(meter.handler, String(payload.stage)).toBe(2);
      expect(meter.fold, String(payload.stage)).toBe(3);
    }
    const first = await waste(kit.storeKeeper, raw(SX.beef, 'g', 7), 'waste-same');
    const again = await waste(kit.storeKeeper, raw(SX.beef, 'g', 7), 'waste-same');
    expect(again.result).toEqual(first.result);
    expect(wastes()).toBe(3);
  });
});

describe('[08d #10] RecordWaste cooked with business_day_id (Dp-4: the count\'s day rule)', () => {
  it('[08d #10] yesterday (closed, no sheet) by a close-daily-sheet holder → lands on yesterday; handler + 1 statement', async () => {
    kit = await startSheetKit();
    const { closed, opened } = await nextSheetDay(kit);
    const meter = meterMoves(kit.hub, 'record-waste');
    const r = await waste(kit.manager, cooked(SX.payeCooked, 3, { business_day_id: closed.business_day_id }));
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    expect(meter.handler).toBe(3);
    expect(meter.fold).toBe(3);
    expect(r.events[0]!.payload).toMatchObject({ business_day_id: closed.business_day_id, business_date: closed.business_date, stage: 'cooked', qty_stock_units: 3 });
    expect(db().prepare('SELECT business_day_id FROM inventory_moves').pluck().all()).toEqual([closed.business_day_id]);
    expect(opened.business_day_id).not.toBe(closed.business_day_id);
  });

  it('[08d #10] the open day named → accepted for a store keeper; yesterday without close-daily-sheet → 403', async () => {
    kit = await startSheetKit();
    const { closed, opened } = await nextSheetDay(kit);
    const today = await waste(kit.storeKeeper, cooked(SX.payeCooked, 1, { business_day_id: opened.business_day_id }));
    expect(today.status, JSON.stringify(today.error)).toBe(200);
    expect(today.events).toHaveLength(1);
    expect(today.events[0]!.payload).toMatchObject({ business_day_id: opened.business_day_id, business_date: opened.business_date });
    const r = await waste(kit.storeKeeper, cooked(SX.payeCooked, 1, { business_day_id: closed.business_day_id }));
    expect([r.status, r.error?.code, r.error?.details['permission']]).toEqual([403, 'PERMISSION_DENIED', 'close-daily-sheet']);
    expect(wastes()).toBe(1);
  });

  it('[08d #10] a sheeted day → 409 has_sheet; an earlier day under a later sheet → 409 later_sheet; unknown day → 404; with stage raw → 400', async () => {
    kit = await startSheetKit();
    const d1 = await nextSheetDay(kit);
    const d2 = await nextSheetDay(kit);
    appendSheet(kit.hub, d2.closed);
    const has = await waste(kit.manager, cooked(SX.payeCooked, 1, { business_day_id: d2.closed.business_day_id }));
    expect([has.status, has.error]).toEqual([409, { code: 'INVENTORY_DAY_NOT_ALLOWED', details: { business_day_id: d2.closed.business_day_id, reason: 'has_sheet' } }]);
    const later = await waste(kit.manager, cooked(SX.payeCooked, 1, { business_day_id: d1.closed.business_day_id }));
    expect([later.status, later.error]).toEqual([
      409,
      { code: 'INVENTORY_DAY_NOT_ALLOWED', details: { business_day_id: d1.closed.business_day_id, reason: 'later_sheet' } },
    ]);
    const unknown = await waste(kit.manager, cooked(SX.payeCooked, 1, { business_day_id: 'NO-SUCH-DAY' }));
    expect([unknown.status, unknown.error]).toEqual([404, { code: 'BUSINESS_DAY_NOT_FOUND', details: { business_day_id: 'NO-SUCH-DAY' } }]);
    const rawDay = await waste(kit.manager, raw(SX.ghee, 'g', 1, { business_day_id: d1.closed.business_day_id }));
    expect([rawDay.status, rawDay.error?.code]).toEqual([400, 'VALIDATION_FAILED']);
    expect(wastes()).toBe(0);
  });

  it('[08d #10] a day neither open nor closed (a later day opened over it) → 409 not_closed', async () => {
    kit = await startSheetKit();
    const earlier = kit.business_day_id;
    // an odd store: a second BusinessDayOpened appended without a close of the first (the engine holds the new day)
    kit.hub.deps.writer.run((tx) =>
      tx.append([
        {
          stream_type: 'hub',
          stream_id: 'branch-1',
          event_type: 'BusinessDayOpened',
          schema_version: 2,
          payload: { business_date: '2099-01-01', stock_units: {}, draws: {} },
          occurred_at: kit!.hub.clock.branchNow(),
          actor_id: 'S_MGR',
          device_id: 'hub',
        },
      ]),
    );
    const r = await waste(kit.manager, cooked(SX.payeCooked, 1, { business_day_id: earlier }));
    expect([r.status, r.error]).toEqual([409, { code: 'INVENTORY_DAY_NOT_ALLOWED', details: { business_day_id: earlier, reason: 'not_closed' } }]);
    expect(wastes()).toBe(0);
  });
});
