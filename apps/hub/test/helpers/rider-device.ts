import type { BranchConfig, DirectoryInput } from '@pos/events';
import { branchConfig, swapBranchConfig } from '../../src/sync/branch-config-holder';
import { configPoller } from '../../src/sync/config-poller';
import { aDirectory, PIN, pinHash } from './fixtures';
import type { Reply, Who } from '../customers/fixtures';
import { fixtureMenu } from '../orders/fixtures';
import type { StubConfigCloud } from './stub-config-cloud';
import { openSession, pairDevice, seedDirectory, type TestHub } from './test-hub';

// 12r v0.9 §3.3: riders (12 R-1: deliver-orders, never dispatch-delivery) with the Rider role's 4 h session.

/** ⚠️ 12r v0.12 SW-1: the branch's rider app on or off (undefined = the key is absent), on the config the hub has. */
export function setRiderApp(on: boolean | undefined): void {
  const cfg = branchConfig() ?? fixtureMenu();
  const delivery: NonNullable<BranchConfig['delivery']> = { ...(cfg.delivery ?? { enabled: true, default_charge_minor: 0, float_max_minor: 200_000, areas: [], charge_rules: [], charge_item: null }) };
  delete delivery.rider_app_enabled;
  swapBranchConfig({ config: { ...cfg, delivery: { ...delivery, ...(on === undefined ? {} : { rider_app_enabled: on }) } } as BranchConfig, snapshotHash: 'a'.repeat(64), configVersion: cfg.config_version, snapshotSchemaVersion: 4, appliedAt: 0 });
}

/** The same switch as the cloud's next snapshot, applied by the hub's own poller: it stands in the history of the settings
 *  (`config_applied`), which says what was on when a trip left (QA R-89). */
export async function applyRiderApp(h: TestHub, on: boolean | undefined): Promise<void> {
  h.deps.config.provisioned!.confirmed_at = h.clock.branchNow();
  const cur = branchConfig()!;
  const delivery = { ...cur.delivery! };
  delete delivery.rider_app_enabled;
  const cloud = h.deps.configClient as StubConfigCloud;
  cloud.respondWithSnapshot({ ...cur, config_version: cur.config_version + 1, delivery: { ...delivery, ...(on === undefined ? {} : { rider_app_enabled: on }) } } as unknown as Record<string, unknown>);
  const { outcome } = await configPoller(h.app).pollOnce();
  if (outcome !== 'applied' || branchConfig()?.delivery?.rider_app_enabled !== on) throw new Error(`the switch was not applied: ${outcome}`);
  cloud.next = { kind: 'offline' };
  h.clock.advance(1_000);
}

export const KASHIF = 'S_KASHIF';
export const OWAIS = 'S_OWAIS';
export const HAMZA = 'S_HAMZA';
export const RIDER_TTL = 14_400_000;

export async function riderDirectory(): Promise<DirectoryInput> {
  const base = await aDirectory();
  const pin_hash = await pinHash(PIN.b);
  const grant = { permission: 'deliver-orders' as const, grant_type: 'allowed' as const, approver_role_id: null, approver_role_ids: [], scope: 'branch' as const };
  const person = (staff_id: string, display_name: string) => ({ staff_id, display_name, pin_hash, role_ids: ['R_RIDER'], denied_permissions: [], lead_staff_id: null, floor_ids: [] });
  return {
    ...base,
    roles: [...base.roles, { role_id: 'R_RIDER', name: 'Rider', session_idle_ttl_ms: RIDER_TTL, permissions: [grant] }],
    staff: [...base.staff, person(KASHIF, 'Kashif'), person(OWAIS, 'Owais'), person(HAMZA, 'Hamza')],
    no_pin_staff: [{ staff_id: 'S_HELPER', display_name: 'Helper', lead_staff_id: null }],
  };
}

export async function seedRiders(h: TestHub): Promise<void> {
  await seedDirectory(h, await riderDirectory());
}

/** A paired rider phone of these people (written as `pairDevice` writes any device). */
export function riderPhone(h: TestHub, staff_ids: string[] = [KASHIF]): { deviceId: string; token: string } {
  return pairDevice(h, { type: 'rider', name: 'Rider phone', profile: { access: 'listed', staff_ids, screens: [] } });
}

export function pinIn(h: TestHub, token: string, staff_id: string, pin: string = PIN.b, takeover = false) {
  return h.app.inject({ method: 'POST', url: '/auth/pin', headers: { authorization: `Bearer ${token}` }, payload: { staff_id, pin, takeover } });
}

/** `staffId` signed in on a rider phone of his own (or on `device`). */
export function riderOn(h: TestHub, staffId: string, device = riderPhone(h, [staffId])): Who {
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
