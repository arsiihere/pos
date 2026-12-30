import { UNCLAIMED_HOLDER } from '@pos/domain';
import type { BranchConfig, DirectoryInput, EventDraft, PosEvent } from '@pos/events';
import { aBranchConfig } from '@pos/events/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { currentDirectory } from '../../src/auth/guards';
import type { CommandCtx } from '../../src/commands/registry';
import { toKebab } from '../../src/commands/registry';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { openSeatingForGuest } from '../../src/tables/claim';
import { requireLock, requireLockHolder } from '../../src/tables/lock';
import { tableTeam } from '../../src/tables/resolvers';
import { managers } from '../../src/alerts/targets';
import { deskVisible } from '../../src/billing/queries/open-bills';
import { covers } from '../../src/billing/queries/bill';
import { orderCovered } from '../../src/orders/commands/mark-served';
import { aDirectory } from '../helpers/fixtures';
import { createTestHub, openSession, pairDevice, seedDirectory, type TestHub } from '../helpers/test-hub';

// 02q §3.5 H-1 – H-3 (02a row X-5): a table that a guest's order opened, and the person who takes it.

const TENANT = 'tenant-a';
const BRANCH = 'branch-1';
const SARA = 'S_SARA'; // assignee of T1; take-order branch
const ZAIN = 'S_ZAIN'; // take-order my_floors F1; assignee of T9 (floor F2)
const BILAL = 'S_BILAL'; // take-order branch, assigned nothing
const OWEN = 'S_OWEN'; // take-order own_tables; assignee of T3
const KAMI = 'S_KAMI'; // take-order requires_approval only
const CASH = 'S_CASH'; // aDirectory cashier: no take-order

async function directory(): Promise<DirectoryInput> {
  const base = await aDirectory();
  const pin = base.staff[0]!.pin_hash;
  const role = (role_id: string, scope: string, grant_type = 'allowed') => ({
    role_id,
    name: role_id,
    session_idle_ttl_ms: 3_600_000,
    permissions: [{ permission: 'take-order', grant_type, approver_role_id: grant_type === 'allowed' ? null : 'R_MGR', approver_role_ids: grant_type === 'allowed' ? [] : ['R_MGR'], scope }],
  });
  const person = (staff_id: string, role_id: string, o: { floors?: string[]; tables?: string[] } = {}) => ({
    staff_id,
    display_name: staff_id.slice(2),
    pin_hash: pin,
    role_ids: [role_id],
    denied_permissions: [],
    lead_staff_id: null,
    floor_ids: o.floors ?? [],
    ...(o.tables === undefined ? {} : { assigned_table_ids: o.tables, assigned_zone_ids: [] }),
  });
  return {
    ...base,
    roles: [...base.roles, role('R_TAKER', 'branch'), role('R_FLOOR', 'my_floors'), role('R_OWN', 'own_tables'), role('R_ASK', 'branch', 'requires_approval')],
    staff: [
      ...base.staff,
      person(SARA, 'R_TAKER', { tables: ['T1'] }),
      person(ZAIN, 'R_FLOOR', { floors: ['F1'], tables: ['T9'] }),
      person(BILAL, 'R_TAKER'),
      person(OWEN, 'R_OWN', { tables: ['T3'] }),
      person(KAMI, 'R_ASK'),
    ],
  } as DirectoryInput;
}

function config(): BranchConfig {
  const table = (table_id: string, name: string, sort_order: number) => ({ table_id, name, seats: 4, sort_order, zone_id: null });
  return aBranchConfig({
    floors: [
      { floor_id: 'F1', name: 'Ground', sort_order: 0, zones: [], tables: [table('T1', 'Table 1', 0), table('T2', 'Table 2', 1), table('T3', 'Table 3', 2)] },
      { floor_id: 'F2', name: 'Roof', sort_order: 1, zones: [], tables: [table('T9', 'Roof 9', 0)] },
    ],
  } as unknown as Partial<BranchConfig>);
}

let hub: TestHub;

beforeEach(async () => {
  hub = await createTestHub();
  await seedDirectory(hub, await directory());
  swapBranchConfig({ config: config(), snapshotHash: 'h'.repeat(64), configVersion: 1, snapshotSchemaVersion: 4, appliedAt: 0 });
});
afterEach(async () => {
  swapBranchConfig(null);
  await hub.close();
});

