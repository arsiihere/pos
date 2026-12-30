// 07 v0.9.2 §5.3: the OwnerDay document (schema v1), one per day session. The Zod schema (`OwnerDaySchemaV1`, .strict())
// lives in @pos/events; a type test there ties the two together. Browser-safe: the hash is in `@pos/domain/hash`.

import type { OwnerDayFormsPart } from '../forms/index.js';
import type { BoughtSums } from '../purchase/buying.js';
import type { Unit } from '../units.js';

/** §3.6: every record key (ids, reason codes). Names are never keys, only array values (C-2). */
export const ID_KEY_PATTERN = /^[0-9A-Za-z_-]{1,64}$/;
/** §5.3: every reason code except a discount code. */
export const REASON_CODE_PATTERN = /^[a-z0-9_]{1,40}$/;
/** §5.3: a discount code follows the config rule: 1–64 characters, no control characters. */
// eslint-disable-next-line no-control-regex
export const DISCOUNT_CODE_PATTERN = /^[^\u0000-\u001f\u007f-\u009f]{1,64}$/;
/** §5.3: the evidence row's link. */
export const OWNER_REF_PATTERN = /^(bill|shift|line|audit|order|seating):[0-9A-Za-z_-]{1,64}$/;

/** §3.4: the leakage kinds, in display order. */
export const OWNER_LEAK_KINDS = ['discount', 'comp', 'reopen', 'return', 'void', 'unpaid_handover', 'cash_short', 'not_received', 'waste'] as const;
export type OwnerLeakKind = (typeof OWNER_LEAK_KINDS)[number];

export const OWNER_DAY_SCHEMA_VERSION = 1;
/** §3.2: hourly buckets kept per session; later sales go into `h_over`. */
export const OWNER_HOURS_MAX = 36;
/** §3.4: evidence rows kept per kind (the newest). */
export const OWNER_EVIDENCE_MAX = 50;

export interface OwnerSalesBills {
  sales_minor: number;
  bills: number;
}

export interface OwnerLeak {
  value_minor: number;
  count: number;
  by_requester: Record<string, number>;
  by_approver: Record<string, number>;
  by_reason: Record<string, number>;
  unattributed_minor: number;
}

/** A2: the void kind also counts after-print voids over all voids, not only the newest 50. */
export interface OwnerVoidLeak extends OwnerLeak {
  after_print_count?: number;
  after_print_minor?: number;
}

export interface OwnerEvidence {
  at: number;
  ref: string;
  label: string;
  value_minor: number;
  requester_id: string | null;
  approver_id: string | null;
  reason_code: string | null;
}

/** A2: a void's evidence row says whether the line was on a printed check. */
export interface OwnerVoidEvidence extends OwnerEvidence {
  after_print?: boolean;
}

/** Q07-40: one day-report tax line (05 ReportDocInput.sales.taxes), 1:1; a merge sums lines with the same key. */
export interface OwnerTaxLine {
  payment_class: 'cash' | 'digital';
  tax_code: string;
  tax_profile_id: string;
  rate_bp: number;
  label: string;
  tax_minor: number;
}

/** 02q X-10a: rounds sent from guests' phones, and what their items sold for (as `items`: Food cost's revenue). */
export interface OwnerQr {
  rounds: number;
  sales_minor: number;
  /** X-10: what the phone offered beside a dish (G-4), best sellers first; absent = nothing was offered or taken */
  suggestions?: OwnerSuggestion[];
}
/** `shown` = how often it stood on a phone; `units`, `sales_minor` = what was taken and stayed on the bill (as `items`) */
export interface OwnerSuggestion {
  from_item_id: string;
  item_id: string;
  shown: number;
  units: number;
  sales_minor: number;
}
/** Q07-1, Q07-9: see OwnerDay sums.items_meta. */
/** v0.9.6 Q07-1: Food cost's per-row recipe status (08 `ItemStatus`). A margin shows only for 'costed'; a merge or a
 *  category is 'costed' only when all its rows are, 'no_recipe' only when all are, else 'partial' (Food cost's own rule). */
