import { DomainError, VOID_REASON_CODES } from '@pos/domain';
import { isOrderInEngine } from '@pos/engine';
import { draftOf, HeldLinesRemoved, HeldLinesRemovedPayload, type EventDraft, type ItemRemovedPayload } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireBagChecked } from '../../billing/delivery-locks.js';
import { BILL_HOLD_JSON, liveHold, parseHold, requireHoldFree } from '../../billing/hold.js';
import { defineCommand, type CommandCtx } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { withStockEffects } from '../../commands/set-precooked-stock.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { requireLock, requireLockHolder } from '../../tables/lock.js';
import { readOrder, type ReadOrderHead, type ReadOrderLine } from '../exports.js';
import { gmlDealPartPartial, liveUnits, planRemove } from '../ledger.js';
import { liveChargeLine, liveFoodLeft, refuseChargeAlone } from '../charge-line.js';
import { changeDrafts, type LineChange } from '../line-change.js';
import { lineGuardEntries, requireLineGuard } from '../line-guard.js';
import { zoneAlertDrafts } from '../zone-alerts.js';

// 02b §6.2 RemoveItems, §3.5 (stage 1, zone undo, drafts), §3.4 (units, deals, cascades, g/ml parts), §3.9 (stale comp
// requests), §3.3 (OrderFoodCleared), §3.10 (zone counts and alerts), §3.14 (scope). Not queueable (§3.12).
// Order of checks: payload (Zod, C6) → order (404) → billed → dine-in seating + requireLock (02a) → each entry in
// payload order (line of the order, zone rule before any engine stage, stage 1, units, g/ml parts) → line guard with
// the planRemove lines (⚠️ 04 row Q-3: 409 VOID_PENDING; ⚠️ 05 row Q-3: the list, LINE_IN_CLOSED_SPLIT) → scope last (C8).
// Statements: 1 order + lines (readOrder, orders/exports.ts: with the order's seating, its tables and the zone counts of
// its zone lines), 1 seating / lock (requireLock, dine-in; on a CLOSED seating none: requireLockHolder reads nothing, ⚠️ 05 row T-3 (4), R-39), 1 open comp requests (alerts.listOpen), +1 zone alerts
// (listOpen for zone:<id>) only when a zone line is in the payload (m-6), +1 per registered line guard (04 Q-3, G-23; 05 Q-3);
// 01d's own bounds and the append excluded. ⚠️ Changed by 12r v0.9 (RC-8): a delivery order + 1 (its bag is checked).
// ⚠️ Changed by 05 v1.0.72 QA14-12 (lead ruling, Option 1; 02b note): `at_pay: { bill_id }` — the desk's "Remove from
// bill" for a held (never sent) round, asked at pay. Instead of requireLock: 1 statement (the order's held state, the
// bill and its hold, inside the write transaction) → the bill open and the order's (409 BILL_NOT_OPEN) → another
// device's live hold (409 BILL_HELD_ELSEWHERE) → the caller holds it (else 403 PERMISSION_DENIED { reason: 'not_holder' })
// → the round STILL held (else 409 ITEM_WRONG_STAGE { stage: 'sent' }: the waiter sent it meanwhile). The removal is the
// same ItemRemoved drafts, plus one audit-only `HeldLinesRemoved` on the bill stream (Money trail `held_removed`: who,
// which lines, the amount taken off). No new error code, no migration.

const Entry = z.object({ order_item_id: z.string().min(1), units: z.number().int().min(1).optional() });

export const RemoveItemsPayload = z.object({
  order_id: z.string().min(1),
  seating_id: z.string().min(1).optional(),
  at_pay: z.object({ bill_id: z.string().min(1) }).strict().optional(), // ⚠️ 05 v1.0.72 QA14-12
  // ⚠️ 02b v1.0.64 DN-B90 (05 v1.0.93 D7F-4): why — the clients ask when the removal takes the order's last live line;
  // copied onto each ItemRemoved and the audit row (04's reason codes; `note` required for `other`)
  reason: z
    .object({ reason_code: z.enum(VOID_REASON_CODES), note: z.string().trim().min(1).max(200).optional() })
    .strict()
    .refine((r) => r.reason_code !== 'other' || r.note !== undefined, { message: 'note required for other', path: ['note'] })
    .optional(),
  lines: z
    .array(Entry)
    .min(1)
    .max(40)
    .superRefine((lines, rc) => {
      // C6: keyed entries; a repeated order_item_id → 400 at lines.N.order_item_id, N the repeat.
      const seen = new Set<string>();
      lines.forEach((l, i) => {
        if (seen.has(l.order_item_id)) rc.addIssue({ code: 'custom', path: [i, 'order_item_id'], message: 'duplicate order_item_id' });
        seen.add(l.order_item_id);
      });
    }),
});
type Payload = z.infer<typeof RemoveItemsPayload>;

