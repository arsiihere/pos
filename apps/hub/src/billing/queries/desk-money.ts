// ⚠️ 05 v1.0.41 DB-1, DB-4, DB-5, DB-20 (owner 2026-11-29 DESK-BUILD; R1 – R3): the cash-desk money reads.
// - `GET /queries/payment-modes` (DB-1; `take-payment`, any grant; 0 statements — branch-config memory): the active modes
//   by `sort_order` with their wallet, effective reference pattern, tax rate (DB-2's field, read when present) and QR.
//   Reply `data: { modes: [rows] }` (⚠️ 05 v1.0.50 S1: `card_machines` gone with the card machines).
// - `GET /queries/to-verify?business_date?&state=…` (DB-4; `close-shift-for-others` allowed = every row, else
//   `take-payment` = the caller's own shifts' rows; default today and `unverified`; F §6.3 cursor, limit ≤ 100):
//   2 statements — the page (1) and the key bills' root orders for the identifier (1).
// - `GET /queries/card-settlement?business_date?` (DB-5; ⚠️ 05 v1.0.50 S1: per card method; `close-shift-for-others`
//   allowed): 1 statement (≤ 2).
// - shared with the shift view (DB-20) and the X / Z (DB-4, S1): `unverifiedOfShift` (1 statement) and `deskReport`
//   (the day's unverified list + the card methods' check in 1 statement).
// "Unverified" in a count = a live `static_qr` `in` (verify_state set) with no answer or a `flagged` one.
import { carriedSql, labelDate } from '../../kds/token-date.js';
import { DomainError, type ReportCardMethod, type ReportNotReceived, type ReportUnverified } from '@pos/domain';
import { deliveryLabel } from '../delivery-locks.js';
import { CARD_CHECK_AT_DAY_CLOSE_DEFAULT, type BillingSettings, type BranchConfig } from '@pos/events';
import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { StaffDirectory } from '../../auth/staff-directory.js';
import { SEATING_TABLES_JSON, seatingTableIds, tablesIdentifier } from '../identifier.js';
import { defineQuery, queryRegistry, type QueryCtx } from '../../queries/registry.js';
import { effectivePattern } from '../commands/payment-desk.js';
import { hubBilling } from '../defaults.js';

type Mode = BillingSettings['payment_modes'][number];

// ------------------------------------------------------------------------------------------------ payment-modes

export interface PaymentModeView {
  mode_id: string;
  name: string;
  kind: Mode['kind'];
  payment_class: Mode['payment_class'];
  wallet: NonNullable<Mode['wallet']> | null;
  reference_required: boolean;
  /** DB-3: the effective pattern (the mode's, else the card default, else null) */
  reference_pattern: string | null;
  /** DB-2: the mode's rate (lane A2's field); null = not set */
  tax_rate_bp: number | null;
  tax_set: boolean;
  qr: { url: string; sha256: string } | null;
}

/** DB-1: the QR image of an active mode, from the snapshot's `billing` key (absent = none). */
export function qrImageOf(config: BranchConfig, mode_id: string): { sha256: string; content_type: string; data_base64: string } | null {
  return config.billing?.payment_modes.find((m) => m.mode_id === mode_id && m.is_active)?.qr_image ?? null;
}

export const paymentQrUrl = (mode_id: string, sha256: string): string => `/assets/payment-qr/${encodeURIComponent(mode_id)}?v=${sha256.slice(0, 12)}`;

/** DB-1: 0 statements. */
export function paymentModes(config: BranchConfig): { modes: PaymentModeView[] } {
  const settings = hubBilling(config).settings;
  const modes = settings.payment_modes
    .filter((m) => m.is_active)
    .sort((a, b) => a.sort_order - b.sort_order || (a.mode_id < b.mode_id ? -1 : a.mode_id > b.mode_id ? 1 : 0))
    .map((m): PaymentModeView => {
      const rate = (m as { tax_rate_bp?: number }).tax_rate_bp;
      const qr = qrImageOf(config, m.mode_id);
      return {
        mode_id: m.mode_id,
        name: m.name,
        kind: m.kind,
        payment_class: m.payment_class,
        wallet: m.wallet ?? null,
        reference_required: m.reference_required,
        reference_pattern: effectivePattern(m),
        tax_rate_bp: rate ?? null,
        tax_set: rate !== undefined,
        qr: qr === null ? null : { url: paymentQrUrl(m.mode_id, qr.sha256), sha256: qr.sha256 },
      };
    });
  return { modes };
}

function requireTakePayment(directory: StaffDirectory, staffId: string | null): void {
  const grant = staffId === null ? 'not_granted' : directory.resolve(staffId, 'take-payment').grant;
  if (grant !== 'allowed' && grant !== 'requires_approval') throw new DomainError('PERMISSION_DENIED', { permission: 'take-payment', grant });
}

const isManager = (directory: StaffDirectory, staffId: string | null): boolean =>
  staffId !== null && directory.resolve(staffId, 'close-shift-for-others').grant === 'allowed';

// ------------------------------------------------------------------------------------------------ to-verify

