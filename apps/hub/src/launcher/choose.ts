/// <reference types="node" />
import { readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { writeFileAtomic } from '../config/write.js';
import type { Host, HostOs } from '../host/types.js';
import { readRunFile, type Log, type RunCtx } from './runfiles.js';

// 10 §3.2 A6b (which build runs), A6g (DB ahead), A6e (folder cleanup) with A6i's re-read before every delete.
// `app/current.json` = { version }; in each `app/<v>/`: `COMMITTED` = { at, seq }, optional `REJECTED` = { at, reason }.
// Runnable = folder, `manifest.json` parses with `os` = this OS, every listed file exists with its size.
// Candidate = runnable, COMMITTED, not REJECTED. Rule 1 (P2 update) is not part of Part P.

export interface AppCtx {
  home: string;
  os: HostOs;
  host: Pick<Host, 'fsyncDir' | 'secureFile'>;
  now: () => number;
  log: Log;
  sleep?: (ms: number) => void;
  /** A6i: a folder `config.data_dir` names is never deleted */
  configPath?: string;
  /** called right before each folder delete's re-read (tests race the pointers here) */
  beforeDelete?: (name: string) => void;
}

export interface Manifest {
  version: string;
  build: number;
  commit: string;
  os: HostOs;
  built_at: string;
  launcher_min: string;
  migrations_count: number;
  test: boolean;
  files: Record<string, { size: number; sha256: string }>;
  [key: string]: unknown;
}

export interface Candidate {
  version: string;
  seq: number;
  manifest: Manifest;
}

export const appDir = (ctx: Pick<AppCtx, 'home'>): string => join(ctx.home, 'app');
export const runCtx = (ctx: AppCtx): RunCtx => ({ runDir: join(ctx.home, 'run'), host: ctx.host, now: ctx.now, log: ctx.log, sleep: ctx.sleep });
/** A7: the build's own Node binary */
export const nodeRel = (os: HostOs): string => (os === 'win32' ? 'pos-hub.exe' : 'bin/node');

const SUFFIXES = ['.partial', '.bad'];
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function readJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return undefined;
  }
}

/** A7a; null when missing, empty, unparseable or without the fields the launcher uses (a damaged folder) */
export function parseManifest(value: unknown): Manifest | null {
  if (!isObj(value)) return null;
  const files = value.files;
  if (typeof value.version !== 'string' || typeof value.commit !== 'string' || (value.os !== 'linux' && value.os !== 'win32')) return null;
  if (typeof value.migrations_count !== 'number' || typeof value.launcher_min !== 'string' || typeof value.build !== 'number') return null;
  if (!isObj(files) || Object.keys(files).length === 0) return null;
  for (const entry of Object.values(files)) {
    if (!isObj(entry) || typeof entry.size !== 'number' || typeof entry.sha256 !== 'string') return null;
  }
  return value as Manifest;
}

export function readManifest(dir: string): Manifest | null {
  return parseManifest(readJson(join(dir, 'manifest.json')));
}

/** A6b: runnable; the manifest when it is */
export function runnableManifest(ctx: Pick<AppCtx, 'home' | 'os'>, version: string): Manifest | null {
  const dir = join(appDir(ctx), version);
  const manifest = readManifest(dir);
  if (manifest === null || manifest.os !== ctx.os) return null;
  for (const [rel, { size }] of Object.entries(manifest.files)) {
    try {
      const st = statSync(join(dir, rel));
      if (!st.isFile() || st.size !== size) return null;
    } catch {
      return null;
    }
  }
  return manifest;
}

export const isRunnable = (ctx: Pick<AppCtx, 'home' | 'os'>, version: string): boolean => runnableManifest(ctx, version) !== null;

export function readCommitted(ctx: Pick<AppCtx, 'home'>, version: string): { at: number; seq: number } | null {
  const v = readJson(join(appDir(ctx), version, 'COMMITTED'));
  return isObj(v) && typeof v.seq === 'number' && Number.isSafeInteger(v.seq) && typeof v.at === 'number' ? { at: v.at, seq: v.seq } : null;
}

/** a `REJECTED` file that exists rejects the build, readable or not */
export function isRejected(ctx: Pick<AppCtx, 'home'>, version: string): boolean {
  try {
    statSync(join(appDir(ctx), version, 'REJECTED'));
    return true;
  } catch {
    return false;
  }
}

