import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { ALERT_RAISED_PERMISSIONS_V12 } from './permission-lists.js';
import { AlertRaisedPayloadV11 } from './AlertRaised.v11.js';

// ⚠️ Changed by 05 v1.0.103 (row FB-13, owner 2026-12-20; F D46): AlertRaised v12 stores its own frozen permission list —
// v10's plus `close-bill-system-only` and `fiscalize-invoice-later` (the approval rights of 05's `close_system_only` and
// `fiscalize_later` request kinds) — in the permission target arm, `request.base_permission` and
// `request.range_permission`. v10 / v11 keep their list. The upcaster v11 -> v12 is the identity: every v11 value is in it.
export { ALERT_RAISED_PERMISSIONS_V12 };
const Permission = z.enum(ALERT_RAISED_PERMISSIONS_V12);
const Id = z.string().min(1);

// The §3.4 target as stored by v12 (alerts.ts AlertTargetSchema reads this list too).
export const AlertTargetSchemaV12 = z.discriminatedUnion('kind', [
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

const RequestPartV11 = AlertRaisedPayloadV11.shape.request.unwrap();

export const AlertRaisedPayloadV12 = AlertRaisedPayloadV11.extend({
  target: AlertTargetSchemaV12,
  request: RequestPartV11.extend({ base_permission: Permission.nullable(), range_permission: Permission.nullable() }).nullable(),
});
export type AlertRaisedPayloadV12 = z.infer<typeof AlertRaisedPayloadV12>;

export const AlertRaisedV12 = defineEvent({
  eventType: 'AlertRaised',
  version: 12,
  payload: AlertRaisedPayloadV12,
  upcastFromPrevious: (prev) => prev as AlertRaisedPayloadV12,
});
