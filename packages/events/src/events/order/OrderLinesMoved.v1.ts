import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { isGroupIdOf, OrderLinePayload } from './OrderPlaced.v1.js';

// 21 §4: dishes go from one order to a NEW order (a round at the target); stream `order`, stream_id = the new order.
// The lines keep their order_item_id, and their ItemAdded stays on the old stream. Strict: no name, phone or address may
// ever stand in an event (21 §4 "The OK").
const ms = z.number().int();
const minor = z.number().int();

// The facts of one dish's cooking place: on a line that changes station (R-12), or whose way to its new Pass point is
// another one (the same station_id, another carry_ms).
const place = z.strictObject({
  station_id: z.string(),
  carry_ms: OrderLinePayload.shape.carry_ms,
  alternates: OrderLinePayload.shape.alternates,
});

const movedLine = z.strictObject({
  order_item_id: z.string(),
  from_units: z.number().int().positive(),
  units: z.number().int().positive(),
  new_order_item_id: z.string().optional(), // a part of one line; such a line is never in the engine
  stage: z.string(),
  price: z
    .strictObject({
      price_minor: minor,
      extra_price_minor: minor.nullable(),
      allocated_price_minor: minor.nullable(),
      options: z.array(z.strictObject({ option_id: z.string(), price_minor: minor, charge_minor: minor })),
      line_total_minor: minor.nullable(), // for `units` pieces; null = the weight is missing
    })
    .optional(),
  point_id: z.string().nullable(),
  station: place.optional(),
});

// A kitchen group of the new order: `<new order>:n`, n = 0, 1, …; `from_group_id` is the group its lines stood in. The
// times are facts: the source group's own, or for lines of `replan` the ones planned for the target's time.
const movedGroup = z.strictObject({
  group_id: z.string(),
  from_group_id: z.string(),
  target_land_ms: ms,
  promise_ms: ms.nullable(), // null = a round on hold, not promised (03a L-8)
  order_item_ids: z.array(z.string()).min(1),
});

// 21 R-24: what the log says of the whole change, on its first event only. A label is "T7", "#12", "D4" or a car's number.
const side = z.strictObject({ order_type: z.enum(['dine_in', 'takeaway', 'delivery', 'parking']), label: z.string(), old_minor: minor.nullable(), new_minor: minor });
const changeLog = z.strictObject({
  from: side,
  to: side, // old_minor null = a new order
  lines: z.array(z.strictObject({ order_item_id: z.string(), units: z.number().int().positive() })).min(1),
  /** the settings of 21 §0 that decided something here */
  settings: z.array(z.enum(['started_old', 'started_new', 'started_staff_old', 'started_staff_new', 'served_moves'])),
});

export const OrderLinesMovedPayload = z
  .strictObject({
    order_id: z.string(),
    from_order_id: z.string(),
    change_id: z.string(),
    order: z.strictObject({
      first_placed_by: z.string().nullable(),
      order_type: z.enum(['dine_in', 'takeaway', 'delivery', 'parking']),
      table_key: z.string(),
      bill_key: z.string(),
      adds_to_order_id: z.string().nullable(),
      table_id: z.string().optional(),
      seating_id: z.string().optional(),
      token: z.number().int().min(1).nullable(),
      parking: z.strictObject({ car_number: z.string(), car_type: z.enum(['sedan', 'mini', 'large']).optional() }).optional(),
      business_date: z.string(),
      held: z.boolean(),
      pickup_at_ms: ms.nullable(),
      first_placed_at_ms: ms,
    }),
    lines: z.array(movedLine).min(1),
    groups: z.array(movedGroup),
    /** R-12: the not started lines that get a new plan; every other line keeps its place as it is. */
    replan: z.array(z.string()),
    pack: z.array(z.string()),
    fall_minor: minor,
    ok_alert_id: z.string().nullable(),
    guest_has_not: z.array(z.string()),
    log: changeLog.optional(),
  })
  .superRefine((p, ctx) => {
    if (p.order_id === p.from_order_id) ctx.addIssue({ code: 'custom', path: ['order_id'], message: 'the target is a new order' });
    p.groups.forEach((g, i) => {
      if (!isGroupIdOf(p.order_id, g.group_id)) ctx.addIssue({ code: 'custom', path: ['groups', i, 'group_id'], message: 'group_id must be order_id:<n>' });
    });
    const ids = new Set(p.lines.map((l) => l.order_item_id));
    if (ids.size !== p.lines.length) ctx.addIssue({ code: 'custom', path: ['lines'], message: 'a line moves once' });
    p.replan.forEach((id, i) => {
      if (!ids.has(id)) ctx.addIssue({ code: 'custom', path: ['replan', i], message: 'not a line of this move' });
    });
  });
export type OrderLinesMovedPayload = z.infer<typeof OrderLinesMovedPayload>;

export const OrderLinesMoved = defineEvent({ eventType: 'OrderLinesMoved', version: 1, payload: OrderLinesMovedPayload });
