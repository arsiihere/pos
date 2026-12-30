import { UNDO_DONE_MS } from '@pos/domain';
import type { EngineState } from '@pos/engine';
import type { BranchConfig } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { alerts } from '../../src/alerts/raise';
import { defineCommand } from '../../src/commands/registry';
import { commandRegistry } from '../../src/commands/route';
import { markReadyToServeCommand, undoReadyToServeCommand } from '../../src/kds/commands/ready';
import { branchConfig, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { statementCounter } from '../helpers/statement-counter';
import { createTestHub, openSession, pairDevice, type DeviceProfileInput, type TestHub } from '../helpers/test-hub';
import { connectWs, type WsClient } from '../helpers/ws-client';
import { COOK, FX, append, appendOrder, fireLines, openDay, openSeating, pairKds, serveLines, signInCook } from '../kds/fixtures';

// 03b §3.5 MarkReadyToServe / UndoReadyToServe, §6.6 (Statements 4), §6.7 (Statements 2); tests #20, #21, #23, #28.
// Orders, seatings and engine progress are real events through the writer; the commands go through the real route.

let hub: TestHub;
let counter: ReturnType<typeof statementCounter>;
let lastStatements = -1;
/** statements spent inside 01d's raise / close during the counted call (01d's own bounds, not 03b's count) */
let alertStatements = 0;
const clients: WsClient[] = [];

const POINT = 'P1';
const engine = (): EngineState => hub.deps.state.get() as EngineState;

beforeEach(async () => {
  hub = await createTestHub({ provisioned: true });
  // The real handlers under test-only names, so their own statements are counted (02a R-2D-6 pattern).
  for (const [def, type] of [
    [markReadyToServeCommand, 'TestMarkReadyCounted'],
    [undoReadyToServeCommand, 'TestUndoReadyCounted'],
  ] as const) {
    commandRegistry(hub.app).register(
      defineCommand({
        ...(def as typeof markReadyToServeCommand),
        commandType: type,
        handle(ctx, payload, cmd) {
          const before = counter.count;
          alertStatements = 0;
          try {
            return (def as typeof markReadyToServeCommand).handle(ctx, payload, cmd);
          } finally {
            lastStatements = counter.count - before - alertStatements;
          }
        },
      }),
    );
  }
  counter = statementCounter(hub.deps.db);
  lastStatements = -1;
  for (const name of ['raise', 'close'] as const) {
    const original = alerts[name] as (...args: unknown[]) => unknown;
    vi.spyOn(alerts, name).mockImplementation(((...args: unknown[]) => {
      const before = counter.count;
      try {
        return original(...args);
      } finally {
        alertStatements += counter.count - before;
      }
    }) as never);
  }
});

afterEach(async () => {
  vi.restoreAllMocks();
  for (const c of clients.splice(0)) c.close();
  swapBranchConfig(null);
  await hub.close();
});

// ------------------------------------------------------------------------------------------- seeding

const on = (order_id: string, event_type: string, payload: Record<string, unknown>) => ({ stream_type: 'order' as const, stream_id: order_id, event_type, payload });

function cook(order_id: string, ids: string[], o: { done?: boolean } = {}): void {
  const station_id = engine().lines[ids[0]!]!.station_id;
  fireLines(hub, station_id, ids);
  append(hub, ids.map((order_item_id) => on(order_id, 'ItemStarted', { order_item_id, started_at: hub.clock.branchNow() + 1_000, source: 'tap' })));
  if (o.done !== false) append(hub, ids.map((order_item_id) => on(order_id, 'ItemDone', { order_item_id, done_at: hub.clock.branchNow() + 1_000, source: 'tap' })));
}

/** Done for lines already cooking. */
const finish = (order_id: string, ids: string[]): void => {
  append(hub, ids.map((order_item_id) => on(order_id, 'ItemDone', { order_item_id, done_at: hub.clock.branchNow() + 1_000, source: 'tap' })));
};

/** A dine-in on table T2 (no zone: lines on S1, point P1), held by S_WAIT. */
function dineIn(ids: string[]): string {
  openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
  return appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT1', lines: ids.map((order_item_id) => ({ order_item_id, item_id: FX.naan })) }).order_id;
}
function takeaway(ids: string[], placed_by = 'S_WAIT'): string {
  return appendOrder(hub, { order_type: 'takeaway', placed_by, lines: ids.map((order_item_id) => ({ order_item_id, item_id: FX.naan })) }).order_id;
}

function withConfig(change: (c: BranchConfig) => BranchConfig): void {
  const next = change(branchConfig()!);
  swapBranchConfig({ config: next, snapshotHash: 'a'.repeat(64), configVersion: next.config_version, snapshotSchemaVersion: 4, appliedAt: hub.clock.branchNow() });
}

interface AlertRow {
  kind: string;
  state: string;
  close_reason: string | null;
  target_json: string;
  values_json: string;
  display_json: string;
  details_json: string | null;
  dedupe_key: string;
  subject_stream_type: string;
  subject_stream_id: string;
}
const alertRow = (alert_id: string) =>
  hub.deps.db
    .prepare('SELECT kind, state, close_reason, target_json, values_json, display_json, details_json, dedupe_key, subject_stream_type, subject_stream_id FROM alerts WHERE alert_id = ?')
    .get(alert_id) as AlertRow;
const passOrder = (order_id: string) => hub.deps.db.prepare('SELECT ready_at, ready_by, ready_alert_id, ready_table_id FROM pass_orders WHERE order_id = ? AND point_id = ?').get(order_id, POINT);
const eventCount = (): number => (hub.deps.db.prepare('SELECT COUNT(*) AS n FROM events').get() as { n: number }).n;

// ------------------------------------------------------------------------------------------- calls

interface Who {
  staffId: string | null;
  deviceId: string;
  token: string;
  sessionToken: string;
}

async function cookSignedIn(): Promise<Who> {
  const c = await signInCook(hub, { pointId: POINT });
  return { staffId: COOK.staff, deviceId: c.deviceId, token: c.token, sessionToken: c.sessionToken };
}
function staffOn(staffId: string, profile?: DeviceProfileInput): Who {
  const device = pairDevice(hub, profile === undefined ? { type: 'tablet' } : { type: 'tablet', profile });
  const session = openSession(hub, { kind: 'staff', staffId, deviceId: device.deviceId, ...(profile === undefined ? {} : { legacyProfile: false }) });
  return { staffId, deviceId: device.deviceId, token: device.token, sessionToken: session.token };
}
async function stationOn(stationId: string): Promise<Who> {
  const device = pairKds(hub, { stationId });
  const res = await hub.app.inject({ method: 'POST', url: '/auth/station', headers: { authorization: `Bearer ${device.token}` } });
  const body = res.json() as { data: { session_token: string } };
  return { staffId: null, deviceId: device.deviceId, token: device.token, sessionToken: body.data.session_token };
}
async function online(who: Who): Promise<WsClient> {
  const ws = await connectWs(hub.app);
  clients.push(ws);
  ws.send({ type: 'auth', device_token: who.token, session_token: who.sessionToken });
  await ws.untilCount(1);
  return ws;
}

interface Stored {
  event_type: string;
  stream_type: string;
  stream_id: string;
  actor_id: string | null;
  device_id: string;
  payload: Record<string, unknown>;
}
interface Reply {
  status: number;
  result: Record<string, unknown> | undefined;
  events: Stored[];
  error?: { code: string; details: Record<string, unknown> };
}

const PATHS = {
  MarkReadyToServe: 'mark-ready-to-serve',
  UndoReadyToServe: 'undo-ready-to-serve',
  TestMarkReadyCounted: 'test-mark-ready-counted',
  TestUndoReadyCounted: 'test-undo-ready-counted',
  ReturnToKitchen: 'return-to-kitchen',
} as const;
let commandSeq = 0;

async function send(who: Who, type: keyof typeof PATHS, payload: Record<string, unknown>): Promise<Reply> {
  commandSeq += 1;
  const res = await hub.app.inject({
    method: 'POST',
    url: `/commands/${PATHS[type]}`,
    headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken },
    payload: {
      command_id: `cmd-${commandSeq}`,
      tenant_id: 'tenant-a',
      branch_id: 'branch-1',
      command_type: type,
      payload,
      occurred_at: hub.clock.branchNow(),
      actor_id: who.staffId,
      device_id: who.deviceId,
    },
  });
  const body = res.json() as { data?: { event_ids: string[]; result: Record<string, unknown> }; error?: { code: string; details: Record<string, unknown> } };
  const events =
    body.data === undefined
      ? []
      : (
          hub.deps.db
            .prepare(`SELECT event_type, stream_type, stream_id, actor_id, device_id, payload AS p FROM events WHERE event_id IN (SELECT value FROM json_each(?)) ORDER BY seq`)
            .all(JSON.stringify(body.data.event_ids)) as Array<Omit<Stored, 'payload'> & { p: string }>
        ).map(({ p, ...rest }) => ({ ...rest, payload: JSON.parse(p) as Record<string, unknown> }));
  return { status: res.statusCode, result: body.data?.result, events, ...(body.error === undefined ? {} : { error: { code: body.error.code, details: body.error.details } }) };
}
const ready = (who: Who, order_id: string, o: { counted?: boolean; point_id?: string; ids?: string[] } = {}) =>
  send(who, o.counted === true ? 'TestMarkReadyCounted' : 'MarkReadyToServe', { order_id, point_id: o.point_id ?? POINT, ...(o.ids === undefined ? {} : { order_item_ids: o.ids }) });
