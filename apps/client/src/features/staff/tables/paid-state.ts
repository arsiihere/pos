import type { MapTile } from './contracts';

// ⚠️ 02a v1.1.18 DN-47 (QA12-1, owner + lead final design 2026-12-07): THE paid-state rule — the bill and the table are
// separate; paying closes the bill, never the table. The hub's NEEDS_CLEANING = "bill closed, table still occupied".
// - "Paid · N coming": the hub's `food_pending` (NEEDS_CLEANING ∧ `unserved_count` > 0: fired food not yet served);
// - "Paid": everything served (or nothing fired) — Mark clean is the main action; no auto-close.
// Every reader (floor tile, map tile, table sheet, Needs you, waiter phone, kiosk Floor, legend / counter counts) calls
// this one function; none reads `food_pending` / NEEDS_CLEANING for this on its own.

export type PaidState = { kind: 'coming'; n: number } | { kind: 'paid' };

export function paidState(tile: Pick<MapTile, 'state'> & Partial<Pick<MapTile, 'food_pending' | 'unserved_count'>>): PaidState | null {
  if (tile.state !== 'NEEDS_CLEANING') return null;
  const n = tile.unserved_count ?? 0;
  return tile.food_pending === true || n > 0 ? { kind: 'coming', n } : { kind: 'paid' };
}
