/// <reference types="node" />
import { readFileSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedDemo } from '../../src/cli/seed-demo';
import { buildSnapshot } from '../../src/modules/config-sync/builder';
import { createTestCloud, truncateAll, type TestCloud } from '../helpers/test-cloud';

// 20 P-1, §8, plan task 0: the owner's proof. The file holds the bytes of the demo restaurant's three snapshots as
// they were BEFORE the first line of spec 20 was written; with no type price set they must never change because of it.
// Ids are new on every seed, so each one is replaced by its place of first appearance; nothing else is touched, the
// order of the keys included. Another spec that adds a key to the snapshot writes the file anew, with its own reason:
// WRITE_NOTHING_SET=1 on a commit that holds only that change.
const FILE = new URL('../fixtures/type-prices-nothing-set.jsonl', import.meta.url);
const ULID = /\b[0-7][0-9A-HJKMNP-TV-Z]{25}\b/g;

const withoutIds = (bytes: string): string => {
  const seen = new Map<string, string>();
  return bytes.replace(ULID, (id) => {
    if (!seen.has(id)) seen.set(id, `id-${seen.size + 1}`);
    return seen.get(id)!;
  });
};

describe('20 P-1: nothing set, nothing changed', () => {
  let cloud: TestCloud;
  beforeAll(async () => {
    cloud = await createTestCloud();
    await truncateAll(cloud.pool);
    await cloud.app.listen({ port: 0, host: '127.0.0.1' });
  });
  afterAll(async () => {
    await cloud.close();
  });

  it('[20 P-1] the demo restaurant\'s snapshots are, byte for byte, those from before type prices', async () => {
    const base = `http://127.0.0.1:${(cloud.app.server.address() as AddressInfo).port}`;
    await seedDemo(base, 'Arif Chatkhara', { pool: cloud.pool, out: () => undefined });
    const branches = (
      await cloud.pool.query<{ tenant_id: string; branch_id: string }>(`SELECT tenant_id, branch_id FROM branches ORDER BY name`)
    ).rows;
    expect(branches).toHaveLength(3);
    const tenant = Object.freeze({ tenantId: branches[0]!.tenant_id, branchIds: Object.freeze(branches.map((b) => b.branch_id)) });
    const client = await cloud.pool.connect();
    const lines: string[] = [];
    try {
      for (const b of branches) {
        const wire = await buildSnapshot(client, tenant, b.branch_id, {
          config_version: 1,
          currency_code: 'PKR',
          tax_enabled: true,
          day_stale_after_hours: 16,
          day_min_gap_hours: 4,
          business_day_end_local_ms: 14_400_000,
        });
        lines.push(withoutIds(JSON.stringify(wire)));
      }
    } finally {
      client.release();
    }
    const now = `${lines.join('\n')}\n`;
    if (process.env.WRITE_NOTHING_SET === '1') writeFileSync(FILE, now);
    expect(now).toBe(readFileSync(FILE, 'utf8'));
  }, 120_000);
});
