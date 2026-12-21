import { UNDO_DONE_MS } from '@pos/domain';
import type { LineTag } from '../../kds/slots';
import type { PointLine, PointOrder, PointStation } from '../contracts';
import { orderTypeOf } from '../order-filter';
import { notCollectedMin } from './readiness';

// ⚠️ 03b v1.0.45 KR3-1, KR3-2, KR3-5 (Pass redesign round 3, part 1): the ONE place that decides what a Pass dish row
// shows (its state icon, its tone, the one thing at its end) and the card's late state. Every Pass card row, head, foot
// and motion reads these; nothing else on the Pass decides a dish, print or late state.

/** The state icon at a row's start. */
export type RowIcon = 'ring' | 'flame' | 'tick' | 'refunded';

/**
 * The one thing at a row's end (KR3-1 (3)): the action pills, the Undo, an icon (+ number), or nothing. ⚠️ owner ruling
 * 14 Dec 2026 (STAB-3 kept): `start` = a waiting line's Start AND Done (every station), `done` = a cooking line's Done.
 */
export type RowEnd =
  | { kind: 'start'; next?: { at: number | null; due?: boolean }; warn?: string; prio?: { minutes: number | null } }
  | { kind: 'done'; warn?: string; prio?: { minutes: number | null }; late?: { minutes: number }; /** ⚠️ 03b v1.0.48 KQ28-6: a counter line's Done reads "Ready" */ ready?: true }
  | { kind: 'undo'; left_ms: number; warn?: string }
  | { kind: 'not_printed'; title: string }
  | { kind: 'next_round'; at: number | null; due?: boolean }
  /** ⚠️ 03b v1.0.46 KR3-18: cooking long (dish late a) on a row without pills (no run-pass) */
  | { kind: 'late'; minutes: number }
  | { kind: 'priority'; minutes: number | null }
  | { kind: 'none' };

export interface RowView {
  icon: RowIcon;
  /** the icon's colour: muted ink, amber (cooking), green (the whole card ready), red (refunded) */
  tone: 'mute' | 'amber' | 'ok' | 'danger';
  /** the name is muted (done, handed over, refunded) */
  muted: boolean;
  /** the name is struck through (refunded) */
  struck: boolean;
  /** ⚠️ 03b v1.0.46 KR3-18: the row's dish late state (`dishLate`): a soft orange row when cooking long or due now */
  late: DishLate;
  end: RowEnd;
}

export interface RowCtx {
  /** the line's station: null when the point does not list it */
  station: Pick<PointStation, 'screenless' | 'dark' | 'ready_at_once'> | null;
  /** every tick of the card turns green together when the whole card is ready (bagState ready / sent) */
  cardReady: boolean;
  /** this person may run the Pass (no actions without it) */
  canRun: boolean;
  /** 03c's tags for the line (lineTags) */
  tags: readonly LineTag[];
  /** hub ms of this tablet's latest own Done among the row's parts (for its Undo), or null */
  ownDoneAt: number | null;
  nowMs: number;
  /** ⚠️ 03b v1.0.46 KR3-18: the branch's `dish_late_pct` (default 150 = 1.5 ×); absent = the default */
  latePct?: number;
  /** ⚠️ KR3-18: a line not fired: its fire time from the station plan (`station_plan.lines[].fire_ms`), or null / absent */
  dueAt?: number | null;
}

/**
 * A station the Pass cooks for: no screen, or its screen is offline (KR3-6: the strip, the red heading). ⚠️ owner ruling
 * 14 Dec 2026: the pills no longer depend on it — the Pass can Start and Done any dish of any station (STAB-3).
 */
export function passStarts(station: RowCtx['station']): boolean {
  return station !== null && (station.screenless === true || station.dark);
}

// ------------------------------------------------------------------------------------------------ the dish late state

/** ⚠️ 03b v1.0.46 KR3-18: the hub default of `dish_late_pct` (1.5 × the dish's cooking time) */
export const DISH_LATE_PCT_DEFAULT = 150;

/**
 * ⚠️ KR3-18: a dish's late state — `cooking_long` (dish late a: cooking past `latePct` % of its cooking time; `minutes` =
 * whole minutes since its Start), `due_now` (a line not fired whose fire time has come: orange ⏲ + one-tap Start),
 * `next` (not fired, its fire time ahead: "⏲ 8:00"), or null.
 */
export type DishLate = { kind: 'cooking_long'; minutes: number } | { kind: 'due_now'; at: number } | { kind: 'next'; at: number } | null;

