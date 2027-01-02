import type { CompCategory } from '@pos/domain';

// 08 v1.4 Part C §6.5, §6.6: the wire shapes of the hub admin Food cost reads, field names verbatim from the spec, so
// the hub queries (task q2, `apps/hub/src/inventory/queries/food-cost.ts`) match them. Money is integer minor units.
// Where §6.6 names a field without a type, the type is q2's (AD-39): `revenue_minor` is a decimal string in `totals` and
// `items[]` (§6.4's form) and a number in `uncovered_top`; `line_kind` is a plain string.

/** §6.5 `GET /admin/queries/food-cost-days`: newest first, at most 62 days. No figures. */
export interface FoodCostDays {
  days: FoodCostDayRef[];
}

export interface FoodCostDayRef {
  business_day_id: string;
  business_date: string;
  closed: boolean;
}

/** §6.6 `uncovered_top[].reason` (C17, owner Q-4), in q2's order (the first that applies wins). `recipe_not_in_config`
 *  (owner 2026-12-08, AD-44): the line's `costed` row names a recipe version the applied config no longer holds. */
export type UncoveredReason = 'no_cost_row' | 'item_no_recipe' | 'option_no_recipe' | 'recipe_not_in_config' | 'partial_cost';

/** §6.6 `GET /admin/queries/food-cost-day?business_day_id=…`. An open day is answered with `closed: false`. */
export interface FoodCostDay {
  business_day_id: string;
  business_date: string;
  closed: boolean;
  cost_label: 'menu';
  totals: FoodCostTotals;
  /** the ten largest uncovered revenues of the day, grouped by item, with the first reason that applies */
  uncovered_top: UncoveredRow[];
  items: FoodCostItemRow[];
  comps: FoodCostCompRow[];
  voids: FoodCostVoidRow[];
  returned: FoodCostReturnedRow[];
}

export interface FoodCostTotals {
  /** C18 ex-tax net, by order day: a decimal string (§6.4's form, AD-39) */
  revenue_minor: string;
  sold_cost_minor: number;
  comp_cost_minor: number;
  comp_by_category: Record<CompCategory, number>;
  void_waste_cost_minor: number;
  /** "Staff meals — voided"; the comped side is `comp_by_category.staff_meal` (run 1 m-4) */
  staff_meal_voided_cost_minor: number;
  /** revenue 0 → null ("—") */
  fc_bp: number | null;
  fc_all_bp: number | null;
  coverage_bp: number;
  /** coverage below 9 500 bp (C18, R39) */
  unreliable: boolean;
  uncosted_lines: number;
}

export interface UncoveredRow {
  name: string;
  reason: UncoveredReason;
  revenue_minor: number;
}

/** `item_id | deal_id`: a deal row carries `deal_id` (header revenue + its parts' costs); every other row `item_id`. */
export type FoodCostItemRow = ({ item_id: string; deal_id?: undefined } | { deal_id: string; item_id?: undefined }) & {
  name: string;
  /** `item` / `option_child` / `deal`: a `deal_part` line never makes a row of its own (§6.6, run 4 M-7) */
  line_kind: string;
  units_sold: number;
  /** a decimal string, as `totals.revenue_minor` (AD-39) */
  revenue_minor: string;
  /** null: no cost known for the row (never summed as 0, run 1 M-7) */
  cost_minor: number | null;
  fc_bp: number | null;
  /** as C17 / `OrderCosted.cost_status` */
  status: 'costed' | 'partial' | 'no_recipe';
  /** 20 P-16: the row by order type, only when the branch has prices by order type */
  by_type?: FoodCostTypeShare[];
};

export interface FoodCostTypeShare {
  order_type: 'dine_in' | 'takeaway' | 'delivery' | 'parking';
  sold: number;
  /** a decimal string, as the row's `revenue_minor` */
  sales_minor: string;
  cost_minor: number | null;
}

export interface FoodCostCompRow {
  order_item_id: string;
  name: string;
  units: number;
  comp_category: CompCategory;
  reason_code: string;
  consumed_by_name: string | null;
  consumed_by_kind: 'staff' | 'meal_person' | null;
  cost_minor: number | null;
}

/** `ItemVoided.disposition` (04 V3, V6); null = voided before preparation (C13). */
export type VoidDisposition = 'wastage' | 'staff_meal' | 'moved' | 'other' | null;

export interface FoodCostVoidRow {
  name: string;
  units: number;
  disposition: VoidDisposition;
  cost_minor: number | null;
}

export interface FoodCostReturnedRow {
  name: string;
  units: number;
  reason_code: string;
  cost_minor: number | null;
}
