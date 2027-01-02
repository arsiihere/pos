// ⚠️ 03a v1.2.20 EF-2 (owner rulings 10 Dec 2026: record the truth, make problems visible). §3.3 and D33 stay; a person
// is told instead. A fired line of a two_tap station nobody has started: 2 min after its fire "<table> · <item> not
// started" reaches whoever operates the station (its KDS when it has one, and the Pass point that owns it — so a
// printer-only station's line reaches the Pass); once its own cook time has passed since the fire, ONE manager notice
// per station groups its lines ("Tandoor: 2 lines not started · 20 min"). A cooking line past twice its cook time:
// (⚠️ 03b v1.0.55 KR4-3: past the alert of its own time) "<item> n min late" to the same people. A single_tap station gets no "not started" (its Start is the fire).
import { kindOf } from '../../src/alerts/kinds';
import { lockOnlyView, type LockViewRow } from '../../src/alerts/ws-frames';
import { performance } from 'node:perf_hooks';
import type { EngineState } from '@pos/engine';
import type { EngineConfig, PosEvent } from '@pos/events';
import { aBusinessDayOpened, anEngineConfigApplied } from '@pos/events/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startTickLoop, TICK_MS, unregisterTick } from '../../src/alerts/tick';
import { registerEngineBootSteps } from '../../src/engine-host/boot-steps';
import { resetHostFlags } from '../../src/engine-host/host-flags';
import { LINE_COOKING_LONG_KIND, LINE_NOT_STARTED_KIND, STATION_NOT_STARTED_KIND } from '../../src/engine-host/not-started-tick';
import { registerSlipReaders, resetSlipReaders } from '../../src/engine-host/slip-readers';
import { loadDeviceMaps } from '../../src/kds/device-roles';
import { registerRestaurantBootSteps } from '../../src/sync/boot-steps';
import { createTestHub, pairDevice, seedDirectory, type TestHub } from '../helpers/test-hub';
import { appendOrder, fixtureMenu, FX, openDay } from '../orders/fixtures';
import { draftOf, fakeSlipReaders, fakeSubmit, fakeTap } from './fakes';

registerEngineBootSteps(() => performance.now());
registerRestaurantBootSteps();

const MIN = 60_000;
// ⚠️ 23 v0.2 E-11: the two minutes are the default of `late.press_start_min` now
const NOT_STARTED_AFTER_MS = 2 * MIN;

function config(): EngineConfig {
  const base = anEngineConfigApplied().payload as unknown as EngineConfig;
  const s1 = base.stations[0]!;
  return {
    ...base,
    stations: [
      { ...s1, station_id: 'C', name: 'Grill', capacity: 4, completion_mode: 'single_tap', point_id: 'P1' },
      { ...s1, station_id: 'K', name: 'Karahi', capacity: 4, completion_mode: 'two_tap', point_id: 'P1' },
      { ...s1, station_id: 'Q', name: 'Tandoor', capacity: 4, completion_mode: 'two_tap', point_id: 'P1' },
    ],
  };
}

interface Row {
  state: string;
  close_reason: string | null;
  dedupe_key: string;
  values_json: string;
  target_json: string;
  details_json: string | null;
}

