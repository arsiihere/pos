// ⚠️ 03c v1.0.29 PQ17-3 (QA17-15): the token slip's amount to pay — the bill's totals by method (05 §6.2a keyBalances).
// A leaf: billing sets the reader at load (print → billing at load is an import cycle).
import type { ComputeBillResult } from '@pos/domain';
import type Database from 'better-sqlite3';

export type SlipDue = ComputeBillResult['totals_by_mode'] | undefined;
let reader: ((db: Database.Database, bill_key: string) => SlipDue) | null = null;

export function setSlipDueReader(r: (db: Database.Database, bill_key: string) => SlipDue): void {
  reader = r;
}

/** The token's bill totals by method; undefined (the items' sum is printed) for no key or nothing open. */
export function slipDue(db: Database.Database, bill_key: string | null | undefined): SlipDue {
  return bill_key == null || reader === null ? undefined : reader(db, bill_key);
}
