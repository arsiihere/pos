// ⚠️ 05 v1.0.41 DB-15 (owner R13, G-27, G-4 part; #65ah, #65ai): `GET /queries/money-flags?business_date?` — the money
// trail flags for the manager / owner, computed from the audit / projection rows (no new table). `view-reports` (any
// grant: a read cannot be approved, as §6.26), the grant before any read. Default day: the open (else last opened)
// business day. "Of the day" = the audit rows after that date's latest `day_opened` and before the next one, by seq
// (reports.ts R-85 precedent: a date may hold two sessions; the latest wins).
//   after_print     — a discount applied (direct or approved), a 04 void, a reopen or a payment removed on a bill AFTER
//                     its check bill or a receipt printed (⚠️ 05 v1.0.50 S7: the service charge's after-print case is
//                     removed — the cashier never removes it; a manager's removal is its own approved trail row) (a check / receipt
//                     print job of the bill, or of its seating / key while projected, at or before the act; or a
//                     CheckBillPrinted earlier on the bill's stream)
//   many_reopens    — one person's BillReopened count of the day ≥ MANY_REOPENS, one row per person, detail = the count
//   large_tender    — a cash `in` whose change > LARGEST_NOTE_MAJOR (the DG-8 confirmed ones) or tendered ≥
//                     TENDER_FLAG_MULTIPLE × amount; amount_minor = the cash given
//   payment_removed — every PaymentRemoved of the day; detail = its mode id
//   refund          — every DB-12 refund: lane D2's ItemsReturned money-out rows (`refundFlags` below, wired at merge)
// Statements: the acts (1), the tenders (1), the staff names (1), the refunds (1): 4, ≤ 5.
// Rows carry ids, codes, amounts and the lock-safe bill identifier; never a reference, note, buyer or phone.
import { carriedSql, labelDate } from '../../kds/token-date.js';
import { DomainError, MANY_REOPENS, TENDER_FLAG_MULTIPLE, type AfterPrintAct, type MoneyFlag } from '@pos/domain';
import { deliveryLabel } from '../delivery-locks.js';
import type { BranchConfig } from '@pos/events';
import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { StaffDirectory } from '../../auth/staff-directory.js';
import { tableLabel } from '../../kds/details.js';
import { defineQuery, queryRegistry, type QueryCtx } from '../../queries/registry.js';
import { LARGEST_NOTE_MAJOR } from '../commands/payments.js';
import { hubBilling } from '../defaults.js';
import { staffNamesOf } from './reports.js';

export interface MoneyFlagRow {
  flag: MoneyFlag;
  at: number;
  bill_id: string | null;
  identifier: string | null;
  staff_id: string | null;
  staff_name: string | null;
  amount_minor: number | null;
  /** after_print: the act (AfterPrintAct); many_reopens: the count; large_tender: the rule hit; payment_removed: the mode id */
  detail: string | number | null;
}

// ------------------------------------------------------------------------------------------------ statements

/** The day's seq window: after the date's latest `day_opened` audit row, before the next one (none = still open). */
const WINDOW = `
d0 AS (SELECT MAX(seq) AS s FROM audit_entries WHERE action = 'day_opened' AND json_extract(detail_json, '$.business_date') = @day),
d1 AS (SELECT MIN(seq) AS s FROM audit_entries WHERE action = 'day_opened' AND seq > (SELECT s FROM d0))`;
const IN_WINDOW = `a.seq > (SELECT s FROM d0) AND ((SELECT s FROM d1) IS NULL OR a.seq < (SELECT s FROM d1))`;

/** The bill's identifier facts: its seating's primary table, or its key's root order (token / plate). */
const IDENT_COLUMNS = `b.scope, st.primary_table_id, ro.order_type AS root_type, ro.token, ro.car_number, ro.car_type, ro.business_date AS root_date, ${carriedSql('ro')} AS carried`;
const IDENT_JOINS = `
LEFT JOIN seatings st ON st.seating_id = b.seating_id
LEFT JOIN orders ro ON ro.order_id = (SELECT o.order_id FROM orders o WHERE b.table_key IS NOT NULL AND o.bill_key = b.table_key ORDER BY o.placed_at, o.order_id LIMIT 1)`;