const stage = (id: string): string => engine().lines[id]!.stage;
const naan = (n = 1) => ({ name: 'Naan', quantity: n, state: 'ready' });
const undo = (who: Who, order_id: string, o: { counted?: boolean; point_id?: string } = {}) =>
  send(who, o.counted === true ? 'TestUndoReadyCounted' : 'UndoReadyToServe', { order_id, point_id: o.point_id ?? POINT });

/** The first `alert` frame for `alert_id` on `ws` (frames go out after the commit). */
async function cardFrame(ws: WsClient, alert_id: string): Promise<Record<string, unknown>> {
  const find = () =>
    (ws.messages as Array<{ type: string; alert?: { alert_id: string } & Record<string, unknown> }>).find((m) => m.type === 'alert' && m.alert?.alert_id === alert_id)?.alert;
  for (let i = 0; i < 50 && find() === undefined; i += 1) await ws.untilCount(ws.messages.length + 1);
  return find()!;
}

// ------------------------------------------------------------------------------------------- MarkReadyToServe

describe('MarkReadyToServe (03b §3.5, §6.6)', () => {
  it('[03b #20, #77] dine-in → table_team direct on the current primary table, window_ms from settings; the alert row and the card frame carry details.identifier and lines; second tap { already: true }; 4 statements', async () => {
    openDay(hub);
    withConfig((c) => ({ ...c, engine_settings: { ...c.engine_settings, ready_window_ms: 90_000 } }));
    const waiter = staffOn('S_WAIT');
    const ws = await online(waiter);
    const cookWho = await cookSignedIn();
    const order_id = dineIn(['L1', 'L2', 'L3']);
    cook(order_id, ['L1', 'L2']);
    // ⚠️ 03b v1.0.23 KQ1-2 (D1-13): L3 is not fired, so it stays on the order (a cooking L3 refuses the Ready)

    const reply = await ready(cookWho, order_id, { counted: true });
    expect(reply.status, JSON.stringify(reply.error)).toBe(200);
    expect(lastStatements).toBe(4);
    const alert_id = reply.result!.alert_id as string;
    expect(reply.result).toEqual({ alert_id });

    const types = reply.events.map((e) => e.event_type);
    expect(types).toContain('AlertRaised');
    expect(types[types.length - 1]).toBe('ReadyToServe');
    const readyEvent = reply.events.find((e) => e.event_type === 'ReadyToServe')!;
    expect(readyEvent).toMatchObject({ stream_type: 'order', stream_id: order_id, actor_id: COOK.staff, device_id: cookWho.deviceId });
    expect(readyEvent.payload).toEqual({ order_id, point_id: POINT, order_item_ids: ['L1', 'L2'], added_ids: ['L1', 'L2'], forced_ids: [], table_id: FX.table, alert_id });
    expect(stage('L3')).toBe('added');

    const row = alertRow(alert_id);
    expect(row).toMatchObject({ kind: 'ready_to_serve', state: 'open', subject_stream_type: 'order', subject_stream_id: order_id, dedupe_key: `${order_id}:${POINT}:${FX.table}` });
    expect(JSON.parse(row.target_json)).toEqual({ kind: 'table_team', table_id: FX.table, depth: 'direct' });
    // ⚠️ 03b v1.0.23 KQ1-5 (D1-11): + table_label
    expect(JSON.parse(row.values_json)).toEqual({ order_id, point_id: POINT, table_id: FX.table, window_ms: 90_000, table_label: 'T2' });
    expect(JSON.parse(row.display_json)).toMatchObject({ table_code: null, point_code: 'Pass', kind_label_key: 'alert.ready_to_serve' });
    expect(JSON.parse(row.details_json!)).toEqual({ identifier: 'T2', lines: [naan(), naan()] });
    expect(passOrder(order_id)).toMatchObject({ ready_by: COOK.staff, ready_alert_id: alert_id, ready_table_id: FX.table });

    const card = await cardFrame(ws, alert_id);
    expect((card.card as { details: unknown }).details).toEqual({ identifier: 'T2', lines: [naan(), naan()] });

    const before = eventCount();
    const again = await ready(cookWho, order_id);
    expect(again.status).toBe(200);
    expect(again.result).toEqual({ alert_id, already: true });
    expect(eventCount()).toBe(before);
  });

  it('[03b v1.0.11 §3.5 step 5, #85] a split line\'s parts are one card entry with the summed units; separate lines stay apart; statements unchanged', async () => {
    openDay(hub);
    const cookWho = await cookSignedIn();
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1' });
    const part = (order_item_id: string, part_of: string) => ({ order_item_id, item_id: FX.naan, item: { part_of } });
    const order_id = appendOrder(hub, {
      order_type: 'dine_in',
      seating_id: 'SEAT1',
      lines: [part('N', 'N'), part('N-p2', 'N'), { order_item_id: 'K', item_id: FX.piece }, part('N-p3', 'N'), { order_item_id: 'M', item_id: FX.naan }],
    }).order_id;
    cook(order_id, ['N', 'N-p2', 'N-p3', 'M']);
    cook(order_id, ['K']);
    const reply = await ready(cookWho, order_id, { counted: true });
    expect(reply.status, JSON.stringify(reply.error)).toBe(200);
    expect(lastStatements).toBe(4);
    expect(JSON.parse(alertRow(reply.result!.alert_id as string).details_json!)).toEqual({
      identifier: 'T2',
      lines: [naan(3), { name: 'Chicken Karahi', quantity: 1, state: 'ready' }, naan()],
    });
  });

  it('[03b #20] all-digit table name → table_code and identifier "T4"; default window_ms 60 000', async () => {
    openDay(hub);
    withConfig((c) => ({ ...c, floors: c.floors.map((f) => ({ ...f, tables: f.tables.map((t) => (t.table_id === FX.table ? { ...t, name: '4' } : t)) })) }));
    const cookWho = await cookSignedIn();
    const order_id = dineIn(['L1']);
    cook(order_id, ['L1']);
    const reply = await ready(cookWho, order_id);
    const row = alertRow(reply.result!.alert_id as string);
    expect(JSON.parse(row.display_json)).toMatchObject({ table_code: '4' });
    expect(JSON.parse(row.details_json!)).toEqual({ identifier: 'T4', lines: [naan()] });
    expect(JSON.parse(row.values_json)).toMatchObject({ window_ms: 60_000 });
  });

  it('[03b #21] takeaway → person placed_by; the card shows the token "#1"; 3 statements (no currentTableOf)', async () => {
    openDay(hub);
    // ⚠️ 03b v1.0.16 §6.21 (run 3 verify): the per-point Ready skips devices showing the takeaway screen (the counter
    // gets the order-level alert), so the placer reads this card on a device without it
    const taker = staffOn('S_CASH', { access: 'everyone', screens: ['dine_in'] });
    const ws = await online(taker);
    const cookWho = await cookSignedIn();
    const order_id = takeaway(['L1'], 'S_CASH');
    cook(order_id, ['L1']);

    const reply = await ready(cookWho, order_id, { counted: true });
    expect(reply.status, JSON.stringify(reply.error)).toBe(200);
    expect(lastStatements).toBe(3);
    const alert_id = reply.result!.alert_id as string;
    const row = alertRow(alert_id);
    expect(JSON.parse(row.target_json)).toEqual({ kind: 'person', staff_id: 'S_CASH' });
    expect(JSON.parse(row.values_json)).toEqual({ order_id, point_id: POINT, table_id: '', window_ms: 60_000, table_label: '#1' }); // ⚠️ KQ1-5
    expect(row.dedupe_key).toBe(`${order_id}:${POINT}:-`);
    expect(JSON.parse(row.details_json!)).toEqual({ identifier: '#1', lines: [naan()] });
    // ⚠️ 03b v1.0.16 §3.5 step 5 (02b-tk R8): the lock names the takeaway by its token
    expect(JSON.parse(row.display_json)).toMatchObject({ table_code: '#1', point_code: 'Pass' });
    expect(reply.events.find((e) => e.event_type === 'ReadyToServe')!.payload).toMatchObject({ table_id: null, alert_id });
    // ⚠️ 03b v1.0.20 (owner 2026-11-28 QA-R2, BUG-4): a pickup order's per-point Ready is a Pass record only — no step
    // reaches anyone, the placer's device without the takeaway screen included (was: the placer's card there)
    void ws;
    const step = hub.deps.db.prepare("SELECT payload FROM events WHERE event_type = 'AttemptSent' AND json_extract(payload, '$.alert_id') = ?").get(alert_id) as { payload: string } | undefined;
    expect(step === undefined ? [] : (JSON.parse(step.payload) as { recipients: unknown[] }).recipients).toEqual([]);
  });

  // ⚠️ 01d v1.3.47 FB-2 (QA M-2): the real kind, not a made-up one: the holder of the table is signed out
  const firstStep = (alert_id: string): Array<{ staff_id: string | null; for_staff_id: string | null }> =>
    (JSON.parse((hub.deps.db.prepare("SELECT payload FROM events WHERE event_type = 'AttemptSent' AND json_extract(payload, '$.alert_id') = ? ORDER BY rowid LIMIT 1").get(alert_id) as { payload: string }).payload) as { recipients: Array<{ staff_id: string | null; for_staff_id: string | null }> }).recipients;

  it('[01d v1.3.47 FB-2] the holder is signed out → the manager hears it at once, "for" the holder', async () => {
    openDay(hub);
    const ws = await online(staffOn('S_MGR'));
    const cookWho = await cookSignedIn();
    const order_id = dineIn(['L1']);
    cook(order_id, ['L1']);
    const alert_id = (await ready(cookWho, order_id)).result!.alert_id as string;
    expect(firstStep(alert_id)).toContainEqual(expect.objectContaining({ staff_id: 'S_MGR', for_staff_id: 'S_WAIT' }));
    expect(await cardFrame(ws, alert_id)).toBeDefined();
  });

  it('[01d v1.3.47 FB-2] the holder is there → the manager is left alone at the first step', async () => {
    openDay(hub);
    await online(staffOn('S_MGR'));
    await online(staffOn('S_WAIT'));
    const cookWho = await cookSignedIn();
    const order_id = dineIn(['L1']);
    cook(order_id, ['L1']);
    const alert_id = (await ready(cookWho, order_id)).result!.alert_id as string;
    expect(firstStep(alert_id).map((r) => r.staff_id)).toEqual(['S_WAIT']);
  });

  it('[03b §3.5 step 2] ready lines leave out served and handed-over lines; none left → ITEM_WRONG_STAGE { stage: served }', async () => {
    openDay(hub);
    const cookWho = await cookSignedIn();
    const order_id = takeaway(['L1', 'L2', 'L3']);
    cook(order_id, ['L1', 'L2', 'L3']);
    serveLines(hub, order_id, ['L1']);
    append(hub, [on(order_id, 'Handover', { handover_id: 'H1', order_id, point_id: POINT, receiver_staff_id: 'S_WAIT', order_item_ids: ['L2'], alert_id: 'A_CARD', ready_alert_closed: null })]);

    const reply = await ready(cookWho, order_id);
    expect(reply.status).toBe(200);
    expect(reply.events.find((e) => e.event_type === 'ReadyToServe')!.payload).toMatchObject({ order_item_ids: ['L3'] });

    const other = takeaway(['M1']);
    cook(other, ['M1']);
    serveLines(hub, other, ['M1']);
    const before = eventCount();
    const none = await ready(cookWho, other);
    expect(none.status).toBe(409);
    expect(none.error).toMatchObject({ code: 'ITEM_WRONG_STAGE', details: { stage: 'served' } });
    expect(eventCount()).toBe(before);
  });

  it('[03b §3.5 step 1] unknown or archived point → POINT_NOT_FOUND; order not in the engine → ORDER_NOT_IN_ENGINE', async () => {
    openDay(hub);
    const cookWho = await cookSignedIn();
    const order_id = takeaway(['L1']);
    cook(order_id, ['L1']);
    expect((await ready(cookWho, order_id, { point_id: 'P_NONE' })).error).toMatchObject({ code: 'POINT_NOT_FOUND', details: { point_id: 'P_NONE' } });
    expect((await ready(cookWho, 'O_NONE')).error).toMatchObject({ code: 'ORDER_NOT_IN_ENGINE', details: { order_id: 'O_NONE' } });
    withConfig((c) => ({ ...c, points: c.points.map((p) => ({ ...p, is_archived: true })) }));
    expect((await ready(cookWho, order_id)).error).toMatchObject({ code: 'POINT_NOT_FOUND', details: { point_id: POINT } });
  });

  // ⚠️ 03b v1.0.23 KQ1-2 (D1-13): a cooking line refuses with its own id and stage
  it('[03b #77, KQ1-2] no done line and no open Ready, no order_item_ids → ITEM_WRONG_STAGE { order_item_id, stage } of the cooking line, nothing written', async () => {
    openDay(hub);
    const cookWho = await cookSignedIn();
    const order_id = takeaway(['L1', 'L2']);
    cook(order_id, ['L1'], { done: false });
    const before = eventCount();
    const reply = await ready(cookWho, order_id);
    expect(reply.status).toBe(409);
    expect(reply.error).toEqual({ code: 'ITEM_WRONG_STAGE', details: { order_item_id: 'L1', stage: 'cooking' } });
    expect(eventCount()).toBe(before);
  });

  it('[03b v1.0.26 KQ2-2] (D2-4 / D2-14) kitchen not done + counter done → Ready hands over the counter line (the kitchen line stays cooking, never marked Done); nothing done → ITEM_WRONG_STAGE', async () => {
    openDay(hub);
    const cookWho = await cookSignedIn();
    const order_id = takeaway(['K1', 'C1']);
    cook(order_id, ['K1'], { done: false }); // the kitchen line cooks
    const before = eventCount();
    expect((await ready(cookWho, order_id)).error).toEqual({ code: 'ITEM_WRONG_STAGE', details: { order_item_id: 'K1', stage: 'cooking' } });
    expect((await ready(cookWho, order_id, { ids: ['K1'] })).error).toEqual({ code: 'ITEM_WRONG_STAGE', details: { order_item_id: 'K1', stage: 'cooking' } });
    expect(eventCount()).toBe(before);
    cook(order_id, ['C1']); // the counter line, done (at its fire)
    for (const ids of [undefined, ['K1', 'C1']]) {
      const reply = await ready(cookWho, order_id, ids === undefined ? {} : { ids });
      expect(reply.status, JSON.stringify(reply.error)).toBe(200);
      if (ids === undefined) {
        expect(reply.events.map((e) => e.event_type)).not.toContain('ItemDone');
        expect(reply.events.find((e) => e.event_type === 'ReadyToServe')!.payload).toMatchObject({ order_item_ids: ['C1'], added_ids: ['C1'], forced_ids: [] });
      } else expect(reply.result).toMatchObject({ already: true });
    }
    expect([stage('K1'), stage('C1')]).toEqual(['cooking', 'done']);
  });

  // ⚠️ 03b v1.0.23 KQ1-2 (D1-13): was a forced Done of the cooking and not-started lines; now a fired line that is not
  // done refuses the Ready, and an unfired line is never taken (it stays on the order)
  it('[03b #78, KQ1-2, KQ2-2] order_item_ids with a cooking line → only the done lines go (only cooking / unfired picked → ITEM_WRONG_STAGE { L2, cooking }); once done, the unfired L3 stays out; forced_ids [] ; a bad id → ITEM_WRONG_STAGE', async () => {
    openDay(hub);
    const cookWho = await cookSignedIn();
    const order_id = takeaway(['L1', 'L2', 'L3', 'L4']);
    cook(order_id, ['L1']);
    cook(order_id, ['L2'], { done: false });
    serveLines(hub, order_id, ['L4']);

    const before = eventCount();
    const bad = await ready(cookWho, order_id, { ids: ['L1', 'L4'] });
    expect(bad.status).toBe(409);
    expect(bad.error).toEqual({ code: 'ITEM_WRONG_STAGE', details: { order_item_id: 'L4', stage: 'served' } });
    expect((await ready(cookWho, order_id, { ids: ['L_NONE'] })).error).toMatchObject({ code: 'ITEM_WRONG_STAGE', details: { order_item_id: 'L_NONE' } });
    expect((await ready(cookWho, order_id, { ids: ['L2', 'L3'] })).error).toEqual({ code: 'ITEM_WRONG_STAGE', details: { order_item_id: 'L2', stage: 'cooking' } });
    expect(eventCount()).toBe(before);
    // ⚠️ 03b v1.0.26 KQ2-2 (D2-4): the cooking L2 no longer refuses the whole Ready: the done L1 goes, L2 stays cooking
    const first = await ready(cookWho, order_id, { ids: ['L1', 'L2', 'L3', 'L2'] });
    expect(first.status, JSON.stringify(first.error)).toBe(200);
    expect(first.events.find((e) => e.event_type === 'ReadyToServe')!.payload).toMatchObject({ order_item_ids: ['L1'], added_ids: ['L1'], forced_ids: [] });
    expect(stage('L2')).toBe('cooking');

    finish(order_id, ['L2']);
    const reply = await ready(cookWho, order_id, { ids: ['L1', 'L2', 'L3'] });
    expect(reply.status, JSON.stringify(reply.error)).toBe(200);
    expect(reply.result).toEqual({ alert_id: reply.result!.alert_id });
    expect(reply.events.map((e) => e.event_type)).not.toContain('ItemDone');
    expect(reply.events.find((e) => e.event_type === 'ReadyToServe')!.payload).toMatchObject({ order_item_ids: ['L1', 'L2'], added_ids: ['L2'], forced_ids: [] });
    expect([stage('L1'), stage('L2'), stage('L3')]).toEqual(['done', 'done', 'added']);
  });

  it('[03b v1.0.23 KQ1-1] (D1-1) Ready on one part of a split line takes every done part of its group; a cooking part refuses', async () => {
    openDay(hub);
    const cookWho = await cookSignedIn();
    const order_id = takeaway(['P1', 'P2', 'P3', 'Q1']);
    hub.deps.db.prepare("UPDATE order_lines SET part_of = 'P1' WHERE order_item_id IN ('P1', 'P2', 'P3')").run();
    cook(order_id, ['P1', 'P2']);
    cook(order_id, ['P3'], { done: false });
    cook(order_id, ['Q1']);
    const refused = await ready(cookWho, order_id, { ids: ['P1'] });
    expect(refused.error).toEqual({ code: 'ITEM_WRONG_STAGE', details: { order_item_id: 'P3', stage: 'cooking' } });
    finish(order_id, ['P3']);
    const reply = await ready(cookWho, order_id, { ids: ['P1'] });
    expect(reply.status, JSON.stringify(reply.error)).toBe(200);
    expect(reply.events.find((e) => e.event_type === 'ReadyToServe')!.payload).toMatchObject({ order_item_ids: ['P1', 'P2', 'P3'] });

    // a group with an unfired part stays back whole: Ready takes the done single line only
    const other = takeaway(['R1', 'R2', 'S1']);
    hub.deps.db.prepare("UPDATE order_lines SET part_of = 'R1' WHERE order_item_id IN ('R1', 'R2')").run();
    cook(other, ['R1']);
    cook(other, ['S1']);
    const partial = await ready(cookWho, other);
    expect(partial.events.find((e) => e.event_type === 'ReadyToServe')!.payload).toMatchObject({ order_item_ids: ['S1'] });
  });

  it('[03b #79] extend: an open Ready of L1, L2 and a press picking L3 → old alert closed overridden, one new alert (dedupe <base>:+L3) listing L1–L3; picking L1 again → already', async () => {
    openDay(hub);
    const cookWho = await cookSignedIn();
    const order_id = takeaway(['L1', 'L2', 'L3']);
    cook(order_id, ['L1', 'L2']);
    const first = (await ready(cookWho, order_id)).result!.alert_id as string;
    cook(order_id, ['L3']);

    const reply = await ready(cookWho, order_id, { ids: ['L3'], counted: true });
    expect(reply.status, JSON.stringify(reply.error)).toBe(200);
    expect(lastStatements).toBe(3);
    const second = reply.result!.alert_id as string;
    expect(second).not.toBe(first);
    expect(alertRow(first)).toMatchObject({ state: 'closed', close_reason: 'overridden' });
    expect(alertRow(second)).toMatchObject({ state: 'open', dedupe_key: `${order_id}:${POINT}:-:+L3` });
    expect(JSON.parse(alertRow(second).details_json!)).toEqual({ identifier: '#1', lines: [naan(), naan(), naan()] });
    expect(reply.events.find((e) => e.event_type === 'ReadyToServe')!.payload).toMatchObject({ order_item_ids: ['L1', 'L2', 'L3'], added_ids: ['L3'], forced_ids: [], alert_id: second });
    expect(passOrder(order_id)).toMatchObject({ ready_alert_id: second });

    const before = eventCount();
    const again = await ready(cookWho, order_id, { ids: ['L1'] });
    expect(again.result).toEqual({ alert_id: second, already: true });
    expect(eventCount()).toBe(before);
  });

  it('[03b #28] a station session calling MarkReadyToServe / UndoReadyToServe → PERMISSION_DENIED { session_kind: station }; staff without run-pass → PERMISSION_DENIED', async () => {
    openDay(hub);
    await cookSignedIn(); // seeds the directory
    const order_id = takeaway(['L1']);
    cook(order_id, ['L1']);
    const station = await stationOn(FX.station);
    for (const call of [ready, undo]) {
      const reply = await call(station, order_id);
      expect(reply.status).toBe(403);
      expect(reply.error).toMatchObject({ code: 'PERMISSION_DENIED', details: { permission: 'run-pass', session_kind: 'station' } });
    }
    const cashier = staffOn('S_CASH');
    expect((await ready(cashier, order_id)).error).toMatchObject({ code: 'PERMISSION_DENIED' });
  });
});

