import { createHash } from 'node:crypto';
import { DomainError } from '@pos/domain';
import { TableQrDocument, type PutTableQrBody, type SnapshotTableQr, type TableQrWire } from '@pos/events';
import type pg from 'pg';
import { TenantLevelRepository } from '../../db/tenant-level-repository.js';
import type { TenantContext } from '../../db/tenant-scoped-repository.js';
import type { Clock } from '../../lib/clock.js';
import { writeConfigAudit } from '../../lib/config-audit.js';
import { bumpConfigVersion, type TenantSql } from '../../lib/config-version.js';
import { inTransaction } from '../../lib/idempotency.js';
import type { IdGen } from '../../lib/ids.js';
import type { CloudTestHooks } from '../../server.js';
import { assertBranchAllowed } from '../restaurant/service.js';

// 02q §5.3, §6.6: a branch's table QR ordering. One document, saved whole; two owners at once: the second reads
// CONFIG_STALE. A write that changes nothing writes nothing.

export interface TableQrDeps {
  pool: pg.Pool;
  clock: Clock;
  ids: IdGen;
  testHooks?: CloudTestHooks;
}

const DEFAULTS = TableQrDocument.parse({ enabled: false });
/** JSONB forgets the order of keys: the document is read through its schema, which gives it back */
const read = (stored: unknown): TableQrDocument => (stored === null ? DEFAULTS : TableQrDocument.parse(stored));
const versionOf = (branchId: string, d: TableQrDocument): string => createHash('sha256').update(JSON.stringify([branchId, d])).digest('hex').slice(0, 32);

async function select(repo: TenantSql, branchId: string, lock: boolean): Promise<TableQrDocument | null> {
  const [row] = await repo.query<{ document: unknown }>(
    `SELECT s.document FROM branches b LEFT JOIN table_qr_settings s ON s.tenant_id = b.tenant_id AND s.branch_id = b.branch_id
      WHERE b.tenant_id = $1 AND b.branch_id = $2${lock ? ' FOR UPDATE OF b' : ''}`,
    [branchId],
  );
  if (row === undefined) throw new DomainError('BRANCH_NOT_FOUND', { branch_id: branchId });
  return row.document === null ? null : read(row.document);
}
const wire = (branchId: string, stored: TableQrDocument | null): TableQrWire => {
  const d = stored ?? DEFAULTS;
  return { ...d, branch_id: branchId, version: versionOf(branchId, d), saved: stored !== null };
};

export async function getTableQr(deps: TableQrDeps, tenant: TenantContext, branchId: string): Promise<TableQrWire> {
  assertBranchAllowed(tenant, branchId);
  return wire(branchId, await select(new TenantLevelRepository(tenant, deps.pool), branchId, false));
}

const refsOf = (d: TableQrDocument): { items: string[]; categories: string[] } => ({
  items: [...d.shortcuts.flatMap((s) => (s.kind === 'order' ? [s.item_id] : [])), ...d.highlights.map((h) => h.item_id), ...(d.after_meal_item_id === null ? [] : [d.after_meal_item_id])],
  categories: [...d.best_seller_category_ids, ...d.repeat_category_ids],
});

