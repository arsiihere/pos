import type { TenantSql } from '../../lib/config-version.js';
import { itemPriceRecord, PRICE_COLUMNS, type ItemPriceRecord, type RawPrice } from '../inventory/repository.js';

// 08 v1.4.9 Part D §3.7 (E6-4, E6-10): the SQL of the delivery prices. Tenant SQL goes through TenantLevelRepository
// (`tenant_id = $1`); the branch was checked by the caller.

export async function selectStockItemsByIds(db: TenantSql, ids: readonly string[]): Promise<Map<string, { name: string; stock_unit: string; archived: boolean }>> {
  const rows = await db.query<{ stock_item_id: string; name: string; stock_unit: string; archived: boolean }>(
    `SELECT stock_item_id, name, stock_unit, archived_at IS NOT NULL AS archived FROM stock_items WHERE tenant_id = $1 AND stock_item_id = ANY($2)`,
    [ids],
  );
  return new Map(rows.map((r) => [r.stock_item_id, r]));
}

export interface KeepRecord {
  receipt_event_id: string;
  line_no: number;
  amount_minor: bigint;
  price_id: string | null;
  created_at: number;
}
interface RawKeep {
  stock_item_id: string;
  receipt_event_id: string;
  line_no: number;
  amount_minor: string;
  price_id: string | null;
  created_at: string;
}
const keepRecord = (r: RawKeep): KeepRecord => ({
  receipt_event_id: r.receipt_event_id,
  line_no: r.line_no,
  amount_minor: BigInt(r.amount_minor),
  price_id: r.price_id,
  created_at: Number(r.created_at),
});

/** E6-6 with E6-10: the branch's setting, and its answers by item. */
export async function selectSettingAndKeeps(db: TenantSql, branchId: string): Promise<{ alert_bp: number; keeps: Map<string, KeepRecord> }> {
  const rows = await db.query<{ receipt_price_alert_bp: number } & { [K in keyof RawKeep]: RawKeep[K] | null }>(
    `SELECT e.receipt_price_alert_bp, k.stock_item_id, k.receipt_event_id, k.line_no, k.amount_minor, k.price_id, k.created_at
       FROM branch_engine_settings e
       LEFT JOIN delivery_price_keeps k ON k.tenant_id = e.tenant_id AND k.branch_id = e.branch_id
      WHERE e.tenant_id = $1 AND e.branch_id = $2`,
    [branchId],
  );
  if (rows[0] === undefined) throw new Error(`no engine settings row for branch ${branchId}`);
  return {
    alert_bp: rows[0].receipt_price_alert_bp,
    keeps: new Map(rows.flatMap((r) => (r.stock_item_id === null ? [] : [[r.stock_item_id, keepRecord(r as RawKeep)] as const]))),
  };
}

/** What this branch hears of these items' prices: those in effect at `now`, and every one recorded since `since` (E6-10). */
export async function selectPricesSince(db: TenantSql, ids: readonly string[], branchId: string, now: number, since: number): Promise<Map<string, ItemPriceRecord[]>> {
  const rows = await db.query<RawPrice & { stock_item_id: string }>(
    `SELECT stock_item_id, ${PRICE_COLUMNS} FROM item_prices
      WHERE tenant_id = $1 AND stock_item_id = ANY($2) AND created_at <= $4
        AND (branch_id IS NULL OR branch_id = $3)
        AND (valid_until_at IS NULL OR valid_until_at > $4 OR created_at >= $5)
      ORDER BY stock_item_id`,
    [ids, branchId, now, since],
  );
  const out = new Map<string, ItemPriceRecord[]>();
  for (const r of rows) out.set(r.stock_item_id, [...(out.get(r.stock_item_id) ?? []), itemPriceRecord(r)]);
  return out;
}

/** The item is this tenant's, and so is the price it names, if it names one. */
export async function itemHasPrice(db: TenantSql, stockItemId: string, priceId: string | null): Promise<boolean> {
  const rows = await db.query(
    `SELECT 1 FROM stock_items s
      WHERE s.tenant_id = $1 AND s.stock_item_id = $2
        AND ($3::text IS NULL OR EXISTS (SELECT 1 FROM item_prices p WHERE p.tenant_id = s.tenant_id AND p.stock_item_id = s.stock_item_id AND p.price_id = $3))`,
    [stockItemId, priceId],
  );
  return rows.length > 0;
}

export async function lockKeep(db: TenantSql, branchId: string, stockItemId: string): Promise<KeepRecord | undefined> {
  const rows = await db.query<RawKeep>(
    `SELECT stock_item_id, receipt_event_id, line_no, amount_minor, price_id, created_at FROM delivery_price_keeps
      WHERE tenant_id = $1 AND branch_id = $2 AND stock_item_id = $3 FOR UPDATE`,
    [branchId, stockItemId],
  );
  return rows[0] === undefined ? undefined : keepRecord(rows[0]);
}

export async function upsertKeep(
  db: TenantSql,
  k: { branch_id: string; stock_item_id: string; receipt_event_id: string; line_no: number; amount_minor: string; price_id: string | null; recorded_by: string; created_at: number },
): Promise<void> {
  await db.query(
    `INSERT INTO delivery_price_keeps (tenant_id, branch_id, stock_item_id, receipt_event_id, line_no, amount_minor, price_id, recorded_by, created_at)
     SELECT tenant_id, $2, $3, $4, $5::int, $6::bigint, $7, $8, $9::bigint FROM tenants WHERE tenant_id = $1
     ON CONFLICT (tenant_id, branch_id, stock_item_id) DO UPDATE SET receipt_event_id = excluded.receipt_event_id, line_no = excluded.line_no,
       amount_minor = excluded.amount_minor, price_id = excluded.price_id, recorded_by = excluded.recorded_by, created_at = excluded.created_at`,
    [k.branch_id, k.stock_item_id, k.receipt_event_id, k.line_no, k.amount_minor, k.price_id, k.recorded_by, k.created_at],
  );
}
