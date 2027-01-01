import { registerAuditAction, registerRequestAction, type AuditEvent } from '@pos/domain';
import type {
  DoorPaymentChargedToRiderPayload,
  DoorPaymentChargeLiftedPayload,
  DoorPaymentRecordedPayload,
  DoorPaymentResolvedPayload,
  DoorPaymentReturnedPayload,
  RiderSettledPayload,
  RiderShortRepaidPayload,
  RiderShortWrittenOffPayload,
  DeliveryAddressSetPayload,
  DeliveryAreaPauseSetPayload,
  DeliveryBagCheckedPayload,
  DeliveryCameBackPayload,
  DeliveryDeliveredPayload,
  DeliveryPayPlanSetPayload,
  LinePriceSetPayload,
  RiderMarkedInPayload,
  RiderMarkedOutPayload,
  RiderSlipReprintedPayload,
} from '@pos/events';

// ⚠️ 12 v1.3 row AU-1 (04 v1.0.12), §11 task 1d: delivery's audit table, registered at this module's load (imported by
// delivery/index.ts, which server.ts and boot import statically) before the `audit` projection is built and sealed.
// The request pairs now; each event's map (delivery_came_back, delivery_address_changed, delivery_marked_by_desk,
// rider_settled, rider_short_booked, rider_short_repaid, rider_short_written_off, delivery_charge_set) lands with the
// task that adds the event (tasks 8, 10), in this file. Detail ≤ 2 KB: ids, codes and counts only, never text.

// blacklisted_cod: its own pair (02b's hand_over_unpaid pattern); rider_short is money: 05's money_request pair
registerRequestAction('blacklisted_cod', { requested: 'blacklisted_cod_requested', answered: 'blacklisted_cod_answered' });
registerRequestAction('rider_short', { requested: 'money_request_raised', answered: 'money_request_answered' });
registerRequestAction('door_payment_return', { requested: 'money_request_raised', answered: 'money_request_answered' }); // ⚠️ 12r v0.10 (row K-1)
// ⚠️ 12 v1.5 DR-16 (04 v1.0.13): the came-back blacklist request
registerRequestAction('blacklist_request', { requested: 'blacklist_requested', answered: 'blacklist_request_answered' });

// ⚠️ 12 v1.4 §11 task 8b: the outcome and address maps. Subject: the delivery (its root order). Detail: ids and codes.
const subject = (e: AuditEvent) => ({ subject_type: 'order', subject_id: e.stream_id });
// ⚠️ 12r v0.12 RC-2 (04 v1.0.19 row U-3, QA R-14): `happened_at` = the time in the payload; the row itself keeps the arrival
registerAuditAction('DeliveryCameBack', (e) => {
  const p = e.payload as DeliveryCameBackPayload;
  return { action: 'delivery_came_back', ...subject(e), reason: p.reason, order_id: p.order_id, detail: { trip_id: p.trip_id, came_back_id: p.came_back_id, has_note: p.has_note, happened_at: p.came_back_at, ...(p.by === undefined ? {} : { by: p.by }) } };
});
// ⚠️ 12r v0.9 RC-6, RC-9 (row U-1): a Delivered the desk marked with #3, and a wrong Came back it corrected. The rider's own
// tap, SettleRider's Delivered and every event of before 12r (no `by`) write no row, so no refold is needed. One event
// gives one row: the desk's Came back keeps its `delivery_came_back` row, with `by` in the detail.
registerAuditAction('DeliveryDelivered', (e) => {
  const p = e.payload as DeliveryDeliveredPayload;
  if (p.by !== 'desk') return null;
  // a corrected one has the time of the old Came back (RC-9): nobody tapped then
  if (p.after_came_back === true) return { action: 'delivery_came_back_corrected', ...subject(e), order_id: p.order_id, detail: { trip_id: p.trip_id } };
  return { action: 'delivery_marked_by_desk', ...subject(e), order_id: p.order_id, detail: { trip_id: p.trip_id, happened_at: p.delivered_at } };
});
// ⚠️ 12r v0.9 RC-8: is the bag here; the note stays in delivery_texts
registerAuditAction('DeliveryBagChecked', (e) => {
  const p = e.payload as DeliveryBagCheckedPayload;
  return { action: 'delivery_bag_checked', ...subject(e), order_id: p.order_id, outcome: p.here ? 'here' : 'missing', detail: { trip_id: p.trip_id, here: p.here, has_note: p.has_note } };
});
registerAuditAction('DeliveryAddressSet', (e) => {
  const p = e.payload as DeliveryAddressSetPayload;
  return { action: 'delivery_address_changed', ...subject(e), order_id: p.order_id, detail: { area_id: p.area_id, address_id: p.address_id } };
});

// ⚠️ 12 v1.4 §6.1 #6 (§11 task 8c): a manager's re-price is audited; an address change's re-run is not (its
// DeliveryAddressSet carries the audit). Detail: the line and the new amount; the reason text stays in delivery_texts.
registerAuditAction('LinePriceSet', (e) => {
  const p = e.payload as LinePriceSetPayload;
  if (p.reason !== 'manager') return null;
  return { action: 'delivery_charge_set', ...subject(e), order_id: e.stream_id, amount_minor: p.price_minor, detail: { order_item_id: p.order_item_id, note_id: p.note_id } };
});

