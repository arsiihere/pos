import type { EngineState } from '@pos/engine';
import type { AlertView, BranchConfig } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { alerts } from '../../src/alerts/raise';
import { activity } from '../../src/auth/session-store';
import { bagReadyDeadlineTick } from '../../src/kds/bag-ready';
import { bagReadyAtOf, passReadyTimesOf, readyAtOf } from '../../src/kds/exports';
import { createProjectionRegistry } from '../../src/projections/registry';
import { registerKdsProjections } from '../../src/kds/index';
import { audienceAllows } from '../../src/ws/audience';
import type { SocketCtx } from '../../src/ws/catch-up';
import { passClosuresTick } from '../../src/kds/ticks';
import { readOnlyDb } from '../../src/engine-host/read-only-tx';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { wsHubFor } from '../../src/ws/server';
import { statementCounter } from '../helpers/statement-counter';
import { createTestHub, openSession, pairDevice, type DeviceProfileInput, type TestHub } from '../helpers/test-hub';
import { connectWs, type WsClient } from '../helpers/ws-client';
import { COOK, FX, append, appendOrder, fireLines, fixtureMenu, openDay, openSeating, pairPassTablet, serveLines, signInCook } from '../kds/fixtures';

// 03b v1.0.16 §3.5 order-level counter alert (R8, D8; run 3 R3-B-3, R3-M-9), the writer reconciliation: one counter
// alert and one R8 epoch per complete takeaway / parking bag, across every point. Tests 99, 100, 102, 103, 106, 123,
// 124 (hub parts) and 01d v1.3.7 test 113's multi-point half.

let hub: TestHub;
const clients: WsClient[] = [];
const devices = new Map<string, string>();
const engine = (): EngineState => hub.deps.state.get() as EngineState;

beforeEach(async () => {
  hub = await createTestHub({ provisioned: true });
});
afterEach(async () => {
  vi.restoreAllMocks();
  for (const c of clients.splice(0)) c.close();
  devices.clear();
  activity.drain();
  activity.drainDevices();
  swapBranchConfig(null);
  await hub.close();
});

/** P1 'Pass' (Karahi S1) and P2 'Grill pass' (Grill S3). */
function menu(): BranchConfig {
  const base = fixtureMenu();
  const s1 = base.stations[0]!;
  return {
    ...base,
    points: [...base.points, { point_id: 'P2', name: 'Grill pass', sort_order: 1, is_archived: false }],
    stations: [...base.stations, { ...s1, station_id: 'S3', name: 'Grill', point_id: 'P2' }],
    items: [...base.items, { ...base.items.find((i) => i.item_id === FX.naan)!, item_id: 'I_GRILL', name: 'Tikka', station_id: 'S3', sort_order: 9 }],
  };
}

interface Who { staffId: string; deviceId: string; token: string; sessionToken: string }
const TAKEAWAY: DeviceProfileInput = { access: 'everyone', screens: ['takeaway', 'cashier'] };

/** A signed-in receiver holding mark-served (the Manager), for Handover (§3.5 step 2). */
const RECEIVER = 'S_MGR';

async function start(): Promise<{ p1: Who; p2: Who }> {
  const a = await signInCook(hub, { pointId: 'P1' });
  const b = await signInCook(hub, { pointId: 'P2' });
  openDay(hub, { menu: menu() });
  openSession(hub, { kind: 'staff', staffId: RECEIVER, deviceId: pairDevice(hub, { type: 'phone', name: 'Manager phone', ownerStaffId: RECEIVER }).deviceId });
  hub.deps.db.prepare('UPDATE alert_flags SET dirty = 0').run();
  return {
    p1: { staffId: COOK.staff, deviceId: a.deviceId, token: a.token, sessionToken: a.sessionToken },
    p2: { staffId: COOK.staff, deviceId: b.deviceId, token: b.token, sessionToken: b.sessionToken },
  };
}

function device(name: string, type: 'cashier_kiosk' | 'tablet' | 'phone', profile: DeviceProfileInput): string {
  const d = pairDevice(hub, { type, name, profile });
  devices.set(d.deviceId, d.token);
  return d.deviceId;
}
const signIn = (staffId: string, deviceId: string) => openSession(hub, { kind: 'staff', staffId, deviceId, legacyProfile: false });
async function socket(deviceId: string, sessionToken?: string): Promise<WsClient> {
  const ws = await connectWs(hub.app);
  ws.send(sessionToken === undefined ? { type: 'auth', device_token: devices.get(deviceId) } : { type: 'auth', device_token: devices.get(deviceId), session_token: sessionToken });
  await ws.untilCount(1);
  clients.push(ws);
  return ws;
}
async function fence(): Promise<void> {
  const id = `FENCE_${Math.random()}`;
  wsHubFor(hub.app).sendToDevices([...devices.keys()], { type: 'alert_seen', alert_id: id });
  for (const c of clients) for (let i = 0; i < 50 && !c.messages.some((m) => (m as { alert_id?: string }).alert_id === id); i += 1) await c.untilCount(c.messages.length + 1);
}
const alertFrames = (c: WsClient, id: string): AlertView[] =>
  (c.messages as Array<{ type: string; alert?: AlertView }>).flatMap((m) => (m.type === 'alert' && m.alert?.alert_id === id ? [m.alert] : []));

const on = (order_id: string, event_type: string, payload: Record<string, unknown>) => ({ stream_type: 'order' as const, stream_id: order_id, event_type, payload });
function cook(order_id: string, ids: string[], o: { done?: boolean } = {}): void {
  fireLines(hub, engine().lines[ids[0]!]!.station_id, ids);
  append(hub, ids.map((order_item_id) => on(order_id, 'ItemStarted', { order_item_id, started_at: hub.clock.branchNow() + 1_000, source: 'tap' })));
  if (o.done !== false) append(hub, ids.map((order_item_id) => on(order_id, 'ItemDone', { order_item_id, done_at: hub.clock.branchNow() + 1_000, source: 'tap' })));
}

let seq = 0;
const PATHS = { MarkReadyToServe: 'mark-ready-to-serve', UndoReadyToServe: 'undo-ready-to-serve', Handover: 'handover' } as const;
async function send(who: Who, type: keyof typeof PATHS, payload: Record<string, unknown>): Promise<{ status: number; result?: Record<string, unknown>; error?: unknown }> {
  seq += 1;
  const res = await hub.app.inject({
    method: 'POST',
    url: `/commands/${PATHS[type]}`,
    headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken },
    payload: { command_id: `bag-${seq}`, tenant_id: 'tenant-a', branch_id: 'branch-1', command_type: type, payload, occurred_at: hub.clock.branchNow(), actor_id: who.staffId, device_id: who.deviceId },
  });
  const body = res.json() as { data?: { result: Record<string, unknown> }; error?: unknown };
  return { status: res.statusCode, result: body.data?.result, error: body.error };
}

