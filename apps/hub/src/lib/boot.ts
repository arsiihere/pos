/// <reference types="node" />
import { join } from 'node:path';
import { DomainError } from '@pos/domain';
import type { EngineState } from '@pos/engine';
import '@pos/events';
import type { EventDraft, PosEvent } from '@pos/events';
import type Database from 'better-sqlite3';
import Fastify, { type FastifyInstance } from 'fastify';
import { attachRouteGuards } from '../auth/guards.js';
import { startTickLoop } from '../alerts/tick.js';
import { idlePause } from '../auth/session-store.js';
import { startSweeper } from '../auth/session-sweeper.js';
import { upgradeDevices } from '../auth/device-upgrade.js';
import { StaffDirectory } from '../auth/staff-directory.js';
import { isInsecureCloudUrl } from '../config/cloud-url.js';
import { loadHubConfig } from '../config/load.js';
import { isConfirmed, isProvisioned, type HubConfig } from '../config/schema.js';
import { DbMissingError, dbFileMissing, hasHubProvisioned, openDb, openReadOnly } from '../db/connection.js';
import { DbAheadError, runMigrations } from '../db/migrate.js';
import { deleteLeftoverPlaintext, makePreMigrateBackup } from '../db/pre-migrate-backup.js';
import { createAuthGeneration } from '../engine-host/auth-generation.js';
import { engineReducer, foldEngineBatch } from '../engine-host/reducer.js';
import { createStateHolder } from '../engine-host/state-holder.js';
import { createWriter } from '../engine-host/writer.js';
import { registerAccessReconcile, restoreEmptyStaffSessions } from '../projections/access-reconcile.js';
import { registerAlertProjections } from '../projections/alerts.js';
import { registerRestaurantProjections } from '../projections/branch-config.js';
import { deviceProfilesProjection } from '../projections/device-profiles.js';
import { createProjectionRegistry, type ProjectionRegistry } from '../projections/registry.js';
import { buildHubServer, installHubErrors, staffBuildFor, type HubDeps } from '../server.js';
import { registerOrdersProjection } from '../orders/index.js';
import { registerDeliveryProjection } from '../delivery/projection.js';
import { registerCustomersProjection } from '../customers/projection.js';
import { registerKdsProjections } from '../kds/index.js';
import { registerPrintProjections } from '../print/index.js';
import { registerAuditProjections } from '../audit/index.js';
import { registerBillingProjections, startBillingWorkers } from '../billing/index.js';
import '../owner-view/audit-map.js'; // 07 §1.4 R1: registered before the audit projection seals
import '../suppliers/audit-map.js'; // ⚠️ 14 v0.3 A-1: registered before the audit projection seals
import '../purchase/audit-map.js'; // ⚠️ 15 v0.3 A-1: as above
import '../customers/audit-map.js'; // ⚠️ 13 v1.1 §3.8 (AU-1): registered before the audit projection seals
import '../delivery/index.js'; // ⚠️ 12 v1.3 (D-1, AU-1): the delivery kinds and audit maps, before the projections replay
import { startGuestDoor } from '../guest/index.js';
import { startPrintWorker } from '../print/boot.js';
import { sweepRefundedLines } from '../billing/refund-sweep.js';
import { registerTablesProjection } from '../tables/index.js';
import { warmCostInputsAtBoot } from '../inventory/inputs.js';
import { registerSaleCostProjection } from '../inventory/sale-cost/projection.js';
import { registerInventoryProjection } from '../inventory/projections/inventory.js';
import { registerSuppliersProjection } from '../suppliers/projection.js';
import { registerPurchaseProjection } from '../purchase/projection.js'; // ⚠️ 15 v0.3 §5
import { publisherFor } from '../ws/server.js';
import { httpCloudClient, type CloudClient } from '../setup/cloud-client.js';
import { startConfirmTask } from '../setup/confirm-task.js';
import { registerSetupRoutes } from '../setup/provision.js';
import { appPath } from './app-path.js';
import { backupService, startBackup } from '../backup/service.js';
import { createBranchClock, type Clock } from './clock.js';
import { createHostMatcher } from './net.js';
import { readHeartbeat, registerHealth, startHeartbeat } from './health.js';
import { ulidGen } from './ids.js';
import { registerUiAssets } from './ui-assets.js';
import { NO_RUN_FILES, type RunFiles } from './run-files.js';
import type { ConfigClient } from '../sync/config-client.js';
import type { OwnerSyncClient } from '../owner-view/cloud-client.js';
import { noteCommitted } from '../sync/stock-version.js';
import { bindQuiet, createQuiet, noteQuietEvents, quietOk } from '../lifecycle/quiet.js';
import { registerHostCheckSource } from '../lifecycle/host-checks.js';
import { startHostLifecycle } from '../lifecycle/host-lifecycle.js';
import { cryptoSecrets } from './secrets.js';
import { thisHost } from '../host/index.js';
import { checkRestoredJson, checkRestoredLength, writeHubRestored } from '../restore/first-boot.js';
import { loadRestoreHold } from '../restore/hold.js';
import { startRestoreFollowUps } from '../restore/follow-ups.js';
import { isRestoreHeld } from '../billing/restore-hold.js';
import type { Host } from '../host/types.js';

