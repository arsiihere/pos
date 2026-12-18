/// <reference types="node" />
import { existsSync, mkdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FakeHost } from '../../src/host/fake';
import { candidates, chooseBuild, cleanupApps, dbAheadChoice, isRunnable, readCurrent, writeCurrent, type AppCtx } from '../../src/launcher/choose';
import { tempHome, WALL, writeApp } from './fixtures';

// 10 §3.2 A6b (which build runs), A6g (DB ahead), A6e (cleanup): T9's choice rows, T22.

const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const c of cleanups.splice(0)) c();
});

function ctx(o: { os?: 'linux' | 'win32' } = {}): AppCtx & { logs: Array<Record<string, unknown>> } {
  const logs: Array<Record<string, unknown>> = [];
  return { home: tempHome(cleanups), os: o.os ?? 'linux', host: new FakeHost(), now: () => WALL, log: (e) => logs.push(e), logs };
}
const app = (c: AppCtx): string => join(c.home, 'app');

describe('[10 A6b] runnable and candidate', () => {
  it('runnable = folder, manifest for this OS, every listed file with its size', () => {
    const c = ctx();
    const v = writeApp(app(c), { build: 11, seq: 1 });
    expect(isRunnable(c, v)).toBe(true);
    expect(isRunnable(c, '0.99.0')).toBe(false);
    writeFileSync(join(app(c), v, 'hub.mjs'), 'changed length!!');
    expect(isRunnable(c, v)).toBe(false);
    const w = writeApp(app(c), { build: 12, seq: 2, os: 'win32' });
    expect(isRunnable(c, w)).toBe(false);
    expect(isRunnable({ ...c, os: 'win32' }, w)).toBe(true);
    const x = writeApp(app(c), { build: 13, seq: 3 });
    unlinkSync(join(app(c), x, 'bin/node'));
    expect(isRunnable(c, x)).toBe(false);
  });

  it('an empty manifest = damaged; a manifest without files = damaged', () => {
    const c = ctx();
    const v = writeApp(app(c), { build: 11, seq: 1 });
    writeFileSync(join(app(c), v, 'manifest.json'), '');
    expect(isRunnable(c, v)).toBe(false);
    writeFileSync(join(app(c), v, 'manifest.json'), JSON.stringify({ version: v, os: 'linux', files: {} }));
    expect(isRunnable(c, v)).toBe(false);
  });

  it('candidates: runnable, COMMITTED, not REJECTED; highest seq first', () => {
    const c = ctx();
    writeApp(app(c), { build: 11, seq: 1 });
    writeApp(app(c), { build: 12, seq: 3 });
    writeApp(app(c), { build: 13, seq: 4, rejected: 'install_failed' });
    writeApp(app(c), { build: 14 }); // not committed
    writeFileSync(join(app(c), '0.11.0', 'COMMITTED'), JSON.stringify({ at: WALL, seq: 5 }));
    expect(candidates(c).map((b) => [b.version, b.seq])).toEqual([
      ['0.11.0', 5],
      ['0.12.0', 3],
    ]);
  });
});

describe('[10 A6b] build choice', () => {
  it('rule 2: current.json names a runnable build → that build, even when REJECTED or not committed', () => {
    const c = ctx();
    writeApp(app(c), { build: 11, seq: 1 });
    writeApp(app(c), { build: 12 });
    writeCurrent(c, '0.12.0');
    expect(chooseBuild(c)).toEqual({ version: '0.12.0' });
    expect(c.logs).toEqual([]);
  });

  it('rule 3: current.json lost / unreadable / not runnable → highest-seq candidate, logged, current.json rewritten', () => {
    const c = ctx();
    writeApp(app(c), { build: 11, seq: 2 });
    writeApp(app(c), { build: 12, seq: 3, rejected: 'install_failed' });
    writeApp(app(c), { build: 10, seq: 1 });
    expect(chooseBuild(c)).toEqual({ version: '0.11.0' });
    expect(readCurrent(c)).toBe('0.11.0');
    expect(c.logs).toEqual([expect.objectContaining({ level: 50, msg: 'current_json_fallback', chosen: '0.11.0' })]);
    writeFileSync(join(app(c), 'current.json'), '{bad');
    expect(chooseBuild(c)).toEqual({ version: '0.11.0' });
    writeCurrent(c, '0.13.0');
    expect(chooseBuild(c)).toEqual({ version: '0.11.0' });
  });

  it('rule 4: nothing runnable → null, no_runnable_build', () => {
    const c = ctx();
    writeApp(app(c), { build: 12, seq: 3, rejected: 'x' });
    expect(chooseBuild(c)).toBeNull();
    expect(c.logs.at(-1)).toMatchObject({ level: 50, msg: 'no_runnable_build' });
  });
});

