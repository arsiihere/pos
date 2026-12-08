import type { BranchConfig, DirectoryInput, EventDraft } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { alerts } from '../../src/alerts/raise';
import { defineCommand } from '../../src/commands/registry';
import { commandRegistry } from '../../src/commands/route';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { cleanTableCommand, requestBillCommand } from '../../src/tables/commands/bill-clean';
import { aDirectory } from '../helpers/fixtures';
import { statementCounter } from '../helpers/statement-counter';
import { createTestHub, openSession, pairDevice, seedDirectory, type TestHub } from '../helpers/test-hub';

// 02a §3.13, §6.12 RequestBill, §6.13 CleanTable, §8 Offline (P-1f), §3.14. State is seeded with real events through
// the writer (lane rule 2); no other lane's command is called.

let hub: TestHub;
let counter: ReturnType<typeof statementCounter>;
let lastStatements = -1;

function grant(permission: string, scope: 'branch' | 'my_floors' | 'own_tables' = 'branch') {
  return { permission, grant_type: 'allowed' as const, approver_role_id: null, approver_role_ids: [], scope };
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
      role('R_TAKER', [grant('take-order'), grant('clean-table')]),
      role('R_FLOOR', [grant('take-order', 'my_floors')]),
      role('R_OWN', [grant('take-order', 'own_tables')]),
      role('R_LEAD', [grant('take-order'), grant('clean-table'), grant('force-release-table-lock')]),
    ],
    staff: [
      ...base.staff,
      person('S_ALI', 'Ali', 'R_TAKER'),
      person('S_ZAIN', 'Zain', 'R_FLOOR', ['F1']),
      person('S_OMAR', 'Omar', 'R_OWN'),
      person('S_SARA', 'Sara', 'R_TAKER'),
      person('S_LEAD', 'Imran', 'R_LEAD'),
    ],
  };
}

const CONFIG = {
  floors: [
    { floor_id: 'F1', tables: [{ table_id: 'T1', zone_id: null }, { table_id: 'T2', zone_id: null }] },
    { floor_id: 'F2', tables: [{ table_id: 'T9', zone_id: null }] },
  ],
} as unknown as BranchConfig;

beforeEach(async () => {
  hub = await createTestHub();
  await seedDirectory(hub, await directory());
  swapBranchConfig({ config: CONFIG, snapshotHash: 'h'.repeat(64), configVersion: 1, snapshotSchemaVersion: 4, appliedAt: 0 });
  // R-2D-6: the real CleanTable handler under a test-only name, so its own statements are counted (SG-3 pattern).
  commandRegistry(hub.app).register(
    defineCommand({
      ...cleanTableCommand,
      commandType: 'TestCleanTableCounted',
      handle(ctx, payload, cmd) {
        const before = counter.count;
        try {
          return cleanTableCommand.handle(ctx, payload, cmd);
        } finally {
          lastStatements = counter.count - before;
        }
      },
    }),
  );
  counter = statementCounter(hub.deps.db);
  lastStatements = -1;
});

afterEach(async () => {
  swapBranchConfig(null);
  await hub.close();
});

// ------------------------------------------------------------------------------------------- seeding

function ev(stream_type: 'table' | 'order', stream_id: string, event_type: string, payload: Record<string, unknown>): EventDraft {
  return {
    stream_type,
    stream_id,
    event_type,
    schema_version: 1,
    payload,
    occurred_at: hub.clock.branchNow(),
    actor_id: 'S_ALI',
    device_id: 'D_SEED',
  } as EventDraft;
}

function append(...drafts: EventDraft[]): void {
  for (const d of drafts) {
    hub.clock.advance(1_000);
    hub.deps.writer.run((tx) => tx.append([d]));
  }
}

const opened = (table_id: string, seating_id: string, holder = 'S_ALI') =>
  ev('table', table_id, 'TableOpened', { table_id, seating_id, holder_staff_id: holder, party_size: 2 });
function placed(order_id: string, seating_id: string): EventDraft {
  const T = hub.clock.branchNow();
  return ev('order', order_id, 'OrderPlaced', {
    order_id,
    order_type: 'dine_in',
    table_id: null,
    table_key: `dine_in:${seating_id}`,
    follow_up: false,
    pickup_at_ms: null,
    order_item_ids: [`${order_id}-L1`],
    groups: [{ group_id: `${order_id}:0`, target_land_ms: T + 600_000, promise_ms: T + 900_000, order_item_ids: [`${order_id}-L1`] }],
    lines: [],
  });
}
const cancelled = (order_id: string) => ev('order', order_id, 'OrderCancelled', { order_id });
const foodServed = (order_id: string) => ev('order', order_id, 'OrderFoodServed', { order_id });
const billRequested = (seating_id: string, table_id: string) =>
  ev('table', table_id, 'BillRequested', { seating_id, table_id, by_staff_id: 'S_ALI' });
const billClosed = (seating_id: string, table_id: string) => ev('table', table_id, 'BillClosed', { seating_id });
const cleaned = (seating_id: string, table_ids: string[]) =>
  ev('table', table_ids[0]!, 'TableCleaned', { seating_id, table_ids, reason: 'cleaned', by_staff_id: 'S_ALI' });

/** A second table joined to an open seating (SQL into 0012, lane rule 2; merge is lane C's command). */
function join(table_id: string, seating_id: string): void {
  hub.deps.db.prepare('INSERT INTO seating_tables (table_id, seating_id, joined_at) VALUES (?, ?, ?)').run(table_id, seating_id, hub.clock.branchNow() + 1);
}