/** DB-5: the payments of the day session (R-85: a date may hold two; `opened_at` null = every shift of the date). */
const DAY_SHIFT = `(s.business_date = @day AND (@opened_at IS NULL OR s.opened_at >= @opened_at))`;
/** ⚠️ 05 v1.0.65 QA10-6: a shift of an EARLIER day session — an earlier date, or the same date's earlier session (a day
 *  closed and started again on one date, R7-8) */
const EARLIER_SHIFT = `(s.business_date < @day OR (s.business_date = @day AND @opened_at IS NOT NULL AND s.opened_at < @opened_at))`;
const LIVE_UNVERIFIED = `bp.verify_state IS NOT NULL AND bp.removed_at IS NULL AND (pv.outcome IS NULL OR pv.outcome = 'flagged')`;
/** ⚠️ 05 v1.0.81 QA21-2: still to verify, from this day session or any earlier one — To verify (its open rows), the
 *  Manager tools tile badge and the X / Z `unverified` block (the day-close checklist) all read this one scope */
const TO_VERIFY_SCOPE = `${LIVE_UNVERIFIED} AND (${DAY_SHIFT} OR ${EARLIER_SHIFT})`;

// ⚠️ 05 v1.0.50 S5: + not_received (the payment stays, marked)
export const TO_VERIFY_STATES = ['unverified', 'flagged', 'verified', 'not_received', 'all'] as const;
const BusinessDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const ToVerifyQuery = z
  .object({
    business_date: BusinessDate.optional(),
    state: z.enum(TO_VERIFY_STATES).optional(),
    cursor: z.string().optional(),
    limit: z.coerce.number().int().optional(),
  })
  .strict();

export interface ToVerifyRow {
  payment_id: string;
  bill_id: string;
  identifier: string;
  mode_id: string;
  mode_name: string;
  wallet: NonNullable<Mode['wallet']> | null;
  amount_minor: number;
  /** the hub-only reference text (H1-20: never in an event; shown to the verifier) */
  reference: string | null;
  taken_by_name: string | null;
  recorded_at: number;
  state: 'unverified' | 'flagged' | 'verified' | 'not_received';
  by_name: string | null;
  at: number | null;
  /** ⚠️ 05 v1.0.59 QA7-11 (R7-22; additive, R29): the payment's shift is closed — a Not received now is an After close line */
  shift_closed: boolean;
  /** ⚠️ 05 v1.0.81 QA21-2 (additive, R29): an earlier business day's payment still to verify — that day's date; absent = this day */
  from_business_date?: string;
  /** ⚠️ 12r v0.10 DP-12 (05 v1.0.116 row B-1 (b); additive): taken at the door — its rider, what the cashier saw, its picture, who carries it */
  door?: { door_payment_id: string; order_id: string; rider_staff_id: string; rider_name: string | null; seen_minor: number | null; has_photo: boolean; /** 12r PH-2 (QA R-58) */ photo_due?: true; charge: 'cashier' | 'rider' | 'restaurant' | null; /** 12-Q67: what the rider would owe: the settle's cash price + what the customer already got back */ rider_owes_minor: number | null; /** what the customer already got back in cash, and who that is (QA R-36) */ given_back_minor: number; customer_name: string | null };
}

// 1. The page: the business day's live static QR `in` payments in `state`, oldest first, after the cursor; the bill's
// scope, its seating's table and its key; the reference; the answer.
// ⚠️ 05 v1.0.81 QA21-2 (MAJOR): the day is the business day SESSION (DAY_SHIFT, as the X / Z), never `business_date =`
// alone, and a payment of ANY earlier day session still to verify (no answer, or flagged) stays on the list until it
// is ticked (TO_VERIFY_SCOPE — the same scope the X / Z `unverified` block reads, so the tile badge, this list and the
// day-close checklist name one set). A day closed at 00:14 and Day 2 started on the next date lost Day 1's Raast.
const TO_VERIFY = `
SELECT bp.payment_id, bp.bill_id, bp.mode_id, bp.amount_minor, bp.taken_by_staff_id, bp.added_at,
       r.reference, pv.outcome, pv.by_staff_id, pv.at,
       b.scope, b.table_key, st.primary_table_id, s.closed_at IS NOT NULL AS shift_closed,
       ${SEATING_TABLES_JSON('b.seating_id')} AS table_ids,
       CASE WHEN ${DAY_SHIFT} THEN NULL ELSE s.business_date END AS from_business_date,
       d.door_payment_id, d.root_order_id, COALESCE(dst.rider_staff_id, d.rider_staff_id) AS rider_staff_id, d.seen_minor, dp.photo_at, dp.photo_due, pv.charge,
       json_extract(dso.dues_json, '$.cash') + COALESCE(d.to_customer_minor, 0) AS rider_owes_minor, d.to_customer_minor, dor.customer_name
  FROM bill_payments bp
  JOIN shifts s ON s.shift_id = bp.shift_id
  JOIN bills b ON b.bill_id = bp.bill_id
  LEFT JOIN seatings st ON st.seating_id = b.seating_id
  LEFT JOIN payment_references r ON r.payment_id = bp.payment_id
  LEFT JOIN payment_verifications pv ON pv.payment_id = bp.payment_id
  -- ⚠️ 12r v0.10 DP-12: the rider is the settled one (he carries it), not the one of an earlier trip whose payment was ticked
  LEFT JOIN delivery_door_payments d ON d.payment_id = bp.payment_id
  LEFT JOIN delivery_settled_orders dso ON dso.root_order_id = d.root_order_id AND dso.payment_id = bp.payment_id
  LEFT JOIN rider_settlements dst ON dst.settlement_id = dso.settlement_id
  LEFT JOIN door_payment_proofs dp ON dp.door_payment_id = d.door_payment_id
  LEFT JOIN orders dor ON dor.order_id = d.root_order_id
 WHERE bp.verify_state IS NOT NULL AND bp.removed_at IS NULL
   AND (${DAY_SHIFT} OR (${TO_VERIFY_SCOPE}))
   AND (@own IS NULL OR s.staff_id = @own)
   AND (@state = 'all' OR (@state = 'unverified' AND pv.outcome IS NULL) OR pv.outcome = @state)
   AND (@after_at IS NULL OR bp.added_at > @after_at OR (bp.added_at = @after_at AND bp.payment_id > @after_id))
 ORDER BY bp.added_at, bp.payment_id
 LIMIT @limit`;