type Counter = { alert_id: string; state: string; close_reason: string | null; values: Record<string, unknown>; display: Record<string, unknown>; details: Record<string, unknown>; target: unknown; dedupe_key: string };
function counterAlerts(order_id: string): Counter[] {
  return (
    hub.deps.db
      .prepare(
        `SELECT alert_id, state, close_reason, values_json, display_json, details_json, target_json, dedupe_key FROM alerts
          WHERE kind = 'ready_to_serve' AND subject_stream_id = ? AND json_extract(values_json, '$.counter_screen') IS NOT NULL ORDER BY raised_seq`,
      )
      .all(order_id) as Array<{ alert_id: string; state: string; close_reason: string | null; values_json: string; display_json: string; details_json: string; target_json: string; dedupe_key: string }>
  ).map((r) => ({ alert_id: r.alert_id, state: r.state, close_reason: r.close_reason, values: JSON.parse(r.values_json), display: JSON.parse(r.display_json), details: JSON.parse(r.details_json), target: JSON.parse(r.target_json), dedupe_key: r.dedupe_key }));
}
const epoch = (order_id: string) => hub.deps.db.prepare('SELECT bag_ready_since, bag_ready_window_ms, alert_id, point_id FROM pass_bag_ready WHERE order_id = ?').get(order_id);
const bagEvents = (order_id: string) =>
  (hub.deps.db.prepare("SELECT payload, recorded_at FROM events WHERE event_type = 'PassBagReadyChanged' AND stream_id = ? ORDER BY seq").all(order_id) as Array<{ payload: string }>).map(
    (r) => (JSON.parse(r.payload) as { ready: unknown }).ready,
  );
const recordedAt = (alert_id: string) =>
  (hub.deps.db.prepare("SELECT recorded_at FROM events WHERE event_type = 'AlertRaised' AND json_extract(payload, '$.alert_id') = ?").get(alert_id) as { recorded_at: number }).recorded_at;
const stepRecipients = (alert_id: string) =>
  (JSON.parse((hub.deps.db.prepare("SELECT payload FROM events WHERE event_type IN ('AttemptSent', 'EscalationStepped') AND json_extract(payload, '$.alert_id') = ? ORDER BY seq").get(alert_id) as { payload: string }).payload) as {
    recipients: Array<{ staff_id: string | null; device_id: string | null }>;
  }).recipients;

