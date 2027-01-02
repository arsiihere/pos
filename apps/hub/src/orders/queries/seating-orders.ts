import { notPrinted, notPrintedOn } from '../../print/not-printed.js';
import type { LateFacts } from '@pos/domain';
import type { MadeAgain } from '@pos/events';
import { lateDish, madeAgain, roundLate } from '../round-late.js';
import { roundInFlight, roundPromise } from '../round-promise.js';
import { isOrderInEngine, type EngineLine, type EngineState } from '@pos/engine';
import type Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { StaffDirectory } from '../../auth/staff-directory.js';
import { waitingFor, type AlertRequestPart } from '../../alerts/targets.js';
import { wsHubFor } from '../../ws/server.js';
import { defineQuery, queryRegistry } from '../../queries/registry.js';
import type { CompValues } from '../commands/comp-line.js';
import type { LineView, OrderView } from '../contracts.js';
import { ordersOf, seatingTotals } from '../exports.js';
import { COMP_KIND } from '../line-change.js';

// 02b v1.0.3 §6.15 GET /queries/seating-orders: the seating's orders (02a seating_orders, current, P-1c) by placed_at,
// with their lines (LineView, §4.2) and each line's engine stage and `fired`, and the seating's total (§3.13).
// Statements: 5 (ordersOf, seatingTotals, the open comp requests of pending_comp — ⚠️ 02b v1.0.11 Q-11; the not-printed
// tickets — 05 v1.0.61; split_off — ⚠️ 02b v1.0.44 DN-B37); names from the directory, promise / stage / fired from EngineState, in memory.
// No contact (O17). ⚠️ 02b v1.0.11 (Q-7): each order carries `order_note`, each line its `options` (LineView, §4.2);
// 0 extra statements.
//
// Owner 2026-11-11 S-1 (d): each order carries the order-level `promise_ms` (EngineOrder.promise_ms, the max over its
// groups, never moved) while the order is in the engine (the predicate, 03a §3.3), else null — as open-orders; no
// per-group list (EngineState keeps no per-group promise). R8 (owner): `fired` per line, MarkServed's own predicate.

/**
 * A line's stage for the screens. `null`: a deal header or a zone-served line (never in the engine, 03a :245, O5), or a
 * line the engine does not hold. `out_of_engine`: the order has left the engine (O16; the stage name RemoveItems
 * already uses) — any exit: abandoned, the normal exit 30 min after its last serve, or an order the engine never held
 * (only no-station lines); the line's own `served_at` tells a served line apart (reading R8, accepted). Else the
 * EngineState stage.
 */
export type LineStage = EngineLine['stage'] | 'out_of_engine' | null;

export function lineStage(state: Readonly<EngineState>, line: LineView, inEngine: boolean): LineStage {
  if (line.line_kind === 'deal' || line.zone_served) return null;
  if (!inEngine) return 'out_of_engine';
  return state.lines[line.order_item_id]?.stage ?? null;
}

/**
 * R8 (owner 2026-11-11): the line may be marked served as far as firing goes — MarkServed's check (§3.7, O16,
 * commands/mark-served.ts): unfired only when the order is in the engine and its engine line is `added` with no fire.
 * A line the engine does not hold (no station, zone-served) and every line of an order out of the engine count as
 * fired; a deal header is never served (its parts are, §3.4), so false.
 */
export function lineFired(state: Readonly<EngineState>, line: LineView, inEngine: boolean): boolean {
  if (line.line_kind === 'deal') return false;
  const engineLine = inEngine ? state.lines[line.order_item_id] : undefined;
  return !(engineLine !== undefined && engineLine.stage === 'added' && engineLine.fired_at === null);
}

