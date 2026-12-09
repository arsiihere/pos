import { issueAdminBootstrap } from '../../src/auth/bootstrap-tokens';
import { afterEach, describe, expect, it } from 'vitest';
import { aDirectory, PIN } from '../helpers/fixtures';
import { createTestHub, pairDevice, seedDirectory, type TestHub } from '../helpers/test-hub';

const cleanups: Array<() => Promise<void>> = [];

describe('first-admin bootstrap', () => {
  afterEach(async () => {
    for (const cleanup of cleanups.splice(0)) await cleanup();
  });

  it('[00 §10 #92] one admin session without a device; second use 401; after 30 min 401; 10 wrong PINs from one IP → 429 IP_LOCKED_OUT; the page reads location.hash and calls replaceState, and never sends the token in a URL query', async () => {
    const hub = await open();
    const issued = issue(hub);
    const opened = await bootstrap(hub, issued.token, 'S_OWNER', PIN.a);
    expect(opened.statusCode).toBe(200);
    const body = opened.json().data;
    const session = hub.deps.db
      .prepare('SELECT device_id, kind FROM staff_sessions WHERE session_id = ?')
      .get(body.session_id) as { device_id: string | null; kind: string };
    expect(session).toEqual({ device_id: null, kind: 'admin' });
    const started = hub.deps.db
      .prepare(`SELECT device_id FROM events WHERE event_type = 'SessionStarted' ORDER BY seq DESC LIMIT 1`)
      .get() as { device_id: string };
    expect(started.device_id).toBe('hub-admin');

    const again = await bootstrap(hub, issued.token, 'S_OWNER', PIN.a);
    expect(again.statusCode).toBe(401);
    expect(again.json().error.code).toBe('PAIRING_TOKEN_INVALID');

    const expiring = issue(hub);
    hub.clock.advance(1_800_000);
    const expired = await bootstrap(hub, expiring.token, 'S_OWNER', PIN.a);
    expect(expired.statusCode).toBe(401);
    expect(expired.json().error.code).toBe('PAIRING_TOKEN_INVALID');

    hub.deps.config.auth.pin_max_failures = 100;
    const fresh = issue(hub);
    for (let i = 0; i < 10; i += 1) {
      const wrong = await bootstrap(hub, fresh.token, 'S_OWNER', '0000');
      expect(wrong.statusCode).toBe(401);
      expect(wrong.json().error.code).toBe('PIN_INVALID');
    }
    const locked = await bootstrap(hub, fresh.token, 'S_OWNER', '0000');
    expect(locked.statusCode).toBe(429);
    expect(locked.json().error.code).toBe('IP_LOCKED_OUT');
    const otherIp = await bootstrap(hub, fresh.token, 'S_OWNER', '0000', '203.0.113.9');
    expect(otherIp.statusCode).toBe(401);
    expect(otherIp.json().error.code).toBe('PIN_INVALID');

    const page = await hub.app.inject({ method: 'GET', url: '/admin/bootstrap' });
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('location.hash');
    expect(page.body).toContain('history.replaceState');
    expect(page.body).toContain('X-Admin-Bootstrap');
    expect(page.body).toContain("sessionStorage.setItem('admin_session_token'");
    // M83: localStorage holds only the language and location.search is read only for ?lang=.
    expect(page.body.match(/localStorage\.setItem\('[^']*'/g)).toEqual(["localStorage.setItem('pos-lang'"]);
    expect(page.body).not.toContain('?t=');
    expect(page.body).not.toMatch(/location\.search\)\.get\('t'\)/);
  });

  it('[00 §10 #147] M89: /admin/auth and /admin/auth/bootstrap return the effective admin permissions', async () => {
    const hub = await createTestHub();
    cleanups.push(() => hub.close());
    const directory = await aDirectory();
    for (const staff of directory.staff) if (staff.staff_id === 'S_MGR') staff.denied_permissions = ['manage-staff', 'manage-fiscal-settings', 'close-business-day'];
    await seedDirectory(hub, directory);
    const owner = await bootstrap(hub, issue(hub).token, 'S_OWNER', PIN.a);
    // ⚠️ 08c v1.1 (00 row H-1): + view-reports (allowed or requires_approval)
    expect(owner.json().data.permissions).toEqual({ 'manage-devices': true, 'manage-staff': true, 'manage-fiscal-settings': true, 'close-business-day': true, 'view-reports': true });
    // 05a §3.5: `/admin/auth` signs in only on a listed device, and only its people
    const tablet = pairDevice(hub, { type: 'tablet', profile: { access: 'listed', staff_ids: ['S_MGR'], screens: ['manager'] } });
    const manager = await hub.app.inject({
      method: 'POST',
      url: '/admin/auth',
      headers: { authorization: `Bearer ${tablet.token}` },
      payload: { staff_id: 'S_MGR', pin: PIN.b },
    });
    expect(manager.statusCode).toBe(200);
    expect(manager.json().data.permissions).toEqual({ 'manage-devices': true, 'manage-staff': false, 'manage-fiscal-settings': false, 'close-business-day': false, 'view-reports': true });
  });

  it('[05 R-37] each of manage-fiscal-settings and close-business-day is true or false on its own in the admin permissions', async () => {
    for (const [denied, want] of [
      ['close-business-day', { 'manage-fiscal-settings': true, 'close-business-day': false }],
      ['manage-fiscal-settings', { 'manage-fiscal-settings': false, 'close-business-day': true }],
    ] as const) {
      const hub = await createTestHub();
      cleanups.push(() => hub.close());
      const directory = await aDirectory();
      for (const staff of directory.staff) if (staff.staff_id === 'S_MGR') staff.denied_permissions = [denied];
      await seedDirectory(hub, directory);
      // 05a §3.5: `/admin/auth` signs in only on a listed device, and only its people
      const tablet = pairDevice(hub, { type: 'tablet', profile: { access: 'listed', staff_ids: ['S_MGR'], screens: ['manager'] } });
      const manager = await hub.app.inject({ method: 'POST', url: '/admin/auth', headers: { authorization: `Bearer ${tablet.token}` }, payload: { staff_id: 'S_MGR', pin: PIN.b } });
      expect(manager.statusCode, denied).toBe(200);
      // ⚠️ 08c v1.1 (00 row H-1): + view-reports
      expect(manager.json().data.permissions, denied).toEqual({ 'manage-devices': true, 'manage-staff': true, 'view-reports': true, ...want });
    }
  });
});

async function open(): Promise<TestHub> {
  const hub = await createTestHub();
  cleanups.push(() => hub.close());
  await seedDirectory(hub);
  return hub;
}

function issue(hub: TestHub): { token: string } {
  return hub.deps.writer.run((tx) =>
    issueAdminBootstrap(tx, 'setup', { clock: hub.deps.clock, ids: hub.deps.ids, secrets: hub.deps.secrets }),
  ).result;
}

function bootstrap(hub: TestHub, token: string, staffId: string, pin: string, remoteAddress?: string) {
  return hub.app.inject({
    method: 'POST',
    url: '/admin/auth/bootstrap',
    remoteAddress,
    payload: { bootstrap_token: token, staff_id: staffId, pin },
  });
}
