import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';

// 10 v0.20 A24e2 (HA7-9, HA8-10, HA9-14): the follow-up work after a restore, derived from events (never a flag), so a
// kill right after the Confirm's commit loses nothing and a restart never does it twice.
// - reset due = the newest `HubRestored` with `hold: false` (a go-back) or `RestoreConfirmed`, with no later
//   `OwnerSyncReset` (07's event, written with the new generation): `ownerSync(app).reset({ reason: 'admin',
//   actor_id: <RestoreConfirmed.by, or null after a go-back without Confirm>, device_id: 'hub' })`.
// - backup due = a `RestoreConfirmed` with no later local `BackupCompleted`: a pair (A19, both destinations).
// Right after Confirm (confirm.ts, after its commit) and at boot step 8 + every 10 min (the host checks' interval).
// The same read is the `owner_sync_reset` host check's (lifecycle/host-checks.ts). 1 statement, stream `hub`.

/** A24e2: "on every 10-min check" (A30's interval) */
const CHECK_EVERY_MS = 10 * 60_000;

const DUE = `stream_type = 'hub' AND stream_id = @branch AND (event_type = 'RestoreConfirmed' OR (event_type = 'HubRestored' AND json_extract(payload, '$.hold') = 0))`;
const MAX_OF = (type: string, extra = '') => `(SELECT MAX(seq) FROM events WHERE stream_type = 'hub' AND stream_id = @branch AND event_type = '${type}'${extra})`;
export const FOLLOW_UPS_SQL = `SELECT
  (SELECT seq FROM events WHERE ${DUE} ORDER BY seq DESC LIMIT 1) AS due_seq,
  (SELECT json_extract(payload, '$.by') FROM events WHERE ${DUE} ORDER BY seq DESC LIMIT 1) AS due_by,
  ${MAX_OF('OwnerSyncReset')} AS reset_seq,
  ${MAX_OF('RestoreConfirmed')} AS confirmed_seq,
  ${MAX_OF('BackupCompleted', ` AND json_extract(payload, '$.destination') = 'local'`)} AS backup_seq`;

export interface FollowUpRow {
  due_seq: number | null;
  due_by: string | null;
  reset_seq: number | null;
  confirmed_seq: number | null;
  backup_seq: number | null;
}

export interface FollowUps {
  /** the owner-sync reset is due, with its actor (null after a go-back without Confirm) */
  reset: { actor_id: string | null } | null;
  /** a backup pair is due (after a Confirm) */
  backup: boolean;
  row: FollowUpRow;
}

export function followUpsOf(row: FollowUpRow): FollowUps {
  const resetDue = row.due_seq !== null && (row.reset_seq === null || row.reset_seq < row.due_seq);
  const backupDue = row.confirmed_seq !== null && (row.backup_seq === null || row.backup_seq < row.confirmed_seq);
  return { reset: resetDue ? { actor_id: row.due_by } : null, backup: backupDue, row };
}

export function readFollowUps(db: Database.Database, branchId: string): FollowUps {
  return followUpsOf(db.prepare(FOLLOW_UPS_SQL).get({ branch: branchId }) as FollowUpRow);
}

export interface RestoreFollowUpDeps {
  db: Database.Database;
  branchId: string;
  /** 07's `ownerSync(app).reset`; throws when the cloud cannot be reached (the reset stays due) */
  reset(actorId: string | null): Promise<unknown>;
  /** a backup pair now (both destinations), resolved when it ended */
  backup(): Promise<void>;
  log: { warn(obj: object, msg: string): void };
}

export interface RestoreFollowUps {
  /** does what is due; a call during a run makes the run go once more */
  run(): Promise<void>;
  idle(): Promise<void>;
}

export function createRestoreFollowUps(d: RestoreFollowUpDeps): RestoreFollowUps {
  let running: Promise<void> | null = null;
  let again = false;
  async function once(): Promise<void> {
    const due = readFollowUps(d.db, d.branchId);
    if (due.backup) {
      try {
        await d.backup();
      } catch (error) {
        d.log.warn({ msg: 'restore_follow_up_backup_failed', err: (error as Error).message }, 'restore_follow_up_backup_failed');
      }
    }
    if (due.reset !== null) {
      try {
        await d.reset(due.reset.actor_id);
      } catch (error) {
        d.log.warn({ msg: 'restore_follow_up_reset_failed', err: (error as Error).message }, 'restore_follow_up_reset_failed');
      }
    }
  }
  return {
    run() {
      if (running !== null) {
        again = true;
        return running;
      }
      running = (async () => {
        do {
          again = false;
          await once();
        } while (again);
      })().finally(() => {
        running = null;
      });
      return running;
    },
    async idle() {
      while (running !== null) await running;
    },
  };
}

interface Bound {
  followUps: RestoreFollowUps;
  started: boolean;
}

const bound = new WeakMap<FastifyInstance, Bound>();

/** buildHubServer: inert until boot step 8 starts it */
export function bindRestoreFollowUps(app: FastifyInstance, followUps: RestoreFollowUps): void {
  bound.set(app, { followUps, started: false });
  app.addHook('onClose', () => followUps.idle()); // a stop never closes the DB under a reset or its backup
}

/** the started follow-ups, or null before boot step 8 (Confirm then leaves them to the start) */
export function restoreFollowUps(app: FastifyInstance): RestoreFollowUps | null {
  const b = bound.get(app);
  return b !== undefined && b.started ? b.followUps : null;
}

/** boot step 8 (after the backup's start): run now, then every 10 min; returns the stop */
export function startRestoreFollowUps(app: FastifyInstance, o: { timers?: boolean } = {}): () => void {
  const b = bound.get(app);
  if (b === undefined) throw new Error('restore follow-ups are not bound');
  b.started = true;
  void b.followUps.run();
  if (o.timers === false) return () => undefined;
  const timer = setInterval(() => void b.followUps.run(), CHECK_EVERY_MS);
  timer.unref();
  return () => clearInterval(timer);
}
