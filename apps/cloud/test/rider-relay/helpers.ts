import { createHash } from 'node:crypto';
import type { RelayHubAnswer, RelayPhoneAnswer } from '@pos/events';
import type { RestaurantFixture } from '../helpers/restaurant';
import type { TestCloud } from '../helpers/test-cloud';

export const PHONE = '/v1/rider-relay/phone';
export const HUB = '/v1/rider-relay/hub';

export const sha256hex = (value: string): string => createHash('sha256').update(value).digest('hex');

export const up = (slot: 'tap' | 'trips' | 'track', msg_id: string, sealed = 'c2VhbGVk') => ({ slot, msg_id, key_id: 'K1', sealed });
export const down = (device_id: string, msg_id: string, sealed = 'YW5zd2Vy') => ({ device_id, msg_id, key_id: 'K1', sealed });
export const listed = (device_id: string, token: string) => ({ device_id, token_hash: sha256hex(token) });

export function phone(cloud: TestCloud, token: string | undefined, body: object = {}) {
  return cloud.app.inject({
    method: 'POST',
    url: PHONE,
    headers: token === undefined ? {} : { authorization: `Bearer ${token}` },
    payload: { ack: [], ...body },
  });
}

export function hub(cloud: TestCloud, key: string, body: object = {}) {
  return cloud.app.inject({ method: 'POST', url: HUB, headers: { authorization: `Bearer ${key}` }, payload: { ack: [], down: [], ...body } });
}

export async function phoneOk(cloud: TestCloud, token: string, body: object = {}): Promise<RelayPhoneAnswer> {
  const response = await phone(cloud, token, body);
  if (response.statusCode !== 200) throw new Error(`phone: ${response.statusCode} ${response.body}`);
  return response.json().data as RelayPhoneAnswer;
}

export async function hubOk(cloud: TestCloud, key: string, body: object = {}): Promise<RelayHubAnswer> {
  const response = await hub(cloud, key, body);
  if (response.statusCode !== 200) throw new Error(`hub: ${response.statusCode} ${response.body}`);
  return response.json().data as RelayHubAnswer;
}

/** A second registered hub: a branch key for a branch the fixture left unregistered. */
export async function branchKey(cloud: TestCloud, tenantId: string, branchId: string, key: string): Promise<string> {
  await cloud.pool.query(
    `INSERT INTO branch_api_keys (tenant_id, branch_id, key_id, key_hash, created_at) VALUES ($1, $2, $3, $4, 0)`,
    [tenantId, branchId, `KEY-${key}`, sha256hex(key)],
  );
  return key;
}

export async function threeHubs(cloud: TestCloud, f: RestaurantFixture): Promise<{ a: string; b: string; other: string }> {
  return {
    a: f.branchKey,
    b: await branchKey(cloud, f.tenantId, f.branches[1], 'key-of-branch-b'),
    other: await branchKey(cloud, f.other.tenantId, f.other.branchId, 'key-of-tenant-b'),
  };
}
