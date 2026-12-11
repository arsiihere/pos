import type { DirectoryInput } from '@pos/events';
import { aBranchConfig } from '@pos/events/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { aDirectory } from '../helpers/fixtures';
import { createTestHub, openSession, pairDevice, seedDirectory, type TestHub } from '../helpers/test-hub';
import { readOnlyDb } from '../../src/engine-host/read-only-tx';
import { tableLocksTick } from '../../src/tables/tick';
import { ORDERING_SILENT_MS } from '../../src/tables/ordering';

// ⚠️ 02a v1.1.25 DN-78 (QA17-7, lead ruling 9 Dec): "<name> ordering" before the first send — MarkTableOrdering, the
// table-map's `ordering` on a FREE tile, its ends (left, a send / seat, silent through the table_locks tick), never a block.

let hub: TestHub;

type Grant = 'allowed' | 'requires_approval';

function grant(permission: string, grant_type: Grant, scope: 'branch' | 'my_floors' = 'branch') {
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
  const takeOrder = grant('take-order', 'allowed');
  const person = (staff_id: string, display_name: string, role_id: string, floor_ids: string[] = []) => ({
    staff_id,
    display_name,
    pin_hash: pin,
    role_ids: [role_id],
    denied_permissions: [],
    lead_staff_id: null,
    floor_ids,
  });
  return {
    ...base,
    roles: [
      ...base.roles,
      { role_id: 'R_TAKER', name: 'Taker', session_idle_ttl_ms: 3_600_000, permissions: [takeOrder] },
      { role_id: 'R_FORCE', name: 'Force', session_idle_ttl_ms: 3_600_000, permissions: [grant('force-release-table-lock', 'allowed')] },
      {
        role_id: 'R_FORCE_FLOOR',
        name: 'Force on my floors',
        session_idle_ttl_ms: 3_600_000,
        permissions: [grant('force-release-table-lock', 'allowed', 'my_floors')],
      },
      {
        role_id: 'R_FORCE_APPROVAL',
        name: 'Force with approval',
        session_idle_ttl_ms: 3_600_000,
        permissions: [grant('force-release-table-lock', 'requires_approval')],
      },
    ],
    staff: [
      ...base.staff,
      person('S_ALI', 'Ali', 'R_TAKER'),
      person('S_BILAL', 'Bilal', 'R_TAKER'),
      person('S_NOOR', 'Noor', 'R_TAKER'),
      person('S_MGR', 'Manager', 'R_FORCE'),
      person('S_FMGR', 'Floor manager', 'R_FORCE_FLOOR', ['F1']),
      person('S_AMGR', 'Approval manager', 'R_FORCE_APPROVAL'),
    ],
  };
}

// F1: T1–T5; F2: T9. T_OLD is archived (absent from the config, AD-2).
function withFloors(): void {
  const table = (table_id: string, sort_order: number) => ({ table_id, name: table_id, seats: 4, sort_order, zone_id: null });
  const config = aBranchConfig({
    floors: [
      { floor_id: 'F1', name: 'Ground', sort_order: 0, zones: [], tables: ['T1', 'T2', 'T3', 'T4', 'T5'].map(table) },
      { floor_id: 'F2', name: 'Roof', sort_order: 1, zones: [], tables: [table('T9', 0)] },
    ],
  });
  swapBranchConfig({ config, snapshotHash: 'h'.repeat(64), configVersion: 1, snapshotSchemaVersion: 4, appliedAt: 0 });
}

async function setUp(o: { beforeCommit?: () => void } = {}): Promise<void> {
  hub = await createTestHub(o.beforeCommit === undefined ? undefined : { testHooks: { beforeCommit: o.beforeCommit } });
  await seedDirectory(hub, await directory());
  withFloors();
}

afterEach(async () => {
  swapBranchConfig(null);
  await hub.close();
});

