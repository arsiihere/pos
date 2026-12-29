import { createHash } from 'node:crypto';
import type { RelayDown, RelayUp } from '@pos/events';
import { expect } from 'vitest';
import { open, seal } from '../../src/rider-relay/seal';
import { branchConfig, swapBranchConfig } from '../../src/sync/branch-config-holder';
import type { Who } from '../customers/fixtures';
import { ulid as newId, type DoorHub } from '../delivery/door-fixtures';
import { PIN } from '../helpers/fixtures';
import { pinIn, riderPhone } from '../helpers/rider-device';
import type { TestHub } from '../helpers/test-hub';

// 12r v0.10 §3.11: a rider's phone on the relay, as far as the hub sees it: it signs in on the Wi-Fi, seals and opens.

/** One switch of the branch snapshot's `delivery` (undefined = the key is absent). */
function setSwitch(key: 'rider_online_enabled' | 'rider_tracking_enabled', on: boolean | undefined): void {
  const cfg = branchConfig()!;
  const delivery = { ...cfg.delivery! };
  delete delivery[key];
  if (on !== undefined) delivery[key] = on;
  swapBranchConfig({ config: { ...cfg, delivery }, snapshotHash: 'f'.repeat(64), configVersion: cfg.config_version, snapshotSchemaVersion: 4, appliedAt: 0 });
}
export const setOnline = (on: boolean | undefined): void => setSwitch('rider_online_enabled', on);
export const setTracking = (on: boolean | undefined): void => setSwitch('rider_tracking_enabled', on);

export interface Relay {
  url: string;
  token: string;
  key_id: string;
  key: string;
}

export interface Phone {
  who: Who;
  relay: Relay;
}

/** PIN on the staff Wi-Fi (RS-1); the customers' fixture staff all have the first PIN. */
export async function signIn(hub: TestHub, staffId: string, device = riderPhone(hub, [staffId])): Promise<Phone> {
  const res = await pinIn(hub, device.token, staffId, PIN.a);
  expect(res.statusCode, res.body).toBe(200);
  const data = res.json().data as { session_token: string; session_id: string; relay: Relay };
  return { who: { staffId, deviceId: device.deviceId, token: device.token, sessionToken: data.session_token, sessionId: data.session_id }, relay: data.relay };
}

export type Up = RelayUp & { device_id: string };

const context = (p: Phone, msg_id: string, direction: 'up' | 'down') => ({ device_id: p.who.deviceId, key_id: p.relay.key_id, direction, msg_id });
const keyOf = (p: Phone) => Buffer.from(p.relay.key, 'base64');

/** One sealed message as the cloud hands it to the hub. */
export function sealUp(p: Phone, envelope: unknown, slot: RelayUp['slot'] = 'tap', msg_id = newId()): Up {
  const text = typeof envelope === 'string' ? envelope : JSON.stringify(envelope);
  return { device_id: p.who.deviceId, slot, msg_id, key_id: p.relay.key_id, sealed: seal(keyOf(p), context(p, msg_id, 'up'), text).toString('base64') };
}

export function openDown(p: Phone, down: RelayDown): { status: number; body: { data?: Record<string, unknown>; error?: { code: string } } } {
  if ('error' in down) throw new Error(down.error);
  const plain = open(keyOf(p), context(p, down.msg_id, 'down'), Buffer.from(down.sealed, 'base64'));
  if (plain === null) throw new Error('the phone cannot open the answer');
  return JSON.parse(plain.toString('utf8')) as ReturnType<typeof openDown>;
}

export const tokens = (p: Phone) => ({ device_token: p.who.token, session_token: p.who.sessionToken });
export const tripsCall = (p: Phone) => ({ call: 'my-trips', ...tokens(p) });

/** A tap: the phone's whole command, as it goes over the Wi-Fi. */
export function tapCall(d: DoorHub, p: Phone, call: string, type: string, payload: Record<string, unknown>, o: { command_id?: string; queued_at?: number } = {}) {
  const at = o.queued_at ?? d.h.hub.clock.branchNow();
  return {
    call,
    ...tokens(p),
    queued_at: at,
    body: { command_id: o.command_id ?? newId(), tenant_id: 'tenant-a', branch_id: 'branch-1', command_type: type, payload, occurred_at: at, actor_id: p.who.staffId, device_id: p.who.deviceId },
  };
}

export const hashOf = (p: Phone) => ({ device_id: p.who.deviceId, token_hash: createHash('sha256').update(p.relay.token).digest('hex') });
