import { INVENTORY_PERMISSIONS, LISTED_ONLY_PERMISSIONS, MONEY_PERMISSIONS, PERMISSIONS, SCREEN_KEYS, SCREEN_PERMISSIONS, type Permission, type Scope } from '@pos/domain';
import { afterEach, describe, expect, it } from 'vitest';
import { deviceProfile, type DeviceProfile } from '../../src/auth/device-profile';
import { currentDirectory } from '../../src/auth/guards';
import { StaffDirectory } from '../../src/auth/staff-directory';
import { ALI, directoryWith } from '../helpers/device-access';
import { statementCounter } from '../helpers/statement-counter';
import { createTestHub, pairDevice, seedDirectory, type TestHub } from '../helpers/test-hub';

// 05a §3.3a (00 §3.6, row H-3): the session view `directory.forSession(session)` masks the session's own grants on an
// `everyone` device (or a device with no profile, v1.0.1 R-1); listed devices, the bootstrap admin and other staff
// ids resolve unmasked. In memory, no statement.

const LISTED = new Set<Permission>(LISTED_ONLY_PERMISSIONS);
const MONEY = new Set<Permission>(MONEY_PERMISSIONS);
/** 08 v1.4.5 S1b-1, 14 v0.3 P-43: what the Inventory and the Suppliers screen give, none of these devices has one;
 * ⚠️ 21 v0.6 R-23: and change-order, which D_EVERYONE's Takeaway screen gives and D_LISTED's Manager screen does not */
const SCREEN = new Set<Permission>(Object.values(SCREEN_PERMISSIONS).flat());
const OTHER = PERMISSIONS.filter((p) => !LISTED.has(p) && !MONEY.has(p) && !SCREEN.has(p));

const S_ALL = 'S_ALL'; // every permission allowed, scope my_floors
const S_ALL2 = 'S_ALL2'; // the same grants, another person
const S_REQ = 'S_REQ'; // every permission requires_approval
const S_DEN = 'S_DEN'; // every permission allowed, every listed-only and money one denied
const S_NONE = 'S_NONE'; // no role

function grants(grant_type: 'allowed' | 'requires_approval', scope: Scope) {
  return PERMISSIONS.map((permission) => ({
    permission,
    grant_type,
    approver_role_ids: grant_type === 'allowed' ? [] : ['R_ALL'],
    scope,
  }));
}

const staff = (staff_id: string, role_ids: string[], denied_permissions: string[] = []) => ({
  staff_id,
  display_name: staff_id,
  pin_hash: 'h',
  role_ids,
  denied_permissions,
  lead_staff_id: null,
  floor_ids: [],
});

const dir = StaffDirectory.fromInput({
  directory_version: 7,
  roles: [
    { role_id: 'R_ALL', name: 'All', session_idle_ttl_ms: 600_000, permissions: grants('allowed', 'my_floors') },
    { role_id: 'R_REQ', name: 'Req', session_idle_ttl_ms: 300_000, permissions: grants('requires_approval', 'branch') },
  ],
  staff: [
    staff(S_ALL, ['R_ALL']),
    staff(S_ALL2, ['R_ALL']),
    staff(S_REQ, ['R_REQ']),
    staff(S_DEN, ['R_ALL'], [...LISTED_ONLY_PERMISSIONS, ...MONEY_PERMISSIONS]),
    staff(S_NONE, []),
  ],
  responsibilities: [],
});

const EVERYONE: DeviceProfile = { access: 'everyone', staff_ids: new Set(), screens: ['takeaway'], point_id: null, needs_review: false };
const LISTED_DEV: DeviceProfile = { access: 'listed', staff_ids: new Set([S_ALL]), screens: ['manager'], point_id: null, needs_review: false };
const profiles: Record<string, DeviceProfile> = { D_EVERYONE: EVERYONE, D_LISTED: LISTED_DEV };
const profileOf = (id: string): DeviceProfile | undefined => profiles[id];

