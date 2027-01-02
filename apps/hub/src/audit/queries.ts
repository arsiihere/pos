import { carriedSql } from '../kds/token-date.js';
import { AUDIT_ACTIONS, DomainError, SUPPLIER_PAYMENT_CATEGORY, SUPPLIER_PAYMENT_NAME, lineShareOf, type AuditMethod, type LineShare } from '@pos/domain';
import type { BranchConfig } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { BILL_IDENTIFIER_JSON, billIdentifierOf, seatingTablesGone, tableNamesOf } from '../billing/bill-identifier.js';
import { REMOVALS_AFTER_CHECK } from '../billing/check-printed.js';
import { hubBilling } from '../billing/defaults.js';
import type { BillOrderType } from '../billing/commands/ensure-bill.js';
import { deskIdentifier } from '../billing/queries/open-bills.js';
import { requestNoteKey } from '../billing/queries/request-note.js';
import { riderAppOn } from '../delivery/rider-app.js';
import { defineQuery, queryRegistry, type QueryCtx } from '../queries/registry.js';

// 04 §6.5 `GET /queries/audit-log` and §6.5b `GET /queries/audit-staff` over the `audit` projection (a2) and
// `staff_names` (00 row H-1, upserted by every directory apply). Both need `view-audit-log` (scope `branch`), checked in
// the handler with ctx.directory.resolve (queries carry no permission field). Names are joined at read (OQ-E): a leaver
// keeps the last name a directory apply saw.
//
// audit-log, 1 statement: a plain UNION ALL of index-ordered branches with ONE outer ORDER BY recorded_at DESC, seq DESC
// LIMIT :limit + 1. Every branch's WHERE carries the range, its staff / action predicate and the row-value cursor
// predicate (recorded_at, seq) < (:r, :s), so SQLite plans MERGE (UNION ALL) over the ordered index scans and stops at
// the limit: no temp sort in any shape (test 52, EXPLAIN QUERY PLAN). Branches: one without filters
// (audit_entries_time); one per action (audit_entries_action); with staff_id an actor branch (audit_entries_actor) and an
// approver branch (audit_entries_appr, `actor_staff_id IS NOT approver_staff_id`, so a row whose actor is its approver
// is listed once and the cursor key stays unique); staff_id and k actions → 2k branches.
// ⚠️ 05 v1.0.47 QA-12 (F17, additive): every entry carries `device_name` (the `devices` row of its device_id, joined
// by primary key in each branch; null for 'hub' or an unknown device) and `bill_identifier` (a bill subject's
// identifier in the DB-40 form, billing/bill-identifier.ts; null for every other subject). The identifiers of the
// page's bill subjects are ONE more statement, run only when the page has one (≤ 2 statements, never per row).
// ⚠️ 05 v1.0.48 QB-10 (R2-13): an approved act's row carries the REQUESTING device (`device_id` / `device_name` of the
// request's raised device), one more statement only when the page has one (≤ 3).

const DAY_MS = 86_400_000;
export const AUDIT_LOG_MAX_RANGE_MS = 31 * DAY_MS;

const issue = (path: string, message: string) => ({ path: [path], message });

/** §6.5 query string. `action` is a comma list ⊆ AUDIT_ACTIONS without repeats (C6 style). */
export const AuditLogQuery = z
  .object({
    // digits only: an empty or signed value is a 400, never coerced to 0
    from: z.string().regex(/^\d+$/).transform(Number),
    to: z.string().regex(/^\d+$/).transform(Number),
    staff_id: z.string().min(1).optional(),
    action: z.string().min(1).optional(),
    cursor: z.string().optional(),
    limit: z.coerce.number().int().optional(),
  })
  .superRefine((q, rc) => {
    if (q.from >= q.to) rc.addIssue({ code: 'custom', ...issue('to', 'to must be after from') });
    else if (q.to - q.from > AUDIT_LOG_MAX_RANGE_MS) rc.addIssue({ code: 'custom', ...issue('to', 'range is at most 31 days') });
    if (q.action === undefined) return;
    const list = q.action.split(',');
    const known: readonly string[] = AUDIT_ACTIONS;
    list.forEach((a) => {
      if (!known.includes(a)) rc.addIssue({ code: 'custom', ...issue('action', `unknown action ${a.slice(0, 40)}`) });
    });
    if (new Set(list).size !== list.length) rc.addIssue({ code: 'custom', ...issue('action', 'action repeated') });
  });
type AuditLogQuery = z.infer<typeof AuditLogQuery>;

/** The statement's shape: which branches it unions. */
export interface AuditLogShape {
  staff: boolean;
  actions: number;
}

const COLUMNS = `e.seq, e.event_id, e.recorded_at, e.action, e.actor_staff_id, e.approver_staff_id, e.method, e.device_id,
  e.subject_type, e.subject_id, e.order_id, e.table_code, e.table_id, e.reason, e.outcome, e.amount_minor, e.detail_json,
  an.display_name AS actor_name, pn.display_name AS approver_name, dv.device_name AS device_name`;
const NAMES = `LEFT JOIN staff_names an ON an.staff_id = e.actor_staff_id
  LEFT JOIN staff_names pn ON pn.staff_id = e.approver_staff_id
  LEFT JOIN devices dv ON dv.device_id = e.device_id`;

