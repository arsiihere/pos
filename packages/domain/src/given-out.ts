import type { Identifier } from './kds.js';

// 24 v0.3 §2: GET /queries/given-out, the dishes given out that can be taken back: the Pass's sheet "Given out" (without
// an order) and the sheet "Take back" (one order).

/** One row = the pieces of one cart line given out in the same step (T-2). */
export interface GivenOutRow {
  order_id: string;
  order_item_ids: string[];
  item_name: string;
  /** live pieces of the row */
  units: number;
  sale_unit: 'piece' | 'g' | 'ml';
  quantity: number | null;
  identifier: Identifier;
  /** the bill is paid */
  paid: boolean;
  given_at: number;
  /** who got it at the Pass, by name; null = marked served only */
  given_to: string | null;
  /** the same for everything given out in the same step */
  together: string;
}

/** T-3: where the row goes back to: the Pass, its station, or `open` (nothing is cooked for it: not given yet); `since` = it stands since then (`done`), else null */
export interface TakeBackRow extends GivenOutRow {
  to: 'done' | 'cooking' | 'open';
  since: number | null;
}

export interface GivenOutBody {
  /** newest first */
  rows: GivenOutRow[];
  /** there are some from before the last hour (not asked for) */
  older: boolean;
}

export interface TakeBackBody {
  order_id: string;
  rows: TakeBackRow[];
  /** T-7: why nothing of the order can be taken back now; `role` = the person has none of the roles set (T-8) */
  refusal: 'cancelled' | 'day_closed' | 'on_trip' | 'billed' | 'role' | null;
  /** T-10: `none` = no OK needed, or the person gives it; `pin` = gives it with their own PIN; `ask` = somebody else says yes */
  ok: 'none' | 'pin' | 'ask';
}
