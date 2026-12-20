import { join } from 'node:path';
import { DEFAULT_CONFIG_PATH } from './config/schema.js';
import { thisHost } from './host/index.js';
import { boot } from './lib/boot.js';
import { HUB_VERSION } from './lib/health.js';
import { runHub } from './lib/hub-process.js';
import { createRunFiles } from './lib/run-files.js';
import { flushEngineBootLog, registerEngineBootSteps } from './engine-host/boot-steps.js';
import { onSigterm } from './engine-host/snapshots.js';
import { registerRestaurantBootSteps } from './sync/boot-steps.js';
import { registerPrintBootSteps } from './print/boot.js';

const monoNow = (): number => Number(process.hrtime.bigint() / 1_000_000n);

registerEngineBootSteps(monoNow);
registerRestaurantBootSteps();
// 03c §3.7 (G-7): boot step 5 resumes the print queue (a no-op until c16).
registerPrintBootSteps();

const host = thisHost();
// 10 §3.3, §7.5: run/ under POS_HUB_HOME (set by the service and by pos-hub), else the OS default
const runFiles = createRunFiles({
  dir: join(process.env.POS_HUB_HOME ?? host.paths.home, 'run'),
  host,
  version: HUB_VERSION,
  pid: process.pid,
  wallNow: () => Date.now(),
  log: (entry) => process.stdout.write(`${JSON.stringify(entry)}\n`),
});

// 10 A4, A5, A5a (03a v1.2.25 A-1): host.onStop before boot(); a stop during boot ends it at the next step; after boot
// the first request runs onSigterm (one synchronous snapshot, then the hub stops); a hard exit 25 s after a stop.
void runHub({
  host,
  boot: (stopRequested, requestRestart) =>
    boot({
      configPath: process.env.POS_HUB_CONFIG ?? DEFAULT_CONFIG_PATH,
      wallNow: () => Date.now(),
      monoNow,
      listen: true,
      host,
      runFiles,
      stopRequested,
      requestRestart,
    }),
  onSigterm: (handle, exit) => onSigterm(handle, exit),
  exit: (code) => process.exit(code),
  bootFailed: (error) => {
    flushEngineBootLog();
    // 10 A3g, A24c: a refusal with a `fix` is one error line { msg, fix } (db_missing, restored_db_short, …)
    const fix = (error as { fix?: unknown } | null)?.fix;
    if (error instanceof Error && typeof fix === 'string') {
      process.stdout.write(`${JSON.stringify({ level: 50, time: Date.now(), msg: error.message, fix })}\n`);
      return;
    }
    const message = error instanceof Error ? error.message : 'boot failed';
    process.stderr.write(`${message}\n`);
  },
});
