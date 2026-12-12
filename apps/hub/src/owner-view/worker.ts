// 07 v0.9.3 §7.2 steps 0–2 (C-1, C-5, C-11, Y-3, OQ-5): the owner worker. One 60 s tick that never overlaps (an overrun
// skips a tick).
//   0. First start (no owner_sync_state row): the reset (§6.2, reason first_start, no actor). Nothing is pushed until it
//      succeeds (step 3, batch 5).
//   1. Open session: head > built_seq → build; every build updates built_seq / built_at, the doc columns only on a new
//      hash. head = built_seq → no build.
//   2. One closed session per tick, the first found in this order: closed since its doc was built (closed = 0) → no
//      doc, newest first (backfill) → schema_version < current, newest first → among the last 14 business dates, the
//      oldest built_at.
// Statements per tick, besides the build's own (closed 12 / open 21): the open-session read 1, the store 1, the pick 1.
import { foldOwnerDay, OWNER_DAY_SCHEMA_VERSION } from '@pos/domain';
import { ownerDayHash } from '@pos/domain/hash';
import type Database from 'better-sqlite3';
import type { FastifyBaseLogger, FastifyInstance } from 'fastify';
import type { EngineState } from '@pos/engine';
import type { StateHolder } from '../engine-host/state-holder.js';
import type { Clock } from '../lib/clock.js';
import { hubTime } from '../lib/hub-time.js';
import { branchConfig } from '../sync/branch-config-holder.js';
import { readOwnerInputs } from './inputs.js';
import type { OwnerSync } from './sync.js';

export const OWNER_TICK_MS = 60_000;
/** Y-3: the refresh window of step 2.4, in business dates. */
export const OWNER_REFRESH_DATES = 14;

const OPEN_SQL = `SELECT o.event_id AS business_day_id, (SELECT MAX(seq) FROM events) AS head, d.built_seq
  FROM (SELECT event_id FROM events WHERE stream_type = 'hub' AND event_type = 'BusinessDayOpened' ORDER BY seq DESC LIMIT 1) o
  LEFT JOIN owner_days d ON d.business_day_id = o.event_id`;

/** Step 2, one statement: the first session in the §7.2 order; `@open` (the open session, or null) is never picked. */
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
  SELECT business_day_id, 4, built_at FROM owner_days
   WHERE closed = 1 AND business_date IN (SELECT DISTINCT business_date FROM owner_days ORDER BY business_date DESC LIMIT ${OWNER_REFRESH_DATES}))
ORDER BY k, o LIMIT 1`;

const STORE_SQL = `
INSERT INTO owner_days (business_day_id, business_date, open_seq, opened_at, closed, schema_version, doc_json, doc_hash, built_seq, built_at)
VALUES (@business_day_id, @business_date, @open_seq, @opened_at, @closed, @schema_version, @doc_json, @doc_hash, @built_seq, @built_at)
ON CONFLICT (business_day_id) DO UPDATE SET
  built_seq = excluded.built_seq, built_at = excluded.built_at,
  business_date = excluded.business_date, closed = excluded.closed, schema_version = excluded.schema_version,
  doc_json = CASE WHEN owner_days.doc_hash = excluded.doc_hash THEN owner_days.doc_json ELSE excluded.doc_json END,
  doc_hash = excluded.doc_hash`;

export interface OwnerTick {
  skipped: boolean;
  /** Step 0: null when a sync row already existed. */
  reset: 'ok' | 'unavailable' | null;
  /** Step 1: null when no session is open. */
  open: 'built' | 'current' | null;
  /** Step 2: the session rebuilt, or null. */
  closed: string | null;
}

export interface OwnerWorker {
  tick(): Promise<OwnerTick>;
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
}

export function createOwnerWorker(deps: OwnerWorkerDeps): OwnerWorker {
  let running = false;
  let timer: ReturnType<typeof setInterval> | null = null;

  /** Builds one session and stores it; false when there is no config or no such session. */
  async function buildAndStore(business_day_id: string): Promise<boolean> {
    const config = branchConfig();
    if (config === null) return false;
    const read = await readOwnerInputs(deps.ownerReadDb, config, business_day_id, { now: deps.clock.branchNow(), utc_offset_ms: hubTime(deps.clock).utc_offset_ms });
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

  async function step1(): Promise<{ open: OwnerTick['open']; id: string | null }> {
    const day = deps.state.get().business_day;
    if (day === null || day.closed_at !== null) return { open: null, id: null };
    const r = deps.db.prepare(OPEN_SQL).get() as { business_day_id: string; head: number; built_seq: number | null } | undefined;
    if (r === undefined) return { open: null, id: null };
    if (r.built_seq !== null && r.head <= r.built_seq) return { open: 'current', id: r.business_day_id };
    return { open: (await buildAndStore(r.business_day_id)) ? 'built' : null, id: r.business_day_id };
  }

  async function step2(open: string | null): Promise<string | null> {
    const id = deps.db.prepare(OWNER_PICK_SQL).pluck().get({ open, version: OWNER_DAY_SCHEMA_VERSION }) as string | undefined;
    if (id === undefined) return null;
    return (await buildAndStore(id)) ? id : null;
  }

  async function tick(): Promise<OwnerTick> {
    if (running) return { skipped: true, reset: null, open: null, closed: null };
    running = true;
    try {
      const reset = await step0();
      let open: OwnerTick['open'] = null;
      let openId: string | null = null;
      try {
        ({ open, id: openId } = await step1());
      } catch (err) {
        deps.log.warn({ err }, 'owner_view.build_failed');
      }
      let closed: string | null = null;
      try {
        closed = await step2(openId);
      } catch (err) {
        deps.log.warn({ err }, 'owner_view.build_failed');
      }
      return { skipped: false, reset, open, closed };
    } finally {
      running = false;
    }
  }

  return {
    tick,
    start() {
      if (timer !== null) return;
      timer = setInterval(() => void tick(), OWNER_TICK_MS);
      timer.unref();
    },
    stop() {
      if (timer !== null) clearInterval(timer);
      timer = null;
    },
  };
}

const workers = new WeakMap<FastifyInstance, OwnerWorker>();

export function bindOwnerWorker(app: FastifyInstance, worker: OwnerWorker): void {
  workers.set(app, worker);
}

export function ownerWorker(app: FastifyInstance): OwnerWorker {
  const w = workers.get(app);
  if (w === undefined) throw new Error('owner worker is not bound');
  return w;
}
