import { DomainError } from '@pos/domain';
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';

export function registerHealthRoutes(app: FastifyInstance, deps: { pool: pg.Pool; release: string }): void {
  app.get('/v1/health', { config: { tenantScope: 'none' } }, async () => {
    try {
      // 09 §6.3: a blackholed DB answers 503 instead of hanging. @types/pg 8.23.1 lacks query_timeout on
      // QueryConfig; pg 8.23.1 honours it.
      const q: pg.QueryConfig & { query_timeout: number } = { text: 'SELECT 1', query_timeout: 2000 };
      await deps.pool.query(q);
    } catch {
      throw new DomainError('SERVICE_UNAVAILABLE');
    }
    return { data: { status: 'ok', version: deps.release, db: 'ok' } };
  });
}
