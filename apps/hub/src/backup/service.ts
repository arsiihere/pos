import { DomainError } from '@pos/domain';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { currentDirectory } from '../auth/guards.js';
import { deviceProfile } from '../auth/device-profile.js';
import type { HostCheck } from '../host/types.js';
import { lastClosingAt, type OpeningHours } from '../lifecycle/opening-hours.js';
import type { HubDeps } from '../server.js';
import { createBackupLedger, runBackup, sweepBackupLeftovers, type BackupLedger, type RunPlan, type RunResult } from './nightly.js';
import { backupAgeCheck, catchUpDue, DESTINATIONS, failedSince, HOUR_MS, OVERDUE_MS, RETRY_MS, type DestinationFacts } from './schedule.js';
import { verifyInChild } from './verify.js';

// 10 v0.20 A19 (when), A22a (catch-up), row B-2 (GET /backup/status). The scheduler has no timers and no I/O of its
// own: the clock, quiet.ok, the USB probe and the run are injected; the wiring (below, task 8's service) calls tick()
// at boot step 8 and every 10 min, and dayClosed() right after a close-business-day commit.

export interface BackupStatus {
  /** v0.22 BR-23: `due` = no local pair since the last closing (and no run going) */
  state: 'running' | 'done' | 'due' | 'local_only' | 'failed';
  reason: string | null;
  local_at: number | null;
  usb_at: number | null;
}

export interface SchedulerDeps {
  ledger: () => BackupLedger;
  now: () => number;
  maintenanceHour: () => number;
  /** A9c `opening_hours` (BR-1: the boot catch-up looks for a pair since the last closing); absent = the 20 h rule only */
  openingHours?: () => OpeningHours | undefined;
  /** A15 quiet.ok — plan task 13 builds it; until then the wiring passes () => false */
  quietOk: () => boolean;
  /** A22: is a POSBACKUP volume there now */
  probeUsb: () => Promise<boolean>;
  run: (plan: RunPlan) => Promise<RunResult>;
  onError?: (error: unknown) => void;
}

export interface BackupScheduler {
  /** A22a's check (boot step 8 with atBoot, then every 10 min) and A19's maintenance_hour run */
  tick(o?: { atBoot?: boolean }): Promise<void>;
  /** A19 (1): right after close-business-day commits — both destinations, at once (HA18-7) */
  dayClosed(): Promise<void>;
  status(): BackupStatus;
  /** resolves when no run is going or queued */
  idle(): Promise<void>;
}

const dayOf = (ms: number): string => new Date(ms).toDateString();
const DAY_MS = 24 * HOUR_MS;

/**
 * v0.22 BR-23 (R1-7), v0.23 BR-39 (R2-6): the last closing a "backup since closing" is measured from. With
 * `opening_hours`: the latest closing hour not later than now, unless its business day (after the closing hour before
 * it) already has a day close — then that day close is the closing (a day closed at 02:16 with closing 03:00 stays
 * covered by its 02:16 pair after 03:00); a day close after the closing hour is the closing too. No `opening_hours`, or
 * open 24 h: the later of 24 h ago and the newest day close. Pair times are whole minutes (their names), so the close
 * counts from its minute.
 */
export function closingFloor(now: number, oh: OpeningHours | undefined, closedAt: number | null): number {
  const closeMinute = closedAt === null ? null : closedAt - (closedAt % 60_000);
  const byHours = oh === undefined ? null : lastClosingAt(oh, now);
  if (byHours === null) return closeMinute === null ? now - DAY_MS : Math.max(now - DAY_MS, closeMinute);
  if (closedAt === null) return byHours;
  const before = lastClosingAt(oh!, byHours - 1)!;
  return closedAt > before ? closeMinute! : byHours;
}

