import { DomainError, statusOf } from '@pos/domain';
import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import type { HostCheck } from '../host/types.js';
import type { QuietState } from '../lifecycle/quiet.js';
import type { Clock } from './clock.js';

// 10 §3.4 A10: the packaged build's version (`0.<build>.0`) is set by build.mjs's `define`; dev (tsx) is 0.0.0.
declare const __POS_HUB_VERSION__: string | undefined;
export const HUB_VERSION = typeof __POS_HUB_VERSION__ === 'string' ? __POS_HUB_VERSION__ : '0.0.0';

export interface HealthRead {
  status: 'booting' | 'setup' | 'ready';
  bootStep: string;
  provisioned: boolean;
  confirmed: boolean;
  branchId: string | null;
  clockAlarm: { wall_ms: number; last_recorded_at: number; delta_ms: number } | null;
  // 05b H-1 (M-13): sha256 of the /staff/ index.html loaded at start; null when none is loaded.
  staffBuild: string | null;
  db: Database.Database;
  /** 10 A15c: provisioned only; read per non-guest request */
  quiet?: () => QuietState;
  /** 10 A30: the last host-check run (shown on /setup and admin home) */
  hostChecks?: () => HostCheck[];
  /** 10 A25: `advertised_host` red two runs in a row → the admin banner */
  advertisedHostMissing?: () => boolean;
  /** 10 §4.2 (00 v1.22 H-1): the newest good pair's own time per destination (A22b), null = never */
  lastBackup?: () => { local: number | null; usb: number | null };
  /** 10 A24d, §4.2: the in-memory restore hold (provisioned only) */
  restoreHeld?: () => boolean;
}

export function registerHealth(app: FastifyInstance, read: () => HealthRead): void {
  app.get('/health', { config: { group: 'health' } }, (request) => {
    const snap = read();
    if (request.isGuest === true) return { data: { status: snap.status } };
    return {
      data: {
        status: snap.status,
        boot_step: snap.bootStep,
        provisioned: snap.provisioned,
        confirmed: snap.confirmed,
        branch_id: snap.branchId,
        max_seq: maxSeq(snap.db, snap.branchId),
        hub_version: HUB_VERSION,
        clock_alarm: snap.clockAlarm,
        staff_build: snap.staffBuild,
        ...(snap.quiet === undefined ? {} : { quiet: snap.quiet() }),
        ...(snap.hostChecks === undefined ? {} : { host_checks: snap.hostChecks() }),
        ...(snap.advertisedHostMissing === undefined ? {} : { advertised_host_missing: snap.advertisedHostMissing() }),
        ...(snap.lastBackup === undefined ? {} : { last_backup: lastBackupOf(snap.lastBackup()) }),
        ...(snap.restoreHeld === undefined ? {} : { restore_held: snap.restoreHeld() }),
      },
    };
  });
}

function lastBackupOf(at: { local: number | null; usb: number | null }): { local_at: number | null; usb_at: number | null } {
  return { local_at: at.local, usb_at: at.usb };
}

export function installHealthErrors(app: FastifyInstance): void {
  app.setErrorHandler((error, request, reply) => {
    const requestId = String(request.id);
    if (error instanceof DomainError) {
      return reply.status(statusOf(error.code)).send({
        error: { code: error.code, message: error.message, details: error.details, request_id: requestId },
      });
    }
    return reply.status(500).send({
      error: { code: 'INTERNAL_ERROR', message: 'INTERNAL_ERROR', details: {}, request_id: requestId },
    });
  });
}

export function startHeartbeat(db: Database.Database, clock: Clock, branchId: string): () => void {
  const write = db.prepare(
    `INSERT INTO hub_heartbeat (branch_id, last_beat) VALUES (?, ?)
     ON CONFLICT (branch_id) DO UPDATE SET last_beat = excluded.last_beat`,
  );
  const timer = setInterval(() => {
    write.run(branchId, clock.branchNow());
  }, 60_000);
  if (typeof timer.unref === 'function') timer.unref();
  return () => clearInterval(timer);
}

export function readHeartbeat(db: Database.Database, branchId: string): number | null {
  const row = db.prepare('SELECT last_beat FROM hub_heartbeat WHERE branch_id = ?').get(branchId) as
    | { last_beat: number }
    | undefined;
  return row === undefined ? null : row.last_beat;
}

function maxSeq(db: Database.Database, branchId: string | null): number | null {
  if (branchId === null) return null;
  const row = db.prepare('SELECT MAX(seq) AS seq FROM events WHERE branch_id = ?').get(branchId) as {
    seq: number | null;
  };
  return row.seq;
}
