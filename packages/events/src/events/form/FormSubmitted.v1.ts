import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { StoredFormAnswer } from './parts.js';

// 17 v0.4 C-17, C-20: a version of a submission: the first of an id is the fill, each later one puts it right, `null` =
// taken back.
export const FormSubmittedPayload = z
  .object({ business_day_id: z.string().min(1), submission_id: z.string().min(1), form_id: z.string().min(1), rev: z.number().int().positive(), answers: z.array(StoredFormAnswer).min(1).nullable() })
  .strict();
export type FormSubmittedPayload = z.infer<typeof FormSubmittedPayload>;

export const FormSubmitted = defineEvent({ eventType: 'FormSubmitted', version: 1, payload: FormSubmittedPayload });
