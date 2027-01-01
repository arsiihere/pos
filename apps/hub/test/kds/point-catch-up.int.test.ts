import type { EngineState } from '@pos/engine';
import { WsPointLines, type BranchConfig } from '@pos/events';
import type Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { readOnlyDb } from '../../src/engine-host/read-only-tx';
import { buildLineDetails } from '../../src/kds/contracts';
import { loadDeviceMaps } from '../../src/kds/device-roles';
import { kdsPresenceTick } from '../../src/kds/presence';
import { currentDirectory } from '../../src/auth/guards';
import type { OrderView } from '../../src/orders/contracts';
import { orderLines } from '../../src/orders/exports';
import { toSeatingOrder } from '../../src/orders/queries/seating-orders';
import { linesReady } from '../../src/orders/round-promise';
import { branchConfig, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { kdsStationBody } from '../../src/ws/kds-catch-up';
import { pointViewBody, type PointViewBody } from '../../src/ws/point-catch-up';
import { statementCounter } from '../helpers/statement-counter';
import { createTestHub, openSession, type TestHub } from '../helpers/test-hub';
import { connectWs, type WsClient } from '../helpers/ws-client';
import { COOK, FX, append, appendOrder, fireLines, fixtureMenu, openDay, openSeating, pairDevice, pairKds, removeLine, serveLines, signInCook, voidLine } from './fixtures';

// 03b §6.15 (`point_view` catch-up part, 4 statements + takeovers), §6.16 (`point_lines` frame, once per id); tests #65
// (point half), #29; task b21. Real submit batches and fires, real Ready / Handover events, real sockets.

let hub: TestHub;
const sockets: WsClient[] = [];
afterEach(async () => {
  for (const ws of sockets.splice(0)) ws.close();
  swapBranchConfig(null);
  await hub?.close();
});

const engine = (): EngineState => hub.deps.state.get() as EngineState;
const now = (): number => hub.clock.branchNow();
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 30));

async function start(): Promise<{ deviceId: string; token: string; sessionToken: string }> {
  hub = await createTestHub({ provisioned: true });
  const cook = await signInCook(hub, { pointId: 'P1' });
  openDay(hub);
  return cook;
}

async function connect(device_token: string, session_token: string): Promise<WsClient> {
  const ws = await connectWs(hub.app);
  sockets.push(ws);
  ws.send({ type: 'auth', device_token, session_token });
  await ws.untilCount(1);
  return ws;
}

const catchUpState = (ws: WsClient): Record<string, unknown> => (ws.messages[0] as { state: Record<string, unknown> }).state;
const pointLines = (ws: WsClient): WsPointLines[] => ws.messages.filter((m) => (m as { type?: string }).type === 'point_lines') as WsPointLines[];
const ids = (frames: WsPointLines[]): string[][] => frames.map((f) => f.lines.map((l) => l.order_item_id));
const body = (point = 'P1'): PointViewBody => pointViewBody(hub.deps.db, engine(), point, now());
/** Q-46: the engine line's serve group and mode. */
// ⚠️ 03b v1.0.13 §6.15 (STAB-6, STAB-7): + load_id and priority (null on a slot line that is not priority)
const serve = (id: string): { group_id: string; serve_mode: 'sync' | 'immediate'; load_id: string | null; priority: null } => ({
  group_id: engine().lines[id]!.group_id,
  serve_mode: engine().lines[id]!.serve_mode,
  load_id: engine().lines[id]!.load_id,
  priority: null,
});

/** Counts only buildLineDetails' two statements (its line read and 02a currentTableOf), as test/kds/kds-catch-up's. */
function detailsCounter(db: Database.Database): { readonly count: number; reset(): void } {
  let count = 0;
  const prepare = db.prepare.bind(db);
  db.prepare = ((sql: string) => {
    const statement = prepare(sql);
    if (sql.includes('json_group_array') || sql.includes('s.primary_table_id AS primary_table_id, st.table_id AS table_id')) {
      const all = statement.all.bind(statement);
      statement.all = ((...args: unknown[]) => {
        count += 1;
        return all(...(args as []));
      }) as typeof statement.all;
    }
    return statement;
  }) as typeof db.prepare;
  return {
    get count() {
      return count;
    },
    reset() {
      count = 0;
    },
  };
}

/** ⚠️ 03b v1.0.16 §6.15 (run 3): the metadata of a card with no pickup time. */
const NO_PICKUP = { pickup_at_ms: null, boosted: false, pickup_readiness: null, no_station_lines: [], bag_ready_since: null, bag_ready_window_ms: null };

