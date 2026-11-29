import type { EngineState } from '@pos/engine';
import type Database from 'better-sqlite3';
import { idleHold, type SessionRow } from '../auth/session-store.js';
import type { HubDeps } from '../server.js';
import { pointLineIds } from '../ws/point-catch-up.js';
import { devicePointOf } from './device-roles.js';

// ⚠️ 03b v1.0.22 §3.4a, 01b v1.15 §6.3a (owner 2026-11-29 QA-R4, ruling R4-1): the Pass idle hold. A staff session on a
// device bound to a Pass point (devices.point_id) is never ended by idle while that point has an open bag: a live line
// (added, cooking or done) of an order in the engine whose point is this point (§3.1 pointOfLine) and that is not
// handed over (handover_lines). Memory for the point's lines, then one statement only when the point has any. The
// session stores read it (session-store `idleHold`) only after the idle time has passed, and the sweeper moves a held
// session's activity to now on each run, so the role's idle time counts from the moment the last bag left.

const HANDED_SQL = 'SELECT DISTINCT order_item_id FROM handover_lines WHERE order_item_id IN (SELECT value FROM json_each(?))';

/** The point has a bag that is waiting, cooking or ready and not handed over. */
export function pointHasOpenBag(db: Database.Database, state: EngineState, point_id: string, now: number): boolean {
  const ids = pointLineIds(state, point_id, now);
  if (ids.length === 0) return false;
  const handed = new Set((db.prepare(HANDED_SQL).all(JSON.stringify(ids)) as Array<{ order_item_id: string }>).map((r) => r.order_item_id));
  return ids.some((id) => !handed.has(id));
}

/** Binds this hub's Pass hold (lane B6's register). */
export function bindPassIdleHold(deps: Pick<HubDeps, 'db' | 'state'>): void {
  idleHold.bind(deps.db, (s: SessionRow, now: number) => {
    if (s.device_id === null) return false;
    const point_id = devicePointOf(s.device_id);
    return point_id !== null && pointHasOpenBag(deps.db, deps.state.get() as EngineState, point_id, now);
  });
}
