// 08 v1.4 Part D §10.2 test 19 (permissions sweep), S15, §3.2, §4.5 B-1 / D-1, with the v1.0.1 patch (Dp-4, Dp-9);
// 08d plan c3. Every 08d command and query built on this base, through the real hub pipeline on the sheet kit (P0.6):
//  - session kind: the four move / count commands and `inventory-day` are device-only (§6, m-19);
//  - static permission (pipeline, §3.2): without its key → `403 PERMISSION_DENIED { permission }` before any read (the
//    handler never runs: an unknown item or a missing `inventory` key still answers 403, never 404 / 409);
//  - the S15 key map: `receive-stock` → ReceiveGoods + ReceiveTransfer, `record-waste` → RecordWaste,
//    `count-inventory` → RecordCount; `reverse-inventory-entry` and `close-daily-sheet` open none of the four;
//    `inventory-day` opens for any of the five (§6.6);
//  - ⚠️ 08 v1.4.5 S1b-1: the device's Inventory screen gives the five keys, on a `listed` and an `everyone` device alike,
//    whatever the roles say; without the screen nobody holds them there; "Never allow" (a denial) wins;
//  - Owner / Manager defaults (B-1): both pass every 08d command's static check and open the day view.
// 08d-2 (h5, c1, c2 below in the stack): ReverseInventoryEntry's own-entry narrowing (S19: own entry, else
// `close-daily-sheet` through ctx.directory), CloseDailySheet (a person denied it refused before
// any read; the admin route, 'both' per §6), the sheet queries (Dp-9: `close-daily-sheet`
// or `view-reports` allowed / requires_approval). The cloud half of #19 (roles API 422 on `requires_approval`, the
// default role list, the 0029 grant to an existing tenant, cl1) is apps/cloud/test/inventory/permissions.int.test.ts.
import type { Permission } from '@pos/domain';
import type { BranchConfig, DirectoryInput } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { post, signInOn, STAFF, type Reply, type Who } from '../billing/fixtures';
import { pinHash } from '../helpers/fixtures';
import { endSessionNow, openSession, pairDevice, seedDirectory } from '../helpers/test-hub';
import { meterCommand } from './fixtures/meters';
import {
  appendSheet,
  closeSheetDay,
  nextSheetDay,
  SHEET_A_ITEMS,
  SHEET_KEYS,
  SHEET_STOCK_UNITS,
  sheetDirectory,
  startSheetKit,
  STORE,
  STORE_KEEPER_KEYS,
  SX,
  type SheetKit,
} from './fixtures/sheet';

let kit: SheetKit | undefined;

afterEach(async () => {
  swapBranchConfig(null);
  resetFiscalAdapters();
  await kit?.hub.close();
  kit = undefined;
});

const db = () => kit!.hub.deps.db;
const inventoryEvents = () => db().prepare("SELECT COUNT(*) FROM events WHERE stream_type = 'inventory'").pluck().get() as number;

/** An item id no snapshot holds: a handler that runs answers 404 STOCK_ITEM_NOT_FOUND (S2), so a 403 proves no read. */
const NOPE = 'NOPE';

interface InventoryCommand {
  path: string;
  type: string;
  /** S15: the static permission the pipeline checks */
  key: Permission;
  /** a valid payload (Zod passes) naming NOPE */
  payload: (k: SheetKit) => Record<string, unknown>;
}

/** The four 08d commands on this base (§6.1–§6.4), each with its S15 key. */
const COMMANDS: readonly InventoryCommand[] = [
  { path: 'receive-goods', type: 'ReceiveGoods', key: 'receive-stock', payload: () => ({ lines: [{ stock_item_id: NOPE, unit_name: 'g', qty_num: 1 }] }) },
  {
    path: 'receive-transfer',
    type: 'ReceiveTransfer',
    key: 'receive-stock',
    payload: () => ({ from_label: 'Central kitchen', lines: [{ stock_item_id: NOPE, unit_name: 'g', qty_num: 1 }] }),
  },
  {
    path: 'record-waste',
    type: 'RecordWaste',
    key: 'record-waste',
    payload: () => ({ stage: 'raw', stock_item_id: NOPE, unit_name: 'g', qty_num: 1, reason: 'spoiled' }),
  },
  {
    path: 'record-count',
    type: 'RecordCount',
    key: 'count-inventory',
    payload: (k) => ({ business_day_id: k.business_day_id, entries: [{ stock_item_id: NOPE, qty: { unit_name: 'g', qty_num: 1 } }] }),
  },
];

