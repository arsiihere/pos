import { z } from 'zod';
import { AlertDetailsBaseV4 } from '../../alerts.js';
import { defineEvent } from '../../registry.js';
import { AlertRaisedPayloadV3 } from './AlertRaised.v3.js';

// 01d v1.2.5 D-3 (04 §4.5, F D46): `details` over the widened AlertDetailsBase (+ disposition). The upcaster
// v3 -> v4 is the identity: a v3 payload has no disposition.
// ⚠️ Changed by 01d v1.3.13 DN-4: over the frozen AlertDetailsBaseV4, so v4's shape never changes.
export const AlertRaisedPayloadV4 = AlertRaisedPayloadV3.extend({
  details: AlertDetailsBaseV4.nullable(),
});
export type AlertRaisedPayloadV4 = z.infer<typeof AlertRaisedPayloadV4>;

export const AlertRaisedV4 = defineEvent({
  eventType: 'AlertRaised',
  version: 4,
  payload: AlertRaisedPayloadV4,
  upcastFromPrevious: (prev) => prev as AlertRaisedPayloadV4,
});
