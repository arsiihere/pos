/// <reference types="node" />
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FakeHost } from '../../src/host/fake';
import { activate } from '../../src/launcher/activate';
import { chooseBuild, dbAheadChoice, readCommitted, readCurrent } from '../../src/launcher/choose';
import { install, installLauncher, type InstallCtx } from '../../src/launcher/install';
import { takeOperatorLock } from '../../src/launcher/lock';
import { tempHome, WALL, writeApp, writeBuild } from './fixtures';

// 10 §3.2 A6f (`launcher install`, `launcher activate`), A6d (launcher_min, launcher.prev), A6b / A6g through them:
// T9's rows.

const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const c of cleanups.splice(0)) c();
});

class Cut extends Error {}

function ctx(home = tempHome(cleanups), o: Partial<InstallCtx> = {}): InstallCtx & { host: FakeHost; out: string[]; logs: Array<Record<string, unknown>> } {
  const out: string[] = [];
  const logs: Array<Record<string, unknown>> = [];
  let n = 0;
  return {
    home,
    os: 'linux',
    host: new FakeHost(),
    now: () => WALL,
    log: (e) => logs.push(e),
    configPath: join(home, 'config.json'),
    launcherVersion: '0.5.0',
    pid: 42,
    newToken: () => `tok-${++n}`,
    write: (t) => out.push(t),
    out,
    logs,
    ...o,
  } as InstallCtx & { host: FakeHost; out: string[]; logs: Array<Record<string, unknown>> };
}

function pkg(c: InstallCtx, build: number, spec: Parameters<typeof writeBuild>[1] = {}): string {
  const dir = join(c.home, 'incoming', `pos-hub-0.${build}.0-linux-x64`);
  rmSync(dir, { recursive: true, force: true });
  writeBuild(dir, { build, ...spec });
  return dir;
}

/** the app/ tree: every file with its sha256 (COMMITTED's `at` is fixed by the clock) */
function tree(home: string): Record<string, string> {
  const root = join(home, 'app');
  const out: Record<string, string> = {};
  for (const e of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!e.isFile()) continue;
    const p = join(e.parentPath, e.name);
    out[relative(root, p).split(sep).join('/')] = createHash('sha256').update(readFileSync(p)).digest('hex');
  }
  return out;
}

const journal = (home: string, phase: string, mode = 'pair'): void =>
  writeFileSync(join(home, 'run', 'restore-in-progress'), JSON.stringify({ id: 'r', mode, phase, staged_dir: join(home, 'data-r') }));

