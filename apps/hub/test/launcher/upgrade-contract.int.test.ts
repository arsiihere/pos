/// <reference types="node" />
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { randomBytes } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openDb } from '../../src/db/connection';
import { createLinuxHost } from '../../src/host/linux';
import { readCurrent } from '../../src/launcher/choose';
import { upgrade, type UpgradeDeps } from '../../src/launcher/upgrade';
import { encryptFile } from '../../src/lib/crypto-file';
import { bootOnce, cleanupPcs, liveDir, newLedger, provisionedPc, sell, type Ledger, type Pc } from '../restore/pc';
import { versionOf, WALL, writeApp, writeBuild } from './fixtures';
import { Installer, keyOf, readJson, World } from './upgrade-fixtures';

vi.setConfig({ testTimeout: 300_000 });

// 10 v0.20 §6.4 I-3 steps 0, d, e, f, h (A10, A24a, A24b, A3g), status AD-8: the one command contract between the
// launcher (consumer) and the hub (producer), proved on **real** hub subcommands. Two test builds assembled from this
// checkout: `bin/node` runs this Node with tsx; `hub.mjs` runs the real `src/cli.ts` (`db-version`, `verify-backup`,
// `newer-data`, `booted`) and, for `restore`, the real `runRestoreCommand` through T14's restore-child (the same command
// with the test PC's service, fake-service.json, instead of systemd). `launcher upgrade` runs on FakeHost (World: the
// launcher's service; the real Linux flock, so the child restore accepts the installer's `--lock`); the installer
// answers through the question files (Installer). Old build 0.1.0 knows one migration fewer than the live DB, so step e
// needs the pre-migrate file; the package 0.2.0 never becomes ready, so the go-back runs.

const HUB = fileURLToPath(new URL('../..', import.meta.url));
const CLI = pathToFileURL(join(HUB, 'src/cli.ts')).href;
const RESTORE_CHILD = pathToFileURL(join(HUB, 'test/restore/restore-child.ts')).href;
const TSX = pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href;

const realNode = `#!/bin/sh\nexec '${process.execPath}' --import '${TSX}' "$@"\n`;
const realHub = (v: string): string => `
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
const args = process.argv.slice(2);
appendFileSync(join(process.env.POS_HUB_HOME, 'hub-calls'), JSON.stringify({ v: ${JSON.stringify(v)}, args }) + '\\n');
if (args[0] === 'restore') {
  process.argv.splice(2, 1);
  await import(${JSON.stringify(RESTORE_CHILD)});
} else {
  await import(${JSON.stringify(CLI)});
}
`;

afterEach(cleanupPcs);

interface Site {
  pc: Pc;
  pkg: string;
  askDir: string;
  world: World;
  installer: Installer;
  ledger: Ledger;
  userVersion: number;
  calls(): Array<{ v: string; args: string[] }>;
  deps(): UpgradeDeps;
}

function userVersionOf(pc: Pc): number {
  const db = openDb(join(liveDir(pc), 'hub.sqlite'));
  try {
    return Number(db.pragma('user_version', { simple: true }));
  } finally {
    db.close();
  }
}

/** the file the new build's boot wrote before its migrations (pre-migrate-<from>-<to>.sqlite.enc in backup_dir) */
async function preMigrateFile(pc: Pc, from: number, to: number): Promise<string> {
  const plain = join(pc.root, 'pm.sqlite');
  const db = openDb(join(liveDir(pc), 'hub.sqlite'));
  try {
    await db.backup(plain);
  } finally {
    db.close();
  }
  const file = join(pc.home, 'backups', `pre-migrate-${from}-${to}.sqlite.enc`);
  await encryptFile(plain, file, pc.key, randomBytes(12));
  rmSync(plain, { force: true });
  return file;
}

function addPackage(site: { pc: Pc }, n: number, migrations: number): string {
  const pkg = join(site.pc.home, 'incoming', versionOf(n));
  writeBuild(pkg, { build: n, test: true, migrations, files: { 'bin/node': realNode, 'hub.mjs': realHub(versionOf(n)), 'launcher/launcher.mjs': `launcher L${n}` } });
  chmodSync(join(pkg, 'bin/node'), 0o755);
  return pkg;
}

