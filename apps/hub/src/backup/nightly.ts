/// <reference types="node" />
import { createHash } from 'node:crypto';
import { chmodSync, createReadStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { copyFile, open } from 'node:fs/promises';
import { join } from 'node:path';
import type { EventDraft, PosEvent } from '@pos/events';
import type Database from 'better-sqlite3';
import type { HubConfig } from '../config/schema.js';
import type { Writer } from '../engine-host/writer.js';
import type { Host } from '../host/types.js';
import type { Clock } from '../lib/clock.js';
import { encryptFile } from '../lib/crypto-file.js';
import { NO_FACTS, pairStem, pairTimeOf, prunePlan, type Destination, type DestinationFacts } from './schedule.js';

// 10 v0.20 §3.6: one backup run.
//   A19a  the plaintext copy through the writer connection (`db.backup()`) into data_dir/nightly-<ts>.sqlite, encrypted
//         once into the local backups folder (as `.new`), deleted; the USB files are byte copies of the local files.
//   A19b  per destination: both files as `….enc.new`; the DB file verified (A20: in a child, MAX(seq) ≥ the live max at
//         the start); then rename the config file, then the DB file.
//   A20b  pruning per destination after a good pair.
//   A21   BackupCompleted { destination, file, max_seq, bytes } / BackupFailed { destination, reason } on stream `hub`.
//   A22a  USB only → the newest good local pair is byte-copied (no new DB copy).
//   v0.23 BR-35 (R2-2): once both USB files are copied, hashed and renamed, a failed flush (fsync of the folder,
//         `Write-VolumeCache`) is `BackupCompleted usb` with `flush: 'failed'` (an amber warning, no retry); any failure
//         before the rename stays `BackupFailed usb`.
// The ledger is this module's in-memory view of the hub stream: read once (one statement on events_stream), then
// folded from every commit (writer after-commit hook).

const USB_FOLDER = 'pos-backups';
const RENAME_TRIES = 50; // A9a (HA16-9): EPERM / EACCES / EBUSY retried for up to 10 s
const RENAME_WAIT_MS = 200;
const RETRY_CODES = new Set(['EPERM', 'EACCES', 'EBUSY']);
/** v0.22 BR-20: a host command that failed (exit code, time-out) or an error with nothing to say */
const HOST_COMMAND_FAILED = 'host_command_failed';

interface DayRef {
  id: string;
  closed: boolean;
}

interface CompletedPair {
  file: string;
  max_seq: number;
  bytes: number;
  day: DayRef | null;
}

export interface BackupLedger {
  facts: Record<Destination, DestinationFacts>;
  completed: Record<Destination, CompletedPair[]>;
  day: DayRef | null;
  /** v0.22 BR-23: the newest BusinessDayClosed's recorded_at (null = never) */
  closedAt: number | null;
}

type LedgerEvent = Pick<PosEvent, 'event_id' | 'event_type' | 'recorded_at'> & { payload: unknown };

const LEDGER_TYPES = ['BusinessDayOpened', 'BusinessDayClosed', 'BackupCompleted', 'BackupFailed'];

export function emptyLedger(): BackupLedger {
  return { facts: { local: { ...NO_FACTS }, usb: { ...NO_FACTS } }, completed: { local: [], usb: [] }, day: null, closedAt: null };
}

export function foldBackupEvent(l: BackupLedger, e: LedgerEvent): void {
  if (e.event_type === 'BusinessDayOpened') {
    l.day = { id: e.event_id, closed: false };
  } else if (e.event_type === 'BusinessDayClosed') {
    if (l.day !== null) l.day.closed = true;
    l.closedAt = Math.max(l.closedAt ?? e.recorded_at, e.recorded_at);
  } else if (e.event_type === 'BackupCompleted') {
    const p = e.payload as { destination: Destination; file: string; max_seq: number; bytes: number; flush?: 'failed' };
    l.completed[p.destination].push({ file: p.file, max_seq: p.max_seq, bytes: p.bytes, day: l.day });
    const f = l.facts[p.destination];
    const pairAt = pairTimeOf(p.file);
    if (pairAt !== null && (f.pairAt === null || pairAt >= f.pairAt)) {
      f.pairAt = pairAt;
      f.file = p.file;
      f.flushFailed = p.flush === 'failed';
    }
    f.completedAt = Math.max(f.completedAt ?? e.recorded_at, e.recorded_at);
  } else if (e.event_type === 'BackupFailed') {
    const p = e.payload as { destination: Destination; reason: string };
    const f = l.facts[p.destination];
    f.failedAt = e.recorded_at;
    f.failReason = p.reason;
  }
}

/** The ledger, loaded on first use (one indexed read of stream `hub`) and kept current by an after-commit hook. */
export function createBackupLedger(db: Database.Database, writer: Writer, branchId: string): () => BackupLedger {
  let ledger: BackupLedger | null = null;
  writer.addAfterCommit((appended) => {
    if (ledger === null) return;
    for (const e of appended) if (e.stream_type === 'hub' && LEDGER_TYPES.includes(e.event_type)) foldBackupEvent(ledger, e);
  });
  return () => {
    if (ledger !== null) return ledger;
    const rows = db
      .prepare(
        `SELECT event_id, event_type, payload, recorded_at FROM events
          WHERE stream_type = 'hub' AND stream_id = ? AND event_type IN (${LEDGER_TYPES.map(() => '?').join(', ')})
          ORDER BY seq`,
      )
      .all(branchId, ...LEDGER_TYPES) as Array<{ event_id: string; event_type: string; payload: string; recorded_at: number }>;
    const fresh = emptyLedger();
    for (const r of rows) foldBackupEvent(fresh, { ...r, payload: JSON.parse(r.payload) as unknown });
    ledger = fresh;
    return ledger;
  };
}

/** A20b's input: this destination's pairs with the closed business day each belongs to (null = per calendar day). */
export function completedFor(l: BackupLedger, destination: Destination): Array<{ file: string; business_day: string | null }> {
  return l.completed[destination].map((c) => ({ file: c.file, business_day: c.day !== null && c.day.closed ? c.day.id : null }));
}

export interface BackupRunDeps {
  db: Database.Database;
  writer: Writer;
  clock: Clock;
  config: HubConfig;
  host: Host;
  branchId: string;
  ledger: () => BackupLedger;
  /** a fresh 12-byte IV per encryption */
  iv: () => Buffer;
  /** A20: verify the DB file in a child process (verifyInChild) */
  verify: (file: string, minSeq: number) => Promise<{ max_seq: number }>;
  /** tests: rename / wait (the antivirus retry) */
  rename?: (from: string, to: string) => void;
  sleep?: (ms: number) => Promise<void>;
}

export interface RunPlan {
  local: boolean;
  usb: boolean;
}

export type DestinationResult = { ok: true; file: string; flush?: 'failed' } | { ok: false; reason: string } | null;

export interface RunResult {
  local: DestinationResult;
  usb: DestinationResult;
}

interface Pair {
  dir: string;
  stem: string;
  max_seq: number;
  bytes: number;
}

class BackupError extends Error {}

/** One run: a new local pair (plan.local) and / or the USB copy (plan.usb). Never throws; failures become events. */
export async function runBackup(d: BackupRunDeps, plan: RunPlan): Promise<RunResult> {
  const result: RunResult = { local: null, usb: null };
  let source: Pair | null = null;
  if (plan.local) {
    try {
      source = await makeLocalPair(d);
      result.local = { ok: true, file: `${source.stem}.sqlite.enc` };
      completed(d, 'local', source, source.dir);
    } catch (error) {
      const reason = reasonOf(error);
      result.local = { ok: false, reason };
      failed(d, 'local', reason);
    }
  }
  if (plan.usb) {
    let pair = source;
    let root: string | null | undefined;
    try {
      if (pair === null && result.local === null) {
        pair = newerLocalPair(d);
        if (pair === null) {
          // v0.22 BR-24: before "already on USB", look on the stick (a replaced, empty stick gets the pair)
          const missing = newestLocalPair(d);
          if (missing === null) return result;
          root = await d.host.findBackupVolume();
          if (root === null || onStick(root, missing)) return result; // the stick already holds the newest local pair
          pair = missing;
        }
      }
      if (pair === null) throw new BackupError('local_failed');
      const { dir, flushFailed } = await copyToUsb(d, pair, root);
      result.usb = flushFailed ? { ok: true, file: `${pair.stem}.sqlite.enc`, flush: 'failed' } : { ok: true, file: `${pair.stem}.sqlite.enc` };
      completed(d, 'usb', pair, dir, flushFailed);
    } catch (error) {
      const reason = reasonOf(error);
      result.usb = { ok: false, reason };
      failed(d, 'usb', reason);
    }
  }
  return result;
}

async function makeLocalPair(d: BackupRunDeps): Promise<Pair> {
  const key = d.config.backup_encryption_key;
  if (key === undefined) throw new BackupError('no_key');
  const dir = d.config.backup_dir;
  mkdirSync(dir, { recursive: true });
  const now = d.clock.branchNow();
  const stem = freeStem(d, dir, now);
  const liveMax = d.writer.lastSeq();
  const plain = join(d.config.data_dir, `nightly-${now}.sqlite`);
  const plainConfig = join(d.config.data_dir, `nightly-${now}.config.json`);
  const dbNew = join(dir, `${stem}.sqlite.enc.new`);
  const configNew = join(dir, `${stem}.config.enc.new`);
  const keyBytes = Buffer.from(key, 'base64');
  try {
    try {
      await d.db.backup(plain);
      chmodSync(plain, 0o600);
      await encryptFile(plain, dbNew, keyBytes, d.iv());
      writeFileSync(plainConfig, JSON.stringify(pairConfig(d.config)), { mode: 0o600 });
      await encryptFile(plainConfig, configNew, keyBytes, d.iv());
    } finally {
      for (const f of [plain, `${plain}-wal`, `${plain}-shm`, plainConfig]) rmSync(f, { force: true });
    }
    let maxSeq: number;
    try {
      maxSeq = (await d.verify(dbNew, liveMax)).max_seq;
    } catch (error) {
      const code = (error as { code?: unknown } | null)?.code;
      if (code !== undefined) throw error;
      throw new BackupError(`verify_failed: ${(error as Error).message}`);
    }
    await renameRetry(d, configNew, join(dir, `${stem}.config.enc`));
    await renameRetry(d, dbNew, join(dir, `${stem}.sqlite.enc`));
    d.host.fsyncDir(dir);
    return { dir, stem, max_seq: maxSeq, bytes: statSync(join(dir, `${stem}.sqlite.enc`)).size };
  } catch (error) {
    rmSync(dbNew, { force: true });
    rmSync(configNew, { force: true });
    throw error;
  }
}

/** A19: names carry the time; a second run in the same minute takes the next free minute, never an existing name. */
function freeStem(d: BackupRunDeps, dir: string, now: number): string {
  const taken = new Set(d.ledger().completed.local.map((c) => c.file.replace(/\.sqlite\.enc$/, '')));
  let at = now;
  let stem = pairStem(d.branchId, at);
  while (taken.has(stem) || existsSync(join(dir, `${stem}.sqlite.enc`)) || existsSync(join(dir, `${stem}.config.enc`))) {
    at += 60_000;
    stem = pairStem(d.branchId, at);
  }
  return stem;
}

/** A19: the config file of the pair — never `backup_encryption_key` or `status_link_key` (row H-2). */
function pairConfig(c: HubConfig): Record<string, unknown> {
  return {
    provisioned: c.provisioned,
    advertised_host: c.advertised_host,
    guest_network_cidrs: c.guest_network_cidrs,
    cloud_base_url: c.cloud_base_url,
    http_port: c.http_port,
  };
}

/** A22a: the newest good local pair, when it is newer than the stick's and both its files are still there. */
function newerLocalPair(d: BackupRunDeps): Pair | null {
  const l = d.ledger();
  if (l.facts.usb.pairAt !== null && l.facts.local.pairAt !== null && l.facts.usb.pairAt >= l.facts.local.pairAt) return null;
  return newestLocalPair(d);
}

/** v0.22 BR-24: both files of the pair are in the stick's folder */
function onStick(root: string, pair: Pair): boolean {
  const dir = join(root, USB_FOLDER);
  return existsSync(join(dir, `${pair.stem}.sqlite.enc`)) && existsSync(join(dir, `${pair.stem}.config.enc`));
}

/** the newest good local pair when both its files are still there */
function newestLocalPair(d: BackupRunDeps): Pair | null {
  const l = d.ledger();
  const local = l.facts.local;
  if (local.file === null || local.pairAt === null) return null;
  const entry = [...l.completed.local].reverse().find((c) => c.file === local.file)!;
  const stem = local.file.replace(/\.sqlite\.enc$/, '');
  const dir = d.config.backup_dir;
  if (!existsSync(join(dir, `${stem}.sqlite.enc`)) || !existsSync(join(dir, `${stem}.config.enc`))) return null;
  return { dir, stem, max_seq: entry.max_seq, bytes: entry.bytes };
}

async function copyToUsb(d: BackupRunDeps, pair: Pair, found?: string | null): Promise<{ dir: string; flushFailed: boolean }> {
  const root = found === undefined ? await d.host.findBackupVolume() : found;
  if (root === null) throw new BackupError('not_found');
  const dir = join(root, USB_FOLDER);
  mkdirSync(dir, { recursive: true });
  sweepFolder(dir);
  const names = [`${pair.stem}.config.enc`, `${pair.stem}.sqlite.enc`];
  try {
    for (const name of names) await copyVerified(join(pair.dir, name), join(dir, `${name}.new`));
    for (const name of names) await renameRetry(d, join(dir, `${name}.new`), join(dir, name));
  } catch (error) {
    for (const name of names) rmSync(join(dir, `${name}.new`), { force: true });
    throw error;
  }
  // v0.23 BR-35: both files are on the stick under their names — from here a failure is a warning, never a failed backup
  try {
    d.host.fsyncDir(dir);
    await d.host.flushVolume(dir);
    return { dir, flushFailed: false };
  } catch {
    return { dir, flushFailed: true };
  }
}

async function renameRetry(d: BackupRunDeps, from: string, to: string): Promise<void> {
  const rename = d.rename ?? renameSync;
  const sleep = d.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  for (let attempt = 1; ; attempt += 1) {
    try {
      rename(from, to);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === undefined || !RETRY_CODES.has(code) || attempt >= RENAME_TRIES) throw error;
      await sleep(RENAME_WAIT_MS);
    }
  }
}

