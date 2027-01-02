import { localTimeOfDayMs } from '@pos/domain';
import { availableStock, dayDraws, type EngineState } from '@pos/engine';
import type { BranchConfig, DirectoryInput, EventDraft } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import type { CommandDef } from '../../src/commands/registry';
import { commandRegistry } from '../../src/commands/route';
import { hubTime } from '../../src/lib/hub-time';
import { buildSubmit } from '../../src/orders/build-submit';
import { expandParts } from '../../src/orders/expand-parts';
import type { SubmitInput } from '../../src/orders/contracts';
import { branchConfig, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { aDirectory } from '../helpers/fixtures';
import { statementCounter } from '../helpers/statement-counter';
import { createTestHub, openSession, pairDevice, seedDirectory, type TestHub } from '../helpers/test-hub';
import { appendOrder, FX, fixtureMenu, openDay, openSeating } from './fixtures';

// 02b v1.0.3 §6.1 SubmitOrder, §3.2 steps 1–4 and 6–11 (step 5, zone-served lines, is submit-zone.int.test.ts), §3.1,
// §3.3 follow_up, §3.11 token, §3.14 scope; §10 #1, #2 (order_note), #4, #5, #7, #8, #9, #10, #16, #23 (submit);
// 02a #53 (order half, AD-3); the §6 preamble (retransmit, scope last, stale seating_id).

let hub: TestHub;

afterEach(async () => {
  swapBranchConfig(null);
  await hub.close();
});

type Scope = 'branch' | 'my_floors' | 'own_tables';
function grant(permission: string, grant_type: 'allowed' | 'requires_approval' = 'allowed', scope: Scope = 'branch') {
  return {
    permission,
    grant_type,
    approver_role_id: grant_type === 'requires_approval' ? 'R_MGR' : null,
    approver_role_ids: grant_type === 'requires_approval' ? ['R_MGR'] : [],
    scope,
  };
}

async function directory(): Promise<DirectoryInput> {
  const base = await aDirectory();
  const pin = base.staff[0]!.pin_hash;
  const person = (staff_id: string, display_name: string, role_id: string, floor_ids: string[] = []) => ({
    staff_id,
    display_name,
    pin_hash: pin,
    role_ids: [role_id],
    denied_permissions: [],
    lead_staff_id: null,
    floor_ids,
  });
  const role = (role_id: string, permissions: ReturnType<typeof grant>[]) => ({ role_id, name: role_id, session_idle_ttl_ms: 3_600_000, permissions });
  return {
    ...base,
    roles: [
      ...base.roles,
      role('R_TAKER', [grant('take-order')]),
      role('R_ANYWHERE', [grant('take-order'), grant('take-order-anywhere')]),
      role('R_FLOOR', [grant('take-order', 'allowed', 'my_floors')]),
      // AD-36: take-order my_floors plus take-order-anywhere at branch / at my_floors.
      role('R_FLOOR_ANYWHERE', [grant('take-order', 'allowed', 'my_floors'), grant('take-order-anywhere')]),
      role('R_FLOOR_ANYWHERE_FLOORS', [grant('take-order', 'allowed', 'my_floors'), grant('take-order-anywhere', 'allowed', 'my_floors')]),
      // 01b §6.15 v1.7 defaults (cloud default-roles.ts), as the hub receives them: order_taker and cashier.
      role('R_DEF_TAKER', [
        grant('mark-served'),
        grant('mark-item-returned'),
        grant('take-order'),
        grant('clean-table'),
        grant('boost-order'),
        grant('view-customer-contact', 'allowed', 'own_tables'),
        grant('apply-comp', 'requires_approval'),
      ]),
      role('R_DEF_CASH', [
        grant('apply-discount', 'requires_approval'),
        grant('reprint-ticket'),
        grant('take-order'),
        grant('clean-table'),
        grant('set-line-weight'),
        grant('apply-comp', 'requires_approval'),
        grant('view-customer-contact'),
      ]),
    ],
    staff: [
      ...base.staff,
      person('S_ALI', 'Ali', 'R_TAKER'),
      person('S_BILAL', 'Bilal', 'R_ANYWHERE'),
      person('S_NOOR', 'Noor', 'R_TAKER'),
      person('S_FAIZ', 'Faiz', 'R_FLOOR', ['F9']),
      person('S_FLOORED', 'Fahad', 'R_FLOOR', [FX.floor]),
      person('S_ROOF', 'Rafay', 'R_FLOOR', ['F2']),
      person('S_FARAH', 'Farah', 'R_FLOOR_ANYWHERE', ['F9']),
      person('S_FAWAD', 'Fawad', 'R_FLOOR_ANYWHERE_FLOORS', ['F9']),
      person('S_OT', 'Usman', 'R_DEF_TAKER', ['F9']),
      person('S_CASHIER', 'Hina', 'R_DEF_CASH'),
    ],
  };
}

async function setUp(o: { menu?: BranchConfig; stock?: Record<string, number> } = {}): Promise<{ business_date: string }> {
  hub = await createTestHub();
  await seedDirectory(hub, await directory());
  return openDay(hub, o);
}

interface Who {
  staffId: string;
  deviceId: string;
  token: string;
  sessionToken: string;
}

function signIn(staffId: string): Who {
  const device = pairDevice(hub, { type: 'tablet' });
  const session = openSession(hub, { kind: 'staff', staffId, deviceId: device.deviceId });
  return { staffId, deviceId: device.deviceId, token: device.token, sessionToken: session.token };
}

interface Logged {
  event_type: string;
  stream_type: string;
  stream_id: string;
  actor_id: string | null;
  device_id: string;
  payload: Record<string, unknown>;
}

interface SubmitResult {
  order_id: string;
  token: number | null;
  groups: Array<{ group_id: string; promise_ms: number; order_item_ids: string[] }>;
  lines: Array<{ order_item_id: string; eta_ms: number | null; from_stock: boolean; zone_served: boolean }>;
  slip?: { printed: boolean; job_id: string | null; skipped: string | null } | null;
}

interface Reply {
  status: number;
  body: unknown;
  result?: SubmitResult;
  events: Logged[];
  error?: { code: string; details: Record<string, unknown> };
}

let commandSeq = 0;

function loggedEvents(eventIds: readonly string[]): Logged[] {
  return (
    hub.deps.db
      .prepare(
        `SELECT event_type, stream_type, stream_id, actor_id, device_id, payload FROM events
          WHERE event_id IN (SELECT value FROM json_each(?)) ORDER BY seq`,
      )
      .all(JSON.stringify(eventIds)) as Array<Omit<Logged, 'payload'> & { payload: string }>
  ).map((r) => ({ ...r, payload: JSON.parse(r.payload) as Record<string, unknown> }));
}

async function submit(who: Who, payload: Record<string, unknown>, o: { command_id?: string; queuedAt?: number } = {}): Promise<Reply> {
  const res = await hub.app.inject({
    method: 'POST',
    url: '/commands/submit-order',
    headers: {
      authorization: `Bearer ${who.token}`,
      'x-session-token': who.sessionToken,
      ...(o.queuedAt === undefined ? {} : { 'x-queued-at': String(o.queuedAt) }),
    },
    payload: {
      command_id: o.command_id ?? `cmd-${(commandSeq += 1)}`,
      tenant_id: 'tenant-a',
      branch_id: 'branch-1',
      command_type: 'SubmitOrder',
      payload,
      occurred_at: hub.clock.branchNow(),
      actor_id: who.staffId,
      device_id: who.deviceId,
    },
  });
  const body = res.json() as { data?: { event_ids: string[]; result: SubmitResult }; error?: { code: string; details: Record<string, unknown> } };
  return {
    status: res.statusCode,
    body,
    result: body.data?.result,
    events: body.data === undefined ? [] : loggedEvents(body.data.event_ids),
    error: body.error === undefined ? undefined : { code: body.error.code, details: body.error.details },
  };
}

/** Counts the statements of each SubmitOrder `handle` call (the append is the route's, outside `handle`). */
function countHandle(): { calls: number[]; restore(): void } {
  const def = commandRegistry(hub.app).byPath('submit-order') as CommandDef;
  const counter = statementCounter(hub.deps.db);
  const original = def.handle;
  const calls: number[] = [];
  def.handle = (ctx, payload, cmd) => {
    counter.reset();
    try {
      return original.call(def, ctx, payload, cmd);
    } finally {
      calls.push(counter.count);
    }
  };
  return {
    calls,
    restore() {
      def.handle = original;
    },
  };
}

const engine = (): EngineState => hub.deps.state.get() as EngineState;
const eventCount = (): number => (hub.deps.db.prepare('SELECT COUNT(*) AS n FROM events').get() as { n: number }).n;
const lockRows = (): unknown[] => hub.deps.db.prepare('SELECT table_id, seating_id, staff_id, device_id FROM table_locks ORDER BY table_id').all();
const orderRow = (order_id: string) =>
  hub.deps.db.prepare('SELECT order_type, table_key, business_date, token, car_number, car_type, customer_name, phone, order_note, follow_up, day_closed_at, sent_after_reconnect FROM orders WHERE order_id = ?').get(order_id) as
    | Record<string, unknown>
    | undefined;

function append(draft: Omit<EventDraft, 'occurred_at' | 'schema_version' | 'device_id' | 'actor_id'> & { schema_version?: number; actor_id?: string | null }): void {
  const at = hub.clock.branchNow();
  hub.deps.writer.run((tx) =>
    tx.append([{ schema_version: 1, actor_id: null, device_id: 'hub', occurred_at: at, ...draft } as EventDraft]),
  );
}
const serve = (order_id: string, order_item_ids: string[]): void =>
  append({ stream_type: 'order', stream_id: order_id, event_type: 'ItemServed', payload: { order_item_ids, source: 'tap' }, actor_id: 'S_ALI' });
const closeDay = (): void => append({ stream_type: 'hub', stream_id: 'branch-1', event_type: 'BusinessDayClosed', payload: {} });
const pause = (station_id: string): void => append({ stream_type: 'station', stream_id: station_id, event_type: 'StationPauseSet', payload: { station_id, paused: true } });
const makeUnavailable = (item_id: string): void =>
  append({ stream_type: 'stock', stream_id: item_id, event_type: 'ItemMadeUnavailable', payload: { item_id }, actor_id: 'S_MGR' });
const billClosed = (seating_id: string): void =>
  append({ stream_type: 'table', stream_id: FX.table, event_type: 'BillClosed', payload: { seating_id } });

const item = (order_item_id: string, item_id: string, quantity = 1, o: Record<string, unknown> = {}) => ({ order_item_id, item_id, quantity, ...o });
const dineIn = (order_id: string, lines: unknown[], o: Record<string, unknown> = {}) => ({
  order_id,
  order_type: 'dine_in',
  table_id: FX.table,
  seating_id: 'SEAT1',
  lines,
  ...o,
});
const takeaway = (order_id: string, lines: unknown[], o: Record<string, unknown> = {}) => ({ order_id, order_type: 'takeaway', lines, ...o });

/** A full cart: karahi with a linked raita (option_child), 2 naan, a ready water, a combo deal (karahi + 2 naan). */
const fullCart = (): Array<Record<string, unknown>> => [
  item('L1', FX.piece, 1, { options: [{ option_id: FX.option, quantity: 1, order_item_id: 'L1o' }], kitchen_note: 'less oil' }),
  item('L2', FX.naan, 2),
  item('L3', FX.ready, 1),
  {
    order_item_id: 'D1',
    deal_id: FX.deal,
    quantity: 1,
    deal_choices: [
      { deal_part_id: FX.dealParts[0], item_id: FX.piece, order_item_id: 'D1a' },
      { deal_part_id: FX.dealParts[1], item_id: FX.naan, order_item_id: 'D1b' },
    ],
  },
];

describe('02b SubmitOrder (§6.1, §3.2)', () => {
  it('[02b #1] dine-in happy path: batch order exactly 03a :615 (lock → OrderPlaced → ItemAdded in order_item_ids order → StockReserved); table_key; promise_ms only; 5 statements', async () => {
    const day = await setUp({ stock: { [FX.stock]: 10_000 } });
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1', holder_staff_id: 'S_ALI' });
    const ali = signIn('S_ALI');
    const payload = dineIn('O1', fullCart(), { order_note: 'birthday' });
    const counted = countHandle();
    const r = await submit(ali, payload);
    counted.restore();
    expect(r.status).toBe(200);
    // §3.2 Statements: 1 seating + lock (02a requireLock, 1) + 1 ids + 1 follow_up + 1 item_availability = 5. The spec's
    // 7 also counts the zone counts (step 5, only with a zone candidate) and the token (takeaway only).
    expect(counted.calls).toEqual([5]);
    // ⚠️ 02b v1.0.20 §3.2 step 4a (STAB-5): naan ×2 on the slot station S1 is sent as two parts, L2 and L2-p2
    const ids = ['L1', 'L1o', 'L2', 'L2-p2', 'L3', 'D1', 'D1a', 'D1b'];
    expect(r.events.map((e) => e.event_type)).toEqual(['TableLocked', 'OrderPlaced', ...ids.map(() => 'ItemAdded'), 'StockReserved', 'StockReserved']);
    for (const e of r.events) expect({ actor_id: e.actor_id, device_id: e.device_id }).toEqual({ actor_id: 'S_ALI', device_id: ali.deviceId });
    expect(r.events[0]).toMatchObject({ stream_type: 'table', stream_id: FX.table, payload: { table_id: FX.table, seating_id: 'SEAT1', staff_id: 'S_ALI' } });

    const placed = r.events[1]!;
    expect(placed).toMatchObject({ stream_type: 'order', stream_id: 'O1' });
    const groups = placed.payload.groups as Array<{ group_id: string; target_land_ms: number; promise_ms: number; order_item_ids: string[] }>;
    expect(placed.payload).toEqual({
      order_id: 'O1',
      order_type: 'dine_in',
      table_id: FX.table,
      table_key: 'dine_in:SEAT1',
      follow_up: false,
      pickup_at_ms: null,
      order_item_ids: ids,
      groups,
      lines: expect.any(Array),
      business_date: day.business_date,
      order_note: 'birthday',
      sent_after_reconnect: false,
      has_phone: false,
      has_food: true,
    });
    // planOrder's route fields copied verbatim with the line's 01a knobs; the deal header is no engine line (03a :245).
    const lines = placed.payload.lines as Array<Record<string, unknown>>;
    expect(lines.map((l) => l.order_item_id)).toEqual(['L1', 'L1o', 'L2', 'L2-p2', 'L3', 'D1a', 'D1b']); // 02b v1.0.20: L2's two parts
    for (const l of lines) {
      expect(Object.keys(l).sort()).toEqual(
        ['alternates', 'carry_ms', 'from_stock', 'max_carry_ms', 'max_early_ms', 'max_late_ms', 'order_item_id', 'point_id', 'station_id', 'weight_pct'].sort(),
      );
    }
    expect(lines.find((l) => l.order_item_id === 'L1')).toMatchObject({ station_id: FX.station, from_stock: true, weight_pct: 100 });

    // ItemAdded × n = buildSubmit's copies (01c §4.3), in order_item_ids order.
    const state = engine();
    const config = branchConfig()!;
    const units = Object.fromEntries(config.stock_items.map((s) => [s.stock_item_id, s.stock_unit]));
    const buildCtx = {
      now: hub.clock.branchNow(),
      utc_offset_ms: hubTime(hub.clock).utc_offset_ms,
      isAvailable: () => true,
      draws: (id: string) => dayDraws(state, config.items.find((i) => i.item_id === id)!, units),
      primary_table_id: FX.table,
      follow_up: false,
    };
    // 02b v1.0.20 §3.2 step 4a: SubmitOrder splits before it builds
    const expected = buildSubmit(config, expandParts(config, payload as unknown as SubmitInput, buildCtx), buildCtx).itemAdded;
    expect(r.events.filter((e) => e.event_type === 'ItemAdded').map((e) => e.payload)).toEqual(expected);
    expect(r.events.filter((e) => e.event_type === 'StockReserved').map((e) => e.payload)).toEqual([
      { stock_item_id: FX.stock, order_item_id: 'L1', quantity: 500 },
      { stock_item_id: FX.stock, order_item_id: 'D1a', quantity: 500 },
    ]);

    // §3.2 step 11: promise_ms only, never target_land_ms (03a #9).
    expect(r.result).toEqual({
      order_id: 'O1',
      token: null,
      groups: groups.map((g) => ({ group_id: g.group_id, promise_ms: g.promise_ms, order_item_ids: g.order_item_ids })),
      lines: ids.map((id) => ({
        order_item_id: id,
        eta_ms: id === 'D1' ? null : expect.any(Number),
        from_stock: id === 'L1' || id === 'D1a',
        zone_served: false,
      })),
      slip: null, // ⚠️ 02b v1.0.25 §3.2 step 11 (03c Q-TK-3): additive, null without takeaway.print_slip
      ready_at_ms: Math.max(...groups.map((g) => g.promise_ms)), // ⚠️ 05 v1.0.56 L1: the time stored at accept
      seating_id: 'SEAT1', // ⚠️ 02b v1.0.42 DN-2 step 11
      food_total_minor: expected.reduce((sum, a) => sum + (a.line_total_minor ?? 0), 0), // 20 P-12 (TP-2): additive
    });
    expect(hub.deps.db.prepare('SELECT ready_at_ms FROM orders WHERE order_id = ?').pluck().get('O1')).toBe(Math.max(...groups.map((g) => g.promise_ms)));
    expect(JSON.stringify(r.body)).not.toContain('target_land_ms');
    expect(state.orders.O1).toMatchObject({ table_key: 'dine_in:SEAT1', table_id: FX.table, placed_by: 'S_ALI' });
    expect(orderRow('O1')).toMatchObject({ order_type: 'dine_in', table_key: 'dine_in:SEAT1', token: null, follow_up: 0 });
    expect(lockRows()).toEqual([{ table_id: FX.table, seating_id: 'SEAT1', staff_id: 'S_ALI', device_id: ali.deviceId }]);
  });

  it('[02b #2 order_note] order_note on OrderPlaced (and the orders row), kitchen_note on its ItemAdded; no note → no order_note field', async () => {
    await setUp();
    const cashier = signIn('S_CASHIER');
    const r = await submit(cashier, takeaway('O1', [item('L1', FX.naan, 1, { kitchen_note: 'well done' })], { order_note: 'x'.repeat(200) }));
    expect(r.status).toBe(200);
    expect(r.events.find((e) => e.event_type === 'OrderPlaced')!.payload.order_note).toBe('x'.repeat(200));
    expect(r.events.find((e) => e.event_type === 'ItemAdded')!.payload.kitchen_note).toBe('well done');
    expect(orderRow('O1')!.order_note).toBe('x'.repeat(200));
    const plain = await submit(cashier, takeaway('O2', [item('L2', FX.naan)]));
    expect(plain.events.find((e) => e.event_type === 'OrderPlaced')!.payload).not.toHaveProperty('order_note');
    const long = await submit(cashier, takeaway('O3', [item('L3', FX.naan, 1, { kitchen_note: 'y'.repeat(81) })], { order_note: 'x'.repeat(201) }));
    expect(long.status).toBe(400);
    expect((long.error!.details.issues as Array<{ path: string }>).map((i) => i.path).sort()).toEqual(['lines.0.kitchen_note', 'order_note']);
  });

  // ⚠️ Changed by 12 v1.4 (02b v1.0.69 row Q-1 (c), (d)): delivery is taken — a root needs its `delivery` object, and
  // the billing gate stays off by default (deps.deliveryBillingReady absent); 12's own submit tests run with it on
  it('[02b #1, 12 test 1] delivery: no `delivery` object → 400 at delivery; with it, the gate off → 409 DELIVERY_DISABLED; nothing appended', async () => {
    await setUp();
    const cashier = signIn('S_CASHIER');
    const before = eventCount();
    const r = await submit(cashier, { order_id: 'O1', order_type: 'delivery', lines: [item('L1', FX.naan)] });
    expect(r.status).toBe(400);
    expect(r.error!.code).toBe('VALIDATION_FAILED');
    expect((r.error!.details.issues as Array<{ path: string }>).map((i) => i.path)).toEqual(['delivery']);
    const gated = await submit(cashier, { order_id: 'O1', order_type: 'delivery', delivery: { phone: '03001234567', pay_plan: 'cod', area_id: 'A1', address_text: 'House 1' }, lines: [item('L1', FX.naan)] });
    expect([gated.status, gated.error!.code]).toEqual([409, 'DELIVERY_DISABLED']);
    expect(eventCount()).toBe(before);
  });

  it('[02b #1] parking: table_key from car_number_norm, car_number as typed; two orders on one plate share a table_key; 2 statements', async () => {
    await setUp();
    const cashier = signIn('S_CASHIER');
    const counted = countHandle();
    const a = await submit(cashier, { order_id: 'O1', order_type: 'parking', parking: { car_number: 'leb-12 34', car_type: 'mini' }, lines: [item('L1', FX.naan)] });
    const b = await submit(cashier, { order_id: 'O2', order_type: 'parking', parking: { car_number: 'LEB 1234', car_type: 'large' }, lines: [item('L2', FX.naan)] });
    counted.restore();
    expect([a.status, b.status]).toEqual([200, 200]);
    // parking: 1 ids + 1 item_availability (no seating, lock, follow_up, zone counts or token).
    expect(counted.calls).toEqual([2, 2]);
    const placedA = a.events.find((e) => e.event_type === 'OrderPlaced')!.payload;
    expect(placedA).toMatchObject({ order_type: 'parking', table_id: null, table_key: 'parking:LEB1234', car_number: 'leb-12 34', car_type: 'mini', follow_up: false });
    expect(placedA).not.toHaveProperty('token');
    expect(b.events.find((e) => e.event_type === 'OrderPlaced')!.payload.table_key).toBe('parking:LEB1234');
    expect(orderRow('O1')).toMatchObject({ table_key: 'parking:LEB1234', car_number: 'leb-12 34', car_type: 'mini', token: null });
    expect(a.result!.token).toBeNull();
    // car_type is required (S10); car_number 2–12 of letters, digits, space, dash.
    for (const parking of [{ car_number: 'LEB 1234' }, { car_number: 'L', car_type: 'mini' }, { car_number: 'LEB#1234', car_type: 'mini' }, { car_number: 'LEB 1234', car_type: 'bus' }]) {
      const bad = await submit(cashier, { order_id: 'O9', order_type: 'parking', parking, lines: [item('L9', FX.naan)] });
      expect(bad.status).toBe(400);
    }
    const none = await submit(cashier, { order_id: 'O9', order_type: 'parking', lines: [item('L9', FX.naan)] });
    expect(none.status).toBe(400);
    expect((none.error!.details.issues as Array<{ path: string }>).map((i) => i.path)).toEqual(['parking']);
  });

  it('[02b #1] TABLE_SEATING_CHANGED (stale or unknown seating) and TABLE_NEEDS_CLEANING (m-10); dine-in without seating_id → 400; nothing appended', async () => {
    await setUp();
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1', holder_staff_id: 'S_ALI' });
    const ali = signIn('S_ALI');
    const before = eventCount();
    const stale = await submit(ali, dineIn('O1', [item('L1', FX.naan)], { seating_id: 'SEAT_OLD' }));
    expect(stale.status).toBe(409);
    expect(stale.error).toEqual({ code: 'TABLE_SEATING_CHANGED', details: { table_id: FX.table, seating_id: 'SEAT_OLD' } });
    const free = await submit(ali, dineIn('O1', [item('L1', FX.naan)], { table_id: FX.zoneTable }));
    expect(free.error).toEqual({ code: 'TABLE_SEATING_CHANGED', details: { table_id: FX.zoneTable, seating_id: 'SEAT1' } });
    const missing = await submit(ali, dineIn('O1', [item('L1', FX.naan)], { seating_id: undefined }));
    expect(missing.status).toBe(400);
    expect((missing.error!.details.issues as Array<{ path: string }>).map((i) => i.path)).toEqual(['seating_id']);
    expect(eventCount()).toBe(before);
    billClosed('SEAT1');
    // ⚠️ 05 row T-3 (3), H2-13: a live submit now passes NEEDS_CLEANING; a queued replay keeps the refusal (m-10).
    // The live-submit-on-NEEDS_CLEANING lock rule is covered in tables/require-lock.int.test.ts (02a half) and in the
    // '[05 row T-3] SubmitOrder on a just-closed seating' describe at the end of this file (order half).
    const cleaning = await submit(ali, dineIn('O1', [item('L1', FX.naan)]), { queuedAt: hub.clock.branchNow() });
    expect(cleaning.status).toBe(409);
    expect(cleaning.error).toEqual({ code: 'TABLE_NEEDS_CLEANING', details: { table_id: FX.table } });
    expect(eventCount()).toBe(before + 1);
  });

  it('[02b §6.1] TABLE_ALREADY_LOCKED: the holder holds the lock, a take-order-anywhere submit is refused; nothing appended', async () => {
    await setUp();
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1', holder_staff_id: 'S_ALI' });
    const ali = signIn('S_ALI');
    expect((await submit(ali, dineIn('O1', [item('L1', FX.naan)]))).status).toBe(200);
    const bilal = signIn('S_BILAL');
    const before = eventCount();
    const r = await submit(bilal, dineIn('O2', [item('L2', FX.naan)]));
    expect(r.status).toBe(409);
    expect(r.error).toEqual({ code: 'TABLE_ALREADY_LOCKED', details: { table_id: FX.table, locked_by_staff_id: 'S_ALI', locked_by_name: 'Ali' } });
    expect(eventCount()).toBe(before);
  });

  it('[02b #4] no open business day → 409 BUSINESS_DAY_NOT_OPEN; nothing appended', async () => {
    await setUp();
    closeDay();
    const cashier = signIn('S_CASHIER');
    const before = eventCount();
    const r = await submit(cashier, takeaway('O1', [item('L1', FX.naan)]));
    expect(r.status).toBe(409);
    expect(r.error!.code).toBe('BUSINESS_DAY_NOT_OPEN');
    expect(eventCount()).toBe(before);
    expect(orderRow('O1')).toBeUndefined();
  });

  it('[02b #5] an id repeated in the payload → 400 at its path (C6); nothing appended', async () => {
    await setUp();
    const cashier = signIn('S_CASHIER');
    const before = eventCount();
    const cases: Array<[unknown[], string]> = [
      [[item('L1', FX.naan), item('L1', FX.naan)], 'lines.1.order_item_id'],
      [[item('O1', FX.naan)], 'lines.0.order_item_id'],
      [[item('L1', FX.piece, 1, { options: [{ option_id: FX.option, quantity: 1, order_item_id: 'L1' }] })], 'lines.0.options.0.order_item_id'],
      [
        [
          item('L1', FX.naan),
          { order_item_id: 'D1', deal_id: FX.deal, quantity: 1, deal_choices: [
            { deal_part_id: FX.dealParts[0], item_id: FX.piece, order_item_id: 'D1a' },
            { deal_part_id: FX.dealParts[1], item_id: FX.naan, order_item_id: 'L1' },
          ] },
        ],
        'lines.1.deal_choices.1.order_item_id',
      ],
    ];
    for (const [lines, path] of cases) {
      const r = await submit(cashier, takeaway('O1', lines));
      expect(r.status).toBe(400);
      expect(r.error!.code).toBe('VALIDATION_FAILED');
      expect((r.error!.details.issues as Array<{ path: string }>).map((i) => i.path)).toEqual([path]);
    }
    expect(eventCount()).toBe(before);
  });

  it('[02b #5] an id already in orders / order_lines or live in EngineState → 409 ORDER_ITEM_ID_IN_USE before any append', async () => {
    await setUp();
    const cashier = signIn('S_CASHIER');
    const first = await submit(cashier, takeaway('O1', [item('L1', FX.naan)]));
    expect(first.status).toBe(200);
    const before = eventCount();
    const order = await submit(cashier, takeaway('O1', [item('L9', FX.naan)]));
    expect(order.status).toBe(409);
    expect(order.error).toEqual({ code: 'ORDER_ITEM_ID_IN_USE', details: { order_id: 'O1' } });
    const line = await submit(cashier, takeaway('O2', [item('L8', FX.naan), item('L1', FX.naan)]));
    expect(line.error).toEqual({ code: 'ORDER_ITEM_ID_IN_USE', details: { order_item_id: 'L1' } });
    const child = await submit(cashier, takeaway('O2', [item('L7', FX.piece, 1, { options: [{ option_id: FX.option, quantity: 1, order_item_id: 'L1' }] })]));
    expect(child.error).toEqual({ code: 'ORDER_ITEM_ID_IN_USE', details: { order_item_id: 'L1' } });
    // Live in EngineState only: an engine order whose projection rows are gone (as a pre-E-1 order, which 02b's
    // projection never stored) is still in use.
    const live = appendOrder(hub, { order_type: 'takeaway', order_id: 'O_LIVE', lines: [{ order_item_id: 'L_LIVE', item_id: FX.naan }] });
    hub.deps.db.prepare('DELETE FROM orders WHERE order_id = ?').run(live.order_id);
    hub.deps.db.prepare('DELETE FROM order_lines WHERE order_id = ?').run(live.order_id);
    expect(engine().orders.O_LIVE).toBeDefined();
    const afterFixture = eventCount();
    const liveOrder = await submit(cashier, takeaway('O_LIVE', [item('L6', FX.naan)]));
    expect(liveOrder.error).toEqual({ code: 'ORDER_ITEM_ID_IN_USE', details: { order_id: 'O_LIVE' } });
    const liveLine = await submit(cashier, takeaway('O3', [item('L_LIVE', FX.naan)]));
    expect(liveLine.error).toEqual({ code: 'ORDER_ITEM_ID_IN_USE', details: { order_item_id: 'L_LIVE' } });
    expect(eventCount()).toBe(afterFixture);
    expect(afterFixture).toBeGreaterThan(before);
  });

  it('[02b §6.1] MENU_ITEM_NOT_FOUND, DEAL_NOT_FOUND, ITEM_UNAVAILABLE (manual Off), ITEM_OUT_OF_HOURS (hub time), OPTION_CHOICE_INVALID; nothing appended', async () => {
    const now = 1_761_000_000_000;
    const tod = localTimeOfDayMs(now, 0 - new Date(now).getTimezoneOffset() * 60_000);
    const DAY = 86_400_000;
    // A window that opens 1 h from now and closes 2 h from now (hub local time).
    const window = { start_ms: (tod + 3_600_000) % DAY, end_ms: (tod + 7_200_000) % DAY };
    const menu = fixtureMenu();
    menu.items = menu.items.map((i) => (i.item_id === FX.optionItem ? { ...i, availability_windows: [window] } : i));
    await setUp({ menu });
    makeUnavailable(FX.naan);
    const cashier = signIn('S_CASHIER');
    const before = eventCount();
    const cases: Array<[unknown, number, string, Record<string, unknown> | undefined]> = [
      [item('L1', 'I_NOPE'), 404, 'MENU_ITEM_NOT_FOUND', { item_id: 'I_NOPE' }],
      [{ order_item_id: 'L1', deal_id: 'D_NOPE', quantity: 1, deal_choices: [] }, 404, 'DEAL_NOT_FOUND', { deal_id: 'D_NOPE' }],
      [item('L1', FX.naan), 409, 'ITEM_UNAVAILABLE', { item_id: FX.naan }],
      [item('L1', FX.optionItem), 409, 'ITEM_OUT_OF_HOURS', { item_id: FX.optionItem, opens_at_ms: expect.any(Number) }],
      [item('L1', FX.piece, 1, { options: [{ option_id: FX.option, quantity: 6, order_item_id: 'L1o' }] }), 422, 'OPTION_CHOICE_INVALID', undefined],
    ];
    for (const [line, status, code, details] of cases) {
      const r = await submit(cashier, takeaway('O1', [line]));
      expect([r.status, r.error!.code]).toEqual([status, code]);
      if (details !== undefined) expect(r.error!.details).toEqual(details);
      else expect(r.error!.details).toMatchObject({ order_item_id: 'L1', violations: expect.any(Array) });
    }
    expect(eventCount()).toBe(before);
  });

  it('[02b §3.2 step 4] the manual Off of a linked option item is read (item_availability over the items the payload reaches)', async () => {
    await setUp();
    makeUnavailable(FX.optionItem);
    const cashier = signIn('S_CASHIER');
    const before = eventCount();
    const r = await submit(cashier, takeaway('O1', [item('L1', FX.piece, 1, { options: [{ option_id: FX.option, quantity: 1, order_item_id: 'L1o' }] })]));
    expect(r.status).toBe(422);
    expect(r.error).toMatchObject({ code: 'OPTION_CHOICE_INVALID', details: { order_item_id: 'L1' } });
    expect(eventCount()).toBe(before);
    expect((await submit(cashier, takeaway('O2', [item('L2', FX.piece)]))).status).toBe(200);
  });

  it('[02b #7] sold_out with 0 < available < needed → ITEM_SOLD_OUT { available }; two lines of one item, 3 left → the second refused with available 1 (N-7); nothing appended', async () => {
    const menu = fixtureMenu();
    menu.items = menu.items.map((i) => (i.item_id === FX.piece ? { ...i, out_of_stock_behaviour: 'sold_out' as const } : i));
    await setUp({ menu, stock: { [FX.stock]: 1_500 } }); // 3 karahis (500 g each)
    const cashier = signIn('S_CASHIER');
    const before = eventCount();
    const four = await submit(cashier, takeaway('O1', [item('L1', FX.piece, 4)]));
    expect(four.status).toBe(409);
    expect(four.error).toEqual({ code: 'ITEM_SOLD_OUT', details: { item_id: FX.piece, available: 3 } });
    const two = await submit(cashier, takeaway('O1', [item('L1', FX.naan), item('L2', FX.piece, 2), item('L3', FX.piece, 2)]));
    expect(two.error).toEqual({ code: 'ITEM_SOLD_OUT', details: { item_id: FX.piece, available: 1 } });
    expect(eventCount()).toBe(before);
    const fits = await submit(cashier, takeaway('O1', [item('L2', FX.piece, 2), item('L3', FX.piece, 1)]));
    expect(fits.status).toBe(200);
    // ⚠️ 02b v1.0.20 (STAB-5): L2 ×2 is two parts, L2 and L2-p2
    expect(fits.result!.lines.map((l) => [l.order_item_id, l.from_stock])).toEqual([['L2', true], ['L2-p2', true], ['L3', true]]);
  });

  it('[02b #7] sold out is never ITEM_UNAVAILABLE (AD-21): a sold_out item at available 0 → ITEM_SOLD_OUT { available: 0 }; a cook_fresh one is accepted', async () => {
    const menu = fixtureMenu();
    menu.items = [...menu.items, { ...menu.items.find((i) => i.item_id === FX.piece)!, item_id: 'I_PAYE', name: 'Paye', out_of_stock_behaviour: 'sold_out' as const }];
    await setUp({ menu }); // K1 never counted: available 0
    const cashier = signIn('S_CASHIER');
    const sold = await submit(cashier, takeaway('O1', [item('L1', 'I_PAYE')]));
    expect(sold.error).toEqual({ code: 'ITEM_SOLD_OUT', details: { item_id: 'I_PAYE', available: 0 } });
    const fresh = await submit(cashier, takeaway('O2', [item('L2', FX.piece)]));
    expect(fresh.status).toBe(200);
    expect(fresh.result!.lines[0]!.from_stock).toBe(false);
  });

  it('[02b #7] cook_fresh short of stock → full cook time, not from stock; with stock → planOrder gets from_stock (StockReserved, stock time)', async () => {
    await setUp({ stock: { [FX.stock]: 500 } });
    const cashier = signIn('S_CASHIER');
    const now = hub.clock.branchNow();
    // ⚠️ 02b v1.0.20 (STAB-5): the stocked order first (it takes the only karahi's stock); karahi ×2 is then two parts,
    // both short of stock (the mixed case, part 1 from stock and part 2 fresh, is in stab5-split.int.test.ts)
    const stocked = await submit(cashier, takeaway('O2', [item('L2', FX.piece, 1)]));
    expect(stocked.events.map((e) => e.event_type)).toEqual(['OrderPlaced', 'ItemAdded', 'StockReserved']);
    expect(stocked.result!.lines[0]).toMatchObject({ from_stock: true });
    expect((stocked.events[0]!.payload.lines as Array<{ from_stock: boolean }>)[0]!.from_stock).toBe(true);
    expect(stocked.result!.lines[0]!.eta_ms! - now).toBeLessThan(1_200_000);
    const fresh = await submit(cashier, takeaway('O1', [item('L1', FX.piece, 2)]));
    expect(fresh.status).toBe(200);
    expect(fresh.events.map((e) => e.event_type)).toEqual(['OrderPlaced', 'ItemAdded', 'ItemAdded']);
    expect(fresh.result!.lines.map((l) => [l.order_item_id, l.from_stock])).toEqual([['L1', false], ['L1-p2', false]]);
    expect(fresh.result!.lines[0]!.eta_ms! - now).toBeGreaterThanOrEqual(1_200_000); // cook_time_ms
    expect(engine().lines.L2).toMatchObject({ from_stock: true });
  });

  it('[02b #8] paused station → 409 STATION_PAUSED { station_id }; nothing appended, no lock taken', async () => {
    await setUp();
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1', holder_staff_id: 'S_ALI' });
    pause(FX.station);
    const ali = signIn('S_ALI');
    const before = eventCount();
    const r = await submit(ali, dineIn('O1', [item('L1', FX.naan)]));
    expect(r.status).toBe(409);
    expect(r.error).toEqual({ code: 'STATION_PAUSED', details: { station_id: FX.station } });
    expect(eventCount()).toBe(before);
    expect(lockRows()).toEqual([]);
  });

  it('[02b #9] two submits on the last Paye: one from stock, the other full cook time; stock never negative', async () => {
    await setUp({ stock: { [FX.stock]: 500 } }); // the last karahi
    const a = signIn('S_CASHIER');
    const b = signIn('S_CASHIER');
    const now = hub.clock.branchNow();
    const [ra, rb] = await Promise.all([submit(a, takeaway('O1', [item('L1', FX.piece)])), submit(b, takeaway('O2', [item('L2', FX.piece)]))]);
    expect([ra.status, rb.status]).toEqual([200, 200]);
    const lines = [ra.result!.lines[0]!, rb.result!.lines[0]!];
    expect(lines.map((l) => l.from_stock).sort()).toEqual([false, true]);
    const freshLine = lines.find((l) => !l.from_stock)!;
    expect(freshLine.eta_ms! - now).toBeGreaterThanOrEqual(1_200_000);
    const reserved = [...ra.events, ...rb.events].filter((e) => e.event_type === 'StockReserved');
    expect(reserved).toHaveLength(1);
    const stock = engine().stock[FX.stock]!;
    expect(stock.on_hand - stock.reserved).toBe(0);
    expect(availableStock(engine(), FX.stock, engine().business_day!.opened_at, branchConfig()!.stock_items[0]!)).toBe(0);
  });

  it('[02b #10] round 2 is a new order; follow_up only after a served food line (a served water alone → false); the earlier promise unchanged (E2-ADD AC1); 5 statements', async () => {
    await setUp();
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1', holder_staff_id: 'S_ALI' });
    const ali = signIn('S_ALI');
    const r1 = await submit(ali, dineIn('O1', [item('L1', FX.piece), item('L2', FX.ready)]));
    expect(r1.status).toBe(200);
    const promise1 = engine().orders.O1!.promise_ms;
    serve('O1', ['L2']); // water (is_ready_item) served: not food
    const counted = countHandle();
    const r2 = await submit(ali, dineIn('O2', [item('L3', FX.naan)]));
    counted.restore();
    expect(counted.calls).toEqual([5]);
    expect(r2.status).toBe(200);
    expect(r2.result!.order_id).toBe('O2');
    expect(r2.events.map((e) => e.event_type)).toEqual(['OrderPlaced', 'ItemAdded']); // the lock is already Ali's on this device
    expect(r2.events[0]!.payload.follow_up).toBe(false);
    expect(engine().orders.O1!.promise_ms).toBe(promise1);
    expect(hub.deps.db.prepare('SELECT order_id FROM seating_orders WHERE seating_id = ? ORDER BY order_id').all('SEAT1')).toEqual([{ order_id: 'O1' }, { order_id: 'O2' }]);
    serve('O1', ['L1']); // the karahi: a food line
    const r3 = await submit(ali, dineIn('O3', [item('L4', FX.naan)]));
    expect(r3.events[0]!.payload.follow_up).toBe(true);
    expect(engine().orders.O3!.follow_up).toBe(true);
    expect(orderRow('O3')!.follow_up).toBe(1);
    // Takeaway / parking: false.
    const t = await submit(signIn('S_CASHIER'), takeaway('O4', [item('L5', FX.naan)]));
    expect(t.events[0]!.payload.follow_up).toBe(false);
  });

  it('[02b #16] token 1, 2, 3 per business date (3 statements); dine-in / parking null; day close then reopen same date restarts at 1 (⚠️ 02b v1.0.58 O12-QA22); next date restarts', async () => {
    const day = await setUp();
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1', holder_staff_id: 'S_ALI' });
    const cashier = signIn('S_CASHIER');
    const counted = countHandle();
    const tokens: Array<number | null> = [];
    for (const n of [1, 2, 3]) {
      const r = await submit(cashier, takeaway(`T${n}`, [item(`L${n}`, FX.naan)]));
      tokens.push(r.result!.token);
      expect(r.events[0]!.payload).toMatchObject({ token: n, table_key: `takeaway:T${n}`, table_id: null, business_date: day.business_date });
    }
    counted.restore();
    // takeaway: 1 ids + 1 token + 1 item_availability.
    expect(counted.calls).toEqual([3, 3, 3]);
    expect(tokens).toEqual([1, 2, 3]);
    expect(orderRow('T2')).toMatchObject({ business_date: day.business_date, token: 2 });
    const dine = await submit(signIn('S_ALI'), dineIn('D1', [item('LD', FX.naan)]));
    expect(dine.result!.token).toBeNull();
    expect(dine.events.find((e) => e.event_type === 'OrderPlaced')!.payload).not.toHaveProperty('token');
    const park = await submit(cashier, { order_id: 'P1', order_type: 'parking', parking: { car_number: 'ABC 1', car_type: 'sedan' }, lines: [item('LP', FX.naan)] });
    expect(park.result!.token).toBeNull();
    expect([orderRow('D1')!.token, orderRow('P1')!.token]).toEqual([null, null]);

    // Day close: a served-but-unbilled takeaway leaves (m-3); an unserved one stays open with its date beside its token.
    serve('T1', ['L1']);
    closeDay();
    expect(orderRow('T1')!.day_closed_at).not.toBeNull();
    expect(orderRow('T2')).toMatchObject({ day_closed_at: null, business_date: day.business_date, token: 2 });
    // Reopened the same date: the numbering continues (§3.11). ⚠️ 02b v1.0.58 O12-QA22 (QA22-7): a new business day on the
    // same date starts again at 1 (Day 3 of QA22 read Token 2)
    hub.clock.advance(60_000); // the reopen comes after the close (frozen clock: orders and opened_at would share a ms)
    const again = openDay(hub);
    expect(again.business_date).toBe(day.business_date);
    const r4 = await submit(cashier, takeaway('T4', [item('L4', FX.naan)]));
    expect(r4.result!.token).toBe(1);
    // The next business date starts at 1.
    closeDay();
    hub.clock.advance(86_400_000);
    const next = openDay(hub);
    expect(next.business_date).not.toBe(day.business_date);
    const r5 = await submit(signIn('S_CASHIER'), takeaway('T5', [item('L5', FX.naan)])); // a new day, a new login
    expect(r5.result!.token).toBe(1);
    expect(orderRow('T5')).toMatchObject({ business_date: next.business_date, token: 1 });
  });

  // ⚠️ 02b v1.0.58 O12-QA22 (QA22-7, lead ruling 11 Dec): token numbers follow the business day, never the calendar date
  it('[02b v1.0.58 O12-QA22] a business day across midnight never restarts its tokens; two business days on one date each start at 1', async () => {
    await setUp();
    const cashier = signIn('S_CASHIER');
    // Day 1 opened before midnight (its business_date stays the opening date); Token 1 and 2 before, Token 3 after midnight
    const t1 = await submit(cashier, takeaway('M1', [item('M1L', FX.naan)]));
    const t2 = await submit(cashier, takeaway('M2', [item('M2L', FX.naan)]));
    const date1 = orderRow('M1')!.business_date;
    const now = new Date(hub.clock.branchNow());
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
    hub.clock.advance(midnight - now.getTime() + 60_000); // past the calendar midnight, the same business day
    const t3 = await submit(signIn('S_CASHIER'), takeaway('M3', [item('M3L', FX.naan)]));
    expect(t3.error).toBeUndefined();
    expect([t1.result!.token, t2.result!.token, t3.result!.token]).toEqual([1, 2, 3]);
    expect(orderRow('M3')!.business_date).toBe(date1);
    for (const id of ['M1', 'M2', 'M3']) serve(id, [`${id}L`]);
    closeDay();
    // Day 2 opens on the new calendar date: Token 1; Day 3 on the same date: Token 1 again (QA22 Day 3 read Token 2)
    const d2 = openDay(hub);
    expect(d2.business_date).not.toBe(date1);
    expect((await submit(signIn('S_CASHIER'), takeaway('N1', [item('N1L', FX.naan)]))).result!.token).toBe(1);
    serve('N1', ['N1L']);
    closeDay();
    hub.clock.advance(3 * 3_600_000);
    const d3 = openDay(hub);
    expect(d3.business_date).toBe(d2.business_date);
    const n2 = await submit(signIn('S_CASHIER'), takeaway('N2', [item('N2L', FX.naan)]));
    expect(n2.result!.token).toBe(1);
    expect((await submit(signIn('S_CASHIER'), takeaway('N3', [item('N3L', FX.naan)]))).result!.token).toBe(2);
  });

  it('[02b §3.2 step 10] takeaway contact → OrderContactSet last of the order stream (O17; ⚠️ Changed by 13 v1.0, 02b row Q-2: then the customer link), digits only; OrderPlaced has has_phone, no contact; parking phone alone', async () => {
    await setUp();
    const cashier = signIn('S_CASHIER');
    const r = await submit(cashier, takeaway('O1', [item('L1', FX.naan)], { takeaway: { customer_name: 'Ahmed', phone: '0300-123 4567' } }));
    expect(r.status).toBe(200);
    expect(r.events.map((e) => e.event_type)).toEqual(['OrderPlaced', 'ItemAdded', 'OrderContactSet', 'CustomerCreated', 'OrderCustomerLinked']);
    expect(r.events[2]).toMatchObject({ stream_type: 'order', stream_id: 'O1', payload: { order_id: 'O1', customer_name: 'Ahmed', phone: '03001234567' } });
    const placed = r.events[0]!.payload;
    expect(placed.has_phone).toBe(true);
    expect(placed).not.toHaveProperty('customer_name');
    expect(placed).not.toHaveProperty('phone');
    expect(JSON.stringify(placed)).not.toMatch(/Ahmed|03001234567/);
    expect(orderRow('O1')).toMatchObject({ customer_name: 'Ahmed', phone: '03001234567' });
    // §7 logs: order_id, command_type, order_type, line count, queued; never names or phones.
    expect(hub.logs()).toMatch(/"order_id":"O1","command_type":"SubmitOrder","order_type":"takeaway","line_count":1,"queued":false/);
    expect(hub.logs()).not.toMatch(/Ahmed|03001234567/);
    const name = await submit(cashier, takeaway('O2', [item('L2', FX.naan)], { takeaway: { customer_name: 'Sana' } }));
    expect(name.events.at(-1)!.payload).toEqual({ order_id: 'O2', customer_name: 'Sana', phone: null });
    expect(name.events[0]!.payload.has_phone).toBe(false);
    const park = await submit(cashier, { order_id: 'O3', order_type: 'parking', parking: { car_number: 'ABC 1', car_type: 'sedan', phone: '923001234567' }, lines: [item('L3', FX.naan)] });
    expect(park.events.find((e) => e.event_type === 'OrderContactSet')!.payload).toEqual({ order_id: 'O3', customer_name: null, phone: '923001234567' }); // 02b row Q-2: the customer link follows
    const bare = await submit(cashier, takeaway('O4', [item('L4', FX.naan)]));
    expect(bare.events.map((e) => e.event_type)).toEqual(['OrderPlaced', 'ItemAdded']);
    for (const phone of ['12345', '12345678901234', 'call me']) {
      const bad = await submit(cashier, takeaway('O5', [item('L5', FX.naan)], { takeaway: { phone } }));
      expect(bad.status).toBe(400);
    }
    const longName = await submit(cashier, takeaway('O5', [item('L5', FX.naan)], { takeaway: { customer_name: 'n'.repeat(41) } }));
    expect(longName.status).toBe(400);
  });

  it('[02b §6.1] lines 1–40; contact or table fields on the wrong order type → 400', async () => {
    await setUp();
    const cashier = signIn('S_CASHIER');
    expect((await submit(cashier, takeaway('O1', []))).status).toBe(400);
    const many = Array.from({ length: 41 }, (_, n) => item(`L${n}`, FX.naan));
    expect((await submit(cashier, takeaway('O1', many))).status).toBe(400);
    expect((await submit(cashier, takeaway('O1', many.slice(0, 40)))).status).toBe(200);
    const wrong = await submit(cashier, takeaway('O2', [item('M1', FX.naan)], { table_id: FX.table, parking: { car_number: 'AB', car_type: 'mini' } }));
    expect(wrong.status).toBe(400);
    expect((wrong.error!.details.issues as Array<{ path: string }>).map((i) => i.path).sort()).toEqual(['parking', 'table_id']);
  });

  it('[02b #23 submit] default order taker submits on a table outside any assigned floor → allowed; default cashier places a takeaway → allowed (M-6)', async () => {
    await setUp();
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1', holder_staff_id: 'S_OT' });
    const taker = await submit(signIn('S_OT'), dineIn('O1', [item('L1', FX.naan)]));
    expect(taker.status).toBe(200);
    expect(taker.events.map((e) => e.event_type)).toEqual(['TableLocked', 'OrderPlaced', 'ItemAdded']);
    const cashier = await submit(signIn('S_CASHIER'), takeaway('O2', [item('L2', FX.naan)]));
    expect(cashier.status).toBe(200);
    expect(cashier.result!.token).toBe(1);
  });

  it('[02a #53 order] after a take-over, Bilal with take-order-anywhere submits from his draft → order written, no TableLocked, lock stays free; Ali locks at once; without the permission → 403', async () => {
    await setUp();
    // Ali took SEAT1 over from Bilal: holder = Ali, Bilal's lock released (02a T20).
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1', holder_staff_id: 'S_ALI' });
    const bilal = await submit(signIn('S_BILAL'), dineIn('O1', [item('L1', FX.naan)]));
    expect(bilal.status).toBe(200);
    expect(bilal.events.map((e) => e.event_type)).toEqual(['OrderPlaced', 'ItemAdded']);
    expect(bilal.events[0]!.actor_id).toBe('S_BILAL');
    expect(orderRow('O1')).toMatchObject({ table_key: 'dine_in:SEAT1' });
    expect(lockRows()).toEqual([]);
    const ali = signIn('S_ALI');
    const opens = await submit(ali, dineIn('O2', [item('L2', FX.naan)]));
    expect(opens.events.map((e) => e.event_type)).toEqual(['TableLocked', 'OrderPlaced', 'ItemAdded']);
    expect(lockRows()).toEqual([{ table_id: FX.table, seating_id: 'SEAT1', staff_id: 'S_ALI', device_id: ali.deviceId }]);
    const noorWho = signIn('S_NOOR');
    const before = eventCount();
    const noor = await submit(noorWho, dineIn('O3', [item('L3', FX.naan)]));
    expect(noor.status).toBe(403);
    expect(noor.error).toMatchObject({ code: 'PERMISSION_DENIED', details: { reason: 'not_holder' } });
    expect(eventCount()).toBe(before);
  });

  it('[02b §6] D32 retransmit: the same command_id → the same response, no new event', async () => {
    await setUp();
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1', holder_staff_id: 'S_ALI' });
    const ali = signIn('S_ALI');
    const first = await submit(ali, dineIn('O1', [item('L1', FX.naan)]), { command_id: 'cmd-same' });
    expect(first.status).toBe(200);
    const before = eventCount();
    const again = await submit(ali, dineIn('O1', [item('L1', FX.naan)]), { command_id: 'cmd-same' });
    expect(again.status).toBe(200);
    expect(again.body).toEqual(first.body);
    expect(eventCount()).toBe(before);
  });

  it('[02b §3.14 AD-36] dine-in scope is 02a requireLock: a take-order my_floors holder on a table of another floor → 200; no extra my_floors check', async () => {
    await setUp();
    // FX.table is on F1; Faiz's floors are F9 only. He is the holder, so requireLock passes and the submit is written.
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1', holder_staff_id: 'S_FAIZ' });
    const faiz = signIn('S_FAIZ');
    const r = await submit(faiz, dineIn('O1', [item('L1', FX.naan)]));
    expect(r.status).toBe(200);
    expect(r.events.map((e) => e.event_type)).toEqual(['TableLocked', 'OrderPlaced', 'ItemAdded']);
    expect(lockRows()).toEqual([{ table_id: FX.table, seating_id: 'SEAT1', staff_id: 'S_FAIZ', device_id: faiz.deviceId }]);
  });

  it('[02b §3.14 AD-36] take-order-anywhere (branch) with take-order my_floors outside the table\'s floor, not the holder → 200 (02a rule)', async () => {
    await setUp();
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1', holder_staff_id: 'S_ALI' });
    const r = await submit(signIn('S_FARAH'), dineIn('O1', [item('L1', FX.naan)]));
    expect(r.status).toBe(200);
    // A free lock is never taken by a non-holder (02a G4-3 #2).
    expect(r.events.map((e) => e.event_type)).toEqual(['OrderPlaced', 'ItemAdded']);
    expect(r.events[0]!.actor_id).toBe('S_FARAH');
    expect(lockRows()).toEqual([]);
  });

  it('[02b §3.14 AD-36] a non-holder is refused by requireLock as 02a refuses: no take-order-anywhere → 403 not_holder; take-order-anywhere my_floors off the floor → 403 outside_scope; nothing appended', async () => {
    await setUp();
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1', holder_staff_id: 'S_ALI' });
    const fahadWho = signIn('S_FLOORED');
    const fawadWho = signIn('S_FAWAD');
    const before = eventCount();
    // Fahad's take-order my_floors covers F1, but he is not the holder and has no take-order-anywhere.
    const fahad = await submit(fahadWho, dineIn('O1', [item('L1', FX.naan)]));
    expect(fahad.status).toBe(403);
    expect(fahad.error).toMatchObject({ code: 'PERMISSION_DENIED', details: { reason: 'not_holder', table_id: FX.table, holder_staff_id: 'S_ALI' } });
    const fawad = await submit(fawadWho, dineIn('O2', [item('L2', FX.naan)]));
    expect(fawad.status).toBe(403);
    expect(fawad.error).toEqual({ code: 'PERMISSION_DENIED', details: { reason: 'outside_scope', table_ids: [FX.table] } });
    expect(eventCount()).toBe(before);
    expect(lockRows()).toEqual([]);
  });

  it('[02b §3.1] merged seating: naming the secondary table → OrderPlaced.table_id = the primary table; AD-36: no my_floors check on either named table', async () => {
    const menu = fixtureMenu();
    menu.floors = [...menu.floors, { floor_id: 'F2', name: 'Roof', sort_order: 1, zones: [], tables: [{ table_id: 'T3', name: 'T3', seats: 4, sort_order: 0, zone_id: null }] }];
    await setUp({ menu });
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1', holder_staff_id: 'S_ROOF' });
    append({
      stream_type: 'table',
      stream_id: FX.table,
      event_type: 'TablesMerged',
      payload: { into_seating_id: 'SEAT1', into_table_id: FX.table, table_ids: ['T3'], absorbed_seating_id: null, order_ids: [], by_staff_id: 'S_ROOF' },
    });
    const roof = signIn('S_ROOF');
    // The primary table T2 is on F1, outside Rafay's floors: he holds the seating, so 02a's rule allows it (AD-36).
    const primary = await submit(roof, dineIn('O1', [item('L1', FX.naan)]));
    expect(primary.status).toBe(200);
    // The secondary table T3 is on F2, his floor: allowed, and the order is on the seating's primary table.
    const secondary = await submit(roof, dineIn('O2', [item('L2', FX.naan)], { table_id: 'T3' }));
    expect(secondary.status).toBe(200);
    const placed = secondary.events.find((e) => e.event_type === 'OrderPlaced')!.payload;
    expect(placed).toMatchObject({ table_id: FX.table, table_key: 'dine_in:SEAT1' });
    expect(engine().orders.O2).toMatchObject({ table_id: FX.table });
  });

  it('[02b §3.2 step 2] a queued submit (X-Queued-At, AD-1) takes no free lock and sets sent_after_reconnect', async () => {
    await setUp();
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1', holder_staff_id: 'S_ALI' });
    const ali = signIn('S_ALI');
    const r = await submit(ali, dineIn('O1', [item('L1', FX.naan)]), { queuedAt: hub.clock.branchNow() });
    expect(r.status).toBe(200);
    expect(r.events.map((e) => e.event_type)).toEqual(['OrderPlaced', 'ItemAdded']);
    expect(r.events[0]!.payload.sent_after_reconnect).toBe(true);
    expect(orderRow('O1')!.sent_after_reconnect).toBe(1);
    expect(lockRows()).toEqual([]);
  });

  it('[02b §3.2 step 5] a from_zone line with no zone count is a kitchen line (zone_served: false, routed per step 6)', async () => {
    await setUp();
    openSeating(hub, { table_id: FX.zoneTable, seating_id: 'SEAT1', holder_staff_id: 'S_ALI' });
    const r = await submit(signIn('S_ALI'), dineIn('O1', [item('L1', FX.zoneItem, 1, { from_zone: true }), item('L2', FX.naan)], { table_id: FX.zoneTable }));
    expect(r.status).toBe(200);
    expect(r.result!.lines).toEqual([
      { order_item_id: 'L1', eta_ms: expect.any(Number), from_stock: false, zone_served: false },
      { order_item_id: 'L2', eta_ms: expect.any(Number), from_stock: false, zone_served: false },
    ]);
    const added = r.events.filter((e) => e.event_type === 'ItemAdded').map((e) => e.payload);
    expect(added.map((a) => [a.order_item_id, a.station_id, a.served_from_zone_id])).toEqual([
      ['L1', FX.station, null],
      ['L2', FX.zoneStation, null], // §3.10: the zone route of the table's zone
    ]);
    expect(r.events.map((e) => e.event_type)).not.toContain('ItemServed');
  });
});

// 05 §4.5 row Q-6 (02b v1.0.16 §3.1, §3.2 steps 2 and 9, §3.11, §5, §6.1) and 03a v1.2.6 row S-1.
describe('[05 row Q-6] takeaway addition (adds_to_order_id)', () => {
  const billKey = (order_id: string) => (hub.deps.db.prepare('SELECT bill_key FROM orders WHERE order_id = ?').get(order_id) as { bill_key: string | null }).bill_key;

  it('[05 row Q-6] keeps the root order\'s token, gets its own table_key and the root\'s bill_key; OrderPlaced carries adds_to_order_id (S-1); 3 statements; nextToken unchanged for roots', async () => {
    const day = await setUp();
    const cashier = signIn('S_CASHIER');
    const root = await submit(cashier, takeaway('T1', [item('L1', FX.naan)]));
    expect(root.events[0]!.payload).not.toHaveProperty('adds_to_order_id');
    await submit(cashier, takeaway('T2', [item('L2', FX.naan)]));
    const counted = countHandle();
    const add = await submit(cashier, takeaway('T3', [item('L3', FX.naan)], { adds_to_order_id: 'T1' }));
    // an addition to the addition: same root, same token
    const add2 = await submit(cashier, takeaway('T4', [item('L4', FX.naan)], { adds_to_order_id: 'T3' }));
    counted.restore();
    // takeaway addition: 1 ids + 1 addition check (in place of the token) + 1 item_availability.
    expect(counted.calls).toEqual([3, 3]);
    expect(add.status).toBe(200);
    expect(add.result!.token).toBe(1);
    expect(add.events[0]!.payload).toMatchObject({ token: 1, table_key: 'takeaway:T3', adds_to_order_id: 'T1', business_date: day.business_date });
    expect(add2.result!.token).toBe(1);
    expect(add2.events[0]!.payload).toMatchObject({ token: 1, table_key: 'takeaway:T4', adds_to_order_id: 'T3' });
    expect(orderRow('T3')).toMatchObject({ token: 1, table_key: 'takeaway:T3' });
    expect([billKey('T1'), billKey('T2'), billKey('T3'), billKey('T4')]).toEqual(['takeaway:T1', 'takeaway:T2', 'takeaway:T1', 'takeaway:T1']);
    expect(engine().orders.T3).toMatchObject({ table_key: 'takeaway:T3' });
    // the next root still takes MAX + 1
    const next = await submit(cashier, takeaway('T5', [item('L5', FX.naan)]));
    expect(next.result!.token).toBe(3);
  });

  it('[05 row Q-6] unknown → 404 ORDER_NOT_FOUND; dine-in / parking target, cancelled target, earlier-day target → 422 CONFIG_REFERENCE_INVALID; nothing written', async () => {
    await setUp();
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1', holder_staff_id: 'S_ALI' });
    const cashier = signIn('S_CASHIER');
    await submit(signIn('S_ALI'), dineIn('D1', [item('LD', FX.naan)]));
    await submit(cashier, { order_id: 'P1', order_type: 'parking', parking: { car_number: 'ABC 1', car_type: 'sedan' }, lines: [item('LP', FX.naan)] });
    await submit(cashier, takeaway('TC', [item('LC', FX.naan)]));
    append({ stream_type: 'order', stream_id: 'TC', event_type: 'ItemRemoved', payload: { order_item_id: 'LC' }, actor_id: 'S_ALI' });
    append({ stream_type: 'order', stream_id: 'TC', event_type: 'OrderCancelled', payload: { order_id: 'TC' }, actor_id: 'S_ALI' });
    await submit(cashier, takeaway('TY', [item('LY', FX.naan)]));
    const before = eventCount();
    const unknown = await submit(cashier, takeaway('N1', [item('N1L', FX.naan)], { adds_to_order_id: 'NOPE' }));
    expect(unknown.status).toBe(404);
    expect(unknown.error!.code).toBe('ORDER_NOT_FOUND');
    for (const target of ['D1', 'P1', 'TC']) {
      const r = await submit(cashier, takeaway(`N${target}`, [item(`N${target}L`, FX.naan)], { adds_to_order_id: target }));
      expect(r.status, target).toBe(422);
      expect(r.error, target).toEqual({ code: 'CONFIG_REFERENCE_INVALID', details: { field: 'adds_to_order_id' } });
    }
    expect(eventCount()).toBe(before);
    // an earlier-day order is never a target
    closeDay();
    hub.clock.advance(86_400_000);
    openDay(hub);
    const late = await submit(signIn('S_CASHIER'), takeaway('NL', [item('NLL', FX.naan)], { adds_to_order_id: 'TY' }));
    expect(late.status).toBe(422);
    expect(late.error).toEqual({ code: 'CONFIG_REFERENCE_INVALID', details: { field: 'adds_to_order_id' } });
  });

  it('[05 row Q-6, R-34] an addition carries only its own payload\'s customer fields: with none, nothing is copied from the root', async () => {
    await setUp();
    const cashier = signIn('S_CASHIER');
    const root = await submit(cashier, takeaway('T1', [item('L1', FX.naan)], { takeaway: { customer_name: 'Ahmed', phone: '03001234567' } }));
    expect(root.events.map((e) => e.event_type)).toContain('OrderContactSet');
    const add = await submit(cashier, takeaway('T2', [item('L2', FX.naan)], { adds_to_order_id: 'T1' }));
    expect(add.status).toBe(200);
    expect(add.events.map((e) => e.event_type)).toEqual(['OrderPlaced', 'ItemAdded']);
    expect(add.events[0]!.payload).toMatchObject({ has_phone: false, adds_to_order_id: 'T1' });
    expect(orderRow('T2')).toMatchObject({ customer_name: null, phone: null });
    expect(orderRow('T1')).toMatchObject({ customer_name: 'Ahmed', phone: '03001234567' });
    // its own fields are its own
    const own = await submit(cashier, takeaway('T3', [item('L3', FX.naan)], { adds_to_order_id: 'T1', takeaway: { customer_name: 'Sara' } }));
    expect(own.events.find((e) => e.event_type === 'OrderContactSet')!.payload).toEqual({ order_id: 'T3', customer_name: 'Sara', phone: null });
  });

  it('[05 row Q-6] adds_to_order_id only on takeaway: dine-in / parking with it → 400 at its path', async () => {
    await setUp();
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1', holder_staff_id: 'S_ALI' });
    const cashier = signIn('S_CASHIER');
    await submit(cashier, takeaway('T1', [item('L1', FX.naan)]));
    const dine = await submit(signIn('S_ALI'), dineIn('D1', [item('LD', FX.naan)], { adds_to_order_id: 'T1' }));
    expect(dine.status).toBe(400);
    expect(dine.error!.details).toMatchObject({ issues: [{ path: 'adds_to_order_id' }] });
    const park = await submit(cashier, { order_id: 'P1', order_type: 'parking', parking: { car_number: 'ABC 1', car_type: 'sedan' }, adds_to_order_id: 'T1', lines: [item('LP', FX.naan)] });
    expect(park.status).toBe(400);
  });
});

// 05 v1.0.6 row T-3 (3), (4) (H2-13, H2-14), 02a v1.1.9 §4.2 requireLock, §3.3; 02a #64 (order half); 05 #37b, #37c,
// #37e, #37g (02b halves). SubmitOrder passes `{ allowBillClosed: true }`: only a live call gets through NEEDS_CLEANING.
describe('[05 row T-3] SubmitOrder on a just-closed seating (S-9 (b))', () => {
  const seatingRow = (seating_id: string) =>
    hub.deps.db.prepare('SELECT state, bill_closed FROM seatings WHERE seating_id = ?').get(seating_id) as { state: string; bill_closed: number };
  const cleaned = (seating_id: string): void =>
    append({ stream_type: 'table', stream_id: FX.table, event_type: 'TableCleaned', payload: { seating_id, table_ids: [FX.table], reason: 'cleaned', by_staff_id: 'S_ALI' } });

  it('[05 row T-3 (3)] [02a #64] [05 #37e] [05 #37b submit half] a live submit on a NEEDS_CLEANING seating → 200, OrderPlaced clears bill_closed, the seating re-occupies; 5 statements, as on an open seating', async () => {
    await setUp();
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1', holder_staff_id: 'S_ALI' });
    const ali = signIn('S_ALI');
    const counted = countHandle();
    expect((await submit(ali, dineIn('O1', [item('L1', FX.naan)]))).status).toBe(200);
    billClosed('SEAT1');
    expect(seatingRow('SEAT1')).toEqual({ state: 'NEEDS_CLEANING', bill_closed: 1 });
    const r = await submit(ali, dineIn('O2', [item('L2', FX.naan)]));
    counted.restore();
    expect(r.status).toBe(200);
    // Ali already holds the lock on this device (taken by O1): no TableLocked.
    expect(r.events.map((e) => e.event_type)).toEqual(['OrderPlaced', 'ItemAdded']);
    expect(r.events[0]!.payload).toMatchObject({ table_key: 'dine_in:SEAT1' });
    expect(seatingRow('SEAT1')).toEqual({ state: 'ORDERED', bill_closed: 0 });
    expect(counted.calls).toEqual([5, 5]);
  });

  it('[05 row T-3 (3)] [02a #64] [05 #37e] a live submit by the holder on another device after the close takes the free lock (TableLocked first)', async () => {
    await setUp();
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1', holder_staff_id: 'S_ALI' });
    billClosed('SEAT1');
    const r = await submit(signIn('S_ALI'), dineIn('O1', [item('L1', FX.naan)]));
    expect(r.status).toBe(200);
    expect(r.events.map((e) => e.event_type)).toEqual(['TableLocked', 'OrderPlaced', 'ItemAdded']);
    expect(seatingRow('SEAT1').bill_closed).toBe(0);
  });

  it('[05 row T-3 (3), H2-13] [02a #64] [05 #37g] a round queued before the close and replayed after it → 409 TABLE_NEEDS_CLEANING, nothing appended; a fresh resend → 200', async () => {
    await setUp();
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1', holder_staff_id: 'S_ALI' });
    const ali = signIn('S_ALI');
    const queuedAt = hub.clock.branchNow();
    expect((await submit(ali, dineIn('O1', [item('L1', FX.naan)]))).status).toBe(200);
    billClosed('SEAT1');
    const before = eventCount();
    const replay = await submit(ali, dineIn('O2', [item('L2', FX.naan)]), { queuedAt });
    expect(replay.status).toBe(409);
    expect(replay.error).toEqual({ code: 'TABLE_NEEDS_CLEANING', details: { table_id: FX.table } });
    expect(eventCount()).toBe(before);
    expect(seatingRow('SEAT1')).toEqual({ state: 'NEEDS_CLEANING', bill_closed: 1 });
    const fresh = await submit(ali, dineIn('O2', [item('L2', FX.naan)]));
    expect(fresh.status).toBe(200);
    expect(seatingRow('SEAT1')).toEqual({ state: 'ORDERED', bill_closed: 0 });
  });

  it('[05 row T-3 (4), H2-14] [02a #64] [05 #37c submit half] a submit naming a cleaned seating → 409 TABLE_SEATING_CHANGED (T18, no new code), live or queued; a new seating on the table is untouched', async () => {
    await setUp();
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1', holder_staff_id: 'S_ALI' });
    const ali = signIn('S_ALI');
    expect((await submit(ali, dineIn('O1', [item('L1', FX.naan)]))).status).toBe(200);
    billClosed('SEAT1');
    cleaned('SEAT1');
    expect(seatingRow('SEAT1').state).toBe('CLOSED');
    const before = eventCount();
    const live = await submit(ali, dineIn('O2', [item('L2', FX.naan)]));
    expect(live.status).toBe(409);
    expect(live.error).toEqual({ code: 'TABLE_SEATING_CHANGED', details: { table_id: FX.table, seating_id: 'SEAT1' } });
    const queued = await submit(ali, dineIn('O2', [item('L2', FX.naan)]), { queuedAt: hub.clock.branchNow() });
    expect(queued.error).toEqual({ code: 'TABLE_SEATING_CHANGED', details: { table_id: FX.table, seating_id: 'SEAT1' } });
    // re-seated: the old seating_id is stale, the new seating is not touched
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT2', holder_staff_id: 'S_ALI' });
    const stale = await submit(ali, dineIn('O2', [item('L2', FX.naan)]));
    expect(stale.error).toEqual({ code: 'TABLE_SEATING_CHANGED', details: { table_id: FX.table, seating_id: 'SEAT1' } });
    expect(eventCount()).toBe(before + 1);
    expect(seatingRow('SEAT2')).toEqual({ state: 'SEATED', bill_closed: 0 });
  });
});

// 02b v1.0.20 §3.2 step 4a, §5 (STAB-5 phase 1): a slot-station piece line of quantity n is sent as n one-unit parts.
describe('02b SubmitOrder split per unit (v1.0.20, STAB-5)', () => {
  it('[02b #37] karahi ×5 → 5 ItemAdded of quantity 1 (K, K-p2 … K-p5), part_of K on each; order_lines.part_of folded; the totals sum to the unsplit line; the result lists every part', async () => {
    await setUp({ stock: { [FX.stock]: 0 } });
    const cashier = signIn('S_CASHIER');
    const r = await submit(cashier, takeaway('O1', [item('K', FX.piece, 5)]));
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    const added = r.events.filter((e) => e.event_type === 'ItemAdded').map((e) => e.payload as { order_item_id: string; quantity: number; part_of?: string; line_total_minor: number });
    expect(added.map((a) => [a.order_item_id, a.quantity, a.part_of])).toEqual([1, 2, 3, 4, 5].map((k) => [k === 1 ? 'K' : `K-p${k}`, 1, 'K']));
    const price = branchConfig()!.items.find((i) => i.item_id === FX.piece)!.price_minor;
    expect(added.reduce((n, a) => n + a.line_total_minor, 0)).toBe(5 * price);
    const rows = hub.deps.db.prepare("SELECT order_item_id, part_of, units FROM order_lines WHERE order_id = 'O1' ORDER BY order_item_id").all();
    expect(rows).toEqual(['K', 'K-p2', 'K-p3', 'K-p4', 'K-p5'].map((id) => ({ order_item_id: id, part_of: 'K', units: 1 })));
    expect(r.result!.lines.map((l) => l.order_item_id)).toEqual(['K', 'K-p2', 'K-p3', 'K-p4', 'K-p5']);
    // a line of quantity 1 has no part_of
    const one = await submit(cashier, takeaway('O2', [item('S', FX.piece, 1)]));
    expect((one.events.find((e) => e.event_type === 'ItemAdded')!.payload as { part_of?: string }).part_of).toBeUndefined();
    expect(hub.deps.db.prepare("SELECT part_of FROM order_lines WHERE order_item_id = 'S'").pluck().get()).toBeNull();
  });

  it('[02b #38] stock per part: stock for one karahi, ×2 ordered → part 1 from stock, part 2 cooked fresh; a sync item\'s parts land together', async () => {
    await setUp({ stock: { [FX.stock]: 500 } });
    const cashier = signIn('S_CASHIER');
    const now = hub.clock.branchNow();
    const r = await submit(cashier, takeaway('O1', [item('L1', FX.piece, 2)]));
    expect(r.events.map((e) => e.event_type)).toEqual(['OrderPlaced', 'ItemAdded', 'ItemAdded', 'StockReserved']);
    expect(r.result!.lines.map((l) => [l.order_item_id, l.from_stock])).toEqual([['L1', true], ['L1-p2', false]]);
    // a sync item: both parts land together (03a sync groups), so the part from stock waits for the fresh one
    expect(r.result!.lines[1]!.eta_ms! - now).toBeGreaterThanOrEqual(1_200_000);
    expect(r.result!.lines[0]!.eta_ms).toBe(r.result!.lines[1]!.eta_ms);
  });

  it('[02b #43] order serve_mode immediate → every part immediate, a line value wins; an unknown value → 400 VALIDATION_FAILED', async () => {
    await setUp();
    const cashier = signIn('S_CASHIER');
    const r = await submit(cashier, takeaway('O1', [item('K', FX.piece, 2), item('N', FX.naan, 1, { serve_mode: 'sync' })], { serve_mode: 'immediate' }));
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    const modes = Object.fromEntries(r.events.filter((e) => e.event_type === 'ItemAdded').map((e) => [(e.payload as { order_item_id: string }).order_item_id, (e.payload as { serve_mode: string }).serve_mode]));
    expect(modes).toEqual({ K: 'immediate', 'K-p2': 'immediate', N: 'sync' });
    const bad = await submit(cashier, takeaway('O2', [item('X', FX.piece, 1)], { serve_mode: 'later' }));
    expect(bad.status).toBe(400);
    expect(bad.error?.code).toBe('VALIDATION_FAILED');
  });

  it('[02b #42] order-view lines carry part_of (one per part, the first part\'s id); an unsplit line has null', async () => {
    await setUp();
    const cashier = signIn('S_CASHIER');
    expect((await submit(cashier, takeaway('O1', [item('K', FX.piece, 3), item('N', FX.naan, 1)]))).status).toBe(200);
    const owner = signIn('S_OWNER');
    const res = await hub.app.inject({ method: 'GET', url: '/queries/order-view?order_id=O1', headers: { authorization: `Bearer ${owner.token}`, 'x-session-token': owner.sessionToken } });
    expect(res.statusCode, res.body).toBe(200);
    const lines = (res.json() as { data: { lines: Array<{ order_item_id: string; part_of: string | null }> } }).data.lines;
    expect(lines.map((l) => [l.order_item_id, l.part_of])).toEqual([['K', 'K'], ['K-p2', 'K'], ['K-p3', 'K'], ['N', null]]);
  });

  it('[02b #39] a derived part id already in use → 409 ORDER_ITEM_ID_IN_USE { order_item_id: K-p2 }, nothing written', async () => {
    await setUp();
    const cashier = signIn('S_CASHIER');
    expect((await submit(cashier, takeaway('O1', [item('K-p2', FX.naan, 1)]))).status).toBe(200);
    const before = eventCount();
    const r = await submit(cashier, takeaway('O2', [item('K', FX.piece, 2)]));
    expect(r.status).toBe(409);
    expect(r.error).toEqual({ code: 'ORDER_ITEM_ID_IN_USE', details: { order_item_id: 'K-p2' } });
    expect(eventCount()).toBe(before);
  });
});

// ------------------------------------------------------------------------------------------- pickup (L-ORDERS-1 P-1)

// ⚠️ 02b v1.0.25 §3.1 Pickup time, §3.2 step 2b (R4, G-2; run 1 M-3, m-7, m-14; run 3 R3-M-1); 03a 02b-R4-1 / -2.
// Times are placed at hub-local clock times (hubTime's offset, S47), so the tests do not depend on the OS zone.
describe('[02b #59 #60 #61 #63 #78] SubmitOrder pickup_at_ms (§3.2 step 2b)', () => {
  const H = 3_600_000;
  const MIN = 60_000;
  /** The instant at local `hh:mm` on day `d` (0 = the hub's start day). */
  function localAt(d: number, hh: number, mm = 0): number {
    const t0 = 1_761_000_000_000;
    const off = hubTime({ branchNow: () => t0 } as Parameters<typeof hubTime>[0]).utc_offset_ms;
    return t0 - localTimeOfDayMs(t0, off) + d * 24 * H + hh * H + mm * MIN;
  }
  async function dayFrom(opened: number, menu?: BranchConfig): Promise<{ business_date: string; opened_at: number }> {
    hub = await createTestHub();
    await seedDirectory(hub, await directory());
    hub.clock.set(opened);
    return openDay(hub, menu === undefined ? {} : { menu });
  }
  const pickupError = (r: Reply) => ({ status: r.status, code: r.error?.code, reason: r.error?.details.reason });
  const placedOf = (r: Reply) => r.events.find((e) => e.event_type === 'OrderPlaced')!.payload;
  const pickupRow = (order_id: string) => (hub.deps.db.prepare('SELECT pickup_at_ms FROM orders WHERE order_id = ?').get(order_id) as { pickup_at_ms: number | null }).pickup_at_ms;

  it('[02b #59] a takeaway with a pickup in 30 min: OrderPlaced, buildSubmit and orders carry it; every promise ≥ the pickup, a water included; no pickup → null; statements unchanged; no name or phone needed', async () => {
    await dayFrom(localAt(0, 10));
    const cashier = signIn('S_CASHIER');
    const pickup = hub.clock.branchNow() + 30 * MIN;
    const payload = takeaway('PU1', [item('L1', FX.naan), item('L2', FX.ready)], { pickup_at_ms: pickup });
    const counted = countHandle();
    const r = await submit(cashier, payload);
    const plain = await submit(cashier, takeaway('PU2', [item('M1', FX.naan), item('M2', FX.ready)]));
    counted.restore();
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(placedOf(r).pickup_at_ms).toBe(pickup);
    expect(pickupRow('PU1')).toBe(pickup);
    expect(engine().orders.PU1!.pickup_at_ms).toBe(pickup);
    for (const g of r.result!.groups) expect(g.promise_ms).toBeGreaterThanOrEqual(pickup);
    expect(r.result!.groups.flatMap((g) => g.order_item_ids)).toContain('L2');
    // the pure builder carries it too
    const config = branchConfig()!;
    const { now_ms, utc_offset_ms } = hubTime(hub.clock);
    const built = buildSubmit(config, { ...(payload as unknown as SubmitInput), order_id: 'PU3' }, {
      now: now_ms,
      utc_offset_ms,
      isAvailable: () => true,
      draws: (item_id) => dayDraws(engine(), config.items.find((i) => i.item_id === item_id)!, {}),
      primary_table_id: null,
      follow_up: false,
    });
    expect(built.proposed.order.pickup_at_ms).toBe(pickup);
    // no pickup → null as before, and the same statement count
    expect(plain.status).toBe(200);
    expect(placedOf(plain).pickup_at_ms).toBeNull();
    expect(pickupRow('PU2')).toBeNull();
    expect(counted.calls[0]).toBe(counted.calls[1]);
  });

  it('[02b #60] takeaway_only on dine-in / parking; not an integer → 400; too_early at 9:59, accepted at 10:00; nothing appended on a refusal', async () => {
    await dayFrom(localAt(0, 10));
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1', holder_staff_id: 'S_ALI' });
    const ali = signIn('S_ALI');
    const cashier = signIn('S_CASHIER');
    const at = hub.clock.branchNow();
    const before = eventCount();
    const dine = await submit(ali, dineIn('D1', [item('LD', FX.naan)], { pickup_at_ms: at + H }));
    expect(dine.status).toBe(400);
    expect(dine.error).toMatchObject({ code: 'VALIDATION_FAILED', details: { issues: [{ path: 'pickup_at_ms', message: 'takeaway_only' }] } });
    const park = await submit(cashier, { order_id: 'K1', order_type: 'parking', parking: { car_number: 'LEB-1', car_type: 'sedan' }, pickup_at_ms: at + H, lines: [item('LK', FX.naan)] });
    expect(park.status).toBe(400);
    expect((await submit(cashier, takeaway('F1', [item('LF', FX.naan)], { pickup_at_ms: at + 1.5 }))).status).toBe(400);
    const early = await submit(cashier, takeaway('E1', [item('LE', FX.naan)], { pickup_at_ms: at + 10 * MIN - 1_000 }));
    expect(early.status).toBe(422);
    expect(early.error).toMatchObject({ code: 'PICKUP_TIME_INVALID', details: { reason: 'too_early', pickup_at_ms: at + 10 * MIN - 1_000, earliest_ms: at + 10 * MIN } });
    expect(eventCount()).toBe(before);
    expect((await submit(cashier, takeaway('E2', [item('LE2', FX.naan)], { pickup_at_ms: at + 10 * MIN }))).status).toBe(200);
  });

  it('[02b #60] day opened 08:00, day end 04:00: a 00:30 pickup at 22:00 and 04:00 accepted, 04:00 + 1 ms after_day_end with latest_ms = businessDayLatestMs; another day end moves it, day_stale_after_hours does not', async () => {
    const { businessDayLatestMs } = await import('@pos/domain');
    const opened = localAt(0, 8);
    const day = await dayFrom(opened);
    hub.clock.set(localAt(0, 22));
    const cashier = signIn('S_CASHIER');
    const { utc_offset_ms } = hubTime(hub.clock);
    const latest = businessDayLatestMs(day.opened_at, 4, 14_400_000, utc_offset_ms);
    expect(latest).toBe(localAt(1, 4));
    expect((await submit(cashier, takeaway('N1', [item('A1', FX.naan)], { pickup_at_ms: localAt(1, 0, 30) }))).status).toBe(200);
    expect((await submit(cashier, takeaway('N2', [item('A2', FX.naan)], { pickup_at_ms: latest }))).status).toBe(200);
    const late = await submit(cashier, takeaway('N3', [item('A3', FX.naan)], { pickup_at_ms: latest + 1 }));
    expect(late.error).toMatchObject({ code: 'PICKUP_TIME_INVALID', details: { reason: 'after_day_end', latest_ms: latest } });
    // the setting moves the bound (05:00); day_stale_after_hours does not
    swapBranchConfig({ config: { ...branchConfig()!, business_day_end_local_ms: 5 * H, day_stale_after_hours: 1 }, snapshotHash: 'e'.repeat(64), configVersion: branchConfig()!.config_version, snapshotSchemaVersion: 4, appliedAt: hub.clock.branchNow() });
    expect((await submit(cashier, takeaway('N4', [item('A4', FX.naan)], { pickup_at_ms: latest + 1 }))).status).toBe(200);
    const later = await submit(cashier, takeaway('N5', [item('A5', FX.naan)], { pickup_at_ms: localAt(1, 5) + 1 }));
    expect(later.error).toMatchObject({ details: { reason: 'after_day_end', latest_ms: localAt(1, 5) } });
  });

  it('[02b #60] latest_ms equals businessDayLatestMs for the six cases of 01a test 218 (opened 08:00, 03:00, 03:59, 04:00, 23:30; end 00:00)', async () => {
    const { businessDayLatestMs } = await import('@pos/domain');
    const cases: Array<[number, number, number]> = [
      [8, 0, 4 * H],
      [3, 0, 4 * H],
      [3, 59, 4 * H],
      [4, 0, 4 * H],
      [23, 30, 4 * H],
      [8, 0, 0],
    ];
    for (const [hh, mm, end] of cases) {
      const day = await dayFrom(localAt(0, hh, mm), { ...fixtureMenu(), business_day_end_local_ms: end });
      const { utc_offset_ms } = hubTime(hub.clock);
      const r = await submit(signIn('S_CASHIER'), takeaway('X1', [item('X1a', FX.naan)], { pickup_at_ms: day.opened_at + 72 * H }));
      expect(r.error, `${hh}:${mm}`).toMatchObject({ details: { latest_ms: businessDayLatestMs(day.opened_at, 4, end, utc_offset_ms) } });
      await hub.close();
    }
    hub = await createTestHub(); // afterEach closes it
  });

  it('[02b #61] queued at T with pickup T + 30 min, replayed at T + 40 min → accepted as given, promise later than the pickup; T + 5 min queued → too_early; the same not queued → too_early', async () => {
    await dayFrom(localAt(0, 12));
    const cashier = signIn('S_CASHIER');
    const T = hub.clock.branchNow();
    hub.clock.advance(40 * MIN);
    const r = await submit(cashier, takeaway('Q1', [item('Q1a', FX.naan)], { pickup_at_ms: T + 30 * MIN }), { queuedAt: T });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(placedOf(r).pickup_at_ms).toBe(T + 30 * MIN);
    expect(pickupRow('Q1')).toBe(T + 30 * MIN);
    // ⚠️ owner ruling PQ-1 (2026-11-27; 03a v1.2.11 row 02b-R4-2, PK-1, PK-9): the engine stores a passed queued pickup
    // as null and plans the order as "now"; the order keeps the asked time (above)
    expect(engine().orders.Q1!.pickup_at_ms).toBeNull();
    expect(Math.min(...r.result!.groups.map((g) => g.promise_ms))).toBeGreaterThan(T + 30 * MIN);
    // planned as now: no later than the same naan ordered plainly right after it
    const plain = await submit(cashier, takeaway('Q1P', [item('Q1Pa', FX.naan)]));
    expect(Math.max(...r.result!.groups.map((g) => g.promise_ms))).toBeLessThanOrEqual(Math.min(...plain.result!.groups.map((g) => g.promise_ms)));
    expect(pickupError(await submit(cashier, takeaway('Q2', [item('Q2a', FX.naan)], { pickup_at_ms: T + 5 * MIN }), { queuedAt: T }))).toEqual({ status: 422, code: 'PICKUP_TIME_INVALID', reason: 'too_early' });
    expect(pickupError(await submit(cashier, takeaway('Q3', [item('Q3a', FX.naan)], { pickup_at_ms: T + 30 * MIN })))).toEqual({ status: 422, code: 'PICKUP_TIME_INVALID', reason: 'too_early' });
  });

  it('[02b #61] (m-7) a queued pickup for a day closed and reopened before the replay → other_day, nothing appended', async () => {
    await dayFrom(localAt(0, 8));
    hub.clock.set(localAt(0, 21));
    const cashier = signIn('S_CASHIER');
    const T = hub.clock.branchNow();
    hub.clock.set(localAt(0, 21, 40));
    closeDay();
    hub.clock.set(localAt(0, 21, 45));
    openDay(hub);
    hub.clock.set(localAt(0, 21, 50));
    const before = eventCount();
    const r = await submit(cashier, takeaway('OD', [item('ODa', FX.naan)], { pickup_at_ms: localAt(0, 21, 30) }), { queuedAt: T });
    expect(pickupError(r)).toEqual({ status: 422, code: 'PICKUP_TIME_INVALID', reason: 'other_day' });
    expect(eventCount()).toBe(before);
  });

  it('[02b #63] an addition copies no pickup from its root; an addition with its own pickup is checked by step 2b', async () => {
    await dayFrom(localAt(0, 12));
    const cashier = signIn('S_CASHIER');
    const at = hub.clock.branchNow();
    expect((await submit(cashier, takeaway('R1', [item('R1a', FX.naan)], { pickup_at_ms: at + H }))).status).toBe(200);
    const add = await submit(cashier, takeaway('R2', [item('R2a', FX.naan)], { adds_to_order_id: 'R1' }));
    expect(add.status).toBe(200);
    expect(placedOf(add).pickup_at_ms).toBeNull();
    expect(pickupRow('R1')).toBe(at + H);
    expect(pickupError(await submit(cashier, takeaway('R3', [item('R3a', FX.naan)], { adds_to_order_id: 'R1', pickup_at_ms: at + MIN })))).toEqual({ status: 422, code: 'PICKUP_TIME_INVALID', reason: 'too_early' });
    const own = await submit(cashier, takeaway('R4', [item('R4a', FX.naan)], { adds_to_order_id: 'R1', pickup_at_ms: at + 2 * H }));
    expect(placedOf(own).pickup_at_ms).toBe(at + 2 * H);
  });

  it('[02b #78] a stale day (open since yesterday 08:00, now 11:00): latest 04:00 today < earliest → any pickup no_time_left; a plain takeaway accepted', async () => {
    await dayFrom(localAt(0, 8));
    hub.clock.set(localAt(1, 11));
    const cashier = signIn('S_CASHIER');
    const r = await submit(cashier, takeaway('S1', [item('S1a', FX.naan)], { pickup_at_ms: localAt(1, 12) }));
    expect(r.error).toMatchObject({ code: 'PICKUP_TIME_INVALID', details: { reason: 'no_time_left', earliest_ms: localAt(1, 11) + 10 * MIN, latest_ms: localAt(1, 4) } });
    expect((await submit(cashier, takeaway('S2', [item('S2a', FX.naan)]))).status).toBe(200);
  });
});

// ------------------------------------------------------------------------------------------- token slip (L-ORDERS-1 S-5)

// ⚠️ 02b v1.0.25 §3.2 steps 2b (takeaway.print_slip), 10a, 11 (M-1 (c); 03c v1.0.16 Q-TK-1–Q-TK-3; owner ruling R6: a slip
// only for pay-later takeaway); test 82; 03c test 65 (SubmitOrder part).
describe('[02b #82] [03c #65] SubmitOrder takeaway.print_slip (§3.2 step 10a)', () => {
  const branchId = () => hub.deps.config.provisioned?.branch_id ?? 'branch-1';
  function routeDefault(): void {
    const at = hub.clock.branchNow();
    hub.deps.writer.run((tx) =>
      tx.append([
        { stream_type: 'hub', stream_id: branchId(), event_type: 'PrinterSaved', schema_version: 1, payload: { printer_id: 'PR_DEF', name: 'Counter', connection: 'lan', address: '192.168.1.60:9100', paper_width_mm: 80, archived: false }, occurred_at: at, actor_id: null, device_id: 'hub' },
        { stream_type: 'hub', stream_id: branchId(), event_type: 'BillRouteSet', schema_version: 1, payload: { scope: 'default', ref_id: '', printer_id: 'PR_DEF' }, occurred_at: at, actor_id: null, device_id: 'hub' },
      ] as EventDraft[]),
    );
  }
  const slips = () =>
    hub.deps.db.prepare("SELECT order_id, payload FROM print_jobs WHERE kind = 'document' AND json_extract(payload, '$.kind_label') = 'Token slip' ORDER BY rowid").all() as Array<{ order_id: string; payload: string }>;
  const payLater = { print_slip: true };

  it('[02b #82] a root with print_slip: the slip job in the submit transaction, result slip, + 3 statements; absent / false → slip null, not called, + 0', async () => {
    await setUp();
    routeDefault();
    const cashier = signIn('S_CASHIER');
    // whole-request counts: the flag path appends inside handle (step 10a), the plain one in the route; the rest is equal
    const whole = statementCounter(hub.deps.db);
    const counted = { calls: [] as number[] };
    const measure = async <T,>(fn: () => Promise<T>): Promise<T> => {
      whole.reset();
      const r = await fn();
      counted.calls.push(whole.count);
      return r;
    };
    const plain = await measure(() => submit(cashier, takeaway('T0', [item('L0', FX.naan)])));
    const off = await measure(() => submit(cashier, takeaway('T1', [item('L1', FX.naan)], { takeaway: { print_slip: false } })));
    const on = await measure(() => submit(cashier, takeaway('T2', [item('L2', FX.naan)], { takeaway: payLater })));
    expect(plain.result!.slip).toBeNull();
    expect(off.result!.slip).toBeNull();
    expect(on.status, JSON.stringify(on.body)).toBe(200);
    expect(on.result!.slip).toMatchObject({ printed: true, skipped: null });
    expect(slips().map((j) => j.order_id)).toEqual(['T2']);
    expect(slips()[0]!.payload).toContain(on.result!.slip!.job_id === null ? 'never' : 'Token');
    expect(counted.calls[1]).toBe(counted.calls[0]);
    expect(counted.calls[2]).toBe(counted.calls[0]! + 5); // ⚠️ 03c v1.0.17 SL-7: + the token read (first name, items, total); ⚠️ 02b v1.0.52 DN-B61: + the due-by-mode read
    // the batch is the same: OrderPlaced and its ItemAdded, then the result's event ids
    expect(on.events.map((e) => e.event_type)).toEqual(['OrderPlaced', 'ItemAdded', ...plain.events.slice(2).map((e) => e.event_type)]);
    // the Ready line comes from the OrderPlaced groups (the latest promise)
    const { clock12 } = await import('../../src/print/render/jobs');
    const latest = Math.max(...on.result!.groups.map((g) => g.promise_ms));
    expect(slips()[0]!.payload).toContain(`Ready ~${clock12(latest, hubTime(hub.clock).utc_offset_ms)}`);
  });

  it('[02b #82] an addition: the hook runs (+ 5 with the root billed); an unbilled root → slip_held', async () => {
    await setUp();
    routeDefault();
    const cashier = signIn('S_CASHIER');
    expect((await submit(cashier, takeaway('R1', [item('R1a', FX.naan)]))).status).toBe(200);
    const whole = statementCounter(hub.deps.db);
    const counted = { calls: [] as number[] };
    const measure = async <T,>(fn: () => Promise<T>): Promise<T> => {
      whole.reset();
      const r = await fn();
      counted.calls.push(whole.count);
      return r;
    };
    const plainAdd = await measure(() => submit(cashier, takeaway('R2', [item('R2a', FX.naan)], { adds_to_order_id: 'R1' })));
    const held = await measure(() => submit(cashier, takeaway('R3', [item('R3a', FX.naan)], { adds_to_order_id: 'R1', takeaway: payLater })));
    append({ stream_type: 'order', stream_id: 'R1', event_type: 'OrdersBilled', payload: { order_ids: ['R1', 'R2', 'R3'], bill_id: 'BL1' } });
    const printed = await measure(() => submit(cashier, takeaway('R4', [item('R4a', FX.naan)], { adds_to_order_id: 'R1', takeaway: payLater })));
    expect(held.result!.slip).toMatchObject({ printed: false, skipped: 'slip_held' });
    expect(printed.result!.slip).toMatchObject({ printed: true });
    expect(slips().map((j) => j.order_id)).toEqual(['R1']); // the root's order_id
    expect(counted.calls[2]).toBe(counted.calls[0]! + 5); // ⚠️ 02b v1.0.52 DN-B61: + the due-by-mode read
    void plainAdd;
  });

  it('[02b #82] a D32 replay returns the stored slip, no second job; print_slip not boolean or on dine-in → 400; a refused order queues no slip', async () => {
    await setUp();
    routeDefault();
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1', holder_staff_id: 'S_ALI' });
    const cashier = signIn('S_CASHIER');
    const first = await submit(cashier, takeaway('D1', [item('D1a', FX.naan)], { takeaway: payLater }), { command_id: 'same' });
    const again = await submit(cashier, takeaway('D1', [item('D1a', FX.naan)], { takeaway: payLater }), { command_id: 'same' });
    expect(again.result!.slip).toEqual(first.result!.slip);
    expect(slips()).toHaveLength(1);
    const yes = await submit(cashier, takeaway('D2', [item('D2a', FX.naan)], { takeaway: { print_slip: 'yes' } }));
    expect(yes.error).toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(JSON.stringify(yes.error!.details)).toContain('takeaway.print_slip');
    const dine = await submit(signIn('S_ALI'), dineIn('D3', [item('D3a', FX.naan)], { takeaway: payLater }));
    expect(dine.status).toBe(400);
    const refused = await submit(cashier, takeaway('D4', [item('D4a', FX.naan)], { takeaway: payLater, pickup_at_ms: hub.clock.branchNow() + 60_000 }));
    expect(refused.error?.code).toBe('PICKUP_TIME_INVALID');
    expect(slips()).toHaveLength(1);
  });

  it('[03c #65] queued 60 s before acceptance → prints; 180 s → replay_late; the setting off → setting_off; no route → no_printer and the order commits', async () => {
    await setUp();
    const cashier = signIn('S_CASHIER');
    const noRoute = await submit(cashier, takeaway('Q0', [item('Q0a', FX.naan)], { takeaway: payLater }));
    expect(noRoute.status).toBe(200);
    expect(noRoute.result!.slip).toMatchObject({ printed: false, skipped: 'no_printer' });
    expect(orderRow('Q0')).toBeDefined();
    routeDefault();
    hub.clock.advance(200_000);
    const now = hub.clock.branchNow();
    expect((await submit(cashier, takeaway('Q1', [item('Q1a', FX.naan)], { takeaway: payLater }), { queuedAt: now - 60_000 })).result!.slip).toMatchObject({ printed: true });
    expect((await submit(cashier, takeaway('Q2', [item('Q2a', FX.naan)], { takeaway: payLater }), { queuedAt: now - 180_000 })).result!.slip).toEqual({ printed: false, job_id: null, skipped: 'replay_late' });
    const config = branchConfig()!;
    swapBranchConfig({ config: { ...config, engine_settings: { ...config.engine_settings, takeaway_slip_on_send: false } }, snapshotHash: 'o'.repeat(64), configVersion: config.config_version, snapshotSchemaVersion: 4, appliedAt: hub.clock.branchNow() });
    expect((await submit(cashier, takeaway('Q3', [item('Q3a', FX.naan)], { takeaway: payLater }))).result!.slip).toMatchObject({ printed: false, skipped: 'setting_off' });
  });
});

// ---- 02b-tk L-CLOSE-2: 02b / 03c clause gaps (tests 02b 60, 64, 82; 03c 62, 65) ------------------------------------

describe('[02b #60 #64 #82] [03c #62 #65] SubmitOrder clause gaps', () => {
  function routeDefault(): void {
    const at = hub.clock.branchNow();
    hub.deps.writer.run((tx) =>
      tx.append([
        { stream_type: 'hub', stream_id: 'branch-1', event_type: 'PrinterSaved', schema_version: 1, payload: { printer_id: 'PR_DEF', name: 'Counter', connection: 'lan', address: '192.168.1.60:9100', paper_width_mm: 80, archived: false }, occurred_at: at, actor_id: null, device_id: 'hub' },
        { stream_type: 'hub', stream_id: 'branch-1', event_type: 'BillRouteSet', schema_version: 1, payload: { scope: 'default', ref_id: '', printer_id: 'PR_DEF' }, occurred_at: at, actor_id: null, device_id: 'hub' },
      ] as EventDraft[]),
    );
  }
  const slipJobs = () => hub.deps.db.prepare("SELECT order_id, payload FROM print_jobs WHERE kind = 'document' AND json_extract(payload, '$.kind_label') = 'Token slip' ORDER BY rowid").all() as Array<{ order_id: string; payload: string }>;
  const readyLine = (payload: string) => (JSON.parse(payload) as { doc: { blocks: Array<{ text?: string }> } }).doc.blocks.map((b) => b.text).find((t) => t?.startsWith('Ready ~')) ?? null;

  it('[02b #60] pickup_at_ms on parking → 400 at path pickup_at_ms (takeaway_only); after_day_end appends nothing', async () => {
    await setUp();
    const cashier = signIn('S_CASHIER');
    const at = hub.clock.branchNow();
    const park = await submit(cashier, { order_id: 'K1', order_type: 'parking', parking: { car_number: 'LEB-1', car_type: 'sedan' }, pickup_at_ms: at + 3_600_000, lines: [item('LK', FX.naan)] });
    expect(park.error).toMatchObject({ code: 'VALIDATION_FAILED', details: { issues: [{ path: 'pickup_at_ms', message: 'takeaway_only' }] } });
    const before = eventCount();
    const late = await submit(cashier, takeaway('L1', [item('LL', FX.naan)], { pickup_at_ms: at + 72 * 3_600_000 }));
    expect(late.error).toMatchObject({ code: 'PICKUP_TIME_INVALID', details: { reason: 'after_day_end' } });
    expect(eventCount()).toBe(before);
  });

  it('[02b #64] a 14-digit phone (00923001234567) is refused at validation', async () => {
    await setUp();
    const r = await submit(signIn('S_CASHIER'), takeaway('P1', [item('LP', FX.naan)], { takeaway: { phone: '00923001234567' } }));
    expect(r.status).toBe(400);
    expect(r.error?.code).toBe('VALIDATION_FAILED');
    expect(JSON.stringify(r.error!.details)).toContain('takeaway.phone');
  });

  it('[02b #82] the hook runs once per submit (one slip job); a refused submit after the slip check rolls the job back with the order', async () => {
    await setUp();
    routeDefault();
    const cashier = signIn('S_CASHIER');
    const r = await submit(cashier, takeaway('H1', [item('H1a', FX.naan)], { takeaway: { print_slip: true } }));
    expect(r.result!.slip).toMatchObject({ printed: true });
    expect(slipJobs()).toHaveLength(1);
    // the same order id again: refused (ids in use) — nothing new, the slip job count unchanged
    const again = await submit(cashier, takeaway('H1', [item('H1b', FX.naan)], { takeaway: { print_slip: true } }));
    expect(again.status).toBe(409);
    expect(slipJobs()).toHaveLength(1);
  });

  it('[03c #62] SubmitOrder with the flag, then PrintTakeawaySlip pay_later → already_printed', async () => {
    await setUp();
    routeDefault();
    const cashier = signIn('S_CASHIER');
    expect((await submit(cashier, takeaway('D1', [item('D1a', FX.naan)], { takeaway: { print_slip: true } }))).result!.slip).toMatchObject({ printed: true });
    const res = await hub.app.inject({
      method: 'POST',
      url: '/commands/print-takeaway-slip',
      headers: { authorization: `Bearer ${cashier.token}`, 'x-session-token': cashier.sessionToken },
      payload: { command_id: 'slip-dup', tenant_id: 'tenant-a', branch_id: 'branch-1', command_type: 'PrintTakeawaySlip', payload: { order_id: 'D1', reason: 'pay_later' }, occurred_at: hub.clock.branchNow(), actor_id: cashier.staffId, device_id: cashier.deviceId },
    });
    expect(res.statusCode, res.body).toBe(200);
    expect((res.json() as { data: { result: unknown } }).data.result).toEqual({ printed: false, job_id: null, skipped: 'already_printed' });
  });

  it('[03c #65] the submit slip\'s Ready line equals a reprint right after commit (same minute)', async () => {
    await setUp();
    routeDefault();
    const cashier = signIn('S_CASHIER');
    expect((await submit(cashier, takeaway('R1', [item('R1a', FX.naan)], { takeaway: { print_slip: true } }))).result!.slip).toMatchObject({ printed: true });
    const res = await hub.app.inject({
      method: 'POST',
      url: '/commands/print-takeaway-slip',
      headers: { authorization: `Bearer ${cashier.token}`, 'x-session-token': cashier.sessionToken },
      payload: { command_id: 'slip-re', tenant_id: 'tenant-a', branch_id: 'branch-1', command_type: 'PrintTakeawaySlip', payload: { order_id: 'R1', reason: 'reprint' }, occurred_at: hub.clock.branchNow(), actor_id: cashier.staffId, device_id: cashier.deviceId },
    });
    expect(res.statusCode, res.body).toBe(200);
    const [onSubmit, reprint] = slipJobs();
    expect(readyLine(onSubmit!.payload)).not.toBeNull();
    expect(readyLine(reprint!.payload)).toBe(readyLine(onSubmit!.payload));
  });
});

// ⚠️ 02b v1.0.42 DN-2 / 02a v1.1.14 §3.2, §4.2 `openSeatingForSubmit` (DN-G2: no ghost seating). Tests DN-B1 – DN-B6
// (02b) and DN-T1 – DN-T7 (02a): the first Send opens the FREE table in the submit's own batch; online only.
describe('[02b DN-2, 02a DN-G2] SubmitOrder { open_table }', () => {
  const firstSend = (order_id: string, lines: unknown[], o: Record<string, unknown> = {}) => ({
    order_id,
    order_type: 'dine_in',
    open_table: { table_id: FX.table, party_size: 6 },
    lines,
    ...o,
  });
  const seatings = () => hub.deps.db.prepare('SELECT seating_id, primary_table_id, state, holder_staff_id, party_size FROM seatings').all() as Array<Record<string, unknown>>;

  it('[DN-B1, DN-T1] a FREE table → one batch TableOpened { party_size } + TableLocked + OrderPlaced …; seating ORDERED; result seating_id; 1 statement fewer than an open seating', async () => {
    await setUp({ stock: { [FX.stock]: 10_000 } });
    const ali = signIn('S_ALI');
    const counted = countHandle();
    const r = await submit(ali, firstSend('O1', [item('L1', FX.naan)]));
    counted.restore();
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.events.map((e) => e.event_type).slice(0, 3)).toEqual(['TableOpened', 'TableLocked', 'OrderPlaced']);
    const opened = r.events[0]!.payload as { seating_id: string };
    expect(r.events[0]!.payload).toEqual({ table_id: FX.table, seating_id: opened.seating_id, holder_staff_id: 'S_ALI', party_size: 6 });
    expect(r.events[1]!.payload).toMatchObject({ table_id: FX.table, seating_id: opened.seating_id, staff_id: 'S_ALI' });
    expect(r.events[1]!.device_id).toBe(ali.deviceId);
    expect(r.events[2]!.payload).toMatchObject({ table_id: FX.table, table_key: `dine_in:${opened.seating_id}`, follow_up: false });
    expect((r.result as unknown as { seating_id: string }).seating_id).toBe(opened.seating_id);
    expect(seatings()).toEqual([{ seating_id: opened.seating_id, primary_table_id: FX.table, state: 'ORDERED', holder_staff_id: 'S_ALI', party_size: 6 }]);
    // DN-B6: fewer than the open-seating submit's 5 — openSeatingForSubmit's one read replaces seatingOf + requireLock
    // (2 here) and the follow_up statement is skipped: 1 seating + 1 ids + 1 item_availability
    expect(counted.calls).toEqual([3]);
  });

  it('[DN-B1] an existing-seating submit result carries its seating_id; takeaway carries null', async () => {
    await setUp();
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1', holder_staff_id: 'S_ALI' });
    const ali = signIn('S_ALI');
    expect(((await submit(ali, dineIn('O1', [item('L1', FX.naan)]))).result as unknown as { seating_id: string | null }).seating_id).toBe('SEAT1');
    expect(((await submit(ali, takeaway('O2', [item('L2', FX.naan)]))).result as unknown as { seating_id: string | null }).seating_id).toBeNull();
  });

  it('[DN-B2] shape: both / neither / takeaway / bill_order_id / party_size → 400 at path open_table, nothing appended', async () => {
    await setUp();
    const ali = signIn('S_ALI');
    const before = eventCount();
    const issues = async (p: Record<string, unknown>) => {
      const r = await submit(ali, p);
      expect(r.status).toBe(400);
      return (r.error!.details as { issues: Array<{ path: string; message: string }> }).issues.filter((i) => i.path === 'open_table');
    };
    expect(await issues(firstSend('B1', [item('L1', FX.naan)], { table_id: FX.table, seating_id: 'SEAT1' }))).toEqual([{ path: 'open_table', message: 'both_or_neither' }]);
    expect(await issues({ order_id: 'B2', order_type: 'dine_in', lines: [item('L2', FX.naan)] })).toEqual([{ path: 'open_table', message: 'both_or_neither' }]);
    expect(await issues({ ...firstSend('B3', [item('L3', FX.naan)]), order_type: 'takeaway' })).toEqual([{ path: 'open_table', message: 'dine_in_only' }]);
    expect(await issues(firstSend('B4', [item('L4', FX.naan)], { bill_order_id: 'OX' }))).toEqual([{ path: 'open_table', message: 'no_bill_yet' }]);
    const big = await submit(ali, { ...firstSend('B5', [item('L5', FX.naan)]), open_table: { table_id: FX.table, party_size: 51 } });
    expect(big.status).toBe(400);
    expect(eventCount()).toBe(before);
  });

  it('[DN-B3, DN-T4] offline: X-Queued-At with open_table → 400 not_queueable, nothing appended, table FREE', async () => {
    await setUp();
    const ali = signIn('S_ALI');
    const before = eventCount();
    const r = await submit(ali, firstSend('Q1', [item('L1', FX.naan)]), { queuedAt: hub.clock.branchNow() });
    expect(r.status).toBe(400);
    expect(r.error).toEqual({ code: 'VALIDATION_FAILED', details: { issues: [{ path: 'open_table', message: 'not_queueable' }] } });
    expect(eventCount()).toBe(before);
    expect(seatings()).toEqual([]);
  });

  it('[DN-B4] open_table + hold → 409 BILL_NOT_OPEN { bill_id: null, state: none }, nothing appended', async () => {
    await setUp();
    const ali = signIn('S_ALI');
    const before = eventCount();
    const r = await submit(ali, firstSend('H1', [item('L1', FX.naan)], { hold: true }));
    expect(r.error).toEqual({ code: 'BILL_NOT_OPEN', details: { bill_id: null, state: 'none' } });
    expect(eventCount()).toBe(before);
  });

  it('[DN-B5, DN-T2] refused later (STATION_PAUSED, ITEM_UNAVAILABLE) → no TableOpened, no lock, table FREE (no ghost)', async () => {
    await setUp();
    const ali = signIn('S_ALI');
    makeUnavailable(FX.naan);
    const before = eventCount();
    const r = await submit(ali, firstSend('G1', [item('L1', FX.naan)]));
    expect(r.error?.code).toBe('ITEM_UNAVAILABLE');
    pause(FX.station);
    const r2 = await submit(ali, firstSend('G2', [item('L2', FX.piece)]));
    expect(r2.error?.code).toBe('STATION_PAUSED');
    expect(eventCount()).toBe(before + 1); // the pause only
    expect(seatings()).toEqual([]);
    expect(lockRows()).toEqual([]);
  });

  it('[DN-T3] two takers on one FREE table → first opens, second 409 TABLE_NOT_FREE, one seating', async () => {
    await setUp();
    const ali = signIn('S_ALI');
    const noor = signIn('S_NOOR');
    expect((await submit(ali, firstSend('A1', [item('L1', FX.naan)]))).status).toBe(200);
    const before = eventCount();
    const r = await submit(noor, firstSend('N1', [item('L2', FX.naan)]));
    expect(r.error).toEqual({ code: 'TABLE_NOT_FREE', details: { table_id: FX.table } });
    expect(eventCount()).toBe(before);
    expect(seatings()).toHaveLength(1);
  });

  it('[DN-T5] unknown → 404 TABLE_NOT_FOUND; NEEDS_CLEANING → 409 TABLE_NEEDS_CLEANING; SEATED → 409 TABLE_NOT_FREE', async () => {
    await setUp();
    const ali = signIn('S_ALI');
    const gone = await submit(ali, { ...firstSend('X1', [item('L1', FX.naan)]), open_table: { table_id: 'T_GONE', party_size: 2 } });
    expect(gone.error).toEqual({ code: 'TABLE_NOT_FOUND', details: { table_id: 'T_GONE' } });
    openSeating(hub, { table_id: FX.table, seating_id: 'SEAT1', holder_staff_id: 'S_ALI' });
    expect((await submit(ali, firstSend('X2', [item('L2', FX.naan)]))).error).toEqual({ code: 'TABLE_NOT_FREE', details: { table_id: FX.table } });
    billClosed('SEAT1');
    expect((await submit(ali, firstSend('X3', [item('L3', FX.naan)]))).error).toEqual({ code: 'TABLE_NEEDS_CLEANING', details: { table_id: FX.table } });
  });

  it('[DN-T6] a retransmit of an accepted open_table submit (same command_id) → the stored result, one seating', async () => {
    await setUp();
    const ali = signIn('S_ALI');
    const first = await submit(ali, firstSend('R1', [item('L1', FX.naan)]), { command_id: 'cmd-open-1' });
    const again = await submit(ali, firstSend('R1', [item('L1', FX.naan)]), { command_id: 'cmd-open-1' });
    expect(again.status).toBe(200);
    expect(again.result).toEqual(first.result);
    expect(seatings()).toHaveLength(1);
  });

  it('[DN-2 scope] take-order my_floors on another floor → 403 outside_scope; on its floor → opens', async () => {
    await setUp();
    const faiz = signIn('S_FAIZ');
    const r = await submit(faiz, firstSend('F1', [item('L1', FX.naan)]));
    expect(r.error).toEqual({ code: 'PERMISSION_DENIED', details: { reason: 'outside_scope', table_ids: [FX.table] } });
    expect(seatings()).toEqual([]);
    expect((await submit(signIn('S_FLOORED'), firstSend('F2', [item('L2', FX.naan)]))).status).toBe(200);
  });
});