export type OwnerItemStatus = 'costed' | 'partial' | 'no_recipe';

export interface OwnerItemsMeta {
  coverage_bp: number;
  revenue_minor: number;
  open_units: number;
}

/** G-5 (owner 2026-12-12): one row per Food cost `items` row, as `foodCostDayFrom` returns it: an item (or option
 * child) row carries `item_id` and its category; a deal row carries `deal_id` and `category_id: null` (shown under
 * "Deals"). `line_kind` keeps Food cost's row key (an item and an option child may share an id). */
export type OwnerItem =
  | { item_id: string; line_kind: 'item' | 'option_child'; category_id: string | null; units: number; sales_minor: number; cost_minor: number; uncosted_units: number; status: OwnerItemStatus; /** v0.9.5 (Q07-23): shown as orders */ weighed?: true }
  | { deal_id: string; line_kind: 'deal'; category_id: null; units: number; sales_minor: number; cost_minor: number; uncosted_units: number; status: OwnerItemStatus };

export interface OwnerShift {
  shift_id: string;
  staff_id: string;
  opened_at: number | null;
  closed_at: number | null;
  expected_minor: number | null;
  counted_minor: number | null;
  variance_minor: number | null;
  state: string | null;
  reason_code: string | null;
  not_received_minor: number;
}

/** ⚠️ 07 v0.9.13 FB-O1 (05 FB-3): one day's split, from the Z (closed) or the live X (open). `sent_later_*` = earlier
 * days' Final bills sent to the authority today (counted on their own day as System only). */
export interface OwnerFiscalSplit {
  authority: string;
  sent_gross_minor: number;
  sent_tax_minor: number;
  system_only_gross_minor: number;
  system_only_tax_minor: number;
  sent_later_gross_minor: number;
  sent_later_tax_minor: number;
}

/** ⚠️ 08 v1.4.9 E6-2: one delivery line, as the hub sends it. `supplier` is the typed name without a phone number. */
export interface OwnerDeliveryLine {
  receipt_event_id: string;
  line_no: number;
  business_date: string;
  amount_minor: number;
  qty_stock_units: number;
  /** ⚠️ 15 v0.3 O-27: what the amount was asked for, when bad goods were charged too; absent = the quantity */
  billed_qty?: number;
  supplier: string | null;
}
/** ⚠️ 08 v1.4.9 E6-2: each item's newest priced delivery and the one before it, and how many deliveries have no amount. */
export interface OwnerDeliveries {
  unpriced_receipts: number;
  items: Array<{ stock_item_id: string; stock_unit: Unit; newest: OwnerDeliveryLine; before: OwnerDeliveryLine | null; before_same_supplier: boolean }>;
}

export interface OwnerPurchases {
  received: number;
  without_order: number;
}

/** ⚠️ 15 v0.4 O-39 to O-42: what each supplier's goods of 30 business dates cost, and how his orders came. */
export interface OwnerBuying {
  /** the last of the dates */
  to: string;
  items: Array<{ stock_item_id: string; stock_unit: Unit; no_supplier: number; suppliers: OwnerBoughtFrom[] }>;
}
export interface OwnerBoughtFrom extends BoughtSums {
  supplier_id: string;
  /** went back at the door and was not paid for */
  bad_not_charged_qty: number;
  last: { business_date: string; amount_minor: number; qty: number } | null;
  /** order lines that can be judged, and those of them short or late; `no_answer` is beside them */
  orders: number;
  short: number;
  late: number;
  no_answer: number;
}

