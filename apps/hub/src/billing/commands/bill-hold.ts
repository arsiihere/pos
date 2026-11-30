// ⚠️ 05 v1.0.50 S2 (owner 2026-11-30, DESK simplify: one bill, one counter): the bill hold commands (hold.ts holds the
// rule and the reads). Grant first (the pipeline's `take-payment`), the scope last (C8).
// - `StartPaying { bill_ref }` → `{ bill_id, hold }`: ensure bill (1; a projected bill opens, as any pay command) →
//   CLOSED / absorbed → 409 BILL_NOT_OPEN → another device's live hold → 409 BILL_HELD_ELSEWHERE → orders of the bill
//   (1) → scope → the hold taken (1). The same command from the holder is the heartbeat (the desk sends it every 20 s
//   while its pay panel is open): only `last_seen` moves, no event, no frame. A new holder pushes a `bill_hold` frame.
//   ≤ 3 statements.
// - `StopPaying { bill_id }` (cancel / leaving the pay panel): the caller's device's hold row is deleted (1); none →
//   `{ changed: false }`. A frame when one was deleted.
// - `TakeOverBill { bill_id }` ("I'll take it", after the confirm): as StartPaying, but another device's live hold is
//   replaced — the hold moves to this device (`since = now`) and `BillTakenOver { bill_id, from_device_id,
//   from_staff_id, by_staff_id }` is appended (audit / trail row `bill_taken_over`; the event is the bill frame). With
//   no other live hold it is a plain start (no event). ≤ 3 statements.
import { DomainError } from '@pos/domain';
import { BillTakenOver, BillTakenOverPayload, draftOf, type EventDraft } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { defineCommand, type CommandCtx } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { holdFrames, holdView, liveHold, requireHoldFree, takeHold, type BillHoldView, type HoldRow } from '../hold.js';
import { billAccess, ORDERS_OF_BILL, ordersOfBillParams } from '../queries/bill.js';
import { BillRef, ensureBill, type BillHead } from './ensure-bill.js';

export const StartPayingPayload = z.object({ bill_ref: BillRef }).strict();
type StartPayload = z.infer<typeof StartPayingPayload>;
export const StopPayingPayload = z.object({ bill_id: z.string().min(1) }).strict();
type StopPayload = z.infer<typeof StopPayingPayload>;
export const TakeOverBillPayload = z.object({ bill_id: z.string().min(1) }).strict();
type TakeOverPayload = z.infer<typeof TakeOverBillPayload>;

function requireStaff(ctx: CommandCtx): string {
  const staff_id = ctx.actor.staffId;
  if (staff_id === null) throw new DomainError('PERMISSION_DENIED', { permission: 'take-payment', grant: 'not_granted' });
  return staff_id;
}

