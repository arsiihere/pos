/// <reference types="node" />
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { thisHost } from '../host/index.js';
import { activate } from './activate.js';
import { cliMode } from './cli.js';
import { fetchCloudDate } from './clock.js';
import { configMode } from './config.js';
import { install, installLauncher } from './install.js';
import { watchParent } from './lock.js';
import { defaultExePath, runMode } from './run.js';
import type { LogEntry } from './runfiles.js';
import { defaultFreeBytes, defaultHealth, defaultLauncherDir, restoreLauncherPrev, upgrade, USAGE as UPGRADE_USAGE } from './upgrade.js';
import { homeOwner, rootProxy, runAsHomeOwner, WORKER_ENV, type IpcEnd } from './upgrade-root.js';

// 10 §3.2 A6a: the launcher's entry (build.mjs: src/launcher/main.ts → launcher.mjs; installed with its own Node at a
// fixed path, §3.3). Node builtins only (build.mjs checks the bundle). Modes: run (the service), install, activate,
// cli (A6h), config (A9a), upgrade (I-3; on Linux as root split by A24-L, upgrade-root.ts). Folders: POS_HUB_HOME / POS_HUB_CONFIG (§7.5), else
// the OS defaults. Log lines are JSON on stdout (WinSW's log / journald); lines for the person go to stderr.

declare const __POS_HUB_VERSION__: string | undefined;
const LAUNCHER_VERSION = typeof __POS_HUB_VERSION__ === 'string' ? __POS_HUB_VERSION__ : '0.0.0';

const USAGE =
  'usage: launcher run | install <package dir> [--seed <json>] [--allow-test] [--lock <token>] | activate <version> --reason <text> [--lock <token>] | cli [--build <version>] <args> | config --set <json> | upgrade <package dir> --ask-dir <folder> [--allow-test]\n';

const host = thisHost();
const home = process.env.POS_HUB_HOME ?? host.paths.home;
const configPath = process.env.POS_HUB_CONFIG ?? host.paths.config;
const now = (): number => Date.now();
const log = (entry: LogEntry): void => {
  process.stdout.write(`${JSON.stringify(entry)}\n`);
};
const write = (text: string): void => {
  process.stderr.write(text);
};

async function main(mode: string | undefined, args: string[]): Promise<number> {
  const installCtx = {
    home,
    os: host.os,
    host,
    now,
    log,
    configPath,
    launcherVersion: LAUNCHER_VERSION,
    pid: process.pid,
    newToken: () => randomBytes(16).toString('hex'),
    write,
    parent: watchParent(process),
  };
  switch (mode) {
    case 'run':
      return runMode({
        home,
        os: host.os,
        host,
        env: process.env,
        pid: process.pid,
        launcherVersion: LAUNCHER_VERSION,
        wallNow: now,
        monoNow: () => performance.now(),
        log,
        cloudDate: () => fetchCloudDate(readCloudUrl(), now),
        exePath: defaultExePath(host.os),
      });
    case 'install':
      return install(installCtx, args);
    case 'activate':
      return activate(installCtx, args);
    case 'cli':
      return cliMode({ home, os: host.os, env: process.env, now, log, write, parent: process }, args);
    case 'config':
      return configMode({ home, configPath, host, now, log, write }, args);
    case 'upgrade':
      return upgradeEntry(args);
    default:
      write(USAGE);
      return 2;
  }
}

/** I-3 / A24-L: root on Linux runs only the service manager and the launcher folder; the rest as POS_HUB_HOME's owner */
async function upgradeEntry(args: string[]): Promise<number> {
  const launcherDir = defaultLauncherDir(host.os, process.env);
  const app = { home, os: host.os, host, now, log };
  const worker = process.env[WORKER_ENV] === '1';
  const owner = worker ? null : homeOwner(host.os, process.getuid?.(), home);
  if (owner !== null) {
    const pkgDir = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--ask-dir');
    const entry = process.argv[1];
    if (pkgDir === undefined || entry === undefined) {
      write(UPGRADE_USAGE);
      return 2;
    }
    return runAsHomeOwner({
      entry,
      args,
      env: process.env,
      owner,
      serve: {
        service: host.service,
        installLauncher: async () => installLauncher(app, pkgDir, launcherDir),
        restorePrev: async () => restoreLauncherPrev(app, launcherDir),
      },
      log,
      now,
    });
  }
  const proxy = worker && process.connected === true ? rootProxy(process as unknown as IpcEnd) : null;
  return upgrade(
    {
      home,
      configPath,
      os: host.os,
      host: {
        fsyncDir: (dir) => host.fsyncDir(dir),
        secureFile: (path) => host.secureFile(path),
        lock: (path, opts) => host.lock(path, opts),
        flushVolume: (path) => host.flushVolume(path),
        service: proxy?.service ?? host.service,
      },
      launcherDir,
      launcherVersion: LAUNCHER_VERSION,
      pid: process.pid,
      wallNow: now,
      monoNow: () => performance.now(),
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      log,
      write,
      newToken: () => randomBytes(16).toString('hex'),
      env: process.env,
      health: defaultHealth,
      pidExe: (pid) => ({ alive: pidAlive(pid), exe: exePath(pid) }),
      freeBytes: defaultFreeBytes,
      ...(proxy === null ? {} : { launcherOps: proxy.launcherOps }),
    },
    args,
  );
}

const exePath = defaultExePath(host.os);
function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as { code?: unknown }).code === 'EPERM';
  }
}

/** A6c: the cloud the config names; the seed's default when the config cannot be read */
function readCloudUrl(): string {
  try {
    const cfg: unknown = JSON.parse(readFileSync(configPath, 'utf8'));
    const url = (cfg as { cloud_base_url?: unknown }).cloud_base_url;
    if (typeof url === 'string' && url.length > 0) return url;
  } catch {
    // unreadable: the hub itself reports it
  }
  return 'https://pos.linecard.co';
}

const [mode, ...args] = process.argv.slice(2);
main(mode, args).then(
  (code) => process.exit(code),
  (error: unknown) => {
    log({ level: 60, time: now(), msg: 'launcher_failed', mode, err: error instanceof Error ? error.message : String(error) });
    write(`launcher ${mode ?? ''}: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  },
);
