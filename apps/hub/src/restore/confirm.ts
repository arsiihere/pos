/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DomainError } from '@pos/domain';
import { AdvanceInvoiceNumbers, draftOf, RestoreConfirmed, type EventDraft, type RestorePrior } from '@pos/events';
import type Database from 'better-sqlite3';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { deviceProfile } from '../auth/device-profile.js';
import { currentDirectory } from '../auth/guards.js';
import { commandRegistry } from '../commands/route.js';
import { defineCommand } from '../commands/registry.js';
import type { WriterTx } from '../engine-host/writer.js';
import type { HubDeps } from '../server.js';
import { confirmClock, confirmPlan, jumpAt, OLD_BACKUP_MS, type ConfirmInput, type PerSeries } from './confirm-rules.js';
import type { HeldRestore } from './first-boot.js';
import { restoreFollowUps } from './follow-ups.js';
import { clearRestoreHold, heldRestore } from './hold.js';
import { appendRestoreRecord, readRestoreRecord } from './record.js';

// 10 v0.20 A24e, §4.2, §9: the manager's Confirm after a held restore.
// - POST /admin/commands/confirm-restore (00 §3.7 command `ConfirmRestore`, admin with `close-business-day`):
//   `{ highest_sale_on_paper, highest_credit_on_paper, none_found_confirmed, old_backup_confirmed, confirm_large }`.
//   Not held (A24d's in-memory hold) → 409 RESTORE_NOT_HELD. The rules are confirm-rules.ts; a missing confirmation →
//   422 RESTORE_CONFIRMATION_REQUIRED `{ needed, days, jump, clock_trusted }` (10 v0.21 §9, owner 2026-12-18; the first
//   missing in the order none found → old backup → large); a malformed payload stays 400 VALIDATION_FAILED. One
//   writer transaction: 2 reads (the highest number per series; the stored floors), then 05's
//   `AdvanceInvoiceNumbers { reason: 'restore', floors }` and `RestoreConfirmed { by, floors, jump }` (stream `hub`). After the commit the in-memory hold is cleared and A24e2's
//   follow-ups run (follow-ups.ts).
// - GET /admin/queries/restore-hold (admin with `close-business-day`): the Confirm screen's facts — `backup_at`, its
//   age, the jump now, whether the clock is trusted (the date question) and whether "none found" needs the second
//   confirmation; `unread` for A24d's "the old numbers could not be read".
// The clock: hub clock, OS clock (`Date.now`), the last cloud `Date` (`run/clock-ok` under POS_HUB_HOME or the host
// home, as lifecycle/host-lifecycle.ts reads it; an unreadable file reads as absent, A6j).
// v0.22 BR-18 (R1-2): the jump also grows with the minutes since `backup_at`; the PC restore record
// `<home>/restores.json` (the same home) is read before the plan (its floors are known values; damaged → `confirm_large`)
// and appended inside the transaction, before the commit: a Confirm that cannot record itself does not commit; a
// record whose commit then fails only lifts a later floor.
// v0.23 BR-34 (R2-1): the Confirm's time is also ≥ the newest `at` of restores.json and the newest event time of the
// restored DB (1 statement on `events_branch_seq`: the last event's occurred / recorded time); with no fresh clock-ok
// the jump adds 50 000 (confirm-rules.ts). The hold view reads the same facts, so the screen names the same jump.

const Paper = z.number().int().positive().nullable();
export const ConfirmRestorePayload = z
  .object({
    highest_sale_on_paper: Paper,
    highest_credit_on_paper: Paper,
    none_found_confirmed: z.boolean().default(false),
    old_backup_confirmed: z.boolean().default(false),
    confirm_large: z.boolean().default(false),
  })
  .strict();

/** 1 statement: the highest invoice number per series (the `invoices_series_number` index) */
export const MAX_PER_SERIES_SQL = `SELECT series, MAX(number) AS n FROM invoices GROUP BY series`;
/** 1 statement: 05's stored floors of this branch */
export const FLOORS_SQL = `SELECT series, floor AS n FROM invoice_number_floors WHERE branch_id = ?`;