/**
 * ⚠️ 05 v1.0.48 QB-10 (R2-13): the REQUESTING device of the page's approved acts — the act's event is written by the
 * answer, on the approver's device; the row shows where it was asked: the request's raised device (`alerts`, by primary
 * key; after alert retention the request's own AlertRaised on its subject's stream, events_stream) with its name.
 * 1 statement, only when the page holds an approved act (a row with an approver and a `detail.alert_id`).
 */
const RAISED_DEVICES = `SELECT x.alert_id, x.device_id, (SELECT d.device_name FROM devices d WHERE d.device_id = x.device_id) AS device_name
  FROM (SELECT json_extract(j.value, '$.a') AS alert_id,
               COALESCE((SELECT al.raised_device_id FROM alerts al WHERE al.alert_id = json_extract(j.value, '$.a')),
                        (SELECT ev.device_id FROM events ev WHERE ev.stream_type = json_extract(j.value, '$.t') AND ev.stream_id = json_extract(j.value, '$.s')
                            AND ev.event_type = 'AlertRaised' AND json_extract(ev.payload, '$.alert_id') = json_extract(j.value, '$.a') LIMIT 1)) AS device_id
          FROM json_each(@rows) j) x
 WHERE x.device_id IS NOT NULL`;

/** ⚠️ 05 v1.0.47 QA-12: the identifier facts of the page's bill subjects (1 statement, by primary key). */
/** ⚠️ 05 v1.0.61 QA8-3 (R8-3): the notes of the page's explained differences (hub-only bill_texts, H3-5), 1 statement */
// ⚠️ 05 v1.0.62 QA9-3 (R9-3): a signed-off difference's facts — the shift's difference and its latest explanation (the
// reason code and the note's id, from the explained row of the same shift; index audit_entries_action)
const SIGNOFF_DIFFS = `SELECT j.value AS shift_id, s.variance_minor, s.counted_at, x.reason AS reason_code, json_extract(x.detail_json, '$.note_id') AS note_id
  FROM json_each(@ids) j JOIN shifts s ON s.shift_id = j.value
  LEFT JOIN audit_entries x ON x.seq = (SELECT MAX(a.seq) FROM audit_entries a WHERE a.action = 'shift_difference_explained' AND a.subject_type = 'shift' AND a.subject_id = j.value)`;
// ⚠️ 05 v1.0.68 QA11-4 (R11-4): a Not received mark's payment shift close time (After close = marked after it)
// ⚠️ 12r v0.12 DP-12 (QA R-35): + the two who may carry it, and the seq of the answer that stands (none once the payment was removed)
const NOT_RECEIVED_FACTS = `SELECT j.value AS payment_id, s.closed_at, bp.taken_by_staff_id,
    -- who carries it is the rider of the settle that booked it, not who tapped it; the settle still names a removed payment
    COALESCE((SELECT rs.rider_staff_id FROM delivery_bills db JOIN delivery_keys k ON k.bill_key = db.bill_key
       JOIN delivery_settled_orders so ON so.root_order_id = k.root_order_id JOIN rider_settlements rs ON rs.settlement_id = so.settlement_id
      WHERE db.bill_id = bp.bill_id AND so.payment_id = bp.payment_id LIMIT 1), dp.rider_staff_id) AS rider_staff_id,
    CASE WHEN bp.removed_at IS NULL THEN (SELECT MAX(ev.seq) FROM events ev WHERE ev.stream_type = 'bill' AND ev.stream_id = bp.bill_id
       AND ev.event_type = 'PaymentVerified' AND json_extract(ev.payload, '$.payment_id') = bp.payment_id) END AS last_seq
  FROM json_each(@ids) j JOIN bill_payments bp ON bp.payment_id = j.value JOIN shifts s ON s.shift_id = bp.shift_id
  LEFT JOIN delivery_door_payments dp ON dp.payment_id = bp.payment_id`;
interface NotReceivedFacts {
  payment_id: string;
  closed_at: number | null;
  taken_by_staff_id: string;
  rider_staff_id: string | null;
  last_seq: number | null;
}
// ⚠️ 12r v0.12 DP-12 (QA R-35): what a lifted charge was (its row stores what he had repaid), one statement when the page has one
const LIFTED_CHARGES = `SELECT r.receivable_id, r.amount_minor FROM json_each(@ids) j JOIN rider_receivables r ON r.receivable_id = j.value`;
// ⚠️ 05 v1.0.81 QA21-9 (MINOR; QA19-7 leftover): a void / removal row names its item and its value — the order line's
// name, and for a removal (no amount stored) its share of the line: the line's removed value when this row removed all
// of it, else the units' share of the line's refundable value. One statement when the page has one.
// ⚠️ 05 v1.0.94 D7G-1: + `sale_unit` / `quantity` (a weighed line's weight) — the same statement
const ITEM_FACTS = `SELECT ol.order_item_id, ol.name, ol.units, ol.removed_units, ol.removed_minor, ol.refundable_minor, ol.sale_unit, ol.quantity
  FROM json_each(@ids) j JOIN order_lines ol ON ol.order_item_id = j.value`;
// ⚠️ 05 v1.0.91 QA26-9: a return row's receipt split plan (one share of a split line, `lineShareOf`), one statement
// when the page has a return row
const RETURN_PLANS = `SELECT i.invoice_id, s.plan_json
  FROM json_each(@ids) j JOIN invoices i ON i.invoice_id = j.value JOIN bill_splits s ON s.bill_id = i.bill_id AND s.split_no = i.split_no`;
