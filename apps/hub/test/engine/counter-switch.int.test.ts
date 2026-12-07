// ⚠️ 03a v1.2.19 LN-9 (QA12-9): a config apply that turns a station's `is_counter` ON (01a v2.14) finishes the lines it
// already has: every fired, not-done line of that station gets, in the apply's own transaction, the drafts a counter
// line gets at fire (LN-5; one shared builder `counterDoneDrafts`): ItemStarted inferred (when not started) + its stock
// effects, then ItemDone inferred. Those lines are then done — never late, servable. OFF → OFF and ON → ON write nothing;
// an unfired line waits for its own fire (the guard, LN-5).
import type { EngineState } from '@pos/engine';
import type { BranchConfig, PosEvent } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { currentDirectory } from '../../src/auth/guards';
import { seatingOrdersBody } from '../../src/orders/queries/seating-orders';
import { branchConfig, currentConfigEntry, runBranchConfigHooks, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { tableMapBody, type MapTile } from '../../src/tables/queries';
import { createTestHub, seedDirectory, type TestHub } from '../helpers/test-hub';
import { FX, appendOrder, fireLines, openDay, openSeating, pairKds } from '../kds/fixtures';

const MIN = 60_000;

describe('[03a v1.2.19 LN-9] a station switched to "Ready at once" finishes its sent lines', () => {
  let hub: TestHub;

  beforeEach(async () => {
    hub = await createTestHub({ provisioned: true });
    await seedDirectory(hub);
    openDay(hub);
    pairKds(hub, { stationId: FX.station });
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
  });

  afterEach(async () => {
    swapBranchConfig(null);
    await hub.close();
  });

  const engine = (): EngineState => hub.deps.state.get() as EngineState;
  /** the config as it is now with S1's is_counter set to `on` (undefined = absent) */
  const withCounter = (on: boolean | undefined): BranchConfig => {
    const c = branchConfig()!;
    return {
      ...c,
      stations: c.stations.map((s) => {
        if (s.station_id !== FX.station) return s;
        const rest: typeof s & { is_counter?: boolean } = { ...s };
        delete rest.is_counter;
        return on === undefined ? rest : { ...rest, is_counter: on };
      }),
    } as BranchConfig;
  };
  /** applies `next` as 01a does: the hooks inside one writer.run, then the swap */
  const apply = (next: BranchConfig): PosEvent[] => {
    const { appended } = hub.deps.writer.run((tx) => runBranchConfigHooks(branchConfig(), next, tx));
    swapBranchConfig({ ...currentConfigEntry()!, config: next });
    return appended.filter((e) => e.event_type !== 'EngineConfigApplied');
  };
  const tile = (): MapTile => {
    const body = tableMapBody(hub.deps.db, { staffId: 'S_WAIT', deviceId: null }, { asOfSeq: 0, directory: currentDirectory(hub.app), engine: { state: engine(), now: hub.clock.branchNow() } });
    for (const f of body.floors) for (const z of f.zones) for (const t of z.tables) if (t.table_id === FX.table) return t;
    throw new Error('no tile');
  };
  const sheet = () => seatingOrdersBody(hub.deps.db, engine(), currentDirectory(hub.app), 'SEAT1', hub.clock.branchNow(), { warn: () => undefined }).orders;

  it('[03a v1.2.19 LN-9] OFF → ON: a fired line (added, fired_at set) and a started one (cooking) are done in the apply (inferred), not late, servable', async () => {
    const { order_id } = appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT1', lines: [{ order_item_id: 'A1', item_id: FX.naan }, { order_item_id: 'A2', item_id: FX.naan }] });
    apply(withCounter(false));
    fireLines(hub, FX.station, ['A1', 'A2']);
    hub.deps.writer.run((tx) =>
      tx.append([{ stream_type: 'order', stream_id: order_id, event_type: 'ItemStarted', schema_version: 1, payload: { order_item_id: 'A2', started_at: tx.clock.branchNow(), source: 'tap' }, occurred_at: tx.clock.branchNow(), actor_id: null, device_id: 'hub' }]),
    );
    expect(engine().lines.A1).toMatchObject({ stage: 'added' });
    expect(engine().lines.A1!.fired_at).not.toBeNull();
    expect(engine().lines.A2!.stage).toBe('cooking');
    // well past the promise: the round reads late while its food is in flight
    hub.clock.set(engine().orders[order_id]!.promise_ms + 10 * MIN);
    expect(tile().late_min).not.toBeNull();
    const now = hub.clock.branchNow();

    const written = apply(withCounter(true));
    expect(written.map((e) => [e.event_type, e.payload])).toEqual([
      ['ItemStarted', { order_item_id: 'A1', started_at: now, source: 'inferred' }],
      ['ItemDone', { order_item_id: 'A1', done_at: now, source: 'inferred' }],
      ['ItemDone', { order_item_id: 'A2', done_at: now, source: 'inferred' }],
    ]);
    expect(written.every((e) => e.stream_type === 'order' && e.stream_id === order_id)).toBe(true);
    expect(engine().lines.A1!.stage).toBe('done');
    expect(engine().lines.A2!.stage).toBe('done');
    // never late: nothing in flight
    expect(tile().late_min).toBeNull();
    const order = sheet().find((o) => o.order_id === order_id)!;
    expect(order.in_flight).toBe(false);
    // servable: the sheet shows them done (the Serve button's stage)
    expect(order.lines.filter((l) => l.order_item_id === 'A1' || l.order_item_id === 'A2').map((l) => l.stage)).toEqual(['done', 'done']);
  });

  it('[03a v1.2.19 LN-9] absent → ON: a fired line from stock is started with its stock effects, then done', async () => {
    appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT1', lines: [{ order_item_id: 'K', item_id: FX.piece }] });
    fireLines(hub, FX.station, ['K']);
    const written = apply(withCounter(true));
    const types = written.map((e) => e.event_type);
    expect(types[0]).toBe('ItemStarted');
    expect(types[types.length - 1]).toBe('ItemDone');
    expect(engine().lines.K!.stage).toBe('done');
  });

  it('[03a v1.2.19 LN-9] an unfired line of the station is untouched; OFF → OFF and ON → ON write nothing', async () => {
    appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT1', lines: [{ order_item_id: 'U1', item_id: FX.naan }, { order_item_id: 'F1', item_id: FX.naan }] });
    expect(apply(withCounter(false))).toEqual([]);
    fireLines(hub, FX.station, ['F1']);
    expect(apply(withCounter(false)), 'OFF → OFF').toEqual([]);
    const on = apply(withCounter(true));
    expect(on.map((e) => e.payload.order_item_id)).toEqual(['F1', 'F1']);
    expect(engine().lines.U1).toMatchObject({ stage: 'added', fired_at: null });
    // ON → ON: a line fired now is the guard's (LN-5), not the apply's
    fireLines(hub, FX.station, ['U1']);
    expect(apply(withCounter(true)), 'ON → ON').toEqual([]);
    expect(apply(withCounter(false)), 'ON → OFF changes no line').toEqual([]);
  });
});