// 10 §3.1a A3c: bundle app/<v>/db/migrations, dev apps/hub/src/db/migrations.
const migrationsDir = appPath('db/migrations');

export interface BootContext {
  config: HubConfig;
  db: Database.Database;
  app?: FastifyInstance;
  // 01a §2: set by a step-3 fold; createDeps builds the state holder from it.
  initialState?: unknown;
  // ⚠️ 00 v1.7 H-1: set right after the clock is created at step 3a; later steps read ctx.clock.branchNow().
  clock?: Clock;
  // ⚠️ 00 v1.7 H-1: set by 03a's step 6; step 8 writes it as HubStarted.missed_fires.
  missedFires?: number;
}

type BootStep = '2' | '3' | '5' | '6';

const registered: Record<BootStep, Array<(ctx: BootContext) => void | Promise<void>>> = {
  '2': [],
  '3': [],
  '5': [],
  '6': [],
};

export function registerBootStep(step: BootStep, run: (ctx: BootContext) => void | Promise<void>): void {
  registered[step].push(run);
}

/** 10 A5: the handle a stop during boot leaves once step 3 finished; `onSigterm(handle)` is the normal snapshot path */
export interface StoppedHandle {
  deps: HubDeps;
  app: { log: { error(obj: Record<string, unknown>, msg: string): void } };
  stop(): Promise<void>;
}

/** 10 A5: boot saw a stop request before a step or a migration file; what it opened is closed (or `handle` closes it) */
export class BootStopped extends Error {
  readonly handle: StoppedHandle | undefined;
  constructor(handle?: StoppedHandle) {
    super('stopped during boot');
    this.name = 'BootStopped';
    this.handle = handle;
  }
}

export interface BootOptions {
  configPath: string;
  wallNow: () => number;
  monoNow: () => number;
  listen?: boolean;
  /** tests: this hub's addresses (overrides host.listOwnIPv4) */
  ifaces?: string[];
  /** 10 A1, A3: the OS layer (default: this process's host; tests pass a FakeHost) */
  host?: Host;
  /** 10 A9d: the running build's manifest `min_client_version` (absent in dev) */
  manifestMinClientVersion?: string;
  logStream?: NodeJS.WritableStream;
  /** 10 A15e, A6a step 5, A4: run/boot.json, run/ready, run/db-ahead.json (main.ts; tests that boot in process: none) */
  runFiles?: RunFiles;
  /** 10 A5: set once a stop request arrived (main.ts installs host.onStop before boot) */
  stopRequested?: () => boolean;
  // 01a §3.4: the config poll client; tests pass a stub (default: HTTP to cloud_base_url).
  configClient?: ConfigClient;
  // 00 M41: the hub confirm client; tests pass a stub (default: HTTP to cloud_base_url).
  cloudClient?: CloudClient;
  // 07 §6.2, §7.2: the owner sync client; tests pass a stub (default: HTTP to cloud_base_url).
  ownerSyncClient?: OwnerSyncClient;
  /** 10 A31: the clock restart's exit 3 (default process.exit(3)); tests pass a stub */
  requestRestart?: () => void;
}

export interface BootHandle {
  deps: HubDeps;
  app: FastifyInstance;
  step(): string;
  stop(): Promise<void>;
}

