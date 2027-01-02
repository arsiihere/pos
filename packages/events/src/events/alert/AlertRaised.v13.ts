import { z } from 'zod';
import { AlertDetailsBase } from '../../alerts.js';
import { defineEvent } from '../../registry.js';
import { AlertRaisedPayloadV12 } from './AlertRaised.v12.js';

// ⚠️ Changed by 03b v1.0.55 (rows KR4-3, KR4-5; F D46): `details` over the widened AlertDetailsBase (+ late_since_ms,
// late_more, late_why, for "Running late" and the late dish notice). v11 and v12 keep their stored shape (the frozen
// AlertDetailsBaseV7); the permission list stays v12's. The upcaster v12 -> v13 is the identity: no v12 payload has them.
export const AlertRaisedPayloadV13 = AlertRaisedPayloadV12.extend({
  details: AlertDetailsBase.nullable(),
});
export type AlertRaisedPayloadV13 = z.infer<typeof AlertRaisedPayloadV13>;

export const AlertRaisedV13 = defineEvent({
  eventType: 'AlertRaised',
  version: 13,
  payload: AlertRaisedPayloadV13,
  upcastFromPrevious: (prev) => prev as AlertRaisedPayloadV13,
});
