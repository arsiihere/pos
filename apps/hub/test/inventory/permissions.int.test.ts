// 08 v1.4 Part D §10.2 test 19 (permissions sweep), S15, §3.2, §4.5 B-1 / D-1, with the v1.0.1 patch (Dp-4, Dp-9);
// 08d plan c3. Every 08d command and query built on this base, through the real hub pipeline on the sheet kit (P0.6):
//  - session kind: the four move / count commands and `inventory-day` are device-only (§6, m-19);
//  - static permission (pipeline, §3.2): without its key → `403 PERMISSION_DENIED { permission }` before any read (the
//    handler never runs: an unknown item or a missing `inventory` key still answers 403, never 404 / 409);
//  - the S15 key map: `receive-stock` → ReceiveGoods + ReceiveTransfer, `record-waste` → RecordWaste,
//    `count-inventory` → RecordCount; `reverse-inventory-entry` and `close-daily-sheet` open none of the four;
//    `inventory-day` opens for any of the five (§6.6);
//  - `close-daily-sheet` is listed-only (05a D-1): on an `everyone` device it is masked (Dp-4's named-day waste → 403;
//    a person holding only it no longer opens the day view), the four other keys are not;
//  - Owner / Manager defaults (B-1): both pass every 08d command's static check and open the day view.
// ReverseInventoryEntry (h5), CloseDailySheet (c1), the sheet queries (c2) and the cloud 0029 grant (cl1) are not on this
// base: the `it.todo` entries at the end name them. The cloud half of #19 (roles API 422 on `requires_approval`, the
// default role list) is apps/cloud/test/inventory/permissions.int.test.ts.
import type { Permission } from '@pos/domain';
import type { BranchConfig, DirectoryInput } from '@pos/events';
import { afterEach, describe, expect, it } from 'vitest';
import { resetFiscalAdapters } from '../../src/billing/fiscal/port';
import { currentConfigEntry, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { post, signInOn, STAFF, type Reply, type Who } from '../billing/fixtures';
import { pinHash } from '../helpers/fixtures';
import { endSessionNow, openSession, pairDevice, seedDirectory } from '../helpers/test-hub';
import { meterCommand } from './fixtures/meters';
import { nextSheetDay, SHEET_KEYS, sheetDirectory, startSheetKit, SX, type SheetKit } from './fixtures/sheet';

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

/** One role and one person per 08d key ("K-<key>"), added to sheetDirectory() (a new directory version). */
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
        denied_permissions: [],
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

/** 05a §3.3: a staff device whose profile is `everyone` (offers the inventory screen), and `staffId`'s session on it. */
function onEveryoneDevice(k: SheetKit, staffId: string): Who {
  const device = pairDevice(k.hub, { type: 'tablet', name: 'Store tablet', profile: { access: 'everyone', screens: ['inventory'] } });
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

  it('[08d #19] static permission: the Cashier (no 08d key) → 403 PERMISSION_DENIED { permission: <S15 key> } before any read — an unknown item and a missing inventory key both still answer 403', async () => {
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

  it('[08d #19] close-daily-sheet is listed-only (D-1): on an everyone device the Manager\'s cooked waste on yesterday (Dp-4) → 403 close-daily-sheet, on his listed device → 200; the four other keys still work there', async () => {
    kit = await startSheetKit();
    const { closed } = await nextSheetDay(kit);
    const everyone = onEveryoneDevice(kit, STAFF.manager);
    const yesterday = { stage: 'cooked', stock_item_id: SX.payeCooked, unit_name: 'piece', qty_num: 1, reason: 'burnt', business_day_id: closed.business_day_id };
    const masked = await post(kit.hub, everyone, 'record-waste', 'RecordWaste', yesterday, 'perm-everyone-waste');
    expect([masked.status, masked.error?.code, masked.error?.details], JSON.stringify(masked.error)).toEqual([403, 'PERMISSION_DENIED', { permission: 'close-daily-sheet', grant: 'not_granted' }]);
    expect(inventoryEvents()).toBe(0);
    // the four other keys are not listed-only: the Manager passes their static checks on the everyone device
    for (const c of COMMANDS) {
      const meter = meterCommand(kit.hub, c.path);
      expectPassedStatic(await send(everyone, c), c, meter, 0);
    }
    expect(await dayView(everyone)).toEqual({ status: 200, code: undefined });
    // the same act on the Manager's listed device is accepted
    const listed = await post(kit.hub, kit.manager, 'record-waste', 'RecordWaste', yesterday, 'perm-listed-waste');
    expect(listed.status, JSON.stringify(listed.error)).toBe(200);
    expect(inventoryEvents()).toBe(1);
  });

  it('[08d #19] close-daily-sheet is listed-only (D-1): a person holding only it opens inventory-day on a listed device, not on an everyone device (the mask leaves no S15 key)', async () => {
    kit = await startSheetKit();
    const people = await singleKeyPeople(kit);
    expect(await dayView(people('close-daily-sheet'))).toEqual({ status: 200, code: undefined });
    expect(await dayView(onEveryoneDevice(kit, 'S_K_close-daily-sheet'))).toEqual({
      status: 403,
      code: 'PERMISSION_DENIED',
      details: { permission: 'receive-stock', grant: 'not_granted' },
    });
  });

  // Not on this base (the re-cut onto module-08d-2 brings them in):
  it.todo('[08d #19] ReverseInventoryEntry (h5): reverse-inventory-entry reverses one\'s own entry and another\'s through ctx.directory; refused on an everyone device');
  it.todo('[08d #19] CloseDailySheet (c1): a store keeper (no close-daily-sheet) cannot close; CloseDailySheet is refused on an everyone device');
  it.todo('[08d #19] daily-sheet / daily-sheets (c2): each needs close-daily-sheet or view-reports');
  it.todo('[08d #19] cloud 0029 (cl1, B-1 §5.1): an existing tenant\'s Owner and Manager (by default_key) are granted the five 08d keys');
});