export const OWNER_STOCK_WHY = ['never', 'old', 'unit', 'below'] as const;
/** ⚠️ 15 v0.4 O-44: what is there of each bought item, and what the dishes used on its sale days. */
export interface OwnerStock {
  at: number;
  dishes_left_out: number;
  items: Array<{
    stock_item_id: string;
    stock_unit: Unit;
    there: number | null;
    why?: (typeof OWNER_STOCK_WHY)[number];
    counted: string | null;
    /** over all sale days; null = no published recipe uses it */
    used: number | null;
    sale_days: number;
    more_used?: true;
  }>;
}

/** ⚠️ 16 v0.2 K-4: why an item of a closed sheet is not reliable; one per item. */
export const OWNER_SHORTAGE_REASONS = [
  'baseline',
  'coverage',
  'estimated',
  'no_cost',
  'cooked_excluded',
  'cooked_partial',
  'usage_partial',
  'moves_after_count',
  'sales_after_count',
  'link_changed',
  'late_count',
  'opening_estimated',
  'opening_used_after',
  'opening_incomplete',
] as const;
export type OwnerShortageReason = (typeof OWNER_SHORTAGE_REASONS)[number];

/** ⚠️ 16 v0.2 K-7: what a closed sheet says was used above the branch's limits. `qty` in `stock_unit`. */
export interface OwnerShortage {
  closed_at: number;
  /** the sheet's rows */
  items: number;
  /** K-2a: the limits that sheet was closed with */
  limits: { pct_bp: number; value_minor: number };
  /** the sum and the number of every item above the limits, also those not in `top` */
  value_minor: number;
  count: number;
  /** K-3: one of them is a range, and its end nearer to zero is in the sum */
  at_least?: true;
  top: Array<{ stock_item_id: string; qty: number; stock_unit: Unit; value_minor: number; at_least?: true; unpriced?: true; maybe_left_out?: true }>;
  unreliable: Array<{ stock_item_id: string; reason: OwnerShortageReason }>;
  /** the number of rows used less */
  under: number;
}

export interface OwnerDay {
  schema_version: 1;
  meta: {
    branch_id: string;
    business_day_id: string;
    business_date: string;
    weekday: number;
    /** A3: hubTime(clock).utc_offset_ms at build (S47: never the runtime zone). */
    utc_offset_ms: number;
    open_seq: number;
    opened_at: number;
    closed_at: number | null;
    closed: boolean;
    z_no: number | null;
    names: {
      staff: Record<string, string>;
      items: Record<string, string>;
      stock_items: Record<string, string>;
      categories: Record<string, string>;
      tables: Record<string, string>;
      discount_reasons: Record<string, string>;
    };
  };
  sums: {
    money: {
      sales_minor: number;
      sale_tax_minor: number;
      sale_service_charge_minor: number;
      credits_minor: number;
      unrefunded_credits_minor: number;
      bills: number;
      bills_average_minor: number;
      taxes: OwnerTaxLine[];
      hours: OwnerSalesBills[];
      h_over: OwnerSalesBills;
      /** ⚠️ 12 v1.6 (QA, owner 2026-12-21, D-2): `delivery` absent = a doc built before it (Rs 0) */
      order_type: { dine_in: OwnerSalesBills; takeaway: OwnerSalesBills; parking: OwnerSalesBills; delivery?: OwnerSalesBills };
      by_mode: Array<{ mode_name: string; net_minor: number }>;
      takings: Array<{ staff_id: string; net_minor: number }>;
      /** ⚠️ 07 v0.9.13 FB-O1: absent = no authority at the branch, or a doc built before it. */
      fiscal?: OwnerFiscalSplit;
    };
    items: OwnerItem[];
    /** Q07-1, Q07-9 (owner 2026-12-13): Food cost's coverage of the day and its revenue (the weight), and the units on
     * lines not yet charged (no invoice line). Optional: absent from docs built before it. */
    items_meta?: OwnerItemsMeta;
    /** 02q X-10a: the guests' phones; absent = none that day */
    qr?: OwnerQr;
    leaks: { [K in OwnerLeakKind]: K extends 'void' ? OwnerVoidLeak : OwnerLeak };
    evidence: { [K in OwnerLeakKind]: K extends 'void' ? OwnerVoidEvidence[] : OwnerEvidence[] };
    cash: { shifts: OwnerShift[] };
    /** G-7: `unvalued_count` = cooked waste lines with no frozen cost (counted, never valued). */
    waste: { by_reason: Record<string, number>; by_item: Record<string, number>; unvalued_count?: number };
  };
  live: null | {
    /** A6: ref = bill:<bill_id>, else order:<order_id>, else seating:<seating_id>; due_minor = 05 OpenBillRow.due_minor. */
    open_bills: Array<{ kind: 'bill' | 'no_bill'; ref: string; label: string; opened_at: number; due_minor: number }>;
    flag_minutes: number;
    to_verify: { count: number; value_minor: number; oldest_at: number | null };
    /** acked: G-11. null = the branch has no fiscal adapter (`none`): no fiscal row (QA1 MINOR). */
    fiscal: { pending: number; acked: number; rejected: number } | null;
  };
  /** ⚠️ 08 v1.4.9 E6-3: only in the newest session's document; absent = a list that could not be built, or an older hub. */
  deliveries?: OwnerDeliveries;
  /** ⚠️ 15 v0.3 O-37: the day's deliveries that stand, and those of them without an order before; absent = an older hub. */
  purchases?: OwnerPurchases;
  /** ⚠️ 15 v0.4 O-38: beside `deliveries`. */
  buying?: OwnerBuying;
  stock?: OwnerStock;
  /** ⚠️ 16 v0.2 K-7: null = the day has no closed sheet; absent = an older hub (or a sheet that could not be read). */
  shortage?: OwnerShortage | null;
  /** ⚠️ 17 v0.4 C-33: null = no form was used that day; absent = an older hub, or not built */
  forms?: OwnerDayFormsPart | null;
}

