// ⚠️ 12 v1.5 (04 v1.0.13 row V-1 return-voids export; 05 row BL-3; 12 D-6, D3-m7; §10 test 19b): when a return on a
// delivery bill is approved, the returned units not yet served are voided in the same batch so the kitchen and the Pass
// drop them — 04 `ItemVoided` with `refund_minor: 0` (the credit note already took the money back, 05 DB-12), the
// request's disposition (04's set; `moved` → `ItemMovedToStock`, the stock pass of `voidDrafts`), the delivery charge
// line always `none` (V-1). The order stays billed: an order emptied this way emits **no** `OrderCancelled` and no 05
// order-cancelled hook (D3-m7); the delivery's CANCELLED comes from the invoice rule (12 §3.2). Reason on the voids:
// 04's `other` (no delivery code in 04's list; the return carries the delivery reason). Statements: the orders of the
// returned lines (1) + per order readOrder (1) and voidDrafts in `keep` mode (1) — a delivery is its root and its few
// additions, each a separate order.
import { DomainError, type VoidDisposition, type VoidLineDisposition } from '@pos/domain';
import type { EventDraft } from '@pos/events';
import type { AlertApplyCtx } from '../alerts/kinds.js';
import { deliveryChargeItemId } from '../billing/delivery-locks.js';
import type { CommandCtx } from '../commands/registry.js';
import type { LineChangeDrafts } from '../orders/contracts.js';
import { changeDrafts } from '../orders/line-change.js';
import { orderLines, readOrder } from '../orders/exports.js';
import { branchConfig } from '../sync/branch-config-holder.js';
import { planVoidEntries, voidDrafts, type VoidEntry } from './plan.js';

const ORDERS_OF_LINES = `SELECT order_item_id, order_id FROM order_lines WHERE order_item_id IN (SELECT value FROM json_each(?))`;

export interface ReturnVoidMeta {
  disposition: VoidDisposition;
  requester_staff_id: string;
  approver_staff_id: string | null;
  alert_id: string;
}

/** 02b's line change without the cancel: an emptied order stays billed (D3-m7) — no OrderCancelled, no hook drafts. */
const noCancelLineChange: LineChangeDrafts = (ctx, order_id, changes, opts) => {
  const r = changeDrafts(ctx, order_id, orderLines(ctx.tx.db, [order_id]).get(order_id) ?? [], changes, opts ?? { stale_comps: 'keep' }); // 1
  return r.cancelled ? r.drafts.filter((d) => d.event_type !== 'OrderCancelled' && !isHookDraft(d)) : r.drafts;
};

/** The cancel branch emits OrderCancelled then the 05 hooks' drafts (bill stream); in `keep` mode nothing else rides. */
const isHookDraft = (d: EventDraft): boolean => d.stream_type === 'bill';

/** The return-voids of one approved delivery return (`lines` = the return's resolved lines). [] when nothing is unserved. */
export function returnVoidDrafts(ctx: AlertApplyCtx<unknown, unknown> | CommandCtx, lines: ReadonlyArray<{ order_item_id: string; units: number }>, meta: ReturnVoidMeta): EventDraft[] {
  const c = ctx as CommandCtx;
  if (lines.length === 0) return [];
  const asked = new Map(lines.map((l) => [l.order_item_id, l.units]));
  const rows = c.tx.db.prepare(ORDERS_OF_LINES).all(JSON.stringify([...asked.keys()])) as Array<{ order_item_id: string; order_id: string }>; // 1
  const byOrder = new Map<string, string[]>();
  for (const r of rows) byOrder.set(r.order_id, [...(byOrder.get(r.order_id) ?? []), r.order_item_id]);
  const charge = deliveryChargeItemId();
  const now = c.clock.branchNow();
  const zone_undo_ms = branchConfig()?.engine_settings.zone_undo_ms ?? 0;
  const out: EventDraft[] = [];
  for (const [order_id, ids] of byOrder) {
    const { lines: read } = readOrder(c, order_id); // 1
    const byId = new Map(read.map((l) => [l.order_item_id, l]));
    const entries: VoidEntry[] = [];
    for (const id of ids) {
      const l = byId.get(id);
      // a returned line not served yet, still live; a part or option child goes with its named parent (04 §3.1 cascade)
      if (l === undefined || l.served_at !== null || l.live_units <= 0 || l.line_kind === 'option_child' || l.line_kind === 'deal_part') continue;
      const disposition: VoidLineDisposition = charge !== null && l.item_id === charge ? 'none' : meta.disposition;
      entries.push({ order_item_id: id, units: Math.min(asked.get(id) ?? 0, l.live_units), disposition });
    }
    if (entries.length === 0) continue;
    const planned = planVoidEntries({ order_id, lines: read, state: c.state, now, zone_undo_ms, entries, path: 'return', open_voids: [], open_comps: [], move_granted: true }).map((e) => ({
      ...e,
      refund_minor: 0, // the credit note took the money back
      lines: e.lines.map((pl) => ({ ...pl, payload: { ...pl.payload, refund_minor: 0 } })),
    }));
    const r = voidDrafts(c, order_id, planned, { reason_code: 'other', note: null, disposition_note: null, requester_staff_id: meta.requester_staff_id, approver_staff_id: meta.approver_staff_id, alert_id: meta.alert_id }, { stale_comps: 'keep', lineChangeDrafts: noCancelLineChange }); // 1
    if (r.drafts.some((d) => d.event_type === 'OrderCancelled')) throw new DomainError('VOID_NOT_ALLOWED', { order_item_id: entries[0]!.order_item_id, reason: 'return_void_cancel' });
    out.push(...r.drafts);
  }
  return out;
}