function tableEvents(): Array<{ event_type: string; stream_id: string; device_id: string; actor_id: string; payload: unknown }> {
  return (
    hub.deps.db
      .prepare(`SELECT event_type, stream_id, device_id, actor_id, payload FROM events WHERE stream_type = 'table' ORDER BY seq`)
      .all() as Array<{ event_type: string; stream_id: string; device_id: string; actor_id: string; payload: string }>
  ).map((r) => ({ ...r, payload: JSON.parse(r.payload) as unknown }));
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

let commandSeq = 0;

interface Reply {
  status: number;
  body: unknown;
  result?: Record<string, unknown>;
  eventTypes: string[];
  error?: { code: string; details: Record<string, unknown> };
}

const PATHS = {
  OpenTable: 'open-table',
  TouchTableLock: 'touch-table-lock',
  ReleaseTableLock: 'release-table-lock',
  ForceReleaseTableLock: 'force-release-table-lock',
  MarkTableOrdering: 'mark-table-ordering',
} as const;

async function send(
  who: Who,
  command_type: keyof typeof PATHS,
  payload: Record<string, unknown>,
  command_id = `cmd-${(commandSeq += 1)}`,
): Promise<Reply> {
  const res = await hub.app.inject({
    method: 'POST',
    url: `/commands/${PATHS[command_type]}`,
    headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken },
    payload: {
      command_id,
      tenant_id: 'tenant-a',
      branch_id: 'branch-1',
      command_type,
      payload,
      occurred_at: hub.clock.branchNow(),
      actor_id: who.staffId,
      device_id: who.deviceId,
    },
  });
  const body = res.json() as {
    data?: { event_ids: string[]; result: Reply['result'] };
    error?: { code: string; details: Record<string, unknown> };
  };
  const eventTypes =
    body.data === undefined
      ? []
      : (
          hub.deps.db
            .prepare(`SELECT event_type FROM events WHERE event_id IN (SELECT value FROM json_each(?)) ORDER BY seq`)
            .all(JSON.stringify(body.data.event_ids)) as Array<{ event_type: string }>
        ).map((r) => r.event_type);
  const error = body.error === undefined ? undefined : { code: body.error.code, details: body.error.details };
  return { status: res.statusCode, body, result: body.data?.result, eventTypes, error };
}

/** Opens `table_id` as `who` through OpenTable; returns the seating_id. */
async function openAs(who: Who, table_id: string, seating_id?: string): Promise<string> {
  const r = await send(who, 'OpenTable', seating_id === undefined ? { table_id } : { table_id, seating_id });
  expect(r.status).toBe(200);
  return r.result!.seating_id as string;
}

function eventsOf(type: string): Array<{ actor_id: string; device_id: string; stream_id: string; payload: unknown }> {
  return tableEvents()
    .filter((e) => e.event_type === type)
    .map((e) => ({ stream_id: e.stream_id, actor_id: e.actor_id, device_id: e.device_id, payload: e.payload }));
}


type Tile = { table_id: string; state: string; ordering: { staff_id: string; name: string; mine: boolean } | null };
async function tileOf(who: Who, table_id: string): Promise<Tile> {
  const res = await hub.app.inject({ method: 'GET', url: '/queries/table-map', headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken } });
  expect(res.statusCode, res.body).toBe(200);
  const body = (res.json() as { data: { floors: Array<{ zones: Array<{ tables: Tile[] }> }> } }).data;
  return body.floors.flatMap((f) => f.zones.flatMap((z) => z.tables)).find((t) => t.table_id === table_id)!;
}
const mark = (who: Who, table_id: string, on: boolean) => send(who, 'MarkTableOrdering', { table_id, on });
function tick(): string[] {
  const now = hub.clock.branchNow();
  if (!tableLocksTick.due(readOnlyDb(hub.deps.db), hub.deps.state.get(), now)) return [];
  let types: string[] = [];
  hub.deps.writer.run((tx) => {
    const drafts = tableLocksTick.intents(tx, hub.deps.state.get(), now);
    types = drafts.map((d) => `${d.event_type}:${(d.payload as { reason?: string }).reason ?? ''}`);
    tx.append(drafts);
  });
  return types;
}

