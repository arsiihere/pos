import { afterEach, describe, expect, it } from 'vitest';
import { authSemaphores } from '../../src/auth/admin-session';
import { applyStaffDirectory } from '../../src/auth/apply-directory';
import { adminDeviceCount, deviceProfile } from '../../src/auth/device-profile';
import { swapDirectory } from '../../src/auth/guards';
import { activity, idlePause } from '../../src/auth/session-store';
import { sweepOnce } from '../../src/auth/session-sweeper';
import { EN } from '../../src/lib/strings';
import { PIN } from '../helpers/fixtures';
import { jsonResponse, runPage, textOf } from '../helpers/page-sandbox';
import { pairByRequest } from '../helpers/pair-by-request';
import { HAMZA, KASHIF, OWAIS, pinIn, RIDER_TTL, riderDirectory, riderPhone, seedRiders, setRiderApp } from '../helpers/rider-device';
import { createTestHub, openSession, pairDevice, type TestHub } from '../helpers/test-hub';

// 12r v0.9 tests R5 (RP-1 – RP-3, §11.1) and R16 (RS-3, row H-4): a rider phone from its request to its sign-in.

const HOUR = 3_600_000;
let h: TestHub;
afterEach(async () => {
  await h.close();
  activity.drain();
  activity.drainDevices();
});

async function start(): Promise<void> {
  desk = undefined;
  h = await createTestHub();
  await seedRiders(h);
  setRiderApp(true);
}

let n = 0;
let desk: { deviceId: string; token: string } | undefined; // one admin screen per hub, paired when first needed
/** ApprovePairingRequest / SetDeviceProfile as the hub admin sends them. */
async function admin(command_type: string, path: string, payload: Record<string, unknown>) {
  const device = (desk ??= pairDevice(h, { type: 'tablet' }));
  const session = openSession(h, { kind: 'admin', staffId: 'S_OWNER', deviceId: device.deviceId });
  n += 1;
  return h.app.inject({
    method: 'POST',
    url: `/admin/commands/${path}`,
    headers: { authorization: `Bearer ${device.token}`, 'x-admin-session': session.token },
    payload: { command_id: `cmd-rider-${n}`, tenant_id: 'tenant-a', branch_id: 'branch-1', command_type, payload, occurred_at: h.clock.branchNow(), actor_id: 'S_OWNER', device_id: device.deviceId },
  });
}

async function approve(over: Record<string, unknown>) {
  n += 1;
  h.clock.advance(600_001); // the request before this one has expired (10 may wait at once)
  const created = await h.app.inject({ method: 'POST', url: '/pair/requests', remoteAddress: `10.9.0.${n}`, payload: { device_name: 'Bike', hardware_hint: 'rider' } });
  expect(created.statusCode).toBe(200);
  const { request_id, display_code } = created.json().data as { request_id: string; display_code: string };
  return admin('ApprovePairingRequest', 'approve-pairing-request', { request_id, display_code, device_type: 'rider', device_name: 'Bike', access: 'listed', ...over });
}

const setProfile = (payload: Record<string, unknown>) => admin('SetDeviceProfile', 'set-device-profile', payload);

/** The next directory, as the poller applies it. */
async function applyNext(change: (d: Awaited<ReturnType<typeof riderDirectory>>) => void, version = 2): Promise<void> {
  const next = { ...(await riderDirectory()), directory_version: version };
  change(next);
  h.deps.writer.run((tx) => applyStaffDirectory(tx, next, (dir) => swapDirectory(h.app, dir)));
}

const row = (id: string) => h.deps.db.prepare('SELECT device_type, revoked_at FROM devices WHERE device_id = ?').get(id) as { device_type: string; revoked_at: number | null };
const active = () => h.deps.db.prepare('SELECT COUNT(*) FROM staff_sessions WHERE ended_at IS NULL AND kind = ?').pluck().get('staff');
const failures = () => h.deps.db.prepare('SELECT COALESCE(SUM(failed_count), 0) FROM auth_lockouts').pluck().get();