function seating(id: string): { state: string; bill_requested_at: number | null; close_reason: string | null } {
  return hub.deps.db.prepare('SELECT state, bill_requested_at, close_reason FROM seatings WHERE seating_id = ?').get(id) as {
    state: string;
    bill_requested_at: number | null;
    close_reason: string | null;
  };
}
function tableRows(): unknown[] {
  return hub.deps.db.prepare('SELECT table_id, seating_id FROM seating_tables ORDER BY table_id').all();
}
function eventCount(): number {
  return (hub.deps.db.prepare('SELECT COUNT(*) AS n FROM events').get() as { n: number }).n;
}

// ------------------------------------------------------------------------------------------- calls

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
  body: unknown;
  result: Record<string, unknown> | undefined;
  events: Stored[];
  error?: { code: string; details: Record<string, unknown> };
}

let commandSeq = 0;

async function call(
  who: Who,
  type: 'RequestBill' | 'CleanTable' | 'TestCleanTableCounted',
  payload: { table_id: string; seating_id: string; unserved_ok?: unknown },
  o: { queuedAt?: number; commandId?: string } = {},
): Promise<Reply> {
  commandSeq += 1;
  const path = { RequestBill: 'request-bill', CleanTable: 'clean-table', TestCleanTableCounted: 'test-clean-table-counted' }[type];
  const res = await hub.app.inject({
    method: 'POST',
    url: `/commands/${path}`,
    headers: {
      authorization: `Bearer ${who.token}`,
      'x-session-token': who.sessionToken,
      ...(o.queuedAt === undefined ? {} : { 'x-queued-at': String(o.queuedAt) }),
    },
    payload: {
      command_id: o.commandId ?? `cmd-${commandSeq}`,
      tenant_id: 'tenant-a',
      branch_id: 'branch-1',
      command_type: type,
      payload,
      occurred_at: hub.clock.branchNow(),
      actor_id: who.staffId,
      device_id: who.deviceId,
    },
  });
  const body = res.json() as {
    data?: { event_ids: string[]; result: Record<string, unknown> };
    error?: { code: string; details: Record<string, unknown> };
  };
  const events =
    body.data === undefined
      ? []
      : (
          hub.deps.db
            .prepare(
              `SELECT event_type, stream_type, stream_id, actor_id, device_id, payload AS payload_json FROM events
                WHERE event_id IN (SELECT value FROM json_each(?)) ORDER BY seq`,
            )
            .all(JSON.stringify(body.data.event_ids)) as Array<Omit<Stored, 'payload'> & { payload_json: string }>
        ).map(({ payload_json, ...rest }) => ({ ...rest, payload: JSON.parse(payload_json) as Record<string, unknown> }));
  const error = body.error === undefined ? undefined : { code: body.error.code, details: body.error.details };
  return { status: res.statusCode, body, result: body.data?.result, events, error };
}

// ------------------------------------------------------------------------------------------- RequestBill