type Line = ReadOrderLine;

const invalid = (path: string, message: string): DomainError => new DomainError('VALIDATION_FAILED', { issues: [{ path, message }] });
const wrongStage = (order_item_id: string, stage: string): DomainError => new DomainError('ITEM_WRONG_STAGE', { order_item_id, stage });

/** §3.4: an engine stage open before served (the g/ml part rule's "open in the engine"). */
const OPEN = new Set(['added', 'cooking', 'done']);

function removeItems(ctx: CommandCtx, p: Payload): { events: EventDraft[]; result: unknown } {
  const { order, lines } = readOrder(ctx, p.order_id);
  if (order.billed_at !== null) throw new DomainError('ORDER_BILLED', { order_id: order.order_id });
  if (order.order_type === 'delivery') requireBagChecked(ctx.tx.db, order.order_id); // ⚠️ 12r v0.9 RC-8

  // §3.1 / §6 common rules: dine-in carries seating_id (required) and follows 02a's TABLE_SEATING_CHANGED rule; the
  // table is the order's current one (02a seating_orders, as currentTableOf resolves it); requireLock (02a, AD-1).
  let lockDrafts: EventDraft[] = [];
  if (p.at_pay !== undefined) {
    if (order.order_type === 'dine_in' && (p.seating_id === undefined || order.seating_id !== p.seating_id)) {
      throw new DomainError('TABLE_SEATING_CHANGED', { table_id: order.primary_table_id, seating_id: p.seating_id ?? null });
    }
    requireAtPay(ctx, order, p.at_pay.bill_id, p.lines[0]!.order_item_id);
  } else if (order.order_type === 'dine_in') {
    if (p.seating_id === undefined) throw invalid('seating_id', 'seating_id is required for a dine_in order');
    if (order.seating_id !== p.seating_id || order.primary_table_id === null) {
      throw new DomainError('TABLE_SEATING_CHANGED', { table_id: order.primary_table_id, seating_id: p.seating_id });
    }
    // ⚠️ Changed by 05 (row T-3 (4), H2-14), 02a v1.1.9 §4.2: a CLOSED seating (a corrections-only reopen after
    // CleanTable) has no lock to take; the seating_id check above still holds. NEEDS_CLEANING keeps requireLock's 409.
    // ⚠️ Owner ruling R-39 (2026-11-20): it still gets requireLock's authorisation (holder, or take-order-anywhere whose
    // scope covers the primary table → else the same 403), with no lock drafts and no statement (holder from readOrder).
    if (order.seating_state === 'CLOSED') {
      requireLockHolder(ctx, { table_id: order.primary_table_id, holder_staff_id: order.holder_staff_id! });
    } else {
      lockDrafts = requireLock(ctx.tx, { table_id: order.primary_table_id, seating_id: p.seating_id }, ctx);
    }
  }

  const now = ctx.clock.branchNow();
  const state = ctx.state;
  const inEngine = isOrderInEngine(state, order.order_id, now);
  const undoMs = branchConfig()?.engine_settings.zone_undo_ms ?? 0;
  // §3.5 stage 1: the engine line at `added` (fired or not, O16); an order out of the engine → out_of_engine.
  const stageCheck = (l: Line): void => {
    // 24 T-6a: once given out and taken back, a row leaves the bill only by 04's cancel with its approval
    if (l.taken_back !== undefined) throw wrongStage(l.order_item_id, 'taken_back');
    if (!inEngine) throw wrongStage(l.order_item_id, 'out_of_engine');
    const engineLine = state.lines[l.order_item_id];
    if (engineLine === undefined) {
      if (l.served_at !== null) throw wrongStage(l.order_item_id, 'served'); // a line the engine never held
      if (l.station_id !== null && !l.zone_served) throw wrongStage(l.order_item_id, 'out_of_engine'); // 24 T-6a: one it let go
      return;
    }
    if (engineLine.stage !== 'added') throw wrongStage(l.order_item_id, engineLine.stage);
    // ⚠️ 02b QA19-7 (MAJOR, lead ruling): its kitchen ticket printed → past stage 1 — a void (04's request path:
    // approval, Money trail, Voids, the cancel slip), never a free removal. readOrder's same statement.
    if (l.ticket_printed && p.at_pay === undefined) throw wrongStage(l.order_item_id, 'printed');
  };

  // Each entry against the lines as the earlier entries left them (a cascade is counted once).
  const work = new Map(lines.map((l) => [l.order_item_id, { ...l }]));
  const removed = new Map<string, number>(); // order_item_id → units, in first-touch order
  p.lines.forEach((entry, i) => {
    const line = work.get(entry.order_item_id);
    if (line === undefined) throw invalid(`lines.${i}.order_item_id`, 'not a line of this order');
    if (line.zone_served) {
      // §3.5 zone rule, before any engine-stage check: within zone_undo_ms of its ItemAdded (the command's check only).
      if (now - line.added_at > undoMs) throw wrongStage(line.order_item_id, 'served');
    } else if (line.line_kind !== 'deal') {
      stageCheck(line);
    }
    const n = entry.units ?? line.live_units;
    if (n < 1 || n > line.live_units) throw invalid(`lines.${i}.units`, 'units > live_units');
    // §3.4 cascade children: a deal's parts, an item's option children.
    const childKind = line.line_kind === 'deal' ? 'deal_part' : line.line_kind === 'item' ? 'option_child' : null;
    const children = childKind === null ? [] : [...work.values()].filter((c) => c.parent_order_item_id === line.order_item_id && c.line_kind === childKind);
    if (line.line_kind === 'deal' || line.line_kind === 'deal_part') {
      const parts = (line.line_kind === 'deal' ? children : [line]).map((part) => ({
        sale_unit: part.sale_unit,
        open_in_engine: OPEN.has(state.lines[part.order_item_id]?.stage ?? ''),
      }));
      if (gmlDealPartPartial({ line_kind: line.line_kind, live_units: line.live_units, units: n, parts })) {
        throw invalid(`lines.${i}.units`, 'gml_deal_part_partial');
      }
    }
    const plan = planRemove(line, children, n);
    for (const planned of plan.lines) {
      const touched = work.get(planned.order_item_id)!;
      // §3.4: removing deal units only when every part it touches is at stage 1; a cascaded child likewise.
      if (touched !== line) stageCheck(touched);
      Object.assign(touched, planned.after);
      touched.live_units = liveUnits(touched);
      removed.set(planned.order_item_id, (removed.get(planned.order_item_id) ?? 0) + planned.units);
    }
  });

  // ⚠️ 12 v1.6 (QA) bugs 12, 13 (12 CH-2, D-5; orders/charge-line.ts): the charge line never leaves alone (food still
  // live → 409 DELIVERY_CHARGE_LOCKED); the last food line takes it along, so the order is cancelled. 0 statements.
  if (order.order_type === 'delivery') {
    const charge = liveChargeLine(lines);
    if (charge !== null) {
      const w = work.get(charge.order_item_id)!;
      if (liveFoodLeft(work.values())) {
        if (removed.has(charge.order_item_id)) refuseChargeAlone(order.order_id);
      } else if (w.live_units > 0) {
        for (const planned of planRemove(w, [], w.live_units).lines) {
          const touched = work.get(planned.order_item_id)!;
          Object.assign(touched, planned.after);
          touched.live_units = liveUnits(touched);
          removed.set(planned.order_item_id, (removed.get(planned.order_item_id) ?? 0) + planned.units);
        }
      }
    }
  }

  // §3.4 line guard (⚠️ 04 row Q-3): asked with every planned id (cascades with ≥ 1 unit), after the plan, before scope.
  // ⚠️ 05 row Q-3: one ask of the list, each entry the line as the plan leaves it (the working copy).
  requireLineGuard(ctx.tx.db, order.order_id, lineGuardEntries(work, removed.keys()));

  checkScope(ctx, order);

  const envelope = { occurred_at: now, actor_id: ctx.actor.staffId, device_id: ctx.actor.deviceId };
  const before = new Map(lines.map((l) => [l.order_item_id, l.removed_minor]));
  const changes: LineChange[] = [...removed].map(([order_item_id, units_out]) => ({ order_item_id, units_out }));
  const itemRemoved: EventDraft[] = changes.map((c) => {
    const payload: ItemRemovedPayload = {
      order_item_id: c.order_item_id,
      units: c.units_out,
      ...(p.reason === undefined ? {} : { reason_code: p.reason.reason_code, ...(p.reason.note === undefined ? {} : { note: p.reason.note }) }),
    };
    return { stream_type: 'order', stream_id: order.order_id, event_type: 'ItemRemoved', schema_version: 1, payload, ...envelope };
  });
  // §3.5 Drafts: ItemRemoved per line + stockEffects releasing that share (Q-4; array form across the command).
  const drafts = [...lockDrafts, ...withStockEffects(ctx, itemRemoved)];
  if (p.at_pay !== undefined) {
    // ⚠️ 05 v1.0.72 QA14-12: the Money-trail fact — the amount is what the plan moved to removed_minor (exact, the ledger's)
    const amount_minor = changes.reduce((a, c) => a + work.get(c.order_item_id)!.removed_minor - (before.get(c.order_item_id) ?? 0), 0);
    const payload = HeldLinesRemovedPayload.parse({
      bill_id: p.at_pay.bill_id,
      order_id: order.order_id,
      lines: changes.map((c) => ({ order_item_id: c.order_item_id, units: c.units_out })),
      amount_minor,
      by_staff_id: ctx.actor.staffId,
    });
    drafts.push(draftOf(HeldLinesRemoved, { stream_type: 'bill', stream_id: p.at_pay.bill_id, payload, ...envelope }));
  }
  const after = changeDrafts(ctx, order.order_id, lines, changes);
  drafts.push(...after.drafts);

  // §3.10: a zone undo adds the units back to the zone count (the fold); the alerts follow the count (m-6).
  const zoneChanges = new Map<string, { zone_id: string; item_id: string; before: number; after: number }>();
  for (const c of changes) {
    const l = work.get(c.order_item_id)!;
    if (l.served_from_zone_id === null || l.item_id === null) continue;
    const key = `${l.served_from_zone_id}\u0000${l.item_id}`;
    const z = zoneChanges.get(key) ?? { zone_id: l.served_from_zone_id, item_id: l.item_id, before: l.zone_on_hand ?? 0, after: l.zone_on_hand ?? 0 };
    z.after += c.units_out;
    zoneChanges.set(key, z);
  }
  if (zoneChanges.size > 0) drafts.push(...zoneAlertDrafts(ctx, [...zoneChanges.values()]));

  return {
    events: drafts,
    result: {
      removed: changes.map((c) => ({ order_item_id: c.order_item_id, units: c.units_out })),
      cancelled: after.cancelled,
      comp_requests_closed: after.comp_requests_closed,
    },
  };
}

