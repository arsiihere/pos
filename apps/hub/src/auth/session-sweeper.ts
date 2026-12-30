/// <reference types="node" />
import type Database from 'better-sqlite3';
import type { HubDeps } from '../server.js';
import type { WriterTx } from '../engine-host/writer.js';
import { purgeAlerts } from '../alerts/retention.js';
import { purgeDoorPhotos } from '../delivery/door-photos.js';
import { TRAIL_KEEP_MS } from '../delivery/track/store.js';
import { purgeReturnRequests } from '../delivery/door-return.js';
import { purgeGuests } from '../guest/retention.js';
import { purgePrint } from '../print/retention.js';
import { branchConfig } from '../sync/branch-config-holder.js';
import { alerts } from '../alerts/raise.js';
import { clearExpiredDeliveryTokens, closeDeviceWaitingWhenIdle } from './pair-requests.js';
import { activity, endSession, idleHold, idlePause, type SessionRow } from './session-store.js';

const SWEEP_MS = 15_000;
const DAY_MS = 86_400_000;
const SEVEN_DAYS_MS = 7 * DAY_MS;
const BATCH = 500;
// 00 M95 cap: 01a v2.3 `queue_auto_send_max_ms`, the default until a branch config is applied (02p §3).
const QUEUE_AUTO_SEND_MAX_MS = 14_400_000;

const SESSION_COLUMNS =
  'session_id, kind, staff_id, station_id, device_id, idle_ttl_ms, started_at, last_activity_at, ended_at, token_hash';

let maintenanceHour: number | undefined;
const retentionDays = new WeakMap<Database.Database, string>();

export function setMaintenanceHour(hour: number): void {
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) throw new Error('maintenance hour must be 0–23');
  maintenanceHour = hour;
}

export function sweepOnce(deps: HubDeps): { ended: string[] } {
  // M95 / M5: paused devices' shifted last_activity_at is flushed with the touches.
  idlePause.flush(deps.db, deps.clock.branchNow());
  // ⚠️ 01b v1.15 §6.3a (owner 2026-11-29 QA-R4, R4-1): a held session's activity moves to now, flushed with the touches
  idleHold.touchHeld(deps.db, deps.clock.branchNow());
  const touches = activity.drain();
  const devices = activity.drainDevices();
  const ended = deps.writer.run((tx) => {
    const touch = tx.db.prepare(
      `UPDATE staff_sessions SET last_activity_at = ?
       WHERE session_id = ? AND ended_at IS NULL AND last_activity_at < ?`,
    );
    for (const [sessionId, at] of touches) touch.run(at, sessionId, at);
    const seen = tx.db.prepare(
      `UPDATE devices SET last_seen_at = ? WHERE device_id = ? AND (last_seen_at IS NULL OR last_seen_at < ?)`,
    );
    for (const [deviceId, at] of devices) seen.run(at, deviceId, at);
    const now = tx.clock.branchNow();
    const idle = tx.db
      .prepare(
        `SELECT ${SESSION_COLUMNS} FROM staff_sessions
         WHERE ended_at IS NULL AND kind != 'station' AND idle_ttl_ms IS NOT NULL
           AND (? - last_activity_at) > idle_ttl_ms`,
      )
      .all(now) as SessionRow[];
    // M95: a paused device's staff session is skipped; one paused longer than the cap ends idle_timeout.
    const pausedStaff = (session: SessionRow): boolean =>
      session.kind === 'staff' && session.device_id !== null && idlePause.isPaused(deps.db, session.device_id);
    const capMs = branchConfig()?.engine_settings.queue_auto_send_max_ms ?? QUEUE_AUTO_SEND_MAX_MS;
    const overCap = idlePause.overCap(deps.db, now, capMs);
    const capped =
      overCap.size === 0
        ? []
        : (
            tx.db
              .prepare(
                `SELECT ${SESSION_COLUMNS} FROM staff_sessions
                 WHERE ended_at IS NULL AND kind = 'staff' AND device_id IS NOT NULL`,
              )
              .all() as SessionRow[]
          ).filter((session) => overCap.has(session.device_id!));
    const ids: string[] = [];
    for (const session of [...idle.filter((s) => !pausedStaff(s)), ...capped]) {
      const deviceId = session.kind === 'admin' && session.device_id === null ? 'hub-admin' : (session.device_id ?? 'hub');
      endSession(tx, session, 'idle_timeout', null, null, deviceId);
      ids.push(session.session_id);
    }
    clearExpiredDeliveryTokens(tx, now);
    // 05a §3.10 (row D-3): `device_waiting` closes `obsolete` here, in this write, once no request is pending (expiry)
    const closed = closeDeviceWaitingWhenIdle(alerts.tickCtx(tx, now), now, 'obsolete');
    if (closed.length > 0) tx.append(closed);
    return ids;
  }).result;
  return { ended };
}

export interface SweeperLog {
  error(obj: Record<string, unknown>, msg?: string): void;
}

