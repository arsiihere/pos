/// <reference types="node" />
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FakeHost } from '../../src/host/fake';
import { readCurrent } from '../../src/launcher/choose';
import type { Health, UpgradeDeps } from '../../src/launcher/upgrade';
import { versionOf, WALL, writeApp, writeBuild } from './fixtures';

// 10 T25's world: test builds (`--test --build n`) whose `bin/node` is a shell wrapper around this test's Node (small,
// copied by `launcher install` like any file) and whose `hub.mjs` answers the subcommands from `<home>/plan.json`
// (read at run time, so a build's files never change): `db-version`, `verify-backup`, `newer-data`, `booted`,
// `restore` (pair), `restore-pre-migrate`, `restore-abort`. A plan entry: { stdout?, code?, journal? (null removes),
// ask?: [[type, key]] (the folder protocol, as the restore's ask.ts does), waitParent? }; an array = one per call.
// Every call is logged to `<home>/hub-calls`. The service is the World: start → the launcher (refuses while
// `going_back` or a journal outside finishing / done; a launcher.mjs containing BROKEN starts no child) writes
// child.json after the build's `clockWaitMs`, then `ready` after `readyAfterMs` (READY_ONCE, `served`, /health).

export const NODE_WRAPPER = `#!/bin/sh\nexec '${process.execPath}' "$@"\n`;
export const DEAD_PID = 2_147_000_001;

export function hubScript(v: string): string {
  return `
import { appendFileSync, existsSync, readdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const V = ${JSON.stringify(v)};
const home = process.env.POS_HUB_HOME;
const args = process.argv.slice(2);
const key = args[0] === 'restore' ? (args.includes('--abort') ? 'restore-abort' : args.includes('--pre-migrate') ? 'restore-pre-migrate' : 'restore') : args[0];
const callsPath = join(home, 'hub-calls');
const prior = existsSync(callsPath) ? readFileSync(callsPath, 'utf8').split('\\n').filter(Boolean).map((l) => JSON.parse(l)).filter((c) => c.v === V && c.key === key).length : 0;
appendFileSync(callsPath, JSON.stringify({ v: V, key, args }) + '\\n');
let plans = {};
try { plans = JSON.parse(readFileSync(join(home, 'plan.json'), 'utf8')); } catch {}
let plan = (plans[V] ?? {})[key] ?? {};
if (Array.isArray(plan)) plan = plan[Math.min(prior, plan.length - 1)] ?? {};
const note = (line) => appendFileSync(join(home, 'hub-notes'), line + '\\n');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function ask(dir, type, k) {
  let max = 0;
  for (const n of readdirSync(dir)) { const m = /^question-(\\d+)\\.json$/.exec(n); if (m) max = Math.max(max, Number(m[1])); }
  const n = max + 1;
  const id = k + '-c' + n;
  writeFileSync(join(dir, 'question-' + n + '.json'), JSON.stringify({ n, id, type, text: k }));
  for (;;) {
    try {
      const a = JSON.parse(readFileSync(join(dir, 'answer-' + n + '.json'), 'utf8'));
      if (a.id === id) { if (type === 'secret') unlinkSync(join(dir, 'answer-' + n + '.json')); return a.value; }
    } catch {}
    await sleep(5);
  }
}
const run = join(home, 'run');
if (plan.ask) {
  const dir = args[args.indexOf('--ask-dir') + 1];
  for (const [type, k] of plan.ask) note('answer ' + k + ' ' + (await ask(dir, type, k)));
}
if (plan.waitParent) {
  note('restore waiting');
  process.on('disconnect', () => { note('parent gone: stopped before the next change'); process.exit(2); });
  setInterval(() => {}, 1000);
} else {
  if (plan.journal !== undefined) {
    if (plan.journal === null) rmSync(join(run, 'restore-in-progress'), { force: true });
    else writeFileSync(join(run, 'restore-in-progress'), JSON.stringify(plan.journal));
  }
  if (plan.stdout !== undefined) process.stdout.write('{"level":30,"msg":"a log line first"}\\n' + JSON.stringify(plan.stdout) + '\\n');
  process.exit(plan.code ?? 0);
}
`;
}

/** a package / build folder for 0.<n>.0 (test, runnable hub.mjs); `launcher` adds launcher/launcher.mjs */
export function makeBuild(dir: string, n: number, o: { migrations?: number; launcher?: string; files?: Record<string, string> } = {}): void {
  writeBuild(dir, {
    build: n,
    test: true,
    migrations: o.migrations ?? n,
    files: { 'bin/node': NODE_WRAPPER, 'hub.mjs': hubScript(versionOf(n)), ...(o.launcher === undefined ? {} : { 'launcher/launcher.mjs': o.launcher }), ...o.files },
  });
  chmodSync(join(dir, 'bin/node'), 0o755);
}

