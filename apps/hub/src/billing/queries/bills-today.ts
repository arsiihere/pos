// 05 v1.0.41 DB-11 (owner 2026-11-29 DESK-BUILD, R9, G-3, G-33, R2-5) §6.2b `GET /queries/bills-today?q?&state?&cursor?&limit?`:
// the paid-today list and search — the closed bills of the open business day and the open bills of §6.2's `openBills`
// (DG-12's one source, not a fork), newest first; reprint / reopen / refund start from it. `take-payment`, the caller's
// scope (C8) as open-bills. Statements ≤ 6 whatever the page (4 here): openBills' 3 (not with `state=paid`) + 1 over
// `bills` (the day's closed bills through `invoices_day`, and the open rows' bill ids) with per-bill payments by mode,
// live sale invoices, the last taker, the root order and its contact, reopen / reprint / returned counts. `q` is
// matched in memory (desk-search.ts), then the page is cut (F §6.3 cursor, limit ≤ 50). The phone is never sent: only
// `phone_last4`.
import { carriedSql } from '../../kds/token-date.js';
import { REPRINT_COUNT_SQL } from '../commands/print-docs.js';
import { ZERO_CLOSE_OF_SHIFT } from './shift.js';
import { invoiceModeIdsSql } from './invoice-modes.js';
import { billCodeOf, DomainError } from '@pos/domain';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { defineQuery, queryRegistry, type QueryCtx } from '../../queries/registry.js';
import type { BillOrderType } from '../commands/ensure-bill.js';
import { hubBilling } from '../defaults.js';
import { finalChoiceOf } from '../fiscal/status.js';
import { modeNames } from './bill.js';
import { lossMinor } from './desk-money.js';
import { seatingTableIds, SEATING_TABLES_JSON } from '../identifier.js';
import { CLEANED_TABLES_JSON } from '../bill-identifier.js';
import { DESK_QUERY_MAX, deskQueryMatches } from './desk-search.js';
import { deskFieldsOf, deskIdentifier, deskScope, deskVisible, openBillsDetail, phoneLast4 } from './open-bills.js';

/**
 * Reprints of the bill's receipts (receipt print jobs beyond the first per invoice; 03c `bill_print_jobs`). ⚠️ Merge
 * note: lane E (DB-16, DUPLICATE #n) owns the reprint counter; when it lands, this fragment reads it instead.
 */
// ⚠️ 05 v1.0.41 DB-11 wiring (lead, at merge): the reprint count is lane E's DB-16 counter (print-docs.ts, receipts and
// credit notes beyond the first print of each); the returned amount is Σ `credit_minor` of the bill's DB-12 returns.
const RETURNED_MINOR_SQL = `COALESCE((SELECT SUM(x.credit_minor) FROM bill_returns x WHERE x.bill_id = b.bill_id), 0)`;
/**
 * ⚠️ 05 v1.0.50 S8 (R3-12, F43): the bill as it stands — Σ its live sale invoices − the credits of returns made on a
 * still-live invoice. A return on an invoice a reopen later credited whole is already out of the new sale invoice
 * (QA T13: return 174 → reopen → pay → Rs 3,932, never 3,932 − 174). The one figure the paid row shows.
 */
const NET_MINOR_SQL = `(COALESCE((SELECT SUM(i.total_minor) FROM invoices i WHERE i.bill_id = b.bill_id AND i.series = 'sale' AND i.credited_by IS NULL), 0)
  - COALESCE((SELECT SUM(x.credit_minor) FROM bill_returns x JOIN invoices xi ON xi.invoice_id = x.invoice_id
              WHERE x.bill_id = b.bill_id AND xi.credited_by IS NULL), 0))`;

