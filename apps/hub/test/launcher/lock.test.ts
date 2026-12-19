/// <reference types="node" />
import { spawn, type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { FakeHost } from '../../src/host/fake';
import { ParentGone, takeOperatorLock, watchParent, type LockCtx } from '../../src/launcher/lock';
import { WALL } from './fixtures';

// 10 §3.2 A6i (T14's A6i rows): two files — `run/operator.lock` held by host.lock() for the whole command,
// `run/operator.json` { token, pid, kind, command, started_at } written right after and removed before the release;
// OPERATOR_BUSY naming the holder; a new holder removes a leftover operator.json; `--lock <token>` passing (token equal
// and the lock held → accepted, nothing taken or released); a passed child stops before its next change once its
// parent is gone (IPC disconnect); 300 starts of two processes → one holder; a killed holder frees the lock.

const dirs: string[] = [];
const procs: ChildProcess[] = [];
afterEach(() => {
  for (const p of procs.splice(0)) if (p.exitCode === null) p.kill('SIGKILL');
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function runDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'pos-lock-'));
  dirs.push(dir);
  mkdirSync(join(dir, 'run'));
  return join(dir, 'run');
}

let tokens = 0;
function ctx(dir: string, host = new FakeHost(), pid = 100): LockCtx & { logs: Array<Record<string, unknown>> } {
  const logs: Array<Record<string, unknown>> = [];
  return { runDir: dir, host, now: () => WALL, log: (e) => logs.push(e), pid, newToken: () => `token-${++tokens}`, logs };
}

describe('[10 A6i] operator lock (in process, FakeHost)', () => {
  it('takes the lock, writes operator.json, refuses a second holder with OPERATOR_BUSY naming the command; release removes operator.json first', async () => {
    const dir = runDir();
    const a = await takeOperatorLock(ctx(dir), { kind: 'install', command: 'launcher install /pkg' });
    expect(a.ok).toBe(true);
    if (!a.ok) return;
    expect(JSON.parse(readFileSync(join(dir, 'operator.json'), 'utf8'))).toEqual({ token: a.token, pid: 100, kind: 'install', command: 'launcher install /pkg', started_at: WALL });
    const b = await takeOperatorLock(ctx(dir, new FakeHost(), 200), { kind: 'activate', command: 'launcher activate 0.1.0' });
    expect(b).toMatchObject({ ok: false, code: 'OPERATOR_BUSY', holder: { command: 'launcher install /pkg', started_at: WALL } });
    if (b.ok) return;
    expect(b.message).toContain('launcher install /pkg');
    expect(b.message).toContain('close that window, then run again');
    a.release();
    expect(existsSync(join(dir, 'operator.json'))).toBe(false);
    const c = await takeOperatorLock(ctx(dir), { kind: 'activate', command: 'x' });
    expect(c.ok).toBe(true);
  });

  it('busy without a readable operator.json → "another window"; an unreadable one is renamed (A6j)', async () => {
    const dir = runDir();
    const host = new FakeHost();
    const held = await host.lock(join(dir, 'operator.lock'));
    writeFileSync(join(dir, 'operator.json'), '');
    const c = ctx(dir);
    const b = await takeOperatorLock(c, { kind: 'install', command: 'x' });
    expect(b).toMatchObject({ ok: false, code: 'OPERATOR_BUSY', holder: null });
    if (!b.ok) expect(b.message).toContain('another window');
    expect(c.logs).toEqual([expect.objectContaining({ msg: 'run_file_bad', name: 'operator.json' })]);
    held!.release();
  });

  it('a new holder removes a leftover operator.json before anything else (HA18-5)', async () => {
    const dir = runDir();
    writeFileSync(join(dir, 'operator.json'), JSON.stringify({ token: 'old', pid: 9, kind: 'restore', command: 'old', started_at: 1 }));
    const a = await takeOperatorLock(ctx(dir), { kind: 'install', command: 'new' });
    expect(a.ok).toBe(true);
    expect(JSON.parse(readFileSync(join(dir, 'operator.json'), 'utf8'))).toMatchObject({ command: 'new' });
    if (a.ok) a.release();
  });

  for (const os of ['linux', 'win32'] as const) {
    it(`${os}: a child given the token reads operator.json while the lock is held, takes and releases nothing (HA17-1)`, async () => {
      const dir = runDir();
      const holder = await takeOperatorLock(ctx(dir, new FakeHost({ os })), { kind: 'upgrade', command: 'launcher upgrade' });
      if (!holder.ok) throw new Error('not taken');
      // Windows: the holder's helper opened operator.lock with FileShare.None, so nobody else can read it; the child
      // must not need to (here: not even a file)
      rmSync(join(dir, 'operator.lock'), { force: true });
      mkdirSync(join(dir, 'operator.lock'));
      const child = await takeOperatorLock(ctx(dir, new FakeHost({ os }), 300), { kind: 'activate', command: 'launcher activate', token: holder.token });
      expect(child).toMatchObject({ ok: true, passed: true, token: holder.token });
      if (child.ok) child.release();
      expect(existsSync(join(dir, 'operator.json'))).toBe(true);
      expect(await new FakeHost({ os }).lock(join(dir, 'operator.lock'))).toBeNull();
      holder.release();
    });
  }

  it('a token is refused when it differs from operator.json or when the lock is not held', async () => {
    const dir = runDir();
    const holder = await takeOperatorLock(ctx(dir), { kind: 'upgrade', command: 'u' });
    if (!holder.ok) throw new Error('not taken');
    expect(await takeOperatorLock(ctx(dir), { kind: 'activate', command: 'a', token: 'wrong' })).toMatchObject({ ok: false, code: 'OPERATOR_BUSY' });
    holder.release();
    // the holder is gone; its token in a stale operator.json is no pass
    writeFileSync(join(dir, 'operator.json'), JSON.stringify({ token: holder.token, pid: 1, kind: 'upgrade', command: 'u', started_at: 1 }));
    expect(await takeOperatorLock(ctx(dir), { kind: 'activate', command: 'a', token: holder.token })).toMatchObject({ ok: false, code: 'OPERATOR_BUSY' });
    // and the try-lock did not keep the lock
    expect(await new FakeHost().lock(join(dir, 'operator.lock'))).not.toBeNull();
  });

  it('watchParent: after IPC disconnect check() throws ParentGone (the child stops before its next change)', () => {
    const proc = new EventEmitter() as EventEmitter & { connected?: boolean };
    proc.connected = true;
    const watch = watchParent(proc);
    expect(() => watch.check()).not.toThrow();
    proc.emit('disconnect');
    expect(() => watch.check()).toThrow(ParentGone);
    // no IPC channel at all (started through a wrapper): nothing to watch
    const none = watchParent(new EventEmitter());
    expect(() => none.check()).not.toThrow();
  });
});

