// ⚠️ 03a v1.2.18 LN-1 / LN-2 / LN-3 / LN-6, 02a v1.1.17 DN-35, 02b v1.0.45 DN-B41 (QA2 D2-1; lane lead H-3, H-5): late
// only when NOW passes the round's promise P. The floor tile (`late_promise_ms` / `late_min`), the table sheet
// (seating-orders `in_flight` + `promise_ms` → `waiterLate`) and the "Running late" card (`minutes_late` at the raise)
// read one rule; at the raise instant all three show the same minutes. Before P nothing is late, even when the
// engine's projection is already past P (QA2 5:29: "Late 3 min · Food was due 5:38 PM").
import { performance } from 'node:perf_hooks';
import { waiterLate } from '@pos/domain';
import { getAlertIntents, slipGroupsAt, type EngineState } from '@pos/engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startTickLoop, TICK_MS, unregisterTick } from '../../src/alerts/tick';
import { currentDirectory } from '../../src/auth/guards';
import { registerEngineBootSteps } from '../../src/engine-host/boot-steps';
import { ENGINE_ALERT_KINDS } from '../../src/engine-host/kinds';
import { resetHostFlags } from '../../src/engine-host/host-flags';
import { resetSlipReaders } from '../../src/engine-host/slip-readers';
import { seatingOrdersBody } from '../../src/orders/queries/seating-orders';
import { registerRestaurantBootSteps } from '../../src/sync/boot-steps';
import { tableMapBody, type MapTile } from '../../src/tables/queries';
import { createTestHub, seedDirectory, type TestHub } from '../helpers/test-hub';
import { FX, append, appendOrder, fireLines, openDay, openSeating, pairKds } from '../kds/fixtures';

registerEngineBootSteps(() => performance.now());
registerRestaurantBootSteps();

const MIN = 60_000;

