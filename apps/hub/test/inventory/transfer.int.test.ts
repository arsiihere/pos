// 08 v1.4 Part D §6.2 `ReceiveTransfer`, S2, S3, S6, S8, S19, §3.3 (D§11 step 8; 08d plan h3): test #10 (the transfer
// half; the Dp-4 cooked-waste half is in waste.int.test.ts) through the real hub pipeline on the sheet kit (P0.6). The
// packet's menu cost is frozen with source 'menu' (G-6: a packet's cost is always its menu cost); no MWA. Statements as
// §6.1: handler 2; fold 1 day_seq + 2 × lines (h1's apply; metered apart); the event row is the writer's.
import type { BranchConfig } from '@pos/events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { post, type Reply, type Who } from '../billing/fixtures';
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
function transfer(who: Who, payload: Record<string, unknown>, commandId?: string): Promise<Reply> {
  cmdSeq += 1;
  return post(kit!.hub, who, 'receive-transfer', 'ReceiveTransfer', payload, commandId ?? `xfer-${cmdSeq}`);
}

const pkt = (qty_num: number, o: Record<string, unknown> = {}) => ({ stock_item_id: SX.packet, unit_name: 'pkt', qty_num, ...o });
const CK = 'Central kitchen';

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
const transfers = () => db().prepare("SELECT COUNT(*) FROM events WHERE event_type = 'StockTransferReceived'").pluck().get() as number;

