import { piece } from '../../i18n';
import { seedName } from '../../i18n/seed-names';
import { AUDIT_ACTIONS, GUEST_ACTOR_ID, VOID_REASON_CODES, type AuditAction } from '@pos/domain';
import { isWeighed, itemText, type QtyLine } from '../../i18n/line-qty';
import { t, type MessageKey } from '../../i18n';
import { en, fill } from '../../i18n/en';
import { billLabel } from '../../i18n/token-label';
import type { AuditEntryView } from './api';
import { amountText, ownerDiscountLabel } from '../alerts/labels';
import { dt } from '../desk/i18n';
import { seedReasonKey } from '../desk/flows/Discount';
import type { AuditIconName } from './icons';

// 04 §3.6 action table → the words, tone and icon of an audit row (frames Audit, AuditActions); integrator O5: every
// AUDIT_ACTIONS value has an en / ur label and a group. The two drawn groups ("Voids and comps", "Requests") keep the
// frame's members; the rest are grouped by what the act touches. Never a staff id or ULID, except the unknown-actor id
// the frame draws (O1).

export type AuditTone = 'danger' | 'info' | 'ok' | 'warn' | 'mute' | 'brand';

export type AuditGroup = 'voids_comps' | 'requests' | 'orders_tables' | 'day_stock' | 'kitchen' | 'screens_pins' | 'bills_payments' | 'shifts_cash';

export const AUDIT_GROUPS: readonly AuditGroup[] = ['voids_comps', 'requests', 'orders_tables', 'day_stock', 'kitchen', 'screens_pins', 'bills_payments', 'shifts_cash'];

interface ActionMeta {
  group: AuditGroup;
  tone: AuditTone;
  icon: AuditIconName;
}

