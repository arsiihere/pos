import { lateFromDishes, lateMinutes } from '@pos/domain';
import { goesWith, isSlipLine, planRelease, type EngineState, type GoesWithLine } from '@pos/engine';
import { AlertDetailsBase, type EventDraft } from '@pos/events';
import type Database from 'better-sqlite3';
import { z } from 'zod';
import { defineAlertKind } from '../alerts/kinds.js';
import { branchConfig } from '../sync/branch-config-holder.js';
import { identifierText } from '../voids/identifier.js';
import { rootPlacedAtSql, tokenDate } from '../kds/token-date.js';
import { lateDishAt } from '../orders/round-late.js';
import { lineName } from '../kds/line-names.js';
import type { HubDeps } from '../server.js';
import { slowestOf } from './waits-for.js';
import { orderTrailSql } from '../orders/order-trail.js';

// 03a §6.4: the three kinds 03a registers, at module load (index.ts imports this file statically, so the kinds exist
// before boot replays the `alerts` projection, 01d §3.5 / P-8). §3.8 slip_warning, §3.10 station_overload, AD-8
// engine_line_dropped.

/** The kinds the `fires_alerts` tick raises (§3.8, §3.10, AD-8). */
export const ENGINE_ALERT_KINDS = {
  slip: 'slip_warning',
  overload: 'station_overload',
  lineDropped: 'engine_line_dropped',
} as const;


// ------------------------------------------------------------------------------------------- slip_warning (§3.8)

/** §3.8 `values_schema { table_key, order_ids, escalate_ms }`; step 1 is at `values.escalate_ms`. */
export const SlipWarningValues = z.object({
  table_key: z.string().min(1),
  order_ids: z.array(z.string().min(1)).min(1),
  escalate_ms: z.number().int().min(0),
  table_label: z.string().optional(), // ⚠️ 03a v1.2.16 EQ1-2 (D1-11): "T8", "T7 + T1", the token / car
});
export type SlipWarningValues = z.infer<typeof SlipWarningValues>;

/** §3.8 `details_schema { minutes_late, lines: [{ name, quantity, state }] }`: picked and required from 01d v1.1.2 D-1. */
// ⚠️ 03b v1.0.55 KR4-5: + the dish it is about (`item`, its `station_name`), since when its minutes count, and how many
// other dishes are late too; absent on a card raised before v1.0.55.
export const SlipWarningDetails = AlertDetailsBase.pick({ minutes_late: true, lines: true })
  .required()
  .extend(AlertDetailsBase.pick({ item: true, station_name: true, late_since_ms: true, late_more: true }).shape);
export type SlipWarningDetails = z.infer<typeof SlipWarningDetails>;

/** One line's ItemAdded facts the engine state does not keep: its card name and its goes-with keys. */
export interface LineFacts extends GoesWithLine {
  name: string;
}

/**
 * The ItemAdded facts of the given orders' lines: ONE statement (events_stream index), whatever the number of orders.
 * proposed (implementer): the engine state keeps no line name, item_id or category_id, so the slip's card name
 * (§3.8 `details`) and the accept's goes-with pre-ticks (AD-22: "ItemAdded.item_id / category_id") read them from the
 * order streams. A line refused by the engine (AD-8) may have a second ItemAdded under another order: only the row on
 * the line's own order stream counts, the first by seq.
 */
export function readLineFacts(db: Database.Database, state: EngineState, order_ids: readonly string[]): Map<string, LineFacts> {
  return readSlipFacts(db, state, order_ids).facts;
}

/**
 * readLineFacts' one statement, with ⚠️ 05 v1.0.55 QA5-42 (R5-42): each takeaway order's token ("#7") and each parking
 * order's car number (the slip's name when it has no table; same statement), and ⚠️ 05 v1.0.50 QD-12 (F24, R2-24): the orders among them already billed (02b
 * `orders.billed_at`, by primary key per row) — a paid dine-in table's slip is not raised (the fires_alerts tick).
 */