describe('[03b v1.0.16 §3.5, R8 / D8] order-level counter alert', () => {
  it('#99: a one-point takeaway with every live line done → a point Ready and one counter alert (counter_screen takeaway, "#1", the placer and every counter device), with its epoch', async () => {
    const { p1 } = await start();
    const k = device('Kiosk K', 'cashier_kiosk', TAKEAWAY);
    const t = device('Tablet T', 'tablet', { access: 'everyone', screens: ['takeaway'] });
    device('Dine-in kiosk', 'cashier_kiosk', { access: 'everyone', screens: ['dine_in', 'cashier'] });
    const order_id = appendOrder(hub, { order_type: 'takeaway', placed_by: 'S_CASH', lines: [{ order_item_id: 'A1', item_id: FX.naan }, { order_item_id: 'A2', item_id: FX.naan }] }).order_id;
    cook(order_id, ['A1', 'A2']);
    const r = await send(p1, 'MarkReadyToServe', { order_id, point_id: 'P1' });
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    const [c] = counterAlerts(order_id);
    expect(counterAlerts(order_id)).toHaveLength(1);
    expect(c).toMatchObject({
      state: 'open',
      dedupe_key: `counter-ready:${order_id}`,
      target: { kind: 'person', staff_id: 'S_CASH' },
      values: { order_id, point_id: 'P1', table_id: '', window_ms: 60_000, counter_screen: 'takeaway' },
      display: { table_code: '#1', point_code: 'Pass', kind_label_key: 'alert.ready_to_serve' },
      details: { identifier: '#1', lines: [{ name: 'Naan', quantity: 1, state: 'ready' }, { name: 'Naan', quantity: 1, state: 'ready' }] }, // grouped by part_of only, as the point card
    });
    expect(c!.alert_id).not.toBe(r.result!.alert_id); // the point Ready keeps its own alert
    const rows = stepRecipients(c!.alert_id);
    expect(rows.filter((x) => x.staff_id !== null).map((x) => x.staff_id)).toEqual(['S_CASH']);
    // every unrevoked device whose current profile shows `takeaway` (the Cooks' Pass tablets' legacy profiles do too)
    const shown = rows.flatMap((x) => (x.device_id === null ? [] : [x.device_id]));
    const takeawayScreens = (hub.deps.db.prepare("SELECT p.device_id FROM device_profiles p JOIN devices d USING (device_id) WHERE d.revoked_at IS NULL AND EXISTS (SELECT 1 FROM json_each(p.screens) WHERE value = 'takeaway')").all() as Array<{ device_id: string }>).map((r) => r.device_id);
    expect(shown.sort()).toEqual(takeawayScreens.sort());
    expect(shown).toEqual(expect.arrayContaining([k, t]));
    expect(epoch(order_id)).toEqual({ bag_ready_since: recordedAt(c!.alert_id), bag_ready_window_ms: 60_000, alert_id: c!.alert_id, point_id: 'P1' });
    // a dine-in order never enters this path
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    const dine = appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT1', lines: [{ order_item_id: 'D1', item_id: FX.naan }] }).order_id;
    cook(dine, ['D1']);
    expect((await send(p1, 'MarkReadyToServe', { order_id: dine, point_id: 'P1' })).status).toBe(200);
    expect(counterAlerts(dine)).toEqual([]);
    expect(epoch(dine)).toBeUndefined();
  });

  it('[03b v1.0.54 TR-1; QA P9-57] a carried Token 1 still cooking and a new Token 1 of the same date are two bags: the new one is announced when it is ready', async () => {
    const { p1 } = await start();
    device('Kiosk K', 'cashier_kiosk', TAKEAWAY);
    const old = appendOrder(hub, { order_type: 'takeaway', placed_by: 'S_CASH', lines: [{ order_item_id: 'A1', item_id: FX.naan }] }).order_id;
    cook(old, ['A1'], { done: false });
    const fresh = appendOrder(hub, { order_type: 'takeaway', placed_by: 'S_CASH', lines: [{ order_item_id: 'B1', item_id: FX.naan }] }).order_id;
    // a day started again on the same date begins again at Token 1 (02b v1.0.58 O12-QA22)
    hub.deps.db.prepare('UPDATE orders SET token = 1 WHERE order_id = ?').run(fresh);
    cook(fresh, ['B1']);
    expect((await send(p1, 'MarkReadyToServe', { order_id: fresh, point_id: 'P1' })).status).toBe(200);
    expect(counterAlerts(fresh)).toHaveLength(1);
    expect(epoch(fresh)).toBeDefined();
    expect(epoch(old)).toBeUndefined();
  });

  it('[03b v1.0.54 TR-1; 08e QA P9-65] the ready call of a carried token or delivery names its day, on the lock too; a token of the open day does not', async () => {
    const { p1 } = await start();
    device('Kiosk K', 'cashier_kiosk', TAKEAWAY);
    const place = (id: string, order_type: 'takeaway' | 'delivery' = 'takeaway', adds_to_order_id?: string) =>
      appendOrder(hub, { order_type: order_type as 'takeaway', placed_by: 'S_CASH', ...(adds_to_order_id === undefined ? {} : { adds_to_order_id }), lines: [{ order_item_id: id, item_id: FX.naan }] }).order_id;
    const old = place('A1');
    const oldDelivery = place('A2', 'delivery');
    const date = engine().business_day!.business_date;
    append(hub, [{ stream_type: 'hub', stream_id: 'branch-1', event_type: 'BusinessDayClosed', payload: {} }]);
    hub.clock.advance(60_000);
    openDay(hub, { menu: menu() });
    expect(engine().business_day!.business_date, 'the same date').toBe(date);
    hub.clock.advance(60_000);
    const fresh = place('B1');
    const more = place('B2', 'takeaway', old); // an addition made today: still the carried one
    for (const [order_id, line] of [[old, 'A1'], [oldDelivery, 'A2'], [fresh, 'B1'], [more, 'B2']] as const) cook(order_id, [line]);
    for (const order_id of [old, oldDelivery, fresh, more]) expect((await send(p1, 'MarkReadyToServe', { order_id, point_id: 'P1' })).status).toBe(200);
    const day = `${Number(date.slice(8))} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(date.slice(5, 7)) - 1]}`;
    const code = (order_id: string) => counterAlerts(order_id).at(-1)!.display.table_code;
    const carriedCall = [...counterAlerts(old), ...counterAlerts(more)].at(-1)!; // one bag, one call
    expect(carriedCall.display.table_code).toMatch(new RegExp(`^#\\d+ ${day}$`));
    expect(code(oldDelivery)).toMatch(new RegExp(`^D\\d+ ${day}$`));
    expect(code(fresh)).toMatch(/^#\d+$/);
    // the Pass's own Ready of the carried token too
    const own = (hub.deps.db.prepare("SELECT display_json FROM alerts WHERE kind = 'ready_to_serve' AND subject_stream_id = ? AND json_extract(values_json, '$.counter_screen') IS NULL").pluck().all(old) as string[]).map((x) => (JSON.parse(x) as { table_code: string }).table_code);
    expect(own.length).toBeGreaterThan(0);
    for (const c of own) expect(c).toMatch(new RegExp(`^#\\d+ ${day}$`));
  });

  it('[03b v1.0.54 TR-1] orders without a bill_key (an old log) are in their own bag, joined by date and token as before', async () => {
    const { p1 } = await start();
    device('Kiosk K', 'cashier_kiosk', TAKEAWAY);
    const a = appendOrder(hub, { order_type: 'takeaway', placed_by: 'S_CASH', lines: [{ order_item_id: 'A1', item_id: FX.naan }] }).order_id;
    const b = appendOrder(hub, { order_type: 'takeaway', placed_by: 'S_CASH', adds_to_order_id: a, lines: [{ order_item_id: 'B1', item_id: FX.naan }] }).order_id;
    hub.deps.db.prepare('UPDATE orders SET bill_key = NULL WHERE order_id IN (?, ?)').run(a, b);
    cook(a, ['A1']);
    cook(b, ['B1']);
    expect((await send(p1, 'MarkReadyToServe', { order_id: a, point_id: 'P1' })).status).toBe(200);
    expect(counterAlerts(a)).toEqual([]); // the bag still waits for its second order
    expect((await send(p1, 'MarkReadyToServe', { order_id: b, point_id: 'P1' })).status).toBe(200);
    expect([...counterAlerts(a), ...counterAlerts(b)].filter((x) => x.state === 'open')).toHaveLength(1);
    expect(epoch(a)).toBeDefined();
    expect(epoch(b)).toBeDefined();
  });

  it('#99 statements: the Ready command plus at most two batched reads for R8, outside 01d\'s raise / close', async () => {
    const { p1 } = await start();
    const order_id = appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'A1', item_id: FX.naan }] }).order_id;
    cook(order_id, ['A1']);
    const counter = statementCounter(hub.deps.db);
    let inAlerts = 0;
    for (const name of ['raise', 'raiseMany', 'close', 'closeMany'] as const) {
      const original = alerts[name] as (...args: unknown[]) => unknown;
      vi.spyOn(alerts, name).mockImplementation(((...args: unknown[]) => {
        const before = counter.count;
        try {
          return original(...args);
        } finally {
          inAlerts += counter.count - before;
        }
      }) as never);
    }
    const { registerBagReadyProbe } = await import('../../src/kds/bag-ready');
    let reconcile = -1;
    registerBagReadyProbe((n) => (reconcile = n));
    expect((await send(p1, 'MarkReadyToServe', { order_id, point_id: 'P1' })).status).toBe(200);
    expect(counterAlerts(order_id)).toHaveLength(1);
    expect(reconcile, 'reconciliation reads (01d raise excluded)').toBeLessThanOrEqual(2);
    expect(inAlerts).toBeGreaterThan(0);
    registerBagReadyProbe(null);
  });

  it('#100: the placer on counter kiosk K and cashier Q on L get one card of the counter alert ("#1", details.lines) and nothing of the point Ready; a signed-out kiosk M gets the lock', async () => {
    const { p1 } = await start();
    const k = device('Kiosk K', 'cashier_kiosk', TAKEAWAY);
    const l = device('Kiosk L', 'cashier_kiosk', TAKEAWAY);
    const m = device('Kiosk M', 'cashier_kiosk', TAKEAWAY);
    const kWs = await socket(k, signIn('S_CASH', k).token);
    const lWs = await socket(l, signIn('S_MGR', l).token);
    const mWs = await socket(m);
    const order_id = appendOrder(hub, { order_type: 'takeaway', placed_by: 'S_CASH', lines: [{ order_item_id: 'A1', item_id: FX.naan }] }).order_id;
    cook(order_id, ['A1']);
    const r = await send(p1, 'MarkReadyToServe', { order_id, point_id: 'P1' });
    await fence();
    const [c] = counterAlerts(order_id);
    for (const ws of [kWs, lWs]) {
      const views = alertFrames(ws, c!.alert_id);
      expect(views).toHaveLength(1);
      expect(views[0]!.card).toMatchObject({ table_code: '#1', details: { identifier: '#1', lines: [{ name: 'Naan', quantity: 1, state: 'ready' }] } });
      expect(alertFrames(ws, r.result!.alert_id as string)).toEqual([]);
    }
    const lock = alertFrames(mWs, c!.alert_id);
    expect(lock).toHaveLength(1);
    expect(lock[0]).not.toHaveProperty('card');
    expect(lock[0]!.lock).toMatchObject({ kind_label_key: 'alert.ready_to_serve.lock', table_code: '#1', point_code: 'Pass' });
  });

  it('#102 / 01d #113: B Ready before A finishes → silent; A Ready → one counter alert; Undo B → it closes and the epoch goes, A keeps its Ready; B Ready again → a new step 0 and epoch', async () => {
    const { p1, p2 } = await start();
    const order_id = appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'A1', item_id: FX.naan }, { order_item_id: 'G1', item_id: 'I_GRILL' }] }).order_id;
    cook(order_id, ['G1']);
    cook(order_id, ['A1'], { done: false });
    expect((await send(p2, 'MarkReadyToServe', { order_id, point_id: 'P2' })).status).toBe(200);
    expect(counterAlerts(order_id)).toEqual([]);
    append(hub, [on(order_id, 'ItemDone', { order_item_id: 'A1', done_at: hub.clock.branchNow(), source: 'tap' })]);
    expect(counterAlerts(order_id), 'A done but not Ready: still silent').toEqual([]);
    expect((await send(p1, 'MarkReadyToServe', { order_id, point_id: 'P1' })).status).toBe(200);
    const [first] = counterAlerts(order_id);
    expect(counterAlerts(order_id)).toHaveLength(1);
    expect(first!.values.point_id, 'escalation at the completing Ready').toBe('P1');
    expect(epoch(order_id)).toMatchObject({ alert_id: first!.alert_id });

    expect((await send(p2, 'UndoReadyToServe', { order_id, point_id: 'P2' })).status).toBe(200);
    expect(counterAlerts(order_id)[0]).toMatchObject({ state: 'closed', close_reason: 'obsolete' });
    expect(epoch(order_id)).toBeUndefined();
    expect(hub.deps.db.prepare("SELECT ready_at IS NOT NULL AS r FROM pass_orders WHERE order_id = ? AND point_id = 'P1'").get(order_id)).toEqual({ r: 1 });

    hub.clock.advance(5_000);
    expect((await send(p2, 'MarkReadyToServe', { order_id, point_id: 'P2' })).status).toBe(200);
    const all = counterAlerts(order_id);
    expect(all).toHaveLength(2);
    expect(all[1]).toMatchObject({ state: 'open', values: { point_id: 'P2' } });
    expect(epoch(order_id)).toMatchObject({ alert_id: all[1]!.alert_id, bag_ready_since: recordedAt(all[1]!.alert_id) });
    expect(bagEvents(order_id).map((x) => x === null)).toEqual([false, true, false]);
  });

  it('#103: a line made un-done closes the counter alert and the epoch in that commit; done again → one fresh epoch; a repeated check of a complete epoch writes nothing, also after the alert expired', async () => {
    const { p1 } = await start();
    const order_id = appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'A1', item_id: FX.naan }, { order_item_id: 'A2', item_id: FX.naan }] }).order_id;
    cook(order_id, ['A1', 'A2']);
    await send(p1, 'MarkReadyToServe', { order_id, point_id: 'P1' });
    append(hub, [on(order_id, 'ItemDoneUndone', { order_item_id: 'A2' })]);
    expect(counterAlerts(order_id)[0]).toMatchObject({ state: 'closed', close_reason: 'obsolete' });
    expect(epoch(order_id)).toBeUndefined();
    append(hub, [on(order_id, 'ItemDone', { order_item_id: 'A2', done_at: hub.clock.branchNow(), source: 'tap' })]);
    expect(counterAlerts(order_id)).toHaveLength(2);
    const fresh = counterAlerts(order_id)[1]!;
    // repeated checks (another event on the order) write nothing
    const before = bagEvents(order_id).length;
    append(hub, [on(order_id, 'ItemStarted', { order_item_id: 'A1', started_at: hub.clock.branchNow(), source: 'tap' })]);
    expect(bagEvents(order_id)).toHaveLength(before);
    // day-close expiry keeps the pair and never re-alerts
    append(hub, [{ stream_type: 'hub', stream_id: 'branch-1', event_type: 'AlertClosed', payload: { alert_id: fresh.alert_id, reason: 'expired', by_staff_id: null, note: null } }]);
    expect(epoch(order_id)).toMatchObject({ alert_id: null });
    append(hub, [on(order_id, 'ItemStarted', { order_item_id: 'A2', started_at: hub.clock.branchNow(), source: 'tap' })]);
    expect(counterAlerts(order_id)).toHaveLength(2);
    // a new incompleteness clears the pair even after expiry
    append(hub, [on(order_id, 'ItemDoneUndone', { order_item_id: 'A1' })]);
    expect(epoch(order_id)).toBeUndefined();
  });

  it('#106 / #123: a Handover-only Ready (alert_id null) or a direct serve without any Ready starts no counter alert', async () => {
    const { p1 } = await start();
    const order_id = appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'A1', item_id: FX.naan }] }).order_id;
    cook(order_id, ['A1']);
    const h = await send(p1, 'Handover', { order_id, point_id: 'P1', receiver_staff_id: RECEIVER });
    expect(h.status, JSON.stringify(h.error)).toBe(200);
    expect(counterAlerts(order_id)).toEqual([]);
    const other = appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'B1', item_id: FX.naan }] }).order_id;
    cook(other, ['B1']);
    serveLines(hub, other, ['B1']);
    expect(counterAlerts(other)).toEqual([]);
    expect(bagEvents(other)).toEqual([]);
  });

  it('#124: parking — Handover keeps the Ready; the estimate serves the lines → pass_closures closes the point Ready and the reconciliation closes R8 done and clears the clock', async () => {
    const { p1 } = await start();
    const order_id = appendOrder(hub, { order_type: 'parking', car_number: 'LEB 1', lines: [{ order_item_id: 'A1', item_id: FX.naan }] }).order_id;
    cook(order_id, ['A1']);
    const r = await send(p1, 'MarkReadyToServe', { order_id, point_id: 'P1' });
    const [c] = counterAlerts(order_id);
    expect(c).toMatchObject({ values: { counter_screen: 'parking' }, display: { table_code: 'PARKING' } });
    expect((await send(p1, 'Handover', { order_id, point_id: 'P1', receiver_staff_id: RECEIVER })).status).toBe(200);
    expect(hub.deps.db.prepare('SELECT state FROM alerts WHERE alert_id = ?').get(r.result!.alert_id)).toEqual({ state: 'open' });
    serveLines(hub, order_id, ['A1'], 'estimated');
    expect(counterAlerts(order_id)[0]).toMatchObject({ state: 'closed', close_reason: 'done' });
    expect(epoch(order_id)).toBeUndefined();
    const now = hub.clock.branchNow();
    hub.deps.writer.run((tx) => tx.append(passClosuresTick.intents(tx, tx.state as EngineState, now)));
    expect(hub.deps.db.prepare('SELECT state, close_reason FROM alerts WHERE alert_id = ?').get(r.result!.alert_id)).toEqual({ state: 'closed', close_reason: 'done' });
  });

  it('#111 / #116 (R8): a time-held station-less line blocks the counter alert after engine Done and Ready; the deadline tick rechecks at the pickup time and raises once', async () => {
    const { p1 } = await start();
    const pickup = hub.clock.branchNow() + 3_600_000;
    const order_id = appendOrder(hub, {
      order_type: 'takeaway',
      pickup_at_ms: pickup,
      lines: [{ order_item_id: 'A1', item_id: FX.naan }, { order_item_id: 'C1', item_id: FX.optionItem, item: { station_id: null } }],
    }).order_id;
    cook(order_id, ['A1']);
    expect((await send(p1, 'MarkReadyToServe', { order_id, point_id: 'P1' })).status).toBe(200);
    expect(counterAlerts(order_id), 'the station-less Cola is held until the pickup').toEqual([]);
    const tick = (): boolean => {
      const now = hub.clock.branchNow();
      if (!bagReadyDeadlineTick.due(readOnlyDb(hub.deps.db), engine(), now)) return false;
      hub.deps.writer.run((tx) => tx.append(bagReadyDeadlineTick.intents(tx, tx.state as EngineState, now)));
      return true;
    };
    expect(tick(), 'before the pickup: not due').toBe(false);
    hub.clock.set(pickup);
    expect(tick()).toBe(true);
    expect(counterAlerts(order_id)).toHaveLength(1);
    expect(tick(), 'handled once').toBe(false);
  });

  // ⚠️ 03b v1.0.35 KQ21-21 (QA21-21): Token 5, pickup 12:22, ready 12:10 — at 12:12 the Pass said "Ready 2 min ago — not
  // collected". The window runs from the pickup: the epoch's since stays the ready time, its window reaches pickup + window
  it('[03b v1.0.35 KQ21-21] a bag ready before its pickup: "not collected" (amber, step 1) only from pickup + the window; since = the ready time', async () => {
    const { p1 } = await start();
    const pickup = hub.clock.branchNow() + 12 * 60_000;
    const order_id = appendOrder(hub, { order_type: 'takeaway', pickup_at_ms: pickup, lines: [{ order_item_id: 'A1', item_id: FX.naan }] }).order_id;
    cook(order_id, ['A1']);
    expect((await send(p1, 'MarkReadyToServe', { order_id, point_id: 'P1' })).status).toBe(200);
    const [c] = counterAlerts(order_id);
    const since = recordedAt(c!.alert_id);
    expect(epoch(order_id)).toMatchObject({ bag_ready_since: since, bag_ready_window_ms: pickup - since + 60_000 });
    expect(c!.values).toMatchObject({ window_ms: pickup - since + 60_000 });
    // a bag ready after its pickup (or with none) keeps the plain window
    const late = appendOrder(hub, { order_type: 'takeaway', pickup_at_ms: hub.clock.branchNow() - 60_000, lines: [{ order_item_id: 'B1', item_id: FX.naan }] }).order_id;
    cook(late, ['B1']);
    expect((await send(p1, 'MarkReadyToServe', { order_id: late, point_id: 'P1' })).status).toBe(200);
    expect(epoch(late)).toMatchObject({ bag_ready_window_ms: 60_000 });
  });

  it('#116 (R8): Boost before the pickup clears the station-less hold, so the bag is complete at once', async () => {
    const { p1 } = await start();
    const order_id = appendOrder(hub, {
      order_type: 'takeaway',
      pickup_at_ms: hub.clock.branchNow() + 3_600_000,
      lines: [{ order_item_id: 'A1', item_id: FX.naan }, { order_item_id: 'C1', item_id: FX.optionItem, item: { station_id: null } }],
    }).order_id;
    cook(order_id, ['A1']);
    await send(p1, 'MarkReadyToServe', { order_id, point_id: 'P1' });
    expect(counterAlerts(order_id)).toEqual([]);
    append(hub, [on(order_id, 'OrderBoosted', { order_id })]);
    expect(counterAlerts(order_id)).toHaveLength(1);
  });

  it('#105: passReadyTimesOf gives the historical point time and the separate R8 pair in one statement (none for []); bagReadyAtOf the pair; the pair is frozen against a later window change and survives a rebuild', async () => {
    const { p1, p2 } = await start();
    const order_id = appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'A1', item_id: FX.naan }, { order_item_id: 'G1', item_id: 'I_GRILL' }] }).order_id;
    const other = appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'B1', item_id: FX.naan }] }).order_id;
    cook(order_id, ['A1', 'G1']);
    await send(p1, 'MarkReadyToServe', { order_id, point_id: 'P1' });
    hub.clock.advance(4_000);
    await send(p2, 'MarkReadyToServe', { order_id, point_id: 'P2' });
    const [c] = counterAlerts(order_id);
    const since = recordedAt(c!.alert_id);
    const counter = statementCounter(hub.deps.db);
    expect(passReadyTimesOf(hub.deps.db, [])).toEqual(new Map());
    expect(counter.count).toBe(0);
    const times = passReadyTimesOf(hub.deps.db, [order_id, other]);
    expect(counter.count).toBe(1);
    expect(times).toEqual(
      new Map([
        [order_id, { ready_at: readyAtOf(hub.deps.db, [order_id]).get(order_id)!, bag_ready_since: since, bag_ready_window_ms: 60_000 }],
        [other, { ready_at: null, bag_ready_since: null, bag_ready_window_ms: null }],
      ]),
    );
    counter.reset();
    expect(bagReadyAtOf(hub.deps.db, [order_id, other])).toEqual(new Map([[order_id, { bag_ready_since: since, bag_ready_window_ms: 60_000 }]]));
    expect(counter.count).toBe(1);
    // a later window change does not move the stored pair
    const { branchConfig } = await import('../../src/sync/branch-config-holder');
    const cfg = branchConfig()!;
    swapBranchConfig({ config: { ...cfg, engine_settings: { ...cfg.engine_settings, ready_window_ms: 120_000 } }, snapshotHash: 'e'.repeat(64), configVersion: cfg.config_version, snapshotSchemaVersion: 4, appliedAt: hub.clock.branchNow() });
    append(hub, [on(order_id, 'ItemStarted', { order_item_id: 'A1', started_at: hub.clock.branchNow(), source: 'tap' })]);
    expect(bagReadyAtOf(hub.deps.db, [order_id]).get(order_id)).toEqual({ bag_ready_since: since, bag_ready_window_ms: 60_000 });
    // rebuild reproduces the pair
    hub.deps.db.prepare("DELETE FROM projection_checkpoints WHERE projection = 'pass'").run();
    const fresh = createProjectionRegistry();
    registerKdsProjections(fresh);
    fresh.catchUp(hub.deps.db, 'branch-1');
    expect(bagReadyAtOf(hub.deps.db, [order_id]).get(order_id)).toEqual({ bag_ready_since: since, bag_ready_window_ms: 60_000 });
  });

  it('§6.15 / §6.16 / §6.22: the pair rides on point_view and on point_lines metadata; PassBagReadyChanged reaches the Passes of the order\'s points and its counter devices only', async () => {
    const { p1, p2 } = await start();
    const k = device('Kiosk K', 'cashier_kiosk', TAKEAWAY);
    const dineKiosk = device('Dine-in kiosk', 'cashier_kiosk', { access: 'everyone', screens: ['dine_in', 'cashier'] });
    const order_id = appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'A1', item_id: FX.naan }] }).order_id;
    cook(order_id, ['A1']);
    devices.set(p1.deviceId, p1.token); // the fence reaches the Pass tablet too
    const live = await connectWs(hub.app);
    clients.push(live);
    live.send({ type: 'auth', device_token: p1.token, session_token: p1.sessionToken });
    await live.untilCount(1);
    await send(p1, 'MarkReadyToServe', { order_id, point_id: 'P1' });
    await fence();
    const [c] = counterAlerts(order_id);
    const since = recordedAt(c!.alert_id);
    const meta = live.messages.flatMap((m) => {
      const f = m as { type?: string; orders?: Array<Record<string, unknown>> };
      return f.type === 'point_lines' && f.orders !== undefined ? f.orders : [];
    });
    expect(meta.filter((o) => o.order_id === order_id).at(-1)).toMatchObject({ bag_ready_since: since, bag_ready_window_ms: 60_000 });
    const again = await connectWs(hub.app);
    clients.push(again);
    again.send({ type: 'auth', device_token: p1.token, session_token: p1.sessionToken });
    await again.untilCount(1);
    const view = (again.messages[0] as { state: { point_view: { orders: Array<Record<string, unknown>> } } }).state.point_view;
    expect(view.orders.find((o) => o.order_id === order_id)).toMatchObject({ bag_ready_since: since, bag_ready_window_ms: 60_000 });
    // the audience of PassBagReadyChanged
    const ev = hub.deps.db.prepare("SELECT * FROM events WHERE event_type = 'PassBagReadyChanged' AND stream_id = ?").get(order_id) as Record<string, unknown>;
    const event = { ...ev, payload: JSON.parse(String(ev.payload)) } as never;
    const staff = (deviceId: string): SocketCtx => ({ deviceId, deviceType: 'tablet', sessionId: `X_${deviceId}`, kind: 'staff', staffId: 'S_CASH', stationId: null, asOfSeq: 0 });
    expect(audienceAllows(event, staff(p1.deviceId))).toBe(true);
    expect(audienceAllows(event, staff(k))).toBe(true);
    void p2;
    const otherPass = pairPassTablet(hub, { pointId: 'P2' }).deviceId; // no profile: not a counter device
    expect(audienceAllows(event, staff(otherPass))).toBe(false);
    expect(audienceAllows(event, staff(dineKiosk))).toBe(false);
  });
});