describe('[10 A6i] operator lock between real processes (Linux host, flock)', () => {
  let script = '';
  const work = mkdtempSync(join(tmpdir(), 'pos-lock-bundle-'));
  beforeAll(async () => {
    script = join(work, 'lock-proc.mjs');
    await build({
      entryPoints: [fileURLToPath(new URL('./lock-proc.ts', import.meta.url))],
      outfile: script,
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node22',
      logLevel: 'warning',
    });
  });
  afterAll(() => rmSync(work, { recursive: true, force: true }));

  function start(dir: string, token?: string): { proc: ChildProcess; line: Promise<string> } {
    const proc = spawn(process.execPath, [script, dir, ...(token === undefined ? [] : [token])], { stdio: ['ignore', 'pipe', 'inherit'] });
    procs.push(proc);
    const line = new Promise<string>((resolve, reject) => {
      let out = '';
      proc.stdout!.on('data', (chunk: Buffer) => {
        out += chunk.toString('utf8');
        const nl = out.indexOf('\n');
        if (nl >= 0) resolve(out.slice(0, nl));
      });
      proc.once('exit', (code) => {
        if (!out.includes('\n')) reject(new Error(`lock-proc exited ${String(code)} without a line`));
      });
    });
    return { proc, line };
  }

  const killed = (p: ChildProcess): Promise<void> =>
    new Promise((resolve) => {
      if (p.exitCode !== null || p.signalCode !== null) return resolve();
      p.once('exit', () => resolve());
      p.kill('SIGKILL');
    });

  it('300 starts of two processes → exactly one holder each time; the killed holder frees the lock (HA16-5)', async () => {
    const dir = runDir();
    for (let round = 0; round < 300; round += 1) {
      const a = start(dir);
      const b = start(dir);
      const lines = await Promise.all([a.line, b.line]);
      const holders = lines.filter((l) => l.startsWith('locked '));
      expect(holders, `round ${round}: ${lines.join(' | ')}`).toHaveLength(1);
      expect(lines.filter((l) => l.startsWith('busy ')), `round ${round}`).toHaveLength(1);
      await Promise.all([killed(a.proc), killed(b.proc)]);
    }
  }, 600_000);

  it('a child process given the token while the holder lives → passed; after the holder is killed → refused', async () => {
    const dir = runDir();
    const holder = start(dir);
    const line = await holder.line;
    const token = line.split(' ')[1]!;
    expect(await start(dir, token).line).toBe('passed');
    await killed(holder.proc);
    expect(await start(dir, token).line).toMatch(/^busy /);
  }, 60_000);
});