describe('[03a v1.2.18 LN-6] tile = sheet = alert: late only when now > P', () => {
  let hub: TestHub;
  let stop: () => void = () => undefined;
  const log = { error: vi.fn<(obj: Record<string, unknown>, msg?: string) => void>() };

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    hub = await createTestHub({ provisioned: true });
    await seedDirectory(hub); // the card's recipient (the order's placed_by, S_WAIT) is a known staff member
    for (const name of ['table_locks', 'pass_closures', 'ready_retarget', 'served_estimate', 'kds_presence', 'bag_ready_deadline', 'fiscal_outbox_stuck']) unregisterTick(name);
    openDay(hub);
    pairKds(hub, { stationId: FX.station }); // a screen: never counter-only (EQ1-7), the fired line stays in flight
    hub.deps.db.prepare('UPDATE alert_flags SET dirty = 0').run();
    stop = startTickLoop(hub.deps, log);
  });

  afterEach(async () => {
    stop();
    vi.restoreAllMocks();
    vi.useRealTimers();
    resetHostFlags();
    resetSlipReaders();
    await hub.close();
  });

  const engine = (): EngineState => hub.deps.state.get() as EngineState;
  const pass = async (at: number): Promise<void> => {
    hub.clock.set(at);
    await vi.advanceTimersByTimeAsync(TICK_MS);
  };
  const tile = (state: EngineState = engine()): MapTile => {
    const body = tableMapBody(hub.deps.db, { staffId: 'S_WAIT', deviceId: null }, { asOfSeq: 0, directory: currentDirectory(hub.app), engine: { state, now: hub.clock.branchNow() } });
    for (const f of body.floors) for (const z of f.zones) for (const t of z.tables) if (t.table_id === FX.table) return t;
    throw new Error('no tile');
  };
  /** the sheet's Late minutes, from seating-orders' per-order facts and the one @pos/domain rule */
  const sheet = (): number | null => {
    const now = hub.clock.branchNow();
    const { orders } = seatingOrdersBody(hub.deps.db, engine(), currentDirectory(hub.app), 'SEAT1', now, { warn: () => undefined });
    const due = orders.filter((o) => o.in_flight && o.promise_ms !== null).map((o) => o.promise_ms!);
    return due.length === 0 ? null : waiterLate({ in_flight: true, promise_ms: Math.min(...due), now_ms: now });
  };
  const cards = (): Array<{ state: string; raised_at: number; minutes_late: number }> =>
    (hub.deps.db.prepare('SELECT state, raised_at, details_json FROM alerts WHERE kind = ? ORDER BY raised_seq').all(ENGINE_ALERT_KINDS.slip) as Array<{ state: string; raised_at: number; details_json: string }>).map(
      (r) => ({ state: r.state, raised_at: r.raised_at, minutes_late: (JSON.parse(r.details_json) as { minutes_late: number }).minutes_late }),
    );
  const readyAt = (order_id: string): number => (hub.deps.db.prepare('SELECT ready_at_ms FROM orders WHERE order_id = ?').get(order_id) as { ready_at_ms: number }).ready_at_ms;

  it('[03a v1.2.18 LN-1 / LN-6] QA2 5:29: fired late, projected past P before P comes → nothing anywhere; from P + 1 ms tile and sheet say 1; at the raise (P + threshold + 1) tile = sheet = card minutes', async () => {
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    const { order_id } = appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT1', lines: [{ order_item_id: 'A1', item_id: FX.naan }] });
    const P = readyAt(order_id);
    expect(engine().orders[order_id]!.promise_ms).toBe(P); // one promise: the stored round promise is the engine's
    hub.clock.set(P - 2 * MIN);
    fireLines(hub, FX.station, ['A1']);
    // the projection (now + the 5-min naan) is past P; the clock is not
    const est = slipGroupsAt(engine(), engine().orders[order_id]!.table_key, hub.clock.branchNow()).find((g) => g.order_id === order_id)!.in_flight_estimate;
    expect(est).toBeGreaterThan(P + 2 * MIN);
    await pass(P - 2 * MIN);
    expect(tile()).toMatchObject({ late_promise_ms: P, late_min: null, next_promise_ms: P });
    expect(sheet()).toBeNull();
    await pass(P);
    expect(tile().late_min).toBeNull();
    expect(sheet()).toBeNull();
    expect(cards()).toEqual([]);
    // now > P: the screens say late at once (threshold 0); the alert waits for slip_threshold_ms
    await pass(P + 1);
    expect(tile().late_min).toBe(1);
    expect(sheet()).toBe(1);
    expect(cards()).toEqual([]);
    const th = engine().config!.settings.slip_threshold_ms;
    const due = engine().next_alert_due_at!;
    expect(due).toBe(P + th + 1);
    await pass(due - 1);
    expect(cards()).toEqual([]);
    await pass(due);
    const [card] = cards();
    expect(card).toMatchObject({ state: 'open', raised_at: due });
    // ONE rule: the same round, the same instant → the same minutes
    expect(card!.minutes_late).toBe(Math.ceil((th + 1) / MIN));
    expect(tile().late_min).toBe(card!.minutes_late);
    expect(sheet()).toBe(card!.minutes_late);
    // later the screens keep counting now − P (live), the card keeps its raise minutes
    await pass(P + 30 * MIN);
    expect(tile().late_min).toBe(30);
    expect(sheet()).toBe(30);
  });

  // ⚠️ 02a v1.1.18 DN-51 (QA12-4): paid while the karahi cooks — the tile ("Paid · 1 coming"), the sheet (every live round
  // of the seating, the paid bill's included) and the card still read one late rule: the same minutes
  it('[02a v1.1.18 DN-51] paid with the karahi cooking past P: the tile stays late (food_pending), tile = sheet = card minutes', async () => {
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    const { order_id } = appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT1', lines: [{ order_item_id: 'A1', item_id: FX.naan }] });
    const P = readyAt(order_id);
    hub.clock.set(P - 2 * MIN);
    fireLines(hub, FX.station, ['A1']);
    await pass(P - MIN);
    append(hub, [{ stream_type: 'table', stream_id: FX.table, event_type: 'BillClosed', payload: { seating_id: 'SEAT1' } }]);
    expect(tile()).toMatchObject({ state: 'NEEDS_CLEANING', food_pending: true, unserved_count: 1, late_min: null });
    expect(sheet()).toBeNull();
    await pass(P + 1);
    expect(tile().late_min).toBe(1);
    expect(sheet()).toBe(1);
    const due = engine().next_alert_due_at!;
    await pass(due);
    const [card] = cards();
    expect(card).toMatchObject({ state: 'open', raised_at: due });
    expect(tile().late_min).toBe(card!.minutes_late);
    expect(sheet()).toBe(card!.minutes_late);
    await pass(P + 12 * MIN);
    expect(tile()).toMatchObject({ state: 'NEEDS_CLEANING', late_min: 12 });
    expect(sheet()).toBe(12);
  });

  it('[03a v1.2.18 LN-3 H-3] karahi + lime in one round: no alert and no tile late before the round\'s P, even when the lime\'s own group promise is long past', async () => {
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    const { order_id } = appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT1', lines: [{ order_item_id: 'K1', item_id: FX.piece }, { order_item_id: 'L1', item_id: FX.naan }] });
    const P = readyAt(order_id);
    fireLines(hub, FX.station, ['K1', 'L1']);
    // the lime (here the naan) in its own group, promised 10 minutes before the round (a group split, 03a §3.2)
    const s = engine();
    const o = s.orders[order_id]!;
    const [gid] = Object.keys(o.groups);
    const g = o.groups[gid!]!;
    const limeP = P - 10 * MIN;
    const split = {
      ...s,
      orders: { ...s.orders, [order_id]: { ...o, groups: { [gid!]: { ...g, line_ids: ['K1'] }, [`${order_id}:9`]: { ...g, line_ids: ['L1'], promise_ms: limeP, target_land_ms: limeP - 3 * MIN } } } },
    } as EngineState;
    const th = s.config!.settings.slip_threshold_ms;
    hub.clock.set(limeP + th + 1);
    expect(getAlertIntents(split, limeP + th + 1).slips).toEqual([]);
    expect(tile(split)).toMatchObject({ late_promise_ms: P, late_min: null });
    hub.clock.set(P);
    expect(getAlertIntents(split, P).slips).toEqual([]);
    expect(tile(split).late_min).toBeNull();
    hub.clock.set(P + th + 1);
    expect(getAlertIntents(split, P + th + 1).slips.map((x) => x.promise)).toEqual([P]);
    expect(tile(split).late_min).toBe(Math.ceil((th + 1) / MIN));
  });
});
