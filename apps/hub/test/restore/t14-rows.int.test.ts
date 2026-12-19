import { chmodSync, chownSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.setConfig({ testTimeout: 180_000 });
import { openDb } from '../../src/db/connection';
import { createLinuxHost } from '../../src/host/linux';
import {
  bootOnce,
  cleanupPcs,
  config,
  dataFolders,
  journalOf,
  keyFile,
  liveDir,
  makePair,
  missingCount,
  newLedger,
  newPc,
  provisionedPc,
  restore,
  sell,
  serviceState,
  snapshot,
  type Pc,
} from './pc';

// 10 v0.20 T14 rows besides the cut matrix (t14-cuts): refusals, A6i, A6j, rule R's table, A24c, A3g, A24-L.

afterEach(cleanupPcs);

// the operator lock's files (A6i: the lock file is made before any question; operator.json is removed at the end)
const noService = (rel: string): boolean => !rel.startsWith('fake-service') && rel !== join('run', 'operator.json') && rel !== join('run', 'operator.lock');

async function oldWithPair(o: { sales?: number } = {}): Promise<{ old: Pc; pair: { db: string; config: string } }> {
  const old = await provisionedPc();
  await sell(old, newLedger(), o.sales ?? 2);
  return { old, pair: await makePair(old, join(old.root, 'stick')) };
}

const pairArgs = (pc: Pc, pair: { db: string; config: string }, key: Buffer): string[] => [pair.db, pair.config, '--key-file', keyFile(pc, key)];

describe('T14 refusals write nothing', () => {
  it('a key whose check group fails → refused before anything (no journal, service untouched)', async () => {
    const { old, pair } = await oldWithPair();
    const pc = newPc();
    const before = snapshot(pc.home);
    const bad = join(pc.root, 'bad-key.txt');
    writeFileSync(bad, 'ABCD-EFGH');
    const r = restore(pc, [pair.db, pair.config, '--key-file', bad], { answers: ['OLD HUB IS OFF'] });
    expect([r.status, r.result?.msg]).toEqual([2, 'restore_key_invalid']);
    expect(snapshot(pc.home, noService)).toEqual(before);
    expect(serviceState(pc)).toBe('stopped');
    void old;
  });

  // 10 v0.23 BR-37 (R2-4): another key and a backup newer than this build are refused before S1 (they were early ends)
  it.each([
    ['another key (check group right)', 'key', 'restore_backup_unreadable'],
    ['build too old (backup user_version above this build)', 'build', 'RESTORE_BUILD_TOO_OLD'],
  ])('%s → refused before S1: exit 2, no journal, nothing written, the service untouched', async (_name, kind, msg) => {
    const old = await provisionedPc();
    await sell(old, newLedger(), 2);
    if (kind === 'build') {
      const db = openDb(join(liveDir(old), 'hub.sqlite'));
      db.pragma('user_version = 999');
      db.close();
    }
    const pair = await makePair(old, join(old.root, 'stick'));
    const pc = newPc();
    const before = snapshot(pc.home);
    const r = restore(pc, pairArgs(pc, pair, kind === 'key' ? randomBytes(32) : old.key), { answers: ['OLD HUB IS OFF'] });
    expect([r.status, r.result?.msg], r.out).toEqual([2, msg]);
    expect(r.out).not.toContain('cut-point S1');
    expect(journalOf(pc)).toBeNull();
    expect(snapshot(pc.home, (rel) => noService(rel) && !rel.startsWith('key-'))).toEqual(before);
    expect(serviceState(pc)).toBe('stopped');
  });

  it.each([
    ['OLD HUB IS OFF not typed', 'old_hub', 'restore_refused'],
    ['not enough disk space', 'disk', 'restore_disk_space'],
    ['the wrong count of newer events', 'count', 'restore_refused'],
  ])('%s → early end: exit 2, nothing left, the config and the live set unchanged, the service started', async (_name, kind, msg) => {
    const old = await provisionedPc();
    await sell(old, newLedger(), 2);
    const pair = await makePair(old, join(old.root, 'stick'));
    const pc = kind === 'count' ? old : newPc();
    if (kind === 'count') await sell(old, newLedger(), 1);
    const liveBefore = snapshot(join(pc.home, 'data'));
    const configBefore = readFileSync(pc.configPath);
    const key = old.key;
    const answers = kind === 'old_hub' ? ['no'] : kind === 'count' ? ['1', 'OLD HUB IS OFF'] : ['OLD HUB IS OFF'];
    // cut right before the early end starts the service: nothing of the live set was touched by the restore
    const cutRun = restore(pc, pairArgs(pc, pair, key), { answers, cut: 'end.done', env: kind === 'disk' ? { T14_FREE: '1' } : {} });
    expect(cutRun.signal, cutRun.out).toBe('SIGKILL');
    expect(cutRun.out).toContain(kind === 'old_hub' ? 'cut-point S5' : 'cut-point end');
    expect(snapshot(join(pc.home, 'data'))).toEqual(liveBefore);
    expect(readFileSync(pc.configPath).equals(configBefore)).toBe(true);
    expect(dataFolders(pc)).toEqual(['data']);
    expect(restore(pc, ['--abort']).status).toBe(0); // the done journal: service started, journal removed
    expect(journalOf(pc)).toBeNull();
    const r = restore(pc, pairArgs(pc, pair, key), { answers, env: kind === 'disk' ? { T14_FREE: '1' } : {} });
    expect([r.status, r.result?.msg], r.out).toEqual([2, msg]);
    expect(readFileSync(pc.configPath).equals(configBefore)).toBe(true);
    expect(dataFolders(pc)).toEqual(['data']);
    expect(readdirSync(pc.home).filter((n) => n.endsWith('.tmp'))).toEqual([]);
    expect(journalOf(pc)).toBeNull();
    expect(serviceState(pc)).toBe('running');
  });

  it('the CLI has no --undo and no "use this folder": usage, exit 2, nothing written', async () => {
    const pc = newPc();
    const before = snapshot(pc.home);
    for (const args of [['--undo'], ['--use-folder', join(pc.home, 'data')], ['--abort', 'x']]) {
      const r = restore(pc, args);
      expect([r.status, r.result?.msg]).toEqual([2, 'usage']);
    }
    expect(snapshot(pc.home)).toEqual(before);
  });
});

describe('T14 A24-0 start / continue', () => {
  it('a leftover done journal → the service is started, the journal removed, no second hold (HA10-5)', async () => {
    const { old, pair } = await oldWithPair();
    const pc = newPc();
    const ok = restore(pc, pairArgs(pc, pair, old.key), { cut: 'S8.done', answers: ['OLD HUB IS OFF'] });
    expect(ok.signal).toBe('SIGKILL'); // journal already removed: write a done one as a cut in an early end would leave
    mkdirSync(join(pc.home, 'run'), { recursive: true });
    writeFileSync(
      join(pc.home, 'run', 'restore-in-progress'),
      JSON.stringify({ id: 'x1', mode: 'pair', inputs: [], force: false, damaged: false, live_before: null, staged_dir: join(pc.home, 'data-x1'), phase: 'done', hold: false, prior: null, backup_max_seq: null, backup_at: null }),
    );
    const r = restore(pc, ['--abort']);
    expect(r.status, r.out).toBe(0);
    expect(journalOf(pc)).toBeNull();
    expect(serviceState(pc)).toBe('running');
    const b = await bootOnce(pc);
    expect(b.events.filter((e) => e === 'HubRestored')).toHaveLength(1);
  });

  it('aborting → RESTORE_UNFINISHED; staging with other files → RESTORE_UNFINISHED; nothing written', async () => {
    const { old, pair } = await oldWithPair();
    const other = await makePair(old, join(old.root, 'stick2'));
    const pc = newPc();
    restore(pc, pairArgs(pc, pair, old.key), { cut: 'S5', answers: ['OLD HUB IS OFF'] });
    const before = snapshot(pc.home, noService);
    const r = restore(pc, pairArgs(pc, other, old.key), { answers: ['OLD HUB IS OFF'] });
    expect([r.status, r.result?.msg]).toEqual([2, 'RESTORE_UNFINISHED']);
    expect(snapshot(pc.home, noService)).toEqual(before);
    const j = journalOf(pc)!;
    writeFileSync(join(pc.home, 'run', 'restore-in-progress'), JSON.stringify({ ...j, phase: 'aborting' }));
    const before2 = snapshot(pc.home, noService);
    const r2 = restore(pc, pairArgs(pc, pair, old.key), { answers: ['OLD HUB IS OFF'] });
    expect([r2.status, r2.result?.msg]).toEqual([2, 'RESTORE_UNFINISHED']);
    expect(snapshot(pc.home, noService)).toEqual(before2);
    expect(restore(pc, ['--abort']).status).toBe(0);
    expect(dataFolders(pc)).toEqual(['data']);
  });

  it('(0) upgrade.json going_back and no installer token → RESTORE_GO_BACK_OPEN, nothing written; a plain --abort is refused too', async () => {
    const { old, pair } = await oldWithPair();
    const pc = newPc();
    mkdirSync(join(pc.home, 'run'), { recursive: true });
    writeFileSync(join(pc.home, 'run', 'upgrade.json'), JSON.stringify({ phase: 'going_back', from: '0.11.0', to: '0.12.0', old: '0.11.0' }));
    const before = snapshot(pc.home, noService);
    for (const args of [pairArgs(pc, pair, old.key), ['--abort']]) {
      const r = restore(pc, args, { answers: ['OLD HUB IS OFF'] });
      expect([r.status, r.result?.msg]).toEqual([2, 'RESTORE_GO_BACK_OPEN']);
      expect(snapshot(pc.home, noService)).toEqual(before);
    }
  });
});

describe('T14 A6j: unreadable run files are renamed and read as absent', () => {
  it.each([
    ['restore-in-progress', ''],
    ['restore-in-progress', '{not json'],
    ['restore-in-progress', '{"id":"x"}'],
    ['child.json', ''],
    ['upgrade.json', '[]'],
    ['launcher.json', ''],
  ])('%s = %j → renamed .bad-<time>, logged run_file_bad, the restore runs and the hub starts held', async (name, body) => {
    const { old, pair } = await oldWithPair();
    const pc = newPc();
    mkdirSync(join(pc.home, 'run'), { recursive: true });
    writeFileSync(join(pc.home, 'run', name), body);
    const r = restore(pc, pairArgs(pc, pair, old.key), { answers: ['OLD HUB IS OFF'] });
    expect(r.status, r.out).toBe(0);
    expect(r.out).toContain(`"msg":"run_file_bad","name":"${name}"`);
    expect(readdirSync(join(pc.home, 'run')).some((n) => n.startsWith(`${name}.bad-`))).toBe(true);
    expect((await bootOnce(pc)).held).toBe(true);
  });
});

describe('T14 A6i operator lock', () => {
  it('a second window → OPERATOR_BUSY with the command and its start; a child given the token runs (lock held)', async () => {
    const { old, pair } = await oldWithPair();
    const pc = newPc();
    const run = join(pc.home, 'run');
    mkdirSync(run, { recursive: true });
    const lock = await createLinuxHost().lock(join(run, 'operator.lock'));
    expect(lock).not.toBeNull();
    try {
      writeFileSync(join(run, 'operator.json'), JSON.stringify({ token: 'tok-1', pid: process.pid, kind: 'upgrade', command: 'launcher upgrade', started_at: 1_762_000_000_000 }));
      const before = snapshot(pc.home, (rel) => !rel.startsWith('fake-service'));
      const busy = restore(pc, pairArgs(pc, pair, old.key), { answers: ['OLD HUB IS OFF'] });
      expect([busy.status, busy.result?.msg]).toEqual([2, 'OPERATOR_BUSY']);
      expect(busy.result?.details).toEqual({ command: 'launcher upgrade', started_at: 1_762_000_000_000 });
      expect(snapshot(pc.home, (rel) => !rel.startsWith('fake-service'))).toEqual(before);
      const wrong = restore(pc, [...pairArgs(pc, pair, old.key), '--lock', 'tok-2'], { answers: ['OLD HUB IS OFF'] });
      expect(wrong.result?.msg).toBe('OPERATOR_BUSY');
      const child = restore(pc, [...pairArgs(pc, pair, old.key), '--lock', 'tok-1'], { answers: ['OLD HUB IS OFF'] });
      expect(child.status, child.out).toBe(0);
      // the child neither took nor released the lock: operator.json is the holder's
      expect(JSON.parse(readFileSync(join(run, 'operator.json'), 'utf8')).token).toBe('tok-1');
    } finally {
      lock!.release();
    }
  });

  it('HA18-5: a child given the token stops before its next change when its parent is gone (IPC disconnect)', async () => {
    const { old, pair } = await oldWithPair();
    const pc = newPc();
    const run = join(pc.home, 'run');
    mkdirSync(run, { recursive: true });
    const lock = await createLinuxHost().lock(join(run, 'operator.lock'));
    try {
      writeFileSync(join(run, 'operator.json'), JSON.stringify({ token: 'tok-9', pid: process.pid, kind: 'upgrade', command: 'launcher upgrade', started_at: 1 }));
      const child = spawn(process.execPath, ['--import', 'tsx', fileURLToPath(new URL('./restore-child.ts', import.meta.url)), ...pairArgs(pc, pair, old.key), '--lock', 'tok-9'], {
        cwd: fileURLToPath(new URL('../..', import.meta.url)),
        env: { ...process.env, POS_HUB_HOME: pc.home, POS_HUB_CONFIG: pc.configPath, POS_HUB_TEST: '1' }, // BR-41: --key-file in a test build
        stdio: ['pipe', 'pipe', 'pipe', 'ipc'],
      });
      let out = '';
      child.stdout!.on('data', (c: Buffer) => (out += c.toString()));
      const exited = new Promise<number | null>((resolve) => child.once('exit', (code) => resolve(code)));
      await vi.waitFor(() => expect(out).toContain('OLD HUB IS OFF'), { timeout: 60_000, interval: 100 });
      child.disconnect(); // the installer is gone
      await new Promise((r) => setTimeout(r, 200));
      child.stdin!.end('OLD HUB IS OFF\n');
      expect(await exited).toBe(1);
      expect(out).toContain('"msg":"parent_gone"');
      expect(journalOf(pc)?.phase).toBe('staging');
      expect(dataFolders(pc).filter((n) => !n.endsWith('.tmp'))).toEqual(['data']); // S6 never ran (only staged_dir.tmp)
    } finally {
      lock!.release();
    }
  });

  it('a holder killed with SIGKILL frees the lock: the next window runs and removes the leftover operator.json', async () => {
    const { old, pair } = await oldWithPair();
    const pc = newPc();
    restore(pc, pairArgs(pc, pair, old.key), { cut: 'S5', answers: ['OLD HUB IS OFF'] });
    expect(existsSync(join(pc.home, 'run', 'operator.json'))).toBe(true);
    const r = restore(pc, pairArgs(pc, pair, old.key), { answers: ['OLD HUB IS OFF'] });
    expect(r.status, r.out).toBe(0);
    expect(existsSync(join(pc.home, 'run', 'operator.json'))).toBe(false);
  });
});

describe('T14 rule R', () => {
  it('a cut between the switched journal write and the config write → the continue does S7 again; new PC: held (HA17-3)', async () => {
    const { old, pair } = await oldWithPair();
    const pc = newPc();
    restore(pc, pairArgs(pc, pair, old.key), { cut: 'S7.journal', answers: ['OLD HUB IS OFF'] });
    expect(journalOf(pc)?.phase).toBe('switched');
    expect(config(pc).provisioned).toBeUndefined();
    const r = restore(pc, pairArgs(pc, pair, old.key));
    expect(r.status, r.out).toBe(0);
    expect(config(pc).provisioned).toMatchObject({ branch_id: 'branch-1' });
    expect((await bootOnce(pc)).held).toBe(true);
  });

  it('S7a: after the switch the staged DB is empty → staged again with a new id, the failed folder kept, previous-config.json still the pre-restore config (HA11-5)', async () => {
    const { old, pair } = await oldWithPair();
    const pc = newPc();
    const original = readFileSync(pc.configPath);
    restore(pc, pairArgs(pc, pair, old.key), { cut: 'S8', answers: ['OLD HUB IS OFF'] });
    const first = liveDir(pc);
    writeFileSync(join(first, 'hub.sqlite'), '');
    const r = restore(pc, pairArgs(pc, pair, old.key), { answers: ['OLD HUB IS OFF'] });
    expect(r.status, r.out).toBe(0);
    const second = liveDir(pc);
    expect(second).not.toBe(first);
    expect(existsSync(first)).toBe(true);
    expect(readFileSync(join(second, 'previous-config.json')).equals(original)).toBe(true);
    expect((await bootOnce(pc)).held).toBe(true);
  });

  it('HA11-5: a restage cut again at each of its steps → previous-config.json is the pre-restore config every time', async () => {
    const { old, pair } = await oldWithPair();
    const pc = newPc();
    const original = readFileSync(pc.configPath);
    restore(pc, pairArgs(pc, pair, old.key), { cut: 'S8', answers: ['OLD HUB IS OFF'] });
    writeFileSync(join(liveDir(pc), 'hub.sqlite'), '');
    for (const cut of ['S3', 'S6.renamed', 'S6.done', 'S7.journal']) {
      restore(pc, pairArgs(pc, pair, old.key), { cut, answers: ['OLD HUB IS OFF'] });
      const j = journalOf(pc)!;
      expect(j.phase).toBe('switched');
      const staged = String(j.staged_dir);
      if (existsSync(join(staged, 'previous-config.json'))) expect(readFileSync(join(staged, 'previous-config.json')).equals(original)).toBe(true);
    }
    const r = restore(pc, pairArgs(pc, pair, old.key), { answers: ['OLD HUB IS OFF'] });
    expect(r.status, r.out).toBe(0);
    expect(readFileSync(join(liveDir(pc), 'previous-config.json')).equals(original)).toBe(true);
    expect((await bootOnce(pc)).held).toBe(true);
  });

  it('a restage with a wrong key → the journal stays switched, the service stopped, exit 2; the right key finishes', async () => {
    const { old, pair } = await oldWithPair();
    const pc = newPc();
    restore(pc, pairArgs(pc, pair, old.key), { cut: 'S7.journal', answers: ['OLD HUB IS OFF'] });
    rmSync(join(String(journalOf(pc)!.staged_dir), 'hub.sqlite'));
    const before = journalOf(pc);
    const bad = restore(pc, pairArgs(pc, pair, randomBytes(32)), { answers: ['OLD HUB IS OFF'] });
    expect([bad.status, bad.result?.msg], bad.out).toEqual([2, 'restore_backup_unreadable']);
    expect(journalOf(pc)).toEqual(before);
    expect(serviceState(pc)).toBe('stopped');
    const good = restore(pc, pairArgs(pc, pair, old.key), { answers: ['OLD HUB IS OFF'] });
    expect(good.status, good.out).toBe(0);
    expect((await bootOnce(pc)).held).toBe(true);
  });

  it('a second run re-checks the key: after the switch another key is refused before anything changes', async () => {
    const { old, pair } = await oldWithPair();
    const pc = newPc();
    restore(pc, pairArgs(pc, pair, old.key), { cut: 'S8', answers: ['OLD HUB IS OFF'] });
    const before = snapshot(pc.home, noService);
    const r = restore(pc, pairArgs(pc, pair, randomBytes(32)));
    expect([r.status, r.result?.msg]).toEqual([2, 'restore_key_invalid']);
    expect(snapshot(pc.home, noService)).toEqual(before);
  });

  it('HA11-1: switched, the staged DB lost and the backup file now damaged → another good pair goes forward, held, the hub starts', async () => {
    const { old, pair } = await oldWithPair();
    const newer = await makePair(old, join(old.root, 'stick2'));
    const pc = newPc();
    restore(pc, pairArgs(pc, pair, old.key), { cut: 'S8', answers: ['OLD HUB IS OFF'] });
    rmSync(join(liveDir(pc), 'hub.sqlite'));
    writeFileSync(pair.db, 'damaged');
    const again = restore(pc, pairArgs(pc, pair, old.key), { answers: ['OLD HUB IS OFF'] });
    expect(again.status).toBe(2);
    expect(journalOf(pc)?.phase).toBe('switched');
    const r = restore(pc, pairArgs(pc, newer, old.key), { answers: ['OLD HUB IS OFF'] });
    expect(r.status, r.out).toBe(0);
    expect((await bootOnce(pc)).held).toBe(true);
  });

  it('continuing after S7 issues a new link (S8, HA17-12)', async () => {
    const { old, pair } = await oldWithPair();
    const pc = newPc();
    restore(pc, pairArgs(pc, pair, old.key), { cut: 'S8.ready', answers: ['OLD HUB IS OFF'] });
    const r = restore(pc, pairArgs(pc, pair, old.key));
    expect(r.status, r.out).toBe(0);
    expect(r.out).toContain('http://localhost:3000/admin/bootstrap#t=');
    expect(r.out).toContain('http://192.168.10.2:3000/admin/bootstrap#t=');
  });

  it('HA12-6: a hub booting during R is waited for, never stopped; still booting at the limit → exit 2, the service left running', async () => {
    const { old, pair } = await oldWithPair();
    const pc = newPc();
    restore(pc, pairArgs(pc, pair, old.key), { cut: 'S8.finishing', answers: ['OLD HUB IS OFF'] });
    writeFileSync(join(pc.home, 'fake-service.json'), JSON.stringify({ state: 'running', pid: 4_000_099, starts: 9, boots: [] }));
    writeFileSync(join(pc.home, 'run', 'boot.json'), JSON.stringify({ pid: process.pid, version: '0.0.0', step: 3, migration: null, at: 1 }));
    const r = restore(pc, pairArgs(pc, pair, old.key));
    expect([r.status, r.result?.msg]).toEqual([2, 'RESTORE_HUB_RUNNING']);
    expect(serviceState(pc)).toBe('running');
    expect(journalOf(pc)?.phase).toBe('finishing');
  });

  it('HA12-5: a failed R over a hub that booted on the restored folder → the service is started again before exit 2', async () => {
    const { old, pair } = await oldWithPair();
    const pc = newPc();
    restore(pc, pairArgs(pc, pair, old.key), { cut: 'S8.ready', answers: ['OLD HUB IS OFF'] });
    const damaged = { db: join(pc.root, 'other.sqlite.enc'), config: pair.config };
    writeFileSync(damaged.db, 'not a backup');
    const r = restore(pc, pairArgs(pc, damaged, old.key), { answers: ['OLD HUB IS OFF'] });
    expect(r.status, r.out).toBe(2);
    expect(serviceState(pc)).toBe('running');
    expect(journalOf(pc)?.phase).toBe('finishing');
  });
});

describe('T14 A24c first boot', () => {
  it('restored.json unreadable before the first boot → the hub refuses (restored_json_unreadable); the same restore stages again → held, starts', async () => {
    const { old, pair } = await oldWithPair();
    const pc = newPc();
    restore(pc, pairArgs(pc, pair, old.key), { cut: 'S8.finishing', answers: ['OLD HUB IS OFF'] });
    writeFileSync(join(liveDir(pc), 'restored.json'), '{');
    await expect(bootOnce(pc)).rejects.toMatchObject({ message: 'restored_json_unreadable', fix: 'pos-hub restore <the same files>' });
    const r = restore(pc, pairArgs(pc, pair, old.key), { answers: ['OLD HUB IS OFF'] });
    expect(r.status, r.out).toBe(0);
    expect((await bootOnce(pc)).held).toBe(true);
  });

  it('HA14-5: an unreadable restored.json after HubRestored → R deletes it, the same pair finishes', async () => {
    const { old, pair } = await oldWithPair();
    const pc = newPc();
    restore(pc, pairArgs(pc, pair, old.key), { cut: 'S8.ready', answers: ['OLD HUB IS OFF'] });
    const folder = liveDir(pc);
    writeFileSync(join(folder, 'restored.json'), 'garbage');
    await expect(bootOnce(pc)).rejects.toMatchObject({ message: 'restored_json_unreadable' });
    const r = restore(pc, pairArgs(pc, pair, old.key));
    expect(r.status, r.out).toBe(0);
    expect(liveDir(pc)).toBe(folder);
    expect(existsSync(join(folder, 'restored.json'))).toBe(false);
    const b = await bootOnce(pc);
    expect(b.held).toBe(true);
    expect(b.events.filter((e) => e === 'HubRestored')).toHaveLength(1);
  });

  it('HA11-4: a restored DB shorter than the backup in finishing → restored_db_short; the restore stages again → held', async () => {
    const { old, pair } = await oldWithPair();
    const pc = newPc();
    restore(pc, pairArgs(pc, pair, old.key), { cut: 'S8.finishing', answers: ['OLD HUB IS OFF'] });
    const folder = liveDir(pc);
    const db = openDb(join(folder, 'hub.sqlite'));
    db.exec('DROP TRIGGER events_no_delete');
    db.exec('DELETE FROM events WHERE seq > 1');
    db.close();
    await expect(bootOnce(pc)).rejects.toMatchObject({ message: 'restored_db_short' });
    const r = restore(pc, pairArgs(pc, pair, old.key), { answers: ['OLD HUB IS OFF'] });
    expect(r.status, r.out).toBe(0);
    expect(liveDir(pc)).not.toBe(folder);
    expect((await bootOnce(pc)).held).toBe(true);
  });

  it('HA15-1: a 0-byte restored DB in finishing → db_missing; the same restore finishes it, held', async () => {
    const { old, pair } = await oldWithPair();
    const pc = newPc();
    restore(pc, pairArgs(pc, pair, old.key), { cut: 'S8.finishing', answers: ['OLD HUB IS OFF'] });
    writeFileSync(join(liveDir(pc), 'hub.sqlite'), '');
    await expect(bootOnce(pc)).rejects.toMatchObject({ message: 'db_missing' });
    const r = restore(pc, pairArgs(pc, pair, old.key), { answers: ['OLD HUB IS OFF'] });
    expect(r.status, r.out).toBe(0);
    expect((await bootOnce(pc)).held).toBe(true);
  });
});

describe('T14 A3g, S4, S6', () => {
  it.each(['missing', '0 bytes'])('a pair restore on a PC whose live DB is %s → finishes, held', async (how) => {
    const { old, pair } = await oldWithPair();
    const pc = await provisionedPc('lost');
    const db = join(liveDir(pc), 'hub.sqlite');
    rmSync(db);
    if (how === '0 bytes') writeFileSync(db, '');
    const r = restore(pc, pairArgs(pc, pair, old.key), { answers: ['OLD HUB IS OFF'] });
    expect(r.status, r.out).toBe(0);
    expect((await bootOnce(pc)).held).toBe(true);
    if (how === 'missing') expect(existsSync(db)).toBe(false);
    else expect(statSync(db).size).toBe(0);
  });

  it.each(['missing', 'empty'])('config %s → DAMAGED typed; finishes held with the backup config', async (how) => {
    const { old, pair } = await oldWithPair();
    const pc = newPc();
    if (how === 'missing') rmSync(pc.configPath);
    else writeFileSync(pc.configPath, '');
    const refused = restore(pc, pairArgs(pc, pair, old.key), { answers: ['no'] });
    expect([refused.status, refused.result?.msg], refused.out).toEqual([2, 'restore_refused']);
    expect(journalOf(pc)).toBeNull();
    const r = restore(pc, pairArgs(pc, pair, old.key), { answers: ['DAMAGED', 'OLD HUB IS OFF'] });
    expect(r.status, r.out).toBe(0);
    expect(config(pc).provisioned).toMatchObject({ branch_id: 'branch-1' });
    expect(existsSync(join(liveDir(pc), 'previous-config.json'))).toBe(how === 'empty');
    expect((await bootOnce(pc)).held).toBe(true);
  });

  it('a data-<id>.tmp left by a cut is not read by S4; apk\\ is copied from the live folder', async () => {
    const { old, pair } = await oldWithPair();
    const pc = newPc();
    mkdirSync(join(pc.home, 'data', 'apk'), { recursive: true });
    writeFileSync(join(pc.home, 'data', 'apk', 'tablet-7.apk'), 'apk-bytes');
    mkdirSync(join(pc.home, 'data-zzz.tmp'));
    writeFileSync(join(pc.home, 'data-zzz.tmp', 'hub.sqlite'), 'garbage that S4 would call damaged');
    const r = restore(pc, pairArgs(pc, pair, old.key), { answers: ['OLD HUB IS OFF'] });
    expect(r.status, r.out).toBe(0);
    expect(r.out).not.toContain('data-zzz.tmp');
    expect(readFileSync(join(liveDir(pc), 'apk', 'tablet-7.apk'), 'utf8')).toBe('apk-bytes');
  });

  it('a second restore of the same branch on the PC: the earlier restored folder is named with its count and never deleted', async () => {
    const ledger = newLedger();
    const old = await provisionedPc();
    await sell(old, ledger, 3);
    const pair = await makePair(old, join(old.root, 'stick'));
    const pc = newPc();
    expect(restore(pc, pairArgs(pc, pair, old.key), { answers: ['OLD HUB IS OFF'] }).status).toBe(0);
    const first = liveDir(pc);
    await bootOnce(pc); // the restored hub runs: its folder now has events the backup lacks
    const count = String(await missingCount(pc, pair.db, old.key));
    const r = restore(pc, pairArgs(pc, pair, old.key), { answers: [count, 'OLD HUB IS OFF'] });
    expect(r.status, r.out).toBe(0);
    expect(liveDir(pc)).not.toBe(first);
    expect(existsSync(join(first, 'hub.sqlite'))).toBe(true);
    expect((await bootOnce(pc)).held).toBe(true);
    expect(await sell(pc, ledger, 1)).toBe('held');
    expect(ledger.repeats()).toEqual([]);
  });
});

describe('T14 A24-L', () => {
  // This row drives the real root → hub-user split (chown to another uid, the worker under that uid): it needs root.
  // Cloud sessions run the gate as root and run it; the GitHub runner is not root, so there it does not run (it failed
  // there with EPERM on the test's own chown, not on the restore). Status board: the CI form is open (sudo job).
  it.runIf(process.getuid?.() === 0)('Linux worker uid: root drives the service, every file of the restore belongs to the owner of POS_HUB_HOME', async () => {
    const { old, pair } = await oldWithPair();
    const pc = newPc();
    const NOBODY = 65534;
    const own = (p: string): void => {
      chownSync(p, NOBODY, NOBODY);
      if (statSync(p).isDirectory()) for (const n of readdirSync(p)) own(join(p, n));
    };
    for (const p of [pc.home, pair.db, pair.config, join(old.root, 'stick')]) own(p);
    for (const p of [pc.root, old.root]) chmodSync(p, 0o755); // the hub user reaches its home and the stick
    const key = keyFile(pc, old.key);
    chownSync(key, NOBODY, NOBODY);
    const r = restore(pc, [pair.db, pair.config, '--key-file', key], { answers: ['OLD HUB IS OFF'], env: { T14_ROOT: '1' } });
    expect(r.status, r.out).toBe(0);
    const folder = liveDir(pc);
    for (const p of [pc.configPath, folder, join(folder, 'hub.sqlite'), join(folder, 'restored.json').replace('restored.json', 'STAGED')]) {
      expect(statSync(p).uid, p).toBe(NOBODY);
    }
  });
});
