import { SupplierPushAdded, SupplierPushLine, type OwnerPushRequest, type SupplierAck } from '@pos/events';
import type { FastifyBaseLogger } from 'fastify';
import type pg from 'pg';
import { TenantLevelRepository } from '../../db/tenant-level-repository.js';
import type { TenantContext } from '../../db/tenant-scoped-repository.js';
import type { Clock } from '../../lib/clock.js';
import { bumpConfigVersion } from '../../lib/config-version.js';
import { inTransaction } from '../../lib/idempotency.js';
import { askResetIfRestored, insertAdded, insertLines, markFresh } from './repository.js';

// 14 v0.3 P-2, P-32: the suppliers' part of the owner push, after the days are stored and in a transaction of its own: a
// batch that does not pass is not confirmed and is logged by its ids; the days stay.
// Statements: the generation under the row's lock, the freshness; + 1 with new suppliers (+ 1 when one is new: the
// config version, so the snapshot carries it), + 2 with lines.
export async function ingestSuppliers(pool: pg.Pool, clock: Clock, tenant: TenantContext, push: OwnerPushRequest, log: Pick<FastifyBaseLogger, 'warn'>): Promise<SupplierAck> {
  const part = push.suppliers!;
  const branchId = tenant.branchIds[0]!;
  const now = clock.branchNow();
  const added = SupplierPushAdded.array().safeParse(part.added);
  const lines = SupplierPushLine.array().safeParse(part.lines);
  const good = added.success && lines.success;
  try {
    const taken = await inTransaction(pool, async (client) => {
      const db = new TenantLevelRepository(tenant, client);
      const [row] = await db.query<{ generation: number }>('SELECT generation FROM branch_owner_sync WHERE tenant_id = $1 AND branch_id = $2 FOR UPDATE', [branchId]);
      if (row?.generation !== push.generation) return false;
      if (good && added.data.length > 0 && (await insertAdded(db, branchId, added.data, now)) > 0) await bumpConfigVersion(db, { kind: 'branch', branchId });
      if (good && lines.data.length > 0) {
        if (await askResetIfRestored(db, branchId, push.generation, lines.data)) return false;
        await insertLines(db, branchId, push.generation, lines.data, now);
      }
      await markFresh(db, { branchId, generation: push.generation, head: part.head, hubTime: push.hub_time, now });
      return true;
    });
    if (taken && good) return { up_to: lines.data.at(-1)?.line_id ?? null };
    if (!good) log.warn({ branch_id: branchId, line_ids: idsOf(part.lines), supplier_ids: idsOf(part.added) }, 'suppliers.push_refused');
  } catch (err) {
    log.warn({ branch_id: branchId, code: (err as { code?: unknown }).code }, 'suppliers.push_failed');
  }
  return null;
}

/** The first few ids, nothing else of an entry. */
function idsOf(entries: readonly unknown[]): string[] {
  return entries.slice(0, 5).map((e) => {
    const { line_id, supplier_id } = (e ?? {}) as { line_id?: unknown; supplier_id?: unknown };
    return String(line_id ?? supplier_id ?? '?').slice(0, 64);
  });
}
