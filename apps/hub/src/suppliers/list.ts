// 14 v0.3 P-1, P-2: the branch's suppliers as the hub knows them: the owner's list from the snapshot and, until the
// cloud has them, the ones made at the door. Where both have the id, the snapshot wins.
import type { BranchConfig, SupplierWire } from '@pos/events';
import type Database from 'better-sqlite3';

/** By name. 1 statement. */
export function supplierList(db: Database.Database, config: BranchConfig | null): SupplierWire[] {
  const own = db.prepare('SELECT supplier_id, name FROM suppliers_added').all() as Array<{ supplier_id: string; name: string }>;
  const list = new Map<string, SupplierWire>(own.map((s) => [s.supplier_id, { ...s, cadence: null, late_after_days: null, active: true }]));
  for (const { supplier_id, name, cadence, late_after_days, active } of config?.suppliers ?? []) {
    list.set(supplier_id, { supplier_id, name, cadence: cadence as SupplierWire['cadence'], late_after_days, active });
  }
  return [...list.values()].sort((a, b) => a.name.localeCompare(b.name));
}
