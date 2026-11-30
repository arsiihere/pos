// 05 v1.0.41 DB-14 (owner 2026-11-29 DESK-BUILD, R12, G-25, D-23) §6.1c `GET /queries/bill-by-code?code=`: a scanned /
// typed bill code (`@pos/domain` parseBillCode: `POSB:` optional, any case, trimmed) → the bill it names. `S…` = the last
// 8 characters of a seating id, `K…` = of a bill key's root order id; only today's or still-open seatings / keys.
// `take-payment` before the read. 1 statement; the newest match wins (an open seating / key before an older one).
// Unknown or malformed → 404 BILL_CODE_NOT_FOUND { code }.
import { seatingTableIds, SEATING_TABLES_JSON } from '../identifier.js';
import { DomainError, parseBillCode } from '@pos/domain';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { defineQuery, queryRegistry, type QueryCtx } from '../../queries/registry.js';
import type { BillOrderType } from '../commands/ensure-bill.js';
import { deskIdentifier, deskScope } from './open-bills.js';

// ⚠️ 05 v1.0.48 QB-14 (R2-27): the bill's last printed check bill (the total it printed, at the default class, and
// when) — the desk compares it with the bill now ("Total changed since the check bill: Rs 3,086 → Rs 1,900"). Inside
// the one statement.
// ⚠️ 05 v1.0.49 QC-5: read from the print rows, not the CheckBillPrinted events — the tablet's RequestBill print (§6.4
// fold) appends no event. The newest `bill_print_jobs` row of doc_kind 'check' (created_at, then rowid: the later
// insert) of the bill, or of its seating with `bill_id` NULL (printed while the bill was still projected; `ref_id` =
// the seating). Only a print that was queued has a row: PrintCheckBill with no printer printed nothing, so it names no
// check bill. Its total is the row's `total_minor`; a row written before migration 0034 has none, and then the
// CheckBillPrinted event naming that job gives it (a desk print); a fold print from before 0034 has neither, and then
// `check_bill` is null (no banner rather than a guessed total; the TS side maps a null total to null).
const CHECK_PRINT = (where: string): string => `(SELECT json_object('total_minor', COALESCE(j.total_minor,
       (SELECT json_extract(e.payload, '$.total_default_minor') FROM events e WHERE e.stream_type = 'bill' AND e.stream_id = j.bill_id
           AND e.event_type = 'CheckBillPrinted' AND json_extract(e.payload, '$.job_id') = j.job_id)), 'printed_at', j.created_at)
   FROM bill_print_jobs j WHERE j.doc_kind = 'check' AND (${where}) ORDER BY j.created_at DESC, j.rowid DESC LIMIT 1)`;
const LAST_CHECK_BILL = `json(${CHECK_PRINT('j.bill_id = b.bill_id OR (j.bill_id IS NULL AND b.seating_id IS NOT NULL AND j.ref_id = b.seating_id)')})`;
/** QC-5: a seating with no bill row yet (projected) — its own print rows (the tablet's RequestBill print). */
const PROJECTED_CHECK_BILL = CHECK_PRINT('j.bill_id IS NULL AND j.ref_id = s.seating_id');

// A seating is today's when one of its orders is of the open day. A key's root is its earliest order (placed_at, id),
// as open-bills reads it; the key is today's when its root is, or still open while one of its orders is unbilled.
// The bill: the key's / seating's live (non-closed) bill, else its latest; none yet → projected.
const LOOKUP = `
SELECT * FROM (
  SELECT 'seating' AS kind, s.seating_id AS id, s.primary_table_id, 'dine_in' AS order_type, NULL AS token, NULL AS car_number,
         NULL AS car_type, NULL AS business_date, s.state <> 'CLOSED' AS live, s.opened_at AS at, ${SEATING_TABLES_JSON('s.seating_id')} AS table_ids,
         (SELECT json_object('bill_id', b.bill_id, 'state', b.state, 'check_bill', ${LAST_CHECK_BILL}) FROM bills b WHERE b.seating_id = s.seating_id AND b.absorbed_into IS NULL
            ORDER BY b.state <> 'closed' DESC, b.opened_at DESC LIMIT 1) AS bill,
         ${PROJECTED_CHECK_BILL} AS projected_check
  FROM seatings s
  WHERE @kind = 'seating' AND upper(substr(s.seating_id, -8)) = @suffix
    AND (s.state <> 'CLOSED' OR EXISTS (SELECT 1 FROM seating_orders so JOIN orders o ON o.order_id = so.order_id
                                         WHERE so.seating_id = s.seating_id AND o.business_date = @day))
  UNION ALL
  SELECT 'key', r.order_id, NULL, r.order_type, r.token, r.car_number, r.car_type, r.business_date,
         EXISTS (SELECT 1 FROM orders u WHERE u.bill_key = r.bill_key AND u.billed_at IS NULL AND u.cancelled_at IS NULL), r.placed_at, NULL,
         (SELECT json_object('bill_id', b.bill_id, 'state', b.state, 'check_bill', ${LAST_CHECK_BILL}) FROM bills b WHERE b.table_key = r.bill_key AND b.absorbed_into IS NULL
            ORDER BY b.state <> 'closed' DESC, b.opened_at DESC LIMIT 1),
         NULL
  FROM orders r
  WHERE @kind = 'key' AND upper(substr(r.order_id, -8)) = @suffix AND r.bill_key IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM orders e WHERE e.bill_key = r.bill_key AND (e.placed_at < r.placed_at OR (e.placed_at = r.placed_at AND e.order_id < r.order_id)))
    AND (r.business_date = @day OR EXISTS (SELECT 1 FROM orders u WHERE u.bill_key = r.bill_key AND u.billed_at IS NULL AND u.cancelled_at IS NULL))
) ORDER BY live DESC, at DESC LIMIT 1`;