// ⚠️ 05 v1.0.62 QA9-11 (R9-11): and the orders of an earlier business day (closed by a day close, `orders.day_closed_at`,
// or placed before the cutoff: the engine's business day closed → its close, open → its start; the same statement) — a
// closed day's order is never "Running late" after the close nor on the next day.
export function dayCutoff(state: EngineState): number {
  const day = state.business_day;
  if (day === null) return 0;
  return day.closed_at ?? day.opened_at;
}
type IdentRow = { car: string } | { token: number; business_date: string; root_placed_at: number };
/**
 * ⚠️ 03b v1.0.54 TR-1 (08e QA P9-65): a carried token names its day ("#2 8 Mar"), as the Pass and the ready call do. Once
 * the day is closed its tokens are an earlier day's: a notice raised between the close and the next start stays open.
 */
function identOf(state: EngineState, r: IdentRow): string {
  if ('car' in r) return r.car;
  const closed = state.business_day !== null && state.business_day.closed_at !== null;
  return identifierText({ kind: 'token', token: r.token, date: closed ? r.business_date : tokenDate(state, r) });
}
export function readSlipFacts(db: Database.Database, state: EngineState, order_ids: readonly string[]): { facts: Map<string, LineFacts>; billed: Set<string>; dayClosed: Set<string>; idents: Map<string, string> } {
  const rows = db
    .prepare(
      `SELECT stream_id, json_extract(payload, '$.order_item_id') AS order_item_id, json_extract(payload, '$.name') AS name,
              json_extract(payload, '$.item_id') AS item_id,
              json_extract(payload, '$.category_id') AS category_id, event_type,
              EXISTS (SELECT 1 FROM order_lines l WHERE l.order_item_id = json_extract(events.payload, '$.order_item_id') AND l.added_order_id = events.stream_id) AS added_here,
              (SELECT o.billed_at FROM orders o WHERE o.order_id = events.stream_id) AS billed_at,
              (SELECT CASE WHEN o.day_closed_at IS NOT NULL THEN -1 ELSE o.placed_at END FROM orders o WHERE o.order_id = events.stream_id) AS placed_at,
              (SELECT CASE WHEN o.order_type = 'takeaway' AND o.token IS NOT NULL
                           THEN json_object('token', o.token, 'business_date', o.business_date, 'root_placed_at', ${rootPlacedAtSql('o')})
                           WHEN o.order_type = 'parking' AND o.car_number <> '' THEN json_object('car', o.car_number) END
                 FROM orders o WHERE o.order_id = events.stream_id) AS ident
       FROM events
       WHERE stream_type = 'order' AND event_type IN ('ItemAdded', 'OrderLinesMoved') AND stream_id IN (${orderTrailSql('?')})
       ORDER BY seq`,
    )
    .all(JSON.stringify([...new Set(order_ids)])) as Array<{
    stream_id: string;
    /** 21 §4: an OrderLinesMoved row stands for its order only; its dishes' ItemAdded are on the orders they came from */
    event_type: 'ItemAdded' | 'OrderLinesMoved';
    added_here: 0 | 1;
    order_item_id: string;
    name: string;
    item_id: string | null;
    category_id: string;
    billed_at: number | null;
    /** -1 = closed by a day close; else when it was placed */
    placed_at: number | null;
    ident: string | null;
  }>;
  const wanted = new Set(order_ids);
  const out = new Map<string, LineFacts>();
  const billed = new Set<string>();
  const dayClosed = new Set<string>();
  const cutoff = dayCutoff(state); // QA9-11: -1 (closed by a day close) is always before it
  const idents = new Map<string, string>();
  for (const r of rows) {
    // an order the dishes only came through gives their names, nothing of its own
    if (wanted.has(r.stream_id)) {
      if (r.billed_at !== null) billed.add(r.stream_id);
      if (r.placed_at !== null && r.placed_at < cutoff) dayClosed.add(r.stream_id);
      if (r.ident !== null && !idents.has(r.stream_id)) idents.set(r.stream_id, identOf(state, JSON.parse(r.ident) as IdentRow));
    }
    const now = r.event_type === 'ItemAdded' ? state.lines[r.order_item_id]?.order_id : undefined;
    if (now === undefined || !wanted.has(now) || out.has(r.order_item_id) || (now !== r.stream_id && r.added_here === 0)) continue;
    out.set(r.order_item_id, { name: r.name, item_id: r.item_id, category_id: r.category_id });
  }
  return { facts: out, billed, dayClosed, idents };
}

// AD-8: a listed line not yet filled by its ItemAdded is not a line (as the engine's isPlaceholder).
const isPlaceholder = (l: EngineState['lines'][string]): boolean => l.units === 0 && l.fire_ms === null && l.booked === null;

