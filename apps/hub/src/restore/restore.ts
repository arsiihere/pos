/// <reference types="node" />
import { createHash } from 'node:crypto';
import { closeSync, cpSync, existsSync, fsyncSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { HubConfigSchema, type HubConfig } from '../config/schema.js';
import { writeHubConfigAtomic } from '../config/write.js';
import type { Host } from '../host/types.js';
import type { Ask } from '../lib/ask.js';
import { decryptFile, decryptHead } from '../lib/crypto-file.js';
import {
  BootJsonSchema,
  ChildJsonSchema,
  EMPTY_PRIOR,
  JournalSchema,
  LauncherJsonSchema,
  mergePrior,
  readRestoredJson,
  readRunFile,
  ReadyJsonSchema,
  removeFile,
  UpgradeJsonSchema,
  writeJson,
  type Journal,
  type Log,
  type Prior,
} from './files.js';
import { copyDbSet, dataSets, dbSetBytes, eventsNotIn, hasEvent, headerUserVersion, newerEvents, readDbFacts, restoredJsonPrior, type DbFacts } from './inspect.js';

// 10 v0.20 §3.6a — restore by data folder (A24, A24-J, A24-0, A24-S, A24a, A24b).
// The restore never moves, renames or writes a file of the live data set. It builds `<home>/data-<id>/` and switches
// the hub to it with one A9a write of `config.json` (S7). Before the switch `--abort` deletes what the restore made;
// after it the restore only goes forward (rule R). Every decision on a second run reads `config.data_dir`.
// `checkpoint(name)` runs before each change: the test cut hook (a real SIGKILL in T14) and A6i's "a child whose
// parent is gone stops before its next change". It is a no-op in production apart from that check.
// v0.22 BR-25 (R1-3, R1-8, R1-17, R1-22): a refusal changes nothing — the files given are checked (present, a file,
// readable) before S1 (`restore_file_missing` / `restore_file_unreadable`); any other error after S1 is an early end
// in `staging` (`restore_refused` with the error) and an R failure after the switch, so the service is started again
// and the last line is the JSON result; S2 waits for `stopped` and no hub PID (a failed or cut `Stop-Service` call
// included), and the service is started again once a `stopping` one has stopped; a cut restore's config is decrypted
// into `<home>/tmp/`, never beside the backup.
// v0.23 BR-37 (R2-4, R2-7, R2-9): before S1 (a fresh run and a `staging` re-run) the key is proven by decrypting the
// pair's config (into `<home>/tmp/`; it must name a provisioned branch) and the backup DB's `user_version` is read from
// its first page through the key (`decryptHead`; a header that is not SQLite = wrong key or damaged) — a wrong key card
// or a newer backup is refused with the hub still running. The early end never throws: every clean-up step is
// guarded, a delete that fails (`EBUSY` / `EPERM`: Defender holding a file) leaves that item, names it and keeps the
// journal at `done` (the launcher starts on `done`, A6a; the next run deletes it); the service is always started
// (a `stopping` one waited for up to 120 s, then started anyway).

export const SERVICE_WAIT_MS = 60_000; // S2
export const START_WAIT_MS = 120_000; // BR-37: the early end's wait for `stopping` before it starts the service
export const CHILD_WAIT_MS = 5 * 60_000; // S8 (HA10-8)
export const READY_WAIT_MS = 180_000; // S8, from the new child (HA9-10)
const POLL_MS = 250;

export type RestoreArgs =
  | { kind: 'pair'; db: string; config: string }
  | { kind: 'pre_migrate'; file: string; force: boolean; damagedConfirmed: boolean; noStart: boolean }
  | { kind: 'abort'; fromInstaller: boolean };

export interface RestoreDeps {
  home: string;
  configPath: string;
  host: Host;
  ask: Ask;
  /** a line for the person */
  say(text: string): void;
  /** a JSON log line */
  log: Log;
  wallNow(): number;
  monoNow(): number;
  sleep(ms: number): Promise<void>;
  /** this build's migrations_count (S3, S7a) */
  migrationsCount: number;
  newId(): string;
  /** before each change: the test cut hook and the A6i parent check (throws to stop) */
  checkpoint(point: string): void;
  /** A6a step 2: a live PID whose executable is a hub or launcher binary (a reused PID is ignored) */
  pidIsHub(pid: number): boolean;
  /** S2 / R (a): a live PID (boot.json) */
  pidAlive(pid: number): boolean;
  /** S8: the running hub's own `issue-admin-bootstrap --reason restore` (M72); its output for the person */
  issueLink(): Promise<string>;
  /** S3 (HA9-9): free bytes on the volume of `dir` */
  freeBytes(dir: string): number;
  /** pair mode: the key, asked as a secret; null = the check group failed */
  readKey(): Promise<Buffer | null>;
  /** the command was given the operator lock's token by the installer (A24-0 (0), A24b) */
  fromInstallerToken: boolean;
  /** tests: a folder delete (default rmSync recursive); BR-37's EBUSY row */
  removeDir?: (dir: string) => void;
}

export interface RestoreResult {
  code: 0 | 1 | 2;
  msg?: string;
  reason?: string;
  details?: Record<string, unknown>;
}

/** a refusal or a failure that ends the command with `code` */
export class RestoreExit extends Error {
  constructor(
    readonly code: 0 | 1 | 2,
    readonly msg: string,
    readonly reason?: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(reason === undefined ? msg : `${msg}: ${reason}`);
    this.name = 'RestoreExit';
  }
}

/** a failure inside S2–S7: an early end in `staging`, an R failure after the switch */
export class StageFailure extends Error {
  constructor(
    readonly msg: string,
    readonly reason: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(`${msg}: ${reason}`);
  }
}

const refuse = (msg: string, reason?: string, details?: Record<string, unknown>): never => {
  throw new RestoreExit(2, msg, reason, details);
};

interface ConfigRead {
  bytes: Buffer | null;
  parsed: HubConfig | null;
}

interface Ctx {
  d: RestoreDeps;
  a: Exclude<RestoreArgs, { kind: 'abort' }>;
  runDir: string;
  journalPath: string;
}

export async function runRestore(d: RestoreDeps, a: RestoreArgs): Promise<RestoreResult> {
  try {
    return await main(d, a);
  } catch (error) {
    if (error instanceof RestoreExit) {
      return { code: error.code, msg: error.msg, reason: error.reason, details: error.details };
    }
    // BR-25 (R1-22): the last line is always the JSON result, never a stack trace
    const e = error as Error;
    d.log({ level: 50, time: d.wallNow(), msg: 'restore_error', err: e?.message ?? String(error) });
    return { code: 1, msg: 'restore_failed', reason: `${e?.message ?? String(error)}: run the same restore again, or \`pos-hub restore --abort\`` };
  }
}

async function main(d: RestoreDeps, a: RestoreArgs): Promise<RestoreResult> {
  const runDir = join(d.home, 'run');
  const journalPath = join(runDir, 'restore-in-progress');
  removePlainLeftovers(d.home); // BR-25: a decrypted config left by a cut (R (c)) holds the branch key
  const runFile = <T>(name: string, schema: Parameters<typeof readRunFile<T>>[1]) => readRunFile(join(runDir, name), schema, { log: d.log, now: d.wallNow });
  // A24-0 (0): an upgrade being undone belongs to the installer (HA11-3); a plain --abort names it (A24b)
  const upgrade = runFile('upgrade.json', UpgradeJsonSchema);
  if (upgrade?.phase === 'going_back') {
    const byInstaller = a.kind === 'abort' ? a.fromInstaller && d.fromInstallerToken : d.fromInstallerToken;
    if (!byInstaller) refuse('RESTORE_GO_BACK_OPEN', 'an upgrade is being undone: run the installer again first');
  }
  // (1) the config before anything else (HA8-4)
  const cfg = readConfig(d.configPath);
  // (2) the journal (A6j: unreadable = absent)
  let j = runFile('restore-in-progress', JournalSchema);
  if (a.kind === 'abort') return abort(d, a, j, journalPath);
  // BR-25: the files given, before anything changes; after the switch a go-back's R needs no file (A24-0 R (c))
  if (a.kind === 'pair' || (j?.phase !== 'switched' && j?.phase !== 'finishing')) checkInputFiles(a);
  const ctx: Ctx = { d, a, runDir, journalPath };
  if (j?.phase === 'done') {
    deleteMade(d, j.staged_dir); // BR-37: what an early end could not delete
    await startIfStopped(d);
    removeFile(journalPath, d.host);
    j = null;
  }
  if (j === null) {
    try {
      return await fresh(ctx, cfg);
    } catch (error) {
      // a refusal before S1 (DAMAGED not typed): nothing was written
      if (error instanceof StageFailure) refuse(error.msg, error.reason, error.details);
      throw error;
    }
  }
  if (j.phase === 'aborting') refuse('RESTORE_UNFINISHED', 'run `pos-hub restore --abort`');
  const inputs = inputsOf(a);
  const mode = a.kind;
  const force = a.kind === 'pre_migrate' && a.force;
  if (j.phase === 'staging') {
    if (j.mode === mode && sameInputs(j.inputs, inputs) && j.force === force) {
      const key = await keyFor(ctx, cfg);
      await checkBeforeS1(ctx, key); // BR-37
      return stageFromS2(ctx, cfg, j, key, { restage: false });
    }
    refuse('RESTORE_UNFINISHED', 'another restore is unfinished: run it again with the same files, or `--abort`');
  }
  const modeOk =
    a.kind === 'pair' ? j.mode === 'pair' : j.mode === 'pre_migrate' && j.inputs[0]?.[0] === basename(a.file) && j.force === a.force;
  if (!modeOk) refuse('RESTORE_UNFINISHED', 'the restore has switched: run the same restore again to finish it');
  return ruleR(ctx, cfg, j, inputs);
}

// ---------------------------------------------------------------- start

async function fresh(ctx: Ctx, cfg: ConfigRead): Promise<RestoreResult> {
  const { d, a } = ctx;
  const key = await keyFor(ctx, cfg);
  await checkBeforeS1(ctx, key); // BR-37
  let damaged = false;
  if (a.kind === 'pair' && cfg.parsed === null) {
    // A24-0 (1): missing or unreadable config → no journal yet; the person types DAMAGED
    d.say(cfg.bytes === null ? 'This PC has no hub config.' : 'The hub config on this PC cannot be read.');
    await typed(d, 'damaged_config', 'Type DAMAGED to go on', 'DAMAGED');
    damaged = true;
  }
  if (a.kind === 'pre_migrate') damaged = a.damagedConfirmed;
  const id = d.newId();
  const j: Journal = {
    id,
    mode: a.kind,
    inputs: inputsOf(a),
    force: a.kind === 'pre_migrate' && a.force,
    damaged,
    live_before: cfg.parsed?.data_dir ?? null,
    staged_dir: join(d.home, `data-${id}`),
    phase: 'staging',
    hold: false,
    prior: null,
    backup_max_seq: null,
    backup_at: null,
  };
  d.checkpoint('S1');
  writeJson(ctx.journalPath, j, d.host); // S1
  return stageFromS2(ctx, cfg, j, key, { restage: false });
}

async function keyFor(ctx: Ctx, cfg: ConfigRead): Promise<Buffer> {
  if (ctx.a.kind === 'pair') {
    const key = await ctx.d.readKey();
    if (key === null) refuse('restore_key_invalid', 'the key does not match its check group: type it again from the key card');
    return key!;
  }
  // A24a: this hub's key from config.json
  const k = cfg.parsed?.backup_encryption_key;
  if (k === undefined) refuse('restore_no_key', 'the config has no backup key');
  return Buffer.from(k!, 'base64');
}

/**
 * BR-37 (R2-4): before S1 — the pair's config decrypts with the key (proves the key) and names a provisioned branch;
 * the backup DB's header `user_version` (through the key) ≤ this build's migrations_count. Refusals write nothing.
 */
async function checkBeforeS1(ctx: Ctx, key: Buffer): Promise<void> {
  const { d, a } = ctx;
  const unreadable = (): never => refuse('restore_backup_unreadable', 'the backup files cannot be decrypted with this key, or are damaged');
  if (a.kind === 'pair') {
    let cfg: Record<string, unknown>;
    try {
      cfg = await decryptJson(d, a.config, key, 'pre.config.decrypted');
    } catch (error) {
      if (error instanceof RestoreExit) throw error;
      return unreadable();
    }
    const branch = (cfg?.provisioned as { branch_id?: unknown } | undefined)?.branch_id;
    if (typeof branch !== 'string' || branch === '') refuse('restore_backup_unreadable', 'the backup pair does not belong together (branch)');
  }
  let head: Buffer;
  try {
    head = decryptHead(a.kind === 'pair' ? a.db : a.file, key, 100);
  } catch {
    return unreadable();
  }
  if (head.subarray(0, 16).toString('latin1') !== 'SQLite format 3\u0000') return unreadable();
  const userVersion = head.readUInt32BE(60);
  if (userVersion > d.migrationsCount) {
    refuse('RESTORE_BUILD_TOO_OLD', 'this build is older than the backup: install a newer build first', { user_version: userVersion, migrations_count: d.migrationsCount });
  }
}

// ---------------------------------------------------------------- S2 – S8

interface Staged {
  id: string;
  staged: string;
  facts: DbFacts;
  backupCfg: Record<string, unknown> | null;
  branch: string;
  hold: boolean;
  damaged: boolean;
  prior: Prior;
}

type StageMode = { restage: false } | { restage: true; heldBy: boolean };

async function stageFromS2(ctx: Ctx, cfg: ConfigRead, j: Journal, key: Buffer, m: StageMode): Promise<RestoreResult> {
  const { d } = ctx;
  let st: Staged;
  try {
    await stopService(d); // S2
    st = await s3ToS6(ctx, cfg, j, key, m);
  } catch (error) {
    if (error instanceof RestoreExit) throw error;
    const f = asStageFailure(error);
    if (!m.restage) return earlyEnd(ctx, j, f);
    return rFailed(ctx, j, f);
  }
  // S7: the journal first, then the one config write
  d.checkpoint('S7');
  const switched: Journal = {
    ...j,
    id: st.id,
    staged_dir: st.staged,
    inputs: inputsOf(ctx.a),
    phase: 'switched',
    damaged: j.damaged || st.damaged,
    hold: j.hold || st.hold,
    prior: j.prior === null ? st.prior : mergePrior(j.prior, st.prior),
    backup_max_seq: st.facts.max_seq,
    backup_at: st.facts.newest!.recorded_at,
  };
  writeJson(ctx.journalPath, switched, d.host);
  d.checkpoint('S7.journal');
  writeSwitchConfig(ctx, switched, st.backupCfg, key);
  d.checkpoint('S7.config');
  return s8(ctx, switched);
}

async function s3ToS6(ctx: Ctx, cfg: ConfigRead, j: Journal, key: Buffer, m: StageMode): Promise<Staged> {
  const { d, a } = ctx;
  const id = m.restage ? d.newId() : j.id;
  const staged = m.restage ? join(d.home, `data-${id}`) : j.staged_dir;
  const tmp = `${staged}.tmp`;
  d.checkpoint('S3');
  rmSync(tmp, { recursive: true, force: true });
  ensureDir(tmp);
  const dbFile = a.kind === 'pair' ? a.db : a.file;
  // S3: free disk ≥ the backup DB size + the largest data set on this PC + 10 % (HA9-9)
  const largest = Math.max(0, ...dataSets(d.home).map(dbSetBytes));
  const need = Math.ceil((statSync(dbFile).size + largest) * 1.1);
  if (d.freeBytes(d.home) < need) throw new StageFailure('restore_disk_space', 'not enough disk space', { need });
  const staging = join(tmp, 'hub.sqlite');
  let backupCfg: Record<string, unknown> | null = null;
  try {
    await decryptFile(dbFile, staging, key);
    if (a.kind === 'pair') {
      const plain = join(tmp, 'backup-config.json');
      await decryptFile(a.config, plain, key);
      try {
        backupCfg = JSON.parse(readFileSync(plain, 'utf8')) as Record<string, unknown>;
      } finally {
        rmSync(plain, { force: true });
      }
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOSPC') throw new StageFailure('restore_disk_space', 'not enough disk space');
    throw new StageFailure('restore_backup_unreadable', 'the backup files cannot be decrypted with this key, or are damaged');
  }
  let facts: DbFacts;
  try {
    facts = readDbFacts(staging);
  } catch {
    throw new StageFailure('restore_backup_unreadable', 'the backup database cannot be read');
  }
  if (facts.integrity !== 'ok' || facts.newest === null || facts.max_seq < 1) {
    throw new StageFailure('restore_backup_unreadable', 'the backup database is damaged or empty');
  }
  if (facts.user_version > d.migrationsCount) {
    throw new StageFailure('RESTORE_BUILD_TOO_OLD', 'this build is older than the backup: install a newer build first', {
      user_version: facts.user_version,
      migrations_count: d.migrationsCount,
    });
  }
  const branch =
    a.kind === 'pair'
      ? String((backupCfg?.provisioned as { branch_id?: unknown } | undefined)?.branch_id ?? '')
      : (cfg.parsed?.provisioned?.branch_id ?? '');
  if (branch === '' || !facts.branches.includes(branch)) {
    throw new StageFailure('restore_backup_unreadable', 'the backup pair does not belong together (branch)');
  }
  const looked = a.kind === 'pair' ? await s4s5(ctx, cfg, tmp, staging, facts, branch, staged) : await a24aLive(ctx, j, tmp, staging, facts, branch, staged, m);
  if (a.kind === 'pair') {
    d.checkpoint('S5');
    await typed(d, 'old_hub_off', 'Make sure the old hub PC is switched off, then type OLD HUB IS OFF', 'OLD HUB IS OFF');
  }
  const hold = a.kind === 'pair' ? true : looked.hold || (m.restage && m.heldBy);
  await s6(ctx, cfg, j, { id, staged, tmp, facts, prior: looked.prior, hold, mode: a.kind, restage: m.restage });
  return { id, staged, facts, backupCfg, branch, hold, damaged: looked.damaged, prior: looked.prior };
}

/** S4 (HA8-4, HA8-8, HA8-9, HA9-14, HA12-2): this PC's data sets, each through a copy */
async function s4s5(
  ctx: Ctx,
  cfg: ConfigRead,
  tmp: string,
  backupDb: string,
  _facts: DbFacts,
  branch: string,
  staged: string,
): Promise<{ prior: Prior; hold: boolean; damaged: boolean }> {
  const { d } = ctx;
  d.checkpoint('S4');
  const live = cfg.parsed?.data_dir ?? null;
  let prior: Prior = { ...EMPTY_PRIOR, unread: [] };
  let damaged = false;
  for (const set of dataSets(d.home)) {
    if (set === staged) continue;
    const name = basename(set);
    const rj = restoredJsonPrior(set);
    prior = mergePrior(prior, rj.prior);
    const dbPath = join(set, 'hub.sqlite');
    if (!existsSync(dbPath) || statSync(dbPath).size === 0) continue; // nothing to compare (HA8-17, A3g)
    const copyDir = join(tmp, `check-${name}`);
    const copy = copyDbSet(set, copyDir);
    try {
      let facts: DbFacts | null = null;
      try {
        facts = readDbFacts(copy);
        if (facts.integrity !== 'ok') facts = null;
      } catch {
        facts = null;
      }
      if (facts === null) {
        prior = mergePrior(prior, { ...EMPTY_PRIOR, unread: [name] });
        d.say(`The data in ${name} cannot be read.`);
        await typed(d, `damaged_${name}`, 'Type DAMAGED to go on', 'DAMAGED');
        damaged = true;
        continue;
      }
      const ofBranch = facts.branches.includes(branch);
      if (ofBranch) prior = mergePrior(prior, facts.prior);
      if (set !== live && !ofBranch) continue;
      const otherBranch = facts.branches.some((b) => b !== branch);
      const missing = eventsNotIn(copy, backupDb);
      if (otherBranch || missing.count > 0) {
        d.say(
          `${name}: branch ${facts.branches.join(', ')}, ${missing.count} events the backup does not have, the last at ${missing.last_at === null ? '-' : new Date(missing.last_at).toISOString()}. ` +
            `These stay in ${set} and are not used; going back to them later is a support step.`,
        );
        await typed(d, `count_${name}`, `Type the number of events (${missing.count}) to go on`, String(missing.count));
      }
    } finally {
      rmSync(copyDir, { recursive: true, force: true });
    }
  }
  return { prior, hold: true, damaged };
}

/** A24a: the live set = the journal's live_before (HA13-4), read through a copy; newer data; the hold */
async function a24aLive(
  ctx: Ctx,
  j: Journal,
  tmp: string,
  _fileDb: string,
  file: DbFacts,
  branch: string,
  staged: string,
  m: StageMode,
): Promise<{ prior: Prior; hold: boolean; damaged: boolean }> {
  const { d } = ctx;
  const a = ctx.a as Extract<RestoreArgs, { kind: 'pre_migrate' }>;
  d.checkpoint('S4');
  let prior: Prior = { ...EMPTY_PRIOR, unread: [] };
  let hold = a.force || j.hold || j.damaged;
  // prior as S4: every readable set of this branch, and every restored.json
  for (const set of dataSets(d.home)) {
    if (set === staged) continue;
    const rj = restoredJsonPrior(set);
    prior = mergePrior(prior, rj.prior);
    const dbPath = join(set, 'hub.sqlite');
    if (!existsSync(dbPath) || statSync(dbPath).size === 0) continue;
    const copyDir = join(tmp, `check-${basename(set)}`);
    try {
      const facts = readDbFacts(copyDbSet(set, copyDir));
      if (facts.integrity === 'ok' && facts.branches.includes(branch)) prior = mergePrior(prior, facts.prior);
      else if (facts.integrity !== 'ok') prior = mergePrior(prior, { ...EMPTY_PRIOR, unread: [basename(set)] });
    } catch {
      prior = mergePrior(prior, { ...EMPTY_PRIOR, unread: [basename(set)] });
    } finally {
      rmSync(copyDir, { recursive: true, force: true });
    }
  }
  const live = j.live_before;
  let readable = false;
  let damaged = false;
  if (live !== null) {
    const rj = restoredJsonPrior(live);
    if (rj.bad || rj.hold) hold = true; // a restore not yet booted, or a damaged restored.json (HA12-2, HA13-5)
    const dbPath = join(live, 'hub.sqlite');
    if (existsSync(dbPath) && statSync(dbPath).size > 0) {
      const copyDir = join(tmp, 'check-live');
      const copy = copyDbSet(live, copyDir);
      try {
        const facts = readDbFacts(copy);
        if (facts.integrity === 'ok' && hasEvent(copy, file.newest!.event_id)) {
          readable = true;
          if (facts.held) hold = true;
          const newer = newerEvents(copy, file.max_seq);
          if (newer.person + newer.invoice > 0) {
            if (!a.force) {
              throw new StageFailure('RESTORE_NEWER_DATA', 'the data has events newer than the file', {
                events: newer.person + newer.invoice,
                last_at: newer.last_at,
              });
            }
          }
          if (newer.invoice > 0) hold = true;
          if (newer.other > 0) d.say(`${newer.other} other events after the file are not kept.`);
        }
      } catch (error) {
        if (error instanceof StageFailure) throw error;
        readable = false;
      } finally {
        rmSync(copyDir, { recursive: true, force: true });
      }
    }
  }
  if (!readable) {
    hold = true;
    damaged = true;
    d.say('The current data cannot be read; the restored hub will be held until the manager confirms the receipt numbers.');
    if (!a.damagedConfirmed) await typed(d, 'damaged_live', 'Type DAMAGED to go on', 'DAMAGED');
  }
  // a restage from finishing whose staged_dir has no restored.json: a hub booted there and may have sold (HA12-2)
  if (m.restage && j.phase === 'finishing' && readRestoredJson(j.staged_dir) === null) hold = true;
  return { prior, hold, damaged };
}

interface S6In {
  id: string;
  staged: string;
  tmp: string;
  facts: DbFacts;
  prior: Prior;
  hold: boolean;
  mode: 'pair' | 'pre_migrate';
  restage: boolean;
}

/** S6: stage inside staged_dir; STAGED last */
async function s6(ctx: Ctx, cfg: ConfigRead, j: Journal, s: S6In): Promise<void> {
  const { d } = ctx;
  d.checkpoint('S6');
  if (existsSync(s.staged)) {
    // rebuilt from scratch, but never the folder the config names, never one a hub booted in (HA9-2, A6i)
    if (!safeToDelete(d, s.staged)) throw new StageFailure('restore_unsafe', `${s.staged} is in use and is never deleted`);
    rmSync(s.staged, { recursive: true, force: true });
  }
  for (const name of readdirSync(s.tmp)) if (name.startsWith('check-')) rmSync(join(s.tmp, name), { recursive: true, force: true });
  renameRetry(s.tmp, s.staged);
  d.checkpoint('S6.renamed');
  // apk\ from the live folder when readable (HA8-11)
  const live = cfg.parsed?.data_dir;
  if (live !== undefined && existsSync(join(live, 'apk'))) {
    try {
      cpSync(join(live, 'apk'), join(s.staged, 'apk'), { recursive: true });
    } catch {
      // unreadable: the tablets get the APK again from the next release
    }
  }
  writeJson(
    join(s.staged, 'restored.json'),
    { restore_id: s.id, mode: s.mode, hold: s.hold, backup_max_seq: s.facts.max_seq, backup_at: s.facts.newest!.recorded_at, prior: s.prior },
    d.host,
  );
  d.checkpoint('S6.restored');
  // previous-config.json: the config live before this journal began; on a restage, from the earlier staged_dir
  const previous = s.restage ? readMaybe(join(j.staged_dir, 'previous-config.json')) : cfg.bytes;
  if (previous !== null) writeBytes(join(s.staged, 'previous-config.json'), previous, d);
  fsyncFile(join(s.staged, 'hub.sqlite'));
  d.host.fsyncDir(s.staged);
  d.host.fsyncDir(d.home);
  await d.host.flushVolume(s.staged);
  d.checkpoint('S6.flushed');
  writeJson(join(s.staged, 'STAGED'), { restore_id: s.id }, d.host);
  d.checkpoint('S6.done');
}

/**
 * S7's pair config: this PC's seed fields (the present config without the pair's fields) + the backup's fields + the
 * checked key + `data_dir`. 10 v0.23 BR-36: `use-folder` with no config builds the config the same way.
 */
export function pairConfig(o: { current: Record<string, unknown> | null; backupCfg: Record<string, unknown> | null; key: Buffer; home: string; dataDir: string }): HubConfig {
  const seed: Record<string, unknown> = { ...(o.current ?? {}) };
  for (const k of ['provisioned', 'advertised_host', 'guest_network_cidrs', 'cloud_base_url', 'http_port', 'backup_encryption_key', 'setup_attempt_id', 'key_card_printed_at']) delete seed[k];
  seed.backup_dir ??= join(o.home, 'backups');
  seed.min_client_version ??= '1.0.0';
  const fromBackup = Object.fromEntries(Object.entries(o.backupCfg ?? {}).filter(([, v]) => v !== undefined && v !== null));
  return HubConfigSchema.parse({ ...seed, ...fromBackup, backup_encryption_key: o.key.toString('base64'), data_dir: o.dataDir });
}

/** S7's config write: pair = the backup's fields + this PC's seed fields + the checked key; pre_migrate = data_dir only */
function writeSwitchConfig(ctx: Ctx, j: Journal, backupCfg: Record<string, unknown> | null, key: Buffer): void {
  const { d, a } = ctx;
  // A6i: re-read the journal and the config immediately before the write
  const now = readRunFile(ctx.journalPath, JournalSchema, { log: d.log, now: d.wallNow });
  if (now === null || now.id !== j.id || now.phase !== 'switched') throw new RestoreExit(1, 'restore_journal_changed', 'another command changed the restore');
  const current = readConfig(d.configPath).parsed;
  let next: HubConfig;
  if (a.kind === 'pair') {
    next = pairConfig({ current: current as Record<string, unknown> | null, backupCfg, key, home: d.home, dataDir: j.staged_dir });
  } else {
    if (current === null) throw new RestoreExit(2, 'restore_config_unreadable', 'the config cannot be read');
    next = { ...current, data_dir: j.staged_dir };
  }
  writeHubConfigAtomic(d.configPath, next, undefined, d.host);
}

/** S8 */
async function s8(ctx: Ctx, j: Journal): Promise<RestoreResult> {
  const { d, a } = ctx;
  d.checkpoint('S8');
  const finishing: Journal = { ...j, phase: 'finishing' };
  writeJson(ctx.journalPath, finishing, d.host);
  d.checkpoint('S8.finishing');
  if (a.kind === 'pre_migrate' && a.noStart) {
    removeFile(ctx.journalPath, d.host); // HA9-14
    d.checkpoint('S8.done');
    return { code: 0, msg: 'restored' };
  }
  return startAndFinish(ctx);
}

/** S8 from the service start: wait for the new child and `ready`, the link (pair), then the journal goes */
async function startAndFinish(ctx: Ctx): Promise<RestoreResult> {
  const { d, a } = ctx;
  const before = readRunFile(join(ctx.runDir, 'child.json'), ChildJsonSchema, { log: d.log, now: d.wallNow });
  await d.host.service.start();
  d.checkpoint('S8.started');
  const ready = await waitReady(ctx, before?.pid ?? null);
  if (!ready) {
    d.say('The hub did not become ready in time. Run the same restore again (it continues), or install a fixed build first.');
    return { code: 2, msg: 'restore_not_ready', reason: 'the hub did not become ready in time' };
  }
  d.checkpoint('S8.ready');
  if (a.kind === 'pair') {
    const link = await d.issueLink();
    d.say(link);
    d.checkpoint('S8.link');
  }
  removeFile(ctx.journalPath, d.host);
  d.checkpoint('S8.done');
  return { code: 0, msg: 'restored' };
}

async function waitReady(ctx: Ctx, oldPid: number | null): Promise<boolean> {
  const { d } = ctx;
  const read = <T>(name: string, schema: Parameters<typeof readRunFile<T>>[1]) => readRunFile(join(ctx.runDir, name), schema, { log: d.log, now: d.wallNow });
  const started = d.monoNow();
  let childSeenAt: number | null = null;
  let childPid: number | null = null;
  let said = false;
  for (;;) {
    const child = read('child.json', ChildJsonSchema);
    if (childSeenAt === null && child !== null && child.pid !== oldPid) {
      childSeenAt = d.monoNow();
      childPid = child.pid;
    }
    if (childPid !== null) {
      const ready = read('ready', ReadyJsonSchema);
      if (ready !== null && ready.pid === childPid) return true;
      if (d.monoNow() - childSeenAt! >= READY_WAIT_MS) return false;
    } else {
      if (!said) {
        d.say("Waiting for the PC's clock and the hub to start…");
        said = true;
      }
      if (d.monoNow() - started >= CHILD_WAIT_MS) return false;
    }
    await d.sleep(POLL_MS);
  }
}

// ---------------------------------------------------------------- rule R

async function ruleR(ctx: Ctx, cfg0: ConfigRead, j: Journal, inputs: Array<[string, string]>): Promise<RestoreResult> {
  const { d, a } = ctx;
  // a second run re-checks the key (pair) before anything changes
  let key: Buffer;
  if (a.kind === 'pair') {
    const k = await d.readKey();
    if (k === null) refuse('restore_key_invalid', 'the key does not match its check group: type it again from the key card');
    key = k!;
    const live = cfg0.parsed;
    if (live !== null && live.data_dir === j.staged_dir && live.backup_encryption_key !== undefined && live.backup_encryption_key !== key.toString('base64')) {
      refuse('restore_key_invalid', 'this is not the key of the restored backup');
    }
  } else {
    key = await keyFor(ctx, cfg0);
  }
  try {
    return await ruleRSteps(ctx, j, inputs, key);
  } catch (error) {
    if (error instanceof RestoreExit) throw error;
    return rFailed(ctx, j, asStageFailure(error)); // BR-25: R (e), with a JSON last line
  }
}

async function ruleRSteps(ctx: Ctx, j: Journal, inputs: Array<[string, string]>, key: Buffer): Promise<RestoreResult> {
  const { d, a } = ctx;
  // (a) never stop a booting hub: wait as S8 does; then stop
  const booting = await waitWhileBooting(ctx);
  if (booting) return rFailed(ctx, j, new StageFailure('RESTORE_HUB_RUNNING', 'the hub is still starting'));
  await stopService(d);
  d.checkpoint('R.stopped');
  // (b) S7a's checks on staged_dir
  const cfg = readConfig(d.configPath);
  const check = checkStaged(ctx, j);
  const switchedYet =
    cfg.parsed !== null && cfg.parsed.data_dir === j.staged_dir && (j.mode !== 'pair' || (check.branch !== null && cfg.parsed.provisioned?.branch_id === check.branch));
  // (c) good and the same inputs → S7's config write when not switched yet, then S8
  if (check.good && sameInputs(j.inputs, inputs)) {
    if (!switchedYet) {
      d.checkpoint('R.config');
      let backupCfg: Record<string, unknown> | null = null;
      if (a.kind === 'pair') {
        try {
          backupCfg = await decryptJson(d, a.config, key);
        } catch (error) {
          if (error instanceof RestoreExit) throw error;
          return rFailed(ctx, j, new StageFailure('restore_backup_unreadable', 'the backup config file cannot be decrypted with this key'));
        }
      }
      writeSwitchConfig(ctx, { ...j, phase: 'switched' }, backupCfg, key);
    }
    if (j.phase === 'switched') return s8(ctx, j);
    if (a.kind === 'pre_migrate' && a.noStart) {
      removeFile(ctx.journalPath, d.host);
      return { code: 0, msg: 'restored' };
    }
    return startAndFinish(ctx);
  }
  // (d) stage again from S2 with the files given; held when the inputs differ or a hub booted in this journal's folder
  const heldBy = !sameInputs(j.inputs, inputs) || check.booted || (j.phase === 'finishing' && readRestoredJson(j.staged_dir) === null);
  return stageFromS2(ctx, cfg, j, key, { restage: true, heldBy });
}

/** R (a): A15e "booting" = boot.json's pid alive and step < 8; waited for up to S8's limit. true = still booting */
async function waitWhileBooting(ctx: Ctx): Promise<boolean> {
  const { d } = ctx;
  const started = d.monoNow();
  for (;;) {
    const boot = readRunFile(join(ctx.runDir, 'boot.json'), BootJsonSchema, { log: d.log, now: d.wallNow });
    if (boot === null || boot.step >= 8 || !d.pidAlive(boot.pid)) return false;
    if (d.monoNow() - started >= READY_WAIT_MS) return true;
    await d.sleep(POLL_MS);
  }
}

/** S7a: STAGED, the DB through a copy (branch, MAX(seq) ≥ backup_max_seq), user_version (header), restored.json or HubRestored */
function checkStaged(ctx: Ctx, j: Journal): { good: boolean; booted: boolean; branch: string | null } {
  const { d } = ctx;
  const staged = j.staged_dir;
  if (!existsSync(join(staged, 'STAGED'))) return { good: false, booted: false, branch: null };
  const uv = headerUserVersion(join(staged, 'hub.sqlite'));
  const copyDir = `${staged}.check.tmp`;
  let facts: DbFacts | null;
  try {
    facts = readDbFacts(copyDbSet(staged, copyDir));
  } catch {
    facts = null;
  } finally {
    rmSync(copyDir, { recursive: true, force: true });
  }
  if (facts === null || facts.integrity !== 'ok') return { good: false, booted: false, branch: null };
  const booted = facts.restored_ids.includes(j.id);
  const branch = facts.branches.length === 1 ? facts.branches[0]! : null;
  if (uv === null || uv > d.migrationsCount) return { good: false, booted, branch };
  if (j.backup_max_seq === null || facts.max_seq < j.backup_max_seq) return { good: false, booted, branch };
  const rj = readRestoredJson(staged);
  if (rj === null || rj === 'bad') {
    if (!(j.phase === 'finishing' && booted)) return { good: false, booted, branch };
    // the hold is in the DB: an unreadable restored.json is deleted (HA14-5)
    if (rj === 'bad') removeFile(join(staged, 'restored.json'), d.host);
  }
  return { good: true, booted, branch };
}

/** R (e): exit 2; a booted, possibly selling hub is never left stopped */
async function rFailed(ctx: Ctx, j: Journal, f: StageFailure): Promise<RestoreResult> {
  const { d } = ctx;
  const cfg = readConfig(d.configPath).parsed;
  if (cfg !== null) {
    const dbPath = join(cfg.data_dir, 'hub.sqlite');
    let booted = false;
    if (existsSync(dbPath)) {
      const copyDir = `${cfg.data_dir}.check.tmp`;
      try {
        booted = readDbFacts(copyDbSet(cfg.data_dir, copyDir)).restored_ids.includes(j.id);
      } catch {
        booted = false;
      } finally {
        rmSync(copyDir, { recursive: true, force: true });
      }
    }
    if (booted) await startIfStopped(d);
  }
  d.say(`${f.reason}. Run the restore again with this or another good backup pair; if none works, call support.`);
  return { code: 2, msg: f.msg, reason: f.reason, details: f.details };
}

// ---------------------------------------------------------------- early end, abort

/**
 * only in `staging`: delete what this restore made; journal done; start the service; remove the journal; exit 2.
 * BR-37: never throws — each step guarded; an item that cannot be deleted is left and named, and the journal stays
 * `done` (the launcher starts on it; the next run deletes the item); the service is always started.
 */
async function earlyEnd(ctx: Ctx, j: Journal, f: StageFailure): Promise<RestoreResult> {
  const { d } = ctx;
  const guard = (step: string, fn: () => void): boolean => {
    try {
      fn();
      return true;
    } catch (error) {
      d.log({ level: 40, time: d.wallNow(), msg: 'restore_early_end_step_failed', step, err: (error as Error)?.message ?? String(error) });
      return false;
    }
  };
  guard('checkpoint', () => d.checkpoint('end'));
  const left = deleteMade(d, j.staged_dir);
  for (const l of left) d.say(`${l.dir} could not be deleted now (${l.code}): it is left; the next restore run deletes it.`);
  const done = guard('journal_done', () => writeJson(ctx.journalPath, { ...j, phase: 'done' }, d.host));
  guard('checkpoint', () => d.checkpoint('end.done'));
  try {
    await startIfStopped(d, START_WAIT_MS, true);
  } catch (error) {
    d.log({ level: 50, time: d.wallNow(), msg: 'restore_early_end_start_failed', err: (error as Error)?.message ?? String(error) });
    d.say('The hub service could not be started again: start it (sc.exe start PosHub) or restart the PC.');
  }
  if (left.length === 0 || !done) guard('journal_remove', () => removeFile(ctx.journalPath, d.host));
  d.say(`${f.reason}. Nothing of the hub's data was changed.`);
  return { code: 2, msg: f.msg, reason: f.reason, details: left.length === 0 ? f.details : { ...f.details, left: left.map((l) => l.dir) } };
}

async function abort(d: RestoreDeps, a: Extract<RestoreArgs, { kind: 'abort' }>, j: Journal | null, journalPath: string): Promise<RestoreResult> {
  if (j === null) {
    if (!a.fromInstaller) await startIfStopped(d);
    d.say('Nothing is unfinished.');
    return { code: 0, msg: 'nothing_unfinished' };
  }
  if (j.phase === 'switched' || j.phase === 'finishing') {
    refuse('RESTORE_SWITCHED', 'the restore has already switched to the backup; run the same restore again to finish it');
  }
  if (j.phase === 'done') {
    await startIfStopped(d);
    removeFile(journalPath, d.host);
    return { code: 0, msg: 'done' };
  }
  d.checkpoint('abort');
  writeJson(journalPath, { ...j, phase: 'aborting' }, d.host);
  d.checkpoint('abort.aborting');
  deleteMade(d, j.staged_dir);
  d.checkpoint('abort.deleted');
  writeJson(journalPath, { ...j, phase: 'done' }, d.host);
  d.checkpoint('abort.done');
  if (!a.fromInstaller) await startIfStopped(d);
  removeFile(journalPath, d.host);
  return { code: 0, msg: 'aborted' };
}

/**
 * deletes `staged_dir.tmp` and `staged_dir`, never the folder the config names, never one holding a HubRestored.
 * BR-37: never throws; returns the items it could not delete (EBUSY / EPERM / …), left for the next run.
 */
function deleteMade(d: RestoreDeps, staged: string): Array<{ dir: string; code: string }> {
  const left: Array<{ dir: string; code: string }> = [];
  const remove = d.removeDir ?? ((dir: string) => rmSync(dir, { recursive: true, force: true }));
  for (const dir of [`${staged}.tmp`, staged]) {
    try {
      if (!existsSync(dir)) continue;
      if (!safeToDelete(d, dir)) continue;
      remove(dir);
    } catch (error) {
      const code = String((error as NodeJS.ErrnoException)?.code ?? 'error');
      d.log({ level: 40, time: d.wallNow(), msg: 'restore_delete_failed', dir, code });
      left.push({ dir, code });
    }
  }
  try {
    d.host.fsyncDir(d.home);
  } catch {
    // best effort
  }
  return left;
}

/** A6i: re-read the config right before; never its data_dir; never a folder whose DB holds a HubRestored (HA9-2) */
function safeToDelete(d: RestoreDeps, dir: string): boolean {
  const cfg = readConfig(d.configPath).parsed;
  if (cfg !== null && cfg.data_dir === dir) return false;
  const db = join(dir, 'hub.sqlite');
  if (!existsSync(db) || statSync(db).size === 0) return true;
  const copyDir = `${dir}.check.tmp`;
  try {
    return readDbFacts(copyDbSet(dir, copyDir)).restored_ids.length === 0;
  } catch {
    return true;
  } finally {
    rmSync(copyDir, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------- service

type ServiceDeps = Pick<RestoreDeps, 'host' | 'home' | 'log' | 'wallNow' | 'monoNow' | 'pidIsHub' | 'sleep'>;

/**
 * S2: stop through the service manager; wait up to 60 s (from the request) for the service to say `stopped` (or
 * `missing`) and for the PIDs of child.json / launcher.json whose executable is a hub or launcher binary to be gone.
 * BR-25: a failed or cut stop call (Windows: `Stop-Service` stopped by its time limit while the hub still stops) is
 * logged and waited out like any slow stop.
 */
export async function stopService(d: ServiceDeps): Promise<void> {
  const started = d.monoNow();
  let stopError: string | undefined;
  try {
    await d.host.service.stop();
  } catch (error) {
    stopError = (error as Error).message;
    d.log({ level: 40, time: d.wallNow(), msg: 'service_stop_failed', err: stopError });
  }
  const runDir = join(d.home, 'run');
  for (;;) {
    const pids = [
      readRunFile(join(runDir, 'child.json'), ChildJsonSchema, { log: d.log, now: d.wallNow })?.pid,
      readRunFile(join(runDir, 'launcher.json'), LauncherJsonSchema, { log: d.log, now: d.wallNow })?.pid,
    ].filter((p): p is number => p !== undefined && d.pidIsHub(p));
    const state = await serviceState(d);
    if (pids.length === 0 && (state === 'stopped' || state === 'missing')) return;
    if (d.monoNow() - started >= SERVICE_WAIT_MS) {
      throw new StageFailure('RESTORE_HUB_RUNNING', 'the hub service could not be stopped', { pids, state, ...(stopError === undefined ? {} : { stop_error: stopError }) });
    }
    await d.sleep(POLL_MS);
  }
}

/** the service manager's state; a failed query reads as `unknown` (waited on, never started over) */
async function serviceState(d: Pick<RestoreDeps, 'host'>): Promise<string> {
  try {
    return await d.host.service.state();
  } catch {
    return 'unknown';
  }
}

/**
 * BR-25: start the service when it is `stopped`; a `stopping` one is waited for (up to `waitMs`) and then started.
 * BR-37: the early end waits up to 120 s and then starts it anyway (`force`: a service still `stopping` or `unknown`
 * after the wait is started too; only a running one is left alone).
 */
export async function startIfStopped(d: Pick<RestoreDeps, 'host' | 'monoNow' | 'sleep'>, waitMs = SERVICE_WAIT_MS, force = false): Promise<void> {
  const started = d.monoNow();
  let state = await serviceState(d);
  while ((state === 'stopping' || state === 'unknown') && d.monoNow() - started < waitMs) {
    await d.sleep(POLL_MS);
    state = await serviceState(d);
  }
  if (state === 'stopped' || (force && (state === 'stopping' || state === 'unknown'))) await d.host.service.start();
}

// ---------------------------------------------------------------- helpers

function readConfig(path: string): ConfigRead {
  let bytes: Buffer;
  try {
    bytes = readFileSync(path);
  } catch {
    return { bytes: null, parsed: null };
  }
  try {
    const parsed = HubConfigSchema.safeParse(JSON.parse(bytes.toString('utf8')));
    return { bytes, parsed: parsed.success ? parsed.data : null };
  } catch {
    return { bytes, parsed: null };
  }
}

function inputsOf(a: Exclude<RestoreArgs, { kind: 'abort' }>): Array<[string, string]> {
  const files = a.kind === 'pair' ? [a.db, a.config] : [a.file];
  return files.map((f) => [basename(f), sha256File(f)]);
}

function sha256File(path: string): string {
  try {
    return createHash('sha256').update(readFileSync(path)).digest('hex');
  } catch {
    return 'unreadable';
  }
}

const sameInputs = (x: Array<[string, string]>, y: Array<[string, string]>): boolean =>
  x.length === y.length && x.every(([n, h], i) => y[i]![0] === n && y[i]![1] === h);

async function typed(d: RestoreDeps, id: string, text: string, expected: string): Promise<void> {
  let answer: string;
  try {
    answer = await d.ask.ask({ key: id, type: 'text', text });
  } catch {
    throw new StageFailure('restore_no_answer', 'no answer');
  }
  if (answer.trim() !== expected) throw new StageFailure('restore_refused', `"${expected}" was not typed`);
}

const PLAIN_PREFIX = 'restore-config-';

/** BR-25 (R1-17, H-2): into `<home>/tmp/` as S3 decrypts into the home, never beside the backup (the USB stick) */
async function decryptJson(d: RestoreDeps, file: string, key: Buffer, point = 'R.config.decrypted'): Promise<Record<string, unknown>> {
  const dir = join(d.home, 'tmp');
  ensureDir(dir);
  const tmp = join(dir, `${PLAIN_PREFIX}${process.pid}.json`);
  try {
    await decryptFile(file, tmp, key);
    d.checkpoint(point);
    return JSON.parse(readFileSync(tmp, 'utf8')) as Record<string, unknown>;
  } finally {
    rmSync(tmp, { force: true });
  }
}

/** a decrypted config left by a cut in `<home>/tmp/` */
function removePlainLeftovers(home: string): void {
  const dir = join(home, 'tmp');
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) if (name.startsWith(PLAIN_PREFIX)) rmSync(join(dir, name), { force: true });
}

/** BR-25: every file the command names exists, is a file and can be read — checked before S1 */
function checkInputFiles(a: Exclude<RestoreArgs, { kind: 'abort' }>): void {
  for (const file of a.kind === 'pair' ? [a.db, a.config] : [a.file]) {
    let isFile: boolean;
    try {
      isFile = statSync(file).isFile();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT' || (error as NodeJS.ErrnoException).code === 'ENOTDIR') {
        refuse('restore_file_missing', `the file ${file} does not exist: check the path`, { file });
      }
      refuse('restore_file_unreadable', `the file ${file} cannot be read`, { file });
    }
    if (!isFile!) refuse('restore_file_unreadable', `${file} is not a file`, { file });
    try {
      closeSync(openSync(file, 'r'));
    } catch {
      refuse('restore_file_unreadable', `the file ${file} cannot be read`, { file });
    }
  }
}

/** BR-25: an error that is not one of the restore's own → `restore_refused` with its text */
function asStageFailure(error: unknown): StageFailure {
  if (error instanceof StageFailure) return error;
  const e = error as NodeJS.ErrnoException;
  if (e?.code === 'ENOSPC') return new StageFailure('restore_disk_space', 'not enough disk space');
  return new StageFailure('restore_refused', `unexpected error: ${e?.message ?? String(error)}`, e?.code === undefined ? undefined : { code: e.code });
}

function ensureDir(dir: string): void {
  mkdirSync(dir, { recursive: true });
}

function readMaybe(path: string): Buffer | null {
  try {
    return readFileSync(path);
  } catch {
    return null;
  }
}

function writeBytes(path: string, bytes: Buffer, d: RestoreDeps): void {
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, bytes, { mode: 0o600 });
  fsyncFile(tmp);
  renameRetry(tmp, path);
  d.host.fsyncDir(join(path, '..'));
}

function fsyncFile(path: string): void {
  if (!existsSync(path)) return;
  const fd = openSync(path, 'r+');
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

const RETRY = new Set(['EPERM', 'EACCES', 'EBUSY']);
function renameRetry(from: string, to: string): void {
  const sleeper = new Int32Array(new SharedArrayBuffer(4));
  for (let waited = 0; ; waited += 100) {
    try {
      renameSync(from, to);
      return;
    } catch (error) {
      if (!RETRY.has(String((error as { code?: unknown }).code)) || waited >= 10_000) throw error;
      Atomics.wait(sleeper, 0, 0, 100);
    }
  }
}
