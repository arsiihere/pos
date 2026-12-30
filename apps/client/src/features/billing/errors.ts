import { en, errorKey, fill, type MessageKey } from '../../i18n/en';
import { t } from '../../i18n';
import { timeText } from '../alerts/labels';
import { DELIVERY_RETURN_REASONS, RETURN_REASONS, type ReturnReason } from '@pos/domain';

// 05 §8 "Errors" / §9 (plan §3.1 task 43a): the texts of 05-1's §9 codes and the labels of 05-1's alert kinds
// (§3.14, §3.15). 05-2's codes (petty cash, Z, day close, skip count) and kinds (petty_cash, shift_variance) are 43b's.

/** Every 05-1 §9 key, reason / state variants included (brief §6.8). */
export const BILLING_ERROR_KEYS_05_1 = [
  'errors.BILL_NOT_FOUND',
  'errors.SHIFT_NOT_FOUND',
  'errors.INVOICE_NOT_FOUND',
  'errors.PAYMENT_NOT_FOUND',
  'errors.PAYMENT_MODE_NOT_FOUND',
  'errors.BILL_NOT_OPEN',
  'errors.BILL_NOT_OPEN_cancelled',
  'errors.BILL_CLOSE_BLOCKED',
  'errors.DISCOUNT_PENDING',
  'errors.SERVICE_CHARGE_NOT_APPLIED',
  'errors.BUYER_ID_REQUIRED',
  'errors.BILL_TOTAL_CHANGED',
  'errors.BILL_DUE_CHANGED',
  'errors.BILL_BALANCE_DUE',
  'errors.BILL_PARTLY_PAID',
  'errors.LINE_IN_CLOSED_SPLIT',
  'errors.BILL_HAS_PAYMENTS',
  'errors.BILL_HAS_PAYMENTS_tables',
  'errors.BILL_REOPEN_PENDING',
  'errors.BILL_REOPEN_NOT_SUPPORTED',
  'errors.LINE_NOT_COMPED',
  'errors.SHIFT_NOT_OPEN.no_shift',
  'errors.SHIFT_NOT_OPEN.no_drawer_shift',
  'errors.SHIFT_NOT_OPEN.not_open',
  'errors.SHIFT_NOT_OPEN.payment_shift_closed',
  // ⚠️ 05 v1.0.40 DG-6 (D-3): cash at another person's drawer
  'errors.SHIFT_NOT_OPEN.drawer_of_other',
  'errors.SHIFT_ALREADY_OPEN',
  'errors.DRAWER_IN_USE',
  'errors.BILL_SPLIT_INVALID.units_missing',
  'errors.BILL_SPLIT_INVALID.units_exceed',
  'errors.BILL_SPLIT_INVALID.deal_whole',
  'errors.BILL_SPLIT_INVALID.option_with_parent',
  'errors.BILL_SPLIT_INVALID.shares_sum',
  'errors.BILL_SPLIT_INVALID.split_closed',
  'errors.DISCOUNT_TOO_LARGE',
  'errors.PAYMENT_MODE_NOT_FISCAL',
  'errors.PAYMENT_EXCEEDS_BALANCE',
  'errors.PAYMENT_EXCEEDS_BALANCE_zero_in',
  'errors.PAYMENT_EXCEEDS_BALANCE_zero_out',
  'errors.PAYMENT_REFERENCE_REQUIRED',
  'errors.PAYMENT_CASH_STEP',
  'errors.DRAWER_DEVICE_INVALID',
  'errors.PERMISSION_DENIED.not_own_payment',
  'errors.PERMISSION_DENIED.outside_scope',
] as const satisfies readonly MessageKey[];