describe('[08d #10] ReceiveTransfer', () => {
  it('[08d #10] TP-1 2 pkt (2 000 g): the packet\'s menu cost frozen with source menu (Rs 1.50/g), no MWA; result today\'s cost = menu', async () => {
    kit = await startSheetKit();
    const r = await transfer(kit.storeKeeper, { from_label: CK, lines: [pkt(2)] });
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    const transfer_id = (r.result as { transfer_id: string }).transfer_id;
    expect(r.events).toHaveLength(1);
    expect(r.events[0]).toMatchObject({ event_type: 'StockTransferReceived', stream_type: 'inventory', stream_id: `xfer:${transfer_id}` });
    expect(r.events[0]!.payload).toEqual({
      transfer_id,
      business_day_id: kit.business_day_id,
      business_date: kit.business_date,
      from_label: CK,
      lines: [
        {
          line_no: 1,
          stock_item_id: SX.packet,
          stock_unit: 'g',
          unit_name: 'pkt',
          qty_num: 2,
          qty_den: 1,
          conv_num: 1000,
          conv_den: 1,
          qty_stock_units: 2_000,
          unit_cost_micro: '150000000',
          unit_cost_source: 'menu',
        },
      ],
    });
    const move = db().prepare('SELECT move, qty_stock_units, unit_cost_micro, unit_cost_source, price_total_minor FROM inventory_moves').get();
    expect(move).toEqual({ move: 'transfer_in', qty_stock_units: 2_000, unit_cost_micro: '150000000', unit_cost_source: 'menu', price_total_minor: null });
    expect(costRow(SX.packet)).toEqual({ avg_micro: null, on_hand_stock_units: 2_000, max_seen: 2_000 });
    expect(r.result).toEqual({
      transfer_id,
      lines: [{ stock_item_id: SX.packet, qty_stock_units: 2_000, todays_cost: { unit_cost_micro: '150000000', source: 'menu', display_per: { unit: 'kg', minor: '150000' } } }],
    });
  });

  it('[08d #10] a packet with no price → stored, cost null / null, result today\'s cost null', async () => {
    kit = await startSheetKit();
    const inv = sheetInventory() as { prices: Array<Record<string, unknown>> };
    inv.prices = inv.prices.filter((p) => p['stock_item_id'] !== SX.packet);
    useInventory(inv);
    const r = await transfer(kit.storeKeeper, { from_label: CK, lines: [{ stock_item_id: SX.packet, unit_name: 'g', qty_num: 500 }] });
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    expect(r.events).toHaveLength(1);
    expect(r.result).toMatchObject({ lines: [{ stock_item_id: SX.packet, qty_stock_units: 500 }] });
    expect((r.events[0]!.payload['lines'] as unknown[])[0]).toMatchObject({ qty_stock_units: 500, unit_cost_micro: null, unit_cost_source: null });
    expect((r.result as { lines: Array<{ todays_cost: unknown }> }).lines[0]!.todays_cost).toBeNull();
  });

  it('[08d #10] ingredient → 422 not_packet; unticked packet → not_a_item; not found 404; not convertible 422; not configured 409; duplicate line 400', async () => {
    kit = await startSheetKit();
    const err = async (lines: unknown[]) => {
      const r = await transfer(kit!.storeKeeper, { from_label: CK, lines });
      return [r.status, r.error];
    };
    expect(await err([{ stock_item_id: SX.beef, unit_name: 'kg', qty_num: 1 }])).toEqual([
      422,
      { code: 'INVENTORY_ITEM_NOT_TRACKED', details: { stock_item_id: SX.beef, reason: 'not_packet' } },
    ]);
    expect(await err([{ stock_item_id: 'NOPE', unit_name: 'g', qty_num: 1 }])).toEqual([404, { code: 'STOCK_ITEM_NOT_FOUND', details: { stock_item_id: 'NOPE' } }]);
    expect(await err([{ stock_item_id: SX.packet, unit_name: 'piece', qty_num: 1 }])).toEqual([
      422,
      { code: 'CONFIG_REFERENCE_INVALID', details: { field: 'lines.0.unit_name', reason: 'not_convertible' } },
    ]);
    expect((await err([pkt(1), pkt(2)]))[0]).toBe(400);
    const unticked = sheetInventory() as { items: Array<Record<string, unknown>> };
    unticked.items = unticked.items.map((i) => (i['stock_item_id'] === SX.packet ? { ...i, is_a_item: false } : i));
    useInventory(unticked);
    expect(await err([pkt(1)])).toEqual([422, { code: 'INVENTORY_ITEM_NOT_TRACKED', details: { stock_item_id: SX.packet, reason: 'not_a_item' } }]);
    noInventoryKey();
    expect(await err([pkt(1)])).toEqual([409, { code: 'INVENTORY_NOT_CONFIGURED', details: {} }]);
    expect(transfers()).toBe(0);
  });

  it('[08d #10] large quantity → 422 (accepted with confirm_large); no open day → 409; without receive-stock → 403', async () => {
    kit = await startSheetKit();
    expect((await transfer(kit.storeKeeper, { from_label: CK, lines: [pkt(2)] })).status).toBe(200);
    const big = await transfer(kit.storeKeeper, { from_label: CK, lines: [pkt(11)] });
    expect([big.status, big.error]).toEqual([
      422,
      { code: 'INVENTORY_LARGE_QUANTITY', details: { stock_item_id: SX.packet, qty_stock_units: 11_000, max_seen: 2_000 } },
    ]);
    expect((await transfer(kit.storeKeeper, { from_label: CK, lines: [pkt(11, { confirm_large: true })] })).status).toBe(200);
    expect((await transfer(kit.cashier, { from_label: CK, lines: [pkt(1)] })).error?.code).toBe('PERMISSION_DENIED');
    await closeSheetDay(kit);
    const closed = await transfer(kit.storeKeeper, { from_label: CK, lines: [pkt(1)] });
    expect([closed.status, closed.error?.code]).toEqual([409, 'BUSINESS_DAY_NOT_OPEN']);
    expect(transfers()).toBe(2);
  });

  it('[08d #10] retransmit → the stored result, one event; statements: handler 2, fold 1 day_seq + 2 × lines', async () => {
    kit = await startSheetKit();
    const meter = meterMoves(kit.hub, 'receive-transfer');
    const payload = { from_label: CK, lines: [pkt(1)] };
    const first = await transfer(kit.storeKeeper, payload, 'xfer-same');
    expect(first.status, JSON.stringify(first.error)).toBe(200);
    expect(meter.handler).toBe(2);
    expect(meter.fold).toBe(1 + 2 * 1);
    const again = await transfer(kit.storeKeeper, payload, 'xfer-same');
    expect(again.result).toEqual(first.result);
    expect(transfers()).toBe(1);
  });

  it('[08d #10] the S4 weigh rule on a packet with must_weigh_on_receipt (AD-b, script as §6.1): pkt → weigh_required; qty_stock_units outside 1 … 10⁹ → 400', async () => {
    kit = await startSheetKit();
    expect((await transfer(kit.storeKeeper, { from_label: CK, lines: [{ stock_item_id: SX.packet, unit_name: 'g', qty_num: 1, qty_den: 3 }] })).error?.code).toBe('VALIDATION_FAILED');
    const big = await transfer(kit.storeKeeper, { from_label: CK, lines: [pkt(2_000_000)] }); // 2·10⁹ g
    expect([big.status, big.error?.code]).toEqual([400, 'VALIDATION_FAILED']);
    const inv = sheetInventory() as { items: Array<Record<string, unknown>> };
    inv.items = inv.items.map((i) => (i['stock_item_id'] === SX.packet ? { ...i, must_weigh_on_receipt: true } : i));
    useInventory(inv);
    expect(await transfer(kit.storeKeeper, { from_label: CK, lines: [pkt(1)] }).then((r) => [r.status, r.error])).toEqual([
      422,
      { code: 'CONFIG_REFERENCE_INVALID', details: { field: 'lines.0.unit_name', reason: 'weigh_required' } },
    ]);
    expect((await transfer(kit.storeKeeper, { from_label: CK, lines: [{ stock_item_id: SX.packet, unit_name: 'kg', qty_num: 1 }] })).status).toBe(200);
    expect(transfers()).toBe(1);
  });
});
