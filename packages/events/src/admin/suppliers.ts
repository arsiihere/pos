import { LOWERED, SUPPLIER_LATE_AFTER } from '@pos/domain';
import { z } from 'zod';
import { SupplierDate, SupplierId, TypedSupplierName } from '../events/supplier/parts.js';
import { SupplierBillWire, SupplierLineWire, SupplierOwed, SupplierWire } from '../suppliers/wire.js';

// 14 v0.3 P-1, P-31, P-33: the owner app's suppliers of one branch: the list, whom we owe, a supplier's page and what
// lowered a debt without cash from the drawer. The phone is returned only here.

const BranchId = z.string().min(1);
export const SupplierCadence = z.enum(['daily', 'weekly', 'monthly']);
export type SupplierCadence = z.infer<typeof SupplierCadence>;
export const supplierLatePreset = (cadence: SupplierCadence): number => SUPPLIER_LATE_AFTER[cadence];

// spaces and dashes removed, then an optional leading + and 7–19 digits (as Meal people)
const Phone = z
  .string()
  .transform((s) => s.replace(/[ -]/g, ''))
  .pipe(z.string().regex(/^\+?[0-9]{7,19}$/, { message: 'a phone number of 7–19 digits, an optional leading +' }));
const LateAfter = z.number().int().min(1).max(365);

export const CreateOwnerSupplierBody = z.object({ branch_id: BranchId, name: TypedSupplierName, phone: Phone.nullable(), cadence: SupplierCadence, late_after_days: LateAfter }).strict();
export type CreateOwnerSupplierRequest = z.input<typeof CreateOwnerSupplierBody>;
export const PatchOwnerSupplierBody = z
  .object({ branch_id: BranchId, name: TypedSupplierName.optional(), phone: Phone.nullable().optional(), cadence: SupplierCadence.optional(), late_after_days: LateAfter.optional(), active: z.boolean().optional() })
  .strict()
  .refine((b) => Object.keys(b).length > 1, { message: 'at least one field is required' });
export type PatchOwnerSupplierRequest = z.input<typeof PatchOwnerSupplierBody>;
export const OwnerSupplier = SupplierWire.extend({ phone: z.string().nullable() });
export type OwnerSupplier = z.infer<typeof OwnerSupplier>;
export const OwnerSupplierResponse = z.object({ data: z.object({ supplier: OwnerSupplier }) });

/** P-32: `loading` = the lines are still on their way; `behind` = for more than an hour. */
const Freshness = { as_of: z.number().nullable(), state: z.enum(['ok', 'loading', 'behind']) };

export const OwnerSuppliersQuery = z.object({ branch_id: BranchId });
export const OwnerSupplierRow = SupplierOwed.omit({ waiting: true }).extend({
  phone: z.string().nullable(),
  /** P-3: another one of this branch has the same name */
  same_name: z.boolean(),
});
export type OwnerSupplierRow = z.infer<typeof OwnerSupplierRow>;
export const OwnerSuppliersResponse = z.object({
  data: z.object({
    branch_id: z.string(),
    today: z.string(),
    ...Freshness,
    total_owed_minor: z.number().int(),
    total_advance_minor: z.number().int(),
    to_follow: z.number().int(),
    suppliers: z.array(OwnerSupplierRow),
  }),
});
export type OwnerSuppliersData = z.infer<typeof OwnerSuppliersResponse>['data'];

const Period = { from: SupplierDate, to: SupplierDate };
const inOrder = (q: { from: string; to: string }): boolean => q.from <= q.to;
export const OwnerStatementQuery = z.object({ branch_id: BranchId, supplier_id: SupplierId, ...Period }).refine(inOrder, { path: ['to'], message: 'to is before from' });
export const OwnerStatementResponse = z.object({
  data: z.object({
    supplier: OwnerSupplier,
    today: z.string(),
    ...Freshness,
    from: z.string(),
    to: z.string(),
    before_minor: z.number().int(),
    after_minor: z.number().int(),
    balance_minor: z.number().int(),
    rows: z.array(SupplierLineWire),
    bills: z.array(SupplierBillWire.pick({ bill_id: true, date: true, amount_minor: true, open_minor: true, state: true, late: true })),
  }),
});
export type OwnerStatementData = z.infer<typeof OwnerStatementResponse>['data'];

export const OwnerLoweredQuery = z.object({ branch_id: BranchId, ...Period }).refine(inOrder, { path: ['to'], message: 'to is before from' });
export const OwnerLoweredRow = z.object({
  line_id: z.string(),
  what: z.enum(LOWERED),
  supplier_id: z.string(),
  supplier_name: z.string(),
  amount_minor: z.number().int(),
  /** the day it was written, and the day it is about when that is another one */
  written_on: z.string(),
  date: z.string(),
  by_name: z.string().nullable(),
  note: z.string().nullable(),
  /** taken back since */
  undone: z.boolean(),
});
export type OwnerLoweredRow = z.infer<typeof OwnerLoweredRow>;
export const OwnerLoweredResponse = z.object({ data: z.object({ today: z.string(), ...Freshness, rows: z.array(OwnerLoweredRow) }) });
export type OwnerLoweredData = z.infer<typeof OwnerLoweredResponse>['data'];