// L-CLOSE-1 checklist (03b v1.0.16 §3.5 Closing, R3-B-3): the counter alert of an order the engine drops by time (a
// complete, uncollected bag: no tap for order_abandon_ms) closes at the next pass_closures pass, which is due then: the
// point Ready closes `done` ("or its order leaves the engine") and the same transaction's reconcile closes the counter
// alert `done` and clears the R8 pair. No event names the drop itself.
describe('[03b §3.5 Closing] the counter alert of an order the engine drops by time', () => {
  it('a complete takeaway bag, Ready, never collected; the engine drops the order → pass_closures is due and closes the point Ready and the counter alert done, the epoch cleared', async () => {
    const { isOrderInEngine } = await import('@pos/engine');
    const { p1 } = await start();
    device('Kiosk K', 'cashier_kiosk', TAKEAWAY);
    const order_id = appendOrder(hub, { order_type: 'takeaway', placed_by: 'S_CASH', lines: [{ order_item_id: 'A1', item_id: FX.naan }] }).order_id;
    cook(order_id, ['A1']);
    expect((await send(p1, 'MarkReadyToServe', { order_id, point_id: 'P1' })).status).toBe(200);
    expect(counterAlerts(order_id)).toMatchObject([{ state: 'open' }]);
    expect(epoch(order_id)).toBeDefined();
    const now0 = hub.clock.branchNow();
    expect(passClosuresTick.due(readOnlyDb(hub.deps.db), engine(), now0)).toBe(false);
    hub.clock.advance(6 * 3_600_000);
    const now = hub.clock.branchNow();
    expect(isOrderInEngine(engine(), order_id, now)).toBe(false);
    expect(passClosuresTick.due(readOnlyDb(hub.deps.db), engine(), now)).toBe(true);
    hub.deps.writer.run((tx) => tx.append(passClosuresTick.intents(tx, tx.state as EngineState, now)));
    expect(counterAlerts(order_id)).toMatchObject([{ state: 'closed', close_reason: 'done' }]);
    expect(epoch(order_id)).toBeUndefined();
    expect(hub.deps.db.prepare('SELECT ready_alert_id FROM pass_orders WHERE order_id = ?').get(order_id)).toEqual({ ready_alert_id: null });
  });
});