let cmdSeq = 0;
function send(who: Who, c: InventoryCommand): Promise<Reply> {
  cmdSeq += 1;
  return post(kit!.hub, who, c.path, c.type, c.payload(kit!), `perm-${c.path}-${cmdSeq}`);
}

/** The pipeline answered before the handler: 403 PERMISSION_DENIED naming the command's key; the handler never ran. */
function expectStatic403(r: Reply, c: InventoryCommand, meter: { calls: number }, callsBefore: number): void {
  expect([r.status, r.error?.code, r.error?.details['permission']], `${c.type}: ${JSON.stringify(r.error)}`).toEqual([403, 'PERMISSION_DENIED', c.key]);
  expect(meter.calls, `${c.type}: no handler read before the static check`).toBe(callsBefore);
}

/** Past the static check: the handler ran and S2 refused the unknown item (404), nothing appended. */
function expectPassedStatic(r: Reply, c: InventoryCommand, meter: { calls: number }, callsBefore: number): void {
  expect([r.status, r.error?.code], `${c.type}: ${JSON.stringify(r.error)}`).toEqual([404, 'STOCK_ITEM_NOT_FOUND']);
  expect(meter.calls, `${c.type}: the handler ran`).toBe(callsBefore + 1);
}

/** GET /queries/inventory-day as `who` (device session). */
async function dayView(who: Who): Promise<{ status: number; code: string | undefined; details: Record<string, unknown> | undefined }> {
  const res = await kit!.hub.app.inject({
    method: 'GET',
    url: `/queries/inventory-day?business_day_id=${kit!.business_day_id}`,
    headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken },
  });
  const body = res.json() as { error?: { code: string; details: Record<string, unknown> } };
  return { status: res.statusCode, code: body.error?.code, details: body.error?.details };
}

/**
 * One role and one person per 08d key ("K-<key>"), added to sheetDirectory() (a new directory version). ⚠️ 08 v1.4.5
 * S1b-1: the screen gives all five, so each is denied the four others.
 */
async function singleKeyDirectory(): Promise<DirectoryInput> {
  const dir = await sheetDirectory();
  const hash = await pinHash('5555');
  const ttl = dir.roles[0]!.session_idle_ttl_ms;
  return {
    ...dir,
    directory_version: dir.directory_version + 1,
    roles: [
      ...dir.roles,
      ...SHEET_KEYS.map((permission) => ({
        role_id: `R_K_${permission}`,
        name: `Only ${permission}`,
        session_idle_ttl_ms: ttl,
        permissions: [{ permission, grant_type: 'allowed' as const, approver_role_id: null, approver_role_ids: [], scope: 'branch' as const }],
      })),
    ],
    staff: [
      ...dir.staff,
      ...SHEET_KEYS.map((permission) => ({
        staff_id: `S_K_${permission}`,
        display_name: `Only ${permission}`,
        pin_hash: hash,
        role_ids: [`R_K_${permission}`],
        denied_permissions: SHEET_KEYS.filter((k) => k !== permission),
        lead_staff_id: null,
        floor_ids: [],
      })),
    ],
  };
}

/**
 * The single-key people, signed in one at a time on one new listed tablet (a device holds one staff session; few
 * pairings: AD-19): `as(key)` ends the previous person's session and opens `S_K_<key>`'s.
 */
async function singleKeyPeople(k: SheetKit): Promise<(key: (typeof SHEET_KEYS)[number]) => Who> {
  await seedDirectory(k.hub, await singleKeyDirectory());
  const device = pairDevice(k.hub, { type: 'tablet', name: 'Inventory tablet' });
  let current: Who | undefined;
  return (key) => {
    if (current !== undefined) endSessionNow(k.hub, current.sessionId);
    current = signInOn(k.hub, `S_K_${key}`, device);
    return current;
  };
}

/** 05a §3.3: a staff device whose profile is `everyone`, by default with the inventory screen, and `staffId`'s session on it. */
function onEveryoneDevice(k: SheetKit, staffId: string, screens: ('inventory' | 'takeaway')[] = ['inventory']): Who {
  const device = pairDevice(k.hub, { type: 'tablet', name: 'Store tablet', profile: { access: 'everyone', screens } });
  const session = openSession(k.hub, { kind: 'staff', staffId, deviceId: device.deviceId, legacyProfile: false });
  return { staffId, deviceId: device.deviceId, token: device.token, sessionId: session.sessionId, sessionToken: session.token };
}

