// 07 v0.9.3 §7.2 steps 0–2 (Y-3, OQ-5, C-1, C-5, C-11), T9: the owner worker, driven tick by tick (no timer is
// asserted). Step 0: no owner_sync_state row → the reset first. Step 1: the open session builds when head > built_seq,
// always updating built_seq / built_at and the doc columns only on a new hash. Step 2: one closed session per tick.
import type { OwnerDay } from '@pos/domain';
import { ownerDayHash } from '@pos/domain/hash';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { OwnerResetResult, OwnerSyncClient } from '../../src/owner-view/cloud-client';
import { ownerWorker } from '../../src/owner-view/worker';
import type { TestHub } from '../helpers/test-hub';
import { closeDay, closeShift, openDay, openShift, put, sale, sessionId, STAFF, startOwnerHub } from './fixtures';

let hub: TestHub;
let cloud: { answers: OwnerResetResult[]; calls: number };

const fakeCloud = (): OwnerSyncClient => ({
  async reset() {
    cloud.calls += 1;
    return cloud.answers.shift() ?? { kind: 'unavailable' };
  },
});

beforeEach(async () => {
  cloud = { answers: [], calls: 0 };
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
});
