import { GUEST_ACTOR_ID } from '@pos/domain';
import type { AlertDetails, AlertTarget, BranchConfig, EventDraft } from '@pos/events';
import type Database from 'better-sqlite3';
import { alerts } from '../alerts/index.js';
import { alertTxCache } from '../alerts/targets.js';
import type { StaffDirectory } from '../auth/staff-directory.js';
import type { CommandCtx } from '../commands/registry.js';
import { tableLabel } from '../kds/details.js';
import { mayClaim } from '../tables/claim.js';
import { seatingOf } from '../tables/reads.js';
import type { CartLine } from './cart-lines.js';
import { guestCallKind, guestOrderKind } from './kinds.js';

// 02q §6.5: what the staff hear of a guest's order.

type RaiseInput = Parameters<typeof alerts.raise>[1];
/**
 * §6.5: to the table's team; nobody reached (its order taker has signed out, 01d §3.4.3 stops at a person who would be
 * asked twice) → the managers. As `CallWaiter`: the raise that reached nobody is not appended, its key is given back.
 */
function raiseReached(ctx: CommandCtx, input: RaiseInput): EventDraft[] {
  const reaches = (events: readonly EventDraft[]) => events.some((e) => e.event_type === 'AttemptSent' && (e.payload as { routes: unknown[] }).routes.length > 0);
  const again = (target: AlertTarget) => {
    alertTxCache(ctx.tx).keys.delete(`${input.kind}\u0000${input.dedupe_key}`);
    return alerts.raise(ctx, { ...input, target }).events;
  };
  const team = alerts.raise(ctx, input);
  if (team.deduped || input.target.kind !== 'table_team' || reaches(team.events)) return team.events;
  const managers = again({ kind: 'managers' });
  return reaches(managers) ? managers : again(input.target);
}

const nameOfTable = (config: BranchConfig, table_id: string): string => config.floors.flatMap((f) => f.tables).find((t) => t.table_id === table_id)?.name ?? table_id;

/** After the round is appended, in its transaction: the table's team is read from the seating it may just have opened. */
export function guestOrderDrafts(ctx: CommandCtx, config: BranchConfig, o: { order_id: string; table_id: string; seating_id: string; lines: readonly CartLine[] }): EventDraft[] {
  const chips = new Map((config.table_qr?.note_chips ?? []).filter((c) => c.allergy).map((c) => [c.chip_id, c.en]));
  const allergies = [...new Set(o.lines.flatMap((l) => l.chips.flatMap((c) => chips.get(c) ?? [])))].join(', ').slice(0, 200);
  return raiseOrder(ctx, config, o, { quantity: o.lines.reduce((n, l) => n + (l.quantity ?? 1), 0), ...(allergies === '' ? {} : { reason: allergies }) });
}

function raiseOrder(ctx: CommandCtx, config: BranchConfig, o: { order_id: string; table_id: string; seating_id: string }, details: AlertDetails): EventDraft[] {
  const table = nameOfTable(config, o.table_id);
  return raiseReached(ctx, {
    kind: guestOrderKind.kind,
    subject: { stream_type: 'order', stream_id: o.order_id },
    target: { kind: 'table_team', table_id: o.table_id, depth: 'owner' },
    values: { order_id: o.order_id, table_id: o.table_id, seating_id: o.seating_id, table_label: tableLabel(table) },
    display: { kind_label_key: guestOrderKind.labels.lock, table_code: table },
    details,
    dedupe_key: `guest_order:${o.order_id}`,
  });
}

/** the open "QR order" rows of a party, wherever it sits by now */
const ordersOpen = (ctx: CommandCtx, seating_id: string) => {
  const seatingOfOrder = ctx.tx.db.prepare('SELECT seating_id FROM seating_orders WHERE order_id = ?').pluck();
  return alerts.listOpen(ctx.tx.db, { kind: guestOrderKind.kind }).filter((a) => seatingOfOrder.get(a.values['order_id']) === seating_id);
};

type Reason = 'shortcut' | 'bill' | 'dirty' | 'not_sent';
const openCalls = (ctx: CommandCtx, is: (values: Record<string, unknown>) => boolean) => alerts.listOpen(ctx.tx.db, { kind: guestCallKind.kind }).filter((a) => is(a.values));
const obsolete = (ctx: CommandCtx, open: ReturnType<typeof openCalls>): EventDraft[] => (open.length === 0 ? [] : alerts.closeMany(ctx, open.map((a) => ({ alert_id: a.alert_id, reason: 'obsolete' as const }))));

/** The guest's tap, also after the call rang anew elsewhere (B-3b, B-3c). */
export const calledAt = (a: { raised_at: number; values: Record<string, unknown> }): number => (a.values['first_at'] as number | undefined) ?? a.raised_at;

