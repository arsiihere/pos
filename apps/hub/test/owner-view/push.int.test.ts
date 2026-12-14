// 07 v0.9.3 §7.2 step 3 (C-1, C-6, C-11, N-3, N-8; YAGNI row 11), T14: the owner push.
//   Pending = pushed_hash ≠ doc_hash and not set aside; open session first, then newest open_seq; ≤ 7 docs and a gzipped
//   batch ≤ 512 KB; a heartbeat when nothing is pending; nothing before the first reset; heartbeats only while
//   unauthorized; nothing while reset_required.
//   Response table: stored / unchanged → pushed_hash; rejected → push_error = code; stale → STALE; reset_required → status;
//   400 / 413 / other 4xx → the batch's docs set aside with HTTP_<status>; 401 / 403 → unauthorized; 404 / 5xx / network
//   → offline, nothing else changes. status_at moves only on a change, last_ok_at on every ok.
//   Statements: pending read, results update, status update = 3. Set-aside docs retry at boot and every 24 h.
import { randomBytes } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { OwnerPushDoc, OwnerPushRequest, type OwnerPushResponse } from '@pos/events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { OwnerPushResult, OwnerSyncClient } from '../../src/owner-view/cloud-client';
import { OWNER_PUSH_PACK_BYTES, pushOwnerDays, retrySetAside } from '../../src/owner-view/push';
import { statementCounter } from '../helpers/statement-counter';
import type { TestHub } from '../helpers/test-hub';
import { startOwnerHub } from './fixtures';

let hub: TestHub;
let cloud: { answers: OwnerPushResult[]; sent: Array<{ bytes: number; body: OwnerPushRequest }> };

const client: OwnerSyncClient = {
  reset: async () => ({ kind: 'unavailable' }),
  async push(gz) {
    cloud.sent.push({ bytes: gz.length, body: OwnerPushRequest.parse(JSON.parse(gunzipSync(gz).toString())) });
    return cloud.answers.shift() ?? { kind: 'offline' };
  },
};
const ok = (results: OwnerPushResponse['data']['results']): OwnerPushResult => ({ kind: 'ok', data: { status: 'ok', results } });

beforeEach(async () => {
  cloud = { answers: [], sent: [] };
  hub = await startOwnerHub();
});
afterEach(async () => {
  await hub.close();
});

const db = () => hub.deps.db;
const now = () => hub.clock.branchNow();
const push = (open: { id: string | null; current: boolean } = { id: null, current: false }) => pushOwnerDays({ db: db(), clock: hub.clock, client }, open);

function syncRow(status = 'ok', generation = 4, status_at = 1_000, last_ok_at: number | null = null): void {
  db().prepare('INSERT INTO owner_sync_state (k, generation, status, status_at, last_ok_at) VALUES (1, ?, ?, ?, ?)').run(generation, status, status_at, last_ok_at);
}
function doc(id: string, open_seq: number, o: { closed?: 0 | 1; pushed?: boolean; error?: string; filler?: string } = {}): void {
  const doc_json = JSON.stringify({ meta: { business_day_id: id }, filler: o.filler ?? '' });
  const hash = `H_${id}`;
  db()
    .prepare(
      `INSERT INTO owner_days (business_day_id, business_date, open_seq, opened_at, closed, schema_version, doc_json, doc_hash, built_seq, built_at, pushed_hash, push_error)
       VALUES (?, '2026-12-01', ?, 0, ?, 1, ?, ?, ?, ?, ?, ?)`,
    )
    .run(id, open_seq, o.closed ?? 1, doc_json, hash, open_seq + 100, open_seq + 500, o.pushed === true ? hash : null, o.error ?? null);
}
type DocRow = { business_day_id: string; pushed_hash: string | null; pushed_at: number | null; push_error: string | null; push_error_at: number | null };
const docRows = () => db().prepare('SELECT business_day_id, pushed_hash, pushed_at, push_error, push_error_at FROM owner_days ORDER BY open_seq').all() as DocRow[];
const state = () => db().prepare('SELECT generation, status, status_at, last_ok_at FROM owner_sync_state').get();

