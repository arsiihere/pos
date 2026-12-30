import { ownerDayHash } from '@pos/domain/hash';
import { OwnerPushResponse } from '@pos/events';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pgCounter } from '../helpers/pg-counter';
import { restaurantFixture, type RestaurantFixture } from '../helpers/restaurant';
import { createTestCloud, type TestCloud } from '../helpers/test-cloud';
import { body, ownerDoc, push, pushDoc } from './helpers';

// 07 v0.9.2 §6.2 (C-12, C-13), T17 (store parts), T18: one transaction — lock or create branch_owner_sync, reset_required
// when the hub's generation is lower, per-doc validation and results, one upsert with the store rule and a cloud-computed
// doc_hash, the sync row update with GREATEST. 3 statements.

let cloud: TestCloud;
let f: RestaurantFixture;
let branch: string;
let counter: ReturnType<typeof pgCounter>;
const T = 1_761_000_000_000;

beforeAll(async () => {
  cloud = await createTestCloud({ testHooks: { handlerStart: () => counter.reset() } });
  counter = pgCounter(cloud.pool);
  f = await restaurantFixture(cloud);
  branch = f.branches[0];
});
afterAll(async () => {
  await cloud.close();
});
beforeEach(async () => {
  await cloud.pool.query('DELETE FROM owner_days');
  await cloud.pool.query('DELETE FROM branch_owner_sync');
  cloud.clock.set(T);
});

async function row(day: string) {
  const { rows } = await cloud.pool.query(
    `SELECT generation, built_seq::int, as_of::text, doc_hash, business_date, open_seq::int, schema_version, received_at::text, doc
       FROM owner_days WHERE tenant_id = $1 AND branch_id = $2 AND business_day_id = $3`,
    [f.tenantId, branch, day],
  );
  return rows[0];
}
async function sync() {
  const { rows } = await cloud.pool.query(
    `SELECT generation, last_push_at::text, last_hub_time::text, open_business_day_id, open_as_of::text
       FROM branch_owner_sync WHERE tenant_id = $1 AND branch_id = $2`,
    [f.tenantId, branch],
  );
  return rows[0];
}
async function guard() {
  const { rows } = await cloud.pool.query(
    `SELECT max_hub_seq::text, needs_reset FROM branch_owner_sync WHERE tenant_id = $1 AND branch_id = $2`,
    [f.tenantId, branch],
  );
  return rows[0];
}
// every answer is checked against the shared contract (07 v0.9.3 §6.2: OwnerPushResponse in @pos/events)
const results = (response: { json(): unknown }) => OwnerPushResponse.parse(response.json()).data.results;

