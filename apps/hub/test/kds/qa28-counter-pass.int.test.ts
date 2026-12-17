import type { EngineState } from '@pos/engine';
import { afterEach, describe, expect, it } from 'vitest';
import { pointOfLine } from '../../src/kds/details';
import { currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { pointViewBody } from '../../src/ws/point-catch-up';
import { createTestHub, type TestHub } from '../helpers/test-hub';
import { FX, append, appendOrder, fireLines, openDay, openSeating, pairKds, signInCook } from './fixtures';

// ⚠️ 03b v1.0.48 KQ28-1 (owner ruling 11, QA27 #48 / #28): the Pass shows every line of the stations allocated to its
// point, the "Ready at once" (counter) stations included; the line arrives already done; its station says
// `ready_at_once` so the row shows no Start / Done pill. One rule: `pointOfLine`.

let hub: TestHub;
afterEach(async () => {
  swapBranchConfig(null);
  await hub?.close();
});
const engine = (): EngineState => hub.deps.state.get() as EngineState;

function markCounter(station_id: string): void {
  const e = currentConfigEntry()!;
  swapBranchConfig({ ...e, config: { ...e.config, stations: e.config.stations.map((s) => (s.station_id === station_id ? { ...s, is_counter: true } : s)) } });
}

describe('[03b v1.0.48 KQ28-1] counter lines on the Pass', () => {
  it('a dine-in counter line done at its fire is on its order\'s card at its point, done; its station reads ready_at_once; another point never shows it', async () => {
    hub = await createTestHub({ provisioned: true });
    await signInCook(hub, { pointId: 'P1' });
    openDay(hub);
    pairKds(hub, { stationId: FX.station });
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    const o = appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT1', lines: [{ order_item_id: 'C1', item_id: FX.naan }] }).order_id;
    markCounter(FX.station);
    fireLines(hub, FX.station, ['C1']);
    const at = hub.clock.branchNow() + 1_000;
    append(hub, [
      { stream_type: 'order', stream_id: o, event_type: 'ItemStarted', payload: { order_item_id: 'C1', started_at: at, source: 'tap' } },
      { stream_type: 'order', stream_id: o, event_type: 'ItemDone', payload: { order_item_id: 'C1', done_at: at, source: 'tap' } },
    ]);
    expect(pointOfLine(engine(), 'C1')).toBe('P1');
    const view = pointViewBody(hub.deps.db, engine(), 'P1', hub.clock.branchNow());
    const card = view.orders.find((x) => x.order_id === o);
    expect(card?.lines.map((l) => [l.order_item_id, l.stage])).toEqual([['C1', 'done']]);
    expect(view.stations.find((s) => s.station_id === FX.station)?.ready_at_once).toBe(true);
    // a point the station is not allocated to never shows it
    const other = pointViewBody(hub.deps.db, engine(), 'P_OTHER', hub.clock.branchNow());
    expect(other.orders.some((x) => x.order_id === o)).toBe(false);
  });

  it('a station that is not a counter reads ready_at_once false', async () => {
    hub = await createTestHub({ provisioned: true });
    await signInCook(hub, { pointId: 'P1' });
    openDay(hub);
    const view = pointViewBody(hub.deps.db, engine(), 'P1', hub.clock.branchNow());
    expect(view.stations.every((s) => s.ready_at_once === false)).toBe(true);
  });
});
