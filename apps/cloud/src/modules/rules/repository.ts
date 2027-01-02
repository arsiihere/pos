import type { RuleRow } from '@pos/domain';
import type { TenantSql } from '../../lib/config-version.js';

// 23 v0.2 §3: the SQL of `order_rules` (0054). Tenant SQL (`tenant_id = $1`); the branch was checked by the caller.

/** The rows for all branches and, with a branch, its own too: one statement, always in the same order. */
export function selectRules(db: TenantSql, branchId: string | null): Promise<RuleRow[]> {
  return db.query<RuleRow>(
    `SELECT key, branch_id, category_id, item_id, value FROM order_rules
      WHERE tenant_id = $1 AND (branch_id IS NULL OR branch_id = $2)
      ORDER BY key COLLATE "C", branch_id COLLATE "C", category_id COLLATE "C", item_id COLLATE "C"`,
    [branchId],
  );
}

/** The branches of a view (one, or all of them) and what their hubs can do; `lock`: in branch_id order (§3). */
export function selectRuleBranches(db: TenantSql, branchId: string | null, lock: boolean): Promise<Array<{ branch_id: string; hub_features: string[] | null }>> {
  return db.query(
    `SELECT branch_id, hub_features FROM branches WHERE tenant_id = $1 AND ($2::text IS NULL OR branch_id = $2) ORDER BY branch_id${lock ? ' FOR UPDATE' : ''}`,
    [branchId],
  );
}

/** Which of these ids this tenant has: 1 statement. */
export async function selectKnownIds(db: TenantSql, categories: readonly string[], items: readonly string[], roles: readonly string[]): Promise<{ categories: Set<string>; items: Set<string>; roles: Set<string> }> {
  const rows = await db.query<{ kind: 'c' | 'i' | 'r'; id: string }>(
    `SELECT 'c' AS kind, category_id AS id FROM categories WHERE tenant_id = $1 AND category_id = ANY($2)
     UNION ALL
     SELECT 'i', item_id FROM menu_items WHERE tenant_id = $1 AND item_id = ANY($3)
     UNION ALL
     SELECT 'r', role_id FROM roles WHERE tenant_id = $1 AND role_id = ANY($4)`,
    [categories, items, roles],
  );
  const of = (kind: 'c' | 'i' | 'r') => new Set(rows.filter((r) => r.kind === kind).map((r) => r.id));
  return { categories: of('c'), items: of('i'), roles: of('r') };
}

/** Each row written, or deleted when its value is null: 1 statement, whatever their number. */
export async function writeRules(db: TenantSql, rows: readonly RuleRow[], now: number): Promise<void> {
  await db.query(
    `WITH n AS (SELECT * FROM unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::jsonb[]) AS n (key, branch_id, category_id, item_id, value)),
          gone AS (
            DELETE FROM order_rules r USING n
             WHERE r.tenant_id = $1 AND n.value IS NULL AND r.key = n.key AND r.branch_id IS NOT DISTINCT FROM n.branch_id
               AND r.category_id IS NOT DISTINCT FROM n.category_id AND r.item_id IS NOT DISTINCT FROM n.item_id)
     INSERT INTO order_rules (tenant_id, key, branch_id, category_id, item_id, value, updated_at)
     SELECT $1, n.key, n.branch_id, n.category_id, n.item_id, n.value, $7 FROM n WHERE n.value IS NOT NULL
     ON CONFLICT ON CONSTRAINT order_rules_one DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at`,
    [rows.map((r) => r.key), rows.map((r) => r.branch_id), rows.map((r) => r.category_id), rows.map((r) => r.item_id), rows.map((r) => (r.value === null ? null : JSON.stringify(r.value))), now],
  );
}

/**
 * 23 E-4: a size added, restored or joined to its group takes every setting on which ALL other active sizes agree; where
 * they differ, or have none, its own stays. 1 statement; the rows it changed, with what stood there.
 */
export function copySizeRules(db: TenantSql, itemId: string, groupId: string, now: number): Promise<Array<{ key: string; branch_id: string | null; value: unknown; before: unknown }>> {
  return db.query(
    `WITH others AS (SELECT item_id FROM menu_items WHERE tenant_id = $1 AND variant_group_id = $3 AND item_id <> $2 AND archived_at IS NULL),
          agreed AS (
            SELECT r.key, r.branch_id, min(r.value::text)::jsonb AS value
              FROM order_rules r JOIN others o ON o.item_id = r.item_id
             WHERE r.tenant_id = $1
             GROUP BY r.key, r.branch_id
            HAVING count(*) = (SELECT count(*) FROM others) AND count(DISTINCT r.value) = 1),
          changed AS (
            SELECT a.key, a.branch_id, a.value, m.value AS before
              FROM agreed a
              LEFT JOIN order_rules m ON m.tenant_id = $1 AND m.item_id = $2 AND m.key = a.key AND m.branch_id IS NOT DISTINCT FROM a.branch_id
             WHERE m.value IS DISTINCT FROM a.value),
          written AS (
            INSERT INTO order_rules (tenant_id, key, branch_id, item_id, value, updated_at)
            SELECT $1, key, branch_id, $2, value, $4 FROM changed
            ON CONFLICT ON CONSTRAINT order_rules_one DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at)
     SELECT key, branch_id, value, before FROM changed ORDER BY key COLLATE "C", branch_id COLLATE "C"`,
    [itemId, groupId, now],
  );
}
