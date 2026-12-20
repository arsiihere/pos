/// <reference types="node" />
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, renameSync, rmSync, statfsSync, statSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { writeFileAtomic } from '../config/write.js';
import type { Host, HostOs } from '../host/types.js';
import { activate } from './activate.js';
import { folderAsker, InstallerGone, type Asker } from './ask.js';
import { appDir, candidates, chooseBuild, isRejected, isRunnable, nodeRel, readCurrent, readManifest, runCtx, runnableManifest, type AppCtx } from './choose.js';
import { install, installLauncher, retryBusy, verifyFolder, type InstallCtx } from './install.js';
import { takeOperatorLock } from './lock.js';
import { isHubExe } from './run.js';
import { readRunFile, removeRunFile, writeRunFile, type Journal, type Log, type RunCtx, type UpgradeState } from './runfiles.js';

// 10 §6.4 I-3 `launcher upgrade <package dir> --ask-dir <folder> [--allow-test]` (HA16-4): the installer's mode.
// Inno Setup (Windows) and install.sh (Linux) start it without waiting, show its questions (ask.ts, the question
// files) and wait for result.json. Runs from the package folder, never from the launcher folder it replaces (A6d).
//   (lock) A6i before anything else; every child command gets `--lock <token>` (and a child restore `--ask-dir`).
//   0. unfinished work: the repair of `old` during `going_back`; a `pre_migrate` journal without `going_back` →
//      continued as a go-back; a restore journal finished first (going_back: abort in `aborting`, else from step h);
//      REJECTED `not_ready_with_restore`; `upgrade.json` not `served` → finish / go back / install this.
//   1. /health: setup or quiet → go on; not quiet → ask (default No); booting → wait 120 s; no answer → ask (Yes).
//   2. stop, wait for SERVICE_STOPPED and the PIDs (60 s; BR-26: else wait for the stop to end, start again, exit 1);
//      then `upgrade.json { from, to, phase, started_at, step3_at }` (step3_at per attempt, BR-26).
//   3. the package's launcher (launcher.prev kept, A6d); `launcher install`. A failure → service started on
//      current.json's build, upgrade.json removed.
//   4. start; /health up to 180 s from the new child in child.json (no new child in 5 min → fail) for ready / setup
//      and `hub_version` = new → remove upgrade.json.
//   5. go-back a–j: everything decided (c–f) before anything changes (g–j). Every step can be run again after a cut.
// Linux (A24-L): upgrade-root.ts runs this as the owner of POS_HUB_HOME; root does only the service manager and
// the launcher folder (`launcherOps`, `host.service` through IPC).

export const HEALTH_TIMEOUT_MS = 5_000;
export const STOP_WAIT_MS = 60_000;
/** BR-38: after the 60 s stop wait, the wait for the stop to end is limited too */
export const STOP_END_LIMIT_MS = 300_000;
export const BOOT_WAIT_MS = 120_000;
export const READY_LIMIT_MS = 180_000;
export const NO_CHILD_LIMIT_MS = 300_000;
export const POLL_MS = 1_000;

export interface Health {
  status: 'booting' | 'setup' | 'ready';
  hub_version?: string;
  quiet?: { ok: boolean; reason: string; idle_minutes: number };
}

export interface HubResult {
  code: number;
  stdout: string;
}

/** the launcher folder: root's part on Linux (A24-L) */
export interface LauncherOps {
  /** A6d: the package's launcher installed, the previous one kept as launcher.prev when it differs */
  install(pkgDir: string): Promise<'same' | 'installed'>;
  /** I-3 step 5b: launcher.prev back in place; false when there is none */
  restorePrev(): Promise<boolean>;
}

export interface UpgradeDeps {
  home: string;
  configPath: string;
  os: HostOs;
  host: Pick<Host, 'fsyncDir' | 'secureFile' | 'lock' | 'flushVolume' | 'service'>;
  /** the installed launcher folder (§3.3) */
  launcherDir: string;
  /** this (the package's) launcher version, A6d */
  launcherVersion: string;
  pid: number;
  wallNow: () => number;
  monoNow: () => number;
  sleep: (ms: number) => Promise<void>;
  log: Log;
  /** a line for the installer's log */
  write: (text: string) => void;
  newToken: () => string;
  env: NodeJS.ProcessEnv;
  /** GET http://127.0.0.1:<port>/health (5 s); null = no answer */
  health: (port: number) => Promise<Health | null>;
  /** is a PID alive, and its executable path */
  pidExe: (pid: number) => { alive: boolean; exe: string | null };
  /** free bytes on the volume of `path` */
  freeBytes: (path: string) => number;
  /** `launcher cli --build <v> <args>` (default: the build's own Node and hub.mjs, IPC, stdout captured) */
  hubCmd?: (version: string, args: readonly string[]) => Promise<HubResult>;
  /** default: in this process (Windows; Linux not as root) */
  launcherOps?: LauncherOps;
  /** a repeating timer for launcher-alive (tests) */
  every?: (ms: number, fn: () => void) => () => void;
  /** step 3's file copy (tests: a slow disk, BR-5) */
  copyFile?: (from: string, to: string) => void;
  /** tests cut after a named step */
  afterStep?: (step: string) => void;
}

export interface Outcome {
  exit: number;
  outcome: string;
  text: string;
}

export const USAGE = 'usage: launcher upgrade <package dir> --ask-dir <folder> [--allow-test]\n';

