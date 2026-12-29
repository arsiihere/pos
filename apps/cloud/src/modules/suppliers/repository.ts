import type { OwnerSupplier, SupplierCadence, SupplierPushAdded, SupplierPushLine } from '@pos/events';
import { supplierNameKey } from '@pos/domain';
import type { TenantSql } from '../../lib/config-version.js';

// 14 v0.3 §5: the SQL of a branch's suppliers and of the lines its hub sent. Tenant SQL goes through TenantLevelRepository
// (`tenant_id = $1`); the branch was checked by the caller. BIGINT columns reach here as strings.

const COLUMNS = 'supplier_id, name, phone, cadence, late_after_days, archived_at';
interface Raw {
  supplier_id: string;
  name: string;
  phone: string | null;
  cadence: SupplierCadence | null;
  late_after_days: number | null;
  archived_at: string | null;
}
export interface SupplierRecord extends OwnerSupplier {
  archived_at: number | null;
}
const record = ({ archived_at, ...r }: Raw): SupplierRecord => ({ ...r, active: archived_at === null, archived_at: archived_at === null ? null : Number(archived_at) });

export async function selectSuppliers(db: TenantSql, branchId: string): Promise<SupplierRecord[]> {
  const rows = await db.query<Raw>(`SELECT ${COLUMNS} FROM suppliers WHERE tenant_id = $1 AND branch_id = $2 ORDER BY lower(name), name COLLATE "C", supplier_id`, [branchId]);
  return rows.map(record);
}

/** 01a row C-1: what the hub gets, by id in code-unit order; the phone column is never selected. */
export async function selectSnapshotSuppliers(db: TenantSql, branchId: string): Promise<Array<{ supplier_id: string; name: string; cadence: string | null; late_after_days: number | null; active: boolean }>> {
  return db.query(
    `SELECT supplier_id, name, cadence, late_after_days, archived_at IS NULL AS active FROM suppliers
      WHERE tenant_id = $1 AND branch_id = $2 ORDER BY supplier_id COLLATE "C"`,
    [branchId],
  );
}

export async function lockSupplier(db: TenantSql, branchId: string, supplierId: string): Promise<SupplierRecord | undefined> {
  const rows = await db.query<Raw>(`SELECT ${COLUMNS} FROM suppliers WHERE tenant_id = $1 AND branch_id = $2 AND supplier_id = $3 FOR UPDATE`, [branchId, supplierId]);
  return rows[0] === undefined ? undefined : record(rows[0]);
}

/** P-3: another supplier of this branch with the name, an inactive one too. */
export async function sameName(db: TenantSql, branchId: string, name: string, butId: string | null): Promise<string | undefined> {
  const rows = await db.query<{ supplier_id: string }>(
    `SELECT supplier_id FROM suppliers WHERE tenant_id = $1 AND branch_id = $2 AND name_key = $3 AND supplier_id IS DISTINCT FROM $4 ORDER BY archived_at IS NOT NULL, supplier_id LIMIT 1`,
    [branchId, supplierNameKey(name), butId],
  );
  return rows[0]?.supplier_id;
}

export interface SupplierWrite {
  branch_id: string;
  supplier_id: string;
  name: string;
  phone: string | null;
  cadence: SupplierCadence | null;
  late_after_days: number | null;
  archived_at: number | null;
  now: number;
}

export async function insertSupplier(db: TenantSql, s: SupplierWrite & { created_by: string }): Promise<SupplierRecord> {
  const rows = await db.query<Raw>(
    `INSERT INTO suppliers (tenant_id, branch_id, supplier_id, name, name_key, phone, cadence, late_after_days, archived_at, created_by, created_at, updated_at)
     SELECT tenant_id, $2, $3, $4, $5, $6, $7, $8::int, $9::bigint, $10, $11::bigint, $11::bigint FROM tenants WHERE tenant_id = $1
     RETURNING ${COLUMNS}`,
    [s.branch_id, s.supplier_id, s.name, supplierNameKey(s.name), s.phone, s.cadence, s.late_after_days, s.archived_at, s.created_by, s.now],
  );
  if (rows.length !== 1) throw new Error('supplier row not written');
  return record(rows[0]!);
}