describe('[07 §7.2 step 3, T14] owner push', () => {
  it('no owner_sync_state row (before the first reset) → nothing is pushed', async () => {
    doc('BD1', 1);
    await push();
    expect(cloud.sent).toEqual([]);
  });

  it('pending order: the open session first, then newest open_seq; ≤ 7 docs; pushed and set-aside docs are skipped; 3 statements', async () => {
    syncRow();
    for (let i = 1; i <= 9; i += 1) doc(`BD${i}`, i);
    doc('BD10', 10, { pushed: true });
    doc('BD11', 11, { error: 'DOC_INVALID' });
    doc('BDO', 0, { closed: 0 }); // the open session (lowest open_seq here, so the order is by the open id, not by seq)
    const counter = statementCounter(db());
    cloud.answers.push(ok(['BDO', 'BD9', 'BD8', 'BD7', 'BD6', 'BD5', 'BD4'].map((id) => ({ business_day_id: id, result: 'stored' as const }))));
    await push({ id: 'BDO', current: true });
    expect(counter.count).toBe(3);
    const body = cloud.sent[0]!.body;
    expect(body.docs.map((d) => (d as OwnerPushDoc).business_day_id)).toEqual(['BDO', 'BD9', 'BD8', 'BD7', 'BD6', 'BD5', 'BD4']);
    // v0.9.6 Q07-51: the cloud holds no version of the open doc yet (pending, never pushed) → open_as_of null, not now
    expect(body).toMatchObject({ hub_time: now(), generation: 4, open_business_day_id: 'BDO', open_as_of: null });
    // v0.9.7 Q07-19 (owner 12-14): the hub clock's UTC offset rides on every push, so the cloud knows the branch's zone
    expect(body.utc_offset_ms).toBe(-new Date(now()).getTimezoneOffset() * 60_000 || 0);
    const first = OwnerPushDoc.parse(body.docs[0]);
    expect(first).toEqual({ business_day_id: 'BDO', schema_version: 1, doc_hash: 'H_BDO', built_seq: 100, as_of: 500, doc: { meta: { business_day_id: 'BDO' }, filler: '' } });
  });

  it('[Q07-47, v0.9.4 §6.2] the envelope carries hub_seq = the hub-stream head at push, read in the same pending statement', async () => {
    syncRow();
    const head = db().prepare('SELECT COALESCE(MAX(seq), 0) FROM events').pluck().get() as number;
    expect(head).toBeGreaterThan(0);
    const counter = statementCounter(db());
    cloud.answers.push(ok([]));
    await push();
    expect(counter.count).toBe(2); // heartbeat: pending read + status update
    expect(cloud.sent[0]!.body.hub_seq).toBe(head);
  });

  it('open session whose build is not current → open_as_of is its doc built_at, not now', async () => {
    syncRow();
    doc('BDO', 3, { closed: 0, pushed: true });
    cloud.answers.push(ok([]));
    await push({ id: 'BDO', current: false });
    expect(cloud.sent[0]!.body).toMatchObject({ open_business_day_id: 'BDO', open_as_of: 503, docs: [] });
  });

  it('[v0.9.6 Q07-51] the cloud holds the current hash and the build is current → open_as_of = now', async () => {
    syncRow();
    doc('BDO', 3, { closed: 0, pushed: true });
    cloud.answers.push(ok([]));
    await push({ id: 'BDO', current: true });
    expect(cloud.sent[0]!.body).toMatchObject({ open_business_day_id: 'BDO', open_as_of: now(), docs: [] });
  });

  it('[v0.9.6 Q07-51] the open doc pending (a new hash) or set aside → open_as_of = when the cloud accepted the version it holds, never now', async () => {
    syncRow();
    doc('BDO', 3, { closed: 0 });
    db().prepare("UPDATE owner_days SET pushed_hash = 'H_OLD', pushed_at = 777 WHERE business_day_id = 'BDO'").run();
    cloud.answers.push(ok([{ business_day_id: 'BDO', result: 'stored' }]));
    await push({ id: 'BDO', current: true });
    expect(cloud.sent[0]!.body).toMatchObject({ open_business_day_id: 'BDO', open_as_of: 777 }); // pending: the held version's time
    db().prepare("UPDATE owner_days SET pushed_hash = 'H_OLD', pushed_at = 888, push_error = 'DOC_BRANCH_MISMATCH' WHERE business_day_id = 'BDO'").run();
    cloud.answers.push(ok([]));
    await push({ id: 'BDO', current: true });
    expect(cloud.sent[1]!.body).toMatchObject({ open_business_day_id: 'BDO', open_as_of: 888, docs: [] }); // set aside: the same
  });

  it('heartbeat when nothing is pending; ok → last_ok_at = now on every ok, status_at unchanged while status stays ok', async () => {
    syncRow('ok', 4, 1_000, 2_000);
    cloud.answers.push(ok([]));
    await push();
    expect(cloud.sent[0]!.body).toMatchObject({ generation: 4, open_business_day_id: null, open_as_of: null, docs: [] });
    expect(state()).toEqual({ generation: 4, status: 'ok', status_at: 1_000, last_ok_at: now() });
  });

  it('per-doc results: stored / unchanged → pushed_hash; rejected → push_error = its code; stale → STALE', async () => {
    syncRow();
    ['BD1', 'BD2', 'BD3', 'BD4', 'BD5'].forEach((id, i) => doc(id, i + 1));
    cloud.answers.push(
      ok([
        { business_day_id: 'BD5', result: 'stored' },
        { business_day_id: 'BD4', result: 'unchanged' },
        { business_day_id: 'BD3', result: 'rejected', code: 'DOC_INVALID' },
        { business_day_id: null, result: 'rejected', code: 'DOC_SCHEMA_UNSUPPORTED' },
        { business_day_id: 'BD1', result: 'stale' },
      ]),
    );
    await push();
    const t = now();
    expect(docRows()).toEqual([
      { business_day_id: 'BD1', pushed_hash: null, pushed_at: null, push_error: 'STALE', push_error_at: t },
      { business_day_id: 'BD2', pushed_hash: null, pushed_at: null, push_error: 'DOC_SCHEMA_UNSUPPORTED', push_error_at: t }, // matched by position
      { business_day_id: 'BD3', pushed_hash: null, pushed_at: null, push_error: 'DOC_INVALID', push_error_at: t },
      { business_day_id: 'BD4', pushed_hash: 'H_BD4', pushed_at: t, push_error: null, push_error_at: null },
      { business_day_id: 'BD5', pushed_hash: 'H_BD5', pushed_at: t, push_error: null, push_error_at: null },
    ]);
    cloud.answers.push(ok([]));
    await push();
    expect(cloud.sent[1]!.body.docs).toEqual([]); // nothing pending: pushed and set aside
  });

  it('reset_required → status reset_required (status_at = now), no doc changes; later ticks push nothing', async () => {
    syncRow('ok', 4, 1_000, 2_000);
    doc('BD1', 1);
    cloud.answers.push({ kind: 'ok', data: { status: 'reset_required', results: [] } });
    await push();
    expect(state()).toEqual({ generation: 4, status: 'reset_required', status_at: now(), last_ok_at: 2_000 });
    expect(docRows()[0]).toMatchObject({ pushed_hash: null, push_error: null });
    await push();
    expect(cloud.sent).toHaveLength(1);
  });

  it.each([400, 413, 422])('HTTP %i for the whole request → the batch docs are set aside with HTTP_<status>; status unchanged', async (status) => {
    syncRow('ok', 4, 1_000, 2_000);
    doc('BD1', 1);
    doc('BD2', 2);
    doc('BD3', 3, { pushed: true });
    cloud.answers.push({ kind: 'http', status });
    await push();
    expect(docRows().map((r) => r.push_error)).toEqual([`HTTP_${status}`, `HTTP_${status}`, null]);
    expect(state()).toEqual({ generation: 4, status: 'ok', status_at: 1_000, last_ok_at: 2_000 });
  });

  it('401 / 403 → unauthorized; then heartbeats only until an ok, and the docs follow on the next push', async () => {
    syncRow('ok', 4, 1_000, 2_000);
    doc('BD1', 1);
    cloud.answers.push({ kind: 'unauthorized' }, ok([]), ok([{ business_day_id: 'BD1', result: 'stored' }]));
    await push();
    expect(state()).toEqual({ generation: 4, status: 'unauthorized', status_at: now(), last_ok_at: 2_000 });
    expect(docRows()[0]).toMatchObject({ pushed_hash: null, push_error: null });
    await push();
    expect(cloud.sent[1]!.body.docs).toEqual([]); // heartbeat only
    expect(state()).toMatchObject({ status: 'ok', last_ok_at: now() });
    await push();
    expect(cloud.sent[2]!.body.docs).toHaveLength(1);
    expect(docRows()[0]).toMatchObject({ pushed_hash: 'H_BD1' });
  });

  it('404 / 5xx / network → offline; status_at stays at the first offline answer; docs unchanged; 2 statements', async () => {
    syncRow('ok', 4, 1_000, 2_000);
    doc('BD1', 1);
    cloud.answers.push({ kind: 'offline' });
    const counter = statementCounter(db());
    await push();
    expect(counter.count).toBe(2);
    const first = now();
    expect(state()).toEqual({ generation: 4, status: 'offline', status_at: first, last_ok_at: 2_000 });
    hub.clock.advance(60_000);
    cloud.answers.push({ kind: 'offline' });
    await push();
    expect(state()).toEqual({ generation: 4, status: 'offline', status_at: first, last_ok_at: 2_000 });
    expect(docRows()[0]).toMatchObject({ pushed_hash: null, push_error: null });
  });

  it('an ok whose results do not match the docs sent → treated as offline: nothing set aside or marked pushed', async () => {
    syncRow();
    doc('BD1', 1);
    doc('BD2', 2);
    cloud.answers.push(ok([{ business_day_id: 'BD2', result: 'stored' }]));
    await push();
    expect(docRows().map((r) => [r.pushed_hash, r.push_error])).toEqual([
      [null, null],
      [null, null],
    ]);
    expect(state()).toMatchObject({ status: 'offline' });
  });

  it('packing: the gzipped batch stays ≤ 512 KB, dropping the oldest docs; one oversized doc still goes alone', async () => {
    syncRow();
    for (let i = 1; i <= 7; i += 1) doc(`BD${i}`, i, { filler: randomBytes(150_000).toString('base64') }); // ~150 KB gzipped each
    cloud.answers.push(ok([]), ok([]));
    await push();
    const sent = cloud.sent[0]!;
    expect(sent.bytes).toBeLessThanOrEqual(OWNER_PUSH_PACK_BYTES);
    expect(sent.body.docs.map((d) => (d as OwnerPushDoc).business_day_id)).toEqual(['BD7', 'BD6', 'BD5']);
    db().exec('DELETE FROM owner_days');
    doc('BIG', 1, { filler: randomBytes(600_000).toString('base64') });
    await push();
    expect(cloud.sent[1]!.body.docs).toHaveLength(1);
  });

  it('[v0.9.8 §22 Q-17] a set-aside doc goes again 5 min after it was set aside (still the same 3 statements); accepted → cleared; refused again → set aside for another 5 min', async () => {
    syncRow();
    doc('BD1', 1);
    cloud.answers.push(ok([{ business_day_id: 'BD1', result: 'rejected', code: 'DOC_INVALID' }]));
    await push();
    const setAsideAt = docRows()[0]!.push_error_at!;
    expect(docRows()[0]).toMatchObject({ push_error: 'DOC_INVALID' });
    hub.clock.advance(5 * 60_000 - 1);
    await push();
    expect(cloud.sent[1]!.body.docs).toEqual([]); // not yet: a heartbeat
    hub.clock.advance(1);
    cloud.answers.push(ok([{ business_day_id: 'BD1', result: 'rejected', code: 'DOC_INVALID' }]));
    const counter = statementCounter(db());
    await push();
    expect(counter.count).toBe(3);
    expect(cloud.sent[2]!.body.docs.map((d) => (d as { business_day_id: string }).business_day_id)).toEqual(['BD1']);
    expect(docRows()[0]).toMatchObject({ push_error: 'DOC_INVALID', push_error_at: setAsideAt + 5 * 60_000 });
    hub.clock.advance(5 * 60_000);
    cloud.answers.push(ok([{ business_day_id: 'BD1', result: 'stored' }]));
    await push();
    expect(docRows()[0]).toMatchObject({ pushed_hash: 'H_BD1', push_error: null, push_error_at: null });
  });

  it('retrySetAside clears every push_error (hub boot and every 24 h, C-11)', () => {
    syncRow();
    doc('BD1', 1, { error: 'STALE' });
    doc('BD2', 2, { error: 'HTTP_413' });
    doc('BD3', 3, { pushed: true });
    retrySetAside(db());
    expect(docRows().map((r) => [r.push_error, r.push_error_at])).toEqual([
      [null, null],
      [null, null],
      [null, null],
    ]);
  });
});