interface ToVerifySqlRow {
  payment_id: string;
  bill_id: string;
  mode_id: string;
  amount_minor: number;
  taken_by_staff_id: string;
  added_at: number;
  reference: string | null;
  outcome: 'verified' | 'flagged' | 'not_received' | null;
  by_staff_id: string | null;
  at: number | null;
  scope: 'seating' | 'key';
  table_key: string | null;
  primary_table_id: string | null;
  shift_closed: 0 | 1;
  /** ⚠️ 05 v1.0.74 QA16 NIT: the seating's tables (SEATING_TABLES_JSON) — a joined table reads "T11 + T10" */
  table_ids: string | null;
  from_business_date: string | null;
  door_payment_id: string | null;
  root_order_id: string | null;
  rider_staff_id: string | null;
  seen_minor: number | null;
  photo_at: number | null;
  photo_due: 1 | null;
  charge: 'cashier' | 'rider' | 'restaurant' | null;
  rider_owes_minor: number | null;
  to_customer_minor: number | null;
  customer_name: string | null;
}

// 2. The root order (earliest placed) of each key bill on the page: token / date / plate for the identifier (§6.2).
const ROOTS = `
SELECT k.value AS bill_key,
       (SELECT json_object('order_type', o.order_type, 'token', o.token, 'business_date', o.business_date, 'carried', ${carriedSql('o')},
               'car_number', o.car_number, 'car_type', o.car_type)
          FROM orders o WHERE o.bill_key = k.value ORDER BY o.placed_at, o.order_id LIMIT 1) AS root
  FROM json_each(?) k`;

const ToVerifyCursor = z.object({ a: z.number().int(), p: z.string() }).strict();

function decodeCursor(cursor: string | null): { a: number; p: string } | null {
  if (cursor === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    parsed = null;
  }
  const r = ToVerifyCursor.safeParse(parsed);
  if (!r.success) throw new DomainError('VALIDATION_FAILED', { issues: [{ path: 'cursor', message: 'cursor is not valid' }] });
  return r.data;
}

/** DB-4: the To verify list. 2 statements (0 when refused or with no business day). */
export function toVerify(ctx: QueryCtx, q: z.infer<typeof ToVerifyQuery>): { data: { payments: ToVerifyRow[] }; meta: { next_cursor: string | null } } {
  const staffId = ctx.session?.staff_id ?? null;
  const manager = isManager(ctx.directory, staffId);
  if (!manager) requireTakePayment(ctx.directory, staffId);
  if (ctx.page.limit > 100) throw new DomainError('VALIDATION_FAILED', { issues: [{ path: 'limit', message: 'limit must be at most 100' }] });
  const after = decodeCursor(ctx.page.cursor);
  // the business day: the open one, else the last closed one (state keeps it with `closed_at` set) — never the calendar day
  const bd = ctx.state.business_day;
  const day = q.business_date ?? bd?.business_date ?? null;
  if (day === null || ctx.branchConfig === null) return { data: { payments: [] }, meta: { next_cursor: null } };
  const rows = ctx.db.prepare(TO_VERIFY).all({
    day,
    // ⚠️ 05 v1.0.81 QA21-2: the day SESSION (a second session on one date starts after the first one's payments)
    opened_at: bd !== null && bd.business_date === day ? bd.opened_at : null,
    own: manager ? null : staffId,
    state: q.state ?? 'unverified',
    after_at: after?.a ?? null,
    after_id: after?.p ?? null,
    limit: ctx.page.limit + 1,
  }) as ToVerifySqlRow[]; // 1
  const page = rows.slice(0, ctx.page.limit);
  const keys = [...new Set(page.filter((r) => r.scope === 'key' && r.table_key !== null).map((r) => r.table_key as string))];
  const roots = new Map(
    keys.length === 0
      ? []
      : (ctx.db.prepare(ROOTS).all(JSON.stringify(keys)) as Array<{ bill_key: string; root: string | null }>).map((r) => [r.bill_key, r.root === null ? null : (JSON.parse(r.root) as RootFacts)]),
  ); // 2
  const config = ctx.branchConfig;
  const modes = new Map(hubBilling(config).settings.payment_modes.map((m) => [m.mode_id, m]));
  const tables = new Map(config.floors.flatMap((f) => f.tables).map((t) => [t.table_id, t.name]));
  const today = ctx.state.business_day?.business_date ?? null;
  const nameOf = (id: string | null) => (id === null ? null : (ctx.directory.get(id)?.display_name ?? null));
  const payments = page.map((r): ToVerifyRow => {
    const mode = modes.get(r.mode_id);
    return {
      payment_id: r.payment_id,
      bill_id: r.bill_id,
      identifier: identifier(r, tables, r.table_key === null ? null : (roots.get(r.table_key) ?? null), today),
      mode_id: r.mode_id,
      mode_name: mode?.name ?? r.mode_id,
      wallet: mode?.wallet ?? null,
      amount_minor: r.amount_minor,
      reference: r.reference,
      taken_by_name: nameOf(r.taken_by_staff_id),
      recorded_at: r.added_at,
      state: r.outcome ?? 'unverified',
      by_name: nameOf(r.by_staff_id),
      at: r.at,
      shift_closed: r.shift_closed === 1,
      ...(r.from_business_date === null ? {} : { from_business_date: r.from_business_date }),
      ...(r.door_payment_id === null
        ? {}
        : { door: { door_payment_id: r.door_payment_id, order_id: r.root_order_id!, rider_staff_id: r.rider_staff_id!, rider_name: nameOf(r.rider_staff_id), seen_minor: r.seen_minor, has_photo: r.photo_at !== null, ...(r.photo_due === 1 ? { photo_due: true as const } : {}), charge: r.charge, rider_owes_minor: r.rider_owes_minor, given_back_minor: r.to_customer_minor ?? 0, customer_name: r.customer_name } }),
    };
  });
  const last = page.at(-1);
  const next_cursor = rows.length > ctx.page.limit && last !== undefined ? Buffer.from(JSON.stringify({ a: last.added_at, p: last.payment_id })).toString('base64url') : null;
  return { data: { payments }, meta: { next_cursor } };
}

