import { FORM_FIELDS_MAX, FORM_NOTE_MAX } from '@pos/domain';
import { z } from 'zod';
import { FormSchema, FormValueSchema } from './schema.js';

// 17 v0.4 §5: the two commands and the two reads of the forms on the hub, shared by the hub and apps/client.

const Id = z.string().min(1).max(64);
/** trimmed; empty = no note */
const TypedNote = z.string().trim().max(FORM_NOTE_MAX * 2).transform((s) => (s === '' ? undefined : s)).optional();

export const AnswerFormFieldPayload = z
  .object({ business_day_id: Id, form_id: Id, field_id: Id, value: FormValueSchema.nullable(), note: TypedNote, seen_at: z.number().int().optional() })
  .strict();
export type AnswerFormFieldRequest = z.input<typeof AnswerFormFieldPayload>;

const TypedAnswer = z.object({ field_id: Id, value: FormValueSchema, note: TypedNote }).strict();
export const SubmitFormPayload = z
  .object({
    business_day_id: Id,
    submission_id: z.ulid(),
    form_id: Id,
    rev: z.number().int().positive(),
    /** C-19: the versions of this submission the page has seen, 0 for a new one */
    seen: z.number().int().nonnegative(),
    answers: z.array(TypedAnswer).max(FORM_FIELDS_MAX).nullable(),
  })
  .strict();
export type SubmitFormRequest = z.input<typeof SubmitFormPayload>;
export const FormChangedResult = z.object({ changed: z.boolean() });

const At = z.number().int();
const Name = z.string().nullable();
const Changed = z.object({ name: Name, at: At }).nullable();
/** `value: null` = taken back, by whom and when in `changed` */
export const FormAnswerWire = z.object({ field_id: z.string(), value: FormValueSchema.nullable(), note: z.string().nullable(), name: Name, at: At, changed: Changed });
export type FormAnswerWire = z.infer<typeof FormAnswerWire>;
const Count = z.number().int().nonnegative();

export const SharedFormWire = z.object({ kind: z.literal('shared'), form: FormSchema, can_fill: z.boolean(), missing: Count, look: Count, answers: z.array(FormAnswerWire) });
export type SharedFormWire = z.infer<typeof SharedFormWire>;
export const AnyFormWire = z.object({ kind: z.literal('any'), form: FormSchema, can_fill: z.boolean(), sent: Count, last: z.object({ name: Name, at: At }).nullable() });
export type AnyFormWire = z.infer<typeof AnyFormWire>;

export const FormsResponse = z.object({
  data: z
    .object({
      business_day_id: z.string(),
      business_date: z.string(),
      session_no: z.number().int(),
      state: z.enum(['open', 'closed']),
      /** C-10: forms that could not be read, in the day's copy and in the settings */
      left_out: Count,
      forms: z.array(z.discriminatedUnion('kind', [SharedFormWire, AnyFormWire])),
    })
    .nullable(),
});
export type FormsData = NonNullable<z.infer<typeof FormsResponse>['data']>;

export const FormSubmissionWire = z.object({
  submission_id: z.string(),
  form: FormSchema,
  versions: z.number().int().positive(),
  name: Name,
  at: At,
  changed: Changed,
  answers: z.array(z.object({ field_id: z.string(), value: FormValueSchema, note: z.string().optional() })).nullable(),
});
export type FormSubmissionWire = z.infer<typeof FormSubmissionWire>;
export const FormSubmissionsResponse = z.object({ data: z.object({ business_day_id: z.string(), submissions: z.array(FormSubmissionWire) }).nullable() });
