import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { CustomerId, PhoneDigits } from './parts.js';

// ⚠️ 13 v1.1 §6.0 (P): stream 'customer', stream_id = customer_id; time and staff from the envelope.
export const CustomerPhoneRemovedPayload = z.object({ customer_id: CustomerId, phone: PhoneDigits }).strict();
export type CustomerPhoneRemovedPayload = z.infer<typeof CustomerPhoneRemovedPayload>;

export const CustomerPhoneRemoved = defineEvent({ eventType: 'CustomerPhoneRemoved', version: 1, payload: CustomerPhoneRemovedPayload });
