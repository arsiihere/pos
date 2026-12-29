import { GUEST_ACTOR_ID } from '@pos/domain';
import type { AlertTarget, BranchConfig, EventDraft } from '@pos/events';
import type Database from 'better-sqlite3';
import { alerts } from '../alerts/index.js';
import type { StaffDirectory } from '../auth/staff-directory.js';
import type { CommandCtx } from '../commands/registry.js';
import { tableLabel } from '../kds/details.js';
import { mayClaim } from '../tables/claim.js';
import { seatingOf } from '../tables/reads.js';
import type { CartLine } from './cart-lines.js';
import { guestCallKind, guestOrderKind } from './kinds.js';

// 02q §6.5: what the staff hear of a guest's order.

const nameOfTable = (config: BranchConfig, table_id: string): string => config.floors.flatMap((f) => f.tables).find((t) => t.table_id === table_id)?.name ?? table_id;

/** After the round is appended, in its transaction: the table's team is read from the seating it may just have opened. */
export function guestOrderDrafts(ctx: CommandCtx, config: BranchConfig, o: { order_id: string; table_id: string; seating_id: string; lines: readonly CartLine[] }): EventDraft[] {
  const table = nameOfTable(config, o.table_id);
  const chips = new Map((config.table_qr?.note_chips ?? []).filter((c) => c.allergy).map((c) => [c.chip_id, c.en]));
  const allergies = [...new Set(o.lines.flatMap((l) => l.chips.flatMap((c) => chips.get(c) ?? [])))].join(', ').slice(0, 200);
  return alerts.raise(ctx, {
    kind: guestOrderKind.kind,
    subject: { stream_type: 'order', stream_id: o.order_id },
    target: { kind: 'table_team', table_id: o.table_id, depth: 'owner' },
    values: { order_id: o.order_id, table_id: o.table_id, seating_id: o.seating_id, table_label: tableLabel(table) },
    display: { kind_label_key: guestOrderKind.labels.lock, table_code: table },
    details: { quantity: o.lines.reduce((n, l) => n + (l.quantity ?? 1), 0), ...(allergies === '' ? {} : { reason: allergies }) },
    dedupe_key: `guest_order:${o.order_id}`,
  }).events;
}

/** The open "did not go" cards of a visit: an order that went, or a newer card, takes their place. */
export function closeNotSent(ctx: CommandCtx, visit_id: string): EventDraft[] {
  const open = alerts.listOpen(ctx.tx.db, { kind: guestCallKind.kind }).filter((a) => a.values['visit_id'] === visit_id && a.values['reason'] === 'not_sent');
  return open.length === 0 ? [] : alerts.closeMany(ctx, open.map((a) => ({ alert_id: a.alert_id, reason: 'obsolete' as const })));
}

/** §6.3: an order that did not go although the guests pressed Send: somebody should walk over. */
export function notSentDrafts(ctx: CommandCtx, config: BranchConfig, o: { visit_id: string; table_id: string; send_id: string; lines: readonly CartLine[]; names: ReadonlyMap<string, string> }): EventDraft[] {
  const seating_id = seatingOf(ctx.tx.db, o.table_id)?.seating_id ?? null;
  const table = nameOfTable(config, o.table_id);
  const target: AlertTarget = seating_id === null ? whoSeats(ctx.tx.db, ctx.directory, o.table_id) : { kind: 'table_team', table_id: o.table_id };
  const raised = alerts.raise(ctx, {
    kind: guestCallKind.kind,
    subject: { stream_type: 'table', stream_id: o.table_id },
    target,
    values: { visit_id: o.visit_id, table_id: o.table_id, seating_id, reason: 'not_sent', table_label: tableLabel(table), ...(target.kind === 'permission' ? { reach: 'floor' } : {}) },
    display: { kind_label_key: guestCallKind.labels.lock, table_code: table },
    details: { lines: o.lines.map((l) => ({ name: `${o.names.get(l.line_id) || '?'}${l.wanted_g === null ? '' : ` ${l.wanted_g / 1000} kg`}`, quantity: l.quantity ?? 1, state: 'not_sent' })) },
    dedupe_key: `guest:${o.visit_id}:not_sent:${o.send_id}`,
  });
  return [...closeNotSent(ctx, o.visit_id), ...raised.events];
}

/** A table nobody sits at yet: its order taker when signed in, else everyone signed in who may take it, else the managers. */
function whoSeats(db: Database.Database, directory: StaffDirectory, table_id: string): AlertTarget {
  const live = db.prepare(`SELECT DISTINCT staff_id FROM staff_sessions WHERE kind = 'staff' AND ended_at IS NULL AND staff_id IS NOT NULL`).pluck().all() as string[];
  const assigned = directory.assignedOrderTaker(table_id);
  if (assigned !== null && live.includes(assigned)) return { kind: 'person', staff_id: assigned };
  return live.some((id) => id !== GUEST_ACTOR_ID && mayClaim(directory, id, table_id)) ? { kind: 'permission', permission: 'take-order' } : { kind: 'managers' };
}