export interface SeatingOrder {
  order_id: string;
  placed_by: { staff_id: string; name: string | null };
  /** 02q §8.2 (additive): a guest's round, by the name on that phone */
  guest_name?: string;
  placed_at: number;
  follow_up: boolean;
  cancelled: boolean;
  billed: boolean;
  /** ⚠️ 02b v1.0.41 QA7-7 (R7-7; additive, R29): when the order's bill closed (null = on the open bill) — the tablet shows
   *  only the current bill's orders (the unbilled ones; with none, the last closed bill's) */
  billed_at: number | null;
  /** ⚠️ 02b v1.0.38 §6.15 S6b: a held round — "Held" on the tablet, Send / remove; never a billed order */
  held: boolean;
  /** ⚠️ 02b v1.0.45 DN-B38 (QA2 D2-7): 'karahi' = the chained naan-after-karahi round ("Send naan"); null = "Held" / "Send now" */
  held_after: 'karahi' | null;
  /** ⚠️ 02b v1.0.46 DN-B49 (QA12-6; additive, R29): a held round fired by the bill's Paid (held = 1, billed) — 'after_karahi' = the naan round; null otherwise */
  held_paid: 'after_karahi' | 'plain' | null;
  /** ⚠️ 05 v1.0.72 QA14-12 (additive, R29): units of this held round removed at the counter at pay ("N items removed at the counter") */
  held_removed?: number;
  has_phone: boolean;
  /** ⚠️ 02b v1.0.11 §6.15 (Q-7): OrderView.order_note */
  order_note: string | null;
  /** S-1 (d): while the order is in the engine, ⚠️ 05 v1.0.56 L1: its ready time stored at accept (else EngineOrder.promise_ms); null out of it */
  promise_ms: number | null;
  /** ⚠️ 02b v1.0.45 DN-B41 / 03a v1.2.18 LN-6 (additive, R29): a line of the order is in the engine's in-flight set
   *  (fired and not started, or COOKING; not weight-pending; ⚠️ 03a v1.2.24 LN-10: a counter line too, until its Ready tap) — screens say late only
   *  with `waiterLate(in_flight, promise_ms, now)` */
  in_flight: boolean;
  /** ⚠️ 03b v1.0.55 KR4-2 (additive, R29): the round's dishes on the fire, each by its own time, and its promise while a dish
   *  still waits to be fired: the screen says late with `@pos/domain` lateFromDishes, the Pass's number */
  late_dishes: LateFacts['late_dishes'];
  late_queue_ms: number | null;
  /** ⚠️ 05 v1.0.61 QA8-9 (R8-9): per line, the printer its kitchen ticket waits on (03c PQ8-3), null when printed */
  lines: Array<Omit<LineView, 'served_by'> & { served_by_name: string | null; stage: LineStage; fired: boolean; pending_comp: PendingComp | null; not_printed_on: string | null; /** ⚠️ 03b v1.0.55 KR4-11 (additive): only on a dish made again, not served yet */ made_again?: MadeAgain; /** ⚠️ 03b v1.0.55 KR4-3 (QA KR-6, additive): only on a started line of a "Ready at once" station */ not_cooked?: true }>;
}

/** ⚠️ 02b v1.0.11 §6.15 (Q-11): the line's open `comp` request — its id, the requested units and its amount. */
export interface PendingComp {
  alert_id: string;
  units: number;
  value_minor: number;
  /** ⚠️ 01d v1.3.41 QA26-5 (additive): who asked (the request's own display name), never "Someone"; null = unknown */
  requester_name?: string | null;
  /** ⚠️ 01d v1.3.41 QA26-5 (additive): who it waits for (`waitingFor`: may answer, signed in now), by name */
  waiting_for?: string[];
}

/** ⚠️ 01d v1.3.41 QA26-5: who may answer now — the directory and the hub's signed-in screens (`waitingFor`) */
export interface WaitingCtx {
  directory: StaffDirectory;
  sessions: () => ReadonlyArray<{ kind: string; staffId: string | null; deviceId: string }>;
}

// ⚠️ 01d v1.3.41 QA26-5: the branch's open comp requests with their request part and requester (was `alerts.listOpen`,
// the same one statement, index alerts_open_kind)
const OPEN_COMPS = `SELECT alert_id, values_json, details_json, display_json, request_json, requester_staff_id
  FROM alerts WHERE state = 'open' AND kind = ? ORDER BY raised_at, raised_seq`;

/** The id-only warning sink of `pendingComps` (the Fastify logger in the routes). */
export interface PendingCompLog {
  warn(obj: { alert_id: string; order_item_id: string }, msg: string): void;
}

/**
 * ⚠️ 02b v1.0.11 §6.15 / §6.18a (Q-11): the branch's open `comp` requests by `values.order_item_id` (CompValues), one
 * `alerts.listOpen({ kind: 'comp' })` per call (1 statement). `value_minor` = the request's `details.amount` (§3.9, the
 * pending result's `value_minor`). One open request per line (dedupe key `comp:<order_item_id>`). A request with no
 * amount is left out (the line's `pending_comp` is null, never Rs 0) and logged by ids only; never thrown, so one bad
 * row cannot break the view.
 */