// ---- 02b-tk L-CLOSE-2: 03b v1.0.16 test 101 with the real ready_to_serve kind (§3.5, §6.21; 01d v1.3.7 counter row) ---

describe('[03b #101] the counter alert steps (real ready_to_serve kind)', () => {
  const steps = (alert_id: string): Array<{ step: number; event: string; recipients: Array<{ staff_id: string | null; device_id: string | null }> }> =>
    (hub.deps.db.prepare("SELECT event_type, payload FROM events WHERE event_type IN ('AttemptSent', 'EscalationStepped') AND json_extract(payload, '$.alert_id') = ? ORDER BY seq").all(alert_id) as Array<{ event_type: string; payload: string }>).map((r) => {
      const p = JSON.parse(r.payload) as { step: number; recipients: Array<{ staff_id: string | null; device_id: string | null }> };
      return { step: p.step, event: r.event_type, recipients: p.recipients };
    });
  const devicesOf = (rs: Array<{ device_id: string | null }>) => rs.map((r) => r.device_id).filter((d): d is string => d !== null);
  async function tickAt(t: number): Promise<void> {
    const { alertsTick } = await import('../../src/alerts/tick');
    hub.clock.set(t);
    hub.deps.writer.run((tx) => tx.append(alertsTick.intents(tx, tx.state as never, t)));
  }

  it('1× → step 1 to the placer and the counter; 2× → EscalationStepped to the point\'s devices, the managers and the counter; a kiosk bound to the point with takeaway is listed once; revoked / added devices follow each step', async () => {
    const { p1 } = await start();
    const k = device('Kiosk K', 'cashier_kiosk', TAKEAWAY);
    const gone = device('Kiosk G', 'cashier_kiosk', TAKEAWAY);
    const bound = device('Kiosk B', 'cashier_kiosk', { ...TAKEAWAY, point_id: 'P1' });
    const late = device('Tablet L', 'tablet', { access: 'everyone', screens: ['dine_in'] });
    const order_id = appendOrder(hub, { order_type: 'takeaway', placed_by: 'S_CASH', lines: [{ order_item_id: 'A1', item_id: FX.naan }] }).order_id;
    cook(order_id, ['A1']);
    expect((await send(p1, 'MarkReadyToServe', { order_id, point_id: 'P1' })).status).toBe(200);
    const [c] = counterAlerts(order_id);
    const raisedAt = recordedAt(c!.alert_id);
    const window = c!.values.window_ms as number;
    expect(devicesOf(steps(c!.alert_id)[0]!.recipients)).toEqual(expect.arrayContaining([k, gone, bound]));
    // between step 0 and step 1: one counter device revoked, a tablet given the takeaway screen
    hub.deps.db.prepare('UPDATE devices SET revoked_at = ? WHERE device_id = ?').run(hub.clock.branchNow(), gone);
    const { loadDeviceProfiles } = await import('../../src/auth/device-profile');
    loadDeviceProfiles(hub.deps.db);
    const { appendDeviceProfile } = await import('../helpers/test-hub');
    appendDeviceProfile(hub, late, { access: 'everyone', screens: ['takeaway'] });
    await tickAt(raisedAt + window);
    const s1 = steps(c!.alert_id).find((s) => s.step === 1)!;
    expect(s1.event).toBe('AttemptSent');
    expect(s1.recipients.map((r) => r.staff_id)).toContain('S_CASH');
    expect(devicesOf(s1.recipients)).toEqual(expect.arrayContaining([k, late, bound]));
    expect(devicesOf(s1.recipients)).not.toContain(gone);
    await tickAt(raisedAt + 2 * window);
    const s2 = steps(c!.alert_id).find((s) => s.step === 2)!;
    expect(s2.event).toBe('EscalationStepped');
    const ds = devicesOf(s2.recipients);
    expect(ds).toEqual(expect.arrayContaining([p1.deviceId, k, bound]));
    expect(ds.filter((d) => d === bound)).toHaveLength(1); // a point device and a counter device: listed once
    expect(s2.recipients.map((r) => r.staff_id)).toContain(RECEIVER); // the managers
  });

  it('the bag served (MarkServed) before 1× → pass_closures closes it done, no step 1; a per-point Ready (no counter_screen) steps as v1.0.15: no counter device', async () => {
    const { p1 } = await start();
    const k = device('Kiosk K', 'cashier_kiosk', TAKEAWAY);
    const order_id = appendOrder(hub, { order_type: 'takeaway', placed_by: 'S_CASH', lines: [{ order_item_id: 'A1', item_id: FX.naan }] }).order_id;
    cook(order_id, ['A1']);
    expect((await send(p1, 'MarkReadyToServe', { order_id, point_id: 'P1' })).status).toBe(200);
    const [c] = counterAlerts(order_id);
    const point = hub.deps.db.prepare("SELECT alert_id FROM alerts WHERE kind = 'ready_to_serve' AND subject_stream_id = ? AND json_extract(values_json, '$.counter_screen') IS NULL").get(order_id) as { alert_id: string };
    // the point Ready's step 0 reaches no counter device
    expect(devicesOf(steps(point.alert_id)[0]!.recipients)).not.toContain(k);
    const raisedAt = recordedAt(c!.alert_id);
    serveLines(hub, order_id, ['A1']);
    const now = hub.clock.branchNow();
    hub.deps.writer.run((tx) => tx.append(passClosuresTick.intents(tx, tx.state as EngineState, now)));
    expect(counterAlerts(order_id)).toMatchObject([{ state: 'closed', close_reason: 'done' }]);
    await tickAt(raisedAt + (c!.values.window_ms as number));
    expect(steps(c!.alert_id).some((s) => s.step === 1)).toBe(false);
  });
});

