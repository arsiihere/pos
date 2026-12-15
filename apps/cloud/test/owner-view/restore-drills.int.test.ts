/// <reference lib="dom" />
// 07 v0.9.3 §7.2 step 3, §6.2, §5.4 (C-12, C-13, R3-M-7), T18b: the three restore drills, a real hub against the real
// cloud over HTTP (the hub's own httpOwnerSyncClient, its worker ticks and reset).
// v0.9.4 Q07-47: drill 3 is the QA drill (restore detection by hub_seq; sticky needs_reset).
// T20 end to end (R5): after a push, the hub's owner-home and the cloud's home give the same output for one session.
// §8 code layout, adapter contract: hubOwnerApi and cloudOwnerApi (apps/client) parse the real route responses of the
// same pushed day (no stubbed shapes), as the recipe client contract does (test/recipes/client-contract.int.test.ts).
//
// A restore is modelled as the hub really has one: a second test hub replays the first hub's commands up to the backup
// point. Test hubs take ids from a counter and run on a fixed clock, so the replay produces the same events, the same
// session ids and the same owner tables; during the replay a fake answers what the real cloud answered at the time
// (the cloud never sees the replay), and after it the hub talks to the real cloud again.
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { assertTenantContext, TenantScopedRepository } from '../../src/db/tenant-scoped-repository';
import { visibleOwnerDaysSql } from '../../src/modules/owner-view/visibility';
import { httpOwnerSyncClient, type OwnerPushResult, type OwnerResetResult, type OwnerSyncClient } from '../../../hub/src/owner-view/cloud-client';
import { ownerSync } from '../../../hub/src/owner-view/sync';
import { ownerWorker } from '../../../hub/src/owner-view/worker';
import { branchConfig, currentConfigEntry, swapBranchConfig } from '../../../hub/src/sync/branch-config-holder';
import { openSession, pairDevice, type TestHub } from '../../../hub/test/helpers/test-hub';
import { closeDay, closeShift, openDay, openShift, sale, sessionId, STAFF, startOwnerHub } from '../../../hub/test/owner-view/fixtures';
import { restaurantFixture, type RestaurantFixture } from '../helpers/restaurant';
import { createTestCloud, type TestCloud } from '../helpers/test-cloud';
import { reset as cloudReset } from './helpers';
import { createCloudAdmin } from '../../../client/src/api/cloud-admin';
import { createHubOwnerApi } from '../../../client/src/features/admin/owner/api';
import { cloudBranches, cloudOwnerApi } from '../../../client/src/features/owner/dashboard/api';
import type { OwnerApi } from '../../../client/src/features/owner-view/api';

const DAY = 86_400_000;

let cloud: TestCloud;
let base: string;
let f: RestaurantFixture;
const hubs: TestHub[] = [];

