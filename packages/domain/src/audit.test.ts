import { afterEach, describe, expect, it } from 'vitest';
import * as domain from './index';
import {
  AUDIT_ACTIONS,
  auditEventTypes,
  registerAuditAction,
  registerRequestAction,
  resetAuditActions,
  sealAuditActions,
  toAuditEntry,
} from './audit';
import { ENV_ACTOR, ev, FROM_05, fixtures, L, raised } from './audit.fixtures';

// 04 §3.6, §10 tests 50, 53, 56: the pure map with events-only lookups.

afterEach(() => resetAuditActions());

describe('AUDIT_ACTIONS', () => {
  it('[04 §3.6] holds exactly the action table', () => {
    expect([...AUDIT_ACTIONS].sort()).toStrictEqual(
      [
        'void_requested', 'void_answered', 'comp_answered', 'request_answered', 'request_withdrawn', 'request_pin_failed',
        'item_voided', 'item_moved_to_stock', 'item_removed', 'comp_requested', 'line_comped', 'item_returned',
        'item_taken_back', // 24 v0.3 T-11
        'line_weight_set', 'order_boosted', 'order_cancelled', 'day_opened', 'day_closed', 'table_lock_force_released',
        'table_holder_changed', 'guest_orders_paused', 'guest_orders_allowed', 'table_qr_code_set', 'pin_locked_out', 'device_pin_locked_out', 'pin_lockout_cleared', 'device_paired',
        'device_revoked', 'pairing_token_generated', 'station_paused', 'station_capacity_set', 'item_availability_set',
        'request_closed', 'stock_set', 'stock_added', 'zone_stock_set', 'zone_stock_added', 'stock_transferred_out',
        // 05 rows V-3 (04 v1.0.7 §3.6)
        'fiscal_token_changed', 'bill_opened', 'check_bill_printed', 'bill_requested', 'splits_set', 'discount_requested',
        'discount_answered', 'discount_applied', 'discount_removed', 'service_charge_removed', 'service_charge_applied',
        'service_charge', // ⚠️ 05 v1.0.41 DB-6
        'bill_closed_system_only', // ⚠️ 05 v1.0.101 FB-6
        'invoice_fiscalized_later', // ⚠️ 05 v1.0.101 FB-10
        'payment_added', 'payment_removed', 'buyer_id_waived', 'invoice_issued', 'bill_reopened', 'invoice_credited',
        'fiscal_rejected', 'comp_removed', 'money_request_raised', 'money_request_answered', 'shift_opened', 'shift_counted',
        'shift_count_skipped', 'handover_counted', 'shift_closed', 'shift_variance_signed_off', 'bill_closed_empty',
        'petty_cash', 'drawer_opened', 'orders_carried_over', 'z_report_issued',
        // 05a row A-1 (04 v1.0.8 §3.6)
        'device_profile_set',
        // ⚠️ 04 v1.0.11 (05a v1.0.14 HA-4)
        'admin_signed_in', 'device_token_rotated',
        // 05 V-4 and 02b TK-16 (04 v1.0.9 §3.6, Tier 1)
        'cart_check_bill_printed', 'unpaid_handover_requested', 'unpaid_handover_answered', 'unpaid_handover_approved',
        // ⚠️ 05 v1.0.41 DB-4, DB-5
        'payment_verified', 'card_settlement_recorded',
        // 05 v1.0.41 DB-12
        'bill_items_returned',
        // 05 v1.0.46 DB-44
        'shift_difference_explained',
        // 05 v1.0.47 R-Q4
        'payment_not_received',
        // 05 v1.0.48 QB-13
        'unsent_packed',
        // 05 v1.0.50 S2
        'bill_taken_over',
        // 05 v1.0.72 QA14-12
        'held_removed',
        // 07 v0.9.1 §5.2
        'owner_sync_reset',
        // ⚠️ 13 v1.0 row AU-1 (04 v1.0.12)
        'customer_blacklisted',
        'customer_blacklist_lifted',
        'customer_phone_removed',
        'customer_name_changed',
        'customer_address_changed',
        'customer_address_removed',
        'customer_archived',
        // ⚠️ 14 v0.3 row A-1
        'supplier_added',
        'supplier_opening_entered',
        'supplier_bill_added',
        'supplier_bill_reduced',
        'supplier_bill_marked',
        'supplier_paid',
        'supplier_money_back',
        'supplier_entry_undone',
        'supplier_balance_agreed',
        'delivery_supplier_changed',
        // ⚠️ 15 v0.3 row A-1
        'purchase_order_sent',
        'purchase_order_moved',
        'purchase_order_lines_closed',
        'petty_cash_joined',
        'petty_cash_unjoined',
        // ⚠️ 12 v1.3 row AU-1 (04 v1.0.12)
        'delivery_came_back',
        'delivery_address_changed',
        'delivery_marked_by_desk',
        'rider_settled',
        'rider_short_booked',
        'rider_short_repaid',
        'rider_short_written_off',
        'delivery_charge_set',
        'blacklisted_cod_requested',
        'blacklisted_cod_answered',
        // ⚠️ 12 v1.5 (04 v1.0.13)
        'delivery_area_paused', 'delivery_area_resumed', 'rider_slip_reprinted', 'delivery_pay_plan_changed',
        'rider_marked_in', 'rider_marked_out', 'blacklist_requested', 'blacklist_request_answered',
        // 12r v0.9 row U-1
        'delivery_bag_checked', 'delivery_came_back_corrected',
        'door_payment_recorded', 'door_payment_returned', 'door_payment_resolved', 'door_payment_charged_to_rider', 'door_payment_charge_lifted',
      ].sort(),
    );
  });

  it('[04 §4.2] is exported from the domain index with toAuditEntry and registerAuditAction', () => {
    expect(domain.AUDIT_ACTIONS).toBe(AUDIT_ACTIONS);
    expect(domain.toAuditEntry).toBe(toAuditEntry);
    expect(domain.registerAuditAction).toBe(registerAuditAction);
  });
});