/** The open sync lines of the orders (the slip's groups), in order_ids then line_ids order. */
function slipLines(state: EngineState, order_ids: readonly string[], includeHeld: boolean): Array<EngineState['lines'][string]> {
  const out: Array<EngineState['lines'][string]> = [];
  for (const order_id of new Set(order_ids)) {
    const order = state.orders[order_id];
    if (order === undefined) continue;
    for (const id of order.line_ids) {
      const l = state.lines[id];
      if (l === undefined || isPlaceholder(l) || !(includeHeld ? isSlipLine(order, l) : l.serve_mode === 'sync')) continue;
      if (l.stage === 'added' || l.stage === 'cooking' || l.stage === 'done') out.push(l);
    }
  }
  return out;
}

const cartLine = (order_item_id: string): string => order_item_id.replace(/-p\d+$/, ''); // 02b §3.2 step 4a: the pieces of one line

/**
 * ⚠️ 03b v1.0.55 KR4-5: the dish "Running late" is about, and its minutes: the orders' latest dish by its own time
 * (`lateFromDishes`, the Pass's number), or, while none is late by its own time yet, the slowest open dish against the
 * promise. Nothing open → nothing to name.
 */
function slipDish(state: EngineState, slip: { order_ids: readonly string[]; promise: number }, facts: ReadonlyMap<string, Pick<LineFacts, 'name'>>, now: number): Partial<SlipWarningDetails> {
  const open = [...new Set(slip.order_ids)].flatMap((order_id) => state.orders[order_id]?.line_ids ?? []).flatMap((id) => {
    const l = state.lines[id];
    return l === undefined || isPlaceholder(l) || (l.stage !== 'added' && l.stage !== 'cooking') ? [] : [l];
  });
  const named = (l: EngineState['lines'][string]) => ({
    item: facts.get(l.order_item_id)?.name || l.order_item_id,
    station_name: (branchConfig()?.stations.find((s) => s.station_id === l.station_id)?.name ?? state.config?.stations.find((s) => s.station_id === l.station_id)?.name ?? l.station_id).slice(0, 40),
  });
  const dishes = open.flatMap((l) => lateDishAt(l) ?? []);
  const late = lateFromDishes({ late_dishes: dishes.map((d) => ({ ...d, name: d.order_item_id })), late_queue_ms: null, now_ms: now });
  if (late !== null) {
    const more = new Set(dishes.filter((d) => now >= d.orange_ms).map((d) => cartLine(d.order_item_id))).size - 1;
    const since = dishes.find((d) => d.order_item_id === late.name)!.due_ms;
    return { ...named(state.lines[late.name!]!), minutes_late: late.minutes, late_since_ms: since, ...(more > 0 ? { late_more: more } : {}) };
  }
  const slowest = slowestOf(state, open);
  if (slowest === undefined) return {};
  // ⚠️ KR4-5 (QA KR-5): over its own time though not orange yet: its own due time, else the card counts from the promise for
  // good and says another number than the Pass a minute later
  const due = lateDishAt(slowest)?.due_ms;
  const minutes = due === undefined ? 0 : lateMinutes(now, due);
  return { ...named(slowest), ...(minutes > 0 ? { minutes_late: minutes, late_since_ms: due! } : { late_since_ms: slip.promise }) };
}

/** the running hub's engine state and clock, for `slipDetailsNow` (registerSlipNow, at the server build) */
let live: { state: () => EngineState; now: () => number } | null = null;
export function registerSlipNow(deps: Pick<HubDeps, 'state' | 'clock'>): void {
  live = { state: () => deps.state.get(), now: () => deps.clock.branchNow() };
}

/**
 * ⚠️ 03b v1.0.55 KR4-5 (QA KR-12): the dish and the minutes of an open "Running late" as they are now: a Start after the
 * raise moves the dish's due time, and the named dish may be out. The names are in memory (kds/line-names). A dish on the
 * fire and not over its own time counts from that time (still ahead: no minutes), never from the promise. Nothing open or a
 * name not known → the details of the raise.
 */