export const ACTION_META: Record<AuditAction, ActionMeta> = {
  // Voids and comps (frame AuditActions, in its order)
  void_requested: { group: 'voids_comps', tone: 'danger', icon: 'hourglass' },
  void_answered: { group: 'voids_comps', tone: 'info', icon: 'shield' },
  item_voided: { group: 'voids_comps', tone: 'danger', icon: 'trashx' },
  item_moved_to_stock: { group: 'voids_comps', tone: 'ok', icon: 'box' },
  comp_requested: { group: 'voids_comps', tone: 'brand', icon: 'gift' },
  comp_answered: { group: 'voids_comps', tone: 'info', icon: 'shield' },
  line_comped: { group: 'voids_comps', tone: 'brand', icon: 'gift' },
  // Requests (frame AuditActions)
  request_answered: { group: 'requests', tone: 'info', icon: 'shield' },
  request_withdrawn: { group: 'requests', tone: 'mute', icon: 'undo' },
  request_pin_failed: { group: 'requests', tone: 'warn', icon: 'lock' },
  request_closed: { group: 'requests', tone: 'mute', icon: 'x' },
  // Orders and tables
  item_removed: { group: 'orders_tables', tone: 'mute', icon: 'trash' },
  item_returned: { group: 'orders_tables', tone: 'warn', icon: 'undo' },
  line_weight_set: { group: 'orders_tables', tone: 'info', icon: 'check' },
  order_boosted: { group: 'orders_tables', tone: 'brand', icon: 'clock' },
  order_cancelled: { group: 'orders_tables', tone: 'danger', icon: 'x' },
  order_changed: { group: 'orders_tables', tone: 'info', icon: 'list' }, // 21 R-24
  guest_orders_paused: { group: 'orders_tables', tone: 'warn', icon: 'lock' }, // 02q V-12
  guest_orders_allowed: { group: 'orders_tables', tone: 'info', icon: 'lock' },
  table_qr_code_set: { group: 'orders_tables', tone: 'info', icon: 'lock' },
  table_lock_force_released: { group: 'orders_tables', tone: 'warn', icon: 'lock' },
  table_holder_changed: { group: 'orders_tables', tone: 'info', icon: 'user' },
  // Day and stock
  day_opened: { group: 'day_stock', tone: 'ok', icon: 'cal' },
  day_closed: { group: 'day_stock', tone: 'mute', icon: 'cal' },
  stock_set: { group: 'day_stock', tone: 'info', icon: 'box' },
  stock_added: { group: 'day_stock', tone: 'ok', icon: 'box' },
  zone_stock_set: { group: 'day_stock', tone: 'info', icon: 'box' },
  zone_stock_added: { group: 'day_stock', tone: 'ok', icon: 'box' },
  stock_transferred_out: { group: 'day_stock', tone: 'warn', icon: 'box' },
  // Kitchen and menu
  station_paused: { group: 'kitchen', tone: 'warn', icon: 'clock' },
  station_capacity_set: { group: 'kitchen', tone: 'info', icon: 'clock' },
  item_availability_set: { group: 'kitchen', tone: 'info', icon: 'check' },
  // Screens and PINs
  pin_locked_out: { group: 'screens_pins', tone: 'warn', icon: 'lock' },
  device_pin_locked_out: { group: 'screens_pins', tone: 'warn', icon: 'lock' },
  pin_lockout_cleared: { group: 'screens_pins', tone: 'ok', icon: 'lock' },
  device_paired: { group: 'screens_pins', tone: 'info', icon: 'tablet' },
  device_revoked: { group: 'screens_pins', tone: 'danger', icon: 'tablet' },
  admin_signed_in: { group: 'screens_pins', tone: 'info', icon: 'lock' }, // ⚠️ 04 v1.0.11 (05a v1.0.14 HA-4)
  device_token_rotated: { group: 'screens_pins', tone: 'info', icon: 'tablet' }, // ⚠️ 04 v1.0.11 (00 v1.21 HP-2)
  pairing_token_generated: { group: 'screens_pins', tone: 'info', icon: 'tablet' },
  device_profile_set: { group: 'screens_pins', tone: 'info', icon: 'tablet' }, // 05a §4.5 A-1 (04 v1.0.8)
  // Bills and payments (05 row V-3, R-28)
  bill_opened: { group: 'bills_payments', tone: 'info', icon: 'list' },
  check_bill_printed: { group: 'bills_payments', tone: 'mute', icon: 'list' },
  bill_requested: { group: 'bills_payments', tone: 'info', icon: 'hourglass' },
  splits_set: { group: 'bills_payments', tone: 'info', icon: 'list' },
  discount_requested: { group: 'bills_payments', tone: 'brand', icon: 'hourglass' },
  discount_answered: { group: 'bills_payments', tone: 'info', icon: 'shield' },
  discount_applied: { group: 'bills_payments', tone: 'brand', icon: 'check' },
  discount_removed: { group: 'bills_payments', tone: 'warn', icon: 'undo' },
  service_charge_applied: { group: 'bills_payments', tone: 'info', icon: 'check' },
  service_charge_removed: { group: 'bills_payments', tone: 'warn', icon: 'undo' },
  service_charge: { group: 'bills_payments', tone: 'info', icon: 'check' }, // ⚠️ 05 v1.0.41 DB-6
  payment_added: { group: 'bills_payments', tone: 'ok', icon: 'check' },
  payment_removed: { group: 'bills_payments', tone: 'danger', icon: 'trashx' },
  payment_not_received: { group: 'bills_payments', tone: 'danger', icon: 'trashx' }, // ⚠️ 05 v1.0.47 R-Q4
  unsent_packed: { group: 'bills_payments', tone: 'warn', icon: 'box' }, // ⚠️ 05 v1.0.48 QB-13
  bill_taken_over: { group: 'bills_payments', tone: 'warn', icon: 'user' }, // ⚠️ 05 v1.0.50 S2
  held_removed: { group: 'bills_payments', tone: 'warn', icon: 'trashx' }, // ⚠️ 05 v1.0.72 QA14-12
  owner_sync_reset: { group: 'screens_pins', tone: 'info', icon: 'tablet' }, // 07 v0.9.1 §5.2: subject the hub device
  // ⚠️ 13 v1.0 row AU-1 (04 v1.0.12): customers
  customer_blacklisted: { group: 'orders_tables', tone: 'danger', icon: 'shield' },
  customer_blacklist_lifted: { group: 'orders_tables', tone: 'ok', icon: 'undo' },
  customer_phone_removed: { group: 'orders_tables', tone: 'warn', icon: 'trashx' },
  customer_name_changed: { group: 'orders_tables', tone: 'info', icon: 'user' },
  customer_address_changed: { group: 'orders_tables', tone: 'info', icon: 'list' },
  customer_address_removed: { group: 'orders_tables', tone: 'warn', icon: 'trashx' },
  customer_archived: { group: 'orders_tables', tone: 'warn', icon: 'box' },
  // ⚠️ 14 v0.3 row A-1: suppliers
  supplier_added: { group: 'bills_payments', tone: 'ok', icon: 'user' },
  supplier_opening_entered: { group: 'bills_payments', tone: 'info', icon: 'list' },
  supplier_bill_added: { group: 'bills_payments', tone: 'info', icon: 'list' },
  supplier_bill_reduced: { group: 'bills_payments', tone: 'warn', icon: 'list' },
  supplier_balance_agreed: { group: 'bills_payments', tone: 'info', icon: 'check' },
  supplier_bill_marked: { group: 'bills_payments', tone: 'info', icon: 'list' },
  supplier_paid: { group: 'bills_payments', tone: 'info', icon: 'box' },
  supplier_money_back: { group: 'bills_payments', tone: 'info', icon: 'undo' },
  supplier_entry_undone: { group: 'bills_payments', tone: 'warn', icon: 'undo' },
  delivery_supplier_changed: { group: 'bills_payments', tone: 'warn', icon: 'user' },
  petty_cash_joined: { group: 'bills_payments', tone: 'info', icon: 'box' }, // ⚠️ 15 v0.3 A-1
  petty_cash_unjoined: { group: 'bills_payments', tone: 'warn', icon: 'undo' },
  // ⚠️ 15 v0.3 row A-1: purchase orders
  purchase_order_sent: { group: 'bills_payments', tone: 'info', icon: 'box' },
  purchase_order_moved: { group: 'bills_payments', tone: 'info', icon: 'hourglass' },
  purchase_order_lines_closed: { group: 'bills_payments', tone: 'warn', icon: 'list' },
  // ⚠️ 12 v1.3 row AU-1 (04 v1.0.12): delivery
  delivery_came_back: { group: 'orders_tables', tone: 'warn', icon: 'undo' },
  delivery_address_changed: { group: 'orders_tables', tone: 'info', icon: 'list' },
  delivery_marked_by_desk: { group: 'orders_tables', tone: 'info', icon: 'tablet' },
  rider_settled: { group: 'bills_payments', tone: 'ok', icon: 'box' },
  rider_short_booked: { group: 'bills_payments', tone: 'warn', icon: 'user' },
  rider_short_repaid: { group: 'bills_payments', tone: 'ok', icon: 'undo' },
  rider_short_written_off: { group: 'bills_payments', tone: 'warn', icon: 'trashx' },
  delivery_charge_set: { group: 'bills_payments', tone: 'info', icon: 'list' },
  blacklisted_cod_requested: { group: 'orders_tables', tone: 'warn', icon: 'shield' },
  blacklisted_cod_answered: { group: 'orders_tables', tone: 'info', icon: 'shield' },
  // ⚠️ 12 v1.5 (04 v1.0.13): the design round
  delivery_area_paused: { group: 'orders_tables', tone: 'warn', icon: 'shield' },
  delivery_area_resumed: { group: 'orders_tables', tone: 'ok', icon: 'shield' },
  rider_slip_reprinted: { group: 'orders_tables', tone: 'info', icon: 'list' },
  delivery_pay_plan_changed: { group: 'bills_payments', tone: 'info', icon: 'list' },
  rider_marked_in: { group: 'orders_tables', tone: 'info', icon: 'user' },
  rider_marked_out: { group: 'orders_tables', tone: 'info', icon: 'user' },
  blacklist_requested: { group: 'orders_tables', tone: 'warn', icon: 'shield' },
  blacklist_request_answered: { group: 'orders_tables', tone: 'info', icon: 'shield' },
  // 12r v0.9 row U-1
  delivery_bag_checked: { group: 'orders_tables', tone: 'info', icon: 'box' },
  delivery_came_back_corrected: { group: 'orders_tables', tone: 'warn', icon: 'undo' },
  door_payment_recorded: { group: 'bills_payments', tone: 'info', icon: 'list' },
  door_payment_returned: { group: 'bills_payments', tone: 'warn', icon: 'undo' },
  door_payment_resolved: { group: 'bills_payments', tone: 'info', icon: 'check' },
  door_payment_charged_to_rider: { group: 'bills_payments', tone: 'warn', icon: 'user' },
  door_payment_charge_lifted: { group: 'bills_payments', tone: 'ok', icon: 'undo' },
  buyer_id_waived: { group: 'bills_payments', tone: 'warn', icon: 'shield' },
  invoice_issued: { group: 'bills_payments', tone: 'ok', icon: 'list' },
  // ⚠️ 05 v1.0.101 FB-6
  bill_closed_system_only: { group: 'bills_payments', tone: 'warn', icon: 'list' },
  invoice_fiscalized_later: { group: 'bills_payments', tone: 'info', icon: 'list' }, // ⚠️ 05 v1.0.101 FB-10
  bill_reopened: { group: 'bills_payments', tone: 'warn', icon: 'undo' },
  invoice_credited: { group: 'bills_payments', tone: 'danger', icon: 'undo' },
  fiscal_rejected: { group: 'bills_payments', tone: 'danger', icon: 'x' },
  fiscal_token_changed: { group: 'bills_payments', tone: 'warn', icon: 'lock' },
  comp_removed: { group: 'bills_payments', tone: 'warn', icon: 'gift' },
  bill_closed_empty: { group: 'bills_payments', tone: 'mute', icon: 'x' },
  money_request_raised: { group: 'bills_payments', tone: 'brand', icon: 'hourglass' },
  money_request_answered: { group: 'bills_payments', tone: 'info', icon: 'shield' },
  // 02b-TK takeaway pilot (04 v1.0.9 §3.6: 05 V-4, 02b TK-16)
  cart_check_bill_printed: { group: 'bills_payments', tone: 'mute', icon: 'list' },
  unpaid_handover_requested: { group: 'bills_payments', tone: 'brand', icon: 'hourglass' },
  unpaid_handover_answered: { group: 'bills_payments', tone: 'info', icon: 'shield' },
  unpaid_handover_approved: { group: 'bills_payments', tone: 'warn', icon: 'check' },
  bill_items_returned: { group: 'bills_payments', tone: 'danger', icon: 'undo' }, // 05 v1.0.41 DB-12
  // Shifts and cash (05 row V-3, R-28)
  shift_opened: { group: 'shifts_cash', tone: 'ok', icon: 'clock' },
  shift_counted: { group: 'shifts_cash', tone: 'info', icon: 'check' },
  shift_count_skipped: { group: 'shifts_cash', tone: 'warn', icon: 'x' },
  handover_counted: { group: 'shifts_cash', tone: 'info', icon: 'user' },
  shift_closed: { group: 'shifts_cash', tone: 'mute', icon: 'clock' },
  shift_variance_signed_off: { group: 'shifts_cash', tone: 'warn', icon: 'shield' },
  shift_difference_explained: { group: 'shifts_cash', tone: 'info', icon: 'list' }, // ⚠️ 05 v1.0.46 DB-44
  petty_cash: { group: 'shifts_cash', tone: 'warn', icon: 'box' },
  drawer_opened: { group: 'shifts_cash', tone: 'warn', icon: 'box' },
  orders_carried_over: { group: 'shifts_cash', tone: 'info', icon: 'cal' },
  z_report_issued: { group: 'shifts_cash', tone: 'ok', icon: 'list' },
  // ⚠️ 05 v1.0.41 DB-4, DB-5
  payment_verified: { group: 'bills_payments', tone: 'info', icon: 'shield' },
  card_settlement_recorded: { group: 'shifts_cash', tone: 'info', icon: 'list' },
};

