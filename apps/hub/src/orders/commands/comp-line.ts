import { rootPlacedAtSql } from '../../kds/token-date.js';
import { CONSUMER_KINDS, DomainError, resolveCompCategory, type CompCategory } from '@pos/domain';
import type { AlertDetails, AlertDisplay, EventDraft, LineCompedPayload } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AlertApplyCtx, AnswerFacts } from '../../alerts/kinds.js';
import { alerts } from '../../alerts/raise.js';
import { defineCommand, type CommandCtx } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { refuseWhileBagWaits } from '../../billing/delivery-locks.js';
import { seatingCode, seatingTableIds, SEATING_TABLES_JSON } from '../../billing/identifier.js';
import { customerIdentifier } from '../../voids/identifier.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import type { LineView } from '../contracts.js';
import { liveUnits, planComp, type CompMeta, type LedgerParent, type LedgerRef } from '../ledger.js';
import { COMP_KIND, staleCompCloses } from '../line-change.js';
import { lineGuardEntries, requireLineGuard, type LineGuardEntry } from '../line-guard.js';

// 02b §6.8 CompLine, §3.9 (rules, value, approval, stale requests), §3.4 (comp takes the next free shares; deal actions;
// cascades capped; one LineComped per line), §3.14 (scope `branch`). `approvable: true` (00 :470); online only (§3.12).
// Order of checks: payload (Zod; 'other' needs a note) → line (404) → billed → COMP_NOT_ALLOWED → pending weight →
// units ≤ live − comped → the pure plan (compDrafts / planComp, 0 statements) → line guard with the plan's touched ids,
// every grant (⚠️ 04 row Q-3; G-12: 409 VOID_PENDING) → scope last (C8).
// ⚠️ Changed by 08c v1.1 (02b row O-1 (2); 08 C§6.3, C9, C11): after the line checks and before the plan / line guard,
// the comp category (C9, from the applied chips) and who ate (C11: 400 path `consumed_by`, 404 STAFF_NOT_FOUND,
// 404 MEAL_PERSON_NOT_FOUND); 0 statements (directory and snapshot in memory). Then: grant `allowed` → LineComped per line +
// stale request closes; `requires_approval` → alerts.raise of kind `comp` (deduped → 409 COMP_PENDING).
// Statements: 1 (the line, its order, its current table, its children) + 1 open comp requests of the order
// (alerts.listOpen, on the `allowed` path, where the comp is written), +1 per registered line guard (G-23; 05 Q-3); 01d's own
// bounds (raise, closeMany) and the append excluded. The kind's `apply` (`applyComp` below) re-runs the same read and
// checks, read-only.

/** §6.12 labels (the kind itself is defined in orders/comp-kind.ts; its name is line-change.ts COMP_KIND). */
export const COMP_LABELS = { card: 'alert.comp.card', lock: 'alert.comp.lock' } as const;

export const CompLinePayload = z
  .object({
    order_item_id: z.string().min(1),
    units: z.number().int().min(1),
    reason_code: z.string().min(1),
    note: z.string().max(120).optional(),
    // ⚠️ Changed by 08c v1.1 (02b row O-1 (2); 08 C11): who ate, an id and its kind (never free text)
    consumed_by: z.string().min(1).optional(),
    consumed_by_kind: z.enum(CONSUMER_KINDS).optional(),
  })
  .superRefine((p, rc) => {
    // §3.9 / E0 AC3: a reason is required; reason_code 'other' carries it in the note.
    if (p.reason_code === 'other' && (p.note === undefined || p.note.trim() === '')) {
      rc.addIssue({ code: 'custom', path: ['note'], message: "note is required when reason_code is 'other'" });
    }
    // 08 C11: the id and its kind come together
    if ((p.consumed_by === undefined) !== (p.consumed_by_kind === undefined)) {
      rc.addIssue({ code: 'custom', path: ['consumed_by'], message: 'consumed_by and consumed_by_kind come together' });
    }
  });