interface RootFacts {
  order_type: string;
  token: number | null;
  business_date: string | null;
  carried?: number;
  car_number: string | null;
  car_type: string | null;
}

/** §6.2's identifier: the table, `#token` (+ date when not today) or `PARKING <plate> <TYPE>`. 0 statements. */
function identifier(r: ToVerifySqlRow, tables: ReadonlyMap<string, string>, root: RootFacts | null, today: string | null): string {
  if (r.scope === 'seating') {
    // ⚠️ 05 v1.0.74 QA16 NIT: every table of the seating, as the desk names it ("T11 + T10"), never the primary alone
    return tablesIdentifier(seatingTableIds(r.table_ids, r.primary_table_id ?? ''), (t) => tables.get(t)).slice(0, 40);
  }
  if (root === null) return '';
  if (root.order_type === 'parking') return `PARKING ${root.car_number ?? ''} ${(root.car_type ?? 'sedan').toUpperCase()}`.slice(0, 40);
  // ⚠️ Changed by 12 v1.4 (05 v1.0.99 row BL-6): a delivery key reads "DELIVERY D12"
  const date = labelDate(root, today); // ⚠️ 05 v1.0.114 TR-1
  if (root.order_type === 'delivery') return deliveryLabel(root.token, date);
  return (date === null ? `#${root.token ?? 0}` : `#${root.token ?? 0} ${date}`).slice(0, 40);
}

// ------------------------------------------------------------------------------------------------ unverified counts

/**
 * ⚠️ 05 v1.0.50 S5: a shift's money marked "Not received" (PaymentVerified) — a shortage on the shift that took it. A
 * scalar subquery for the statement that reads the shift (+0 statements); `shift` is its shift_id column.
 * ⚠️ 05 v1.0.57 P8 (R6-10): a closed shift never changes — only what was charged to it up to its close.
 * ⚠️ Changed by 12r v0.10 (DP-12b; 05 v1.0.116 row B-1 (e)): read from the cashier's charge, `cashier_from` – `cashier_until`
 * (every "not received" of a payment that is not of the door is hers), and one that ended after the close still counts here.
 * ⚠️ 12r v0.12 DP-12, 12-Q70: with the cash the customer had already got back (`cashier_minor`).
 */
/** the whole loss of an answer "not received" (12-Q70): the payment, and what was handed back for it */
export const lossMinor = (payment: string, answer: string): string => `(${payment}.amount_minor + COALESCE(${answer}.given_back_minor, 0))`;
export const notReceivedOfShift = (shift: string): string =>
  `(SELECT COALESCE(SUM(COALESCE(nrv.cashier_minor, nrp.amount_minor)), 0) FROM bill_payments nrp JOIN payment_verifications nrv ON nrv.payment_id = nrp.payment_id
       JOIN shifts nrs ON nrs.shift_id = nrp.shift_id
     WHERE nrp.shift_id = ${shift} AND nrp.removed_at IS NULL AND nrv.cashier_from <= COALESCE(nrs.closed_at, nrv.cashier_from)
       AND (nrv.cashier_until IS NULL OR nrv.cashier_until > nrs.closed_at))`;

