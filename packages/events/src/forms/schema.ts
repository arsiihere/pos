import { FORM_FIELDS_MAX, FORM_LABEL_MAX, FORM_NAME_MAX, FORM_NUMBER_MAX, FORM_OPTION_MAX, FORM_OPTIONS_MAX, FORM_OPTIONS_MIN, FORM_PART_ID, FORM_UNIT_MAX, FORM_WHENS, FORMS_MAX, formLine, type Form, type FormField, type FormValue } from '@pos/domain';
import { z } from 'zod';

// 17 v0.4 §3 "The one schema": a form as the owner makes it, used by the cloud, the hub, the staff page and the owner app.
// The events have frozen schemas of their own (events/form/parts.ts).

const line = (max: number) => z.string().trim().refine((s) => formLine(s, max), { message: `1 to ${max} characters` });
const PartId = z.string().regex(FORM_PART_ID);
const Limit = z.number().int().min(-FORM_NUMBER_MAX).max(FORM_NUMBER_MAX);
const base = { id: PartId, label: line(FORM_LABEL_MAX), required: z.boolean() };
const unique = (ids: readonly string[]): boolean => new Set(ids).size === ids.length;

export const FormFieldSchema = z.discriminatedUnion('type', [
  z.object({ ...base, type: z.literal('tick') }).strict(),
  z
    .object({ ...base, type: z.literal('number'), unit: line(FORM_UNIT_MAX).optional(), min: Limit.optional(), max: Limit.optional() })
    .strict()
    .refine((f) => f.min === undefined || f.max === undefined || f.min <= f.max, { message: 'the lowest is above the highest', path: ['min'] }),
  z.object({ ...base, type: z.literal('text') }).strict(),
  z
    .object({
      ...base,
      type: z.literal('choice'),
      many: z.boolean(),
      options: z.array(z.object({ id: PartId, label: line(FORM_OPTION_MAX), needs_note: z.literal(true).optional() }).strict()).min(FORM_OPTIONS_MIN).max(FORM_OPTIONS_MAX),
    })
    .strict(),
  z.object({ ...base, type: z.literal('date') }).strict(),
  z.object({ ...base, type: z.literal('time') }).strict(),
]) satisfies z.ZodType<FormField>;

/** C-5: field and option ids are unique in the form */
const partIds = (fields: readonly FormField[]): string[] => fields.flatMap((f) => [f.id, ...(f.type === 'choice' ? f.options.map((o) => o.id) : [])]);
const FormShape = z
  .object({
    form_id: z.ulid(),
    rev: z.number().int().positive(),
    name: line(FORM_NAME_MAX),
    when: z.enum(FORM_WHENS),
    fields: z.array(FormFieldSchema).min(1).max(FORM_FIELDS_MAX),
  })
  .strict();
const ids = { message: 'an id twice in one form', path: ['fields'] };
export const FormSchema = FormShape.refine((f) => unique(partIds(f.fields)), ids) satisfies z.ZodType<Form>;

export const FormValueSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('tick') }).strict(),
  z.object({ type: z.literal('number'), n: z.number().int() }).strict(),
  z.object({ type: z.literal('text'), text: z.string().trim() }).strict(),
  z.object({ type: z.literal('choice'), ids: z.array(z.string()).max(FORM_OPTIONS_MAX) }).strict(),
  z.object({ type: z.literal('date'), date: z.string() }).strict(),
  z.object({ type: z.literal('time'), time: z.string() }).strict(),
]) satisfies z.ZodType<FormValue>;

/** no TextEncoder in this package's types; JSON.stringify escapes a lone surrogate, so none is left here */
export function utf8Bytes(s: string): number {
  let n = 0;
  for (const c of s) {
    const p = c.codePointAt(0)!;
    n += p < 0x80 ? 1 : p < 0x800 ? 2 : p < 0x10000 ? 3 : 4;
  }
  return n;
}

/** C-6: all forms of a branch together, UTF-8 JSON; `rev` is the cloud's and does not count, so the page and the cloud agree */
export const FORMS_BYTES_MAX = 64 * 1024;
export const formsBytes = (forms: readonly Omit<Form, 'rev'>[]): number => utf8Bytes(JSON.stringify(forms.map((f) => ({ ...f, rev: undefined }))));

export const BranchForms = z.array(FormSchema).max(FORMS_MAX);
/** as the owner app sends them: `rev` is ignored on the way in */
export const TypedBranchForms = z
  .array(FormShape.extend({ rev: z.unknown().optional() }).transform((f) => ({ form_id: f.form_id, name: f.name, when: f.when, fields: f.fields })).refine((f) => unique(partIds(f.fields)), ids))
  .max(FORMS_MAX)
  .refine((fs) => unique(fs.map((f) => f.form_id)), { message: 'a form twice' })
  .refine((fs) => formsBytes(fs) <= FORMS_BYTES_MAX, { message: 'too_big' });
