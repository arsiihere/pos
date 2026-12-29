// ⚠️ 12r v0.9 §3.7a, §6.4 step 3: who gets how much back for a door payment, pure (browser-safe; no node imports).
// The #17 ask, the manager's card and the approval all call this one function.

/** 12r v0.9 §6.4: what pays the order now. Live payments only; one marked *not received* covers nothing. */
export type DoorCover =
  | 'none'
  /** the cash of the order's own rider settle, still on the bill */
  | 'rider_cash'
  /** cash that replaced a payment taken off the bill (row 9). Cash paid at the counter or before dispatch is row 4: pass `other`. */
  | 'desk_cash'
  | 'other';

export interface DoorMoneyInput {
  seen_minor: number;
  /** "too much" already handed to the customer; read only while `ticked` (rows 2, 6b) */
  already_to_customer_minor: number;
  key: 'came_back' | 'cancelled' | 'settled';
  /** rows 1, 2: it counts on the bill. Also row 6b's second return: its "too much" is known */
  ticked: { due_minor: number } | null;
  cover: DoorCover;
  /** the cash that covers the order */
  cash_minor: number;
  /** this mode's due then. 0 means the order had nothing due (row 4), never "unknown" */
  due_minor: number;
  same_settle_trip: boolean;
  /** the order's cash already went back to a rider: once only */
  cash_back_done: boolean;
  /** the short of the settle that booked the cash; `open_minor` = what is still open of an owed one */
  short: { minor: number; repaid_minor: number; used_minor: number; open_minor: number };
  /** rows 8, 9: the manager's answer to "Whose was the cash?" */
  cash_whose: 'customer' | 'rider' | null;
}

export interface DoorMoneyResult {
  /** rows 8, 9 without an answer: nothing else in the result counts */
  ask_whose: boolean;
  /** null = nothing to return */
  to: 'customer' | 'rider' | null;
  cash_minor: number;
  /** the part of the settle's unpaid short taken off the rider's cash */
  short_used_minor: number;
  /** the part of it that closes his open debt */
  covered_minor: number;
  state_after: 'closed' | 'settled';
  /** row 6b: "too much" still owed to the customer after the rider's return */
  customer_owed_after_minor: number;
}

const NOTHING: DoorMoneyResult = {
  ask_whose: false, to: null, cash_minor: 0, short_used_minor: 0, covered_minor: 0, state_after: 'closed', customer_owed_after_minor: 0,
};

function toCustomer(cash_minor: number): DoorMoneyResult {
  return { ...NOTHING, to: cash_minor > 0 ? 'customer' : null, cash_minor };
}

export function doorMoney(i: DoorMoneyInput): DoorMoneyResult {
  // rows 1, 2, 6b: it counts, only "too much" can go back
  if (i.ticked !== null) {
    return { ...toCustomer(Math.max(0, i.seen_minor - i.ticked.due_minor - i.already_to_customer_minor)), state_after: 'settled' };
  }
  // row 4: it came back or was cancelled
  if (i.key !== 'settled') return toCustomer(i.seen_minor);
  // row 7: already covered by another payment, or its cash already went back to a rider
  if (i.cover === 'other' || i.cash_back_done) return toCustomer(i.seen_minor);
  if (i.cover === 'none') {
    // row 4: it had nothing due. Row 9: the bill is open again, the desk books it there
    return i.due_minor === 0 ? toCustomer(i.seen_minor) : NOTHING;
  }
  // rows 8, 9: only the manager can say whose the cash was
  if (i.cover === 'desk_cash' || !i.same_settle_trip) {
    if (i.cash_whose === null) return { ...NOTHING, ask_whose: true };
    if (i.cash_whose === 'customer') return toCustomer(i.seen_minor);
  }
  // row 6 (and the rider's answer of rows 8, 9): his cash − what is missing (12-Q68) − his unpaid short, never below 0
  const missing = Math.max(0, i.due_minor - i.seen_minor);
  const over = Math.max(0, i.seen_minor - i.due_minor); // row 6b
  const cash = Math.max(0, i.cash_minor - missing);
  // cash taken at the desk belongs to no settle, so no short is taken off it (row 9)
  const unpaid = i.cover === 'rider_cash' ? Math.max(0, i.short.minor - i.short.repaid_minor - i.short.used_minor) : 0;
  const short_used_minor = Math.min(cash, unpaid);
  return {
    ask_whose: false,
    to: 'rider', // also with cash 0: it closes his debt
    cash_minor: cash - short_used_minor,
    short_used_minor,
    covered_minor: Math.min(short_used_minor, i.short.open_minor),
    state_after: over > 0 ? 'settled' : 'closed',
    customer_owed_after_minor: over,
  };
}