// ---------------------------------------------------------------------------------------------------------------------
// 07 v0.9.2 §3.6: merge and compose. `composeOwnerView(mergeOwnerDays(docs), baselineDocs, names, now, opts)` gives the
// same figures on the hub and the cloud (R5). Every time comparison happens in compose with hub-clock `now` (C-9, N-4).

export type OwnerNames = OwnerDay['meta']['names'];
type OwnerSums = OwnerDay['sums'];

/** §3.6 "Older schema_version: accepted; a missing section shows '—'". A doc of any version; a section may be absent. */
export type OwnerDayAnyVersion = Omit<OwnerDay, 'schema_version' | 'sums' | 'live'> & {
  schema_version: number;
  sums: Partial<OwnerSums>;
  live?: OwnerDay['live'];
};

/** One session in a merge, for the session picker ("Day 2") and the earlier-hub chip. */
export interface OwnerSessionRef {
  business_day_id: string;
  business_date: string;
  weekday: number;
  open_seq: number;
  opened_at: number;
  closed_at: number | null;
  closed: boolean;
  z_no: number | null;
  schema_version: number;
}

/** §3.6 merge table. A section is `null` when some doc lacks it ("—"). */
export interface MergedOwnerDays {
  /** Every business_date merged, ascending. */
  dates: string[];
  /** Sessions, newest (`open_seq`) first. */
  sessions: OwnerSessionRef[];
  branch_id: string;
  weekday: number;
  /** The newest session's. */
  utc_offset_ms: number;
  money: null | {
    sales_minor: number;
    sale_tax_minor: number;
    sale_service_charge_minor: number;
    credits_minor: number;
    unrefunded_credits_minor: number;
    bills: number;
    /** One session: the report's figure. Otherwise Σ sales ÷ Σ bills, rounded half up (bills_average is never merged). */
    bills_average_minor: number;
    /** True when more than one date is merged: the label is "average across days". */
    average_across_days: boolean;
    taxes: OwnerTaxLine[];
    /** One date: the sessions' clock-hour buckets summed by index (A3). A range: null (per-date bars only). */
    hours: OwnerSalesBills[] | null;
    h_over: OwnerSalesBills;
    order_type: OwnerSums['money']['order_type'];
    by_mode: Array<{ mode_name: string; net_minor: number }>;
    takings: Array<{ staff_id: string; net_minor: number }>;
    /** Per-date bars (ascending date). */
    by_date: Array<{ business_date: string; sales_minor: number; bills: number }>;
    /** ⚠️ 07 v0.9.13 FB-O1: summed only when every merged day carries it; else null ("—", never a guessed split). */
    fiscal: OwnerFiscalSplit | null;
  };
  items: OwnerSums['items'] | null;
  /** Q07-1, Q07-9: null when any doc lacks it. */
  items_meta: OwnerItemsMeta | null;
  /** 02q X-10a: summed over the days that have it; null = none has */
  qr: OwnerQr | null;
  leaks: OwnerSums['leaks'] | null;
  /** Concatenated, newest first, capped at OWNER_VIEW_ROWS_MAX per kind. */
  evidence: OwnerSums['evidence'] | null;
  /** Concatenated, newest first, capped at OWNER_VIEW_ROWS_MAX. */
  cash: OwnerSums['cash'] | null;
  waste: OwnerSums['waste'] | null;
  /** Union over the docs; the newest wins. */
  names: OwnerNames;
  /** The open session's `live` (null when none is open). Compose drops it for an earlier-hub session. */
  live: OwnerDay['live'];
  /** The open session's id, if one is merged. */
  open_business_day_id: string | null;
}

