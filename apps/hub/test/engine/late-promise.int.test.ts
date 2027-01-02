// ⚠️ 03a v1.2.17 L-1, L-2, L-5 (owner 2026-12-05; desk QA10 R10-13 / QA11 R11-10), tests 196, 198 (minutes), 199, 201, 203 at the hub:
// the real `fires_alerts` tick raises "Running late" only once a fired line's projected land passes its group's promise
// P + slip_threshold_ms (tests 196, 199), the card's minutes_late = land − P (@pos/domain lateMinutes), step 1 escalates
// slip_escalate_ms after that raise (never back-dated), and a Served line closes the alert `done`.
// ⚠️ 03a v1.2.18 LN-2 / LN-3 (QA2 D2-1): the alert is raised once NOW passes P + slip_threshold_ms (never on the
// projection); its estimate is the raise instant and minutes_late = now − P at the raise. Expectations updated.
import { performance } from 'node:perf_hooks';
import type { EngineState } from '@pos/engine';
import type { EngineConfig, PosEvent } from '@pos/events';
import { aBusinessDayOpened, anEngineConfigApplied } from '@pos/events/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startTickLoop, TICK_MS, unregisterTick } from '../../src/alerts/tick';
import { registerEngineBootSteps } from '../../src/engine-host/boot-steps';
import { ENGINE_ALERT_KINDS } from '../../src/engine-host/kinds';
import { resetHostFlags } from '../../src/engine-host/host-flags';
import { resetSlipReaders } from '../../src/engine-host/slip-readers';
import { registerRestaurantBootSteps } from '../../src/sync/boot-steps';
import { createTestHub, pairDevice, seedDirectory, type TestHub } from '../helpers/test-hub';
import { draftOf, fakeServedDrafts, fakeSubmit, fakeTap } from './fakes';

registerEngineBootSteps(() => performance.now());
registerRestaurantBootSteps();

const MIN = 60_000;
const CASH = 'S_CASH';
// PKT = UTC+5: the QA day, 3:36 PM PKT = 10:36 UTC
const pkt = (h: number, m: number, s = 0): number => Date.UTC(2026, 11, 5, h - 5, m, s);

function config(): EngineConfig {
  const base = anEngineConfigApplied().payload as unknown as EngineConfig;
  return {
    ...base,
    stations: [{ ...base.stations[0]!, station_id: 'S1', name: 'S1', capacity: 8, policy: 'waada_guard' }],
    settings: { ...base.settings, slip_threshold_ms: 120_000, slip_escalate_ms: 120_000, promise_padding_takeaway_ms: 180_000 },
  };
}

