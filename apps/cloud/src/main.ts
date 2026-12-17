/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createMigrationPool, createPool, migrate } from './db/migrate.js';
import { loadCloudEnv } from './lib/env.js';
import { parseRelease } from './lib/release.js';
import { systemClock } from './lib/clock.js';
import { ulidGen } from './lib/ids.js';
import { cryptoSecrets } from './lib/secrets.js';
import { buildCloudServer } from './server.js';

const env = loadCloudEnv(process.env);
// 09 §6.2: RELEASE sits at the release root (repo root in dev, where it is absent → 'dev').
const release = parseRelease(readReleaseFile(fileURLToPath(new URL('../../../RELEASE', import.meta.url))));
const pool = createPool(env.DATABASE_URL);
const clock = systemClock();
const migrationsDir = fileURLToPath(new URL('./db/migrations', import.meta.url));

// 09 §6.3: migrations on their own pool (no statement timeout), ended before the server starts.
const migrationPool = createMigrationPool(env.DATABASE_URL);
migrate(migrationPool, migrationsDir, clock)
  .then(async () => {
    await migrationPool.end();
    const app = buildCloudServer({ pool, env, clock, ids: ulidGen(clock), secrets: cryptoSecrets, release });
    await app.listen({ host: env.HOST ?? '0.0.0.0', port: env.PORT });
  })
  .catch((error: unknown) => {
    const message = error instanceof Error ? error.message : 'cloud boot failed';
    process.stderr.write(`${message}\n`);
    process.exit(1);
  });

function readReleaseFile(path: string): string | undefined {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}