/**
 * ⚠️ 05 v1.0.57 P8 (R6-10): a closed shift's "After close" lines — its payments charged to the cashier AFTER it closed.
 * ⚠️ 05 v1.0.59 QA7-1 (R7-1): the manager who marked it is the sign-off (`by_staff_id`, no request). JSON array, oldest
 * first; one SQL expression.
 * ⚠️ Changed by 12r v0.10 (DP-12b): + a minus for each charge of before the close that was taken off her since.
 */
export const afterCloseOfShift = (shift: string): string =>
  `(SELECT json_group_array(json_object('payment_id', y.payment_id, 'mode_id', y.mode_id, 'amount_minor', y.amount_minor, 'at', y.at, 'by_staff_id', y.by_staff_id)) FROM (
     SELECT acp.payment_id, acp.mode_id, CASE WHEN acv.cashier_until IS NOT NULL THEN -COALESCE(acv.cashier_minor, acp.amount_minor)
                 WHEN acv.cashier_from > acs.closed_at THEN ${lossMinor('acp', 'acv')}
                 ELSE ${lossMinor('acp', 'acv')} - COALESCE(acv.cashier_minor, acp.amount_minor) END AS amount_minor,
            COALESCE(acv.cashier_until, acv.cashier_from) AS at, acv.by_staff_id
       FROM bill_payments acp JOIN payment_verifications acv ON acv.payment_id = acp.payment_id
       JOIN shifts acs ON acs.shift_id = acp.shift_id
      WHERE acp.shift_id = ${shift} AND acp.removed_at IS NULL AND acs.closed_at IS NOT NULL
        AND ((acv.cashier_from > acs.closed_at AND acv.cashier_until IS NULL) OR (acv.cashier_from <= acs.closed_at AND acv.cashier_until > acs.closed_at)
          -- ⚠️ 12-Q70: hers since before the close, and more was handed back since
          OR (acv.cashier_from <= acs.closed_at AND acv.cashier_until IS NULL AND acv.charge IS NOT NULL AND ${lossMinor('acp', 'acv')} > COALESCE(acv.cashier_minor, acp.amount_minor)))
      ORDER BY at, acp.payment_id) y)`;


const SHIFT_UNVERIFIED = `
SELECT COUNT(*) AS count, COALESCE(SUM(bp.amount_minor), 0) AS amount_minor
  FROM bill_payments bp LEFT JOIN payment_verifications pv ON pv.payment_id = bp.payment_id
 WHERE bp.shift_id = ? AND ${LIVE_UNVERIFIED}`;

/** DB-4 / DB-20: the shift's live unverified + flagged static QR payments. 1 statement. */
export function unverifiedOfShift(db: Database.Database, shift_id: string): { count: number; amount_minor: number } {
  return db.prepare(SHIFT_UNVERIFIED).get(shift_id) as { count: number; amount_minor: number };
}

// ------------------------------------------------------------------------------------------------ card settlement


// ⚠️ 05 v1.0.50 S1 (replaces the per-machine totals and the stray-charge union of v1.0.48): Σ net live payments of the
// day session per card METHOD (a `card`-kind mode). One statement.
const CARD_TOTALS = `
SELECT bp.mode_id, SUM(CASE bp.direction WHEN 'in' THEN bp.amount_minor ELSE -bp.amount_minor END) AS pos_total_minor,
       -- ⚠️ 12 v1.6 R3-28 note: the split the slip shows — card sales (in) and card refunds / give-backs (out), both ≥ 0
       SUM(CASE bp.direction WHEN 'in' THEN bp.amount_minor ELSE 0 END) AS pos_sales_minor,
       SUM(CASE bp.direction WHEN 'in' THEN 0 ELSE bp.amount_minor END) AS pos_refunds_minor
  FROM bill_payments bp JOIN shifts s ON s.shift_id = bp.shift_id LEFT JOIN payment_verifications pv ON pv.payment_id = bp.payment_id
 WHERE bp.removed_at IS NULL AND bp.mode_id IN (SELECT value FROM json_each(@card_modes)) AND ${DAY_SHIFT}
   -- ⚠️ Changed by 12r v0.10 (05 v1.0.116 row B-1 (f)): a card payment "not received" is that loss, not a card difference as
   -- well; one marked after its day's report was issued changes nothing on that day
   AND (pv.outcome IS NOT 'not_received' OR EXISTS (SELECT 1 FROM z_reports cz WHERE cz.business_date = s.business_date AND cz.issued_at >= s.opened_at AND cz.issued_at < pv.at))
 GROUP BY bp.mode_id`;

export interface CardDay {
  day: string;
  opened_at: number | null;
}

function cardParams(settings: BillingSettings, d: CardDay) {
  return { day: d.day, opened_at: d.opened_at, card_modes: JSON.stringify(settings.payment_modes.filter((m) => m.kind === 'card').map((m) => m.mode_id)) };
}

/**
 * ⚠️ 05 v1.0.117 CT-1 (rider QA R-85): card money came in (or was given back) after the slip total was typed, so the
 * answer was about another total: ask again. Not when the typed total is right for the new one.
 */
const changedSinceTyped = (posThen: number, typedNet: number, posNow: number): boolean => posThen !== posNow && typedNet !== posNow;

/**
 * ⚠️ 05 v1.0.80 QA19-31: the card methods the day close asks a typed total for — card money in this day session (a
 * non-zero POS total), none typed yet; a method with no card sales asks nothing (no Rs 0 total to save). 1 statement.
 * ⚠️ 05 v1.0.117 CT-1: and a method whose POS total changed after its total was typed and no longer equals it.
 */