type Payload = z.infer<typeof CompLinePayload>;

/** §6.12 values_schema. */
export const CompValues = z.object({
  order_id: z.string().min(1),
  order_item_id: z.string().min(1),
  units: z.number().int().min(1),
  reason_code: z.string().min(1),
  note: z.string().max(120).nullable(),
  // ⚠️ Changed by 08c v1.1 (02b row O-1 (3); 08 C11): who ate; a request raised before the upgrade parses as null
  consumed_by: z.string().nullable().default(null),
  consumed_by_kind: z.enum(CONSUMER_KINDS).nullable().default(null),
});
export type CompValues = z.infer<typeof CompValues>;

type Consumer = Pick<CompValues, 'consumed_by' | 'consumed_by_kind'>;
type Warn = (fields: Record<string, unknown>, msg: string) => void;
let warnLog: Warn = () => {};

/** 08 C9: the category of `reason_code` against the chips of the config applied now (memory, 0 statements). */
function compCategory(reason_code: string): CompCategory {
  const s = branchConfig()?.engine_settings;
  return resolveCompCategory(s?.comp_reason_chips ?? [], s?.comp_reason_chip_kinds, reason_code);
}

/** 08 C11: the kind of eater a meal category takes (none for any other category). */
const EATER: Partial<Record<CompCategory, Consumer['consumed_by_kind']>> = { owner_meal: 'meal_person', staff_meal: 'staff' };

/**
 * 08 C11 / C11a (0 statements): owner meal → an active person of the applied snapshot's `meal_people` (required);
 * staff meal → optional, any staff member with or without a PIN; any other category → neither. The pair rule (both or
 * neither) is the payload's.
 */
function checkConsumer(ctx: CommandCtx, category: CompCategory, p: Payload): Consumer {
  const invalid = (message: string): DomainError => new DomainError('VALIDATION_FAILED', { issues: [{ path: 'consumed_by', message }] });
  const id = p.consumed_by ?? null;
  const kind = p.consumed_by_kind ?? null;
  const want = EATER[category];
  if (want === undefined) {
    if (id !== null || kind !== null) throw invalid(`a ${category} comp names no eater`);
    return { consumed_by: null, consumed_by_kind: null };
  }
  if (id === null) {
    if (category === 'owner_meal') throw invalid('an owner meal names who ate (a meal person)');
    return { consumed_by: null, consumed_by_kind: null };
  }
  if (kind !== want) throw invalid(`a ${category} comp takes consumed_by_kind '${want}'`);
  if (want === 'meal_person') {
    const person = (branchConfig()?.meal_people ?? []).find((m) => m.meal_person_id === id);
    if (person === undefined || !person.active) throw new DomainError('MEAL_PERSON_NOT_FOUND', { meal_person_id: id });
  } else if (ctx.directory.get(id) === undefined && !ctx.directory.isNoPin(id)) {
    throw new DomainError('STAFF_NOT_FOUND', { staff_id: id });
  }
  return { consumed_by: id, consumed_by_kind: kind };
}

type LineRow = Pick<
  LineView,
  | 'order_item_id'
  | 'order_id'
  | 'parent_order_item_id'
  | 'line_kind'
  | 'name'
  | 'sale_unit'
  | 'quantity'
  | 'units'
  | 'comped_units'
  | 'removed_units'
  | 'voided_units'
  | 'refundable_minor'
  | 'comp_minor'
  | 'comp_voided_minor'
  | 'removed_minor'
  | 'refund_minor'
  | 'line_total_minor'
  | 'return_of'
  | 'served_from_zone_id'
  | 'added_at'
> &
  // ⚠️ 02b v1.0.13 (04 Q-19): order_lines.option_quantity, so a child is a §3.4 LedgerRef (null-quantity child rule)
  Pick<LedgerRef, 'option_quantity'>;
