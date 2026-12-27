// 08 v1.4.5 Part D §8.4 S1b-5 (T0-14), test #46: `expected_open_day_id` on ReceiveGoods, ReceiveTransfer, RecordWaste.
import { afterEach, describe, expect, it } from 'vitest';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { post, type Reply } from '../billing/fixtures';
import { meterCommand } from './fixtures/meters';
import { closeSheetDay, nextSheetDay, startSheetKit, SX, type SheetKit } from './fixtures/sheet';

let kit: SheetKit | undefined;

afterEach(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  await kit?.hub.close();
  kit = undefined;
});

const MOVES = [
  { path: 'receive-goods', type: 'ReceiveGoods', event: 'GoodsReceived', payload: { lines: [{ stock_item_id: SX.beef, unit_name: 'kg', qty_num: 2 }] } },
  { path: 'receive-transfer', type: 'ReceiveTransfer', event: 'StockTransferReceived', payload: { from_label: 'Store', lines: [{ stock_item_id: SX.packet, unit_name: 'g', qty_num: 500 }] } },
  { path: 'record-waste', type: 'RecordWaste', event: 'WasteRecorded', payload: { stage: 'raw', stock_item_id: SX.beef, unit_name: 'g', qty_num: 100, reason: 'spoiled' } },
] as const;

const entries = (): number => kit!.hub.deps.db.prepare("SELECT COUNT(*) FROM events WHERE stream_type = 'inventory'").pluck().get() as number;
const send = (m: (typeof MOVES)[number], id: string, more: object = {}): Promise<Reply> => post(kit!.hub, kit!.storeKeeper, m.path, m.type, { ...m.payload, ...more }, id);

describe('[08 #46; S1b-5] expected_open_day_id', () => {
  it.each(MOVES)('$type: the open day and none given are accepted, with the same statements; another day → 409 other_day_open naming the open one; no day open → BUSINESS_DAY_NOT_OPEN; a stored one keeps its answer', async (m) => {
    kit = await startSheetKit();
    const monday = kit.business_day_id;
    const meter = meterCommand(kit.hub, m.path);
    expect((await send(m, 'e-absent')).status).toBe(200);
    const plain = meter.handler;
    const first = await send(m, 'e-same', { expected_open_day_id: monday });
    expect(first.status, JSON.stringify(first.error)).toBe(200);
    expect(meter.handler).toBe(plain);
    // not stored in the event
    expect(first.events[0]!.event_type).toBe(m.event);
    expect(first.events[0]!.payload).not.toHaveProperty('expected_open_day_id');

    await nextSheetDay(kit);
    const late = await send(m, 'e-late', { expected_open_day_id: monday });
    expect([late.status, late.error]).toEqual([409, { code: 'INVENTORY_DAY_NOT_ALLOWED', details: { business_day_id: kit.business_day_id, reason: 'other_day_open' } }]);
    expect(entries()).toBe(2);
    // the same command again after the day changed: its stored result, nothing new
    const again = await send(m, 'e-same', { expected_open_day_id: monday });
    expect([again.status, again.result]).toEqual([200, first.result]);
    expect(entries()).toBe(2);

    await closeSheetDay(kit);
    const closed = await send(m, 'e-closed', { expected_open_day_id: kit.business_day_id });
    expect([closed.status, closed.error?.code]).toEqual([409, 'BUSINESS_DAY_NOT_OPEN']);
    expect(entries()).toBe(2);
  });

  it('400 with a waste\'s own business_day_id, and inside a replacement', async () => {
    kit = await startSheetKit();
    const day = kit.business_day_id;
    const both = await post(kit.hub, kit.manager, 'record-waste', 'RecordWaste', { stage: 'cooked', stock_item_id: SX.payeCooked, unit_name: 'piece', qty_num: 1, reason: 'burnt', business_day_id: day, expected_open_day_id: day }, 'e-both');
    expect([both.status, both.error?.code]).toEqual([400, 'VALIDATION_FAILED']);
    for (const m of MOVES) {
      expect((await send(m, `e-r-${m.path}`)).status).toBe(200);
      const event_id = kit.hub.deps.db.prepare("SELECT event_id FROM events WHERE stream_type = 'inventory' ORDER BY seq DESC LIMIT 1").pluck().get();
      const r = await post(kit.hub, kit.storeKeeper, 'reverse-inventory-entry', 'ReverseInventoryEntry', { event_id, note: 'x', replacement: { ...m.payload, expected_open_day_id: day } }, `e-u-${m.path}`);
      expect([r.status, r.error?.code], m.type).toEqual([400, 'VALIDATION_FAILED']);
    }
    expect(entries()).toBe(3);
  });
});
