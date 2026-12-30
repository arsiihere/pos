// 07 v0.9.3 §7.2 steps 0–2 (C-1, C-5, C-11, Y-3, OQ-5): the owner worker. One 60 s tick that never overlaps (an overrun
// skips a tick).
//   0. First start (no owner_sync_state row): the reset (§6.2, reason first_start, no actor). Nothing is pushed until it
//      succeeds (step 3, batch 5).
//   1. Open session: head > built_seq → build; every build updates built_seq / built_at, the doc columns only on a new
//      hash. head = built_seq → no build.
//   2. One closed session per tick, the first found in this order: closed since its doc was built (closed = 0) → no
//      doc, newest first (backfill) → schema_version < current, newest first → ⚠️ 16 v0.2 K-6: its daily sheet
//      was closed since its doc was built, the first closed first → among the last 14 business dates, the oldest
//      built_at.
//   3. Push (push.ts), under the FIFO mutex shared with the reset (N-3, N-8): a reset waits for an in-flight push, and
//      the push's results apply before the reset clears the hashes. Set-aside docs retry at start (hub boot) and every
//      24 h (C-11).
// Statements per tick, besides the build's own (closed 14 / open 22): the open-session read 1, the store 1, the pick 1,
// the push 3.
import { foldOwnerDay, OWNER_DAY_SCHEMA_VERSION } from '@pos/domain';
import { ownerDayHash } from '@pos/domain/hash';
import type Database from 'better-sqlite3';
import type { FastifyBaseLogger, FastifyInstance } from 'fastify';
import type { EngineState } from '@pos/engine';
import type { StateHolder } from '../engine-host/state-holder.js';
import type { Clock } from '../lib/clock.js';
import { sheetEventJoin } from '../inventory/sheet-event.js';
import { hubTime } from '../lib/hub-time.js';
import { branchConfig } from '../sync/branch-config-holder.js';
import { buyingReader } from './buying.js';
import { deliveriesReader } from './deliveries.js';
import { readOwnerInputs } from './inputs.js';
import { pushOwnerDays, retrySetAside } from './push.js';
import { stockReader } from './stock.js';
import { RESET_WAIT_MS, type OwnerSync } from './sync.js';

export const OWNER_TICK_MS = 60_000;
/** Y-3: the refresh window of step 2.4, in business dates. */
export const OWNER_REFRESH_DATES = 14;
/** C-11: set-aside docs retry every 24 h (and at start). */
export const OWNER_RETRY_MS = 24 * 60 * 60_000;

const OPEN_SQL = `SELECT o.event_id AS business_day_id, (SELECT MAX(seq) FROM events) AS head, d.built_seq
  FROM (SELECT event_id FROM events WHERE stream_type = 'hub' AND event_type = 'BusinessDayOpened' ORDER BY seq DESC LIMIT 1) o
  LEFT JOIN owner_days d ON d.business_day_id = o.event_id`;

/** Step 2, one statement: the first session in the §7.2 order; `@open` (the open session, or null) is never picked.
 *  ⚠️ 16 v0.2 K-6: a sheet's `daily_sheets.seq` is the seq of its event, and is read there: `seq` stands behind the
 *  sheet's whole payload in its row, the event log has it in an index. */
export const OWNER_PICK_SQL = `
SELECT business_day_id FROM (
  SELECT business_day_id, 1 AS k, 0 AS o FROM owner_days WHERE closed = 0 AND business_day_id IS NOT @open
  UNION ALL
  SELECT e.event_id, 2, -e.seq FROM events e
   WHERE e.stream_type = 'hub' AND e.event_type = 'BusinessDayOpened' AND e.event_id IS NOT @open
     AND NOT EXISTS (SELECT 1 FROM owner_days x WHERE x.business_day_id = e.event_id)
  UNION ALL
  SELECT business_day_id, 3, -open_seq FROM owner_days WHERE closed = 1 AND schema_version < @version
  UNION ALL
  SELECT d.business_day_id, 4, s.seq FROM owner_days d
    ${sheetEventJoin('s', 'd.business_day_id')} AND s.seq > d.built_seq
   WHERE d.closed = 1
  UNION ALL
  SELECT business_day_id, 5, built_at FROM owner_days
   WHERE closed = 1 AND business_date IN (SELECT DISTINCT business_date FROM owner_days ORDER BY business_date DESC LIMIT ${OWNER_REFRESH_DATES}))
ORDER BY k, o LIMIT 1`;

