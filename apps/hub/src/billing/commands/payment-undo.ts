// ⚠️ 05 v1.0.40 DG-5 (owner 2026-11-29 DESK-QA, D-2) and v1.0.41 DB-19 (G-37 (2), R2-4): the one direct-undo rule of a
// payment. RemovePayment removes directly only when it holds (else it asks a manager); the bill view's
// `payments[].undo_until` is read from the same function, so the countdown the desk shows is exactly the window the
// hub accepts. Pure, 0 statements, hub clock.

/** DG-5: the undo window of a cash payment, hub clock. */
export const REMOVE_PAYMENT_UNDO_MS = 120_000;

export interface UndoFacts {
  payment_class: 'cash' | 'digital';
  direction: 'in' | 'out';
  taken_by_staff_id: string;
  /** the hub's `recorded_at` of PaymentAdded (`bill_payments.added_at`) */
  added_at: number;
}

export interface UndoBill {
  reopen_count: number;
  state: 'projected' | 'open' | 'partly_paid' | 'closed';
}

/**
 * DG-5: the end of the direct undo for `reader` — a cash `in` the reader took, on a bill never closed (`reopen_count =
 * 0`, not CLOSED), within REMOVE_PAYMENT_UNDO_MS of its `added_at` → `added_at + REMOVE_PAYMENT_UNDO_MS`; else null.
 */
export function undoUntil(p: UndoFacts, bill: UndoBill, reader: string | null, now: number): number | null {
  const holds =
    reader !== null &&
    p.payment_class === 'cash' &&
    p.direction === 'in' &&
    p.taken_by_staff_id === reader &&
    bill.reopen_count === 0 &&
    bill.state !== 'closed' &&
    now - p.added_at <= REMOVE_PAYMENT_UNDO_MS;
  return holds ? p.added_at + REMOVE_PAYMENT_UNDO_MS : null;
}