function expectEveryoneTable(view: { resolve(s: string, p: Permission): unknown }, staffId: string, scope: Scope): void {
  for (const p of LISTED_ONLY_PERMISSIONS) expect(view.resolve(staffId, p), p).toEqual({ grant: 'not_granted', masked: 'listed_only' });
  for (const p of MONEY_PERMISSIONS) {
    expect(view.resolve(staffId, p), p).toEqual({ grant: 'requires_approval', approver_role_ids: [], scope, masked: 'downgraded' });
  }
  for (const p of OTHER) expect(view.resolve(staffId, p), p).toEqual(dir.resolve(staffId, p));
}

/** `screens`: the view's own person on a device with these screens, which alone give the permissions of a screen */
function expectUnmasked(view: { resolve(s: string, p: Permission): unknown }, staffId: string, screens?: DeviceProfile['screens']): void {
  const given = new Set((screens ?? []).flatMap((x) => SCREEN_PERMISSIONS[x] ?? []));
  const own = (p: Permission) => (given.has(p) ? { grant: 'allowed', scope: 'branch' } : { grant: 'not_granted' });
  for (const p of PERMISSIONS) expect(view.resolve(staffId, p), p).toEqual(screens !== undefined && SCREEN.has(p) ? own(p) : dir.resolve(staffId, p));
}

describe('[05a §3.3a] StaffDirectory.forSession', () => {
  it('[05a #4] everyone device: each listed-only `allowed` → not_granted / listed_only, each money `allowed` → downgraded (scope kept), others unchanged', () => {
    expectEveryoneTable(dir.forSession({ staff_id: S_ALL, device_id: 'D_EVERYONE' }, profileOf), S_ALL, 'my_floors');
  });

  it('[05a #4] everyone device: `requires_approval`, `denied` and `not_granted` grants are unchanged', () => {
    for (const s of [S_REQ, S_DEN, S_NONE]) expectUnmasked(dir.forSession({ staff_id: s, device_id: 'D_EVERYONE' }, profileOf), s, EVERYONE.screens);
    expect(dir.forSession({ staff_id: S_REQ, device_id: 'D_EVERYONE' }, profileOf).resolve(S_REQ, 'void-item')).toEqual({
      grant: 'requires_approval',
      approver_role_ids: ['R_ALL'],
      scope: 'branch',
    });
    expect(dir.forSession({ staff_id: S_DEN, device_id: 'D_EVERYONE' }, profileOf).resolve(S_DEN, 'manage-devices')).toEqual({ grant: 'denied' });
  });

  it('[05a #4] listed device and bootstrap session (no device) are unmasked', () => {
    expectUnmasked(dir.forSession({ staff_id: S_ALL, device_id: 'D_LISTED' }, profileOf), S_ALL, LISTED_DEV.screens);
    expectUnmasked(dir.forSession({ staff_id: S_ALL, device_id: null }, profileOf), S_ALL);
  });

  it('[05a #4] another staff id is never masked; a station session (no staff) masks nothing', () => {
    expectUnmasked(dir.forSession({ staff_id: S_ALL, device_id: 'D_EVERYONE' }, profileOf), S_ALL2);
    expectUnmasked(dir.forSession({ staff_id: null, device_id: 'D_EVERYONE' }, profileOf), S_ALL);
  });

  it('[05a §3.3a] hasAdmin, adminPermissions and permissionsOf go through the mask; other reads delegate', () => {
    const view = dir.forSession({ staff_id: S_ALL, device_id: 'D_EVERYONE' }, profileOf);
    expect(dir.hasAdmin(S_ALL)).toBe(true);
    expect(view.hasAdmin(S_ALL)).toBe(false);
    expect(view.hasAdmin(S_ALL2)).toBe(true);
    // ⚠️ 08c v1.1 (00 row H-1): + view-reports, through the same mask (not listed-only: kept)
    expect(view.adminPermissions(S_ALL)).toEqual({ 'manage-devices': false, 'manage-staff': false, 'manage-fiscal-settings': false, 'close-business-day': true, 'view-reports': true });
    const map = view.permissionsOf(S_ALL);
    for (const p of PERMISSIONS) expect(map[p], p).toEqual(view.resolve(S_ALL, p));
    expect(view.version).toBe(7);
    expect(view.get(S_ALL)).toEqual(dir.get(S_ALL));
    expect(view.list()).toEqual(dir.list());
    expect(view.ttlFor(S_ALL)).toBe(600_000);
    expect(view.roleNames(S_ALL)).toEqual(['All']);
  });

  it('[05a §3.3a] the view reads the profile at each resolve (an edit applies to an open view)', () => {
    let current: DeviceProfile | undefined = LISTED_DEV;
    const view = dir.forSession({ staff_id: S_ALL, device_id: 'D_X' }, () => current);
    expect(view.resolve(S_ALL, 'manage-devices').grant).toBe('allowed');
    current = EVERYONE;
    expect(view.resolve(S_ALL, 'manage-devices')).toEqual({ grant: 'not_granted', masked: 'listed_only' });
  });
});