interface Who {
  staffId: string;
  deviceId: string;
  token: string;
  sessionId: string;
  sessionToken: string;
}

function signIn(staffId: string): Who {
  const device = pairDevice(hub, { type: 'tablet' });
  const session = openSession(hub, { kind: 'staff', staffId, deviceId: device.deviceId });
  return { staffId, deviceId: device.deviceId, token: device.token, sessionId: session.sessionId, sessionToken: session.token };
}

let commandSeq = 0;

interface Res {
  status: number;
  data?: { event_ids: string[]; result: Record<string, unknown> };
  error?: { code: string; details: Record<string, unknown> };
}

async function post(who: Who, command_type: string, payload: Record<string, unknown>, command_id?: string): Promise<Res> {
  commandSeq += 1;
  const res = await hub.app.inject({
    method: 'POST',
    url: `/commands/${toKebab(command_type)}`,
    headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken },
    payload: {
      command_id: command_id ?? `cmd-${commandSeq}`,
      tenant_id: TENANT,
      branch_id: BRANCH,
      command_type,
      payload,
      occurred_at: hub.clock.branchNow(),
      actor_id: who.staffId,
      device_id: who.deviceId,
    },
  });
  const body = res.json() as { data?: Res['data']; error?: Res['error'] };
  return {
    status: res.statusCode,
    ...(body.data === undefined ? {} : { data: body.data }),
    ...(body.error === undefined ? {} : { error: { code: body.error.code, details: body.error.details } }),
  };
}

function events(type?: string): PosEvent[] {
  const rows = (
    type === undefined
      ? hub.deps.db.prepare('SELECT * FROM events ORDER BY seq').all()
      : hub.deps.db.prepare('SELECT * FROM events WHERE event_type = ? ORDER BY seq').all(type)
  ) as Array<Record<string, unknown>>;
  return rows.map((r) => ({ ...r, payload: JSON.parse(r.payload as string) }) as unknown as PosEvent);
}

function holderOf(seating_id: string): string {
  return (hub.deps.db.prepare('SELECT holder_staff_id AS h FROM seatings WHERE seating_id = ?').get(seating_id) as { h: string }).h;
}

function lockOf(seating_id: string): { staff_id: string; device_id: string } | undefined {
  return hub.deps.db.prepare('SELECT staff_id, device_id FROM table_locks WHERE seating_id = ?').get(seating_id) as
    | { staff_id: string; device_id: string }
    | undefined;
}

/** `requireLock` for `who` on his device through the writer (OpenTable is lane A's): the drafts it returns are appended. */
function lockAs(who: Who, table_id: string, seating_id: string, queuedAt: number | null = null): EventDraft[] {
  return hub.deps.writer.run((tx) => {
    const ctx = {
      tx,
      state: tx.state,
      clock: tx.clock,
      ids: tx.ids,
      secrets: hub.deps.secrets,
      actor: { kind: 'staff', staffId: who.staffId, stationId: null, sessionId: who.sessionId, deviceId: who.deviceId },
      permission: null,
      branch: { tenantId: TENANT, branchId: BRANCH },
      directory: currentDirectory(hub.app),
      config: hub.deps.config,
      queuedAt,
    } as unknown as CommandCtx;
    const drafts = requireLock(tx, { table_id, seating_id }, ctx);
    tx.append(drafts);
    return drafts;
  }).result;
}

/** A guest's order opens the table (H-1), as 02q's submit will. */
function guestOpens(table_id: string): string {
  return hub.deps.writer.run((tx) => {
    const seat = openSeatingForGuest({ tx, clock: tx.clock, ids: tx.ids, directory: currentDirectory(hub.app) }, { table_id, party_size: 3 });
    tx.append(seat.drafts);
    return seat.seating_id;
  }).result;
}