export function installApp(home: string, n: number, o: { seq: number; readyOnce?: boolean; rejected?: string }): string {
  const v = writeApp(join(home, 'app'), {
    build: n,
    test: true,
    migrations: n,
    seq: o.seq,
    readyOnce: o.readyOnce,
    rejected: o.rejected,
    files: { 'bin/node': NODE_WRAPPER, 'hub.mjs': hubScript(versionOf(n)) },
  });
  chmodSync(join(home, 'app', v, 'bin/node'), 0o755);
  return v;
}

export const readJson = (path: string): Record<string, unknown> | null => (existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>) : null);

export interface RunPlan {
  ready?: boolean;
  clockWaitMs?: number;
  readyAfterMs?: number;
}

export class World {
  mono = 0;
  free = 1e12;
  health: Health | null;
  readonly host: FakeHost;
  private child: { version: string; at: number; readyAt: number | null; written: boolean } | null = null;

  constructor(
    private readonly home: string,
    private readonly launcherDir: string,
  ) {
    this.host = new FakeHost({ service: 'running' });
    this.health = { status: 'ready', hub_version: readCurrent({ home }) ?? '?', quiet: { ok: true, reason: 'ok', idle_minutes: 120 } };
    this.host.service.start = async () => {
      this.host.calls.push('service.start');
      this.host.serviceState = 'running';
      this.launch();
    };
    this.host.service.stop = async () => {
      this.host.calls.push('service.stop');
      this.host.serviceState = 'stopped';
      this.health = null;
      this.child = null;
    };
  }

  plans(): Record<string, Record<string, unknown>> {
    return (readJson(join(this.home, 'plan.json')) ?? {}) as Record<string, Record<string, unknown>>;
  }

  private launch(): void {
    const launcher = existsSync(join(this.launcherDir, 'launcher.mjs')) ? readFileSync(join(this.launcherDir, 'launcher.mjs'), 'utf8') : '';
    if (launcher.includes('BROKEN')) return;
    if (readJson(join(this.home, 'run/upgrade.json'))?.phase === 'going_back') return;
    const journal = readJson(join(this.home, 'run/restore-in-progress'));
    if (journal !== null && journal.phase !== 'finishing' && journal.phase !== 'done') return;
    const v = readCurrent({ home: this.home });
    if (v === null) return;
    const plan = (this.plans()[v]?.run ?? {}) as RunPlan;
    this.child = { version: v, at: this.mono + (plan.clockWaitMs ?? 0), readyAt: plan.ready === false ? null : (plan.readyAfterMs ?? 2_000), written: false };
    this.tick();
  }

  tick(): void {
    const c = this.child;
    if (c === null) return;
    if (!c.written && this.mono >= c.at) {
      c.written = true;
      c.at = this.mono;
      writeFileSync(join(this.home, 'run/child.json'), JSON.stringify({ launcher_pid: DEAD_PID, pid: DEAD_PID, version: c.version, started_at: WALL + this.mono }));
    }
    if (c.written && c.readyAt !== null && this.mono - c.at >= c.readyAt && this.health === null) {
      const once = join(this.home, 'app', c.version, 'READY_ONCE');
      if (!existsSync(once)) writeFileSync(once, JSON.stringify({ at: WALL + this.mono }));
      const up = readJson(join(this.home, 'run/upgrade.json'));
      if (up !== null && up.to === c.version) writeFileSync(join(this.home, 'run/upgrade.json'), JSON.stringify({ ...up, phase: 'served' }));
      this.health = { status: 'ready', hub_version: c.version, quiet: { ok: true, reason: 'ok', idle_minutes: 0 } };
    }
  }
}

export type Answer = string | ((q: Record<string, unknown>) => string | undefined);

/** the installer: writes `alive` on every tick and answers each question by its key (`id` = `<key>-<…>`) */
export class Installer {
  alive = true;
  readonly asked: Array<Record<string, unknown>> = [];
  private aliveN = 0;

  constructor(
    readonly dir: string,
    public answers: Record<string, Answer> = {},
  ) {}

  keys(): string[] {
    return this.asked.map((q) => keyOf(q));
  }

