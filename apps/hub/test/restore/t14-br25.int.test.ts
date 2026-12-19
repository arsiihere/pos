/// <reference types="node" />
import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.setConfig({ testTimeout: 180_000 });
import { FakeHost } from '../../src/host/fake';
import { hubPid, type CommandEnv } from '../../src/restore/command';
import { openDb } from '../../src/db/connection';
import { encryptFile } from '../../src/lib/crypto-file';
import { readService } from './fake-service';
import { cleanupPcs, config, dataFolders, journalOf, keyFile, liveDir, makePair, newLedger, newPc, provisionedPc, restore, sell, serviceState, snapshot, type Pc } from './pc';

// 10 v0.22 BR-25 (review R1-3, R1-8, R1-16, R1-17, R1-20, R1-22): a refusal changes nothing. Every input is checked
// before S1; any error after S1 is an early end (staging) with the service started again; the last line is always the
// JSON result. S2 waits up to 60 s for the stop and starts a `stopping` service once it has stopped.

afterEach(cleanupPcs);

const pairArgs = (pc: Pc, pair: { db: string; config: string }, key: Buffer): string[] => [pair.db, pair.config, '--key-file', keyFile(pc, key)];
const noService = (rel: string): boolean => !rel.startsWith('fake-service') && rel !== join('run', 'operator.json') && rel !== join('run', 'operator.lock');

/** the PC's hub service running (a plain `--abort` with no journal starts it, A24-0) */
function running(pc: Pc): void {
  expect(restore(pc, ['--abort']).result?.msg).toBe('nothing_unfinished');
  expect(serviceState(pc)).toBe('running');
}

async function oldWithPair(): Promise<{ old: Pc; pair: { db: string; config: string } }> {
  const old = await provisionedPc();
  await sell(old, newLedger(), 2);
  return { old, pair: await makePair(old, join(old.root, 'stick')) };
}

/** the JSON result is the last line of the output (RB-7 §4) */
function lastLineIsResult(out: string): Record<string, unknown> {
  const lines = out.trim().split('\n');
  const last = lines.at(-1)!;
  const parsed = JSON.parse(last.slice(last.indexOf('{"level"'))) as Record<string, unknown>;
  expect(parsed.msg).toBeTypeOf('string');
  return parsed;
}

describe('[10 BR-25 R1-3] every input is checked before S1', () => {
  it('the reviewer\'s typo: one letter wrong in the path on a running hub → refused, named as missing; nothing written, the service still running; the corrected command works', async () => {
    const { old, pair } = await oldWithPair();
    const pc = newPc();
    running(pc);
    const before = snapshot(pc.home, noService);
    const typo = pair.db.replace('.sqlite.enc', '.sqlite.emc');
    const r = restore(pc, [typo, pair.config, '--key-file', keyFile(pc, old.key)], { answers: ['OLD HUB IS OFF'] });
    expect([r.status, r.result?.msg], r.out).toEqual([2, 'restore_file_missing']);
    expect(String(r.result?.reason)).toContain(typo);
    expect(r.out).not.toMatch(/\n\s+at /); // no stack trace
    lastLineIsResult(r.out);
    expect(journalOf(pc)).toBeNull();
    expect(serviceState(pc)).toBe('running');
    expect(snapshot(pc.home, (rel) => noService(rel) && !rel.startsWith('key-'))).toEqual(Object.fromEntries(Object.entries(before).filter(([k]) => !k.startsWith('key-'))));
    const ok = restore(pc, pairArgs(pc, pair, old.key), { answers: ['OLD HUB IS OFF'] });
    expect([ok.status, ok.result?.msg], ok.out).toEqual([0, 'restored']);
  });

  it('the config file of the pair missing, and a folder given as a file → refused before S1, the service running', async () => {
    const { old, pair } = await oldWithPair();
    const pc = newPc();
    running(pc);
    const gone = join(old.root, 'stick', 'nope.config.enc');
    const r1 = restore(pc, [pair.db, gone, '--key-file', keyFile(pc, old.key)]);
    expect([r1.status, r1.result?.msg]).toEqual([2, 'restore_file_missing']);
    const r2 = restore(pc, [pair.db, join(old.root, 'stick'), '--key-file', keyFile(pc, old.key)]);
    expect([r2.status, r2.result?.msg]).toEqual([2, 'restore_file_unreadable']);
    expect(journalOf(pc)).toBeNull();
    expect(serviceState(pc)).toBe('running');
  });

  it('--pre-migrate with a missing file → refused before S1', async () => {
    const old = await provisionedPc();
    running(old);
    const r = restore(old, ['--pre-migrate', join(old.home, 'backups', 'pre-migrate-0040-x.sqlite.enc'), '--no-start']);
    expect([r.status, r.result?.msg]).toEqual([2, 'restore_file_missing']);
    expect(journalOf(old)).toBeNull();
    expect(serviceState(old)).toBe('running');
  });
});

