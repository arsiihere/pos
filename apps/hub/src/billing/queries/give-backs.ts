// ⚠️ 05 v1.0.70 QA12-3 (lead 2026-12-07, MAJOR): money owed back on an APPROVED return is always visible to whoever can
// pay it. Every `bill_returns` row not given back yet (refunded_at IS NULL: approved — the row is written only by the
// approve's ItemsReturned fold — and no RecordReturnRefund yet), whoever asked it and whether they have a shift now. The
// open-bills read carries them (`give_backs[]`, additive, R29) so the counter's To pay lists "Give back Rs N ·
// <credit note>" for any cashier on the branch; the desk search finds one by its table / token / plate / customer, its
// bill number (the sale invoice's ref or fiscal number) or its credit note number (deskQueryMatches, one rule).
// 1 statement whatever the count.
import { carriedSql } from '../../kds/token-date.js';
import type { BranchConfig } from '@pos/events';
import type Database from 'better-sqlite3';
import type { StaffDirectory } from '../../auth/staff-directory.js';
import type { BillOrderType } from '../commands/ensure-bill.js';
import { seatingTableIds, SEATING_TABLES_JSON } from '../identifier.js';
import { deskQueryMatches } from './desk-search.js';
import { deskIdentifier } from './open-bills.js';

const GIVE_BACKS = `
SELECT r.return_id, r.bill_id, r.invoice_id, r.credit_invoice_id, r.refunds_json, r.returned_at,
       r.requester_staff_id, r.approver_staff_id,
       si.invoice_ref, si.fiscal_number, ci.invoice_ref AS credit_invoice_ref, ci.fiscal_number AS credit_fiscal_number,
       b.order_type, s.primary_table_id, ${SEATING_TABLES_JSON('b.seating_id')} AS table_ids,
       (SELECT json_object('order_type', o.order_type, 'token', o.token, 'car_number', o.car_number, 'car_type', o.car_type, 'business_date', o.business_date, 'carried', ${carriedSql('o')})
          FROM orders o WHERE o.order_id IN (SELECT order_id FROM bill_orders WHERE bill_id = b.bill_id) ORDER BY o.placed_at, o.order_id LIMIT 1) AS root,
       (SELECT o.customer_name FROM orders o WHERE o.order_id IN (SELECT order_id FROM bill_orders WHERE bill_id = b.bill_id) AND o.customer_name IS NOT NULL
          ORDER BY o.placed_at, o.order_id LIMIT 1) AS customer_name
FROM bill_returns r
JOIN bills b ON b.bill_id = r.bill_id
LEFT JOIN seatings s ON s.seating_id = b.seating_id
JOIN invoices si ON si.invoice_id = r.invoice_id
JOIN invoices ci ON ci.invoice_id = r.credit_invoice_id
WHERE r.refunded_at IS NULL
ORDER BY r.returned_at, r.return_id`;

interface Row {
  return_id: string;
  bill_id: string;
  invoice_id: string;
  credit_invoice_id: string;
  refunds_json: string;
  returned_at: number;
  requester_staff_id: string;
  approver_staff_id: string;
  invoice_ref: string;
  fiscal_number: string | null;
  credit_invoice_ref: string;
  credit_fiscal_number: string | null;
  order_type: BillOrderType;
  primary_table_id: string | null;
  table_ids: string | null;
  root: string | null;
  customer_name: string | null;
}

/** §6.2 `give_backs[]` (⚠️ 05 v1.0.70 QA12-3): one approved return still to give back. */
export interface GiveBackRow {
  return_id: string;
  bill_id: string;
  /** the bill's desk identifier ("T1", "T3 + T6", "#7", "PARKING LEB 118 SEDAN") */
  identifier: string;
  order_type: BillOrderType;
  /** the sale invoice the units came off (the bill number) */
  invoice_id: string;
  invoice_ref: string;
  credit_invoice_id: string;
  /** the credit note's number ("QAC000001") */
  credit_invoice_ref: string;
  /** the money to give back: Σ the return's refunds (cash, S8) */
  refund_minor: number;
  returned_at: number;
  requester_name: string | null;
  approver_name: string | null;
}

export function giveBacks(c: { db: Database.Database; config: BranchConfig; directory: StaffDirectory; openDay: string | null; q: string; exponent: number }): GiveBackRow[] {
  const rows = c.db.prepare(GIVE_BACKS).all() as Row[]; // 1
  const nameOf = new Map(c.config.floors.flatMap((f) => f.tables.map((t) => [t.table_id, t.name] as const)));
  const out: GiveBackRow[] = [];
  for (const r of rows) {
    const refund_minor = (JSON.parse(r.refunds_json) as Array<{ amount_minor: number }>).reduce((a, x) => a + x.amount_minor, 0);
    if (refund_minor <= 0) continue;
    const root = r.root === null ? null : (JSON.parse(r.root) as { order_type: BillOrderType; token: number | null; car_number: string | null; car_type: string | null; business_date: string });
    const table_ids = r.primary_table_id === null ? [] : seatingTableIds(r.table_ids, r.primary_table_id);
    if (c.q !== '') {
      const fields = {
        refs: [r.invoice_ref, r.credit_invoice_ref, ...(r.fiscal_number === null ? [] : [r.fiscal_number]), ...(r.credit_fiscal_number === null ? [] : [r.credit_fiscal_number])],
        table_name: table_ids.length === 0 ? null : (nameOf.get(table_ids[0]!) ?? null),
        token: root?.token ?? null,
        plate: root?.car_number ?? null,
        customer_name: r.customer_name,
        phone: null,
        total_minor: refund_minor,
      };
      if (!deskQueryMatches(c.q, fields, c.exponent)) continue;
    }
    out.push({
      return_id: r.return_id,
      bill_id: r.bill_id,
      identifier: deskIdentifier({ order_type: r.order_type, table_ids, root }, nameOf, c.openDay),
      order_type: r.order_type,
      invoice_id: r.invoice_id,
      invoice_ref: r.invoice_ref,
      credit_invoice_id: r.credit_invoice_id,
      credit_invoice_ref: r.credit_invoice_ref,
      refund_minor,
      returned_at: r.returned_at,
      requester_name: c.directory.get(r.requester_staff_id)?.display_name ?? null,
      approver_name: c.directory.get(r.approver_staff_id)?.display_name ?? null,
    });
  }
  return out;
}
