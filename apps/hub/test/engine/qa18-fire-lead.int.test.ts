// ⚠️ 03a v1.2.20 FB-1 (QA18-23; owner rulings 10 Dec 2026): a takeaway line fires no later than its promise allows,
// P − carry − cook − prep, through the real tick loop on the hub clock. QA18-23: Token 6 (3 × Garlic Naan, a printer-only
// Tandoor nobody had tapped Start on, cook ~4 min) was promised 2:03 and fired 2:02: the overrun cascade (F §4.7 D42)
// slid its fire with the clock past P − cook. The cascade still moves it (inside the takeaway padding), never past that.
import { performance } from 'node:perf_hooks';
import type { EngineState } from '@pos/engine';
import type { EngineConfig, PosEvent } from '@pos/events';
import { aBusinessDayOpened, anEngineConfigApplied } from '@pos/events/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startTickLoop, TICK_MS, unregisterTick } from '../../src/alerts/tick';
import { registerEngineBootSteps } from '../../src/engine-host/boot-steps';
import { resetHostFlags } from '../../src/engine-host/host-flags';
import { resetSlipReaders } from '../../src/engine-host/slip-readers';
import { registerRestaurantBootSteps } from '../../src/sync/boot-steps';
import { createTestHub, seedDirectory, type TestHub } from '../helpers/test-hub';
import { draftOf, fakeSubmit, fakeTap } from './fakes';

registerEngineBootSteps(() => performance.now());
registerRestaurantBootSteps();

const MIN = 60_000;

// T (Tandoor, 1 unit, two_tap, printer-only: nobody taps Start unless the test does) and H (Handi, 1 unit).
function config(): EngineConfig {
  const base = anEngineConfigApplied().payload as unknown as EngineConfig;
  const s1 = base.stations[0]!;
  return {
    ...base,
    stations: [
      { ...s1, station_id: 'H', name: 'Handi', capacity: 1, completion_mode: 'two_tap', point_id: 'P1' },
      { ...s1, station_id: 'T', name: 'Tandoor', capacity: 1, completion_mode: 'two_tap', point_id: 'P1' },
    ],
  };
}

describe('03a v1.2.20 FB-1: a takeaway fires its cook time before its promise, whatever the station before it', () => {
  let hub: TestHub;
  let stop: () => void = () => undefined;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    hub = await createTestHub();
    resetSlipReaders();
    for (const name of ['table_locks', 'pass_closures', 'ready_retarget', 'served_estimate', 'kds_presence', 'bag_ready_deadline', 'fiscal_outbox_stuck', 'line_not_started']) unregisterTick(name);
    await seedDirectory(hub);
    stop = startTickLoop(hub.deps, { error: () => undefined });
  });

  afterEach(async () => {
    stop();
    vi.useRealTimers();
    resetHostFlags();
    resetSlipReaders();
    await hub.close();
  });

  const append = (events: readonly PosEvent[]): void => {
    hub.deps.writer.run((tx) => tx.append(events.map((e) => draftOf(e, hub.clock.branchNow()))));
  };
  const pass = async (at: number): Promise<void> => {
    hub.clock.set(at);
    await vi.advanceTimersByTimeAsync(TICK_MS);
  };
  const state = (): EngineState => hub.deps.state.get() as EngineState;
  const takeaway = { order_type: 'takeaway' as const, table_id: null, table_key: 'takeaway:6' };

  it('[03a FB-1, QA18-23] an idle Tandoor: the takeaway naan fires at least its cook time before its promise', async () => {
    append([anEngineConfigApplied({ payload: config() as unknown as Record<string, unknown> }), aBusinessDayOpened()]);
    const t0 = hub.clock.branchNow();
    fakeSubmit(hub.deps, { order_id: 'O6', order: takeaway, lines: [{ order_item_id: 'N', station_id: 'T', item: { cook_time_ms: 4 * MIN, name: 'Garlic Naan' } }] });
    const P = state().orders.O6!.promise_ms!;
    for (let at = t0 + TICK_MS; state().lines.N!.fired_at === null && at <= P; at = Math.min(at + 30_000, Math.max(at + TICK_MS, state().lines.N!.fire_ms!))) await pass(at);
    expect(state().lines.N!.fired_at).not.toBeNull();
    expect(state().lines.N!.fired_at! + 4 * MIN).toBeLessThanOrEqual(P);
  });

  it('[03a FB-1, QA18-23] a Tandoor overrunning with a fired naan nobody started: the takeaway still fires by P − cook', async () => {
    append([anEngineConfigApplied({ payload: config() as unknown as Record<string, unknown> }), aBusinessDayOpened()]);
    const t0 = hub.clock.branchNow();
    // A dine-in naan cooks from now and overruns (never Done); a second one fires behind it and nobody taps its Start.
    fakeSubmit(hub.deps, { order_id: 'O1', lines: [{ order_item_id: 'A', station_id: 'T', item: { cook_time_ms: 10 * MIN, name: 'Roghni Naan' } }] });
    await pass(t0 + TICK_MS);
    expect(state().lines.A!.fired_at).not.toBeNull();
    fakeTap(hub.deps, 'start', 'A');
    fakeSubmit(hub.deps, { order_id: 'O2', lines: [{ order_item_id: 'B', station_id: 'T', item: { cook_time_ms: 10 * MIN, name: 'Roghni Naan' } }] });
    // Token 6: a naan synced with a Handi dish (cook 25), so it waits on the Tandoor for its finish-together time.
    fakeSubmit(hub.deps, {
      order_id: 'O6',
      order: takeaway,
      lines: [
        { order_item_id: 'C', station_id: 'T', item: { cook_time_ms: 5 * MIN, name: 'Garlic Naan', serve_mode: 'sync' } },
        { order_item_id: 'C2', station_id: 'H', item: { cook_time_ms: 25 * MIN, name: 'Paye', serve_mode: 'sync' } },
      ],
    });
    const P = state().orders.O6!.promise_ms!;
    // a pass every 30 s and at each planned fire (the hub ticks every TICK_MS; the fires tick is due at fire_ms)
    const next = (at: number): number => Math.min(at + 30_000, ...['B', 'C'].map((id) => state().lines[id]!).filter((l) => l.fired_at === null && l.fire_ms! > at).map((l) => l.fire_ms!));
    for (let at = t0 + 2 * TICK_MS; state().lines.C!.fired_at === null && at <= P; at = next(at)) {
      await pass(at);
      const c = state().lines.C!;
      if (c.fired_at === null) expect(c.fire_ms!, `at +${Math.round((at - t0) / 1000)} s`).toBeLessThanOrEqual(P - 5 * MIN);
    }
    expect(state().lines.B!.fired_at).not.toBeNull();
    expect(state().lines.B!.stage).toBe('added'); // nobody started it
    expect(state().lines.C!.fired_at).not.toBeNull();
    expect(state().lines.C!.fired_at! + 5 * MIN).toBeLessThanOrEqual(P);
  });
});