const YES_NO = [
  { value: 'yes', text: 'Yes' },
  { value: 'no', text: 'No' },
];
const SUPPORT = 'Cannot go back automatically: call support';

/** A6a / BR-6: a fixed path, never read from `ProgramFiles`; FakeHost and tests pass `launcherDir` explicitly */
export function defaultLauncherDir(os: HostOs): string {
  return os === 'win32' ? 'C:\\Program Files\\PosHub\\launcher' : '/usr/lib/pos-hub/launcher';
}

export async function defaultHealth(port: number): Promise<Health | null> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS) });
    const body = (await res.json()) as { data?: Health };
    return body.data !== undefined && typeof body.data.status === 'string' ? body.data : null;
  } catch {
    return null;
  }
}

export function defaultFreeBytes(path: string): number {
  const st = statfsSync(path);
  return Number(st.bavail) * Number(st.bsize);
}

/** A6h's `cli --build <v>`: `app/<v>/<node> app/<v>/hub.mjs <args>` with an IPC channel (a killed upgrade → the child sees `disconnect`, A6i) */
export function spawnHubCmd(d: Pick<UpgradeDeps, 'home' | 'os' | 'env' | 'write'>): (version: string, args: readonly string[]) => Promise<HubResult> {
  return (version, args) =>
    new Promise((done) => {
      if (!isRunnable(d, version)) {
        done({ code: 1, stdout: '' });
        return;
      }
      const dir = join(appDir(d), version);
      const child = spawn(join(dir, nodeRel(d.os)), [join(dir, 'hub.mjs'), ...args], {
        env: d.env,
        cwd: d.home,
        stdio: ['ignore', 'pipe', 'inherit', 'ipc'],
        windowsHide: true,
      });
      let out = '';
      child.stdout?.setEncoding('utf8');
      child.stdout?.on('data', (chunk: string) => {
        out += chunk;
        process.stdout.write(chunk);
      });
      let finished = false;
      child.once('error', (error) => {
        if (finished) return;
        finished = true;
        d.write(`cannot run build ${version}: ${error.message}\n`);
        done({ code: 1, stdout: out });
      });
      child.once('exit', (code) => {
        if (finished) return;
        finished = true;
        done({ code: code ?? 1, stdout: out });
      });
    });
}

/** the JSON object on the last stdout line that holds one (child commands may log before it) */
export function lastJson(stdout: string): Record<string, unknown> | null {
  const lines = stdout.split('\n').map((l) => l.trim()).filter((l) => l.length > 0);
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    try {
      const v: unknown = JSON.parse(lines[i]!);
      if (typeof v === 'object' && v !== null && !Array.isArray(v)) return v as Record<string, unknown>;
    } catch {
      // a log line
    }
  }
  return null;
}

function localLauncherOps(d: UpgradeDeps, app: AppCtx): LauncherOps {
  return {
    install: async (pkgDir) => installLauncher(app, pkgDir, d.launcherDir),
    restorePrev: async () => restoreLauncherPrev(app, d.launcherDir),
  };
}

/** I-3 step 5b: `<dir>.prev` → `<dir>` (the broken one removed); repeatable after a cut */
export function restoreLauncherPrev(ctx: Pick<AppCtx, 'host' | 'sleep' | 'log' | 'now'>, dir: string): boolean {
  const prev = `${dir}.prev`;
  const bad = `${dir}.bad`;
  if (!existsSync(prev)) return false;
  retryBusy(ctx, () => rmSync(bad, { recursive: true, force: true }));
  if (existsSync(dir)) retryBusy(ctx, () => renameSync(dir, bad));
  retryBusy(ctx, () => renameSync(prev, dir));
  ctx.host.fsyncDir(resolve(dir, '..'));
  retryBusy(ctx, () => rmSync(bad, { recursive: true, force: true }));
  ctx.log({ level: 40, time: ctx.now(), msg: 'launcher_prev_restored', dir });
  return true;
}

export async function upgrade(d: UpgradeDeps, args: readonly string[]): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({ args: [...args], allowPositionals: true, options: { 'ask-dir': { type: 'string' }, 'allow-test': { type: 'boolean', default: false } } });
  } catch (error) {
    d.write(`upgrade: ${(error as Error).message}\n${USAGE}`);
    return 2;
  }
  const [pkgDir, ...extra] = parsed.positionals;
  const askDir = parsed.values['ask-dir'];
  if (pkgDir === undefined || extra.length > 0 || askDir === undefined || !existsSync(askDir)) {
    d.write(USAGE);
    return 2;
  }
  const lock = await takeOperatorLock(
    { runDir: join(d.home, 'run'), host: d.host, now: d.wallNow, log: d.log, pid: d.pid, newToken: d.newToken },
    { kind: 'upgrade', command: `launcher upgrade ${pkgDir}` },
  );
  if (!lock.ok) {
    // result.json is written only by the lock holder (HA18-1)
    d.write(`OPERATOR_BUSY: ${lock.message}\n`);
    return 2;
  }
  const asker = folderAsker({ dir: askDir, host: d.host, monoNow: d.monoNow, wallNow: d.wallNow, sleep: d.sleep, newId: () => d.newToken().slice(0, 8), log: d.log, every: d.every });
  const stopAlive = asker.startAlive();
  let outcome: Outcome;
  const flow = new Upgrade(d, asker, lock.token, pkgDir, askDir, parsed.values['allow-test']);
  try {
    outcome = await flow.run();
    if (flow.notes.length > 0) outcome = { ...outcome, text: [outcome.text, ...flow.notes].join('. ') };
  } catch (error) {
    if (error instanceof InstallerGone) outcome = { exit: 1, outcome: 'stopped', text: error.message };
    else {
      d.log({ level: 50, time: d.wallNow(), msg: 'upgrade_failed', err: (error as Error).message });
      outcome = { exit: 1, outcome: 'failed', text: `the upgrade stopped: ${(error as Error).message}; run the installer again` };
    }
  }
  try {
    asker.result({ ok: outcome.exit === 0, outcome: outcome.outcome, text: outcome.text });
  } finally {
    stopAlive();
    lock.release();
  }
  d.log({ level: outcome.exit === 0 ? 30 : 40, time: d.wallNow(), msg: 'upgrade_result', outcome: outcome.outcome });
  d.write(`${outcome.text}\n`);
  return outcome.exit;
}