describe('[10 A6f] launcher install', () => {
  it('[BR-28] config missing and a data-<id> folder on the PC → exit 2 config_missing_with_data, no config, no build installed', async () => {
    const c = ctx();
    mkdirSync(join(c.home, 'data-01JRESTORED'), { recursive: true });
    expect(await install(c, [pkg(c, 11), '--seed', '{}'])).toBe(2);
    expect(c.out.join('')).toMatch(/^install refused: config_missing_with_data: .*data-01JRESTORED.*RB-7 §8/);
    expect(existsSync(c.configPath)).toBe(false);
    expect(existsSync(join(c.home, 'app/current.json'))).toBe(false);
  });

  it('first install: copies through .partial, verifies, COMMITTED seq 1, current.json, seed config, flush, operator lock released', async () => {
    const c = ctx();
    const p = pkg(c, 11);
    expect(await install(c, [p, '--seed', '{"maintenance_hour": 5}'])).toBe(0);
    expect(readCurrent(c)).toBe('0.11.0');
    expect(readCommitted(c, '0.11.0')).toEqual({ at: WALL, seq: 1 });
    expect(readFileSync(join(c.home, 'app/0.11.0/hub.mjs'), 'utf8')).toBe('// hub 11\n');
    expect(existsSync(join(c.home, 'app/0.11.0.partial'))).toBe(false);
    expect(JSON.parse(readFileSync(c.configPath, 'utf8'))).toMatchObject({ maintenance_hour: 5, min_client_version: '1.0.0' });
    expect(c.host.calls).toContain(`flushVolume ${join(c.home, 'app')}`);
    expect(existsSync(join(c.home, 'run/operator.json'))).toBe(false);
    expect(await new FakeHost().lock(join(c.home, 'run/operator.lock'))).not.toBeNull();
  });

  it('BR-5: alive() between every copied and checked file and during the busy-file retry waits', async () => {
    const files = Object.fromEntries(Array.from({ length: 5 }, (_, i) => [`lib/f${i}.js`, `// ${i}\n`]));
    let busy = 3;
    let beats = 0;
    const c = ctx(undefined, {
      sleep: () => undefined,
      alive: () => (beats += 1),
      copyFile: (from, to) => {
        if (from.endsWith('f2.js') && busy-- > 0) throw Object.assign(new Error('busy'), { code: 'EBUSY' });
        copyFileSync(from, to);
      },
    });
    const p = pkg(c, 11, { files });
    expect(await install(c, [p])).toBe(0);
    // 9 files copied (8 listed + manifest.json), 8 checked, 3 busy waits
    expect(beats).toBeGreaterThanOrEqual(9 + 8 + 3);
    expect(readFileSync(join(c.home, 'app/0.11.0/lib/f2.js'), 'utf8')).toBe('// 2\n');
  });

  it('install twice: the same end state (idempotent)', async () => {
    const c = ctx();
    const p = pkg(c, 11);
    expect(await install(c, [p])).toBe(0);
    const once = tree(c.home);
    expect(await install(c, [p])).toBe(0);
    expect(tree(c.home)).toEqual(once);
  });

  const STEPS = ['refused', 'seeded', 'prepared', 'copying', 'copied', 'committed', 'current', 'flushed', 'cleaned'];
  for (const step of STEPS) {
    it(`a cut after "${step}", then run again → the same end state as an uncut install`, async () => {
      const clean = ctx();
      writeApp(join(clean.home, 'app'), { build: 10, seq: 1 });
      writeFileSync(join(clean.home, 'app/current.json'), JSON.stringify({ version: '0.10.0' }));
      expect(await install(clean, [pkg(clean, 11), '--seed', '{}'])).toBe(0);
      const want = tree(clean.home);

      const c = ctx();
      writeApp(join(c.home, 'app'), { build: 10, seq: 1 });
      writeFileSync(join(c.home, 'app/current.json'), JSON.stringify({ version: '0.10.0' }));
      const p = pkg(c, 11);
      const cut = { ...c, afterStep: (s: string) => {
        if (s === step) throw new Cut(step);
      } };
      await expect(install(cut, [p, '--seed', '{}'])).rejects.toThrow(Cut);
      expect(await install(c, [p, '--seed', '{}'])).toBe(0);
      expect(tree(c.home)).toEqual(want);
    });
  }

  it('a leftover .bad / .partial of this version from an earlier cut is deleted first', async () => {
    const c = ctx();
    mkdirSync(join(c.home, 'app/0.11.0.partial'), { recursive: true });
    writeFileSync(join(c.home, 'app/0.11.0.partial/hub.mjs'), 'half');
    mkdirSync(join(c.home, 'app/0.11.0.bad'), { recursive: true });
    expect(await install(c, [pkg(c, 11)])).toBe(0);
    expect(readdirSync(join(c.home, 'app')).sort()).toEqual(['0.11.0', 'current.json']);
  });

  it('an existing folder with an empty manifest is damaged: replaced', async () => {
    const c = ctx();
    writeApp(join(c.home, 'app'), { build: 11, seq: 1 });
    writeFileSync(join(c.home, 'app/0.11.0/manifest.json'), '');
    expect(await install(c, [pkg(c, 11)])).toBe(0);
    expect(readFileSync(join(c.home, 'app/0.11.0/manifest.json'), 'utf8').length).toBeGreaterThan(0);
  });

  it('a damaged current folder (sha256 differs, same size) is renamed .bad and repaired', async () => {
    const c = ctx();
    const p = pkg(c, 11);
    expect(await install(c, [p])).toBe(0);
    writeFileSync(join(c.home, 'app/0.11.0/hub.mjs'), '// hub 99\n');
    const cut = { ...c, afterStep: (s: string) => {
      if (s === 'prepared') {
        expect(existsSync(join(c.home, 'app/0.11.0.bad'))).toBe(true);
        expect(existsSync(join(c.home, 'app/0.11.0'))).toBe(false);
      }
    } };
    expect(await install(cut, [p])).toBe(0);
    expect(readFileSync(join(c.home, 'app/0.11.0/hub.mjs'), 'utf8')).toBe('// hub 11\n');
    expect(existsSync(join(c.home, 'app/0.11.0.bad'))).toBe(false);
  });

  it('a damaged folder that is not current is deleted and copied again', async () => {
    const c = ctx();
    expect(await install(c, [pkg(c, 11)])).toBe(0);
    expect(await install(c, [pkg(c, 12)])).toBe(0);
    writeFileSync(join(c.home, 'app/0.11.0/hub.mjs'), '// hub 99\n');
    expect(await install(c, [pkg(c, 11)])).toBe(0);
    expect(readFileSync(join(c.home, 'app/0.11.0/hub.mjs'), 'utf8')).toBe('// hub 11\n');
    expect(readCurrent(c)).toBe('0.11.0');
  });

  it('refusals (exit 2, nothing written): other commit, dev build 0, test package without --allow-test, launcher_min, other OS, bad package', async () => {
    const c = ctx();
    expect(await install(c, [pkg(c, 11)])).toBe(0);
    const before = tree(c.home);
    expect(await install(c, [pkg(c, 11, { commit: 'd'.repeat(40) })])).toBe(2);
    expect(await install(c, [pkg(c, 0)])).toBe(2);
    expect(await install(c, [pkg(c, 0), '--allow-test'])).toBe(2);
    expect(await install(c, [pkg(c, 12, { test: true })])).toBe(2);
    expect(await install(c, [pkg(c, 13, { launcherMin: '0.6.0' })])).toBe(2);
    expect(await install(c, [pkg(c, 14, { os: 'win32' })])).toBe(2);
    const broken = pkg(c, 15);
    writeFileSync(join(broken, 'manifest.json'), '{');
    expect(await install(c, [broken])).toBe(2);
    expect(await install(c, [])).toBe(2);
    expect(tree(c.home)).toEqual(before);
    expect(c.out.join('')).toContain('launcher 0.6.0');
    expect(await install(c, [pkg(c, 12, { test: true }), '--allow-test'])).toBe(0);
  });

  it('a package file that does not match its manifest → exit 1, nothing points at a new folder', async () => {
    const c = ctx();
    expect(await install(c, [pkg(c, 11)])).toBe(0);
    const p = pkg(c, 12);
    writeFileSync(join(p, 'hub.mjs'), '// hub 77\n');
    expect(await install(c, [p])).toBe(1);
    expect(readCurrent(c)).toBe('0.11.0');
    expect(existsSync(join(c.home, 'app/0.12.0'))).toBe(false);
    expect(existsSync(join(c.home, 'app/0.12.0.partial'))).toBe(false);
  });

  it('refused during a restore in staging / aborting / done; allowed in switched / finishing', async () => {
    for (const phase of ['staging', 'aborting', 'done']) {
      const c = ctx();
      journal(c.home, phase);
      expect(await install(c, [pkg(c, 11)]), phase).toBe(2);
      expect(existsSync(join(c.home, 'app/0.11.0')), phase).toBe(false);
    }
    for (const phase of ['switched', 'finishing']) {
      const c = ctx();
      journal(c.home, phase);
      expect(await install(c, [pkg(c, 11)]), phase).toBe(0);
    }
  });

  it('an unreadable journal reads as absent (A6j): install goes on', async () => {
    const c = ctx();
    writeFileSync(join(c.home, 'run/restore-in-progress'), '');
    expect(await install(c, [pkg(c, 11)])).toBe(0);
    expect(readdirSync(join(c.home, 'run')).some((f) => f.startsWith('restore-in-progress.bad-'))).toBe(true);
  });

  it('going_back: the installer token repairs the old build in any journal phase; files only, current.json and COMMITTED stay', async () => {
    const c = ctx();
    expect(await install(c, [pkg(c, 11)])).toBe(0);
    expect(await install(c, [pkg(c, 12)])).toBe(0);
    writeFileSync(join(c.home, 'run/upgrade.json'), JSON.stringify({ phase: 'going_back', old: '0.11.0', file: 'f', force: false, damaged: false }));
    journal(c.home, 'staging', 'pre_migrate');
    writeFileSync(join(c.home, 'app/0.11.0/hub.mjs'), '// hub 99\n');
    const committed = readCommitted(c, '0.11.0');
    // without the token: refused
    expect(await install(c, [pkg(c, 11)])).toBe(2);
    const holder = await takeOperatorLock({ runDir: join(c.home, 'run'), host: new FakeHost(), now: () => WALL, log: () => undefined, pid: 1, newToken: () => 'installer' }, { kind: 'upgrade', command: 'launcher upgrade' });
    if (!holder.ok) throw new Error('lock');
    // another version is not the old build: refused even with the token
    expect(await install(c, [pkg(c, 13), '--lock', 'installer'])).toBe(2);
    expect(await install(c, [pkg(c, 11), '--lock', 'installer'])).toBe(0);
    expect(readFileSync(join(c.home, 'app/0.11.0/hub.mjs'), 'utf8')).toBe('// hub 11\n');
    expect(readCurrent(c)).toBe('0.12.0');
    expect(readCommitted(c, '0.11.0')).toEqual(committed);
    // the token is passed: the lock is still the installer's
    expect(existsSync(join(c.home, 'run/operator.json'))).toBe(true);
    holder.release();
  });

  it('OPERATOR_BUSY while another window holds the lock (exit 2)', async () => {
    const c = ctx();
    const holder = await takeOperatorLock({ runDir: join(c.home, 'run'), host: new FakeHost(), now: () => WALL, log: () => undefined, pid: 1, newToken: () => 't' }, { kind: 'restore', command: 'pos-hub restore' });
    if (!holder.ok) throw new Error('lock');
    expect(await install(c, [pkg(c, 11)])).toBe(2);
    expect(c.out.join('')).toContain('OPERATOR_BUSY');
    expect(c.out.join('')).toContain('pos-hub restore');
    holder.release();
  });

  it('a passed-lock child whose parent is gone stops before its next change (A6i, HA18-5)', async () => {
    const c = ctx();
    const holder = await takeOperatorLock({ runDir: join(c.home, 'run'), host: new FakeHost(), now: () => WALL, log: () => undefined, pid: 1, newToken: () => 'up' }, { kind: 'upgrade', command: 'u' });
    if (!holder.ok) throw new Error('lock');
    let gone = false;
    const child = { ...c, parent: { check: () => {
      if (gone) throw new Error('parent gone');
    } }, afterStep: (s: string) => {
      if (s === 'copied') gone = true;
    } };
    await expect(install(child, [pkg(c, 11), '--lock', 'up'])).rejects.toThrow('parent gone');
    expect(readCurrent(c)).toBeNull();
    holder.release();
  });

  it('reinstall over kept data: an existing config and app folder stay, the same build again', async () => {
    const c = ctx();
    expect(await install(c, [pkg(c, 11), '--seed', '{"maintenance_hour": 2}'])).toBe(0);
    writeFileSync(c.configPath, JSON.stringify({ ...JSON.parse(readFileSync(c.configPath, 'utf8')), provisioned: { branch_id: 'b' } }));
    const cfg = readFileSync(c.configPath, 'utf8');
    expect(await install(c, [pkg(c, 11), '--seed', '{"maintenance_hour": 6}'])).toBe(0);
    expect(readFileSync(c.configPath, 'utf8')).toBe(cfg);
    expect(readCurrent(c)).toBe('0.11.0');
  });

  it('downgrade to an existing folder: kept as it is, a new seq, current.json; REJECTED removed', async () => {
    const c = ctx();
    expect(await install(c, [pkg(c, 11)])).toBe(0);
    expect(await install(c, [pkg(c, 12)])).toBe(0);
    writeFileSync(join(c.home, 'app/0.11.0/REJECTED'), JSON.stringify({ at: WALL, reason: 'x' }));
    expect(await install(c, [pkg(c, 11)])).toBe(0);
    expect(readCurrent(c)).toBe('0.11.0');
    expect(readCommitted(c, '0.11.0')?.seq).toBe(3);
    expect(existsSync(join(c.home, 'app/0.11.0/REJECTED'))).toBe(false);
  });
});

