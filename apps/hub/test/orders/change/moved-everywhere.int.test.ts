import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { lineTotalMinor } from '@pos/domain';
import type { EngineState } from '@pos/engine';
import type { PosEvent } from '@pos/events';
import { CHECK_OLD_AMOUNT, REMOVALS_AFTER_CHECK } from '../../../src/billing/check-printed';
import { boardKeysOf } from '../../../src/delivery/board-frames';
import { readSlipFacts } from '../../../src/engine-host/kinds';
import { readUntrackedIds } from '../../../src/engine-host/replay';
import { roundsOf } from '../../../src/guest/rounds';
import { foodCostDay } from '../../../src/inventory/queries/food-cost';
import { readDayLines, readDayOrderEvents } from '../../../src/inventory/usage';
import { resetLineGuard } from '../../../src/orders/line-guard';
import { lineMoneyTouched } from '../../../src/orders/open-order-bill';
import { branchConfig, swapBranchConfig } from '../../../src/sync/branch-config-holder';
import { ackCheckPrint } from '../../helpers/check-ack';
import { aDirectory } from '../../helpers/fixtures';
import { createTestHub, openSession, pairDevice, seedDirectory, type TestHub } from '../../helpers/test-hub';
import { appendOrder, FX, openDay, openSeating, setZoneStock } from '../fixtures';
import { lineRow, movedEv, orderRow, put } from './moves';

// 21 §4: tables, bill plans and deliveries after a change, and every reader that looks up a dish by where it was added.
let hub: TestHub;
let cmd = 0;
beforeEach(async () => {
  hub = await createTestHub();
  const base = await aDirectory();
  const grant = (permission: string) => ({ permission, grant_type: 'allowed' as const, approver_role_id: null, approver_role_ids: [], scope: 'branch' as const });
  await seedDirectory(hub, {
    ...base,
    roles: [...base.roles, { role_id: 'R_ALL', name: 'R_ALL', session_idle_ttl_ms: 36_000_000, permissions: [grant('set-line-weight'), grant('mark-item-returned')] }],
    staff: [...base.staff, { staff_id: 'S_ALL', display_name: 'S_ALL', pin_hash: base.staff[0]!.pin_hash, role_ids: ['R_ALL'], denied_permissions: [], lead_staff_id: null, floor_ids: [] }],
  });
  openDay(hub, { stock: { [FX.stock]: 100_000 } });
  setZoneStock(hub, FX.zone, FX.zoneItem, 50);
  openSeating(hub, { table_id: FX.zoneTable, seating_id: 'S1' });
  openSeating(hub, { table_id: FX.table, seating_id: 'S2' });
});
afterEach(async () => {
  resetLineGuard();
  swapBranchConfig(null);
  await hub.close();
});

const db = () => hub.deps.db;
const toTable = (seating: string) => ({ order_type: 'dine_in' as const, table_key: `dine_in:${seating}`, bill_key: `dine_in:${seating}`, seating_id: seating, token: null });
const move = (from: string, to: string, ids: string[], o: Parameters<typeof movedEv>[4] = {}) => put(hub, to, 'OrderLinesMoved', movedEv(hub, from, to, ids.map((order_item_id) => ({ order_item_id })), o));
const atTable = (lines: Parameters<typeof appendOrder>[1]['lines']) => appendOrder(hub, { order_type: 'dine_in', seating_id: 'S1', lines }).order_id;
const serve = (order_id: string, id: string) => {
  const t = () => hub.clock.branchNow();
  const station_id = lineRow(hub, id).station_id as string;
  put(hub, station_id, 'FireDispatched', { station_id, order_item_ids: [id], load_id: null, due_at: t(), reason: 'pulled' }, 'station');
  put(hub, order_id, 'ItemStarted', { order_item_id: id, started_at: t(), source: 'tap' });
  put(hub, order_id, 'ItemDone', { order_item_id: id, done_at: t(), source: 'tap' });
  put(hub, order_id, 'ItemServed', { order_item_ids: [id], source: 'tap' });
};
async function send(command_type: string, url: string, payload: object): Promise<{ data?: { result: Record<string, unknown> }; error?: { code: string } }> {
  const device = pairDevice(hub, { type: 'tablet' });
  const session = openSession(hub, { kind: 'staff', staffId: 'S_ALL', deviceId: device.deviceId });
  const res = await hub.app.inject({
    method: 'POST',
    url: `/commands/${url}`,
    headers: { authorization: `Bearer ${device.token}`, 'x-session-token': session.token },
    payload: { command_id: `c-${(cmd += 1)}`, tenant_id: 'tenant-a', branch_id: 'branch-1', command_type, payload, occurred_at: hub.clock.branchNow(), actor_id: 'S_ALL', device_id: device.deviceId },
  });
  return res.json() as never;
}

