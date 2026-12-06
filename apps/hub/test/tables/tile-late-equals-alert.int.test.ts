// ⚠️ 03a v1.2.17 L-6 (one place; desk lead 2026-12-06): the floor tile's `late_min` (02a §6.17, U1b) and the KDS
// "Running late" card's `minutes_late` (§3.8, L-2) read the same @pos/domain rule. For the same round at the instant
// the real `fires_alerts` tick raises the card, the tile shows the same number of minutes; before that instant the
// tile may already say late (screen threshold 0) while the alert waits for P + slip_threshold_ms (on purpose, H-3).
import { performance } from 'node:perf_hooks';
import { lateMinutes } from '@pos/domain';
import type { EngineState } from '@pos/engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startTickLoop, TICK_MS, unregisterTick } from '../../src/alerts/tick';
import { currentDirectory } from '../../src/auth/guards';
import { registerEngineBootSteps } from '../../src/engine-host/boot-steps';
import { ENGINE_ALERT_KINDS } from '../../src/engine-host/kinds';
import { resetHostFlags } from '../../src/engine-host/host-flags';
import { resetSlipReaders } from '../../src/engine-host/slip-readers';
import { registerRestaurantBootSteps } from '../../src/sync/boot-steps';
import { tableMapBody, type MapTile } from '../../src/tables/queries';
import { createTestHub, seedDirectory, type TestHub } from '../helpers/test-hub';
import { FX, appendOrder, fireLines, openDay, openSeating, pairKds } from '../kds/fixtures';

registerEngineBootSteps(() => performance.now());
registerRestaurantBootSteps();

const MIN = 60_000;

describe('[03a v1.2.17 L-6] the tile\'s late_min = the "Running late" card\'s minutes_late for the same round', () => {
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
  const tile = (): MapTile => {
    const body = tableMapBody(hub.deps.db, { staffId: 'S_WAIT', deviceId: null }, { asOfSeq: 0, directory: currentDirectory(hub.app), engine: { state: engine(), now: hub.clock.branchNow() } });
    for (const f of body.floors) for (const z of f.zones) for (const t of z.tables) if (t.table_id === FX.table) return t;
    throw new Error('no tile');
  };
  const cards = (): Array<{ state: string; raised_at: number; minutes_late: number }> =>
    (hub.deps.db.prepare('SELECT state, raised_at, details_json FROM alerts WHERE kind = ? ORDER BY raised_seq').all(ENGINE_ALERT_KINDS.slip) as Array<{ state: string; raised_at: number; details_json: string }>).map(
      (r) => ({ state: r.state, raised_at: r.raised_at, minutes_late: (JSON.parse(r.details_json) as { minutes_late: number }).minutes_late }),
    );

  it('a fired round nobody starts: at the raise the tile and the card read the same minutes (= lateMinutes(land, P)); the tile said late from P on, the card only past P + threshold', async () => {
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    const { order_id } = appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT1', lines: [{ order_item_id: 'A1', item_id: FX.naan }] });
    fireLines(hub, FX.station, ['A1']);
    const P = engine().orders[order_id]!.promise_ms;
    const groupP = Object.values(engine().orders[order_id]!.groups).map((g) => g.promise_ms);
    expect(groupP).toEqual([P]); // one group: the order's promise is the group's (the tile reads the order's, the alert the group's)

    // nothing on either before the projected land passes P
    await pass(hub.clock.branchNow() + TICK_MS);
    expect(tile().late_min).toBeNull();
    expect(cards()).toEqual([]);

    // the engine's next crossing is the alert's raise instant (P + threshold, strict)
    const due = engine().next_alert_due_at;
    expect(due).not.toBeNull();
    await pass(due! - 1);
    expect(cards()).toEqual([]);
    expect(tile().late_min).not.toBeNull(); // the screen already says late (threshold 0, H-3)
    await pass(due!);
    const [card] = cards();
    expect(card).toMatchObject({ state: 'open', raised_at: due });
    expect(card!.minutes_late).toBeGreaterThanOrEqual(1);
    // ONE rule: the same round, the same instant → the same minutes
    expect(tile().late_min).toBe(card!.minutes_late);
  });

  it('later on: the tile keeps reading lateMinutes(projected land, P) — the same function the card used — as the land moves', async () => {
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    const { order_id } = appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT1', lines: [{ order_item_id: 'A1', item_id: FX.naan }] });
    fireLines(hub, FX.station, ['A1']);
    const P = engine().orders[order_id]!.promise_ms;
    await pass(engine().next_alert_due_at!);
    expect(cards()).toHaveLength(1);
    await pass(P + 30 * MIN);
    // unstarted: it cannot land before now + its cook, so it is later than now − P
    expect(tile().late_min).toBeGreaterThan(lateMinutes(hub.clock.branchNow(), P));
  });
});