type Start = { mode: 'fresh' } | { mode: 'keep'; prior: UpgradeState } | { mode: 'finish'; prior: UpgradeState };

interface DbVersion {
  missing: boolean;
  user_version?: number;
  unknown_event_versions?: Array<{ type: string; schema_version: number }>;
}

class Upgrade {
  private readonly app: AppCtx;
  private readonly rc: RunCtx;
  private readonly hub: (version: string, args: readonly string[]) => Promise<HubResult>;
  private readonly ops: LauncherOps;
  private pkgVersion = '';
  /** lines for the installer page beside the result (I-3 step 5f's held note) */
  readonly notes: string[] = [];

  constructor(
    private readonly d: UpgradeDeps,
    private readonly asker: Asker,
    private readonly token: string,
    private readonly pkgDir: string,
    private readonly askDir: string,
    private readonly allowTest: boolean,
  ) {
    this.app = { home: d.home, os: d.os, host: d.host, now: d.wallNow, log: d.log, configPath: d.configPath };
    this.rc = runCtx(this.app);
    this.hub = d.hubCmd ?? spawnHubCmd(d);
    this.ops = d.launcherOps ?? localLauncherOps(d, this.app);
  }

  async run(): Promise<Outcome> {
    const manifest = readManifest(this.pkgDir);
    if (manifest === null) return { exit: 2, outcome: 'refused', text: `${this.pkgDir} has no readable manifest.json` };
    this.pkgVersion = manifest.version;
    const start = await this.step0();
    if ('exit' in start) return start;
    if (start.mode === 'finish' && start.prior.to !== this.pkgVersion) return this.finishOther(start.prior);
    const prior = start.mode === 'fresh' ? null : start.prior;
    const quiet = await this.step1();
    if (quiet !== null) return quiet;
    if (!(await this.stopService())) return this.notStopped();;
    this.step2(prior);
    this.cut('2');
    const installed = await this.step3();
    if (installed !== null) return installed;
    this.cut('3');
    if ((await this.waitHealthy(this.pkgVersion)) === 'ok') {
      removeRunFile(this.rc, 'upgrade.json');
      return { exit: 0, outcome: 'installed', text: `Installed ${this.pkgVersion}` };
    }
    return this.goBack(true);
  }

  // ---- step 0 -------------------------------------------------------------------------------------------------
  private async step0(): Promise<Start | Outcome> {
    let up = this.upgradeJson();
    let journal = this.journal();
    if (up?.phase === 'going_back' && up.old === this.pkgVersion) {
      const dir = join(appDir(this.app), up.old);
      const m = readManifest(dir);
      if (m === null || !verifyFolder(dir, m)) {
        const code = await install(this.installCtx(), this.installArgs());
        if (code !== 0) return { exit: 1, outcome: 'failed', text: `The repair of ${up.old} failed: run the installer again; if this repeats, call support` };
      }
    }
    if (journal !== null && up?.phase === 'going_back') {
      if (journal.phase === 'done') {
        // h ended early or was aborted (both end in `done`) and the run was cut before `installing`
        removeRunFile(this.rc, 'restore-in-progress');
        return this.backToInstalling(up, 'The go-back did not finish before it switched; the hub is started on the new build again. Run the installer again to choose again');
      }
      if (journal.phase === 'aborting') return this.abortGoBackRestore(up);
      return this.fromH(up);
    }
    if (up?.phase === 'going_back') return this.fromH(up);
    if (journal !== null && journal.mode === 'pre_migrate') return this.goBackFromJournal(journal);
    if (journal !== null) {
      await this.finishRestore(journal);
      journal = this.journal();
      const current = readCurrent(this.app);
      if (journal !== null && current !== null && current !== this.pkgVersion && !existsSync(join(appDir(this.app), current, 'READY_ONCE')) && existsSync(join(appDir(this.app), current))) {
        this.writeApp(current, 'REJECTED', { at: this.d.wallNow(), reason: 'not_ready_with_restore' });
      }
    }
    up = this.upgradeJson();
    if (up?.phase === 'served') {
      removeRunFile(this.rc, 'upgrade.json');
      return { mode: 'fresh' };
    }
    if (up?.phase === 'installing') {
      const to = up.to ?? '?';
      const choices = [{ value: 'finish', text: `Finish the upgrade to ${to}` }];
      if (journal === null && up.from !== undefined) choices.push({ value: 'go_back', text: `Go back to ${up.from}` });
      choices.push({ value: 'install', text: `Install ${this.pkgVersion}` });
      const answer = await this.asker.ask({ key: 'unfinished_upgrade', type: 'choice', text: `An upgrade to ${to} did not finish.`, choices });
      if (answer === 'go_back') return this.goBack(false);
      if (answer === 'finish') return { mode: 'finish', prior: up };
      if (up.to !== undefined && up.to !== this.pkgVersion && existsSync(join(appDir(this.app), up.to)) && !existsSync(join(appDir(this.app), up.to, 'READY_ONCE'))) {
        this.writeApp(up.to, 'REJECTED', { at: this.d.wallNow(), reason: 'never_ready' });
      }
      return { mode: 'keep', prior: up };
    }
    return { mode: 'fresh' };
  }

