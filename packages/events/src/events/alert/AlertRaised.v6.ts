import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { AlertRaisedPayloadV5 } from './AlertRaised.v5.js';

// ⚠️ Changed by run 3 reconcile (AlertRaised v6; 01d v1.3.7 §5.4, the single definition; R3-B-1, D5, F D46): the
// persisted permission fields (the permission target arm, `request.base_permission`, `request.range_permission`) take
// the live @pos/domain PERMISSIONS, widened by 01b v1.12 B-5 `hand-over-unpaid` (02b's `hand_over_unpaid` holders right
// stores it in `base_permission`). v1–v5 stay frozen (AlertRaised.v1.ts). A later widening of these enums is v7. The
// upcaster v5 → v6 is the identity: every v5 value is in the wider enum. The kind `hand_over_unpaid` is a string.
// ⚠️ Changed by 13 v1.0 (row D-1, 01d v1.3.43 §5.4): the list v6–v9 were stored with, frozen on 2026-12-18 (D46).
// A permission added later widens AlertRaised v10, never v6–v9.
export const ALERT_RAISED_PERMISSIONS_V6_V9 = [
  'void-item',
  'move-item-to-stock',
  'mark-item-returned',
  'apply-discount',
  'apply-refund',
  'apply-comp',
  'reopen-bill',
  'edit-menu',
  'view-reports',
  'take-order-anywhere',
  'boost-order',
  'approve-void',
  'force-release-table-lock',
  'reprint-ticket',
  'view-audit-log',
  'manage-roles',
  'manage-staff',
  'manage-devices',
  'access-hub-admin',
  'manage-stock',
  'manage-stations',
  'mark-served',
  'take-order',
  'clean-table',
  'set-line-weight',
  'manage-zone-stock',
  'view-customer-contact',
  'run-pass',
  'take-payment',
  'manage-own-shift',
  'close-shift-for-others',
  'skip-blind-count',
  'record-petty-cash',
  'remove-service-charge',
  'close-business-day',
  'open-cash-drawer',
  'remove-comp',
  'close-without-buyer-id',
  'manage-fiscal-settings',
  'hand-over-unpaid',
  'receive-stock',
  'record-waste',
  'count-inventory',
  'close-daily-sheet',
  'reverse-inventory-entry',
] as const;
const Permission = z.enum(ALERT_RAISED_PERMISSIONS_V6_V9);
const Id = z.string().min(1);
// The §3.4 target as stored by v6–v9: alerts.ts AlertTargetSchema with its permission arm on the v6–v9 list.
export const AlertTargetSchemaV6 = z.discriminatedUnion('kind', [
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
const RequestPartV5 = AlertRaisedPayloadV5.shape.request.unwrap();

export const AlertRaisedPayloadV6 = AlertRaisedPayloadV5.extend({
  target: AlertTargetSchemaV6,
  request: RequestPartV5.extend({ base_permission: Permission.nullable(), range_permission: Permission.nullable() }).nullable(),
});
export type AlertRaisedPayloadV6 = z.infer<typeof AlertRaisedPayloadV6>;

export const AlertRaisedV6 = defineEvent({
  eventType: 'AlertRaised',
  version: 6,
  payload: AlertRaisedPayloadV6,
  upcastFromPrevious: (prev) => prev as AlertRaisedPayloadV6,
});
