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

// ⚠️ 05 v1.0.48 QB-14 (R2-27): the bill's last printed check bill (its CheckBillPrinted: the total it printed, at the
// default class, and when) from the bill's own stream — the desk compares it with the bill now ("Total changed since the
// check bill: Rs 3,086 → Rs 1,900"). Inside the one statement.
const LAST_CHECK_BILL = `json((SELECT json_object('total_minor', json_extract(e.payload, '$.total_default_minor'), 'printed_at', e.occurred_at)
   FROM events e WHERE e.stream_type = 'bill' AND e.stream_id = b.bill_id AND e.event_type = 'CheckBillPrinted' ORDER BY e.seq DESC LIMIT 1))`;

// A seating is today's when one of its orders is of the open day. A key's root is its earliest order (placed_at, id),
// as open-bills reads it; the key is today's when its root is, or still open while one of its orders is unbilled.
// The bill: the key's / seating's live (non-closed) bill, else its latest; none yet → projected.
const LOOKUP = `
SELECT * FROM (
  SELECT 'seating' AS kind, s.seating_id AS id, s.primary_table_id, 'dine_in' AS order_type, NULL AS token, NULL AS car_number,
         NULL AS car_type, NULL AS business_date, s.state <> 'CLOSED' AS live, s.opened_at AS at, ${SEATING_TABLES_JSON('s.seating_id')} AS table_ids,
         (SELECT json_object('bill_id', b.bill_id, 'state', b.state, 'check_bill', ${LAST_CHECK_BILL}) FROM bills b WHERE b.seating_id = s.seating_id AND b.absorbed_into IS NULL
            ORDER BY b.state <> 'closed' DESC, b.opened_at DESC LIMIT 1) AS bill
  FROM seatings s
  WHERE @kind = 'seating' AND upper(substr(s.seating_id, -8)) = @suffix
    AND (s.state <> 'CLOSED' OR EXISTS (SELECT 1 FROM seating_orders so JOIN orders o ON o.order_id = so.order_id
                                         WHERE so.seating_id = s.seating_id AND o.business_date = @day))
  UNION ALL
  SELECT 'key', r.order_id, NULL, r.order_type, r.token, r.car_number, r.car_type, r.business_date,
         EXISTS (SELECT 1 FROM orders u WHERE u.bill_key = r.bill_key AND u.billed_at IS NULL AND u.cancelled_at IS NULL), r.placed_at, NULL,
         (SELECT json_object('bill_id', b.bill_id, 'state', b.state, 'check_bill', ${LAST_CHECK_BILL}) FROM bills b WHERE b.table_key = r.bill_key AND b.absorbed_into IS NULL
            ORDER BY b.state <> 'closed' DESC, b.opened_at DESC LIMIT 1)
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
}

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
  const bill = row.bill === null ? null : (JSON.parse(row.bill) as { bill_id: string; state: 'open' | 'partly_paid' | 'closed'; check_bill: { total_minor: number; printed_at: number } | null });
  const nameOf = new Map((ctx.branchConfig?.floors ?? []).flatMap((f) => f.tables.map((t) => [t.table_id, t.name] as const)));
  const root = row.kind === 'key' ? { order_type: row.order_type, token: row.token, car_number: row.car_number, car_type: row.car_type, business_date: row.business_date ?? '' } : null;
  return {
    data: {
      bill_ref: row.kind === 'seating' ? { seating_id: row.id } : { order_id: row.id },
      bill_id: bill?.bill_id ?? null,
      state: bill?.state ?? 'projected',
      identifier: deskIdentifier({ order_type: row.order_type, table_ids: row.primary_table_id === null ? [] : seatingTableIds(row.table_ids, row.primary_table_id), root }, nameOf, day),
      check_bill: bill?.check_bill ?? null,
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
