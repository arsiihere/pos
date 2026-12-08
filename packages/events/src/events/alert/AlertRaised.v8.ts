import { z } from 'zod';
import { AlertDetailsBase } from '../../alerts.js';
import { defineEvent } from '../../registry.js';
import { AlertRaisedPayloadV7 } from './AlertRaised.v7.js';

// ⚠️ 01d v1.3.14 DN-7 (05 v1.0.46 DB-43, DB-44, lead 2026-11-29 DESK fix 3; F D46): `details` over the widened
// AlertDetailsBase (+ requester_discounts_today_minor / _count, counted_minor, expected_minor, note) for 05's discount
// and shift_variance cards. v7 keeps its stored shape (the frozen AlertDetailsBaseV5); the upcaster v7 -> v8 is the
// identity on `details`: a v7 payload has none of the keys.
export const AlertRaisedPayloadV8 = AlertRaisedPayloadV7.extend({
  details: AlertDetailsBase.nullable(),
});
export type AlertRaisedPayloadV8 = z.infer<typeof AlertRaisedPayloadV8>;

export const AlertRaisedV8 = defineEvent({
  eventType: 'AlertRaised',
  version: 8,
  payload: AlertRaisedPayloadV8,
  upcastFromPrevious: (prev) => prev as AlertRaisedPayloadV8,
});