async function site(ledger = newLedger()): Promise<Site> {
  const pc = await provisionedPc('contract');
  const userVersion = userVersionOf(pc);
  const home = pc.home;
  mkdirSync(join(home, 'app'), { recursive: true });
  mkdirSync(join(home, 'run'), { recursive: true });
  // the old build: one migration fewer than the live DB has (the new build migrated it), so step e needs the file
  const old = writeApp(join(home, 'app'), { build: 1, test: true, migrations: userVersion - 1, seq: 1, readyOnce: true, files: { 'bin/node': realNode, 'hub.mjs': realHub(versionOf(1)) } });
  chmodSync(join(home, 'app', old, 'bin/node'), 0o755);
  writeFileSync(join(home, 'app/current.json'), JSON.stringify({ version: old }));
  const launcherDir = join(home, 'programs', 'launcher');
  mkdirSync(launcherDir, { recursive: true });
  writeFileSync(join(launcherDir, 'launcher.mjs'), 'launcher L1');
  const pkg = addPackage({ pc }, 2, userVersion);
  const askDir = join(home, 'run', 'ask-1');
  mkdirSync(askDir, { recursive: true });
  const world = new World(home, launcherDir);
  // A6i across processes: the child restore probes the installer's lock with flock, so the launcher holds a real one
  const linux = createLinuxHost();
  world.host.lock = linux.lock.bind(linux);
  const installer = new Installer(askDir);
  let tokens = 0;
  return {
    pc,
    pkg,
    askDir,
    world,
    installer,
    ledger,
    userVersion,
    calls: () =>
      existsSync(join(home, 'hub-calls'))
        ? readFileSync(join(home, 'hub-calls'), 'utf8')
            .split('\n')
            .filter(Boolean)
            .map((l) => JSON.parse(l) as { v: string; args: string[] })
        : [],
    deps: () => ({
      home,
      configPath: pc.configPath,
      os: 'linux',
      host: world.host,
      launcherDir,
      launcherVersion: '0.9.0',
      pid: process.pid,
      wallNow: () => WALL + world.mono,
      monoNow: () => world.mono,
      sleep: async (ms) => {
        world.mono += ms;
        world.tick();
        installer.tick();
        await new Promise((r) => setImmediate(r));
      },
      log: () => undefined,
      write: () => undefined,
      newToken: () => `contract-${++tokens}`.padEnd(16, '0'),
      env: { ...process.env, POS_HUB_HOME: home, POS_HUB_CONFIG: pc.configPath },
      health: async () => world.health,
      pidExe: () => ({ alive: false, exe: null }),
      freeBytes: () => world.free,
      every: () => () => undefined,
    }),
  };
}

/** one installer run; the installer also answers in real time while a real hub subcommand runs */
async function runUpgrade(s: Site, pkg = s.pkg): Promise<{ code: number; result: Record<string, unknown> | null }> {
  rmSync(join(s.askDir, 'result.json'), { force: true });
  const timer = setInterval(() => s.installer.tick(), 5);
  try {
    const code = await upgrade(s.deps(), [pkg, '--ask-dir', s.askDir, '--allow-test']);
    return { code, result: readJson(join(s.askDir, 'result.json')) };
  } finally {
    clearInterval(timer);
  }
}

const subcommands = (s: Site): string[] => s.calls().map((c) => `${c.v} ${c.args[0] === 'restore' ? `restore ${c.args[1]}` : c.args[0]}`);