  /** step 0, a restore that is not a go-back's */
  private async finishRestore(journal: Journal): Promise<void> {
    const build = chooseBuild(this.app, { rewrite: false })?.version ?? null;
    if (journal.phase === 'done') {
      if ((await this.d.host.service.state()) !== 'running') await this.d.host.service.start();
      removeRunFile(this.rc, 'restore-in-progress');
      return;
    }
    if (build === null) return;
    if (journal.phase === 'aborting') {
      await this.hub(build, ['restore', '--abort', '--lock', this.token]);
      return;
    }
    if (journal.phase === 'finishing' && (await this.booted(build, journal))) {
      // S8 only, without asking for files or the key (HA12-1)
      const running = (await this.d.host.service.state()) === 'running';
      if ((await this.waitHealthy(null, !running)) === 'ok') removeRunFile(this.rc, 'restore-in-progress');
      return;
    }
    if (journal.phase === 'staging') {
      const answer = await this.asker.ask({
        key: 'restore_unfinished',
        type: 'choice',
        text: 'A restore is unfinished. Continue it (you need the two backup files and the key) or abort it?',
        choices: [
          { value: 'continue', text: 'Continue the restore' },
          { value: 'abort', text: 'Abort the restore' },
        ],
      });
      if (answer === 'abort') {
        await this.hub(build, ['restore', '--abort', '--lock', this.token]);
        return;
      }
    }
    const db = await this.asker.ask({ key: 'restore_db_file', type: 'file', text: 'The backup data file (.sqlite.enc) of the unfinished restore' });
    const cfg = await this.asker.ask({ key: 'restore_config_file', type: 'file', text: 'The backup config file (.config.enc) of the unfinished restore' });
    const res = await this.hub(build, ['restore', db, cfg, '--lock', this.token, '--ask-dir', this.askDir]);
    // not finished → go on with this installation (A6f allows it in `finishing`), then `pos-hub restore` again (HA11-1)
    if (res.code !== 0) this.d.log({ level: 40, time: this.d.wallNow(), msg: 'restore_not_finished', code: res.code });
  }

  private async booted(build: string, journal: Journal): Promise<boolean> {
    const staged = typeof journal.staged_dir === 'string' ? (isAbsolute(journal.staged_dir) ? journal.staged_dir : join(this.d.home, journal.staged_dir)) : null;
    if (staged === null || typeof journal.id !== 'string') return false;
    const res = await this.hub(build, ['booted', staged, journal.id]);
    return res.code === 0 && lastJson(res.stdout)?.booted === true;
  }

  /** step 0: a `pre_migrate` journal without `going_back` (an unreadable upgrade.json, A6j) is continued as a go-back */
  private async goBackFromJournal(journal: Journal): Promise<Outcome> {
    const to = readCurrent(this.app);
    const old = this.pickOld(null, to);
    const name = inputName(journal);
    const file = name === null ? null : this.findByName(name);
    if (old === null || file === null) return { exit: 1, outcome: 'support', text: `${SUPPORT} (an unfinished go-back's restore${file === null ? ' whose file is not found' : ''})` };
    const state: UpgradeState = {
      ...(to === null ? {} : { to }),
      phase: 'going_back',
      old,
      file,
      force: journal.force === true,
      damaged: journal.damaged === true,
      started_at: this.d.wallNow(),
    };
    writeRunFile(this.rc, 'upgrade.json', state);
    if (journal.phase === 'aborting') return this.abortGoBackRestore(state);
    return this.fromH(state);
  }

  private async abortGoBackRestore(up: UpgradeState): Promise<Outcome> {
    const res = await this.hub(up.old!, ['restore', '--abort', '--from-installer', '--lock', this.token]);
    if (res.code !== 0) return { exit: 1, outcome: 'failed', text: "The go-back's restore could not be undone: run the installer again; if this repeats, call support" };
    return this.backToInstalling(up, "The go-back's restore was undone; the hub is started on the new build again. Run the installer again to choose again");
  }

  private async backToInstalling(up: UpgradeState, text: string): Promise<Outcome> {
    writeRunFile(this.rc, 'upgrade.json', installingOf(up));
    await this.d.host.service.start();
    return { exit: 1, outcome: 'go_back_failed', text };
  }

