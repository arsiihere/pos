import { beforeEach, describe, expect, it } from 'vitest';
import { BRANCHES, HOME, LEAKS, SALES } from '../../owner-view/fixtures';
import { fail, fakeApi, ok } from '../test-api';
import { cloudBranches, cloudOwnerApi } from './api';

// 07 v0.9.3 §6.3, §8 (T23): cloudOwnerApi — the owner app's reads (owner JWT, one allowed branch), as recorded answers.

beforeEach(() => {
  sessionStorage.clear();
  sessionStorage.setItem('owner_access_token', 'AT');
  sessionStorage.setItem('owner_refresh_token', 'RT');
  sessionStorage.setItem('owner_user', JSON.stringify({ user_id: 'U1', display_name: 'Ayesha', allowed_branch_ids: ['B1', 'B2'] }));
});

describe('[07 §6.3, T23] cloudOwnerApi', () => {
  it('reads /days for its branch, with Sales and the earlier-hub label (G-9)', async () => {
    const { api, calls } = fakeApi(() =>
      ok({ sessions: [{ business_day_id: 'BD-1', business_date: '2026-12-01', z_no: null, closed: false, sales_minor: 2_894_000, bills: 196, earlier_hub: true }] }),
    );
    const owner = cloudOwnerApi(api, 'B 1');
    expect(owner.where).toBe('cloud');
    expect(await owner.days()).toEqual({
      ok: true,
      data: [{ business_day_id: 'BD-1', business_date: '2026-12-01', z_no: null, closed: false, sales_minor: 2_894_000, bills: 196, earlier_hub: true, building: false }],
    });
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual(['GET /v1/admin/owner-view/days?branch_id=B+1']);
  });

  it('reads /home (newest or picked), /sales and /leaks with the branch', async () => {
    const { api, calls } = fakeApi((call) => {
      if (call.url.includes('/home')) return ok(HOME);
      if (call.url.includes('/sales')) return ok(SALES);
      return ok(LEAKS);
    });
    const owner = cloudOwnerApi(api, 'B1');
    expect(await owner.home(null)).toEqual({ ok: true, data: { building: false, home: HOME } });
    await owner.home('BD-10');
    expect(await owner.sales('2026-12-05', '2026-12-11')).toEqual({ ok: true, data: { building: false, view: SALES } });
    expect(await owner.leaks('2026-12-11', '2026-12-11')).toEqual({ ok: true, data: { building: false, view: LEAKS } });
    expect(calls.map((c) => c.url)).toEqual([
      '/v1/admin/owner-view/home?branch_id=B1',
      '/v1/admin/owner-view/home?branch_id=B1&business_day_id=BD-10',
      '/v1/admin/owner-view/sales?branch_id=B1&from=2026-12-05&to=2026-12-11',
      '/v1/admin/owner-view/leaks?branch_id=B1&from=2026-12-11&to=2026-12-11',
    ]);
    expect(calls.every((c) => c.method === 'GET')).toBe(true);
  });

  it('maps refusals: a branch not allowed → forbidden, > 31 dates → range, 404 → not found, or no data when it names no session', async () => {
    const { api } = fakeApi((call) => {
      if (call.url.includes('/days')) return fail(403, 'BRANCH_NOT_ALLOWED');
      if (call.url.includes('/sales')) return fail(400, 'VALIDATION_FAILED', { field: 'to' });
      if (call.url.includes('business_day_id=X')) return fail(404, 'BUSINESS_DAY_NOT_FOUND', { business_day_id: 'X' });
      return fail(404, 'BUSINESS_DAY_NOT_FOUND', { business_day_id: null });
    });
    const owner = cloudOwnerApi(api, 'B9');
    expect(await owner.days()).toEqual({ ok: false, error: { kind: 'forbidden' } });
    expect(await owner.sales('2026-11-01', '2026-12-11')).toEqual({ ok: false, error: { kind: 'range' } });
    expect(await owner.home('X')).toEqual({ ok: false, error: { kind: 'not_found' } });
    // no session named: the branch has sent no day yet — the "No data from this branch yet" state
    expect(await owner.home(null)).toEqual({ ok: false, error: { kind: 'no_data', heard: null } });
  });

  it('[Q07-19, v0.9.7 §21] a 404 naming no session carries when the hub was last heard, in its zone', async () => {
    const { api } = fakeApi(() => fail(404, 'BUSINESS_DAY_NOT_FOUND', { business_day_id: null, last_push_at: 1_000, utc_offset_ms: 18_000_000 }));
    const owner = cloudOwnerApi(api, 'B9');
    expect(await owner.home(null)).toEqual({ ok: false, error: { kind: 'no_data', heard: { at: 1_000, offset: 18_000_000 } } });
    expect(await owner.leaks('2026-12-11', '2026-12-11')).toEqual({ ok: false, error: { kind: 'no_data', heard: { at: 1_000, offset: 18_000_000 } } });
  });

  it('a network failure is "network" (the cloud-down banner shows the last view)', async () => {
    const { api } = fakeApi(() => {
      throw new TypeError('offline');
    });
    expect(await cloudOwnerApi(api, 'B1').days()).toEqual({ ok: false, error: { kind: 'network' } });
  });

  it('All branches: /branches (Today) or ?previous=true (Yesterday); the offset is per card (D-3, the doc meta), none at the top (no zone assumed)', async () => {
    const { api, calls } = fakeApi(() => ok(BRANCHES));
    const answer = await cloudBranches(api, 'yesterday');
    expect(answer.ok && answer.data).toEqual(BRANCHES);
    expect(answer.ok && 'utc_offset_ms' in answer.data).toBe(false);
    expect(answer.ok && answer.data.cards.map((c) => c.utc_offset_ms)).toEqual(BRANCHES.cards.map((c) => c.utc_offset_ms));
    await cloudBranches(api, 'today');
    await cloudBranches(api, '2026-12-11');
    // v0.9.7 §21 Q07-65: Today = no params (each card on its branch's current date); Yesterday = previous=true
    expect(calls.map((c) => c.url)).toEqual(['/v1/admin/owner-view/branches?previous=true', '/v1/admin/owner-view/branches', '/v1/admin/owner-view/branches?business_date=2026-12-11']);
  });
});