const DETAILS = `
SELECT b.bill_id, b.scope, b.seating_id, b.order_type, b.state, b.opened_at, b.closed_at, b.reopen_count,
       s.primary_table_id, s.holder_staff_id, ${SEATING_TABLES_JSON('b.seating_id')} AS table_ids, ${CLEANED_TABLES_JSON('s')} AS cleaned_table_ids,
       COALESCE((SELECT SUM(CASE p.direction WHEN 'in' THEN p.amount_minor ELSE -p.amount_minor END) FROM bill_payments p
                 WHERE p.bill_id = b.bill_id AND p.removed_at IS NULL), 0) AS paid_minor,
       COALESCE((SELECT SUM(i.total_minor) FROM invoices i WHERE i.bill_id = b.bill_id AND i.series = 'sale' AND i.credited_by IS NULL), 0) AS invoiced_minor,
       (SELECT json_group_array(json_object('mode_id', m.mode_id, 'amount_minor', m.amount)) FROM (
          SELECT p.mode_id, SUM(CASE p.direction WHEN 'in' THEN p.amount_minor ELSE -p.amount_minor END) AS amount FROM bill_payments p
          WHERE p.bill_id = b.bill_id AND p.removed_at IS NULL GROUP BY p.mode_id ORDER BY MIN(p.added_at), p.mode_id) m) AS methods,
       -- ⚠️ 05 v1.0.54 QA5-4 (R5-4, R5-43, R5-27): each invoice as it was paid — its own amount, time, payer, methods and
       -- whether its money is in the caller's open shift; never the bill's latest payer or total
       (SELECT json_group_array(json_object('invoice_id', i.invoice_id, 'invoice_ref', i.invoice_ref, 'fiscal_number', i.fiscal_number, 'split_no', i.split_no,
                 'total_minor', i.total_minor, 'issued_at', i.issued_at, 'closed_by', i.closed_by,
                 -- ⚠️ 05 v1.0.103 FB-13c: its outbox state (a Final bill = not_required), inside statement 4 (no new statement)
                 'fiscal_state', (SELECT f.state FROM fiscal_outbox f WHERE f.invoice_id = i.invoice_id),
                 'mode_ids', json((SELECT json_group_array(x.mode_id) FROM (${invoiceModeIdsSql('i.invoice_id')}) x)), -- ⚠️ 05 v1.0.88 QA24-13: the one rule
                 -- ⚠️ 05 v1.0.81 QA21-5: its receipt queued and no copy of it on paper yet (0); printed or never queued → 1
                 'receipt_printed', CASE WHEN EXISTS (SELECT 1 FROM bill_print_jobs bj WHERE bj.bill_id = i.bill_id AND bj.doc_kind = 'receipt' AND bj.ref_id = i.invoice_id)
                   THEN EXISTS (SELECT 1 FROM bill_print_jobs bj JOIN print_jobs pj ON pj.job_id = bj.job_id
                                 WHERE bj.bill_id = i.bill_id AND bj.doc_kind = 'receipt' AND bj.ref_id = i.invoice_id AND pj.acked_at IS NOT NULL) ELSE 1 END,
                 'mine', EXISTS (SELECT 1 FROM bill_payments p JOIN shifts sh ON sh.shift_id = p.shift_id
                                  WHERE p.invoice_id = i.invoice_id AND p.direction = 'in' AND sh.staff_id = @me AND sh.state = 'open')
                         -- ⚠️ 05 v1.0.84 QA22-12: a Rs 0 close of mine, no payment in, in my open shift
                         OR EXISTS (SELECT 1 FROM shifts sh WHERE sh.staff_id = @me AND sh.state = 'open' AND ${ZERO_CLOSE_OF_SHIFT('i', 'sh')}),
                 -- ⚠️ 05 v1.0.84 QA22-2: this receipt's own reprints (its receipt print jobs less the original, never below 0)
                 'reprint_count', MAX(0, (SELECT COUNT(*) FROM bill_print_jobs bj WHERE bj.bill_id = i.bill_id AND bj.doc_kind = 'receipt' AND bj.ref_id = i.invoice_id) - 1),
                 -- ⚠️ 05 v1.0.57 P2 (R6-3): who took the invoice's money, each with their own amount, in the order they took it
                 'payers', json((SELECT json_group_array(json_object('staff_id', y.taken_by_staff_id, 'amount', y.amount, 'mine', y.mine)) FROM (
                    SELECT p.taken_by_staff_id, SUM(CASE p.direction WHEN 'in' THEN p.amount_minor ELSE -p.amount_minor END) AS amount,
                           MAX(CASE WHEN sh.staff_id = @me AND sh.state = 'open' THEN 1 ELSE 0 END) AS mine, MIN(p.added_at) AS first_at
                    FROM bill_payments p LEFT JOIN shifts sh ON sh.shift_id = p.shift_id
                    WHERE p.invoice_id = i.invoice_id AND p.removed_at IS NULL
                    GROUP BY p.taken_by_staff_id ORDER BY first_at, p.taken_by_staff_id) y)))) FROM (
          SELECT invoice_id, bill_id, invoice_ref, fiscal_number, split_no, total_minor, issued_at, closed_by FROM invoices
          WHERE bill_id = b.bill_id AND series = 'sale' AND credited_by IS NULL ORDER BY split_no, issued_at) i) AS invoices,
       (SELECT p.taken_by_staff_id FROM bill_payments p WHERE p.bill_id = b.bill_id AND p.removed_at IS NULL AND p.direction = 'in'
          ORDER BY p.added_at DESC, p.payment_id DESC LIMIT 1) AS taken_by,
       (SELECT json_object('order_id', r.order_id, 'order_type', r.order_type, 'token', r.token, 'car_number', r.car_number, 'car_type', r.car_type,
                'business_date', r.business_date, 'carried', ${carriedSql('r')})
          FROM orders r WHERE r.order_id IN (SELECT order_id FROM bill_orders WHERE bill_id = b.bill_id) ORDER BY r.placed_at, r.order_id LIMIT 1) AS root,
       (SELECT r.customer_name FROM orders r WHERE r.order_id IN (SELECT order_id FROM bill_orders WHERE bill_id = b.bill_id) AND r.customer_name IS NOT NULL
          ORDER BY r.placed_at, r.order_id LIMIT 1) AS customer_name,
       (SELECT r.phone FROM orders r WHERE r.order_id IN (SELECT order_id FROM bill_orders WHERE bill_id = b.bill_id) AND r.phone IS NOT NULL
          ORDER BY r.placed_at, r.order_id LIMIT 1) AS phone,
       (SELECT json_group_array(DISTINCT r.placed_by) FROM orders r WHERE r.order_id IN (SELECT order_id FROM bill_orders WHERE bill_id = b.bill_id)) AS placed_by,
       ${REPRINT_COUNT_SQL} AS reprint_count,
       ${RETURNED_MINOR_SQL} AS returned_minor,
       ${NET_MINOR_SQL} AS net_minor,
       -- ⚠️ 05 v1.0.72 QA14-8: the bill's credit note numbers (a completed return is still found by its number)
       (SELECT json_group_array(ci.invoice_ref) FROM invoices ci WHERE ci.bill_id = b.bill_id AND ci.series = 'credit') AS credit_refs,
       -- ⚠️ 05 v1.0.52 QA4-17 (R4-17, S5): its wallet payments marked Not received (the Paid list marks the row)
       COALESCE((SELECT SUM(${lossMinor('p', 'v')}) FROM bill_payments p JOIN payment_verifications v ON v.payment_id = p.payment_id
                 WHERE p.bill_id = b.bill_id AND p.removed_at IS NULL AND v.outcome = 'not_received' AND v.cashier_from IS NOT NULL), 0) -- ⚠️ 12r v0.10 DP-12: the cashier's only
      AS not_received_minor,
       -- ⚠️ 05 v1.0.48 QB-11 (R2-19): a live payment in of this bill taken in the caller's open shift (shift=mine)
       (EXISTS (SELECT 1 FROM bill_payments p JOIN shifts sh ON sh.shift_id = p.shift_id
                WHERE p.bill_id = b.bill_id AND p.removed_at IS NULL AND p.direction = 'in' AND sh.staff_id = @me AND sh.state = 'open')
        -- ⚠️ 05 v1.0.84 QA22-12: a Rs 0 close of mine (no payment in) in my open shift
        OR EXISTS (SELECT 1 FROM invoices z JOIN shifts sh ON sh.staff_id = @me AND sh.state = 'open'
                    WHERE z.bill_id = b.bill_id AND z.series = 'sale' AND z.credited_by IS NULL AND ${ZERO_CLOSE_OF_SHIFT('z', 'sh')})) AS in_my_shift
FROM bills b LEFT JOIN seatings s ON s.seating_id = b.seating_id
WHERE b.absorbed_into IS NULL
  -- ⚠️ 05 v1.0.83 QA21-F2c: this business day's invoices — its date AND issued since its opening (two days can share a date)
  AND ((@closed = 1 AND b.state = 'closed' AND b.bill_id IN (SELECT bill_id FROM invoices WHERE business_date = @day AND issued_at >= @day_opened_at AND series = 'sale'))
       -- ⚠️ 05 v1.0.47 QA-16 (F52): state=paid also lists a bill still open whose closed split has a live sale invoice today
       OR (@paid_only = 1 AND b.state <> 'closed'
           AND b.bill_id IN (SELECT bill_id FROM invoices WHERE business_date = @day AND issued_at >= @day_opened_at AND series = 'sale' AND credited_by IS NULL))
       OR b.bill_id IN (SELECT value FROM json_each(@open_ids)))`;

