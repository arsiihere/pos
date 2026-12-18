// 10 A15c (§4.2): `/health` carries `quiet` once provisioned (never in the setup phase, never to a guest); every
// committed person event reaches it (A15a, in memory).
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { type BootHandle } from '../../src/lib/boot';
import { quietOk } from '../../src/lifecycle/quiet';
import { offlineCloud } from '../helpers/stub-cloud';
import { stubConfigCloud } from '../helpers/stub-config-cloud';
import { bootProvisioned } from '../helpers/provisioned-db';

const WALL = 1_761_000_000_000;
const HOST = '192.168.10.2:3000';
const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

async function bootHub(provisioned: boolean): Promise<BootHandle> {
  const dir = mkdtempSync(join(tmpdir(), 'pos-quiet-'));
  const dataDir = join(dir, 'data');
  mkdirSync(dataDir);
  const path = join(dir, 'config.json');
  writeFileSync(
    path,
    JSON.stringify({
      cloud_base_url: 'https://cloud.example',
      http_port: 3000,
      data_dir: dataDir,
      backup_dir: dataDir,
      min_client_version: '1.0.0',
      backup_encryption_key: Buffer.alloc(32, 7).toString('base64'),
      advertised_host: '192.168.10.2',
      guest_network_cidrs: ['192.168.20.0/24'],
      ...(provisioned ? { provisioned: { tenant_id: 'tenant-a', branch_id: 'branch-1', branch_name: 'Main', branch_api_key: 'k' } } : {}),
    }),
  );
  const handle = await bootProvisioned({ configPath: path, wallNow: () => WALL, monoNow: () => 0, configClient: stubConfigCloud(), cloudClient: offlineCloud(), ifaces: ['192.168.10.2'] });
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  cleanups.push(() => handle.stop());
  return handle;
}

const health = async (h: BootHandle, remoteAddress = '127.0.0.1') =>
  (await h.app.inject({ method: 'GET', url: '/health', headers: { host: HOST }, remoteAddress })).json().data as Record<string, unknown>;

describe('[10 A15c] /health.quiet', () => {
  it('provisioned: quiet = { ok, reason, idle_minutes }; no person event yet → quiet; a person event → recent_activity', async () => {
    const h = await bootHub(true);
    expect(await health(h)).toMatchObject({ quiet: { ok: true, reason: 'ok' } });
    expect(quietOk()).toBe(true);
    h.deps.writer.run((tx) =>
      tx.append([
        { stream_type: 'hub', stream_id: 'branch-1', event_type: 'HubStarted', schema_version: 1, payload: { hub_down_at: null, hub_up_at: WALL, events_replayed: 0, missed_fires: 0, boot_ms: 1 }, occurred_at: WALL, actor_id: 'S_MGR', device_id: 'D1' },
      ]),
    );
    expect(await health(h)).toMatchObject({ quiet: { ok: false, reason: 'recent_activity', idle_minutes: 0 } });
    expect(quietOk()).toBe(false);
    expect(await health(h, '192.168.20.7')).not.toHaveProperty('quiet');
  });

  it('setup phase: no quiet', async () => {
    const h = await bootHub(false);
    expect(await health(h)).not.toHaveProperty('quiet');
  });
});