describe('[03b §6.15] point_view catch-up part (b21)', () => {
  it('[03b #65] a Pass socket gets its point body (stations, orders oldest first with stage / handed_over / ready); other sockets get none', async () => {
    const cook = await start();
    const a = appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'A1', item_id: FX.piece }, { order_item_id: 'A2', item_id: FX.naan }] }).order_id;
    const b = appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'B1', item_id: FX.piece }] }).order_id;
    fireLines(hub, FX.station, ['A1']);
    const pass = await connect(cook.token, cook.sessionToken);
    const view = catchUpState(pass).point_view as PointViewBody;
    const details = buildLineDetails(hub.deps.db, engine(), ['A1', 'A2', 'B1']);
    // ⚠️ 03b v1.0.12 §6.15 (STAB-5 Q5): every line carries started_at (null while waiting); ⚠️ 03b v1.0.33 KQ18-4: + fired_at
    expect(view).toEqual({
      point_id: 'P1',
      stations: [
        { station_id: FX.station, name: 'Karahi', lanes: { lanes_on: 1, lane_count: 1 }, dark: false, screenless: true, ready_at_once: false },
        { station_id: FX.zoneStation, name: 'Counter', lanes: { lanes_on: 1, lane_count: 1 }, dark: false, screenless: true, ready_at_once: false },
      ],
      orders: [
        {
          order_id: a,
          identifier: details.get('A1')!.identifier,
          placed_at: engine().orders[a]!.placed_at,
          lines: [
            { ...details.get('A1')!, ...serve('A1'), stage: 'added', handed_over: false, started_at: null, fired_at: engine().lines.A1!.fired_at, done_at: null, made_again: null },
            { ...details.get('A2')!, ...serve('A2'), stage: 'added', handed_over: false, started_at: null, fired_at: engine().lines.A2!.fired_at, done_at: null, made_again: null },
          ],
          ready: null,
          ...NO_PICKUP, // ⚠️ 03b v1.0.16 §6.15 (run 3 R3-B-1, R3-M-5)
        },
        { order_id: b, identifier: details.get('B1')!.identifier, placed_at: engine().orders[b]!.placed_at, lines: [{ ...details.get('B1')!, ...serve('B1'), stage: 'added', handed_over: false, started_at: null, fired_at: engine().lines.B1!.fired_at, done_at: null, made_again: null }], ready: null, ...NO_PICKUP },
      ],
      takeovers: [],
    });

    // a tablet with no point, and a station socket: no point_view
    const plain = pairDevice(hub, { type: 'tablet' });
    const other = await connect(plain.token, openSession(hub, { kind: 'staff', staffId: 'S_MGR', deviceId: plain.deviceId }).token);
    expect(catchUpState(other).point_view).toBeUndefined();
    const kds = pairKds(hub, { stationId: FX.station });
    const station = await connect(kds.token, openSession(hub, { kind: 'station', deviceId: kds.deviceId, stationId: FX.station }).token);
    expect(catchUpState(station).point_view).toBeUndefined();
  });

  it('[03b §6.15, v1.0.10] Ready { at, by, lines } and handed_over from the pass tables; served / removed lines drop off; a card drops off when none is left', async () => {
    await start();
    const { order_id } = appendOrder(hub, {
      order_type: 'takeaway',
      lines: [
        { order_item_id: 'L1', item_id: FX.piece },
        { order_item_id: 'L2', item_id: FX.naan },
        { order_item_id: 'L3', item_id: FX.naan },
      ],
    });
    const on = (event_type: string, payload: Record<string, unknown>) => ({ stream_type: 'order' as const, stream_id: order_id, event_type, payload });
    const [ready] = append(hub, [on('ReadyToServe', { order_id, point_id: 'P1', order_item_ids: ['L1', 'L2', 'L3'], table_id: null, alert_id: null })], { actor: COOK.staff });
    append(hub, [on('Handover', { handover_id: 'H1', order_id, point_id: 'P1', receiver_staff_id: 'S_WAIT', order_item_ids: ['L2'], alert_id: 'A_CARD', ready_alert_closed: null })]);
    let card = body().orders[0]!;
    // ⚠️ 03b v1.0.10 §6.15 (STAB-2): + the Ready's unsettled own lines, so the Pass offers Ready for the others
    expect(card.ready).toEqual({ at: ready!.recorded_at, by: COOK.staff, lines: ['L1', 'L2', 'L3'] });
    expect(card.lines.map((l) => [l.order_item_id, l.handed_over])).toEqual([
      ['L1', false],
      ['L2', true],
      ['L3', false],
    ]);
    serveLines(hub, order_id, ['L2']);
    removeLine(hub, order_id, 'L3');
    card = body().orders[0]!;
    expect(card.lines.map((l) => l.order_item_id)).toEqual(['L1']);
    removeLine(hub, order_id, 'L1');
    expect(body().orders).toEqual([]);
  });

  it('[03b v1.0.23 KQ1-2] (D1-12) a held order lists no line on the Pass until it is sent', async () => {
    await start();
    const { order_id } = appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'K1', item_id: FX.piece }] });
    expect(body().orders.map((o) => o.order_id)).toEqual([order_id]);
    append(hub, [{ stream_type: 'order', stream_id: order_id, event_type: 'OrderHeld', payload: { order_id } }]);
    expect(engine().orders[order_id]!.held).toBe(true);
    expect(body().orders).toEqual([]);
    append(hub, [{ stream_type: 'order', stream_id: order_id, event_type: 'HeldOrderSent', payload: { order_id } }]);
    expect(body().orders.map((o) => o.order_id)).toEqual([order_id]);
  });

  it('[03b #29] point membership: a line whose station moved to another point stays on its home point (EngineLine.point_id)', async () => {
    await start();
    appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'H1', item_id: FX.piece }] });
    // S1 now belongs to P2 (the line was planned with S1 on P1: its engine point stays P1)
    const config = branchConfig()!;
    const moved: BranchConfig = {
      ...config,
      points: [...config.points, { point_id: 'P2', name: 'Pass 2', sort_order: 1, is_archived: false }],
      stations: config.stations.map((s) => (s.station_id === FX.station ? { ...s, point_id: 'P2' } : s)),
    };
    swapBranchConfig({ config: moved, snapshotHash: 'e'.repeat(64), configVersion: moved.config_version, snapshotSchemaVersion: 4, appliedAt: now() });
    expect(engine().lines.H1!.point_id).toBe('P1');
    expect(body('P1').orders.flatMap((o) => o.lines.map((l) => l.order_item_id))).toEqual(['H1']);
    expect(body('P2').orders).toEqual([]);
    expect(body('P2').stations.map((s) => s.station_id)).toEqual([FX.station]);
  });

  it('[03b #67] point_view.stations[]: a station with a paired kds device screenless false, one without true; refreshed at the next catch-up after a DeviceRevoked', async () => {
    const cook = await start();
    const flags = (): Array<[string, boolean]> => body().stations.map((s) => [s.station_id, s.screenless]);
    expect(flags()).toEqual([[FX.station, true], [FX.zoneStation, true]]);
    const kds = pairKds(hub, { stationId: FX.station });
    expect(flags()).toEqual([[FX.station, false], [FX.zoneStation, true]]);
    const pass = await connect(cook.token, cook.sessionToken);
    expect((catchUpState(pass).point_view as PointViewBody).stations.map((s) => s.screenless)).toEqual([false, true]);

    const branch = hub.deps.config.provisioned!.branch_id;
    hub.deps.db.prepare('UPDATE devices SET revoked_at = ? WHERE device_id = ?').run(now(), kds.deviceId);
    append(hub, [{ stream_type: 'hub', stream_id: branch, event_type: 'DeviceRevoked', payload: { device_id: kds.deviceId, reason: null, cause: 'manual' } }], { actor: null });
    const again = await connect(cook.token, cook.sessionToken);
    expect((catchUpState(again).point_view as PointViewBody).stations.map((s) => s.screenless)).toEqual([true, true]);
  });

  it('[03b #67] every point_view line and every point_lines line carries group_id and serve_mode equal to the engine line; a return line and a released line are immediate', async () => {
    const cook = await start();
    const { order_id } = appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'N1', item_id: FX.naan }, { order_item_id: 'G1', item_id: FX.piece }, { order_item_id: 'G2', item_id: FX.piece }] });
    const station_id = engine().lines.N1!.station_id;
    const on = (event_type: string, payload: Record<string, unknown>) => ({ stream_type: 'order' as const, stream_id: order_id, event_type, payload });
    append(hub, [{ stream_type: 'station', stream_id: station_id, event_type: 'FireDispatched', payload: { station_id, order_item_ids: ['N1'], load_id: null, due_at: now(), reason: 'pulled' } }]);
    append(hub, [on('ItemStarted', { order_item_id: 'N1', started_at: now(), source: 'tap' })]);
    append(hub, [on('ItemDone', { order_item_id: 'N1', done_at: now(), source: 'tap' })]);
    append(hub, [on('ItemServed', { order_item_ids: ['N1'], source: 'tap' })]);
    append(hub, [on('ItemsReleased', { order_id, alert_id: null, released: ['G1'], expedite: [] })]);
    expect(engine().lines.G1!.serve_mode).toBe('immediate');
    expect(engine().lines.G2!.serve_mode).toBe('sync');

    const pass = await connect(cook.token, cook.sessionToken);
    const view = catchUpState(pass).point_view as PointViewBody;
    const viewLines = view.orders.flatMap((o) => o.lines);
    expect(viewLines.map((l) => l.order_item_id).sort()).toEqual(['G1', 'G2']);
    for (const l of viewLines) expect({ group_id: l.group_id, serve_mode: l.serve_mode, load_id: l.load_id, priority: l.priority }, l.order_item_id).toEqual(serve(l.order_item_id));
    expect(viewLines.find((l) => l.order_item_id === 'G1')!.serve_mode).toBe('immediate');

    const device = pairDevice(hub, { type: 'tablet' });
    const session = openSession(hub, { kind: 'staff', staffId: 'S_OWNER', deviceId: device.deviceId });
    const res = await hub.app.inject({
      method: 'POST',
      url: '/commands/return-to-kitchen',
      headers: { authorization: `Bearer ${device.token}`, 'x-session-token': session.token },
      payload: {
        command_id: 'cmd-return-1',
        tenant_id: 'tenant-a',
        branch_id: 'branch-1',
        command_type: 'ReturnToKitchen',
        payload: { order_item_id: 'N1', return_order_item_id: 'R1', mode: 'remake' },
        occurred_at: now(),
        actor_id: 'S_OWNER',
        device_id: device.deviceId,
      },
    });
    expect(res.statusCode, res.body).toBe(200);
    appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'C1', item_id: FX.piece }] });
    await settle();
    const framed = pointLines(pass).flatMap((f) => f.lines);
    expect(framed.map((l) => l.order_item_id).sort()).toEqual(['C1', 'R1']);
    for (const l of framed) expect({ group_id: l.group_id, serve_mode: l.serve_mode, load_id: l.load_id, priority: l.priority }, l.order_item_id).toEqual(serve(l.order_item_id));
    expect(framed.find((l) => l.order_item_id === 'R1')!.serve_mode).toBe('immediate');
    expect(framed.find((l) => l.order_item_id === 'C1')!.serve_mode).toBe('sync');
    for (const f of pointLines(pass)) WsPointLines.parse(f);
    // ⚠️ 03b v1.0.55 KR4-4 (QA KR-1): a live line says when it was fired (null = not yet), as the catch-up does
    for (const l of framed) expect(l, l.order_item_id).toHaveProperty('fired_at');
    expect(framed.find((l) => l.order_item_id === 'C1')!.fired_at).toBeNull();

    // ⚠️ 03b v1.0.55 KR4-11: the dish sent back is made again, since the return, with its own ready time; the Pass's live
    // line, its catch-up and the waiter's line say one thing
    const back = engine().lines.R1!;
    const again = { since_ms: back.arrived_at, ready_ms: linesReady(engine(), ['R1']) };
    expect(again.ready_ms).toBeGreaterThan(again.since_ms);
    expect(framed.find((l) => l.order_item_id === 'R1')).toMatchObject({ made_again: again, done_at: null });
    expect(framed.find((l) => l.order_item_id === 'C1')).toMatchObject({ made_again: null, done_at: null });
    const passLine = () => body().orders.flatMap((o) => o.lines).find((l) => l.order_item_id === 'R1')!;
    const sheetOrder = { order_id, held: false, ready_at_ms: null, lines: orderLines(hub.deps.db, [order_id]).get(order_id)! } as unknown as OrderView;
    const sheetLine = () => toSeatingOrder(engine(), currentDirectory(hub.app), sheetOrder, now(), new Map()).lines.find((l) => l.order_item_id === 'R1')!;
    expect(passLine().made_again).toEqual(again);
    expect(sheetLine().made_again).toEqual(again);
    // started late: its ready time moves, and the Pass is told
    hub.clock.advance(9 * 60_000);
    append(hub, [{ stream_type: 'station', stream_id: station_id, event_type: 'FireDispatched', payload: { station_id, order_item_ids: ['R1'], load_id: null, due_at: now(), reason: 'pulled' } }]);
    append(hub, [on('ItemStarted', { order_item_id: 'R1', started_at: now(), source: 'tap' })]);
    await settle();
    const moved = { since_ms: again.since_ms, ready_ms: linesReady(engine(), ['R1'])! };
    expect(moved.ready_ms).toBeGreaterThan(again.ready_ms!);
    expect(pointLines(pass).flatMap((f) => f.lines).filter((l) => l.order_item_id === 'R1').at(-1)!.made_again).toEqual(moved);
    expect(sheetLine().made_again).toEqual(moved);
    // ⚠️ KR4-10: done: since when it stands
    append(hub, [on('ItemDone', { order_item_id: 'R1', done_at: now(), source: 'tap' })]);
    expect(passLine()).toMatchObject({ stage: 'done', done_at: engine().lines.R1!.done_at, made_again: { since_ms: again.since_ms, ready_ms: engine().lines.R1!.done_at } });
  });

  it('[03b v1.0.12 #90] a point_view line carries the engine line\'s started_at: null while waiting, set after ItemStarted (STAB-5 Q5)', async () => {
    const cook = await start();
    const { order_id } = appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'S1', item_id: FX.piece }, { order_item_id: 'S2', item_id: FX.piece }] });
    const station_id = engine().lines.S1!.station_id;
    append(hub, [{ stream_type: 'station', stream_id: station_id, event_type: 'FireDispatched', payload: { station_id, order_item_ids: ['S1'], load_id: null, due_at: now(), reason: 'pulled' } }]);
    const at = now();
    append(hub, [{ stream_type: 'order', stream_id: order_id, event_type: 'ItemStarted', payload: { order_item_id: 'S1', started_at: at, source: 'tap' } }]);
    const pass = await connect(cook.token, cook.sessionToken);
    const lines = (catchUpState(pass).point_view as PointViewBody).orders.flatMap((o) => o.lines);
    expect(lines.map((l) => [l.order_item_id, l.started_at])).toEqual([
      ['S1', engine().lines.S1!.started_at],
      ['S2', null],
    ]);
    expect(engine().lines.S1!.started_at).not.toBeNull();
  });

  it('[03b v1.0.14 §6.15, §6.16, #91] point_view and point_lines lines carry load_id (a batch line before and after its fire; null on a slot line) and priority (null, then set after a LinePrioritized fold); statements unchanged (STAB-6, STAB-7)', async () => {
    hub = await createTestHub({ provisioned: true });
    const cook = await signInCook(hub, { pointId: 'P1' });
    const base = fixtureMenu();
    const s1 = base.stations.find((s) => s.station_id === FX.station)!;
    const naan = base.items.find((i) => i.item_id === FX.naan)!;
    const menu: BranchConfig = {
      ...base,
      stations: [...base.stations, { ...s1, station_id: 'S_B', name: 'Tandoor', station_type: 'batch', programs: [{ program_id: 'PR', name: 'Bake', cook_time_ms: 480_000, is_archived: false }] }],
      items: [...base.items, { ...naan, item_id: 'I_B', name: 'Tandoori naan', station_id: 'S_B', program_id: 'PR', cook_time_ms: 480_000 }],
    };
    openDay(hub, { menu });
    const pass = await connect(cook.token, cook.sessionToken);
    const { order_id } = appendOrder(hub, {
      order_type: 'takeaway',
      lines: [
        { order_item_id: 'B1', item_id: 'I_B', item: { program_cook_time_ms: 480_000 } },
        { order_item_id: 'K1', item_id: FX.piece },
      ],
    });
    await settle();
    const load = engine().lines.B1!.load_id;
    expect(load).not.toBeNull();
    const viewOf = (id: string) => body().orders.flatMap((o) => o.lines).find((l) => l.order_item_id === id)!;
    expect(viewOf('B1')).toMatchObject({ load_id: load, priority: null });
    expect(viewOf('K1')).toMatchObject({ load_id: null, priority: null });
    const framed = pointLines(pass).flatMap((f) => f.lines);
    expect(framed.find((l) => l.order_item_id === 'B1')).toMatchObject({ load_id: load, priority: null });
    expect(framed.find((l) => l.order_item_id === 'K1')).toMatchObject({ load_id: null, priority: null });
    for (const f of pointLines(pass)) WsPointLines.parse(f);

    const group_id = engine().lines.K1!.group_id;
    append(hub, [{ stream_type: 'order', stream_id: order_id, event_type: 'LinePrioritized', payload: { order_id, group_id, order_item_ids: ['K1'], delay_ms: 360_000, at_ms: now() } }]);
    expect(engine().lines.K1!.priority_at).not.toBeNull();
    expect(viewOf('K1').priority).toEqual({ since_ms: engine().lines.K1!.priority_at, minutes_late: expect.any(Number) });
    append(hub, [{ stream_type: 'station', stream_id: 'S_B', event_type: 'FireDispatched', payload: { station_id: 'S_B', order_item_ids: ['B1'], load_id: load, due_at: now(), reason: 'pulled' } }]);
    expect(engine().lines.B1!.fired_at).not.toBeNull();
    expect(viewOf('B1').load_id).toBe(load); // after the fire too
    const counter = statementCounter(hub.deps.db);
    body();
    expect(counter.count).toBe(4);
  });

  it('[03b #67] statements unchanged: point_view 4 (+1 per takeover), point_lines hook 2', async () => {
    const cook = await start();
    appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'A1', item_id: FX.piece }] });
    const counter = statementCounter(hub.deps.db);
    body();
    expect(counter.count).toBe(4);
    await connect(cook.token, cook.sessionToken);
    const detail = detailsCounter(hub.deps.db);
    appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'B1', item_id: FX.piece }, { order_item_id: 'B2', item_id: FX.naan }] });
    expect(detail.count, 'the point_lines hook: one buildLineDetails').toBe(2);
  });

  it('[03b #65, v1.0.6 Q-20] point_view ≤ 4 statements with 50 lines; a takeover adds its kds_station body and exactly 1 statement (has_printer) → 5', async () => {
    await start();
    for (let o = 0; o < 10; o += 1) {
      appendOrder(hub, { order_type: 'takeaway', lines: Array.from({ length: 5 }, (_, i) => ({ order_item_id: `O${o}L${i}`, item_id: i % 2 === 0 ? FX.piece : FX.naan })) });
    }
    fireLines(hub, FX.station, ['O0L0', 'O1L0']);
    const counter = statementCounter(hub.deps.db);
    const plain = body();
    expect(counter.count).toBeLessThanOrEqual(4);
    expect(plain.orders.flatMap((o) => o.lines)).toHaveLength(50);

    // S1 dark: a kds screen paired, never connected, past kds_offline_ms
    pairKds(hub, { stationId: FX.station });
    const t0 = now();
    kdsPresenceTick.due(readOnlyDb(hub.deps.db), engine(), t0);
    expect(kdsPresenceTick.due(readOnlyDb(hub.deps.db), engine(), t0 + 30_000)).toBe(true);
    hub.deps.writer.run((tx) => tx.append(kdsPresenceTick.intents(tx, tx.state as EngineState, t0 + 30_000)));
    counter.reset();
    const withTakeover = body();
    expect(counter.count, '4 + stationHasPrinter for the takeover stations (03b v1.0.6 §6.14, §6.15 "+1")').toBe(5);
    expect(withTakeover.stations.find((s) => s.station_id === FX.station)!.dark).toBe(true);
    expect(withTakeover.takeovers).toEqual([kdsStationBody(hub.deps.db, engine(), FX.station, now())]);
  });

  it('[03b v1.0.7 §6.15, Q-P22b] a takeover body carries the station\'s current has_printer (true with a printing output, false after screen)', async () => {
    await start();
    const branch = hub.deps.config.provisioned!.branch_id;
    const setOutput = (mode: 'screen' | 'both', printer_id: string | null) =>
      append(hub, [{ stream_type: 'hub', stream_id: branch, event_type: 'StationOutputSet', payload: { station_id: FX.station, mode, printer_id, show_taker: true, show_order_id: true } }], { actor: null });
    append(hub, [{ stream_type: 'hub', stream_id: branch, event_type: 'PrinterSaved', payload: { printer_id: 'PR1', name: 'Printer PR1', connection: 'lan', address: '192.168.1.50:9100', paper_width_mm: 80, archived: false } }], { actor: null });
    setOutput('both', 'PR1');
    appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'A1', item_id: FX.piece }] });
    fireLines(hub, FX.station, ['A1']);
    pairKds(hub, { stationId: FX.station });
    const t0 = now();
    kdsPresenceTick.due(readOnlyDb(hub.deps.db), engine(), t0);
    expect(kdsPresenceTick.due(readOnlyDb(hub.deps.db), engine(), t0 + 30_000)).toBe(true);
    hub.deps.writer.run((tx) => tx.append(kdsPresenceTick.intents(tx, tx.state as EngineState, t0 + 30_000)));
    expect(body().takeovers.map((t) => [t.station_id, t.has_printer])).toEqual([[FX.station, true]]);
    setOutput('screen', null);
    expect(body().takeovers.map((t) => [t.station_id, t.has_printer])).toEqual([[FX.station, false]]);
  });
});

