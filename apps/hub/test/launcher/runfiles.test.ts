/// <reference types="node" />
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync as renameReal, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FakeHost } from '../../src/host/fake';
import { RUN_FILE_NAMES, readRunFile, removeRunFile, writeRunFile, type RunCtx } from '../../src/launcher/runfiles';

// 10 §3.2 A6j (T14's A6j rows, unit level): a run file that cannot be parsed (0 bytes, bad JSON, wrong shape) is renamed
// to `<name>.bad-<time>`, logged `run_file_bad`, and read as absent; the journal is always read as absent too.

const WALL = Date.UTC(2026, 11, 19, 10, 15, 30, 123);
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function ctx(): RunCtx & { logs: Array<Record<string, unknown>> } {
  const dir = mkdtempSync(join(tmpdir(), 'pos-launcher-run-'));
  dirs.push(dir);
  const runDir = join(dir, 'run');
  mkdirSync(runDir);
  const logs: Array<Record<string, unknown>> = [];
  return { runDir, host: new FakeHost(), now: () => WALL, log: (e) => logs.push(e), sleep: () => undefined, logs };
}

const GOOD: Record<(typeof RUN_FILE_NAMES)[number], unknown> = {
  'restore-in-progress': { id: 'r1', mode: 'pair', phase: 'staging', staged_dir: '/x/data-r1' },
  'upgrade.json': { from: '0.11.0', to: '0.12.0', phase: 'installing', started_at: WALL },
  'operator.json': { token: 't', pid: 5, kind: 'install', command: 'launcher install', started_at: WALL },
  'child.json': { launcher_pid: 4, pid: 5, version: '0.11.0', started_at: WALL },
  'boot.json': { pid: 5, version: '0.11.0', step: 3, migration: null, at: WALL },
  'clock-ok': { at: WALL },
  'clock-restart': { at: WALL },
  'last-stop': { at: WALL },
  ready: { version: '0.11.0', pid: 5 },
  'db-ahead.json': { user_version: 40 },
  'launcher.json': { version: '0.11.0', pid: 4 },
};

describe('[10 A6j] unreadable run files', () => {
  it('reads every good run file as written; an absent one is null', () => {
    const c = ctx();
    for (const name of RUN_FILE_NAMES) {
      expect(readRunFile(c, name)).toBeNull();
      writeRunFile(c, name, GOOD[name] as never);
      expect(readRunFile(c, name)).toEqual(GOOD[name]);
    }
    expect(c.logs).toEqual([]);
  });

  const BAD: Array<[string, string]> = [
    ['0 bytes', ''],
    ['bad JSON', '{"phase": "stag'],
    ['wrong shape', '[1,2,3]'],
    ['wrong field', '{"phase": 7, "pid": "x", "at": "x", "version": 3, "user_version": "x", "token": 1}'],
  ];
  for (const name of RUN_FILE_NAMES) {
    for (const [what, text] of BAD) {
      it(`${name}: ${what} → renamed ${name}.bad-<time>, logged run_file_bad, read as absent`, () => {
        const c = ctx();
        writeFileSync(join(c.runDir, name), text);
        expect(readRunFile(c, name)).toBeNull();
        expect(existsSync(join(c.runDir, name))).toBe(false);
        const bad = readdirSync(c.runDir).filter((f) => f.startsWith(`${name}.bad-`));
        expect(bad).toEqual([`${name}.bad-20261219T101530123Z`]);
        expect(readFileSync(join(c.runDir, bad[0]!), 'utf8')).toBe(text);
        expect(c.logs).toEqual([expect.objectContaining({ level: 50, msg: 'run_file_bad', name })]);
        // read again: still absent, nothing more renamed
        expect(readRunFile(c, name)).toBeNull();
        expect(c.logs).toHaveLength(1);
      });
    }
  }

  it('the journal: a known phase with an unknown mode is a wrong shape (absent, always)', () => {
    const c = ctx();
    writeFileSync(join(c.runDir, 'restore-in-progress'), JSON.stringify({ mode: 'other', phase: 'finishing' }));
    expect(readRunFile(c, 'restore-in-progress')).toBeNull();
    writeFileSync(join(c.runDir, 'restore-in-progress'), JSON.stringify({ mode: 'pair', phase: 'somewhere' }));
    expect(readRunFile(c, 'restore-in-progress')).toBeNull();
    expect(readdirSync(c.runDir).filter((f) => f.startsWith('restore-in-progress.bad-'))).toHaveLength(2);
  });

  it('a second bad file in the same millisecond gets its own name', () => {
    const c = ctx();
    writeFileSync(join(c.runDir, 'ready'), '');
    readRunFile(c, 'ready');
    writeFileSync(join(c.runDir, 'ready'), 'x');
    readRunFile(c, 'ready');
    expect(readdirSync(c.runDir).filter((f) => f.startsWith('ready.bad-')).sort()).toEqual(['ready.bad-20261219T101530123Z', 'ready.bad-20261219T101530123Z-1']);
  });

  it('a rename refused by EPERM / EBUSY is retried as A9a (up to 10 s); past that the file still reads as absent', () => {
    const c = ctx();
    writeFileSync(join(c.runDir, 'child.json'), '');
    let refusals = 3;
    const slept: number[] = [];
    const busy = { ...c, sleep: (ms: number) => slept.push(ms), rename: (from: string, to: string) => {
      if (refusals-- > 0) throw Object.assign(new Error('busy'), { code: 'EBUSY' });
      return renameReal(from, to);
    } };
    expect(readRunFile(busy, 'child.json')).toBeNull();
    expect(slept).toEqual([100, 100, 100]);
    expect(existsSync(join(c.runDir, 'child.json'))).toBe(false);

    writeFileSync(join(c.runDir, 'ready'), '');
    const stuck = { ...c, sleep: () => undefined, rename: () => {
      throw Object.assign(new Error('perm'), { code: 'EPERM' });
    } };
    expect(readRunFile(stuck, 'ready')).toBeNull();
    expect(existsSync(join(c.runDir, 'ready'))).toBe(true);
    expect(c.logs.map((l) => l.msg)).toContain('run_file_rename_failed');
  });

  it('removeRunFile: absent is fine', () => {
    const c = ctx();
    removeRunFile(c, 'ready');
    writeRunFile(c, 'ready', { version: '0.1.0', pid: 1 });
    removeRunFile(c, 'ready');
    expect(existsSync(join(c.runDir, 'ready'))).toBe(false);
  });
});