// ---- 02b-tk L-CLOSE-2: 03b v1.0.16 tests 102, 103 open cases (R3-B-3) ----------------------------------------------

describe('[03b #102 #103] counter invalidation by a return and re-arm by an extending Ready', () => {
  async function tickAt(t: number): Promise<void> {
    const { alertsTick } = await import('../../src/alerts/tick');
    hub.clock.set(t);
    hub.deps.writer.run((tx) => tx.append(alertsTick.intents(tx, tx.state as never, t)));
  }
  const attempts = (alert_id: string) =>
    hub.deps.db.prepare("SELECT json_extract(payload, '$.step') AS step FROM events WHERE event_type IN ('AttemptSent', 'EscalationStepped') AND json_extract(payload, '$.alert_id') = ? ORDER BY seq").all(alert_id) as Array<{ step: number }>;

  it('#102: after Undo B the closed counter alert never steps (1×, 2×): zero repeats on the counter; the surviving point Ready steps without the counter', async () => {
    const { p1, p2 } = await start();
    const k = device('Kiosk K', 'cashier_kiosk', TAKEAWAY);
    const order_id = appendOrder(hub, { order_type: 'takeaway', placed_by: 'S_CASH', lines: [{ order_item_id: 'A1', item_id: FX.naan }, { order_item_id: 'G1', item_id: 'I_GRILL' }] }).order_id;
    cook(order_id, ['G1']);
    cook(order_id, ['A1']);
    await send(p2, 'MarkReadyToServe', { order_id, point_id: 'P2' });
    await send(p1, 'MarkReadyToServe', { order_id, point_id: 'P1' });
    const [counter] = counterAlerts(order_id);
    const window = counter!.values.window_ms as number;
    const raisedAt = recordedAt(counter!.alert_id);
    expect((await send(p2, 'UndoReadyToServe', { order_id, point_id: 'P2' })).status).toBe(200);
    await tickAt(raisedAt + window);
    await tickAt(raisedAt + 2 * window);
    expect(attempts(counter!.alert_id).map((a) => a.step)).toEqual([0]);
    // the point Ready at P1 survives and steps; no counter device is ever among its recipients
    const pa = (hub.deps.db.prepare("SELECT ready_alert_id FROM pass_orders WHERE order_id = ? AND point_id = 'P1'").get(order_id) as { ready_alert_id: string }).ready_alert_id;
    const recips = (hub.deps.db.prepare("SELECT payload FROM events WHERE event_type IN ('AttemptSent', 'EscalationStepped') AND json_extract(payload, '$.alert_id') = ?").all(pa) as Array<{ payload: string }>).flatMap(
      (r) => (JSON.parse(r.payload) as { recipients: Array<{ device_id: string | null }> }).recipients.map((x) => x.device_id),
    );
    expect(recips).not.toContain(k);
  });

  it('#102 / #103: a remake on a complete bag closes the counter alert and the epoch in that commit; the remade line done and an extending Ready start one fresh epoch', async () => {
    const { p1 } = await start();
    const order_id = appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'A1', item_id: FX.naan }, { order_item_id: 'A2', item_id: FX.naan }] }).order_id;
    cook(order_id, ['A1', 'A2']);
    serveLines(hub, order_id, ['A2']); // A2 handed, A1 waiting: the bag is complete
    await send(p1, 'MarkReadyToServe', { order_id, point_id: 'P1' });
    expect(counterAlerts(order_id)).toMatchObject([{ state: 'open' }]);
    // A2 comes back as a remake: a new unmade line
    const { fakeReturnDrafts } = await import('../engine/fakes');
    const a2 = hub.deps.db.prepare("SELECT payload FROM events WHERE event_type = 'ItemAdded' AND json_extract(payload, '$.order_item_id') = 'A2'").get() as { payload: string };
    hub.deps.writer.run((tx) => tx.append(fakeReturnDrafts(tx.state as EngineState, { payload: JSON.parse(a2.payload) } as never, 'remake', tx.clock.branchNow())));
    expect(counterAlerts(order_id)[0]).toMatchObject({ state: 'closed', close_reason: 'obsolete' });
    expect(epoch(order_id)).toBeUndefined();
    // the remade line cooked and done, then an extending Ready: one fresh counter alert and epoch
    cook(order_id, ['A2R']);
    hub.clock.advance(5_000);
    expect((await send(p1, 'MarkReadyToServe', { order_id, point_id: 'P1' })).status).toBe(200);
    const all = counterAlerts(order_id);
    expect(all.filter((a) => a.state === 'open')).toHaveLength(1);
    expect(epoch(order_id)).toMatchObject({ alert_id: all.at(-1)!.alert_id });
  });
});