describe('[10 I-3, AD-8] launcher upgrade against the real hub subcommands', () => {
  it('an ordinary go-back: db-version → verify-backup → newer-data → restore --pre-migrate --ask-dir; no hold, the next invoice number right; then step 0 finishes a booted restore through booted', async () => {
    const s = await site();
    await sell(s.pc, s.ledger, 3);
    const file = await preMigrateFile(s.pc, s.userVersion - 1, s.userVersion);
    const liveBefore = liveDir(s.pc);
    writeFileSync(join(s.pc.home, 'plan.json'), JSON.stringify({ '0.2.0': { run: { ready: false } } }));
    s.installer.answers = { go_back: 'yes' };

    const { code, result } = await runUpgrade(s);
    expect(result, JSON.stringify([result, subcommands(s)])).toMatchObject({ ok: true, outcome: "went_back" });
    expect(code).toBe(0);
    expect(subcommands(s)).toEqual(['0.1.0 db-version', '0.1.0 verify-backup', '0.1.0 newer-data', '0.1.0 restore --pre-migrate']);
    const h = s.calls().at(-1)!.args;
    expect(h).toEqual(['restore', '--pre-migrate', file, '--no-start', '--lock', expect.any(String), '--ask-dir', s.askDir]);
    expect(s.installer.keys()).toEqual(['go_back']);
    expect(s.installer.asked[0]).toMatchObject({ n: 1, type: 'choice', choices: [{ value: 'yes', text: 'Yes' }, { value: 'no', text: 'No' }] });
    expect(readCurrent({ home: s.pc.home })).toBe('0.1.0');
    expect(readJson(join(s.pc.home, 'run/upgrade.json'))).toBe(null);
    expect(readJson(join(s.pc.home, 'run/restore-in-progress'))).toBe(null);
    const folder = liveDir(s.pc);
    expect(folder).not.toBe(liveBefore);
    const restored = readJson(join(folder, 'restored.json'))!;
    expect(restored).toMatchObject({ mode: 'pre_migrate', hold: false });
    expect(await sell(s.pc, s.ledger, 2)).toEqual([4, 5]);
    expect(s.ledger.repeats()).toEqual([]);

    // a cut after this restore's hub booted and before its journal went (S8): step 0 asks the real `booted`
    writeFileSync(
      join(s.pc.home, 'run/restore-in-progress'),
      JSON.stringify({ id: restored.restore_id, mode: 'pair', phase: 'finishing', staged_dir: folder, live_before: liveBefore, inputs: [], force: false, damaged: false, hold: false }),
    );
    const next = addPackage(s, 3, s.userVersion);
    const again = await runUpgrade(s, next);
    expect(again.result).toMatchObject({ ok: true, outcome: 'installed' });
    expect(subcommands(s).slice(4)).toEqual(['0.1.0 booted']);
    expect(s.calls().at(-1)!.args).toEqual(['booted', folder, restored.restore_id]);
    expect(readJson(join(s.pc.home, 'run/restore-in-progress'))).toBe(null);
    expect(s.installer.keys()).toEqual(['go_back']); // no files, no key asked
  });

  it('a damaged live DB (it lost the file’s newest event): newer-data unreadable → DAMAGED typed → --damaged-confirmed → held', async () => {
    const s = await site();
    await sell(s.pc, s.ledger, 2);
    const file = await preMigrateFile(s.pc, s.userVersion - 1, s.userVersion);
    // the live DB recreated (as before A3g): a provisioned DB of the same branch without the file's events
    const other = await provisionedPc('recreated');
    const live = join(liveDir(s.pc), 'hub.sqlite');
    for (const suffix of ['', '-wal', '-shm']) {
      rmSync(`${live}${suffix}`, { force: true });
      const src = join(liveDir(other), `hub.sqlite${suffix}`);
      if (existsSync(src)) writeFileSync(`${live}${suffix}`, readFileSync(src));
    }
    writeFileSync(join(s.pc.home, 'plan.json'), JSON.stringify({ '0.2.0': { run: { ready: false } } }));
    s.installer.answers = { go_back: 'yes', damaged: 'DAMAGED' };

    const { code, result } = await runUpgrade(s);
    expect(result, JSON.stringify([result, subcommands(s)])).toMatchObject({ ok: true, outcome: "went_back" });
    expect(code).toBe(0);
    expect(subcommands(s)).toEqual(['0.1.0 db-version', '0.1.0 verify-backup', '0.1.0 newer-data', '0.1.0 restore --pre-migrate']);
    expect(s.calls().at(-1)!.args).toEqual(['restore', '--pre-migrate', file, '--damaged-confirmed', '--no-start', '--lock', expect.any(String), '--ask-dir', s.askDir]);
    expect(s.installer.asked.map((q) => [q.n, keyOf(q), q.type])).toEqual([
      [1, 'go_back', 'choice'],
      [2, 'damaged', 'text'],
    ]);
    expect(readJson(join(liveDir(s.pc), 'restored.json'))).toMatchObject({ mode: 'pre_migrate', hold: true });
    expect((await bootOnce(s.pc)).held).toBe(true);
    expect(await sell(s.pc, s.ledger, 1)).toBe('held');
    expect(s.ledger.repeats()).toEqual([]);
  });
});
