import { afterEach, describe, expect, it } from 'vitest';
import { ALI, directoryWith, withProfile } from '../helpers/device-access';
import { swapDirectory } from '../../src/auth/guards';
import { StaffDirectory } from '../../src/auth/staff-directory';
import { createTestHub, openSession, pairDevice, seedDirectory, type TestHub } from '../helpers/test-hub';

// 05a §3.3a (00 §3.6 row H-3): the admin guard (`requireAdmin` -> `hasAdmin`) and the direct routes that resolve for
// their session (`print/routes.ts` `requireManageDevices`) read the session's view. Their 403 details do not change
// (N-6: no `reason`). §10 #4b printer half, #4d 403 half.

interface Seat {
  deviceId: string;
  deviceToken: string;
  adminToken: string;
}

describe('[05a §3.3a] admin guard and direct routes through the session view', () => {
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

  // An admin session bound to the device, as `/admin/auth` writes it.
  function seat(h: TestHub, access: 'everyone' | 'listed'): Seat {
    const profile = access === 'listed' ? { access, staff_ids: [ALI], screens: ['manager' as const] } : { access, screens: ['manager' as const] };
    const device = pairDevice(h, { type: 'tablet', profile });
    const admin = openSession(h, { kind: 'admin', staffId: ALI, deviceId: device.deviceId, legacyProfile: false });
    return { deviceId: device.deviceId, deviceToken: device.token, adminToken: admin.token };
  }

  const headers = (s: Seat) => ({ authorization: `Bearer ${s.deviceToken}`, 'x-admin-session': s.adminToken });
  const devices = (h: TestHub, s: Seat) => h.app.inject({ method: 'GET', url: '/admin/queries/devices', headers: headers(s) });
  const printTest = (h: TestHub, s: Seat) =>
    h.app.inject({ method: 'POST', url: '/admin/print/test', headers: headers(s), payload: { printer_id: 'no-such-printer' } });
  const fiscal = (h: TestHub, s: Seat) => h.app.inject({ method: 'GET', url: '/admin/queries/fiscal-credentials', headers: headers(s) });

  // ⚠️ Changed by 05a v1.0.14 (HA-2, QA28 owner ruling 16): an admin session is never masked; the guard and the direct
  // routes read the person's role on any paired device. Was: an `everyone` / no-profile device → 403.
  it('[05a v1.0.14 HA-2] an admin session bound to a device switched to `everyone` keeps working (unmasked); a role without access-hub-admin → 403, details unchanged', async () => {
    const h = await hub();
    const s = seat(h, 'listed');
    expect((await devices(h, s)).statusCode).toBe(200);
    withProfile(h, s.deviceId, { access: 'everyone', screens: ['manager'] });
    expect((await devices(h, s)).statusCode).toBe(200);
    swapDirectory(h.app, StaffDirectory.fromInput(await directoryWith({ Ali: ['Cashier'], Bilal: ['Cashier'] })));
    const res = await devices(h, s);
    expect(res.statusCode).toBe(403);
    expect(res.json().error).toEqual(expect.objectContaining({ code: 'PERMISSION_DENIED', details: { permission: 'access-hub-admin' } }));
  });

  it('[05a v1.0.14 HA-2] an admin session on a device with no profile and the bootstrap admin session are not masked', async () => {
    const h = await hub();
    const bare = pairDevice(h, { type: 'cashier_kiosk' });
    const admin = openSession(h, { kind: 'admin', staffId: ALI, deviceId: bare.deviceId, legacyProfile: false });
    expect((await devices(h, { deviceId: bare.deviceId, deviceToken: bare.token, adminToken: admin.token })).statusCode).toBe(200);
    const bootstrap = openSession(h, { kind: 'admin', staffId: ALI });
    const boot = await h.app.inject({ method: 'GET', url: '/admin/queries/devices', headers: { 'x-admin-session': bootstrap.token } });
    expect(boot.statusCode).toBe(200);
  });

  it('[05a v1.0.14 HA-2] printer route from an admin session on an `everyone` device passes the permission step', async () => {
    const h = await hub();
    expect((await printTest(h, seat(h, 'everyone'))).json().error.code).toBe('PRINTER_NOT_FOUND');
    expect((await printTest(h, seat(h, 'listed'))).json().error.code).toBe('PRINTER_NOT_FOUND');
  });

  it('[05a #4b] the in-handler checks read the current directory: a role change after the guard passed → the printer route and the fiscal query answer 403 with their own details', async () => {
    const h = await hub();
    const s = seat(h, 'everyone');
    // The change lands between the guard (onRequest) and the handler: only the handler's own check can refuse. Ali keeps
    // access-hub-admin (a role with only that permission), so the guard alone would pass.
    const adminOnly = await directoryWith({ Ali: ['Manager'], Bilal: ['Cashier'] });
    const mgr = adminOnly.roles.find((r) => r.role_id === 'R_MGR')!;
    mgr.permissions = mgr.permissions.filter((p) => p.permission === 'access-hub-admin');
    let flip = false;
    h.app.addHook('preHandler', async () => {
      if (!flip) return;
      flip = false;
      swapDirectory(h.app, StaffDirectory.fromInput(adminOnly));
    });
    const restore = async () => swapDirectory(h.app, StaffDirectory.fromInput(await directoryWith()));

    flip = true;
    const printer = await printTest(h, s);
    expect(printer.statusCode).toBe(403);
    expect(printer.json().error).toEqual(expect.objectContaining({ code: 'PERMISSION_DENIED', details: { permission: 'manage-devices', grant: 'not_granted' } }));

    await restore();
    flip = true;
    const credentials = await fiscal(h, s);
    expect(credentials.statusCode).toBe(403);
    expect(credentials.json().error).toEqual(
      expect.objectContaining({ code: 'PERMISSION_DENIED', details: { permission: 'manage-fiscal-settings', grant: 'not_granted' } }),
    );
  });
});
