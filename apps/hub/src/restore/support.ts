/// <reference types="node" />
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { HubConfigSchema, type HubConfig } from '../config/schema.js';
import { writeHubConfigAtomic } from '../config/write.js';
import type { Host } from '../host/types.js';
import { consoleAsk } from '../lib/ask.js';
import { decryptFile } from '../lib/crypto-file.js';
import { ulidGen } from '../lib/ids.js';
import { hubPid, ipcService, isTestBuild, KEY_FILE_REFUSED, migrationsCount, readKey, report, runAsRootParent, takeLock, type CommandEnv } from './command.js';
import { EMPTY_PRIOR, JournalSchema, mergePrior, readRunFile, removeFile, UpgradeJsonSchema, writeJson, type Log, type Prior } from './files.js';
import { copyDbSet, dataSets, readDbFacts, restoredJsonPrior, type DbFacts } from './inspect.js';
import { pairConfig, RestoreExit, StageFailure, START_WAIT_MS, startIfStopped, stopService, type RestoreResult } from './restore.js';

// 10 v0.21 BR-7 (A24f, HA11-6, HA13-4): RB-7's support step as one developer-only command, until L-14.
//   pos-hub support use-folder <dir> <db.enc> <config.enc> [--key-file <file>]   (the key file is for tests only, A6h;
//   v0.23 BR-41: only in a test build, command.ts `isTestBuild`)
// Not offered by any installer or screen. The operator lock (A6i) is taken before any question; the key is prompted
// (A23 key code). Every check runs before the first write (A24: a refusal changes nothing):
//   <dir> is a data folder of this PC (`data` / `data-*` under home) with a readable DB of the config's branch; the
//   pair decrypts with the key (into `<home>/support-<id>.tmp/`, never into a data folder) and is of that branch.
// Then: stop the service (S2's wait); `prior` = per series the highest invoice number and stored floor of every data
// folder of the PC (each read through a copy, as S4, plus its restored.json) and of the decrypted pair;
// `restored.json { restore_id: <new>, mode: 'pair', hold: true, backup_max_seq: <dir's MAX(seq)>, backup_at: <dir's
// newest event time>, prior }` into <dir>; `config.json` with only `data_dir` changed (A9a); as the last steps
// `run/upgrade.json` when it says `going_back`, then `run/restore-in-progress`; start the service. Always held: the
// hub sells nothing until Confirm with the paper numbers (A24e).
// v0.22 BR-25 (R1-20): the folder's `user_version` ≤ this build's migrations_count is checked with the other refusals,
// before the stop (`RESTORE_BUILD_TOO_OLD`); any refusal or error after the stop starts the service again (on whichever
// folder the config then names) and ends with the JSON result line.
// v0.23 BR-36 (R2-5, owner 2026-12-19): with `config.json` missing or empty (as BR-28's seed reads it: absent, or not
// JSON and without a `provisioned` block) the branch is the pair's; the config is then written from the pair (restore.ts `pairConfig`: branch, keys, settings; the checked key; data_dir = <dir>)
// instead of changing only `data_dir`. BR-28's message names this command.

export const SUPPORT_USAGE = 'usage: pos-hub support use-folder <dir> <db.enc> <config.enc>';

interface Parsed {
  dir: string;
  db: string;
  config: string;
  keyFile?: string;
}

function parse(argv: string[]): Parsed {
  let parsed: Parsed;
  try {
    const { values, positionals } = parseArgs({ args: argv, allowPositionals: true, strict: true, options: { 'key-file': { type: 'string' } } });
    if (positionals[0] !== 'use-folder' || positionals.length !== 4) throw new Error('usage');
    parsed = { dir: resolve(positionals[1]!), db: positionals[2]!, config: positionals[3]!, keyFile: values['key-file'] };
  } catch {
    throw new RestoreExit(2, 'usage', SUPPORT_USAGE);
  }
  if (parsed.keyFile !== undefined && !isTestBuild()) throw new RestoreExit(2, 'usage', KEY_FILE_REFUSED); // BR-41
  return parsed;
}