/** §3.6: "the view caps at 200 rows". */
export const OWNER_VIEW_ROWS_MAX = 200;

/** §3.6 A7: the dates "usual" used. n < 2 → "Not enough history yet" (every usual below is then null). */
export interface OwnerBaseline {
  weekday: number;
  /** Ascending, at most 4 ("Usual = 13, 20, 27 Nov, 4 Dec"). */
  dates: string[];
  n: number;
}

/** A per-date baseline for a range (Sales by date, Leakage per kind). */
export interface OwnerDateBaseline extends OwnerBaseline {
  business_date: string;
}

/** How "usual" is compared (§3.6 A3, G-3). */
export type OwnerUsualAt =
  /** Open session: same clock time. `label_minute` = local minute of the day rounded down to :00 / :30, in [0, 1440). */
  | { kind: 'clock'; label_minute: number }
  /** Closed or earlier day: whole day with whole day. */
  | { kind: 'whole_day' };

// ---- Rules ("Needs your eye", §3.6) ----------------------------------------------------------------------------------

/** E15 = the spec's E15′ ("Not live"). */
export const OWNER_RULE_IDS = ['E1', 'E2', 'E3', 'E4', 'E6', 'E7', 'E10', 'E15'] as const;
export type OwnerRuleId = (typeof OWNER_RULE_IDS)[number];
export type OwnerSeverity = 'high' | 'medium';
export type OwnerRuleTargetKind = OwnerLeakKind | 'cash' | 'to_verify' | 'open_bills';

/** A2: every rule row points to its evidence. A tap opens `tab` on `kind` and highlights `ref`. */
export interface OwnerRuleTarget {
  tab: 'leakage' | 'home';
  kind: OwnerRuleTargetKind | null;
  ref: string | null;
}

interface OwnerRuleBase {
  severity: OwnerSeverity;
  /** The Rs the row shows and sorts by (0 when the rule has none). */
  value_minor: number;
  target: OwnerRuleTarget;
}

