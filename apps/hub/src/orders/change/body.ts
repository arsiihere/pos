import { parsePhone } from '@pos/domain';
import { z } from 'zod';
import { DeliveryPayload } from '../delivery-submit.js';

// 21 §4: the body of `POST /queries/order-change-preview` and of `ChangeOrder`.
const Id = z.string().min(1);
const Phone = z
  .string()
  .refine((p) => parsePhone(p) !== null, 'phone must be 10–13 digits (+, spaces and dashes allowed)')
  .transform((p) => parsePhone(p)!);
const Name = z.string().trim().min(1).max(40);

const To = z
  .object({
    /** a free table with `party_size`, or an occupied one with its `seating_id` */
    table: z.object({ table_id: Id, seating_id: Id.optional(), party_size: z.number().int().min(1).max(50).optional() }).strict().optional(),
    takeaway: z
      .union([z.object({ order_id: Id }).strict(), z.object({ customer_name: Name.optional(), phone: Phone.optional(), pickup_at_ms: z.number().int().nullable().optional() }).strict()])
      .optional(),
    parking: z
      .object({ car_number: z.string().regex(/^[A-Za-z0-9 -]{2,12}$/), car_type: z.enum(['sedan', 'mini', 'large']), phone: Phone.optional() })
      .strict()
      .optional(),
    delivery: z
      .union([
        z.object({ order_id: Id }).strict(),
        DeliveryPayload(Phone).refine((d) => (d.address_id === undefined) !== (d.address_text === undefined), { path: ['address_id'], message: 'exactly one of address_id, address_text' }),
      ])
      .optional(),
  })
  .strict()
  .refine((to) => Object.values(to).filter((x) => x !== undefined).length === 1, { message: 'exactly one target' });

export const ChangeBody = z
  .object({
    from: z.object({ order_ids: z.array(Id).min(1).max(40) }).strict(),
    lines: z.union([z.literal('all'), z.array(z.object({ order_item_id: Id, units: z.number().int().min(1).optional() }).strict()).min(1).max(100)]),
    to: To,
    /** R-18 */
    held: z.enum(['send', 'drop']).optional(),
    /** R-21 */
    free_table: z.boolean().optional(),
    /** R-4: the dishes of the question the guest does not have */
    guest_has_not: z.array(Id).max(200).optional(),
    /** R-6, only where the setting is "staff chooses" */
    started_price: z.enum(['old', 'new']).optional(),
  })
  .strict();
export type ChangeBody = z.infer<typeof ChangeBody>;

/** The command: what the sheet showed comes back as `seen`. */
export const ChangeOrderPayload = ChangeBody.extend({ seen: z.string().min(1) }).strict();
export type ChangeOrderPayload = z.infer<typeof ChangeOrderPayload>;