describe('[08d #19] permissions sweep (S15, §3.2, B-1, D-1)', () => {
  it('[08d #19] session kind: the four commands and inventory-day are device-only — the admin route answers 404 ROUTE_NOT_FOUND, nothing appended', async () => {
    kit = await startSheetKit();
    const admin = openSession(kit.hub, { kind: 'admin', staffId: 'S_OWNER', deviceId: kit.owner.deviceId });
    const headers = { authorization: `Bearer ${kit.owner.token}`, 'x-admin-session': admin.token };
    for (const c of COMMANDS) {
      const meter = meterCommand(kit.hub, c.path);
      const res = await kit.hub.app.inject({
        method: 'POST',
        url: `/admin/commands/${c.path}`,
        headers,
        payload: {
          command_id: `perm-admin-${c.path}`,
          tenant_id: 'tenant-a',
          branch_id: 'branch-1',
          command_type: c.type,
          payload: c.payload(kit),
          occurred_at: kit.hub.clock.branchNow(),
          actor_id: 'S_OWNER',
          device_id: kit.owner.deviceId,
        },
      });
      expect([res.statusCode, (res.json() as { error: { code: string } }).error.code], c.type).toEqual([404, 'ROUTE_NOT_FOUND']);
      expect(meter.calls, c.type).toBe(0);
    }
    const q = await kit.hub.app.inject({ method: 'GET', url: `/admin/queries/inventory-day?business_day_id=${kit.business_day_id}`, headers });
    expect([q.statusCode, (q.json() as { error: { code: string } }).error.code]).toEqual([404, 'ROUTE_NOT_FOUND']);
    expect(inventoryEvents()).toBe(0);
    // positive control: the same admin headers do reach an admin command's handler (its own 404, not the route's), so the
    // ROUTE_NOT_FOUND above is the absent inventory route, not a refused admin session
    const control = await kit.hub.app.inject({
      method: 'POST',
      url: '/admin/commands/set-item-availability',
      headers,
      payload: {
        command_id: 'perm-admin-control',
        tenant_id: 'tenant-a',
        branch_id: 'branch-1',
        command_type: 'SetItemAvailability',
        payload: { item_id: NOPE, is_available: false },
        occurred_at: kit.hub.clock.branchNow(),
        actor_id: 'S_OWNER',
        device_id: kit.owner.deviceId,
      },
    });
    const controlError = (control.json() as { error: { code: string; details: Record<string, unknown> } }).error;
    expect([control.statusCode, controlError.code, controlError.details], JSON.stringify(controlError)).toEqual([404, 'MENU_ITEM_NOT_FOUND', { item_id: NOPE }]);
  });

  it('[08d #19] static permission: the Cashier (a counter without the Inventory screen) → 403 PERMISSION_DENIED { permission: <S15 key> } before any read — an unknown item and a missing inventory key both still answer 403', async () => {
    kit = await startSheetKit();
    for (const c of COMMANDS) {
      const meter = meterCommand(kit.hub, c.path);
      expectStatic403(await send(kit.cashier, c), c, meter, 0);
      expect((await send(kit.cashier, c)).error?.details).toEqual({ permission: c.key, grant: 'not_granted' });
    }
    // §3.2: the static check comes before "inventory configured" (409) — no read of the snapshot's key either
    const entry = currentConfigEntry()!;
    const config: Record<string, unknown> = { ...entry.config };
    delete config['inventory'];
    swapBranchConfig({ ...entry, config: config as unknown as BranchConfig });
    for (const c of COMMANDS) {
      const meter = meterCommand(kit.hub, c.path);
      expectStatic403(await send(kit.cashier, c), c, meter, 0);
      // a holder gets past the static check and meets the 409 (the order of §3.2)
      expect((await send(kit.manager, c)).error?.code, c.type).toBe('INVENTORY_NOT_CONFIGURED');
    }
    expect(inventoryEvents()).toBe(0);
  });

  it('[08d #19] the S15 key map: a person holding one key passes only its commands — receive-stock → ReceiveGoods + ReceiveTransfer, record-waste → RecordWaste, count-inventory → RecordCount; reverse-inventory-entry and close-daily-sheet → none', async () => {
    kit = await startSheetKit();
    const people = await singleKeyPeople(kit);
    const meters = new Map(COMMANDS.map((c) => [c.path, meterCommand(kit!.hub, c.path)]));
    const passed: Record<string, string[]> = {};
    for (const key of SHEET_KEYS) {
      passed[key] = [];
      const who = people(key);
      for (const c of COMMANDS) {
        const meter = meters.get(c.path)!;
        const before = meter.calls;
        const r = await send(who, c);
        if (c.key === key) {
          expectPassedStatic(r, c, meter, before);
          passed[key].push(c.type);
        } else {
          expectStatic403(r, c, meter, before);
        }
      }
    }
    expect(passed).toEqual({
      'receive-stock': ['ReceiveGoods', 'ReceiveTransfer'],
      'record-waste': ['RecordWaste'],
      'count-inventory': ['RecordCount'],
      'reverse-inventory-entry': [],
      'close-daily-sheet': [],
    });
    expect(inventoryEvents()).toBe(0);
  });

  it('[08d #19] inventory-day (§6.6 "any S15 permission"): each single-key person opens it on a listed device; no key → 403', async () => {
    kit = await startSheetKit();
    const people = await singleKeyPeople(kit);
    for (const key of SHEET_KEYS) expect(await dayView(people(key)), key).toEqual({ status: 200, code: undefined });
    expect(await dayView(kit.cashier)).toEqual({ status: 403, code: 'PERMISSION_DENIED', details: { permission: 'receive-stock', grant: 'not_granted' } });
  });

  it('[08d #19] Owner / Manager defaults (B-1): both pass the static check of every 08d command and open inventory-day', async () => {
    kit = await startSheetKit();
    for (const who of [kit.owner, kit.manager]) {
      for (const c of COMMANDS) {
        const meter = meterCommand(kit.hub, c.path);
        expectPassedStatic(await send(who, c), c, meter, 0);
      }
      expect(await dayView(who), who.staffId).toEqual({ status: 200, code: undefined });
    }
    expect(inventoryEvents()).toBe(0);
  });

  it('[08 #45; S1b-1] the screen gives the five, whatever the role: the Cashier on an everyone tablet with the Inventory screen passes every command and opens the day; the Manager on one without it passes none', async () => {
    kit = await startSheetKit();
    const { closed } = await nextSheetDay(kit);
    const cashier = onEveryoneDevice(kit, STAFF.orderTaker);
    for (const c of COMMANDS) {
      const meter = meterCommand(kit.hub, c.path);
      expectPassedStatic(await send(cashier, c), c, meter, 0);
    }
    expect(await dayView(cashier)).toEqual({ status: 200, code: undefined });
    // Dp-4 asks `close-daily-sheet` in the handler: the screen gives it too
    const yesterday = { stage: 'cooked', stock_item_id: SX.payeCooked, unit_name: 'piece', qty_num: 1, reason: 'burnt', business_day_id: closed.business_day_id };
    const cooked = await post(kit.hub, cashier, 'record-waste', 'RecordWaste', yesterday, 'perm-everyone-waste');
    expect([cooked.status, cooked.events[0]?.actor_id], JSON.stringify(cooked.error)).toEqual([200, STAFF.orderTaker]);
    const manager = onEveryoneDevice(kit, STAFF.manager, ['takeaway']);
    for (const c of COMMANDS) {
      const meter = meterCommand(kit.hub, c.path);
      expectStatic403(await send(manager, c), c, meter, 0);
    }
    expect(await dayView(manager)).toEqual({ status: 403, code: 'PERMISSION_DENIED', details: { permission: 'receive-stock', grant: 'not_granted' } });
    expect(inventoryEvents()).toBe(1);
  });
});

