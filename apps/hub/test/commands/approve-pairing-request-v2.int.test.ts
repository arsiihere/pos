import { aBranchConfig } from '@pos/events/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { deviceProfile, adminDeviceCount } from '../../src/auth/device-profile';
import { jsonResponse, runPage, textOf } from '../helpers/page-sandbox';
import { registerStationValidator } from '../../src/auth/station-validator';
import { sha256hex } from '../../src/lib/hash';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { signInOn, withProfile } from '../helpers/device-access';
import { aDirectory } from '../helpers/fixtures';
import { createTestHub, openSession, pairDevice, seedDirectory, type TestHub } from '../helpers/test-hub';

// 05a §6.3 (00 §6.32 changed), H-1, M-3; plan task 15. ApprovePairingRequest v2: every device type, the profile in
// the payload, `sessionKind: 'both'`; the token routes are gone.

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
  registerStationValidator(() => false);
  swapBranchConfig(null);
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

type Hub = TestHub;
interface Approver {
  url: string;
  headers: Record<string, string>;
  deviceId: string;
}

async function open(directory?: Awaited<ReturnType<typeof aDirectory>>): Promise<Hub> {
  const hub = await createTestHub();
  cleanups.push(() => hub.close());
  await seedDirectory(hub, directory);
  const base = aBranchConfig();
  const point = base.points[0]!;
  const config = { ...base, points: [{ ...point, point_id: 'P1', is_archived: false }, { ...point, point_id: 'P_OLD', name: 'Old pass', is_archived: true }] };
  swapBranchConfig({ config, snapshotHash: 'f'.repeat(64), configVersion: config.config_version, snapshotSchemaVersion: 4, appliedAt: hub.clock.branchNow() });
  return hub;
}

/** An admin session (S_OWNER) on a listed tablet: `/admin/commands/…`. */
function adminApprover(hub: Hub): Approver {
  const device = pairDevice(hub, { type: 'tablet', profile: { access: 'listed', staff_ids: ['S_OWNER'], screens: ['manager'] } });
  const session = openSession(hub, { kind: 'admin', staffId: 'S_OWNER', deviceId: device.deviceId });
  return {
    url: '/admin/commands/approve-pairing-request',
    headers: { authorization: `Bearer ${device.token}`, 'x-admin-session': session.token },
    deviceId: device.deviceId,
  };
}

/** A staff session (S_OWNER) on a device with the given profile: `/commands/…`. */
function staffApprover(hub: Hub, profile: Parameters<typeof withProfile>[2]): Approver {
  const device = pairDevice(hub, { type: 'tablet', profile });
  const session = signInOn(hub, device.deviceId, 'S_OWNER');
  return {
    url: '/commands/approve-pairing-request',
    headers: { authorization: `Bearer ${device.token}`, 'x-session-token': session.token },
    deviceId: device.deviceId,
  };
}

let nextIp = 1;
async function request(hub: Hub, hint?: string): Promise<{ request_id: string; display_code: string; poll_secret: string }> {
  const res = await hub.app.inject({
    method: 'POST',
    url: '/pair/requests',
    remoteAddress: `10.9.0.${nextIp++}`,
    payload: { device_name: 'screen', ...(hint === undefined ? {} : { hardware_hint: hint }) },
  });
  expect(res.statusCode).toBe(200);
  return res.json().data;
}

function approve(hub: Hub, who: Approver, payload: Record<string, unknown>, commandId = `cmd-${nextIp++}`) {
  return hub.app.inject({
    method: 'POST',
    url: who.url,
    headers: who.headers,
    payload: {
      command_id: commandId,
      tenant_id: 'tenant-a',
      branch_id: 'branch-1',
      command_type: 'ApprovePairingRequest',
      payload,
      occurred_at: hub.clock.branchNow(),
      actor_id: 'S_OWNER',
      device_id: who.deviceId,
    },
  });
}

const count = (hub: Hub, sql: string, ...args: unknown[]) => hub.deps.db.prepare(sql).pluck().get(...args) as number;
const events = (hub: Hub, type: string, streamId: string) =>
  hub.deps.db
    .prepare('SELECT payload, actor_id FROM events WHERE event_type = ? AND stream_id = ? ORDER BY seq')
    .all(type, streamId)
    .map((row) => {
      const r = row as { payload: string; actor_id: string | null };
      return { ...(JSON.parse(r.payload) as Record<string, unknown>), actor_id: r.actor_id };
    });

const envelope = (hub: Hub, type: string, streamId: string) =>
  hub.deps.db.prepare('SELECT stream_type, stream_id, device_id, actor_id FROM events WHERE event_type = ? AND stream_id = ?').all(type, streamId);