type Row = LineRow & { billed_at: number | null; primary_table_id: string | null; table_ids: string | null } & OrderIdent;
/** ⚠️ 02b v1.0.66 QA28-2: the order's own facts for a takeaway / parking card's identifier (as a void's) */
type OrderIdent = { order_type: 'dine_in' | 'takeaway' | 'parking' | 'delivery'; token: number | null; business_date: string; root_placed_at: number; car_number: string | null; car_type: 'sedan' | 'mini' | 'large' | null };

// One statement: the named line and its children (a deal's parts, an item's option children; each with its
// option_quantity, 02b v1.0.13), with the order's
// billed_at and its current table (02a seating_orders → seatings, read-only join, P-1c) for the request's display.
const READ = `SELECT l.order_item_id, l.order_id, l.parent_order_item_id, l.line_kind, l.name, l.sale_unit, l.quantity, l.units,
       l.comped_units, l.removed_units, l.voided_units, l.refundable_minor, l.comp_minor, l.comp_voided_minor,
       l.removed_minor, l.refund_minor, l.line_total_minor, l.return_of, l.served_from_zone_id, l.added_at, l.option_quantity,
       o.billed_at, o.order_type, o.token, o.business_date, ${rootPlacedAtSql('o')} AS root_placed_at, o.car_number, o.car_type, s.primary_table_id, ${SEATING_TABLES_JSON('s.seating_id')} AS table_ids
  FROM order_lines t
  JOIN orders o ON o.order_id = t.order_id
  LEFT JOIN seating_orders so ON so.order_id = o.order_id
  LEFT JOIN seatings s ON s.seating_id = so.seating_id
  JOIN order_lines l ON l.order_id = t.order_id AND (l.order_item_id = t.order_item_id OR l.parent_order_item_id = t.order_item_id)
 WHERE t.order_item_id = ?
 ORDER BY l.added_at, l.rowid`;

interface Read {
  line: LineRow & LedgerParent;
  children: (LineRow & LedgerRef)[];
  billed_at: number | null;
  primary_table_id: string | null;
  /** ⚠️ 05 v1.0.60 QA7-27: the seating's tables (SEATING_TABLES_JSON), for the card's "T4 + T5" */
  table_ids: string | null;
  order: OrderIdent;
}

function readLine(ctx: CommandCtx, order_item_id: string): Read {
  const rows = ctx.tx.db.prepare(READ).all(order_item_id) as Row[];
  const line = rows.find((r) => r.order_item_id === order_item_id);
  // Unknown line → 404 ORDER_NOT_FOUND { order_item_id } (as SetLineWeight; the command names a line, not an order).
  if (line === undefined) throw new DomainError('ORDER_NOT_FOUND', { order_item_id });
  // §3.4 cascade children: a deal's parts, an item's option children.
  const childKind = line.line_kind === 'deal' ? 'deal_part' : line.line_kind === 'item' ? 'option_child' : null;
  const children = rows.filter((r) => r !== line && r.parent_order_item_id === order_item_id && r.line_kind === childKind);
  return {
    line,
    children,
    billed_at: line.billed_at,
    primary_table_id: line.primary_table_id,
    table_ids: line.table_ids,
    order: { order_type: line.order_type, token: line.token, business_date: line.business_date, root_placed_at: line.root_placed_at, car_number: line.car_number, car_type: line.car_type },
  };
}

const DELIVERY_KEY_OF_ORDER = `SELECT k.root_order_id, k.state, k.bag FROM delivery_keys k JOIN orders o ON o.bill_key = k.bill_key WHERE o.order_id = ?`;

const notAllowed = (reason: 'not_live' | 'return_line' | 'deal_part' | 'zone_line'): DomainError => new DomainError('COMP_NOT_ALLOWED', { reason });