/** ⚠️ 12r v0.12 SW-3: only the rider app writes them: with it off the filter does not offer them; rows that exist are shown */
const RIDER_APP_ACTIONS: ReadonlySet<AuditAction> = new Set([
  'delivery_bag_checked', 'delivery_came_back_corrected', 'door_payment_recorded', 'door_payment_returned', 'door_payment_resolved', 'door_payment_charged_to_rider', 'door_payment_charge_lifted',
]);

/** The actions of a group, in AUDIT_ACTIONS order except the two drawn groups (frame order). */
export function groupActions(g: AuditGroup, riderApp = true): AuditAction[] {
  return (Object.keys(ACTION_META) as AuditAction[]).filter((a) => ACTION_META[a].group === g && (riderApp || !RIDER_APP_ACTIONS.has(a)));
}

/** The "Voids" preset (frame AuditEmpty: 4 actions). */
export const VOIDS_PRESET: readonly AuditAction[] = ['void_requested', 'void_answered', 'item_voided', 'item_moved_to_stock'];

export const isAuditAction = (a: string): a is AuditAction => (AUDIT_ACTIONS as readonly string[]).includes(a);

const key = (k: string) => k as MessageKey;

export function actionText(action: string): string {
  return isAuditAction(action) ? t(key(`audit.action.${action}`)) : action;
}