describe('[21 §4; 02a v1.1.40] tables', () => {
  const state = (s: string) => db().prepare('SELECT state FROM seatings WHERE seating_id = ?').pluck().get(s);
  it('the target has a round; the source has no order left and stays the guests’', () => {
    const from = atTable([{ order_item_id: 'A', item_id: FX.naan }]);
    expect([state('S1'), state('S2')]).toEqual(['ORDERED', 'SEATED']);
    move(from, 'X', ['A'], { order: toTable('S2') });
    put(hub, from, 'OrderEmptied', { order_id: from, moved_to_order_id: 'X', change_id: 'C-X' });
    expect([state('S1'), state('S2')]).toEqual(['SEATED', 'ORDERED']);
    expect(db().prepare('SELECT order_id, seating_id, cancelled FROM seating_orders ORDER BY cancelled').all()).toEqual([{ order_id: 'X', seating_id: 'S2', cancelled: 0 }, { order_id: from, seating_id: 'S1', cancelled: 1 }]);
  });
  it('a part that leaves asks nothing of the table; a takeaway gives no seating a round', () => {
    const from = atTable([{ order_item_id: 'A', item_id: FX.naan }, { order_item_id: 'B', item_id: FX.naan }]);
    move(from, 'X', ['A']);
    expect(state('S1')).toBe('ORDERED');
    expect(db().prepare('SELECT COUNT(*) FROM seating_orders').pluck().get()).toBe(1);
  });
});

describe('[21 R-17; 05 v1.0.120 CO-2] an open split plan', () => {
  it('loses the dishes that leave, a divided line only the pieces that go, last split first', () => {
    const from = atTable([{ order_item_id: 'A', item_id: FX.naan }, { order_item_id: 'B', item_id: FX.naan }, { order_item_id: 'C', item_id: FX.zoneItem, quantity: 5, from_zone: true }]);
    put(hub, 'BILL', 'BillOpened', { bill_id: 'BILL', scope: 'seating', seating_id: 'S1', bill_key: null, order_type: 'dine_in', prices_include_tax: false, rounding: { step_minor: null, mode: 'nearest', applies_to: 'all' } }, 'bill');
    const l = (order_item_id: string, units: number) => ({ order_item_id, order_id: from, units });
    put(hub, 'BILL', 'BillSplitsSet', { bill_id: 'BILL', mode: 'items', splits: [{ split_no: 1, lines: [l('A', 1), l('C', 2)], share_minor: null }, { split_no: 2, lines: [l('B', 1), l('C', 3)], share_minor: null }] }, 'bill');
    move(from, 'X', ['A']);
    put(hub, 'Y', 'OrderLinesMoved', movedEv(hub, from, 'Y', [{ order_item_id: 'C', from_units: 5, units: 4, new_order_item_id: 'C2' }], { order: { token: 10 } }));
    expect(db().prepare('SELECT split_no, order_item_id, units FROM bill_split_lines ORDER BY split_no, order_item_id').all()).toEqual([{ split_no: 1, order_item_id: 'C', units: 1 }, { split_no: 2, order_item_id: 'B', units: 1 }]);
  });
});