describe('toAuditEntry', () => {
  it('[04 #50] every AUDIT_ACTIONS row maps from its event fixture', () => {
    const all = fixtures();
    for (const { action, event } of all) {
      const entry = toAuditEntry(event, L);
      expect(entry?.action, event.event_type).toBe(action);
      expect(entry?.seq).toBe(event.seq);
      expect(entry?.event_id).toBe(event.event_id);
      expect(entry?.recorded_at).toBe(event.recorded_at);
      expect(entry?.device_id).toBe(event.device_id);
      // §3.6: the envelope actor is always kept.
      expect(entry?.detail.envelope_actor_id, action).toBe(event.actor_id);
    }
    expect(new Set(all.map((f) => f.action))).toStrictEqual(new Set(AUDIT_ACTIONS.filter((a) => !FROM_05.includes(a))));
  });

  it('[04 #50] every mapped event type is in auditEventTypes(); the fixtures cover them all', () => {
    expect(new Set(fixtures().map((f) => f.event.event_type))).toStrictEqual(new Set(auditEventTypes()));
  });

  it('[04 #50] unmapped events → null (sessions, presence, engine, ItemServed, config applies)', () => {
    for (const t of ['SessionStarted', 'PresenceSet', 'ItemStarted', 'ItemDone', 'ItemServed', 'FireDispatched', 'BranchConfigApplied', 'StaffDirectoryApplied', 'ClockAlarm', 'AlertSeen', 'AlertDelivered', 'OrderPlaced', 'TicketReprinted', 'StockReleased', 'StockReserved']) {
      expect(toAuditEntry(ev(t, {}), L), t).toBeNull();
    }
  });

  it('[04 #50] filtered event shapes → null: a non-request alert, a non-force lock release, a moved StockAdded, a close of a non-request alert, an OrderLinesAdded without a fix line', () => {
    expect(toAuditEntry(ev('AlertRaised', raised('void_approval', false)), L)).toBeNull();
    expect(toAuditEntry(ev('AlertRaised', raised('table_takeover', true, { alert_id: 'R1' })), L)).toBeNull();
    expect(toAuditEntry(ev('TableLockReleased', { table_id: 't', seating_id: 's', staff_id: 'a', reason: 'released' }), L)).toBeNull();
    expect(toAuditEntry(ev('StockAdded', { stock_item_id: 'naan', quantity: 2, unit: 'piece', reason: 'moved', alert_id: 'A9' }), L)).toBeNull();
    expect(toAuditEntry(ev('AlertClosed', { alert_id: 'not-a-request', reason: 'done', by_staff_id: null, note: null }), L)).toBeNull();
    const remake = { order_id: 'O7', order_item_ids: ['K9'], groups: [], lines: [{ order_item_id: 'K9', return_of: { order_item_id: 'K1', mode: 'remake' } }, { order_item_id: 'K10', return_of: null }] };
    expect(toAuditEntry(ev('OrderLinesAdded', remake), L)).toBeNull();
  });

  it('[04 #56] OrderContactSet is never mapped', () => {
    expect(toAuditEntry(ev('OrderContactSet', { order_id: 'O7', customer_name: 'X', phone: '0300' }), L)).toBeNull();
    expect(auditEventTypes()).not.toContain('OrderContactSet');
    expect(() => registerAuditAction('OrderContactSet', () => null)).toThrow(/OrderContactSet/);
  });

  it('[04 #50] void_requested: requester as actor, item × units, amount, reason, disposition; table code from display', () => {
    const e = toAuditEntry(ev('AlertRaised', raised('void_approval', true), { actor_id: 'st-hamza' }), L)!;
    expect(e).toMatchObject({
      action: 'void_requested',
      actor_staff_id: 'st-hamza',
      approver_staff_id: null,
      method: null,
      subject_type: 'order',
      subject_id: 'O7',
      order_id: 'O7',
      table_code: 'T12',
      table_id: 'tbl-12',
      reason: 'quality',
      outcome: 'moved',
      amount_minor: 240000,
    });
    expect(e.detail).toMatchObject({ alert_id: 'A9', order_item_id: 'K1', item: 'Mutton Karahi', units: 1 });
  });

  it('[04 #50] *_answered: actor = requester, approver = answerer, method; on_requester_device kept', () => {
    const e = toAuditEntry(ev('RequestAnswered', { alert_id: 'A9', decision: 'approve', answerer_staff_id: 'st-imran', method: 'in_person', device_id: 'dev-1', on_requester_device: true }, { actor_id: 'st-hamza' }), L)!;
    expect(e).toMatchObject({ action: 'void_answered', actor_staff_id: 'st-hamza', approver_staff_id: 'st-imran', method: 'in_person', outcome: 'approved', order_id: 'O7', table_code: 'T12', table_id: 'tbl-12' });
    expect(e.detail).toMatchObject({ alert_id: 'A9', on_requester_device: true, envelope_actor_id: 'st-hamza' });
    const rej = toAuditEntry(ev('RequestAnswered', { alert_id: 'C1', decision: 'reject', answerer_staff_id: 'st-imran', method: 'pin', device_id: 'dev-2', on_requester_device: false }), L)!;
    expect(rej).toMatchObject({ action: 'comp_answered', outcome: 'rejected', actor_staff_id: 'st-hamza', approver_staff_id: 'st-imran' });
  });

  it('[04 #50] request_withdrawn: actor = requester', () => {
    const e = toAuditEntry(ev('RequestWithdrawn', { alert_id: 'A9', by_staff_id: 'st-hamza' }), L)!;
    expect(e).toMatchObject({ actor_staff_id: 'st-hamza', approver_staff_id: null, outcome: 'withdrawn', order_id: 'O7' });
  });

  it('[04 #50] request_pin_failed: actor = the named answerer, device, outcome; subject from the payload', () => {
    const e = toAuditEntry(fixtures().find((f) => f.action === 'request_pin_failed')!.event, L)!;
    expect(e).toMatchObject({ actor_staff_id: 'st-imran', approver_staff_id: null, method: 'pin', outcome: 'pin_invalid', subject_type: 'order', subject_id: 'O7', order_id: 'O7', table_id: 'tbl-12' });
  });

  it('[04 #50] request_closed (H7-3): actor = requester, approver = closer, outcome = close reason, kind kept', () => {
    const e = toAuditEntry(ev('AlertClosed', { alert_id: 'A9', reason: 'obsolete', by_staff_id: 'st-imran', note: null }), L)!;
    expect(e).toMatchObject({ action: 'request_closed', actor_staff_id: 'st-hamza', approver_staff_id: 'st-imran', outcome: 'obsolete', order_id: 'O7' });
    expect(e.detail).toMatchObject({ alert_id: 'A9', kind: 'void_approval', envelope_actor_id: ENV_ACTOR });
    const tick = toAuditEntry(ev('AlertClosed', { alert_id: 'C1', reason: 'expired', by_staff_id: null, note: null }, { actor_id: null }), L)!;
    expect(tick).toMatchObject({ actor_staff_id: 'st-hamza', approver_staff_id: null, outcome: 'expired' });
  });

  it('[04 #50] an approved item_voided: actor = payload requester, approver = payload approver, money, reason, disposition', () => {
    const e = toAuditEntry(ev('ItemVoided', { order_item_id: 'K1', units: 1, refund_minor: 240000, comp_voided_minor: 500, alert_id: 'A9', approver_staff_id: 'st-imran', note: 'cold', disposition_note: null, requester_staff_id: 'st-hamza', reason_code: 'quality', disposition: 'moved' }, { actor_id: 'st-imran' }), L)!;
    expect(e).toMatchObject({ action: 'item_voided', actor_staff_id: 'st-hamza', approver_staff_id: 'st-imran', reason: 'quality: cold', outcome: 'moved', amount_minor: 240000, order_id: 'O7', table_id: 'tbl-12', table_code: 'T12' });
    expect(e.detail).toMatchObject({ order_item_id: 'K1', units: 1, comp_voided_minor: 500, alert_id: 'A9', envelope_actor_id: 'st-imran' });
  });

  it('[04 #50] a direct item_voided: actor = requester (= envelope), approver null', () => {
    const e = toAuditEntry(ev('ItemVoided', { order_item_id: 'K1', units: 1, refund_minor: 100, comp_voided_minor: 0, alert_id: null, approver_staff_id: null, note: null, disposition_note: null, requester_staff_id: ENV_ACTOR, reason_code: 'too_late', disposition: 'wastage' }), L)!;
    expect(e).toMatchObject({ actor_staff_id: ENV_ACTOR, approver_staff_id: null, table_code: null, outcome: 'wastage' });
  });

  it('[04 #50] an ItemVoided without requester_staff_id (old event, H4-5) → actor = envelope actor', () => {
    const e = toAuditEntry(ev('ItemVoided', { order_item_id: 'K1', units: 2 }), L)!;
    expect(e).toMatchObject({ actor_staff_id: ENV_ACTOR, approver_staff_id: null, reason: null, outcome: null, amount_minor: null });
  });

  it('[04 #50] an approved item_moved_to_stock (H4-2): actor = requester, approver = answerer from audit_requests', () => {
    const e = toAuditEntry(ev('ItemMovedToStock', { order_item_id: 'K1', units: 1, alert_id: 'A9' }, { actor_id: 'st-imran' }), L)!;
    expect(e).toMatchObject({ action: 'item_moved_to_stock', actor_staff_id: 'st-hamza', approver_staff_id: 'st-imran' });
    expect(e.detail).toMatchObject({ order_item_id: 'K1', units: 1, alert_id: 'A9', envelope_actor_id: 'st-imran' });
  });

  it('[04 #50] item_moved_to_stock without alert_id → envelope actor, approver null', () => {
    const e = toAuditEntry(ev('ItemMovedToStock', { order_item_id: 'K1', units: 1 }), L)!;
    expect(e).toMatchObject({ actor_staff_id: ENV_ACTOR, approver_staff_id: null });
  });

  it('[04 #50] line_comped: actor = requester, approver, value, reason', () => {
    const e = toAuditEntry(ev('LineComped', { order_item_id: 'K1', units: 1, value_minor: 50000, reason_code: 'guest', note: 'regular', requester_staff_id: 'st-hamza', alert_id: 'C1', approver_staff_id: 'st-imran' }, { actor_id: 'st-imran' }), L)!;
    expect(e).toMatchObject({ actor_staff_id: 'st-hamza', approver_staff_id: 'st-imran', amount_minor: 50000, reason: 'guest: regular' });
  });

  it('[04 #50] reason is sliced to 200', () => {
    const e = toAuditEntry(ev('ItemVoided', { order_item_id: 'K1', units: 1, requester_staff_id: 'a', reason_code: 'other', note: 'x'.repeat(250) }), L)!;
    expect(e.reason).toHaveLength(200);
  });

  it('[04 #50] every other action: actor = envelope actor, approver null', () => {
    const special = new Set(['void_requested', 'comp_requested', 'void_answered', 'comp_answered', 'request_answered', 'request_withdrawn', 'request_pin_failed', 'item_voided', 'line_comped', 'item_moved_to_stock', 'request_closed', 'item_taken_back']);
    for (const { action, event } of fixtures()) {
      if (special.has(action)) continue;
      const e = toAuditEntry(event, L)!;
      expect(e.actor_staff_id, action).toBe(event.actor_id);
      expect(e.approver_staff_id, action).toBeNull();
      expect(e.method, action).toBeNull();
    }
  });

  it('[24 T-11] a take-back: who took back, who said OK, the rows with when and to whom they were given out', () => {
    const e = toAuditEntry(fixtures().find((f) => f.action === 'item_taken_back')!.event, L);
    expect(e).toMatchObject({
      actor_staff_id: ENV_ACTOR, approver_staff_id: 'st-imran', order_id: 'O7', table_id: 'tbl-12', reason: null, outcome: null, amount_minor: null,
      detail: { alert_id: 'C1', lines: [{ order_item_id: 'K1', was: 'served', to: 'done', given_at: 900, given_by: 'st-imran', given_to: 'st-hamza' }] },
    });
  });

  it('[04 §3.6] order rows get table_id from tableOf (placed-at table); others get null', () => {
    expect(toAuditEntry(ev('OrderBoosted', { order_id: 'O7' }), L)).toMatchObject({ subject_type: 'order', subject_id: 'O7', order_id: 'O7', table_id: 'tbl-12' });
    expect(toAuditEntry(ev('OrderBoosted', { order_id: 'O8' }, { stream_id: 'O8' }), L)).toMatchObject({ order_id: 'O8', table_id: null });
    expect(toAuditEntry(ev('StockSet', { stock_item_id: 'naan', on_hand: 1, unit: 'piece' }, { stream_type: 'stock', stream_id: 'naan' }), L)).toMatchObject({ subject_type: 'stock', subject_id: 'naan', order_id: null, table_id: null });
  });

  it('[04 §3.6] is pure: the same event and lookups give the same entry', () => {
    const e = ev('ItemVoided', { order_item_id: 'K1', units: 1, alert_id: 'A9', requester_staff_id: 'st-hamza' });
    expect(toAuditEntry(e, L)).toStrictEqual(toAuditEntry(e, L));
  });
});

