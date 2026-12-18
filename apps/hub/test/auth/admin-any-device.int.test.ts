import { afterEach, describe, expect, it } from 'vitest';
import { PIN } from '../helpers/fixtures';
import { createTestHub, pairDevice, seedDirectory, type TestHub } from '../helpers/test-hub';

// ⚠️ 05a v1.0.14 HA-1 – HA-4, 00 v1.21 HP-1, HP-5 (QA28, owner ruling 16): hub admin is a screen on any paired staff
// device, by role; an admin session is never masked; 3-min idle on a shared device; LAN only; an expired session says why.

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

async function open(): Promise<TestHub> {
  const hub = await createTestHub();
  cleanups.push(() => hub.close());
  await seedDirectory(hub);
  return hub;
}

function login(hub: TestHub, token: string, staffId: string, pin: string, ip?: string) {
  return hub.app.inject({
    method: 'POST',
    url: '/admin/auth',
    headers: { authorization: `Bearer ${token}` },
    payload: { staff_id: staffId, pin },
    ...(ip === undefined ? {} : { remoteAddress: ip }),
  });
}

function adminGet(hub: TestHub, deviceToken: string, sessionToken: string, url: string) {
  return hub.app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${deviceToken}`, 'x-admin-session': sessionToken } });
}

const EVERYONE = { access: 'everyone' as const, staff_ids: [], screens: ['takeaway', 'cashier', 'manager'] as const };

describe('[05a v1.0.14 HA-1] admin sign-in on any paired staff device', () => {
  it('a manager signs in on an everyone counter, on a listed device that does not list them, and on a device with no profile', async () => {
    const hub = await open();
    const counter = pairDevice(hub, { type: 'cashier_kiosk', profile: { ...EVERYONE, screens: [...EVERYONE.screens] } });
    const aliPhone = pairDevice(hub, { type: 'phone', profile: { access: 'listed', staff_ids: ['S_CASH'], screens: ['dine_in'] } });
    const bare = pairDevice(hub, { type: 'tablet' });
    for (const device of [counter, aliPhone, bare]) {
      const res = await login(hub, device.token, 'S_MGR', PIN.b);
      expect(res.statusCode, device.deviceId).toBe(200);
      expect(res.json().data.permissions['manage-devices']).toBe(true);
    }
  });

  it('the roster on an everyone device lists every admin by role, never a non-admin', async () => {
    const hub = await open();
    const counter = pairDevice(hub, { type: 'cashier_kiosk', profile: { ...EVERYONE, screens: [...EVERYONE.screens] } });
    const res = await hub.app.inject({ method: 'GET', url: '/admin/login-roster', headers: { authorization: `Bearer ${counter.token}` } });
    expect(res.statusCode).toBe(200);
    const ids = (res.json().data.staff as Array<{ staff_id: string }>).map((s) => s.staff_id).sort();
    expect(ids).toEqual(['S_MGR', 'S_OWNER']);
  });

  it('a person without access-hub-admin is refused (PERMISSION_DENIED, no listed_device_only reason)', async () => {
    const hub = await open();
    const counter = pairDevice(hub, { type: 'cashier_kiosk', profile: { ...EVERYONE, screens: [...EVERYONE.screens] } });
    const res = await login(hub, counter.token, 'S_CASH', PIN.c);
    expect(res.statusCode).toBe(403);
    expect(res.json().error).toMatchObject({ code: 'PERMISSION_DENIED', details: { permission: 'access-hub-admin' } });
    expect(res.json().error.details.reason).toBeUndefined();
  });
});

describe('[05a v1.0.14 HA-2] an admin session is never masked; a staff session on the same device still is', () => {
  it('admin queries and manage-devices work from an everyone counter', async () => {
    const hub = await open();
    const counter = pairDevice(hub, { type: 'cashier_kiosk', profile: { ...EVERYONE, screens: [...EVERYONE.screens] } });
    const token = (await login(hub, counter.token, 'S_MGR', PIN.b)).json().data.admin_session_token as string;
    const devices = await adminGet(hub, counter.token, token, '/admin/queries/devices');
    expect(devices.statusCode).toBe(200);
    const me = await adminGet(hub, counter.token, token, '/admin/queries/admin-session');
    expect(me.statusCode).toBe(200);
    expect(me.json().data).toMatchObject({ staff_id: 'S_MGR', idle_ttl_ms: 180_000, permissions: { 'manage-devices': true } });
    const pin = await hub.app.inject({ method: 'POST', url: '/auth/pin', headers: { authorization: `Bearer ${counter.token}` }, payload: { staff_id: 'S_MGR', pin: PIN.b } });
    expect(pin.statusCode).toBe(200);
    const session = await hub.app.inject({ method: 'GET', url: '/queries/session', headers: { authorization: `Bearer ${counter.token}`, 'x-session-token': pin.json().data.session_token } });
    expect(session.json().data.permissions['approve-void']).toMatchObject({ grant: 'not_granted', masked: 'listed_only' });
  });
});

describe('[05a v1.0.14 HA-3] 3-min idle on a shared device; the role TTL on the person’s own device', () => {
  it('shown = stored: the sign-in answer, the session row and admin-session agree', async () => {
    const hub = await open();
    const counter = pairDevice(hub, { type: 'cashier_kiosk', profile: { ...EVERYONE, screens: [...EVERYONE.screens] } });
    const own = pairDevice(hub, { type: 'phone', profile: { access: 'listed', staff_ids: ['S_MGR'], screens: ['manager'] } });
    for (const [device, ttl] of [[counter, 180_000], [own, 3_600_000]] as const) {
      const data = (await login(hub, device.token, 'S_MGR', PIN.b)).json().data;
      expect(data.idle_ttl_ms).toBe(ttl);
      const row = hub.deps.db.prepare('SELECT idle_ttl_ms FROM staff_sessions WHERE session_id = ?').get(data.session_id) as { idle_ttl_ms: number };
      expect(row.idle_ttl_ms).toBe(ttl);
    }
  });

  it('after 3 min idle on the counter the session is gone and the 401 says idle (HP-5)', async () => {
    const hub = await open();
    const counter = pairDevice(hub, { type: 'cashier_kiosk', profile: { ...EVERYONE, screens: [...EVERYONE.screens] } });
    const token = (await login(hub, counter.token, 'S_MGR', PIN.b)).json().data.admin_session_token as string;
    hub.clock.advance(181_000);
    const first = await adminGet(hub, counter.token, token, '/admin/queries/sessions');
    expect(first.statusCode).toBe(401);
    expect(first.json().error).toMatchObject({ code: 'ADMIN_SESSION_REQUIRED', details: { reason: 'idle' } });
    const again = await adminGet(hub, counter.token, token, '/admin/queries/sessions');
    expect(again.json().error.details.reason).toBe('idle');
    const none = await adminGet(hub, counter.token, 'nope', '/admin/queries/sessions');
    expect(none.json().error.details.reason).toBe('missing');
  });

  it('a logged-out session says ended (HP-5)', async () => {
    const hub = await open();
    const counter = pairDevice(hub, { type: 'cashier_kiosk', profile: { ...EVERYONE, screens: [...EVERYONE.screens] } });
    const token = (await login(hub, counter.token, 'S_MGR', PIN.b)).json().data.admin_session_token as string;
    await hub.app.inject({ method: 'POST', url: '/admin/auth/logout', headers: { authorization: `Bearer ${counter.token}`, 'x-admin-session': token }, payload: {} });
    const res = await adminGet(hub, counter.token, token, '/admin/queries/sessions');
    expect(res.json().error).toMatchObject({ code: 'ADMIN_SESSION_REQUIRED', details: { reason: 'ended' } });
  });
});

describe('[05a v1.0.14 HA-4] LAN only, attempt limit, audited', () => {
  it('a guest-network address is refused before the PIN', async () => {
    const hub = await open();
    const counter = pairDevice(hub, { type: 'cashier_kiosk', profile: { ...EVERYONE, screens: [...EVERYONE.screens] } });
    const res = await login(hub, counter.token, 'S_MGR', PIN.b, '192.168.20.5');
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe('GUEST_NETWORK_FORBIDDEN');
  });

  it('wrong PINs lock the person out (PIN_LOCKED_OUT) after the configured failures', async () => {
    const hub = await open();
    const counter = pairDevice(hub, { type: 'cashier_kiosk', profile: { ...EVERYONE, screens: [...EVERYONE.screens] } });
    for (let i = 0; i < hub.deps.config.auth.pin_max_failures; i += 1) expect((await login(hub, counter.token, 'S_MGR', '0000')).statusCode).toBe(401);
    const locked = await login(hub, counter.token, 'S_MGR', PIN.b);
    expect(locked.statusCode).toBe(429);
  });

  it('an admin sign-in is an audit row admin_signed_in on the device', async () => {
    const hub = await open();
    const counter = pairDevice(hub, { type: 'cashier_kiosk', profile: { ...EVERYONE, screens: [...EVERYONE.screens] } });
    await login(hub, counter.token, 'S_MGR', PIN.b);
    const row = hub.deps.db.prepare(`SELECT actor_staff_id, device_id, subject_type, subject_id FROM audit_entries WHERE action = 'admin_signed_in'`).get();
    expect(row).toEqual({ actor_staff_id: 'S_MGR', device_id: counter.deviceId, subject_type: 'device', subject_id: counter.deviceId });
  });
});
