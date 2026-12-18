/// <reference types="node" />
import { DEFAULT_CONFIG_PATH } from './config/schema.js';

// 10 §3.1a A3e: the only dispatcher, and the bundle's entry (build.mjs: src/cli.ts → hub.mjs). No library module runs
// because it is the entry file: in the bundle every module's import.meta.url is hub.mjs. Each subcommand is loaded on
// demand, so `run`'s boot registrations never happen for a CLI command. `run` is the default (the launcher spawns
// `hub.mjs run`, A6a). The dev entries src/bin/*.ts put their subcommand in front of the arguments and import this.
// ⚠️ Stubs until their tasks build them (10 plan tasks 10a, 11b): restore, restore-worker (A24-L),
// newer-data (A24a), booted (I-3). db-version (I-3 step d, A3g) is built (task 10a). verify-backup (A20) is built (task 8). P2 adds selftest, inspect-seq, record-update.

const NOT_BUILT = ['restore', 'restore-worker', 'newer-data', 'booted'];

const USAGE =
  'usage: hub [run | issue-admin-bootstrap | app-release | restore | restore-worker | db-version | verify-backup | newer-data <file> | booted <dir> <restore_id>]';

const configPath = (): string => process.env.POS_HUB_CONFIG ?? DEFAULT_CONFIG_PATH;

async function dispatch(command: string, args: string[]): Promise<void> {
  if (command === 'run') {
    await import('./main.js');
    return;
  }
  if (command === 'issue-admin-bootstrap') {
    const { runIssueAdminBootstrap } = await import('./setup/issue-admin-bootstrap.js');
    const { thisHost } = await import('./host/index.js');
    await runIssueAdminBootstrap({
      configPath: configPath(),
      wallNow: Date.now,
      monoNow: () => performance.now(),
      host: thisHost(), // 10 A1 / A6h: the operator check is the Host's (isHubOperator)
      out: process.stdout,
    });
    return;
  }
  if (command === 'app-release') {
    const { runAppRelease } = await import('./app-update/cli.js');
    await runAppRelease({ configPath: configPath(), args, wallNow: Date.now, out: process.stdout });
    return;
  }
  if (command === 'db-version') {
    // 10 I-3 step d, A3g: read-only; `missing` for a missing / 0-byte / eventless DB (exit 0)
    const { runDbVersion } = await import('./db/db-version.js');
    runDbVersion({ configPath: configPath(), out: process.stdout });
    return;
  }
  if (command === 'verify-backup') {
    // 10 A20, A3g: checks a backup file in data_dir; never opens the live DB
    const { runVerifyBackup } = await import('./backup/verify.js');
    await runVerifyBackup({ configPath: configPath(), args, now: Date.now, out: process.stdout });
    return;
  }
  if (NOT_BUILT.includes(command)) throw new Error(`${command}: not built yet`);
  process.stderr.write(`${USAGE}\n`);
  process.exit(2);
}

const [command = 'run', ...args] = process.argv.slice(2);
dispatch(command, args).catch((error: unknown) => {
  const message = error instanceof Error ? error.message : `${command} failed`;
  process.stderr.write(`${message}\n`);
  process.exit(1);
});