describe('RequestBill (02a §6.12, §3.13)', () => {
  it('[02a #31 command] ORDERED → BillRequested on the primary table, BILL_REQUESTED; repeat → requested: false, no event; a new OrderPlaced clears the bill', async () => {
    const ali = signIn('S_ALI');
    append(opened('T1', 'S1'), placed('O1', 'S1'));
    expect(seating('S1').state).toBe('ORDERED');

    const first = await call(ali, 'RequestBill', { table_id: 'T1', seating_id: 'S1' });
    expect(first.status).toBe(200);
    expect(first.result).toEqual({ requested: true });
    expect(first.events).toEqual([
      {
        event_type: 'BillRequested',
        stream_type: 'table',
        stream_id: 'T1',
        actor_id: 'S_ALI',
        device_id: ali.deviceId,
        payload: { seating_id: 'S1', table_id: 'T1', by_staff_id: 'S_ALI' },
      },
    ]);
    expect(seating('S1').state).toBe('BILL_REQUESTED');

    const before = eventCount();
    const repeat = await call(ali, 'RequestBill', { table_id: 'T1', seating_id: 'S1' });
    expect(repeat.status).toBe(200);
    expect(repeat.result).toEqual({ requested: false });
    expect(repeat.events).toEqual([]);
    expect(eventCount()).toBe(before);

    // ⚠️ 02a v1.1.15 DN-5d (v1.1.14 DN-5): a new round keeps the ask and its time
    const askedAt = seating('S1').bill_requested_at;
    append(placed('O2', 'S1'));
    expect(seating('S1')).toMatchObject({ state: 'BILL_REQUESTED', bill_requested_at: askedAt });
  });

  it('[02a v1.1.12 BR-1] a second RequestBill on a BILL_REQUESTED seating keeps the first bill_requested_at (the desk queue asked-at, 05 DB-13)', async () => {
    const ali = signIn('S_ALI');
    const zain = signIn('S_ZAIN');
    append(opened('T1', 'S1'), placed('O1', 'S1'));
    const first = await call(ali, 'RequestBill', { table_id: 'T1', seating_id: 'S1' });
    expect(first.result).toEqual({ requested: true });
    const askedAt = seating('S1').bill_requested_at;
    expect(askedAt).toBe(hub.clock.branchNow());

    hub.clock.advance(5 * 60_000);
    const before = eventCount();
    const again = await call(zain, 'RequestBill', { table_id: 'T1', seating_id: 'S1' });
    expect(again.status).toBe(200);
    expect(again.result).toEqual({ requested: false });
    expect(eventCount()).toBe(before);
    expect(seating('S1')).toMatchObject({ state: 'BILL_REQUESTED', bill_requested_at: askedAt });
  });

  it('[02a #31 command] FOOD_ON_TABLE → BillRequested; a call naming a joined table drafts on the primary', async () => {
    const ali = signIn('S_ALI');
    append(opened('T1', 'S1'), placed('O1', 'S1'), foodServed('O1'));
    join('T2', 'S1');
    expect(seating('S1').state).toBe('FOOD_ON_TABLE');
    const r = await call(ali, 'RequestBill', { table_id: 'T2', seating_id: 'S1' });
    expect(r.status).toBe(200);
    expect(r.result).toEqual({ requested: true });
    expect(r.events.map((e) => [e.event_type, e.stream_id, e.payload.table_id])).toEqual([['BillRequested', 'T1', 'T1']]);
    expect(seating('S1').state).toBe('BILL_REQUESTED');
  });

  it('[02a §6.12] SEATED → 409 TABLE_NO_ORDERS, no event', async () => {
    const ali = signIn('S_ALI');
    append(opened('T1', 'S1'));
    const before = eventCount();
    const r = await call(ali, 'RequestBill', { table_id: 'T1', seating_id: 'S1' });
    expect(r.status).toBe(409);
    expect(r.error).toEqual({ code: 'TABLE_NO_ORDERS', details: { table_id: 'T1' } });
    expect(eventCount()).toBe(before);
  });

  it('[02a §6.12] stale seating_id (another seating on the table) → 409 TABLE_SEATING_CHANGED', async () => {
    const ali = signIn('S_ALI');
    append(opened('T1', 'S1'), placed('O1', 'S1'), billClosed('S1', 'T1'), cleaned('S1', ['T1']), opened('T1', 'S2'), placed('O2', 'S2'));
    const r = await call(ali, 'RequestBill', { table_id: 'T1', seating_id: 'S1' });
    expect(r.status).toBe(409);
    expect(r.error).toEqual({ code: 'TABLE_SEATING_CHANGED', details: { table_id: 'T1', seating_id: 'S1' } });
    expect(seating('S2').bill_requested_at).toBeNull();
  });

  it('[02a §6.12] no seating on the table → 409 TABLE_SEATING_CHANGED', async () => {
    const ali = signIn('S_ALI');
    const r = await call(ali, 'RequestBill', { table_id: 'T1', seating_id: 'S1' });
    expect(r.status).toBe(409);
    expect(r.error).toEqual({ code: 'TABLE_SEATING_CHANGED', details: { table_id: 'T1', seating_id: 'S1' } });
  });

  it('[02a §6.12] D32 retransmit: same command_id → same response, no new event', async () => {
    const ali = signIn('S_ALI');
    append(opened('T1', 'S1'), placed('O1', 'S1'));
    const first = await call(ali, 'RequestBill', { table_id: 'T1', seating_id: 'S1' }, { commandId: 'bill-once' });
    const before = eventCount();
    const again = await call(ali, 'RequestBill', { table_id: 'T1', seating_id: 'S1' }, { commandId: 'bill-once' });
    expect(again.status).toBe(200);
    expect(again.body).toEqual(first.body);
    expect(eventCount()).toBe(before);
  });

  it('[02a §6.12] scope (C8): my_floors outside the floor → 403 outside_scope; on the floor → passes', async () => {
    const zain = signIn('S_ZAIN');
    append(opened('T9', 'S9'), placed('O9', 'S9'), opened('T1', 'S1'), placed('O1', 'S1'));
    const out = await call(zain, 'RequestBill', { table_id: 'T9', seating_id: 'S9' });
    expect(out.status).toBe(403);
    expect(out.error).toEqual({ code: 'PERMISSION_DENIED', details: { reason: 'outside_scope', table_ids: ['T9'] } });
    expect(seating('S9').state).toBe('ORDERED');
    const ok = await call(zain, 'RequestBill', { table_id: 'T1', seating_id: 'S1' });
    expect(ok.status).toBe(200);
    expect(ok.result).toEqual({ requested: true });
  });

  it('[02a §6.12] scope (C8): own_tables → only the seating whose holder is the caller', async () => {
    const omar = signIn('S_OMAR');
    append(opened('T1', 'S1', 'S_ALI'), placed('O1', 'S1'), opened('T2', 'S2', 'S_OMAR'), placed('O2', 'S2'));
    const out = await call(omar, 'RequestBill', { table_id: 'T1', seating_id: 'S1' });
    expect(out.status).toBe(403);
    expect(out.error).toEqual({ code: 'PERMISSION_DENIED', details: { reason: 'outside_scope', table_ids: ['T1'] } });
    const ok = await call(omar, 'RequestBill', { table_id: 'T2', seating_id: 'S2' });
    expect(ok.status).toBe(200);
  });

  it('[02a §6.12] scope is checked last: a state error wins over outside_scope', async () => {
    const zain = signIn('S_ZAIN');
    append(opened('T9', 'S9'));
    const r = await call(zain, 'RequestBill', { table_id: 'T9', seating_id: 'S9' });
    expect(r.error?.code).toBe('TABLE_NO_ORDERS');
  });
});

// ------------------------------------------------------------------------------------------- CleanTable