/** ⚠️ 05 v1.0.81 QA21-9: the rows that name their line's item (`item_name`, additive) */
interface LineFacts {
  order_item_id: string;
  name: string;
  units: number;
  removed_units: number;
  removed_minor: number;
  refundable_minor: number;
  sale_unit: string | null;
  quantity: number | null;
}
const ITEM_ACTIONS: ReadonlySet<string> = new Set(['item_voided', 'item_removed', 'item_moved_to_stock', 'line_comped', 'comp_removed']);
// ⚠️ 05 v1.0.84 QA22-11 (NIT): an unpaid hand-over row (subject: the order) names its token ("Token 3"), never "—" —
// the order's own identifier facts, one statement when the page has one (by primary key)
const ORDER_FACTS = `SELECT o.order_id, o.order_type, o.token, o.car_number, o.car_type, o.business_date, ${carriedSql('o')} AS carried
  FROM json_each(@ids) j JOIN orders o ON o.order_id = j.value`;
/** ⚠️ 05 v1.0.84 QA22-11: the rows that name their order's bill identifier (`bill_identifier`, additive) */
// ⚠️ 05 v1.0.94 D7G-2: + a removal (the token of a Removed after check bill row)
const ORDER_ID_ACTIONS: ReadonlySet<string> = new Set(['unpaid_handover_requested', 'unpaid_handover_answered', 'unpaid_handover_approved', 'item_removed', 'item_taken_back']);
// ⚠️ 12r (04 v1.0.18, row U-2): the rider app's own rows always name their order and their rider, a settle its rider; the
// older delivery rows do so only with the rider app on (12r v0.12 SW-3): off, the log is `main`'s
const DOOR_ORDER_ACTIONS: ReadonlySet<string> = new Set([
  'delivery_came_back_corrected', 'delivery_bag_checked', 'door_payment_recorded', 'door_payment_returned', 'door_payment_resolved', 'door_payment_charged_to_rider', 'door_payment_charge_lifted',
]);
const APP_ORDER_ACTIONS: ReadonlySet<string> = new Set(['delivery_marked_by_desk', 'delivery_came_back', 'delivery_address_changed', 'delivery_charge_set', 'delivery_pay_plan_changed', 'rider_slip_reprinted']);
/** the rows about a rider name him in `advance_staff_name`: the subject, or a short's `rider_staff_id` */
const DOOR_RIDER_ACTIONS: ReadonlySet<string> = new Set(['rider_settled', 'door_payment_returned', 'door_payment_charged_to_rider', 'door_payment_charge_lifted']); // DP-12 (QA R-35)
const APP_RIDER_ACTIONS: ReadonlySet<string> = new Set(['rider_marked_in', 'rider_marked_out', 'rider_short_repaid', 'rider_short_written_off']);
const namesOrder = (action: string): boolean => ORDER_ID_ACTIONS.has(action) || DOOR_ORDER_ACTIONS.has(action) || (APP_ORDER_ACTIONS.has(action) && riderAppOn());
const namesRider = (action: string): boolean => DOOR_RIDER_ACTIONS.has(action) || (APP_RIDER_ACTIONS.has(action) && riderAppOn());
// 24 v0.3 T-11: the dishes of the page's take-backs, one statement when the page has one. Units: what was left of the row
// at that moment (the voids and removals before it), so a later one does not rewrite the log; a leaver keeps the last name.
const TAKEN_BACK = `SELECT json_extract(j.value, '$.s') AS seq, ol.name, ol.sale_unit, ol.quantity, json_extract(j.value, '$.at') AS given_at,
         (SELECT n.display_name FROM staff_names n WHERE n.staff_id = json_extract(j.value, '$.to')) AS given_to,
         ol.units - COALESCE((SELECT SUM(COALESCE(json_extract(ev.payload, '$.units'), ol.units)) FROM events ev
            WHERE ev.stream_type = 'order' AND ev.stream_id = json_extract(j.value, '$.o') AND ev.seq < json_extract(j.value, '$.s')
              AND ev.event_type IN ('ItemVoided', 'ItemRemoved') AND json_extract(ev.payload, '$.order_item_id') = ol.order_item_id), 0) AS units
    FROM json_each(@rows) j JOIN order_lines ol ON ol.order_item_id = json_extract(j.value, '$.id') ORDER BY j.key`;
interface TakenBackDish {
  name: string;
  units: number;
  sale_unit: string | null;
  quantity: number | null;
  given_at: number;
  given_to: string | null;
}
const NOTE_TEXTS = `SELECT t.subject_id AS note_id, t.text FROM json_each(@ids) j JOIN bill_texts t ON t.subject_id = j.value AND t.field = 'note'`;
// ⚠️ 05 v1.0.88 QA23-8: the asked rows' alerts (kind and values: which note belongs to the ask)
const ASKED_VALUES = `SELECT a.alert_id, a.kind, a.values_json FROM json_each(@ids) j JOIN alerts a ON a.alert_id = j.value`;
const ASKED_ACTIONS: ReadonlySet<string> = new Set(['money_request_raised', 'discount_requested']);
const BILL_FACTS = `SELECT j.value AS bill_id, ${BILL_IDENTIFIER_JSON('j.value')} AS facts FROM json_each(@ids) j`;
// The upper end is the row-value cursor; with no cursor it is (to, 0), which equals recorded_at < to because event seq starts at 1.
const RANGE = `e.recorded_at >= @from AND (e.recorded_at, e.seq) < (@r, @s)`;