function completed(d: BackupRunDeps, destination: Destination, pair: Pair, dir: string, flushFailed = false): void {
  const payload: Record<string, unknown> = { destination, file: `${pair.stem}.sqlite.enc`, max_seq: pair.max_seq, bytes: pair.bytes };
  if (flushFailed) payload.flush = 'failed';
  append(d, { event_type: 'BackupCompleted', payload });
  try {
    prune(d, destination, dir);
  } catch {
    // pruning is best effort: a file the next run deletes
  }
}

function failed(d: BackupRunDeps, destination: Destination, reason: string): void {
  append(d, { event_type: 'BackupFailed', payload: { destination, reason } });
}

function append(d: BackupRunDeps, e: { event_type: string; payload: Record<string, unknown> }): void {
  const at = d.clock.branchNow();
  const draft: EventDraft = {
    stream_type: 'hub',
    stream_id: d.branchId,
    event_type: e.event_type,
    schema_version: 1,
    payload: e.payload,
    occurred_at: at,
    actor_id: null,
    device_id: 'hub',
  };
  d.writer.run((tx) => {
    tx.append([draft]);
  });
}

function prune(d: BackupRunDeps, destination: Destination, dir: string): void {
  const files = readdirSync(dir);
  for (const f of prunePlan({ files, completed: completedFor(d.ledger(), destination), now: d.clock.branchNow() })) rmSync(join(dir, f), { force: true });
}