describe('CleanTable (02a §6.13, §3.13)', () => {
  it('[02a #32 commands] BillClosed → NEEDS_CLEANING: RequestBill → 409 TABLE_NEEDS_CLEANING; Clean → TableCleaned cleaned, table FREE', async () => {
    const ali = signIn('S_ALI');
    append(opened('T1', 'S1'), placed('O1', 'S1'), billRequested('S1', 'T1'), billClosed('S1', 'T1'));
    expect(seating('S1').state).toBe('NEEDS_CLEANING');

    const bill = await call(ali, 'RequestBill', { table_id: 'T1', seating_id: 'S1' });
    expect(bill.status).toBe(409);
    expect(bill.error).toEqual({ code: 'TABLE_NEEDS_CLEANING', details: { table_id: 'T1' } });

    const clean = await call(ali, 'CleanTable', { table_id: 'T1', seating_id: 'S1' });
    expect(clean.status).toBe(200);
    expect(clean.result).toEqual({ reason: 'cleaned' });
    expect(clean.events).toEqual([
      {
        event_type: 'TableCleaned',
        stream_type: 'table',
        stream_id: 'T1',
        actor_id: 'S_ALI',
        device_id: ali.deviceId,
        payload: { seating_id: 'S1', table_ids: ['T1'], reason: 'cleaned', by_staff_id: 'S_ALI' },
      },
    ]);
    expect(seating('S1')).toMatchObject({ state: 'CLOSED', close_reason: 'cleaned' });
    expect(tableRows()).toEqual([]);
  });

  it('[05 row T-3 (5)] [02a #64] [05 #37d 02a half] reopen then CleanTable → 409 TABLE_HAS_OPEN_ORDERS (unchanged rule); RequestBill works again; the re-close → NEEDS_CLEANING, Clean passes', async () => {
    const ali = signIn('S_ALI');
    append(opened('T1', 'S1'), placed('O1', 'S1'), billRequested('S1', 'T1'), billClosed('S1', 'T1'));
    expect(seating('S1').state).toBe('NEEDS_CLEANING');
    append(ev('table', 'T1', 'SeatingReopened', { seating_id: 'S1', bill_id: 'B1' }));
    expect(seating('S1')).toMatchObject({ state: 'ORDERED', bill_requested_at: null });

    const before = eventCount();
    const clean = await call(ali, 'CleanTable', { table_id: 'T1', seating_id: 'S1' });
    expect(clean.status).toBe(409);
    expect(clean.error).toEqual({ code: 'TABLE_HAS_OPEN_ORDERS', details: { table_id: 'T1', order_count: 1 } });
    expect(eventCount()).toBe(before);

    const bill = await call(ali, 'RequestBill', { table_id: 'T1', seating_id: 'S1' });
    expect(bill.status).toBe(200);
    expect(seating('S1').state).toBe('BILL_REQUESTED');

    append(billClosed('S1', 'T1'));
    expect(seating('S1').state).toBe('NEEDS_CLEANING');
    expect((await call(ali, 'CleanTable', { table_id: 'T1', seating_id: 'S1' })).result).toEqual({ reason: 'cleaned' });
  });

  it('[02a #33] every order cancelled → SEATED → Clean gives left_without_order; a never-ordered SEATED table too', async () => {
    const ali = signIn('S_ALI');
    append(opened('T1', 'S1'), placed('O1', 'S1'), billRequested('S1', 'T1'), cancelled('O1'), opened('T2', 'S2'));
    expect(seating('S1').state).toBe('SEATED');

    const a = await call(ali, 'CleanTable', { table_id: 'T1', seating_id: 'S1' });
    expect(a.status).toBe(200);
    expect(a.result).toEqual({ reason: 'left_without_order' });
    expect(a.events.map((e) => e.payload.reason)).toEqual(['left_without_order']);
    expect(seating('S1')).toMatchObject({ state: 'CLOSED', close_reason: 'left_without_order' });

    const b = await call(ali, 'CleanTable', { table_id: 'T2', seating_id: 'S2' });
    expect(b.result).toEqual({ reason: 'left_without_order' });
    expect(tableRows()).toEqual([]);
  });

  it('[02a #34] live orders (ORDERED / FOOD_ON_TABLE / BILL_REQUESTED) → 409 TABLE_HAS_OPEN_ORDERS { table_id, order_count }', async () => {
    const ali = signIn('S_ALI');
    append(opened('T1', 'S1'), placed('O1', 'S1'), placed('O2', 'S1'), placed('O3', 'S1'), cancelled('O3'));
    expect(seating('S1').state).toBe('ORDERED');
    const ordered = await call(ali, 'CleanTable', { table_id: 'T1', seating_id: 'S1' });
    expect(ordered.status).toBe(409);
    expect(ordered.error).toEqual({ code: 'TABLE_HAS_OPEN_ORDERS', details: { table_id: 'T1', order_count: 2 } });

    append(foodServed('O1'), foodServed('O2'));
    expect(seating('S1').state).toBe('FOOD_ON_TABLE');
    expect((await call(ali, 'CleanTable', { table_id: 'T1', seating_id: 'S1' })).error?.code).toBe('TABLE_HAS_OPEN_ORDERS');

    append(billRequested('S1', 'T1'));
    expect(seating('S1').state).toBe('BILL_REQUESTED');
    const before = eventCount();
    const billed = await call(ali, 'CleanTable', { table_id: 'T1', seating_id: 'S1' });
    expect(billed.error).toEqual({ code: 'TABLE_HAS_OPEN_ORDERS', details: { table_id: 'T1', order_count: 2 } });
    expect(eventCount()).toBe(before);
    expect(seating('S1').state).toBe('BILL_REQUESTED');
  });

  it('[02a §6.13] stale seating_id and no seating → 409 TABLE_SEATING_CHANGED', async () => {
    const ali = signIn('S_ALI');
    append(opened('T1', 'S2'));
    const stale = await call(ali, 'CleanTable', { table_id: 'T1', seating_id: 'S1' });
    expect(stale.status).toBe(409);
    expect(stale.error).toEqual({ code: 'TABLE_SEATING_CHANGED', details: { table_id: 'T1', seating_id: 'S1' } });
    const none = await call(ali, 'CleanTable', { table_id: 'T2', seating_id: 'S1' });
    expect(none.status).toBe(409);
    expect(none.error).toEqual({ code: 'TABLE_SEATING_CHANGED', details: { table_id: 'T2', seating_id: 'S1' } });
    expect(seating('S2').state).toBe('SEATED');
  });

  it('[02a §6.13] D32 retransmit: same command_id → same response, no new event', async () => {
    const ali = signIn('S_ALI');
    append(opened('T1', 'S1'));
    const first = await call(ali, 'CleanTable', { table_id: 'T1', seating_id: 'S1' }, { commandId: 'clean-once' });
    expect(first.status).toBe(200);
    const before = eventCount();
    const again = await call(ali, 'CleanTable', { table_id: 'T1', seating_id: 'S1' }, { commandId: 'clean-once' });
    expect(again.status).toBe(200);
    expect(again.body).toEqual(first.body);
    expect(eventCount()).toBe(before);
  });

  it('[02a #44] queued Clean with an old seating_id after a new party sat → TABLE_SEATING_CHANGED, the new seating untouched', async () => {
    const ali = signIn('S_ALI');
    append(opened('T1', 'S1'), placed('O1', 'S1'), billClosed('S1', 'T1'), cleaned('S1', ['T1']), opened('T1', 'S2'));
    const before = eventCount();
    const r = await call(ali, 'CleanTable', { table_id: 'T1', seating_id: 'S1' }, { queuedAt: hub.clock.branchNow() - 5_000 });
    expect(r.status).toBe(409);
    expect(r.error).toEqual({ code: 'TABLE_SEATING_CHANGED', details: { table_id: 'T1', seating_id: 'S1' } });
    expect(eventCount()).toBe(before);
    expect(seating('S2').state).toBe('SEATED');
    expect(tableRows()).toEqual([{ table_id: 'T1', seating_id: 'S2' }]);
  });

  it('[02a #49] queued Clean for a seating already cleaned (table FREE) → TABLE_SEATING_CHANGED', async () => {
    const ali = signIn('S_ALI');
    append(opened('T1', 'S1'), placed('O1', 'S1'), billClosed('S1', 'T1'), cleaned('S1', ['T1']));
    const r = await call(ali, 'CleanTable', { table_id: 'T1', seating_id: 'S1' }, { queuedAt: hub.clock.branchNow() - 5_000 });
    expect(r.status).toBe(409);
    expect(r.error).toEqual({ code: 'TABLE_SEATING_CHANGED', details: { table_id: 'T1', seating_id: 'S1' } });
  });

  it('[02a §6.13] merged seating: TableCleaned on the primary with every table of the seating; called through a joined table', async () => {
    const ali = signIn('S_ALI');
    append(opened('T1', 'S1'));
    join('T2', 'S1');
    const r = await call(ali, 'CleanTable', { table_id: 'T2', seating_id: 'S1' });
    expect(r.status).toBe(200);
    expect(r.events.map((e) => [e.event_type, e.stream_id, e.payload.table_ids])).toEqual([['TableCleaned', 'T1', ['T1', 'T2']]]);
    expect(tableRows()).toEqual([]);
  });

  it('[02a §6.13] statements: 1 + 2 byDedupeKey + closeMany (nothing open → no AlertClosed)', async () => {
    const ali = signIn('S_ALI');
    append(opened('T1', 'S1'), placed('O1', 'S1'), billClosed('S1', 'T1'));
    const r = await call(ali, 'TestCleanTableCounted', { table_id: 'T1', seating_id: 'S1' });
    expect(r.status).toBe(200);
    expect(r.events.map((e) => e.event_type)).toEqual(['TableCleaned']);
    // 1 seating read + 1 unserved read (02a v1.1.13 TQ1-1) + 2 byDedupeKey; closeMany with nothing to close reads nothing
    expect(lastStatements).toBe(4);
  });
});