interface DetailRow {
  bill_id: string;
  scope: 'seating' | 'key';
  seating_id: string | null;
  order_type: BillOrderType;
  state: 'open' | 'partly_paid' | 'closed';
  opened_at: number;
  closed_at: number | null;
  reopen_count: number;
  primary_table_id: string | null;
  holder_staff_id: string | null;
  /** ⚠️ 05 v1.0.44 DB-40: SEATING_TABLES_JSON */
  table_ids: string | null;
  /** ⚠️ 05 v1.0.83 QA19-30: a cleaned seating's tables (CLEANED_TABLES_JSON) — the Paid row of a merged table after the clean */
  cleaned_table_ids: string | null;
  paid_minor: number;
  invoiced_minor: number;
  methods: string;
  invoices: string;
  taken_by: string | null;
  root: string | null;
  customer_name: string | null;
  phone: string | null;
  placed_by: string;
  reprint_count: number;
  returned_minor: number;
  /** ⚠️ 05 v1.0.50 S8 */
  net_minor: number;
  /** ⚠️ 05 v1.0.52 QA4-17 */
  not_received_minor: number;
  /** ⚠️ 05 v1.0.48 QB-11 */
  in_my_shift: number;
  /** ⚠️ 05 v1.0.72 QA14-8: JSON array of the bill's credit note numbers */
  credit_refs: string | null;
}