describe('[12r SW-2] the rider app switched off (12-Q71)', () => {
  it.each([false, undefined])('%s: no rider phone is paired and no rider signs in, nothing is counted; the request waits; another device is as ever; on again, both go', async (off) => {
    await start();
    const phone = riderPhone(h);
    setRiderApp(off);
    const no = await approve({ staff_ids: [KASHIF] });
    expect([no.statusCode, no.json().error]).toMatchObject([409, { code: 'RIDER_APP_OFF' }]);
    const pin = await pinIn(h, phone.token, KASHIF);
    expect([pin.statusCode, pin.json().error]).toMatchObject([409, { code: 'RIDER_APP_OFF' }]);
    expect([active(), failures()]).toEqual([0, 0]);
    expect((await pinIn(h, pairDevice(h, { type: 'tablet' }).token, KASHIF)).statusCode).toBe(200);
    setRiderApp(true);
    expect((await approve({ staff_ids: [KASHIF] })).statusCode).toBe(200);
    expect((await pinIn(h, phone.token, KASHIF, undefined, true)).statusCode).toBe(200);
  });
});

describe('[12r R5] pairing a rider phone (RP-1, RP-2)', () => {
  it('one rider, then three: listed, no screens, no point; the approved answer carries tenant_id and branch_id (H-5)', async () => {
    await start();
    for (const staff_ids of [[KASHIF], [KASHIF, OWAIS, HAMZA]]) {
      const phone = await pairByRequest(h, { device_type: 'rider', hardware_hint: 'rider', profile: { access: 'listed', staff_ids, screens: [] } });
      expect(phone.poll).toMatchObject({ device_type: 'rider', screens: [], station_id: null, tenant_id: 'tenant-a', branch_id: 'branch-1' });
      expect(deviceProfile(phone.deviceId)).toEqual({ access: 'listed', staff_ids: new Set(staff_ids), screens: [], point_id: null, needs_review: false });
      // 01d §3.7: no alert route to a phone that never opens a socket
      expect(h.deps.db.prepare('SELECT COUNT(*) FROM device_bindings WHERE device_id = ?').pluck().get(phone.deviceId)).toBe(0);
    }
  });

  it('everyone, no access, screens, a point, a station, nobody, 21 people or one twice → 400; a stranger → 404; not a rider → 422 RIDER_INVALID; nothing is paired', async () => {
    await start();
    const bad: Array<Record<string, unknown>> = [
      { access: 'everyone' },
      { access: 'everyone', staff_ids: [KASHIF] },
      { access: undefined, staff_ids: [KASHIF] },
      { staff_ids: [KASHIF], screens: ['delivery'] },
      { staff_ids: [KASHIF], point_id: 'P1' },
      { staff_ids: [KASHIF], station_id: 'ST' },
      {},
      { staff_ids: [] },
      { staff_ids: Array.from({ length: 21 }, (_, i) => `S${i}`) },
      { staff_ids: [KASHIF, KASHIF] },
    ];
    for (const over of bad) {
      const res = await approve(over);
      expect([res.statusCode, res.json().error?.code], JSON.stringify(over)).toEqual([400, 'VALIDATION_FAILED']);
    }
    expect((await approve({ staff_ids: ['S_GONE'] })).json().error).toMatchObject({ code: 'STAFF_NOT_FOUND', details: { staff_id: 'S_GONE' } });
    // a cashier (no deliver-orders), and the owner (deliver-orders and dispatch-delivery: 12 R-1)
    for (const id of ['S_CASH', 'S_OWNER']) {
      const res = await approve({ staff_ids: [KASHIF, id] });
      expect([res.statusCode, res.json().error]).toMatchObject([422, { code: 'RIDER_INVALID', details: { rider_staff_id: id } }]);
    }
    expect(h.deps.db.prepare("SELECT COUNT(*) FROM devices WHERE device_type = 'rider'").pluck().get()).toBe(0);
  });

  it('[05a v1.0.21] only a request of the rider app becomes a rider phone: a browser, another kind, or no hint → 422 RIDER_APP_REQUIRED; the request still waits and may be approved as something else', async () => {
    await start();
    for (const [i, hardware_hint] of ([undefined, 'phone', 'tablet'] as const).entries()) {
      const made = await h.app.inject({ method: 'POST', url: '/pair/requests', remoteAddress: `10.8.0.${i + 1}`, payload: { device_name: 'Browser', ...(hardware_hint === undefined ? {} : { hardware_hint }) } });
      const { request_id, display_code } = made.json().data as { request_id: string; display_code: string };
      const ask = (payload: object) => {
        n += 1;
        return admin('ApprovePairingRequest', 'approve-pairing-request', { request_id, display_code, device_name: 'Browser', access: 'listed', staff_ids: [KASHIF], ...payload });
      };
      const no = await ask({ device_type: 'rider' });
      expect([no.statusCode, no.json().error]).toMatchObject([422, { code: 'RIDER_APP_REQUIRED', details: {} }]);
      // a wrong code says only that, as before
      expect((await ask({ device_type: 'rider', display_code: 'ZZZZZZ' })).json().error.code).toBe('PAIRING_REQUEST_NOT_FOUND');
      expect((await ask({ device_type: 'phone', screens: ['dine_in'] })).statusCode).toBe(200);
    }
    expect(h.deps.db.prepare("SELECT COUNT(*) FROM devices WHERE device_type = 'rider'").pluck().get()).toBe(0);
  });

  it('SetDeviceProfile: other riders and a name pass; everyone, screens, a point, nobody or a cashier are refused; the type never changes either way', async () => {
    await start();
    const phone = riderPhone(h);
    const ok = await setProfile({ device_id: phone.deviceId, expected_version: 1, device_name: 'Bike 2', staff_ids: [OWAIS, HAMZA] });
    expect(ok.statusCode, ok.body).toBe(200);
    expect(deviceProfile(phone.deviceId)).toMatchObject({ access: 'listed', staff_ids: new Set([OWAIS, HAMZA]), screens: [] });
    for (const over of [{ access: 'everyone' }, { screens: ['delivery'] }, { point_id: 'P1' }, { staff_ids: [] }]) {
      const res = await setProfile({ device_id: phone.deviceId, expected_version: 2, ...over });
      expect([res.statusCode, res.json().error?.code], JSON.stringify(over)).toEqual([400, 'VALIDATION_FAILED']);
    }
    expect((await setProfile({ device_id: phone.deviceId, expected_version: 2, staff_ids: ['S_CASH'] })).json().error.code).toBe('RIDER_INVALID');
    const tablet = pairDevice(h, { type: 'tablet', profile: { access: 'everyone', screens: ['dine_in'] } });
    expect((await setProfile({ device_id: tablet.deviceId, expected_version: 1, screens: [], access: 'listed', staff_ids: [KASHIF] })).statusCode).toBe(400);
    expect([row(phone.deviceId).device_type, row(tablet.deviceId).device_type]).toEqual(['rider', 'tablet']);
  });

  it('a listed person who lost deliver-orders never blocks an edit: rename, add a rider, take him off; only a person added must be a rider, he too once he is off', async () => {
    await start();
    const phone = riderPhone(h, [KASHIF, OWAIS]);
    await applyNext((d) => (d.staff.find((s) => s.staff_id === KASHIF)!.role_ids = ['R_WAIT']));
    let version = 1;
    const edit = async (over: Record<string, unknown>) => {
      const res = await setProfile({ device_id: phone.deviceId, expected_version: version, ...over });
      if (res.statusCode === 200) version += 1;
      return res;
    };
    expect((await edit({ device_name: 'Bike 9' })).statusCode).toBe(200);
    expect((await edit({ staff_ids: [KASHIF, OWAIS, HAMZA] })).statusCode).toBe(200);
    expect((await edit({ staff_ids: [KASHIF, OWAIS, 'S_CASH'] })).json().error).toMatchObject({ code: 'RIDER_INVALID', details: { rider_staff_id: 'S_CASH' } });
    expect((await edit({ staff_ids: [OWAIS] })).statusCode).toBe(200);
    expect((await edit({ staff_ids: [OWAIS, KASHIF] })).json().error).toMatchObject({ code: 'RIDER_INVALID', details: { rider_staff_id: KASHIF } });
    expect(deviceProfile(phone.deviceId)?.staff_ids).toEqual(new Set([OWAIS]));
  });

  it('[05a M-8] a rider phone never counts as a device that can open hub admin: the admin warning stays, and so does recovery', async () => {
    await start();
    riderPhone(h);
    riderPhone(h, [OWAIS]);
    expect(adminDeviceCount()).toBe(0);
    const tablet = pairDevice(h, { type: 'tablet', profile: { access: 'everyone', screens: ['dine_in'] } });
    expect(adminDeviceCount()).toBe(1);
    const session = openSession(h, { kind: 'admin', staffId: 'S_OWNER', deviceId: tablet.deviceId });
    const res = await h.app.inject({ method: 'GET', url: '/admin/queries/devices', headers: { authorization: `Bearer ${tablet.token}`, 'x-admin-session': session.token } });
    expect(res.json().data.admin_warning).toBe(1);
    // 05a v1.0.20 A-2: who may ride; the owner holds deliver-orders and dispatch-delivery, so not he
    const staff = res.json().data.staff as Array<{ staff_id: string; may_ride: boolean }>;
    expect(staff.filter((s) => s.may_ride).map((s) => s.staff_id)).toEqual([HAMZA, KASHIF, OWAIS]);
    expect(staff.find((s) => s.staff_id === 'S_OWNER')!.may_ride).toBe(false);
  });
});

