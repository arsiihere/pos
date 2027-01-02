import type { GivenOutBody, TakeBackBody } from '@pos/domain';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadDeviceMaps } from '../../src/kds/device-roles';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { appendOrder, FX, openSeating, signIn, STAFF, VX, type Who } from '../billing/fixtures';
import { createTestHub, seedDirectory, type TestHub } from '../helpers/test-hub';
import { connectWs, type WsClient } from '../helpers/ws-client';
import { append, openDay, voidsMenu } from '../voids/fixtures';
import { handOver, kitchen, NOBODY, ok, OWN, PASS, serve, setTakeBack, takeBack, takeBackDirectory } from './take-back-fixtures';

// 24 v0.3 §2: GET /queries/given-out (the Pass's sheet "Given out", the sheet "Take back" of one order), and the open
// Pass and kitchen screens after a take-back.
const MINUTE = 60_000;
let hub: TestHub;
let k: ReturnType<typeof kitchen>;
let pass: Who;
let waiter: Who;
const sockets: WsClient[] = [];

beforeEach(async () => {
  hub = await createTestHub({ provisioned: true });
  await seedDirectory(hub, await takeBackDirectory());
  openDay(hub, { menu: voidsMenu(), stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
  k = kitchen(hub);
  pass = signIn(hub, PASS);
  waiter = signIn(hub, STAFF.orderTaker);
});
afterEach(async () => {
  for (const ws of sockets.splice(0)) ws.close();
  swapBranchConfig(null);
  await hub.close();
});

const N = (order_item_id: string, quantity = 1, item_id: string = FX.naan) => ({ order_item_id, item_id, quantity });
function table(order_id: string, lines: ReturnType<typeof N>[], table_id: string = VX.tables.T7): void {
  openSeating(hub, { table_id, seating_id: `SE_${order_id}` });
  appendOrder(hub, { order_id, order_type: 'dine_in', seating_id: `SE_${order_id}`, placed_by: STAFF.orderTaker, lines });
}
const cook = (...ids: string[]) => {
  k.fire(...ids);
  k.start(...ids);
  k.done(...ids);
};
async function get<T>(who: Who, qs = ''): Promise<{ status: number; data: T; error: unknown }> {
  const res = await hub.app.inject({ method: 'GET', url: `/queries/given-out${qs}`, headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken } });
  const body = JSON.parse(res.body) as { data: T; error?: unknown };
  return { status: res.statusCode, data: body.data, error: body.error };
}
const list = async (qs = '') => ok(await get<GivenOutBody>(pass, qs)).data;
const sheet = async (who: Who, order_id: string) => ok(await get<TakeBackBody>(who, `?order_id=${order_id}`)).data;

describe('[24 §2] "Given out"', () => {
  it('newest first, with the table, the time, to whom and "paid"; not what still stands, was taken back or sent nowhere', async () => {
    table('O1', [N('A', 3), N('B')]);
    table('O2', [N('C')], VX.tables.T12);
    appendOrder(hub, { order_id: 'O3', order_type: 'takeaway', placed_by: STAFF.orderTaker, lines: [N('D')] });
    cook('A', 'B', 'C', 'D');
    ok(await handOver(hub, pass, 'O1', ['A'], waiter));
    hub.clock.advance(5 * MINUTE);
    ok(await serve(hub, waiter, 'O2', ['C']));
    expect((await list()).rows).toMatchObject([
      { order_item_ids: ['C'], units: 1, identifier: { kind: 'table', label: 'T12' }, given_to: null, paid: false },
      { order_item_ids: ['A'], units: 3, identifier: { kind: 'table', label: 'T7' }, given_to: 'Order taker', paid: false },
    ]);
    append(hub, [k.on('O2', 'OrdersBilled', { order_ids: ['O2'], bill_id: 'BL1' })]);
    expect((await list()).rows[0]).toMatchObject({ order_id: 'O2', paid: true });
    setTakeBack(hub, { back_paid: 'no' });
    expect((await list()).rows.map((r) => r.order_id), 'switched off for paid bills').toEqual(['O1']);
    ok(await takeBack(hub, pass, 'O1', ['A']));
    expect((await list()).rows).toEqual([]);
  });

  it('the order as the waiter reads it says which dishes were given out, until they are taken back', async () => {
    table('O1', [N('A'), N('B')]);
    cook('A', 'B');
    const given = async () => {
      const res = await hub.app.inject({ method: 'GET', url: '/queries/seating-orders?seating_id=SE_O1', headers: { authorization: `Bearer ${waiter.token}`, 'x-session-token': waiter.sessionToken } });
      const body = JSON.parse(res.body) as { data: { orders: Array<{ lines: Array<{ order_item_id: string; handed_over?: true }> }> } };
      return body.data.orders[0]!.lines.filter((l) => l.handed_over === true).map((l) => l.order_item_id);
    };
    expect(await given()).toEqual([]);
    ok(await handOver(hub, pass, 'O1', ['A'], waiter));
    expect(await given()).toEqual(['A']);
    ok(await takeBack(hub, waiter, 'O1', ['A']));
    expect(await given()).toEqual([]);
  });

  it('the last hour, then all of it with "Show older"', async () => {
    table('O1', [N('A'), N('B')]);
    cook('A', 'B');
    ok(await serve(hub, waiter, 'O1', ['A']));
    hub.clock.advance(61 * MINUTE);
    ok(await serve(hub, waiter, 'O1', ['B']));
    const recent = await list();
    expect([recent.rows.map((r) => r.order_item_ids[0]), recent.older]).toEqual([['B'], true]);
    const all = await list('?older=true');
    expect([all.rows.map((r) => r.order_item_ids[0]), all.older]).toEqual([['B', 'A'], false]);
  });

  it('only who runs the Pass reads the list; one order only who may hand it over', async () => {
    table('O1', [N('A')]);
    cook('A');
    ok(await serve(hub, waiter, 'O1', ['A']));
    expect((await get(waiter)).status).toBe(403);
    expect((await get(signIn(hub, NOBODY), '?order_id=O1')).status).toBe(403);
    expect((await get(signIn(hub, OWN), '?order_id=O1')).status, 'not their table').toBe(403);
    expect((await get(waiter, '?order_id=NONE')).status).toBe(404);
    expect((await sheet(waiter, 'O1')).rows).toHaveLength(1);
  });
});

describe('[24 §2] the sheet "Take back" of one order', () => {
  it('where each row goes: ready since its Done, back to the kitchen, or not given yet; the same as the command then writes', async () => {
    table('O1', [N('A'), N('B'), N('C')]);
    cook('A');
    const done_at = k.engine().lines['A']!.done_at;
    k.fire('B');
    k.start('B');
    hub.clock.advance(10 * MINUTE);
    ok(await serve(hub, waiter, 'O1', ['A', 'B']));
    const s = await sheet(waiter, 'O1');
    expect(s).toMatchObject({ refusal: null, ok: 'none' });
    const by = new Map(s.rows.map((r) => [r.order_item_ids[0], r]));
    expect([...by.keys()].sort(), 'C is not given out').toEqual(['A', 'B']);
    expect(by.get('A')).toMatchObject({ to: 'done', since: done_at });
    expect(by.get('B')).toMatchObject({ to: 'cooking', since: null });
    expect(by.get('A')!.together, 'given out together').toBe(by.get('B')!.together);
    const r = ok(await takeBack(hub, waiter, 'O1', ['A', 'B']));
    expect((r.events[0]!.payload as { lines: unknown[] }).lines).toMatchObject([{ order_item_id: 'A', to: 'done', done_at }, { order_item_id: 'B', to: 'cooking' }]);
  });

  it('five hours later the same answer, from the events', async () => {
    table('O1', [N('A')]);
    cook('A');
    const done_at = k.engine().lines['A']!.done_at;
    ok(await serve(hub, waiter, 'O1', ['A']));
    hub.clock.advance(300 * MINUTE);
    expect((await sheet(waiter, 'O1')).rows).toMatchObject([{ to: 'done', since: done_at }]);
  });

  it('why not, in place of the rows; and who gives the OK', async () => {
    table('O1', [N('A')]);
    cook('A');
    ok(await serve(hub, waiter, 'O1', ['A']));
    const manager = signIn(hub, STAFF.manager);
    setTakeBack(hub, { back_ok: 'yes' });
    expect([(await sheet(waiter, 'O1')).ok, (await sheet(manager, 'O1')).ok]).toEqual(['ask', 'none']);
    setTakeBack(hub, { back_who: ['R_PASS'] });
    expect(await sheet(waiter, 'O1')).toMatchObject({ refusal: 'role', rows: [] });
    expect((await sheet(pass, 'O1')).refusal).toBeNull();
    setTakeBack(hub, { back_paid: 'no' });
    append(hub, [k.on('O1', 'OrdersBilled', { order_ids: ['O1'], bill_id: 'BL1' })]);
    expect(await sheet(waiter, 'O1')).toMatchObject({ refusal: 'billed', rows: [] });
  });
});

describe('[24 §3] the open screens', () => {
  const settle = () => new Promise((r) => setTimeout(r, 30));
  type Frame = { type: string; view?: { orders: Array<{ order_id: string; lines: Array<Record<string, unknown>> }> }; event?: { event_type: string } };
  async function passScreen(): Promise<WsClient> {
    hub.deps.db.prepare("UPDATE devices SET point_id = 'P1' WHERE device_id = ?").run(pass.deviceId);
    loadDeviceMaps(hub.deps.db);
    const ws = await connectWs(hub.app);
    sockets.push(ws);
    ws.send({ type: 'auth', device_token: pass.token, session_token: pass.sessionToken });
    await ws.untilCount(1);
    return ws;
  }

  it('an order that had left the Pass is there again, with when its dish was done and who took it back', async () => {
    table('O1', [N('A')]);
    cook('A');
    const done_at = k.engine().lines['A']!.done_at;
    ok(await serve(hub, waiter, 'O1', ['A']));
    hub.clock.advance(90 * MINUTE);
    const ws = await passScreen();
    const from = ws.messages.length;
    ok(await takeBack(hub, pass, 'O1', ['A']));
    await settle();
    const frames = ws.messages.slice(from) as Frame[];
    const views = frames.filter((f) => f.type === 'point_view_refresh');
    expect(views).toHaveLength(1);
    expect(views[0]!.view!.orders).toMatchObject([{ order_id: 'O1', lines: [{ order_item_id: 'A', stage: 'done', done_at, handed_over: false, taken_back: { by_name: PASS } }] }]);
  });

  it('a dish back to cooking tells its old Start', async () => {
    table('O1', [N('A')]);
    k.fire('A');
    k.start('A');
    const { started_at } = k.engine().lines['A']!;
    ok(await serve(hub, waiter, 'O1', ['A']));
    const ws = await passScreen();
    ok(await takeBack(hub, pass, 'O1', ['A']));
    await settle();
    const view = (ws.messages as Frame[]).filter((f) => f.type === 'point_view_refresh').at(-1)!.view!;
    expect(view.orders[0]!.lines).toMatchObject([{ stage: 'cooking', started_at, taken_back: { started_at } }]);
  });
});