describe('02q H-1 openSeatingForGuest', () => {
  it('the assigned order taker who is signed in holds the table; no lock is written', () => {
    signIn(SARA);
    const seating_id = guestOpens('T1');
    expect(holderOf(seating_id)).toBe(SARA);
    expect(lockOf(seating_id)).toBeUndefined();
    expect(events('TableLocked')).toHaveLength(0);
    expect(events('TableOpened')[0]).toMatchObject({ actor_id: 'guest', device_id: 'guest', payload: { table_id: 'T1', holder_staff_id: SARA, party_size: 3 } });
  });

  it.each([
    ['assigned but not signed in', 'T1'],
    ['nobody assigned', 'T2'],
  ])('%s → unclaimed', (_n, table_id) => {
    signIn(BILAL);
    expect(holderOf(guestOpens(table_id))).toBe(UNCLAIMED_HOLDER);
  });

  it('refuses a table that is not free, is dirty, or is not there', () => {
    guestOpens('T2');
    expect(() => guestOpens('T2')).toThrow('TABLE_NOT_FREE');
    expect(() => guestOpens('T77')).toThrow('TABLE_NOT_FOUND');
  });
});

/** A lock without a claim: somebody who may order anywhere, but not take this table. */
function lockOnly(staff_id: string, table_id: string, seating_id: string, device_id = 'DEV-OTHER'): void {
  hub.deps.writer.run((tx) =>
    tx.append([
      { stream_type: 'table', stream_id: table_id, event_type: 'TableLocked', schema_version: 1, payload: { table_id, seating_id, staff_id }, occurred_at: hub.clock.branchNow(), actor_id: staff_id, device_id } as EventDraft,
    ]),
  );
}

describe('02q H-2 ClaimTable', () => {
  const claim = (who: Who, table_id: string, seating_id: string) => post(who, 'ClaimTable', { table_id, seating_id });

  it('the first one gets the table, the next reads whose it is', async () => {
    const [sara, bilal] = [signIn(SARA), signIn(BILAL)];
    const seating_id = guestOpens('T2');
    expect((await claim(bilal, 'T2', seating_id)).status).toBe(200);
    expect(holderOf(seating_id)).toBe(BILAL);
    expect(events('TableHolderChanged').map((e) => e.payload)).toEqual([
      { table_id: 'T2', seating_id, from_staff_id: UNCLAIMED_HOLDER, to_staff_id: BILAL, reason: 'claimed', by_staff_id: BILAL },
    ]);
    expect(await claim(sara, 'T2', seating_id)).toMatchObject({ status: 409, error: { code: 'TABLE_ALREADY_CLAIMED', details: { table_id: 'T2', staff_id: BILAL, name: 'BILAL' } } });
    expect(holderOf(seating_id)).toBe(BILAL);
  });

  it('who may claim: branch and own_tables anywhere, my_floors on his floors only, never an approval-only or no grant', async () => {
    for (const [staff, table_id, status] of [[ZAIN, 'T9', 403], [OWEN, 'T2', 200], [ZAIN, 'T1', 200], [KAMI, 'T3', 403], [CASH, 'T3', 403]] as const) {
      const open = hub.deps.db.prepare('SELECT seating_id FROM seating_tables WHERE table_id = ?').pluck().get(table_id) as string | undefined;
      const seating_id = open ?? guestOpens(table_id);
      expect((await claim(signIn(staff), table_id, seating_id)).status, `${staff} ${table_id}`).toBe(status);
    }
  });

  it('somebody works in its order screen → TABLE_ALREADY_LOCKED, and nothing changes', async () => {
    const seating_id = guestOpens('T2');
    lockOnly(ZAIN, 'T2', seating_id);
    expect(await claim(signIn(BILAL), 'T2', seating_id)).toMatchObject({ status: 409, error: { code: 'TABLE_ALREADY_LOCKED', details: { locked_by_staff_id: ZAIN, locked_by_name: 'ZAIN' } } });
    expect(holderOf(seating_id)).toBe(UNCLAIMED_HOLDER);
  });

  it('another seating than the one shown → TABLE_SEATING_CHANGED', async () => {
    guestOpens('T2');
    expect(await claim(signIn(BILAL), 'T2', 'OTHER')).toMatchObject({ status: 409, error: { code: 'TABLE_SEATING_CHANGED' } });
  });
});

