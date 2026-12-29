import { loadDeviceProfiles } from '../../src/auth/device-profile';
import type { Reply, Who } from '../customers/fixtures';
import { openSession, pairDevice, type TestHub } from './test-hub';

// 12r v0.9 §3.3: a rider phone for the hub tests. The rows are written directly (device, `listed` profile with no screens,
// its people), so these tests do not depend on the pairing and sign-in rules of a rider device (RP-1 – RP-4, RS-1).

/** A paired `rider` device listed for `staff_ids`. */
export function riderDevice(h: TestHub, staff_ids: readonly string[]): { deviceId: string; token: string } {
  const device = pairDevice(h, { type: 'rider', name: 'Rider phone' });
  const db = h.deps.db;
  db.prepare("INSERT INTO device_profiles (device_id, access, screens, profile_version, needs_review) VALUES (?, 'listed', '[]', 1, 0)").run(device.deviceId);
  for (const s of staff_ids) db.prepare('INSERT INTO device_people (device_id, staff_id) VALUES (?, ?)').run(device.deviceId, s);
  loadDeviceProfiles(db);
  return device;
}

/** `staffId` signed in on a rider phone of his own (or on `device`). */
export function riderOn(h: TestHub, staffId: string, device = riderDevice(h, [staffId])): Who {
  const session = openSession(h, { kind: 'staff', staffId, deviceId: device.deviceId, legacyProfile: false });
  return { staffId, deviceId: device.deviceId, token: device.token, sessionToken: session.token, sessionId: session.sessionId };
}

let seq = 0;

/** POST /commands/<path> with the tap's time in `X-Queued-At` (H-1), as the phone sends its queue. */
export async function sendQueued(h: TestHub, w: Who, path: string, type: string, payload: Record<string, unknown>, queuedAt: number, command_id = `tap-${(seq += 1)}`): Promise<Pick<Reply, 'status' | 'result' | 'error' | 'replay'>> {
  const res = await h.app.inject({
    method: 'POST',
    url: `/commands/${path}`,
    headers: { authorization: `Bearer ${w.token}`, 'x-session-token': w.sessionToken, 'x-queued-at': String(queuedAt) },
    payload: { command_id, tenant_id: 'tenant-a', branch_id: 'branch-1', command_type: type, payload, occurred_at: h.clock.branchNow(), actor_id: w.staffId, device_id: w.deviceId },
  });
  const body = res.json() as { data?: { result: Record<string, unknown> }; error?: Reply['error'] };
  return { status: res.statusCode, result: body.data?.result, error: body.error, replay: res.headers['idempotent-replay'] === 'true' };
}
