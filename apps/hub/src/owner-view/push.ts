// 07 v0.9.3 §7.2 step 3 (C-1, C-6, C-11, N-3, N-8; YAGNI row 11): the owner push, against the @pos/events contract.
// The worker runs it under the FIFO mutex it shares with the reset (sync.ts), so a reset never interleaves with a push.
//   Pending: pushed_hash ≠ doc_hash and not set aside (or set aside ≥ 5 min ago, v0.9.8 Q-17); the open session first, then newest open_seq; ≤ 7 docs, and the
//   gzipped batch ≤ 512 KB (the oldest docs wait for the next tick; one doc always goes). Nothing is pending → heartbeat.
//   Nothing before the first reset (no owner_sync_state row), nothing while reset_required, heartbeats only while
//   unauthorized.
//   Statements: the pending read, the results update, the status update = 3; ⚠️ 14 v0.3 P-32: with `suppliers` + 3 (its
//   reads), + 1 when the cloud confirmed lines.
import { promisify } from 'node:util';
import { gzip as gzipCb } from 'node:zlib';
import { OWNER_PUSH_MAX_DOCS } from '@pos/events';
import type Database from 'better-sqlite3';
import type { Clock } from '../lib/clock.js';
import { keepSupplierAck, supplierPart } from '../suppliers/push.js';
import type { OwnerSyncClient } from './cloud-client.js';
import { hubTime } from '../lib/hub-time.js';

const gzip = promisify(gzipCb);

/** §7.2: the gzipped batch bound (the cloud's own limit is 1 MiB compressed, §7.3). */
export const OWNER_PUSH_PACK_BYTES = 512 * 1024;

/** One statement: the sync row, the open doc's built_at, the hub-stream head (v0.9.4 Q07-47 hub_seq), and the pending docs (a LEFT JOIN, so a heartbeat still reads the row). */
const PENDING_SQL = `
SELECT s.generation, s.status,
       (SELECT built_at FROM owner_days WHERE business_day_id = @open) AS open_built_at,
       (SELECT pushed_hash IS doc_hash FROM owner_days WHERE business_day_id = @open) AS open_held_current,
       (SELECT pushed_at FROM owner_days WHERE business_day_id = @open) AS open_held_at,
       (SELECT COALESCE(MAX(seq), 0) FROM events) AS hub_seq,
       d.business_day_id, d.schema_version, d.doc_hash, d.built_seq, d.built_at AS as_of, d.doc_json
  FROM owner_sync_state s
  LEFT JOIN (SELECT * FROM owner_days
              WHERE (push_error IS NULL OR push_error_at <= @retry_before) AND (pushed_hash IS NULL OR pushed_hash <> doc_hash)
              ORDER BY business_day_id IS @open DESC, open_seq DESC LIMIT ${OWNER_PUSH_MAX_DOCS}) d ON 1
 WHERE s.k = 1`;

/** One statement for every result: stored / unchanged → pushed_hash = the hash sent; anything else → push_error. */
const RESULTS_SQL = `
UPDATE owner_days SET
  pushed_hash   = CASE WHEN j.error IS NULL THEN j.hash ELSE pushed_hash END,
  pushed_at     = CASE WHEN j.error IS NULL THEN @at ELSE pushed_at END,
  push_error    = j.error,
  push_error_at = CASE WHEN j.error IS NULL THEN NULL ELSE @at END
FROM (SELECT value ->> 'id' AS id, value ->> 'hash' AS hash, value ->> 'error' AS error FROM json_each(@rows)) j
WHERE owner_days.business_day_id = j.id`;

/** status_at moves only when the status changes; last_ok_at on every ok (A1). */
const STATUS_SQL = `
UPDATE owner_sync_state SET
  status = @status,
  status_at = CASE WHEN status = @status THEN status_at ELSE @at END,
  last_ok_at = CASE WHEN @status = 'ok' THEN @at ELSE last_ok_at END
WHERE k = 1`;

/** v0.9.8 Q-17: a set-aside doc is pending again 5 min after it was set aside (push_error_at); a refusal sets it aside anew. */
export const OWNER_SET_ASIDE_RETRY_MS = 5 * 60_000;

/** C-11: set-aside docs are retried at hub boot and every 24 h (and on a new hash: worker STORE_SQL, v0.9.6 Q07-51). */
const RETRY_SQL = 'UPDATE owner_days SET push_error = NULL, push_error_at = NULL WHERE push_error IS NOT NULL';

type PendingRow = {
  generation: number;
  status: 'ok' | 'reset_required' | 'unauthorized' | 'offline';
  open_built_at: number | null;
  /** v0.9.6 Q07-51: the cloud holds the open doc's current hash (`pushed_hash = doc_hash`). */
  open_held_current: 0 | 1 | null;
  /** When the cloud accepted the version it holds; the hub's doc equalled it then (built and pushed in one tick). */
  open_held_at: number | null;
  hub_seq: number;
  business_day_id: string | null;
  schema_version: number;
  doc_hash: string;
  built_seq: number;
  as_of: number;
  doc_json: string;
};

