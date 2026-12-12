import { beforeEach, describe, expect, it } from 'vitest';
import { reply } from '../../../../test/dom';
import { HOME, LEAKS, SALES } from '../../owner-view/fixtures';
import { fakeHub, ok, refused } from '../kitchen-screens/test-hub';
import { createHubOwnerApi } from './api';

// 07 v0.9.3 §6.1, §8 (T23): hubOwnerApi — the hub reads with the admin session, as recorded answers.

beforeEach(() => {
  sessionStorage.clear();
  sessionStorage.setItem('admin_session_token', 'SESSION');
  sessionStorage.setItem('admin_permissions', JSON.stringify({ 'view-reports': true }));
});

const opts = (fetchFn: ReturnType<typeof fakeHub>['fetchFn']) => ({ onSignedOut: () => {}, fetch: fetchFn, readDeviceToken: async () => 'DEV', readDeviceId: async () => 'D1' });

describe('[07 §6.1, T23] hubOwnerApi', () => {
  it('reads owner-days with the admin session and keeps the rows the screens use', async () => {
    const hub = fakeHub({
      // the hub route's real wrapper is { sessions, names } (apps/hub/src/owner-view/queries.ts; the contract test drives it)
      '/admin/queries/owner-days': ok({
        sessions: [
          { business_day_id: 'BD-2', business_date: '2026-12-11', closed: false, z_no: null, sales_minor: 100, bills: 2, building: false, push: { state: 'pushed' } },
          { business_day_id: 'BD-1', business_date: '2026-12-10', closed: true, z_no: 41, sales_minor: null, bills: null, building: true, push: null },
          { business_date: 'broken' },
        ],
        names: {},
      }),
    });
    const api = createHubOwnerApi(opts(hub.fetchFn));
    expect(api.owner.where).toBe('hub');
    const answer = await api.owner.days();
    expect(answer).toEqual({
      ok: true,
      data: [
        { business_day_id: 'BD-2', business_date: '2026-12-11', z_no: null, closed: false, sales_minor: 100, bills: 2, earlier_hub: false, building: false, closed_at: null },
        { business_day_id: 'BD-1', business_date: '2026-12-10', z_no: 41, closed: true, sales_minor: null, bills: null, earlier_hub: false, building: true, closed_at: null },
      ],
    });
    const headers = hub.fetchFn.mock.calls[0]![1]!.headers as Record<string, string>;
    expect(headers['X-Admin-Session']).toBe('SESSION');
    expect(headers['Authorization']).toBe('Bearer DEV');
  });

  it('reads owner-home (the newest, or a picked day) and passes the building answer through', async () => {
    const hub = fakeHub({
      '/admin/queries/owner-home': ok({ ...HOME, as_of: 123 }),
      '/admin/queries/owner-home?business_day_id=BD%201': ok({ building: true, left: 14 }),
    });
    const api = createHubOwnerApi(opts(hub.fetchFn)).owner;
    expect(await api.home(null)).toEqual({ ok: true, data: { building: false, home: { ...HOME, as_of: 123 }, as_of: 123 } });
    expect(await api.home('BD 1')).toEqual({ ok: true, data: { building: true, left: 14 } });
  });

  it('reads owner-sales and owner-leaks for a range', async () => {
    const hub = fakeHub({
      '/admin/queries/owner-sales?from=2026-12-05&to=2026-12-11': ok(SALES),
      '/admin/queries/owner-leaks?from=2026-12-11&to=2026-12-11': ok(LEAKS),
    });
    const api = createHubOwnerApi(opts(hub.fetchFn)).owner;
    expect(await api.sales('2026-12-05', '2026-12-11')).toEqual({ ok: true, data: SALES });
    expect(await api.leaks('2026-12-11', '2026-12-11')).toEqual({ ok: true, data: LEAKS });
  });

  it('maps the refusals: 403 → forbidden, 404 → not found, 400 field to → range, network, signed out', async () => {
    let signedOut = 0;
    const hub = fakeHub({
      '/admin/queries/owner-days': refused(403, 'PERMISSION_DENIED'),
      '/admin/queries/owner-home?business_day_id=X': refused(404, 'BUSINESS_DAY_NOT_FOUND'),
      '/admin/queries/owner-sales?from=2026-11-01&to=2026-12-11': refused(400, 'VALIDATION_FAILED', { field: 'to' }),
      '/admin/queries/owner-leaks?from=a&to=b': () => new Error('offline'),
      '/admin/queries/owner-home': reply(401, { error: { code: 'ADMIN_SESSION_REQUIRED', details: {} } }),
    });
    const api = createHubOwnerApi({ ...opts(hub.fetchFn), onSignedOut: () => (signedOut += 1) }).owner;
    expect(await api.days()).toEqual({ ok: false, error: { kind: 'forbidden' } });
    expect(await api.home('X')).toEqual({ ok: false, error: { kind: 'not_found' } });
    expect(await api.sales('2026-11-01', '2026-12-11')).toEqual({ ok: false, error: { kind: 'range' } });
    expect(await api.leaks('a', 'b')).toEqual({ ok: false, error: { kind: 'network' } });
    expect(await api.home(null)).toEqual({ ok: false, error: { kind: 'signed_out' } });
    expect(signedOut).toBe(1);
  });

  it('canViewReports reads the stored sign-in (the hub’s 403 stays the authority)', () => {
    const hub = fakeHub({});
    expect(createHubOwnerApi(opts(hub.fetchFn)).canViewReports()).toBe(true);
    sessionStorage.setItem('admin_permissions', JSON.stringify({}));
    expect(createHubOwnerApi(opts(hub.fetchFn)).canViewReports()).toBe(false);
  });
});