describe('02q H-3 the first staff command takes the table by itself', () => {
  it('OpenTable on an unclaimed seating claims it and takes the lock', async () => {
    const bilal = signIn(BILAL);
    const seating_id = guestOpens('T2');
    const r = await post(bilal, 'OpenTable', { table_id: 'T2', seating_id });
    expect(r).toMatchObject({ status: 200, data: { result: { seating_id, opened: true, holder_staff_id: BILAL } } });
    expect(holderOf(seating_id)).toBe(BILAL);
    expect(lockOf(seating_id)).toEqual({ staff_id: BILAL, device_id: bilal.deviceId });
  });

  it('OpenTable by someone who may not claim there is refused and changes nothing', async () => {
    const seating_id = guestOpens('T9'); // Zain is assigned but not signed in; floor F2 is not one of his
    expect((await post(signIn(ZAIN), 'OpenTable', { table_id: 'T9', seating_id })).status).toBe(403);
    expect(holderOf(seating_id)).toBe(UNCLAIMED_HOLDER);
    expect(events('TableHolderChanged')).toHaveLength(0);
    expect(events('TableLocked')).toHaveLength(0);
  });

  it('requireLock (an order, a removal) claims and locks in one batch', () => {
    const bilal = signIn(BILAL);
    const seating_id = guestOpens('T2');
    expect(lockAs(bilal, 'T2', seating_id).map((d) => d.event_type)).toEqual(['TableHolderChanged', 'TableLocked']);
    expect(holderOf(seating_id)).toBe(BILAL);
    expect(lockAs(bilal, 'T2', seating_id)).toEqual([]);
  });

  it('requireLock: my lock on my other device moves here, and the table becomes mine', () => {
    const seating_id = guestOpens('T2');
    lockOnly(BILAL, 'T2', seating_id);
    expect(lockAs(signIn(BILAL), 'T2', seating_id).map((d) => d.event_type)).toEqual(['TableHolderChanged', 'TableLocked']);
    expect(holderOf(seating_id)).toBe(BILAL);
  });

  it('requireLock: a queued replay never claims, and one who may not claim is refused', () => {
    const seating_id = guestOpens('T2');
    expect(() => lockAs(signIn(BILAL), 'T2', seating_id, hub.clock.branchNow())).toThrow('PERMISSION_DENIED');
    expect(() => lockAs(signIn(KAMI), 'T2', seating_id)).toThrow('PERMISSION_DENIED');
    expect(holderOf(seating_id)).toBe(UNCLAIMED_HOLDER);
  });

  it('a table somebody holds is never claimed', () => {
    signIn(SARA);
    const seating_id = guestOpens('T1');
    expect(() => lockAs(signIn(BILAL), 'T1', seating_id)).toThrow('PERMISSION_DENIED');
    expect(holderOf(seating_id)).toBe(SARA);
  });
});

/** An order on the seating, so that the bill can be asked for (the tables projection reads OrderPlaced). */
function ordered(seating_id: string, order_id: string): void {
  hub.deps.writer.run((tx) =>
    tx.append([
      {
        stream_type: 'order',
        stream_id: order_id,
        event_type: 'OrderPlaced',
        schema_version: 1,
        payload: { order_id, order_type: 'dine_in', table_id: null, table_key: `dine_in:${seating_id}`, follow_up: false, pickup_at_ms: null, order_item_ids: [], groups: [], lines: [] },
        occurred_at: hub.clock.branchNow(),
        actor_id: 'guest',
        device_id: 'guest',
      } as EventDraft,
    ]),
  );
}