describe('[10 BR-25 R1-3, R1-22] a raw error after S1 → early end: journal cleared, the service started again, the JSON last line', () => {
  it.each(['S3', 'S4', 'S5', 'S6', 'S6.renamed', 'S6.flushed'])('a raw error at %s', async (point) => {
    const { old, pair } = await oldWithPair();
    const pc = newPc();
    running(pc);
    const configBefore = readFileSync(pc.configPath);
    const r = restore(pc, pairArgs(pc, pair, old.key), { answers: ['OLD HUB IS OFF'], env: { T14_THROW: point } });
    expect([r.status, r.result?.msg], r.out).toEqual([2, 'restore_refused']);
    expect(String(r.result?.reason)).toContain('EIO');
    expect(r.out).not.toMatch(/\n\s+at /);
    lastLineIsResult(r.out);
    expect(journalOf(pc)).toBeNull();
    expect(serviceState(pc)).toBe('running');
    expect(readFileSync(pc.configPath).equals(configBefore)).toBe(true);
    expect(dataFolders(pc)).toEqual(['data']);
    expect(readdirSync(pc.home).filter((n) => n.endsWith('.tmp'))).toEqual([]);
    const again = restore(pc, pairArgs(pc, pair, old.key), { answers: ['OLD HUB IS OFF'] });
    expect([again.status, again.result?.msg], again.out).toEqual([0, 'restored']);
  });

  it('after the switch a raw error is not an early end: rule R fails with a JSON line (exit 2), the same restore then finishes', async () => {
    const { old, pair } = await oldWithPair();
    const pc = newPc();
    restore(pc, pairArgs(pc, pair, old.key), { cut: 'S8', answers: ['OLD HUB IS OFF'] });
    expect(journalOf(pc)?.phase).toBe('switched');
    const r = restore(pc, pairArgs(pc, pair, old.key), { env: { T14_THROW: 'R.stopped' } });
    expect([r.status, r.result?.msg], r.out).toEqual([2, 'restore_refused']);
    lastLineIsResult(r.out);
    expect(journalOf(pc)?.phase).toBe('switched');
    const again = restore(pc, pairArgs(pc, pair, old.key));
    expect([again.status, again.result?.msg], again.out).toEqual([0, 'restored']);
  });
});