// ------------------------------------------------------------------------------------------- UndoReadyToServe

describe('UndoReadyToServe (03b §3.5, §6.7)', () => {
  it('[03b #23] a Handover since the Ready of a line added after it (not one of its own lines) → PASS_UNDO_WINDOW_CLOSED', async () => {
    openDay(hub);
    const cookWho = await cookSignedIn();
    const owner = staffOn('S_OWNER');
    const order_id = takeaway(['L1', 'L2']);
    cook(order_id, ['L1', 'L2']);
    serveLines(hub, order_id, ['L1']);
    const alert_id = (await ready(cookWho, order_id)).result!.alert_id as string; // own lines: L2
    // 02b's real ReturnToKitchen (fix) adds R1 to the order after the Ready
    const ret = await send(owner, 'ReturnToKitchen', { order_item_id: 'L1', return_order_item_id: 'R1', mode: 'fix' });
    expect(ret.status, JSON.stringify(ret.error)).toBe(200);
    cook(order_id, ['R1']);
    append(hub, [on(order_id, 'Handover', { handover_id: 'H1', order_id, point_id: POINT, receiver_staff_id: 'S_WAIT', order_item_ids: ['R1'], alert_id: 'A_CARD', ready_alert_closed: null })]);
    expect(hub.clock.branchNow() - (passOrder(order_id) as { ready_at: number }).ready_at).toBeLessThanOrEqual(UNDO_DONE_MS);

    const before = eventCount();
    const reply = await undo(cookWho, order_id, { counted: true });
    expect(reply.error).toEqual({ code: 'PASS_UNDO_WINDOW_CLOSED', details: { order_id, point_id: POINT } });
    expect(lastStatements).toBe(2); // refused before the 03b v1.0.10 forced_ids read
    expect(eventCount()).toBe(before);
    expect(alertRow(alert_id).state).toBe('open');
  });

  it('[03b #23] ≤ 30 s → ReadyToServeUndone + alert closed undone; 3 statements (03b v1.0.10: + the latest ReadyToServe); the Ready is gone', async () => {
    openDay(hub);
    const cookWho = await cookSignedIn();
    const order_id = takeaway(['L1']);
    cook(order_id, ['L1']);
    const alert_id = (await ready(cookWho, order_id)).result!.alert_id as string;
    hub.clock.advance(UNDO_DONE_MS);

    const reply = await undo(cookWho, order_id, { counted: true });
    expect(reply.status, JSON.stringify(reply.error)).toBe(200);
    expect(lastStatements).toBe(3);
    expect(reply.result).toEqual({ alert_id });
    expect(reply.events.map((e) => e.event_type)).toEqual(['ReadyToServeUndone', 'AlertClosed']);
    expect(reply.events[0]!.payload).toEqual({ order_id, point_id: POINT, alert_id });
    expect(reply.events[1]!.payload).toMatchObject({ alert_id, reason: 'undone' });
    expect(alertRow(alert_id)).toMatchObject({ state: 'closed', close_reason: 'undone' });
    expect(passOrder(order_id)).toEqual({ ready_at: null, ready_by: null, ready_alert_id: null, ready_table_id: null });

    // a fresh Ready after the undo raises a new alert
    const again = await ready(cookWho, order_id);
    expect(again.result!.alert_id).not.toBe(alert_id);
  });

  // ⚠️ 03b v1.0.23 KQ1-2 (D1-13): a Ready no longer forces a Done, so its Undo writes no ItemDoneUndone (an older hub's
  // forced_ids are still undone by the same code)
  it('[03b #80, KQ1-2] Undo of a Ready of done lines → ReadyToServeUndone + alert closed undone; the lines stay done', async () => {
    openDay(hub);
    const cookWho = await cookSignedIn();
    const order_id = takeaway(['L1', 'L2', 'L3']);
    cook(order_id, ['L1', 'L2']);
    const alert_id = (await ready(cookWho, order_id, { ids: ['L1', 'L2', 'L3'] })).result!.alert_id as string;

    const reply = await undo(cookWho, order_id);
    expect(reply.status, JSON.stringify(reply.error)).toBe(200);
    expect(reply.events.map((e) => e.event_type)).toEqual(['ReadyToServeUndone', 'AlertClosed']);
    expect(alertRow(alert_id)).toMatchObject({ state: 'closed', close_reason: 'undone' });
    expect([stage('L1'), stage('L2'), stage('L3')]).toEqual(['done', 'done', 'added']);
  });

  it('[03b #80] Undo after an extending press takes back only that press: alert closed undone, a new alert for L1, L2, ReadyToServe { [L1, L2], added_ids [L1, L2] }, L3 stays done (KQ1-2: no forced Done); a second Undo → ReadyToServeUndone', async () => {
    openDay(hub);
    const cookWho = await cookSignedIn();
    const order_id = takeaway(['L1', 'L2', 'L3']);
    cook(order_id, ['L1', 'L2']);
    await ready(cookWho, order_id);
    cook(order_id, ['L3']);
    const extended = (await ready(cookWho, order_id, { ids: ['L3'] })).result!.alert_id as string;

    const reply = await undo(cookWho, order_id);
    expect(reply.status, JSON.stringify(reply.error)).toBe(200);
    const types = reply.events.map((e) => e.event_type);
    expect(types).not.toContain('ReadyToServeUndone');
    expect(types).not.toContain('ItemDoneUndone');
    expect(alertRow(extended)).toMatchObject({ state: 'closed', close_reason: 'undone' });
    const rest = reply.events.find((e) => e.event_type === 'ReadyToServe')!.payload;
    expect(rest).toMatchObject({ order_item_ids: ['L1', 'L2'], added_ids: ['L1', 'L2'], forced_ids: [] });
    const fresh = rest.alert_id as string;
    expect(reply.result).toEqual({ alert_id: fresh });
    expect(alertRow(fresh)).toMatchObject({ state: 'open', dedupe_key: `${order_id}:${POINT}:-:-L3` });
    expect(JSON.parse(alertRow(fresh).details_json!)).toEqual({ identifier: '#1', lines: [naan(), naan()] });
    expect(stage('L3')).toBe('done');

    const second = await undo(cookWho, order_id);
    expect(second.events.map((e) => e.event_type)).toEqual(['ReadyToServeUndone', 'AlertClosed']);
    expect(alertRow(fresh)).toMatchObject({ state: 'closed', close_reason: 'undone' });
  });

  it('[03b #23] later than 30 s, no open Ready, or a Handover since → PASS_UNDO_WINDOW_CLOSED, nothing written', async () => {
    openDay(hub);
    const cookWho = await cookSignedIn();
    const late = takeaway(['L1']);
    cook(late, ['L1']);
    await ready(cookWho, late);
    hub.clock.advance(UNDO_DONE_MS + 1);
    const before = eventCount();
    const reply = await undo(cookWho, late);
    expect(reply.status).toBe(409);
    expect(reply.error).toEqual({ code: 'PASS_UNDO_WINDOW_CLOSED', details: { order_id: late, point_id: POINT } });
    expect(eventCount()).toBe(before);

    const none = takeaway(['M1']);
    expect((await undo(cookWho, none)).error).toMatchObject({ code: 'PASS_UNDO_WINDOW_CLOSED' });

    const handed = takeaway(['N1', 'N2']);
    cook(handed, ['N1', 'N2']);
    const alert_id = (await ready(cookWho, handed)).result!.alert_id as string;
    append(hub, [on(handed, 'Handover', { handover_id: 'H1', order_id: handed, point_id: POINT, receiver_staff_id: 'S_WAIT', order_item_ids: ['N1'], alert_id: 'A_CARD', ready_alert_closed: null })], {
      advanceMs: 1,
    });
    expect((await undo(cookWho, handed)).error).toMatchObject({ code: 'PASS_UNDO_WINDOW_CLOSED' });
    expect(alertRow(alert_id).state).toBe('open');

    expect((await undo(cookWho, handed, { point_id: 'P_NONE' })).error).toMatchObject({ code: 'POINT_NOT_FOUND' });
  });
});

