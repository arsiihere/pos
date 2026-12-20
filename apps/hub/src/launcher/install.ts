/// <reference types="node" />
import { createHash } from 'node:crypto';
import { chmodSync, closeSync, copyFileSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { writeFileAtomic } from '../config/write.js';
import type { Host } from '../host/types.js';
import {
  appDir,
  cleanupApps,
  isRejected,
  listVersions,
  nodeRel,
  readCommitted,
  readCurrent,
  readManifest,
  runCtx,
  writeCurrent,
  type AppCtx,
  type Manifest,
} from './choose.js';
import { seedConfig } from './config.js';
import { takeOperatorLock, type ParentWatch } from './lock.js';
import { readRunFile } from './runfiles.js';

// 10 §3.2 A6f `launcher install <package dir> [--seed <json>] [--allow-test] [--lock <token>]` — the only code that
// writes app folders and pointers. Idempotent: a run after a cut at any step ends in the same state.
//   (lock) A6i: the operator lock before anything else, or the holder's token (`--lock`).
//   1. refuse (exit 2): a restore journal in any phase but `switched` / `finishing` (with the installer's token during
//      `going_back`: the repair of the `old` build, any phase); dev build 0; a test package without --allow-test;
//      `launcher_min` above this launcher (A6d); another OS; `app/<v>/` with a readable manifest and another commit.
//   2. --seed: config.json if missing (A9, A9a).
//   3. delete `app/<v>.bad/` and `.partial/`; this version present (or a damaged folder of it): passes the full size +
//      SHA-256 check → keep (step 5); not current → delete; current → rename `<v>.bad`. COMMITTED / REJECTED /
//      READY_ONCE describe the version, not its files: they are carried into the new copy.
//   4. copy into `app/<v>.partial/` (busy files retried 10 s), fsync, check size + SHA-256, rename (retried 10 s).
//   5. remove REJECTED; COMMITTED with a new seq (kept when it already is the highest: the same end state on a re-run);
//      current.json (A6i: the pointers re-read right before). The repair of `old` during a go-back stops after step 4
//      (files only: current.json stays until I-3 step i).
//   6. host.flushVolume(); 7. cleanup (A6e). Exit 0 ok; 2 refused; 1 failed (nothing points at a new folder).
//   BR-5: under `launcher upgrade` (the lock holder, an ask folder) `alive` is called between files in steps 3–4 and in
//   every busy-file retry wait, so `launcher-alive` keeps changing while the copy blocks the event loop (HA18-6).

export interface InstallCtx extends AppCtx {
  host: Pick<Host, 'fsyncDir' | 'secureFile' | 'lock' | 'flushVolume'>;
  configPath: string;
  /** this launcher's version (A6d) */
  launcherVersion: string;
  pid: number;
  newToken: () => string;
  /** a line for the person */
  write: (text: string) => void;
  /** A6i (HA18-5): set when the lock was passed in; checked before every change */
  parent?: ParentWatch;
  /** called after each step (tests cut here) */
  afterStep?: (step: string) => void;
  /** BR-5: `launcher upgrade`'s `launcher-alive` pulse (only when it runs under upgrade with an ask folder) */
  alive?: () => void;
  /** one file of step 4 (default copyFileSync; tests: a slow disk) */
  copyFile?: (from: string, to: string) => void;
}

const MARKERS = ['COMMITTED', 'REJECTED', 'READY_ONCE'];
const RETRY_CODES = new Set(['EPERM', 'EACCES', 'EBUSY']);
const RETRY_STEP_MS = 100;
const RETRY_LIMIT_MS = 10_000;

class Refused extends Error {}
class Failed extends Error {}

const sleepSync = (ms: number): void => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
};

/** A9a / A6f: EPERM / EACCES / EBUSY (antivirus) retried every 100 ms for up to 10 s */
export function retryBusy<T>(ctx: Pick<AppCtx, 'sleep'>, fn: () => T): T {
  const sleep = ctx.sleep ?? sleepSync;
  for (let waited = 0; ; waited += RETRY_STEP_MS) {
    try {
      return fn();
    } catch (error) {
      if (!RETRY_CODES.has(String((error as { code?: unknown }).code)) || waited >= RETRY_LIMIT_MS) throw error;
      sleep(RETRY_STEP_MS);
    }
  }
}

/** x.y.z numeric compare */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i += 1) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

const sha256 = (path: string): string => createHash('sha256').update(readFileSync(path)).digest('hex');

/** the full size + SHA-256 check of a folder against a manifest; `each` before every file (BR-5) */
export function verifyFolder(dir: string, manifest: Manifest, each?: () => void): boolean {
  for (const [rel, { size, sha256: want }] of Object.entries(manifest.files)) {
    each?.();
    const path = join(dir, rel);
    try {
      if (statSync(path).size !== size || sha256(path) !== want) return false;
    } catch {
      return false;
    }
  }
  return true;
}

function fsyncFile(path: string): void {
  const fd = openSync(path, 'r+');
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

function readMarkers(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of MARKERS) {
    try {
      out[name] = readFileSync(join(dir, name), 'utf8');
    } catch {
      // absent
    }
  }
  return out;
}