export interface TableCall {
  alert_id: string;
  reason: Reason;
  /** the owner's word for the shortcut, or the payment mode's name */
  word: string | null;
  /** what did not go */
  dishes: Array<{ name: string; quantity: number }>;
  raised_at: number;
}
/** B-14: every open call of the table, for whoever opens its sheet, alerted or not; oldest first. */
export function callsAt(db: Database.Database, table_id: string): TableCall[] {
  const seating = seatingOf(db, table_id);
  const tables = seating?.table_ids ?? [table_id];
  return alerts
    .listOpen(db, { kind: guestCallKind.kind })
    .filter(({ values: v }) => (seating !== null && v['seating_id'] === seating.seating_id) || tables.includes(v['table_id'] as string))
    .map((a) => ({
      alert_id: a.alert_id,
      reason: a.values['reason'] as Reason,
      word: a.details?.reason ?? null,
      dishes: (a.details?.lines ?? []).map((l) => ({ name: l.name, quantity: l.quantity })),
      raised_at: calledAt(a),
    }))
    .sort((a, b) => a.raised_at - b.raised_at);
}

/**
 * B-1, B-3b: the open shortcut calls of a visit, oldest first, also those its table brought along when two tables were
 * joined: the visit that rang is over, but the guests are these.
 */
export function shortcutCalls(db: Database.Database, visit: { visit_id: string; table_id: string }) {
  const tables = seatingOf(db, visit.table_id)?.table_ids ?? [];
  const joined = db.prepare(`SELECT 1 FROM qr_visits WHERE visit_id = ? AND state = 'ENDED' AND end_reason = 'merged'`).pluck();
  return alerts
    .listOpen(db, { kind: guestCallKind.kind })
    .filter(({ values: v }) => v['reason'] === 'shortcut' && (v['visit_id'] === visit.visit_id || (tables.includes(v['table_id'] as string) && joined.get(v['visit_id']) !== undefined)))
    .sort((a, b) => calledAt(a) - calledAt(b));
}

/** The open "did not go" cards of a visit: an order that went, or a newer card, takes their place. */
export const closeNotSent = (ctx: CommandCtx, visit_id: string): EventDraft[] => obsolete(ctx, openCalls(ctx, (v) => v['visit_id'] === visit_id && v['reason'] === 'not_sent'));

/**
 * B-3a: Clean ends the news of their orders and every call of whoever sat there, also one from before they were seated or from a table that was joined
 * since, and "clean it, guests are sitting". Guests who choose at this table now keep theirs.
 */
export function closeCleaned(ctx: CommandCtx, seating: { seating_id: string; table_ids: readonly string[] }): EventDraft[] {
  // "QR order, 1 item" of a party that left would read as the next guests' order
  const orders = ordersOpen(ctx, seating.seating_id);
  const open = openCalls(ctx, (v) => v['seating_id'] === seating.seating_id || seating.table_ids.includes(v['table_id'] as string));
  if (open.length === 0) return obsolete(ctx, orders);
  const choosing = new Set(ctx.tx.db.prepare(`SELECT visit_id FROM qr_visits WHERE state = 'CHOOSING' AND table_id IN (SELECT value FROM json_each(?))`).pluck().all(JSON.stringify(seating.table_ids)));
  return obsolete(ctx, [...orders, ...open.filter(({ values: v }) => v['reason'] === 'dirty' || !choosing.has(v['visit_id']))]);
}

/**
 * B-3b: a visit is over. What its guests asked for is over too, but: an order that did not go still needs somebody, the
 * table is still dirty, and guests whose table was joined still want their water.
 */
export const closeOver = (ctx: CommandCtx, over: ReadonlyMap<string, string>): EventDraft[] =>
  obsolete(ctx, openCalls(ctx, (v) => (v['reason'] === 'bill' || v['reason'] === 'shortcut') && over.has(v['visit_id'] as string) && (v['reason'] === 'bill' || over.get(v['visit_id'] as string) !== 'merged')));

/** B-3b, B-3c: the party sits at another table now, or its table has another holder: its open calls and the news of its orders ring there. Appends by itself, as `ring`. */
export function moveCalls(ctx: CommandCtx, config: BranchConfig, moved: { seating_id: string; to_table_id?: string }): void {
  const open = openCalls(ctx, (v) => v['seating_id'] === moved.seating_id && v['reason'] !== 'dirty');
  const orders = ordersOpen(ctx, moved.seating_id);
  ctx.tx.append(obsolete(ctx, [...orders, ...open]));
  for (const a of orders) ctx.tx.append(raiseOrder(ctx, config, { order_id: a.values['order_id'] as string, table_id: moved.to_table_id ?? (a.values['table_id'] as string), seating_id: moved.seating_id }, a.details ?? {}));
  for (const a of open) {
    const v = a.values as { visit_id: string; table_id: string; reason: Reason; shortcut_id?: string; mode_id?: string };
    ctx.tx.append(
      raiseCall(ctx, config, {
        visit_id: v.visit_id,
        table_id: moved.to_table_id ?? v.table_id,
        reason: v.reason,
        first_at: calledAt(a),
        key: a.dedupe_key!.split(':').slice(3).join(':'),
        ...(v.shortcut_id === undefined ? {} : { shortcut_id: v.shortcut_id }),
        ...(v.mode_id === undefined ? {} : { mode_id: v.mode_id }),
        ...(a.details == null ? {} : { details: a.details }),
      }),
    );
  }
}

