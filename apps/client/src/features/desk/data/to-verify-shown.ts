import type { ToVerifyRow } from './types';

/** A row answered on this screen: the row as it was shown, and the answer's result. */
export interface AnsweredHere {
  row: ToVerifyRow;
  outcome: 'verified' | 'not_received';
}

/**
 * ⚠️ 05 v1.0.90 QA25-5: the ONE rule of the rows To verify shows (desk and phone). A row answered on this screen stays
 * in its place with its result until the screen is left — today's row and a row carried from an earlier day alike. The
 * hub's list keeps today's answered rows but drops an earlier day's once answered (05 v1.0.81 QA21-2 scope): such a row
 * is kept here with the answer's result. The hub's own row wins when it still lists it. Sorted by `order` (the screen's
 * own: the desk oldest first, the phone newest first) into the hub's rows, whose order is kept, so a kept row sits where it
 * was.
 */
export function shownToVerify(hub: readonly ToVerifyRow[], answered: ReadonlyMap<string, AnsweredHere>, order: (a: ToVerifyRow, b: ToVerifyRow) => number): ToVerifyRow[] {
  const listed = new Set(hub.map((r) => r.payment_id));
  const kept = [...answered.values()].filter((a) => !listed.has(a.row.payment_id)).map((a) => ({ ...a.row, state: a.outcome }));
  // the hub's rows keep the hub's order; each kept row goes back before the first row it sorts before
  const out = [...hub];
  for (const k of kept.sort(order)) {
    const at = out.findIndex((r) => order(k, r) < 0);
    out.splice(at === -1 ? out.length : at, 0, k);
  }
  return out;
}

/** the hub's order (oldest first, then payment id) — the desk table's */
export const listOrder = (a: ToVerifyRow, b: ToVerifyRow): number => a.recorded_at - b.recorded_at || (a.payment_id < b.payment_id ? -1 : a.payment_id > b.payment_id ? 1 : 0);
