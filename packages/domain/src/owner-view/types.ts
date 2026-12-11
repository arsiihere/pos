// 07 v0.9.1 §5.3: the OwnerDay document (schema v1), one per day session. The Zod schema (`OwnerDaySchemaV1`, .strict())
// lives in @pos/events; a type test there ties the two together. Browser-safe: the hash is in `@pos/domain/hash`.

/** §3.6: every record key (ids, reason codes). Names are never keys, only array values (C-2). */
export const ID_KEY_PATTERN = /^[0-9A-Za-z_-]{1,64}$/;
/** §5.3: every reason code except a discount code. */
export const REASON_CODE_PATTERN = /^[a-z0-9_]{1,40}$/;
/** §5.3: a discount code follows the config rule: 1–64 characters, no control characters. */
// eslint-disable-next-line no-control-regex
export const DISCOUNT_CODE_PATTERN = /^[^\u0000-\u001f\u007f-\u009f]{1,64}$/;
/** §5.3: the evidence row's link. */
export const OWNER_REF_PATTERN = /^(bill|shift|line|audit|order):[0-9A-Za-z_-]{1,64}$/;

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

export interface OwnerEvidence {
  at: number;
  ref: string;
  label: string;
  value_minor: number;
  requester_id: string | null;
  approver_id: string | null;
  reason_code: string | null;
}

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

export interface OwnerDay {
  schema_version: 1;
  meta: {
    branch_id: string;
    business_day_id: string;
    business_date: string;
    weekday: number;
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
      taxes: Array<{ class: string; label: string; tax_minor: number }>;
      hours: OwnerSalesBills[];
      h_over: OwnerSalesBills;
      order_type: { dine_in: OwnerSalesBills; takeaway: OwnerSalesBills; parking: OwnerSalesBills };
      by_mode: Array<{ mode_name: string; net_minor: number }>;
      takings: Array<{ staff_id: string; net_minor: number }>;
    };
    items: Array<{ item_id: string; category_id: string | null; units: number; sales_minor: number; cost_minor: number; uncosted_units: number }>;
    leaks: Record<OwnerLeakKind, OwnerLeak>;
    evidence: Record<OwnerLeakKind, OwnerEvidence[]>;
    cash: { shifts: OwnerShift[] };
    waste: { by_reason: Record<string, number>; by_item: Record<string, number> };
  };
  live: null | {
    open_bills: Array<{ kind: 'bill' | 'no_bill'; label: string; opened_at: number }>;
    flag_minutes: number;
    to_verify: { count: number; value_minor: number; oldest_at: number | null };
    fiscal: { pending: number; rejected: number };
  };
}
