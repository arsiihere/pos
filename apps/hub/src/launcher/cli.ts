/// <reference types="node" />
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import type { HostOs } from '../host/types.js';
import { appDir, chooseBuild, isRunnable, nodeRel, type AppCtx } from './choose.js';
import type { Log } from './runfiles.js';

// 10 §3.2 A6h `launcher cli [--build <version>] <args>` — what `pos-hub` (deploy/windows/pos-hub.cmd,
// deploy/linux/pos-hub) runs: `app/<v>/<node> app/<v>/hub.mjs <args>` for the build A6b picks (the run rules without
// spawning the service: rules 2–4, current.json not rewritten), or for `--build <version>` (the go-back, HA6-3).
// The run refusals (A6a step 1) are the service's: `pos-hub restore` must run while a journal exists. The hub's
// subcommands check host.isHubOperator() themselves. The child gets an IPC channel, so when this launcher's own parent
// goes away (IPC `disconnect`, A6i HA18-5) the hub child sees `disconnect` and stops before its next change.

export interface CliDeps {
  home: string;
  os: HostOs;
  env: NodeJS.ProcessEnv;
  now: () => number;
  log: Log;
  write: (text: string) => void;
  /** this process when it has an IPC parent */
  parent?: { on(event: 'disconnect', listener: () => void): unknown; connected?: boolean };
}

export async function cliMode(d: CliDeps, args: readonly string[]): Promise<number> {
  let rest = [...args];
  let build: string | undefined;
  if (rest[0] === '--build') {
    build = rest[1];
    rest = rest.slice(2);
  }
  if (rest.length === 0 || (args[0] === '--build' && (build === undefined || build.length === 0))) {
    d.write('usage: pos-hub [--build <version>] <command> [args]\n');
    return 2;
  }
  const app: AppCtx = { home: d.home, os: d.os, host: { fsyncDir: () => undefined, secureFile: () => undefined }, now: d.now, log: d.log };
  let version: string;
  if (build !== undefined) {
    if (!isRunnable(app, build)) {
      d.write(`build ${build} is not installed or damaged\n`);
      return 1;
    }
    version = build;
  } else {
    const picked = chooseBuild(app, { rewrite: false });
    if (picked === null) {
      d.write('no hub build is installed: run the installer again\n');
      return 1;
    }
    version = picked.version;
  }
  const dir = join(appDir(app), version);
  const child = spawn(join(dir, nodeRel(d.os)), [join(dir, 'hub.mjs'), ...rest], {
    env: d.env,
    stdio: ['inherit', 'inherit', 'inherit', 'ipc'],
    windowsHide: true,
  });
  if (d.parent?.connected === true) {
    d.parent.on('disconnect', () => {
      if (child.connected) child.disconnect();
    });
  }
  return new Promise<number>((resolve) => {
    let done = false;
    child.once('error', (error) => {
      if (done) return;
      done = true;
      d.write(`cannot run build ${version}: ${error.message}\n`);
      resolve(1);
    });
    child.once('exit', (code) => {
      if (done) return;
      done = true;
      resolve(code ?? 1);
    });
  });
}
