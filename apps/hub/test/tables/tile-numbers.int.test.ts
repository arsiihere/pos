import { slipGroupsAt, type EngineState } from '@pos/engine';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { currentDirectory } from '../../src/auth/guards';
import { readyTileMarks } from '../../src/kds/ready-tile-marks';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { tableMapBody, tablesCatchUpPart, type MapTile } from '../../src/tables/queries';
import { isRunningLate, lateMinutes } from '@pos/domain';
import { tileLateMinutes } from '../../src/tables/tile-times';
import { registerTileMarks, resetTileMarks } from '../../src/tables/tile-marks';
import { statementCounter } from '../helpers/statement-counter';
import { createTestHub, type TestHub } from '../helpers/test-hub';
import { FX, append, appendOrder, fireLines, openDay, openSeating, pairKds, removeLine, serveLines, signInCook, voidLine } from '../kds/fixtures';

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
const nums = (t: MapTile) => ({ next_promise_ms: t.next_promise_ms, ready_lines: t.ready_lines, late_min: t.late_min, held_orders: t.held_orders });

function order(seating_id: string, ids: string[], o: { held?: boolean } = {}): string {
  return appendOrder(hub, { order_type: 'dine_in', seating_id, lines: ids.map((order_item_id) => ({ order_item_id, item_id: FX.naan })), ...(o.held === true ? { held: true } : {}) }).order_id;
}
const promiseOf = (order_id: string): number => engine().orders[order_id]!.promise_ms;
/** the engine's projected land of the order's in-flight lines now (03a §3.8 estimate, the read-only oracle) */
const landOf = (order_id: string): number => {
  const now = hub.clock.branchNow();
  const est = Math.max(...slipGroupsAt(engine(), engine().orders[order_id]!.table_key, now).filter((g) => g.order_id === order_id).map((g) => g.in_flight_estimate));
  return Number.isFinite(est) ? Math.max(est, now) : est; // not landed yet: never before now
};
/** owner ruling 03a v1.2.17 L-2 / L-6: minutes = the shared `lateMinutes(projected land, P)` (whole minutes, rounded up) */
const lateOf = (order_id: string): number => lateMinutes(landOf(order_id), promiseOf(order_id));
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

