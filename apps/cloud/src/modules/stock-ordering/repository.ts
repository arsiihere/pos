import type { SnapshotOrderingItem } from '@pos/events';
import type { TenantSql } from '../../lib/config-version.js';

// 15 v0.3 §5 "Cloud 8A": the SQL of an item's limits, safety and suppliers at one branch (0041). Tenant SQL goes through
// TenantLevelRepository (`tenant_id = $1`); the branch was checked by the caller.

export type StockUnit = 'g' | 'ml' | 'piece';
export interface OrderingSupplier {
  supplier_id: string;
  pack_qty: number | null;
  lead_days: number;
}
export interface OrderingRecord {
  stock_unit: StockUnit;
  min_qty: number | null;
  max_qty: number | null;
  safety_bp: number | null;
  /** 15 v0.4 O-45; says nothing about a unit */
  keep_days: number | null;
  /** by rank */
  suppliers: OrderingSupplier[];
}
interface ItemRecord {
  stock_unit: StockUnit;
  kind: 'prepared' | 'ingredient' | 'packet';
  archived: boolean;
}

/** One statement: the item, and what is stored for it at this branch. `lock` holds the item, as for its other branch rows. */
export async function selectOrdering(db: TenantSql, stockItemId: string, branchId: string, lock = false): Promise<{ item: ItemRecord; stored: OrderingRecord | null } | undefined> {
  const rows = await db.query<ItemRecord & { ordering: OrderingRecord | null }>(
    `SELECT s.stock_unit, s.kind, s.archived_at IS NOT NULL AS archived,
            (SELECT json_build_object('stock_unit', o.stock_unit, 'min_qty', o.min_qty, 'max_qty', o.max_qty, 'safety_bp', o.safety_bp, 'keep_days', o.keep_days, 'suppliers', COALESCE(
                (SELECT json_agg(json_build_object('supplier_id', x.supplier_id, 'pack_qty', x.pack_qty, 'lead_days', x.lead_days) ORDER BY x.rank)
                   FROM stock_item_suppliers x WHERE x.tenant_id = o.tenant_id AND x.branch_id = o.branch_id AND x.stock_item_id = o.stock_item_id), '[]'::json))
               FROM stock_item_ordering o WHERE o.tenant_id = s.tenant_id AND o.branch_id = $3 AND o.stock_item_id = s.stock_item_id) AS ordering
       FROM stock_items s WHERE s.tenant_id = $1 AND s.stock_item_id = $2${lock ? ' FOR UPDATE OF s' : ''}`,
    [stockItemId, branchId],
  );
  const row = rows[0];
  if (row === undefined) return undefined;
  const { ordering, ...item } = row;
  return { item, stored: ordering };
}

export async function upsertOrdering(db: TenantSql, stockItemId: string, branchId: string, o: OrderingRecord, now: number): Promise<void> {
  await db.query(
    `INSERT INTO stock_item_ordering (tenant_id, branch_id, stock_item_id, stock_unit, min_qty, max_qty, safety_bp, keep_days, updated_at)
     SELECT tenant_id, $2, $3, $4, $5::int, $6::int, $7::int, $8::int, $9::bigint FROM tenants WHERE tenant_id = $1
     ON CONFLICT (tenant_id, branch_id, stock_item_id) DO UPDATE SET stock_unit = excluded.stock_unit, min_qty = excluded.min_qty,
       max_qty = excluded.max_qty, safety_bp = excluded.safety_bp, keep_days = excluded.keep_days, updated_at = excluded.updated_at`,
    [branchId, stockItemId, o.stock_unit, o.min_qty, o.max_qty, o.safety_bp, o.keep_days, now],
  );
}

/** The whole list again, 2 statements whatever its length. */
export async function replaceSuppliers(db: TenantSql, stockItemId: string, branchId: string, suppliers: readonly OrderingSupplier[]): Promise<void> {
  await db.query('DELETE FROM stock_item_suppliers WHERE tenant_id = $1 AND branch_id = $2 AND stock_item_id = $3', [branchId, stockItemId]);
  await db.query(
    `INSERT INTO stock_item_suppliers (tenant_id, branch_id, stock_item_id, supplier_id, rank, pack_qty, lead_days)
     SELECT t.tenant_id, $2, $3, x.supplier_id, x.rank, x.pack_qty, x.lead_days
       FROM tenants t, jsonb_to_recordset($4::jsonb) AS x(supplier_id TEXT, rank INT, pack_qty INT, lead_days INT) WHERE t.tenant_id = $1`,
    [branchId, stockItemId, JSON.stringify(suppliers.map((s, i) => ({ ...s, rank: i + 1 })))],
  );
}

/** Its suppliers go with it (0041's ON DELETE CASCADE). */
export async function deleteOrdering(db: TenantSql, stockItemId: string, branchId: string): Promise<void> {
  await db.query('DELETE FROM stock_item_ordering WHERE tenant_id = $1 AND branch_id = $2 AND stock_item_id = $3', [branchId, stockItemId]);
}

/**
 * 01a row C-1: the snapshot's `ordering`, one statement, by item in code-unit order. A row typed in a unit the item no longer
 * has is sent with its old unit (the hub ignores it, O-3). An archived item, or one that is prepared now, is not ordered.
 * ⚠️ 15 v0.4 C-2: `keep_days` is not sent, and a row that holds only it is left out.
 */
export async function selectSnapshotOrdering(db: TenantSql, branchId: string): Promise<SnapshotOrderingItem[]> {
  const rows = await db.query<{ item: SnapshotOrderingItem }>(
    `SELECT json_strip_nulls(json_build_object('stock_item_id', o.stock_item_id, 'stock_unit', o.stock_unit, 'min_qty', o.min_qty, 'max_qty', o.max_qty,
              'safety_bp', o.safety_bp, 'suppliers', COALESCE(
                (SELECT json_agg(json_build_object('supplier_id', x.supplier_id, 'pack_qty', x.pack_qty, 'lead_days', x.lead_days) ORDER BY x.rank)
                   FROM stock_item_suppliers x WHERE x.tenant_id = o.tenant_id AND x.branch_id = o.branch_id AND x.stock_item_id = o.stock_item_id), '[]'::json))) AS item
       FROM stock_item_ordering o
       JOIN stock_items s ON s.tenant_id = o.tenant_id AND s.stock_item_id = o.stock_item_id
      WHERE o.tenant_id = $1 AND o.branch_id = $2 AND s.archived_at IS NULL AND s.kind <> 'prepared'
        AND (o.min_qty IS NOT NULL OR o.safety_bp IS NOT NULL OR EXISTS (
          SELECT 1 FROM stock_item_suppliers x WHERE x.tenant_id = o.tenant_id AND x.branch_id = o.branch_id AND x.stock_item_id = o.stock_item_id))
      ORDER BY o.stock_item_id COLLATE "C"`,
    [branchId],
  );
  return rows.map((r) => r.item);
}