/** §3.9 rules, shared by the command and the kind's `apply` re-check (0 statements; branch config in memory). */
function check(ctx: CommandCtx, r: Read, units: number): void {
  const l = r.line;
  if (r.billed_at !== null) throw new DomainError('ORDER_BILLED', { order_id: l.order_id });
  // ⚠️ Changed by 12 v1.4 (02b v1.0.69 row Q-1 (n), 12 CH-5): a delivery key OUT refuses the comp (command and apply);
  // DELIVERED goes on as everywhere (the refused-item comp, 12-Q34). A delivery line: + 1 statement.
  if (r.order.order_type === 'delivery') {
    const k = ctx.tx.db.prepare(DELIVERY_KEY_OF_ORDER).get(l.order_id) as { root_order_id: string; state: string; bag: string | null } | undefined; // 1
    if (k !== undefined) refuseWhileBagWaits(k.root_order_id, k);
    if (k !== undefined && k.state === 'out') throw new DomainError('DELIVERY_BILL_FROZEN', { order_id: k.root_order_id, state: k.state });
  }
  // O13: a submitted live line (O20: remade lines included — returned_units never counts here).
  if (liveUnits(l) === 0) throw notAllowed('not_live');
  if (l.return_of !== null) throw notAllowed('return_line');
  // §3.4: a part alone is never comped (comp the deal unit).
  if (l.line_kind === 'deal_part') throw notAllowed('deal_part');
  // §3.5 zone rule: a zone-served line may still be undone within zone_undo_ms of its ItemAdded.
  if (l.served_from_zone_id !== null) {
    const undoMs = branchConfig()?.engine_settings.zone_undo_ms ?? 0;
    if (ctx.clock.branchNow() - l.added_at <= undoMs) throw notAllowed('zone_line');
  }
  // §3.6: quantity NULL while a weight is pending.
  if (l.quantity === null) throw new DomainError('LINE_WEIGHT_PENDING', { order_item_id: l.order_item_id });
  // §3.9: units ≤ live_units − comped_units (AD-17: the spec's "422 VALIDATION_FAILED" is the foundation's 400).
  if (units > liveUnits(l) - l.comped_units) {
    throw new DomainError('VALIDATION_FAILED', { issues: [{ path: 'units', message: 'units > live_units − comped_units' }] });
  }
}

/** §3.14 CompLine scope `branch` (C8, last), 0 statements. */
function checkScope(ctx: CommandCtx, order_id: string): void {
  const scope = ctx.permission !== null && 'scope' in ctx.permission ? ctx.permission.scope : null;
  if (ctx.actor.staffId === null || scope !== 'branch') throw new DomainError('PERMISSION_DENIED', { reason: 'outside_scope', order_id });
}

/** §3.4 / §3.9: LineComped per touched line (each its own share) and value_minor = the sum over every line touched. */
function compDrafts(
  ctx: CommandCtx,
  r: Read,
  units: number,
  meta: CompMeta,
): { events: EventDraft[]; value_minor: number; after: Map<string, LineRow>; touched: LineGuardEntry[] } {
  const plan = planComp(r.line, r.children, units, meta);
  const envelope = { occurred_at: ctx.clock.branchNow(), actor_id: ctx.actor.staffId, device_id: ctx.actor.deviceId };
  const events: EventDraft[] = plan.lines.map((p) => {
    const payload: LineCompedPayload = p.payload;
    return { stream_type: 'order', stream_id: r.line.order_id, event_type: 'LineComped', schema_version: 1, payload, ...envelope };
  });
  const after = new Map<string, LineRow>([r.line, ...r.children].map((l) => [l.order_item_id, l]));
  for (const p of plan.lines) after.set(p.order_item_id, { ...after.get(p.order_item_id)!, ...p.after });
  // the plan's lines: 0-unit cascade lines are already dropped (ledger.ts targets)
  // ⚠️ 05 row Q-3: each touched line as the plan leaves it (comped_after, base_after_minor)
  return { events, value_minor: plan.value_minor, after, touched: lineGuardEntries(after, plan.lines.map((p) => p.order_item_id)) };
}


