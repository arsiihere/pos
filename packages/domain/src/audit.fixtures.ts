// Test data for 04 §10 test 50 (not exported from the package index): one event fixture per row of the §3.6 action
// table, in the real @pos/events payload shapes, and events-only lookups. Used by `audit.test.ts` (pure map) and by
// the hub's `test/audit/fixtures-parse.int.test.ts`, which parses every fixture with the @pos/events registry first.
import type { AuditEvent, AuditLookups, AuditRequestRef } from './audit.js';


// 05's actions (row V-3): mapped by 05 through registerAuditAction / registerRequestAction, so 04 has no event fixture.
export const FROM_05 = [
  'fiscal_token_changed', 'bill_opened', 'check_bill_printed', 'bill_requested', 'splits_set', 'discount_requested',
  'discount_answered', 'discount_applied', 'discount_removed', 'service_charge_removed', 'service_charge_applied',
  'service_charge', // ⚠️ 05 v1.0.41 DB-6
  'payment_added', 'payment_removed', 'buyer_id_waived', 'invoice_issued', 'bill_closed_system_only', 'invoice_fiscalized_later', 'bill_reopened', 'invoice_credited',
  'fiscal_rejected', 'comp_removed', 'money_request_raised', 'money_request_answered', 'shift_opened', 'shift_counted',
  'shift_count_skipped', 'handover_counted', 'shift_closed', 'shift_variance_signed_off', 'bill_closed_empty',
  'petty_cash', 'drawer_opened', 'orders_carried_over', 'z_report_issued',
  // 05 V-4 and 02b TK-16 (04 v1.0.9 §3.6): also mapped through registration (billing / orders), not built in
  'cart_check_bill_printed', 'unpaid_handover_requested', 'unpaid_handover_answered', 'unpaid_handover_approved',
  // ⚠️ 05 v1.0.41 DB-4, DB-5: billing's registerAuditAction (PaymentVerified, CardSettlementRecorded)
  'payment_verified', 'card_settlement_recorded',
  // 05 v1.0.41 DB-12: mapped through billing's registerAuditAction
  'bill_items_returned',
  // ⚠️ 05 v1.0.46 DB-44: billing's registerAuditAction (ShiftDifferenceExplained)
  'shift_difference_explained',
  // ⚠️ 05 v1.0.47 R-Q4: billing's registerAuditAction (PaymentRemoved { reason_code: 'payment_not_received' })
  'payment_not_received',
  // ⚠️ 05 v1.0.48 QB-13: billing's registerAuditAction (UnsentLinesPacked)
  'unsent_packed',
  // ⚠️ 05 v1.0.50 S2: billing's registerAuditAction (BillTakenOver)
  'bill_taken_over',
  // ⚠️ 05 v1.0.72 QA14-12: billing's registerAuditAction (HeldLinesRemoved)
  'held_removed',
  // 07 v0.9.1 §5.2: owner-view's registerAuditAction (OwnerSyncReset); not built in either
  'owner_sync_reset',
  // ⚠️ 13 v1.0 row AU-1 (04 v1.0.12): customers' registerAuditAction (apps/hub/src/customers/audit-map.ts); not built in
  'customer_blacklisted', 'customer_blacklist_lifted', 'customer_phone_removed', 'customer_name_changed',
  'customer_address_changed', 'customer_address_removed', 'customer_archived',
  // ⚠️ 14 v0.3 row A-1: suppliers' registerAuditAction (apps/hub/src/suppliers/audit-map.ts)
  'supplier_added', 'supplier_opening_entered', 'supplier_bill_added', 'supplier_bill_reduced', 'supplier_bill_marked', 'supplier_paid', 'supplier_money_back', 'supplier_entry_undone', 'supplier_balance_agreed', 'delivery_supplier_changed',
  // ⚠️ 15 v0.3 row A-1: purchase orders' registerAuditAction (apps/hub/src/purchase/audit-map.ts)
  'purchase_order_sent', 'purchase_order_moved', 'purchase_order_lines_closed',
  // ⚠️ 15 v0.3 O-31, O-33: suppliers' registerAuditAction (apps/hub/src/suppliers/audit-map.ts)
  'petty_cash_joined', 'petty_cash_unjoined',
  // ⚠️ 12 v1.3 row AU-1 (04 v1.0.12): delivery's registerAuditAction / registerRequestAction (apps/hub/src/delivery/audit-map.ts)
  'delivery_came_back', 'delivery_address_changed', 'delivery_marked_by_desk', 'rider_settled', 'rider_short_booked', 'rider_short_repaid', 'rider_short_written_off', 'delivery_charge_set', 'blacklisted_cod_requested', 'blacklisted_cod_answered',
  // ⚠️ 12 v1.5 (04 v1.0.13): delivery's design-round maps (apps/hub/src/delivery/audit-map.ts)
  'delivery_area_paused', 'delivery_area_resumed', 'rider_slip_reprinted', 'delivery_pay_plan_changed', 'rider_marked_in', 'rider_marked_out', 'blacklist_requested', 'blacklist_request_answered',
  // 12r v0.9 row U-1: delivery's rider outcomes (apps/hub/src/delivery/audit-map.ts)
  'delivery_bag_checked', 'delivery_came_back_corrected',
  'door_payment_recorded', 'door_payment_returned', 'door_payment_resolved', 'door_payment_charged_to_rider', 'door_payment_charge_lifted',
];