export async function boot(opts: BootOptions): Promise<BootHandle> {
  const startedMono = opts.monoNow();
  const beat: { stop: () => void } = { stop: () => undefined };
  let stopConfirm: () => void = () => undefined;
  let current = '0';
  let phase: 'booting' | 'setup' | 'ready' = 'booting';
  const run = opts.runFiles ?? NO_RUN_FILES;
  const stopRequested = opts.stopRequested ?? (() => false);
  // 10 A5 (HA5-10): before each step and each migration file, yield so a stop request is heard, then check it.
  // One long synchronous step cannot be interrupted (the hard exit of A5a or the launcher ends it).
  const checkStop = async (): Promise<void> => {
    await new Promise(setImmediate);
    if (stopRequested()) throw new BootStopped();
  };
  // 10 A15e: boot.json at each step
  const enter = async (step: string): Promise<void> => {
    current = step;
    run.boot(step, null);
    await checkStop();
  };
  // 10 A5: once step 3 finished, a stop takes the normal snapshot path (onSigterm on this)
  let built: { deps: HubDeps; app?: FastifyInstance } | undefined;
  await enter('0');
  const config = loadHubConfig(opts.configPath);
  // 09 §6.13 H-1: a plain write, because the setup phase runs with `logger: false`, and first pairing is
  // exactly when the branch API key crosses the wire.
  if (isInsecureCloudUrl(config.cloud_base_url)) {
    (opts.logStream ?? process.stdout).write(
      `${JSON.stringify({
        level: 40,
        time: opts.wallNow(),
        msg: 'cloud_base_url is not https: the branch API key would travel in plaintext',
        cloud_base_url: config.cloud_base_url,
      })}\n`,
    );
  }
  await enter('1');
  const dbPath = join(config.data_dir, 'hub.sqlite');
  // 10 A3g (HA13-1, HA14-1): a provisioned hub never creates its live DB; only the setup phase does
  const provisionedAtStart = isProvisioned(config) ? config.provisioned : undefined;
  // 10 A24c: an unreadable restored.json → do not start (before anything opens the DB)
  const restored = provisionedAtStart === undefined ? null : checkRestoredJson(config.data_dir);
  if (provisionedAtStart !== undefined && dbFileMissing(dbPath)) throw new DbMissingError(dbPath);
  deleteLeftoverPlaintext(config.data_dir);
  const db = openDb(dbPath, { create: provisionedAtStart === undefined });
  let readDb: Database.Database | undefined;
  let ownerReadDb: Database.Database | undefined;
  try {
    // 10 A3g second guard (HA15-4), before the migrations: this branch's HubProvisioned must be in the DB
    // 10 A24c: before the migrations, a restored DB shorter than its backup does not start (restored_db_short)
    if (restored !== null) checkRestoredLength(db, restored);
    if (provisionedAtStart !== undefined && !hasHubProvisioned(db, provisionedAtStart.branch_id)) throw new DbMissingError(dbPath);
    await enter('1a');
    try {
      await runMigrations(db, {
        dir: migrationsDir,
        clock: { branchNow: () => opts.wallNow() },
        backup: makePreMigrateBackup({ db, config, secrets: cryptoSecrets }),
        beforeFile: async (name) => {
          run.boot('1a', name); // 10 A15e: before each migration file
          await checkStop();
        },
      });
    } catch (error) {
      // 10 A3f, A4: the launcher reads db-ahead.json when the hub exits 4 (A6g)
      if (error instanceof DbAheadError) run.dbAhead(error.user_version);
      throw error;
    }
    readDb = openReadOnly(join(config.data_dir, 'hub.sqlite'));
    ownerReadDb = openReadOnly(join(config.data_dir, 'hub.sqlite')); // 07 §7.1 R6: owner builds only
    const provisioned = isProvisioned(config) ? config.provisioned : undefined;
    if (provisioned === undefined) {
      const deps = createDeps(config, db, readDb, ownerReadDb, wallClock(opts.wallNow, opts.monoNow), hostEnv(opts), opts.logStream);
      const app = Fastify({ logger: false, genReqId: () => deps.ids.next() });
      const allowHost = createHostMatcher({
        port: config.http_port,
        advertisedHost: config.advertised_host ?? null,
        ownIPv4: deps.ownIPv4,
      });
      installHubErrors(app, (request) => {
        if (!allowHost(request.headers.host)) throw new DomainError('HOST_NOT_ALLOWED');
        throw new DomainError('HUB_NOT_PROVISIONED');
      });
      attachRouteGuards(app, deps);
      phase = 'setup';
      await enter('7');
      // 10 A30: the host checks also run in the setup phase (shown on /setup)
      const life = startHostLifecycle({ deps, log: hubLog(opts), branchId: null });
      beat.stop = life.stop;
      registerHealth(app, () => ({ ...healthRead(phase, current, false, false, null, null, null, db), hostChecks: life.hostChecks }));
      registerUiAssets(app);
      registerSetupRoutes(app, {
        ...deps,
        cloud: httpCloudClient(config.cloud_base_url),
        configPath: opts.configPath,
        exit: (code) => {
          process.exit(code);
        },
      });
      if (opts.listen === true) await app.listen({ host: '0.0.0.0', port: config.http_port });
      // 10 v0.21 BR-2 (A15e): a hub in setup is not "booting" — boot.json step 8 once it listens (/health keeps step 7)
      run.boot('8', null);
      // 10 A6a step 5 (HA16-20): the setup phase is ready too
      run.ready();
      beat.stop = () => run.cancel();
      return handle(deps, app, db, readDb, ownerReadDb, () => current, beat);
    }
    const ctx: BootContext = { config, db };
    await enter('2');
    await runStep('2', ctx);
    await enter('3');
    await runStep('3', ctx);
    await enter('3a');
    const row = db
      .prepare('SELECT recorded_at FROM events WHERE branch_id = ? ORDER BY seq DESC LIMIT 1')
      .get(provisioned.branch_id) as { recorded_at: number } | undefined;
    const opened =
      row === undefined
        ? { clock: wallClock(opts.wallNow, opts.monoNow), alarm: null }
        : createBranchClock({ wallNow: opts.wallNow, monoNow: opts.monoNow, lastRecordedAt: row.recorded_at });
    ctx.clock = opened.clock;
    const publishSlot: { current: (events: PosEvent[]) => void } = { current: () => undefined };
    const deps = createDeps(config, db, readDb, ownerReadDb, opened.clock, hostEnv(opts), opts.logStream, publishSlot, ctx.initialState);
    deps.configPath = opts.configPath; // 10 A25: Change settings writes advertised_host here
    if (opts.configClient !== undefined) deps.configClient = opts.configClient;
    if (opts.ownerSyncClient !== undefined) deps.ownerSyncClient = opts.ownerSyncClient;
    built = { deps };
    if (opened.alarm !== null) {
      const alarm = opened.alarm;
      deps.writer.run((tx) => {
        const draft: EventDraft = {
          stream_type: 'hub',
          stream_id: provisioned.branch_id,
          event_type: 'ClockAlarm',
          schema_version: 1,
          payload: { ...alarm, source: 'boot' },
          occurred_at: deps.clock.branchNow(),
          actor_id: null,
          device_id: 'hub',
        };
        tx.append([draft]);
      });
    }
    registerAccessReconcile({ projections: deps.projections, writer: deps.writer, clock: deps.clock });
    await enter('4');
    const caught = deps.projections.catchUp(db, provisioned.branch_id);
    const eventsReplayed = Object.values(caught.replayed).reduce((sum, count) => sum + count, 0);
    // 10 A24c: after boot step 4, HubRestored once per restore_id, then restored.json is deleted
    if (restored !== null) {
      writeHubRestored({
        db,
        writer: deps.writer,
        branchId: provisioned.branch_id,
        dataDir: config.data_dir,
        restored,
        now: () => deps.clock.branchNow(),
        fsyncDir: (dir) => deps.host.fsyncDir(dir),
      });
    }
    // 10 A24d: the hold, read once at boot from stream hub, kept in memory (05 B-1's flag + backup_at / prior)
    loadRestoreHold(db, provisioned.branch_id);
    await enter('4a');
    void StaffDirectory.load(db);
    await enter('4b');
    restoreEmptyStaffSessions(db, deps.writer, deps.clock, provisioned.branch_id);
    await enter('4c');
    // 05a §5.3, §6.10: the upgrade step — after the catch-up (device_profiles is current), before the server build and
    // listen (its maps load the new profiles): 1 read, one writer.run, nothing on a later boot.
    let ownerlessPhones: string[] = [];
    upgradeDevices(deps, (ids) => {
      ownerlessPhones = ids;
    });
    // 00 M95: every device starts paused at HubStarted.hub_down_at (boot time on a first boot), before any contact.
    const hubDownAt = readHeartbeat(db, provisioned.branch_id);
    idlePause.boot(db, hubDownAt ?? deps.clock.branchNow());
    await enter('5');
    const app = buildHubServer(deps);
    const publish = publisherFor(app);
    if (publish !== undefined) publishSlot.current = publish;
    ctx.app = app;
    built.app = app;
    // 05a §5.2, D-6: logged here, where the hub logger exists (device ids only: no name, no token)
    if (ownerlessPhones.length > 0) app.log.warn({ device_ids: ownerlessPhones }, 'upgrade skipped phones with no owner; they stay without a profile');
    const life: { current?: ReturnType<typeof startHostLifecycle> } = {};
    // 10 A15a–A15c: the quiet state, after the catch-up (05's tables are current); /health carries it
    const quiet = createQuiet({ db, branchId: provisioned.branch_id, clock: deps.clock, state: deps.state, maintenanceHour: () => config.maintenance_hour });
    bindQuiet(quiet);
    registerHealth(app, () => ({
      ...healthRead(phase, current, true, isConfirmed(config), provisioned.branch_id, opened.alarm, staffBuildFor(app), db),
      quiet: quiet.read,
      hostChecks: () => life.current?.hostChecks() ?? [],
      advertisedHostMissing: () => life.current?.checks.advertisedHostMissing() ?? false,
      lastBackup: () => backupService(app).lastBackupAt(), // 10 §4.2 (00 v1.22 H-1)
      restoreHeld: isRestoreHeld, // 10 A24d, §4.2
    }));
    await runStep('5', ctx);
    warmCostInputsAtBoot(app.log); // 08 Part C C8: after step 5 swapped the stored config in
    await enter('6');
    await runStep('6', ctx);
    await enter('7');
    if (!isConfirmed(config)) {
      stopConfirm = startConfirmTask({
        cloud: opts.cloudClient ?? httpCloudClient(config.cloud_base_url),
        config,
        configPath: opts.configPath,
        clock: deps.clock,
        log: {
          error(obj, msg) {
            app.log.error(obj, msg);
          },
        },
      });
    }
    if (opts.listen === true) await app.listen({ host: '0.0.0.0', port: config.http_port });
    // 00 H-1: step 8 writes HubStarted (10 A5: its yield and stop check come before that commit)
    await enter('8');
    const hubUpAt = deps.clock.branchNow();
    deps.writer.run((tx) => {
      tx.append([
        {
          stream_type: 'hub',
          stream_id: provisioned.branch_id,
          event_type: 'HubStarted',
          schema_version: 1,
          payload: {
            hub_down_at: hubDownAt,
            hub_up_at: hubUpAt,
            events_replayed: eventsReplayed,
            missed_fires: ctx.missedFires ?? 0,
            boot_ms: Math.max(0, Math.round(opts.monoNow() - startedMono)),
          },
          occurred_at: hubUpAt,
          actor_id: null,
          device_id: 'hub',
        },
      ]);
    });
    phase = 'ready';
    const stopHeart = startHeartbeat(db, deps.clock, provisioned.branch_id);
    const stopSweep = startSweeper(deps, app.log);
    // 01d §3.5: the hub tick loop starts after step 7 (F §5.8: the server is open, projections are current)
    const stopTick = startTickLoop(deps, app.log);
    // 03c §3.7, H-11 (G-7): the print worker starts after listen, next to the tick loop (a no-op until c16).
    const stopPrint = startPrintWorker(deps, app.log);
    // 05 §3.15, 00 row H-3 (P0.18, G-21): the billing workers start after listen, beside the print worker; the
    // fiscal worker runs only once 29b has registered its seams (startBillingWorkers starts nothing until then).
    // ⚠️ 05 v1.0.47 R-Q2 / QA-5: `remove_service_charge` is live again; its open requests stay open across a restart
    // (v1.0.41 DB-6 closed them here as retired)
    const stopBilling = startBillingWorkers(deps, app.log);
    // ⚠️ 05 v1.0.84 QA22-1: the one-off sweep of lines a return left cooking (QA22 T9, T7), once per hub start, after
    // listen; a failure is logged and never stops the boot
    try {
      sweepRefundedLines(deps);
    } catch (error) {
      app.log.error({ err: (error as Error).message }, 'billing.refund_sweep_failed');
    }
    // 10 A19, A20a, A22a: the backup's boot sweep and boot catch-up, then its 10-min check (stopped by app.close);
    // the catch-up waits for quiet.ok (A15, lifecycle/quiet.ts)
    startBackup(app, { configPath: opts.configPath, quietOk });
    // 10 A24e2: the restore follow-ups (07's reset, a backup pair) derived from events: now, then every 10 min
    const stopFollowUps = startRestoreFollowUps(app);
    // 10 A22b: the backup's two backup_age rows go into the A30 list
    const stopAgeSource = registerHostCheckSource((ctx) => backupService(app).ageChecks(ctx.now));
    // 10 A30, A31: host checks + the clock watch, boot + every 10 min (after listen, beside the other loops)
    life.current = startHostLifecycle({ deps, log: app.log, branchId: provisioned.branch_id, requestRestart: opts.requestRestart });
    const stopLife = life.current.stop;
    // 02q §6.1: the guest door last; the restaurant is up with or without it
    if (opts.listen === true) await startGuestDoor(app, deps);
    run.ready(); // 10 A6a step 5: boot step 8
    beat.stop = () => {
      run.cancel();
      stopFollowUps();
      stopAgeSource();
      stopLife();
      stopConfirm();
      stopHeart();
      stopSweep();
      stopTick();
      stopPrint();
      stopBilling();
    };
    return handle(deps, app, db, readDb, ownerReadDb, () => current, beat);
  } catch (error) {
    if (error instanceof BootStopped && built !== undefined) {
      const { deps, app } = built;
      throw new BootStopped({
        deps,
        app: { log: app?.log ?? jsonErrorLog(opts.logStream ?? process.stdout, opts.wallNow) },
        async stop() {
          stopConfirm();
          await app?.close();
          ownerReadDb?.close();
          readDb?.close();
          db.close();
        },
      });
    }
    stopConfirm();
    ownerReadDb?.close();
    readDb?.close();
    db.close();
    throw error;
  }
}

