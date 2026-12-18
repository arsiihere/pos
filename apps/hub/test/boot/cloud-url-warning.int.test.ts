import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import { offlineCloud } from '../helpers/stub-cloud';
import { stubConfigCloud } from '../helpers/stub-config-cloud';
import { bootProvisioned } from '../helpers/provisioned-db';

// 09 §6.13 H-1 (T6): one pino-format warning line at boot, in both phases; boot continues.
const WALL = 1_761_000_000_000;
const WARNING = 'cloud_base_url is not https: the branch API key would travel in plaintext';

describe('boot warning for a non-https cloud_base_url [09 §6.13]', () => {
  const cleanups: Array<() => Promise<void> | void> = [];
  afterEach(async () => {
    for (const cleanup of cleanups.splice(0)) await cleanup();
  });

  it.each([
    ['setup phase (unprovisioned)', false],
    ['provisioned phase', true],
  ])('%s: http:// → one warning line; the hub still boots', async (_name, provisioned) => {
    const out = await bootWith('http://example.com', provisioned);
    const lines = out().split('\n').filter((line) => line.includes(WARNING));
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0]!)).toMatchObject({ level: 40, msg: WARNING, cloud_base_url: 'http://example.com' });
  });

  it('https:// → no warning line', async () => {
    const out = await bootWith('https://pos.linecard.co/v1', true);
    expect(out()).not.toContain(WARNING);
  });

  async function bootWith(cloudBaseUrl: string, provisioned: boolean): Promise<() => string> {
    const chunks: Buffer[] = [];
    const logStream = new Writable({
      write(chunk, _encoding, callback) {
        chunks.push(Buffer.from(chunk));
        callback();
      },
    });
    const cfg = writeConfig(cloudBaseUrl, provisioned);
    const booted = await bootProvisioned({
      configPath: cfg.path,
      wallNow: () => WALL,
      monoNow: () => 0,
      logStream,
      configClient: stubConfigCloud(),
      cloudClient: offlineCloud(),
    });
    cleanups.push(() => booted.stop(), cfg.cleanup);
    expect(booted.app).toBeDefined();
    return () => Buffer.concat(chunks).toString('utf8');
  }
});

function writeConfig(cloudBaseUrl: string, provisioned: boolean): { path: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'pos-boot-url-'));
  const dataDir = join(dir, 'data');
  const backupDir = join(dir, 'backup');
  mkdirSync(dataDir);
  mkdirSync(backupDir);
  const path = join(dir, 'config.json');
  const body: Record<string, unknown> = {
    cloud_base_url: cloudBaseUrl,
    http_port: 3000,
    data_dir: dataDir,
    backup_dir: backupDir,
    min_client_version: '1.0.0',
    backup_encryption_key: Buffer.alloc(32, 7).toString('base64'),
  };
  if (provisioned) {
    body.advertised_host = '192.168.10.2';
    body.provisioned = { tenant_id: 'tenant-a', branch_id: 'branch-1', branch_name: 'Main', branch_api_key: 'test-branch-api-key' };
  }
  writeFileSync(path, JSON.stringify(body));
  return { path, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}