// ---- 02b-tk L-CLOSE-3: 03b v1.0.16 test 103 "Undo-rest" (§6.6 Undo after an extending press; R3-B-3) ---------------

describe('[03b #103] Undo-rest after an extending press', () => {
  it('Undo of the extending press keeps the point remainder Ready (a new alert for the rest) but closes the counter alert and clears the epoch: the added line is uncovered again', async () => {
    const { p1 } = await start();
    const order_id = appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'A1', item_id: FX.naan }, { order_item_id: 'A2', item_id: FX.naan }] }).order_id;
    cook(order_id, ['A1']);
    // the first press: A1 only (A2 not fired yet; ⚠️ 03b v1.0.23 KQ1-2: a cooking A2 refuses) → a point Ready, no
    // counter alert (the bag is incomplete)
    expect((await send(p1, 'MarkReadyToServe', { order_id, point_id: 'P1', order_item_ids: ['A1'] })).status).toBe(200);
    expect(counterAlerts(order_id)).toEqual([]);
    // A2 cooked and done; the extending press adds it → the bag is complete: one counter alert and an epoch
    cook(order_id, ['A2']);
    expect((await send(p1, 'MarkReadyToServe', { order_id, point_id: 'P1' })).status).toBe(200);
    const [counter] = counterAlerts(order_id);
    expect(counter).toMatchObject({ state: 'open' });
    expect(epoch(order_id)).toBeDefined();
    // Undo-rest: the extending press is taken back; A1 stays Ready at the point (a new alert for the rest)
    const undo = await send(p1, 'UndoReadyToServe', { order_id, point_id: 'P1' });
    expect(undo.status, JSON.stringify(undo.error)).toBe(200);
    const members = hub.deps.db.prepare("SELECT order_item_id FROM pass_ready_lines WHERE order_id = ? AND point_id = 'P1' AND settled_at IS NULL ORDER BY order_item_id").pluck().all(order_id);
    expect(members).toEqual(['A1']);
    expect(hub.deps.db.prepare("SELECT ready_alert_id IS NOT NULL AS open FROM pass_orders WHERE order_id = ? AND point_id = 'P1'").get(order_id)).toEqual({ open: 1 });
    // A2 is done but in no Ready: the counter clock stops
    expect(counterAlerts(order_id)[0]).toMatchObject({ state: 'closed', close_reason: 'obsolete' });
    expect(epoch(order_id)).toBeUndefined();
  });
});