export function slipDetailsNow(values: SlipWarningValues, details: SlipWarningDetails): SlipWarningDetails {
  if (live === null) return details;
  const state = live.state();
  const now = live.now();
  const ids = [...new Set(values.order_ids)].flatMap((id) => state.orders?.[id]?.line_ids ?? []);
  const facts = new Map(ids.flatMap((id) => {
    const name = lineName(id);
    return name === null ? [] : [[id, { name }] as const];
  }));
  const open = ids.flatMap((id) => (state.lines[id]?.stage === 'added' || state.lines[id]?.stage === 'cooking' ? [state.lines[id]!] : []));
  if (open.length === 0 || open.some((l) => !facts.has(l.order_item_id))) return details;
  const promise = Math.min(...values.order_ids.flatMap((id) => state.orders[id]?.promise_ms ?? []));
  const dish = slipDish(state, { order_ids: values.order_ids, promise }, facts, now);
  if (dish.item === undefined) return details;
  const rest = { ...details };
  delete rest.late_more;
  const since = dish.minutes_late === undefined ? (lateDishAt(slowestOf(state, open)!)?.due_ms ?? promise) : dish.late_since_ms!;
  return { ...rest, ...dish, late_since_ms: since, minutes_late: dish.minutes_late ?? lateMinutes(now, since) };
}

/**
 * §3.8 the slip card's `details`.
 * - minutes_late: ⚠️ 03a v1.2.17 L-2 / L-6 (owner 2026-12-05): `@pos/domain` lateMinutes(estimate, promise), whole
 *   minutes rounded up, never below 0. Was (AD-37 (3)): minus the target T. ⚠️ 03a v1.2.18 LN-2 / LN-3 (QA2 D2-1): the
 *   slip's `estimate` is now the raise instant (no projection), so this is now − P at the raise — the same number the
 *   tile and the sheet show at that instant (`waiterLate`).
 * - proposed (implementer): lines = the slip orders' sync lines that are not served or gone (their groups), each with its ItemAdded name, its
 *   engine `units` as `quantity` (lineUnits: the piece count, 1 for a g / ml or pending-weight line, lowered by a
 *   partial void, BF-12; always ≥ 1 on a filled line; review I3) and its engine stage (`added`, `cooking`, `done`) as
 *   `state`.
 */
export function slipDetails(
  state: EngineState,
  slip: { order_ids: readonly string[]; estimate: number; promise: number },
  facts: ReadonlyMap<string, LineFacts>,
  now: number = slip.estimate,
): SlipWarningDetails {
  return {
    minutes_late: lateMinutes(slip.estimate, slip.promise),
    ...slipDish(state, slip, facts, now),
    lines: slipLines(state, slip.order_ids, true).map((l) => {
      const f = facts.get(l.order_item_id);
      return { name: f?.name || l.order_item_id, quantity: l.units, state: l.stage };
    }),
  };
}

/**
 * §3.8 / AD-22: the D12 pre-ticks: every open sync line of the orders that goes with a released (`done`) line of
 * them. No goes-with link configured → none, and no statement. proposed (implementer): released and candidate
 * lines are taken across every order of the slip (one table key, one card), as planRelease takes them.
 */
function preTicks(db: Database.Database, state: EngineState, order_ids: readonly string[]): string[] {
  const links = branchConfig()?.goes_with ?? [];
  if (links.length === 0) return [];
  const lines = slipLines(state, order_ids, false);
  const released = lines.filter((l) => l.stage === 'done');
  const open = lines.filter((l) => l.stage !== 'done');
  if (released.length === 0 || open.length === 0) return [];
  const facts = readLineFacts(db, state, order_ids);
  const ticked: string[] = [];
  for (const b of open) {
    const fb = facts.get(b.order_item_id);
    if (fb === undefined) continue;
    if (released.some((a) => {
      const fa = facts.get(a.order_item_id);
      return fa !== undefined && goesWith(fa, fb, links);
    })) ticked.push(b.order_item_id);
  }
  return ticked;
}