/**
 * ⚠️ 05 v1.0.61 QA8-8 (R8-8): THE action label of a log row (the laptop and tablet rows and the export read it): a drop
 * to the safe is "Cash to safe" (never "Petty cash"), a return's cash out (`payment_added` with a `return_id`) is
 * "Given back"; every other row its action's words.
 */
export function entryActionText(e: Pick<AuditEntryView, 'action' | 'carried_by'>, detail: Record<string, unknown>): string {
  if (e.carried_by != null) return carriedText(e.carried_by);
  if (e.action === 'petty_cash' && detail['kind'] === 'drop') return t('alert.petty_cash.reason.drop');
  // ⚠️ 02q QA P1-33: and any other money out of a bill (05 D-14, §3.5 (7)): it is no payment added
  if (e.action === 'payment_added' && (typeof detail['return_id'] === 'string' || detail['direction'] === 'out')) return t('audit.action.given_back');
  return actionText(e.action);
}

/** ⚠️ 12r v0.12 DP-12 (QA R-35): THE words of who carries a payment that never came: the activity log, its CSV and the Money trail */
export function carriedText(c: NonNullable<AuditEntryView['carried_by']>): string {
  return c.charge === 'restaurant' ? t('audit.not_received.restaurant') : fill(t('audit.not_received.by'), { name: c.name ?? '—' });
}

