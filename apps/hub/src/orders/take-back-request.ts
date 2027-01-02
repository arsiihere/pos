import { DomainError } from '@pos/domain';
import { AlertDetailsBase, type AlertDetails, type EventDraft } from '@pos/events';
import { z } from 'zod';
import { defineAlertKind, type AlertApplyCtx, type AnswerFacts } from '../alerts/kinds.js';
import { alerts } from '../alerts/raise.js';
import type { CommandCtx } from '../commands/registry.js';
import { voidIdentifier } from '../voids/identifier.js';
import { givenAt, requireTakeable, rowsToTakeBack, takenBackDraft, type TakeBackRows } from './commands/take-back.js';
import { servingOrders } from './commands/mark-served.js';
import type { LineView } from './contracts.js';
import { readOrder } from './exports.js';

// 24 v0.3 T-10: the request "Take back 1 Karahi, T7". Asked by TakeBack when `handover.back_ok` says yes and the person may
// not say it themself; answered by who holds `approve-void` (never the asker), with the PIN, on a listed device. One for each
// order: another one for the same order takes its place, with the rows of both. Nothing changes until the yes. It ends by
// itself (take-back-follow-up.ts) and never holds up the day close.

export const TAKE_BACK_KIND = 'take_back_request';
const LABELS = { card: 'alert.take_back_request.card', lock: 'alert.take_back_request.lock' } as const;
const ITEMS_MAX = 120;

/** ids and times only */
export const TakeBackValues = z.object({
  order_id: z.string().min(1),
  /** when each row was given out: one taken back and given out again meanwhile is skipped at the yes */
  rows: z.array(z.object({ order_item_id: z.string().min(1), given_at: z.number().int() })).min(1),
});
export type TakeBackValues = z.infer<typeof TakeBackValues>;
export const TakeBackDetails = AlertDetailsBase.pick({ item: true, identifier: true });
type TakeBackDetails = z.infer<typeof TakeBackDetails>;

export const askedRows = (v: TakeBackValues): Map<string, number> => new Map(v.rows.map((r) => [r.order_item_id, r.given_at]));

/** "1 Karahi, 2 Naan": an option goes with its dish and is not named; a weighed dish counts as one */
export function dishesText(back: readonly LineView[]): string {
  const counts = new Map<string, number>();
  const ids = new Set(back.map((l) => l.order_item_id));
  for (const l of back) {
    if (l.line_kind === 'option_child' && ids.has(l.parent_order_item_id ?? '')) continue;
    counts.set(l.name, (counts.get(l.name) ?? 0) + (l.sale_unit === 'piece' ? l.live_units : 1));
  }
  const text = [...counts].map(([name, n]) => `${n} ${name}`).join(', ');
  return text.length <= ITEMS_MAX ? text : `${text.slice(0, ITEMS_MAX - 1)}…`;
}

/** 1 open requests of the order, + 1 the order's head, + the raise (and the close of the request it replaces). */
export function askTakeBack(ctx: CommandCtx, t: TakeBackRows): { alert_id: string; events: EventDraft[] } {
  const db = ctx.tx.db;
  const { order_id } = t.order;
  const subject = { stream_type: 'order' as const, stream_id: order_id };
  const open = alerts.listOpen(db, { kind: TAKE_BACK_KIND, subject })[0];
  const now = new Map(t.back.map((l) => [l.order_item_id, givenAt(l, t.handed)!]));
  let rows = t;
  if (open !== undefined) {
    const before = askedRows(open.values as TakeBackValues);
    if ([...now].every(([id, at]) => before.get(id) === at)) return { alert_id: open.alert_id, events: [] };
    rows = rowsToTakeBack(db, t.order, [...new Set([...before.keys(), ...now.keys()])], new Map([...before, ...now]));
    ctx.tx.append(alerts.closeMany(ctx, [{ alert_id: open.alert_id, reason: 'obsolete', note: 'replaced' }]));
  }
  const head = readOrder(ctx, order_id).order;
  const identifier = voidIdentifier(ctx.state, head);
  const caller = ctx.actor.staffId!;
  const values: TakeBackValues = { order_id, rows: rows.back.map((l) => ({ order_item_id: l.order_item_id, given_at: givenAt(l, rows.handed)! })) };
  const details: TakeBackDetails = { item: dishesText(rows.back), identifier };
  const raised = alerts.raise(ctx, {
    kind: TAKE_BACK_KIND,
    subject,
    target: { kind: 'answerers' },
    values,
    details: details as AlertDetails,
    display: { kind_label_key: LABELS.lock, table_code: head.order_type === 'dine_in' ? identifier : null, requester_name: ctx.directory.get(caller)?.display_name ?? null },
    dedupe_key: `${TAKE_BACK_KIND}:${order_id}`,
    requester_staff_id: caller,
  });
  return { alert_id: raised.alert_id, events: raised.events };
}

/** The yes: read-only (01d §3.5), every check again with what stands now. */
function applyTakeBack(ctx: AlertApplyCtx<TakeBackValues, TakeBackDetails>, answer: AnswerFacts): EventDraft[] {
  if (answer.decision !== 'approve') return [];
  const v = ctx.alert.values;
  const order = servingOrders(ctx.tx.db, [v.order_id]).get(v.order_id);
  if (order === undefined) throw new DomainError('ORDER_NOT_FOUND', { order_id: v.order_id });
  requireTakeable(ctx.tx.db, order, v.rows[0]!.order_item_id);
  const asked = askedRows(v);
  const rows = rowsToTakeBack(ctx.tx.db, order, [...asked.keys()], asked);
  if (rows.back.length === 0) throw new DomainError('CONFIG_REFERENCE_INVALID', { field: 'alert_id', reason: 'take_back_request_stale' });
  // taken back by who asked, with the OK of who answered
  return [takenBackDraft(ctx, rows, { actor_id: ctx.alert.requester_staff_id, device_id: ctx.actor.deviceId, ok_alert_id: ctx.alert.alert_id, ok_by_staff_id: answer.answerer_staff_id })];
}

export const TAKE_BACK_REQUEST = defineAlertKind({
  kind: TAKE_BACK_KIND,
  family: 'urgent',
  subject: 'order',
  steps: [{ at: { ms: 0 }, to: [{ target: { kind: 'answerers' }, set: 'answerer' }] }],
  closes_on: 'owner',
  expires_at_day_close: true, // no effect on a request kind: take-back-follow-up.ts ends it
  silent: false,
  lead_fallback: false,
  values_schema: TakeBackValues,
  details_schema: TakeBackDetails,
  labels: LABELS,
  link: (v) => ({ type: 'order', order_id: v.order_id }),
  request: {
    answers: ['approve', 'reject'],
    right: { mode: 'holders', permission: 'approve-void' },
    needs_pin: 'always',
    apply: applyTakeBack,
    onWithdraw: () => [],
  },
});