/** a log for the snapshot path before step 5 built the server's logger */
function jsonErrorLog(stream: NodeJS.WritableStream, wallNow: () => number): StoppedHandle['app']['log'] {
  return {
    error(obj, msg) {
      const err = obj.err instanceof Error ? obj.err.message : obj.err;
      stream.write(`${JSON.stringify({ level: 50, time: wallNow(), ...obj, err, msg })}\n`);
    },
  };
}

function handle(
  deps: HubDeps,
  app: FastifyInstance,
  db: Database.Database,
  readDb: Database.Database,
  ownerReadDb: Database.Database,
  step: () => string,
  beat: { stop: () => void },
): BootHandle {
  return {
    deps,
    app,
    step,
    async stop() {
      beat.stop();
      bindQuiet(null);
      await app.close();
      ownerReadDb.close();
      readDb.close();
      db.close();
    },
  };
}

/** the setup phase has no Fastify logger (logger: false): one JSON line on the log stream, as the cloud URL warning */
function hubLog(opts: BootOptions): { error(obj: object, msg: string): void; warn(obj: object, msg: string): void } {
  const line = (level: number) => (obj: object, msg: string) => {
    (opts.logStream ?? process.stdout).write(`${JSON.stringify({ level, time: opts.wallNow(), ...obj, msg })}\n`);
  };
  return { error: line(50), warn: line(40) };
}