describe('[03b §6.16] point_lines frame (b21)', () => {
  it('[03b §6.16] details for line ids a commit adds at the point, once per id per Pass socket', async () => {
    const cook = await start();
    appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'A1', item_id: FX.piece }] });
    const pass = await connect(cook.token, cook.sessionToken);
    expect(pointLines(pass)).toEqual([]);

    appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'B1', item_id: FX.piece }, { order_item_id: 'B2', item_id: FX.naan }] });
    fireLines(hub, FX.station, ['A1', 'B1']); // no new ids
    await settle();
    const frames = pointLines(pass);
    expect(ids(frames)).toEqual([['B1', 'B2']]);
    // ⚠️ 03b v1.0.16 §6.16 (R3-M-5): the newly shown order's metadata rides along, once (the Fire commit changes none)
    const b = engine().lines.B1!.order_id;
    expect(WsPointLines.parse(frames[0])).toEqual({
      type: 'point_lines',
      point_id: 'P1',
      lines: [...buildLineDetails(hub.deps.db, engine(), ['B1', 'B2']).values()].map((d) => ({ ...d, ...serve(d.order_item_id), done_at: null, made_again: null, fired_at: null })), // ⚠️ 03b v1.0.55 KR4-10, KR4-11, KR4-4
      orders: [{ order_id: b, ...NO_PICKUP }],
    });
  });

  it('[03b v1.0.4 §6.16] a held line whose live units change (partial remove / void) is re-sent; one buildLineDetails per commit (B3-3)', async () => {
    const cook = await start();
    const pass = await connect(cook.token, cook.sessionToken);
    const plain = (name: string, quantity: number) => ({ option_id: `O_${name}`, modifier_group_id: 'G_PLAIN', name, price_minor: 0, quantity, charge_minor: 0 });
    const { order_id } = appendOrder(hub, {
      order_type: 'takeaway',
      lines: [
        { order_item_id: 'K1', item_id: FX.piece, quantity: 3, item: { options: [plain('No onion', 1)] } },
        { order_item_id: 'N1', item_id: FX.naan, quantity: 4 },
      ],
    });
    await settle();
    const lastOf = (id: string) => pointLines(pass).flatMap((f) => f.lines).filter((l) => l.order_item_id === id).at(-1);
    expect(lastOf('K1')).toMatchObject({ units: 3, options: ['3 x No onion'] });
    const frames = pointLines(pass).length;

    const counter = detailsCounter(hub.deps.db);
    removeLine(hub, order_id, 'K1', 1);
    expect(counter.count, 'one buildLineDetails (2 statements) for the re-sent line').toBe(2);
    await settle();
    expect(ids(pointLines(pass).slice(frames))).toEqual([['K1']]);
    expect(lastOf('K1')).toMatchObject({ units: 2, options: ['2 x No onion'] });

    counter.reset();
    voidLine(hub, order_id, 'N1', 1);
    expect(counter.count).toBe(2);
    await settle();
    expect(ids(pointLines(pass).slice(frames))).toEqual([['K1'], ['N1']]);
    expect(lastOf('N1')).toMatchObject({ units: 3 });

    // a commit that changes no units and adds no line reads nothing
    counter.reset();
    fireLines(hub, FX.station, ['K1']);
    expect(counter.count).toBe(0);
  });

  it('[03b §3.1] [05a row K-1] a cashier kiosk bound to a point is a Pass: point_view part and point_lines frame', async () => {
    const cook = await start();
    void cook;
    const kiosk = pairDevice(hub, { type: 'cashier_kiosk' });
    hub.deps.db.prepare("UPDATE devices SET point_id = 'P1' WHERE device_id = ?").run(kiosk.deviceId);
    loadDeviceMaps(hub.deps.db);
    const ws = await connect(kiosk.token, openSession(hub, { kind: 'staff', staffId: 'S_CASH', deviceId: kiosk.deviceId }).token);
    expect(catchUpState(ws).point_view).toBeDefined();
    appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'Q1', item_id: FX.piece }] });
    await settle();
    expect(pointLines(ws).length).toBeGreaterThan(0);
  });

  it('[03b §6.16] a takeover start view is not resent as point_lines; lines that reach a dark station later are', async () => {
    const cook = await start();
    appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'A1', item_id: FX.piece }] });
    fireLines(hub, FX.station, ['A1']);
    const pass = await connect(cook.token, cook.sessionToken);
    pairKds(hub, { stationId: FX.station });
    const t0 = now();
    kdsPresenceTick.due(readOnlyDb(hub.deps.db), engine(), t0);
    expect(kdsPresenceTick.due(readOnlyDb(hub.deps.db), engine(), t0 + 30_000)).toBe(true);
    hub.deps.writer.run((tx) => tx.append(kdsPresenceTick.intents(tx, tx.state as EngineState, t0 + 30_000)));
    await settle();
    expect(pass.messages.filter((m) => (m as { type?: string }).type === 'station_takeover')).toHaveLength(1);
    expect(pointLines(pass)).toEqual([]);
    appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'C1', item_id: FX.piece }] });
    await settle();
    expect(ids(pointLines(pass))).toEqual([['C1']]);
  });
});

