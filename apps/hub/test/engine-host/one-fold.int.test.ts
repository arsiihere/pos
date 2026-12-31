// ⚠️ 03a v1.2.30 HD-3, HD-4: the state folded for the before-commit hooks is the commit's own when they appended nothing.
//   - real kitchens (the simulator's day) through the writer in commits of random size, with a hook that asks for the
//     state and at times appends: after every commit the state is, as text, that of one fold over the committed events;
//   - a throw after the staged fold, by a hook or by the write, leaves the old state object itself;
//   - the fold's note goes with the events the after-commit hooks get, once;
//   - a tap on a real hub: one fold.
import { applyEvents, initialEngineState, type EngineState } from '@pos/engine';
import { generateDay, runDay } from '@pos/engine/sim';
import type { EventDraft, PosEvent } from '@pos/events';
import { aStockSet } from '@pos/events/testing';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runMigrations } from '../../src/db/migrate';
import { createAuthGeneration } from '../../src/engine-host/auth-generation';
import { afterEngineCommit, engineReducer, foldEngineBatch, touchedIn } from '../../src/engine-host/reducer';
import { createStateHolder } from '../../src/engine-host/state-holder';
import { createWriter } from '../../src/engine-host/writer';
import { mayChange, mayHoldBag } from '../../src/kds/bag-ready';
import { fixedClock, T } from '../../src/lib/clock';
import { testIdGen } from '../../src/lib/ids';
import { createProjectionRegistry } from '../../src/projections/registry';
import { freshDb } from '../helpers/db';
import { createTestHub, openSession, type TestHub } from '../helpers/test-hub';
import { appendOrder, fireLines, FX, fixtureMenu, openDay, pairKds } from '../kds/fixtures';

const migrations = fileURLToPath(new URL('../../src/db/migrations', import.meta.url));
const draftOf = (e: PosEvent): EventDraft => ({ stream_type: e.stream_type, stream_id: e.stream_id, event_type: e.event_type, schema_version: e.schema_version, payload: e.payload, occurred_at: e.occurred_at, actor_id: e.actor_id, device_id: e.device_id });

/** the same numbers at every start */
function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a * 1_103_515_245 + 12_345) % 2_147_483_648;
    return a / 2_147_483_648;
  };
}

const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const c of cleanups.splice(0)) c();
});

async function writerOf(ms = () => 0) {
  const fx = freshDb();
  cleanups.push(fx.cleanup);
  await runMigrations(fx.db, { dir: migrations, clock: fixedClock(T) });
  const clock = fixedClock(T);
  const state = createStateHolder<EngineState>(initialEngineState());
  const folds: number[] = [];
  state.setReducer(engineReducer, (s, events) => {
    folds.push(events.length);
    return foldEngineBatch(s, events, ms);
  });
  const hooks: { beforeCommit?: () => void } = {};
  const writer = createWriter({ db: fx.db, clock, ids: testIdGen(), tenantId: 't', branchId: 'b', projections: createProjectionRegistry(), state, authGeneration: createAuthGeneration(), publish: () => undefined, testHooks: hooks });
  return { writer, state, clock, folds, hooks, db: fx.db };
}