describe('[10 A6g] DB ahead', () => {
  it('the highest-seq candidate with migrations_count ≥ user_version; never REJECTED; never the build that exited 4', () => {
    const c = ctx();
    writeApp(app(c), { build: 11, seq: 1, migrations: 40 });
    writeApp(app(c), { build: 12, seq: 2, migrations: 42 });
    writeApp(app(c), { build: 13, seq: 3, migrations: 45, rejected: 'install_failed' });
    writeApp(app(c), { build: 14, seq: 4, migrations: 41 });
    expect(dbAheadChoice(c, 42, '0.14.0')).toBe('0.12.0');
    expect(dbAheadChoice(c, 40, '0.14.0')).toBe('0.12.0');
    expect(dbAheadChoice(c, 40, '0.12.0')).toBe('0.14.0');
    expect(dbAheadChoice(c, 42, '0.12.0')).toBeNull();
    expect(dbAheadChoice(c, 45, '0.14.0')).toBeNull();
  });
});

describe('[10 A6e, A6i] cleanup (T22)', () => {
  it('keeps current, upgrade.json from / to / old, the 2 highest-seq candidates; deletes the rest and stray .partial / .bad', () => {
    const c = ctx();
    for (let b = 1; b <= 8; b += 1) writeApp(app(c), { build: b, seq: b });
    writeCurrent(c, '0.1.0');
    writeFileSync(join(c.home, 'run', 'upgrade.json'), JSON.stringify({ phase: 'going_back', old: '0.2.0', file: 'x' }));
    mkdirSync(join(app(c), '0.9.0.partial'));
    mkdirSync(join(app(c), '0.3.0.bad'));
    cleanupApps(c);
    expect(existsSync(join(app(c), '0.1.0'))).toBe(true);
    expect(existsSync(join(app(c), '0.2.0'))).toBe(true);
    for (const v of ['0.3.0', '0.4.0', '0.5.0', '0.6.0']) expect(existsSync(join(app(c), v)), v).toBe(false);
    expect(existsSync(join(app(c), '0.7.0'))).toBe(true);
    expect(existsSync(join(app(c), '0.8.0'))).toBe(true);
    expect(existsSync(join(app(c), '0.9.0.partial'))).toBe(false);
    expect(existsSync(join(app(c), '0.3.0.bad'))).toBe(false);
    expect(existsSync(join(app(c), 'current.json'))).toBe(true);
  });

  it('upgrade.json from / to in any phase are kept', () => {
    const c = ctx();
    for (let b = 1; b <= 6; b += 1) writeApp(app(c), { build: b, seq: b });
    writeCurrent(c, '0.6.0');
    writeFileSync(join(c.home, 'run', 'upgrade.json'), JSON.stringify({ from: '0.1.0', to: '0.2.0', phase: 'served', started_at: WALL }));
    cleanupApps(c);
    expect(['0.1.0', '0.2.0', '0.3.0', '0.4.0', '0.5.0', '0.6.0'].filter((v) => existsSync(join(app(c), v)))).toEqual(['0.1.0', '0.2.0', '0.5.0', '0.6.0']);
  });

  it('REJECTED is kept until 2 newer candidates exist', () => {
    const c = ctx();
    writeApp(app(c), { build: 1, seq: 1 });
    writeApp(app(c), { build: 2, seq: 2 });
    writeApp(app(c), { build: 3, seq: 3, rejected: 'install_failed' });
    writeApp(app(c), { build: 4, seq: 4 });
    writeCurrent(c, '0.4.0');
    cleanupApps(c);
    expect(existsSync(join(app(c), '0.3.0'))).toBe(true);
    writeApp(app(c), { build: 5, seq: 5 });
    writeCurrent(c, '0.5.0');
    cleanupApps(c);
    expect(existsSync(join(app(c), '0.3.0'))).toBe(false);
    expect(existsSync(join(app(c), '0.1.0'))).toBe(false);
    expect(existsSync(join(app(c), '0.2.0'))).toBe(false);
  });

  it('a delete re-reads the pointers first: current.json changed meanwhile → that folder is kept', () => {
    const c = ctx();
    for (let b = 1; b <= 4; b += 1) writeApp(app(c), { build: b, seq: b });
    writeCurrent(c, '0.4.0');
    let first = true;
    const racing: AppCtx = {
      ...c,
      beforeDelete: () => {
        if (!first) return;
        first = false;
        writeFileSync(join(app(c), 'current.json'), JSON.stringify({ version: '0.1.0' }));
        writeFileSync(join(c.home, 'run', 'upgrade.json'), JSON.stringify({ phase: 'installing', from: '0.2.0', to: '0.4.0', started_at: WALL }));
      },
    };
    cleanupApps(racing);
    expect(existsSync(join(app(c), '0.1.0'))).toBe(true);
    expect(existsSync(join(app(c), '0.2.0'))).toBe(true);
  });

  it('never deletes the folder config.data_dir names (A6i)', () => {
    const c = ctx();
    for (let b = 1; b <= 4; b += 1) writeApp(app(c), { build: b, seq: b });
    writeCurrent(c, '0.4.0');
    writeFileSync(join(c.home, 'config.json'), JSON.stringify({ data_dir: join(app(c), '0.1.0') }));
    cleanupApps({ ...c, configPath: join(c.home, 'config.json') });
    expect(existsSync(join(app(c), '0.1.0'))).toBe(true);
    expect(existsSync(join(app(c), '0.2.0'))).toBe(false);
    rmSync(join(c.home, 'config.json'));
    expect(JSON.parse(readFileSync(join(app(c), 'current.json'), 'utf8'))).toEqual({ version: '0.4.0' });
  });
});