const STORE_SQL = `
INSERT INTO owner_days (business_day_id, business_date, open_seq, opened_at, closed, schema_version, doc_json, doc_hash, built_seq, built_at)
VALUES (@business_day_id, @business_date, @open_seq, @opened_at, @closed, @schema_version, @doc_json, @doc_hash, @built_seq, @built_at)
ON CONFLICT (business_day_id) DO UPDATE SET
  built_seq = excluded.built_seq, built_at = excluded.built_at,
  business_date = excluded.business_date, closed = excluded.closed, schema_version = excluded.schema_version,
  doc_json = CASE WHEN owner_days.doc_hash = excluded.doc_hash THEN owner_days.doc_json ELSE excluded.doc_json END,
  -- v0.9.6 Q07-51: a set-aside doc retries whenever it is rebuilt with a new hash
  push_error = CASE WHEN owner_days.doc_hash = excluded.doc_hash THEN owner_days.push_error ELSE NULL END,
  push_error_at = CASE WHEN owner_days.doc_hash = excluded.doc_hash THEN owner_days.push_error_at ELSE NULL END,
  doc_hash = excluded.doc_hash`;

export interface OwnerTick {
  skipped: boolean;
  /** Step 0: null when a sync row already existed. */
  reset: 'ok' | 'unavailable' | null;
  /** Step 1: null when no session is open. */
  open: 'built' | 'current' | null;
  /** Step 2: the session rebuilt, or null. */
  closed: string | null;
  /** Step 3: false when the mutex wait ran out (a reset held it) or the push failed. */
  pushed: boolean;
}

export interface OwnerWorker {
  tick(): Promise<OwnerTick>;
  /** v0.9.6 Q-3: the open session's last check (built, or found current) — the hub page's "as of". In memory: after a
   *  restart the page falls back to the doc's build time until the first tick. */
  lastCheck(): { business_day_id: string; at: number } | null;
  start(): void;
  stop(): void;
}

export interface OwnerWorkerDeps {
  db: Database.Database;
  ownerReadDb: Database.Database;
  clock: Clock;
  state: StateHolder<EngineState>;
  sync: OwnerSync;
  log: FastifyBaseLogger;
  /** 10 A22b, 07 O-2: the heartbeat's meta.last_backup_at */
  lastBackupAt?: () => { local: number | null; usb: number | null };
}