describe('[21 §4; 12 v1.13 CO-3] deliveries', () => {
  it('the target is a root or an addition; left empty it says where it went', () => {
    const from = atTable([{ order_item_id: 'A', item_id: FX.naan }, { order_item_id: 'B', item_id: FX.naan }]);
    const delivery = { order_type: 'delivery' as const, table_key: 'delivery:X', bill_key: 'delivery:X' };
    move(from, 'X', ['A'], { order: { ...delivery, token: 20 } });
    move(from, 'Y', ['B'], { order: { ...delivery, token: null, adds_to_order_id: 'X' } });
    move('Y', 'Z', ['B'], { order: { token: 11 } });
    put(hub, 'Y', 'OrderEmptied', { order_id: 'Y', moved_to_order_id: 'Z', change_id: 'C' });
    expect(db().prepare('SELECT order_id, bill_key, is_root, cancelled, moved_to_order_id FROM delivery_orders ORDER BY order_id').all()).toEqual([
      { order_id: 'X', bill_key: 'delivery:X', is_root: 1, cancelled: 0, moved_to_order_id: null },
      { order_id: 'Y', bill_key: 'delivery:X', is_root: 0, cancelled: 1, moved_to_order_id: 'Z' },
    ]);
  });
});

describe('[21 §4; 02b v1.0.79 CO-2] who reads a dish by where it was added', () => {
  it('a weight after the change: the price per kg in force, with the extras’ (R-8)', async () => {
    const from = atTable([{ order_item_id: 'W', item_id: FX.gram, quantity: undefined as never, item: { quantity: null, line_total_minor: null } }]);
    const price = { price_minor: 440_000, extra_price_minor: null, allocated_price_minor: null, options: [{ option_id: 'O', price_minor: 5_000, charge_minor: 5_000 }], line_total_minor: null };
    put(hub, 'X', 'OrderLinesMoved', movedEv(hub, from, 'X', [{ order_item_id: 'W', price }]));
    move('X', 'Y', ['W'], { order: { token: 10 } });
    const r = await send('SetLineWeight', 'set-line-weight', { order_item_id: 'W', quantity: 1_500 });
    expect(r.error).toBeUndefined();
    expect(r.data!.result).toEqual({ line_total_minor: lineTotalMinor(440_000, 1_500, 'g') + 5_000 });
    expect(lineRow(hub, 'W')).toMatchObject({ order_id: 'Y', line_total_minor: lineTotalMinor(440_000, 1_500, 'g') + 5_000, price_minor: 440_000 });
  });

  it('a dish moved twice is sent back: its copy is found, the new plate is a remake wherever both go next', async () => {
    const from = atTable([{ order_item_id: 'A', item_id: FX.naan }]);
    move(from, 'X', ['A']);
    move('X', 'Y', ['A'], { order: { token: 10 } });
    serve('Y', 'A');
    const r = await send('ReturnToKitchen', 'return-to-kitchen', { order_item_id: 'A', return_order_item_id: 'A-R', reason_code: 'cold', note: null, mode: 'remake' });
    expect(r.error).toBeUndefined();
    expect(lineRow(hub, 'A-R')).toMatchObject({ order_id: 'Y', added_order_id: 'Y', return_of: 'A' });
    move('Y', 'Z', ['A', 'A-R'], { order: toTable('S2') });
    const day = db().prepare("SELECT event_id FROM events WHERE event_type = 'BusinessDayOpened'").pluck().get() as string;
    expect(readDayLines(db(), day).find((l) => l.order_item_id === 'A-R')).toMatchObject({ order_id: 'Z', is_remake: 1, orig_item_id: FX.naan });
  });

  it('what was voided on the way is still counted: on the first order and on the one between', () => {
    const cola = { order_item_id: 'C', item_id: FX.zoneItem, quantity: 5, from_zone: true };
    const from = atTable([cola]);
    const voided = (order_id: string) => put(hub, order_id, 'ItemVoided', { order_item_id: 'C', units: 1, refund_minor: 15_000, comp_voided_minor: 0, disposition: 'wastage' });
    voided(from);
    move(from, 'X', ['C']);
    voided('X');
    move('X', 'Y', ['C'], { order: { token: 10 } });
    voided('Y');
    expect(readDayOrderEvents(db(), ['Y'], ['ItemVoided']).map((e) => e.stream_id)).toEqual([from, 'X', 'Y']);
  });

  it('the names of dishes that run late, and the token they stand under now', () => {
    const from = atTable([{ order_item_id: 'A', item_id: FX.naan }, { order_item_id: 'B', item_id: FX.piece }]);
    move(from, 'X', ['A']);
    move('X', 'Y', ['A'], { order: { token: 10 } });
    const read = readSlipFacts(db(), hub.deps.state.get(), ['Y']);
    expect([...read.facts]).toEqual([['A', expect.objectContaining({ name: 'Naan' })]]);
    expect(read.idents.get('Y')).toBe('#10');
    expect([...readSlipFacts(db(), hub.deps.state.get(), [from]).facts.keys()]).toEqual(['B']);
  });

  it('both bills have changed; a round of dishes no kitchen makes is none of the engine’s, live and after a restart', () => {
    const from = atTable([{ order_item_id: 'A', item_id: FX.naan }, { order_item_id: 'C', item_id: FX.zoneItem, quantity: 2, from_zone: true }]);
    move(from, 'X', ['C']);
    const events = db().prepare("SELECT event_type, stream_type, stream_id, payload FROM events WHERE event_type = 'OrderLinesMoved'").all().map((e) => ({ ...(e as object), payload: JSON.parse((e as { payload: string }).payload) as unknown }));
    expect(lineMoneyTouched(events as never).sort()).toEqual([from, 'X'].sort());
    expect(hub.deps.state.get().orders.X).toBeUndefined();
    expect(readUntrackedIds(db(), 'branch-1', 0)).toContainEqual({ op: 'add', id: 'X' });
    expect(orderRow(hub, 'X').moved_from_order_id).toBe(from);
  });
});

