import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { StoredFormValue } from './parts.js';

// 17 v0.4 C-12, C-16: one field of a shared form; `null` = taken back. Who and when are in the envelope.
export const FormFieldAnsweredPayload = z
  .object({ business_day_id: z.string().min(1), form_id: z.string().min(1), field_id: z.string().min(1), value: StoredFormValue.nullable(), note: z.string().min(1).optional() })
  .strict()
  .refine((p) => p.value !== null || p.note === undefined, { message: 'nothing to note', path: ['note'] });
export type FormFieldAnsweredPayload = z.infer<typeof FormFieldAnsweredPayload>;

export const FormFieldAnswered = defineEvent({ eventType: 'FormFieldAnswered', version: 1, payload: FormFieldAnsweredPayload });