/** PUT: 404 branch → 409 CONFIG_STALE → 422 CONFIG_REFERENCE_INVALID for a new dish or category that is not on the menu any more → upsert, audit, the branch's bump. */
export async function putTableQr(deps: TableQrDeps, req: { tenant: TenantContext; ownerUserId: string }, branchId: string, body: PutTableQrBody): Promise<TableQrWire> {
  assertBranchAllowed(req.tenant, branchId);
  return inTransaction(deps.pool, async (client) => {
    const repo = new TenantLevelRepository(req.tenant, client);
    const before = await select(repo, branchId, true);
    const { expected_version, ...after } = body;
    if (expected_version !== versionOf(branchId, before ?? DEFAULTS)) throw new DomainError('CONFIG_STALE', { entity: 'table_qr', id: branchId });
    if (before !== null && JSON.stringify(before) === JSON.stringify(after)) return wire(branchId, before);

    // QA P6-12 (the lead, 30 Dec): what the last save had and was archived since stops no save; the snapshot leaves it out (§5.3)
    const [had, has] = [refsOf(before ?? DEFAULTS), refsOf(after)];
    const items = has.items.filter((id) => !had.items.includes(id));
    const categories = has.categories.filter((id) => !had.categories.includes(id));
    const known = await repo.query<{ id: string; kind: 'menu_item' | 'category' }>(
      `SELECT item_id AS id, 'menu_item' AS kind FROM menu_items WHERE tenant_id = $1 AND item_id = ANY($2) AND archived_at IS NULL
       UNION ALL
       SELECT category_id, 'category' FROM categories WHERE tenant_id = $1 AND category_id = ANY($3) AND archived_at IS NULL`,
      [items, categories],
    );
    const missing = (ids: string[], entity: 'menu_item' | 'category') => ids.find((id) => !known.some((k) => k.kind === entity && k.id === id));
    for (const [ids, entity] of [[items, 'menu_item'], [categories, 'category']] as const) {
      const id = missing(ids, entity);
      if (id !== undefined) throw new DomainError('CONFIG_REFERENCE_INVALID', { entity, id });
    }
    await repo.query(
      `INSERT INTO table_qr_settings (tenant_id, branch_id, document, updated_at) SELECT tenant_id, $2, $3::jsonb, $4::bigint FROM tenants WHERE tenant_id = $1
       ON CONFLICT (tenant_id, branch_id) DO UPDATE SET document = EXCLUDED.document, updated_at = EXCLUDED.updated_at`,
      [branchId, JSON.stringify(after), deps.clock.branchNow()],
    );
    await writeConfigAudit(repo, { actor: { kind: 'owner', ownerUserId: req.ownerUserId }, entity: 'table_qr', entityId: branchId, branchId, action: before === null ? 'create' : 'update', before, after }, deps);
    await bumpConfigVersion(repo, { kind: 'branch', branchId });
    return wire(branchId, after);
  });
}

/** The snapshot key, one statement; absent = never saved. What was archived since is left out (§5.3). */
export async function selectSnapshotTableQr(level: TenantSql, branchId: string, offered: { items: ReadonlySet<string>; deals: ReadonlySet<string>; categories: ReadonlySet<string> }): Promise<SnapshotTableQr | undefined> {
  const [row] = await level.query<{ document: unknown; media: SnapshotTableQr['media'] }>(
    `SELECT document, COALESCE((SELECT json_agg(json_build_object('target_id', m.target_id, 'kind', m.kind, 'sha256', m.sha256, 'content_type', m.content_type, 'bytes', octet_length(m.data)) ORDER BY m.target_id COLLATE "C", m.kind)
                                  FROM menu_media m WHERE m.tenant_id = s.tenant_id), '[]'::json) AS media
       FROM table_qr_settings s WHERE s.tenant_id = $1 AND s.branch_id = $2`,
    [branchId],
  );
  if (row === undefined) return undefined;
  const d = read(row.document);
  return {
    ...d,
    shortcuts: d.shortcuts.filter((s) => s.kind === 'call' || offered.items.has(s.item_id)),
    highlights: d.highlights.filter((h) => offered.items.has(h.item_id)),
    after_meal_item_id: d.after_meal_item_id !== null && offered.items.has(d.after_meal_item_id) ? d.after_meal_item_id : null,
    best_seller_category_ids: d.best_seller_category_ids.filter((id) => offered.categories.has(id)),
    repeat_category_ids: d.repeat_category_ids.filter((id) => offered.categories.has(id)),
    media: row.media.filter((m) => offered.items.has(m.target_id) || offered.deals.has(m.target_id)),
  };
}