export function pendingComps(db: Database.Database, log: PendingCompLog, who?: WaitingCtx): Map<string, PendingComp> {
  const out = new Map<string, PendingComp>();
  const rows = db.prepare(OPEN_COMPS).all(COMP_KIND) as Array<{ alert_id: string; values_json: string; details_json: string | null; display_json: string; request_json: string | null; requester_staff_id: string | null }>;
  for (const a of rows) {
    const v = JSON.parse(a.values_json) as CompValues; // validated by the kind's values_schema at raise
    const amount = a.details_json === null ? undefined : (JSON.parse(a.details_json) as { amount?: unknown }).amount;
    if (typeof amount !== 'number') {
      log.warn({ alert_id: a.alert_id, order_item_id: v.order_item_id }, 'comp request without amount; pending_comp left null');
      continue;
    }
    const requester_name = (JSON.parse(a.display_json) as { requester_name?: string | null }).requester_name ?? null;
    const request = a.request_json === null ? null : (JSON.parse(a.request_json) as AlertRequestPart);
    const waiting_for = who === undefined || request === null ? undefined : waitingFor(who.directory, request, a.requester_staff_id, who.sessions(), () => true);
    out.set(v.order_item_id, { alert_id: a.alert_id, units: v.units, value_minor: amount, requester_name, ...(waiting_for === undefined ? {} : { waiting_for }) });
  }
  return out;
}

/** ⚠️ 03b v1.0.55 KR4-3 (QA KR-6): the line is on its way and there is nothing to cook: the sheet says "Not served yet" */
const notCooked = (state: Readonly<EngineState>, order_item_id: string): boolean => {
  const line = state.lines[order_item_id];
  return line?.stage === 'cooking' && !lateDish(line as EngineLine).cooked;
};

const madeAgainOf = (m: MadeAgain | null): { made_again?: MadeAgain } => (m === null ? {} : { made_again: m });

/**
 * ⚠️ 02b v1.0.11 §6.18a (Q-8): one order in the §6.15 shape, the builder `seating-orders` and `order-view` share
 * (0 statements: names from the directory, promise / stage / fired from EngineState).
 */
export function toSeatingOrder(
  state: Readonly<EngineState>,
  directory: StaffDirectory,
  o: OrderView,
  now: number,
  pending: ReadonlyMap<string, PendingComp>,
  printedOn: ReadonlyMap<string, string> = new Map(),
): SeatingOrder {
  const inEngine = isOrderInEngine(state, o.order_id, now);
  // ⚠️ 03b v1.0.55 KR4-2: the names are the lines' own, already read
  const names = new Map(o.lines.map((l) => [l.order_item_id, l.name]));
  const late = roundLate(state, o, now);
  return {
    order_id: o.order_id,
    placed_by: { staff_id: o.placed_by, name: directory.get(o.placed_by)?.display_name ?? null },
    ...(o.guest_name === undefined ? {} : { guest_name: o.guest_name }),
    placed_at: o.placed_at,
    follow_up: o.follow_up,
    cancelled: o.cancelled,
    billed: o.billed,
    billed_at: o.billed_at,
    held: o.held,
    held_after: o.held_after,
    held_paid: o.held_paid,
    ...(o.held_removed === undefined ? {} : { held_removed: o.held_removed }), // ⚠️ 05 v1.0.72 QA14-12
    has_phone: o.has_phone,
    order_note: o.order_note,
    // ⚠️ 05 v1.0.56 L1; ⚠️ 02b v1.0.44 DN-B33 (DN-G25): a held round is not planned, so it has no kitchen time
    // ⚠️ 02b v1.0.45 DN-B39 (QA2 D2-9): the round's one stored promise, the helper the tile shares (round-promise.ts)
    promise_ms: roundPromise(state, o, now),
    in_flight: roundInFlight(state, o.order_id, now), // ⚠️ 02b v1.0.45 DN-B41 (QA2 D2-1)
    late_dishes: late.late_dishes.map((d) => ({ ...d, name: names.get(d.order_item_id) ?? d.name })),
    late_queue_ms: late.late_queue_ms,
    lines: o.lines.map(({ served_by, ...l }) => ({
      ...l,
      ...madeAgainOf(inEngine ? madeAgain(state, l.order_item_id) : null), // ⚠️ 03b v1.0.55 KR4-11
      ...(inEngine && notCooked(state, l.order_item_id) ? { not_cooked: true as const } : {}),
      // ⚠️ 02b v1.0.42 DN-4 (built v1.0.43): who served it, by name (the directory, 0 statements)
      served_by_name: served_by === undefined || served_by === null ? null : (directory.get(served_by)?.display_name ?? null),
      stage: lineStage(state, l, inEngine),
      fired: lineFired(state, l, inEngine),
      pending_comp: pending.get(l.order_item_id) ?? null,
      not_printed_on: printedOn.get(l.order_item_id) ?? null, // ⚠️ 05 v1.0.61 QA8-9
    })),
  };
}

