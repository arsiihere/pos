// Pilot values for 01d alerts and requests [01d A14, §3.2, §3.3, §3.5].

export const ALERT_CONSTANTS = Object.freeze({
  approval_repeat_ms: 45_000,
  approval_branch_ms: 120_000,
  binding_route_idle_ms: 7_200_000,
  needs_pin: Object.freeze({ money: 'always', accept: 'never' } as const),
  // ⚠️ Changed by 03c v1.0.1 D-3 (01d v1.2.2): a printer problem older than this raises printer_problem (03c §3.7).
  printer_alert_ms: 30_000,
} as const);

export const ALERT_FAMILIES = ['urgent', 'action', 'info'] as const;
export type AlertFamily = (typeof ALERT_FAMILIES)[number];

export const ALERT_CLOSE_REASONS = [
  'answered',
  'withdrawn',
  'done',
  'obsolete',
  'overridden',
  'undone',
  'expired',
] as const;

export const OWNER_CLOSE_REASONS = ['done', 'obsolete', 'overridden', 'undone'] as const;

export const REQUEST_DECISIONS = ['approve', 'reject', 'accept', 'decline'] as const;

export const ANSWER_METHODS = ['session', 'pin', 'in_person'] as const;

export const RECIPIENT_SETS = ['answerer', 'informed', 'recipient'] as const;

/**
 * ⚠️ 01d v1.3.22 DN-13 (05 v1.0.61 QA8-6, R8-6): THE manager requests — the request kinds a manager (or the drawer's
 * holder) answers: 05's money requests, 04's void, 02b's comp and hand over unpaid. ONE list read by the hub's day
 * close guard (only these block it) and the client's strip, bell and kitchen screen. Notices that carry a request
 * (Running late `slip_warning`) are not in it: they never block the day close and are never "waiting for a manager".
 */
export const MANAGER_REQUEST_KINDS = [
  'discount',
  'remove_service_charge',
  'reopen_bill',
  'remove_comp',
  'close_without_buyer_id',
  'petty_cash',
  'petty_settle',
  'shift_variance',
  'remove_payment',
  'return_items',
  'void_approval',
  'comp',
  'hand_over_unpaid',
  // ⚠️ Changed by 12 v1.3 (row D-1 a, owner 12-Q28): cash on delivery for a blacklisted customer; a rider's short
  'blacklisted_cod',
  'rider_short',
  // ⚠️ Changed by 05 v1.0.103 (row FB-13): "Final bill" over a "Final with {AUTHORITY}" default asks a manager
  'close_system_only',
  // ⚠️ Changed by 05 v1.0.103 (row FB-13 (2)): "Send to {AUTHORITY}" asks a manager
  'fiscalize_later',
  // ⚠️ Changed by 12r v0.9 (row K-1; 01d v1.3.52): cash given back for a payment made at the door
  'door_payment_return',
  // ⚠️ 24 v0.3 T-10: a dish given out by mistake; ends by itself at the day close, so it is not in BLOCKING_REQUEST_KINDS
  'take_back_request',
] as const;
/** 24 T-10: the manager requests that hold up the day close and the sending of a delivery. */
export const BLOCKING_REQUEST_KINDS = MANAGER_REQUEST_KINDS.filter((k) => k !== 'take_back_request');
export type ManagerRequestKind = (typeof MANAGER_REQUEST_KINDS)[number];