interface LookupRow {
  kind: 'seating' | 'key';
  id: string;
  primary_table_id: string | null;
  order_type: BillOrderType;
  token: number | null;
  car_number: string | null;
  car_type: string | null;
  business_date: string | null;
  /** ⚠️ 05 v1.0.44 DB-40: SEATING_TABLES_JSON (a seating) */
  table_ids: string | null;
  bill: string | null;
  /** ⚠️ 05 v1.0.49 QC-5: a seating's projected-bill print (CHECK_PRINT json); NULL for a key */
  projected_check: string | null;
}

type CheckPrint = { total_minor: number | null; printed_at: number };
/** QC-5: a print whose total is unknown (a pre-0034 fold print) names no check bill. */
const checkBillOf = (c: CheckPrint | null | undefined): { total_minor: number; printed_at: number } | null =>
  c === null || c === undefined || c.total_minor === null ? null : { total_minor: c.total_minor, printed_at: c.printed_at };

export interface BillByCode {
  bill_ref: { seating_id: string } | { order_id: string };
  bill_id: string | null;
  state: 'projected' | 'open' | 'partly_paid' | 'closed';
  identifier: string;
  /** ⚠️ 05 v1.0.48 QB-14 (R2-27): the last printed check bill (its total at the default class, when); null = none */
  check_bill: { total_minor: number; printed_at: number } | null;
}

export const BillByCodeQuery = z.object({ code: z.string().max(64) }).strict();

export function billByCode(ctx: QueryCtx, q: z.infer<typeof BillByCodeQuery>): { data: BillByCode } {
  deskScope(ctx.directory, ctx.session?.staff_id ?? null); // take-payment before any read (C8)
  const parsed = parseBillCode(q.code);
  if (parsed === null) throw new DomainError('BILL_CODE_NOT_FOUND', { code: q.code.trim().slice(0, 64) });
  const day = ctx.state.business_day?.business_date ?? null;
  const row = ctx.db.prepare(LOOKUP).get({ kind: parsed.kind, suffix: parsed.suffix, day }) as LookupRow | undefined; // 1
  if (row === undefined) throw new DomainError('BILL_CODE_NOT_FOUND', { code: q.code.trim().slice(0, 64) });
  const bill = row.bill === null ? null : (JSON.parse(row.bill) as { bill_id: string; state: 'open' | 'partly_paid' | 'closed'; check_bill: CheckPrint | null });
  const nameOf = new Map((ctx.branchConfig?.floors ?? []).flatMap((f) => f.tables.map((t) => [t.table_id, t.name] as const)));
  const root = row.kind === 'key' ? { order_type: row.order_type, token: row.token, car_number: row.car_number, car_type: row.car_type, business_date: row.business_date ?? '' } : null;
  return {
    data: {
      bill_ref: row.kind === 'seating' ? { seating_id: row.id } : { order_id: row.id },
      bill_id: bill?.bill_id ?? null,
      state: bill?.state ?? 'projected',
      identifier: deskIdentifier({ order_type: row.order_type, table_ids: row.primary_table_id === null ? [] : seatingTableIds(row.table_ids, row.primary_table_id), root }, nameOf, day),
      check_bill: bill !== null ? checkBillOf(bill.check_bill) : checkBillOf(row.projected_check === null ? null : (JSON.parse(row.projected_check) as CheckPrint)),
    },
  };
}

export function registerBillByCodeQuery(app: FastifyInstance): void {
  queryRegistry(app).register(
    defineQuery({
      resource: 'bill-by-code',
      sessionKind: 'device',
      session: 'required',
      querySchema: BillByCodeQuery,
      handle: billByCode,
    }),
  );
}