export const SLIP_WARNING = defineAlertKind<SlipWarningValues, SlipWarningDetails>({
  kind: ENGINE_ALERT_KINDS.slip,
  family: 'action',
  subject: 'order', // the oldest order of the group (§3.8, §3.12)
  steps: [
    { at: { ms: 0 }, to: [{ target: 'raised_target', set: 'answerer' }] },
    // E4-SLIP AC3: at values.escalate_ms (= slip_escalate_ms) the managers are told
    { at: { value: 'escalate_ms', times: 1 }, escalation: true, to: [{ target: 'raised_target', set: 'answerer' }, { target: { kind: 'managers' }, set: 'informed' }] },
  ],
  closes_on: 'owner',
  values_schema: SlipWarningValues,
  details_schema: SlipWarningDetails,
  lead_fallback: false,
  expires_at_day_close: true,
  silent: false,
  // "Send what's ready" / "Wait" are the client's answer texts for this kind (01d: accept kinds use the kind's labels)
  labels: { card: 'alert.slip_warning.card', lock: 'alert.slip_warning.lock' },
  // ⚠️ Changed by 01d v1.3 (L-4c), 03a v1.2.5 §4.2: the deep-link target, the group's oldest order = the subject (§3.13.1 row 7)
  link: (v) => ({ type: 'order', order_id: v.order_ids[0]! }),
  details_now: slipDetailsNow,
  request: {
    answers: ['accept', 'decline'],
    right: { mode: 'named' },
    needs_pin: 'never',
    // §3.8: read-only (01d §3.5). accept → one ItemsReleased per order with work, carrying this alert's id; decline → [].
    apply(ctx, answer) {
      if (answer.decision !== 'accept') return [];
      const state = ctx.state as EngineState;
      const order_ids = ctx.alert.values.order_ids;
      const expedite = preTicks(ctx.tx.db, state, order_ids);
      return planRelease(state, order_ids, { expedite }).map(
        (d): EventDraft => ({
          stream_type: d.stream_type,
          stream_id: d.stream_id,
          event_type: d.event_type,
          schema_version: d.schema_version,
          payload: { ...d.payload, alert_id: ctx.alert.alert_id },
          occurred_at: answer.answered_at,
          actor_id: answer.answerer_staff_id,
          device_id: answer.device_id,
        }),
      );
    },
  },
});

// -------------------------------------------------------------------------------------- station_overload (§3.10)

/** §3.10 `values { station_id, pressure_bp, waiting }`; card "{station} {pressure} % · {waiting} orders waiting". */
export const StationOverloadValues = z.object({
  station_id: z.string().min(1),
  pressure_bp: z.number().int().min(0),
  waiting: z.number().int().min(0),
});
export type StationOverloadValues = z.infer<typeof StationOverloadValues>;

export const STATION_OVERLOAD = defineAlertKind<StationOverloadValues>({
  kind: ENGINE_ALERT_KINDS.overload,
  family: 'info', // §12.3 Q6: a plain info kind
  subject: 'station',
  steps: [{ at: { ms: 0 }, to: [{ target: { kind: 'managers' }, set: 'recipient' }] }],
  closes_on: 'owner',
  values_schema: StationOverloadValues,
  details_schema: null,
  lead_fallback: false,
  expires_at_day_close: true,
  silent: false,
  labels: { card: 'alert.station_overload.card', lock: 'alert.station_overload.lock' },
  request: null,
});

// ---------------------------------------------------------------------------------------- engine_line_dropped (AD-8)

/** AD-8 developer condition: `values { order_id, order_item_id, reason }`. */
export const EngineLineDroppedValues = z.object({
  order_id: z.string().min(1),
  order_item_id: z.string().min(1),
  reason: z.string().min(1),
});
export type EngineLineDroppedValues = z.infer<typeof EngineLineDroppedValues>;

// AD-8: an `info` alert to managers. proposed (implementer): `closes_on: 'owner'` like station_overload (a seen does
// not close it; 03a writes no close, so day close expires it), no lead fallback (managers are a branch set).
export const ENGINE_LINE_DROPPED = defineAlertKind<EngineLineDroppedValues>({
  kind: ENGINE_ALERT_KINDS.lineDropped,
  family: 'info',
  subject: 'order',
  steps: [{ at: { ms: 0 }, to: [{ target: { kind: 'managers' }, set: 'recipient' }] }],
  closes_on: 'owner',
  values_schema: EngineLineDroppedValues,
  details_schema: null,
  lead_fallback: false,
  expires_at_day_close: true,
  silent: false,
  labels: { card: 'alert.engine_line_dropped.card', lock: 'alert.engine_line_dropped.lock' },
  // ⚠️ Changed by 01d v1.3 (L-4c), 03a v1.2.5 §4.2: the deep-link target, the dropped line (§3.13.1 row 9)
  link: (v) => ({ type: 'order_line', order_id: v.order_id, order_item_id: v.order_item_id }),
  request: null,
});