describe('[10 BR-25 R1-8] S2: the stop waited for; a stopping service started again', () => {
  it('Stop-Service fails by its time limit while the hub is still stopping (Windows) → S2 waits for stopped, the restore goes on', async () => {
    const { old, pair } = await oldWithPair();
    const pc = newPc();
    running(pc);
    const r = restore(pc, pairArgs(pc, pair, old.key), { answers: ['OLD HUB IS OFF'], env: { T14_STOP_SLOW: '20' } });
    expect([r.status, r.result?.msg], r.out).toEqual([0, 'restored']);
    expect(serviceState(pc)).toBe('running');
  });

  it('a stop that times out (still stopping after 60 s) → RESTORE_HUB_RUNNING early end; the service is started once it has stopped; journal cleared', async () => {
    const { old, pair } = await oldWithPair();
    const pc = newPc();
    running(pc);
    const r = restore(pc, pairArgs(pc, pair, old.key), { answers: ['OLD HUB IS OFF'], env: { T14_STOP_SLOW: '300' } });
    expect([r.status, r.result?.msg], r.out).toEqual([2, 'RESTORE_HUB_RUNNING']);
    lastLineIsResult(r.out);
    expect(journalOf(pc)).toBeNull();
    expect(serviceState(pc)).toBe('running');
    expect(dataFolders(pc)).toEqual(['data']);
  });

  it('a stop the service manager ignores → RESTORE_HUB_RUNNING early end after 60 s, the service still running, journal cleared', async () => {
    const { old, pair } = await oldWithPair();
    const pc = newPc();
    running(pc);
    const r = restore(pc, pairArgs(pc, pair, old.key), { answers: ['OLD HUB IS OFF'], env: { T14_STOP_FAILS: '1' } });
    expect([r.status, r.result?.msg], r.out).toEqual([2, 'RESTORE_HUB_RUNNING']);
    lastLineIsResult(r.out);
    expect(journalOf(pc)).toBeNull();
    expect(serviceState(pc)).toBe('running');
  });
});

describe('[10 BR-25 R1-16] S2 on Windows: a PID counts only when its executable is a hub or launcher binary', () => {
  const env = (os: 'win32' | 'linux'): CommandEnv => ({ home: os === 'win32' ? 'C:\\ProgramData\\PosHub' : '/var/lib/pos-hub', configPath: 'x', host: new FakeHost({ os }), out: process.stdout, wallNow: () => 0, monoNow: () => 0 });
  it('pos-hub.exe of app\\<v>, the launcher\'s node → hub; another program with a reused PID, an unreadable path → not', () => {
    const me = process.pid; // alive
    expect(hubPid(env('win32'), me, () => 'C:\\ProgramData\\PosHub\\app\\1.2.3\\pos-hub.exe')).toBe(true);
    expect(hubPid(env('win32'), me, () => 'c:\\programdata\\poshub\\APP\\1.2.3\\POS-HUB.EXE')).toBe(true);
    expect(hubPid(env('win32'), me, () => 'C:\\Program Files\\PosHub\\launcher\\node.exe')).toBe(true);
    expect(hubPid(env('win32'), me, () => 'C:\\Windows\\System32\\notepad.exe')).toBe(false);
    expect(hubPid(env('win32'), me, () => null)).toBe(false);
    expect(hubPid(env('win32'), 2 ** 22 + 12_345, () => 'C:\\ProgramData\\PosHub\\app\\1.2.3\\pos-hub.exe')).toBe(false); // dead
    expect(hubPid(env('linux'), me, () => '/var/lib/pos-hub/app/1.2.3/bin/node')).toBe(true);
    expect(hubPid(env('linux'), me, () => '/usr/bin/vim')).toBe(false);
  });
});

describe('[10 BR-25 R1-17] finishing a cut restore decrypts the config into <home>/tmp, never beside the backup', () => {
  it('a cut while R holds the decrypted config: nothing but the pair on the stick; the plain file under <home>/tmp; the next run removes it', async () => {
    const { old, pair } = await oldWithPair();
    const pc = newPc();
    restore(pc, pairArgs(pc, pair, old.key), { cut: 'S7.journal', answers: ['OLD HUB IS OFF'] });
    const stick = join(old.root, 'stick');
    const stickBefore = readdirSync(stick).sort();
    const cut = restore(pc, pairArgs(pc, pair, old.key), { cut: 'R.config.decrypted' });
    expect(cut.signal, cut.out).toBe('SIGKILL');
    expect(readdirSync(stick).sort()).toEqual(stickBefore);
    expect(readdirSync(join(pc.home, 'tmp')).length).toBe(1);
    const r = restore(pc, pairArgs(pc, pair, old.key));
    expect([r.status, r.result?.msg], r.out).toEqual([0, 'restored']);
    expect(readdirSync(join(pc.home, 'tmp'))).toEqual([]);
    expect(readdirSync(stick).sort()).toEqual(stickBefore);
  });
});