describe('[03b v1.0.26 KQ2-1] held lines never on the Pass, also for a taken-over station', () => {
  it('[03b v1.0.26 KQ2-1] (D2-3) a held round on a station under Pass takeover is in no point_lines frame and not in the catch-up; after HeldOrderSent it appears', async () => {
    const cook = await start();
    appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'A1', item_id: FX.piece }] });
    fireLines(hub, FX.station, ['A1']);
    const pass = await connect(cook.token, cook.sessionToken);
    pairKds(hub, { stationId: FX.station });
    const t0 = now();
    kdsPresenceTick.due(readOnlyDb(hub.deps.db), engine(), t0);
    expect(kdsPresenceTick.due(readOnlyDb(hub.deps.db), engine(), t0 + 30_000)).toBe(true);
    hub.deps.writer.run((tx) => tx.append(kdsPresenceTick.intents(tx, tx.state as EngineState, t0 + 30_000)));
    const { order_id } = appendOrder(hub, { order_type: 'takeaway', held: true, lines: [{ order_item_id: 'H1', item_id: FX.piece }] });
    await settle();
    expect(pass.messages.filter((m) => (m as { type?: string }).type === 'station_takeover')).toHaveLength(1);
    // the catch-up a Pass (re)connecting now would get
    const caught = body();
    expect(caught.takeovers.map((t) => t.station_id)).toEqual([FX.station]);
    const shown = (b: PointViewBody): string[] => [...b.orders.flatMap((o) => o.lines.map((l) => l.order_item_id)), ...b.takeovers.flatMap((t) => [...t.now, ...t.details].map((l) => l.order_item_id))];
    expect(shown(caught)).not.toContain('H1');
    appendOrder(hub, { order_type: 'takeaway', held: true, lines: [{ order_item_id: 'H2', item_id: FX.piece }] });
    appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'C1', item_id: FX.piece }] });
    await settle();
    expect(ids(pointLines(pass)).flat()).toEqual(['C1']);
    expect(shown(body())).not.toContain('H2');
    append(hub, [{ stream_type: 'order', stream_id: order_id, event_type: 'HeldOrderSent', payload: { order_id } }]);
    await settle();
    expect(ids(pointLines(pass)).flat()).toEqual(['C1', 'H1']);
  });
});