export function createBackupScheduler(d: SchedulerDeps): BackupScheduler {
  let busy = 0;
  let chain: Promise<void> = Promise.resolve();
  let maintenanceDay: string | null = null;
  let probedAt: number | null = null;

  function enqueue(plan: RunPlan): Promise<void> {
    busy += 1;
    chain = chain
      .then(() => d.run(plan))
      .then(
        () => undefined,
        (error: unknown) => d.onError?.(error),
      )
      .finally(() => {
        busy -= 1;
      });
    return chain;
  }

  /** A22a: the stick is overdue but in its 6 h wait after a failure — probe at most once an hour for it to appear.
   *  v0.22 BR-20: only a stick that was not there can appear; any other failure (the stick was there) waits 6 h. */
  function waitingForStick(now: number, f: DestinationFacts): boolean {
    const age = f.pairAt === null ? Number.POSITIVE_INFINITY : now - f.pairAt;
    return age > OVERDUE_MS && failedSince(f) === 'not_found' && now - f.failedAt! < RETRY_MS;
  }

  return {
    async tick(o = {}) {
      if (busy > 0) return;
      const now = d.now();
      if (new Date(now).getHours() === d.maintenanceHour() && maintenanceDay !== dayOf(now)) {
        maintenanceDay = dayOf(now);
        await enqueue({ local: true, usb: true });
        return;
      }
      const ledger = d.ledger();
      const facts = ledger.facts;
      const atBoot = o.atBoot === true;
      // BR-1 / v0.22 BR-23: at boot, a destination with no pair since the last closing (incl. a day close whose run was
      // killed) runs at once
      const when = { atBoot, quietOk: d.quietOk(), lastClosing: atBoot ? closingFloor(now, d.openingHours?.(), ledger.closedAt) : null };
      const plan = { local: catchUpDue(now, facts.local, when), usb: catchUpDue(now, facts.usb, when) };
      if (!plan.usb && waitingForStick(now, facts.usb) && (probedAt === null || now - probedAt >= HOUR_MS)) {
        probedAt = now;
        plan.usb = await d.probeUsb();
        if (busy > 0) return;
      }
      if (plan.local || plan.usb) await enqueue(plan);
    },
    dayClosed() {
      return enqueue({ local: true, usb: true });
    },
    status() {
      const ledger = d.ledger();
      const { local, usb } = ledger.facts;
      const at = { local_at: local.pairAt, usb_at: usb.pairAt };
      if (busy > 0) return { state: 'running', reason: null, ...at };
      // v0.23 BR-39 (R2-12): no pair yet and no closing yet (a new hub) is due, not "call support"
      if (local.pairAt === null && failedSince(local) === null && ledger.closedAt === null) return { state: 'due', reason: null, ...at };
      const localFail = failedSince(local) ?? (local.pairAt === null ? 'never' : null);
      if (localFail !== null) return { state: 'failed', reason: localFail, ...at };
      // v0.22 BR-23: done / local_only (both "you may switch off") only after closing — never while the business day is
      // open — and with a local pair since the last closing
      if (ledger.day !== null && !ledger.day.closed) return { state: 'due', reason: null, ...at };
      if (local.pairAt! < closingFloor(d.now(), d.openingHours?.(), ledger.closedAt)) return { state: 'due', reason: null, ...at };
      const usbFail = failedSince(usb) ?? (usb.pairAt === null ? 'never' : null);
      if (usbFail !== null) return { state: 'local_only', reason: usbFail, ...at };
      return { state: 'done', reason: null, ...at };
    },
    async idle() {
      while (busy > 0) await chain;
    },
  };
}

// ── the wiring: one service per hub server (buildHubServer), started at boot step 8 ──────────────────────────────────

const CATCH_UP_EVERY_MS = 10 * 60_000; // A22a, §7.1

export interface BackupService {
  status(): BackupStatus;
  /** A22b / 07 O-2: the heartbeat's meta.last_backup_at — the newest good pair's own time per destination */
  lastBackupAt(): { local: number | null; usb: number | null };
  /** A22b: the two `backup_age` host checks (local, usb), for lane H's hostChecks() */
  ageChecks(now: number): HostCheck[];
  idle(): Promise<void>;
  /** 10 A24e2: a pair now (both destinations), after a Confirm; nothing before boot step 8 started the service */
  runNow(): Promise<void>;
}

export interface BackupStartOptions {
  /** the config the verify child reads (POS_HUB_CONFIG) */
  configPath: string;
  /** ⚠️ A15 quiet.ok: plan task 13 builds the quiet state and passes it here; until then the catch-up's 20 h rule
   *  waits for boot or the 48 h rule */
  quietOk?: () => boolean;
  /** tests: verify in process (default: A20's child) */
  verify?: (file: string, minSeq: number) => Promise<{ max_seq: number }>;
  /** tests: no 10-min timer */
  timers?: boolean;
  /** tests: skip the boot check */
  atBoot?: boolean;
}

