/// <reference types="node" />
import { DEFAULT_CONFIG_PATH } from './config/schema.js';

// 10 §3.1a A3e: the only dispatcher, and the bundle's entry (build.mjs: src/cli.ts → hub.mjs). No library module runs
// because it is the entry file: in the bundle every module's import.meta.url is hub.mjs. Each subcommand is loaded on
// demand, so `run`'s boot registrations never happen for a CLI command. `run` is the default (the launcher spawns
// `hub.mjs run`, A6a). The dev entries src/bin/*.ts put their subcommand in front of the arguments and import this.
// 10a built restore, restore-worker (A24, A24-L), db-version, newer-data (A24a) and booted (I-3 step 0). db-version (I-3 step d, A3g) is built (task 10a). verify-backup (A20) is built (task 8). P2 adds selftest, inspect-seq, record-update.

const USAGE =
  'usage: hub [run | issue-admin-bootstrap | app-release | restore | restore-worker | db-version | verify-backup | newer-data <file> | booted <dir> <restore_id> | map install <file>]';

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
      reason: args[0] === '--reason' && args[1] === 'restore' ? 'restore' : 'cli', // 10 A24-S S8
    });
    return;
  }
  if (command === 'app-release') {
    const { runAppRelease } = await import('./app-update/cli.js');
    await runAppRelease({ configPath: configPath(), args, wallNow: Date.now, out: process.stdout });
    return;
  }
  if (command === 'map') {
    // 12r v0.10 MP-2 (row T-1): the city map for the delivery board
    const { runMap } = await import('./map/cli.js');
    await runMap({ configPath: configPath(), args, out: process.stdout });
    return;
  }
  if (command === 'restore' || command === 'restore-worker') {
    // 10 A24 (pair, --pre-migrate, --abort), A24-L (Linux: root drives the service, the worker does the files)
    const { runRestoreCommand, runRestoreWorker } = await import('./restore/command.js');
    const { thisHost } = await import('./host/index.js');
    const host = thisHost();
    const env = {
      home: process.env.POS_HUB_HOME ?? host.paths.home,
      configPath: configPath(),
      host,
      out: process.stdout,
      input: process.stdin,
      wallNow: Date.now,
      monoNow: () => performance.now(),
    };
    process.exitCode = command === 'restore' ? await runRestoreCommand(args, env) : await runRestoreWorker(args, env);
    return;
  }
  if (command === 'support' || command === 'support-worker') {
    // 10 v0.21 BR-7 (A24f): developer-only `support use-folder <dir> <db.enc> <config.enc>` (RB-7 §8); deliberately not
    // in USAGE, any installer or screen (L-14). support-worker = its A24-L file half on Linux.
    const { runSupportCommand, runSupportWorker } = await import('./restore/support.js');
    const { thisHost } = await import('./host/index.js');
    const host = thisHost();
    const env = {
      home: process.env.POS_HUB_HOME ?? host.paths.home,
      configPath: configPath(),
      host,
      out: process.stdout,
      input: process.stdin,
      wallNow: Date.now,
      monoNow: () => performance.now(),
    };
    process.exitCode = command === 'support' ? await runSupportCommand(args, env) : await runSupportWorker(args, env);
    return;
  }
  if (command === 'newer-data') {
    // 10 I-3 step f, A24a: read-only, through copies
    const [file] = args;
    if (file === undefined) throw new Error('usage: hub newer-data <file>');
    const { runNewerData } = await import('./restore/queries.js');
    await runNewerData({ configPath: configPath(), file, out: process.stdout });
    return;
  }
  if (command === 'booted') {
    // 10 I-3 step 0: has a hub booted on this restore's folder (its HubRestored)?
    const [dir, restoreId] = args;
    if (dir === undefined || restoreId === undefined) throw new Error('usage: hub booted <dir> <restore_id>');
    const { runBooted } = await import('./restore/queries.js');
    runBooted({ dir, restoreId, out: process.stdout });
    return;
  }
  if (command === 'db-version') {
    // 10 I-3 step d, A3g, A10: read-only; `{"missing":true}` for a missing / 0-byte / eventless DB (exit 0; status AD-8)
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
  process.stderr.write(`${USAGE}\n`);
  process.exit(2);
}

const [command = 'run', ...args] = process.argv.slice(2);
dispatch(command, args).catch((error: unknown) => {
  const message = error instanceof Error ? error.message : `${command} failed`;
  process.stderr.write(`${message}\n`);
  process.exit(1);
});
