/// <reference types="node" />
import { chownSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { boot, type BootHandle } from '../../src/lib/boot';
import { createRunFiles } from '../../src/lib/run-files';
import { HUB_VERSION } from '../../src/lib/health';
import { FakeHost } from '../../src/host/fake';
import { createLinuxHost } from '../../src/host/linux';
import type { Host, ServiceState } from '../../src/host/types';
import { offlineCloud } from '../helpers/stub-cloud';
import { stubConfigCloud } from '../helpers/stub-config-cloud';
import { unreachableOwnerCloud } from '../helpers/stub-owner-cloud';

// 10 T14 harness: the hub's service on a test PC, shared by every process of one test through `<home>/fake-service.json`
// { state, pid, starts }. `start` plays the service wrapper + launcher in this process: a new fake child pid in
// run/child.json, then the hub's real boot() (A3g, A24c, A24d run as in production) with run files under
// <home>/run; `ready` is written by boot as the launcher's child would. `stop` stops the in-process hub. A process
// that dies (SIGKILL) takes its hub with it; the state file then still says `running` (the service would restart it).

interface ServiceFile {
  state: ServiceState;
  pid: number | null;
  starts: number;
  /** T14_STOP_SLOW: state() reads left in `stopping` before `stopped` */
  stopping_polls?: number;
  boots: Array<{ ok: boolean; error?: string; data_dir?: string }>;
}

export const quiet = (): Writable => new Writable({ write: (_c, _e, cb) => cb() });

export function readService(home: string): ServiceFile {
  const p = join(home, 'fake-service.json');
  if (!existsSync(p)) return { state: 'stopped', pid: null, starts: 0, boots: [] };
  return JSON.parse(readFileSync(p, 'utf8')) as ServiceFile;
}

function writeService(home: string, s: ServiceFile): void {
  writeFileSync(join(home, 'fake-service.json'), JSON.stringify(s));
}

export function serviceHost(o: { home: string; configPath: string; wallNow: () => number }): Host & { hub(): BootHandle | null } {
  const base = new FakeHost();
  let hub: BootHandle | null = null;
  const service = {
    async start(): Promise<void> {
      const s = readService(o.home);
      if (s.state === 'running' && hub !== null) return;
      s.starts += 1;
      s.pid = 4_000_000 + s.starts;
      s.state = 'running';
      writeService(o.home, s);
      const run = join(o.home, 'run');
      mkdirSync(run, { recursive: true });
      writeFileSync(join(run, 'child.json'), JSON.stringify({ launcher_pid: process.pid, pid: s.pid, version: HUB_VERSION, started_at: o.wallNow() }));
      try {
        hub = await boot({
          configPath: o.configPath,
          wallNow: o.wallNow,
          monoNow: () => 0,
          host: base,
          configClient: stubConfigCloud(),
          cloudClient: offlineCloud(),
          ownerSyncClient: unreachableOwnerCloud(),
          logStream: quiet(),
          runFiles: createRunFiles({ dir: run, host: base, version: HUB_VERSION, pid: s.pid, wallNow: o.wallNow, log: () => undefined }),
          requestRestart: () => undefined,
        });
        const after = readService(o.home);
        after.boots.push({ ok: true, data_dir: hub.deps.config.data_dir });
        writeService(o.home, after);
        // the real service runs the hub as the hub user (A24-L): its run files belong to the owner of POS_HUB_HOME
        const owner = statSync(o.home);
        for (const name of readdirSync(run)) chownSync(join(run, name), owner.uid, owner.gid);
      } catch (error) {
        const after = readService(o.home);
        after.boots.push({ ok: false, error: (error as Error).message });
        writeService(o.home, after);
      }
    },
    async stop(): Promise<void> {
      if (process.env.T14_STOP_FAILS === '1') return; // S2's RESTORE_HUB_RUNNING
      // R1-8 / BR-25: Windows' Stop-Service cut by a time limit — the call fails, the service is `stopping` for
      // T14_STOP_SLOW state() reads (S2's polls), then `stopped`
      const slow = Number(process.env.T14_STOP_SLOW ?? '0');
      if (slow > 0) {
        if (hub !== null) {
          const h = hub;
          hub = null;
          await h.stop();
        }
        const s = readService(o.home);
        s.state = 'stopping';
        s.stopping_polls = slow;
        writeService(o.home, s);
        throw new Error('Command failed: powershell.exe … Stop-Service (timed out)');
      }
      if (hub !== null) {
        const h = hub;
        hub = null;
        await h.stop();
      }
      const s = readService(o.home);
      s.state = 'stopped';
      writeService(o.home, s);
    },
    async state(): Promise<ServiceState> {
      const s = readService(o.home);
      if (s.state === 'stopping') {
        s.stopping_polls = (s.stopping_polls ?? 0) - 1;
        if (s.stopping_polls <= 0) s.state = 'stopped';
        writeService(o.home, s);
      }
      return s.state;
    },
  };
  // A6i across processes: the real Linux lock (flock on a kept descriptor), not FakeHost's in-process set
  const linux = createLinuxHost();
  const host = Object.create(base, { service: { value: service }, lock: { value: linux.lock.bind(linux) } }) as Host & { hub(): BootHandle | null };
  Object.defineProperty(host, 'hub', { value: () => hub });
  return host;
}

/** S2's PID rule for the fake: the service's current child, while it runs in a live process */
export function fakePidIsHub(home: string, pid: number): boolean {
  const s = readService(home);
  return s.state === 'running' && s.pid === pid;
}