export type OwnerRuleRow =
  /** E1: a counted shift's difference ≥ Rs 500 (value_minor = |variance|). */
  | (OwnerRuleBase & { id: 'E1'; shift_id: string; staff_id: string; variance_minor: number })
  /** E2: payments to verify (value_minor = to_verify.value_minor). */
  | (OwnerRuleBase & { id: 'E2'; count: number; oldest_at: number | null })
  /** E3: not received (value_minor = the not-received total). */
  | (OwnerRuleBase & { id: 'E3' })
  /** E4: discounts ≥ 1.5 × the whole-day usual and ≥ Rs 1 000. */
  | (OwnerRuleBase & { id: 'E4'; usual_minor: number })
  /** E6: reopens (count, value), or after-print voids (`after_print_count`, `after_print_minor`). One row per kind. */
  | (OwnerRuleBase & { id: 'E6'; kind: 'reopen' | 'void'; count: number })
  /** E7: one row per open bill / bill-less table over `flag_minutes` (value_minor = its due). */
  | (OwnerRuleBase & { id: 'E7'; label: string; opened_at: number; minutes: number })
  /** E10: fiscal refused. */
  | (OwnerRuleBase & { id: 'E10'; rejected: number; pending: number })
  /** E15′: not live (cloud only). */
  | (OwnerRuleBase & { id: 'E15'; state: Exclude<OwnerNotLive, null> });

/** At most 12 rows (sorted by severity, then Rs), plus "N more". */
export interface OwnerRules {
  rows: OwnerRuleRow[];
  total: number;
  more: number;
}

/** Cloud only: the inputs of E15′ (§3.6, C-10). `cloud_now` and `last_push_at` / `hub_last_seen_at` are cloud clock;
 *  `last_hub_time` and `open_as_of` are hub clock. */
export interface OwnerSyncFacts {
  cloud_now: number;
  last_push_at: number | null;
  last_hub_time: number | null;
  open_business_day_id: string | null;
  open_as_of: number | null;
  hub_last_seen_at: number | null;
  /** v0.9.4 Q07-47: branch_owner_sync.needs_reset (a restored hub pushed; sticky until a Reset). */
  needs_reset: boolean;
  /** v0.9.6 Q-2: cloud clock of the last push from a lower generation (ingest step 2). */
  stale_hub_seen_at: number | null;
}

/** E15′ states (§3.6); v0.9.6 Q-2 adds hub_replaced. */
export type OwnerNotLive = null | 'hub_offline' | 'data_delayed' | 'needs_reset' | 'hub_replaced';

// ---- Compose output ---------------------------------------------------------------------------------------------------

export interface OwnerComposeOptions {
  /** business_day_ids labelled `earlier_hub` by the cloud visibility rule (R3-M-7). The hub passes []. */
  earlier_hub: readonly string[];
  /** 10^exponent of the branch currency: the rule constants are in whole currency units (Rs 500 …). */
  minor_per_unit: number;
  /** Cloud only: E15′. */
  sync?: OwnerSyncFacts | null;
  /** Q07-44: the open session's data time: the hub passes its doc's built_at, the cloud open_as_of. */
  open_as_of?: number | null;
  /** G-8 / Q07-50 (v0.9.4): every doc of the previous business date (the read fetches them with the doc). */
  previous_date?: readonly OwnerDayAnyVersion[];
  /** Q07-5 / Q07-26 (v0.9.4): the read merged one picked session, not its whole date; `date_sessions` = how many
   *  sessions that date has (2 or more → no usual comparison). Absent = the whole date. */
  session_only?: { date_sessions: number };
}

/** Fields every view carries. */
export interface OwnerViewHead {
  branch_id: string;
  dates: string[];
  sessions: OwnerSessionRef[];
  /** Hub-clock `now` the view was composed at. */
  now: number;
  /** Q07-44 (v0.9.4): the data's time ("As of"): the live open session's open_as_of / build time, else the latest close
   *  of the sessions shown; null when neither. Never `now`. */
  as_of: number | null;
  /** v0.9.4 E15′ sheet: since when the branch is not live (`last_push_at`), null while live or on the hub. */
  not_live_since: number | null;
  /** E15′ state (cloud), outside the rule-row cap; on every view (v0.9.5 §19: the "needs a Reset" banner shows on
   *  Home, Sales and Leakage). Null on the hub. */
  not_live: OwnerNotLive;
  utc_offset_ms: number;
  /** Session ids from an earlier hub (chip "From an earlier hub"). */
  earlier_hub: string[];
  /** Earlier-hub sessions that never closed ("Not closed (earlier hub)"). */
  not_closed_earlier_hub: string[];
  names: OwnerNames;
}

