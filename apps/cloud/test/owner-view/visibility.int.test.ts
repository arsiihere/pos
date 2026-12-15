import type { OwnerDay } from '@pos/domain';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assertTenantContext, TenantScopedRepository } from '../../src/db/tenant-scoped-repository';
import { visibleOwnerDaysSql } from '../../src/modules/owner-view/visibility';
import { pgCounter } from '../helpers/pg-counter';
import { restaurantFixture, type RestaurantFixture } from '../helpers/restaurant';
import { createTestCloud, type TestCloud } from '../helpers/test-cloud';
import { body, ownerDoc, push, pushDoc, reset } from './helpers';

// 07 v0.9.2 §5.4 (R3-M-7), T21: for each business date, the rows of the highest generation that has that date are
// visible; lower generations only for dates no higher generation has, labelled earlier_hub; every other row is hidden,
// never deleted. The helper is a sub-select the batch-6 reads embed in their own statement (no extra statement).

let cloud: TestCloud;
let f: RestaurantFixture;
beforeAll(async () => {
  cloud = await createTestCloud();
  f = await restaurantFixture(cloud);
});
afterAll(async () => {
  await cloud.close();
});

const day = (branch: string, id: string, date: string, patch?: (d: OwnerDay) => void) =>
  pushDoc(
    ownerDoc(branch, id, (d) => {
      d.meta.business_date = date;
      patch?.(d);
    }),
  );

async function pushAll(generation: number, docs: unknown[]): Promise<void> {
  const response = await push(cloud, f.branchKey, body(generation, docs));
  expect(response.json().data.results.map((r: { result: string }) => r.result)).toEqual(docs.map(() => 'stored'));
}

describe('[07 T21] owner_days visibility across three generations', () => {
  it('per date the highest generation wins; older dates stay visible with earlier_hub; an open earlier-hub session is kept, labelled', async () => {
    const A = f.branches[0];
    // generation 1: the first hub
    await pushAll(1, [
      day(A, 'S1', '2026-12-01'),
      day(A, 'S2a', '2026-12-02'),
      day(A, 'S2b', '2026-12-02'), // two sessions on one date
      day(A, 'S3a', '2026-12-03'),
      day(A, 'S4open', '2026-12-04', (d) => {
        d.meta.closed = false;
        d.meta.closed_at = null;
        d.meta.z_no = null;
      }),
    ]);
    // generation 2: a restored hub (12-02 and 12-03 rebuilt)
    await pushAll(2, [day(A, 'S2c', '2026-12-02'), day(A, 'S3b', '2026-12-03')]);
    // generation 3: the current hub
    await pushAll(3, [day(A, 'S3c', '2026-12-03'), day(A, 'S5', '2026-12-05')]);
    // another branch of this tenant and another tenant's branch: never in branch A's view
    for (const [tenant, branch] of [
      [f.tenantId, f.branches[1]],
      [f.other.tenantId, f.other.branchId],
    ] as const) {
      await cloud.pool.query(
        `INSERT INTO owner_days (tenant_id, branch_id, business_day_id, business_date, open_seq, generation, schema_version, doc,
                                 doc_hash, built_seq, as_of, received_at)
         VALUES ($1, $2, 'X1', '2026-12-06', 1, 9, 1, '{}', 'h', 1, 1, 1)`,
        [tenant, branch],
      );
    }

    const counter = pgCounter(cloud.pool);
    counter.reset();
    const repo = new TenantScopedRepository(assertTenantContext(Object.freeze({ tenantId: f.tenantId, branchIds: Object.freeze([A]) })), cloud.pool);
    const rows = await repo.query<{ business_day_id: string; business_date: string; generation: number; earlier_hub: boolean; closed: boolean }>(
      `SELECT v.business_day_id, v.business_date, v.generation, v.earlier_hub, (v.doc #>> '{meta,closed}')::boolean AS closed
         FROM ${visibleOwnerDaysSql('$3')} v ORDER BY v.business_date, v.business_day_id`,
      [A],
    );
    expect(counter.count).toBe(1);
    expect(rows).toEqual([
      { business_day_id: 'S1', business_date: '2026-12-01', generation: 1, earlier_hub: true, closed: true },
      { business_day_id: 'S2c', business_date: '2026-12-02', generation: 2, earlier_hub: true, closed: true },
      { business_day_id: 'S3c', business_date: '2026-12-03', generation: 3, earlier_hub: false, closed: true },
      { business_day_id: 'S4open', business_date: '2026-12-04', generation: 1, earlier_hub: true, closed: false },
      { business_day_id: 'S5', business_date: '2026-12-05', generation: 3, earlier_hub: false, closed: true },
    ]);
    // hidden, never deleted
    const all = await cloud.pool.query(`SELECT count(*)::int AS n FROM owner_days WHERE tenant_id = $1 AND branch_id = $2`, [f.tenantId, A]);
    expect(all.rows[0]).toEqual({ n: 9 });

    // the all-branches form (no branch filter) keeps each allowed branch's own rule
    const both = new TenantScopedRepository(
      assertTenantContext(Object.freeze({ tenantId: f.tenantId, branchIds: Object.freeze([A, f.branches[1]]) })),
      cloud.pool,
    );
    const many = await both.query<{ branch_id: string; business_day_id: string; earlier_hub: boolean }>(
      `SELECT v.branch_id, v.business_day_id, v.earlier_hub FROM ${visibleOwnerDaysSql()} v ORDER BY v.branch_id, v.business_date`,
    );
    expect(many.filter((r) => r.branch_id === f.branches[1])).toEqual([{ branch_id: f.branches[1], business_day_id: 'X1', earlier_hub: false }]);
    expect(many.filter((r) => r.branch_id === A).map((r) => r.business_day_id)).toEqual(['S1', 'S2c', 'S3c', 'S4open', 'S5']);

    // Q07-48 (v0.9.4): earlier_hub = the row's generation < branch_owner_sync.generation. Right after a Reset (a new hub's
    // first start) every row is labelled until the new hub pushes it again; a branch with no sync row labels nothing.
    expect((await reset(cloud, f.branchKey)).json()).toEqual({ data: { generation: 4 } });
    const afterReset = await repo.query<{ business_day_id: string; earlier_hub: boolean }>(
      `SELECT v.business_day_id, v.earlier_hub FROM ${visibleOwnerDaysSql('$3')} v ORDER BY v.business_date, v.business_day_id`,
      [A],
    );
    expect(afterReset).toEqual(['S1', 'S2c', 'S3c', 'S4open', 'S5'].map((id) => ({ business_day_id: id, earlier_hub: true })));
    await pushAll(4, [day(A, 'S5', '2026-12-05')]);
    const repushed = await repo.query<{ business_day_id: string; earlier_hub: boolean }>(
      `SELECT v.business_day_id, v.earlier_hub FROM ${visibleOwnerDaysSql('$3')} v WHERE v.business_date = '2026-12-05'`,
      [A],
    );
    expect(repushed).toEqual([{ business_day_id: 'S5', earlier_hub: false }]);
  });
});