export interface BillsTodayInvoice {
  invoice_id: string;
  invoice_ref: string;
  fiscal_number: string | null;
  split_no: number;
  /** ⚠️ 05 v1.0.54 QA5-4 (R5-4, R5-43): the invoice as paid — never rewritten by a later split or payment */
  total_minor: number;
  paid_at: number;
  paid_by_name: string | null;
  /** ⚠️ 05 v1.0.57 P2 (R6-3): who took its money, each with their OWN amount (in − out), in the order they took it;
   *  `mine` = taken into the caller's open shift */
  payers: Array<{ staff_id: string; name: string | null; amount_minor: number; mine: boolean }>;
  methods: Array<{ mode_id: string; name: string }>;
  /** ⚠️ 05 v1.0.54 QA5-27 (R5-27): its money is in the caller's open shift ("Paid · my shift" counts it there only) */
  mine: boolean;
  /** ⚠️ 05 v1.0.81 QA21-5 (additive, R29): its receipt was queued and no copy reached paper yet — the Paid row's "Not
   *  printed" mark; absent once a copy printed (or with no receipt job: no printer) */
  receipt_not_printed?: true;
  /** ⚠️ 05 v1.0.84 QA22-2 (additive, R29): this receipt's own reprints — the next copy is DUPLICATE #(n + 1), as its paper */
  reprint_count: number;
  /** ⚠️ 05 v1.0.103 FB-13c (additive, R29): a Final bill not sent to the authority (outbox `not_required`) — the
   *  "Send to {AUTHORITY}" action; absent once sent (or closed Final with the authority) */
  system_only?: true;
}

/** §6.2b one row; `bill_id` null for a projected bill (no `bills` row yet), opened by `seating_id` / `order_id`. */
export interface BillsTodayRow {
  bill_id: string | null;
  seating_id: string | null;
  order_id: string | null;
  state: 'paid' | 'open';
  identifier: string;
  order_type: BillOrderType;
  table_name: string | null;
  token: number | null;
  plate: string | null;
  customer_first_name: string | null;
  /** ⚠️ 05 v1.0.65 QA10-12 (R10-12; additive): the typed customer name in full, for staff screens */
  customer_name: string | null;
  phone_last4: string | null;
  opened_at: number;
  closed_at: number | null;
  total_minor: number;
  paid_minor: number;
  methods: Array<{ mode_id: string; name: string; amount_minor: number }>;
  invoices: BillsTodayInvoice[];
  taken_by_name: string | null;
  reopen_count: number;
  reprint_count: number;
  returned_minor: number;
  /** ⚠️ 05 v1.0.50 S8 (R3-12, F43): the bill as it stands after its returns (NET_MINOR_SQL) — the paid row's figure */
  net_minor: number;
  /** ⚠️ 05 v1.0.52 QA4-17 (R4-17, S5): its payments marked Not received (minor; 0 = none) */
  not_received_minor: number;
}