/** 05-1's kinds (§3.14 discount … close_without_buyer_id; §3.15 fiscal_outbox_stuck): `alert.<kind>.*` (brief §6.7). */
export const BILLING_KIND_KEYS_05_1 = [
  ...(['discount', 'remove_service_charge', 'reopen_bill', 'remove_comp', 'close_without_buyer_id', 'fiscal_outbox_stuck'] as const).flatMap(
    (kind) => [`alert.${kind}.name`, `alert.${kind}.card`, `alert.${kind}.lock`] as const,
  ),
  'alert.fiscal_outbox_stuck.help',
] as const satisfies readonly MessageKey[];

/**
 * 05-2's §9 keys (task 43b): petty cash, Z, day close (DAY_CLOSE_BLOCKED's 05 reasons with their `_one` forms;
 * `void_pending` reads 04's `admin_stock.errors.DAY_CLOSE_BLOCKED` / `_one`, brief §6.6 `dayclose.blocked.voids`),
 * skip count. The kind labels' `.approve` / `.reject` and `alerts.closed.day_closed` / `.shift_closed` are read by the
 * 05-2 answer sheet and closed-row tasks (39, 41); nothing shows them yet.
 */
export const BILLING_ERROR_KEYS_05_2 = [
  'errors.PETTY_CASH_NOT_FOUND',
  'errors.Z_REPORT_NOT_FOUND',
  'errors.PETTY_ADVANCE_SETTLED',
  'errors.PETTY_SETTLE_MISMATCH',
  'errors.DAY_CLOSE_BLOCKED.shift_open',
  'errors.DAY_CLOSE_BLOCKED.shift_open_one',
  'errors.DAY_CLOSE_BLOCKED.unbilled_orders',
  'errors.DAY_CLOSE_BLOCKED.unbilled_orders_one',
  'errors.DAY_CLOSE_BLOCKED.variance_pending', // G-77 (R-76)
  'errors.DAY_CLOSE_BLOCKED.variance_pending_one',
  'errors.PERMISSION_DENIED.skip_not_granted',
  // ⚠️ 05 v1.0.40 §9 (DG-1, DG-3, DG-4)
  'errors.PETTY_ADVANCE_SELF',
  'errors.PETTY_ADVANCE_CAP',
  'errors.PETTY_SETTLE_PENDING',
] as const satisfies readonly MessageKey[];

/** 05-2's kinds (§3.14 petty_cash, shift_variance) and the closed reasons a shift / day close gives a request. */
export const BILLING_KIND_KEYS_05_2 = [
  'alert.petty_cash.name',
  'alert.petty_cash.card',
  'alert.petty_cash.lock',
  // ⚠️ 05 v1.0.40 DG-3
  'alert.petty_settle.name',
  'alert.petty_settle.card',
  'alert.petty_settle.lock',
  'alert.shift_variance.name',
  'alert.shift_variance.card',
  'alert.shift_variance.lock',
  'alert.shift_variance.approve',
  'alert.shift_variance.reject',
  'alerts.closed.day_closed',
  'alerts.closed.shift_closed',
] as const satisfies readonly MessageKey[];

/** §9 codes whose `details.reason` picks the text (`errors.<code>.<reason>`). */
// ⚠️ 05 v1.0.41 DB-4: + PAYMENT_NOT_VERIFIABLE { reason: 'removed' | 'not_to_verify' }, ⚠️ 12r v0.10 DP-12b: + number_used, door_payment_low, door_payment_changed, rider_said_cash; DB-12: + INVOICE_NOT_RETURNABLE
const BY_REASON = new Set(['SHIFT_NOT_OPEN', 'BILL_SPLIT_INVALID', 'PERMISSION_DENIED', 'DAY_CLOSE_BLOCKED', 'PAYMENT_NOT_VERIFIABLE', 'INVOICE_NOT_RETURNABLE']);

const has = (key: string): key is MessageKey => key in en;

/** ⚠️ 05 v1.0.40 DG-6: the `{name}` of a refusal that names a person (`staff_name`, e.g. `drawer_of_other`). */
export function refusalName(details: Record<string, unknown>): string {
  return typeof details['staff_name'] === 'string' ? details['staff_name'] : t('billing.shift.someone');
}

