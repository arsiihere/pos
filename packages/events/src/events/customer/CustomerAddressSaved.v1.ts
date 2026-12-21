import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { AddressLabel, CustomerId } from './parts.js';

// ⚠️ 13 v1.1 §6.0 (P): stream 'customer', stream_id = customer_id; time and staff from the envelope.
export const CustomerAddressSavedPayload = z.object({
    customer_id: CustomerId,
    address_id: z.string().min(1),
    label: AddressLabel,
    area_id: z.string().min(1).nullable(),
    area_name: z.string().min(1).max(60).nullable(),
    has_landmark: z.boolean(),
    mode: z.enum(['add', 'replace']),
  }).strict();
export type CustomerAddressSavedPayload = z.infer<typeof CustomerAddressSavedPayload>;

export const CustomerAddressSaved = defineEvent({ eventType: 'CustomerAddressSaved', version: 1, payload: CustomerAddressSavedPayload });