export function cardMethodsToType(db: Database.Database, settings: BillingSettings, d: CardDay): Set<string> {
  const rows = db
    .prepare(`SELECT 'pos' AS src, mode_id, pos_total_minor AS n, NULL AS typed FROM (${CARD_TOTALS})
              UNION ALL SELECT 'set', mode_id, pos_total_minor, pos_total_minor + difference_minor FROM card_method_settlements WHERE business_date = @day AND (@opened_at IS NULL OR at >= @opened_at)`)
    .all(cardParams(settings, d)) as Array<{ src: 'pos' | 'set'; mode_id: string; n: number; typed: number | null }>;
  const pos = new Map(rows.filter((r) => r.src === 'pos').map((r) => [r.mode_id, r.n]));
  const set = rows.filter((r) => r.src === 'set');
  const answered = new Set(set.map((r) => r.mode_id));
  return new Set([
    ...[...pos].filter(([id, n]) => n !== 0 && !answered.has(id)).map(([id]) => id),
    ...set.filter((r) => changedSinceTyped(r.n, r.typed!, pos.get(r.mode_id) ?? 0)).map((r) => r.mode_id),
  ]);
}

/**
 * ⚠️ 05 v1.0.50 S1: Σ net payments of the day on one card method; ⚠️ 12 v1.6 R3-28: + its sales (in) and refunds (out),
 * total = sales − refunds. 1 statement.
 */
export function posCardSplit(db: Database.Database, settings: BillingSettings, d: CardDay, mode_id: string): { total: number; sales: number; refunds: number } {
  const rows = db.prepare(CARD_TOTALS).all(cardParams(settings, d)) as Array<{ mode_id: string; pos_total_minor: number; pos_sales_minor: number; pos_refunds_minor: number }>;
  const r = rows.find((x) => x.mode_id === mode_id);
  return { total: r?.pos_total_minor ?? 0, sales: r?.pos_sales_minor ?? 0, refunds: r?.pos_refunds_minor ?? 0 };
}

// The day's unverified list (src 'unv') + the card totals per method (src 'pos') + the typed totals (src 'set'), one
// statement for the X / Z and the card-settlement query.
const DESK_DAY = `
-- ⚠️ 05 v1.0.65 QA10-6 (R10-6): a wallet payment still to verify from an EARLIER day stays on the list (\`e\` = its
-- day) until it is verified or marked Not received — Day 2's checklist and DR-0002 name it "To verify · from <day>"
SELECT 'unv' AS src, bp.payment_id AS a, bp.mode_id AS b, bp.taken_by_staff_id AS c, bp.amount_minor AS n, COALESCE(pv.outcome, 'unverified') AS d,
       CASE WHEN ${DAY_SHIFT} THEN NULL ELSE s.business_date END AS e,
       -- ⚠️ 05 v1.0.68 QA11-8 (R11-8): the day report that closed that earlier day session (its DR number — two days on
       -- one date are told apart by it)
       CASE WHEN ${DAY_SHIFT} THEN NULL ELSE (SELECT MIN(z.z_no) FROM z_reports z WHERE z.business_date = s.business_date AND z.issued_at >= s.opened_at) END AS f,
       NULL AS g, NULL AS h
  FROM bill_payments bp JOIN shifts s ON s.shift_id = bp.shift_id LEFT JOIN payment_verifications pv ON pv.payment_id = bp.payment_id
 WHERE ${TO_VERIFY_SCOPE}
UNION ALL
-- ⚠️ 12 v1.6 R3-28 note: \`g\` / \`h\` = the POS card sales / refunds
SELECT 'pos', mode_id, NULL, NULL, pos_total_minor, NULL, NULL, NULL, pos_sales_minor, pos_refunds_minor FROM (${CARD_TOTALS})
UNION ALL
-- ⚠️ 05 v1.0.59 QA7-8 (R7-8): a typed total of THIS day session only (a second session on the date starts empty)
-- ⚠️ 12 v1.6 R3-28 note: \`n\` = the slip's net (POS at record + difference; = typed_total_minor for every row written
-- before), \`g\` = the sales line (the column), \`h\` = the refunds line (typed − POS − difference; 0 before)
-- ⚠️ 05 v1.0.117 CT-1: \`f\` = the POS total it was typed against
SELECT 'set', mode_id, NULL, NULL, pos_total_minor + difference_minor, NULL, NULL, pos_total_minor, typed_total_minor, typed_total_minor - pos_total_minor - difference_minor
  FROM card_method_settlements WHERE business_date = @day AND (@opened_at IS NULL OR at >= @opened_at)
UNION ALL
SELECT 'nrc', bp.payment_id, pv.charge, pv.by_staff_id, ${lossMinor('bp', 'pv')}, NULL, NULL, NULL, NULL, NULL
  FROM bill_payments bp JOIN shifts s ON s.shift_id = bp.shift_id JOIN payment_verifications pv ON pv.payment_id = bp.payment_id
 WHERE bp.removed_at IS NULL AND pv.outcome = 'not_received' AND (${DAY_SHIFT}
   -- ⚠️ 05 v1.0.72 QA14-10: an EARLIER day session's payment marked Not received after the previous day close (between
   -- days, or during this day) — its own day report was closed (frozen), so this day's carries it
   OR (@opened_at IS NOT NULL AND ${EARLIER_SHIFT}
       AND pv.at > COALESCE((SELECT MAX(pz.issued_at) FROM z_reports pz WHERE pz.issued_at <= @opened_at), 0)
       -- ⚠️ 12r v0.10 DP-12b: a changed choice (cashier, rider, restaurant) is not a new loss: that day's report has it
       AND NOT (pv.charge IS NOT NULL AND EXISTS (SELECT 1 FROM events e WHERE e.stream_type = 'bill' AND e.stream_id = bp.bill_id AND e.event_type = 'PaymentVerified'
             AND json_extract(e.payload, '$.payment_id') = bp.payment_id AND json_extract(e.payload, '$.outcome') = 'not_received'
             AND e.recorded_at <= (SELECT MAX(pz.issued_at) FROM z_reports pz WHERE pz.issued_at <= @opened_at)))))`;
