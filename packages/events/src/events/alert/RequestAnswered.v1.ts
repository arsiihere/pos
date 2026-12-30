import { z } from 'zod';
import { AnswerMethodSchema, DecisionValuesSchema, RequestDecisionSchema } from '../../alerts.js';
import { defineEvent } from '../../registry.js';

// 01d §4.2: on_requester_device = device_id equals the alert's raised_device_id. Never carries the PIN.
export const RequestAnsweredPayload = z.object({
  alert_id: z.string(),
  decision: RequestDecisionSchema,
  answerer_staff_id: z.string(),
  method: AnswerMethodSchema,
  device_id: z.string(),
  on_requester_device: z.boolean(),
  // ⚠️ Changed by 12 v1.3 (row D-1 b; 01d v1.3.44, R29 additive, no version bump): the answer's decision_values
  // (rider_short approve only); absent on every other answer.
  // ⚠️ Changed by 12r v0.9 (row K-2; 01d v1.3.49, additive): or `door_payment_return`'s `cash_whose`.
  decision_values: DecisionValuesSchema.optional(),
});
export type RequestAnsweredPayload = z.infer<typeof RequestAnsweredPayload>;

export const RequestAnswered = defineEvent({
  eventType: 'RequestAnswered',
  version: 1,
  payload: RequestAnsweredPayload,
});
