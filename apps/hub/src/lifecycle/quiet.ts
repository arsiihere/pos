// 10 §3.4a A15a–A15d: the quiet state. `quietState` is pure; the facts are read by `createQuiet` (below).

export interface QuietFacts {
  /** A15a: `recorded_at` of the newest person event (`device_id <> 'hub' OR actor_id IS NOT NULL`); null = none yet */
  last_person_event_at: number | null;
  business_day_open: boolean;
  /** 05's UNBILLED predicate (`billed_at IS NULL AND cancelled_at IS NULL AND carried_over = 0`) */
  open_orders: number;
  /** 05's OPEN_SHIFTS */
  open_shifts: number;
  local_hour: number;
  maintenance_hour: number;
}

export type QuietReason = 'recent_activity' | 'day_open' | 'open_items' | 'ok';

export interface QuietState {
  ok: boolean;
  reason: QuietReason;
  idle_minutes: number;
}

/** A15b rule 1: idle shorter than this is recent activity */
export const QUIET_IDLE_MINUTES = 30;

/**
 * A15b: first failing rule wins — (1) idle < 30 → `recent_activity`; (2) no business day open → `ok` (carried orders
 * are parked overnight); (3) `local_hour` ≠ `maintenance_hour` → `day_open`; (4) open orders or shifts →
 * `open_items`; (5) `ok`.
 */
export function quietState(now: number, facts: QuietFacts): QuietState {
  const idle_minutes = Math.max(0, Math.floor((now - (facts.last_person_event_at ?? 0)) / 60_000));
  const state = (reason: QuietReason): QuietState => ({ ok: reason === 'ok', reason, idle_minutes });
  if (idle_minutes < QUIET_IDLE_MINUTES) return state('recent_activity');
  if (!facts.business_day_open) return state('ok');
  if (facts.local_hour !== facts.maintenance_hour) return state('day_open');
  if (facts.open_orders > 0 || facts.open_shifts > 0) return state('open_items');
  return state('ok');
}

/** A15d: "idle n" = `idle_minutes ≥ n` */
export function idleAtLeast(q: QuietState, minutes: number): boolean {
  return q.idle_minutes >= minutes;
}