describe('[10 BR-25 R1-20] support use-folder: user_version before the stop; a late failure starts the service again', () => {
  const support = (pc: Pc, dir: string, pair: { db: string; config: string }, key: Buffer, env: Record<string, string> = {}) =>
    restore(pc, ['support', 'use-folder', dir, ...pairArgs(pc, pair, key)], { env });

  it('a folder newer than this build → RESTORE_BUILD_TOO_OLD before anything; the service still running', async () => {
    const { old, pair } = await oldWithPair();
    running(old);
    const db = openDb(join(liveDir(old), 'hub.sqlite'));
    db.pragma('user_version = 999');
    db.close();
    const before = snapshot(old.home, noService);
    const r = support(old, join(old.home, 'data'), pair, old.key);
    expect([r.status, r.result?.msg], r.out).toEqual([2, 'RESTORE_BUILD_TOO_OLD']);
    expect(snapshot(old.home, (rel) => noService(rel) && !rel.startsWith('key-'))).toEqual(Object.fromEntries(Object.entries(before).filter(([k]) => !k.startsWith('key-'))));
    expect(serviceState(old)).toBe('running');
  });

  it('a raw error after the stop → the service started again, the config unchanged, the JSON last line', async () => {
    const { old, pair } = await oldWithPair();
    running(old);
    const cfg = config(old);
    const r = support(old, join(old.home, 'data'), pair, old.key, { T14_THROW: 'support.stopped' });
    expect([r.status, r.result?.msg], r.out).toEqual([2, 'restore_refused']);
    lastLineIsResult(r.out);
    expect(config(old)).toEqual(cfg);
    expect(serviceState(old)).toBe('running');
  });
});

// 10 v0.23 BR-37 (review R2-4, R2-7): the key (the pair's config decrypts and names a branch), the backup's user_version
// (its header, read through the key) and every file are checked before S1; the early end never throws and always ends
// with the service started (a `stopping` one waited for up to 120 s, then started).
describe('[10 BR-37 R2-4] key, branch and user_version before S1 (review X4)', () => {
  const untouched = (pc: Pc, startsBefore: number, out: string): void => {
    expect(out).not.toContain('cut-point S1');
    expect(journalOf(pc)).toBeNull();
    expect(serviceState(pc)).toBe('running');
    expect(readService(pc.home).starts).toBe(startsBefore); // never stopped and started again
    expect(dataFolders(pc)).toEqual(['data']);
  };

  it('a well-formed key of another branch on a running hub → restore_backup_unreadable before the stop', async () => {
    const { pair } = await oldWithPair();
    const other = await provisionedPc('other');
    const pc = newPc();
    running(pc);
    const starts = readService(pc.home).starts;
    const r = restore(pc, pairArgs(pc, pair, other.key), { answers: ['OLD HUB IS OFF'] });
    expect([r.status, r.result?.msg], r.out).toEqual([2, 'restore_backup_unreadable']);
    lastLineIsResult(r.out);
    untouched(pc, starts, r.out);
    expect(existsSync(join(pc.home, 'tmp')) ? readdirSync(join(pc.home, 'tmp')) : []).toEqual([]); // no plaintext left
  });

  it('a backup newer than this build → RESTORE_BUILD_TOO_OLD before the stop', async () => {
    const old = await provisionedPc();
    await sell(old, newLedger(), 1);
    const db = openDb(join(liveDir(old), 'hub.sqlite'));
    db.pragma('user_version = 999');
    db.close();
    const pair = await makePair(old, join(old.root, 'stick'));
    const pc = newPc();
    running(pc);
    const starts = readService(pc.home).starts;
    const r = restore(pc, pairArgs(pc, pair, old.key), { answers: ['OLD HUB IS OFF'] });
    expect([r.status, r.result?.msg], r.out).toEqual([2, 'RESTORE_BUILD_TOO_OLD']);
    expect(r.result?.details).toMatchObject({ user_version: 999 });
    untouched(pc, starts, r.out);
  });

  it('a pair config with no provisioned branch → restore_backup_unreadable (branch) before the stop', async () => {
    const { old, pair } = await oldWithPair();
    const plain = join(old.root, 'no-branch.json');
    writeFileSync(plain, JSON.stringify({ cloud_base_url: 'https://cloud.example', http_port: 3000 }));
    const cfg = join(old.root, 'stick', 'no-branch.config.enc');
    await encryptFile(plain, cfg, old.key, randomBytes(12));
    const pc = newPc();
    running(pc);
    const starts = readService(pc.home).starts;
    const r = restore(pc, [pair.db, cfg, '--key-file', keyFile(pc, old.key)], { answers: ['OLD HUB IS OFF'] });
    expect([r.status, r.result?.msg], r.out).toEqual([2, 'restore_backup_unreadable']);
    expect(String(r.result?.reason)).toContain('branch');
    untouched(pc, starts, r.out);
  });

  it('--pre-migrate with a file newer than this build → RESTORE_BUILD_TOO_OLD before the stop', async () => {
    const old = await provisionedPc();
    const db = openDb(join(liveDir(old), 'hub.sqlite'));
    db.pragma('user_version = 999');
    db.close();
    const pair = await makePair(old, join(old.root, 'stick'));
    running(old);
    const starts = readService(old.home).starts;
    const r = restore(old, ['--pre-migrate', pair.db, '--no-start']);
    expect([r.status, r.result?.msg], r.out).toEqual([2, 'RESTORE_BUILD_TOO_OLD']);
    untouched(old, starts, r.out);
  });
});