/** ⚠️ 12r v0.12 DP-12 (QA R-35): "Rs 500 owed back to him" on a charge taken off after he had repaid some; else null */
export function owedBackText(e: Pick<AuditEntryView, 'owed_back_minor'>): string | null {
  return (e.owed_back_minor ?? 0) > 0 ? fill(t('audit.charge_lifted.owed_back'), { amount: amountText(e.owed_back_minor!) }) : null;
}

/**
 * ⚠️ 05 v1.0.62 QA9-3 (R9-3): THE text of a signed-off cash difference — "Extra Rs 62 · Don’t know · <note>" — read by the
 * activity log and the phone's Money trail (the sign-off row named only "approved")
 */
export function differenceText(d: NonNullable<AuditEntryView['difference']>): string {
  const side = d.variance_minor === null ? null : fill(t(d.variance_minor < 0 ? 'alerts.amount_short' : 'alerts.amount_over'), { amount: amountText(Math.abs(d.variance_minor)) });
  return [side, reasonText('shift_difference_explained', d.reason_code), d.note_text === '' ? null : d.note_text].filter((x): x is string => x !== null).join(' · ');
}

interface ChangeSide {
  order_type: string;
  label: string;
  old_minor: number | null;
  new_minor: number;
}
const isSide = (v: unknown): v is ChangeSide => typeof v === 'object' && v !== null && typeof (v as ChangeSide).label === 'string';

/** 21 R-24: "T7", "Token 12", "Parking · LEB 1234" */
function placeText(s: ChangeSide): string {
  if (s.order_type === 'parking') return `${t('order.parking')} · ${s.label}`;
  return s.order_type === 'dine_in' ? s.label : (billLabel(s.label) ?? s.label);
}

/** 21 R-24: "T7 → Token 12 · 2 × Roghni Naan" */
function changeText(e: Pick<AuditEntryView, 'changed_items'>, detail: Record<string, unknown>): string | null {
  const { from, to } = detail;
  if (!isSide(from) || !isSide(to)) return null;
  const dishes = (e.changed_items ?? [])
    .flatMap((i) => (i.name === null ? [] : [itemText(i.name, { units: i.units, sale_unit: (i.sale_unit ?? 'piece') as QtyLine['sale_unit'], quantity: i.quantity ?? null })]))
    .join(', ');
  return [fill(t('audit.change.way'), { from: placeText(from), to: placeText(to) }), dishes].filter((x) => x !== '').join(' · ');
}

/** 21 R-24: old and new total ("Rs 3,200 → Rs 3,000"; of both bills when both live on), the settings that decided, who took the order first */
function changeReason(e: Pick<AuditEntryView, 'first_taken_by'>, detail: Record<string, unknown>): string | null {
  const { from, to, settings, guest_has_not } = detail;
  if (!isSide(from) || !isSide(to)) return null;
  const totals = (a: number, b: number) => fill(t('audit.change.total'), { old: amountText(a), new: amountText(b) });
  const whole = from.new_minor === 0 && to.old_minor === null;
  const money = whole ? [totals(from.old_minor ?? 0, to.new_minor)] : [from, to].map((s) => `${placeText(s)}: ${s.old_minor === null ? amountText(s.new_minor) : totals(s.old_minor, s.new_minor)}`);
  const used = Array.isArray(settings) ? settings.filter((s): s is string => typeof s === 'string' && `audit.change.${s}` in en).map((s) => t(`audit.change.${s}` as MessageKey)) : [];
  const not_had = Array.isArray(guest_has_not) && guest_has_not.length > 0 ? [t('audit.change.guest_has_not')] : [];
  const first = e.first_taken_by == null ? [] : [fill(t('audit.change.first_taken_by'), { name: e.first_taken_by })];
  return [...money, ...used, ...not_had, ...first].join(' · ');
}

/** ⚠️ 05 v1.0.61 QA8-8 (R8-8): THE reason of a log row — the code in words, the explained difference's note after it */
export function entryReasonText(e: Pick<AuditEntryView, 'action' | 'reason' | 'note_text' | 'difference' | 'owed_back_minor' | 'first_taken_by'> & { detail_json?: string }): string | null {
  if (e.action === 'order_changed') return changeReason(e, detailOf({ detail_json: e.detail_json ?? '{}' })); // 21 R-24
  if (e.owed_back_minor != null) return owedBackText(e);
  // ⚠️ 05 v1.0.62 QA9-3: a sign-off names the difference it signed
  if (e.action === 'shift_variance_signed_off' && e.difference != null) return differenceText(e.difference);
  const words = reasonText(e.action, e.reason);
  const note = e.note_text ?? null;
  if (note === null || note === '') return words;
  return words === null ? note : fill(t('audit.reason.with_note'), { reason: words, note });
}

