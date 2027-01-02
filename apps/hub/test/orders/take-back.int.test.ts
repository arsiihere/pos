import { isOrderInEngine, ORDER_EXIT_AFTER_SERVED_MS } from '@pos/engine';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { branchConfig, runBranchConfigHooks, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { appendOrder, FX, openSeating, post, signIn, STAFF, VX, type Who } from '../billing/fixtures';
import { createTestHub, seedDirectory, type TestHub } from '../helpers/test-hub';
import { append, openDay, voidsMenu } from '../voids/fixtures';
import { setZoneStock } from './fixtures';
import { handOver, kitchen, NOBODY, ok, OWN, PASS, serve, takeBack, takeBackDirectory, typesOf } from './take-back-fixtures';

// 24 v0.3 §1, §3, §5: the command TakeBack, the refusals of RemoveItems (T-6a) and the queued "Served" (T-12).
const MINUTE = 60_000;
let hub: TestHub;
let k: ReturnType<typeof kitchen>;
let pass: Who;
let waiter: Who;
let manager: Who;

beforeEach(async () => {
  hub = await createTestHub();
  await seedDirectory(hub, await takeBackDirectory());
  openDay(hub, { menu: voidsMenu(), stock: { [FX.stock]: 1_000_000, [VX.naanStock]: 1_000 } });
  k = kitchen(hub);
  pass = signIn(hub, PASS);
  waiter = signIn(hub, STAFF.orderTaker);
  manager = signIn(hub, STAFF.manager);
});
afterEach(async () => {
  swapBranchConfig(null);
  await hub.close();
});

type Line = { order_item_id: string; item_id: string; quantity?: number };
function table(order_id: string, lines: Line[], o: { table_id?: string; seating_id?: string; holder?: string } = {}): string {
  const seating_id = o.seating_id ?? `SE_${order_id}`;
  if (k.one('SELECT 1 FROM seatings WHERE seating_id = ?', seating_id) === undefined) openSeating(hub, { table_id: o.table_id ?? VX.tables.T7, seating_id, ...(o.holder === undefined ? {} : { holder_staff_id: o.holder }) });
  appendOrder(hub, { order_id, order_type: 'dine_in', seating_id, placed_by: STAFF.orderTaker, lines });
  return seating_id;
}
const takeaway = (order_id: string, lines: Line[]) => appendOrder(hub, { order_id, order_type: 'takeaway', placed_by: STAFF.orderTaker, lines });
const cook = (...ids: string[]) => {
  k.fire(...ids);
  k.start(...ids);
  k.done(...ids);
};
const event = (r: Awaited<ReturnType<typeof takeBack>>) => r.events.find((e) => e.event_type === 'ItemsTakenBack')!.payload as Record<string, unknown> & { lines: Array<Record<string, unknown>> };
const seating = (id: string) => k.one('SELECT state FROM seatings WHERE seating_id = ?', id)!['state'];
const card = () => k.one('SELECT served_card_alert_id AS id, open_lines, card_closed_at FROM handovers ORDER BY handed_at DESC LIMIT 1')!;
const N = (order_item_id: string, quantity = 1): Line => ({ order_item_id, item_id: FX.naan, quantity });

describe('[24 T-1 to T-5] where it goes', () => {
  it('handed over, then served, then taken back: both steps at once; ready since its Done, the table waits, it is given out again', async () => {
    const seat = table('O1', [N('A', 3)]);
    cook('A');
    const done_at = k.engine().lines['A']!.done_at;
    ok(await handOver(hub, pass, 'O1', ['A'], waiter));
    ok(await serve(hub, waiter, 'O1', ['A']));
    expect(seating(seat)).toBe('FOOD_ON_TABLE');
    const [rest, money, stock] = [k.rest(), k.money(), k.stock()];
    const r = ok(await takeBack(hub, pass, 'O1', ['A']));
    expect(r.result).toEqual({ taken_back: ['A'], skipped: [], request_id: null });
    expect(event(r)).toMatchObject({ food_served_left: false, reentry: null, ok_alert_id: null, lines: [{ was: 'served', to: 'done', done_at, given_by: PASS, given_to: STAFF.orderTaker, point_id: 'P1' }] });
    expect(k.engine().lines['A']).toMatchObject({ stage: 'done', done_at });
    expect(seating(seat)).toBe('ORDERED');
    expect([k.rest(), k.money(), k.stock()], 'no money, no stock, no paper').toEqual([rest, money, stock]);
    ok(await handOver(hub, pass, 'O1', ['A'], waiter));
    ok(await serve(hub, waiter, 'O1', ['A']));
    expect([seating(seat), k.stock()]).toEqual(['FOOD_ON_TABLE', stock]);
  });

  it('[T-4] the card "Served?" closes with the last dish of the hand-over, not before', async () => {
    table('O1', [N('A'), N('B')]);
    cook('A', 'B');
    ok(await handOver(hub, pass, 'O1', ['A', 'B'], waiter));
    expect(typesOf(ok(await takeBack(hub, pass, 'O1', ['A'])))).toEqual(['ItemsTakenBack']);
    expect(card()).toMatchObject({ open_lines: 1, card_closed_at: null });
    const last = ok(await takeBack(hub, pass, 'O1', ['B']));
    expect(last.events.find((e) => e.event_type === 'AlertClosed')!.payload).toMatchObject({ alert_id: card()['id'], reason: 'obsolete' });
    expect(card()).toMatchObject({ open_lines: 0, card_closed_at: expect.any(Number) });
  });

  it('[T-4] one of two already served and taken back: the card stays open for the other one', async () => {
    table('O1', [N('A'), N('B')]);
    cook('A', 'B');
    ok(await handOver(hub, pass, 'O1', ['A', 'B'], waiter));
    ok(await serve(hub, waiter, 'O1', ['A']));
    expect(typesOf(ok(await takeBack(hub, pass, 'O1', ['A'])))).toEqual(['ItemsTakenBack']);
    expect(card()).toMatchObject({ open_lines: 1, card_closed_at: null });
  });

  it('[T-3] served while cooking, never marked done: back on its station with the old Start, no clock marks it done', async () => {
    table('O1', [N('A')]);
    k.fire('A');
    k.start('A');
    const started_at = k.engine().lines['A']!.started_at;
    ok(await serve(hub, waiter, 'O1', ['A']));
    expect(event(ok(await takeBack(hub, waiter, 'O1', ['A'])))).toMatchObject({ lines: [{ to: 'cooking', done_at: null, given_by: STAFF.orderTaker, given_to: null, handover_id: null }] });
    expect(k.engine().lines['A']).toMatchObject({ stage: 'cooking', started_at, done_undone: true });
  });

  it('[T-3] marked done, undone, then served: that Done does not count', async () => {
    table('O1', [N('A')]);
    cook('A');
    append(hub, [k.on('O1', 'ItemDoneUndone', { order_item_id: 'A' })]);
    ok(await serve(hub, waiter, 'O1', ['A']));
    ok(await takeBack(hub, waiter, 'O1', ['A']));
    expect(k.engine().lines['A']).toMatchObject({ stage: 'cooking', done_at: null });
  });

  it('[T-3, T-5] a cola nobody cooks: not given yet; the table that eats goes on eating', async () => {
    const seat = table('O1', [N('A'), { order_item_id: 'C', item_id: FX.ready }]);
    cook('A');
    k.fire('C');
    ok(await serve(hub, waiter, 'O1', ['A', 'C']));
    const r = event(ok(await takeBack(hub, waiter, 'O1', ['C'])));
    expect(r).toMatchObject({ food_served_left: true, lines: [{ to: 'done', done_at: k.rows(`SELECT handed_at FROM handovers`)[0]?.['handed_at'] ?? r.lines[0]!['given_at'] }] });
    expect(k.engine().lines['C']!.stage).toBe('done');
    expect(seating(seat)).toBe('FOOD_ON_TABLE');
    expect(k.line('C')).toMatchObject({ served_at: null, taken_back_by: STAFF.orderTaker });
  });

  it('[T-5] half the order is taken back, the rest eaten: the table stays', async () => {
    const seat = table('O1', [N('A'), N('B')]);
    cook('A', 'B');
    ok(await serve(hub, waiter, 'O1', ['A', 'B']));
    ok(await takeBack(hub, waiter, 'O1', ['A']));
    expect(seating(seat)).toBe('FOOD_ON_TABLE');
  });

  it('[T-2] the options cooked elsewhere go with their dish; two people at once make one take-back', async () => {
    takeaway('O1', [{ order_item_id: 'K', item_id: FX.piece }, { order_item_id: 'KR', option_id: FX.option, parent_order_item_id: 'K' } as never]);
    const child = ['KR'];
    cook('K', ...child);
    ok(await serve(hub, waiter, 'O1', ['K', ...child]));
    expect(ok(await takeBack(hub, waiter, 'O1', ['K'])).result).toEqual({ taken_back: ['K', ...child], skipped: [], request_id: null });
    const again = ok(await takeBack(hub, pass, 'O1', ['K']));
    expect([again.result, again.events]).toEqual([{ taken_back: [], skipped: ['K'], request_id: null }, []]);
  });
});

describe('[24 T-9] long ago', () => {
  for (const [name, wait] of [
    ['one second', 1_000],
    ['five hours', 5 * 60 * MINUTE],
  ] as const) {
    it(`${name} after the serving: ready since its own Done, with only the rows taken back; a second row comes later`, async () => {
      takeaway('O1', [N('A', 2), N('B')]);
      cook('A', 'B');
      const done_at = k.engine().lines['A']!.done_at;
      ok(await serve(hub, waiter, 'O1', ['A', 'B']));
      hub.clock.advance(wait);
      waiter = signIn(hub, STAFF.orderTaker);
      const gone = wait > ORDER_EXIT_AFTER_SERVED_MS;
      const r = event(ok(await takeBack(hub, waiter, 'O1', ['A'])));
      expect(r.reentry === null).toBe(!gone);
      expect(isOrderInEngine(k.engine(), 'O1', hub.clock.branchNow())).toBe(true);
      expect(k.engine().lines['A']).toMatchObject({ stage: 'done', done_at, units: 2, booked: null });
      if (gone) expect(k.engine().orders['O1']!.line_ids).toEqual(['A']);
      ok(await takeBack(hub, waiter, 'O1', ['B']));
      expect(k.engine().lines['B']).toMatchObject({ stage: 'done' });
      ok(await serve(hub, waiter, 'O1', ['A', 'B']));
    });
  }

  it('a row with one piece cancelled comes in with what is left of it and its stock share', async () => {
    takeaway('O1', [{ order_item_id: 'T', item_id: VX.stockNaan, quantity: 4 }]);
    cook('T');
    append(hub, [k.on('O1', 'ItemVoided', { order_item_id: 'T', units: 1 })], { actor: STAFF.manager });
    ok(await serve(hub, waiter, 'O1', ['T']));
    const before = k.engine().lines['T']!;
    hub.clock.advance(60 * MINUTE);
    const stock = k.stock();
    ok(await takeBack(hub, signIn(hub, STAFF.orderTaker), 'O1', ['T']));
    expect(k.engine().lines['T']).toMatchObject({ units: 3, draws: before.draws.map((d) => ({ ...d, reserved: 0 })) });
    expect(k.stock()).toBe(stock);
  });

  it('served hours ago without ever being marked done: ready, standing since it was given out', async () => {
    takeaway('O1', [N('A')]);
    k.fire('A');
    k.start('A');
    ok(await serve(hub, waiter, 'O1', ['A']));
    const given = k.line('A')['served_at'];
    hub.clock.advance(60 * MINUTE);
    expect(event(ok(await takeBack(hub, signIn(hub, STAFF.orderTaker), 'O1', ['A'])))).toMatchObject({ lines: [{ to: 'done', done_at: given }] });
  });

  it('the Pass point was archived meanwhile: it stands where the routing sends it now, with that way', async () => {
    takeaway('O1', [N('A')]);
    cook('A');
    ok(await serve(hub, waiter, 'O1', ['A']));
    const was = branchConfig()!;
    const config = {
      ...was,
      points: [...was.points.map((p) => (p.point_id === 'P1' ? { ...p, is_archived: true } : p)), { ...was.points[0]!, point_id: 'P9', name: 'New Pass', is_archived: false }],
      stations: was.stations.map((s) => ({ ...s, point_id: 'P9', carry_times: [{ point_id: 'P9', carry_ms: 45_000 }] })),
    };
    const at = { snapshotHash: 'e'.repeat(64), configVersion: config.config_version, snapshotSchemaVersion: 4, appliedAt: hub.clock.branchNow() };
    hub.deps.writer.run((tx) => runBranchConfigHooks(was, config, tx as never));
    swapBranchConfig({ config, ...at } as never);
    ok(await takeBack(hub, waiter, 'O1', ['A']));
    expect(k.engine().lines['A']).toMatchObject({ point_id: 'P9', carry_ms: 45_000 });
  });
});

describe('[24 T-7] not possible, each with its reason', () => {
  const stage = (r: Awaited<ReturnType<typeof takeBack>>) => [r.status, r.error?.code, (r.error?.details as { stage?: string } | undefined)?.stage];

  it('nobody gave it out: skipped; an unknown row or order: 404; a deal header: 400', async () => {
    takeaway('O1', [N('A')]);
    cook('A');
    expect(ok(await takeBack(hub, waiter, 'O1', ['A'])).result).toMatchObject({ taken_back: [], skipped: ['A'] });
    expect((await takeBack(hub, waiter, 'O1', ['X'])).status).toBe(404);
    expect((await takeBack(hub, waiter, 'OX', ['A'])).status).toBe(404);
    takeaway('O2', [{ order_item_id: 'D', deal_id: FX.deal } as never]);
    expect((await takeBack(hub, waiter, 'O2', ['D'])).status).toBe(400);
  });

  it('a cancelled order, a cancelled dish, a dish sent back or remade, its replacement may', async () => {
    takeaway('O1', [N('A'), N('B')]);
    cook('A', 'B');
    ok(await serve(hub, waiter, 'O1', ['A', 'B']));
    append(hub, [k.on('O1', 'ItemVoided', { order_item_id: 'B', units: 1 })], { actor: STAFF.manager });
    expect(stage(await takeBack(hub, waiter, 'O1', ['B']))).toEqual([409, 'ITEM_WRONG_STAGE', 'voided']);
    for (const mode of ['fix', 'remake'] as const) {
      ok(await post(hub, manager, 'return-to-kitchen', 'ReturnToKitchen', { order_item_id: 'A', return_order_item_id: `A_${mode}`, mode }));
      expect(stage(await takeBack(hub, waiter, 'O1', ['A']))).toEqual([409, 'ITEM_WRONG_STAGE', 'returned']);
      cook(`A_${mode}`);
      ok(await serve(hub, waiter, 'O1', [`A_${mode}`]));
      ok(await takeBack(hub, waiter, 'O1', [`A_${mode}`]));
      expect(k.engine().lines[`A_${mode}`]!.stage).toBe('done');
      if (mode === 'fix') break;
    }
    append(hub, [k.on('O1', 'OrderCancelled', { order_id: 'O1' })], { actor: STAFF.manager });
    expect(stage(await takeBack(hub, waiter, 'O1', ['A_fix']))).toEqual([409, 'ITEM_WRONG_STAGE', 'cancelled']);
  });

  it('a dish of a counter with its own undo', async () => {
setZoneStock(hub, FX.zone, FX.zoneItem, 5);
    table('O1', [{ order_item_id: 'Z', item_id: FX.zoneItem, from_zone: true } as never], { table_id: FX.zoneTable });
    expect(k.line('Z')['served_at']).not.toBeNull();
    expect(stage(await takeBack(hub, waiter, 'O1', ['Z']))).toEqual([409, 'ITEM_WRONG_STAGE', 'zone_served']);
  });

  it('[T-8] who may hand over this order may take back: the Pass, a waiter; not a stranger to the table, not one without the right', async () => {
    table('O1', [N('A')], { holder: STAFF.orderTaker });
    table('O2', [N('B')], { holder: OWN, table_id: VX.tables.T5 });
    cook('A', 'B');
    ok(await serve(hub, waiter, 'O1', ['A']));
    ok(await serve(hub, waiter, 'O2', ['B']));
    const own = signIn(hub, OWN);
    expect((await takeBack(hub, own, 'O1', ['A'])).error).toMatchObject({ code: 'PERMISSION_DENIED', details: { reason: 'outside_scope' } });
    expect((await takeBack(hub, signIn(hub, NOBODY), 'O1', ['A'])).error).toMatchObject({ code: 'PERMISSION_DENIED', details: { permission: 'mark-served' } });
    ok(await takeBack(hub, own, 'O2', ['B']));
    ok(await takeBack(hub, pass, 'O1', ['A']));
  });
});

describe('[24 T-6a] no free way off the bill', () => {
  const remove = (order_id: string, id: string, seating_id?: string) => post(hub, waiter, 'remove-items', 'RemoveItems', { order_id, ...(seating_id === undefined ? {} : { seating_id }), lines: [{ order_item_id: id }] });

  it('a cola taken back is not removed; it is cancelled with an approval', async () => {
    // a line no station gets, as 04's cold drink (servedColdDrink): the kitchen holds nothing of it
    takeaway('O1', [N('A'), { order_item_id: 'C', item_id: VX.drink, item: { station_id: null } } as never]);
    cook('A');
    ok(await serve(hub, waiter, 'O1', ['A', 'C']));
    expect(event(ok(await takeBack(hub, waiter, 'O1', ['C'])))).toMatchObject({ lines: [{ to: 'done', done_at: null, point_id: null }], reentry: null });
    const r = await remove('O1', 'C');
    expect([r.status, r.error!.code, (r.error!.details as { stage: string }).stage]).toEqual([409, 'ITEM_WRONG_STAGE', 'taken_back']);
    const v = ok(await post(hub, waiter, 'void-items', 'VoidItems', { order_id: 'O1', lines: [{ order_item_id: 'C', units: 1, disposition: 'wastage' }], reason_code: 'other', note: 'test' }));
    expect(v.result).toMatchObject({ pending: [{ alert_id: expect.any(String) }] });
  });

  it('a station row the kitchen let go is not removed either', async () => {
    takeaway('O1', [N('A'), N('B')]);
    cook('A', 'B');
    ok(await serve(hub, waiter, 'O1', ['A', 'B']));
    hub.clock.advance(60 * MINUTE);
    waiter = signIn(hub, STAFF.orderTaker);
    ok(await takeBack(hub, waiter, 'O1', ['A']));
    hub.deps.db.prepare(`UPDATE order_lines SET served_at = NULL WHERE order_item_id = 'B'`).run();
    expect((await remove('O1', 'B')).error!.details).toMatchObject({ stage: 'out_of_engine' });
  });
});

describe('[24 T-12] "Served" noted on a tablet without the hub', () => {
  const queued = (who: Who, at: number) =>
    hub.app.inject({
      method: 'POST',
      url: '/commands/mark-served',
      headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken, 'x-queued-at': String(at) },
      payload: { command_id: `q-${at}`, tenant_id: 'tenant-a', branch_id: 'branch-1', command_type: 'MarkServed', payload: { lines: [{ order_id: 'O1', order_item_ids: ['A'] }] }, occurred_at: at, actor_id: who.staffId, device_id: who.deviceId },
    });

  it('before the take-back: not served again, also when the session began after it; after it: served', async () => {
    takeaway('O1', [N('A')]);
    cook('A');
    const noted = hub.clock.branchNow();
    ok(await serve(hub, waiter, 'O1', ['A']));
    hub.clock.advance(5 * MINUTE);
    ok(await takeBack(hub, pass, 'O1', ['A']));
    hub.clock.advance(5 * MINUTE);
    const later = signIn(hub, STAFF.orderTaker); // the hub lifts the noted time to this session's start, after the take-back
    const before = await queued(later, noted);
    expect(before.json().data.result).toMatchObject({ served: 0, skipped: ['A'] });
    expect(k.line('A')['served_at']).toBeNull();
    const after = await queued(later, hub.clock.branchNow() - MINUTE);
    expect(after.json().data.result).toMatchObject({ served: 1, skipped: [] });
  });
});