describe('[10 A6f] launcher activate', () => {
  it('REJECTED on the current build, a new seq and current.json on the chosen one; never chosen by rule 3 or A6g', async () => {
    const c = ctx();
    expect(await install(c, [pkg(c, 11, { migrations: 40 })])).toBe(0);
    expect(await install(c, [pkg(c, 12, { migrations: 42 })])).toBe(0);
    expect(await activate(c, ['0.11.0', '--reason', 'install_failed'])).toBe(0);
    expect(JSON.parse(readFileSync(join(c.home, 'app/0.12.0/REJECTED'), 'utf8'))).toEqual({ at: WALL, reason: 'install_failed' });
    expect(readCommitted(c, '0.11.0')?.seq).toBe(3);
    expect(readCurrent(c)).toBe('0.11.0');
    expect(c.host.calls).toContain(`flushVolume ${join(c.home, 'app')}`);
    // lost current.json after the go-back → the old build (rule 3 never picks the REJECTED one)
    unlinkSync(join(c.home, 'app/current.json'));
    expect(chooseBuild(c)).toEqual({ version: '0.11.0' });
    expect(dbAheadChoice(c, 41, '0.11.0')).toBeNull();
  });

  it('refused (exit 2): a restore journal in any phase, a build that is not runnable, missing --reason, OPERATOR_BUSY', async () => {
    const c = ctx();
    expect(await install(c, [pkg(c, 11)])).toBe(0);
    expect(await install(c, [pkg(c, 12)])).toBe(0);
    for (const phase of ['staging', 'switched', 'finishing', 'aborting', 'done']) {
      journal(c.home, phase);
      expect(await activate(c, ['0.11.0', '--reason', 'x']), phase).toBe(2);
    }
    unlinkSync(join(c.home, 'run/restore-in-progress'));
    expect(await activate(c, ['0.99.0', '--reason', 'x'])).toBe(2);
    expect(await activate(c, ['0.11.0'])).toBe(2);
    expect(readCurrent(c)).toBe('0.12.0');
    expect(existsSync(join(c.home, 'app/0.12.0/REJECTED'))).toBe(false);
  });

  it('T9 HA8-1: 11 good → 12 fails → 13 installed by the third choice and fails → 11 is still there, the go-back reaches it', async () => {
    const c = ctx();
    expect(await install(c, [pkg(c, 11)])).toBe(0);
    writeFileSync(join(c.home, 'app/0.11.0/READY_ONCE'), JSON.stringify({ at: WALL }));
    // upgrade to 12 (I-3 step 2 writes upgrade.json; task 11b) — 12 migrates and fails
    writeFileSync(join(c.home, 'run/upgrade.json'), JSON.stringify({ from: '0.11.0', to: '0.12.0', phase: 'installing', started_at: WALL }));
    expect(await install(c, [pkg(c, 12)])).toBe(0);
    // "Install <13>" keeps the stored from; 12 never wrote READY_ONCE → REJECTED (I-3 step 0)
    writeFileSync(join(c.home, 'app/0.12.0/REJECTED'), JSON.stringify({ at: WALL, reason: 'not_ready' }));
    writeFileSync(join(c.home, 'run/upgrade.json'), JSON.stringify({ from: '0.11.0', to: '0.13.0', phase: 'installing', started_at: WALL }));
    expect(await install(c, [pkg(c, 13)])).toBe(0);
    expect(existsSync(join(c.home, 'app/0.11.0'))).toBe(true);
    expect(await activate(c, ['0.11.0', '--reason', 'install_failed'])).toBe(0);
    expect(readCurrent(c)).toBe('0.11.0');
    expect(chooseBuild(c)).toEqual({ version: '0.11.0' });
  });
});