describe('[08 #45; S1b-1, 05a v1.0.16] the Inventory screen gives the five', () => {
  const STORE: DeviceProfile = { ...EVERYONE, screens: ['takeaway', 'inventory'] };
  const by: Record<string, DeviceProfile> = { ...profiles, D_STORE: STORE, D_STORE_LISTED: { ...STORE, access: 'listed', staff_ids: new Set([S_NONE]) } };
  const five = (s: { staff_id: string | null; device_id: string | null; kind?: string }, staffId: string) => {
    const view = dir.forSession(s, (id) => by[id]);
    return INVENTORY_PERMISSIONS.map((p) => view.resolve(staffId, p));
  };
  const all = (r: unknown) => INVENTORY_PERMISSIONS.map(() => r);

  it('with the screen: allowed for the branch, whatever the role and the access', () => {
    for (const device_id of ['D_STORE', 'D_STORE_LISTED'])
      for (const s of [S_ALL, S_REQ, S_NONE]) expect(five({ staff_id: s, device_id, kind: 'staff' }, s), `${device_id} ${s}`).toEqual(all({ grant: 'allowed', scope: 'branch' }));
  });

  it('without the screen, or with no profile: not granted, whatever the role', () => {
    for (const device_id of ['D_EVERYONE', 'D_LISTED', 'D_NONE']) expect(five({ staff_id: S_ALL, device_id }, S_ALL), device_id).toEqual(all({ grant: 'not_granted' }));
  });

  it('a denial wins, alone; an unknown person stays not granted', () => {
    const denied = StaffDirectory.fromInput({
      directory_version: 1,
      roles: [],
      staff: [staff('S_ONE', [], ['close-daily-sheet'])],
      responsibilities: [],
    }).forSession({ staff_id: 'S_ONE', device_id: 'D_STORE' }, (id) => by[id]);
    expect(denied.resolve('S_ONE', 'close-daily-sheet')).toEqual({ grant: 'denied' });
    expect(denied.resolve('S_ONE', 'receive-stock')).toEqual({ grant: 'allowed', scope: 'branch' });
    expect(five({ staff_id: 'S_GONE', device_id: 'D_STORE' }, 'S_GONE')).toEqual(all({ grant: 'not_granted' }));
  });

  it('an admin session, a station session, no device and another person resolve by role', () => {
    const byRole = all({ grant: 'allowed', scope: 'my_floors' });
    expect(five({ staff_id: S_ALL, device_id: 'D_EVERYONE', kind: 'admin' }, S_ALL)).toEqual(byRole);
    expect(five({ staff_id: S_ALL, device_id: 'D_EVERYONE', kind: 'station' }, S_ALL)).toEqual(byRole);
    expect(five({ staff_id: S_ALL, device_id: null }, S_ALL)).toEqual(byRole);
    expect(five({ staff_id: S_NONE, device_id: 'D_STORE' }, S_ALL)).toEqual(byRole);
    expect(five({ staff_id: S_NONE, device_id: 'D_STORE', kind: 'admin' }, S_NONE)).toEqual(all({ grant: 'not_granted' }));
  });

  it('every other permission is as without the screen', () => {
    const [a, b] = ['D_EVERYONE', 'D_STORE'].map((device_id) => dir.forSession({ staff_id: S_ALL, device_id }, (id) => by[id]));
    const five = new Set<Permission>(INVENTORY_PERMISSIONS);
    for (const p of PERMISSIONS.filter((x) => !five.has(x))) expect(b!.resolve(S_ALL, p), p).toEqual(a!.resolve(S_ALL, p));
  });
});