interface DeskDayRow {
  src: 'unv' | 'pos' | 'set' | 'nrc';
  a: string | null;
  b: string | null;
  c: string | null;
  n: number;
  d: 'unverified' | 'flagged' | null;
  /** ⚠️ 05 v1.0.65 QA10-6: an earlier day's payment — its business date */
  e?: string | null;
  /** ⚠️ 05 v1.0.68 QA11-8: that earlier day's DR number; ⚠️ v1.0.117 CT-1: 'set' — the POS total at that time */
  f?: number | null;
  /** ⚠️ 12 v1.6 R3-28: 'pos' / 'set' — the sales line */
  g?: number | null;
  /** ⚠️ 12 v1.6 R3-28: 'pos' / 'set' — the refunds line */
  h?: number | null;
}

/** DB-4 / ⚠️ 05 v1.0.50 S1 (`card_methods`) / S5 (+ `not_received`, src 'nrc'): the X / Z blocks of one day session. 1 statement. */
export function deskReport(
  db: Database.Database,
  config: BranchConfig,
  d: CardDay,
): { unverified: ReportUnverified; card_methods: ReportCardMethod[]; not_received: ReportNotReceived } {
  const settings = hubBilling(config).settings;
  const rows = db.prepare(DESK_DAY).all(cardParams(settings, d)) as DeskDayRow[]; // 1
  const modeName = new Map(settings.payment_modes.map((m) => [m.mode_id, m.name]));
  const entries = rows
    .filter((r) => r.src === 'unv')
    .map((r) => ({ payment_id: r.a!, mode_name: modeName.get(r.b!) ?? r.b!, amount_minor: r.n, taken_by_staff_id: r.c!, state: r.d === 'flagged' ? ('flagged' as const) : ('unverified' as const), ...(r.e == null ? {} : { from_business_date: r.e }), ...(r.e == null || r.f == null ? {} : { from_z_no: r.f }) }))
    .sort((x, y) => (x.payment_id < y.payment_id ? -1 : x.payment_id > y.payment_id ? 1 : 0));
  return {
    unverified: { count: entries.length, amount_minor: entries.reduce((s, e) => s + e.amount_minor, 0), entries },
    card_methods: cardMethodLines(settings, rows).map(({ mode_id, name, pos_total_minor, typed_total_minor, difference_minor, flagged }) => ({ mode_id, name, pos_total_minor, typed_total_minor, difference_minor, flagged })),
    // ⚠️ 05 v1.0.68 QA11-5 (R11-5): + who marked them ("marked by Imran" — a mark is the manager's own act, never a request)
    // (`marked_by` only when a payment is marked: additive, an empty day keeps `{ count: 0, amount_minor: 0 }`)
    not_received: ((nrc) => {
      const marked_by = [...new Set(nrc.flatMap((r) => (r.c === null ? [] : [r.c])))].sort();
      // ⚠️ 12r v0.10 DP-12 (05 v1.0.116 row B-1 (f)): one line per choice, once a payment made at the door is among them; every other
      // payment not received is its cashier's
      const by_charge = (['cashier', 'rider', 'restaurant'] as const).flatMap((charge) => {
        const of = nrc.filter((r) => (r.b ?? 'cashier') === charge);
        return of.length === 0 ? [] : [{ charge, count: of.length, amount_minor: of.reduce((a, r) => a + r.n, 0) }];
      });
      return {
        count: nrc.length,
        amount_minor: nrc.reduce((a, r) => a + r.n, 0),
        ...(marked_by.length === 0 ? {} : { marked_by }),
        ...(nrc.some((r) => r.b !== null) ? { by_charge } : {}),
      };
    })(rows.filter((r) => r.src === 'nrc')),
  };
}

/**
 * ⚠️ 05 v1.0.50 S1: every active card method, and any card method with payments or a typed total, in the settings'
 * order (sort_order, then id); "Not entered" = typed total null.
 */