// 1. The acts of the day that may be flagged, with their bill (a void's by its order: the bill that billed it, else the
// seating's / key's bill opened before the act), whether the bill was printed before the act, and its identifier facts.
const ACTS = `
WITH ${WINDOW},
acts AS (
  SELECT a.seq, a.recorded_at, a.action, a.actor_staff_id, a.amount_minor, json_extract(a.detail_json, '$.mode_id') AS mode_id,
         CASE WHEN a.action = 'item_voided' THEN COALESCE(
           (SELECT bo.bill_id FROM bill_orders bo WHERE bo.order_id = a.order_id ORDER BY bo.bill_id LIMIT 1),
           (SELECT x.bill_id FROM seating_orders so JOIN bills x ON x.seating_id = so.seating_id
             WHERE so.order_id = a.order_id AND x.opened_at <= a.recorded_at ORDER BY x.opened_at DESC LIMIT 1),
           (SELECT x.bill_id FROM orders o JOIN bills x ON x.table_key = o.bill_key
             WHERE o.order_id = a.order_id AND x.opened_at <= a.recorded_at ORDER BY x.opened_at DESC LIMIT 1))
         ELSE a.subject_id END AS bill_id
  FROM audit_entries a
  WHERE a.action IN ('discount_applied', 'item_voided', 'bill_reopened', 'payment_removed')
    AND ${IN_WINDOW}
)
SELECT x.seq, x.recorded_at, x.action, x.actor_staff_id, x.amount_minor, x.mode_id, x.bill_id,
       -- ⚠️ 05 v1.0.57 P15 (R6-34): "after bill printed" needs a CHECK BILL printed before the act (a receipt never counts)
       (EXISTS (SELECT 1 FROM bill_print_jobs j
                 WHERE j.doc_kind = 'check' AND j.created_at <= x.recorded_at
                   AND (j.bill_id = x.bill_id OR (j.bill_id IS NULL AND j.ref_id IN (b.seating_id, b.table_key))))
        OR EXISTS (SELECT 1 FROM events e WHERE e.stream_type = 'bill' AND e.stream_id = x.bill_id
                    AND e.event_type = 'CheckBillPrinted' AND e.seq < x.seq)) AS printed,
       ${IDENT_COLUMNS}
FROM acts x
LEFT JOIN bills b ON b.bill_id = x.bill_id
${IDENT_JOINS}
ORDER BY x.seq`;

interface ActRow extends IdentFacts {
  seq: number;
  recorded_at: number;
  action: 'discount_applied' | 'item_voided' | 'bill_reopened' | 'payment_removed';
  actor_staff_id: string | null;
  amount_minor: number | null;
  mode_id: string | null;
  bill_id: string | null;
  printed: number;
}

// 2. The day's cash takings whose cash given is far above the amount (the payment row of each `payment_added` audit row).
const TENDERS = `
WITH ${WINDOW}
SELECT a.seq, a.recorded_at, p.taken_by_staff_id, p.bill_id, p.amount_minor, p.tendered_minor, ${IDENT_COLUMNS}
FROM audit_entries a
JOIN bill_payments p ON p.payment_id = json_extract(a.detail_json, '$.payment_id')
LEFT JOIN bills b ON b.bill_id = p.bill_id
${IDENT_JOINS}
WHERE a.action = 'payment_added' AND ${IN_WINDOW}
  AND p.payment_class = 'cash' AND p.direction = 'in' AND p.tendered_minor IS NOT NULL
  AND (p.tendered_minor - p.amount_minor > @max_change_minor OR p.tendered_minor >= @multiple * p.amount_minor)
ORDER BY a.seq`;

interface TenderRow extends IdentFacts {
  seq: number;
  recorded_at: number;
  taken_by_staff_id: string;
  bill_id: string;
  amount_minor: number;
  tendered_minor: number;
}