describe('registerAuditAction', () => {
  it('[04 #53] adds a mapped action', () => {
    registerAuditAction('TicketReprinted', (event) => ({ action: 'ticket_reprinted', subject_type: 'order', subject_id: event.stream_id, detail: { ticket_id: event.payload['ticket_id'] } }));
    expect(auditEventTypes()).toContain('TicketReprinted');
    const e = toAuditEntry(ev('TicketReprinted', { ticket_id: 'tk-1' }), L)!;
    expect(e).toMatchObject({ action: 'ticket_reprinted', actor_staff_id: ENV_ACTOR, approver_staff_id: null, order_id: 'O7', table_id: 'tbl-12' });
    expect(e.detail).toStrictEqual({ ticket_id: 'tk-1', envelope_actor_id: ENV_ACTOR });
  });

  it('[04 #53] a duplicate event type → startup error (registered twice, or already mapped by 04)', () => {
    registerAuditAction('TicketReprinted', () => null);
    expect(() => registerAuditAction('TicketReprinted', () => null)).toThrow(/TicketReprinted/);
    expect(() => registerAuditAction('ItemVoided', () => null)).toThrow(/ItemVoided/);
  });

  it('[04 #53] after sealAuditActions() a registration throws; resetAuditActions unseals (tests only)', () => {
    registerAuditAction('TicketReprinted', () => null);
    sealAuditActions();
    expect(() => registerAuditAction('HubStarted', () => null)).toThrow(/startup only/);
    expect(auditEventTypes()).toContain('TicketReprinted');
    expect(auditEventTypes()).not.toContain('HubStarted');
    resetAuditActions();
    expect(() => registerAuditAction('HubStarted', () => null)).not.toThrow();
  });

  it('[04 #53] a registered map cannot drop the envelope actor', () => {
    registerAuditAction('TicketReprinted', () => ({ action: 'ticket_reprinted', subject_type: 'order', subject_id: 'O7', detail: { envelope_actor_id: 'forged' } }));
    expect(toAuditEntry(ev('TicketReprinted', {}), L)!.detail.envelope_actor_id).toBe(ENV_ACTOR);
  });
});