// ⚠️ 05 v1.0.72 QA14-12: the order's held state, the bill (open, this order's: its seating, or its bill_key) and its hold.
const AT_PAY = `SELECT o.held, o.cancelled_at, o.bill_key, b.state, b.seating_id AS bill_seating_id, b.table_key, ${BILL_HOLD_JSON('b.bill_id')} AS hold_json
  FROM orders o LEFT JOIN bills b ON b.bill_id = @bill_id WHERE o.order_id = @order_id`;

/** ⚠️ 05 v1.0.72 QA14-12 (lead ruling, Option 1): only the bill's pay-hold holder, only a still-held round. 1 statement. */
function requireAtPay(ctx: CommandCtx, order: ReadOrderHead, bill_id: string, first_item_id: string): void {
  const r = ctx.tx.db.prepare(AT_PAY).get({ bill_id, order_id: order.order_id }) as
    | { held: number; cancelled_at: number | null; bill_key: string | null; state: string | null; bill_seating_id: string | null; table_key: string | null; hold_json: string | null }
    | undefined;
  const ours = r !== undefined && r.state !== null && (order.order_type === 'dine_in' ? r.bill_seating_id !== null && r.bill_seating_id === order.seating_id : r.table_key !== null && r.table_key === r.bill_key);
  if (r === undefined || !ours || r.state === 'closed') throw new DomainError('BILL_NOT_OPEN', { bill_id });
  const now = ctx.clock.branchNow();
  const hold = parseHold(r.hold_json);
  requireHoldFree({ deviceId: ctx.actor.deviceId, now, directory: ctx.directory }, hold);
  const live = liveHold(hold, now);
  if (live === null || live.device_id !== ctx.actor.deviceId || live.staff_id !== ctx.actor.staffId) {
    throw new DomainError('PERMISSION_DENIED', { reason: 'not_holder', bill_id });
  }
  if (r.held !== 1 || r.cancelled_at !== null) throw wrongStage(first_item_id, 'sent');
}

