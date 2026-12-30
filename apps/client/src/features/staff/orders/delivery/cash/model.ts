// 12 v1.5 §8 desk Riders (§11 task 11b; frames RiderReturn, DebtRepay): the Riders section of the desk rail, read from
// 12 v1.4 Q2 `rider-cash` (hub `delivery/queries/rider-cash.ts`), and the checks #9 RepayRiderShort and #10
// WriteOffRiderShort make on the hub, done before sending so the sheet says what is wrong. Pure, no hub calls.

/** 12r v0.10 §6.7: an open payment the customer made at the door */
export interface RiderDoorPayment {
  door_payment_id: string;
  trip_id: string;
  state: 'live' | 'unmatched';
  mode_id: string;
  shown_minor: number;
  reference: string | null;
  has_photo: boolean;
  /** ⚠️ 12r v0.12 PH-2 (QA R-58), additive: his phone still has to send it */
  photo_due?: boolean;
}

export interface RiderCashDelivery {
  order_id: string;
  trip_id: string;
  bill_id: string | null;
  token_label: string;
  state: 'out' | 'delivered';
  door_dues: Array<{ mode_ids: string[]; due_minor: number }>;
  area_name: string;
  paid: boolean;
  cash_due_minor: number;
  delivered_at: number | null;
  /** 12r v0.10 RC-7: what the rider said on his phone about the money */
  rider_said: 'cash' | 'already_paid' | null;
  /** 12r v0.10 DP-16: extra cash he already handed in for this order: he brings that much less */
  extra_minor: number;
  /** 12r v0.10 DP-5: its open door payments, of every trip */
  door_payments: RiderDoorPayment[];
  blocker?: string;
}

/** `bag` 12r v0.10 RC-8: `waiting` = the rider marked it, the counter must look for the bag (#18) before he settles */
export interface RiderCameBack {
  order_id: string;
  trip_id: string;
  token_label: string;
  area_name: string;
  reason: string | null;
  bag: 'waiting' | 'here' | 'missing' | null;
  /** 12r v0.10 DP-16: its cash price (0 = paid); absent = an older hub */
  cash_due_minor?: number;
}

/** Q2's rider (no address, no phone) */
export interface RiderCash {
  staff_id: string;
  name: string;
  out_since: number | null;
  out_now: number;
  /** 12r v0.10 RC-5: his phone fetched the trip of an OUT order, so its tap may still wait there */
  phone_has_trip: boolean;
  deliveries: RiderCashDelivery[];
  came_back: RiderCameBack[];
  floats: Array<{ trip_id: string; float_minor: number; dispatched_at: number }>;
  should_bring_minor: number;
  short_today_minor: number;
  /** ⚠️ 12 v1.6 D-17: what became of today's short (absent when the settles differ or it was repaid) */
  short_today_outcome?: 'owed' | 'written_off' | 'loss';
  receivables: Array<{ receivable_id: string; open_minor: number; business_date: string }>;
  /** absent = none */
  give_back?: GiveBack[];
}

/** 12r v0.10 DP-12b, DP-16: cash of his that #17 gives back; extra cash can be the customer's: the manager says */
export interface GiveBack {
  target: { receivable_id: string } | { extra_settlement_id: string; order_id: string };
  order_id: string;
  token_label: string;
  amount_minor: number;
}

export interface RiderCashBody {
  riders: RiderCash[];
}

/** one rider on the rail: "Faisal · 4 orders · is back · Rs 7,450" */
export interface RiderRailRow {
  staff_id: string;
  name: string;
  /** out + delivered + came back */
  orders: number;
  /** nothing of his is out (every delivery delivered or came back) */
  back: boolean;
  out_since: number | null;
  bring_minor: number;
  /** Σ his open old shorts */
  owes_minor: number;
  came_back: number;
}

/** Q2's order (out_since, then staff id) is kept. */
export function riderRows(riders: readonly RiderCash[]): RiderRailRow[] {
  return riders.map((r) => ({
    staff_id: r.staff_id,
    name: r.name,
    orders: r.deliveries.length + r.came_back.length,
    back: r.out_now === 0,
    out_since: r.out_since,
    bring_minor: r.should_bring_minor,
    owes_minor: r.receivables.reduce((s, x) => s + x.open_minor, 0),
    came_back: r.came_back.length,
  }));
}

/** #9 / #10 amount: ≥ 1 and ≤ what is open */
export function repayCheck(amount_minor: number, open_minor: number): 'ok' | 'zero' | 'over' {
  if (!(amount_minor >= 1)) return 'zero';
  return amount_minor > open_minor ? 'over' : 'ok';
}

export type WriteOffReason = 'unrecoverable' | 'left_job' | 'other';
export const WRITE_OFF_REASONS: readonly WriteOffReason[] = ['unrecoverable', 'left_job', 'other'];

/** #10: a reason; "other" with a typed note */
export function writeOffCheck(reason: WriteOffReason | null, note: string): boolean {
  if (reason === null) return false;
  return reason !== 'other' || note.trim() !== '';
}

/** #9 takes cash only (else PAYMENT_MODE_INVALID) */
export function cashModes<M extends { payment_class: 'cash' | 'digital' }>(modes: readonly M[]): M[] {
  return modes.filter((m) => m.payment_class === 'cash');
}

/** the desk shows Riders when the branch's delivery is on and this person may read Q2 (`settle-rider-cash`) */
export function ridersOnDesk(snapshot: unknown, allowed: (permission: 'settle-rider-cash') => boolean): boolean {
  const d = (snapshot as { delivery?: { enabled?: boolean } } | null)?.delivery;
  return d?.enabled === true && allowed('settle-rider-cash');
}