describe('[08e QA P9-67] a new business day names the carried tokens on a screen that stays signed in', () => {
  it('BusinessDayOpened, also on the same date: every held token is sent again with its day, one frame, once; a new token has none', async () => {
    const cook = await start();
    const old = appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'C1', item_id: FX.piece }] });
    expect(old.order_id).toBeTruthy();
    const ws = await connect(cook.token, cook.sessionToken);
    await settle();
    const date = engine().business_day!.business_date;
    append(hub, [{ stream_type: 'hub', stream_id: hub.deps.config.provisioned!.branch_id, event_type: 'BusinessDayClosed', payload: {} }], { actor: null });
    hub.clock.advance(60_000);
    openDay(hub);
    await settle();
    expect(engine().business_day!.business_date).toBe(date);
    expect(ids(pointLines(ws))).toEqual([['C1']]);
    expect(pointLines(ws)[0]!.lines[0]!.identifier).toMatchObject({ kind: 'token', date });
    hub.clock.advance(60_000);
    appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'N1', item_id: FX.piece }] });
    await settle();
    expect(ids(pointLines(ws))).toEqual([['C1'], ['N1']]);
    expect(pointLines(ws)[1]!.lines[0]!.identifier).toMatchObject({ kind: 'token', date: null });
  });
});

