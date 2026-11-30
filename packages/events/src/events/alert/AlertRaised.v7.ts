import { z } from 'zod';
import { AlertDetailsBaseV5 } from '../../alerts.js';
import { defineEvent } from '../../registry.js';
import { AlertRaisedPayloadV6 } from './AlertRaised.v6.js';

// ⚠️ 01d v1.3.13 DN-4 (05 v1.0.41 DB-7, owner R5; F D46): `details` over the widened AlertDetailsBase (+ total,
// percent_bp) for 05's discount and return_items cards. v1 – v6 keep their stored shapes (v4 – v6 over the frozen
// AlertDetailsBaseV4); the upcaster v6 -> v7 is the identity on `details`: a v6 payload has neither key.
export const AlertRaisedPayloadV7 = AlertRaisedPayloadV6.extend({
  details: AlertDetailsBaseV5.nullable(), // ⚠️ 01d v1.3.14 DN-7: the frozen V5 (v8 carries the widened base)
});
export type AlertRaisedPayloadV7 = z.infer<typeof AlertRaisedPayloadV7>;

export const AlertRaisedV7 = defineEvent({
  eventType: 'AlertRaised',
  version: 7,
  payload: AlertRaisedPayloadV7,
  upcastFromPrevious: (prev) => prev as AlertRaisedPayloadV7,
});