/**
 * A21 / v0.22 BR-20 (R1-1): the reason in words for any error, and it never throws (it runs inside `runBackup`'s
 * catch). `code` may be a string (Node fs), a number (execFile's exit code) or null (execFile's time-out kill): a
 * non-string code, or nothing to say, is `host_command_failed`.
 */
function reasonOf(error: unknown): string {
  try {
    if (error instanceof BackupError) return error.message;
    const code = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined;
    if (code === 'ENOSPC') return 'disk_full';
    if (code === 'EROFS' || code === 'EACCES' || code === 'EPERM') return 'read_only';
    if (typeof code === 'string' && code.length > 0) return code.toLowerCase();
    if (code !== undefined) return HOST_COMMAND_FAILED;
    const message = (error as { message?: unknown } | null)?.message;
    const text = typeof message === 'string' ? message.trim().split('\n')[0]!.slice(0, 200) : '';
    return text.length > 0 ? text : HOST_COMMAND_FAILED;
  } catch {
    return HOST_COMMAND_FAILED;
  }
}

/**
 * A19b / A20: byte copy, fsync, then SHA-256 equality of the copy with its source (else `hash_mismatch`).
 * v0.22 BR-21 (R1-6): all off the main thread — the copy and the fsync run in libuv's thread pool (`fs.promises`),
 * the hashes read in chunks (streams), so the event loop is never held by a stick that writes slowly; no size limit.
 */
export async function copyVerified(from: string, to: string): Promise<void> {
  await copyFile(from, to);
  const fh = await open(to, 'r+');
  try {
    await fh.sync();
  } finally {
    await fh.close();
  }
  const [copied, source] = await Promise.all([sha256File(to), sha256File(from)]);
  if (copied !== source) throw new BackupError('hash_mismatch');
}

async function sha256File(path: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path, { highWaterMark: 1024 * 1024 })) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

function sweepFolder(dir: string): void {
  for (const name of readdirSync(dir)) if (name.endsWith('.enc.new') || name.endsWith('.tmp')) rmSync(join(dir, name), { force: true });
}

/** A20a: boot sweeps data_dir/nightly-* and *.enc.new / *.tmp in the backup folders (the stick's at each copy). */
export function sweepBackupLeftovers(dataDirs: readonly string[], backupDirs: readonly string[]): void {
  for (const dir of dataDirs) {
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir)) if (name.startsWith('nightly-')) rmSync(join(dir, name), { force: true });
  }
  for (const dir of backupDirs) if (existsSync(dir)) sweepFolder(dir);
}