export async function install(ctx: InstallCtx, args: readonly string[]): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: { seed: { type: 'string' }, 'allow-test': { type: 'boolean', default: false }, lock: { type: 'string' } },
    });
  } catch (error) {
    ctx.write(`install: ${(error as Error).message}\n`);
    return 2;
  }
  const [pkgDir, ...extra] = parsed.positionals;
  if (pkgDir === undefined || extra.length > 0) {
    ctx.write('usage: launcher install <package dir> [--seed <json>] [--allow-test] [--lock <token>]\n');
    return 2;
  }
  const lock = await takeOperatorLock(
    { runDir: join(ctx.home, 'run'), host: ctx.host, now: ctx.now, log: ctx.log, pid: ctx.pid, newToken: ctx.newToken, sleep: ctx.sleep },
    { kind: 'install', command: `launcher install ${pkgDir}`, token: parsed.values.lock },
  );
  if (!lock.ok) {
    ctx.write(`OPERATOR_BUSY: ${lock.message}\n`);
    return 2;
  }
  try {
    return await installLocked(ctx, pkgDir, parsed.values.seed, parsed.values['allow-test'], lock.passed);
  } catch (error) {
    if (error instanceof Refused) {
      ctx.write(`install refused: ${error.message}\n`);
      ctx.log({ level: 40, time: ctx.now(), msg: 'install_refused', reason: error.message });
      return 2;
    }
    if (error instanceof Failed) {
      ctx.write(`install failed: ${error.message}\n`);
      ctx.log({ level: 50, time: ctx.now(), msg: 'install_failed', reason: error.message });
      return 1;
    }
    throw error;
  } finally {
    lock.release();
  }
}

async function installLocked(ctx: InstallCtx, pkgDir: string, seed: string | undefined, allowTest: boolean, passed: boolean): Promise<number> {
  const step = (name: string): void => ctx.afterStep?.(name);
  const change = (): void => ctx.parent?.check();
  const alive = ctx.alive;
  // BR-5: a busy-file wait (up to 10 s) pulses between its 100 ms steps
  const waits: Pick<AppCtx, 'sleep'> = alive === undefined ? ctx : { sleep: (ms) => { (ctx.sleep ?? sleepSync)(ms); alive(); } };
  const copyFile = ctx.copyFile ?? ((from: string, to: string) => copyFileSync(from, to));
  const run = runCtx(ctx);

  // 1. refusals
  const manifest = readManifest(pkgDir);
  if (manifest === null) throw new Refused(`${pkgDir} has no readable manifest.json`);
  const v = manifest.version;
  if (manifest.build < 1 || v === '0.0.0') throw new Refused(`${v} is a development build`);
  if (manifest.test && !allowTest) throw new Refused(`${v} is a test package (--allow-test)`);
  if (manifest.os !== ctx.os) throw new Refused(`${v} is a ${manifest.os} package`);
  if (compareVersions(manifest.launcher_min, ctx.launcherVersion) > 0)
    throw new Refused(`this package needs launcher ${manifest.launcher_min} or newer (this launcher: ${ctx.launcherVersion})`);
  const upgrade = readRunFile(run, 'upgrade.json');
  const repairOld = passed && upgrade?.phase === 'going_back' && upgrade.old === v;
  const journalGuard = (): void => {
    if (repairOld) return;
    const journal = readRunFile(run, 'restore-in-progress');
    if (journal !== null && journal.phase !== 'switched' && journal.phase !== 'finishing')
      throw new Refused(`a restore is unfinished (phase ${journal.phase}): finish it or run it with --abort first`);
  };
  journalGuard();
  const target = join(appDir(ctx), v);
  const existing = readManifest(target);
  if (existing !== null && existing.commit !== manifest.commit)
    throw new Refused(`app/${v} holds another build of ${v} (commit ${existing.commit.slice(0, 12)})`);
  let seedInput: Record<string, unknown> | undefined;
  if (seed !== undefined) {
    let value: unknown;
    try {
      value = JSON.parse(seed);
    } catch {
      value = undefined;
    }
    if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Refused('--seed needs a JSON object');
    seedInput = value as Record<string, unknown>;
  }
  step('refused');

  // 2. seed
  if (seedInput !== undefined) {
    change();
    try {
      seedConfig({ home: ctx.home, configPath: ctx.configPath, host: ctx.host, now: ctx.now, log: ctx.log, write: ctx.write, sleep: ctx.sleep }, seedInput, String(manifest.min_client_version ?? '1.0.0'));
    } catch (error) {
      throw new Refused((error as Error).message);
    }
  }
  step('seeded');

  // 3. leftovers, the folder present
  change();
  mkdirSync(appDir(ctx), { recursive: true });
  retryBusy(ctx, () => rmSync(`${target}.bad`, { recursive: true, force: true }));
  retryBusy(ctx, () => rmSync(`${target}.partial`, { recursive: true, force: true }));
  let markers: Record<string, string> = {};
  let keep = false;
  if (existsSync(target)) {
    if (existing !== null && verifyFolder(target, manifest, alive)) keep = true;
    else {
      markers = readMarkers(target);
      if (readCurrent(ctx) !== v) retryBusy(ctx, () => rmSync(target, { recursive: true, force: true }));
      else retryBusy(ctx, () => renameSync(target, `${target}.bad`));
      ctx.log({ level: 40, time: ctx.now(), msg: 'app_folder_damaged', version: v });
    }
  }
  step('prepared');

  // 4. copy, verify, rename
  if (!keep) {
    const partial = `${target}.partial`;
    const files = [...Object.keys(manifest.files), 'manifest.json'];
    let first = true;
    for (const rel of files) {
      change();
      const to = join(partial, rel);
      mkdirSync(dirname(to), { recursive: true });
      retryBusy(waits, () => copyFile(join(pkgDir, rel), to));
      fsyncFile(to);
      alive?.();
      if (first) step('copying');
      first = false;
    }
    if (!verifyFolder(partial, manifest, alive)) {
      rmSync(partial, { recursive: true, force: true });
      throw new Failed(`the package's files do not match its manifest (${pkgDir})`);
    }
    for (const [name, text] of Object.entries(markers)) {
      writeFileSync(join(partial, name), text);
      fsyncFile(join(partial, name));
    }
    ctx.host.fsyncDir(partial);
    change();
    retryBusy(ctx, () => renameSync(partial, target));
    ctx.host.fsyncDir(appDir(ctx));
  }
  step('copied');

  if (repairOld) {
    await ctx.host.flushVolume(appDir(ctx));
    ctx.log({ level: 30, time: ctx.now(), msg: 'install_repaired_old', version: v });
    return 0;
  }

  // 5. REJECTED, COMMITTED, current.json
  change();
  const write = (name: string, body: unknown): void => writeFileAtomic(join(target, name), JSON.stringify(body), undefined, ctx.host, ctx.sleep);
  const rejected = isRejected(ctx, v);
  if (rejected) retryBusy(ctx, () => rmSync(join(target, 'REJECTED'), { force: true }));
  const committed = readCommitted(ctx, v);
  const highest = Math.max(0, ...listVersions(ctx).map((x) => readCommitted(ctx, x)?.seq ?? 0));
  if (committed === null || rejected || committed.seq < highest || listVersions(ctx).filter((x) => readCommitted(ctx, x)?.seq === committed.seq).length > 1)
    write('COMMITTED', { at: ctx.now(), seq: highest + 1 });
  step('committed');
  change();
  journalGuard(); // A6i: the pointers re-read right before the current.json write
  if (readCurrent(ctx) !== v) writeCurrent(ctx, v);
  step('current');

  // 6. flush, 7. cleanup
  await ctx.host.flushVolume(appDir(ctx));
  step('flushed');
  change();
  cleanupApps({ ...ctx, configPath: ctx.configPath });
  step('cleaned');
  ctx.log({ level: 30, time: ctx.now(), msg: 'install_done', version: v });
  ctx.write(`installed ${v}\n`);
  return 0;
}

