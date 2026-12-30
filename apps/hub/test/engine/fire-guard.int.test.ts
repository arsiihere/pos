// ⚠️ 03a v1.2.16 EQ1-6 (D1-1 guard), EQ1-7 (D1-19): the fires tick's guard over its own drafts (fire-guard.ts), on a
// real hub with real 02b / 02a rows: a line of a cleaned table never fires (ItemServed estimated instead);
// ⚠️ 03a v1.2.28 UP-1: the unfired parts of a line with a served part do; a counter-only station's fired line is started at once (⚠️ 03a v1.2.24 LN-10: no longer done — the
// Pass's Ready tap). One statement.
import type { EngineState } from '@pos/engine';
import type { EventDraft } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { guardFires } from '../../src/engine-host/fire-guard';
import { statementCounter } from '../helpers/statement-counter';
import { createTestHub, type TestHub } from '../helpers/test-hub';
import { FX, append, appendOrder, fireLines, openDay, openSeating, pairKds, serveLines } from '../kds/fixtures';

let hub: TestHub;
afterEach(async () => {
  await hub?.close();
});

const engine = (): EngineState => hub.deps.state.get() as EngineState;
const now = (): number => hub.clock.branchNow();
const fire = (ids: string[], station_id = engine().lines[ids[0]!]!.station_id): EventDraft => ({
  stream_type: 'station',
  stream_id: station_id,
  event_type: 'FireDispatched',
  schema_version: 1,
  payload: { station_id, order_item_ids: ids, load_id: null, due_at: now(), reason: 'scheduled' },
  occurred_at: now(),
  actor_id: null,
  device_id: 'hub',
});
const kinds = (drafts: EventDraft[]) => drafts.map((d) => [d.event_type, d.payload] as const);

async function start(): Promise<string> {
  hub = await createTestHub({ provisioned: true });
  openDay(hub);
  openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
  return appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT1', lines: ['N1', 'N2', 'N3', 'K1'].map((order_item_id) => ({ order_item_id, item_id: FX.naan })) }).order_id;
}

describe('[03a v1.2.16 EQ1-6, EQ1-7] fires guard', () => {
  // ⚠️ 03a v1.2.28 UP-1 (lead's ruling 30 Dec 2026): was "parts 2 and 3 do not fire", which left them uncooked
  it('EQ1-6, UP-1: part 1 of a split line served → parts 2 and 3 fire with the other line, nothing is served; 1 statement', async () => {
    const order_id = await start();
    pairKds(hub, { stationId: engine().lines.N1!.station_id });
    hub.deps.db.prepare("UPDATE order_lines SET part_of = 'N1' WHERE order_item_id IN ('N1', 'N2', 'N3')").run();
    fireLines(hub, engine().lines.N1!.station_id, ['N1']);
    serveLines(hub, order_id, ['N1']);
    const counter = statementCounter(hub.deps.db);
    const out = guardFires(hub.deps.db, engine(), [fire(['N2', 'N3', 'K1'])], now());
    expect(counter.count).toBe(1);
    expect(kinds(out)).toEqual([['FireDispatched', expect.objectContaining({ order_item_ids: ['N2', 'N3', 'K1'] })]]);
  });

  it('EQ1-6: a cleaned (CLOSED) seating → nothing of it fires; a merged-away seating still fires', async () => {
    await start();
    pairKds(hub, { stationId: engine().lines.N1!.station_id });
    hub.deps.db.prepare("UPDATE seatings SET state = 'CLOSED', close_reason = 'cleaned' WHERE seating_id = 'SEAT1'").run();
    expect(kinds(guardFires(hub.deps.db, engine(), [fire(['N1', 'K1'])], now()))).toEqual([['ItemServed', { order_item_ids: ['N1', 'K1'], source: 'estimated' }]]);
    hub.deps.db.prepare("UPDATE seatings SET close_reason = 'merged' WHERE seating_id = 'SEAT1'").run();
    expect(kinds(guardFires(hub.deps.db, engine(), [fire(['N1'])], now())).map(([t]) => t)).toEqual(['FireDispatched']);
  });

  // ⚠️ 03a v1.2.18 LN-5 (lead ruling 2026-12-07, Option 1; replaces review H-1 and v1.2.16 EQ1-7's "no KDS + no printer"):
  // a station is a counter ONLY when its config says is_counter: true (01a v2.14). No inference from devices or printers.
  it('[03a v1.2.18 LN-5, ⚠️ v1.2.24 LN-10] only a station marked is_counter: true is started at its fire (inferred Start; never Done: the Pass\'s Ready tap does it); no fire → 0 statements', async () => {
    await start();
    const station = engine().lines.N1!.station_id;
    const marked = { stations: [{ station_id: station, is_counter: true }] };
    const out = guardFires(hub.deps.db, engine(), [fire(['K1'])], now(), marked);
    expect(out.map((d) => d.event_type).filter((t) => t !== 'StockConsumed')).toEqual(['FireDispatched', 'ItemStarted']);
    expect(out.find((d) => d.event_type === 'ItemStarted')!.payload).toEqual({ order_item_id: 'K1', started_at: now(), source: 'inferred' });
    // a paired KDS changes nothing: the mark decides
    pairKds(hub, { stationId: station });
    expect(guardFires(hub.deps.db, engine(), [fire(['K1'])], now(), marked).map((d) => d.event_type).filter((t) => t !== 'StockConsumed')).toEqual(['FireDispatched', 'ItemStarted']);
    const counter = statementCounter(hub.deps.db);
    expect(guardFires(hub.deps.db, engine(), [], now(), marked)).toEqual([]);
    expect(counter.count).toBe(0);
  });

  it('[03a v1.2.18 LN-5] (lead 2026-12-07) an UNMARKED station is never a counter: no KDS and no printer, only a bill printer, or a kitchen printer — the Pass works it (STAB-3)', async () => {
    await start();
    const station = engine().lines.N1!.station_id;
    const types = (config?: { stations: Array<{ station_id: string; is_counter?: boolean }> }) =>
      guardFires(hub.deps.db, engine(), [fire(['K1'])], now(), config).map((d) => d.event_type).filter((t) => t !== 'StockConsumed');
    expect(types({ stations: [{ station_id: station }] }), 'no KDS, no printer, unmarked').toEqual(['FireDispatched']);
    expect(types({ stations: [{ station_id: station, is_counter: false }] })).toEqual(['FireDispatched']);
    const hubEvent = (event_type: string, payload: Record<string, unknown>) =>
      append(hub, [{ stream_type: 'hub', stream_id: hub.deps.config.provisioned!.branch_id, event_type, payload }], { actor: null });
    hubEvent('PrinterSaved', { printer_id: 'PR_BILL', name: 'Counter printer', connection: 'lan', address: '192.168.1.51:9100', paper_width_mm: 80, archived: false });
    hubEvent('BillRouteSet', { scope: 'default', ref_id: '', printer_id: 'PR_BILL' });
    hubEvent('StationOutputSet', { station_id: station, mode: 'printer', printer_id: 'PR_BILL', show_taker: true, show_order_id: true });
    expect(types({ stations: [{ station_id: station }] }), 'only the bill printer, unmarked').toEqual(['FireDispatched']);
    expect(types(undefined), 'no branch config at all').toEqual(['FireDispatched']);
  });
});
