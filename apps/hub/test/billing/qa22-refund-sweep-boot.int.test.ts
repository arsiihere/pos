import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type Database from 'better-sqlite3';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLogCapture } from '../helpers/log-capture';
import { offlineCloud } from '../helpers/stub-cloud';
import { stubConfigCloud } from '../helpers/stub-config-cloud';
import { bootProvisioned } from '../helpers/provisioned-db';

// ⚠️ 05 v1.0.84 QA22-1: boot runs the one-off sweep of lines a return left cooking once, after listen (step 8), with the
// hub's deps; a throwing sweep is logged `billing.refund_sweep_failed` and the hub still boots. What the sweep closes is
// qa22-refund-cancel.int.test.ts's.
const sweep = vi.hoisted(() => ({ calls: [] as Array<{ hubStarted: number; hasWriter: boolean }>, throws: false }));
vi.mock('../../src/billing/refund-sweep', () => ({
  sweepRefundedLines: (deps: { writer?: unknown; db: Database.Database }) => {
    // step 7 appends HubStarted after listen; the sweep runs at step 8, so it is already there
    const hubStarted = deps.db.prepare(`SELECT COUNT(*) FROM events WHERE event_type = 'HubStarted'`).pluck().get() as number;
    sweep.calls.push({ hubStarted, hasWriter: deps.writer !== undefined });
    if (sweep.throws) throw new Error('sweep failed');
    return [];
  },
}));

const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
  sweep.calls.length = 0;
  sweep.throws = false;
});

function writeConfig(): string {
  const dir = mkdtempSync(join(tmpdir(), 'pos-05-sweep-'));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'data'));
  mkdirSync(join(dir, 'backup'));
  const path = join(dir, 'config.json');
  writeFileSync(
    path,
    JSON.stringify({
      cloud_base_url: 'https://cloud.example',
      http_port: 3000,
      data_dir: join(dir, 'data'),
      backup_dir: join(dir, 'backup'),
      min_client_version: '1.0.0',
      backup_encryption_key: Buffer.alloc(32, 7).toString('base64'),
      advertised_host: '192.168.10.2',
      provisioned: { tenant_id: 'tenant-a', branch_id: 'branch-1', branch_name: 'Main', branch_api_key: 'test-branch-api-key' },
    }),
  );
  return path;
}

async function bootHub(): Promise<{ text: () => string }> {
  const capture = createLogCapture();
  const booted = await bootProvisioned({
    configPath: writeConfig(),
    wallNow: () => 1_761_000_000_000,
    monoNow: () => 0,
    logStream: capture.stream,
    configClient: stubConfigCloud(),
    cloudClient: offlineCloud(),
  });
  cleanups.push(() => booted.stop());
  return capture;
}

describe('[05 v1.0.84 QA22-1] boot runs the one-off refund sweep', () => {
  it('once per start, after listen (step 8), with the writer', async () => {
    await bootHub();
    expect(sweep.calls).toEqual([{ hubStarted: 1, hasWriter: true }]);
  });

  it('a throwing sweep is logged and the hub boots', async () => {
    sweep.throws = true;
    const log = await bootHub();
    expect(sweep.calls).toHaveLength(1);
    expect(log.text()).toContain('billing.refund_sweep_failed');
  });
});