const STAFF_CASES = [
  { device_type: 'phone', access: 'listed', staff_ids: ['S_WAIT'], screens: ['dine_in'] },
  { device_type: 'tablet', access: 'everyone', screens: ['dine_in', 'manager'] },
  { device_type: 'cashier_kiosk', access: 'everyone', screens: ['takeaway', 'cashier', 'manager'] },
  { device_type: 'tablet', access: 'listed', staff_ids: ['S_MGR', 'S_CASH'], screens: ['pass', 'dine_in'], point_id: 'P1' },
] as const;

describe('ApprovePairingRequest v2 (05a §6.3)', () => {
  it('[05a #1] phone, tablet, kiosk and kds pair through /pair/requests + approve: device with no owner, DevicePaired + DeviceProfileSet { approved, v1, needs_review false }, poll token works, result per §6.3; the token routes answer 404 ROUTE_NOT_FOUND', async () => {
    const hub = await open();
    registerStationValidator((_tx, id) => id === 'STATION-1');
    const admin = adminApprover(hub);
    for (const c of STAFF_CASES) {
      const req = await request(hub, c.device_type);
      const { device_type, ...profile } = c;
      const res = await approve(hub, admin, { request_id: req.request_id, display_code: req.display_code, device_type, device_name: `My ${device_type}`, ...profile });
      expect(res.statusCode, device_type).toBe(200);
      const result = res.json().data.result as Record<string, unknown>;
      expect(result).toEqual({ device_id: result.device_id, device_type, station_id: null, screens: c.screens, access: c.access });
      const id = result.device_id as string;
      expect(hub.deps.db.prepare('SELECT device_type, device_name, owner_staff_id, paired_by, point_id FROM devices WHERE device_id = ?').get(id)).toEqual({
        device_type,
        device_name: `My ${device_type}`,
        owner_staff_id: null,
        paired_by: 'S_OWNER',
        point_id: 'point_id' in c ? c.point_id : null,
      });
      expect(events(hub, 'DevicePaired', id)).toEqual([
        { device_id: id, device_name: `My ${device_type}`, device_type, station_id: null, owner_staff_id: null, pairing_token_id: null, pairing_request_id: req.request_id, actor_id: 'S_OWNER' },
      ]);
      expect(events(hub, 'DeviceProfileSet', id)).toEqual([
        {
          device_id: id,
          device_name: `My ${device_type}`,
          access: c.access,
          staff_ids: 'staff_ids' in c ? c.staff_ids : [],
          screens: c.screens,
          point_id: 'point_id' in c ? c.point_id : null,
          profile_version: 1,
          cause: 'approved',
          needs_review: false,
          actor_id: 'S_OWNER',
        },
      ]);
      // the envelopes: stream hub / device_id; DevicePaired names the new device (00 §6.32), DeviceProfileSet the approver's
      expect(envelope(hub, 'DevicePaired', id)).toEqual([{ stream_type: 'hub', stream_id: id, device_id: id, actor_id: 'S_OWNER' }]);
      expect(envelope(hub, 'DeviceProfileSet', id)).toEqual([{ stream_type: 'hub', stream_id: id, device_id: admin.deviceId, actor_id: 'S_OWNER' }]);
      // §6.3 step 5: the deviceProfile map is refreshed by the time the response is out.
      expect(deviceProfile(id)).toMatchObject({ access: c.access, screens: c.screens, needs_review: false });
      expect([...deviceProfile(id)!.staff_ids].sort()).toEqual('staff_ids' in c ? [...c.staff_ids].sort() : []);
      const polled = await hub.app.inject({ method: 'GET', url: `/pair/requests/${req.request_id}`, headers: { 'x-poll-secret': req.poll_secret } });
      expect(polled.json().data).toMatchObject({ status: 'approved', device_id: id, device_type, screens: c.screens });
      const token = polled.json().data.device_token as string;
      expect(sha256hex(token)).toBe(hub.deps.db.prepare('SELECT token_hash FROM devices WHERE device_id = ?').pluck().get(id));
      expect(JSON.stringify(res.json())).not.toContain(token);
    }

    const kdsReq = await request(hub, 'kds');
    const kds = await approve(hub, admin, { request_id: kdsReq.request_id, display_code: kdsReq.display_code, device_type: 'kds', device_name: 'Tandoor', station_id: 'STATION-1' });
    expect(kds.statusCode).toBe(200);
    const kdsId = kds.json().data.result.device_id as string;
    expect(kds.json().data.result).toEqual({ device_id: kdsId, device_type: 'kds', station_id: 'STATION-1', screens: [], access: null });
    expect(events(hub, 'DeviceProfileSet', kdsId)).toEqual([]);
    expect(count(hub, 'SELECT COUNT(*) FROM device_profiles WHERE device_id = ?', kdsId)).toBe(0);

    // H-1: the token routes are gone.
    const pair = await hub.app.inject({ method: 'POST', url: '/devices/pair', payload: { pairing_token: 'x', pair_request_id: 'y', device_name: 'z', device_type: 'tablet' } });
    expect(pair.statusCode).toBe(404);
    expect(pair.json().error.code).toBe('ROUTE_NOT_FOUND');
    const generate = await hub.app.inject({
      method: 'POST',
      url: '/admin/commands/generate-device-pairing-token',
      headers: admin.headers,
      payload: { command_id: 'cmd-gen', tenant_id: 'tenant-a', branch_id: 'branch-1', command_type: 'GenerateDevicePairingToken', payload: { device_type: 'tablet' }, occurred_at: hub.clock.branchNow(), actor_id: 'S_OWNER', device_id: admin.deviceId },
    });
    expect(generate.statusCode).toBe(404);
    expect(generate.json().error.code).toBe('ROUTE_NOT_FOUND');
  });

  it('[05a RF-1] every non-kds device approved has a profile; none is left without one', async () => {
    const hub = await open();
    const admin = adminApprover(hub);
    for (const c of STAFF_CASES) {
      const req = await request(hub);
      const { device_type, ...profile } = c;
      expect((await approve(hub, admin, { display_code: req.display_code, request_id: req.request_id, device_type, device_name: 'D', ...profile })).statusCode).toBe(200);
    }
    const approved = hub.deps.db.prepare('SELECT device_id FROM pair_requests WHERE device_id IS NOT NULL').pluck().all() as string[];
    expect(approved).toHaveLength(STAFF_CASES.length);
    expect(
      count(
        hub,
        `SELECT COUNT(*) FROM devices d LEFT JOIN device_profiles p ON p.device_id = d.device_id
          WHERE d.device_type <> 'kds' AND p.device_id IS NULL AND d.device_id IN (SELECT device_id FROM pair_requests WHERE device_id IS NOT NULL)`,
      ),
    ).toBe(0);
    for (const id of approved) expect(deviceProfile(id), id).toBeDefined();
  });

  it('[05a #2] a wrong display code → 404 PAIRING_REQUEST_NOT_FOUND and nothing written; a request id from the QR with no code → 400', async () => {
    const hub = await open();
    const admin = adminApprover(hub);
    const req = await request(hub);
    const before = { devices: count(hub, 'SELECT COUNT(*) FROM devices'), events: count(hub, 'SELECT COUNT(*) FROM events') };
    const wrong = await approve(hub, admin, { request_id: req.request_id, display_code: 'ZZZZZZ', device_type: 'tablet', device_name: 'T', access: 'everyone', screens: ['dine_in'] });
    expect(wrong.statusCode).toBe(404);
    expect(wrong.json().error.code).toBe('PAIRING_REQUEST_NOT_FOUND');
    const noCode = await approve(hub, admin, { request_id: req.request_id, device_type: 'tablet', device_name: 'T', access: 'everyone', screens: ['dine_in'] });
    expect(noCode.statusCode).toBe(400);
    expect(noCode.json().error.code).toBe('VALIDATION_FAILED');
    expect({ devices: count(hub, 'SELECT COUNT(*) FROM devices'), events: count(hub, 'SELECT COUNT(*) FROM events') }).toEqual(before);
    expect(count(hub, 'SELECT COUNT(*) FROM pair_requests WHERE approved_at IS NOT NULL')).toBe(0);
  });

  it('[05a #13 approve half] [05a §6.3 step 3] pass without point_id → 400 point_id; cashier on a phone → 400 screens; unknown person → 404 STAFF_NOT_FOUND; archived or unknown point → 404 POINT_NOT_FOUND; payload shape → 400; nothing written', async () => {
    const hub = await open();
    registerStationValidator((_tx, id) => id === 'STATION-1');
    const admin = adminApprover(hub);
    const req = await request(hub);
    const base = { request_id: req.request_id, display_code: req.display_code, device_name: 'D' };
    const before = { devices: count(hub, 'SELECT COUNT(*) FROM devices'), events: count(hub, 'SELECT COUNT(*) FROM events') };
    const cases: Array<[Record<string, unknown>, number, string, Record<string, unknown> | null]> = [
      [{ device_type: 'tablet', access: 'everyone', screens: ['pass', 'dine_in'] }, 400, 'VALIDATION_FAILED', { field: 'point_id' }],
      [{ device_type: 'tablet', access: 'everyone', screens: ['dine_in'], point_id: 'P1' }, 400, 'VALIDATION_FAILED', { field: 'point_id' }],
      [{ device_type: 'phone', access: 'listed', staff_ids: ['S_WAIT'], screens: ['cashier'] }, 400, 'VALIDATION_FAILED', { field: 'screens' }],
      [{ device_type: 'tablet', access: 'everyone', screens: ['dine_in', 'suppliers'] }, 400, 'VALIDATION_FAILED', { field: 'screens' }], // 14 v0.3 P-43
      [{ device_type: 'phone', access: 'listed', staff_ids: ['S_NOBODY'], screens: ['dine_in'] }, 404, 'STAFF_NOT_FOUND', { staff_id: 'S_NOBODY' }],
      [{ device_type: 'tablet', access: 'everyone', screens: ['pass'], point_id: 'P_OLD' }, 404, 'POINT_NOT_FOUND', { point_id: 'P_OLD' }],
      [{ device_type: 'tablet', access: 'everyone', screens: ['pass'], point_id: 'P_NONE' }, 404, 'POINT_NOT_FOUND', { point_id: 'P_NONE' }],
      // payload shape (Zod): kds ⇒ station, nothing of a profile; staff ⇒ access + screens; listed ⇔ staff_ids
      [{ device_type: 'tablet', access: 'listed', screens: ['dine_in'] }, 400, 'VALIDATION_FAILED', null],
      [{ device_type: 'tablet', access: 'everyone', staff_ids: ['S_MGR'], screens: ['dine_in'] }, 400, 'VALIDATION_FAILED', null],
      [{ device_type: 'tablet', access: 'listed', staff_ids: ['S_MGR', 'S_MGR'], screens: ['dine_in'] }, 400, 'VALIDATION_FAILED', null],
      [{ device_type: 'tablet', access: 'everyone', screens: ['dine_in', 'dine_in'] }, 400, 'VALIDATION_FAILED', null],
      [{ device_type: 'tablet', access: 'everyone', screens: [] }, 400, 'VALIDATION_FAILED', null],
      [{ device_type: 'tablet', screens: ['dine_in'] }, 400, 'VALIDATION_FAILED', null],
      [{ device_type: 'tablet', access: 'everyone' }, 400, 'VALIDATION_FAILED', null],
      [{ device_type: 'tablet', access: 'everyone', screens: ['dine_in'], station_id: 'STATION-1' }, 400, 'VALIDATION_FAILED', null],
      [{ device_type: 'kds', station_id: 'STATION-1', access: 'everyone', screens: ['dine_in'] }, 400, 'VALIDATION_FAILED', null],
      [{ device_type: 'kds' }, 400, 'VALIDATION_FAILED', null],
      [{ device_type: 'tablet', access: 'everyone', screens: ['dine_in'], device_name: '' }, 400, 'VALIDATION_FAILED', null],
      [{ device_type: 'tablet', access: 'everyone', screens: ['dine_in'], device_name: 'x'.repeat(41) }, 400, 'VALIDATION_FAILED', null],
    ];
    for (const [payload, status, code, details] of cases) {
      const res = await approve(hub, admin, { ...base, ...payload });
      expect(res.statusCode, JSON.stringify(payload)).toBe(status);
      expect(res.json().error.code, JSON.stringify(payload)).toBe(code);
      if (details !== null) expect(res.json().error.details, JSON.stringify(payload)).toMatchObject(details);
    }
    expect({ devices: count(hub, 'SELECT COUNT(*) FROM devices'), events: count(hub, 'SELECT COUNT(*) FROM events') }).toEqual(before);
    // the same request is still approvable once the profile is right
    expect((await approve(hub, admin, { ...base, device_type: 'tablet', access: 'everyone', screens: ['pass'], point_id: 'P1' })).statusCode).toBe(200);
  });

  it('[05a #24] on /commands from a listed staff session with manage-devices and no access-hub-admin → 200; the bootstrap admin session approves on /admin/commands', async () => {
    const directory = await aDirectory();
    directory.staff.find((s) => s.staff_id === 'S_OWNER')!.denied_permissions = ['access-hub-admin'];
    const hub = await open(directory);
    const staff = staffApprover(hub, { access: 'listed', staff_ids: ['S_OWNER'], screens: ['manager'] });
    const req = await request(hub);
    const res = await approve(hub, staff, { request_id: req.request_id, display_code: req.display_code, device_type: 'phone', device_name: 'Ali phone', access: 'listed', staff_ids: ['S_WAIT'], screens: ['dine_in'] });
    expect(res.statusCode).toBe(200);
    expect(count(hub, 'SELECT COUNT(*) FROM device_people WHERE device_id = ?', res.json().data.result.device_id)).toBe(1);

    const hub2 = await open();
    const bootstrap = openSession(hub2, { kind: 'admin', staffId: 'S_OWNER' });
    const who: Approver = { url: '/admin/commands/approve-pairing-request', headers: { 'x-admin-session': bootstrap.token }, deviceId: 'hub-admin' };
    const req2 = await request(hub2);
    const viaBootstrap = await approve(hub2, who, { request_id: req2.request_id, display_code: req2.display_code, device_type: 'cashier_kiosk', device_name: 'Counter 1', access: 'everyone', screens: ['takeaway', 'cashier', 'manager'] });
    expect(viaBootstrap.statusCode).toBe(200);
    expect(viaBootstrap.json().data.result).toMatchObject({ device_type: 'cashier_kiosk', access: 'everyone' });
    const bootId = viaBootstrap.json().data.result.device_id as string;
    expect(envelope(hub2, 'DeviceProfileSet', bootId)).toEqual([{ stream_type: 'hub', stream_id: bootId, device_id: 'hub-admin', actor_id: 'S_OWNER' }]);
  });

  it('[05a #4a] ApprovePairingRequest on /commands from a listed device works; from an everyone device → 403 listed_device_only, nothing written', async () => {
    const hub = await open();
    const listed = staffApprover(hub, { access: 'listed', staff_ids: ['S_OWNER'], screens: ['manager'] });
    const everyone = staffApprover(hub, { access: 'everyone', screens: ['manager'] });
    const req = await request(hub);
    const payload = { request_id: req.request_id, display_code: req.display_code, device_type: 'tablet', device_name: 'T', access: 'everyone', screens: ['dine_in'] };
    const before = count(hub, 'SELECT COUNT(*) FROM events');
    const denied = await approve(hub, everyone, payload);
    expect(denied.statusCode).toBe(403);
    expect(denied.json().error).toMatchObject({ code: 'PERMISSION_DENIED', details: { permission: 'manage-devices', reason: 'listed_device_only' } });
    expect(count(hub, 'SELECT COUNT(*) FROM events')).toBe(before);
    expect(count(hub, 'SELECT COUNT(*) FROM pair_requests WHERE approved_at IS NOT NULL')).toBe(0);
    expect((await approve(hub, listed, payload)).statusCode).toBe(200);
  });

  it('[05a RF-3] a double approve of one request: the same command_id → D32 replay; a second command (the other route) → 404; exactly one devices row and one DeviceProfileSet', async () => {
    const hub = await open();
    const admin = adminApprover(hub);
    const staff = staffApprover(hub, { access: 'listed', staff_ids: ['S_OWNER'], screens: ['manager'] });
    const req = await request(hub);
    const payload = { request_id: req.request_id, display_code: req.display_code, device_type: 'tablet', device_name: 'T', access: 'everyone', screens: ['dine_in'] };
    const devicesBefore = count(hub, 'SELECT COUNT(*) FROM devices');
    const first = await approve(hub, staff, payload, 'cmd-double');
    expect(first.statusCode).toBe(200);
    const replay = await approve(hub, staff, payload, 'cmd-double');
    expect(replay.statusCode).toBe(200);
    expect(replay.headers['idempotent-replay']).toBe('true');
    expect(replay.json()).toEqual(first.json());
    const second = await approve(hub, admin, payload, 'cmd-double-admin');
    expect(second.statusCode).toBe(404);
    expect(second.json().error.code).toBe('PAIRING_REQUEST_NOT_FOUND');
    const byCode = await approve(hub, admin, { ...payload, request_id: undefined }, 'cmd-double-code');
    expect(byCode.statusCode).toBe(404);
    expect(count(hub, 'SELECT COUNT(*) FROM devices')).toBe(devicesBefore + 1);
    const id = first.json().data.result.device_id as string;
    expect(count(hub, `SELECT COUNT(*) FROM events WHERE event_type = 'DevicePaired' AND stream_id = ?`, id)).toBe(1);
    expect(count(hub, `SELECT COUNT(*) FROM events WHERE event_type = 'DeviceProfileSet' AND stream_id = ?`, id)).toBe(1);
    expect(count(hub, 'SELECT COUNT(*) FROM device_profiles WHERE device_id = ?', id)).toBe(1);
  });

  it('[05a §6.3 Statements] request read (1), INSERT devices, UPDATE pair_requests, appends (2 for a staff device, 1 for kds), pending read for the close (1) + the close (AlertClosed: the only request); no statement for the step 3 checks', async () => {
    const hub = await open();
    registerStationValidator((_tx, id) => id === 'STATION-1');
    const admin = adminApprover(hub);
    const record = (): { sql: string[]; stop(): void } => {
      const sql: string[] = [];
      const db = hub.deps.db;
      const prepare = db.prepare.bind(db);
      db.prepare = ((text: string) => {
        const statement = prepare(text);
        for (const method of ['get', 'all', 'run'] as const) {
          const original = (statement[method] as (...a: unknown[]) => unknown).bind(statement);
          (statement as unknown as Record<string, unknown>)[method] = (...args: unknown[]) => {
            sql.push(text.replace(/\s+/g, ' ').trim());
            return original(...args);
          };
        }
        return statement;
      }) as typeof db.prepare;
      return { sql, stop: () => void (db.prepare = prepare) };
    };
    const own = (sql: string[]) => ({
      requestReads: sql.filter((s) => /^SELECT \w.* FROM pair_requests WHERE/.test(s)).length,
      // 05a §3.10 (task 26): the pending read for the `device_waiting` close
      pendingReads: sql.filter((s) => /^SELECT \( ?SELECT COUNT\(\*\) FROM pair_requests WHERE/.test(s)).length,
      deviceInserts: sql.filter((s) => s.startsWith('INSERT INTO devices ')).length,
      requestUpdates: sql.filter((s) => s.startsWith('UPDATE pair_requests SET approved_at')).length,
      appends: sql.filter((s) => s.startsWith('INSERT INTO events')).length,
      // the step 3 checks read the directory and the 01a config from memory
      staffOrPointReads: sql.filter((s) => /FROM (staff|staff_roles|points|branch_config|config_\w+)\b(?! *WHERE token_hash)/.test(s) && !s.includes('FROM staff_sessions')).length,
    });
    for (const [payload, appends] of [
      // + 1 append: AlertClosed of `device_waiting` (each request is the only pending one)
      [{ device_type: 'phone', access: 'listed', staff_ids: ['S_WAIT', 'S_MGR'], screens: ['pass', 'dine_in'], point_id: 'P1' }, 3],
      [{ device_type: 'kds', station_id: 'STATION-1' }, 2],
    ] as const) {
      const req = await request(hub);
      const rec = record();
      const res = await approve(hub, admin, { request_id: req.request_id, display_code: req.display_code, device_name: 'D', ...payload });
      rec.stop();
      expect(res.statusCode).toBe(200);
      expect(own(rec.sql), payload.device_type).toEqual({ requestReads: 1, pendingReads: 1, deviceInserts: 1, requestUpdates: 1, appends, staffOrPointReads: 0 });
    }
  });
});

describe('/admin/approve form (05a §6.3, §8, D-3; plan task 33)', () => {
  /** The page's fetch, answered by the real hub (bootstrap admin: no device token). */
  const realFetch = (hub: Hub, sent: Array<Record<string, unknown>> = []) => async (url: string, init?: unknown) => {
    const req = (init ?? {}) as { method?: string; headers?: Record<string, string>; body?: string };
    if (req.body !== undefined && url.endsWith('/approve-pairing-request')) sent.push((JSON.parse(req.body) as { payload: Record<string, unknown> }).payload);
    const res = await hub.app.inject({
      method: (req.method ?? 'GET') as 'GET' | 'POST',
      url,
      headers: req.headers ?? {},
      ...(req.body === undefined ? {} : { payload: JSON.parse(req.body) as Record<string, unknown> }),
    });
    return jsonResponse(res.statusCode, res.json());
  };
  const setup = async () => {
    const hub = await open();
    const bootstrap = openSession(hub, { kind: 'admin', staffId: 'S_OWNER' });
    const session = { admin_session_token: bootstrap.token, admin_staff_id: 'S_OWNER', admin_bootstrap: '1', admin_name: 'Owner' };
    const html = (await hub.app.inject({ method: 'GET', url: '/admin/approve' })).body;
    return { hub, session, html };
  };
  const tile = (page: Awaited<ReturnType<typeof runPage>>, group: string, value: string) => page.find(group)!.children.find((el) => el.value === value)!;

  // 00 v1.21 HP-5 (QA28 #75): the bootstrap session idles out while the form is open → the page says the session ended
  // and where admin opens (the Hub console), never 00-F02 "This device must be paired again".
  it('[00 v1.21 HP-5] a bootstrap tab whose admin session idled out says where to open admin, not "must be paired again"', async () => {
    const { hub, session, html } = await setup();
    hub.clock.advance(3_600_001);
    const page = await runPage(html, { session, fetch: realFetch(hub) });
    await page.settle();
    const text = textOf(page.body);
    expect(text).toContain('Admin session ended — open Hub admin on a paired screen (on the hub computer: the Hub console)');
    expect(text).not.toContain('paired again');
  });
  const pressed = (page: Awaited<ReturnType<typeof runPage>>, group: string) => page.find(group)!.children.filter((el) => el.getAttribute('aria-pressed') === 'true').map((el) => el.value);

  it('[05a v1.0.14 HA-9] (QA28 #6) the suggested name is the next free one: fresh hub "Counter 1"; with Counter 1 and Tablet 1 paired, "Counter 2" and "Tablet 2"', async () => {
    const { hub, session, html } = await setup();
    const nameFor = async (index: number) => {
      const page = await runPage(html, { session, fetch: realFetch(hub) });
      await page.settle();
      await page.click(page.find('device_type')!.children[index]!);
      return page.find('device_name')!.value;
    };
    expect(await nameFor(0)).toBe('Counter 1');
    expect(await nameFor(1)).toBe('Tablet 1');
    pairDevice(hub, { name: 'Counter 1', type: 'cashier_kiosk' });
    pairDevice(hub, { name: 'Tablet 1', type: 'tablet' });
    expect(await nameFor(0)).toBe('Counter 2');
    expect(await nameFor(1)).toBe('Tablet 2');
  });

  it('[05a v1.0.14 HA-10] (QA28 #7) switching the screen type keeps chosen access, people and screens; a screen the type lacks is dropped and the form says so', async () => {
    const { hub, session, html } = await setup();
    const page = await runPage(html, { session, fetch: realFetch(hub) });
    await page.settle();
    await page.click(page.find('device_type')!.children[0]!); // cashier screen: everyone, takeaway + cashier + manager
    expect(pressed(page, 'screens')).toEqual(['takeaway', 'cashier', 'manager']);
    await page.click(tile(page, 'access', 'listed'));
    await page.click(tile(page, 'staff_ids', 'S_OWNER'));
    await page.click(tile(page, 'screens', 'dine_in'));
    await page.click(page.find('device_type')!.children[2]!); // phone: no Cash desk
    expect(pressed(page, 'access')).toEqual(['listed']);
    expect(pressed(page, 'staff_ids')).toEqual(['S_OWNER']);
    expect(pressed(page, 'screens').sort()).toEqual(['dine_in', 'manager', 'takeaway']);
    const note = page.findAll((el) => el.getAttribute('data-kind-note') !== null)[0]!;
    expect(note.hidden).toBe(false);
    expect(textOf(note)).toBe('Cash desk is not offered on a phone — taken off.');
    await page.click(page.find('device_type')!.children[1]!); // tablet keeps all three, no note
    expect(pressed(page, 'screens').sort()).toEqual(['dine_in', 'manager', 'takeaway']);
    expect(note.hidden).toBe(true);
  });

  it('[05a §6.3] [05a D-3] the page submits a valid v2 payload for each hardware, with the §6.3 defaults and a suggested name; each counts as an admin device (v1.0.14 HA-5)', async () => {
    const { hub, session, html } = await setup();
    expect(adminDeviceCount()).toBe(0);
    const cases = [
      // ⚠️ Changed by 05a v1.0.14 (HA-9, QA28 #6): a fresh hub suggests "Counter 1" (was the fixed "Counter 2")
      { index: 0, type: 'cashier_kiosk', name: 'Counter 1', access: 'everyone', screens: ['takeaway', 'cashier', 'manager'], staff: [] as string[] },
      { index: 1, type: 'tablet', name: 'Tablet 1', access: 'everyone', screens: ['dine_in', 'manager'], staff: [] as string[] },
      { index: 2, type: 'phone', name: "Owner's phone", access: 'listed', screens: ['dine_in'], staff: ['S_OWNER'] },
    ];
    for (const c of cases) {
      const req = await request(hub);
      const sent: Array<Record<string, unknown>> = [];
      const page = await runPage(html, { session, fetch: realFetch(hub, sent) });
      page.find('display_code')!.value = req.display_code;
      await page.click(page.find('device_type')!.children[c.index]!);
      expect(page.find('device_name')!.value, c.type).toBe(c.name);
      await page.submit(page.findAll((el) => el.tagName === 'form')[0]!);
      await page.settle();
      expect(sent[0], c.type).toMatchObject({ display_code: req.display_code, device_type: c.type, device_name: c.name, access: c.access, screens: c.screens, ...(c.staff.length > 0 ? { staff_ids: c.staff } : {}) });
      expect(sent[0], c.type).not.toHaveProperty('point_id');
      const id = hub.deps.db.prepare('SELECT device_id FROM pair_requests WHERE request_id = ?').pluck().get(req.request_id) as string | null;
      expect(id, c.type).not.toBeNull();
      const profile = deviceProfile(id!)!;
      expect({ access: profile.access, screens: profile.screens, staff: [...profile.staff_ids] }, c.type).toEqual({ access: c.access, screens: c.screens, staff: c.staff });
    }
    // ⚠️ Changed by 05a v1.0.14 (HA-5): every profiled staff device opens hub admin, so all three count
    expect(adminDeviceCount()).toBe(3);

    // kds: a station and nothing of the profile
    const station = aBranchConfig().stations.find((st) => !st.is_archived)?.station_id;
    registerStationValidator(() => true);
    expect(station).toBeDefined();
    {
      const req = await request(hub);
      const sent: Array<Record<string, unknown>> = [];
      const page = await runPage(html, { session, fetch: realFetch(hub, sent) });
      page.find('display_code')!.value = req.display_code;
      await page.click(page.find('device_type')!.children[3]!);
      await page.click(page.find('station_id')!.children.find((el) => el.value === station)!);
      await page.submit(page.findAll((el) => el.tagName === 'form')[0]!);
      await page.settle();
      expect(sent[0]).toMatchObject({ device_type: 'kds', station_id: station });
      expect(sent[0]).not.toHaveProperty('access');
      expect(sent[0]).not.toHaveProperty('screens');
    }
  });

  it('[05a §6.3] a scanned ?r= opens with the request\'s hardware_hint from pending_requests: phone → listed, the signed-in admin picked, dine_in; no hint → nothing picked', async () => {
    const { hub, session } = await setup();
    const hinted = await request(hub, 'phone');
    const fromQr = await runPage((await hub.app.inject({ method: 'GET', url: `/admin/approve?r=${hinted.request_id}` })).body, { session, search: `?r=${hinted.request_id}`, fetch: realFetch(hub) });
    expect(fromQr.find('device_type')!.children.map((el) => el.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'true', 'false', 'false']); // 12r v0.9 A-1: + rider, the 5th
    expect(pressed(fromQr, 'access')).toEqual(['listed']);
    expect(pressed(fromQr, 'staff_ids')).toEqual(['S_OWNER']);
    expect(pressed(fromQr, 'screens')).toEqual(['dine_in']);
    // the people picker offers the whole directory; the code is never prefilled
    expect(fromQr.find('staff_ids')!.children.map((el) => el.value)).toContain('S_OWNER');
    expect(fromQr.find('display_code')!.value).toBe('');
    // the page itself reads nothing from pair_requests
    expect((await hub.app.inject({ method: 'GET', url: `/admin/approve?r=${hinted.request_id}` })).body).not.toContain(hinted.request_id);
    const plain = await request(hub);
    const noHint = await runPage((await hub.app.inject({ method: 'GET', url: `/admin/approve?r=${plain.request_id}` })).body, { session, search: `?r=${plain.request_id}`, fetch: realFetch(hub) });
    expect(noHint.find('device_type')!.children.map((el) => el.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'false', 'false', 'false']);
  });

  it('[05a §6.3] pass ⇔ point: Pass offered on a tablet and phone, a Pass point is then required, sent only with pass; a kiosk offers cashier, a phone does not', async () => {
    const { hub, session, html } = await setup();
    const req = await request(hub);
    const sent: Array<Record<string, unknown>> = [];
    const page = await runPage(html, { session, fetch: realFetch(hub, sent) });
    await page.click(page.find('device_type')!.children[1]!);
    // [08d P0.5] seventh screen key (G-2)
    const all = ['dine_in', 'takeaway', 'parking', 'cashier', 'pass', 'manager', 'inventory', 'delivery', 'suppliers']; // 12 S-1: + delivery; 14 R-1: + suppliers
    const offered = () => page.find('screens')!.children.map((el) => el.value);
    expect(offered()).toEqual(all.slice(0, -1)); // 14 P-43: suppliers only on a listed device
    await page.click(tile(page, 'access', 'listed'));
    expect(offered()).toEqual(all);
    await page.click(tile(page, 'access', 'everyone'));
    // 08 #50 (S1b-3): the line under the screens while Inventory is ticked
    const note = page.find('inventory_note')!;
    const inventory = () => page.click(page.find('screens')!.children.find((el) => el.value === 'inventory')!);
    expect(note.hidden).toBe(true);
    await inventory();
    expect(note.hidden).toBe(false);
    expect(textOf(note)).toBe('Everyone who can sign in here can receive, waste, count, close the sheet and undo.');
    await inventory();
    expect(note.hidden).toBe(true);
    page.find('display_code')!.value = req.display_code;
    await page.click(tile(page, 'screens', 'pass'));
    expect(page.find('point_id')!.children.map((el) => el.value)).toEqual(['P1']); // P_OLD is archived
    await page.submit(page.findAll((el) => el.tagName === 'form')[0]!);
    expect(sent).toHaveLength(0); // no point picked: nothing sent
    await page.click(tile(page, 'point_id', 'P1'));
    await page.submit(page.findAll((el) => el.tagName === 'form')[0]!);
    await page.settle();
    expect(sent[0]).toMatchObject({ device_type: 'tablet', screens: ['dine_in', 'manager', 'pass'], point_id: 'P1' });
    const id = hub.deps.db.prepare('SELECT device_id FROM pair_requests WHERE request_id = ?').pluck().get(req.request_id) as string;
    expect(deviceProfile(id)!.point_id).toBe('P1');

    const phone = await runPage(html, { session, fetch: realFetch(hub) });
    await phone.click(phone.find('device_type')!.children[2]!);
    expect(phone.find('screens')!.children.map((el) => el.value)).not.toContain('cashier');
  });
});
