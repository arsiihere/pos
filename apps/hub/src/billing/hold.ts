// ⚠️ 05 v1.0.50 S2 (owner 2026-11-30, DESK simplify: one bill, one counter): the bill hold — hub state in `bill_holds`
// (migration 0035), never events (heartbeats write none). The reads and the one rule every pay command shares:
// - the hold of a bill is read inside the bill's own statement (`BILL_HOLD_JSON`, 0 extra statements) with its
//   device's name; a CLOSED bill has none;
// - it is live while `last_seen + HOLD_TTL_MS >= now` (expiry is read-time: no sweeper);
// - a pay command (AddPayment, CloseSplit, SetSplits, ApplyDiscount, RemovePayment) from a device that is not the live
//   holder → 409 BILL_HELD_ELSEWHERE { device_name, staff_name, since }; no live hold → any device may act;
// - AddPayment / CloseSplit (and StartPaying) take the hold for the caller (`takeHold`): a new holder gets `since =
//   now`, the holder itself only a fresh `last_seen`.
// The hold ends on Paid / close (a writer before-commit hook, `releaseHolds`), StopPaying, the holder's sign-out (the
// same hook, on SessionEnded) or HOLD_TTL_MS (30 s, ⚠️ 05 v1.0.76 QA17-1; was 10 s) with no heartbeat.
import { DomainError } from '@pos/domain';
import type Database from 'better-sqlite3';
import type { StaffDirectory } from '../auth/staff-directory.js';

/** S2 (2): a hold with no heartbeat for HOLD_TTL_MS is read as gone. ⚠️ 05 v1.0.61 QA8-11 (R8-11): 10 s (was 60 s).
 *  ⚠️ 05 v1.0.76 QA17-1 (lead ruling): 30 s — the holding device silent for 30 s releases the hold; the desk beats every
 *  3 s while its pay panel is open, so an open, connected panel never lapses (idle in the panel is the desk's own ask) */
export const HOLD_TTL_MS = 30_000;

/** A `bill_holds` row with its device's name, as `BILL_HOLD_JSON` reads it. */
export interface HoldRow {
  device_id: string;
  staff_id: string;
  device_name: string | null;
  since: number;
  last_seen: number;
}

/** S2 (5): the bill view's and the open-bills row's `hold`. */
export interface BillHoldView {
  device_id: string;
  device_name: string | null;
  staff_name: string | null;
  since: number;
  last_seen: number;
}

/** The bill's hold row (any age) as a JSON object, else NULL — a scalar subquery for a bill's own statement. */
export const BILL_HOLD_JSON = (billIdExpr: string): string => `(SELECT json_object('device_id', h.device_id, 'staff_id', h.staff_id,
       'device_name', (SELECT d.device_name FROM devices d WHERE d.device_id = h.device_id), 'since', h.since, 'last_seen', h.last_seen)
   FROM bill_holds h WHERE h.bill_id = ${billIdExpr})`;

export function parseHold(json: string | null): HoldRow | null {
  return json === null ? null : (JSON.parse(json) as HoldRow);
}

/** S2 (2): the hold while it is live at `now` (hub clock), else null. Pure. */
export function liveHold(hold: HoldRow | null, now: number): HoldRow | null {
  return hold !== null && hold.last_seen + HOLD_TTL_MS >= now ? hold : null;
}

/** S2 (5): the view of a live hold, the holder's name from the directory (in memory); null when none / expired. */
export function holdView(hold: HoldRow | null, now: number, directory: Pick<StaffDirectory, 'get'>): BillHoldView | null {
  const live = liveHold(hold, now);
  if (live === null) return null;
  return { device_id: live.device_id, device_name: live.device_name, staff_name: directory.get(live.staff_id)?.display_name ?? null, since: live.since, last_seen: live.last_seen };
}

/** S2 (5): another device's live hold refuses the pay command (0 statements). */
export function requireHoldFree(o: { deviceId: string; now: number; directory: Pick<StaffDirectory, 'get'> }, hold: HoldRow | null): void {
  const live = liveHold(hold, o.now);
  if (live === null || live.device_id === o.deviceId) return;
  throw new DomainError('BILL_HELD_ELSEWHERE', { device_name: live.device_name, staff_name: o.directory.get(live.staff_id)?.display_name ?? null, since: live.since });
}

