// 02q §3.6, §4.2: table QR ordering. Reserved actor ids and the one status a guest reads for a line.

/** `actor_id` / `device_id` of a guest's round (never a staff member). */
export const GUEST_ACTOR_ID = 'guest';
/** Holder of a table that a guest's order opened and nobody has taken yet (02q H-1). */
export const UNCLAIMED_HOLDER = 'unclaimed';

export function isRealStaffId(id: string | null | undefined): id is string {
  return id != null && id !== '' && id !== GUEST_ACTOR_ID && id !== UNCLAIMED_HOLDER;
}

/** `own_tables` (02q H-3): the tables a person holds, and those a guest's order opened and nobody has taken yet. */
export function coversOwnTable(holder_staff_id: string | null, staff_id: string): boolean {
  return holder_staff_id === staff_id || holder_staff_id === UNCLAIMED_HOLDER;
}

/** What is known of one line, with who took each step: a person's tap, or the system's own guess. */
export interface GuestLineFacts {
  live_units: number;
  /** a staff round that is held and not sent to the kitchen */
  held: boolean;
  is_counter: boolean;
  printer_only: boolean;
  started: 'tap' | 'inferred' | null;
  done: 'tap' | 'inferred' | null;
  /** ReadyToServe at the Pass, not undone */
  at_pass: boolean;
  served: 'tap' | 'estimated' | 'zone' | null;
}

export type GuestLineStatus = 'removed' | 'held' | 'counter' | 'served' | 'ready' | 'cooking' | 'in_kitchen' | 'queued';

/** 02q §3.6 (R5-1): an inferred step is never shown as cooking, ready or served. */
export function guestLineStatus(l: GuestLineFacts): GuestLineStatus {
  if (l.live_units <= 0) return 'removed';
  if (l.held) return 'held';
  if (l.served === 'tap') return 'served';
  if (l.served === 'zone' || (l.is_counter && l.served === null)) return 'counter';
  // what a person has seen ready does not go back because the system guesses that it was served
  if (l.at_pass || l.done === 'tap') return 'ready';
  if (l.served === 'estimated' || l.done === 'inferred' || l.printer_only) return 'in_kitchen';
  if (l.started === 'tap') return 'cooking';
  return 'queued';
}