function raiseCall(
  ctx: CommandCtx,
  config: BranchConfig,
  o: { visit_id: string; table_id: string; reason: Reason; key: string; shortcut_id?: string; mode_id?: string; first_at?: number; details?: AlertDetails },
): EventDraft[] {
  const seating_id = seatingOf(ctx.tx.db, o.table_id)?.seating_id ?? null;
  const table = nameOfTable(config, o.table_id);
  // a table that waits to be cleaned has a seating, but nobody sits there any more: whoever may take it
  const target: AlertTarget = seating_id === null || o.reason === 'dirty' ? whoSeats(ctx.tx.db, ctx.directory, o.table_id) : { kind: 'table_team', table_id: o.table_id };
  return raiseReached(ctx, {
    kind: guestCallKind.kind,
    subject: { stream_type: 'table', stream_id: o.table_id },
    target,
    values: {
      visit_id: o.visit_id,
      table_id: o.table_id,
      seating_id,
      reason: o.reason,
      ...(o.shortcut_id === undefined ? {} : { shortcut_id: o.shortcut_id }),
      ...(o.mode_id === undefined ? {} : { mode_id: o.mode_id }),
      ...(o.first_at === undefined ? {} : { first_at: o.first_at }),
      table_label: tableLabel(table),
      ...(target.kind === 'permission' ? { reach: 'floor' } : {}),
    },
    display: { kind_label_key: o.reason === 'not_sent' ? guestCallKind.labels.lock : `alert.guest_call.lock_${o.reason}`, table_code: table },
    details: o.details ?? {},
    dedupe_key: `guest:${o.visit_id}:${o.reason}:${o.key}`,
  });
}

/** §6.3: an order that did not go although the guests pressed Send: somebody should walk over. */
export function notSentDrafts(ctx: CommandCtx, config: BranchConfig, o: { visit_id: string; table_id: string; send_id: string; lines: readonly CartLine[]; names: ReadonlyMap<string, string> }): EventDraft[] {
  const { visit_id, table_id } = o;
  const details = { lines: o.lines.map((l) => ({ name: `${o.names.get(l.line_id) || '?'}${l.wanted_g === null ? '' : ` ${l.wanted_g / 1000} kg`}`, quantity: l.quantity ?? 1, state: 'not_sent' })) };
  const raised = raiseCall(ctx, config, { visit_id, table_id, reason: 'not_sent', key: o.send_id, details });
  return [...closeNotSent(ctx, visit_id), ...raised];
}

/** B-4: once per table, whoever scans next */
export const dirtyDrafts = (ctx: CommandCtx, config: BranchConfig, o: { visit_id: string; table_id: string }): EventDraft[] =>
  openCalls(ctx, (v) => v['reason'] === 'dirty' && v['table_id'] === o.table_id).length > 0 ? [] : raiseCall(ctx, config, { ...o, reason: 'dirty', key: '' });

/** B-1, R8-3: a tap sooner than this after the first one is the same call */
const SAME_CALL_MS = 5 * 60_000;

/**
 * B-1, B-3: rings, or says since when it rings. Appends by itself: the old alert must be closed before one with the same
 * key can be raised.
 */
export function ring(
  ctx: CommandCtx,
  config: BranchConfig,
  o: { visit_id: string; table_id: string; word: string } & ({ reason: 'shortcut'; shortcut_id: string } | { reason: 'bill'; mode_id: string }),
): { first_at: number; repeated: boolean } {
  const { word, ...call } = o;
  const now = ctx.clock.branchNow();
  const open =
    o.reason === 'bill'
      ? openCalls(ctx, (v) => v['visit_id'] === o.visit_id && v['reason'] === 'bill')
      : shortcutCalls(ctx.tx.db, o).filter((a) => a.values['shortcut_id'] === o.shortcut_id);
  const same = open.find((a) => now - calledAt(a) < SAME_CALL_MS && (o.reason === 'shortcut' || a.values['mode_id'] === o.mode_id));
  if (same !== undefined) return { first_at: calledAt(same), repeated: true };
  ctx.tx.append(obsolete(ctx, open));
  ctx.tx.append(raiseCall(ctx, config, { ...call, key: o.reason === 'shortcut' ? o.shortcut_id : '', details: { reason: word } }));
  return { first_at: now, repeated: false };
}

/** A table nobody sits at yet: its order taker when signed in, else everyone signed in who may take it, else the managers. */
function whoSeats(db: Database.Database, directory: StaffDirectory, table_id: string): AlertTarget {
  const live = db.prepare(`SELECT DISTINCT staff_id FROM staff_sessions WHERE kind = 'staff' AND ended_at IS NULL AND staff_id IS NOT NULL`).pluck().all() as string[];
  const assigned = directory.assignedOrderTaker(table_id);
  if (assigned !== null && live.includes(assigned)) return { kind: 'person', staff_id: assigned };
  return live.some((id) => id !== GUEST_ACTOR_ID && mayClaim(directory, id, table_id)) ? { kind: 'permission', permission: 'take-order' } : { kind: 'managers' };
}
