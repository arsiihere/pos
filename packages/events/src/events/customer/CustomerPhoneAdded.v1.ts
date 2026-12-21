import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { CustomerId, PhoneDigits } from './parts.js';

// ⚠️ 13 v1.1 §6.0 (P): stream 'customer', stream_id = customer_id; time and staff from the envelope.
export const CustomerPhoneAddedPayload = z.object({ customer_id: CustomerId, phone: PhoneDigits }).strict();
export type CustomerPhoneAddedPayload = z.infer<typeof CustomerPhoneAddedPayload>;

export const CustomerPhoneAdded = defineEvent({ eventType: 'CustomerPhoneAdded', version: 1, payload: CustomerPhoneAddedPayload });
