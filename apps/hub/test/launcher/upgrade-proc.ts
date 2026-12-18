// 10 T25 (HA18-5): `launcher upgrade` as its own process, killed by the test while its child restore runs. Bundled by
// upgrade.test.ts with esbuild. argv: <home> <package dir> <ask dir>. FakeHost for the service; the go-back state
// (`upgrade.json` going_back) is prepared by the test, so step 0 goes straight to h.
import { join } from 'node:path';
import { performance as perf } from 'node:perf_hooks';
import { FakeHost } from '../../src/host/fake';
import { upgrade } from '../../src/launcher/upgrade';

const [home, pkg, askDir] = process.argv.slice(2);
if (home === undefined || pkg === undefined || askDir === undefined) throw new Error('usage: <home> <pkg> <ask dir>');
let n = 0;
const code = await upgrade(
  {
    home,
    configPath: join(home, 'config.json'),
    os: 'linux',
    host: new FakeHost({ service: 'stopped' }),
    launcherDir: join(home, 'programs', 'launcher'),
    launcherVersion: '0.9.0',
    pid: process.pid,
    wallNow: () => new Date().getTime(),
    monoNow: () => perf.now(),
    sleep: (ms) => new Promise((r) => setTimeout(r, Math.min(ms, 20))),
    log: () => undefined,
    write: () => undefined,
    newToken: () => `proc-token-${++n}`,
    env: { ...process.env, POS_HUB_HOME: home, POS_HUB_CONFIG: join(home, 'config.json') },
    health: async () => null,
    pidExe: () => ({ alive: false, exe: null }),
    freeBytes: () => 1e12,
  },
  [pkg, '--ask-dir', askDir, '--allow-test'],
);
process.exit(code);
