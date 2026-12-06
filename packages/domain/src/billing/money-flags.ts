// ⚠️ 05 v1.0.41 DB-15 (owner R13, G-27, G-4 part): the money-trail flags the manager / owner list
// (`GET /queries/money-flags`). Thresholds are constants in v1.0.41 (decisions file "Cash desk build rulings").

/** The flag kinds, in the order the spec lists them. */
export const MONEY_FLAGS = ['after_print', 'many_reopens', 'large_tender', 'payment_removed', 'refund'] as const;
export type MoneyFlag = (typeof MONEY_FLAGS)[number];

/** One person's `BillReopened` count of the business day at or above this → a `many_reopens` row. */
export const MANY_REOPENS = 3;

/** A cash `in` whose cash given is at least this many times its amount → a `large_tender` row. */
export const TENDER_FLAG_MULTIPLE = 10;

/** The acts an `after_print` row names in its `detail`. */
// ⚠️ 05 v1.0.50 S7: 'service_charge_off' removed (the service charge's after-print special case is gone)
export const AFTER_PRINT_ACTS = ['discount', 'void', 'reopen', 'payment_removed'] as const;
export type AfterPrintAct = (typeof AFTER_PRINT_ACTS)[number];