interface Wired {
  service: BackupService;
  start(o: BackupStartOptions): void;
}

const wired = new WeakMap<FastifyInstance, Wired>();

/** buildHubServer: the ledger, the day-close hook (inert until started), the status routes, the close wait. */
export function registerBackup(app: FastifyInstance, deps: HubDeps): void {
  const branchId = deps.config.provisioned?.branch_id ?? 'branch-unset';
  const ledger = createBackupLedger(deps.db, deps.writer, branchId);
  ledger(); // read once here, so no later path (07's push pins 3 statements) pays for it
  let options: BackupStartOptions | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  const scheduler = createBackupScheduler({
    ledger,
    now: () => deps.clock.branchNow(),
    maintenanceHour: () => deps.config.maintenance_hour,
    openingHours: () => deps.config.opening_hours,
    quietOk: () => options?.quietOk?.() ?? false,
    probeUsb: async () => (await deps.host.findBackupVolume()) !== null,
    run: (plan) =>
      runBackup(
        {
          db: deps.db,
          writer: deps.writer,
          clock: deps.clock,
          config: deps.config,
          host: deps.host,
          branchId,
          ledger,
          iv: () => deps.secrets.bytes(12),
          verify: options?.verify ?? ((file, minSeq) => verifyInChild({ file, minSeq, configPath: options!.configPath })),
        },
        plan,
      ),
    onError: (error) => app.log.error({ err: (error as Error).message }, 'backup.run_failed'),
  });
  // A19 (1): right after close-business-day commits — after the commit, so 05's statement pins are untouched
  deps.writer.addAfterCommit((appended) => {
    if (options !== null && appended.some((e) => e.event_type === 'BusinessDayClosed')) void scheduler.dayClosed();
  });
  const service: BackupService = {
    status: () => scheduler.status(),
    lastBackupAt: () => {
      const f = ledger().facts;
      return { local: f.local.pairAt, usb: f.usb.pairAt };
    },
    ageChecks: (now) => DESTINATIONS.map((d) => backupAgeCheck(d, now, ledger().facts[d])),
    idle: () => scheduler.idle(),
    runNow: () => (options === null ? Promise.resolve() : scheduler.dayClosed()),
  };
  wired.set(app, {
    service,
    start(o) {
      if (options !== null) return;
      options = o;
      sweepBackupLeftovers([deps.config.data_dir], [deps.config.backup_dir]); // A20a
      if (o.atBoot !== false) void scheduler.tick({ atBoot: true });
      if (o.timers !== false) {
        timer = setInterval(() => void scheduler.tick(), CATCH_UP_EVERY_MS);
        timer.unref();
      }
    },
  });
  // §4.2, row B-2 (HA17-9): a desk session with close-business-day, or an admin session (the 'both' pattern of 00 §3.7)
  app.get('/backup/status', { config: { group: 'device-session' } }, async (request) => {
    requireCloseBusinessDay(app, request);
    return { data: scheduler.status() };
  });
  app.get('/admin/backup/status', { config: { group: 'admin' } }, async () => ({ data: scheduler.status() }));
  // a stop never closes the DB under a running backup
  app.addHook('onClose', async () => {
    if (timer !== null) clearInterval(timer);
    await scheduler.idle();
  });
}

export function backupService(app: FastifyInstance): BackupService {
  const w = wired.get(app);
  if (w === undefined) throw new Error('backup is not registered');
  return w.service;
}

/** Boot step 8: the A20a sweep, the boot catch-up (A22a) and the 10-min check; arms the day-close hook. */
export function startBackup(app: FastifyInstance, o: BackupStartOptions): void {
  const w = wired.get(app);
  if (w === undefined) throw new Error('backup is not registered');
  w.start(o);
}

function requireCloseBusinessDay(app: FastifyInstance, request: FastifyRequest): void {
  const staffId = request.session?.staff_id ?? null;
  const view = currentDirectory(app).forSession({ staff_id: staffId, device_id: request.session?.device_id ?? null, kind: request.session?.kind }, deviceProfile);
  const resolution = staffId === null ? ({ grant: 'not_granted' } as const) : view.resolve(staffId, 'close-business-day');
  if (staffId === null || resolution.grant !== 'allowed') throw new DomainError('PERMISSION_DENIED', { permission: 'close-business-day', grant: resolution.grant });
}
