import type { OwnerLeaksView, OwnerSalesView } from '@pos/domain';
import { createHubAdmin, type HubAdminOptions, type HubResult } from '../../../api/hub-admin';
import { dayRowsOf, homeReadOf, ownerErrorOf, rangeQuery, rangeReadOf, type OwnerApi, type OwnerResult } from '../../owner-view/api';
import { createAdminPageApi } from '../kitchen-screens/api';

// 07 v0.9.3 §6.1, §8 code layout: hubOwnerApi, the adapter of the hub page /admin/owner/ (entry admin-owner). The four
// hub reads (`owner-days`, `owner-home`, `owner-sales`, `owner-leaks`) with the admin session, through the admin pages'
// shared sign-in (createAdminPageApi: device token + X-Admin-Session). No JWT and no cloud route lives here; the
// owner app's adapter is features/owner/dashboard/api.ts and never reaches this bundle (test/build-output.test.ts).

function owned<T>(answer: HubResult<unknown>, parse: (data: unknown) => T): OwnerResult<T> {
  if (answer.ok) return { ok: true, data: parse(answer.data) };
  const error = answer.error;
  if (error.kind === 'network') return { ok: false, error: { kind: 'network' } };
  if (error.kind === 'signed_out') return { ok: false, error: { kind: 'signed_out' } };
  return { ok: false, error: ownerErrorOf(error.status, error.code) };
}

export function createHubOwnerApi(options: HubAdminOptions) {
  const page = createAdminPageApi(options);
  const admin = createHubAdmin(options);
  const owner: OwnerApi = {
    where: 'hub',
    days: async () => owned(await page.query('owner-days'), dayRowsOf),
    home: async (id) =>
      owned(await page.query(id === null ? 'owner-home' : `owner-home?business_day_id=${encodeURIComponent(id)}`), homeReadOf),
    sales: async (from, to) => owned(await page.query(`owner-sales?${rangeQuery(from, to)}`), rangeReadOf<OwnerSalesView>),
    leaks: async (from, to) => owned(await page.query(`owner-leaks?${rangeQuery(from, to)}`), rangeReadOf<OwnerLeaksView>),
  };
  return {
    ...page,
    /** 00 M89 / row H-1: the stored sign-in's `view-reports`; the hub's 403 stays the authority (§6.1). */
    canViewReports: (): boolean => admin.permission('view-reports') === true,
    owner,
  };
}

export type HubOwnerApi = ReturnType<typeof createHubOwnerApi>;