/** ⚠️ KR3-18: THE rule for a dish's late state — read by the row (`rowView`) and the motion / buzz, nothing else. */
export function dishLate(
  line: Pick<PointLine, 'stage' | 'handed_over' | 'started_at' | 'fired_at' | 'cook_ms'>,
  ctx: { nowMs: number; latePct?: number; dueAt?: number | null },
): DishLate {
  if (line.handed_over) return null;
  if (line.stage === 'cooking') {
    const start = line.started_at;
    if (start == null || !(line.cook_ms > 0)) return null;
    const pct = ctx.latePct ?? DISH_LATE_PCT_DEFAULT;
    if (ctx.nowMs < start + (line.cook_ms * pct) / 100) return null;
    return { kind: 'cooking_long', minutes: Math.floor((ctx.nowMs - start) / 60_000) };
  }
  if (line.stage === 'added' && line.fired_at === null && ctx.dueAt != null) {
    return ctx.nowMs >= ctx.dueAt ? { kind: 'due_now', at: ctx.dueAt } : { kind: 'next', at: ctx.dueAt };
  }
  return null;
}

/** ⚠️ KR3-1: the dish row, from the line and its context. */
export function rowView(line: PointLine, ctx: RowCtx): RowView {
  const done = line.handed_over || line.stage === 'done';
  // ⚠️ 03b v1.0.48 KQ28-6 (owner ruling 17): a counter line has nothing to cook — a ring until Ready, never the flame
  const cooks = line.stage === 'cooking' && ctx.station?.ready_at_once !== true;
  const icon: RowIcon = done ? 'tick' : cooks ? 'flame' : 'ring';
  const tone = done ? (ctx.cardReady ? 'ok' : 'mute') : cooks ? 'amber' : 'mute';
  const late = dishLate(line, ctx);
  return { icon, tone, muted: done, struck: false, late, end: rowEnd(line, ctx, late) };
}

/** ⚠️ KR3-2: a refunded line kept on its card until the dock's notice is dismissed. */
/**
 * ⚠️ 03b v1.0.45 KR3-15 (design `Final`: "Chicken Karahi · Half"): a dish name as every Pass row shows it — the menu's
 * " — " between the dish and its size reads " · ". The one function for the card rows (`LineRow`, the refunded and the
 * counter rows); the menu data and other screens are unchanged.
 */
export function dishName(name: string | null): string {
  return (name ?? '').replace(/\s+—\s+/g, ' · ');
}

export function refundedRow(): RowView {
  return { icon: 'refunded', tone: 'danger', muted: true, struck: true, late: null, end: { kind: 'none' } };
}

function rowEnd(line: PointLine, ctx: RowCtx, late: DishLate): RowEnd {
  const notFired = line.stage === 'added' && line.fired_at === null;
  // KR3-2: printed / prints later / no ticket = no mark; the warning tag = the orange printer-with-slash — beside a pill
  // too (the cook may not know about the dish: never hidden by the Start / Done / Undo)
  const warn = ctx.tags.find((tag) => tag.key === 'not_printed');
  const w = warn === undefined ? {} : { warn: warn.label };
  // STAB-7 (m-6): a priority line = the orange ⏱, with its minutes late when the hub knows them (> 0); beside the pills too
  const prio = !line.handed_over && line.stage !== 'done' && line.priority != null ? { minutes: line.priority.minutes_late !== null && line.priority.minutes_late > 0 ? line.priority.minutes_late : null } : null;
  const pw = prio === null ? w : { ...w, prio };
  // ⚠️ 03b v1.0.46 KR3-18: a line not fired shows its fire time ("⏲ 8:00"), orange once it is due
  const next = late?.kind === 'next' ? { at: late.at } : late?.kind === 'due_now' ? { at: late.at, due: true } : { at: null };
  const long = late?.kind === 'cooking_long' ? { late: { minutes: late.minutes } } : {};
  // ⚠️ 03b v1.0.48 KQ28-1 / KQ28-6 (QA27 #28, owner ruling 17): a "Ready at once" station's line never shows a Start; it
  // is started at its fire (03a v1.2.24 LN-10) and shows ONE pill, Ready (its Done), then Undo as any Done
  const counter = ctx.station?.ready_at_once === true;
  if (ctx.canRun && !line.handed_over) {
    if (line.stage === 'cooking') return counter ? { kind: 'done', ready: true, ...pw, ...long } : { kind: 'done', ...pw, ...long };
    // ⚠️ owner ruling 14 Dec 2026 (KR3-1, STAB-3): every station — Start and Done on a waiting line
    if (line.stage === 'added' && !counter) return notFired ? { kind: 'start', next, ...pw } : { kind: 'start', ...pw };
    if (line.stage === 'done' && ctx.ownDoneAt !== null) {
      const left = UNDO_DONE_MS - (ctx.nowMs - ctx.ownDoneAt);
      if (left >= 0) return { kind: 'undo', left_ms: left, ...w };
    }
  }
  if (warn !== undefined) return { kind: 'not_printed', title: warn.label };
  // ⚠️ KR3-18: the fire time from the station plan (the icon alone without one)
  if (notFired) return next.due === true ? { kind: 'next_round', at: next.at, due: true } : { kind: 'next_round', at: next.at };
  if (late?.kind === 'cooking_long') return { kind: 'late', minutes: late.minutes };
  if (prio !== null) return { kind: 'priority', minutes: prio.minutes };
  return { kind: 'none' };
}

