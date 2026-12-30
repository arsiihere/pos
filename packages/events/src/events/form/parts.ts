import { z } from 'zod';

// 17 v0.4 §4: what a stored day holds. FROZEN with v1 of the three events (foundation D46): a later change of the form's
// own schema (forms/schema.ts) never touches these; a new type of field is version 2 of the events.

const base = { id: z.string().min(1), label: z.string().min(1), required: z.boolean() };
const Int = z.number().int();
export const StoredFormField = z.discriminatedUnion('type', [
  z.object({ ...base, type: z.literal('tick') }).strict(),
  z.object({ ...base, type: z.literal('number'), unit: z.string().min(1).optional(), min: Int.optional(), max: Int.optional() }).strict(),
  z.object({ ...base, type: z.literal('text') }).strict(),
  z.object({ ...base, type: z.literal('choice'), many: z.boolean(), options: z.array(z.object({ id: z.string().min(1), label: z.string().min(1), needs_note: z.literal(true).optional() }).strict()).min(1) }).strict(),
  z.object({ ...base, type: z.literal('date') }).strict(),
  z.object({ ...base, type: z.literal('time') }).strict(),
]);
export const StoredForm = z
  .object({ form_id: z.string().min(1), rev: Int.positive(), name: z.string().min(1), when: z.enum(['opening', 'closing', 'any']), fields: z.array(StoredFormField).min(1) })
  .strict();
export const StoredFormValue = z.discriminatedUnion('type', [
  z.object({ type: z.literal('tick') }).strict(),
  z.object({ type: z.literal('number'), n: Int }).strict(),
  z.object({ type: z.literal('text'), text: z.string().min(1) }).strict(),
  z.object({ type: z.literal('choice'), ids: z.array(z.string().min(1)).min(1) }).strict(),
  z.object({ type: z.literal('date'), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).strict(),
  z.object({ type: z.literal('time'), time: z.string().regex(/^\d{2}:\d{2}$/) }).strict(),
]);
export const StoredFormAnswer = z.object({ field_id: z.string().min(1), value: StoredFormValue, note: z.string().min(1).optional() }).strict();