  tick(): void {
    if (this.alive) writeFileSync(join(this.dir, 'alive'), String(++this.aliveN));
    for (const name of readdirSync(this.dir)) {
      const m = /^question-(\d+)\.json$/.exec(name);
      if (m === null) continue;
      let q: Record<string, unknown>;
      try {
        q = JSON.parse(readFileSync(join(this.dir, name), 'utf8')) as Record<string, unknown>;
      } catch {
        continue;
      }
      if (!this.asked.some((a) => a.n === q.n)) this.asked.push(q);
      if (existsSync(join(this.dir, `answer-${m[1]}.json`)) || this.asked.find((a) => a.n === q.n)?.answered === true) continue;
      const rule = this.answers[keyOf(q)];
      const value = typeof rule === 'function' ? rule(q) : rule;
      if (value === undefined) continue;
      this.asked.find((a) => a.n === q.n)!.answered = true;
      writeFileSync(join(this.dir, `answer-${m[1]}.json`), JSON.stringify({ id: q.id, value }));
    }
  }
}

export const keyOf = (q: Record<string, unknown>): string => {
  const id = String(q.id);
  return id.slice(0, id.lastIndexOf('-'));
};

export interface Scenario {
  home: string;
  pkg: string;
  askDir: string;
  launcherDir: string;
  world: World;
  installer: Installer;
  writes: string[];
  logs: Array<Record<string, unknown>>;
  deps: (o?: { cut?: string }) => UpgradeDeps;
  plan: (p: Record<string, Record<string, unknown>>) => void;
  calls: () => Array<{ v: string; key: string; args: string[] }>;
  notes: () => string[];
}

export class Cut extends Error {}

/**
 * three test builds side by side: 0.1.0 (seq 1) and 0.2.0 (seq 2, current, running) installed, the package 0.3.0 in
 * `<home>/incoming/0.3.0/` with its launcher; the installed launcher `L2`.
 */
export function scenario(home: string, o: { pkgLauncher?: string; pkgBuild?: number } = {}): Scenario {
  const configPath = join(home, 'config.json');
  mkdirSync(join(home, 'data'), { recursive: true });
  mkdirSync(join(home, 'backups'), { recursive: true });
  writeFileSync(join(home, 'data/hub.sqlite'), Buffer.alloc(4096));
  writeFileSync(configPath, JSON.stringify({ http_port: 3999, data_dir: join(home, 'data'), backup_dir: join(home, 'backups') }));
  installApp(home, 1, { seq: 1, readyOnce: true });
  installApp(home, 2, { seq: 2, readyOnce: true });
  writeFileSync(join(home, 'app/current.json'), JSON.stringify({ version: '0.2.0' }));
  const launcherDir = join(home, 'programs', 'launcher');
  mkdirSync(launcherDir, { recursive: true });
  writeFileSync(join(launcherDir, 'launcher.mjs'), 'launcher L2');
  writeFileSync(join(launcherDir, 'node'), NODE_WRAPPER);
  const n = o.pkgBuild ?? 3;
  const pkg = join(home, 'incoming', versionOf(n));
  makeBuild(pkg, n, { launcher: o.pkgLauncher ?? `launcher L${n}` });
  const askDir = join(home, 'run', 'ask-1');
  mkdirSync(askDir, { recursive: true });
  const world = new World(home, launcherDir);
  const installer = new Installer(askDir);
  const writes: string[] = [];
  const logs: Array<Record<string, unknown>> = [];
  let tokens = 0;
  const readLines = (name: string): string[] => (existsSync(join(home, name)) ? readFileSync(join(home, name), 'utf8').split('\n').filter(Boolean) : []);
  return {
    home,
    pkg,
    askDir,
    launcherDir,
    world,
    installer,
    writes,
    logs,
    plan: (p) => writeFileSync(join(home, 'plan.json'), JSON.stringify(p)),
    calls: () => readLines('hub-calls').map((l) => JSON.parse(l) as { v: string; key: string; args: string[] }),
    notes: () => readLines('hub-notes'),
    deps: (d = {}) => ({
      home,
      configPath,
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
      log: (e) => logs.push(e),
      write: (t) => writes.push(t),
      newToken: () => `tok${++tokens}`.padEnd(12, '0'),
      env: { ...process.env, POS_HUB_HOME: home, POS_HUB_CONFIG: configPath },
      health: async () => world.health,
      pidExe: () => ({ alive: false, exe: null }),
      freeBytes: () => world.free,
      every: () => () => undefined,
      afterStep: (step) => {
        if (step === d.cut) throw new Cut(`cut after ${step}`);
      },
    }),
  };
}