/** ⚠️ 05 v1.0.61 QA8-8 (R8-8): what goes between a row's table and its text — " · " ("T7 · Cash", never "T7Cash"); a
 *  bare count keeps its space ("T12 ×1") */
export function targetSep(target: { table: string | null; text: string | null }): string {
  return target.table === null || target.text === null ? '' : target.text.startsWith('×') ? ' ' : ' · ';
}

export function actionMeta(action: string): ActionMeta {
  return isAuditAction(action) ? ACTION_META[action] : { group: 'requests', tone: 'mute', icon: 'dot' };
}

export function groupText(g: AuditGroup): string {
  return t(key(`audit.actions.group.${g}`));
}

// ------------------------------------------------------------------------------------------------ outcome

const OUTCOME: Record<string, { tone: AuditTone; icon: AuditIconName }> = {
  moved: { tone: 'ok', icon: 'box' },
  wastage: { tone: 'danger', icon: 'trashx' },
  staff_meal: { tone: 'brand', icon: 'user' },
  other: { tone: 'mute', icon: 'dot' },
  approved: { tone: 'ok', icon: 'check' },
  accepted: { tone: 'ok', icon: 'check' },
  rejected: { tone: 'danger', icon: 'x' },
  declined: { tone: 'danger', icon: 'x' },
  withdrawn: { tone: 'mute', icon: 'undo' },
  pin_invalid: { tone: 'warn', icon: 'lock' },
  answer_failed: { tone: 'warn', icon: 'x' },
  done: { tone: 'ok', icon: 'check' },
  verified: { tone: 'ok', icon: 'check' }, // QA P9-50: a QR payment checked; the hub's word stood there raw
  obsolete: { tone: 'mute', icon: 'x' },
  overridden: { tone: 'mute', icon: 'x' },
  undone: { tone: 'mute', icon: 'undo' },
  expired: { tone: 'mute', icon: 'clock' },
  remake: { tone: 'warn', icon: 'undo' },
  fix: { tone: 'warn', icon: 'undo' },
  manual: { tone: 'danger', icon: 'tablet' },
  owner_removed: { tone: 'danger', icon: 'tablet' },
  paused: { tone: 'warn', icon: 'clock' },
  resumed: { tone: 'ok', icon: 'clock' },
  available: { tone: 'ok', icon: 'check' },
  unavailable: { tone: 'danger', icon: 'x' },
  // 12r v0.9 RC-8 (delivery_bag_checked)
  here: { tone: 'ok', icon: 'box' },
  missing: { tone: 'danger', icon: 'x' },
  full: { tone: 'mute', icon: 'undo' },
  corrections: { tone: 'mute', icon: 'undo' },
};

export const OUTCOMES: readonly string[] = Object.keys(OUTCOME);

/** The outcome pill (frame Audit), or null for an unknown value (shown as plain text). */
export function outcomeOf(outcome: string | null): { text: string; tone: AuditTone; icon: AuditIconName } | null {
  if (outcome === null) return null;
  const o = OUTCOME[outcome];
  if (o === undefined) return null;
  return { text: t(key(`audit.out.${outcome}`)), ...o };
}

// ------------------------------------------------------------------------------------------------ reason

const HOLDER_REASONS = ['take_over', 'handover', 'force_move', 'claimed'];

/**
 * §5 `reason` = `reason_code[: note]`: a V12 void code shows its words (the note after it); a comp reason is the
 * branch's chip label already (02b Q-19) and shows as stored; a table hand-over reason shows its words.
 */
export function reasonText(action: string, reason: string | null): string | null {
  if (reason === null || reason === '') return null;
  if (action === 'table_holder_changed' && HOLDER_REASONS.includes(reason)) return t(key(`audit.reason.${reason}`));
  const at = reason.indexOf(': ');
  const code = at < 0 ? reason : reason.slice(0, at);
  const note = at < 0 ? null : reason.slice(at + 2);
  if (!(VOID_REASON_CODES as readonly string[]).includes(code)) return codeLabel(action, code, note) ?? anyCodeLabel(code, note) ?? seedName(reason);
  const words = t(key(`audit.reason.${code}`));
  return note === null ? words : fill(t('audit.reason.with_note'), { reason: words, note });
}

/**
 * ⚠️ 05 v1.0.50 QD-13 (R3-29): the 05 reason codes read as words (never `regular_customer`): the discount seeds the
 * desk's chips, the payment-removal / not-received / service-charge / comp-removal / reopen / return reasons their
 * shared en / ur keys. A code with no label (an owner's own discount reason) stays as stored.
 */