describe('[03b #68] table moves re-send the held lines (HK3, Q-47) - Pass sockets', () => {
  const tableMenu = (): BranchConfig => {
    const m = fixtureMenu();
    const floor = m.floors[0]!;
    return { ...m, floors: [{ ...floor, tables: ['4', '5', '9', '10', '11'].map((n, i) => ({ table_id: `T${n}`, name: n, seats: 4, sort_order: i, zone_id: null })) }] };
  };
  const startTables = async (): Promise<{ deviceId: string; token: string; sessionToken: string }> => {
    hub = await createTestHub({ provisioned: true });
    const cook = await signInCook(hub, { pointId: 'P1' });
    openDay(hub, { menu: tableMenu() });
    return cook;
  };
  const tableEvent = (stream: string, event_type: string, payload: Record<string, unknown>) => append(hub, [{ stream_type: 'table', stream_id: stream, event_type, payload: { ...payload, by_staff_id: 'S_WAIT' } }]);
  const move = (seating_id: string, from_table_id: string, to_table_id: string) => tableEvent(from_table_id, 'TableMoved', { seating_id, from_table_id, to_table_id });
  const dineIn = (table_id: string, seating_id: string, line: string): string => {
    openSeating(hub, { table_id, seating_id });
    return appendOrder(hub, { order_type: 'dine_in', seating_id, lines: [{ order_item_id: line, item_id: FX.piece }] }).order_id;
  };
  const labelOf = (frames: Array<{ lines: Array<{ order_item_id: string; identifier: { kind: string; label?: string } }> }>, id: string): string | undefined =>
    frames.flatMap((f) => f.lines).filter((l) => l.order_item_id === id).map((l) => l.identifier.label).at(-1);
  const lineIds = (frames: Array<{ lines: Array<{ order_item_id: string }> }>): string[][] => frames.map((f) => f.lines.map((l) => l.order_item_id));
  /** Counts the table-event read (Q-47) only. */
  function seatingReads(db: Database.Database): { readonly count: number; reset(): void } {
    let count = 0;
    const prepare = db.prepare.bind(db);
    db.prepare = ((sql: string) => {
      const statement = prepare(sql);
      if (sql.includes('SELECT order_id FROM seating_orders WHERE seating_id IN')) {
        const all = statement.all.bind(statement);
        statement.all = ((...args: unknown[]) => {
          count += 1;
          return all(...(args as []));
        }) as typeof statement.all;
      }
      return statement;
    }) as typeof db.prepare;
    return { get count() { return count; }, reset() { count = 0; } };
  }

  it('[03b #68] TableMoved T4 → T9: one kds_lines and one point_lines frame re-send the held lines with identifier T9', async () => {
    const cook = await startTables();
    dineIn('T4', 'SE4', 'D1');
    dineIn('T5', 'SE5', 'D2');
    const ws = await connect(cook.token, cook.sessionToken);
    await settle();
    expect(pointLines(ws)).toEqual([]);
    move('SE4', 'T4', 'T9');
    await settle();
    expect(lineIds(pointLines(ws))).toEqual([['D1']]);
    expect(pointLines(ws)[0]!.lines[0]!.identifier).toEqual({ kind: 'table', label: 'T9' });
  });

  it('[03b #68] TablesMerged absorbing the seating → "T9 + T10"; SeatingSplit moving an order → its lines re-sent with the new table', async () => {
    const cook = await startTables();
    dineIn('T9', 'SE9', 'D1');
    const o10 = dineIn('T10', 'SE10', 'D2');
    const ws = await connect(cook.token, cook.sessionToken);
    await settle();
    tableEvent('T9', 'TablesMerged', { into_seating_id: 'SE9', into_table_id: 'T9', table_ids: ['T10'], absorbed_seating_id: 'SE10', order_ids: [o10] });
    await settle();
    expect(lineIds(pointLines(ws))).toEqual([['D1', 'D2']]);
    expect(labelOf(pointLines(ws), 'D1')).toBe('T9 + T10');
    expect(labelOf(pointLines(ws), 'D2')).toBe('T9 + T10');

    tableEvent('T9', 'SeatingSplit', { from_seating_id: 'SE9', new_seating_id: 'SE11', to_table_id: 'T11', order_ids: [o10] });
    await settle();
    expect(lineIds(pointLines(ws))).toEqual([['D1', 'D2'], ['D1', 'D2']]);
    expect(labelOf(pointLines(ws), 'D2')).toBe('T11');
    expect(labelOf(pointLines(ws), 'D1')).toBe('T9 + T10');
  });

  it('[03b #68] lines of other seatings are not re-sent; a commit without a table event sends nothing extra', async () => {
    const cook = await startTables();
    dineIn('T4', 'SE4', 'D1');
    dineIn('T5', 'SE5', 'D2');
    const ws = await connect(cook.token, cook.sessionToken);
    await settle();
    move('SE4', 'T4', 'T9');
    await settle();
    expect(lineIds(pointLines(ws))).toEqual([['D1']]);

    appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'X1', item_id: FX.piece }] });
    fireLines(hub, FX.station, ['D1', 'D2']);
    await settle();
    expect(lineIds(pointLines(ws))).toEqual([['D1'], ['X1']]);
  });

  // ⚠️ 03b v1.0.27 KQ12-1 (QA12-1 (4), 02a v1.1.18 DN-49): a table cleaned with food not served keeps it on the Pass,
  // labelled; the TableCleaned commit re-sends its lines with `cleared: true`; a catch-up builds the same
  it('[03b v1.0.27 KQ12-1] TableCleaned (cleaned) with a line not served: one point_lines frame re-sends it as { label: T4, cleared: true }; the catch-up says the same; another seating unchanged', async () => {
    const cook = await startTables();
    dineIn('T4', 'SE4', 'D1');
    dineIn('T5', 'SE5', 'D2');
    const ws = await connect(cook.token, cook.sessionToken);
    await settle();
    append(hub, [{ stream_type: 'table', stream_id: 'T4', event_type: 'BillClosed', payload: { seating_id: 'SE4' } }]);
    tableEvent('T4', 'TableCleaned', { seating_id: 'SE4', table_ids: ['T4'], reason: 'cleaned' });
    await settle();
    expect(lineIds(pointLines(ws))).toEqual([['D1']]);
    expect(pointLines(ws)[0]!.lines[0]!.identifier).toEqual({ kind: 'table', label: 'T4', cleared: true });
    const again = await connect(cook.token, cook.sessionToken);
    const view = catchUpState(again).point_view as PointViewBody;
    const ids = Object.fromEntries(view.orders.flatMap((o) => o.lines).map((l) => [l.order_item_id, l.identifier]));
    expect(ids['D1']).toEqual({ kind: 'table', label: 'T4', cleared: true });
    expect(ids['D2']).toEqual({ kind: 'table', label: 'T5' });
  });

  it('[03b v1.0.27 KQ12-1] a seating that left without an order, or merged away, is never "cleared"', async () => {
    const cook = await startTables();
    dineIn('T9', 'SE9', 'D1');
    const o10 = dineIn('T10', 'SE10', 'D2');
    const ws = await connect(cook.token, cook.sessionToken);
    await settle();
    tableEvent('T9', 'TablesMerged', { into_seating_id: 'SE9', into_table_id: 'T9', table_ids: ['T10'], absorbed_seating_id: 'SE10', order_ids: [o10] });
    await settle();
    for (const f of pointLines(ws)) for (const l of f.lines) expect((l.identifier as { cleared?: boolean }).cleared).toBeUndefined();
  });

  it('[03b #68] statements ≤ 2 + 1 per hook (KDS and Pass each), only in a commit with a table event', async () => {
    const cook = await startTables();
    dineIn('T4', 'SE4', 'D1');
    const counter = statementCounter(hub.deps.db);
    const reads = seatingReads(hub.deps.db);
    // the same commit shape with no socket connected: the hooks return before any read
    counter.reset();
    move('SE4', 'T4', 'T9');
    const bare = counter.count;
    expect(reads.count, 'no socket: no read').toBe(0);

    const ws = await connect(cook.token, cook.sessionToken);
    await settle();
    counter.reset();
    reads.reset();
    move('SE4', 'T9', 'T4');
    const hooked = counter.count - bare;
    expect(hooked, 'buildLineDetails 2 + the seating_orders read 1').toBeLessThanOrEqual(3);
    expect(reads.count).toBe(1);
    await settle();
    expect(lineIds(pointLines(ws))).toEqual([['D1']]);

    // a commit with no table event: no seating_orders read; the commit holding no new line reads nothing at all
    counter.reset();
    reads.reset();
    fireLines(hub, FX.station, ['D1']);
    expect(reads.count).toBe(0);
  });
});