/** §3.12 lock-safe label: the primary table's config name (its id when the config does not know it). */
function tableCode(table_id: string | null, table_ids: string | null): string | null {
  if (table_id === null) return null;
  // ⚠️ 02b v1.0.41 / 05 v1.0.60 QA7-27 (R7-27): a joined table's card names all its tables ("T4 + T5"), never "T4"
  const ids = seatingTableIds(table_ids, table_id);
  if (ids.length > 1) return seatingCode(ids);
  for (const floor of branchConfig()?.floors ?? []) {
    const table = floor.tables.find((t) => t.table_id === table_id);
    if (table !== undefined) return table.name;
  }
  return table_id;
}

function compLine(ctx: CommandCtx, p: Payload): { events: EventDraft[]; result: unknown } {
  const r = readLine(ctx, p.order_item_id);
  check(ctx, r, p.units);
  // ⚠️ 08c v1.1 (02b O-1 (2)): the category (C9) and who ate (C11), before the line guard; 0 statements
  const comp_category = compCategory(p.reason_code);
  const consumer = checkConsumer(ctx, comp_category, p);
  // ⚠️ 04 row Q-3 (G-12): the pure plan (0 statements) runs before scope, so the line guard is asked with the plan's
  // touched ids for every grant; a caller outside scope on a locked line gets VOID_PENDING (guard before scope, C8).
  const caller = ctx.actor.staffId!; // a staff session (checkScope below refuses any other before anything is written)
  const note = p.note ?? null;
  const meta: CompMeta = { reason_code: p.reason_code, note, requester_staff_id: caller, alert_id: null, approver_staff_id: null, comp_category, ...consumer };
  const comp = compDrafts(ctx, r, p.units, meta);
  requireLineGuard(ctx.tx.db, r.line.order_id, comp.touched); // §3.4 line guard (⚠️ 04 row Q-3; ⚠️ 05 row Q-3: the list)
  checkScope(ctx, r.line.order_id);

  if (ctx.permission !== null && ctx.permission.grant === 'requires_approval') {
    // §3.9: the request; its amount is the value the comp would have now (the approve re-computes it).
    const values: CompValues = { order_id: r.line.order_id, order_item_id: p.order_item_id, units: p.units, reason_code: p.reason_code, note, ...consumer };
    const reason = (note === null ? p.reason_code : `${p.reason_code}: ${note}`).slice(0, 200);
    // ⚠️ 02b v1.0.66 QA28-2 (QA27 #39, owner ruling 12): a takeaway / parking comp names its token / car on the card,
    // the same words as a void request's (`customerIdentifier`, 04 §3.5); a dine-in card keeps its table_code
    const identifier = customerIdentifier(ctx.state, r.order);
    const details: AlertDetails = { item: r.line.name, quantity: p.units, amount: comp.value_minor, reason, ...(identifier === null ? {} : { identifier }) };
    const display: AlertDisplay = {
      kind_label_key: COMP_LABELS.lock,
      table_code: tableCode(r.primary_table_id, r.table_ids),
      requester_name: ctx.directory.get(caller)?.display_name ?? null,
    };
    const raised = alerts.raise(ctx, {
      kind: COMP_KIND,
      subject: { stream_type: 'order', stream_id: r.line.order_id },
      target: { kind: 'answerers' },
      values,
      details,
      display,
      dedupe_key: `comp:${p.order_item_id}`,
      requester_staff_id: caller,
      request: { approver_role_ids: ctx.permission.approver_role_ids },
    });
    if (raised.deduped) throw new DomainError('COMP_PENDING', { alert_id: raised.alert_id });
    // ⚠️ 02b v1.0.11 §6.8 (Q-11): the pending result carries the request's amount (details.amount), 0 statements.
    return { events: raised.events, result: { alert_id: raised.alert_id, pending: true, value_minor: comp.value_minor } };
  }

  // Grant `allowed`: the comp now, then the requests it leaves stale (§3.9).
  // §3.9 (line-change.ts staleCompCloses): only the lines this comp touched are judged; others keep what they had.
  const stale = staleCompCloses(ctx, r.line.order_id, (id) => {
    const line = comp.after.get(id);
    return line === undefined ? undefined : liveUnits(line) - line.comped_units;
  });
  const events = [...comp.events, ...stale.drafts];
  return { events, result: { comped: true, value_minor: comp.value_minor } };
}

