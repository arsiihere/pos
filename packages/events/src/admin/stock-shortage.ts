import { z } from 'zod';
import { OwnerShortageSchema } from '../owner-view/owner-day.js';
// 16 v0.2 K-5, K-8, K-9: the owner app's "Stock shortage" of one branch. Browser-safe.

export const StockShortageQuery = z.object({ branch_id: z.string().min(1) });
export const StockShortageDay = z.object({
  business_day_id: z.string(),
  business_date: z.string(),
  /** its place among the sessions of its date; null = the only one */
  session_no: z.number().int().nullable(),
  /** K-5. `no_sheet_late`: a later day has its sheet, or the hub was replaced, so this one can not be closed any more;
   *  `unknown`: an older hub sent the day. */
  state: z.enum(['open', 'no_sheet', 'no_sheet_late', 'sheet', 'unknown']),
  /** only with `sheet` */
  shortage: OwnerShortageSchema.nullable(),
});
export type StockShortageDay = z.infer<typeof StockShortageDay>;
export const StockShortageResponse = z.object({
  data: z.object({
    branch_id: z.string(),
    /** K-5b: there are items to count every day */
    has_items: z.boolean(),
    /** K-5a: when the branch last reported (its own clock), while it is not live (07); else null */
    not_live_since: z.number().nullable(),
    utc_offset_ms: z.number().int().nullable(),
    /** the last 14 business dates, the newest first */
    days: z.array(StockShortageDay),
    /** stock item id → name, archived items too */
    names: z.record(z.string(), z.string()),
  }),
});
export type StockShortageData = z.infer<typeof StockShortageResponse>['data'];
