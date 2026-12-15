import type { OwnerBranchesView, OwnerLeaksView, OwnerSalesView } from '@pos/domain';
import type { CloudAdmin, CloudResult } from '../../../api/cloud-admin';
import {
  branchesReadOf,
  dayRowsOf,
  homeReadOf,
  ownerErrorOf,
  rangeReadOf,
  type BranchesPick,
  type OwnerApi,
  type OwnerResult,
} from '../../owner-view/api';

// 07 v0.9.3 §6.3, §8 code layout: cloudOwnerApi, the owner app's adapter for the shared owner-view screens. The cloud
// reads (owner JWT, `assertBranchAllowed` first) for ONE allowed branch, plus All branches. The hub page never imports
// this file (test/build-output.test.ts: no cloud owner-view code in the admin-owner bundle).

function owned<T>(answer: CloudResult<unknown>, parse: (data: unknown) => T): OwnerResult<T> {
  if (answer.ok) return { ok: true, data: parse(answer.data) };
  const error = answer.error;
  if (error.kind === 'network') return { ok: false, error: { kind: 'network' } };
  if (error.kind === 'logged_out') return { ok: false, error: { kind: 'signed_out' } };
  if (error.kind === 'permission_denied') return { ok: false, error: { kind: 'forbidden' } };
  // 07 §6.3: 404 BUSINESS_DAY_NOT_FOUND naming no session — the branch has sent no day yet (a state, not an error)
  if (error.kind === 'api' && error.status === 404 && error.code === 'BUSINESS_DAY_NOT_FOUND' && error.details['business_day_id'] === null) {
    // v0.9.7 §21 Q07-19 / Q-12: the details say when the hub was last heard, and its zone (nulls: never synced)
    const at = error.details['last_push_at'];
    const offset = error.details['utc_offset_ms'];
    return { ok: false, error: { kind: 'no_data', heard: typeof at === 'number' && typeof offset === 'number' ? { at, offset } : null } };
  }
  return { ok: false, error: ownerErrorOf(error.status, error.code) };
}

export function cloudOwnerApi(admin: CloudAdmin, branchId: string): OwnerApi {
  const read = (resource: 'days' | 'home' | 'sales' | 'leaks', query: Record<string, string | undefined> = {}) =>
    admin.ownerViewRead<unknown>(resource, { branch_id: branchId, ...query });
  return {
    where: 'cloud',
    days: async () => owned(await read('days'), dayRowsOf),
    home: async (id) => owned(await read('home', { business_day_id: id ?? undefined }), homeReadOf),
    sales: async (from, to) => owned(await read('sales', { from, to }), rangeReadOf<OwnerSalesView>),
    leaks: async (from, to) => owned(await read('leaks', { from, to }), rangeReadOf<OwnerLeaksView>),
  };
}

/** §6.3 All branches: one card per allowed branch plus the combined total (D22). v0.9.7 §21 Q07-65: Today = no
 * params (each card on its branch's current business date); Yesterday = `previous=true` (each on its date before). */
export async function cloudBranches(admin: CloudAdmin, pick: BranchesPick | (string & {})): Promise<OwnerResult<OwnerBranchesView>> {
  // a picked date YYYY-MM-DD (§6.3 `business_date`): every card on it
  const query = /^\d{4}-\d{2}-\d{2}$/.test(pick) ? { business_date: pick } : { previous: pick === 'yesterday' ? 'true' : undefined };
  return owned(await admin.ownerViewRead<unknown>('branches', query), branchesReadOf);
}