interface IdentFacts {
  scope: 'seating' | 'key' | null;
  primary_table_id: string | null;
  root_type: string | null;
  token: number | null;
  car_number: string | null;
  car_type: string | null;
  root_date: string | null;
  carried: number;
}

// ------------------------------------------------------------------------------------------------ the refunds

/**
 * DB-12 refunds (`flag: 'refund'`): lane D2's `ItemsReturned` money goes out as `PaymentAdded { direction: 'out',
 * return_id }` (`bill_payments.return_id`, 0031): ONE statement over the day's `payment_added` audit rows whose payment is
 * such an `out`: `{ flag: 'refund', at, bill_id, identifier, staff_id: taken_by_staff_id, amount_minor, detail: mode_id }`.
 */
const REFUNDS = `
WITH ${WINDOW}
SELECT a.seq, a.recorded_at, p.taken_by_staff_id, p.bill_id, p.amount_minor, p.mode_id, ${IDENT_COLUMNS}
FROM audit_entries a
JOIN bill_payments p ON p.payment_id = json_extract(a.detail_json, '$.payment_id')
LEFT JOIN bills b ON b.bill_id = p.bill_id
${IDENT_JOINS}
WHERE a.action = 'payment_added' AND ${IN_WINDOW}
  AND p.direction = 'out' AND p.return_id IS NOT NULL
ORDER BY a.seq`;

interface RefundRow extends IdentFacts {
  seq: number;
  recorded_at: number;
  taken_by_staff_id: string;
  bill_id: string;
  amount_minor: number;
  mode_id: string;
}

/** ⚠️ 05 v1.0.41 DB-15 wiring (lead, at merge): the day's DB-12 refund payments, 1 statement. */
export function refundFlags(db: Database.Database, day: string, config: BranchConfig): Array<Omit<MoneyFlagRow, 'staff_name'> & { seq: number }> {
  const rows = db.prepare(REFUNDS).all({ day }) as RefundRow[];
  return rows.map((r) => ({ seq: r.seq, flag: 'refund', at: r.recorded_at, bill_id: r.bill_id, identifier: identifierOf(r, config, day), staff_id: r.taken_by_staff_id, amount_minor: r.amount_minor, detail: r.mode_id }));
}

// ------------------------------------------------------------------------------------------------ the query

const ACT_OF: Record<ActRow['action'], AfterPrintAct> = {
  discount_applied: 'discount',
  item_voided: 'void',
  bill_reopened: 'reopen',
  payment_removed: 'payment_removed',
};

/** The bill's lock-safe identifier, as §6.1 `identifierOf` prints it (table / "#53" / "PARKING ABC-123 SEDAN"). */
function identifierOf(r: IdentFacts, config: BranchConfig, day: string): string | null {
  if (r.scope === 'seating') {
    const table = r.primary_table_id ?? '';
    const name = config.floors.flatMap((f) => f.tables).find((t) => t.table_id === table)?.name ?? table;
    return tableLabel(name).slice(0, 40);
  }
  if (r.scope !== 'key' || r.root_type === null) return null;
  if (r.root_type === 'parking') return `PARKING ${r.car_number ?? ''} ${(r.car_type ?? 'sedan').toUpperCase()}`.slice(0, 40);
  // ⚠️ Changed by 12 v1.4 (05 v1.0.99 row BL-6): a delivery key reads "DELIVERY D12"
  const date = labelDate({ business_date: r.root_date, carried: r.carried }, day); // ⚠️ 05 v1.0.114 TR-1
  if (r.root_type === 'delivery') return deliveryLabel(r.token, date);
  return (date === null ? `#${r.token ?? 0}` : `#${r.token ?? 0} ${date}`).slice(0, 40);
}

function requireViewReports(directory: StaffDirectory, staffId: string | null): void {
  const grant = staffId === null ? 'not_granted' : directory.resolve(staffId, 'view-reports').grant;
  if (grant !== 'allowed' && grant !== 'requires_approval') throw new DomainError('PERMISSION_DENIED', { permission: 'view-reports', grant });
}