describe('[03a HD-3] one fold a commit', () => {
  it.each([3, 7, 12])('kitchen %d: the state after every commit is that of one fold over its events', { timeout: 120_000 }, async (seed) => {
    const { writer, state, clock, folds } = await writerOf();
    const r = rng(seed);
    let appends = false;
    let asks = true;
    writer.addBeforeCommit((pre) => {
      if (asks) pre.tx();
    });
    writer.addBeforeCommit((pre) => {
      if (appends) pre.tx().append([draftOf(aStockSet())]);
    });
    const log = runDay(generateDay(seed, { orders: 60, overload: seed === 7 })).events;
    let expected = initialEngineState();
    const seen = { alone: 0, appended: 0, unasked: 0, bag: 0, early: 0 };
    for (let i = 0; i < log.length; ) {
      // one commit has one time
      let n = 1;
      const most = 1 + Math.floor(r() * 12);
      while (n < most && log[i + n]?.recorded_at === log[i]!.recorded_at) n++;
      clock.set(log[i]!.recorded_at);
      appends = r() < 0.2;
      asks = r() < 0.8;
      folds.length = 0;
      const before = state.get();
      const { appended } = writer.run((tx) => tx.append(log.slice(i, i + n).map(draftOf)));
      expect(appended).toHaveLength(n + (appends ? 1 : 0));
      expected = applyEvents(expected, appended, { strict: false });
      expect(JSON.stringify(state.get()), `events ${i} to ${i + n}`).toBe(JSON.stringify(expected));
      expect(folds).toEqual(appends ? [n, n + 1] : [n]);
      seen[appends ? 'appended' : asks ? 'alone' : 'unasked']++;
      // HD-4: whatever may change its bag after the commit was asked before it
      for (const id of new Set(appended.filter((e) => e.stream_type === 'order').map((e) => e.stream_id))) {
        for (const epochs of [new Set<string>(), new Set([id]), new Set(['another'])]) {
          const early = mayHoldBag(before, id, epochs);
          if (!early) seen.early++;
          if (!mayChange(state.get(), id, epochs)) continue;
          seen.bag++;
          expect(early, `${id} ${epochs.size}`).toBe(true);
        }
      }
      i += n;
    }
    for (const [what, count] of Object.entries(seen)) expect(count, what).toBeGreaterThan(20);
  });

  it('a hook or the write throws after the staged fold → the old state itself, no event; the next commit is right', async () => {
    const { writer, state, hooks, db } = await writerOf();
    let bad = false;
    writer.addBeforeCommit((pre) => {
      pre.tx();
      if (bad) throw new Error('hook');
    });
    writer.run((tx) => tx.append([draftOf(aStockSet())]));
    const held = state.get();
    const text = JSON.stringify(held);
    const seq = writer.lastSeq();
    bad = true;
    expect(() => writer.run((tx) => tx.append([draftOf(aStockSet({ payload: { quantity: 1 } as never }))]))).toThrow();
    bad = false;
    hooks.beforeCommit = () => {
      throw new Error('write');
    };
    expect(() => writer.run((tx) => tx.append([draftOf(aStockSet())]))).toThrow('write');
    delete hooks.beforeCommit;
    expect(state.get()).toBe(held);
    expect(JSON.stringify(held)).toBe(text);
    expect(writer.lastSeq()).toBe(seq);
    expect(db.prepare('SELECT COUNT(*) FROM events').pluck().get()).toBe(1);
    writer.run((tx) => tx.append([draftOf(aStockSet())]));
    expect(writer.lastSeq()).toBe(seq + 1);
  });

  it.each([false, true])('the slow fold is logged once and the touched stations are named (a hook appends: %s)', async (appends) => {
    let t = 0;
    const { writer, state, clock } = await writerOf(() => (t += 60));
    writer.addBeforeCommit((pre) => {
      const tx = pre.tx();
      if (appends) tx.append([draftOf(aStockSet())]);
    });
    const slow: Array<Record<string, unknown>> = [];
    const touched: string[][] = [];
    writer.addAfterCommit((events) => {
      touched.push(touchedIn(events));
      afterEngineCommit(state, { warn: (o, msg) => void (msg === 'engine fold: slow re-plan' && slow.push(o)) }, events);
    });
    const log = runDay(generateDay(7, { orders: 3 })).events;
    const at = log.findIndex((e) => e.event_type === 'OrderPlaced');
    const batch = log.filter((e) => e.recorded_at === log[at]!.recorded_at && e.stream_id === log[at]!.stream_id);
    clock.set(log[0]!.recorded_at);
    writer.run((tx) => tx.append(log.slice(0, at).map(draftOf)));
    slow.length = 0;
    touched.length = 0;
    clock.set(log[at]!.recorded_at);
    writer.run((tx) => tx.append(batch.map(draftOf)));
    expect(touched).toHaveLength(1);
    expect(touched[0]!.length).toBeGreaterThan(0);
    expect(slow.length).toBeGreaterThan(0);
    expect(new Set(slow.map((l) => l['station_id'])).size).toBe(slow.length);
    expect(slow[0]).toMatchObject({ event_type: 'OrderPlaced', ms: 60 });
  });
});

describe('[03a HD-3] a tap on a real hub', () => {
  let hub: TestHub;
  beforeEach(async () => {
    hub = await createTestHub({ provisioned: true });
    openDay(hub, { menu: fixtureMenu() });
  });
  afterEach(() => hub.close());

  it('Start and Done: one fold each', async () => {
    const id = 'L1';
    appendOrder(hub, { order_type: 'takeaway', lines: [{ item_id: FX.naan, order_item_id: id }] });
    fireLines(hub, FX.station, [id]);
    const device = pairKds(hub, { stationId: FX.station });
    const session = openSession(hub, { kind: 'station', stationId: FX.station, deviceId: device.deviceId });
    const folds: number[] = [];
    hub.deps.state.setReducer(engineReducer, (s, events) => {
      folds.push(events.length);
      return foldEngineBatch(s, events, () => 0);
    });
    for (const [url, type, stage] of [['start-item', 'StartItem', 'cooking'], ['done-item', 'DoneItem', 'done']] as const) {
      hub.clock.advance(1_000);
      folds.length = 0;
      const res = await hub.app.inject({ method: 'POST', url: `/commands/${url}`, headers: { authorization: `Bearer ${device.token}`, 'x-session-token': session.token }, payload: { command_id: `c-${type}`, tenant_id: 'tenant-a', branch_id: 'branch-1', command_type: type, payload: { order_item_id: id, ...(type === 'DoneItem' ? { confirm: true } : {}) }, occurred_at: hub.clock.branchNow(), actor_id: null, device_id: device.deviceId } });
      expect(res.statusCode, res.body).toBe(200);
      expect((hub.deps.state.get() as EngineState).lines[id]!.stage).toBe(stage);
      expect(folds, type).toHaveLength(1);
    }
  });
});