/** ⚠️ 02b v1.0.44 DN-B37: a seating split off from this one that takes more of its rounds (02a v1.1.13 TQ1-6). */
export interface SplitOff {
  seating_id: string;
  table_id: string;
}

/**
 * ⚠️ 02b v1.0.44 DN-B37 (02a v1.1.16 DN-30; QA D1-4): the open seatings (not NEEDS_CLEANING) with this seating's holder
 * that a `SeatingSplit { from_seating_id: <this> }` on one of this seating's table streams created or filled — the
 * targets `SplitSeating` accepts (split-seating.ts `splitOff`) — with their primary table, by the first such split.
 * 1 statement.
 */
// ⚠️ 02b v1.0.44 DN-B37 (owner 2026-12-05, review H-10): bounded to the events since this seating opened. Per table
// stream of the seating, `after_seq` = the last event recorded before `opened_at` (the events_stream index walked
// backwards, stopping at the first older row), then only `seq > after_seq` is read — old days are never scanned.
// MATERIALIZED + CROSS JOIN fix the join order (streams outer), so the planner never drives from `events`.
const SPLIT_OFF = `WITH streams AS MATERIALIZED (
  SELECT st.table_id AS table_id,
         COALESCE((SELECT e0.seq FROM events e0
                    WHERE e0.stream_type = 'table' AND e0.stream_id = st.table_id AND e0.recorded_at < f.opened_at
                    ORDER BY e0.seq DESC LIMIT 1), -1) AS after_seq
    FROM seating_tables st JOIN seatings f ON f.seating_id = st.seating_id
   WHERE st.seating_id = @from)
SELECT s.seating_id AS seating_id, s.primary_table_id AS table_id
  FROM streams x
  CROSS JOIN events e ON e.stream_type = 'table' AND e.stream_id = x.table_id AND e.seq > x.after_seq
  CROSS JOIN seatings s ON s.seating_id = json_extract(e.payload, '$.new_seating_id')
  JOIN seatings f ON f.seating_id = @from
 WHERE e.event_type = 'SeatingSplit'
   AND json_extract(e.payload, '$.from_seating_id') = @from
   AND s.seating_id <> @from
   AND s.state NOT IN ('NEEDS_CLEANING', 'CLOSED')
   AND s.holder_staff_id = f.holder_staff_id
 GROUP BY s.seating_id
 ORDER BY MIN(e.seq), s.seating_id`;

export const SPLIT_OFF_SQL = (): string => SPLIT_OFF;

export function splitOffOf(db: Database.Database, seating_id: string): SplitOff[] {
  return db.prepare(SPLIT_OFF).all({ from: seating_id }) as SplitOff[];
}

export function seatingOrdersBody(
  db: Database.Database,
  state: Readonly<EngineState>,
  directory: StaffDirectory,
  seating_id: string,
  now: number,
  log: PendingCompLog,
  sessions?: WaitingCtx['sessions'],
): { orders: SeatingOrder[]; total_minor: number; split_off: SplitOff[] } {
  const orders = ordersOf(db, seating_id);
  const { total_minor } = seatingTotals(db, seating_id);
  const pending = pendingComps(db, log, sessions === undefined ? undefined : { directory, sessions });
  // ⚠️ 05 v1.0.61 QA8-9 (R8-9): the tickets that have not printed (03c PQ8-3, one statement)
  const printedOn = notPrintedOn(notPrinted(db, orders.map((o) => o.order_id)));
  return { orders: orders.map((o) => toSeatingOrder(state, directory, o, now, pending, printedOn)), total_minor, split_off: splitOffOf(db, seating_id) };
}

export function registerSeatingOrdersQuery(app: FastifyInstance): void {
  queryRegistry(app).register(
    defineQuery({
      resource: 'seating-orders',
      sessionKind: 'device',
      session: 'required',
      querySchema: z.object({ seating_id: z.string().min(1) }),
      handle: (ctx, q) => ({ data: seatingOrdersBody(ctx.db, ctx.state, ctx.directory, q.seating_id, ctx.now, app.log, () => wsHubFor(app).connectedSessions()) }),
    }),
  );
}

// ⚠️ 02b v1.0.44 DN-B33: moved to ../round-promise.ts (02b v1.0.45 DN-B39: one helper for the tile and the sheet).
export { sentHeldReady } from '../round-promise.js';
