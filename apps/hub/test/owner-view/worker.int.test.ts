// 07 v0.9.3 §7.2 steps 0–2 (Y-3, OQ-5, C-1, C-5, C-11), T9: the owner worker, driven tick by tick (no timer is
// asserted). Step 0: no owner_sync_state row → the reset first. Step 1: the open session builds when head > built_seq,
// always updating built_seq / built_at and the doc columns only on a new hash. Step 2: one closed session per tick.
// Step 3 (T14, C-6, N-3, N-8): the push after the builds, under the FIFO mutex shared with the reset.
import { gunzipSync } from 'node:zlib';
import type { OwnerDay } from '@pos/domain';
import { OwnerPushRequest, type OwnerPushDoc } from '@pos/events';
import { ownerDayHash } from '@pos/domain/hash';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OwnerPushResult, OwnerResetResult, OwnerSyncClient } from '../../src/owner-view/cloud-client';
import { ownerSync } from '../../src/owner-view/sync';
import { ownerWorker } from '../../src/owner-view/worker';
import type { TestHub } from '../helpers/test-hub';
import { closeDay, closeShift, openDay, openShift, put, sale, sessionId, STAFF, startOwnerHub } from './fixtures';

let hub: TestHub;
let cloud: { answers: OwnerResetResult[]; calls: number; pushes: OwnerPushRequest[]; pushAnswers: OwnerPushResult[]; hold: Promise<void> | null; onReset: (() => void) | null };

const fakeCloud = (): OwnerSyncClient => ({
  async reset() {
    cloud.calls += 1;
    cloud.onReset?.();
    return cloud.answers.shift() ?? { kind: 'unavailable' };
  },
  async push(gz) {
    cloud.pushes.push(OwnerPushRequest.parse(JSON.parse(gunzipSync(gz).toString())));
    if (cloud.hold !== null) await cloud.hold;
    return cloud.pushAnswers.shift() ?? { kind: 'offline' };
  },
});

beforeEach(async () => {
  cloud = { answers: [], calls: 0, pushes: [], pushAnswers: [], hold: null, onReset: null };
  hub = await startOwnerHub();
  hub.deps.ownerSyncClient = fakeCloud();
});
afterEach(async () => {
  await hub.close();
});

type Row = { business_day_id: string; closed: number; schema_version: number; doc_hash: string; built_seq: number; built_at: number; doc_json: string };
const rows = () => hub.deps.db.prepare('SELECT business_day_id, closed, schema_version, doc_hash, built_seq, built_at, doc_json FROM owner_days ORDER BY open_seq').all() as Row[];
const row = (id: string) => rows().find((r) => r.business_day_id === id);
const head = () => hub.deps.db.prepare('SELECT MAX(seq) FROM events').pluck().get() as number;
const tick = () => ownerWorker(hub.app).tick();

/** Three closed sessions and an open one (day_min_gap 0: all on one date). */
async function sessions(): Promise<{ closed: string[]; open: string }> {
  const closed: string[] = [];
  for (let i = 1; i <= 3; i += 1) {
    openShift(hub, `SH${i}`);
    sale(hub, `B${i}`, 1_000 * i, { shift: `SH${i}` });
    closeShift(hub, `SH${i}`);
    closed.push(sessionId(hub));
    await closeDay(hub);
    await openDay(hub);
  }
  return { closed, open: sessionId(hub) };
}