// ---- 02b-tk L-CLOSE-3: 03b v1.0.16 test 108 with the real ready_to_serve kind (§6.21; 01d v1.3.7 counter row) -----

describe('[03b #108] reconnect with the real counter alert', () => {
  it('K\'s staff socket reconnects → the alerts catch-up carries the open counter alert as a card; its alert-mode socket → an alerts_open row (lock, no card); kiosk M signs in → its 02b catch-up shows the bag', async () => {
    const { p1 } = await start();
    const k = device('Kiosk K', 'cashier_kiosk', TAKEAWAY);
    const m = device('Kiosk M', 'cashier_kiosk', TAKEAWAY);
    const order_id = appendOrder(hub, { order_type: 'takeaway', placed_by: 'S_CASH', lines: [{ order_item_id: 'A1', item_id: FX.naan }] }).order_id;
    cook(order_id, ['A1']);
    expect((await send(p1, 'MarkReadyToServe', { order_id, point_id: 'P1' })).status).toBe(200);
    const [counter] = counterAlerts(order_id);
    // K, signed in: the catch-up's alerts part carries it as a card
    const staffK = await socket(k, signIn('S_CASH', k).token);
    const first = staffK.messages[0] as { type: string; state: { alerts?: { alerts: Array<Record<string, unknown>> }; orders?: { orders: Array<{ order_id: string }> } } };
    expect(first.type).toBe('catch_up');
    const row = first.state.alerts!.alerts.find((r) => r.alert_id === counter!.alert_id);
    expect(row).toBeDefined();
    expect(row).toHaveProperty('card');
    // K's alert-mode socket (no session): alerts_open with the row, no card
    const alertK = await socket(k);
    const open = alertK.messages[0] as { type: string; alerts: Array<Record<string, unknown>> };
    expect(open.type).toBe('alerts_open');
    const lock = open.alerts.find((a) => a.alert_id === counter!.alert_id);
    expect(lock).toBeDefined();
    expect(lock).not.toHaveProperty('card');
    // kiosk M signs in: its catch-up's 02b orders part shows the bag
    const staffM = await socket(m, signIn('S_CASH', m).token);
    const mState = (staffM.messages[0] as typeof first).state;
    expect(mState.orders!.orders.map((o) => o.order_id)).toContain(order_id);
  });
});
