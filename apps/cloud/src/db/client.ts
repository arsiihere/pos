import pg from 'pg';

// 09 §6.3 C-6: a dead idle connection must not crash the process; log and move on (never rethrow).
function onPoolError(err: Error): void {
  process.stderr.write(`pg pool error: ${err.message}\n`);
}

// App and CLI pool. statement_timeout is enforced by the server, so a cancelled statement rolls its
// transaction back; a client-side query_timeout would hand back a client still inside the transaction (CD3-1).
export function createPool(url: string, o?: { statementTimeoutMs?: number; connectionTimeoutMs?: number }): pg.Pool {
  const pool = new pg.Pool({
    connectionString: url,
    max: 5,
    connectionTimeoutMillis: o?.connectionTimeoutMs ?? 5000,
    statement_timeout: o?.statementTimeoutMs ?? 10000,
  });
  pool.on('error', onPoolError);
  return pool;
}

// Boot migrations only: no statement_timeout, so a long migration is never cut off.
export function createMigrationPool(url: string): pg.Pool {
  const pool = new pg.Pool({ connectionString: url, max: 1, connectionTimeoutMillis: 5000 });
  pool.on('error', onPoolError);
  return pool;
}