/** per series max(DB max, stored floor, prior max, prior floor); 2 statements */
export function knownNumbers(db: Database.Database, branchId: string, prior: RestorePrior): PerSeries {
  const known: PerSeries = {
    sale: Math.max(prior.sale.max ?? 0, prior.sale.floor ?? 0),
    credit: Math.max(prior.credit.max ?? 0, prior.credit.floor ?? 0),
  };
  const rows = [
    ...(db.prepare(MAX_PER_SERIES_SQL).all() as Array<{ series: string; n: number | null }>),
    ...(db.prepare(FLOORS_SQL).all(branchId) as Array<{ series: string; n: number | null }>),
  ];
  for (const r of rows) if ((r.series === 'sale' || r.series === 'credit') && r.n !== null) known[r.series] = Math.max(known[r.series], r.n);
  return known;
}

/** 1 statement: the newest event time of the branch (its last `seq`: the hub clock never runs back, A15) */
export const NEWEST_EVENT_SQL = `SELECT MAX(occurred_at, recorded_at) FROM events WHERE branch_id = ? ORDER BY seq DESC LIMIT 1`;

/** BR-34: the newest event time of this DB; null = no event */
export function newestEventAt(db: Database.Database, branchId: string): number | null {
  const t = db.prepare(NEWEST_EVENT_SQL).pluck().get(branchId) as number | null | undefined;
  return typeof t === 'number' ? t : null;
}

/** `<home>`: POS_HUB_HOME (main.ts, §7.5) or the host's home */
export function homeOf(deps: Pick<HubDeps, 'host'>): string {
  return process.env.POS_HUB_HOME ?? deps.host.paths.home;
}

export function runDirOf(deps: Pick<HubDeps, 'host'>): string {
  return join(homeOf(deps), 'run');
}

/** `run/clock-ok` `{ at }`; absent or unreadable → null (A6j) */
export function readClockOkAt(runDir: string): number | null {
  try {
    const at = (JSON.parse(readFileSync(join(runDir, 'clock-ok'), 'utf8')) as { at?: unknown }).at;
    return typeof at === 'number' && Number.isFinite(at) ? at : null;
  } catch {
    return null;
  }
}

export interface ConfirmClockFacts {
  hub_now: number;
  os_now: number;
  clock_ok_at: number | null;
  /** BR-34 (the hold view; the Confirm reads them itself) */
  record_at?: number | null;
  newest_event_at?: number | null;
}

/** inside the writer transaction: the two drafts and the result; throws RESTORE_NOT_HELD / RESTORE_CONFIRMATION_REQUIRED */
export function confirmRestoreDrafts(o: {
  tx: Pick<WriterTx, 'db' | 'branchId'>;
  held: HeldRestore | null;
  input: ConfirmInput;
  by: string;
  device_id: string;
  clock: ConfirmClockFacts;
  /** BR-18: the PC restore record's folder (`<home>`) and its A9a write */
  record: { home: string; host: Pick<HubDeps['host'], 'fsyncDir' | 'secureFile'> };
}): { drafts: EventDraft[]; result: { floors: PerSeries; jump: number; days: number; next: PerSeries } } {
  if (o.held === null) throw new DomainError('RESTORE_NOT_HELD');
  const rec = readRestoreRecord(o.record.home);
  const { at, clock_trusted } = confirmClock({ ...o.clock, record_at: rec.latest_at, newest_event_at: newestEventAt(o.tx.db, o.tx.branchId) });
  const known = knownNumbers(o.tx.db, o.tx.branchId, o.held.prior);
  const plan = confirmPlan({ input: o.input, known, backup_at: o.held.backup_at, at, clock_trusted, recorded: rec.floors, record_damaged: rec.damaged });
  if (!plan.ok) {
    // v0.23 BR-40: `record_damaged: true` only when the damaged record alone asks for confirm_large
    throw new DomainError('RESTORE_CONFIRMATION_REQUIRED', { needed: plan.needed, days: plan.days, jump: plan.jump, clock_trusted, ...(plan.record_damaged === true ? { record_damaged: true } : {}) });
  }
  appendRestoreRecord(o.record.home, { restore_id: o.held.restore_id, backup_at: o.held.backup_at, floors: plan.floors, at }, { host: o.record.host, now: () => o.clock.os_now });
  const meta = { stream_type: 'hub' as const, stream_id: o.tx.branchId, occurred_at: o.clock.hub_now, actor_id: o.by, device_id: o.device_id };
  return {
    drafts: [
      draftOf(AdvanceInvoiceNumbers, { ...meta, payload: { reason: 'restore', floors: plan.floors } }),
      draftOf(RestoreConfirmed, { ...meta, payload: { by: o.by, floors: plan.floors, jump: plan.jump } }),
    ],
    result: { floors: plan.floors, jump: plan.jump, days: plan.days, next: { sale: plan.floors.sale + 1, credit: plan.floors.credit + 1 } },
  };
}