describe('[12r R5] who stays on it (RP-3)', () => {
  it('a directory change that empties the list revokes the phone, never `everyone`; one person left keeps it', async () => {
    await start();
    const own = riderPhone(h, [KASHIF]);
    const shared = riderPhone(h, [KASHIF, OWAIS]);
    const session = await pinIn(h, own.token, KASHIF);
    expect(session.statusCode).toBe(200);
    await applyNext((d) => (d.staff = d.staff.filter((s) => s.staff_id !== KASHIF)));
    expect(row(own.deviceId).revoked_at).not.toBeNull();
    expect(deviceProfile(own.deviceId)).toBeUndefined();
    expect((await pinIn(h, own.token, KASHIF)).json().error.code).toBe('DEVICE_REVOKED');
    expect(row(shared.deviceId).revoked_at).toBeNull();
    expect(deviceProfile(shared.deviceId)).toMatchObject({ access: 'listed', staff_ids: new Set([OWAIS]) });
  });
});

describe('[12r R5] sign-in on a rider phone (RP-3, §11.1)', () => {
  it('its rider signs in for the role’s 4 h; another rider → DEVICE_ACCESS_DENIED; a takeover is asked for on a shared phone', async () => {
    await start();
    const own = riderPhone(h, [KASHIF]);
    const ok = await pinIn(h, own.token, KASHIF);
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json().data).toMatchObject({ staff_id: KASHIF, idle_ttl_ms: RIDER_TTL, device: { screens: [], access: 'listed', point_id: null }, relay: null });
    expect((await pinIn(h, own.token, OWAIS)).json().error.code).toBe('DEVICE_ACCESS_DENIED');
    const shared = riderPhone(h, [KASHIF, OWAIS]);
    expect((await pinIn(h, shared.token, KASHIF)).statusCode).toBe(200);
    expect((await pinIn(h, shared.token, OWAIS)).json().error.code).toBe('DEVICE_SESSION_ACTIVE');
    expect((await pinIn(h, shared.token, OWAIS, PIN.b, true)).statusCode).toBe(200);
    // a tablet's answer has no relay field
    const tablet = pairDevice(h, { type: 'tablet' });
    expect((await pinIn(h, tablet.token, 'S_MGR')).json().data).not.toHaveProperty('relay');
  });

  it('a listed person without deliver-orders → 403 PERMISSION_DENIED before the PIN is checked: no counter, no argon2 slot asked for; he stays on the list', async () => {
    await start();
    const phone = riderPhone(h, [KASHIF, OWAIS]);
    await applyNext((d) => (d.staff.find((s) => s.staff_id === KASHIF)!.role_ids = ['R_WAIT']));
    const releases = [await authSemaphores(h.app).pin.acquire(1_000), await authSemaphores(h.app).pin.acquire(1_000)];
    for (const pin of ['0000', PIN.b]) {
      const res = await pinIn(h, phone.token, KASHIF, pin); // with every argon2 slot taken a check would answer 503
      expect([res.statusCode, res.json().error]).toMatchObject([403, { code: 'PERMISSION_DENIED', details: { permission: 'deliver-orders' } }]);
    }
    for (const release of releases) release();
    expect(failures()).toBe(0);
    expect(deviceProfile(phone.deviceId)?.staff_ids.has(KASHIF)).toBe(true);
  });

  it('deliver-orders taken away while the PIN is being checked → refused inside the write: no session', async () => {
    await start();
    const phone = riderPhone(h);
    const releases = [await authSemaphores(h.app).pin.acquire(1_000), await authSemaphores(h.app).pin.acquire(1_000)];
    const waiting = pinIn(h, phone.token, KASHIF);
    await new Promise((resolve) => setTimeout(resolve, 50)); // past the first check, waiting for an argon2 slot
    await applyNext((d) => (d.staff.find((s) => s.staff_id === KASHIF)!.role_ids = ['R_WAIT']));
    for (const release of releases) release();
    expect((await waiting).json().error).toMatchObject({ code: 'PERMISSION_DENIED', details: { permission: 'deliver-orders' } });
    expect(active()).toBe(0);
  });
});