// ------------------------------------------------------------------------------------------- archived, queueable

describe('archived tables and the offline queue (02a §3.14, §8 P-1f)', () => {
  it('[02a #40 bill, clean] a seated table absent from the branch config: RequestBill and CleanTable work', async () => {
    const ali = signIn('S_ALI');
    append(opened('T7', 'S7'), placed('O7', 'S7'));
    expect(CONFIG.floors.some((f) => f.tables.some((t) => t.table_id === 'T7'))).toBe(false);
    const bill = await call(ali, 'RequestBill', { table_id: 'T7', seating_id: 'S7' });
    expect(bill.status).toBe(200);
    expect(bill.result).toEqual({ requested: true });
    append(billClosed('S7', 'T7'));
    const clean = await call(ali, 'CleanTable', { table_id: 'T7', seating_id: 'S7' });
    expect(clean.status).toBe(200);
    expect(clean.result).toEqual({ reason: 'cleaned' });
    expect(seating('S7').state).toBe('CLOSED');
  });

  it('[02a §6.12] an archived seated table has no floor: a my_floors caller is outside scope; own_tables holder passes', async () => {
    const zain = signIn('S_ZAIN');
    const omar = signIn('S_OMAR');
    append(opened('T7', 'S7', 'S_OMAR'), placed('O7', 'S7'));
    const out = await call(zain, 'RequestBill', { table_id: 'T7', seating_id: 'S7' });
    expect(out.error).toEqual({ code: 'PERMISSION_DENIED', details: { reason: 'outside_scope', table_ids: ['T7'] } });
    const ok = await call(omar, 'RequestBill', { table_id: 'T7', seating_id: 'S7' });
    expect(ok.status).toBe(200);
  });

  it('[02a #61] RequestBill and CleanTable are registered queueable; a call carrying X-Queued-At is accepted', async () => {
    expect(requestBillCommand.queueable).toBe(true);
    expect(cleanTableCommand.queueable).toBe(true);
    const registry = commandRegistry(hub.app);
    expect(registry.byPath('request-bill')?.queueable).toBe(true);
    expect(registry.byPath('clean-table')?.queueable).toBe(true);
    expect(registry.byPath('request-bill')?.permission).toBe('take-order');
    expect(registry.byPath('clean-table')?.permission).toBe('clean-table');

    const ali = signIn('S_ALI');
    append(opened('T1', 'S1'), placed('O1', 'S1'), opened('T2', 'S2'));
    const queuedAt = hub.clock.branchNow() - 5_000;
    const bill = await call(ali, 'RequestBill', { table_id: 'T1', seating_id: 'S1' }, { queuedAt });
    expect(bill.status).toBe(200);
    expect(bill.result).toEqual({ requested: true });
    const clean = await call(ali, 'CleanTable', { table_id: 'T2', seating_id: 'S2' }, { queuedAt });
    expect(clean.status).toBe(200);
    expect(clean.result).toEqual({ reason: 'left_without_order' });
  });

  it('[02a #85c] [02a #110] (v1.1.15 DN-19c, owner D7 Option 1) no command clears a sent ask: Undo is client-side only', () => {
    const registry = commandRegistry(hub.app);
    for (const path of ['cancel-bill-request', 'withdraw-bill-request', 'undo-bill-request', 'cancel-request-bill', 'clear-bill-request'])
      expect(registry.byPath(path), path).toBeUndefined();
    expect(registry.byPath('request-bill')?.queueable).toBe(true);
  });

  it('[02a §6.12] payload: seating_id is required (VALIDATION_FAILED)', async () => {
    const ali = signIn('S_ALI');
    append(opened('T1', 'S1'), placed('O1', 'S1'));
    const r = await call(ali, 'RequestBill', { table_id: 'T1' } as unknown as { table_id: string; seating_id: string });
    expect(r.status).toBe(400);
    expect(r.error?.code).toBe('VALIDATION_FAILED');
  });
});