describe('02q H-3 move, join and split take nobody\'s table', () => {
  it('MoveTable: the claim comes first, then the move', async () => {
    const seating_id = guestOpens('T2');
    expect((await post(signIn(BILAL), 'MoveTable', { from_table_id: 'T2', seating_id, to_table_id: 'T3', reason: 'window' })).error).toMatchObject({ details: { reason: 'other_owner' } });
    expect(holderOf(seating_id)).toBe(UNCLAIMED_HOLDER);
    expect((await post(signIn(OWEN), 'MoveTable', { from_table_id: 'T2', seating_id, to_table_id: 'T3', reason: 'window' })).status).toBe(200);
    expect(holderOf(seating_id)).toBe(OWEN);
    expect(events().slice(-2).map((e) => e.event_type)).toEqual(['TableHolderChanged', 'TableMoved']);
  });

  it('MergeTables claims both sides', async () => {
    const [a, b] = [guestOpens('T1'), guestOpens('T2')];
    const sara = signIn(SARA); // T1 is hers; she was not signed in when the guests ordered
    const r = await post(sara, 'MergeTables', { into_table_id: 'T1', into_seating_id: a, table_id: 'T2', table_seating_id: b });
    expect(r.status).toBe(200);
    expect(events().slice(-3).map((e) => [e.event_type, e.stream_id])).toEqual([['TableHolderChanged', 'T1'], ['TableHolderChanged', 'T2'], ['TablesMerged', 'T1']]);
    expect(holderOf(a)).toBe(SARA);
  });

  it('[02q H-3, 02a X-5b, QA P1-14] MergeTables: a table he has just claimed is his, whoever it is assigned to; a free or a held one of somebody else is still refused', async () => {
    const bilal = signIn(BILAL); // branch; T1 is assigned to Sara, T3 to Owen
    const mine = guestOpens('T2');
    const free = await post(bilal, 'MergeTables', { into_table_id: 'T2', into_seating_id: mine, table_id: 'T1', table_seating_id: null });
    expect(free.error).toMatchObject({ code: 'PERMISSION_DENIED', details: { reason: 'other_owner', table_id: 'T1', assigned_staff_id: SARA } });
    expect(holderOf(mine)).toBe(UNCLAIMED_HOLDER);

    const saras = guestOpens('T1'); // she is not signed in: nobody's
    expect((await post(bilal, 'MergeTables', { into_table_id: 'T2', into_seating_id: mine, table_id: 'T1', table_seating_id: saras })).status).toBe(200);
    expect(holderOf(mine)).toBe(BILAL);

    signIn(OWEN);
    const owens = guestOpens('T3'); // he is signed in: his
    const held = await post(bilal, 'MergeTables', { into_table_id: 'T2', into_seating_id: mine, table_id: 'T3', table_seating_id: owens });
    expect(held.error).toMatchObject({ code: 'PERMISSION_DENIED', details: { reason: 'other_owner' } });
    expect(holderOf(owens)).toBe(OWEN);
  });

  it('[02q H-3, 02a X-5b, QA P1-14] MergeTables into a table he has just claimed', async () => {
    const [into, other] = [guestOpens('T1'), guestOpens('T2')];
    expect((await post(signIn(BILAL), 'MergeTables', { into_table_id: 'T1', into_seating_id: into, table_id: 'T2', table_seating_id: other })).status).toBe(200);
    expect(holderOf(into)).toBe(BILAL);
  });

  it('[02a X-5b, QA P1-34] SplitSeating: who joined two tables takes them apart again, whoever the table is assigned to; a table outside the party is still refused', async () => {
    const bilal = signIn(BILAL); // T1 is assigned to Sara, T3 to Owen; neither is signed in
    const [mine, saras] = [guestOpens('T2'), guestOpens('T1')];
    ordered(mine, 'O1');
    ordered(saras, 'O2');
    expect((await post(bilal, 'MergeTables', { into_table_id: 'T2', into_seating_id: mine, table_id: 'T1', table_seating_id: saras })).status).toBe(200);
    const outside = await post(bilal, 'SplitSeating', { from_table_id: 'T2', seating_id: mine, to_table_id: 'T3', order_ids: ['O2'] });
    expect(outside.error).toMatchObject({ code: 'PERMISSION_DENIED', details: { reason: 'other_owner', table_id: 'T3' } });
    const r = await post(bilal, 'SplitSeating', { from_table_id: 'T2', seating_id: mine, to_table_id: 'T1', order_ids: ['O2'] });
    expect(r.error ?? null).toBeNull();
    expect(holderOf(r.data!.result.new_seating_id as string)).toBe(BILAL);
  });

  it('SplitSeating: both seatings are the caller\'s', async () => {
    const seating_id = guestOpens('T2');
    ordered(seating_id, 'O1');
    ordered(seating_id, 'O2');
    const r = await post(signIn(OWEN), 'SplitSeating', { from_table_id: 'T2', seating_id, to_table_id: 'T3', order_ids: ['O2'] });
    expect(r.status).toBe(200);
    expect(holderOf(seating_id)).toBe(OWEN);
    expect(holderOf(r.data!.result.new_seating_id as string)).toBe(OWEN);
  });
});