  // ---- steps 1–4 -----------------------------------------------------------------------------------------------
  private async step1(): Promise<Outcome | null> {
    const port = this.config().http_port;
    let waitedBoot = false;
    for (;;) {
      const h = await this.d.health(port);
      if (h !== null && h.status === 'setup') return null;
      if (h !== null && h.status === 'ready') {
        if (h.quiet === undefined || h.quiet.ok) return null;
        const answer = await this.asker.ask({
          key: 'not_quiet',
          type: 'choice',
          text: `The restaurant is working (${h.quiet.reason}, last activity ${h.quiet.idle_minutes} min ago). Install anyway?`,
          choices: YES_NO,
          default: 'no',
        });
        return answer === 'yes' ? null : { exit: 1, outcome: 'not_now', text: 'Not installed: nothing was changed' };
      }
      const boot = readRunFile(this.rc, 'boot.json');
      if (!waitedBoot && boot !== null && boot.step < 8 && this.d.pidExe(boot.pid).alive) {
        waitedBoot = true;
        this.d.write(`The hub is starting (step ${boot.step})\n`);
        const from = this.d.monoNow();
        while (this.d.monoNow() - from < BOOT_WAIT_MS) {
          await this.d.sleep(POLL_MS);
          const again = await this.d.health(port);
          if (again !== null && again.status !== 'booting') break;
        }
        continue;
      }
      const answer = await this.asker.ask({ key: 'not_answering', type: 'choice', text: 'The hub is not answering. Install anyway?', choices: YES_NO, default: 'yes' });
      return answer === 'yes' ? null : { exit: 1, outcome: 'not_now', text: 'Not installed: nothing was changed' };
    }
  }

  /** step 2's write, after the stop (HA7-10); "Install this" keeps the stored `from` (HA9-14) */
  private step2(prior: UpgradeState | null): void {
    const current = readCurrent(this.app);
    const state: UpgradeState =
      prior === null
        ? { ...(current === null ? {} : { from: current }), to: this.pkgVersion, phase: 'installing', started_at: this.d.wallNow() }
        : { ...installingOf(prior), to: this.pkgVersion };
    // BR-26 (R1-19): this attempt's step 3 time, for 5b's "did the new launcher start a child?"
    state.step3_at = this.d.wallNow();
    writeRunFile(this.rc, 'upgrade.json', state);
  }

  private async step3(): Promise<Outcome | null> {
    let why: string;
    try {
      await this.ops.install(this.pkgDir);
      this.cut('3-launcher');
      const code = await install(this.installCtx(), this.installArgs());
      if (code === 0) return null;
      why = `launcher install exited ${code}`;
    } catch (error) {
      why = (error as Error).message;
    }
    // HA18-6: the service again on current.json's build, upgrade.json removed
    removeRunFile(this.rc, 'upgrade.json');
    await this.d.host.service.start();
    return { exit: 1, outcome: 'install_failed', text: `The installation failed (${why}); the hub is started again on ${readCurrent(this.app) ?? 'its build'}` };
  }

  /** "Finish the upgrade to <to>" when `to` is not this package: start and check it as step 4 */
  private async finishOther(prior: UpgradeState): Promise<Outcome> {
    const to = prior.to;
    if (to === undefined || !isRunnable(this.app, to)) return { exit: 1, outcome: 'failed', text: `${to ?? 'The new build'} is not installed: run the installer again and choose Install` };
    if (!(await this.stopService())) return this.notStopped();;
    if ((await this.waitHealthy(to)) === 'ok') {
      removeRunFile(this.rc, 'upgrade.json');
      return { exit: 0, outcome: 'installed', text: `Installed ${to}` };
    }
    return this.goBack(true);
  }

  /** step 4 (and j, S8): start; 180 s from the new child (HA9-10), no new child in 5 min → fail (HA10-8) */
  private async waitHealthy(version: string | null, start = true): Promise<'ok' | 'not_ready' | 'no_child'> {
    const before = this.childSig();
    if (start) await this.d.host.service.start();
    const started = this.d.monoNow();
    // already running (S8 only): its child is the one to wait for
    let childAt: number | null = start ? null : started;
    let told = false;
    const port = this.config().http_port;
    for (;;) {
      if (childAt === null && this.childSig() !== before && this.childSig() !== null) childAt = this.d.monoNow();
      if (childAt === null) {
        if (!told) this.d.write("waiting for the PC's clock\n");
        told = true;
        if (this.d.monoNow() - started >= NO_CHILD_LIMIT_MS) return 'no_child';
      } else {
        const h = await this.d.health(port);
        if (h !== null && (h.status === 'ready' || h.status === 'setup') && (version === null || h.hub_version === version)) return 'ok';
        if (this.d.monoNow() - childAt >= READY_LIMIT_MS) return 'not_ready';
      }
      await this.d.sleep(POLL_MS);
    }
  }

