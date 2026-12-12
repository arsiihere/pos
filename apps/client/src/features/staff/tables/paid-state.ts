import type { MapTile } from './contracts';

// ⚠️ 02a v1.1.18 DN-47 (QA12-1, owner + lead final design 2026-12-07): THE paid-state rule — the bill and the table are
// separate; paying closes the bill, never the table. The hub's NEEDS_CLEANING = "bill closed, table still occupied".
// - "Paid · N coming": the hub's `food_pending` (NEEDS_CLEANING ∧ `unserved_count` > 0: fired food not yet served);
// - "Paid": everything served (or nothing fired) — Mark clean is the main action; no auto-close.
// Every reader (floor tile, map tile, table sheet, Needs you, waiter phone, kiosk Floor, legend / counter counts) calls
// this one function; none reads `food_pending` / NEEDS_CLEANING for this on its own.

// ⚠️ 02a v1.1.20 DN-58 (QA14-14 MAJOR): a paid bill returned in full (the hub's `refunded`) reads "Refunded", never
// "Paid" — its unserved food was closed by the return (03b v1.0.29 KQ14-1), so it is never "Paid · N coming" either.

export type PaidState = { kind: 'coming'; n: number } | { kind: 'paid'; refunded?: true };

export function paidState(tile: Pick<MapTile, 'state'> & Partial<Pick<MapTile, 'food_pending' | 'unserved_count' | 'refunded'>>): PaidState | null {
  if (tile.state !== 'NEEDS_CLEANING') return null;
  const n = tile.unserved_count ?? 0;
  if (tile.food_pending === true || n > 0) return { kind: 'coming', n };
  return tile.refunded === true ? { kind: 'paid', refunded: true } : { kind: 'paid' };
}

/** The paid word: "Paid · N coming", "To clean" or "Refunded" (⚠️ 02a v1.1.20 DN-58). ⚠️ 02a v1.1.33 DN-100 (QA25T-7):
 *  a paid table with nothing coming reads "To clean" (was "Paid") — one label on the tile, the sheet, Needs you and the
 *  legend. The small "Paid" chip beside Late / Food ready (DN-67) is the bill's and stays. */
export const paidWordKey = (paid: PaidState): 'dn.st.paid_n' | 'dn.st.clean' | 'dn.st.refunded' =>
  paid.kind === 'coming' ? 'dn.st.paid_n' : paid.refunded === true ? 'dn.st.refunded' : 'dn.st.clean';