// ⚠️ 12 v1.4 §6.1 #9, #10 (§11 task 10): the short ledger moves. Subject: the receivable; detail ids and codes, the
// write-off note stays in delivery_texts.
registerAuditAction('RiderShortRepaid', (e) => {
  const p = e.payload as RiderShortRepaidPayload;
  return { action: 'rider_short_repaid', subject_type: 'rider_receivable', subject_id: p.receivable_id, amount_minor: p.amount_minor, detail: { repayment_id: p.repayment_id, rider_staff_id: p.rider_staff_id, mode_id: p.mode_id, shift_id: p.shift_id } };
});
registerAuditAction('RiderShortWrittenOff', (e) => {
  const p = e.payload as RiderShortWrittenOffPayload;
  return { action: 'rider_short_written_off', subject_type: 'rider_receivable', subject_id: p.receivable_id, amount_minor: p.amount_minor, reason: p.reason_code, detail: { write_off_id: p.write_off_id, rider_staff_id: p.rider_staff_id, has_note: p.has_note } };
});

// ⚠️ 12 v1.5 (04 v1.0.13 rows DR-5, DR-6, DR-7, DR-15; §11 task 11a): the design-round maps. Detail: ids only.
registerAuditAction('DeliveryAreaPauseSet', (e) => {
  const p = e.payload as DeliveryAreaPauseSetPayload;
  return { action: p.until_ms === null ? 'delivery_area_resumed' : 'delivery_area_paused', subject_type: 'area', subject_id: p.area_id, detail: { until_ms: p.until_ms } };
});
registerAuditAction('RiderSlipReprinted', (e) => {
  const p = e.payload as RiderSlipReprintedPayload;
  return { action: 'rider_slip_reprinted', ...subject(e), order_id: p.order_id, detail: { reprint_id: p.reprint_id } };
});
registerAuditAction('DeliveryPayPlanSet', (e) => {
  const p = e.payload as DeliveryPayPlanSetPayload;
  return { action: 'delivery_pay_plan_changed', ...subject(e), order_id: p.order_id, detail: { pay_plan: p.pay_plan } };
});
registerAuditAction('RiderMarkedIn', (e) => {
  const p = e.payload as RiderMarkedInPayload;
  return { action: 'rider_marked_in', subject_type: 'staff', subject_id: p.rider_staff_id, detail: { business_date: p.business_date } };
});
registerAuditAction('RiderMarkedOut', (e) => {
  const p = e.payload as RiderMarkedOutPayload;
  return { action: 'rider_marked_out', subject_type: 'staff', subject_id: p.rider_staff_id, detail: { business_date: p.business_date } };
});

// ⚠️ 12r v0.10 (row U-1, RC-7): the rider's settle — the money, and the orders the cashier booked otherwise than he said. Older
// settles get their row too (migration 0056 folds the audit again, 04 §3.6).
registerAuditAction('RiderSettled', (e) => {
  const p = e.payload as RiderSettledPayload;
  return {
    action: 'rider_settled',
    subject_type: 'staff',
    subject_id: p.rider_staff_id,
    amount_minor: p.given_minor,
    detail: {
      settlement_id: p.settlement_id,
      shift_id: p.shift_id,
      orders: p.order_ids.length,
      should_minor: p.should_minor,
      short_minor: p.short_minor,
      extra_minor: p.extra_minor,
      approval_alert_id: p.approval_alert_id,
      ...(p.said_order_ids === undefined || p.said_order_ids.length === 0 ? {} : { said_order_ids: p.said_order_ids }),
    },
  };
});
// ⚠️ 12r v0.10 (row U-1): the door payments. Ids and amounts only; a number or a note is never in an event.
registerAuditAction('DoorPaymentRecorded', (e) => {
  const p = e.payload as DoorPaymentRecordedPayload;
  return { action: 'door_payment_recorded', ...subject(e), order_id: p.order_id, amount_minor: p.shown_minor, detail: { door_payment_id: p.door_payment_id, trip_id: p.trip_id, rider_staff_id: p.rider_staff_id, mode_id: p.mode_id, state: p.state, source: p.source, happened_at: p.recorded_at, ...(p.reason === undefined ? {} : { reason: p.reason }) } };
});
registerAuditAction('DoorPaymentReturned', (e) => {
  const p = e.payload as DoorPaymentReturnedPayload;
  const target = p.door_payment_id !== undefined ? { door_payment_id: p.door_payment_id } : p.receivable_id !== undefined ? { receivable_id: p.receivable_id } : { extra_settlement_id: p.extra_settlement_id };
  return { action: 'door_payment_returned', ...subject(e), order_id: p.order_id, amount_minor: p.cash_minor, detail: { ...target, to: p.to, rider_staff_id: p.rider_staff_id ?? null, shift_id: p.shift_id, alert_id: p.alert_id } };
});
registerAuditAction('DoorPaymentResolved', (e) => {
  const p = e.payload as DoorPaymentResolvedPayload;
  return { action: 'door_payment_resolved', ...subject(e), order_id: p.order_id, detail: { door_payment_id: p.door_payment_id, has_note: p.has_note } };
});
registerAuditAction('DoorPaymentChargedToRider', (e) => {
  const p = e.payload as DoorPaymentChargedToRiderPayload;
  return { action: 'door_payment_charged_to_rider', ...subject(e), order_id: p.order_id, amount_minor: p.amount_minor, detail: { door_payment_id: p.door_payment_id, receivable_id: p.receivable_id, rider_staff_id: p.rider_staff_id } };
});
registerAuditAction('DoorPaymentChargeLifted', (e) => {
  const p = e.payload as DoorPaymentChargeLiftedPayload;
  return { action: 'door_payment_charge_lifted', ...subject(e), order_id: p.order_id, amount_minor: p.repaid_minor, detail: { door_payment_id: p.door_payment_id, receivable_id: p.receivable_id, rider_staff_id: p.rider_staff_id } };
});