describe('[02a v1.1.25 DN-78 (QA17-7)] "<name> ordering" before the first send', () => {
  it('Bilal opens the order screen on free T1 → TableOrderingStarted; every other device\'s table-map shows T1 FREE with "Bilal" ordering (his own: mine); leaving ends it (left)', async () => {
    await setUp();
    const bilal = signIn('S_BILAL');
    const ali = signIn('S_ALI');
    expect((await tileOf(ali, 'T1')).ordering).toBeNull();
    const on = await mark(bilal, 'T1', true);
    expect([on.status, on.result, on.eventTypes]).toEqual([200, { ordering: true }, ['TableOrderingStarted']]);
    expect(eventsOf('TableOrderingStarted')).toEqual([{ stream_id: 'T1', actor_id: 'S_BILAL', device_id: bilal.deviceId, payload: { table_id: 'T1', staff_id: 'S_BILAL' } }]);
    expect(await tileOf(ali, 'T1')).toMatchObject({ state: 'FREE', ordering: { staff_id: 'S_BILAL', name: 'Bilal', mine: false } });
    expect((await tileOf(bilal, 'T1')).ordering).toMatchObject({ staff_id: 'S_BILAL', mine: true });
    // the heartbeat: the same again (no block, no error)
    hub.clock.advance(60_000);
    expect((await mark(bilal, 'T1', true)).eventTypes).toEqual(['TableOrderingStarted']);
    // Ali cannot end Bilal's presence; Bilal leaving does
    expect((await mark(ali, 'T1', false)).eventTypes).toEqual([]);
    const off = await mark(bilal, 'T1', false);
    expect([off.result, off.eventTypes]).toEqual([{ ordering: false }, ['TableOrderingEnded']]);
    expect(eventsOf('TableOrderingEnded').map((e) => e.payload)).toEqual([{ table_id: 'T1', staff_id: 'S_BILAL', reason: 'left' }]);
    expect((await tileOf(ali, 'T1')).ordering).toBeNull();
    expect((await mark(bilal, 'T1', false)).eventTypes, 'nothing to end').toEqual([]);
  });

  it('never blocks: Ali seats T1 while Bilal is ordering (OpenTable 200) → the presence ends with the seat (TableOpened); Bilal\'s heartbeat on a seated table takes nothing', async () => {
    await setUp();
    const bilal = signIn('S_BILAL');
    const ali = signIn('S_ALI');
    await mark(bilal, 'T1', true);
    // Ali's own presence while Bilal's is live: Bilal keeps it
    const other = await mark(ali, 'T1', true);
    expect([other.result, other.eventTypes]).toEqual([{ ordering: false, staff_id: 'S_BILAL' }, []]);
    await openAs(ali, 'T1');
    expect((await tileOf(ali, 'T1')).ordering).toBeNull();
    expect((await tileOf(bilal, 'T1')).ordering).toBeNull();
    const late = await mark(bilal, 'T1', true);
    expect([late.result, late.eventTypes]).toEqual([{ ordering: false }, []]);
  });

  it('a send ends it: Bilal\'s own first send opens the table (TableOpened) → no "ordering" presence left on the tile', async () => {
    await setUp();
    const bilal = signIn('S_BILAL');
    const ali = signIn('S_ALI');
    await mark(bilal, 'T2', true);
    await openAs(bilal, 'T2');
    const t = await tileOf(ali, 'T2');
    expect(t.ordering).toBeNull();
    expect(t.state).not.toBe('FREE');
  });

  // ⚠️ 02a v1.1.29 DN-92 (QA21-29): T8 kept "Bilal ordering" ~18 min (until a hub restart forgot it): the presence lived
  // a whole lock TTL (10 – 60 min, owner-set) after its last heartbeat. Now 3 missed heartbeats (180 s), whatever the TTL.
  it('[02a v1.1.29 DN-92, QA21-29] silent: the table_locks tick (no new timer) ends a presence with no heartbeat for ORDERING_SILENT_MS (3 × 60 s), whatever the lock TTL, or whose device\'s session ended — TableOrderingEnded { reason: silent }; due is false while every presence is fresh', async () => {
    await setUp();
    const bilal = signIn('S_BILAL');
    const ali = signIn('S_ALI');
    expect(ORDERING_SILENT_MS).toBe(180_000);
    // a long lock TTL (30 min) no longer keeps a silent presence
    const e = (await import('../../src/sync/branch-config-holder')).currentConfigEntry()!;
    swapBranchConfig({ ...e, config: { ...e.config, engine_settings: { ...e.config.engine_settings, table_lock_ttl_ms: 1_800_000 } } });
    await mark(bilal, 'T1', true);
    await mark(ali, 'T3', true);
    hub.clock.advance(ORDERING_SILENT_MS);
    await mark(ali, 'T3', true); // Ali's heartbeat keeps T3
    expect(tick(), 'at exactly 180 s: nothing').toEqual([]);
    hub.clock.advance(1);
    expect(tick()).toEqual(['TableOrderingEnded:silent']);
    expect((await tileOf(ali, 'T1')).ordering).toBeNull();
    expect((await tileOf(bilal, 'T3')).ordering).toMatchObject({ staff_id: 'S_ALI' });
    // Ali's session ends → silent at the next pass
    hub.deps.db.prepare('UPDATE staff_sessions SET ended_at = ? WHERE staff_id = ?').run(hub.clock.branchNow(), 'S_ALI');
    expect(tick()).toEqual(['TableOrderingEnded:silent']);
    expect(tick(), 'nothing left').toEqual([]);
  });

  it('[02a v1.1.29 DN-92] a 60-min lock TTL: a silent presence still ends after ORDERING_SILENT_MS (the window is not the lock TTL)', async () => {
    await setUp();
    const bilal = signIn('S_BILAL');
    await mark(bilal, 'T1', true);
    const e = (await import('../../src/sync/branch-config-holder')).currentConfigEntry()!;
    swapBranchConfig({ ...e, config: { ...e.config, engine_settings: { ...e.config.engine_settings, table_lock_ttl_ms: 3_600_000 } } });
    hub.clock.advance(ORDERING_SILENT_MS + 1);
    expect(tick()).toEqual(['TableOrderingEnded:silent']);
  });
});