describe('[02a v1.1.14 §6.17 DN-3] tile numbers', () => {
  it('[02a #76] next_promise_ms = earliest promise of the live, not-held, not fully served orders; a held round is ignored; a free tile null', () => {
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    const first = order('SEAT1', ['A1']);
    hub.clock.advance(5 * MIN);
    const second = order('SEAT1', ['B1']);
    order('SEAT1', ['H1'], { held: true });
    expect(promiseOf(first)).toBeLessThan(promiseOf(second));
    expect(tileOf(FX.table).next_promise_ms).toBe(promiseOf(first));
    // the first round served → the next live one
    serveLines(hub, first, ['A1']);
    expect(tileOf(FX.table).next_promise_ms).toBe(promiseOf(second));
    // only the held round left → null
    serveLines(hub, second, ['B1']);
    expect(tileOf(FX.table).next_promise_ms).toBeNull();
    // a free tile
    expect(nums(tileOf(FX.zoneTable))).toEqual({ next_promise_ms: null, ready_lines: 0, late_min: null, held_orders: 0 });
  });

  it('[02a #77] [03b DN-K1] ready_lines counts unserved lines in an open Ready; after MarkServed → 0; a card not Ready → not counted; KQ2-2 a done line goes while another cooks', async () => {
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    openSeating(hub, { table_id: FX.zoneTable, seating_id: 'SEAT2' });
    const a = order('SEAT1', ['A1', 'A2', 'A3']);
    const b = order('SEAT2', ['B1', 'B2']);
    fireLines(hub, FX.station, ['A1', 'A2', 'A3']);
    fireLines(hub, engine().lines.B1!.station_id, ['B1', 'B2']); // a zone table's naan goes to its zone station
    startAndDone(a, ['A1', 'A2', 'A3']);
    // done at the station but not marked Ready at the Pass → not counted (ready counts only lines at the pass)
    expect(tileOf(FX.table).ready_lines).toBe(0);
    expect(await ready(a)).toBe(200);
    expect(tileOf(FX.table).ready_lines).toBe(3);
    // a card with only a fired line not done is never Ready → 409, nothing counted
    startAndDone(b, ['B1'], false);
    expect(await ready(b)).toBe(409);
    expect(tileOf(FX.zoneTable).ready_lines).toBe(0);
    // ⚠️ 03b v1.0.26 KQ2-2 (QA2 D2-4): the Pass hands over what is done (was: one fired line not done refused it all)
    append(hub, [{ stream_type: 'order', stream_id: b, event_type: 'ItemDone', payload: { order_item_id: 'B1', done_at: hub.clock.branchNow() + 1_000, source: 'tap' } }]);
    expect(await ready(b)).toBe(200);
    expect(tileOf(FX.zoneTable).ready_lines).toBe(1);
    // served → 0
    serveLines(hub, a, ['A1', 'A2', 'A3']);
    expect(tileOf(FX.table).ready_lines).toBe(0);
  });

  it('[03b v1.0.26 KQ2-5] ready_units = the live units (units − removed − voided) of the seating\'s lines in an open Ready, beside ready_lines; the reader answers both', async () => {
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    const a = appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT1', lines: [{ order_item_id: 'A1', item_id: FX.naan, quantity: 4 }, { order_item_id: 'A2', item_id: FX.naan, quantity: 3 }] }).order_id;
    fireLines(hub, FX.station, ['A1', 'A2']);
    startAndDone(a, ['A1', 'A2']);
    removeLine(hub, a, 'A1', 1);
    voidLine(hub, a, 'A2', 1);
    expect(tileOf(FX.table).ready_units).toBe(0);
    expect(await ready(a)).toBe(200);
    expect([tileOf(FX.table).ready_lines, tileOf(FX.table).ready_units]).toEqual([2, 5]);
    expect(readyTileMarks(hub.deps.db, ['SEAT1']).get('SEAT1')).toMatchObject({ ready_lines: 2, ready_units: 5 });
    serveLines(hub, a, ['A1', 'A2']);
    expect([tileOf(FX.table).ready_lines, tileOf(FX.table).ready_units]).toEqual([0, 0]);
  });

  it('[02a #78; ruling 03a v1.2.17] late_min: only an in-flight line can be late; unfired (planned or held) and done lines never; minutes = projected land − promise; same for every reader', () => {
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    const planned = order('SEAT1', ['P1']);
    order('SEAT1', ['H1'], { held: true });
    hub.clock.advance(promiseOf(planned) - hub.clock.branchNow() + 10 * MIN);
    // unfired planned + held lines, 10 min past the promise → never late
    expect(tileOf(FX.table).late_min).toBeNull();
    // fired, not started → in flight → late; whole minutes its projected land is past the promise P (never T)
    fireLines(hub, FX.station, ['P1'], 'scheduled');
    const late = tileOf(FX.table).late_min;
    expect(late).toBe(lateOf(planned));
    expect(late).toBeGreaterThanOrEqual(10);
    // the same number for the holder and for anyone else
    expect(tileOf(FX.table, map('S_OTHER')).late_min).toBe(late);
    // COOKING still late; an overrun (past its own estimate) lands now at the earliest, so its minutes keep growing
    startAndDone(planned, ['P1'], false);
    expect(tileOf(FX.table).late_min).not.toBeNull();
    hub.clock.advance(30 * MIN);
    expect(tileOf(FX.table).late_min).toBe(lateMinutes(hub.clock.branchNow(), promiseOf(planned)));
    // done → not late
    append(hub, [{ stream_type: 'order', stream_id: planned, event_type: 'ItemDone', payload: { order_item_id: 'P1', done_at: hub.clock.branchNow() + 1_000, source: 'tap' } }]);
    expect(tileOf(FX.table).late_min).toBeNull();
  });

  it('[02a #78; ruling 03a v1.2.17] late_min: a fired line projected to land inside its promise → null; projected past P → late even before P comes; a weight-pending line never', () => {
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    const o = order('SEAT1', ['L1']);
    // fired at once: it lands about at the target T, which is before the promise P → not late, before or after T
    fireLines(hub, FX.station, ['L1']);
    expect(landOf(o)).toBeLessThanOrEqual(promiseOf(o));
    expect(tileOf(FX.table).late_min).toBeNull();
    // a second round fired only a minute before its promise: its land is already past P → late now, P not yet come
    const o2 = order('SEAT1', ['L2']);
    hub.clock.advance(promiseOf(o2) - hub.clock.branchNow() - MIN);
    fireLines(hub, FX.station, ['L2']);
    expect(hub.clock.branchNow()).toBeLessThan(promiseOf(o2));
    expect(landOf(o2)).toBeGreaterThan(promiseOf(o2));
    expect(tileOf(FX.table).late_min).toBe(Math.max(lateOf(o2), (landOf(o) > promiseOf(o) ? lateOf(o) : 0)));
    expect(tileOf(FX.table).late_min).toBeGreaterThanOrEqual(1);
    // the engine's weight flag (EQ1-8) on every line: never late
    const s = engine();
    const lines = { ...s.lines };
    for (const id of ['L1', 'L2']) lines[id] = { ...lines[id]!, weight_pending: true as const };
    const body = tableMapBody(hub.deps.db, { staffId: null, deviceId: null }, { asOfSeq: 0, directory: currentDirectory(hub.app), engine: { state: { ...s, lines } as EngineState, now: hub.clock.branchNow() } });
    expect(tileOf(FX.table, body).late_min).toBeNull();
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

  it('[02a #81] catch-up `tables` carries the same four fields as the query', () => {
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    const o = order('SEAT1', ['A1']);
    order('SEAT1', ['H1'], { held: true });
    fireLines(hub, FX.station, ['A1']);
    hub.clock.advance(promiseOf(o) - hub.clock.branchNow() + 3 * MIN);
    const part = tablesCatchUpPart(hub.app, hub.clock).build(hub.deps.db, engine(), { kind: 'staff', staffId: 'S_WAIT', deviceId: 'D1', deviceType: 'tablet', asOfSeq: 7 } as never) as ReturnType<typeof map>;
    const fromPart = nums(tileOf(FX.table, part));
    expect(fromPart).toEqual(nums(tileOf(FX.table)));
    expect(fromPart).toMatchObject({ next_promise_ms: promiseOf(o), late_min: lateOf(o), held_orders: 1, ready_lines: 0 });
    expect(fromPart.late_min).toBeGreaterThanOrEqual(3);
  });
});

describe('[03a v1.2.17 L-6] tileLateMinutes — the tile reads the shared @pos/domain isRunningLate / lateMinutes (one rule)', () => {
  it('late = projected land past P (screen threshold 0); minutes = lateMinutes(land, P), rounded up; on time, no P or no land → null', () => {
    const P = 1_000_000;
    expect(tileLateMinutes(P + 6 * MIN + 59_000, P)).toBe(lateMinutes(P + 6 * MIN + 59_000, P));
    expect(tileLateMinutes(P + 6 * MIN + 59_000, P)).toBe(7); // was 6 under the temporary floor helper
    expect(tileLateMinutes(P + 6 * MIN, P)).toBe(6);
    expect(tileLateMinutes(P + 1, P)).toBe(1);
    expect(tileLateMinutes(P, P)).toBeNull();
    expect(tileLateMinutes(P - MIN, P)).toBeNull();
    expect(tileLateMinutes(P + 10 * MIN, null)).toBeNull();
    expect(tileLateMinutes(Number.NEGATIVE_INFINITY, P)).toBeNull();
    expect(tileLateMinutes(Number.POSITIVE_INFINITY, P)).toBeNull();
    // the tile's late is the screen form of the shared rule (threshold 0)
    for (const land of [P - 1, P, P + 1, P + 3 * MIN]) {
      expect(tileLateMinutes(land, P) !== null).toBe(isRunningLate({ in_flight: true, promise_ms: P, projected_land_ms: land, threshold_ms: 0 }));
    }
  });
});
