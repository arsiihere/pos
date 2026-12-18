import type { EngineState } from '@pos/engine';
import type { PosEvent } from '@pos/events';
import type Database from 'better-sqlite3';
import { OPEN_SHIFTS, UNBILLED } from '../billing/lanes/day-close.js';
import type { Clock } from '../lib/clock.js';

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

// ------------------------------------------------------------------------------------------------ facts (A15a, A15b)

/** A15a: the newest person event's `recorded_at`, read once at boot (`SEARCH … events_branch_seq`) */
export const PERSON_EVENT_SQL =
  "SELECT recorded_at FROM events WHERE branch_id = ? AND (device_id <> 'hub' OR actor_id IS NOT NULL) ORDER BY seq DESC LIMIT 1";

/** A15a: the person-event rule */
export function isPersonEvent(e: Pick<PosEvent, 'device_id' | 'actor_id'>): boolean {
  return e.device_id !== 'hub' || e.actor_id !== null;
}

export interface QuietDeps {
  db: Database.Database;
  branchId: string;
  clock: Clock;
  state: { get(): Readonly<Pick<EngineState, 'business_day'>> };
  maintenanceHour: () => number;
  /** the hub's local hour of `now` (default: the process time zone) */
  localHour?: (now: number) => number;
}

export interface Quiet {
  /** the quiet state now (A15b): 2 statements (05's UNBILLED and OPEN_SHIFTS) */
  read(): QuietState;
  /** A15: P2's safe window, and the at-quiet actions (A22a catch-up, A31 clock restart) */
  ok(): boolean;
  /** A15a: keep `last_person_event_at` in memory; called with every committed batch */
  note(events: readonly PosEvent[]): void;
}

export function createQuiet(deps: QuietDeps): Quiet {
  const localHour = deps.localHour ?? ((now: number) => new Date(now).getHours());
  const row = deps.db.prepare(PERSON_EVENT_SQL).get(deps.branchId) as { recorded_at: number } | undefined;
  let last: number | null = row?.recorded_at ?? null;
  const unbilled = deps.db.prepare(UNBILLED);
  const shifts = deps.db.prepare(OPEN_SHIFTS);
  const countOf = (rows: unknown[]): number => (rows[0] as { count?: number } | undefined)?.count ?? 0;
  const read = (): QuietState => {
    const now = deps.clock.branchNow();
    const day = deps.state.get().business_day;
    return quietState(now, {
      last_person_event_at: last,
      business_day_open: day !== null && day !== undefined && day.closed_at === null,
      open_orders: countOf(unbilled.all()),
      open_shifts: countOf(shifts.all()),
      local_hour: localHour(now),
      maintenance_hour: deps.maintenanceHour(),
    });
  };
  return {
    read,
    ok: () => read().ok,
    note(events) {
      for (const e of events) if (isPersonEvent(e) && (last === null || e.recorded_at > last)) last = e.recorded_at;
    },
  };
}

// The hub's one quiet source, bound at boot; the backup lane (A22a) and the clock restart (A31) ask `quietOk()`.
let bound: Quiet | null = null;

export function bindQuiet(q: Quiet | null): void {
  bound = q;
}

/** A15: `quiet.ok` of the running hub; false before boot bound it (setup phase, tests) */
export function quietOk(): boolean {
  return bound?.ok() ?? false;
}

/** A15a: the writer's publish hook passes every committed batch here */
export function noteQuietEvents(events: readonly PosEvent[]): void {
  bound?.note(events);
}