  // ---- step 5 --------------------------------------------------------------------------------------------------
  private async goBack(ask: boolean): Promise<Outcome> {
    const up = this.upgradeJson();
    if (this.journal() !== null) {
      return { exit: 1, outcome: 'restore_open', text: 'A restore is still open: install another build, or run the restore again' };
    }
    const to = up?.to ?? readCurrent(this.app);
    // a
    if (ask) {
      const guess = this.pickOld(up, to);
      const ready = to !== null && existsSync(join(appDir(this.app), to, 'READY_ONCE'));
      const answer = await this.asker.ask({
        key: 'go_back',
        type: 'choice',
        text: `The new version did not start. Go back to ${guess ?? 'the previous version'}?`,
        choices: YES_NO,
        default: ready ? 'no' : 'yes',
      });
      if (answer !== 'yes') return { exit: 1, outcome: 'kept_new', text: `${to ?? 'The new build'} stays installed` };
    }
    // b
    if (!(await this.stopService())) return this.notStopped();;
    const child = readRunFile(this.rc, 'child.json');
    const startedAt = typeof up?.step3_at === 'number' ? up.step3_at : typeof up?.started_at === 'number' ? up.started_at : null;
    if (startedAt !== null && (child === null || child.started_at < startedAt)) await this.ops.restorePrev();
    // c
    const old = this.pickOld(up, to);
    if (old === null) return { exit: 1, outcome: 'support', text: 'Cannot go back: call support' };
    const oldManifest = runnableManifest(this.app, old)!;
    // d
    const dv = parseDbVersion(await this.hub(old, ['db-version']));
    if (dv === null) return { exit: 1, outcome: 'support', text: `${SUPPORT} (the data version could not be read)` };
    if (!dv.missing && (dv.unknown_event_versions ?? []).length > 0) return { exit: 1, outcome: 'support', text: `${SUPPORT} (the data holds event versions ${old} does not know)` };
    let file: string | null = null;
    let force = false;
    let damaged = false;
    if (dv.missing || dv.user_version! > oldManifest.migrations_count) {
      // e
      const cfg = this.config();
      const need = 2 * dbSize(cfg.data_dir) * 1.1;
      const free = this.d.freeBytes(this.d.home);
      if (free < need) {
        const gb = Math.max(0.1, Math.ceil(((need - free) / 1e9) * 10) / 10);
        return { exit: 1, outcome: 'no_space', text: `Not enough disk space to go back: free ${gb} GB, then run the installer again` };
      }
      const found = this.findPreMigrate(oldManifest.migrations_count, dv.missing && startedAt !== null ? startedAt : null, dv.missing);
      if (found === null) {
        return dv.missing
          ? { exit: 1, outcome: 'data_lost', text: 'The data file is lost: restore the last backup pair (pos-hub restore)' }
          : { exit: 1, outcome: 'support', text: `${SUPPORT} (no data file from before the upgrade)` };
      }
      if ((await this.hub(old, ['verify-backup', found.path])).code !== 0) return { exit: 1, outcome: 'support', text: `${SUPPORT} (the data file from before the upgrade did not verify)` };
      file = found.path;
      // f
      let unreadable = dv.missing;
      let note = '';
      if (!dv.missing) {
        const nd = lastJsonOf(await this.hub(old, ['newer-data', file]));
        if (nd === null || typeof nd.readable !== 'boolean') return { exit: 1, outcome: 'support', text: `${SUPPORT} (the current data could not be compared)` };
        if (!nd.readable) unreadable = true;
        else {
          const events = typeof nd.newer_events === 'number' ? nd.newer_events : 0;
          if (events > 0) {
            const last = typeof nd.last_at === 'number' ? new Date(nd.last_at).toISOString() : '?';
            const answer = await this.asker.ask({
              key: 'newer_data',
              type: 'choice',
              text: `Data written since ${new Date(found.mtime).toISOString()} (${events} events, last at ${last}) will not be in the restored hub; it stays in the old data folder. Go back anyway?`,
              choices: YES_NO,
              default: 'no',
            });
            if (answer !== 'yes') return this.declined(to);
            force = true;
          }
          if (nd.held === true) note = ' The restored hub stays held until the manager confirms the receipt numbers.';
        }
      }
      if (unreadable) {
        const answer = await this.asker.ask({
          key: 'damaged',
          type: 'text',
          text: `The current data cannot be read; the restored hub will be held until the manager confirms the receipt numbers. The data file to go back to is from ${new Date(found.mtime).toISOString()}. Go back anyway? Type DAMAGED to go back.`,
          default: '',
        });
        if (answer.trim() !== 'DAMAGED') return this.declined(to);
        damaged = true;
      }
      if (note.length > 0) this.notes.push(note.trim());
    }
    // g
    if (this.journal() !== null) return { exit: 1, outcome: 'restore_open', text: 'A restore is still open: install another build, or run the restore again' };
    const state: UpgradeState = { ...(up ?? (to === null ? {} : { to })), phase: 'going_back', old, file, force, damaged };
    delete state.h_failures;
    if (state.started_at === undefined) state.started_at = this.d.wallNow();
    writeRunFile(this.rc, 'upgrade.json', state);
    this.cut('g');
    return this.fromH(state);
  }

  /** f's No: nothing changed; the service again on the new build */
  private async declined(to: string | null): Promise<Outcome> {
    await this.d.host.service.start();
    return { exit: 1, outcome: 'kept_new', text: `Not gone back: nothing changed. The hub is started again on ${to ?? 'the new build'}, which may not run` };
  }