describe('[10 A6d] launcher folder and launcher.prev', () => {
  function launcherPkg(c: InstallCtx, build: number, script: string): string {
    return pkg(c, build, { files: { 'launcher/launcher.mjs': script } });
  }

  it('first install: the package launcher (launcher.mjs + its Node) into the launcher folder; no launcher.prev', () => {
    const c = ctx();
    const dir = join(c.home, 'lib/launcher');
    installLauncher(c, launcherPkg(c, 11, 'L1'), dir);
    expect(readFileSync(join(dir, 'launcher.mjs'), 'utf8')).toBe('L1');
    expect(readFileSync(join(dir, 'node'), 'utf8')).toBe('node binary of build 11');
    expect((statSync(join(dir, 'node')).mode & 0o111) !== 0).toBe(true);
    expect(existsSync(`${dir}.prev`)).toBe(false);
  });

  it('a different launcher keeps the installed one as launcher.prev (one generation); the same one again never does (HA17-10)', () => {
    const c = ctx();
    const dir = join(c.home, 'lib/launcher');
    installLauncher(c, launcherPkg(c, 11, 'L1'), dir);
    installLauncher(c, launcherPkg(c, 11, 'L1'), dir);
    expect(existsSync(`${dir}.prev`)).toBe(false);
    installLauncher(c, launcherPkg(c, 12, 'L2'), dir);
    expect(readFileSync(join(`${dir}.prev`, 'launcher.mjs'), 'utf8')).toBe('L1');
    expect(readFileSync(join(dir, 'launcher.mjs'), 'utf8')).toBe('L2');
    installLauncher(c, launcherPkg(c, 12, 'L2'), dir);
    expect(readFileSync(join(`${dir}.prev`, 'launcher.mjs'), 'utf8')).toBe('L1');
    installLauncher(c, launcherPkg(c, 13, 'L3'), dir);
    expect(readFileSync(join(`${dir}.prev`, 'launcher.mjs'), 'utf8')).toBe('L2');
  });

  it('Windows: the Node copy is pos-hub-launcher.exe', () => {
    const c = ctx(undefined, { os: 'win32' });
    const dir = join(c.home, 'PosHub/launcher');
    const p = join(c.home, 'incoming/w');
    writeBuild(p, { build: 11, os: 'win32', files: { 'launcher/launcher.mjs': 'LW' } });
    installLauncher(c, p, dir);
    expect(readdirSync(dir).sort()).toEqual(['launcher.mjs', 'pos-hub-launcher.exe']);
  });
});