describe('[03a v1.2.17] "Running late" against the token\'s ready-by, at the hub', () => {
  let hub: TestHub;
  let stop: () => void = () => undefined;
  const log = { error: vi.fn<(obj: Record<string, unknown>, msg?: string) => void>() };

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    hub = await createTestHub();
    resetSlipReaders();
    for (const name of ['table_locks', 'pass_closures', 'ready_retarget', 'served_estimate', 'kds_presence', 'bag_ready_deadline', 'fiscal_outbox_stuck']) unregisterTick(name);
    await seedDirectory(hub);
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

  const engine = (): EngineState => hub.deps.state.get();
  const append = (events: readonly PosEvent[]): void => void hub.deps.writer.run((tx) => tx.append(events.map((e) => draftOf(e, hub.clock.branchNow()))));
  const pass = async (at: number): Promise<void> => {
    hub.clock.set(at);
    await vi.advanceTimersByTimeAsync(TICK_MS);
  };
  const stored = (type: string): Array<{ payload: Record<string, unknown>; recorded_at: number }> =>
    (hub.deps.db.prepare('SELECT payload, recorded_at FROM events WHERE event_type = ? ORDER BY seq').all(type) as Array<{ payload: string; recorded_at: number }>).map((r) => ({ ...r, payload: JSON.parse(r.payload) as Record<string, unknown> }));
  const slipRows = (): Array<{ alert_id: string; state: string; close_reason: string | null; raised_at: number; details: { minutes_late: number } }> =>
    (hub.deps.db.prepare('SELECT alert_id, state, close_reason, raised_at, details_json FROM alerts WHERE kind = ? ORDER BY raised_seq').all(ENGINE_ALERT_KINDS.slip) as Array<{ alert_id: string; state: string; close_reason: string | null; raised_at: number; details_json: string }>).map(
      ({ details_json, ...r }) => ({ ...r, details: JSON.parse(details_json) as { minutes_late: number } }),
    );

  // Token 11: sent at 3:36 PM from the counter, one 20-min dish, fired at once by the fires tick; nobody taps Start.
  async function token11(): Promise<void> {
    hub.clock.set(pkt(15, 0));
    append([anEngineConfigApplied({ payload: config() as unknown as Record<string, unknown> }), aBusinessDayOpened()]);
    pairDevice(hub, { type: 'kds', stationId: 'S1' });
    hub.deps.db.prepare('UPDATE alert_flags SET dirty = 0').run();
    hub.clock.set(pkt(15, 36));
    fakeSubmit(hub.deps, { order_id: 'TOKEN11', actor_id: CASH, order: { order_type: 'takeaway', table_id: null, table_key: 'takeaway:TOKEN11' }, lines: [{ order_item_id: 'A', item: { name: 'Chicken Karahi', cook_time_ms: 20 * MIN, prep_buffer_ms: 0 } }] });
    await pass(pkt(15, 36)); // the fires tick fires the dish at once
    expect(engine().lines.A!.fired_at).toBe(pkt(15, 36));
    expect(engine().orders.TOKEN11!.groups['TOKEN11:0']).toMatchObject({ target_land_ms: pkt(15, 56), promise_ms: pkt(15, 59) });
  }

  it('[test 196, 201; 03a v1.2.18 LN-3] Token 11 (ready-by 3:59): nothing at 3:38 or at 3:41:00.001 (v1.2.17\'s projected crossing); raised at 4:01:00.001 with the dish\'s own 6 minutes, escalated 2 min after that raise', async () => {
    await token11();
    for (const t of [pkt(15, 38), pkt(15, 38) + 1, pkt(15, 39), pkt(15, 40), pkt(15, 41), pkt(15, 41) + 1, pkt(16, 0), pkt(16, 1)]) await pass(t);
    expect(slipRows()).toEqual([]);
    expect(stored('EscalationStepped')).toEqual([]);
    expect(engine().next_alert_due_at).toBe(pkt(16, 1) + 1);
    await pass(pkt(16, 1) + 1);
    const [row] = slipRows();
    expect(row).toMatchObject({ state: 'open', raised_at: pkt(16, 1) + 1, details: { item: 'Chicken Karahi', minutes_late: 6, late_since_ms: pkt(15, 56) } }); // ⚠️ 03b v1.0.55 KR4-5: the dish by its own time (due 3:56); was 3, against P 3:59
    expect(stored('SlipWarned')[0]!.payload).toMatchObject({ estimated_land_ms: pkt(16, 1) + 1, target_land_ms: pkt(15, 56), promise_ms: pkt(15, 59) });
    // L-5: step 1 at raise + slip_escalate_ms, not earlier
    await pass(pkt(16, 3));
    expect(stored('EscalationStepped')).toEqual([]);
    await pass(pkt(16, 3) + 1 + TICK_MS);
    expect(stored('EscalationStepped').map((e) => e.payload['alert_id'])).toEqual([row!.alert_id]);
  });

  it('[test 199] Started at 3:40, Done 4:00 (past T + 2 min = 3:58, within P + 2 min = 4:01): never "Running late"', async () => {
    await token11();
    hub.clock.set(pkt(15, 40));
    fakeTap(hub.deps, 'start', 'A');
    for (const t of [pkt(15, 41) + 1, pkt(15, 59)]) await pass(t);
    hub.clock.set(pkt(16, 0));
    fakeTap(hub.deps, 'done', 'A'); // ⚠️ 03a v1.2.18 LN-3: done before P + threshold → not in flight at 4:01
    for (const t of [pkt(16, 1) + 1, pkt(16, 5)]) await pass(t);
    expect(slipRows()).toEqual([]);
  });

  it('[test 203] past P, then Served: the alert closes done and no new one follows', async () => {
    await token11();
    await pass(pkt(16, 1) + 1); // ⚠️ 03a v1.2.18 LN-3: P 3:59 + 2 min
    expect(slipRows()).toHaveLength(1);
    hub.clock.set(pkt(16, 2));
    fakeTap(hub.deps, 'start', 'A');
    hub.clock.set(pkt(16, 10));
    fakeTap(hub.deps, 'done', 'A');
    hub.deps.writer.run((tx) => tx.append(fakeServedDrafts(tx.state as EngineState, 'TOKEN11', ['A'], pkt(16, 11))));
    await pass(pkt(16, 11));
    await pass(pkt(16, 11) + TICK_MS);
    expect(slipRows()).toMatchObject([{ state: 'closed', close_reason: 'done' }]);
    await pass(pkt(17, 0));
    expect(slipRows()).toHaveLength(1);
  });
});
