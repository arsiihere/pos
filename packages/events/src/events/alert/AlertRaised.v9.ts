import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { AlertRaisedPayloadV8 } from './AlertRaised.v8.js';

// ⚠️ 01d v1.3.15 DN-8 (05 v1.0.47 R-Q5, QA-7; lead + owner 2026-11-29 DESK QA1; F D46): a request may name a
// **beneficiary** (`request.beneficiary_staff_id`, the person the money goes to: 05's petty advance recipient, the
// settle's advance holder), stored with the request. Neither the requester nor the beneficiary answers (§3.3 rule 5).
// Optional: absent = none. v8 keeps its stored shape; the upcaster v8 -> v9 is the identity (a v8 request has no key).
const RequestPartV8 = AlertRaisedPayloadV8.shape.request.unwrap();

export const AlertRaisedPayloadV9 = AlertRaisedPayloadV8.extend({
  request: RequestPartV8.extend({ beneficiary_staff_id: z.string().min(1).optional() }).nullable(),
});
export type AlertRaisedPayloadV9 = z.infer<typeof AlertRaisedPayloadV9>;

export const AlertRaisedV9 = defineEvent({
  eventType: 'AlertRaised',
  version: 9,
  payload: AlertRaisedPayloadV9,
  upcastFromPrevious: (prev) => prev as AlertRaisedPayloadV9,
});