/** G-8 Yesterday card; v0.9.4 (Q07-50): the previous business date, merged, compared with its own weekday. */
export interface OwnerYesterday {
  business_date: string;
  weekday: number;
  /** The date's sessions (report numbers for the card), newest first as `head.sessions`. */
  sessions: Array<{ business_day_id: string; z_no: number | null }>;
  sales_minor: number | null;
  bills: number | null;
  /** Whole-day usual of that date's weekday from the baseline docs given; null below 2 dates. */
  usual_minor: number | null;
  /** The dates the usual used (A7). */
  baseline: OwnerBaseline;
  leak_minor: number | null;
  rules_n: number;
}

export interface OwnerHomeView extends OwnerViewHead {
  /** v0.9.4: 'date' = the whole business date merged; 'session' = one picked session alone. */
  scope: 'date' | 'session';
  /** The session shown is open (and not from an earlier hub). */
  open: boolean;
  money: MergedOwnerDays['money'];
  /** Σ leaks[kind].value_minor; null when the section is missing. */
  leak_total_minor: number | null;
  baseline: OwnerBaseline;
  sales_usual: { at: OwnerUsualAt; usual_minor: number | null };
  /** Whole-day usual of the total leakage ("usual for a whole <weekday>"). */
  leak_usual_minor: number | null;
  /** "Sales so far vs usual" chart: the hours, the usual mean per clock hour (null below 2 dates), the current hour. */
  so_far: { hours: OwnerSalesBills[]; usual_hours: number[] | null; now_hour: number | null } | null;
  rules: OwnerRules;
  /** "Open now" (A6, G-11); null when there is no live section. */
  open_now: null | {
    due_minor: number;
    bills: number;
    too_long: number;
    /** null = no fiscal adapter: no fiscal row (QA1 MINOR). */
    fiscal: { pending: number; acked: number; rejected: number } | null;
  };
  /** Live open bills with their compose-time age (E7 rows point here). */
  open_bills: Array<{ kind: 'bill' | 'no_bill'; ref: string; label: string; opened_at: number; due_minor: number; minutes: number; too_long: boolean }>;
  yesterday: OwnerYesterday | null;
}

export interface OwnerSalesView extends OwnerViewHead {
  money: MergedOwnerDays['money'];
  /** One date: the hours vs the usual per clock hour. Null for a range (per-date bars only). */
  by_hour: null | { hours: OwnerSalesBills[]; h_over: OwnerSalesBills; usual_hours: number[] | null; baseline: OwnerBaseline };
  /** Per-date bars with each date's whole-day usual (null below 2 dates). */
  by_date: Array<{ business_date: string; sales_minor: number; bills: number; usual_minor: number | null; baseline: OwnerDateBaseline }>;
  items: MergedOwnerDays['items'];
  /** Q07-1: Food cost's "Unreliable — recipes cover N %" (unreliable below UNRELIABLE_BELOW_BP); null = unknown. */
  items_coverage: { coverage_bp: number; unreliable: boolean } | null;
  /** Q07-9: "includes N on open bills (not yet charged)"; null = unknown. */
  items_open_units: number | null;
  /** 02q X-10a: null = no order from a phone */
  qr: OwnerQr | null;
  /** Items summed by category_id (null = uncategorised). */
  /** v0.9.6 Q07-1: `status` as Food cost's rule over the category's items; a margin only for 'costed'. */
  categories: Array<{ category_id: string | null; units: number; sales_minor: number; cost_minor: number; uncosted_units: number; status: OwnerItemStatus }> | null;
}