  /** h–j; also step 0's continue of an unfinished go-back */
  private async fromH(up: UpgradeState): Promise<Outcome> {
    const old = up.old;
    if (old === undefined || !isRunnable(this.app, old)) return { exit: 1, outcome: 'support', text: 'Cannot go back: the old build is not installed; call support' };
    const file = typeof up.file === 'string' ? up.file : null;
    if (file !== null) {
      const res = await this.hub(old, [
        'restore',
        '--pre-migrate',
        file,
        ...(up.force === true ? ['--force'] : []),
        ...(up.damaged === true ? ['--damaged-confirmed'] : []),
        '--no-start',
        '--lock',
        this.token,
        '--ask-dir',
        this.askDir,
      ]);
      this.cut('h');
      if (res.code !== 0) {
        const journal = this.journal();
        if (journal === null || journal.phase === 'staging' || journal.phase === 'aborting' || journal.phase === 'done') {
          if (journal !== null && journal.phase !== 'done') {
            const ab = await this.hub(old, ['restore', '--abort', '--from-installer', '--lock', this.token]);
            this.cut('h-abort');
            if (ab.code !== 0) return { exit: 1, outcome: 'failed', text: "The go-back's restore could not be undone: run the installer again; if this repeats, call support" };
          } else if (journal !== null) removeRunFile(this.rc, 'restore-in-progress');
          return this.backToInstalling(up, `The go-back's restore failed before it switched (exit ${res.code}); the hub is started on the new build again. Run the installer again to choose again`);
        }
        const failures = (typeof up.h_failures === 'number' ? up.h_failures : 0) + 1;
        writeRunFile(this.rc, 'upgrade.json', { ...up, h_failures: failures });
        return {
          exit: 1,
          outcome: 'go_back_unfinished',
          text: failures >= 2 ? 'The go-back failed again after it switched: call support' : 'The go-back did not finish: run the installer again; if this repeats, call support',
        };
      }
    }
    // i
    const code = await activate(this.installCtx(), [old, '--reason', 'install_failed', '--lock', this.token]);
    if (code !== 0) return { exit: 1, outcome: 'failed', text: 'The go-back could not activate the old build: run the installer again' };
    this.cut('i');
    // j
    removeRunFile(this.rc, 'upgrade.json');
    this.cut('j');
    if ((await this.waitHealthy(old)) === 'ok') return { exit: 0, outcome: 'went_back', text: `Went back to ${old}` };
    return { exit: 1, outcome: 'support', text: `Went back to ${old}, but it did not start: call support` };
  }

  // ---- helpers -------------------------------------------------------------------------------------------------
  private cut(step: string): void {
    this.d.afterStep?.(step);
  }

  private upgradeJson(): UpgradeState | null {
    return readRunFile(this.rc, 'upgrade.json');
  }

  private journal(): Journal | null {
    return readRunFile(this.rc, 'restore-in-progress');
  }

  private childSig(): string | null {
    const c = readRunFile(this.rc, 'child.json');
    return c === null ? null : `${c.pid}:${c.started_at}:${c.version}`;
  }

  private config(): { http_port: number; data_dir: string; backup_dir: string } {
    let cfg: Record<string, unknown> = {};
    try {
      const v: unknown = JSON.parse(readFileSync(this.d.configPath, 'utf8'));
      if (typeof v === 'object' && v !== null) cfg = v as Record<string, unknown>;
    } catch {
      // unreadable: the defaults (A9)
    }
    return {
      http_port: typeof cfg.http_port === 'number' ? cfg.http_port : 3000,
      data_dir: typeof cfg.data_dir === 'string' ? cfg.data_dir : join(this.d.home, 'data'),
      backup_dir: typeof cfg.backup_dir === 'string' ? cfg.backup_dir : join(this.d.home, 'backups'),
    };
  }

  /** step c */
  private pickOld(up: UpgradeState | null, to: string | null): string | null {
    const from = up?.from;
    if (from !== undefined && from !== to && isRunnable(this.app, from) && !isRejected(this.app, from)) return from;
    return candidates(this.app).find((c) => c.version !== to)?.version ?? null;
  }

  /** step e: the newest `pre-migrate-<from>-*.sqlite.enc` with from ≤ the old build's migrations, across backup_dir and data_dir */
  private findPreMigrate(maxFrom: number, after: number | null, requireAfter: boolean): { path: string; mtime: number } | null {
    const cfg = this.config();
    let best: { path: string; mtime: number } | null = null;
    for (const dir of [cfg.backup_dir, cfg.data_dir]) {
      let names: string[];
      try {
        names = readdirSync(dir);
      } catch {
        continue;
      }
      for (const name of names) {
        const m = /^pre-migrate-(\d+)-\d+\.sqlite\.enc$/.exec(name);
        if (m === null || Number(m[1]) > maxFrom) continue;
        const path = join(dir, name);
        const mtime = statSync(path).mtimeMs;
        if (requireAfter && (after === null || mtime <= after)) continue;
        if (best === null || mtime > best.mtime) best = { path, mtime };
      }
    }
    return best;
  }

  private findByName(name: string): string | null {
    const cfg = this.config();
    if (isAbsolute(name) && existsSync(name)) return name;
    for (const dir of [cfg.backup_dir, cfg.data_dir]) if (existsSync(join(dir, name))) return join(dir, name);
    return null;
  }

  /**
   * BR-26 (I-3 step 2's "else abort, nothing changed"): the stop was already asked, so wait for it to end (the
   * launcher kills its child 30 s after the stop at the latest), then start the service again. BR-38: that wait is
   * at most 5 min, then "call support" (nothing started, nothing changed); a throwing `state()` is a "not yet".
   */
  private async notStopped(): Promise<Outcome> {
    this.d.write('The hub did not stop within 60 s: waiting for it to stop, then starting it again\n');
    this.d.log({ level: 40, time: this.d.wallNow(), msg: 'upgrade_stop_timeout' });
    const from = this.d.monoNow();
    for (;;) {
      const state = await this.serviceState();
      if (state === 'stopped' || state === 'missing') break;
      if (state === 'running') break; // never stopped (the request was refused): it runs already
      if (this.d.monoNow() - from >= STOP_END_LIMIT_MS) {
        this.d.log({ level: 50, time: this.d.wallNow(), msg: 'upgrade_stop_stuck', state });
        return { exit: 1, outcome: 'not_stopped', text: 'The hub did not stop: call support' };
      }
      await this.d.sleep(POLL_MS);
    }
    if ((await this.serviceState()) !== 'running') await this.d.host.service.start();
    return { exit: 1, outcome: 'not_stopped', text: 'The hub did not stop within 60 s: nothing changed; the hub runs again' };
  }