export async function updateSupplier(db: TenantSql, s: SupplierWrite): Promise<SupplierRecord> {
  const rows = await db.query<Raw>(
    `UPDATE suppliers SET name = $4, name_key = $5, phone = $6, cadence = $7, late_after_days = $8::int, archived_at = $9::bigint, updated_at = $10::bigint
      WHERE tenant_id = $1 AND branch_id = $2 AND supplier_id = $3 RETURNING ${COLUMNS}`,
    [s.branch_id, s.supplier_id, s.name, supplierNameKey(s.name), s.phone, s.cadence, s.late_after_days, s.archived_at, s.now],
  );
  if (rows.length !== 1) throw new Error('supplier row not updated');
  return record(rows[0]!);
}

// ---- the push (P-2, P-32)

/** The ones the cloud did not know; the owner's own row is never touched. */
export async function insertAdded(db: TenantSql, branchId: string, added: readonly SupplierPushAdded[], now: number): Promise<number> {
  const rows = await db.query(
    `INSERT INTO suppliers (tenant_id, branch_id, supplier_id, name, name_key, created_at, updated_at)
     SELECT t.tenant_id, $2, x.supplier_id, x.name, x.name_key, $4::bigint, $4::bigint
       FROM tenants t, jsonb_to_recordset($3::jsonb) AS x(supplier_id TEXT, name TEXT, name_key TEXT) WHERE t.tenant_id = $1
     ON CONFLICT (tenant_id, branch_id, supplier_id) DO NOTHING RETURNING supplier_id`,
    [branchId, JSON.stringify(added.map((a) => ({ ...a, name_key: supplierNameKey(a.name) }))), now],
  );
  return rows.length;
}

/**
 * P-32, 07 Q07-47: a line this generation already has, or should have, is another one now: the hub was restored from a
 * backup and wrote on. The day a line was written on may be known later, so it is not compared. The owner sync then asks
 * for a reset, and the lines start again under the next generation. True = asked; nothing of the batch is stored.
 */
export async function askResetIfRestored(db: TenantSql, branchId: string, generation: number, lines: readonly SupplierPushLine[]): Promise<boolean> {
  const rows = await db.query<{ branch_id: string }>(
    `UPDATE branch_owner_sync s SET needs_reset = true
      WHERE s.tenant_id = $1 AND s.branch_id = $2 AND EXISTS (
        SELECT 1 FROM jsonb_array_elements($4::jsonb) l
         WHERE (split_part(l ->> 'line_id', ':', 1)::bigint, split_part(l ->> 'line_id', ':', 2)::int) <=
               (SELECT o.seq, o.line_no FROM supplier_lines o WHERE o.tenant_id = $1 AND o.branch_id = $2 AND o.generation = $3::int ORDER BY o.seq DESC, o.line_no DESC LIMIT 1)
           AND NOT EXISTS (SELECT 1 FROM supplier_lines o WHERE o.tenant_id = $1 AND o.branch_id = $2 AND o.generation = $3::int
                 AND o.seq = split_part(l ->> 'line_id', ':', 1)::bigint AND o.line_no = split_part(l ->> 'line_id', ':', 2)::int
                 AND o.line::jsonb - 'written_on' = l - 'written_on'))
      RETURNING s.branch_id`,
    [branchId, generation, JSON.stringify(lines)],
  );
  return rows.length > 0;
}

export async function insertLines(db: TenantSql, branchId: string, generation: number, lines: readonly SupplierPushLine[], now: number): Promise<void> {
  await db.query(
    `INSERT INTO supplier_lines (tenant_id, branch_id, generation, seq, line_no, supplier_id, written_on, line, received_at)
     SELECT t.tenant_id, $2, $3::int, split_part(l ->> 'line_id', ':', 1)::bigint, split_part(l ->> 'line_id', ':', 2)::int, l ->> 'supplier_id', l ->> 'written_on', l, $5::bigint
       FROM tenants t, jsonb_array_elements($4::jsonb) l WHERE t.tenant_id = $1
     ON CONFLICT (tenant_id, branch_id, generation, seq, line_no) DO NOTHING`,
    [branchId, generation, JSON.stringify(lines), now],
  );
}

