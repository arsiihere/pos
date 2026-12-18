// 08 v1.4 Part D S1 (C3 (a): the engine never replays the `inventory` stream), §2, S10 (08d writes and reads no
// StockSet, no engine level), §10.2 test 21. D§11 step 11; 08d plan h6. A full day of 08d commands — receive,
// transfer, raw and cooked waste, counts, the day view — leaves the live EngineState byte-identical; the boot replay
// filter (ENGINE_REPLAY_EVENTS, replay.ts) reads none of the six inventory events, and a replay from zero equals the
// live state.
import { ENGINE_REPLAY_EVENTS, initialEngineState, type EngineState } from '@pos/engine';
import { afterEach, describe, expect, it } from 'vitest';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { replayEngine } from '../../src/engine-host/replay';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { post, type Reply, type Who } from '../billing/fixtures';
import { startSheetKit, SX, type SheetKit } from './fixtures/sheet';

let kit: SheetKit | undefined;

afterEach(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  await kit?.hub.close();
  kit = undefined;
});

/** §5.3: the six events of the `inventory` stream. */
const INVENTORY_EVENT_TYPES = ['GoodsReceived', 'StockTransferReceived', 'WasteRecorded', 'CountRecorded', 'InventoryEntryReversed', 'DailySheetClosed'];

const ok = (r: Reply): Reply => {
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return r;
};

const withoutDiagnostics = (s: EngineState): EngineState => ({ ...s, diagnostics: [] });

describe('[08d #21] engine untouched (Part D S1, C3)', () => {
  it('[08d #21] the replay filter excludes the inventory stream and its six events', () => {
    expect(Object.keys(ENGINE_REPLAY_EVENTS)).not.toContain('inventory');
    const replayed = Object.values(ENGINE_REPLAY_EVENTS).flat() as string[];
    for (const type of INVENTORY_EVENT_TYPES) expect(replayed, type).not.toContain(type);
  });

  it('[08d #21] a full day of 08d commands leaves EngineState byte-identical; a replay from zero sees no inventory event', async () => {
    kit = await startSheetKit();
    const k = kit;
    const before = JSON.stringify(k.hub.deps.state.get());
    const at = (who: Who, path: string, type: string, payload: Record<string, unknown>) => post(k.hub, who, path, type, payload);
    ok(
      await at(k.storeKeeper, 'receive-goods', 'ReceiveGoods', {
        lines: [
          { stock_item_id: SX.beef, unit_name: 'kg', qty_num: 10, price_total_minor: '1600000' },
          { stock_item_id: SX.paye, unit_name: 'kg', qty_num: 18, piece_count: 90, price_total_minor: '2160000' },
        ],
      }),
    );
    ok(await at(k.manager, 'receive-transfer', 'ReceiveTransfer', { from_label: 'CK', lines: [{ stock_item_id: SX.packet, unit_name: 'pkt', qty_num: 2 }] }));
    ok(await at(k.storeKeeper, 'record-waste', 'RecordWaste', { stage: 'raw', stock_item_id: SX.beef, unit_name: 'g', qty_num: 500, reason: 'spoiled' }));
    ok(await at(k.storeKeeper, 'record-waste', 'RecordWaste', { stage: 'cooked', stock_item_id: SX.payeCooked, unit_name: 'piece', qty_num: 2, reason: 'burnt' }));
    ok(
      await at(k.storeKeeper, 'record-count', 'RecordCount', {
        business_day_id: k.business_day_id,
        entries: [
          { stock_item_id: SX.beef, qty: { unit_name: 'g', qty_num: 9_000 } },
          { stock_item_id: SX.payeCooked, qty: { unit_name: 'piece', qty_num: 14 } },
        ],
      }),
    );
    const view = await k.hub.app.inject({ method: 'GET', url: '/queries/inventory-day', headers: { authorization: `Bearer ${k.storeKeeper.token}`, 'x-session-token': k.storeKeeper.sessionToken } });
    expect(view.statusCode).toBe(200);
    expect((view.json() as { data: { business_day_id: string } }).data.business_day_id).toBe(k.business_day_id);

    // the commands did append the inventory stream ...
    const written = k.hub.deps.db.prepare(`SELECT event_type, COUNT(*) AS n FROM events WHERE stream_type = 'inventory' GROUP BY event_type ORDER BY event_type`).all();
    expect(written).toEqual([
      { event_type: 'CountRecorded', n: 2 },
      { event_type: 'GoodsReceived', n: 1 },
      { event_type: 'StockTransferReceived', n: 1 },
      { event_type: 'WasteRecorded', n: 2 },
    ]);
    // ... and the live engine state is byte-identical
    expect(JSON.stringify(k.hub.deps.state.get())).toBe(before);
    // the boot replay reads none of them, and rebuilds the live state
    const seen: string[] = [];
    const replay = replayEngine(k.hub.deps.db, 'branch-1', 0, initialEngineState(), () => undefined, (e) => seen.push(e.stream_type));
    expect(seen.length).toBeGreaterThan(0);
    expect(seen).not.toContain('inventory');
    expect(withoutDiagnostics(replay.state)).toEqual(withoutDiagnostics(k.hub.deps.state.get()));
  });
});