// ================================================================================================ 08d-2 (h5, c1, c2)

const lastEventId = (type: string): string =>
  db().prepare('SELECT event_id FROM events WHERE event_type = ? ORDER BY seq DESC LIMIT 1').pluck().get(type) as string;
const eventCount = (type: string): number => db().prepare('SELECT COUNT(*) FROM events WHERE event_type = ?').pluck().get(type) as number;
const kg = (stock_item_id: string, qty_num: number) => ({ stock_item_id, unit_name: 'kg', qty_num });

function receive(who: Who, lines: unknown[]): Promise<Reply> {
  cmdSeq += 1;
  return post(kit!.hub, who, 'receive-goods', 'ReceiveGoods', { lines }, `perm-rcv-${cmdSeq}`);
}
function reverse(who: Who, event_id: string): Promise<Reply> {
  cmdSeq += 1;
  return post(kit!.hub, who, 'reverse-inventory-entry', 'ReverseInventoryEntry', { event_id, note: 'typo' }, `perm-rev-${cmdSeq}`);
}
function closeSheet(who: Who, business_day_id: string): Promise<Reply> {
  cmdSeq += 1;
  return post(kit!.hub, who, 'close-daily-sheet', 'CloseDailySheet', { business_day_id }, `perm-close-${cmdSeq}`);
}