export const ENV_ACTOR = 'st-env';
let seq = 0;

export function ev(event_type: string, payload: Record<string, unknown>, over: Partial<AuditEvent> = {}): AuditEvent {
  seq += 1;
  return {
    seq,
    event_id: `ev-${seq}`,
    event_type,
    stream_type: 'order',
    stream_id: 'O7',
    recorded_at: 1_000 + seq,
    actor_id: ENV_ACTOR,
    device_id: 'dev-1',
    payload,
    ...over,
  };
}

export const VOID_REQ: AuditRequestRef = {
  kind: 'void_approval',
  requester_staff_id: 'st-hamza',
  order_id: 'O7',
  table_code: 'T12',
  answerer_staff_id: 'st-imran',
};

export function lookups(requests: Record<string, AuditRequestRef> = {}, tables: Record<string, string> = {}): AuditLookups {
  return {
    requestOf: (id) => requests[id] ?? null,
    tableOf: (id) => tables[id] ?? null,
  };
}

export const L = lookups(
  {
    A9: VOID_REQ,
    C1: { kind: 'comp', requester_staff_id: 'st-hamza', order_id: 'O7', table_code: 'T12', answerer_staff_id: null },
    R1: { kind: 'table_takeover', requester_staff_id: 'st-ali', order_id: null, table_code: null, answerer_staff_id: null },
  },
  { O7: 'tbl-12' },
);

export function raised(kind: string, request: boolean, over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    alert_id: kind === 'void_approval' ? 'A9' : 'C1',
    kind,
    family: 'urgent',
    subject_stream_type: 'order',
    subject_stream_id: 'O7',
    dedupe_key: `${kind}:K1`,
    requester_staff_id: 'st-hamza',
    target: { kind: 'answerers' },
    values:
      kind === 'void_approval'
        ? { order_id: 'O7', order_item_id: 'K1', units: 1, reason_code: 'quality', note: null, disposition: 'moved', disposition_note: null, touched_ids: ['K1'], line_dispositions: { K1: 'moved' }, refund_minor: 240000, comp_voided_minor: 0 }
        : { order_id: 'O7', order_item_id: 'K1', units: 1, reason_code: 'guest', note: null },
    display: { kind_label_key: `alert.${kind}.lock`, table_code: 'T12', requester_name: 'Hamza' },
    details: { item: 'Mutton Karahi', quantity: 1, amount: 240000, reason: 'quality', disposition: 'void.disposition.moved' },
    hidden_from: null,
    request: request ? { answers: ['approve', 'reject'], right_mode: 'approval', base_permission: 'void-item', range_permission: 'approve-void', approver_role_ids: ['r-mgr'], receiver_staff_id: null, needs_pin: 'always' } : null,
    ...over,
  };
}

