import { z } from 'zod';
import { SupplierEntryId, SupplierMinor } from '../events/supplier/parts.js';

// 15 v0.3 §3.5, §6: petty cash joined to deliveries, shared by the hub and apps/client (zod only). A join moves no money.

/** O-31. `seen_left_minor`: what the form showed as left of the entry. */
export const JoinPettyCashPayload = z
  .object({
    join_id: SupplierEntryId,
    entry_id: z.string().min(1).max(64),
    seen_left_minor: z.number().int().min(0),
    parts: z
      .array(z.object({ bill_id: SupplierEntryId, amount_minor: SupplierMinor }).strict())
      .max(20)
      .refine((parts) => new Set(parts.map((p) => p.bill_id)).size === parts.length, 'one part per delivery'),
    /** "The rest is not goods" */
    rest_other: z.boolean(),
    confirm_advance: z.boolean().optional(),
  })
  .strict()
  .refine((p) => p.parts.length > 0 || p.rest_other, { path: ['parts'], message: 'a delivery, or the rest is not goods' });
export type JoinPettyCashPayload = z.infer<typeof JoinPettyCashPayload>;
export const JoinPettyCashResult = z.object({ join_id: z.string(), left_minor: z.number().int() });
export type JoinPettyCashResult = z.infer<typeof JoinPettyCashResult>;

/** O-33 */
export const UnjoinPettyCashPayload = z.object({ join_id: SupplierEntryId, note: z.string().trim().min(1).max(200) }).strict();
export type UnjoinPettyCashPayload = z.infer<typeof UnjoinPettyCashPayload>;

/** 409 `PETTY_CASH_CHANGED`: what is left now, and who joined or undid something of this entry last, by name. */
export const PettyCashChangedDetails = z.object({ left_minor: z.number().int(), by: z.string().nullable(), at: z.number().nullable() });
export type PettyCashChangedDetails = z.infer<typeof PettyCashChangedDetails>;

/** What an entry is called: an advance by the person, the rest by its category. */
const Entry = {
  entry_id: z.string(),
  kind: z.enum(['out', 'advance']),
  category_name: z.string().nullable(),
  person_name: z.string().nullable(),
  /** the business date; a settled advance: the day it was given */
  date: z.string(),
  given_minor: z.number().int(),
  spent_minor: z.number().int(),
  /** what was written with it: "Paid to", else its note */
  words: z.string().nullish(),
};
const Items = z.array(z.object({ name: z.string(), unit_name: z.string(), qty_num: z.number().int(), qty_den: z.number().int() }));
const Delivery = {
  bill_id: z.string(),
  date: z.string(),
  supplier_id: z.string().nullable(),
  supplier_name: z.string().nullable(),
  items: Items,
  /** null: from before orders were kept */
  order_no: z.number().int().nullable(),
  /** O-21: every order it came for, the lowest first */
  order_nos: z.array(z.number().int()).optional(),
  made_afterwards: z.boolean(),
};

export const PettyEntryLeft = z.object({ ...Entry, left_minor: z.number().int() });
export type PettyEntryLeft = z.infer<typeof PettyEntryLeft>;
export const PettyDelivery = z.object({
  ...Delivery,
  /** after its reductions; null = to follow, and nothing can be joined before it is written */
  amount_minor: z.number().int().nullable(),
  /** what is not joined yet; null = to follow */
  left_minor: z.number().int().nullable(),
  /** O-35: in "Deliveries, payment not known" */
  not_known: z.boolean(),
});
export type PettyDelivery = z.infer<typeof PettyDelivery>;
export const PettyJoin = z.object({
  join_id: z.string(),
  entry: z.object(Entry),
  at: z.number(),
  by_name: z.string().nullable(),
  /** `gone`: the delivery was undone and its part is free again */
  parts: z.array(z.object({ ...Delivery, amount_minor: z.number().int(), gone: z.boolean() })),
  rest_other_minor: z.number().int(),
  undone: z.object({ by_name: z.string().nullable(), at: z.number(), note: z.string().nullable() }).nullable(),
});
export type PettyJoin = z.infer<typeof PettyJoin>;

/** O-35: the last 60 days. */
export const PettyJoinsResponse = z.object({
  today: z.string(),
  /** O-30: a category is ticked "Goods" in the owner app */
  goods_chosen: z.boolean(),
  entries: z.array(PettyEntryLeft),
  deliveries: z.array(PettyDelivery),
  joins: z.array(PettyJoin),
});
export type PettyJoinsResponse = z.infer<typeof PettyJoinsResponse>;