/**
 * §6.12 `apply` (approve): a read-only re-check of §3.9 on the current ledger (1 statement), the plan, then the line
 * guard with the plan's touched ids (⚠️ 04 row Q-3; G-12: 409 VOID_PENDING refuses the approve; 1 → 2 statements when
 * registered), then LineComped per line with `value_minor` recomputed now, the request's note and requester, this
 * alert's id and the answerer as approver (01d: never `actor_id`, which is the requester for an in-person answer).
 * Reject → []. A failed re-check throws its error code and the answer is refused.
 * ⚠️ Changed by 08c v1.1 (02b row O-1 (3); 08 C11): the category is re-resolved from the config applied now (C9).
 * Drop rule (as read): the request's eater is dropped when its kind no longer fits the category re-resolved at apply
 * (owner_meal takes 'meal_person', staff_meal takes 'staff', any other category none), e.g. a chip re-categorised since
 * the request; both fields are then written null. A request with no eater has nothing to drop and logs nothing. The
 * person is not looked up again. Never a refusal; an owner meal without its person is applied.
 * `sale_cost.consumer_dropped` (warn, ids only) is logged after the line guard passed, inside the writer transaction
 * (AnswerRequest's read-only preRead runs outside it): once per approve attempt that reaches apply in a tx (a wrong PIN
 * found after 01d's prepare can still have logged it).
 */
export function applyComp(ctx: AlertApplyCtx<CompValues, AlertDetails>, answer: AnswerFacts): EventDraft[] {
  if (answer.decision !== 'approve') return [];
  const v = CompValues.parse(ctx.alert.values); // 08 C11: a request stored before the upgrade gets null eater fields
  const requester = ctx.alert.requester_staff_id;
  if (requester === null) throw new Error(`comp ${ctx.alert.alert_id}: a comp request always has a requester`);
  const r = readLine(ctx, v.order_item_id);
  check(ctx, r, v.units);
  const comp_category = compCategory(v.reason_code);
  const dropped = v.consumed_by !== null && EATER[comp_category] !== v.consumed_by_kind;
  const consumer: Consumer = dropped ? { consumed_by: null, consumed_by_kind: null } : { consumed_by: v.consumed_by, consumed_by_kind: v.consumed_by_kind };
  const meta: CompMeta = { reason_code: v.reason_code, note: v.note, requester_staff_id: requester, alert_id: ctx.alert.alert_id, approver_staff_id: answer.answerer_staff_id, comp_category, ...consumer };
  const comp = compDrafts(ctx, r, v.units, meta);
  requireLineGuard(ctx.tx.db, r.line.order_id, comp.touched); // §3.4 line guard (⚠️ 04 row Q-3; ⚠️ 05 row Q-3: the list)
  // 08 C11 / §7: logged only once the guard passed, at the write (not AnswerRequest's preRead, outside the transaction)
  if (dropped && ctx.tx.db.inTransaction) {
    const fields = { alert_id: ctx.alert.alert_id, order_item_id: v.order_item_id, comp_category, consumed_by: v.consumed_by, consumed_by_kind: v.consumed_by_kind };
    warnLog(fields, 'sale_cost.consumer_dropped');
  }
  return comp.events;
}

export const compLineCommand = defineCommand({
  commandType: 'CompLine',
  payloadSchema: CompLinePayload,
  sessionKind: 'device',
  permission: 'apply-comp',
  approvable: true,
  handle: (ctx, payload) => compLine(ctx, payload),
});

export function registerCompLine(app: FastifyInstance): void {
  warnLog = (fields, msg) => app.log.warn(fields, msg); // 08 §7: sale_cost.consumer_dropped
  commandRegistry(app).register(compLineCommand);
}
