import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { ItemAddedPayload } from './ItemAdded.v1.js';

// 08 v1.4 Part C §6.7, C1 — frozen shape (owner OQ-1 (a), m-8, 2026-12-08): stream 'order', stream_id = order_id.
// Any field change is a new version (stop and ask). In no engine replay list and no device audience (C19, §4.3, #33).
export const OrderCostedPayload = z
  .object({
    order_id: z.string(),
    trigger: z.enum(['bill_close', 'day_close', 'weight_change']), // weight_change: a re-cost of lines already costed (C4a); latest wins
    bill_id: z.string().nullable(), // bill_close: the bill; day_close: null
    cost_basis: z.enum(['menu']), // C7: one basis per event
    config_version: z.number().int().nullable(), // the applied snapshot's; null only with no config (§6.2)
    snapshot_hash: z.string().nullable(),
    lines: z
      .array(
        z
          .object({
            order_item_id: z.string(),
            line_kind: z.enum(['item', 'option_child', 'deal', 'deal_part']),
            parent_order_item_id: z.string().nullable(), // deal_part → its deal unit; option_child → its line (as on ItemAdded)
            item_id: z.string().nullable(), // as on ItemAdded
            deal_id: z.string().nullable(), // as on ItemAdded
            sale_unit: ItemAddedPayload.shape.sale_unit, // the unit of `quantity`
            units: z.number().int().positive(), // 02b §3.4 ledger units (piece = quantity; g / ml = 1; g / ml deal_part = deal qty)
            return_of: z.string().nullable(), // set only on a remake line (fix lines are never costed, C14)
            business_day_id: z.string(), // C17 placing day
            added_seq: z.number().int().positive(), // order_lines.added_seq: the ItemAdded copy order_lines keeps (C17)
            quantity: z.number().int().nullable(), // sale-unit quantity costed; null: no weight known
            recipe_version_ids: z
              .object({
                item: z.string().nullable(),
                options: z.array(z.object({ option_id: z.string(), recipe_version_id: z.string().nullable(), quantity: z.number().int().positive() }).strict()), // the option quantity costed (run 4 m-7)
                linked: z.array(z.object({ item_id: z.string(), recipe_version_id: z.string().nullable(), quantity: z.number().int().positive() }).strict()), // a remake's station-less linked children, at the child LINE's quantity (C6); [] otherwise
              })
              .strict(),
            // deal line: dealCost over its parts — informational, NEVER summed with the parts (sum non-deal lines only).
            line_cost_minor: z.number().int().nonnegative().nullable(),
            cost_status: z.enum(['costed', 'partial', 'no_recipe']),
          })
          .strict(),
      )
      .min(1),
  })
  .strict();
export type OrderCostedPayload = z.infer<typeof OrderCostedPayload>;

export const OrderCosted = defineEvent({ eventType: 'OrderCosted', version: 1, payload: OrderCostedPayload });