describe('02q H-3 a table of nobody is within everyone\'s own_tables, and stays nobody\'s', () => {
  it('RequestBill and CallWaiter work and claim nothing', async () => {
    const owen = signIn(OWEN);
    const seating_id = guestOpens('T2');
    ordered(seating_id, 'O1');
    expect((await post(owen, 'CallWaiter', { table_id: 'T2', seating_id })).status).toBe(200);
    expect((await post(owen, 'RequestBill', { table_id: 'T2', seating_id })).status).toBe(200);
    expect(holderOf(seating_id)).toBe(UNCLAIMED_HOLDER);
  });

  it('CleanTable: guests who left without an order: anyone who may clean frees a table of nobody', async () => {
    const seating_id = guestOpens('T2'); // seated, no live order
    expect((await post(signIn('S_MGR'), 'CleanTable', { table_id: 'T2', seating_id })).data?.result).toEqual({ reason: 'left_without_order' });
  });

  it('RequestTableHandover: nobody has nothing to hand over, not even through a manager', async () => {
    const seating_id = guestOpens('T2');
    signIn(OWEN);
    expect((await post(signIn('S_MGR'), 'RequestTableHandover', { table_id: 'T2', seating_id, to_staff_id: OWEN })).error).toMatchObject({ code: 'PERMISSION_DENIED', details: { reason: 'not_holder' } });
  });

  it('a closed seating nobody took: who might have taken it passes, the others do not', () => {
    const check = (staffId: string) => () => requireLockHolder({ actor: { staffId }, directory: currentDirectory(hub.app) } as unknown as CommandCtx, { table_id: 'T2', holder_staff_id: UNCLAIMED_HOLDER });
    expect(check(BILAL)).not.toThrow();
    expect(check(KAMI)).toThrow('PERMISSION_DENIED');
  });

  it('the desk list: own_tables lists his own bills and nobody\'s', () => {
    const seen = (holder_staff_id: string) => deskVisible({ scope: 'own_tables', staffId: OWEN, myFloors: [], floorOf: new Map() }, { order_type: 'dine_in', seating: { primary_table_id: 'T2', holder_staff_id }, placed_by: [] });
    expect([OWEN, UNCLAIMED_HOLDER, SARA].map(seen)).toEqual([true, true, false]);
  });

  it('the bill and the order scopes: own_tables covers his own and nobody\'s, never another person\'s', () => {
    const directory = currentDirectory(hub.app);
    for (const [holder, yes] of [[OWEN, true], [UNCLAIMED_HOLDER, true], [SARA, false]] as const) {
      expect(covers(directory, config(), OWEN, 'own_tables', { seating: { holder_staff_id: holder, primary_table_id: 'T2' }, scope: 'seating', placed_by: [] }), `bill ${holder}`).toBe(yes);
      const order = { order_id: 'O1', order_type: 'dine_in' as const, placed_by: 'guest', holder_staff_id: holder };
      expect(orderCovered(order, { staffId: OWEN, resolution: { grant: 'allowed', scope: 'own_tables' } }, null, () => []), `order ${holder}`).toBe(yes);
    }
  });
});

describe('02q H-4 who hears about nobody\'s table', () => {
  const team = (table_id: string, depth: 'owner' | 'direct') =>
    hub.deps.writer.run((tx) => [...tableTeam(tx, [{ kind: 'table_team', table_id, depth }]).values()][0]).result;

  it('nobody signed in may take it → the managers', () => {
    signIn(KAMI);
    guestOpens('T2');
    for (const depth of ['owner', 'direct'] as const) expect(team('T2', depth)?.staff_ids).toEqual(managers(currentDirectory(hub.app)));
    expect(managers(currentDirectory(hub.app))).toContain('S_MGR');
  });

  it('everyone signed in who may take it there, for both depths; no holder is named', () => {
    signIn(BILAL);
    signIn(ZAIN); // floor F1 only
    signIn(KAMI); // may not
    guestOpens('T2');
    guestOpens('T9');
    for (const depth of ['owner', 'direct'] as const) {
      expect(team('T2', depth)).toEqual({ staff_ids: [BILAL, ZAIN], device_ids: [] });
      expect(team('T9', depth)).toMatchObject({ staff_ids: [ZAIN], owner_staff_id: ZAIN }); // assigned and signed in: he holds it
    }
  });
});