function healthRead(
  status: 'booting' | 'setup' | 'ready',
  bootStep: string,
  provisioned: boolean,
  confirmed: boolean,
  branchId: string | null,
  clockAlarm: { wall_ms: number; last_recorded_at: number; delta_ms: number } | null,
  staffBuild: string | null,
  db: Database.Database,
) {
  return { status, bootStep, provisioned, confirmed, branchId, clockAlarm, staffBuild, db };
}

async function runStep(step: BootStep, ctx: BootContext): Promise<void> {
  for (const run of registered[step]) await run(ctx);
}

function wallClock(wallNow: () => number, monoNow: () => number): Clock {
  const wall = wallNow();
  const mono = monoNow();
  return { branchNow: () => Math.floor(wall + (monoNow() - mono)) };
}

/**
 * 00 §3.8 (04 §4.5 H-2): every projection the hub registers, in fold order, in one place — used by `createDeps`,
 * the test hub and the big fixture. `access_reconcile` is registered apart, after boot step 3a.
 */
export function registerHubProjections(projections: ProjectionRegistry): void {
  registerRestaurantProjections(projections);
  registerAlertProjections(projections);
  registerTablesProjection(projections);
  registerOrdersProjection(projections);
  // 03b §5, 03c §3.3: 02b orders → 03b kds → 03c print (the folds read 02b's rows).
  registerKdsProjections(projections);
  registerPrintProjections(projections);
  registerAuditProjections(projections); // 04 §6.6: events only, order free (§5)
  registerBillingProjections(projections); // 05 §5, G-20: after orders, tables and audit
  projections.register(deviceProfilesProjection()); // 05a §5.1: after 03b device_roles (its point_id wins a catch-up)
  registerSaleCostProjection(projections); // 08c §5.1: OrderCosted only, reads no other projection (order free)
  registerInventoryProjection(projections); // 08 D§5.2 (Dp-13): the six D§5.2 tables, one projection; its own stream only
  registerSuppliersProjection(projections); // 14 v0.3 §5: the supplier stream and 08's deliveries
  registerPurchaseProjection(projections); // ⚠️ 15 v0.3 §5: one more checkpoint UPDATE per append
  // ⚠️ 13 v1.1 §5: after `orders` — last, so 03b / 03c keep their place right after `orders` (03b §5, 03c §3.3); the
  // customer stream only, reads no other projection (order free)
  registerCustomersProjection(projections);
  registerDeliveryProjection(projections); // ⚠️ 12 v1.3 §5: after orders, billing and customers (last)
}