describe('[21 §4; 05 v1.0.120 CO-2] the printed check bill', () => {
  const open = (bill_id: string, seating_id: string) =>
    put(hub, bill_id, 'BillOpened', { bill_id, scope: 'seating', seating_id, bill_key: null, order_type: 'dine_in', prices_include_tax: false, rounding: { step_minor: null, mode: 'nearest', applies_to: 'all' } }, 'bill');
  const print = (bill_id: string) => {
    hub.clock.advance(1_000);
    ackCheckPrint(db(), bill_id, hub.clock.branchNow());
  };
  const remove = (order_id: string, id: string) => put(hub, order_id, 'ItemRemoved', { order_item_id: id, units: 1 });
  /** the flag of every removal of a line, oldest first */
  const flags = (id: string) => {
    const rows = db().prepare("SELECT seq, recorded_at AS at FROM events WHERE event_type = 'ItemRemoved' AND json_extract(payload, '$.order_item_id') = ? ORDER BY seq").all(id) as Array<{ seq: number; at: number }>;
    return (db().prepare(REMOVALS_AFTER_CHECK).all({ removals: JSON.stringify(rows.map((r) => ({ ...r, id }))) }) as Array<{ after_check: number }>).map((r) => r.after_check);
  };
  const cola = () => atTable([{ order_item_id: 'C', item_id: FX.zoneItem, quantity: 5, from_zone: true }]);

  it('it was on table 1’s paper: its removal at the next table still shows, and so does the one before it went', () => {
    open('B1', 'S1');
    const from = cola();
    remove(from, 'C');
    print('B1');
    remove(from, 'C');
    move(from, 'X', ['C'], { order: toTable('S2') });
    remove('X', 'C');
    expect(flags('C')).toEqual([0, 1, 1]);
  });

  it('a paper of the next table made before the dish came, and one of the old table made after it left, never showed it', () => {
    open('B1', 'S1');
    open('B2', 'S2');
    const from = cola();
    print('B2');
    move(from, 'X', ['C'], { order: toTable('S2') });
    print('B1');
    remove('X', 'C');
    expect(flags('C')).toEqual([0]);
    print('B2');
    remove('X', 'C');
    expect(flags('C')).toEqual([0, 1]);
  });

  it('an older dish comes to a table with a printed bill: that paper shows an old amount', () => {
    open('B2', 'S2');
    const from = cola();
    appendOrder(hub, { order_type: 'dine_in', seating_id: 'S2', lines: [{ order_item_id: 'N', item_id: FX.naan }] });
    print('B2');
    const old = () => db().prepare(`SELECT ${CHECK_OLD_AMOUNT('b', 'b.seating_id')} FROM bills b WHERE b.bill_id = 'B2'`).pluck().get();
    expect(old()).toBe(0);
    move(from, 'X', ['C'], { order: toTable('S2') });
    expect(old()).toBe(1);
  });
});