export interface OwnerLeakKindView {
  kind: OwnerLeakKind;
  value_minor: number;
  count: number;
  by_requester: Record<string, number>;
  by_approver: Record<string, number>;
  by_reason: Record<string, number>;
  /** "Other". */
  unattributed_minor: number;
  after_print_count?: number;
  after_print_minor?: number;
  /** G-10: Σ over the range's dates of each date's whole-day mean; null when any date has < 2 baseline dates. */
  usual_minor: number | null;
  /** Newest first, ≤ 200. */
  evidence: OwnerVoidEvidence[];
}

export interface OwnerLeaksView extends OwnerViewHead {
  total_minor: number | null;
  total_usual_minor: number | null;
  /** One per date in the range (A7). */
  baselines: OwnerDateBaseline[];
  /** In OWNER_LEAK_KINDS order; null when the section is missing. */
  kinds: OwnerLeakKindView[] | null;
  cash: MergedOwnerDays['cash'];
  /** Live only ("payments to check"). */
  to_verify: { count: number; value_minor: number; oldest_at: number | null } | null;
  waste: MergedOwnerDays['waste'];
}

export interface OwnerView {
  home: OwnerHomeView;
  sales: OwnerSalesView;
  leaks: OwnerLeaksView;
}

/** §6.3 All branches: one card per allowed branch. No ranking. */
export interface OwnerBranchCard {
  branch_id: string;
  /** v0.9.8 Q07-19: null when the branch has no day for what was asked (no day at all, or none before its current one
   *  for previous=true); never an invented date. An asked business_date names every card. */
  business_date: string | null;
  /** Null when the branch has no session on that date. */
  business_day_id: string | null;
  /** Q07-42: the branch's Home `open` (a live open session, not from an earlier hub); false for a closed day or none. */
  open: boolean;
  /** D-3: the doc's `meta.utc_offset_ms` (the newest session's), so the client never assumes a zone. Without a session
   *  (v0.9.7 Q07-19): the zone of the branch's last push; null when it never pushed. */
  utc_offset_ms: number | null;
  /** Q07-44: the branch's data time (its Home `as_of`); null without a session. */
  as_of: number | null;
  /** E15′: since when not live (`last_push_at`); null while live. */
  not_live_since: number | null;
  sales_minor: number | null;
  sales_usual: { at: OwnerUsualAt; usual_minor: number | null };
  /** weekday null with business_date (v0.9.8 Q07-19). */
  baseline: Omit<OwnerBaseline, 'weekday'> & { weekday: number | null };
  leak_total_minor: number | null;
  rules_n: number;
  /** E15′. */
  not_live: OwnerNotLive;
  earlier_hub: boolean;
  /** v0.9.6 Q07-57: the shown session is from an earlier hub and never closed ("From an earlier hub · not closed"). */
  not_closed_earlier_hub: boolean;
  /** v0.9.6 Q07-19: the cloud has had a push from the branch's hub; false → "Not synced yet". */
  synced: boolean;
  /** v0.9.7 Q07-19: the branch's last push (cloud clock), null when never; the cloud read fills it. Without a session
   *  the card's utc_offset_ms is the zone that push came with. */
  last_push_at: number | null;
  /** 07 v0.9.12 O-2: the hub's last good local or USB backup is older than 30 h (or that destination has none); the cloud
   *  read fills it from the heartbeat's `meta.last_backup_at` (`backupAlert`). False when the hub never sent it. */
  backup_alert: boolean;
}

export interface OwnerBranchesView {
  /** v0.9.7 Q07-65: the cards' date when they share one; null when they differ (each card names its own). */
  business_date: string | null;
  cards: OwnerBranchCard[];
  /** D22 combined total. A usual is summed only when every card with a session has one. */
  total: { sales_minor: number; sales_usual_minor: number | null; leak_total_minor: number; rules_n: number };
}