const REASON_KEYS: Readonly<Record<string, string>> = {
  payment_removed: 'billing.pay_remove.reason.',
  payment_not_received: 'desk.nr.reason.',
  service_charge: 'billing.sc.reason.',
  service_charge_removed: 'billing.sc.reason.',
  comp_removed: 'billing.comp_remove.reason.',
  bill_reopened: 'billing.report.credit_reason.',
  invoice_credited: 'billing.report.credit_reason.',
  bill_items_returned: 'billing.return_reason.',
  item_returned: 'billing.return_reason.',
  customer_archived: 'cust.why.', // 12r v0.10 §6.8
  delivery_came_back: 'dd.reason.', // ⚠️ 04 v1.0.18 (row U-2)
  rider_short_written_off: 'dc.wo.',
};
const DISCOUNT_ACTIONS: ReadonlySet<string> = new Set(['discount_requested', 'discount_answered', 'discount_applied', 'discount_removed']);

function codeLabel(action: string, code: string, note: string | null): string | null {
  let words: string | null = null;
  if (DISCOUNT_ACTIONS.has(action)) {
    // ⚠️ 05 v1.0.96 DR-1: a seed the owner renamed reads the owner's label
    const owner = ownerDiscountLabel(code);
    const k = seedReasonKey(code, owner);
    if (k !== null) words = dt(k);
    else if (owner !== undefined) words = owner;
  } else {
    const prefix = REASON_KEYS[action];
    const k = prefix === undefined ? null : `${prefix}${code}`;
    if (k !== null && Object.hasOwn(en, k)) words = t(k as MessageKey);
  }
  if (words === null) return null;
  return note === null ? words : fill(t('audit.reason.with_note'), { reason: words, note });
}

/**
 * ⚠️ 05 v1.0.61 QA8-8 (R8-8): a reason code the row's own action does not label (a request's reason on
 * money_request_*, a difference's reason, a drop) reads through every reason label the alerts and the desk use; a code
 * no label knows reads as words ("wrong_item_billed" → "Wrong item billed") — never the raw code.
 */
const ANY_REASON_PREFIXES = ['billing.report.credit_reason.', 'billing.return_reason.', 'billing.sc.reason.', 'billing.comp_remove.reason.', 'billing.pay_remove.reason.', 'desk.nr.reason.'];
const DIFF_REASON_WORDS: Readonly<Record<string, () => string>> = {
  change: () => dt('shift.r.change'),
  petty: () => dt('shift.r.petty'),
  card_as_cash: () => dt('shift.r.card_as_cash'),
  unknown: () => dt('shift.r.unknown'),
  count_again: () => t('billing.desk.r_miscounted'),
  drop: () => t('alert.petty_cash.reason.drop'),
  advance: () => t('alert.petty_cash.reason.advance'),
};
/** ⚠️ 05 v1.0.61 QA8-8 (R8-8): THE last resort for a code no label knows — words, never snake_case ("slip_warning" →
 *  "Slip warning"); the activity log, the day close's request names and the phone checklist all end here */
export function codeWords(code: string): string {
  return code.charAt(0).toUpperCase() + code.slice(1).replace(/_/g, ' ');
}
function anyCodeLabel(code: string, note: string | null): string | null {
  let words: string | null = DIFF_REASON_WORDS[code]?.() ?? null;
  if (words === null) {
    const k = ANY_REASON_PREFIXES.map((p) => `${p}${code}`).find((x) => Object.hasOwn(en, x));
    if (k !== undefined) words = t(k as MessageKey);
  }
  if (words === null && /^[a-z]+(_[a-z]+)+$/.test(code)) words = codeWords(code);
  if (words === null) return null;
  return note === null ? words : fill(t('audit.reason.with_note'), { reason: words, note });
}

/** ⚠️ 05 v1.0.50 QD-13 (R3-29): a token bill reads like the desk — "Token 6" (the hub's "#6", "#6 2026-11-28"). */
export function billText(bill: string | null): string | null {
  // ⚠️ 05 v1.0.55 QA5-18 (R5-18): the one shared helper
  // ⚠️ 05 v1.0.60 QA7-27 (R7-27): a parking key reads "Parking · LEC 2210" — never the hub's raw "PARKING LEC 2210 SEDAN"
  const parking = bill === null ? null : /^PARKING\s+(.*?)\s*\S+$/.exec(bill.trim());
  if (parking !== null && parking[1] !== '') return `${t('order.parking')} · ${parking[1]}`;
  return billLabel(bill);
}

// ------------------------------------------------------------------------------------------------ who, target

/** "01JDQ…G7Q2": the frame's shortened id for an actor with no name (O1). */
export function shortId(id: string): string {
  return id.length <= 10 ? id : `${id.slice(0, 5)}…${id.slice(-4)}`;
}