/** the version folders in `app/` (no `.partial` / `.bad`, no files) */
export function listVersions(ctx: Pick<AppCtx, 'home'>): string[] {
  let entries;
  try {
    entries = readdirSync(appDir(ctx), { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((e) => e.isDirectory() && !SUFFIXES.some((s) => e.name.endsWith(s)))
    .map((e) => e.name)
    .sort();
}

/** A6b candidates, highest `COMMITTED.seq` first */
export function candidates(ctx: Pick<AppCtx, 'home' | 'os'>): Candidate[] {
  const out: Candidate[] = [];
  for (const version of listVersions(ctx)) {
    const committed = readCommitted(ctx, version);
    if (committed === null || isRejected(ctx, version)) continue;
    const manifest = runnableManifest(ctx, version);
    if (manifest !== null) out.push({ version, seq: committed.seq, manifest });
  }
  return out.sort((a, b) => b.seq - a.seq);
}

/** `seq` = 1 + the highest existing (A6b) */
export function nextSeq(ctx: Pick<AppCtx, 'home'>): number {
  let max = 0;
  for (const version of listVersions(ctx)) max = Math.max(max, readCommitted(ctx, version)?.seq ?? 0);
  return max + 1;
}

export function readCurrent(ctx: Pick<AppCtx, 'home'>): string | null {
  const v = readJson(join(appDir(ctx), 'current.json'));
  return isObj(v) && typeof v.version === 'string' && v.version.length > 0 ? v.version : null;
}

/** A9a's write of `app/current.json` */
export function writeCurrent(ctx: AppCtx, version: string): void {
  writeFileAtomic(join(appDir(ctx), 'current.json'), JSON.stringify({ version }), undefined, ctx.host, ctx.sleep);
}

/**
 * A6b rules 2–4; rule 3 logs `current_json_fallback` and rewrites `current.json` (not with `rewrite: false`: the
 * operator command, A6h, only picks); rule 4 logs `no_runnable_build`
 */
export function chooseBuild(ctx: AppCtx, o: { rewrite?: boolean } = {}): { version: string } | null {
  const current = readCurrent(ctx);
  if (current !== null && isRunnable(ctx, current)) return { version: current };
  const best = candidates(ctx)[0];
  if (best === undefined) {
    ctx.log({ level: 50, time: ctx.now(), msg: 'no_runnable_build' });
    return null;
  }
  ctx.log({ level: 50, time: ctx.now(), msg: 'current_json_fallback', chosen: best.version, current });
  if (o.rewrite !== false) writeCurrent(ctx, best.version);
  return { version: best.version };
}

/** A6g: the candidate with the highest seq whose `migrations_count` ≥ `user_version`; the build that exited 4 is left out */
export function dbAheadChoice(ctx: Pick<AppCtx, 'home' | 'os'>, userVersion: number, exited: string): string | null {
  return candidates(ctx).find((c) => c.version !== exited && c.manifest.migrations_count >= userVersion)?.version ?? null;
}

/** the folders A6e / A6i protect now, read fresh */
function protectedNow(ctx: AppCtx): Set<string> {
  const keep = new Set<string>();
  const current = readCurrent(ctx);
  if (current !== null) keep.add(current);
  const upgrade = readRunFile(runCtx(ctx), 'upgrade.json');
  for (const v of [upgrade?.from, upgrade?.to, upgrade?.old]) if (typeof v === 'string') keep.add(v);
  if (ctx.configPath !== undefined) {
    const cfg = readJson(ctx.configPath);
    if (isObj(cfg) && typeof cfg.data_dir === 'string') keep.add(resolve(cfg.data_dir));
  }
  return keep;
}

/**
 * A6e: delete an `app/<v>/` only if not named by `current.json` or `upgrade.json` (from / to / old, any phase), not
 * among the 2 highest-seq candidates; a REJECTED folder only once 2 newer candidates exist; stray `.partial` / `.bad`
 * folders go. Every delete re-reads the pointers (A6i) and never removes the folder `config.data_dir` names.
 */
export function cleanupApps(ctx: AppCtx): string[] {
  const all = candidates(ctx);
  const top = new Set(all.slice(0, 2).map((c) => c.version));
  const deleted: string[] = [];
  let entries;
  try {
    entries = readdirSync(appDir(ctx), { withFileTypes: true });
  } catch {
    return deleted;
  }
  for (const e of entries.filter((x) => x.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
    const name = e.name;
    const stray = SUFFIXES.some((s) => name.endsWith(s));
    if (!stray) {
      if (top.has(name)) continue;
      if (isRejected(ctx, name)) {
        const seq = readCommitted(ctx, name)?.seq ?? 0;
        if (all.filter((c) => c.seq > seq).length < 2) continue;
      }
    }
    ctx.beforeDelete?.(name);
    const keep = protectedNow(ctx);
    const path = join(appDir(ctx), name);
    if (keep.has(name) || keep.has(resolve(path))) continue;
    rmSync(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 1_000 });
    ctx.log({ level: 30, time: ctx.now(), msg: 'app_folder_deleted', name });
    deleted.push(name);
  }
  return deleted;
}