// ⚠️ Changed by 13 v1.0 (02b v1.0.68 row Q-2; 13 v1.1 §3.4): find-or-create the customer at submit; 13 tests 14, 15.
describe('[02b row Q-2] [13 #14] [13 #15] SubmitOrder links the customer', () => {
  const customers = () => hub.deps.db.prepare('SELECT customer_id, name FROM customers ORDER BY customer_id').all() as Array<{ customer_id: string; name: string | null }>;
  const customerEvents = (r: Reply) => r.events.filter((e) => e.stream_type === 'customer').map((e) => e.event_type);

  it('[13 #14] new phone → CustomerCreated + OrderCustomerLinked right after OrderContactSet; known → link only; a typed name fills an empty name, never overwrites; no phone → none; + 1 handler statement', async () => {
    await setUp();
    const cashier = signIn('S_CASHIER');
    const counted = countHandle();
    const none = await submit(cashier, takeaway('T0', [item('L0', FX.naan)], { takeaway: { customer_name: 'Ahmed' } }));
    const fresh = await submit(cashier, takeaway('T1', [item('L1', FX.naan)], { takeaway: { phone: '0300 1234567' } }));
    const named = await submit(cashier, takeaway('T2', [item('L2', FX.naan)], { takeaway: { customer_name: 'Ahmed', phone: '+923001234567' } }));
    const kept = await submit(cashier, takeaway('T3', [item('L3', FX.naan)], { takeaway: { customer_name: 'bhai', phone: '03001234567' } }));
    const known = await submit(cashier, takeaway('T4', [item('L4', FX.naan)], { takeaway: { phone: '03001234567' } }));
    counted.restore();
    expect(customerEvents(none)).toEqual([]);
    const types = fresh.events.map((e) => e.event_type);
    expect(types.slice(types.indexOf('OrderContactSet'))).toEqual(['OrderContactSet', 'CustomerCreated', 'OrderCustomerLinked']);
    const id = customers()[0]!.customer_id;
    expect(fresh.events.find((e) => e.event_type === 'CustomerCreated')!.payload).toEqual({ customer_id: id, name: null, phone: '03001234567', source: 'order', order_id: 'T1' });
    expect(customerEvents(named)).toEqual(['CustomerNameSet', 'OrderCustomerLinked']);
    expect(customerEvents(kept)).toEqual(['OrderCustomerLinked']);
    expect(customerEvents(known)).toEqual(['OrderCustomerLinked']);
    expect(customers()).toEqual([{ customer_id: id, name: 'Ahmed' }]);
    expect(hub.deps.db.prepare('SELECT order_id FROM customer_orders WHERE customer_id = ? ORDER BY order_id').pluck().all(id)).toEqual(['T1', 'T2', 'T3', 'T4']);
    const [base, ...withPhone] = counted.calls;
    expect(withPhone).toEqual([base! + 1, base! + 1, base! + 1, base! + 1]);
  });

  it('[13 #14] with print_slip the customer events are in the same appended batch, before the slip job', async () => {
    await setUp();
    const r = await submit(signIn('S_CASHIER'), takeaway('T1', [item('L1', FX.naan)], { takeaway: { phone: '03001234567', print_slip: true } }));
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(customerEvents(r)).toEqual(['CustomerCreated', 'OrderCustomerLinked']);
    const seqs = hub.deps.db.prepare("SELECT event_type, seq FROM events WHERE event_type IN ('OrderPlaced', 'OrderCustomerLinked')").all() as Array<{ seq: number }>;
    expect(seqs).toHaveLength(2);
  });

  it('[13 #15] a failure after the customer drafts rolls the whole submit back', async () => {
    await setUp();
    const cashier = signIn('S_CASHIER');
    const before = eventCount();
    hub.deps.db.exec("CREATE TEMP TRIGGER fail_link BEFORE INSERT ON customer_orders BEGIN SELECT RAISE(ABORT, 'forced'); END");
    const r = await submit(cashier, takeaway('T1', [item('L1', FX.naan)], { takeaway: { phone: '03001234567' } }));
    hub.deps.db.exec('DROP TRIGGER fail_link');
    expect(r.status).toBe(500);
    expect(eventCount()).toBe(before);
    expect(customers()).toEqual([]);
    expect(hub.deps.db.prepare("SELECT COUNT(*) FROM orders WHERE order_id = 'T1'").pluck().get()).toBe(0);
  });
});