describe('registerRequestAction [05 row V-3, G-19]', () => {
  const pair = { requested: 'discount_requested', answered: 'discount_answered' } as const;

  it('[05 P0.15] is exported from the domain index', () => {
    expect(domain.registerRequestAction).toBe(registerRequestAction);
  });

  it('[05 P0.15] a registered kind maps its AlertRaised to `requested` and its RequestAnswered to `answered`', () => {
    registerRequestAction('discount', pair);
    const r = toAuditEntry(ev('AlertRaised', raised('discount', true)), L);
    expect(r).toMatchObject({ action: 'discount_requested' });
    const lookups = { ...L, requestOf: () => ({ kind: 'discount', requester_staff_id: 's1', order_id: null, table_code: null, answerer_staff_id: null }) };
    const a = toAuditEntry(ev('RequestAnswered', { alert_id: 'al-1', decision: 'approve', method: 'pin', answerer_staff_id: 's2' }), lookups);
    expect(a).toMatchObject({ action: 'discount_answered', outcome: 'approved' });
  });

  it('[05 P0.15] a kind not registered keeps the generic answer', () => {
    const lookups = { ...L, requestOf: () => ({ kind: 'discount', requester_staff_id: 's1', order_id: null, table_code: null, answerer_staff_id: null }) };
    expect(toAuditEntry(ev('RequestAnswered', { alert_id: 'al-1', decision: 'approve', method: 'pin', answerer_staff_id: 's2' }), lookups)!.action).toBe('request_answered');
  });

  it('[05 P0.15] a duplicate kind throws (registered twice, or one of 04\'s own)', () => {
    registerRequestAction('discount', pair);
    expect(() => registerRequestAction('discount', pair)).toThrow(/discount/);
    expect(() => registerRequestAction('void_approval', pair)).toThrow(/void_approval/);
    expect(() => registerRequestAction('comp', pair)).toThrow(/comp/);
  });

  it('[05 P0.15] after sealAuditActions() a registration throws; resetAuditActions unseals and forgets', () => {
    sealAuditActions();
    expect(() => registerRequestAction('discount', pair)).toThrow(/startup only/);
    resetAuditActions();
    expect(() => registerRequestAction('discount', pair)).not.toThrow();
    resetAuditActions();
    expect(() => registerRequestAction('discount', pair)).not.toThrow();
  });

  it('[04 v1.0.9 §3.6, #62, #63] hand_over_unpaid registered by 02b: requested row on the named order, answered row with the kind (never request_answered)', () => {
    registerRequestAction('hand_over_unpaid', { requested: 'unpaid_handover_requested', answered: 'unpaid_handover_answered' });
    const payload = {
      ...raised('hand_over_unpaid', true, { alert_id: 'H1', dedupe_key: 'hand_over_unpaid:O7' }),
      values: { order_id: 'O7', token: 12, due_minor: 85000 },
      display: { kind_label_key: 'alert.hand_over_unpaid.lock', table_code: null, requester_name: 'Hamza' },
      details: { identifier: '#12', amount: 85000 },
    };
    const r = toAuditEntry(ev('AlertRaised', payload), L)!;
    expect(r).toMatchObject({
      action: 'unpaid_handover_requested', subject_type: 'order', subject_id: 'O7', order_id: 'O7',
      actor_staff_id: 'st-hamza', approver_staff_id: null, amount_minor: 85000,
    });
    expect(r.detail).toStrictEqual({ alert_id: 'H1', order_item_id: null, item: null, units: null, envelope_actor_id: ENV_ACTOR });
    const lookups = { ...L, requestOf: () => ({ kind: 'hand_over_unpaid', requester_staff_id: 'st-hamza', order_id: 'O7', table_code: null, answerer_staff_id: null }) };
    for (const [decision, outcome] of [['approve', 'approved'], ['reject', 'rejected']] as const) {
      const a = toAuditEntry(ev('RequestAnswered', { alert_id: 'H1', decision, method: 'pin', answerer_staff_id: 'st-imran', on_requester_device: true }), lookups)!;
      expect(a).toMatchObject({
        action: 'unpaid_handover_answered', subject_type: 'order', subject_id: 'O7', actor_staff_id: 'st-hamza',
        approver_staff_id: 'st-imran', method: 'pin', outcome,
      });
      expect(a.detail).toStrictEqual({ alert_id: 'H1', kind: 'hand_over_unpaid', on_requester_device: true, envelope_actor_id: ENV_ACTOR });
    }
  });

  it('[05a §4.5 A-1] DeviceProfileSet maps to device_profile_set: detail has ids (never names), actor = the envelope actor', () => {
    const payload = {
      device_id: 'dev-9', device_name: 'Counter 2', access: 'listed', staff_ids: ['st-ali', 'st-hamza'],
      screens: ['takeaway', 'cashier'], point_id: 'pt-1', profile_version: 3, cause: 'edited', needs_review: false,
    };
    const e = toAuditEntry(ev('DeviceProfileSet', payload, { stream_type: 'hub', stream_id: 'br-1' }), L)!;
    expect(e.action).toBe('device_profile_set');
    expect(e.subject_type).toBe('device');
    expect(e.subject_id).toBe('dev-9');
    expect(e.actor_staff_id).toBe(ENV_ACTOR);
    expect(e.detail).toStrictEqual({
      device_name: 'Counter 2', access: 'listed', staff_ids: ['st-ali', 'st-hamza'], screens: ['takeaway', 'cashier'],
      point_id: 'pt-1', cause: 'edited', envelope_actor_id: ENV_ACTOR,
    });
    const sys = toAuditEntry(ev('DeviceProfileSet', { ...payload, cause: 'directory' }, { stream_type: 'hub', stream_id: 'br-1', actor_id: null }), L)!;
    expect(sys.actor_staff_id).toBeNull();
  });
});