export const BillsTodayQuery = z
  .object({
    q: z.string().trim().max(DESK_QUERY_MAX).optional(),
    state: z.enum(['all', 'paid', 'open']).default('all'),
    // ⚠️ 05 v1.0.48 QB-11 (R2-19): "Paid · my shift" — only the rows with a payment taken in the caller's open shift
    shift: z.literal('mine').optional(),
    cursor: z.string().optional(),
    limit: z.coerce.number().int().optional(),
  })
  .strict();

const LIMIT_MAX = 50;
const CursorSchema = z.object({ c: z.number().int().nullable(), o: z.number().int(), k: z.string() }).strict();
type Cursor = z.infer<typeof CursorSchema>;

const keyOf = (r: BillsTodayRow): string => r.bill_id ?? r.seating_id ?? r.order_id ?? '';
const cursorOf = (r: BillsTodayRow): Cursor => ({ c: r.closed_at, o: r.opened_at, k: keyOf(r) });

/** Newest first: open rows (no closed_at) first, then closed_at, then opened_at, newest first; the key breaks ties. */
function compare(a: Cursor, b: Cursor): number {
  if (a.c !== b.c) {
    if (a.c === null) return -1;
    if (b.c === null) return 1;
    return b.c - a.c;
  }
  if (a.o !== b.o) return b.o - a.o;
  return a.k < b.k ? -1 : a.k > b.k ? 1 : 0;
}

function decodeCursor(cursor: string | null): Cursor | null {
  if (cursor === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    parsed = null;
  }
  const r = CursorSchema.safeParse(parsed);
  if (!r.success) throw new DomainError('VALIDATION_FAILED', { issues: [{ path: 'cursor', message: 'cursor is not valid' }] });
  return r.data;
}

const firstName = (name: string | null): string | null => {
  const first = name?.trim().split(/\s+/)[0] ?? '';
  return first === '' ? null : first;
};

