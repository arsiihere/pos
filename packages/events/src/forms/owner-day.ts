import { z } from 'zod';
import { StoredForm, StoredFormValue } from '../events/form/parts.js';

// 17 v0.4 §6: the optional `forms` of the owner day document (07). Staff are ids; every note and short text has gone
// through `withoutPhone` on the hub, `cut` says that something was taken out.

const obj = <T extends z.ZodRawShape>(shape: T) => z.object(shape).strict();
const Id = z.string().min(1);
const At = z.number().int();
const Count = z.number().int().nonnegative();
const Who = { staff_id: Id.nullable(), at: At };
const Said = { value: StoredFormValue.optional(), note: z.string().min(1).optional(), cut: z.literal(true).optional() };

export const OwnerDayFormsSchema = obj({
  counts: obj({ missing: Count, look: Count, sent: Count }),
  forms: z.array(StoredForm),
  left_out: z.number().int().min(1).optional(),
  /** no `value` and no `cut` = taken back */
  answers: z.array(obj({ form_id: Id, field_id: Id, ...Said, ...Who, changed: obj(Who).optional() })),
  /** by time; the oldest are left out first when the part is too big (`more`) */
  sent: z.array(obj({ submission_id: Id, form_id: Id, rev: z.number().int().positive(), ...Who, changed: obj(Who).optional(), answers: z.array(obj({ field_id: Id, ...Said })).nullable() })),
  more: z.number().int().min(1).optional(),
});
export type OwnerDayForms = z.infer<typeof OwnerDayFormsSchema>;
/** §3 Sizes: the biggest finished part, UTF-8 JSON */
export const OWNER_DAY_FORMS_BYTES_MAX = 512 * 1024;