describe('[21 R-23, 01b v1.28 CO-1, 05a v1.0.22 CO-1] change-order comes from the screen of the device', () => {
  const FIVE = ['dine_in', 'takeaway', 'parking', 'delivery', 'cashier'] as const;
  const on = (d: StaffDirectory, screens: DeviceProfile['screens'], staffId: string, access: 'everyone' | 'listed' = 'everyone') =>
    d.forSession({ staff_id: staffId, device_id: 'D_X', kind: 'staff' }, () => ({ ...EVERYONE, access, screens })).resolve(staffId, 'change-order');

  it('each of the five screens gives it alone, whatever the role; every other screen does not', () => {
    for (const screen of SCREEN_KEYS)
      for (const s of [S_ALL, S_REQ, S_NONE])
        expect(on(dir, [screen], s), `${screen} ${s}`).toEqual((FIVE as readonly string[]).includes(screen) ? { grant: 'allowed', scope: 'branch' } : { grant: 'not_granted' });
    expect(on(dir, ['manager', 'pass', 'cashier'], S_NONE, 'listed')).toEqual({ grant: 'allowed', scope: 'branch' });
  });

  it('a personal "Never allow" still blocks', () => {
    const d = StaffDirectory.fromInput({ directory_version: 1, roles: [], staff: [staff('S_ONE', [], ['change-order'])], responsibilities: [] });
    expect(on(d, [...FIVE], 'S_ONE')).toEqual({ grant: 'denied' });
  });
});

describe('[05a RF-1] a staff device with no profile masks like `everyone` (v1.0.1 R-1)', () => {
  const cleanups: Array<() => Promise<void>> = [];
  afterEach(async () => {
    for (const cleanup of cleanups.splice(0)) await cleanup();
  });

  async function hub(): Promise<TestHub> {
    const h = await createTestHub();
    cleanups.push(() => h.close());
    await seedDirectory(h, await directoryWith());
    return h;
  }

  it('[05a RF-1] tablet, cashier_kiosk and phone with no profile: every listed-only entry not_granted / listed_only, every money entry downgraded; no statement', async () => {
    const h = await hub();
    const raw = currentDirectory(h.app);
    const devices = [
      pairDevice(h, { type: 'tablet' }).deviceId,
      pairDevice(h, { type: 'cashier_kiosk' }).deviceId,
      pairDevice(h, { type: 'phone', ownerStaffId: ALI }).deviceId,
    ];
    const counter = statementCounter(h.deps.db);
    for (const deviceId of devices) {
      expect(deviceProfile(deviceId)).toBeUndefined();
      const view = raw.forSession({ staff_id: ALI, device_id: deviceId }, deviceProfile);
      for (const p of LISTED_ONLY_PERMISSIONS) {
        if (raw.resolve(ALI, p).grant !== 'allowed') continue; // Manager lacks manage-roles
        expect(view.resolve(ALI, p), `${deviceId} ${p}`).toEqual({ grant: 'not_granted', masked: 'listed_only' });
      }
      for (const p of MONEY_PERMISSIONS) {
        expect(view.resolve(ALI, p), `${deviceId} ${p}`).toEqual({ grant: 'requires_approval', approver_role_ids: [], scope: 'branch', masked: 'downgraded' });
      }
      for (const p of OTHER) expect(view.resolve(ALI, p), p).toEqual(raw.resolve(ALI, p));
    }
    expect(counter.count).toBe(0);
  });
});