/** Whether the hub's last line is here, and "as of" with it. No row = another generation took over meanwhile. */
export async function markFresh(db: TenantSql, o: { branchId: string; generation: number; head: string | null; hubTime: number; now: number }): Promise<void> {
  await db.query(
    `WITH held AS (
       SELECT $4::text IS NULL OR EXISTS (SELECT 1 FROM supplier_lines l WHERE l.tenant_id = $1 AND l.branch_id = $2 AND l.generation = $3::int
                 AND l.seq = split_part($4, ':', 1)::bigint AND l.line_no = split_part($4, ':', 2)::int) AS ok)
     UPDATE branch_owner_sync s SET supplier_generation = $3::int,
            supplier_as_of = CASE WHEN held.ok THEN $5::bigint WHEN s.supplier_generation = $3::int THEN s.supplier_as_of END,
            supplier_behind_since = CASE WHEN held.ok THEN NULL WHEN s.supplier_generation = $3::int THEN COALESCE(s.supplier_behind_since, $6::bigint) ELSE $6::bigint END
       FROM held WHERE s.tenant_id = $1 AND s.branch_id = $2 AND s.generation = $3::int`,
    [o.branchId, o.generation, o.head, o.hubTime, o.now],
  );
}

// ---- the reads (P-33)

export interface SupplierSync {
  generation: number;
  as_of: number | null;
  behind_since: number | null;
  utc_offset_ms: number;
  open_date: string | null;
}
export async function selectSupplierSync(db: TenantSql, branchId: string): Promise<SupplierSync | undefined> {
  const rows = await db.query<SupplierSync>(
    `SELECT s.generation, COALESCE(s.utc_offset_ms, 0) AS utc_offset_ms,
            (CASE WHEN s.supplier_generation = s.generation THEN s.supplier_as_of END)::float8 AS as_of,
            (CASE WHEN s.supplier_generation = s.generation THEN s.supplier_behind_since END)::float8 AS behind_since,
            (SELECT o.business_date FROM owner_days o WHERE o.tenant_id = s.tenant_id AND o.branch_id = s.branch_id AND o.business_day_id = s.open_business_day_id) AS open_date
       FROM branch_owner_sync s WHERE s.tenant_id = $1 AND s.branch_id = $2`,
    [branchId],
  );
  return rows[0];
}

/** The lines of the hub that is there now, as written; of one supplier, or of a written period. */
export async function selectLines(db: TenantSql, branchId: string, generation: number, only: { supplier_id?: string; from?: string; to?: string } = {}): Promise<SupplierPushLine[]> {
  const rows = await db.query<{ line: SupplierPushLine }>(
    `SELECT line FROM supplier_lines
      WHERE tenant_id = $1 AND branch_id = $2 AND generation = $3::int AND ($4::text IS NULL OR supplier_id = $4) AND ($5::text IS NULL OR written_on BETWEEN $5 AND $6)
      ORDER BY seq, line_no`,
    [branchId, generation, only.supplier_id ?? null, only.from ?? null, only.to ?? null],
  );
  return rows.map((r) => r.line);
}

/** which of these entries were taken back since, whenever that was */
export async function selectUndone(db: TenantSql, branchId: string, generation: number, entryIds: readonly string[]): Promise<Set<string>> {
  const rows = await db.query<{ id: string }>(
    `SELECT line->>'undoes_entry_id' AS id FROM supplier_lines WHERE tenant_id = $1 AND branch_id = $2 AND generation = $3::int AND line->>'undoes_entry_id' = ANY($4)`,
    [branchId, generation, entryIds],
  );
  return new Set(rows.map((r) => r.id));
}

export async function selectStaffNames(db: TenantSql, ids: readonly (string | null)[]): Promise<Map<string, string>> {
  const rows = await db.query<{ staff_id: string; display_name: string }>('SELECT staff_id, display_name FROM staff WHERE tenant_id = $1 AND staff_id = ANY($2)', [[...new Set(ids)].filter((x) => x !== null)]);
  return new Map(rows.map((r) => [r.staff_id, r.display_name]));
}
