/// <reference types="node" />
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { thisHost } from '../host/index.js';
import { activate } from './activate.js';
import { cliMode } from './cli.js';
import { fetchCloudDate } from './clock.js';
import { configMode } from './config.js';
import { install } from './install.js';
import { watchParent } from './lock.js';
import { defaultExePath, runMode } from './run.js';
import type { LogEntry } from './runfiles.js';

// 10 §3.2 A6a: the launcher's entry (build.mjs: src/launcher/main.ts → launcher.mjs; installed with its own Node at a
// fixed path, §3.3). Node builtins only (build.mjs checks the bundle). Modes: run (the service), install, activate,
// cli (A6h), config (A9a); `upgrade` (I-3) is 10 plan task 11b. Folders: POS_HUB_HOME / POS_HUB_CONFIG (§7.5), else
// the OS defaults. Log lines are JSON on stdout (WinSW's log / journald); lines for the person go to stderr.

declare const __POS_HUB_VERSION__: string | undefined;
const LAUNCHER_VERSION = typeof __POS_HUB_VERSION__ === 'string' ? __POS_HUB_VERSION__ : '0.0.0';

const USAGE =
  'usage: launcher run | install <package dir> [--seed <json>] [--allow-test] [--lock <token>] | activate <version> --reason <text> [--lock <token>] | cli [--build <version>] <args> | config --set <json>\n';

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
      write('launcher upgrade: not built yet (10 plan task 11b)\n');
      return 1;
    default:
      write(USAGE);
      return 2;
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
