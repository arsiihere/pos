import { z } from 'zod';
import { defineEvent } from '../../registry.js';
import { StoredForm } from './parts.js';

// 17 v0.4 C-7, C-8, C-10: the day's own copy of the forms. At Start day all opening and closing forms (and how many could
// not be read); later one any-time form, before the first submission of its `rev`.
export const DayFormsTakenPayload = z.object({ business_day_id: z.string().min(1), forms: z.array(StoredForm), left_out: z.number().int().min(1).optional() }).strict();
export type DayFormsTakenPayload = z.infer<typeof DayFormsTakenPayload>;

export const DayFormsTaken = defineEvent({ eventType: 'DayFormsTaken', version: 1, payload: DayFormsTakenPayload });