describe('[10 BR-37 R2-7] the early end never throws and always starts the service', () => {
  it.each([500, 5_000])('a stop still `stopping` after S2\'s 60 s (%i polls of 250 ms) → early end; the service waited for up to 120 s, then started', async (polls) => {
    const { old, pair } = await oldWithPair();
    const pc = newPc();
    running(pc);
    const r = restore(pc, pairArgs(pc, pair, old.key), { answers: ['OLD HUB IS OFF'], env: { T14_STOP_SLOW: String(polls) } });
    expect([r.status, r.result?.msg], r.out).toEqual([2, 'RESTORE_HUB_RUNNING']);
    lastLineIsResult(r.out);
    expect(journalOf(pc)).toBeNull();
    expect(serviceState(pc)).toBe('running');
  });

  it('a delete in the early end fails with EBUSY (Defender holds the staged DB) → the item is left and named, the service started, JSON last line; the next run deletes it and restores', async () => {
    const { old, pair } = await oldWithPair();
    const pc = newPc();
    running(pc);
    const r = restore(pc, pairArgs(pc, pair, old.key), { answers: ['OLD HUB IS OFF'], env: { T14_THROW: 'S6.renamed', T14_RM_BUSY: '1' } });
    expect([r.status, r.result?.msg], r.out).toEqual([2, 'restore_refused']);
    lastLineIsResult(r.out);
    expect(r.out).not.toMatch(/\n\s+at /);
    expect(r.out).toMatch(/could not be deleted now \(EBUSY\)/);
    expect(serviceState(pc)).toBe('running');
    const left = dataFolders(pc).filter((n) => n !== 'data');
    expect(left).toHaveLength(1);
    expect(journalOf(pc)?.phase ?? 'none').toMatch(/^(done|none)$/); // the launcher starts the hub on `done` (A6a)
    const again = restore(pc, pairArgs(pc, pair, old.key), { answers: ['OLD HUB IS OFF'] });
    expect([again.status, again.result?.msg], again.out).toEqual([0, 'restored']);
    expect(dataFolders(pc)).not.toContain(left[0]);
  });
});