export function createOwnerWorker(deps: OwnerWorkerDeps): OwnerWorker {
  const deliveries = deliveriesReader(deps.log); // ⚠️ 08 v1.4.9 E6-3
  const buying = buyingReader(deps.log); // ⚠️ 15 v0.4 O-38
  const stock = stockReader(deps.log); // ⚠️ 15 v0.4 O-44
  let running = false;
  let checked: { business_day_id: string; at: number } | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let retryTimer: ReturnType<typeof setInterval> | null = null;

  /** Builds one session and stores it; false when there is no config or no such session. */
  async function buildAndStore(business_day_id: string): Promise<boolean> {
    const config = branchConfig();
    if (config === null) return false;
    const read = await readOwnerInputs(deps.ownerReadDb, config, business_day_id, { now: deps.clock.branchNow(), utc_offset_ms: hubTime(deps.clock).utc_offset_ms, deliveries, buying, stock, day: deps.state.get().business_day, log: deps.log });
    if (read === null) return false;
    const doc = foldOwnerDay(read.inputs);
    deps.db.prepare(STORE_SQL).run({
      business_day_id: doc.meta.business_day_id,
      business_date: doc.meta.business_date,
      open_seq: doc.meta.open_seq,
      opened_at: doc.meta.opened_at,
      closed: doc.meta.closed ? 1 : 0,
      schema_version: doc.schema_version,
      doc_json: JSON.stringify(doc),
      doc_hash: ownerDayHash(doc),
      built_seq: read.built_seq,
      built_at: deps.clock.branchNow(),
    });
    return true;
  }

  async function step0(): Promise<OwnerTick['reset']> {
    if (deps.db.prepare('SELECT 1 FROM owner_sync_state WHERE k = 1').get() !== undefined) return null;
    try {
      await deps.sync.reset({ reason: 'first_start', actor_id: null, device_id: 'hub' });
      return 'ok';
    } catch {
      return 'unavailable';
    }
  }

  /** `found.id` is set before the build, so a build that throws still leaves step 3 the open session (its built_at as open_as_of). */
  async function step1(found: { id: string | null }): Promise<OwnerTick['open']> {
    const day = deps.state.get().business_day;
    if (day === null || day.closed_at !== null) return null;
    const r = deps.db.prepare(OPEN_SQL).get() as { business_day_id: string; head: number; built_seq: number | null } | undefined;
    if (r === undefined) return null;
    found.id = r.business_day_id;
    const at = deps.clock.branchNow();
    if (r.built_seq !== null && r.head <= r.built_seq) {
      checked = { business_day_id: r.business_day_id, at };
      return 'current';
    }
    if (!(await buildAndStore(r.business_day_id))) return null;
    checked = { business_day_id: r.business_day_id, at };
    return 'built';
  }

  async function step2(open: string | null): Promise<string | null> {
    const id = deps.db.prepare(OWNER_PICK_SQL).pluck().get({ open, version: OWNER_DAY_SCHEMA_VERSION }) as string | undefined;
    if (id === undefined) return null;
    return (await buildAndStore(id)) ? id : null;
  }

  /** Step 3, under the mutex the reset shares; its wait is bounded like the reset's (§6.2). */
  async function step3(open: { id: string | null; current: boolean }): Promise<boolean> {
    const r = await deps.sync.mutex.run(RESET_WAIT_MS, () => pushOwnerDays({ db: deps.db, clock: deps.clock, client: deps.sync.client(), lastBackupAt: deps.lastBackupAt, suppliers: true }, open));
    return !r.timed_out;
  }

  async function tick(): Promise<OwnerTick> {
    if (running) return { skipped: true, reset: null, open: null, closed: null, pushed: false };
    running = true;
    try {
      const reset = await step0();
      let open: OwnerTick['open'] = null;
      const found: { id: string | null } = { id: null };
      try {
        open = await step1(found);
      } catch (err) {
        deps.log.warn({ err }, 'owner_view.build_failed');
      }
      const openId = found.id;
      let closed: string | null = null;
      try {
        closed = await step2(openId);
      } catch (err) {
        deps.log.warn({ err }, 'owner_view.build_failed');
      }
      let pushed = false;
      try {
        pushed = await step3({ id: openId, current: open !== null });
      } catch (err) {
        deps.log.warn({ err }, 'owner_view.push_failed');
      }
      return { skipped: false, reset, open, closed, pushed };
    } finally {
      running = false;
    }
  }

  return {
    tick,
    lastCheck: () => checked,
    start() {
      if (timer !== null) return;
      retrySetAside(deps.db);
      timer = setInterval(() => void tick(), OWNER_TICK_MS);
      timer.unref();
      retryTimer = setInterval(() => retrySetAside(deps.db), OWNER_RETRY_MS);
      retryTimer.unref();
    },
    stop() {
      if (timer !== null) clearInterval(timer);
      if (retryTimer !== null) clearInterval(retryTimer);
      timer = null;
      retryTimer = null;
    },
  };
}

const workers = new WeakMap<FastifyInstance, OwnerWorker>();

export function bindOwnerWorker(app: FastifyInstance, worker: OwnerWorker): void {
  workers.set(app, worker);
}

/** v0.9.6 Q-3: the bound worker's last open-session check; null when no worker is bound or none ran yet. */
export function ownerLastCheck(app: FastifyInstance): { business_day_id: string; at: number } | null {
  return workers.get(app)?.lastCheck() ?? null;
}

export function ownerWorker(app: FastifyInstance): OwnerWorker {
  const w = workers.get(app);
  if (w === undefined) throw new Error('owner worker is not bound');
  return w;
}