function cardMethodLines(settings: BillingSettings, rows: readonly DeskDayRow[]): CardSettlementRow[] {
  const posRows = rows.filter((r) => r.src === 'pos' && r.a !== null);
  const setRows = rows.filter((r) => r.src === 'set');
  const pos = new Map(posRows.map((r) => [r.a!, r.n]));
  const typed = new Map(setRows.map((r) => [r.a!, r.n]));
  const posThen = new Map(setRows.map((r) => [r.a!, r.f ?? 0]));
  const posLines = new Map(posRows.map((r) => [r.a!, { sales: r.g ?? 0, refunds: r.h ?? 0 }]));
  const typedLines = new Map(setRows.map((r) => [r.a!, { sales: r.g ?? 0, refunds: r.h ?? 0 }]));
  return settings.payment_modes
    .filter((m) => m.kind === 'card' && (m.is_active || pos.has(m.mode_id) || typed.has(m.mode_id)))
    .sort((a, b) => a.sort_order - b.sort_order || (a.mode_id < b.mode_id ? -1 : a.mode_id > b.mode_id ? 1 : 0))
    .map((m) => {
      const pos_total_minor = pos.get(m.mode_id) ?? 0;
      const typed_total_minor = typed.get(m.mode_id) ?? null;
      const difference_minor = typed_total_minor === null ? null : typed_total_minor - pos_total_minor;
      const pl = posLines.get(m.mode_id) ?? { sales: 0, refunds: 0 };
      const tl = typedLines.get(m.mode_id) ?? null;
      return {
        mode_id: m.mode_id,
        name: m.name,
        pos_total_minor,
        typed_total_minor,
        difference_minor,
        flagged: difference_minor !== null && difference_minor !== 0,
        // ⚠️ 12 v1.6 R3-28 note (additive, the card-settlement read only): the slip's two lines, POS and typed
        pos_sales_minor: pl.sales,
        pos_refunds_minor: pl.refunds,
        typed_sales_minor: tl === null ? null : tl.sales,
        typed_refunds_minor: tl === null ? null : tl.refunds,
        ...(typed_total_minor !== null && changedSinceTyped(posThen.get(m.mode_id) ?? 0, typed_total_minor, pos_total_minor) ? { changed_since_typed: true as const } : {}),
      };
    });
}

export const CardSettlementQuery = z.object({ business_date: BusinessDate.optional() }).strict();

/**
 * ⚠️ 05 v1.0.50 S1: a card-settlement read row — one card method's day (the Z's `card_methods` row); ⚠️ 12 v1.6 R3-28
 * note: + the slip's two lines (additive): POS sales / refunds (≥ 0) and the typed sales / refunds (null = Not entered).
 */
export type CardSettlementRow = ReportCardMethod & { pos_sales_minor: number; pos_refunds_minor: number; typed_sales_minor: number | null; typed_refunds_minor: number | null; /** ⚠️ 05 v1.0.117 CT-1: only when the total must be typed again */ changed_since_typed?: true };

/** ⚠️ 05 v1.0.50 S1 `GET /queries/card-settlement`: per card method; `close-shift-for-others` (allowed). 1 statement (0 when refused). */
export function cardSettlement(ctx: QueryCtx, q: z.infer<typeof CardSettlementQuery>): CardSettlementRow[] {
  const staffId = ctx.session?.staff_id ?? null;
  if (!isManager(ctx.directory, staffId)) throw new DomainError('PERMISSION_DENIED', { permission: 'close-shift-for-others' });
  const open = ctx.state.business_day;
  const day = q.business_date ?? open?.business_date ?? null;
  if (day === null || ctx.branchConfig === null) return [];
  // the day close asks for the typed totals only while the branch setting is on (absent = on); the X / Z still list them
  if (!(hubBilling(ctx.branchConfig).settings.card_check_at_day_close ?? CARD_CHECK_AT_DAY_CLOSE_DEFAULT)) return [];
  const opened_at = open !== null && open.business_date === day ? open.opened_at : null;
  // ⚠️ 05 v1.0.80 QA19-31: a method with no card money today (Rs 0) and nothing typed is not asked
  // ⚠️ 12 v1.6 R3-28: the same one statement as the X / Z (deskReport), read with the slip's two lines
  const rows = ctx.db.prepare(DESK_DAY).all(cardParams(hubBilling(ctx.branchConfig).settings, { day, opened_at })) as DeskDayRow[]; // 1
  return cardMethodLines(hubBilling(ctx.branchConfig).settings, rows).filter((r) => r.pos_total_minor !== 0 || r.typed_total_minor !== null);
}

// ------------------------------------------------------------------------------------------------ registration

export function registerDeskMoneyQueries(app: FastifyInstance): void {
  const registry = queryRegistry(app);
  registry.register(
    defineQuery({
      resource: 'payment-modes',
      sessionKind: 'device',
      session: 'required',
      querySchema: z.object({}).strict(),
      handle(ctx) {
        requireTakePayment(ctx.directory, ctx.session?.staff_id ?? null);
        if (ctx.branchConfig === null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');
        return { data: paymentModes(ctx.branchConfig) };
      },
    }),
  );
  registry.register(defineQuery({ resource: 'to-verify', sessionKind: 'device', session: 'required', querySchema: ToVerifyQuery, handle: (ctx, q) => toVerify(ctx, q) }));
  registry.register(
    defineQuery({ resource: 'card-settlement', sessionKind: 'device', session: 'required', querySchema: CardSettlementQuery, handle: (ctx, q) => ({ data: cardSettlement(ctx, q) }) }),
  );
}