describe('03a v1.2.20 EF-2: a fired line not started on a screen station', () => {
  let hub: TestHub;
  let stop: () => void = () => undefined;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    hub = await createTestHub();
    resetSlipReaders();
    for (const name of ['table_locks', 'pass_closures', 'ready_retarget', 'served_estimate', 'kds_presence', 'bag_ready_deadline', 'fiscal_outbox_stuck']) unregisterTick(name);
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
  const rows = (kind = LINE_NOT_STARTED_KIND): Row[] =>
    hub.deps.db.prepare('SELECT state, close_reason, dedupe_key, values_json, target_json, details_json FROM alerts WHERE kind = ? ORDER BY raised_seq').all(kind) as Row[];

  it('[03a EF-2] 2 min after its fire an unstarted two_tap line raises one notice to whoever operates its station: the KDS + Pass of a screen station, the Pass of a printer-only one; a Start closes it; single_tap gets none', async () => {
    append([anEngineConfigApplied({ payload: config() as unknown as Record<string, unknown> }), aBusinessDayOpened()]);
    const kds = pairDevice(hub, { type: 'kds', stationId: 'K' }); // K has a screen; Q (Tandoor) is printer-only, worked from the Pass
    const passTablet = pairDevice(hub, { type: 'tablet', name: 'Pass', profile: { access: 'everyone', screens: ['pass'], point_id: 'P1' } });
    loadDeviceMaps(hub.deps.db);
    const t0 = hub.clock.branchNow();
    fakeSubmit(hub.deps, {
      order_id: 'O1',
      lines: [
        { order_item_id: 'A', station_id: 'K', item: { cook_time_ms: 20 * MIN, name: 'Chicken Karahi' } },
        { order_item_id: 'B', station_id: 'Q', item: { cook_time_ms: 20 * MIN, name: 'Garlic Naan' } },
        { order_item_id: 'G', station_id: 'C', item: { cook_time_ms: 20 * MIN, name: 'Seekh Kabab' } },
      ],
    });
    await pass(t0 + TICK_MS);
    const s = hub.deps.state.get() as EngineState;
    for (const id of ['A', 'B', 'G']) expect(s.lines[id]!.fired_at, id).not.toBeNull();
    expect(s.lines.G!.stage).toBe('cooking'); // single_tap: Start at the fire
    const fired = Math.max(s.lines.A!.fired_at!, s.lines.B!.fired_at!);

    await pass(fired + NOT_STARTED_AFTER_MS - TICK_MS);
    expect(rows()).toEqual([]);
    await pass(fired + NOT_STARTED_AFTER_MS);
    await pass(fired + NOT_STARTED_AFTER_MS + TICK_MS);
    const raised = rows();
    expect(raised.map((r) => r.dedupe_key)).toEqual(['line_not_started:A', 'line_not_started:B']);
    expect(JSON.parse(raised[0]!.target_json)).toEqual({ kind: 'device', device_id: kds.deviceId });
    expect(JSON.parse(raised[0]!.values_json)).toMatchObject({ order_id: 'O1', order_item_id: 'A', station_id: 'K', point_id: 'P1' });
    expect(JSON.parse(raised[0]!.details_json!)).toMatchObject({ identifier: 'T12', lines: [{ name: 'Chicken Karahi', quantity: 1, state: 'added' }] });
    expect(JSON.parse(raised[1]!.target_json)).toEqual({ kind: 'point', point_id: 'P1' });
    expect(JSON.parse(raised[1]!.details_json!)).toMatchObject({ lines: [{ name: 'Garlic Naan' }] });
    // the people who operate the station: the Karahi's KDS and the Pass tablet; the Tandoor's line, the Pass tablet
    const devices = (key: string) =>
      (hub.deps.db.prepare('SELECT DISTINCT r.device_id FROM alert_recipients r JOIN alerts a ON a.alert_id = r.alert_id WHERE a.dedupe_key = ? AND r.device_id IS NOT NULL ORDER BY r.device_id').all(key) as Array<{ device_id: string }>).map((r) => r.device_id);
    expect(devices('line_not_started:A')).toEqual([kds.deviceId, passTablet.deviceId].sort());
    expect(devices('line_not_started:B')).toEqual([passTablet.deviceId]);

    fakeTap(hub.deps, 'start', 'A');
    await pass(fired + NOT_STARTED_AFTER_MS + 2 * TICK_MS);
    expect(rows()).toMatchObject([{ state: 'closed', close_reason: 'done' }, { state: 'open' }]);
    expect(rows(STATION_NOT_STARTED_KIND)).toEqual([]);
  });

  it('[03a EF-2] still not started once its cook time has passed since the fire: ONE manager notice per station, its lines grouped, raised again when a line joins', async () => {
    append([anEngineConfigApplied({ payload: config() as unknown as Record<string, unknown> }), aBusinessDayOpened()]);
    const t0 = hub.clock.branchNow();
    fakeSubmit(hub.deps, { order_id: 'O1', lines: [{ order_item_id: 'B1', station_id: 'Q', item: { cook_time_ms: 4 * MIN, name: 'Garlic Naan' } }, { order_item_id: 'B2', station_id: 'Q', item: { cook_time_ms: 4 * MIN, name: 'Roghni Naan' } }] });
    await pass(t0 + TICK_MS);
    const fired = (hub.deps.state.get() as EngineState).lines.B1!.fired_at!;
    await pass(fired + 4 * MIN - TICK_MS);
    expect(rows(STATION_NOT_STARTED_KIND)).toEqual([]);
    await pass(fired + 4 * MIN);
    await pass(fired + 4 * MIN + TICK_MS);
    const first = rows(STATION_NOT_STARTED_KIND);
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ state: 'open', dedupe_key: 'station_not_started:Q' });
    expect(JSON.parse(first[0]!.target_json)).toEqual({ kind: 'managers' });
    expect(JSON.parse(first[0]!.values_json)).toEqual({ station_id: 'Q', order_item_ids: ['B1', 'B2'] });
    expect(JSON.parse(first[0]!.details_json!)).toMatchObject({ station_name: 'Tandoor', quantity: 2, minutes_late: 4 });
    // ⚠️ 03a v1.2.22 (QA21-8): the notice names its lines — the manager's Answer lists which items, never only the time
    expect(JSON.parse(first[0]!.details_json!).lines).toEqual([
      { name: 'T12 · Garlic Naan', quantity: 1, state: 'added' },
      { name: 'T12 · Roghni Naan', quantity: 1, state: 'added' },
    ]);

    fakeSubmit(hub.deps, { order_id: 'O2', lines: [{ order_item_id: 'B3', station_id: 'Q', item: { cook_time_ms: 4 * MIN, name: 'Garlic Naan' } }] });
    await pass(fired + 5 * MIN);
    const fired3 = (hub.deps.state.get() as EngineState).lines.B3!.fired_at!;
    expect(fired3).not.toBeNull();
    await pass(fired3 + 4 * MIN);
    await pass(fired3 + 4 * MIN + TICK_MS);
    const second = rows(STATION_NOT_STARTED_KIND);
    expect(second).toMatchObject([{ state: 'closed', close_reason: 'obsolete' }, { state: 'open' }]);
    expect(JSON.parse(second[1]!.details_json!)).toMatchObject({ quantity: 3 });
    expect((JSON.parse(second[1]!.details_json!) as { lines: Array<{ name: string }> }).lines.map((l) => l.name)).toEqual(['T12 · Garlic Naan', 'T12 · Roghni Naan', 'T12 · Garlic Naan']);

    for (const id of ['B1', 'B2', 'B3']) fakeTap(hub.deps, 'start', id);
    await pass(fired3 + 4 * MIN + 2 * TICK_MS);
    expect(rows(STATION_NOT_STARTED_KIND).map((r) => [r.state, r.close_reason])).toEqual([['closed', 'obsolete'], ['closed', 'done']]);
  });

  // ⚠️ 03b v1.0.55 KR4-3: was past twice its cook time
  it('[03b v1.0.55 KR4-3] a started dish past the alert of its own time (+ 50 %, at least 3 min): its minutes and since when, to its station; Done closes it', async () => {
    append([anEngineConfigApplied({ payload: config() as unknown as Record<string, unknown> }), aBusinessDayOpened()]);
    const t0 = hub.clock.branchNow();
    fakeSubmit(hub.deps, { order_id: 'O1', lines: [{ order_item_id: 'A', station_id: 'K', item: { cook_time_ms: 10 * MIN, name: 'Chicken Karahi' } }] });
    await pass(t0 + TICK_MS);
    fakeTap(hub.deps, 'start', 'A');
    const started = (hub.deps.state.get() as EngineState).lines.A!.started_at!;
    await pass(started + 15 * MIN - 1);
    expect(rows(LINE_COOKING_LONG_KIND)).toEqual([]);
    await pass(started + 15 * MIN);
    const raised = rows(LINE_COOKING_LONG_KIND);
    expect(raised).toHaveLength(1);
    expect(raised[0]).toMatchObject({ state: 'open', dedupe_key: 'line_cooking_long:A' });
    expect(JSON.parse(raised[0]!.target_json)).toEqual({ kind: 'point', point_id: 'P1' }); // K has no KDS in this test
    expect(JSON.parse(raised[0]!.details_json!)).toEqual({ identifier: 'T12', station_name: 'Karahi', lines: [{ name: 'Chicken Karahi', quantity: 1, state: 'cooking' }], minutes_late: 5, late_since_ms: started + 10 * MIN, late_why: 'cooking' });
    // the kitchen's and the Pass's screens get the lock view: the minutes, never the item
    const lock = lockOnlyView(hub.deps.db.prepare(`SELECT * FROM alerts WHERE kind = ?`).get(LINE_COOKING_LONG_KIND) as LockViewRow, kindOf(LINE_COOKING_LONG_KIND)!, 0, { escalation: false, set: 'recipient', for_staff_id: null });
    expect(lock.late).toEqual({ since_ms: started + 10 * MIN, why: 'cooking' });
    expect(JSON.stringify(lock)).not.toContain('Karahi');
    fakeTap(hub.deps, 'done', 'A');
    await pass(started + 15 * MIN + TICK_MS);
    expect(rows(LINE_COOKING_LONG_KIND)).toMatchObject([{ state: 'closed', close_reason: 'done' }]);
  });

  it('[03b v1.0.55 KR4-3] a drink at a "Ready at once" station is "not served yet", from 3 minutes past its minute', async () => {
    const menu = fixtureMenu();
    const day = openDay(hub, { menu: { ...menu, stations: menu.stations.map((st) => (st.station_id === FX.station ? { ...st, is_counter: true } : st)), items: menu.items.map((i) => (i.item_id === FX.naan ? { ...i, name: 'Lassi', cook_time_ms: MIN } : i)) } });
    expect(day.business_date).not.toBe('');
    appendOrder(hub, { order_type: 'takeaway', order_id: 'O1', lines: [{ order_item_id: 'D', item_id: FX.naan }] });
    await pass(hub.clock.branchNow() + TICK_MS);
    const d = (hub.deps.state.get() as EngineState).lines.D!;
    expect([d.stage, d.cook_ms]).toEqual(['cooking', MIN]); // a counter line is started at its fire (03a LN-10)
    await pass(d.started_at! + 4 * MIN - 1);
    expect(rows(LINE_COOKING_LONG_KIND)).toEqual([]);
    await pass(d.started_at! + 4 * MIN);
    expect(rows(LINE_COOKING_LONG_KIND).map((r) => JSON.parse(r.details_json!) as unknown)).toMatchObject([{ lines: [{ name: 'Lassi' }], minutes_late: 3, late_why: 'not_served' }]);
  });

  it("[03b v1.0.55 KR4-3] the alert is never before the branch's own orange", async () => {
    const menu = fixtureMenu();
    openDay(hub, { menu: { ...menu, engine_settings: { ...menu.engine_settings, dish_late_pct: 200 } } });
    const cfg = (hub.deps.state.get() as EngineState).config!;
    append([anEngineConfigApplied({ payload: { ...cfg, stations: cfg.stations.map((x) => ({ ...x, completion_mode: 'two_tap', point_id: 'P1' })) } as unknown as Record<string, unknown> })]);
    appendOrder(hub, { order_type: 'takeaway', order_id: 'O1', lines: [{ order_item_id: 'N', item_id: FX.naan }] });
    await pass(hub.clock.branchNow() + TICK_MS);
    fakeTap(hub.deps, 'start', 'N');
    const started = (hub.deps.state.get() as EngineState).lines.N!.started_at!;
    await pass(started + 9 * MIN); // + 50 % is 8 min; the branch's orange is at 10
    expect(rows(LINE_COOKING_LONG_KIND)).toEqual([]);
    await pass(started + 10 * MIN);
    expect(rows(LINE_COOKING_LONG_KIND)).toHaveLength(1);
  });

  // ⚠️ 03a v1.2.21 NS-1 (QA19-8): a cart line of 3 Garlic Naan is sent as three one-unit parts (02b §3.2 step 4a: N,
  // N-p2, N-p3); its notice is ONE per cart line, not per piece, naming the count, the item and the station:
  // "Token 1 · 3 × Garlic Naan · Tandoor · not started" (and "… cooking long"). The manager's station notice is unchanged.
  it('[03a NS-1, QA19-8] the parts of one cart line raise ONE notice naming the count, the item and the station', async () => {
    append([anEngineConfigApplied({ payload: config() as unknown as Record<string, unknown> }), aBusinessDayOpened()]);
    const t0 = hub.clock.branchNow();
    const naan = (id: string) => ({ order_item_id: id, station_id: 'Q', item: { cook_time_ms: 10 * MIN, name: 'Garlic Naan' } });
    fakeSubmit(hub.deps, { order_id: 'O1', lines: [naan('N'), naan('N-p2'), naan('N-p3'), { order_item_id: 'A', station_id: 'K', item: { cook_time_ms: 10 * MIN, name: 'Chicken Karahi' } }] });
    await pass(t0 + TICK_MS);
    const fired = (hub.deps.state.get() as EngineState).lines.N!.fired_at!;
    for (const id of ['N-p2', 'N-p3', 'A']) expect((hub.deps.state.get() as EngineState).lines[id]!.fired_at, id).toBe(fired);
    await pass(fired + NOT_STARTED_AFTER_MS);
    await pass(fired + NOT_STARTED_AFTER_MS + TICK_MS);
    const raised = rows();
    expect(raised.map((r) => r.dedupe_key)).toEqual(['line_not_started:A', 'line_not_started:N']);
    expect(JSON.parse(raised[1]!.values_json)).toMatchObject({ order_id: 'O1', order_item_id: 'N', station_id: 'Q', order_item_ids: ['N', 'N-p2', 'N-p3'] });
    expect(JSON.parse(raised[1]!.details_json!)).toMatchObject({ station_name: 'Tandoor', lines: [{ name: 'Garlic Naan', quantity: 3, state: 'added' }] });
    expect(JSON.parse(raised[0]!.details_json!)).toMatchObject({ station_name: 'Karahi', lines: [{ name: 'Chicken Karahi', quantity: 1 }] });
    // the station's manager notice still counts the pieces (unchanged)
    await pass(fired + 10 * MIN);
    await pass(fired + 10 * MIN + TICK_MS);
    expect(rows(STATION_NOT_STARTED_KIND).map((r) => JSON.parse(r.values_json) as unknown)).toContainEqual({ station_id: 'Q', order_item_ids: ['N', 'N-p2', 'N-p3'] });
    // ⚠️ 03a v1.2.22 (QA21-8): its lines name the cart line once, with its units ("3 × Garlic Naan")
    const q = rows(STATION_NOT_STARTED_KIND).find((r) => r.dedupe_key === 'station_not_started:Q')!;
    expect(JSON.parse(q.details_json!).lines).toEqual([{ name: 'T12 · Garlic Naan', quantity: 3, state: 'added' }]);

    // cooking long: started together, one notice for the three
    for (const id of ['N', 'N-p2', 'N-p3']) fakeTap(hub.deps, 'start', id);
    const started = (hub.deps.state.get() as EngineState).lines.N!.started_at!;
    await pass(started + 15 * MIN); // ⚠️ 03b v1.0.55 KR4-3: was past twice its time
    await pass(started + 15 * MIN + TICK_MS);
    const long = rows(LINE_COOKING_LONG_KIND);
    expect(long.map((r) => [r.dedupe_key, r.state])).toEqual([['line_cooking_long:N', 'open']]);
    expect(JSON.parse(long[0]!.details_json!)).toMatchObject({ station_name: 'Tandoor', lines: [{ name: 'Garlic Naan', quantity: 3, state: 'cooking' }] });
    for (const id of ['N', 'N-p2', 'N-p3']) fakeTap(hub.deps, 'done', id);
    await pass(started + 15 * MIN + 2 * TICK_MS);
    expect(rows(LINE_COOKING_LONG_KIND).map((r) => [r.state, r.close_reason])).toEqual([['closed', 'done']]);
  });

  // ⚠️ 03a v1.2.22 NS-2 (QA21-7): T5 + T6 joined — the notice names both tables, primary first ("T5 + T6 · Halwa Puri
  // · Handi · not started"; the lock line "T5 + T6 · Not started"), with one seating read for the dine-in lines raised
  it('[03a NS-2, QA21-7] a line of joined tables names all of them, primary first; one table keeps its name', async () => {
    append([anEngineConfigApplied({ payload: config() as unknown as Record<string, unknown> }), aBusinessDayOpened()]);
    const fake = fakeSlipReaders({ tables: { O1: { seating_id: 'S1', primary_table_id: '5', table_ids: ['6', '5'] } } });
    registerSlipReaders(fake.readers);
    const t0 = hub.clock.branchNow();
    fakeSubmit(hub.deps, { order_id: 'O1', order: { table_id: '5', table_key: 'dine_in:5' }, lines: [{ order_item_id: 'H', station_id: 'K', item: { cook_time_ms: 10 * MIN, name: 'Halwa Puri' } }] });
    fakeSubmit(hub.deps, { order_id: 'O2', lines: [{ order_item_id: 'P', station_id: 'K', item: { cook_time_ms: 10 * MIN, name: 'Paye' } }] });
    await pass(t0 + TICK_MS);
    const fired = (hub.deps.state.get() as EngineState).lines.H!.fired_at!;
    await pass(fired + NOT_STARTED_AFTER_MS);
    await pass(fired + NOT_STARTED_AFTER_MS + TICK_MS);
    const raised = rows();
    expect(raised.map((r) => r.dedupe_key)).toEqual(['line_not_started:H', 'line_not_started:P']);
    expect(JSON.parse(raised[0]!.details_json!)).toMatchObject({ identifier: 'T5 + T6', station_name: 'Karahi', lines: [{ name: 'Halwa Puri', quantity: 1 }] });
    expect(JSON.parse(raised[1]!.details_json!)).toMatchObject({ identifier: 'T12', lines: [{ name: 'Paye' }] });
    expect(fake.calls.currentTableOf).toEqual([['O1', 'O2']]);
  });

  // ⚠️ 08e QA P9-65: day close expires the notices and the next pass raises them again; from then on a token of that day is
  // an earlier day's, and today's Token 1 may stand beside it
  it('[03b v1.0.54 TR-1; QA P9-65] a carried token names its day in the not-started notices: raised right after the close, still so on the next day; the new day\'s token names none', async () => {
    const start = () => {
      const day = openDay(hub);
      const cfg = (hub.deps.state.get() as EngineState).config!;
      append([anEngineConfigApplied({ payload: { ...cfg, stations: cfg.stations.map((x) => ({ ...x, completion_mode: 'two_tap', point_id: 'P1' })) } as unknown as Record<string, unknown> })]);
      return day;
    };
    const day = start();
    appendOrder(hub, { order_type: 'takeaway', order_id: 'OLD', lines: [{ order_item_id: 'OLD1', item_id: FX.naan }] });
    const late = async () => {
      const at = hub.clock.branchNow();
      await pass(at + TICK_MS); // fired
      await pass(at + 40 * MIN);
      await pass(at + 40 * MIN + TICK_MS);
    };
    const open = () => [...rows(), ...rows(STATION_NOT_STARTED_KIND)].filter((r) => r.state === 'open').map((r) => JSON.parse(r.details_json!) as { identifier?: string; lines: Array<{ name: string }> });
    const [, m, d] = day.business_date.split('-').map(Number) as [number, number, number];
    const dated = `#1 ${d} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]}`;
    await late();
    expect(open().map((x) => x.identifier ?? x.lines[0]!.name)).toEqual(['#1', expect.stringMatching(/^#1 · /)]);

    hub.deps.writer.run((tx) => tx.append([draftOf({ stream_type: 'hub', stream_id: 'branch-1', event_type: 'BusinessDayClosed', schema_version: 1, payload: {} } as Parameters<typeof draftOf>[0], hub.clock.branchNow())]));
    await late();
    const named = [dated, expect.stringMatching(new RegExp(`^${dated} · `))];
    expect(open().map((x) => x.identifier ?? x.lines[0]!.name), 'after the close').toEqual(named);
    start();
    await late();
    expect(open().map((x) => x.identifier ?? x.lines[0]!.name), 'on the next day').toEqual(named);
    appendOrder(hub, { order_type: 'takeaway', order_id: 'NEW', lines: [{ order_item_id: 'NEW1', item_id: FX.naan }] });
    appendOrder(hub, { order_type: 'takeaway', order_id: 'ADD', adds_to_order_id: 'OLD', lines: [{ order_item_id: 'ADD1', item_id: FX.naan }] });
    await late();
    const all = open().flatMap((x) => (x.identifier === undefined ? x.lines.map((l) => l.name.split(' · ')[0]!) : [x.identifier]));
    const fresh = `#${hub.deps.db.prepare("SELECT token FROM orders WHERE order_id = 'NEW'").pluck().get() as number}`;
    expect(all.filter((x) => x === fresh).length, 'the new token: its line and the station notice, no day').toBe(2);
    expect(all.filter((x) => x === dated).length, 'the carried one and its addition').toBe(4);
  });
});
