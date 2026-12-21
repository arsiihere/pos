import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { CustomerId, PhoneDigits } from './parts.js';

// ⚠️ 13 v1.1 §6.0 (P): stream 'customer', stream_id = customer_id; time and staff from the envelope.
export const CustomerPrimaryPhoneSetPayload = z.object({ customer_id: CustomerId, phone: PhoneDigits }).strict();
export type CustomerPrimaryPhoneSetPayload = z.infer<typeof CustomerPrimaryPhoneSetPayload>;

export const CustomerPrimaryPhoneSet = defineEvent({ eventType: 'CustomerPrimaryPhoneSet', version: 1, payload: CustomerPrimaryPhoneSetPayload });
