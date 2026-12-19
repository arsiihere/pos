// ⚠️ 12 v1.5 DR-15, §6.1 #15 `SetRiderAttendance` (§11 task 11a, tests 79, 79c; owner 12-Q43, 12-Q45): the counter
// marks a rider in or out for the open business day. `dispatch-delivery`. A non-rider (R-1) → 422 RIDER_INVALID; no
// open day → BUSINESS_DAY_NOT_OPEN. In when in, or out when out (or never in) → `{ changed: false }`; in again after
// out → a new `in_since` (the fold). 12-Q45 (b): marking out a rider with an OUT or DELIVERED key or an open float →
// 409 RIDER_ON_TRIP { rider_staff_id, open_keys } (a CAME_BACK key does not count). Events `RiderMarkedIn` /
// `RiderMarkedOut` on stream `delivery` / `rider:<staff_id>`. Statements: the day's row 1, the open trip 0–1, + 1 append.
import { DomainError, ULID_RE } from '@pos/domain';
import type { EngineState } from '@pos/engine';
import { draftOf, RiderMarkedIn, RiderMarkedInPayload, RiderMarkedOut, RiderMarkedOutPayload, type EventDraft } from '@pos/events';
import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { defineCommand } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { requireRider } from './dispatch-trip.js';

export const SetRiderAttendancePayload = z
  .object({ attendance_id: z.string().regex(ULID_RE), rider_staff_id: z.string().min(1).max(64), present: z.boolean() })
  .strict();

const ROW = 'SELECT out_at FROM rider_attendance WHERE business_date = ? AND staff_id = ?';

/** DR-15: in for the business day = a row with `out_at` null (1 statement). */
export function isMarkedIn(db: Database.Database, staff_id: string, business_date: string): boolean {
  const row = db.prepare(ROW).get(business_date, staff_id) as { out_at: number | null } | undefined;
  return row !== undefined && row.out_at === null;
}

// 0–1: the rider's open trip — keys still on the road or delivered unsettled, and open floats
const OPEN_TRIP = `SELECT
  (SELECT json_group_array(k.root_order_id) FROM delivery_keys k WHERE k.rider_staff_id = @rider AND k.state IN ('out', 'delivered')) AS keys,
  EXISTS (SELECT 1 FROM delivery_trips t WHERE t.rider_staff_id = @rider AND t.float_minor > 0 AND t.float_settlement_id IS NULL) AS open_float`;

export const SetRiderAttendance = defineCommand({
  commandType: 'SetRiderAttendance',
  payloadSchema: SetRiderAttendancePayload,
  sessionKind: 'device',
  permission: 'dispatch-delivery',
  handle(ctx, p): { events: EventDraft[]; result: { changed: boolean } } {
    const state = ctx.state as EngineState;
    if (state.business_day === null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');
    requireRider(ctx, p.rider_staff_id);
    const db = ctx.tx.db;
    const business_date = state.business_day.business_date;
    const inNow = isMarkedIn(db, p.rider_staff_id, business_date); // 1
    if (p.present === inNow) return { events: [], result: { changed: false } };
    if (!p.present) {
      const open = db.prepare(OPEN_TRIP).get({ rider: p.rider_staff_id }) as { keys: string; open_float: number }; // 1
      const open_keys = (JSON.parse(open.keys) as string[]).sort();
      if (open_keys.length > 0 || open.open_float === 1) throw new DomainError('RIDER_ON_TRIP', { rider_staff_id: p.rider_staff_id, open_keys });
    }
    const envelope = { stream_type: 'delivery' as const, stream_id: `rider:${p.rider_staff_id}`, occurred_at: ctx.clock.branchNow(), actor_id: ctx.actor.staffId, device_id: ctx.actor.deviceId };
    const payload = { rider_staff_id: p.rider_staff_id, business_date };
    const event = p.present
      ? draftOf(RiderMarkedIn, { ...envelope, payload: RiderMarkedInPayload.parse(payload) })
      : draftOf(RiderMarkedOut, { ...envelope, payload: RiderMarkedOutPayload.parse(payload) });
    return { events: [event], result: { changed: true } };
  },
});

export function registerAttendanceCommand(app: FastifyInstance): void {
  commandRegistry(app).register(SetRiderAttendance);
}