describe('[21 §4] the board, the lock, the phone, the food cost', () => {
  it('the delivery board hears of a round no kitchen makes, when it comes and when it goes', () => {
    const from = atTable([{ order_item_id: 'C', item_id: FX.zoneItem, quantity: 2, from_zone: true }]);
    const keys = (stream: string, type: string) => {
      const row = db().prepare('SELECT event_type, stream_type, stream_id, payload FROM events WHERE stream_id = ? AND event_type = ? ORDER BY seq DESC').get(stream, type) as { payload: string };
      return boardKeysOf([{ ...row, payload: JSON.parse(row.payload) as unknown } as unknown as PosEvent], hub.deps.state.get() as EngineState, db());
    };
    move(from, 'X', ['C'], { order: { order_type: 'delivery', table_key: 'delivery:X', bill_key: 'delivery:X', token: 20 } });
    expect(keys('X', 'OrderLinesMoved')).toEqual(['delivery:X']);
    move('X', 'Y', ['C'], { order: { token: 10 } });
    expect(keys('Y', 'OrderLinesMoved')).toEqual(['delivery:X']);
    put(hub, 'X', 'OrderEmptied', { order_id: 'X', moved_to_order_id: 'Y', change_id: 'C' });
    expect(keys('X', 'OrderEmptied')).toEqual(['delivery:X']);
  });

  it('the locks of both tables live on', () => {
    const from = atTable([{ order_item_id: 'A', item_id: FX.naan }]);
    const lock = db().prepare("INSERT INTO table_locks (table_id, seating_id, staff_id, device_id, locked_at, last_activity_at, last_touch_at) VALUES (?, ?, 'S_CASH', 'D_FIXTURE', 1, 1, 1) ON CONFLICT (table_id) DO UPDATE SET staff_id = 'S_CASH', device_id = 'D_FIXTURE', last_activity_at = 1");
    lock.run(FX.zoneTable, 'S1');
    lock.run(FX.table, 'S2');
    const at = move(from, 'X', ['A'], { order: toTable('S2') });
    expect(db().prepare('SELECT last_activity_at FROM table_locks ORDER BY table_id').pluck().all()).toEqual([at, at]);
  });

  it('a dish that stood ready stands ready at its new round: a Ready taken back counts there, not at the old one', () => {
    const from = atTable([{ order_item_id: 'A', item_id: FX.naan }, { order_item_id: 'B', item_id: FX.naan }]);
    const ready = (order_id: string, ids: string[]) => put(hub, order_id, 'ReadyToServe', { order_id, point_id: 'P', order_item_ids: ids, table_id: null, alert_id: null });
    const back = (order_id: string) => put(hub, order_id, 'ReadyToServeUndone', { order_id, point_id: 'P', alert_id: null });
    const status = (seating_id: string) =>
      roundsOf({ db: db(), config: branchConfig()!, state: hub.deps.state.get() as EngineState, now: hub.clock.branchNow() }, { seating_id, party_no: 1 }).flatMap((r) => r.lines.map((l) => l.status));
    ready(from, ['A', 'B']);
    move(from, 'X', ['A'], { order: toTable('S2') });
    expect([status('S1'), status('S2')]).toEqual([['ready'], ['ready']]);
    back(from);
    expect(status('S1')).not.toEqual(['ready']);
    expect(status('S2')).toEqual(['ready']);
    back('X');
    expect(status('S2')).not.toEqual(['ready']);
  });

  it('the pieces that go keep the reason they were given free for', () => {
    const from = atTable([{ order_item_id: 'C', item_id: FX.zoneItem, quantity: 5, from_zone: true }]);
    put(hub, from, 'LineComped', { order_item_id: 'C', units: 5, value_minor: lineRow(hub, 'C').refundable_minor, reason_code: 'quality', note: null, requester_staff_id: 'S_CASH', alert_id: null, approver_staff_id: null, comp_category: 'staff_meal' });
    put(hub, 'X', 'OrderLinesMoved', movedEv(hub, from, 'X', [{ order_item_id: 'C', from_units: 5, units: 3, new_order_item_id: 'C2' }]));
    const day = db().prepare("SELECT event_id FROM events WHERE event_type = 'BusinessDayOpened'").pluck().get() as string;
    expect(foodCostDay(db(), branchConfig(), day).comps.map((c) => [c.order_item_id, c.units, c.comp_category]).sort()).toEqual([['C', 2, 'staff_meal'], ['C2', 3, 'staff_meal']]);
  });
});