export interface OwnerPushDeps {
  db: Database.Database;
  clock: Clock;
  client: OwnerSyncClient;
  /** 10 A22b, 07 v0.9.12 O-2: meta.last_backup_at { local, usb } (the pairs' own times); absent → no meta */
  lastBackupAt?: () => { local: number | null; usb: number | null };
  /** ⚠️ 14 v0.3 P-32: the suppliers' entries go with the days */
  suppliers?: boolean;
}

/** `open`: the open session (step 1), and whether its doc is current after step 1 (C-1: then open_as_of = now, when the cloud holds it). */
export async function pushOwnerDays(deps: OwnerPushDeps, open: { id: string | null; current: boolean }): Promise<void> {
  const now = deps.clock.branchNow();
  const rows = deps.db.prepare(PENDING_SQL).all({ open: open.id, retry_before: now - OWNER_SET_ASIDE_RETRY_MS }) as PendingRow[];
  const head = rows[0];
  if (head === undefined || head.status === 'reset_required') return;
  const pending = head.status === 'unauthorized' ? [] : rows.filter((r) => r.business_day_id !== null);
  // v0.9.6 Q07-51 (§7.2 step 1): open_as_of is the time of the version the cloud HOLDS. Only when the cloud holds the
  // open doc's current hash does it follow the hub (now when current, else its build time); while the open doc is
  // pending or set aside it stays at the held version's time, so the cloud's E15′ turns "Data delayed" after 5 min.
  const openAsOf = open.id === null ? null : head.open_held_current === 1 ? (open.current ? now : head.open_built_at) : head.open_held_at;
  const meta = deps.lastBackupAt === undefined ? '' : `"meta":${JSON.stringify({ last_backup_at: deps.lastBackupAt() })},`;
  const envelope = `{"hub_time":${now},"utc_offset_ms":${hubTime(deps.clock).utc_offset_ms},"generation":${head.generation},"hub_seq":${head.hub_seq},"open_business_day_id":${JSON.stringify(open.id)},"open_as_of":${JSON.stringify(openAsOf)},${meta}`;
  const suppliers = deps.suppliers === true ? supplierPart(deps.db, head.generation) : null;
  // The stored doc_json goes into the body as it is (no parse and re-stringify).
  const entries = pending.map(
    (r) =>
      `{"business_day_id":${JSON.stringify(r.business_day_id)},"schema_version":${r.schema_version},"doc_hash":${JSON.stringify(r.doc_hash)},"built_seq":${r.built_seq},"as_of":${r.as_of},"doc":${r.doc_json}}`,
  );
  let count = entries.length;
  let lines = suppliers?.lines.length ?? 0;
  const pack = (): Promise<Buffer> => {
    const part = suppliers === null ? '' : `"suppliers":{"added":[${suppliers.added.join(',')}],"lines":[${suppliers.lines.slice(0, lines).join(',')}],"head":${JSON.stringify(suppliers.head)}},`;
    return gzip(`${envelope}${part}"docs":[${entries.slice(0, count).join(',')}]}`);
  };
  let gz = await pack();
  while (gz.length > OWNER_PUSH_PACK_BYTES && (count > 1 || lines > 1)) {
    if (count > 1) count -= 1;
    else lines = Math.ceil(lines / 2);
    gz = await pack();
  }
  const sent = pending.slice(0, count);
  const answer = await deps.client.push(gz);
  const at = deps.clock.branchNow();
  const setStatus = (status: PendingRow['status']) => deps.db.prepare(STATUS_SQL).run({ status, at });

  if (answer.kind === 'unauthorized') return void setStatus('unauthorized');
  if (answer.kind === 'offline') return void setStatus('offline');
  if (answer.kind === 'http') {
    // YAGNI row 11: the whole batch is set aside; per-doc problems already come back as DOC_*. The status is untouched.
    if (sent.length > 0) deps.db.prepare(RESULTS_SQL).run({ at, rows: JSON.stringify(sent.map((r) => ({ id: r.business_day_id, hash: r.doc_hash, error: `HTTP_${answer.status}` }))) });
    return;
  }
  if (answer.data.status === 'reset_required') return void setStatus('reset_required');
  keepSupplierAck(deps.db, head.generation, answer.data.supplier_ack);
  // Results come in the order of `docs`; a reply that does not match what was sent changes nothing (as offline).
  if (answer.data.results.length !== sent.length) return void setStatus('offline');
  if (sent.length > 0) {
    const rowsOut = sent.map((r, i) => {
      const res = answer.data.results[i]!;
      const error = res.result === 'rejected' ? res.code : res.result === 'stale' ? 'STALE' : null;
      return { id: r.business_day_id, hash: r.doc_hash, error };
    });
    deps.db.prepare(RESULTS_SQL).run({ at, rows: JSON.stringify(rowsOut) });
  }
  setStatus('ok');
}

export function retrySetAside(db: Database.Database): void {
  db.prepare(RETRY_SQL).run();
}