const refuse = (msg: string, reason: string, details?: Record<string, unknown>): never => {
  throw new RestoreExit(2, msg, reason, details);
};

/** `pos-hub support …`; returns the exit code (the result line is written to `out`) */
export async function runSupportCommand(argv: string[], env: CommandEnv): Promise<number> {
  const log: Log = (entry) => env.out.write(`${JSON.stringify(entry)}\n`);
  let parsed: Parsed;
  try {
    parsed = parse(argv);
  } catch (error) {
    return report(env, error as RestoreExit);
  }
  if (!env.worker) {
    // A6h: the restore's operator (Windows: an elevated Administrator; Linux: root, which only drives the service)
    if (!(await env.host.isHubOperator('restore', { dataDir: env.home }))) {
      return report(env, new RestoreExit(1, 'not_operator', 'refusing to run: not the hub operator'));
    }
    if (env.asRoot ?? env.host.os === 'linux') return runAsRootParent(argv, env, 'support-worker');
  }
  const runDir = join(env.home, 'run');
  mkdirSync(runDir, { recursive: true });
  const held = await takeLock(env, runDir, undefined, argv, log, { kind: 'support', command: `support ${argv.join(' ')}` });
  if ('refused' in held) return report(env, held.refused);
  const ask = consoleAsk({ input: env.input, output: env.out });
  try {
    return report(env, await useFolder(env, parsed, log, () => readKey(ask, parsed.keyFile)));
  } catch (error) {
    if (error instanceof RestoreExit) return report(env, error);
    throw error;
  } finally {
    ask.close();
    held.release();
  }
}

/** `hub.mjs support-worker …` (A24-L): the file steps as the owner of POS_HUB_HOME, the service through root */
export async function runSupportWorker(argv: string[], env: CommandEnv): Promise<number> {
  if (typeof process.send !== 'function') {
    env.out.write(`${JSON.stringify({ level: 50, time: env.wallNow(), msg: 'support_worker_alone', reason: 'run pos-hub support' })}\n`);
    return 1;
  }
  const host: Host = Object.create(env.host, { service: { value: ipcService() } });
  const code = await runSupportCommand(argv, { ...env, host, worker: true });
  process.disconnect?.();
  return code;
}

