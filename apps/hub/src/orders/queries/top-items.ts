import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { defineQuery, queryRegistry } from '../../queries/registry.js';

// 02b v1.0.25 §6.18c GET /queries/top-items (R9, G-15), ⚠️ built by 02b v1.0.44 DN-B36 (GAPS DN-G28: the dine-in Quick
// add and rush mode read it). Any staff session; countsAsActivity false (polled by a screen). Over orders placed in the
// last `minutes` (hub clock), not cancelled, of `order_type` when given: `item` lines only (no deal headers or parts, no
// option children, no return lines); units = Σ live units (units − removed − voided; comped units still count; a split
// part is its own quantity-1 line); by item, units desc then item_id, at most 12, units > 0. Statements: 1.

export interface TopItemsBody {
  items: Array<{ item_id: string; units: number }>;
}

const TOP = `SELECT l.item_id AS item_id, SUM(l.units - l.removed_units - l.voided_units) AS units
  FROM orders o INDEXED BY orders_placed
  JOIN order_lines l ON l.order_id = o.order_id
 WHERE o.placed_at >= @since
   AND o.cancelled_at IS NULL
   AND (@order_type IS NULL OR o.order_type = @order_type)
   AND l.line_kind = 'item'
   AND l.return_of IS NULL
   AND l.item_id IS NOT NULL
 GROUP BY l.item_id
HAVING units > 0
 ORDER BY units DESC, l.item_id
 LIMIT 12`;

export function topItemsBody(db: Database.Database, now: number, q: { minutes: number; order_type?: 'dine_in' | 'takeaway' | 'parking' | undefined }): TopItemsBody {
  const rows = db.prepare(TOP).all({ since: now - q.minutes * 60_000, order_type: q.order_type ?? null }) as Array<{ item_id: string; units: number }>;
  return { items: rows };
}

export function registerTopItemsQuery(app: FastifyInstance): void {
  queryRegistry(app).register(
    defineQuery({
      resource: 'top-items',
      sessionKind: 'device',
      session: 'required',
      countsAsActivity: false,
      querySchema: z.object({
        minutes: z.coerce.number().int().min(1).max(240).default(60),
        order_type: z.enum(['dine_in', 'takeaway', 'parking']).optional(),
      }),
      handle: (ctx, q) => ({ data: topItemsBody(ctx.db, ctx.now, q) }),
    }),
  );
}
