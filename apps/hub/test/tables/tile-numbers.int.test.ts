import type { EngineState } from '@pos/engine';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { currentDirectory } from '../../src/auth/guards';
import { readyTileMarks } from '../../src/kds/ready-tile-marks';
import { currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { pointOfLine } from '../../src/kds/details';
import { tableMapBody, tablesCatchUpPart, type MapTile } from '../../src/tables/queries';
import { seatingOrdersBody } from '../../src/orders/queries/seating-orders';
import { lateMinutes } from '@pos/domain';
import { registerTileMarks, resetTileMarks } from '../../src/tables/tile-marks';
import { statementCounter } from '../helpers/statement-counter';
import { createTestHub, openSession, type TestHub } from '../helpers/test-hub';
import { COOK, FX, append, appendOrder, fireLines, openDay, openSeating, pairDevice, pairKds, removeLine, serveLines, signInCook, voidLine } from '../kds/fixtures';

// ⚠️ 02a v1.1.14 §6.17 (owner 2026-11-30 DINE, DN-3 / DN-G3): the tile's four numbers — `next_promise_ms` and `late_min`
// from engine memory, `held_orders` in statement 3, `ready_lines` through 03b v1.0.24's tile-mark reader (DN-K). Tests
// #76 – #81, 03b DN-K1 / DN-K2, and the lane's edge cases (a held round never makes a tile late; ready counts only
// lines at the Pass). Real events through the writer (kds / orders fixtures).

let hub: TestHub;
const POINT = 'P1';
const MIN = 60_000;
const engine = (): EngineState => hub.deps.state.get() as EngineState;

beforeEach(async () => {
  hub = await createTestHub({ provisioned: true });
  openDay(hub);
  pairKds(hub, { stationId: FX.station }); // S1 has a screen: never counter-only (03a EQ1-7), so a fired line stays in flight
});

afterEach(async () => {
  swapBranchConfig(null);
  await hub.close();
});

function map(staffId: string | null = 'S_WAIT', withEngine = true) {
  return tableMapBody(
    hub.deps.db,
    { staffId, deviceId: null },
    { asOfSeq: 0, directory: currentDirectory(hub.app), ...(withEngine ? { engine: { state: engine(), now: hub.clock.branchNow() } } : {}) },
  );
}
function tileOf(table_id: string, body = map()): MapTile {
  for (const f of body.floors) for (const z of f.zones) for (const t of z.tables) if (t.table_id === table_id) return t;
  throw new Error(`no tile ${table_id}`);
}
const nums = (t: MapTile) => ({ next_promise_ms: t.next_promise_ms, ready_lines: t.ready_lines, late_min: t.late_min, late_promise_ms: t.late_promise_ms, held_orders: t.held_orders, late_dishes: t.late_dishes, late_queue_ms: t.late_queue_ms });

function order(seating_id: string, ids: string[], o: { held?: boolean } = {}): string {
  return appendOrder(hub, { order_type: 'dine_in', seating_id, lines: ids.map((order_item_id) => ({ order_item_id, item_id: FX.naan })), ...(o.held === true ? { held: true } : {}) }).order_id;
}
const promiseOf = (order_id: string): number => engine().orders[order_id]!.promise_ms;
function startAndDone(order_id: string, ids: string[], done = true): void {
  const on = (event_type: string, at: string) => ids.map((order_item_id) => ({ stream_type: 'order' as const, stream_id: order_id, event_type, payload: { order_item_id, [at]: hub.clock.branchNow() + 1_000, source: 'tap' } }));
  append(hub, on('ItemStarted', 'started_at'));
  if (done) append(hub, on('ItemDone', 'done_at'));
}
async function ready(order_id: string): Promise<number> {
  const c = await signInCook(hub, { pointId: POINT });
  const res = await hub.app.inject({
    method: 'POST',
    url: '/commands/mark-ready-to-serve',
    headers: { authorization: `Bearer ${c.token}`, 'x-session-token': c.sessionToken },
    payload: {
      command_id: `cmd-${order_id}-${hub.clock.branchNow()}`,
      tenant_id: 'tenant-a',
      branch_id: 'branch-1',
      command_type: 'MarkReadyToServe',
      payload: { order_id, point_id: POINT },
      occurred_at: hub.clock.branchNow(),
      actor_id: 'S_COOK',
      device_id: c.deviceId,
    },
  });
  return res.statusCode;
}

/** 03b §3.5 Handover through the real route: the Pass hands the order's done lines to S_OWNER (signed in, B4-3). */
async function handover(order_id: string): Promise<void> {
  const c = await signInCook(hub, { pointId: POINT });
  openSession(hub, { kind: 'staff', staffId: 'S_OWNER', deviceId: pairDevice(hub, { type: 'tablet' }).deviceId });
  const res = await hub.app.inject({
    method: 'POST',
    url: '/commands/handover',
    headers: { authorization: `Bearer ${c.token}`, 'x-session-token': c.sessionToken },
    payload: {
      command_id: `cmd-h-${order_id}-${hub.clock.branchNow()}`,
      tenant_id: 'tenant-a',
      branch_id: 'branch-1',
      command_type: 'Handover',
      payload: { order_id, point_id: POINT, receiver_staff_id: 'S_OWNER' },
      occurred_at: hub.clock.branchNow(),
      actor_id: COOK.staff,
      device_id: c.deviceId,
    },
  });
  expect(res.statusCode, res.body).toBe(200);
}

describe('[02a v1.1.14 §6.17 DN-3] tile numbers', () => {
  // ⚠️ 02a v1.1.29 DN-87 (QA21-14 MINOR): the earliest promise still owed (was DN-34's latest: T1's second round moved the tile to 12:07)
  it('[02a #76; 02a v1.1.29 DN-87, QA21-14] next_promise_ms = nextFoodAt: the EARLIEST promise of the live, not-held rounds with food still to cook; a done round is no longer owed; a held round is ignored; a free tile null', () => {
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    const first = order('SEAT1', ['A1']);
    hub.clock.advance(5 * MIN);
    const second = order('SEAT1', ['B1']);
    order('SEAT1', ['H1'], { held: true });
    expect(promiseOf(first)).toBeLessThan(promiseOf(second));
    // QA21-14: a second round never moves the time later while the first is still owed
    expect(tileOf(FX.table).next_promise_ms).toBe(promiseOf(first));
    // the first round cooked (done, at the Pass): no longer owed → the second's promise
    fireLines(hub, FX.station, ['A1']);
    startAndDone(first, ['A1']);
    expect(tileOf(FX.table).next_promise_ms).toBe(promiseOf(second));
    serveLines(hub, first, ['A1']);
    serveLines(hub, second, ['B1']);
    // only the held round left → null
    expect(tileOf(FX.table).next_promise_ms).toBeNull();
    // a free tile
    expect(nums(tileOf(FX.zoneTable))).toEqual({ next_promise_ms: null, ready_lines: 0, late_min: null, late_promise_ms: null, held_orders: 0, late_dishes: [], late_queue_ms: null });
  });

  it('[02a v1.1.29 DN-87, QA21-14] a paid round still cooking is still owed after "Start a new bill" (the earliest of both bills)', () => {
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    const paid = order('SEAT1', ['A1']);
    hub.deps.db.prepare('UPDATE orders SET billed_at = ? WHERE order_id = ?').run(hub.clock.branchNow(), paid);
    hub.clock.advance(5 * MIN);
    const second = order('SEAT1', ['B1']);
    expect(tileOf(FX.table).next_promise_ms).toBe(Math.min(promiseOf(paid), promiseOf(second)));
  });

  // ⚠️ 02a v1.1.32 DN-98 (QA24-4 MINOR): changes #77 — a dish done at the Pass counts, "Ready to serve" tapped or not (was:
  // only lines in an open Ready; T1's done karahi read "Cooking · 6 min" beside the sheet's "Ready at the Pass")
  it('[02a #77; 02a v1.1.32 DN-98, QA24-4] ready_lines counts the unserved lines done at the Pass, Ready tapped or not; a fired line not done → not counted; served → 0', async () => {
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    openSeating(hub, { table_id: FX.zoneTable, seating_id: 'SEAT2' });
    const a = order('SEAT1', ['A1', 'A2', 'A3']);
    const b = order('SEAT2', ['B1', 'B2']);
    fireLines(hub, FX.station, ['A1', 'A2', 'A3']);
    fireLines(hub, engine().lines.B1!.station_id, ['B1', 'B2']); // a zone table's naan goes to its zone station
    expect(tileOf(FX.table).ready_lines).toBe(0);
    startAndDone(a, ['A1', 'A2', 'A3']);
    // QA24-4: done at the station, the Pass has not tapped Ready → already at the Pass, counted
    expect(tileOf(FX.table).ready_lines).toBe(3);
    expect(await ready(a)).toBe(200);
    expect(tileOf(FX.table).ready_lines).toBe(3);
    // a started line is not done → not counted
    startAndDone(b, ['B1'], false);
    expect(tileOf(FX.zoneTable).ready_lines).toBe(0);
    append(hub, [{ stream_type: 'order', stream_id: b, event_type: 'ItemDone', payload: { order_item_id: 'B1', done_at: hub.clock.branchNow() + 1_000, source: 'tap' } }]);
    expect(tileOf(FX.zoneTable).ready_lines).toBe(1);
    // served → 0
    serveLines(hub, a, ['A1', 'A2', 'A3']);
    expect(tileOf(FX.table).ready_lines).toBe(0);
  });

  it('[03b v1.0.26 KQ2-5; 02a v1.1.32 DN-98] ready_units = the live units (units − removed − voided) of the seating\'s lines done at the Pass, beside ready_lines; 03b\'s reader no longer answers them', async () => {
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    const a = appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT1', lines: [{ order_item_id: 'A1', item_id: FX.naan, quantity: 4 }, { order_item_id: 'A2', item_id: FX.naan, quantity: 3 }] }).order_id;
    fireLines(hub, FX.station, ['A1', 'A2']);
    startAndDone(a, ['A1', 'A2']);
    removeLine(hub, a, 'A1', 1);
    voidLine(hub, a, 'A2', 1);
    expect([tileOf(FX.table).ready_lines, tileOf(FX.table).ready_units]).toEqual([2, 5]);
    expect(await ready(a)).toBe(200);
    expect([tileOf(FX.table).ready_lines, tileOf(FX.table).ready_units]).toEqual([2, 5]);
    expect(readyTileMarks(hub.deps.db, ['SEAT1']).get('SEAT1')).toBeUndefined(); // nothing handed over: no mark
    serveLines(hub, a, ['A1', 'A2']);
    expect([tileOf(FX.table).ready_lines, tileOf(FX.table).ready_units]).toEqual([0, 0]);
  });

  /** ⚠️ 03b v1.0.55 KR4-3: the fixture naan (5 minutes): due at its fire + preparation + time, late from 2 minutes past it */
  const dueOf = (id: string): number => {
    const l = engine().lines[id]!;
    return (l.started_at ?? l.fired_at! + l.prep_ms) + l.cook_ms;
  };

  it('[02a #78; ⚠️ 03b v1.0.55 KR4-2] late_min: a dish on the fire by its own time; a passed promise only while a dish waits to be fired; held and done lines never; same for every reader', () => {
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    const planned = order('SEAT1', ['P1']);
    order('SEAT1', ['H1'], { held: true });
    const P = promiseOf(planned);
    hub.clock.advance(P - hub.clock.branchNow());
    expect(tileOf(FX.table).late_min).toBeNull();
    hub.clock.advance(10 * MIN);
    // the dish still waits to be fired: the promise counts (was: never late before its fire)
    expect(tileOf(FX.table)).toMatchObject({ late_min: 10, late_dishes: [], late_queue_ms: P });
    // fired: it speaks for itself, by its own time — not late yet, although the promise is long past
    fireLines(hub, FX.station, ['P1'], 'scheduled');
    const due = dueOf('P1');
    expect(tileOf(FX.table)).toMatchObject({ late_min: null, late_queue_ms: null, late_dishes: [{ order_item_id: 'P1', name: 'Naan', due_ms: due, orange_ms: due + 2 * MIN }] });
    hub.clock.advance(due + 2 * MIN - hub.clock.branchNow());
    expect(tileOf(FX.table).late_min).toBe(2);
    // the same number for the holder and for anyone else
    expect(tileOf(FX.table, map('S_OTHER')).late_min).toBe(2);
    // Start pressed: counted from the Start
    startAndDone(planned, ['P1'], false);
    expect(tileOf(FX.table).late_min).toBeNull();
    hub.clock.advance(30 * MIN);
    expect(tileOf(FX.table).late_min).toBe(lateMinutes(hub.clock.branchNow(), dueOf('P1')));
    // done → not late
    append(hub, [{ stream_type: 'order', stream_id: planned, event_type: 'ItemDone', payload: { order_item_id: 'P1', done_at: hub.clock.branchNow() + 1_000, source: 'tap' } }]);
    expect(tileOf(FX.table)).toMatchObject({ late_min: null, late_promise_ms: null, late_dishes: [], late_queue_ms: null });
  });

  it('[02a #78; ⚠️ 03b v1.0.55 KR4-2] late_min is the latest dish of every round; a weight-pending line never', () => {
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    order('SEAT1', ['L1']);
    fireLines(hub, FX.station, ['L1']);
    hub.clock.advance(3 * MIN);
    order('SEAT1', ['L2']);
    fireLines(hub, FX.station, ['L2']);
    hub.clock.advance(dueOf('L2') + 4 * MIN - hub.clock.branchNow());
    expect(tileOf(FX.table).late_dishes.map((d) => d.order_item_id)).toEqual(['L1', 'L2']);
    const latest = lateMinutes(hub.clock.branchNow(), dueOf('L1'));
    expect(latest).toBeGreaterThan(lateMinutes(hub.clock.branchNow(), dueOf('L2')));
    expect(tileOf(FX.table).late_min).toBe(latest);
    // the engine's weight flag (EQ1-8) on every line: never late
    const s = engine();
    const lines = { ...s.lines };
    for (const id of ['L1', 'L2']) lines[id] = { ...lines[id]!, weight_pending: true as const };
    const body = tableMapBody(hub.deps.db, { staffId: null, deviceId: null }, { asOfSeq: 0, directory: currentDirectory(hub.app), engine: { state: { ...s, lines } as EngineState, now: hub.clock.branchNow() } });
    expect(tileOf(FX.table, body)).toMatchObject({ late_min: null, late_promise_ms: null, late_dishes: [], late_queue_ms: null });
  });

  it('[02a #79] held_orders = live orders with orders.held = 1; after SendHeldOrder (HeldOrderSent) → 0; a billed (Paid-fired) held round → 0', () => {
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    order('SEAT1', ['A1']);
    const h = order('SEAT1', ['H1'], { held: true });
    const h2 = order('SEAT1', ['H2'], { held: true });
    expect(tileOf(FX.table).held_orders).toBe(2);
    append(hub, [{ stream_type: 'order', stream_id: h, event_type: 'HeldOrderSent', payload: { order_id: h } }]);
    expect(tileOf(FX.table).held_orders).toBe(1);
    // 05 S6: Paid fires the held round and bills it; the flag stays, read as not held once billed (02b S6b)
    hub.deps.db.prepare('UPDATE orders SET billed_at = ? WHERE order_id = ?').run(hub.clock.branchNow(), h2);
    expect(tileOf(FX.table).held_orders).toBe(0);
  });

  // ⚠️ 02a v1.1.35 DN-105 / 03b v1.0.48 KQ28-1 (owner ruling 11, QA27 #48): a counter line waits at the Pass like any
  // dish and goes out with the hand-over — "Food ready" at the Pass, then "With you", then served (was DN-52 / DN-57)
  it('[02a v1.1.35 DN-105; 03b v1.0.48 KQ28-1, QA27 #48] a dine-in "Ready at once" line done at its fire has its Pass point: ready_lines / ready_units count it, counter_ready_units 0; Ready + Hand over → handed (With you); served → 0; a takeaway counter line keeps its point', async () => {
    registerTileMarks(readyTileMarks);
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    const a = order('SEAT1', ['C1']);
    const t = appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'TK1', item_id: FX.naan }] }).order_id;
    const e = currentConfigEntry()!;
    swapBranchConfig({ ...e, config: { ...e.config, stations: e.config.stations.map((s) => (s.station_id === FX.station ? { ...s, is_counter: true } : s)) } });
    fireLines(hub, FX.station, ['C1', 'TK1']);
    startAndDone(a, ['C1']);
    startAndDone(t, ['TK1']);
    expect(pointOfLine(engine(), 'C1')).toBe(POINT);
    expect(pointOfLine(engine(), 'TK1')).toBe(POINT);
    expect(tileOf(FX.table)).toMatchObject({ ready_lines: 1, ready_units: 1, counter_ready_units: 0, counter_item_ids: [] });
    expect(await ready(a)).toBe(200);
    await handover(a);
    expect(tileOf(FX.table)).toMatchObject({ ready_lines: 0, ready_units: 0, handed_units: 1, handed_item_ids: ['C1'], counter_ready_units: 0 });
    serveLines(hub, a, ['C1']);
    expect(tileOf(FX.table)).toMatchObject({ ready_lines: 0, ready_units: 0, handed_units: 0, counter_ready_units: 0 });
  });

  it('[02a #80] [03b DN-K2] statements: 3 with no registration; + 1 per registered reader (the 03b reader is 1 for 80 seatings); held_orders adds none', () => {
    for (let i = 0; i < 80; i += 1) {
      openSeating(hub, { table_id: `X${i}`, seating_id: `SX${i}` });
      order(`SX${i}`, [`X${i}-1`]);
    }
    resetTileMarks();
    const counter = statementCounter(hub.deps.db);
    map();
    expect(counter.count).toBe(3);
    registerTileMarks(readyTileMarks);
    const before = counter.count;
    map();
    expect(counter.count - before).toBe(4);
    const r = counter.count;
    readyTileMarks(hub.deps.db, Array.from({ length: 80 }, (_, i) => `SX${i}`));
    expect(counter.count - r).toBe(1);
  });

  it('[02a #81] catch-up `tables` carries the same fields as the query (⚠️ 02a v1.1.17 DN-35: + late_promise_ms)', () => {
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    const o = order('SEAT1', ['A1']);
    order('SEAT1', ['H1'], { held: true });
    fireLines(hub, FX.station, ['A1']);
    hub.clock.advance(promiseOf(o) - hub.clock.branchNow() + 3 * MIN);
    const part = tablesCatchUpPart(hub.app, hub.clock).build(hub.deps.db, engine(), { kind: 'staff', staffId: 'S_WAIT', deviceId: 'D1', deviceType: 'tablet', asOfSeq: 7 } as never) as ReturnType<typeof map>;
    const fromPart = nums(tileOf(FX.table, part));
    expect(fromPart).toEqual(nums(tileOf(FX.table)));
    expect(fromPart).toMatchObject({ next_promise_ms: promiseOf(o), late_min: lateMinutes(hub.clock.branchNow(), dueOf('A1')), late_promise_ms: promiseOf(o), held_orders: 1, ready_lines: 0 });
    expect(fromPart.late_min).toBe(6); // ⚠️ 03b v1.0.55 KR4-2: past the dish's own time (was 3, past the promise)
  });

  // ⚠️ 02a v1.1.29 DN-86 (QA21-4 MAJOR): food the Pass handed over is "With you", never Food ready, never cooking
  it('[02a v1.1.29 DN-86, QA21-4] handed_units = units handed over at the Pass and not served (out of ready_units); cooking_rounds = rounds with food still to cook; served → 0', async () => {
    registerTileMarks(readyTileMarks);
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    const first = appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT1', lines: [{ order_item_id: 'A1', item_id: FX.naan, quantity: 2 }, { order_item_id: 'A2', item_id: FX.naan }] }).order_id;
    hub.clock.advance(5 * MIN);
    order('SEAT1', ['B1']);
    fireLines(hub, FX.station, ['A1', 'A2']);
    expect(tileOf(FX.table)).toMatchObject({ handed_units: 0, cooking_rounds: 2 });
    startAndDone(first, ['A1', 'A2']);
    expect(await ready(first)).toBe(200);
    expect(tileOf(FX.table)).toMatchObject({ ready_units: 3, handed_units: 0, cooking_rounds: 1 });
    await handover(first);
    // T1: the first round left the Pass while the second still cooks
    expect(tileOf(FX.table)).toMatchObject({ ready_lines: 0, ready_units: 0, handed_units: 3, cooking_rounds: 1 });
    expect(readyTileMarks(hub.deps.db, ['SEAT1']).get('SEAT1')).toMatchObject({ handed_units: 3 });
    serveLines(hub, first, ['A1', 'A2']);
    expect(tileOf(FX.table)).toMatchObject({ handed_units: 0, cooking_rounds: 1 });
    // a free tile
    expect(tileOf(FX.zoneTable)).toMatchObject({ handed_units: 0, cooking_rounds: 0 });
  });

  // ⚠️ 02a v1.1.31 DN-94 / 03b v1.0.40 KQ23-1 (QA23-1 MAJOR): the tile names WHICH lines the Pass handed over and which
  // are the counter's, so the sheet's "With you" / "Served all" take exactly those (never every done line)
  it('[02a v1.1.31 DN-94, 03b v1.0.40 KQ23-1, QA23-1] handed_item_ids = the lines handed over, not served (round 2 done at the Pass is not in it); counter_item_ids = the counter\'s done lines; same statement count', async () => {
    registerTileMarks(readyTileMarks);
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    const first = appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT1', lines: [{ order_item_id: 'A1', item_id: FX.naan, quantity: 2 }, { order_item_id: 'A2', item_id: FX.naan }] }).order_id;
    hub.clock.advance(5 * MIN);
    const second = order('SEAT1', ['B1']);
    fireLines(hub, FX.station, ['A1', 'A2', 'B1']);
    startAndDone(first, ['A1', 'A2']);
    startAndDone(second, ['B1']);
    expect(tileOf(FX.table)).toMatchObject({ handed_item_ids: [], counter_item_ids: [] });
    expect(await ready(first)).toBe(200);
    await handover(first);
    // T2: round 1 handed over, round 2 done and still at the Pass (its "Ready to serve" never tapped)
    const t = tileOf(FX.table);
    expect(t.handed_units).toBe(3);
    expect([...t.handed_item_ids].sort()).toEqual(['A1', 'A2']);
    expect(t.counter_item_ids).toEqual([]);
    serveLines(hub, first, ['A1']);
    expect(tileOf(FX.table)).toMatchObject({ handed_item_ids: ['A2'], handed_units: 1 });
    expect(tileOf(FX.zoneTable)).toMatchObject({ handed_item_ids: [], counter_item_ids: [] });
  });

  // ⚠️ 02a v1.1.32 DN-98 (QA24-4 MINOR): "Food ready" = food done at the Pass, Ready tapped or not — the same lines the
  // sheet lists "Ready at the Pass" (02a DN-94 `serveWhere` = at_pass), so the tile never reads "Cooking" beside them
  it('[02a v1.1.32 DN-98, QA24-4] T1 23:37 / T3 23:57: round 1 handed over, round 2 done at the Pass (Ready never tapped) → ready_units = round 2, handed_units = round 1; served all → round 2 still Food ready; non-food, counter and handed lines never counted; ready_units = the sheet\'s at-Pass units', async () => {
    registerTileMarks(readyTileMarks);
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    const first = appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT1', lines: [{ order_item_id: 'A1', item_id: FX.naan, quantity: 6 }] }).order_id;
    fireLines(hub, FX.station, ['A1']);
    startAndDone(first, ['A1']);
    expect(await ready(first)).toBe(200);
    await handover(first);
    hub.clock.advance(5 * MIN);
    const second = appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT1', lines: [{ order_item_id: 'B1', item_id: FX.naan }, { order_item_id: 'W1', item_id: FX.ready }] }).order_id;
    fireLines(hub, FX.station, ['B1']);
    fireLines(hub, engine().lines.W1!.station_id, ['W1']);
    expect(tileOf(FX.table)).toMatchObject({ ready_units: 0, handed_units: 6, cooking_rounds: 1 });
    startAndDone(second, ['B1', 'W1']); // W1 (is_ready_item) is done too: never food, never counted
    // the karahi is done at the Pass: Food ready (1), never cooking; round 1 is still With you (6)
    const atPass = (): number => {
      const t = tileOf(FX.table);
      const { orders } = seatingOrdersBody(hub.deps.db, engine(), currentDirectory(hub.app), 'SEAT1', hub.clock.branchNow(), { warn: () => undefined });
      return orders
        .filter((o) => o.held !== true)
        .flatMap((o) => o.lines)
        .filter((l) => l.is_food && l.stage === 'done' && !t.handed_item_ids.includes(l.order_item_id) && !t.counter_item_ids.includes(l.order_item_id))
        .reduce((n, l) => n + l.live_units, 0);
    };
    expect(tileOf(FX.table)).toMatchObject({ ready_lines: 1, ready_units: 1, handed_units: 6, cooking_rounds: 0 });
    expect(atPass()).toBe(1);
    // T1 23:37: Served all takes what the waiter has (round 1); the karahi still reads Food ready
    serveLines(hub, first, ['A1']);
    expect(tileOf(FX.table)).toMatchObject({ ready_lines: 1, ready_units: 1, handed_units: 0, cooking_rounds: 0 });
    expect(atPass()).toBe(tileOf(FX.table).ready_units);
    serveLines(hub, second, ['B1']);
    expect(tileOf(FX.table)).toMatchObject({ ready_lines: 0, ready_units: 0 });
    expect(atPass()).toBe(0);
  });

  it('[02a v1.1.35 DN-105, QA27 #48] a counter line is never named in counter_item_ids while it has a Pass point (the at-Pass list takes it); served → gone', () => {
    registerTileMarks(readyTileMarks);
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    const a = order('SEAT1', ['C1']);
    const e = currentConfigEntry()!;
    swapBranchConfig({ ...e, config: { ...e.config, stations: e.config.stations.map((s) => (s.station_id === FX.station ? { ...s, is_counter: true } : s)) } });
    fireLines(hub, FX.station, ['C1']);
    startAndDone(a, ['C1']);
    expect(tileOf(FX.table)).toMatchObject({ counter_ready_units: 0, counter_item_ids: [], ready_units: 1, handed_item_ids: [] });
    serveLines(hub, a, ['C1']);
    expect(tileOf(FX.table)).toMatchObject({ counter_ready_units: 0, counter_item_ids: [], ready_units: 0 });
  });
});