describe('[12r R16] a rider session outside the M95 pause (RS-3, H-4)', () => {
  it('hub up 5 h, the phone paired before the boot: sign in, sweep twice → still signed in; 4 h without a tap → ended, polling or not', async () => {
    await start();
    const phone = riderPhone(h);
    const tablet = pairDevice(h, { type: 'tablet' });
    idlePause.boot(h.deps.db, h.clock.branchNow()); // as boot does, over every paired device
    expect(idlePause.state(h.deps.db, phone.deviceId)).toBeUndefined();
    expect(idlePause.state(h.deps.db, tablet.deviceId)).toBeDefined(); // a tablet keeps M95
    h.clock.advance(5 * HOUR);
    const session = await pinIn(h, phone.token, KASHIF);
    expect(session.statusCode).toBe(200);
    for (let i = 0; i < 2; i += 1) {
      h.clock.advance(15_000);
      expect(sweepOnce(h.deps).ended).toEqual([]);
    }
    const poll = () => h.app.inject({ method: 'GET', url: '/queries/staff-roster', headers: { authorization: `Bearer ${phone.token}`, 'x-session-token': session.json().data.session_token as string } });
    h.clock.advance(RIDER_TTL - 30_000);
    expect((await poll()).statusCode).toBe(200);
    expect(sweepOnce(h.deps).ended).toEqual([]); // exactly 4 h
    h.clock.advance(1);
    expect((await poll()).statusCode).toBe(200);
    expect(sweepOnce(h.deps).ended).toEqual([session.json().data.session_id]);
  });
});