/** §6.5: the one statement for a shape (exported for test 52's EXPLAIN QUERY PLAN). */
export function auditLogSql(shape: AuditLogShape): string {
  const actionTerms = shape.actions === 0 ? [null] : Array.from({ length: shape.actions }, (_, i) => `e.action = @a${i}`);
  const branch = (who: string | null, action: string | null) =>
    `SELECT ${COLUMNS} FROM audit_entries e ${NAMES} WHERE ${[who, action, RANGE].filter((t) => t !== null).join(' AND ')}`;
  const branches: string[] = [];
  for (const action of actionTerms) {
    if (!shape.staff) branches.push(branch(null, action));
    else {
      branches.push(branch('e.actor_staff_id = @staff', action));
      branches.push(branch('e.approver_staff_id = @staff AND e.actor_staff_id IS NOT e.approver_staff_id', action));
    }
  }
  return `${branches.join('\nUNION ALL\n')}\nORDER BY recorded_at DESC, seq DESC LIMIT @limit`;
}

// ------------------------------------------------------------------------------------------- cursor (G-5)

/** Copied from 01d alerts-inbox (G-5): base64url JSON, Zod-checked; the last row's (recorded_at, seq). */
const CursorSchema = z.object({ r: z.number().int(), s: z.number().int() }).strict();

function encodeCursor(row: { recorded_at: number; seq: number }): string {
  return Buffer.from(JSON.stringify({ r: row.recorded_at, s: row.seq })).toString('base64url');
}

function decodeCursor(cursor: string | null): { r: number; s: number } | null {
  if (cursor === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    parsed = null;
  }
  const result = CursorSchema.safeParse(parsed);
  if (!result.success) throw new DomainError('VALIDATION_FAILED', { issues: [{ path: 'cursor', message: 'cursor is not valid' }] });
  return result.data;
}

// ------------------------------------------------------------------------------------------- handlers

function requireViewAuditLog(ctx: QueryCtx): void {
  const staffId = ctx.session?.staff_id ?? null;
  const grant = staffId === null ? 'not_granted' : ctx.directory.resolve(staffId, 'view-audit-log').grant;
  if (grant !== 'allowed') throw new DomainError('PERMISSION_DENIED', { permission: 'view-audit-log', grant });
}

interface Row {
  seq: number;
  event_id: string;
  recorded_at: number;
  action: string;
  actor_staff_id: string | null;
  approver_staff_id: string | null;
  method: AuditMethod | null;
  device_id: string;
  subject_type: string;
  subject_id: string;
  order_id: string | null;
  table_code: string | null;
  table_id: string | null;
  reason: string | null;
  outcome: string | null;
  amount_minor: number | null;
  detail_json: string;
  actor_name: string | null;
  approver_name: string | null;
  /** ⚠️ 05 v1.0.47 QA-12 */
  device_name: string | null;
}

/** ⚠️ 05 v1.0.48 QB-10: the 05 money acts (bill and shift subjects). */
const REQUESTED_SUBJECTS: ReadonlySet<string> = new Set(['bill', 'shift']);
/**
 * ⚠️ 05 v1.0.50 QD-12 (F17 / R2-13 regression; was "04's void / comp rows keep the event's device"): 04's approved
 * money acts on an order — a void, a comp, a void's move to stock — show the requesting device too. The answer row
 * itself (`void_answered`, …) keeps the answering device.
 */
// ⚠️ 05 v1.0.79 QA18-10: + a comp removal (05's RemoveComp, approved on the manager's phone) — the row names Counter 1
// where it was asked, never "Imran phone"
const REQUESTED_ORDER_ACTIONS: ReadonlySet<string> = new Set(['item_voided', 'line_comped', 'item_moved_to_stock', 'comp_removed', 'item_taken_back']);

function isRequestedAct(row: Pick<Row, 'approver_staff_id' | 'subject_type' | 'action'>): boolean {
  if (row.approver_staff_id === null) return false;
  return REQUESTED_SUBJECTS.has(row.subject_type) || (row.subject_type === 'order' && REQUESTED_ORDER_ACTIONS.has(row.action));
}

/** ⚠️ 05 v1.0.48 QB-10: an approved act's row shows the device the request was raised on (else the row's own). */
function requestingDevice(row: Row, raisedOn: ReadonlyMap<string, { device_id: string; device_name: string | null }>): Partial<Pick<Row, 'device_id' | 'device_name'>> {
  if (!isRequestedAct(row)) return {};
  const alert_id = (JSON.parse(row.detail_json) as { alert_id?: unknown }).alert_id;
  const raised = typeof alert_id === 'string' ? raisedOn.get(alert_id) : undefined;
  return raised === undefined ? {} : { device_id: raised.device_id, device_name: raised.device_name };
}

/** The table's config name; an archived table falls back to the stored table_code, then the id (comp-line `tableCode`). */
function tableName(config: BranchConfig | null, row: Row): string | null {
  if (row.table_id !== null) {
    for (const floor of config?.floors ?? []) {
      const table = floor.tables.find((t) => t.table_id === row.table_id);
      if (table !== undefined) return table.name;
    }
  }
  return row.table_code ?? row.table_id;
}