export function billsToday(ctx: QueryCtx, q: z.infer<typeof BillsTodayQuery>): { data: { bills: BillsTodayRow[] }; meta: { next_cursor: string | null } } {
  if (ctx.page.limit > LIMIT_MAX) throw new DomainError('VALIDATION_FAILED', { issues: [{ path: 'limit', message: `limit must be at most ${LIMIT_MAX}` }] });
  const config = ctx.branchConfig;
  const day = ctx.state.business_day?.business_date ?? null;
  if (config === null || day === null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');
  const staffId = ctx.session?.staff_id ?? null;
  const scope = deskScope(ctx.directory, staffId); // the grant before any read (C8)
  const billing = hubBilling(config);
  // ⚠️ 05 v1.0.103 FB-13c: only where sending is possible (FB-1's availability) is a not_required invoice a Final bill to send
  const canSend = finalChoiceOf(billing, ctx.now, 'not_granted').available;
  const exponent = billing.jurisdiction.currency_exponent;
  const after = decodeCursor(ctx.page.cursor);

  const open = q.state === 'paid' ? [] : openBillsDetail({ db: ctx.db, config, directory: ctx.directory, staffId, openDay: day, now: ctx.now, floorId: undefined, deviceId: ctx.device?.device_id ?? null }).bills; // 1–3
  const openIds = open.map((b) => b.row.bill_id).filter((id): id is string => id !== null);
  const paidOnly = q.state === 'paid';
  const details = ctx.db.prepare(DETAILS).all({ closed: q.state === 'open' ? 0 : 1, paid_only: paidOnly ? 1 : 0, day, day_opened_at: ctx.state.business_day?.opened_at ?? 0, open_ids: JSON.stringify(openIds), me: staffId }) as DetailRow[]; // 4
  const byId = new Map(details.map((d) => [d.bill_id, d]));

  const modeName = modeNames(billing);
  const nameOf = new Map(config.floors.flatMap((f) => f.tables.map((t) => [t.table_id, t.name] as const)));
  const floorOf = new Map(config.floors.flatMap((f) => f.tables.map((t) => [t.table_id, f.floor_id] as const)));
  const myFloors = staffId === null ? [] : ctx.directory.floorsOf(staffId);
  const methodsOf = (d: DetailRow | undefined) =>
    d === undefined ? [] : (JSON.parse(d.methods) as Array<{ mode_id: string; amount_minor: number }>).map((m) => ({ mode_id: m.mode_id, name: modeName.get(m.mode_id) ?? m.mode_id, amount_minor: m.amount_minor }));
  type RawInvoice = { invoice_id: string; invoice_ref: string; fiscal_number: string | null; split_no: number; total_minor: number; issued_at: number; closed_by: string; mode_ids: string[]; mine: number; receipt_printed: number; reprint_count: number; fiscal_state: string | null; payers: Array<{ staff_id: string; amount: number; mine: number }> };
  const nameOfStaff = (id: string) => ctx.directory.get(id)?.display_name ?? null;
  const invoicesOf = (d: DetailRow | undefined): BillsTodayInvoice[] =>
    d === undefined
      ? []
      : (JSON.parse(d.invoices) as RawInvoice[]).map((i) => ({
          invoice_id: i.invoice_id,
          invoice_ref: i.invoice_ref,
          fiscal_number: i.fiscal_number,
          split_no: i.split_no,
          total_minor: i.total_minor,
          paid_at: i.issued_at,
          // ⚠️ 05 v1.0.57 P2 (R6-3): its payers by name (never the closer alone); the closer when it took no money itself
          paid_by_name: i.payers.length === 0 ? nameOfStaff(i.closed_by) : i.payers.map((x) => nameOfStaff(x.staff_id) ?? '—').join(' · '),
          payers: i.payers.map((x) => ({ staff_id: x.staff_id, name: nameOfStaff(x.staff_id), amount_minor: x.amount, mine: x.mine === 1 })),
          methods: i.mode_ids.map((mode_id) => ({ mode_id, name: modeName.get(mode_id) ?? mode_id })),
          mine: i.mine === 1,
          ...(i.receipt_printed === 0 ? { receipt_not_printed: true as const } : {}), // ⚠️ 05 v1.0.81 QA21-5
          reprint_count: i.reprint_count, // ⚠️ 05 v1.0.84 QA22-2: per receipt (the paper's DUPLICATE #n − 1)
          ...(canSend && i.fiscal_state === 'not_required' ? { system_only: true as const } : {}), // ⚠️ 05 v1.0.103 FB-13c
        }));
  const takerOf = (d: DetailRow | undefined) => (d?.taken_by == null ? null : (ctx.directory.get(d.taken_by)?.display_name ?? null));
  const refsOf = (invoices: readonly BillsTodayInvoice[]) => invoices.flatMap((i) => [i.invoice_ref, ...(i.fiscal_number === null ? [] : [i.fiscal_number])]);

  const rows: BillsTodayRow[] = [];
  const mineOnly = q.shift === 'mine';
  for (const b of open) {
    const d = b.row.bill_id === null ? undefined : byId.get(b.row.bill_id);
    if (mineOnly && d?.in_my_shift !== 1) continue; // ⚠️ 05 v1.0.48 QB-11 (R2-19)
    const invoices = invoicesOf(d);
    const total_minor = (d?.invoiced_minor ?? 0) + b.row.total_default_minor;
    if (q.q !== undefined && q.q !== '' && !deskQueryMatches(q.q, deskFieldsOf(config, b, { refs: refsOf(invoices), total_minor }), exponent)) continue;
    rows.push({
      bill_id: b.row.bill_id,
      seating_id: b.row.seating_id,
      order_id: b.row.order_id,
      state: 'open',
      identifier: b.row.identifier,
      order_type: b.row.order_type,
      table_name: b.contact.table_id === null ? null : (nameOf.get(b.contact.table_id) ?? null),
      token: b.contact.token,
      plate: b.contact.car_number,
      customer_first_name: firstName(b.contact.customer_name),
      customer_name: b.contact.customer_name,
      phone_last4: b.row.phone_last4,
      opened_at: b.row.opened_at,
      closed_at: null,
      total_minor,
      paid_minor: b.row.paid_minor,
      methods: methodsOf(d),
      invoices,
      taken_by_name: takerOf(d),
      reopen_count: d?.reopen_count ?? 0,
      reprint_count: d?.reprint_count ?? 0,
      returned_minor: d?.returned_minor ?? 0,
      // ⚠️ 05 v1.0.50 S8: an open bill — its total so far (its open part + its live sale invoices) less returns on live invoices
      net_minor: total_minor - ((d?.invoiced_minor ?? 0) - (d?.net_minor ?? 0)),
      not_received_minor: d?.not_received_minor ?? 0,
    });
  }
  for (const d of details) {
    // ⚠️ 05 v1.0.47 QA-16: under state=paid a still-open bill with a split's invoice is listed here (row state 'open');
    // under 'all' it is the open row above, once
    if (d.state !== 'closed' && !paidOnly) continue;
    if (mineOnly && d.in_my_shift !== 1) continue; // ⚠️ 05 v1.0.48 QB-11 (R2-19)
    const root = d.root === null ? null : (JSON.parse(d.root) as { order_id: string; order_type: BillOrderType; token: number | null; car_number: string | null; car_type: string | null; business_date: string });
    const placed_by = JSON.parse(d.placed_by) as string[];
    const seating = d.primary_table_id === null ? null : { primary_table_id: d.primary_table_id, holder_staff_id: d.holder_staff_id ?? '' };
    if (!deskVisible({ scope, staffId, myFloors, floorOf }, { order_type: d.order_type, seating, placed_by })) continue;
    // ⚠️ 05 v1.0.54 QA5-27 (R5-27): "Paid · my shift" lists only the invoices paid into my shift — a shared bill's other
    // invoices are the other shift's (QAS000016, Ali's cash, never in Sana's list)
    const invoices = mineOnly ? invoicesOf(d).filter((i) => i.mine) : invoicesOf(d);
    const order_id = d.scope === 'key' ? (root?.order_id ?? null) : null;
    const code = d.seating_id !== null ? billCodeOf({ seating_id: d.seating_id }) : order_id !== null ? billCodeOf({ order_id }) : null;
    const table_name = d.primary_table_id === null ? null : (nameOf.get(d.primary_table_id) ?? null);
    const fields = {
      refs: [...(code === null ? [] : [code]), ...refsOf(invoices), ...(JSON.parse(d.credit_refs ?? '[]') as string[])], // ⚠️ 05 v1.0.72 QA14-8
      table_name,
      token: root?.token ?? null,
      plate: root?.car_number ?? null,
      customer_name: d.customer_name,
      phone: d.phone,
      total_minor: d.invoiced_minor,
    };
    if (q.q !== undefined && q.q !== '' && !deskQueryMatches(q.q, fields, exponent)) continue;
    rows.push({
      bill_id: d.bill_id,
      seating_id: d.seating_id,
      order_id,
      state: d.state === 'closed' ? 'paid' : 'open',
      identifier: deskIdentifier({ order_type: d.order_type, table_ids: d.primary_table_id === null ? [] : seatingTableIds(JSON.parse(d.table_ids ?? '[]').length > 0 ? d.table_ids : d.cleaned_table_ids, d.primary_table_id), root }, nameOf, day),
      order_type: d.order_type,
      table_name,
      token: fields.token,
      plate: fields.plate,
      customer_first_name: firstName(d.customer_name),
      customer_name: d.customer_name,
      phone_last4: phoneLast4(d.phone),
      opened_at: d.opened_at,
      closed_at: d.closed_at,
      total_minor: d.invoiced_minor,
      paid_minor: d.paid_minor,
      methods: methodsOf(d),
      invoices,
      taken_by_name: takerOf(d),
      reopen_count: d.reopen_count,
      reprint_count: d.reprint_count,
      returned_minor: d.returned_minor,
      net_minor: d.net_minor,
      not_received_minor: d.not_received_minor,
    });
  }
  rows.sort((a, b) => compare(cursorOf(a), cursorOf(b)));
  const from = after === null ? rows : rows.filter((r) => compare(cursorOf(r), after) > 0);
  const page = from.slice(0, ctx.page.limit);
  const more = from.length > ctx.page.limit;
  return { data: { bills: page }, meta: { next_cursor: more ? Buffer.from(JSON.stringify(cursorOf(page.at(-1)!))).toString('base64url') : null } };
}

export function registerBillsTodayQuery(app: FastifyInstance): void {
  queryRegistry(app).register(
    defineQuery({
      resource: 'bills-today',
      sessionKind: 'device',
      session: 'required',
      querySchema: BillsTodayQuery,
      handle: billsToday,
    }),
  );
}