describe('[12r A-1] the approve page', () => {
  it('a rider request opens as Rider phone: people only, named after the first, sent without screens; a person who is no rider is said in words', async () => {
    await start();
    const html = (await h.app.inject({ method: 'GET', url: '/admin/approve' })).body;
    const sent: Array<{ payload: Record<string, unknown> }> = [];
    const queries: Record<string, unknown> = {
      '/admin/queries/stations': { stations: [] },
      '/admin/queries/kds-config': { points: [] },
      '/admin/queries/devices': { devices: [], staff: [{ staff_id: 'S_CASH', display_name: 'Cashier', may_ride: false }, { staff_id: KASHIF, display_name: 'Kashif', may_ride: true }], pending_requests: [{ request_id: 'RQ', device_name: '', hardware_hint: 'rider' }] },
    };
    const fetch = (url: string, init?: unknown) => {
      if (queries[url] !== undefined) return Promise.resolve(jsonResponse(200, { data: queries[url] }));
      sent.push(JSON.parse((init as { body: string }).body) as { payload: Record<string, unknown> });
      return Promise.resolve(jsonResponse(422, { error: { code: 'RIDER_INVALID', details: { rider_staff_id: 'S_CASH' } } }));
    };
    const page = await runPage(html, { session: { admin_session_token: 'adm', admin_staff_id: 'S_OWNER', admin_bootstrap: '1', admin_name: 'Owner' }, fetch });
    const form = () => page.findAll((el) => el.tagName === 'form')[0]!;
    const kind = page.find('device_type')!.children.find((el) => el.value === 'rider')!;
    expect(textOf(kind)).toBe('Rider phone');
    // from a counter's form with Everyone picked by hand: the switch still gives a listed phone
    await page.click(page.find('device_type')!.children[0]!);
    await page.click(page.find('screens')!.children[0]!);
    await page.click(kind);
    const shown = (name: string) => page.findAll((el) => el.className.startsWith('pos-field') && !el.hidden && el.children.some((c) => c.name === name)).length > 0;
    expect([shown('staff_ids'), shown('access'), shown('screens'), shown('point_id')]).toEqual([true, false, false, false]);
    page.find('display_code')!.value = 'ABC124';
    await page.submit(form());
    expect(sent).toHaveLength(0);
    expect(textOf(form())).toContain(EN['approve.err_people']);
    expect(page.find('staff_ids')!.children.map((el) => el.value)).toEqual([KASHIF]); // 05a v1.0.20: riders only
    await page.click(page.find('staff_ids')!.children[0]!);
    await page.submit(form());
    expect(sent[0]!.payload).toEqual({ display_code: 'ABC124', device_type: 'rider', device_name: "Kashif's rider phone", access: 'listed', staff_ids: [KASHIF] });
    expect(textOf(page.screen)).toContain(EN['errors.RIDER_INVALID']);
    expect(EN['errors.RIDER_APP_REQUIRED']).toContain('rider app'); // shown the same way
  });
});