/**
 * The text key for a billing refusal (`409` / `422` / `404` / `403` with its `details`). `direction` is the payment's
 * own (`AddPayment`): a `PAYMENT_EXCEEDS_BALANCE` at `balance_minor: 0` reads "nothing left" (in) or "nothing to give
 * back" (out). A key the catalogue lacks reads the generic text, never the raw code.
 */
export function billingErrorKey(
  code: string,
  details: Record<string, unknown>,
  ctx: { direction?: 'in' | 'out' } = {},
): MessageKey {
  if (BY_REASON.has(code)) {
    const reason = details['reason'];
    // DAY_CLOSE_BLOCKED carries `count` (§3.13): one shift / order reads its singular text
    const one = code === 'DAY_CLOSE_BLOCKED' && details['count'] === 1 ? '_one' : '';
    const key = `errors.${code}.${typeof reason === 'string' ? reason : ''}${one}`;
    // an unknown reason, or a PERMISSION_DENIED `{ permission, grant }` (no reason; the caller routes it to the 01d
    // approval / permission UI), and BILL_CLOSE_BLOCKED's reasons are shown as `billing.blocks.*` by the bill screen:
    // the generic text (PERMISSION_DENIED's own errors.* text is the owner app's tenant-wide one)
    if (has(key)) return key;
    // 05 §9 "Reused": DAY_CLOSE_BLOCKED `void_pending` (and any other reason) reads 04's own text (brief §6.6)
    if (code === 'DAY_CLOSE_BLOCKED') return one === '' ? 'admin_stock.errors.DAY_CLOSE_BLOCKED' : 'admin_stock.errors.DAY_CLOSE_BLOCKED_one';
    return 'errors.UNKNOWN';
  }
  // ⚠️ 12r QA R-12 (RC-8): a Came back is frozen only while its bag is not answered
  if (code === 'DELIVERY_BILL_FROZEN' && details['state'] === 'came_back') return 'errors.bag_not_checked';
  // ⚠️ 12r v0.10 §3.7a: RemovePayment of cash that already went back to its rider
  if (code === 'DELIVERY_STATE_CHANGED' && details['reason'] === 'cash_given_back') return 'errors.DELIVERY_STATE_CHANGED.cash_given_back';
  // ⚠️ 05 v1.0.41 DB-6: SetServiceCharge on a takeaway / parking bill
  if (code === 'VALIDATION_FAILED' && details['reason'] === 'not_dine_in') return 'errors.VALIDATION_FAILED.not_dine_in';
  // ⚠️ 05 v1.0.41 DB-10: a count by notes whose typed amount differs from the notes' sum
  if (code === 'VALIDATION_FAILED' && details['field'] === 'counted_minor') return 'errors.VALIDATION_FAILED.counted_minor';
  if (code === 'BILL_NOT_OPEN' && details['state'] === 'money_given_back') return 'billing.desk.rm.locked'; // 05 v1.0.105 PC-5
  if (code === 'BILL_NOT_OPEN' && details['state'] === 'cancelled') return 'errors.BILL_NOT_OPEN_cancelled';
  // ⚠️ 05 v1.0.44 DB-39: paid elsewhere — who closed it, when, on which device (all three known)
  if (code === 'BILL_NOT_OPEN' && closerOf(details) !== null) return 'errors.BILL_NOT_OPEN_paid_by';
  // ⚠️ 05 v1.0.41 DB-3: the card default pattern reads the card code rule; an owner's own pattern the general text
  if (code === 'PAYMENT_REFERENCE_INVALID') return details['pattern'] === CARD_CODE_PATTERN ? 'errors.PAYMENT_REFERENCE_INVALID_card' : 'errors.PAYMENT_REFERENCE_INVALID';
  // ⚠️ 05 v1.0.41 DB-28: RecordCardSettlement with a difference and no note (`VALIDATION_FAILED { field: 'note' }`)
  if (code === 'VALIDATION_FAILED' && details['field'] === 'note') return 'billing.card_settlement.note_required';
  if (code === 'BILL_HAS_PAYMENTS' && !Array.isArray(details['split_nos'])) return 'errors.BILL_HAS_PAYMENTS_tables';
  if (code === 'PAYMENT_EXCEEDS_BALANCE' && details['balance_minor'] === 0 && ctx.direction !== undefined) {
    return ctx.direction === 'in' ? 'errors.PAYMENT_EXCEEDS_BALANCE_zero_in' : 'errors.PAYMENT_EXCEEDS_BALANCE_zero_out';
  }
  return errorKey(code);
}