// ------------------------------------------------------------------------------------------------ the card's late state

/** ⚠️ KR3-5: b = order late (past its ready-by, still cooking), c = ready and not collected past the ready window. */
export type CardLate = { kind: 'order'; minutes: number } | { kind: 'waiting'; minutes: number } | null;

export interface LateCtx {
  nowMs: number;
  /** the bag's state (bags.ts bagState): ready / sent = every open line done */
  state: 'none' | 'cooking' | 'hold' | 'ready' | 'sent';
  /** the counter's promise / pickup for a takeaway bag when known (its latest), else null */
  promiseMs: number | null;
  /** the branch's ready window (engine_settings.ready_window_ms, hub default) — dine-in c */
  readyWindowMs: number;
}

/** A line's planned done by the KDS rule without the engine's T (LineTimer plannedDoneMs): null when it has no plan. */
export function plannedDone(l: Pick<PointLine, 'started_at' | 'fired_at' | 'cook_ms' | 'prep_ms'>): number | null {
  if (l.started_at != null) return l.started_at + l.cook_ms;
  if (l.fired_at != null) return l.fired_at + l.prep_ms + l.cook_ms;
  return null;
}

/** ⚠️ KR3-5 b: the ready-by of a bag's open lines — the promise / pickup when known, else their latest planned done. */
export function readyByOf(orders: readonly PointOrder[], promiseMs: number | null): number | null {
  const open = orders.flatMap((o) => o.lines.filter((l) => !l.handed_over && l.stage !== 'done'));
  if (open.length === 0) return null;
  const pickup = orders.reduce<number | null>((n, o) => (o.pickup_at_ms == null ? n : n === null ? o.pickup_at_ms : Math.max(n, o.pickup_at_ms)), null);
  if (promiseMs !== null || pickup !== null) return Math.max(promiseMs ?? Number.NEGATIVE_INFINITY, pickup ?? Number.NEGATIVE_INFINITY);
  let by = Number.NEGATIVE_INFINITY;
  for (const l of open) {
    const p = plannedDone(l);
    if (p === null) return null; // a line not fired yet: no ready-by, never late by b
    by = Math.max(by, p);
  }
  return by;
}

const minutesPast = (nowMs: number, at: number) => Math.max(1, Math.ceil((nowMs - at) / 60_000));

/** ⚠️ KR3-5: the card's late state — the ONE function the card's edge / ground, its head ⏱, its foot ⏱ and the motion read. */
export function cardLate(orders: readonly PointOrder[], ctx: LateCtx): CardLate {
  const open = orders.filter((o) => o.lines.some((l) => !l.handed_over));
  if (open.length === 0) return null;
  if (ctx.state === 'ready' || ctx.state === 'sent') {
    // c · takeaway / parking: the hub's R8 pair, every open order past it (the shortest wait)
    if (orderTypeOf(open[0]!) !== 'dine_in') {
      let min: number | null = null;
      for (const o of open) {
        const n = notCollectedMin(o, ctx.nowMs);
        if (n === null) return null;
        min = min === null ? n : Math.min(min, n);
      }
      return min === null ? null : { kind: 'waiting', minutes: min };
    }
    // c · dine-in: marked ready (an open Ready holding every open line) and not handed over past the window
    if (ctx.state !== 'sent') return null;
    const at = open.reduce<number | null>((n, o) => (o.ready === null ? n : n === null ? o.ready.at : Math.max(n, o.ready.at)), null);
    if (at === null || ctx.nowMs < at + ctx.readyWindowMs) return null;
    return { kind: 'waiting', minutes: Math.floor((ctx.nowMs - at) / 60_000) };
  }
  if (ctx.state === 'none' || ctx.state === 'hold') return null;
  // b · still cooking past the ready-by
  const by = readyByOf(open, ctx.promiseMs);
  if (by === null || ctx.nowMs <= by) return null;
  return { kind: 'order', minutes: minutesPast(ctx.nowMs, by) };
}

/**
 * ⚠️ 12 v1.4 row P-2 (owner 10 Dec; 03b v1.0.49 P-2 Pass part): a delivery bag shows **PAID** (every member billed, the
 * order's `paid`) or **NOT PAID**. Display only — it never blocks Ready, hand-over or dispatch. Any other card: null (its
 * own " · Paid"). ⚠️ 12 v1.5 DR-8: a COD delivery not paid yet is **CASH AT DOOR** (the kitchen cooks it, the rider collects).
 */
export function deliveryPaidMark(order: PointOrder): 'paid' | 'not_paid' | 'cash_at_door' | null {
  if (order.identifier.kind !== 'delivery') return null;
  if (order.paid === true) return 'paid';
  return order.cod === true ? 'cash_at_door' : 'not_paid';
}