/**
 * §3.14 RemoveItems scope (C8, last), 0 statements. Dine-in (v1.0.5 AD-36): as SubmitOrder on the current table — 02a's
 * rule, decided by requireLock (holder, or take-order-anywhere covering the floor); no extra `my_floors` check.
 * Takeaway / parking: `own_tables` and `my_floors` = placed by the caller; `branch` any.
 */
function checkScope(ctx: CommandCtx, order: ReadOrderHead): void {
  if (order.order_type === 'dine_in') return;
  const staffId = ctx.actor.staffId;
  const scope = ctx.permission !== null && 'scope' in ctx.permission ? ctx.permission.scope : null;
  let covered = false;
  if (staffId !== null && scope !== null) {
    if (scope === 'branch') covered = true;
    else if (scope === 'own_tables' || scope === 'my_floors') covered = order.placed_by === staffId;
  }
  if (!covered) throw new DomainError('PERMISSION_DENIED', { reason: 'outside_scope', order_id: order.order_id });
}

export const removeItemsCommand = defineCommand({
  commandType: 'RemoveItems',
  payloadSchema: RemoveItemsPayload,
  sessionKind: 'device',
  permission: 'take-order',
  handle: (ctx, payload) => removeItems(ctx, payload),
});

export function registerRemoveItems(app: FastifyInstance): void {
  commandRegistry(app).register(removeItemsCommand);
}