/** ⚠️ 05 v1.0.44 DB-39: the closer in a `BILL_NOT_OPEN` (AddPayment / CloseSplit) or `BillView.closed_by`; null unless all known. */
function closerOf(details: Record<string, unknown>): { name: string; at: number; device: string } | null {
  const name = details['by_staff_name'];
  const at = details['at'];
  const device = details['device_name'];
  return typeof name === 'string' && typeof at === 'number' && typeof device === 'string' ? { name, at, device } : null;
}

/**
 * ⚠️ 05 v1.0.44 DB-39 (owner 2026-11-29 DESK-BUILD fix 2, item 2): "{name} paid this at {time} on {device}" for a
 * paid-elsewhere refusal's details or a closed bill's `closed_by` (hub clock, `timeText`); null when not all known.
 */
export function paidElsewhereText(details: Record<string, unknown>, utcOffsetMs: number): string | null {
  const c = closerOf(details);
  return c === null ? null : fill(t('errors.BILL_NOT_OPEN_paid_by'), { name: c.name, time: timeText(c.at, utcOffsetMs), device: c.device });
}

/** ⚠️ 05 v1.0.44 (owner 2026-11-29 DESK-BUILD fix 2, DB-39): the fix-2 keys. */
export const BILLING_KEYS_05_44 = ['errors.BILL_NOT_OPEN_paid_by'] as const satisfies readonly MessageKey[];

/** ⚠️ 05 v1.0.41 DB-3: the card approval code rule when the mode names no pattern (the hub's default). */
export const CARD_CODE_PATTERN = '^[A-Z0-9]{6}$';

/** ⚠️ 05 v1.0.41 (owner 2026-11-29 DESK-BUILD, DB-1, DB-3, DB-4, DB-5; 05a CD-1): lane A1's keys. */
export const BILLING_KEYS_05_41_A1 = [
  'errors.PAYMENT_REFERENCE_INVALID',
  'errors.PAYMENT_REFERENCE_INVALID_card',
  'errors.PAYMENT_NOT_VERIFIABLE.removed',
  'errors.PAYMENT_NOT_VERIFIABLE.not_to_verify',
  'errors.PERMISSION_DENIED.own_payment',
  'billing.pay.qr_wallet',
  'billing.wallet.easypaisa',
  'billing.wallet.jazzcash',
  'billing.wallet.bank_raast',
  'billing.verify.title',
  'billing.verify.unverified',
  'billing.verify.flagged',
  'billing.verify.verified',
  'billing.verify.count',
  'billing.card_settlement.title',
  'billing.card_settlement.not_entered',
  'billing.card_settlement.difference',
  'cd.pay_qr',
  'audit.action.payment_verified',
  'audit.action.card_settlement_recorded',
  // ⚠️ 05 v1.0.41 DB-28 (round 2)
  'errors.DAY_CLOSE_BLOCKED.card_settlement_missing',
  'errors.DAY_CLOSE_BLOCKED.card_settlement_missing_one',
  'billing.card_settlement.note_required',
  'billing.report.credit_reason.payment_not_received',
] as const satisfies readonly MessageKey[];

