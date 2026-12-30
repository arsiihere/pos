import { OWNER_STOCK_WHY } from '@pos/domain';
import { z } from 'zod';
// 15 v0.4 O-45 to O-47: the owner app's "Money in stock" of one branch. Quantities in the item's stock unit, money in
// paisa; null = not known, never 0. Browser-safe.

const Count = z.number().int().nonnegative();

export const StockMoneyQuery = z.object({ branch_id: z.string().min(1) });
export const StockMoneyRow = z.object({
  stock_item_id: z.string(),
  name: z.string(),
  stock_unit: z.enum(['g', 'ml', 'piece']),
  there: Count,
  /** the day of its last count */
  counted: z.string().nullable(),
  /** what the dishes use of it: `not_known` = no recipe uses it; `few_days` = fewer than 7 sale days */
  use: z.enum(['known', 'few_days', 'not_known']),
  /** whole days of goods; null = the use is not known, or nothing was used */
  days: Count.nullable(),
  per_day: Count.nullable(),
  /** a dish with an incomplete recipe uses it too */
  more_used: z.boolean(),
  /** the limit that works for it (O-45) */
  limit: z.union([z.object({ max: Count }), z.object({ days: Count })]).nullable(),
  too_much: Count,
  too_much_minor: Count.nullable(),
  all_minor: Count.nullable(),
  /** the last rate asked for it, by any supplier: paisa per kg, litre or piece */
  rate: z.object({ business_date: z.string(), rate_minor: Count }).nullable(),
});
export type StockMoneyRow = z.infer<typeof StockMoneyRow>;

export const StockMoneyResponse = z.object({
  data: z.object({
    branch_id: z.string(),
    /** when the hub worked it out (its own clock); null = the branch has not sent it */
    at: z.number().nullable(),
    utc_offset_ms: z.number().int().nullable(),
    /** as 16 K-5a: when the branch last reported, while it is not live (07); else null */
    not_live_since: z.number().nullable(),
    dishes_left_out: Count,
    /** of the rows `above` that have a rate; null = none has */
    sum_minor: Count.nullable(),
    /** the rows `above` without one */
    sum_unpriced: Count,
    /** the part of the sum that stands on a count whose later use is not known */
    sum_maybe_less_minor: Count,
    /** the items with a limit that works */
    limited: Count,
    /** above their limit, the most rupees first */
    above: z.array(StockMoneyRow),
    /** without a limit that works, the most rupees first */
    no_limit: z.array(StockMoneyRow),
    not_known: z.array(z.object({ stock_item_id: z.string(), name: z.string(), why: z.enum(OWNER_STOCK_WHY) })),
  }),
});
export type StockMoneyData = z.infer<typeof StockMoneyResponse>['data'];