export function startSweeper(deps: HubDeps, log: SweeperLog): () => void {
  const timer = setInterval(() => {
    // H-8 (§7.3): an error in a run is logged and the next run continues. `err` is pino's Error key (AD-20).
    try {
      sweepOnce(deps);
      retentionOnce(deps, deps.clock.branchNow());
    } catch (error) {
      log.error({ timer: 'sweeper', err: error }, 'sweeper run failed');
    }
  }, SWEEP_MS);
  if (typeof timer.unref === 'function') timer.unref();
  return () => clearInterval(timer);
}

export function retentionOnce(deps: HubDeps, now: number): { deleted: number } {
  const hour = maintenanceHour ?? deps.config.maintenance_hour;
  if (new Date(now).getHours() !== hour) return { deleted: 0 };
  const day = localDay(now);
  if (retentionDays.get(deps.db) === day) return { deleted: 0 };
  const deleted = purge(deps, now);
  retentionDays.set(deps.db, day);
  return { deleted };
}

function purge(deps: HubDeps, now: number): number {
  const seven = now - SEVEN_DAYS_MS;
  const one = now - DAY_MS;
  const batches: Array<{ probe: string; remove: string; args: (tx: WriterTx) => Array<string | number> }> = [
    {
      probe: `SELECT 1 FROM staff_sessions WHERE branch_id = ? AND ended_at IS NOT NULL AND ended_at < ? LIMIT 1`,
      remove: `DELETE FROM staff_sessions WHERE session_id IN (
        SELECT session_id FROM staff_sessions WHERE branch_id = ? AND ended_at IS NOT NULL AND ended_at < ? LIMIT ${BATCH}
      )`,
      args: (tx) => [tx.branchId, seven],
    },
    {
      probe: `SELECT 1 FROM pairing_tokens WHERE branch_id = ? AND expires_at < ? LIMIT 1`,
      remove: `DELETE FROM pairing_tokens WHERE pairing_token_id IN (
        SELECT pairing_token_id FROM pairing_tokens WHERE branch_id = ? AND expires_at < ? LIMIT ${BATCH}
      )`,
      args: (tx) => [tx.branchId, seven],
    },
    {
      probe: `SELECT 1 FROM pair_requests WHERE branch_id = ? AND expires_at < ? LIMIT 1`,
      remove: `DELETE FROM pair_requests WHERE request_id IN (
        SELECT request_id FROM pair_requests WHERE branch_id = ? AND expires_at < ? LIMIT ${BATCH}
      )`,
      args: (tx) => [tx.branchId, seven],
    },
    {
      probe: `SELECT 1 FROM admin_bootstrap_tokens WHERE branch_id = ? AND expires_at < ? LIMIT 1`,
      remove: `DELETE FROM admin_bootstrap_tokens WHERE bootstrap_token_id IN (
        SELECT bootstrap_token_id FROM admin_bootstrap_tokens WHERE branch_id = ? AND expires_at < ? LIMIT ${BATCH}
      )`,
      args: (tx) => [tx.branchId, seven],
    },
    {
      probe: `SELECT 1 FROM processed_commands WHERE branch_id = ? AND recorded_at < ? LIMIT 1`,
      remove: `DELETE FROM processed_commands WHERE command_id IN (
        SELECT command_id FROM processed_commands WHERE branch_id = ? AND recorded_at < ? LIMIT ${BATCH}
      )`,
      args: (tx) => [tx.branchId, seven],
    },
    {
      probe: `SELECT 1 FROM auth_lockouts WHERE branch_id = ? AND (locked_until IS NULL OR locked_until <= ?) AND window_started_at < ? LIMIT 1`,
      remove: `DELETE FROM auth_lockouts WHERE rowid IN (
        SELECT rowid FROM auth_lockouts
        WHERE branch_id = ? AND (locked_until IS NULL OR locked_until <= ?) AND window_started_at < ?
        LIMIT ${BATCH}
      )`,
      args: (tx) => [tx.branchId, now, one],
    },
    {
      // 12r v0.10 GH-5: the riders' trails, 30 days
      probe: 'SELECT 1 FROM rider_track_chunks WHERE to_ms < ? LIMIT 1',
      remove: `DELETE FROM rider_track_chunks WHERE chunk_id IN (SELECT chunk_id FROM rider_track_chunks WHERE to_ms < ? LIMIT ${BATCH})`,
      args: () => [now - TRAIL_KEEP_MS],
    },
  ];
  const branchId = deps.config.provisioned?.branch_id;
  if (branchId === undefined) return 0;
  let deleted = 0;
  let more = true;
  while (more) {
    more = false;
    for (const batch of batches) {
      const sample = batch.args({ branchId } as WriterTx);
      if (deps.db.prepare(batch.probe).get(...sample) === undefined) continue;
      const n = deps.writer.run((tx) => deps.db.prepare(batch.remove).run(...batch.args(tx)).changes).result;
      deleted += n;
      if (n > 0) more = true;
    }
  }
  // 01d §5.1 (task 38): the alert projection rows, after 00's own batches; 03c §5 (G-8): print rows (no-op until c22); 12r PH-5: door payment pictures, §6.4: old return requests' numbers
  return deleted + purgeAlerts(deps, branchId, now) + purgePrint(deps, branchId, now) + purgeDoorPhotos(deps, now) + purgeReturnRequests(deps, now) + purgeGuests(deps, now); // 02q §7.4
}

function localDay(now: number): string {
  const date = new Date(now);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}
