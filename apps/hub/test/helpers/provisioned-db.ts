/// <reference types="node" />
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hasHubProvisioned, openDb } from '../../src/db/connection';
import { runMigrations } from '../../src/db/migrate';
import { boot, type BootHandle, type BootOptions } from '../../src/lib/boot';
import { fixedClock } from '../../src/lib/clock';

// 10 v0.20 A3g (HA14-1, HA15-5, plan task 10a): the one shared helper for tests that boot a provisioned hub. Setup
// writes `HubProvisioned` before the config is provisioned, and a restored DB carries it; boot step 1 refuses a
// provisioned config whose `hub.sqlite` is missing, 0 bytes or has no `HubProvisioned` of `provisioned.branch_id`
// (db_missing). A test that writes a provisioned config therefore creates its DB through this helper, as setup would.

const migrationsDir = fileURLToPath(new URL('../../src/db/migrations', import.meta.url));

export const PROVISIONED_TENANT = 'tenant-a';
export const PROVISIONED_BRANCH = 'branch-1';
/** before every test wall clock (1_761_000_000_000 and later), so it never raises a boot-time ClockAlarm */
export const PROVISIONED_AT = 1_700_000_000_000;

export interface ProvisionedDbOptions {
  tenant_id?: string;
  branch_id?: string;
  /** occurred_at / recorded_at of the `HubProvisioned` event (default PROVISIONED_AT, before every test's wall clock) */
  at?: number;
  /** default 'all'; 'event_store' = only 0001 applied (boot migrates the rest, for tests of the migration steps) */
  migrate?: 'all' | 'event_store';
  /** the event's seq (default 0, see appendHubProvisioned); 1 = as setup writes it */
  seq?: number;
}

/** creates `<dataDir>/hub.sqlite`, migrated, holding one `HubProvisioned` of the branch (seq 0, see below); returns its path */
export async function createProvisionedDb(dataDir: string, o: ProvisionedDbOptions = {}): Promise<string> {
  const tenant = o.tenant_id ?? PROVISIONED_TENANT;
  const branch = o.branch_id ?? PROVISIONED_BRANCH;
  const at = o.at ?? PROVISIONED_AT;
  mkdirSync(dataDir, { recursive: true });
  const path = join(dataDir, 'hub.sqlite');
  const db = openDb(path, { create: true });
  try {
    await runMigrations(db, { dir: o.migrate === 'event_store' ? eventStoreOnly() : migrationsDir, clock: fixedClock(at) });
    appendHubProvisioned(db, { tenant, branch, at, seq: o.seq });
  } finally {
    db.close();
  }
  return path;
}

/** a folder holding only migration 0001 (the event store), byte-identical, so boot's checksum check passes */
function eventStoreOnly(): string {
  const dir = join(mkdtempSync(join(tmpdir(), 'pos-mig-0001-')), 'migrations');
  mkdirSync(dir);
  const first = readdirSync(migrationsDir).filter((n) => n.endsWith('.sql')).sort()[0]!;
  copyFileSync(join(migrationsDir, first), join(dir, first));
  return dir;
}

/**
 * writes setup's `HubProvisioned` into an open DB that has the events table. Setup writes it first; in a test DB that
 * already holds events (a TestHub's, a hand-built one) it goes in front of them at seq 0, so MAX(seq), the last
 * `recorded_at` and every checkpoint stay as the test built them. `seq` may name a slot (default: 0 when free, else
 * MAX + 1).
 */
export function appendHubProvisioned(
  db: ReturnType<typeof openDb>,
  o: { tenant: string; branch: string; at: number; eventId?: string; seq?: number },
): void {
  const zeroFree = db.prepare('SELECT 1 FROM events WHERE branch_id = ? AND seq = 0').get(o.branch) === undefined;
  const seq =
    o.seq ?? (zeroFree ? 0 : ((db.prepare('SELECT COALESCE(MAX(seq), 0) FROM events WHERE branch_id = ?').pluck().get(o.branch) as number) ?? 0) + 1);
  db.prepare(
    `INSERT INTO events (
      event_id, tenant_id, branch_id, stream_type, stream_id, event_type,
      schema_version, payload, occurred_at, recorded_at, actor_id, device_id, seq
    ) VALUES (?, ?, ?, 'hub', ?, 'HubProvisioned', 1, ?, ?, ?, NULL, 'hub', ?)`,
  ).run(
    o.eventId ?? `provisioned-${o.branch}-${seq}`,
    o.tenant,
    o.branch,
    o.branch,
    JSON.stringify({ tenant_id: o.tenant, branch_id: o.branch, hub_version: '0.0.0' }),
    o.at,
    o.at,
    seq,
  );
}

/**
 * A3g for a test that writes a provisioned config: makes its live DB what setup leaves — the DB is created and migrated
 * when missing, and setup's `HubProvisioned` of `provisioned.branch_id` is appended when the DB lacks it (a TestHub's
 * or a hand-built pre-migration DB). An unprovisioned config is left alone (the setup phase creates its own DB).
 */
export async function provisionFor(configPath: string, o: Omit<ProvisionedDbOptions, 'tenant_id' | 'branch_id'> = {}): Promise<void> {
  const config = JSON.parse(readFileSync(configPath, 'utf8')) as {
    data_dir: string;
    provisioned?: { tenant_id: string; branch_id: string };
  };
  if (config.provisioned === undefined) return;
  const { tenant_id, branch_id } = config.provisioned;
  const path = join(config.data_dir, 'hub.sqlite');
  if (!existsSync(path) || statSync(path).size === 0) {
    rmSync(path, { force: true });
    await createProvisionedDb(config.data_dir, { ...o, tenant_id, branch_id });
    return;
  }
  const db = openDb(path);
  try {
    if (!hasHubProvisioned(db, branch_id)) appendHubProvisioned(db, { tenant: tenant_id, branch: branch_id, at: o.at ?? PROVISIONED_AT });
  } finally {
    db.close();
  }
}

/** `boot()` of a provisioned config after `provisionFor` (A3g); the same options and result as `boot()` */
export async function bootProvisioned(opts: BootOptions): Promise<BootHandle> {
  await provisionFor(opts.configPath);
  return boot(opts);
}
