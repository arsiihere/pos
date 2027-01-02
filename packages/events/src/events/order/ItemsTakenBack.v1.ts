import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { ItemAddedPayload } from './ItemAdded.v1.js';
import { OrderLinesAddedHeader } from './OrderLinesAdded.v1.js';
import { OrderLinePayload } from './OrderPlaced.v1.js';

// 24 v0.3 §3: dishes given out (handed over, or marked served) go back to the Pass or to their station. The folds read
// nothing else, so a replay gives the same state. It has no amount and no billing fold reads it (T-1a).
export const TakenBackLine = z.object({
  order_item_id: z.string(),
  was: z.enum(['handed', 'served']),
  to: z.enum(['done', 'cooking']),
  /** the instant it stands since (T-3): its real Done, else when it was given out; null = to 'cooking', or nothing is cooked for it */
  done_at: z.number().int().nullable(),
  handover_id: z.string().nullable(),
  given_at: z.number().int(),
  given_by: z.string().nullable(),
  given_to: z.string().nullable(),
  /** where it stands now: the line's point, or the one the routing picks when that was archived (T-9) */
  point_id: z.string().nullable(),
  carry_ms: z.number().int(),
});
export type TakenBackLine = z.infer<typeof TakenBackLine>;

/** T-9: what the engine needs to hold a row it let go: the line as OrderLinesAdded lists it and its ItemAdded, both with
 *  what is left of the row (units and draws after a partial void). */
export const TakenBackReentry = z.object({
  order_header: OrderLinesAddedHeader,
  lines: z.array(z.object({ line: OrderLinePayload, item: ItemAddedPayload })).min(1),
});
export type TakenBackReentry = z.infer<typeof TakenBackReentry>;

export const ItemsTakenBackPayload = z
  .object({
    order_id: z.string(),
    lines: z.array(TakenBackLine).min(1),
    /** after this, a live food row that is not sent back is still served (T-5) */
    food_served_left: z.boolean(),
    ok_alert_id: z.string().nullable(),
    ok_by_staff_id: z.string().nullable(),
    /** null = the engine holds the order and every row of it that is taken back */
    reentry: TakenBackReentry.nullable(),
  })
  .superRefine((p, ctx) => {
    const ids = p.lines.map((l) => l.order_item_id);
    if (new Set(ids).size !== ids.length) ctx.addIssue({ code: 'custom', path: ['lines'], message: 'a row is listed twice' });
    p.lines.forEach((l, i) => {
      if (l.to === 'cooking' && l.done_at !== null) ctx.addIssue({ code: 'custom', path: ['lines', i, 'done_at'], message: 'a row back to cooking has no done_at' });
    });
    p.reentry?.lines.forEach((r, i) => {
      const back = p.lines.find((l) => l.order_item_id === r.line.order_item_id);
      if (back === undefined || r.item.order_item_id !== r.line.order_item_id || back.to !== 'done' || back.done_at === null)
        ctx.addIssue({ code: 'custom', path: ['reentry', 'lines', i], message: 'a row that comes in again is taken back as done, with its done_at' });
    });
  });
export type ItemsTakenBackPayload = z.infer<typeof ItemsTakenBackPayload>;

export const ItemsTakenBack = defineEvent({ eventType: 'ItemsTakenBack', version: 1, payload: ItemsTakenBackPayload });