/** C8, last: the caller's take-payment scope covers the bill (orders of the bill, 1 statement). */
function requireScope(ctx: CommandCtx, head: BillHead, created: boolean, staff_id: string): void {
  const config = branchConfig();
  if (config === null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');
  const orders = ctx.tx.db.prepare(ORDERS_OF_BILL).all({ ...ordersOfBillParams(head), bill_id: created ? null : head.bill_id }) as Array<{ placed_by: string }>; // 1
  billAccess(ctx.directory, config, staff_id, { seating: head.seating, scope: head.scope, placed_by: orders.map((o) => o.placed_by) }, ['take-payment']);
}

/** The bill a hold command names, open; its hold row and the drafts that opened it (a projected bill). */
function openBill(ctx: CommandCtx, ref: BillRef): { bill_id: string; head: BillHead; events: EventDraft[]; created: boolean; hold: HoldRow | null } {
  const { head, events, created, hold } = ensureBill(ctx, ref); // 1
  if (head.state === 'closed' || head.absorbed || head.bill_id === null) {
    throw new DomainError('BILL_NOT_OPEN', { bill_id: head.bill_id, state: head.absorbed ? 'absorbed' : head.state });
  }
  return { bill_id: head.bill_id, head, events, created, hold };
}

function take(ctx: CommandCtx, staff_id: string, bill_id: string, current: HoldRow | null): BillHoldView {
  const now = ctx.clock.branchNow();
  const { since, changed } = takeHold(ctx.tx.db, bill_id, { device_id: ctx.actor.deviceId, staff_id, now, heartbeat: true }, current); // 1
  if (changed) ctx.tx.onCommit(() => holdFrames([bill_id]));
  const device_name = liveHold(current, now)?.device_id === ctx.actor.deviceId ? (current as HoldRow).device_name : deviceNameOf(ctx);
  return holdView({ device_id: ctx.actor.deviceId, staff_id, device_name, since, last_seen: now }, now, ctx.directory) as BillHoldView;
}

/** The caller's device name (`devices`, by primary key; 1 statement, only for a new holder). */
function deviceNameOf(ctx: CommandCtx): string | null {
  return (ctx.tx.db.prepare('SELECT device_name FROM devices WHERE device_id = ?').pluck().get(ctx.actor.deviceId) as string | undefined) ?? null;
}

function startPaying(ctx: CommandCtx, p: StartPayload): { events: EventDraft[]; result: unknown } {
  const staff_id = requireStaff(ctx);
  const { bill_id, head, events, created, hold } = openBill(ctx, p.bill_ref);
  requireHoldFree({ deviceId: ctx.actor.deviceId, now: ctx.clock.branchNow(), directory: ctx.directory }, hold);
  requireScope(ctx, head, created, staff_id); // 1
  return { events, result: { bill_id, hold: take(ctx, staff_id, bill_id, hold) } };
}

function stopPaying(ctx: CommandCtx, p: StopPayload): { events: EventDraft[]; result: unknown } {
  requireStaff(ctx);
  const deleted = ctx.tx.db.prepare('DELETE FROM bill_holds WHERE bill_id = ? AND device_id = ?').run(p.bill_id, ctx.actor.deviceId).changes; // 1
  if (deleted > 0) ctx.tx.onCommit(() => holdFrames([p.bill_id]));
  return { events: [], result: { bill_id: p.bill_id, changed: deleted > 0 } };
}

function takeOverBill(ctx: CommandCtx, p: TakeOverPayload): { events: EventDraft[]; result: unknown } {
  const staff_id = requireStaff(ctx);
  const { bill_id, head, events, created, hold } = openBill(ctx, { bill_id: p.bill_id });
  requireScope(ctx, head, created, staff_id); // 1
  const live = liveHold(hold, ctx.clock.branchNow());
  if (live !== null && live.device_id !== ctx.actor.deviceId) {
    const payload = BillTakenOverPayload.parse({ bill_id, from_device_id: live.device_id, from_staff_id: live.staff_id, by_staff_id: staff_id });
    events.push(draftOf(BillTakenOver, { stream_type: 'bill', stream_id: bill_id, payload, occurred_at: ctx.clock.branchNow(), actor_id: staff_id, device_id: ctx.actor.deviceId }));
  }
  // takeHold replaces another device's row (since = now); the event (or, with none, the frame) tells every desk
  return { events, result: { bill_id, hold: take(ctx, staff_id, bill_id, hold) } };
}

export const StartPaying = defineCommand({
  commandType: 'StartPaying',
  payloadSchema: StartPayingPayload,
  sessionKind: 'device',
  permission: 'take-payment',
  handle: (ctx, p: StartPayload) => startPaying(ctx, p),
});

export const StopPaying = defineCommand({
  commandType: 'StopPaying',
  payloadSchema: StopPayingPayload,
  sessionKind: 'device',
  permission: 'take-payment',
  handle: (ctx, p: StopPayload) => stopPaying(ctx, p),
});

export const TakeOverBill = defineCommand({
  commandType: 'TakeOverBill',
  payloadSchema: TakeOverBillPayload,
  sessionKind: 'device',
  permission: 'take-payment',
  handle: (ctx, p: TakeOverPayload) => takeOverBill(ctx, p),
});

export function registerBillHold(app: FastifyInstance): void {
  commandRegistry(app).register(StartPaying);
  commandRegistry(app).register(StopPaying);
  commandRegistry(app).register(TakeOverBill);
}