// ⚠️ 03b v1.0.16 (02b-tk R8; plan K-2, 03b task 43): the per-point Ready of a takeaway / parking order.
describe('[03b v1.0.16 §3.5, §6.21] per-point Ready, counter (K-2)', () => {
  it('#99 (per-point): the point Ready omits counter_screen; its lock names the order "#<token>" / "PARKING"', async () => {
    openDay(hub);
    const cookWho = await cookSignedIn();
    const t = takeaway(['L1']);
    cook(t, ['L1']);
    const tr = await ready(cookWho, t);
    expect(tr.status, JSON.stringify(tr.error)).toBe(200);
    const row = alertRow(tr.result!.alert_id as string);
    expect(JSON.parse(row.values_json)).not.toHaveProperty('counter_screen');
    expect(JSON.parse(row.display_json)).toMatchObject({ table_code: '#1', point_code: 'Pass', kind_label_key: 'alert.ready_to_serve' });
    const p = appendOrder(hub, { order_type: 'parking', car_number: 'LEB 1234', lines: [{ order_item_id: 'P1L', item_id: FX.naan }] }).order_id;
    cook(p, ['P1L']);
    const pr = await ready(cookWho, p);
    expect(JSON.parse(alertRow(pr.result!.alert_id as string).display_json)).toMatchObject({ table_code: 'PARKING' });
  });

  it('§6.21 (run 3 verify; ⚠️ 03b v1.0.20 QA-R2 BUG-4): the placer gets nothing of the per-point Ready, on a takeaway counter or on a phone without the screen', async () => {
    openDay(hub);
    const onCounter = staffOn('S_CASH', { access: 'everyone', screens: ['takeaway', 'cashier'] });
    const onPhone = staffOn('S_CASH', { access: 'everyone', screens: ['dine_in'] });
    const counterWs = await online(onCounter);
    const phoneWs = await online(onPhone);
    const cookWho = await cookSignedIn();
    const order_id = takeaway(['L1'], 'S_CASH');
    cook(order_id, ['L1']);
    const reply = await ready(cookWho, order_id);
    const alert_id = reply.result!.alert_id as string;
    // ⚠️ 03b v1.0.20 (QA-R2, BUG-4): was the card on the phone; a dine-in Ready still reaches the same phone (fence)
    const onPhoneRows = () => (phoneWs.messages as Array<{ type: string; alert?: { alert_id: string } }>).filter((m) => m.type === 'alert' && m.alert?.alert_id === alert_id);
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT_QA' });
    const dine = appendOrder(hub, { order_type: 'dine_in', seating_id: 'SEAT_QA', lines: [{ order_item_id: 'D9', item_id: FX.naan }] }).order_id;
    cook(dine, ['D9']);
    await ready(cookWho, dine);
    expect(onPhoneRows()).toEqual([]);
    const onK = (counterWs.messages as Array<{ type: string; alert?: { alert_id: string } }>).filter((m) => m.type === 'alert' && m.alert?.alert_id === alert_id);
    expect(onK).toEqual([]);
    const step = hub.deps.db.prepare("SELECT payload FROM events WHERE event_type = 'AttemptSent' AND json_extract(payload, '$.alert_id') = ?").get(alert_id) as { payload: string };
    expect((JSON.parse(step.payload) as { routes: Array<{ ref: string }> }).routes.map((r) => r.ref)).not.toContain(onCounter.deviceId);
  });

  // ⚠️ 03b v1.0.23 KQ1-2 (D1-13): every order now refuses while a fired line cooks; done lines go once it is done
  it('§3.5 step 2a (run 3 R3-M-5, #111; KQ1-2, KQ2-2): a pickup hands over its done lines while a fired line cooks; the cooking line alone refuses', async () => {
    openDay(hub);
    const cookWho = await cookSignedIn();
    const order_id = appendOrder(hub, {
      order_type: 'takeaway',
      pickup_at_ms: hub.clock.branchNow() + 3_600_000,
      lines: ['L1', 'L2'].map((order_item_id) => ({ order_item_id, item_id: FX.naan })),
    }).order_id;
    cook(order_id, ['L1']);
    cook(order_id, ['L2'], { done: false });
    // ⚠️ 03b v1.0.26 KQ2-2 (D2-4): the done L1 goes while L2 cooks; L2 alone refuses until done, then extends
    const refused = await ready(cookWho, order_id, { ids: ['L2'] });
    expect(refused.status).toBe(409);
    expect(refused.error).toMatchObject({ code: 'ITEM_WRONG_STAGE', details: { order_item_id: 'L2', stage: 'cooking' } });
    const partial = await ready(cookWho, order_id, { ids: ['L1', 'L2'] });
    expect(partial.status).toBe(200);
    expect(partial.events.find((e) => e.event_type === 'ReadyToServe')!.payload).toMatchObject({ order_item_ids: ['L1'] });
    finish(order_id, ['L2']);
    expect((await ready(cookWho, order_id, { ids: ['L2'] })).status).toBe(200);
  });
});