beforeAll(async () => {
  cloud = await createTestCloud();
  await cloud.app.listen({ host: '127.0.0.1', port: 0 });
  base = `http://127.0.0.1:${(cloud.app.server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await cloud.close();
});
beforeEach(async () => {
  f = await restaurantFixture(cloud); // a fresh tenant: its own branch_owner_sync row
});
afterEach(async () => {
  for (const h of hubs.splice(0)) await h.close();
});

type Answer = OwnerResetResult | OwnerPushResult;
const real = (): OwnerSyncClient => httpOwnerSyncClient(base, f.branchKey);
function recording(log: Answer[]): OwnerSyncClient {
  const c = real();
  return {
    reset: async () => {
      const r = await c.reset();
      log.push(r);
      return r;
    },
    push: async (gz) => {
      const r = await c.push(gz);
      log.push(r);
      return r;
    },
  };
}
function replaying(log: Answer[]): OwnerSyncClient {
  const answers = [...log];
  return { reset: async () => answers.shift() as OwnerResetResult, push: async () => answers.shift() as OwnerPushResult };
}

/** A billing hub (day open) whose owner docs carry the cloud branch's id. */
async function ownerHub(client: OwnerSyncClient): Promise<TestHub> {
  const hub = await startOwnerHub();
  hubs.push(hub);
  const config = branchConfig()!;
  swapBranchConfig({ config: { ...config, branch_id: f.branches[0] }, snapshotHash: 'h'.repeat(64), configVersion: config.config_version, snapshotSchemaVersion: 4, appliedAt: 0 });
  hub.deps.ownerSyncClient = client;
  return hub;
}
const tick = (hub: TestHub) => ownerWorker(hub.app).tick();
/** Ticks until nothing is left to build or push (each tick builds the open session and at most one closed one). */
async function drain(hub: TestHub): Promise<void> {
  const left = () =>
    hub.deps.db
      .prepare(
        `SELECT (SELECT COUNT(*) FROM owner_days WHERE push_error IS NULL AND pushed_hash IS NOT doc_hash)
              + (SELECT COUNT(*) FROM events e WHERE e.stream_type = 'hub' AND e.event_type = 'BusinessDayOpened'
                    AND NOT EXISTS (SELECT 1 FROM owner_days d WHERE d.business_day_id = e.event_id))
              + (SELECT COUNT(*) FROM owner_days WHERE closed = 0 AND business_day_id IS NOT ?)`,
      )
      .pluck()
      .get(hub.deps.state.get().business_day?.closed_at === null ? sessionId(hub) : null) as number;
  for (let i = 0; i < 8; i += 1) {
    await tick(hub);
    if (left() === 0) return;
  }
  throw new Error('owner sync did not drain');
}
const syncState = (hub: TestHub) => hub.deps.db.prepare('SELECT generation, status FROM owner_sync_state').get();
const pushErrors = (hub: TestHub) => hub.deps.db.prepare('SELECT business_day_id, push_error FROM owner_days WHERE push_error IS NOT NULL').all();
async function cloudGeneration(): Promise<number> {
  const r = await cloud.pool.query('SELECT generation FROM branch_owner_sync WHERE tenant_id = $1 AND branch_id = $2', [f.tenantId, f.branches[0]]);
  return (r.rows[0] as { generation: number }).generation;
}
/** Everything the cloud stores for the branch: its owner_days rows and its sync row (needs_reset included). */
async function cloudState(): Promise<{ days: unknown[]; sync: Record<string, unknown> }> {
  const days = await cloud.pool.query('SELECT * FROM owner_days WHERE tenant_id = $1 AND branch_id = $2 ORDER BY business_day_id', [f.tenantId, f.branches[0]]);
  const sync = await cloud.pool.query('SELECT * FROM branch_owner_sync WHERE tenant_id = $1 AND branch_id = $2', [f.tenantId, f.branches[0]]);
  return { days: days.rows, sync: sync.rows[0] as Record<string, unknown> };
}
async function visible(): Promise<Array<{ business_day_id: string; business_date: string; generation: number; earlier_hub: boolean }>> {
  const repo = new TenantScopedRepository(assertTenantContext(Object.freeze({ tenantId: f.tenantId, branchIds: Object.freeze([f.branches[0]]) })), cloud.pool);
  return repo.query(`SELECT v.business_day_id, v.business_date, v.generation, v.earlier_hub FROM ${visibleOwnerDaysSql('$3')} v ORDER BY v.business_date`, [f.branches[0]]);
}

/** The adapters' fetch, answered by the app in process (the real route, no stubbed shape). */
const viaInject = (app: TestHub['app'] | TestCloud['app']) => async (path: string, init?: RequestInit) => {
  const reply = await app.inject({ method: (init?.method ?? 'GET') as 'GET', url: path, headers: init?.headers as Record<string, string> });
  return new Response(reply.body, { status: reply.statusCode, headers: { 'content-type': 'application/json' } });
};
const memory = (items: Record<string, string>) => ({ getItem: (k: string) => items[k] ?? null, setItem: (k: string, v: string) => void (items[k] = v), removeItem: (k: string) => void delete items[k] }) as unknown as Storage;
/** The owner app's cloud client and its owner-view adapter for the fixture's first branch. */
const ownerAppAdmin = () => createCloudAdmin({ fetch: viaInject(cloud.app), storage: memory({ owner_access_token: f.token }), onLoggedOut: () => undefined });
const ownerAppApi = (): OwnerApi => cloudOwnerApi(ownerAppAdmin(), f.branches[0]);

/** T20 / the adapter contract: a closed session (Rs 10.00) and the open one after it (Rs 25.00), same date, pushed. */
async function pushedDay(): Promise<{ hub: TestHub; closed: string; open: string }> {
  const hub = await ownerHub(real());
  openShift(hub, 'SH1');
  sale(hub, 'B1', 1_000, { shift: 'SH1' });
  closeShift(hub, 'SH1');
  const closed = sessionId(hub);
  await closeDay(hub);
  await openDay(hub);
  openShift(hub, 'SH2');
  sale(hub, 'B2', 2_500, { shift: 'SH2' });
  const open = sessionId(hub);
  await drain(hub);
  return { hub, closed, open };
}

/** Session 1 sold and closed, session 2 opened a day later with a sale, both pushed: the backup point of drill 1. */
async function twoSessions(hub: TestHub): Promise<void> {
  openShift(hub, 'SH1');
  sale(hub, 'B1', 1_000, { shift: 'SH1' });
  closeShift(hub, 'SH1');
  await closeDay(hub);
  hub.clock.advance(DAY);
  await openDay(hub);
  openShift(hub, 'SH2');
  sale(hub, 'B2', 2_000, { shift: 'SH2' });
  await drain(hub);
}

describe('[07 T18b] restore drills (hub ↔ cloud)', () => {
  it('(1) restore + Reset: the restored hub wins its dates at the new generation; a date only the old hub had stays visible, labelled earlier_hub', async () => {
    const log: Answer[] = [];
    const hub1 = await ownerHub(recording(log));
    await twoSessions(hub1);
    const [s1, s2] = (hub1.deps.db.prepare('SELECT business_day_id FROM owner_days ORDER BY open_seq').pluck().all() as string[]);
    // the old hub goes on: session 2 closes, session 3 opens the next day; all pushed at generation 1
    closeShift(hub1, 'SH2');
    await closeDay(hub1);
    hub1.clock.advance(DAY);
    await openDay(hub1);
    const s3 = sessionId(hub1);
    await drain(hub1);
    expect(syncState(hub1)).toEqual({ generation: 1, status: 'ok' });
    expect((await visible()).map((v) => [v.business_day_id, v.generation])).toEqual([
      [s1, 1],
      [s2, 1],
      [s3, 1],
    ]);
    await hub1.close();
    hubs.splice(hubs.indexOf(hub1), 1);

    // the box dies; the backup (taken at the end of twoSessions) is restored and the owner presses Reset
    const hub2 = await ownerHub(replaying(log));
    await twoSessions(hub2);
    hub2.deps.ownerSyncClient = real();
    await expect(ownerSync(hub2.app).reset({ reason: 'admin', actor_id: STAFF.manager, device_id: 'hub' })).resolves.toEqual({ generation: 2 });
    sale(hub2, 'B3', 3_000, { shift: 'SH2' }); // session 2 goes on differently on the restored hub
    await drain(hub2);
    expect(syncState(hub2)).toEqual({ generation: 2, status: 'ok' });
    expect(pushErrors(hub2)).toEqual([]);
    const rows = await visible();
    expect(rows.map((v) => [v.business_day_id, v.generation, v.earlier_hub])).toEqual([
      [s1, 2, false],
      [s2, 2, false],
      [s3, 1, true], // only the old hub had this date: still visible, labelled
    ]);
    // plan 7.2 (the restore drill's screen half): the owner app reads the label through its adapter on the real routes —
    // the day list row and Home's earlier_hub list, which the "From an earlier hub" chip renders from (OwnerView.test.tsx)
    const app = ownerAppApi();
    const days = await app.days();
    expect(days.ok).toBe(true);
    if (!days.ok) return;
    expect(days.data.map((d) => [d.business_day_id, d.earlier_hub])).toEqual([
      [s3, true],
      [s2, false],
      [s1, false],
    ]);
    const home = await app.home(s3);
    expect(home.ok && !home.data.building && home.data.home.earlier_hub).toEqual([s3]);
  });

  it('(2) a replacement hub (no owner_sync_state row) resets on its first start, then pushes at the new generation', async () => {
    const hub1 = await ownerHub(real());
    await drain(hub1);
    expect(syncState(hub1)).toEqual({ generation: 1, status: 'ok' });
    await hub1.close();
    hubs.splice(hubs.indexOf(hub1), 1);

    const hub2 = await ownerHub(real());
    const t = await tick(hub2);
    expect(t.reset).toBe('ok');
    expect(syncState(hub2)).toEqual({ generation: 2, status: 'ok' });
    expect(hub2.deps.db.prepare("SELECT json_extract(detail_json, '$.reason') FROM audit_entries WHERE action = 'owner_sync_reset'").pluck().all()).toEqual(['first_start']);
    expect(await cloudGeneration()).toBe(2);
    expect((await visible()).map((v) => [v.business_day_id, v.generation])).toEqual([[sessionId(hub2), 2]]);
  });

  it('(3) [Q07-47, the QA drill] backup → pay → restore → push: reset_required, nothing stored; back to the original → push: reset_required too; Reset clears it', async () => {
    const log: Answer[] = [];
    const hub1 = await ownerHub(recording(log));
    openShift(hub1, 'SH1');
    sale(hub1, 'B1', 1_000, { shift: 'SH1' });
    await drain(hub1); // the backup point: the open session pushed at generation 1
    const s1 = sessionId(hub1);
    const backup = log.length;
    // pay on the original hub after the backup
    for (const [bill, total] of [
      ['B2', 2_000],
      ['B3', 3_000],
    ] as const)
      sale(hub1, bill, total, { shift: 'SH1' });
    await drain(hub1);
    const stored = await cloudState();
    expect(stored.days).toHaveLength(1);
    expect(stored.sync).toMatchObject({ generation: 1, needs_reset: false });

    // restore the backup on a second box: it replays up to the backup point, then talks to the real cloud
    const hub2 = await ownerHub(replaying(log.slice(0, backup)));
    openShift(hub2, 'SH1');
    sale(hub2, 'B1', 1_000, { shift: 'SH1' });
    await drain(hub2);
    hub2.deps.ownerSyncClient = real();
    sale(hub2, 'B9', 9_000, { shift: 'SH1' }); // the restored hub sells on, from a lower stream head
    await tick(hub2);
    expect(syncState(hub2)).toEqual({ generation: 1, status: 'reset_required' }); // the hub shows Reset required
    expect(pushErrors(hub2)).toEqual([]);
    expect(await cloudState()).toEqual({ ...stored, sync: { ...stored.sync, needs_reset: true } }); // only needs_reset moved

    // back to the original box: its head is not behind, but needs_reset is sticky
    await tick(hub1);
    expect(syncState(hub1)).toEqual({ generation: 1, status: 'reset_required' });
    expect(await cloudState()).toEqual({ ...stored, sync: { ...stored.sync, needs_reset: true } });
    // the owner app shows the branch Not live, "needs a Reset" (E15′)
    const home = await ownerAppApi().home(null);
    expect(home.ok && !home.data.building && home.data.home.not_live).toBe('needs_reset');

    // the original hub's Reset gives a new generation; its docs go up again and needs_reset is clear
    await expect(ownerSync(hub1.app).reset({ reason: 'admin', actor_id: STAFF.manager, device_id: 'hub' })).resolves.toEqual({ generation: 2 });
    await drain(hub1);
    expect(syncState(hub1)).toEqual({ generation: 2, status: 'ok' });
    expect((await cloudState()).sync).toMatchObject({ generation: 2, needs_reset: false });
    expect((await visible()).map((v) => [v.business_day_id, v.generation])).toEqual([[s1, 2]]);
  });

  it('(3b) after a restore, another hub of the branch resets → the restored hub (old generation) gets reset_required', async () => {
    const hub1 = await ownerHub(real());
    await drain(hub1);
    expect((await cloudReset(cloud, f.branchKey)).json()).toEqual({ data: { generation: 2 } });
    await tick(hub1); // a heartbeat at generation 1
    expect(syncState(hub1)).toEqual({ generation: 1, status: 'reset_required' }); // the banner
  });

  it('(3c) [v0.9.6 Q-2, QA S343] a Reset on the replacement, then back to the original: after 3 min the owner sees "needs a Reset (was it replaced?)", not "Data delayed"', async () => {
    const original = await ownerHub(real());
    await drain(original);
    await original.close(); // the box is swapped for a replacement …
    hubs.splice(hubs.indexOf(original), 1);
    const replacement = await ownerHub(real()); // no owner_sync_state row: it resets on its first start (generation 2)
    await drain(replacement);
    expect(await cloudGeneration()).toBe(2);
    const seen = () => cloud.pool.query('UPDATE branches SET hub_last_seen_at = $3 WHERE tenant_id = $1 AND branch_id = $2', [f.tenantId, f.branches[0], cloud.clock.branchNow()]);
    const notLive = async () => {
      const home = await ownerAppApi().home(null);
      return home.ok && !home.data.building ? home.data.home.not_live : 'building';
    };
    // … and back to the original box (its own data, generation 1): its first push is refused, then it pushes nothing
    replacement.deps.ownerSyncClient = { reset: () => Promise.reject(new Error('switched off')), push: () => Promise.reject(new Error('switched off')) };
    const back = await ownerHub(real());
    back.deps.db.prepare('INSERT INTO owner_sync_state (k, generation, status, status_at) VALUES (1, 1, ?, 0)').run('ok');
    cloud.clock.set(cloud.clock.branchNow() + 60_000);
    await tick(back);
    expect(syncState(back)).toEqual({ generation: 1, status: 'reset_required' });
    expect(await notLive()).not.toBe('hub_replaced'); // generation 2 pushed within 3 min
    for (let minute = 1; minute <= 3; minute += 1) {
      cloud.clock.set(cloud.clock.branchNow() + 60_000);
      await seen(); // the original's config sync keeps the branch "seen"
      await tick(back);
    }
    expect(await notLive()).toBe('hub_replaced'); // not data_delayed
    cloud.clock.set(cloud.clock.branchNow() + 30 * 60_000); // (inside the owner token's 60-min ttl)
    expect(await notLive()).toBe('hub_replaced'); // no window: it stays until the current generation pushes
    // the replacement pushes again at generation 2: cleared
    replacement.deps.ownerSyncClient = real();
    sale(replacement, 'B7', 700);
    await drain(replacement);
    expect(await notLive()).not.toBe('hub_replaced');
  });

  it('[Q07-51, the QA drill] a not-accepted open doc → two payments → ticks: "Data delayed" within 5 min, never "Live" with old figures; recovers on its own once accepted', async () => {
    const MIN = 60_000;
    const hub = await ownerHub(real());
    openShift(hub, 'SH1');
    sale(hub, 'B1', 1_000, { shift: 'SH1' });
    await drain(hub); // the cloud holds the open doc at Rs 10.00
    const heldAt = hub.clock.branchNow();
    const app = ownerAppApi();
    const hubSales = () => (hub.deps.db.prepare("SELECT json_extract(doc_json, '$.sums.money.sales_minor') FROM owner_days WHERE closed = 0").pluck().get() as number);
    /** The owner app's Home: old figures are "Live" only with their own "as of" (the held version's time), never "now",
     *  and only inside the 5 min C-10 window; past it the branch is "Data delayed". */
    const look = async () => {
      const r = await app.home(null);
      if (!r.ok || r.data.building) throw new Error('owner home not ready');
      const h = r.data.home;
      if (h.not_live === null && h.money?.sales_minor !== hubSales()) {
        expect(h.as_of).toBe(heldAt);
        expect(hub.clock.branchNow() - heldAt).toBeLessThanOrEqual(5 * MIN);
      }
      return h;
    };
    expect((await look()).not_live).toBeNull();

    // force a not-accepted open doc: the hub builds it for another branch (the cloud refuses it, DOC_BRANCH_MISMATCH)
    const entry = currentConfigEntry()!;
    swapBranchConfig({ ...entry, config: { ...entry.config, branch_id: 'Z00000000000000000000000ZZ' } });
    sale(hub, 'B2', 2_000, { shift: 'SH1' }); // pay T1
    hub.clock.advance(MIN);
    await tick(hub);
    expect(pushErrors(hub)).toEqual([{ business_day_id: sessionId(hub), push_error: 'DOC_BRANCH_MISMATCH' }]);
    sale(hub, 'B3', 3_000, { shift: 'SH1' }); // pay Token 18
    let delayedAt: number | null = null;
    for (let m = 2; m <= 7; m += 1) {
      hub.clock.advance(MIN);
      await tick(hub);
      // the hub stays online: its config sync marks it seen every minute (01a §6.1), so E15′ says "Data delayed"
      await cloud.pool.query('UPDATE branches SET hub_last_seen_at = $3 WHERE tenant_id = $1 AND branch_id = $2', [f.tenantId, f.branches[0], cloud.clock.branchNow()]);
      const h = await look();
      if (h.not_live === 'data_delayed' && delayedAt === null) delayedAt = m;
    }
    expect(delayedAt).not.toBeNull();
    expect(delayedAt!).toBeLessThanOrEqual(6); // within 5 min of the last accepted version (+ one tick)

    // the cause is gone; service goes on: the next payment rebuilds the doc with a new hash, so it retries at once
    // (no boot, no 24 h wait)
    swapBranchConfig(entry);
    sale(hub, 'B4', 4_000, { shift: 'SH1' });
    hub.clock.advance(MIN);
    await tick(hub);
    expect(pushErrors(hub)).toEqual([]); // accepted: v0.9.7 Q07-66, the cloud sets open_as_of = hub_time at once
    const h = await look();
    expect(h.not_live).toBeNull();
    expect(h.money?.sales_minor).toBe(10_000);
    expect(h.as_of).toBe(hub.clock.branchNow());
  });

  it('[v0.9.7 §21 Q07-66, the QA steps] no false "Data delayed": the first push after a quiet 5 min, and the first push after a Reset, are Live as of that push', async () => {
    const MIN = 60_000;
    const hub = await ownerHub(real());
    openShift(hub, 'SH1');
    sale(hub, 'B1', 1_000, { shift: 'SH1' });
    await drain(hub);
    const app = ownerAppApi();
    const home = async () => {
      const r = await app.home(null);
      if (!r.ok || r.data.building) throw new Error('owner home not ready');
      return r.data.home;
    };
    const seen = () => cloud.pool.query('UPDATE branches SET hub_last_seen_at = $3 WHERE tenant_id = $1 AND branch_id = $2', [f.tenantId, f.branches[0], cloud.clock.branchNow()]);
    // (a) quiet for 6 min (heartbeats only), then a sale; the regular tick pushes it
    for (let m = 1; m <= 6; m += 1) {
      hub.clock.advance(MIN);
      cloud.clock.set(cloud.clock.branchNow() + MIN);
      await tick(hub);
      await seen();
    }
    sale(hub, 'B2', 2_000, { shift: 'SH1' });
    hub.clock.advance(MIN);
    cloud.clock.set(cloud.clock.branchNow() + MIN);
    await tick(hub);
    let h = await home();
    expect(h.not_live).toBeNull();
    expect(h.money?.sales_minor).toBe(3_000);
    expect(h.as_of).toBe(hub.clock.branchNow());
    // (b) right after a Reset: the first push of the new generation
    await expect(ownerSync(hub.app).reset({ reason: 'admin', actor_id: STAFF.manager, device_id: 'hub' })).resolves.toEqual({ generation: 2 });
    hub.clock.advance(MIN);
    cloud.clock.set(cloud.clock.branchNow() + MIN);
    await drain(hub);
    h = await home();
    expect(h.not_live).toBeNull();
    expect(h.as_of).toBe(hub.clock.branchNow());
  });

  it('[T20, R5] after a push, the hub owner-home and the cloud home give the same output for the same session (as_of aside)', async () => {
    const { hub, closed, open } = await pushedDay();
    const device = pairDevice(hub, { type: 'tablet' });
    const session = openSession(hub, { kind: 'admin', staffId: STAFF.manager, deviceId: device.deviceId });
    const hubHome = async (id: string) => {
      const r = await hub.app.inject({ method: 'GET', url: `/admin/queries/owner-home?business_day_id=${id}`, headers: { authorization: `Bearer ${device.token}`, 'x-admin-session': session.token } });
      expect(r.statusCode).toBe(200);
      return (r.json() as { data: unknown }).data;
    };
    const cloudHome = async (id: string) => {
      const r = await cloud.app.inject({ method: 'GET', url: `/v1/admin/owner-view/home?branch_id=${f.branches[0]}&business_day_id=${id}`, headers: { authorization: `Bearer ${f.token}` } });
      expect(r.statusCode).toBe(200);
      return (r.json() as { data: unknown }).data;
    };
    for (const id of [closed, open]) {
      const [h, c] = [await hubHome(id), await cloudHome(id)];
      expect(h).toMatchObject({ money: { sales_minor: id === open ? 2_500 : 1_000 }, open: id === open });
      expect(withoutAsOf(c)).toEqual(withoutAsOf(h));
    }
  });
});

describe('[07 §8, §6.1, §6.3] owner screen adapters against the real routes', () => {
  it('hubOwnerApi and cloudOwnerApi parse the real days / home / sales / leaks answers of one pushed day to the same figures', async () => {
    const { hub, closed, open } = await pushedDay();
    const date = (hub.deps.db.prepare('SELECT business_date FROM owner_days WHERE business_day_id = ?').pluck().get(open) as string);
    const device = pairDevice(hub, { type: 'tablet' });
    const session = openSession(hub, { kind: 'admin', staffId: STAFF.manager, deviceId: device.deviceId });
    const hubApi = createHubOwnerApi({
      fetch: viaInject(hub.app),
      storage: memory({ admin_session_token: session.token, admin_staff_id: STAFF.manager }),
      readDeviceToken: async () => device.token,
      readDeviceId: async () => device.deviceId,
      onSignedOut: () => undefined,
    }).owner;
    const admin = ownerAppAdmin();
    const cloudApi = ownerAppApi();

    const reads = async (api: OwnerApi) => ({
      days: await api.days(),
      newest: await api.home(null),
      closed: await api.home(closed),
      sales: await api.sales(date, date),
      leaks: await api.leaks(date, date),
    });
    const [h, c] = [await reads(hubApi), await reads(cloudApi)];
    for (const [where, r] of [['hub', h], ['cloud', c]] as const) {
      for (const [name, answer] of Object.entries(r)) expect(answer.ok, `${where} ${name}`).toBe(true);
      const ok = <T>(x: { ok: boolean; data?: T }) => x.data as T;
      const days = ok(r.days);
      expect(days.map((d) => [d.business_day_id, d.closed, d.sales_minor, d.business_date]), `${where} days`).toEqual([
        [open, false, 2_500, date],
        [closed, true, 1_000, date],
      ]);
      const newest = ok(r.newest);
      expect(newest.building, `${where} home(null)`).toBe(false);
      if (newest.building) continue;
      // v0.9.4 Q07-5: no session picked → the whole date merged (both sessions)
      expect(newest.home, `${where} home(null)`).toMatchObject({ scope: 'date', open: true, money: { sales_minor: 3_500 } });
      const day = ok(r.closed);
      expect(!day.building && day.home, `${where} home(closed)`).toMatchObject({ scope: 'session', open: false, money: { sales_minor: 1_000 } });
      // owner-sales / owner-leaks parse to { building, view } (the adapters' OwnerRangeRead)
      expect(ok(r.sales), `${where} sales`).toMatchObject({ building: false, view: { money: { sales_minor: 3_500 } } });
      expect(ok(r.leaks), `${where} leaks`).toMatchObject({ building: false, view: { kinds: expect.any(Array), baselines: [{ business_date: date }] } });
    }
    // R5: the screens get the same figures from either adapter (as_of aside)
    expect(withoutAsOf(c.sales)).toEqual(withoutAsOf(h.sales));
    expect(withoutAsOf(c.leaks)).toEqual(withoutAsOf(h.leaks));
    expect(withoutAsOf(c.closed)).toEqual(withoutAsOf(h.closed));
    // All branches (cloud only): the branch's card parses
    const all = await cloudBranches(admin, date);
    expect(all.ok).toBe(true);
    // D-3: each card carries its doc's utc_offset_ms (the hub's, from meta); the client never assumes a zone
    const offset = JSON.parse(hub.deps.db.prepare('SELECT doc_json FROM owner_days WHERE business_day_id = ?').pluck().get(open) as string).meta.utc_offset_ms as number;
    expect(all.ok && all.data.cards.map((c) => [c.branch_id, c.business_day_id, c.utc_offset_ms])).toEqual(
      f.branches.map((b, i) => (i === 0 ? [b, open, offset] : [b, null, null])), // a branch with no session: null, no zone assumed
    );
  });
});

/** T20: `as_of` (hub built_at / cloud as_of) is the one field the two reads may differ on. `now` matches because the
 *  hub and cloud test clocks start at the same instant. */
function withoutAsOf(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(withoutAsOf);
  if (typeof v !== 'object' || v === null) return v;
  return Object.fromEntries(Object.entries(v).filter(([k]) => k !== 'as_of').map(([k, x]) => [k, withoutAsOf(x)]));
}
