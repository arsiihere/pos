/// <reference lib="dom" />
// Q07-10 (QA round 1, owner ruling 2026-12-13): the owner app's sign-out revokes the refresh token. Checked end to end:
// the owner app's own cloud client (apps/client createCloudAdmin, its login and logout as the Shell's Sign out calls
// them) against the real routes, then the refresh token it held is offered again. The 60-min access token stays.
import { afterEach, describe, expect, it } from 'vitest';
import { SystemContext } from '../../src/cli/system-context';
import { seedTenant } from '../../src/cli/seed-tenant';
import { testIdGen } from '../../src/lib/ids';
import { createCloudAdmin } from '../../../client/src/api/cloud-admin';
import { createTestCloud, truncateAll, type TestCloud } from '../helpers/test-cloud';

const T = 1_761_000_000_000;
const PASSWORD = 'password-1';
const HOUR = 3_600_000;

let cloud: TestCloud | undefined;

describe('[Q07-10] owner app sign-out revokes the refresh token', () => {
  afterEach(async () => {
    if (cloud === undefined) return;
    await truncateAll(cloud.pool);
    await cloud.close();
    cloud = undefined;
  });

  async function signedIn() {
    cloud = await createTestCloud();
    await truncateAll(cloud.pool);
    cloud.clock.set(T);
    await seedTenant(new SystemContext(cloud.pool), { name: 'Ada', currency: 'PKR', ownerEmail: 'owner@example.com', ownerName: 'Ada', password: PASSWORD, pin: '1234' }, { clock: cloud.clock, ids: testIdGen() });
    const app = cloud.app;
    const items: Record<string, string> = {};
    const storage = { getItem: (k: string) => items[k] ?? null, setItem: (k: string, v: string) => void (items[k] = v), removeItem: (k: string) => void delete items[k] } as unknown as Storage;
    const fetch = async (path: string, init?: RequestInit) => {
      const reply = await app.inject({ method: (init?.method ?? 'GET') as 'GET', url: path, headers: init?.headers as Record<string, string>, payload: init?.body as string | undefined });
      return new Response(reply.body, { status: reply.statusCode, headers: { 'content-type': 'application/json' } });
    };
    const api = createCloudAdmin({ fetch, storage, onLoggedOut: () => undefined });
    const login = await api.login('owner@example.com', PASSWORD);
    expect(login.ok).toBe(true);
    return { api, items };
  }
  const refreshWith = (token: string) => cloud!.app.inject({ method: 'POST', url: '/v1/auth/refresh', payload: { refresh_token: token } });

  it('sign out → the refresh token it held is refused (401 REFRESH_TOKEN_INVALID); storage is cleared', async () => {
    const { api, items } = await signedIn();
    const held = items['owner_refresh_token']!;
    expect(held).toBeTruthy();
    await api.logout();
    expect(items['owner_refresh_token']).toBeUndefined();
    const again = await refreshWith(held);
    expect(again.statusCode, again.body).toBe(401);
    expect(again.json().error.code).toBe('REFRESH_TOKEN_INVALID');
  });

  it('sign out after the access token expired (60 min) → the client refreshes once, then revokes the new refresh token; both are refused', async () => {
    const { api, items } = await signedIn();
    const first = items['owner_refresh_token']!;
    cloud!.clock.set(T + HOUR + 1_000); // the access token's 60 min are over; the refresh token is not
    await api.logout();
    expect(items['owner_refresh_token']).toBeUndefined();
    const again = await refreshWith(first); // inside the 30 s grace: its successor was revoked by sign-out
    expect(again.statusCode, again.body).toBe(401);
    expect(again.json().error.code).toBe('REFRESH_TOKEN_INVALID');
    const live = await cloud!.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM owner_refresh_tokens WHERE revoked_at IS NULL AND rotated_at IS NULL AND expires_at > $1`, [cloud!.clock.branchNow()]);
    expect(live.rows[0]!.n).toBe(0); // no usable refresh token is left (a rotated one serves only its successor, revoked)
  });
});