function createDeps(
  config: HubConfig,
  db: Database.Database,
  readDb: Database.Database,
  ownerReadDb: Database.Database,
  clock: Clock,
  env: { host: Host; manifestMinClientVersion?: string },
  logStream: NodeJS.WritableStream | undefined,
  publishSlot?: { current: (events: PosEvent[]) => void },
  initialState?: unknown,
): HubDeps {
  const provisioned = config.provisioned;
  // 01a §2, S15: with no step-3 handler the state is {} as before.
  const state = createStateHolder<EngineState>((initialState ?? {}) as EngineState);
  state.setReducer(engineReducer, (s, events) => foldEngineBatch(s, events, () => clock.branchNow()));
  const projections = createProjectionRegistry();
  registerHubProjections(projections);
  const authGeneration = createAuthGeneration();
  const ids = ulidGen(clock);
  const deps: HubDeps = {
    config,
    db,
    readDb,
    ownerReadDb,
    clock,
    ids,
    secrets: cryptoSecrets,
    writer: createWriter({
      db,
      clock,
      ids,
      tenantId: provisioned?.tenant_id ?? 'tenant-unset',
      branchId: provisioned?.branch_id ?? 'branch-unset',
      projections,
      state,
      authGeneration,
      publish: (events) => {
        noteCommitted(events);
        noteQuietEvents(events); // 10 A15a: last_person_event_at in memory
        publishSlot?.current(events);
      },
    }),
    state,
    projections,
    authGeneration,
    // 10 A25a: the boot-time list feeds the Host-header matcher; the M58 check reads host.listOwnIPv4() per request
    ownIPv4: env.host.listOwnIPv4(),
    host: env.host,
    manifestMinClientVersion: env.manifestMinClientVersion,
    logStream: logStream ?? process.stdout,
  };
  return deps;
}

/** 10 A1: the host this boot uses; a test's `ifaces` stand in for the host's live addresses */
function hostEnv(opts: BootOptions): { host: Host; manifestMinClientVersion?: string } {
  const base = opts.host ?? thisHost();
  const ifaces = opts.ifaces;
  const host: Host = ifaces === undefined ? base : Object.create(base, { listOwnIPv4: { value: () => [...ifaces] } });
  return { host, manifestMinClientVersion: opts.manifestMinClientVersion };
}