describe('[07 §7.2, T9] owner worker', () => {
  it('step 0: no owner_sync_state row → the first-start reset runs before anything else; cloud down → retried next tick', async () => {
    const first = await tick();
    expect(cloud.calls).toBe(1);
    expect(first.reset).toBe('unavailable');
    expect(hub.deps.db.prepare('SELECT COUNT(*) FROM owner_sync_state').pluck().get()).toBe(0);
    cloud.answers.push({ kind: 'ok', generation: 1 });
    cloud.pushAnswers.push({ kind: 'ok', data: { status: 'ok', results: [{ business_day_id: sessionId(hub), result: 'stored' }] } }); // step 3: the open doc
    const second = await tick();
    expect(second.reset).toBe('ok');
    expect(hub.deps.db.prepare('SELECT generation, status FROM owner_sync_state').get()).toEqual({ generation: 1, status: 'ok' });
    expect(hub.deps.db.prepare("SELECT actor_staff_id, detail_json FROM audit_entries WHERE action = 'owner_sync_reset'").all()).toEqual([
      { actor_staff_id: null, detail_json: JSON.stringify({ generation: 1, reason: 'first_start', envelope_actor_id: null }) },
    ]);
    expect((await tick()).reset).toBeNull(); // a row exists: no more resets
    expect(cloud.calls).toBe(2);
  });

  it('step 1: the open session builds when head > built_seq; head = built_seq → no build', async () => {
    cloud.answers.push({ kind: 'ok', generation: 1 });
    openShift(hub);
    sale(hub, 'B1', 10_000);
    const id = sessionId(hub);
    const t1 = await tick();
    expect(t1.open).toBe('built');
    const r1 = row(id)!;
    expect(r1).toMatchObject({ closed: 0, schema_version: 1, built_seq: head() }); // step 0's reset event is before the build
    expect((JSON.parse(r1.doc_json) as OwnerDay).sums.money.sales_minor).toBe(10_000);
    expect(r1.doc_hash).toBe(ownerDayHash(JSON.parse(r1.doc_json) as OwnerDay));
    const t2 = await tick();
    expect(t2.open).toBe('current');
    expect(row(id)).toEqual(r1);
  });

  it('a figure-neutral rebuild moves built_seq / built_at, keeps the doc columns, and leaves nothing pending', async () => {
    cloud.answers.push({ kind: 'ok', generation: 1 });
    openShift(hub);
    sale(hub, 'B1', 10_000);
    const id = sessionId(hub);
    await tick();
    hub.deps.db.prepare('UPDATE owner_days SET pushed_hash = doc_hash').run();
    const before = row(id)!;
    // a new event that changes no figure of the doc
    put(hub, [{ stream_type: 'hub', stream_id: hub.deps.config.provisioned!.branch_id, event_type: 'PrinterSaved', payload: { printer_id: 'PR_1', name: 'Kitchen', connection: 'lan', address: '192.168.10.50', paper_width_mm: 80, archived: false } }], STAFF.manager);
    hub.clock.advance(60_000);
    expect((await tick()).open).toBe('built');
    const after = row(id)!;
    expect(after.built_seq).toBe(head());
    expect(after.built_seq).toBeGreaterThan(before.built_seq);
    expect(after.built_at).toBe(hub.clock.branchNow());
    expect(after.built_at).toBeGreaterThan(before.built_at);
    expect({ doc_hash: after.doc_hash, doc_json: after.doc_json }).toEqual({ doc_hash: before.doc_hash, doc_json: before.doc_json });
    expect(hub.deps.db.prepare('SELECT COUNT(*) FROM owner_days WHERE pushed_hash IS NOT doc_hash').pluck().get()).toBe(0);
  });

  it('step 2: one closed session per tick — closed since built → no doc (newest first) → older schema_version → oldest built_at', async () => {
    cloud.answers.push({ kind: 'ok', generation: 1 });
    const s = await sessions();
    const [c1, c2, c3] = s.closed as [string, string, string];
    // backfill: the open session first (step 1), then the closed ones with no doc, newest first
    const picks: Array<string | null> = [];
    for (let i = 0; i < 3; i += 1) picks.push((await tick()).closed);
    expect(picks).toEqual([c3, c2, c1]);
    expect(rows().map((r) => r.business_day_id)).toEqual([c1, c2, c3, s.open]);
    expect(rows().map((r) => r.closed)).toEqual([1, 1, 1, 0]);

    // a session closed since its doc was built comes first; then an older schema_version; then the oldest built_at
    hub.deps.db.prepare('UPDATE owner_days SET closed = 0 WHERE business_day_id = ?').run(c1);
    hub.deps.db.prepare('UPDATE owner_days SET schema_version = 0 WHERE business_day_id = ?').run(c3);
    hub.deps.db.prepare('UPDATE owner_days SET built_at = 5 WHERE business_day_id = ?').run(c2);
    expect((await tick()).closed).toBe(c1);
    expect((await tick()).closed).toBe(c3);
    expect(row(c3)!.schema_version).toBe(1);
    expect((await tick()).closed).toBe(c2);
  });

  it('an overrun skips: a tick while one is running does nothing', async () => {
    cloud.answers.push({ kind: 'ok', generation: 1 });
    const a = tick();
    const b = await tick();
    expect(b.skipped).toBe(true);
    expect((await a).skipped).toBe(false);
  });

  it('step 3: the tick pushes after its builds (nothing before the first reset); the open session goes first (open_as_of per v0.9.6)', async () => {
    openShift(hub);
    sale(hub, 'B1', 10_000);
    const id = sessionId(hub);
    await tick(); // the reset fails: built, nothing pushed
    expect(cloud.pushes).toEqual([]);
    cloud.answers.push({ kind: 'ok', generation: 2 });
    cloud.pushAnswers.push({ kind: 'ok', data: { status: 'ok', results: [{ business_day_id: id, result: 'stored' }] } });
    const t = await tick();
    expect(t.pushed).toBe(true);
    // v0.9.6 Q07-51: the cloud holds no version yet, so the first push says null; once it holds the current hash, now
    expect(cloud.pushes[0]).toMatchObject({ generation: 2, open_business_day_id: id, open_as_of: null });
    expect(cloud.pushes[0]!.docs.map((d) => (d as OwnerPushDoc).business_day_id)).toEqual([id]);
    expect(row(id)).toMatchObject({ doc_hash: hub.deps.db.prepare('SELECT pushed_hash FROM owner_days').pluck().get() });
  });

  it('[v0.9.6 Q07-51] a set-aside doc retries as soon as it is rebuilt with a new hash; an equal-hash build keeps it aside', async () => {
    openShift(hub);
    sale(hub, 'B1', 10_000);
    const id = sessionId(hub);
    const aside = () => hub.deps.db.prepare('SELECT push_error FROM owner_days WHERE business_day_id = ?').pluck().get(id);
    cloud.answers.push({ kind: 'ok', generation: 2 });
    cloud.pushAnswers.push({ kind: 'ok', data: { status: 'ok', results: [{ business_day_id: id, result: 'rejected', code: 'DOC_BRANCH_MISMATCH' }] } });
    await tick();
    expect(aside()).toBe('DOC_BRANCH_MISMATCH');
    cloud.pushAnswers.push({ kind: 'ok', data: { status: 'ok', results: [] } });
    await tick(); // nothing new: no build, still aside, a heartbeat
    expect(aside()).toBe('DOC_BRANCH_MISMATCH');
    expect(cloud.pushes[1]!.docs).toEqual([]);
    sale(hub, 'B2', 5_000); // a new hash
    cloud.pushAnswers.push({ kind: 'ok', data: { status: 'ok', results: [{ business_day_id: id, result: 'stored' }] } });
    await tick();
    expect(cloud.pushes[2]!.docs.map((d) => (d as OwnerPushDoc).business_day_id)).toEqual([id]);
    expect(aside()).toBeNull();
  });

  it('T14 mutex: a reset waits for an in-flight push; the push results apply first, then the reset clears the hashes; no banner', async () => {
    cloud.answers.push({ kind: 'ok', generation: 1 });
    openShift(hub);
    sale(hub, 'B1', 10_000);
    const id = sessionId(hub);
    let release!: () => void;
    cloud.hold = new Promise<void>((r) => (release = r));
    cloud.pushAnswers.push({ kind: 'ok', data: { status: 'ok', results: [{ business_day_id: id, result: 'stored' }] } });
    const ticking = tick();
    await vi.waitFor(() => expect(cloud.pushes).toHaveLength(1)); // the push is in flight, holding the mutex
    cloud.answers.push({ kind: 'ok', generation: 2 });
    let seenAtReset: unknown = 'not called';
    cloud.onReset = () => (seenAtReset = hub.deps.db.prepare('SELECT pushed_hash FROM owner_days').pluck().get());
    const resetting = ownerSync(hub.app).reset({ reason: 'admin', actor_id: STAFF.manager, device_id: 'hub' });
    await new Promise((r) => setImmediate(r));
    expect(seenAtReset).toBe('not called'); // queued behind the push
    release();
    await ticking;
    await expect(resetting).resolves.toEqual({ generation: 2 });
    expect(seenAtReset).toBe(row(id)!.doc_hash); // the push's results applied before the reset ran
    expect(hub.deps.db.prepare('SELECT pushed_hash FROM owner_days').pluck().get()).toBeNull(); // then the reset cleared them
    expect(hub.deps.db.prepare('SELECT generation, status FROM owner_sync_state').get()).toEqual({ generation: 2, status: 'ok' }); // no banner
  });
});