// ------------------------------------------------------------------------------- handover left open by BillClosed

describe('CleanTable and a stale table_handover (02a §3.13, §3.9, §3.8, §6.13)', () => {
  async function post(who: Who, path: 'request-table-handover' | 'answer-request', command_type: string, payload: Record<string, unknown>) {
    commandSeq += 1;
    const res = await hub.app.inject({
      method: 'POST',
      url: `/commands/${path}`,
      headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken },
      payload: {
        command_id: `cmd-${commandSeq}`,
        tenant_id: 'tenant-a',
        branch_id: 'branch-1',
        command_type,
        payload,
        occurred_at: hub.clock.branchNow(),
        actor_id: who.staffId,
        device_id: who.deviceId,
      },
    });
    return res.json() as { data?: { result: { alert_id: string } }; error?: { code: string; details: Record<string, unknown> } };
  }

  it('[02a #13 clean] Clean closes a stale handover obsolete: accept after BillClosed is 409 and leaves it open; statements 1 + 2 byDedupeKey + closeMany bound', async () => {
    const ali = signIn('S_ALI');
    const sara = signIn('S_SARA');
    append(opened('T1', 'S1'), placed('O1', 'S1'));
    const raised = await post(ali, 'request-table-handover', 'RequestTableHandover', { table_id: 'T1', seating_id: 'S1', to_staff_id: 'S_SARA' });
    const alertId = raised.data!.result.alert_id;

    append(foodServed('O1'), billClosed('S1', 'T1'));
    expect(seating('S1').state).toBe('NEEDS_CLEANING');

    // the receiver's accept hits the stale defence (§3.8): 409, nothing written, the request stays open
    const before = eventCount();
    const accept = await post(sara, 'answer-request', 'AnswerRequest', { alert_id: alertId, decision: 'accept', method: 'session' });
    expect(accept.error).toMatchObject({ code: 'TABLE_HANDOVER_STALE', details: { table_id: 'T1', seating_id: 'S1' } });
    expect(eventCount()).toBe(before);
    const open = () => alerts.byDedupeKey(hub.deps.db, 'table_handover', 'table_handover:S1');
    expect(open()).toBe(alertId);

    const clean = await call(ali, 'TestCleanTableCounted', { table_id: 'T1', seating_id: 'S1' });
    expect(clean.status).toBe(200);
    expect(clean.result).toEqual({ reason: 'cleaned' });
    // TableCleaned, AlertClosed(obsolete), then 01d's request_result to the sender (AlertRaised + its AttemptSent)
    expect(clean.events.map((e) => e.event_type).slice(0, 2)).toEqual(['TableCleaned', 'AlertClosed']);
    expect(clean.events[0]!.payload).toMatchObject({ seating_id: 'S1', reason: 'cleaned' });
    expect(clean.events[1]).toMatchObject({ stream_type: 'table', stream_id: 'T1', payload: { alert_id: alertId, reason: 'obsolete', by_staff_id: 'S_ALI' } });
    const result = clean.events.find((e) => e.event_type === 'AlertRaised');
    expect(result?.payload).toMatchObject({ kind: 'request_result', target: { kind: 'person', staff_id: 'S_ALI' } });
    expect(result?.payload.values).toMatchObject({ request_alert_id: alertId, request_kind: 'table_handover', close_reason: 'obsolete', decision: null, by_staff_id: 'S_ALI' });
    expect(open()).toBeNull();
    // 1 seating read + 1 unserved read (02a v1.1.13 TQ1-1) + 2 byDedupeKey + closeMany's bound for a request closed
    // obsolete: its one alert read and raiseMany(request_result) = 1 dedupe + 5 fixed reads + R 0 (person route, no
    // extra read) + T 0 (this hub has no pager; 01d close.int.test counts T 1 for its fake pager: single close = 8)
    // → 1 + 1 + 2 + (1 + 1 + 5) = 11
    expect(lastStatements).toBe(11);
  });
});

