// ⚠️ 05 v1.0.97 row B-1 (10 v0.19 §4.3 B-1, A24e): the one place an invoice number is taken (B13: inside the single
// writer's transaction; `invoices_series_number` unique). next = max(MAX(number), floor) + 1, the floor stored per series
// by `AdvanceInvoiceNumbers` (`invoice_number_floors`); no floor row = MAX + 1 as before. B13 "gap-free" except one gap
// per restore, explained by `AdvanceInvoiceNumbers`. 2 statements (the MAX read and the floor read; B-1 pins: +1).
// While 10's restore hold is on (A24d, `restore-hold.ts`): 409 RESTORE_HOLD for both series, before any statement.
import { DomainError } from '@pos/domain';
import type { WriterTx } from '../engine-host/writer.js';
import { isRestoreHeld } from './restore-hold.js';

export type InvoiceSeries = 'sale' | 'credit';

const MAX_NUMBER = `SELECT COALESCE(MAX(number), 0) FROM invoices WHERE series = ?`;
const FLOOR = `SELECT floor FROM invoice_number_floors WHERE branch_id = ? AND series = ?`;

export function nextInvoiceNumber(tx: Pick<WriterTx, 'db' | 'branchId'>, series: InvoiceSeries): number {
  if (isRestoreHeld()) throw new DomainError('RESTORE_HOLD');
  const max = tx.db.prepare(MAX_NUMBER).pluck().get(series) as number; // 1
  const floor = (tx.db.prepare(FLOOR).pluck().get(tx.branchId, series) as number | undefined) ?? 0; // 1
  return Math.max(max, floor) + 1;
}