  /** BR-38: `service.state()` that throws (Get-Service / systemctl failed) reads as `null` = not known yet */
  private async serviceState(): Promise<string | null> {
    try {
      return await this.d.host.service.state();
    } catch (error) {
      this.d.log({ level: 40, time: this.d.wallNow(), msg: 'service_state_failed', err: (error as Error).message });
      return null;
    }
  }

  /** step 2 / 5b: SERVICE_STOPPED and the PIDs of child.json / launcher.json gone (a reused PID is ignored), 60 s */
  private async stopService(): Promise<boolean> {
    try {
      await this.d.host.service.stop();
    } catch (error) {
      this.d.log({ level: 40, time: this.d.wallNow(), msg: 'service_stop_failed', err: (error as Error).message });
    }
    const from = this.d.monoNow();
    for (;;) {
      const state = await this.serviceState();
      const pids = [readRunFile(this.rc, 'child.json')?.pid, readRunFile(this.rc, 'launcher.json')?.pid].filter((p): p is number => typeof p === 'number');
      const running = pids.some((pid) => {
        const p = this.d.pidExe(pid);
        return p.alive && (isHubExe(this.d.os, appDir(this.app), p.exe) || (p.exe !== null && isLauncherExe(this.d.os, this.d.launcherDir, p.exe)));
      });
      if ((state === 'stopped' || state === 'missing') && !running) return true;
      if (this.d.monoNow() - from >= STOP_WAIT_MS) return false;
      await this.d.sleep(POLL_MS);
    }
  }

  private installCtx(): InstallCtx {
    return {
      ...this.app,
      host: this.d.host,
      configPath: this.d.configPath,
      launcherVersion: this.d.launcherVersion,
      pid: this.d.pid,
      newToken: this.d.newToken,
      write: this.d.write,
      // BR-5: the copy is synchronous, so it pulses launcher-alive itself (this process holds the lock)
      alive: () => this.asker.pulse(),
      ...(this.d.copyFile === undefined ? {} : { copyFile: this.d.copyFile }),
    };
  }

  private installArgs(): string[] {
    return [this.pkgDir, '--lock', this.token, ...(this.allowTest ? ['--allow-test'] : [])];
  }

  private writeApp(version: string, name: string, body: unknown): void {
    writeFileAtomic(join(appDir(this.app), version, name), JSON.stringify(body), undefined, this.d.host);
  }
}

/** back to `installing`: the go-back's fields dropped */
function installingOf(up: UpgradeState): UpgradeState {
  const rest: UpgradeState = { ...up, phase: 'installing' };
  for (const k of ['old', 'file', 'force', 'damaged', 'h_failures']) delete rest[k];
  return rest;
}

/** A6a step 2: `exe` lies in the launcher's folder (or its `.prev`); also S2 of a restore (10 v0.22 BR-25) */
export function isLauncherExe(os: HostOs, launcherDir: string, exe: string): boolean {
  const norm = (p: string): string => (os === 'win32' ? p.toLowerCase() : p);
  const sep = os === 'win32' ? '\\' : '/';
  return [launcherDir, `${launcherDir}.prev`].some((dir) => norm(exe).startsWith(norm(dir) + sep));
}

function dbSize(dataDir: string): number {
  let total = 0;
  for (const name of ['hub.sqlite', 'hub.sqlite-wal']) {
    try {
      total += statSync(join(dataDir, name)).size;
    } catch {
      // absent
    }
  }
  return total;
}

function lastJsonOf(res: HubResult): Record<string, unknown> | null {
  return res.code === 0 ? lastJson(res.stdout) : null;
}

/** `db-version`'s JSON: `{ missing: true }` or `{ missing: false, user_version, unknown_event_versions }` */
function parseDbVersion(res: HubResult): DbVersion | null {
  const v = lastJsonOf(res);
  if (v === null || typeof v.missing !== 'boolean') return null;
  if (v.missing) return { missing: true };
  if (typeof v.user_version !== 'number' || !Number.isSafeInteger(v.user_version) || !Array.isArray(v.unknown_event_versions)) return null;
  return { missing: false, user_version: v.user_version, unknown_event_versions: v.unknown_event_versions as DbVersion['unknown_event_versions'] };
}

/** the journal's file name: `inputs` = [{ name, sha256 }] or [[name, sha256]] (A24-J) */
function inputName(journal: Journal): string | null {
  const inputs = journal.inputs;
  if (!Array.isArray(inputs) || inputs.length === 0) return null;
  const first: unknown = inputs[0];
  if (Array.isArray(first) && typeof first[0] === 'string') return first[0];
  if (typeof first === 'object' && first !== null && typeof (first as { name?: unknown }).name === 'string') return (first as { name: string }).name;
  return null;
}