// ------------------------------------------------------------------------------------------- 02a v1.1.13 (dine-in QA1)

/** a kitchen line of an order (SQL into 0013, lane rule 2: the order projection is 02b's) */
function kitchenLine(order_id: string, id: string, name: string, units: number, o: { served?: boolean; food?: boolean } = {}): void {
  hub.deps.db
    .prepare(
      `INSERT INTO order_lines (order_item_id, order_id, line_kind, name, sale_unit, quantity, units, line_total_minor, added_at, served_at, is_food)
       VALUES (?, ?, 'item', ?, 'piece', ?, ?, 100, ?, ?, ?)`,
    )
    .run(id, order_id, name, units, units, hub.clock.branchNow(), o.served === true ? hub.clock.branchNow() : null, o.food === false ? 0 : 1);
}
const locked = (table_id: string, seating_id: string, staff_id: string) => ev('table', table_id, 'TableLocked', { table_id, seating_id, staff_id });

describe('CleanTable — dine-in QA1 (02a v1.1.13 TQ1-1, TQ1-2)', () => {
  it('[02a v1.1.13 TQ1-1] D1-2: a paid table with food not served → 409 TABLE_HAS_UNSERVED { count, lines }; nothing written', async () => {
    const ali = signIn('S_ALI');
    append(opened('T1', 'S1'), placed('O1', 'S1'), placed('O2', 'S1'));
    kitchenLine('O1', 'O1-L1', 'Chicken Tikka', 1, { served: true });
    kitchenLine('O2', 'O2-L1', 'Seekh Kabab', 1);
    kitchenLine('O2', 'O2-L2', 'Roghni Naan', 2);
    append(billClosed('S1', 'T1'));
    expect(seating('S1').state).toBe('NEEDS_CLEANING');
    const before = eventCount();
    const r = await call(ali, 'CleanTable', { table_id: 'T1', seating_id: 'S1' });
    expect(r.status).toBe(409);
    expect(r.error).toEqual({
      code: 'TABLE_HAS_UNSERVED',
      details: {
        table_id: 'T1',
        count: 3,
        lines: [
          { order_item_id: 'O2-L1', name: 'Seekh Kabab', units: 1 },
          { order_item_id: 'O2-L2', name: 'Roghni Naan', units: 2 },
        ],
      },
    });
    expect(eventCount()).toBe(before);
    expect(seating('S1').state).toBe('NEEDS_CLEANING');
  });

  // ⚠️ 02a v1.1.18 DN-49 (QA12-1 (4)): v1.1.13's force path (clean + close the lines ItemServed estimated) is removed
  it('[02a v1.1.18 DN-49] a caller with force-release-table-lock is warned too: no unserved_ok → 409 TABLE_HAS_UNSERVED, nothing written', async () => {
    const lead = signIn('S_LEAD');
    append(opened('T1', 'S1'), placed('O2', 'S1'));
    kitchenLine('O2', 'O2-L1', 'Seekh Kabab', 1);
    append(billClosed('S1', 'T1'));
    const before = eventCount();
    const r = await call(lead, 'CleanTable', { table_id: 'T1', seating_id: 'S1' });
    expect(r.status).toBe(409);
    expect(r.error?.code).toBe('TABLE_HAS_UNSERVED');
    expect(eventCount()).toBe(before);
  });

  it('[02a v1.1.18 DN-49] Clean anyway (unserved_ok) — any clean-table holder: the table is cleaned, the unserved lines are NOT closed (they stay on the Pass)', async () => {
    const ali = signIn('S_ALI');
    append(opened('T1', 'S1'), placed('O2', 'S1'));
    kitchenLine('O2', 'O2-L1', 'Seekh Kabab', 1);
    kitchenLine('O2', 'O2-L2', 'Roghni Naan', 2);
    append(billClosed('S1', 'T1'));
    const r = await call(ali, 'CleanTable', { table_id: 'T1', seating_id: 'S1', unserved_ok: true });
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    expect(r.result).toEqual({ reason: 'cleaned' });
    expect(r.events.map((e) => [e.event_type, e.stream_id])).toEqual([['TableCleaned', 'T1']]);
    expect(seating('S1')).toMatchObject({ state: 'CLOSED', close_reason: 'cleaned' });
    const lines = hub.deps.db.prepare("SELECT order_item_id, served_at FROM order_lines WHERE order_id = 'O2' ORDER BY order_item_id").all();
    expect(lines).toEqual([
      { order_item_id: 'O2-L1', served_at: null },
      { order_item_id: 'O2-L2', served_at: null },
    ]);
  });

  it('[02a v1.1.18 DN-49] unserved_ok on a table with nothing unserved / a SEATED table: as before; unserved_ok is optional and boolean-true only', async () => {
    const ali = signIn('S_ALI');
    append(opened('T1', 'S1'), placed('O1', 'S1'));
    kitchenLine('O1', 'O1-L1', 'Chicken Tikka', 1, { served: true });
    append(billClosed('S1', 'T1'));
    expect((await call(ali, 'CleanTable', { table_id: 'T1', seating_id: 'S1', unserved_ok: true })).result).toEqual({ reason: 'cleaned' });
    append(opened('T2', 'S2'));
    expect((await call(ali, 'CleanTable', { table_id: 'T2', seating_id: 'S2', unserved_ok: true })).result).toEqual({ reason: 'left_without_order' });
    append(opened('T3', 'S3'));
    expect((await call(ali, 'CleanTable', { table_id: 'T3', seating_id: 'S3', unserved_ok: 'yes' })).status).toBe(400);
  });

  // ⚠️ 02a v1.1.15 DN-21 (P-2; owner 2026-12-04, GAPS DN-G24): an unserved line is a FOOD line only
  it('[02a #112] [02a v1.1.15 DN-21] a paid seating whose only unserved line is a drink → unserved_count 0, food_pending false, CleanTable allowed without force', async () => {
    const ali = signIn('S_ALI');
    append(opened('T1', 'S1'), placed('O1', 'S1'));
    kitchenLine('O1', 'O1-L1', 'Chicken Tikka', 1, { served: true });
    kitchenLine('O1', 'O1-L2', 'Soft drink', 4, { food: false });
    append(billClosed('S1', 'T1'));
    expect(seating('S1').state).toBe('NEEDS_CLEANING');
    const map = await hub.app.inject({ method: 'GET', url: '/queries/table-map', headers: { authorization: `Bearer ${ali.token}`, 'x-session-token': ali.sessionToken } });
    expect(map.statusCode, map.body).toBe(200);
    const tile = (map.json() as { data: { floors: Array<{ zones: Array<{ tables: Array<{ table_id: string; unserved_count: number; food_pending: boolean }> }> }> } }).data.floors
      .flatMap((f) => f.zones.flatMap((z) => z.tables))
      .find((x) => x.table_id === 'T1')!;
    expect([tile.unserved_count, tile.food_pending]).toEqual([0, false]);
    const r = await call(ali, 'CleanTable', { table_id: 'T1', seating_id: 'S1' });
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    expect(r.result).toEqual({ reason: 'cleaned' });
    expect(r.events.map((e) => e.event_type)).toEqual(['TableCleaned']);
  });

  it('[02a v1.1.13 TQ1-1] every item served (or the table never ordered food) → Clean as before', async () => {
    const ali = signIn('S_ALI');
    append(opened('T1', 'S1'), placed('O1', 'S1'));
    kitchenLine('O1', 'O1-L1', 'Chicken Tikka', 2, { served: true });
    append(billClosed('S1', 'T1'));
    expect((await call(ali, 'CleanTable', { table_id: 'T1', seating_id: 'S1' })).result).toEqual({ reason: 'cleaned' });
  });

  it('[02a v1.1.13 TQ1-2] D1-8: another waiter\'s seated, locked table → 409 TABLE_NOT_YOURS; the holder and a force-release-table-lock caller clean it', async () => {
    const sara = signIn('S_SARA');
    const ali = signIn('S_ALI');
    const lead = signIn('S_LEAD');
    append(opened('T1', 'S1', 'S_ALI'), locked('T1', 'S1', 'S_ALI'), opened('T2', 'S2', 'S_ALI'));
    const r = await call(sara, 'CleanTable', { table_id: 'T1', seating_id: 'S1' });
    expect(r.status).toBe(409);
    expect(r.error).toEqual({ code: 'TABLE_NOT_YOURS', details: { table_id: 'T1', holder_staff_id: 'S_ALI', locked_by_staff_id: 'S_ALI' } });
    expect(seating('S1').state).toBe('SEATED');
    // unlocked but held by Ali: still not Sara's
    expect((await call(sara, 'CleanTable', { table_id: 'T2', seating_id: 'S2' })).error?.code).toBe('TABLE_NOT_YOURS');
    // the holder cleans his own; a manager with the force grant cleans another's
    expect((await call(ali, 'CleanTable', { table_id: 'T2', seating_id: 'S2' })).result).toEqual({ reason: 'left_without_order' });
    expect((await call(lead, 'CleanTable', { table_id: 'T1', seating_id: 'S1' })).result).toEqual({ reason: 'left_without_order' });
  });
});
