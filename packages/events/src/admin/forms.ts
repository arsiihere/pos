import { z } from 'zod';
import { OwnerDayFormsSchema } from '../forms/owner-day.js';
import { BranchForms, TypedBranchForms } from '../forms/schema.js';

// 17 v0.4 §6: "Tasks and forms" of the owner app: making the forms of one branch, and reading the last 14 days.

export const PutBranchFormsBody = z.object({ expected_version: z.number().int().nonnegative(), forms: TypedBranchForms }).strict();
export type PutBranchFormsRequest = z.input<typeof PutBranchFormsBody>;
export const BranchFormsResponse = z.object({ data: z.object({ forms: BranchForms, version: z.number().int().nonnegative() }) });
export type BranchFormsData = z.infer<typeof BranchFormsResponse>['data'];

const Day = {
  business_day_id: z.string(),
  business_date: z.string(),
  /** null = the only day of its date (as 16 K-8) */
  session_no: z.number().int().nullable(),
  state: z.enum(['open', 'closed']),
};
export const FormDaysQuery = z.object({ branch_id: z.string().min(1) }).strict();
export const FormDaysResponse = z.object({
  data: z.object({
    /** when the branch last reported; null = no day yet */
    as_of: z.number().int().nullable(),
    utc_offset_ms: z.number().int().nullable(),
    days: z.array(
      z.object({
        ...Day,
        /** `unknown` = an older hub, or not built (t-32); `none` = no form was used (t-31) */
        forms: z.enum(['known', 'none', 'unknown']),
        counts: OwnerDayFormsSchema.shape.counts.nullable(),
        /** a form at opening or at closing was there: only then "All filled" says something (t-26) */
        shared: z.boolean(),
        left_out: z.number().int().nonnegative(),
      }),
    ),
  }),
});
export type FormDaysData = z.infer<typeof FormDaysResponse>['data'];

export const FormDayResponse = z.object({
  data: z.object({
    ...Day,
    as_of: z.number().int().nullable(),
    utc_offset_ms: z.number().int().nullable(),
    /** C-33: what can still be filled: opening while the day is open, closing until the next day */
    can_fill: z.object({ opening: z.boolean(), closing: z.boolean() }),
    /** absent = not known (t-32); null = no form was used (t-31) */
    forms: OwnerDayFormsSchema.nullable().optional(),
    names: z.record(z.string(), z.string()),
  }),
});
export type FormDayData = z.infer<typeof FormDayResponse>['data'];
