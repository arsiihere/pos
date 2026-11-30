export const PAYMENT_CLASSES = ['cash', 'digital'] as const;
// ⚠️ 05 v1.0.41 DB-1 (owner 2026-11-29 DESK-BUILD, R1): + `static_qr` (a manual wallet / bank payment against the
// owner's uploaded QR image; its app is the mode's `wallet`).
export const PAYMENT_MODE_KINDS = ['cash', 'card', 'wallet', 'online', 'other', 'static_qr'] as const;
/** ⚠️ 05 v1.0.41 DB-1: the app of a `static_qr` mode (01a v2.13 BD-1). */
export const WALLETS = ['easypaisa', 'jazzcash', 'bank_raast'] as const;
/** ⚠️ 05 v1.0.41 DB-3: the card approval code when a `card` mode names no `reference_pattern`. */
export const CARD_REFERENCE_PATTERN_DEFAULT = '^[A-Z0-9]{6}$';
/** ⚠️ 05 v1.0.41 DB-4: a To verify answer (`VerifyPayment.outcome`). */
export const VERIFY_OUTCOMES = ['verified', 'flagged'] as const;
/** ⚠️ 05 v1.0.41 DB-5 / 01a v2.13 BD-3: the one machine a branch has when it lists none. */
export const DEFAULT_CARD_MACHINE = Object.freeze({ machine_id: 'card', name: 'Card machine', is_active: true });
export const SPLIT_MODES = ['items', 'amount', 'equal'] as const;
export const MIXED_CLASS_RULES = ['higher_rate'] as const;
export const ROUNDING_METHODS = ['nearest', 'down', 'up'] as const;
export const ROUNDING_APPLIES_TO = ['all', 'cash'] as const;
export const CREDIT_SUPPORT = ['credit_invoice', 'none'] as const;
export const FISCAL_ORDERING = ['strict_per_pos_id', 'none'] as const;
export const INVOICE_SERIES = ['sale', 'credit'] as const;
export const FISCAL_ROW_STATES = ['pending', 'acked', 'rejected', 'not_required'] as const;
export const DISCOUNT_KINDS = ['amount', 'percent'] as const;
// ⚠️ 05 v1.0.41 DB-9 (owner R7): + `drop` (cash to the safe; not an expense)
export const PETTY_KINDS = ['advance', 'out', 'in', 'drop'] as const;
// ⚠️ 05 v1.0.50 S5: `payment_not_received` is removed from the reasons a reopen can be asked / made with ("Not received"
// never reopens a bill); old BillReopened events and reopen requests keep it readable (R29): BILL_REOPEN_REASONS_READ.
export const BILL_REOPEN_REASONS = [
  'wrong_item_billed',
  'wrong_payment_mode',
  'customer_returned_item',
  'price_error',
  'other',
] as const;
export const BILL_REOPEN_REASONS_READ = [...BILL_REOPEN_REASONS, 'payment_not_received'] as const;
export const CHARGE_REMOVE_REASONS = [
  'customer_request',
  'service_complaint',
  'staff_meal',
  'other',
] as const;
export const COMP_REMOVE_REASONS = ['comped_by_mistake', 'wrong_line', 'other'] as const;
export const CARRY_OVER_REASONS = [
  'table_still_seated',
  'customer_will_pay_later',
  'other',
] as const;