/** The open day counted (every A-item and PAYE-COOKED, 0 in its stock unit) by the store keeper, then closed (no sheet). */
async function countedClosedDay(k: SheetKit): Promise<{ business_day_id: string; business_date: string }> {
  const entries = [...SHEET_A_ITEMS, SX.payeCooked].map((id) => ({ stock_item_id: id, qty: { unit_name: SHEET_STOCK_UNITS[id]!, qty_num: 0 } }));
  cmdSeq += 1;
  const r = await post(k.hub, k.storeKeeper, 'record-count', 'RecordCount', { business_day_id: k.business_day_id, entries }, `perm-count-${cmdSeq}`);
  expect(r.status, JSON.stringify(r.error)).toBe(200);
  return closeSheetDay(k);
}

/** POST /admin/commands/close-daily-sheet on an admin session of `staffId` (the session opened on `on`'s listed device). */
async function adminClose(k: SheetKit, staffId: string, on: Who, business_day_id: string): Promise<{ status: number; code: string | undefined; details: unknown }> {
  const admin = openSession(k.hub, { kind: 'admin', staffId, deviceId: on.deviceId });
  cmdSeq += 1;
  const res = await k.hub.app.inject({
    method: 'POST',
    url: '/admin/commands/close-daily-sheet',
    headers: { authorization: `Bearer ${on.token}`, 'x-admin-session': admin.token },
    payload: {
      command_id: `perm-admin-close-${cmdSeq}`,
      tenant_id: 'tenant-a',
      branch_id: 'branch-1',
      command_type: 'CloseDailySheet',
      payload: { business_day_id },
      occurred_at: k.hub.clock.branchNow(),
      actor_id: staffId,
      device_id: on.deviceId,
    },
  });
  const body = res.json() as { error?: { code: string; details: unknown } };
  return { status: res.statusCode, code: body.error?.code, details: body.error?.details };
}

/** sheetDirectory() + a hub admin (access-hub-admin) holding no 08d key (S_ADMIN_ONLY). */
async function adminOnlyDirectory(): Promise<DirectoryInput> {
  const dir = await sheetDirectory();
  const ttl = dir.roles[0]!.session_idle_ttl_ms;
  return {
    ...dir,
    directory_version: dir.directory_version + 1,
    roles: [
      ...dir.roles,
      {
        role_id: 'R_ADMIN_ONLY',
        name: 'Hub admin',
        session_idle_ttl_ms: ttl,
        permissions: [{ permission: 'access-hub-admin', grant_type: 'allowed', approver_role_id: null, approver_role_ids: [], scope: 'branch' }],
      },
    ],
    staff: [
      ...dir.staff,
      { staff_id: 'S_ADMIN_ONLY', display_name: 'Hub admin', pin_hash: await pinHash('7777'), role_ids: ['R_ADMIN_ONLY'], denied_permissions: [], lead_staff_id: null, floor_ids: [] },
    ],
  };
}

/** singleKeyDirectory() + a person holding only `view-reports` allowed (S_REPORTS) and one holding it as requires_approval (S_REPORTS_APPROVAL). */
async function readerDirectory(): Promise<DirectoryInput> {
  const dir = await singleKeyDirectory();
  const hash = await pinHash('6666');
  const ttl = dir.roles[0]!.session_idle_ttl_ms;
  const role = (role_id: string, approval: boolean) => ({
    role_id,
    name: role_id,
    session_idle_ttl_ms: ttl,
    permissions: [
      approval
        ? { permission: 'view-reports' as const, grant_type: 'requires_approval' as const, approver_role_id: 'R_MGR', approver_role_ids: ['R_MGR'], scope: 'branch' as const }
        : { permission: 'view-reports' as const, grant_type: 'allowed' as const, approver_role_id: null, approver_role_ids: [], scope: 'branch' as const },
    ],
  });
  const person = (staff_id: string, role_id: string) => ({ staff_id, display_name: staff_id, pin_hash: hash, role_ids: [role_id], denied_permissions: [], lead_staff_id: null, floor_ids: [] });
  return {
    ...dir,
    directory_version: dir.directory_version + 1,
    roles: [...dir.roles, role('R_REPORTS', false), role('R_REPORTS_APPROVAL', true)],
    staff: [...dir.staff, person('S_REPORTS', 'R_REPORTS'), person('S_REPORTS_APPROVAL', 'R_REPORTS_APPROVAL')],
  };
}