describe('[07 T18] store rule', () => {
  it('first push stores the doc with the cloud hash, and the sync row takes freshness and the generation; 3 statements', async () => {
    const doc = ownerDoc(branch, 'DAY_1');
    const response = await push(cloud, f.branchKey, body(1, [{ ...pushDoc(doc, 100), doc_hash: 'whatever-the-hub-says' }], {
      hub_time: 1_765_430_100_000,
      open_business_day_id: 'DAY_2',
      open_as_of: 1_765_430_050_000,
    }));
    expect(response.statusCode).toBe(200);
    expect(OwnerPushResponse.parse(response.json())).toEqual({ data: { status: 'ok', results: [{ business_day_id: 'DAY_1', result: 'stored' }] } });
    expect(counter.count).toBe(3);
    expect(await row('DAY_1')).toEqual({
      generation: 1,
      built_seq: 100,
      as_of: '1765430000000',
      doc_hash: ownerDayHash(doc),
      business_date: doc.meta.business_date,
      open_seq: doc.meta.open_seq,
      schema_version: 1,
      received_at: String(T),
      doc,
    });
    expect(await sync()).toEqual({
      generation: 1,
      last_push_at: String(T),
      last_hub_time: '1765430100000',
      open_business_day_id: 'DAY_2',
      open_as_of: '1765430050000',
    });
  });

  it('[v0.9.7 §21 Q07-66] open_as_of = hub_time when this push stores or confirms (unchanged) the open doc; else the hub\'s sent value; still 3 statements', async () => {
    const open = ownerDoc(branch, 'DAY_OPEN');
    const other = ownerDoc(branch, 'DAY_OTHER');
    const at = (hub_time: number, open_as_of: number | null, docs: unknown[]) => body(1, docs, { hub_time, open_business_day_id: 'DAY_OPEN', open_as_of });
    // stores the open doc: the old held time the hub sent is replaced by hub_time
    await push(cloud, f.branchKey, at(5_000, 1_000, [pushDoc(open, 100)]));
    expect(counter.count).toBe(3);
    expect((await sync()).open_as_of).toBe('5000');
    // confirms it (unchanged): hub_time too
    await push(cloud, f.branchKey, at(6_000, 1_000, [pushDoc(open, 100)]));
    expect((await sync()).open_as_of).toBe('6000');
    // the open doc refused as stale: the hub's sent value (the held version's time)
    const older = ownerDoc(branch, 'DAY_OPEN', (d) => {
      d.sums.money.sales_minor -= 100;
    });
    expect(results(await push(cloud, f.branchKey, at(7_000, 6_500, [pushDoc(older, 90)])))[0]!.result).toBe('stale');
    expect((await sync()).open_as_of).toBe('6500');
    // the open doc not in this push (a heartbeat, or only another day): the sent value
    await push(cloud, f.branchKey, at(8_000, 7_900, [pushDoc(other, 100)]));
    expect((await sync()).open_as_of).toBe('7900');
    await push(cloud, f.branchKey, at(9_000, 8_900, []));
    expect((await sync()).open_as_of).toBe('8900');
    // the open doc rejected (DOC_*): the sent value
    await push(cloud, f.branchKey, at(10_000, 9_900, [{ ...pushDoc(open, 200), doc: { ...open, extra: 1 } }]));
    expect((await sync()).open_as_of).toBe('9900');
  });

  it('[v0.9.7 §21 Q07-19, owner 12-14] step 4 stores the push\'s utc_offset_ms (the branch zone, known before any day); a lower generation leaves it', async () => {
    const zone = async () => (await cloud.pool.query(`SELECT utc_offset_ms FROM branch_owner_sync WHERE tenant_id = $1 AND branch_id = $2`, [f.tenantId, branch])).rows[0].utc_offset_ms;
    await push(cloud, f.branchKey, body(2, [], { utc_offset_ms: -12_600_000 }));
    expect(counter.count).toBe(3);
    expect(await zone()).toBe(-12_600_000);
    await push(cloud, f.branchKey, body(1, [], { utc_offset_ms: 3_600_000 })); // reset_required: nothing moves
    expect(await zone()).toBe(-12_600_000);
  });

  it('⚠️ [16 K-T2, K-T5] a day whose item is doubted only by its opening is taken, with its shortage; so are null and no key', async () => {
    const shortage = { closed_at: 9, items: 2, limits: { pct_bp: 300, value_minor: 50_000 }, value_minor: 0, count: 0, top: [], unreliable: [{ stock_item_id: 'S1', reason: 'opening_used_after' as const }], under: 0 };
    const docs = [ownerDoc(branch, 'S', (d) => void (d.shortage = shortage)), ownerDoc(branch, 'N', (d) => void (d.shortage = null)), ownerDoc(branch, 'OLD')];
    expect(results(await push(cloud, f.branchKey, body(1, docs.map((d) => pushDoc(d, 1))))).map((r) => r.result)).toEqual(['stored', 'stored', 'stored']);
    expect((await row('S')).doc.shortage).toEqual(shortage);
  });

  it('equal hash → unchanged; higher seq stores; equal seq with a new hash stores; lower seq → stale; higher generation stores', async () => {
    const a = ownerDoc(branch, 'DAY_1');
    const b = ownerDoc(branch, 'DAY_1', (d) => {
      d.sums.money.sales_minor += 100;
    });
    expect(results(await push(cloud, f.branchKey, body(1, [pushDoc(a, 100)])))).toEqual([{ business_day_id: 'DAY_1', result: 'stored' }]);
    // equal hash, equal seq → unchanged
    expect(results(await push(cloud, f.branchKey, body(1, [pushDoc(a, 100)])))[0]!.result).toBe('unchanged');
    // higher seq, same hash → stored (built_seq moves on)
    expect(results(await push(cloud, f.branchKey, body(1, [pushDoc(a, 110)])))[0]!.result).toBe('stored');
    expect((await row('DAY_1')).built_seq).toBe(110);
    // equal seq, new hash → stored
    expect(results(await push(cloud, f.branchKey, body(1, [pushDoc(b, 110)])))[0]!.result).toBe('stored');
    expect((await row('DAY_1')).doc_hash).toBe(ownerDayHash(b));
    // lower seq → stale, nothing changes
    expect(results(await push(cloud, f.branchKey, body(1, [pushDoc(a, 105)])))[0]!.result).toBe('stale');
    expect((await row('DAY_1')).doc_hash).toBe(ownerDayHash(b));
    // higher generation stores even with a lower seq
    expect(results(await push(cloud, f.branchKey, body(2, [pushDoc(a, 5)])))[0]!.result).toBe('stored');
    expect(await row('DAY_1')).toMatchObject({ generation: 2, built_seq: 5, doc_hash: ownerDayHash(a) });
  });

  it('a generation lower than the stored one → reset_required; nothing is stored and the sync row does not move', async () => {
    await push(cloud, f.branchKey, body(3, [pushDoc(ownerDoc(branch, 'DAY_1'), 100)]));
    const before = await sync();
    cloud.clock.set(T + 60_000);
    const response = await push(cloud, f.branchKey, body(2, [pushDoc(ownerDoc(branch, 'DAY_9'), 500)], { hub_time: 1 }));
    expect(OwnerPushResponse.parse(response.json())).toEqual({ data: { status: 'reset_required', results: [] } });
    expect(await row('DAY_9')).toBeUndefined();
    expect(await sync()).toEqual(before);
  });

  it('[v0.9.6 §20 Q-2] step 2 records stale_hub_seen_at (cloud clock) in the lock statement: still 1 statement, nothing else moves', async () => {
    await push(cloud, f.branchKey, body(3, [pushDoc(ownerDoc(branch, 'DAY_1'), 100)]));
    const stale = async () =>
      (await cloud.pool.query(`SELECT stale_hub_seen_at::float8 AS at FROM branch_owner_sync WHERE tenant_id = $1 AND branch_id = $2`, [f.tenantId, branch])).rows[0].at;
    expect(await stale()).toBeNull(); // the current generation never sets it
    const before = await sync();
    cloud.clock.set(T + 60_000);
    await push(cloud, f.branchKey, body(2, [], { hub_time: 1 }));
    expect(counter.count).toBe(1);
    expect(await stale()).toBe(T + 60_000);
    expect(await sync()).toEqual(before);
    await push(cloud, f.branchKey, body(3, [], { hub_time: 2 }));
    expect(await stale()).toBe(T + 60_000); // the current generation leaves it (its newer last_push_at clears the state, Q-2)
  });

  it('a heartbeat (no docs) moves the freshness; still 3 statements', async () => {
    const response = await push(cloud, f.branchKey, body(1, [], { hub_time: 42, open_business_day_id: 'DAY_5', open_as_of: 40 }));
    expect(response.json()).toEqual({ data: { status: 'ok', results: [] } });
    expect(counter.count).toBe(3);
    expect(await sync()).toEqual({ generation: 1, last_push_at: String(T), last_hub_time: '42', open_business_day_id: 'DAY_5', open_as_of: '40' });
  });

  it('[T17] DOC_* rejects while the other docs store', async () => {
    const good = ownerDoc(branch, 'DAY_OK');
    const foreign = ownerDoc(f.other.branchId, 'DAY_FOREIGN');
    const otherOwn = ownerDoc(f.branches[1], 'DAY_SIBLING'); // the tenant's own other branch: still not this key's branch
    const invalid = { ...pushDoc(ownerDoc(branch, 'DAY_BAD')), doc: { ...ownerDoc(branch, 'DAY_BAD'), extra: 1 } };
    const future = { ...pushDoc(ownerDoc(branch, 'DAY_V2')), schema_version: 2 };
    const idMismatch = { ...pushDoc(ownerDoc(branch, 'DAY_X')), business_day_id: 'DAY_Y' };
    const noWrapper = { doc: good };
    const response = await push(cloud, f.branchKey, body(1, [pushDoc(foreign), pushDoc(otherOwn), invalid, future, idMismatch, noWrapper, pushDoc(good)]));
    expect(response.statusCode).toBe(200);
    expect(results(response)).toEqual([
      { business_day_id: 'DAY_FOREIGN', result: 'rejected', code: 'DOC_BRANCH_MISMATCH' },
      { business_day_id: 'DAY_SIBLING', result: 'rejected', code: 'DOC_BRANCH_MISMATCH' },
      { business_day_id: 'DAY_BAD', result: 'rejected', code: 'DOC_INVALID' },
      { business_day_id: 'DAY_V2', result: 'rejected', code: 'DOC_SCHEMA_UNSUPPORTED' },
      { business_day_id: 'DAY_Y', result: 'rejected', code: 'DOC_INVALID' },
      { business_day_id: null, result: 'rejected', code: 'DOC_INVALID' },
      { business_day_id: 'DAY_OK', result: 'stored' },
    ]);
    const { rows } = await cloud.pool.query(`SELECT business_day_id FROM owner_days ORDER BY business_day_id`);
    expect(rows).toEqual([{ business_day_id: 'DAY_OK' }]);
  });

  it('[T17] the same business_day_id twice in one push: the first is used, the second is DOC_INVALID', async () => {
    const a = ownerDoc(branch, 'DAY_1');
    const response = await push(cloud, f.branchKey, body(1, [pushDoc(a, 100), pushDoc(a, 200)]));
    expect(results(response)).toEqual([
      { business_day_id: 'DAY_1', result: 'stored' },
      { business_day_id: 'DAY_1', result: 'rejected', code: 'DOC_INVALID' },
    ]);
    expect((await row('DAY_1')).built_seq).toBe(100);
  });

  it('[T17] a decoded body over 1 MiB (compressed under 1 MiB) is stored', async () => {
    const big = ownerDoc(branch, 'DAY_BIG', (d) => {
      for (let i = 0; i < 3_000; i += 1) d.meta.names.items[`ITEM_${i}`] = `Chicken karahi special number ${i} `.repeat(12);
    });
    const payload = body(1, [pushDoc(big)]);
    expect(JSON.stringify(payload).length).toBeGreaterThan(1_048_576);
    const response = await push(cloud, f.branchKey, payload);
    expect(results(response)).toEqual([{ business_day_id: 'DAY_BIG', result: 'stored' }]);
    expect((await row('DAY_BIG')).doc_hash).toBe(ownerDayHash(big));
  });

  it('two concurrent ingests leave the higher result', async () => {
    const low = ownerDoc(branch, 'DAY_1');
    const high = ownerDoc(branch, 'DAY_1', (d) => {
      d.sums.money.sales_minor += 1;
    });
    for (let round = 0; round < 5; round += 1) {
      await cloud.pool.query('DELETE FROM owner_days');
      const order = round % 2 === 0 ? [pushDoc(low, 100), pushDoc(high, 200)] : [pushDoc(high, 200), pushDoc(low, 100)];
      const answers = await Promise.all(order.map((d) => push(cloud, f.branchKey, body(1, [d]))));
      expect(answers.map((a) => a.statusCode)).toEqual([200, 200]);
      expect(await row('DAY_1')).toMatchObject({ built_seq: 200, doc_hash: ownerDayHash(high) });
    }
  });

  it('[Q07-47, v0.9.4 2a] same generation, hub_seq below max_hub_seq → reset_required; only needs_reset is written; 2 statements; sticky', async () => {
    await push(cloud, f.branchKey, body(1, [pushDoc(ownerDoc(branch, 'DAY_1'), 100)], { hub_seq: 500 }));
    await push(cloud, f.branchKey, body(1, [], { hub_seq: 520 }));
    expect(await guard()).toEqual({ max_hub_seq: '520', needs_reset: false });
    const before = { doc: await row('DAY_1'), sync: await sync() };
    cloud.clock.set(T + 60_000);
    // a restored hub: same generation, its stream head went backwards; its doc would even win on built_seq
    const restored = await push(cloud, f.branchKey, body(1, [pushDoc(ownerDoc(branch, 'DAY_1', (d) => void (d.sums.money.sales_minor += 7)), 900)], { hub_seq: 510, hub_time: 7 }));
    expect(OwnerPushResponse.parse(restored.json())).toEqual({ data: { status: 'reset_required', results: [] } });
    expect(counter.count).toBe(2);
    expect({ doc: await row('DAY_1'), sync: await sync() }).toEqual(before);
    expect(await guard()).toEqual({ max_hub_seq: '520', needs_reset: true });
    // sticky: the original hub (head not behind) is refused too until a Reset; still nothing stored
    const original = await push(cloud, f.branchKey, body(1, [pushDoc(ownerDoc(branch, 'DAY_2'), 950)], { hub_seq: 530 }));
    expect(original.json()).toEqual({ data: { status: 'reset_required', results: [] } });
    expect(counter.count).toBe(2);
    expect(await row('DAY_2')).toBeUndefined();
    expect({ doc: await row('DAY_1'), sync: await sync() }).toEqual(before);
  });

  it('[Q07-47] a higher generation (C-12 path) starts max_hub_seq again from its hub_seq and clears needs_reset', async () => {
    await push(cloud, f.branchKey, body(1, [], { hub_seq: 900 }));
    await push(cloud, f.branchKey, body(1, [], { hub_seq: 10 })); // → needs_reset
    expect(await guard()).toEqual({ max_hub_seq: '900', needs_reset: true });
    const next = await push(cloud, f.branchKey, body(2, [], { hub_seq: 40 }));
    expect(next.json().data.status).toBe('ok');
    expect(await guard()).toEqual({ max_hub_seq: '40', needs_reset: false });
    await push(cloud, f.branchKey, body(2, [], { hub_seq: 60 }));
    expect(await guard()).toEqual({ max_hub_seq: '60', needs_reset: false });
  });

  it('[C-12] a cloud restored behind the hub: the hub generation is raised by GREATEST, never lowered', async () => {
    await push(cloud, f.branchKey, body(5, [pushDoc(ownerDoc(branch, 'DAY_1'), 100)]));
    // the restore brings back a sync row from when the hub was on generation 2
    await cloud.pool.query(`UPDATE branch_owner_sync SET generation = 2`);
    const response = await push(cloud, f.branchKey, body(5, []));
    expect(response.json().data.status).toBe('ok');
    expect((await sync()).generation).toBe(5);
    // a later push with an older generation than the hub's own never lowers it
    expect((await push(cloud, f.branchKey, body(4, []))).json().data.status).toBe('reset_required');
    expect((await sync()).generation).toBe(5);
  });
});