export function detailOf(e: Pick<AuditEntryView, 'detail_json'>): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(e.detail_json);
    return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const PAYMENT_ACTIONS: ReadonlySet<string> = new Set(['payment_added', 'payment_removed', 'payment_not_received']); // ⚠️ 05 v1.0.50 S1: − stray_card_charge

/** ⚠️ 04 v1.0.18 (row U-2): a row of a delivery or of a rider: the CSV names its order and its rider as the screen does */
export const isDeliveryRow = (action: string): boolean => /^(delivery_|door_payment_|rider_)/.test(action);

/** ⚠️ 04 v1.0.19 (row U-3, 12r QA R-14): when it was tapped, if that is a minute or more before it arrived here; else null */
export function tappedAt(e: AuditEntryView, detail: Record<string, unknown> = detailOf(e)): number | null {
  const at = detail['happened_at'];
  return typeof at === 'number' && e.recorded_at - at >= 60_000 ? at : null;
}

/** Target (frame Audit): the table chip and "item ×units" when the row holds them; a device name for screen rows. */
export function targetOf(e: AuditEntryView, detail: Record<string, unknown> = detailOf(e)): { table: string | null; text: string | null } {
  if (e.action === 'order_changed') return { table: null, text: changeText(e, detail) }; // 21 R-24
  // ⚠️ 05 v1.0.48 QB-10 (R2-13): a payment row names its bill (the hub's `bill_identifier`: a token, a table bill's
  // identifier); any other row keeps its table, else the bill
  // ⚠️ 05 v1.0.50 QD-13 (R3-29): a token reads "Token 6"; a payment row's text is its method (the hub's payment_mode_name)
  const bill = billText(e.bill_identifier ?? null);
  const table = (PAYMENT_ACTIONS.has(e.action) ? bill : null) ?? e.table_name ?? e.table_code ?? bill;
  // ⚠️ 05 v1.0.50 QD-13 (R3-21): an advance names its recipient
  const method = PAYMENT_ACTIONS.has(e.action) ? (e.payment_mode_name == null ? null : seedName(e.payment_mode_name)) : (e.advance_staff_name ?? null);
  // ⚠️ 05 v1.0.81 QA21-9: a void / removal row names its item (the hub's `item_name`): "T9 · Garlic Naan ×1"
  const item = typeof detail['item'] === 'string' ? detail['item'] : (e.item_name ?? null) !== null ? e.item_name! : typeof detail['device_name'] === 'string' ? detail['device_name'] : method;
  const units = typeof detail['units'] === 'number' ? detail['units'] : null;
  // ⚠️ 05 v1.0.94 D7G-1: a weighed line's row reads its weight ("1.25 kg Fried Fish"), never "Fried Fish ×1"
  if (item !== null && units !== null && e.item_qty != null && isWeighed({ sale_unit: e.item_qty.sale_unit as QtyLine['sale_unit'] })) {
    return { table, text: itemText(item, { units, sale_unit: e.item_qty.sale_unit as QtyLine['sale_unit'], quantity: e.item_qty.quantity }) };
  }
  // ⚠️ 05 v1.0.60 QA7-27 (R7-27): a name that already ends in a count ("Seekh Kabab ×6") takes its units in front —
  // "1 × Seekh Kabab ×6", never "Seekh Kabab ×6 ×1"
  if (item !== null && units !== null && /×\s*\d+$/.test(item)) return { table, text: piece(`${units} × ${item}`) };
  const parts = [item, units === null ? null : `×${units}`].filter((p): p is string => p !== null);
  return { table, text: parts.length === 0 ? null : parts.join(' ') };
}

/** 05a §4.5 A-1, G-b: the `staff_ids` of a `device_profile_set` row's detail (ids only; the names come from audit-staff at read). */
export function profileStaffIds(e: AuditEntryView, detail: Record<string, unknown> = detailOf(e)): string[] {
  if (e.action !== 'device_profile_set') return [];
  const ids = detail['staff_ids'];
  return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : [];
}

/** The approver's method tag (§8: "in person", "on requester's device"; O3: the tag in sentence case). */
export type MethodTag = 'in_person' | 'on_requester_device';

export function methodOf(e: AuditEntryView, detail: Record<string, unknown> = detailOf(e)): MethodTag | null {
  if (e.method === 'in_person') return 'in_person';
  if (detail['on_requester_device'] === true) return 'on_requester_device';
  return null;
}

/** 02q X-8: who did it; a guest's phone is no member of staff, and its events do not say which guest. */
export const actorName = (e: Pick<AuditEntryView, 'actor_name' | 'actor_staff_id'>): string | null =>
  e.actor_name ?? (e.actor_staff_id === GUEST_ACTOR_ID ? t('comp.reason.guest') : null);