/** GET /queries/<resource> as `who` (device session). */
async function sheetQuery(who: Who, path: string): Promise<{ status: number; code: string | undefined; details: Record<string, unknown> | undefined }> {
  const res = await kit!.hub.app.inject({ method: 'GET', url: `/queries/${path}`, headers: { authorization: `Bearer ${who.token}`, 'x-session-token': who.sessionToken } });
  const body = res.json() as { error?: { code: string; details: Record<string, unknown> } };
  return { status: res.statusCode, code: body.error?.code, details: body.error?.details };
}

/** Signs people in one at a time on `device` (a device holds one staff session): ends the previous person's session. */
function signedInOne(device: { deviceId: string; token: string }, listedProfile: boolean): (staffId: string) => Who {
  let current: Who | undefined;
  return (staffId) => {
    if (current !== undefined) endSessionNow(kit!.hub, current.sessionId);
    if (listedProfile) {
      current = signInOn(kit!.hub, staffId, device);
    } else {
      const session = openSession(kit!.hub, { kind: 'staff', staffId, deviceId: device.deviceId, legacyProfile: false });
      current = { staffId, deviceId: device.deviceId, token: device.token, sessionId: session.sessionId, sessionToken: session.token };
    }
    return current;
  };
}

describe('[08d #19] permissions sweep, 08d-2: ReverseInventoryEntry, CloseDailySheet, the sheet queries (S15, S19, D-1, Dp-9)', () => {
  it('[08d #19] ReverseInventoryEntry (S19): the store keeper reverses his own entry; another person\'s → 403 not_own_entry (the handler\'s narrowing); a close-daily-sheet holder reverses it on a listed and on an everyone device (08 v1.4.5 S1b-2)', async () => {
    kit = await startSheetKit();
    const meter = meterCommand(kit.hub, 'reverse-inventory-entry');
    // own entry: reverse-inventory-entry alone is enough
    expect((await receive(kit.storeKeeper, [kg(SX.beef, 2)])).status).toBe(200);
    const own = await reverse(kit.storeKeeper, lastEventId('GoodsReceived'));
    expect(own.status, JSON.stringify(own.error)).toBe(200);
    expect(eventCount('InventoryEntryReversed')).toBe(1);
    // another person's entry: the store keeper passes the static check, the handler refuses
    expect((await receive(kit.manager, [kg(SX.ghee, 2)])).status).toBe(200);
    const theirs = lastEventId('GoodsReceived');
    const calls = meter.calls;
    const denied = await reverse(kit.storeKeeper, theirs);
    expect([denied.status, denied.error]).toEqual([403, { code: 'PERMISSION_DENIED', details: { reason: 'not_own_entry' } }]);
    expect(meter.calls, 'past the static check: the handler ran').toBe(calls + 1);
    // anyone on an everyone device with the Inventory screen reverses another's entry
    expect((await receive(kit.storeKeeper, [kg(SX.beef, 3)])).status).toBe(200);
    const keepers = lastEventId('GoodsReceived');
    const everyone = onEveryoneDevice(kit, STAFF.orderTaker);
    const there = await reverse(everyone, theirs);
    expect([there.status, there.events[0]?.actor_id], JSON.stringify(there.error)).toEqual([200, STAFF.orderTaker]);
    expect(eventCount('InventoryEntryReversed')).toBe(2);
    // and the Manager on his listed device
    const listed = await reverse(kit.manager, keepers);
    expect(listed.status, JSON.stringify(listed.error)).toBe(200);
    expect(listed.events.map((e) => [e.event_type, e.actor_id])).toEqual([['InventoryEntryReversed', STAFF.manager]]);
    expect(eventCount('InventoryEntryReversed')).toBe(3);
  });

  it('[08 #82a; E5-21] a correction of a delivery or a transfer needs receive-stock, own entry too → 403 may_not_receive, nothing written; Undo alone and a waste\'s correction do not', async () => {
    kit = await startSheetKit();
    const line = (qty_num: number) => ({ lines: [kg(SX.beef, qty_num)] });
    const packets = (qty_num: number) => ({ lines: [{ stock_item_id: SX.packet, unit_name: 'pkt', qty_num }] });
    const transfer = async (who: Who) => {
      cmdSeq += 1;
      const r = await post(kit!.hub, who, 'receive-transfer', 'ReceiveTransfer', { from_label: 'Central kitchen', ...packets(2) }, `perm-tr-${cmdSeq}`);
      expect(r.status, JSON.stringify(r.error)).toBe(200);
      return lastEventId('StockTransferReceived');
    };
    const delivery = async (who: Who) => {
      expect((await receive(who, [kg(SX.beef, 2)])).status).toBe(200);
      return lastEventId('GoodsReceived');
    };
    const correct = (who: Who, event_id: string, replacement: unknown) => {
      cmdSeq += 1;
      return post(kit!.hub, who, 'reverse-inventory-entry', 'ReverseInventoryEntry', { event_id, note: 'typo', replacement }, `perm-cor-${cmdSeq}`);
    };
    // entered while the store keeper still could
    const own = await delivery(kit.storeKeeper);
    const ownTransfer = await transfer(kit.storeKeeper);
    const theirs = await delivery(kit.owner);
    const waste = { stage: 'raw', stock_item_id: SX.beef, unit_name: 'kg', reason: 'spoiled' };
    cmdSeq += 1;
    expect((await post(kit.hub, kit.storeKeeper, 'record-waste', 'RecordWaste', { ...waste, qty_num: 1 }, `perm-w-${cmdSeq}`)).status).toBe(200);
    const wasted = lastEventId('WasteRecorded');
    const dir = await sheetDirectory();
    const deny: string[] = [STAFF.manager, STORE.staff];
    await seedDirectory(kit.hub, { ...dir, directory_version: dir.directory_version + 1, staff: dir.staff.map((x) => (deny.includes(x.staff_id) ? { ...x, denied_permissions: [...x.denied_permissions, 'receive-stock' as const] } : x)) });
    const before = inventoryEvents();
    const no = [403, { code: 'PERMISSION_DENIED', details: { reason: 'may_not_receive' } }];
    for (const [who, event_id, replacement] of [
      [kit.storeKeeper, own, line(3)],
      [kit.storeKeeper, ownTransfer, { from_label: 'Central kitchen', ...packets(3) }],
      [kit.manager, theirs, line(3)],
    ] as const) {
      const r = await correct(who, event_id, replacement);
      expect([r.status, r.error]).toEqual(no);
    }
    // the own-entry rule speaks first
    const others = await correct(kit.storeKeeper, theirs, line(3));
    expect(others.error?.details).toEqual({ reason: 'not_own_entry' });
    expect(inventoryEvents(), 'nothing is written').toBe(before);
    // Undo alone, and a waste corrected, as before
    for (const [who, event_id] of [[kit.storeKeeper, own], [kit.storeKeeper, ownTransfer]] as const) {
      const r = await reverse(who, event_id);
      expect(r.status, JSON.stringify(r.error)).toBe(200);
    }
    const w = await correct(kit.storeKeeper, wasted, { ...waste, qty_num: 2 });
    expect(w.status, JSON.stringify(w.error)).toBe(200);
    // who may receive corrects it as before
    const yes = await correct(kit.owner, theirs, line(3));
    expect(yes.events.map((e) => e.event_type), JSON.stringify(yes.error)).toEqual(['InventoryEntryReversed', 'GoodsReceived']);
  });

  it('[08d #19] ReverseInventoryEntry: a person denied reverse-inventory-entry → 403 { permission: reverse-inventory-entry } before any read', async () => {
    kit = await startSheetKit();
    expect((await receive(kit.storeKeeper, [kg(SX.beef, 2)])).status).toBe(200);
    const entry = lastEventId('GoodsReceived');
    const people = await singleKeyPeople(kit);
    const meter = meterCommand(kit.hub, 'reverse-inventory-entry');
    const r = await reverse(people('close-daily-sheet'), entry);
    expect([r.status, r.error]).toEqual([403, { code: 'PERMISSION_DENIED', details: { permission: 'reverse-inventory-entry', grant: 'denied' } }]);
    expect(meter.calls).toBe(0);
    expect(eventCount('InventoryEntryReversed')).toBe(0);
  });

  it('[08d #19] CloseDailySheet: a person denied it → 403 before any read; the Manager on a device without the Inventory screen → 403 (08 v1.4.5 S1b-1); the admin route (\'both\'): a hub admin without the key refused, the Owner closes; the Manager on his listed device passes the static check', async () => {
    kit = await startSheetKit();
    const day = await countedClosedDay(kit);
    const meter = meterCommand(kit.hub, 'close-daily-sheet');
    const sk = await closeSheet(kit.storeKeeper, day.business_day_id);
    expect([sk.status, sk.error]).toEqual([403, { code: 'PERMISSION_DENIED', details: { permission: 'close-daily-sheet', grant: 'denied' } }]);
    const everyone = onEveryoneDevice(kit, STAFF.manager, ['takeaway']);
    const masked = await closeSheet(everyone, day.business_day_id);
    expect([masked.status, masked.error]).toEqual([
      403,
      { code: 'PERMISSION_DENIED', details: { permission: 'close-daily-sheet', grant: 'not_granted' } },
    ]);
    // the admin route: the store keeper has no admin session at all (access-hub-admin); a hub admin without
    // close-daily-sheet meets the command's own static check
    const skAdmin = await adminClose(kit, STORE.staff, kit.storeKeeper, day.business_day_id);
    expect(skAdmin).toEqual({ status: 403, code: 'PERMISSION_DENIED', details: { permission: 'access-hub-admin' } });
    await seedDirectory(kit.hub, await adminOnlyDirectory());
    const adminOnly = await adminClose(kit, 'S_ADMIN_ONLY', kit.owner, day.business_day_id);
    expect(adminOnly).toEqual({ status: 403, code: 'PERMISSION_DENIED', details: { permission: 'close-daily-sheet', grant: 'not_granted' } });
    expect(meter.calls, 'every refusal came before the handler').toBe(0);
    expect(eventCount('DailySheetClosed')).toBe(0);
    // the admin route reaches the handler for the Owner ('both', §6 Batch 2/3 note), and the sheet is closed
    const ownerAdmin = await adminClose(kit, 'S_OWNER', kit.owner, day.business_day_id);
    expect(ownerAdmin, JSON.stringify(ownerAdmin)).toEqual({ status: 200, code: undefined, details: undefined });
    expect(meter.calls).toBe(1);
    expect(eventCount('DailySheetClosed')).toBe(1);
    // the Manager on his listed device passes the static check: the handler answers the day rule (Dp-7)
    const listed = await closeSheet(kit.manager, day.business_day_id);
    expect([listed.status, listed.error]).toEqual([409, { code: 'INVENTORY_DAY_NOT_ALLOWED', details: { business_day_id: day.business_day_id, reason: 'has_sheet' } }]);
    expect(meter.calls).toBe(2);
  });

  it('[08d #19] GET /queries/daily-sheets and /queries/daily-sheet (Dp-9): close-daily-sheet (the Inventory screen) or view-reports (allowed or requires_approval) → 200; else 403 { permission: close-daily-sheet, grant }', async () => {
    kit = await startSheetKit();
    const closed = await closeSheetDay(kit);
    appendSheet(kit.hub, closed);
    await seedDirectory(kit.hub, await readerDirectory());
    // one listed and one everyone tablet, people signed in one at a time (few pairings: AD-19)
    const listed = signedInOne(pairDevice(kit.hub, { type: 'tablet', name: 'Reader tablet' }), true);
    const everyone = signedInOne(pairDevice(kit.hub, { type: 'tablet', name: 'Store tablet', profile: { access: 'everyone', screens: ['inventory'] } }), false);
    const paths = ['daily-sheets', `daily-sheet?business_day_id=${closed.business_day_id}`];
    const both = async (who: Who) => Promise.all(paths.map((p) => sheetQuery(who, p)));
    const OK = { status: 200, code: undefined, details: undefined };
    const refused = { status: 403, code: 'PERMISSION_DENIED', details: { permission: 'close-daily-sheet', grant: 'denied' } };
    const noScreen = { ...refused, details: { ...refused.details, grant: 'not_granted' } };

    for (const staffId of ['S_K_close-daily-sheet', 'S_REPORTS', 'S_REPORTS_APPROVAL', STAFF.manager]) expect(await both(listed(staffId)), staffId).toEqual([OK, OK]);
    for (const key of STORE_KEEPER_KEYS) expect(await both(listed(`S_K_${key}`)), key).toEqual([refused, refused]);
    expect(await both(kit.storeKeeper), 'store keeper').toEqual([refused, refused]);
    expect(await both(kit.cashier), 'cashier').toEqual([noScreen, noScreen]);
    // the screen gives it on an everyone device too
    expect(await both(everyone('S_K_close-daily-sheet')), 'close key, everyone device').toEqual([OK, OK]);
    expect(await both(everyone('S_REPORTS')), 'view-reports, everyone device').toEqual([OK, OK]);
    expect(await both(everyone('S_REPORTS_APPROVAL')), 'view-reports approval, everyone device').toEqual([OK, OK]);
  });
});
