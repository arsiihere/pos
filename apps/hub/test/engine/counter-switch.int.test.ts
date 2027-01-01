// ⚠️ 03a v1.2.19 LN-9 (QA12-9): a config apply that turns a station's `is_counter` ON (01a v2.14) finishes the lines it
// already has: every fired, not-done line of that station gets, in the apply's own transaction, the drafts a counter
// line gets at fire (LN-5; one shared builder `counterDoneDrafts`): ItemStarted inferred (when not started) + its stock
// effects, ~~then ItemDone inferred. Those lines are then done — never late, servable~~ (⚠️ 03a v1.2.24 LN-10: the Start
// only; the Pass's Ready tap does the Done). OFF → OFF and ON → ON write nothing;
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

  // ⚠️ 03a v1.2.24 LN-10 (owner ruling 17): the switch gives what a counter line gets at its fire — the inferred Start
  // only; the line is done by the Pass's Ready tap and is in flight (late like a dish) until then. Was: Start + Done.
  it('[03a v1.2.24 LN-10] OFF → ON: a fired, not started line (added, fired_at set) is started in the apply (inferred), never done; a started one is untouched; both stay in flight', async () => {
    const { order_id } = appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT1', lines: [{ order_item_id: 'A1', item_id: FX.naan }, { order_item_id: 'A2', item_id: FX.naan }] });
    apply(withCounter(false));
    fireLines(hub, FX.station, ['A1', 'A2']);
    hub.deps.writer.run((tx) =>
      tx.append([{ stream_type: 'order', stream_id: order_id, event_type: 'ItemStarted', schema_version: 1, payload: { order_item_id: 'A2', started_at: tx.clock.branchNow(), source: 'tap' }, occurred_at: tx.clock.branchNow(), actor_id: null, device_id: 'hub' }]),
    );
    expect(engine().lines.A1).toMatchObject({ stage: 'added' });
    expect(engine().lines.A1!.fired_at).not.toBeNull();
    expect(engine().lines.A2!.stage).toBe('cooking');
    hub.clock.set(engine().orders[order_id]!.promise_ms + 10 * MIN);
    expect(tile().late_min).not.toBeNull();
    const now = hub.clock.branchNow();

    const written = apply(withCounter(true));
    expect(written.map((e) => [e.event_type, e.payload])).toEqual([['ItemStarted', { order_item_id: 'A1', started_at: now, source: 'inferred' }]]);
    expect(written.every((e) => e.stream_type === 'order' && e.stream_id === order_id)).toBe(true);
    expect(engine().lines.A1!.stage).toBe('cooking');
    expect(engine().lines.A2!.stage).toBe('cooking');
    // late like a dish: still in flight until the Ready tap
    expect(tile().late_min).not.toBeNull();
    expect(sheet().find((o) => o.order_id === order_id)!.in_flight).toBe(true);
  });

  it('[03b v1.0.55 KR4-3 · QA KR-6] the waiter\'s sheet knows a started line of a "Ready at once" station is not cooked; a cooked one and an unfired one say nothing', () => {
    const { order_id } = appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT1', lines: [{ order_item_id: 'D1', item_id: FX.naan }, { order_item_id: 'D2', item_id: FX.naan }] });
    fireLines(hub, FX.station, ['D1']);
    const flags = () => Object.fromEntries(sheet().find((o) => o.order_id === order_id)!.lines.map((l) => [l.order_item_id, l.not_cooked]));
    expect(flags()).toEqual({ D1: undefined, D2: undefined });
    apply(withCounter(true));
    expect(engine().lines.D1!.stage).toBe('cooking');
    expect(flags()).toEqual({ D1: true, D2: undefined });
  });

  it('[03a v1.2.24 LN-10] absent → ON: a fired line from stock is started with its stock effects, never done', async () => {
    appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT1', lines: [{ order_item_id: 'K', item_id: FX.piece }] });
    fireLines(hub, FX.station, ['K']);
    const written = apply(withCounter(true));
    const types = written.map((e) => e.event_type);
    expect(types[0]).toBe('ItemStarted');
    expect(types).not.toContain('ItemDone');
    expect(engine().lines.K!.stage).toBe('cooking');
  });

  it('[03a v1.2.19 LN-9] an unfired line of the station is untouched; OFF → OFF and ON → ON write nothing', async () => {
    appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT1', lines: [{ order_item_id: 'U1', item_id: FX.naan }, { order_item_id: 'F1', item_id: FX.naan }] });
    expect(apply(withCounter(false))).toEqual([]);
    fireLines(hub, FX.station, ['F1']);
    expect(apply(withCounter(false)), 'OFF → OFF').toEqual([]);
    const on = apply(withCounter(true));
    expect(on.map((e) => [e.event_type, e.payload.order_item_id]), '03a v1.2.24 LN-10: the Start only').toEqual([['ItemStarted', 'F1']]);
    expect(engine().lines.U1).toMatchObject({ stage: 'added', fired_at: null });
    // ON → ON: a line fired now is the guard's (LN-5), not the apply's
    fireLines(hub, FX.station, ['U1']);
    expect(apply(withCounter(true)), 'ON → ON').toEqual([]);
    expect(apply(withCounter(false)), 'ON → OFF changes no line').toEqual([]);
  });
});