async function useFolder(env: CommandEnv, p: Parsed, log: Log, key: () => Promise<Buffer | null>): Promise<RestoreResult> {
  const { home, host } = env;
  // the chosen folder: a data folder of this PC with a DB
  const sets = dataSets(home);
  if (dirname(p.dir) !== resolve(home) || !sets.map((s) => resolve(s)).includes(p.dir)) {
    refuse('support_not_a_data_folder', `${p.dir} is not a data folder of this PC (data or data-* in ${home})`);
  }
  const dbPath = join(p.dir, 'hub.sqlite');
  if (!existsSync(dbPath) || statSync(dbPath).size === 0) refuse('support_not_a_data_folder', `${p.dir} has no hub.sqlite`);
  // the present config: kept, only data_dir changes; BR-36: missing or empty → the pair's branch and config
  const present = readConfigOrNone(env.configPath);
  const configBranch = present?.parsed.provisioned?.branch_id;
  if (present !== null && configBranch === undefined) refuse('restore_config_unreadable', 'the config has no provisioned branch: finish the restore first (pos-hub restore <the same files>)');
  const k = await key();
  if (k === null) refuse('restore_key_invalid', 'the key does not match its check group: type it again from the key card');
  removeLeftovers(home);
  const tmp = join(home, `support-${ulidGen({ branchNow: env.wallNow }).next().toLowerCase()}.tmp`);
  mkdirSync(tmp, { recursive: true });
  try {
    // the pair, decrypted into tmp (never into a data folder)
    const pairDb = join(tmp, 'pair.sqlite');
    let pairCfg: Record<string, unknown>;
    try {
      await decryptFile(p.db, pairDb, k!);
      const plain = join(tmp, 'pair-config.json');
      await decryptFile(p.config, plain, k!);
      pairCfg = JSON.parse(readFileSync(plain, 'utf8')) as Record<string, unknown>;
      rmSync(plain, { force: true });
    } catch {
      return refuse('restore_backup_unreadable', 'the backup files cannot be decrypted with this key, or are damaged');
    }
    const pair = factsOrNull(pairDb);
    const pairBranch = (pairCfg.provisioned as { branch_id?: unknown } | undefined)?.branch_id;
    const branch = configBranch ?? (typeof pairBranch === 'string' && pairBranch !== '' ? pairBranch : undefined);
    if (pair === null || branch === undefined || pairBranch !== branch || !pair.branches.includes(branch)) {
      refuse('restore_backup_unreadable', 'the backup pair is damaged or not of this branch');
    }
    const chosenBefore = factsOrNull(copyDbSet(p.dir, join(tmp, 'check-chosen')));
    rmSync(join(tmp, 'check-chosen'), { recursive: true, force: true });
    if (chosenBefore === null || !chosenBefore.branches.includes(branch!) || chosenBefore.newest === null) {
      refuse('support_folder_unreadable', `${p.dir}: its DB cannot be read, or is not of branch ${branch}`);
    }
    if (chosenBefore!.user_version > migrationsCount()) {
      refuse('RESTORE_BUILD_TOO_OLD', 'this build is older than the folder: install a newer build first', { user_version: chosenBefore!.user_version, migrations_count: migrationsCount() });
    }
    // S2: the service stopped (a running hub never writes the folder while it is read)
    const sleep = env.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    const svc = { host, home, log, wallNow: env.wallNow, monoNow: env.monoNow, pidIsHub: env.pidIsHub ?? ((pid: number) => hubPid(env, pid)), sleep };
    try {
      await stopService(svc);
    } catch (error) {
      await startIfStopped(svc, START_WAIT_MS, true); // BR-25, BR-37: a refused stop never leaves the hub stopped
      if (error instanceof StageFailure) refuse(error.msg, error.reason, error.details);
      throw error;
    }
    try {
      return await afterStop(env, p, log, { sets, branch: branch!, pair: pair!, tmp, fromPair: present === null ? { cfg: pairCfg, key: k! } : null });
    } catch (error) {
      await startIfStopped(svc, START_WAIT_MS, true); // BR-25, BR-37: a late refusal or error starts the service again
      if (error instanceof RestoreExit) throw error;
      const e = error as NodeJS.ErrnoException;
      throw new RestoreExit(2, 'restore_refused', `unexpected error: ${e?.message ?? String(error)}`, e?.code === undefined ? undefined : { code: e.code });
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/** after S2: prior, restored.json, the config switch, the last steps, the start */
async function afterStop(
  env: CommandEnv,
  p: Parsed,
  log: Log,
  o: { sets: string[]; branch: string; pair: DbFacts; tmp: string; fromPair: { cfg: Record<string, unknown>; key: Buffer } | null },
): Promise<RestoreResult> {
  const { home, host } = env;
  const { sets, branch, pair, tmp } = o;
  env.cut?.('support.stopped');
  // prior: every data folder of the PC (through copies, as S4) and the pair
  let prior: Prior = mergePrior({ ...EMPTY_PRIOR, unread: [] }, pair.prior);
  let chosen: DbFacts | null = null;
  for (const set of sets) {
    prior = mergePrior(prior, restoredJsonPrior(set).prior);
    const db = join(set, 'hub.sqlite');
    if (!existsSync(db) || statSync(db).size === 0) continue;
    const copyDir = join(tmp, `check-${basename(set)}`);
    try {
      const facts = factsOrNull(copyDbSet(set, copyDir));
      if (facts === null) prior = mergePrior(prior, { ...EMPTY_PRIOR, unread: [basename(set)] });
      else if (facts.branches.includes(branch)) prior = mergePrior(prior, facts.prior);
      if (resolve(set) === p.dir) chosen = facts;
    } finally {
      rmSync(copyDir, { recursive: true, force: true });
    }
  }
  if (chosen === null || chosen.newest === null) return refuse('support_folder_unreadable', `${p.dir}: its DB cannot be read`);
  const restoreId = ulidGen({ branchNow: env.wallNow }).next().toLowerCase();
  writeJson(
    join(p.dir, 'restored.json'),
    { restore_id: restoreId, mode: 'pair', hold: true, backup_max_seq: chosen.max_seq, backup_at: chosen.newest.recorded_at, prior },
    host,
  );
  // A9a: the present config, only data_dir changed (re-read right before the write, A6i); BR-36: none → from the pair
  const fresh = readConfigOrNone(env.configPath);
  let next: HubConfig;
  if (o.fromPair !== null) {
    if (fresh !== null) return refuse('restore_config_unreadable', 'a config appeared while the command ran: run it again');
    next = pairConfig({ current: null, backupCfg: o.fromPair.cfg, key: o.fromPair.key, home, dataDir: p.dir });
  } else {
    if (fresh?.parsed.provisioned?.branch_id !== branch) return refuse('restore_config_unreadable', 'the config changed while the command ran: run it again');
    next = { ...fresh.raw, data_dir: p.dir } as HubConfig;
  }
  writeHubConfigAtomic(env.configPath, next, undefined, host);
  // the last steps (A24f (3), HA13-4): a going_back upgrade.json, then the restore journal
  const runDir = join(home, 'run');
  const upgrade = readRunFile(join(runDir, 'upgrade.json'), UpgradeJsonSchema, { log, now: env.wallNow });
  if (upgrade?.phase === 'going_back') removeFile(join(runDir, 'upgrade.json'), host);
  if (existsSync(join(runDir, 'restore-in-progress'))) {
    readRunFile(join(runDir, 'restore-in-progress'), JournalSchema, { log, now: env.wallNow }); // A6j: a bad one is renamed and logged
    removeFile(join(runDir, 'restore-in-progress'), host);
  }
  await host.service.start();
  env.out.write(`The hub starts on ${p.dir}, held: confirm the receipt numbers on admin home (Confirm the restore).\n`);
  return { code: 0, msg: 'support_use_folder_done', details: { data_dir: p.dir, restore_id: restoreId } };
}

function factsOrNull(path: string): DbFacts | null {
  try {
    const f = readDbFacts(path);
    return f.integrity === 'ok' ? f : null;
  } catch {
    return null;
  }
}

/**
 * the present config; null = BR-36's "missing or empty" (as BR-28's seed reads it: absent, blank, or not JSON and
 * without a `provisioned` block). Any other unreadable config is refused (it may hold the branch).
 */
function readConfigOrNone(path: string): { raw: Record<string, unknown>; parsed: HubConfig } | null {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    return refuse('restore_config_unreadable', 'the config cannot be read');
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    if (!/"provisioned"\s*:/.test(text)) return null;
    return refuse('restore_config_unreadable', 'the config cannot be read');
  }
  const parsed = HubConfigSchema.safeParse(raw);
  if (parsed.success) return { raw: raw as Record<string, unknown>, parsed: parsed.data };
  return refuse('restore_config_unreadable', 'the config cannot be read');
}

/** a `support-*.tmp` folder left by a cut holds plaintext: removed before anything else is made */
function removeLeftovers(home: string): void {
  for (const name of readdirSync(home)) if (name.startsWith('support-') && name.endsWith('.tmp')) rmSync(join(home, name), { recursive: true, force: true });
}

