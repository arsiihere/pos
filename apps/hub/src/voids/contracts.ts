import type { ErrorCode } from '@pos/domain';
import type { EngineState } from '@pos/engine';
import type Database from 'better-sqlite3';
import type { LineGuard } from '../orders/line-guard.js';
import type { MergeGuard } from '../tables/contracts.js';

// 04 §4.2 (phase 0 P0.7): every export other modules and lanes code against. Each function throws "not built" until
// its task provides it with provideVoids() from the lane's register file (voids/lanes/<L>.ts); the guards are no-ops
// until then, so registering them changes nothing. Callers import from here, never from the lane's own file.
// toAuditEntry, AuditEntry, AUDIT_ACTIONS and registerAuditAction are browser-safe and live in @pos/domain (task a1).

/** §4.2: the kind name (05 day close: `alerts.listOpen({ kind: VOID_KIND })`). */
export const VOID_KIND = 'void_approval';

/** §4.2: one open `void_approval` request; amounts from its `values`. */
export interface PendingVoid {
  alert_id: string;
  order_item_id: string;
  units: number;
  touched_ids: string[];
  refund_minor: number;
  comp_voided_minor: number;
  requester_staff_id: string;
  raised_at: number;
  /** a stored `moved` line no longer at cooking / done (engine state in memory); `null` without `state` */
  blocked: 'not_movable_stage' | null;
  /** ⚠️ 01d v1.3.41 QA26-5 (additive, the §6.4 read only): who it waits for by name (`waitingFor`) */
  waiting_for?: string[];
}

/**
 * 02b v1.0.10 §3.4 (row Q-3) line guard shape; registered at boot by lanes/V2.ts (v8) through `registerLineGuard`.
 * ⚠️ 02b v1.0.16 (05 row Q-3): 02b's list shape — the touched entries in (04 reads only their ids), `{ code, details }`
 * out (04's: `VOID_PENDING { alert_id, order_item_id }`, unchanged).
 */
export type VoidLineGuard = LineGuard;

/** 01a v2.5 §6.18b (row A-1) day-close guard shape; registered at boot by lanes/V2.ts (v8) through `registerDayCloseGuard`. */
export type VoidDayCloseGuard = (
  db: Database.Database,
  state: EngineState,
) => { code: ErrorCode; details: Record<string, unknown> } | null;

export interface VoidsContracts {
  /** §4.2 (v8); 1 statement (`alerts_open_kind`). Map key = order_id. */
  pendingVoids(db: Database.Database, order_ids: readonly string[], state?: EngineState): Map<string, PendingVoid[]>;
  /** §6.6 (v8); 1 statement. */
  mergeGuard: MergeGuard;
  /** §6.6, row Q-3 (v8); 1 statement. */
  lineGuard: VoidLineGuard;
  /** row A-1 (v8); 1 statement. */
  dayCloseGuard: VoidDayCloseGuard;
}

const TASK: Record<keyof VoidsContracts, string> = {
  pendingVoids: 'v8',
  mergeGuard: 'v8',
  lineGuard: 'v8',
  dayCloseGuard: 'v8',
};

let built: Partial<VoidsContracts> = {};

/** Called by a lane's register file when its task lands (e.g. `provideVoids({ pendingVoids })`). */
export function provideVoids(part: Partial<VoidsContracts>): void {
  built = { ...built, ...part };
}

export function pendingVoids(db: Database.Database, order_ids: readonly string[], state?: EngineState): Map<string, PendingVoid[]> {
  const fn = built.pendingVoids;
  if (fn === undefined) throw new Error(`04 pendingVoids: not built (task ${TASK.pendingVoids})`);
  return fn(db, order_ids, state);
}

/**
 * §6.6: registered by registerVoids (voids/index.ts); delegates to the guard lanes/V2.ts provides (voids/guards.ts,
 * 1 statement). ⚠️ 02a v1.1.8 (05 row T-1): `null` = not blocked, else MERGE_BLOCKED_BY_VOID { order_item_ids }.
 */
export const voidMergeGuard: MergeGuard = (db, q) => {
  const fn = built.mergeGuard;
  return fn === undefined ? null : fn(db, q);
};

/** Row Q-3: registered by lanes/V2.ts; delegates to the provided guard (voids/guards.ts, 1 statement). */
export const voidLineGuard: VoidLineGuard = (db, order_id, touched) => {
  const fn = built.lineGuard;
  return fn === undefined ? null : fn(db, order_id, touched);
};

/** Row A-1: registered by lanes/V2.ts; delegates to the provided guard (voids/guards.ts, 1 statement). */
export const voidDayCloseGuard: VoidDayCloseGuard = (db, state) => {
  const fn = built.dayCloseGuard;
  return fn === undefined ? null : fn(db, state);
};