/**
 * A6d: install the package's launcher (`launcher/launcher.mjs` + the package's Node binary, named `node` on Linux and
 * `pos-hub-launcher.exe` on Windows, §3.3) into `launcherDir`. The installed launcher is kept as `<launcherDir>.prev`
 * (one generation) only when it differs from the package's (HA17-10); the same launcher again changes nothing.
 */
export function installLauncher(ctx: Pick<AppCtx, 'os' | 'host' | 'sleep' | 'log' | 'now'>, pkgDir: string, launcherDir: string): 'same' | 'installed' {
  const node = ctx.os === 'win32' ? 'pos-hub-launcher.exe' : 'node';
  const sources: Array<[string, string]> = [
    [join(pkgDir, 'launcher', 'launcher.mjs'), 'launcher.mjs'],
    [join(pkgDir, nodeRel(ctx.os)), node],
  ];
  for (const [from] of sources) if (!existsSync(from)) throw new Error(`the package has no ${from}`);
  const same = sources.every(([from, name]) => {
    const to = join(launcherDir, name);
    return existsSync(to) && sha256(to) === sha256(from);
  });
  if (same) return 'same';
  const partial = `${launcherDir}.partial`;
  rmSync(partial, { recursive: true, force: true });
  mkdirSync(partial, { recursive: true });
  for (const [from, name] of sources) {
    retryBusy(ctx, () => copyFileSync(from, join(partial, name)));
    fsyncFile(join(partial, name));
  }
  chmodSync(join(partial, node), 0o755);
  const prev = `${launcherDir}.prev`;
  if (existsSync(launcherDir)) {
    retryBusy(ctx, () => rmSync(prev, { recursive: true, force: true }));
    retryBusy(ctx, () => renameSync(launcherDir, prev));
  }
  retryBusy(ctx, () => renameSync(partial, launcherDir));
  ctx.host.fsyncDir(dirname(launcherDir));
  ctx.log({ level: 30, time: ctx.now(), msg: 'launcher_installed', dir: launcherDir });
  return 'installed';
}