function auditLog(ctx: QueryCtx, q: AuditLogQuery): { data: unknown; meta: unknown } {
  requireViewAuditLog(ctx);
  const actions = q.action === undefined ? [] : q.action.split(',');
  const cursor = decodeCursor(ctx.page.cursor);
  const params: Record<string, string | number> = {
    from: q.from,
    // The row-value cursor is the range's upper end in every branch (index range, §6.5). No cursor, or one past `to`:
    // (to, 0), which equals recorded_at < to because event seq starts at 1.
    ...(cursor !== null && cursor.r < q.to ? { r: cursor.r, s: cursor.s } : { r: q.to, s: 0 }),
    limit: ctx.page.limit + 1,
  };
  if (q.staff_id !== undefined) params.staff = q.staff_id;
  actions.forEach((a, i) => (params[`a${i}`] = a));
  const rows = ctx.db.prepare(auditLogSql({ staff: q.staff_id !== undefined, actions: actions.length })).all(params) as Row[];
  const more = rows.length > ctx.page.limit;
  const page = more ? rows.slice(0, ctx.page.limit) : rows;
  // ⚠️ 05 v1.0.47 QA-12: the page's bill subjects' identifiers, one statement when there is one
  const billIds = [...new Set(page.filter((row) => row.subject_type === 'bill').map((row) => row.subject_id))];
  const facts =
    billIds.length === 0
      ? new Map<string, string | null>()
      : new Map((ctx.db.prepare(BILL_FACTS).all({ ids: JSON.stringify(billIds) }) as Array<{ bill_id: string; facts: string | null }>).map((r) => [r.bill_id, r.facts]));
  // ⚠️ 05 v1.0.48 QB-10 (R2-13): the approved acts' requesting device, one statement when the page has one
  const approvedRows = page.flatMap((row) => {
    if (!isRequestedAct(row)) return [];
    const alert_id = (JSON.parse(row.detail_json) as { alert_id?: unknown }).alert_id;
    return typeof alert_id === 'string' ? [{ a: alert_id, t: row.subject_type, s: row.subject_id }] : [];
  });
  const raisedOn =
    approvedRows.length === 0
      ? new Map<string, { device_id: string; device_name: string | null }>()
      : new Map((ctx.db.prepare(RAISED_DEVICES).all({ rows: JSON.stringify(approvedRows) }) as Array<{ alert_id: string; device_id: string; device_name: string | null }>).map((r) => [r.alert_id, r]));
  const nameOf = tableNamesOf(ctx.branchConfig);
  // ⚠️ 05 v1.0.50 QD-13 (R3-29): a payment row names its method — the mode's name from the branch config in memory
  // (0 statements; a mode no longer configured shows its id)
  const modeNames = new Map((ctx.branchConfig === null ? [] : hubBilling(ctx.branchConfig).settings.payment_modes).map((m) => [m.mode_id, m.name] as const));
  // ⚠️ 05 v1.0.81 QA21-31: a petty cash row names its category (the reason picked at the drawer; 0 statements)
  const categoryNames = new Map((ctx.branchConfig === null ? [] : hubBilling(ctx.branchConfig).settings.petty_categories).map((c) => [c.category_id, c.name] as const));
  const categoryOf = (row: Row): string | null => {
    if (row.action !== 'petty_cash') return null;
    const id = (JSON.parse(row.detail_json) as { category_id?: unknown }).category_id;
    return typeof id === 'string' ? (categoryNames.get(id) ?? (id === SUPPLIER_PAYMENT_CATEGORY ? SUPPLIER_PAYMENT_NAME : id)) : null;
  };
  const modeOf = (row: Row): string | null => {
    if (row.subject_type !== 'bill') return null;
    const mode_id = (JSON.parse(row.detail_json) as { mode_id?: unknown }).mode_id;
    return typeof mode_id === 'string' ? (modeNames.get(mode_id) ?? mode_id) : null;
  };
  // ⚠️ 05 v1.0.50 QD-13 (R3-21): a petty advance row names its recipient (the directory in memory, 0 statements)
  const advanceOf = (row: Row): string | null => {
    if (row.action !== 'petty_cash' && !namesRider(row.action)) return null;
    const detail = JSON.parse(row.detail_json) as { advance_staff_id?: unknown; rider_staff_id?: unknown };
    const id = row.action === 'petty_cash' ? detail.advance_staff_id : row.subject_type === 'staff' ? row.subject_id : detail.rider_staff_id;
    return typeof id === 'string' ? (ctx.directory.get(id)?.display_name ?? null) : null;
  };
  // ⚠️ 05 v1.0.61 QA8-3 (R8-3): "Difference explained · Don't know · <note>" — the typed note of an explained
  // difference, one statement when the page has one (was lost: the row said only "unknown")
  // ⚠️ 05 v1.0.86 QA23-8: EVERY row whose stored detail names a note (a return, a discount, a service-charge removal,
  // a reopen, a comp removal, a waiver, petty cash, …) — was the two kinds above only, so "Other · Guest left" read "Other"
  // ⚠️ 05 v1.0.88 QA23-8 (rest): a request's "asked" row (Money request asked, Discount asked) names the note typed with
  // the ask — its alert's values through requestNoteKey, the approver's dialog's own rule; one statement when the page has one
  const askedAlerts = [...new Set(page.flatMap((row) => (ASKED_ACTIONS.has(row.action) ? [(JSON.parse(row.detail_json) as { alert_id?: unknown }).alert_id] : [])).filter((x): x is string => typeof x === 'string'))];
  const askedNotes =
    askedAlerts.length === 0
      ? new Map<string, string>()
      : new Map(
          (ctx.db.prepare(ASKED_VALUES).all({ ids: JSON.stringify(askedAlerts) }) as Array<{ alert_id: string; kind: string; values_json: string }>).flatMap((r) => {
            const key = requestNoteKey(r.kind, JSON.parse(r.values_json) as Record<string, unknown>);
            return key === null ? [] : [[r.alert_id, key] as const];
          }),
        );
  const noteIdOf = (row: Row): string | null => {
    const detail = JSON.parse(row.detail_json) as { note_id?: unknown; alert_id?: unknown };
    if (typeof detail.note_id === 'string') return detail.note_id;
    return ASKED_ACTIONS.has(row.action) && typeof detail.alert_id === 'string' ? (askedNotes.get(detail.alert_id) ?? null) : null;
  };
  // ⚠️ 05 v1.0.62 QA9-3 (R9-3): the sign-off rows' differences, one statement when the page has one
  const signedShifts = [...new Set(page.filter((row) => row.action === 'shift_variance_signed_off').map((row) => row.subject_id))];
  const diffs =
    signedShifts.length === 0
      ? new Map<string, { variance_minor: number | null; counted_at: number | null; reason_code: string | null; note_id: string | null }>()
      : new Map((ctx.db.prepare(SIGNOFF_DIFFS).all({ ids: JSON.stringify(signedShifts) }) as Array<{ shift_id: string; variance_minor: number | null; counted_at: number | null; reason_code: string | null; note_id: string | null }>).map((r) => [r.shift_id, r]));
  const noteIds = [...page.map(noteIdOf), ...[...diffs.values()].map((d) => d.note_id)].filter((x): x is string => x !== null);
  const noteTexts =
    noteIds.length === 0 ? new Map<string, string>() : new Map((ctx.db.prepare(NOTE_TEXTS).all({ ids: JSON.stringify(noteIds) }) as Array<{ note_id: string; text: string }>).map((r) => [r.note_id, r.text]));
  // ⚠️ 05 v1.0.68 QA11-4 (R11-4): a Not received mark made after its payment's shift closed is an "After close" row —
  // one statement when the page has one
  const nrPayments = page.flatMap((row) => {
    if (row.action !== 'payment_not_received') return [];
    const id = (JSON.parse(row.detail_json) as { payment_id?: unknown }).payment_id;
    return typeof id === 'string' ? [id] : [];
  });
  const nrFacts =
    nrPayments.length === 0 ? new Map<string, NotReceivedFacts>() : new Map((ctx.db.prepare(NOT_RECEIVED_FACTS).all({ ids: JSON.stringify([...new Set(nrPayments)]) }) as NotReceivedFacts[]).map((r) => [r.payment_id, r]));
  // ⚠️ 12r v0.12 DP-12 (QA R-35): who carries it (a door payment's answer; null on every other row) and whether this answer stands
  const notReceivedOf = (row: Row): { carried_by: { charge: string; name: string | null } | null; stands: boolean | null } => {
    if (row.action !== 'payment_not_received') return { carried_by: null, stands: null };
    const { payment_id, charge } = JSON.parse(row.detail_json) as { payment_id?: unknown; charge?: unknown };
    const f = typeof payment_id === 'string' ? nrFacts.get(payment_id) : undefined;
    const who = charge === 'cashier' ? f?.taken_by_staff_id : charge === 'rider' ? f?.rider_staff_id : null;
    return { carried_by: typeof charge !== 'string' ? null : { charge, name: who == null ? null : (ctx.directory.get(who)?.display_name ?? null) }, stands: f?.last_seq === row.seq };
  };
  const chargeIdOf = (row: Row): string | null => {
    if (row.action !== 'door_payment_charge_lifted') return null;
    const id = (JSON.parse(row.detail_json) as { receivable_id?: unknown }).receivable_id;
    return typeof id === 'string' ? id : null;
  };
  const liftedIds = page.map(chargeIdOf).filter((x): x is string => x !== null);
  const lifted =
    liftedIds.length === 0 ? new Map<string, number>() : new Map((ctx.db.prepare(LIFTED_CHARGES).all({ ids: JSON.stringify(liftedIds) }) as Array<{ receivable_id: string; amount_minor: number }>).map((r) => [r.receivable_id, r.amount_minor]));
  const afterCloseOf = (row: Row): boolean | null => {
    if (row.action !== 'payment_not_received') return null;
    const { payment_id: id, charge } = JSON.parse(row.detail_json) as { payment_id?: unknown; charge?: unknown };
    if (charge !== undefined && charge !== 'cashier') return false; // ⚠️ 12r v0.10 DP-12: a line on her shift only when she carries it
    const closed = typeof id === 'string' ? nrFacts.get(id)?.closed_at : undefined;
    return closed != null && row.recorded_at > closed;
  };
  // ⚠️ 05 v1.0.81 QA21-9: the page's void / removal lines — item name and value (1 statement when the page has one)
  const lineIdOf = (row: Row): string | null => {
    if (!ITEM_ACTIONS.has(row.action)) return null;
    const id = (JSON.parse(row.detail_json) as { order_item_id?: unknown }).order_item_id;
    return typeof id === 'string' ? id : null;
  };
  // ⚠️ 05 v1.0.84 QA22-13: a return row's lines (`detail.lines`) — named in the same statement
  const returnLinesOf = (row: Row): Array<{ order_item_id: string; units: number }> => {
    if (row.action !== 'bill_items_returned') return [];
    const ls = (JSON.parse(row.detail_json) as { lines?: unknown }).lines;
    return Array.isArray(ls) ? ls.filter((l): l is { order_item_id: string; units: number } => typeof l === 'object' && l !== null && typeof (l as { order_item_id?: unknown }).order_item_id === 'string' && typeof (l as { units?: unknown }).units === 'number') : [];
  };
  const lineIds = [...new Set([...page.map(lineIdOf).filter((x): x is string => x !== null), ...page.flatMap((r) => returnLinesOf(r).map((l) => l.order_item_id))])];
  const lines =
    lineIds.length === 0
      ? new Map<string, LineFacts>()
      : new Map((ctx.db.prepare(ITEM_FACTS).all({ ids: JSON.stringify(lineIds) }) as LineFacts[]).map((r) => [r.order_item_id, r]));
  // ⚠️ 05 v1.0.94 D7G-2: the page's removals "after check bill" (REMOVALS_AFTER_CHECK, 07's rule reused; 1 statement when
  // the page has an item_removed row)
  const removals = page.filter((r) => r.action === 'item_removed' && lineIdOf(r) !== null).map((r) => ({ seq: r.seq, id: lineIdOf(r)!, at: r.recorded_at }));
  const afterCheck =
    removals.length === 0
      ? new Map<number, boolean>()
      : new Map((ctx.db.prepare(REMOVALS_AFTER_CHECK).all({ removals: JSON.stringify(removals) }) as Array<{ seq: number; after_check: number }>).map((r) => [r.seq, r.after_check === 1]));
  const returnInvoiceOf = (row: Row): string | null => {
    if (row.action !== 'bill_items_returned') return null;
    const id = (JSON.parse(row.detail_json) as { invoice_id?: unknown }).invoice_id;
    return typeof id === 'string' ? id : null;
  };
  const returnInvoices = [...new Set(page.map(returnInvoiceOf).filter((x): x is string => x !== null))];
  const plans =
    returnInvoices.length === 0
      ? new Map<string, LineShare>()
      : new Map(
          (ctx.db.prepare(RETURN_PLANS).all({ ids: JSON.stringify(returnInvoices) }) as Array<{ invoice_id: string; plan_json: string | null }>).map((r) => [
            r.invoice_id,
            lineShareOf(r.plan_json === null ? null : JSON.parse(r.plan_json)),
          ]),
        );
  const removedValue = (row: Row): number | null => {
    if (row.action !== 'item_removed' || row.amount_minor !== null) return row.amount_minor;
    const l = lines.get(lineIdOf(row) ?? '');
    const units = (JSON.parse(row.detail_json) as { units?: unknown }).units;
    if (l === undefined || typeof units !== 'number' || l.units <= 0) return null;
    return units === l.removed_units ? l.removed_minor : Math.round((l.refundable_minor * units) / l.units);
  };
  // 24 v0.3 T-11: what was taken back, by row
  const takenRows = page.flatMap((row) => {
    if (row.action !== 'item_taken_back') return [];
    const ls = (JSON.parse(row.detail_json) as { lines: Array<{ order_item_id: string; given_at: number; given_to: string | null }> }).lines;
    return ls.map((l) => ({ s: row.seq, o: row.subject_id, id: l.order_item_id, at: l.given_at, to: l.given_to }));
  });
  const takenBack = new Map<number, TakenBackDish[]>();
  if (takenRows.length > 0) {
    for (const { seq, ...dish } of ctx.db.prepare(TAKEN_BACK).all({ rows: JSON.stringify(takenRows) }) as Array<TakenBackDish & { seq: number }>) takenBack.set(seq, [...(takenBack.get(seq) ?? []), dish]);
  }
  const today = ctx.state.business_day?.business_date ?? null;
  // ⚠️ 05 v1.0.84 QA22-11: the page's unpaid hand-over orders — their identifier (1 statement when the page has one)
  const orderIdOf = (row: Row): string | null => (namesOrder(row.action) && row.subject_type === 'order' ? row.subject_id : null);
  const orderIds = [...new Set(page.map(orderIdOf).filter((x): x is string => x !== null))];
  type OrderFacts = { order_id: string; order_type: BillOrderType; token: number | null; car_number: string | null; car_type: string | null; business_date: string; carried?: number };
  const orderFacts = orderIds.length === 0 ? new Map<string, OrderFacts>() : new Map((ctx.db.prepare(ORDER_FACTS).all({ ids: JSON.stringify(orderIds) }) as OrderFacts[]).map((o) => [o.order_id, o]));
  const orderIdentifier = (row: Row): string | null => {
    const o = orderFacts.get(orderIdOf(row) ?? '');
    if (o === undefined || o.order_type === 'dine_in') return null;
    return deskIdentifier({ order_type: o.order_type, table_ids: [], root: o }, nameOf, today) || null;
  };
  // §6.5 AuditEntryView: the row as stored (detail_json included) plus actor_name, approver_name, table_name;
  // ⚠️ 05 v1.0.47 QA-12: + device_name, bill_identifier
  const entries = page.map((row) => ({
    ...row,
    ...requestingDevice(row, raisedOn),
    table_name: tableName(ctx.branchConfig, row),
    // ⚠️ 05 v1.0.80 QA19-30: a cleaned seating's bill → the tables the act recorded (the discount's "T4 + T5"), never "T4"
    bill_identifier:
      row.subject_type !== 'bill'
        ? orderIdentifier(row) // ⚠️ 05 v1.0.84 QA22-11: an unpaid hand-over row's order ("#3"); null on every other row
        : row.table_code !== null && seatingTablesGone(facts.get(row.subject_id) ?? null)
          ? row.table_code
          : billIdentifierOf(facts.get(row.subject_id) ?? null, nameOf, today),
    payment_mode_name: modeOf(row), // ⚠️ 05 v1.0.50 QD-13 (R3-29): additive
    advance_staff_name: advanceOf(row), // ⚠️ 05 v1.0.50 QD-13 (R3-21): additive
    category_name: categoryOf(row), // ⚠️ 05 v1.0.81 QA21-31: additive; null on every other row
    note_text: ((id) => (id === null ? null : (noteTexts.get(id) ?? null)))(noteIdOf(row)), // ⚠️ 05 v1.0.61 QA8-3: additive
    after_close: afterCloseOf(row), // ⚠️ 05 v1.0.68 QA11-4 (R11-4): additive; null on every other row
    // ⚠️ 05 v1.0.81 QA21-9: additive — the line's item on a void / removal / comp row (null on every other row), and a
    // removal's value in `amount_minor` (stored null: ItemRemoved carries units only)
    item_name: ((id) => (id === null ? null : (lines.get(id)?.name ?? null)))(lineIdOf(row)),
    amount_minor: lifted.get(chargeIdOf(row) ?? '') ?? removedValue(row),
    // ⚠️ 12r v0.12 DP-12 (QA R-35): additive; null on every other row
    ...notReceivedOf(row),
    owed_back_minor: chargeIdOf(row) === null ? null : row.amount_minor,
    // ⚠️ 05 v1.0.94 D7G-2: additive — a removal is "Removed after check bill" (true / false on `item_removed`, null on
    // every other row); THE rule `REMOVALS_AFTER_CHECK` (billing/check-printed.ts, 07's ORDER_CHECK_SHOWED_BEFORE reused)
    after_check: row.action === 'item_removed' ? (afterCheck.get(row.seq) ?? false) : null,
    // ⚠️ 05 v1.0.94 D7G-1: additive — the line's sale unit and weight on a line row (null on every other row)
    item_qty: ((l) => (l === undefined ? null : { sale_unit: l.sale_unit, quantity: l.quantity }))(lines.get(lineIdOf(row) ?? '')),
    // ⚠️ 05 v1.0.84 QA22-13: additive — a return row's items by name and units (null on every other row)
    // ⚠️ 05 v1.0.91 QA26-9: + `share` — the receipt's share of each line (equal / amount split), null for a whole line
    return_items:
      row.action === 'bill_items_returned'
        ? returnLinesOf(row).map((l) => ({ name: lines.get(l.order_item_id)?.name ?? null, units: l.units, share: plans.get(returnInvoiceOf(row) ?? '') ?? null, sale_unit: lines.get(l.order_item_id)?.sale_unit ?? null, quantity: lines.get(l.order_item_id)?.quantity ?? null }))
        : null,
    taken_back: row.action === 'item_taken_back' ? (takenBack.get(row.seq) ?? []) : null, // 24 v0.3 T-11: additive; null on every other row
    // ⚠️ 05 v1.0.62 QA9-3 (R9-3): a sign-off names the difference it signed (Extra / Short by the sign, the reason, the
    // note); null on every other row (additive). ⚠️ 05 v1.0.65 QA10-18 (R10-18): + `counted_at`, the count's time (the
    // difference is stamped when it was counted, never at the approval)
    difference: ((d) => (d === undefined ? null : { variance_minor: d.variance_minor, counted_at: d.counted_at, reason_code: d.reason_code, note_text: d.note_id === null ? null : (noteTexts.get(d.note_id) ?? null) }))(
      row.action === 'shift_variance_signed_off' ? diffs.get(row.subject_id) : undefined,
    ),
  }));
  const last = page[page.length - 1];
  return { data: { entries }, meta: { next_cursor: more && last !== undefined ? encodeCursor(last) : null } };
}

/** §6.5b: everyone in staff_names (leavers included), 1 statement; `in_directory` from the directory in memory. */
function auditStaff(ctx: QueryCtx): { data: unknown } {
  requireViewAuditLog(ctx);
  const rows = ctx.db.prepare('SELECT staff_id, display_name FROM staff_names ORDER BY display_name').all() as Array<{ staff_id: string; display_name: string }>;
  return {
    data: {
      staff: rows.map((r) => ({ ...r, in_directory: ctx.directory.get(r.staff_id) !== undefined || ctx.directory.isNoPin(r.staff_id) })),
    },
  };
}

/** §6.6: called by audit/lanes/A1.ts register(). */
export function registerAuditQueries(app: FastifyInstance): void {
  const registry = queryRegistry(app);
  registry.register(
    defineQuery({
      resource: 'audit-log',
      sessionKind: 'device',
      session: 'required',
      querySchema: AuditLogQuery,
      handle: (ctx, q) => auditLog(ctx, q),
    }),
  );
  registry.register(
    defineQuery({
      resource: 'audit-staff',
      sessionKind: 'device',
      session: 'required',
      querySchema: z.object({}),
      handle: (ctx) => auditStaff(ctx),
    }),
  );
}
