import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { ALERT_RAISED_PERMISSIONS_V10 } from './permission-lists.js';
import { AlertRaisedPayloadV9 } from './AlertRaised.v9.js';

// ⚠️ Changed by 13 v1.0 (row D-1, 01d v1.3.43 §5.4; F D46): AlertRaised v10 stores its own frozen permission list —
// v6–v9's plus 13's `edit-customer`, `blacklist-customer` and 12's `dispatch-delivery`, `deliver-orders`,
// `settle-rider-cash` — in the permission target arm, `request.base_permission` and `request.range_permission`.
// A permission added later widens v11, never v10. The upcaster v9 -> v10 is the identity: every v9 value is in the list.
export { ALERT_RAISED_PERMISSIONS_V10 };
const Permission = z.enum(ALERT_RAISED_PERMISSIONS_V10);
const Id = z.string().min(1);

// The §3.4 target as stored by v10 (alerts.ts AlertTargetSchema reads this list too).
export const AlertTargetSchemaV10 = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('person'), staff_id: Id }),
  z.object({ kind: z.literal('permission'), permission: Permission, range_of: Id.optional() }),
  z.object({ kind: z.literal('team'), lead_staff_id: Id, depth: z.enum(['direct', 'all']) }),
  z.object({ kind: z.literal('answerers') }),
  z.object({ kind: z.literal('holders_informed') }),
  z.object({ kind: z.literal('managers') }),
  z.object({ kind: z.literal('requester_lead') }),
  z.object({ kind: z.literal('always_on') }),
  z.object({ kind: z.literal('point'), point_id: Id }),
  z.object({ kind: z.literal('table_team'), table_id: Id, depth: z.enum(['owner', 'direct']).optional() }),
  z.object({ kind: z.literal('zone_order_taker'), table_id: Id }),
  z.object({ kind: z.literal('device'), device_id: Id }),
]);

const RequestPartV9 = AlertRaisedPayloadV9.shape.request.unwrap();

export const AlertRaisedPayloadV10 = AlertRaisedPayloadV9.extend({
  target: AlertTargetSchemaV10,
  request: RequestPartV9.extend({ base_permission: Permission.nullable(), range_permission: Permission.nullable() }).nullable(),
});
export type AlertRaisedPayloadV10 = z.infer<typeof AlertRaisedPayloadV10>;

export const AlertRaisedV10 = defineEvent({
  eventType: 'AlertRaised',
  version: 10,
  payload: AlertRaisedPayloadV10,
  upcastFromPrevious: (prev) => prev as AlertRaisedPayloadV10,
});