/** the Confirm screen's facts (the hold is in memory; BR-34's record and newest event time are in `clock`) */
export function restoreHoldView(held: HeldRestore | null, clock: ConfirmClockFacts) {
  if (held === null) return { held: false as const };
  const { at, clock_trusted } = confirmClock(clock);
  const { days, jump } = jumpAt(held.backup_at, at, clock_trusted);
  const old_backup = at - held.backup_at > OLD_BACKUP_MS;
  return {
    held: true as const,
    restore_id: held.restore_id,
    backup_at: held.backup_at,
    age_ms: Math.max(0, at - held.backup_at),
    days,
    jump,
    confirm_at: at,
    clock_trusted,
    old_backup,
    /** "none found" needs `old_backup_confirmed` */
    second_confirmation: old_backup || !clock_trusted,
    unread: held.prior.unread,
  };
}

function requireCloseBusinessDay(app: FastifyInstance, request: FastifyRequest): void {
  const staffId = request.session?.staff_id ?? null;
  const view = currentDirectory(app).forSession({ staff_id: staffId, device_id: request.session?.device_id ?? null, kind: request.session?.kind }, deviceProfile);
  const resolution = staffId === null ? ({ grant: 'not_granted' } as const) : view.resolve(staffId, 'close-business-day');
  if (staffId === null || resolution.grant !== 'allowed') throw new DomainError('PERMISSION_DENIED', { permission: 'close-business-day', grant: resolution.grant });
}

export function registerRestoreConfirm(app: FastifyInstance, deps: HubDeps): void {
  // A24e names the OS clock itself beside the hub clock (as host-lifecycle.ts's clock watch reads it: `osNow: Date.now`)
  const facts = (): ConfirmClockFacts => {
    const osNow = Date.now;
    return { hub_now: deps.clock.branchNow(), os_now: osNow(), clock_ok_at: readClockOkAt(runDirOf(deps)) };
  };

  app.get('/admin/queries/restore-hold', { config: { group: 'admin' } }, async (request) => {
    requireCloseBusinessDay(app, request);
    const held = heldRestore();
    const branchId = deps.config.provisioned?.branch_id;
    // BR-34: the same times the Confirm counts from (1 file read + 1 statement, only while held)
    const more = held === null || branchId === undefined ? {} : { record_at: readRestoreRecord(homeOf(deps)).latest_at, newest_event_at: newestEventAt(deps.readDb, branchId) };
    return { data: restoreHoldView(held, { ...facts(), ...more }) };
  });

  commandRegistry(app).register(
    defineCommand({
      commandType: 'ConfirmRestore',
      payloadSchema: ConfirmRestorePayload,
      sessionKind: 'admin',
      permission: 'close-business-day',
      handle(ctx, payload) {
        const { drafts, result } = confirmRestoreDrafts({
          tx: ctx.tx,
          held: heldRestore(),
          input: payload,
          by: ctx.actor.staffId ?? ctx.actor.sessionId,
          device_id: ctx.actor.deviceId,
          clock: facts(),
          record: { home: homeOf(deps), host: deps.host },
        });
        ctx.tx.onCommit(() => {
          clearRestoreHold(); // A24d: the hold ends with the commit that wrote RestoreConfirmed
          void restoreFollowUps(app)?.run(); // A24e2: right after Confirm
        });
        return { events: drafts, result };
      },
    }),
  );
}