/**
 * S2 (1), (5): the caller's device holds the bill from now — a new holder (no live hold, or another device's, which only
 * TakeOverBill replaces) gets `since = now`; the live holder's heartbeat refreshes `last_seen` (another pay command
 * from the holder writes nothing). ≤ 1 statement. Returns
 * whether the holder changed (a bill frame is pushed then).
 */
export function takeHold(db: Database.Database, bill_id: string, o: { device_id: string; staff_id: string; now: number; heartbeat?: boolean }, current: HoldRow | null): { since: number; changed: boolean } {
  const live = liveHold(current, o.now);
  const same = live !== null && live.device_id === o.device_id;
  const since = same ? live.since : o.now;
  // a pay command from the live holder writes nothing (0 statements); only StartPaying's heartbeat moves last_seen
  if (same && o.heartbeat !== true) return { since, changed: false };
  db.prepare(
    `INSERT INTO bill_holds (bill_id, device_id, staff_id, since, last_seen) VALUES (@bill_id, @device_id, @staff_id, @since, @now)
     ON CONFLICT (bill_id) DO UPDATE SET device_id = excluded.device_id, staff_id = excluded.staff_id, since = excluded.since, last_seen = excluded.last_seen`,
  ).run({ bill_id, device_id: o.device_id, staff_id: o.staff_id, since, now: o.now });
  return { since, changed: !same };
}

// ------------------------------------------------------------------------------------------------ the bill frame

let pushHoldFrame: ((bill_ids: readonly string[]) => void) | null = null;

/** registerBilling binds the sender (the `bill_hold` WS frame to take-payment staff sockets); tests may leave it unset. */
export function bindHoldFrames(fn: ((bill_ids: readonly string[]) => void) | null): void {
  pushHoldFrame = fn;
}

/** After commit: a `bill_hold` frame per bill (S2: "StartPaying / StopPaying / TakeOverBill / a close push a bill frame"). */
export function holdFrames(bill_ids: readonly string[]): void {
  if (bill_ids.length > 0) pushHoldFrame?.(bill_ids);
}

// ------------------------------------------------------------------------------------------------ the release hook

/**
 * S2 (2): a writer before-commit hook. A bill that is CLOSED after the transaction (its last split's InvoiceIssued, a
 * BillClosedEmpty) or was reopened loses its hold; a SessionEnded (sign-out, idle, replaced, forced) releases every hold
 * of that session's device and staff; those bills are returned (registerBilling sends their `bill_hold` frame after
 * commit). ≤ 2 statements, only when
 * such an event was appended.
 */
export function releaseHolds(db: Database.Database, appended: readonly { event_type: string; stream_id: string; payload: Record<string, unknown> }[]): string[] {
  const idOf = (e: { stream_id: string; payload: Record<string, unknown> }): string => (typeof e.payload['bill_id'] === 'string' ? e.payload['bill_id'] : e.stream_id);
  const closing = appended.filter((e) => e.event_type === 'InvoiceIssued' || e.event_type === 'BillClosedEmpty').map(idOf);
  const reopened = appended.filter((e) => e.event_type === 'BillReopened').map(idOf);
  if (closing.length > 0 || reopened.length > 0) {
    db.prepare(
      `DELETE FROM bill_holds WHERE bill_id IN (SELECT value FROM json_each(@reopened))
          OR (bill_id IN (SELECT value FROM json_each(@closing)) AND EXISTS (SELECT 1 FROM bills b WHERE b.bill_id = bill_holds.bill_id AND b.state = 'closed'))`,
    ).run({ closing: JSON.stringify(closing), reopened: JSON.stringify(reopened) });
  }
  const sessions = appended.filter((e) => e.event_type === 'SessionEnded' && e.payload['kind'] === 'staff').map((e) => e.payload['session_id']);
  if (sessions.length > 0) {
    const released = db
      .prepare(
        `DELETE FROM bill_holds WHERE EXISTS (SELECT 1 FROM staff_sessions s WHERE s.session_id IN (SELECT value FROM json_each(?))
           AND s.device_id = bill_holds.device_id AND s.staff_id = bill_holds.staff_id) RETURNING bill_id`,
      )
      .pluck()
      .all(JSON.stringify(sessions)) as string[];
    return released;
  }
  return [];
}