/** DB-15: the flags of `day`, oldest first (then in MONEY_FLAGS order). ≤ 5 statements (3 today). */
export function moneyFlags(db: Database.Database, config: BranchConfig, day: string): MoneyFlagRow[] {
  const billing = hubBilling(config);
  const max_change_minor = LARGEST_NOTE_MAJOR * 10 ** billing.jurisdiction.currency_exponent;
  const acts = db.prepare(ACTS).all({ day }) as ActRow[]; // 1
  const tenders = db.prepare(TENDERS).all({ day, max_change_minor, multiple: TENDER_FLAG_MULTIPLE }) as TenderRow[]; // 2
  const refunds = refundFlags(db, day, config); // 3

  const rows: Array<Omit<MoneyFlagRow, 'staff_name'> & { seq: number }> = [];
  const reopens = new Map<string, { count: number; at: number; seq: number }>();
  for (const a of acts) {
    const identifier = identifierOf(a, config, day);
    if (a.printed === 1) {
      rows.push({ seq: a.seq, flag: 'after_print', at: a.recorded_at, bill_id: a.bill_id, identifier, staff_id: a.actor_staff_id, amount_minor: a.amount_minor, detail: ACT_OF[a.action] });
    }
    if (a.action === 'payment_removed') {
      rows.push({ seq: a.seq, flag: 'payment_removed', at: a.recorded_at, bill_id: a.bill_id, identifier, staff_id: a.actor_staff_id, amount_minor: a.amount_minor, detail: a.mode_id });
    }
    if (a.action === 'bill_reopened' && a.actor_staff_id !== null) {
      const r = reopens.get(a.actor_staff_id) ?? { count: 0, at: a.recorded_at, seq: a.seq };
      reopens.set(a.actor_staff_id, { count: r.count + 1, at: a.recorded_at, seq: a.seq });
    }
  }
  for (const [staff_id, r] of reopens) {
    if (r.count >= MANY_REOPENS) rows.push({ seq: r.seq, flag: 'many_reopens', at: r.at, bill_id: null, identifier: null, staff_id, amount_minor: null, detail: r.count });
  }
  for (const t of tenders) {
    const detail = t.tendered_minor - t.amount_minor > max_change_minor ? 'change_over_largest_note' : 'tender_multiple';
    rows.push({ seq: t.seq, flag: 'large_tender', at: t.recorded_at, bill_id: t.bill_id, identifier: identifierOf(t, config, day), staff_id: t.taken_by_staff_id, amount_minor: t.tendered_minor, detail });
  }
  for (const r of refunds) rows.push(r);

  const order: readonly MoneyFlag[] = ['after_print', 'many_reopens', 'large_tender', 'payment_removed', 'refund'];
  rows.sort((x, y) => x.at - y.at || x.seq - y.seq || order.indexOf(x.flag) - order.indexOf(y.flag));
  const ids = [...new Set(rows.map((r) => r.staff_id).filter((s): s is string => s !== null))];
  const names = ids.length === 0 ? {} : staffNamesOf(db, ids); // 3 (none when there is nothing to name)
  return rows.map((r) => ({
    flag: r.flag,
    at: r.at,
    bill_id: r.bill_id,
    identifier: r.identifier,
    staff_id: r.staff_id,
    staff_name: r.staff_id === null ? null : (names[r.staff_id] ?? null),
    amount_minor: r.amount_minor,
    detail: r.detail,
  }));
}

export const MoneyFlagsQuery = z.object({ business_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }).strict();

export function registerMoneyFlagsQuery(app: FastifyInstance): void {
  queryRegistry(app).register(
    defineQuery({
      resource: 'money-flags',
      sessionKind: 'device',
      session: 'required',
      querySchema: MoneyFlagsQuery,
      handle(ctx: QueryCtx, q) {
        requireViewReports(ctx.directory, ctx.session?.staff_id ?? null);
        if (ctx.branchConfig === null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');
        const day = q.business_date ?? ctx.state.business_day?.business_date ?? null;
        return { data: day === null ? [] : moneyFlags(ctx.db, ctx.branchConfig, day) };
      },
    }),
  );
}
