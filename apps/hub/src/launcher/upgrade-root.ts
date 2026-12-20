/// <reference types="node" />
import { spawn } from 'node:child_process';
import { statSync } from 'node:fs';
import type { Host, HostOs } from '../host/types.js';
import type { LauncherOps } from './upgrade.js';
import type { Log } from './runfiles.js';

// 10 §3.6a A24-L (HA17-11, HA8-13): Linux users of `launcher upgrade`. Run as root, it does **only** the service
// manager and the replacement of `/usr/lib/pos-hub/launcher/`; every step that writes into POS_HUB_HOME
// (`upgrade.json`, `install`, `activate`, the restore, the question files, the operator lock and `operator.json`) runs
// in a child `launcher upgrade` started as the owner of POS_HUB_HOME (uid / gid of the folder, known without a
// config, HA9-12). The child asks root for those two things over its IPC channel; root installs only the package
// it was itself started with (never a path the child names: the hub user cannot choose root's launcher files).
// Windows: an elevated Administrator runs everything in one process (A8's accepted risk).

/** set in the child's environment: this process is the POS_HUB_HOME owner's half */
export const WORKER_ENV = 'POS_HUB_UPGRADE_WORKER';

export type RootOp = 'service.start' | 'service.stop' | 'service.state' | 'launcher.install' | 'launcher.restorePrev';
const OPS: readonly RootOp[] = ['service.start', 'service.stop', 'service.state', 'launcher.install', 'launcher.restorePrev'];

interface Request {
  t: 'upgrade-root';
  id: number;
  op: RootOp;
}
interface Reply {
  t: 'upgrade-root-reply';
  id: number;
  ok: boolean;
  value?: unknown;
  error?: string;
}

export interface IpcEnd {
  send(message: unknown): unknown;
  on(event: 'message', listener: (message: unknown) => void): unknown;
}

/** root's part: the service through the Host, the launcher folder for root's own package */
export interface RootServe {
  service: Host['service'];
  installLauncher(): Promise<'same' | 'installed'>;
  restorePrev(): Promise<boolean>;
}

/** the owner of POS_HUB_HOME when this process is root and the folder belongs to another user; else null (one process) */
export function homeOwner(os: HostOs, uid: number | undefined, home: string): { uid: number; gid: number } | null {
  if (os !== 'linux' || uid !== 0) return null;
  let st;
  try {
    st = statSync(home);
  } catch {
    return null; // no POS_HUB_HOME yet: nothing to own; the upgrade itself reports it
  }
  return st.uid === 0 ? null : { uid: st.uid, gid: st.gid };
}

const isRequest = (m: unknown): m is Request =>
  typeof m === 'object' && m !== null && (m as Request).t === 'upgrade-root' && typeof (m as Request).id === 'number' && OPS.includes((m as Request).op);

/** root: answer the child's requests */
export function serveRoot(child: IpcEnd, serve: RootServe, log: Log, now: () => number): void {
  child.on('message', (m) => {
    if (!isRequest(m)) return;
    const run = async (): Promise<unknown> => {
      switch (m.op) {
        case 'service.start':
          return serve.service.start();
        case 'service.stop':
          return serve.service.stop();
        case 'service.state':
          return serve.service.state();
        case 'launcher.install':
          return serve.installLauncher();
        case 'launcher.restorePrev':
          return serve.restorePrev();
      }
    };
    run().then(
      (value) => child.send({ t: 'upgrade-root-reply', id: m.id, ok: true, value: value ?? null } satisfies Reply),
      (error: unknown) => {
        log({ level: 50, time: now(), msg: 'upgrade_root_op_failed', op: m.op, err: (error as Error).message });
        child.send({ t: 'upgrade-root-reply', id: m.id, ok: false, error: (error as Error).message } satisfies Reply);
      },
    );
  });
}

/** the child: `host.service` and the launcher folder through root */
export function rootProxy(parent: IpcEnd): { service: Host['service']; launcherOps: LauncherOps } {
  let next = 0;
  const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  parent.on('message', (m) => {
    const r = m as Reply;
    if (typeof m !== 'object' || m === null || r.t !== 'upgrade-root-reply') return;
    const p = pending.get(r.id);
    if (p === undefined) return;
    pending.delete(r.id);
    if (r.ok) p.resolve(r.value);
    else p.reject(new Error(r.error ?? 'root refused'));
  });
  const call = <T>(op: RootOp): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      next += 1;
      pending.set(next, { resolve: resolve as (v: unknown) => void, reject });
      parent.send({ t: 'upgrade-root', id: next, op } satisfies Request);
    });
  return {
    service: {
      start: () => call<void>('service.start').then(() => undefined),
      stop: () => call<void>('service.stop').then(() => undefined),
      state: () => call('service.state'),
    },
    launcherOps: {
      install: () => call('launcher.install'),
      restorePrev: () => call('launcher.restorePrev'),
    },
  };
}

/** root: start `launcher upgrade <args>` as the owner of POS_HUB_HOME and serve it; its exit code is ours */
export function runAsHomeOwner(o: {
  entry: string;
  args: readonly string[];
  env: NodeJS.ProcessEnv;
  owner: { uid: number; gid: number };
  serve: RootServe;
  log: Log;
  now: () => number;
}): Promise<number> {
  const child = spawn(process.execPath, [o.entry, 'upgrade', ...o.args], {
    uid: o.owner.uid,
    gid: o.owner.gid,
    env: { ...o.env, [WORKER_ENV]: '1' },
    stdio: ['inherit', 'inherit', 'inherit', 'ipc'],
  });
  serveRoot(child, o.serve, o.log, o.now);
  return new Promise((resolve) => {
    child.once('error', (error) => {
      o.log({ level: 50, time: o.now(), msg: 'upgrade_worker_failed', err: error.message });
      resolve(1);
    });
    child.once('exit', (code) => resolve(code ?? 1));
  });
}