/** One fixture per row of the §3.6 action table (both event types where a row names two). */
export function fixtures(): Array<{ action: string; event: AuditEvent }> {
  return [
    { action: 'void_requested', event: ev('AlertRaised', raised('void_approval', true)) },
    { action: 'void_answered', event: ev('RequestAnswered', { alert_id: 'A9', decision: 'approve', answerer_staff_id: 'st-imran', method: 'pin', device_id: 'dev-2', on_requester_device: false }) },
    { action: 'comp_answered', event: ev('RequestAnswered', { alert_id: 'C1', decision: 'reject', answerer_staff_id: 'st-imran', method: 'session', device_id: 'dev-2', on_requester_device: false }) },
    { action: 'request_answered', event: ev('RequestAnswered', { alert_id: 'R1', decision: 'accept', answerer_staff_id: 'st-imran', method: 'session', device_id: 'dev-2', on_requester_device: false }, { stream_type: 'table', stream_id: 'tbl-4' }) },
    { action: 'request_withdrawn', event: ev('RequestWithdrawn', { alert_id: 'A9', by_staff_id: 'st-hamza' }) },
    { action: 'request_pin_failed', event: ev('RequestPinFailed', { alert_id: 'A9', subject_stream_type: 'order', subject_stream_id: 'O7', answerer_staff_id: 'st-imran', method: 'pin', device_id: 'dev-1', requester_staff_id: 'st-hamza', outcome: 'pin_invalid', error_code: 'PIN_INVALID' }, { stream_type: 'audit', stream_id: 'A9' }) },
    { action: 'item_voided', event: ev('ItemVoided', { order_item_id: 'K1', units: 1, refund_minor: 240000, comp_voided_minor: 0, alert_id: 'A9', approver_staff_id: 'st-imran', note: null, disposition_note: null, requester_staff_id: 'st-hamza', reason_code: 'quality', disposition: 'moved' }) },
    { action: 'item_moved_to_stock', event: ev('ItemMovedToStock', { order_item_id: 'K1', units: 1 }) },
    { action: 'item_removed', event: ev('ItemRemoved', { order_item_id: 'K2', units: 1 }) },
    { action: 'comp_requested', event: ev('AlertRaised', raised('comp', true)) },
    { action: 'line_comped', event: ev('LineComped', { order_item_id: 'K1', units: 1, value_minor: 50000, reason_code: 'guest', note: 'regular', requester_staff_id: 'st-hamza', alert_id: 'C1', approver_staff_id: 'st-imran' }) },
    { action: 'item_returned', event: ev('ItemReturned', { order_item_id: 'K1', mode: 'remake', replacement_order_item_id: 'K9' }) },
    { action: 'item_returned', event: ev('OrderLinesAdded', { order_id: 'O7', order_item_ids: ['K8'], groups: [], lines: [{ order_item_id: 'K8', station_id: 'S1', alternates: [], point_id: null, carry_ms: 0, from_stock: false, weight_pct: 100, max_early_ms: 0, max_late_ms: null, max_carry_ms: null, return_of: { order_item_id: 'K1', mode: 'fix' }, cook_ms_override: null }] }) },
    { action: 'line_weight_set', event: ev('LineWeightSet', { order_item_id: 'F1', quantity: 750, line_total_minor: 337500 }) },
    { action: 'order_boosted', event: ev('OrderBoosted', { order_id: 'O7' }) },
    { action: 'order_cancelled', event: ev('OrderCancelled', { order_id: 'O7' }) },
    {
      action: 'order_changed',
      event: ev('OrderLinesMoved', {
        order_id: 'O7', from_order_id: 'O6', change_id: 'CH1', order: {
          first_placed_by: 'st-hamza', order_type: 'takeaway', table_key: 'O7', bill_key: 'O7', adds_to_order_id: null, token: 12,
          business_date: '2026-11-12', held: false, pickup_at_ms: null, first_placed_at_ms: 1_000,
        },
        lines: [{ order_item_id: 'K1', from_units: 1, units: 1, stage: 'sent', point_id: null }], groups: [], replan: [], pack: [], fall_minor: 20_000, ok_alert_id: null, guest_has_not: [],
        log: { from: { order_type: 'dine_in', label: 'T7', old_minor: 320000, new_minor: 0 }, to: { order_type: 'takeaway', label: '#12', old_minor: null, new_minor: 300000 }, lines: [{ order_item_id: 'K1', units: 1 }], settings: [] },
      }),
    },
    { action: 'day_opened', event: ev('BusinessDayOpened', { business_date: '2026-11-12', stock_units: {}, draws: {} }, { stream_type: 'hub', stream_id: 'br-1' }) },
    { action: 'day_closed', event: ev('BusinessDayClosed', {}, { stream_type: 'hub', stream_id: 'br-1' }) },
    { action: 'table_lock_force_released', event: ev('TableLockReleased', { table_id: 'tbl-4', seating_id: 'se-1', staff_id: 'st-ali', reason: 'force', by_staff_id: ENV_ACTOR }, { stream_type: 'table', stream_id: 'tbl-4' }) },
    { action: 'table_holder_changed', event: ev('TableHolderChanged', { table_id: 'tbl-4', seating_id: 'se-1', from_staff_id: 'st-ali', to_staff_id: 'st-hamza', reason: 'handover', by_staff_id: ENV_ACTOR }, { stream_type: 'table', stream_id: 'tbl-4' }) },
    { action: 'guest_orders_paused', event: ev('GuestOrdersPaused', { table_id: 'tbl-4', paused: true, by_staff_id: ENV_ACTOR }, { stream_type: 'table', stream_id: 'tbl-4' }) },
    { action: 'guest_orders_allowed', event: ev('GuestOrdersPaused', { table_id: 'tbl-4', paused: false, by_staff_id: ENV_ACTOR }, { stream_type: 'table', stream_id: 'tbl-4' }) },
    { action: 'table_qr_code_set', event: ev('TableQrCodeSet', { table_id: 'tbl-4', code: 'AAAAAAAAAAA4', by_staff_id: ENV_ACTOR }, { stream_type: 'table', stream_id: 'tbl-4' }) },
    { action: 'pin_locked_out', event: ev('StaffPinLockedOut', { staff_id: 'st-ali', locked_until: 9_000, failed_count: 5 }, { stream_type: 'staff', stream_id: 'st-ali', actor_id: null }) },
    { action: 'device_pin_locked_out', event: ev('DevicePinLockedOut', { subject_type: 'device', subject_id: 'dev-3', locked_until: 9_000, failed_count: 10 }, { stream_type: 'hub', stream_id: 'br-1', actor_id: null }) },
    { action: 'pin_lockout_cleared', event: ev('PinLockoutCleared', { subject_type: 'staff', subject_id: 'st-ali' }, { stream_type: 'staff', stream_id: 'st-ali' }) },
    { action: 'device_paired', event: ev('DevicePaired', { device_id: 'dev-4', device_name: 'Tab 4', device_type: 'tablet', station_id: null, owner_staff_id: null, pairing_token_id: 'pt-1', pairing_request_id: null }, { stream_type: 'hub', stream_id: 'br-1' }) },
    { action: 'device_profile_set', event: ev('DeviceProfileSet', { device_id: 'dev-4', device_name: 'Tab 4', access: 'everyone', staff_ids: [], screens: ['dine_in', 'manager'], point_id: null, profile_version: 1, cause: 'approved', needs_review: false }, { stream_type: 'hub', stream_id: 'br-1' }) },
    { action: 'admin_signed_in', event: ev('SessionStarted', { session_id: 'se-9', kind: 'admin', staff_id: 'st-mgr', station_id: null, device_id: 'dev-4', idle_ttl_ms: 180_000 }, { stream_type: 'staff', stream_id: 'st-mgr' }) },
    { action: 'device_token_rotated', event: ev('DeviceTokenRotated', { device_id: 'dev-4', pair_request_id: 'hub-console' }, { stream_type: 'hub', stream_id: 'dev-4', actor_id: null }) },
    { action: 'device_revoked', event: ev('DeviceRevoked', { device_id: 'dev-4', reason: 'lost', cause: 'manual' }, { stream_type: 'hub', stream_id: 'br-1' }) },
    { action: 'pairing_token_generated', event: ev('DevicePairingTokenGenerated', { pairing_token_id: 'pt-1', device_type: 'tablet', owner_staff_id: null, expires_at: 9_000 }, { stream_type: 'hub', stream_id: 'br-1' }) },
    { action: 'station_paused', event: ev('StationPauseSet', { station_id: 'grill', paused: true }, { stream_type: 'station', stream_id: 'grill' }) },
    { action: 'station_capacity_set', event: ev('StationCapacitySet', { station_id: 'grill', capacity_override: 3, previous: null, reason: 'manager' }, { stream_type: 'station', stream_id: 'grill' }) },
    { action: 'item_availability_set', event: ev('ItemMadeAvailable', { item_id: 'karahi' }, { stream_type: 'stock', stream_id: 'karahi' }) },
    { action: 'item_availability_set', event: ev('ItemMadeUnavailable', { item_id: 'karahi' }, { stream_type: 'stock', stream_id: 'karahi' }) },
    { action: 'request_closed', event: ev('AlertClosed', { alert_id: 'A9', reason: 'obsolete', by_staff_id: 'st-imran', note: null }) },
    { action: 'stock_set', event: ev('StockSet', { stock_item_id: 'naan', on_hand: 40, unit: 'piece' }, { stream_type: 'stock', stream_id: 'naan' }) },
    { action: 'stock_added', event: ev('StockAdded', { stock_item_id: 'naan', quantity: 10, unit: 'piece' }, { stream_type: 'stock', stream_id: 'naan' }) },
    { action: 'zone_stock_set', event: ev('ZoneStockSet', { zone_id: 'z-1', item_id: 'pepsi', on_hand: 24, previous: 20 }, { stream_type: 'table', stream_id: 'z-1' }) },
    { action: 'zone_stock_added', event: ev('ZoneStockAdded', { zone_id: 'z-1', item_id: 'pepsi', quantity: 6, transfers: [] }, { stream_type: 'table', stream_id: 'z-1' }) },
    { action: 'stock_transferred_out', event: ev('StockTransferredOut', { stock_item_id: 'pepsi', quantity: 6, zone_id: 'z-1' }, { stream_type: 'stock', stream_id: 'pepsi' }) },
  ];
}
