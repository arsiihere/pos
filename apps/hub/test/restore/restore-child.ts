/// <reference types="node" />
import { rmSync } from 'node:fs';
import { Writable } from 'node:stream';
import { runRestoreCommand, runRestoreWorker } from '../../src/restore/command';
import { runSupportCommand, runSupportWorker } from '../../src/restore/support';
import { runIssueAdminBootstrap } from '../../src/setup/issue-admin-bootstrap';
import { FakeHost } from '../../src/host/fake';
import { fakePidIsHub, serviceHost } from './fake-service';

// 10 T14: `pos-hub restore …` as its own process, with the test PC's service (fake-service.ts) and the cut hook:
// T14_CUT=<point> kills this process with a real SIGKILL at that checkpoint (T14_CUT_NTH=n: at its n-th pass). The
// production entry (src/cli.ts) passes no cut hook. Time: the waits of S2 / S8 run on a virtual monotonic clock (each
// sleep advances it by its full length and waits 1 / 50 of it), so "5 min without a child" ends in seconds.
// T14_RM_BUSY=1: deletes of data-<id> folders fail with EBUSY (BR-37). T14_WORKER=1 runs as A24-L's worker. T14_THROW=<point>: a raw error at that checkpoint (BR-25). `support …` runs `pos-hub support …` (10 v0.21 BR-7) instead of restore.

const home = process.env.POS_HUB_HOME!;
const configPath = process.env.POS_HUB_CONFIG!;
const cutAt = process.env.T14_CUT;
// 10 v0.22 BR-25: T14_THROW=<point> throws a raw (non-restore) error at that checkpoint
const throwAt = process.env.T14_THROW;
let cutPasses = Number(process.env.T14_CUT_NTH ?? '1');
let virtual = 0;
const wallNow = (): number => Number(process.env.T14_WALL ?? '1762000000000') + virtual;
const host = serviceHost({ home, configPath, wallNow });

const env = {
  home,
  configPath,
  host,
  out: process.stdout,
  input: process.stdin,
  wallNow,
  monoNow: () => virtual,
  sleep: async (ms: number) => {
    virtual += ms;
    await new Promise((r) => setTimeout(r, Math.max(1, Math.floor(ms / 50))));
  },
  cut: (point: string) => {
    process.stdout.write(`cut-point ${point}\n`);
    if (point === cutAt && (cutPasses -= 1) === 0) process.kill(process.pid, 'SIGKILL');
    if (point === throwAt) throw Object.assign(new Error(`EIO: i/o error, injected at ${point}`), { code: 'EIO' });
  },
  pidIsHub: (pid: number) => fakePidIsHub(home, pid),
  // 10 v0.23 BR-37: T14_RM_BUSY=1 → every delete of a data-<id> folder fails with EBUSY (Defender holding a file)
  removeDir:
    process.env.T14_RM_BUSY === '1'
      ? (dir: string) => {
          if (/[/\\]data-[^/\\]+$/.test(dir)) throw Object.assign(new Error(`EBUSY: resource busy or locked, rmdir '${dir}'`), { code: 'EBUSY' });
          rmSync(dir, { recursive: true, force: true });
        }
      : undefined,
  asRoot: process.env.T14_ROOT === '1',
  workerEntry: { execPath: process.execPath, args: ['--import', 'tsx', new URL(import.meta.url).pathname], env: { T14_WORKER: '1', T14_ROOT: '0', TMPDIR: '/tmp' } },
  freeBytes: () => Number(process.env.T14_FREE ?? String(1e12)),
  issueLink: async () => {
    let text = '';
    const out = new Writable({
      write(c, _e, cb) {
        text += String(c);
        cb();
      },
    });
    await runIssueAdminBootstrap({ configPath, wallNow, monoNow: () => virtual, host: new FakeHost(), out, reason: 'restore' });
    return text.split('\n').filter((l) => l.startsWith('http') || l.includes('Change settings')).join('\n');
  },
};

const argv = process.argv.slice(2);
const supportRun = argv[0] === 'support' || argv[0] === 'use-folder';
const supportArgv = argv[0] === 'support' ? argv.slice(1) : argv;
const code = await (supportRun
  ? process.env.T14_WORKER === '1'
    ? runSupportWorker(supportArgv, env)
    : runSupportCommand(supportArgv, env)
  : process.env.T14_WORKER === '1'
    ? runRestoreWorker(argv, env)
    : runRestoreCommand(argv, env));
const hub = host.hub();
if (hub !== null) await hub.stop();
process.exit(code);
