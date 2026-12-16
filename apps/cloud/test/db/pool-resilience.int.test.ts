/// <reference types="node" />
import net from 'node:net';
import pg from 'pg';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMigrationPool, createPool } from '../../src/db/migrate';
import { fixedClock } from '../../src/lib/clock';
import { SystemContext } from '../../src/cli/system-context';
import { inTransaction, withIdempotency } from '../../src/lib/idempotency';
import { registerHub } from '../../src/modules/hub-registration/service';
import { loadCloudEnv } from '../../src/lib/env';
import { testIdGen } from '../../src/lib/ids';
import { testSecrets } from '../../src/lib/secrets';
import { buildCloudServer } from '../../src/server';
import { createTestCloud } from '../helpers/test-cloud';

// 09 §6.3 C-6 (T5): pool settings and broken-client handling. Short configurable timeouts: nothing waits
// seconds and nothing depends on the network (AD-32: no timing asserts).
const DATABASE_URL = process.env.DATABASE_URL ?? 'postgres://pos:pos@127.0.0.1:5433/pos_test';
const cleanups: Array<() => Promise<void>> = [];

describe('pool resilience [09 §6.3]', () => {
  afterEach(async () => {
    for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  });

  it('[09 T5 #1] a terminated idle backend does not crash the process; health answers 200 next', async () => {
    const cloud = await createTestCloud();
    cleanups.push(() => cloud.close());
    const pid = (await cloud.pool.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0]!.pid;
    const admin = new pg.Client({ connectionString: DATABASE_URL });
    await admin.connect();
    cleanups.push(() => admin.end());
    await admin.query('SELECT pg_terminate_backend($1)', [pid]);
    await vi.waitFor(() => expect(cloud.pool.totalCount).toBe(0));
    const res = await cloud.app.inject({ method: 'GET', url: '/v1/health' });
    expect(res.statusCode).toBe(200);
  });

  it('[09 T5 #2] statement_timeout cancels a slow transaction server-side; its write is rolled back, the next commits', async () => {
    const pool = createPool(DATABASE_URL, { statementTimeoutMs: 200 });
    const table = `pool_resilience_${process.pid}`;
    cleanups.push(async () => {
      await pool.query(`DROP TABLE IF EXISTS ${table}`);
      await pool.end();
    });
    await pool.query(`CREATE TABLE ${table} (n int NOT NULL)`);
    await expect(
      inTransaction(pool, async (client) => {
        await client.query(`INSERT INTO ${table} VALUES (1)`);
        await client.query('SELECT pg_sleep(1)');
      }),
    ).rejects.toMatchObject({ code: '57014' });
    await inTransaction(pool, async (client) => {
      await client.query(`INSERT INTO ${table} VALUES (2)`);
    });
    const rows = await pool.query<{ n: number }>(`SELECT n FROM ${table} ORDER BY n`);
    expect(rows.rows.map((r) => r.n)).toEqual([2]);
  });

  it('[09 T5 #3] a DB that accepts and never answers: health → 503 SERVICE_UNAVAILABLE', async () => {
    const silent = net.createServer(() => {});
    await new Promise<void>((resolve) => silent.listen(0, '127.0.0.1', resolve));
    const sockets = new Set<net.Socket>();
    silent.on('connection', (socket) => sockets.add(socket));
    const port = (silent.address() as net.AddressInfo).port;
    const pool = createPool(`postgres://pos:pos@127.0.0.1:${port}/pos_test`, { connectionTimeoutMs: 300 });
    const app = buildCloudServer({
      pool,
      env: loadCloudEnv({
        DATABASE_URL: 'unused',
        JWT_SECRET: 'j'.repeat(32),
        REFRESH_TOKEN_SECRET: 'r'.repeat(32),
        PORT: '3001',
        HUB_MIN_VERSION: '1.0.0',
      }),
      clock: fixedClock(1_761_000_000_000),
      ids: testIdGen(),
      secrets: testSecrets(),
      release: '0.0.0',
    });
    cleanups.push(async () => {
      await app.close();
      await pool.end();
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve) => silent.close(() => resolve()));
    });
    const res = await app.inject({ method: 'GET', url: '/v1/health' });
    expect(res.statusCode).toBe(503);
    expect(res.json().error.code).toBe('SERVICE_UNAVAILABLE');
  });

  it('[09 T5 #4] defaults: the app pool has statement_timeout 10s; the migration pool has none', async () => {
    const app = createPool(DATABASE_URL);
    const migration = createMigrationPool(DATABASE_URL);
    cleanups.push(async () => {
      await app.end();
      await migration.end();
    });
    expect((await app.query<{ statement_timeout: string }>('SHOW statement_timeout')).rows[0]!.statement_timeout).toBe('10s');
    expect((await migration.query<{ statement_timeout: string }>('SHOW statement_timeout')).rows[0]!.statement_timeout).toBe('0');
  });

  // T5 #5 (fails before task 5): a client whose transaction failed is destroyed, never handed out again.
  // A one-client pool makes the reuse visible: the next connection must be a new backend.
  describe('[09 T5 #5] a failed transaction destroys its client', () => {
    const sites: Array<[string, (pool: pg.Pool) => Promise<unknown>]> = [
      ['inTransaction (idempotency.ts:22)', (pool) => inTransaction(pool, async () => Promise.reject(new Error('boom')))],
      [
        'withIdempotency (idempotency.ts:64)',
        (pool) =>
          withIdempotency(
            { pool, clock: fixedClock(1_761_000_000_000), tenant: Object.freeze({ tenantId: '01JBF3Q8ZK4M2N6P7R9S0T1V2X', branchIds: [] }), log: { error() {} } },
            { key: '01JBF3Q8ZK4M2N6P7R9S0T1V2W', method: 'POST', path: '/v1/x', body: null },
            async () => Promise.reject(new Error('boom')),
          ),
      ],
      ['SystemContext.tx (system-context.ts:19)', (pool) => new SystemContext(pool).tx(async () => Promise.reject(new Error('boom')))],
      [
        'registerHub (hub-registration/service.ts:37)',
        (pool) =>
          registerHub(
            pool,
            { registrationCode: 'NO-SUCH-CODE', idempotencyKey: '01JBF3Q8ZK4M2N6P7R9S0T1V2W', acceptedKinds: ['new_branch'] },
            { clock: fixedClock(1_761_000_000_000), ids: testIdGen(), secrets: testSecrets() },
          ),
      ],
    ];

    it.each(sites)('%s', async (_name, run) => {
      const pool = new pg.Pool({ connectionString: DATABASE_URL, max: 1 });
      cleanups.push(() => pool.end());
      const before = (await pool.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0]!.pid;
      expect(pool.totalCount).toBe(1);
      await expect(run(pool)).rejects.toBeDefined();
      expect(pool.totalCount).toBe(0);
      const after = (await pool.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0]!.pid;
      expect(after).not.toBe(before);
    });
  });
});