/** ⚠️ 05 v1.0.41 DB-1: a wallet's name key (the QR / wallet picker). */
export const walletKey = (wallet: 'easypaisa' | 'jazzcash' | 'bank_raast'): MessageKey => `billing.wallet.${wallet}`;

/** ⚠️ 05 v1.0.40 (owner 2026-11-29 DESK-QA, DG-5, DG-8, DG-9, DG-11; 01d v1.3.12 DN-3): lane C's keys. */
export const BILLING_KEYS_05_40_C = [
  'errors.REMOVE_PAYMENT_PENDING',
  'errors.TENDER_CONFIRM_REQUIRED',
  'errors.DISCOUNT_APPROVED',
  'alert.remove_payment.name',
  'alert.remove_payment.card',
  'alert.remove_payment.lock',
  'billing.pay_remove.waiting',
  'pad.tender_confirm',
  'pad.tender_yes',
  'pad.tender_fix',
  'billing.discount.approved',
] as const satisfies readonly MessageKey[];

/** ⚠️ 05 v1.0.41 DB-12, DB-22 (lane D2): the return / refund keys — §9 codes, the kind's labels, the reason labels. */
export const BILLING_KEYS_05_41_D2 = [
  'errors.RETURN_PENDING',
  'errors.RETURN_UNITS_EXCEEDED',
  'errors.INVOICE_NOT_RETURNABLE.credited',
  'errors.INVOICE_NOT_RETURNABLE.bill_open',
  'errors.INVOICE_NOT_RETURNABLE.nothing_left',
  'errors.RETURN_REFUNDED',
  'errors.RETURN_NOT_FOUND',
  'alert.return_items.name',
  'alert.return_items.card',
  'alert.return_items.lock',
  'billing.return_reason.cold',
  'billing.return_reason.wrong_item',
  'billing.return_reason.quality',
  'billing.return_reason.late',
  'billing.return_reason.other',
  'audit.action.bill_items_returned',
] as const satisfies readonly MessageKey[];

/** ⚠️ 05 v1.0.41 DB-12: the label key of a return reason (`RETURN_REASONS`). */
export function returnReasonKey(reason: ReturnReason): MessageKey {
  return `billing.return_reason.${reason}` as const;
}

/** ⚠️ 05 v1.0.41 DB-12: the return reasons in their pick order (the hub's list). ⚠️ 12 v1.5 (05 row BL-3): without the
 *  two delivery reasons — only a delivery's paid cancel (12 D-6) sets them, never the desk's return sheet. */
export const RETURN_REASON_CODES: readonly ReturnReason[] = RETURN_REASONS.filter((r) => !(DELIVERY_RETURN_REASONS as readonly string[]).includes(r));

/** ⚠️ 05 v1.0.41 DB-12: the `{units}` a RETURN_UNITS_EXCEEDED text shows (`returnable_units`). */
export function returnableUnits(details: Record<string, unknown>): number {
  return typeof details['returnable_units'] === 'number' ? details['returnable_units'] : 0;
}

/** ⚠️ 05 v1.0.41 DESK-BUILD lane C (DB-9, DB-10, DB-18, DB-20; 01a v2.13 BD-3): the drawer keys (Urdu drafts in ur.ts). */
export const BILLING_KEYS_05_41_C = [
  'billing.petty.kind_drop',
  'billing.drop.title',
  'billing.drop.bag_no',
  'billing.drop.prompt',
  'billing.drop.waiting',
  'billing.shift.cash_to_safe',
  'billing.shift.drawer_held_by',
  'billing.count.by_notes',
  'billing.count.note_value',
  'billing.count.coins',
  'billing.advances.left_today',
  'errors.VALIDATION_FAILED.counted_minor',
  'billing.drawer_drop',
  'billing.drawer_drop_help',
] as const satisfies readonly MessageKey[];
